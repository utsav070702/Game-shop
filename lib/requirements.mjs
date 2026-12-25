// The PC requirements that Steam publishes with each game. requirements.json holds them for the games that were
// known when it was made; newer games are looked up one by one, because Steam gives them out for one game at a time.
import { readFileSync } from 'node:fs';
import { getJson } from './http.mjs';
import { needsOf } from '../public/pc.js';

const plain = (html) => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&(?:nbsp|reg|trade|copy);|[®™©]/g, ' ').replace(/&amp;/g, '&').replace(/&(?:quot|#39);/g, "'").replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
/** Gigabytes in "8 GB RAM", "512 MB". */
const size = (text) => { const m = text?.match(/(\d+(?:[.,]\d+)?) ?(TB|GB|G\b|MB|M\b|Go|Mo)/i); if (!m) return undefined; const n = Number(m[1].replace(',', '.')); return Math.round((/^T/i.test(m[2]) ? n * 1024 : /^M/i.test(m[2]) ? n / 1024 : n) * 100) / 100 || undefined; };

export function parseSide(html) {
  const part = (re) => { const m = String(html ?? '').match(new RegExp(`(?:<strong>|<b>|^|<br\\s*/?>|<li>|\\n)\\s*(?:${re})\\s*:?\\s*(?:</strong>|</b>)?\\s*:?\\s*([\\s\\S]*?)(?=<br|</li>|<strong>|<b>|\\n|$)`, 'i')); return plain(m?.[1]).slice(0, 150) || undefined; };
  const ram = part('Memory|RAM|System RAM|System Memory');
  const out = { gpu: part('Graphics|Graphics Card|Video Card|Video|GPU'), cpu: part('Processor|CPU'), ram: size(ram), disk: size(part('Storage|Hard Drive|Hard Disk Space|Hard Disk|Disk Space|HDD')) };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return Object.keys(out).length ? out : undefined;
}
/** { min, rec } of a game in Steam's details, or null when it gives none. */
export function parseRequirements(data) {
  const r = data?.pc_requirements, min = parseSide(r?.minimum), rec = parseSide(r?.recommended);
  return min || rec ? { ...(min && { min }), ...(rec && { rec }) } : null;
}

const file = () => { try { return JSON.parse(readFileSync(new URL('./requirements.json', import.meta.url), 'utf8')); } catch { return {}; } };

/** db keeps what is looked up later. */
export function createRequirements({ db, known = file(), fetch: ask = (id) => getJson(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic&cc=in&l=english`) }) {
  const extra = db.getMeta('requirements') ?? {}, scored = new Map(), asking = new Map();
  const idOf = (g) => String(g?.appid ?? g?.offers?.steam?.refs?.[0] ?? '');
  const has = (id) => Object.hasOwn(known, id) || Object.hasOwn(extra, id);
  /** The texts, null when the game has none, undefined when not looked up yet. */
  const row = (g) => { const id = idOf(g); return !id ? null : Object.hasOwn(extra, id) ? extra[id] : known[id]; };
  /** The scores. They are asked for all games at once, so each is worked out only once. */
  function needs(g) {
    const id = idOf(g);
    if (!has(id)) return null;
    if (!scored.has(id)) scored.set(id, needsOf(row(g)));
    return scored.get(id);
  }
  function load(g) {
    const id = idOf(g);
    if (!/^\d+$/.test(id) || has(id)) return null;
    if (!asking.has(id)) asking.set(id, ask(id).then((r) => {
      if (!r?.[id]) return; // Steam is busy: ask again another time
      extra[id] = parseRequirements(r[id].data);
      db.setMeta('requirements', extra);
    }).catch((err) => console.warn('[requirements]', g.name, err.message)).finally(() => asking.delete(id)));
    return asking.get(id);
  }
  /** Looks up new games, a few seconds apart, the best known first. */
  async function fill(list, until = Infinity, { most = 100, pause = 2500 } = {}) {
    for (const g of list.filter((x) => { const id = idOf(x); return id && !has(id); }).slice(0, most)) {
      if (Date.now() > until) return;
      await load(g);
      await new Promise((r) => setTimeout(r, pause));
    }
  }
  return { row, needs, load, fill };
}
