// The trailer on a game's page. Every store shows its own official one: the first store that has one is used.
import { getJson, getText } from './http.mjs';
import { psConcept } from './stores.mjs';

const enc = encodeURIComponent;
/** Only addresses of the stores' own video servers reach the page. */
const HOSTS = /^https:\/\/(?:[\w-]+\.)*(?:steamstatic\.com|microsoft\.com|s-microsoft\.com|xboxservices\.com|playstation\.(?:net|com))\//;
const safe = (u) => { const url = u?.replace(/^\/\//, 'https://').replace(/^http:/, 'https:'); return url && HOSTS.test(url) ? url : undefined; };

/** Which of a game's videos is the trailer? Lower is better. Equal ones stay in the store's order. */
const rank = (name = '') => (/accolade|soundtrack|\bost\b|dev(?:eloper)?s? (?:diary|blog|talk|update)|interview|making of|behind the scenes|\bdlc\b|expansion|season|patch|hotfix|unrated/i.test(name) ? 3
  : /launch trailer|official trailer|release trailer|reveal trailer|announce(?:ment)? trailer|cinematic trailer|story trailer/i.test(name) ? 0
  : /trailer/i.test(name) ? 1 : 2);
const sorted = (list) => list.map((x, i) => [rank(x.title), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);

export const steamTrailer = (data) => sorted((data?.movies ?? []).flatMap((m) => {
  const hls = safe(m.hls_h264), mp4 = safe(m.mp4?.max ?? m.mp4?.['480']);
  return hls || mp4 ? [{ title: m.name, hls, mp4, image: safe(m.thumbnail) }] : [];
}))[0] ?? null;

export const xboxTrailers = (product) => sorted((product?.LocalizedProperties?.[0]?.CMSVideos ?? []).filter((v) => /trailer/i.test(v.VideoPurpose ?? '')).flatMap((v) => {
  const hls = safe(v.HLS);
  return hls ? [{ title: v.Caption, hls, image: safe(v.PreviewImage?.Uri) }] : [];
}));

/** The page also describes other games, so only the part about this game is read. */
export function psTrailer(html, concept = psConcept(html)) {
  const from = concept ? html.indexOf(`"Concept:${concept}":{`) : -1;
  if (from < 0) return null;
  const rest = html.slice(from + 12), end = rest.search(/"(?:Concept|Product|Sku):[^"]+":\{/);
  const mp4 = safe((end < 0 ? rest : rest.slice(0, end)).match(/"type":"VIDEO","url":"([^"\\]+\.mp4)"/)?.[1]);
  return mp4 ? { mp4 } : null;
}

export function nintendoTrailer(html) {
  const youtube = html.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})(?![\w-])/)?.[1] ?? html.match(/\bvideo_id\b['"]?\s*[:=]\s*['"]([\w-]{11})['"]/)?.[1];
  return youtube ? { youtube } : null;
}

const FIND = {
  async steam(g) {
    const id = g.appid ?? g.offers.steam?.refs[0];
    return id ? steamTrailer((await getJson(`https://store.steampowered.com/api/appdetails?appids=${enc(id)}&filters=movies&cc=in&l=english`))?.[id]?.data) : null;
  },
  async xbox(g) {
    const id = g.offers.xbox?.refs[0];
    if (!id) return null;
    const list = xboxTrailers((await getJson(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${enc(id)}&market=IN&languages=en-in`)).Products?.[0]);
    // Xbox still lists videos that were taken down, so each is tried before it is offered.
    for (const t of list.slice(0, 3)) if (/^#EXTM3U/.test(await getText(t.hls).catch(() => ''))) return t;
    return null;
  },
  async playstation(g) {
    const refs = g.offers.playstation?.refs ?? [], id = refs.find((r) => !r.startsWith('c:')), concept = refs.find((r) => r.startsWith('c:'))?.slice(2);
    return id || concept ? psTrailer(await getText(`https://store.playstation.com/en-in/${id ? `product/${enc(id)}` : `concept/${enc(concept)}`}`)) : null;
  },
  async nintendo(g) {
    const url = g.offers.nintendo?.url;
    return url?.startsWith('https://www.nintendo.com/') ? nintendoTrailer(await getText(url)) : null;
  },
};

/** { store, title, image, and hls, mp4 or youtube }, or { none }. failed means that a store couldn't be asked, so it is worth trying again. */
export async function findTrailer(g, find = FIND, youtube = null) {
  let failed = false;
  const ask = (store) => find[store](g).then((t) => t && { store, ...t }).catch((err) => { failed = true; console.warn(`[${store}] trailer of ${g.name}: ${err.message}`); });
  // Steam knows most games. The others are asked together, so that one slow store doesn't add to the next.
  const t = await ask('steam') ?? (await Promise.all(['xbox', 'playstation', 'nintendo'].map(ask))).find(Boolean);
  if (t) return t;
  // Searches on YouTube are scarce, so they are only for games whose stores all answered.
  if (youtube && !failed) {
    const y = await youtube.find(g);
    if (y) return { store: 'youtube', ...y };
    if (y === undefined) failed = true;
  }
  return { none: true, failed };
}
