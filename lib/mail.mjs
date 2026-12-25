// Emails about new games, free games and wishlist prices. They go out through Brevo's web API:
// free hosts such as Render block the ports that ordinary mail (SMTP) uses.
import { rupees, STORES } from '../public/pricing.js';

const GROUP = 100; // people per request; each still gets an email of their own
const KEEP_TRYING = 24 * 3600e3; // after a day the prices in an email are too old to send
const MOST = 30; // games listed in one email

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const cash = (price, currency = 'INR') => (price === 0 ? 'Free' : currency === 'GBP' ? `£${price.toFixed(2)}` : rupees(price));
const store = (id) => STORES[id]?.name ?? id;
const gameUrl = (site, id) => `${site}/#${encodeURIComponent(id)}`;

/** The site's public address, for the links in emails. */
export function siteUrl(env = process.env) {
  const v = env.SITE_URL?.trim() || env.VERCEL_PROJECT_PRODUCTION_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${Number(env.PORT) || 3000}`;
  return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).origin;
}

/** rows: [{ name, url, line, buy }]. line is plain text, buy is a link to the store. */
function email(site, subject, intro, rows, extra = 0, why) {
  const web = (u) => (/^https?:\/\//i.test(u ?? '') ? u : null);
  const more = extra > 0 ? `And ${extra.toLocaleString('en-IN')} more on the site.` : '';
  return {
    subject: subject.replace(/\s+/g, ' ').slice(0, 150),
    text: [intro, ...rows.map((r) => [r.name, r.line, r.url, web(r.buy) && r.buy !== r.url && `Store: ${r.buy}`].filter(Boolean).join('\n')), more && `${more}\n${site}/`, `${why} Choose your emails: ${site}/#/login`].filter(Boolean).join('\n\n'),
    html: `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:24px;background:#f3f3f7;font:16px/1.5 Arial,sans-serif;color:#1c1b26"><div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:24px">
<p style="margin:0 0 8px">${esc(intro)}</p>${rows.map((r) => `
<div style="padding:14px 0;border-top:1px solid #e4e3ee"><a href="${esc(r.url)}" style="font-size:18px;font-weight:bold;color:#4a4191">${esc(r.name)}</a><br>${esc(r.line)}${web(r.buy) && r.buy !== r.url ? `<br><a href="${esc(r.buy)}" style="color:#4a4191">Open in the store</a>` : ''}</div>`).join('')}${more ? `
<p><a href="${esc(site)}/" style="color:#4a4191">${esc(more)}</a></p>` : ''}
<p style="margin:16px 0 0;font-size:13px;color:#66647a">${esc(why)} <a href="${esc(site)}/#/login" style="color:#66647a">Choose your emails</a></p></div></body></html>`,
  };
}

/** games: [{ id, name, price, currency, store, url }], best known first. */
export const newGames = (site, games) => email(site, games.length === 1 ? `New game: ${games[0].name}` : `${games.length.toLocaleString('en-IN')} new games added`,
  games.length === 1 ? 'A new game was added to Game price check:' : 'New games were added to Game price check:',
  games.slice(0, MOST).map((g) => ({ name: g.name, url: gameUrl(site, g.id), line: `${cash(g.price, g.currency)} on ${store(g.store)}`, buy: g.url })), games.length - MOST,
  'You get this because you signed in to Game price check.');

/** games: [{ id, name, before, currency, store, url, ends }]. id is missing for a game that isn't in the catalogue. */
export const freeGames = (site, games) => email(site, games.length === 1 ? `Now free: ${games[0].name}` : `${games.length} games are now free`,
  games.length === 1 ? 'A paid game is now free:' : 'These paid games are now free:',
  games.slice(0, MOST).map((g) => ({ name: g.name, url: g.id ? gameUrl(site, g.id) : g.url, buy: g.url,
    line: `Free on ${store(g.store)}, was ${cash(g.before, g.currency)}${g.ends && Date.parse(g.ends) > Date.now() ? `. Until ${new Date(g.ends).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}` : ''}` })), games.length - MOST,
  'You get this because you signed in to Game price check.');

/** games: [{ id, name, before, price, currency, store, url }], all from one person's wishlist. */
export const priceChanges = (site, games) => email(site, games.length === 1 ? `${games[0].name}: ${cash(games[0].before, games[0].currency)} to ${cash(games[0].price, games[0].currency)}` : `Prices changed for ${games.length} games on your wishlist`,
  games.length === 1 ? 'The price of a game on your wishlist changed:' : 'Prices of games on your wishlist changed:',
  games.slice(0, MOST).map((g) => ({ name: g.name, url: gameUrl(site, g.id), buy: g.url,
    line: `Old price: ${cash(g.before, g.currency)}. New price: ${cash(g.price, g.currency)} on ${store(g.store)}` })), games.length - MOST,
  'You get this because these games are on your wishlist.');

/** One entry in the queue per request to Brevo. */
export const addressed = (message, people, personal = false) => Array.from({ length: Math.ceil(people.length / GROUP) }, (_, i) => ({ ...message, personal, at: Date.now(), to: people.slice(i * GROUP, (i + 1) * GROUP).map((p) => p.email) }));

export const sqliteQueue = (db) => ({
  add: (items) => { for (const i of items) db.run('INSERT INTO mail (item) VALUES (?)', JSON.stringify(i)); },
  next: async () => { const r = db.get('SELECT item FROM mail ORDER BY id LIMIT 1'); return r && JSON.parse(r.item); },
  done: async () => { db.run('DELETE FROM mail WHERE id = (SELECT MIN(id) FROM mail)'); },
});
export const redisQueue = (redis) => ({
  next: async () => JSON.parse(await redis.one('LINDEX', 'mail', 0) ?? 'null'),
  done: () => redis.one('LPOP', 'mail'),
});

/** Sends what is waiting. If Brevo can't take it now, the rest stays in the queue for the next round. */
export async function deliver(queue, send, { until = Infinity, log = console } = {}) {
  for (let item; Date.now() < until && (item = await queue.next());) {
    if (Date.now() - item.at < KEEP_TRYING) {
      try { await send(item); } catch (err) {
        log.warn(`[email] ${err.message}`);
        if (!err.refused) return;
      }
    }
    await queue.done();
  }
}

export function createBrevo({ key, from, url = 'https://api.brevo.com/v3/smtp/email' }) {
  return async function send({ to, subject, html, text }) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST', headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' }, signal: AbortSignal.timeout(20e3),
        // One version per person, so nobody sees anyone else's address.
        body: JSON.stringify({ sender: { name: 'Game price check', email: from }, subject, htmlContent: html, textContent: text, messageVersions: to.map((email) => ({ to: [{ email }] })) }),
      });
    } catch { throw new Error('Brevo could not be reached'); }
    if (res.ok) return;
    const { message } = await res.json().catch(() => ({}));
    // 400 means this email itself is wrong, so sending it again won't help. Everything else can pass or be put right.
    throw Object.assign(new Error(`Brevo answered ${res.status}: ${message ?? 'no reason given'}`), { refused: res.status === 400 });
  };
}

/** { url, send }, or null when emails aren't set up. */
export function mailFromEnv(env = process.env) {
  const key = env.BREVO_API_KEY?.trim(), from = env.MAIL_FROM?.trim();
  return key && from ? { url: siteUrl(env), send: createBrevo({ key, from }) } : null;
}
