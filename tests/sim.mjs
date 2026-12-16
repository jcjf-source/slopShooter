// Headless Node.js simulation, cross-lane, weapon VFX, balance & perf test for Squad Surge
// Run with: node tests/sim.mjs

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

import { Game } from '../src/game.js';
import { GatePair, Enemy } from '../src/entities.js';
import { WEAPONS } from '../src/data.js';
import { randomStream } from '../src/operations.js';

Math.random=randomStream('simulation');

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function createMocks() {
  const stats = { meshes: 0, meshKinds: new Set(), gates: 0, glows: 0, streaks: 0, rings: 0 };
  const renderer = {
    supported: true,
    scroll: 0,
    time: 0,
    chromatic: 0,
    overdrive: 0,
    bossDanger: 0,
    setBiome() {},
    updateCamera() {},
    getSurfaceHeight() { return 0; },
    project(x, y, h = 0) {
      assert(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(h), `NaN project(${x},${y},${h})`);
      return { x, y, s: 1, visible: true };
    },
    unproject(x, y) { return { x, y }; },
    beginFrame() {},
    pushMesh(kind, x, y, h, sx, sy, sz, rotY, r, g, b) {
      assert(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(h), `NaN pushMesh(${kind})`);
      assert(Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b), `NaN color in pushMesh(${kind})`);
      stats.meshes++;
      stats.meshKinds.add(kind);
    },
    pushGate(x1, x2, y, h, height) {
      assert(Number.isFinite(x1) && Number.isFinite(x2) && Number.isFinite(y) && Number.isFinite(height), 'NaN pushGate');
      stats.gates++;
    },
    pushGlow() { stats.glows++; },
    pushStreak() { stats.streaks++; },
    pushRing() { stats.rings++; },
    render() {},
  };

  const overlay = { draw() {} };
  const audio = {
    unlock() {}, setMute() {}, shoot() {}, hit() {}, kill() {}, coin() {},
    gateTick() {}, gateClaim() {}, explode() {}, dash() {}, overdrive() {},
    levelUp() {}, bossWarn() {}, bossPhase() {}, hurt() {}, merge() {}, updateMusic() {},
    chainZap() {}, missileLaunch() {}, vortex() {}, warp() {}, powerUp() {}, achievement() {},
    gameOver() {}, draftOpen() {}, draftPick() {}, uiClick() {}, uiBuy() {}, ascend() {},
  };
  const ui = {
    toast() {}, showBanner() {}, showDraft() {}, hideDraft() {},
    showGameOver() {}, syncOverlays() {}, updateHud() {}, syncButtons() {},
  };
  const input = {
    moveX: 0, moveY: 0,
    axis() { return { x: this.moveX, y: this.moveY }; },
    pointer: { x: 200, y: 200, hasMoved: false },
    touch: { active: false },
  };
  return { renderer, overlay, audio, ui, input, stats };
}

function stepFrames(game, input, frames, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) {
    if (game.state === 'draft' && game.draftChoices.length > 0) game.pickDraft(0);
    if (game.state === 'over') break;
    game.update(dt, input);
    game.render(input);
  }
}

async function runTests() {
  console.log('=== Squad Surge Full Simulation, Lane-Lock, Weapons & Perf Test ===');

  // Test 1: Cross-lane bullet blocking (cannot shoot Right gates from Left lane, cannot shoot Left horde from Right lane)
  {
    const { renderer, overlay, audio, ui, input } = createMocks();
    const game = new Game(renderer, overlay, audio, ui);
    game.autoAim = false;
    game.startRun(1);
    game.phase = 'checkpoint';
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.squad.add(25);

    // 1A: Squad on Left lane aims across gap at Right gate -> gate must take 0 charge!
    const gp = new GatePair(1, game, 0, 400, [], false);
    game.gates = [gp];
    game.squad.x = 200;
    game.squad.y = 765;
    input.pointer.hasMoved = true;
    input.pointer.x = gp.cx;
    input.pointer.y = gp.y;
    stepFrames(game, input, 90);
    assert(gp.slot.charge === 0 && gp.slot.tier === 0, `Cross-lane shot pumped Right gate from Left lane! charge=${gp.slot.charge}`);

    // 1B: Squad on Right lane aims across gap at Left enemy (y=300 <= 650) -> enemy must take 0 damage!
    game.gates.length = 0;
    const e = new Enemy('tank', 200, 300, game.diff);
    const startHp = e.hp;
    game.enemies = [e];
    game.squad.x = 507;
    game.squad.y = 765;
    input.pointer.x = e.x;
    input.pointer.y = e.y;
    stepFrames(game, input, 90);
    assert(e.hp === startHp, `Cross-lane shot damaged Left enemy from Right lane! hp=${e.hp}/${startHp}`);
    console.log('✓ Test 1 (Cross-Lane Blocking): Left cannot pump Right gates; Right cannot shoot Left enemies');
  }

  // Test 2: All 6 unique 3D weapon models on gates + distinct firing VFX (incl. 3D proj_rocket & beams)
  {
    const { renderer, overlay, audio, ui, input, stats } = createMocks();
    const game = new Game(renderer, overlay, audio, ui);
    game.autoAim = false;
    game.startRun(2);
    game.phase = 'checkpoint';
    game.enemies.length = 0;
    game.spawnQueue.length = 0;
    game.squad.x = 200;
    input.pointer.hasMoved = true;
    input.pointer.x = 200;
    input.pointer.y = 200;

    for (const w of WEAPONS) {
      game.weaponId = w.id;
      const gp = new GatePair(2, game, 1, 300, [], true);
      gp.slot.weapon = w.id;
      game.gates = [gp];
      game.squad.fireCd = 0;
      stepFrames(game, input, 8);
      assert(stats.meshKinds.has(`wep_${w.id}`), `Expected unique 3D weapon model wep_${w.id} on gate`);
    }
    assert(stats.meshKinds.has('proj_rocket'), 'Expected 3D flying proj_rocket mesh when firing Cluster Pods');
    assert(stats.streaks > 0, 'Expected weapon streaks/beams rendered');
    console.log(`✓ Test 2 (6 Weapons & VFX): All 6 unique wep_* gate models + 3D proj_rocket + beams verified`);
  }

  // Fix the seed of this benchmark independently of the tests above it.
  // tests/idle.mjs samples a much larger spread of encounters and frame rates.
  {
    Math.random=randomStream('idle/0');
    const { renderer, overlay, audio, ui, input } = createMocks();
    const game = new Game(renderer, overlay, audio, ui);
    game.autoAim = true;
    game.startRun(1);
    game.squad.x = 200; // Stay left, no gates claimed

    let diedAtWave = null;
    let peakEnemies = 0;
    const t0 = performance.now();
    let framesRun = 0;

    for (let f = 0; f < 60 * 140; f++) {
      if (game.state === 'draft') game.pickDraft(0);
      if (game.state === 'over') {
        diedAtWave = game.wave;
        break;
      }
      game.update(1 / 60, input);
      game.render(input);
      framesRun++;
      if (game.enemies.length > peakEnemies) peakEnemies = game.enemies.length;
    }

    const avgMs = (performance.now() - t0) / Math.max(1, framesRun);
    assert(diedAtWave !== null && diedAtWave <= 5, `Expected AFK no-gate squad to die by wave 5, survived to wave ${game.wave}`);
    console.log(`✓ Test 3 (Balance & Perf): AFK squad overwhelmed on Wave ${diedAtWave} (kills=${game.kills}, peakEnemies=${peakEnemies}, avgSim=${avgMs.toFixed(3)}ms/frame)`);
  }

  // Test 4: Wave 5 Boss wave (4 right-side gates + Left-lane Boss)
  {
    const { renderer, overlay, audio, ui, input } = createMocks();
    const game = new Game(renderer, overlay, audio, ui);
    game.autoAim = true;
    game.startRun(5);
    assert(game.gates.length === 4, `Expected 4 right-side gates on Boss wave, got ${game.gates.length}`);
    assert(!!game.boss && game.boss.x < 366, 'Expected Boss positioned in Left Combat Deck');
    game.squad.add(80);
    game.stats.damage *= 20;
    game.odCharge = 100;
    game.triggerOverdrive();
    game.triggerDash({ x: 1, y: 0 });
    stepFrames(game, input, 360);
    assert(game.state !== 'over', 'Expected buffed squad to survive Boss sim');
    console.log('✓ Test 4 (Boss Wave): 4 right-side gates + Left-lane Boss fight verified');
  }

  // Test 5: Ascension can't be repeated for free Cores, and capped upgrades stay bounded
  {
    const { renderer, overlay, audio, ui } = createMocks();
    const game = new Game(renderer, overlay, audio, ui);
    game.save.bestWave = 60;
    game.save.ascWave = 60;
    game.save.medals = 500;
    game.save.up = { damage: 5 };
    assert(game.canAscend(), 'Expected ascension available at Lv 60');
    const first = game.ascendNow();
    assert(first > 0, 'Expected first ascension to grant Cores');
    const cores = game.save.cores;
    assert(!game.canAscend(), 'Expected ascension locked right after ascending');
    assert(game.ascendNow() === 0 && game.save.cores === cores, 'Repeat ascend must not grant more Cores');
    game.startWave(50);
    assert(game.canAscend(), 'Expected ascension available again after reaching Lv 50');

    // Old over-cap levels are trimmed and refunded
    const save = { medals: 0, cores: 0, up: { damage: 40 }, asc: { asc_dmg: 20 } };
    Game.refundOverCap(save);
    assert(save.up.damage === 25 && save.medals > 0, 'Expected Hollow Points trimmed to 25 with a medal refund');
    assert(save.asc.asc_dmg === 10 && save.cores > 0, 'Expected Quantum Arsenal trimmed to 10 with a Core refund');

    // Maxed permanent damage stays modest (was x2^50 from Quantum Arsenal alone)
    game.save.up = { damage: 25, rof: 25, crit: 16, crit_mult: 20, mk_start: 20 };
    game.save.asc = { asc_dmg: 10, asc_mk: 10 };
    game.startRun(1);
    assert(game.stats.damage <= 3 * 3.5 * 10, `Expected capped permanent damage, got x${game.stats.damage}`);
    assert(game.stats.crit <= 0.6, `Expected permanent crit near 50%, got ${game.stats.crit}`);
    console.log(`✓ Test 5 (Armory): one ascension per Lv 50, over-cap refunds, maxed damage x${game.stats.damage.toFixed(2)}`);
  }

  console.log('=== ALL SIMULATION TESTS PASSED ===');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
