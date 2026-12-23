import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG } from '../lib/catalog.mjs';
import { slug } from '../lib/match.mjs';
import { KIND_LABELS, contrast, inkOn, paletteFrom, refine, themeFor } from '../public/themes.js';

const kindOf = (name, more) => themeFor({ id: slug(name), name, ...more }).kind;

test('the requested games get their own worlds', () => {
  assert.equal(kindOf('Grand Theft Auto V Enhanced'), 'city');
  assert.equal(kindOf('Minecraft'), 'voxel');
  assert.equal(kindOf('Cyberpunk 2077'), 'neon');
  assert.equal(kindOf('God of War'), 'norse');
  assert.equal(kindOf('God of War Ragnarök'), 'norse');
  assert.equal(kindOf('Forza Horizon 5'), 'racing');
  assert.equal(kindOf('Forza Horizon 6'), 'racing');
});

test('every catalogue game has a theme chosen by hand, so none falls back to a guess', () => {
  for (const g of CATALOG) {
    const plain = themeFor({ id: slug(g.name), name: '' }).kind;
    assert.ok(KIND_LABELS[plain], g.name);
    assert.equal(plain, kindOf(g.name, { genres: ['Racing'], description: 'zombie space racing' }), g.name);
  }
});

test('games added by searching get a world from their description', () => {
  assert.equal(kindOf('Dead Space', { genres: ['Action'], description: 'A sci-fi survival horror game' }), 'horror');
  assert.equal(kindOf('Need for Speed Heat', { genres: ['Racing'] }), 'racing');
  assert.equal(kindOf('Unknown', {}), 'space');
});

const image = (...parts) => parts.flatMap(([n, r, g, b]) => Array.from({ length: n }, () => [r, g, b, 255])).flat();

test('accent colours come from the artwork', () => {
  const p = paletteFrom(image([600, 20, 20, 24], [300, 200, 30, 30], [100, 30, 90, 200]));
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(p.accent.slice(i, i + 2), 16));
  assert.ok(r > g && r > b, 'the main accent is red: ' + p.accent);
  assert.ok(parseInt(p.accent2.slice(5), 16) > parseInt(p.accent2.slice(1, 3), 16), 'the second is blue: ' + p.accent2);
  assert.equal(paletteFrom(image([500, 90, 90, 90], [500, 10, 10, 10])), null);
});

test('refined colours keep the hue, lose the neon and stay readable', () => {
  const parts = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const yellow = parts(refine(themeFor({ id: 'cyberpunk-2077', name: '' })).accent);
  assert.ok(yellow[0] > yellow[2] && yellow[1] > yellow[2] && Math.max(...yellow) - Math.min(...yellow) < 100, String(yellow));
  for (const g of CATALOG) {
    const t = refine(themeFor({ id: slug(g.name), name: g.name }));
    for (const c of [t.accent, t.accent2]) assert.ok(contrast(c, '#151823') >= 4.5, g.name + c);
    assert.ok(contrast('#eceef5', t.bg) >= 12, g.name);
  }
  assert.match(refine({ accent: '#808080', accent2: '#ffffff', bg: '#000000' }).accent, /^#[0-9a-f]{6}$/);
});

test('text stays readable on every accent', () => {
  for (let h = 0; h < 360; h += 15) {
    const f = (n) => { const k = (n + h / 60) % 6; return 255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))); };
    const { accent, accent2 } = paletteFrom(image([100, f(5), f(3), f(1)]));
    for (const c of [accent, accent2]) {
      assert.ok(contrast(c, '#14161e') >= 4.5, c);
      assert.ok(contrast(c, inkOn(c)) >= 4.5, c);
    }
  }
  for (const g of CATALOG) { const t = themeFor({ id: slug(g.name), name: g.name }); assert.ok(contrast(t.accent, '#14161e') >= 4.5, g.name); assert.ok(contrast(t.accent, inkOn(t.accent)) >= 4.5, g.name); }
});
