// Things looked up when someone opens a game: other editions, and subscriptions that include it.
import { getJson, getText } from './http.mjs';
import { cleanTitle, norm } from './match.mjs';
import { conceptOf, epicApi, EPIC_PRICE, epicPrice, nintendoPrice, psApi, psConceptPrice } from './sources.mjs';
import { nintendoSearch, parseXbox } from './stores.mjs';

const enc = encodeURIComponent;
const EXTRA = /\b(upgrade|dlc|expansion|season pass|pass|soundtrack|art ?book|costume|skins?|pack|points|coins|credits|currency|demo|trial)\b/i;
const KNOWN = /^(digital|deluxe|ultimate|premium|gold|complete|definitive|collectors?|legendary|special|super|supporter|launch|founders?|goty|game of the year|vault|cross gen|standard)\b/;

/** Is this title an edition of the game, and not a sequel or an extra? "DOOM Eternal Deluxe" is not an edition of DOOM. */
export function isEdition(title, names) {
  const t = norm(title);
  if (EXTRA.test(t)) return false;
  return names.map(norm).some((n) => {
    if (!t.startsWith(`${n} `)) return false;
    const rest = t.slice(n.length + 1);
    return (KNOWN.test(rest) && /\b(edition|bundle|collection|deluxe|ultimate|premium|gold|goty)\b/.test(rest)) || /^\S+ edition$/.test(rest);
  });
}

export function steamEditions(item, names) {
  const keys = names.map(norm);
  return (item?.purchase_options ?? []).filter((p) => p.formatted_final_price?.includes('₹') && !EXTRA.test(p.purchase_option_name) && keys.some((k) => norm(p.purchase_option_name).startsWith(`${k} `)))
    .map((p) => {
      const price = Number(p.final_price_in_cents) / 100;
      return { name: cleanTitle(p.purchase_option_name), price, original: Math.max(price, Number(p.original_price_in_cents ?? 0) / 100), url: p.bundleid ? `https://store.steampowered.com/bundle/${p.bundleid}/` : `https://store.steampowered.com/sub/${p.packageid}/` };
    });
}

const PS_KINDS = ['FULL_GAME', 'PREMIUM_EDITION', 'GAME_BUNDLE'];
export function psEditions(concept) {
  const list = concept?.selectableProducts?.purchasableProducts ?? [];
  const plus = list.concat(concept?.defaultProduct ?? []).some((p) => (p.mobilectas ?? p.webctas ?? []).some((c) => /^UPSELL_PS_PLUS_GAME_CATALOG/.test(c.type) && c.price?.isTiedToSubscription));
  const editions = list.filter((p) => PS_KINDS.includes(p.storeDisplayClassification) && !(p.edition?.type === 'STANDARD')).flatMap((p) => {
    const price = psConceptPrice(p, [p.id]);
    return price ? [{ name: cleanTitle(p.name), ...price, url: `https://store.playstation.com/en-in/product/${enc(p.id)}` }] : [];
  });
  return { plus, editions };
}

const FIND = {
  async steam(g, refs) {
    const r = await getJson(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${enc(JSON.stringify({ ids: [{ appid: Number(refs[0]) }], context: { language: 'english', country_code: 'IN' }, data_request: { include_all_purchase_options: true } }))}`);
    return { editions: steamEditions(r.response?.store_items?.[0], g.names) };
  },
  async epic(g, refs) {
    const ns = refs[0].split(':')[0];
    const r = await epicApi(`query($k:String){Catalog{searchStore(keywords:$k,country:"IN",count:30,category:"games/edition"){elements{title namespace offerType ${EPIC_PRICE}}}}}`, { k: g.name });
    return { editions: r.searchStore.elements.filter((e) => e.namespace === ns && e.offerType !== 'BASE_GAME' && !EXTRA.test(e.title)).flatMap((e) => { const p = epicPrice(e); return p?.original ? [{ name: cleanTitle(e.title), ...p, url: g.offers.epic.url }] : []; }) };
  },
  async playstation(g, refs) {
    const json = await psApi('metGetPricingDataByConceptId', { conceptId: await conceptOf(refs) }, 'abcb311ea830e679fe2b697a27f755764535d825b24510ab1239a4ca3092bd09');
    return psEditions(json.data?.conceptRetrieve);
  },
  async xbox(g) {
    const html = await getText(`https://www.xbox.com/en-IN/search/results/games?q=${enc(g.name)}`);
    const ids = [...new Set([...html.slice(Math.max(0, html.indexOf('"productSummaries":{'))).matchAll(/"([A-Z0-9]{12})":\{"availableOn"/g)].map((m) => m[1]))].slice(0, 20);
    if (!ids.length) return { editions: [] };
    const r = await getJson(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(',')}&market=IN&languages=en-in`);
    return { editions: (r.Products ?? []).filter((p) => isEdition(p.LocalizedProperties?.[0]?.ProductTitle, g.names)).map((p) => parseXbox(p)).filter(Boolean).map(({ title, price, original, ends, url }) => ({ name: title, price, original, ends, url })) };
  },
  async nintendo(g) {
    const docs = (await nintendoSearch(g.name)).filter((d) => isEdition(d.title, g.names));
    const ids = new Map(docs.flatMap((d) => (d.nsuid_txt ?? []).map((n) => [n, d])));
    if (!ids.size) return { editions: [] };
    const r = await getJson(`https://api.ec.nintendo.com/v1/price?country=GB&lang=en&ids=${[...ids.keys()].slice(0, 20).join(',')}`);
    return { editions: (r.prices ?? []).flatMap((p) => { const x = nintendoPrice(p), d = ids.get(String(p.title_id)); return x && d ? [{ name: cleanTitle(d.title), ...x, url: `https://www.nintendo.com${d.url}` }] : []; }) };
  },
};

/** Editions in every store that sells the game. A store that can't be reached is named in failed. */
export async function findExtras(g) {
  const out = { editions: [], plus: false, failed: [], checked: Date.now() };
  await Promise.all(Object.keys(FIND).filter((s) => g.offers[s]?.refs.length).map(async (store) => {
    try {
      const r = await FIND[store](g, g.offers[store].refs);
      out.editions.push(...r.editions.map((e) => ({ store, ...e })));
      out.plus ||= !!r.plus;
    } catch (err) {
      console.warn(`[${store}] editions of ${g.name}: ${err.message}`);
      out.failed.push(store);
    }
  }));
  const seen = new Set();
  out.editions = out.editions.sort((a, b) => a.price - b.price).filter((e) => { const k = `${e.store} ${norm(e.name)} ${e.price}`; return !seen.has(k) && seen.add(k); }).slice(0, 24);
  return out;
}

/* ---------- Game Pass ---------- */
const LISTS = { console: 'f6f1f99f-9b49-4ccd-b3bf-4d9767a77f5e', pc: 'fdd9e2a7-0fee-49f6-ad69-4354098401ff', essential: '34031711-5a70-4196-bab7-45757dc2294e', ea: 'b8900d09-a491-44cc-916e-32b5acae621b' };
/** Xbox's own lists of what each plan includes in India: { console: [ids], ... } */
export async function gamePassLists() {
  const out = {};
  for (const [name, id] of Object.entries(LISTS)) {
    const list = (await getJson(`https://catalog.gamepass.com/sigls/v2?id=${id}&language=en-in&market=IN`)).flatMap((x) => x.id ?? []);
    if (!list.length) throw new Error(`Empty Game Pass list: ${name}`);
    out[name] = list;
  }
  return out;
}
