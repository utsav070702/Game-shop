import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare } from '../lib/compare.mjs';
import { cleanTitle, matcher, slug } from '../lib/match.mjs';
import { isGameTitle, parseEpic, parseEpicFree, parseNintendo, parsePsGamePage, parsePsPage, parseSteam, parseXbox } from '../lib/stores.mjs';
import { best, closeness, matches, rupees, select } from '../public/pricing.js';

test('the same game matches however a store writes it', () => {
  const same = matcher(["Marvel's Spider-Man 2"]);
  assert.ok(same('Marvel’s Spider-Man™ 2'));
  assert.ok(matcher(['Elden Ring'])('ELDEN RING PS4 & PS5'));
  assert.ok(matcher(['Borderlands 4'])('Borderlands®4'));
  assert.ok(matcher(['Grand Theft Auto V'])('Grand Theft Auto V (PS4™ & PS5™)'));
  assert.ok(matcher(['Hades II'])('Hades II – Nintendo Switch 2 Edition'));
  assert.ok(matcher(['Forza Horizon 5'])('Forza Horizon 5 Standard Edition'));
  assert.equal(cleanTitle('PC'), 'PC');
  assert.equal(slug('God of War Ragnarök'), 'god-of-war-ragnarok');
});

test('DLC, deluxe editions and sequels do not match', () => {
  const same = matcher(['Elden Ring']);
  for (const t of ['ELDEN RING NIGHTREIGN', 'ELDEN RING Shadow of the Erdtree', 'ELDEN RING Deluxe Edition', 'ELDEN RING Adventure Guide']) assert.ok(!same(t), t);
  assert.ok(!matcher(['God of War'])('God of War Ragnarök'));
});

test('store suggestions leave out extras and adult titles', () => {
  for (const t of ['Celeste Soundtrack', 'Trombone Champ: Celeste Song Pack', 'Luna: Hentai Puzzle 18+']) assert.ok(!isGameTitle(t), t);
  for (const t of ['Celeste', 'Ghost of Tsushima', 'Demon Slayer', 'Democracy 4']) assert.ok(isGameTitle(t), t);
});

const psPrice = (sku, fields) => `{"name":"skuId","value":"${sku}"},{"name":"rewardId","value":"OUTRIGHT"}]},"price":{"__typename":"Price",${Object.entries({
  basePrice: '"x"', serviceBranding: '["NONE"]', endTime: 'null', basePriceValue: 4999, discountedValue: 4999, currencyCode: '"INR"', isFree: false, isTiedToSubscription: false, ...fields,
}).map(([k, v]) => `"${k}":${v}`).join(',')},"membershipType":null}`;

test('PlayStation: uses the sale price, ignores trials, subscriptions and other editions', () => {
  const html = [
    psPrice('ABC_00-GAME-E005', { basePriceValue: 0, discountedValue: 0, isFree: true }),
    psPrice('ABC_00-GAME-E003', { discountedValue: 1249, endTime: '"1799452740000"' }),
    psPrice('ABC_00-GAME-E003', { discountedValue: 0, isFree: true, isTiedToSubscription: true, serviceBranding: '["EA_ACCESS"]' }),
    psPrice('ABC_00-GAME-E003', { discountedValue: 999, serviceBranding: '["PS_PLUS"]' }),
    psPrice('ABC_00-OTHER-E001', { discountedValue: 100 }),
  ].join(',');
  const got = parsePsPage(html, 'ABC_00-GAME');
  assert.equal(got.price, 1249);
  assert.equal(got.original, 4999);
  assert.equal(got.ends, new Date(1799452740000).toISOString());
  const page = `"Product:ABC_00-GAME":{"id":"ABC_00-GAME","name":"Battlefield™ 6"},"Product:ABC_00-OTHER":{"name":"Battlefield™ 6 Deluxe"},${html}`;
  assert.equal(parsePsGamePage(page, matcher(['Battlefield 6'])).price, 1249);
  assert.equal(parsePsGamePage(page, matcher(['Something else'])), null);
});

test('PlayStation: a genuinely free game is free', () => {
  assert.equal(parsePsPage(psPrice('F-G-E001', { basePriceValue: 0, discountedValue: 0, isFree: true }), 'F-G').price, 0);
});

test('Xbox: ignores expired and members-only prices', () => {
  const avail = (ListPrice, extra = {}, end = '2030-01-01') => ({ Actions: ['Purchase'], Conditions: { StartDate: '2020-01-01', EndDate: end }, OrderManagementData: { Price: { CurrencyCode: 'INR', ListPrice, MSRP: 3499 } }, ...extra });
  const product = {
    ProductId: 'X', LocalizedProperties: [{ ProductTitle: 'Game' }],
    DisplaySkuAvailabilities: [
      { Sku: { SkuType: 'full' }, Availabilities: [avail(3499), avail(2274.35), avail(1000, { RemediationRequired: true }), avail(500, {}, '2021-01-01'), { ...avail(0), Actions: ['License'] }] },
      { Sku: { SkuType: 'trial' }, Availabilities: [avail(0)] },
    ],
  };
  const got = parseXbox(product, Date.parse('2026-12-23'));
  assert.equal(got.price, 2274.35);
  assert.equal(got.original, 3499);
});

test('Epic: unreleased games priced 0 are not free', () => {
  const item = (o) => ({ title: 'Game', productSlug: 'game/home', releaseDate: '2099-01-01', price: { totalPrice: { originalPrice: 0, discountPrice: 0, currencyCode: 'INR' } }, ...o });
  assert.equal(parseEpic([item()], ['Game']), null);
  const got = parseEpic([item({ price: { totalPrice: { originalPrice: 320500, discountPrice: 96150, currencyCode: 'INR' } } })], ['Game']);
  assert.deepEqual([got.price, got.original, got.url], [961.5, 3205, 'https://store.epicgames.com/en-US/p/game']);
});

test('Epic free games: only offers running now', () => {
  const now = Date.parse('2026-12-23');
  const item = (start, end) => ({ title: 'G', productSlug: 'g', price: { totalPrice: { originalPrice: 1000, discountPrice: 0 } }, promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: start, endDate: end, discountSetting: { discountPercentage: 0 } }] }] } });
  assert.equal(parseEpicFree([item('2026-12-20', '2026-12-25'), item('2026-12-24', '2026-12-26'), { title: 'none', price: {} }], now).length, 1);
});

test('Steam: price in rupees; unreleased games keep details but have no price', () => {
  const d = { type: 'game', name: 'Game', price_overview: { currency: 'INR', initial: 359900, final: 233900 } };
  assert.equal(parseSteam(d, 1).price, 2339);
  assert.equal(parseSteam({ ...d, price_overview: undefined }, 1).price, null);
  assert.equal(parseSteam({ ...d, type: 'dlc' }, 1), null);
});

test('Nintendo: converts from pounds and is marked approximate', () => {
  const byId = new Map([['7001', { title: 'Game', url: '/en-gb/x.html' }]]);
  const got = parseNintendo([{ title_id: 7001, regular_price: { currency: 'GBP', raw_value: '49.99' }, discount_price: { raw_value: '4.99' } }, { title_id: 2, sales_status: 'not_found' }], byId, 100);
  assert.deepEqual([got.price, got.original, got.approx, got.local], [499, 4999, true, '£4.99']);
});

const offer = (price, original = price) => ({ title: 't', url: 'https://x', price, original });

test('a store outage keeps the last price; "free" next to paid stores is dropped', async () => {
  const stores = { steam: async () => { throw new Error('down'); }, epic: async () => null, xbox: async () => offer(500), playstation: async () => offer(0) };
  const warn = console.warn; console.warn = () => {};
  try {
    const game = { name: 'Game', names: ['Game'] };
    const fresh = await compare(game, undefined, stores);
    assert.equal(fresh.offers.steam.status, 'error');
    assert.equal(fresh.offers.epic.status, 'none');
    assert.equal(fresh.offers.playstation.status, 'none');
    const kept = await compare(game, { offers: { steam: { status: 'ok', ...offer(400) } } }, stores);
    assert.deepEqual([kept.offers.steam.price, kept.offers.steam.stale], [400, true]);
  } finally { console.warn = warn; }
});

test('a real giveaway (free, with an original price) is kept', async () => {
  const got = await compare({ name: 'G', names: ['G'] }, undefined, { steam: async () => offer(500), epic: async () => offer(0, 500) });
  assert.equal(best(got).winners[0], 'epic');
});

const ok = (price, original = price) => ({ status: 'ok', price, original });
const list = [
  { name: 'Alpha', genres: ['Action'], offers: { steam: ok(1159, 2899), epic: ok(1159.6, 2899), xbox: ok(2000) } },
  { name: "Baldur's Gate 3", genres: ['RPG'], offers: { steam: ok(1949, 2999), nintendo: { status: 'none' } } },
  { name: 'Pokémon', genres: ['RPG'], offers: { nintendo: ok(5000) } },
];

test('lowest price, ties and savings', () => {
  assert.deepEqual(best(list[0]), { price: 1159, winners: ['steam', 'epic'], discount: 60, saving: 841 });
  assert.deepEqual(best(list[0], ['xbox']).winners, ['xbox']);
  assert.equal(best(list[1], ['xbox']), null);
  assert.equal(rupees(0), 'Free');
  assert.equal(rupees(123456.7), '₹1,23,456');
});

test('suggestions: the closest titles come first, from the first letter', () => {
  const order = (q, names) => names.map((n) => [closeness(n, q), n]).filter(([c]) => c < 9).sort((a, b) => a[0] - b[0]).map(([, n]) => n);
  assert.deepEqual(order('m', ['Halo Meridian', 'Minecraft', 'Doom']), ['Minecraft', 'Halo Meridian']);
  assert.deepEqual(order('craft', ['Minecraft', 'The Craft', 'Craftopia', 'Craft']), ['Craft', 'Craftopia', 'The Craft', 'Minecraft']);
  assert.deepEqual(order('gta', ['Grand Theft Auto V Enhanced', 'Doom']), ['Grand Theft Auto V Enhanced']);
  assert.deepEqual(order('rdr2', ['Red Dead Redemption 2', 'Red Dead Redemption']), ['Red Dead Redemption 2']);
  assert.deepEqual(order('assassins cr', ['Assassin’s Creed Shadows']), ['Assassin’s Creed Shadows']);
  assert.deepEqual(order('pokemon', ['Pokémon Violet']), ['Pokémon Violet']);
  assert.deepEqual(order('!?', ['Doom']), []);
});

test('search and filters', () => {
  const got = (f) => select(list, f).map((x) => x.game.name);
  assert.ok(matches(list[1], 'baldurs gate'));
  assert.deepEqual(got({ query: 'pokemon' }), ['Pokémon']);
  assert.deepEqual(got({ genre: 'RPG', sort: 'price' }), ["Baldur's Gate 3", 'Pokémon']);
  assert.deepEqual(got({ max: 1500 }), ['Alpha']);
  assert.deepEqual(got({ min: 3000 }), ['Pokémon']);
  assert.deepEqual(got({ stores: ['xbox'] }), ['Alpha']);
  assert.deepEqual(got({ stores: ['xbox'], sale: true }), []);
  assert.deepEqual(got({ stores: [] }), []);
});
