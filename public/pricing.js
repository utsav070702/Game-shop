// Price rules, shared by the page and the tests.
export const STORES = {
  steam: { name: 'Steam', search: 'https://store.steampowered.com/search/?term=' },
  epic: { name: 'Epic Games', search: 'https://store.epicgames.com/en-US/browse?q=' },
  playstation: { name: 'PlayStation', search: 'https://store.playstation.com/en-in/search/' },
  xbox: { name: 'Xbox', search: 'https://www.xbox.com/en-IN/search/results/games?q=' },
  nintendo: { name: 'Nintendo', search: 'https://www.nintendo.com/en-gb/Search/Search-299117.html?q=' },
};
export const STORE_IDS = Object.keys(STORES);

export const rupees = (n) => (n === 0 ? 'Free' : `₹${Math.floor(n).toLocaleString('en-IN')}`);

export const discount = (o) => (o.original > o.price ? Math.round((1 - o.price / o.original) * 100) : 0);

/** Offers from the chosen stores, cheapest first. */
export const offersOf = (game, stores = STORE_IDS) => stores
  .filter((id) => game.offers[id]?.status === 'ok')
  .map((id) => ({ id, ...game.offers[id] }))
  .sort((a, b) => a.price - b.price);

/**
 * The lowest price and every store that has it. Prices less than a rupee apart are a tie
 * (stores round 60% off ₹2,899 to either ₹1,159 or ₹1,159.60).
 */
export function best(game, stores) {
  let list = offersOf(game, stores);
  if (!list.length) return null;
  // Real rupee prices beat converted ones, which are only estimates; confirmed prices beat last known ones.
  for (const good of [(o) => !o.approx, (o) => o.live !== false]) if (list.some(good)) list = list.filter(good);
  const winners = list.filter((o) => o.price - list[0].price < 1);
  return {
    price: list[0].price,
    winners: winners.map((o) => o.id),
    discount: Math.max(...winners.map(discount)),
    saving: Math.floor(list.at(-1).price) - Math.floor(list[0].price),
  };
}

/** Titles are looked at on every keystroke, so work each one out only once. */
const once = (fn) => { const seen = new Map(); return (s) => { if (!seen.has(s)) { if (seen.size > 40000) seen.clear(); seen.set(s, fn(s)); } return seen.get(s); }; };
const plain = once((s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''));

const words = once((s) => s.replace(/['’.]/g, '').split(/[^\p{L}\p{N}]+/u).map(plain).filter(Boolean));
/** "gta" finds Grand Theft Auto, "rdr2" finds Red Dead Redemption 2. */
const initials = once((name) => words(name).map((w) => (/^\d+$/.test(w) ? w : w[0])).join(''));

/** Every word of the query must appear in the title, whatever the accents or punctuation. Initials work too. */
export function matches(game, query) {
  const title = plain(game.name), whole = plain(query);
  return query.split(/\s+/).map(plain).every((w) => title.includes(w)) || (whole.length >= 3 && initials(game.name).startsWith(whole));
}

/** How well a title fits what was typed so far. 0 is best, 9 is not worth suggesting. */
export function closeness(name, query) {
  const q = plain(query), title = plain(name);
  if (!q) return 9;
  if (title === q) return 0;
  if (title.startsWith(q)) return 1;
  const own = words(name);
  if (words(query).every((w) => own.some((o) => o.startsWith(w)))) return 2;
  // One or two letters in the middle of a word would match almost everything.
  if (q.length < 3) return 9;
  return initials(name).startsWith(q) ? 3 : matches({ name }, query) ? 4 : 9;
}

const DAY = 864e5;
/** When the first running sale of a game ends, if that is within 3 days. */
export const endsSoon = (g, now = Date.now()) => Math.min(Infinity, ...Object.values(g.offers).filter((o) => o.status === 'ok' && o.live !== false && o.ends && o.original > o.price).map((o) => new Date(o.ends).getTime()).filter((t) => t > now && t < now + 3 * DAY));

/** Is now a good time to buy? Judged only on prices this site recorded itself. */
export function timing(offer, record, now = Date.now()) {
  if (!offer || !record) return null;
  const date = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const { price, original } = offer, { low, lowAt, since } = record, days = Math.floor((now - since) / DAY);
  if (price === 0) return original > 0 ? { tone: 'good', title: 'Get it now', text: 'It is free for a limited time.' } : { tone: 'good', title: 'Free to play', text: 'No need to wait for a sale.' };
  if (price - low >= 1) return { tone: 'wait', title: 'It has been cheaper', text: `${rupees(Math.ceil(price - low))} above its lowest recorded price, ${rupees(low)} on ${date(lowAt)}.` };
  if (!discount(offer)) return { tone: 'wait', title: 'Full price now', text: 'Watch this game to be told when it goes on sale.' };
  if (days < 14) return { tone: 'maybe', title: `${discount(offer)}% off now`, text: `The lowest price since tracking began on ${date(since)}. That is too short to say whether it gets cheaper.` };
  return { tone: 'good', title: 'Good time to buy', text: `The lowest price in ${days} days of tracking.` };
}
/** Groups of games people look for. */
export const COLLECTIONS = {
  new: { name: 'New releases', test: (g, now) => g.released <= now && g.released > now - 120 * DAY },
  discounts: { name: 'New discounts', test: (g, now) => Object.values(g.offers).some((o) => o.status === 'ok' && o.saleSince > now - DAY) },
  ending: { name: 'Sale ends soon', test: (g, now) => endsSoon(g, now) < Infinity },
  gamepass: { name: 'In Game Pass or EA Play', test: (g) => g.pass?.length > 0 },
  drops: { name: 'Price drops this week', test: (g, now) => Object.values(g.offers).some((o) => o.status === 'ok' && o.change?.down && o.change.at > now - 7 * DAY) },
  free: { name: 'Free to play', test: (g) => Object.values(g.offers).some((o) => o.status === 'ok' && o.original === 0) },
  multiplayer: { name: 'Multiplayer', test: (g) => g.genres.includes('Multiplayer') },
  indie: { name: 'Indie', test: (g) => g.genres.includes('Indie') },
  classic: { name: 'Classics (10+ years old)', test: (g, now) => g.released < now - 3653 * DAY },
};

const SORTS = {
  popular: (a, b) => (b.game.popularity ?? 0) - (a.game.popularity ?? 0),
  ending: (a, b) => endsSoon(a.game) - endsSoon(b.game) || (b.game.popularity ?? 0) - (a.game.popularity ?? 0),
  newest: (a, b) => (b.game.released ?? 0) - (a.game.released ?? 0),
  discount: (a, b) => b.best.discount - a.best.discount || a.best.price - b.best.price,
  price: (a, b) => a.best.price - b.best.price,
  priceHigh: (a, b) => b.best.price - a.best.price,
  saving: (a, b) => b.best.saving - a.best.saving,
  name: (a, b) => a.game.name.localeCompare(b.game.name),
};

/** Apply the filters. The best deal is worked out among the selected stores only. */
export function select(games, { query = '', stores = STORE_IDS, genre = '', collection = '', min = 0, max = Infinity, sale = false, sort = 'discount', fits = null } = {}) {
  const group = COLLECTIONS[collection], now = Date.now();
  return games
    .map((game) => ({ game, best: best(game, stores) }))
    .filter(({ game, best: b }) => b
      && matches(game, query)
      && (!group || group.test(game, now))
      && (!genre || game.genres.includes(genre))
      && b.price >= min && b.price <= max
      && (!sale || b.discount > 0)
      && (!fits || fits(game)))
    .sort(SORTS[sort] ?? SORTS.discount);
}
