// The chatbot. It answers from this site's own games and prices, with rules instead of an AI service:
// it costs nothing, nothing anyone writes leaves the site, and it can't make up a price.
import { best, COLLECTIONS, discount, offersOf, rupees, select, STORES, STORE_IDS, timing } from '../public/pricing.js';
import { cpuScore, gpuNeed, gpuScore, rate, RUNS, runs } from '../public/pc.js';
import { ALIASES, ELSEWHERE, KNOWN, simple, stylesIn, stylesOf } from './styles.mjs';

const CARDS = 5, MOST = 10, CHEAP = 500, NONE = { offers: {} };
/** Many games have these, so sharing one says less than sharing "soulslike". */
const BROAD = new Set(['open world', 'story-driven', 'cinematic adventure', 'fantasy RPG', 'co-op', 'family-friendly', 'historical', 'space', 'stealth']);
const EDITION = / (?:enhanced|remastered|definitive|complete|deluxe|anniversary|special|ultimate|game of the year|goty|legacy|edition|collection|directors cut).*$/;
const and = (list, type = 'conjunction') => new Intl.ListFormat('en', { type }).format(list);
const names = (ids) => and(ids.map((id) => STORES[id].name));
const day = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const uniq = (a) => [...new Set(a)];
const cash = (o) => (o.approx ? `${o.local} (about ${rupees(o.price)})` : rupees(o.price));
const count = (n, one) => `${n.toLocaleString('en-IN')} ${one}${n === 1 ? '' : 's'}`;

/* ---------- words ---------- */
const GENRES = {
  Action: /action/, Adventure: /adventures?/, 'Card & board': /(card|board) games?/, Casual: /casual/, Family: /family/, Fighting: /fighting/, Horror: /horror|scar(?:y|iest)/, Indie: /indies?/,
  Multiplayer: /multi ?-?player|online|with (?:my )?friends/, Music: /music|rhythm|dance|dancing/, Party: /party/, Platformer: /platformers?/, Puzzle: /puzzles?/, RPG: /rpgs?|role ?-?playing/, Racing: /rac(?:e|ing)|cars?|driving/,
  Shooter: /shoot(?:er|ers|ing)|fps|guns?/, Simulation: /simulat(?:ion|ions|or|ors)|sims?/, Sports: /sports?/, Strategy: /strategy|strategic/, Survival: /survival/,
};
/** When a genre was understood, a style that means the same adds nothing. */
const SAME = { Horror: ['horror', 'survival horror'], Puzzle: ['first-person puzzles'], Party: ['party'], Platformer: ['classic platforming'], Fighting: ['versus fighting'], 'Card & board': ['card battling'], Family: ['family-friendly'], Strategy: ['grand strategy'], Multiplayer: ['co-op'] };
const STORE_WORDS = { steam: /steam/, epic: /(?:on|in|from|at) epic|epic (?:games?|store)(?: store)?/, playstation: /play ?station ?[45]?|ps ?[45]|psn|ps/, xbox: /xbox(?: (?:one|series [xs]))?/, nintendo: /nintendo(?: switch)?(?: 2)?|switch(?: 2)?/ };
const GROUPS = {
  gamepass: /(?:xbox |pc )?game ?pass|ea play/, new: /new(?=(?: (?!discount|sale|deal|offer|price)[\w-]+){1,3} games?\b)|new(?:ly)? (?:releases?|games?|released)|latest|recent(?:ly released)?(?: games?)?/, ending: /(?:sales?|deals?|offers?) (?:that (?:are )?)?end(?:s|ing)?(?: soon)?|ending soon|last chance/,
  drops: /price drops?|got cheaper|dropped/, discounts: /new (?:discounts?|sales?|deals?|offers?)|today'?s (?:deals?|offers?|discounts?)/, free: /free(?: to play| ?-to-play|2play)?|f2p/, classic: /classics?|retro|old(?:er)? games?/,
};
const SORT_WORDS = { discount: /by (?:biggest )?discounts?|(?:biggest|highest|most|largest) (?:discounts?|sales?|deals?|offers?|% off)|most discounted/, newest: /newest|most recent/, saving: /biggest (?:price )?(?:gap|difference)|price gap/, priceHigh: /most expensive|costliest|priciest|highest price/, price: /(?:sort|order|arrange)(?:ed)? (?:them |it )?by (?:the )?(?:lowest )?price|cheapest|lowest price|low(?:est)? to high|least expensive|sasta|sabse sasta/, name: /alphabetical(?:ly)?|a (?:to|-) z|by name/, rated: /(?:best|top|highest|well)[ -]?(?:rated|reviewed|ratings?|reviews?)|critically/, popular: /most popular|popular|trending|famous/ };
const SORT_NAMES = { discount: 'biggest discount first', newest: 'newest first', saving: 'biggest gap between stores first', priceHigh: 'dearest first', price: 'cheapest first', name: 'by name', rated: 'best rated first', popular: 'most popular first' };
/** Words of a question. On their own they never mean a game, although many are titles too. */
const COMMON = new Set((`a about above action add adventure after again all also am an and any anything are around as ask at away be because been before below best better big bit both boy but buy by can card cash cheap cheaper cheapest check city clear close co compare control cost could dark day dead deal deals did difference discount do does dont down each easy else end enter epic escape even ever every fall family fast few fighting fight filter filters find finish finished fire first fix for forget free friend friends from full fun game games gamer gaming get girl give go going gold good got great had hard has have he hello help her here hey hi high him his home hope horror hot how i if im in indie inside into is it its just keep kids know last later laptop less let life light like list little live long look looking lost lot love low lowest made make man many max may maybe me mean men min mine mobile money more most move much music must my name need new next nice night no not nothing now of off offer offers ok okay old on once one only open or other our out over own party pay pc people perfect phone place platform platforms play played player players playing please plus price prices puzzle racing random rate rating real really recommend red remove release released right rpg run sale same save say search see sell set she shooter shooting should show similar simulation single site so some someone something soon sort space sport sports start still stop store stores story strategy such suggest super survival switch take tell than thank thanks that the their them then there these they thing think this those time to today together tomorrow top total try two type under until up upcoming us use user very wait want war was watch way we website week well were what when where which while who why will wish wishlist with without work world worth would year years yes yesterday yet you your zombie zombies steam nintendo xbox playstation another choose list lists popular pass budget rupees rs inr worst available currently tell details info information summary sign login account email emails alert alerts notify notification notifications telegram chat bot question answer page mode graphics download install discounted rated latest newest expensive costly classic classics retro upcoming releasing beech already another fan favourite favorite reset pc's requirements requirement run cheat cheats mods budget increase raise lower mera mujhe koi hai ka ke ki kya wala wale wali accha achha chahiye batao`).split(' '));

const LEAD = '(?:rs\\.?|inr|₹|rupees?)?\\s*', NUM = '(\\d[\\d,]*(?:\\.\\d+)?\\s*k?)', TAIL = '\\s*(?:rs\\b\\.?|inr\\b|₹|rupees?\\b|bucks\\b|/-)?';
const value = (s) => { const n = parseFloat(s.replace(/,/g, '')); return Math.round(/k\s*$/.test(s) ? n * 1000 : n); };

/** Understands one message. What is recognised is taken out of the text, so "under 1000" can't be part of a title. */
/* ---------- the visitor's PC ---------- */
/** What "low-end" is taken to mean: graphics built into an older processor. */
const LOW_END = { gpu: 900, cpu: 3000, ram: 8, guess: true };
const GPU_WORDS = /(?:(?:nvidia|geforce|amd|radeon|intel|ati)[ -]*)*(?:\b(?:rtx|gtx|gts|gt|mx|rx|arc)[ -]*[ab]?\d{3,4}(?:[ -]?(?:ti super|ti|super|xtx?|gre|m)\b)?|\bu?hd (?:graphics )?\d{3,4}\b|\biris xe\b|\bvega \d+\b|\br[579] \d{3}x?\b)(?: (?:graphics|laptop|gpu|card))*/;
const CPU_WORDS = /(?:\b(?:intel|amd)[ -]*)?(?:\bcore[ -]*)?\b(?:i[3579](?:[ -]?\d{3,5}[a-z]{0,2}\d?)?|ryzen [3579](?: \d{4}[a-z]{0,2})?)\b(?: (?:processor|cpu))?/;
const MACHINE = "(?:pc|laptop|computer|system|machine|desktop|rig|specs?|specifications?|config\\w*|setup|hardware|notebook)";
/** Reads which PC a question is about, and whether it asks what runs on it. Returns the text without those words. */
function aboutPc(t, f) {
  const cut = (re, fn) => { t = t.replace(re, (...m) => (fn?.(...m) === false ? m[0] : ' | ')); };
  const spec = {}, said = [], smooth = /\bsmooth\w*|\bwithout (?:any )?lag\w*|\bno lag\b|\blag[ -]?free|\b60 ?fps\b|\bwell\b|\bbest\b|\bhigh settings\b|\bperfectly\b/.test(t), low = /\blow(?:est)? settings\b|\bat all\b|\bbarely\b/.test(t);
  if (/\bram\b|\bmemory\b|\bgraphics?\b|\bgpu\b|\bvram\b/.test(t)) {
    cut(/\b(\d{1,2}) ?gb (?:of )?(?:vram|graphics?(?: card| memory)?|gpu|video (?:card|memory))\b/, (_, n) => { spec.gpu = gpuNeed(`${n} GB`); said.push(`a ${n} GB graphics card`); });
    cut(/\b(\d{1,3}) ?gb(?: of)?(?: ddr\d)?(?: ram\b| memory\b)|\b(?:ram|memory)(?: is| of)? (\d{1,3}) ?gb\b/, (_, a, b) => { spec.ram = Number(a ?? b); said.push(`${a ?? b} GB of memory`); });
  }
  cut(GPU_WORDS, (m) => { const g = gpuScore(m); if (!g) return false; spec.gpu = g; said.unshift(m.trim().toUpperCase().replace(/^(?:NVIDIA|AMD|INTEL|GEFORCE|RADEON)[ -]+(?=RTX|GTX|GT|MX|RX|ARC)/, '')); });
  if (spec.gpu || spec.ram || new RegExp(`\\b${MACHINE}\\b|processor|\\brun`).test(t)) cut(CPU_WORDS, (m) => { const c = cpuScore(m); if (!c) return false; spec.cpu = c; said.push(m.trim().replace(/\bi(?=\d)/, 'Core i').replace('core Core', 'Core').replace('ryzen', 'Ryzen')); });
  cut(new RegExp(`\\b(?:low[ -]?end|low[ -]spec|potato|weak|slow|old|basic|office)(?: ${MACHINE})+\\b|\\bintegrated graphics?\\b|\\b(?:without|no) (?:a |any )?(?:dedicated |separate )?(?:graphics? card|gpu)\\b|\\b(?:low[ -]?end|potato|low[ -]spec)(?= games?\\b)`), (m) => { f.weak = true; });
  // "run on my PC", "my laptop can handle", "for my PC", "can I run".
  const run = new RegExp(`\\b(?:(?:that |which )?(?:can |will |would |could |should )?(?:run|runs|running|work|works|working|play|plays|playable|perform|performs|handle|fit|fits|suit|suits|suited|suitable|compatible|supported|optimi[sz]ed|smooth|good|best|well)\\b[^|?.!,]{0,24}?\\b)?(?:on|for|with|in|by|to) (?:my|this|our)(?: own| old| current| gaming)? (?:${MACHINE}\\b ?)+|\\b(?:can|will|could|does|do|is|would) (?:my|this) (?:${MACHINE}\\b ?)+(?:be able to |good enough (?:for|to)|enough (?:for|to)|able to |even |smoothly )?(?:run|runs|handle|play|support|manage)?|\\b(?:my|this) (?:${MACHINE}\\b ?)+(?:can|could|will)(?: easily| smoothly)? (?:run|handle|play|support)`);
  if (/\b(?:site|website|page|this app)\b/.test(t) && /\b(?:slow|lag\w*|hang\w*)\b/.test(t)) return t; // about this site, not about games
  cut(run, () => { f.run = 'smooth'; });
  cut(new RegExp(`\\b(?:mere|meri|mera|apne|my) (?:${MACHINE} ?)+(?:pe|par|mein|me|main|ke liye)\\b(?: (?:kaun ?s[aei]|konsa|konse|kya))?|\\bchal(?:ega|egi|enge|ne wal[aei]|ta|te|ti|e)\\b(?: (?:hai|hain|kya))?`), () => { f.run ??= 'smooth'; });
  if (f.run) cut(/\bchal(?:ega|egi|enge|ne wal[aei]|ta|te|ti|e)\b(?: (?:hai|hain|kya))?/);
  cut(/\b(?:that |which )?(?:can |will |would |should )?(?:runs?|running|plays?) (?:very |really )?(?:smooth(?:ly)?|well|without (?:any )?lag\w*)\b/, () => { f.run ??= 'smooth'; });
  cut(/\bcan i (?:run|play)\b(?=.*\S)|\bcan you run it\b/, (m) => { if (!spec.gpu && !spec.ram && /play/.test(m)) return false; f.run ??= 'smooth'; });
  cut(/\b(?:will|does|can|would) (?=.*\b(?:run|lag)\b)(?!i |you |my )/, () => { f.run ??= 'smooth'; });
  if (spec.gpu || spec.cpu || spec.ram || f.weak) f.run ??= 'smooth';
  if (f.run) {
    cut(/\b(?:run|runs|running)(?: (?:it|on|with|at|in))?\b|\blag(?:s|ging)?\b/);
    if (low && !smooth) f.run = 'low';
    cut(/\b(?:very |really )?smooth(?:ly)?\b|\bwithout (?:any )?lag\w*|\bno lag\b|\b(?:on |at |in )?(?:low(?:est)?|high|medium) settings\b|\b(?:at )?60 ?fps\b|\bat all\b|\bperfectly\b/);
  }
  cut(/\b(?:(?:under|below|less than|within|up ?to|more than|over|at least|max(?:imum)?) )?\d+(?:\.\d+)? ?(?:gb|mb)\b(?: (?:of )?(?:storage|space|disk|download|size))?/); // a size, not a price
  if (said.length) f.spec = { ...spec, name: said.slice(0, 3).join(', ').slice(0, 80) };
  return t;
}

export function understand(raw, findGames = () => ({ found: [], rest: '' })) {
  let t = ` ${raw.toLowerCase().replace(/[’‘`]/g, "'").replace(/&/g, ' and ').replace(/\s+/g, ' ').trim()} `;
  const f = {}, cut = (re, fn) => { t = t.replace(re, (...m) => { const keep = fn?.(...m); return keep === false ? m[0] : ' | '; }); };
  t = aboutPc(t, f);
  cut(/(?:\b(?:more than|at least|over|above|minimum|min)\s+)?(\d+)\s*(?:%|percent\b)\s*(?:off|discounts?|or more|\+)?(?:\s*or more)?/, (_, a) => { f.off = Math.min(Number(a), 99); f.sale = true; });
  cut(new RegExp(`\\b${LEAD}${NUM}${TAIL}\\s*(?:se|to|-|–)\\s*${LEAD}${NUM}${TAIL}\\s*(?:ke )?(?:beech|bich|tak|range)`), (_, a, b) => { [f.min, f.max] = [value(a), value(b)].sort((x, y) => x - y); });
  cut(/\bhalf[ -]price\b/, () => { f.off = 50; f.sale = true; });
  // Price. Years such as "from 2015" are not prices.
  cut(new RegExp(`(?:between|from)\\s+${LEAD}${NUM}${TAIL}\\s*(?:and|to|-|–)\\s*${LEAD}${NUM}${TAIL}`), (_, a, b) => { if (value(b) >= 1950 && value(a) >= 1950 && value(b) < 2100) f.years = [value(a), value(b)]; else [f.min, f.max] = [value(a), value(b)].sort((x, y) => x - y); });
  cut(new RegExp(`(?:₹|\\brs\\.?|\\binr)\\s*${NUM}\\s*(?:to|-|–)\\s*${LEAD}${NUM}${TAIL}`), (_, a, b) => { [f.min, f.max] = [value(a), value(b)].sort((x, y) => x - y); });
  cut(new RegExp(`\\b${LEAD}${NUM}${TAIL}\\s*(?:ke andar|ke under|se kam|se niche|tak|or less|and under|and below|max(?:imum)?\\b|budget)`), (_, a) => { f.max = value(a); });
  cut(new RegExp(`(?:\\b(?:under|below|less than|within|up ?to|upto|cheaper than|lower than|target(?: price)?(?: of| is)?|no more than|not more than|maximum|max|at most|andar|budget(?:\\s+(?:of|is|around|about|under|to|:))?)|<=?)(?:\\s+price)?\\s*${LEAD}${NUM}${TAIL}`), (_, a) => { f.max = value(a); });
  cut(new RegExp(`(?:\\b(?:above|over|more than|at least|minimum|min|higher than|starting (?:at|from))|>=?)(?:\\s+price)?\\s*${LEAD}${NUM}${TAIL}(?! (?:hours?|years?|players?))`), (_, a) => { f.min = value(a); });
  cut(/\b(?:released |made |launched )?(before|after|since|in|from|of) ((?:19|20)\d\d)s?\b/, (_, w, y) => { y = Number(y); f.years = w === 'before' ? [0, y - 1] : w === 'after' ? [y + 1, 9999] : w === 'since' ? [y, 9999] : [y, y]; });
  cut(new RegExp(`(?:\\b(?:for|in|around|about|at|near|costs?)\\s*)?(?:₹|\\brs\\.?|\\binr)\\s*${NUM}`), (_, a) => { f.max ??= value(a); });
  cut(new RegExp(`(?:\\b(?:for|in|around|about|near)\\s*)?\\b${NUM}\\s*(?:rs\\b\\.?|inr\\b|rupees?\\b|bucks\\b|/-)`), (_, a) => { f.max ??= value(a); });
  cut(/\b(?:for|around|worth(?: of)?|i have|i've got)\s+(\d{3,5})\b(?! (?:hours?|years?))/, (_, a) => { f.max ??= value(a); });

  cut(/\bfor (?:halloween|christmas|diwali|the holidays?|the weekend)\b/);
  const { found: subjects, rest } = findGames(t);
  t = rest || t;
  let loose = '';
  const without = [], word = (re) => new RegExp(`(\\b(?:no|not|non|without|except|excluding|don't (?:like|want)|dont (?:like|want)|hate|avoid)[ -](?:any |a |on |in |the )?)?\\b(?:${re.source})\\b`, 'g');
  const take = (table) => { const got = []; for (const [k, re] of Object.entries(table)) for (const m of t.matchAll(word(re))) (m[1] ? without : got).push(k); return uniq(got); };

  if (f.max == null && /\b(?:cheap|affordable|low(?:er)?[ -](?:budget|price|cost)|inexpensive|sast[aei])\b/.test(t) && /\bgames?\b/.test(t)) { f.max = CHEAP; loose = 'cheap'; }
  const ask = t;
  cut(/\b(?:upcoming|(?:coming|releasing|launching|out) soon|not (?:yet )?(?:out|released)(?: yet)?|unreleased)\b/, () => { f.upcoming = true; });
  cut(/\b(?:epic(?:'s)? free|what(?:'s| is| are) free(?: right now| now| today| this week)?|(?:is )?anything free|free (?:on|from|at) epic|free (?:to claim|giveaways?)|giveaways?|free games? (?:this week|now|today|right now))\b/, () => { f.giveaway = true; });
  const [sort] = take(SORT_WORDS);
  if (sort) { f.sort = sort; cut(new RegExp(`\\b(?:${SORT_WORDS[sort].source})\\b`)); }
  const [group] = take(GROUPS);
  if (group) { f.collection = group; cut(new RegExp(`\\b(?:${GROUPS[group].source})\\b`)); }
  const stores = take(STORE_WORDS);
  if (/\b(?:pc|computer|laptop|windows)\b/.test(t)) stores.push('steam', 'epic');
  if (/\bconsoles?\b/.test(t) && !stores.length) stores.push('playstation', 'xbox', 'nintendo');
  if (stores.length) f.stores = STORE_IDS.filter((s) => stores.includes(s));
  const outStores = without.filter((w) => STORES[w]);
  if (outStores.length) f.stores = (f.stores ?? STORE_IDS).filter((s) => !outStores.includes(s));
  if (/\b(?:sales?|discount(?:s|ed)?|deals?|offers?)\b/.test(t) || sort === 'discount') f.sale = true;
  const genres = take(GENRES), solo = /\bsingle ?-?player|\b(?:alone|solo|offline)\b/.test(t);
  let styles = [];
  for (const { name, at } of stylesIn(t)) (/\b(?:no|not|without|except|non|avoid|hate)[ -](?:any |a |the )?$|don'?t (?:like|want) $/.test(t.slice(0, at)) ? without : styles).push(name);
  styles = uniq(styles).filter((s) => !genres.some((g) => SAME[g]?.includes(s)));
  if (genres.length) f.genres = genres;
  if (styles.length) f.styles = styles;
  const out = uniq(without).filter((w) => !STORES[w] && !SORT_WORDS[w] && !GROUPS[w]);
  if (out.length) f.not = out.filter((x) => !out.some((g) => SAME[g]?.includes(x)));
  return { filters: f, subjects, text: ask, rest: t, solo, loose };
}

/* ---------- questions about the site ---------- */
const HELP = [
  [/\b(?:sign|log)(?:ing)? ?-?(?:in|up|out)\b|\blogin\b|\bregister|\bpassword|\bcreate (?:an )?account/, 'Choose “Sign in” at the top and use your Google account. The site gets your name and email address, never your password. Your wishlist is then the same on every device. You can sign out on the same page.', { go: '/login', label: 'Open sign in' }],
  [/\b(?:do|must) i (?:need|have to)\b.*\b(?:account|sign|log|register|pay)\b|\b(?:free to use|is (?:it|this|the (?:site|website|app)) (?:site |website |app )?free|cost to use)\b/, 'The site is free, and you can use it without an account. Signing in with Google only adds one wishlist for all your devices, and emails when the site can send them.', { go: '/login', label: 'Open sign in' }],
  [/\b(?:delete|remove|close) (?:my )?(?:account|data)\b/, 'The site has no button to delete an account. You can sign out and turn off every email on the account page. For more than that, ask the owner of this site.', { go: '/login', label: 'Open account page' }],
  [/\btelegram\b/, 'Open “Alerts” at the top. When the site runs on your own PC, you can connect a Telegram bot there in three steps. On the online site, alerts show on the page itself.'],
  [/\be-?mails?\b/, 'Signed-in people can get emails about new games, games that become free, and price changes on their own wishlist. Each one can be turned off on the account page.', { go: '/login', label: 'Open account page' }],
  [/\b(?:how|what|where).*\b(?:alerts?|notif\w+|wish ?list|track|target price)\b|\b(?:alerts?|wish ?list) (?:work|for)\b/, 'Tap the heart on a game to put it on your wishlist. You get an alert when it gets cheaper. On the wishlist you can also set a target price. Or tell me: “alert me when Elden Ring is under 1500”.', { go: '/wishlist', label: 'Open wishlist' }],
  [/\bhow (?:often|frequently|fresh|current|up to date|accurate)|\b(?:when|last) (?:were |are |was )?(?:the )?prices? (?:checked|updated)|\b(?:are|is|why) .*\bprices? .*\b(?:live|real|correct|accurate|wrong|different|old)|\b(?:wrong|incorrect|outdated) prices?|\blast check|\bupdated?\b.*\bprices?/, null, 'fresh'],
  [/\b(?:nintendo|switch)\b.*\b(?:pounds?|£|uk|estimate|india|why)\b|\bwhy\b.*\b(?:nintendo|pounds?|£)/, 'Nintendo has no eShop for India, so the price shown is the live UK price in pounds. The rupee amount beside it is an estimate. Buying there needs a UK-region Nintendo account.'],
  [/\b(?:which|what|how many) (?:stores?|shops?|platforms?|sites?)\b(?!.*\b(?:cheap|has|have|sell))/, null, 'stores'],
  [/\bhow many games\b(?!.*\b(?:under|on sale))/, null, 'size'],
  [/\b(?:can i|do you|where (?:can|do) i|how (?:can|do) i) (?:buy|sell|pay|purchase|order|get a refund)|\brefunds?\b|\bpayments?\b|\bupi\b/, 'This site only compares prices. Each price links to the store, and you pay there. Payment and refunds are handled by that store.'],
  [/\b(?:3d|motion|animation|background|effects?|slow|lag\w*)\b.*\b(?:off|stop|disable|turn|slow|lag\w*|site|page)\b|\bturn off\b.*\b(?:3d|motion)|\b(?:site|website|page)\b.*\b(?:slow|lag\w*|hang\w*)/, 'Use the “3D motion” button at the top to turn all movement off. That also helps on a slow PC or phone.'],
  [/\b(?:price )?history\b|\blowest ever\b.*\bhow\b/, 'Open any game to see its price history. It starts when this site first saw the game, because stores don’t publish older prices.'],
  [/\bplay ?station plus\b|\bps ?plus\b/, 'Open a game to see if it is in the PS Plus Game Catalogue. It is looked up at that moment, so I can’t list all PS Plus games.'],
  [/\binstall\b.*\b(?:app|site)\b|\bmobile app\b|\bapp\b.*\bphone\b/, 'Open the site in Chrome or Edge and choose “Install” or “Add to Home screen” in the browser’s menu.'],
  [/\b(?:safe|trust(?:ed|worthy)?|legit|genuine|scam|fake)\b/, 'This site only shows prices and links to the official stores. You never pay here, and it never asks for a password: signing in happens at Google.'],
  [/\bwhere (?:do|does|are)\b.*\b(?:prices?|data|info\w*)\b.*\b(?:from|taken|get)\b/, null, 'stores'],
  [/\bhow (?:does|do) (?:this|the|it|your) ?(?:site|website|app|page|chat ?bot|bot)? ?works?\b|\b(?:what(?:'s| is|s)) your name\b|\b(?:need|want|get|some) help\b/, null, 'intro'],
  [/\bwho (?:are|r) you\b|\bare you (?:an? )?(?:ai|bot|human|robot|chatgpt)\b|\bwhat can you do\b|^\s*(?:help|\?)\s*$|\bhow (?:do|can) (?:i|you) use\b|\bwhat (?:is|does) this (?:site|website)\b/, null, 'intro'],
];
const CHIPS = ['Games like GTA under 1000', 'Games that run smoothly on my PC', 'What is free right now?', 'Where is Elden Ring cheapest?'];
const INTRO = 'I’m the helper of this site. I answer from its own game list and live prices. I can suggest games like one you enjoyed, compare prices, set the filters, and add games to your wishlist.';

/** games: Map of games. visible(): what the site shows. record(id): lowest recorded price. freeGames(): Epic's giveaways. */
export function createChat({ games, visible, publicGame, isDuplicate, record, freeGames, needs = () => null, specs = () => null, status, now = Date.now }) {
  /* ---------- recognising titles ---------- */
  let index = null;
  function titles() {
    if (index && index.size === games.size && now() - index.at < 10 * 60e3) return index;
    const full = new Map(), start = new Map(), put = (m, k, id) => { if (k && !m.has(k)) m.set(k, id); };
    const list = [...games.values()].filter((g) => !isDuplicate(g) && Object.values(g.offers).some((o) => o.status === 'ok')).map((g) => ({ id: g.id, name: g.name, p: publicGame(g).popularity })).sort((a, b) => b.p - a.p);
    for (const { id, name, p } of list) {
      const w = simple(name).split(' ');
      put(full, w.join(' '), id);
      if (w[0] === 'the' && w.length > 1) put(full, w.slice(1).join(' '), id);
      const head = simple(name.split(/[:–—]| - /)[0]);
      if (head !== w.join(' ')) put(start, head, id);
      put(start, head.replace(EDITION, ''), id);
      if (p < 1.2) continue;
      for (const from of w[0] === 'the' ? [0, 1] : [0]) for (let n = from + 1; n < w.length; n++) {
        const part = w.slice(from, n), own = part.filter((x) => !COMMON.has(x) && x.length > 1);
        if (own.length >= 2 || (p >= 2.5 && own.length && /^\d+(?:k\d+)?$/.test(w[n])) || (p >= 2.5 && part.length >= 3 && own.length)) put(start, part.join(' '), id);
      }
    }
    return index = { size: games.size, at: now(), full, start, list };
  }
  const lookup = (key) => { const x = titles(); return x.full.get(key) ?? x.start.get(key); };

  /** Titles anywhere in a message, the longest first. A single everyday word ("control") doesn't count. */
  function scan(text) {
    const found = [];
    let rest = text;
    const tokens = [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’.&+-]*/gu)].map((m) => ({ at: m.index, end: m.index + m[0].length, w: simple(m[0]) || m[0], bare: simple(m[0].replace(/'s$/, '')) || m[0] }));
    for (let i = 0; i < tokens.length; i++) {
      for (let n = Math.min(9, tokens.length - i); n > 0; n--) {
        const part = tokens.slice(i, i + n);
        if (text.slice(part[0].at, part.at(-1).end).includes('|')) continue;
        // "Freddy's" can be part of a title, or mean "of Freddy".
        const as = part.map((x) => x.w), words = titles().full.has(as.join(' ')) || titles().start.has(as.join(' ')) ? as : part.map((x) => x.bare);
        const said = words.join(' '), [first, ...more] = words;
        const two = ALIASES[words.slice(0, 2).join(' ')];
        const key = ALIASES[said] ?? (lookup(said) ? [said] : two ? [two, ...words.slice(2)] : [ALIASES[first] ?? first, ...more]).join(' ');
        const alias = key !== said, own = said.split(' ').filter((w) => !COMMON.has(w));
        if (ELSEWHERE[said] && !titles().full.has(said)) found.push({ name: ELSEWHERE[said][0], styles: new Map(ELSEWHERE[said][1].map((s) => [s, 2])), genres: [] });
        else {
          if (!alias && (!own.length ? n < 3 && !(n === 2 && publicGame(games.get(titles().full.get(said)) ?? NONE).popularity > 3) : n === 1 && (said.length < 4 || /^\d+$/.test(said)))) continue;
          const id = lookup(key);
          if (!id || (!alias && n === 1 && publicGame(games.get(id)).popularity < 2.5)) continue;
          // "resident evil villege": a word follows that belongs to the title, with a typing mistake.
          const next = tokens[i + n], longer = next && next.w.length > 3 && !COMMON.has(next.w) && !text.slice(part.at(-1).end, next.at).trim() ? resolve(`${key} ${next.w}`) : null;
          if (longer) { found.push(longer); part.push(next); n++; } else found.push({ id });
        }
        rest = rest.slice(0, part[0].at) + rest.slice(part[0].at, part.at(-1).end).replace(/[^ ]/g, ' ') + rest.slice(part.at(-1).end);
        i += n - 1;
        break;
      }
    }
    return { found, rest };
  }

  /** Letters to change to turn one word into another, up to a limit. */
  function distance(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return most + 1;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
      if (Math.min(...next) > most) return most + 1;
      row = next;
    }
    return row[b.length];
  }
  /** One title written on its own, also with a typing mistake. */
  function resolve(phrase, sure) {
    const key = simple(phrase);
    if (!key) return null;
    const exact = lookup(ALIASES[key] ?? key);
    if (exact) return { id: exact };
    if (key.length < 5 || (key.split(' ').every((w) => COMMON.has(w)) && !(sure && key.length > 8))) return null;
    const most = key.length >= 9 ? 2 : 1;
    let win = null, off = most + 1;
    for (const map of [titles().full, titles().start]) for (const [k, id] of map) {
      const d = distance(key, k, off - 1);
      if (d < off) { off = d; win = id; }
    }
    return win ? { id: win, guess: true } : null;
  }
  /** "cooking games", "games about dinosaurs": a subject to look for in the descriptions. */
  function topicOf(text) {
    const m = text.match(/([\p{L}-]{4,24}) games?\b/u), n = text.match(/\bgames? (?:about|with|on|where (?:i|you)(?: can)?(?: be)?(?: an?)?) (?:an? |the )?([\p{L}-]{4,24})/u);
    return [n?.[1], m?.[1]].find((x) => x && !COMMON.has(simple(x)));
  }
  /** What is left of a question without its everyday words: "cyberpank 2077 price" -> "cyberpank 2077". */
  const leftover = (text) => text.split(/[^\p{L}\p{N}'’]+/u).filter((x) => x && !COMMON.has(simple(x))).join(' ');
  /** The words after "like", "price of" and so on, when no title was recognised. */
  function named(text) {
    const m = text.match(/\b(?:like|similar to|same as|played|finished|completed|loved?|enjoyed|enjoy|price (?:of|for)|cost of|how much (?:is|for|does)|about|cheapest for|where (?:can i |to )?(?:buy|get)|buy|open|get|add|remove|watch|track|when|is)\s+(?:the game |a game called )?([^|?!,.]+)/);
    const phrase = m?.[1].replace(/\b(?:and|but|now|so|then|please|pls|suggest|recommend|give|show|on|to|from|in|for|cost|price|worth|good|cheap(?:er|est)?|is|gets?|goes|games?|right|available|my|wish ?list|it|this|that|one|something|some|me|any|today)\b.*$/, '').trim();
    return phrase && phrase.length > 2 && (/^(?:price|cost)/.test(m[0]) || (lookup(simple(phrase)) && publicGame(games.get(lookup(simple(phrase)))).popularity > 2.5) || !phrase.split(' ').every((w) => COMMON.has(w))) ? phrase : null;
  }

  /* ---------- choosing games ---------- */
  const styles = new Map(); // game id -> its styles, worked out once
  const styleOf = (g) => { let s = styles.get(g.id); if (!s) { if (styles.size > 30000) styles.clear(); styles.set(g.id, s = stylesOf(g.name, g.description)); } return s; };
  /** "Grand Theft Auto V Enhanced" -> "grand theft auto": other parts and editions are no new suggestion. */
  const series = (name) => simple(name.split(/[:–—]| - /)[0]).replace(/ (?:\d+|enhanced|remastered|definitive|complete|deluxe|anniversary|special|ultimate|game of the year|goty|edition|remake|collection|trilogy|online|director).*$/, '').replace(/^the /, '');
  const related = (a, b) => a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);
  const PART = /\b(?:demo|friends? pass|launcher|soundtrack|lite|free access|trial|starter pack|season pass|playtest|beta)\b/i;
  const quality = (g) => Math.min(g.popularity, 8) / 8 + (g.reviews?.count > 200 ? (g.reviews.percent - 70) / 60 : g.metacritic ? (g.metacritic - 70) / 60 : -0.1);

  /**
   * The PC this question is about. reply() sets it at its start and only waits for something in answers that
   * don't choose games, so two visitors can't get in each other's way.
   */
  let machine = null;
  function passes(g, b, f) {
    if (f.run && !runs(f.run, f.spec ?? machine, needs(g))) return false;
    if (f.off && b.discount < f.off) return false;
    if (f.genres?.length > 1 && !f.genres.every((x) => g.genres.includes(x))) return false;
    if (f.upcoming && !(g.released > now())) return false;
    if (f.years) { const y = g.released && new Date(g.released).getFullYear(); if (!(y >= f.years[0] && y <= f.years[1])) return false; }
    const s = f.styles || f.not ? styleOf(g) : null;
    if (f.topic && !new RegExp(`\\b${f.topic.replace(/(?:ing|ies|es|s|y)$/, '')}`, 'i').test(`${g.name} ${g.description ?? ''}`)) return false;
    if (f.styles && !f.styles.every((x) => s.has(x))) return false;
    if (f.not?.some((x) => g.genres.includes(x) || s.has(x))) return false;
    return true;
  }
  /** Can the page's own filters show exactly this? */
  const onPage = (f) => !f.spec && !f.upcoming && !f.topic && !f.styles && !f.not && !f.years && !f.off && !(f.genres?.length > 1) && f.sort !== 'rated';
  const pageFilters = (f) => ({ genre: f.genres?.[0] ?? '', collection: f.collection ?? '', run: f.run ?? '', min: f.min ?? null, max: f.max ?? null, sale: !!f.sale, sort: f.sort ?? 'popular', stores: f.stores ?? STORE_IDS });
  const run = (f, sort = f.sort) => {
    const list = select(visible(), { stores: f.stores, genre: f.genres?.[0], collection: f.collection, min: f.min, max: f.max ?? Infinity, sale: f.sale, sort: sort === 'rated' ? 'popular' : sort ?? 'popular' }).filter(({ game, best: b }) => passes(game, b, f));
    if (sort === 'rated') return list.filter(({ game }) => game.reviews?.count > 2000 || (!game.reviews && game.metacritic)).sort((a, b) => (b.game.reviews?.percent ?? b.game.metacritic) - (a.game.reviews?.percent ?? a.game.metacritic) || b.game.popularity - a.game.popularity);
    return list;
  };

  function alike(subjects, f, skip, most) {
    const known = subjects.map((s) => (s.id ? publicGame(games.get(s.id)) : { name: s.name, genres: s.genres }));
    const own = known.map((g, i) => ({ styles: subjects[i].id ? styleOf(g) : subjects[i].styles, genres: g.genres, series: series(g.name) }));
    const hidden = new Set(skip), used = new Set(), out = [];
    // The best-known 2,500 are plenty to choose from, and quicker.
    const scored = run(f, 'popular').slice(0, 2500).filter(({ game: g }) => !hidden.has(g.id) && !(g.released > now()) && !PART.test(g.name) && !own.some((o) => related(series(g.name), o.series))).map((r) => {
      const mine = styleOf(r.game), why = new Map();
      let score = 0;
      for (const o of own) {
        for (const [s, n] of o.styles) if (mine.has(s)) { const w = n * mine.get(s) / (BROAD.has(s) ? 1.8 : 1); score += w; why.set(s, Math.max(why.get(s) ?? 0, w)); }
        const shared = r.game.genres.filter((x) => o.genres.includes(x)).length;
        score += 1.5 * shared / (new Set([...r.game.genres, ...o.genres]).size || 1);
      }
      return { ...r, why, close: [...why.values()].some((w) => w >= 2), score: score + 1.6 * quality(r.game) };
    }).sort((a, b) => b.score - a.score);
    let left = 0;
    for (const r of scored) {
      const s = series(r.game.name);
      if ([...used].some((u) => related(u, s))) continue;
      if (!r.close && out.some((x) => x.close) && out.length >= 3) { left++; continue; }
      used.add(s);
      if (out.length < most) out.push(r); else left++;
    }
    return { out, left, known };
  }
  const because = (r) => {
    const top = [...r.why].filter(([s]) => s !== 'open world' || !r.why.has('open-world crime')).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s]) => s);
    const text = top.length ? and(top) : r.game.genres.slice(0, 3).join(', ');
    return text && text[0].toUpperCase() + text.slice(1);
  };

  /* ---------- saying it ---------- */
  function inWords(f) {
    const price = f.max != null && f.min != null ? `between ${rupees(f.min)} and ${rupees(f.max)}` : f.max != null ? (f.max === 0 ? 'that cost nothing' : `under ${rupees(f.max)}`) : f.min != null ? `above ${rupees(f.min)}` : '';
    const kind = [...(f.upcoming ? ['upcoming'] : []), ...(f.topic ? [f.topic] : []), ...(f.styles ?? []), ...(f.genres ?? []).map((g) => (g === 'RPG' ? g : g.toLowerCase()))].join(', ');
    return [`${kind ? `${kind} ` : ''}games`, f.collection && `in “${COLLECTIONS[f.collection].name}”`, f.stores && `on ${and(f.stores.map((s) => STORES[s].name), 'disjunction')}`, f.off ? `at least ${f.off}% off` : f.sale && 'on sale', price, f.run && `that ${f.run === 'low' ? 'run' : 'run smoothly'} ${f.spec ? `with ${f.spec.name}` : 'on your PC'}`,
      f.years && (f.years[0] === f.years[1] ? `from ${f.years[0]}` : f.years[0] === 0 ? `from before ${f.years[1] + 1}` : f.years[1] === 9999 ? `from ${f.years[0]} or later` : `from ${f.years[0]} to ${f.years[1]}`), f.not && `without ${and(f.not.map((x) => x.toLowerCase()), 'disjunction')}`].filter(Boolean).join(' ');
  }
  const cards = (list) => list.map((r) => ({ id: r.game.id, why: r.why ? because(r) : r.note ?? '' }));
  const empty = (f) => {
    const wider = [(f.max ?? f.min) != null && { ...f, min: undefined, max: undefined }, f.sale && { ...f, sale: undefined, off: undefined }, f.stores && { ...f, stores: undefined }, f.run === 'smooth' && { ...f, run: 'low' }, f.styles && f.genres && { ...f, genres: undefined }].filter(Boolean).map((x) => [x, run(x).length]).sort((a, b) => b[1] - a[1])[0];
    return `I found no ${inWords(f)}.${wider?.[1] ? ` There ${wider[1] === 1 ? 'is' : 'are'} ${wider[1].toLocaleString('en-IN')} ${wider[1] === 1 ? inWords(wider[0]).replace(/\bgames\b/, 'game').replace('that run ', 'that runs ') : inWords(wider[0])}.` : ''}`;
  };

  function priceText(g) {
    const b = best(g);
    if (!b) return `No store has a price for ${g.name} right now.`;
    const o = g.offers[b.winners[0]], others = offersOf(g).filter((x) => !b.winners.includes(x.id));
    const line = !o.live ? `The last known price of ${g.name} is ${cash(o)} on ${names(b.winners)}. I couldn’t confirm it recently.`
      : o.price === 0 ? `${g.name} is free on ${names(b.winners)}${o.original > 0 ? ', for a limited time' : ''}.`
      : `${g.name} is cheapest on ${names(b.winners)}: ${cash(o)}${discount(o) ? `, ${discount(o)}% off the usual ${o.approx ? o.localOriginal : rupees(o.original)}` : ''}.`;
    const out = g.released > now() ? ` It isn’t out yet: it is expected on ${day(g.released)}.` : '';
    return line + out + (others.length ? `\nElsewhere: ${others.map((x) => `${STORES[x.id].name} ${cash(x)}`).join(', ')}.` : ' No other store here sells it.');
  }
  /** Whether a game runs on a PC, and what it asks for. */
  function runText(g, on, spec) {
    const row = specs(g), side = (r) => r && [r.gpu, r.cpu, r.ram && (r.ram < 1 ? `${Math.round(r.ram * 1024)} MB of memory` : `${r.ram} GB of memory`), r.disk && `${r.disk < 1 ? `${Math.round(r.disk * 1024)} MB` : `${r.disk} GB`} of storage`].filter(Boolean).join('; ');
    if (!row) return `I have no PC requirements for ${g.name}. They come from Steam, and it either doesn’t sell this game or doesn’t say.`;
    const { level, short } = rate(on, needs(g)), part = and(short.map((k) => ({ gpu: 'graphics card', cpu: 'processor', ram: 'memory' })[k])), be = short.length > 1 ? 'are' : 'is', whose = spec ? spec.name : 'your PC';
    const verdict = level === 'smooth' ? `Yes, ${g.name} should run smoothly ${spec ? 'with' : 'on'} ${whose}.` : level === 'low' ? `${g.name} should run ${spec ? 'with' : 'on'} ${whose}, but on low settings: the ${part} ${be} below what is recommended.` : level === 'no' ? `${g.name} probably won’t run well ${spec ? 'with' : 'on'} ${whose}: the ${part} ${be} below the minimum.` : on ? `I can’t tell if ${g.name} runs ${spec ? 'with' : 'on'} ${whose}, because its requirements are too vague.` : `I don’t know your PC yet, so I can’t say if ${g.name} runs on it.`;
    return [verdict, row.min && `Minimum: ${side(row.min)}.`, row.rec && `Recommended: ${side(row.rec)}.`].filter(Boolean).join('\n');
  }
  function buyText(g) {
    const b = best(g), o = b && g.offers[b.winners[0]], t = o?.live && !o.approx ? timing(o, record(g.id)) : null;
    return t ? `${t.title}. ${t.text}` : 'I can’t judge that yet, because there is no confirmed rupee price to compare with.';
  }
  function reviewText(g) {
    const s = [g.reviews && `${g.reviews.percent}% of ${g.reviews.count.toLocaleString('en-IN')} Steam reviews are positive`, g.metacritic && `Metacritic gives it ${g.metacritic}/100`, g.stars && `Xbox players give it ${g.stars.score}/5`].filter(Boolean);
    return s.length ? `${g.name}: ${and(s)}.` : `I have no reviews of ${g.name}.`;
  }

  /** The price slider: { min, max }, without the ends that are left open. */
  const rangeOf = (v) => { const out = {}; for (const k of ['min', 'max']) if (Number.isFinite(v?.[k]) && v[k] >= 0 && v[k] < 1e6 && (k === 'max' || v[k] > 0)) out[k] = v[k]; return out.min > out.max ? {} : out; };
  /** What the page remembers between messages. It comes from the browser, so everything in it is checked. */
  function clean(c) {
    const ids = (v, n) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && games.has(x)).slice(-n) : []);
    const f = {}, v = c?.filters && typeof c.filters === 'object' ? c.filters : {};
    for (const k of ['min', 'max', 'off']) if (Number.isFinite(v[k])) f[k] = v[k];
    if (Array.isArray(v.genres)) { const g = v.genres.filter((x) => Object.hasOwn(GENRES, x)); if (g.length) f.genres = g; }
    for (const k of ['styles', 'not']) if (Array.isArray(v[k])) { const s = v[k].filter((x) => typeof x === 'string' && (Object.hasOwn(GENRES, x) || KNOWN.has(x))).slice(0, 6); if (s.length) f[k] = s; }
    if (Array.isArray(v.stores)) { const s = STORE_IDS.filter((x) => v.stores.includes(x)); if (s.length) f.stores = s; }
    if (Object.hasOwn(COLLECTIONS, v.collection ?? '')) f.collection = v.collection;
    if (Object.hasOwn(SORT_WORDS, v.sort ?? '')) f.sort = v.sort;
    for (const k of ['sale', 'upcoming']) if (v[k] === true) f[k] = true;
    if (Object.hasOwn(RUNS, v.run ?? '')) f.run = v.run;
    if (f.run && v.spec?.gpu > 0) f.spec = { gpu: Number(v.spec.gpu), cpu: Number(v.spec.cpu) || null, ram: Number(v.spec.ram) || null, guess: v.spec.guess === true, name: String(v.spec.name ?? '').slice(0, 80) };
    if (/^[\p{L}-]{4,24}$/u.test(v.topic ?? '')) f.topic = v.topic;
    if (Array.isArray(v.years) && v.years.length === 2 && v.years.every(Number.isInteger)) f.years = v.years;
    const away = Array.isArray(c?.away) ? c.away.filter((x) => Object.hasOwn(ELSEWHERE, x)).slice(0, 3) : [];
    return { kind: ['like', 'list'].includes(c?.kind) ? c.kind : null, typed: c?.typed === true, range: rangeOf(c?.range), filters: f, like: ids(c?.like, 4), away, shown: ids(c?.shown, 40), cards: ids(c?.cards, MOST), game: ids([c?.game], 1)[0] ?? null };
  }

  /**
   * Answers one message with { text, cards: [{ id, why }], act, chips, context }. act is what the page should do:
   * { filters }, { clear }, { open }, { go, label } or { search }. watch(id, on, target) and watches() work on the visitor's wishlist.
   */
  async function reply({ text, context, range, mine = [], pc = null, pcWords = {}, watch, watches }) {
    const slider = rangeOf(range), c = clean(context), said = ` ${text.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim()} `;
    const say = (answer, more = {}) => ({ text: answer, cards: [], chips: [], ...more, stores: more.context?.filters?.stores, context: { ...c, ...more.context, range: slider } });
    const u = understand(text, scan), f = u.filters, has = (re) => re.test(said);
    const get = (id) => publicGame(games.get(id));
    machine = pc;
    const weak = f.weak && !(pc && has(/\bmy\b/)), PC_STORES = ['steam', 'epic'];
    delete f.weak;
    // A PC described in the message. What it leaves out comes from the visitor's own PC, or else from a low-end one.
    const assumed = f.spec && !f.spec.gpu && !pc?.gpu;
    if (weak && !f.spec) f.spec = { ...LOW_END, name: 'a low-end PC' };
    else if (f.spec) f.spec = f.spec.gpu ? { cpu: null, ram: null, ...f.spec } : { ...(pc ?? LOW_END), ...f.spec };
    if (f.run) f.stores ??= PC_STORES;
    const SETUP = { act: { pc: true, label: 'Set up my PC' } };
    let subjects = has(/\b(?:don't|dont|do not|didn't|never) (?:really )?(?:like|enjoy|want|love)\b|\b(?:hate[ds]?|dislike)\b/) && !has(/\b(?:something|games?|anything) like\b|\bsimilar\b|\bwish ?list\b|\bto (?:pay|spend)\b/) ? [] : u.subjects.filter((s, i, all) => all.findIndex((x) => (x.id ?? x.name) === (s.id ?? s.name)) === i);
    let wantsSimilar = has(/\b(?:like|similar|same (?:type|kind|style)|such as|alternatives?|type(?= games?\b)|style|next (?:games? )?after|resembl\w+|compar(?:able|ed) to|who (?:enjoys?|loves?|likes?|plays?)|close to|(?:kids?|son|daughter|brother|sister|wife|husband|friends?|he|she|they|people)(?: who)? (?:really )?(?:loves?|likes?|enjoys?|plays?)|inspired by|after (?:playing|finishing|completing)|play (?:next )?after|fan of|favou?rites?|played|finished|completed|enjoyed|i (?:really |also )?loved?|jaisa|jaisi|jaise)\b/) && !has(/\b(?:would|i'd) like\b(?!.*\blike\b.*\blike\b)/);
    const suggests = has(/\b(?:suggest\w*|recommend\w*|what (?:should|can|to) (?:i )?(?:play|buy)|bored|give me|something|batao|chahiye)\b/);
    let guess = '';
    // "Cheap" is a guess at a price. With the slider set, nothing has to be guessed.
    if (u.loose && slider.max != null) { u.loose = ''; delete f.max; }
    const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    const many = u.text.match(/\b(\d\d?|one|two|three|four|five|six|seven|eight|nine|ten) (?!players?\b)(?:(?!players?\b)[\p{L}-]+ ){0,2}(?:games?|more|suggestions?|options?)\b/u)?.[1];
    const most = many ? Math.min(Math.max(Number(many) || NUMBERS.indexOf(many) + 1, 1), MOST) : CARDS;

    if (has(/^ (?:hi+|hello+|hey+|namaste|hola|yo|good (?:morning|evening|afternoon))\b[ !.]*(?:there|bot|bro)?[ !.]*$/)) return say(`Hi! ${INTRO}`, { chips: CHIPS });
    if (has(/^ (?:ok(?:ay)? )?(?:bye|goodbye|see you|good night|alvida)\b/)) return say('Bye! Come back when you want another game.');
    if (has(/^ (?:thanks?(?: you)?(?: so much)?|thank u|thx|ty|great|nice|cool|ok(?:ay)?|perfect|awesome|good|shukriya|dhanyavaad)[ !.]*$/)) return say('Happy to help. Ask me for another game any time.');
    if (has(/^ (?:reset|clear|start over)(?: (?:everything|all|it))?[ !.]*$|\b(?:clear|reset|remove|undo|cancel)\b.*\bfilters?\b|\bshow (?:me )?(?:(?:all|every) (?:the )?games?|everything)\s*$/)) return say('I cleared the filters. The list shows all games again.', { act: { clear: true }, context: { kind: null, typed: false, filters: {}, shown: [], cards: [] } });

    // "the second one", "it": games mentioned earlier.
    const NTH = /\b(?:(first|second|third|fourth|fifth|last|[1-5](?:st|nd|rd|th))(?![ -]?person)(?: (?:one|game))?|(?:number|no\.?|option|#) ?([1-5]))\b/;
    const nth = said.match(NTH);
    const vague = has(/\b(?:it|its|it's|this|that|this game|that game|the game)\b/);
    if (!subjects.length && nth && !f.sort && c.cards.length) for (const nth of said.matchAll(new RegExp(NTH, 'g'))) {
      const w = nth[1], i = nth[2] ? nth[2] - 1 : w === 'last' ? c.cards.length - 1 : /\d/.test(w) ? parseInt(w, 10) - 1 : ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(w);
      if (c.cards[i]) subjects.push({ id: c.cards[i] });
    }

    /* ----- the visitor's PC ----- */
    if (!subjects.length && !f.spec && has(new RegExp(`\\b(?:what|which|show|check|see|tell|detect|fetch|get|change|edit|update|set ?up|know)\\b.*\\bmy (?:${MACHINE}\\b ?)+[ ?.!]*$|\\b(?:change|edit|update|set ?up)\\b.*\\b(?:my )?(?:${MACHINE}) ?specs?\\b|^ my (?:${MACHINE}\\b ?)+[ ?.!]*$|\\bwhat (?:graphics card|gpu|processor|cpu|ram) do i have\\b`)) && !has(/\bgames?\b|\brun\b|\bplay\b/)) {
      return say(pc ? `This is what I know about your PC: ${[pcWords.gpu, pcWords.cpu, pc.ram && `${pc.ram} GB of memory`].filter(Boolean).join(', ')}.${pc.guess ? ' Browsers don’t say which processor you have, so I guess how fast it is.' : ''}` : 'Your browser didn’t tell me which graphics card you have. Fill in your specs once, and I can say which games run.', { act: { pc: true, label: pc ? 'Change my PC' : 'Set up my PC' }, chips: pc ? ['Games that run smoothly on my PC'] : [], context: { kind: null } });
    }

    if (!subjects.length && has(/\b\d+ ?(?:gb|mb)\b/) && has(/\b(?:storage|space|disk|download|size|big)\b/) && !f.spec) return say('I can’t choose games by their size. For one game I can tell you, for example: “how much storage does Hades need”.');

    /* ----- wishlist ----- */
    const alert = has(/\b(?:(?:alert|notify|tell|inform|remind|email|message|ping|text) me|let me know|be (?:notified|told|alerted|informed))\b.*\b(?:when|if|once|at|under|below)\b|^ (?:alert|notify|remind) me\b|\b(?:alert|notification|reminder)s? (?:for|on|about)\b/), onList = has(/\b(?:wish ?list|watch ?list)\b|\b(?:un)?(?:watch|track|follow)\b|\bsave\b/);
    const off = has(/\b(?:remove|delete|stop|unwatch|untrack|unfollow|take)\b/);
    if (has(/\b(?:show|open|see|view|what(?:'s| is)|check|my)\b.*\b(?:wish ?list)\b/) && !subjects.length && !off && !has(/\b(?:add|put|save)\b/) && !has(/\bhow\b/)) {
      const list = (await watches()).filter((w) => games.has(w.game));
      const priced = list.map((w) => ({ game: get(w.game), target: w.target })).filter((r) => best(r.game));
      return say(list.length ? `You have ${count(list.length, 'game')} on your wishlist.` : 'Your wishlist is empty. Tap the heart on a game, or tell me “add Elden Ring to my wishlist”.', { cards: cards(priced.slice(0, CARDS).map((r) => ({ game: r.game, note: r.target != null ? `Target ${rupees(r.target)}` : 'Any drop' }))), act: { go: '/wishlist', label: 'Open wishlist' }, context: { cards: priced.slice(0, CARDS).map((r) => r.game.id) } });
    }
    const wantsWatch = !has(/\b(?:do not|don't|dont|never|how|what|why)\b.*\b(?:add|put|save|watch|track|alerts?)\b/) && (alert || (onList && has(/^ wish ?list \w|\b(?:add|put|save|watch|track|follow|remove|delete|stop|unwatch|untrack|unfollow)\b/) && !has(/\bhow\b/)));
    if (onList && subjects[0]?.id && has(/^ (?:is|are|do i have|did i)\b/)) {
      const w = (await watches()).find((x) => x.game === subjects[0].id), name = games.get(subjects[0].id).name;
      return say(w ? `Yes, ${name} is on your wishlist${w.target != null ? ` with a target of ${rupees(w.target)}` : ''}.` : `No, ${name} isn’t on your wishlist.`, { chips: w ? [] : ['Add it to my wishlist'], context: { game: subjects[0].id } });
    }
    if (wantsWatch) {
      const at = said.match(/\b(?:at|to|reaches|hits|is|becomes) (?:₹|rs\.? ?)?(\d[\d,]*) (?!%)/);
      if (f.max == null && at && !subjects.some((s) => simple(games.get(s.id)?.name ?? '').split(' ').includes(at[1]))) f.max = value(at[1]);
      if (!subjects.length) { const p = named(u.text.replace(/\b(?:alert|notify|tell|inform|remind|email|message) me\b/, '')), r = p && resolve(p); if (r) subjects = [r]; else if (!p && (vague || !nth) && c.game) subjects = [{ id: c.game }]; }
      const ids = subjects.filter((s) => s.id).map((s) => s.id);
      if (!ids.length) return say('Which game do you mean? For example: “alert me when Elden Ring is under 1500”.');
      const all = and(ids.map((id) => games.get(id).name));
      for (const id of ids) await watch(id, !off, off ? null : f.max ?? null);
      return say(off ? `I took ${all} off your wishlist.` : `${all} ${ids.length > 1 ? 'are' : 'is'} on your wishlist now. You’ll get an alert when ${ids.length > 1 ? 'one gets' : 'it gets'} cheaper${f.max != null ? `, and when ${ids.length > 1 ? 'one' : 'it'} reaches ${rupees(f.max)}` : ''}.`, { changed: true, act: { go: '/wishlist', label: 'Open wishlist' }, cards: off ? [] : ids.slice(0, CARDS).map((id) => ({ id, why: '' })), context: { game: ids[0], cards: ids.slice(0, CARDS) } });
    }

    /* ----- the site itself ----- */
    if (!subjects.length && f.max == null && f.min == null && !f.genres && !f.styles) for (const [re, answer, more] of HELP) {
      if (!has(re)) continue;
      if (answer) return say(answer, more && { act: more });
      if (more === 'intro') return say(INTRO, { chips: CHIPS });
      if (more === 'stores') return say(`Prices come from ${names(STORE_IDS)}. The Nintendo price is the UK price, because Nintendo has no eShop for India.`);
      if (more === 'size') return say(`The site lists ${count(visible().length, 'game')} right now.`);
      const s = status();
      return say(`Popular and watched games are checked most often, and the others take turns. ${s.lastCheck ? `The last check was ${new Date(s.lastCheck).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. ` : ''}A price I couldn’t confirm lately is marked “last known”. Always confirm it at the store before you buy.`);
    }
    if (f.giveaway && !subjects.length) {
      const list = await freeGames();
      return list.length ? say(`Free to keep on Epic Games right now:\n${list.map((x) => `• ${x.title}, until ${day(x.ends)}`).join('\n')}\nThere are also games that are always free to play.`, { chips: ['Show free to play games'] })
        : say('Epic Games has nothing to give away that I know of right now. There are games that are always free to play.', { chips: ['Show free to play games'] });
    }

    /* ----- more of the same ----- */
    if (!subjects.length && !f.genres && !f.styles) { const x = topicOf(u.rest); if (x) f.topic = x; }
    const more = has(/^ (?:(?:show|give|suggest|tell) (?:me )?)?(?:some |any |a few |\d\d? )?(?:more|others?|another|next|different|else|aur)(?: (?:one|ones|games?|options?|suggestions?))?(?: please)?[ ?.!]*$|\b(?:what|anything|something) else\b|\balready (?:played|have|own|finished|bought)\b|\b(?:played|have|own|finished|bought) .*\balready\b/) && !u.subjects.length;
    if (more && c.kind) subjects = []; // "I played the second one already"
    const cheaper = has(/^ (?:it's |that's |its |thats )?(?:way |a bit )?too (?:expensive|costly|much|pricey)\b|^ (?:show |give |suggest )?(?:me )?(?:any(?:thing)? |something |some )?(?:cheaper|less expensive)(?: ones?| games?| options?)?[ ?.!]*$/) && c.cards.length > 0 || (c.cards.length > 0 && !u.subjects.length && f.max == null && !f.stores && has(/\b(?:cheaper|less expensive)\b/) && !has(/\b(?:get|it|ever|become|where|which|than|will)\b/));
    // Cheaper than the middle one of the games just shown.
    if (cheaper) { const p = c.cards.map((id) => best(get(id), c.filters.stores)?.price).filter((x) => x != null).sort((a, b) => a - b); f.max = Math.max(0, Math.ceil(p[Math.floor(p.length / 2)] ?? 1) - 1); }
    // "Any price" takes a limit away again.
    const drop = [...(has(/\b(?:any|no) (?:price|budget|limit|max\w*)\b|\bprice doesn't matter\b/) ? ['min', 'max', 'off'] : []), ...(has(/\b(?:any|all) (?:platforms?|stores?|consoles?)\b/) ? ['stores'] : []), ...(has(/\b(?:any|all) (?:genres?|types?|kinds?)\b/) ? ['genres', 'styles', 'topic'] : [])];
    const merge = () => { const x = { ...c.filters, ...f }; for (const k of drop) if (!(k in f)) delete x[k]; if (f.not) for (const k of ['genres', 'styles']) if (x[k]) x[k] = x[k].filter((v) => !f.not.includes(v)); return x; };
    /**
     * The slider counts for every list and suggestion. A price in the message wins, also for the messages that
     * build on it, until the slider is moved again.
     */
    let typed = false;
    const priced = (use, again) => {
      const moved = slider.min !== c.range.min || slider.max !== c.range.max;
      typed = f.min != null || f.max != null || drop.includes('max') || (again && c.typed && !moved);
      if (typed) { if (use.min > use.max) delete use.min; return use; }
      delete use.min; delete use.max;
      return use.collection === 'free' ? use : { ...use, ...slider };
    };
    const inRange = has(/\b(?:in|within|for|from|on) (?:my|this|that|the|new) (?:selected |price |new )*(?:range|budget|slider)\b/);
    const refining = (Object.keys(f).length > 0 || drop.length > 0 || inRange) && !subjects.length && c.kind && !(wantsSimilar && named(u.text)) && !f.topic && (!(suggests || f.genres || f.styles || f.collection || has(/\bgames?\b/)) || (inRange && !Object.keys(f).length) || has(/^ (?:and|but|only|just|what about|how about|now|also|make it|of (?:those|these)|from (?:those|these)|which of)\b/) || has(/\b(?:those|these|them|ones?)\b/));

    /* ----- which game is meant ----- */
    const priceAsk = !inRange && has(/\b(?:price|cost|costs|how much|cheapest|where (?:can|to|should|is|do)|buy|kitne|kitna|rate)\b/), about = has(/\b(?:about|tell me|details?|info\w*|what is|what's|describe|genre|developer|who made|when (?:was|is|did|does)|release)\b/);
    const compare = has(/\b(?:compare|vs\.?|versus|or|better|difference)\b/), openIt = has(/\b(?:open|go to|take me to)\b|\bshow\b.*\bpage\b/);
    if (!subjects.length && c.game && !c.kind) {
      if (cheaper || (wantsSimilar && !named(u.text) && !f.topic)) { subjects = [{ id: c.game }]; wantsSimilar = true; }
      else if (Object.keys(f).length && Object.keys(f).every((k) => k === 'stores') && !has(/\bgames?\b/)) subjects = [{ id: c.game }];
    }
    if (!subjects.length && wantsSimilar && !named(u.text) && !c.kind && !Object.keys(f).length) return say('Which game do you mean? For example: “games like Hades”.');
    if (!subjects.length && !more && !refining) {
      const topic = f.genres || f.styles || f.topic, asks = f.run || wantsSimilar || priceAsk || about || openIt;
      let phrase = asks && named(u.text), r = phrase && resolve(phrase);
      if (!r && asks) { const p = leftover(u.text), x = p && resolve(p); if (x) { r = x; phrase = p; } }
      // "hollow night price": everyday words, but the question can only be about a title.
      if (!r && !topic) { const p = said.match(/^ ([\p{L}\p{N}' ]+?) (?:price|cost|rate)[ ?]*$/u)?.[1], x = p && resolve(p, true); if (x) { r = x; phrase = p; } }
      if (r?.guess && about && !priceAsk && !openIt && phrase.length < 8) r = null; // "tell me about india"
      if (f.topic || (topic && (!r || r.guess))) phrase = r = null; // "I like football" is about a kind of game
      if (r) { subjects = [r]; if (r.guess) guess = `I took “${phrase}” to mean ${games.get(r.id).name}. `; }
      else if (phrase && (wantsSimilar || (!Object.keys(f).length && (priceAsk || openIt || has(/\b(?:about|developer|who made|release)\b/))))) return say(`I don’t have “${phrase}” in the list. I can look for it in all stores.`, { act: { search: phrase, label: `Search all stores for “${phrase}”` }, chips: ['Most popular games'] });
      else if (c.game && !Object.keys(f).some((k) => !['stores', 'collection', 'sale', 'run', 'spec'].includes(k) && f[k] !== 'price') && (vague || has(/\b(?:reviews?|rating|worth|history|wait|sale end)\b/))) subjects = [{ id: c.game }];
      else if (!r && !Object.keys(f).length && !suggests) { const whole = resolve(u.text.replace(/[?!.|]/g, ' ')); if (whole) { subjects = [whole]; if (whole.guess) guess = `I took that to mean ${games.get(whole.id).name}. `; } }
    }
    if (!subjects.length && vague && priceAsk && !Object.keys(f).some((k) => f[k] !== 'price')) return say('Which game do you mean?');
    const here = subjects.filter((s) => s.id), g = here[0] && get(here[0].id);

    if (f.run && !f.spec && !pc && !here.length) return say('I don’t know your PC yet: your browser didn’t say which graphics card it has. Fill in your specs once, or tell me here, like “games for a GTX 1650 with 8 GB RAM”.', SETUP);

    /* ----- games like ... ----- */
    const again = (more || refining || cheaper) && c.kind === 'like' && !subjects.length;
    if ((subjects.length && (wantsSimilar || (suggests && !priceAsk) || (has(/\bgames?\b/) && u.loose))) || again) {
      const from = again ? [...c.like.map((id) => ({ id })), ...c.away.map((k) => ({ name: ELSEWHERE[k][0], styles: new Map(ELSEWHERE[k][1].map((s) => [s, 2])), genres: [] }))] : subjects;
      const use = priced(again ? merge() : { ...f }, again);
      if (!use.stores && mine.length && !again) use.stores = mine;
      delete use.sort;
      const { out, left, known } = alike(from, use, more ? c.shown : [], most);
      const liked = and(known.map((x) => x.name)), rest = inWords({ ...use, genres: undefined, styles: undefined }), kind = inWords(use);
      const next = { kind: 'like', typed, filters: use, like: from.filter((s) => s.id).map((s) => s.id), away: Object.keys(ELSEWHERE).filter((k) => from.some((s) => s.name === ELSEWHERE[k][0])), shown: [...(more ? c.shown : []), ...out.map((r) => r.game.id)], cards: out.map((r) => r.game.id), game: null };
      if (!out.length) return say(`${guess}${more ? `I have no more games like ${liked}` : `I found nothing like ${liked}`}${rest === 'games' ? '' : ` among ${kind}`}. Try a higher price or another platform.`, { context: next });
      const loose = !out[0].close;
      return say(`${guess}${loose ? `I don’t know a very close match for ${liked}, but these share its genres` : `${more ? 'More' : 'Because you like'} ${more ? `games like ${liked}` : `${liked}, try these`}`}${kind === 'games' ? '' : `. I only looked at ${kind}`}${u.loose ? ', because you asked for cheap ones' : ''}:`, { cards: cards(out), chips: [left > 0 && 'More', use.max == null && 'Under 1000', !use.sale && 'Only on sale'].filter(Boolean), context: next });
    }

    /* ----- one game, or a few ----- */
    if (subjects.length && !here.length) return say(`${subjects[0].name} isn’t on this site, because none of its stores sells it. I can suggest games like it.`, { chips: [`Games like ${subjects[0].name}`] });
    if (here.length > 1 && (compare || priceAsk || !Object.keys(f).length)) {
      const list = here.slice(0, 4).map((s) => get(s.id)), priced = list.filter((x) => best(x)).sort((a, b) => best(a).price - best(b).price);
      const lines = list.map((x) => { const b = best(x), o = b && x.offers[b.winners[0]]; return `• ${x.name}: ${o ? `${cash(o)} on ${names(b.winners)}` : 'no price right now'}${x.reviews ? `, ${x.reviews.percent}% positive on Steam` : x.metacritic ? `, Metacritic ${x.metacritic}` : ''}`; });
      const rated = list.filter((x) => x.reviews?.count > 200).sort((a, b) => b.reviews.percent - a.reviews.percent);
      return say(`${lines.join('\n')}${priced.length > 1 && best(priced[0]).price < best(priced[1]).price ? `\n${priced[0].name} is ${list.length > 2 ? 'the cheapest' : 'cheaper'}` : ''}${priced.length > 1 && rated.length > 1 && rated[0].reviews.percent > rated[1].reviews.percent && best(priced[0]).price < best(priced[1]).price ? `, and ${rated[0].id === priced[0].id ? 'also ' : `${rated[0].name} is `}${list.length > 2 ? 'the best' : 'better'} reviewed.` : priced.length > 1 && best(priced[0]).price < best(priced[1]).price ? '.' : ''}`, { cards: priced.map((x) => ({ id: x.id, why: '' })), context: { cards: priced.map((x) => x.id), game: null, kind: null } });
    }
    if (g) {
      const tell = (answer, extra = {}) => say(guess + answer, { cards: [{ id: g.id, why: '' }], chips: [`Games like ${g.name}`, 'Should I buy it now?', 'Add it to my wishlist'], ...extra, context: { game: g.id, cards: [g.id], kind: null } });
      if (openIt) return tell(`Opening ${g.name}.`, { act: { open: g.id }, cards: [] });
      if (f.run || has(/\b(?:requirements?|specs?|specifications?|requires?|storage|file size|how (?:big|many gb)|(?:what|which) (?:graphics card|gpu|processor|cpu)|how much (?:ram|memory|space|storage))\b/)) return tell(runText(g, f.spec ?? pc, f.spec), { act: f.run && !f.spec && !pc && specs(g) ? SETUP.act : undefined, chips: [`Games like ${g.name}${f.run ? ' that run on my PC' : ''}`, 'Games that run smoothly on my PC'] });
      if (has(/\b(?:fps|gb|how (?:long|big|many hours)|hours|cheats?|mods?|walkthrough|tips|trophies|achievements|ending|servers?|crossplay|cross-?platform)\b/)) return tell(`I don’t know that about ${g.name}. The site only has its prices, reviews, genre, release date, PC requirements and a short description. The store page has more details.`);
      if (f.collection === 'free' || (f.giveaway && !priceAsk)) { const o = offersOf(g).filter((x) => x.price === 0); return tell(o.length ? `Yes, ${g.name} is free on ${names(o.map((x) => x.id))}${o.some((x) => x.original > 0) ? ', for a limited time' : ''}.` : `No, ${g.name} isn’t free. ${priceText(g)}`); }
      if (has(/\b(?:should i|worth|good time|right time|wait|good deal|buy (?:it )?now|kharid\w*)\b/)) return tell(`${priceText(g)}\n${buyText(g)}${g.reviews ? `\n${reviewText(g)}` : ''}`);
      if (has(/\b(?:lowest ever|all[ -]time low|history|cheapest ever|lowest (?:price )?ever|ever been|past prices?)\b/)) {
        const r = record(g.id);
        return tell(r ? `The lowest price this site recorded for ${g.name} is ${rupees(r.low)}, on ${day(r.lowAt)}. It has been recording since ${day(r.since)}. ${priceText(g)}` : `There is no price history of ${g.name} yet. ${priceText(g)}`);
      }
      if (f.collection === 'gamepass') return tell(g.pass?.length ? `Yes, ${g.name} is in ${and(g.pass.map((p) => ({ console: 'Xbox Game Pass on console', pc: 'PC Game Pass', essential: 'Game Pass Essential', ea: 'EA Play' })[p]))}.\n${priceText(g)}` : `I don’t see ${g.name} in Game Pass or EA Play.\n${priceText(g)}`);
      if (f.sale || f.collection === 'ending') { const on = offersOf(g).filter((o) => discount(o) > 0); return tell(on.length ? `Yes, ${g.name} is on sale: ${and(on.map((o) => `${cash(o)} on ${STORES[o.id].name} (${discount(o)}% off${o.ends && Date.parse(o.ends) > now() ? `, until ${day(o.ends)}` : ''})`))}.` : `No, ${g.name} isn’t on sale right now. ${priceText(g)}`); }
      const kinds = [...(f.genres ?? []), ...(f.styles ?? [])];
      if (kinds.length && has(/\b(?:is|does|has|have|are|can)\b/) && !priceAsk) {
        const yes = kinds.filter((k) => g.genres.includes(k) || styleOf(g).has(k));
        return tell(`${yes.length ? `Yes, ${g.name} counts as ${and(yes.map((x) => x.toLowerCase()))}.` : `The stores don’t list ${g.name} as ${and(kinds.map((x) => x.toLowerCase()), 'disjunction')}.`} Genre: ${g.genres.join(', ') || 'not known'}.\n${priceText(g)}`);
      }
      if (f.stores?.length && !wantsSimilar) {
        const on = f.stores.filter((s) => g.offers[s]?.status === 'ok');
        return tell(on.length ? `${g.name} costs ${and(on.map((s) => `${cash(g.offers[s])} on ${STORES[s].name}${g.offers[s].live ? '' : ' (last known price)'}`))}.\n${priceText(g)}` : `I have no price for ${g.name} on ${and(f.stores.map((s) => STORES[s].name), 'disjunction')}. It may not be sold there.\n${priceText(g)}`);
      }
      if (has(/\b(?:reviews?|rating|rated|good|any good|metacritic|score)\b/)) return tell(`${has(/\bmetacritic\b/) && !g.metacritic ? 'I have no Metacritic score for this one. ' : ''}${reviewText(g)}\n${priceText(g)}`);
      if (has(/\b(?:when|out|released?|coming|launch\w*)\b/) && !priceAsk) return tell(g.released ? (g.released > now() ? `${g.name} isn’t out yet. It is expected on ${day(g.released)}.` : `The stores give ${day(g.released)} as the release date of ${g.name}. It can differ between platforms.`) : `I don’t know the release date of ${g.name}.`);
      if (about && !priceAsk) return tell([g.description && (g.description.length > 420 ? `${g.description.slice(0, 420).replace(/\s+\S*$/, '')}…` : g.description), g.genres.length && `Genre: ${g.genres.join(', ')}.`, g.developer && `Made by ${g.developer}.`, g.released && (g.released > now() ? `Expected on ${day(g.released)}.` : `Released on ${day(g.released)}.`), priceText(g)].filter(Boolean).join('\n'));
      if (f.max != null && best(g)) return tell(`${best(g).price <= f.max ? 'Yes.' : 'No, not right now.'} ${priceText(g)}`);
      return tell(priceText(g));
    }

    /* ----- filters and suggestions ----- */
    if (Object.keys(f).length || more || refining || inRange || has(/\b(?:suggest\w*|recommend\w*|best|good|popular|top)\b.*\bgames?\b/) || (suggests && has(/\b(?:play|games?|buy|bored)\b/))) {
      const again = (more || refining || cheaper) && c.kind === 'list', use = priced(again ? merge() : { ...f }, again);
      if (more && !c.kind) return say('More of what? Tell me a game you liked, or a type of game and a price.', { chips: CHIPS });
      const ownStores = !use.stores && mine.length && !again;
      if (ownStores) use.stores = mine;
      const list = run(use), seen = new Set(more ? c.shown : []);
      if (!list.length) return say(empty(use), { chips: ['Clear the filters'], context: { kind: 'list', typed, filters: use, shown: [], cards: [] } });
      // Ordered as asked. Otherwise well-liked games first, one of each series.
      // Stores name a game's main genres first, so a horror game comes before one that is only a little scary.
      const aside = (g) => (use.genres ?? []).reduce((n, x) => n + 0.3 * Math.min(g.genres.indexOf(x), 3), 0);
      const ranked = use.sort ? list : list.map((r) => ({ ...r, s: quality(r.game) - aside(r.game) + (use.styles ?? []).reduce((n, x) => n + 0.35 * styleOf(r.game).get(x), 0) + (use.sale ? r.best.discount / 250 : 0) })).sort((a, b) => b.s - a.s);
      // The very cheapest are mostly games nobody has heard of, so known ones go first.
      if (['price', 'discount', 'newest'].includes(use.sort)) ranked.sort((a, b) => (b.game.popularity > 3.5) - (a.game.popularity > 3.5));
      const out = [], used = [];
      for (const r of ranked) {
        const s = series(r.game.name);
        if (seen.has(r.game.id) || PART.test(r.game.name) || used.some((x) => related(x, s)) || (r.game.released > now() && !use.upcoming && !use.collection && !use.years)) continue;
        used.push(s); out.push(r);
        if (out.length === most) break;
      }
      const page = onPage(use), apply = page && !suggests && !more && Object.keys(use).length > 0;
      const order = use.sort ? `, ${SORT_NAMES[use.sort]}` : '';
      const context = { kind: 'list', typed, filters: use, shown: [...seen, ...out.map((r) => r.game.id)], cards: out.map((r) => r.game.id), game: null };
      if (!out.length) return say(`Those were all the ${inWords(use)} I would suggest.`, { act: page ? { offer: pageFilters(use), label: `Show all ${list.length.toLocaleString('en-IN')} in the list` } : undefined, context });
      const notes = [ownStores && 'That is the platform you chose under “I play on”.', u.solo && 'I can’t tell which games are only for one player, so check that at the store.', u.loose && `I took “cheap” to mean under ${rupees(CHEAP)}. Tell me another price if you like.`, assumed && 'You didn’t name a graphics card, so I assumed one that is built into the processor.', use.run && !use.spec && pc?.guess && list.length < 40 && 'I had to guess your processor. Fill it in under “My PC” for a better answer.', use.run && 'This is an estimate from the requirements on Steam.'].filter(Boolean).join(' ');
      return say(`${!Object.keys(use).length ? `${more ? 'More games' : 'Games'} that are popular and well reviewed right now` : apply ? `I set the filters: ${count(list.length, 'result')} for ${inWords(use)}${order}. Some to start with` : `${more ? 'More' : 'I suggest these'} from ${count(list.length, 'result')} for ${inWords(use)}${order}`}:${notes ? `\n${notes}` : ''}`, {
        cards: cards(out.map((r) => ({ game: r.game, note: use.styles ? '' : r.game.genres.slice(0, 2).join(', ') }))),
        act: apply ? { filters: pageFilters(use) } : page ? { offer: pageFilters(use), label: `Show all ${list.length.toLocaleString('en-IN')} in the list` } : undefined,
        chips: [list.length > out.length && 'More', use.max == null && 'Under 1000', !use.sale && 'Only on sale'].filter(Boolean), context });
    }
    return say('I didn’t understand that. I can only help with the games and prices on this site. Try one of these, or name a game.', { chips: CHIPS });
  }

  return { reply };
}

