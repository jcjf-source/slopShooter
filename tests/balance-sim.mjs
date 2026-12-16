// Squad Surge — Headless Balance & Gameplay Tuning Simulator
// Usage:
//   npm run sim                                   (Full balance dashboard: 4 policies + 6-weapon parity + wave telemetry)
//   npm run sim:deep                              (Ultra-fast Wave 1..1000 deep scaling & overflow simulator)
//   npm run sim -- --mode=deep --max-wave=5000    (Deep macro sim up to any wave in milliseconds!)
//   npm run sim -- --mode=policies --runs=5 --fast
//   npm run sim -- --mode=weapons --runs=3
//   npm run sim -- --mode=waves --policy=balanced --max-wave=25 --fast

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

import { Game } from '../src/game.js';
import { WEAPONS, WEAPON_MAP, RARITIES, ENEMY_TYPES, UPGRADES, ASCENSION_NODES, computeWeaponProfile, getStatSynergy } from '../src/data.js';
import { Boss, GatePair, armorTaken } from '../src/entities.js';
import { DIVIDER_X, DIVIDER_Y_MAX, clamp, fmtNum, waveScale, weightedPick } from '../src/utils.js';

// ============================================================================
// Deterministic Mulberry32 PRNG
// ============================================================================
const ORIG_RANDOM = Math.random;
function setSeed(seed) {
  let a = seed >>> 0;
  Math.random = function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function restoreRandom() {
  Math.random = ORIG_RANDOM;
}

// ============================================================================
// CLI Argument Parser
// ============================================================================
function parseArgs(argv) {
  const opts = {
    mode: 'full',       // full | policies | weapons | waves | deep
    policy: 'balanced', // afk | casual | balanced | greedy
    runs: 3,
    maxWave: 15,
    maxSeconds: 600,
    seed: 1337,
    fast: false,
    json: false,
    immortal: false,
  };
  for (const arg of argv) {
    if (arg === '--json') opts.json = true;
    else if (arg === '--fast') opts.fast = true;
    else if (arg === '--immortal') opts.immortal = true; // deep mode: never die, just check 1..max-wave for overflow
    else if (arg.startsWith('--mode=')) opts.mode = arg.slice(7);
    else if (arg.startsWith('--policy=')) opts.policy = arg.slice(9);
    else if (arg.startsWith('--runs=')) opts.runs = Math.max(1, Number(arg.slice(7)) || 1);
    else if (arg.startsWith('--max-wave=')) opts.maxWave = Math.max(1, Number(arg.slice(11)) || 15);
    else if (arg.startsWith('--max-seconds=')) opts.maxSeconds = Math.max(10, Number(arg.slice(14)) || 600);
    else if (arg.startsWith('--seed=')) opts.seed = Number(arg.slice(7)) || 1337;
  }
  return opts;
}

// ============================================================================
// Headless Game Harness
// ============================================================================
function createHeadlessGame() {
  const renderer = {
    supported: true, scroll: 0, time: 0, chromatic: 0, overdrive: 0, bossDanger: 0,
    setBiome() {}, updateCamera() {}, getSurfaceHeight() { return 0; },
    project(x, y) { return { x, y, s: 1, visible: true }; },
    unproject(x, y) { return { x, y }; },
    beginFrame() {}, pushMesh() {}, pushGate() {}, pushGlow() {}, pushStreak() {}, pushRing() {}, render() {},
  };
  const overlay = { draw() {} };
  const audio = new Proxy({
    gateClaim() {}, gateTick() {},
  }, {
    get(target, prop) { return prop in target ? target[prop] : () => {}; },
  });
  const ui = {
    toast() {}, showBanner() {}, showDraft() {}, hideDraft() {}, showRoutes() {},
    showGameOver() {}, syncOverlays() {}, updateHud() {}, syncButtons() {},
  };
  const input = {
    moveX: 0, moveY: 0,
    axis() { return { x: this.moveX, y: this.moveY }; },
    pointer: { x: 200, y: 200, hasMoved: false },
    touch: { active: false },
  };
  store.clear();
  const game = new Game(renderer, overlay, audio, ui);
  return { game, input };
}

// Smart perk priority for AI players
const PERK_PRIORITY = [
  'multishot', 'overclock', 'heavy', 'supercrit', 'reinforce',
  'chain', 'drones', 'homing', 'pierce_all', 'ricochet', 'execute', 'boss_slayer',
];

const PERK_STAT_MAP = { heavy: 'dmg', overclock: 'rof', supercrit: 'crit', multishot: 'triple' };

function isGateBeneficial(gp, game, lockedWeapon = null) {
  if (!gp || !gp.slot || gp.slot.claimed) return false;
  if (gp.slot.weapon) {
    if (lockedWeapon && gp.slot.weapon !== lockedWeapon) return false;
    if (gp.slot.weapon === game.weaponId) return true;
    // Only swap to a different weapon if it improves or matches our current build
    const curW = WEAPON_MAP[game.weaponId];
    const newW = WEAPON_MAP[gp.slot.weapon];
    const curP = computeWeaponProfile(curW, game.stats);
    const newP = computeWeaponProfile(newW, game.stats);
    const curScore = curP.effDmg * curP.effRof * (1 + curP.effCrit * (curP.effCritMult - 1));
    const newScore = newP.effDmg * newP.effRof * (1 + newP.effCrit * (newP.effCritMult - 1));
    return newScore >= curScore * 0.95 || (gp.slot.rar > game.weaponRar && newScore >= curScore * 0.85);
  }
  if (gp.slot.def) {
    return getStatSynergy(game.weaponId, gp.slot.def.id) !== 'nerf';
  }
  return true;
}

function chooseBestDraft(choices, policy, weaponId) {
  if (policy === 'afk') return 0;
  if (policy === 'random' || policy === 'all_gates') return Math.floor(Math.random() * choices.length);
  let bestIdx = 0, bestScore = -999;
  for (let i = 0; i < choices.length; i++) {
    const p = choices[i];
    const rank = PERK_PRIORITY.indexOf(p.id);
    let score = policy === 'casual' ? 0 : (rank === -1 ? 0 : PERK_PRIORITY.length - rank);
    if (PERK_STAT_MAP[p.id]) {
      const syn = getStatSynergy(weaponId, PERK_STAT_MAP[p.id]);
      if (syn === 'best') score += 12;
      else if (syn === 'nerf') score -= 50;
    }
    if (score > bestScore) { bestScore = score; bestIdx = i; }
  }
  return bestIdx;
}

// ============================================================================
// AI Player Controller (simulates real human movement, lane switching & choices)
// ============================================================================
function drivePlayer(game, input, policy, lockedWeapon = null) {
  const sq = game.squad;
  input.moveX = 0;
  input.moveY = 0;

  if (policy === 'afk') {
    game.autoAim = true;
    return;
  }

  game.autoAim = true;

  // Recruit soldiers with coins when affordable
  if (policy === 'random') {
    if (game.coins >= game.getRecruitCost() && Math.random() < 0.05) game.recruit();
  } else if (policy === 'balanced' || policy === 'greedy' || policy === 'all_gates' || policy === 'no_gates' || (policy === 'casual' && game.coins >= game.getRecruitCost() * 1.4)) {
    if (game.coins >= game.getRecruitCost()) game.recruit();
  }

  // Trigger Overdrive on bosses or dense threats
  if (game.odCharge >= 100 && game.overdrive <= 0) {
    if (policy === 'random' ? Math.random() < 0.05 : (game.boss || game.enemies.length >= 18)) game.triggerOverdrive();
  }

  // Measure closest left-lane threat & breached threats
  let maxEnemyY = -999;
  let nearestThreat = null;
  let nearestThreatDist = Infinity;
  for (const e of game.enemies) {
    if (e.y > maxEnemyY) maxEnemyY = e.y;
    const d = Math.hypot(e.x - sq.x, e.y - sq.y);
    if (d < nearestThreatDist) { nearestThreatDist = d; nearestThreat = e; }
  }

  // Find best upcoming right-side gate & detect any approaching avoided gate to dodge
  let nextGate = null;
  let nerfGateIncoming = false;
  for (const gp of game.gates) {
    if (gp.slot.claimed) continue;
    let wantGate;
    if (policy === 'all_gates') {
      wantGate = true; // Silly bot: grabs EVERY gate, nerfs and all!
    } else if (policy === 'no_gates') {
      wantGate = false; // Silly bot: refuses to ever touch a gate!
    } else if (policy === 'random') {
      if (gp._randWant === undefined) gp._randWant = Math.random() < 0.5;
      wantGate = gp._randWant;
    } else {
      wantGate = isGateBeneficial(gp, game, lockedWeapon);
    }
    if (!wantGate) {
      if (gp.y > sq.y - 165 && gp.y < sq.y + 45) nerfGateIncoming = true;
      continue;
    }
    if (gp.y > -260 && gp.y < sq.y + 24) {
      if (!nextGate || gp.y > nextGate.y) nextGate = gp;
    }
  }

  // Decide target (tx, ty) based on playstyle
  let tx = 200;
  let ty = 690;

  if (policy === 'no_gates') {
    // Strictly stays on Left Combat Lane, kites hordes, never grabs a single gate
    tx = nearestThreat ? clamp(nearestThreat.x < 190 ? 270 : 120, 70, 325) : 200;
    ty = maxEnemyY > 560 ? 745 : 675;
  } else if (policy === 'all_gates') {
    // Rushes every single right-side gate indiscriminately (even nerfs!)
    if (nextGate) {
      tx = nextGate.cx;
      ty = nextGate.y > sq.y - 90 ? clamp(nextGate.y, 560, 760) : 680;
    } else {
      tx = nearestThreat ? clamp(nearestThreat.x < 190 ? 270 : 120, 70, 325) : 200;
      ty = maxEnemyY > 560 ? 745 : 675;
    }
  } else if (policy === 'random') {
    // Chaotic: flips a coin per gate and wanders randomly when idle
    if (nerfGateIncoming) {
      tx = 180;
      ty = 700;
    } else if (nextGate) {
      tx = nextGate.cx;
      ty = clamp(nextGate.y + 40, 560, 750);
    } else {
      tx = 190 + Math.sin(game.time * 2.3) * 110;
      ty = 660 + Math.cos(game.time * 1.7) * 70;
    }
  } else if (nerfGateIncoming) {
    // Dodge back to the Left Combat Lane so we never touch a nerf or off-build gate
    tx = nearestThreat ? clamp(nearestThreat.x < 190 ? 270 : 120, 70, 315) : 200;
    ty = Math.max(DIVIDER_Y_MAX + 65, 690);
  } else if (policy === 'greedy') {
    // Camps right lane for beneficial gates unless enemies breach past the divider
    const breached = maxEnemyY > DIVIDER_Y_MAX + 30;
    if (nextGate && !breached) {
      tx = nextGate.cx;
      ty = clamp(nextGate.y + 180, 580, 750);
    } else if (nearestThreat && breached) {
      tx = clamp(nearestThreat.x < 220 ? 290 : 120, 60, 330);
      ty = 720;
    } else {
      tx = nextGate ? nextGate.cx : 200;
      ty = 690;
    }
  } else if (policy === 'balanced') {
    // Smart tradeoff: shift Right to pump & claim beneficial gates when Left horde isn't immediately breaching
    const safeToGoRight = maxEnemyY < (game.boss ? 560 : 510) || (nextGate && nextGate.y > sq.y - 120 && maxEnemyY < 610);
    if (nextGate && safeToGoRight) {
      tx = nextGate.cx;
      ty = nextGate.y > sq.y - 80 ? clamp(nextGate.y, 560, 760) : 680;
    } else {
      // Hold Left lane & kite laterally away from closest enemy
      tx = nearestThreat ? clamp(nearestThreat.x < 190 ? 270 : 120, 70, 325) : 200;
      ty = maxEnemyY > 560 ? 745 : 675;
    }
  } else if (policy === 'casual') {
    // Mostly stays Left, occasionally grabs a beneficial gate that's about to pass if horde is calm
    if (nextGate && nextGate.y > 420 && maxEnemyY < 470) {
      tx = nextGate.cx;
      ty = 695;
    } else {
      tx = 200 + Math.sin(game.time * 0.9) * 80;
      ty = 695;
    }
  }

  // Steer smoothly toward (tx, ty) while routing below DIVIDER_Y_MAX to cross lanes
  const crossingLanes = (sq.x < DIVIDER_X && tx >= DIVIDER_X) || (sq.x >= DIVIDER_X && tx < DIVIDER_X);
  if (crossingLanes && sq.y < DIVIDER_Y_MAX + 30) {
    ty = DIVIDER_Y_MAX + 60;
    tx = sq.x;
  }

  const dx = tx - sq.x;
  const dy = ty - sq.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 10) {
    input.moveX = clamp(dx / dist, -1, 1);
    input.moveY = clamp(dy / dist, -1, 1);
  }
}

// ============================================================================
// Single Run Simulator
// ============================================================================
function simulateRun({ policy = 'balanced', seed = 1337, maxWave = 15, maxSeconds = 600, lockedWeapon = null, fast = false, existingGame = null, startWave = 1 } = {}) {
  setSeed(seed);
  let game, input;
  if (existingGame) {
    game = existingGame.game;
    input = existingGame.input;
  } else {
    ({ game, input } = createHeadlessGame());
  }
  if (fast) {
    // Strip pure-visual allocations (sparks, rings, floatTexts, beams) for ~4x faster real-physics sim
    game.spawnSpark = () => {};
    game.spawnGlowParticle = () => {};
    game.spawnRing = () => {};
    game.addFloatText = () => {};
    game.beams.push = () => 0;
  }
  if(lockedWeapon) {
    game.save.kills=120000;
    game.plan.kit=lockedWeapon;
  }
  game.startRun(startWave);
  if (lockedWeapon) {
    game.weaponId = lockedWeapon;
    game.weaponRar = 0;
    game.weaponMk = 1;
  }

  const dt = fast ? 1 / 20 : 1 / 30;
  const maxSteps = Math.floor(maxSeconds / dt);

  let curWave = 1;
  let waveStartTime = 0;
  let waveStartKills = 0;
  let waveStartSquad = game.squad.count;
  let waveGatesClaimed = 0;
  let waveGateTiers = 0;
  let totalGatesClaimed = 0;
  let totalGateTiers = 0;
  let peakSquad = game.squad.count;
  let dpsAtW5 = 0;
  let bossStartTime = null;
  let bossKills = 0;
  let draftsPicked = 0;
  const waveLog = [];

  // Track gate claims & evolutions via lightweight wrapper
  const origGateClaim = game.audio.gateClaim;
  game.audio.gateClaim = () => {
    waveGatesClaimed++;
    totalGatesClaimed++;
    origGateClaim();
  };
  const origGateTick = game.audio.gateTick;
  game.audio.gateTick = () => {
    waveGateTiers++;
    totalGateTiers++;
    origGateTick();
  };

  const t0 = performance.now();
  let steps = 0;

  for (let s = 0; s < maxSteps; s++) {
    if (game.state === 'over') break;
    if (game.state === 'route') game.chooseRoute(0);
    if (game.state === 'victory') {
      if(maxWave===100)break;
      game.overrun();
    }
    if (game.wave > maxWave) break;

    if (game.state === 'draft' && game.draftChoices.length > 0) {
      const idx = chooseBestDraft(game.draftChoices, policy, game.weaponId);
      game.pickDraft(idx);
      draftsPicked++;
      continue;
    }

    if (lockedWeapon && game.weaponId !== lockedWeapon) {
      game.weaponId = lockedWeapon;
    }

    drivePlayer(game, input, policy, lockedWeapon);
    game.update(dt, input);
    steps++;

    if (game.squad.count > peakSquad) peakSquad = game.squad.count;
    if (game.boss && bossStartTime === null) bossStartTime = game.time;
    if (!game.boss && bossStartTime !== null) {
      bossKills++;
      bossStartTime = null;
    }

    // Record completed wave telemetry
    if (game.wave > curWave) {
      if (curWave === 5) dpsAtW5 = Math.round(game.estimateDps() * 4);
      waveLog.push({
        wave: curWave,
        clearSec: +(game.time - waveStartTime).toFixed(1),
        squadEnd: game.squad.count,
        squadDelta: game.squad.count - waveStartSquad,
        estDps: Math.round(game.estimateDps() * 4),
        kills: game.kills - waveStartKills,
        gatesClaimed: waveGatesClaimed,
        gateEvos: waveGateTiers,
        level: game.level,
        weapon: game.weaponId,
        isBoss: curWave % 5 === 0,
      });
      curWave = game.wave;
      waveStartTime = game.time;
      waveStartKills = game.kills;
      waveStartSquad = game.squad.count;
      waveGatesClaimed = 0;
      waveGateTiers = 0;
    }
  }

  const simMs = performance.now() - t0;
  restoreRandom();

  const survived = game.state !== 'over' && game.wave > maxWave;
  return {
    policy,
    lockedWeapon,
    seed,
    survived,
    waveReached: Math.min(game.wave, maxWave),
    diedOnWave: game.state === 'over' ? game.wave : null,
    durationSec: +game.time.toFixed(1),
    kills: game.kills,
    bossKills,
    peakSquad,
    endSquad: game.squad.count,
    level: game.level,
    draftsPicked,
    totalGatesClaimed,
    totalGateTiers,
    dpsAtW5: dpsAtW5 || Math.round(game.estimateDps() * 4),
    endWeapon: game.weaponId,
    simMs: +simMs.toFixed(1),
    msPerFrame: +(simMs / Math.max(1, steps)).toFixed(4),
    waveLog,
  };
}

// ============================================================================
// Formatting & Diagnostics
// ============================================================================
function avg(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function pad(str, len, right = false) {
  const s = String(str);
  return right ? s.padStart(len) : s.padEnd(len);
}

function printPolicySummary(resultsByPolicy) {
  console.log('\n=== 1. PLAYSTYLE COMPARISON (Wave 1..' + resultsByPolicy.maxWave + ') ===');
  console.log(
    pad('Policy', 11) +
    pad('Win%', 7, true) +
    pad('AvgWave', 9, true) +
    pad('Time(s)', 9, true) +
    pad('Kills', 8, true) +
    pad('PeakSq', 8, true) +
    pad('Gates', 7, true) +
    pad('Evos', 7, true) +
    pad('Lvl', 6, true) +
    pad('Bosses', 8, true)
  );
  console.log('-'.repeat(80));
  for (const [policy, runs] of Object.entries(resultsByPolicy.groups)) {
    const winPct = Math.round((runs.filter((r) => r.survived).length / runs.length) * 100);
    console.log(
      pad(policy, 11) +
      pad(`${winPct}%`, 7, true) +
      pad(avg(runs.map((r) => r.waveReached)).toFixed(1), 9, true) +
      pad(avg(runs.map((r) => r.durationSec)).toFixed(1), 9, true) +
      pad(Math.round(avg(runs.map((r) => r.kills))), 8, true) +
      pad(Math.round(avg(runs.map((r) => r.peakSquad))), 8, true) +
      pad(avg(runs.map((r) => r.totalGatesClaimed)).toFixed(1), 7, true) +
      pad(avg(runs.map((r) => r.totalGateTiers)).toFixed(1), 7, true) +
      pad(avg(runs.map((r) => r.level)).toFixed(1), 6, true) +
      pad(avg(runs.map((r) => r.bossKills)).toFixed(1), 8, true)
    );
  }
}

function printWeaponParity(weaponGroups) {
  console.log('\n=== 2. WEAPON PARITY BENCHMARK (Balanced AI, Locked Weapon) ===');
  const rows = Object.entries(weaponGroups).map(([id, runs]) => ({
    id,
    winPct: Math.round((runs.filter((r) => r.survived).length / runs.length) * 100),
    avgWave: avg(runs.map((r) => r.waveReached)),
    avgKills: avg(runs.map((r) => r.kills)),
    avgTime: avg(runs.map((r) => r.durationSec)),
    avgPeakSq: avg(runs.map((r) => r.peakSquad)),
    avgEvos: avg(runs.map((r) => r.totalGateTiers)),
  }));
  const sortedKills = [...rows.map((r) => r.avgKills)].sort((a, b) => a - b);
  const medKills = sortedKills[Math.floor(sortedKills.length / 2)] || 1;

  console.log(
    pad('Weapon', 13) +
    pad('Win%', 7, true) +
    pad('AvgWave', 9, true) +
    pad('Kills', 8, true) +
    pad('PeakSq', 8, true) +
    pad('Evos', 7, true) +
    pad('RelPower', 10, true) +
    '  Status'
  );
  console.log('-'.repeat(76));
  for (const r of rows) {
    const ratio = r.avgKills / Math.max(1, medKills);
    const status = ratio > 1.35 ? '⚠ STRONG' : ratio < 0.7 ? '⚠ WEAK' : '✓ OK';
    console.log(
      pad(r.id, 13) +
      pad(`${r.winPct}%`, 7, true) +
      pad(r.avgWave.toFixed(1), 9, true) +
      pad(Math.round(r.avgKills), 8, true) +
      pad(Math.round(r.avgPeakSq), 8, true) +
      pad(r.avgEvos.toFixed(1), 7, true) +
      pad(`${(ratio * 100).toFixed(0)}%`, 10, true) +
      `  ${status}`
    );
  }
  return rows;
}

function printWaveTelemetry(runs, policy) {
  console.log(`\n=== 3. WAVE-BY-WAVE TELEMETRY (${policy} AI, avg of ${runs.length} runs) ===`);
  const byWave = new Map();
  for (const r of runs) {
    for (const w of r.waveLog) {
      if (!byWave.has(w.wave)) byWave.set(w.wave, []);
      byWave.get(w.wave).push(w);
    }
  }
  console.log(
    pad('Wave', 7) +
    pad('Clear(s)', 10, true) +
    pad('Squad', 8, true) +
    pad('EstDPS', 9, true) +
    pad('Kills', 7, true) +
    pad('Gates', 7, true) +
    pad('Evos', 7, true) +
    pad('Lvl', 6, true) +
    '  Notes'
  );
  console.log('-'.repeat(76));
  for (const [wave, list] of [...byWave.entries()].sort((a, b) => a[0] - b[0])) {
    const clearSec = avg(list.map((x) => x.clearSec));
    const sq = Math.round(avg(list.map((x) => x.squadEnd)));
    const dps = Math.round(avg(list.map((x) => x.estDps)));
    const kills = Math.round(avg(list.map((x) => x.kills)));
    const gates = avg(list.map((x) => x.gatesClaimed)).toFixed(1);
    const evos = avg(list.map((x) => x.gateEvos)).toFixed(1);
    const lvl = avg(list.map((x) => x.level)).toFixed(1);
    const notes = [];
    if (wave % 5 === 0) notes.push('BOSS');
    if (clearSec < 7) notes.push('⚠ FAST');
    if (clearSec > 38) notes.push('⚠ SLOW');
    console.log(
      pad(`W${wave}`, 7) +
      pad(clearSec.toFixed(1), 10, true) +
      pad(sq, 8, true) +
      pad(dps, 9, true) +
      pad(kills, 7, true) +
      pad(gates, 7, true) +
      pad(evos, 7, true) +
      pad(lvl, 6, true) +
      (notes.length ? '  ' + notes.join(' ') : '')
    );
  }
}

function collectWarnings(policyGroups, weaponRows) {
  const warnings = [];
  if (policyGroups.afk) {
    const afkWave = avg(policyGroups.afk.map((r) => r.waveReached));
    if (afkWave >= 5) warnings.push(`AFK player survives to Wave ${afkWave.toFixed(1)} — early waves may be too easy.`);
  }
  if (policyGroups.balanced && policyGroups.greedy) {
    const balWave = avg(policyGroups.balanced.map((r) => r.waveReached));
    const grdWave = avg(policyGroups.greedy.map((r) => r.waveReached));
    if (grdWave > balWave + 1.5) {
      warnings.push(`Greedy right-lane camping (${grdWave.toFixed(1)}) beats Balanced play (${balWave.toFixed(1)}) — increase left horde breach pressure.`);
    }
    const balEvos = avg(policyGroups.balanced.map((r) => r.totalGateTiers)) / Math.max(1, balWave);
    if (balEvos < 0.3) warnings.push(`Gate evolutions are rare (${balEvos.toFixed(2)}/wave) — consider lowering Gate chargeReq.`);
    if (balEvos > 3.5) warnings.push(`Gate evolutions are very rapid (${balEvos.toFixed(2)}/wave) — consider raising Gate chargeReq.`);
  }
  if (weaponRows) {
    const sorted = [...weaponRows.map((r) => r.avgKills)].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)] || 1;
    for (const r of weaponRows) {
      const ratio = r.avgKills / med;
      if (ratio > 1.35) warnings.push(`Weapon "${r.id}" overperforms (${Math.round(ratio * 100)}% of median kills).`);
      if (ratio < 0.70) warnings.push(`Weapon "${r.id}" underperforms (${Math.round(ratio * 100)}% of median kills).`);
    }
  }
  return warnings;
}

// ============================================================================
// Ultra-Fast Deep-Wave Macro Simulator (Wave 1 -> 1,000+ in milliseconds!)
// Uses exact Game, waveScale, ENEMY_TYPES, Boss, GatePair, RARITIES & Build formulas
// ============================================================================
function simulateDeepMacro({ policy = 'balanced', seed = 1337, maxWave = 1000, lockedWeapon = null, immortal = false, existingGame = null, startWave = 1, freezeAtWave = null } = {}) {
  setSeed(seed);
  const game = existingGame || createHeadlessGame().game;
  if(lockedWeapon) {
    game.save.kills=120000;
    game.plan.kit=lockedWeapon;
  }
  game.startRun(startWave);
  if (lockedWeapon) {
    game.weaponId = lockedWeapon;
    game.weaponRar = 0;
    game.weaponMk = 1;
  }

  const t0 = performance.now();
  const milestones = new Set([1, 5, 10, 25, 50, 75, 100, 150, 200, 300, 500, 750, 1000, maxWave]);
  const snapshots = [];
  const anomalies = [];
  let diedOnWave = null;
  let totalKills = 0;
  let totalBosses = 0;

  for (let w = startWave; w <= maxWave; w++) {
    game.wave = w;
    game.run.levelsThisWave=0;
    game.diff = waveScale(w);
    const isBoss = w % 5 === 0;
    const enemyCount = 1800;

    // Compute exact expected wave HP, enemy damage, and coin yield using real ENEMY_TYPES weights
    const avail = Object.entries(ENEMY_TYPES).filter(([, def]) => w >= def.minWave);
    let waveHp = 0, waveCoins = 0, avgEnemyDmg = 0;
    const sampleN = Math.min(enemyCount, 40);
    for (let i = 0; i < sampleN; i++) {
      const [, def] = weightedPick(avail, ([k]) => {
        if (k === 'zombie') return Math.max(24, 72 - w * 0.45);
        if (k === 'runner') return 18 + Math.min(26, w * 0.4);
        if (k === 'tank') return 8 + Math.min(20, w * 0.35);
        if (k === 'shooter') return 12 + Math.min(22, w * 0.35);
        if (k === 'splitter') return 9 + Math.min(18, w * 0.25);
        if (k === 'brute') return 4 + Math.min(14, w * 0.2);
        if (k === 'sniper') return 6 + Math.min(16, w * 0.22);
        return 4;
      });
      waveHp += def.hp * game.diff.hp;
      waveCoins += def.coins * game.diff.coin;
      avgEnemyDmg += def.dmg * game.diff.dmg;
    }
    const scaleFactor = enemyCount / sampleN;
    waveHp *= scaleFactor;
    waveCoins *= scaleFactor;
    avgEnemyDmg /= sampleN;

    let bossHp = 0;
    if (isBoss) {
      const boss = new Boss(w, Math.floor(w / 5), game);
      bossHp = boss.maxHp;
    }

    // Right-side gates arrive DURING the wave (3 regular, 4 boss) alongside mid-wave kills, coins, recruits & drafts!
    const minRar = game.pendingBossReward ? Math.min(4, 2 + Math.floor(w / 25)) : 0;
    game.pendingBossReward = false;
    const numGates = isBoss ? 4 : 3;
    const weaponIdx = (w - 1) % numGates;
    const usedIds = [];
    const totalHp = waveHp + bossHp;
    let remHp = totalHp;
    let elapsedTtk = 0;
    let realDps = Math.max(1, game.estimateDps() * 4);
    const safeWindow = isBoss ? 68 : 44; // half-speed slow-marching hordes take ~44s to overwhelm the bridge
    let waveDead = false;

    for (let gi = 0; gi < numGates; gi++) {
      // Mid-wave combat slice before this gate arrives (factoring pierce & blast AoE into dense 1800-enemy hordes)
      const wDef = WEAPON_MAP[game.weaponId];
      const hordeMult = 1 + Math.min(6, (wDef.pierce + game.perks.pierce) * 0.75) + (wDef.blast > 0 ? wDef.blast * 0.055 : 0);
      realDps = Math.max(1, game.estimateDps() * 4 * hordeMult);
      const sliceHp = totalHp / numGates;
      const sliceTtk = sliceHp / realDps;
      elapsedTtk += sliceTtk;
      remHp = Math.max(0, remHp - sliceHp);

      if (!Number.isFinite(realDps) || !Number.isFinite(totalHp) || !Number.isFinite(game.squad.count)) {
        anomalies.push(`Wave ${w}: Numeric overflow (DPS=${realDps}, HP=${totalHp}, Squad=${game.squad.count})`);
        diedOnWave = w;
        waveDead = true;
        break;
      }

      // Apply mid-wave attrition if cumulative TTK exceeds the bridge approach window
      if (elapsedTtk > safeWindow) {
        const excessSec = Math.min(sliceTtk, elapsedTtk - safeWindow);
        const incomingDmg = excessSec * avgEnemyDmg * (isBoss ? 2.4 : 1.6);
        const armorMult = armorTaken(game.stats.armor);
        const lostSoldiers = Math.ceil((incomingDmg * armorMult) / 30);
        game.squad.lose(lostSoldiers);
        if (immortal && game.squad.count <= 0) game.squad.add(1);
        if (game.squad.count <= 0) {
          diedOnWave = w;
          const partialKills = Math.round(enemyCount * Math.min(1, (safeWindow * realDps) / Math.max(1, totalHp)));
          totalKills += partialKills;
          snapshots.push({
            wave: w, ttk: +elapsedTtk.toFixed(1), squad: 0, dps: realDps,
            waveHp: totalHp, weapon: game.weaponId, rar: RARITIES[game.weaponRar].name,
            mk: game.weaponMk, level: game.level, note: 'DIED',
          });
          waveDead = true;
          break;
        }
      }

      // Mid-wave kills, coins, Auto-Recruit & Level-Up Perks (skipped once frozen at freezeAtWave!)
      const isFrozen = freezeAtWave !== null && w > freezeAtWave;
      if (!isFrozen) {
        const sliceCoins = (waveCoins / numGates) * game.stats.coinMult;
        game.coins += sliceCoins;
        game.xp += sliceCoins * 0.42 * game.stats.xpMult;
        let recruitsSlice = 0;
        while (policy !== 'afk' && game.coins >= game.getRecruitCost() && recruitsSlice < 4) {
          game.recruit();
          recruitsSlice++;
        }
        while (game.xp >= game.xpNext) {
          game.xp -= game.xpNext;
          game.level++;
          game.xpNext = Math.floor(55 * Math.pow(game.level, 1.55));
          game.squad.add(1);
          game.pendingDrafts++;
          game.openDraft();
          if (game.state === 'draft' && game.draftChoices.length > 0) {
            game.pickDraft(chooseBestDraft(game.draftChoices, policy, game.weaponId));
          }
        }
      }

      // Claim & pump arriving Right-Lane Gate (skipped once frozen at freezeAtWave!)
      const gp = new GatePair(w, game, minRar, -200, usedIds, gi === weaponIdx);
      usedIds.push(gp.slot.def.id);
      if (isFrozen || policy === 'afk' || policy === 'no_gates') continue;
      if (policy === 'random' && Math.random() < 0.5) continue;
      if (policy !== 'all_gates' && policy !== 'random' && !isGateBeneficial(gp, game, lockedWeapon)) continue;

      if (gp.slot.weapon) {
        gp.slot.pump(realDps * 1.5, game);
        gp.slot.apply(game);
      } else {
        const syn = getStatSynergy(game.weaponId, gp.slot.def.id);
        gp.slot.pump(realDps * (syn === 'best' ? 2.2 : 1.1), game);
        gp.slot.apply(game);
      }
    }

    if (waveDead) break;
    const ttk = elapsedTtk;

    totalKills += enemyCount;
    if (isBoss) {
      totalBosses++;
      game.pendingBossReward = true;
      if (freezeAtWave === null || w <= freezeAtWave) {
        const soldierBonus = Math.max(8, Math.round((8 + Math.floor(w / 5) * 4) * game.stats.recruitMult));
        game.squad.add(soldierBonus);
        game.coins += 30 * game.diff.coin * game.stats.coinMult;
      }
    }

    if (milestones.has(w)) {
      snapshots.push({
        wave: w,
        ttk: +ttk.toFixed(1),
        squad: game.squad.count,
        dps: realDps,
        waveHp: totalHp,
        weapon: game.weaponId,
        rar: RARITIES[game.weaponRar].name,
        mk: game.weaponMk,
        level: game.level,
        note: isBoss ? (w % 25 === 0 ? 'MEGA-BOSS' : 'BOSS') : '',
      });
    }
  }

  const simMs = +(performance.now() - t0).toFixed(1);
  restoreRandom();
  return {
    policy, lockedWeapon, seed, maxWave,
    waveReached: diedOnWave || maxWave,
    survived: diedOnWave === null,
    diedOnWave, totalKills, totalBosses, simMs,
    snapshots, anomalies,
  };
}

function printDeepReport(res) {
  console.log(`\n=== DEEP MACRO SIM: Wave 1..${res.maxWave} (${res.policy} AI${res.lockedWeapon ? `, ${res.lockedWeapon}` : ''}, ran in ${res.simMs}ms) ===`);
  console.log(
    pad('Wave', 7) +
    pad('TTK(s)', 9, true) +
    pad('Squad', 10, true) +
    pad('EstDPS', 11, true) +
    pad('WaveHP', 11, true) +
    pad('Weapon', 12, true) +
    pad('Rarity', 13, true) +
    pad('MK', 6, true) +
    pad('Lvl', 6, true) +
    '  Note'
  );
  console.log('-'.repeat(94));
  for (const s of res.snapshots) {
    console.log(
      pad(`W${s.wave}`, 7) +
      pad(s.ttk > 999 ? '>999' : s.ttk.toFixed(1), 9, true) +
      pad(fmtNum(s.squad), 10, true) +
      pad(fmtNum(s.dps), 11, true) +
      pad(fmtNum(s.waveHp), 11, true) +
      pad(s.weapon, 12, true) +
      pad(s.rar, 13, true) +
      pad(s.mk, 6, true) +
      pad(s.level, 6, true) +
      (s.note ? `  ${s.note}` : '')
    );
  }
  if (res.anomalies.length > 0) {
    console.log('\n⚠ ANOMALIES:');
    for (const a of res.anomalies) console.log(`  - ${a}`);
  } else {
    console.log(`\n✓ Zero NaN/Infinity overflows across ${res.waveReached} waves (${res.survived ? 'SURVIVED' : `died W${res.diedOnWave}`}, ${fmtNum(res.totalKills)} kills, ${res.totalBosses} bosses).`);
  }
}

// ============================================================================
// Multi-Run Meta-Progression Simulator (Armory Medal Spending & Ascension)
// Tests whether "spending medals on whatever" matches or lags strategic builds!
// ============================================================================
const OPTIMAL_ARMORY = [
  'reserves', 'damage', 'mk_start', 'fieldkit', 'multi', 'crit', 'crit_mult',
  'drones', 'gate_amp', 'bounty', 'coin_gain', 'armor', 'boss_bane', 'overdrive',
];
const ECON_ARMORY = ['bounty', 'coin_gain', 'xp_gain', 'gate_amp', 'reserves', 'damage', 'mk_start', 'fieldkit', 'multi'];

function spendArmoryMedals(game, spendPolicy) {
  if (spendPolicy === 'no_armory') return 0;
  let bought = 0;
  for (let guard = 0; guard < 200; guard++) {
    const affordable = UPGRADES.filter((u) => {
      const L = game.save.up[u.id] || 0;
      return L < u.max && game.save.medals >= u.cost(L);
    });
    if (affordable.length === 0) break;

    let pickUp = null;
    if (spendPolicy === 'random_spend') {
      pickUp = affordable[(Math.random() * affordable.length) | 0];
    } else if (spendPolicy === 'cheapest_spend') {
      affordable.sort((a, b) => a.cost(game.save.up[a.id] || 0) - b.cost(game.save.up[b.id] || 0));
      pickUp = affordable[0];
    } else {
      const order = spendPolicy === 'econ_first' ? ECON_ARMORY : OPTIMAL_ARMORY;
      // Optimal build avoids Drill Sergeant (ROF) since starter Pulse Rifle is nerfed by ROF!
      const filtered = spendPolicy === 'optimal_build' ? affordable.filter((u) => u.id !== 'rof') : affordable;
      const pool = filtered.length > 0 ? filtered : affordable;
      pool.sort((a, b) => {
        const ra = order.indexOf(a.id);
        const rb = order.indexOf(b.id);
        const sa = (ra === -1 ? 99 : ra) + (game.save.up[a.id] || 0) * 0.45;
        const sb = (rb === -1 ? 99 : rb) + (game.save.up[b.id] || 0) * 0.45;
        return sa - sb;
      });
      pickUp = pool[0];
    }
    const L = game.save.up[pickUp.id] || 0;
    const cost = pickUp.cost(L);
    game.save.medals -= cost;
    game.save.up[pickUp.id] = L + 1;
    bought++;
  }

  // Spend Ascension Cores if any
  for (let guard = 0; guard < 50; guard++) {
    const aff = ASCENSION_NODES.filter((n) => {
      const L = game.save.asc[n.id] || 0;
      return L < n.max && game.save.cores >= n.cost(L);
    });
    if (aff.length === 0) break;
    const node = spendPolicy === 'random_spend' ? aff[(Math.random() * aff.length) | 0] : aff[0];
    const L = game.save.asc[node.id] || 0;
    game.save.cores -= node.cost(L);
    game.save.asc[node.id] = L + 1;
  }
  game.writeSave();
  return bought;
}

function simulateMetaProgression({ spendPolicy = 'random_spend', runs = 6, maxWave = 25, seed = 1337 } = {}) {
  setSeed(seed);
  const ctx = createHeadlessGame();
  const { game } = ctx;
  const runWaves = [];
  let totalMedalsEarned = 0;
  let totalBought = 0;
  let ascensions = 0;

  for (let r = 1; r <= runs; r++) {
    const res = simulateRun({
      policy: 'casual', // realistic human playstyle (not hyper-optimal frame-perfect AI)
      seed: seed + r * 131,
      maxWave,
      maxSeconds: 360,
      fast: true,
      existingGame: ctx,
      startWave: 1,
    });
    runWaves.push(res.waveReached);

    // Award real end-of-run Medals via game.medalsEarned() & update persistent save
    const earned = game.medalsEarned();
    game.save.medals += earned;
    totalMedalsEarned += earned;
    game.save.runs = (game.save.runs || 0) + 1;
    game.save.kills = (game.save.kills || 0) + res.kills;
    if (res.waveReached > game.save.bestWave) game.save.bestWave = res.waveReached;
    for (let s = 11; s <= res.waveReached; s += 10) {
      if (!game.save.unlockedSectors.includes(s)) game.save.unlockedSectors.push(s);
    }
    game.save.unlockedSectors.sort((a, b) => a - b);

    if (spendPolicy !== 'no_armory' && game.canAscend && game.canAscend()) {
      game.ascend();
      ascensions++;
    }
    totalBought += spendArmoryMedals(game, spendPolicy);
  }

  return {
    spendPolicy,
    r1: runWaves[0] || 0,
    r3: runWaves[Math.min(2, runWaves.length - 1)] || 0,
    r5: runWaves[Math.min(4, runWaves.length - 1)] || 0,
    r10: runWaves[Math.min(9, runWaves.length - 1)] || 0,
    rEnd: runWaves[runWaves.length - 1] || 0,
    bestWave: Math.max(...runWaves),
    totalMedalsEarned,
    totalBought,
    ascensions,
  };
}

function printMetaReport(rows, runs) {
  console.log(`\n=== MULTI-RUN META-PROGRESSION SIM (${runs} Consecutive Runs, Persistent Armory & Ascension) ===`);
  console.log(
    pad('Spend Policy', 16) +
    pad('Run1', 6, true) +
    pad('Run3', 6, true) +
    pad('Run5', 6, true) +
    pad('Run10', 7, true) +
    pad(`Run${runs}`, 7, true) +
    pad('BestW', 7, true) +
    pad('Medals', 10, true) +
    pad('Buys', 6, true) +
    pad('Asc', 5, true)
  );
  console.log('-'.repeat(78));
  for (const r of rows) {
    console.log(
      pad(r.spendPolicy, 16) +
      pad(r.r1, 6, true) +
      pad(r.r3, 6, true) +
      pad(r.r5, 6, true) +
      pad(r.r10, 7, true) +
      pad(r.rEnd, 7, true) +
      pad(r.bestWave, 7, true) +
      pad(fmtNum(r.totalMedalsEarned), 10, true) +
      pad(r.totalBought, 6, true) +
      pad(r.ascensions, 5, true)
    );
  }
  const randRow = rows.find((r) => r.spendPolicy === 'random_spend');
  const optRow = rows.find((r) => r.spendPolicy === 'optimal_build');
  if (randRow && optRow && optRow.bestWave > 0) {
    const ratio = randRow.bestWave / optRow.bestWave;
    console.log('\n=== META CHALLENGE DIAGNOSTICS ===');
    if (ratio >= 0.85) {
      console.log(`  ⚠ "Spend medals on whatever" (random_spend W${randRow.bestWave}) reaches ${Math.round(ratio * 100)}% of optimal_build (W${optRow.bestWave}) — Armory choices lack meaningful tradeoffs/difficulty walls!`);
    } else {
      console.log(`  ✓ Strategic Armory spending (W${optRow.bestWave}) clearly outperforms blind spending (W${randRow.bestWave}, ${Math.round(ratio * 100)}%).`);
    }
  }
}

// ============================================================================
// Main Entry Point
// ============================================================================
const opts = parseArgs(process.argv.slice(2));
const output = { opts, policies: {}, weapons: {}, deep: null, warnings: [] };

if (opts.mode === 'freeze') {
  console.log('\n=== FREEZE-UPGRADE SCALING BENCHMARK (Stops ALL upgrades after Wave K, K = 5..50) ===');
  console.log(
    pad('FreezeAt', 10) +
    pad('DiedWave', 10, true) +
    pad('Coasted', 9, true) +
    pad('EndDPS', 11, true) +
    pad('DeathHP', 11, true) +
    pad('Weapon', 12, true) +
    pad('Rarity', 12, true) +
    pad('MK', 5, true) +
    '  Status'
  );
  console.log('-'.repeat(88));
  const freezeLevels = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
  for (const k of freezeLevels) {
    const res = simulateDeepMacro({ policy: 'balanced', seed: opts.seed, maxWave: 120, freezeAtWave: k });
    const diedW = res.diedOnWave || res.waveReached;
    const coasted = diedW - k;
    const lastSnap = res.snapshots[res.snapshots.length - 1] || {};
    const status = diedW < k ? `Died before W${k}` : coasted <= 5 ? '✓ TIGHT' : coasted <= 10 ? '~ MODERATE' : '⚠ TOO EASY';
    console.log(
      pad(`Stop W${k}`, 10) +
      pad(res.diedOnWave ? `W${res.diedOnWave}` : `W${res.waveReached}+`, 10, true) +
      pad(coasted >= 0 ? `+${coasted}w` : `${coasted}w`, 9, true) +
      pad(fmtNum(lastSnap.dps || 0), 11, true) +
      pad(fmtNum(lastSnap.waveHp || 0), 11, true) +
      pad(lastSnap.weapon || '-', 12, true) +
      pad(lastSnap.rar || '-', 12, true) +
      pad(lastSnap.mk || 0, 5, true) +
      `  ${status}`
    );
  }
  process.exit(0);
}

if (opts.mode === 'meta') {
  const runs = opts.runs > 3 ? opts.runs : 6;
  const maxW = opts.maxWave > 15 ? opts.maxWave : 25;
  const rows = [];
  for (const sp of ['no_armory', 'random_spend', 'cheapest_spend', 'econ_first', 'optimal_build']) {
    rows.push(simulateMetaProgression({ spendPolicy: sp, runs, maxWave: maxW, seed: opts.seed }));
  }
  if (opts.json) console.log(JSON.stringify(rows, null, 2));
  else printMetaReport(rows, runs);
  process.exit(0);
}

if (opts.mode === 'deep') {
  const res = simulateDeepMacro({
    policy: opts.policy,
    seed: opts.seed,
    maxWave: opts.maxWave,
    immortal: opts.immortal,
  });
  output.deep = res;
  if (opts.json) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    printDeepReport(res);
  }
  process.exit(0);
}

if (opts.mode === 'full' || opts.mode === 'policies') {
  for (const policy of ['afk', 'no_gates', 'random', 'all_gates', 'casual', 'balanced', 'greedy']) {
    output.policies[policy] = [];
    for (let i = 0; i < opts.runs; i++) {
      output.policies[policy].push(simulateRun({
        policy,
        seed: opts.seed + i * 97,
        maxWave: opts.maxWave,
        maxSeconds: opts.maxSeconds,
        fast: opts.fast,
      }));
    }
  }
}

let weaponRows = null;
if (opts.mode === 'full' || opts.mode === 'weapons') {
  for (const w of WEAPONS) {
    output.weapons[w.id] = [];
    for (let i = 0; i < opts.runs; i++) {
      output.weapons[w.id].push(simulateRun({
        policy: 'balanced',
        lockedWeapon: w.id,
        seed: opts.seed + i * 97,
        maxWave: opts.maxWave,
        maxSeconds: opts.maxSeconds,
        fast: opts.fast,
      }));
    }
  }
}

if (opts.mode === 'waves') {
  output.policies[opts.policy] = [];
  for (let i = 0; i < opts.runs; i++) {
    output.policies[opts.policy].push(simulateRun({
      policy: opts.policy,
      seed: opts.seed + i * 97,
      maxWave: opts.maxWave,
      maxSeconds: opts.maxSeconds,
      fast: opts.fast,
    }));
  }
}

if (opts.json) {
  console.log(JSON.stringify(output, null, 2));
} else {
  if (Object.keys(output.policies).length > 1) {
    printPolicySummary({ maxWave: opts.maxWave, groups: output.policies });
  }
  if (Object.keys(output.weapons).length > 0) {
    weaponRows = printWeaponParity(output.weapons);
  }
  const telRuns = output.policies[opts.policy] || output.policies.balanced;
  if (telRuns && telRuns.length > 0) {
    printWaveTelemetry(telRuns, opts.policy);
  }
  const warnings = collectWarnings(output.policies, weaponRows);
  console.log('\n=== 4. BALANCE DIAGNOSTICS ===');
  if (warnings.length === 0) {
    console.log('✓ No major balance red flags detected.');
  } else {
    for (const w of warnings) console.log(`  ⚠ ${w}`);
  }
  console.log('');
}
