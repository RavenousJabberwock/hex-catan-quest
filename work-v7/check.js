
/* ═══════════════════════════════════════════════════════════════════════
   REALM OF THE UNCHARTED — single-file HTML5 game. No server required.
   Code map (search for the "── Name ──" headers):
     Hex math & noise · Data tables (terrain, buildings, seasons, events,
     classes, talents, traits, factions, spells, recipes) · Game state &
     seeded RNG · Rendering & minimap · UI · Explore / events / combat ·
     Building · End turn · Save / load · Mobile interface · Input · Quests ·
     Trade · Achievements · Tech · Rivals & Enclave · Equipment ·
     Population · Sound · Roads, landmarks, dungeons · Classes & prestige ·
     Spells · World bosses · Crafting · Feedback (banners, floaters) ·
     Upkeep · Diplomacy · Victory · SECTION: v7 SYSTEMS (map codes, safe
     saves, undo, pass-and-play, Hall of Fame, leaders, unique items, tips,
     settings, accessibility, developer tools) · Boot
   ═══════════════════════════════════════════════════════════════════════ */
"use strict";

// ── Hex Math ──
const HEX_SIZE = 38;
const SQRT3 = Math.sqrt(3);
function hexToPixel(q, r) {
  return { x: HEX_SIZE * (SQRT3 * q + SQRT3/2 * r), y: HEX_SIZE * (1.5 * r) };
}
function pixelToHex(x, y) {
  const q = (SQRT3/3 * x - 1/3 * y) / HEX_SIZE;
  const r = (2/3 * y) / HEX_SIZE;
  return hexRound(q, r);
}
function hexRound(q, r) {
  const s = -q - r;
  let rq = Math.round(q), rr = Math.round(r), rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq, r: rr };
}
function hexKey(q, r) { return `${q},${r}`; }
function hexNeighbors(q, r) {
  return [[1,0],[-1,0],[0,1],[0,-1],[1,-1],[-1,1]].map(([dq,dr]) => ({q:q+dq, r:r+dr}));
}
function hexDist(q1, r1, q2, r2) {
  return (Math.abs(q1-q2) + Math.abs(q1+r1-q2-r2) + Math.abs(r1-r2)) / 2;
}
function drawHex(ctx, cx, cy, size, fill, stroke, lw) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = Math.PI / 180 * (60 * i - 30);
    const px = cx + size * Math.cos(angle);
    const py = cy + size * Math.sin(angle);
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
}

// ── Noise ──
class SimpleNoise {
  constructor(seed) {
    this.perm = new Uint8Array(512);
    let s = seed || 42;
    const next = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const p = Array.from({length:256}, (_,i) => i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(next() * (i+1)); [p[i],p[j]] = [p[j],p[i]]; }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }
  grad(hash, x, y) { const h = hash & 3; return (h&1 ? -x : x) + (h&2 ? -y : y); }
  noise2D(x, y) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x), yf = y - Math.floor(y);
    const u = xf*xf*(3-2*xf), v = yf*yf*(3-2*yf);
    const aa = this.perm[this.perm[X]+Y], ab = this.perm[this.perm[X]+Y+1];
    const ba = this.perm[this.perm[X+1]+Y], bb = this.perm[this.perm[X+1]+Y+1];
    return (this.grad(aa,xf,yf)*(1-u)+this.grad(ba,xf-1,yf)*u)*(1-v) +
           (this.grad(ab,xf,yf-1)*(1-u)+this.grad(bb,xf-1,yf-1)*u)*v;
  }
  octave(x, y, oct, lac, pers) {
    let val=0, amp=1, freq=1, max=0;
    for (let i=0; i<oct; i++) { val+=this.noise2D(x*freq,y*freq)*amp; max+=amp; amp*=pers; freq*=lac; }
    return val/max;
  }
}

// ── Game Data ──
const TERRAIN = {
  ocean:    { name:'Ocean',    color:'#1a5276', icon:'🌊', passable:false, resource:null },
  coast:    { name:'Coast',    color:'#2e86c1', icon:'🐟', passable:true,  resource:'fish' },
  plains:   { name:'Plains',   color:'#82b74b', icon:'🌾', passable:true,  resource:'grain' },
  forest:   { name:'Forest',   color:'#2d5016', icon:'🌲', passable:true,  resource:'wood' },
  hills:    { name:'Hills',    color:'#a0855b', icon:'⛏',  passable:true,  resource:'ore' },
  mountain: { name:'Mountain', color:'#6c6c6c', icon:'🏔', passable:true,  resource:'stone' },
  swamp:    { name:'Swamp',    color:'#4a6741', icon:'🐊', passable:true,  resource:null },
  desert:   { name:'Desert',   color:'#d4a843', icon:'🏜', passable:true,  resource:null },
  ruins:    { name:'Ruins',    color:'#7d6b91', icon:'🏚', passable:true,  resource:null },
};

const RESOURCES = {
  wood:  { name:'Wood',  icon:'🪵' },
  stone: { name:'Stone', icon:'🪨' },
  grain: { name:'Grain', icon:'🌾' },
  ore:   { name:'Ore',   icon:'⛏' },
  fish:  { name:'Fish',  icon:'🐟' },
  gold:  { name:'Gold',  icon:'💰' },
};

const BUILDINGS = {
  camp:       { name:'Camp',       icon:'⛺', cost:{wood:2,grain:1}, desc:'+1 resource/turn', gather:1 },
  village:    { name:'Village',    icon:'🏘', cost:{wood:4,stone:3,grain:2}, desc:'+2 res/turn, +5 HP', gather:2, maxHpBonus:5 },
  watchtower: { name:'Watchtower', icon:'🗼', cost:{wood:3,stone:4}, desc:'Reveals 2-hex radius', reveal:2 },
  fortress:   { name:'Fortress',   icon:'🏰', cost:{stone:6,ore:4,wood:3}, desc:'+3 res/turn, +10 HP', gather:3, maxHpBonus:10 },
  market:     { name:'Market',     icon:'🏪', cost:{wood:3,grain:3,gold:2}, desc:'+1 gold/adj building', goldPerAdj:1 },
  shrine:     { name:'Shrine',     icon:'⛩',  cost:{stone:4,gold:3}, desc:'Heal 5 HP + 2 XP/turn', healPerTurn:5, xpPerTurn:2 },
  depot:      { name:'Depot',      icon:'📦', cost:{wood:3,stone:3,ore:2}, desc:'Gathers from all adj resource hexes', gatherAdj:true },
  bazaar:     { name:'Grand Bazaar', icon:'🏛', cost:{}, desc:'+2 gold/adj building, -1 trade cost', goldPerAdj:2, tradeMod:-1 },
  temple:     { name:'Temple',    icon:'⛪', cost:{}, desc:'Heal 10 HP + 5 XP/turn, +1 companion slot', healPerTurn:10, xpPerTurn:5 },
  observatory:{ name:'Observatory', icon:'🔭', cost:{}, desc:'Reveals 4-hex radius, +10% XP', reveal:4, xpMod:0.1 },
  outpost:    { name:'Outpost',     icon:'🏕', cost:{}, desc:'+1 res/turn, +1 action', gather:1, actionBonus:1 },
  trade_hub:  { name:'Trade Hub',   icon:'🏦', cost:{}, desc:'+3 gold/adj building, trades free', goldPerAdj:3, tradeMod:-99 },
  academy:    { name:'Academy',     icon:'🎓', cost:{}, desc:'+4 XP/turn, +10% XP', xpPerTurn:4, xpMod:0.1 },
  auction:    { name:'Auction House',icon:'🏛️', cost:{}, desc:'+2 gold/adj, sell equipment', goldPerAdj:2, canSellEquip:true },
  smuggler:   { name:'Smuggler Den',icon:'🏴‍☠️', cost:{}, desc:'+4 gold/turn, 15% raid chance', goldPerTurn:4, raidChance:0.15 },
  oracle:     { name:'Oracle',      icon:'🔮', cost:{}, desc:'Reveal 3-hex/turn, -1 spell CD', reveal:3, spellCdBonus:1 },
  blood_altar:{ name:'Blood Altar', icon:'🩸', cost:{}, desc:'+3 ATK per altar, -1 HP/turn', atkPerAltar:3, hpDrain:1 },
  signal_tower:{name:'Signal Tower',icon:'📡', cost:{}, desc:'Warns of raids, +2 DEF global', raidWarn:true, defBonus:2 },
  scout_post: { name:'Scout Post',  icon:'🔦', cost:{}, desc:'+2 explore radius, autoscout 3t', reveal:3, bonusExplore:2 },
  docks:      { name:'Docks',      icon:'⚓', cost:{wood:4,stone:2}, desc:'Fish from adj water, +1 gold/adj water', shoreline:true, gatherFish:2, goldPerAdjWater:1 },
  fishing_village:{ name:'Fishing Village', icon:'🎣', cost:{}, desc:'+4 fish, +2 gold/adj water, +5 HP', shoreline:true, gatherFish:4, goldPerAdjWater:2, maxHpBonus:5 },
  harbor:     { name:'Harbor',     icon:'🚢', cost:{}, desc:'+3 fish, +3 gold/adj water, ocean travel, +1 action', shoreline:true, gatherFish:3, goldPerAdjWater:3, enableOceanTravel:true, actionBonus:1 },
  lighthouse: { name:'Lighthouse', icon:'🏠', cost:{}, desc:'+2 fish, reveal 3-hex, +2 DEF coastal', shoreline:true, gatherFish:2, reveal:3, coastalDef:2 },
};

// ── Seasons ──
const SEASONS = [
  { name:'Spring', icon:'🌱', color:'#81c784', gatherMod:1.0, eventMod:'growth', desc:'Balanced yields. New growth stirs.' },
  { name:'Summer', icon:'☀️', color:'#fff176', gatherMod:1.5, eventMod:'bounty', desc:'Bountiful harvests! +50% resources.' },
  { name:'Autumn', icon:'🍂', color:'#ffb74d', gatherMod:1.0, eventMod:'merchant', desc:'Travelers and merchants roam.' },
  { name:'Winter', icon:'❄️', color:'#81d4fa', gatherMod:0.5, eventMod:'danger', desc:'Harsh cold. -50% resources. More dangers.' },
];
const TURNS_PER_SEASON = 5;

function getSeason(turn) {
  return SEASONS[Math.floor((turn - 1) / TURNS_PER_SEASON) % 4];
}
function getSeasonIndex(turn) {
  return Math.floor((turn - 1) / TURNS_PER_SEASON) % 4;
}
function getTurnsLeftInSeason(turn) {
  return TURNS_PER_SEASON - ((turn - 1) % TURNS_PER_SEASON);
}

// ── World Events ──
const WORLD_EVENTS = [
  { name:'Calm Winds', icon:'🕊', desc:'A peaceful turn. No special effects.', effect: null },
  { name:'Bumper Harvest', icon:'🌽', desc:'+1 bonus grain from all farms.', effect:'bonusGrain' },
  { name:'Gold Rush', icon:'🪙', desc:'+2 gold this turn.', effect:'goldRush' },
  { name:'Plague of Rats', icon:'🐀', desc:'Rats eat 1 grain from stores.', effect:'loseGrain' },
  { name:'Wandering Healers', icon:'💊', desc:'Restore 8 HP.', effect:'heal' },
  { name:'Earthquake', icon:'🌋', desc:'Stone buildings yield +2 extra stone.', effect:'bonusStone' },
  { name:'Thick Fog', icon:'🌫', desc:'Exploration costs 2 actions this turn.', effect:'foggy' },
  { name:'Merchant Caravan', icon:'🐪', desc:'+1 of every resource.', effect:'caravan' },
  { name:'Blood Moon', icon:'🌑', desc:'Enemies hit harder this turn. +2 enemy ATK.', effect:'bloodMoon' },
  { name:'Lucky Star', icon:'⭐', desc:'+5 bonus XP.', effect:'bonusXP' },
  { name:'Rainstorm', icon:'🌧', desc:'Forests yield +1 bonus wood.', effect:'bonusWood' },
  { name:'Bandit Tax', icon:'💸', desc:'Bandits steal 1 gold (if you have any).', effect:'loseGold' },
];

// ── Very Rare Wonders (≈3% per turn, never forecast) ──
const RARE_WORLD_EVENTS = [
  { name:'Starfall', icon:'🌠', desc:'A falling star lands nearby, shattering into precious metal.', apply(){ player.resources.ore+=6; player.resources.gold+=5; revealAround(playerPos.q,playerPos.r,3); return '+6 ore, +5 gold, land revealed'; } },
  { name:'The Wandering Tower', icon:'🗼', desc:'A wizard\'s tower walks past on chicken legs and drops a spellbook.', apply(){ const u=SPELL_POOL.filter(s=>!hasSpell(s.id)&&canLearnSchool(s)); if(u.length){ const sp=u[rng(0,u.length-1)]; learnSpell(sp.id); return 'Learned '+sp.name; } gainXP(25); return '+25 XP'; } },
  { name:'Rain of Frogs', icon:'🐸', desc:'Frogs pour from the sky for an hour. Oddly, they are delicious.', apply(){ player.resources.grain+=6; player.resources.fish+=5; return '+6 grain, +5 fish'; } },
  { name:'Time Hiccup', icon:'⏱️', desc:'The world stutters. You live the same morning twice.', apply(){ player.actions+=3; for(const k of Object.keys(spellCooldowns)) spellCooldowns[k]=0; return '+3 actions, all spells ready'; } },
  { name:'Aurora of the Ancients', icon:'🌌', desc:'Shimmering lights sing old songs across the sky.', apply(){ player.hp=player.maxHp; gainXP(20); return 'Fully healed, +20 XP'; } },
  { name:'Ghost Caravan', icon:'👻', desc:'Spectral merchants trade in silence, then vanish at dawn.', apply(){ for(const k of Object.keys(player.resources)) player.resources[k]+=3; return '+3 of every resource'; } },
  { name:'Comet of Ill Omen', icon:'☄️', desc:'A blood-red comet saps the strength of all who see it.', apply(){ const l=Math.floor(player.hp*0.25); player.hp=Math.max(1,player.hp-l); return '-'+l+' HP'; } },
  { name:'Wild Magic Surge', icon:'🎆', desc:'Magic runs wild: your stockpiles swap places!', apply(){ const ks=Object.keys(player.resources); const a=ks[rng(0,ks.length-1)]; let b=ks[rng(0,ks.length-1)]; if(a===b) b=ks[(ks.indexOf(a)+1)%ks.length]; const t=player.resources[a]; player.resources[a]=player.resources[b]; player.resources[b]=t; return a+' and '+b+' swapped'; } },
  { name:'Gift of the Fae', icon:'🧚', desc:'A fairy court is amused by you and leaves a trinket.', async apply(){ const it=rollEquipmentDrop(4); if(it){ await offerEquipment(it); return 'Offered '+it.name; } player.resources.gold+=8; return '+8 gold'; } },
  { name:'Golden Goose', icon:'🪿', desc:'A goose wanders into camp and lays a golden egg.', apply(){ player.resources.gold+=12; return '+12 gold'; } },
  { name:'Moon Falls Silent', icon:'🌚', desc:'The moon goes dark. Monsters flee in terror — and leave their hoards.', apply(){ player.resources.gold+=6; gainXP(15); return '+6 gold, +15 XP'; } },
  { name:'Dragon Migration', icon:'🐲', desc:'A great flight of dragons passes overhead, scorching a granary.', apply(){ const l=Math.min(player.resources.grain,4); player.resources.grain-=l; player.resources.ore+=3; return '-'+l+' grain, +3 ore from shed scales'; } },
  { name:'The Singing Stones', icon:'🪨', desc:'Standing stones hum; your masons learn their secret.', apply(){ player.resources.stone+=8; return '+8 stone'; } },
  { name:'Blessing of the World Tree', icon:'🌳', desc:'A seed of the World Tree takes root. Your body grows hardier.', apply(){ player.maxHp+=10; player.hp+=10; player.resources.wood+=5; return '+10 max HP, +5 wood'; } },
];
function canLearnSchool(s){ return !s.school || unlockedSchools.has(s.school) || unlockedSchools.size < MAX_SPELL_SCHOOLS; }
async function maybeRareWorldEvent(){
  if (player.turn < 3 || rand() > 0.03) return;
  const ev = RARE_WORLD_EVENTS[rng(0, RARE_WORLD_EVENTS.length-1)];
  const result = await ev.apply();
  if (typeof gameStats === 'object') gameStats.rareEvents = (gameStats.rareEvents||0) + 1;
  logEvent(`✨ RARE WONDER — ${ev.icon} ${ev.name}: ${ev.desc} (${result})`, 'event');
  if (typeof showBanner === 'function') showBanner(`${ev.icon} ${ev.name}`, result, '#c9a0ff');
  if (typeof pulseHex === 'function') pulseHex(playerPos.q, playerPos.r, '#c9a0ff');
}

// ── Hero Abilities ──
const ABILITIES = [
  { key:'heal', name:'Heal', icon:'💚', desc:'Restore 30% max HP (50% w/ Arcane)', cooldown:3, unlockLevel:1,
    use(p) { const pct = techBonuses.improvedHeal ? 0.5 : 0.3; const amt = Math.floor(p.maxHp * pct); p.hp = Math.min(p.maxHp, p.hp + amt); return `Healed ${amt} HP!`; }},
  { key:'scout', name:'Scout', icon:'🔭', desc:'Reveal 3-hex radius', cooldown:4, unlockLevel:2,
    use(p) { revealAround(playerPos.q, playerPos.r, 3); return 'Scouted surroundings — 3 hex radius revealed!'; }},
  { key:'rally', name:'Rally', icon:'📯', desc:'+2 actions this turn', cooldown:5, unlockLevel:3,
    use(p) { p.actions += 2; return 'Rallied! +2 bonus actions this turn.'; }},
  { key:'fireball', name:'Fireball', icon:'🔥', desc:'Next combat: +8 ATK', cooldown:4, unlockLevel:4,
    use(p) { p.fireballActive = true; return 'Fireball prepared! +8 ATK in next combat.'; }},
  { key:'fortify', name:'Fortify', icon:'🛡', desc:'+5 DEF for 3 turns', cooldown:6, unlockLevel:5,
    use(p) { p.fortifyTurns = 3; recalcEquipmentBonuses(); return 'Fortified! +5 DEF for 3 turns.'; }},
];

// ── Combat Events ──
const COMBAT_EVENTS = [
  { name:'Goblin Ambush', text:'A band of goblins leaps from the shadows!', enemy:'Goblins', hp:8, atk:3, xp:5, loot:{gold:1} },
  { name:'Wolf Pack', text:'Snarling wolves circle you hungrily.', enemy:'Wolves', hp:12, atk:4, xp:7, loot:{} },
  { name:'Bandit Camp', text:'Bandits demand a toll — or blood.', enemy:'Bandits', hp:15, atk:5, xp:10, loot:{gold:3} },
  { name:'Dragon Wyrmling', text:'A young dragon guards a glittering hoard!', enemy:'Wyrmling', hp:25, atk:7, xp:20, loot:{gold:5,ore:3} },
  { name:'Skeletal Guardian', text:'Ancient bones rise from the earth!', enemy:'Skeleton', hp:10, atk:4, xp:6, loot:{gold:1} },
  { name:'Swamp Troll', text:'A massive troll blocks your path!', enemy:'Troll', hp:20, atk:6, xp:12, loot:{gold:2,stone:2} },
  { name:'Giant Spider', text:'Webs fill the trees... you are not alone.', enemy:'Spider', hp:14, atk:5, xp:8, loot:{gold:1} },
  { name:'Orc Warband', text:'War drums echo — orcs charge!', enemy:'Orcs', hp:18, atk:6, xp:11, loot:{gold:2,ore:2} },
  { name:'Harpy Nest', text:'Screeching harpies dive from the cliffs!', enemy:'Harpies', hp:13, atk:5, xp:9, loot:{gold:2} },
  { name:'Minotaur', text:'A labyrinthine path leads to a snorting beast!', enemy:'Minotaur', hp:22, atk:7, xp:15, loot:{gold:3,ore:2} },
  { name:'Wraith', text:'A spectral figure emerges from the mist, draining warmth...', enemy:'Wraith', hp:16, atk:6, xp:12, loot:{gold:4} },
  { name:'Basilisk', text:'A massive serpent with petrifying gaze slithers forth!', enemy:'Basilisk', hp:20, atk:6, xp:14, loot:{stone:4,gold:2} },
  { name:'Cultist Ambush', text:'Hooded figures chant dark words and draw daggers!', enemy:'Cultists', hp:17, atk:5, xp:10, loot:{gold:3,ore:1} },
  { name:'Iron Golem', text:'A towering construct of iron grinds to life!', enemy:'Iron Golem', hp:30, atk:8, xp:22, loot:{ore:5,stone:3} },
  { name:'Vampire Lord', text:'Crimson eyes gleam in the darkness — a vampire!', enemy:'Vampire', hp:24, atk:7, xp:18, loot:{gold:5} },
  { name:'Elemental Storm', text:'Lightning coalesces into a crackling elemental!', enemy:'Storm Elemental', hp:19, atk:6, xp:13, loot:{gold:2,ore:3} },
];

const LOOT_EVENTS = [
  { name:'Treasure Cache', text:'You discover a hidden cache of supplies!', loot:{gold:2,wood:2,stone:1} },
  { name:'Abandoned Cart', text:'An overturned merchant cart — still loaded.', loot:{grain:3,gold:1} },
  { name:'Crystal Vein', text:'Glowing crystals jut from the rock face.', loot:{ore:3,stone:2} },
  { name:'Ancient Shrine', text:'A shrine to forgotten gods radiates power.', loot:{xp:10} },
  { name:'Foraging Bounty', text:'The land is rich with wild growth.', loot:{grain:2,wood:2} },
  { name:'Buried Chest', text:'Your foot catches on something... treasure!', loot:{gold:4} },
  { name:'Herb Garden', text:'Medicinal herbs grow wild here.', loot:{heal:10} },
  { name:'Old Armory', text:'Rusty but usable weapons and armor.', loot:{ore:2,gold:1} },
  { name:'Forgotten Tomb', text:'A sealed sarcophagus holds ancient riches.', loot:{gold:5,xp:8} },
  { name:'Meteorite', text:'A smoking rock from the sky, veined with rare metal!', loot:{ore:4,stone:2,gold:2} },
  { name:'Alchemist\'s Stash', text:'Potions and reagents line dusty shelves.', loot:{heal:15,xp:5} },
  { name:'War Trophy', text:'A fallen hero\'s gear, still in good condition.', loot:{gold:3,ore:2,wood:1} },
  { name:'Mushroom Circle', text:'Rare luminous fungi — prized by alchemists!', loot:{gold:3,grain:2} },
  { name:'Dragon Egg', text:'An abandoned nest holds a petrified dragon egg — priceless!', loot:{gold:8} },
];

const CHOICE_EVENTS = [
  { name:'Wandering Merchant', text:'A merchant offers rare goods.', choices:[
    {label:'Buy supplies (2 gold)', cost:{gold:2}, reward:{grain:4,wood:3}},
    {label:'Buy map (3 gold)', cost:{gold:3}, reward:{reveal:3}},
    {label:'Decline', cost:{}, reward:{}},
  ]},
  { name:'Hermit Sage', text:'An old hermit offers wisdom.', choices:[
    {label:'Ask for healing', cost:{}, reward:{heal:10}},
    {label:'Ask for knowledge', cost:{}, reward:{xp:8}},
    {label:'Ask for treasure (1 gold)', cost:{gold:1}, reward:{gold:3}},
  ]},
  { name:'Mysterious Spring', text:'A bubbling spring emanates a faint glow...', choices:[
    {label:'Drink (risky)', cost:{}, reward:{random:true}},
    {label:'Fill waterskins', cost:{}, reward:{heal:5}},
    {label:'Leave it', cost:{}, reward:{}},
  ]},
  { name:'Traveling Bard', text:'A bard offers to sing for you.', choices:[
    {label:'Listen (+XP)', cost:{gold:1}, reward:{xp:6}},
    {label:'Trade stories', cost:{}, reward:{xp:3}},
    {label:'Move along', cost:{}, reward:{}},
  ]},
  { name:'Ruined Library', text:'Tattered books line collapsed shelves.', choices:[
    {label:'Study carefully (+XP)', cost:{}, reward:{xp:12}},
    {label:'Search for valuables', cost:{}, reward:{gold:2}},
    {label:'Too dangerous', cost:{}, reward:{}},
  ]},
  { name:'Cursed Well', text:'Dark water swirls in an ancient well. Power radiates from within.', choices:[
    {label:'Drink (gain power, risk curse)', cost:{}, reward:{random:true}},
    {label:'Toss in gold (remove curse)', cost:{gold:3}, reward:{heal:20, xp:10}},
    {label:'Back away slowly', cost:{}, reward:{}},
  ]},
  { name:'Goblin Market', text:'Goblins have set up a chaotic bazaar in the underbrush.', choices:[
    {label:'Buy potions (3 gold)', cost:{gold:3}, reward:{heal:20}},
    {label:'Buy info (2 gold)', cost:{gold:2}, reward:{reveal:4}},
    {label:'Rob them (risky fight)', cost:{}, reward:{gold:5, damageMin:3, damageMax:8}},
  ]},
  { name:'Refugee Camp', text:'Displaced villagers beg for help.', choices:[
    {label:'Give supplies (grain)', cost:{grain:3}, reward:{xp:12, reveal:2}},
    {label:'Recruit workers', cost:{gold:2}, reward:{wood:4, stone:3}},
    {label:'Pass by', cost:{}, reward:{}},
  ]},
  { name:'Enchanted Forge', text:'An anvil glows with magical fire. A ghostly smith awaits.', choices:[
    {label:'Forge weapon (ore)', cost:{ore:4}, reward:{xp:15}},
    {label:'Forge armor (stone)', cost:{stone:4}, reward:{xp:15}},
    {label:'Warm your hands', cost:{}, reward:{heal:5}},
  ]},
  { name:'Demon\'s Bargain', text:'A horned figure offers power... at a terrible price.', choices:[
    {label:'Accept (+5 ATK, -10 max HP)', cost:{}, reward:{atkBonus:5, hpPenalty:10}},
    {label:'Counter-offer (+3 ATK, -5 HP)', cost:{gold:5}, reward:{atkBonus:3, hpPenalty:5}},
    {label:'Banish it (+15 XP)', cost:{}, reward:{xp:15}},
  ]},
  { name:'Ancient Library', text:'Forbidden tomes line these shelves. Each teaches different mastery.', choices:[
    {label:'Tome of War (+3 ATK)', cost:{gold:4}, reward:{atkBonus:3}},
    {label:'Tome of Iron (+3 DEF)', cost:{gold:4}, reward:{defBonus:3}},
    {label:'Tome of Life (+10 max HP)', cost:{gold:4}, reward:{hpBonus:10}},
  ]},
  { name:'Crossroads Shrine', text:'Three paths diverge. Each radiates different energy.', choices:[
    {label:'Path of Blood (+4 ATK 5 turns)', cost:{}, reward:{tempAtk:4, duration:5}},
    {label:'Path of Gold (+10 gold)', cost:{}, reward:{gold:10}},
    {label:'Path of Stars (+25 XP)', cost:{}, reward:{xp:25}},
  ]},
  { name:'Wounded Dragon', text:'A dying dragon offers its last gift — but only one.', choices:[
    {label:'Take its scales (+5 DEF 3 turns)', cost:{}, reward:{tempDef:5, duration:3}},
    {label:'Take its hoard', cost:{}, reward:{gold:8, ore:4}},
    {label:'Take its wisdom', cost:{}, reward:{xp:30}},
  ]},
  { name:'Goblin King\'s Court', text:'The goblin king proposes a deal — or a fight.', choices:[
    {label:'Alliance (+4 ATK 5 turns)', cost:{gold:5}, reward:{tempAtk:4, duration:5}},
    {label:'Extort tribute', cost:{}, reward:{gold:6, grain:4, wood:3}},
    {label:'Challenge him (risky!)', cost:{}, reward:{combat:true}},
  ]},
  { name:'Temporal Rift', text:'Time bends around a shimmering tear in reality.', choices:[
    {label:'Step forward (+3 actions)', cost:{}, reward:{actions:3}},
    {label:'Step back (full heal)', cost:{}, reward:{fullHeal:true}},
    {label:'Study it (+20 XP)', cost:{}, reward:{xp:20}},
  ]},
  { name:'Merchant Prince', text:'A wealthy merchant offers exclusive, once-in-a-lifetime deals.', choices:[
    {label:'Buy rare map (6-hex reveal)', cost:{gold:6}, reward:{reveal:6}},
    {label:'Invest (bonus gold 5 turns)', cost:{gold:10}, reward:{goldMult:5}},
    {label:'Hire bodyguard (+3 ATK/DEF)', cost:{gold:8}, reward:{tempAtk:3, tempDef:3, duration:5}},
  ]},
  { name:'Fairy Ring', text:'Mushrooms glow with fae magic. Step inside and make a wish?', choices:[
    {label:'Wish for power (+4 ATK, maybe curse)', cost:{}, reward:{atkBonus:4, randomCurse:true}},
    {label:'Wish for wealth (+12 gold)', cost:{}, reward:{gold:12}},
    {label:'Wish for knowledge (+2 spells)', cost:{}, reward:{learnSpells:2}},
  ]},
  { name:'Soul Forge', text:'The forge can enhance one attribute permanently — but demands sacrifice.', choices:[
    {label:'Forge ATK (+5 ATK, -8 HP)', cost:{ore:4}, reward:{atkBonus:5, hpPenalty:8}},
    {label:'Forge DEF (+5 DEF, -3 ATK)', cost:{stone:4}, reward:{defBonus:5, atkPenalty:3}},
    {label:'Forge Spirit (+15 HP, -2 ATK)', cost:{grain:4}, reward:{hpBonus:15, atkPenalty:2}},
  ]},
];

const EMPTY_EVENTS = [
  'The land is quiet and unremarkable.',
  'A breathtaking view stretches to the horizon.',
  'Wind whispers through the terrain. Nothing else stirs.',
  'You find old footprints, long since abandoned.',
];

// ── Hero Classes ──
const HERO_CLASSES = {
  warrior:  { name:'Warrior',  icon:'⚔️', desc:'+3 ATK, +2 DEF, +10 HP. Passive: 10% lifesteal.',
    bonusHp:10, bonusAtk:3, bonusDef:2, passive:'lifesteal' },
  ranger:   { name:'Ranger',   icon:'🏹', desc:'+1 ATK/DEF, +2 actions, +1 explore radius. Passive: autoscout every 5 turns.',
    bonusHp:0, bonusAtk:1, bonusDef:1, passive:'autoscout', bonusActions:2, bonusExplore:1 },
  mage:     { name:'Mage',     icon:'🔮', desc:'+2 ATK, +5 HP. Passive: +25% XP. Fireball CD -1.',
    bonusHp:5, bonusAtk:2, bonusDef:0, passive:'xpboost' },
  paladin:  { name:'Paladin',  icon:'🛡️', desc:'+1 ATK, +4 DEF, +15 HP. Passive: heal 3 HP/turn, immune to fumbles.',
    bonusHp:15, bonusAtk:1, bonusDef:4, passive:'holyshield' },
  rogue:    { name:'Rogue',    icon:'🗡️', desc:'+4 ATK, +5 HP. Passive: 25% crit chance, +2 gold from combat loot.',
    bonusHp:5, bonusAtk:4, bonusDef:0, passive:'backstab' },
  druid:    { name:'Druid',    icon:'🌿', desc:'+1 ATK/DEF, +5 HP. Passive: +1 gather from all buildings, befriend animals.',
    bonusHp:5, bonusAtk:1, bonusDef:1, passive:'naturebond' },
  necro:    { name:'Necromancer', icon:'💀', desc:'+3 ATK, +5 HP. Passive: kills raise skeletal allies (+2 ATK/combat).',
    bonusHp:5, bonusAtk:3, bonusDef:0, passive:'undead' },
  bard:     { name:'Bard',     icon:'🎵', desc:'+1 ATK/DEF, +5 HP, +1 action. Passive: +50% quest rewards, cheaper trades.',
    bonusHp:5, bonusAtk:1, bonusDef:1, passive:'inspire', bonusActions:1 },
};

const PRESTIGE_CLASSES = {
  champion:  { name:'Champion',  icon:'🏆', desc:'+5 ATK, +3 DEF, +20 HP. Passive: 20% lifesteal, +2 crit range.', bonusHp:20, bonusAtk:5, bonusDef:3, passive:'champion', requires:1 },
  archmage:  { name:'Archmage',  icon:'🌌', desc:'+4 ATK, +15 HP. Passive: +50% XP, spell CDs -1, double spell damage.', bonusHp:15, bonusAtk:4, bonusDef:0, passive:'archmage', requires:1 },
  warlord:   { name:'Warlord',   icon:'👑', desc:'+3 ATK, +5 DEF, +25 HP, +3 actions. Passive: companions x2 bonus.', bonusHp:25, bonusAtk:3, bonusDef:5, passive:'warlord', requires:2, bonusActions:3 },
  shadowlord:{ name:'Shadowlord',icon:'🌑', desc:'+7 ATK, +10 HP. Passive: crit 15+, +5 gold/kill, block first hit.', bonusHp:10, bonusAtk:7, bonusDef:0, passive:'shadowlord', requires:2 },
  ascendant: { name:'Ascendant', icon:'✨', desc:'+4 ATK/DEF, +30 HP, +2 actions. Passive: heal 5/turn, +2 gather, +30% XP.', bonusHp:30, bonusAtk:4, bonusDef:4, passive:'ascendant', requires:3, bonusActions:2 },
};

function getHeroClass() { return HERO_CLASSES[heroClass] || PRESTIGE_CLASSES[heroClass] || null; }

// ── Talent Trees ──
const TALENT_LEVELS = [2, 4, 6, 8, 10];
const PRESTIGE_TALENT_LEVELS = [2, 5, 8];
const TALENT_TREES = {
  warrior: [
    [{ id:'w_cleave', name:'Cleave', desc:'+3 ATK', icon:'🪓', bonus:{atk:3} },
     { id:'w_shield', name:'Shield Wall', desc:'+4 DEF', icon:'🛡️', bonus:{def:4} },
     { id:'w_fury', name:'Battle Fury', desc:'+1 action after combat win', icon:'💢', bonus:{combatAction:1} }],
    [{ id:'w_charge', name:'Charge', desc:'+5 first strike damage', icon:'🐎', bonus:{firstStrike:5} },
     { id:'w_endure', name:'Endurance', desc:'+15 max HP', icon:'❤️', bonus:{hp:15} },
     { id:'w_plunder', name:'Plunder', desc:'+3 gold per combat win', icon:'💰', bonus:{combatGold:3} }],
    [{ id:'w_crit', name:'Devastating Blow', desc:'Crits deal 3x', icon:'💥', bonus:{critMult:3} },
     { id:'w_regen', name:'Battle Regen', desc:'Heal 3 HP/combat round', icon:'🩹', bonus:{combatRegen:3} },
     { id:'w_veteran', name:'Veteran', desc:'+2 ATK, +2 DEF', icon:'⭐', bonus:{atk:2,def:2} }],
    [{ id:'w_warcry', name:'War Cry', desc:'Enemy ATK -2', icon:'📣', bonus:{enemyAtkReduce:2} },
     { id:'w_berserker', name:'Berserker', desc:'+6 ATK when HP < 30%', icon:'🔴', bonus:{berserkerAtk:6} },
     { id:'w_commander', name:'Commander', desc:'+1 companion slot', icon:'👥', bonus:{companionSlots:1} }],
    [{ id:'w_legend', name:'Legend of War', desc:'+5 ATK, 25% lifesteal', icon:'🏆', bonus:{atk:5,lifesteal:0.25} },
     { id:'w_fortress', name:'Living Fortress', desc:'+8 DEF, +20 HP', icon:'🏰', bonus:{def:8,hp:20} },
     { id:'w_conquer', name:'Conqueror', desc:'+30% XP, +5 gold/turn', icon:'👑', bonus:{xpMod:0.3,goldPerTurn:5} }],
  ],
  ranger: [
    [{ id:'r_mark', name:'Hunter\'s Mark', desc:'+3 ATK', icon:'🎯', bonus:{atk:3} },
     { id:'r_swift', name:'Swift Feet', desc:'+1 explore radius', icon:'👟', bonus:{explore:1} },
     { id:'r_forage', name:'Foraging', desc:'+1 gather all', icon:'🍃', bonus:{gather:1} }],
    [{ id:'r_multishot', name:'Multishot', desc:'+4 ATK', icon:'🏹', bonus:{atk:4} },
     { id:'r_camp', name:'Camp Mastery', desc:'+2 gather', icon:'⛺', bonus:{gather:2} },
     { id:'r_track', name:'Tracking', desc:'+1 action/turn', icon:'🐾', bonus:{actions:1} }],
    [{ id:'r_wind', name:'Wind Walker', desc:'+2 actions/turn', icon:'🌬️', bonus:{actions:2} },
     { id:'r_trap', name:'Trapper', desc:'20% enemy skip first attack', icon:'🪤', bonus:{trapChance:0.2} },
     { id:'r_herbalism', name:'Herbalism', desc:'+3 heal/turn', icon:'🌿', bonus:{healPerTurn:3} }],
    [{ id:'r_eagle', name:'Eagle Eye', desc:'+2 explore radius', icon:'🦅', bonus:{explore:2} },
     { id:'r_ambush', name:'Ambush', desc:'+5 first strike dmg', icon:'🗡️', bonus:{firstStrike:5} },
     { id:'r_companion', name:'Animal Bond', desc:'+2 companion slots', icon:'🐺', bonus:{companionSlots:2} }],
    [{ id:'r_phantom', name:'Phantom Archer', desc:'+8 ATK, crits on 17+', icon:'👻', bonus:{atk:8,critRange:17} },
     { id:'r_nature', name:'One With Nature', desc:'+3 gather, +3 DEF', icon:'🌳', bonus:{gather:3,def:3} },
     { id:'r_scout_master', name:'Scout Master', desc:'+3 actions/turn', icon:'🔭', bonus:{actions:3} }],
  ],
  mage: [
    [{ id:'m_focus', name:'Arcane Focus', desc:'Spell CDs -1', icon:'🔮', bonus:{spellCdReduction:1} },
     { id:'m_barrier', name:'Mana Shield', desc:'+5 DEF', icon:'🔷', bonus:{def:5} },
     { id:'m_study', name:'Studious', desc:'+25% XP', icon:'📚', bonus:{xpMod:0.25} }],
    [{ id:'m_chain', name:'Chain Lightning', desc:'+10 spell damage', icon:'⚡', bonus:{spellDmgBonus:10} },
     { id:'m_ward', name:'Arcane Ward', desc:'+3 DEF', icon:'🛡️', bonus:{def:3} },
     { id:'m_transmute', name:'Transmuter', desc:'+3 gold/turn', icon:'🔄', bonus:{goldPerTurn:3} }],
    [{ id:'m_double', name:'Twincast', desc:'+4 ATK, +4 DEF', icon:'✨', bonus:{atk:4,def:4} },
     { id:'m_ritual', name:'Ritual Power', desc:'+5 ATK', icon:'🕯️', bonus:{atk:5} },
     { id:'m_sage', name:'Sage\'s Wisdom', desc:'+30% XP', icon:'🧙', bonus:{xpMod:0.3} }],
    [{ id:'m_surge', name:'Power Surge', desc:'+15 spell damage', icon:'💥', bonus:{spellDmgBonus:15} },
     { id:'m_manashield', name:'Greater Barrier', desc:'+8 DEF', icon:'🔷', bonus:{def:8} },
     { id:'m_enchant', name:'Enchanter', desc:'+3 gather, +3 gold/turn', icon:'✨', bonus:{gather:3,goldPerTurn:3} }],
    [{ id:'m_archmage', name:'Grand Archmage', desc:'+10 ATK, +50% XP', icon:'🌌', bonus:{atk:10,xpMod:0.5} },
     { id:'m_chrono', name:'Chronomancer', desc:'+4 actions/turn', icon:'⏳', bonus:{actions:4} },
     { id:'m_elementalist', name:'Elementalist', desc:'+10 ATK, +5 DEF', icon:'🌪️', bonus:{atk:10,def:5} }],
  ],
  paladin: [
    [{ id:'p_smite', name:'Holy Smite', desc:'+4 ATK', icon:'✝️', bonus:{atk:4} },
     { id:'p_aegis', name:'Aegis', desc:'+4 DEF', icon:'🛡️', bonus:{def:4} },
     { id:'p_prayer', name:'Prayer', desc:'Heal 5 HP/turn', icon:'🙏', bonus:{healPerTurn:5} }],
    [{ id:'p_consecrate', name:'Consecrate', desc:'+2 gather', icon:'⛪', bonus:{gather:2} },
     { id:'p_valor', name:'Valor', desc:'+5 ATK', icon:'⚔️', bonus:{atk:5} },
     { id:'p_mercy', name:'Mercy', desc:'+15 max HP', icon:'🕊️', bonus:{hp:15} }],
    [{ id:'p_bulwark', name:'Bulwark', desc:'+8 DEF', icon:'🏰', bonus:{def:8} },
     { id:'p_zeal', name:'Zeal', desc:'+7 ATK, -2 DEF', icon:'🔥', bonus:{atk:7,def:-2} },
     { id:'p_aura', name:'Aura of Light', desc:'+2 companion slots, +3 heal/turn', icon:'✨', bonus:{companionSlots:2,healPerTurn:3} }],
    [{ id:'p_divine', name:'Divine Shield', desc:'+10 DEF, +20 HP', icon:'💎', bonus:{def:10,hp:20} },
     { id:'p_crusade', name:'Crusade', desc:'+8 ATK', icon:'⚔️', bonus:{atk:8} },
     { id:'p_beacon', name:'Beacon', desc:'+3 gather, +2 explore', icon:'🗼', bonus:{gather:3,explore:2} }],
    [{ id:'p_avatar', name:'Avatar of Light', desc:'+6 ATK/DEF, +8 heal/turn', icon:'☀️', bonus:{atk:6,def:6,healPerTurn:8} },
     { id:'p_martyr', name:'Martyr', desc:'+12 DEF, +30 HP', icon:'💀', bonus:{def:12,hp:30} },
     { id:'p_saint', name:'Saint', desc:'+10 heal/turn, +40 HP', icon:'😇', bonus:{healPerTurn:10,hp:40} }],
  ],
  rogue: [
    [{ id:'ro_poison', name:'Poison Blade', desc:'+3 poison/round', icon:'🐍', bonus:{poisonDmg:3} },
     { id:'ro_pickpocket', name:'Pickpocket', desc:'+5 gold/combat', icon:'💰', bonus:{combatGold:5} },
     { id:'ro_agility', name:'Agility', desc:'+1 action/turn', icon:'💨', bonus:{actions:1} }],
    [{ id:'ro_backstab', name:'Deep Backstab', desc:'Crits deal 3x', icon:'🗡️', bonus:{critMult:3} },
     { id:'ro_stealth', name:'Vanish', desc:'+3 DEF', icon:'👤', bonus:{def:3} },
     { id:'ro_lockpick', name:'Lockpicking', desc:'+3 gold/turn', icon:'🔑', bonus:{goldPerTurn:3} }],
    [{ id:'ro_assassin', name:'Assassinate', desc:'Crit on 14+', icon:'💀', bonus:{critRange:14} },
     { id:'ro_evasion', name:'Evasion', desc:'+5 DEF', icon:'💫', bonus:{def:5} },
     { id:'ro_fence', name:'Black Market', desc:'+5 gold/turn', icon:'🏪', bonus:{goldPerTurn:5} }],
    [{ id:'ro_shadow', name:'Shadow Strike', desc:'+8 first hit dmg', icon:'🌑', bonus:{firstStrike:8} },
     { id:'ro_finesse', name:'Finesse', desc:'+4 ATK, +4 DEF', icon:'🎭', bonus:{atk:4,def:4} },
     { id:'ro_network', name:'Thieves Guild', desc:'+5 gold/turn', icon:'🏴', bonus:{goldPerTurn:5} }],
    [{ id:'ro_master', name:'Master Assassin', desc:'Crit on 12+, +8 ATK', icon:'☠️', bonus:{critRange:12,atk:8} },
     { id:'ro_phantom', name:'Phantom Thief', desc:'+10 gold/kill, +6 DEF', icon:'👻', bonus:{combatGold:10,def:6} },
     { id:'ro_kingpin', name:'Kingpin', desc:'+10 gold/turn, +4 ATK', icon:'👑', bonus:{goldPerTurn:10,atk:4} }],
  ],
  druid: [
    [{ id:'d_growth', name:'Wild Growth', desc:'+2 gather', icon:'🌱', bonus:{gather:2} },
     { id:'d_thorns', name:'Thorns Aura', desc:'+3 thorns damage', icon:'🌵', bonus:{thornsDmg:3} },
     { id:'d_heal', name:'Nature\'s Touch', desc:'+4 heal/turn', icon:'💚', bonus:{healPerTurn:4} }],
    [{ id:'d_summon', name:'Summon Treant', desc:'+5 ATK, +3 DEF', icon:'🌳', bonus:{atk:5,def:3} },
     { id:'d_harvest', name:'Abundant Harvest', desc:'+3 gather', icon:'☀️', bonus:{gather:3} },
     { id:'d_morph', name:'Shapeshift', desc:'+4 ATK, +4 DEF', icon:'🐻', bonus:{atk:4,def:4} }],
    [{ id:'d_storm', name:'Storm Call', desc:'+6 ATK', icon:'⛈️', bonus:{atk:6} },
     { id:'d_bloom', name:'Eternal Bloom', desc:'+4 gather', icon:'🌸', bonus:{gather:4} },
     { id:'d_pack', name:'Pack Leader', desc:'+2 companion slots', icon:'🐺', bonus:{companionSlots:2} }],
    [{ id:'d_terra', name:'Terraform Master', desc:'+3 gather, +3 ATK', icon:'🌍', bonus:{gather:3,atk:3} },
     { id:'d_ancient', name:'Ancient Wisdom', desc:'+40% XP', icon:'🦉', bonus:{xpMod:0.4} },
     { id:'d_regen', name:'Regeneration', desc:'+8 heal/turn, +20 HP', icon:'💗', bonus:{healPerTurn:8,hp:20} }],
    [{ id:'d_archdruid', name:'Archdruid', desc:'+5 gather, +5 ATK/DEF', icon:'🌿', bonus:{gather:5,atk:5,def:5} },
     { id:'d_worldtree', name:'World Tree', desc:'+50 HP, +10 heal/turn', icon:'🌳', bonus:{hp:50,healPerTurn:10} },
     { id:'d_seasons', name:'Season Master', desc:'+8 gather, +30% XP', icon:'☀️', bonus:{gather:8,xpMod:0.3} }],
  ],
  necro: [
    [{ id:'n_raise', name:'Mass Raise', desc:'+3 ATK', icon:'💀', bonus:{atk:3} },
     { id:'n_drain', name:'Soul Siphon', desc:'15% lifesteal', icon:'🩸', bonus:{lifesteal:0.15} },
     { id:'n_bone', name:'Bone Armor', desc:'+4 DEF', icon:'🦴', bonus:{def:4} }],
    [{ id:'n_curse', name:'Curse', desc:'Enemy ATK -3', icon:'☠️', bonus:{enemyAtkReduce:3} },
     { id:'n_shadow', name:'Shadow Pact', desc:'+5 ATK', icon:'🌑', bonus:{atk:5} },
     { id:'n_harvest', name:'Soul Harvest', desc:'+25% XP', icon:'👻', bonus:{xpMod:0.25} }],
    [{ id:'n_lich', name:'Lich Form', desc:'+5 ATK, +3 DEF', icon:'👑', bonus:{atk:5,def:3} },
     { id:'n_army', name:'Skeleton Army', desc:'+6 ATK', icon:'💀', bonus:{atk:6} },
     { id:'n_terror', name:'Terror', desc:'+4 DEF, +15 HP', icon:'😱', bonus:{def:4,hp:15} }],
    [{ id:'n_plague', name:'Plague', desc:'+5 poison/round', icon:'🦠', bonus:{poisonDmg:5} },
     { id:'n_revenant', name:'Revenant', desc:'+25 HP, +5 DEF', icon:'⚰️', bonus:{hp:25,def:5} },
     { id:'n_dark', name:'Dark Ritual', desc:'+8 ATK', icon:'🕯️', bonus:{atk:8} }],
    [{ id:'n_overlord', name:'Undead Overlord', desc:'+12 ATK', icon:'💀', bonus:{atk:12} },
     { id:'n_reaper', name:'Death Incarnate', desc:'+15 ATK, 20% instant kill', icon:'☠️', bonus:{atk:15,executeChance:0.2} },
     { id:'n_eternal', name:'Eternal Night', desc:'+8 ATK/DEF, +5 heal/turn', icon:'🌑', bonus:{atk:8,def:8,healPerTurn:5} }],
  ],
  bard: [
    [{ id:'b_song', name:'Battle Song', desc:'+3 ATK', icon:'🎵', bonus:{atk:3} },
     { id:'b_lore', name:'Lore Master', desc:'+30% XP', icon:'📖', bonus:{xpMod:0.3} },
     { id:'b_charm', name:'Charm', desc:'+3 DEF, +3 gold/turn', icon:'💫', bonus:{def:3,goldPerTurn:3} }],
    [{ id:'b_inspire', name:'Inspiring Melody', desc:'+1 action/turn', icon:'🎶', bonus:{actions:1} },
     { id:'b_tales', name:'Tall Tales', desc:'+40% XP', icon:'📜', bonus:{xpMod:0.4} },
     { id:'b_haggle', name:'Master Haggler', desc:'+5 gold/turn', icon:'💱', bonus:{goldPerTurn:5} }],
    [{ id:'b_rally', name:'Battle Hymn', desc:'+5 ATK, +3 DEF', icon:'📯', bonus:{atk:5,def:3} },
     { id:'b_encore', name:'Encore', desc:'+2 actions/turn', icon:'🔄', bonus:{actions:2} },
     { id:'b_diplomat', name:'Silver Tongue', desc:'+5 gold/turn, +3 DEF', icon:'🕊️', bonus:{goldPerTurn:5,def:3} }],
    [{ id:'b_epic', name:'Epic Ballad', desc:'+2 companion slots, +3 ATK', icon:'🎭', bonus:{companionSlots:2,atk:3} },
     { id:'b_fortune', name:'Fortune\'s Favor', desc:'+8 gold/turn', icon:'💰', bonus:{goldPerTurn:8} },
     { id:'b_sage', name:'Sage of Songs', desc:'+50% XP, +3 gather', icon:'🧙', bonus:{xpMod:0.5,gather:3} }],
    [{ id:'b_virtuoso', name:'Virtuoso', desc:'+8 ATK/DEF', icon:'🎵', bonus:{atk:8,def:8} },
     { id:'b_legend', name:'Living Legend', desc:'+100% XP', icon:'⭐', bonus:{xpMod:1.0} },
     { id:'b_emperor', name:'Emperor', desc:'+5 actions, +10 gold/turn', icon:'👑', bonus:{actions:5,goldPerTurn:10} }],
  ],
  champion: [
    [{ id:'ch_1a', name:'Titan Grip', desc:'+5 ATK', icon:'💪', bonus:{atk:5} }, { id:'ch_1b', name:'Iron Will', desc:'+5 DEF', icon:'🛡️', bonus:{def:5} }, { id:'ch_1c', name:'Bloodlust', desc:'+8 ATK, 30% lifesteal', icon:'🩸', bonus:{atk:8,lifesteal:0.3} }],
    [{ id:'ch_2a', name:'Colossus', desc:'+30 HP, +5 DEF', icon:'❤️', bonus:{hp:30,def:5} }, { id:'ch_2b', name:'Executioner', desc:'+10 ATK', icon:'⚔️', bonus:{atk:10} }, { id:'ch_2c', name:'Warlord', desc:'+3 actions', icon:'👑', bonus:{actions:3} }],
    [{ id:'ch_3a', name:'Apex', desc:'+12 ATK, crit 16+', icon:'🏆', bonus:{atk:12,critRange:16} }, { id:'ch_3b', name:'Immortal', desc:'+50 HP, +8 heal/turn', icon:'♾️', bonus:{hp:50,healPerTurn:8} }, { id:'ch_3c', name:'Dominator', desc:'+10 ATK/DEF', icon:'💎', bonus:{atk:10,def:10} }],
  ],
  archmage: [
    [{ id:'am_1a', name:'Spell Surge', desc:'+20 spell dmg', icon:'⚡', bonus:{spellDmgBonus:20} }, { id:'am_1b', name:'Mana Font', desc:'+8 DEF', icon:'🔮', bonus:{def:8} }, { id:'am_1c', name:'Arcane Intellect', desc:'+80% XP', icon:'📖', bonus:{xpMod:0.8} }],
    [{ id:'am_2a', name:'Meteor', desc:'+10 ATK, +10 first strike', icon:'☄️', bonus:{atk:10,firstStrike:10} }, { id:'am_2b', name:'Spell Weaver', desc:'+5 ATK/DEF', icon:'✨', bonus:{atk:5,def:5} }, { id:'am_2c', name:'Sage', desc:'+5 gather, +5 gold/turn', icon:'🧙', bonus:{gather:5,goldPerTurn:5} }],
    [{ id:'am_3a', name:'Omniscience', desc:'+100% XP, +5 gather', icon:'👁️', bonus:{xpMod:1.0,gather:5} }, { id:'am_3b', name:'Reality Warp', desc:'+15 ATK, +15 spell dmg', icon:'🌀', bonus:{atk:15,spellDmgBonus:15} }, { id:'am_3c', name:'Eternal', desc:'+50 HP, +10 heal/turn', icon:'♾️', bonus:{hp:50,healPerTurn:10} }],
  ],
  warlord: [
    [{ id:'wl_1a', name:'Legion', desc:'+3 companion slots', icon:'👥', bonus:{companionSlots:3} }, { id:'wl_1b', name:'Tactics', desc:'+5 ATK, +3 DEF', icon:'📋', bonus:{atk:5,def:3} }, { id:'wl_1c', name:'Fortify', desc:'+8 DEF', icon:'🏰', bonus:{def:8} }],
    [{ id:'wl_2a', name:'Grand Army', desc:'+5 companion slots', icon:'⚔️', bonus:{companionSlots:5} }, { id:'wl_2b', name:'Supply Lines', desc:'+5 gather', icon:'📦', bonus:{gather:5} }, { id:'wl_2c', name:'Iron Fist', desc:'+10 ATK', icon:'👊', bonus:{atk:10} }],
    [{ id:'wl_3a', name:'Emperor', desc:'+15 ATK/DEF', icon:'👑', bonus:{atk:15,def:15} }, { id:'wl_3b', name:'Hegemon', desc:'+15 gold/turn, +5 gather', icon:'💰', bonus:{goldPerTurn:15,gather:5} }, { id:'wl_3c', name:'Destroyer', desc:'+20 ATK', icon:'💀', bonus:{atk:20} }],
  ],
  shadowlord: [
    [{ id:'sl_1a', name:'Death Strike', desc:'Crit on 13+, +5 ATK', icon:'🌑', bonus:{critRange:13,atk:5} }, { id:'sl_1b', name:'Shadow Gold', desc:'+10 gold/kill', icon:'💰', bonus:{combatGold:10} }, { id:'sl_1c', name:'Phase', desc:'+6 DEF', icon:'👻', bonus:{def:6} }],
    [{ id:'sl_2a', name:'Void Blade', desc:'+12 ATK', icon:'⚔️', bonus:{atk:12} }, { id:'sl_2b', name:'Shadow Cloak', desc:'+10 DEF', icon:'🌑', bonus:{def:10} }, { id:'sl_2c', name:'Plunder Lord', desc:'+10 gold/turn', icon:'👑', bonus:{goldPerTurn:10} }],
    [{ id:'sl_3a', name:'Annihilate', desc:'+15 ATK, crit 10+', icon:'☠️', bonus:{atk:15,critRange:10} }, { id:'sl_3b', name:'Shadow King', desc:'+15 gold/kill, +8 DEF', icon:'👻', bonus:{combatGold:15,def:8} }, { id:'sl_3c', name:'Void Lord', desc:'+12 ATK/DEF', icon:'♾️', bonus:{atk:12,def:12} }],
  ],
  ascendant: [
    [{ id:'as_1a', name:'Transcend', desc:'+5 ATK/DEF', icon:'✨', bonus:{atk:5,def:5} }, { id:'as_1b', name:'Harmony', desc:'+4 gather, +5 heal/turn', icon:'☯️', bonus:{gather:4,healPerTurn:5} }, { id:'as_1c', name:'Enlighten', desc:'+60% XP', icon:'💡', bonus:{xpMod:0.6} }],
    [{ id:'as_2a', name:'Celestial', desc:'+8 ATK/DEF', icon:'⭐', bonus:{atk:8,def:8} }, { id:'as_2b', name:'Abundance', desc:'+8 gather, +8 gold/turn', icon:'🌾', bonus:{gather:8,goldPerTurn:8} }, { id:'as_2c', name:'Mastery', desc:'+3 actions, +50% XP', icon:'🏆', bonus:{actions:3,xpMod:0.5} }],
    [{ id:'as_3a', name:'Godhood', desc:'+15 ATK/DEF, +10 heal/turn', icon:'☀️', bonus:{atk:15,def:15,healPerTurn:10} }, { id:'as_3b', name:'Infinite', desc:'+100 HP, +5 actions', icon:'♾️', bonus:{hp:100,actions:5} }, { id:'as_3c', name:'Omnipotent', desc:'+10 gather, +20 gold/turn', icon:'👑', bonus:{gather:10,goldPerTurn:20} }],
  ],
};

let playerTalents = [];

function hasTalent(id) { return playerTalents.includes(id); }

function getTalentBonus(type) {
  let total = 0;
  playerTalents.forEach(tid => {
    for (const cls of Object.keys(TALENT_TREES)) {
      for (const tier of TALENT_TREES[cls]) {
        const t = tier.find(x => x.id === tid);
        if (t && t.bonus && t.bonus[type]) total += t.bonus[type];
      }
    }
  });
  return total;
}

function getAvailableTalentTiers() {
  const tree = TALENT_TREES[heroClass];
  if (!tree) return 0;
  const levels = tree.length <= 3 ? PRESTIGE_TALENT_LEVELS : TALENT_LEVELS;
  return Math.min(tree.length, levels.filter(l => player.level >= l).length);
}

async function offerTalent() {
  const tree = TALENT_TREES[heroClass];
  if (!tree) return;
  const tier = playerTalents.length;
  if (tier >= tree.length) return;
  const options = tree[tier];
  const labels = options.map(t => `${t.icon} ${t.name} — ${t.desc}`);
  const cls = getHeroClass();
  const choice = await showModal(`🌟 Talent Choice (Tier ${tier + 1})`, `Choose a talent for your ${cls?.name || 'Hero'}:`, labels);
  const talent = options[choice];
  playerTalents.push(talent.id);
  if (talent.bonus.hp) { player.maxHp += talent.bonus.hp; player.hp += talent.bonus.hp; }
  if (talent.bonus.actions) { player.maxActions += talent.bonus.actions; player.actions += talent.bonus.actions; }
  if (talent.bonus.explore) { techBonuses.exploreRadius += talent.bonus.explore; }
  recalcEquipmentBonuses();
  logEvent(`🌟 Talent: ${talent.icon} ${talent.name} — ${talent.desc}`, 'event');
}

function renderTalents() {
  const tl = document.getElementById('talent-list');
  if (!tl) return;
  const avail = getAvailableTalentTiers();
  const picked = playerTalents.length;
  if (picked === 0 && avail === 0) { tl.innerHTML = '<p style="color:#666">Level up to unlock talents</p>'; return; }
  tl.innerHTML = '';
  playerTalents.forEach(tid => {
    for (const cls of Object.keys(TALENT_TREES)) {
      for (const tier of TALENT_TREES[cls]) {
        const t = tier.find(x => x.id === tid);
        if (t) tl.insertAdjacentHTML('beforeend', `<div class="talent-item">${t.icon} ${t.name} — ${t.desc}</div>`);
      }
    }
  });
  if (picked < avail) tl.insertAdjacentHTML('beforeend', `<div class="talent-item" style="color:#f0c040">⚠ Talent choice available! End turn to pick.</div>`);
  const tree = TALENT_TREES[heroClass];
  if (tree) tl.insertAdjacentHTML('beforeend', `<div style="color:#666;font-size:0.9em">${picked}/${tree.length} talents</div>`);
}

// ── Trait/Perk System ──
const TRAIT_POOL = [
  { id:'berserker', name:'Berserker', icon:'🔥', desc:'+5 ATK, -3 DEF', bonus:{atk:5}, penalty:{def:3} },
  { id:'turtle', name:'Turtle Shell', icon:'🐢', desc:'+5 DEF, -3 ATK', bonus:{def:5}, penalty:{atk:3} },
  { id:'vampiric', name:'Vampiric', icon:'🧛', desc:'20% lifesteal, -15 max HP', bonus:{lifesteal:0.2}, penalty:{hp:15} },
  { id:'glass_cannon', name:'Glass Cannon', icon:'💎', desc:'+8 ATK, -20 max HP', bonus:{atk:8}, penalty:{hp:20} },
  { id:'iron_skin', name:'Iron Skin', icon:'🪨', desc:'+8 DEF, -2 actions/turn', bonus:{def:8}, penalty:{actions:2} },
  { id:'lucky', name:'Lucky', icon:'🍀', desc:'+3 gold/turn, -1 gather', bonus:{gold:3}, penalty:{gather:1} },
  { id:'scholar', name:'Scholar', icon:'📚', desc:'+50% XP, -3 ATK', bonus:{xp:0.5}, penalty:{atk:3} },
  { id:'warlord_trait', name:'Warlord', icon:'⚔️', desc:'+2 actions, -4 DEF', bonus:{actions:2}, penalty:{def:4} },
  { id:'merchant', name:'Merchant', icon:'💰', desc:'+5 gold/turn, -30% XP', bonus:{gold:5}, penalty:{xp:0.3} },
  { id:'hermit', name:'Hermit', icon:'🏔️', desc:'+3 gather, no companion bonuses', bonus:{gather:3}, penalty:{noCompanions:true} },
  { id:'daredevil', name:'Daredevil', icon:'🎲', desc:'Crits 3x dmg, fumbles 2x self-dmg', bonus:{critMult:3}, penalty:{fumbleMult:2} },
  { id:'pacifist', name:'Pacifist', icon:'☮️', desc:'+4 gather, +3 DEF, -5 ATK', bonus:{gather:4,def:3}, penalty:{atk:5} },
  { id:'cursed_blade', name:'Cursed Blade', icon:'🗡️', desc:'+10 ATK, lose 2 HP/turn', bonus:{atk:10}, penalty:{hpPerTurn:2} },
  { id:'phoenix_soul', name:'Phoenix Soul', icon:'🔥', desc:'Revive once at full HP, -4 ATK', bonus:{revive:true}, penalty:{atk:4} },
  { id:'blood_pact', name:'Blood Pact', icon:'🩸', desc:'+6 ATK, +6 DEF, halve max HP', bonus:{atk:6,def:6}, penalty:{halfHp:true} },
  { id:'fortune_hunter', name:'Fortune Hunter', icon:'🗝️', desc:'Double event loot, -20% XP', bonus:{doubleLoot:true}, penalty:{xp:0.2} },
];

let playerTraits = [];
let declinedTraits = new Set();
let usedPhoenixSoul = false;

function hasTrait(id) { return playerTraits.some(t => t.id === id); }

function getTraitBonus(type) {
  let total = 0;
  playerTraits.forEach(t => { if (t.bonus[type] !== undefined && typeof t.bonus[type] === 'number') total += t.bonus[type]; });
  return total;
}
function getTraitPenalty(type) {
  let total = 0;
  playerTraits.forEach(t => { if (t.penalty[type] !== undefined && typeof t.penalty[type] === 'number') total += t.penalty[type]; });
  return total;
}
function hasTraitFlag(flag) {
  return playerTraits.some(t => t.bonus[flag] === true || t.penalty[flag] === true);
}

async function offerTraitChoice() {
  const available = TRAIT_POOL.filter(t => !hasTrait(t.id) && !declinedTraits.has(t.id));
  if (available.length < 3) return;
  const shuffled = available.sort(() => rand() - 0.5);
  const offered = shuffled.slice(0, 3);
  const labels = offered.map(t => `${t.icon} ${t.name}: ${t.desc}`);
  labels.push('Decline (lose these 3 forever)');
  const pick = await showModal('🎭 Choose a Trait', 'Traits are PERMANENT — benefits AND penalties. Choose wisely:', labels);
  if (pick === 3) {
    offered.forEach(t => declinedTraits.add(t.id));
    logEvent('Declined trait choices — those 3 are gone forever.', 'info');
    return;
  }
  const chosen = offered[pick];
  playerTraits.push(chosen);
  if (chosen.penalty.hp) { player.maxHp -= chosen.penalty.hp; player.hp = Math.min(player.hp, player.maxHp); }
  if (chosen.penalty.halfHp) { player.maxHp = Math.floor(player.maxHp / 2); player.hp = Math.min(player.hp, player.maxHp); }
  if (chosen.penalty.actions) { player.maxActions = Math.max(1, player.maxActions - chosen.penalty.actions); }
  if (chosen.bonus.actions) { player.maxActions += chosen.bonus.actions; player.actions += chosen.bonus.actions; }
  recalcEquipmentBonuses();
  logEvent(`🎭 Trait acquired: ${chosen.icon} ${chosen.name} — ${chosen.desc}`, 'event');
}

function renderTraits() {
  const tl = document.getElementById('trait-list');
  if (playerTraits.length === 0) { tl.innerHTML = '<p style="color:#666">Traits offered every 5 turns</p>'; return; }
  tl.innerHTML = '';
  playerTraits.forEach(t => {
    tl.insertAdjacentHTML('beforeend', `<div class="trait-item">${t.icon} <strong>${t.name}</strong> — <span class="trait-bonus">${Object.entries(t.bonus).filter(([k,v])=>v!==true).map(([k,v])=>`+${v} ${k}`).join(', ')}</span> <span class="trait-penalty">${Object.entries(t.penalty).filter(([k,v])=>v!==true).map(([k,v])=>`-${v} ${k}`).join(', ')}</span></div>`);
  });
}

// ── NPC Faction Reputation ──
const NPC_FACTIONS = {
  merchants_guild: { name:"Merchants' Guild", icon:'💰', color:'#ffaa00', desc:'Trade and wealth' },
  arcane_order:    { name:'Arcane Order',     icon:'🔮', color:'#aa44ff', desc:'Magic and knowledge' },
  iron_legion:     { name:'Iron Legion',      icon:'⚔️', color:'#ff4444', desc:'Military and conquest' },
};
const REPUTATION_THRESHOLDS = [
  { level:10, label:'Friendly' },
  { level:25, label:'Honored' },
  { level:50, label:'Exalted' },
];
let reputation = { merchants_guild:0, arcane_order:0, iron_legion:0 };

const FACTION_QUESTS = [
  { faction:'merchants_guild', desc:'Deliver trade goods to a settlement', icon:'📦' },
  { faction:'merchants_guild', desc:'Escort a merchant caravan (pay 3 gold)', icon:'🐴', cost:{gold:3} },
  { faction:'arcane_order', desc:'Collect arcane reagents from the wilds', icon:'🧪' },
  { faction:'arcane_order', desc:'Study ancient ruins (pay 3 ore)', icon:'📖', cost:{ore:3} },
  { faction:'iron_legion', desc:'Clear a hostile camp for the Legion', icon:'⚔️' },
  { faction:'iron_legion', desc:'Supply weapons to the front (pay 3 ore)', icon:'🗡️', cost:{ore:3} },
];

function getRepLevel(factionId) {
  const rep = reputation[factionId] || 0;
  for (let i = REPUTATION_THRESHOLDS.length - 1; i >= 0; i--) {
    if (rep >= REPUTATION_THRESHOLDS[i].level) return REPUTATION_THRESHOLDS[i].label;
  }
  return 'Neutral';
}

function getRepRewards(factionId) {
  const rep = reputation[factionId] || 0;
  const rewards = {};
  if (factionId === 'merchants_guild') {
    if (rep >= 10) rewards.gold = 2;
    if (rep >= 25) rewards.goldPerTurn = 2;
    if (rep >= 50) rewards.freeTrades = true;
  } else if (factionId === 'arcane_order') {
    if (rep >= 10) rewards.xpBonus = 0.1;
    if (rep >= 25) rewards.spellCdReduction = 1;
    if (rep >= 50) rewards.doubleCast = true;
  } else if (factionId === 'iron_legion') {
    if (rep >= 10) rewards.atkBonus = 2;
    if (rep >= 25) rewards.defBonus = 3;
    if (rep >= 50) rewards.critBonus = 3;
  }
  return rewards;
}

async function offerFactionQuest() {
  const factions = Object.entries(NPC_FACTIONS);
  const labels = factions.map(([k, f]) => {
    const quests = FACTION_QUESTS.filter(q => q.faction === k);
    const q = quests[rng(0, quests.length-1)];
    return `${f.icon} ${f.name}: ${q.desc} (+5 rep)`;
  });
  labels.push('Decline all');
  const pick = await showModal('🏛️ Faction Quest', 'A faction envoy arrives. Help one — the others will notice.\nChoosing one: +5 rep, others: -2 rep.', labels);
  if (pick >= factions.length) { logEvent('Declined all faction quests.', 'info'); return; }
  const [chosenKey] = factions[pick];
  const quests = FACTION_QUESTS.filter(q => q.faction === chosenKey);
  const quest = quests[rng(0, quests.length-1)];
  if (quest.cost && !canAfford(quest.cost)) { logEvent(`Can't afford faction quest cost!`, 'danger'); return; }
  if (quest.cost) payCost(quest.cost);
  reputation[chosenKey] = Math.min(100, (reputation[chosenKey] || 0) + 5);
  for (const [k] of factions) {
    if (k !== chosenKey) reputation[k] = Math.max(0, (reputation[k] || 0) - 2);
  }
  logEvent(`${NPC_FACTIONS[chosenKey].icon} Completed quest for ${NPC_FACTIONS[chosenKey].name}! +5 rep.`, 'event');
  // check threshold rewards
  for (const th of REPUTATION_THRESHOLDS) {
    if (reputation[chosenKey] === th.level) {
      logEvent(`🏛️ Reached ${th.label} with ${NPC_FACTIONS[chosenKey].name}! New rewards unlocked.`, 'event');
    }
  }
}

function renderReputation() {
  const rl = document.getElementById('rep-list');
  if (Object.values(reputation).every(v => v === 0)) { rl.innerHTML = '<p style="color:#666">Faction quests every 3 turns</p>'; return; }
  rl.innerHTML = '';
  for (const [k, f] of Object.entries(NPC_FACTIONS)) {
    const rep = reputation[k] || 0;
    const level = getRepLevel(k);
    const nextTh = REPUTATION_THRESHOLDS.find(th => th.level > rep);
    const pct = nextTh ? Math.min(100, (rep / nextTh.level) * 100) : 100;
    rl.insertAdjacentHTML('beforeend', `<div class="rep-item">${f.icon} <span style="color:${f.color}">${f.name}</span><div class="rep-bar"><div class="rep-bar-fill" style="width:${pct}%;background:${f.color}"></div></div><span style="color:#aaa">${rep} (${level})</span></div>`);
  }
}

// ── Weather System ──
const WEATHER_TYPES = [
  { name:'Clear', icon:'☀️', effect:null, desc:'No weather effects.' },
  { name:'Clear', icon:'☀️', effect:null, desc:'No weather effects.' },
  { name:'Rain', icon:'🌧️', effect:'rain', desc:'Farms +1. Movement slippery (-1 DEF in combat).' },
  { name:'Storm', icon:'⛈️', effect:'storm', desc:'Exploration costs +1 action. +2 enemy ATK.' },
  { name:'Fog', icon:'🌁', effect:'wfog', desc:'Visibility reduced. No scouting.' },
  { name:'Snow', icon:'🌨️', effect:'snow', desc:'Gathering -1 each. Ruins yield double loot.' },
];

// ── Map Landmarks ──
const LANDMARKS = [
  { name:'Ancient Tower', icon:'🗼', desc:'Permanent +1 explore radius.', effect:'exploreRadius', color:'#d4af37' },
  { name:'Crystal Lake', icon:'💎', desc:'+2 ore and +2 gold.', effect:'crystalLoot', color:'#40e0d0' },
  { name:'Dragon\'s Lair', icon:'🐉', desc:'Defeat the dragon for massive rewards!', effect:'dragonFight', color:'#ff4444' },
  { name:'Sacred Grove', icon:'🌳', desc:'Permanent +5 max HP and full heal.', effect:'sacredGrove', color:'#00cc44' },
  { name:'Astral Obelisk', icon:'🔮', desc:'+15 XP and unlock a random tech discount.', effect:'obelisk', color:'#aa44ff' },
];

// ── Dungeon Data ──
const DUNGEON_ROOMS = [
  { name:'Entrance Hall', type:'combat', enemy:'Skeleton Guard', hp:10, atk:3, xp:4, loot:{gold:1} },
  { name:'Trap Corridor', type:'combat', enemy:'Dart Trap', hp:8, atk:5, xp:3, loot:{} },
  { name:'Armory', type:'combat', enemy:'Animated Armor', hp:14, atk:4, xp:6, loot:{ore:2} },
  { name:'Library', type:'combat', enemy:'Shade', hp:12, atk:4, xp:5, loot:{gold:2} },
  { name:'Vault', type:'combat', enemy:'Mimic', hp:16, atk:5, xp:8, loot:{gold:3} },
  { name:'Flooded Chamber', type:'combat', enemy:'Drowned Revenant', hp:18, atk:6, xp:8, loot:{fish:3} },
  { name:'Fungal Garden', type:'combat', enemy:'Myconid Elder', hp:15, atk:4, xp:7, loot:{grain:3} },
  { name:'Torture Chamber', type:'combat', enemy:'Pain Golem', hp:20, atk:7, xp:10, loot:{ore:3} },
  { name:'Ancient Shrine', type:'rest', healPct:0.3, desc:'Warm light radiates from an ancient shrine. You feel your wounds closing.' },
  { name:'Abandoned Camp', type:'rest', healPct:0.15, desc:'Previous adventurers left supplies. You rest briefly and bind your wounds.' },
  { name:'Crystal Cavern', type:'treasure', loot:{gold:5,ore:2}, desc:'Glittering crystals line the walls. You harvest what you can carry.' },
  { name:'Forgotten Treasury', type:'treasure', loot:{gold:8}, desc:'Piles of ancient coins! Whoever built this dungeon was wealthy.' },
  { name:'Puzzle Lock', type:'puzzle', desc:'A door with interlocking stone mechanisms blocks your path.', successXp:12, failDmg:8 },
  { name:'Riddle Sphinx', type:'puzzle', desc:'A stone sphinx speaks: "Answer me, or be destroyed."', successXp:15, failDmg:12 },
  { name:'Underground Market', type:'shop', desc:'A hooded goblin merchant sits behind a makeshift stall. "Psst, adventurer... interested?"' },
  { name:'Crossroads', type:'fork', desc:'The dungeon splits. Left path glows faintly red. Right path echoes with clinking coins.' },
];
const DUNGEON_BOSSES = [
  { name:'Lich King', hp:30, atk:8, xp:25, loot:{gold:6,ore:3}, phase2:{name:'Lich King (Phylactery)', hp:20, atk:10, xp:15} },
  { name:'Ancient Golem', hp:40, atk:7, xp:30, loot:{stone:5,gold:4}, phase2:{name:'Golem Core', hp:15, atk:12, xp:10} },
  { name:'Shadow Dragon', hp:35, atk:9, xp:35, loot:{gold:8,ore:4}, phase2:{name:'Shadow Dragon (Enraged)', hp:25, atk:13, xp:20} },
  { name:'Beholder Tyrant', hp:45, atk:10, xp:40, loot:{gold:10,ore:5}, phase2:{name:'Beholder (All Eyes Open)', hp:20, atk:14, xp:15} },
  { name:'Mind Flayer Overlord', hp:38, atk:11, xp:38, loot:{gold:12}, phase2:{name:'Mind Flayer (Psychic Storm)', hp:22, atk:15, xp:18} },
  { name:'Vampire Lord', hp:42, atk:9, xp:36, loot:{gold:9,grain:6}, phase2:{name:'Vampire Lord (Bat Swarm)', hp:18, atk:8, xp:12} },
  { name:'Rat King', hp:25, atk:6, xp:20, loot:{gold:4}, isJoke:true, phase2:{name:'MEGA RAT KING', hp:50, atk:15, xp:40, loot:{gold:20}} },
];

// ── Companion Data ──
const COMPANION_POOL = [
  { id:'squire', name:'Squire', icon:'🧑‍🤝‍🧑', desc:'Young warrior in training', bonus:'atk', value:2, flavor:'Your loyal squire fights by your side.' },
  { id:'priestess', name:'Priestess', icon:'🙏', desc:'Heals 4 HP/turn', bonus:'heal', value:4, flavor:'A wandering priestess offers divine aid.' },
  { id:'scout', name:'Scout', icon:'🏃', desc:'+1 action/turn', bonus:'actions', value:1, flavor:'A swift ranger joins your party.' },
  { id:'merchant', name:'Merchant', icon:'💼', desc:'+2 gold/turn', bonus:'gold', value:2, flavor:'A shrewd trader shares profits.' },
  { id:'blacksmith', name:'Blacksmith', icon:'⚒️', desc:'+2 DEF', bonus:'def', value:2, flavor:'A master smith reinforces your armor.' },
  { id:'wizard', name:'Wizard', icon:'🧙', desc:'+20% XP', bonus:'xp', value:0.2, flavor:'An arcane scholar shares wisdom.' },
  { id:'beastmaster', name:'Beastmaster', icon:'🐺', desc:'+3 ATK', bonus:'atk', value:3, flavor:'A wild hunter and their wolf companion.' },
  { id:'herbalist', name:'Herbalist', icon:'🌿', desc:'+1 gather', bonus:'gather', value:1, flavor:'An herbalist improves your resource yields.' },
];
const MAX_COMPANIONS = 3;

// ── Champion Companions (super-rare elite hirelings) ──
const CHAMPION_POOL = [
  { id:'dragon_knight', name:'Dragon Knight Vyraxis', icon:'🐉', desc:'+8 ATK, +3 DEF', bonus:'atk', value:8, defValue:3, flavor:'A legendary dragon rider descends from the sky, offering their blade to your cause.', isChampion:true },
  { id:'archmage_zephyra', name:'Archmage Zephyra', icon:'🌟', desc:'+30% XP, -2 spell CDs', bonus:'xp', value:0.3, spellCdReduce:2, flavor:'The most powerful mage in a century emerges from a portal, seeking a worthy leader.', isChampion:true },
  { id:'dwarven_king', name:'Dwarven King Thordin', icon:'👑', desc:'+5 gather, +5 gold/turn', bonus:'gather', value:5, goldValue:5, flavor:'An exiled dwarven king pledges his axe and treasury knowledge to your campaign.', isChampion:true },
  { id:'shadow_assassin', name:'Shadow Assassin Nyx', icon:'🗡️', desc:'+6 ATK, +2 actions', bonus:'atk', value:6, actionsValue:2, flavor:'A figure materializes from the shadows. "I\'ve been watching you. You\'re worthy."', isChampion:true },
  { id:'celestial_guardian', name:'Celestial Guardian Auriel', icon:'👼', desc:'Heal 8/turn, +5 DEF, revive once', bonus:'heal', value:8, defValue:5, revive:true, flavor:'An angelic warrior descends in a column of light, swearing an oath to protect you.', isChampion:true },
  { id:'merchant_prince', name:'Merchant Prince Goldweaver', icon:'💰', desc:'+10 gold/turn, free trades', bonus:'gold', value:10, freeTrade:true, flavor:'The wealthiest trader in the realm arrives with a caravan, offering partnership.', isChampion:true },
];

// ── Joke Items (super-rare ridiculous loot) ──
const JOKE_ITEMS = [
  { name:'Rubber Chicken of Doom', icon:'🐔', slot:'weapon', atk:3, def:0, rarity:5, special:'joke_chicken', desc:'Enemies flee in confused terror. 15% chance to win combat instantly via embarrassment.' },
  { name:'Sword of a Thousand Truths', icon:'⚔️', slot:'weapon', atk:99, def:0, rarity:5, special:'joke_truths', hpPenalty:50, desc:'+99 ATK but -50 max HP. The truth hurts... you mostly.' },
  { name:'Holy Hand Grenade', icon:'💣', slot:'artifact', atk:0, def:0, rarity:5, special:'joke_grenade', uses:3, desc:'Deals 100 damage. 3 uses then it explodes (you take 20 dmg).' },
  { name:'Helm of Opposite Alignment', icon:'🎭', slot:'armor', atk:0, def:15, rarity:5, special:'joke_alignment', desc:'+15 DEF but all your log messages are backwards for 10 turns.' },
  { name:'Ring of Procrastination', icon:'💤', slot:'ring', atk:0, def:0, rarity:5, special:'joke_procrastinate', desc:'50% chance each turn to gain +2 bonus actions. 50% chance to lose 1 action. "I\'ll fight later."' },
  { name:'Boots of Banana Peels', icon:'🍌', slot:'boots', atk:0, def:0, rarity:5, special:'joke_banana', desc:'+3 move speed, but 10% chance to trip and take 5 dmg per move. Comedy gold.' },
  { name:'The Necronomicon for Dummies', icon:'📕', slot:'artifact', atk:2, def:2, rarity:5, special:'joke_necro', desc:'Summon random stuff each turn. Results vary from "helpful" to "oh no."' },
  { name:'Pants of Holding', icon:'👖', slot:'armor', atk:0, def:3, rarity:5, special:'joke_pants', desc:'+3 DEF, +50% resource gathering. Your pockets are literally infinite.' },
  { name:'Staff of the Meme Lord', icon:'🃏', slot:'weapon', atk:7, def:0, rarity:5, special:'joke_meme', desc:'Critical hits display ridiculous messages. +50% crit chance.' },
  { name:'Shield of Monday Morning', icon:'😴', slot:'armor', atk:0, def:20, rarity:5, special:'joke_monday', desc:'+20 DEF. You\'re too tired to feel pain. -3 ATK because effort is hard.' },
];
let jokeItemUses = {};

// ── Spell Book Data ──
const SPELL_SCHOOLS = {
  fire: { name:'Fire', icon:'🔥', color:'#ff4444', desc:'Destruction and damage' },
  holy: { name:'Holy', icon:'✨', color:'#ffdd44', desc:'Healing and protection' },
  shadow: { name:'Shadow', icon:'🌑', color:'#9944ff', desc:'Debuffs and drain' },
};
const MAX_SPELL_SCHOOLS = 2;
let unlockedSchools = new Set();

const SPELL_POOL = [
  { id:'lightning', name:'Lightning Bolt', icon:'⚡', desc:'Deal 15 damage in next combat', cooldown:5, effect:'combatDmg', value:15, school:'fire' },
  { id:'earthquake', name:'Earthquake', icon:'💥', desc:'Deal 25 damage, costs 3 HP', cooldown:7, effect:'combatDmg', value:25, hpCost:3, school:'fire' },
  { id:'summon', name:'Summon Elemental', icon:'🌪️', desc:'+5 ATK next combat', cooldown:5, effect:'combatAtk', value:5, school:'fire' },
  { id:'inferno', name:'Inferno', icon:'🔥', desc:'Deal 35 damage, costs 5 HP', cooldown:8, effect:'combatDmg', value:35, hpCost:5, school:'fire' },
  { id:'meteor', name:'Meteor Strike', icon:'☄️', desc:'Deal 30 damage in next combat', cooldown:10, effect:'combatDmg', value:30, school:'fire' },
  { id:'barrier', name:'Arcane Barrier', icon:'🔷', desc:'+8 DEF for 2 turns', cooldown:6, effect:'tempDef', value:8, duration:2, school:'holy' },
  { id:'bless', name:'Blessing', icon:'✝️', desc:'+3 ATK/DEF for 3 turns', cooldown:6, effect:'tempBuff', atkVal:3, defVal:3, duration:3, school:'holy' },
  { id:'teleport', name:'Teleport', icon:'🌀', desc:'Return to origin instantly', cooldown:8, effect:'teleport', school:'holy' },
  { id:'divination', name:'Divination', icon:'🔮', desc:'Reveal 4-hex radius', cooldown:5, effect:'reveal', value:4, school:'holy' },
  { id:'divine_shield', name:'Divine Shield', icon:'🛡️', desc:'Block all damage 1 turn', cooldown:8, effect:'invincible', duration:1, school:'holy' },
  { id:'resurrection', name:'Resurrection', icon:'💫', desc:'Revive on death (pre-cast)', cooldown:15, effect:'revive', school:'holy' },
  { id:'drain', name:'Life Drain', icon:'🩸', desc:'Steal 12 HP from next enemy', cooldown:5, effect:'combatHeal', value:12, school:'shadow' },
  { id:'transmute', name:'Transmute', icon:'🔄', desc:'Convert 5 of any resource to 5 gold', cooldown:4, effect:'transmute', school:'shadow' },
  { id:'timestop', name:'Time Stop', icon:'⏳', desc:'+3 actions this turn', cooldown:8, effect:'actions', value:3, school:'shadow' },
  { id:'hex_spell', name:'Hex', icon:'👁️', desc:'Enemy -5 ATK for 3 turns', cooldown:6, effect:'hexDebuff', value:5, duration:3, school:'shadow' },
  { id:'firestorm', name:'Firestorm', icon:'🌋', desc:'Deal 45 damage, costs 8 HP', cooldown:10, effect:'combatDmg', value:45, hpCost:8, school:'fire' },
  { id:'flame_blade', name:'Flame Blade', icon:'🗡️', desc:'+8 ATK next combat', cooldown:6, effect:'combatAtk', value:8, school:'fire' },
  { id:'forge_heart', name:'Heart of the Forge', icon:'⚒️', desc:'Conjure +4 ore and +3 stone', cooldown:7, effect:'conjure', res:{ore:4,stone:3}, school:'fire' },
  { id:'sunburst', name:'Sunburst', icon:'🌞', desc:'Deal 20 dmg next combat and heal 10 HP', cooldown:7, effect:'sunburst', value:20, heal:10, school:'fire' },
  { id:'mending', name:'Greater Mending', icon:'💖', desc:'Fully restore HP', cooldown:10, effect:'fullHeal', school:'holy' },
  { id:'sanctuary', name:'Sanctuary', icon:'⛪', desc:'+5 ATK/DEF for 4 turns', cooldown:10, effect:'tempBuff', atkVal:5, defVal:5, duration:4, school:'holy' },
  { id:'bountiful', name:'Bountiful Harvest', icon:'🌾', desc:'Conjure +5 grain, +3 fish, +3 wood', cooldown:7, effect:'conjure', res:{grain:5,fish:3,wood:3}, school:'holy' },
  { id:'far_sight', name:'Eagle\'s Far Sight', icon:'🦅', desc:'Reveal 7-hex radius', cooldown:9, effect:'reveal', value:7, school:'holy' },
  { id:'shadow_step', name:'Shadow Step', icon:'👣', desc:'+2 actions this turn', cooldown:5, effect:'actions', value:2, school:'shadow' },
  { id:'curse_weakness', name:'Curse of Weakness', icon:'🕸️', desc:'Enemy -8 ATK for 3 turns', cooldown:9, effect:'hexDebuff', value:8, duration:3, school:'shadow' },
  { id:'gold_whisper', name:'Whispers of Gold', icon:'🪙', desc:'Conjure 6 gold from the void', cooldown:8, effect:'conjure', res:{gold:6}, school:'shadow' },
  { id:'chrono_rift', name:'Chrono Rift', icon:'🌀', desc:'Reset all other spell cooldowns', cooldown:14, effect:'resetCd', school:'shadow' },
  { id:'soul_swap', name:'Soul Swap', icon:'💀', desc:'Steal 20 HP from next enemy', cooldown:8, effect:'combatHeal', value:20, school:'shadow' },
];

// ── World Boss Data ──
const WORLD_BOSS_MIN_TURN = 12;
const WORLD_BOSS_BASE_CHANCE = 0.04;
const WORLD_BOSS_RAMP = 0.02;
const WORLD_BOSSES = [
  { name:'The Colossus', icon:'🗿', enemy:'Colossus', hp:60, atk:12, xp:50, loot:{gold:15,stone:8,ore:5}, desc:'A titanic stone giant strides across the land!' },
  { name:'Void Wyrm', icon:'🐍', enemy:'Void Wyrm', hp:55, atk:14, xp:55, loot:{gold:12,ore:8}, desc:'A serpent of pure darkness tears through reality!' },
  { name:'Storm Titan', icon:'⛈️', enemy:'Storm Titan', hp:65, atk:11, xp:60, loot:{gold:18,wood:6,stone:6}, desc:'Lightning incarnate walks the earth!' },
  { name:'Plague Mother', icon:'🦠', enemy:'Plague Mother', hp:50, atk:10, xp:45, loot:{gold:10,grain:10,fish:5}, desc:'A festering horror spreads rot across the land!' },
  { name:'Astral Devourer', icon:'👁️', enemy:'Astral Devourer', hp:70, atk:13, xp:65, loot:{gold:20,ore:6}, desc:'An eldritch abomination from beyond the stars!' },
];
let lastBossTurn = 0;

// ── The Tarrasque ──
const TARRASQUE_CHANCE = 0.00001;
let tarrasque = null;

// ── Crafting Recipes ──
const RECIPES = [
  { id:'healPotion', name:'Healing Potion', icon:'🧪', desc:'Restore 20 HP', cost:{grain:3,fish:2}, effect:'heal', value:20 },
  { id:'strPotion', name:'Strength Elixir', icon:'💪', desc:'+3 ATK for 3 turns', cost:{ore:2,grain:2}, effect:'tempAtk', value:3, duration:3 },
  { id:'defPotion', name:'Iron Skin Brew', icon:'🛡️', desc:'+4 DEF for 3 turns', cost:{stone:2,ore:1,fish:1}, effect:'tempDef', value:4, duration:3 },
  { id:'speedPotion', name:'Haste Tonic', icon:'⚡', desc:'+2 actions this turn', cost:{grain:2,fish:2}, effect:'actions', value:2 },
  { id:'revealScroll', name:'Map Scroll', icon:'🗺️', desc:'Reveal 4-hex radius', cost:{wood:3,gold:1}, effect:'reveal', value:4 },
  { id:'goldElixir', name:'Midas Draught', icon:'✨', desc:'Turn 3 stone + 3 ore into 8 gold', cost:{stone:3,ore:3}, effect:'gold', value:8 },
  { id:'bombScroll', name:'Fire Bomb', icon:'💣', desc:'+20 damage next combat', cost:{ore:3,wood:2}, effect:'combatDmg', value:20 },
  { id:'summonScroll', name:'Guardian Scroll', icon:'👻', desc:'+6 DEF for 2 turns', cost:{gold:2,stone:2}, effect:'tempDef', value:6, duration:2 },
  { id:'antidote', name:'Antidote', icon:'💊', desc:'Cure poison, +5 HP', cost:{grain:2,fish:1}, effect:'heal', value:5 },
  { id:'xpTonic', name:'XP Tonic', icon:'📗', desc:'+15 XP instantly', cost:{gold:2,grain:2}, effect:'xp', value:15 },
  { id:'smokeBomb', name:'Smoke Bomb', icon:'💨', desc:'Escape next combat', cost:{wood:2,ore:1}, effect:'smokeBomb', value:0 },
  { id:'wardScroll', name:'Warding Scroll', icon:'🔰', desc:'+3 DEF for 4 turns', cost:{stone:2,gold:1}, effect:'tempDef', value:3, duration:4 },
  { id:'prospector', name:"Prospector's Kit", icon:'⛏️', desc:'Reveal adjacent hexes', cost:{wood:2,stone:2}, effect:'prospector', value:2 },
  { id:'elemFlask', name:'Elemental Flask', icon:'🌊', desc:'+15 dmg + +3 DEF 3 turns', cost:{ore:2,fish:2}, effect:'combo', value:3, duration:3, dmgValue:15 },
  { id:'homeScroll', name:'Homeward Scroll', icon:'🏠', desc:'Teleport to origin', cost:{gold:3}, effect:'homeward', value:0 },
  { id:'feast', name:'Feast Platter', icon:'🍖', desc:'Full heal + +2 actions', cost:{grain:5,fish:3}, effect:'feast', value:2 },
];

// ── Terraform Data ──
const TERRAFORM_OPTIONS = {
  desert:  { to:'plains', cost:{wood:3,grain:2}, desc:'Irrigate → Plains', icon:'💧' },
  swamp:   { to:'plains', cost:{stone:3,wood:2}, desc:'Drain → Plains', icon:'🏗️' },
  plains:  { to:'forest', cost:{wood:2,grain:3}, desc:'Plant → Forest', icon:'🌱' },
  hills:   { to:'mountain', cost:{stone:4,ore:2}, desc:'Fortify → Mountain', icon:'⛰️' },
};

// ── Legacy Vault Data ──
const LEGACY_ARTIFACTS = [
  { id:'crown_conqueror', name:'Crown of the Conqueror', icon:'👑', desc:'+3 ATK permanently', bonus:'atk', value:3 },
  { id:'shield_ages', name:'Shield of Ages', icon:'🛡️', desc:'+3 DEF permanently', bonus:'def', value:3 },
  { id:'heart_titan', name:'Heart of the Titan', icon:'❤️', desc:'+15 max HP permanently', bonus:'hp', value:15 },
  { id:'merchants_eye', name:'Merchant\'s Eye', icon:'💰', desc:'+3 gold/turn permanently', bonus:'gold', value:3 },
  { id:'explorers_compass', name:'Explorer\'s Compass', icon:'🧭', desc:'+1 explore radius permanently', bonus:'explore', value:1 },
  { id:'tome_eternity', name:'Tome of Eternity', icon:'📖', desc:'+20% XP permanently', bonus:'xp', value:0.2 },
  { id:'seed_life', name:'Seed of Life', icon:'🌱', desc:'+1 gather from all buildings permanently', bonus:'gather', value:1 },
  { id:'hourglass', name:'Hourglass of Fate', icon:'⏳', desc:'+1 action/turn permanently', bonus:'actions', value:1 },
];

// ── Game Stats Tracking ──
const gameStats = {
  totalDamageDealt: 0,
  totalDamageTaken: 0,
  totalResourcesGathered: 0,
  totalGoldEarned: 0,
  totalHexesExplored: 0,
  totalItemsCrafted: 0,
  totalSpellsCast: 0,
  totalDungeonsCleared: 0,
  totalBossesDefeated: 0,
  longestWinStreak: 0,
  currentWinStreak: 0,
};

// ── Game State ──
let gameSeed = Date.now();
let noise, noise2;
let world = new Map();
let playerPos = { q: 0, r: 0 };
let selectedHex = null;
let currentWorldEvent = null;
let currentWeather = WEATHER_TYPES[0];
let heroClass = null;
let landmarksFound = new Set();
let skeletonAllies = 0;
let companions = [];
let spellBook = [];
let spellCooldowns = {};
let spellBuffs = { barrierTurns:0, barrierDef:0, blessTurns:0, blessAtk:0, blessDef:0, summonAtk:0, drainHeal:0, lightningDmg:0, invincibleTurns:0, resurrectionReady:false, hexDebuffTurns:0, hexDebuffVal:0 };
let worldBossDefeated = 0;
let legacyVault = [];
let craftBuffs = { atkTurns:0, atkVal:0, defTurns:0, defVal:0 };
// rivalDiplomacy is now per-rival in rivals[].diplomacy

const player = {
  hp: 20, maxHp: 20, xp: 0, xpNext: 10, level: 1,
  atk: 4, def: 1,
  resources: { wood: 5, stone: 3, grain: 5, ore: 2, fish: 1, gold: 3 },
  turn: 1, actions: 3, maxActions: 3,
  abilityCooldowns: {},
  fireballActive: false,
  fortifyTurns: 0,
  totalExplored: 1,
  totalBuilt: 0,
  totalKills: 0,
  smokeBomb: false,
  bonusAtk: 0,
  bonusDef: 0,
  goldMultTurns: 0,
};

let rngState = 1;
let mapCode = 'local';
let gameKind = 'standard';
function seedRng(s) { rngState = (s >>> 0) || 1; }
// mulberry32 — small, fast, repeatable pseudo-random generator driven by the map code
function rand() {
  rngState = (rngState + 0x6D2B79F5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function rng(min, max) { return Math.floor(rand() * (max - min + 1)) + min; }
function d20() { return rng(1, 20); }

function initNoise() {
  noise = new SimpleNoise(gameSeed);
  noise2 = new SimpleNoise(gameSeed + 777);
}

function generateTerrain(q, r) {
  const scale = 0.08;
  const e = noise.octave(q*scale, r*scale, 4, 2, 0.5);
  const m = noise2.octave(q*scale*1.3+50, r*scale*1.3+50, 3, 2, 0.5);
  const dist = Math.sqrt(q*q + r*r);
  const eAdj = e - dist * 0.006;
  if (eAdj < -0.35) return 'ocean';
  if (eAdj < -0.2) return 'coast';
  if (eAdj > 0.4) return 'mountain';
  if (eAdj > 0.25) return 'hills';
  if (m < -0.2 && eAdj < 0.1) return 'swamp';
  if (m > 0.3 && eAdj > 0) return 'desert';
  if (m > 0 || eAdj > 0.1) return 'forest';
  if (rand() < 0.04) return 'ruins';
  return 'plains';
}

function getHex(q, r) {
  const k = hexKey(q, r);
  if (!world.has(k)) {
    const terrain = generateTerrain(q, r);
    const dist = hexDist(0, 0, q, r);
    const landmarkRoll = rand();
    const isLandmark = dist >= 4 && landmarkRoll < 0.015;
    world.set(k, {
      q, r, terrain,
      explored: false, visible: false,
      building: null, hasEvent: rand() < 0.5,
      eventDone: false,
      landmark: isLandmark ? LANDMARKS[Math.floor(rand() * LANDMARKS.length)] : null,
      landmarkDone: false,
      rivalOwner: null,
      road: false,
    });
  }
  return world.get(k);
}

function revealAround(q, r, radius) {
  for (let dq = -radius; dq <= radius; dq++) {
    for (let dr = Math.max(-radius, -dq-radius); dr <= Math.min(radius, -dq+radius); dr++) {
      getHex(q+dq, r+dr).visible = true;
    }
  }
}

function isAdjacentToExplored(q, r) {
  return hexNeighbors(q, r).some(n => {
    const h = world.get(hexKey(n.q, n.r));
    return h && h.explored;
  });
}

function isShoreline(hex) {
  if (!hex) return false;
  const t = hex.terrain;
  const neighbors = hexNeighbors(hex.q, hex.r);
  if (t === 'coast') return true;
  if (t === 'ocean') {
    return neighbors.some(n => {
      const nh = world.get(hexKey(n.q, n.r));
      return nh && TERRAIN[nh.terrain].passable && nh.terrain !== 'coast';
    });
  }
  if (TERRAIN[t].passable) {
    return neighbors.some(n => {
      const nh = world.get(hexKey(n.q, n.r));
      return nh && (nh.terrain === 'ocean' || nh.terrain === 'coast');
    });
  }
  return false;
}

function countAdjWater(hex) {
  if (!hex) return 0;
  return hexNeighbors(hex.q, hex.r).filter(n => {
    const nh = world.get(hexKey(n.q, n.r));
    return nh && (nh.terrain === 'ocean' || nh.terrain === 'coast');
  }).length;
}

// ── Camera ──
const cam = { x: 0, y: 0, zoom: 1, minZoom: 0.25, maxZoom: 2.5 };

// ── Canvas ──
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const mmCanvas = document.getElementById('minimap');
const mmCtx = mmCanvas.getContext('2d');

function resize() {
  const wrap = document.getElementById('canvas-wrap');
  canvas.width = wrap.clientWidth;
  canvas.height = wrap.clientHeight;
  render();
}
window.addEventListener('resize', resize);

// ── Rendering ──
function render() {
  if (!canvas.width) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // season tint
  const season = getSeason(player.turn);
  const seasonIdx = getSeasonIndex(player.turn);
  const bgTints = ['#1a2e1a','#2e2e1a','#2e1a1a','#1a1a2e'];
  ctx.fillStyle = bgTints[seasonIdx] + '44';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width/2, canvas.height/2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  const hw = canvas.width / cam.zoom / 2 + HEX_SIZE * 4;
  const hh = canvas.height / cam.zoom / 2 + HEX_SIZE * 4;
  const visible = [];
  world.forEach(hex => {
    const p = hexToPixel(hex.q, hex.r);
    if (Math.abs(p.x - cam.x) < hw && Math.abs(p.y - cam.y) < hh) visible.push(hex);
  });

  // terrain layer
  visible.forEach(hex => {
    const p = hexToPixel(hex.q, hex.r);
    const t = TERRAIN[hex.terrain];
    if (hex.explored) {
      drawHex(ctx, p.x, p.y, HEX_SIZE - 1, t.color, '#0a0a15', 1.5);
    } else if (hex.visible) {
      drawHex(ctx, p.x, p.y, HEX_SIZE - 1, t.color + '44', '#0f346066', 0.8);
    }
  });

  // icon layer
  visible.forEach(hex => {
    if (!hex.explored && !hex.visible) return;
    const p = hexToPixel(hex.q, hex.r);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (hex.explored) {
      if (hex.building) {
        const b = BUILDINGS[hex.building];
        ctx.font = `${HEX_SIZE * 0.55}px serif`;
        ctx.fillText(b.icon, p.x, p.y - 3);
        ctx.font = `bold ${HEX_SIZE * 0.22}px sans-serif`;
        ctx.fillStyle = '#fff';
        ctx.fillText(b.name, p.x, p.y + HEX_SIZE * 0.33);
      } else {
        ctx.font = `${HEX_SIZE * 0.45}px serif`;
        ctx.fillText(TERRAIN[hex.terrain].icon, p.x, p.y);
      }
      if (hex.landmark && !hex.landmarkDone) {
        drawHex(ctx, p.x, p.y, HEX_SIZE - 2, null, hex.landmark.color + 'aa', 2.5);
        ctx.font = `${HEX_SIZE * 0.32}px serif`;
        ctx.fillText(hex.landmark.icon, p.x + HEX_SIZE * 0.28, p.y - HEX_SIZE * 0.28);
      } else if (hex.hasEvent && !hex.eventDone) {
        ctx.font = `${HEX_SIZE * 0.28}px serif`;
        ctx.fillText('❓', p.x + HEX_SIZE * 0.28, p.y - HEX_SIZE * 0.28);
      }
    } else if (hex.visible) {
      ctx.globalAlpha = 0.35;
      ctx.font = `${HEX_SIZE * 0.32}px serif`;
      ctx.fillText('🌫', p.x, p.y);
      ctx.globalAlpha = 1;
    }
  });

  // rival territory overlay
  visible.forEach(hex => {
    if (hex.rivalOwner == null) return;
    const rv = rivals[hex.rivalOwner];
    if (!rv || !rv.active) return;
    const p = hexToPixel(hex.q, hex.r);
    drawHex(ctx, p.x, p.y, HEX_SIZE - 2, rv.color + '33', rv.color + '88', 2);
    ctx.font = `${HEX_SIZE * 0.35}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rv.icon, p.x, p.y);
  });

  // enclave ring — explored hexes touching rival territory
  visible.forEach(hex => {
    if (!isEnclavedHex(hex)) return;
    const p = hexToPixel(hex.q, hex.r);
    ctx.save();
    ctx.setLineDash([5, 4]);
    drawHex(ctx, p.x, p.y, HEX_SIZE - 5, null, '#4ecca3cc', 2);
    ctx.restore();
    ctx.font = `${HEX_SIZE * 0.26}px serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🔭', p.x - HEX_SIZE * 0.3, p.y - HEX_SIZE * 0.3);
  });

  // roads
  visible.forEach(hex => {
    if (!hex.road || !hex.explored) return;
    const p = hexToPixel(hex.q, hex.r);
    hexNeighbors(hex.q, hex.r).forEach(n => {
      const nh = world.get(hexKey(n.q, n.r));
      if (nh && (nh.road || nh.building) && nh.explored) {
        const np = hexToPixel(n.q, n.r);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(np.x, np.y);
        ctx.strokeStyle = '#c4a35a88';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    });
    ctx.font = `${HEX_SIZE * 0.3}px serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('━', p.x, p.y + HEX_SIZE * 0.25);
  });

  // tarrasque
  renderTarrasque(ctx);

  // player
  const pp = hexToPixel(playerPos.q, playerPos.r);
  ctx.font = `${HEX_SIZE * 0.5}px serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🧭', pp.x, pp.y);

  // selection
  if (selectedHex) {
    const sp = hexToPixel(selectedHex.q, selectedHex.r);
    drawHex(ctx, sp.x, sp.y, HEX_SIZE + 2, null, '#e94560', 2.5);
  }

  // night overlay
  if (isNight(player.turn)) {
    ctx.fillStyle = 'rgba(10,5,30,0.25)';
    const hw2 = canvas.width / cam.zoom / 2 + HEX_SIZE * 4;
    const hh2 = canvas.height / cam.zoom / 2 + HEX_SIZE * 4;
    ctx.fillRect(cam.x - hw2, cam.y - hh2, hw2 * 2, hh2 * 2);
  }

  drawFeedback(ctx);
  ctx.restore();
  renderMinimap();
  updateUI();
  updateExtraUI();
}

let mmTransform = { sc: 1, ox: 0, oy: 0 };
function renderMinimap() {
  const w = mmCanvas.width, h = mmCanvas.height;
  mmCtx.clearRect(0, 0, w, h);
  mmCtx.fillStyle = '#0a0a15';
  mmCtx.fillRect(0, 0, w, h);
  let minX=Infinity, maxX=-Infinity, minY=Infinity, maxY=-Infinity;
  world.forEach(hex => {
    if (!hex.visible) return;
    const p = hexToPixel(hex.q, hex.r);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  });
  if (minX === Infinity) return;
  const rx = maxX-minX+100, ry = maxY-minY+100;
  const sc = Math.min(w/rx, h/ry) * 0.85;
  const ox = w/2-(minX+maxX)/2*sc, oy = h/2-(minY+maxY)/2*sc;
  mmTransform = { sc, ox, oy };
  world.forEach(hex => {
    if (!hex.visible) return;
    const p = hexToPixel(hex.q, hex.r);
    const rvOwner = hex.rivalOwner != null ? rivals[hex.rivalOwner] : null;
    const color = rvOwner && rvOwner.active ? rvOwner.color : (hex.explored ? TERRAIN[hex.terrain].color : '#333');
    mmCtx.fillStyle = color;
    mmCtx.fillRect(p.x*sc+ox-2, p.y*sc+oy-2, 4, 4);
  });
  // tarrasque on minimap
  if (tarrasque) {
    const tp = hexToPixel(tarrasque.q, tarrasque.r);
    mmCtx.fillStyle = '#ff0000';
    mmCtx.beginPath();
    mmCtx.arc(tp.x*sc+ox, tp.y*sc+oy, 5, 0, Math.PI*2);
    mmCtx.fill();
  }
  const pp = hexToPixel(playerPos.q, playerPos.r);
  mmCtx.fillStyle = '#e94560';
  mmCtx.beginPath();
  mmCtx.arc(pp.x*sc+ox, pp.y*sc+oy, 4, 0, Math.PI*2);
  mmCtx.fill();
  // draw camera viewport rectangle
  const vx1 = (cam.x - canvas.width/cam.zoom/2) * sc + ox;
  const vy1 = (cam.y - canvas.height/cam.zoom/2) * sc + oy;
  const vw = (canvas.width/cam.zoom) * sc;
  const vh = (canvas.height/cam.zoom) * sc;
  mmCtx.strokeStyle = '#e9456088';
  mmCtx.lineWidth = 1;
  mmCtx.strokeRect(vx1, vy1, vw, vh);
}

// ── UI ──
function updateUI() {
  const season = getSeason(player.turn);
  const turnsLeft = getTurnsLeftInSeason(player.turn);
  document.getElementById('turn-num').textContent = player.turn;
  document.getElementById('season-display').innerHTML =
    `<span class="season-${season.name.toLowerCase()}">${season.icon} ${season.name}</span> (${turnsLeft}t)`;
  document.getElementById('actions-left').innerHTML = `Act: <strong>${player.actions}</strong>/${player.maxActions}`;
  document.getElementById('daynight-display').textContent = getDayNightLabel(player.turn);
  document.getElementById('weather-display').textContent = currentWeather.icon + ' ' + currentWeather.name;
  const tarWarn = document.getElementById('tarrasque-warning');
  if (tarWarn) {
    if (tarrasque) {
      const dist = hexDist(playerPos.q, playerPos.r, tarrasque.q, tarrasque.r);
      tarWarn.style.display = 'block';
      tarWarn.innerHTML = `🔴 TARRASQUE (${dist} hex away) HP:${tarrasque.hp} — ${tarrasque.terraformed} hexes destroyed`;
    } else {
      tarWarn.style.display = 'none';
    }
  }
  document.getElementById('player-level').textContent = player.level;
  document.getElementById('hp-text').textContent = `${player.hp}/${player.maxHp}`;
  document.getElementById('hp-bar').style.width = `${player.hp/player.maxHp*100}%`;
  document.getElementById('xp-text').textContent = `${player.xp}/${player.xpNext}`;
  document.getElementById('xp-bar').style.width = `${player.xp/player.xpNext*100}%`;
  document.getElementById('stat-line').textContent = `ATK:${player.atk} DEF:${player.def}${player.fortifyTurns>0?' (fortified '+player.fortifyTurns+'t)':''}${player.fireballActive?' 🔥':''}${equipmentBonusAtk>0||equipmentBonusDef>0?' [equip:+'+equipmentBonusAtk+'A/+'+equipmentBonusDef+'D]':''}`;

  // world event
  const wed = document.getElementById('world-event-display');
  if (currentWorldEvent) {
    wed.innerHTML = `${currentWorldEvent.icon} <strong>${currentWorldEvent.name}</strong>: ${currentWorldEvent.desc}`;
  } else { wed.innerHTML = ''; }

  // resources
  const rg = document.getElementById('resources-grid');
  rg.innerHTML = '';
  for (const [key, res] of Object.entries(RESOURCES)) {
    rg.insertAdjacentHTML('beforeend', `<div class="resource-item"><span>${res.icon}</span><span class="amt">${player.resources[key]}</span></div>`);
  }

  // abilities
  const ab = document.getElementById('ability-buttons');
  ab.innerHTML = '';
  ABILITIES.forEach(a => {
    const unlocked = player.level >= a.unlockLevel;
    const cd = player.abilityCooldowns[a.key] || 0;
    const canUse = unlocked && cd === 0 && player.actions > 0;
    const cdText = cd > 0 ? `${cd}t CD` : (unlocked ? 'Ready' : `Lv ${a.unlockLevel}`);
    ab.insertAdjacentHTML('beforeend', `<button ${canUse?'':'disabled'} data-ability="${a.key}" title="${a.desc}">${a.icon} ${a.name}<span class="cd">${cdText}</span></button>`);
  });
  ab.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => useAbility(btn.dataset.ability));
  });

  // build buttons
  const bb = document.getElementById('build-buttons');
  bb.innerHTML = '';
  for (const [key, b] of Object.entries(BUILDINGS)) {
    if (!b.cost || Object.keys(b.cost).length === 0) continue;
    const cost = getDiscountedCost(b.cost);
    let canBuild = selectedHex && selectedHex.explored && !selectedHex.building && canAfford(cost) && player.actions > 0;
    if (b.shoreline) {
      canBuild = canBuild && isShoreline(selectedHex);
    } else {
      canBuild = canBuild && TERRAIN[selectedHex?.terrain]?.passable;
    }
    const costStr = Object.entries(cost).map(([r,a]) => `${RESOURCES[r].icon}${a}`).join(' ');
    bb.insertAdjacentHTML('beforeend', `<button ${canBuild?'':'disabled'} data-building="${key}" title="${b.desc}">${b.icon} ${b.name}<span class="cost">${costStr}</span></button>`);
  }
  bb.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => buildStructure(btn.dataset.building));
  });

  // hex info
  const hi = document.getElementById('hex-info');
  if (selectedHex) {
    const t = TERRAIN[selectedHex.terrain];
    const res = t.resource ? `${RESOURCES[t.resource].icon} ${RESOURCES[t.resource].name}` : 'None';
    const bld = selectedHex.building ? `${BUILDINGS[selectedHex.building].icon} ${BUILDINGS[selectedHex.building].name}` : 'None';
    let html = `<p><strong>${t.icon} ${t.name}</strong> (${selectedHex.q}, ${selectedHex.r})</p>
      <p>Resource: ${res} | Building: ${bld}</p>`;
    if (selectedHex.road) html += `<p>🛤️ Road built</p>`;
    if (!selectedHex.building && isShoreline(selectedHex)) {
      const adjW = countAdjWater(selectedHex);
      html += `<p>⚓ Shoreline (${adjW} adj water) — Docks available!</p>`;
    }
    const upInfo = canUpgradeHex(selectedHex);
    if (upInfo) {
      html += `<button id="upgrade-btn" ${upInfo.anyAffordable && player.actions > 0 ? '' : 'disabled'}>⬆ Specialize (${upInfo.options.length} paths)</button>`;
    }
    const showRoad = (!selectedHex.road && !selectedHex.building && selectedHex.explored && TERRAIN[selectedHex.terrain].passable);
    if (showRoad) {
      const canRoad = canBuildRoad(selectedHex);
      html += `<button id="road-btn" ${canRoad ? '' : 'disabled'}>🛤️ Build Road (🪵2 🪨1)</button>`;
    }
    // terraform button
    const tfOpt = canTerraform(selectedHex);
    if (tfOpt) {
      const costStr = Object.entries(tfOpt.cost).map(([r,a]) => `${RESOURCES[r]?.icon||''}${a}`).join(' ');
      html += `<button id="terraform-btn">${tfOpt.icon} ${tfOpt.desc} (${costStr})</button>`;
    }
    // enchant button
    const enchSlot = getEnchantableSlot();
    const showEnchant = (enchSlot && selectedHex.explored);
    if (showEnchant) {
      const canE = canAfford(ENCHANT_COST);
      html += `<button id="enchant-btn" ${canE ? '' : 'disabled'}>✨ Enchant (💰3 ⛏2)</button>`;
    }
    // set markup once, then wire listeners (appending innerHTML would drop them)
    hi.innerHTML = html;
    const upBtn = document.getElementById('upgrade-btn');
    if (upBtn) upBtn.addEventListener('click', upgradeBuilding);
    const rb = document.getElementById('road-btn');
    if (rb) rb.addEventListener('click', () => { buildRoad(selectedHex); });
    const tfb = document.getElementById('terraform-btn');
    if (tfb) tfb.addEventListener('click', doTerraform);
    const eb = document.getElementById('enchant-btn');
    if (eb) eb.addEventListener('click', doEnchant);
  }

  renderEquipment();
  renderCompanions();
  renderTalents();
  renderTraits();
  renderReputation();
  renderSpells();
  renderPopulation();
  renderQuests();
  renderTrade();
  renderTech();
  renderRivals();
  renderCrafting();
  renderLegacy();
  renderStats();
  renderAchievements();

  // prestige info
  const pi = document.getElementById('prestige-info');
  const pb = document.getElementById('prestige-btn');
  if (prestigeLevel > 0) {
    pi.textContent = `⭐ Prestige ${prestigeLevel} — ATK+${prestigeBonuses.atkMod} DEF+${prestigeBonuses.defMod} HP+${prestigeBonuses.hpMod} Gather+${Math.round(prestigeBonuses.gatherMod*100)}% XP+${Math.round(prestigeBonuses.xpMod*100)}%`;
  } else {
    pi.textContent = '';
  }
  pb.disabled = !canPrestige();
  pb.title = canPrestige() ? `Prestige at level ${PRESTIGE_THRESHOLD}+!` : `Reach level ${PRESTIGE_THRESHOLD} to prestige`;
  updateMobileSummary();
}


function canAfford(cost) { return Object.entries(cost).every(([r,a]) => player.resources[r] >= a); }
function payCost(cost) { Object.entries(cost).forEach(([r,a]) => player.resources[r] -= a); }
function giveResources(loot) { Object.entries(loot).forEach(([r,a]) => { if (r in player.resources) player.resources[r] += a; }); }

// ── Log ──
function logEvent(text, cls='info') {
  const el = document.getElementById('event-log');
  const d = document.createElement('div');
  d.className = `log-entry ${cls}`;
  d.textContent = `[T${player.turn}] ${text}`;
  el.prepend(d);
  while (el.children.length > 100) el.removeChild(el.lastChild);
}

// ── Modal ──
function showModal(title, text, buttons) {
  return new Promise(resolve => {
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').textContent = text;
    const mb = document.getElementById('modal-buttons');
    mb.innerHTML = '';
    buttons.forEach((b, i) => {
      const btn = document.createElement('button');
      btn.textContent = b;
      btn.onclick = () => { document.getElementById('modal-overlay').style.display = 'none'; resolve(i); };
      mb.appendChild(btn);
    });
    document.getElementById('modal-overlay').style.display = 'flex';
    setTimeout(() => mb.querySelector('button')?.focus(), 0);
  });
}

// ── Abilities ──
function baseUseAbility(key) {
  const a = ABILITIES.find(x => x.key === key);
  if (!a || player.level < a.unlockLevel) return;
  if ((player.abilityCooldowns[key] || 0) > 0 || player.actions <= 0) return;
  const msg = a.use(player);
  let cd = a.cooldown;
  if (heroClass === 'mage' && key === 'fireball') cd = Math.max(1, cd - 1);
  player.abilityCooldowns[key] = cd;
  player.actions--;
  logEvent(`${a.icon} ${a.name}: ${msg}`, 'event');
  render();
}

// ── Explore ──
async function baseExploreHex(q, r) {
  const hex = getHex(q, r);
  if (hex.explored) return;
  let fogCost = (currentWorldEvent && currentWorldEvent.effect === 'foggy') ? 2 : 1;
  if (currentWeather.effect === 'storm') fogCost++;
  if (player.actions < fogCost) { logEvent('Not enough actions!', 'danger'); return; }
  if (!isAdjacentToExplored(q, r)) return;
  const t = TERRAIN[hex.terrain];
  let hasHarbor = false;
  world.forEach(h => { if (h.building && BUILDINGS[h.building].enableOceanTravel) hasHarbor = true; });
  const oceanAllowed = (techBonuses.oceanTravel || hasHarbor) && hex.terrain === 'ocean';
  if (!t.passable && !oceanAllowed) { logEvent(`${t.name} is impassable!${hex.terrain==='ocean'?' (Research Navigation or build a Harbor)':''}`, 'danger'); return; }

  player.actions -= fogCost;
  hex.explored = true;
  playerPos = { q, r };
  revealAround(q, r, techBonuses.exploreRadius);
  selectedHex = hex;
  player.totalExplored++;
  gameStats.totalHexesExplored++;
  sfxExplore();
  if (equipment.boots?.special === 'joke_banana' && rand() < 0.1) {
    player.hp -= 5;
    logEvent(`🍌 You slipped on a banana peel! -5 HP. Classic.`, 'danger');
    checkDeath();
    if (player.hp <= 0) return;
  }
  logEvent(`Explored ${t.icon} ${t.name} at (${q},${r}).${fogCost>1?' (fog: double cost)':''}`, 'info');
  checkQuestProgress('explore', hex.terrain);
  checkAchievements();

  // reclaim rival hex — triggers combat
  if (hex.rivalOwner != null) {
    const rv = rivals[hex.rivalOwner];
    if (rv && rv.active) {
      const rivalCombat = {
        name: `${rv.name} Garrison`,
        text: `${rv.name} soldiers guard this territory! Fight to reclaim it.`,
        enemy: 'Garrison',
        hp: 10 + rv.strength,
        atk: 3 + Math.floor(rv.strength * 0.4),
        xp: 8 + rv.strength,
        loot: { gold: rng(1, 3) },
        isRival: true,
        rivalIdx: hex.rivalOwner,
      };
      await runCombat(rivalCombat);
      if (player.hp > 0) reclaimRivalHex(q, r);
    }
  } else if (hex.landmark && !hex.landmarkDone) {
    await triggerLandmark(hex);
  } else if (hex.terrain === 'ruins' && hex.hasEvent && !hex.eventDone && rand() < 0.35) {
    hex.eventDone = true;
    await runDungeon(hex);
  } else if (hex.hasEvent && !hex.eventDone) {
    await triggerEvent(hex);
  }
  // walked onto Tarrasque
  if (tarrasque && tarrasque.q === q && tarrasque.r === r) {
    await checkTarrasqueEncounter();
  }
  render();
}

// ── Events ──
async function triggerEvent(hex) {
  hex.eventDone = true;
  const season = getSeason(player.turn);
  const isCombatBiased = season.eventMod === 'danger';
  const isMerchantBiased = season.eventMod === 'merchant';
  const isLootBiased = season.eventMod === 'bounty';

  let roll = rand();
  let type;
  if (hex.terrain === 'ruins') {
    type = roll < 0.6 ? 'combat' : 'loot';
  } else if (isCombatBiased) {
    type = roll < 0.45 ? 'combat' : roll < 0.65 ? 'loot' : roll < 0.85 ? 'choice' : 'none';
  } else if (isMerchantBiased) {
    type = roll < 0.15 ? 'combat' : roll < 0.35 ? 'loot' : roll < 0.7 ? 'choice' : 'none';
  } else if (isLootBiased) {
    type = roll < 0.15 ? 'combat' : roll < 0.55 ? 'loot' : roll < 0.75 ? 'choice' : 'none';
  } else {
    type = roll < 0.25 ? 'combat' : roll < 0.5 ? 'loot' : roll < 0.75 ? 'choice' : 'none';
  }

  // check for biome-specific event first
  const biomeEv = getBiomeEvent(hex.terrain);
  if (biomeEv) {
    if (biomeEv.type === 'combat') { await runCombat(biomeEv); return; }
    if (biomeEv.type === 'loot') {
      await showModal(biomeEv.name, biomeEv.text, ['Collect']);
      if (biomeEv.loot.xp) gainXP(biomeEv.loot.xp);
      if (biomeEv.loot.heal) { player.hp = Math.min(player.maxHp, player.hp + biomeEv.loot.heal); logEvent(`Healed ${biomeEv.loot.heal} HP.`, 'success'); }
      const rl = {}; Object.entries(biomeEv.loot).forEach(([k,v]) => { if (k in player.resources) rl[k] = v; });
      if (Object.keys(rl).length) { giveResources(rl); logEvent(`Found: ${Object.entries(rl).map(([r,a])=>`${a} ${r}`).join(', ')}`, 'success'); }
      return;
    }
    if (biomeEv.type === 'choice') {
      const ch = await showModal(biomeEv.name, biomeEv.text, biomeEv.choices.map(c => c.label));
      const picked = biomeEv.choices[ch];
      if (picked.cost && Object.keys(picked.cost).length && !canAfford(picked.cost)) { logEvent("Can't afford that!", 'danger'); return; }
      if (picked.cost) payCost(picked.cost);
      const rew = picked.reward;
      if (rew.heal) { player.hp = Math.min(player.maxHp, player.hp + rew.heal); logEvent(`Healed ${rew.heal} HP.`, 'success'); }
      if (rew.xp) gainXP(rew.xp);
      if (rew.reveal) { revealAround(playerPos.q, playerPos.r, rew.reveal); logEvent('Map revealed!', 'success'); }
      if (rew.damage) { player.hp -= rew.damage; logEvent(`Took ${rew.damage} damage!`, 'danger'); checkDeath(); }
      if (rew['action'] === -1) { player.actions = Math.max(0, player.actions - 1); logEvent('Lost 1 action!', 'danger'); }
      const loot = {}; Object.entries(rew).forEach(([k,v]) => { if (k in player.resources) loot[k] = v; });
      if (Object.keys(loot).length) { giveResources(loot); logEvent(`Got: ${Object.entries(loot).map(([r,a])=>`${a} ${r}`).join(', ')}`, 'success'); }
      return;
    }
  }

  if (type === 'none') {
    logEvent(EMPTY_EVENTS[rng(0, EMPTY_EVENTS.length-1)], 'info');
    return;
  }
  if (type === 'loot') {
    const ev = LOOT_EVENTS[rng(0, LOOT_EVENTS.length-1)];
    await showModal(ev.name, ev.text, ['Collect']);
    if (ev.loot.xp) gainXP(ev.loot.xp);
    if (ev.loot.heal) { player.hp = Math.min(player.maxHp, player.hp + ev.loot.heal); logEvent(`Healed ${ev.loot.heal} HP.`, 'success'); }
    const lootMult = hasTraitFlag('doubleLoot') ? 2 : 1;
    const rl = {}; Object.entries(ev.loot).forEach(([k,v]) => { if (k in player.resources) rl[k] = v * lootMult; });
    if (Object.keys(rl).length) { giveResources(rl); logEvent(`Found: ${Object.entries(rl).map(([r,a])=>`${a} ${r}`).join(', ')}${lootMult>1?' (Fortune Hunter x2!)':''}`, 'success'); }
    // chance to find a spell scroll
    if (rand() < 0.15) {
      const unknownSpells = SPELL_POOL.filter(s => !hasSpell(s.id));
      if (unknownSpells.length > 0) {
        const spell = unknownSpells[rng(0, unknownSpells.length - 1)];
        learnSpell(spell.id);
      }
    }
    // chance to meet a companion
    if (rand() < 0.1 && companions.length < getMaxCompanions()) {
      const available = COMPANION_POOL.filter(c => !companions.some(x => x.id === c.id));
      if (available.length > 0) {
        const comp = available[rng(0, available.length - 1)];
        const recruit = await showModal(`${comp.icon} ${comp.name}`, `${comp.flavor}\nBonus: ${comp.desc}\n\nRecruit this companion?`, ['Recruit!', 'Decline']);
        if (recruit === 0) await offerCompanion(comp);
      }
    }
    // super-rare joke item
    if (rand() < 0.005) {
      const joke = JOKE_ITEMS[rng(0, JOKE_ITEMS.length - 1)];
      logEvent(`🃏 Something bizarre glints in the loot pile...`, 'event');
      await offerEquipment({...joke});
    }
    // super-rare champion hireling
    if (rand() < 0.008) {
      const champ = CHAMPION_POOL.filter(c => !companions.some(x => x.id === c.id));
      if (champ.length > 0) {
        const c = champ[rng(0, champ.length - 1)];
        logEvent(`⭐ A legendary hero approaches!`, 'event');
        await offerCompanion(c);
      }
    }
    return;
  }
  if (type === 'combat') {
    await runCombat(COMBAT_EVENTS[rng(0, COMBAT_EVENTS.length-1)]);
    return;
  }
  if (type === 'choice') {
    const ev = CHOICE_EVENTS[rng(0, CHOICE_EVENTS.length-1)];
    const choice = await showModal(ev.name, ev.text, ev.choices.map(c => c.label));
    const picked = ev.choices[choice];
    if (picked.cost && Object.keys(picked.cost).length && !canAfford(picked.cost)) {
      logEvent("Can't afford that!", 'danger'); return;
    }
    if (picked.cost) payCost(picked.cost);
    const rew = picked.reward;
    if (rew.heal) { player.hp = Math.min(player.maxHp, player.hp + rew.heal); logEvent(`Healed ${rew.heal} HP.`, 'success'); }
    if (rew.xp) gainXP(rew.xp);
    if (rew.reveal) { revealAround(playerPos.q, playerPos.r, rew.reveal); logEvent('Map revealed!', 'success'); }
    if (rew.random) {
      if (rand() < 0.5) { const h = rng(8,15); player.hp = Math.min(player.maxHp, player.hp+h); logEvent(`The water revitalizes! +${h} HP`, 'success'); }
      else { const d = rng(3,8); player.hp -= d; logEvent(`The water burns! -${d} HP`, 'danger'); checkDeath(); }
    }
    if (rew.damage) { player.hp -= rew.damage; logEvent(`Took ${rew.damage} damage!`, 'danger'); checkDeath(); }
    if (rew.damageMin) { const d = rng(rew.damageMin, rew.damageMax); player.hp -= d; logEvent(`Took ${d} damage!`, 'danger'); checkDeath(); }
    if (rew.atkBonus) { player.bonusAtk += rew.atkBonus; recalcEquipmentBonuses(); logEvent(`+${rew.atkBonus} ATK permanently!`, 'event'); }
    if (rew.defBonus) { player.bonusDef += rew.defBonus; recalcEquipmentBonuses(); logEvent(`+${rew.defBonus} DEF permanently!`, 'event'); }
    if (rew.hpBonus) { player.maxHp += rew.hpBonus; player.hp += rew.hpBonus; logEvent(`+${rew.hpBonus} max HP!`, 'event'); }
    if (rew.hpPenalty) { player.maxHp -= rew.hpPenalty; player.hp = Math.min(player.hp, player.maxHp); logEvent(`-${rew.hpPenalty} max HP!`, 'danger'); }
    if (rew.atkPenalty) { player.bonusAtk -= rew.atkPenalty; recalcEquipmentBonuses(); logEvent(`-${rew.atkPenalty} ATK!`, 'danger'); }
    if (rew.fullHeal) { player.hp = player.maxHp; logEvent('Fully healed!', 'success'); }
    if (rew.actions) { player.actions += rew.actions; logEvent(`+${rew.actions} actions!`, 'success'); }
    if (rew.tempAtk) { craftBuffs.atkTurns = rew.duration || 3; craftBuffs.atkVal = rew.tempAtk; recalcEquipmentBonuses(); logEvent(`+${rew.tempAtk} ATK for ${rew.duration||3} turns!`, 'event'); }
    if (rew.tempDef) { craftBuffs.defTurns = rew.duration || 3; craftBuffs.defVal = rew.tempDef; recalcEquipmentBonuses(); logEvent(`+${rew.tempDef} DEF for ${rew.duration||3} turns!`, 'event'); }
    if (rew.learnSpells) { for (let i = 0; i < rew.learnSpells; i++) { const u = SPELL_POOL.filter(s => !hasSpell(s.id)); if (u.length) learnSpell(u[rng(0,u.length-1)].id); } }
    if (rew.destroyRival) { const activeR = rivals.filter(rv => rv.active); if (activeR.length) { const rv = activeR[rng(0,activeR.length-1)]; for (let i = 0; i < rew.destroyRival && rv.hexes.length; i++) { const k = rv.hexes.pop(); const h = world.get(k); if (h) h.rivalOwner = null; } logEvent(`Destroyed ${rew.destroyRival} ${rv.name} hexes!`, 'success'); } }
    if (rew.randomCurse && rand() < 0.5) { craftBuffs.defTurns = 3; craftBuffs.defVal = -5; recalcEquipmentBonuses(); logEvent('Cursed! -5 DEF for 3 turns!', 'danger'); }
    if (rew.goldMult) { player.goldMultTurns = rew.goldMult; logEvent(`Gold income doubled for ${rew.goldMult} turns!`, 'event'); }
    if (rew.combat) { await runCombat({ name:'Goblin King', text:'The Goblin King attacks!', enemy:'Goblin King', hp:25, atk:7, xp:20, loot:{gold:8} }); }
    const loot = {}; Object.entries(rew).forEach(([k,v]) => { if (k in player.resources) loot[k] = v; });
    if (Object.keys(loot).length) { giveResources(loot); logEvent(`Got: ${Object.entries(loot).map(([r,a])=>`${a} ${r}`).join(', ')}`, 'success'); }
  }
}

// ── Combat (D20 system) ──
const ANIMAL_ENEMIES = ['Wolves','Spider','Dire Bear','Sea Serpent','Sand Wyrm','Bog Horror','Basilisk'];
async function runCombat(ev) {
  if (heroClass === 'druid' && ANIMAL_ENEMIES.includes(ev.enemy)) {
    await showModal(`🌿 Nature Bond`, `The ${ev.enemy} senses your druidic aura and calms. You befriend the creature!`, ['Amazing!']);
    const xpGain = Math.floor(ev.xp * 0.7);
    gainXP(xpGain);
    logEvent(`🌿 Befriended ${ev.enemy}! +${xpGain} XP (no combat)`, 'success');
    return;
  }
  if (player.smokeBomb && !ev.isTarrasque) {
    player.smokeBomb = false;
    logEvent(`💨 Smoke bomb! Escaped combat with ${ev.enemy}!`, 'success');
    return;
  } else if (player.smokeBomb && ev.isTarrasque) {
    player.smokeBomb = false;
    logEvent('💨 The smoke bomb is useless against the Tarrasque!', 'danger');
  }
  if (equipment.boots?.special === 'stealth' && rand() < 0.2 && !ev.isTarrasque) {
    logEvent(`👤 Shadow Steps: avoided ${ev.enemy} entirely!`, 'success');
    return;
  }
  const lvScale = player.level - 1;
  let eHp = ev.hp + Math.floor(lvScale * 2);
  let eAtk = ev.atk + Math.floor(lvScale * 0.4);
  if (currentWorldEvent && currentWorldEvent.effect === 'bloodMoon') eAtk += 2;
  eAtk += getNightCombatBonus();
  if (currentWeather.effect === 'storm') eAtk += 2;
  if (spellBuffs.hexDebuffTurns > 0) eAtk = Math.max(1, eAtk - spellBuffs.hexDebuffVal);
  const talentEnemyReduce = getTalentBonus('enemyAtkReduce');
  if (talentEnemyReduce > 0) eAtk = Math.max(1, eAtk - talentEnemyReduce);

  let pAtk = player.atk;
  companions.forEach(c => {
    if (c.isChampion && c.defValue) player.def += c.defValue;
  });
  if (ev.isRival && techBonuses.siegeBonus > 0) pAtk += techBonuses.siegeBonus;
  if (ev.isRival && ev.rivalIdx != null) {
    const encInfo = getEnclaveInfo(ev.rivalIdx);
    if (encInfo && encInfo.atk > 0) {
      pAtk += encInfo.atk;
      logEvent(`🔭 Enclave: your scouts surround ${Math.round(encInfo.ratio*100)}% of their border. +${encInfo.atk} ATK!`, 'success');
    }
  }
  if (ev.isRival && ev.rivalIdx != null) {
    const aid = getAllyWarAid(ev.rivalIdx);
    if (aid > 0) { pAtk += aid; logEvent(`🤝 Allied warbands fight beside you! +${aid} ATK.`, 'success'); }
  }
  if (player.fireballActive) { pAtk += techBonuses.improvedFireball ? 12 : 8; }
  if (spellBuffs.summonAtk > 0) { pAtk += heroClass === 'archmage' ? spellBuffs.summonAtk * 2 : spellBuffs.summonAtk; }

  // spell pre-combat damage (archmage doubles it)
  let preDmg = spellBuffs.lightningDmg + getTalentBonus('spellDmgBonus');
  if (heroClass === 'archmage' && preDmg > 0) preDmg *= 2;
  if (equipment.weapon?.special === 'spellpower' && preDmg > 0) preDmg = Math.floor(preDmg * (1 + equipment.weapon.spellBonus));
  if (preDmg > 0) {
    eHp -= preDmg;
    logEvent(`⚡ Spell damage: ${preDmg} to ${ev.enemy}!`, 'event');
  }
  // Holy Hand Grenade
  if (equipment.artifact?.special === 'joke_grenade') {
    const uses = jokeItemUses.grenade || 0;
    if (uses < 3) {
      jokeItemUses.grenade = uses + 1;
      eHp -= 100;
      logEvent(`💣 Holy Hand Grenade! "1... 2... 5!" "3, sir!" 100 damage! (${3 - uses - 1} uses left)`, 'event');
      if (uses + 1 >= 3) {
        player.hp -= 20;
        logEvent(`💥 The Holy Hand Grenade has run out of holiness and exploded in your face! -20 HP`, 'danger');
        equipment.artifact = null;
        recalcEquipmentBonuses();
      }
    }
  }
  // first strike weapon
  if (equipment.weapon?.special === 'firstStrike') {
    const fsDmg = equipment.weapon.bonusDmg;
    eHp -= fsDmg;
    logEvent(`🏹 First Strike: ${fsDmg} damage to ${ev.enemy}!`, 'event');
  }
  const talentFirstStrike = getTalentBonus('firstStrike');
  if (talentFirstStrike > 0) { eHp -= talentFirstStrike; logEvent(`🗡️ Talent strike: ${talentFirstStrike} damage!`, 'event'); }
  // poison weapon pre-application
  const hasPoison = equipment.weapon?.special === 'poison';
  const poisonDmg = hasPoison ? equipment.weapon.poisonDmg : 0;
  // chaos ring random bonus
  let chaosBonus = { atk:0, def:0, hp:0, dmg:0 };
  if (equipment.ring?.special === 'chaos') {
    const roll = rng(0, 3);
    if (roll === 0) { chaosBonus.atk = 3; pAtk += 3; logEvent('💍 Chaos Ring: +3 ATK!', 'event'); }
    else if (roll === 1) { chaosBonus.def = 3; logEvent('💍 Chaos Ring: +3 DEF this fight!', 'event'); }
    else if (roll === 2) { chaosBonus.hp = 10; player.hp = Math.min(player.maxHp, player.hp + 10); logEvent('💍 Chaos Ring: +10 HP!', 'event'); }
    else { chaosBonus.dmg = 5; pAtk += 5; logEvent('💍 Chaos Ring: +5 dmg!', 'event'); }
  }
  let shadowFirstHit = heroClass === 'shadowlord' || equipment.armor?.special === 'voidshield';

  // joke item: Rubber Chicken instant win
  if (equipment.weapon?.special === 'joke_chicken' && rand() < 0.15 && !ev.isTarrasque) {
    await showModal('🐔 BAWK BAWK!', `You pull out the Rubber Chicken of Doom and wave it menacingly.\n\nThe ${ev.enemy} stares in utter bewilderment, drops its weapons, and flees in confused terror.`, ['LOL']);
    gainXP(ev.xp);
    logEvent(`🐔 ${ev.enemy} defeated by chicken-based psychological warfare!`, 'event');
    return;
  }
  // joke item: Meme Lord crit bonus
  if (equipment.weapon?.special === 'joke_meme') pAtk += 2;
  // joke item: Monday Morning ATK penalty
  if (equipment.armor?.special === 'joke_monday') pAtk = Math.max(1, pAtk - 3);
  // joke item: Sword of a Thousand Truths HP check
  if (equipment.weapon?.special === 'joke_truths' && !equipment.weapon._appliedPenalty) {
    equipment.weapon._appliedPenalty = true;
  }

  const intro = `${ev.text}\n\n${ev.enemy}: ${Math.max(1,eHp)} HP, ${eAtk} ATK\nYou: ${player.hp}/${player.maxHp} HP, ${pAtk} ATK, ${player.def} DEF${player.fireballActive ? ' (🔥 Fireball!)' : ''}${spellBuffs.summonAtk>0?' (🌪️ Elemental!)':''}`;
  const choice = await showModal(`⚔ ${ev.name}`, intro, ['Fight!', 'Flee (take damage)']);

  player.fireballActive = false;
  spellBuffs.summonAtk = 0;
  spellBuffs.lightningDmg = 0;
  let savedDrainHeal = spellBuffs.drainHeal;
  if (heroClass === 'archmage') savedDrainHeal *= 2;
  spellBuffs.drainHeal = 0;

  if (choice === 1) {
    const dmg = rng(2, Math.max(3, eAtk));
    player.hp -= dmg;
    logEvent(`Fled ${ev.enemy}! Took ${dmg} damage.`, 'danger');
    checkDeath();
    return;
  }

  let combatLog = [];
  let round = 0;
  const combatDef = player.def + chaosBonus.def + (equipment.ring?.special === 'ward' ? 2 : 0);
  while (eHp > 0 && player.hp > 0 && round < 20) {
    round++;
    // berserker bonus
    recalcEquipmentBonuses();
    let roundAtk = pAtk;
    // player attacks
    const pRoll = d20();
    let critRange = 20;
    if (equipment.weapon?.special === 'joke_meme') critRange = Math.min(critRange, 11);
    if (heroClass === 'rogue') critRange = 16;
    else if (heroClass === 'champion') critRange = 18;
    else if (heroClass === 'shadowlord') critRange = 15;
    const talentCrit = getTalentBonus('critRange');
    if (talentCrit > 0) critRange = Math.min(critRange, talentCrit);
    const ilCrit = getRepRewards('iron_legion');
    if (ilCrit.critBonus) critRange = Math.max(2, critRange - ilCrit.critBonus);
    const pCrit = pRoll >= critRange;
    const pMiss = pRoll === 1 && heroClass !== 'paladin';
    let pDmg = 0;
    if (pMiss) {
      const fumbleMult = getTraitPenalty('fumbleMult');
      if (fumbleMult > 0) { const fd = rng(2,4) * fumbleMult; player.hp -= fd; combatLog.push(`R${round}: FUMBLE! Hit yourself for ${fd}! (rolled 1)`); }
      else combatLog.push(`R${round}: You fumble! (rolled 1)`);
    } else {
      pDmg = Math.max(1, roundAtk + rng(-1, 2));
      const critMultTalent = getTalentBonus('critMult');
      const traitCritMult = getTraitBonus('critMult');
      const finalCritMult = traitCritMult > 0 ? traitCritMult : (critMultTalent > 0 ? critMultTalent : 2);
      if (pCrit) {
        pDmg *= finalCritMult;
        const memeMessages = ['GET REKT','SKILL ISSUE','EZ CLAP','WOMBO COMBO','FATALITY','360 NO SCOPE','GG NO RE','YEET','BONK','L + RATIO'];
        const memeTag = equipment.weapon?.special === 'joke_meme' ? ` [${memeMessages[rng(0,memeMessages.length-1)]}]` : '';
        combatLog.push(`R${round}: CRIT! You deal ${pDmg} dmg (rolled ${pRoll})${memeTag}`);
      }
      else combatLog.push(`R${round}: You deal ${pDmg} dmg (rolled ${pRoll})`);
      eHp -= pDmg; gameStats.totalDamageDealt += pDmg;
      // siphon/lifesteal from ring
      if (equipment.ring?.special === 'siphon') {
        const sHeal = Math.floor(pDmg * equipment.ring.lifesteal);
        if (sHeal > 0) player.hp = Math.min(player.maxHp, player.hp + sHeal);
      }
    }
    // poison tick
    const totalPoison = poisonDmg + getTalentBonus('poisonDmg');
    if (totalPoison > 0 && eHp > 0) { eHp -= totalPoison; combatLog.push(`  🐍 Poison: ${totalPoison} dmg`); gameStats.totalDamageDealt += totalPoison; }
    // execute check
    if (equipment.weapon?.special === 'execute' && eHp > 0 && eHp < (ev.hp + Math.floor(lvScale * 2)) * equipment.weapon.executeThreshold) {
      combatLog.push(`  🔱 Demonbane executes ${ev.enemy}!`);
      gameStats.totalDamageDealt += eHp; eHp = 0;
    }
    if (eHp <= 0) { combatLog.push(`${ev.enemy} defeated!`); break; }

    // enemy attacks
    const eRoll = d20();
    const eCrit = eRoll === 20;
    const eMiss = eRoll === 1;
    // stun check
    if (equipment.weapon?.special === 'stun' && rand() < equipment.weapon.stunChance) {
      combatLog.push(`  🔨 Stunned! ${ev.enemy} skips attack!`);
    } else if (spellBuffs.invincibleTurns > 0) {
      combatLog.push(`  🛡️ Divine Shield blocks all damage!`);
    } else if (eMiss) {
      combatLog.push(`  ${ev.enemy} misses! (rolled 1)`);
    } else if (shadowFirstHit) {
      shadowFirstHit = false;
      combatLog.push(`  🌑 Blocked first hit!`);
    } else if (techBonuses.guerrillaDodge > 0 && ev.isRival && rand() < techBonuses.guerrillaDodge) {
      combatLog.push(`  🥷 Guerrilla dodge!`);
    } else if (equipment.armor?.special === 'dodge' && rand() < equipment.armor.dodgeChance) {
      combatLog.push(`  👻 Dodged ${ev.enemy}'s attack!`);
    } else {
      let eDmg = Math.max(0, eAtk + rng(-1, 1) - combatDef);
      if (eCrit) { eDmg = Math.max(1, (eAtk + rng(0,2)) * 2 - combatDef); combatLog.push(`  ${ev.enemy} CRITS for ${eDmg}! (rolled 20)`); }
      else combatLog.push(`  ${ev.enemy} deals ${eDmg} dmg (rolled ${eRoll})`);
      player.hp -= eDmg; gameStats.totalDamageTaken += eDmg;
      // thorns
      const thornDmg = (equipment.armor?.special === 'thorns' ? equipment.armor.thornDmg : 0) + (equipment.ring?.special === 'thorns' ? equipment.ring.thornDmg : 0) + getTalentBonus('thornsDmg');
      if (thornDmg > 0 && eDmg > 0) { eHp -= thornDmg; combatLog.push(`  🌵 Thorns: ${thornDmg} dmg`); gameStats.totalDamageDealt += thornDmg; }
    }
    if (player.hp <= 0) { combatLog.push('You have fallen!'); break; }
    const talentCombatRegen = getTalentBonus('combatRegen');
    if (talentCombatRegen > 0) player.hp = Math.min(player.maxHp, player.hp + talentCombatRegen);
  }

  const logStr = combatLog.join('\n');
  if (player.hp <= 0) {
    await showModal(`💀 Defeated by ${ev.enemy}`, logStr, ['Continue...']);
    logEvent(`Slain by ${ev.enemy} in ${round} rounds!`, 'danger');
    checkDeath();
    return;
  }

  await showModal(`🏆 Victory over ${ev.enemy}!`, logStr, ['Collect Spoils']);
  sfxCombatWin();
  player.totalKills++;
  gameStats.currentWinStreak++;
  gameStats.longestWinStreak = Math.max(gameStats.longestWinStreak, gameStats.currentWinStreak);
  logEvent(`Defeated ${ev.enemy} in ${round} rounds!`, 'success');
  checkQuestProgress('kill', null);
  checkAchievements();
  let xpGain = equipment.artifact?.special === 'xpBoost' ? Math.floor(ev.xp * equipment.artifact.xpMod) : ev.xp;
  xpGain = Math.floor(xpGain * getNightXPMod());
  if (heroClass === 'mage') xpGain = Math.floor(xpGain * 1.25);
  if (heroClass === 'warrior') {
    const steal = Math.floor(player.maxHp * 0.1);
    player.hp = Math.min(player.maxHp, player.hp + steal);
    logEvent(`⚔️ Lifesteal: +${steal} HP`, 'success');
  }
  if (heroClass === 'rogue') { player.resources.gold += 2; logEvent(`🗡️ Rogue bonus: +2 gold`, 'success'); }
  if (heroClass === 'necro') { skeletonAllies = Math.min(5, skeletonAllies + 1); recalcEquipmentBonuses(); logEvent(`💀 Raised skeleton! (${skeletonAllies} allies, +${skeletonAllies*2} ATK)`, 'success'); }
  if (heroClass === 'paladin') { const h = 3; player.hp = Math.min(player.maxHp, player.hp + h); }
  if (heroClass === 'champion') {
    const steal = Math.floor(player.maxHp * 0.2);
    player.hp = Math.min(player.maxHp, player.hp + steal);
    logEvent(`🏆 Champion lifesteal: +${steal} HP`, 'success');
  }
  if (heroClass === 'shadowlord') {
    player.resources.gold += 5;
    logEvent(`🌑 Shadowlord: +5 gold`, 'success');
  }
  const traitLifesteal = getTraitBonus('lifesteal');
  if (traitLifesteal > 0) {
    const tls = Math.floor(player.maxHp * traitLifesteal);
    player.hp = Math.min(player.maxHp, player.hp + tls);
    logEvent(`🧛 Vampiric: +${tls} HP`, 'success');
  }
  if (getEquipSpecial('bloodstone')) {
    const ls = Math.floor(player.maxHp * getEquipItem('bloodstone').lifesteal);
    player.hp = Math.min(player.maxHp, player.hp + ls);
  }
  if (savedDrainHeal > 0) {
    player.hp = Math.min(player.maxHp, player.hp + savedDrainHeal);
    logEvent(`🩸 Life Drain: +${savedDrainHeal} HP!`, 'success');
  }
  const talentLifesteal = getTalentBonus('lifesteal');
  if (talentLifesteal > 0) {
    const tls = Math.floor(player.maxHp * talentLifesteal);
    player.hp = Math.min(player.maxHp, player.hp + tls);
    logEvent(`🩸 Talent lifesteal: +${tls} HP`, 'success');
  }
  const talentCombatGold = getTalentBonus('combatGold');
  if (talentCombatGold > 0) { player.resources.gold += talentCombatGold; gameStats.totalGoldEarned += talentCombatGold; logEvent(`💰 Talent bonus: +${talentCombatGold} gold`, 'success'); }
  const talentCombatAction = getTalentBonus('combatAction');
  if (talentCombatAction > 0) { player.actions += talentCombatAction; }
  const compXp = getCompanionBonus('xp');
  if (compXp > 0) xpGain = Math.floor(xpGain * (1 + compXp));
  if (prestigeBonuses.xpMod > 0) xpGain = Math.floor(xpGain * (1 + prestigeBonuses.xpMod));
  gainXP(xpGain);
  if (ev.loot && Object.keys(ev.loot).length) {
    giveResources(ev.loot);
    logEvent(`Loot: ${Object.entries(ev.loot).map(([r,a])=>`${a} ${r}`).join(', ')}`, 'success');
  }
  // chance to drop equipment — scales with enemy difficulty
  const dropChance = Math.min(0.5, 0.15 + (ev.xp || 5) * 0.01);
  if (rand() < dropChance) {
    const minRarity = Math.max(1, Math.min(4, Math.floor(player.level / 2)));
    const drop = rollEquipmentDrop(minRarity);
    if (drop) await offerEquipment(drop);
  }
  // rare spell scroll from tough enemies
  if ((ev.xp || 0) >= 10 && rand() < 0.12) {
    const unknownSpells = SPELL_POOL.filter(s => !hasSpell(s.id));
    if (unknownSpells.length > 0) learnSpell(unknownSpells[rng(0, unknownSpells.length - 1)].id);
  }
}

function gainXP(amount) {
  const xpBonus = getLegacyBonus('xp');
  if (xpBonus > 0) amount = Math.ceil(amount * (1 + xpBonus * 0.1));
  if (heroClass === 'archmage') amount = Math.ceil(amount * 1.5);
  if (heroClass === 'ascendant') amount = Math.ceil(amount * 1.3);
  const talentXpMod = getTalentBonus('xpMod');
  if (talentXpMod > 0) amount = Math.ceil(amount * (1 + talentXpMod));
  const traitXpBonus = getTraitBonus('xp');
  if (traitXpBonus > 0) amount = Math.ceil(amount * (1 + traitXpBonus));
  const aoRewards = getRepRewards('arcane_order');
  if (aoRewards.xpBonus) amount = Math.ceil(amount * (1 + aoRewards.xpBonus));
  const traitXpPenalty = getTraitPenalty('xp');
  if (traitXpPenalty > 0) amount = Math.max(1, Math.ceil(amount * (1 - traitXpPenalty)));
  const champXp = companions.filter(c => c.id === 'archmage_zephyra').reduce((s,c) => s + c.value, 0);
  if (champXp > 0) amount = Math.ceil(amount * (1 + champXp));
  player.xp += amount;
  logEvent(`+${amount} XP`, 'success');
  while (player.xp >= player.xpNext) {
    player.xp -= player.xpNext;
    player.level++;
    player.xpNext = Math.floor(player.xpNext * 1.5);
    player.maxHp += 5 + getLegacyBonus('hp');
    player.hp = Math.min(player.hp + 10, player.maxHp);
    player.maxActions = Math.min(6, 3 + Math.floor(player.level / 3)) + getLegacyBonus('actions');
    recalcEquipmentBonuses();
    sfxLevelUp();
    const newAbility = ABILITIES.find(a => a.unlockLevel === player.level);
    const abilMsg = newAbility ? ` NEW: ${newAbility.icon} ${newAbility.name}!` : '';
    logEvent(`⬆ LEVEL ${player.level}! ATK:${player.atk} DEF:${player.def} HP:${player.maxHp}${abilMsg}`, 'event');
    showBanner(`⬆ Level ${player.level}`, abilMsg ? abilMsg.trim() : `ATK ${player.atk} · DEF ${player.def} · HP ${player.maxHp}`, '#4ecca3');
    spawnFloater(playerPos.q, playerPos.r, 'LEVEL UP!', '#ffd700');
  }
}

function baseCheckDeath() {
  if (player.hp <= 0) {
    const phoenix = getEquipItem('phoenix');
    if (phoenix && phoenix.reviveOnce) {
      player.hp = player.maxHp;
      phoenix.reviveOnce = false;
      logEvent('🪶 Phoenix Feather blazes — you rise from death at full HP! (consumed)', 'event');
      return;
    }
    if (spellBuffs.resurrectionReady) {
      player.hp = player.maxHp;
      spellBuffs.resurrectionReady = false;
      logEvent('💫 Resurrection spell activates! Revived at full HP!', 'event');
      return;
    }
    if (techBonuses.surgeryRevive) {
      player.hp = Math.floor(player.maxHp * 0.75);
      techBonuses.surgeryRevive = false;
      logEvent('🩺 Surgery training saves you! Revived at 75% HP (one-time).', 'event');
      return;
    }
    if (hasTrait('phoenix_soul') && !usedPhoenixSoul) {
      player.hp = player.maxHp;
      usedPhoenixSoul = true;
      logEvent('🔥 Phoenix Soul blazes! Revived at full HP! (one-time)', 'event');
      return;
    }
    const auriel = companions.find(c => c.id === 'celestial_guardian' && c.revive);
    if (auriel) {
      player.hp = player.maxHp;
      auriel.revive = false;
      logEvent('👼 Celestial Guardian Auriel sacrifices her wings to resurrect you! (one-time)', 'event');
      return;
    }
    gameStats.currentWinStreak = 0;
    player.hp = Math.floor(player.maxHp * 0.5);
    player.resources.gold = Math.max(0, player.resources.gold - 3);
    if (heroClass === 'necro') skeletonAllies = Math.max(0, skeletonAllies - 2);
    playerPos = { q: 0, r: 0 };
    logEvent('💀 Fell in battle! Revived at origin, half HP, lost 3 gold.', 'danger');
  }
}

// ── Build ──
function getDiscountedCost(cost) {
  if (techBonuses.buildDiscount <= 0) return cost;
  const dc = {};
  Object.entries(cost).forEach(([r,a]) => { dc[r] = Math.max(1, a - techBonuses.buildDiscount); });
  return dc;
}

function baseBuildStructure(key) {
  if (!selectedHex || selectedHex.building || player.actions <= 0) return;
  const b = BUILDINGS[key];
  if (b.shoreline && !isShoreline(selectedHex)) return;
  if (!b.shoreline && !TERRAIN[selectedHex.terrain].passable) return;
  const cost = getDiscountedCost(b.cost);
  if (!canAfford(cost)) return;
  payCost(cost);
  selectedHex.building = key;
  player.actions--;
  player.totalBuilt++;
  if (b.maxHpBonus) { player.maxHp += b.maxHpBonus; player.hp += b.maxHpBonus; }
  sfxBuild();
  logEvent(`Built ${b.icon} ${b.name} at (${selectedHex.q},${selectedHex.r}).`, 'success');
  pulseHex(selectedHex.q, selectedHex.r, '#d4af37');
  spawnFloater(selectedHex.q, selectedHex.r, `${b.icon} built`, '#d4af37');
  checkQuestProgress('build', key);
  checkAchievements();
  render();
}

// ── End Turn ──
async function baseEndTurn() {
  const oldSeason = getSeason(player.turn);
  player.turn++;
  player.actions = player.maxActions;
  // equipment bonus actions
  EQUIPMENT_SLOTS.forEach(s => {
    const item = equipment[s];
    if (item && (item.special === 'haste' || item.special === 'temporal')) player.actions += (item.bonusActions || 0);
  });
  const newSeason = getSeason(player.turn);

  // season change announcement
  if (oldSeason !== newSeason) {
    logEvent(`${newSeason.icon} ${newSeason.name} has arrived! ${newSeason.desc}`, 'season');
  }

  // tick cooldowns
  for (const key of Object.keys(player.abilityCooldowns)) {
    if (player.abilityCooldowns[key] > 0) player.abilityCooldowns[key]--;
  }
  tickSpellCooldowns();
  tickSpellBuffs();

  // companion bonuses
  const compHeal = getCompanionBonus('heal');
  if (compHeal > 0) player.hp = Math.min(player.maxHp, player.hp + compHeal);
  const compGold = getCompanionBonus('gold');
  if (compGold > 0) { player.resources.gold += compGold; gameStats.totalGoldEarned += compGold; logEvent(`💼 Merchant companion: +${compGold} gold`, 'success'); }
  const compActions = getCompanionBonus('actions');
  if (compActions > 0) player.actions += compActions;

  // champion companion bonuses
  companions.forEach(c => {
    if (!c.isChampion) return;
    if (c.id === 'dwarven_king') { player.resources.gold += c.goldValue; gameStats.totalGoldEarned += c.goldValue; logEvent(`👑 Thordin: +${c.goldValue} gold`, 'success'); }
    if (c.id === 'shadow_assassin') { player.actions += c.actionsValue; }
    if (c.id === 'merchant_prince') { logEvent(`💰 Goldweaver: +${c.value} gold`, 'success'); }
  });

  // joke item per-turn effects
  if (equipment.ring?.special === 'joke_procrastinate') {
    if (rand() < 0.5) { player.actions += 2; logEvent(`💤 Procrastination Ring: Sudden burst of motivation! +2 actions`, 'event'); }
    else { player.actions = Math.max(1, player.actions - 1); logEvent(`💤 Procrastination Ring: "Eh, I'll do it later..." -1 action`, 'danger'); }
  }
  if (equipment.artifact?.special === 'joke_necro') {
    const roll = rand();
    if (roll < 0.3) { const h = rng(5,15); player.hp = Math.min(player.maxHp, player.hp + h); logEvent(`📕 Necronomicon: Accidentally summoned a healing imp! +${h} HP`, 'success'); }
    else if (roll < 0.5) { const g = rng(2,8); player.resources.gold += g; logEvent(`📕 Necronomicon: A ghost dropped its wallet! +${g} gold`, 'event'); }
    else if (roll < 0.7) { const d = rng(3,8); player.hp -= d; logEvent(`📕 Necronomicon: Read the wrong page! Took ${d} damage from eldritch tentacles.`, 'danger'); checkDeath(); }
    else if (roll < 0.85) { player.actions += 1; logEvent(`📕 Necronomicon: Summoned a helpful skeleton to carry your stuff! +1 action`, 'event'); }
    else { logEvent(`📕 Necronomicon: Summoned a rubber duck. It quacks judgmentally.`, 'info'); }
  }
  if (equipment.armor?.special === 'joke_pants') {
    logEvent(`👖 Pants of Holding: Your infinite pockets gathered bonus resources.`, 'info');
  }

  // tick fortify
  if (player.fortifyTurns > 0) {
    player.fortifyTurns--;
    if (player.fortifyTurns === 0) {
      recalcEquipmentBonuses();
      logEvent('Fortify faded. DEF returned to normal.', 'info');
    }
  }

  // world event & weather: use the forecast announced last turn, then roll the next one
  currentWorldEvent = nextWorldEvent || WORLD_EVENTS[rng(0, WORLD_EVENTS.length - 1)];
  currentWeather = nextWeather || WEATHER_TYPES[rng(0, WEATHER_TYPES.length - 1)];
  logEvent(`${currentWorldEvent.icon} World Event: ${currentWorldEvent.name}`, 'event');
  if (currentWeather.effect) logEvent(`${currentWeather.icon} Weather: ${currentWeather.name} — ${currentWeather.desc}`, 'info');
  rollForecast();
  logEvent(`🔮 Forecast for next turn: ${nextWorldEvent.icon} ${nextWorldEvent.name} · ${nextWeather.icon} ${nextWeather.name}`, 'info');

  await maybeRareWorldEvent();

  // ranger autoscout passive
  if (heroClass === 'ranger' && player.turn % 5 === 0 && currentWeather.effect !== 'wfog') {
    revealAround(playerPos.q, playerPos.r, 2);
    logEvent('🏹 Ranger instinct reveals nearby terrain!', 'success');
  }

  // apply immediate world event effects
  const eff = currentWorldEvent.effect;
  if (eff === 'goldRush') { player.resources.gold += 2; logEvent('+2 gold from Gold Rush!', 'success'); }
  if (eff === 'loseGrain') { player.resources.grain = Math.max(0, player.resources.grain - 1); logEvent('-1 grain from Plague of Rats.', 'danger'); }
  if (eff === 'heal') { const h = 8; player.hp = Math.min(player.maxHp, player.hp + h); logEvent(`Healers restore ${h} HP.`, 'success'); }
  if (eff === 'caravan') { Object.keys(player.resources).forEach(r => player.resources[r]++); logEvent('+1 of every resource from Merchant Caravan!', 'success'); }
  if (eff === 'bonusXP') { gainXP(5); }
  if (eff === 'loseGold') { if (player.resources.gold > 0) { player.resources.gold--; logEvent('-1 gold from Bandit Tax.', 'danger'); } }

  // gather from buildings
  const season = getSeason(player.turn);
  const gatherMod = season.gatherMod;
  let total = {};
  world.forEach(hex => {
    if (!hex.building) return;
    const b = BUILDINGS[hex.building];
    const t = TERRAIN[hex.terrain];
    if (b.gather && t.resource) {
      let amt = Math.max(1, Math.round(b.gather * gatherMod));
      amt += techBonuses.gatherBonus;
      if (t.resource === 'stone') amt += techBonuses.gatherBonusStone;
      if (eff === 'bonusGrain' && t.resource === 'grain') amt++;
      if (eff === 'bonusStone' && t.resource === 'stone') amt += 2;
      if (eff === 'bonusWood' && t.resource === 'wood') amt++;
      if (currentWeather.effect === 'rain' && t.resource === 'grain') amt++;
      if (currentWeather.effect === 'snow') amt = Math.max(1, amt - 1);
      if (techBonuses.irrigationBonus > 0 && t.resource === 'grain') amt += techBonuses.irrigationBonus;
      if (techBonuses.geologyBonus > 0 && (t.resource === 'ore' || t.resource === 'stone')) amt += techBonuses.geologyBonus;
      if (heroClass === 'druid') amt++;
      if (heroClass === 'ascendant') amt += 2;
      amt += getCompanionBonus('gather');
      if (prestigeBonuses.gatherMod > 0) amt = Math.ceil(amt * (1 + prestigeBonuses.gatherMod));
      amt += getLegacyBonus('gather');
      amt += getTalentBonus('gather');
      amt += getTraitBonus('gather') - getTraitPenalty('gather');
      if (equipment.armor?.special === 'joke_pants') amt = Math.ceil(amt * 1.5);
      const champGather = companions.filter(c => c.id === 'dwarven_king').reduce((s,c) => s + c.value, 0);
      amt += champGather;
      amt = Math.max(1, amt);
      total[t.resource] = (total[t.resource] || 0) + amt;
      player.resources[t.resource] += amt;
    }
    if (b.goldPerAdj) {
      const adj = hexNeighbors(hex.q, hex.r).filter(n => { const nh = world.get(hexKey(n.q, n.r)); return nh && nh.building; }).length;
      if (adj > 0) { player.resources.gold += adj * b.goldPerAdj; total.gold = (total.gold || 0) + adj * b.goldPerAdj; }
    }
    if (b.gatherAdj) {
      hexNeighbors(hex.q, hex.r).forEach(n => {
        const nh = world.get(hexKey(n.q, n.r));
        if (nh && nh.explored && TERRAIN[nh.terrain].resource && !nh.building) {
          const res = TERRAIN[nh.terrain].resource;
          let amt = Math.max(1, Math.round(1 * gatherMod)) + techBonuses.gatherBonus;
          if (currentWeather.effect === 'snow') amt = Math.max(1, amt - 1);
          total[res] = (total[res] || 0) + amt;
          player.resources[res] += amt;
        }
      });
    }
    if (b.gatherFish) {
      let fishAmt = Math.max(1, Math.round(b.gatherFish * gatherMod));
      if (currentWeather.effect === 'rain') fishAmt++;
      if (currentWeather.effect === 'snow') fishAmt = Math.max(1, fishAmt - 1);
      fishAmt += getTraitBonus('gather') - getTraitPenalty('gather');
      fishAmt = Math.max(1, fishAmt);
      total.fish = (total.fish || 0) + fishAmt;
      player.resources.fish += fishAmt;
    }
    if (b.goldPerAdjWater) {
      const adjWater = countAdjWater(hex);
      if (adjWater > 0) {
        const dockGold = adjWater * b.goldPerAdjWater;
        player.resources.gold += dockGold;
        gameStats.totalGoldEarned += dockGold;
        total.gold = (total.gold || 0) + dockGold;
      }
    }
    if (b.healPerTurn) { player.hp = Math.min(player.maxHp, player.hp + b.healPerTurn + techBonuses.shrineHealBonus); }
    if (b.xpPerTurn) { gainXP(b.xpPerTurn); }
    if (b.reveal) { revealAround(hex.q, hex.r, b.reveal); }
    if (b.goldPerTurn) { player.resources.gold += b.goldPerTurn; gameStats.totalGoldEarned += b.goldPerTurn; total.gold = (total.gold||0) + b.goldPerTurn; }
    if (b.hpDrain) { player.hp -= b.hpDrain; if (player.hp <= 0) player.hp = 1; }
    if (b.actionBonus) { player.actions += b.actionBonus; }
    if (b.spellCdBonus) { for (const k of Object.keys(spellCooldowns)) { if (spellCooldowns[k] > 0) spellCooldowns[k] = Math.max(0, spellCooldowns[k] - b.spellCdBonus); } }
  });

  Object.entries(total).forEach(([r, a]) => {
    gameStats.totalResourcesGathered += a;
    if (r === 'gold') gameStats.totalGoldEarned += a;
  });
  const gs = Object.entries(total).map(([r,a]) => `${a} ${r}`).join(', ');
  if (gs) { logEvent(`Gathered (${season.name} x${gatherMod}): ${gs}`, 'success'); spawnFloater(playerPos.q, playerPos.r, `+${Object.values(total).reduce((a,b)=>a+b,0)} res`, '#4ecca3'); }
  else logEvent('No resources gathered — build on resource hexes!', 'info');

  // equipment regen
  if (equipment.artifact?.special === 'regen') {
    player.hp = Math.min(player.maxHp, player.hp + equipment.artifact.hpPerTurn);
  }
  // ring fortune gold
  const fortuneRing = getEquipItem('fortune');
  if (fortuneRing) { player.resources.gold += fortuneRing.goldPerTurn; gameStats.totalGoldEarned += fortuneRing.goldPerTurn; }
  // boots wanderer reveal
  const wanderBoots = getEquipItem('wander');
  if (wanderBoots) { revealAround(playerPos.q, playerPos.r, wanderBoots.revealPerTurn); }
  // paladin passive heal
  if (heroClass === 'paladin') { player.hp = Math.min(player.maxHp, player.hp + 3); }
  if (heroClass === 'ascendant') { player.hp = Math.min(player.maxHp, player.hp + 5); }
  // regenArmor / dragonHeart
  if (equipment.armor?.special === 'regenArmor') { player.hp = Math.min(player.maxHp, player.hp + equipment.armor.hpPerTurn); }
  if (equipment.artifact?.special === 'dragonHeart') { player.hp = Math.min(player.maxHp, player.hp + equipment.artifact.hpPerTurn); }
  // plunder boots gold
  if (equipment.boots?.special === 'plunder') { player.resources.gold += equipment.boots.goldPerTurn; gameStats.totalGoldEarned += equipment.boots.goldPerTurn; }
  // navigator compass
  if (equipment.artifact?.special === 'navigator') { revealAround(playerPos.q, playerPos.r, equipment.artifact.bonusExplore); }

  // road income
  const roadGold = getRoadGold();
  if (roadGold > 0) { player.resources.gold += roadGold; gameStats.totalGoldEarned += roadGold; logEvent(`Roads generated +${roadGold} gold.`, 'success'); }

  // enclave income — gold from scouted hexes ringing rival territory
  const enclaveGold = getTotalEnclaveGold();
  if (enclaveGold > 0) { player.resources.gold += enclaveGold; gameStats.totalGoldEarned += enclaveGold; logEvent(`🔭 Enclave tolls: +${enclaveGold} gold from territory ringing your rivals.`, 'success'); }

  // legacy vault gold
  const legacyGold = getLegacyBonus('gold');
  if (legacyGold > 0) { player.resources.gold += legacyGold; gameStats.totalGoldEarned += legacyGold; }
  // husbandry gold from villages/fortresses
  if (techBonuses.husbandryGold > 0) {
    let hGold = 0;
    world.forEach(hex => { if (hex.building === 'village' || hex.building === 'fortress' || hex.building === 'trade_hub') hGold += techBonuses.husbandryGold; });
    if (hGold > 0) { player.resources.gold += hGold; gameStats.totalGoldEarned += hGold; logEvent(`🐄 Husbandry: +${hGold} gold`, 'success'); }
  }
  // surgery heal
  if (techBonuses.surgeryHeal > 0) { player.hp = Math.min(player.maxHp, player.hp + techBonuses.surgeryHeal); }

  // gold multiplier from events
  if (player.goldMultTurns > 0) {
    const bonus = Math.floor(player.resources.gold * 0.1);
    if (bonus > 0) { player.resources.gold += bonus; gameStats.totalGoldEarned += bonus; logEvent(`✨ Gold doubled: +${bonus} bonus gold!`, 'success'); }
    player.goldMultTurns--;
  }

  // talent-based passive bonuses
  const talentHeal = getTalentBonus('healPerTurn');
  if (talentHeal > 0) player.hp = Math.min(player.maxHp, player.hp + talentHeal);
  const talentGold = getTalentBonus('goldPerTurn');
  if (talentGold > 0) { player.resources.gold += talentGold; gameStats.totalGoldEarned += talentGold; }
  const talentGather = getTalentBonus('gather');
  // talentGather is already handled in the gather loop via getTalentBonus

  // trait bonuses per turn
  const traitGold = getTraitBonus('gold');
  if (traitGold > 0) { player.resources.gold += traitGold; gameStats.totalGoldEarned += traitGold; }
  const traitHpDrain = getTraitPenalty('hpPerTurn');
  if (traitHpDrain > 0) { player.hp -= traitHpDrain; if (player.hp <= 0) { player.hp = 1; } }

  // trait choice every 5 turns
  if (player.turn % 5 === 0) await offerTraitChoice();
  // faction quest every 3 turns
  if (player.turn % 3 === 0 && player.turn >= 3) await offerFactionQuest();
  // reputation: merchants guild gold/turn
  const mgRewards = getRepRewards('merchants_guild');
  if (mgRewards.goldPerTurn) { player.resources.gold += mgRewards.goldPerTurn; gameStats.totalGoldEarned += mgRewards.goldPerTurn; }

  // talent check for pending talent choice
  if (playerTalents.length < getAvailableTalentTiers()) await offerTalent();

  // fog regression
  tickFogRegression();

  tickCraftBuffs();
  applyUpkeep();
  await tickFactions();
  tickPopulation();
  tickRivals();
  tickQuests();
  checkAchievements();
  await checkWorldBoss();
  // Tarrasque spawn check — with ominous warnings
  if (!tarrasque && player.turn >= 10) {
    if (rand() < TARRASQUE_CHANCE) {
      spawnTarrasque();
    } else if (rand() < 0.003) {
      const tremors = [
        'The ground trembles violently for a moment...',
        'A deep rumble echoes from far away. Birds scatter.',
        'Cracks appear in the earth. Something stirs beneath.',
        'The horizon flickers with a strange, distant heat haze.',
        'Animals flee in a panicked stampede toward you. Something has frightened them.',
      ];
      logEvent(`🔴 ${tremors[rng(0, tremors.length - 1)]}`, 'danger');
    }
  }
  if (tarrasque) {
    tickTarrasque();
    await checkTarrasqueEncounter();
  }
  render();
  checkVictory();
}

// ── Save / Load ──
let lastSaveTurn = 0;

window.addEventListener('beforeunload', e => {
  const turnsSinceSave = player.turn - lastSaveTurn;
  if (turnsSinceSave >= 3) {
    e.preventDefault();
    e.returnValue = '';
  }
});

function serializeGame() {
  const hexData = [];
  world.forEach((hex, key) => {
    hexData.push({ k: key, q: hex.q, r: hex.r, t: hex.terrain, e: hex.explored, v: hex.visible, b: hex.building, he: hex.hasEvent, ed: hex.eventDone, ro: hex.rivalOwner!=null?hex.rivalOwner:null, rd: hex.road||false, lm: hex.landmark||null, ld: hex.landmarkDone||false });
  });
  const data = {
    version: SAVE_VERSION,
    rngState, mapCode, gameKind, uniquesFound: [...uniquesFound], mirrorUsed,
    seed: gameSeed,
    player: { ...player },
    playerPos,
    hexData,
    currentWorldEvent,
    cam: { x: cam.x, y: cam.y, zoom: cam.zoom },
    activeQuests,
    completedQuestCount,
    unlockedAchievements: [...unlockedAchievements],
    researchedTechs: [...researchedTechs],
    techBonuses: {...techBonuses},
    rivals: rivals.map(rv => ({...rv, hexes:[...rv.hexes]})),
    equipment: {...equipment},
    soundEnabled,
    heroClass,
    currentWeather,
    landmarksFound: [...landmarksFound],
    prestigeLevel,
    prestigeBonuses: {...prestigeBonuses},
    skeletonAllies,
    companions: companions.map(c => ({...c})),
    spellBook: spellBook.map(s => ({...s})),
    spellCooldowns: {...spellCooldowns},
    spellBuffs: {...spellBuffs},
    worldBossDefeated,
    legacyVault: legacyVault.map(a => ({...a})),
    craftBuffs: {...craftBuffs},
    gameStats: {...gameStats},
    playerTalents: [...playerTalents],
    lockedTechs: [...lockedTechs],
    playerTraits: playerTraits.map(t => ({...t})),
    declinedTraits: [...declinedTraits],
    usedPhoenixSoul,
    unlockedSchools: [...unlockedSchools],
    reputation: {...reputation},
    lastBossTurn,
    tarrasque: tarrasque ? {...tarrasque} : null,
    jokeItemUses: {...jokeItemUses},
    renown,
    victoryMode,
    rivalSpawnCount,
    nextWorldEvent,
    nextWeather,
    envoyCooldown,
  };
  return data;
}

function downloadSaveFile(json) {
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hexcrawl_turn${player.turn}.save.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  lastSaveTurn = player.turn;
  logEvent('Game saved to file! (localStorage unavailable)', 'success');
}

function legacyLoadGame() {
  try {
    const raw = localStorage.getItem('hexcrawl_save');
    if (raw) {
      applyLoadData(raw);
      return;
    }
  } catch(e) { /* localStorage unavailable, fall through to file upload */ }
  // file upload fallback
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = evt => {
      applyLoadData(evt.target.result);
    };
    reader.readAsText(file);
  });
  input.click();
}

function applyLoadDataCore(raw) {
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    Object.keys(player).forEach(k => { if (!(k in data.player)) delete player[k]; });
    if (!data.version) { logEvent('Incompatible save.', 'danger'); return; }

    gameSeed = data.seed;
    initNoise();
    world.clear();
    data.hexData.forEach(h => {
      world.set(h.k, { q:h.q, r:h.r, terrain:h.t, explored:h.e, visible:h.v, building:h.b, hasEvent:h.he, eventDone:h.ed, rivalOwner:h.ro!=null?h.ro:null, road:h.rd||false, landmark:h.lm||null, landmarkDone:h.ld||false });
    });
    Object.assign(player, data.player);
    playerPos = data.playerPos;
    currentWorldEvent = data.currentWorldEvent;
    if (data.cam) { cam.x = data.cam.x; cam.y = data.cam.y; cam.zoom = data.cam.zoom; }
    if (data.activeQuests) activeQuests = data.activeQuests;
    if (data.completedQuestCount !== undefined) completedQuestCount = data.completedQuestCount;
    if (data.unlockedAchievements) unlockedAchievements = new Set(data.unlockedAchievements);
    if (data.researchedTechs) researchedTechs = new Set(data.researchedTechs);
    if (data.techBonuses) Object.assign(techBonuses, data.techBonuses);
    if (data.rivals) rivals = data.rivals;
    if (data.equipment) Object.assign(equipment, data.equipment);
    if (data.soundEnabled !== undefined) { soundEnabled = data.soundEnabled; syncSoundButtons(); }
    if (data.heroClass !== undefined) heroClass = data.heroClass;
    if (data.currentWeather) currentWeather = data.currentWeather;
    if (data.landmarksFound) landmarksFound = new Set(data.landmarksFound);
    if (data.prestigeLevel !== undefined) prestigeLevel = data.prestigeLevel;
    if (data.prestigeBonuses) Object.assign(prestigeBonuses, data.prestigeBonuses);
    if (data.skeletonAllies !== undefined) skeletonAllies = data.skeletonAllies;
    if (data.companions) companions = data.companions;
    if (data.spellBook) spellBook = data.spellBook;
    spellCooldowns = { ...(data.spellCooldowns || {}) };
    if (data.spellBuffs) Object.assign(spellBuffs, data.spellBuffs);
    if (data.worldBossDefeated !== undefined) worldBossDefeated = data.worldBossDefeated;
    if (data.legacyVault) legacyVault = data.legacyVault;
    if (data.craftBuffs) Object.assign(craftBuffs, data.craftBuffs);
    if (data.gameStats) Object.assign(gameStats, data.gameStats);
    if (data.playerTalents) playerTalents = data.playerTalents;
    if (data.lockedTechs) lockedTechs = new Set(data.lockedTechs);
    if (data.playerTraits) playerTraits = data.playerTraits;
    if (data.declinedTraits) declinedTraits = new Set(data.declinedTraits);
    if (data.usedPhoenixSoul !== undefined) usedPhoenixSoul = data.usedPhoenixSoul;
    if (data.unlockedSchools) unlockedSchools = new Set(data.unlockedSchools);
    if (data.reputation) Object.assign(reputation, data.reputation);
    if (data.lastBossTurn !== undefined) lastBossTurn = data.lastBossTurn;
    if (data.tarrasque) tarrasque = data.tarrasque; else tarrasque = null;
    jokeItemUses = { ...(data.jokeItemUses || {}) };
    if (data.renown !== undefined) renown = data.renown;
    if (data.victoryMode) victoryMode = data.victoryMode;
    if (data.rivalSpawnCount !== undefined) rivalSpawnCount = data.rivalSpawnCount;
    if (data.nextWorldEvent !== undefined) nextWorldEvent = data.nextWorldEvent;
    if (data.nextWeather) nextWeather = data.nextWeather;
    if (data.envoyCooldown !== undefined) envoyCooldown = data.envoyCooldown;
    if (data.mapCode) mapCode = data.mapCode;
    if (data.gameKind) gameKind = data.gameKind;
    uniquesFound = new Set(data.uniquesFound || []);
    mirrorUsed = !!data.mirrorUsed;
    seedRng(data.rngState || data.seed || 1);
    rivals.forEach(rv => ensureFactionFields(rv));
    gameEnded = false;
    recalcEquipmentBonuses();
    selectedHex = null;
    lastSaveTurn = player.turn;
    if (!quietLoad) logEvent('Game loaded!', 'success');
    render();
  } catch(e) { throw e; }
}


// ── Mobile Interface ──
const mobileQuery = window.matchMedia('(max-width: 820px), (pointer: coarse)');
let currentMobileTab = 'overview';
function isMobileInterface() { return document.body.classList.contains('mobile-interface'); }
function setupMobilePanels() {
  document.querySelectorAll('#sidebar .panel').forEach(panel => {
    const title = panel.querySelector('h2')?.textContent.toLowerCase() || panel.id || '';
    let group = 'overview';
    if (panel.id === 'turn-panel' || title.includes('resources') || title.includes('selected')) group = 'overview';
    else if (title.includes('explorer') || title.includes('equipment') || title.includes('abilities') || title.includes('spell') || title.includes('companions') || title.includes('talents') || title.includes('traits')) group = 'hero';
    else if (title.includes('research') || title.includes('rival') || title.includes('build') || title.includes('trade') || title.includes('crafting') || title.includes('reputation')) group = 'realm';
    else group = 'log';
    panel.dataset.mobileGroup = group;
  });
}
function setMobileTab(tab) {
  currentMobileTab = tab;
  document.body.dataset.mobileTab = tab;
  document.querySelectorAll('#mobile-tabs button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mobileTab === tab);
  });
}
function openMobilePanels(tab) {
  if (tab) setMobileTab(tab);
  document.body.classList.add('sidebar-open');
}
function closeMobilePanels() { document.body.classList.remove('sidebar-open'); }
function applyMobileInterface() {
  const mobile = mobileQuery.matches;
  document.body.classList.toggle('mobile-interface', mobile);
  if (mobile) {
    document.body.dataset.mobileTab = currentMobileTab;
    cam.minZoom = 0.35;
    if (cam.zoom < 0.65) cam.zoom = 0.65;
  } else {
    document.body.classList.remove('sidebar-open');
    document.body.removeAttribute('data-mobile-tab');
    cam.minZoom = 0.25;
  }
  resize();
}
function updateMobileSummary() {
  const el = document.getElementById('mobile-turn-summary');
  if (!el) return;
  const season = getSeason(player.turn);
  el.innerHTML = `Turn <strong>${player.turn}</strong> · Act <strong>${player.actions}</strong>/${player.maxActions} · ${season.icon} ${season.name} · HP <strong>${player.hp}</strong>/${player.maxHp}`;
}
function initMobileInterface() {
  setupMobilePanels();
  setMobileTab(currentMobileTab);
  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => openMobilePanels('overview'));
  document.getElementById('mobile-sidebar-close')?.addEventListener('click', closeMobilePanels);
  document.getElementById('mobile-sheet-backdrop')?.addEventListener('click', closeMobilePanels);
  document.getElementById('mobile-end-turn-btn')?.addEventListener('click', endTurn);
  document.getElementById('mobile-center-btn')?.addEventListener('click', () => { centerCamera(); render(); });
  document.getElementById('mobile-zoom-in-btn')?.addEventListener('click', () => { cam.zoom = Math.min(cam.maxZoom, cam.zoom * 1.18); render(); });
  document.getElementById('mobile-zoom-out-btn')?.addEventListener('click', () => { cam.zoom = Math.max(cam.minZoom, cam.zoom / 1.18); render(); });
  document.getElementById('mobile-sound-btn')?.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    document.getElementById('sound-toggle').textContent = soundEnabled ? '🔊' : '🔇';
    document.getElementById('mobile-sound-btn').textContent = soundEnabled ? '🔊' : '🔇';
  });
  document.getElementById('mobile-help-btn')?.addEventListener('click', () => {
    const hp = document.getElementById('help-panel');
    hp.style.display = hp.style.display === 'block' ? 'none' : 'block';
  });
  document.querySelectorAll('#mobile-tabs button').forEach(btn => {
    btn.addEventListener('click', () => setMobileTab(btn.dataset.mobileTab));
  });
  if (mobileQuery.addEventListener) mobileQuery.addEventListener('change', applyMobileInterface);
  else mobileQuery.addListener(applyMobileInterface);
  applyMobileInterface();
}

// ── Input ──
let dragging = false, dragStart = null, hasDragged = false, activePointerId = null;
function canvasWorldPoint(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const px = (clientX - rect.left) * scaleX;
  const py = (clientY - rect.top) * scaleY;
  return {
    x: (px - canvas.width/2) / cam.zoom + cam.x,
    y: (py - canvas.height/2) / cam.zoom + cam.y,
  };
}
async function handleMapTap(clientX, clientY) {
  const pt = canvasWorldPoint(clientX, clientY);
  const { q, r } = pixelToHex(pt.x, pt.y);
  const hex = getHex(q, r);
  if (!hex.explored && hex.visible && isAdjacentToExplored(q, r)) {
    await exploreHex(q, r);
    if (isMobileInterface()) openMobilePanels('overview');
  } else if (hex.explored) {
    selectedHex = hex;
    render();
    if (isMobileInterface()) openMobilePanels('overview');
  }
}
function beginPan(clientX, clientY) {
  dragging = true; hasDragged = false;
  dragStart = { x: clientX, y: clientY, camX: cam.x, camY: cam.y };
  canvas.classList.add('grabbing');
}
function movePan(clientX, clientY) {
  if (!dragging || !dragStart) return;
  const dx = clientX - dragStart.x, dy = clientY - dragStart.y;
  if (Math.abs(dx) > 5 || Math.abs(dy) > 5) hasDragged = true;
  cam.x = dragStart.camX - dx / cam.zoom;
  cam.y = dragStart.camY - dy / cam.zoom;
  render();
}
function endPan() {
  dragging = false; activePointerId = null; dragStart = null;
  canvas.classList.remove('grabbing');
}
if (window.PointerEvent) {
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointerId = e.pointerId;
    canvas.setPointerCapture?.(e.pointerId);
    beginPan(e.clientX, e.clientY);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (activePointerId !== e.pointerId) return;
    movePan(e.clientX, e.clientY);
    e.preventDefault();
  });
  canvas.addEventListener('pointerup', async e => {
    if (activePointerId !== e.pointerId) return;
    const wasDrag = hasDragged;
    endPan();
    if (!wasDrag) await handleMapTap(e.clientX, e.clientY);
    e.preventDefault();
  });
  canvas.addEventListener('pointercancel', endPan);
} else {
  canvas.addEventListener('mousedown', e => beginPan(e.clientX, e.clientY));
  window.addEventListener('mousemove', e => movePan(e.clientX, e.clientY));
  window.addEventListener('mouseup', endPan);
  canvas.addEventListener('click', async e => { if (!hasDragged) await handleMapTap(e.clientX, e.clientY); });
  canvas.addEventListener('touchstart', e => { const t = e.touches[0]; if (t) beginPan(t.clientX, t.clientY); e.preventDefault(); }, { passive:false });
  canvas.addEventListener('touchmove', e => { const t = e.touches[0]; if (t) movePan(t.clientX, t.clientY); e.preventDefault(); }, { passive:false });
  canvas.addEventListener('touchend', e => { endPan(); e.preventDefault(); }, { passive:false });
}

canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const factor = e.deltaY > 0 ? 0.9 : 1.1;
  cam.zoom = Math.max(cam.minZoom, Math.min(cam.maxZoom, cam.zoom * factor));
  render();
}, { passive: false });

window.addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); centerCamera(); render(); }
  if (e.code === 'KeyE') { e.preventDefault(); endTurn(); }
  if (e.code === 'KeyM') { e.preventDefault(); soundEnabled = !soundEnabled; document.getElementById('sound-toggle').textContent = soundEnabled ? '🔊' : '🔇'; }
  if (e.code === 'Digit1') useAbility(ABILITIES[0]?.key);
  if (e.code === 'Digit2') useAbility(ABILITIES[1]?.key);
  if (e.code === 'Digit3') useAbility(ABILITIES[2]?.key);
  if (e.code === 'Digit4') useAbility(ABILITIES[3]?.key);
  if (e.code === 'Digit5') useAbility(ABILITIES[4]?.key);
});

function centerFromMinimap(clientX, clientY) {
  const rect = mmCanvas.getBoundingClientRect();
  const mx = (clientX - rect.left) * (mmCanvas.width / rect.width);
  const my = (clientY - rect.top) * (mmCanvas.height / rect.height);
  if (mmTransform.sc > 0) {
    cam.x = (mx - mmTransform.ox) / mmTransform.sc;
    cam.y = (my - mmTransform.oy) / mmTransform.sc;
    render();
  }
}
if (window.PointerEvent) {
  mmCanvas.addEventListener('pointerup', e => { centerFromMinimap(e.clientX, e.clientY); e.preventDefault(); });
} else {
  mmCanvas.addEventListener('click', e => centerFromMinimap(e.clientX, e.clientY));
}
mmCanvas.style.cursor = 'crosshair';

document.getElementById('end-turn-btn').addEventListener('click', endTurn);
document.getElementById('save-btn').addEventListener('click', saveGame);
document.getElementById('load-btn').addEventListener('click', loadGame);
document.getElementById('prestige-btn').addEventListener('click', doPrestige);
document.getElementById('sound-toggle').addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  document.getElementById('sound-toggle').textContent = soundEnabled ? '🔊' : '🔇';
});
document.getElementById('help-toggle').addEventListener('click', () => {
  const hp = document.getElementById('help-panel');
  hp.style.display = hp.style.display === 'block' ? 'none' : 'block';
});

function centerCamera() {
  const p = hexToPixel(playerPos.q, playerPos.r);
  cam.x = p.x; cam.y = p.y;
}

// ── Quest System ──
const QUEST_TEMPLATES = [
  { type:'explore', name:'Chart the Wilds', descFn: n => `Explore ${n} new hexes`, targetFn: () => rng(4,8), rewardFn: n => ({gold: n, xp: n*3}) },
  { type:'explore_terrain', name:'Terrain Survey', descFn: (n,t) => `Explore ${n} ${TERRAIN[t].name} hexes`, targetFn: () => rng(2,4), terrainFn: () => ['forest','hills','mountain','swamp','desert','coast','ruins'][rng(0,6)], rewardFn: n => ({gold: n+1, xp: n*4}) },
  { type:'build', name:'Frontier Architect', descFn: n => `Build ${n} structures`, targetFn: () => rng(2,4), rewardFn: n => ({gold: n*2, xp: n*3, wood: n, stone: n}) },
  { type:'build_type', name:'Specialist Builder', descFn: (n,b) => `Build ${n} ${BUILDINGS[b].name}(s)`, targetFn: () => rng(1,2), buildingFn: () => ['camp','village','watchtower','fortress','market','shrine'][rng(0,5)], rewardFn: n => ({gold: n*3, xp: n*5}) },
  { type:'kill', name:'Monster Slayer', descFn: n => `Defeat ${n} enemies in combat`, targetFn: () => rng(2,5), rewardFn: n => ({gold: n*2, xp: n*4, ore: n}) },
  { type:'survive', name:'Endurance', descFn: n => `Survive ${n} turns`, targetFn: () => rng(8,15), rewardFn: n => ({gold: Math.floor(n/2), xp: n*2, grain: n}) },
  { type:'wealth', name:'Treasure Hoard', descFn: n => `Accumulate ${n} gold`, targetFn: () => rng(10,20), rewardFn: n => ({xp: n*3, wood: 5, stone: 5}) },
];
const MAX_QUESTS = 3;
let activeQuests = [];
let completedQuestCount = 0;

function generateQuest() {
  const tmpl = QUEST_TEMPLATES[rng(0, QUEST_TEMPLATES.length - 1)];
  const target = tmpl.targetFn();
  const quest = { type: tmpl.type, name: tmpl.name, target, progress: 0, complete: false, turnStarted: player.turn };
  if (tmpl.type === 'explore_terrain') { quest.terrain = tmpl.terrainFn(); quest.desc = tmpl.descFn(target, quest.terrain); }
  else if (tmpl.type === 'build_type') { quest.building = tmpl.buildingFn(); quest.desc = tmpl.descFn(target, quest.building); }
  else if (tmpl.type === 'survive') { quest.startTurn = player.turn; quest.desc = tmpl.descFn(target); }
  else if (tmpl.type === 'wealth') { quest.desc = tmpl.descFn(target); }
  else { quest.desc = tmpl.descFn(target); }
  quest.reward = tmpl.rewardFn(target);
  return quest;
}

function checkQuestProgress(eventType, detail) {
  activeQuests.forEach(q => {
    if (q.complete) return;
    if (q.type === 'explore' && eventType === 'explore') q.progress++;
    if (q.type === 'explore_terrain' && eventType === 'explore' && detail === q.terrain) q.progress++;
    if (q.type === 'build' && eventType === 'build') q.progress++;
    if (q.type === 'build_type' && eventType === 'build' && detail === q.building) q.progress++;
    if (q.type === 'kill' && eventType === 'kill') q.progress++;
    if (q.type === 'survive' && eventType === 'turn') q.progress = player.turn - q.startTurn;
    if (q.type === 'wealth' && eventType === 'turn') q.progress = player.resources.gold;
    if (q.progress >= q.target) {
      q.complete = true;
      completedQuestCount++;
      const rewStr = Object.entries(q.reward).map(([r,a]) => `${a} ${r}`).join(', ');
      logEvent(`🎯 Quest Complete: ${q.name}! Reward: ${rewStr}`, 'event');
      Object.entries(q.reward).forEach(([r,a]) => {
        const amt = heroClass === 'bard' ? Math.floor(a * 1.5) : a;
        if (r === 'xp') gainXP(amt);
        else if (r in player.resources) player.resources[r] += amt;
      });
      checkAchievements();
    }
  });
}

function tickQuests() {
  activeQuests = activeQuests.filter(q => !q.complete);
  while (activeQuests.length < MAX_QUESTS) {
    activeQuests.push(generateQuest());
  }
  checkQuestProgress('turn', null);
}

function renderQuests() {
  const ql = document.getElementById('quest-list');
  if (activeQuests.length === 0) { ql.innerHTML = '<p style="color:#666">No active quests</p>'; return; }
  ql.innerHTML = '';
  activeQuests.forEach(q => {
    const pct = Math.min(100, Math.floor(q.progress / q.target * 100));
    const rewStr = Object.entries(q.reward).map(([r,a]) => r === 'xp' ? `${a} XP` : `${a} ${RESOURCES[r]?.icon || ''}${r}`).join(' ');
    ql.insertAdjacentHTML('beforeend', `<div class="quest-item${q.complete?' complete':''}">
      <div class="quest-title">🎯 ${q.name}</div>
      <div class="quest-desc">${q.desc}</div>
      <div class="quest-progress">${q.progress}/${q.target} (${pct}%)</div>
      <div class="quest-reward">Reward: ${rewStr}</div>
    </div>`);
  });
}

// ── Trading ──
const TRADEABLE = ['wood','stone','grain','ore','fish'];
const TRADE_COST = 2;
const TRADE_YIELD = 3;

function getEffectiveTradeCost() {
  let c = techBonuses.tradeCost;
  if (heroClass === 'bard') c = Math.max(1, c - 1);
  const mgRewards = getRepRewards('merchants_guild');
  if (mgRewards.freeTrades) c = 0;
  let tradeMod = 0;
  world.forEach(hex => { if (hex.building && BUILDINGS[hex.building].tradeMod) tradeMod += BUILDINGS[hex.building].tradeMod; });
  c = Math.max(0, c + tradeMod);
  return c;
}
function renderTrade() {
  const tg = document.getElementById('trade-grid');
  const cost = getEffectiveTradeCost();
  tg.innerHTML = '';
  // update header to show current cost
  const tradeHeader = tg.parentElement.querySelector('h2');
  if (tradeHeader) tradeHeader.childNodes[0].textContent = `Trade (${cost} gold each)`;
  TRADEABLE.forEach(r => {
    const canTrade = player.resources.gold >= cost;
    tg.insertAdjacentHTML('beforeend', `<button ${canTrade?'':'disabled'} data-trade="${r}">${RESOURCES[r].icon} Buy ${TRADE_YIELD} ${RESOURCES[r].name}</button>`);
  });
  tg.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      const r = btn.dataset.trade;
      const c = getEffectiveTradeCost();
      if (player.resources.gold >= c) {
        player.resources.gold -= c;
        player.resources[r] += TRADE_YIELD;
        logEvent(`Traded ${c} gold for ${TRADE_YIELD} ${r}.`, 'success');
        render();
      }
    });
  });
}

// ── Achievements ──
const ACHIEVEMENTS = [
  { id:'first_explore', name:'First Steps', desc:'Explore 5 hexes', icon:'👣', check: () => player.totalExplored >= 5, reward: {xp:10}, rewardDesc:'+10 XP' },
  { id:'explorer_10', name:'Pathfinder', desc:'Explore 20 hexes', icon:'🗺', check: () => player.totalExplored >= 20, reward: {xp:25, gold:5}, rewardDesc:'+25 XP, +5 gold' },
  { id:'explorer_50', name:'Cartographer', desc:'Explore 50 hexes', icon:'🧭', check: () => player.totalExplored >= 50, reward: {xp:50, gold:10}, rewardDesc:'+50 XP, +10 gold' },
  { id:'builder_5', name:'Settler', desc:'Build 5 structures', icon:'🔨', check: () => player.totalBuilt >= 5, reward: {xp:15, wood:5, stone:5}, rewardDesc:'+15 XP, +5 wood/stone' },
  { id:'builder_15', name:'Empire Builder', desc:'Build 15 structures', icon:'🏗', check: () => player.totalBuilt >= 15, reward: {xp:40, gold:8}, rewardDesc:'+40 XP, +8 gold' },
  { id:'killer_5', name:'Warrior', desc:'Defeat 5 enemies', icon:'⚔', check: () => player.totalKills >= 5, reward: {xp:20, gold:3}, rewardDesc:'+20 XP, +3 gold' },
  { id:'killer_20', name:'Champion', desc:'Defeat 20 enemies', icon:'🏆', check: () => player.totalKills >= 20, reward: {xp:60, gold:10}, rewardDesc:'+60 XP, +10 gold' },
  { id:'level_5', name:'Veteran', desc:'Reach level 5', icon:'⭐', check: () => player.level >= 5, reward: {gold:10}, rewardDesc:'+10 gold' },
  { id:'level_10', name:'Legend', desc:'Reach level 10', icon:'🌟', check: () => player.level >= 10, reward: {gold:20}, rewardDesc:'+20 gold' },
  { id:'quest_5', name:'Questmaster', desc:'Complete 5 quests', icon:'📜', check: () => completedQuestCount >= 5, reward: {xp:30, gold:5}, rewardDesc:'+30 XP, +5 gold' },
  { id:'quest_15', name:'Lorekeeper', desc:'Complete 15 quests', icon:'📖', check: () => completedQuestCount >= 15, reward: {xp:80, gold:15}, rewardDesc:'+80 XP, +15 gold' },
  { id:'rich', name:'Moneybags', desc:'Hold 30+ gold at once', icon:'💎', check: () => player.resources.gold >= 30, reward: {xp:25}, rewardDesc:'+25 XP' },
  { id:'turn_50', name:'Perseverant', desc:'Survive 50 turns', icon:'⏳', check: () => player.turn >= 50, reward: {gold:15, xp:50}, rewardDesc:'+50 XP, +15 gold' },
  { id:'tech_3', name:'Scholar', desc:'Research 3 technologies', icon:'🔬', check: () => researchedTechs.size >= 3, reward: {xp:30, gold:5}, rewardDesc:'+30 XP, +5 gold' },
  { id:'tech_all', name:'Renaissance', desc:'Research all technologies', icon:'🎓', check: () => researchedTechs.size >= TECHS.length, reward: {xp:100, gold:25}, rewardDesc:'+100 XP, +25 gold' },
  { id:'rival_defeat', name:'Liberator', desc:'Drive out a rival faction', icon:'🏴', check: () => rivals.some(rv => rv.expandCount > 0 && !rv.active && rv.hexes.length === 0), reward: {xp:50, gold:15}, rewardDesc:'+50 XP, +15 gold' },
];
let unlockedAchievements = new Set();

function checkAchievements() {
  ACHIEVEMENTS.forEach(a => {
    if (unlockedAchievements.has(a.id)) return;
    if (a.check()) {
      unlockedAchievements.add(a.id);
      logEvent(`🏅 Achievement: ${a.name}! ${a.rewardDesc}`, 'event');
      if (a.reward.xp) gainXP(a.reward.xp);
      if (a.reward.gold) player.resources.gold += a.reward.gold;
      if (a.reward.wood) player.resources.wood += a.reward.wood;
      if (a.reward.stone) player.resources.stone += a.reward.stone;
      showAchievToast(a);
    }
  });
}

function showAchievToast(a) {
  const toast = document.createElement('div');
  toast.className = 'achiev-toast';
  toast.textContent = `🏅 ${a.icon} ${a.name} — ${a.desc}`;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

function renderAchievements() {
  const al = document.getElementById('achievements-list');
  al.innerHTML = '';
  ACHIEVEMENTS.forEach(a => {
    const unlocked = unlockedAchievements.has(a.id);
    al.insertAdjacentHTML('beforeend', `<div class="achiev-item${unlocked?'':' locked'}">
      <span class="achiev-icon">${unlocked ? a.icon : '🔒'}</span>
      <span><span class="achiev-name">${a.name}</span> <span class="achiev-desc">— ${a.desc}${unlocked ? ' ✓' : ''}</span></span>
    </div>`);
  });
}

// ── Tech Tree ──
const TECHS = [
  { id:'agriculture', name:'Agriculture', icon:'🌿', desc:'+1 gather from all farms', cost:{gold:3, grain:4},
    requires:[], effect() { techBonuses.gatherBonus++; logEvent('Agriculture researched! All farms gather +1.', 'event'); }},
  { id:'masonry', name:'Masonry', icon:'🧱', desc:'Unlock Fortress, +1 stone gather', cost:{gold:4, stone:5},
    requires:[], effect() { techBonuses.gatherBonusStone++; logEvent('Masonry researched! Stone buildings improved.', 'event'); }},
  { id:'cartography', name:'Cartography', icon:'🗺', desc:'Explore reveals 2-hex radius', cost:{gold:5, wood:3},
    requires:[], effect() { techBonuses.exploreRadius = 2; logEvent('Cartography researched! Exploration now reveals 2-hex radius.', 'event'); }},
  { id:'commerce', name:'Commerce', icon:'💱', desc:'Trade costs 1 gold instead of 2', cost:{gold:6, fish:3},
    requires:[], effect() { techBonuses.tradeCost = 1; logEvent('Commerce researched! Trading now costs only 1 gold.', 'event'); }},
  { id:'warfare', name:'Warfare', icon:'⚔', desc:'+3 ATK permanently', cost:{gold:5, ore:5},
    requires:[], effect() { recalcEquipmentBonuses(); logEvent('Warfare researched! +3 ATK.', 'event'); }},
  { id:'fortification', name:'Fortification', icon:'🛡', desc:'+3 DEF permanently', cost:{gold:5, stone:5},
    requires:['masonry'], effect() { recalcEquipmentBonuses(); logEvent('Fortification researched! +3 DEF.', 'event'); }},
  { id:'medicine', name:'Medicine', icon:'🏥', desc:'Shrines heal 10 HP/turn, +20 max HP', cost:{gold:6, grain:4},
    requires:['agriculture'], effect() { techBonuses.shrineHealBonus = 5; player.maxHp += 20; player.hp += 20; logEvent('Medicine researched! +20 max HP, shrines improved.', 'event'); }},
  { id:'engineering', name:'Engineering', icon:'⚙', desc:'Building costs -1 of each resource (min 1)', cost:{gold:8, ore:4, stone:4},
    requires:['masonry'], effect() { techBonuses.buildDiscount = 1; logEvent('Engineering researched! Buildings cost less.', 'event'); }},
  { id:'navigation', name:'Navigation', icon:'⛵', desc:'Can explore ocean hexes (as coast)', cost:{gold:7, wood:5, fish:3},
    requires:['cartography'], effect() { techBonuses.oceanTravel = true; logEvent('Navigation researched! Ocean hexes are now explorable.', 'event'); }},
  { id:'arcane', name:'Arcane Lore', icon:'🔮', desc:'Fireball +12 ATK instead of +8, Heal 50%', cost:{gold:10, ore:6},
    requires:['warfare'], effect() { techBonuses.improvedFireball = true; techBonuses.improvedHeal = true; logEvent('Arcane Lore researched! Abilities enhanced.', 'event'); }},
  { id:'irrigation', name:'Irrigation', icon:'💧', desc:'Grain buildings +2 gather', cost:{gold:6, wood:4, grain:3},
    requires:['agriculture'], locksOut:'husbandry', effect() { techBonuses.irrigationBonus = 2; logEvent('Irrigation researched! Grain farms flourish (+2 grain).', 'event'); }},
  { id:'husbandry', name:'Husbandry', icon:'🐄', desc:'+3 gold/turn from villages/fortresses', cost:{gold:5, grain:5},
    requires:['agriculture'], locksOut:'irrigation', effect() { techBonuses.husbandryGold = 3; logEvent('Husbandry researched! Settlements produce +3 gold/turn.', 'event'); }},
  { id:'siegecraft', name:'Siegecraft', icon:'💥', desc:'+5 ATK vs rival garrisons, unlock Catapult ability', cost:{gold:8, ore:6, stone:4},
    requires:['warfare'], locksOut:'guerrilla', effect() { techBonuses.siegeBonus = 5; logEvent('Siegecraft researched! +5 ATK vs rivals, Catapult unlocked.', 'event'); }},
  { id:'guerrilla', name:'Guerrilla Tactics', icon:'🥷', desc:'+2 actions in rival territory, 30% dodge in combat', cost:{gold:7, wood:5},
    requires:['warfare'], locksOut:'siegecraft', effect() { techBonuses.guerrillaActions = 2; techBonuses.guerrillaDodge = 0.3; logEvent('Guerrilla Tactics researched! +2 actions in enemy land, 30% dodge.', 'event'); }},
  { id:'astronomy', name:'Astronomy', icon:'🔭', desc:'Reveal massive radius, +2 explore radius', cost:{gold:8, ore:3},
    requires:['cartography'], locksOut:'geology', effect() { techBonuses.exploreRadius += 2; revealAround(playerPos.q, playerPos.r, 6); logEvent('Astronomy researched! The stars guide your path (+2 explore radius).', 'event'); }},
  { id:'geology', name:'Geology', icon:'⛏️', desc:'+3 ore/stone from all buildings', cost:{gold:7, stone:5, ore:3},
    requires:['cartography'], locksOut:'astronomy', effect() { techBonuses.geologyBonus = 3; logEvent('Geology researched! +3 ore/stone from all buildings.', 'event'); }},
  { id:'alchemy', name:'Alchemy', icon:'⚗️', desc:'Crafting costs halved, potion effects doubled', cost:{gold:8, grain:4, fish:3},
    requires:['medicine'], locksOut:'surgery', effect() { techBonuses.alchemyDiscount = true; techBonuses.alchemyDouble = true; logEvent('Alchemy researched! Crafting is cheaper and potions are stronger.', 'event'); }},
  { id:'surgery', name:'Surgery', icon:'🩺', desc:'+20 max HP, heal 5 HP/turn, revive once on death', cost:{gold:9, grain:5},
    requires:['medicine'], locksOut:'alchemy', effect() { player.maxHp += 20; player.hp += 20; techBonuses.surgeryHeal = 5; techBonuses.surgeryRevive = true; logEvent('Surgery researched! +20 HP, heal 5/turn, death-defying revival.', 'event'); }},
];

let researchedTechs = new Set();
let lockedTechs = new Set();
const techBonuses = {
  gatherBonus: 0, gatherBonusStone: 0, exploreRadius: 1, tradeCost: 2,
  buildDiscount: 0, oceanTravel: false, shrineHealBonus: 0,
  improvedFireball: false, improvedHeal: false,
  irrigationBonus: 0, husbandryGold: 0, siegeBonus: 0,
  guerrillaActions: 0, guerrillaDodge: 0, geologyBonus: 0,
  alchemyDiscount: false, alchemyDouble: false,
  surgeryHeal: 0, surgeryRevive: false,
};

function canResearch(tech) {
  if (researchedTechs.has(tech.id)) return false;
  if (lockedTechs.has(tech.id)) return false;
  if (!tech.requires.every(r => researchedTechs.has(r))) return false;
  return Object.entries(tech.cost).every(([r,a]) => player.resources[r] >= a);
}

function hasPrereqs(tech) {
  return tech.requires.every(r => researchedTechs.has(r));
}

function baseDoResearch(techId) {
  const tech = TECHS.find(t => t.id === techId);
  if (!tech || !canResearch(tech)) return;
  Object.entries(tech.cost).forEach(([r,a]) => player.resources[r] -= a);
  researchedTechs.add(tech.id);
  if (tech.locksOut) lockedTechs.add(tech.locksOut);
  tech.effect();
  checkAchievements();
  render();
}

function renderTech() {
  const tb = document.getElementById('tech-buttons');
  tb.innerHTML = '';
  TECHS.forEach(t => {
    const done = researchedTechs.has(t.id);
    const prereqOk = hasPrereqs(t);
    const canDo = canResearch(t);
    const costStr = Object.entries(t.cost).map(([r,a]) => `${RESOURCES[r]?.icon||''}${a}`).join(' ');
    const reqStr = t.requires.length ? ` [needs: ${t.requires.join(', ')}]` : '';
    const locked = lockedTechs.has(t.id);
    if (done) {
      tb.insertAdjacentHTML('beforeend', `<button disabled class="researched" title="${t.desc}">${t.icon} ${t.name} ✓</button>`);
    } else if (locked) {
      tb.insertAdjacentHTML('beforeend', `<button disabled title="LOCKED — you chose an alternate path" style="opacity:0.3;text-decoration:line-through">${t.icon} ${t.name} <span class="cost">🚫 LOCKED</span></button>`);
    } else if (!prereqOk) {
      tb.insertAdjacentHTML('beforeend', `<button disabled title="${t.desc}${reqStr}">${t.icon} ${t.name}<span class="cost">🔒 ${t.requires.map(r => TECHS.find(x=>x.id===r)?.name).join(', ')}</span></button>`);
    } else {
      tb.insertAdjacentHTML('beforeend', `<button ${canDo?'':'disabled'} data-tech="${t.id}" title="${t.desc}${t.locksOut?' ⚠️ LOCKS OUT: '+TECHS.find(x=>x.id===t.locksOut)?.name:''}">${t.icon} ${t.name}<span class="cost">${costStr}${t.locksOut?' ⚠️':''}</span></button>`);
    }
  });
  tb.querySelectorAll('button[data-tech]').forEach(btn => {
    btn.addEventListener('click', () => doResearch(btn.dataset.tech));
  });
}

// ── Rival Factions ──
const RIVAL_SPAWN_TURN = 8;
let rivalSpawnCount = 2; // chosen by player at game start
const RIVAL_EXPAND_INTERVAL = 2;
const RIVAL_FACTIONS = [
  { name:'The Shadow Dominion', icon:'💀', color:'#ff4444' },
  { name:'Iron Horde', icon:'⚔️', color:'#ff8800' },
  { name:'Frost Wardens', icon:'❄️', color:'#44aaff' },
  { name:'Serpent Cult', icon:'🐍', color:'#44ff44' },
  { name:'Crimson Order', icon:'🔴', color:'#ff2266' },
  { name:'Ashen Pact', icon:'🌋', color:'#aa4400' },
];
let rivals = [];

function findRivalOwner(q, r) {
  const k = hexKey(q, r);
  return rivals.findIndex(rv => rv.active && rv.hexes.includes(k));
}

function spawnRivals() {
  if (rivalSpawnCount <= 0) return;
  const count = Math.min(rivalSpawnCount, RIVAL_FACTIONS.length);
  const templates = [...RIVAL_FACTIONS];
  const spawnPoints = [];
  for (let q = -18; q <= 18; q++) {
    for (let r = -18; r <= 18; r++) {
      const d = hexDist(0,0,q,r);
      if (d >= 8 && d <= 14) getHex(q, r);
    }
  }
  for (let i = 0; i < count && templates.length > 0; i++) {
    const candidates = [];
    world.forEach(hex => {
      if (hex.explored) return;
      const d = hexDist(0, 0, hex.q, hex.r);
      if (d < 7 || d > 14) return;
      if (!TERRAIN[hex.terrain].passable || hex.terrain === 'ocean' || hex.terrain === 'coast') return;
      if (hex.rivalOwner != null) return;
      const tooClose = spawnPoints.some(sp => hexDist(sp.q, sp.r, hex.q, hex.r) < 6);
      if (tooClose) return;
      candidates.push(hex);
    });
    if (candidates.length === 0) continue;
    const tIdx = rng(0, templates.length - 1);
    const tmpl = templates.splice(tIdx, 1)[0];
    const spawn = candidates[rng(0, candidates.length - 1)];
    spawnPoints.push({ q: spawn.q, r: spawn.r });
    const rv = { active:true, name:tmpl.name, icon:tmpl.icon, color:tmpl.color, hexes:[hexKey(spawn.q,spawn.r)], origin:{q:spawn.q,r:spawn.r}, strength:5, expandCount:0, diplomacy:'hostile', truceTurns:0, standing:rng(-30,-5), treaties:{nonAgg:0,trade:0,alliance:false}, embassy:false, tributeToUs:0, tributeWeOwe:0, relations:{} };
    rivals.push(rv);
    spawn.visible = true;
    spawn.rivalOwner = rivals.length - 1;
    logEvent(`⚠ ${rv.icon} ${rv.name} appeared at (${spawn.q},${spawn.r})!`, 'danger');
    showBanner(`${rv.icon} ${rv.name} rises`, 'A new power claims the frontier', rv.color);
    pulseHex(spawn.q, spawn.r, rv.color);
  }
}

function expandRival(rv, rvIdx) {
  if (!rv.active || rv.hexes.length === 0) return;
  const newHexes = [];
  const maxExpand = Math.min(2, 1 + Math.floor(rv.expandCount / 5));
  for (let i = 0; i < maxExpand; i++) {
    const frontier = [];
    rv.hexes.forEach(k => {
      const [q, r] = k.split(',').map(Number);
      hexNeighbors(q, r).forEach(n => {
        const nk = hexKey(n.q, n.r);
        if (rv.hexes.includes(nk) || newHexes.includes(nk)) return;
        const nh = getHex(n.q, n.r);
        if (nh.explored || !TERRAIN[nh.terrain].passable || nh.terrain === 'ocean') return;
        if (nh.rivalOwner != null) return;
        frontier.push(nh);
      });
    });
    if (frontier.length === 0) break;
    const pick = frontier[rng(0, frontier.length - 1)];
    const pk = hexKey(pick.q, pick.r);
    newHexes.push(pk);
    rv.hexes.push(pk);
    pick.visible = true;
    pick.rivalOwner = rvIdx;
  }
  rv.expandCount++;
  rv.strength = 5 + Math.floor(rv.expandCount * 1.5);
  if (newHexes.length > 0) {
    logEvent(`${rv.icon} ${rv.name} expands! (${rv.hexes.length} hexes)`, 'danger');
  }
}

function tickRivals() {
  if (rivalSpawnCount > 0 && rivals.length === 0 && player.turn === RIVAL_SPAWN_TURN) {
    spawnRivals();
    return;
  }
  const escalation = (victoryMode === 'endurance' && player.turn > 20) ? 1.6 : 1;
  rivals.forEach((rv, idx) => {
    if (!rv.active) return;
    ensureFactionFields(rv);
    if (player.turn % RIVAL_EXPAND_INTERVAL === 0) expandRival(rv, idx);
    if (rv.treaties.alliance || rv.treaties.nonAgg > 0) return;
    const tier = getStandingTier(rv.standing);
    if (rv.standing >= leaderRaidThreshold(rv)) return;   // leader personality sets the raid line
    const atWar = rv.standing <= -60;
    const chance = (atWar ? 0.35 : rv.standing <= -25 ? 0.2 : 0.07) * escalation;
    if (rand() >= chance) return;
    // find an undefended border building
    const targets = [];
    world.forEach(hex => {
      if (!hex.building) return;
      const adjRival = hexNeighbors(hex.q, hex.r).some(n => rv.hexes.includes(hexKey(n.q, n.r)));
      if (!adjRival) return;
      const defended = hexNeighbors(hex.q, hex.r).some(n => {
        const nh = world.get(hexKey(n.q, n.r));
        return (nh && ['watchtower','observatory','fortress','castle'].includes(nh.building))
          || (playerPos.q === n.q && playerPos.r === n.r);
      }) || ['watchtower','observatory','fortress','castle'].includes(hex.building)
        || (playerPos.q === hex.q && playerPos.r === hex.r);
      targets.push({ hex, defended });
    });
    if (targets.length === 0) return;
    const t = targets[rng(0, targets.length - 1)];
    if (t.defended) {
      logEvent(`🛡️ Raiders from ${rv.name} were turned back at (${t.hex.q},${t.hex.r}).`, 'info');
      pulseHex(t.hex.q, t.hex.r, '#4ecca3');
      spawnFloater(t.hex.q, t.hex.r, 'repelled', '#4ecca3');
      return;
    }
    if (atWar && rand() < 0.4) {
      const name = (BUILDINGS[t.hex.building] || { name: 'settlement' }).name;
      t.hex.building = null;
      logEvent(`🔥 ${rv.icon} ${rv.name} burns your ${name} at (${t.hex.q},${t.hex.r})!`, 'danger');
      showBanner('🔥 Settlement Burned', `${rv.name} raids (${t.hex.q},${t.hex.r})`, rv.color);
      pulseHex(t.hex.q, t.hex.r, '#ff3b3b');
      spawnFloater(t.hex.q, t.hex.r, `-${name}`, '#ff3b3b');
    } else {
      const stolen = ['wood','stone','grain','ore','gold'][rng(0,4)];
      const amt = rng(1, atWar ? 5 : 3);
      player.resources[stolen] = Math.max(0, player.resources[stolen] - amt);
      logEvent(`${rv.icon} Raiders from ${rv.name} stole ${amt} ${stolen}! (${tier.label})`, 'danger');
      pulseHex(t.hex.q, t.hex.r, rv.color);
      spawnFloater(t.hex.q, t.hex.r, `-${amt} ${stolen}`, '#ff6644');
    }
  });
}

function reclaimRivalHex(q, r) {
  const k = hexKey(q, r);
  const rvIdx = findRivalOwner(q, r);
  if (rvIdx < 0) return;
  const rv = rivals[rvIdx];
  const idx = rv.hexes.indexOf(k);
  if (idx >= 0) {
    rv.hexes.splice(idx, 1);
    const hex = getHex(q, r);
    hex.rivalOwner = null;
    logEvent(`Reclaimed (${q},${r}) from ${rv.name}!`, 'success');
    pulseHex(q, r, '#4ecca3');
    spawnFloater(q, r, 'reclaimed!', '#4ecca3');
    changeStanding(rvIdx, -12, 'you seized their land');
    gainXP(8);
    const bonus = rng(1,3);
    player.resources.gold += bonus;
    logEvent(`Found ${bonus} gold left behind.`, 'success');
    if (rv.hexes.length === 0) {
      rv.active = false;
      logEvent(`🏆 ${rv.name} driven out! +20 XP, +10 gold!`, 'event');
      showBanner(`🏆 ${rv.name} Destroyed`, 'Their banners are struck down', '#d4af37');
      gainXP(20);
      player.resources.gold += 10;
    }
  }
}

// ── Enclave (scouting a rival's surroundings) ──
// Every hex touching a rival's territory forms its border ring. Border hexes you
// have explored (and that no rival owns) are "enclaved". More enclaved hexes =
// gold each round + attack bonus against that rival.
const ENCLAVE_GOLD_PER = 3;   // hexes per +1 gold/turn
const ENCLAVE_MAX_ATK = 5;    // attack bonus at full encirclement

function getEnclaveInfo(rvIdx) {
  const rv = rivals[rvIdx];
  if (!rv || !rv.active || rv.hexes.length === 0) return null;
  const own = new Set(rv.hexes);
  const border = new Set();
  rv.hexes.forEach(k => {
    const [q, r] = k.split(',').map(Number);
    hexNeighbors(q, r).forEach(n => {
      const nk = hexKey(n.q, n.r);
      if (!own.has(nk)) border.add(nk);
    });
  });
  let enclaved = 0;
  border.forEach(nk => {
    const h = world.get(nk);
    if (!h || !h.explored) return;
    if (h.rivalOwner != null && rivals[h.rivalOwner] && rivals[h.rivalOwner].active) return;
    enclaved++;
  });
  const total = border.size || 1;
  const ratio = Math.min(1, enclaved / total);
  const gold = Math.floor(enclaved / ENCLAVE_GOLD_PER);
  let atk = Math.floor(ratio * ENCLAVE_MAX_ATK);
  if (ratio >= 0.999) atk = ENCLAVE_MAX_ATK;
  return { border: total, enclaved, ratio, gold, atk };
}

function getTotalEnclaveGold() {
  let g = 0;
  rivals.forEach((rv, idx) => {
    if (!rv.active) return;
    const info = getEnclaveInfo(idx);
    if (info) g += info.gold;
  });
  return g;
}

function isEnclavedHex(hex) {
  if (!hex || !hex.explored) return false;
  if (hex.rivalOwner != null && rivals[hex.rivalOwner] && rivals[hex.rivalOwner].active) return false;
  return hexNeighbors(hex.q, hex.r).some(n => {
    const nh = world.get(hexKey(n.q, n.r));
    return nh && nh.rivalOwner != null && rivals[nh.rivalOwner] && rivals[nh.rivalOwner].active;
  });
}

function renderRivals() {
  const ri = document.getElementById('rival-info');
  const activeRivals = rivals.filter(rv => rv.active);
  if (activeRivals.length === 0) {
    if (rivalSpawnCount > 0 && player.turn < RIVAL_SPAWN_TURN) {
      ri.innerHTML = `<p style="color:#666">Scouts report movement on turn ${RIVAL_SPAWN_TURN}...</p>`;
    } else if (rivalSpawnCount === 0) {
      ri.innerHTML = `<p style="color:#4ecca3">A peaceful realm — no rival factions.</p>`;
    } else {
      ri.innerHTML = `<p style="color:#4ecca3">No rival threats remain! The land is yours.</p>`;
    }
    return;
  }
  ri.innerHTML = '';
  rivals.forEach((rv, idx) => {
    if (!rv.active) return;
    ensureFactionFields(rv);
    const tier = getStandingTier(rv.standing);
    const pct = (rv.standing + 100) / 2;
    const chips = [];
    if (rv.embassy) chips.push('🏛️ Embassy');
    if (rv.treaties.alliance) chips.push('🤝 Alliance');
    if (rv.treaties.nonAgg > 0) chips.push(`📜 Pact ${rv.treaties.nonAgg}t`);
    if (rv.treaties.trade > 0) chips.push(`💰 Trade ${rv.treaties.trade}t`);
    if (rv.tributeToUs > 0) chips.push(`👑 Pays ${rv.tributeToUs}g`);
    const rel = [];
    rivals.forEach((o, j) => {
      if (j === idx || !o.active) return;
      const lbl = rivalRelationLabel(idx, j);
      if (lbl) rel.push(`${lbl} ${o.icon} ${o.name}`);
    });
    const e = getEnclaveInfo(idx);
    ri.insertAdjacentHTML('beforeend', `<div class="diplo-card" style="border-left-color:${rv.color}">
      <div class="diplo-name" style="color:${rv.color}">${rv.icon} ${rv.name}</div>
      ${leaderLine(rv)}
      <div class="diplo-stat">${tier.icon} <span style="color:${tier.color}">${tier.label}</span> (${rv.standing}) · ${rv.hexes.length} hexes · Str ${rv.strength}</div>
      <div class="standing-bar"><div class="standing-fill" style="width:${pct}%;background:${tier.color}"></div></div>
      ${chips.length ? `<div>${chips.map(c => `<span class="treaty-chip">${c}</span>`).join('')}</div>` : ''}
      ${rel.length ? `<div class="diplo-stat" style="color:#9fb3c8">🌐 ${rel.join(' · ')}</div>` : ''}
      ${e ? `<div class="diplo-stat" style="color:#4ecca3">🔭 Enclave: ${e.enclaved}/${e.border} (${Math.round(e.ratio*100)}%) → +${e.gold} gold/turn, +${e.atk} ATK${e.ratio>=0.999?' — FULLY ENCLAVED!':''}</div>` : ''}
      <button class="diplo-btn" data-rival="${idx}">🕊️ Diplomacy with ${rv.name}</button>
    </div>`);
  });
  ri.querySelectorAll('.diplo-btn').forEach(btn => {
    btn.addEventListener('click', () => attemptDiplomacy(parseInt(btn.dataset.rival)));
  });
}

// ── Equipment / Inventory ──
const EQUIPMENT_SLOTS = ['weapon','armor','ring','boots','artifact'];
const EQUIPMENT_ITEMS = {
  weapon: [
    { name:'Rusty Sword', icon:'🗡', atk:1, def:0, rarity:1 },
    { name:'Iron Blade', icon:'⚔', atk:3, def:0, rarity:2 },
    { name:'Enchanted Axe', icon:'🪓', atk:5, def:0, rarity:3 },
    { name:'Flame Tongue', icon:'🔥', atk:7, def:1, rarity:4 },
    { name:'Starfall Blade', icon:'💫', atk:10, def:2, rarity:5 },
    { name:'Bone Cleaver', icon:'🦴', atk:4, def:0, rarity:2 },
    { name:'Frost Edge', icon:'❄️', atk:6, def:1, rarity:3 },
    { name:'Vorpal Sword', icon:'⚡', atk:9, def:0, rarity:4 },
    { name:'Godslayer', icon:'☄️', atk:12, def:3, rarity:5 },
    { name:'Thundermaul', icon:'🔨', atk:6, def:0, rarity:3, special:'stun', stunChance:0.2 },
    { name:'Venom Dagger', icon:'🐍', atk:4, def:0, rarity:2, special:'poison', poisonDmg:3 },
    { name:'Holy Avenger', icon:'✝️', atk:8, def:2, rarity:4, special:'holyDmg', bonusVsUndead:5 },
    { name:'Whispering Bow', icon:'🏹', atk:5, def:0, rarity:3, special:'firstStrike', bonusDmg:4 },
    { name:'Demonbane', icon:'🔱', atk:11, def:0, rarity:5, special:'execute', executeThreshold:0.25 },
    { name:'Crystal Staff', icon:'🔮', atk:7, def:1, rarity:4, special:'spellpower', spellBonus:0.5 },
    { name:'Willow Wand', icon:'🪄', atk:3, def:0, rarity:2, special:'spellpower', spellBonus:0.25 },
    { name:'Stormcaller Spear', icon:'🌩️', atk:7, def:0, rarity:4, special:'stun', stunChance:0.3 },
    { name:'Moonsilver Rapier', icon:'🌙', atk:6, def:1, rarity:3, special:'firstStrike', bonusDmg:6 },
    { name:'Serpent Fang Kris', icon:'🐉', atk:6, def:0, rarity:4, special:'poison', poisonDmg:5 },
    { name:'Sunblade', icon:'☀️', atk:9, def:1, rarity:4, special:'holyDmg', bonusVsUndead:8 },
    { name:'Reaper\'s Scythe', icon:'💀', atk:10, def:0, rarity:5, special:'execute', executeThreshold:0.35 },
    { name:'Staff of the Archmagi', icon:'🌌', atk:9, def:2, rarity:5, special:'spellpower', spellBonus:1.0 },
  ],
  armor: [
    { name:'Leather Vest', icon:'🦺', atk:0, def:1, rarity:1 },
    { name:'Chain Mail', icon:'⛓', atk:0, def:3, rarity:2 },
    { name:'Plate Armor', icon:'🛡', atk:0, def:5, rarity:3 },
    { name:'Dragon Scale', icon:'🐉', atk:1, def:7, rarity:4 },
    { name:'Mythril Plate', icon:'✨', atk:2, def:10, rarity:5 },
    { name:'Shadow Cloak', icon:'🌑', atk:1, def:2, rarity:2 },
    { name:'Runic Brigandine', icon:'🔷', atk:0, def:6, rarity:3 },
    { name:'Celestial Raiment', icon:'🌟', atk:3, def:8, rarity:5 },
    { name:'Thornmail', icon:'🌵', atk:0, def:4, rarity:3, special:'thorns', thornDmg:2 },
    { name:'Ethereal Shroud', icon:'👻', atk:0, def:3, rarity:3, special:'dodge', dodgeChance:0.15 },
    { name:'Berserker Plate', icon:'🔥', atk:4, def:2, rarity:4, special:'berserker' },
    { name:'Living Bark', icon:'🌳', atk:0, def:5, rarity:3, special:'regenArmor', hpPerTurn:2 },
    { name:'Voidplate', icon:'🕳️', atk:2, def:9, rarity:5, special:'voidshield' },
    { name:'Mage Robes', icon:'🥋', atk:1, def:2, rarity:2, special:'dodge', dodgeChance:0.1 },
    { name:'Mirror Mail', icon:'🪞', atk:0, def:5, rarity:4, special:'thorns', thornDmg:4 },
    { name:'Mistweave Cloak', icon:'🌫️', atk:1, def:4, rarity:4, special:'dodge', dodgeChance:0.25 },
    { name:'Troll Hide', icon:'🧌', atk:0, def:6, rarity:4, special:'regenArmor', hpPerTurn:4 },
    { name:'Warlord\'s Harness', icon:'🪖', atk:6, def:4, rarity:5, special:'berserker' },
  ],
  ring: [
    { name:'Copper Band', icon:'💍', atk:0, def:1, rarity:1 },
    { name:'Ring of Vigor', icon:'💍', atk:1, def:1, rarity:2, special:'vigor', bonusHp:5 },
    { name:'Signet of War', icon:'💍', atk:3, def:0, rarity:3 },
    { name:'Band of Fortune', icon:'💍', atk:1, def:1, rarity:3, special:'fortune', goldPerTurn:1 },
    { name:'Ring of Elements', icon:'💍', atk:2, def:3, rarity:4 },
    { name:'Nexus Ring', icon:'💍', atk:4, def:4, rarity:5, special:'nexus', bonusActions:1 },
    { name:'Ring of Thorns', icon:'💍', atk:2, def:0, rarity:2, special:'thorns', thornDmg:1 },
    { name:'Band of Haste', icon:'💍', atk:0, def:0, rarity:3, special:'haste', bonusActions:1 },
    { name:'Siphon Ring', icon:'💍', atk:1, def:0, rarity:3, special:'siphon', lifesteal:0.1 },
    { name:'Ring of Warding', icon:'💍', atk:0, def:3, rarity:4, special:'ward' },
    { name:'Chaos Ring', icon:'💍', atk:3, def:3, rarity:5, special:'chaos' },
    { name:'Opal of Plenty', icon:'💍', atk:0, def:2, rarity:4, special:'fortune', goldPerTurn:2 },
    { name:'Heartwood Band', icon:'💍', atk:1, def:2, rarity:3, special:'vigor', bonusHp:12 },
    { name:'Giant\'s Knuckle', icon:'💍', atk:5, def:1, rarity:4 },
    { name:'Ring of the Leviathan', icon:'💍', atk:3, def:4, rarity:5, special:'vigor', bonusHp:25 },
  ],
  boots: [
    { name:'Worn Sandals', icon:'👢', atk:0, def:0, rarity:1, special:'speed', bonusExplore:0 },
    { name:'Leather Boots', icon:'👢', atk:0, def:1, rarity:2 },
    { name:'Boots of Striding', icon:'👢', atk:0, def:1, rarity:3, special:'stride', bonusExplore:1 },
    { name:'Winged Greaves', icon:'👢', atk:1, def:2, rarity:4, special:'wings', bonusActions:1 },
    { name:'Boots of the Wanderer', icon:'👢', atk:0, def:3, rarity:4, special:'wander', revealPerTurn:1 },
    { name:'Titan Stompers', icon:'👢', atk:3, def:4, rarity:5 },
    { name:'Magma Treads', icon:'👢', atk:2, def:1, rarity:3, special:'lava' },
    { name:'Shadow Steps', icon:'👢', atk:1, def:2, rarity:3, special:'stealth' },
    { name:'Boots of Plunder', icon:'👢', atk:0, def:1, rarity:3, special:'plunder', goldPerTurn:1 },
    { name:'Temporal Boots', icon:'👢', atk:1, def:1, rarity:4, special:'temporal', bonusActions:1 },
    { name:'Slippers of Levitation', icon:'👢', atk:0, def:2, rarity:3, special:'stride', bonusExplore:1 },
    { name:'Seven-League Boots', icon:'👢', atk:1, def:2, rarity:5, special:'temporal', bonusActions:2 },
    { name:'Gilded Sabatons', icon:'👢', atk:1, def:3, rarity:4, special:'plunder', goldPerTurn:2 },
    { name:'Cartographer\'s Soles', icon:'👢', atk:0, def:2, rarity:3, special:'wander', revealPerTurn:1 },
  ],
  artifact: [
    { name:'Lucky Charm', icon:'🍀', atk:1, def:1, rarity:1, special:'luck' },
    { name:'Healing Amulet', icon:'💎', atk:0, def:0, rarity:2, special:'regen', hpPerTurn:3 },
    { name:'War Banner', icon:'🚩', atk:3, def:2, rarity:3, special:'morale' },
    { name:'Crown of Wisdom', icon:'👑', atk:0, def:0, rarity:4, special:'xpBoost', xpMod:1.5 },
    { name:'Orb of Dominion', icon:'🔮', atk:4, def:4, rarity:5, special:'power' },
    { name:'Bloodstone Pendant', icon:'🩸', atk:2, def:0, rarity:2, special:'bloodstone', lifesteal:0.05 },
    { name:'Tome of Ages', icon:'📖', atk:0, def:0, rarity:3, special:'xpBoost', xpMod:1.25 },
    { name:'Phoenix Feather', icon:'🪶', atk:0, def:0, rarity:4, special:'phoenix', reviveOnce:true },
    { name:'Infinity Shard', icon:'♾️', atk:5, def:5, rarity:5, special:'infinity' },
    { name:'Soul Lantern', icon:'🏮', atk:2, def:2, rarity:3, special:'soulCollect' },
    { name:'Dragon Heart', icon:'🐲', atk:2, def:3, rarity:4, special:'dragonHeart', hpPerTurn:5 },
    { name:"Navigator's Compass", icon:'🧭', atk:0, def:0, rarity:3, special:'navigator', bonusExplore:1 },
    { name:'Worldstone', icon:'🌍', atk:6, def:6, rarity:5, special:'worldstone' },
    { name:'Chaos Orb', icon:'🎱', atk:3, def:0, rarity:3, special:'chaosOrb' },
    { name:'Vampire Fang Amulet', icon:'🧛', atk:3, def:1, rarity:4, special:'bloodstone', lifesteal:0.12 },
    { name:'Hourglass Pendant', icon:'⌛', atk:1, def:1, rarity:4, special:'xpBoost', xpMod:1.4 },
    { name:'Unicorn Horn', icon:'🦄', atk:1, def:2, rarity:4, special:'regen', hpPerTurn:5 },
    { name:'Ember of Rebirth', icon:'🕯️', atk:2, def:2, rarity:5, special:'phoenix', reviveOnce:true },
    { name:'Sage\'s Spyglass', icon:'🔭', atk:0, def:1, rarity:2, special:'navigator', bonusExplore:1 },
    { name:'Star Map of Aeons', icon:'🗺️', atk:3, def:3, rarity:5, special:'xpBoost', xpMod:1.75 },
  ],
};

let equipment = { weapon: null, armor: null, ring: null, boots: null, artifact: null };
let equipmentBonusAtk = 0;
let equipmentBonusDef = 0;

function baseRollEquipmentDrop(minRarity) {
  const slot = EQUIPMENT_SLOTS[rng(0, EQUIPMENT_SLOTS.length - 1)];
  const pool = EQUIPMENT_ITEMS[slot];
  const eligible = pool.filter(i => i.rarity >= minRarity && i.rarity <= minRarity + 2);
  if (eligible.length === 0) return null;
  const item = eligible[rng(0, eligible.length - 1)];
  return { ...item, slot };
}

async function offerEquipment(item) {
  const current = equipment[item.slot];
  let compareText = `Found: ${item.icon} ${item.name} (ATK+${item.atk} DEF+${item.def})`;
  if (item.special === 'regen') compareText += ` +${item.hpPerTurn} HP/turn`;
  if (item.special === 'xpBoost') compareText += ` XP x${item.xpMod}`;
  if (item.special === 'fortune') compareText += ` +${item.goldPerTurn} gold/turn`;
  if (item.unique) compareText += `\n★ ONE OF A KIND: ${item.uniqueDesc}`;
  if (item.special === 'vigor') compareText += ` +${item.bonusHp} max HP`;
  if (item.special === 'stride' || item.special === 'wings') compareText += ` +movement`;
  if (item.special === 'wander') compareText += ` reveals nearby`;
  if (item.special === 'nexus') compareText += ` +1 action`;
  if (item.special === 'phoenix') compareText += ` revive once on death`;
  if (item.special === 'bloodstone') compareText += ` ${Math.round(item.lifesteal*100)}% lifesteal`;
  if (item.special === 'stun') compareText += ` ${Math.round(item.stunChance*100)}% stun`;
  if (item.special === 'poison') compareText += ` +${item.poisonDmg} poison/rnd`;
  if (item.special === 'firstStrike') compareText += ` +${item.bonusDmg} first strike`;
  if (item.special === 'execute') compareText += ` execute <${Math.round(item.executeThreshold*100)}%`;
  if (item.special === 'spellpower') compareText += ` +${Math.round(item.spellBonus*100)}% spell dmg`;
  if (item.special === 'thorns') compareText += ` ${item.thornDmg} thorns`;
  if (item.special === 'dodge') compareText += ` ${Math.round(item.dodgeChance*100)}% dodge`;
  if (item.special === 'berserker') compareText += ` +5 ATK when low HP`;
  if (item.special === 'regenArmor' || item.special === 'dragonHeart') compareText += ` +${item.hpPerTurn} HP/turn`;
  if (item.special === 'voidshield') compareText += ` block first hit`;
  if (item.special === 'haste' || item.special === 'temporal') compareText += ` +${item.bonusActions} action/turn`;
  if (item.special === 'siphon') compareText += ` ${Math.round(item.lifesteal*100)}% lifesteal`;
  if (item.special === 'ward') compareText += ` -2 enemy dmg`;
  if (item.special === 'chaos') compareText += ` random combat bonus`;
  if (item.special === 'stealth') compareText += ` 20% avoid combat`;
  if (item.special === 'plunder') compareText += ` +${item.goldPerTurn} gold/turn`;
  if (item.special === 'soulCollect') compareText += ` +1 ATK/10 kills`;
  if (item.special === 'worldstone') compareText += ` +ATK/DEF per prestige`;
  if (item.special === 'navigator') compareText += ` +${item.bonusExplore} explore radius`;
  if (item.special?.startsWith('joke_')) compareText += `\n⚠️ JOKE ITEM: ${item.desc}`;
  if (current) {
    compareText += `\n\nCurrently equipped: ${current.icon} ${current.name} (ATK+${current.atk} DEF+${current.def})`;
  } else {
    compareText += `\n\nSlot: ${item.slot} (empty)`;
  }
  const choice = await showModal(`🎁 Equipment Found!`, compareText, ['Equip', 'Discard (+1 gold)']);
  if (choice === 0) {
    equipItem(item);
  } else {
    player.resources.gold++;
    logEvent(`Scrapped ${item.name} for 1 gold.`, 'info');
  }
}

function equipItem(item) {
  const oldItem = equipment[item.slot];
  if (oldItem?.special === 'joke_truths') { player.maxHp += 50; player.hp = Math.min(player.hp, player.maxHp); }
  if (oldItem?.special === 'joke_monday') { }
  unequipSlot(item.slot);
  equipment[item.slot] = item;
  if (item.special === 'joke_truths') { player.maxHp = Math.max(10, player.maxHp - 50); player.hp = Math.min(player.hp, player.maxHp); logEvent(`⚔️ The truth hurts! -50 max HP!`, 'danger'); }
  recalcEquipmentBonuses();
  logEvent(`Equipped ${item.icon} ${item.name} (ATK+${item.atk} DEF+${item.def}).`, 'success');
}

function unequipSlot(slot) {
  const old = equipment[slot];
  if (old) {
    player.atk -= old.atk;
    player.def -= old.def;
  }
}

function recalcEquipmentBonuses() {
  equipmentBonusAtk = 0;
  equipmentBonusDef = 0;
  EQUIPMENT_SLOTS.forEach(slot => {
    const item = equipment[slot];
    if (item) {
      equipmentBonusAtk += item.atk;
      equipmentBonusDef += item.def;
    }
  });
  player.atk = getBaseAtk() + equipmentBonusAtk;
  player.def = getBaseDef() + equipmentBonusDef;
}

function getEquipSpecial(key) {
  return EQUIPMENT_SLOTS.some(s => equipment[s]?.special === key);
}
function getEquipItem(key) {
  for (const s of EQUIPMENT_SLOTS) { if (equipment[s]?.special === key) return equipment[s]; }
  return null;
}

function getLegacyBonus(type) {
  return legacyVault.filter(a => a.bonus === type).reduce((s, a) => s + a.value, 0);
}

function baseGetBaseAtk() {
  const cls = getHeroClass();
  let base = 4 + (player.level - 1) + prestigeBonuses.atkMod;
  if (researchedTechs.has('warfare')) base += 3;
  if (cls) base += cls.bonusAtk;
  if (heroClass === 'necro' && skeletonAllies > 0) base += Math.min(skeletonAllies * 2, 10);
  companions.forEach(c => { if (c.bonus === 'atk') base += c.value; });
  if (spellBuffs.blessTurns > 0) base += spellBuffs.blessAtk;
  if (craftBuffs.atkTurns > 0) base += craftBuffs.atkVal;
  base += getLegacyBonus('atk');
  base += player.bonusAtk;
  base += getTalentBonus('atk');
  base += getTraitBonus('atk') - getTraitPenalty('atk');
  let altarCount = 0;
  world.forEach(hex => { if (hex.building === 'blood_altar') altarCount++; });
  if (altarCount > 0) base += altarCount * 3;
  const ilRewards = getRepRewards('iron_legion');
  if (ilRewards.atkBonus) base += ilRewards.atkBonus;
  if (equipment.artifact?.special === 'worldstone') base += prestigeLevel;
  if (equipment.artifact?.special === 'soulCollect') base += Math.floor(player.totalKills / 10);
  if (equipment.armor?.special === 'berserker' && player.hp < player.maxHp * 0.5) base += 5;
  return base;
}

function getBaseDef() {
  const cls = getHeroClass();
  let base = 1 + (player.level - 1) + prestigeBonuses.defMod;
  if (researchedTechs.has('fortification')) base += 3;
  if (player.fortifyTurns > 0) base += 5;
  if (cls) base += cls.bonusDef;
  if (currentWeather.effect === 'rain') base -= 1;
  companions.forEach(c => { if (c.bonus === 'def') base += c.value; });
  if (spellBuffs.barrierTurns > 0) base += spellBuffs.barrierDef;
  if (spellBuffs.blessTurns > 0) base += spellBuffs.blessDef;
  if (craftBuffs.defTurns > 0) base += craftBuffs.defVal;
  base += getLegacyBonus('def');
  base += player.bonusDef;
  base += getTalentBonus('def');
  base += getTraitBonus('def') - getTraitPenalty('def');
  let sigTowerCount = 0;
  world.forEach(hex => { if (hex.building === 'signal_tower') sigTowerCount++; });
  if (sigTowerCount > 0) base += sigTowerCount * 2;
  const ilRewardsD = getRepRewards('iron_legion');
  if (ilRewardsD.defBonus) base += ilRewardsD.defBonus;
  if (equipment.artifact?.special === 'worldstone') base += prestigeLevel;
  let lighthouseCount = 0;
  world.forEach(hex => { if (hex.building === 'lighthouse') lighthouseCount++; });
  const playerTerrain = world.get(hexKey(playerPos.q, playerPos.r))?.terrain;
  if (lighthouseCount > 0 && (playerTerrain === 'coast' || playerTerrain === 'ocean')) base += lighthouseCount * 2;
  return base;
}

function renderEquipment() {
  const eg = document.getElementById('equipment-grid');
  eg.innerHTML = '';
  EQUIPMENT_SLOTS.forEach(slot => {
    const item = equipment[slot];
    if (item) {
      let special = '';
      if (item.special==='regen') special = ` +${item.hpPerTurn}HP/t`;
      if (item.special==='xpBoost') special = ` XPx${item.xpMod}`;
      if (item.special==='fortune') special = ` +${item.goldPerTurn}g/t`;
      if (item.special==='vigor') special = ` +${item.bonusHp}HP`;
      if (item.special==='nexus') special = ` +1 act`;
      if (item.special==='wander') special = ` reveal`;
      if (item.special==='phoenix') special = item.reviveOnce ? ` revive✓` : ` used`;
      if (item.special==='bloodstone') special = ` steal`;
      eg.insertAdjacentHTML('beforeend', `<div class="equip-slot"><div class="slot-label">${slot}</div><div class="slot-item">${item.icon} ${item.name}</div><div class="slot-stat">ATK+${item.atk} DEF+${item.def}${special}</div></div>`);
    } else {
      eg.insertAdjacentHTML('beforeend', `<div class="equip-slot"><div class="slot-label">${slot}</div><div class="equip-empty">— empty —</div></div>`);
    }
  });
}

// ── Biome-Specific Encounters ──
const BIOME_EVENTS = {
  coast: [
    { type:'combat', name:'Sea Serpent', text:'A massive serpent rises from the shallows!', enemy:'Sea Serpent', hp:18, atk:6, xp:12, loot:{gold:3, fish:3} },
    { type:'loot', name:'Shipwreck', text:'A wrecked vessel has washed ashore — its cargo intact!', loot:{gold:4, wood:3} },
    { type:'choice', name:'Stranded Sailor', text:'A sailor clings to driftwood, begging for help.', choices:[
      {label:'Rescue (+XP, ally)', cost:{}, reward:{xp:8, heal:5}},
      {label:'Loot their pack', cost:{}, reward:{gold:2, fish:2}},
      {label:'Sail on', cost:{}, reward:{}},
    ]},
  ],
  desert: [
    { type:'combat', name:'Sand Wyrm', text:'The ground trembles — a wyrm bursts forth!', enemy:'Sand Wyrm', hp:22, atk:7, xp:15, loot:{gold:4, ore:2} },
    { type:'choice', name:'Sandstorm', text:'A wall of sand races toward you!', choices:[
      {label:'Take shelter (lose 1 action)', cost:{}, reward:{action:-1}},
      {label:'Push through (take damage)', cost:{}, reward:{damage:rng(4,8)}},
      {label:'Retreat', cost:{}, reward:{}},
    ]},
    { type:'loot', name:'Desert Oasis', text:'A hidden oasis! Fresh water and date palms.', loot:{heal:15, grain:2} },
  ],
  swamp: [
    { type:'combat', name:'Bog Horror', text:'Something vast stirs in the murky depths...', enemy:'Bog Horror', hp:20, atk:5, xp:11, loot:{gold:2} },
    { type:'choice', name:'Witch\'s Hut', text:'A crooked hut sits on stilts above the mire. Smoke curls from the chimney.', choices:[
      {label:'Enter (potion: +15 HP)', cost:{gold:2}, reward:{heal:15}},
      {label:'Enter (elixir: +10 XP)', cost:{gold:2}, reward:{xp:10}},
      {label:'Leave quickly', cost:{}, reward:{}},
    ]},
    { type:'loot', name:'Sunken Treasure', text:'Something glints beneath the brackish water.', loot:{gold:3, ore:1} },
  ],
  mountain: [
    { type:'combat', name:'Rock Golem', text:'Boulders assemble into a towering golem!', enemy:'Rock Golem', hp:28, atk:8, xp:18, loot:{stone:5, ore:3} },
    { type:'loot', name:'Dwarven Cache', text:'A hidden dwarven storage vault, still stocked!', loot:{ore:4, stone:3, gold:2} },
    { type:'choice', name:'Mountain Pass', text:'A narrow pass offers a shortcut — but it looks treacherous.', choices:[
      {label:'Risk it (reveal 3 hexes)', cost:{}, reward:{reveal:3, damage:rng(0,5)}},
      {label:'Mine the walls', cost:{}, reward:{stone:3, ore:2}},
      {label:'Turn back', cost:{}, reward:{}},
    ]},
  ],
  forest: [
    { type:'combat', name:'Dire Bear', text:'An enormous bear rears up, roaring!', enemy:'Dire Bear', hp:24, atk:7, xp:14, loot:{gold:2, grain:2} },
    { type:'loot', name:'Fairy Ring', text:'Mushrooms glow in a perfect circle. Magic lingers here.', loot:{xp:12, heal:8} },
    { type:'choice', name:'Elven Outpost', text:'Wood elves observe you from the canopy.', choices:[
      {label:'Trade (2 gold)', cost:{gold:2}, reward:{wood:5, grain:3}},
      {label:'Ask for blessing', cost:{}, reward:{xp:6, heal:5}},
      {label:'Move quietly', cost:{}, reward:{}},
    ]},
  ],
  ruins: [
    { type:'combat', name:'Lich King', text:'An ancient lich rises, crown still upon its brow!', enemy:'Lich King', hp:30, atk:9, xp:25, loot:{gold:8, ore:3} },
    { type:'loot', name:'Vault of Ages', text:'Behind a crumbling wall — an ancient treasury!', loot:{gold:6, xp:15} },
  ],
};

function getBiomeEvent(terrain) {
  const pool = BIOME_EVENTS[terrain];
  if (!pool || pool.length === 0) return null;
  if (rand() < 0.4) return pool[rng(0, pool.length - 1)];
  return null;
}

// ── Building Upgrades ──
const UPGRADE_PATHS = {
  camp: [
    { to:'village',  cost:{wood:3,stone:2,grain:2}, desc:'Village: +2 res/turn, +5 HP' },
    { to:'outpost',  cost:{wood:3,ore:2,stone:1},   desc:'Outpost: +1 res/turn, +1 action' },
  ],
  village: [
    { to:'fortress',  cost:{stone:4,ore:3,wood:2},  desc:'Fortress: +3 res/turn, +10 HP' },
    { to:'trade_hub', cost:{gold:4,wood:3,grain:2},  desc:'Trade Hub: +3 gold/adj, free trades' },
    { to:'academy',   cost:{gold:3,stone:3,ore:2},  desc:'Academy: +4 XP/turn, +10% XP' },
  ],
  market: [
    { to:'bazaar',    cost:{gold:5,wood:3,grain:3}, desc:'Grand Bazaar: +2 gold/adj, -1 trade' },
    { to:'auction',   cost:{gold:6,ore:3},           desc:'Auction House: +2 gold/adj, sell equip' },
    { to:'smuggler',  cost:{gold:4,wood:3},           desc:'Smuggler Den: +4 gold/turn (risky!)' },
  ],
  shrine: [
    { to:'temple',      cost:{stone:5,gold:5,ore:3}, desc:'Temple: heal 10/turn, +5 XP, +companion' },
    { to:'oracle',      cost:{gold:6,stone:4},        desc:'Oracle: reveal 3-hex/turn, -1 spell CD' },
    { to:'blood_altar', cost:{ore:4,gold:3},           desc:'Blood Altar: +3 ATK, -1 HP/turn' },
  ],
  watchtower: [
    { to:'observatory',  cost:{stone:4,ore:4,gold:3}, desc:'Observatory: 4-hex reveal, +10% XP' },
    { to:'signal_tower', cost:{stone:3,ore:3,gold:2}, desc:'Signal Tower: raid warnings, +2 DEF' },
    { to:'scout_post',   cost:{wood:3,ore:2,gold:2},  desc:'Scout Post: +2 explore radius, autoscout' },
  ],
  docks: [
    { to:'fishing_village', cost:{wood:4,grain:3,gold:2}, desc:'Fishing Village: +4 fish, +2 gold/adj water, +5 HP' },
    { to:'harbor',          cost:{wood:5,stone:4,ore:3},  desc:'Harbor: +3 fish, +3 gold/adj water, ocean travel, +1 action' },
    { to:'lighthouse',      cost:{stone:4,gold:3},        desc:'Lighthouse: +2 fish, reveal 3-hex, +2 DEF coastal' },
  ],
};

function canUpgradeHex(hex) {
  if (!hex || !hex.building) return null;
  const paths = UPGRADE_PATHS[hex.building];
  if (!paths) return null;
  const options = paths.map(p => ({ path:p, cost:getDiscountedCost(p.cost), canAfford:canAfford(getDiscountedCost(p.cost)) }));
  const anyAffordable = options.some(o => o.canAfford);
  return { options, anyAffordable };
}

async function upgradeBuilding() {
  if (!selectedHex || player.actions <= 0) return;
  const info = canUpgradeHex(selectedHex);
  if (!info || !info.anyAffordable) return;
  const labels = info.options.map(o => {
    const costStr = Object.entries(o.cost).map(([r,a]) => `${RESOURCES[r]?.icon||''}${a}`).join(' ');
    return `${o.path.desc} [${costStr}]${o.canAfford?'':' (can\'t afford)'}`;
  });
  labels.push('Cancel');
  const pick = await showModal('🏗️ Specialize Building', `Choose an upgrade path for ${BUILDINGS[selectedHex.building].icon} ${BUILDINGS[selectedHex.building].name}:`, labels);
  if (pick >= info.options.length) return;
  const chosen = info.options[pick];
  if (!chosen.canAfford) { logEvent('Cannot afford this upgrade!', 'danger'); return; }
  const oldB = BUILDINGS[selectedHex.building];
  payCost(chosen.cost);
  if (oldB.maxHpBonus) { player.maxHp -= oldB.maxHpBonus; player.hp = Math.min(player.hp, player.maxHp); }
  selectedHex.building = chosen.path.to;
  const newB = BUILDINGS[chosen.path.to];
  if (newB.maxHpBonus) { player.maxHp += newB.maxHpBonus; player.hp += newB.maxHpBonus; }
  player.actions--;
  player.totalBuilt++;
  logEvent(`Upgraded to ${newB.icon} ${newB.name} at (${selectedHex.q},${selectedHex.r}).`, 'success');
  checkQuestProgress('build', chosen.path.to);
  checkAchievements();
  render();
}

// ── Population & Food System ──
function getPopulation() {
  let pop = 0;
  world.forEach(hex => {
    if (!hex.building) return;
    const b = hex.building;
    if (b === 'camp') pop += 1;
    else if (b === 'village') pop += 3;
    else if (b === 'fortress') pop += 5;
    else if (b === 'market') pop += 2;
    else if (b === 'shrine') pop += 1;
  });
  return pop;
}

function getMaxPopulation() {
  let max = 5;
  world.forEach(hex => {
    if (!hex.building) return;
    if (hex.building === 'village') max += 5;
    else if (hex.building === 'fortress') max += 10;
  });
  return max;
}

function getFoodUpkeep() {
  return Math.floor(getPopulation() * 0.5);
}

function getFoodProduction() {
  let food = 0;
  world.forEach(hex => {
    if (!hex.building) return;
    const t = TERRAIN[hex.terrain];
    if (t.resource === 'grain' && BUILDINGS[hex.building].gather) food += BUILDINGS[hex.building].gather;
    if (t.resource === 'fish' && BUILDINGS[hex.building].gather) food += BUILDINGS[hex.building].gather;
  });
  return food;
}

function tickPopulation() {
  const upkeep = getFoodUpkeep();
  const production = getFoodProduction();
  const surplus = production - upkeep;
  if (surplus < 0) {
    const deficit = Math.abs(surplus);
    const grainLoss = Math.min(player.resources.grain, deficit);
    player.resources.grain -= grainLoss;
    const remaining = deficit - grainLoss;
    if (remaining > 0) {
      const fishLoss = Math.min(player.resources.fish, remaining);
      player.resources.fish -= fishLoss;
      if (remaining > fishLoss) {
        logEvent(`Famine! Not enough food. Morale drops. -${remaining - fishLoss} HP.`, 'danger');
        player.hp -= (remaining - fishLoss);
        checkDeath();
      }
    }
    logEvent(`Food upkeep: ${upkeep} needed, ${production} produced. Deficit: ${deficit}.`, 'danger');
  }
}

function renderPopulation() {
  const pop = getPopulation();
  const maxPop = getMaxPopulation();
  const upkeep = getFoodUpkeep();
  const production = getFoodProduction();
  document.getElementById('pop-text').textContent = `${pop}/${maxPop}`;
  document.getElementById('pop-bar').style.width = `${maxPop > 0 ? Math.min(100, pop/maxPop*100) : 0}%`;
  const surplus = production - upkeep;
  const foodEl = document.getElementById('food-text');
  const foodBar = document.getElementById('food-bar');
  if (surplus >= 0) {
    foodEl.textContent = `+${surplus}`;
    foodBar.style.width = '100%';
    foodBar.style.background = 'linear-gradient(90deg,#66bb6a,#43a047)';
  } else {
    foodEl.textContent = `${surplus}`;
    foodBar.style.width = `${Math.max(10, (1 + surplus/5) * 100)}%`;
    foodBar.style.background = 'linear-gradient(90deg,#e53935,#ff5252)';
  }
}

// ── Sound Effects (Web Audio API) ──
let soundEnabled = true;
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}
function playTone(freq, duration, type, vol) {
  if (!soundEnabled) return;
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol || 0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + duration);
  } catch(e) {}
}
function sfxExplore() { playTone(440, 0.15, 'sine', 0.12); setTimeout(() => playTone(660, 0.15, 'sine', 0.1), 80); }
function baseSfxCombatHit() { playTone(200, 0.12, 'sawtooth', 0.15); }
function baseSfxCombatWin() { playTone(523, 0.12, 'square', 0.1); setTimeout(() => playTone(659, 0.12, 'square', 0.1), 100); setTimeout(() => playTone(784, 0.2, 'square', 0.1), 200); }
function sfxBuild() { playTone(330, 0.1, 'triangle', 0.12); setTimeout(() => playTone(440, 0.15, 'triangle', 0.12), 80); }
function baseSfxLevelUp() { [523,659,784,1047].forEach((f,i) => setTimeout(() => playTone(f, 0.15, 'sine', 0.12), i * 100)); }
function baseSfxError() { playTone(150, 0.2, 'sawtooth', 0.1); }

// ── Day/Night Cycle ──
function isNight(turn) { return Math.floor((turn - 1) / 2) % 2 === 1; }
function getDayNightLabel(turn) { return isNight(turn) ? '🌙 Night' : '☀️ Day'; }
function getNightCombatBonus() { return isNight(player.turn) ? 1 : 0; }
function getNightXPMod() { return isNight(player.turn) ? 1.5 : 1.0; }

// ── Road System ──
const ROAD_COST = { wood: 2, stone: 1 };
function canBuildRoad(hex) {
  if (!hex || !hex.explored || hex.building || hex.road || hex.rivalOwner != null) return false;
  if (player.actions <= 0) return false;
  return player.resources.wood >= ROAD_COST.wood && player.resources.stone >= ROAD_COST.stone;
}
function baseBuildRoad(hex) {
  if (!canBuildRoad(hex)) return;
  player.resources.wood -= ROAD_COST.wood;
  player.resources.stone -= ROAD_COST.stone;
  player.actions--;
  hex.road = true;
  sfxBuild();
  logEvent(`Built road at (${hex.q},${hex.r}).`, 'success');
  render();
}
function getRoadGold() {
  let gold = 0;
  world.forEach(hex => {
    if (!hex.road) return;
    const adj = hexNeighbors(hex.q, hex.r).filter(n => {
      const nh = world.get(hexKey(n.q, n.r));
      return nh && (nh.road || nh.building);
    }).length;
    if (adj > 0) gold += adj;
  });
  return gold;
}

// ── Landmark System ──
async function triggerLandmark(hex) {
  if (!hex.landmark || hex.landmarkDone) return;
  hex.landmarkDone = true;
  const lm = hex.landmark;
  landmarksFound.add(lm.name);
  sfxLevelUp();

  if (lm.effect === 'exploreRadius') {
    techBonuses.exploreRadius++;
    await showModal(`${lm.icon} ${lm.name}`, `${lm.desc}\nYour explore radius is now ${techBonuses.exploreRadius}!`, ['Amazing!']);
    logEvent(`${lm.icon} ${lm.name}: permanent +1 explore radius!`, 'event');
  } else if (lm.effect === 'crystalLoot') {
    player.resources.ore += 2; player.resources.gold += 2;
    await showModal(`${lm.icon} ${lm.name}`, `${lm.desc}`, ['Collect']);
    logEvent(`${lm.icon} ${lm.name}: +2 ore, +2 gold!`, 'success');
  } else if (lm.effect === 'dragonFight') {
    await showModal(`${lm.icon} ${lm.name}`, 'A massive dragon guards this lair! Prepare for battle!', ['Enter']);
    await runCombat({ name:'Dragon\'s Lair', text:'The dragon awakens with a terrible roar!', enemy:'Elder Dragon', hp:45, atk:10, xp:40, loot:{gold:10,ore:5} });
  } else if (lm.effect === 'sacredGrove') {
    player.maxHp += 5; player.hp = player.maxHp;
    recalcEquipmentBonuses();
    await showModal(`${lm.icon} ${lm.name}`, `${lm.desc}`, ['Receive Blessing']);
    logEvent(`${lm.icon} ${lm.name}: +5 max HP and fully healed!`, 'success');
  } else if (lm.effect === 'obelisk') {
    gainXP(15);
    await showModal(`${lm.icon} ${lm.name}`, `${lm.desc}\nAncient knowledge flows through you.`, ['Accept']);
    logEvent(`${lm.icon} ${lm.name}: +15 XP!`, 'success');
  }
}

// ── Dungeon System ──
async function runDungeon(hex) {
  const depth = Math.min(5, Math.floor(player.level / 2) + 1);
  const numRooms = rng(4, 3 + depth);
  const rooms = [];
  const combatRooms = DUNGEON_ROOMS.filter(r => r.type === 'combat');
  const specialRooms = DUNGEON_ROOMS.filter(r => r.type !== 'combat');
  for (let i = 0; i < numRooms; i++) {
    if (i > 0 && rand() < 0.35 && specialRooms.length > 0) {
      rooms.push(specialRooms[rng(0, specialRooms.length - 1)]);
    } else {
      rooms.push(combatRooms[rng(0, combatRooms.length - 1)]);
    }
  }
  const boss = DUNGEON_BOSSES[rng(0, DUNGEON_BOSSES.length - 1)];
  let dungeonBuffAtk = 0, dungeonBuffDef = 0;

  const enter = await showModal('🏚 Dungeon Discovered!',
    `A dark entrance leads underground...\nDepth: ${numRooms} rooms + boss chamber\nDifficulty scales with your level.\n\n⚠ You can flee between rooms, but lose all dungeon loot.`,
    ['Enter Dungeon', 'Leave']);
  if (enter === 1) { logEvent('Wisely avoided the dungeon.', 'info'); return; }

  let dungeonGold = 0, dungeonXp = 0, roomsCleared = 0;

  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i];
    const lvScale = player.level - 1;
    const roomHeader = `⬛ Room ${i+1}/${numRooms}: ${room.name}`;

    if (room.type === 'combat') {
      const scaledHp = room.hp + Math.floor(lvScale * 1.5);
      const scaledAtk = room.atk + Math.floor(lvScale * 0.3);
      await showModal(roomHeader, `${room.enemy} blocks your path!\nHP: ${scaledHp}, ATK: ${scaledAtk}${dungeonBuffAtk > 0 ? `\n\n🗡️ Dungeon buff: +${dungeonBuffAtk} ATK, +${dungeonBuffDef} DEF` : ''}`, ['Fight!']);
      sfxCombatHit();
      const oldAtk = player.atk, oldDef = player.def;
      player.atk += dungeonBuffAtk; player.def += dungeonBuffDef;
      await runCombat({
        name: room.name, text: `The ${room.enemy} attacks in the ${room.name}!`,
        enemy: room.enemy, hp: scaledHp, atk: scaledAtk,
        xp: room.xp + (currentWeather.effect === 'snow' ? room.xp : 0),
        loot: currentWeather.effect === 'snow' ? Object.fromEntries(Object.entries(room.loot).map(([k,v]) => [k, v*2])) : room.loot,
      });
      player.atk = oldAtk; player.def = oldDef;
      if (player.hp <= 0) { logEvent('Fell in the dungeon depths...', 'danger'); return; }

    } else if (room.type === 'rest') {
      const healAmt = Math.floor(player.maxHp * room.healPct);
      const choice = await showModal(roomHeader, `${room.desc}\n\nHeal ${healAmt} HP? (Current: ${player.hp}/${player.maxHp})`, ['Rest (+' + healAmt + ' HP)', 'Press On (+2 dungeon ATK)']);
      if (choice === 0) { player.hp = Math.min(player.maxHp, player.hp + healAmt); logEvent(`🏕️ Rested: +${healAmt} HP`, 'success'); }
      else { dungeonBuffAtk += 2; logEvent(`🗡️ Pressed on: +2 dungeon ATK (total +${dungeonBuffAtk})`, 'event'); }

    } else if (room.type === 'treasure') {
      const lootMult = hasTraitFlag('doubleLoot') ? 2 : 1;
      const choice = await showModal(roomHeader, `${room.desc}\n\nLoot: ${Object.entries(room.loot).map(([k,v])=>`${v*lootMult} ${k}`).join(', ')}`, ['Grab Everything', 'Search Carefully (risk trap for 2x)']);
      if (choice === 0) {
        const rl = {}; Object.entries(room.loot).forEach(([k,v]) => rl[k] = v * lootMult);
        giveResources(rl);
        logEvent(`💰 Treasure: ${Object.entries(rl).map(([r,a])=>`${a} ${r}`).join(', ')}`, 'success');
      } else {
        if (rand() < 0.4) {
          const dmg = rng(5, 10);
          player.hp -= dmg;
          logEvent(`💥 Trap! Took ${dmg} damage!`, 'danger');
          checkDeath();
          if (player.hp <= 0) return;
        }
        const rl = {}; Object.entries(room.loot).forEach(([k,v]) => rl[k] = v * lootMult * 2);
        giveResources(rl);
        logEvent(`💰 Careful search: ${Object.entries(rl).map(([r,a])=>`${a} ${r}`).join(', ')}`, 'success');
      }

    } else if (room.type === 'puzzle') {
      const stat = rand() < 0.5 ? 'INT' : 'WIS';
      const diff = rng(8, 14);
      const roll = d20();
      const bonus = heroClass === 'mage' || heroClass === 'archmage' ? 4 : (heroClass === 'rogue' ? 2 : 0);
      const choice = await showModal(roomHeader, `${room.desc}\n\nRequires: ${stat} check (d20+${bonus} vs DC ${diff})\nOr brute force it (take ${room.failDmg} damage).`, ['Attempt Puzzle', 'Brute Force']);
      if (choice === 0) {
        if (roll + bonus >= diff) {
          gainXP(room.successXp);
          dungeonBuffDef += 2;
          logEvent(`🧩 Solved! +${room.successXp} XP, +2 dungeon DEF (rolled ${roll}+${bonus})`, 'success');
        } else {
          player.hp -= room.failDmg;
          logEvent(`🧩 Failed! Took ${room.failDmg} damage (rolled ${roll}+${bonus} vs DC ${diff})`, 'danger');
          checkDeath();
          if (player.hp <= 0) return;
        }
      } else {
        player.hp -= room.failDmg;
        logEvent(`💪 Brute forced: -${room.failDmg} HP`, 'danger');
        checkDeath();
        if (player.hp <= 0) return;
      }

    } else if (room.type === 'shop') {
      const healCost = Math.max(2, 5 - Math.floor(player.level / 3));
      const buffCost = Math.max(3, 8 - player.level);
      const shopText = `${room.desc}\n\n1. Healing Potion: ${healCost} gold (heal 25 HP)\n2. Dungeon Scroll: ${buffCost} gold (+5 ATK this dungeon)\n3. Leave`;
      const choice = await showModal(roomHeader, shopText, ['Buy Potion (' + healCost + 'g)', 'Buy Scroll (' + buffCost + 'g)', 'Leave']);
      if (choice === 0 && player.resources.gold >= healCost) {
        player.resources.gold -= healCost;
        player.hp = Math.min(player.maxHp, player.hp + 25);
        logEvent(`🧪 Bought potion: +25 HP`, 'success');
      } else if (choice === 1 && player.resources.gold >= buffCost) {
        player.resources.gold -= buffCost;
        dungeonBuffAtk += 5;
        logEvent(`📜 Bought scroll: +5 dungeon ATK (total +${dungeonBuffAtk})`, 'event');
      }

    } else if (room.type === 'fork') {
      const choice = await showModal(roomHeader, `${room.desc}\n\nLeft: Guaranteed combat, better loot\nRight: Guaranteed treasure, smaller haul`, ['Left (Combat)', 'Right (Treasure)']);
      if (choice === 0) {
        const foe = combatRooms[rng(0, combatRooms.length - 1)];
        const hp = foe.hp + lvScale * 2 + 5;
        const atk = foe.atk + Math.floor(lvScale * 0.5) + 2;
        const loot = {}; Object.entries(foe.loot).forEach(([k,v]) => loot[k] = v * 3);
        loot.gold = (loot.gold || 0) + 5;
        player.atk += dungeonBuffAtk; player.def += dungeonBuffDef;
        await runCombat({ name:'Fork: '+foe.name, text:`An elite ${foe.enemy} guards this path!`, enemy:foe.enemy, hp, atk, xp:foe.xp*2, loot });
        player.atk -= dungeonBuffAtk; player.def -= dungeonBuffDef;
        if (player.hp <= 0) return;
      } else {
        const g = rng(3, 6);
        giveResources({gold:g});
        logEvent(`💰 Found ${g} gold on the safe path.`, 'success');
      }
    }

    roomsCleared++;
    if (i < rooms.length - 1 && room.type !== 'fork') {
      const flee = await showModal('🚪 Passage', `Room ${i+1} cleared! ${rooms.length - i - 1} rooms + boss remain.\nHP: ${player.hp}/${player.maxHp}`, ['Continue Deeper', 'Escape Dungeon']);
      if (flee === 1) { logEvent(`Escaped dungeon after ${roomsCleared} rooms.`, 'info'); return; }
    }
  }

  const bossHp = boss.hp + player.level * 3;
  const bossAtk = boss.atk + Math.floor(player.level * 0.5);
  await showModal('⚠ Boss Chamber!', `${boss.name} rises before you!\nHP: ${bossHp}, ATK: ${bossAtk}${boss.phase2 ? '\n\n⚠ This boss has a SECOND PHASE!' : ''}${boss.isJoke ? '\n\n🐀 ...wait, seriously?' : ''}`, ['Fight the Boss!']);
  const oldAtk = player.atk, oldDef = player.def;
  player.atk += dungeonBuffAtk; player.def += dungeonBuffDef;
  await runCombat({
    name: 'Boss: ' + boss.name, text: `The ${boss.name} unleashes its fury!`,
    enemy: boss.name, hp: bossHp, atk: bossAtk, xp: boss.xp, loot: boss.loot,
  });
  player.atk = oldAtk; player.def = oldDef;
  if (player.hp <= 0) { logEvent('Fell to the dungeon boss...', 'danger'); return; }

  if (boss.phase2) {
    const p2 = boss.phase2;
    const p2Hp = p2.hp + player.level * 2;
    const p2Atk = p2.atk + Math.floor(player.level * 0.3);
    await showModal('💀 PHASE 2!', `${p2.name} emerges from the rubble!\nHP: ${p2Hp}, ATK: ${p2Atk}\n\n"YOU CANNOT DESTROY ME!"`, ['Fight On!']);
    player.atk += dungeonBuffAtk; player.def += dungeonBuffDef;
    await runCombat({
      name: 'Boss Phase 2: ' + p2.name, text: `${p2.name} attacks with renewed fury!`,
      enemy: p2.name, hp: p2Hp, atk: p2Atk, xp: p2.xp || boss.xp,
      loot: p2.loot || {},
    });
    player.atk = oldAtk; player.def = oldDef;
    if (player.hp <= 0) { logEvent('Fell to the boss\'s second form...', 'danger'); return; }
  }

  gameStats.totalDungeonsCleared++;
  logEvent(`🏆 Cleared dungeon! Defeated ${boss.name}!`, 'event');
  const minRarity = Math.max(2, Math.min(4, Math.floor(player.level / 2) + 1));
  const drop = rollEquipmentDrop(minRarity);
  if (drop) await offerEquipment(drop);
  if (rand() < 0.02) {
    const joke = JOKE_ITEMS[rng(0, JOKE_ITEMS.length - 1)];
    await offerEquipment({...joke});
    logEvent(`🃏 The dungeon rewards your bravery with something... unusual.`, 'event');
  }
  if (rand() < 0.03) {
    const champ = CHAMPION_POOL.filter(c => !companions.some(x => x.id === c.id));
    if (champ.length > 0) {
      const c = champ[rng(0, champ.length - 1)];
      logEvent(`⭐ A legendary figure emerges from the defeated boss's prison!`, 'event');
      await offerCompanion(c);
    }
  }
}

// ── Hero Class Selection ──
async function selectHeroClass() {
  const allClasses = [...Object.entries(HERO_CLASSES)];
  const prestigeAvail = Object.entries(PRESTIGE_CLASSES).filter(([k, c]) => prestigeLevel >= c.requires);
  if (prestigeAvail.length > 0) {
    allClasses.push(['__divider__', { name:'── Prestige Classes ──', icon:'⭐', desc:'(requires prestige)', bonusHp:0, bonusAtk:0, bonusDef:0 }]);
    allClasses.push(...prestigeAvail);
  }
  const labels = allClasses.map(([k, c]) => k === '__divider__' ? `${c.icon} ${c.name}` : `${c.icon} ${c.name} — ${c.desc}`);
  let choice;
  do {
    choice = await showModal('⚔ Choose Your Class', prestigeLevel > 0 ? 'Prestige classes unlocked!' : 'Select a hero class:', labels);
  } while (allClasses[choice][0] === '__divider__');
  const [key, cls] = allClasses[choice];
  heroClass = key;
  player.maxHp += cls.bonusHp;
  player.hp += cls.bonusHp;
  if (cls.bonusActions) player.maxActions += cls.bonusActions;
  if (cls.bonusExplore) techBonuses.exploreRadius += cls.bonusExplore;
  player.actions = player.maxActions;
  recalcEquipmentBonuses();
  logEvent(`${cls.icon} You are a ${cls.name}! ${cls.desc}`, 'event');
}

// ── Prestige System ──
let prestigeLevel = 0;
let prestigeBonuses = { atkMod: 0, defMod: 0, hpMod: 0, gatherMod: 0, xpMod: 0 };
const PRESTIGE_THRESHOLD = 10;

function canPrestige() {
  return player.level >= PRESTIGE_THRESHOLD;
}

async function doPrestige() {
  if (!canPrestige()) return;
  const confirm = await showModal('⭐ Prestige Available!',
    `Reset your game to turn 1 but keep permanent bonuses!\n\n` +
    `Current Prestige: ${prestigeLevel}\n` +
    `Next Prestige Bonus:\n` +
    `  +1 ATK, +1 DEF, +5 max HP\n` +
    `  +10% gather, +10% XP\n\n` +
    `Your hero class, equipment, and techs will reset.\n` +
    `Prestige bonuses are permanent across all runs.`,
    ['Prestige!', 'Not yet']);
  if (confirm !== 0) return;

  awardLegacyArtifact();
  prestigeLevel++;
  prestigeBonuses.atkMod += 1;
  prestigeBonuses.defMod += 1;
  prestigeBonuses.hpMod += 5;
  prestigeBonuses.gatherMod += 0.1;
  prestigeBonuses.xpMod += 0.1;

  gameSeed = Date.now();
  initNoise();
  world.clear();
  playerPos = { q: 0, r: 0 };
  selectedHex = null;
  currentWorldEvent = WORLD_EVENTS[0];
  currentWeather = WEATHER_TYPES[0];
  heroClass = null;
  landmarksFound = new Set();

  Object.assign(player, {
    hp: 20 + prestigeBonuses.hpMod, maxHp: 20 + prestigeBonuses.hpMod,
    xp: 0, xpNext: 10, level: 1,
    atk: 4, def: 1,
    resources: { wood: 5, stone: 3, grain: 5, ore: 2, fish: 1, gold: 3 },
    turn: 1, actions: 3, maxActions: 3,
    abilityCooldowns: {},
    fireballActive: false, fortifyTurns: 0,
    totalExplored: 1, totalBuilt: 0, totalKills: 0,
    smokeBomb: false, bonusAtk: 0, bonusDef: 0, goldMultTurns: 0,
  });

  equipment = { weapon: null, armor: null, ring: null, boots: null, artifact: null };
  equipmentBonusAtk = 0; equipmentBonusDef = 0;
  researchedTechs = new Set();
  lockedTechs = new Set();
  Object.assign(techBonuses, {
    gatherBonus: 0, gatherBonusStone: 0, exploreRadius: 1, tradeCost: 2,
    buildDiscount: 0, oceanTravel: false, shrineHealBonus: 0,
    improvedFireball: false, improvedHeal: false,
    irrigationBonus: 0, husbandryGold: 0, siegeBonus: 0,
    guerrillaActions: 0, guerrillaDodge: 0, geologyBonus: 0,
    alchemyDiscount: false, alchemyDouble: false,
    surgeryHeal: 0, surgeryRevive: false,
  });
  activeQuests = [];
  completedQuestCount = 0;
  rivals = [];
  skeletonAllies = 0;
  companions = [];
  spellBook = [];
  spellCooldowns = {};
  spellBuffs = { barrierTurns:0, barrierDef:0, blessTurns:0, blessAtk:0, blessDef:0, summonAtk:0, drainHeal:0, lightningDmg:0, invincibleTurns:0, resurrectionReady:false, hexDebuffTurns:0, hexDebuffVal:0 };
  craftBuffs = { atkTurns:0, atkVal:0, defTurns:0, defVal:0 };
  playerTalents = [];
  playerTraits = [];
  usedPhoenixSoul = false;
  unlockedSchools = new Set();
  tarrasque = null;
  lastBossTurn = 0;

  const start = getHex(0, 0);
  start.explored = true;
  start.terrain = 'plains';
  start.hasEvent = false;
  start.landmark = null;
  revealAround(0, 0, 2);

  await selectHeroClass();
  techBonuses.exploreRadius += getLegacyBonus('explore');
  player.maxActions += getLegacyBonus('actions');
  player.actions = player.maxActions;
  player.maxHp += getLegacyBonus('hp');
  player.hp = player.maxHp;
  recalcEquipmentBonuses();
  centerCamera();
  logEvent(`⭐ PRESTIGE ${prestigeLevel}! Permanent bonuses applied. A new journey begins.`, 'event');
  render();
}

// ── Companion System ──
function getMaxCompanions() {
  let max = MAX_COMPANIONS;
  world.forEach(hex => { if (hex.building === 'temple') max++; });
  max += getTalentBonus('companionSlots');
  return max;
}

async function offerCompanion(comp) {
  if (companions.length >= getMaxCompanions()) {
    const choice = await showModal(`${comp.icon} ${comp.name}`, `${comp.flavor}\nBonus: ${comp.desc}\n\nParty full! Dismiss someone?`, ['Dismiss oldest', 'Decline']);
    if (choice === 0) {
      const dismissed = companions.shift();
      logEvent(`${dismissed.icon} ${dismissed.name} departed.`, 'info');
    } else return;
  }
  companions.push({...comp});
  recalcEquipmentBonuses();
  logEvent(`${comp.icon} ${comp.name} joined! ${comp.desc}`, 'event');
}

function getCompanionBonus(type) {
  if (hasTraitFlag('noCompanions')) return 0;
  let total = companions.filter(c => c.bonus === type).reduce((s, c) => s + c.value, 0);
  if (heroClass === 'warlord') total *= 2;
  return total;
}

function renderCompanions() {
  const cl = document.getElementById('companion-list');
  if (companions.length === 0) { cl.innerHTML = '<p style="color:#666">No companions yet</p>'; return; }
  cl.innerHTML = '';
  companions.forEach((c, i) => {
    cl.insertAdjacentHTML('beforeend', `<div class="companion-item"><span>${c.icon}</span><span class="comp-name">${c.name}</span><span class="comp-bonus">${c.desc}</span></div>`);
  });
  cl.insertAdjacentHTML('beforeend', `<div style="color:#666;font-size:0.7em">${companions.length}/${getMaxCompanions()} slots</div>`);
}

// ── Spell Book System ──
function hasSpell(id) { return spellBook.some(s => s.id === id); }

function canLearnSchool(school) {
  if (!school) return true;
  if (unlockedSchools.has(school)) return true;
  return unlockedSchools.size < MAX_SPELL_SCHOOLS;
}

function learnSpell(spellId) {
  const spell = SPELL_POOL.find(s => s.id === spellId);
  if (!spell || hasSpell(spellId)) return;
  if (spell.school && !canLearnSchool(spell.school)) {
    const schoolInfo = SPELL_SCHOOLS[spell.school];
    logEvent(`🚫 Cannot learn ${spell.name} — ${schoolInfo.name} school is locked! (max ${MAX_SPELL_SCHOOLS} schools)`, 'danger');
    return;
  }
  if (spell.school) unlockedSchools.add(spell.school);
  spellBook.push({...spell});
  spellCooldowns[spellId] = 0;
  const schoolTag = spell.school ? ` [${SPELL_SCHOOLS[spell.school].icon} ${SPELL_SCHOOLS[spell.school].name}]` : '';
  logEvent(`📖 Learned spell: ${spell.icon} ${spell.name}!${schoolTag}`, 'event');
}

async function baseCastSpell(spellId) {
  const spell = spellBook.find(s => s.id === spellId);
  if (!spell || (spellCooldowns[spellId] || 0) > 0 || player.actions <= 0) return;
  player.actions--;
  spellCooldowns[spellId] = spell.cooldown;
  gameStats.totalSpellsCast++;

  const spMult = equipment.weapon?.special === 'spellpower' ? (1 + equipment.weapon.spellBonus) : 1;
  if (spell.effect === 'combatDmg') {
    const val = Math.floor(spell.value * spMult);
    spellBuffs.lightningDmg += val;
    if (spell.hpCost) { player.hp -= spell.hpCost; logEvent(`${spell.icon} ${spell.name}: -${spell.hpCost} HP!`, 'danger'); }
    logEvent(`${spell.icon} ${spell.name} primed! +${val} damage next combat.`, 'event');
  } else if (spell.effect === 'combatAtk') {
    const val = Math.floor(spell.value * spMult);
    spellBuffs.summonAtk += val;
    logEvent(`${spell.icon} ${spell.name}: +${val} ATK next combat!`, 'event');
  } else if (spell.effect === 'combatHeal') {
    const val = Math.floor(spell.value * spMult);
    spellBuffs.drainHeal += val;
    logEvent(`${spell.icon} ${spell.name}: drain ${val} HP next combat!`, 'event');
  } else if (spell.effect === 'tempDef') {
    spellBuffs.barrierTurns = spell.duration;
    spellBuffs.barrierDef = spell.value;
    recalcEquipmentBonuses();
    logEvent(`${spell.icon} ${spell.name}: +${spell.value} DEF for ${spell.duration} turns!`, 'event');
  } else if (spell.effect === 'tempBuff') {
    spellBuffs.blessTurns = spell.duration;
    spellBuffs.blessAtk = spell.atkVal;
    spellBuffs.blessDef = spell.defVal;
    recalcEquipmentBonuses();
    logEvent(`${spell.icon} ${spell.name}: +${spell.atkVal} ATK/+${spell.defVal} DEF for ${spell.duration} turns!`, 'event');
  } else if (spell.effect === 'teleport') {
    playerPos = { q: 0, r: 0 };
    centerCamera();
    logEvent(`${spell.icon} Teleported to origin!`, 'event');
  } else if (spell.effect === 'transmute') {
    const choices = Object.keys(player.resources).filter(r => r !== 'gold' && player.resources[r] >= 5);
    if (choices.length === 0) { logEvent('No resource with 5+ to transmute!', 'danger'); spellCooldowns[spellId] = 0; player.actions++; return; }
    const pick = choices[rng(0, choices.length - 1)];
    player.resources[pick] -= 5;
    player.resources.gold += 5;
    logEvent(`${spell.icon} Transmuted 5 ${pick} into 5 gold!`, 'success');
  } else if (spell.effect === 'reveal') {
    revealAround(playerPos.q, playerPos.r, spell.value);
    logEvent(`${spell.icon} Revealed ${spell.value}-hex radius!`, 'success');
  } else if (spell.effect === 'actions') {
    player.actions += spell.value;
    logEvent(`${spell.icon} Time Stop! +${spell.value} actions!`, 'event');
  } else if (spell.effect === 'invincible') {
    spellBuffs.invincibleTurns = spell.duration;
    logEvent(`${spell.icon} Divine Shield! Immune to damage for ${spell.duration} turn(s)!`, 'event');
  } else if (spell.effect === 'revive') {
    spellBuffs.resurrectionReady = true;
    logEvent(`${spell.icon} Resurrection primed! Will revive on next death.`, 'event');
  } else if (spell.effect === 'conjure') {
    const parts = [];
    for (const [k,v] of Object.entries(spell.res)) { const amt = Math.floor(v * spMult); player.resources[k] = (player.resources[k]||0) + amt; parts.push(`+${amt} ${k}`); }
    if (typeof spawnFloater === 'function') spawnFloater(playerPos.q, playerPos.r, parts.join(' '), '#ffd86b');
    logEvent(`${spell.icon} ${spell.name}: ${parts.join(', ')}!`, 'success');
  } else if (spell.effect === 'fullHeal') {
    const amt = player.maxHp - player.hp; player.hp = player.maxHp;
    logEvent(`${spell.icon} ${spell.name}: restored ${amt} HP!`, 'success');
  } else if (spell.effect === 'sunburst') {
    const val = Math.floor(spell.value * spMult);
    spellBuffs.lightningDmg += val; player.hp = Math.min(player.maxHp, player.hp + spell.heal);
    logEvent(`${spell.icon} ${spell.name}: +${val} damage next combat, healed ${spell.heal} HP!`, 'event');
  } else if (spell.effect === 'resetCd') {
    for (const k of Object.keys(spellCooldowns)) if (k !== spellId) spellCooldowns[k] = 0;
    logEvent(`${spell.icon} ${spell.name}: time folds — all other spells are ready!`, 'event');
  } else if (spell.effect === 'hexDebuff') {
    spellBuffs.hexDebuffTurns = spell.duration;
    spellBuffs.hexDebuffVal = spell.value;
    logEvent(`${spell.icon} Hex cast! Enemies -${spell.value} ATK for ${spell.duration} turns!`, 'event');
  }
  render();
}

function tickSpellBuffs() {
  if (spellBuffs.barrierTurns > 0) {
    spellBuffs.barrierTurns--;
    if (spellBuffs.barrierTurns === 0) { spellBuffs.barrierDef = 0; recalcEquipmentBonuses(); logEvent('🔷 Arcane Barrier faded.', 'info'); }
  }
  if (spellBuffs.blessTurns > 0) {
    spellBuffs.blessTurns--;
    if (spellBuffs.blessTurns === 0) { spellBuffs.blessAtk = 0; spellBuffs.blessDef = 0; recalcEquipmentBonuses(); logEvent('✝️ Blessing faded.', 'info'); }
  }
  if (spellBuffs.invincibleTurns > 0) {
    spellBuffs.invincibleTurns--;
    if (spellBuffs.invincibleTurns === 0) logEvent('🛡️ Divine Shield expired.', 'info');
  }
  if (spellBuffs.hexDebuffTurns > 0) {
    spellBuffs.hexDebuffTurns--;
    if (spellBuffs.hexDebuffTurns === 0) { spellBuffs.hexDebuffVal = 0; logEvent('👁️ Hex faded.', 'info'); }
  }
}

function tickSpellCooldowns() {
  const extra = heroClass === 'archmage' ? 1 : 0;
  const champCd = companions.some(c => c.id === 'archmage_zephyra') ? 2 : 0;
  for (const key of Object.keys(spellCooldowns)) {
    if (spellCooldowns[key] > 0) spellCooldowns[key] = Math.max(0, spellCooldowns[key] - 1 - extra - champCd);
  }
}

function renderSpells() {
  const sl = document.getElementById('spell-list');
  if (spellBook.length === 0) { sl.innerHTML = '<p style="color:#666">No spells discovered yet</p>'; return; }
  sl.innerHTML = '';
  if (unlockedSchools.size > 0) {
    const schoolNames = [...unlockedSchools].map(s => `${SPELL_SCHOOLS[s].icon}${SPELL_SCHOOLS[s].name}`).join(' ');
    const lockedSchool = Object.entries(SPELL_SCHOOLS).filter(([k]) => !unlockedSchools.has(k));
    const lockStr = unlockedSchools.size >= MAX_SPELL_SCHOOLS && lockedSchool.length ? ` | 🚫 ${lockedSchool.map(([k,s])=>s.name).join(',')}` : '';
    sl.insertAdjacentHTML('beforeend', `<div style="color:#888;font-size:0.85em;margin-bottom:3px">Schools: ${schoolNames}${lockStr}</div>`);
  }
  spellBook.forEach(s => {
    const cd = spellCooldowns[s.id] || 0;
    const canCast = cd === 0 && player.actions > 0;
    const cdText = cd > 0 ? `${cd}t` : '✓';
    const schoolTag = s.school ? `<span class="spell-school" style="background:${SPELL_SCHOOLS[s.school].color}33;color:${SPELL_SCHOOLS[s.school].color}">${SPELL_SCHOOLS[s.school].icon}</span>` : '';
    sl.insertAdjacentHTML('beforeend', `<button ${canCast?'':'disabled'} data-spell="${s.id}" title="${s.desc}">${s.icon} ${s.name}${schoolTag} <span style="color:#888">[${cdText}]</span></button>`);
  });
  sl.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => castSpell(btn.dataset.spell));
  });
}

// ── World Boss System ──
async function checkWorldBoss() {
  if (player.turn < WORLD_BOSS_MIN_TURN) return;
  const turnsSinceLast = player.turn - lastBossTurn;
  if (turnsSinceLast < 8) return;
  const chance = WORLD_BOSS_BASE_CHANCE + WORLD_BOSS_RAMP * Math.max(0, turnsSinceLast - 10);
  if (rand() > chance) return;
  lastBossTurn = player.turn;
  const bossIndex = (worldBossDefeated) % WORLD_BOSSES.length;
  const boss = WORLD_BOSSES[bossIndex];
  const scaledHp = boss.hp + worldBossDefeated * 10;
  const scaledAtk = boss.atk + worldBossDefeated * 2;

  const choice = await showModal(`🔥 WORLD BOSS: ${boss.name}!`, `${boss.desc}\n\n${boss.enemy}: ${scaledHp} HP, ${scaledAtk} ATK\n\nFight or pay tribute (5 gold + 3 of each resource)?`, ['Fight!', 'Pay Tribute']);
  if (choice === 1) {
    if (player.resources.gold >= 5) {
      player.resources.gold -= 5;
      Object.keys(player.resources).forEach(r => { if (r !== 'gold') player.resources[r] = Math.max(0, player.resources[r] - 3); });
      logEvent(`Paid tribute to ${boss.name}. The threat passes...`, 'danger');
    } else {
      logEvent(`Can't afford tribute! ${boss.name} rampages! Lost 10 HP.`, 'danger');
      player.hp -= 10;
      checkDeath();
    }
    return;
  }

  await runCombat({
    name: 'WORLD BOSS: ' + boss.name,
    text: boss.desc,
    enemy: boss.enemy,
    hp: scaledHp,
    atk: scaledAtk,
    xp: boss.xp + worldBossDefeated * 5,
    loot: boss.loot,
  });
  if (player.hp > 0) {
    worldBossDefeated++;
    gameStats.totalBossesDefeated++;
    logEvent(`🏆 World Boss ${boss.name} defeated! (${worldBossDefeated} total)`, 'event');
    const minRarity = Math.max(3, Math.min(5, worldBossDefeated + 2));
    const drop = rollEquipmentDrop(minRarity);
    if (drop) await offerEquipment(drop);
    const spellReward = SPELL_POOL.filter(s => !hasSpell(s.id));
    if (spellReward.length > 0) {
      const spell = spellReward[rng(0, spellReward.length - 1)];
      learnSpell(spell.id);
    }
    if (rand() < 0.15) {
      const champ = CHAMPION_POOL.filter(c => !companions.some(x => x.id === c.id));
      if (champ.length > 0) {
        const c = champ[rng(0, champ.length - 1)];
        logEvent(`⭐ A legendary champion emerges from the defeated boss's lair!`, 'event');
        await offerCompanion(c);
      }
    }
    if (rand() < 0.08) {
      const joke = JOKE_ITEMS[rng(0, JOKE_ITEMS.length - 1)];
      logEvent(`🃏 Something ridiculous falls from the boss's loot pile...`, 'event');
      await offerEquipment({...joke});
    }
  }
}

// ── The Tarrasque ──
function spawnTarrasque() {
  const candidates = [];
  world.forEach(hex => {
    const d = hexDist(0, 0, hex.q, hex.r);
    if (d >= 10 && d <= 20 && TERRAIN[hex.terrain].passable && hex.terrain !== 'ocean' && hex.terrain !== 'coast') {
      candidates.push(hex);
    }
  });
  if (candidates.length === 0) return;
  const spawn = candidates[rng(0, candidates.length - 1)];
  tarrasque = {
    q: spawn.q, r: spawn.r,
    hp: 200 + worldBossDefeated * 20,
    atk: 25 + worldBossDefeated * 3,
    path: [],
    terraformed: 0,
  };
  spawn.visible = true;
  logEvent('🔴🔴🔴 THE TARRASQUE HAS AWAKENED! 🔴🔴🔴', 'danger');
  logEvent(`A colossal beast appears at (${spawn.q},${spawn.r}), destroying everything in its path!`, 'danger');
}

function tickTarrasque() {
  if (!tarrasque) return;
  const neighbors = hexNeighbors(tarrasque.q, tarrasque.r).filter(n => {
    const h = getHex(n.q, n.r);
    return TERRAIN[h.terrain].passable || h.terrain === 'coast';
  });
  if (neighbors.length === 0) return;

  // bias toward player if within 8 hexes, otherwise random
  let target;
  const distToPlayer = hexDist(tarrasque.q, tarrasque.r, playerPos.q, playerPos.r);
  if (distToPlayer <= 8 && rand() < 0.6) {
    target = neighbors.reduce((best, n) => {
      const d = hexDist(n.q, n.r, playerPos.q, playerPos.r);
      const bd = hexDist(best.q, best.r, playerPos.q, playerPos.r);
      return d < bd ? n : best;
    });
  } else {
    target = neighbors[rng(0, neighbors.length - 1)];
  }

  tarrasque.q = target.q;
  tarrasque.r = target.r;
  const hex = getHex(target.q, target.r);
  hex.visible = true;

  // terraform: destroy the hex into desert wasteland
  if (hex.terrain !== 'desert' && hex.terrain !== 'ocean') {
    const oldTerrain = hex.terrain;
    hex.terrain = 'desert';
    hex.hasEvent = false;
    hex.eventDone = true;
    if (hex.building) {
      logEvent(`💥 The Tarrasque destroyed ${BUILDINGS[hex.building].icon} ${BUILDINGS[hex.building].name} at (${hex.q},${hex.r})!`, 'danger');
      hex.building = null;
    }
    if (hex.road) hex.road = false;
    if (hex.landmark) { hex.landmark = null; hex.landmarkDone = true; }
    tarrasque.terraformed++;
  }

  // if it reaches player position, forced combat
  if (tarrasque.q === playerPos.q && tarrasque.r === playerPos.r) {
    logEvent('🔴 THE TARRASQUE IS UPON YOU! You cannot flee!', 'danger');
  }
}

async function checkTarrasqueEncounter() {
  if (!tarrasque) return;
  if (tarrasque.q !== playerPos.q || tarrasque.r !== playerPos.r) return;

  const dmgBefore = gameStats.totalDamageDealt;
  await runCombat({
    name: '🔴 THE TARRASQUE',
    text: `An apocalyptic monstrosity towers over you! It has terraformed ${tarrasque.terraformed} hexes into wasteland.\nHP: ${tarrasque.hp} | ATK: ${tarrasque.atk}\nThis is the fight of your life.`,
    enemy: 'The Tarrasque',
    hp: tarrasque.hp,
    atk: tarrasque.atk,
    xp: 200 + worldBossDefeated * 20,
    loot: { gold: 50, ore: 20, stone: 20 },
    isTarrasque: true,
  });
  const dmgDealt = gameStats.totalDamageDealt - dmgBefore;
  if (player.hp > 0) {
    tarrasque = null;
    worldBossDefeated++;
    gameStats.totalBossesDefeated++;
    logEvent('🏆🏆🏆 THE TARRASQUE HAS BEEN SLAIN! 🏆🏆🏆', 'event');
    logEvent('Songs will be sung of this victory for generations!', 'event');
    const drop = rollEquipmentDrop(5);
    if (drop) await offerEquipment(drop);
    player.bonusAtk = (player.bonusAtk || 0) + 2;
    player.bonusDef = (player.bonusDef || 0) + 2;
    recalcEquipmentBonuses();
    logEvent('The Tarrasque\'s essence infuses you: +2 ATK, +2 DEF permanently!', 'event');
    const spellReward = SPELL_POOL.filter(s => !hasSpell(s.id));
    if (spellReward.length > 0) learnSpell(spellReward[rng(0, spellReward.length - 1)].id);
  } else if (tarrasque) {
    // player died but Tarrasque took damage — it persists
    tarrasque.hp = Math.max(1, tarrasque.hp - dmgDealt);
    logEvent(`The Tarrasque staggers but lives! (${tarrasque.hp} HP remaining). It will keep destroying the land...`, 'danger');
  }
}

function renderTarrasque(ctx) {
  if (!tarrasque) return;
  const p = hexToPixel(tarrasque.q, tarrasque.r);
  // pulsing red aura
  const pulse = 0.5 + 0.3 * Math.sin(Date.now() / 200);
  ctx.globalAlpha = pulse;
  drawHex(ctx, p.x, p.y, HEX_SIZE + 4, '#ff000066', '#ff0000', 3);
  ctx.globalAlpha = 1;
  ctx.font = `${HEX_SIZE * 0.6}px serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🦎', p.x, p.y - HEX_SIZE * 0.15);
  ctx.font = `${HEX_SIZE * 0.2}px monospace`;
  ctx.fillStyle = '#ff0000';
  ctx.fillText(`HP:${tarrasque.hp}`, p.x, p.y + HEX_SIZE * 0.3);
  ctx.fillStyle = '#fff';
}

// ── Enchantment System ──
const ENCHANT_COST = { gold: 3, ore: 2 };
function canEnchant() {
  if (!selectedHex) return false;
  const slot = getEnchantableSlot();
  return slot !== null && canAfford(ENCHANT_COST);
}
function getEnchantableSlot() {
  for (const slot of EQUIPMENT_SLOTS) {
    const item = equipment[slot];
    if (item && !item.enchanted) return slot;
  }
  return null;
}
async function doEnchant() {
  const slot = getEnchantableSlot();
  if (!slot || !canAfford(ENCHANT_COST)) return;
  const item = equipment[slot];
  const choices = EQUIPMENT_SLOTS.filter(s => equipment[s] && !equipment[s].enchanted).map(s => `${equipment[s].icon} ${equipment[s].name} (${s})`);
  if (choices.length === 0) return;
  const pick = await showModal('✨ Enchant Equipment', `Choose equipment to enchant (+2 ATK, +2 DEF):\nCost: 3 gold, 2 ore`, choices);
  const targetSlot = EQUIPMENT_SLOTS.filter(s => equipment[s] && !equipment[s].enchanted)[pick];
  if (!targetSlot || !canAfford(ENCHANT_COST)) return;
  payCost(ENCHANT_COST);
  equipment[targetSlot].atk += 2;
  equipment[targetSlot].def += 2;
  equipment[targetSlot].enchanted = true;
  equipment[targetSlot].name = '✨' + equipment[targetSlot].name;
  recalcEquipmentBonuses();
  sfxLevelUp();
  logEvent(`✨ Enchanted ${equipment[targetSlot].name}! +2 ATK, +2 DEF`, 'event');
  render();
}

// ── Crafting System ──
function getCraftCost(recipe) {
  if (!techBonuses.alchemyDiscount) return recipe.cost;
  const dc = {};
  Object.entries(recipe.cost).forEach(([r,a]) => { dc[r] = Math.max(1, Math.floor(a * 0.5)); });
  return dc;
}
function canCraft(recipe) {
  return canAfford(getCraftCost(recipe));
}

function baseDoCraft(recipeId) {
  const recipe = RECIPES.find(r => r.id === recipeId);
  if (!recipe || !canCraft(recipe)) return;
  payCost(getCraftCost(recipe));
  gameStats.totalItemsCrafted++;

  const alchMult = techBonuses.alchemyDouble ? 2 : 1;
  if (recipe.effect === 'heal') {
    const val = recipe.value * alchMult;
    player.hp = Math.min(player.maxHp, player.hp + val);
    logEvent(`${recipe.icon} Crafted ${recipe.name}: +${val} HP!${alchMult>1?' (Alchemy x2!)':''}`, 'success');
  } else if (recipe.effect === 'tempAtk') {
    craftBuffs.atkTurns = recipe.duration;
    craftBuffs.atkVal = recipe.value * alchMult;
    recalcEquipmentBonuses();
    logEvent(`${recipe.icon} Crafted ${recipe.name}: +${recipe.value * alchMult} ATK for ${recipe.duration} turns!`, 'success');
  } else if (recipe.effect === 'tempDef') {
    craftBuffs.defTurns = recipe.duration;
    craftBuffs.defVal = recipe.value * alchMult;
    recalcEquipmentBonuses();
    logEvent(`${recipe.icon} Crafted ${recipe.name}: +${recipe.value * alchMult} DEF for ${recipe.duration} turns!`, 'success');
  } else if (recipe.effect === 'actions') {
    player.actions += recipe.value;
    logEvent(`${recipe.icon} Crafted ${recipe.name}: +${recipe.value} actions!`, 'success');
  } else if (recipe.effect === 'reveal') {
    revealAround(playerPos.q, playerPos.r, recipe.value);
    logEvent(`${recipe.icon} Used ${recipe.name}: revealed ${recipe.value}-hex radius!`, 'success');
  } else if (recipe.effect === 'gold') {
    player.resources.gold += recipe.value;
    logEvent(`${recipe.icon} Crafted ${recipe.name}: +${recipe.value} gold!`, 'success');
  } else if (recipe.effect === 'combatDmg') {
    spellBuffs.lightningDmg += recipe.value;
    logEvent(`${recipe.icon} Crafted ${recipe.name}: +${recipe.value} damage next combat!`, 'success');
  } else if (recipe.effect === 'xp') {
    gainXP(recipe.value);
    logEvent(`${recipe.icon} Crafted ${recipe.name}: +${recipe.value} XP!`, 'success');
  } else if (recipe.effect === 'smokeBomb') {
    player.smokeBomb = true;
    logEvent(`${recipe.icon} Crafted ${recipe.name}: next combat can be escaped!`, 'success');
  } else if (recipe.effect === 'homeward') {
    playerPos = { q: 0, r: 0 };
    centerCamera();
    logEvent(`${recipe.icon} Used ${recipe.name}: teleported home!`, 'success');
  } else if (recipe.effect === 'feast') {
    player.hp = player.maxHp;
    player.actions += recipe.value;
    logEvent(`${recipe.icon} Crafted ${recipe.name}: full heal + ${recipe.value} actions!`, 'success');
  } else if (recipe.effect === 'combo') {
    craftBuffs.defTurns = recipe.duration;
    craftBuffs.defVal = recipe.value;
    spellBuffs.lightningDmg += recipe.dmgValue;
    recalcEquipmentBonuses();
    logEvent(`${recipe.icon} Crafted ${recipe.name}: +${recipe.dmgValue} dmg + +${recipe.value} DEF for ${recipe.duration}t!`, 'success');
  } else if (recipe.effect === 'prospector') {
    revealAround(playerPos.q, playerPos.r, recipe.value);
    logEvent(`${recipe.icon} Used ${recipe.name}: scouted the area!`, 'success');
  }
  sfxBuild();
  render();
}

function tickCraftBuffs() {
  if (craftBuffs.atkTurns > 0) {
    craftBuffs.atkTurns--;
    if (craftBuffs.atkTurns === 0) { craftBuffs.atkVal = 0; recalcEquipmentBonuses(); logEvent('💪 Strength elixir wore off.', 'info'); }
  }
  if (craftBuffs.defTurns > 0) {
    craftBuffs.defTurns--;
    if (craftBuffs.defTurns === 0) { craftBuffs.defVal = 0; recalcEquipmentBonuses(); logEvent('🛡️ Iron skin wore off.', 'info'); }
  }
}

function renderCrafting() {
  const cl = document.getElementById('craft-list');
  cl.innerHTML = '';
  RECIPES.forEach(r => {
    const can = canCraft(r);
    const costStr = Object.entries(r.cost).map(([k,a]) => `${RESOURCES[k]?.icon||''}${a}`).join(' ');
    cl.insertAdjacentHTML('beforeend', `<button ${can?'':'disabled'} data-craft="${r.id}" title="${r.desc}">${r.icon} ${r.name} <span style="color:#888">${costStr}</span></button>`);
  });
  cl.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => doCraft(btn.dataset.craft));
  });
}

// ── Terraform System ──
function canTerraform(hex) {
  if (!hex || !hex.explored || hex.building || hex.rivalOwner != null) return null;
  const opt = TERRAFORM_OPTIONS[hex.terrain];
  if (!opt) return null;
  if (!canAfford(opt.cost) || player.actions <= 0) return null;
  return opt;
}

function doTerraform() {
  if (!selectedHex) return;
  const opt = canTerraform(selectedHex);
  if (!opt) return;
  payCost(opt.cost);
  player.actions--;
  const oldTerrain = selectedHex.terrain;
  selectedHex.terrain = opt.to;
  sfxBuild();
  logEvent(`${opt.icon} Terraformed ${TERRAIN[oldTerrain].name} → ${TERRAIN[opt.to].name} at (${selectedHex.q},${selectedHex.r})!`, 'success');
  render();
}

// ── Diplomacy System (see v5 faction system below) ──

// ── Legacy Vault ──
function awardLegacyArtifact() {
  const available = LEGACY_ARTIFACTS.filter(a => !legacyVault.some(v => v.id === a.id));
  if (available.length === 0) return;
  const artifact = available[rng(0, available.length - 1)];
  legacyVault.push({...artifact});
  logEvent(`⭐ Legacy Artifact: ${artifact.icon} ${artifact.name} — ${artifact.desc}`, 'event');
}

function renderLegacy() {
  const ll = document.getElementById('legacy-list');
  if (legacyVault.length === 0) { ll.innerHTML = '<p style="color:#666">Prestige to earn legacy artifacts</p>'; return; }
  ll.innerHTML = '';
  legacyVault.forEach(a => {
    ll.insertAdjacentHTML('beforeend', `<div class="legacy-item">${a.icon} ${a.name} — ${a.desc}</div>`);
  });
}

// ── Game Statistics ──
function renderStats() {
  const sg = document.getElementById('stats-grid');
  sg.innerHTML = `
    <span class="stat-label">Damage Dealt</span><span class="stat-val">${gameStats.totalDamageDealt}</span>
    <span class="stat-label">Damage Taken</span><span class="stat-val">${gameStats.totalDamageTaken}</span>
    <span class="stat-label">Resources Gathered</span><span class="stat-val">${gameStats.totalResourcesGathered}</span>
    <span class="stat-label">Gold Earned</span><span class="stat-val">${gameStats.totalGoldEarned}</span>
    <span class="stat-label">Hexes Explored</span><span class="stat-val">${player.totalExplored}</span>
    <span class="stat-label">Items Crafted</span><span class="stat-val">${gameStats.totalItemsCrafted}</span>
    <span class="stat-label">Spells Cast</span><span class="stat-val">${gameStats.totalSpellsCast}</span>
    <span class="stat-label">Dungeons Cleared</span><span class="stat-val">${gameStats.totalDungeonsCleared}</span>
    <span class="stat-label">Bosses Defeated</span><span class="stat-val">${gameStats.totalBossesDefeated}</span>
    <span class="stat-label">Win Streak</span><span class="stat-val">${gameStats.currentWinStreak} (best: ${gameStats.longestWinStreak})</span>
    <span class="stat-label">Prestige Level</span><span class="stat-val">${prestigeLevel}</span>
    <span class="stat-label">Legacy Artifacts</span><span class="stat-val">${legacyVault.length}/${LEGACY_ARTIFACTS.length}</span>
  `;
}

// ── Fog of War Regression ──
function tickFogRegression() {
  const buildingHexes = new Set();
  world.forEach((hex, key) => { if (hex.building) buildingHexes.add(key); });
  const playerKey = hexKey(playerPos.q, playerPos.r);
  const safeKeys = new Set([playerKey]);
  buildingHexes.forEach(bk => {
    safeKeys.add(bk);
    const bh = world.get(bk);
    if (bh) hexNeighbors(bh.q, bh.r).forEach(n => safeKeys.add(hexKey(n.q, n.r)));
  });
  hexNeighbors(playerPos.q, playerPos.r).forEach(n => safeKeys.add(hexKey(n.q, n.r)));
  world.forEach((hex, key) => {
    if (hex.visible && !hex.explored && !safeKeys.has(key)) {
      if (rand() < 0.12) hex.visible = false;
    }
  });
}

// ── Collapsible Panels ──

// ══════════════════════════════════════════════════════════════
//  v5 SYSTEMS: Victory, Upkeep, Factions/Diplomacy, Forecast, Feedback
// ══════════════════════════════════════════════════════════════

// ── Visual feedback: floating numbers & banners ──
let floaters = [];
let hexPulses = [];
let feedbackAnim = false;

function spawnFloater(q, r, text, color) {
  const p = hexToPixel(q, r);
  floaters.push({ x: p.x, y: p.y - 10, text, color: color || '#ffffff', born: performance.now() });
  startFeedbackLoop();
}
function pulseHex(q, r, color) {
  hexPulses.push({ q, r, color: color || '#ffcc44', born: performance.now() });
  startFeedbackLoop();
}
function startFeedbackLoop() {
  if (feedbackAnim) return;
  feedbackAnim = true;
  const step = () => {
    const now = performance.now();
    floaters = floaters.filter(f => now - f.born < 1700);
    hexPulses = hexPulses.filter(p => now - p.born < 1400);
    render();
    if (floaters.length || hexPulses.length) requestAnimationFrame(step);
    else feedbackAnim = false;
  };
  requestAnimationFrame(step);
}
function drawFeedback(ctx) {
  const now = performance.now();
  hexPulses.forEach(p => {
    const t = (now - p.born) / 1400;
    const pt = hexToPixel(p.q, p.r);
    ctx.globalAlpha = Math.max(0, 1 - t) * 0.9;
    drawHex(ctx, pt.x, pt.y, HEX_SIZE + 2 + t * 14, null, p.color, 3);
    ctx.globalAlpha = 1;
  });
  ctx.textAlign = 'center';
  floaters.forEach(f => {
    const t = (now - f.born) / 1700;
    ctx.globalAlpha = Math.max(0, 1 - t);
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    const y = f.y - t * 34;
    ctx.strokeText(f.text, f.x, y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, y);
    ctx.globalAlpha = 1;
  });
  ctx.textAlign = 'start';
}
function showBanner(text, sub, color) {
  const layer = document.getElementById('banner-layer');
  if (!layer) return;
  const d = document.createElement('div');
  d.className = 'game-banner';
  if (color) d.style.borderColor = color;
  d.innerHTML = `<span style="color:${color||'#f5e6c8'}">${text}</span>` + (sub ? `<span class="bsub">${sub}</span>` : '');
  layer.appendChild(d);
  setTimeout(() => d.remove(), 3000);
  while (layer.children.length > 3) layer.removeChild(layer.firstChild);
}

// ── Forecast (telegraph next turn) ──
let nextWorldEvent = null;
let nextWeather = null;
function rollForecast() {
  nextWorldEvent = WORLD_EVENTS[rng(0, WORLD_EVENTS.length - 1)];
  nextWeather = WEATHER_TYPES[rng(0, WEATHER_TYPES.length - 1)];
}

// ── Upkeep & scarcity ──
function getUpkeep() {
  let count = 0;
  world.forEach(h => { if (h.building) count++; });
  let gold = Math.floor(count / 3);
  if (getSeason(player.turn).name === 'Winter') gold = Math.ceil(gold * 1.5);
  let tribute = 0;
  rivals.forEach(rv => { if (rv.active && rv.tributeWeOwe > 0) tribute += rv.tributeWeOwe; });
  return { count, gold, tribute, total: gold + tribute };
}

function applyUpkeep() {
  const up = getUpkeep();
  if (up.total <= 0) return;
  if (player.resources.gold >= up.total) {
    player.resources.gold -= up.total;
    logEvent(`🪙 Upkeep paid: ${up.gold} gold for ${up.count} buildings${up.tribute ? ` + ${up.tribute} tribute` : ''}.`, 'info');
  } else {
    const short = up.total - player.resources.gold;
    player.resources.gold = 0;
    logEvent(`⚠️ Treasury empty! ${short} gold of upkeep unpaid — unrest spreads.`, 'danger');
    showBanner('⚠️ Unpaid Upkeep', 'Your realm cannot pay its bills', '#ff6644');
    // unrest: lose a building to disrepair, and morale damage
    if (rand() < 0.35) {
      const built = [];
      world.forEach(h => { if (h.building) built.push(h); });
      if (built.length) {
        const h = built[rng(0, built.length - 1)];
        logEvent(`🏚️ ${(BUILDINGS[h.building] || { name: 'Building' }).name} at (${h.q},${h.r}) falls into disrepair and is abandoned!`, 'danger');
        pulseHex(h.q, h.r, '#ff4444');
        spawnFloater(h.q, h.r, '🏚️ lost', '#ff6644');
        h.building = null;
      }
    }
    player.hp = Math.max(1, player.hp - 2);
    // hungry rivals notice weakness
    rivals.forEach(rv => { if (rv.active) rv.standing = Math.max(-100, rv.standing - 2); });
  }
}

// ══ FACTION / DIPLOMACY SYSTEM ══
let renown = 50;                 // 0-100 global reputation with all factions
let envoyCooldown = 0;

const STANDING_TIERS = [
  { min: -100, label: 'At War',       icon: '🔥', color: '#ff3b3b' },
  { min: -59,  label: 'Hostile',      icon: '⚔️', color: '#ff7744' },
  { min: -24,  label: 'Uneasy',       icon: '😠', color: '#ffbb44' },
  { min: 25,   label: 'Cordial',      icon: '🙂', color: '#9fd356' },
  { min: 60,   label: 'Friendly',     icon: '🤝', color: '#4ecca3' },
  { min: 85,   label: 'Sworn Allies', icon: '💞', color: '#6ad6ff' },
];
function getStandingTier(v) {
  if (v <= -60) return STANDING_TIERS[0];
  if (v <= -25) return STANDING_TIERS[1];
  if (v < 25) return STANDING_TIERS[2];
  if (v < 60) return STANDING_TIERS[3];
  if (v < 85) return STANDING_TIERS[4];
  return STANDING_TIERS[5];
}
function baseEnsureFactionFields(rv) {
  if (rv.standing === undefined) rv.standing = -15;
  if (!rv.treaties) rv.treaties = { nonAgg: 0, trade: 0, alliance: false };
  if (rv.embassy === undefined) rv.embassy = false;
  if (rv.tributeToUs === undefined) rv.tributeToUs = 0;
  if (rv.tributeWeOwe === undefined) rv.tributeWeOwe = 0;
  if (!rv.relations) rv.relations = {};
  return rv;
}
function changeStanding(rvIdx, amount, reason) {
  const rv = rivals[rvIdx];
  if (!rv || !rv.active) return;
  ensureFactionFields(rv);
  const before = getStandingTier(rv.standing).label;
  rv.standing = Math.max(-100, Math.min(100, rv.standing + amount));
  const after = getStandingTier(rv.standing);
  if (after.label !== before) {
    logEvent(`${rv.icon} ${rv.name} is now ${after.icon} ${after.label}${reason ? ' — ' + reason : ''}.`, amount > 0 ? 'success' : 'danger');
    showBanner(`${rv.icon} ${rv.name}: ${after.label}`, reason || '', after.color);
  }
}
function changeRenown(amount, reason) {
  renown = Math.max(0, Math.min(100, renown + amount));
  logEvent(`${amount >= 0 ? '🌟' : '💢'} Renown ${amount >= 0 ? '+' : ''}${amount} (${renown}/100)${reason ? ' — ' + reason : ''}`, amount >= 0 ? 'success' : 'danger');
}
function isAlliedWith(rvIdx) {
  const rv = rivals[rvIdx];
  return !!(rv && rv.active && rv.treaties && rv.treaties.alliance);
}
function getAllyWarAid(vsIdx) {
  let aid = 0;
  rivals.forEach((rv, i) => {
    if (i === vsIdx || !rv.active) return;
    ensureFactionFields(rv);
    if (rv.treaties.alliance) aid += 3;
  });
  return aid;
}
function playerPower() {
  let buildings = 0;
  world.forEach(h => { if (h.building) buildings++; });
  return player.level * 3 + buildings * 2 + Math.floor(player.atk);
}
function baseDiploChance(rv, difficulty) {
  const base = (rv.standing + 100) / 2.2 + renown / 3 - difficulty;
  return Math.max(5, Math.min(95, Math.round(base)));
}
function rivalRelationLabel(i, j) {
  const rv = rivals[i];
  const v = (rv.relations && rv.relations[j]) || 0;
  if (v <= -50) return 'at war with';
  if (v <= -20) return 'hostile to';
  if (v >= 60) return 'allied with';
  if (v >= 25) return 'friendly with';
  return null;
}

// ── Player-initiated diplomacy ──
async function attemptDiplomacy(rvIdx) {
  const rv = rivals[rvIdx];
  if (!rv || !rv.active) return;
  ensureFactionFields(rv);
  const tier = getStandingTier(rv.standing);
  const opts = [];
  const acts = [];
  const giftCost = 5;
  opts.push(`🎁 Send Gift (${giftCost}g) — +standing`);
  acts.push('gift');
  if (!rv.embassy) { opts.push('🏛️ Establish Embassy (10g, 1 action)'); acts.push('embassy'); }
  if (rv.treaties.nonAgg <= 0 && !rv.treaties.alliance) { opts.push(`📜 Propose Non-Aggression Pact (${diploChance(rv, 35)}%)`); acts.push('nonagg'); }
  if (rv.embassy && rv.treaties.trade <= 0) { opts.push(`💰 Propose Trade Agreement (${diploChance(rv, 55)}%)`); acts.push('trade'); }
  if (rv.embassy && !rv.treaties.alliance && rv.standing >= 40) { opts.push(`🤝 Propose Alliance (${diploChance(rv, 75)}%)`); acts.push('alliance'); }
  if (!rv.treaties.alliance && rv.tributeToUs <= 0) { opts.push(`👑 Demand Tribute (${playerPower() > rv.strength * 3 ? 'they fear you' : 'risky'})`); acts.push('demand'); }
  if (rv.standing > -60) { opts.push('⚔️ Declare War'); acts.push('war'); }
  opts.push('Close');
  acts.push('close');

  const body = `${rv.icon} ${rv.name}\n`
    + `Standing: ${tier.icon} ${tier.label} (${rv.standing})\n`
    + `Territory ${rv.hexes.length} hexes · Strength ${rv.strength}\n`
    + `Your Renown: ${renown}/100\n`
    + (rv.embassy ? 'Embassy established — envoys travel freely.\n' : 'No embassy — deeper treaties unavailable.\n')
    + (rv.treaties.nonAgg > 0 ? `Non-aggression pact: ${rv.treaties.nonAgg} turns left\n` : '')
    + (rv.treaties.trade > 0 ? `Trade agreement: ${rv.treaties.trade} turns left\n` : '')
    + (rv.treaties.alliance ? 'ALLIANCE in force.\n' : '');
  const pick = await showModal('🕊️ Diplomacy', body, opts);
  const act = acts[pick];
  if (!act || act === 'close') { render(); return; }

  if (act === 'gift') {
    if (player.resources.gold < giftCost) { logEvent('Not enough gold for a gift.', 'danger'); render(); return; }
    player.resources.gold -= giftCost;
    const amt = rng(8, 15);
    changeStanding(rvIdx, amt, 'gift of gold');
    logEvent(`🎁 Sent ${giftCost} gold to ${rv.name}. Standing +${amt}.`, 'success');
  } else if (act === 'embassy') {
    if (player.resources.gold < 10) { logEvent('Not enough gold to open an embassy.', 'danger'); render(); return; }
    if (player.actions <= 0) { logEvent('No actions left.', 'danger'); render(); return; }
    player.resources.gold -= 10;
    player.actions--;
    rv.embassy = true;
    changeStanding(rvIdx, 10, 'embassy opened');
    rv.hexes.forEach(k => { const h = world.get(k); if (h) h.visible = true; });
    logEvent(`🏛️ Embassy established with ${rv.name}. Their lands are charted and standing grows each turn.`, 'event');
    showBanner('🏛️ Embassy Established', rv.name, rv.color);
  } else if (act === 'nonagg' || act === 'trade' || act === 'alliance') {
    const diff = act === 'nonagg' ? 35 : act === 'trade' ? 55 : 75;
    const chance = diploChance(rv, diff);
    if (rng(1, 100) <= chance) {
      if (act === 'nonagg') { rv.treaties.nonAgg = 20; changeStanding(rvIdx, 10, 'pact signed'); logEvent(`📜 Non-Aggression Pact signed with ${rv.name} — 20 turns of peace.`, 'event'); showBanner('📜 Non-Aggression Pact', rv.name, rv.color); }
      if (act === 'trade') { rv.treaties.trade = 25; changeStanding(rvIdx, 12, 'trade agreement'); logEvent(`💰 Trade Agreement with ${rv.name} — caravans begin arriving.`, 'event'); showBanner('💰 Trade Agreement', rv.name, rv.color); }
      if (act === 'alliance') { rv.treaties.alliance = true; rv.treaties.nonAgg = Math.max(rv.treaties.nonAgg, 30); changeStanding(rvIdx, 15, 'alliance forged'); logEvent(`🤝 ALLIANCE with ${rv.name}! Their warriors will fight beside you.`, 'event'); showBanner('🤝 Alliance Forged', rv.name, rv.color); changeRenown(5, 'alliance'); }
    } else {
      changeStanding(rvIdx, -4, 'proposal rebuffed');
      logEvent(`${rv.icon} ${rv.name} rejects your proposal (needed ${chance}%).`, 'danger');
    }
  } else if (act === 'demand') {
    const strongEnough = playerPower() > rv.strength * 3;
    const chance = strongEnough ? 70 : 25;
    if (rng(1, 100) <= chance) {
      rv.tributeToUs = Math.max(1, Math.floor(rv.hexes.length / 3) + 1);
      changeStanding(rvIdx, -20, 'humiliated by tribute');
      changeRenown(-4, 'extortion');
      logEvent(`👑 ${rv.name} bows and will pay ${rv.tributeToUs} gold per turn.`, 'event');
      showBanner('👑 Tribute Extracted', `${rv.name} pays ${rv.tributeToUs}g/turn`, '#d4af37');
    } else {
      changeStanding(rvIdx, -25, 'insulted by your demands');
      logEvent(`${rv.icon} ${rv.name} spits at your demand for tribute!`, 'danger');
    }
  } else if (act === 'war') {
    const hadTreaty = rv.treaties.alliance || rv.treaties.nonAgg > 0 || rv.treaties.trade > 0;
    rv.treaties = { nonAgg: 0, trade: 0, alliance: false };
    rv.tributeToUs = 0;
    rv.standing = -100;
    if (hadTreaty) { changeRenown(-15, 'treaty broken'); rivals.forEach((o, i) => { if (o.active && i !== rvIdx) changeStanding(i, -10, 'you broke a treaty'); }); }
    logEvent(`⚔️ WAR declared on ${rv.name}!`, 'danger');
    showBanner('⚔️ War Declared', rv.name, '#ff3b3b');
  }
  render();
}

// ── Rival ambassadors coming to you ──
async function rivalEnvoy() {
  const actIdx = rivals.map((rv, i) => i).filter(i => rivals[i].active);
  if (actIdx.length === 0) return;
  const idx = actIdx[rng(0, actIdx.length - 1)];
  const rv = ensureFactionFields(rivals[idx]);
  const tier = getStandingTier(rv.standing);
  const pool = [];
  if (rv.standing >= 30 && !rv.treaties.alliance) pool.push('allianceOffer');
  if (rv.standing >= 0 && rv.treaties.nonAgg <= 0) pool.push('pactOffer');
  if (rv.standing >= 20 && rv.treaties.trade <= 0) pool.push('tradeOffer');
  if (rv.standing >= 40) pool.push('gift');
  if (rv.standing <= 0) pool.push('tributeDemand');
  const enemy = rivals.findIndex((o, i) => o.active && i !== idx && ((rv.relations && rv.relations[i]) || 0) <= -50);
  if (rv.standing >= 10 && enemy >= 0) pool.push('joinWar');
  if (pool.length === 0) return;
  const kind = pool[rng(0, pool.length - 1)];
  envoyCooldown = 3;

  if (kind === 'gift') {
    const g = rng(4, 10);
    player.resources.gold += g;
    gameStats.totalGoldEarned += g;
    logEvent(`🎁 An ambassador of ${rv.name} arrives bearing ${g} gold as a token of friendship.`, 'event');
    showBanner('🎁 Gift Received', `${rv.name} sends ${g} gold`, rv.color);
    return;
  }
  if (kind === 'tributeDemand') {
    const dem = rng(3, 8);
    const c = await showModal('🛡️ Ambassador', `${rv.icon} An envoy of ${rv.name} (${tier.label}) demands ${dem} gold in tribute, or their raiders will come.`, [`Pay ${dem} gold`, 'Refuse']);
    if (c === 0 && player.resources.gold >= dem) {
      player.resources.gold -= dem;
      changeStanding(idx, 12, 'tribute paid');
      logEvent(`Paid ${dem} gold to ${rv.name}.`, 'info');
    } else {
      changeStanding(idx, -18, 'tribute refused');
      logEvent(`You refuse ${rv.name}'s demand. Their war drums answer.`, 'danger');
    }
    return;
  }
  if (kind === 'pactOffer' || kind === 'tradeOffer' || kind === 'allianceOffer') {
    const label = kind === 'pactOffer' ? 'a Non-Aggression Pact (20 turns)' : kind === 'tradeOffer' ? 'a Trade Agreement (25 turns of caravans)' : 'a full Alliance — shared wars, tribute and aid';
    const c = await showModal('🕊️ Ambassador', `${rv.icon} ${rv.name} (${tier.label}) proposes ${label}.`, ['Accept', 'Decline']);
    if (c === 0) {
      if (kind === 'pactOffer') rv.treaties.nonAgg = 20;
      if (kind === 'tradeOffer') rv.treaties.trade = 25;
      if (kind === 'allianceOffer') { rv.treaties.alliance = true; rv.treaties.nonAgg = 30; changeRenown(4, 'alliance accepted'); }
      changeStanding(idx, 12, 'treaty accepted');
      showBanner('📜 Treaty Signed', `${rv.name}`, rv.color);
      logEvent(`Signed ${label} with ${rv.name}.`, 'event');
    } else {
      changeStanding(idx, -8, 'offer declined');
      logEvent(`Declined ${rv.name}'s offer.`, 'info');
    }
    return;
  }
  if (kind === 'joinWar') {
    const foe = rivals[enemy];
    const c = await showModal('⚔️ Ambassador', `${rv.icon} ${rv.name} asks you to join their war against ${foe.icon} ${foe.name}.`, ['Join the war', 'Stay neutral']);
    if (c === 0) {
      changeStanding(idx, 20, 'war ally');
      rivals[enemy].standing = -100;
      rivals[enemy].treaties = { nonAgg: 0, trade: 0, alliance: false };
      logEvent(`⚔️ You join ${rv.name} against ${foe.name}!`, 'event');
      showBanner('⚔️ Joint War', `${rv.name} + you vs ${foe.name}`, rv.color);
    } else {
      changeStanding(idx, -10, 'refused the call to arms');
    }
  }
}

// ── Rival-vs-rival politics, treaty upkeep, raids ──
async function tickFactions() {
  const act = rivals.map((rv, i) => ({ rv, i })).filter(x => x.rv.active);
  act.forEach(({ rv, i }) => {
    ensureFactionFields(rv);
    // treaty countdowns
    if (rv.treaties.nonAgg > 0) { rv.treaties.nonAgg--; if (rv.treaties.nonAgg === 0) { logEvent(`📜 Non-aggression pact with ${rv.name} has lapsed.`, 'danger'); } }
    if (rv.treaties.trade > 0) {
      rv.treaties.trade--;
      const g = 2 + Math.floor(rv.hexes.length / 4) + (rv.leader && rv.leader.trait === 'greedy' ? 1 : 0);
      player.resources.gold += g;
      gameStats.totalGoldEarned += g;
      const resKeys = ['wood','stone','grain','ore'];
      const rk = resKeys[rng(0, 3)];
      player.resources[rk] += 1;
      logEvent(`💰 Trade with ${rv.name}: +${g} gold, +1 ${rk}.`, 'success');
      if (rv.treaties.trade === 0) logEvent(`💰 Trade agreement with ${rv.name} expired.`, 'info');
    }
    // standing drift
    if (rv.embassy) changeStanding(i, 1);
    if (rv.treaties.alliance) changeStanding(i, 1);
    const enc = getEnclaveInfo(i);
    if (enc && enc.ratio > 0.5 && !rv.treaties.alliance) changeStanding(i, -1);
    if (rv.standing < 0 && rv.treaties.nonAgg > 0) changeStanding(i, 1);
    // tribute
    if (rv.tributeToUs > 0) {
      player.resources.gold += rv.tributeToUs;
      gameStats.totalGoldEarned += rv.tributeToUs;
      logEvent(`👑 ${rv.name} pays ${rv.tributeToUs} gold tribute.`, 'success');
      if (rand() < 0.08) { rv.tributeToUs = 0; changeStanding(i, -10, 'tribute refused'); logEvent(`${rv.icon} ${rv.name} stops paying tribute!`, 'danger'); }
    }
    // alliance gifts
    if (rv.treaties.alliance && rand() < 0.25) {
      const resKeys = ['wood','stone','grain','ore','gold'];
      const rk = resKeys[rng(0, 4)];
      const amt = rng(2, 5);
      player.resources[rk] += amt;
      logEvent(`🤝 Allied caravan from ${rv.name}: +${amt} ${rk}.`, 'success');
      spawnFloater(playerPos.q, playerPos.r, `+${amt} ${rk}`, rv.color);
    }
    // honoured treaties slowly build renown
    if ((rv.treaties.alliance || rv.treaties.trade > 0) && player.turn % 5 === 0) changeRenown(1, 'treaties honoured');
  });

  // rival ↔ rival politics
  if (act.length >= 2 && rand() < 0.3) {
    const a = act[rng(0, act.length - 1)];
    let b = act[rng(0, act.length - 1)];
    if (a.i !== b.i) {
      const cur = (a.rv.relations[b.i] || 0);
      const shift = rng(-35, 35);
      a.rv.relations[b.i] = Math.max(-100, Math.min(100, cur + shift));
      b.rv.relations[a.i] = a.rv.relations[b.i];
      const nv = a.rv.relations[b.i];
      if (cur > -50 && nv <= -50) {
        logEvent(`⚔️ ${a.rv.icon} ${a.rv.name} declares war on ${b.rv.icon} ${b.rv.name}!`, 'event');
        showBanner('⚔️ Rival War', `${a.rv.name} vs ${b.rv.name}`, '#ff7744');
      } else if (cur < 60 && nv >= 60) {
        logEvent(`🤝 ${a.rv.icon} ${a.rv.name} and ${b.rv.icon} ${b.rv.name} form an alliance.`, 'danger');
        showBanner('🤝 Rival Alliance', `${a.rv.name} + ${b.rv.name}`, '#ffbb44');
      }
    }
  }
  // wars between rivals grind them down
  act.forEach(({ rv, i }) => {
    const atWar = Object.entries(rv.relations || {}).some(([j, v]) => v <= -50 && rivals[j] && rivals[j].active);
    if (atWar && rand() < 0.35) {
      rv.strength = Math.max(3, rv.strength - 1);
      if (rv.hexes.length > 1 && rand() < 0.4) {
        const k = rv.hexes.pop();
        const h = world.get(k);
        if (h) h.rivalOwner = null;
        logEvent(`💥 ${rv.name} loses ground in their war (${rv.hexes.length} hexes).`, 'info');
      }
    }
  });

  // envoy visits
  if (envoyCooldown > 0) envoyCooldown--;
  else if (act.length && rand() < 0.35) await rivalEnvoy();
}

// ── Victory conditions ──
let victoryMode = 'sandbox';
let gameEnded = false;
const VICTORY_MODES = {
  conquest:   { name: 'Conquest',   icon: '⚔️', desc: 'Drive every rival faction from the map.' },
  prosperity: { name: 'Prosperity', icon: '👑', desc: 'Build a realm worth 1000 Prosperity points.' },
  endurance:  { name: 'Endurance',  icon: '⏳', desc: 'Survive 40 turns of escalating threats.' },
  diplomatic: { name: 'Concord',    icon: '🕊️', desc: 'Ally with every rival at 90+ Renown.' },
  sandbox:    { name: 'Sandbox',    icon: '🗺️', desc: 'No win condition — play freely.' },
};
const ENDURANCE_TURNS = 40;
const PROSPERITY_TARGET = 1000;

function getProsperity() {
  let buildings = 0, explored = 0, roads = 0;
  world.forEach(h => { if (h.building) buildings++; if (h.explored) explored++; if (h.road) roads++; });
  return Math.round(player.level * 25 + buildings * 18 + explored * 2 + roads * 3
    + gameStats.totalGoldEarned * 0.4 + completedQuestCount * 15 + unlockedAchievements.size * 10
    + rivals.filter(rv => rv.active && rv.treaties && rv.treaties.alliance).length * 40);
}
function getRunScore() {
  return getProsperity() + player.turn * 5 + gameStats.totalBossesDefeated * 100 + renown * 3;
}

function checkVictory() {
  if (gameEnded) return;
  if (victoryMode === 'conquest') {
    if (rivalSpawnCount > 0 && rivals.length > 0 && rivals.every(rv => !rv.active)) endGame(true, 'Every rival banner has fallen. The frontier is yours alone.');
  } else if (victoryMode === 'prosperity') {
    if (getProsperity() >= PROSPERITY_TARGET) endGame(true, `Your realm reaches ${getProsperity()} Prosperity — a golden age begins.`);
  } else if (victoryMode === 'endurance') {
    if (player.turn >= ENDURANCE_TURNS) endGame(true, `You endured ${ENDURANCE_TURNS} turns on the wild frontier.`);
  } else if (victoryMode === 'diplomatic') {
    const act = rivals.filter(rv => rv.active);
    if (rivalSpawnCount > 0 && act.length > 0 && act.every(rv => rv.treaties && rv.treaties.alliance) && renown >= 90)
      endGame(true, 'Every faction calls you friend. The Concord holds.');
  }
}

async function baseEndGame(won, reason) {
  if (gameEnded) return;
  gameEnded = true;
  const mode = VICTORY_MODES[victoryMode];
  let buildings = 0, explored = 0;
  world.forEach(h => { if (h.building) buildings++; if (h.explored) explored++; });
  const allies = rivals.filter(rv => rv.active && rv.treaties && rv.treaties.alliance).length;
  const defeated = rivals.filter(rv => !rv.active).length;
  showBanner(won ? '🏆 VICTORY' : '💀 DEFEAT', mode.name, won ? '#d4af37' : '#ff3b3b');
  const summary = `${reason}\n\n`
    + `Mode: ${mode.icon} ${mode.name}\n`
    + `Turns survived: ${player.turn}\n`
    + `Level: ${player.level}   Renown: ${renown}/100\n`
    + `Hexes explored: ${explored}   Buildings: ${buildings}\n`
    + `Quests completed: ${completedQuestCount}   Achievements: ${unlockedAchievements.size}\n`
    + `Rivals defeated: ${defeated}   Allies: ${allies}\n`
    + `Gold earned: ${gameStats.totalGoldEarned}   Damage dealt: ${gameStats.totalDamageDealt}\n`
    + `Prosperity: ${getProsperity()}\n\n`
    + `FINAL SCORE: ${getRunScore()}`;
  const c = await showModal(won ? '🏆 Victory!' : '💀 Your Run Ends', summary, ['Keep playing (free mode)', 'New run']);
  if (c === 1) { location.reload(); return; }
  victoryMode = 'sandbox';
  gameEnded = false;
}

// ── Extra UI (forecast, upkeep, renown) ──
function updateExtraUI() {
  const fd = document.getElementById('forecast-display');
  if (fd) {
    fd.innerHTML = nextWorldEvent
      ? `🔮 <strong>Next turn:</strong> ${nextWorldEvent.icon} ${nextWorldEvent.name} · ${nextWeather.icon} ${nextWeather.name}`
      : '';
  }
  const ud = document.getElementById('upkeep-display');
  if (ud) {
    const up = getUpkeep();
    const goal = victoryMode === 'prosperity' ? ` · 👑 ${getProsperity()}/${PROSPERITY_TARGET}`
      : victoryMode === 'endurance' ? ` · ⏳ turn ${player.turn}/${ENDURANCE_TURNS}`
      : victoryMode === 'conquest' ? ` · ⚔️ rivals left: ${rivals.filter(r => r.active).length}`
      : victoryMode === 'diplomatic' ? ` · 🕊️ allies: ${rivals.filter(r => r.active && r.treaties && r.treaties.alliance).length}/${rivals.filter(r => r.active).length}`
      : '';
    ud.innerHTML = `🪙 Upkeep: ${up.total} gold/turn (${up.count} buildings)${goal}`;
  }
  const rl = document.getElementById('renown-line');
  if (rl) rl.innerHTML = rivals.some(r => r.active) || renown !== 50 ? `🌟 Renown: ${renown}/100` : '';
}


function initCollapsiblePanels() {
  document.querySelectorAll('.panel h2').forEach(h2 => {
    h2.addEventListener('click', () => {
      h2.parentElement.classList.toggle('collapsed');
    });
  });
}


// ═══════════════════════════════════════════════════════════════════════
// SECTION: v7 SYSTEMS — seeds, safe saves, undo, pass-and-play, Hall of
// Fame, rival leaders, unique items, tips, accessibility, settings, debug.
// Original functions that are extended here were renamed to base*() and
// the wrappers below keep their public names (function hoisting means
// every existing caller and event listener uses the new version).
// ═══════════════════════════════════════════════════════════════════════
const SAVE_VERSION = 15;
const MIN_SAVE_VERSION = 10;

// ── Seeded map codes ──
function hashCode(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 2147483646) + 1;
}
function randomMapCode() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint32Array(6);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 1e9);
  return Array.from(buf, n => chars[n % chars.length]).join('');
}
function todayKey() { const d = new Date(); return `${d.getUTCFullYear()}${String(d.getUTCMonth()+1).padStart(2,'0')}${String(d.getUTCDate()).padStart(2,'0')}`; }
function applyMapCode(code) {
  mapCode = String(code).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || randomMapCode();
  gameSeed = hashCode(mapCode);
  seedRng(gameSeed);
}
function updateMapCodeUI() {
  const el = document.getElementById('map-code-display');
  if (!el) return;
  const kind = gameKind === 'daily' ? '📅 Daily ' : gameKind === 'hotseat' ? '👥 ' : '';
  el.innerHTML = `${kind}🔑 Map code: <strong>${mapCode}</strong>`;
  const hb = document.getElementById('hotseat-bar');
  if (hb) {
    if (hotseat) { hb.style.display = 'block'; hb.textContent = `👥 ${hotseat.players[hotseat.current].name}'s kingdom`; }
    else hb.style.display = 'none';
  }
}

// ── Settings (stored per browser) ──
const DEFAULT_SETTINGS = { tips: true, largeText: false, colorblind: false, vibration: true, debug: false };
let settings = { ...DEFAULT_SETTINGS };
function loadSettings() {
  try { settings = { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem('hexcrawl_settings') || '{}')) }; } catch (e) {}
  if (/[?&]debug\b/.test(location.search)) settings.debug = true;
}
function storeSettings() { try { localStorage.setItem('hexcrawl_settings', JSON.stringify(settings)); } catch (e) {} }
const ORIGINAL_TERRAIN_COLORS = Object.fromEntries(Object.entries(TERRAIN).map(([k, t]) => [k, t.color]));
const COLORBLIND_TERRAIN_COLORS = { ocean:'#0b3c7a', coast:'#56b4e9', plains:'#f0e442', forest:'#009e73', hills:'#e69f00', mountain:'#9a9a9a', swamp:'#6a5a9a', desert:'#f7d8b5', ruins:'#cc79a7' };
function applySettings() {
  document.body.classList.toggle('large-text', !!settings.largeText);
  Object.keys(TERRAIN).forEach(k => TERRAIN[k].color = settings.colorblind ? (COLORBLIND_TERRAIN_COLORS[k] || ORIGINAL_TERRAIN_COLORS[k]) : ORIGINAL_TERRAIN_COLORS[k]);
  const dp = document.getElementById('debug-panel');
  if (dp) dp.style.display = settings.debug ? 'flex' : 'none';
  if (world.size) render();
}
function buzz(pattern) {
  if (settings.vibration && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) {} }
}

function openSettings() {
  const ov = document.getElementById('settings-overlay');
  const box = document.getElementById('settings-body');
  const toggles = [
    ['tips', '💡 Show beginner tips'],
    ['largeText', '🔠 Larger text'],
    ['colorblind', '🎨 Colorblind-friendly map colors'],
    ['vibration', '📳 Vibration on phones'],
    ['debug', '🛠️ Developer tools (testing)'],
  ];
  box.innerHTML = '';
  toggles.forEach(([key, label]) => {
    const row = document.createElement('label');
    row.className = 'settings-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = !!settings[key];
    cb.addEventListener('change', () => { settings[key] = cb.checked; storeSettings(); applySettings(); });
    row.appendChild(cb);
    row.appendChild(document.createTextNode(' ' + label));
    box.appendChild(row);
  });
  const snd = document.createElement('label');
  snd.className = 'settings-row';
  const scb = document.createElement('input');
  scb.type = 'checkbox'; scb.checked = soundEnabled;
  scb.addEventListener('change', () => { soundEnabled = scb.checked; syncSoundButtons(); });
  snd.appendChild(scb); snd.appendChild(document.createTextNode(' 🔊 Sound effects'));
  box.appendChild(snd);
  const actions = [
    ['💾 Save game', () => { closeSettings(); saveGame(); }],
    ['⬇️ Download save file', () => downloadSaveFile(JSON.stringify(buildSaveData()))],
    ['📂 Load game', () => { closeSettings(); loadGame(); }],
    ['🏛️ Hall of Fame', () => { closeSettings(); showHallOfFame(); }],
    ['📖 How to play', () => { closeSettings(); document.getElementById('help-panel').style.display = 'block'; }],
  ];
  if (hotseat) actions.unshift(['👥 Scoreboard', () => { closeSettings(); showScoreboard(); }]);
  const wrap = document.createElement('div');
  wrap.className = 'settings-actions';
  actions.forEach(([label, fn]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', fn); wrap.appendChild(b); });
  box.appendChild(wrap);
  const code = document.createElement('p');
  code.className = 'settings-note';
  code.textContent = `Map code: ${mapCode} — share it so friends can play the same world.`;
  box.appendChild(code);
  ov.style.display = 'flex';
  ov.querySelector('button')?.focus();
}
function closeSettings() { document.getElementById('settings-overlay').style.display = 'none'; }
function syncSoundButtons() {
  const t = soundEnabled ? '🔊' : '🔇';
  const a = document.getElementById('sound-toggle'); if (a) a.textContent = t;
  const b = document.getElementById('mobile-sound-btn'); if (b) b.textContent = t;
}

// ── Safe save / load ──
function buildSaveData() {
  const data = serializeGame();
  if (hotseat) {
    const slots = hotseat.slots.slice();
    slots[hotseat.current] = JSON.stringify(data);
    data.hotseat = { players: hotseat.players, current: hotseat.current, slots };
  }
  return data;
}
function saveGame() {
  const json = JSON.stringify(buildSaveData());
  try {
    localStorage.setItem('hexcrawl_save', json);
    lastSaveTurn = player.turn;
    logEvent('Game saved in this browser. Use ⚙ → Download save file to move it to another device.', 'success');
  } catch (e) {
    downloadSaveFile(json);
  }
}
function loadFromFile() {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('cancel', () => resolve(false));
    input.addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return resolve(false);
      const reader = new FileReader();
      reader.onload = async evt => resolve(await applyLoadData(evt.target.result));
      reader.onerror = async () => { await showModal('⚠️ Could not read file', 'That file could not be opened.', ['OK']); resolve(false); };
      reader.readAsText(file);
    });
    input.click();
  });
}
async function loadGame() {
  let hasLocal = false;
  try { hasLocal = !!localStorage.getItem('hexcrawl_save'); } catch (e) {}
  const opts = hasLocal ? ['From this browser', 'From a save file', 'Cancel'] : ['From a save file', 'Cancel'];
  const c = await showModal('📂 Load Game', hasLocal ? 'Where should the save come from?' : 'No save found in this browser. Choose a save file instead?', opts);
  const pick = opts[c];
  if (pick === 'From this browser') return applyLoadData(localStorage.getItem('hexcrawl_save'));
  if (pick === 'From a save file') return loadFromFile();
  return false;
}
function validateSave(data) {
  if (!data || typeof data !== 'object') return 'The save is empty or unreadable.';
  if (typeof data.version !== 'number') return 'The save has no version number.';
  if (!Array.isArray(data.hexData) || !data.hexData.length) return 'The save has no map data.';
  if (!data.player || typeof data.player !== 'object' || !data.player.resources) return 'The save has no hero data.';
  return null;
}
let quietLoad = false;
async function applyLoadData(raw) {
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; }
  catch (e) { await showModal('⚠️ Save Damaged', 'This save file is damaged and cannot be loaded. Your current game is unchanged.', ['OK']); return false; }
  const problem = validateSave(data);
  if (problem) { await showModal('⚠️ Save Damaged', problem + '\nYour current game is unchanged.', ['OK']); return false; }
  if (data.version > SAVE_VERSION) {
    const c = await showModal('⚠️ Newer Save', 'This save was made by a newer version of the game. It may not load correctly.', ['Try anyway', 'Cancel']);
    if (c !== 0) return false;
  } else if (data.version < MIN_SAVE_VERSION) {
    const c = await showModal('⚠️ Old Save', 'This save is from a much older version. Some progress may be missing.', ['Try anyway', 'Cancel']);
    if (c !== 0) return false;
  }
  const backup = world.size && heroClass ? JSON.stringify(serializeGame()) : null;
  const backupHotseat = hotseat;
  try {
    applyLoadDataCore(data);
    if (data.hotseat && Array.isArray(data.hotseat.slots)) {
      hotseat = { players: data.hotseat.players, current: data.hotseat.current, slots: data.hotseat.slots };
    } else hotseat = null;
    clearUndo();
    updateMapCodeUI();
    return true;
  } catch (e) {
    console.error(e);
    if (backup) { quietLoad = true; try { applyLoadDataCore(JSON.parse(backup)); } finally { quietLoad = false; } }
    hotseat = backupHotseat;
    await showModal('⚠️ Load Failed', 'Something in that save could not be read, so your current game was restored.\n\n(' + e.message + ')', ['OK']);
    return false;
  }
}

// ── Undo (one step, within the current turn) ──
let undoSnapshot = null;
let actionDepth = 0;
function pushUndo(label) {
  if (actionDepth > 0 || gameEnded) return;
  undoSnapshot = { json: JSON.stringify(serializeGame()), label };
  updateUndoButtons();
}
function clearUndo() { undoSnapshot = null; updateUndoButtons(); }
function updateUndoButtons() {
  ['undo-btn', 'mobile-undo-btn'].forEach(id => {
    const b = document.getElementById(id);
    if (b) { b.disabled = !undoSnapshot; b.title = undoSnapshot ? `Undo: ${undoSnapshot.label}` : 'Nothing to undo'; }
  });
}
function undoLast() {
  if (!undoSnapshot || actionDepth > 0) return;
  const snap = undoSnapshot;
  undoSnapshot = null;
  quietLoad = true;
  try { applyLoadDataCore(JSON.parse(snap.json)); } finally { quietLoad = false; }
  logEvent(`↶ Undid: ${snap.label}`, 'info');
  updateUndoButtons();
  render();
}
async function guarded(label, fn) {
  pushUndo(label);
  actionDepth++;
  try { return await fn(); } finally { actionDepth--; updateUndoButtons(); }
}
function guardedSync(label, fn) {
  pushUndo(label);
  actionDepth++;
  try { return fn(); } finally { actionDepth--; updateUndoButtons(); }
}
async function exploreHex(q, r) { const res = await guarded('explore', () => baseExploreHex(q, r)); showTip('build'); return res; }
function buildStructure(key) { return guardedSync('build ' + ((BUILDINGS[key] || {}).name || key), () => baseBuildStructure(key)); }
function buildRoad(hex) { return guardedSync('build road', () => baseBuildRoad(hex)); }
function useAbility(key) { return guardedSync('use ability', () => baseUseAbility(key)); }
function doResearch(id) { return guardedSync('research', () => baseDoResearch(id)); }
function doCraft(id) { return guardedSync('craft', () => baseDoCraft(id)); }
async function castSpell(id) { return guarded('cast spell', () => baseCastSpell(id)); }

// ── Vibration on key moments ──
function sfxCombatHit() { baseSfxCombatHit(); buzz(40); }
function sfxCombatWin() { baseSfxCombatWin(); buzz([60, 40, 60]); }
function sfxLevelUp() { baseSfxLevelUp(); buzz([40, 30, 40, 30, 80]); }
function sfxError() { baseSfxError(); buzz(120); }

// ── Rival leaders & personalities ──
const LEADER_NAMES = ['Queen Morwen','Warlord Kragg','Archon Veyle','Lady Isolde','Chieftain Borr','High Priest Sethis','Duke Aldric','Matron Ysra','General Tarkun','Prince Caelum','the Hollow King','Magistra Oona'];
const LEADER_TRAITS = {
  greedy:    { icon:'💰', label:'Greedy',    desc:'Loves trade: +1 gold from trade deals, a little easier to bargain with.', diplo: 4,  raidBelow: 25, start: -15 },
  honorable: { icon:'🛡️', label:'Honorable', desc:'Keeps their word: easier diplomacy, only raids when hostile.',  diplo: 8,  raidBelow: -25, start: -5 },
  warlike:   { icon:'🔥', label:'Warlike',   desc:'Seeks battle: harder diplomacy, raids unless truly friendly.', diplo: -10, raidBelow: 45, start: -30 },
  cunning:   { icon:'🦊', label:'Cunning',   desc:'Unpredictable: diplomacy results swing wildly.',    diplo: 0,  raidBelow: 25, start: -15 },
};
function ensureFactionFields(rv) {
  if (!rv.leader) {
    const traitKeys = Object.keys(LEADER_TRAITS);
    rv.leader = { name: LEADER_NAMES[rng(0, LEADER_NAMES.length - 1)], trait: traitKeys[rng(0, traitKeys.length - 1)] };
    if (rv.standing === undefined) rv.standing = LEADER_TRAITS[rv.leader.trait].start;
  }
  return baseEnsureFactionFields(rv);
}
function leaderTrait(rv) { return LEADER_TRAITS[(rv && rv.leader && rv.leader.trait) || 'greedy'] || LEADER_TRAITS.greedy; }
function leaderRaidThreshold(rv) { return leaderTrait(rv).raidBelow; }
function diploChance(rv, difficulty) {
  let mod = leaderTrait(rv).diplo;
  if (rv.leader && rv.leader.trait === 'cunning') mod += rng(-12, 12);
  return Math.max(5, Math.min(95, baseDiploChance(rv, difficulty) + mod));
}
function leaderLine(rv) {
  if (!rv.leader) return '';
  const t = leaderTrait(rv);
  return `<div class="diplo-stat" style="color:#d9c8a0" title="${t.desc}">👤 ${rv.leader.name} · ${t.icon} ${t.label}</div>`;
}

// ── One-of-a-kind items ──
const UNIQUE_ITEMS = [
  { uniqueId:'oathbreaker', slot:'weapon',   name:'Oathbreaker',                   icon:'🗡️', atk:8, def:0, rarity:5, unique:true, uniqueDesc:'+2 ATK for every rival that is hostile or at war with you.' },
  { uniqueId:'mirror',      slot:'armor',    name:'Mirror-Mail of Second Chances', icon:'🪞', atk:0, def:6, rarity:5, unique:true, uniqueDesc:'Once per run, cheat death and rise at half HP.' },
  { uniqueId:'heartseed',   slot:'ring',     name:'Heartseed Ring',                icon:'🌱', atk:1, def:1, rarity:5, unique:true, uniqueDesc:'+2 HP and +1 grain every turn.' },
  { uniqueId:'striders',    slot:'boots',    name:"Mapmaker's Striders",           icon:'🧭', atk:0, def:2, rarity:5, unique:true, uniqueDesc:'Each turn, the fog lifts in a wide circle around you.' },
  { uniqueId:'crown',       slot:'artifact', name:'Crown of the Wandering King',   icon:'👑', atk:2, def:2, rarity:5, unique:true, uniqueDesc:'+2 gold per turn for each rival you trade or ally with; slowly raises Renown.' },
  { uniqueId:'hourglass',   slot:'artifact', name:'Hourglass of the Patient',      icon:'⏳', atk:0, def:1, rarity:5, unique:true, uniqueDesc:'+1 action every turn.', special:'haste', bonusActions:1 },
];
let uniquesFound = new Set();
let mirrorUsed = false;
function hasUnique(id) { return EQUIPMENT_SLOTS.some(s => equipment[s] && equipment[s].uniqueId === id); }
function rollEquipmentDrop(minRarity) {
  const left = UNIQUE_ITEMS.filter(u => !uniquesFound.has(u.uniqueId));
  if (left.length && rand() < 0.04 + (minRarity || 0) * 0.01) {
    const u = left[rng(0, left.length - 1)];
    uniquesFound.add(u.uniqueId);
    return { ...u };
  }
  return baseRollEquipmentDrop(minRarity);
}
function getBaseAtk() {
  let atk = baseGetBaseAtk();
  if (hasUnique('oathbreaker')) atk += 2 * rivals.filter(rv => rv.active && (rv.standing ?? 0) <= -25).length;
  return atk;
}
function checkDeath() {
  if (player.hp <= 0 && hasUnique('mirror') && !mirrorUsed) {
    mirrorUsed = true;
    player.hp = Math.max(1, Math.ceil(player.maxHp / 2));
    logEvent('🪞 The Mirror-Mail shatters your death into shards of light — you rise at half HP!', 'event');
    showBanner('🪞 Second Chance', 'The Mirror-Mail saved you', '#c9a0ff');
    return;
  }
  return baseCheckDeath();
}
function applyUniqueTurnEffects() {
  if (hasUnique('heartseed')) { player.hp = Math.min(player.maxHp, player.hp + 2); player.resources.grain += 1; }
  if (hasUnique('striders')) revealAround(playerPos.q, playerPos.r, 3);
  if (hasUnique('crown')) {
    const partners = rivals.filter(rv => rv.active && rv.treaties && (rv.treaties.trade > 0 || rv.treaties.alliance)).length;
    if (partners) { player.resources.gold += partners * 2; gameStats.totalGoldEarned += partners * 2; logEvent(`👑 The Crown draws ${partners * 2} gold from your partners.`, 'success'); }
    if (player.turn % 3 === 0) changeRenown(1, 'the Crown');
  }
}

// ── Hall of Fame & lifetime achievements ──
function readJSON(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch (e) { return fallback; } }
function writeJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
function mergeLifetimeAchievements() {
  const life = new Set(readJSON('hexcrawl_lifetime_achievements', []));
  unlockedAchievements.forEach(a => life.add(a));
  writeJSON('hexcrawl_lifetime_achievements', [...life]);
  return life;
}
function veteranBonus() { return Math.min(5, Math.floor(new Set(readJSON('hexcrawl_lifetime_achievements', [])).size / 4)); }
function recordRun(won) {
  mergeLifetimeAchievements();
  const cls = getHeroClass();
  const entry = {
    score: getRunScore(), won, turns: player.turn, level: player.level,
    cls: cls ? `${cls.icon} ${cls.name}` : '?', mode: (VICTORY_MODES[victoryMode] || {}).name || victoryMode,
    code: mapCode, kind: gameKind, date: new Date().toISOString().slice(0, 10),
    name: hotseat ? hotseat.players[hotseat.current].name : '',
  };
  const hof = readJSON('hexcrawl_hof', []);
  hof.push(entry);
  hof.sort((a, b) => b.score - a.score);
  writeJSON('hexcrawl_hof', hof.slice(0, 15));
  if (gameKind === 'daily') {
    const key = 'hexcrawl_daily_' + mapCode;
    if (entry.score > readJSON(key, 0)) writeJSON(key, entry.score);
  }
  return entry;
}
async function showHallOfFame() {
  const hof = readJSON('hexcrawl_hof', []);
  const life = new Set(readJSON('hexcrawl_lifetime_achievements', []));
  const lines = hof.length
    ? hof.map((e, i) => `${i + 1}. ${e.score} pts — ${e.name ? e.name + ', ' : ''}${e.cls}, ${e.mode}, T${e.turns}${e.won ? ' 🏆' : ''} (${e.date}, map ${e.code})`).join('\n')
    : 'No finished runs yet. Your best scores will appear here.';
  const daily = readJSON('hexcrawl_daily_daily-' + todayKey(), 0);
  await showModal('🏛️ Hall of Fame', `${lines}\n\n🏅 Lifetime achievements: ${life.size}/${ACHIEVEMENTS.length}`
    + `\n💰 Veteran's purse: +${veteranBonus()} starting gold (1 per 4 lifetime achievements, max 5)`
    + (daily ? `\n📅 Today's daily best: ${daily}` : ''), ['Close']);
}
async function endGame(won, reason) {
  if (gameEnded) return;
  const entry = recordRun(won);
  if (gameKind === 'daily') reason += `\n\n📅 Daily Challenge ${todayKey()} — your best today: ${readJSON('hexcrawl_daily_' + mapCode, entry.score)}. Friends playing today's daily get the same map!`;
  if (hotseat) reason = `${hotseat.players[hotseat.current].name}: ` + reason;
  return baseEndGame(won, reason);
}

// ── Pass-and-play (hot-seat) ──
let hotseat = null;   // { players:[{name, score}], current, slots:[json] }
async function switchHotseatPlayer() {
  hotseat.slots[hotseat.current] = JSON.stringify(serializeGame());
  hotseat.players[hotseat.current].score = getRunScore();
  hotseat.current = (hotseat.current + 1) % hotseat.players.length;
  const next = hotseat.players[hotseat.current];
  document.body.classList.add('hotseat-hidden');
  await showModal('👥 Pass the Device', `Hand the device to ${next.name}.\n\nNo peeking at their kingdom!`, [`I'm ${next.name} — start my turn`]);
  quietLoad = true;
  try { applyLoadDataCore(JSON.parse(hotseat.slots[hotseat.current])); } finally { quietLoad = false; }
  document.body.classList.remove('hotseat-hidden');
  logEvent(`── ${next.name}'s turn ${player.turn} ──`, 'season');
  centerCamera();
  updateMapCodeUI();
  render();
}
async function showScoreboard() {
  if (!hotseat) return;
  hotseat.players[hotseat.current].score = getRunScore();
  const lines = hotseat.players.map((p, i) => `${i === hotseat.current ? '▶ ' : ''}${p.name}: ${p.score ?? 0} pts`).join('\n');
  await showModal('👥 Scoreboard', lines, ['Close']);
}

// ── Beginner tips ──
const TIPS = {
  explore: '👣 Tap or click a fog hex next to your land to explore it. Exploring costs 1 action.',
  build: '🔨 Tap an explored hex to select it, then pick a building in the Build panel. Buildings produce resources every turn.',
  endturn: '⏭️ Out of actions? Press End Turn. Your buildings pay out and a new day begins.',
  forecast: "🔮 The turn panel shows next turn's event and weather — plan for storms and famine.",
  undo: '↶ Tapped the wrong thing? The Undo button reverses your last action this turn.',
  upkeep: '🪙 Buildings cost gold upkeep each turn. Roads and markets help pay for a bigger realm.',
  rivals: '⚔️ Rival factions have arrived. Open the Realm panel to meet their leaders — trade, ally, or go to war.',
  done: "🎓 That's the basics! You can turn tips back on any time in ⚙ Settings.",
};
const TIP_SCHEDULE = { 2: 'endturn', 3: 'forecast', 4: 'undo', 5: 'upkeep', 9: 'rivals', 11: 'done' };
let tipsShown = new Set();
function showTip(id) {
  if (!settings.tips || tipsShown.has(id) || !TIPS[id]) return;
  tipsShown.add(id);
  const box = document.getElementById('tip-box');
  if (!box) return;
  document.getElementById('tip-text').textContent = TIPS[id];
  box.style.display = 'flex';
  if (id === 'done') { settings.tips = false; storeSettings(); }
}
function hideTip() { const b = document.getElementById('tip-box'); if (b) b.style.display = 'none'; }

// ── End turn (wraps the original turn engine) ──
let endTurnBusy = false;
async function endTurn() {
  if (endTurnBusy || actionDepth > 0) return;
  endTurnBusy = true;
  try {
    clearUndo();
    await baseEndTurn();
    applyUniqueTurnEffects();
    mergeLifetimeAchievements();
    if (hotseat && !gameEnded) await switchHotseatPlayer();
    const tip = TIP_SCHEDULE[player.turn];
    if (tip) showTip(tip);
    render();
  } finally { endTurnBusy = false; }
}

// ── Developer tools ──
async function debugAction(kind) {
  if (kind === 'res') { Object.keys(player.resources).forEach(k => player.resources[k] += 50); logEvent('🛠️ +50 of every resource', 'info'); }
  if (kind === 'heal') { player.hp = player.maxHp; player.actions = player.maxActions; logEvent('🛠️ Healed and actions refilled', 'info'); }
  if (kind === 'xp') gainXP(player.xpNext);
  if (kind === 'reveal') { revealAround(playerPos.q, playerPos.r, 8); logEvent('🛠️ Revealed nearby map', 'info'); }
  if (kind === 'wonder') {
    const ev = RARE_WORLD_EVENTS[rng(0, RARE_WORLD_EVENTS.length - 1)];
    const result = await ev.apply();
    logEvent(`🛠️ Wonder — ${ev.icon} ${ev.name}: ${result}`, 'event');
    showBanner(`${ev.icon} ${ev.name}`, result, '#c9a0ff');
  }
  if (kind === 'item') { const it = rollEquipmentDrop(4); if (it) await offerEquipment(it); }
  if (kind === 'unique') { const left = UNIQUE_ITEMS.filter(u => !uniquesFound.has(u.uniqueId)); if (left.length) { const u = left[0]; uniquesFound.add(u.uniqueId); await offerEquipment({ ...u }); } }
  if (kind === 'turns') { for (let i = 0; i < 5; i++) await endTurn(); }
  if (kind === 'rivals') { if (!rivals.some(r => r.active)) { if (!rivalSpawnCount) rivalSpawnCount = 2; spawnRivals(); logEvent('🛠️ Rivals spawned', 'info'); } }
  render();
}

// ── Wiring for v7 controls ──
function initV7Controls() {
  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
  on('settings-btn', openSettings);
  on('mobile-settings-btn', openSettings);
  on('settings-close', closeSettings);
  on('undo-btn', undoLast);
  on('mobile-undo-btn', undoLast);
  on('tip-ok', hideTip);
  on('tip-off', () => { settings.tips = false; storeSettings(); hideTip(); });
  document.querySelectorAll('#debug-panel [data-debug]').forEach(b => b.addEventListener('click', () => debugAction(b.dataset.debug)));
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); undoLast(); }
    if (e.code === 'Escape') { closeSettings(); hideTip(); }
  });
  updateUndoButtons();
}

// ── New-game setup ──
async function chooseGameType() {
  while (true) {
    const c = await showModal('🗺️ Realm of the Uncharted', 'How would you like to play?', [
      '🎲 New game (random map)', '🔑 New game from a map code', `📅 Daily Challenge (${todayKey()})`,
      '👥 Pass-and-play (2–4 players)', '📂 Continue a saved game', '🏛️ Hall of Fame',
    ]);
    if (c === 0) { gameKind = 'standard'; applyMapCode(randomMapCode()); return 'new'; }
    if (c === 1) {
      const code = (prompt('Enter a map code (letters and numbers):', '') || '').trim();
      if (!code) continue;
      gameKind = 'standard'; applyMapCode(code); return 'new';
    }
    if (c === 2) { gameKind = 'daily'; applyMapCode('daily-' + todayKey()); return 'new'; }
    if (c === 3) { gameKind = 'hotseat'; applyMapCode(randomMapCode()); return 'hotseat'; }
    if (c === 4) { if ((await loadGame()) === true) return 'loaded'; continue; }
    if (c === 5) { await showHallOfFame(); continue; }
  }
}
function setupStartHex() {
  world.clear();
  initNoise();
  const start = getHex(0, 0);
  start.explored = true;
  start.terrain = 'plains';
  start.hasEvent = false;
  start.landmark = null;
  revealAround(0, 0, 2);
  currentWorldEvent = WORLD_EVENTS[0];
  currentWeather = WEATHER_TYPES[0];
}
async function chooseRivalsAndGoal() {
  if (gameKind === 'daily') {
    rivalSpawnCount = 3; victoryMode = 'endurance';
    logEvent(`📅 Daily Challenge: the same map for everyone today, 3 rivals — survive ${ENDURANCE_TURNS} turns with the best score.`, 'event');
    return;
  }
  const rc = await showModal('⚔️ Rival Territories',
    'How many rival factions should rise against you?\nThey spawn on turn 8 and expand toward your lands.\n\n0 = a peaceful realm (no rivals, no Enclave bonuses).',
    ['0 — Peaceful', '1 Rival', '2 Rivals', '3 Rivals', '4 Rivals', '5 Rivals', '6 Rivals']);
  rivalSpawnCount = rc;
  if (rc === 0) logEvent('🕊️ A peaceful realm — no rival factions will rise.', 'info');
  else logEvent(`⚔️ ${rc} rival ${rc === 1 ? 'faction' : 'factions'} will rise on turn ${RIVAL_SPAWN_TURN}...`, 'info');
  const vmKeys = ['conquest', 'prosperity', 'endurance', 'diplomatic', 'sandbox'];
  const vm = await showModal('🏁 Victory Condition',
    'How will this run be won?\n\nThe goal is tracked in the turn panel and ends the run with a scored summary.',
    vmKeys.map(k => `${VICTORY_MODES[k].icon} ${VICTORY_MODES[k].name} — ${VICTORY_MODES[k].desc}`));
  victoryMode = (rivalSpawnCount === 0 && (vmKeys[vm] === 'conquest' || vmKeys[vm] === 'diplomatic')) ? 'prosperity' : vmKeys[vm];
  logEvent(`${VICTORY_MODES[victoryMode].icon} Goal: ${VICTORY_MODES[victoryMode].name} — ${VICTORY_MODES[victoryMode].desc}`, 'event');
}
async function chooseHeroWithBonus() {
  await selectHeroClass();
  const vb = veteranBonus();
  if (vb) { player.resources.gold += vb; logEvent(`💰 Veteran's purse: +${vb} gold from your lifetime achievements.`, 'success'); }
}
function startMessages() {
  rollForecast();
  logEvent(`🔮 Forecast for next turn: ${nextWorldEvent.icon} ${nextWorldEvent.name} · ${nextWeather.icon} ${nextWeather.name}`, 'info');
  logEvent(`🔑 Map code: ${mapCode} — share it to let friends play this same world.`, 'info');
  logEvent('You arrive at the frontier. The uncharted realm awaits.', 'info');
  logEvent(`${getSeason(1).icon} It is ${getSeason(1).name}. ${getSeason(1).desc}`, 'season');
}
async function initWorld() {
  loadSettings();
  initMobileInterface();
  initV7Controls();
  gameKind = 'standard'; applyMapCode(randomMapCode());
  setupStartHex();
  applySettings();
  const kind = await chooseGameType();
  if (kind === 'loaded') { updateMapCodeUI(); render(); return; }
  setupStartHex();
  if (kind === 'hotseat') {
    const n = await showModal('👥 Pass-and-play', 'How many players? Everyone explores the same map with their own kingdom. After each End Turn, pass the device to the next player.', ['2 players', '3 players', '4 players']) + 2;
    const players = [];
    for (let i = 0; i < n; i++) players.push({ name: ((prompt(`Name for player ${i + 1}:`, `Player ${i + 1}`) || '').trim() || `Player ${i + 1}`).slice(0, 20), score: 0 });
    await chooseRivalsAndGoal();
    startMessages();
    const pristine = JSON.stringify(serializeGame());
    hotseat = { players, current: 0, slots: [] };
    for (let i = 0; i < n; i++) {
      quietLoad = true;
      try { applyLoadDataCore(JSON.parse(pristine)); } finally { quietLoad = false; }
      await showModal('👥 ' + players[i].name, `${players[i].name}, choose your hero.`, ['Choose']);
      await chooseHeroWithBonus();
      hotseat.slots[i] = JSON.stringify(serializeGame());
    }
    quietLoad = true;
    try { applyLoadDataCore(JSON.parse(hotseat.slots[0])); } finally { quietLoad = false; }
    logEvent(`── ${players[0].name}'s turn 1 ──`, 'season');
  } else {
    await chooseHeroWithBonus();
    await chooseRivalsAndGoal();
    startMessages();
  }
  updateMapCodeUI();
  showTip('explore');
  render();
}


// ── Boot ──
(async () => {
  await initWorld();
  centerCamera();
  tickQuests();
  initCollapsiblePanels();
  resize();
})();
