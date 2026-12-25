// The price monitor. Runs inside the server, so it keeps checking with no browser open.
import { CATALOG } from './catalog.mjs';
import { norm, slug } from './match.mjs';
import { isListable } from './sources.mjs';

const MINUTE = 60e3;
export const INTERVAL = 5 * MINUTE;
/** A price not confirmed for this long is shown as "last known", not live. */
export const LIVE_FOR = 3 * INTERVAL + MINUTE;
/** The most popular games, and all watched ones, are checked every time. The others take turns: every 30 minutes. */
const HOT_GAMES = Number(process.env.HOT_GAMES) > 0 ? Number(process.env.HOT_GAMES) : 1000;
const TURNS = 6;
const LIVE_FOR_SLOW = LIVE_FOR + TURNS * INTERVAL;
const turnOf = (id) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % TURNS;
/** Raise this when the way stores are listed changes, so that saved catalogues are listed again at once. */
const LISTS = 2;
const DISCOVER_EVERY = 12 * 60 * MINUTE;
const INFO = ['description', 'image', 'genres', 'released', 'developer', 'metacritic', 'stars', 'reviews', 'screenshots', 'appid', 'detailed'];

export function createMonitor({ db, sources, rate, now = Date.now, emit = () => {}, onAlert = () => {}, afterDiscover = async () => {}, log = console, interval = INTERVAL, everything = false, track = false, afterStep = async () => {} }) {
  // track: also write down price changes and games that become free, for the emails. afterStep runs after each step of a round.
  // everything: check every game each time, instead of taking turns. Used where checks are further apart.
  const liveFor = 3 * interval + MINUTE;
  const ids = Object.keys(sources);
  const games = new Map();
  const byName = new Map(); // normalised title -> game
  const state = Object.fromEntries(ids.map((id) => [id, { lastSuccess: null, error: null, fails: 0, retryAt: 0, busy: false, tracked: 0, ...db.getMeta(`store:${id}`), busy: false }]));
  let fx = db.getMeta('fx') ?? null, building = false, checking = false, nextCheck = 0, lastCheck = db.getMeta('lastCheck') ?? null, cycle = 0;
  if (db.getMeta('lists') !== LISTS) { for (const id of ids) db.setMeta(`discover:${id}`, 0); db.setMeta('lists', LISTS); }

  /* ---------- games ---------- */
  function remember(g) {
    games.set(g.id, g);
    for (const n of g.names) { const had = byName.get(norm(n)); if (!had || better(g, had)) byName.set(norm(n), g); }
  }
  const better = (a, b) => (!!a.appid - !!b.appid || a.popularity - b.popularity) > 0;
  /** Two entries can turn out to be one game. The lesser one keeps working for wishlists and links, but isn't listed. */
  const isDuplicate = (g) => { const main = byName.get(norm(g.name)); return !!main && main !== g; };
  for (const r of db.all('SELECT * FROM games')) remember({ id: r.id, name: r.name, names: JSON.parse(r.names), ...JSON.parse(r.info), popularity: r.popularity, added: r.added, offers: {} });
  for (const r of db.all('SELECT * FROM offers')) {
    const g = games.get(r.game);
    if (g) g.offers[r.store] = { ...r, refs: JSON.parse(r.refs), saleSince: r.sale_since };
  }

  function saveGame(g) {
    db.run('INSERT INTO games VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, names = excluded.names, info = excluded.info, popularity = excluded.popularity',
      g.id, g.name, JSON.stringify(g.names), JSON.stringify(Object.fromEntries(INFO.map((k) => [k, g[k]]))), g.popularity ?? 0, g.added);
  }
  function saveOffer(g, store) {
    const o = g.offers[store];
    db.run(`INSERT INTO offers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (game, store) DO UPDATE SET refs = excluded.refs, status = excluded.status, price = excluded.price,
      original = excluded.original, currency = excluded.currency, url = excluded.url, ends = excluded.ends, checked = excluded.checked, previous = excluded.previous, changed = excluded.changed, sale_since = excluded.sale_since, fingerprint = excluded.fingerprint`,
    g.id, store, JSON.stringify(o.refs), o.status, o.price ?? null, o.original ?? null, o.currency ?? null, o.url ?? null, o.ends ?? null, o.checked ?? null, o.previous ?? null, o.changed ?? null, o.saleSince ?? null, o.fingerprint ?? null);
  }

  function create(name, names = [name]) {
    const g = { id: slug(name), name, names, genres: [], screenshots: [], popularity: 0, added: now(), offers: {} };
    if (games.has(g.id)) return games.get(g.id);
    remember(g);
    return g;
  }
  /** Fill in missing details. The earliest known release date wins: ports come later. */
  function describe(g, r) {
    for (const k of INFO) if (k !== 'released' && r[k] !== undefined && (g[k] === undefined || g[k]?.length === 0)) g[k] = r[k];
    const t = typeof r.released === 'number' ? r.released : new Date(r.released ?? NaN).getTime();
    if (t > 0 && !(g.released <= t)) g.released = t;
  }
  const RELINKED = 'relinked';
  function link(g, store, refs, url) {
    const o = g.offers[store] ??= { status: 'new', refs: [] };
    const all = [...new Set([...o.refs, ...refs])].slice(0, 6);
    // Steam and Epic sell one product per game; the first, most popular match is kept.
    if (o.refs.length && (store === 'steam' || store === 'epic')) return;
    if (all.length !== o.refs.length) { o.refs = all; o.fingerprint = RELINKED; }
    if (url) o.url ??= url;
  }

  /** Add the stores' listings to the catalogue. Safe to repeat. */
  function merge(lists) {
    const before = games.size, score = new Map();
    db.transaction(() => {
      for (const c of CATALOG) { const g = byName.get(norm(c.name)) ?? create(c.name, c.names); g.names = [...new Set([...g.names, ...c.names])]; remember(g); }
      for (const [, list] of lists) for (const r of list) if (r.include && isListable(r.name) && norm(r.name) && !byName.has(norm(r.name))) create(r.name);
      for (const [store, list] of lists) for (const r of list) {
        const g = byName.get(norm(r.name));
        if (!g) continue;
        link(g, store, r.refs, r.url);
        describe(g, r);
        if (r.rank !== undefined) { const s = score.get(g) ?? {}; s[store] = Math.max(s[store] ?? 0, 100 / (r.rank + 40)); score.set(g, s); }
      }
      for (const [g, s] of score) g.popularity = Object.values(s).reduce((a, b) => a + b, 0);
      for (const g of games.values()) { saveGame(g); for (const store in g.offers) saveOffer(g, store); }
    });
    return games.size - before;
  }

  /* ---------- prices ---------- */
  /** Record what a store said about one game. Returns true if the price changed. */
  function apply(g, store, r, fingerprint) {
    const o = g.offers[store], t = now();
    // With another listing of the same game added, a different price isn't a price change.
    const relinked = o.fingerprint === RELINKED;
    o.checked = t;
    if (relinked && fingerprint === undefined) o.fingerprint = null;
    if (fingerprint !== undefined) o.fingerprint = fingerprint;
    if (r === undefined) return false;
    if (r === null) { const had = o.status === 'ok'; o.status = 'none'; return had; }
    const { price, original, currency = 'INR' } = r;
    const known = o.price != null && o.currency === currency;
    const changed = !known || o.price !== price || o.original !== original;
    const returned = o.status !== 'ok';
    if (changed) {
      if (relinked && known && db.get('SELECT COUNT(*) n FROM history WHERE game = ? AND store = ?', g.id, store).n === 1) db.run('DELETE FROM history WHERE game = ? AND store = ?', g.id, store);
      db.run('INSERT INTO history VALUES (?, ?, ?, ?, ?, ?)', g.id, store, t, price, original, currency);
      if (known && !relinked && o.price !== price) { o.previous = o.price; o.changed = t; }
      if (known && !relinked && price < original && !(o.price < o.original)) o.saleSince = t;
    }
    if (!(price < original)) o.saleSince = null;
    // Listings without an end date don't erase one that a more detailed page gave for the same price.
    const ends = r.ends ?? (changed || !(price < original) ? null : o.ends);
    Object.assign(o, { status: 'ok', price, original, currency, url: r.url ?? o.url ?? null, ends });
    return changed || returned;
  }

  /** Cheapest rupee price. Nintendo's converted price is an estimate, so it never counts here. */
  function lowest(g) {
    let best = null;
    for (const [store, o] of Object.entries(publicOffers(g))) if (o.status === 'ok' && !o.approx && (!best || o.price < best.price)) best = { store, price: o.price };
    return best;
  }

  const happened = (kind, client, g, store, before, price, currency) => { if (track) db.run('INSERT INTO events (kind, client, game, store, before, price, currency) VALUES (?, ?, ?, ?, ?, ?, ?)', kind, client, g.id, store, before, price, currency); };

  /** moved: games whose price in this store is different from the last one known there. */
  function notify(changed, moved, store) {
    for (const g of changed) for (const w of db.all('SELECT * FROM watches WHERE game = ?', g.id)) {
      const b = lowest(g), o = g.offers[store];
      // Sold in pounds only: there is no rupee price to follow, so follow the store's own.
      if (!b && moved.has(g) && o.status === 'ok') happened('price', w.client, g, store, o.previous, o.price, o.currency);
      if (!b || b.price === w.seen) continue;
      db.run('UPDATE watches SET seen = ? WHERE client = ? AND game = ?', b.price, w.client, g.id);
      if (w.seen != null) happened('price', w.client, g, b.store, w.seen, b.price, 'INR');
      if (w.seen == null || b.price > w.seen) continue;
      const kind = w.target != null && b.price <= w.target && w.seen > w.target ? 'target' : 'cheaper';
      const at = now();
      const { lastInsertRowid } = db.run('INSERT INTO alerts (client, game, kind, store, price, before, at) VALUES (?, ?, ?, ?, ?, ?, ?)', w.client, g.id, kind, b.store, b.price, w.seen, at);
      const alert = { id: Number(lastInsertRowid), game: g.id, name: g.name, kind, store: b.store, price: b.price, before: w.seen, at };
      emit('alert', alert, w.client);
      onAlert(w.client, alert);
    }
  }

  const popularity = (g) => g.popularity + 0.6 * Math.log10(Math.max(g.reviews?.count ?? 0, g.stars?.count ?? 0) + 1);
  async function checkStore(store, full = true) {
    const s = state[store];
    if (s.busy || now() < s.retryAt) return;
    s.busy = true;
    const watched = new Set(db.all('SELECT DISTINCT game FROM watches').map((w) => w.game));
    const hot = new Set([...watched, ...[...games.values()].map((g) => [popularity(g), g.id]).sort((a, b) => b[0] - a[0]).slice(0, HOT_GAMES).map(([, id]) => id)]);
    const all = [...games.values()].filter((g) => g.offers[store]?.refs.length);
    s.tracked = all.length;
    const { paged } = sources[store];
    const items = all.filter((g) => full || paged || hot.has(g.id) || turnOf(g.id) === cycle % TURNS || !g.offers[store].checked)
      .map((g) => { const o = g.offers[store]; return { id: g.id, refs: o.refs, fingerprint: o.fingerprint, checked: o.checked, watched: watched.has(g.id) }; });
    const results = [];
    let error = null, summary = null;
    try {
      if (items.length) summary = await sources[store].refresh(items, (id, r, fingerprint = r?.fingerprint) => results.push([id, r, fingerprint]), { full, cycle, turns: TURNS, ...(everything && { singles: 200 }) });
    } catch (err) { error = err; }

    for (const g of all) g.offers[store].slow = !everything && (paged ? !!summary?.slow?.has(g.id) : !hot.has(g.id));
    const changed = new Set(), moved = new Set();
    db.transaction(() => {
      for (const [id, r, fingerprint] of results) {
        const g = games.get(id);
        if (!g) continue;
        const o = g.offers[store], was = o.changed;
        if (apply(g, store, r, fingerprint)) changed.add(g);
        if (o.changed !== was) {
          moved.add(g);
          // Free in a second store as well isn't news.
          if (o.price === 0 && o.previous > 0 && !Object.entries(publicOffers(g)).some(([s, x]) => s !== store && x.price === 0)) happened('free', null, g, store, o.previous, 0, o.currency);
        }
        saveOffer(g, store);
      }
      notify(changed, moved, store);
    });
    if (error) {
      s.fails++;
      s.error = error.status ? `The store answered ${error.status}` : 'The store could not be reached';
      // Wait 5, 10, 20, 40, then 60 minutes, or as long as the store asks.
      s.retryAt = now() + Math.max(error.retryAfter ?? 0, Math.min(2 ** (s.fails - 1) * INTERVAL, 60 * MINUTE)) - 10e3;
      log.warn(`[${store}] ${error.message}; next try in ${Math.round((s.retryAt - now()) / MINUTE)} min`);
    } else if (items.length) {
      Object.assign(s, { fails: 0, retryAt: 0, lastSuccess: now(), error: summary?.failed ? `${summary.failed} of ${summary.jobs} requests failed` : null });
    }
    s.busy = false;
    db.setMeta(`store:${store}`, { lastSuccess: s.lastSuccess, error: s.error, fails: s.fails, retryAt: s.retryAt, tracked: s.tracked });
    emit('prices', { store, changed: [...changed].map((g) => g.id) });
    return { checked: results.length, changed: changed.size };
  }

  async function check() {
    if (checking) return;
    checking = true;
    const start = now();
    emit('status', status());
    try {
      try { fx = { rate: await rate(), at: now() }; db.setMeta('fx', fx); } catch (err) { log.warn('[exchange rate]', err.message); }
      const r = await Promise.all(ids.map((id) => checkStore(id, everything || cycle === 0)));
      cycle++;
      lastCheck = now();
      db.setMeta('lastCheck', lastCheck);
      log.log(`${new Date(lastCheck).toLocaleTimeString()} checked ${r.reduce((n, x) => n + (x?.checked ?? 0), 0)} prices in ${Math.round((lastCheck - start) / 1000)}s, ${r.reduce((n, x) => n + (x?.changed ?? 0), 0)} changed`);
    } finally {
      checking = false;
      emit('status', status());
    }
  }

  const overdue = () => ids.filter((id) => now() >= (db.getMeta(`discover:${id}`) ?? 0));
  async function discover(which = ids) {
    if (building || !which.length) return;
    building = true;
    emit('status', status());
    const lists = new Map();
    try {
      await Promise.all(which.map(async (id) => {
        db.setMeta(`discover:${id}`, now() + 30 * MINUTE); // try again soon if this fails
        try {
          const list = await sources[id].discover();
          lists.set(id, list);
          log.log(`[${id}] listed ${list.length} games, ${merge(lists)} new`);
          if (list.length) db.setMeta(`discover:${id}`, now() + DISCOVER_EVERY);
          await checkStore(id);
        } catch (err) { log.warn(`[${id}] listing failed: ${err.message}`); }
      }));
      merge(lists); // once more, now that every store's games are known
    } finally {
      building = false;
    }
    log.log(`The catalogue has ${games.size} games.`);
    emit('catalogue', {});
  }

  /** Add one game found by search. compared is the result of compare() for it. */
  function addCompared(name, compared) {
    const g = byName.get(norm(name)) ?? create(name);
    db.transaction(() => {
      describe(g, { ...compared, genres: undefined });
      if (!g.genres.length) g.genres = compared.genres ?? [];
      for (const [store, o] of Object.entries(compared.offers)) {
        if (o.status !== 'ok' || !o.refs) continue;
        const had = g.offers[store]?.refs.length;
        link(g, store, o.refs, o.url);
        // This price is for one listing. If others are known, leave the price to the next check, which compares them all.
        if (!had) apply(g, store, { ...(o.native ?? { price: o.price, original: o.original }), url: o.url, ends: o.ends });
      }
      saveGame(g);
      for (const store in g.offers) saveOffer(g, store);
    });
    return g;
  }

  /* ---------- scheduler ---------- */
  let timer = null, finishing = false;
  /** Slower extra look-ups. They can outlast a tick, and carry on after a restart. */
  async function finish() {
    if (finishing) return;
    finishing = true;
    try { await afterDiscover(); } finally { finishing = false; }
  }
  /**
   * One round without the clock, for hosts that only run code while answering a request.
   * save() is called after each step, so a round that is cut short keeps what it finished.
   */
  async function round({ until, save }) {
    await check();
    await save();
    // Epic only adds prices to games other stores list, so it goes last.
    const order = overdue().sort((a, b) => (a === 'epic') - (b === 'epic'));
    for (const id of order) {
      if (now() > until) return false;
      await discover([id]);
      await save();
    }
    await afterDiscover(until);
    await save();
    return true;
  }
  function start() {
    const tick = () => {
      // Compare with the clock rather than counting ticks, so it catches up after the PC sleeps.
      if (now() < nextCheck) return;
      nextCheck = now() + INTERVAL;
      check()
        .then(afterStep)
        .then(() => discover(overdue()))
        .then(afterStep)
        .then(finish)
        .catch((err) => log.error('Price check failed:', err));
    };
    tick();
    timer = setInterval(tick, 1000);
  }

  /* ---------- what the website sees ---------- */
  function publicOffers(g) {
    const out = {}, t = now();
    for (const [store, o] of Object.entries(g.offers)) {
      if (o.status !== 'ok') { out[store] = { status: 'none', checked: o.checked }; continue; }
      const foreign = o.currency === 'GBP';
      if (foreign && !fx) { out[store] = { status: 'none', checked: o.checked }; continue; }
      const k = foreign ? fx.rate : 1;
      const diff = o.changed ? (o.price - o.previous) : 0;
      out[store] = {
        status: 'ok', price: foreign ? Math.round(o.price * k) : o.price, original: foreign ? Math.round(o.original * k) : o.original, url: o.url, ends: o.ends, checked: o.checked, live: t - o.checked < (o.slow ? LIVE_FOR_SLOW : liveFor),
        change: diff ? { amount: foreign ? Math.round(Math.abs(diff) * 100) / 100 : Math.abs(diff), down: diff < 0, at: o.changed } : null, saleSince: o.saleSince,
        ...(foreign && { approx: true, local: `£${o.price.toFixed(2)}`, localOriginal: `£${o.original.toFixed(2)}` }),
      };
    }
    // A game that others sell isn't free somewhere else: that is a trial or a placeholder.
    // Steam says outright whether a game is free, so it is trusted.
    if (Object.values(out).some((o) => o.original > 0)) for (const s in out) if (s !== 'steam' && out[s].original === 0) out[s] = { status: 'none', checked: out[s].checked };
    // Epic also reports 0 for some paid games it doesn't sell here, so its "free" needs another store to agree.
    if (out.epic?.original === 0 && !Object.entries(out).some(([s, o]) => s !== 'epic' && o.original === 0)) out.epic = { status: 'none', checked: out.epic.checked };
    return out;
  }
  const publicGame = (g) => {
    const { names, offers, detailed, ...rest } = g;
    // Store charts show what's popular today, and review counts what has been popular for years.
    return { ...rest, popularity: popularity(g), offers: publicOffers(g), checked: Math.max(0, ...Object.values(offers).map((o) => o.checked ?? 0)) };
  };
  const status = () => ({
    lastCheck, nextCheck, interval, checking, building, games: games.size,
    stores: Object.fromEntries(ids.map((id) => [id, { lastSuccess: state[id].lastSuccess, error: state[id].error, tracked: state[id].tracked, retryAt: state[id].retryAt > now() ? state[id].retryAt : null }])),
  });

  return {
    games, byName, isDuplicate, popularity, round, start, stop: () => clearInterval(timer), check, checkStore, discover, merge, apply, addCompared, saveGame, describe, lowest, publicGame, status,
    /** Lowest rupee price ever recorded for a game, and when recording began. */
    record(id) {
      const low = db.get("SELECT price, at FROM history WHERE game = ? AND currency = 'INR' ORDER BY price, at LIMIT 1", id);
      return low && { low: low.price, lowAt: low.at, since: db.get("SELECT MIN(at) t FROM history WHERE game = ? AND currency = 'INR'", id).t };
    },
    history: (id) => db.all('SELECT store, at, price, original, currency FROM history WHERE game = ? ORDER BY at', id),
    watch(client, id, target) {
      db.run('INSERT INTO watches VALUES (?, ?, ?, ?, ?) ON CONFLICT (client, game) DO UPDATE SET target = excluded.target, seen = excluded.seen', client, id, target, lowest(games.get(id))?.price ?? null, now());
    },
    unwatch: (client, id) => db.run('DELETE FROM watches WHERE client = ? AND game = ?', client, id),
    watches: (client) => db.all('SELECT game, target FROM watches WHERE client = ? ORDER BY at DESC', client),
    alerts: (client) => db.all('SELECT id, game, kind, store, price, before, at, read FROM alerts WHERE client = ? ORDER BY at DESC, id DESC LIMIT 50', client).map((a) => ({ ...a, name: games.get(a.game)?.name ?? a.game })),
    readAlerts: (client) => db.run('UPDATE alerts SET read = 1 WHERE client = ?', client),
  };
}
