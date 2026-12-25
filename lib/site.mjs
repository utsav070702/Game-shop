// The site's API. server.mjs runs it on a PC and lib/hosted.mjs runs it on Vercel.
import { cookie, sqliteAccounts, tokenOf } from './accounts.mjs';
import { CATALOG } from './catalog.mjs';
import { createChat } from './chat.mjs';
import { compare } from './compare.mjs';
import { findExtras, gamePassLists } from './extras.mjs';
import { addressed, deliver, freeGames as freeMail, newGames, priceChanges, sqliteQueue } from './mail.mjs';
import { norm } from './match.mjs';
import { createMonitor } from './monitor.mjs';
import { psDetails, SOURCES } from './sources.mjs';
import { createRequirements } from './requirements.mjs';
import { epicFreeGames, gbpToInr, steam, STORES, suggest } from './stores.mjs';
import { findTrailer } from './trailers.mjs';
import { dbKeep, youtubeFromEnv } from './youtube.mjs';
import { RUNS, runs } from '../public/pc.js';
import { best, closeness, select, STORE_IDS } from '../public/pricing.js';

const PAGE = 48, HOUR = 3600e3;
export const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
export class Bad extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

/** Google's sign-in token is the longest thing the page sends. */
export const MAX_BODY = 6000;
async function body(req) {
  // Requiring JSON stops other websites from posting here: browsers ask first, and get no permission.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Bad('JSON only', 415);
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) throw new Bad('Request too large', 413);
  }
  try { const v = JSON.parse(raw); if (v && typeof v === 'object') return v; } catch { /* below */ }
  throw new Bad('Invalid request');
}
export const clientId = (v) => { if (!/^[\w-]{16,64}$/.test(v ?? '')) throw new Bad('Invalid client'); return v; };

/**
 * users keeps wishlists and alerts: { watches, watch, unwatch, alerts, readAlerts }. Without it they are kept in db.
 * onAdded(name, found) is called when a visitor adds a game that wasn't in the catalogue.
 * polling tells pages to ask for news, for hosts where the live connection to /api/events can't be used.
 * accounts keeps who signed in, google checks sign-ins (without it nobody can sign in), and mail is { url, send } when
 * emails are set up. post(items) puts emails in a queue that the caller sends; without it they wait in db and are sent from here.
 */
export function createSite({ db, youtube = youtubeFromEnv(dbKeep(db)), accounts = sqliteAccounts(db), google = null, mail = null, post, freeList = epicFreeGames, afterDiscover, telegram = null, users, hosted = false, polling = hosted, sources = SOURCES, lookup = { playstation: STORES.playstation, xbox: STORES.xbox }, emit = () => {}, onAlert, onAdded, isLocal = () => false, lanUrls = () => [], status, ...options }) {
  const monitor = createMonitor({ db, sources, rate: gbpToInr, emit, onAlert, ...options, track: !!mail,
    afterStep: () => step(),
    async afterDiscover(until = Infinity) {
      if (afterDiscover) await afterDiscover(until);
      else { await refreshPass(); await completePicks(until); await findMissing(until); }
      // The first build adds thousands of games. Only what comes after it is new.
      if (mail && !db.getMeta('announcing') && Date.now() < until && await announce()) db.setMeta('announcing', true);
      if (!afterDiscover) { await fillGaps(until); await requirements.fill([...games.values()].sort((a, b) => monitor.popularity(b) - monitor.popularity(a)), until); }
    } });
  const { games } = monitor;
  users ??= monitor;
  status ??= monitor.status;

  /* ---------- Epic's free games ---------- */
  let free = { at: 0, list: [], known: false };
  async function freeGames() {
    if (Date.now() - free.at > 5 * 60e3) {
      free.at = Date.now();
      try { free.list = await freeList(); free.known = true; } catch (err) { console.warn('[epic free]', err.message); }
    }
    return free.list.filter((f) => new Date(f.ends) > Date.now());
  }

  /* ---------- emails ---------- */
  const queue = mail && !post ? sqliteQueue(db) : null;
  let sending = false;
  async function send() {
    if (sending) return;
    sending = true;
    try { await deliver(queue, mail.send); } catch (err) { console.warn('[email]', err.message); } finally { sending = false; }
  }

  async function step() { await announce(); if (queue) await send(); }

  /** Turns what happened since the last time into emails. Returns false if that has to wait. */
  let announcing = false;
  async function announce() {
    if (!mail || announcing) return false;
    announcing = true;
    try {
      const people = await accounts.all(), promos = await freeGames();
      // From here on nothing waits, so an event is either still in db or in an email, never both or neither.
      db.transaction(() => {
        const out = [
          ...wishlistMail(people.filter((p) => p.mail.price)),
          ...freeMails(people.filter((p) => p.mail.free), promos),
          ...newMails(people.filter((p) => p.mail.new)),
        ];
        db.run('DELETE FROM events');
        if (out.length) (post ?? queue.add)(out);
      });
      return true;
    } catch (err) { console.warn('[email]', err.message); return false; } finally { announcing = false; }
  }

  /** Each person hears only about games that are on their own wishlist. */
  function wishlistMail(people) {
    const events = db.all("SELECT e.* FROM events e JOIN watches w ON w.client = e.client AND w.game = e.game WHERE e.kind = 'price' ORDER BY e.id");
    return people.flatMap((p) => {
      const changes = new Map();
      for (const e of events) {
        if (e.client !== p.client) continue;
        // Stores are checked one after the other: several changes in a round become one, from the first price to the last.
        const had = changes.get(e.game), g = games.get(e.game);
        changes.set(e.game, { id: g.id, name: g.name, before: had?.currency === e.currency ? had.before : e.before, price: e.price, currency: e.currency, store: e.store, url: g.offers[e.store]?.url });
      }
      const list = [...changes.values()].filter((c) => (c.currency === 'INR' ? Math.floor(c.before) !== Math.floor(c.price) : c.before !== c.price));
      return list.length ? addressed(priceChanges(mail.url, list), [p], true) : [];
    });
  }

  function freeMails(people, promos) {
    const now = Date.now(), before = db.getMeta('toldFree');
    // Name -> until when not to mention it again.
    const told = Object.fromEntries(Object.entries(before ?? {}).filter(([, until]) => until > now)), list = [];
    for (const e of db.all("SELECT * FROM events WHERE kind = 'free' ORDER BY id")) {
      const g = games.get(e.game), key = norm(g.name), o = monitor.publicGame(g).offers[e.store];
      if (told[key] || monitor.isDuplicate(g) || o?.status !== 'ok' || o.price !== 0) continue;
      told[key] = Math.max(now + 7 * 24 * HOUR, Date.parse(o.ends) || 0);
      list.push({ id: g.id, name: g.name, before: e.before, currency: e.currency, store: e.store, url: o.url, ends: o.ends });
    }
    // Epic's weekly free games are often not in the catalogue.
    for (const f of promos) {
      const key = norm(f.title);
      if (told[key] || !(f.original > 0)) continue;
      told[key] = Date.parse(f.ends);
      if (before) list.push({ id: monitor.byName.get(key)?.id, name: f.title, before: f.original, currency: 'INR', store: 'epic', url: f.url, ends: f.ends });
    }
    if (before || free.known) db.setMeta('toldFree', told);
    return list.length ? addressed(freeMail(mail.url, list), people) : [];
  }

  /** At most one of these an hour, because games are often added in groups. */
  function newMails(people) {
    const ready = db.getMeta('announcing');
    if (ready && Date.now() - (db.getMeta('newMail') ?? 0) < HOUR) return [];
    const known = new Set(db.all('SELECT name FROM announced').map((r) => r.name));
    const list = visible().filter((g) => !known.has(norm(g.name))).sort((a, b) => b.popularity - a.popularity);
    for (const g of list) db.run('INSERT OR IGNORE INTO announced VALUES (?)', norm(g.name));
    if (!ready || !list.length) return [];
    db.setMeta('newMail', Date.now());
    return addressed(newGames(mail.url, list.map((g) => {
      const store = best(g).winners[0], o = g.offers[store];
      return { id: g.id, name: g.name, price: o.approx ? games.get(g.id).offers[store].price : o.price, currency: o.approx ? 'GBP' : 'INR', store, url: o.url };
    })), people);
  }

  /* ---------- accounts ---------- */
  const userOf = async (req) => { const t = tokenOf(req); return t ? accounts.find(t) : undefined; };
  /** Whose wishlist this is: the account's when signed in, otherwise the one this browser made for itself. */
  const clientOf = async (req, v) => (await userOf(req))?.client ?? clientId(v);
  const publicUser = (u) => (u ? { name: u.name, email: u.email, mail: u.mail } : null);

  /** What someone saved before signing in moves to their account. */
  async function moveWishlist(from, to) {
    const had = new Set((await users.watches(to)).map((w) => w.game));
    for (const w of (await users.watches(from)).reverse()) {
      if (!games.has(w.game)) continue;
      if (!had.has(w.game)) await users.watch(to, w.game, w.target);
      await users.unwatch(from, w.game);
    }
    telegram?.move(from, to);
  }

  /* ---------- games ---------- */
  /** Find a game in every store by its name and add it to the catalogue. */
  async function addGame(name, appid, names = [name], added = () => {}) {
    const found = await compare({ name, names, appid });
    if (!Object.values(found.offers).some((o) => o.status === 'ok')) return null;
    await added(name, found);
    return monitor.addCompared(name, found);
  }

  /** The hand-picked games are also looked up one by one, to find listings the bulk lists miss. */
  async function completePicks(until = Infinity) {
    if (Date.now() - (db.getMeta('picks') ?? 0) < 24 * 3600e3) return;
    const queue = [...CATALOG];
    await Promise.all(Array.from({ length: 3 }, async () => {
      for (let g; Date.now() < until && (g = queue.shift());) await addGame(g.name, g.appid, g.names).catch((err) => console.warn(g.name, err.message));
    }));
    if (!queue.length) db.setMeta('picks', Date.now());
  }

  /**
   * Some games are in no list a store gives out, but the store does sell them. Popular games
   * without a price there are looked up by name, the best known first, and again after a week.
   */
  async function findMissing(until = Infinity, { stores = lookup, most = 300, top = 1500 } = {}) {
    const looked = db.getMeta('looked') ?? {}, week = 7 * 24 * 3600e3;
    let asked = false;
    const known = [...games.values()].filter((g) => !monitor.isDuplicate(g)).map((g) => [monitor.popularity(g), g]).sort((a, b) => b[0] - a[0]).slice(0, top).map(([, g]) => g);
    await Promise.all(Object.entries(stores).map(async ([store, find]) => {
      const done = looked[store] ??= {};
      const queue = known.filter((g) => g.offers[store]?.status !== 'ok' && !(Date.now() - done[g.id] < week)).slice(0, most);
      let fails = 0;
      asked ||= queue.length > 0;
      await Promise.all(Array.from({ length: 2 }, async () => {
        for (let g; Date.now() < until && fails < 5 && (g = queue.shift());) {
          try {
            const r = await find({ name: g.name, names: g.names });
            if (r?.price != null && r.refs) monitor.addCompared(g.name, { offers: { [store]: { status: 'ok', ...r } } });
            done[g.id] = Date.now();
            fails = 0;
          } catch (err) {
            console.warn(`[${store}] ${g.name}: ${err.message}`);
            fails = err.status === 429 || err.status === 403 ? 5 : fails + 1; // leave a store that is in trouble alone
          }
        }
      }));
    }));
    if (asked) db.setMeta('looked', looked);
  }

  /** Screenshots and scores are fetched the first time someone opens a game. */
  const detailing = new Map();
  function addDetails(g) {
    const appid = g.appid ?? g.offers.steam?.refs[0], ps = g.offers.playstation?.refs.find((r) => !r.startsWith('c:'));
    if (g.detailed || !(appid || ps)) return null;
    if (!detailing.has(g.id)) {
      detailing.set(g.id, (appid ? steam({ appid, names: g.names }) : psDetails(ps).then((info) => ({ info }))).then((r) => {
        if (r?.info && !appid) monitor.describe(g, r.info);
        else if (r?.info) { const { genres, ...info } = r.info; monitor.describe(g, info); if (info.screenshots?.length) g.screenshots = info.screenshots; }
        g.detailed = true;
        monitor.saveGame(g);
      }).catch((err) => console.warn('[details]', g.name, err.message)).finally(() => detailing.delete(g.id)));
    }
    return detailing.get(g.id);
  }

  /** Games known only from PlayStation have no date or genre yet: look those up gently, a few seconds apart. */
  async function fillGaps(until = Infinity) {
    for (const g of games.values()) {
      if (g.released || g.detailed || g.appid || !g.offers.playstation) continue;
      if (Date.now() > until) return;
      await addDetails(g);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  /* ---------- subscriptions ---------- */
  let pass = {};
  function usePass(lists) { pass = Object.fromEntries(Object.entries(lists ?? {}).map(([k, ids]) => [k, new Set(ids)])); }
  usePass(db.getMeta('pass')?.lists);
  async function refreshPass() {
    if (Date.now() - (db.getMeta('pass')?.at ?? 0) < 12 * 3600e3) return;
    try { const lists = await gamePassLists(); db.setMeta('pass', { at: Date.now(), lists }); usePass(lists); emit('catalogue', {}); } catch (err) { console.warn('[game pass]', err.message); }
  }
  const passOf = (g) => Object.keys(pass).filter((k) => g.offers.xbox?.refs.some((r) => pass[k].has(r)));

  /** Editions are looked up when a game is opened, and kept for 15 minutes. */
  const extras = new Map();
  function extrasOf(g) {
    const had = extras.get(g.id);
    if (had && Date.now() - had.at < 15 * 60e3) return had.job;
    if (extras.size > 500) extras.clear();
    const job = findExtras(g);
    extras.set(g.id, { at: Date.now(), job });
    job.then((r) => { if (r.failed.length) extras.delete(g.id); });
    return job;
  }

  /** Trailers hardly ever change, so they are kept for 12 hours. */
  const trailers = new Map();
  function trailerOf(g) {
    const had = trailers.get(g.id);
    if (had && Date.now() - had.at < 12 * 3600e3) return had.job;
    if (trailers.size > 2000) trailers.clear();
    const job = findTrailer(g, undefined, youtube);
    trailers.set(g.id, { at: Date.now(), job });
    job.then((r) => { if (r.failed) trailers.delete(g.id); });
    return job;
  }

  /** Games that share genres, preferring well-known ones at a similar price. */
  function similar(g, all) {
    const price = best(g)?.price ?? 0;
    return all.filter((x) => x.id !== g.id && x.image).map((x) => {
      const shared = x.genres.filter((k) => g.genres.includes(k)).length;
      if (!shared) return { score: 0 };
      const gap = Math.abs(Math.log((best(x).price + 100) / (price + 100)));
      return { x, score: 3 * shared / new Set([...x.genres, ...g.genres]).size + Math.min(x.popularity, 6) / 4 - Math.min(gap, 2) / 3 };
    }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 6).map((r) => slim(r.x));
  }

  const publicGame = (g) => ({ ...monitor.publicGame(g), pass: passOf(g) });
  const visible = () => [...games.values()].filter((g) => !monitor.isDuplicate(g)).map(publicGame).filter((g) => Object.values(g.offers).some((o) => o.status === 'ok'));
  /** The list only needs what a card shows. */
  const slim = ({ description, screenshots, developer, ...g }) => ({ ...g, screenshots: [], shot: screenshots?.[0] });

  /** The well-known game with the widest price gap between stores, where even the dearest has a sale. */
  function featured(list) {
    const local = STORE_IDS.filter((id) => id !== 'nintendo');
    return select([...list].sort((a, b) => b.popularity - a.popularity).slice(0, 250), { stores: local, sort: 'saving' }).find(({ game, best }) => {
      const offers = local.map((id) => game.offers[id]).filter((o) => o?.status === 'ok' && o.live);
      const high = offers.reduce((a, b) => (b.price > a.price ? b : a), { price: -1 });
      return game.image && offers.length >= 3 && best.price > 0 && high.price < high.original;
    })?.game;
  }

  const requirements = createRequirements({ db }), needs = (g) => requirements.needs(games.get(g.id));
  /** A visitor's PC: { gpu, cpu, ram, guess } as numbers. It is used for the answer and not kept. */
  const pcOf = (v) => { const n = (x) => (Number(x) > 0 && Number(x) < 1e6 ? Number(x) : null); return n(v?.gpu) ? { gpu: n(v.gpu), cpu: n(v.cpu), ram: n(v.ram), guess: !!Number(v.guess) } : null; };

  const knownGame = (id) => { const g = games.get(id); if (!g) throw new Bad('Game not found', 404); return g; };

  const chat = createChat({ games, visible, publicGame, isDuplicate: monitor.isDuplicate, record: monitor.record, freeGames, status, needs, specs: (g) => requirements.row(games.get(g.id)) });

  /** Answers a request to /api/. Returns false when there is no such address. */
  async function handle(req, res, url) {
    const q = url.searchParams;
    const route = `${req.method} ${url.pathname}`;

    if (route === 'GET /api/games') {
      const all = visible();
      const [gpu, cpu, ram, guess] = (q.get('pc') ?? '').split(','), pc = pcOf({ gpu, cpu, ram, guess }), run = q.get('run');
      const num = (k, d) => (q.get(k) ? Number(q.get(k)) : d);
      const list = select(all, {
        query: (q.get('q') ?? '').slice(0, 80), stores: q.has('stores') ? q.get('stores').split(',').filter((s) => STORE_IDS.includes(s)) : STORE_IDS,
        genre: q.get('genre') ?? '', collection: q.get('collection') ?? '', min: num('min', 0), max: num('max', Infinity), sale: q.get('sale') === '1', sort: q.get('sort') ?? 'popular',
        fits: pc && Object.hasOwn(RUNS, run ?? '') ? (g) => runs(run, pc, needs(g)) : null,
      });
      const show = Math.min(Math.max(num('show', PAGE), 1), 2000) || PAGE;
      return json(res, 200, { games: list.slice(0, show).map((x) => slim(x.game)), count: list.length, total: all.length });
    }
    if (route === 'GET /api/me') return json(res, 200, { google: google?.clientId ?? null, emails: !!mail, user: publicUser(await userOf(req)) });
    if (route === 'POST /api/login') {
      const b = await body(req);
      if (!google) throw new Bad('Signing in isn’t set up yet', 503);
      const who = await google.verify(b.credential);
      if (!who) throw new Bad('Google didn’t confirm this sign-in. Please try again', 401);
      const user = await accounts.signIn(who);
      // A full wishlist is no reason to refuse someone: what doesn't fit stays in this browser.
      if (b.client) await moveWishlist(clientId(b.client), user.client).catch((err) => { if (!(err instanceof Bad)) throw err; });
      res.setHeader('set-cookie', cookie(req, await accounts.open(user.id)));
      return json(res, 200, { user: publicUser(user) });
    }
    if (route === 'POST /api/logout') {
      await body(req);
      const t = tokenOf(req);
      if (t) await accounts.close(t);
      res.setHeader('set-cookie', cookie(req, null));
      return json(res, 200, { user: null });
    }
    if (route === 'POST /api/account') {
      const b = await body(req), user = await userOf(req);
      if (!user) throw new Bad('Please sign in again', 401);
      const choice = Object.fromEntries(Object.keys(user.mail).map((k) => [k, typeof b.mail?.[k] === 'boolean' ? b.mail[k] : user.mail[k]]));
      await accounts.setMail(user, choice);
      return json(res, 200, { user: publicUser({ ...user, mail: choice }) });
    }
    if (route === 'GET /api/home') {
      const all = visible();
      const f = featured(all);
      const genres = new Map();
      for (const g of all) for (const x of g.genres) genres.set(x, (genres.get(x) ?? 0) + 1);
      return json(res, 200, { hosted, polling, lan: lanUrls(), status: status(), feature: f ?? null, free: await freeGames(), genres: [...genres].filter(([, n]) => n >= 3 || all.length < 200).map(([g]) => g).sort() });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/game/')) {
      const g = knownGame(decodeURIComponent(url.pathname.slice(10)));
      await Promise.race([Promise.all([addDetails(g), requirements.load(g)]), new Promise((r) => setTimeout(r, 2500))]);
      const watch = q.has('client') ? (await users.watches(await clientOf(req, q.get('client')))).find((w) => w.game === g.id) : null;
      const game = publicGame(g);
      return json(res, 200, { game, history: monitor.history(g.id), record: monitor.record(g.id) ?? null, watch: watch ?? null, specs: requirements.row(g) ?? null, onSteam: !!(g.appid ?? g.offers.steam?.refs[0]), similar: similar(game, visible()) });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/extras/')) return json(res, 200, await extrasOf(knownGame(decodeURIComponent(url.pathname.slice(12)))));
    if (req.method === 'GET' && url.pathname.startsWith('/api/trailer/')) return json(res, 200, await trailerOf(knownGame(decodeURIComponent(url.pathname.slice(13)))));
    if (route === 'GET /api/wishlist') {
      const list = (await users.watches(await clientOf(req, q.get('client')))).filter((w) => games.has(w.game));
      return json(res, 200, { items: list.map((w) => ({ game: slim(publicGame(games.get(w.game))), target: w.target, record: monitor.record(w.game) ?? null })) });
    }
    if (!telegram && url.pathname === '/api/telegram') return json(res, 200, { off: true });
    if (route === 'GET /api/telegram') return json(res, 200, { ...telegram.state(await clientOf(req, q.get('client'))), local: isLocal(req) });
    if (route === 'POST /api/telegram') {
      const b = await body(req), c = await clientOf(req, b.client);
      if (b.action === 'token' && !isLocal(req)) throw new Bad('Set this up on the PC that runs the site', 403);
      try {
        if (b.action === 'token') await telegram.setup(String(b.token ?? '').trim());
        else if (b.action === 'unlink') telegram.unlink(c);
        else if (b.action === 'test') await telegram.send(c, 'This is a test from Game price check.');
        else if (b.action === 'link' && telegram.state(c).bot) return json(res, 200, { url: telegram.link(c) });
        else throw new Error('Set up a bot first');
      } catch (err) { throw new Bad(err.message); }
      return json(res, 200, { ...telegram.state(c), local: isLocal(req) });
    }
    if (route === 'GET /api/status') return json(res, 200, status());
    if (route === 'GET /api/alerts') {
      const c = await clientOf(req, q.get('client'));
      return json(res, 200, { alerts: await users.alerts(c), watches: (await users.watches(c)).map((w) => ({ ...w, name: games.get(w.game)?.name ?? w.game })) });
    }
    if (route === 'POST /api/alerts/read') {
      await users.readAlerts(await clientOf(req, (await body(req)).client));
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/watch') {
      const b = await body(req), c = await clientOf(req, b.client), g = knownGame(b.game);
      if (b.on === false) { await users.unwatch(c, g.id); return json(res, 200, { watch: null }); }
      const target = b.target == null ? null : Number(b.target);
      if (target !== null && !(target >= 0 && target < 1e6)) throw new Bad('Enter a target price in rupees');
      await users.watch(c, g.id, target);
      return json(res, 200, { watch: { game: g.id, target } });
    }
    // Suggestions while typing come from the catalogue only, so they are instant and cost the stores nothing.
    if (route === 'GET /api/suggest') {
      const text = (q.get('q') ?? '').trim().slice(0, 80);
      const found = [];
      for (const g of games.values()) {
        const rank = closeness(g.name, text);
        if (rank === 9 || monitor.isDuplicate(g)) continue;
        const game = publicGame(g);
        if (best(game)) found.push({ rank, game });
      }
      found.sort((a, b) => a.rank - b.rank || b.game.popularity - a.game.popularity);
      return json(res, 200, { games: found.slice(0, 8).map((x) => slim(x.game)) });
    }
    if (route === 'POST /api/chat') {
      const b = await body(req), text = typeof b.text === 'string' ? b.text.trim().slice(0, 300) : '';
      if (!text) throw new Bad('Write a question first');
      const c = await clientOf(req, b.client);
      const r = await chat.reply({ text, context: b.context, range: b.range, pc: pcOf(b.pc), pcWords: { gpu: String(b.pc?.names?.gpu ?? '').slice(0, 80), cpu: String(b.pc?.names?.cpu ?? '').slice(0, 80) }, mine: STORE_IDS.filter((s) => Array.isArray(b.mine) && b.mine.includes(s)),
        watches: () => users.watches(c), watch: (id, on, target) => (on ? users.watch(c, id, target) : users.unwatch(c, id)) });
      return json(res, 200, { ...r, cards: r.cards.map((x) => ({ why: x.why, game: slim(publicGame(games.get(x.id))) })) });
    }
    if (route === 'GET /api/search') {
      const text = (q.get('q') ?? '').trim().slice(0, 80);
      if (text.length < 2) return json(res, 200, { results: [] });
      try {
        return json(res, 200, { results: (await suggest(text)).filter((r) => !monitor.byName.has(norm(r.name))) });
      } catch (err) { throw new Bad(err.message, 502); }
    }
    if (route === 'POST /api/compare') {
      const b = await body(req);
      const name = typeof b.name === 'string' ? b.name.trim() : '';
      if (!norm(name) || name.length > 120) throw new Bad('Invalid game name');
      const g = monitor.byName.get(norm(name)) ?? await addGame(name, Number.isSafeInteger(b.appid) && b.appid > 0 ? b.appid : undefined, [name], onAdded);
      if (!g) throw new Bad(`No store has a price for ${name} right now`, 404);
      return json(res, 200, { id: g.id });
    }
    return false;
  }

  return { monitor, handle, findMissing, clientOf, announce, step };
}
