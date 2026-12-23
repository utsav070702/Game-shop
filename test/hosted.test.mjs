import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { createHosted } from '../lib/hosted.mjs';
import { openDb } from '../lib/db.mjs';
import { backendUrl, passOn } from '../lib/proxy.mjs';
import { createRedis, redisFromEnv } from '../lib/redis.mjs';
import { createSite } from '../lib/site.mjs';
import { fakeRedis } from './fake-redis.mjs';

const quiet = { log() {}, warn() {}, error: console.error };
const ME = 'a'.repeat(32), OTHER = 'b'.repeat(32);

function setup() {
  const redis = fakeRedis(), store = { price: 1000, checks: 0 };
  const sources = { steam: {
    discover: async () => [{ refs: ['1'], name: 'Elden Ring', rank: 0, include: true, detailed: true }, { refs: ['2'], name: 'Hades II', rank: 1, include: true, detailed: true }],
    refresh: async (items, report) => { store.checks++; for (const i of items) report(i.id, { price: store.price, original: 1000 }); return { failed: 0, jobs: 1 }; },
  } };
  const copy = (more) => createHosted({ redis, sources, log: quiet, rate: async () => 110, afterDiscover: async () => {}, ...more }); // contacts no real store
  return { redis, store, copy };
}
/** Sends a real HTTP request to one copy of the site. */
async function ask(t, copy, path, data) {
  const server = http.createServer((req, res) => copy.handle(req, res).catch((err) => { res.statusCode = err.status ?? 500; res.end(JSON.stringify({ error: err.message })); }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { ...(data && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }) });
  return { status: res.status, body: await res.json() };
}
test('a check in one copy of the site is seen by the others', async (t) => {
  const { store, copy } = setup(), a = copy(), b = copy();
  assert.equal((await ask(t, b, '/api/games')).body.count, 0);
  await a.refresh();
  await b.look(true);
  const { body } = await ask(t, b, '/api/games');
  assert.deepEqual(body.games.filter((g) => g.offers.steam?.status === 'ok').map((g) => g.name).sort(), ['Elden Ring', 'Hades II']);
  const checks = store.checks;
  await Promise.all([a.refresh(), b.refresh()]);
  assert.equal(store.checks, checks, 'not due yet, so the store is left alone');
});

test('two copies never check at once', async () => {
  const { store, redis, copy } = setup();
  redis.data.set('lock', '1');
  await copy().refresh();
  assert.equal(store.checks, 0);
});

test('wishlists are shared by all copies, stay private, and lead to one alert', async (t) => {
  const { redis, store, copy } = setup(), a = copy({ interval: 1 }), b = copy({ interval: 1 });
  await a.refresh();
  await b.look(true);
  assert.equal((await ask(t, b, '/api/watch', { client: ME, game: 'elden-ring', target: 600 })).status, 200);
  assert.deepEqual((await ask(t, a, `/api/wishlist?client=${ME}`)).body.items.map((i) => [i.game.name, i.target]), [['Elden Ring', 600]]);
  assert.deepEqual((await ask(t, a, `/api/wishlist?client=${OTHER}`)).body.items, []);

  store.price = 500;
  await new Promise((r) => setTimeout(r, 5));
  await a.refresh();
  await new Promise((r) => setTimeout(r, 5));
  await b.refresh();
  const { alerts } = (await ask(t, b, `/api/alerts?client=${ME}`)).body;
  assert.deepEqual(alerts.map((x) => [x.name, x.kind, x.price, x.before, x.read]), [['Elden Ring', 'target', 500, 1000, 0]]);
  await ask(t, a, '/api/alerts/read', { client: ME });
  assert.equal((await ask(t, b, `/api/alerts?client=${ME}`)).body.alerts[0].read, 1);

  await ask(t, a, '/api/watch', { client: ME, game: 'elden-ring', on: false });
  assert.deepEqual((await ask(t, b, `/api/wishlist?client=${ME}`)).body.items, []);
  assert.ok(!redis.data.has('lock'));
});

test('a price history survives, and a game added by a visitor reaches every copy', async (t) => {
  const { redis, store, copy } = setup(), a = copy({ interval: 1 });
  await a.refresh();
  store.price = 800;
  await new Promise((r) => setTimeout(r, 5));
  await a.refresh();
  redis.data.set('added', [JSON.stringify({ name: 'Celeste', found: { genres: [], offers: { steam: { status: 'ok', refs: ['3'], price: 400, original: 400, url: 'https://x.test' } } } })]);
  const b = copy();
  assert.deepEqual((await ask(t, b, '/api/game/hades-ii')).body.history.map((h) => h.price), [1000, 800]);
  assert.equal((await ask(t, b, '/api/suggest?q=celeste')).body.games[0]?.name, 'Celeste');
  await a.refresh();
  assert.equal(redis.data.get('added').length, 0);
  assert.equal((await ask(t, copy(), '/api/suggest?q=celeste')).body.games[0]?.name, 'Celeste');
});

test('on Vercel the Telegram bot can’t be set up by visitors', async (t) => {
  const { copy } = setup();
  assert.deepEqual((await ask(t, copy(), '/api/telegram', { client: ME, action: 'token', token: 'x' })).body, { off: true });
  assert.equal((await ask(t, copy(), '/api/nothing')).status, 404);
});

test('on a PC the same API works without Redis', async (t) => {
  const site = createSite({ db: openDb(':memory:'), sources: {}, log: quiet });
  site.monitor.addCompared('Celeste', { offers: { steam: { status: 'ok', refs: ['3'], price: 400, original: 400 } } });
  const local = { handle: (req, res) => site.handle(req, res, new URL(req.url, 'http://localhost')) };
  assert.equal((await ask(t, local, '/api/status')).body.games, 1);
  await ask(t, local, '/api/watch', { client: ME, game: 'celeste', target: 300 });
  assert.equal((await ask(t, local, `/api/wishlist?client=${ME}`)).body.items[0].target, 300);
  assert.equal((await ask(t, local, `/api/alerts?client=${ME}`)).body.watches[0].name, 'Celeste');
});

test('the page on Vercel reaches a backend elsewhere', async (t) => {
  assert.equal(backendUrl(' shop.onrender.com/ '), 'https://shop.onrender.com');
  assert.equal(backendUrl(''), null);
  const { copy } = setup(), site = copy();
  await site.refresh();
  const server = http.createServer((req, res) => site.handle(req, res).catch((err) => { res.statusCode = err.status ?? 500; res.end(JSON.stringify({ error: err.message })); }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const backend = `http://127.0.0.1:${server.address().port}`, page = { handle: (req, res) => passOn(backend, req, res) };
  assert.equal((await ask(t, page, '/api/games?show=1')).body.games.length, 1);
  assert.equal((await ask(t, page, '/api/watch', { client: ME, game: 'hades-ii', target: 5 })).body.watch.target, 5);
  assert.equal((await ask(t, page, '/api/game/nope')).status, 404);
  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  assert.equal((await ask(t, page, '/api/status')).status, 502);
});

test('Redis over HTTPS: sends commands with the token, and reports errors', async (t) => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    seen.push([req.url, req.headers.authorization, JSON.parse(raw)]);
    res.end(JSON.stringify(raw.includes('BAD') ? [{ error: 'ERR no' }] : [{ result: 'v' }]));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const redis = createRedis({ url: `http://127.0.0.1:${server.address().port}`, token: 'test' });
  assert.equal(await redis.one('GET', 'k'), 'v');
  assert.deepEqual(seen[0], ['/pipeline', 'Bearer test', [['GET', 'k']]]);
  await assert.rejects(redis.atomic(['BAD']), /ERR no/);
  assert.equal(redisFromEnv({}), null);
});
