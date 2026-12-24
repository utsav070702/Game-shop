// Bulk access to each store, so thousands of games can be checked every 5 minutes with few requests.
//   discover() lists games:  { refs, name, rank?, include, ...details }
//   refresh(items, report)   checks prices. items = [{ id, refs, fingerprint }]
//     report(id, { price, original, ... })  the store's current price
//     report(id, null)                      the store answered, and has no price for it
//     report(id, undefined)                 the store confirmed that nothing changed
//     (no report)                           not checked this time
// Prices are in the store's own currency: INR, or GBP for Nintendo, which has no store for India.
import { getJson, getText } from './http.mjs';
import { cleanTitle } from './match.mjs';
import { isGameTitle, parseXbox, plainText, psConcept } from './stores.mjs';

const enc = encodeURIComponent;
const env = (name, fallback) => { const n = Number(process.env[name]); return n > 0 ? n : fallback; };
/** How much of each store to follow. Raising these uses more data on every check. */
export const LIMITS = {
  steam: env('STEAM_GAMES', 4000),
  xbox: env('XBOX_GAMES', 800),
  nintendo: env('NINTENDO_GAMES', 1200),
  ps5Pages: env('PS5_PAGES', 10), // 100 products a page
  ps4Pages: env('PS4_PAGES', 3),
  // Further down the lists, games aren't added, but games already here get that store's price.
  steamDeep: env('STEAM_DEEP', 14000),
  xboxDeep: env('XBOX_DEEP', 2400),
  psDeepPages: env('PS_DEEP_PAGES', 150), // for PS5 and for PS4; it stops at the end of the list
};

const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const range = (n) => Array.from({ length: n }, (_, i) => i);

/** Run every job even if some fail. Throws only if all fail or the store tells us to back off. */
async function runAll(jobs, width = 3) {
  const errors = [], queue = [...jobs];
  let stop = null;
  await Promise.all(range(width).map(async () => {
    for (let job; !stop && (job = queue.shift());) {
      try { await job(); } catch (err) {
        errors.push(err);
        if (err.status === 429 || err.status === 403) stop = err;
      }
    }
  }));
  if (stop) throw stop;
  if (errors.length && errors.length === jobs.length) throw errors[0];
  return { failed: errors.length, jobs: jobs.length, error: errors[0]?.message };
}

/* ---------- genres ---------- */
const GENRES = {
  action: 'Action', adventure: 'Adventure', rpg: 'RPG', 'role playing': 'RPG', 'role-playing': 'RPG', 'role playing games': 'RPG', 'action rpg': 'RPG', jrpg: 'RPG',
  strategy: 'Strategy', 'turn-based strategy': 'Strategy', rts: 'Strategy', simulation: 'Simulation', simulator: 'Simulation', sports: 'Sports', racing: 'Racing', 'racing & flying': 'Racing',
  indie: 'Indie', casual: 'Casual', puzzle: 'Puzzle', 'puzzle & trivia': 'Puzzle', platformer: 'Platformer', shooter: 'Shooter', fps: 'Shooter', 'first person': 'Shooter',
  fighting: 'Fighting', horror: 'Horror', 'survival horror': 'Horror', survival: 'Survival', 'open world survival craft': 'Survival', multiplayer: 'Multiplayer', 'co-op': 'Multiplayer',
  'massively multiplayer': 'Multiplayer', mmorpg: 'Multiplayer', party: 'Party', 'family & kids': 'Family', family: 'Family', music: 'Music', 'card & board': 'Card & board', 'card game': 'Card & board',
  rhythm: 'Music', 'action & adventure': ['Action', 'Adventure'], 'action-adventure': ['Action', 'Adventure'],
};
export const genresOf = (names) => [...new Set((names ?? []).flatMap((n) => GENRES[String(n).toLowerCase()] ?? []))].slice(0, 5);

const time = (v) => { const t = v == null ? NaN : new Date(v).getTime(); return t > 0 && t < Date.now() + 2 * 365 * 864e5 ? t : undefined; };
const isoEnd = (v) => { const t = v == null ? NaN : new Date(v).getTime(); return t > 0 && t < Date.UTC(2100, 0) ? new Date(t).toISOString() : undefined; };

/* ---------- Steam: the official Steam Web API ---------- */
const steamApi = (method, input) => getJson(`https://api.steampowered.com/${method}/v1/?input_json=${enc(JSON.stringify(input))}`);
const STEAM_CONTEXT = { language: 'english', country_code: 'IN' };

export function steamPrice(item) {
  if (item.success !== 1) return null;
  const url = `https://store.steampowered.com/app/${item.appid}/`;
  if (item.is_free) return { price: 0, original: 0, url };
  // Steam's best option can be a bundle with other games. The price of the game itself is wanted.
  const alone = (item.purchase_options ?? []).filter((o) => !o.bundleid && o.final_price_in_cents).sort((a, b) => a.final_price_in_cents - b.final_price_in_cents)[0];
  const p = item.best_purchase_option?.bundleid ? alone : item.best_purchase_option;
  if (!p?.final_price_in_cents || !p.formatted_final_price?.includes('₹')) return null;
  const price = Number(p.final_price_in_cents) / 100;
  return { price, original: Math.max(price, Number(p.original_price_in_cents ?? 0) / 100), url, ends: isoEnd((p.active_discounts?.[0]?.discount_end_date ?? NaN) * 1000) };
}

const steam = {
  async discover() {
    const ids = [];
    for (let start = 0; start < LIMITS.steam; start += 1000) {
      const r = await steamApi('IStoreQueryService/Query', { query: { start, count: Math.min(1000, LIMITS.steam - start), sort: 10, filters: { released_only: true, type_filters: { include_games: true } } }, context: STEAM_CONTEXT });
      ids.push(...(r.response?.ids ?? []).map((x) => x.appid));
    }
    // New releases aren't in the popular list yet, so ask for them separately.
    try {
      const r = await getJson('https://store.steampowered.com/search/results/?query&start=0&count=100&cc=in&l=english&infinite=1&category1=998&filter=popularnew&sort_by=Released_DESC');
      ids.push(...[...r.results_html.matchAll(/data-ds-appid="(\d+)"/g)].map((m) => Number(m[1])));
    } catch (err) { console.warn('[steam] new releases:', err.message); }
    const tags = new Map((await getJson('https://api.steampowered.com/IStoreService/GetTagList/v1/?language=english')).response.tags.map((t) => [t.tagid, t.name]));
    const out = [], order = new Map([...new Set(ids)].map((id, i) => [id, i]));
    await runAll(chunk([...order.keys()], 100).map((part) => async () => {
      const r = await steamApi('IStoreBrowseService/GetItems', { ids: part.map((appid) => ({ appid })), context: STEAM_CONTEXT, data_request: { include_basic_info: true, include_assets: true, include_release: true, include_reviews: true, include_tag_count: 12 } });
      for (const x of r.response?.store_items ?? []) {
        // 3 and 4 are Steam's own markers for adults-only sexual content.
        if (x.success !== 1 || x.type !== 0 || x.content_descriptorids?.some((c) => c === 3 || c === 4)) continue;
        const reviews = x.reviews?.summary_filtered;
        out.push({
          refs: [String(x.appid)], name: cleanTitle(x.name), rank: order.get(x.appid), include: true, appid: x.appid,
          description: plainText(x.basic_info?.short_description), developer: x.basic_info?.developers?.[0]?.name,
          image: x.assets?.header && `https://shared.akamai.steamstatic.com/store_item_assets/${x.assets.asset_url_format.replace('${FILENAME}', x.assets.header)}`,
          genres: genresOf((x.tags ?? []).map((t) => tags.get(t.tagid))), released: time((x.release?.original_release_date ?? x.release?.steam_release_date ?? NaN) * 1000),
          reviews: reviews?.review_count ? { percent: reviews.percent_positive, count: reviews.review_count } : undefined,
        });
      }
    }));
    // Less popular games: only the name is needed, to give games from other stores their Steam price.
    try {
      const deep = [];
      await runAll(range(Math.ceil((LIMITS.steamDeep - LIMITS.steam) / 1000)).map((n) => async () => {
        const r = await steamApi('IStoreQueryService/Query', { query: { start: LIMITS.steam + n * 1000, count: 1000, sort: 10, filters: { released_only: true, type_filters: { include_games: true } } }, context: STEAM_CONTEXT });
        deep.push(...(r.response?.ids ?? []).map((x) => x.appid).filter((id) => !order.has(id)));
      }));
      await runAll(chunk([...new Set(deep)], 200).map((part) => async () => {
        const r = await steamApi('IStoreBrowseService/GetItems', { ids: part.map((appid) => ({ appid })), context: STEAM_CONTEXT, data_request: {} });
        for (const x of r.response?.store_items ?? []) if (x.success === 1 && x.type === 0 && !x.content_descriptorids?.some((c) => c === 3 || c === 4)) out.push({ refs: [String(x.appid)], name: cleanTitle(x.name), include: false, appid: x.appid });
      }));
    } catch (err) { console.warn('[steam] less popular games:', err.message); }
    return out.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || 0);
  },
  async refresh(items, report) {
    const byId = new Map(items.map((i) => [i.refs[0], i.id])), bundled = [];
    const ask = (ids, data_request) => steamApi('IStoreBrowseService/GetItems', { ids: ids.map((x) => ({ appid: Number(x) })), context: STEAM_CONTEXT, data_request });
    const result = await runAll(chunk([...byId.keys()], 200).map((part) => async () => {
      const r = await ask(part, {});
      if (!r.response?.store_items) throw new Error('Unexpected Steam response');
      for (const x of r.response.store_items) {
        const id = String(x.appid ?? x.id);
        if (!byId.has(id)) continue;
        if (x.success === 1 && !x.is_free && x.best_purchase_option?.bundleid) bundled.push(id); else report(byId.get(id), steamPrice(x));
      }
    }), 2);
    // All ways to buy make a long answer, so they are only asked for where a bundle comes first.
    if (bundled.length) {
      await runAll(chunk(bundled, 100).map((part) => async () => {
        for (const x of (await ask(part, { include_all_purchase_options: true })).response?.store_items ?? []) if (byId.has(String(x.appid ?? x.id))) report(byId.get(String(x.appid ?? x.id)), steamPrice(x));
      }), 2);
    }
    return result;
  },
};

/* ---------- Epic Games ---------- */
export const epicApi = async (query, variables) => {
  const r = await getJson('https://store.epicgames.com/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) });
  if (!r?.data?.Catalog) throw new Error('Unexpected Epic response');
  return r.data.Catalog;
};
export const EPIC_PRICE = 'releaseDate price(country:"IN"){totalPrice{originalPrice discountPrice currencyCode} lineOffers{appliedRules{endDate}}}';
const EPIC_LIST = `query($s:Int){Catalog{searchStore(country:"IN",count:40,start:$s,sortBy:"releaseDate",sortDir:"DESC",category:"games/edition/base"){paging{total} elements{
  title id namespace description productSlug urlSlug releaseDate seller{name} keyImages{type url} tags{name groupName} catalogNs{mappings(pageType:"productHome"){pageSlug}}}}}}`;

export function epicPrice(e, now = Date.now()) {
  const p = e?.price?.totalPrice;
  // Games that aren't on sale yet get a dummy date (2099) and an automatic price, or a price of 0.
  if (p?.currencyCode !== 'INR' || new Date(e.releaseDate) > now + 3 * 365 * 864e5 || (p.originalPrice === 0 && !(new Date(e.releaseDate) <= now))) return null;
  return { price: p.discountPrice / 100, original: p.originalPrice / 100, ends: isoEnd(e.price.lineOffers?.[0]?.appliedRules?.[0]?.endDate) };
}

const epic = {
  async discover() {
    const out = [];
    const page = async (s) => {
      const r = (await epicApi(EPIC_LIST, { s })).searchStore;
      for (const e of r.elements) {
        const slug = (e.catalogNs?.mappings?.[0]?.pageSlug || e.productSlug || e.urlSlug || '').replace(/\/home$/, '');
        if (!slug || !/^\w+$/.test(e.namespace) || !/^\w+$/.test(e.id)) continue;
        out.push({
          refs: [`${e.namespace}:${e.id}`], name: cleanTitle(e.title), include: false, url: `https://store.epicgames.com/en-US/p/${enc(slug)}`,
          description: e.description === e.title ? undefined : plainText(e.description), developer: e.seller?.name, released: time(e.releaseDate),
          image: (e.keyImages?.find((i) => /Wide/.test(i.type)) ?? e.keyImages?.[0])?.url, genres: genresOf(e.tags?.filter((t) => t.groupName === 'genre').map((t) => t.name)),
        });
      }
      return r.paging.total;
    };
    const total = await page(0);
    await runAll(range(Math.ceil(total / 40)).slice(1).map((i) => () => page(i * 40)));
    return out;
  },
  refresh: (items, report) => runAll(chunk(items, 40).map((part) => async () => {
    const r = await epicApi(`query{Catalog{${part.map((x, i) => { const [ns, id] = x.refs[0].split(':'); return `a${i}:catalogOffer(namespace:"${ns}",id:"${id}",locale:"en-US"){${EPIC_PRICE}}`; }).join(' ')}}}`);
    part.forEach((x, i) => { if (`a${i}` in r) report(x.id, epicPrice(r[`a${i}`])); });
  })),
};

/* ---------- PlayStation ---------- */
export const psApi = (operation, variables, hash) => getJson(
  `https://web.np.playstation.com/api/graphql/v1/op?operationName=${operation}&variables=${enc(JSON.stringify(variables))}&extensions=${enc(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: hash } }))}`,
  { headers: { 'x-psn-store-locale-override': 'en-IN', 'content-type': 'application/json', origin: 'https://store.playstation.com' } },
);
const PS5 = '4cbf39e2-5749-4970-ba81-93a489e4570c', PS4 = '44d8bb20-653e-431e-8ad0-c0a365f68d2f';
const pagesIn = new Map(); // category -> how many pages it has
async function psPage(id, page) {
  const r = await psApi('categoryGridRetrieve', { id, pageArgs: { size: 100, offset: page * 100 }, sortBy: null, filterBy: [], facetOptions: [] }, '4ce7d410a4db2c8b635a48c1dcec375906ff63b19dadd87e073f8fd0c0481d35');
  if (!r.data?.categoryGridRetrieve?.products) throw new Error('Unexpected PlayStation response');
  const total = r.data.categoryGridRetrieve.pageInfo?.totalCount;
  if (total > 0) pagesIn.set(id, Math.ceil(total / 100));
  return r.data.categoryGridRetrieve.products;
}
/** The first pages hold the most popular games. They are read every time, the others in turns. */
const isFront = ([cat, page]) => page < (cat === PS5 ? 3 : 1);
const pageOf = new Map(); // game id -> the page it was last seen on
const psPages = () => [[PS5, LIMITS.ps5Pages], [PS4, LIMITS.ps4Pages]].flatMap(([cat, top]) => range(Math.min(Math.max(top, LIMITS.psDeepPages), pagesIn.get(cat) ?? Infinity)).map((p) => [cat, p]));
const pastEnd = ([cat, page]) => page >= (pagesIn.get(cat) ?? Infinity);
const lastSeen = new Map(); // product id -> its last price. The PS4 and PS5 versions of a game can be on pages read at different times.
const justRead = new Map(); // page -> prices that discover() saw, so the check right after it needn't ask again

/** Price from a listing. Text prices: "Rs 2,399", "Free", or words such as "Included" for subscribers. */
export function psPrice(p) {
  if (!p) return null;
  const amount = (s) => (s === 'Free' ? 0 : /^Rs\s?[\d,]+$/.test(s ?? '') ? Number(s.replace(/\D/g, '')) : NaN);
  const original = amount(p.basePrice);
  // A price that needs a subscription isn't the price everyone pays: use the normal one.
  const open = !p.isTiedToSubscription && (p.serviceBranding ?? ['NONE']).every((b) => b === 'NONE');
  const price = open ? amount(p.discountedPrice) : original;
  return Number.isFinite(price) && Number.isFinite(original) ? { price, original } : null;
}

/** Prices for one game, from the store's price call. Ignores trials and subscription prices. */
export function psConceptPrice(json, productIds) {
  const out = [];
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    const sku = o.price && o.action?.param?.find((p) => p.name === 'skuId');
    if (sku) {
      const id = sku.values?.[0] ?? sku.value ?? '', p = o.price;
      if (productIds.some((x) => id.startsWith(`${x}-`)) && p.currencyCode === 'INR' && !p.isTiedToSubscription && (p.serviceBranding ?? []).every((b) => b === 'NONE') && Number.isFinite(p.discountedValue) && (p.discountedValue > 0 || p.isFree)) {
        out.push({ price: p.discountedValue, original: p.basePriceValue, ends: p.discountedValue < p.basePriceValue && p.endTime ? isoEnd(Number(p.endTime)) : undefined });
      }
    }
    Object.values(o).forEach(walk);
  })(json);
  const paid = out.filter((o) => o.original > 0);
  return (paid.length ? paid : out).sort((a, b) => a.price - b.price)[0] ?? null;
}

/** Release date, genre and description, which PlayStation's lists leave out. */
export function parsePsDetails(html) {
  const str = (re) => { const m = html.match(re)?.[1]; try { return m && JSON.parse(`"${m}"`); } catch { return undefined; } };
  const list = html.match(/"localizedGenres":\[([^\]]*)\]/)?.[1] ?? '';
  return {
    released: str(/"releaseDate":"([^"]+)"/), developer: str(/"publisherName":"((?:[^"\\]|\\.)*)"/),
    genres: genresOf([...list.matchAll(/"value":"([^"]+)"/g)].map((m) => m[1])),
    description: plainText(str(/"type":"SHORT","value":"((?:[^"\\]|\\.)*)"/)) || undefined,
  };
}
export const psDetails = async (id) => parsePsDetails(await getText(`https://store.playstation.com/en-in/product/${enc(id)}`));

const psUrl = (id) => `https://store.playstation.com/en-in/product/${enc(id)}`;
const concepts = new Map(); // product id -> concept id, for games found without one
export async function conceptOf(refs) {
  const known = refs.find((r) => r.startsWith('c:'))?.slice(2);
  if (known) return known;
  if (!concepts.has(refs[0])) {
    const id = psConcept(await getText(`https://store.playstation.com/en-in/product/${enc(refs[0])}`));
    if (!id) throw new Error(`PlayStation has no concept for ${refs[0]}`);
    concepts.set(refs[0], id);
  }
  return concepts.get(refs[0]);
}

const playstation = {
  paged: true, // prices come by the page, so this store picks its own share of each check
  async discover() {
    const out = [];
    const job = await runAll(psPages().map(([cat, page]) => async () => {
      if (pastEnd([cat, page])) return;
      const products = await psPage(cat, page), include = page < (cat === PS5 ? LIMITS.ps5Pages : LIMITS.ps4Pages);
      justRead.set(`${cat},${page}`, { at: Date.now(), products: products.map((p) => ({ id: p.id, price: p.price })) });
      products.forEach((p, i) => {
        if (!include) { out.push({ refs: [p.id], name: cleanTitle(p.name), include }); return; }
        const media = (role) => p.media?.find((m) => m.type === 'IMAGE' && m.role === role)?.url;
        out.push({
          refs: [p.id], name: cleanTitle(p.name), rank: (cat === PS4 ? 1000 : 0) + page * 100 + i, include,
          image: media('GAMEHUB_COVER_ART') ?? media('FOUR_BY_THREE_BANNER') ?? media('MASTER'),
          screenshots: (p.media ?? []).filter((m) => m.type === 'IMAGE' && m.role === 'SCREENSHOT').slice(0, 4).map((m) => m.url),
        });
      });
    })).catch((err) => { if (!out.length) throw err; return { failed: 1, error: err.message }; });
    if (job.failed) console.warn(`[playstation] listed ${out.length} products, with errors: ${job.error}`);
    return out.sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6));
  },
  async refresh(items, report, { full = true, cycle = 0, turns = 6, singles = 60 } = {}) {
    const wanted = new Map(items.flatMap((i) => i.refs.filter((r) => !r.startsWith('c:')).map((r) => [r, i.id])));
    const found = new Map();
    const watchedPages = new Set(items.filter((i) => i.watched).map((i) => pageOf.get(i.id)));
    const pages = psPages().filter((p, n) => full || isFront(p) || n % turns === cycle % turns || watchedPages.has(p.join()));
    const read = new Set(), front = new Set(psPages().filter(isFront).map((p) => p.join()));
    let stopped = null;
    const result = await runAll(pages.map(([cat, page]) => async () => {
      if (pastEnd([cat, page])) return;
      const key = `${cat},${page}`, seen = justRead.get(key);
      justRead.delete(key);
      for (const p of seen && Date.now() - seen.at < 5 * 60e3 ? seen.products : await psPage(cat, page)) {
        const id = wanted.get(p.id), price = id && psPrice(p.price);
        if (!id) continue;
        lastSeen.set(p.id, { at: Date.now(), price: price && { ...price, url: psUrl(p.id) } });
        if (price || !found.has(id)) { found.set(id, price); pageOf.set(id, key); }
      }
      read.add(key);
    })).catch((err) => { stopped = err; });
    // The game's price is the lowest of its versions, whichever pages were read this time.
    for (const i of items) if (found.has(i.id)) found.set(i.id, i.refs.map((r) => lastSeen.get(r)).filter((s) => s?.price && Date.now() - s.at < 60 * 60e3).map((s) => s.price).sort((a, b) => a.price - b.price)[0] ?? null);
    // Prices that did arrive count, even if the store then asked us to stop.
    for (const [id, price] of found) if (price) report(id, price);
    if (stopped) throw stopped;
    // Games outside those pages are asked for one by one, longest-waiting first.
    for (const i of items) if (!found.has(i.id) && read.has(pageOf.get(i.id))) pageOf.delete(i.id); // it moved
    const old = Date.now() - 25 * 60e3;
    const rest = items.filter((i) => (found.has(i.id) ? !found.get(i.id) : !pageOf.has(i.id)) && (full || i.watched || !(i.checked > old))).sort((a, b) => (a.checked ?? 0) - (b.checked ?? 0)).slice(0, singles);
    // Listed as unavailable, and not about to be asked for: there is no price.
    for (const [id, price] of found) if (!price && !rest.some((i) => i.id === id)) report(id, null);
    if (rest.length) {
      await runAll(rest.map((i) => async () => {
        const ids = i.refs.filter((r) => !r.startsWith('c:'));
        const json = await psApi('metGetPricingDataByConceptId', { conceptId: await conceptOf(i.refs) }, 'abcb311ea830e679fe2b697a27f755764535d825b24510ab1239a4ca3092bd09');
        if (!json.data?.conceptRetrieve) throw new Error('Unexpected PlayStation response');
        const price = psConceptPrice(json, ids);
        report(i.id, price && { ...price, url: psUrl(ids[0]) });
      }));
    }
    result.slow = new Set(items.filter((i) => !i.watched && !front.has(pageOf.get(i.id))).map((i) => i.id));
    return result;
  },
};

/* ---------- Xbox ---------- */
const xboxCatalog = (ids, light) => getJson(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(',')}&market=IN&languages=en-in${light ? '&fieldsTemplate=browse' : ''}`);
const xboxUrl = (id) => `https://www.xbox.com/en-IN/games/store/game/${enc(id)}`;
/** All purchase prices of a product, as text. The light format doesn't say which need Game Pass, so it is only used to notice changes. */
export const xboxFingerprint = (p) => (p.DisplaySkuAvailabilities ?? []).flatMap((s) => s.Availabilities ?? []).filter((a) => a.Actions?.includes('Purchase')).map((a) => `${a.OrderManagementData?.Price?.ListPrice}/${a.OrderManagementData?.Price?.MSRP}`).join(' ');

const xbox = {
  async discover() {
    const out = [], KEY = 'BROWSE_CHANNELID=_FILTERS=';
    let next = null;
    for (let n = 0; n < Math.max(LIMITS.xbox, LIMITS.xboxDeep);) {
      let r;
      try {
        r = await getJson('https://emerald.xboxservices.com/xboxcomfd/browse?locale=en-IN', {
        timeout: 40e3, method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://www.xbox.com', 'x-ms-api-version': '1.1', 'ms-cv': 'AAAAAAAAAAAAAAAA.1' },
        body: JSON.stringify({ Filters: 'e30=', ReturnFilters: false, ChannelKeyToBeUsedInResponse: KEY, ...(next && { EncodedCT: next }) }),
        });
      } catch (err) {
        if (!out.length) throw err;
        console.warn(`[xbox] listing stopped after ${n} games: ${err.message}`);
        break;
      }
      const order = new Map((r.channels?.[KEY]?.products ?? []).map((p, i) => [p.productId, n + i]));
      if (!order.size) break;
      for (const p of r.productSummaries ?? []) {
        if (!order.has(p.productId) || p.productKind !== 'Game') continue;
        const art = p.images?.superHeroArt ?? p.images?.boxArt;
        out.push({
          refs: [p.productId], name: cleanTitle(p.title), rank: order.get(p.productId), include: order.get(p.productId) < LIMITS.xbox, description: plainText(p.shortDescription), developer: p.developerName || p.publisherName,
          image: art && `${art.url}?w=800`, genres: genresOf(p.categories), released: time(p.releaseDate), stars: p.ratingCount > 0 ? { score: p.averageRating, count: p.ratingCount } : undefined,
        });
      }
      n += order.size;
      next = r.channels[KEY].encodedCT;
      if (!next) break;
    }
    return out;
  },
  async refresh(items, report) {
    const byRef = new Map(items.flatMap((i) => i.refs.map((r) => [r, i])));
    const seen = new Map();
    const result = await runAll(chunk([...byRef.keys()], 20).map((ids) => async () => {
      const r = await xboxCatalog(ids, true);
      if (!r.Products) throw new Error('Unexpected Xbox response');
      const got = new Map(r.Products.map((p) => [p.ProductId, xboxFingerprint(p)]));
      for (const id of ids) seen.set(id, got.get(id) ?? 'gone');
    }));
    const changed = [];
    for (const i of items) {
      if (!i.refs.every((r) => seen.has(r))) continue;
      const fingerprint = i.refs.map((r) => seen.get(r)).join('|');
      if (fingerprint === i.fingerprint) report(i.id, undefined); else changed.push({ ...i, fingerprint });
    }
    if (changed.length) {
      await runAll(chunk(changed, 10).map((part) => async () => {
        const r = await xboxCatalog(part.flatMap((i) => i.refs), false);
        const products = new Map((r.Products ?? []).map((p) => [p.ProductId, p]));
        for (const i of part) {
          const best = i.refs.map((id) => products.has(id) && parseXbox(products.get(id))).filter(Boolean).sort((a, b) => a.price - b.price)[0];
          report(i.id, best ? { price: best.price, original: best.original, ends: best.ends, url: best.url, fingerprint: i.fingerprint } : null, i.fingerprint);
        }
      }));
    }
    return result;
  },
};

/* ---------- Nintendo (UK eShop, in pounds) ---------- */
export function nintendoPrice(p) {
  if (p?.regular_price?.currency !== 'GBP') return null;
  const original = Number(p.regular_price.raw_value);
  if (!Number.isFinite(original)) return null;
  return { price: p.discount_price ? Number(p.discount_price.raw_value) : original, original, currency: 'GBP', ends: isoEnd(p.discount_price?.end_datetime) };
}
/** Of two listings of one game. A free one next to a paid one is an upgrade for owners, not the game. */
export const cheaper = (a, b) => !!a && (!b || (!a.original === !b.original ? a.price < b.price : a.original > 0));
const nintendo = {
  // Nintendo's own "digital version" mark is missing on many games that it does sell, such as Hollow Knight. An id that starts with 7001 is what a download has.
  async discover() {
    const FIELDS = 'title,nsuid_txt,url,image_url_h2x1_s,image_url_sq_s,pretty_game_categories_txt,dates_released_dts,product_catalog_description_s,developer,publisher';
    const out = [];
    const page = async (start) => {
      const r = (await getJson(`https://searching.nintendo-europe.com/en/select?q=*&fq=${enc('type:GAME AND nsuid_txt:7001* AND price_regular_f:[0 TO *]')}&rows=1000&start=${start}&sort=${enc('popularity asc')}&wt=json&fl=${FIELDS},digital_version_b`)).response;
      r.docs.forEach((d, i) => {
        const refs = (d.nsuid_txt ?? []).filter((n) => /^7001\d+$/.test(n));
        if (refs.length) out.push({
          refs, name: cleanTitle(d.title), rank: start + i, include: start + i < LIMITS.nintendo, marked: !!d.digital_version_b, url: `https://www.nintendo.com${d.url}`, description: plainText(d.product_catalog_description_s),
          image: d.image_url_h2x1_s || d.image_url_sq_s, genres: genresOf(d.pretty_game_categories_txt), released: time(d.dates_released_dts?.[0]), developer: d.developer || d.publisher,
        });
      });
      return r.numFound;
    };
    const total = await page(0);
    await runAll(range(Math.ceil(total / 1000)).slice(1).map((i) => () => page(i * 1000)), 2);
    out.sort((a, b) => a.rank - b.rank);
    // Older games crowd the top of the list, so the most popular of the marked, mostly newer ones are included too.
    out.filter((g) => g.marked).slice(0, LIMITS.nintendo).forEach((g) => { g.include = true; });
    return out;
  },
  refresh(items, report) {
    const byRef = new Map(items.flatMap((i) => i.refs.map((r) => [r, i.id])));
    const best = new Map();
    return runAll(chunk([...byRef.keys()], 50).map((ids) => async () => {
      const r = await getJson(`https://api.ec.nintendo.com/v1/price?country=GB&lang=en&ids=${ids.join(',')}`);
      if (!r.prices) throw new Error('Unexpected Nintendo response');
      for (const p of r.prices) {
        const id = byRef.get(String(p.title_id)), price = nintendoPrice(p);
        if (id && (!best.has(id) || cheaper(price, best.get(id)))) best.set(id, price);
      }
    })).then((result) => { for (const [id, price] of best) report(id, price); return result; });
  },
};

export const SOURCES = { steam, epic, playstation, xbox, nintendo };

/** Editions and extras are left out: this site compares the standard game. */
const EDITION = /\b(deluxe|ultimate|premium|gold|collector'?s?|supporter|launch|founder'?s?|cross-gen)\b.{0,20}\b(edition|bundle|pack)\b|\b(bundle|upgrade|dual pack|double pack|starter pack|content pack|trial|open beta|playtest|test server|avatar|theme)\b/i;
export const isListable = (name) => isGameTitle(name) && !EDITION.test(name);
