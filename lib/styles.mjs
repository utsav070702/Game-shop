// What the chatbot knows about games beyond the stores' broad genres: how they play, and what people call them.

/**
 * ask = how visitors say it, text = clues in a game's own description, games = well-known examples (the start of
 * the title). The examples matter most: "Action" covers thousands of games, but few of them play like GTA.
 */
const STYLES = {
  'open-world crime': { ask: /gangsters?|crime|mafia|heists?/, text: /\b(gangsters?|mafia|heists?|criminal (underworld|empire)|crime (family|syndicate|lord))\b/i,
    games: 'grand theft auto, mafia, saints row, sleeping dogs, watch dogs, just cause, yakuza, like a dragon, red dead redemption, cyberpunk 2077, payday, crime boss, scarface, la noire' },
  'open world': { ask: /open[ -]?world|sandbox/, text: /\bopen[- ]world\b/i,
    games: 'grand theft auto, red dead redemption, just cause, watch dogs, saints row, cyberpunk 2077, far cry, assassins creed, the witcher 3, horizon, ghost of tsushima, ghost of yotei, elden ring, the elder scrolls, fallout, starfield, days gone, dying light, mad max, middle earth, hogwarts legacy, the legend of zelda breath, the legend of zelda tears, forza horizon, marvels spider man, kingdom come, no mans sky, dead island, sleeping dogs, mafia, metal gear solid 5, death stranding' },
  soulslike: { ask: /souls ?-?(like|borne|type)?s?|(?:very )?hard(?:est)?|difficult|challenging/, text: /\bsouls-?like\b/i,
    games: 'elden ring, dark souls, demons souls, sekiro, lies of p, nioh, bloodborne, the surge, mortal shell, lords of the fallen, black myth wukong, wo long, remnant, star wars jedi, code vein, steelrising, another crabs treasure, the first berserker, stellar blade, thymesia, wuchang' },
  metroidvania: { ask: /metroid ?-?vanias?/, text: /\bmetroid-?vania\b/i,
    games: 'hollow knight, ori and the, dead cells, blasphemous, metroid, castlevania, prince of persia the lost crown, axiom verge, guacamelee, ender lilies, nine sols, salt and sanctuary, bloodstained, steamworld dig, animal well, tevi, afterimage' },
  roguelike: { ask: /rogue ?-?(like|lite)s?/, text: /\brogue-?(like|lite)/i,
    games: 'hades, dead cells, slay the spire, balatro, the binding of isaac, vampire survivors, risk of rain, enter the gungeon, returnal, rogue legacy, cult of the lamb, darkest dungeon, spelunky, noita, monster train, brotato' },
  'story-driven': { ask: /story|narrative|emotional|cinematic|choices?/, text: /\b(narrative-driven|story-driven|emotional (story|journey)|interactive (drama|story)|choices (matter|shape))\b/i,
    games: 'the last of us, god of war, red dead redemption, detroit, heavy rain, beyond two souls, life is strange, the walking dead, uncharted, a plague tale, firewatch, the witcher 3, mafia, tell me why, what remains, hellblade, senuas saga, until dawn, the wolf among us, disco elysium, clair obscur, dispatch, the quarry, as dusk falls, death stranding, alan wake' },
  'cinematic adventure': { ask: /treasure|exploration|adventurous/, text: /\b(treasure hunt|action-adventure)\b/i,
    games: 'uncharted, tomb raider, rise of the tomb raider, shadow of the tomb raider, god of war, the last of us, horizon, ghost of tsushima, ghost of yotei, indiana jones, star wars jedi, a plague tale, marvels spider man, assassins creed, ratchet, days gone, prince of persia, control, hellblade' },
  superhero: { ask: /super ?-?heroe?s?|marvel|dc|comics?/, text: /\b(super ?hero(es)?|marvel|dc comics|gotham)\b/i,
    games: 'marvels, batman, spider man, lego marvel, lego batman, lego dc, injustice, gotham knights, suicide squad, infamous, midnight suns, invincible' },
  'fantasy RPG': { ask: /fantasy|magic|dragons?|wizards?|medieval/, text: /\b(fantasy (rpg|world|adventure)|sorcer|wizards?|dragons|medieval)\b/i,
    games: 'the elder scrolls, the witcher, baldurs gate, divinity, dragon age, dragons dogma, elden ring, hogwarts legacy, kingdom come, pillars of eternity, avowed, dark souls, gothic, greedfall, final fantasy, middle earth, pathfinder, the legend of zelda' },
  'party RPG': { ask: /crpgs?|party[ -]based/, text: /\b(crpg|party-based|isometric rpg)\b/,
    games: 'baldurs gate, divinity, pathfinder, pillars of eternity, dragon age, wasteland, disco elysium, solasta, warhammer 40000 rogue trader, planescape, icewind dale, neverwinter, shadowrun, tyranny, mass effect, expeditions rome, clair obscur' },
  'sci-fi RPG': { ask: /cyberpunk|dystopian?|post[ -]?apocalyp\w+/, text: /\b(cyberpunk|dystopian|post-apocalyptic)\b/,
    games: 'cyberpunk 2077, deus ex, fallout, mass effect, the outer worlds, starfield, the ascent, system shock, wasteland, bioshock, prey, metro exodus, stalker 2, atomic heart, ghostrunner' },
  'survival horror': { ask: /survival horror/, text: /\bsurvival horror\b/,
    games: 'resident evil, silent hill, dead space, the evil within, alan wake, the callisto protocol, signalis, cronos, alone in the dark, tormented souls, alien isolation, the last of us, amnesia, fatal frame, crow country, daymare' },
  JRPG: { ask: /jrpgs?|anime|manga|japanese/, text: /\b(jrpg|anime|manga)\b/i,
    games: 'final fantasy, persona, dragon quest, tales of, xenoblade, octopath, metaphor, shin megami, ni no kuni, chrono trigger, sea of stars, trails, the legend of heroes, ys, scarlet nexus, code vein, naruto, dragon ball, one piece, demon slayer, jujutsu, attack on titan, kingdom hearts, nier, bleach, fire emblem, clair obscur, genshin' },
  'loot and slash': { ask: /hack (and|n|&) slash|dungeons?|arpgs?|loot(er)?/, text: /\b(hack[- ](and|n|&)[- ]slash|dungeon[- ]crawl|action rpg)/i,
    games: 'diablo, path of exile, torchlight, grim dawn, last epoch, minecraft dungeons, titan quest, wolcen, warhammer chaosbane, victor vran, borderlands, no rest for the wicked, v rising' },
  'monster hunting': { ask: /monster hunt\w*/, text: /\bhunt (down )?(giant |massive |fearsome )?(monsters|beasts)\b/i, games: 'monster hunter, wild hearts, dauntless, god eater, toukiden, horizon' },
  'military shooter': { ask: /military|war|army|soldiers?|ww2|ww1|world war/, text: /\b(military|world war|ww2|soldiers|battlefields?|warfare)\b/i,
    games: 'call of duty, battlefield, tom clancys rainbow, tom clancys ghost recon, tom clancys the division, medal of honor, insurgency, arma, hell let loose, squad, enlisted, sniper elite, ready or not, metal gear solid, spec ops, isonzo, delta force, world war 3' },
  'competitive shooter': { ask: /competitive|e-?sports|tactical shooters?/, text: /\b(hero shooter|tactical shooter|5v5|team-based shooter)\b/i,
    games: 'counter strike, tom clancys rainbow six siege, overwatch, apex legends, valorant, team fortress, the finals, marvel rivals, splitgate, paladins, halo infinite, call of duty, battlefield, destiny 2, xdefiant, deadlock' },
  'battle royale': { ask: /battle ?-?royales?/, text: /\bbattle royale\b/i, games: 'fortnite, pubg, apex legends, call of duty warzone, naraka, fall guys, super people, ring of elysium, battlefield redsec, spellbreak' },
  'action shooter': { ask: /fast[ -]paced|boomer shooters?/, text: /\b(run[- ]and[- ]gun|fast-paced (fps|shooter)|looter[- ]shooter)\b/i,
    games: 'doom, wolfenstein, titanfall, borderlands, bioshock, half life, halo, far cry, metro, destiny 2, rage 2, ultrakill, prey, dishonored, crysis, bulletstorm, warhammer 40000 boltgun, dusk, serious sam, shadow warrior, high on life, quake, atomic heart, robocop, helldivers, warframe, stalker 2' },
  zombie: { ask: /zombies?|undead|infected/, text: /\b(zombies?|undead|infected)\b/i,
    games: 'dying light, dead island, the last of us, days gone, left 4 dead, state of decay, resident evil, world war z, back 4 blood, 7 days to die, project zomboid, dead rising, the walking dead, dayz, how to survive' },
  horror: { ask: /horror|scar(?:y|iest)|creepy|spooky|ghosts?/, text: /\b(survival horror|psychological horror|horror game|terrifying)\b/i,
    games: 'resident evil, silent hill, outlast, dead space, alien isolation, phasmophobia, dead by daylight, amnesia, the evil within, until dawn, little nightmares, layers of fear, alan wake, soma, the callisto protocol, poppy playtime, five nights, lethal company, visage, signalis, reanimal, still wakes the deep, cronos' },
  'survival-crafting': { ask: /craft(ing)?|base ?-?building|survive/, text: /\b(survival (game|sandbox|crafting)|craft(ing)? (tools|weapons|and build)|gather resources|build (a|your) base)\b/i,
    games: 'minecraft, terraria, valheim, rust, ark, subnautica, no mans sky, the forest, sons of the forest, raft, grounded, dont starve, palworld, conan exiles, enshrouded, green hell, 7 days to die, the long dark, core keeper, astroneer, abiotic factor, starbound, dune awakening, satisfactory, deep rock, once human, lego fortnite, dragon quest builders' },
  cozy: { ask: /relax(ing|ed)?|cou?zy|chill|calm|peaceful|stress/, text: /\b(relax(ing)?|cozy|cosy|peaceful|wholesome)\b/i,
    games: 'stardew valley, animal crossing, coral island, unpacking, a short hike, spiritfarer, dorfromantik, disney dreamlight, powerwash, slime rancher, my time at, dave the diver, tiny glade, a little to the left, sun haven, hello kitty island, journey, abzu, townscaper, dredge, wylde flowers, moonlighter' },
  farming: { ask: /farm(ing)?|farm life/, text: /\b(farm(ing)?|harvest(ing)? crops|crops)\b/i, games: 'stardew valley, farming simulator, coral island, animal crossing, harvest moon, story of seasons, my time at, ranch simulator, sun haven, harvestella, graveyard keeper, roots of pacha, fae farm, slime rancher, rune factory' },
  'city building': { ask: /city ?-?build(ing|ers?)?|build (a|my) city|management|tycoon/, text: /\b(city[- ]build(er|ing)|tycoon|management (sim|game)|colony)\b/i,
    games: 'cities skylines, simcity, anno, frostpunk, tropico, manor lords, against the storm, planet zoo, planet coaster, two point, jurassic world evolution, rimworld, oxygen not included, banished, timberborn, surviving mars, prison architect, football manager, rollercoaster tycoon, parkitect, dwarf fortress, foundation' },
  factory: { ask: /factory|automation/, text: /\b(automat(e|ion)|build factories|factory)\b/i, games: 'factorio, satisfactory, dyson sphere program, shapez, mindustry, captain of industry, techtonica, foundry' },
  'life simulation': { ask: /life sim\w*|like real life/, text: /\blife sim(ulation|ulator)?\b/i, games: 'the sims, inzoi, animal crossing, stardew valley, tomodachi, disney dreamlight, my time at, bitlife, paralives' },
  'vehicle simulation': { ask: /trucks?|flying|planes?|flight|trains?|bus/, text: /\b(flight sim|truck(s|ing)|cockpit|realistic (driving|flight))\b/i,
    games: 'euro truck, american truck, microsoft flight simulator, snowrunner, mudrunner, bus simulator, train sim, farming simulator, construction simulator, aerofly, x plane, war thunder, expeditions a mudrunner' },
  'grand strategy': { ask: /(grand|turn[ -]based|real[ -]time) strategy|rts|4x|empires?|tactics|tactical|turn[ -]based/, text: /\b(grand strategy|4x|real-time strategy|turn-based (strategy|tactic))/i,
    games: 'sid meiers civilization, age of empires, age of mythology, total war, crusader kings, europa universalis, hearts of iron, stellaris, xcom, company of heroes, starcraft, humankind, endless, age of wonders, command and conquer, stronghold, victoria, warhammer 40000 dawn of war, northgard, into the breach, fire emblem, advance wars' },
  'open-road racing': { ask: /street rac\w+|arcade rac\w+/, text: /\b(street rac(ing|er)|open[- ]world racing|supercars)\b/i, games: 'forza horizon, need for speed, the crew, burnout, test drive unlimited, midnight club, driver, wreckfest, asphalt, hot wheels, grid, dirt 5' },
  'racing simulation': { ask: /(sim|realistic|real) rac\w+|formula ?(1|one)|f1|rally/, text: /\b(racing sim|formula (1|one)|motorsport|rally)\b/i, games: 'f1, assetto corsa, forza motorsport, gran turismo, dirt rally, project cars, wrc, ea sports wrc, iracing, automobilista, rfactor, le mans, motogp, ride' },
  'kart racing': { ask: /karts?/, text: /\bkart/i, games: 'mario kart, crash team racing, sonic racing, team sonic racing, kartrider, nickelodeon kart, disney speedstorm, garfield kart, hot wheels' },
  football: { ask: /football|soccer/, text: /\b(football|soccer)\b/i, games: 'ea sports fc, efootball, football manager, captain tsubasa, pro evolution, ufl, rematch, fifa' },
  cricket: { ask: /cricket/, text: /\bcricket (game|match|team|academy)/i, games: 'cricket, don bradman, ashes cricket, big bash, ea sports cricket' },
  basketball: { ask: /basketball|nba/, text: /\b(basketball|nba)\b/i, games: 'nba' },
  'wrestling and boxing': { ask: /wrestl\w+|wwe|box(ing|er)|ufc|mma/, text: /\b(wrestling|boxing|wwe|ufc)\b/i, games: 'wwe, ea sports ufc, ufc, undisputed, aew, wrestlequest, fight night, big rumble' },
  'versus fighting': { ask: /fight(ing|er)s?|martial arts/, text: /\b(fighting game|1v1 fight|martial arts)\b/i,
    games: 'tekken, street fighter, mortal kombat, dragon ball fighterz, dragon ball sparking, injustice, guilty gear, the king of fighters, soulcalibur, super smash, brawlhalla, multiversus, granblue fantasy versus, dead or alive, naruto shippuden, fatal fury, virtua fighter, skullgirls, sifu, 2xko' },
  'co-op': { ask: /co[ -]?op\w*|couch|split ?-?screen|with (my |a )?(friends?|wife|husband|girlfriend|boyfriend|partner|brother|sister)|(two|2|4|four)[ -](players?|people)/, text: /\b(co-?op(erative)?|split-?screen|with (your )?friends)\b/i,
    games: 'it takes two, split fiction, a way out, overcooked, human fall flat, moving out, unravel two, cuphead, lego, helldivers, deep rock, left 4 dead, back 4 blood, sea of thieves, unrailed, dont starve together, borderlands, portal 2, lethal company, repo, peak, content warning, plateup, sackboy, phasmophobia, stardew valley, minecraft' },
  party: { ask: /party games?|party/, text: /\bparty game/i, games: 'among us, fall guys, jackbox, mario party, super mario party, gang beasts, pummel party, party animals, overcooked, keep talking, wii, nintendo switch sports, just dance, stick fight, goose goose duck, human fall flat, golf with your friends' },
  'first-person puzzles': { ask: /puzzles?|brain|logic/, text: /\b(puzzle (game|adventure)|mind-bending|solve puzzles)\b/i, games: 'portal, the talos principle, the witness, superliminal, viewfinder, qube, the turing test, manifold garden, blue prince, antichamber, outer wilds, escape simulator, myst, the room, baba is you, return of the obra dinn, tunic, cocoon' },
  detective: { ask: /detective|mystery|investigat\w+/, text: /\b(detective|murder mystery|investigat)/i, games: 'la noire, sherlock holmes, return of the obra dinn, disco elysium, ace attorney, phoenix wright, the case of the golden idol, the rise of the golden idol, danganronpa, ai the somnium, paradise killer, shadows of doubt, the roottrees, heavy rain, the wolf among us, her story' },
  'classic platforming': { ask: /platform(er|ing)s?/, text: /\b(platformer|platforming|side-?scroll)/i,
    games: 'super mario, mario, celeste, ori and the, crash bandicoot, spyro, ratchet, sackboy, sonic, rayman, donkey kong, kirby, a hat in time, super meat boy, cuphead, little nightmares, limbo, inside, astro bot, psychonauts, shovel knight, yooka, spongebob, unravel, pizza tower, its takes two' },
  'family-friendly': { ask: /kids?|child(ren)?|famil(y|ies)|son|daughter|years? old/, text: /\b(family-friendly|for all ages|whole family|for kids)\b/i,
    games: 'lego, minecraft, super mario, mario, kirby, sackboy, paw patrol, bluey, animal crossing, crash, spyro, disney, rayman, sonic, just dance, slime rancher, spongebob, astro bot, peppa pig, donkey kong, luigis mansion, yoshi, overcooked, hot wheels, planet zoo, my little pony, cocomelon' },
  stealth: { ask: /stealth|sneak(ing|y)?|assassins?|ninjas?|spy|spies/, text: /\b(stealth|assassin|sneak)\b/i, games: 'hitman, dishonored, metal gear solid, assassins creed, tom clancys splinter cell, deus ex, a plague tale, thief, sniper elite, styx, aragami, mark of the ninja, shadow tactics, desperados, sekiro, ghost of tsushima, the last of us, alien isolation' },
  space: { ask: /space|sci ?-?fi|aliens?|galax\w+|star ?wars/, text: /\b(outer space|spaceships?|starships?|galaxy|sci-fi|interstellar)\b/i,
    games: 'starfield, no mans sky, mass effect, elite dangerous, star wars, outer wilds, stellaris, eve online, kerbal, dead space, everspace, the outer worlds, homeworld, star citizen, subnautica, halo, destiny 2, returnal, astroneer, warhammer 40000 space marine, x4, hardspace' },
  historical: { ask: /histor(y|ical)|ancient|rome|vikings?|samurai|cowboys?|western|pirates?/, text: /\b(historical|ancient (greece|rome|egypt)|vikings?|samurai|wild west|pirates?)\b/i,
    games: 'assassins creed, ghost of tsushima, ghost of yotei, kingdom come, red dead redemption, total war, sid meiers civilization, age of empires, crusader kings, sea of thieves, rise of the ronin, skull and bones, valheim, expeditions, like a dragon ishin, mount and blade, chivalry, for honor' },
  'card battling': { ask: /cards?|deck ?-?build\w*|poker|chess|board/, text: /\b(deck-?build|card game|collectible card)/i, games: 'balatro, slay the spire, gwent, hearthstone, magic the gathering, marvel snap, inscryption, monster train, yu gi oh, griftlands, wildfrost, legends of runeterra, chess, uno, monopoly, tabletop simulator, poker' },
  'online world': { ask: /mmo(rpg)?s?/, text: /\b(mmo(rpg)?|massively multiplayer)\b/i, games: 'world of warcraft, final fantasy 14, the elder scrolls online, guild wars, black desert, new world, lost ark, throne and liberty, star wars the old republic, eve online, albion, runescape, old school runescape, destiny 2, warframe, blue protocol' },
  VR: { ask: /vr|virtual reality/, text: /\b(vr (game|headset|only)|virtual reality)\b/i, games: 'half life alyx, beat saber, superhot vr, boneworks, bonelab, blade and sorcery, the walking dead saints, pavlov' },
};

const plain = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`.™®©]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ROMAN = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16 };
/** Titles and questions in the same simple form: "Grand Theft Auto V" and "grand theft auto 5" are equal. */
export const simple = (s) => plain(s).split(' ').map((w) => ROMAN[w] ?? w).join(' ');

const LIST = Object.entries(STYLES).map(([name, s]) => ({ name, ask: new RegExp(`\\b(?:${s.ask.source})\\b`, 'g'), text: new RegExp(s.text.source) })); // without "i": the text is made lower case once, which is much faster
/** The examples by their first word, so thousands of titles are looked up quickly. */
const EXAMPLES = new Map();
for (const [style, s] of Object.entries(STYLES)) for (const x of s.games.split(',')) {
  const start = x.trim(), word = start.split(' ')[0];
  if (!EXAMPLES.has(word)) EXAMPLES.set(word, []);
  EXAMPLES.get(word).push({ start, style });
}

/** How a game plays: Map of style -> 2 for a well-known example, 1 when only its description says so. */
export function stylesOf(name, description = '') {
  const out = new Map(), title = simple(name), bare = title.replace(/^the /, '');
  for (const t of new Set([title, bare])) for (const { start, style } of EXAMPLES.get(t.split(' ')[0]) ?? []) if (`${t} `.startsWith(`${start} `)) out.set(style, 2);
  const text = `${name}. ${description}`.toLowerCase();
  for (const s of LIST) {
    if (!out.has(s.name) && s.text.test(text)) out.set(s.name, 1);
  }
  return out;
}
/** The styles someone asks for in their own words. */
export const stylesIn = (text) => LIST.flatMap((s) => [...text.matchAll(s.ask)].map((m) => ({ name: s.name, at: m.index, word: m[0] })));

/** What people call games. Written in the same simple form as titles. */
export const ALIASES = {
  gta: 'grand theft auto', rdr: 'red dead redemption', rdr2: 'red dead redemption 2', gta5: 'grand theft auto 5', gtav: 'grand theft auto 5', gta6: 'grand theft auto 6', cod: 'call of duty', codm: 'call of duty', warzone: 'call of duty warzone', bf: 'battlefield', bf6: 'battlefield 6',
  gow: 'god of war', nfs: 'need for speed', csgo: 'counter strike 2', cs2: 'counter strike 2', cs: 'counter strike', pubg: 'pubg battlegrounds', bgmi: 'pubg battlegrounds', fifa: 'ea sports fc', 'ea fc': 'ea sports fc', fc: 'ea sports fc', 'red dead 2': 'red dead redemption 2', pes: 'efootball', tlou: 'the last of us part i', 'the last of us': 'the last of us part i', 'last of us': 'the last of us part i', 'red dead': 'red dead redemption 2', botw: 'the legend of zelda breath of the wild', totk: 'the legend of zelda tears of the kingdom',
  zelda: 'the legend of zelda', skyrim: 'the elder scrolls 5 skyrim', tes: 'the elder scrolls', bg3: 'baldurs gate 3', poe: 'path of exile', r6: 'tom clancys rainbow six siege', siege: 'tom clancys rainbow six siege', 'rainbow six': 'tom clancys rainbow six siege', civ: 'sid meiers civilization', civilization: 'sid meiers civilization', civ6: 'sid meiers civilization 6', ff7: 'final fantasy 7 remake',
  spiderman: 'marvels spider man', 'spider man': 'marvels spider man', wukong: 'black myth wukong', tsushima: 'ghost of tsushima', hogwarts: 'hogwarts legacy', kcd: 'kingdom come deliverance', kcd2: 'kingdom come deliverance 2', dbd: 'dead by daylight', mk1: 'mortal kombat 1', mk11: 'mortal kombat 11', re4: 'resident evil 4', re2: 'resident evil 2',
  mgs: 'metal gear solid', ac: 'assassins creed', nms: 'no mans sky', ets2: 'euro truck simulator 2', acnh: 'animal crossing new horizons', silksong: 'hollow knight silksong', witcher: 'the witcher', sims: 'the sims', 'ghost recon': 'tom clancys ghost recon', division: 'tom clancys the division', splitfiction: 'split fiction',
};
/** Popular games the site doesn't list, but that people compare others with. */
export const ELSEWHERE = {
  valorant: ['Valorant', ['competitive shooter']], 'free fire': ['Free Fire', ['battle royale']], 'league of legends': ['League of Legends', ['competitive shooter']], 'gran turismo': ['Gran Turismo', ['racing simulation']], pokemon: ['Pokémon', ['JRPG', 'monster hunting']], bloodborne: ['Bloodborne', ['soulslike', 'horror']],
  'candy crush': ['Candy Crush', ['first-person puzzles']], 'clash of clans': ['Clash of Clans', ['city building', 'grand strategy']], roblox: ['Roblox', ['party', 'survival-crafting']], 'genshin impact': ['Genshin Impact', ['JRPG', 'open world']], 'world of warcraft': ['World of Warcraft', ['online world', 'fantasy RPG']],
};
/** The names of all styles. */
export const KNOWN = new Set(Object.keys(STYLES));
