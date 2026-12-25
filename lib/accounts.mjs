// Accounts: signing in with Google, and staying signed in with a cookie.
// Google confirms who someone is. No password ever reaches this site.
import { createHash, createPublicKey, randomBytes, verify as checkSignature } from 'node:crypto';

const STAY = 180 * 24 * 3600; // seconds until someone has to sign in again
/** Which emails an account gets. Everything is on until its owner turns it off. */
export const MAIL = { new: true, free: true, price: true };

const secret = () => randomBytes(32).toString('hex');
/** Only a hash of the cookie is stored, so a copy of the database can't be used to sign in. */
const hash = (token) => createHash('sha256').update(token).digest('hex');
const account = ({ id, email, name }) => ({ id, email, name, client: secret(), mail: MAIL, at: Date.now() });

/** Accounts on a PC, in the price database. */
export function sqliteAccounts(db) {
  const read = (r) => r && { ...r, mail: { ...MAIL, ...JSON.parse(r.mail) } };
  return {
    async signIn(who) {
      const a = account(who);
      db.run('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET email = excluded.email, name = excluded.name', a.id, a.email, a.name, a.client, JSON.stringify(a.mail), a.at);
      return read(db.get('SELECT * FROM users WHERE id = ?', a.id));
    },
    async open(id) {
      const token = secret();
      db.run('DELETE FROM sessions WHERE until < ?', Date.now());
      db.run('INSERT INTO sessions VALUES (?, ?, ?)', hash(token), id, Date.now() + STAY * 1000);
      return token;
    },
    find: async (token) => read(db.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ? AND s.until > ?', hash(token), Date.now())),
    close: async (token) => { db.run('DELETE FROM sessions WHERE token = ?', hash(token)); },
    setMail: async (user, mail) => { db.run('UPDATE users SET mail = ? WHERE id = ?', JSON.stringify(mail), user.id); },
    all: async () => db.all('SELECT * FROM users').map(read),
  };
}

/** Accounts online, in Redis. */
export function redisAccounts(redis) {
  const read = (text) => { const u = text && JSON.parse(text); return u ? { ...u, mail: { ...MAIL, ...u.mail } } : undefined; };
  return {
    async signIn(who) {
      const a = account(who), key = `user:${a.id}`;
      // NX: signing in on two devices at once must not make two wishlists.
      await redis.atomic(['SET', key, JSON.stringify(a), 'NX'], ['SADD', 'users', a.id]);
      const user = { ...read(await redis.one('GET', key)), email: a.email, name: a.name };
      await redis.one('SET', key, JSON.stringify(user));
      return user;
    },
    async open(id) {
      const token = secret();
      await redis.one('SET', `session:${hash(token)}`, id, 'EX', STAY);
      return token;
    },
    async find(token) {
      const id = await redis.one('GET', `session:${hash(token)}`);
      return id ? read(await redis.one('GET', `user:${id}`)) : undefined;
    },
    close: async (token) => { await redis.one('DEL', `session:${hash(token)}`); },
    setMail: async (user, mail) => { await redis.one('SET', `user:${user.id}`, JSON.stringify({ ...user, mail })); },
    async all() {
      const ids = await redis.one('SMEMBERS', 'users'), out = [];
      for (let i = 0; i < ids.length; i += 200) out.push(...await redis.pipe(...ids.slice(i, i + 200).map((id) => ['GET', `user:${id}`])));
      return out.filter(Boolean).map(read);
    },
  };
}

/* ---------- the cookie ---------- */
export const tokenOf = (req) => (req.headers.cookie ?? '').match(/(?:^|;\s*)session=([0-9a-f]{64})(?:;|$)/)?.[1];
/** The page's own scripts can't read it, and other websites can't send it along with a change. */
export function cookie(req, token) {
  const https = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https';
  return `session=${token ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? STAY : 0}${https ? '; Secure' : ''}`;
}

/* ---------- Google ---------- */
async function googleKeys() {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(10e3) });
  if (!res.ok) throw new Error(`Google's keys: HTTP ${res.status}`);
  const age = Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] ?? 300);
  return { keys: (await res.json()).keys, until: Date.now() + age * 1000 };
}

/** Checks the signed note Google gives the page after someone signs in. verify() returns null if anything is wrong with it. */
export function createGoogle({ clientId, getKeys = googleKeys, now = Date.now }) {
  let saved = { keys: [], until: 0 };
  return {
    clientId,
    async verify(credential) {
      const [head, payload, signature, more] = String(credential ?? '').split('.');
      if (!signature || more !== undefined) return null;
      let h, p;
      try { [h, p] = [head, payload].map((x) => JSON.parse(Buffer.from(x, 'base64url').toString())); } catch { return null; }
      if (h?.alg !== 'RS256' || !p) return null;
      if (now() > saved.until) saved = await getKeys();
      const key = saved.keys.find((k) => k.kid === h.kid && k.kty === 'RSA');
      if (!key || !checkSignature('RSA-SHA256', Buffer.from(`${head}.${payload}`), createPublicKey({ key, format: 'jwk' }), Buffer.from(signature, 'base64url'))) return null;
      const ok = p.aud === clientId && ['accounts.google.com', 'https://accounts.google.com'].includes(p.iss)
        && p.exp * 1000 > now() && p.email_verified === true && typeof p.sub === 'string' && /^[^\s@<>]+@[^\s@<>]+$/.test(p.email ?? '');
      return ok ? { id: p.sub, email: p.email, name: String(p.name ?? p.email).slice(0, 80) } : null;
    },
  };
}
/** This site's client ID at Google. It isn't a secret: every visitor's browser gets it. GOOGLE_CLIENT_ID replaces it. */
const CLIENT_ID = '11337445825-3veuai6h5divvbs94uqic5k5lk5j1572.apps.googleusercontent.com';
export function googleFromEnv(env = process.env) {
  const set = env.GOOGLE_CLIENT_ID?.trim();
  // Anything else, such as the client secret pasted by mistake, must never be shown to visitors.
  return createGoogle({ clientId: /^[\w-]+\.apps\.googleusercontent\.com$/.test(set ?? '') ? set : CLIENT_ID });
}
