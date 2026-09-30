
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
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = evt => applyLoadData(evt.target.result);
    reader.onerror = () => showModal('⚠️ Could not read file', 'That file could not be opened.', ['OK']);
    reader.readAsText(file);
  });
  input.click();
}
async function loadGame() {
  let hasLocal = false;
  try { hasLocal = !!localStorage.getItem('hexcrawl_save'); } catch (e) {}
  const opts = hasLocal ? ['From this browser', 'From a save file', 'Cancel'] : ['From a save file', 'Cancel'];
  const c = await showModal('📂 Load Game', hasLocal ? 'Where should the save come from?' : 'No save found in this browser. Choose a save file instead?', opts);
  const pick = opts[c];
  if (pick === 'From this browser') return applyLoadData(localStorage.getItem('hexcrawl_save'));
  if (pick === 'From a save file') { loadFromFile(); return 'file'; }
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
    if (c === 4) { const r = await loadGame(); if (r === true) return 'loaded'; if (r === 'file') return 'file'; continue; }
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
  if (kind === 'file') {
    // file picker is open; keep a playable default game underneath in case it is cancelled
    gameKind = 'standard'; applyMapCode(randomMapCode());
  }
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
