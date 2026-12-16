import { threatLabel, adaptHorde, siegeHit, supplyChance, warpScale } from './pressure.js';
import { planSortie, tickSortie, sortieWindow } from './specialists.js';
import { BELT_SPEED, beltStep, frontAxis, configureLanes, focusBank, previewDeck, startCrossing, moveDeck, INTERMISSION_SECONDS, CROSSING_SECONDS, laneAt, laneBounds, gateLane, canHit, clampEnemyX, bankFronts } from './lanes.js';
import { planFlank, tickFlank, drawFlank } from './flanks.js';
import { courses, settleRoute, pullWell, drawSectorStrike } from './routes.js';
import { pelletCount } from './mods.js';
import { readCareer, MULT_STATS, WARP_SNAP_VERSION, MAX_DRONE_POWER } from './save.js';
import { RangeSession } from './range.js';
import { cadence, tickWeapon, resetWeapon, recoil, recoilOffset, emitter, rayContacts, panAt, depthAt, drawRound, drawRay, drawCharge } from './arsenal.js';
import { bankKills, cleanPlan, createRun, heatBonus, draftPool, autoPick, clearWave } from './operations.js';
import { planWave, spawnRow, tickField } from './director.js';
import { BIOMES, W, VIEW_H, SPAWN_FAR, SPAWN_NEAR, DIVIDER_X, DIVIDER_HALF_W, DIVIDER_Y_MAX, rand, clamp, lerp, dist2, pick, weightedPick, fmtNum, toRoman, waveScale, mkScale, getBiome } from './utils.js';
import { PRISM_GATE_MULT, WEAPONS, WEAPON_MAP, RARITIES, ENEMY_TYPES, POWERUPS, LEVEL_PERKS, DUO_SYNERGIES, UPGRADES, ASCENSION_NODES, ACHIEVEMENTS, rollRarity, computeWeaponProfile, getWeaponMatchup, WAVE_ARCHETYPES, multiShotStreams, MAX_MULTI } from './data.js';
import { Squad, Enemy, Boss, GatePair, Barrel, Pickup, MAX_GUNS } from './entities.js';

const SAVE_KEY = 'squadSurgeV2';
const CELL = 64;
// Fine grid for crowd separation. Two enemies push apart within (r1 + r2) * 0.75, which is at most
// SEP_CELL for any pair of enemies up to SEP_SMALL_R, so a 3x3 scan of SEP_CELL cells finds every
// such neighbour while covering far less area than the 64px collision grid. Bigger enemies
// (Siege Colossus) are kept out of it and checked separately.
const SEP_SMALL_R = 26;
const SEP_CELL = 40;
const MAX_BULLETS = 820;
const MAX_DRONES = 18;
const DRONE_PROFILE = { effCrit:0, effCritMult:1 };
const MAX_ENEMY_BULLETS = 450;
const PARTICLE_LIMITS = [240,540,1050];
const MAX_RINGS = 80;
const MAX_LIVE_ENEMIES = 1800;

// Sector Warp build snapshots (save.warpSnaps[level])
// Kept as base + in-run parts so weapon anti-synergies (which only punish in-run excess) survive a restore
const BASE_SPLIT_STATS = ['damage', 'fireRate', 'crit', 'critMult'];
// Crowd-clear perks every warped run is guaranteed, raised to a wave-scaled minimum level
const WARP_CLEAR_KIT = ['chain', 'execute', 'pierce_all'];
// Seconds after warping in over which the spawn rate ramps up to full
const WARP_RAMP_TIME = 10;

// Closest point on a projectile path. Looking only at the end of the frame
// lets fast rounds jump right through gates and thin ranks on a phone.
function segmentDistance2(x,y,ax,ay,bx,by) {
  const dx=bx-ax, dy=by-ay;
  const t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1),0,1);
  return dist2(x,y,ax+t*dx,ay+t*dy);
}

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
    this.manualStick=false;
    this.autoAim = true;
    this.autoDraft = false;
    this.autoRecruit = false;

    this.save = this.loadSave();
    this.plan = cleanPlan(this.save, this.save.plan);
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
    this.sparkPool=[];
    this.arcId=0;
    this.gridStep=0;
    this.particleLimit=PARTICLE_LIMITS[renderer.qualityLevel??2];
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

  loadSave(supplied) {
    try {
      const parsed = supplied ?? JSON.parse(localStorage.getItem(SAVE_KEY));
      const save = readCareer(parsed);
      Game.refundOverCap(save);
      return save;
    } catch {
      return readCareer();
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
    if (this.range) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch {
      // Ignore storage quota errors
    }
  }

  _resetRuntime(range = null) {
    this.renderer.setSplit?.(false);
    this.range = range;
    this.hitstop = 0;
    this.shake = 0;
    this.manualStick=false;
    this.time = 0;
    this.run = createRun(this.save, range ? { mode: 'range', kit: range.id, heat: [] } : this.plan);
    this.fx=this.run.fx;
    this.roll=this.run.random;
    this.wave = range || this.run.mission ? 1 : this.selectedSector || 1;
    this.phase = 'intermission';
    this.phaseTimer = 0.8;
    this.routeOptions=null;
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
    this.odCharge = this.odPending = 0;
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

    this.trigger = null;
    this.weaponId = this.run.kit;
    this.reserveId = this.run.reserve;
    this.swapCd = this.drawTime = this.drawWindow = this.quickdraw = 0;
    this.swapDelay = 2.4 - this.run.rank*.2;
    this.drawDuration = 2.25 + this.run.rank*.25;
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
    this.dronePower=0;
    this.vortexes.length = 0;
    this.delayedBlasts.length = 0;
    this.freshArsenal = 0;
    this.waveArchetype = null;
    this.draftChoices = [];
    this.boss = null;
    this.pendingDrafts = 0;

    this.squad = new Squad();
    this.squad._onMerge = (tier) => {
      this.audio.merge();
      this.addFloatText(this.squad.x, this.squad.y, 70, `MERGE: ${tier.name.toUpperCase()}!`, '#ffd23f', 22);
      this.spawnRing(this.squad.x, this.squad.y, 90, tier.color, 0.85);
    };

    // Operations have their own standard-issue gear. They never inherit the
    // player's account advantages or horde checkpoint.
    if (this.run.mission) {
      const m = this.run.mission;
      this.squad.add(17 + Math.min(28, m.waves * 2));
      this.weaponRar = 2;
      this.weaponMk = 3 + Math.floor(m.waves / 2);
      this.stats.armor = 4;
      this.stats.damage = 1.25;
      this.stats.gateCharge = 1.35;
      this.stats.xpMult = 1.4;
      this.odCharge = 100;
    }
    if (this.run.kit==='machinegun') this.perks.pierce++;
    for (const u of range || this.run.mission ? [] : UPGRADES) {
      const lvl = this.save.up[u.id] || 0;
      if (lvl > 0) u.apply(this, lvl);
    }

    // Apply Ascension Nodes
    for (const n of range || this.run.mission ? [] : ASCENSION_NODES) {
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

    if (this.run.rules.has('draft')) this.draftRerolls = 0;
    this.diff = waveScale(this.wave);
    this.biome = BIOMES[this.run.mission?.world] || getBiome(this.wave);
    this.renderer.setBiome(this.biome);
  }

  startRange(id = this.plan.kit, returnPage = '', variant=0, twin=false) {
    if (this.state !== 'menu' || !this.renderer.supported) return;
    const range=new RangeSession(id,returnPage,twin);
    range.variant=[1,2].includes(variant)?variant:0;
    range.setup(this);
  }

  leaveRange() {
    if (!this.range) return;
    this.audio.setSolo?.(false);
    this.audio.stopWeapon?.();
    if (this.run.split) this.renderer.setSplit?.(false);
    this.range = null;
    this.state = 'menu';
    this.ui.syncOverlays();
  }

  startRun(sector = 1) {
    if (this.range) return;
    if (this.state==='playing'||this.state==='paused'||this.state==='draft') bankKills(this);
    this.plan = cleanPlan(this.save,this.plan);
    this.save.plan = this.plan;
    this.selectedSector = sector;
    this.save.runs++;
    this.writeSave();
    this._resetRuntime();
    this.state = 'playing';
    this.startWave(this.wave);
    this.ui.syncOverlays();
    if (!this.boss) {
      const sub = this.warpSource === 'snapshot' ? 'SAVED BUILD RESTORED' : this.biome.name;
      this.showBanner(this.run.mission?.name || `WAVE ${this.wave}`, sub, this.biome.accent);
    }
    this._updateCamera();
    // Restored or granted level-ups are drafted straight away
    if (this.pendingDrafts > 0) this.openDraft();
  }

  // ---- Sector Warp snapshots ----

  // Damage estimate with transient buffs (Overdrive, Rapid Fire) ignored, for comparing builds
  _buildDps() {
    return this.estimateDps(true);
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
      drones: this.dronePower,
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
      reserveId: this.reserveId,
      rar: this.weaponRar,
      mk: this.weaponMk - base.mk,
      count: Math.max(0, this.squad.count - base.count),
      drones: Math.max(0, this.dronePower - base.drones),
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
    if (Object.hasOwn(WEAPON_MAP,snap.weaponId)) this.weaponId = snap.weaponId;
    if (Object.hasOwn(WEAPON_MAP,snap.reserveId)) this.reserveId=snap.reserveId;
    if (this.weaponId===this.reserveId) this.reserveId=this.weaponId==='rifle'?'shotgun':'rifle';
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
    // Plating stacks above the gate limit. Preserve it on a warp as well.
    s.armor = clamp(s.armor, 0, 54);
    s.multi = Math.min(MAX_MULTI, s.multi);
    for (const [k, v] of Object.entries(snap.perks || {})) {
      if (typeof this.perks[k] === 'number' && Number.isFinite(v)) this.perks[k] += v;
    }
    this.perkLevels = { ...(snap.perkLevels || {}) };
    this.duos = new Set(Array.isArray(snap.duos)?snap.duos:[]);
    this.run.duos=this.duos.size;
    this.level = Math.max(1, snap.level | 0);
    this.xpNext = this.level > 1 ? Math.floor(55 * Math.pow(this.level, 1.55)) : 55;
    this.pendingDrafts = clamp(snap.pendingDrafts | 0,0,40);

    const sp = snap.split || {};
    s.damage *= sp.damageBase || 1;
    s.fireRate *= sp.fireRateBase || 1;
    s.crit += sp.critBase || 0;
    s.critMult += sp.critMultBase || 0;
    return { damage: sp.damage || 0, fireRate: sp.fireRate || 0, crit: sp.crit || 0, critMult: sp.critMult || 0 };
  }

  // For old saves without a snapshot, calibrate an unupgraded formation to the new wave curve.
  _applyWarpFallback() {
    const w = this.wave;
    const warpLvl = this.save.asc.asc_warp || 0;
    const warpMult = 1 + warpLvl * 0.35;
    const extraMk = Math.floor((w - 1) * 0.48 * warpMult);
    const extraSoldiers = Math.round((w * 1.6 + Math.pow(w, 0.85) * 2.5) * warpMult);
    this.weaponMk += extraMk;
    this.squad.add(extraSoldiers);
    this.weaponRar = Math.max(this.weaponRar, Math.min(RARITIES.length - 1, Math.floor(w / 25)));
    this.stats.damage = Math.min(1e120, this.stats.damage * warpMult * warpScale(w));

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
    this.run.duos=this.duos.size;
  }

  addDrones(n) {
    this.dronePower=Math.min(MAX_DRONE_POWER,this.dronePower+Math.max(0,n|0));
    while(this.drones.length<Math.min(MAX_DRONES,this.dronePower)){
      this.drones.push({
        ang: (this.drones.length * 2.1) % (Math.PI * 2),
        cd: this.roll(0.1, 0.5),
      });
    }
  }

  estimateDps(sustained=false) {
    const w = WEAPON_MAP[this.weaponId];
    const rar = RARITIES[this.weaponRar];
    const prof = computeWeaponProfile(w, this.stats);
    const mkMult = mkScale(this.weaponMk);
    const timing = cadence(this, w, prof, sustained);
    const effRate = timing.frequency;
    const rateOver = timing.damageScale;
    const pellets = pelletCount(this,w,timing.mod);
    const streams = Math.min(MAX_GUNS, this.squad.figures.length) * multiShotStreams(this.stats.multi);
    const cm=prof.effCritMult;
    const expected=c=>c<1 ? 1+c*(cm-1) : c<2 ? c*cm : cm*(2+1.5*Math.min(1,c-2));
    const finishShare=timing.mod?.id==='echo'?.6:timing.mod?.id==='double'?.56:.48;
    const avgCrit=w.id==='rifle' ? (1-finishShare)*expected(prof.effCrit)+finishShare*expected(prof.effCrit+.25) : expected(prof.effCrit);
    const temporary=sustained ? 1 : this.fireBonus();
    return w.dmg * rar.mult * mkMult * prof.effDmg * rateOver * this.squad.gunMult * pellets * effRate * streams * avgCrit * temporary * .25;
  }

  startWave(n) {
    this.wave = n;
    this.phase = 'wave';
    configureLanes(this,n);
    const losses = this.run.lossesThisWave;
    const isBoss = planWave(this, n);
    adaptHorde(this, losses);
    const p=this.run.pressure;
    if(!this.run.arrived && (p?.changed || p?.extraChange)) {
      const rises=(p.changed||p.extraChange)>0;
      this.ui.toast('HORDE ADAPTATION',(rises?'Threat rises to ':'Threat falls to ')+threatLabel(p),
        p.changed ? rises?'Faster, tougher enemies':'Reinforcements slow down' :
          rises?'Extra armour after a clean streak':'Extra armour reduced');
    }
    this.run.flank=planFlank(this.run,n);
    this.run.sortie=planSortie(this.run,n);
    const biome = this.biome;
    const arch = this.waveArchetype;
    this.gates.length = 0;
    this.hazards.length = 0;
    this.enemyBullets.length = 0;
    if (!this.run.mission && n>this.runStartWave && (n > this.save.bestWave || n > (this.save.ascWave || 0))) {
      this.save.bestWave = Math.max(this.save.bestWave, n);
      this.save.ascWave = Math.max(this.save.ascWave || 0, n);
      this.writeSave();
    }
    // Unlock Sector Warp every 10 levels
    if (!this.run.mission && n % 10 === 1 && !this.save.unlockedSectors.includes(n)) {
      this.save.unlockedSectors.push(n);
      this.save.unlockedSectors.sort((a, b) => a - b);
      this.writeSave();
      this.audio.achievement();
      this.ui.toast('SECTOR UNLOCKED', `Warp Point: Level ${n}`, 'Select from Main Menu');
    }
    // Save this run's build at every warp point it reaches (not the one it warped into)
    if (!this.run.mission && n % 10 === 1 && n > 1 && n !== this.runStartWave) this._recordWarpSnap(n);

    // Gate position and type are drawn independently of combat random numbers.
    // One counter-pick weapon on the belt. Boss waves add a fourth gate.
    const minRar = this.pendingBossReward ? Math.min(4, 2 + Math.floor(n / 25)) : 0;
    this.pendingBossReward = false;
    const usedIds = [];
    const gateStarts = isBoss ? [-100, -480, -860, -1240] : [-40, -420, -800];
    const weaponIdx = (n - 1) % gateStarts.length;
    const counterWeapon = arch ? arch.counters[Math.floor(this.run.gateRng()*arch.counters.length)] : null;
    for (let gi = 0; gi < gateStarts.length; gi++) {
      const gp = new GatePair(n, this, minRar, gateStarts[gi], usedIds, gi === weaponIdx, gi === weaponIdx ? counterWeapon : null);
      usedIds.push(gp.slot.def.id);
      this.gates.push(gp);
    }

    if (isBoss) {
      const bossNum = Math.ceil(n / 5);
      this.boss = new Boss(n, bossNum, this);
      this.audio.bossWarn();
      this.renderer.bossDanger = 1.0;
      this.renderer.triggerPortalSurge?.(this.run.arrived ? .52 : 1.4);
      if (!this.run.arrived) this.showBanner(
        this.boss.finale ? 'CORE BREACH' : this.boss.mega ? 'MEGA-BOSS' : 'BOSS APPROACHING',
        this.boss.getName(),
        '#ff3868'
      );
    } else if (this.run.arrived || this.run.split) {
      // The conveyor and the lane controls already signal the change.
      // Leave the sightline to the portals clear when the horde appears.
      this.renderer.triggerPortalSurge?.(.26);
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
    if(this.reducedMotion)return;
    this.shake = Math.min(26, Math.max(this.shake, amt));
    this.renderer.chromatic = Math.min(0.012, 0.0012 + amt * 0.00045);
  }

  addFloatText(x, y, z, text, color = '#fff', size = 14) {
    if (this.floatTexts.length > 40) this.floatTexts.shift();
    this.floatTexts.push({ x, y, z, text, color, size, life: 0.72, maxLife: 0.72, vz: 44 });
  }

  spawnSpark(x, y, z, rgb, speedMult = 1) {
    if (this.particles.length >= this.particleLimit) return;
    const ang = this.fx(0,Math.PI*2), speed=this.fx(70,220)*speedMult;
    const p=this.sparkPool.pop()||{};
    p.x=x;p.y=y;p.z=z;
    p.vx=Math.cos(ang)*speed;p.vy=Math.sin(ang)*speed;p.vz=this.fx(60,220)*speedMult;
    p.size=this.fx(3.5,8.5);
    p.r=rgb[0];p.g=rgb[1];p.b=rgb[2];
    p.life=this.fx(.18,.42);p.maxLife=.42;
    this.particles.push(p);
  }

  spawnGlowParticle(x, y, z, size, rgb, life = 0.25) {
    if (this.particles.length >= this.particleLimit) return;
    const p=this.sparkPool.pop()||{};
    p.x=x;p.y=y;p.z=z;
    p.vx=0;p.vy=0;p.vz=15;
    p.size=size;
    p.r=rgb[0];p.g=rgb[1];p.b=rgb[2];
    p.life=p.maxLife=life;
    this.particles.push(p);
  }

  spawnDebris(x, y, z, rgb, count = 6, sizeScale = 1.0) {
    for (let i = 0; i < count; i++) {
      if (this.debris.length >= 110) this.debris.shift();
      const ang = this.fx(0, Math.PI * 2);
      const spd = this.fx(65, 230) * sizeScale;
      const sx = this.fx(9, 20) * sizeScale;
      const sy = this.fx(6, 15) * sizeScale;
      const sz = this.fx(6, 14) * sizeScale;
      this.debris.push({
        kind: this.fx() < 0.28 ? 'diamond' : 'box',
        x: x + this.fx(-28, 28),
        y: y + this.fx(-22, 22),
        z: z + this.fx(-18, 28),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        vz: this.fx(140, 310),
        rx: this.fx(0, 6.28), ry: this.fx(0, 6.28), rz: this.fx(0, 6.28),
        vrx: this.fx(-9, 9), vry: this.fx(-9, 9), vrz: this.fx(-9, 9),
        sx, sy, sz,
        r: rgb[0], g: rgb[1], b: rgb[2],
        life: this.fx(1.1, 2.0),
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

  // Both slots share the mark and rarity of the run. Stat remapping and
  // the six-second arsenal bonus are granted by gates only, never by swapping.
  equipWeapon(id, gate=false) {
    if(!Object.hasOwn(WEAPON_MAP,id)||id===this.weaponId)return false;
    const prime=!gate && this.drawWindow>0;
    this.reserveId=this.weaponId;
    this.weaponId=id;
    this.quickdraw=prime?this.drawDuration:0;
    this.drawTime=prime?0:gate?.11:.146;
    this.swapCd=gate?.42:this.swapDelay;
    this.drawWindow=0;
    resetWeapon(this);
    // Give the new signature the stage while old projectiles finish their flight.
    for(let i=this.beams.length-1;i>=0;i--)if(this.beams[i].kind==='laser')this.beams.splice(i,1);
    const w=WEAPON_MAP[id], sq=this.squad;
    this.audio.equip?.(id,prime,panAt(sq.x));
    if(!gate){
      this.run.swaps++;
      this.addFloatText(sq.x,sq.y,75,prime?'QUICKDRAW  +50%':w.name.toUpperCase(),w.color,18);
      this.spawnRing(sq.x,sq.y,prime?145:72,w.rgb,.33);
      this.renderer.flash?.(sq.x,sq.y,w.rgb,prime?3.15:1.77);
      if(prime)this.run.quickdraws++;
    }
    return true;
  }

  swapWeapon() {
    if(this.range || this.state!=='playing'||this.swapCd>0)return false;
    return this.equipWeapon(this.reserveId);
  }

  // This same window lights the command, the squad and the actual counter.
  dashWindow() {
    const sq=this.squad;
    const nearShot=this.enemyBullets.some(b=>dist2(sq.x,sq.y,b.x,b.y)<74*74);
    const nearStrike=this.hazards.some(h=>{
      if (h.t>.42) return false;
      if (h.kind==='circle') return dist2(sq.x,sq.y,h.x,h.y)<(h.r+18)**2;
      const ux=h.x2-h.x1,uy=h.y2-h.y1;
      const t=clamp(((sq.x-h.x1)*ux+(sq.y-h.y1)*uy)/(ux*ux+uy*uy||1),0,1);
      return dist2(sq.x,sq.y,h.x1+t*ux,h.y1+t*uy)<35**2;
    });
    const b = this.boss;
    const dodgeCharge = b?.state === 'windup' && b.atkTimer < .39 &&
      dist2(sq.x,sq.y,b.chargeTargetX,b.chargeTargetY) < 95*95;
    const dodgeSweep = b?.sweepTimer > 0 && segmentDistance2(sq.x,sq.y,b.x,b.y,
      b.x + Math.cos(b.sweepAng)*900,b.y + Math.sin(b.sweepAng)*900) < 64*64;
    return nearShot||nearStrike||dodgeCharge||dodgeSweep||sortieWindow(this);
  }

  triggerDash(axis) {
    if (this.state !== 'playing' || this.squad.dashCd > 0) return;
    if (this.run.goTo) axis=frontAxis(this,axis);
    let dx = axis.x, dy = axis.y;
    if (Math.hypot(dx, dy) < 0.1) {
      // Dash toward aim direction if standing still
      const ax = this.aim.x - this.squad.x;
      const ay = this.aim.y - this.squad.y;
      const len = Math.hypot(ax, ay) || 1;
      dx = ax / len;
      dy = ay / len;
    }
    const sq=this.squad;
    const perfect=this.dashWindow();
    if(perfect){
      this.run.dodges++;
      this.swapCd=0;
      this.drawWindow=1.65;
      if(this.boss?.deflect(this)){
        this.hitstop=Math.max(this.hitstop,.044);
        this.addShake(4);
      }else this.audio.gateTick(2);
      this.odCharge=Math.min(100,this.odCharge+28);
      this.score+=500*this.wave;
      this.addFloatText(sq.x,sq.y,72,'PERFECT DASH','#69fff1',18);
      this.powers.shield=Math.max(this.powers.shield,.75);
    }
    if(this.run.kit==='rifle') {
      for(let i=this.enemyBullets.length-1;i>=0;i--){
        const b=this.enemyBullets[i];
        if(dist2(sq.x,sq.y,b.x,b.y)<165*165)this.enemyBullets.splice(i,1);
      }
      for(const e of this.enemies)if(dist2(sq.x,sq.y,e.x,e.y)<165*165)e.stunTimer=.84;
      this.spawnRing(sq.x,sq.y,165,[.18,.85,1],.37);
    }
    this.run.dashImpact=this.run.kit==='shotgun';
    this.renderer.flash?.(sq.x,sq.y,[.13,.9,1],2);
    this.squad.dashTimer = 0.22;
    this.squad.dashCd = this.stats.dashCd * (perfect ? .48 : 1);
    if (this.lastStand > 0) this._escapeLastStand();
    this.squad.dashVx = dx * 880;
    this.squad.dashVy = dy * 880;
    this.audio.dash(dx);
    this.spawnRing(this.squad.x, this.squad.y, 70, [0.25, 0.96, 1.0], 0.35);

    if (this.perks.dashNova > 0) {
      const novaDmg = this.estimateDps() * (0.8 + this.perks.dashNova * 0.5);
      this.explode(this.squad.x, this.squad.y, 140, novaDmg, [0.25, 0.96, 1.0], false);
    }
  }

  triggerOverdrive() {
    if (this.state !== 'playing' || this.odCharge < 100 || this.overdrive > 0) return;
    this.odCharge = this.odPending = 0;
    this.run.drives++;
    this.overdrive = 5.5;
    if (this.perkLevels.barrage) {
      for (let i=0;i<6;i++) this.delayedBlasts.push({
        delay: .1+i*.28, x: this.run.split ? 109+422*(i%2) : 142+92*(i%2), y: 498-i*198,
        radius: 188, dmg: this.estimateDps()*.84, rgb: [1,.46,.08],
      });
    }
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
    this.addFloatText(this.squad.x, this.squad.y, 85, 'OVERDRIVE', '#ffd23f', 26);
  }

  recruit() {
    if (this.run.rules.has('alone')) return;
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
    // Bound progression by kills in extreme sectors: a single huge coin
    // multiplier must not allocate millions of queued level-ups.
    const cap = this.run.pressure ? Math.min(5,1+Math.ceil((this.wave-1)/15)) : 5;
    if(this.run.levelsThisWave>=cap)return;
    this.xp += Math.min(this.xpNext*.12,rawAmount*this.stats.xpMult*(this.level===1?2.6:this.level<8?1.55:1));
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.run.levelsThisWave=(this.run.levelsThisWave||0)+1;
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
        const prior=this.powers[pw.id];
        this.powers[pw.id] = prior>0 ? Math.min(pw.dur,prior+pw.dur*.29) : pw.dur;
      }
    }
  }

  openDraft() {
    if (this.pendingDrafts <= 0) return;
    if (this.autoDraft) {
      while (this.pendingDrafts > 0) {
        this.pendingDrafts--;
        this._applyPerk(autoPick(this, draftPool(this)));
      }
      if (this.state==='draft') {
        this.state='playing';
        this.ui.hideDraft();
      }
      return;
    }
    this.draftChoices = draftPool(this);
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
        this.run.duos=this.duos.size;
        this.save.archive.duos[syn.id]=true;
        this.writeSave();
        this.audio.achievement();
        this.addFloatText(this.squad.x, this.squad.y, 115, `★ SYNERGY: ${syn.name.toUpperCase()}! ★`, '#ffe37a', 22);
        this.spawnRing(this.squad.x, this.squad.y, 150, [1.0, 0.85, 0.25], 0.55);
        this.ui.toast('DUO SYNERGY UNLOCKED', syn.name, syn.desc);
      }
    }
  }

  fireBonus() {
    return (this.overdrive>0 ? 1.6*this.perks.odMult : 1) *
      (this.freshArsenal>0 ? 1.3 : 1) * (this.quickdraw>0 ? 1.5 : 1);
  }

  fireVolley() {
    const w = WEAPON_MAP[this.weaponId];
    const t = this.trigger?.id === w.id ? this.trigger : resetWeapon(this);
    const prof = computeWeaponProfile(w, this.stats);
    const timing = cadence(this, w, prof);
    const { cycle, count, gap, frequency, effective } = timing;
    this.squad.fireCd = clamp(this.squad.fireCd, -.033, 0) + cycle;
    t.cycle = cycle;
    t.power = timing.power;
    t.gap = gap;
    t.pending.length = 0;
    const proc = t.proc >= 1;
    if (proc) {
      this.volleyCount++;
      t.proc -= 1;
    }
    // Frequent Prism damage ticks do not grant extra perk activations.
    t.proc += Math.min(1, effective / frequency);
    this.audio.shoot(w.id, { cycle, gap, mod:timing.mod, pan: panAt(this.squad.x), spin: t.spin, focus: t.focus, od: this.overdrive > 0 });
    const shot = { w, prof, timing, proc, serial: this.volleyCount };
    if (w.id === 'laser') {
      for (let i = this.beams.length-1; i>=0; i--) {
        if (this.beams[i].kind === 'laser') this.beams.splice(i, 1);
      }
    }
    this._emitVolley(shot, 0);
    for (let part = 1; part < count; part++) t.pending.push({ shot, part, due: gap });
  }

  _emitVolley({ w, prof, timing, proc, serial }, part) {
    const rar = RARITIES[this.weaponRar];
    const mkMult = mkScale(this.weaponMk);
    const t = this.trigger;
    t.part = part;
    t.pulse = Math.min(.155, timing.cycle * .8);
    const mod=timing.mod, tuning=mod?.id;
    const boosted = w.id === 'rifle' && part >= (tuning==='double'?1:2);
    const portion = w.id === 'rifle' ? mod?.parts?.[part]??(boosted ? .48 : .26) : 1 / timing.count;
    const effRate = timing.frequency * timing.count;
    const rateBonus = timing.damageScale;
    const odDmg = this.fireBonus();
    const primary = part === 0 && proc;
    const ray = w.id === 'sniper' || w.id === 'laser';
    // Each figure fires 1 + 2*multi bullets; split the flattened multi-shot damage across them
    const multiShare = multiShotStreams(this.stats.multi) / (1 + 2 * this.stats.multi);
    const dmgBase = w.dmg * rar.mult * mkMult * prof.effDmg * rateBonus * this.squad.gunMult * odDmg * multiShare;
    // Tightened spread caps so weapons NEVER fan outside the play corridor
    const maxSpreadByWep = { rifle: .051, machinegun: .122, shotgun: .195, sniper: .004, rocket: .048, laser: .004 };
    const spread = w.id === 'machinegun' ? .028 + .039 * t.spin : w.id === 'shotgun' ? .195 : boosted ? .007 : w.spread;
    const effSpread = tuning==='lance'?.014 : tuning==='quake'?.25 : tuning==='fork'?.165 :
      Math.min(maxSpreadByWep[this.weaponId], spread * prof.spreadMult)*(tuning==='double'?.48:1);
    const pellets = pelletCount(this,w,timing.mod);
    const pierce = w.pierce + this.perks.pierce + (this.weaponRar >= 1 ? (this.weaponId === 'sniper' || this.weaponId === 'laser' ? 2 : 1) : 0);
    const blast = w.blast > 0 ? (tuning==='nova'?102:w.blast) * (mod?.radius||1) * this.stats.blastRadius * (this.weaponRar >= 1 ? 1.25 : 1) * (1 + (this.squad.bulletWidth - 1) * 0.14) : 0;

    // Sample the full volley across the formation. Each tracer carries its
    // share of total damage. Merging ten figures no longer turns a full firing
    // line into a single projectile, and late builds can't saturate the pool.
    const figs=this.squad.figures;
    if(!figs.length)return;
    const extraAngles=this.stats.multi;
    const slots=pellets*(extraAngles*2+1);
    // A late-game salvo can otherwise create hundreds of nearly identical
    // lane-wide blasts. Keep the spread and carry all the streams' damage.
    const limit = w.id==='rocket' ? 9 : w.id==='shotgun' && this.weaponRar>=5 ? 32 : 68;
    const budget = tuning==='fork' ? 9 : ray ? 7 : Math.min(limit,Math.max(12,Math.floor(422/(effRate*w.life*1.45))));
    const origins = Math.min(tuning==='fork' ? 3 : ray ? 4 : w.id === 'rocket' ? 9 : 22, budget, Math.max(figs.length,Math.min(10,this.squad.count)));
    const perOrigin=tuning==='fork'?3:Math.min(slots,Math.floor(budget/origins));
    const weight=slots*Math.min(MAX_GUNS,figs.length)/(origins*perOrigin);
    const lane=laneAt(this,this.squad.x);
    const {muzzleMin:laneMinX, muzzleMax:laneMaxX}=laneBounds(this,lane);

    // Keep the weapon hue through Overdrive. Rarity and charge raise its
    // intensity without turning the entire squad's fire the same colour.
    const intensity = (this.overdrive > 0 ? 1.28 : 1) * (boosted ? 1.34 : 1);
    const bulletRgb = w.rgb.map((c, i) => (c * .9 + rar.rgb[i] * .1) * intensity);

    // Homing micro-missile perk
    if (primary && this.perks.homing > 0 && serial % Math.max(2, 6 - this.perks.homing) === 0) {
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

    recoil(this,timing,boosted,part);

    const ghost = this.run.kit==='sniper' && serial%4===0;
    const bRail = ghost || (this.weaponId === 'sniper' && this.weaponRar >= 3);
    if(primary && this.perkLevels.tempest && serial%5===0 && !gateLane(this,lane)){
      const x=this.squad.x;
      this.beams.push({x,y:this.squad.y,dx:0,dy:-1,len:1680,width:23,rgb:[.13,.68,1],coreRgb:[.85,1,1],life:.28,maxLife:.28,rings:7});
      const hit=this.estimateDps()*.42;
      for(let i=this.enemies.length-1;i>=0;i--){
        const e=this.enemies[i];
        if(e && e.y<this.squad.y && Math.abs(e.x-x)<35+e.radius)this._damageEnemy(e,hit,1,true);
      }
      if(this.boss && Math.abs(this.boss.x-x)<100)this.boss.takeDamage(hit*this.stats.bossDmg,this);
    }
    if (w.id !== 'laser' || primary) this.renderer.flash?.(this.squad.x,this.squad.y-40,bulletRgb,
      w.id === 'shotgun' || w.id === 'sniper' ? 2.4 : boosted ? 1.75 : .8);
    const bRicochet = this.perks.ricochet
      + (this.weaponId === 'shotgun' && tuning!=='lance' ? 1 : 0)
      + (this.weaponId === 'rifle' && this.weaponRar >= 3 ? (this.weaponRar >= 4 ? 2 : 1) : 0)
      + (this.weaponId === 'laser' && this.weaponRar >= 4 ? 1 : 0);
    const bCryo = this.weaponId === 'machinegun' && this.weaponRar >= 3;
    const bAbsZero = this.weaponId === 'machinegun' && this.weaponRar >= 5;
    const bShred = this.weaponId === 'machinegun' && this.weaponRar >= 4;
    const bCluster = this.weaponId === 'rocket' && this.weaponRar >= 3;
    const bThermo = this.weaponId === 'rocket' && this.weaponRar >= 5;
    const bChain = (this.weaponId === 'laser' && this.weaponRar >= 3 ? (this.weaponRar >= 5 ? 3 : 1) : 0)
      + (this.weaponId === 'rifle' && this.weaponRar >= 4 ? 1 : 0)
      + (this.weaponId === 'sniper' && this.weaponRar >= 4 ? 2 : 0);
    const bSingularity = this.weaponId === 'rifle' && this.weaponRar >= 5;
    const bBurn = (this.weaponId === 'shotgun' && this.weaponRar >= 4)
      || (this.weaponId === 'rocket' && this.weaponRar >= 4)
      || (this.weaponId === 'laser' && this.weaponRar >= 5);
    const bKb = this.weaponId === 'shotgun' ? (this.weaponRar >= 3 ? 3.5 : 2.2) : 1;
    const bonusPierce = tuning==='lance'?2:tuning==='snap'?-2:tuning==='furnace'&&t.spin>=.99?1:
      Number(boosted && tuning!=='double');
    const bPierce = bRail ? 999 : pierce + bonusPierce;
    const bBlast = (this.weaponId === 'shotgun' && this.weaponRar >= 5)
      ? 44 * this.stats.blastRadius
      : (this.weaponId === 'sniper' && this.weaponRar >= 5)
        ? blast * 1.5
        : (bThermo ? blast * 1.35 : blast);

    // Weapon-specific barrel kickback & tight parallel multi-barrel fan caps
    const recoilMap = { sniper: 1.0, shotgun: 0.9, rocket: 0.85, rifle: 0.35, machinegun: 0.25, laser: 0.12 };
    const kickAmt = boosted ? .545 : Math.min(1,recoilMap[this.weaponId]/(mod?.pitch||1));
    const maxFanMap = { sniper: 0.025, laser: 0.028, rifle: 0.055, rocket: 0.065, machinegun: 0.085, shotgun: 0.10 };
    const maxFan = maxFanMap[this.weaponId] || 0.06;
    const latStep = this.weaponId === 'sniper' || this.weaponId === 'rocket' ? 8 : 6;

    // Lane-clamped forward aim point so outer troopers fire cleanly down-corridor
    const aimX = this.aim.y <= DIVIDER_Y_MAX ? clamp(this.aim.x, laneMinX + 8, laneMaxX - 8) : this.aim.x;
    const aimY = this.aim.y;

    let vfxCount = 0;
    const maxVfx = 7;
    const moving = Math.hypot(this.squad.vx, this.squad.vy) > 15;
    for (let i = 0; i < origins; i++) {
      const fi = Math.floor(i * figs.length / origins);
      const f = figs[fi];
      const offset = figs.length < origins ? ((i + .5) / origins - .5) * 32 : 0;
      const pose = emitter(this, f, fi, moving);
      f.recoil = Math.min(1, Math.max(f.recoil || 0, kickAmt));
      const ox = clamp(pose.handX + offset, laneMinX, laneMaxX);
      const oy = pose.handY;
      const tipX = clamp(pose.tipX + offset, laneMinX, laneMaxX);
      const tipY = pose.tipY;
      const baseAng = Math.atan2(aimY - tipY, aimX - tipX);
      const fdx = Math.cos(baseAng), fdy = Math.sin(baseAng);
      const perpX = -fdy, perpY = fdx;

      // Emit matching per-weapon muzzle / beam VFX aligned to barrel tip
      if (vfxCount < maxVfx) {
        vfxCount++;
        if (this.weaponId === 'rifle') {
          this.spawnGlowParticle(tipX, tipY, pose.h, boosted ? 21 : 13, bulletRgb, .066);
        } else if (this.weaponId === 'machinegun') {
          const jit = ((this.volleyCount + i) & 1) ? 4 : -4;
          this.spawnGlowParticle(tipX + perpX * jit, tipY + perpY * jit, 20, 13, [1.0, 0.86, 0.28], 0.05);
          if (this.fx() < 0.25) this.spawnSpark(ox + perpX * 8, oy + perpY * 8, 18, [1.0, 0.85, 0.3], 0.55);
        } else if (this.weaponId === 'shotgun') {
          this.beams.push({ x: tipX, y: tipY, dx: fdx, dy: fdy, len: 48, width: 15, rgb: [1.0, 0.52, 0.14], coreRgb: [1.0, 0.92, 0.6], life: 0.08, maxLife: 0.08, rings: 0 });
        } else if (this.weaponId === 'sniper') {
          this.spawnGlowParticle(tipX, tipY, pose.h, 23, bulletRgb, .15);
        } else if (this.weaponId === 'rocket') {
          this.spawnGlowParticle(tipX, tipY, 22, 18, [1.0, 0.45, 0.18], 0.10);
          this.spawnSpark(ox - fdx * 10, oy - fdy * 10, 18, [1.0, 0.65, 0.22], 0.7);
        } else if (this.weaponId === 'laser') {
          this.spawnGlowParticle(tipX, tipY, pose.h, 12 + t.focus * 6, bulletRgb, .094);
        }
      }

      for (let j=0;j<perOrigin;j++) {
        const stratum=(i*7+serial*5+part*3)%17;
        const sample=Math.floor((j+(stratum+.5)/17)*slots/perOrigin);
        const m=Math.floor(sample/pellets)-extraAngles;
        const p=tuning==='fork'?j:sample%pellets;
        // Parallel lateral barrel offset + soft-capped micro-fan (never sprays out of bounds)
        const normM = extraAngles > 0 ? m / extraAngles : 0;
        const angOff = normM * Math.min(maxFan, extraAngles * 0.018);
        const mx = clamp(tipX + perpX * m * latStep, laneMinX + 2, laneMaxX - 2);
        const my = tipY + perpY * m * latStep;

        if (this.bullets.length >= MAX_BULLETS) return;
        // Stratified evenly-spaced cone for shotgun flechettes; tight random jitter for others
        let spreadOff;
        if (pellets > 1) {
          const frac = (p / (pellets - 1)) * 2 - 1;
          spreadOff = frac * effSpread + (tuning==='fork'?0:this.roll(-0.014, 0.014));
        } else {
          spreadOff = this.roll(-effSpread, effSpread);
        }
        const a = baseAng + angOff + spreadOff;
        const spd = w.speed * (mod?.speed||1) * Math.min(2.6,this.stats.projSpeed) * this.roll(0.96, 1.04);
        this._spawnBullet(
          mx, my,
          Math.cos(a) * spd, Math.sin(a) * spd,
          dmgBase * weight * portion * (ghost ? 2 : 1),
          w.life * 1.45,
          bPierce,
          bBlast,
          bulletRgb,
          rar.width * this.squad.bulletWidth * (mod?.width||1),
          rar.len,
          {
            lane,
            weaponId: this.weaponId,
            rail: bRail,
            ray, h: pose.h, prof, boosted, fi, tuning,
            main: j === Math.floor(perOrigin / 2) && i < 4,
            part, cycle: timing.cycle,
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
            arcSide: this.weaponId === 'rocket' ? (m !== 0 ? Math.sign(m) : (((serial + part + i) & 1) ? 1 : -1)) : 0,
          }
        );
      }
    }
  }

  _spawnBullet(x, y, vx, vy, dmg, life, pierce, blast, rgb, width, len, flags = {}) {
    if (this.bullets.length >= MAX_BULLETS) return;
    this.bullets.push({
      x, y, vx, vy, dmg, life, pierce, blast, rgb, width, len,
      lane: flags.lane || laneAt(this,x),
      weaponId: flags.weaponId || this.weaponId, tuning: flags.tuning,
      rail: !!flags.rail,
      ray: !!flags.ray, h: flags.h || 20, prof: flags.prof, fi: flags.fi || 0,
      boosted: !!flags.boosted, main: flags.main, cycle: flags.cycle || .16,
      originX: x, originY: y,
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
    this.renderer.flash?.(x,y,rgb,isMini?1.6:3.4);
    this.spawnRing(x, y, radius, rgb, isMini ? 0.25 : 0.4);
    if (!isMini) {
      this.audio.explode(radius > 95, panAt(x), depthAt(this,y));
      // Distant detonations rumble less. Repeated salvos should not shake
      // the entire field as much as an explosion near the player.
      this.addShake((radius>100?6:3.5)*(1-.76*depthAt(this,y)));
    }
    const cnt = isMini ? 4 : 10;
    for (let i = 0; i < cnt; i++) this.spawnSpark(x, y, 14, rgb, isMini ? 0.8 : 1.4);

    if (dmg <= 0) return;
    const r2 = radius * radius;
    const blastLane = laneAt(this,x);
    const power = dmg*this.stats.blastMult;
    const elitePower=power*this.stats.bossDmg;
    const burn=this.perks.burn;
    const burnCap=6+burn*3;
    const burnScale=.14*burn;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (i >= this.enemies.length) i = this.enemies.length - 1;
      const e = this.enemies[i];
      if (!e || e === exclude || e.entering || dist2(x,y,e.x,e.y)>r2) continue;
      if (y <= DIVIDER_Y_MAX && !canHit(this,blastLane,e)) continue;
      const hit = e.elite ? elitePower : power;
      // Secondary splash cannot crit or proc chains. Once the label pool
      // fills, surviving grunts only need the hit flash and stacked burn.
      if (e.hp>hit && !e.def.colossus && !e.def.specialist && !this.range && (this.hideNumbers || this.floatTexts.length>=9)) {
        e.hp-=hit;
        e.flash=.09;
        if(burn>0){
          e.burn=2.6;
          e.burnStacks=Math.min(burnCap,(e.burnStacks||0)+1);
          e.burnDmg=Math.min(1e120,e.burnDmg+hit*burnScale);
        }
      } else this._damageEnemy(e,hit,0,true);
    }
    if (this.boss && this.boss !== exclude && !(y <= DIVIDER_Y_MAX && gateLane(this,blastLane))) {
      if (dist2(x, y, this.boss.x, this.boss.y) <= (radius + this.boss.radius) ** 2) {
        this.boss.takeDamage(this.run.pressure ? siegeHit(this.boss, elitePower, this.time, true) : elitePower, this);
      }
    }
  }

  _damageEnemy(e, rawDmg, critLv = 0, noRecurse = false, arcs = null) {
    if (e.hp <= 0 || e.entering) return;
    if(this.run.kit==='rocket' && !noRecurse && this.run.fireTrail<=0){
      this.run.fireTrail=.38;
      for(let j=0;j<3;j++)this.delayedBlasts.push({
        delay:.19+j*.14, x:e.x, y:e.y-j*63, radius:74, dmg:rawDmg*.62,
        rgb:[1,.24,.04], exclude:null,
      });
    }

    if ((e.def.colossus || e.def.specialist) && this.run.pressure) {
      rawDmg = siegeHit(e, rawDmg, this.time, noRecurse);
    } else if (this.run.routed && !noRecurse && rawDmg>0 && !e.def.specialist && !(e.breakUntil>this.time)) {
      // An exhausted rear guard still needs direct hits to finish. Rate-limit
      // the bonus so a single spread cannot trigger it once per pellet.
      rawDmg+=e.maxHp*.14;
      e.breakUntil=this.time+.14;
    }
    // Each shattered layer exposes more of the Colossus core.
    if (e.def.colossus && (e.breakStage || 0) > 0) rawDmg *= 1 + e.breakStage * 0.25;

    if (this.range) this.range.damage += Math.min(e.hp, rawDmg);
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
        e.stunTimer = this.run.pressure ? .4 : 1.25;
        this.addShake(5.5);
        if (this.audio.armorBreak) this.audio.armorBreak(newStage);
        else this.audio.explode(false);
        this.spawnRing(e.x, e.y, 95, [1.0, 0.55, 0.16], 0.4);
        // Blast off obsidian plates, gold trim chunks & glowing molten shards
        this.spawnDebris(e.x, e.y, e.scaleY * (0.35 + newStage * 0.14), [0.18, 0.17, 0.22], 5, 1.25);
        this.spawnDebris(e.x, e.y, e.scaleY * (0.45 + newStage * 0.12), [0.98, 0.80, 0.28], 3, 1.05);
        this.spawnDebris(e.x, e.y, e.scaleY * 0.62, [1.0, 0.36, 0.10], 3, 0.9);
      } else if (e.y >= -820 && this.fx() < 0.12) {
        // Occasional smaller armor flakes chipped off under heavy fire
        const col = this.fx() < 0.35 ? [0.98, 0.80, 0.28] : [0.22, 0.20, 0.26];
        this.spawnDebris(e.x, e.y, this.fx(40, e.scaleY * 0.85), col, 1, 0.65);
      }
    }

    // Floating damage text (sampled when super busy so screen stays readable)
    if (!this.hideNumbers && (this.floatTexts.length<9 || (this.floatTexts.length<17 && critLv>=1))) {
      const col = critLv >= 2 ? '#ff38b8' : critLv === 1 ? '#ffd23f' : '#d8f3ff';
      const sz = critLv >= 2 ? 20 : critLv === 1 ? 16 : 12;
      const tag = critLv >= 2 ? `!! ${fmtNum(rawDmg)}` : critLv === 1 ? `! ${fmtNum(rawDmg)}` : fmtNum(rawDmg);
      this.addFloatText(e.x + this.fx(-10, 10), e.y, e.scaleY + 12, tag, col, sz);
    }

    // True stacking burn (Plasma Burn perk + Dragon Breath / Napalm Core / Gamma Overload weapon perks)
    if (this.perks.burn > 0) {
      e.burn = 2.6;
      e.burnStacks = Math.min(6 + this.perks.burn * 3, (e.burnStacks || 0) + 1);
      e.burnDmg = Math.min(1e120, (e.burnDmg || 0) + rawDmg * 0.14 * this.perks.burn);
    }

    // Each enemy can supply one recruit in Horde. Repeated critical hits
    // against a single durable target previously sustained an army forever.
    if (critLv >= 2 && this.duos.has('blood_frenzy') && !e.frenzyPaid && this.roll() < .15) {
      if(this.run.pressure)e.frenzyPaid=true;
      this.squad.add(1);
    }

    if (this.perks.vortex > 0 && critLv >= 1 && this.roll() < 0.18 && this.vortexes.length < 5) {
      this.vortexes.push({ x: e.x, y: e.y, life: 1.6, r: 120 + this.perks.vortex * 20 });
      this.audio.vortex();
    }

    if (!noRecurse && this.perks.chain > 0 && this.roll() < 0.38) {
      this._arcContact(arcs, e, rawDmg*(.35+this.perks.chain*.14), 2+this.perks.chain);
    }

    if (e.hp <= 0) {
      this.killEnemy(e);
    }
  }

  // Keep every primary rail hit and proc roll, even on an infinite rail.
  // Nearby procs share a discharge, so a packed column cannot initiate
  // thousands of independent nearest-neighbour searches on one frame.
  _arcContact(group,source,damage,jumps) {
    if(!group){this._chainLightning(source,damage,jumps);return;}
    group.power+=damage;
    group.source=source;
    group.jumps=jumps;
    if(++group.n>=group.stride)this._flushArc(group);
  }

  _flushArc(group) {
    if(!group?.n)return;
    this._chainLightning(group.source,group.power,group.jumps);
    group.power=group.n=0;
  }

  _chainLightning(src, dmg, jumps) {
    let cur = src;
    let zapped = false;
    // Search outward from the contact cell. Almost every jump ends in the
    // first two rings. The extra margin accounts for movement since grid build.
    const arc=++this.arcId;
    src.arc=arc;
    for (let j = 0; j < jumps; j++) {
      let best=null, bestD2=160*160;
      const x=cur.x, y=cur.y;
      const cx=Math.floor(x/CELL),cy=Math.floor(y/CELL);
      const fx=x-cx*CELL, fy=y-cy*CELL;
      const inset=Math.min(fx,fy,CELL-fx,CELL-fy)-22;
      for(let ring=0;ring<=3;ring++) {
        for(let ox=-ring;ox<=ring;ox++) {
          const step=Math.abs(ox)===ring?1:ring*2;
          for(let oy=-ring;oy<=ring;oy+=step){
            const arr=this.grid.get((cx+ox+100)*1000+cy+oy+100);
            if(!arr)continue;
            for(let k=0;k<arr.length;k++){
              const e=arr[k];
              if(e.hp<=0 || e.entering || e.arc===arc)continue;
              const d2=dist2(x,y,e.x,e.y);
              if(d2<bestD2){bestD2=d2;best=e;}
            }
          }
        }
        const boundary=inset+CELL*ring;
        if(boundary>0 && bestD2<boundary*boundary)break;
      }
      if (!best) break;
      best.arc=arc;
      // Render glowing lightning streak in 3D
      const dx = best.x - cur.x, dy = best.y - cur.y;
      const len = Math.hypot(dx, dy) || 1;
      if(this.beams.length<105) this.beams.push({
        x:cur.x,y:cur.y,dx:dx/len,dy:dy/len,len,width:6,
        rgb:[.18,.71,1],coreRgb:[.84,1,1],life:.16,maxLife:.16,
      });
      if (!zapped) { this.audio.chainZap(); zapped = true; }
      this._damageEnemy(best, dmg, 0, true);
      cur = best;
    }
  }

  killEnemy(e) {
    const idx = this.enemies.indexOf(e);
    if (idx === -1) return;
    this.enemies.splice(idx, 1);

    this.kills++;
    if(e.def.specialist)e.retire(this);
    this.combo++;
    this.run.combo=Math.max(this.run.combo,this.combo);
    if(this.run.kit==='machinegun' && this.kills%240===0)this.powers.shield=Math.max(1.4,this.powers.shield);
    if(this.perkLevels.harvest && this.kills%100===0 && this.squad.count<this.squad.peak) {
      this.squad.add(Math.min(this.squad.peak-this.squad.count,Math.ceil(this.squad.peak*.1)));
      this.powers.shield=Math.max(1.2,this.powers.shield);
    }
    this.comboTimer = 2.6;
    const comboBoost = this.combo >= 100 ? 1.6 : this.combo >= 50 ? 1.35 : this.combo >= 25 ? 1.15 : 1.0;
    // A chain reaction banks charge. Feed it to the meter over time so one
    // blast can't refill an active Overdrive. Cells and perfect dashes bypass it.
    if (this.overdrive<=0 && this.odCharge<100)
      this.odPending=Math.min(100-this.odCharge, this.odPending+(this.run.pressure ? .11 : .34)*this.stats.odCharge*comboBoost);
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

    if (this.range) return;
    const comboMult = 1 + Math.min(5, Math.floor(this.combo / 10) * 0.45);
    this.score += Math.round(e.score * comboMult * (1 + 0.08 * this.wave));
    // Auto-collect XP immediately on kill (boosted at high kill combos!)
    this.addXp(e.coins * (this.run.pressure ? .34 : .42 * this.stats.coinMult) * comboBoost);

    // Death sparks (extra spectacle + guaranteed power-up when felling a Siege Colossus!)
    if (e.def.colossus) {
      this.colossusKills++;
      this.addShake(11);
      this.audio.explode(true);
      this.spawnRing(e.x, e.y, 140, [1.0, 0.52, 0.14], 0.55);
      this.addFloatText(e.x, e.y, 66, 'COLOSSUS DOWN', '#ffe37a', 17);
      for (let i = 0; i < 14; i++) this.spawnSpark(e.x, e.y, 24, [1.0, 0.62, 0.18], 1.5);
      this.spawnDebris(e.x, e.y, e.scaleY * 0.55, [0.18, 0.17, 0.22], 8, 1.45);
      this.spawnDebris(e.x, e.y, e.scaleY * 0.72, [0.98, 0.80, 0.28], 5, 1.25);
      this.spawnDebris(e.x, e.y, e.scaleY * 0.60, [1.0, 0.36, 0.10], 5, 1.1);
      if (!this.run.rules.has('dark')) this.pickups.push(new Pickup(e.x, e.y, 'power', 1, (this.run.lootRandom() * POWERUPS.length) | 0));
    } else {
      for (let i = 0; i < 4; i++) this.spawnSpark(e.x, e.y, 14, e.def.color, 1.0);
    }

    // Splitter spawns 3 mini-stalkers
    if (e.def.splits && this.enemies.length < MAX_LIVE_ENEMIES) {
      for (let k = -1; k <= 1; k++) {
        const child = new Enemy('runner', clamp(e.x + k * 18, 26, W - 26), e.y, this.diff, this.run.enemyRandom);
        if (this.run.split) child.x=clampEnemyX(this,e,child.x);
        child.maxHp = e.maxHp * 0.28;
        child.hp = child.maxHp;
        child.scaleX *= 0.72; child.scaleY *= 0.72; child.scaleZ *= 0.72;
        this.enemies.push(child);
      }
    }

    // Volatile Kills perk (queued into delayedBlasts to prevent call-stack overflow on 1,800-enemy chain reactions!)
    const blastYield = Math.min(e.maxHp, this.diff.blastYield ?? Infinity);
    if (this.perks.explodeDeath > 0 && this.delayedBlasts.length < 48) {
      this.delayedBlasts.push({
        delay: 0.025,
        x: e.x,
        y: e.y,
        radius: 68,
        dmg: blastYield * (0.28 + this.perks.explodeDeath * 0.14),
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
        dmg: blastYield * 2.2,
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
              dmg: blastYield * 0.75,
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
    const pwChance = supplyChance(this,e);
    if (!this.run.rules.has('dark') && this.run.lootRandom() < pwChance && this.pickups.length < 52) {
      if (this.run.pressure) this.run.pressure.nextDrop = this.run.time + 1.8;
      this.pickups.push(new Pickup(e.x, e.y, 'power', 1, (this.run.lootRandom() * POWERUPS.length) | 0));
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
    if (b.mega && !this.run.mission) {
      const coreGain = Math.max(1, Math.round((1 + Math.floor(this.wave / 25)) * (1 + (this.save.asc.asc_cores || 0) * 0.25) * (1+this.run.heat*.1)));
      this.save.cores += coreGain;
      this.writeSave();
      this.ui.toast('ASCENSION CORE ACQUIRED', `+${coreGain} Core(s) from ${b.def.name}`, 'Spend in Ascension Tree');
    }

    // Immediate medal payout on boss kill
    const medalBonus = Math.round(heatBonus(this.run.heat) * (4 + b.num * 2) * (1 + (this.save.up.bounty || 0) * 0.15) * Math.pow(1.5, this.save.asc.asc_medals || 0));
    this.save.medals += medalBonus;
    this.writeSave();

    if (!this.run.rules.has('dark')) this.pickups.push(new Pickup(b.x, b.y, 'power', 1, (this.run.lootRandom() * POWERUPS.length) | 0));
    this.addFloatText(b.x, b.y, 90, `BOSS DEFEATED  +${medalBonus} MEDALS`, '#ffd23f', 24);
  }

  _buildGrid() {
    this.gridStep++;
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
  _separate(e, sepMult, index) {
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
        // A singularity can pack hundreds of bodies into one cell. Sample
        // different neighbours on each step without changing collision hits.
        if(arr.length<=28) {
          for(let i=0;i<arr.length;i++)this._push(e,arr[i],sepMult);
        } else {
          const stride=arr.length/24;
          const first=((index*37+this.gridStep*13)%67)*stride/67;
          for(let i=0;i<24;i++)this._push(e,arr[Math.floor(first+stride*i)],sepMult);
        }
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
    this.renderer.chromatic = this.reducedMotion ? 0 : lerp(this.renderer.chromatic, 0.0012, dt * 8);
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
        this.renderer.beltTravel = (this.renderer.beltTravel || 0) + BELT_SPEED * dt;
        this.renderer.updateCamera(W * 0.5, 0, 0);
      }
      return;
    }

    this.audio.updateMusic(dt, true, this.overdrive > 0, !!this.boss, {
      draft: false,
      wave: this.wave, world: this.run.world, horde: this.run.mode==='horde',
      danger: this.dangerLevel,
      bossPhase: this.boss ? this.boss.phase : 0,
      hasColossus,
    });

    if (!this.range) this._updateDanger(dt);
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

    // The bridge motion replaces the normal .7 s intermission. Don't spend
    // more of a hard-earned boost while the next enemies are still offstage.
    const buffDt=this.run.shift?.moving ? dt*this.run.shift.buffRate : dt;
    for (const k of Object.keys(this.powers)) {
      if (this.powers[k] > 0) this.powers[k] = Math.max(0, this.powers[k] - buffDt);
    }
    if (this.overdrive>0) {
      this.overdrive=Math.max(0,this.overdrive-buffDt);
      if(this.overdrive===0 && this.odCharge>=100)this.audio.overdriveReady?.();
    } else if (this.odPending>0 && this.odCharge<100) {
      const amount=Math.min(this.odPending,dt*((this.run.pressure ? 10 : 25)+Math.min(12,(this.stats.odCharge-1)*2)));
      this.odCharge=Math.min(100,this.odCharge+amount);
      this.odPending-=amount;
      if(this.odCharge>=100)this.audio.overdriveReady?.();
    }
    this.swapCd=Math.max(0,this.swapCd-dt);
    this.drawTime=Math.max(0,this.drawTime-dt);
    this.drawWindow=Math.max(0,this.drawWindow-dt);
    this.quickdraw=Math.max(0,this.quickdraw-buffDt);
    if (this.freshArsenal > 0) this.freshArsenal = Math.max(0, this.freshArsenal - buffDt);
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
      this.comboTimer -= buffDt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // Input & Aiming
    const axis = input.axis();
    this.squad.update(dt, axis, this);
    if (this.range) this.range.tick(this, dt);
    this._updateAim(input, dt);
    if (!this.range) tickField(this,dt);

    // Auto-Recruit: automatically buy squad units when affordable
    if (this.autoRecruit && this.coins >= this.getRecruitCost()) {
      this.recruit();
    }

    tickWeapon(this, dt);
    if (this.range) {
      this._buildGrid();
      this._updateBullets(dt);
      this._updateParticles(dt);
      this._updateCamera();
      return;
    }

    // Orbital laser drones
    this._updateDrones(dt);

    // Cryo Frostbite Aura perk
    if (this.perks.cryoNova > 0) {
      this.cryoPulseCd -= dt;
      if (this.cryoPulseCd <= 0) {
        this.cryoPulseCd = Math.max(1.4, 3.5 - this.perks.cryoNova * 0.35);
        this.spawnRing(this.squad.x, this.squad.y, 180, [0.38, 0.72, 1.0], 0.45);
        const whiteout=this.perkLevels.whiteout;
        if(whiteout)this.powers.freeze=Math.max(1.24-.115*(this.run.pressure?.rank||0),this.powers.freeze);
        for (const e of this.enemies) {
          if (dist2(this.squad.x, this.squad.y, e.x, e.y) < (whiteout?960:185)**2) {
            e.slow = 2.0;
            if(whiteout){ e.burn=2.5; e.burnDmg=Math.max(e.burnDmg,e.maxHp*.12); }
          }
        }
      }
    }

    // Wave Director
    if(this.phase==='wave' && this.run.flank)tickFlank(this,dt,MAX_LIVE_ENEMIES);
    if(this.phase==='wave' && this.run.sortie)tickSortie(this,dt,MAX_LIVE_ENEMIES);
    this._updateDirector(dt);
    if (this.run.paid || this.state!=='playing') return;

    // Spatial Grid + Enemy Separation + Updates
    this._buildGrid();
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (i >= this.enemies.length) i = this.enemies.length - 1;
      const e = this.enemies[i];
      if (!e) continue;
      // Soft separation (heavy enemies resist being shoved by the crowd)
      const sepMult = 1 - (e.def.kbResist || 0);
      if (sepMult > 0) this._separate(e, sepMult, i);
      e.x = clampEnemyX(this,e,e.x);
      if (!e.update(dt, this)) {
        const idx = this.enemies.indexOf(e);
        if (idx !== -1) this.enemies.splice(idx, 1);
      }
    }

    // Singularity Vortexes
    for (let i = this.vortexes.length - 1; i >= 0; i--) {
      const v = this.vortexes[i];
      v.life -= dt;
      if (v.life <= 0) {
        this.vortexes.splice(i, 1);
        if(this.perkLevels.horizon) {
          this.explode(v.x,v.y,v.r,this.estimateDps()*.58,[.68,.17,1]);
          for(const e of this.enemies) if (dist2(e.x,e.y,v.x,v.y)<(v.r*1.5)**2) {
            e.y=lerp(e.y,v.y,.38);e.x=clampEnemyX(this,e,lerp(e.x,v.x,.38));
          }
        }
        continue;
      }
      for (const e of this.enemies) {
        const dx = v.x - e.x, dy = v.y - e.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < v.r * v.r && d2 > 4) {
          const d = Math.sqrt(d2);
          const pull = 140 * (1 - (e.def.kbResist || 0)) * dt;
          e.y += (dy / d) * pull;
          e.x = clampEnemyX(this,e,e.x+(dx/d)*pull);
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

    // The tread and the gates share the same distance, including the
    // acceleration after a clear. Neither advances during hitstop or pause.
    const step = beltStep(this,dt);
    this.renderer.beltTravel = (this.renderer.beltTravel || 0) + step;
    for (let i = this.gates.length - 1; i >= 0; i--) {
      const claimed = this.gates[i].update(dt, this, step);
      if (claimed) {
        this.audio.gateClaim(claimed.weapon ? claimed.rar : -1);
        this.run.gates++;
        if (this.run.kit==='laser') this.powers.rapid=Math.max(this.powers.rapid,3);
        this.score += 75 * this.wave;
        this.addFloatText(this.squad.x, this.squad.y, 75, claimed.claimLabel, '#3ff6ff', 20);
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
    this.run.lossesThisWave=(this.run.lossesThisWave||0)+n;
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
    const low=count>0 && count<10 && (count<=3 || recent>0 || this.squad.peak>=12);
    if (low) target = Math.max(target, 0.35 + 0.15 * Math.sin(this.time * 7));
    if (this.lastStand > 0) target = 1;
    this.dangerLevel = lerp(this.dangerLevel, target, Math.min(1, dt * 6));

    // Floating "−N" over the squad, batched so heavy hits read as one number
    this.lossTextCd -= dt;
    if (this.pendingLossText > 0 && this.lossTextCd <= 0) {
      this.addFloatText(this.squad.x + this.fx(-14, 14), this.squad.y, 60, `−${fmtNum(this.pendingLossText)}`, '#ff3868', share > 0.1 ? 20 : 15);
      this.pendingLossText = 0;
      this.lossTextCd = 0.3;
    }

    // Heartbeat when the squad is nearly gone
    this.heartbeatCd -= dt;
    if (low && this.heartbeatCd <= 0) {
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

  _updateAim(input, dt = 1/60) {
    const stick=input.aimStick;
    if(stick?.active){
      const dx=stick.cx-stick.ox,dy=stick.cy-stick.oy,len=Math.hypot(dx,dy);
      if(len>7){
        const origin=this.renderer.project(this.squad.x,this.squad.y);
        const tgt=this.renderer.unproject(origin.x+dx*50/len,origin.y+dy*50/len);
        const x=tgt.x-this.squad.x, y=tgt.y-this.squad.y;
        const distance=Math.hypot(x,y)||1;
        stick.heading={x:x/distance,y:y/distance};
      }
    }
    if(stick&&!stick.active&&this.autoAim)stick.heading=null;
    this.manualStick=!!stick?.heading;
    if(this.manualStick){
      const d=stick.heading;
      // Keep the last heading when a finger lifts to tap a command.
      const length=Math.min(620,d.x<0?(this.squad.x-18)/-d.x:d.x>0?(W-18-this.squad.x)/d.x:Infinity,
        d.y>0?(VIEW_H-28-this.squad.y)/d.y:Infinity);
      this.aim.x=this.squad.x+d.x*length;
      this.aim.y=this.squad.y+d.y*length;
      return;
    }
    const useAuto = this.autoAim;
    if (useAuto) {
      const lane=laneAt(this,this.squad.x), belt=gateLane(this,lane);
      let best = null;
      if (belt) {
        // Defend the open apron first, then charge the nearest gate.
        let bestD2 = 200 * 200;
        for (const e of this.enemies) {
          if (e.y <= DIVIDER_Y_MAX || (!this.run.split && e.x < 340)) continue;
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
        if (this.boss) {
          let target = this.boss;
          for (const p of this.boss.pylons) {
            if (p.hp > 0 && p.y >= target.y && p.x < DIVIDER_X - DIVIDER_HALF_W) target = p;
          }
          best = { x:target.x, y:target.y, d2:dist2(this.squad.x,this.squad.y,target.x,target.y)*.7 };
        }
        for (const e of this.enemies) {
          if (e.entering || !canHit(this,lane,e)) continue;
          const d2 = dist2(this.squad.x, this.squad.y, e.x, e.y);
          if (!best || d2 < best.d2) best = { x: e.x, y: e.y, d2 };
        }
      }
      if (best) {
        const close=best.y>this.squad.y-145;
        const track = close ? 1 : 1 - Math.exp(-dt * 34);
        this.aim.x=lerp(this.aim.x,best.x,track);
        this.aim.y=lerp(this.aim.y,best.y,track);
      } else {
        this.aim.x = this.run.split ? laneBounds(this,lane).centre :
          belt ? clamp(this.squad.x,420,590) : clamp(this.squad.x,60,340);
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
    const lane=laneAt(this,sq.x), belt=gateLane(this,lane);
    const bounds=laneBounds(this,lane);
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      d.ang += dt * 2.2;
      d.cd -= dt;
      const dx = clamp(sq.x+Math.cos(d.ang)*56,bounds.muzzleMin,bounds.muzzleMax);
      const dy = sq.y + Math.sin(d.ang) * 34;
      if (d.cd <= 0) {
        let tx = 0, ty = 0, found = false;
        if (belt) {
          let bestD2 = 600 * 600;
          for (const gp of this.gates) {
            if (gp.slot.claimed || gp.y < SPAWN_FAR) continue;
            const gd2 = dist2(dx, dy, gp.cx, gp.y);
            if (gd2 < bestD2) { bestD2 = gd2; tx = gp.cx; ty = gp.y; found = true; }
          }
        } else {
          let bestD2 = this.perkLevels.hive ? 1850**2 : 480**2;
          if (this.boss) { bestD2 = dist2(dx, dy, this.boss.x, this.boss.y); tx = this.boss.x; ty = this.boss.y; found = true; }
          for (const e of this.enemies) {
            if (e.entering || !canHit(this,lane,e)) continue;
            const ed2 = dist2(dx, dy, e.x, e.y);
            if (ed2 < bestD2) { bestD2 = ed2; tx = e.x; ty = e.y; found = true; }
          }
        }
        if (found) {
          d.cd = this.duos.has('overclock_swarm') ? 0.21 : 0.42;
          const ang = Math.atan2(ty - dy, tx - dx);
          this._spawnBullet(
            dx, dy, Math.cos(ang) * 1100, Math.sin(ang) * 1100,
            this.estimateDps() * 0.14 * this.dronePower/this.drones.length, this.perkLevels.hive ? 1.9 : .85, this.perkLevels.hive ? 6 : 1, 0, [0.24, 1.0, 0.6], 1.1, 1.3,
            // The drone borrows the squad's average damage, already including crits.
            { lane, weaponId: 'laser', prof: this.run.pressure ? DRONE_PROFILE : null }
          );
        } else {
          d.cd = 0.2;
        }
      }
    }
  }

  _nextWave() {
    const n=this.wave+1;
    if(this.run.mission||n%10!==1)return this.startWave(n);
    this.routeOptions=courses(this,n);
    this.state='route';
    if(this.autoDraft)return this.chooseRoute(0);
    this.ui.showRoutes(this.routeOptions);
    this.audio.draftOpen?.(2,true);
  }

  chooseRoute(index) {
    if(this.state!=='route'||!this.routeOptions?.[index])return;
    const route=this.run.route=this.routeOptions[index];
    this.routeOptions=null;
    this.state='playing';
    this.startWave(route.start);
    this.ui.syncOverlays();
    this.audio.warp();
  }

  _updateDirector(dt) {
    if (this.phase === 'wave') {
      if (this.warpRamp > 0) this.warpRamp = Math.max(0, this.warpRamp - dt);
      if (this.spawnQueue.length > 0) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0 && this.enemies.length < MAX_LIVE_ENEMIES) {
          this.spawnTimer = Math.max(-.05,this.spawnTimer) + spawnRow(this,MAX_LIVE_ENEMIES);
        }
      }
      if (this.run.pressure && !this.spawnQueue.length && !this.boss && this.enemies.length && !this.run.routed) {
        this.run.rearguard+=dt;
        if (this.run.rearguard>=8 && this.enemies.length<=12) {
          this.run.routed=true;
          const last=this.enemies.find(e=>!e.def.colossus && !e.def.specialist);
          if (last) this.addFloatText(last.x,last.y,80,'LAST RANK WEAKENED','#ffd382',16);
        }
      }
      if (!this.spawnQueue.length && !this.enemies.length && !this.boss && this.state==='playing') {
        this.run.flank=null;
        this.run.sortie=null;
        this.phase = 'checkpoint';
        this.phaseTimer = 2.6;
        bankFronts(this);
        const complete=clearWave(this);
        settleRoute(this);
        if (complete) {
          if (this.run.mission) this.finishRun(true);
          else {
            this.state='victory';
            this.ui.syncOverlays();
            this.audio.achievement();
          }
          return;
        }
        previewDeck(this);
        // Keep the same last-gate window, including the ordinary intermission,
        // on the stationary deck. Never move the belt under a live reward.
        if(this.run.shift)this.phaseTimer+=INTERMISSION_SECONDS;
      }
    } else if (this.phase === 'checkpoint') {
      this.phaseTimer-=dt;
      if (!this.gates.length || this.phaseTimer<=0) {
        this.phase = 'intermission';
        startCrossing(this);
        this.phaseTimer = this.run.shift ? CROSSING_SECONDS : INTERMISSION_SECONDS;
      }
    } else if (this.phase === 'intermission') {
      this.phaseTimer -= dt;
      moveDeck(this);
      if (this.phaseTimer <= 0) this._nextWave();
    }
  }

  _firstHit(b,ax,ay) {
    const dx=b.x-ax,dy=b.y-ay,inv=1/(dx*dx+dy*dy||1);
    const pad=8+b.width*2;
    // Flying and regular units are small. The extra margin includes one
    // simulation step between building the grid and testing an impact.
    const span=pad+43;
    const x0=Math.floor((Math.min(ax,b.x)-span)/CELL),x1=Math.floor((Math.max(ax,b.x)+span)/CELL);
    const y0=Math.floor((Math.min(ay,b.y)-span)/CELL),y1=Math.floor((Math.max(ay,b.y)+span)/CELL);
    let best=null,first=2;
    for(let x=x0;x<=x1;x++) {
      for(let y=y0;y<=y1;y++) {
        const cell=this.grid.get((x+100)*1000+y+100);
        if(!cell)continue;
        for(let j=0;j<cell.length;j++){
          const e=cell[j];
          if(e.hp<=0 || e.entering || !canHit(this,b.lane,e))continue;
          const radius=e.radius+pad;
          const t=clamp(((e.x-ax)*dx+(e.y-ay)*dy)*inv,0,1);
          if(t>=first||dist2(e.x,e.y,ax+t*dx,ay+t*dy)>radius*radius||b.hitIds?.has(e))continue;
          if(t===0)return e;
          best=e;
          first=t;
        }
      }
    }
    // Large siege units can extend beyond the small-unit grid margin.
    for(let i=0;i<this._sepBig.length;i++){
      const e=this._sepBig[i];
      if(e.hp<=0||e.entering||!canHit(this,b.lane,e)||b.hitIds?.has(e))continue;
      const t=clamp(((e.x-ax)*dx+(e.y-ay)*dy)*inv,0,1);
      if(t<first&&dist2(e.x,e.y,ax+t*dx,ay+t*dy)<=(e.radius+pad)**2) {
        best=e;first=t;
      }
    }
    return best;
  }

  _rangeBonus(b, target) {
    if (b.weaponId !== 'shotgun' || b.tuning==='lance') return 1;
    const d = dist2(b.originX, b.originY, target.x, target.y);
    const quake=b.tuning==='quake';
    return d < 255 ** 2 ? (quake?2.2:1.65) : d > 530 ** 2 ? (quake?.55:.72) : 1;
  }

  _impactGate(b, gp) {
    const { dmg } = this._rollCrit(b.dmg, b);
    // Gate charge rewards a sustained stream. Orbital drones share the
    // green tracer palette but are not the squad's Prism Beam.
    const prism=b.ray && b.weaponId==='laser';
    const leveled = gp.slot.pump(dmg*(prism?PRISM_GATE_MULT:1), this);
    this.spawnSpark(b.x, gp.y, 30, b.rgb, .9);
    if (leveled) {
      this.maxGateTier = Math.max(this.maxGateTier, gp.slot.tier || 0);
      gp.slot.evolvedUntil = this.time + .82;
      this.spawnRing(gp.cx, gp.y, 70, [1, .85, .25], .35);
    }
  }

  _impactBoss(b) {
    const boss = this.boss;
    b.hitIds?.add(boss);
    const { dmg: raw, critLv } = this._rollCrit(b.dmg * this.stats.bossDmg, b);
    const match = getWeaponMatchup(b.weaponId, boss, critLv);
    const dmg = raw * match.mult * this._rangeBonus(b, boss);
    const dealt = boss.takeDamage(this.run.pressure ? siegeHit(boss, dmg, this.time) : dmg, this);
    this.audio.hit(critLv, dealt ? match.tag : 'shield_res', panAt(boss.x), depthAt(this,boss.y));
    this.spawnSpark(b.x, b.y, 24, match.tag === 'armor_res' ? [1,.92,.62] : b.rgb, 1.18);
    if (b.blast > 0) this._bulletBlast(b, dmg, boss);
    if (b.pierce <= 0) return false;
    b.pierce--;
    return true;
  }

  // Centralise damage and perk effects so continuous beams, instant rails
  // and moving projectiles obey the same matchup and progression rules.
  _impactEnemy(b, hitTarget) {
    // Explosions and ricochets originate on the target, even if most of a
    // long frame's segment extended beyond it.
    if(b.blast>0||(!b.pierce&&b.ricochet)){
      b.x=hitTarget.x;b.y=hitTarget.y;
    }
    if (b.hitIds) b.hitIds.add(hitTarget);
    const mult = (hitTarget.elite ? this.stats.bossDmg : 1) * (hitTarget.slow > 0 && this.perks.cryoNova > 0 ? 1.25 : 1);
    const { dmg: rawDmg, critLv } = this._rollCrit(b.dmg * mult, b);
    const match = getWeaponMatchup(b.weaponId, hitTarget, critLv);
    const shredMult = b.shred && hitTarget.def.armor === 'heavy' ? 1.30 : 1.0;
    const range = this._rangeBonus(b, hitTarget);
    const close = range > 1;
    const dmg = rawDmg * match.mult * shredMult * range;
    const initialHp=hitTarget.hp;
    this._damageEnemy(hitTarget,dmg,critLv,false,b.perkArcs);

    // Tier 4-5 Weapon Perks: Burn (Dragon Breath/Napalm/Gamma), Singularity Bolts, Weapon Chain Arc, Absolute Zero
    if (b.burn && hitTarget.hp > 0) {
      hitTarget.burn = 2.8;
      hitTarget.burnStacks = Math.min(10, (hitTarget.burnStacks || 0) + 1);
      const ignition=this.run.pressure ? Math.min(dmg, initialHp - hitTarget.hp) : dmg;
      hitTarget.burnDmg = Math.min(1e120, (hitTarget.burnDmg || 0) + ignition * 0.22);
    }
    if (b.singularity && critLv >= 1 && this.roll() < 0.22 && this.vortexes.length < 5) {
      this.vortexes.push({ x: hitTarget.x, y: hitTarget.y, life: 1.5, r: 135 });
      this.audio.vortex();
    }
    if (b.chain > 0 && this.roll() < 0.40) {
      this._arcContact(b.kitArcs,hitTarget,dmg*.45,b.chain+1);
    }
    if (b.absZero && hitTarget.hp <= 0 && hitTarget.slow > 0 && this.delayedBlasts.length < 48) {
      this.delayedBlasts.push({ delay: 0.02, x: hitTarget.x, y: hitTarget.y, radius: 74, dmg: dmg * 0.85, rgb: [0.38, 0.85, 1.0], exclude: hitTarget });
    }

    this.audio.hit(critLv, close ? 'meatshot' : match.tag, panAt(hitTarget.x), depthAt(this,hitTarget.y));

    // Material-aware hit sparks: gold metallic ricochet vs armor, emerald-cyan vs shields, bright shatter on crit
    if (match.tag === 'armor_res') {
      this.spawnSpark(hitTarget.x, hitTarget.y, 22, [1.0, 0.92, 0.62], 1.35);
    } else if (match.tag === 'shield_melt') {
      this.spawnSpark(hitTarget.x, hitTarget.y, 22, [0.35, 1.0, 0.82], 1.2);
    } else {
      this.spawnSpark(hitTarget.x, hitTarget.y, 18, critLv > 0 ? [1.0, 0.92, 0.45] : b.rgb, critLv > 0 ? 1.25 : 0.9);
    }

    if (b.cryo) hitTarget.slow = 1.4;
    // Shotgun close-range flak staggers & interrupts Cyber-Brute charges!
    if (close && hitTarget.kind === 'brute' && (hitTarget.chargeTimer > 0 || hitTarget.chargeTelegraph > 0)) {
      hitTarget.chargeTimer = 0;
      hitTarget.chargeTelegraph = 0;
      this.addFloatText(hitTarget.x, hitTarget.y, 58, 'STAGGERED!', '#ff9d2e', 15);
    }
    if (b.kb > 0 && !b.ray && !(hitTarget.def.kbResist > 0.7)) {
      const spd = Math.hypot(b.vx, b.vy) || 1;
      // Long volleys used to pin the last Brute at the edge of the portal.
      // Keep the close shove, then fade it out before long-range falloff.
      const impulse = this.run.pressure ?
        8*b.kb*clamp((360-Math.abs(this.squad.y-hitTarget.y))/125,0,1)*(1-(hitTarget.def.kbResist||0)) :
        8*b.kb;
      hitTarget.y += (b.vy / spd) * impulse;
      hitTarget.x = clampEnemyX(this,hitTarget,hitTarget.x+(b.vx/spd)*impulse);
    }
    if (b.blast > 0) this._bulletBlast(b, dmg, hitTarget);

    if (b.pierce > 0) {
      b.pierce--;
      if (!b.rail) b.dmg *= b.weaponId === 'sniper' ? .935 : .85;
      return true;
    } else if (b.ricochet > 0) {
      b.ricochet--;
      let next = null, bestD2 = 220 * 220;
      this._queryGridRadius(b.x, b.y, 220, (oe) => {
        if (oe.hp <= 0 || oe.entering) return;
        if (b.hitIds && b.hitIds.has(oe)) return;
        if (!canHit(this,b.lane,oe)) return;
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
        b.ray = false;
        // Arc Conduit: multi-pellet Scatter Cannon only arcs on ~1 in 3 bounces (perf + balance)
        if (this.duos.has('arc_conduit') && (b.weaponId !== 'shotgun' || this.roll() < 0.34)) {
          this._chainLightning(hitTarget, dmg * 0.45, 2);
        }
        if (this.audio.ricochet) this.audio.ricochet();
        return true;
      }
    }
    return false;
  }

  _castBeam(b) {
    const { x, y, dx, dy, length, hits } = rayContacts(this, b);
    const laser = b.weaponId === 'laser';
    let end = length, struck = 0;
    if(b.rail && hits.length>54) {
      const stride=Math.ceil(hits.length/36);
      b.perkArcs={stride,n:0,power:0};
      b.kitArcs={stride,n:0,power:0};
    }
    for (const { d, target, kind } of hits) {
      if (target.hp <= 0) continue;
      b.x = x + dx * d;
      b.y = y + dy * d;
      let through = false;
      if (kind === 'gate') this._impactGate(b, target);
      else if (kind === 'pylon') {
        target.hp -= b.dmg;
        this.spawnSpark(b.x,b.y,26,[1,.85,.25],1.1);
      } else if (kind === 'boss') through = this._impactBoss(b);
      else through = this._impactEnemy(b, target);
      struck++;
      // The shockwave belongs to the point of entry. An infinite rail should
      // never detonate the entire column for every unit it touches.
      b.blast = 0;
      if (!through || !b.ray) { end = d; break; }
    }
    if(b.perkArcs) {
      this._flushArc(b.perkArcs);
      this._flushArc(b.kitArcs);
      b.perkArcs=b.kitArcs=null;
    }
    if (this.beams.length < 112) {
      const life = laser ? b.cycle + .052 : .235;
      const width = (laser ? 4.8 + this.trigger.focus * 3 : 9.4) * Math.min(1.54, b.width ** .33) *
        (b.tuning==='fork'?.61:b.tuning==='snap'?.63:b.tuning==='nova'?1.46:b.tuning==='iris'?1.16:1);
      this.beams.push({ kind: b.weaponId, x, y, h: b.h, dx, dy, len: end, fi: b.fi,
        width: width * (b.main ? 1 : .62), main: b.main, rgb: b.rgb,
        coreRgb: laser ? [.88, 1, .94] : [1, .88, 1], life, maxLife: life,
        rings: laser ? 0 : Math.min(6, Math.floor(end / 120)), struck });
    }
    // A ricochet leaves the ray as an ordinary, already-deflected tracer.
    return !b.ray;
  }

  _updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      if (b.ray) {
        if (!this._castBeam(b)) this.bullets.splice(i, 1);
        continue;
      }
      b.life -= dt;
      if (b.life <= 0 || b.y < SPAWN_FAR - 350 || b.y > VIEW_H + 100 || b.x < -80 || b.x > W + 80) {
        this.bullets.splice(i, 1);
        continue;
      }

      // Homing steering
      if (b.homing) {
        let target = b.lane==='left'?this.boss:null;
        let bestD2 = target ? dist2(b.x, b.y, target.x, target.y) : 340 * 340;
        for (const e of this.enemies) {
          if(e.entering || !canHit(this,b.lane,e))continue;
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
      // A smooth fin-out/return arc. Integrate the difference between two
      // samples so rockets fly the same path on a 30 or 120 Hz display.
      if (b.arcSide && b.age - dt < .39) {
        const at = Math.min(1, b.age / .39), old = Math.max(0, (b.age - dt) / .39);
        b.x += (Math.sin(Math.PI * at) ** 2 - Math.sin(Math.PI * old) ** 2) * b.arcSide * 21;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Rocket crisp thruster core exhaust (no muddy additive grey haze)
      if (b.weaponId === 'rocket' && this.fx() < 0.65) {
        const spd = Math.hypot(b.vx, b.vy) || 1;
        const tx = b.x - (b.vx / spd) * 14;
        const ty = b.y - (b.vy / spd) * 14;
        this.spawnGlowParticle(tx, ty, 19, 13, [1.0, 0.58, 0.14], 0.11);
      }

      const corridor=laneBounds(this,b.lane);
      if (b.y <= DIVIDER_Y_MAX || prevY <= DIVIDER_Y_MAX) {
        if ((corridor.min>0 && b.x<=corridor.min) || (corridor.max<W && b.x>=corridor.max)) {
          const wallX = b.x<=corridor.min ? corridor.min : corridor.max;
          const hitY = Math.min(b.y, DIVIDER_Y_MAX);
          this.spawnSpark(wallX, hitY, 20, [1.0, 0.85, 0.4], 0.9);
          this.bullets.splice(i, 1);
          continue;
        }
      }

      let consumed = false;

      // Only shots launched on the conveyor can charge a gate.
      if (corridor.gates) {
        for (const gp of this.gates) {
          const t=clamp((gp.y-prevY)/(b.y-prevY||1),0,1);
          const hitX=prevX+t*(b.x-prevX);
          if (Math.abs(prevY+t*(b.y-prevY)-gp.y)<24 && hitX>=gp.x1-8 && hitX<=gp.x2+8) {
            const slot = gp.slot;
            if (!slot.claimed) {
              this._impactGate(b, gp);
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
          if (py.hp > 0 && segmentDistance2(py.x,py.y,prevX,prevY,b.x,b.y) < 26 * 26) {
            py.hp -= b.dmg;
            this.spawnSpark(b.x, b.y, 26, [1.0, 0.85, 0.25], 1.1);
            consumed = true;
            break;
          }
        }
        if (!consumed && (!b.hitIds || !b.hitIds.has(this.boss)) && segmentDistance2(this.boss.x,this.boss.y,prevX,prevY,b.x,b.y) < (this.boss.radius + 10) ** 2) {
          consumed = !this._impactBoss(b);
        }
      }
      if (consumed) { this.bullets.splice(i, 1); continue; }

      // Every lane can hit enemies that have reached the shared apron.
      const hitTarget=this._firstHit(b,prevX,prevY);
      if (hitTarget && !this._impactEnemy(b, hitTarget)) this.bullets.splice(i, 1);
    }
  }

  _bulletBlast(b, dmg, exclude = null) {
    this.explode(b.x, b.y, b.blast, dmg * 0.65, b.rgb, b.weaponId === 'sniper', exclude);
    if (b.cluster) {
      const subCount = b.thermo ? 6 : 4;
      for (let c = 0; c < subCount && this.delayedBlasts.length<90; c++) {
        const a = (c / subCount) * Math.PI * 2 + this.roll(-0.3, 0.3);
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

  _rollCrit(base, b = null) {
    const prof = b?.prof || computeWeaponProfile(WEAPON_MAP[b?.weaponId || this.weaponId], this.stats);
    const c = prof.effCrit + (b?.boosted ? .25 : 0);
    const cm = prof.effCritMult;
    if (c >= 2.0) {
      if (this.roll() < c - 2.0) return { dmg: base * cm * 3.5, critLv: 2 };
      return { dmg: base * cm * 2.0, critLv: 2 };
    }
    if (c >= 1.0) {
      if (this.roll() < c - 1.0) return { dmg: base * cm * 2.0, critLv: 2 };
      return { dmg: base * cm, critLv: 1 };
    }
    if (this.roll() < c) return { dmg: base * cm, critLv: 1 };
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
      if (segmentDistance2(sq.x,sq.y,eb.x-eb.vx*freeze*dt,eb.y-eb.vy*freeze*dt,eb.x,eb.y)<(eb.size+20)**2) {
        sq.takeDamage(eb.dmg, false, this, eb.pct || 0, eb.src);
        this.enemyBullets.splice(i, 1);
      }
    }
  }

  _updateHazards(dt) {
    const sq = this.squad;
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const hz = this.hazards[i];
      if(hz.well)pullWell(this,hz,dt);
      hz.t -= dt;
      if (hz.t <= 0) {
        if(hz.lead)this.audio.fieldStrike?.(hz.sector);
        if (hz.kind === 'beam') {
          const ux = hz.x2 - hz.x1, uy = hz.y2 - hz.y1;
          if(hz.sector!==undefined){
            const len=Math.hypot(ux,uy)||1;
            this.beams.push({x:hz.x1,y:hz.y1,dx:ux/len,dy:uy/len,len,width:14,
              rgb:[1,.14,.23],coreRgb:[1,.94,.8],life:.146,maxLife:.146,rings:0});
          }
          const t = clamp(((sq.x - hz.x1) * ux + (sq.y - hz.y1) * uy) / (ux * ux + uy * uy || 1), 0, 1);
          const px = hz.x1 + ux * t, py = hz.y1 + uy * t;
          if (Math.hypot(sq.x - px, sq.y - py) < 26) {
            sq.takeDamage(hz.dmg, true, this, hz.pct || 0, hz.src);
          }
        } else {
          this.spawnRing(hz.x, hz.y, hz.r, hz.acid ? [0.85, 0.3, 1.0] : [1.0, 0.25, 0.35], 0.45);
          if (dist2(sq.x, sq.y, hz.x, hz.y) <= (hz.r + 18) ** 2) {
            sq.takeDamage(hz.dmg, true, this, hz.pct || 0, hz.src);
          }
        }
        this.hazards.splice(i, 1);
      }
    }
  }

  _updateParticles(dt) {
    // A busy volley can retire hundreds of particles at once. Compact in
    // one pass and reuse their storage, including across quality changes.
    this.particleLimit=PARTICLE_LIMITS[this.renderer.qualityLevel??2];
    let write=0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0 || write>=this.particleLimit) { this.sparkPool.push(p); continue; }
      this.particles[write++]=p;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(0, p.z + p.vz * dt);
      p.vz -= 420 * dt;
    }
    this.particles.length=write;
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
    const impulse=recoilOffset(this);
    const rumble=this.reducedMotion?0:this.shake;
    const sx=impulse*(this.trigger?.kickX||0)+rumble*Math.sin(this.time*69);
    const sy=impulse+rumble*Math.cos(this.time*82)*.92;
    this.renderer.updateCamera(this.squad.x, sx, sy,!!this.range);
  }

  _checkAchievements() {
    for (const a of ACHIEVEMENTS) {
      if (this.save.ach[a.id]) continue;
      if (a.check(this)) {
        this.save.ach[a.id] = true;
        this.save.medals += a.reward;
        this.writeSave();
        this.audio.achievement();
        this.ui.toast('ACHIEVEMENT UNLOCKED', a.name, `+${a.reward} medals`);
      }
    }
  }

  medalsEarned() {
    const bounty = 1 + (this.save.up.bounty || 0) * 0.15;
    const ascMult = Math.pow(1.5, this.save.asc.asc_medals || 0);
    // Wave & boss milestone-driven payout (logarithmic coin bonus so 1,800-enemy waves don't flood medals)
    const coinBonus = Math.floor(Math.log2(1 + this.totalCoins / 500) * 4);
    const completed=Math.max(0,this.run.cleared-this.runStartWave+1);
    // Only pay for progress made since deployment. A restored checkpoint
    // is never itself a clear, even if the player loses on the first wave.
    const waveBonus=completed*4;
    const base=coinBonus + waveBonus + this.bossKills*10;
    if(!completed && !this.bossKills && (this.run.retired || !this.kills))return 0;
    return Math.max(3, Math.round(base * bounty * ascMult * heatBonus(this.run.heat)));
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

  gameOver() { this.finishRun(false); }

  retire() {
    if(this.state!=='paused')return;
    this.run.retired=true;
    this.finishRun(false);
  }

  finishRun(won=false) {
    if (this.range) return this.leaveRange();
    if(this.run.paid || this.state==='menu')return;
    this.run.paid=true;
    this.run.won=won;
    this.state='over';
    const earned=this.medalsEarned()+this.run.rewards;
    this.save.medals+=earned;
    bankKills(this);
    if(!this.run.mission && this.score>this.save.bestScore)this.save.bestScore=this.score;
    this.writeSave();
    if(won)this.audio.achievement();
    else if (!this.run.retired) this.audio.gameOver();
    this.ui.showGameOver(earned);
  }

  overrun() {
    if(this.state!=='victory'||this.run.paid)return;
    this.run.overrun=true;
    this.state='playing';
    this.ui.syncOverlays();
    this.showBanner('OVERRUN','THE HORDE CONTINUES','#ffc14e');
  }

  render(input) {
    const r = this.renderer;
    if(this.run?.split || this.run?.shift?.moving)r.bank=focusBank(this.squad.x);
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
      drawCharge(this, r);
      for (const bm of this.beams) {
        const a = clamp(bm.life / bm.maxLife, 0, 1);
        if (bm.kind && r.energy) {
          drawRay(this, r, bm, a);
          continue;
        }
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
        drawRound(r, b, dx, dy);
      }

      // The luminous wake is in the scene. Overlay draws the core last so
      // incoming fire is visible even through a large overdriven formation.
      for (const eb of this.enemyBullets) {
        r.pushGlow(eb.x, eb.y, 18, eb.size * 2.65, eb.rgb[0], eb.rgb[1], eb.rgb[2], .84);
        if (eb.y>0 && r.qualityLevel>0) r.pushStreak(eb.x-eb.vx*.05,eb.y-eb.vy*.05,18,
          eb.vx,eb.vy,0,eb.size*.94,16,1,.034,.072,.84);
      }

      for(const mark of this.hazards) if(mark.sector!==undefined)drawSectorStrike(r,mark,this.time);
      if(this.run.flank)drawFlank(r,this.run.flank,this.time);
      const relay=this.run.link;
      if(relay && relay.t>0){
        const {x,y,radius,bonus}=relay;
        const [red,green,blue]=bonus.rgb;
        r.pushRing(x,y,radius*1.14,red,green,blue,.9);
        r.pushRing(x,y,radius*(1+Math.sin(this.time*5)*.08),red,green,blue,.46);
        r.pushMesh('diamond',x,y,20+Math.sin(this.time*3)*5,17,26,17,this.time*3,red,green,blue,1,2.35);
        r.pushGlow(x,y,28,34,red,green,blue,.52);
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
        const fade = clamp(p.life / p.maxLife, 0, 1);
        if ((p.vx || p.vy) && r.qualityLevel > 0) {
          const v = Math.hypot(p.vx,p.vy,p.vz);
          r.pushStreak(p.x,p.y,p.z,p.vx,p.vy,p.vz,Math.max(1.6,p.size*.41),clamp(v*.053,4,19),
            p.r,p.g,p.b,fade);
        } else r.pushGlow(p.x, p.y, p.z, p.size, p.r, p.g, p.b, fade * .76);
      }
    }

    r.render();
    this.overlay.draw(this, input);
    this.ui.updateHud(this);
  }
}
