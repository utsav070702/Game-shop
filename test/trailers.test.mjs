import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findTrailer, nintendoTrailer, psTrailer, steamTrailer, xboxTrailers } from '../lib/trailers.mjs';

const steam = (name, more) => ({ name, thumbnail: 'http://shared.akamai.steamstatic.com/a.jpg', hls_h264: `https://video.akamai.steamstatic.com/${encodeURIComponent(name)}.m3u8`, ...more });

test('Steam: the launch trailer comes before diaries, DLC and gameplay', () => {
  const r = steamTrailer({ movies: [steam('Developer Diary'), steam('Season 4 Trailer'), steam('Gameplay'), steam('Official Launch Trailer')] });
  assert.equal(r.title, 'Official Launch Trailer');
  assert.equal(r.image, 'https://shared.akamai.steamstatic.com/a.jpg');
  assert.equal(steamTrailer({ movies: [steam('One'), steam('Two')] }).title, 'One');
  assert.equal(steamTrailer({}), null);
  assert.equal(steamTrailer(undefined), null);
});

test('videos from anywhere but the stores are left out', () => {
  for (const bad of ['javascript:alert(1)', 'https://steamstatic.com.evil.example/a.m3u8', 'https://evil.example/steamstatic.com/a.m3u8']) assert.equal(steamTrailer({ movies: [steam('Trailer', { hls_h264: bad })] }), null, bad);
});

test('Xbox: only videos that are trailers', () => {
  const v = (VideoPurpose, Caption) => ({ VideoPurpose, Caption, HLS: 'https://cdn.trailers.xboxservices.com/a.m3u8', PreviewImage: { Uri: '//store-images.s-microsoft.com/image/1' } });
  const [r, more] = xboxTrailers({ LocalizedProperties: [{ CMSVideos: [v('Hero', 'Hero'), v('trailer', 'The trailer')] }] });
  assert.deepEqual([r.title, r.image, more], ['The trailer', 'https://store-images.s-microsoft.com/image/1', undefined]);
  assert.deepEqual(xboxTrailers(undefined), []);
});

test('PlayStation: never the video of another game on the page', () => {
  const video = (n) => `"media":[{"role":"PREVIEW","type":"VIDEO","url":"https://vulcan.dl.playstation.net/${n}.mp4"}]`;
  const page = (mine) => `{"Concept:2":{${video('other')}},"Concept:1":{"id":"1",${mine}},"Concept:3":{${video('other')}}}`;
  assert.equal(psTrailer(page(video('mine')), '1').mp4, 'https://vulcan.dl.playstation.net/mine.mp4');
  assert.equal(psTrailer(page('"media":[]'), '1'), null);
  assert.equal(psTrailer('<html></html>', '1'), null);
});

test('Nintendo: the YouTube video on the page', () => {
  assert.equal(nintendoTrailer('<iframe src="https://www.youtube-nocookie.com/embed/Z_EIYSSl3cY?rel=0">').youtube, 'Z_EIYSSl3cY');
  assert.equal(nintendoTrailer("video_id: 'DCN7-r1WA5Q'").youtube, 'DCN7-r1WA5Q');
  assert.equal(nintendoTrailer('<p>No video</p>'), null);
});

test('stores are asked in order, and a store that fails is remembered', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const no = async () => null, broken = async () => { throw new Error('down'); }, has = async () => ({ mp4: 'x' });
  assert.deepEqual(await findTrailer({ name: 'G' }, { steam: no, xbox: no, playstation: has, nintendo: has }), { store: 'playstation', mp4: 'x' });
  assert.deepEqual(await findTrailer({ name: 'G' }, { steam: no, xbox: no, playstation: no, nintendo: no }), { none: true, failed: false });
  assert.deepEqual(await findTrailer({ name: 'G' }, { steam: broken, xbox: no, playstation: no, nintendo: no }), { none: true, failed: true });
});
