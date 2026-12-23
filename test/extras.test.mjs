import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { openDb } from '../lib/db.mjs';
import { isEdition, psEditions, steamEditions } from '../lib/extras.mjs';
import { createTelegram } from '../lib/telegram.mjs';
import { select, timing } from '../public/pricing.js';

test('editions are told apart from sequels and extras', () => {
  for (const t of ['DOOM Digital Deluxe Edition', 'DOOM: Gold Edition', 'DOOM Phantom Edition', 'DOOM Ultimate Bundle']) assert.ok(isEdition(t, ['DOOM']), t);
  for (const t of ['DOOM', 'DOOM Eternal Deluxe Edition', 'DOOM Deluxe Edition Upgrade', 'DOOM Season Pass', 'Doomed Deluxe Edition']) assert.ok(!isEdition(t, ['DOOM']), t);
});

test('Steam editions leave out in-game currency and the standard game', () => {
  const o = (purchase_option_name, final, original, more) => ({ purchase_option_name, final_price_in_cents: final, original_price_in_cents: original, formatted_final_price: '₹1', ...more });
  const r = steamEditions({ purchase_options: [o('Battlefield™ 6', '99900', '399900'), o('Battlefield™ 6 Game of the Year Edition', '299900', '599900', { packageid: 7 }), o('500 BFC for Battlefield™ 6', '40900')] }, ['Battlefield 6']);
  assert.deepEqual(r.map((e) => [e.name, e.price, e.original, e.url]), [['Battlefield 6 Game of the Year Edition', 2999, 5999, 'https://store.steampowered.com/sub/7/']]);
});

test('PlayStation editions and PS Plus', () => {
  const cta = (type, id, price) => ({ type, action: { param: [{ name: 'skuId', value: id + '-E001' }] }, price: { currencyCode: 'INR', serviceBranding: ['NONE'], ...price } });
  const included = cta('UPSELL_PS_PLUS_GAME_CATALOG', 'A', { discountedValue: 0, basePriceValue: 4399, serviceBranding: ['PS_PLUS'], isTiedToSubscription: true });
  const c = { selectableProducts: { purchasableProducts: [
    { id: 'A', name: 'G', edition: { type: 'STANDARD' }, storeDisplayClassification: 'FULL_GAME', mobilectas: [included, cta('ADD_TO_CART', 'A', { discountedValue: 439, basePriceValue: 4399 })] },
    { id: 'B', name: 'G: Deluxe Edition', edition: { type: 'PREMIUM' }, storeDisplayClassification: 'PREMIUM_EDITION', mobilectas: [cta('ADD_TO_CART', 'B', { discountedValue: 5299, basePriceValue: 5299 })] },
    { id: 'C', name: 'G costume', edition: {}, storeDisplayClassification: 'ADD_ON_PACK', mobilectas: [cta('ADD_TO_CART', 'C', { discountedValue: 9, basePriceValue: 9 })] }] } };
  const r = psEditions(c);
  assert.equal(r.plus, true);
  assert.deepEqual(r.editions.map((e) => [e.name, e.price]), [['G: Deluxe Edition', 5299]]);
  assert.deepEqual(psEditions(undefined), { plus: false, editions: [] });
});

test('good time to buy is only claimed with enough history', () => {
  const now = Date.parse('2027-02-01'), DAY = 864e5, t = (price, original, low, days) => timing({ price, original }, { low, lowAt: now - 5 * DAY, since: now - days * DAY }, now);
  assert.equal(t(500, 1000, 500, 40).title, 'Good time to buy');
  assert.equal(t(500, 1000, 500, 2).tone, 'maybe');
  assert.match(t(700, 1000, 500, 40).text, /₹200 above/);
  assert.equal(t(1000, 1000, 1000, 40).title, 'Full price now');
  assert.equal(t(0, 0, 0, 1).title, 'Free to play');
  assert.equal(timing({ price: 1, original: 1 }, null), null);
});

test('sales that end soon, and Game Pass', () => {
  const g = (name, hours, more) => ({ id: name, name, genres: [], offers: { steam: { status: 'ok', price: 1, original: 2, ends: new Date(Date.now() + hours * 36e5).toISOString() } }, ...more });
  const all = [g('later', 60), g('soon', 5), g('far', 200), g('over', -1), g('pass', 500, { pass: ['pc'] })];
  assert.deepEqual(select(all, { collection: 'ending', sort: 'ending' }).map((x) => x.game.name), ['soon', 'later']);
  assert.deepEqual(select(all, { collection: 'gamepass' }).map((x) => x.game.name), ['pass']);
});

test('Telegram: connects only with the right code, sends alerts, and keeps the token private', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gpc-')), file = path.join(dir, 'telegram.json'), db = openDb(':memory:');
  const token = '12345678:' + 'x'.repeat(35), sent = [];
  let updates = [], linked;
  const done = new Promise((r) => { linked = r; });
  const call = async (t, method, body) => {
    if (method === 'getMe') return { username: 'my_bot' };
    if (method === 'getUpdates') { const u = updates; updates = []; await new Promise((r) => setTimeout(r, 5)); return u; }
    sent.push(body); return {};
  };
  const tg = createTelegram({ db, file, call, onLinked: linked, log: { warn() {} } });
  await assert.rejects(tg.setup('nonsense'));
  await tg.setup(token);
  const me = 'a'.repeat(16), code = new URL(tg.link(me)).searchParams.get('start');
  const message = (text, id) => ({ update_id: id, message: { text, chat: { id, type: 'private' } } });
  updates = [message('/start wrong', 1), message(`/start ${code}`, 2)];
  assert.equal(await done, me);
  assert.equal(await tg.send(me, 'hello'), true);
  assert.equal(await tg.send('b'.repeat(16), 'hello'), false);
  assert.ok(sent.every((s) => s.chat_id === '2'));
  assert.ok(!JSON.stringify(tg.state(me)).includes(token));
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).bot, 'my_bot');
  tg.unlink(me);
  assert.equal(await tg.send(me, 'x'), false);
  rmSync(dir, { recursive: true });
});
