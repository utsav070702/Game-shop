// Title matching. Deliberately strict: a wrong match (DLC, deluxe edition, sequel)
// would show a false "lowest price", which is worse than showing no match.

const PLATFORM_SUFFIX = [
  /\s*[-–—:]?\s*nintendo switch\s*2? edition$/i,
  /\s*[-–—:]?\s*\(?(?:for\s+)?(?:ps|playstation ?)[45](?:\s*(?:&|and|\/|\+)\s*(?:ps|playstation ?)[45])?\s*\)?(?: version)?$/i,
  /\s*\((?:cusa|ppsa)\d+\)$/i,
  /\s*[-–—(]?\s*for xbox\)?$/i,
  /(?<!series\s*)\s*[-–—(]?\s*\bx\s*\|\s*s\)?$/i,
  // How a store labels the same game: still in development, free to play, or made for consoles.
  /\s*\((?:game preview|f2p|free[ -]to[ -]play)\)$/i,
  /\s*[-–—:(]?\s*console edition\)?$/i,
  /\s*[-–—(]\s*digital version\)?$/i,
  /\s*[-–—(]?\s*(?:for\s+)?xbox (?:one|series x\s*[|&/]?\s*s)(?:\s*(?:&|and|\/|\+)\s*xbox (?:one|series x\s*[|&/]?\s*s))?\)?$/i,
  /\s*[-–—(]?\s*(?:for\s+)?(?:windows|pc)\)?$/i,
  /\s*[-–—:(]?\s*(?:digital )?standard edition\)?$/i,
];

/** Human-readable title without trademark signs and platform suffixes. */
export function cleanTitle(title) {
  let t = String(title ?? '').replace(/[™®©]/g, ' ').replace(/\s+/g, ' ').replace(/ ([:,!?])/g, '$1').trim();
  for (let changed = true; changed;) {
    changed = false;
    for (const re of PLATFORM_SUFFIX) {
      const next = t.replace(re, '').trim();
      if (next && next !== t) { t = next; changed = true; }
    }
  }
  return t;
}

/** Comparison key: case, accents and punctuation removed. */
export function norm(title) {
  return cleanTitle(title)
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export const slug = (title) => norm(title).replace(/ /g, '-').slice(0, 80);

export function matcher(names) {
  const keys = new Set(names.map(norm).filter(Boolean));
  return (title) => keys.has(norm(title));
}
