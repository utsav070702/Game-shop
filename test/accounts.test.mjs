import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import http from 'node:http';
import { test } from 'node:test';
import { createGoogle, googleFromEnv } from '../lib/accounts.mjs';
import { openDb } from '../lib/db.mjs';
import { createHosted } from '../lib/hosted.mjs';
import { createBrevo, deliver, newGames, siteUrl } from '../lib/mail.mjs';
import { passOn } from '../lib/proxy.mjs';
import { createSite } from '../lib/site.mjs';
import { fakeRedis } from './fake-redis.mjs';

const quiet = { log() {}, warn() {}, error: console.error };
const GUEST = 'a'.repeat(32), OTHER = 'b'.repeat(32), ID = 'site.apps.googleusercontent.com';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
function credential(who, { head = {}, key = privateKey } = {}) {
  const text = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ iss: 'https://accounts.google.com', aud: ID, exp: Date.now() / 1000 + 600, sub: who, email: `${who}@gmail.com`, email_verified: true, name: `${who} Test`, ...(typeof who === 'object' && who) })}`;
  return `${text}.${sign('RSA-SHA256', Buffer.from(text), key).toString('base64url')}`;
}
const google = () => createGoogle({ clientId: ID, getKeys: async () => ({ keys: [jwk], until: Date.now() + 1e6 }) });

/** The same site on a PC and online, with a made-up store and nothing sent for real. */
function setup(kind) {
  const store = { prices: { 'Elden Ring': 1000, 'Hades II': 800 }, promos: [] }, sent = [];
  const sources = { steam: {
    discover: async () => Object.keys(store.prices).map((name, i) => ({ refs: [name], name, rank: i, include: true, detailed: true })),
    refresh: async (items, report) => { for (const i of items) if (store.prices[i.refs[0]] != null) report(i.id, { price: store.prices[i.refs[0]], original: 1000, url: 'https://store.test/x' }); return { failed: 0, jobs: 1 }; },
  } };
  const options = { sources, log: quiet, rate: async () => 110, afterDiscover: async () => {}, freeList: async () => store.promos, google: google(),
    mail: { url: 'https://site.test', send: async (m) => { if (store.down) throw new Error('down'); sent.push(m); } } };
  const pause = () => new Promise((r) => setTimeout(r, 5));
  if (kind === 'online') {
    const redis = fakeRedis(), site = createHosted({ redis, interval: 1, ...options });
    // A visitor adds a game, as /api/compare does.
    const add = (name) => redis.one('RPUSH', 'added', JSON.stringify({ name, found: found(store, name) }));
    return { store, sent, handle: site.handle, add, check: async () => { await pause(); await site.refresh(); } };
  }
  const db = openDb(':memory:'), site = createSite({ db, ...options });
  const check = async () => { await pause(); await site.monitor.round({ until: Infinity, save: site.step }); };
  return { store, sent, add: async (name) => { site.monitor.addCompared(name, found(store, name)); }, handle: (req, res) => site.handle(req, res, new URL(req.url, 'http://localhost')), check };
}
const found = (store, name) => ({ genres: [], offers: { steam: { status: 'ok', refs: [name], price: store.prices[name], original: 1000, url: 'https://store.test/x' } } });
async function serve(t, handle) {
  const server = http.createServer((req, res) => Promise.resolve(handle(req, res)).catch((err) => { res.statusCode = err.status ?? 500; res.end(JSON.stringify({ error: err.message })); }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const ask = async (path, data, cookie, headers = {}) => {
    const res = await fetch(base + path, { method: data ? 'POST' : 'GET', headers: { ...(data && { 'content-type': 'application/json' }), ...(cookie && { cookie }), ...headers }, body: data && JSON.stringify(data) });
    return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie') };
  };
  const signIn = async (who, client) => (await ask('/api/login', { credential: credential(who), client })).cookie.split(';')[0];
  return { base, ask, signIn };
}
const got = (sent, who) => sent.filter((m) => m.to.includes(`${who}@gmail.com`)).map((m) => m.subject);

test('only a genuine, current Google sign-in for this site is accepted', async () => {
  const g = google(), ok = (c) => g.verify(c);
  assert.deepEqual(await ok(credential('ann')), { id: 'ann', email: 'ann@gmail.com', name: 'ann Test' });
  const claims = { sub: 'ann', email: 'ann@gmail.com' };
  for (const wrong of [{ aud: 'another-site' }, { iss: 'https://evil.test' }, { exp: Date.now() / 1000 - 1 }, { email_verified: false }]) assert.equal(await ok(credential({ ...claims, ...wrong })), null, JSON.stringify(wrong));
  assert.equal(await ok(credential('ann', { key: stranger })), null, 'signed by someone else');
  assert.equal(await ok(credential('ann', { head: { alg: 'none' } })), null);
  assert.equal(await ok(credential('ann', { head: { kid: 'k2' } })), null);
  const [h, , s] = credential('ann').split('.');
  assert.equal(await ok(`${h}.${b64({ ...claims, aud: ID })}.${s}`), null, 'changed after signing');
  for (const junk of ['', 'a.b.c', null, 'x']) assert.equal(await ok(junk), null);
});

for (const kind of ['pc', 'online']) {
  test(`${kind}: signing in moves the wishlist to the account, and signing out ends it`, async (t) => {
    const s = setup(kind), { ask, signIn } = await serve(t, s.handle);
    await s.check();
    assert.equal((await ask('/api/login', { credential: 'fake.fake.fake', client: GUEST })).status, 401);
    await ask('/api/watch', { client: GUEST, game: 'elden-ring', target: 600 });
    const ann = await signIn('ann', GUEST);
    const list = async (client, cookie) => (await ask(`/api/wishlist?client=${client}`, null, cookie)).body.items.map((i) => [i.game.id, i.target]);
    assert.deepEqual(await list(GUEST, ann), [['elden-ring', 600]]);
    assert.deepEqual(await list(GUEST), [], 'no longer in the browser without the account');
    assert.deepEqual(await list(OTHER, await signIn('ann', OTHER)), [['elden-ring', 600]], 'the same on a second device');
    assert.deepEqual(await list(OTHER, await signIn('bob', OTHER)), []);
    const { user } = (await ask('/api/me', null, ann)).body;
    assert.deepEqual(user, { name: 'ann Test', email: 'ann@gmail.com', mail: { new: true, free: true, price: true } });
    await ask('/api/logout', {}, ann);
    assert.equal((await ask('/api/me', null, ann)).body.user, null);
    assert.equal((await ask('/api/account', { mail: { new: false } }, ann)).status, 401);
  });

  test(`${kind}: a wishlist price change is emailed only to the people who saved that game`, async (t) => {
    const s = setup(kind), { ask, signIn } = await serve(t, s.handle);
    await s.check();
    const ann = await signIn('ann'), bob = await signIn('bob'), cat = await signIn('cat'), dan = await signIn('dan');
    await ask('/api/watch', { game: 'elden-ring' }, ann);
    await ask('/api/watch', { game: 'hades-ii' }, bob);
    await ask('/api/watch', { game: 'elden-ring' }, dan);
    await ask('/api/account', { mail: { price: false } }, dan);
    await ask('/api/watch', { client: GUEST, game: 'elden-ring' }); // not signed in, so there is no address
    await s.check();
    assert.deepEqual(s.sent, [], 'nothing changed');

    s.store.prices['Elden Ring'] = 700;
    await s.check();
    assert.deepEqual(s.sent.map((m) => [m.to, m.subject]), [[['ann@gmail.com'], 'Elden Ring: ₹1,000 to ₹700']]);
    for (const body of [s.sent[0].text, s.sent[0].html]) for (const part of ['Old price: ₹1,000', 'New price: ₹700', 'https://site.test/#elden-ring', 'https://store.test/x']) assert.ok(body.includes(part), part);
    s.store.prices['Elden Ring'] = 900;
    await s.check();
    assert.equal(s.sent.at(-1).subject, 'Elden Ring: ₹700 to ₹900', 'also when it goes up');

    await ask('/api/watch', { game: 'elden-ring', on: false }, ann);
    s.store.prices['Elden Ring'] = 500;
    await s.check();
    assert.equal(s.sent.length, 2, 'nothing after removing it');
    assert.deepEqual(got(s.sent, 'cat'), []);
    assert.ok(cat);
  });

  test(`${kind}: new games are announced once to everyone who wants it, but not the first build`, async (t) => {
    const s = setup(kind), { ask, signIn } = await serve(t, s.handle);
    await signIn('ann');
    await ask('/api/account', { mail: { new: false } }, await signIn('bob'));
    await s.check(); await s.check();
    assert.deepEqual(s.sent, []);
    s.store.prices.Celeste = 400;
    await s.add('Celeste');
    await s.check(); await s.check();
    assert.deepEqual(s.sent.map((m) => [m.to, m.subject]), [[['ann@gmail.com'], 'New game: Celeste']]);
    assert.ok(s.sent[0].text.includes('₹400 on Steam') && s.sent[0].text.includes('https://site.test/#celeste'));
  });

  test(`${kind}: a paid game that becomes free is emailed to everyone, once`, async (t) => {
    const s = setup(kind), { signIn } = await serve(t, s.handle);
    const promo = (title) => ({ title, original: 499, ends: new Date(Date.now() + 1e8).toISOString(), url: 'https://epic.test/p' });
    s.store.promos = [promo('Old Promo')];
    await signIn('ann'); await signIn('bob');
    await s.check(); await s.check();
    assert.deepEqual(s.sent, [], 'what was already free isn’t news');
    s.store.prices['Hades II'] = 0;
    await s.check();
    assert.deepEqual(s.sent.map((m) => [m.to, m.subject]), [[['ann@gmail.com', 'bob@gmail.com'], 'Now free: Hades II']]);
    assert.ok(s.sent[0].text.includes('Free on Steam, was ₹800'));
    s.store.prices['Hades II'] = 800; await s.check();
    s.store.prices['Hades II'] = 0; await s.check();
    assert.equal(s.sent.length, 1, 'a store that wavers isn’t news either');
  });

  test(`${kind}: emails that can’t be sent wait for the next check`, async (t) => {
    const s = setup(kind), { ask, signIn } = await serve(t, s.handle);
    await s.check();
    await ask('/api/watch', { game: 'elden-ring' }, await signIn('ann'));
    s.store.down = true;
    s.store.prices['Elden Ring'] = 700;
    await s.check();
    assert.equal(s.sent.length, 0);
    s.store.down = false;
    await s.check(); await s.check();
    assert.equal(s.sent.length, 1);
  });
}

test('Epic’s weekly free games are announced even if they aren’t in the catalogue', async (t) => {
  const s = setup('pc'), { signIn } = await serve(t, s.handle);
  await signIn('ann');
  await s.check();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 6 * 60e3 }); // the list is kept for 5 minutes
  s.store.promos = [{ title: 'Tiny Game', original: 499, ends: new Date(Date.now() + 1e8).toISOString(), url: 'https://epic.test/p' }];
  await s.check(); await s.check();
  assert.deepEqual(s.sent.map((m) => m.subject), ['Now free: Tiny Game']);
  assert.ok(s.sent[0].text.includes('https://epic.test/p'));
});

test('the sign-in cookie works through the page on Vercel, and is HTTPS only there', async (t) => {
  const s = setup('online'), back = await serve(t, s.handle);
  const { ask } = await serve(t, (req, res) => passOn(back.base, req, res));
  const r = await ask('/api/login', { credential: credential('ann') }, null, { 'x-forwarded-proto': 'https' });
  assert.match(r.cookie, /HttpOnly; SameSite=Lax; .*Secure/);
  assert.equal((await ask('/api/me', null, r.cookie.split(';')[0])).body.user.email, 'ann@gmail.com');
});

test('Brevo: everyone gets a separate email, and only a refused one is given up', async (t) => {
  const seen = [];
  let status = 201;
  const { base } = await serve(t, async (req, res) => { let raw = ''; for await (const c of req) raw += c; seen.push([req.headers['api-key'], JSON.parse(raw)]); res.statusCode = status; res.end('{"message":"no"}'); });
  const send = createBrevo({ key: 'secret', from: 'me@test.in', url: base }), item = () => ({ to: ['a@x.in', 'b@x.in'], subject: 'S', html: 'H', text: 'T', at: Date.now() });
  const run = async (list) => { await deliver({ next: async () => list[0], done: async () => list.shift() }, send, { log: quiet }); return list.length; };
  assert.equal(await run([item()]), 0);
  assert.equal(seen[0][0], 'secret');
  assert.deepEqual(seen[0][1].messageVersions, [{ to: [{ email: 'a@x.in' }] }, { to: [{ email: 'b@x.in' }] }]);
  status = 429; assert.equal(await run([item(), item()]), 2);
  status = 400; assert.equal(await run([item(), item()]), 0);
  const n = seen.length;
  assert.equal(await run([{ ...item(), at: 0 }]), 0);
  assert.equal(seen.length, n, 'too old to send');
});

test('emails escape names from the stores and link to the public address', () => {
  const m = newGames('https://site.test', [{ id: 'x', name: '<b>"X"\r\nBcc: y', price: 5, currency: 'GBP', store: 'nintendo', url: 'javascript:alert(1)' }]);
  assert.ok(!m.html.includes('<b>') && !m.html.includes('javascript:') && !/[\r\n]/.test(m.subject) && m.text.includes('£5.00 on Nintendo'));
  assert.equal(siteUrl({ SITE_URL: 'shop.vercel.app/' }), 'https://shop.vercel.app');
  assert.equal(siteUrl({}), 'http://localhost:3000');
});

test('a client secret set by mistake is never used, because visitors can see the client ID', () => {
  const usual = googleFromEnv({}).clientId;
  assert.match(usual, /\.apps\.googleusercontent\.com$/);
  assert.equal(googleFromEnv({ GOOGLE_CLIENT_ID: 'GOCSPX-example' }).clientId, usual);
  assert.equal(googleFromEnv({ GOOGLE_CLIENT_ID: ` ${ID} ` }).clientId, ID);
});
