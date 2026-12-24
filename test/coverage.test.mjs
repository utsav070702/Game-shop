// Every price a store has should be found, without mixing up different games.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../lib/db.mjs';
import { norm } from '../lib/match.mjs';
import { createMonitor } from '../lib/monitor.mjs';
import { createSite } from '../lib/site.mjs';
import { cheaper, nintendoPrice, SOURCES } from '../lib/sources.mjs';

const quiet = { log() {}, warn() {}, error() {} };
const source = (list, price = 100) => ({ discover: async () => list, async refresh(items, report) { for (const i of items) report(i.id, { price, original: price }); return { failed: 0, jobs: 1 }; } });
const reply = (body) => new Response(JSON.stringify(body));

test('labels that stores add to the same game are ignored', () => {
  for (const [a, b] of [
    ['RimWorld Console Edition', 'RimWorld'], ['Stellaris: Console Edition PS5', 'Stellaris'], ['Stellaris: Console Edition (X|S)', 'Stellaris'], ['7 Days to Die - Console Edition (Game Preview)', '7 Days to Die'],
    ['Rust Console Edition (PlayStation®5)', 'Rust'], ['Rust Console Edition X|S', 'Rust'], ['Delta Force (F2P)', 'Delta Force'], ['Mafia: Definitive Edition for PS5®', 'Mafia: Definitive Edition'],
    ['RESIDENT EVIL 3 for Xbox', 'Resident Evil 3'], ['It Takes Two - Digital Version', 'It Takes Two'], ['Wolfenstein® II: The New Colossus™ (CUSA07378)', 'Wolfenstein II: The New Colossus'],
    ['NBA 2K26 for Xbox Series X|S', 'NBA 2K26'], ['EA SPORTS FC™ 27 Standard Edition XBOX One & XBOX Series X|S', 'EA SPORTS FC 27'],
  ]) assert.equal(norm(a), norm(b), a);
});

test('other editions and sequels still count as different', () => {
  for (const [a, b] of [['Rust Console Edition: Deluxe (PlayStation®5)', 'Rust'], ['Planet Zoo 2', 'Planet Zoo'], ['ICARUS: Ultimate Console Edition', 'ICARUS'], ['Borderlands 2 VR', 'Borderlands 2'], ['World of Warships: Legends', 'World of Warships']]) assert.notEqual(norm(a), norm(b), a);
});

test('Nintendo: a free upgrade never hides the price of the game', () => {
  const gbp = (n) => nintendoPrice({ regular_price: { currency: 'GBP', raw_value: String(n) } });
  assert.equal(cheaper(gbp(0), gbp(10.99)), false);
  assert.equal(cheaper(gbp(10.99), gbp(0)), true);
  assert.equal(cheaper(gbp(5), gbp(10)), true);
  assert.equal(cheaper(gbp(0), null), true);
  assert.equal(cheaper(null, gbp(5)), false);
});

test('PlayStation: the whole list is read, deep games only add prices, and each check reads part of it', async (t) => {
  let asked = [];
  const product = (cat, n) => ({ id: `EP0-${cat}_00-${n}`, name: `${cat} game ${n}`, price: { basePrice: 'Rs 500', discountedPrice: 'Rs 400' } });
  t.mock.method(globalThis, 'fetch', async (url) => {
    const v = JSON.parse(new URL(url).searchParams.get('variables')), cat = v.id.startsWith('4cb') ? 'PS5' : 'PS4', { offset } = v.pageArgs;
    asked.push(`${cat}:${offset / 100}`);
    return reply({ data: { categoryGridRetrieve: { pageInfo: { totalCount: 2000 }, products: Array.from({ length: offset < 2000 ? 100 : 0 }, (_, i) => product(cat, offset + i)) } } });
  });
  const list = await SOURCES.playstation.discover();
  assert.equal(list.length, 4000);
  assert.equal(list.find((g) => g.name === 'PS5 game 5').include, true);
  assert.equal(list.find((g) => g.name === 'PS5 game 1500').include, false);

  const items = list.map((g) => ({ id: g.name, refs: g.refs, checked: Date.now() }));
  const got = new Map(), report = (id, r) => got.set(id, r.price);
  asked = [];
  await SOURCES.playstation.refresh(items, report, { full: true });
  assert.equal(asked.length, 0, 'the prices it just listed are used');
  assert.deepEqual([got.size, got.get('PS4 game 1999')], [4000, 400]);

  const turns = new Set();
  for (let cycle = 0; cycle < 6; cycle++) { asked = []; got.clear(); await SOURCES.playstation.refresh(items, report, { full: false, cycle }); assert.ok(asked.length < 15); for (const k of got.keys()) turns.add(k); }
  assert.equal(turns.size, 4000, 'six checks cover everything');
});

test('PlayStation: a game sold as two listings keeps the lower price when only one of their pages is read', async (t) => {
  // The PS5 listing is on a page read every time, the cheaper PS4 one on a page read in turns, and another is unavailable.
  const at = { 'EP1-PS5': ['4cb', 0, 'Rs 500'], 'EP1-PS4': ['44d', 7, 'Rs 400'], 'EP2-OLD': ['4cb', 0, 'Unavailable'] };
  t.mock.method(globalThis, 'fetch', async (url) => {
    const v = JSON.parse(new URL(url).searchParams.get('variables')), page = v.pageArgs.offset / 100;
    return reply({ data: { categoryGridRetrieve: { pageInfo: { totalCount: 2000 }, products: Object.entries(at).filter(([, [cat, n]]) => v.id.startsWith(cat) && n === page).map(([id, [, , p]]) => ({ id, name: id, price: { basePrice: p, discountedPrice: p } })) } } });
  });
  const items = [{ id: 'two', refs: ['EP1-PS5', 'EP1-PS4'], checked: Date.now() }, { id: 'gone', refs: ['EP2-OLD'], checked: Date.now() }], seen = [];
  await SOURCES.playstation.refresh(items.slice(0, 1), (id, r) => seen.push(r.price), { full: true });
  for (let cycle = 0; cycle < 6; cycle++) await SOURCES.playstation.refresh(items, (id, r) => seen.push(id === 'two' ? r.price : r), { full: false, cycle });
  assert.deepEqual([...new Set(seen)], [400, null]);
});

test('two entries that turn out to be one game are listed once, and old links keep working', async () => {
  const db = openDb(':memory:'), save = (id, name, info, popularity) => db.run('INSERT INTO games VALUES (?, ?, ?, ?, ?, ?)', id, name, JSON.stringify([name]), JSON.stringify(info), popularity, 1);
  save('rust', 'Rust', { appid: 252490, genres: [], screenshots: [] }, 3);
  save('rust-console-edition', 'Rust Console Edition', { genres: [], screenshots: [] }, 5);
  const m = createMonitor({ db, sources: { steam: source([{ refs: ['252490'], name: 'Rust', include: true }]), xbox: source([{ refs: ['X'], name: 'Rust Console Edition', include: true }]) }, rate: async () => 1, log: quiet });
  await m.discover();
  assert.deepEqual(Object.keys(m.games.get('rust').offers).sort(), ['steam', 'xbox']);
  assert.equal(m.isDuplicate(m.games.get('rust')), false);
  assert.equal(m.isDuplicate(m.games.get('rust-console-edition')), true);
});

test('saved catalogues are listed again once when the way of listing changes', () => {
  const db = openDb(':memory:'), make = () => createMonitor({ db, sources: { steam: source([]) }, rate: async () => 1, log: quiet });
  db.setMeta('discover:steam', 9e15);
  make();
  assert.equal(db.getMeta('discover:steam'), 0);
  db.setMeta('discover:steam', 9e15);
  make();
  assert.equal(db.getMeta('discover:steam'), 9e15);
});

test('popular games without a price are looked up by name, once a week, and a store in trouble is left alone', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const db = openDb(':memory:'), asked = { playstation: [], xbox: [] };
  const steam = source(['Celeste', 'Rust', 'Portal'].map((name, i) => ({ refs: [String(i)], name, rank: i, include: true })));
  const lookup = {
    playstation: async (g) => { asked.playstation.push(g.name); return g.name === 'Celeste' ? { price: 416, original: 1664, refs: ['EP1', 'c:1'], url: 'https://x.test' } : null; },
    xbox: async (g) => { asked.xbox.push(g.name); throw Object.assign(new Error('slow down'), { status: 429 }); },
  };
  const site = createSite({ db, sources: { steam, playstation: source([]), xbox: source([]) }, lookup, rate: async () => 1, log: quiet, afterDiscover: async () => {} });
  await site.monitor.discover();
  await site.findMissing();
  assert.equal(site.monitor.publicGame(site.monitor.games.get('celeste')).offers.playstation.price, 416);
  assert.deepEqual([...asked.playstation].sort().filter((n) => ['Celeste', 'Portal', 'Rust'].includes(n)), ['Celeste', 'Portal', 'Rust']);
  assert.ok(asked.xbox.length <= 2, 'stopped at the first refusal');
  const before = asked.playstation.length;
  await site.findMissing();
  assert.equal(asked.playstation.length, before, 'not asked again this week');
});

test('Steam: the price of a bundle with other games is not the price of the game', async (t) => {
  const asked = [], option = (o) => ({ formatted_final_price: '₹1', ...o });
  t.mock.method(globalThis, 'fetch', async (url) => {
    const q = JSON.parse(new URL(url).searchParams.get('input_json')), all = q.data_request.include_all_purchase_options;
    asked.push(q.ids.length);
    const items = { 1: [option({ packageid: 5, final_price_in_cents: '50000' })], 2: [option({ bundleid: 9, final_price_in_cents: '25900', original_price_in_cents: '149500' }), option({ packageid: 7, final_price_in_cents: '90000' }), option({ packageid: 6, final_price_in_cents: '26000', original_price_in_cents: '130000' })] };
    return reply({ response: { store_items: q.ids.map(({ appid }) => ({ success: 1, appid, best_purchase_option: items[appid][0], ...(all && { purchase_options: items[appid] }) })) } });
  });
  const got = {};
  await SOURCES.steam.refresh([{ id: 'plain', refs: ['1'] }, { id: 'bundled', refs: ['2'] }], (id, r) => { got[id] = [r.price, r.original]; });
  assert.deepEqual(got, { plain: [500, 500], bundled: [260, 1300] });
  assert.deepEqual(asked, [2, 1], 'only the bundled one is asked about again');
});
