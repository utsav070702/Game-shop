import { startChat } from './chat.js';
import { historyPanel } from './history.js';
import { myPc, pcHtml, pcLabel, pcParam, pcWords, startPc } from './mypc.js';
import { RUNS } from './pc.js';
import { COLLECTIONS, STORES, STORE_IDS, best, discount, endsSoon, offersOf, rupees, timing } from './pricing.js';
import { effectsOn, enterWorld, fullSize, paletteOf, readable, setEffects, showArt } from './stage.js';
import { KIND_LABELS, themeFor } from './themes.js';
import { showTrailer, stopTrailer } from './trailer.js';

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Store data is not ours: only let ordinary web links through. */
const link = (u) => (/^https?:\/\//i.test(u ?? '') ? esc(u) : '');
const img = (src, cls = '') => (link(src) ? `<img src="${link(src)}" alt="" loading="lazy" ${readable(src) ? 'crossorigin="anonymous" ' : ''}referrerpolicy="no-referrer"${cls && ` class="${cls}"`}>` : '');
const day = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const names = (ids) => new Intl.ListFormat('en', { type: 'conjunction' }).format(ids.map((id) => STORES[id].name));
/** The price the store itself shows. Converted rupees are extra, and marked as an estimate. */
const money = (o) => (o.approx ? o.local : rupees(o.price));
const clock = (t) => (t ? new Date(t).toLocaleString('en-IN', { ...(Date.now() - t > 20 * 36e5 && { day: 'numeric', month: 'short' }), hour: 'numeric', minute: '2-digit' }) : 'never');
const amount = (o, n) => (o.approx ? `£${n.toFixed(2)}` : rupees(n));
const isNew = (o) => o.saleSince > Date.now() - 864e5;

// Without signing in, the wishlist and alerts belong to this browser. After signing in, the server uses the account's instead.
let client = localStorage.getItem('client');
if (!client) localStorage.setItem('client', client = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''));
async function api(url, data) {
  const res = await fetch(url, data && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const out = await res.json();
  if (!res.ok) throw Object.assign(new Error(out.error), { status: res.status });
  return out;
}

let games = []; // the games in the grid, in order
let show = 48, count = 0, total = 0, status = null;
const cardColors = new Map(); // game id -> colour of its artwork, for the card's glow

/* ---------- filters ---------- */
$('stores').innerHTML = STORE_IDS.map((id) => `<label><input type="checkbox" value="${id}" checked>${STORES[id].name}</label>`).join('');

$('collection').insertAdjacentHTML('beforeend', Object.entries(COLLECTIONS).map(([id, c]) => `<option value="${id}">${c.name}</option>`).join(''));
$('run').insertAdjacentHTML('beforeend', Object.entries(RUNS).map(([id, name]) => `<option value="${id}">${name}</option>`).join(''));
const chosen = () => [...document.querySelectorAll('#stores :checked')].map((c) => c.value);

/* "I play on" puts one platform's price first everywhere. It is remembered in this browser. */
const MINE = { pc: ['PC (Steam and Epic)', ['steam', 'epic']], playstation: ['PlayStation', ['playstation']], xbox: ['Xbox', ['xbox']], nintendo: ['Nintendo', ['nintendo']] };
$('mine').insertAdjacentHTML('beforeend', Object.entries(MINE).map(([id, [name]]) => `<option value="${id}">${name}</option>`).join(''));
$('mine').value = MINE[localStorage.getItem('mine')] ? localStorage.getItem('mine') : '';
const mine = () => MINE[$('mine').value]?.[1] ?? [];
const mineFirst = (ids) => [...ids].sort((a, b) => mine().includes(b) - mine().includes(a));

/* The filters live in the address, so Back, refresh and shared links keep them. */
const FIELDS = { q: '', genre: '', collection: '', run: '', min: '', max: '', sort: 'popular' };
let shownSearch = location.search;
function writeUrl(push) {
  const p = new URLSearchParams();
  for (const [k, d] of Object.entries(FIELDS)) if ($(k).value.trim() !== d) p.set(k, $(k).value.trim());
  if ($('sale').checked) p.set('sale', 1);
  if (chosen().length < STORE_IDS.length) p.set('stores', chosen().join());
  const search = String(p) && `?${p}`;
  if (search === location.search) return;
  history[push ? 'pushState' : 'replaceState'](null, '', location.pathname + search + location.hash);
  shownSearch = search;
}
function readUrl() {
  const p = new URLSearchParams(location.search);
  for (const [k, d] of Object.entries(FIELDS)) {
    const v = p.get(k) ?? d;
    // The genres arrive a moment later than the page.
    if (k === 'genre' && v && ![...$(k).options].some((o) => o.value === v)) $(k).add(new Option(v, v));
    $(k).value = v;
    if ($(k).tagName === 'SELECT' && $(k).selectedIndex < 0) $(k).value = d;
  }
  $('sale').checked = p.has('sale');
  const stores = p.has('stores') ? p.get('stores').split(',') : STORE_IDS;
  for (const c of document.querySelectorAll('#stores input')) c.checked = stores.includes(c.value);
  shownSearch = location.search;
}
addEventListener('popstate', () => { if (location.search !== shownSearch) { readUrl(); show = 48; loadGames().catch(offline); } });

/** Puts the chatbot's filters in the form, as if they were chosen there. */
function setFilters(f) {
  for (const k of ['genre', 'collection', 'sort']) $(k).value = f[k];
  $('run').value = f.run ?? '';
  for (const k of ['min', 'max']) $(k).value = f[k] ?? '';
  $('q').value = '';
  $('found').hidden = true;
  $('sale').checked = f.sale;
  for (const c of document.querySelectorAll('#stores input')) c.checked = f.stores.includes(c.value);
  if (location.hash) location.hash = ''; // leaves the wishlist or the sign-in page
  refilter(0);
}

function fillGenres(list) {
  const now = $('genre').value;
  $('genre').innerHTML = '<option value="">All genres</option>' + list.map((g) => `<option>${esc(g)}</option>`).join('');
  $('genre').value = list.includes(now) ? now : '';
}

/* ---------- views ---------- */
const arrow = (o) => (o.change ? `<i class="${o.change.down ? 'down' : 'up'}" title="${o.change.down ? 'Down' : 'Up'} ${amount(o, o.change.amount)} since ${clock(o.change.at)}">${o.change.down ? '▼' : '▲'}<span class="skip">${o.change.down ? 'Price went down' : 'Price went up'}</span></i>` : '');

function priceRow(id, offer, win) {
  const store = STORES[id].name;
  if (offer?.status !== 'ok') return `<li class="none"><span class="row"><span>${store}</span><span>Price unavailable</span></span></li>`;
  const note = win ? '<span class="skip"> (cheapest)</span>' : !offer.live ? ' · last known' : isNew(offer) ? ' · new sale' : '';
  return `<li class="${win ? 'win' : ''}${offer.live ? '' : ' old'}"><a href="${link(offer.url)}" target="_blank" rel="noopener">
    <span>${store}${note}</span>
    <span>${discount(offer) && !offer.approx ? `<del>${rupees(offer.original)}</del>` : ''}${arrow(offer)}${money(offer)}${offer.approx ? ` <small>≈ ${rupees(offer.price)}</small>` : ''}</span></a></li>`;
}

/** The card's main line: the lowest price, how good it is, and where. The visitor's own platform goes first. */
function headline(game, all, stores) {
  const own = best(game, mine().filter((s) => stores.includes(s)));
  const b = own ?? all, o = game.offers[b.winners[0]], other = own && !own.winners.some((w) => all.winners.includes(w));
  const where = !o.live ? `Last known price on ${names(b.winners)}`
    : other ? `On ${names(b.winners)}${o.approx ? '' : `, ${rupees(b.price - all.price)} more than ${names(all.winners)}`}`
    : `Cheapest on ${names(b.winners)}`;
  const end = endsSoon(game), hours = Math.ceil((end - Date.now()) / 36e5);
  return `<p class="price"><strong>${money(o)}</strong>${discount(o) ? `<del>${o.approx ? o.localOriginal : rupees(o.original)}</del><span class="off">${b.discount}% off</span>` : ''}</p>
    <p class="where${!o.live ? ' old' : other ? ' other' : ''}">${esc(where)}</p>
    ${end < Infinity ? `<p class="ends">Sale ends ${hours <= 24 ? `in ${hours} hour${hours === 1 ? '' : 's'}` : `on ${day(end)}`}</p>` : ''}`;
}
const PASS = { console: 'Xbox Game Pass on console', pc: 'PC Game Pass', essential: 'Game Pass Essential', ea: 'EA Play' };
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3 4.6 13a4.9 4.9 0 0 1 0-7 4.9 4.9 0 0 1 7 0l.4.5.4-.5a4.9 4.9 0 0 1 7 0 4.9 4.9 0 0 1 0 7z"/></svg>';
let saved = new Set(); // ids of the watched games
async function toggleSave(id) {
  await api('/api/watch', { client, game: id, on: !saved.has(id) });
  await loadAlerts();
}

function card(game, stores) {
  const b = best(game, stores);
  const meta = [game.genres.slice(0, 2).join(', '), rating(game), game.pass?.length && (game.pass.some((p) => p !== 'ea') ? 'Game Pass' : 'EA Play')].filter(Boolean).join(' · ');
  const fresh = STORE_IDS.some((id) => game.offers[id]?.status === 'ok' && isNew(game.offers[id]));
  return `<div class="tilt">
    <button class="open" data-id="${esc(game.id)}">
      <div class="pic">${img(game.image)}${fresh ? '<span class="fresh">New discount</span>' : ''}</div>
      <h3>${esc(game.name)}</h3>
      <p class="meta">${esc(meta) || '&nbsp;'}</p>
    </button>
    <button class="save" data-save="${esc(game.id)}" aria-pressed="${saved.has(game.id)}" aria-label="Watch the price of ${esc(game.name)}">${HEART}</button>
    ${b ? headline(game, b, stores) : ''}
    <ul class="prices">${mineFirst(stores).map((id) => priceRow(id, game.offers[id], b?.winners.includes(id))).join('')}</ul>
    <p class="meta seen">Checked ${clock(game.checked)}</p>
  </div>`;
}

const rating = (g) => (g.reviews ? `${g.reviews.percent}% positive` : g.metacritic ? `Metacritic ${g.metacritic}` : g.stars ? `${g.stars.score}/5 on Xbox` : '');

/** Redraw only the cards that changed, so live updates don't disturb the page. */
const drawn = new Map();
function render() {
  const stores = chosen(), grid = $('grid');
  games.forEach((g, i) => {
    let el = grid.querySelector(`:scope > [data-game="${CSS.escape(g.id)}"]`);
    if (!el) {
      el = document.createElement('article');
      el.className = 'card';
      el.dataset.game = g.id;
      if (cardColors.has(g.id)) el.style.setProperty('--c', cardColors.get(g.id));
      drawn.delete(g.id);
    }
    const html = card(g, stores);
    if (drawn.get(g.id) !== html) {
      const focused = el.contains(document.activeElement) && ['.open', '.save'].find((s) => document.activeElement.matches(s));
      el.innerHTML = html;
      drawn.set(g.id, html);
      if (focused) el.querySelector(focused).focus({ preventScroll: true });
    }
    if (grid.children[i] !== el) grid.insertBefore(el, grid.children[i] ?? null);
  });
  while (grid.children.length > games.length) grid.lastElementChild.remove();
  $('count').textContent = count === total ? `${total.toLocaleString('en-IN')} games` : `${count.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')}`;
  $('empty').hidden = count > 0 || !total;
  const used = Object.entries(FIELDS).filter(([k, d]) => k !== 'q' && $(k).value.trim() !== d).length + $('sale').checked + (stores.length < STORE_IDS.length);
  $('show-filters').textContent = used ? `Filters (${used})` : 'Filters';
  $('more').hidden = games.length >= count;
}

/* On phones the filters open with a button, so the games come first. */
$('show-filters').addEventListener('click', () => $('show-filters').setAttribute('aria-expanded', $('filters').classList.toggle('shown')));

let listNo = 0;
async function loadGames() {
  const no = ++listNo;
  const p = new URLSearchParams({ q: $('q').value.trim(), stores: chosen().join(), genre: $('genre').value, collection: $('collection').value, min: $('min').value, max: $('max').value, sale: $('sale').checked ? 1 : 0, sort: $('collection').value === 'ending' && $('sort').value === 'popular' ? 'ending' : $('sort').value, show });
  if ($('run').value) { p.set('run', $('run').value); p.set('pc', pcParam()); }
  const data = await api(`/api/games?${p}`);
  if (no !== listNo) return;
  ({ games, count, total } = data);
  render();
}
let typing;
function refilter(pause = 150, push = true) {
  show = 48;
  writeUrl(push);
  clearTimeout(typing);
  typing = setTimeout(() => loadGames().catch(offline), pause);
}

/** The well-known game with the widest price gap between stores, chosen by the server. */
let featuredId = null;
function renderFeature(game) {
  const local = STORE_IDS.filter((id) => id !== 'nintendo');
  $('feature').hidden = !game;
  if (!game) return;
  const top = { game, best: best(game, local) };
  const offers = offersOf(top.game, local).filter((o) => o.live);
  const high = offers.at(-1);
  $('feature').innerHTML = `<div>
    <h1>${esc(top.game.name)}</h1>
    <p class="gap"><b>${rupees(top.best.saving)} less</b> on ${esc(names(top.best.winners))} than on ${STORES[high.id].name}</p>
    <button class="enter" data-id="${esc(top.game.id)}">Enter this world</button></div>
    <div class="poster">${img(top.game.image)}
    <div class="bars">${offers.map((o) => `<a class="bar${top.best.winners.includes(o.id) ? ' win' : ''}" href="${link(o.url)}" target="_blank" rel="noopener">
      <span>${STORES[o.id].name}</span><div><i style="width:${(o.price / high.price) * 72}%"></i><b>${rupees(o.price)}</b></div></a>`).join('')}</div></div>`;
  if (!location.hash && featuredId === null) enterWorld(top.game); // the front page starts in the featured game's world
  featuredId = game.id;
}

function renderFree(list) {
  $('free').hidden = !list.length;
  $('free-list').innerHTML = list.map((f) => `<a href="${link(f.url)}" target="_blank" rel="noopener">${img(f.image) || '<span></span>'}
    <div><b>${esc(f.title)}</b>${f.original ? `<del>${rupees(f.original)}</del> ` : ''}Free until ${day(f.ends)}</div></a>`).join('');
}

function offerRow(game, id, win) {
  const o = game.offers[id];
  if (o?.status !== 'ok') {
    return `<div class="offer"><div><b>${STORES[id].name}</b>${o?.checked ? `<small>Checked ${clock(o.checked)}</small>` : ''}</div><div class="gone">Price unavailable</div>
      <a class="go" href="${STORES[id].search}${encodeURIComponent(game.name)}" target="_blank" rel="noopener">Search store</a></div>`;
  }
  const state = !o.live ? `<span class="state old">Last known price</span>` : o.approx ? '<span class="state">Available in the UK store</span>' : '<span class="state">Available</span>';
  const move = o.change ? `<span class="${o.change.down ? 'down' : 'up'}">${o.change.down ? '▼ Down' : '▲ Up'} ${amount(o, o.change.amount)}</span> since ${clock(o.change.at)}` : '<span class="same">Unchanged since recording began</span>';
  const notes = [`${o.live ? 'Checked' : 'Last confirmed'} ${clock(o.checked)}`, move, o.ends && new Date(o.ends) > Date.now() && `Offer ends ${day(o.ends)}`].filter(Boolean);
  return `<div class="offer${win ? ' win' : ''}">
    <div><b>${STORES[id].name}</b> ${win ? '<span class="best">Cheapest</span>' : ''}${isNew(o) ? '<span class="fresh">New discount</span>' : ''}${state}${notes.map((n) => `<small>${n}</small>`).join('')}</div>
    <div><strong>${money(o)}</strong>${discount(o) ? `<small><del>${o.approx ? o.localOriginal : rupees(o.original)}</del> <span class="pct">${discount(o)}% off</span></small>` : ''}${o.approx ? `<small>about ${rupees(o.price)}, estimate</small>` : ''}</div>
    <a class="go" href="${link(o.url)}" target="_blank" rel="noopener">${o.price === 0 ? 'Get it free' : 'Buy'} <span class="skip">at ${STORES[id].name}</span></a></div>`;
}

/* The parts of the game page that change with the prices. */
function pricesHtml(g) {
  const b = best(g);
  const order = offersOf(g).map((o) => o.id);
  order.push(...STORE_IDS.filter((s) => !order.includes(s)));
  return mineFirst(order).map((s) => offerRow(g, s, b?.winners.includes(s))).join('');
}
function verdictHtml(g) {
  const b = best(g);
  if (!b) return 'No store has a price for this game right now.';
  const o = g.offers[b.winners[0]];
  if (!o.live) return `<strong>${money(o)}</strong><span>on ${esc(names(b.winners))} was the lowest price at the last successful check.</span>`;
  return `<strong>${money(o)}</strong><span><b>Cheapest on ${esc(names(b.winners))}</b>${b.saving > 0 ? `, ${rupees(b.saving)} less than the most expensive store` : ''}</span>`;
}
function watchHtml(watch) {
  if (!watch) return `<h3>Get an alert</h3><p class="meta">You’ll be told when this game gets cheaper, or when it reaches your price.</p>
    <form id="watch"><label>Target price ₹ <input id="target" type="number" min="0" step="1" inputmode="numeric" placeholder="Any drop"></label><button class="enter">Watch price</button></form><p class="error" role="alert"></p>`;
  return `<h3>You’re watching this game</h3><p class="meta">${watch.target == null ? 'You’ll get an alert whenever the lowest price drops.' : `You’ll get an alert when it drops, and when it reaches ${rupees(watch.target)}.`}</p>
    <form id="watch"><button class="plain" value="off">Stop watching</button></form><p class="error" role="alert"></p>`;
}

/** Is it a good time to buy? Compared with the prices recorded here. */
function timingHtml(g, record) {
  const b = best(g), o = b && g.offers[b.winners[0]], t = o?.live && !o.approx ? timing(o, record) : null;
  return t ? `<p class="timing ${t.tone}"><b>${esc(t.title)}</b> ${esc(t.text)}</p>` : '';
}
function passHtml(g, plus) {
  const list = [...(g.pass ?? []).map((p) => PASS[p]), ...(plus ? ['PS Plus Game Catalogue'] : [])];
  return list.length ? `<h3>Included in a subscription</h3><p class="meta">You can play it without buying it if you have one of these.</p><ul class="subs">${list.map((n) => `<li>${n}</li>`).join('')}</ul>` : '';
}
/** Editions and PS Plus take a few seconds to look up, so the page opens without waiting for them. */
async function loadExtras(id) {
  let x;
  try { x = await api(`/api/extras/${encodeURIComponent(id)}`); } catch { x = { editions: [], failed: STORE_IDS }; }
  if (open?.game.id !== id || !$('detail').open) return;
  const g = open.game, failed = x.failed.map((s) => STORES[s].name);
  $('subs').innerHTML = passHtml(g, x.plus);
  $('subs').hidden = !$('subs').innerHTML;
  const uk = (e) => e.currency === 'GBP', cash = (e, n) => (uk(e) ? `£${n.toFixed(2)}` : rupees(n));
  const rows = x.editions.sort((a, b) => uk(a) - uk(b) || a.price - b.price).map((e) => {
    const base = g.offers[e.store], gap = base?.status === 'ok' && !uk(e) ? e.price - base.price : null;
    const note = gap === null ? '' : gap < 0 ? `<span class="down">${rupees(-gap)} less than the standard edition</span>` : gap < 1 ? 'Same price as the standard edition' : `${rupees(gap)} more than the standard edition`;
    return `<li><div><b>${esc(e.name)}</b><small>${STORES[e.store].name}${uk(e) ? ', UK store' : ''}${note && `. ${note}`}</small></div><div><strong>${cash(e, e.price)}</strong>${discount(e) ? `<small><del>${cash(e, e.original)}</del> ${discount(e)}% off</small>` : ''}</div><a class="go" href="${link(e.url)}" target="_blank" rel="noopener">View <span class="skip">${esc(e.name)} at ${STORES[e.store].name}</span></a></li>`;
  });
  $('editions').innerHTML = `<h3>Other editions</h3>${rows.length ? `<p class="meta">Checked ${clock(x.checked)}. What each edition contains is listed at the store.</p><ul>${rows.join('')}</ul>` : `<p class="meta">${failed.length ? 'Editions couldn’t be checked right now.' : 'No other editions found in the stores that sell this game.'}</p>`}${rows.length && failed.length ? `<p class="meta">Couldn’t check ${esc(new Intl.ListFormat('en').format(failed))}.</p>` : ''}`;
}
async function loadTrailer(id) {
  const t = await api(`/api/trailer/${encodeURIComponent(id)}`).catch(() => null);
  if (open?.game.id !== id || !$('detail').open) return;
  showTrailer($('trailer'), t, { name: open.game.name, image: open.game.screenshots[0] ?? open.game.image, esc, link });
}
const similarHtml = (list) => (list?.length ? `<h3>Similar games</h3><ul>${list.map((s) => { const b = best(s); return `<li><a href="#${esc(s.id)}"><span class="pic">${img(s.image)}</span><b>${esc(s.name)}</b><small>${money(s.offers[b.winners[0]])} on ${esc(names(b.winners))}</small></a></li>`; }).join('')}</ul>` : '');

let open = null; // { game, history, record, watch, similar } of the game page
let detailNo = 0;
async function loadDetail(id) {
  const no = ++detailNo;
  const data = await api(`/api/game/${encodeURIComponent(id)}?client=${client}`);
  if (no !== detailNo) return;
  const same = open?.game.id === id && $('detail').open;
  open = data;
  if (!same) return openDetail(id);
  $('verdict').innerHTML = verdictHtml(data.game);
  $('offers').innerHTML = pricesHtml(data.game);
  $('timing').innerHTML = timingHtml(data.game, data.record);
  drawHistory();
}
function drawHistory() {
  const was = $('history').querySelector('details')?.open;
  $('history').replaceChildren(historyPanel(open.history, open.game));
  if (was) $('history').querySelector('details').open = true;
}

function openDetail(id) {
  stopTrailer();
  const g = open.game;
  const released = g.released && !isNaN(new Date(g.released)) ? day(g.released) : g.released;
  const facts = [
    ['Steam reviews', g.reviews && `${g.reviews.percent}% positive from ${g.reviews.count.toLocaleString('en-IN')}`],
    ['Metacritic', g.metacritic && `${g.metacritic} / 100`],
    ['Xbox players', g.stars && `${g.stars.score} / 5 from ${g.stars.count.toLocaleString('en-IN')} ratings`],
    ['Genre', g.genres.join(', ')], ['Developer', g.developer], ['Released', released], ['Platforms', STORE_IDS.filter((s) => g.offers[s]?.status === 'ok').map((s) => STORES[s].name).join(', ')],
  ].filter(([, v]) => v);
  const step = (n) => { const l = games.map((x) => x.id); const i = l.indexOf(id); return l[(i + n + l.length) % l.length] ?? id; };
  $('game').innerHTML = `<div class="nav"><button class="close" autofocus>All games</button>
      <button data-go="${esc(step(-1))}">Previous</button><button data-go="${esc(step(1))}">Next</button></div>
    <div class="body">
      <div class="lead">
        <span class="place">${KIND_LABELS[themeFor(g).kind]}</span>
        <h2 id="detail-title" style="--i:1">${esc(g.name)}</h2>
        <p class="verdict" id="verdict" style="--i:2">${verdictHtml(g)}</p>
        <div id="timing" style="--i:2">${timingHtml(g, open.record)}</div>
        <div class="poster" style="--i:3">${img(g.image)}</div>
        <div class="trailer" id="trailer" style="--i:4"><h3>Trailer</h3><div class="screen"><p class="meta">Looking for the trailer…</p></div></div>
      </div>
      <div>
        <div class="offers glass panel" id="offers" style="--i:2">${pricesHtml(g)}</div>
        <div class="about glass panel" id="runs" style="--i:3">${pcHtml(open.specs, esc, open.onSteam)}</div>
        <div class="about glass panel" id="subs" style="--i:3"${g.pass?.length ? '' : ' hidden'}>${passHtml(g)}</div>
        <div class="about glass panel" id="alert-box" style="--i:3">${watchHtml(open.watch)}</div>
        <div class="about glass panel" style="--i:4">
          ${g.description ? `<p>${esc(g.description)}</p>` : ''}
          <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        </div>
      </div>
      <div class="editions glass panel" id="editions" style="--i:5"><h3>Other editions</h3><p class="meta">Looking in the stores…</p></div>
      <div class="history glass panel" id="history" style="--i:5"></div>
      ${g.screenshots.length ? `<div class="shots" style="--i:5">${g.screenshots.map((s, i) => `<button data-shot="${link(s)}" aria-label="Use screenshot ${i + 1} as the background">${img(s)}</button>`).join('')}</div>` : ''}
      <div class="similar" id="similar">${similarHtml(open.similar)}</div>
    </div>`;
  drawHistory();
  loadExtras(id);
  loadTrailer(id);
  chat.moveTo($('detail'));
  if (!$('detail').open) $('detail').showModal();
  $('detail').scrollTop = 0;
  document.body.classList.add('inside');
  // Reopening moves the transition above the game page, which is in the browser's top layer.
  if ($('veil').matches(':popover-open')) $('veil').hidePopover();
  $('veil').showPopover();
  enterWorld(g);
}

/* ---------- suggestions while typing ---------- */
let suggestNo = 0, suggestTimer, active = -1;
const options = () => [...$('suggest').children];
function closeSuggest() {
  suggestNo++;
  clearTimeout(suggestTimer);
  $('suggest').hidden = true;
  $('q').setAttribute('aria-expanded', 'false');
  mark(-1);
}
function mark(i) {
  active = i;
  options().forEach((o, n) => o.setAttribute('aria-selected', n === i));
  if (i < 0) return $('q').removeAttribute('aria-activedescendant');
  $('q').setAttribute('aria-activedescendant', options()[i].id);
  options()[i].scrollIntoView({ block: 'nearest' });
}
function suggestRow(g, i) {
  const b = best(g), o = g.offers[b.winners[0]];
  return `<li id="s${i}" role="option" aria-selected="false" data-id="${esc(g.id)}"><span class="thumb">${img(g.image)}</span>
    <span class="what"><b>${esc(g.name)}</b><small>${esc(g.genres.slice(0, 2).join(', '))}</small></span>
    <span class="from"><b>${money(o)}</b><small>${esc(names(b.winners))}</small></span></li>`;
}
async function loadSuggest() {
  const text = $('q').value.trim();
  if (!text) return closeSuggest();
  const no = ++suggestNo;
  const { games: list } = await api(`/api/suggest?q=${encodeURIComponent(text)}`);
  if (no !== suggestNo) return; // more was typed, or the list was closed, in the meantime
  $('suggest').innerHTML = list.map(suggestRow).join('') + (text.length < 2 ? '' : `<li id="s${list.length}" role="option" aria-selected="false" class="all">${list.length ? '' : 'No match in the list yet. '}Search all stores for “${esc(text)}”</li>`);
  $('suggest').scrollTop = 0;
  $('suggest').hidden = !options().length;
  $('q').setAttribute('aria-expanded', !$('suggest').hidden);
  mark(-1);
}
function pick(li) {
  closeSuggest();
  if (li.dataset.id) location.hash = li.dataset.id;
  else searchStores($('q').value.trim());
}
$('q').addEventListener('input', () => { clearTimeout(suggestTimer); suggestTimer = setTimeout(() => loadSuggest().catch(offline), 70); });
$('q').addEventListener('click', () => { if ($('suggest').hidden) loadSuggest().catch(offline); });
$('q').addEventListener('blur', closeSuggest);
$('q').addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const shown = !$('suggest').hidden, n = options().length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!shown) return void loadSuggest().catch(offline);
    // Past either end, go back to the text first.
    mark(e.key === 'ArrowDown' ? (active + 2) % (n + 1) - 1 : (active + n + 1) % (n + 1) - 1);
  } else if (e.key === 'Enter' && shown && active >= 0) {
    e.preventDefault();
    pick(options()[active]);
  } else if (e.key === 'Escape' && shown) {
    e.preventDefault(); // keep the text: only the list closes
    closeSuggest();
  }
});
$('suggest').addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') e.preventDefault(); }); // keep typing focus
$('suggest').addEventListener('mousedown', (e) => e.preventDefault());
$('suggest').addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) pick(li); });

/* ---------- search all stores ---------- */
let searchNo = 0;
async function searchStores(query) {
  const no = ++searchNo;
  const box = $('found');
  box.hidden = false;
  box.innerHTML = '<p>Searching the stores…</p>';
  try {
    const data = await api(`/api/search?q=${encodeURIComponent(query)}`);
    if (no !== searchNo) return;
    box.innerHTML = data.results.length
      ? `<h2>More from the stores for “${esc(query)}”</h2><p>Pick a game to compare its price everywhere.</p><ul>${data.results.map((r) => `<li><button data-name="${esc(r.name)}" data-appid="${Number(r.appid) || ''}">${esc(r.name)}</button></li>`).join('')}</ul><p class="error" role="alert"></p>`
      : `<p>The stores have no other games matching “${esc(query)}”.</p>`;
  } catch {
    if (no === searchNo) box.innerHTML = '<p>The stores couldn’t be searched. Check your connection and try again.</p>';
  }
}

$('found').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const label = btn.textContent;
  const error = $('found').querySelector('.error');
  btn.disabled = true;
  btn.textContent = `Checking 5 stores for ${label}…`;
  error.textContent = '';
  try {
    const { id } = await api('/api/compare', { name: btn.dataset.name, appid: Number(btn.dataset.appid) || undefined });
    btn.closest('li').remove();
    loadGames().catch(offline);
    location.hash = id;
  } catch (err) {
    btn.disabled = false;
    btn.textContent = label;
    error.textContent = err instanceof TypeError ? 'The price server isn’t responding.' : `${err.message}.`;
  }
});

/* ---------- events ---------- */
$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  closeSuggest();
  const q = $('q').value.trim();
  if (q.length >= 2) searchStores(q);
});
$('q').addEventListener('input', () => { searchNo++; $('found').hidden = true; refilter(350, false); });
/* My PC: its specs, for the filter, the pages of the games and the chatbot. */
const drawPc = () => { $('my-pc').textContent = pcLabel() ? `My PC: ${pcLabel()}` : 'Set up my PC'; };
const drawRuns = () => { $('runs').innerHTML = pcHtml(open.specs, esc, open.onSteam); };
const pcBox = startPc({ esc, changed() { drawPc(); if ($('run').value) refilter(0, false); if ($('detail').open) drawRuns(); } });
/** A choice that needs the specs opens their window first. Without specs it is taken back. */
const needPc = () => { if ($('run').value && !myPc()) pcBox.open(() => { if (!myPc()) { $('run').value = ''; refilter(0, false); } }); };
$('my-pc').addEventListener('click', () => pcBox.open());
$('filters').addEventListener('input', (e) => {
  if (e.target.id === 'run') needPc();
  if (e.target.id !== 'mine') return refilter();
  localStorage.setItem('mine', $('mine').value);
  render();
});
$('more').addEventListener('click', () => { show += 48; loadGames().catch(offline); });
// Load the next games before the end of the list is reached. After a few pages it waits for a click, so the footer can be reached.
new IntersectionObserver((e) => { if (e[0].isIntersecting && !$('more').hidden && show < 240) $('more').click(); }, { rootMargin: '900px' }).observe($('more'));
$('filters').addEventListener('submit', (e) => e.preventDefault());
$('filters').addEventListener('reset', () => setTimeout(() => { $('mine').value = localStorage.getItem('mine') ?? ''; $('q').value = ''; refilter(); }));
$('feature').addEventListener('click', (e) => {
  const id = e.target.closest('.enter')?.dataset.id;
  if (id) location.hash = id;
});
$('grid').addEventListener('click', (e) => {
  const save = e.target.closest('.save');
  if (save) return void toggleSave(save.dataset.save).catch(offline);
  const id = e.target.closest('.open')?.dataset.id;
  if (id) location.hash = id;
});

const page = () => location.pathname + location.search;
const fromHash = () => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (id.startsWith('sync=')) return takeOver(id.slice(5));
  if (PAGES[id] || !id) {
    showPage(id);
    if ($('detail').open) $('detail').close();
  } else loadDetail(id).catch(() => { history.replaceState(null, '', page()); if ($('detail').open) $('detail').close(); });
};
addEventListener('hashchange', fromHash);
$('game').addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]'), shot = e.target.closest('[data-shot]');
  if (e.target.closest('[data-pc]')) return pcBox.open();
  if (e.target.closest('.close')) $('detail').close();
  else if (go) location.hash = go.dataset.go;
  else if (shot) showArt(fullSize(shot.dataset.shot), shot.dataset.shot);
});
$('game').addEventListener('submit', async (e) => {
  e.preventDefault();
  const stop = e.submitter?.value === 'off', target = $('target')?.value;
  try {
    const { watch } = await api('/api/watch', { client, game: open.game.id, on: !stop, target: target ? Number(target) : null });
    open.watch = watch;
    $('alert-box').innerHTML = watchHtml(watch);
    loadAlerts().catch(offline);
    // Ask only now, when there is something to be told about.
    if (watch && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  } catch (err) { $('alert-box').querySelector('.error').textContent = `${err.message}.`; }
});
$('detail').addEventListener('close', () => {
  chat.moveTo(document.body, true); // an answer that led back to the list stays in view
  stopTrailer();
  detailNo++;
  document.body.classList.remove('inside');
  history.replaceState(null, '', page() + (Object.keys(PAGES).filter((h) => document.body.classList.contains(PAGES[h])).map((h) => `#${h}`)[0] ?? ''));
});
// Some stores don't allow reading their pictures' colours: load those the plain way.
// A picture that still fails is removed rather than shown broken.
document.addEventListener('error', (e) => {
  const i = e.target;
  if (i.tagName !== 'IMG') return;
  if (i.crossOrigin === null) return i.remove();
  i.removeAttribute('crossorigin');
  i.src = i.src;
}, true);
// Each card glows in the main colour of its own artwork.
$('grid').addEventListener('load', (e) => {
  const c = e.target.closest?.('.card');
  if (!c || cardColors.has(c.dataset.game)) return;
  const accent = paletteOf(e.target)?.accent ?? themeFor(games.find((g) => g.id === c.dataset.game) ?? {}).accent;
  cardColors.set(c.dataset.game, accent);
  c.style.setProperty('--c', accent);
}, true);

/* ---------- 3D tilt ---------- */
let tilted = null;
function tilt(el, x, y, deg) {
  el.style.setProperty('--ry', `${(x - 0.5) * 2 * deg}deg`);
  el.style.setProperty('--rx', `${(0.5 - y) * 2 * deg}deg`);
  el.style.setProperty('--sx', (0.5 - x) * 50);
  el.style.setProperty('--gx', `${x * 100}%`);
  el.style.setProperty('--gy', `${y * 100}%`);
}
const level = (el) => ['--rx', '--ry', '--sx', '--gx', '--gy'].forEach((p) => el.style.removeProperty(p));
document.addEventListener('pointermove', (e) => {
  const el = effectsOn() && e.pointerType === 'mouse' ? e.target.closest?.('.card, .poster') : null;
  if (tilted && tilted !== el) level(tilted);
  tilted = el;
  if (!el) return;
  const r = el.getBoundingClientRect();
  tilt(el, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, el.matches('.card') ? 4 : 6);
}, { passive: true });

function showEffects() {
  $('effects').querySelector('.word').textContent = `3D motion: ${effectsOn() ? 'on' : 'off'}`;
  $('effects').setAttribute('aria-pressed', effectsOn());
}
$('effects').addEventListener('click', () => { setEffects(!effectsOn()); showEffects(); });
showEffects();

/* ---------- alerts ---------- */
let alerts = [];
const alertText = (a) => `${a.kind === 'target' ? 'Reached your target price' : 'Now cheaper'}: ${rupees(a.price)} on ${STORES[a.store].name}${a.before != null ? `, was ${rupees(a.before)}` : ''}`;
async function loadAlerts() {
  const data = await api(`/api/alerts?client=${client}`);
  alerts = data.alerts;
  saved = new Set(data.watches.map((w) => w.game));
  $('saved').hidden = !saved.size;
  $('saved').textContent = saved.size;
  render();
  if (document.body.classList.contains('wish')) loadWish().catch(offline);
  const unread = alerts.filter((a) => !a.read).length;
  $('unread').hidden = !unread;
  $('unread').textContent = unread;
  $('alerts-list').innerHTML = `<h2>Price alerts</h2>${alerts.length
    ? `<ul>${alerts.map((a) => `<li${a.read ? '' : ' class="new"'}><a href="#${esc(a.game)}"><b>${esc(a.name)}</b>${alertText(a)}<small>${clock(a.at)}</small></a></li>`).join('')}</ul>`
    : '<p class="meta">No alerts yet. Use the heart on a game to watch its price.</p>'}`;
}
$('inbox').addEventListener('click', (e) => { if (e.target.closest('a[href^="#"]')) $('inbox').hidePopover(); });
$('inbox').addEventListener('toggle', (e) => {
  if (e.newState === 'open') { loadAlerts().catch(offline); loadTg().catch(offline); }
  else if (alerts.some((a) => !a.read)) api('/api/alerts/read', { client }).then(loadAlerts).catch(offline);
});
/* ---------- alerts on Telegram ---------- */
function showTg(t, extra = '') {
  $('tg').hidden = !!t.off;
  if (t.off) return;
  $('tg').innerHTML = `<h3>Alerts on Telegram</h3>${t.linked ? `<p class="meta">Connected. Alerts also arrive in Telegram, even when this site is closed.</p><div class="row"><button class="plain" data-tg="test">Send a test</button><button class="plain" data-tg="unlink">Disconnect</button></div>`
    : t.bot ? '<p class="meta">Get alerts on your phone, even when this site is closed.</p><div class="row"><button class="enter" data-tg="link">Connect Telegram</button></div>'
    : t.local ? `<p class="meta">Get alerts on your phone, even when this site is closed. It needs a free bot of your own:</p>
      <ol><li>In Telegram, open <a href="https://t.me/BotFather" target="_blank" rel="noopener">BotFather</a> and send /newbot.</li><li>Choose any name. BotFather replies with a token.</li><li>Paste the token here. It stays on this PC.</li></ol>
      <form id="tg-form"><label>Bot token <input id="token" type="password" autocomplete="off" required></label><button class="enter">Save</button></form>`
    : '<p class="meta">Set this up on the PC that runs the site.</p>'}${extra}<p class="error" role="alert"></p>`;
}
async function loadTg() { showTg(await api(`/api/telegram?client=${client}`)); }
async function tgAction(action, more) {
  try {
    const r = await api('/api/telegram', { client, action, ...more });
    if (r.url) showTg({ bot: true }, `<p><a class="tool" href="${link(r.url)}" target="_blank" rel="noopener">Open Telegram, then press Start</a></p>`);
    else showTg(r, action === 'test' ? '<p class="meta">Test sent.</p>' : '');
  } catch (err) { $('tg').querySelector('.error').textContent = `${err.message}.`; }
}
$('tg').addEventListener('click', (e) => { const b = e.target.closest('[data-tg]'); if (b) tgAction(b.dataset.tg); });
$('tg').addEventListener('submit', (e) => { e.preventDefault(); tgAction('token', { token: $('token').value }); });

/* ---------- signing in ---------- */
let me = { google: null, emails: false, user: null };
const MAILS = { new: 'New games on the site', free: 'Paid games that become free', price: 'Price changes on my wishlist' };
const GOOGLE_LOGO = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const loginError = (err) => { $('login').querySelector('.error').textContent = err ? `${err instanceof TypeError ? 'The price server isn’t responding' : err.message}.` : ''; };

async function loadMe() {
  me = await api('/api/me');
  const { user } = me;
  $('account').querySelector('.word').textContent = user ? user.name.split(' ')[0] : 'Sign in';
  $('account').title = user ? `Signed in as ${user.email}` : '';
  $('sync').hidden = !!user;
  $('wish-mail').innerHTML = !user ? (me.google ? `<a href="#/login">Sign in</a> to use this wishlist on all your devices${me.emails ? ' and get price changes by email' : ''}.` : '')
    : me.emails && user.mail.price ? `Price changes are also emailed to ${esc(user.email)}.` : '';
  if (document.body.classList.contains('login')) showLogin();
}
const meReady = loadMe().catch(() => {});

function showLogin() {
  const { user, google, emails } = me;
  loginError();
  $('login-title').textContent = user ? 'Your account' : 'Sign in';
  if (user) {
    $('login-body').innerHTML = `<p class="meta">Signed in as ${esc(user.name)} (${esc(user.email)}). Your wishlist is the same on every device where you sign in.</p>
      <h3>Emails</h3>${emails ? '' : '<p class="meta">This site can’t send emails yet. Your choices are kept for when it can.</p>'}
      ${Object.entries(MAILS).map(([k, text]) => `<label class="check"><input type="checkbox" data-mail="${k}"${user.mail[k] ? ' checked' : ''}>${text}</label>`).join('')}
      <button id="sign-out" class="plain" type="button">Sign out</button>`;
    return;
  }
  if (!google) { $('login-body').innerHTML = '<p class="meta">Signing in isn’t set up on this site yet.</p>'; return; }
  $('login-body').innerHTML = `<p class="meta">Use your Gmail account. This site gets your name and email address, never your password.</p>
    <ul><li>One wishlist on all your devices. Games you already saved here move to it.</li>${emails ? '<li>Emails about new games, games that become free, and price changes on your wishlist. You can turn each one off.</li>' : ''}</ul><button id="google" type="button">${GOOGLE_LOGO}Sign in with Google</button>`;
}
/** Goes to Google in this tab. Google comes back to /index.html, which must be registered there for every address of the site. */
function goToGoogle() {
  // Google sends this back. Without it, a link from someone else could sign you in to their account.
  const state = crypto.getRandomValues(new Uint32Array(4)).join('-');
  sessionStorage.setItem('google', state);
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: me.google, response_type: 'id_token', scope: 'openid email profile', redirect_uri: `${location.origin}/index.html`, state, nonce: state, prompt: 'select_account' })}`);
}
/** Finishes signing in when Google has just sent someone back. Its answer is in the address, so it is taken out of there at once. */
async function backFromGoogle() {
  const p = new URLSearchParams(location.hash.slice(1)), credential = p.get('id_token'), problem = p.get('error');
  if (!credential && !problem) return;
  history.replaceState(null, '', '/#/login');
  const state = sessionStorage.getItem('google');
  sessionStorage.removeItem('google');
  await meReady;
  await null; // the sign-in page is drawn first
  if (!state || p.get('state') !== state) return loginError(new Error('This sign-in didn’t start here. Please try again'));
  if (problem) return loginError(new Error(problem === 'access_denied' ? 'Signing in was cancelled' : 'Google couldn’t sign you in. Please try again'));
  $('google')?.setAttribute('disabled', '');
  $('login').querySelector('.error').textContent = 'Signing you in…';
  try { await api('/api/login', { credential, client }); location.reload(); } catch (err) { $('google')?.removeAttribute('disabled'); loginError(err); }
}
$('login').addEventListener('click', (e) => { if (e.target.closest('#google')) goToGoogle(); });
$('login').addEventListener('click', (e) => { if (e.target.id === 'sign-out') api('/api/logout', {}).then(() => location.reload()).catch(loginError); });
$('login').addEventListener('change', async (e) => {
  const box = e.target, k = box.dataset.mail;
  if (!k) return;
  loginError();
  try { me.user = (await api('/api/account', { mail: { [k]: box.checked } })).user; } catch (err) { box.checked = !box.checked; loginError(err); }
});

/* ---------- wishlist ---------- */
/** Shows the wishlist or the sign-in page instead of the games. */
const PAGES = { '/wishlist': 'wish', '/login': 'login' };
function showPage(hash) {
  const was = document.body.className;
  for (const c of Object.values(PAGES)) document.body.classList.toggle(c, PAGES[hash] === c);
  $('wishlist').hidden = hash !== '/wishlist';
  $('login').hidden = hash !== '/login';
  if (PAGES[hash] && document.body.className !== was) scrollTo(0, 0);
  if (hash === '/wishlist') loadWish().catch(offline);
  if (hash === '/login') meReady.then(showLogin);
}
let wishNo = 0;
async function loadWish() {
  const no = ++wishNo;
  const { items } = await api(`/api/wishlist?client=${client}`);
  if (no !== wishNo || $('wish-list').contains(document.activeElement) && document.activeElement.matches('input')) return;
  $('wish-list').innerHTML = items.length ? items.map(({ game: g, target, record }) => {
    const b = best(g), o = b && g.offers[b.winners[0]];
    const goal = !o || o.approx || target == null ? '' : o.price <= target ? '<small class="down">Target reached</small>' : `<small>${rupees(Math.ceil(o.price - target))} to go</small>`;
    return `<li><a class="pic" href="#${esc(g.id)}" tabindex="-1" aria-hidden="true">${img(g.image)}</a>
      <div class="what"><a href="#${esc(g.id)}"><b>${esc(g.name)}</b></a>${timingHtml(g, record)}</div>
      <div class="now">${o ? `<strong>${money(o)}</strong><small>${o.live ? '' : 'last known, '}${esc(names(b.winners))}</small>` : '<small>Price unavailable</small>'}</div>
      <label class="goal">Target price ₹ <input type="number" min="0" inputmode="numeric" placeholder="Any drop" data-target="${esc(g.id)}" value="${target ?? ''}">${goal}</label>
      <button class="plain" data-drop="${esc(g.id)}">Remove <span class="skip">${esc(g.name)}</span></button></li>`;
  }).join('') : '<li class="none">Your wishlist is empty. Use the heart on any game to add it.</li>';
}
$('wish-list').addEventListener('click', (e) => { const b = e.target.closest('[data-drop]'); if (b) api('/api/watch', { client, game: b.dataset.drop, on: false }).then(loadAlerts).catch(offline); });
$('wish-list').addEventListener('change', (e) => {
  const v = e.target.value;
  e.target.blur();
  api('/api/watch', { client, game: e.target.dataset.target, target: v ? Number(v) : null }).then(loadAlerts).catch(offline);
});
let lan = [], hosted = false, polling = false;
$('sync').addEventListener('toggle', () => {
  const url = `${lan[0] ?? `${location.origin}/`}#sync=${client}`;
  $('sync-body').innerHTML = `<p class="meta">Open this link on the other device. Anyone who has it can see and change your wishlist, so don’t share it.${lan.length || polling ? '' : ' It works in other browsers on this PC. For your phone, start the site with start-phone.bat first.'}</p><div class="row"><input id="sync-link" readonly aria-label="Wishlist link" value="${esc(url)}"><button class="plain" type="button">Copy link</button></div>`;
});
$('sync-body').addEventListener('click', async (e) => {
  if (!e.target.closest('button')) return;
  $('sync-link').select();
  try { await navigator.clipboard.writeText($('sync-link').value); } catch { document.execCommand('copy'); }
  e.target.textContent = 'Copied';
});
async function takeOver(id) {
  history.replaceState(null, '', page());
  await meReady;
  if (me.user) return alert('You’re signed in, so this browser uses your account’s wishlist. Sign out first to use the one from this link.');
  if (!/^[\w-]{16,64}$/.test(id) || id === client) return;
  if (!confirm('Use the wishlist and alerts from your other device in this browser? They replace the ones here.')) return;
  localStorage.setItem('client', id);
  location.reload();
}

let toastTimer;
function toast(a) {
  $('toast').innerHTML = `<a href="#${esc(a.game)}"><b>${esc(a.name)}</b>${alertText(a)}</a>`;
  if ($('toast').matches(':popover-open')) $('toast').hidePopover();
  $('toast').showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidePopover(), 12e3);
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    const n = new Notification(a.name, { body: alertText(a), tag: `alert-${a.id}` });
    n.onclick = () => { window.focus(); location.hash = a.game; };
  }
}

/* ---------- live updates ---------- */
function offline(err) { $('status').textContent = err?.status === 503 ? `${err.message}.` : 'The price server isn’t responding. Trying again…'; }
function showStatus() {
  if (!status) return;
  const left = Math.max(0, status.nextCheck - Date.now()), mm = Math.floor(left / 60e3), ss = String(Math.floor(left / 1000) % 60).padStart(2, '0');
  $('status').textContent = status.checking ? 'Checking all stores now…' : status.building ? `Adding games… ${status.games.toLocaleString('en-IN')} so far` : `Checked ${clock(status.lastCheck)} · next check in ${mm}:${ss}`;
}
setInterval(() => { if (polling || live?.readyState === EventSource.OPEN) showStatus(); }, 1000);
const often = () => `every ${Math.round(status.interval / 60e3)} minutes`;
function setStatus(s) {
  status = s;
  showStatus();
  $('health-note').textContent = `The server follows ${s.games.toLocaleString('en-IN')} games. ${hosted ? `They are checked ${often()} while someone is using the site.` : 'Popular and watched games are checked every 5 minutes, the others every 30.'}`;
  $('health-list').innerHTML = STORE_IDS.map((id) => {
    const x = s.stores[id];
    return `<li class="${x?.lastSuccess && !x.retryAt ? 'good' : 'bad'}"><b>${STORES[id].name}</b><span>${x?.lastSuccess ? clock(x.lastSuccess) : 'Not yet'}</span><small>${(x?.tracked ?? 0).toLocaleString('en-IN')} games${x?.retryAt ? `. ${esc(x.error)}, next try ${clock(x.retryAt)}` : x?.error ? `. ${esc(x.error)}` : ''}</small></li>`;
  }).join('');
}

async function loadHome() {
  const home = await api('/api/home');
  lan = home.lan;
  hosted = !!home.hosted;
  polling = !!home.polling;
  setStatus(home.status);
  if (hosted) {
    for (const x of document.querySelectorAll('.often')) x.textContent = often();
    $('rate').textContent = `The server checks all games ${often()} while someone is using the site, and at least once a day.`;
  }
  fillGenres(home.genres);
  renderFeature(home.feature);
  renderFree(home.free);
}
/** Several stores finish within seconds of each other: refresh once for all of them. */
let soon;
function refreshSoon() {
  clearTimeout(soon);
  soon = setTimeout(() => {
    loadGames().catch(offline);
    loadHome().catch(offline);
    if ($('detail').open && open) loadDetail(open.game.id).catch(offline);
  }, 1200);
}
// The server does the checking. This only listens for its results.
let live = null;
function listen() {
  live = new EventSource(`/api/events?client=${client}`);
  live.addEventListener('status', (e) => setStatus(JSON.parse(e.data)));
  live.addEventListener('prices', refreshSoon);
  live.addEventListener('catalogue', refreshSoon);
  live.addEventListener('alert', (e) => { toast(JSON.parse(e.data)); loadAlerts().catch(offline); });
  live.addEventListener('telegram', () => loadTg().catch(offline));
  live.onerror = offline;
  let connected = false;
  live.onopen = () => { if (connected) refreshSoon(); connected = true; loadAlerts().catch(offline); };
}
/** Online, no connection can stay open, so the page asks for news, and asks for a price check when one is due. */
let asking = false, told = Date.now(), shown = '';
const edition = () => `${status.lastCheck} ${status.games}`;
async function poll() {
  if (document.hidden) return;
  setStatus(await api('/api/status'));
  if (edition() !== shown) {
    shown = edition();
    refreshSoon();
    await loadAlerts();
    const news = alerts.filter((a) => !a.read && a.at > told);
    if (news.length) { told = news[0].at; toast(news[0]); }
  }
  // The answer comes when the check is done, minutes later, so don't wait for it here.
  if (hosted && !status.checking && !asking && status.nextCheck <= Date.now()) {
    asking = true;
    api('/api/refresh').then(poll).catch(() => {}).finally(() => { asking = false; });
  }
}
function connect() {
  if (!polling) return listen();
  shown = edition();
  loadAlerts().catch(offline);
  poll().catch(offline);
  setInterval(() => poll().catch(offline), 20e3);
  document.addEventListener('visibilitychange', () => poll().catch(offline));
}

const chat = startChat({
  ask: (text, context, range) => api('/api/chat', { text, context, range, client, mine: mine(), pc: myPc() && { ...myPc(), names: pcWords() } }),
  openPc: () => pcBox.open(),
  setFilters,
  clearFilters: () => setFilters({ genre: '', collection: '', sort: 'popular', sale: false, stores: STORE_IDS }),
  search: (text) => { if (location.hash) location.hash = ''; searchStores(text); $('found').scrollIntoView({ block: 'center' }); },
  wishlistChanged: () => loadAlerts().catch(offline),
  esc, img, money, names,
});
readUrl();
drawPc();
needPc();
(async function begin() {
  try { await Promise.all([loadHome(), loadGames()]); } catch (err) { offline(err); return setTimeout(begin, 10e3); }
  connect();
})();
navigator.serviceWorker?.register('sw.js').catch(() => {}); // lets the site be installed like an app
backFromGoogle(); // before the address is read, because it changes it
if (location.hash) fromHash();
