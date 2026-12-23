import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../lib/db.mjs';
import { createMonitor, INTERVAL, LIVE_FOR } from '../lib/monitor.mjs';
import { epicPrice, genresOf, isListable, nintendoPrice, psConceptPrice, psPrice, parsePsDetails, SOURCES, steamPrice, xboxFingerprint } from '../lib/sources.mjs';
import { best } from '../public/pricing.js';

const quiet = { log() {}, warn() {}, error() {} };
function setup() {
  const prices = { steam: 1000, epic: 1200, nintendo: 10 }, down = {}, events = [];
  let clock = Date.parse('2026-12-23T10:00:00Z');
  const source = (id, currency) => ({
    discover: async () => [{ refs: ['1'], name: 'Test Game', rank: 0, include: true, genres: ['Action'] }],
    async refresh(items, report) {
      if (down[id]) throw Object.assign(new Error('down'), down[id]);
      const p = prices[id];
      for (const i of items) report(i.id, p === null ? null : { original: Array.isArray(p) ? p[1] : p, price: Array.isArray(p) ? p[0] : p, currency });
      return { failed: 0, jobs: 1 };
    },
  });
  const db = openDb(':memory:');
  const make = () => createMonitor({ db, sources: { steam: source('steam', 'INR'), epic: source('epic', 'INR'), nintendo: source('nintendo', 'GBP') }, rate: async () => 100, now: () => clock, emit: (...e) => events.push(e), log: quiet });
  return { m: make(), make, db, prices, down, events, pass: (ms) => { clock += ms; }, now: () => clock };
}
const game = (m) => m.publicGame(m.games.get('test-game'));
const start = async (s) => { await s.m.check(); await s.m.discover(); await s.m.check(); };

test('the interval is 5 minutes', () => assert.equal(INTERVAL, 300000));

test('the scheduler checks every 5 minutes on its own, with no page open', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1e12 });
  let runs = 0;
  const db = openDb(':memory:');
  const m = createMonitor({ db, sources: {}, rate: async () => { runs++; return 1; }, log: quiet });
  m.start();
  assert.equal(runs, 1);
  return (async () => {
    for (let i = 0; i < 2; i++) { await new Promise((r) => setImmediate(r)); t.mock.timers.tick(INTERVAL); }
    m.stop();
    assert.equal(runs, 3);
  })();
});

test('history records changes only; direction and new discounts are detected', async () => {
  const s = setup();
  await start(s);
  assert.equal(s.m.history('test-game').filter((h) => h.store === 'steam').length, 1);
  assert.equal(game(s.m).offers.steam.change, null);
  s.pass(INTERVAL); await s.m.check();
  assert.equal(s.m.history('test-game').filter((h) => h.store === 'steam').length, 1, 'no new row when unchanged');
  assert.equal(game(s.m).offers.steam.checked, s.now(), 'but the check time moves');
  s.prices.steam = [600, 1000]; s.pass(INTERVAL); await s.m.check();
  let o = game(s.m).offers.steam;
  assert.deepEqual([o.price, o.original, o.change.down, o.change.amount], [600, 1000, true, 400]);
  assert.equal(o.saleSince, s.now());
  s.prices.steam = 1000; s.pass(INTERVAL); await s.m.check();
  o = game(s.m).offers.steam;
  assert.deepEqual([o.change.down, o.change.amount, o.saleSince], [false, 400, null]);
  assert.equal(s.m.history('test-game').filter((h) => h.store === 'steam').length, 3);
});

test('the cheapest store follows the prices, and everything survives a restart', async () => {
  const s = setup();
  await start(s);
  assert.deepEqual(best(game(s.m)).winners, ['steam']);
  s.prices.epic = 500; s.pass(INTERVAL); await s.m.check();
  assert.deepEqual(best(game(s.m)).winners, ['epic']);
  const again = s.make();
  assert.deepEqual(game(again).offers, game(s.m).offers);
  assert.equal(again.history('test-game').length, 4);
});

test('a failing store backs off, keeps its last price, and that price stops being live', async () => {
  const s = setup();
  await start(s);
  s.down.steam = { status: 429, retryAfter: 0 };
  s.pass(INTERVAL); await s.m.check();
  assert.match(s.m.status().stores.steam.error, /429/);
  const good = s.m.status().stores.steam.lastSuccess;
  assert.ok(good < s.now(), 'last success is not moved by a failure');
  assert.equal(game(s.m).offers.steam.live, true);
  delete s.down.steam;
  s.down.steam = { status: 500 };
  for (let t = 0; t <= LIVE_FOR; t += INTERVAL) { s.pass(INTERVAL); await s.m.check(); }
  const o = game(s.m).offers.steam;
  assert.deepEqual([o.price, o.live], [1000, false]);
  assert.deepEqual(best(game(s.m)).winners, ['epic'], 'an unconfirmed price is not called the cheapest');
  delete s.down.steam; s.pass(3600e3); await s.m.check();
  assert.equal(game(s.m).offers.steam.live, true);
  assert.equal(s.m.status().stores.steam.error, null);
});

test('Retry-After is respected', async () => {
  const s = setup();
  await start(s);
  s.down.steam = { status: 429, retryAfter: 30 * 60e3 };
  s.pass(INTERVAL); await s.m.check();
  assert.ok(s.m.status().stores.steam.retryAt - s.now() > 29 * 60e3);
});

test('free on Epic needs another store to agree', async () => {
  const s = setup();
  s.prices.steam = s.prices.nintendo = null; s.prices.epic = 0;
  await start(s);
  assert.equal(game(s.m).offers.epic.status, 'none');
  s.prices.steam = 0; s.pass(INTERVAL); await s.m.check();
  assert.equal(game(s.m).offers.epic.price, 0);
});

test('a store without a price says so', async () => {
  const s = setup();
  await start(s);
  s.prices.steam = null; s.pass(INTERVAL); await s.m.check();
  assert.equal(game(s.m).offers.steam.status, 'none');
});

test('Nintendo: converted price is never the cheapest next to a real one, and the rate is not a price change', async () => {
  const s = setup();
  s.prices.nintendo = 1; // £1, about 100 rupees
  await start(s);
  const o = game(s.m).offers.nintendo;
  assert.deepEqual([o.approx, o.local, o.price], [true, '£1.00', 100]);
  assert.deepEqual(best(game(s.m)).winners, ['steam']);
  assert.equal(s.m.history('test-game').find((h) => h.store === 'nintendo').currency, 'GBP');
});

test('alerts: cheaper, target reached once, and only for that visitor', async () => {
  const s = setup(), me = 'a'.repeat(16), other = 'b'.repeat(16);
  await start(s);
  s.m.watch(me, 'test-game', 700);
  s.m.watch(other, 'test-game', null);
  s.prices.steam = 900; s.pass(INTERVAL); await s.m.check();
  assert.deepEqual(s.m.alerts(me).map((a) => a.kind), ['cheaper']);
  s.prices.steam = 650; s.pass(INTERVAL); await s.m.check();
  s.pass(INTERVAL); await s.m.check();
  assert.deepEqual(s.m.alerts(me).map((a) => [a.kind, a.price, a.before]), [['target', 650, 900], ['cheaper', 900, 1000]]);
  assert.deepEqual(s.m.alerts(other).map((a) => a.kind), ['cheaper', 'cheaper']);
  s.prices.steam = 2000; s.pass(INTERVAL); await s.m.check();
  assert.equal(s.m.alerts(me).length, 2, 'no alert when it goes up');
  s.m.unwatch(me, 'test-game');
  s.prices.steam = 100; s.pass(INTERVAL); await s.m.check();
  assert.equal(s.m.alerts(me).length, 2);
  assert.equal(s.events.filter(([e, , c]) => e === 'alert' && c === me).length, 2);
});

test('a store outage does not trigger a false alert', async () => {
  const s = setup(), me = 'a'.repeat(16);
  await start(s);
  s.m.watch(me, 'test-game', null);
  s.down.steam = { status: 500 }; s.pass(LIVE_FOR * 2); await s.m.check();
  delete s.down.steam; s.pass(3600e3); await s.m.check();
  assert.deepEqual(s.m.alerts(me), []);
});

test('finding a second listing of a game is not a price change', async () => {
  const s = setup(), me = 'a'.repeat(16);
  await start(s);
  s.m.watch(me, 'test-game', null);
  s.m.addCompared('Test Game', { offers: { nintendo: { status: 'ok', price: 1, original: 2, refs: ['2'] } } });
  assert.equal(game(s.m).offers.nintendo.local, '£10.00', 'the known price stays until all listings are checked');
  s.prices.nintendo = [5, 10]; s.pass(INTERVAL); await s.m.check();
  const o = game(s.m).offers.nintendo;
  assert.deepEqual([o.local, o.change, o.saleSince], ['£5.00', null, null]);
  assert.equal(s.m.history('test-game').filter((h) => h.store === 'nintendo').length, 1);
  s.prices.nintendo = [4, 10]; s.pass(INTERVAL); await s.m.check();
  assert.equal(game(s.m).offers.nintendo.change.amount, 1, 'later changes count again');
});

test('less popular games take turns; watched and popular ones are checked every time', async () => {
  const db = openDb(':memory:'), asked = [];
  let clock = 1e12;
  const list = Array.from({ length: 1300 }, (_, i) => ({ refs: [String(i)], name: `Game number ${i}`, rank: i, include: true }));
  const m = createMonitor({ db, rate: async () => 1, now: () => clock, log: quiet, sources: { steam: { discover: async () => list, async refresh(items, report) { asked.push(items.map((i) => i.id)); for (const i of items) report(i.id, { price: 5, original: 5 }); return { failed: 0, jobs: 1 }; } } } });
  await m.check(); await m.discover();
  const last = 'game-number-1299';
  m.watch('a'.repeat(16), last, null);
  asked.length = 0;
  for (let i = 0; i < 6; i++) { clock += INTERVAL; await m.check(); }
  assert.ok(asked.every((l) => l.includes('game-number-0') && l.includes(last) && l.length < 1100), String(asked.map((l) => l.length)));
  assert.equal(new Set(asked.flat()).size, 1300, 'everything is checked within 30 minutes');
  assert.ok([...m.games.values()].filter((g) => g.offers.steam).every((g) => m.publicGame(g).offers.steam.live));
  clock += LIVE_FOR;
  assert.equal(m.publicGame(m.games.get(last)).offers.steam.live, false, 'a watched price goes stale sooner');
});

test('merge joins the same game across stores and skips editions', () => {
  const s = setup();
  const row = (name, ref, more) => ({ refs: [ref], name, rank: 5, include: true, ...more });
  s.m.merge(new Map([
    ['steam', [row('Some RPG', '10', { released: 2000 }), row('Some RPG Deluxe Edition', '11'), row('Some RPG', '12')]],
    ['epic', [row('SOME RPG™', 'n:1', { released: 1000, include: false }), row('Epic Only', 'n:2', { include: false })]],
  ]));
  const g = s.m.games.get('some-rpg');
  assert.deepEqual([g.offers.steam.refs, g.offers.epic.refs, g.released], [['10'], ['n:1'], 1000]);
  assert.ok(!s.m.games.has('some-rpg-deluxe-edition'));
  assert.ok(!s.m.games.has('epic-only'));
});

test('PlayStation: a game outside the lists is still checked, even without a known concept', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    url = decodeURIComponent(String(url));
    asked.push(url);
    if (url.includes('categoryGridRetrieve')) return Response.json({ data: { categoryGridRetrieve: { products: [] } } });
    if (url.includes('/product/')) return new Response('{"concept":{"__ref":"Concept:777"}}');
    assert.match(url, /"conceptId":"777"/);
    return Response.json({ data: { conceptRetrieve: { cta: { action: { param: [{ name: 'skuId', values: ['GAME1-E001'] }] }, price: { currencyCode: 'INR', serviceBranding: ['NONE'], discountedValue: 1199, basePriceValue: 2999 } } } } });
  });
  const got = [];
  await SOURCES.playstation.refresh([{ id: 'g', refs: ['GAME1'] }], (id, r) => got.push([id, r.price]));
  assert.deepEqual(got, [['g', 1199]]);
  await SOURCES.playstation.refresh([{ id: 'g', refs: ['GAME1'] }], () => {});
  assert.equal(asked.filter((u) => u.includes('/product/')).length, 1, 'the page is read once');
});

test('PlayStation details', () => {
  const d = parsePsDetails('{"releaseDate":"2020-05-19T18:30:00Z","localizedGenres":[{"__typename":"LocalizedGenre","value":"Role Playing Games"}],"publisherName":"A \\"B\\"","descriptions":[{"type":"SHORT","value":"Go <b>home</b>."}]}');
  assert.deepEqual([d.released, d.genres, d.developer], ['2020-05-19T18:30:00Z', ['RPG'], 'A "B"']);
  assert.match(d.description, /^Go\s+home/);
  assert.equal(parsePsDetails('<html>').released, undefined);
});

test('a store whose listing fails is asked again in 30 minutes, not 12 hours', async () => {
  const db = openDb(':memory:');
  let clock = 1e12, asked = 0;
  const m = createMonitor({ db, sources: { steam: { discover: async () => { asked++; throw new Error('timeout'); }, refresh: async () => {} } }, rate: async () => 1, now: () => clock, log: quiet });
  await m.discover();
  assert.equal(asked, 1);
  assert.equal(db.getMeta('discover:steam'), 1e12 + 30 * 60e3);
});

test('reading each store', () => {
  assert.deepEqual(steamPrice({ success: 1, appid: 5, is_free: true }), { price: 0, original: 0, url: 'https://store.steampowered.com/app/5/' });
  const s = steamPrice({ success: 1, appid: 5, best_purchase_option: { final_price_in_cents: '233900', original_price_in_cents: '359900', formatted_final_price: '₹2,339.00' } });
  assert.deepEqual([s.price, s.original], [2339, 3599]);
  assert.equal(steamPrice({ success: 1, appid: 5, best_purchase_option: { final_price_in_cents: '5999', formatted_final_price: '$59.99' } }), null);
  const e = (originalPrice, discountPrice, releaseDate) => epicPrice({ releaseDate, price: { totalPrice: { originalPrice, discountPrice, currencyCode: 'INR' } } });
  assert.equal(e(0, 0, '2099-01-01'), null);
  assert.equal(e(715900, 715900, '2099-01-01'), null, 'automatic price of a game that is not on sale');
  assert.equal(e(429900, 429900, new Date(Date.now() + 120 * 864e5).toISOString()).price, 4299, 'pre-orders are real');
  assert.equal(e(130000, 91000, '2020-01-01').price, 910);
  assert.equal(epicPrice(null), null);
  const ps = (basePrice, discountedPrice, more) => psPrice({ basePrice, discountedPrice, serviceBranding: ['NONE'], ...more });
  assert.deepEqual(ps('Rs 5,999', 'Rs 2,399'), { price: 2399, original: 5999 });
  assert.deepEqual(ps('Free', 'Free'), { price: 0, original: 0 });
  assert.deepEqual(ps('Rs 5,999', 'Rs 2,399', { serviceBranding: ['PS_PLUS'] }), { price: 5999, original: 5999 });
  assert.deepEqual(ps('Rs 5,999', 'Included', { isTiedToSubscription: true, serviceBranding: ['PS_PLUS'] }), { price: 5999, original: 5999 });
  assert.equal(ps('Announced', 'Announced'), null);
  assert.equal(nintendoPrice({ sales_status: 'not_found' }), null);
  assert.equal(nintendoPrice({ regular_price: { currency: 'GBP', raw_value: '49.99' }, discount_price: { raw_value: '4.99' } }).price, 4.99);
  const cta = (id, p) => ({ action: { param: [{ name: 'skuId', values: [id] }] }, price: { currencyCode: 'INR', serviceBranding: ['NONE'], ...p } });
  const json = { data: [cta('P1-E1', { discountedValue: 0, basePriceValue: 0, isFree: true }), cta('P1-E2', { discountedValue: 700, basePriceValue: 900 }), cta('P2-E1', { discountedValue: 5, basePriceValue: 5 }), cta('P1-E2', { discountedValue: 100, basePriceValue: 900, serviceBranding: ['PS_PLUS'] })] };
  assert.equal(psConceptPrice(json, ['P1']).price, 700);
  assert.deepEqual(genresOf(['Role-Playing', 'Action & adventure', 'Nonsense']), ['RPG', 'Action', 'Adventure']);
  for (const n of ['Skyrim Special Edition', 'Premium Bowling', 'Gold Rush']) assert.ok(isListable(n), n);
  for (const n of ['X Digital Deluxe Edition', 'X Gold Edition', 'X Season Pass', 'X & Y Bundle']) assert.ok(!isListable(n), n);
});

test('Xbox: prices that need Game Pass are never used, and unchanged games cost no extra request', async (t) => {
  const calls = [];
  let sale = 3000;
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(String(url));
    const light = String(url).includes('fieldsTemplate=browse');
    const a = (price, member) => ({ Actions: ['Purchase'], OrderManagementData: { Price: { CurrencyCode: 'INR', ListPrice: price, MSRP: 4000 } }, ...(!light && { Conditions: {}, ...(member && { RemediationRequired: true }) }) });
    return new Response(JSON.stringify({ Products: [{ ProductId: 'AAAAAAAAAAAA', LocalizedProperties: [{ ProductTitle: 'G' }], DisplaySkuAvailabilities: [{ Sku: light ? undefined : { SkuType: 'full' }, Availabilities: [a(sale), a(0, true)] }] }] }));
  });
  const item = { id: 'g', refs: ['AAAAAAAAAAAA'] }, got = [];
  await SOURCES.xbox.refresh([item], (id, r, f) => got.push([r?.price, f]));
  assert.deepEqual([got[0][0], calls.length], [3000, 2]);
  item.fingerprint = got[0][1];
  await SOURCES.xbox.refresh([item], (id, r) => got.push([r]));
  assert.deepEqual([got[1], calls.length], [[undefined], 3]);
  sale = 2000;
  await SOURCES.xbox.refresh([item], (id, r) => got.push([r.price]));
  assert.deepEqual(got[2], [2000]);
  assert.equal(xboxFingerprint({}), '');
});
