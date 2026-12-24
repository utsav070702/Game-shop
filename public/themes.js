// Decides which 3D world and which colours each game gets. No DOM code, so tests can use it.

// kind = the 3D world in world.js. Games with colours here have a signature look;
// every other game takes its colours from its own artwork.
const THEMES = {
  'grand-theft-auto-v-enhanced': { kind: 'city', accent: '#ff9a3d', accent2: '#5fd38a', bg: '#0b0d14' },
  'grand-theft-auto-vi': { kind: 'city', accent: '#ff6fae', accent2: '#ffb25e', bg: '#160b1c' },
  minecraft: { kind: 'voxel', accent: '#7ed04b', accent2: '#5cc8f2', bg: '#14210f' },
  'cyberpunk-2077': { kind: 'neon', accent: '#fcee0a', accent2: '#00e5ff', bg: '#0c0714' },
  'god-of-war': { kind: 'norse', accent: '#e2574c', accent2: '#9cc9e8', bg: '#0a1016' },
  'god-of-war-ragnarok': { kind: 'norse', accent: '#7cc8f5', accent2: '#e2a24c', bg: '#08111a' },
  'forza-horizon-5': { kind: 'racing', accent: '#ff4f9a', accent2: '#ffc23d', bg: '#1a0d1c' },
  'forza-horizon-6': { kind: 'racing', accent: '#ff5f6b', accent2: '#ffd0dc', bg: '#170e1a' },
  'mario-kart-world': { kind: 'racing', accent: '#ff5a4f', accent2: '#4fb7ff', bg: '#101a2c' },
  'super-mario-odyssey': { kind: 'arcade', accent: '#ff5a4f', accent2: '#ffd23d', bg: '#1a0f16' },
  'the-legend-of-zelda-tears-of-the-kingdom': { kind: 'fantasy', accent: '#6fe0b0', accent2: '#f0d27a', bg: '#0a1714' },
};

const KINDS = {
  city: ['marvels-spider-man-2', 'sleeping-dogs', 'watch-dogs'],
  norse: ['assassins-creed-valhalla', 'horizon-forbidden-west-complete-edition', 'monster-hunter-wilds', 'celeste'],
  fantasy: ['elden-ring', 'hollow-knight', 'hogwarts-legacy', 'baldurs-gate-3', 'the-witcher-3-wild-hunt', 'black-myth-wukong', 'hades-ii', 'sekiro-shadows-die-twice',
    'final-fantasy-vii-rebirth', 'clair-obscur-expedition-33', 'kingdom-come-deliverance-ii', 'ghost-of-tsushima-directors-cut', 'assassins-creed-shadows',
    'indiana-jones-and-the-great-circle', 'hollow-knight-silksong', 'red-dead-redemption-2'],
  horror: ['resident-evil-requiem', 'resident-evil-4', 'silent-hill-2', 'the-last-of-us-part-i', 'dying-light-the-beast'],
  war: ['battlefield-6', 'doom-the-dark-ages', 'borderlands-4', 'metal-gear-solid-delta-snake-eater', 'stalker-2-heart-of-chornobyl'],
  space: ['starfield', 'no-mans-sky', 'star-wars-jedi-survivor'],
  arcade: ['cuphead', 'balatro', 'it-takes-two', 'stardew-valley'],
};
for (const [kind, ids] of Object.entries(KINDS)) for (const id of ids) THEMES[id] ??= { kind };

// For games people add by searching: the first clue in the name, description or genre wins.
const CLUES = [
  ['voxel', /\b(minecraft|voxel|blocky?)\b/i],
  ['neon', /\b(cyberpunk|neon|dystopian)\b/i],
  ['racing', /\b(racing|racer|forza|need for speed|drift|rally|f1)\b/i],
  ['horror', /\b(horror|zombies?|haunted|nightmares?|undead)\b/i],
  ['space', /\b(space|galaxy|galactic|planets?|starships?|sci-fi)\b/i],
  ['norse', /\b(norse|vikings?|snow|mountains?|arctic)\b/i],
  ['war', /\b(war|warfare|military|soldiers?|shooter|battlefield|call of duty)\b/i],
  ['city', /\b(city|grand theft|gangs?|urban|criminal)\b/i],
  ['fantasy', /\b(rpg|fantasy|magic|kingdom|dragons?|swords?|quest)\b/i],
  ['arcade', /\b(casual|platform(er)?|party|puzzle|indie|family|cards?)\b/i],
];

export const KIND_LABELS = {
  city: 'Urban city', neon: 'Neon city', voxel: 'Block world', norse: 'Frozen mountains', racing: 'Open road',
  space: 'Deep space', fantasy: 'Ancient ruins', horror: 'Haunted forest', war: 'War zone', arcade: 'Toy world',
};

const DEFAULTS = {
  city: ['#ff9a3d', '#6db5ff'], neon: ['#fcee0a', '#00e5ff'], voxel: ['#7ed04b', '#5cc8f2'], norse: ['#8ecbf0', '#e2a24c'],
  racing: ['#ff6a4d', '#ffc23d'], space: ['#7fb2ff', '#ffb27f'], fantasy: ['#e8c36a', '#7fd0b0'], horror: ['#e0605a', '#9fb0a8'],
  war: ['#ff8a4d', '#b8c08a'], arcade: ['#ff7d5c', '#5cc8f2'],
};

/** { kind, accent, accent2, bg, fixed }. fixed means: don't replace the colours from artwork. */
export function themeFor(game) {
  const own = THEMES[game.id];
  const text = [game.name, game.genres?.join(' '), game.description].join(' ');
  const kind = own?.kind ?? CLUES.find(([, re]) => re.test(text))?.[0] ?? 'space';
  const [accent, accent2] = DEFAULTS[kind];
  return { kind, accent: own?.accent ?? accent, accent2: own?.accent2 ?? accent2, bg: own?.bg ?? '#0b0d13', fixed: !!own?.accent };
}

/* ---------- colour ---------- */
const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

function hsl(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return hex(f(0), f(8), f(4));
}

function toHsl(c) {
  const [r, g, b] = rgb(c), max = Math.max(r, g, b), d = max - Math.min(r, g, b), l = max - d / 2;
  const h = !d ? 0 : (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
  return [h, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
}
const blend = (a, b, t) => { const [x, y] = [rgb(a), rgb(b)]; return hex(...x.map((v, i) => v + (y[i] - v) * t)); };
/** The same hue without the neon: less saturated, and never glaring. */
const soften = (c) => { const [h, s, l] = toHsl(c); return hsl(h, Math.min(s, 0.55), Math.min(0.76, Math.max(0.66, l))); };
/** Every game keeps its own hues, tuned to sit quietly together on the site's charcoal and navy. */
export const refine = (t) => ({ ...t, accent: soften(t.accent), accent2: soften(t.accent2), bg: blend(t.bg, '#0d0f18', 0.45) });

const luminance = (h) => { const [r, g, b] = rgb(h).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** Black or white, whichever is easier to read on this colour. */
export const inkOn = (color) => (contrast(color, '#0a0a0a') >= contrast(color, '#ffffff') ? '#0a0a0a' : '#ffffff');

/** Lighten a hue until it reads clearly on the dark panels. */
function readable(h, s) {
  for (let l = 0.55; l < 0.9; l += 0.03) { const c = hsl(h, s, l); if (contrast(c, '#14161e') >= 6) return c; }
  return hsl(h, s, 0.9);
}

/** Accent colours from an image's RGBA pixels, or null if the picture is almost grey. */
export function paletteFrom(pixels) {
  const BINS = 24;
  const bins = Array.from({ length: BINS }, () => ({ w: 0, s: 0, x: 0, y: 0 }));
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255];
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    count++;
    if (max < 0.15 || d < 0.08) continue; // black, white and grey have no useful hue
    const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
    const s = d / max, w = s * s * max;
    const bin = bins[Math.floor(h * BINS) % BINS];
    bin.w += w; bin.s += s * w; bin.x += Math.cos(h * 2 * Math.PI) * w; bin.y += Math.sin(h * 2 * Math.PI) * w;
  }
  const order = bins.map((b, i) => ({ ...b, i })).sort((a, b) => b.w - a.w);
  const top = order[0];
  if (!count || top.w / count < 0.004) return null;
  const apart = (b) => { const d = Math.abs(b.i - top.i); return Math.min(d, BINS - d) >= 3; };
  const second = order.find((b) => b.w > top.w * 0.06 && apart(b));
  const hue = (b) => (Math.atan2(b.y, b.x) / (2 * Math.PI) + 1) % 1;
  const sat = (b) => Math.min(0.95, Math.max(0.55, b.s / b.w));
  const h = hue(top);
  return {
    accent: readable(h, sat(top)),
    accent2: second ? readable(hue(second), sat(second)) : readable((h + 0.45) % 1, 0.6),
    bg: hsl(h, 0.35, 0.06),
  };
}
