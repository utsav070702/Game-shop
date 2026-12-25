import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../lib/db.mjs';
import { findTrailer } from '../lib/trailers.mjs';
import { createYoutube, dbKeep, pick, redisKeep, youtubeFromEnv } from '../lib/youtube.mjs';
import { fakeRedis } from './fake-redis.mjs';

const v = (id, title) => ({ id: { videoId: id.padEnd(11, '_') }, snippet: { title } });
const id = (s) => s.padEnd(11, '_');

test('only a video that names the game is its trailer', () => {
  assert.equal(pick([v('review', 'Trüberbrook Review'), v('react', 'Truberbrook Trailer Reaction'), v('right', 'Trüberbrook - Official Launch Trailer')], 'Trüberbrook'), id('right'));
  assert.equal(pick([v('two', 'Overcooked 2 - Official Trailer')], 'Overcooked'), null);
  assert.equal(pick([v('other', 'Some Other Game - Official Trailer')], 'Sunshine Farm'), null);
  assert.equal(pick([v('song', 'Mecho Wars main song')], 'Mecho Wars'), null);
  assert.equal(pick([v('goty', 'Middle-earth: Shadow of Mordor &amp; more - Launch Trailer')], 'Middle-earth: Shadow of Mordor Game of the Year Edition'), id('goty'));
  assert.equal(pick([v('play', 'Rocket Rush Gameplay (Nintendo Switch)')], 'Rocket Rush'), id('play'));
  assert.equal(pick([{ id: { videoId: '"><script>' }, snippet: { title: 'Rocket Rush Trailer' } }], 'Rocket Rush'), null);
  assert.equal(pick([v('bottle', 'Bottle Rocket Rush: Wreck Your Friends (Game Trailer)')], 'Rocket Rush'), null);
  assert.equal(pick([v('dance', 'Just Dance 2027 - Official Trailer')], 'Just Dance'), null);
  assert.equal(pick([v('after', 'New Trailer | The Last Remnant Remastered – Launch Trailer')], 'The Last Remnant Remastered'), id('after'));
  assert.equal(pick([v('pac', 'PAC-MAN™ 99 - Announcement Trailer - Nintendo Switch')], 'PAC-MAN 99'), id('pac'));
  assert.equal(pick(undefined, 'X'), null);
});

test('every answer is remembered, also when there is no video, on a PC and in Redis', async () => {
  for (const keep of [dbKeep(openDb(':memory:')), redisKeep(fakeRedis())]) {
    let asked = 0;
    const y = createYoutube({ key: 'k', keep, search: async (q) => { asked++; return { items: q.startsWith('Rocket') ? [v('rocket', 'Rocket Rush Trailer')] : [] }; } });
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await y.find({ id: 'a', name: 'Rocket Rush' }), { youtube: id('rocket') });
      assert.equal(await y.find({ id: 'b', name: 'Nothing' }), null);
    }
    assert.equal(asked, 2);
  }
});

test('when the searches of the day are used up, YouTube is left alone for a while', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let asked = 0;
  const y = createYoutube({ key: 'k', keep: dbKeep(openDb(':memory:')), search: async () => { asked++; throw Object.assign(new Error('HTTP 403'), { status: 403 }); } });
  assert.equal(await y.find({ id: 'a', name: 'A' }), undefined);
  assert.equal(await y.find({ id: 'b', name: 'B' }), undefined);
  assert.equal(asked, 1);
});

test('YouTube is asked only when every store answered and has nothing', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const no = async () => null, asked = [], youtube = { find: async (g) => { asked.push(g.name); return { youtube: 'abcdefghijk' }; } };
  const stores = { steam: no, xbox: no, playstation: no, nintendo: no };
  assert.deepEqual(await findTrailer({ name: 'A' }, stores, youtube), { store: 'youtube', youtube: 'abcdefghijk' });
  assert.deepEqual(await findTrailer({ name: 'B' }, { ...stores, xbox: async () => ({ mp4: 'x' }) }, youtube), { store: 'xbox', mp4: 'x' });
  assert.equal((await findTrailer({ name: 'C' }, { ...stores, xbox: async () => { throw new Error('down'); } }, youtube)).failed, true);
  assert.deepEqual(asked, ['A']);
  // Out of searches: tried again later instead of remembered as "no trailer".
  assert.deepEqual(await findTrailer({ name: 'D' }, stores, { find: async () => undefined }), { none: true, failed: true });
});

test('it is off without a key', () => {
  assert.equal(youtubeFromEnv({}, {}), null);
  assert.equal(youtubeFromEnv({}, { YOUTUBE_API_KEY: ' ' }), null);
});
