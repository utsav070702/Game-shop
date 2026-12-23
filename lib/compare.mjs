import { STORES } from './stores.mjs';
import { slug } from './match.mjs';

/**
 * Check every store for one game. A store that can't be reached keeps its last known
 * price, marked stale, so one outage never looks like "not sold here".
 */
export async function compare(game, previous, stores = STORES) {
  const entries = await Promise.all(Object.entries(stores).map(async ([id, check]) => {
    try {
      return [id, await check(game)];
    } catch (err) {
      console.warn(`[${id}] ${game.name}: ${err.message}`);
      return [id, { failed: true }];
    }
  }));

  const offers = {};
  const infos = [];
  for (const [id, r] of entries) {
    const old = previous?.offers?.[id];
    if (r?.failed) offers[id] = old?.status === 'ok' ? { ...old, stale: true } : { status: 'error' };
    else if (!r || r.price == null) offers[id] = { status: 'none' };
    else {
      const { info, ...offer } = r;
      offers[id] = { status: 'ok', ...offer };
    }
    if (r?.info) infos.push(r.info);
  }

  // A game that others sell isn't free somewhere else: that is a trial or a placeholder.
  // (A real 100%-off giveaway still has an original price, so it is kept.)
  const live = Object.values(offers).filter((o) => o.status === 'ok');
  if (live.some((o) => o.original > 0)) {
    for (const id in offers) if (offers[id].original === 0) offers[id] = { status: 'none' };
  }

  // Details come from the first store that has each one (Steam, then the others).
  const pick = (key) => infos.map((i) => i[key]).find((v) => (Array.isArray(v) ? v.length : v)) ?? previous?.[key];
  return {
    id: slug(game.name), name: game.name, appid: game.appid, names: game.names,
    description: pick('description') ?? '',
    image: pick('image'),
    genres: pick('genres') ?? [],
    released: pick('released'),
    developer: pick('developer'),
    metacritic: pick('metacritic'),
    stars: pick('stars'),
    screenshots: pick('screenshots') ?? [],
    offers,
    checked: Date.now(),
  };
}
