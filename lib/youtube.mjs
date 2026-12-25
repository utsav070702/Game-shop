// Finds a trailer on YouTube for games whose stores have none, with YouTube's own search service (YouTube Data API v3).
// It needs a free key and allows about 100 searches a day, so every answer is remembered.
import { getJson } from './http.mjs';
import { simple } from './styles.mjs';

const DAY = 864e5, KEEP = 29 * DAY; // YouTube asks not to keep its answers for more than 30 days
const EDITION = /\b(?:(?:digital |super )?(?:deluxe|gold|ultimate|complete|definitive|standard|premium|special|anniversary|enhanced|legendary) (?:edition|bundle|pack)|game of the year(?: edition)?|goty(?: edition)?|nintendo switch 2 edition|cloud version|bundle|for nintendo switch|ps4 ps5|ps4|ps5|xbox (?:one|series x s))\b/g;
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'for', 'on']);
const plain = (html) => html.replace(/[™®©]/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** The video that is this game's trailer, or null. A wrong video is worse than none, so the title has to name the game. */
export function pick(items, name) {
  const game = simple(name).replace(EDITION, ' ').replace(/\s+/g, ' ').trim() || simple(name), words = game.split(' ').filter((w) => !SMALL.has(w));
  const ranked = (items ?? []).map((x, i) => {
    const id = x?.id?.videoId, title = simple(plain(x?.snippet?.title ?? '')), has = new Set(title.split(' '));
    if (!/^[\w-]{11}$/.test(id ?? '') || !words.length) return null;
    const found = words.filter((w) => has.has(w)).length;
    if (found < (words.length > 6 ? Math.ceil(words.length * 0.7) : words.length)) return null;
    // "Bottle Rocket Rush" is not "Rocket Rush": a short name has to stand at the start of the title, or after a mark such as | or -.
    const parts = [...plain(x.snippet.title).matchAll(/^|[|–—•:()[\]"“”!]| - /g)].map((m) => simple(plain(x.snippet.title).slice(m.index + m[0].length)).replace(/^(?:the|official|new|announcing|introducing) /, ''));
    if (words.length <= 3 && !parts.some((p) => `${p} `.startsWith(`${game.replace(/^the /, '')} `))) return null;
    // "Overcooked 2" is not the trailer of "Overcooked".
    const next = title.includes(`${game} `) ? title.split(`${game} `)[1].split(' ')[0] : '';
    if (/^(?:\d+|ii|iii|iv|v|vi|vii|viii|ix)$/.test(next)) return null;
    let score = -i / 10;
    if (/\btrailer\b/.test(title)) score += 3; else if (/\b(?:gameplay|teaser|announcement)\b/.test(title)) score += 1; else return null;
    if (/\bofficial\b/.test(title)) score += 1.5;
    if (/\b(?:launch|reveal|announcement|release)\b/.test(title)) score += 1;
    if (/\b(?:reaction|reacts?|review|walkthrough|playthrough|lets play|fan ?made|concept|parody|song|soundtrack|ost|mods?|modded|dlc|cheats?|hack|movie|film|series trailer|breakdown|explained|part \d+)\b/.test(title.replace(game, ''))) score -= 5;
    return score > 0 ? { id, score } : null;
  }).filter(Boolean).sort((a, b) => b.score - a.score);
  return ranked[0]?.id ?? null;
}

/** keep remembers answers: { get(id), set(id, value, ms) }, for this many milliseconds. */
export function createYoutube({ key, keep, search = (q) => getJson(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&safeSearch=strict&maxResults=8&regionCode=IN&relevanceLanguage=en&q=${encodeURIComponent(q)}`, { headers: { 'x-goog-api-key': key } }) }) {
  let closed = 0;
  return {
    /** { youtube }, null when there is no fitting video, or undefined when it can't be asked now. */
    async find(g) {
      const had = await keep.get(g.id);
      if (had !== undefined) return had ? { youtube: had } : null;
      if (Date.now() < closed) return undefined;
      try {
        const id = pick((await search(`${g.name} game official trailer`)).items, g.name);
        await keep.set(g.id, id, KEEP);
        return id ? { youtube: id } : null;
      } catch (err) {
        // The daily searches are used up, or the key isn't accepted: don't ask again for every visitor.
        if (err.status === 403 || err.status === 429 || err.status === 400) closed = Date.now() + 3600e3;
        console.warn(`[youtube] ${g.name}: ${err.message}${closed > Date.now() ? '. The free searches of today are used up, or YOUTUBE_API_KEY is not accepted' : ''}`);
        return undefined;
      }
    },
  };
}

export const dbKeep = (db) => ({
  get(id) { const x = db.getMeta('youtube')?.[id]; return x && x.until > Date.now() ? x.v : undefined; },
  set(id, v, ms) { const all = Object.fromEntries(Object.entries(db.getMeta('youtube') ?? {}).filter(([, x]) => x.until > Date.now())); db.setMeta('youtube', { ...all, [id]: { v, until: Date.now() + ms } }); },
});
export const redisKeep = (redis) => ({
  async get(id) { const v = await redis.one('GET', `youtube:${id}`); return v == null ? undefined : JSON.parse(v); },
  set: (id, v, ms) => redis.one('SET', `youtube:${id}`, JSON.stringify(v), 'EX', Math.round(ms / 1000)),
});
export const youtubeFromEnv = (keep, env = process.env) => { const key = env.YOUTUBE_API_KEY?.trim(); return key ? createYoutube({ key, keep }) : null; };
