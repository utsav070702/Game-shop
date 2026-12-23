// Price history: a step chart of recorded prices, the lowest and highest, and a table of changes.
import { STORES, STORE_IDS, rupees } from './pricing.js';

const W = 640, H = 240, PAD = { l: 74, r: 14, t: 14, b: 28 };
const NS = 'http://www.w3.org/2000/svg';
const when = (t, opts = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) => new Date(t).toLocaleString('en-IN', opts);
const pounds = (n) => `£${n.toFixed(2)}`;

/** Round axis values covering low..high. */
export function ticks(low, high, n = 4) {
  if (high <= low) { const pad = low * 0.2 || 1; low = Math.max(0, low - pad); high += pad; }
  const raw = (high - low) / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.floor(low / step) * step; ; v += step) { out.push(Number(v.toFixed(6))); if (v >= high) return out; }
}

/** One line per store: its recorded prices, continuing until the last check that confirmed them. */
export function seriesOf(history, offers) {
  // Pounds and rupees can't share an axis without estimates, so Nintendo is drawn only when it's alone.
  const currency = history.some((h) => h.currency === 'INR') ? 'INR' : 'GBP';
  return {
    currency,
    series: STORE_IDS.map((id) => ({ id, points: history.filter((h) => h.store === id && h.currency === currency), end: offers[id]?.checked ?? 0 })).filter((s) => s.points.length),
  };
}

const at = (s, t) => (t > Math.max(s.end, s.points.at(-1).at) ? undefined : s.points.findLast((p) => p.at <= t));

export function historyPanel(history, game) {
  const box = document.createElement('div');
  if (!history.length) { box.innerHTML = '<h3>Price history</h3><p class="meta">No price has been recorded for this game yet.</p>'; return box; }
  const { series, currency } = seriesOf(history, game.offers);
  const money = currency === 'INR' ? rupees : pounds;
  const all = series.flatMap((s) => s.points.map((p) => ({ ...p, id: s.id })));
  const low = all.reduce((a, b) => (b.price < a.price ? b : a)), high = all.reduce((a, b) => (b.price > a.price ? b : a));
  const t0 = Math.min(...all.map((p) => p.at)), t1 = Math.max(t0 + 60e3, ...series.map((s) => Math.max(s.end, s.points.at(-1).at)));
  const ys = ticks(low.price, high.price), y0 = ys[0], y1 = ys.at(-1);
  const x = (t) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (v) => H - PAD.b - ((v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const short = t1 - t0 < 2 * 864e5;
  const label = (t) => when(t, short ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' });
  const path = (s) => s.points.map((p, i) => (i ? `H${x(p.at)}V${y(p.price)}` : `M${x(p.at)} ${y(p.price)}`)).join('') + `H${x(Math.max(s.end, s.points.at(-1).at))}`;

  // The rows of every store, newest first, each compared with the store's price before it.
  const rows = STORE_IDS.flatMap((id) => {
    const l = history.filter((h) => h.store === id);
    return l.map((h, i) => ({ ...h, before: l[i - 1] }));
  }).sort((a, b) => b.at - a.at);
  const cash = (h, v) => (h.currency === 'GBP' ? pounds(v) : rupees(v));
  const what = (h) => {
    if (!h.before) return 'First recorded';
    const d = h.price - h.before.price;
    if (!d) return 'Regular price changed';
    return `${d < 0 ? '▼ Down' : '▲ Up'} ${cash(h, Math.abs(d))}`;
  };

  box.innerHTML = `<h3>Price history</h3>
    <p class="meta">Recorded by this site since ${when(t0)}. Stores don’t publish older prices.</p>
    <dl class="records">
      <div><dt>Lowest recorded</dt><dd>${money(low.price)}</dd><dd class="meta">${STORES[low.id].name}, ${when(low.at)}</dd></div>
      <div><dt>Highest recorded</dt><dd>${money(high.price)}</dd><dd class="meta">${STORES[high.id].name}, ${when(high.at)}</dd></div>
    </dl>
    <ul class="legend">${series.map((s) => `<li><i class="s-${s.id}"></i>${STORES[s.id].name} <b>${money(s.points.at(-1).price)}</b></li>`).join('')}</ul>
    <div class="plot">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Recorded price at each store over time. The table below has the same data.">
        ${ys.map((v) => `<line class="grid-line" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${PAD.l - 8}" y="${y(v) + 4}" text-anchor="end">${money(v)}</text>`).join('')}
        <text x="${PAD.l}" y="${H - 8}">${label(t0)}</text><text x="${W - PAD.r}" y="${H - 8}" text-anchor="end">${label(t1)}</text>
        ${series.map((s) => `<path class="line s-${s.id}" d="${path(s)}"/>`).join('')}
        <line class="cross" y1="${PAD.t}" y2="${H - PAD.b}" hidden/>
      </svg><div class="tip" hidden></div>
    </div>
    ${currency === 'INR' && history.some((h) => h.currency === 'GBP') ? '<p class="meta">Nintendo’s prices are in pounds, so they are in the table but not on this rupee chart.</p>' : ''}
    <details><summary>All price changes and discounts (${rows.length})</summary><div class="scroll"><table>
      <thead><tr><th>When</th><th>Store</th><th>Price</th><th>Discount</th><th>Change</th></tr></thead>
      <tbody>${rows.slice(0, 200).map((h) => `<tr><td>${when(h.at)}</td><td>${STORES[h.store].name}</td><td>${cash(h, h.price)}</td><td>${h.original > h.price ? `${Math.round((1 - h.price / h.original) * 100)}% off ${cash(h, h.original)}` : 'None'}</td><td>${what(h)}</td></tr>`).join('')}</tbody>
    </table></div></details>`;

  const svg = box.querySelector('svg'), tip = box.querySelector('.tip'), cross = box.querySelector('.cross');
  const show = (e) => {
    const r = svg.getBoundingClientRect(), px = Math.min(W - PAD.r, Math.max(PAD.l, ((e.clientX - r.left) / r.width) * W));
    const t = t0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (t1 - t0);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.removeAttribute('hidden');
    tip.innerHTML = `<b>${when(t)}</b>${series.map((s) => { const p = at(s, t); return p ? `<span><i class="s-${s.id}"></i>${STORES[s.id].name}<b>${money(p.price)}</b></span>` : ''; }).join('')}`;
    tip.hidden = false;
    const left = (px / W) * r.width;
    tip.style.left = `${left > r.width / 2 ? left - tip.offsetWidth - 12 : left + 12}px`;
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('hidden', ''); };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', hide);
  return box;
}
