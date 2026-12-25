// Will a game run on this PC? Shared by the page, the server and the tests, so that they always agree.
// Scores are rough 3D and processor marks: only good for telling clearly faster parts from clearly slower ones.

const list = (s) => s.trim().split(/\s*,\s*/).map((x) => { const i = x.lastIndexOf(' '); return [x.slice(0, i), Number(x.slice(i + 1))]; });
const NVIDIA = list(`RTX 5090 39000, RTX 5080 36000, RTX 5070 Ti 32500, RTX 5070 28700, RTX 5060 Ti 22800, RTX 5060 20800, RTX 5050 17000,
  RTX 4090 38000, RTX 4080 Super 34300, RTX 4080 34200, RTX 4070 Ti Super 32000, RTX 4070 Ti 31600, RTX 4070 Super 30000, RTX 4070 26900, RTX 4060 Ti 22600, RTX 4060 19600, RTX 4050 14500,
  RTX 3090 Ti 29500, RTX 3090 26700, RTX 3080 Ti 27000, RTX 3080 25000, RTX 3070 Ti 23600, RTX 3070 22300, RTX 3060 Ti 20400, RTX 3060 17000, RTX 3050 Ti 12800, RTX 3050 12500,
  RTX 2080 Ti 21700, RTX 2080 Super 19500, RTX 2080 18700, RTX 2070 Super 18100, RTX 2070 16100, RTX 2060 Super 16500, RTX 2060 14100, RTX 2050 8000,
  GTX 1660 Ti 12800, GTX 1660 Super 12700, GTX 1660 11700, GTX 1650 Super 10000, GTX 1650 Ti 8000, GTX 1650 7800, GTX 1630 4700,
  GTX 1080 Ti 18500, GTX 1080 15500, GTX 1070 Ti 14600, GTX 1070 13500, GTX 1060 10000, GTX 1050 Ti 6300, GTX 1050 5000, GT 1030 2500, GT 1010 1500,
  MX 110 1000, MX 130 1300, MX 150 2200, MX 230 1900, MX 250 2500, MX 330 2600, MX 350 3000, MX 450 3700, MX 550 4700, MX 570 6000,
  GTX 980 Ti 13900, GTX 980M 8100, GTX 980 11200, GTX 970M 5800, GTX 970 9700, GTX 965M 4600, GTX 960M 3500, GTX 960 6000, GTX 950M 2600, GTX 950 5300, GT 945M 1700, GT 940MX 1600, GT 940M 1300, GT 930MX 1200, GT 930M 1000, GT 920MX 1000, GT 920M 800, GT 910M 650,
  GTX 780 Ti 9300, GTX 780M 4500, GTX 780 8000, GTX 770M 3500, GTX 770 6100, GTX 765M 2700, GTX 760M 2400, GTX 760 4800, GTX 750 Ti 3900, GT 750M 1500, GTX 750 3400, GTX 745 2100, GT 740M 1100, GT 740 1400, GT 730 800, GT 720 650, GT 710 620,
  GTX 690 6500, GTX 680 5500, GTX 675M 2300, GTX 670 5300, GTX 660 Ti 4700, GTX 660M 1700, GTX 660 4000, GTX 650 Ti 2600, GT 650M 1400, GTX 650 1800, GT 645 1500, GT 640M 1000, GT 640 1200, GT 635 750, GT 630 750, GT 620 400, GT 610 330,
  GTX 590 4800, GTX 580 4500, GTX 570 4000, GTX 560 Ti 3100, GTX 560 2600, GTX 550 Ti 1700, GTX 550 1600, GT 545 1000, GT 540M 600, GT 530 550, GT 520 300,
  GTX 480 4000, GTX 470 3300, GTX 465 2600, GTX 460 2400, GTS 450 1500, GT 440 700, GT 430 600, GT 420 400,
  GTX 295 1500, GTX 285 1300, GTX 280 1200, GTX 275 1150, GTX 260 1000, GTS 250 750, GT 240 450, GT 230 350, GT 220 280, 210 130,
  9800 700, 9600 500, 9500 250, 9400 130, 9300 110, 8800 600, 8600 220, 8500 130, 8400 90, 8300 80, 7950 300, 7900 280, 7800 230, 7600 150, 7300 70, 6800 180, 6600 100, 6200 40`);
const RADEON = list(`RX 9070 XT 27000, RX 9070 25500, RX 9060 XT 19500, RX 7900 XTX 31200, RX 7900 XT 28700, RX 7900 GRE 26500, RX 7800 XT 24500, RX 7700 XT 21500, RX 7600 XT 17000, RX 7600 16600,
  RX 6950 XT 28500, RX 6900 XT 27000, RX 6800 XT 25500, RX 6800 22300, RX 6750 XT 20500, RX 6700 XT 19800, RX 6700 17800, RX 6650 XT 17500, RX 6600 XT 16200, RX 6600 14900, RX 6500 XT 9600, RX 6500 9000, RX 6400 7600,
  RX 5700 XT 17000, RX 5700 14800, RX 5600 XT 13800, RX 5600 13000, RX 5500 XT 9100, RX 5500 8700, RX 5300 7000, RX Vega 64 14700, RX Vega 56 13300, RX 590 9400, RX 580 8900, RX 570 7000, RX 560 3800, RX 550 2700, RX 480 8600, RX 470 7900, RX 460 4200,
  R9 Fury 9300, R9 Nano 8700, R9 390 8900, R9 380 5800, R9 370 4400, R9 295 9000, R9 290 8300, R9 285 5900, R9 280 5600, R9 270 4500, R7 370 4300, R7 360 3000, R7 265 4000, R7 260 2800, R7 250X 2200, R7 250 1100, R7 240 850, R5 240 500, R5 230 300,
  HD 7990 6500, HD 7970 5700, HD 7950 4800, HD 7870 4300, HD 7850 3700, HD 7790 3000, HD 7770 2100, HD 7750 1600, HD 7730 1200, HD 7700 1700, HD 7800 3800, HD 7900 5000, HD 7570 700, HD 7470 300,
  HD 6990 4000, HD 6970 3400, HD 6950 3100, HD 6900 3100, HD 6870 2700, HD 6850 2300, HD 6800 2300, HD 6790 2000, HD 6770 1700, HD 6750 1300, HD 6700 1300, HD 6670 900, HD 6570 650, HD 6450 250,
  HD 5970 3500, HD 5870 2700, HD 5850 2300, HD 5830 1800, HD 5800 2000, HD 5770 1600, HD 5750 1400, HD 5700 1400, HD 5670 800, HD 5570 500, HD 5550 350, HD 5450 180,
  HD 4890 1400, HD 4870 1200, HD 4850 1000, HD 4830 800, HD 4800 900, HD 4770 900, HD 4670 500, HD 4650 350, HD 4600 350, HD 4550 180, HD 4350 120, HD 4200 90, HD 3870 600, HD 3850 500, HD 3800 500, HD 3650 250, HD 3600 250, HD 3450 90, HD 3200 80, HD 2900 500, HD 2600 200, HD 2400 90,
  X1950 300, X1900 280, X1800 230, X1650 120, X1600 110, X1300 60, X800 120, X700 80, X600 60, 9800 60, 9600 40, 9500 40`);
const INTEL = list(`HD 2000 200, HD 2500 260, HD 3000 340, HD 4000 450, HD 4200 480, HD 4400 550, HD 4600 700, HD 5000 650, HD 5100 800, HD 5200 1200, HD 5300 500, HD 5500 650, HD 5600 850, HD 6000 800, HD 400 250, HD 405 300, HD 500 330, HD 505 400, HD 510 750, HD 515 750, HD 520 900, HD 530 1000, HD 540 1400, HD 550 1500, HD 580 2200,
  HD 600 400, HD 605 470, HD 610 800, HD 615 850, HD 617 900, HD 620 1000, HD 630 1200, HD 640 1900, HD 645 1900, HD 650 1900, HD 655 2000, HD 710 900, HD 730 1500, HD 750 1700, HD 770 2000`);
const ARC = list('A310 5000, A350 5000, A370 5500, A380 6300, A550 8000, A580 12500, A730 11500, A750 13300, A770 14000, B570 14500, B580 16200');
const RADEON_BUILT_IN = list('890M 8000, 880M 7000, 780M 6500, 760M 5200, 740M 3300, 680M 5500, 660M 3600, 610M 800');

const byName = (rows) => new Map(rows.map(([n, s]) => [n.replace(/^(?:RTX|GTX|GTS|GT|MX|RX|R\d|HD) /, '').replace(/ /g, '').toUpperCase(), s]));
const N = byName(NVIDIA), I = new Map(INTEL.map(([n, s]) => [n.slice(3), s])), A = new Map(ARC), B = new Map(RADEON_BUILT_IN);
const R = new Map(RADEON.map(([n, s]) => [n.replace(/ /g, '').toUpperCase(), s]));

const tidy = (t) => String(t ?? '').replace(/[\u2010-\u2015]/g, '-').replace(/[®™©]|\((?:r|tm|c)\)/gi, ' ').replace(/[\s_]+/g, ' ');
/** Every graphics card named in a text, with its score. */
function cards(text) {
  const t = tidy(text), out = [];
  const add = (at, s, more = '') => { if (s) out.push([at, /laptop|max-?q|mobile/i.test(more) ? s * 0.78 : s]); };
  const after = (m) => t.slice(m.index + m[0].length, m.index + m[0].length + 14);
  for (const m of t.matchAll(/\b(?:(RTX|GTX|GTS|GT|MX|GeForce)[ -]*)+(\d{3,4})[ -]?(MX|M\b|Ti ?Super|Super|S\b|Ti\b)?/gi)) {
    const n = m[2], x = (m[3] ?? '').replace(/ /g, '').toUpperCase().replace(/^S$/, 'SUPER');
    // "GTX 900 series" means its smallest card or better.
    const small = { 5000: '5050', 4000: '4050', 3000: '3050', 2000: '2060', 1600: '1650', 1000: '1050', 900: '950', 700: '750', 600: '650', 500: '550', 400: '450', 200: '260', 8000: '8600', 9000: '9600' }[n];
    add(m.index, N.get(n + x) ?? (x === 'M' && N.get(n) ? N.get(n) * 0.55 : N.get(n) ?? N.get(small)), after(m));
  }
  for (const m of t.matchAll(/\b(RX|R[579]|Radeon|ATI|AMD)[ -]*(?:RX|R[579]|Radeon|Pro)?[ -]*(?:(HD|Vega|Fury|Nano)\b[ -]*)?((?:X ?)?\d{2,4})?[ -]?(XTX|XT|GRE|M\b|X\b)?/gi)) {
    const pre = m[0].toUpperCase(), n = (m[3] ?? '').replace(' ', '').toUpperCase(), x = (m[4] ?? '').toUpperCase(), word = (m[2] ?? '').toUpperCase();
    if (word === 'FURY' || word === 'NANO') { add(m.index, R.get(`R9${word}`)); continue; }
    if (word === 'VEGA') { add(m.index, n === '64' || n === '56' ? R.get(`RXVEGA${n}`) : { 3: 900, 6: 1500, 7: 1800, 8: 1700, 9: 1800, 10: 2000, 11: 2200 }[+(n || t.slice(m.index).match(/vega (\d+)/i)?.[1])] ?? 1700); continue; }
    if (!n) continue;
    if (x === 'M' && B.has(`${n}M`)) { add(m.index, B.get(`${n}M`)); continue; }
    const kind = /R9/.test(pre) ? 'R9' : /R7/.test(pre) ? 'R7' : /R5/.test(pre) ? 'R5' : /RX/.test(pre) ? 'RX' : word === 'HD' ? 'HD' : '';
    const s = (k) => R.get(k + n + x) ?? R.get(k + n);
    // Without its letters a number belongs to the family that has it: "Radeon 7850", "AMD 6700 XT".
    add(m.index, (kind ? s(kind) : x === 'XT' ? s('RX') ?? s('') : s('') ?? s('HD') ?? s('RX') ?? s('R9')) * (x === 'M' ? 0.5 : 1), after(m));
  }
  for (const m of t.matchAll(/(radeon|ati|amd)?[ /]*\bHD ?(?:Graphics)?[ -]*(\d{3,4})\b/gi)) {
    if (/(?:radeon|ati|amd)\W*$/i.test(t.slice(Math.max(0, m.index - 8), m.index)) || m[1]) continue; // read above
    add(m.index, /intel|iris/i.test(t.slice(Math.max(0, m.index - 14), m.index + 3)) || !R.has(`HD${m[2]}`) ? I.get(m[2]) : R.get(`HD${m[2]}`));
  }
  for (const m of t.matchAll(/\b(?:U?HD|Iris(?: Plus| Pro)?|Intel) ?(?:Graphics)?[ -]*(\d{3,4})\b/gi)) if (!/^HD/i.test(m[0])) add(m.index, I.get(m[1]));
  for (const m of t.matchAll(/\bArc ?(?:Graphics|Pro)?[ -]*([AB]\d{3})(M\b)?/gi)) add(m.index, A.get(m[1].toUpperCase()), m[2] ? 'mobile' : '');
  if (!out.length) {
    const m = t.match(/iris ?xe|iris plus|iris pro|\barc\b.*graphics|\barc\b.*1[34]0[vt]|\bUHD graphics\b|radeon ?(?:graphics|r[4-7] graphics)|\bintel\b.*\bHD graphics|\bGMA\b/i);
    if (m) add(m.index, /xe/i.test(m[0]) ? 2700 : /plus/i.test(m[0]) ? 1800 : /pro/i.test(m[0]) ? 1200 : /arc/i.test(m[0]) ? 5000 : /UHD/i.test(m[0]) ? 1200 : /radeon/i.test(m[0]) ? (/r[4-7]/i.test(m[0]) ? 700 : 2400) : /GMA/i.test(m[0]) ? 60 : 450);
  }
  return out.sort((a, b) => a[0] - b[0]).map((x) => Math.round(x[1]));
}
/** The score of the graphics card someone has. */
export const gpuScore = (text) => cards(text)[0] ?? null;

/** Does a text name a card, or only wish for something like "1 GB, DirectX 11"? */
const named = (text) => cards(text).length > 0;
/** What a game asks for. Any of the cards named is enough. Loose wishes like "1 GB, DirectX 11" get a careful guess. */
export function gpuNeed(text) {
  const own = cards(text);
  if (own.length) return Math.min(...own);
  const t = tidy(text), mem = [...t.matchAll(/(\d+(?:[.,]\d+)?) ?(MB|GB|Go|Mo)\b/gi)].map((m) => Number(m[1].replace(',', '.')) * (/^M/i.test(m[2]) ? 1 : 1024));
  if (mem.length) { const m = Math.min(...mem); return m <= 128 ? 60 : m <= 256 ? 130 : m <= 512 ? 260 : m <= 1024 ? 450 : m <= 2048 ? 850 : m <= 3072 ? 2500 : m <= 4096 ? 4500 : m <= 6144 ? 9000 : m <= 8192 ? 12000 : 17000; }
  if (/integrated|on-?board|\bany\b|built-?in|basic|low|minimal|intel/i.test(t)) return 200;
  if (/direct ?x|\bdx\b|d3d|open ?gl|vulkan|shader|webgl|compatible|capable|dedicated|discrete|\bcard\b|graphics|\bgpu\b|video/i.test(t)) return /(?:direct ?x|dx|d3d) ?(?:version )?12|vulkan/i.test(t) ? 700 : /dedicated|discrete/i.test(t) ? 700 : /(?:direct ?x|dx|d3d) ?(?:version )?1[01]|gl ?[34]|model [45]/i.test(t) ? 350 : 150;
  return null;
}

/* Desktop processors by family and generation. */
const CORE = { 3: { 1: 1900, 2: 2100, 3: 2500, 4: 3400, 5: 3600, 6: 4300, 7: 4500, 8: 6100, 9: 6800, 10: 8800, 11: 9500, 12: 14300, 13: 14800, 14: 15500 }, 5: { 1: 2500, 2: 4100, 3: 4700, 4: 5300, 5: 5600, 6: 6100, 7: 6700, 8: 9200, 9: 9600, 10: 12500, 11: 17000, 12: 19500, 13: 25500, 14: 26500 }, 7: { 1: 3000, 2: 5400, 3: 6400, 4: 7100, 5: 7600, 6: 9000, 7: 9700, 8: 13000, 9: 14500, 10: 17500, 11: 20800, 12: 31000, 13: 38000, 14: 41000 }, 9: { 7: 15000, 8: 17000, 9: 18500, 10: 21000, 11: 24000, 12: 40000, 13: 53000, 14: 55000 } };
const RYZEN = { 3: { 1: 6900, 2: 7300, 3: 11500, 4: 11000, 5: 13000, 7: 14000, 8: 14000 }, 5: { 1: 12300, 2: 13200, 3: 17800, 4: 16000, 5: 21500, 7: 28000, 8: 25000, 9: 30000 }, 7: { 1: 15000, 2: 17000, 3: 22800, 4: 20000, 5: 26500, 7: 35500, 8: 31000, 9: 37500 }, 9: { 3: 33000, 5: 42000, 6: 30000, 7: 58000, 8: 32000, 9: 62000 } };
function chips(text) {
  const t = tidy(text), out = [], add = (m, s) => { if (s) out.push([m.index, s]); };
  const mobile = (x, gen) => (/Y/i.test(x) ? 0.4 : /U|G\d|P/i.test(x) ? (gen < 8 ? 0.53 : gen >= 12 ? 0.68 : 0.62) : /H|Q|M/i.test(x) ? 0.85 : /K/i.test(x) ? 1.07 : 1);
  for (const m of t.matchAll(/\bi([3579])[ -]*(?:core )?(?:[- ]*(\d{3,5})[ -]?([A-Z]{1,2}\d?\b)?)?/gi)) {
    const d = m[2], x = m[3] ?? '';
    if (!d || d === '000') { add(m, { 3: 2400, 5: 4100, 7: 5500, 9: 18500 }[m[1]]); continue; }
    const gen = d.length === 3 ? 1 : d.length === 5 || (d[0] === '1' && /^1[0-4]/.test(d)) ? Number(d.slice(0, 2)) : Number(d[0]);
    add(m, Math.round((CORE[m[1]][gen] ?? CORE[m[1]][4] ?? 18500) * mobile(x, gen)));
  }
  for (const m of t.matchAll(/\bCore (?:Ultra )?([3579]) (?:Processor )?(\d{3})([A-Z]{1,2})?\b/gi)) add(m, Math.round({ 3: 14000, 5: 25000, 7: 33000, 9: 45000 }[m[1]] * (/U|V/i.test(m[3] ?? '') ? 0.62 : /H/i.test(m[3] ?? '') ? 0.88 : 1)));
  for (const m of t.matchAll(/\bRyzen ?(?:AI )?(?:R)?([3579])?(?:[ -]*(?:Pro )?(\d{4})[ -]?([A-Z]{1,3}\b)?)?/gi)) {
    if (!m[2]) { add(m, { 3: 6900, 5: 12300, 7: 15000, 9: 33000 }[m[1]] ?? 6900); continue; }
    const gen = Number(m[2][0]), tier = m[1] ?? (Number(m[2][1]) >= 9 ? 9 : Number(m[2][1]) >= 7 ? 7 : Number(m[2][1]) >= 4 ? 5 : 3), x = m[3] ?? '';
    add(m, Math.round((RYZEN[tier][gen] ?? RYZEN[tier][5]) * (tier == 5 && Number(m[2][1]) < 6 && gen < 5 ? 0.7 : 1) * (/U/i.test(x) ? (gen < 4 ? 0.4 : 0.68) : /H/i.test(x) ? 0.88 : /G/i.test(x) ? 0.85 : 1)));
  }
  for (const [re, s] of [[/\bFX[ -]*(\d)\d{3}|\bFX\b/gi, (m) => ({ 4: 2900, 6: 4200, 8: 5900, 9: 6800 })[m[1]] ?? 2900], [/\bPhenom(?: II| 2)?(?: X(\d))?/gi, (m) => (m[1] === '6' ? 3700 : m[1] === '2' ? 1400 : 2400)], [/\bAthlon (?:3000G|200GE|2[24]0GE)/gi, () => 4300], [/\bAthlon\b(?: II| 64)?(?: X(\d))?/gi, (m) => (m[1] === '4' ? 2300 : m[1] ? 900 : 600)], [/\bThreadripper/gi, () => 35000],
    [/\bCore ?(?:2|two) ?Quad|\bQ[689]\d{3}\b/gi, () => 2000], [/\bCore ?(?:2|two)(?: ?Duo)?\b(?! ?Quad)|\bE[4678]\d{3}\b/gi, () => 1000], [/\bPentium (?:4|IV|III|D)\b/gi, () => 300], [/\bPentium(?! (?:4|IV|III|D)\b)/gi, () => 1300], [/\bCeleron|\bAtom\b/gi, () => 800], [/\bXeon/gi, () => 6000], [/\bA(4|6|8|10|12)[ -]\d{4}/gi, (m) => ({ 4: 1100, 6: 1600, 8: 2700, 10: 3000, 12: 3500 })[m[1]]], [/\bN(?:95|97|100|200)\b/gi, () => 5400]]) for (const m of t.matchAll(re)) add(m, s(m));
  return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
export const cpuScore = (text) => chips(text)[0] ?? null;
export function cpuNeed(text) {
  const own = chips(text);
  if (own.length) return Math.min(...own);
  const t = tidy(text), n = /\b(?:dual|two|2|duo)[ -]*(?:x ?)?(?:core|cpu)/i.test(t) ? 2 : /\b(?:quad|four|4)[ -]*(?:x ?)?core/i.test(t) ? 4 : /\b(?:hexa|six|6)[ -]*core/i.test(t) ? 6 : /\b(?:octa|eight|8)[ -]*core/i.test(t) ? 8 : 0;
  const ghz = Number(t.match(/(\d(?:[.,]\d+)?) ?\+? ?GHz/i)?.[1]?.replace(',', '.')) || 0;
  if (!n && !ghz) return /processor|cpu|intel|amd|\bany\b|64[ -]?bit|x64/i.test(t) ? 500 : null;
  return Math.round({ 0: 450, 2: 550, 4: 1150, 6: 2600, 8: 3600 }[n] * Math.min(ghz || 2.4, 4));
}

/** What the parts of a game's requirements come to. row is what lib/requirements.mjs keeps for a game. */
export function needsOf(row) {
  if (!row) return null;
  const side = (r) => ({ gpu: gpuNeed(r.gpu), cpu: cpuNeed(r.cpu), ram: r.ram ?? null });
  const min = side(row.min ?? {}), rec = side(row.rec ?? {});
  if (min.gpu == null && rec.gpu == null) return null; // nothing to go by
  // A vague minimum ("any DirectX 11 card") next to a strong recommendation is too good to be true.
  if (min.gpu != null && rec.gpu != null && !named(row.min?.gpu) && named(row.rec?.gpu)) min.gpu = Math.max(min.gpu, Math.round(rec.gpu * 0.1));
  // Big games that say little about what they need get no easy promise of smooth play.
  const most = (row.min?.disk ?? 0) >= 15 ? 4 : 1.6;
  // Without a recommendation, "smooth" asks for clearly more than the minimum. A recommendation is never below the minimum.
  const up = (k, by) => (rec[k] == null ? (min[k] == null ? null : min[k] * by) : Math.max(rec[k], min[k] ?? 0));
  return { min: { gpu: min.gpu ?? rec.gpu, cpu: min.cpu ?? rec.cpu, ram: min.ram ?? rec.ram }, rec: { gpu: up('gpu', most), cpu: up('cpu', 1.3), ram: up('ram', 1) } };
}

/** Marks differ from test to test, so a part that comes close is good enough. A guessed processor gets more room. */
const ROOM = { gpu: 0.9, cpu: 0.8, ram: 0.9 };
const enough = (pc, need, k) => pc[k] == null || need[k] == null || pc[k] >= need[k] * (k === 'cpu' && pc.guess ? 0.6 : ROOM[k]);
/**
 * pc is { gpu, cpu, ram, guess }: two scores, gigabytes, and whether the processor is only a guess.
 * Returns { level, short }: level is 'smooth' (meets the recommended specs), 'low' (only the minimum), 'no', or null when it can't be told,
 * and short names the parts that keep it from the next level.
 */
export function rate(pc, needs) {
  if (!needs || pc?.gpu == null) return { level: null, short: [] };
  const lacks = (side) => ['gpu', 'cpu', 'ram'].filter((k) => !enough(pc, needs[side], k));
  const min = lacks('min'), rec = lacks('rec');
  return min.length ? { level: 'no', short: min } : { level: rec.length ? 'low' : 'smooth', short: rec };
}
/** "smooth" shows only games that run smoothly, "low" also the ones that need low settings. */
export const RUNS = { smooth: 'Runs smoothly', low: 'Runs, also on low settings' };
export const runs = (want, pc, needs) => { const { level } = rate(pc, needs); return level === 'smooth' || (want === 'low' && level === 'low'); };

/** The names offered while typing a graphics card. */
export const GPU_NAMES = [...NVIDIA.filter(([n]) => /^(?:RTX|GTX|GT|MX) /.test(n)).map(([n]) => `NVIDIA GeForce ${n}`), ...RADEON.filter(([n]) => /^(?:RX|R[579]|HD [67])/.test(n)).map(([n]) => `AMD Radeon ${n}`), ...RADEON_BUILT_IN.map(([n]) => `AMD Radeon ${n}`), ...ARC.map(([n]) => `Intel Arc ${n}`), 'Intel Iris Xe Graphics', ...INTEL.map(([n, s]) => `Intel ${Number(n.slice(3)) >= 600 && Number(n.slice(3)) < 1000 ? 'U' : ''}${n.replace(' ', ' Graphics ')}`)];

/** What a browser calls the graphics card: "ANGLE (Intel, Intel(R) HD Graphics 520 (0x00001916) Direct3D11 vs_5_0 ps_5_0, D3D11)". */
export function gpuName(renderer) {
  const r = String(renderer ?? '').replace(/, or similar.*$/i, '').replace(/^ANGLE \((.*)\)$/, '$1');
  const m = r.match(/^[^,]+, (.*?)(?: \(0x[\da-f]+\))?(?: Direct3D.*| \/PCIe.*| OpenGL.*|, .*)?$/i);
  return tidy(m?.[1] ?? r).replace(/\/PCIe.*|\(0x[\da-f]+\).*/i, '').replace(/^ANGLE Metal Renderer: /, '').trim();
}
/** Browsers don't tell which processor it is. Its number of threads, and the graphics built into it, say roughly how fast it is. */
export function cpuGuess(threads, gpu = '') {
  const own = Object.entries({ 'HD Graphics 3000': 2000, 'HD Graphics 4000': 2600, 'HD Graphics 4400': 2500, 'HD Graphics 5500': 2800, 'HD Graphics 520': 3300, 'HD Graphics 620': 3700, 'UHD Graphics 620': 6000, 'UHD Graphics 600': 2000, 'UHD Graphics 605': 2500, 'Iris Xe': 10000 }).filter(([n]) => tidy(gpu).includes(n)).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
  if (own) return own;
  return !(threads > 0) ? null : threads <= 2 ? 1200 : threads <= 4 ? 4200 : threads <= 6 ? 9000 : threads <= 8 ? 9500 : threads <= 12 ? 16500 : threads <= 16 ? 22000 : 29000;
}
