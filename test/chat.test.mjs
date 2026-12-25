import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChat, understand } from '../lib/chat.mjs';
import { simple, stylesOf } from '../lib/styles.mjs';

const DAY = 864e5;
let n = 0;
const game = (name, price, { stores = ['steam'], original = price, genres = ['Action'], ...more } = {}) => ({
  id: simple(name).replace(/ /g, '-'), name, genres, popularity: 6 - n++ / 10, released: Date.now() - 900 * DAY, pass: [], reviews: { percent: 90, count: 5000 }, ...more,
  offers: Object.fromEntries(stores.map((s, i) => [s, { status: 'ok', price: price + i * 100, original: original + i * 100, live: true, url: 'https://store.test/' }])),
});
function setup() {
  n = 0;
  const list = [
    game('Grand Theft Auto V Enhanced', 1249, { genres: ['Action', 'Adventure', 'Shooter'] }), game('Grand Theft Auto IV', 400, { genres: ['Action', 'Adventure'] }),
    game('Stardew Valley', 287, { genres: ['RPG', 'Simulation'] }), game('Elden Ring', 2274, { stores: ['playstation', 'steam'], genres: ['RPG'] }),
    game('Sleeping Dogs: Definitive Edition', 109, { original: 1000, genres: ['Action', 'Adventure'] }), game('Mafia: Definitive Edition', 329, { stores: ['playstation'], genres: ['Action', 'Adventure'] }),
    game('Mafia III: Definitive Edition', 1499, { genres: ['Action', 'Adventure'] }), game('Outlast', 69, { original: 700, genres: ['Horror'] }), game('Phasmophobia', 629, { genres: ['Horror', 'Multiplayer'] }),
    game('Control', 899), game('Aquatico', 500, { genres: ['Strategy'], description: 'Build a submarine base.' }), game('Later Game', 999, { released: Date.now() + 90 * DAY }),
  ];
  const games = new Map(list.map((g) => [g.id, g])), wishes = new Map();
  const chat = createChat({ games, visible: () => list, publicGame: (g) => g, isDuplicate: () => false, record: () => null, freeGames: async () => [{ title: 'Gift', ends: Date.now() + DAY }], status: () => ({ lastCheck: Date.now() }) });
  let context;
  const ask = async (text, more) => {
    const r = await chat.reply({ text, context, watch: async (id, on, target) => { if (on) wishes.set(id, target); else wishes.delete(id); }, watches: async () => [...wishes].map(([game, target]) => ({ game, target })), ...more });
    context = JSON.parse(JSON.stringify(r.context)); // it goes to the browser and back
    return { ...r, ids: r.cards.map((x) => x.id) };
  };
  return { ask, wishes, reset: (c) => { context = c; } };
}

test('prices, stores, genres and years are read from a sentence', () => {
  const f = (t) => understand(t).filters;
  assert.deepEqual(f('horror games on sale under ₹1,500 on ps5'), { max: 1500, stores: ['playstation'], sale: true, genres: ['Horror'] });
  assert.equal(f('something below 2k').max, 2000);
  assert.equal(f('1000 ke andar').max, 1000);
  assert.deepEqual([f('games between 200 and 500').min, f('games between 200 and 500').max], [200, 500]);
  assert.deepEqual(f('pc games from 2024'), { years: [2024, 2024], stores: ['steam', 'epic'] });
  assert.deepEqual(f('games not on epic').stores, ['steam', 'playstation', 'xbox', 'nintendo']);
  assert.deepEqual(f('rpg but no horror'), { genres: ['RPG'], not: ['Horror'] });
  assert.equal(f('games with 75% off').off, 75);
});

test('"games like GTA under 1000" gives games that play like it, not GTA itself', async () => {
  const { ask } = setup();
  const r = await ask('I played GTA now suggest me some game like GTA under 1000');
  assert.deepEqual(r.ids.slice(0, 2).sort(), ['mafia-definitive-edition', 'sleeping-dogs-definitive-edition']);
  assert.ok(!r.ids.some((id) => id.startsWith('grand-theft')) && !r.ids.includes('mafia-3-definitive-edition') && !r.ids.includes('later-game'));
  assert.deepEqual((await ask('only on ps5')).ids, ['mafia-definitive-edition'], 'the next message builds on it');
  assert.deepEqual((await ask('horror games')).act.filters, { genre: 'Horror', collection: '', min: null, max: null, sale: false, sort: 'popular', stores: ['steam', 'epic', 'playstation', 'xbox', 'nintendo'] }, 'a new question starts afresh');
});

test('filters are set, refined and cleared', async () => {
  const { ask } = setup();
  assert.equal((await ask('show horror games')).act.filters.genre, 'Horror');
  const { filters } = (await ask('on sale')).act;
  assert.deepEqual([filters.genre, filters.sale], ['Horror', true]);
  assert.deepEqual((await ask('clear filters')).act, { clear: true });
  assert.equal((await ask('suggest horror games')).act.filters, undefined, 'a suggestion leaves the page alone');
  assert.match((await ask('horror games under 10')).text, /found no horror games under ₹10\. There are 2 horror games/);
});

test('questions about one game', async () => {
  const { ask } = setup();
  assert.match((await ask('where is elden ring cheapest?')).text, /cheapest on PlayStation: ₹2,274.*\n.*Steam ₹2,374/);
  assert.match((await ask('is it on sale')).text, /^No, Elden Ring/);
  assert.match((await ask('elden rng price')).text, /to mean Elden Ring/);
  assert.match((await ask('price of control')).text, /^Control is cheapest/);
  assert.match((await ask('when is later game out')).text, /isn’t out yet/);
  assert.deepEqual((await ask('open stardew valley')).act, { open: 'stardew-valley' });
  assert.match((await ask('compare gta 5 and elden ring')).text, /Grand Theft Auto V Enhanced is cheaper/);
  assert.match((await ask('the second one')).text, /^Elden Ring/);
  assert.equal((await ask('price of gibberish quest')).act.search, 'gibberish quest');
});

test('the wishlist changes only when asked', async () => {
  const { ask, wishes } = setup();
  await ask('how does the wishlist work');
  await ask('games like stardew valley');
  assert.equal(wishes.size, 0);
  assert.equal((await ask('alert me when elden ring is under 1500')).changed, true);
  assert.deepEqual([...wishes], [['elden-ring', 1500]]);
  assert.deepEqual((await ask('show my wishlist')).ids, ['elden-ring']);
  await ask('remove elden ring from my wishlist');
  assert.equal(wishes.size, 0);
});

test('other subjects: found in descriptions, or admitted as unknown', async () => {
  const { ask } = setup();
  assert.deepEqual((await ask('submarine games')).ids, ['aquatico']);
  assert.match((await ask('what is free right now?')).text, /Gift/);
  assert.match((await ask('what is the capital of france')).text, /didn’t understand/);
  assert.match((await ask('games like valorant')).text, /Valorant/);
  assert.match((await ask('how do i sign in')).text, /Google/);
});

test('a made-up context from the browser is harmless', async () => {
  const { ask, reset } = setup();
  for (const c of [5, 'x', [], { kind: 'like', like: ['nope'], shown: {}, filters: { genres: ['__proto__'], stores: 'steam', max: 'x', topic: '(((a+)+' } }, { kind: 'list', filters: null, cards: [1, null], game: { a: 1 } }]) {
    reset(c);
    for (const text of ['more', 'under 500', 'the first one', 'should I buy it', '((((', '\\', '||||']) assert.ok((await ask(text)).text);
  }
});

test('styles come from known titles first', () => {
  assert.equal(stylesOf('DARK SOULS III').get('soulslike'), 2);
  assert.equal(stylesOf('Unknown', 'A cozy farming game').get('cozy'), 1);
  assert.ok(!stylesOf('Rusty Lake').has('survival-crafting'));
});

test('many ways to say the same', async () => {
  const f = (t) => understand(t).filters;
  for (const t of ['my budget is 1000', 'games worth 1000', '1000 ke andar', 'upto rs. 1,000', 'games under 1k']) assert.equal(f(t).max, 1000, t);
  assert.deepEqual(f('200 se 500 ke beech games'), { min: 200, max: 500 });
  assert.deepEqual(f('games more than 80% discount'), { off: 80, sale: true });
  assert.deepEqual(f('new ps5 games'), { collection: 'new', stores: ['playstation'] });
  assert.deepEqual(f('cheap horror games'), { max: 500, genres: ['Horror'] });
  for (const t of ['gta type games', 'which game should I play after gta 5', 'i am a big fan of gta', 'my brother likes gta, what should he play', 'alternatives to gta']) {
    const r = await setup().ask(t);
    assert.ok(r.ids.includes('sleeping-dogs-definitive-edition'), t);
  }
  assert.equal((await setup().ask('one game like gta')).ids.length, 1);
  assert.doesNotMatch((await setup().ask('i dont like gta, suggest something else')).text, /Because you like/);
});

test('a conversation keeps its subject', async () => {
  const { ask, wishes } = setup();
  await ask('price of elden ring');
  assert.match((await ask('what about on steam')).text, /^Elden Ring costs ₹2,374 on Steam/);
  assert.match((await ask('any similar games')).text, /Elden Ring/);
  await ask('horror games under 100');
  assert.deepEqual((await ask('increase budget to 1000')).context.filters, { max: 1000, genres: ['Horror'] });
  assert.deepEqual((await ask('any price')).context.filters, { genres: ['Horror'] });
  await ask('is outlast on sale');
  await ask('alert me at 50');
  assert.deepEqual([...wishes], [['outlast', 50]]);
  await ask('do not add gta to my wishlist');
  assert.equal(wishes.size, 1);
  assert.match((await ask('is outlast in my wishlist')).text, /^Yes.*₹50/);
});

test('what the site does not know, it says', async () => {
  const { ask } = setup();
  assert.match((await ask('system requirements of gta 5')).text, /don’t know that/);
  assert.match((await ask('is elden ring free')).text, /^No, Elden Ring isn’t free/);
  assert.match((await ask('is outlast multiplayer')).text, /don’t list Outlast as multiplayer/);
  assert.deepEqual((await ask('upcoming games')).ids, ['later-game']);
});

test('the price slider counts for every genre, and a written price wins', async () => {
  const { ask } = setup(), range = { min: 100, max: 700 };
  assert.deepEqual((await ask('horror games', { range })).ids, ['phasmophobia'], 'Outlast costs 69');
  assert.deepEqual((await ask('horror games', { range })).act.filters.min, 100, 'the filters of the page follow');
  assert.deepEqual((await ask('strategy games', { range })).ids, ['aquatico'], 'another genre, same range');
  assert.deepEqual((await ask('games like gta', { range })).ids.slice(0, 2).sort(), ['mafia-definitive-edition', 'sleeping-dogs-definitive-edition']);
  assert.deepEqual((await ask('Show games in this price range', { range: { min: 1000 } })).ids, ['mafia-3-definitive-edition', 'elden-ring'], 'moving it goes on with the same question');
  assert.deepEqual((await ask('horror games under 100', { range })).ids, ['outlast'], 'the written price wins');
  assert.deepEqual((await ask('on steam', { range })).ids, ['outlast'], 'also in the next message');
  assert.deepEqual((await ask('on steam', { range: { max: 650 } })).ids.sort(), ['outlast', 'phasmophobia'], 'until the slider is moved');
  assert.match((await ask('price of elden ring', { range })).text, /₹2,274/, 'a question about one game is answered');
  assert.match((await ask('horror games', { range: { min: 5000 } })).text, /found no horror games above ₹5,000\. There are 2 horror games/);
  for (const bad of [null, 5, 'x', { min: 'a' }, { min: 900, max: 10 }, { max: -5 }, { max: 1e99 }]) assert.equal((await ask('horror games', { range: bad })).ids.length, 2);
  assert.ok((await ask('Show games in this price range', { range, context: null })).ids.length);
});
