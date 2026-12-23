// Runs the change from one game's world to the next: colours, artwork, 3D scene and transition.
import { paletteFrom, refine, themeFor } from './themes.js';

const root = document.documentElement;
const art = document.getElementById('art');
const veil = document.getElementById('veil');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Nintendo and PlayStation don't let other sites read their pictures' pixels, so don't ask. */
export const readable = (src) => !/^https?:\/\/([^/]*nintendo\.|image\.api\.playstation\.com)/i.test(src ?? '');

/** Steam serves each screenshot at 1920px too; Xbox pictures take a width. */
export const fullSize = (url) => url?.replace(/\.600x338\./, '.1920x1080.').replace(/([?&]w=)\d+$/, '$11920');

/* ---------- colours from artwork ---------- */
const pad = document.createElement('canvas');
pad.width = 48; pad.height = 27;
const ctx = pad.getContext('2d', { willReadFrequently: true });

/** Palette of a loaded image, or null if the store doesn't allow reading its pixels. */
export function paletteOf(image) {
  try {
    ctx.clearRect(0, 0, 48, 27);
    ctx.drawImage(image, 0, 0, 48, 27);
    return paletteFrom(ctx.getImageData(0, 0, 48, 27).data);
  } catch {
    return null;
  }
}

function loadImage(src, cors) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const i = new Image();
    if (cors) i.crossOrigin = 'anonymous';
    i.referrerPolicy = 'no-referrer';
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = src;
  });
}
const palettes = new Map();
async function gamePalette(game) {
  if (!palettes.has(game.id)) {
    const image = await Promise.race([loadImage(readable(game.image) ? game.image : null, true), wait(2500)]);
    palettes.set(game.id, image ? paletteOf(image) : null);
  }
  return palettes.get(game.id);
}

function paint(t) {
  for (const [k, v] of Object.entries({ accent: t.accent, accent2: t.accent2, bg: t.bg })) root.style.setProperty(`--${k}`, v);
  root.dataset.kind = t.kind;
}

/* ---------- artwork sky ---------- */
let artNo = 0;
export async function showArt(url, fallback) {
  const no = ++artNo;
  const image = (await loadImage(url)) ?? (await loadImage(fallback));
  if (no !== artNo || !image) return;
  // A small copy, blurred once and then stretched: soft behind the text, and free to animate.
  const next = document.createElement('canvas');
  next.width = 640;
  next.height = Math.round(640 * image.naturalHeight / image.naturalWidth) || 360;
  const x = next.getContext('2d');
  x.filter = 'blur(2.5px)';
  x.drawImage(image, -6, -6, next.width + 12, next.height + 12);
  art.append(next);
  next.offsetWidth; // start the fade from transparent
  next.classList.add('on');
  await wait(1100);
  while (art.firstElementChild && art.firstElementChild !== next && next.isConnected) art.firstElementChild.remove();
}

/* ---------- 3D ---------- */
let world = null, worldReady;
let still = localStorage.getItem('effects') === 'off' || (calm.matches && localStorage.getItem('effects') !== 'on');
root.classList.toggle('still', still);
export const effectsOn = () => !still;

function loadWorld() {
  worldReady ??= import('./world.js')
    .then(({ createWorld }) => { world = createWorld(document.getElementById('world')); world?.setMoving(!still); })
    .catch((err) => console.warn('3D scenes are unavailable:', err));
  return worldReady;
}

export function setEffects(on) {
  still = !on;
  localStorage.setItem('effects', on ? 'on' : 'off');
  root.classList.toggle('still', still);
  world?.setMoving(on);
}

/* ---------- entering a game ---------- */
let currentId = null, turn = 0;

/** Move the whole site into this game's world. The first call has no transition to show. */
export async function enterWorld(game) {
  if (!game || game.id === currentId) return;
  const first = currentId === null, no = ++turn;
  currentId = game.id;
  const theme = themeFor(game);
  const colors = theme.fixed ? null : await gamePalette(game);
  if (no !== turn) return; // another game was picked meanwhile
  const look = refine({ ...theme, ...colors });

  if (!first && !still) {
    veil.style.setProperty('--veil', look.accent);
    world?.warp();
    veil.classList.remove('go');
    veil.offsetWidth;
    veil.classList.add('go');
    await wait(430); // the veil covers the screen at this point
    if (no !== turn) return;
  }
  paint(look);
  const shot = game.screenshots?.[0] ?? game.shot;
  showArt(fullSize(shot ?? game.image), shot ?? game.image);
  await loadWorld();
  if (no === turn) world?.enter(look);
}
