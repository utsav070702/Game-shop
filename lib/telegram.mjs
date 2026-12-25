// Sends price alerts to Telegram, so they arrive while the website is closed.
// The bot belongs to the site's owner. Its token stays in data/telegram.json on this PC and is never sent to the page.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const LINK_FOR = 10 * 60e3;

export function createTelegram({ db, file, call = request, now = Date.now, onLinked = () => {}, log = console }) {
  db.run('CREATE TABLE IF NOT EXISTS telegram (client TEXT PRIMARY KEY, chat TEXT NOT NULL)');
  let config = null, polling = false, offset = 0;
  const waiting = new Map(); // code -> { client, until }
  try { config = JSON.parse(readFileSync(file, 'utf8')); } catch { /* not set up */ }

  const chatOf = (client) => db.get('SELECT chat FROM telegram WHERE client = ?', client)?.chat;

  /** Check the token with Telegram, then keep it. */
  async function setup(token) {
    if (!/^\d{5,}:[\w-]{30,}$/.test(token)) throw new Error('That doesn’t look like a bot token. Copy the whole line that BotFather sent');
    const me = await call(token, 'getMe');
    config = { token, bot: me.username };
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(config));
  }

  /** A link that opens the bot. Pressing Start there connects this visitor's alerts. */
  function link(client) {
    const code = randomBytes(12).toString('hex');
    waiting.set(code, { client, until: now() + LINK_FOR });
    poll();
    return `https://t.me/${config.bot}?start=${code}`;
  }

  async function poll() {
    if (polling) return;
    polling = true;
    try {
      while (waiting.size) {
        for (const [code, w] of waiting) if (w.until < now()) waiting.delete(code);
        if (!waiting.size) break;
        for (const u of await call(config.token, 'getUpdates', { offset, timeout: 10, allowed_updates: ['message'] })) {
          offset = u.update_id + 1;
          const w = waiting.get(u.message?.text?.match(/^\/start (\w+)$/)?.[1]);
          if (!w || u.message.chat.type !== 'private') continue;
          waiting.delete(u.message.text.slice(7));
          db.run('INSERT INTO telegram VALUES (?, ?) ON CONFLICT (client) DO UPDATE SET chat = excluded.chat', w.client, String(u.message.chat.id));
          onLinked(w.client);
          await send(w.client, 'Connected. Your price alerts will arrive here.');
        }
      }
    } catch (err) { log.warn('[telegram]', err.message); waiting.clear(); } finally { polling = false; }
  }

  async function send(client, text) {
    const chat = chatOf(client);
    if (!config || !chat) return false;
    await call(config.token, 'sendMessage', { chat_id: chat, text, disable_web_page_preview: true });
    return true;
  }

  return {
    setup, link, send,
    /** Someone signed in: their alerts now belong to their account. */
    move: (from, to) => { db.run('UPDATE OR IGNORE telegram SET client = ? WHERE client = ?', to, from); },
    unlink: (client) => db.run('DELETE FROM telegram WHERE client = ?', client),
    state: (client) => ({ bot: config?.bot ?? null, linked: !!(config && chatOf(client)) }),
  };
}

async function request(token, method, body = {}) {
  let r;
  try {
    r = await (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20e3) })).json();
  } catch { throw new Error('Telegram could not be reached'); } // the original error could contain the token
  if (!r.ok) throw new Error(r.error_code === 401 || r.error_code === 404 ? 'Telegram doesn’t accept this token' : `Telegram answered: ${r.description}`);
  return r.result;
}
