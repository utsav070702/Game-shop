// "My PC": what this visitor's PC has inside, and what that means for a game. Everything stays in this browser;
// only the scores go along with a request that needs them, and the server doesn't keep them.
import { cpuGuess, cpuScore, GPU_NAMES, gpuName, gpuScore, needsOf, rate } from './pc.js';

const $ = (id) => document.getElementById(id);
const PARTS = { gpu: 'graphics card', cpu: 'processor', ram: 'memory' };
const and = (list) => new Intl.ListFormat('en').format(list);

/** What the browser tells about this device. A phone or tablet is not the PC the games would run on. */
function detect() {
  if (navigator.userAgentData?.mobile || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) return {};
  let gpu = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl', { powerPreference: 'high-performance' });
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    gpu = gpuName(gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl?.getExtension('WEBGL_lose_context')?.loseContext(); // browsers allow only a few of these at once
  } catch { /* 3D is off in this browser */ }
  return { gpu: gpuScore(gpu) ? gpu : '', ram: navigator.deviceMemory >= 1 ? navigator.deviceMemory : null, threads: navigator.hardwareConcurrency ?? null };
}

let found = null, own = null;
try { own = JSON.parse(localStorage.getItem('pc')); } catch { /* start again */ }
/** { gpu, cpu, ram, threads }: names as people know them. What the visitor filled in goes before what was detected. */
const parts = () => own ?? (found ??= detect());
/** The scores that public/pc.js works with, or null when the graphics card isn't known. */
export function myPc() {
  const p = parts(), gpu = gpuScore(p.gpu);
  if (!gpu) return null;
  const cpu = cpuScore(p.cpu);
  return { gpu, cpu: cpu ?? cpuGuess(p.threads, p.gpu), ram: p.ram || null, guess: cpu == null };
}
/** The same for in an address: "900,3300,16,1". */
export const pcParam = () => { const p = myPc(); return p ? [p.gpu, p.cpu ?? '', p.ram ?? '', p.guess ? 1 : 0].join() : ''; };
const short = (s) => s.replace(/^(?:NVIDIA )?GeForce |^NVIDIA |^AMD |^Intel /i, '').replace(/ Graphics\b/i, '');
export const pcLabel = () => { const p = parts(); return myPc() ? [short(p.gpu), p.ram && `${p.ram} GB`].filter(Boolean).join(', ') : ''; };
/** In words, for the chatbot. */
export const pcWords = () => { const p = parts(); return myPc() ? { gpu: p.gpu, cpu: p.cpu || (p.threads ? `${p.threads} threads, model unknown` : ''), ram: p.ram || null, own: !!own } : null; };

/** The box on a game's page. row holds the texts of the requirements, null when the game has none. */
export function pcHtml(row, esc, onPc = true) {
  const p = parts(), pc = myPc(), needs = needsOf(row), { level, short: lacking } = rate(pc, needs), parted = and(lacking.map((k) => PARTS[k]));
  const button = `<button type="button" class="plain" data-pc>${pc ? 'Change my PC' : 'Set up my PC'}</button>`;
  if (!row) return `<h3>Will it run on your PC?</h3><p class="meta">${onPc ? 'Steam doesn’t give PC requirements for this game.' : 'There are no PC requirements for this game here. They come from Steam, which doesn’t sell it.'}</p>`;
  const [tone, title, text] = !pc ? ['', 'Your PC isn’t known yet', 'The browser didn’t say which graphics card this device has. Fill it in once to see which games run.']
    : level === 'smooth' ? ['good', 'Should run smoothly', row.rec?.gpu ? 'Your PC meets the recommended specs.' : 'Your PC is well above the minimum specs. The game gives no recommended ones.']
    : level === 'low' ? ['maybe', 'Should run on low settings', `Your PC meets the minimum specs. For smooth play, the ${parted} ${lacking.length > 1 ? 'are' : 'is'} below what is recommended.`]
    : level === 'no' ? ['bad', 'Probably won’t run well', `The ${parted} ${lacking.length > 1 ? 'are' : 'is'} below the minimum specs.`]
    : ['', 'Can’t tell', 'The requirements of this game don’t say which graphics card it needs.'];
  const gb = (n) => (n ? (n < 1 ? `${Math.round(n * 1024)} MB` : `${n} GB`) : '');
  const mine = { gpu: p.gpu, cpu: p.cpu || (p.threads ? `${p.threads} threads` : ''), ram: gb(p.ram) };
  const rows = [['Graphics', 'gpu'], ['Processor', 'cpu'], ['Memory', 'ram'], ['Storage', 'disk']].map(([name, k]) => {
    const side = (s) => (k === 'ram' || k === 'disk' ? gb(row[s]?.[k]) : row[s]?.[k]);
    if (!side('min') && !side('rec')) return '';
    const cell = (label, v) => `<td data-label="${label}">${esc(v || '–')}</td>`;
    return `<tr${lacking.includes(k) ? ' class="short"' : ''}><th scope="row">${name}</th>${cell('Your PC', k === 'disk' ? 'Not checked' : mine[k])}${cell('Minimum', side('min'))}${cell('Recommended', side('rec'))}</tr>`;
  }).join('');
  return `<h3>Will it run on your PC?</h3><p class="runs ${tone}"><b>${title}</b><span>${text}</span></p>
    <table class="specs"><thead><tr><th></th><th scope="col">Your PC</th><th scope="col">Minimum</th><th scope="col">Recommended</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="meta">An estimate from the requirements on Steam${pc?.guess ? '. Browsers don’t say which processor you have, so that part is a guess' : ''}.</p>${button}`;
}

/** Sets up the window to see and change the specs. changed() is called after saving. */
let done = () => {};
export function startPc({ changed, esc }) {
  const box = $('pc'), gpu = $('pc-gpu'), cpu = $('pc-cpu'), ram = $('pc-ram');
  $('pc-gpus').innerHTML = GPU_NAMES.map((n) => `<option value="${esc(n)}">`).join('');
  const check = () => {
    const g = gpu.value.trim(), c = cpu.value.trim();
    $('pc-gpu-note').textContent = !g ? 'For example: GTX 1650, RX 6600 or Intel UHD 620.' : gpuScore(g) ? 'Recognised.' : 'Not recognised. Write the name and number, such as GTX 1650.';
    $('pc-cpu-note').textContent = !c ? 'Optional. A browser can’t read this. Without it, it is guessed.' : cpuScore(c) ? 'Recognised.' : 'Not recognised. Write it like i5-8250U or Ryzen 5 5600.';
    $('pc-save').disabled = !gpuScore(g);
  };
  const fill = (p) => {
    gpu.value = p.gpu ?? ''; cpu.value = p.cpu ?? '';
    if (p.ram && ![...ram.options].some((o) => Number(o.value) === p.ram)) ram.add(new Option(`${p.ram} GB`, p.ram));
    ram.value = p.ram ?? '';
    check();
  };
  gpu.addEventListener('input', check);
  cpu.addEventListener('input', check);
  $('pc-again').addEventListener('click', () => { found = detect(); fill(found); $('pc-from').textContent = found.gpu ? 'Read from your browser just now.' : 'Your browser didn’t say which graphics card you have.'; });
  $('pc-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!gpuScore(gpu.value)) return;
    found ??= detect();
    own = { gpu: gpu.value.trim(), cpu: cpuScore(cpu.value) ? cpu.value.trim() : '', ram: Number(ram.value) || null, threads: found.threads ?? null };
    // Unchanged specs stay "detected", so that a new graphics card is noticed by itself.
    if (own.gpu === found.gpu && !own.cpu && own.ram === found.ram) { own = null; localStorage.removeItem('pc'); } else localStorage.setItem('pc', JSON.stringify(own));
    box.close('saved');
  });
  $('pc-close').addEventListener('click', () => box.close(''));
  box.addEventListener('click', (e) => { if (e.target === box) box.close(''); }); // beside the window
  box.addEventListener('close', () => { if (box.returnValue === 'saved') changed(); done(); done = () => {}; });
  return {
    /** then() is called when the window closes, saved or not. */
    open(then = () => {}) {
      done = then;
      box.returnValue = '';
      fill(parts());
      $('pc-from').textContent = own ? 'These are the specs you filled in.' : parts().gpu ? 'Read from your browser. Change what isn’t right.' : 'Your browser didn’t say what is inside. Fill in the specs of the PC you play on.';
      box.showModal();
    },
  };
}
