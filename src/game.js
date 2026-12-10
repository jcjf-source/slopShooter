import { W, VIEW_H, SPAWN_FAR, SPAWN_NEAR, DIVIDER_X, DIVIDER_HALF_W, DIVIDER_Y_MAX, rand, clamp, lerp, dist2, pick, weightedPick, fmtNum, toRoman, waveScale, mkScale, getBiome } from './utils.js';
import { WEAPONS, WEAPON_MAP, RARITIES, ENEMY_TYPES, POWERUPS, LEVEL_PERKS, DUO_SYNERGIES, UPGRADES, ASCENSION_NODES, ACHIEVEMENTS, rollRarity, computeWeaponProfile, getWeaponMatchup, WAVE_ARCHETYPES, multiShotStreams, MAX_MULTI } from './data.js';
import { Squad, Enemy, Boss, GatePair, Barrel, Pickup, MAX_GUNS } from './entities.js';

const SAVE_KEY = 'squadSurgeV2';
const CELL = 64;
// Fine grid for crowd separation. Two enemies push apart within (r1 + r2) * 0.75, which is at most
// SEP_CELL for any pair of enemies up to SEP_SMALL_R, so a 3x3 scan of SEP_CELL cells finds every
// such neighbour while covering far less area than the 64px collision grid. Bigger enemies
// (Siege Colossus) are kept out of it and checked separately.
const SEP_SMALL_R = 26;
const SEP_CELL = 40;
const MAX_BULLETS = 2200;
const MAX_ENEMY_BULLETS = 450;
const MAX_PARTICLES = 1400;
const MAX_RINGS = 80;
const MAX_LIVE_ENEMIES = 1800;

// Sector Warp build snapshots (save.warpSnaps[level])
const WARP_SNAP_VERSION = 1;
// Kept as base + in-run parts so weapon anti-synergies (which only punish in-run excess) survive a restore
const BASE_SPLIT_STATS = ['damage', 'fireRate', 'crit', 'critMult'];
// Stats that perks and upgrades multiply; the rest are stored as additive deltas
const MULT_STATS = ['regen', 'odCharge', 'coinMult', 'xpMult', 'gatePower', 'gateCharge', 'blastMult', 'blastRadius', 'projSpeed', 'dropMult', 'recruitMult'];
// Fallback warp damage grows with enemy HP to this power (fitted at 0.57-0.71 for Lv 11-101 in a headless sim)
const WARP_CATCHUP_EXP = 0.72;
// Crowd-clear perks every warped run is guaranteed, raised to a wave-scaled minimum level
const WARP_CLEAR_KIT = ['chain', 'execute', 'pierce_all'];
// Seconds after warping in over which the spawn rate ramps up to full
const WARP_RAMP_TIME = 10;

export class Game {
  constructor(renderer, overlay, audio, ui) {
    this.renderer = renderer;
    this.overlay = overlay;
    this.audio = audio;
    this.ui = ui;

    this.state = 'menu'; // 'menu' | 'playing' | 'paused' | 'draft' | 'over'
    this.time = 0;
    this.hitstop = 0;
    this.shake = 0;
    this.autoAim = false;
    this.autoDraft = false;
    this.autoRecruit = false;

    this.save = this.loadSave();
    this.selectedSector = 1;

    // Runtime arrays
    this.squad = new Squad();
    this.enemies = [];
    this.bullets = [];
    this.enemyBullets = [];
    this.gates = [];
    this.barrels = [];
    this.pickups = [];
    this.hazards = [];
    this.particles = [];
    this.debris = [];
    this.deathPops = [];
    this.rings = [];
    this.beams = [];
    this.floatTexts = [];
    this.drones = [];
    this.vortexes = [];
    this.delayedBlasts = [];
    this.freshArsenal = 0;
    this.waveArchetype = null;
    this.boss = null;

    this.grid = new Map();
    this._usedGridCells = [];
    this.sepGrid = new Map();
    this._usedSepCells = [];
    this._sepBig = [];
    this.aim = { x: W * 0.5, y: 120 };
    this.hudCache = {};
    this.achCheckCd = 0;
    this.pendingDrafts = 0;
    this.draftChoices = [];

    this._resetRuntime();
  }

  loadSave() {
    const def = {
      medals: 0,
      cores: 0,
      ascensions: 0,
      bestWave: 1,
      ascWave: 1, // best level reached since the last Ascension
      bestScore: 0,
      unlockedSectors: [1],
      warpSnaps: {},
      kills: 0,
      runs: 0,
      up: {},
      asc: {},
      ach: {},
    };
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      const merged = { ...def, ...parsed };
      if (!Array.isArray(merged.unlockedSectors) || merged.unlockedSectors.length === 0) {
        merged.unlockedSectors = [1];
      }
      if (!merged.warpSnaps || typeof merged.warpSnaps !== 'object') merged.warpSnaps = {};
      // Older saves: allow one ascension based on their best level so far
      if (typeof merged.ascWave !== 'number') merged.ascWave = merged.bestWave || 1;
      Game.refundOverCap(merged);
      return merged;
    } catch {
      return def;
    }
  }

  // Levels above a (lowered) cap are refunded at their purchase cost and trimmed back to the cap
  static refundOverCap(save) {
    const trim = (list, levels, currency) => {
      if (!levels) return;
      for (const item of list) {
        const L = levels[item.id] || 0;
        if (L <= item.max) continue;
        let refund = 0;
        for (let i = item.max; i < L; i++) refund += item.cost(i);
        if (Number.isFinite(refund)) save[currency] = (save[currency] || 0) + refund;
        levels[item.id] = item.max;
      }
    };
    trim(UPGRADES, save.up, 'medals');
    trim(ASCENSION_NODES, save.asc, 'cores');
  }

  writeSave() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch {
      // Ignore storage quota errors
    }
  }

  _resetRuntime() {
    this.hitstop = 0;
    this.shake = 0;
    this.wave = this.selectedSector || 1;
    this.phase = 'intermission';
    this.phaseTimer = 0.8;
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.warpRamp = 0;
    this.barrelTimer = 8;

    this.coins = 0;
    this.totalCoins = 0;
    this.score = 0;
    this.kills = 0;
    this.bossKills = 0;
    this.colossusKills = 0;
    this.maxGateTier = 0;
    this.runStartBestWave = this.save.bestWave || 1;
    this.recruits = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNext = 55;
    this.combo = 0;
    this.comboTimer = 0;

    this.overdrive = 0;
    this.odCharge = 0;
    this.volleyCount = 0;
    this.vampKillCount = 0;
    this.cryoPulseCd = 3;
    this.vacuum = false;
    this.pendingBossReward = false;
    this.achievedRun = new Set();

    // Danger feedback / Last Stand / "Killed by" bookkeeping
    this.lossBySource = {};
    this.lossLog = [];
    this.pendingLossText = 0;
    this.lossTextCd = 0;
    this.dangerLevel = 0;
    this.heartbeatCd = 0;
    this.lastStand = 0;
    this.lastStandUsed = false;

    this.weaponId = 'rifle';
    this.weaponRar = 0;
    this.weaponMk = 1;

    this.stats = {
      damage: 1,
      fireRate: 1,
      crit: 0.05,
      critMult: 2.2,
      moveSpeed: 1,
      armor: 0,
      regen: 1,
      multi: 0,
      dashCd: 3.0,
      odCharge: 1,
      coinMult: 1,
      xpMult: 1,
      bossDmg: 1,
      gatePower: 1,
      gateCharge: 1,
      gateStartTier: 0,
      blastMult: 1,
      blastRadius: 1,
      projSpeed: 1,
      luck: 0,
      dropMult: 1,
      recruitMult: 1,
    };

    this.perks = {
      chain: 0,
      homing: 0,
      vortex: 0,
      ricochet: 0,
      cryoNova: 0,
      explodeDeath: 0,
      vamp: 0,
      dashNova: 0,
      odMult: 1,
      pierce: 0,
      burn: 0,
    };
    this.perkLevels = {};
    this.duos = new Set();
    this.draftRerolls = 2;
    this.powers = { rapid: 0, shield: 0, freeze: 0 };

    this.enemies.length = 0;
    this.bullets.length = 0;
    this.enemyBullets.length = 0;
    this.gates.length = 0;
    this.barrels.length = 0;
    this.pickups.length = 0;
    this.hazards.length = 0;
    this.particles.length = 0;
    this.debris.length = 0;
    this.deathPops.length = 0;
    this.rings.length = 0;
    this.beams.length = 0;
    this.floatTexts.length = 0;
    this.drones.length = 0;
    this.vortexes.length = 0;
    this.boss = null;
    this.pendingDrafts = 0;

    this.squad = new Squad();
    this.squad._onMerge = (tier) => {
      this.audio.merge();
      this.addFloatText(this.squad.x, this.squad.y, 70, `MERGE: ${tier.name.toUpperCase()}!`, '#ffd23f', 22);
      this.spawnRing(this.squad.x, this.squad.y, 90, tier.color, 0.85);
    };

    // Apply Permanent Armory Upgrades
    for (const u of UPGRADES) {
      const lvl = this.save.up[u.id] || 0;
      if (lvl > 0) u.apply(this, lvl);
    }

    // Apply Ascension Nodes
    for (const n of ASCENSION_NODES) {
      const lvl = this.save.asc[n.id] || 0;
      if (lvl > 0) n.apply(this, lvl);
    }

    // Armory + Ascension only, before any warp boost: warp snapshots store what a run earned on top of this
    this.runStartWave = this.wave;
    this.warpSource = null;
    this._runBase = this._captureBase();

    // Sector Warp: restore the build saved when this warp point was reached, else a curve-calibrated boost
    let runSplit = null;
    if (this.wave > 1) {
      this.audio.warp();
      const snap = this.save.warpSnaps && this.save.warpSnaps[this.wave];
      if (snap && snap.v === WARP_SNAP_VERSION) {
        runSplit = this._applyWarpSnap(snap);
        this.warpSource = 'snapshot';
      } else {
        this._applyWarpFallback();
        this.warpSource = 'fallback';
      }
      this._applyWarpClearKit();
      // Breathing room on arrival: Overdrive ready and the horde ramps in
      this.odCharge = 100;
      this.warpRamp = WARP_RAMP_TIME;
    }

    // In-run damage/fire-rate/crit bonuses add onto these; anti-synergy penalties only punish in-run excess!
    this.stats.baseDamage = this.stats.damage;
    this.stats.baseFireRate = this.stats.fireRate;
    this.stats.baseCrit = this.stats.crit;
    this.stats.baseCritMult = this.stats.critMult;

    // A restored build's in-run bonuses go back on as in-run bonuses, so weapon anti-synergies match the original run
    if (runSplit) {
      this.stats.damage += this.stats.baseDamage * runSplit.damage;
      this.stats.fireRate += this.stats.baseFireRate * runSplit.fireRate;
      this.stats.crit += runSplit.crit;
      this.stats.critMult += runSplit.critMult;
    }

    this.diff = waveScale(this.wave);
    this.renderer.setBiome(getBiome(this.wave));
  }

  startRun(sector = 1) {
    this.selectedSector = sector;
    this.save.runs++;
    this.writeSave();
    this._resetRuntime();
    this.state = 'playing';
    this.ui.syncOverlays();
    const sub = this.warpSource === 'snapshot' ? 'SAVED BUILD RESTORED' : getBiome(this.wave).name;
    this.showBanner(`LEVEL ${this.wave}`, sub, getBiome(this.wave).accent);
    this.startWave(this.wave);
    // Restored or granted level-ups are drafted straight away
    if (this.pendingDrafts > 0) this.openDraft();
  }

  // ---- Sector Warp snapshots ----

  // Damage estimate with transient buffs (Overdrive, Rapid Fire) ignored, for comparing builds
  _buildDps() {
    const od = this.overdrive, rapid = this.powers.rapid;
    this.overdrive = 0;
    this.powers.rapid = 0;
    const dps = this.estimateDps();
    this.overdrive = od;
    this.powers.rapid = rapid;
    return dps;
  }

  _captureBase() {
    const s = this.stats;
    // estimateDps reads the base* fields, which are only set later in _resetRuntime
    s.baseDamage = s.damage; s.baseFireRate = s.fireRate; s.baseCrit = s.crit; s.baseCritMult = s.critMult;
    return {
      stats: { ...s },
      perks: { ...this.perks },
      mk: this.weaponMk,
      count: this.squad.count,
      drones: this.drones.length,
      dps: this._buildDps(),
    };
  }

  // Record what this run has earned beyond Armory/Ascension; keep the strongest build per warp point
  _recordWarpSnap(n) {
    const base = this._runBase;
    if (!base || !(base.dps > 0)) return;
    const power = this._buildDps() / base.dps;
    if (!Number.isFinite(power)) return;
    const snaps = this.save.warpSnaps || (this.save.warpSnaps = {});
    const old = snaps[n];
    if (old && old.v === WARP_SNAP_VERSION && old.power >= power) return;

    const s = this.stats, b = base.stats;
    const stats = {};
    for (const k of Object.keys(s)) {
      if (BASE_SPLIT_STATS.includes(k) || k.startsWith('base') || typeof s[k] !== 'number') continue;
      stats[k] = MULT_STATS.includes(k) ? s[k] / (b[k] || 1) : s[k] - (b[k] || 0);
    }
    const perks = {};
    for (const k of Object.keys(this.perks)) perks[k] = this.perks[k] - (base.perks[k] || 0);

    snaps[n] = {
      v: WARP_SNAP_VERSION,
      power,
      weaponId: this.weaponId,
      rar: this.weaponRar,
      mk: this.weaponMk - base.mk,
      count: Math.max(0, this.squad.count - base.count),
      drones: Math.max(0, this.drones.length - base.drones),
      level: this.level,
      pendingDrafts: this.pendingDrafts,
      perkLevels: { ...this.perkLevels },
      duos: [...this.duos],
      // damage/fire rate: base part as a ratio, in-run part as a share of base (how gates and perks add them)
      split: {
        damageBase: s.baseDamage / (b.damage || 1),
        damage: (s.damage - s.baseDamage) / (s.baseDamage || 1),
        fireRateBase: s.baseFireRate / (b.fireRate || 1),
        fireRate: (s.fireRate - s.baseFireRate) / (s.baseFireRate || 1),
        critBase: s.baseCrit - b.crit,
        crit: s.crit - s.baseCrit,
        critMultBase: s.baseCritMult - b.critMult,
        critMult: s.critMult - s.baseCritMult,
      },
      stats,
      perks,
    };
    this.writeSave();
  }

  // Applies a snapshot on top of today's Armory/Ascension. Returns the in-run stat split, applied once base* is set.
  _applyWarpSnap(snap) {
    const warpMult = 1 + (this.save.asc.asc_warp || 0) * 0.35;
    if (WEAPON_MAP[snap.weaponId]) this.weaponId = snap.weaponId;
    this.weaponRar = Math.max(this.weaponRar, Math.min(RARITIES.length - 1, snap.rar | 0));
    this.weaponMk += Math.round((snap.mk || 0) * warpMult);
    if (snap.count > 0) this.squad.add(Math.round(snap.count * warpMult));
    if (snap.drones > 0) this.addDrones(snap.drones);

    const s = this.stats;
    for (const [k, v] of Object.entries(snap.stats || {})) {
      if (typeof s[k] !== 'number' || !Number.isFinite(v)) continue;
      s[k] = MULT_STATS.includes(k) ? s[k] * v : s[k] + v;
    }
    s.moveSpeed = Math.min(2.8, s.moveSpeed);
    s.armor = Math.min(30, s.armor);
    s.multi = Math.min(MAX_MULTI, s.multi);
    for (const [k, v] of Object.entries(snap.perks || {})) {
      if (typeof this.perks[k] === 'number' && Number.isFinite(v)) this.perks[k] += v;
    }
    this.perkLevels = { ...(snap.perkLevels || {}) };
    this.duos = new Set(snap.duos || []);
    this.level = Math.max(1, snap.level | 0);
    this.xpNext = this.level > 1 ? Math.floor(55 * Math.pow(this.level, 1.55)) : 55;
    this.pendingDrafts = Math.max(0, snap.pendingDrafts | 0);

    const sp = snap.split || {};
    s.damage *= sp.damageBase || 1;
    s.fireRate *= sp.fireRateBase || 1;
    s.crit += sp.critBase || 0;
    s.critMult += sp.critMultBase || 0;
    return { damage: sp.damage || 0, fireRate: sp.fireRate || 0, crit: sp.crit || 0, critMult: sp.critMult || 0 };
  }

  // No saved build (older saves): the old flat boost plus base damage that tracks enemy HP, plus free drafts.
  // Exponent fitted in a headless sim: the extra damage needed to clear warp level w grows ~ (hp(w)/hp(1))^0.6-0.7.
  _applyWarpFallback() {
    const w = this.wave;
    const warpLvl = this.save.asc.asc_warp || 0;
    const warpMult = 1 + warpLvl * 0.35;
    const extraMk = Math.floor((w - 1) * 0.48 * warpMult);
    const extraSoldiers = Math.round((w * 1.6 + Math.pow(w, 0.85) * 2.5) * warpMult);
    this.weaponMk += extraMk;
    this.squad.add(extraSoldiers);
    this.weaponRar = Math.max(this.weaponRar, Math.min(RARITIES.length - 1, Math.floor(w / 25)));
    const hpRatio = waveScale(w).hp / waveScale(1).hp;
    const catchUp = Math.pow(hpRatio, WARP_CATCHUP_EXP);
    this.stats.damage = Math.min(1e120, this.stats.damage * Math.pow(1.012, Math.min(w, 500)) * warpMult * catchUp);

    const drafts = Math.min(40, Math.floor(Math.sqrt(w - 1) * 2.5));
    this.level = 1 + drafts;
    this.xpNext = Math.floor(55 * Math.pow(this.level, 1.55));
    this.pendingDrafts = drafts;
  }

  // Raises the crowd-clear perks to a wave-scaled floor; never lowers what a restored build already has
  _applyWarpClearKit() {
    const floor = 1 + Math.floor(Math.sqrt(this.wave) / 3);
    for (const id of WARP_CLEAR_KIT) {
      const perk = LEVEL_PERKS.find((p) => p.id === id);
      if (!perk) continue;
      const target = Math.min(perk.max, floor);
      let lvl = this.perkLevels[id] || 0;
      while (lvl < target) {
        lvl++;
        this.perkLevels[id] = lvl;
        perk.apply(this, lvl);
      }
    }
    for (const syn of DUO_SYNERGIES) {
      if ((this.perkLevels[syn.req[0]] || 0) >= 2 && (this.perkLevels[syn.req[1]] || 0) >= 2) this.duos.add(syn.id);
    }
  }

  addDrones(n) {
    for (let i = 0; i < n; i++) {
      this.drones.push({
        ang: (this.drones.length * 2.1) % (Math.PI * 2),
        cd: rand(0.1, 0.5),
      });
    }
  }

  estimateDps() {
    const w = WEAPON_MAP[this.weaponId];
    const rar = RARITIES[this.weaponRar];
    const prof = computeWeaponProfile(w, this.stats);
    const mkMult = mkScale(this.weaponMk);
    const epicRof = this.weaponRar >= 3 ? 1.2 : 1.0;
    const rawRate = w.rate * prof.effRof * epicRof * (this.powers.rapid > 0 ? 2 : 1) * (this.overdrive > 0 ? 2.2 : 1);
    const effRate = Math.min(rawRate, w.rate * 5.0);
    const rateOver = Math.sqrt(Math.max(1, rawRate / (w.rate * 5.0)));
    const pellets = w.pellets + (this.weaponId === 'shotgun' && this.weaponRar >= 3 ? 2 : 0);
    const streams = Math.min(MAX_GUNS, this.squad.figures.length) * multiShotStreams(this.stats.multi);
    const avgCrit = 1 + Math.min(1, prof.effCrit) * (prof.effCritMult - 1) + Math.max(0, prof.effCrit - 1) * 1.5;
    return w.dmg * rar.mult * mkMult * prof.effDmg * rateOver * this.squad.gunMult * pellets * effRate * streams * avgCrit * 0.25;
  }

  startWave(n) {
    this.wave = n;
    this.phase = 'wave';
    this.diff = waveScale(n);
    const biome = getBiome(n);
    this.renderer.setBiome(biome);

    if (n > this.save.bestWave || n > (this.save.ascWave || 0)) {
      this.save.bestWave = Math.max(this.save.bestWave, n);
      this.save.ascWave = Math.max(this.save.ascWave || 0, n);
      this.writeSave();
    }
    // Unlock Sector Warp every 10 levels
    if (n % 10 === 1 && !this.save.unlockedSectors.includes(n)) {
      this.save.unlockedSectors.push(n);
      this.save.unlockedSectors.sort((a, b) => a - b);
      this.writeSave();
      this.audio.achievement();
      this.ui.toast('SECTOR UNLOCKED', `Warp Point: Level ${n}`, 'Select from Main Menu');
    }
    // Save this run's build at every warp point it reaches (not the one it warped into)
    if (n % 10 === 1 && n > 1 && n !== this.runStartWave) this._recordWarpSnap(n);

    const isBoss = n % 5 === 0;
    if (this.renderer.setBiome) this.renderer.setBiome(biome);
    const totalCount = 1800;

    const avail = Object.entries(ENEMY_TYPES).filter(([k, def]) => k !== 'colossus' && n >= def.minWave);
    // Telegraphed Wave Archetype on non-boss waves (Wave 2+) with Counter-Pick Weapon Gate
    const eligibleArch = !isBoss ? WAVE_ARCHETYPES.filter((a) => n >= a.minWave) : [];
    const arch = eligibleArch.length > 0 ? eligibleArch[(n - 2) % eligibleArch.length] : null;
    this.waveArchetype = arch;

    this.spawnQueue.length = 0;
    for (let i = 0; i < totalCount; i++) {
      const [kind] = weightedPick(avail, ([k]) => {
        if (arch && arch.weights[k] != null) return arch.weights[k];
        if (k === 'zombie') return Math.max(24, 72 - n * 0.45);
        if (k === 'runner') return 18 + Math.min(26, n * 0.4);
        if (k === 'tank') return 8 + Math.min(20, n * 0.35);
        if (k === 'shooter') return 12 + Math.min(22, n * 0.35);
        if (k === 'splitter') return 9 + Math.min(18, n * 0.25);
        if (k === 'brute') return 4 + Math.min(14, n * 0.2);
        if (k === 'sniper') return 6 + Math.min(16, n * 0.22);
        if (k === 'summoner') return 3 + Math.min(10, n * 0.15);
        return 10;
      });
      this.spawnQueue.push(kind);
    }
    // Inject 1..4 occasional colossal Siege Titans (100x Shambler HP!) lumbering out of the portal on Wave 2+
    if (n >= 2) {
      const colCount = Math.min(4, Math.floor((n + 1) / 3));
      for (let c = 0; c < colCount; c++) {
        const idx = Math.floor(this.spawnQueue.length * (0.28 + (c + 0.5) / (colCount + 0.8) * 0.58));
        this.spawnQueue.splice(clamp(idx, 20, this.spawnQueue.length), 0, 'colossus');
      }
    }
    this.spawnTimer = 0.08;
    // Spawn 3 right-side gates on regular waves (4 on boss waves): 1 Counter-Pick Weapon Gate + Upgrade Gates
    const minRar = this.pendingBossReward ? Math.min(4, 2 + Math.floor(n / 25)) : 0;
    this.pendingBossReward = false;
    const usedIds = [];
    const gateStarts = isBoss ? [-100, -480, -860, -1240] : [-40, -420, -800];
    const weaponIdx = (n - 1) % gateStarts.length;
    const counterWeapon = arch ? pick(arch.counters) : null;
    for (let gi = 0; gi < gateStarts.length; gi++) {
      const gp = new GatePair(n, this, minRar, gateStarts[gi], usedIds, gi === weaponIdx, gi === weaponIdx ? counterWeapon : null);
      usedIds.push(gp.slot.def.id);
      this.gates.push(gp);
    }

    if (isBoss) {
      const bossNum = Math.floor(n / 5);
      this.boss = new Boss(n, bossNum, this);
      this.audio.bossWarn();
      this.renderer.bossDanger = 1.0;
      if (this.renderer.triggerPortalSurge) this.renderer.triggerPortalSurge(1.4);
      this.showBanner(
        this.boss.mega ? '⚠ MEGA-BOSS DETECTED ⚠' : '⚠ BOSS APPROACHING ⚠',
        this.boss.getName(),
        '#ff3868'
      );
    } else if (arch && n % 2 === 0) {
      this.showBanner(arch.name, `WAVE ${n} · ${arch.hint}`, arch.color);
    } else if (n % 10 === 1 && n > 1) {
      this.showBanner(`SECTOR ${Math.floor((n - 1) / 10) + 1}`, `${biome.name} · LV ${n}`, biome.accent);
    }
  }

  showBanner(title, sub, color = '#3ff6ff') {
    this.ui.showBanner(title, sub, color);
  }

  addShake(amt) {
    this.shake = Math.min(26, Math.max(this.shake, amt));
    this.renderer.chromatic = Math.min(0.012, 0.0012 + amt * 0.00045);
  }

  addFloatText(x, y, z, text, color = '#fff', size = 14) {
    if (this.floatTexts.length > 40) this.floatTexts.shift();
    this.floatTexts.push({ x, y, z, text, color, size, life: 0.72, maxLife: 0.72, vz: 44 });
  }

  spawnSpark(x, y, z, rgb, speedMult = 1) {
    if (this.particles.length >= MAX_PARTICLES) return;
    const ang = rand(0, Math.PI * 2);
    const spd = rand(70, 220) * speedMult;
    this.particles.push({
      x, y, z,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      vz: rand(60, 220) * speedMult,
      size: rand(3.5, 8.5),
      r: rgb[0], g: rgb[1], b: rgb[2],
      life: rand(0.18, 0.42),
      maxLife: 0.42,
    });
  }

  spawnGlowParticle(x, y, z, size, rgb, life = 0.25) {
    if (this.particles.length >= MAX_PARTICLES) return;
    this.particles.push({
      x, y, z, vx: 0, vy: 0, vz: 15,
      size, r: rgb[0], g: rgb[1], b: rgb[2],
      life, maxLife: life,
    });
  }

  spawnDebris(x, y, z, rgb, count = 6, sizeScale = 1.0) {
    for (let i = 0; i < count; i++) {
      if (this.debris.length >= 110) this.debris.shift();
      const ang = rand(0, Math.PI * 2);
      const spd = rand(65, 230) * sizeScale;
      const sx = rand(9, 20) * sizeScale;
      const sy = rand(6, 15) * sizeScale;
      const sz = rand(6, 14) * sizeScale;
      this.debris.push({
        kind: Math.random() < 0.28 ? 'diamond' : 'box',
        x: x + rand(-28, 28),
        y: y + rand(-22, 22),
        z: z + rand(-18, 28),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: rand(140, 310),
        rx: rand(0, 6.28), ry: rand(0, 6.28), rz: rand(0, 6.28),
        vrx: rand(-9, 9), vry: rand(-9, 9), vrz: rand(-9, 9),
        sx, sy, sz,
        r: rgb[0], g: rgb[1], b: rgb[2],
        life: rand(1.1, 2.0),
        maxLife: 2.0,
      });
    }
  }

  spawnRing(x, y, maxR, rgb, life = 0.4) {
    if (this.rings.length >= MAX_RINGS) this.rings.shift();
    this.rings.push({ x, y, r: 8, maxR, rgb, life, maxLife: life });
  }

  // pct = share of the squad a hit removes (see Squad.takeDamage); src = name for the "Killed by" breakdown
  spawnEnemyBullet(x, y, vx, vy, dmg, rgb, size = 7, pct = 0.005, src = 'Enemy bullets') {
    if (this.enemyBullets.length >= MAX_ENEMY_BULLETS) return;
    this.enemyBullets.push({ x, y, vx, vy, dmg, rgb, size, life: 3.5, pct, src });
  }

  addCircleHazard(x, y, r, dur, dmg, acid = false, pct = 0.08, src = 'Boss slam') {
    this.hazards.push({ kind: 'circle', x, y, r, t: dur, dur, dmg, acid, pct, src });
  }

  addBeamHazard(x1, y1, x2, y2, dur, dmg, pct = 0.04, src = 'Sniper beam') {
    this.hazards.push({ kind: 'beam', x1, y1, x2, y2, t: dur, dur, dmg, active: false, pct, src });
  }

  triggerDash(axis) {
    if (this.state !== 'playing' || this.squad.dashCd > 0) return;
    let dx = axis.x, dy = axis.y;
    if (Math.hypot(dx, dy) < 0.1) {
      // Dash toward aim direction if standing still
      const ax = this.aim.x - this.squad.x;
      const ay = this.aim.y - this.squad.y;
      const len = Math.hypot(ax, ay) || 1;
      dx = ax / len;
      dy = ay / len;
    }
    this.squad.dashTimer = 0.22;
    this.squad.dashCd = this.stats.dashCd;
    if (this.lastStand > 0) this._escapeLastStand();
    this.squad.dashVx = dx * 880;
    this.squad.dashVy = dy * 880;
    this.audio.dash();
    this.spawnRing(this.squad.x, this.squad.y, 70, [0.25, 0.96, 1.0], 0.35);

    if (this.perks.dashNova > 0) {
      const novaDmg = this.estimateDps() * (0.8 + this.perks.dashNova * 0.5);
      this.explode(this.squad.x, this.squad.y, 140, novaDmg, [0.25, 0.96, 1.0], false);
    }
  }

  triggerOverdrive() {
    if (this.state !== 'playing' || this.odCharge < 100 || this.overdrive > 0) return;
    this.odCharge = 0;
    this.overdrive = 6.5;
    this.hitstop = 0.05;
    this.addShake(15);
    this.audio.overdrive();
    // Overdrive Shockwave: clear nearby enemy bullets in a 280px radius!
    const sq = this.squad;
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const eb = this.enemyBullets[i];
      if (dist2(sq.x, sq.y, eb.x, eb.y) < 280 * 280) {
        this.spawnSpark(eb.x, eb.y, 18, [0.95, 0.72, 1.0], 0.8);
        this.enemyBullets.splice(i, 1);
      }
    }
    this.spawnRing(this.squad.x, this.squad.y, 280, [0.85, 0.4, 1.0], 0.65);
    this.addFloatText(this.squad.x, this.squad.y, 85, '⚡ OVERDRIVE SURGE! ⚡', '#ffd23f', 26);
  }

  recruit() {
    const cost = this.getRecruitCost();
    if (this.coins < cost || this.state !== 'playing') return;
    this.coins -= cost;
    this.recruits++;
    const gain = Math.max(3, Math.round((3 + Math.floor(this.wave / 8)) * this.stats.recruitMult));
    this.squad.add(gain);
    this.audio.merge();
    this.addFloatText(this.squad.x, this.squad.y, 65, `+${fmtNum(gain)} TROOPERS`, '#3dff9a', 17);
  }

  getRecruitCost() {
    return Math.round((20 + 16 * this.recruits) * (1 + Math.floor(this.wave / 15) * 0.25));
  }

  addXp(rawAmount) {
    this.xp += rawAmount * this.stats.xpMult;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = Math.floor(55 * Math.pow(this.level, 1.55));
      this.squad.add(1);
      this.audio.levelUp();
      this.spawnRing(this.squad.x, this.squad.y, 120, [0.24, 1.0, 0.6], 0.5);
      this.pendingDrafts++;
    }
    if (this.pendingDrafts > 0 && this.state === 'playing') {
      this.openDraft();
    }
  }

  collectPickup(pk) {
    if (pk.kind === 'coin') {
      const val = pk.val * this.stats.coinMult;
      this.coins += val;
      this.totalCoins += val;
      this.audio.coin();
    } else {
      const pw = POWERUPS[pk.pwIdx];
      this.addFloatText(this.squad.x, this.squad.y, 75, pw.name + '!', pw.color, 20);
      this.spawnRing(this.squad.x, this.squad.y, 130, pw.rgb, 0.5);
      this.audio.powerUp();
      if (pw.id === 'overdrive') {
        const wasReady = this.odCharge >= 100;
        this.odCharge = Math.min(100, this.odCharge + 55);
        if (!wasReady && this.odCharge >= 100 && this.overdrive <= 0 && this.audio.overdriveReady) {
          this.audio.overdriveReady();
        }
      } else {
        this.powers[pw.id] = pw.dur;
      }
    }
  }

  openDraft() {
    if (this.pendingDrafts <= 0) return;
    if (this.autoDraft) {
      while (this.pendingDrafts > 0) {
        this.pendingDrafts--;
        const avail = LEVEL_PERKS.filter((p) => (this.perkLevels[p.id] || 0) < p.max);
        if (avail.length === 0) break;
        const chosen = pick(avail);
        this._applyPerk(chosen);
      }
      return;
    }

    const avail = LEVEL_PERKS.filter((p) => (this.perkLevels[p.id] || 0) < p.max);
    if (avail.length === 0) {
      this.pendingDrafts = 0;
      return;
    }
    const count = Math.min(avail.length, 3 + (this.save.asc.asc_perks || 0));
    const pool = [...avail];
    this.draftChoices = [];
    for (let i = 0; i < count; i++) {
      const idx = (Math.random() * pool.length) | 0;
      this.draftChoices.push(pool.splice(idx, 1)[0]);
    }
    this.state = 'draft';
    this.ui.showDraft(this.draftChoices, this.perkLevels);
  }

  rerollDraft() {
    if (this.state !== 'draft' || this.draftRerolls <= 0) return;
    this.draftRerolls--;
    this.audio.draftPick();
    this.openDraft();
  }

  pickDraft(idx) {
    if (this.state !== 'draft' || !this.draftChoices[idx]) return;
    const perk = this.draftChoices[idx];
    this.audio.draftPick();
    this._applyPerk(perk);
    this.pendingDrafts--;
    if (this.pendingDrafts > 0) {
      this.openDraft();
    } else {
      this.state = 'playing';
      this.ui.hideDraft();
    }
  }

  _applyPerk(perk) {
    const lvl = (this.perkLevels[perk.id] || 0) + 1;
    this.perkLevels[perk.id] = lvl;
    perk.apply(this, lvl);
    this.addFloatText(this.squad.x, this.squad.y, 85, `${perk.name.toUpperCase()} LV.${lvl}`, perk.color, 18);

    // Check 6 Cross-Perk Duo Synergies (auto-unlocked when both required perks reach Lv 2+)
    for (const syn of DUO_SYNERGIES) {
      if (this.duos.has(syn.id)) continue;
      if ((this.perkLevels[syn.req[0]] || 0) >= 2 && (this.perkLevels[syn.req[1]] || 0) >= 2) {
        this.duos.add(syn.id);
        this.audio.achievement();
        this.addFloatText(this.squad.x, this.squad.y, 115, `★ SYNERGY: ${syn.name.toUpperCase()}! ★`, '#ffe37a', 22);
        this.spawnRing(this.squad.x, this.squad.y, 150, [1.0, 0.85, 0.25], 0.55);
        this.ui.toast('DUO SYNERGY UNLOCKED', `${syn.icon} ${syn.name}`, syn.desc);
      }
    }
  }

  fireVolley() {
    const w = WEAPON_MAP[this.weaponId];
    const rar = RARITIES[this.weaponRar];
    const prof = computeWeaponProfile(w, this.stats);
    const mkMult = mkScale(this.weaponMk);
    const epicRof = this.weaponRar >= 3 ? 1.2 : 1.0;

    const rawRate = w.rate * prof.effRof * epicRof * (this.powers.rapid > 0 ? 2 : 1) * (this.overdrive > 0 ? 2.2 : 1);
    const effRate = Math.min(rawRate, w.rate * 5.0);
    // Fire rate past the cap converts to damage at a square-root rate
    const rateBonus = Math.sqrt(Math.max(1, rawRate / (w.rate * 5.0)));
    const odDmg = (this.overdrive > 0 ? 1.6 * this.perks.odMult : 1) * (this.freshArsenal > 0 ? 1.3 : 1);

    this.squad.fireCd = 1 / Math.max(0.2, effRate);
    this.volleyCount++;
    this.audio.shoot(this.weaponId);

    // Each figure fires 1 + 2*multi bullets; split the flattened multi-shot damage across them
    const multiShare = multiShotStreams(this.stats.multi) / (1 + 2 * this.stats.multi);
    const dmgBase = w.dmg * rar.mult * mkMult * prof.effDmg * rateBonus * this.squad.gunMult * odDmg * multiShare;
    // Tightened spread caps so weapons NEVER fan outside the play corridor
    const maxSpreadByWep = { rifle: 0.055, machinegun: 0.12, shotgun: 0.16, sniper: 0.025, rocket: 0.05, laser: 0.018 };
    const effSpread = Math.min(maxSpreadByWep[this.weaponId] || 0.10, w.spread * prof.spreadMult);
    const pellets = w.pellets + (this.weaponId === 'shotgun' && this.weaponRar >= 3 ? 2 : 0);
    const pierce = w.pierce + this.perks.pierce + (this.weaponRar >= 1 ? (this.weaponId === 'sniper' || this.weaponId === 'laser' ? 2 : 1) : 0);
    const blast = w.blast > 0 ? w.blast * this.stats.blastRadius * (this.weaponRar >= 1 ? 1.25 : 1) * (1 + (this.squad.bulletWidth - 1) * 0.14) : 0;

    // Limit total gun stream origins so huge armies stay silky 60 FPS
    const figs = this.squad.figures;
    const step = Math.max(1, Math.floor(figs.length / 24));
    const extraAngles = this.stats.multi;
    const lane = this.squad.x < DIVIDER_X ? 'left' : 'right';
    const laneMinX = lane === 'left' ? 22 : DIVIDER_X + DIVIDER_HALF_W + 4;
    const laneMaxX = lane === 'left' ? DIVIDER_X - DIVIDER_HALF_W - 4 : W - 22;

    // Blend weapon signature color (70%) + rarity color (30%) so every weapon reads distinctly
    const bulletRgb = this.overdrive > 0
      ? [1.0, 0.88, 0.32]
      : [
          w.rgb[0] * 0.7 + rar.rgb[0] * 0.3,
          w.rgb[1] * 0.7 + rar.rgb[1] * 0.3,
          w.rgb[2] * 0.7 + rar.rgb[2] * 0.3,
        ];

    // Homing micro-missile perk
    if (this.perks.homing > 0 && this.volleyCount % Math.max(2, 6 - this.perks.homing) === 0) {
      const mDmg = dmgBase * (1.8 + this.perks.homing * 0.6);
      this.audio.missileLaunch();
      for (let side = -1; side <= 1; side += 2) {
        this._spawnBullet(
          clamp(this.squad.x + side * 16, laneMinX, laneMaxX), this.squad.y - 10,
          side * 160, -480,
          mDmg, 1.6, 2, 48, [1.0, 0.5, 0.18], 1.4, 2.2,
          { homing: true, blast: 52, cluster: this.duos.has('carpet_barrage'), lane, weaponId: 'rocket' }
        );
      }
    }

    // Per-weapon tactile screen shake once per volley
    if (this.weaponId === 'shotgun') this.addShake(1.8);
    else if (this.weaponId === 'sniper') this.addShake(2.8);
    else if (this.weaponId === 'rocket') this.addShake(1.6);
    else if (this.weaponId === 'machinegun') this.addShake(0.45);

    const bRail = this.weaponId === 'sniper' && this.weaponRar >= 3;
    const bRicochet = this.perks.ricochet
      + (this.weaponId === 'shotgun' ? 1 : 0)
      + (this.weaponId === 'rifle' && this.weaponRar >= 3 ? (this.weaponRar >= 4 ? 2 : 1) : 0)
      + (this.weaponId === 'laser' && this.weaponRar >= 4 ? 1 : 0);
    const bCryo = this.weaponId === 'machinegun' && this.weaponRar >= 3;
    const bAbsZero = this.weaponId === 'machinegun' && this.weaponRar >= 5;
    const bShred = this.weaponId === 'machinegun' && this.weaponRar >= 4;
    const bCluster = this.weaponId === 'rocket' && this.weaponRar >= 3;
    const bThermo = this.weaponId === 'rocket' && this.weaponRar >= 5;
    const bChain = this.perks.chain
      + (this.weaponId === 'laser' && this.weaponRar >= 3 ? (this.weaponRar >= 5 ? 3 : 1) : 0)
      + (this.weaponId === 'rifle' && this.weaponRar >= 4 ? 1 : 0)
      + (this.weaponId === 'sniper' && this.weaponRar >= 4 ? 2 : 0);
    const bSingularity = this.weaponId === 'rifle' && this.weaponRar >= 5;
    const bBurn = (this.weaponId === 'shotgun' && this.weaponRar >= 4)
      || (this.weaponId === 'rocket' && this.weaponRar >= 4)
      || (this.weaponId === 'laser' && this.weaponRar >= 5);
    const bKb = this.weaponId === 'shotgun' ? (this.weaponRar >= 3 ? 3.5 : 2.2) : 1;
    const bPierce = bRail ? 999 : pierce;
    const bBlast = (this.weaponId === 'shotgun' && this.weaponRar >= 5)
      ? 44 * this.stats.blastRadius
      : (this.weaponId === 'sniper' && this.weaponRar >= 5)
        ? blast * 1.5
        : (bThermo ? blast * 1.35 : blast);

    // Weapon-specific barrel kickback & tight parallel multi-barrel fan caps
    const recoilMap = { sniper: 1.0, shotgun: 0.9, rocket: 0.85, rifle: 0.35, machinegun: 0.25, laser: 0.12 };
    const kickAmt = recoilMap[this.weaponId] || 0.3;
    const maxFanMap = { sniper: 0.025, laser: 0.028, rifle: 0.055, rocket: 0.065, machinegun: 0.085, shotgun: 0.10 };
    const maxFan = maxFanMap[this.weaponId] || 0.06;
    const latStep = this.weaponId === 'sniper' || this.weaponId === 'rocket' ? 8 : 6;

    // Lane-clamped forward aim point so outer troopers fire cleanly down-corridor
    const aimX = this.aim.y <= DIVIDER_Y_MAX ? clamp(this.aim.x, laneMinX + 8, laneMaxX - 8) : this.aim.x;
    const aimY = Math.min(this.aim.y, this.squad.y - 120);

    let vfxCount = 0;
    const maxVfx = 10;

    for (let i = 0; i < figs.length; i += step) {
      const f = figs[i];
      f.recoil = Math.min(1.0, (f.recoil || 0) + kickAmt);
      const ox = clamp(this.squad.x + f.ox, laneMinX, laneMaxX);
      const oy = this.squad.y + f.oy - 12;
      const baseAng = Math.atan2(aimY - oy, aimX - ox);
      const fdx = Math.cos(baseAng);
      const fdy = Math.sin(baseAng);
      const perpX = -fdy;
      const perpY = fdx;
      const tipX = clamp(ox + fdx * 16, laneMinX, laneMaxX);
      const tipY = oy + fdy * 16;

      // Emit matching per-weapon muzzle / beam VFX aligned to barrel tip
      if (vfxCount < maxVfx) {
        vfxCount++;
        if (this.weaponId === 'rifle') {
          this.spawnGlowParticle(tipX, tipY, 20, 14, [0.25, 0.96, 1.0], 0.06);
        } else if (this.weaponId === 'machinegun') {
          const jit = ((this.volleyCount + i) & 1) ? 4 : -4;
          this.spawnGlowParticle(tipX + perpX * jit, tipY + perpY * jit, 20, 13, [1.0, 0.86, 0.28], 0.05);
          if (Math.random() < 0.25) this.spawnSpark(ox + perpX * 8, oy + perpY * 8, 18, [1.0, 0.85, 0.3], 0.55);
        } else if (this.weaponId === 'shotgun') {
          this.beams.push({ x: tipX, y: tipY, dx: fdx, dy: fdy, len: 48, width: 15, rgb: [1.0, 0.52, 0.14], coreRgb: [1.0, 0.92, 0.6], life: 0.08, maxLife: 0.08, rings: 0 });
        } else if (this.weaponId === 'sniper') {
          this.beams.push({ x: tipX, y: tipY, dx: fdx, dy: fdy, len: 820, width: 8.5 * rar.width, rgb: [0.78, 0.34, 1.0], coreRgb: [1.0, 0.96, 1.0], life: 0.20, maxLife: 0.20, rings: 3 });
        } else if (this.weaponId === 'rocket') {
          this.spawnGlowParticle(tipX, tipY, 22, 18, [1.0, 0.45, 0.18], 0.10);
          this.spawnSpark(ox - fdx * 10, oy - fdy * 10, 18, [1.0, 0.65, 0.22], 0.7);
        } else if (this.weaponId === 'laser') {
          this.spawnGlowParticle(tipX, tipY, 20, 15, [0.24, 1.0, 0.6], 0.07);
          this.beams.push({ x: tipX, y: tipY, dx: fdx, dy: fdy, len: 110, width: 5.5, rgb: [0.24, 1.0, 0.6], coreRgb: [0.96, 1.0, 0.98], life: 0.08, maxLife: 0.08, rings: 0 });
        }
      }

      for (let m = -extraAngles; m <= extraAngles; m++) {
        // Parallel lateral barrel offset + soft-capped micro-fan (never sprays out of bounds)
        const normM = extraAngles > 0 ? m / extraAngles : 0;
        const angOff = normM * Math.min(maxFan, extraAngles * 0.018);
        const mx = clamp(tipX + perpX * m * latStep, laneMinX + 2, laneMaxX - 2);
        const my = tipY + perpY * m * latStep;

        for (let p = 0; p < pellets; p++) {
          if (this.bullets.length >= MAX_BULLETS) return;
          // Stratified evenly-spaced cone for shotgun flechettes; tight random jitter for others
          let spreadOff;
          if (pellets > 1) {
            const frac = (p / (pellets - 1)) * 2 - 1;
            spreadOff = frac * effSpread + rand(-0.014, 0.014);
          } else {
            spreadOff = rand(-effSpread, effSpread);
          }
          const a = baseAng + angOff + spreadOff;
          const spd = w.speed * this.stats.projSpeed * rand(0.96, 1.04);
          this._spawnBullet(
            mx, my,
            Math.cos(a) * spd, Math.sin(a) * spd,
            dmgBase * (step > 1 ? step : 1),
            w.life * 1.45,
            bPierce,
            bBlast,
            bulletRgb,
            rar.width * this.squad.bulletWidth,
            rar.len,
            {
              lane,
              weaponId: this.weaponId,
              rail: bRail,
              ricochet: bRicochet,
              cryo: bCryo,
              absZero: bAbsZero,
              shred: bShred,
              cluster: bCluster,
              thermo: bThermo,
              chain: bChain,
              singularity: bSingularity,
              burn: bBurn,
              kb: bKb,
              arcSide: this.weaponId === 'rocket' ? (m !== 0 ? Math.sign(m) : (((this.volleyCount + i) & 1) ? 1 : -1)) : 0,
            }
          );
        }
      }
    }
  }

  _spawnBullet(x, y, vx, vy, dmg, life, pierce, blast, rgb, width, len, flags = {}) {
    if (this.bullets.length >= MAX_BULLETS) return;
    this.bullets.push({
      x, y, vx, vy, dmg, life, pierce, blast, rgb, width, len,
      lane: flags.lane || (x < DIVIDER_X ? 'left' : 'right'),
      weaponId: flags.weaponId || this.weaponId,
      rail: !!flags.rail,
      ricochet: flags.ricochet || 0,
      cryo: !!flags.cryo,
      absZero: !!flags.absZero,
      shred: !!flags.shred,
      cluster: !!flags.cluster,
      thermo: !!flags.thermo,
      chain: flags.chain || 0,
      singularity: !!flags.singularity,
      burn: !!flags.burn,
      kb: flags.kb || 1,
      homing: !!flags.homing,
      arcSide: flags.arcSide || 0,
      age: 0,
      hitIds: (pierce > 0 || (flags.ricochet || 0) > 0) ? new Set() : null,
    });
  }

  explode(x, y, radius, dmg, rgb = [1.0, 0.45, 0.15], isMini = false, exclude = null) {
    this.spawnRing(x, y, radius, rgb, isMini ? 0.25 : 0.4);
    if (!isMini) {
      this.audio.explode(radius > 95);
      this.addShake(radius > 100 ? 9 : 4.5);
    }
    const cnt = isMini ? 4 : 10;
    for (let i = 0; i < cnt; i++) this.spawnSpark(x, y, 14, rgb, isMini ? 0.8 : 1.4);

    if (dmg <= 0) return;
    const r2 = radius * radius;
    const blastLeft = x < DIVIDER_X;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (i >= this.enemies.length) i = this.enemies.length - 1;
      const e = this.enemies[i];
      if (!e || e === exclude) continue;
      if (y <= DIVIDER_Y_MAX && e.y <= DIVIDER_Y_MAX && (e.x < DIVIDER_X) !== blastLeft) continue;
      if (dist2(x, y, e.x, e.y) <= r2) {
        const mult = e.elite ? this.stats.bossDmg : 1;
        this._damageEnemy(e, dmg * this.stats.blastMult * mult, 0, true);
      }
    }
    if (this.boss && this.boss !== exclude && !(y <= DIVIDER_Y_MAX && !blastLeft)) {
      if (dist2(x, y, this.boss.x, this.boss.y) <= (radius + this.boss.radius) ** 2) {
        this.boss.takeDamage(dmg * this.stats.blastMult * this.stats.bossDmg, this);
      }
    }
  }

  _damageEnemy(e, rawDmg, critLv = 0, noRecurse = false) {
    if (e.hp <= 0) return;

    // Portal Rift Shield: every enemy takes 92% less damage while emerging from the portal
    if (e.y < -820) rawDmg *= 0.08;
    // Siege Colossus Armor-Break vulnerability (+25% dmg taken per broken stage!)
    else if (e.def.colossus && (e.breakStage || 0) > 0) rawDmg *= 1 + e.breakStage * 0.25;

    e.hp -= rawDmg;
    e.flash = 0.09;

    // Progressive 3D Breakaway Armor Chunks + Salvo Cancel Stagger on Siege Colossus!
    if (e.def.colossus && e.hp > 0) {
      const hpFrac = e.hp / Math.max(1, e.maxHp);
      const prevStage = e.breakStage || 0;
      const newStage = hpFrac <= 0.20 ? 4 : hpFrac <= 0.40 ? 3 : hpFrac <= 0.60 ? 2 : hpFrac <= 0.80 ? 1 : 0;
      if (newStage > prevStage) {
        e.breakStage = newStage;
        e.salvoPause = 0;
        e.salvoShots = 0;
        e.stunTimer = 1.25;
        const labels = ['', 'ARMOUR CRACKED! (+25% DMG)', 'PAULDRON SHATTERED! (+50% DMG)', 'CORE EXPOSED! (+75% DMG)', 'CRITICAL MELTDOWN! (2× DMG)'];
        this.addFloatText(e.x, e.y, e.scaleY + 26, labels[newStage], '#ff9d2e', 20);
        this.addShake(5.5);
        if (this.audio.armorBreak) this.audio.armorBreak(newStage);
        else this.audio.explode(false);
        this.spawnRing(e.x, e.y, 95, [1.0, 0.55, 0.16], 0.4);
        // Blast off obsidian plates, gold trim chunks & glowing molten shards
        this.spawnDebris(e.x, e.y, e.scaleY * (0.35 + newStage * 0.14), [0.18, 0.17, 0.22], 5, 1.25);
        this.spawnDebris(e.x, e.y, e.scaleY * (0.45 + newStage * 0.12), [0.98, 0.80, 0.28], 3, 1.05);
        this.spawnDebris(e.x, e.y, e.scaleY * 0.62, [1.0, 0.36, 0.10], 3, 0.9);
      } else if (e.y >= -820 && Math.random() < 0.12) {
        // Occasional smaller armor flakes chipped off under heavy fire
        const col = Math.random() < 0.35 ? [0.98, 0.80, 0.28] : [0.22, 0.20, 0.26];
        this.spawnDebris(e.x, e.y, rand(40, e.scaleY * 0.85), col, 1, 0.65);
      }
    }

    // Floating damage text (sampled when super busy so screen stays readable)
    if (critLv >= 1 || this.floatTexts.length < 48 || Math.random() < 0.22) {
      const col = critLv >= 2 ? '#ff38b8' : critLv === 1 ? '#ffd23f' : '#d8f3ff';
      const sz = critLv >= 2 ? 20 : critLv === 1 ? 16 : 12;
      const tag = critLv >= 2 ? `!! ${fmtNum(rawDmg)}` : critLv === 1 ? `! ${fmtNum(rawDmg)}` : fmtNum(rawDmg);
      this.addFloatText(e.x + rand(-10, 10), e.y, e.scaleY + 12, tag, col, sz);
    }

    // True stacking burn (Plasma Burn perk + Dragon Breath / Napalm Core / Gamma Overload weapon perks)
    if (this.perks.burn > 0) {
      e.burn = 2.6;
      e.burnStacks = Math.min(6 + this.perks.burn * 3, (e.burnStacks || 0) + 1);
      e.burnDmg = Math.min(1e120, (e.burnDmg || 0) + rawDmg * 0.14 * this.perks.burn);
    }

    // Blood Frenzy Duo Synergy: Hyper-Crits have a 15% chance to instantly recruit +1 Trooper
    if (critLv >= 2 && this.duos.has('blood_frenzy') && Math.random() < 0.15) {
      this.squad.add(1);
    }

    if (this.perks.vortex > 0 && critLv >= 1 && Math.random() < 0.18 && this.vortexes.length < 5) {
      this.vortexes.push({ x: e.x, y: e.y, life: 1.6, r: 120 + this.perks.vortex * 20 });
      this.audio.vortex();
    }

    if (!noRecurse && this.perks.chain > 0 && Math.random() < 0.38) {
      this._chainLightning(e, rawDmg * (0.35 + this.perks.chain * 0.14), 2 + this.perks.chain);
    }

    if (e.hp <= 0) {
      this.killEnemy(e);
    }
  }

  _chainLightning(src, dmg, jumps) {
    let cur = src;
    let zapped = false;
    const hit = new Set([src]);
    for (let j = 0; j < jumps; j++) {
      let best = null, bestD2 = 160 * 160;
      const from = cur;
      this._queryGridRadius(from.x, from.y, 160, (other) => {
        if (other.hp <= 0 || hit.has(other)) return;
        const d2 = dist2(from.x, from.y, other.x, other.y);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = other;
        }
      });
      if (!best) break;
      hit.add(best);
      // Render glowing lightning streak in 3D
      const dx = best.x - cur.x, dy = best.y - cur.y;
      const len = Math.hypot(dx, dy) || 1;
      this.renderer.pushStreak(
        (cur.x + best.x) * 0.5, (cur.y + best.y) * 0.5, 22,
        dx / len, dy / len, 0,
        4.5, len * 0.5, 0.3, 0.95, 1.0, 0.95
      );
      if (!zapped) { this.audio.chainZap(); zapped = true; }
      this._damageEnemy(best, dmg, 0, true);
      cur = best;
    }
  }

  killEnemy(e) {
    const idx = this.enemies.indexOf(e);
    if (idx !== -1) this.enemies.splice(idx, 1);

    this.kills++;
    this.combo++;
    this.comboTimer = 2.6;
    const comboBoost = this.combo >= 100 ? 1.6 : this.combo >= 50 ? 1.35 : this.combo >= 25 ? 1.15 : 1.0;
    const wasOdReady = this.odCharge >= 100;
    this.odCharge = Math.min(100, this.odCharge + 0.42 * this.stats.odCharge * comboBoost);
    if (!wasOdReady && this.odCharge >= 100 && this.overdrive <= 0 && this.audio.overdriveReady) {
      this.audio.overdriveReady();
    }
    this.audio.kill(this.combo);

    // 60fps instanced 0.16s enemy death-pop (flash white + squash-pop silhouette)
    if (this.deathPops.length < 90) {
      this.deathPops.push({
        mesh: e.def.mesh,
        x: e.x,
        y: e.y,
        sx: e.scaleX,
        sy: e.scaleY,
        sz: e.scaleZ,
        rotY: Math.atan2(this.squad.x - e.x, this.squad.y - e.y),
        life: 0.16,
        maxLife: 0.16,
      });
    }

    const comboMult = 1 + Math.min(5, Math.floor(this.combo / 10) * 0.45);
    this.score += Math.round(e.score * comboMult * (1 + 0.08 * this.wave));
    // Auto-collect XP immediately on kill (boosted at high kill combos!)
    this.addXp(e.coins * 0.42 * this.stats.coinMult * comboBoost);

    // Death sparks (extra spectacle + guaranteed power-up when felling a Siege Colossus!)
    if (e.def.colossus) {
      this.colossusKills++;
      this.addShake(11);
      this.audio.explode(true);
      this.spawnRing(e.x, e.y, 140, [1.0, 0.52, 0.14], 0.55);
      this.addFloatText(e.x, e.y, 95, 'COLOSSUS FELLED!', '#ffe37a', 22);
      for (let i = 0; i < 14; i++) this.spawnSpark(e.x, e.y, 24, [1.0, 0.62, 0.18], 1.5);
      this.spawnDebris(e.x, e.y, e.scaleY * 0.55, [0.18, 0.17, 0.22], 8, 1.45);
      this.spawnDebris(e.x, e.y, e.scaleY * 0.72, [0.98, 0.80, 0.28], 5, 1.25);
      this.spawnDebris(e.x, e.y, e.scaleY * 0.60, [1.0, 0.36, 0.10], 5, 1.1);
      this.pickups.push(new Pickup(e.x, e.y, 'power', 1, (Math.random() * POWERUPS.length) | 0));
    } else {
      for (let i = 0; i < 4; i++) this.spawnSpark(e.x, e.y, 14, e.def.color, 1.0);
    }

    // Splitter spawns 3 mini-stalkers
    if (e.def.splits && this.enemies.length < MAX_LIVE_ENEMIES) {
      for (let k = -1; k <= 1; k++) {
        const child = new Enemy('runner', clamp(e.x + k * 18, 26, W - 26), e.y, this.diff);
        child.maxHp = e.maxHp * 0.28;
        child.hp = child.maxHp;
        child.scaleX *= 0.72; child.scaleY *= 0.72; child.scaleZ *= 0.72;
        this.enemies.push(child);
      }
    }

    // Volatile Kills perk (queued into delayedBlasts to prevent call-stack overflow on 1,800-enemy chain reactions!)
    if (this.perks.explodeDeath > 0 && this.delayedBlasts.length < 48) {
      this.delayedBlasts.push({
        delay: 0.025,
        x: e.x,
        y: e.y,
        radius: 68,
        dmg: e.maxHp * (0.28 + this.perks.explodeDeath * 0.14),
        rgb: e.def.color,
        exclude: null,
      });
    }

    // Thermal Shatter Duo Synergy: burning + chilled death triggers 2.2× shatter AoE blast
    if (this.duos.has('thermal_shatter') && e.burn > 0 && e.slow > 0 && this.delayedBlasts.length < 48) {
      this.delayedBlasts.push({
        delay: 0.02,
        x: e.x,
        y: e.y,
        radius: 95,
        dmg: e.maxHp * 2.2,
        rgb: [0.45, 0.85, 1.0],
        exclude: null,
      });
    }

    // Implosion Chain Duo Synergy: kills inside a Vortex expand it & trigger bonus chain-detonations
    if (this.duos.has('implosion_chain') && this.vortexes.length > 0) {
      for (const v of this.vortexes) {
        if (dist2(e.x, e.y, v.x, v.y) <= v.r * v.r) {
          v.r = Math.min(260, v.r + 18);
          v.life = Math.min(3.5, v.life + 0.35);
          if (this.delayedBlasts.length < 48) {
            this.delayedBlasts.push({
              delay: 0.03,
              x: e.x,
              y: e.y,
              radius: 82,
              dmg: e.maxHp * 0.75,
              rgb: [0.76, 0.36, 1.0],
              exclude: null,
            });
          }
          break;
        }
      }
    }

    // Nanite Siphon perk
    if (this.perks.vamp > 0) {
      this.vampKillCount++;
      const req = Math.max(12, 42 - this.perks.vamp * 5);
      if (this.vampKillCount >= req) {
        this.vampKillCount = 0;
        this.squad.add(1);
      }
    }

    // Coin & Power-up drops (cap live pickups at 45 by stacking excess coin value for smooth FPS)
    if (this.pickups.length < 45) {
      this.pickups.push(new Pickup(e.x, e.y, 'coin', e.coins));
    } else {
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        if (this.pickups[i].kind === 'coin') {
          this.pickups[i].val += e.coins;
          break;
        }
      }
    }
    const pwChance = (e.elite ? 0.18 : 0.007) * this.stats.dropMult;
    if (Math.random() < pwChance && this.pickups.length < 52) {
      this.pickups.push(new Pickup(e.x, e.y, 'power', 1, (Math.random() * POWERUPS.length) | 0));
    }
  }

  killBoss() {
    const b = this.boss;
    if (!b) return;
    this.boss = null;
    this.bossKills++;
    this.pendingBossReward = true;
    this.renderer.bossDanger = 0;
    this.hitstop = 0.09;
    this.addShake(24);
    this.audio.explode(true);
    this.enemyBullets.length = 0;
    this.hazards.length = 0;

    for (let i = 0; i < 36; i++) this.spawnSpark(b.x, b.y, 28, b.def.color, 2.1);
    this.spawnRing(b.x, b.y, 260, b.def.color, 0.8);

    const scoreBonus = Math.round(6000 * b.num * (1 + 0.1 * this.wave));
    const coinBonus = 30 * this.diff.coin * this.stats.coinMult;
    const soldierBonus = Math.max(8, Math.round((8 + b.num * 4) * this.stats.recruitMult));
    this.score += scoreBonus;
    this.coins += coinBonus;
    this.totalCoins += coinBonus;
    this.addXp(coinBonus * 0.42);
    this.squad.add(soldierBonus);

    // Mega-Boss (every 25 levels) drops Ascension Cores!
    if (b.mega) {
      const coreGain = Math.max(1, Math.round((1 + Math.floor(this.wave / 25)) * (1 + (this.save.asc.asc_cores || 0) * 0.25)));
      this.save.cores += coreGain;
      this.writeSave();
      this.ui.toast('ASCENSION CORE ACQUIRED', `+${coreGain} Core(s) from ${b.def.name}`, 'Spend in Ascension Tree');
    }

    // Immediate medal payout on boss kill
    const medalBonus = Math.round((4 + b.num * 2) * (1 + (this.save.up.bounty || 0) * 0.15) * Math.pow(1.5, this.save.asc.asc_medals || 0));
    this.save.medals += medalBonus;
    this.writeSave();

    this.pickups.push(new Pickup(b.x, b.y, 'power', 1, (Math.random() * POWERUPS.length) | 0));
    this.addFloatText(b.x, b.y, 90, `BOSS DEFEATED! +${medalBonus} 🎖`, '#ffd23f', 24);
  }

  _buildGrid() {
    for (let i = 0; i < this._usedGridCells.length; i++) this._usedGridCells[i].length = 0;
    this._usedGridCells.length = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const cx = Math.floor(e.x / CELL);
      const cy = Math.floor(e.y / CELL);
      const key = (cx + 100) * 1000 + (cy + 100);
      let arr = this.grid.get(key);
      if (!arr) { arr = []; this.grid.set(key, arr); }
      if (arr.length === 0) this._usedGridCells.push(arr);
      arr.push(e);
    }

    for (let i = 0; i < this._usedSepCells.length; i++) this._usedSepCells[i].length = 0;
    this._usedSepCells.length = 0;
    this._sepBig.length = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.radius > SEP_SMALL_R) { this._sepBig.push(e); continue; }
      const key = (Math.floor(e.x / SEP_CELL) + 100) * 1000 + (Math.floor(e.y / SEP_CELL) + 100);
      let arr = this.sepGrid.get(key);
      if (!arr) { arr = []; this.sepGrid.set(key, arr); }
      if (arr.length === 0) this._usedSepCells.push(arr);
      arr.push(e);
    }
  }

  _queryGrid(x, y, fn) {
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const arr = this.grid.get((cx + ox + 100) * 1000 + (cy + oy + 100));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          if (fn(arr[i]) === false) return;
        }
      }
    }
  }

  // Soft crowd separation (heavy enemies resist being shoved by the crowd). Runs for every enemy
  // every frame, so it uses its own fine grid and no per-neighbour closure: the old 64px 3x3
  // scan cost hundreds of checks per enemy once a 1,800-enemy horde packed together.
  _separate(e, sepMult) {
    if (e.radius > SEP_SMALL_R) {
      this._queryGrid(e.x, e.y, (other) => { this._push(e, other, sepMult); });
      return;
    }
    const cx = Math.floor(e.x / SEP_CELL);
    const cy = Math.floor(e.y / SEP_CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const arr = this.sepGrid.get((cx + ox + 100) * 1000 + (cy + oy + 100));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) this._push(e, arr[i], sepMult);
      }
    }
    for (let i = 0; i < this._sepBig.length; i++) this._push(e, this._sepBig[i], sepMult);
  }

  _push(e, other, sepMult) {
    if (other === e) return;
    const dx = e.x - other.x, dy = e.y - other.y;
    const minR = (e.radius + other.radius) * 0.75;
    const d2 = dx * dx + dy * dy;
    if (d2 > 0.01 && d2 < minR * minR) {
      const d = Math.sqrt(d2);
      const push = (minR - d) * 0.25 * sepMult;
      e.x += (dx / d) * push;
      e.y += (dy / d) * push;
    }
  }

  // Grid query covering every cell within `r` of (x, y); callers still distance-check
  _queryGridRadius(x, y, r, fn) {
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    const span = Math.ceil(r / CELL);
    for (let ox = -span; ox <= span; ox++) {
      for (let oy = -span; oy <= span; oy++) {
        const arr = this.grid.get((cx + ox + 100) * 1000 + (cy + oy + 100));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) fn(arr[i]);
      }
    }
  }

  update(dt, input) {
    dt = Math.min(0.05, dt);
    this.time += dt;
    this.renderer.time = this.time;
    this.renderer.chromatic = lerp(this.renderer.chromatic, 0.0012, dt * 8);
    this.renderer.overdrive = lerp(this.renderer.overdrive, this.overdrive > 0 ? 1 : 0, dt * 6);
    const hasColossus = this.enemies.some((e) => e.def.colossus);
    const targetDanger = this.boss
      ? 0.65 + 0.35 * Math.sin(this.time * 4)
      : hasColossus
        ? 0.35 + 0.12 * Math.sin(this.time * 3)
        : 0;
    this.renderer.bossDanger = lerp(this.renderer.bossDanger, targetDanger, dt * 4);

    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 36);

    if (this.state !== 'playing') {
      // Smoothly muffle the beat during Drafts instead of hard-cutting
      if (this.state === 'draft') {
        this.audio.updateMusic(dt, false, this.overdrive > 0, !!this.boss, {
          draft: true,
          danger: this.dangerLevel,
          bossPhase: this.boss ? this.boss.phase : 0,
          hasColossus,
        });
      }
      // Gentle menu background animation
      if (this.state === 'menu') {
        this.renderer.scroll += 95 * dt;
        this.renderer.updateCamera(W * 0.5, 0, 0);
      }
      return;
    }

    this.audio.updateMusic(dt, true, this.overdrive > 0, !!this.boss, {
      draft: false,
      danger: this.dangerLevel,
      bossPhase: this.boss ? this.boss.phase : 0,
      hasColossus,
    });

    this._updateDanger(dt);
    if (this.lastStand > 0) {
      this.lastStand = Math.max(0, this.lastStand - dt);
      if (this.lastStand <= 0) {
        this.squad.count = 0;
        this.squad.sync(true);
        this.gameOver();
        return;
      }
      dt *= 0.3; // slow-mo while the player decides to dash
    }

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      this._updateParticles(dt);
      this._updateCamera();
      return;
    }

    this.renderer.scroll += (this.overdrive > 0 ? 280 : 145) * dt;

    // Power-up timers
    for (const k of Object.keys(this.powers)) {
      if (this.powers[k] > 0) this.powers[k] = Math.max(0, this.powers[k] - dt);
    }
    if (this.overdrive > 0) this.overdrive = Math.max(0, this.overdrive - dt);
    if (this.freshArsenal > 0) this.freshArsenal = Math.max(0, this.freshArsenal - dt);
    if (this.delayedBlasts.length > 0) {
      for (let i = this.delayedBlasts.length - 1; i >= 0; i--) {
        const db = this.delayedBlasts[i];
        db.delay -= dt;
        if (db.delay <= 0) {
          this.delayedBlasts.splice(i, 1);
          this.explode(db.x, db.y, db.radius, db.dmg, db.rgb, true, db.exclude);
          if (this.audio.clusterPop) this.audio.clusterPop();
        }
      }
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // Input & Aiming
    const axis = input.axis();
    this.squad.update(dt, axis, this);
    this._updateAim(input);

    // Auto-Recruit: automatically buy squad units when affordable
    if (this.autoRecruit && this.coins >= this.getRecruitCost()) {
      this.recruit();
    }

    // Squad firing
    this.squad.fireCd -= dt;
    if (this.squad.fireCd <= 0 && (this.enemies.length > 0 || this.boss || this.gates.length > 0 || this.barrels.length > 0)) {
      this.fireVolley();
    }

    // Orbital laser drones
    this._updateDrones(dt);

    // Cryo Frostbite Aura perk
    if (this.perks.cryoNova > 0) {
      this.cryoPulseCd -= dt;
      if (this.cryoPulseCd <= 0) {
        this.cryoPulseCd = Math.max(1.4, 3.5 - this.perks.cryoNova * 0.35);
        this.spawnRing(this.squad.x, this.squad.y, 180, [0.38, 0.72, 1.0], 0.45);
        for (const e of this.enemies) {
          if (dist2(this.squad.x, this.squad.y, e.x, e.y) < 185 * 185) {
            e.slow = 2.0;
          }
        }
      }
    }

    // Wave Director
    this._updateDirector(dt);

    // Spatial Grid + Enemy Separation + Updates
    this._buildGrid();
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (i >= this.enemies.length) i = this.enemies.length - 1;
      const e = this.enemies[i];
      if (!e) continue;
      // Soft separation (heavy enemies resist being shoved by the crowd)
      const sepMult = 1 - (e.def.kbResist || 0);
      if (sepMult > 0) this._separate(e, sepMult);
      const sepMaxX = e.y <= DIVIDER_Y_MAX ? DIVIDER_X - DIVIDER_HALF_W - e.radius : W - 22;
      e.x = clamp(e.x, 22, sepMaxX);
      if (!e.update(dt, this)) {
        const idx = this.enemies.indexOf(e);
        if (idx !== -1) this.enemies.splice(idx, 1);
      }
    }

    // Singularity Vortexes
    for (let i = this.vortexes.length - 1; i >= 0; i--) {
      const v = this.vortexes[i];
      v.life -= dt;
      if (v.life <= 0) { this.vortexes.splice(i, 1); continue; }
      for (const e of this.enemies) {
        const dx = v.x - e.x, dy = v.y - e.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < v.r * v.r && d2 > 4) {
          const d = Math.sqrt(d2);
          const pull = 140 * (1 - (e.def.kbResist || 0)) * dt;
          e.x += (dx / d) * pull;
          e.y += (dy / d) * pull;
        }
      }
    }

    // Boss
    if (this.boss) {
      this.boss.update(dt, this);
      if (this.boss && this.boss.hp <= 0) {
        this.killBoss();
      }
    }

    // Bullets
    this._updateBullets(dt);
    this._updateEnemyBullets(dt);
    this._updateHazards(dt);

    // Gates & Pickups
    for (let i = this.gates.length - 1; i >= 0; i--) {
      const claimed = this.gates[i].update(dt, this);
      if (claimed) {
        this.audio.gateClaim(claimed.weapon ? claimed.rar : -1);
        this.score += 75 * this.wave;
        this.addFloatText(this.squad.x, this.squad.y, 75, claimed.getLabel(this), '#3ff6ff', 20);
        this.spawnRing(this.squad.x, this.squad.y, 110, [0.25, 0.96, 1.0], 0.45);
        this.gates.splice(i, 1);
      } else if (this.gates[i].done) {
        this.gates.splice(i, 1);
      }
    }
    this.vacuum = this.enemies.length === 0 && !this.boss && this.spawnQueue.length === 0;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      if (!this.pickups[i].update(dt, this)) this.pickups.splice(i, 1);
    }

    this._updateParticles(dt);
    this._updateCamera();

    // Achievements check every 0.5s
    this.achCheckCd -= dt;
    if (this.achCheckCd <= 0) {
      this.achCheckCd = 0.5;
      this._checkAchievements();
    }

    if (this.squad.count <= 0) {
      if (!this.lastStandUsed) this._startLastStand();
      else this.gameOver();
    }
  }

  // Called by Squad.takeDamage with the soldiers a hit removed
  onSquadLoss(n, source) {
    this.lossBySource[source] = (this.lossBySource[source] || 0) + n;
    this.lossLog.push({ t: this.time, n });
    this.pendingLossText += n;
  }

  _updateDanger(dt) {
    while (this.lossLog.length && this.time - this.lossLog[0].t > 2) this.lossLog.shift();
    let recent = 0;
    for (const l of this.lossLog) recent += l.n;
    const count = this.squad.count;
    const share = recent / Math.max(1, count + recent);
    let target = clamp(share * 4, 0, 1);
    if (count > 0 && count < 10) target = Math.max(target, 0.35 + 0.15 * Math.sin(this.time * 7));
    if (this.lastStand > 0) target = 1;
    this.dangerLevel = lerp(this.dangerLevel, target, Math.min(1, dt * 6));

    // Floating "−N" over the squad, batched so heavy hits read as one number
    this.lossTextCd -= dt;
    if (this.pendingLossText > 0 && this.lossTextCd <= 0) {
      this.addFloatText(this.squad.x + rand(-14, 14), this.squad.y, 60, `−${fmtNum(this.pendingLossText)}`, '#ff3868', share > 0.1 ? 20 : 15);
      this.pendingLossText = 0;
      this.lossTextCd = 0.3;
    }

    // Heartbeat when the squad is nearly gone
    this.heartbeatCd -= dt;
    if (count > 0 && count < 10 && this.heartbeatCd <= 0) {
      if (this.audio.heartbeat) this.audio.heartbeat(1 - count / 10);
      this.heartbeatCd = 0.55 + count * 0.05;
    }
  }

  _startLastStand() {
    this.lastStandUsed = true;
    this.lastStand = 1.5;
    this.squad.count = 1;
    this.squad.sync(true);
    this.squad.dashCd = 0;
    this.addShake(14);
    this.renderer.chromatic = 0.01;
    this.showBanner('LAST STAND', 'DASH TO SURVIVE!', '#ff3868');
    if (this.audio.bossPhase) this.audio.bossPhase();
  }

  _escapeLastStand() {
    this.lastStand = 0;
    const gain = Math.max(4, Math.round(3 + this.wave * 0.5));
    this.squad.add(gain);
    this.addFloatText(this.squad.x, this.squad.y, 70, `SURVIVED! +${fmtNum(gain)}`, '#3dff9a', 20);
    this.spawnRing(this.squad.x, this.squad.y, 130, [0.25, 0.96, 1.0], 0.6);
  }

  // Top damage sources for the game-over screen
  lossBreakdown(limit = 3) {
    const entries = Object.entries(this.lossBySource);
    const total = entries.reduce((s, [, n]) => s + n, 0);
    if (total <= 0) return [];
    return entries
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([src, n]) => ({ src, n, pct: Math.round((n / total) * 100) }));
  }

  _updateAim(input) {
    const useAuto = this.autoAim || input.touch.active;
    if (useAuto) {
      const inRightLane = this.squad.x >= DIVIDER_X;
      let best = null;
      if (inRightLane) {
        // Right lane auto-aim: defend against breached nearby enemies first, else pump closest Right gate
        let bestD2 = 200 * 200;
        for (const e of this.enemies) {
          if (e.y <= DIVIDER_Y_MAX || e.x < 340) continue;
          const d2 = dist2(this.squad.x, this.squad.y, e.x, e.y);
          if (d2 < bestD2) { bestD2 = d2; best = { x: e.x, y: e.y }; }
        }
        if (!best) {
          let bestGateD2 = Infinity;
          for (const gp of this.gates) {
            if (gp.slot.claimed || gp.y < SPAWN_FAR || gp.y > this.squad.y + 10) continue;
            const d2 = dist2(this.squad.x, this.squad.y, gp.cx, gp.y);
            if (d2 < bestGateD2) { bestGateD2 = d2; best = { x: gp.cx, y: gp.y }; }
          }
        }
      } else {
        best = this.boss ? { x: this.boss.x, y: this.boss.y, d2: dist2(this.squad.x, this.squad.y, this.boss.x, this.boss.y) * 0.7 } : null;
        for (const e of this.enemies) {
          if (e.y < SPAWN_FAR || (e.y <= DIVIDER_Y_MAX && e.x >= DIVIDER_X)) continue;
          const d2 = dist2(this.squad.x, this.squad.y, e.x, e.y);
          if (!best || d2 < best.d2) best = { x: e.x, y: e.y, d2 };
        }
      }
      if (best) {
        this.aim.x = lerp(this.aim.x, best.x, 0.35);
        this.aim.y = lerp(this.aim.y, best.y, 0.35);
      } else {
        this.aim.x = inRightLane ? clamp(this.squad.x, 420, 590) : clamp(this.squad.x, 60, 340);
        this.aim.y = 120;
      }
    } else if (input.pointer.hasMoved) {
      const pt = this.renderer.unproject(input.pointer.x, input.pointer.y);
      this.aim.x = pt.x;
      this.aim.y = pt.y;
    }
  }

  _updateDrones(dt) {
    const sq = this.squad;
    const inRightLane = sq.x >= DIVIDER_X;
    const lane = inRightLane ? 'right' : 'left';
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      d.ang += dt * 2.2;
      d.cd -= dt;
      const dx = sq.x + Math.cos(d.ang + i * 0.9) * 56;
      const dy = sq.y + Math.sin(d.ang + i * 0.9) * 34;
      if (d.cd <= 0) {
        let tx = 0, ty = 0, found = false;
        if (inRightLane) {
          let bestD2 = 600 * 600;
          for (const gp of this.gates) {
            if (gp.slot.claimed || gp.y < SPAWN_FAR) continue;
            const gd2 = dist2(dx, dy, gp.cx, gp.y);
            if (gd2 < bestD2) { bestD2 = gd2; tx = gp.cx; ty = gp.y; found = true; }
          }
        } else {
          let bestD2 = 480 * 480;
          if (this.boss) { bestD2 = dist2(dx, dy, this.boss.x, this.boss.y); tx = this.boss.x; ty = this.boss.y; found = true; }
          for (const e of this.enemies) {
            if (e.y <= DIVIDER_Y_MAX && e.x >= DIVIDER_X) continue;
            const ed2 = dist2(dx, dy, e.x, e.y);
            if (ed2 < bestD2) { bestD2 = ed2; tx = e.x; ty = e.y; found = true; }
          }
        }
        if (found) {
          d.cd = this.duos.has('overclock_swarm') ? 0.21 : 0.42;
          const ang = Math.atan2(ty - dy, tx - dx);
          this._spawnBullet(
            dx, dy, Math.cos(ang) * 1100, Math.sin(ang) * 1100,
            this.estimateDps() * 0.14, 0.85, 1, 0, [0.24, 1.0, 0.6], 1.1, 1.3,
            { lane, weaponId: 'laser' }
          );
        } else {
          d.cd = 0.2;
        }
      }
    }
  }

  _updateDirector(dt) {
    if (this.phase === 'wave') {
      if (this.warpRamp > 0) this.warpRamp = Math.max(0, this.warpRamp - dt);
      if (this.spawnQueue.length > 0) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0 && this.enemies.length < MAX_LIVE_ENEMIES) {
          // Spawn dense 22-wide shoulder-to-shoulder phalanx rows rapidly to pack the bridge
          const cols = Math.min(this.spawnQueue.length, 22);
          const laneLeft = 28;
          const laneRight = 356;
          const stepX = cols > 1 ? (laneRight - laneLeft) / (cols - 1) : 0;
          const rowY = SPAWN_FAR + rand(15, 50);
          for (let i = 0; i < cols; i++) {
            const kind = this.spawnQueue.pop();
            const ex = laneLeft + i * stepX + rand(-5, 5);
            const ey = rowY + rand(-8, 8);
            this.enemies.push(new Enemy(kind, ex, ey, this.diff));
            if (kind === 'colossus' && this.renderer.triggerPortalSurge) {
              this.renderer.triggerPortalSurge(1.25);
            }
          }
          // Rows arrive up to 4x slower right after a warp, easing to the normal rate
          this.spawnTimer = 0.14 * (1 + 3 * this.warpRamp / WARP_RAMP_TIME);
        }
      }

      if (this.spawnQueue.length === 0 && this.enemies.length === 0 && !this.boss) {
        this.phase = 'checkpoint';
      }
    } else if (this.phase === 'checkpoint') {
      if (this.gates.length === 0) {
        this.phase = 'intermission';
        this.phaseTimer = 0.7;
      }
    } else if (this.phase === 'intermission') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.startWave(this.wave + 1);
      }
    }
  }

  _updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;
      if (b.life <= 0 || b.y < SPAWN_FAR - 350 || b.y > VIEW_H + 100 || b.x < -80 || b.x > W + 80) {
        this.bullets.splice(i, 1);
        continue;
      }

      // Homing steering
      if (b.homing) {
        let target = this.boss;
        let bestD2 = target ? dist2(b.x, b.y, target.x, target.y) : 340 * 340;
        for (const e of this.enemies) {
          const d2 = dist2(b.x, b.y, e.x, e.y);
          if (d2 < bestD2) { bestD2 = d2; target = e; }
        }
        if (target) {
          const spd = Math.hypot(b.vx, b.vy) || 500;
          const tx = target.x - b.x, ty = target.y - b.y;
          const td = Math.hypot(tx, ty) || 1;
          b.vx = lerp(b.vx, (tx / td) * spd, dt * 8);
          b.vy = lerp(b.vy, (ty / td) * spd, dt * 8);
        }
      }

      const prevX = b.x;
      const prevY = b.y;
      b.age = (b.age || 0) + dt;
      // Subtle micro-salvo S-curve arc on rockets during initial launch
      if (b.arcSide && b.age < 0.28) {
        const arcPush = Math.sin((b.age / 0.28) * Math.PI * 2) * b.arcSide * 95 * dt;
        b.x += arcPush;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Rocket crisp thruster core exhaust (no muddy additive grey haze)
      if (b.weaponId === 'rocket' && Math.random() < 0.65) {
        const spd = Math.hypot(b.vx, b.vy) || 1;
        const tx = b.x - (b.vx / spd) * 14;
        const ty = b.y - (b.vy / spd) * 14;
        this.spawnGlowParticle(tx, ty, 19, 13, [1.0, 0.58, 0.14], 0.11);
      }

      // Cross-lane canyon divider wall check (x in [366..394] while y <= DIVIDER_Y_MAX)
      const divL = DIVIDER_X - DIVIDER_HALF_W;
      const divR = DIVIDER_X + DIVIDER_HALF_W;
      if (b.y <= DIVIDER_Y_MAX || prevY <= DIVIDER_Y_MAX) {
        const crossedL = b.lane === 'left' && b.x >= divL;
        const crossedR = b.lane === 'right' && b.x <= divR;
        if (crossedL || crossedR) {
          const wallX = crossedL ? divL : divR;
          const hitY = Math.min(b.y, DIVIDER_Y_MAX);
          this.spawnSpark(wallX, hitY, 20, [1.0, 0.85, 0.4], 0.9);
          this.bullets.splice(i, 1);
          continue;
        }
      }

      let consumed = false;

      // Shootable Right-Side Upgrade Gates check (only Right-lane bullets can pump gates!)
      if (b.lane === 'right') {
        for (const gp of this.gates) {
          if (Math.abs(b.y - gp.y) < 24 && b.x >= gp.x1 - 8 && b.x <= gp.x2 + 8) {
            const slot = gp.slot;
            if (!slot.claimed) {
              // Roll crits on gate hits so Crit-focused weapons pump gates at full DPS!
              const { dmg: gateDmg } = this._rollCrit(b.dmg);
              const leveled = slot.pump(gateDmg, this);
              this.spawnSpark(b.x, gp.y, 30, b.rgb, 0.9);
              if (leveled) {
                this.maxGateTier = Math.max(this.maxGateTier, slot.tier || 0);
                this.addFloatText(gp.cx, gp.y, 96, '★ GATE EVOLVED! ★', '#ffd23f', 18);
                this.spawnRing(gp.cx, gp.y, 70, [1.0, 0.85, 0.25], 0.35);
              }
              consumed = true;
              break;
            }
          }
        }
      }
      if (consumed) { this.bullets.splice(i, 1); continue; }

      // Boss Pylons + Boss hit (blocked for Right-lane bullets while boss is north of divider)
      if (this.boss && (b.lane === 'left' || this.boss.y > DIVIDER_Y_MAX)) {
        for (const py of this.boss.pylons) {
          if (py.hp > 0 && dist2(b.x, b.y, py.x, py.y) < 26 * 26) {
            py.hp -= b.dmg;
            this.spawnSpark(b.x, b.y, 26, [1.0, 0.85, 0.25], 1.1);
            consumed = true;
            break;
          }
        }
        if (!consumed && (!b.hitIds || !b.hitIds.has(this.boss)) && dist2(b.x, b.y, this.boss.x, this.boss.y) < (this.boss.radius + 10) ** 2) {
          if (b.hitIds) b.hitIds.add(this.boss);
          const { dmg: rawDmg, critLv } = this._rollCrit(b.dmg * this.stats.bossDmg);
          const match = getWeaponMatchup(b.weaponId, this.boss, critLv);
          const dmg = rawDmg * match.mult;
          this.boss.takeDamage(dmg, this);
          this.audio.hit(critLv, match.tag);
          const sparkCol = match.tag === 'armor_res' ? [1.0, 0.92, 0.62] : b.rgb;
          this.spawnSpark(b.x, b.y, 24, sparkCol, match.tag === 'armor_res' ? 1.35 : 1.0);
          if (b.blast > 0) this._bulletBlast(b, dmg, this.boss);
          if (b.pierce > 0) b.pierce--;
          else consumed = true;
        }
      }
      if (consumed) { this.bullets.splice(i, 1); continue; }

      // Spatial Grid Enemy collisions (Right-lane bullets can only hit enemies that breached y > DIVIDER_Y_MAX)
      let hitTarget = null;
      this._queryGrid(b.x, b.y, (e) => {
        if (b.hitIds && b.hitIds.has(e)) return;
        if (b.lane === 'right' && e.y <= DIVIDER_Y_MAX) return;
        const r = e.radius + 8 + b.width * 2;
        if (dist2(b.x, b.y, e.x, e.y) <= r * r) {
          hitTarget = e;
          return false;
        }
      });

      if (hitTarget) {
        if (b.hitIds) b.hitIds.add(hitTarget);
        const mult = (hitTarget.elite ? this.stats.bossDmg : 1) * (hitTarget.slow > 0 && this.perks.cryoNova > 0 ? 1.25 : 1);
        const { dmg: rawDmg, critLv } = this._rollCrit(b.dmg * mult);
        const match = getWeaponMatchup(b.weaponId, hitTarget, critLv);
        const shredMult = b.shred && hitTarget.def.armor === 'heavy' ? 1.30 : 1.0;
        // Scatter Cannon point-blank "meatshot": +30% damage on targets close to the squad
        const isMeatshot = b.weaponId === 'shotgun' && dist2(this.squad.x, this.squad.y, hitTarget.x, hitTarget.y) < 240 * 240;
        const dmg = rawDmg * match.mult * shredMult * (isMeatshot ? 1.3 : 1);
        this._damageEnemy(hitTarget, dmg, critLv);

        // Tier 4-5 Weapon Perks: Burn (Dragon Breath/Napalm/Gamma), Singularity Bolts, Weapon Chain Arc, Absolute Zero
        if (b.burn && hitTarget.hp > 0) {
          hitTarget.burn = 2.8;
          hitTarget.burnStacks = Math.min(10, (hitTarget.burnStacks || 0) + 1);
          hitTarget.burnDmg = Math.min(1e120, (hitTarget.burnDmg || 0) + dmg * 0.22);
        }
        if (b.singularity && critLv >= 1 && Math.random() < 0.22 && this.vortexes.length < 5) {
          this.vortexes.push({ x: hitTarget.x, y: hitTarget.y, life: 1.5, r: 135 });
          this.audio.vortex();
        }
        if (b.chain > 0 && Math.random() < 0.40) {
          this._chainLightning(hitTarget, dmg * 0.45, b.chain + 1);
        }
        if (b.absZero && hitTarget.hp <= 0 && hitTarget.slow > 0 && this.delayedBlasts.length < 48) {
          this.delayedBlasts.push({ delay: 0.02, x: hitTarget.x, y: hitTarget.y, radius: 74, dmg: dmg * 0.85, rgb: [0.38, 0.85, 1.0], exclude: hitTarget });
        }

        this.audio.hit(critLv, isMeatshot ? 'meatshot' : match.tag);

        // Material-aware hit sparks: gold metallic ricochet vs armor, emerald-cyan vs shields, bright shatter on crit
        if (match.tag === 'armor_res') {
          this.spawnSpark(b.x, b.y, 22, [1.0, 0.92, 0.62], 1.35);
        } else if (match.tag === 'shield_melt') {
          this.spawnSpark(b.x, b.y, 22, [0.35, 1.0, 0.82], 1.2);
        } else {
          this.spawnSpark(b.x, b.y, 18, critLv > 0 ? [1.0, 0.92, 0.45] : b.rgb, critLv > 0 ? 1.25 : 0.9);
        }

        if (b.cryo) hitTarget.slow = 1.4;
        // Shotgun close-range flak staggers & interrupts Cyber-Brute charges!
        if (isMeatshot && hitTarget.kind === 'brute' && (hitTarget.chargeTimer > 0 || hitTarget.chargeTelegraph > 0)) {
          hitTarget.chargeTimer = 0;
          hitTarget.chargeTelegraph = 0;
          this.addFloatText(hitTarget.x, hitTarget.y, 58, 'STAGGERED!', '#ff9d2e', 15);
        }
        if (b.kb > 0 && !(hitTarget.def.kbResist > 0.7)) {
          const spd = Math.hypot(b.vx, b.vy) || 1;
          hitTarget.x += (b.vx / spd) * 8 * b.kb;
          hitTarget.y += (b.vy / spd) * 8 * b.kb;
          const kbMaxX = hitTarget.y <= DIVIDER_Y_MAX ? DIVIDER_X - DIVIDER_HALF_W - hitTarget.radius : W - 22;
          hitTarget.x = clamp(hitTarget.x, 22, kbMaxX);
        }
        if (b.blast > 0) this._bulletBlast(b, dmg, hitTarget);

        if (b.pierce > 0) {
          b.pierce--;
          if (!b.rail) b.dmg *= 0.85;
        } else if (b.ricochet > 0) {
          b.ricochet--;
          let next = null, bestD2 = 220 * 220;
          this._queryGridRadius(b.x, b.y, 220, (oe) => {
            if (oe.hp <= 0) return;
            if (b.hitIds && b.hitIds.has(oe)) return;
            if (b.lane === 'right' && oe.y <= DIVIDER_Y_MAX) return;
            const d2 = dist2(b.x, b.y, oe.x, oe.y);
            if (d2 < bestD2) { bestD2 = d2; next = oe; }
          });
          if (next) {
            const spd = Math.hypot(b.vx, b.vy) || 800;
            const dx = next.x - b.x, dy = next.y - b.y;
            const d = Math.hypot(dx, dy) || 1;
            b.vx = (dx / d) * spd;
            b.vy = (dy / d) * spd;
            b.dmg *= 0.82;
            // Arc Conduit: multi-pellet Scatter Cannon only arcs on ~1 in 3 bounces (perf + balance)
            if (this.duos.has('arc_conduit') && (b.weaponId !== 'shotgun' || Math.random() < 0.34)) {
              this._chainLightning(hitTarget, dmg * 0.45, 2);
            }
            if (this.audio.ricochet) this.audio.ricochet();
          } else {
            this.bullets.splice(i, 1);
          }
        } else {
          this.bullets.splice(i, 1);
        }
      }
    }
  }

  _bulletBlast(b, dmg, exclude = null) {
    this.explode(b.x, b.y, b.blast, dmg * 0.65, b.rgb, false, exclude);
    if (b.cluster) {
      const subCount = b.thermo ? 6 : 4;
      for (let c = 0; c < subCount; c++) {
        const a = (c / subCount) * Math.PI * 2 + rand(-0.3, 0.3);
        const dist = b.blast * 0.58;
        this.delayedBlasts.push({
          delay: 0.06 + c * 0.04,
          x: b.x + Math.cos(a) * dist,
          y: b.y + Math.sin(a) * dist,
          radius: b.blast * (b.thermo ? 0.65 : 0.55),
          dmg: dmg * (b.thermo ? 0.46 : 0.38),
          rgb: b.rgb,
          exclude,
        });
      }
    }
  }

  _rollCrit(base) {
    const prof = computeWeaponProfile(WEAPON_MAP[this.weaponId], this.stats);
    const c = prof.effCrit;
    const cm = prof.effCritMult;
    if (c >= 2.0) {
      if (Math.random() < c - 2.0) return { dmg: base * cm * 3.5, critLv: 2 };
      return { dmg: base * cm * 2.0, critLv: 2 };
    }
    if (c >= 1.0) {
      if (Math.random() < c - 1.0) return { dmg: base * cm * 2.0, critLv: 2 };
      return { dmg: base * cm, critLv: 1 };
    }
    if (Math.random() < c) return { dmg: base * cm, critLv: 1 };
    return { dmg: base, critLv: 0 };
  }

  _updateEnemyBullets(dt) {
    const freeze = this.powers.freeze > 0 ? 0.45 : 1.0;
    const sq = this.squad;
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const eb = this.enemyBullets[i];
      eb.life -= dt;
      eb.x += eb.vx * freeze * dt;
      eb.y += eb.vy * freeze * dt;
      if (eb.life <= 0 || eb.x < -40 || eb.x > W + 40 || eb.y < -300 || eb.y > VIEW_H + 50) {
        this.enemyBullets.splice(i, 1);
        continue;
      }
      if (dist2(eb.x, eb.y, sq.x, sq.y) < (eb.size + 20) ** 2) {
        sq.takeDamage(eb.dmg, false, this, eb.pct || 0, eb.src);
        this.audio.hurt();
        this.enemyBullets.splice(i, 1);
      }
    }
  }

  _updateHazards(dt) {
    const sq = this.squad;
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const hz = this.hazards[i];
      hz.t -= dt;
      if (hz.t <= 0) {
        if (hz.kind === 'beam') {
          const ux = hz.x2 - hz.x1, uy = hz.y2 - hz.y1;
          const t = clamp(((sq.x - hz.x1) * ux + (sq.y - hz.y1) * uy) / (ux * ux + uy * uy || 1), 0, 1);
          const px = hz.x1 + ux * t, py = hz.y1 + uy * t;
          if (Math.hypot(sq.x - px, sq.y - py) < 26) {
            sq.takeDamage(hz.dmg, true, this, hz.pct || 0, hz.src);
            this.audio.hurt();
          }
        } else {
          this.spawnRing(hz.x, hz.y, hz.r, hz.acid ? [0.85, 0.3, 1.0] : [1.0, 0.25, 0.35], 0.45);
          if (dist2(sq.x, sq.y, hz.x, hz.y) <= (hz.r + 18) ** 2) {
            sq.takeDamage(hz.dmg, true, this, hz.pct || 0, hz.src);
            this.audio.hurt();
          }
        }
        this.hazards.splice(i, 1);
      }
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(0, p.z + p.vz * dt);
      p.vz -= 420 * dt;
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) { this.debris.splice(i, 1); continue; }
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.vz -= 640 * dt;
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;
      if (d.z < d.sy * 0.5) {
        d.z = d.sy * 0.5;
        d.vz = Math.abs(d.vz) * 0.38;
        d.vx *= 0.65;
        d.vy *= 0.65;
        d.vrx *= 0.6; d.vry *= 0.6; d.vrz *= 0.6;
      }
    }
    for (let i = this.deathPops.length - 1; i >= 0; i--) {
      this.deathPops[i].life -= dt;
      if (this.deathPops[i].life <= 0) this.deathPops.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) { this.rings.splice(i, 1); continue; }
      r.r = lerp(8, r.maxR, 1 - r.life / r.maxLife);
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const bm = this.beams[i];
      bm.life -= dt;
      if (bm.life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.floatTexts.length - 1; i >= 0; i--) {
      const ft = this.floatTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) { this.floatTexts.splice(i, 1); continue; }
      ft.z += ft.vz * dt;
    }
  }

  _updateCamera() {
    const sx = this.shake > 0 ? rand(-this.shake, this.shake) : 0;
    const sy = this.shake > 0 ? rand(-this.shake, this.shake) : 0;
    this.renderer.updateCamera(this.squad.x, sx, sy);
  }

  _checkAchievements() {
    for (const a of ACHIEVEMENTS) {
      if (this.save.ach[a.id]) continue;
      if (a.check(this)) {
        this.save.ach[a.id] = true;
        this.save.medals += a.reward;
        this.writeSave();
        this.audio.achievement();
        this.ui.toast('ACHIEVEMENT UNLOCKED', a.name, `+${a.reward} 🎖 Medals`);
      }
    }
  }

  medalsEarned() {
    const bounty = 1 + (this.save.up.bounty || 0) * 0.15;
    const ascMult = Math.pow(1.5, this.save.asc.asc_medals || 0);
    // Wave & boss milestone-driven payout (logarithmic coin bonus so 1,800-enemy waves don't flood medals)
    const coinBonus = Math.floor(Math.log2(1 + this.totalCoins / 500) * 4);
    const base = coinBonus + this.wave * 4 + this.bossKills * 10;
    return Math.max(3, Math.round(base * bounty * ascMult));
  }

  // Ascension needs Level 50 reached again since the last Ascension, so it can't be repeated for free Cores
  canAscend() {
    return (this.save.ascWave || 0) >= 50;
  }

  ascensionCoresGain() {
    if (!this.canAscend()) return 0;
    return this.ascensionCoresAt(this.save.ascWave);
  }

  // Cores an Ascension would grant after reaching `wave` (used for the Armory preview table)
  ascensionCoresAt(wave) {
    const mult = 1 + (this.save.asc.asc_cores || 0) * 0.25;
    return Math.max(1, Math.round(Math.pow(wave / 35, 1.35) * mult));
  }

  ascendNow() {
    const gain = this.ascensionCoresGain();
    if (gain <= 0) return 0;
    this.save.cores += gain;
    this.save.ascensions++;
    this.save.medals = 0;
    this.save.up = {};
    this.save.ascWave = 1;
    this.writeSave();
    this._checkAchievements();
    return gain;
  }

  gameOver() {
    this.state = 'over';
    const earned = this.medalsEarned();
    this.save.medals += earned;
    this.save.kills += this.kills;
    if (this.score > this.save.bestScore) this.save.bestScore = this.score;
    this.writeSave();
    this.audio.gameOver();
    this.ui.showGameOver(earned);
  }

  render(input) {
    const r = this.renderer;
    r.beginFrame();

    if (this.state !== 'menu') {
      // Entities
      this.squad.draw(r, this);
      for (const d of this.drones) {
        const dx = this.squad.x + Math.cos(d.ang) * 56;
        const dy = this.squad.y + Math.sin(d.ang) * 34;
        r.pushMesh('diamond', dx, dy, 40 + Math.sin(this.time * 5) * 4, 10, 12, 10, this.time * 4, 0.24, 1.0, 0.6, 1.0, 1.6);
      }
      for (const e of this.enemies) e.draw(r, this);
      for (const dp of this.deathPops) {
        const p = 1 - clamp(dp.life / dp.maxLife, 0, 1);
        const wPop = 1 + p * 0.42;
        const hPop = Math.max(0.15, 1 - p * 0.82);
        r.pushMesh(dp.mesh, dp.x, dp.y, 0, dp.sx * wPop, dp.sy * hPop, dp.sz * wPop, dp.rotY, 1.0, 0.96, 0.92, 1.0, 2.8);
      }
      if (this.boss) this.boss.draw(r, this);
      for (const gp of this.gates) gp.draw(r, this);
      for (const pk of this.pickups) pk.draw(r, this);

      // Transient weapon beams & muzzle cones (Railgun, Shotgun blast, Laser flash)
      for (const bm of this.beams) {
        const a = clamp(bm.life / bm.maxLife, 0, 1);
        const cx = bm.x + bm.dx * (bm.len * 0.5);
        const cy = bm.y + bm.dy * (bm.len * 0.5);
        r.pushStreak(cx, cy, 20, bm.dx, bm.dy, 0, bm.width * (0.6 + 0.4 * a), bm.len * 0.5, bm.rgb[0], bm.rgb[1], bm.rgb[2], a * 0.85);
        if (bm.coreRgb) {
          r.pushStreak(cx, cy, 21, bm.dx, bm.dy, 0, bm.width * 0.32 * a, bm.len * 0.5, bm.coreRgb[0], bm.coreRgb[1], bm.coreRgb[2], a);
        }
        if (bm.rings > 0) {
          for (let k = 1; k <= bm.rings; k++) {
            const frac = k / (bm.rings + 1);
            r.pushGlow(bm.x + bm.dx * bm.len * frac, bm.y + bm.dy * bm.len * frac, 21, 18 * a, bm.rgb[0], bm.rgb[1], bm.rgb[2], a * 0.9);
          }
        }
      }

      // Distinct per-weapon 3D projectile visuals
      for (const b of this.bullets) {
        const spd = Math.hypot(b.vx, b.vy) || 1;
        const dx = b.vx / spd, dy = b.vy / spd;
        const wId = b.weaponId || 'rifle';

        if (wId === 'rocket' || b.homing) {
          const s = b.homing ? 11 : clamp(15 * b.width * 0.78, 13, 24);
          r.pushMesh('proj_rocket', b.x, b.y, 20, s, s, s, Math.atan2(b.vx, b.vy), 1, 1, 1, 1, 0.65);
          r.pushStreak(b.x - dx * 12, b.y - dy * 12, 20, dx, dy, 0, 6, 15, 1.0, 0.65, 0.18, 0.95);
        } else if (wId === 'laser') {
          const hl = Math.min(72, 48 * b.len);
          r.pushStreak(b.x, b.y, 19, dx, dy, 0, Math.min(14, 5.5 * b.width), hl, b.rgb[0], b.rgb[1], b.rgb[2], 0.9);
          r.pushStreak(b.x, b.y, 20, dx, dy, 0, Math.min(5, 2.0 * b.width), hl, 0.95, 1.0, 0.98, 1.0);
        } else if (wId === 'sniper') {
          const hl = Math.min(68, 46 * b.len);
          r.pushStreak(b.x, b.y, 19, dx, dy, 0, Math.min(12, 4.6 * b.width), hl, b.rgb[0], b.rgb[1], b.rgb[2], 0.95);
          r.pushGlow(b.x + dx * 10, b.y + dy * 10, 20, 12, 1.0, 0.94, 1.0, 0.95);
        } else if (wId === 'machinegun') {
          r.pushStreak(b.x, b.y, 18, dx, dy, 0, Math.min(6, 2.3 * b.width), Math.min(44, 30 * b.len), b.rgb[0], b.rgb[1], b.rgb[2], 0.95);
          r.pushGlow(b.x + dx * 8, b.y + dy * 8, 19, 5, 1.0, 0.98, 0.86, 0.9);
        } else if (wId === 'shotgun') {
          r.pushStreak(b.x, b.y, 18, dx, dy, 0, Math.min(10, 4.2 * b.width), Math.min(16, 9 * b.len), b.rgb[0], b.rgb[1], b.rgb[2], 0.95);
          r.pushGlow(b.x, b.y, 19, Math.min(14, 7.5 * b.width), 1.0, 0.88, 0.45, 0.95);
        } else {
          // Pulse Rifle: crisp dual-layer cyan plasma bolt
          const hl = Math.min(34, 20 * b.len);
          r.pushStreak(b.x, b.y, 18, dx, dy, 0, Math.min(12, 4.8 * b.width), hl, b.rgb[0], b.rgb[1], b.rgb[2], 0.92);
          r.pushStreak(b.x, b.y, 19, dx, dy, 0, Math.min(5, 2.0 * b.width), hl * 0.7, 0.92, 1.0, 1.0, 1.0);
        }
      }

      // Enemy bullets: distinct 2-layer silhouette (dark spinning diamond core + bright crimson/magenta halo)
      for (const eb of this.enemyBullets) {
        r.pushMesh('diamond', eb.x, eb.y, 18, eb.size * 1.15, eb.size * 1.15, eb.size * 1.15, this.time * 8, 0.14, 0.04, 0.10, 1.0, 0.4);
        r.pushGlow(eb.x, eb.y, 18, eb.size * 2.1, eb.rgb[0], eb.rgb[1], eb.rgb[2], 1.0);
      }

      // Vortexes & Rings
      for (const v of this.vortexes) {
        r.pushRing(v.x, v.y, v.r * (0.4 + 0.6 * Math.sin(this.time * 12) ** 2), 0.72, 0.3, 1.0, 0.8);
      }
      for (const ring of this.rings) {
        r.pushRing(ring.x, ring.y, ring.r, ring.rgb[0], ring.rgb[1], ring.rgb[2], clamp(ring.life / ring.maxLife, 0, 1));
      }

      // Sparks & Tumbling 3D Breakaway Armor Debris
      for (const d of this.debris) {
        const s = Math.min(1, d.life * 2.5);
        r.pushMesh(d.kind, d.x, d.y, d.z, d.sx * s, d.sy * s, d.sz * s, d.ry, d.r, d.g, d.b, 1, 0.5, d.rx, d.rz);
      }
      for (const p of this.particles) {
        r.pushGlow(p.x, p.y, p.z, p.size, p.r, p.g, p.b, clamp(p.life / p.maxLife, 0, 1));
      }
    }

    r.render();
    this.overlay.draw(this, input);
    this.ui.updateHud(this);
  }
}
