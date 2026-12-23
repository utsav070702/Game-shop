import http from 'node:http';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG } from './lib/catalog.mjs';
import { compare } from './lib/compare.mjs';
import { openDb } from './lib/db.mjs';
import { findExtras, gamePassLists } from './lib/extras.mjs';
import { norm } from './lib/match.mjs';
import { createMonitor } from './lib/monitor.mjs';
import { psDetails, SOURCES } from './lib/sources.mjs';
import { createTelegram } from './lib/telegram.mjs';
import { epicFreeGames, gbpToInr, steam, suggest } from './lib/stores.mjs';
import { best, closeness, rupees, select, STORE_IDS, STORES } from './public/pricing.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
// Only this PC can open the site, unless start-phone.bat opens it to the home network.
const HOST = process.env.HOST || '127.0.0.1';
const DATA = path.dirname(process.env.DB_FILE || path.join(ROOT, 'data', 'prices.db'));
const PAGE = 48;

/* ---------- live updates to open pages ---------- */
const listeners = new Set();
function emit(event, data, client) {
  for (const l of listeners) if (!client || l.client === client) l.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
setInterval(() => { for (const l of listeners) l.res.write(': still here\n\n'); }, 25e3).unref();

const db = openDb(process.env.DB_FILE || path.join(ROOT, 'data', 'prices.db'));
const telegram = createTelegram({ db, file: path.join(DATA, 'telegram.json'), onLinked: (client) => emit('telegram', {}, client) });
const onAlert = (client, a) => telegram.send(client, `${a.name}\n${a.kind === 'target' ? 'Reached your target price' : 'Now cheaper'}: ${rupees(a.price)} on ${STORES[a.store].name}, was ${rupees(a.before)}\n${games.get(a.game)?.offers[a.store]?.url ?? ''}`)
  .catch((err) => console.warn('[telegram]', err.message));
const monitor = createMonitor({ db, sources: SOURCES, rate: gbpToInr, emit, onAlert, afterDiscover: async () => { await refreshPass(); await completePicks(); await fillGaps(); } });
const { games } = monitor;

/* ---------- Epic's free games ---------- */
let free = { at: 0, list: [] };
async function freeGames() {
  if (Date.now() - free.at > 5 * 60e3) {
    free.at = Date.now();
    try { free.list = await epicFreeGames(); } catch (err) { console.warn('[epic free]', err.message); }
  }
  return free.list.filter((f) => new Date(f.ends) > Date.now());
}

/* ---------- games ---------- */
/** Find a game in every store by its name and add it to the catalogue. */
async function addGame(name, appid, names = [name]) {
  const found = await compare({ name, names, appid });
  if (!Object.values(found.offers).some((o) => o.status === 'ok')) return null;
  return monitor.addCompared(name, found);
}

/** The hand-picked games are also looked up one by one, to find listings the bulk lists miss. */
async function completePicks() {
  if (Date.now() - (db.getMeta('picks') ?? 0) < 24 * 3600e3) return;
  const queue = [...CATALOG];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let g; (g = queue.shift());) await addGame(g.name, g.appid, g.names).catch((err) => console.warn(g.name, err.message));
  }));
  db.setMeta('picks', Date.now());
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
async function fillGaps() {
  for (const g of games.values()) {
    if (g.released || g.detailed || g.appid || !g.offers.playstation) continue;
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

/* ---------- daily backup ---------- */
async function backup() {
  const dir = path.join(DATA, 'backups'), file = path.join(dir, `prices-${new Date().toLocaleDateString('en-CA')}.db`);
  await mkdir(dir, { recursive: true });
  const had = (await readdir(dir)).filter((f) => /^prices-\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
  if (had.includes(path.basename(file))) return;
  db.run(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  for (const f of had.slice(0, -6)) await rm(path.join(dir, f)); // keep the last 7
}

const publicGame = (g) => ({ ...monitor.publicGame(g), pass: passOf(g) });
const visible = () => [...games.values()].map(publicGame).filter((g) => Object.values(g.offers).some((o) => o.status === 'ok'));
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

/* ---------- http ---------- */
const TYPES = { '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
class Bad extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

async function body(req) {
  // Requiring JSON stops other websites from posting here: browsers ask first, and get no permission.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Bad('JSON only', 415);
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 2000) throw new Bad('Request too large', 413);
  }
  try { const v = JSON.parse(raw); if (v && typeof v === 'object') return v; } catch { /* below */ }
  throw new Bad('Invalid request');
}
const clientId = (v) => { if (!/^[\w-]{16,64}$/.test(v ?? '')) throw new Bad('Invalid client'); return v; };
const knownGame = (id) => { const g = games.get(id); if (!g) throw new Bad('Game not found', 404); return g; };

const isLocal = (req) => /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress ?? '');
/** Addresses another device on the home network can use, when it is allowed to. */
const lanUrls = () => (HOST === '127.0.0.1' ? [] : Object.values(os.networkInterfaces()).flat().filter((n) => n.family === 'IPv4' && !n.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(n.address)).map((n) => `http://${n.address}:${PORT}/`));

async function handle(req, res) {
  // A web address that merely points at this PC must not be able to read the site.
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (!/^(localhost|\d+\.\d+\.\d+\.\d+|\[::1\])$/.test(host) && host !== process.env.SITE_HOST) throw new Bad('Unknown address', 403);
  const url = new URL(req.url, 'http://localhost'), q = url.searchParams;
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /api/games') {
    const all = visible();
    const num = (k, d) => (q.get(k) ? Number(q.get(k)) : d);
    const list = select(all, {
      query: (q.get('q') ?? '').slice(0, 80), stores: q.has('stores') ? q.get('stores').split(',').filter((s) => STORE_IDS.includes(s)) : STORE_IDS,
      genre: q.get('genre') ?? '', collection: q.get('collection') ?? '', min: num('min', 0), max: num('max', Infinity), sale: q.get('sale') === '1', sort: q.get('sort') ?? 'popular',
    });
    const show = Math.min(Math.max(num('show', PAGE), 1), 2000) || PAGE;
    return json(res, 200, { games: list.slice(0, show).map((x) => slim(x.game)), count: list.length, total: all.length });
  }
  if (route === 'GET /api/home') {
    const all = visible();
    const f = featured(all);
    const genres = new Map();
    for (const g of all) for (const x of g.genres) genres.set(x, (genres.get(x) ?? 0) + 1);
    return json(res, 200, { lan: lanUrls(), status: monitor.status(), feature: f ?? null, free: await freeGames(), genres: [...genres].filter(([, n]) => n >= 3 || all.length < 200).map(([g]) => g).sort() });
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/game/')) {
    const g = knownGame(decodeURIComponent(url.pathname.slice(10)));
    await Promise.race([addDetails(g), new Promise((r) => setTimeout(r, 2500))]);
    const watch = q.has('client') ? monitor.watches(clientId(q.get('client'))).find((w) => w.game === g.id) : null;
    const game = publicGame(g);
    return json(res, 200, { game, history: monitor.history(g.id), record: monitor.record(g.id) ?? null, watch: watch ?? null, similar: similar(game, visible()) });
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/extras/')) return json(res, 200, await extrasOf(knownGame(decodeURIComponent(url.pathname.slice(12)))));
  if (route === 'GET /api/wishlist') {
    const list = monitor.watches(clientId(q.get('client'))).filter((w) => games.has(w.game));
    return json(res, 200, { items: list.map((w) => ({ game: slim(publicGame(games.get(w.game))), target: w.target, record: monitor.record(w.game) ?? null })) });
  }
  if (route === 'GET /api/telegram') return json(res, 200, { ...telegram.state(clientId(q.get('client'))), local: isLocal(req) });
  if (route === 'POST /api/telegram') {
    const b = await body(req), c = clientId(b.client);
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
  if (route === 'GET /api/events') {
    const l = { res, client: clientId(q.get('client')) };
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(`event: status\ndata: ${JSON.stringify(monitor.status())}\n\n`);
    listeners.add(l);
    req.on('close', () => listeners.delete(l));
    return;
  }
  if (route === 'GET /api/alerts') {
    const c = clientId(q.get('client'));
    return json(res, 200, { alerts: monitor.alerts(c), watches: monitor.watches(c).map((w) => ({ ...w, name: games.get(w.game)?.name ?? w.game })) });
  }
  if (route === 'POST /api/alerts/read') {
    monitor.readAlerts(clientId((await body(req)).client));
    return json(res, 200, { ok: true });
  }
  if (route === 'POST /api/watch') {
    const b = await body(req), c = clientId(b.client), g = knownGame(b.game);
    if (b.on === false) { monitor.unwatch(c, g.id); return json(res, 200, { watch: null }); }
    const target = b.target == null ? null : Number(b.target);
    if (target !== null && !(target >= 0 && target < 1e6)) throw new Bad('Enter a target price in rupees');
    monitor.watch(c, g.id, target);
    return json(res, 200, { watch: { game: g.id, target } });
  }
  // Suggestions while typing come from the catalogue only, so they are instant and cost the stores nothing.
  if (route === 'GET /api/suggest') {
    const text = (q.get('q') ?? '').trim().slice(0, 80);
    const found = [];
    for (const g of games.values()) {
      const rank = closeness(g.name, text);
      if (rank === 9) continue;
      const game = publicGame(g);
      if (best(game)) found.push({ rank, game });
    }
    found.sort((a, b) => a.rank - b.rank || b.game.popularity - a.game.popularity);
    return json(res, 200, { games: found.slice(0, 8).map((x) => slim(x.game)) });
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
    const g = monitor.byName.get(norm(name)) ?? await addGame(name, Number.isSafeInteger(b.appid) && b.appid > 0 ? b.appid : undefined);
    if (!g) throw new Bad(`No store has a price for ${name} right now`, 404);
    return json(res, 200, { id: g.id });
  }

  if (req.method !== 'GET') throw new Bad('Method not allowed', 405);
  const file = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
  if (!file.startsWith(PUBLIC + path.sep)) throw new Bad('Not found', 404);
  let data;
  try { data = await readFile(file); } catch { throw new Bad('Not found', 404); }
  res.writeHead(200, { 'content-type': `${TYPES[path.extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
  res.end(data);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    const status = err instanceof Bad ? err.status : err instanceof URIError ? 400 : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) json(res, status, { error: status === 500 ? 'Something went wrong' : err.message });
  });
});
server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `The site is already running at http://localhost:${PORT}` : err);
  process.exit(2);
});
// Only the copy that owns the port checks prices, so two copies never run at once.
server.listen(PORT, HOST, () => {
  console.log(`Game price comparison running at http://localhost:${PORT}`);
  for (const u of lanUrls()) console.log(`On your phone (same Wi-Fi): ${u}`);
  console.log('Popular and watched games are checked every 5 minutes, the others every 30, also when no browser is open.');
  const daily = () => backup().catch((err) => console.warn('Backup:', err.message));
  daily();
  setInterval(daily, 3600e3).unref();
  monitor.start();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { monitor.stop(); db.close(); process.exit(0); });
