// Runs the site on Vercel. Nothing stays running there and the disk is temporary, so:
// - the price database is a compressed copy in Redis, which each running copy of the site loads;
// - wishlists and alerts are separate Redis keys, because any copy can change them at any time;
// - a price check runs inside a request to /api/refresh, and a lock makes sure only one runs at a time.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, brotliDecompress, constants } from 'node:zlib';
import { redisAccounts } from './accounts.mjs';
import { openDb } from './db.mjs';
import { deliver, redisQueue } from './mail.mjs';
import { Bad, createSite, json } from './site.mjs';
import { redisKeep, youtubeFromEnv } from './youtube.mjs';

const MINUTE = 60e3;
const PART = 4e6; // Upstash's free plan accepts requests up to 10 MB
const LOOK_EVERY = 15e3; // how often to ask whether another copy saved newer prices
const LOCK_FOR = 6 * 60; // seconds; longer than a function can run
const KEEP_FOR = 400 * 24 * 3600; // seconds a wishlist is kept after its last change
const MAX_WATCHES = 500;
const pack = promisify(brotliCompress), unpack = promisify(brotliDecompress);

const pairs = (list) => Array.from({ length: (list?.length ?? 0) / 2 }, (_, i) => [list[i * 2], list[i * 2 + 1]]);

/** Wishlists and alerts, one set of keys per visitor. */
export function createUsers(redis, { games }) {
  const users = {
    async watches(c) {
      return pairs(await redis.one('HGETALL', `watch:${c}`)).map(([game, v]) => ({ game, ...JSON.parse(v) })).sort((a, b) => b.at - a.at).map(({ game, target }) => ({ game, target }));
    },
    async watch(c, id, target, seen) {
      const [had, n] = await redis.pipe(['HEXISTS', `watch:${c}`, id], ['HLEN', `watch:${c}`]);
      if (!had && n >= MAX_WATCHES) throw new Bad(`A wishlist can hold ${MAX_WATCHES} games`);
      await redis.atomic(['HSET', `watch:${c}`, id, JSON.stringify({ target, at: Date.now() })], ['HSET', `seen:${c}`, id, JSON.stringify(seen)],
        ['EXPIRE', `watch:${c}`, KEEP_FOR], ['EXPIRE', `seen:${c}`, KEEP_FOR], ['SADD', 'clients', c]);
    },
    unwatch: (c, id) => redis.atomic(['HDEL', `watch:${c}`, id], ['HDEL', `seen:${c}`, id]),
    async alerts(c) {
      const [list, read] = await redis.pipe(['LRANGE', `alerts:${c}`, 0, 49], ['GET', `read:${c}`]);
      return list.map((a) => JSON.parse(a)).map((a) => ({ ...a, name: games().get(a.game)?.name ?? a.name, read: a.at <= Number(read ?? 0) ? 1 : 0 }));
    },
    async readAlerts(c) {
      const last = await redis.one('LINDEX', `alerts:${c}`, 0);
      if (last) await redis.one('SET', `read:${c}`, JSON.parse(last).at, 'EX', KEEP_FOR);
    },
    /** Every wishlist, for a price check: [{ client, game, target, seen }]. */
    async all() {
      const clients = await redis.one('SMEMBERS', 'clients'), out = [];
      for (let i = 0; i < clients.length; i += 100) {
        const part = clients.slice(i, i + 100), found = await redis.pipe(...part.flatMap((c) => [['HGETALL', `watch:${c}`], ['HGETALL', `seen:${c}`]]));
        part.forEach((client, n) => {
          const seen = new Map(pairs(found[n * 2 + 1]));
          for (const [game, v] of pairs(found[n * 2])) out.push({ client, game, target: JSON.parse(v).target, seen: JSON.parse(seen.get(game) ?? 'null') });
        });
      }
      return out;
    },
    /** What a check found: new alerts, and the prices visitors have now been told about. */
    async save(alerts, seen, letters = []) {
      const commands = [
        ...letters.map((m) => ['RPUSH', 'mail', JSON.stringify(m)]),
        ...alerts.flatMap(([c, a]) => [['LPUSH', `alerts:${c}`, JSON.stringify(a)], ['LTRIM', `alerts:${c}`, 0, 49], ['EXPIRE', `alerts:${c}`, KEEP_FOR]]),
        ...seen.map((w) => ['HSET', `seen:${w.client}`, w.game, JSON.stringify(w.seen)]),
      ];
      if (commands.length) await redis.atomic(...commands);
    },
  };
  return users;
}

export function createHosted({ redis, dir = mkdtempSync(path.join(os.tmpdir(), 'prices-')), interval = 30 * MINUTE, budget = 280e3, log = console, mail = null, ...options }) {
  let site = null, db = null, version, looked = 0, looking = null, checking = false, locked = false, savedAt = -1;
  const users = createUsers(redis, { games: () => site.monitor.games });
  const accounts = redisAccounts(redis);
  let alerts = [], letters = []; // found by the check that is running here

  const status = () => {
    const s = site.monitor.status();
    return { ...s, checking: checking || locked, nextCheck: db.getMeta('nextCheck') ?? 0 };
  };

  /** Use another copy of the database. The old one is closed once requests that still use it are done. */
  function open(data) {
    const file = path.join(dir, `${randomUUID()}.db`);
    if (data) writeFileSync(file, data);
    const next = openDb(file);
    const old = db, oldFile = db?.file;
    db = Object.assign(next, { file });
    savedAt = -1;
    site = createSite({
      youtube: youtubeFromEnv(redisKeep(redis)),
      db, hosted: true, interval, everything: true, status, log, ...options, accounts, mail, post: (items) => letters.push(...items),
      users: { ...users, watch: (c, id, target) => users.watch(c, id, target, site.monitor.lowest(site.monitor.games.get(id))?.price ?? null) },
      onAlert: (client, a) => alerts.push([client, a]),
      onAdded: (name, found) => redis.one('RPUSH', 'added', JSON.stringify({ name, found })),
    });
    if (old) setTimeout(() => { old.close(); for (const end of ['', '-wal', '-shm']) rmSync(oldFile + end, { force: true }); }, MINUTE).unref();
  }

  /** Load what other copies of the site saved, at most every few seconds. */
  async function look(force) {
    if (site && !force && Date.now() - looked < LOOK_EVERY) return;
    looking ??= (async () => {
      const [saved, added, lock] = await redis.pipe(['GET', 'prices'], ['LRANGE', 'added', 0, -1], ['EXISTS', 'lock']);
      locked = !!lock;
      const s = saved && JSON.parse(saved);
      // While a check runs here, this copy is the newest.
      if (!checking && (!site || (s && s.version !== version))) {
        let data = null;
        if (s) {
          const parts = [];
          for (let i = 0; i < s.parts; i++) parts.push(await redis.one('GET', `prices:${s.version}:${i}`));
          if (parts.some((p) => p == null)) throw new Error('Storage: the saved prices are incomplete');
          data = await unpack(Buffer.from(parts.join(''), 'base64'));
        }
        if (!checking) { open(data); version = s?.version; }
      }
      // Games visitors added since the last check aren't in the saved database yet.
      for (const text of added) { const { name, found } = JSON.parse(text); site.monitor.addCompared(name, found); }
      looked = Date.now();
      return added.length;
    })().finally(() => { looking = null; });
    return looking;
  }

  async function save() {
    // Wishlists have their own keys, so they never go into the copy.
    const seen = db.all('SELECT w.client, w.game, w.seen FROM watches w JOIN told t ON t.client = w.client AND t.game = w.game WHERE w.seen IS NOT t.seen');
    const found = alerts;
    alerts = [];
    // Alerts first: if this is cut short, nobody is told twice.
    // An email about a wishlist goes with its alert. One to everybody goes with the prices, which remember that it was announced.
    const personal = letters.filter((m) => m.personal), others = letters.filter((m) => !m.personal);
    letters = [];
    await users.save(found, seen, personal);
    db.run('UPDATE told SET seen = (SELECT seen FROM watches w WHERE w.client = told.client AND w.game = told.game)');
    const changes = () => db.get('SELECT total_changes() n').n;
    if (changes() === savedAt && !others.length) return;
    savedAt = changes();

    const file = path.join(dir, `${randomUUID()}.db`);
    db.run(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const copy = openDb(file);
    for (const table of ['watches', 'alerts']) copy.run(`DELETE FROM ${table}`);
    copy.close();
    const text = (await pack(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })).toString('base64');
    rmSync(file, { force: true });

    const next = randomUUID(), count = Math.ceil(text.length / PART);
    // The parts expire by themselves unless all of them arrive.
    for (let i = 0; i < count; i++) await redis.one('SET', `prices:${next}:${i}`, text.slice(i * PART, (i + 1) * PART), 'EX', 3600);
    const before = JSON.parse(await redis.one('GET', 'prices') ?? 'null');
    await redis.atomic(...Array.from({ length: count }, (_, i) => ['PERSIST', `prices:${next}:${i}`]), ['SET', 'prices', JSON.stringify({ version: next, parts: count })], ...others.map((m) => ['RPUSH', 'mail', JSON.stringify(m)]),
      ...Array.from({ length: before?.parts ?? 0 }, (_, i) => ['EXPIRE', `prices:${before.version}:${i}`, 300]));
    version = next;
  }

  /** Check prices if it is time to. Safe to call at any moment, by anyone. */
  async function refresh() {
    await look(true);
    if (checking || Date.now() < status().nextCheck) return;
    if (await redis.one('SET', 'lock', 1, 'NX', 'EX', LOCK_FOR) !== 'OK') { locked = true; return; }
    const start = Date.now();
    try {
      const added = await look(true); // another check may have finished just now
      if (Date.now() < status().nextCheck) return;
      checking = true;
      // told remembers what visitors knew before this check. It is temporary, so it isn't saved.
      db.run('CREATE TEMP TABLE IF NOT EXISTS told (client TEXT, game TEXT, seen REAL)');
      for (const table of ['told', 'watches']) db.run(`DELETE FROM ${table}`);
      const watched = await users.all();
      db.transaction(() => {
        for (const w of watched) {
          db.run('INSERT INTO watches VALUES (?, ?, ?, ?, ?)', w.client, w.game, w.target, w.seen, start);
          db.run('INSERT INTO told VALUES (?, ?, ?)', w.client, w.game, w.seen);
        }
      });
      db.setMeta('nextCheck', start + interval);
      const done = await site.monitor.round({ until: start + budget / 2, save: async () => { await site.announce(); await save(); } });
      if (!done) { db.setMeta('nextCheck', 0); await save(); } // out of time: the next request goes on from here
      if (added) await redis.one('LTRIM', 'added', added, -1);
      if (mail) await deliver(redisQueue(redis), mail.send, { until: start + budget, log });
    } finally {
      checking = locked = false;
      await redis.one('DEL', 'lock');
    }
  }

  return {
    refresh, look, save,
    async handle(req, res) {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/api/refresh') {
        await refresh();
        return json(res, 200, status());
      }
      // If storage can't be reached for a moment, the prices loaded earlier are still good.
      await look().catch((err) => { if (!site) throw err; log.warn(err.message); });
      // Another copy may have added this game a moment ago.
      if (url.pathname.startsWith('/api/game/') && !site.monitor.games.has(decodeURIComponent(url.pathname.slice(10)))) await look(true);
      if (await site.handle(req, res, url) === false) throw new Bad('Not found', 404);
    },
  };
}
