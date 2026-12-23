// One function per store. Each returns null when the game isn't sold there, or
// { title, price, original, url, ends?, approx?, local?, info? } with prices in INR.
// They throw on network errors, so callers can tell "not sold" from "couldn't check".
import { getJson, getText } from './http.mjs';
import { cleanTitle, matcher, norm } from './match.mjs';

const enc = encodeURIComponent;
const byPrice = (a, b) => a.price - b.price;
export const plainText = (html) => String(html ?? '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[e])
  .replace(/\s+/g, ' ').trim();
/** Ignore missing dates and the far-future "never ends" placeholders. */
const endDate = (v) => {
  const d = v ? new Date(/^\d+$/.test(v) ? Number(v) : v) : null;
  return d && !isNaN(d) && d.getFullYear() < 2100 ? d.toISOString() : undefined;
};

/* ---------- Steam ---------- */
const steamSearch = async (q) =>
  (await getJson(`https://store.steampowered.com/api/storesearch/?term=${enc(q)}&cc=in&l=english`)).items ?? [];

export async function steam(game) {
  let id = game.appid;
  if (!id) {
    const same = matcher(game.names);
    id = (await steamSearch(game.names[0])).find((x) => same(x.name))?.id;
    if (!id) return null;
  }
  const res = await getJson(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=in&l=english`);
  return parseSteam(res?.[id]?.data, id);
}

export function parseSteam(d, id) {
  if (!d || d.type !== 'game') return null;
  const p = d.price_overview;
  const info = {
    description: plainText(d.short_description),
    image: d.header_image,
    genres: (d.genres ?? []).map((g) => g.description),
    released: d.release_date?.date,
    developer: d.developers?.[0],
    metacritic: d.metacritic?.score,
    screenshots: (d.screenshots ?? []).slice(0, 4).map((s) => s.path_thumbnail),
  };
  // No price yet (unreleased or delisted): keep the details, but there is no offer.
  if (!d.is_free && p?.currency !== 'INR') return { price: null, info };
  return {
    title: cleanTitle(d.name),
    refs: [String(id)],
    price: d.is_free ? 0 : p.final / 100,
    original: d.is_free ? 0 : p.initial / 100,
    url: `https://store.steampowered.com/app/${id}/`,
    info,
  };
}

/* ---------- Epic Games ---------- */
const EPIC_QUERY = `query($k:String){Catalog{searchStore(keywords:$k,country:"IN",count:15,category:"games/edition/base"){elements{
  title id namespace productSlug urlSlug releaseDate catalogNs{mappings(pageType:"productHome"){pageSlug}}
  price(country:"IN"){totalPrice{originalPrice discountPrice currencyCode} lineOffers{appliedRules{endDate}}}}}}}`;

export async function epic(game) {
  const res = await getJson('https://store.epicgames.com/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: EPIC_QUERY, variables: { k: game.names[0] } }),
  });
  const list = res?.data?.Catalog?.searchStore?.elements;
  if (!list) throw new Error('Unexpected Epic response');
  return parseEpic(list, game.names);
}

const epicSlug = (e) => (e.catalogNs?.mappings?.[0]?.pageSlug || e.productSlug || e.urlSlug || '').replace(/\/home$/, '');

export function parseEpic(list, names, now = Date.now()) {
  const same = matcher(names);
  return list
    .filter((e) => same(e.title) && e.price?.totalPrice?.currencyCode === 'INR' && epicSlug(e))
    // Epic reports 0 for games that aren't on sale yet, which must not read as "free".
    .filter((e) => e.price.totalPrice.originalPrice > 0 || new Date(e.releaseDate) <= now)
    .map((e) => ({
      title: cleanTitle(e.title),
      ...(e.id && { refs: [`${e.namespace}:${e.id}`] }),
      price: e.price.totalPrice.discountPrice / 100,
      original: e.price.totalPrice.originalPrice / 100,
      url: `https://store.epicgames.com/en-US/p/${enc(epicSlug(e))}`,
      ends: endDate(e.price.lineOffers?.[0]?.appliedRules?.[0]?.endDate),
    }))
    .sort(byPrice)[0] ?? null;
}

export async function epicFreeGames() {
  const res = await getJson('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IN&allowCountries=IN');
  return parseEpicFree(res.data.Catalog.searchStore.elements);
}

export function parseEpicFree(list, now = Date.now()) {
  return list.flatMap((e) => {
    const live = (e.promotions?.promotionalOffers ?? []).flatMap((o) => o.promotionalOffers)
      .find((o) => o.discountSetting?.discountPercentage === 0 && new Date(o.startDate) <= now && new Date(o.endDate) > now);
    if (!live || e.price?.totalPrice?.discountPrice !== 0 || !epicSlug(e)) return [];
    const image = e.keyImages?.find((i) => /Wide/.test(i.type))?.url ?? e.keyImages?.[0]?.url;
    return [{
      title: cleanTitle(e.title), image,
      original: e.price.totalPrice.originalPrice / 100,
      ends: endDate(live.endDate),
      url: `https://store.epicgames.com/en-US/p/${enc(epicSlug(e))}`,
    }];
  });
}

/* ---------- PlayStation ---------- */
const psSearch = async (q) =>
  (await getJson(`https://store.playstation.com/store/api/chihiro/00_09_000/tumbler/IN/en/999/${enc(q)}?suggested_size=10&mode=game`)).links ?? [];

/** The number PlayStation gives a game across all its editions. Pages write it in one of two ways. */
export const psConcept = (html) => html.match(/"name":"conceptId","value":"(\d+)"|"__ref":"Concept:(\d+)"/)?.slice(1).find(Boolean);
const psUrl = (id) => `https://store.playstation.com/en-in/product/${enc(id)}`;

export async function playstation(game) {
  const same = matcher(game.names);
  // 1. The game's own page on playstation.com: covers newer games and has sale prices.
  for (const name of game.names) {
    let html;
    try {
      html = await getText(`https://www.playstation.com/en-in/games/${enc(norm(name).replace(/ /g, '-'))}/`);
    } catch (err) {
      if (err.status === 404) continue;
      throw err;
    }
    const offer = parsePsGamePage(html, same);
    // The concept id lets the price monitor ask for just this game later.
    const concept = psConcept(html);
    if (offer) return { ...offer, refs: [...offer.refs, ...(concept ? [`c:${concept}`] : [])] };
  }
  // 2. Store search, for older and smaller games without such a page. It only knows
  //    list prices, so the current price is read from each product's own page.
  const hits = new Map();
  for (const l of await psSearch(game.names[0])) {
    if (l.top_category === 'downloadable_game' && same(l.name)) hits.set(l.id, l);
  }
  const offers = await Promise.all([...hits.values()].slice(0, 3).map(async (l) => {
    const sale = parsePsPage(await getText(psUrl(l.id)), l.id);
    return sale && { title: cleanTitle(l.name), refs: [l.id], url: psUrl(l.id), ...sale, info: { released: l.release_date } };
  }));
  return offers.filter(Boolean).sort(byPrice)[0] ?? null;
}

export function parsePsGamePage(html, same) {
  const ids = new Map();
  for (const [, id, name] of html.matchAll(/"Product:([\w-]+)":\{[^{}]*?"name":"((?:[^"\\]|\\.)*)"/g)) {
    const title = JSON.parse(`"${name}"`);
    if (same(title)) ids.set(id, title);
  }
  return [...ids].flatMap(([id, title]) => {
    const sale = parsePsPage(html, id);
    return sale ? [{ title: cleanTitle(title), refs: [id], url: psUrl(id), ...sale }] : [];
  }).sort(byPrice)[0] ?? null;
}

/** Cheapest price on the page for this product that doesn't need a PS Plus subscription. */
export function parsePsPage(html, productId) {
  const out = [];
  const re = /"value":"([^"]+)"\}(?:(?!"value":"[^"]*-E\d+").){0,3000}?"price":(\{"__typename":"Price".*?"membershipType":)/gs;
  for (const [, sku, p] of html.matchAll(re)) {
    if (!sku.startsWith(`${productId}-`)) continue;
    const field = (name) => p.match(new RegExp(`"${name}":("[^"]*"|\\[[^\\]]*\\]|[^,}]+)`))?.[1]?.replace(/^"|"$/g, '');
    const price = Number(field('discountedValue'));
    const original = Number(field('basePriceValue'));
    if (field('currencyCode') !== 'INR' || !Number.isFinite(price) || !Number.isFinite(original)) continue;
    if (field('isTiedToSubscription') === 'true' || !/^\["NONE"\]$/.test(field('serviceBranding') ?? '')) continue;
    if (price === 0 && field('isFree') !== 'true') continue;
    out.push({ price, original, ends: price < original ? endDate(field('endTime')) : undefined });
  }
  // Free trials share the full game's product id. If the game has a real price, use that.
  const paid = out.filter((o) => o.original > 0);
  return (paid.length ? paid : out).sort(byPrice)[0] ?? null;
}

/* ---------- Xbox ---------- */
export async function xbox(game) {
  const same = matcher(game.names);
  const html = await getText(`https://www.xbox.com/en-IN/search/results/games?q=${enc(game.names[0])}`);
  const at = html.indexOf('"productSummaries":{');
  if (at < 0) throw new Error('Unexpected Xbox response');
  const ids = [...new Set([...html.slice(at).matchAll(/"([A-Z0-9]{12})":\{"availableOn"/g)].map((m) => m[1]))].slice(0, 20);
  if (!ids.length) return null;
  const cat = await getJson(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(',')}&market=IN&languages=en-in`);
  return (cat.Products ?? []).filter((p) => same(p.LocalizedProperties?.[0]?.ProductTitle))
    .map((p) => parseXbox(p)).filter(Boolean).sort(byPrice)[0] ?? null;
}

const XBOX_GENRES = {
  'Action & adventure': ['Action', 'Adventure'], 'Role playing': ['RPG'], 'Racing & flying': ['Racing'],
  Shooter: ['Action'], Sports: ['Sports'], Strategy: ['Strategy'], Simulation: ['Simulation'],
  Platformer: ['Action'], 'Family & kids': ['Casual'], Fighting: ['Action'], 'Puzzle & trivia': ['Casual'],
};

export function parseXbox(product, now = Date.now()) {
  const offers = (product.DisplaySkuAvailabilities ?? [])
    .filter((s) => s.Sku?.SkuType === 'full')
    .flatMap((s) => s.Availabilities)
    // Remediation = the price needs a membership such as Game Pass or EA Play.
    .filter((a) => a.Actions?.includes('Purchase') && !a.RemediationRequired
      && !(new Date(a.Conditions?.EndDate) <= now) && !(new Date(a.Conditions?.StartDate) > now))
    .map((a) => ({ ...a.OrderManagementData?.Price, end: a.Conditions?.EndDate }))
    .filter((p) => p.CurrencyCode === 'INR')
    .sort((a, b) => a.ListPrice - b.ListPrice);
  if (!offers.length) return null;
  const { ListPrice, MSRP, end } = offers[0];
  const text0 = product.LocalizedProperties?.[0] ?? {};
  const img = ['SuperHeroArt', 'TitledHeroArt', 'BoxArt'].map((k) => text0.Images?.find((i) => i.ImagePurpose === k)).find(Boolean);
  const rating = product.MarketProperties?.[0]?.UsageData?.find((u) => u.AggregateTimeSpan === 'AllTime');
  return {
    title: cleanTitle(text0.ProductTitle),
    refs: [product.ProductId],
    price: ListPrice,
    original: Math.max(MSRP, ListPrice),
    ends: ListPrice < MSRP ? endDate(end) : undefined,
    url: `https://www.xbox.com/en-IN/games/store/game/${enc(product.ProductId)}`,
    info: {
      description: plainText(text0.ShortDescription || text0.ProductDescription),
      image: img ? img.Uri.replace(/^\/\//, 'https://') + '?w=800' : undefined,
      genres: XBOX_GENRES[product.Properties?.Category] ?? [],
      released: product.MarketProperties?.[0]?.OriginalReleaseDate,
      developer: text0.DeveloperName || text0.PublisherName,
      stars: rating?.RatingCount > 0 ? { score: rating.AverageRating, count: rating.RatingCount } : undefined,
    },
  };
}

/* ---------- Nintendo ----------
 * Nintendo has no eShop for India, so this reads the UK eShop and converts to INR.
 * The result is marked approx and carries the real local price for display. */
export const nintendoSearch = async (q) =>
  (await getJson(`https://searching.nintendo-europe.com/en/select?q=${enc(q.replace(/[^\p{L}\p{N}\s]/gu, ' '))}&fq=type:GAME&rows=20&wt=json`)).response?.docs ?? [];

let fx = { at: 0, rate: 0 };
export async function gbpToInr() {
  if (Date.now() - fx.at > 12 * 3600e3) {
    const res = await getJson('https://open.er-api.com/v6/latest/GBP');
    if (!(res.rates?.INR > 0)) throw new Error('No exchange rate');
    fx = { at: Date.now(), rate: res.rates.INR };
  }
  return fx.rate;
}

export async function nintendo(game) {
  const same = matcher(game.names);
  const docs = (await nintendoSearch(game.names[0])).filter((d) => same(d.title));
  const byId = new Map(docs.flatMap((d) => (d.nsuid_txt ?? []).filter((n) => n.startsWith('7001')).map((n) => [n, d])));
  if (!byId.size) return null;
  const [res, rate] = await Promise.all([
    getJson(`https://api.ec.nintendo.com/v1/price?country=GB&lang=en&ids=${[...byId.keys()].slice(0, 20).join(',')}`),
    gbpToInr(),
  ]);
  return parseNintendo(res.prices ?? [], byId, rate);
}

export function parseNintendo(prices, byId, rate) {
  return prices.filter((p) => p.regular_price?.currency === 'GBP').map((p) => {
    const d = byId.get(String(p.title_id));
    const regular = Number(p.regular_price.raw_value);
    const now = p.discount_price ? Number(p.discount_price.raw_value) : regular;
    return {
      title: cleanTitle(d.title),
      price: Math.round(now * rate),
      original: Math.round(regular * rate),
      approx: true,
      refs: [String(p.title_id)],
      native: { price: now, original: regular, currency: 'GBP' },
      local: `£${now.toFixed(2)}`,
      ends: endDate(p.discount_price?.end_datetime),
      url: `https://www.nintendo.com${d.url}`,
      info: {
        description: plainText(d.product_catalog_description_s || d.excerpt),
        image: d.image_url_h2x1_s || d.image_url_sq_s || d.image_url,
        genres: (d.pretty_game_categories_txt ?? []).map((g) => g.replace(/^Role-Playing$/i, 'RPG')),
        released: d.dates_released_dts?.[0],
        developer: d.developer || d.publisher,
      },
    };
  }).sort(byPrice)[0] ?? null;
}

export const STORES = { steam, epic, playstation, xbox, nintendo };

/* ---------- Finding games that aren't in the catalogue ---------- */
// Store searches also return extras and adult titles, which aren't worth comparing.
const NOT_A_GAME = /\b(soundtrack|ost|art ?book|wallpapers?|song pack|music pack|skin pack|costume|season pass|expansion pass|upgrade pack|demo|dlc|hentai|waifus?|sex|sexy|nsfw)\b|18\+/i;
export const isGameTitle = (title) => !NOT_A_GAME.test(title);

export async function suggest(q) {
  const lists = await Promise.allSettled([
    steamSearch(q).then((l) => l.filter((x) => x.type === 'app').map((x) => ({ name: cleanTitle(x.name), appid: x.id }))),
    nintendoSearch(q).then((l) => l.map((d) => ({ name: cleanTitle(d.title) }))),
    psSearch(q).then((l) => l.filter((x) => x.top_category === 'downloadable_game' && x.game_contentType === 'Full Game').map((x) => ({ name: cleanTitle(x.name) }))),
  ]);
  if (lists.every((l) => l.status === 'rejected')) throw new Error('No store could be reached');
  const words = norm(q).split(' ');
  const seen = new Set();
  return lists.flatMap((l) => l.value ?? []).filter((x) => {
    const key = norm(x.name);
    if (!key || seen.has(key) || !isGameTitle(x.name) || !words.every((w) => key.includes(w))) return false;
    seen.add(key);
    return true;
  }).slice(0, 8);
}
