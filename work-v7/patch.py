import re
src = open('/mnt/documents/hexcrawl_mobile_friendly_v6.html', encoding='utf-8').read()
addon = open('/dev-server/work-v7/addon.js', encoding='utf-8').read()

def sub1(old, new):
    global src
    assert old in src, ('missing', old[:90])
    src = src.replace(old, new, 1)

src = re.sub(r'<!-- saved from url=.*?-->\n', '', src, count=1)

# 1. innerHTML += -> insertAdjacentHTML
out = []; i = 0; pat = re.compile(r'(\w+)\.innerHTML \+= ')
count = 0
while True:
    m = pat.search(src, i)
    if not m:
        out.append(src[i:]); break
    out.append(src[i:m.start()])
    j = m.end(); stack = []; depth = 0; k = j
    while True:
        c = src[k]
        top = stack[-1] if stack else None
        if top == '`':
            if c == '\\': k += 2; continue
            if c == '`': stack.pop()
            elif c == '$' and src[k+1] == '{': stack.append('{'); k += 1
        elif top in ("'", '"'):
            if c == '\\': k += 2; continue
            if c == top: stack.pop()
        else:
            if c in '`\'"': stack.append(c)
            elif c == '{': stack.append('{')
            elif c == '}' and top == '{': stack.pop()
            elif c in '([': depth += 1
            elif c in ')]': depth -= 1
            elif c == ';' and depth == 0 and not stack: break
        k += 1
    out.append(f"{m.group(1)}.insertAdjacentHTML('beforeend', {src[j:k]})")
    i = k; count += 1
src = ''.join(out)
print('innerHTML fixes', count)

# 3. seeded RNG
src = src.replace('Math.random()', 'rand()')
sub1("function rng(min, max) {", """let rngState = 1;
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
function rng(min, max) {""")

def cap(n): return n[0].upper() + n[1:]
for name in ['endTurn','exploreHex','castSpell','endGame','checkDeath','buildStructure','buildRoad','useAbility','doResearch','doCraft','rollEquipmentDrop','getBaseAtk','diploChance','ensureFactionFields','sfxCombatHit','sfxCombatWin','sfxLevelUp','sfxError']:
    for pre in ['async function ', 'function ']:
        o = f'\n{pre}{name}('
        if o in src:
            src = src.replace(o, f'\n{pre}base{cap(name)}(', 1); break
    else:
        raise Exception('rename ' + name)

sub1('function saveGame() {', 'function serializeGame() {')
sub1("""  const json = JSON.stringify(data);
  try {
    localStorage.setItem('hexcrawl_save', json);
    lastSaveTurn = player.turn;
    logEvent('Game saved!', 'success');
  } catch(e) {
    downloadSaveFile(json);
  }
}""", "  return data;\n}")
sub1('version: 14,', 'version: SAVE_VERSION,\n    rngState, mapCode, gameKind, uniquesFound: [...uniquesFound], mirrorUsed,')
sub1('function loadGame() {', 'function legacyLoadGame() {')
sub1('function applyLoadData(raw) {\n  try {\n    const data = JSON.parse(raw);', "function applyLoadDataCore(raw) {\n  try {\n    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;\n    Object.keys(player).forEach(k => { if (!(k in data.player)) delete player[k]; });")
sub1("if (data.completedQuestCount) completedQuestCount", "if (data.completedQuestCount !== undefined) completedQuestCount")
sub1("if (data.heroClass) heroClass", "if (data.heroClass !== undefined) heroClass")
sub1("if (data.spellCooldowns) Object.assign(spellCooldowns, data.spellCooldowns);", "spellCooldowns = { ...(data.spellCooldowns || {}) };")
sub1("if (data.jokeItemUses) Object.assign(jokeItemUses, data.jokeItemUses);", "jokeItemUses = { ...(data.jokeItemUses || {}) };")
sub1("if (data.nextWorldEvent) nextWorldEvent", "if (data.nextWorldEvent !== undefined) nextWorldEvent")
sub1("    rivals.forEach(rv => ensureFactionFields(rv));\n    gameEnded = false;",
     "    if (data.mapCode) mapCode = data.mapCode;\n    if (data.gameKind) gameKind = data.gameKind;\n    uniquesFound = new Set(data.uniquesFound || []);\n    mirrorUsed = !!data.mirrorUsed;\n    seedRng(data.rngState || data.seed || 1);\n    rivals.forEach(rv => ensureFactionFields(rv));\n    gameEnded = false;")
sub1("    logEvent('Game loaded!', 'success');\n    render();\n  } catch(e) { logEvent('Load failed: ' + e.message, 'danger'); }",
     "    if (!quietLoad) logEvent('Game loaded!', 'success');\n    render();\n  } catch(e) { throw e; }")
sub1("{ soundEnabled = data.soundEnabled; document.getElementById('sound-toggle').textContent = soundEnabled ? '🔊' : '🔇'; }", "{ soundEnabled = data.soundEnabled; syncSoundButtons(); }")
sub1("if (rv.standing >= 25) return;                       // cordial or better: no raids", "if (rv.standing >= leaderRaidThreshold(rv)) return;   // leader personality sets the raid line")
sub1("const g = 2 + Math.floor(rv.hexes.length / 4);", "const g = 2 + Math.floor(rv.hexes.length / 4) + (rv.leader && rv.leader.trait === 'greedy' ? 1 : 0);")
sub1('${rv.icon} ${rv.name}</div>\n      <div class="diplo-stat">${tier.icon}', '${rv.icon} ${rv.name}</div>\n      ${leaderLine(rv)}\n      <div class="diplo-stat">${tier.icon}')
sub1("  if (item.special === 'vigor') compareText", "  if (item.unique) compareText += `\\n★ ONE OF A KIND: ${item.uniqueDesc}`;\n  if (item.special === 'vigor') compareText")
sub1("    document.getElementById('modal-overlay').style.display = 'flex';\n  });", "    document.getElementById('modal-overlay').style.display = 'flex';\n    setTimeout(() => mb.querySelector('button')?.focus(), 0);\n  });")

start = src.index('// ── Init ──\nasync function initWorld()')
end = src.index('(async () => {\n  await initWorld();')
src = src[:start] + addon + '\n\n// ── Boot ──\n' + src[end:]

sub1('<div id="event-log">', '<div id="event-log" role="log" aria-live="polite" aria-label="Event log">')
sub1('<div id="modal-overlay" style="display: flex;">', '<div id="modal-overlay" style="display: flex;" role="dialog" aria-modal="true" aria-labelledby="modal-title">')
sub1('<canvas id="canvas"></canvas>', '<canvas id="canvas" role="img" aria-label="Hex map. Tap fog next to your land to explore; tap explored hexes to select them."></canvas>')
sub1('<div id="banner-layer"></div>', '<div id="banner-layer" aria-live="assertive"></div>')
sub1('    <button id="sound-toggle" title="Toggle sound">🔊</button>', '    <button id="sound-toggle" title="Toggle sound" aria-label="Toggle sound">🔊</button>\n    <button id="settings-btn" title="Settings" aria-label="Settings">⚙</button>\n    <button id="undo-btn" title="Undo last action" aria-label="Undo last action" disabled>↶</button>')
sub1('      <div id="forecast-display"></div>', '      <div id="forecast-display"></div>\n      <div id="map-code-display"></div>\n      <div id="hotseat-bar" style="display:none"></div>')
sub1('  <button id="mobile-help-btn" type="button" aria-label="Show help">?</button>', '  <button id="mobile-undo-btn" type="button" aria-label="Undo last action" disabled>↶</button>\n  <button id="mobile-settings-btn" type="button" aria-label="Settings">⚙</button>\n  <button id="mobile-help-btn" type="button" aria-label="Show help">?</button>')
sub1('<script>', '''<div id="settings-overlay" role="dialog" aria-modal="true" aria-labelledby="settings-title">
  <div id="settings-box">
    <h2 id="settings-title">⚙ Settings</h2>
    <div id="settings-body"></div>
    <button id="settings-close" type="button">Close</button>
  </div>
</div>
<div id="tip-box" role="status" aria-live="polite"><span id="tip-text"></span><div><button id="tip-ok" type="button">Got it</button><button id="tip-off" type="button">Hide tips</button></div></div>
<div id="debug-panel" aria-label="Developer tools">
  <strong>🛠️ Dev</strong>
  <button data-debug="res">+50 all</button><button data-debug="heal">Heal+AP</button><button data-debug="xp">Level up</button>
  <button data-debug="reveal">Reveal</button><button data-debug="wonder">Wonder</button><button data-debug="item">Item</button>
  <button data-debug="unique">Unique</button><button data-debug="rivals">Rivals</button><button data-debug="turns">+5 turns</button>
</div>
<script>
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
   ═══════════════════════════════════════════════════════════════════════ */''')

css = '''
/* ── v7: settings, tips, undo, debug, accessibility ── */
#settings-btn, #undo-btn { position: absolute; top: 10px; background: #0f3460; color: #e94560; border: 1px solid #e94560; border-radius: 50%; width: 28px; height: 28px; font-size: 0.85em; cursor: pointer; z-index: 20; }
#settings-btn { right: 82px; } #undo-btn { right: 118px; }
#undo-btn:disabled, #mobile-undo-btn:disabled { opacity: 0.35; cursor: default; }
#settings-overlay { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.7); z-index: 1200; align-items: center; justify-content: center; padding: 16px; }
#settings-box { background: #16213e; border: 2px solid #e94560; border-radius: 10px; padding: 18px; max-width: 420px; width: 100%; max-height: 90vh; overflow-y: auto; }
#settings-box h2 { color: #e94560; margin-bottom: 10px; }
.settings-row { display: flex; align-items: center; gap: 8px; padding: 9px 0; border-bottom: 1px solid #0f3460; cursor: pointer; font-size: 0.95em; }
.settings-row input { width: 20px; height: 20px; }
.settings-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 12px 0; }
.settings-actions button, #settings-close, #tip-box button, #debug-panel button { background: #0f3460; color: #e0e0e0; border: 1px solid #e94560; border-radius: 6px; padding: 8px; cursor: pointer; font-size: 0.85em; }
#settings-close { width: 100%; }
.settings-note { font-size: 0.8em; color: #9fb3c8; }
#tip-box { display: none; position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); width: min(520px, 92vw); background: #0f3460; border: 2px solid #f0c040; border-radius: 10px; padding: 12px 14px; z-index: 1100; gap: 10px; align-items: center; flex-wrap: wrap; box-shadow: 0 6px 24px rgba(0,0,0,0.5); font-size: 0.9em; }
#tip-box > div { display: flex; gap: 6px; margin-left: auto; }
#debug-panel { display: none; position: fixed; left: 8px; bottom: 8px; z-index: 1050; flex-wrap: wrap; gap: 4px; max-width: 330px; background: rgba(15,52,96,0.95); border: 1px dashed #f0c040; border-radius: 8px; padding: 6px; font-size: 0.75em; align-items: center; }
#debug-panel button { padding: 4px 6px; font-size: 1em; }
#map-code-display, #hotseat-bar { font-size: 0.75em; color: #9fb3c8; margin-top: 3px; }
#hotseat-bar { color: #f0c040; font-weight: bold; }
body.hotseat-hidden #canvas-wrap, body.hotseat-hidden #sidebar { filter: blur(14px) brightness(0.4); }
body.large-text #sidebar, body.large-text #modal, body.large-text #settings-box, body.large-text #tip-box { zoom: 1.18; }
button:focus-visible, input:focus-visible { outline: 3px solid #f0c040; outline-offset: 2px; }
body.mobile-interface #settings-btn, body.mobile-interface #undo-btn { display: none; }
body.mobile-interface #tip-box { bottom: calc(80px + env(safe-area-inset-bottom)); }
'''
sub1('</style>', css + '</style>')
open('/dev-server/work-v7/hexcrawler.html', 'w', encoding='utf-8').write(src)
print('ok', len(src.splitlines()))
src = open('/dev-server/work-v7/hexcrawler.html', encoding='utf-8').read()
src = src.replace("function canLearnSchool(s){ return !s.school || unlockedSchools.has(s.school) || unlockedSchools.size < MAX_SPELL_SCHOOLS; }\n", "", 1)
src = src.replace("function canLearnSchool(school) {\n  if (!school) return true;", "function canLearnSchool(school) {\n  if (school && typeof school === 'object') school = school.school;  // accepts a spell or a school name\n  if (!school) return true;", 1)
open('/dev-server/work-v7/hexcrawler.html', 'w', encoding='utf-8').write(src)
