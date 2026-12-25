import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../lib/db.mjs';
import { createRequirements, parseRequirements } from '../lib/requirements.mjs';
import { cpuGuess, cpuNeed, cpuScore, GPU_NAMES, gpuName, gpuNeed, gpuScore, needsOf, rate, runs } from '../public/pc.js';
import { select } from '../public/pricing.js';

test('the graphics card is read from what browsers report', () => {
  const names = {
    'ANGLE (Intel, Intel(R) HD Graphics 520 (0x00001916) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'Intel HD Graphics 520',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'NVIDIA GeForce RTX 3060',
    'ANGLE (AMD, AMD Radeon RX 6600 XT (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'AMD Radeon RX 6600 XT',
    'ANGLE (NVIDIA Corporation, NVIDIA GeForce GTX 1650/PCIe/SSE2, OpenGL 4.5.0)': 'NVIDIA GeForce GTX 1650',
    'NVIDIA GeForce GTX 980, or similar': 'NVIDIA GeForce GTX 980',
    'ANGLE (Intel, Intel(R) HD Graphics 400 Direct3D11 vs_5_0 ps_5_0), or similar': 'Intel HD Graphics 400',
  };
  for (const [given, name] of Object.entries(names)) { assert.equal(gpuName(given), name); assert.ok(gpuScore(name) > 0, name); }
  assert.equal(gpuScore('Google SwiftShader'), null);
  assert.equal(gpuScore(gpuName('')), null);
});

test('every card that is offered is recognised, and faster cards score higher', () => {
  for (const n of GPU_NAMES) assert.ok(gpuScore(n) > 0, n);
  const rising = (list, score) => list.reduce((a, b) => { assert.ok(score(a) < score(b), `${a} < ${b}`); return b; });
  rising(['Intel HD Graphics 520', 'GT 1030', 'GTX 750 Ti', 'GTX 1050 Ti', 'GTX 1650', 'GTX 1060', 'RTX 2060', 'RTX 3060', 'RTX 3060 Ti', 'RTX 4070', 'RTX 4090'], gpuScore);
  rising(['Radeon HD 4850', 'Radeon HD 7850', 'RX 570', 'RX 580', 'RX 6600', 'RX 6700 XT', 'RX 7900 XTX'], gpuScore);
  rising(['Core 2 Duo E8400', 'i3-2100', 'i5-6300U', 'i5-6500', 'i5-8400', 'i7-9700K', 'i5-12400F', 'i7-13700K'], cpuScore);
  rising(['FX-6300', 'Ryzen 5 1600', 'Ryzen 5 3600', 'Ryzen 5 5600X', 'Ryzen 7 7800X3D'], cpuScore);
  // The same number means something else from another maker.
  assert.notEqual(gpuScore('GTX 480'), gpuScore('RX 480'));
  assert.notEqual(gpuScore('Intel HD 4600'), gpuScore('Radeon HD 4600'));
  assert.ok(gpuScore('RTX 3060 Laptop GPU') < gpuScore('RTX 3060'));
});

test('requirements: any of the cards named is enough, and vague wishes get a careful guess', () => {
  assert.equal(gpuNeed('NVIDIA® GeForce® GTX 1060 6GB / AMD Radeon™ RX 580'), Math.min(gpuScore('GTX 1060'), gpuScore('RX 580')));
  assert.equal(cpuNeed('AMD Ryzen 5 2600X / Intel i7‑6850K / i5‑10400'), cpuScore('i7-6850K'));
  assert.ok(gpuNeed('512 MB VRAM') < gpuNeed('2 GB VRAM') && gpuNeed('2 GB VRAM') < gpuNeed('8 GB VRAM'));
  assert.ok(gpuNeed('Any DirectX 11 compatible card') < 500);
  assert.equal(gpuNeed(undefined), null);
  assert.equal(cpuNeed(''), null);
});

const HTML = (gpu, cpu, ram, disk) => `<strong>Minimum:</strong><br><ul class="bb_ul"><li>Requires a 64-bit processor and operating system<br></li><li><strong>OS:</strong> Windows 10<br></li><li><strong>Processor:</strong> ${cpu}<br></li><li><strong>Memory:</strong> ${ram} RAM<br></li><li><strong>Graphics:</strong> ${gpu}<br></li><li><strong>Storage:</strong> ${disk} available space</li></ul>`;
const GAME = { pc_requirements: { minimum: HTML('GTX 1060', 'Intel&reg; Core&trade; i5-8400', '8 GB', '60 GB'), recommended: HTML('RTX 3060', 'i7-10700', '16 GB', '60 GB') } };

test('Steam’s texts are read part by part', () => {
  const r = parseRequirements(GAME);
  assert.deepEqual(r.min, { gpu: 'GTX 1060', cpu: 'Intel Core i5-8400', ram: 8, disk: 60 });
  assert.equal(r.rec.ram, 16);
  assert.equal(parseRequirements({ pc_requirements: { minimum: HTML('x', 'y', '512 MB', '1 TB') } }).min.ram, 0.5);
  assert.equal(parseRequirements({ pc_requirements: [] }), null);
  assert.equal(parseRequirements(undefined), null);
});

test('smooth needs the recommended specs, low the minimum, and the weak part is named', () => {
  const needs = needsOf(parseRequirements(GAME)), pc = (gpu, cpu, ram) => ({ gpu: gpuScore(gpu), cpu: cpuScore(cpu), ram });
  assert.deepEqual(rate(pc('RTX 3060', 'Ryzen 5 5600', 16), needs), { level: 'smooth', short: [] });
  assert.deepEqual(rate(pc('GTX 1660', 'Ryzen 5 5600', 16), needs), { level: 'low', short: ['gpu'] });
  assert.deepEqual(rate(pc('RTX 3060', 'Ryzen 5 5600', 8), needs), { level: 'low', short: ['ram'] });
  assert.deepEqual(rate(pc('Intel HD 520', 'i5-6300U', 4), needs), { level: 'no', short: ['gpu', 'cpu', 'ram'] });
  // What isn't known is never held against the PC, but without a graphics card nothing is promised.
  assert.equal(rate({ gpu: 20000, cpu: null, ram: null }, needs).level, 'smooth');
  assert.equal(rate({ gpu: null, cpu: 9000, ram: 16 }, needs).level, null);
  assert.equal(rate(null, needs).level, null);
  assert.equal(rate(pc('RTX 3060', 'Ryzen 5 5600', 16), null).level, null);
  assert.equal(runs('smooth', pc('GTX 1660', 'Ryzen 5 5600', 16), needs), false);
  assert.equal(runs('low', pc('GTX 1660', 'Ryzen 5 5600', 16), needs), true);
});

test('big games that say little about their needs get no easy promise', () => {
  const pc = { gpu: gpuScore('Intel HD 520'), cpu: 3300, ram: 16, guess: true };
  assert.equal(rate(pc, needsOf({ min: { gpu: '1 GB, DirectX 11', disk: 85 } })).level, 'low');
  assert.equal(rate(pc, needsOf({ min: { gpu: '1 GB, DirectX 11', disk: 1 } })).level, 'smooth');
  assert.equal(rate(pc, needsOf({ min: { gpu: 'Any DirectX 11 card' }, rec: { gpu: 'RTX 2060' } })).level, 'no');
});

test('the processor is guessed from its threads and built-in graphics', () => {
  assert.ok(cpuGuess(4, 'Intel(R) HD Graphics 520') < cpuGuess(4, 'NVIDIA GeForce GTX 1060'));
  assert.ok(cpuGuess(8) < cpuGuess(16));
  assert.equal(cpuGuess(null), null);
});

test('the filter keeps only games that run', () => {
  const g = (id) => ({ id, name: id, genres: [], popularity: 1, offers: { steam: { status: 'ok', price: 1, original: 1, live: true } } });
  assert.deepEqual(select([g('a'), g('b')], { fits: (x) => x.id === 'b' }).map((x) => x.game.id), ['b']);
});

test('new games are looked up once and remembered; a busy Steam is asked again', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const db = openDb(':memory:'), asked = [];
  let answer = null;
  const make = () => createRequirements({ db, known: { 1: null }, fetch: async (id) => { asked.push(id); if (!answer) throw new Error('busy'); return { [id]: { data: answer } }; } });
  const r = make(), g = { name: 'G', offers: { steam: { refs: ['7'] } } };
  assert.equal(r.row({ appid: 1 }), null);
  assert.equal(r.row(g), undefined);
  assert.equal(r.needs(g), null);
  await r.load(g);
  assert.equal(r.row(g), undefined);
  answer = GAME;
  await Promise.all([r.load(g), r.load(g)]);
  assert.equal(r.row(g).min.gpu, 'GTX 1060');
  assert.ok(r.needs(g).min.gpu > 0);
  await r.fill([g, { offers: {} }], Infinity, { pause: 0 });
  assert.deepEqual(asked, ['7', '7']);
  assert.equal(make().row(g).min.gpu, 'GTX 1060');
  assert.equal(r.row({ offers: { playstation: { refs: ['x'] } } }), null);
});
