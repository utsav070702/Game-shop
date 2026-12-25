// The chat window. The answers come from lib/chat.mjs on the server; this shows them and does what they ask for.
import { best, discount, rupees } from './pricing.js';

const $ = (id) => document.getElementById(id);
const HELLO = 'Hi! Tell me what you like to play and drag the slider to your budget. I can also find the lowest price, set the filters, watch a price for you, or tell you what runs on your PC.';
const START = ['Games like GTA under 1000', 'Games that run smoothly on my PC', 'What is free right now?', 'Where is Elden Ring cheapest?'];

export function startChat({ ask, setFilters, clearFilters, search, wishlistChanged, openPc, esc, img, money, names }) {
  const box = $('chat'), log = $('chat-log'), input = $('chat-text'), small = matchMedia('(max-width: 860px)');
  let context = null, no = 0;

  const add = (cls, html) => {
    const el = document.createElement('div');
    el.className = `msg ${cls}`;
    el.innerHTML = html;
    log.append(el);
    // A long answer is read from its start.
    log.scrollTop = cls === 'me' || el.offsetHeight + 32 < log.clientHeight ? log.scrollHeight : el.offsetTop - log.offsetTop - 8;
    return el;
  };
  const chips = (list) => (list.length ? `<div class="chat-chips">${list.map((t) => `<button type="button" class="plain" data-say="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : '');
  const row = (stores) => ({ game: g, why }) => {
    const b = best(g, stores) ?? best(g), o = b && g.offers[b.winners[0]];
    return `<li><a href="#${esc(g.id)}"><span class="pic">${img(g.image)}</span><span><b>${esc(g.name)}</b>${why ? `<small>${esc(why)}</small>` : ''}
      <small class="cost">${o ? `<strong>${money(o)}</strong>${discount(o) ? ` ${discount(o)}% off` : ''} on ${esc(names(b.winners))}` : 'No price right now'}</small></span></a></li>`;
  };
  /* The slider has small steps where most games are. Its right end means "any price". */
  const STEPS = [0, 50, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, Infinity], LAST = STEPS.length - 1;
  const low = $('range-min'), high = $('range-max'), spot = (el) => Number(el.value);
  const range = () => ({ min: spot(low) ? STEPS[spot(low)] : undefined, max: spot(high) < LAST ? STEPS[spot(high)] : undefined });
  function drawRange() {
    const { min, max } = range();
    $('range-text').textContent = min == null && max == null ? 'any' : max == null ? `${rupees(min)} or more` : `${min == null ? '₹0' : rupees(min)} to ${rupees(max)}`;
    low.setAttribute('aria-valuetext', min == null ? '₹0' : rupees(min));
    high.setAttribute('aria-valuetext', max == null ? 'Any price' : rupees(max));
    low.parentElement.style.setProperty('--from', spot(low) / LAST);
    low.parentElement.style.setProperty('--to', spot(high) / LAST);
  }
  function resetRange() { low.value = 0; high.value = LAST; drawRange(); }
  for (const el of [low, high]) {
    Object.assign(el, { min: 0, max: LAST, step: 1 });
    // The handles can't pass each other.
    el.addEventListener('input', () => { if (el === low) low.value = Math.min(spot(low), spot(high) - 1); else high.value = Math.max(spot(high), spot(low) + 1); drawRange(); });
  }
  resetRange();
  $('range-show').addEventListener('click', () => send('Show games in this price range'));

  function begin() {
    no++;
    context = null;
    log.innerHTML = '';
    add('bot', `<p>${HELLO}</p>${chips(START)}`);
  }

  /** Buttons for what the answer offers. What it was asked to do is done at once. */
  function act(a) {
    if (!a) return '';
    if (a.clear) { clearFilters(); resetRange(); }
    if (a.filters) setFilters(a.filters);
    if (a.open) location.hash = a.open;
    // On a phone the chat covers the list.
    if ((a.clear || a.filters) && small.matches) return '<button type="button" class="plain" data-do="close">See the list</button>';
    return a.label ? `<button type="button" class="plain" data-do='${esc(JSON.stringify(a))}'>${esc(a.label)}</button>` : '';
  }

  async function send(text) {
    text = text.trim();
    if (!text) return;
    const mine = ++no;
    for (const el of log.querySelectorAll('.chat-chips')) el.remove(); // they belong to an earlier answer
    add('me', `<p>${esc(text)}</p>`);
    const wait = add('bot wait', '<p>Looking…</p>');
    try {
      const r = await ask(text, context, range());
      if (mine !== no) return wait.remove();
      wait.remove();
      context = r.context;
      add('bot', `<p>${esc(r.text)}</p>${r.cards.length ? `<ul class="chat-games">${r.cards.map(row(r.stores)).join('')}</ul>` : ''}${act(r.act)}${chips(r.chips)}`);
      if (r.changed) wishlistChanged();
    } catch (err) {
      wait.remove();
      if (mine === no) add('bot', `<p>${err.status ? esc(err.message) : 'The price server isn’t responding'}. Please try again.</p>${chips([text])}`);
    }
  }

  function toggle(on, focus = true) {
    if (on === box.matches(':popover-open')) return;
    if (on) { box.showPopover(); if (!log.childElementCount) begin(); input.focus(); } else { box.hidePopover(); if (focus) $('ask').focus(); }
    $('ask').setAttribute('aria-expanded', on);
    document.body.classList.toggle('chatting', on);
  }
  $('ask').addEventListener('click', () => toggle(true));
  $('chat-close').addEventListener('click', () => toggle(false));
  $('chat-new').addEventListener('click', () => { resetRange(); begin(); input.focus(); });
  // Escape closes the chat only, not also the page of the game behind it.
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); toggle(false); } });
  $('chat-form').addEventListener('submit', (e) => { e.preventDefault(); const text = input.value; input.value = ''; send(text); });
  log.addEventListener('click', (e) => {
    const say = e.target.closest('[data-say]'), todo = e.target.closest('[data-do]');
    if (e.target.closest('a')) toggle(false);
    if (say) { send(say.dataset.say); if (!small.matches) input.focus(); }
    if (!todo) return;
    if (todo.dataset.do !== 'close') {
      const a = JSON.parse(todo.dataset.do);
      if (a.offer) setFilters(a.offer);
      if (a.pc) openPc();
      if (a.go) location.hash = a.go;
      if (a.search) search(a.search);
    }
    if (small.matches) toggle(false);
  });
  return {
    /** Closes the chat, unless it is to stay open, and moves it with its button. Only what is inside the page of a game can be used while that is open. */
    moveTo(place, keep = false) {
      const on = keep && box.matches(':popover-open');
      toggle(false, false);
      if (box.parentElement === place) return;
      const at = log.scrollTop;
      place.append($('ask'), box);
      if (on) toggle(true);
      log.scrollTop = at;
    },
  };
}
