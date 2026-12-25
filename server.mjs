import http from 'node:http';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { googleFromEnv } from './lib/accounts.mjs';
import { openDb } from './lib/db.mjs';
import { createHosted } from './lib/hosted.mjs';
import { mailFromEnv } from './lib/mail.mjs';
import { checkMinutes, redisFromEnv } from './lib/redis.mjs';
import { Bad, createSite, json } from './lib/site.mjs';
import { createTelegram } from './lib/telegram.mjs';
import { rupees, STORES } from './public/pricing.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
// Render sets RENDER and its own address. Everyone can open the site there.
const ONLINE = !!process.env.RENDER;
// Otherwise only this PC can open the site, unless start-phone.bat opens it to the home network.
const HOST = process.env.HOST || (ONLINE ? '0.0.0.0' : '127.0.0.1');
const HOSTNAMES = [process.env.SITE_HOST, process.env.RENDER_EXTERNAL_HOSTNAME].filter(Boolean);
const DATA = path.dirname(process.env.DB_FILE || path.join(ROOT, 'data', 'prices.db'));

/* ---------- live updates to open pages ---------- */
const listeners = new Set();
function emit(event, data, client) {
  for (const l of listeners) if (!client || l.client === client) l.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
setInterval(() => { for (const l of listeners) l.res.write(': still here\n\n'); }, 25e3).unref();

// A free host's disk is emptied at every restart. With Redis connected, everything is kept there instead.
const redis = redisFromEnv();
const google = googleFromEnv(), mail = mailFromEnv();
const hosted = redis && createHosted({ redis, google, mail, interval: checkMinutes() * 60e3 });

const db = hosted ? null : openDb(process.env.DB_FILE || path.join(ROOT, 'data', 'prices.db'));
// The bot's token may only be entered on the PC that runs the site, so online there is no Telegram.
const telegram = hosted || ONLINE ? null : createTelegram({ db, file: path.join(DATA, 'telegram.json'), onLinked: (client) => emit('telegram', {}, client) });
const onAlert = (client, a) => telegram?.send(client, `${a.name}\n${a.kind === 'target' ? 'Reached your target price' : 'Now cheaper'}: ${rupees(a.price)} on ${STORES[a.store].name}, was ${rupees(a.before)}\n${monitor.games.get(a.game)?.offers[a.store]?.url ?? ''}`)
  .catch((err) => console.warn('[telegram]', err.message));
const isLocal = (req) => /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress ?? '');
const site = hosted ? null : createSite({ db, google, mail, telegram, emit, onAlert, isLocal, lanUrls, polling: ONLINE });
const monitor = site?.monitor;

/* ---------- daily backup ---------- */
async function backup() {
  const dir = path.join(DATA, 'backups'), file = path.join(dir, `prices-${new Date().toLocaleDateString('en-CA')}.db`);
  await mkdir(dir, { recursive: true });
  const had = (await readdir(dir)).filter((f) => /^prices-\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
  if (had.includes(path.basename(file))) return;
  db.run(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  for (const f of had.slice(0, -6)) await rm(path.join(dir, f)); // keep the last 7
}

/* ---------- http ---------- */
const TYPES = { '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
/** Addresses another device on the home network can use, when it is allowed to. */
function lanUrls() { return (HOST === '127.0.0.1' || ONLINE ? [] : Object.values(os.networkInterfaces()).flat().filter((n) => n.family === 'IPv4' && !n.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(n.address)).map((n) => `http://${n.address}:${PORT}/`)); }

async function handle(req, res) {
  // A web address that merely points at this PC must not be able to read the site.
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (!/^(localhost|\d+\.\d+\.\d+\.\d+|\[::1\])$/.test(host) && !HOSTNAMES.includes(host)) throw new Bad('Unknown address', 403);
  const url = new URL(req.url, 'http://localhost'), q = url.searchParams;
  const route = `${req.method} ${url.pathname}`;

  if (hosted && url.pathname.startsWith('/api/')) return hosted.handle(req, res);
  if (route === 'GET /api/events') {
    const l = { res, client: await site.clientOf(req, q.get('client')) };
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(`event: status\ndata: ${JSON.stringify(monitor.status())}\n\n`);
    listeners.add(l);
    req.on('close', () => listeners.delete(l));
    return;
  }
  if (url.pathname.startsWith('/api/') && (await site.handle(req, res, url)) !== false) return;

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
  console.log(`Emails: ${mail ? `on, linking to ${mail.url}` : 'off, set BREVO_API_KEY and MAIL_FROM'}.`);
  console.log(`Trailers from YouTube: ${process.env.YOUTUBE_API_KEY?.trim() ? 'on' : 'off, set YOUTUBE_API_KEY'}.`);
  if (hosted) {
    console.log(`Prices are kept in Redis and checked every ${checkMinutes()} minutes.`);
    const tick = () => hosted.refresh().catch((err) => console.error('Price check failed:', err.message));
    tick();
    setInterval(tick, 60e3);
    return;
  }
  console.log('Popular and watched games are checked every 5 minutes, the others every 30, also when no browser is open.');
  const daily = () => backup().catch((err) => console.warn('Backup:', err.message));
  daily();
  setInterval(daily, 3600e3).unref();
  monitor.start();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { monitor?.stop(); db?.close(); process.exit(0); });
