// The live 3D scene behind the page. The sky is transparent: the game's artwork shows through
// from the .art layer in CSS, and each world below adds the ground, objects and weather.
import * as THREE from './vendor/three/three.module.min.js';

const TAU = Math.PI * 2;
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const color = (c) => new THREE.Color(c);
const mix = (a, b, t) => color(a).lerp(color(b), t);

function canvasTexture(w, h, draw, pixelated = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (pixelated) t.magFilter = t.minFilter = THREE.NearestFilter;
  return t;
}

const glowTexture = () => canvasTexture(64, 64, (x) => {
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(0.3, 'rgba(255,255,255,.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
});

const basic = (c, o = {}) => new THREE.MeshBasicMaterial({ color: c, ...o });
const solid = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });
const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };

function add(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/* ---------- building blocks shared by the worlds ---------- */

/** Weather: points that fall or rise and wrap around inside a box in front of the camera. */
function particles(w, { n, size, color: c, fall = 1, drift = 0.5, box = [50, 26, 60], glow = true }) {
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos.set([rand(-box[0], box[0]) / 2, rand(0, box[1]), rand(12 - box[2], 12)], i * 3);
    seed[i] = rand(TAU);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: c, size, map: glow ? w.glow : null, transparent: true, depthWrite: false, opacity: 0.7, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  w.group.add(points);
  w.tick.push((t, dt, flow) => {
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      pos[k] += Math.sin(t * 0.8 + seed[i]) * drift * dt;
      pos[k + 1] -= fall * dt * (0.6 + (seed[i] / TAU) * 0.8);
      pos[k + 2] += flow * dt * 0.5;
      if (pos[k + 1] < 0) pos[k + 1] += box[1]; else if (pos[k + 1] > box[1]) pos[k + 1] -= box[1];
      if (pos[k + 2] > 12) pos[k + 2] -= box[2];
    }
    geo.attributes.position.needsUpdate = true;
  });
}

function rain(w, c, n = 500) {
  const pos = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const x = rand(-25, 25), y = rand(0, 24), z = rand(-40, 9);
    pos.set([x, y, z, x + 0.05, y + 0.9, z], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.35 }));
  lines.frustumCulled = false;
  w.group.add(lines);
  w.tick.push((t, dt) => {
    for (let i = 0; i < n; i++) {
      const k = i * 6;
      let d = -26 * dt;
      if (pos[k + 1] + d < 0) d += 24;
      pos[k + 1] += d; pos[k + 4] += d;
    }
    geo.attributes.position.needsUpdate = true;
  });
}

/** Objects that stream past the camera and return at the far end. */
function stream(w, items, length, speed = 1) {
  w.tick.push((t, dt, flow) => {
    for (const m of items) {
      m.position.z += flow * speed * (m.userData.speed ?? 1) * dt;
      if (m.position.z > 14) m.position.z -= length;
      else if (m.position.z < 14 - length) m.position.z += length;
    }
  });
}

/** Hills or mountains with a flat valley along the middle. Repeats along z, so it can scroll. */
function terrain(w, { amp = 10, low, high, snow = 2, valley = 6, sharp = 1.6 }) {
  const L = 120, seg = 56;
  const phase = Array.from({ length: 8 }, () => rand(TAU));
  const height = (x, z) => {
    const v = z / L * TAU;
    const n = Math.sin(v * 3 + x * 0.21 + phase[0]) + Math.sin(v * 5 - x * 0.17 + phase[1]) * 0.8 + Math.sin(v * 9 + x * 0.42 + phase[2]) * 0.45 + Math.sin(v * 16 - x * 0.7 + phase[3]) * 0.25;
    const ridge = Math.max(0, 1 - Math.abs(n) / 1.6) ** sharp;
    return ridge * amp * Math.min(1.4, Math.max(0, Math.abs(x) - valley) / 18);
  };
  const geo = new THREE.PlaneGeometry(130, L, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = height(p.getX(i), p.getZ(i));
    p.setY(i, y);
    const c = mix(low, high, Math.min(1, y / (amp * snow) + rand(0.08)));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const tiles = [0, 1].map((i) => add(w.group, geo, mat, 0, -0.02, 14 - L / 2 - i * L));
  w.tick.push((t, dt, flow) => {
    for (const m of tiles) { m.position.z += flow * dt; if (m.position.z > 14 + L / 2) m.position.z -= 2 * L; }
  });
}

function sun(w, c, x, y, size) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: c, fog: false, ...additive }));
  s.position.set(x, y, -110); s.scale.setScalar(size);
  w.group.add(s);
}

function lights(w, sky, ground, key, power = 1) {
  w.group.add(new THREE.HemisphereLight(sky, ground, 1.6 * power));
  const d = new THREE.DirectionalLight(key, 2.2 * power);
  d.position.set(-12, 16, 6);
  w.group.add(d);
}

/* ---------- worlds ---------- */

/** A street between towers. style: 'dusk' (GTA), 'neon' (Cyberpunk) or 'ruin' (war). */
function city(w, style) {
  const { accent, accent2, bg } = w.colors;
  const neon = style === 'neon', ruin = style === 'ruin';
  w.flow = ruin ? 1.6 : 5;
  lights(w, mix(accent2, '#ffffff', 0.4), bg, accent, ruin ? 0.9 : 0.5);

  const facades = [0, 1, 2].map(() => canvasTexture(64, 128, (x) => {
    x.fillStyle = ruin ? '#a39a8c' : '#0d1018'; x.fillRect(0, 0, 64, 128);
    for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) {
      const lit = Math.random() < (ruin ? 0 : neon ? 0.35 : 0.42);
      x.fillStyle = lit ? pick(neon ? [accent, accent2, '#b0749c', '#dfe8ff'] : ['#d9bd94', '#c9a375', '#e0d4bd', accent]) : ruin ? '#24201c' : '#171b26';
      x.globalAlpha = lit ? rand(0.2, 0.7) : 1;
      x.fillRect(i * 8 + 2, j * 8 + 2, 4, neon ? 3 : 5);
    }
  }));
  facades.forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
  const mats = facades.map((map) => (ruin ? solid('#8d857a', { map }) : basic('#ffffff', { map })));

  const items = [], L = 130;
  for (const side of [-1, 1]) for (let i = 0; i < 24; i++) {
    const row = i % 2, h = (ruin ? rand(4, 13) : rand(9, 32)) * (row ? 1.3 : 1), wide = rand(5, 8);
    const geo = new THREE.BoxGeometry(wide, h, rand(6, 9));
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k), uv.getY(k) * (h / 16));
    const m = add(w.group, geo, pick(mats), side * (row ? rand(18, 28) : rand(10.5, 12.5)), h / 2, 14 - (i / 24) * L);
    if (ruin) m.rotation.set(rand(-0.06, 0.06), rand(-0.2, 0.2), rand(-0.1, 0.1));
    items.push(m);
    if (neon && !row) {
      const c = pick([accent, accent2, '#b0749c']);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.16 }));
      m.add(edges);
      const sign = add(m, new THREE.BoxGeometry(0.3, rand(2, 5), 1.6), basic(mix(c, bg, 0.3)), -side * (wide / 2 + 0.3), rand(-h / 2 + 4, Math.min(2, h / 2 - 3)), 0);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: c, opacity: 0.5, ...additive }));
      halo.scale.setScalar(8); sign.add(halo);
    }
  }

  const road = add(w.group, new THREE.PlaneGeometry(160, 180), basic(mix(bg, '#000000', 0.3)), 0, -0.02, -60);
  road.rotation.x = -Math.PI / 2;
  const dash = new THREE.PlaneGeometry(0.22, 3).rotateX(-Math.PI / 2);
  for (let i = 0; i < 18; i++) items.push(add(w.group, dash, basic(neon ? accent2 : '#d8cfae', { transparent: true, opacity: ruin ? 0.2 : 0.7 }), 0, 0.01, 14 - (i / 18) * L));

  if (ruin) {
    const chunk = new THREE.DodecahedronGeometry(1);
    for (let i = 0; i < 46; i++) { const m = add(w.group, chunk, mats[0], pick([-1, 1]) * rand(3, 11), 0.1, 14 - rand(L)); m.scale.set(rand(0.2, 1.1), rand(0.2, 0.7), rand(0.2, 1.1)); m.rotation.y = rand(TAU); items.push(m); }
    for (let i = 0; i < 6; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: '#d08a58', opacity: 0.5, ...additive })); s.position.set(pick([-1, 1]) * rand(6, 12), 2, 14 - rand(L)); s.scale.setScalar(rand(8, 14)); w.group.add(s); items.push(s); }
    stream(w, items, L);
    particles(w, { n: 110, size: 0.2, color: '#d9a070', fall: -1.6, drift: 1.4 });
    particles(w, { n: 200, size: 0.1, color: '#b9b2a6', fall: 0.5, glow: false });
    return;
  }

  // Lamps, palms and traffic.
  const pole = new THREE.CylinderGeometry(0.06, 0.09, 5.4, 5), dark = basic('#06070b');
  const leaf = new THREE.ConeGeometry(0.28, 3, 4).translate(0, 1.5, 0);
  for (let i = 0; i < 20; i++) {
    const side = i % 2 ? 1 : -1, g = new THREE.Group();
    g.position.set(side * 6.6, 0, 14 - (i / 20) * L);
    add(g, pole, dark, 0, 2.7, 0);
    if (!neon && i % 4 < 2) {
      for (let k = 0; k < 7; k++) { const f = add(g, leaf, dark, 0, 5.4, 0); f.rotation.set(0, (k / 7) * TAU, 1.9 + rand(0.3), 'YXZ'); }
    } else {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: neon ? pick([accent, accent2]) : '#ffc987', ...additive }));
      s.position.y = 5.5; s.scale.setScalar(3.4); g.add(s);
    }
    w.group.add(g); items.push(g);
  }
  stream(w, items, L);
  const cars = [], lamp = new THREE.BoxGeometry(0.34, 0.14, 1.6);
  for (let i = 0; i < 16; i++) {
    const away = i % 2 === 0, fly = neon && i % 4 > 1, g = new THREE.Group(), c = away ? '#b8565c' : '#ddd3bd';
    for (const x of [-0.55, 0.55]) add(g, lamp, basic(c), x, 0, 0);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: c, opacity: 0.6, ...additive }));
    s.scale.set(5, 2.4, 1); g.add(s);
    g.position.set((away ? 1 : -1) * rand(1.8, 4), fly ? rand(6, 12) : 0.55, 14 - rand(L));
    g.userData.speed = away ? rand(-2.2, -1) : rand(3, 5);
    w.group.add(g); cars.push(g);
  }
  stream(w, cars, L);
  sun(w, neon ? accent2 : accent, neon ? -20 : 12, 14, neon ? 70 : 90);
  if (neon) rain(w, mix(accent2, '#ffffff', 0.5)); else particles(w, { n: 90, size: 0.16, color: accent, fall: 0.2 });
}

function voxel(w) {
  w.flow = 0; w.orbit = true;
  lights(w, '#bccbdc', '#3d4838', '#eadfc6', 0.78);
  const grain = canvasTexture(16, 16, (x) => {
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { const v = 190 + Math.floor(rand(65)); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i, j, 1, 1); }
  }, true);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const blocks = [], N = 25;
  const put = (x, y, z, c) => blocks.push([x, y, z, color(c).multiplyScalar(rand(0.9, 1.06))]);
  const [a, b, c0] = [rand(TAU), rand(TAU), rand(TAU)];
  const top = (x, z) => Math.round(2.2 + Math.sin(x * 0.19 + a) * 2.1 + Math.cos(z * 0.16 + b) * 2 + Math.sin((x + z) * 0.31 + c0) * 0.9 + Math.max(0, Math.hypot(x, z) - 15) * 0.35);
  for (let x = -N; x <= N; x++) for (let z = -N; z <= N; z++) {
    const h = top(x, z);
    if (h < 1) { put(x, 0, z, '#d9cc8c'); put(x, 0.86, z, '#3f7fe0'); continue; }
    put(x, h, z, h === 1 ? '#dccf90' : h > 9 ? '#f3f8fb' : '#6fb53e');
    for (let d = 1; d <= 2; d++) if (h - d >= 0) put(x, h - d, z, h > 8 ? '#8a8a8a' : '#8a5f3c');
    if (h > 1 && h < 7 && Math.hypot(x, z) > 7 && Math.random() < 0.02) {
      const t = 3 + Math.floor(rand(2));
      for (let k = 1; k <= t; k++) put(x, h + k, z, '#6b4b2a');
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = 0; k < 3; k++) {
        if (k === 2 && (Math.abs(i) > 1 || Math.abs(j) > 1)) continue;
        if (Math.abs(i) === 2 && Math.abs(j) === 2) continue;
        put(x + i, h + t + k, z + j, '#3f8a2e');
      }
    }
  }
  const mesh = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ map: grain }), blocks.length);
  const m4 = new THREE.Matrix4();
  blocks.forEach(([x, y, z, c], i) => { mesh.setMatrixAt(i, m4.makeTranslation(x, y, z)); mesh.setColorAt(i, c); });
  mesh.frustumCulled = false;
  w.group.add(mesh);
  const clouds = [];
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Group();
    for (let k = 0; k < 4; k++) { const c = add(g, box, basic('#ffffff', { transparent: true, opacity: 0.85 }), k * 2.6 - 4, 0, rand(-2, 2)); c.scale.set(rand(3, 5), 1, rand(3, 5)); }
    g.position.set(rand(-32, 32), rand(16, 20), rand(-32, 32));
    w.group.add(g); clouds.push(g);
  }
  // Spinning ore cubes: small collectable blocks floating over the land.
  const ores = Array.from({ length: 10 }, (_, i) => {
    const o = add(w.group, box, new THREE.MeshLambertMaterial({ map: grain, color: pick(['#86c9c2', '#d9c27c', '#c98a82', '#8cc19a']) }), rand(-10, 10), rand(9, 13), rand(-10, 10));
    o.scale.setScalar(0.7); o.userData = { y: o.position.y, p: i };
    return o;
  });
  w.tick.push((t, dt) => {
    for (const c of clouds) { c.position.x += dt * 0.7; if (c.position.x > 36) c.position.x = -36; }
    for (const o of ores) { o.rotation.y = t + o.userData.p; o.position.y = o.userData.y + Math.sin(t * 1.4 + o.userData.p) * 0.5; }
  });
}

function norse(w) {
  const { accent, accent2, bg } = w.colors;
  w.flow = 1.1;
  lights(w, '#b8d4ea', bg, '#dcecff', 0.9);
  terrain(w, { amp: 21, low: '#1b2630', high: '#eaf4fb', snow: 0.75, valley: 7, sharp: 1.3 });
  // Standing stones with glowing runes.
  const items = [], L = 100;
  const runeMaps = ['ᚠᚢᚦᚨ', 'ᚱᚲᚷᚹ', 'ᛏᛒᛖᛗ', 'ᛚᛜᛞᛟ'].map((s) => canvasTexture(64, 256, (x) => {
    x.font = 'bold 50px "Segoe UI Historic", "Noto Sans Runic", serif'; x.textAlign = 'center'; x.fillStyle = '#fff'; x.shadowColor = '#fff'; x.shadowBlur = 10;
    [...s].forEach((ch, i) => x.fillText(ch, 32, 52 + i * 60));
  }));
  const stone = new THREE.CylinderGeometry(0.55, 1, 5.4, 5);
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1, g = new THREE.Group();
    const s = add(g, stone, solid('#39444d'), 0, 2.4, 0);
    s.rotation.y = rand(TAU);
    const rune = add(g, new THREE.PlaneGeometry(1, 3.8), basic(i % 3 ? accent : accent2, { map: pick(runeMaps), ...additive }), 0, 2.6, 1.02);
    rune.userData.p = rand(TAU);
    w.tick.push((t) => { rune.material.opacity = 0.65 + Math.sin(t * 1.3 + rune.userData.p) * 0.35; });
    g.position.set(side * rand(5.5, 9), 0, 14 - (i / 14) * L);
    g.rotation.set(0, -side * 0.35, rand(-0.12, 0.12));
    w.group.add(g); items.push(g);
  }
  stream(w, items, L);
  // Northern lights.
  const veil = canvasTexture(256, 64, (x) => {
    const g = x.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(255,255,255,.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; for (let i = 0; i < 256; i += 2) { x.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(i * 0.09) * Math.sin(i * 0.023)); x.fillRect(i, 0, 2, 64); }
  });
  for (let k = 0; k < 2; k++) {
    const geo = new THREE.PlaneGeometry(150, 20, 60, 1);
    const m = add(w.group, geo, basic(k ? accent : '#7fb8a2', { map: veil, side: THREE.DoubleSide, fog: false, opacity: 0.2, ...additive }), 0, 33 + k * 5, -85 - k * 10);
    const base = geo.attributes.position.array.slice();
    w.tick.push((t) => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(base[i * 3] * 0.07 + t * 0.35 + k * 2) * 9); p.needsUpdate = true; });
  }
  particles(w, { n: 420, size: 0.18, color: '#ffffff', fall: 1.1, drift: 1.2 });
  particles(w, { n: 24, size: 0.24, color: '#d9a77c', fall: -0.9, drift: 1.6 });
}

function racing(w) {
  const { accent, accent2, bg } = w.colors;
  w.flow = 17;
  lights(w, mix(accent2, '#ffffff', 0.5), mix(bg, accent, 0.25), accent2, 1);
  terrain(w, { amp: 15, low: mix(bg, accent, 0.28), high: mix(accent, accent2, 0.6), snow: 1.1, valley: 8, sharp: 1.2 });
  const L = 120, items = [];
  const road = add(w.group, new THREE.PlaneGeometry(11, 200), basic('#17171d'), 0, 0, -80);
  road.rotation.x = -Math.PI / 2;
  const flat = (a, b) => new THREE.PlaneGeometry(a, b).rotateX(-Math.PI / 2);
  const dash = flat(0.24, 3.4), kerb = flat(0.7, 2);
  for (let i = 0; i < 20; i++) items.push(add(w.group, dash, basic('#b9bac2'), 0, 0.02, 14 - (i / 20) * L));
  for (let i = 0; i < 60; i++) for (const s of [-1, 1]) items.push(add(w.group, kerb, basic(i % 2 ? mix(accent, bg, 0.25) : '#aeb0b8'), s * 5.6, 0.02, 14 - (i / 60) * L));
  // Festival arches and light posts rushing past.
  const post = new THREE.BoxGeometry(0.16, 3.4, 0.16), beam = new THREE.BoxGeometry(14, 1, 0.5), leg = new THREE.BoxGeometry(0.5, 7.5, 0.5);
  for (let i = 0; i < 24; i++) {
    const g = new THREE.Group(), s = i % 2 ? 1 : -1;
    g.position.set(s * 6.9, 0, 14 - (i / 24) * L);
    add(g, post, basic('#0e0e13'), 0, 1.7, 0);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: accent2, ...additive }));
    lamp.position.y = 3.5; lamp.scale.setScalar(2.4); g.add(lamp);
    w.group.add(g); items.push(g);
  }
  for (const z of [-20, -80]) {
    const g = new THREE.Group();
    const frame = solid(mix(accent, bg, 0.45)); add(g, beam, frame, 0, 7.4, 0); add(g, leg, frame, -7, 3.7, 0); add(g, leg, frame, 7, 3.7, 0);
    g.position.z = z; w.group.add(g); items.push(g);
  }
  stream(w, items, L);
  // The car ahead.
  const car = new THREE.Group(), paint = solid(accent, { emissive: accent, emissiveIntensity: 0.06 }), black = basic('#0a0a0e');
  const shell = new THREE.Shape([[-2.1, 0.3], [-2.1, 0.85], [-1.4, 1.0], [-0.7, 1.45], [0.5, 1.45], [1.2, 0.95], [2.1, 0.75], [2.15, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)));
  add(car, new THREE.ExtrudeGeometry(shell, { depth: 1.8, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 }).translate(0, 0, -0.9).rotateY(Math.PI / 2), paint);
  add(car, new THREE.BoxGeometry(1.5, 0.36, 0.1), black, 0, 1.18, 1.35).rotation.x = -0.75;
  add(car, new THREE.BoxGeometry(2.1, 0.08, 0.45), paint, 0, 1.42, 2.05);
  const wheel = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 14).rotateZ(Math.PI / 2);
  for (const x of [-0.95, 0.95]) for (const z of [-1.35, 1.35]) add(car, wheel, black, x, 0.38, z);
  for (const x of [-0.65, 0.65]) {
    add(car, new THREE.BoxGeometry(0.5, 0.13, 0.08), basic('#c4545b'), x, 0.8, 2.2);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: '#c4545b', ...additive }));
    s.position.set(x, 0.8, 2.3); s.scale.setScalar(1.7); car.add(s);
  }
  w.group.add(car);
  w.tick.push((t) => {
    car.position.set(-1.7 + Math.sin(t * 0.45) * 1.1, Math.sin(t * 19) * 0.012, -0.6 + Math.sin(t * 0.3) * 0.8);
    car.rotation.set(0, -Math.cos(t * 0.45) * 0.07, Math.cos(t * 0.45) * 0.025);
  });
  sun(w, accent2, -8, 13, 75); sun(w, '#ffffff', -8, 13, 20);
  particles(w, { n: 160, size: 0.14, color: accent2, fall: 0.2 });
}

function space(w) {
  const { accent, accent2, bg } = w.colors;
  w.flow = 2.2; w.ground = false;
  lights(w, mix(accent, '#ffffff', 0.4), bg, '#ffffff', 0.7);
  const skin = canvasTexture(256, 128, (x) => {
    x.fillStyle = mix(accent, bg, 0.35).getStyle(); x.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 90; i++) { x.fillStyle = mix(accent, accent2, Math.random()).getStyle(); x.globalAlpha = rand(0.05, 0.3); x.fillRect(0, rand(128), 256, rand(1, 9)); }
  });
  const planet = add(w.group, new THREE.SphereGeometry(13, 48, 32), new THREE.MeshLambertMaterial({ map: skin, fog: false }), 20, 13, -48);
  const ring = add(w.group, new THREE.RingGeometry(17, 25, 80), basic(accent2, { side: THREE.DoubleSide, opacity: 0.32, transparent: true, fog: false, depthWrite: false }), 20, 13, -48);
  ring.rotation.set(1.25, 0.25, 0);
  const rock = new THREE.DodecahedronGeometry(1, 0), mat = solid(mix(accent, '#6a6a72', 0.75)), rocks = [];
  for (let i = 0; i < 46; i++) {
    const m = add(w.group, rock, mat, pick([-1, 1]) * rand(5, 26), rand(-6, 14), 14 - rand(90));
    m.scale.set(rand(0.3, 2), rand(0.3, 1.5), rand(0.3, 2)); m.userData.r = rand(-0.5, 0.5); rocks.push(m);
  }
  stream(w, rocks, 90);
  w.tick.push((t, dt) => { planet.rotation.y += dt * 0.03; for (const m of rocks) { m.rotation.x += m.userData.r * dt; m.rotation.y += m.userData.r * dt; } });
  particles(w, { n: 900, size: 0.22, color: '#ffffff', fall: 0, drift: 0.05, box: [90, 46, 100] });
}

function fantasy(w) {
  const { accent, accent2, bg } = w.colors;
  w.flow = 1.4;
  lights(w, mix(accent, '#ffffff', 0.5), bg, accent, 0.9);
  terrain(w, { amp: 15, low: mix(bg, accent2, 0.16), high: mix(accent2, accent, 0.5), snow: 1.5, valley: 7 });
  // Broken colonnade.
  const stone = solid(mix('#8e8778', accent, 0.2)), items = [], L = 100;
  const drum = new THREE.CylinderGeometry(0.8, 0.86, 1.6, 9), cap = new THREE.BoxGeometry(2.4, 0.5, 2.4);
  for (let i = 0; i < 20; i++) {
    const g = new THREE.Group(), n = Math.floor(rand(1, 6));
    add(g, cap, stone, 0, 0.25, 0);
    for (let k = 0; k < n; k++) add(g, drum, stone, rand(-0.06, 0.06), 1.3 + k * 1.58, rand(-0.06, 0.06)).rotation.y = rand(TAU);
    if (n > 4) add(g, cap, stone, 0, 0.7 + n * 1.58, 0);
    g.position.set((i % 2 ? 1 : -1) * 7.4, 0, 14 - (i / 20) * L);
    w.group.add(g); items.push(g);
  }
  // Floating crystals.
  const gem = new THREE.OctahedronGeometry(0.7);
  for (let i = 0; i < 9; i++) {
    const m = add(w.group, gem, solid(accent, { emissive: accent, emissiveIntensity: 0.16 }), rand(-11, 11), rand(5, 9), 14 - rand(L));
    m.scale.y = 1.9; const y = m.position.y, p = rand(TAU);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: accent, opacity: 0.6, ...additive })); s.scale.setScalar(5); m.add(s);
    w.tick.push((t) => { m.rotation.y = t * 0.6 + p; m.position.y = y + Math.sin(t * 0.8 + p) * 0.7; });
    items.push(m);
  }
  stream(w, items, L);
  sun(w, accent, 6, 17, 80);
  particles(w, { n: 320, size: 0.24, color: accent, fall: -0.35, drift: 1 });
}

function horror(w) {
  const { accent, bg } = w.colors;
  w.flow = 1.2; w.fog = 1.7;
  lights(w, '#93a29c', '#050606', '#aebdb6', 0.45);
  const mud = add(w.group, new THREE.PlaneGeometry(160, 180), basic(mix(bg, '#000000', 0.35)), 0, -0.02, -60); mud.rotation.x = -Math.PI / 2;
  const bark = basic('#050707'), trunk = new THREE.CylinderGeometry(0.16, 0.42, 17, 6), twig = new THREE.CylinderGeometry(0.03, 0.1, 3.6, 4).translate(0, 1.8, 0);
  const items = [], L = 80;
  for (let i = 0; i < 80; i++) {
    const g = new THREE.Group();
    add(g, trunk, bark, 0, 8, 0);
    for (let k = 0; k < 5; k++) add(g, twig, bark, 0, rand(4, 12), 0).rotation.set(0, rand(TAU), rand(0.7, 1.5), 'YXZ');
    g.position.set(pick([-1, 1]) * (3.6 + rand(1) ** 1.6 * 26), 0, 14 - rand(L)); g.rotation.z = rand(-0.07, 0.07);
    w.group.add(g); items.push(g);
  }
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: '#9fb0aa', opacity: 0.13, transparent: true, depthWrite: false }));
    s.position.set(rand(-20, 20), rand(0.5, 3), 14 - rand(L)); s.scale.set(rand(18, 32), rand(5, 9), 1); s.userData.speed = 1.3; w.group.add(s); items.push(s);
  }
  // A failing light deep in the trees.
  const eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.glow, color: accent, fog: false, ...additive }));
  eye.position.set(3, 4, -30); eye.scale.setScalar(20); w.group.add(eye);
  w.tick.push((t) => { eye.material.opacity = 0.42 + Math.sin(t * 1.1) * 0.1 + Math.sin(t * 2.7) * 0.07; });
  stream(w, items, L);
  particles(w, { n: 220, size: 0.11, color: '#b9c2be', fall: 0.45, glow: false });
}

function arcade(w) {
  const { accent, accent2, bg } = w.colors;
  w.flow = 2.4;
  lights(w, '#dfe3f2', mix(bg, accent, 0.25), '#f3ead8', 0.8);
  terrain(w, { amp: 7, low: mix(accent2, bg, 0.45), high: accent2, snow: 1, valley: 5, sharp: 0.8 });
  const shapes = [new THREE.BoxGeometry(1.5, 1.5, 1.5), new THREE.SphereGeometry(0.95, 20, 14), new THREE.TorusGeometry(0.85, 0.32, 12, 26), new THREE.ConeGeometry(0.95, 1.7, 5), new THREE.CylinderGeometry(0.9, 0.9, 0.2, 24).rotateX(Math.PI / 2)];
  const paints = [accent, accent2, '#c9ccd8', mix(accent, accent2, 0.5)].map((c) => mix(c, bg, 0.18)).map((c) => new THREE.MeshLambertMaterial({ color: c }));
  const items = [], L = 90;
  for (let i = 0; i < 24; i++) {
    const m = add(w.group, pick(shapes), pick(paints), pick([-1, 1]) * rand(3.6, 17), rand(1.5, 11), 14 - (i / 24) * L), y = m.position.y, p = rand(TAU);
    m.scale.setScalar(rand(0.7, 1.7));
    w.tick.push((t, dt) => { m.rotation.x += dt * 0.35; m.rotation.y += dt * 0.6; m.position.y = y + Math.sin(t * 1.2 + p) * 0.6; });
    items.push(m);
  }
  stream(w, items, L);
  sun(w, accent, -10, 15, 65);
  particles(w, { n: 120, size: 0.2, color: '#ffffff', fall: 0.4 });
}

const WORLDS = { city: (w) => city(w, 'dusk'), neon: (w) => city(w, 'neon'), war: (w) => city(w, 'ruin'), voxel, norse, racing, space, fantasy, horror, arcade };

/* ---------- engine ---------- */
/** Returns null when the browser can't do WebGL; the page then uses the artwork alone. */
export function createWorld(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 170);
  const glow = glowTexture();
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  let ratio = Math.min(devicePixelRatio, 1.5);
  let world = null, moving = true, frame = 0, time = 0, before = 0, warp = 0, slow = 0;

  function resize() {
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    if (!moving) draw(0);
  }

  function clear() {
    if (!world) return;
    scene.remove(world.group);
    const seen = new Set();
    world.group.traverse((o) => {
      for (const x of [o.geometry, ...[o.material].flat()]) {
        if (!x || seen.has(x)) continue;
        seen.add(x);
        if (x.map && x.map !== glow) x.map.dispose();
        x.dispose();
      }
      if (o.isInstancedMesh) o.dispose();
    });
    world = null;
  }

  function draw(dt) {
    if (!world) return;
    time += dt;
    warp = Math.max(0, warp - dt * 0.95);
    const push = warp * warp;
    mouse.sx += (mouse.x - mouse.sx) * Math.min(1, dt * 3);
    mouse.sy += (mouse.y - mouse.sy) * Math.min(1, dt * 3);
    for (const f of world.tick) f(time, dt, world.flow * 0.6 * (1 + push * 2) + push * 4);
    camera.fov = (camera.aspect < 1 ? 72 : 58) + push * 9;
    if (world.orbit) {
      const a = time * 0.06 + mouse.sx * 0.25, r = 21 - push * 2;
      camera.position.set(Math.sin(a) * r, 13.5 - mouse.sy * 2, Math.cos(a) * r);
      camera.lookAt(0, 6, 0);
    } else {
      camera.position.set(mouse.sx * 1.6 + Math.sin(time * 0.21) * 0.4, 3.1 - mouse.sy * 0.9 + Math.sin(time * 0.33) * 0.16, 9);
      camera.lookAt(mouse.sx * 3, 5.2 - mouse.sy, -30);
      camera.rotateZ(push * 0.015);
    }
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  function loop(now) {
    frame = requestAnimationFrame(loop);
    const ms = now - before;
    before = now;
    // On slower PCs, lower the resolution until it runs smoothly.
    slow = ms > 32 && ms < 500 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 45 && ratio > 0.6) { ratio = Math.max(0.6, ratio * 0.75); slow = 0; resize(); }
    draw(Math.min(ms / 1000, 0.05));
  }

  function run() {
    cancelAnimationFrame(frame);
    if (moving && !document.hidden) { before = performance.now(); frame = requestAnimationFrame(loop); } else draw(0);
  }

  addEventListener('resize', resize);
  addEventListener('pointermove', (e) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  document.addEventListener('visibilitychange', run);
  resize();
  run();

  return {
    enter(theme) {
      clear();
      world = { group: new THREE.Group(), tick: [], colors: theme, glow, flow: 1, fog: 1, orbit: false };
      WORLDS[theme.kind](world);
      scene.add(world.group);
      scene.fog = theme.kind === 'voxel' ? new THREE.Fog('#4d6176', 24, 60) : new THREE.Fog(theme.bg, 14 / world.fog, 96 / world.fog);
      if (!moving) { time += 3; draw(0); }
    },
    warp() { if (moving) warp = 1; },
    setMoving(on) { moving = on; run(); },
  };
}
