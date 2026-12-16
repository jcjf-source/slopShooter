import { fmtNum, toRoman } from './utils.js';

// 9 Rarity Tiers (Common -> Singularity)
// Extra barrel streams cap. Each +1 multi fires 2 more bullets, but total volley damage only
// grows by MULTI_STEP per level (see multiShotDamage) so multi-shot can't explode DPS.
export const MAX_MULTI = 6;
export const MULTI_STEP = 0.6;
export const PRISM_GATE_MULT = 1.7;
export function multiShotStreams(multi) {
  return 1 + MULTI_STEP * Math.max(0, multi);
}

export const RARITIES = [
  { id: 'common', name: 'Common', color: '#eef3fa', rgb: [0.93, 0.95, 0.98], mult: 1.0, width: 1.0, len: 1.0, glow: 0.9 },
  { id: 'uncommon', name: 'Uncommon', color: '#34e070', rgb: [0.20, 0.88, 0.44], mult: 1.25, width: 1.08, len: 1.06, glow: 1.05 },
  { id: 'rare', name: 'Rare', color: '#2ca4ff', rgb: [0.17, 0.64, 1.0], mult: 1.55, width: 1.18, len: 1.14, glow: 1.2 },
  { id: 'epic', name: 'Epic', color: '#b44dff', rgb: [0.71, 0.30, 1.0], mult: 2.0, width: 1.32, len: 1.24, glow: 1.4 },
  { id: 'legendary', name: 'Legendary', color: '#ffd23f', rgb: [1.0, 0.82, 0.25], mult: 2.7, width: 1.48, len: 1.36, glow: 1.65 },
  { id: 'mythic', name: 'Mythic', color: '#ff3b7a', rgb: [1.0, 0.23, 0.48], mult: 3.7, width: 1.64, len: 1.48, glow: 1.9 },
  { id: 'fabled', name: 'Fabled', color: '#ff2424', rgb: [1.0, 0.14, 0.14], aura: [1.0, 0.34, 0.16], glowEffect: true, mult: 5.2, width: 1.82, len: 1.62, glow: 2.2 },
  { id: 'cosmic', name: 'Cosmic', color: '#a23bff', rgb: [0.64, 0.23, 1.0], aura: [0.85, 0.48, 1.0], glowEffect: true, mult: 7.4, width: 2.0, len: 1.76, glow: 2.5 },
  { id: 'singularity', name: 'Singularity', color: '#dce6f2', rgb: [0.08, 0.09, 0.12], aura: [0.88, 0.94, 1.0], glowEffect: true, darkCore: true, mult: 11.0, width: 2.22, len: 1.92, glow: 2.9 },
];

export function rollRarity(wave, minIdx = 0, bonusLuck = 0, random = Math.random) {
  const w = Math.max(0, wave - 1);
  const weights = [
    Math.max(6, 92 - w * 1.6),                                            // 0: Common (white)
    42 + Math.min(28, w * 0.6),                                           // 1: Uncommon (green)
    w >= 1 ? 20 + Math.min(36, w * 0.8) : 0,                              // 2: Rare (blue)
    w >= 2 ? 10 + Math.min(32, w * 0.55) : 0,                             // 3: Epic (purple)
    w >= 4 ? 4 + Math.min(26, w * 0.35 + bonusLuck) : 0,                  // 4: Legendary (gold)
    w >= 9 ? 1.8 + Math.min(20, (w - 9) * 0.24 + bonusLuck * 0.6) : 0,    // 5: Mythic (crimson-pink)
    w >= 18 ? 1.0 + Math.min(16, (w - 18) * 0.18 + bonusLuck * 0.45) : 0, // 6: Fabled (glowing red)
    w >= 32 ? 0.6 + Math.min(12, (w - 32) * 0.14 + bonusLuck * 0.3) : 0,  // 7: Cosmic (glowing purple)
    w >= 60 ? 0.25 + Math.min(8, (w - 60) * 0.08 + bonusLuck * 0.2) : 0,  // 8: Singularity (black & silver glowing)
  ];
  let total = 0;
  for (let i = minIdx; i < weights.length; i++) total += weights[i];
  let r = random() * total;
  for (let i = minIdx; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return minIdx;
}

// 6 Weapons with balanced DPS parity, distinct roles & Build Synergies / Anti-Synergies
// Each weapon amplifies its `bestStats` and suffers a real penalty when stacking its `nerfStats`.
export const WEAPONS = [
  {
    id: 'rifle', name: 'Pulse Rifle', color: '#3ff6ff', rgb: [0.25, 0.96, 1.0],
    action: 'Triple pulse', benefit: 'Third pulse gets +25% crit and an extra pierce.',
    cost: 'Armour resists normal hits. Extra rate hurts accuracy.',
    rate: 2.75, dmg: 17.6, speed: 1020, life: 1.05, spread: 0.022, pellets: 1, pierce: 2, blast: 0,
    bestStats: ['crit', 'crit_dmg'], nerfStats: ['rof'],
    buildHint: '★ CRIT · ⚠ -ROF',
    perkNames: ['+1 Pierce', '+20% Fire Rate', 'Ricochet', 'Twin-Arc Bounce', 'Singularity Bolts'],
  },
  {
    id: 'machinegun', name: 'Gatling Storm', color: '#ffd23f', rgb: [1.0, 0.82, 0.25],
    action: 'Spin up', benefit: 'Hold one lane to double your rate of fire.',
    cost: 'Dashing or changing lanes costs spin. Weak against armour.',
    rate: 5.2, dmg: 7.36, speed: 940, life: 0.9, spread: 0.055, pellets: 1, pierce: 0, blast: 0,
    bestStats: ['dmg', 'crit'], nerfStats: ['rof'],
    buildHint: '★ DMG/CRIT · ⚠ -ROF',
    perkNames: ['+1 Pierce', '+20% Fire Rate', 'Cryo Rounds', 'Shredder Flurry', 'Absolute Zero'],
  },
  {
    id: 'shotgun', name: 'Scatter Cannon', color: '#ff7b2e', rgb: [1.0, 0.48, 0.18],
    action: 'Close quarters', benefit: 'Up close, deal 65% more damage and stop Brute charges.',
    cost: 'The wide fan loses damage at long range.',
    rate: 1.2, dmg: 8.9, speed: 820, life: 0.72, spread: 0.16, pellets: 6, pierce: 1, blast: 0,
    bestStats: ['dmg', 'triple'], nerfStats: ['crit', 'crit_dmg'],
    buildHint: '★ DMG/MULTI · ⚠ -CRIT',
    perkNames: ['+1 Pierce', '+20% Fire Rate', 'Heavy Buckshot (+2)', 'Dragon Breath', 'Supernova Shells'],
  },
  {
    id: 'sniper', name: 'Hyper Railgun', color: '#d066ff', rgb: [0.82, 0.4, 1.0],
    action: 'Capacitor', benefit: 'Pierce 5 targets or more. Deal +55% to heavy armour.',
    cost: 'A narrow line and a charge delay punish missed shots.',
    rate: 1.15, dmg: 38.4, speed: 1550, life: 1.25, spread: 0.04, pellets: 1, pierce: 4, blast: 24,
    bestStats: ['rof', 'crit_dmg'], nerfStats: ['dmg'],
    buildHint: '★ ROF/CRIT · ⚠ -DMG',
    perkNames: ['+2 Pierce', '+20% Fire Rate', 'Infinite Rail', 'Plasma Shock', 'Dimensional Pierce'],
  },
  {
    id: 'rocket', name: 'Cluster Pods', color: '#ff3868', rgb: [1.0, 0.22, 0.41],
    action: 'Twin salvo', benefit: 'Two arcing launches spread blasts through dense packs.',
    cost: 'Long travel time. Shields absorb much of the blast.',
    rate: 0.92, dmg: 48.0, speed: 750, life: 1.35, spread: 0.045, pellets: 1, pierce: 0, blast: 78,
    bestStats: ['dmg', 'rof'], nerfStats: ['crit', 'crit_dmg'],
    buildHint: '★ DMG/ROF · ⚠ -CRIT',
    perkNames: ['+25% Blast', '+20% Fire Rate', 'Cluster Bombs', 'Napalm Core', 'Thermobaric'],
  },
  {
    id: 'laser', name: 'Prism Beam', color: '#3dff9a', rgb: [0.24, 1.0, 0.6],
    action: 'Focus', benefit: 'Steady aim hits 1.7× power. Melts shields, +70% gate charge.',
    cost: 'Turning drains focus. Heavy armour reflects the beam.',
    rate: 3.4, dmg: 13.2, speed: 1750, life: 0.9, spread: 0.012, pellets: 1, pierce: 4, blast: 0,
    bestStats: ['rof', 'crit_dmg'], nerfStats: ['dmg'],
    buildHint: '★ ROF/CDMG · ⚠ -DMG',
    perkNames: ['+2 Pierce', '+20% Fire Rate', 'Chain Arc', 'Prism Split', 'Gamma Overload'],
  },
];

export const WEAPON_MAP = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

// Computes effective weapon stat multipliers factoring in each weapon's Build Synergy & Anti-Synergy.
// Anti-synergy penalties apply ONLY to in-run excess above permanent Armory/Ascension base stats
// so buying permanent Armory upgrades NEVER nerfs your weapons!
export function computeWeaponProfile(w, stats) {
  const baseDmg = stats.baseDamage || 1;
  const baseRof = stats.baseFireRate || 1;
  const baseCrit = stats.baseCrit || 0.08;
  const baseCdmg = stats.baseCritMult || 2.0;

  const dmgB = Math.max(0, stats.damage - 1);
  const rofB = Math.max(0, stats.fireRate - 1);
  const critB = Math.max(0, stats.crit - 0.08);
  const cdmgB = Math.max(0, stats.critMult - 2.0);
  const multiB = Math.max(0, stats.multi);

  const runDmg = Math.max(0, stats.damage - baseDmg);
  const runRof = Math.max(0, stats.fireRate - baseRof);
  const runCrit = Math.max(0, stats.crit - baseCrit);
  const runCdmg = Math.max(0, stats.critMult - baseCdmg);

  let effDmg = stats.damage;
  let effRof = stats.fireRate;
  let effCrit = stats.crit;
  let effCritMult = stats.critMult;
  let spreadMult = 1.0;

  switch (w.id) {
    case 'rifle':
      // Pulse Rifle: ★ Crit & Crit Dmg (1.75x) | ⚠ In-run Fire Rate destabilizes damage
      effCrit = 0.08 + critB * 1.75;
      effCritMult = 2.0 + cdmgB * 1.8;
      if (runRof > 0) {
        effRof = baseRof + runRof * 0.25;
        effDmg *= Math.max(0.64, 1 / (1 + 0.65 * runRof/baseRof));
        spreadMult = 1 + Math.min(1.6, runRof * 0.65);
      }
      break;

    case 'machinegun':
      // Gatling Storm: ★ Damage (1.75x) & Crit (1.6x) | ⚠ In-run Fire Rate overheats barrels
      effDmg = 1 + dmgB * 1.75;
      effCrit = 0.08 + critB * 1.6;
      if (runRof > 0) {
        effRof = baseRof + runRof * 0.22;
        effDmg *= Math.max(0.61, 1 / (1 + 0.7 * runRof/baseRof));
        spreadMult = 1 + Math.min(1.8, runRof * 0.75);
      }
      break;

    case 'shotgun':
      // Scatter Cannon: ★ Damage (1.65x) & Multi-Shot | ⚠ In-run Crit shatters pellets
      effDmg = (1 + dmgB * 1.65) * (1 + multiB * 0.24);
      if (runCrit > 0 || runCdmg > 0) {
        effCrit = baseCrit + runCrit * 0.15;
        effDmg *= Math.max(0.65, 1 / (1 + runCrit * 1.2 + runCdmg * 0.24));
      }
      break;

    case 'sniper':
      // Hyper Railgun: ★ Fire Rate (2.2x) & Crit Dmg (1.55x) | ⚠ In-run Damage slows RoF
      effRof = 1 + rofB * 2.2;
      effCritMult = 2.0 + cdmgB * 1.55;
      if (runDmg > 0) {
        effDmg = baseDmg + runDmg * 0.2;
        effRof *= Math.max(0.66, 1 / (1 + 0.58 * runDmg/baseDmg));
      }
      break;

    case 'rocket':
      // Cluster Pods: ★ Damage (1.8x) & Fire Rate (1.4x) | ⚠ In-run Crit destabilizes warheads
      effDmg = 1 + dmgB * 1.8;
      effRof = 1 + rofB * 1.4;
      if (runCrit > 0 || runCdmg > 0) {
        effCrit = baseCrit + runCrit * 0.12;
        effDmg *= Math.max(0.62, 1 / (1 + runCrit * 1.1 + runCdmg * 0.21));
      }
      break;

    case 'laser':
      // Prism Beam: ★ Fire Rate (1.85x) & Crit Dmg (1.8x) | ⚠ In-run Damage overfluxes lens
      effRof = 1 + rofB * 1.85;
      effCritMult = 2.0 + cdmgB * 1.8;
      if (runDmg > 0) {
        effDmg = baseDmg + runDmg * 0.22;
        effRof *= Math.max(0.64, 1 / (1 + 0.62 * runDmg/baseDmg));
      }
      break;
  }

  return { effDmg, effRof, effCrit, effCritMult, spreadMult };
}

// Returns 'best' | 'nerf' | null for a gate/stat id against a weapon
export function getStatSynergy(weaponId, gateOrPerkStat) {
  const w = WEAPON_MAP[weaponId];
  if (!w) return null;
  if (w.bestStats && w.bestStats.includes(gateOrPerkStat)) return 'best';
  if (w.nerfStats && w.nerfStats.includes(gateOrPerkStat)) return 'nerf';
  return null;
}

// Rock-Paper-Scissors Weapon vs Enemy Defense Matchups
// Gives every weapon distinct advantages & drawbacks against Armor, Shields, and Evasive Swarms.
export function getWeaponMatchup(weaponId, target, critLv = 0) {
  const def = target && target.def ? target.def : target;
  const isArmored = !!(def && (def.armor === 'heavy' || (target && target.affix && target.affix.id === 'armored')));
  const isShielded = !!(def && def.shielded);
  const isEvasive = !!(def && (def.evasive || def.splits));

  if (isArmored) {
    if (weaponId === 'sniper') return { mult: 1.55, tag: 'armor_pierce' };
    if (weaponId === 'rocket') return { mult: 1.30, tag: 'armor_pierce' };
    if (weaponId === 'laser') return { mult: 0.72, tag: 'armor_res' };
    if (weaponId === 'machinegun') return { mult: 0.55, tag: 'armor_res' };
    if (weaponId === 'shotgun') return { mult: 0.78, tag: 'armor_res' };
    if (weaponId === 'rifle') return critLv > 0 ? { mult: 1.05, tag: 'armor_pierce' } : { mult: 0.68, tag: 'armor_res' };
  }
  if (isShielded) {
    if (weaponId === 'laser') return { mult: 1.50, tag: 'shield_melt' };
    if (weaponId === 'rifle') return { mult: 1.25, tag: 'shield_melt' };
    if (weaponId === 'rocket') return { mult: 0.72, tag: 'shield_res' };
    if (weaponId === 'shotgun') return { mult: 0.88, tag: 'shield_res' };
  }
  if (isEvasive) {
    if (weaponId === 'shotgun') return { mult: 1.40, tag: 'swarm_shred' };
    if (weaponId === 'machinegun') return { mult: 1.28, tag: 'swarm_shred' };
    if (weaponId === 'laser') return { mult: 1.18, tag: 'swarm_shred' };
    if (weaponId === 'rocket') return { mult: 0.78, tag: 'normal' };
  }
  return { mult: 1.0, tag: 'normal' };
}

// Zero-Brick Weapon Swap: gently remaps conflicting nerf stacks into the new weapon's synergy stats
// so counter-picking a Weapon Gate on the right lane never bricks your build!
export function remapStatsForWeapon(stats, oldWeaponId, newWeaponId) {
  if (!stats || oldWeaponId === newWeaponId) return;
  const newW = WEAPON_MAP[newWeaponId];
  if (!newW || !newW.nerfStats) return;

  // Convert a share of in-run investment in base-relative units. Multiplying
  // the entire existing stat made repeated A -> B -> A swaps grow unbounded.
  const dmg=stats.baseDamage||1, rate=stats.baseFireRate||1;
  const crit=stats.baseCrit||.08, cm=stats.baseCritMult||2;
  if(newW.nerfStats.includes('rof')) {
    const moved=Math.max(0,stats.fireRate-rate)*.72;
    stats.fireRate-=moved;
    if(newW.bestStats.includes('dmg'))stats.damage+=dmg*.77*moved/rate;
    else {
      stats.crit=Math.min(10,stats.crit+.24*moved/rate);
      stats.critMult+=.57*moved/rate;
    }
  }
  if(newW.nerfStats.includes('dmg')) {
    const moved=Math.max(0,stats.damage-dmg)*.72;
    stats.damage-=moved;
    stats.fireRate+=.72*rate*moved/dmg;
  }
  if(newW.nerfStats.includes('crit')) {
    const moved=Math.max(0,stats.crit-crit)*.68;
    stats.crit-=moved;
    stats.damage+=1.25*dmg*moved;
  }
  if(newW.nerfStats.includes('crit_dmg')) {
    const moved=Math.max(0,stats.critMult-cm)*.65;
    stats.critMult-=moved;
    stats.damage+=.35*dmg*moved;
  }
}

// Telegraphed Wave Archetypes (with counter-pick Weapon Gates on the Right Lane)
export const WAVE_ARCHETYPES = [
  {
    id: 'armored', name: 'ARMOURED PHALANX', color: '#ff952b', minWave: 3,
    hint: 'HEAVY ARMOUR · COUNTER: RAILGUN / ROCKETS',
    counters: ['sniper', 'rocket'],
    weights: { tank: 42, brute: 26, zombie: 28, runner: 8, shooter: 6, splitter: 4, sniper: 4, summoner: 4 },
  },
  {
    id: 'swarm', name: 'STALKER SWARM', color: '#ff3868', minWave: 2,
    hint: 'FAST SWARM · COUNTER: SHOTGUN / GATLING',
    counters: ['shotgun', 'machinegun'],
    weights: { runner: 48, splitter: 24, zombie: 30, tank: 6, shooter: 6, brute: 4, sniper: 4, summoner: 4 },
  },
  {
    id: 'battery', name: 'ENERGY BATTERY', color: '#3dff9a', minWave: 4,
    hint: 'SHIELDED RANGED · COUNTER: PRISM BEAM / RIFLE',
    counters: ['laser', 'rifle'],
    weights: { shooter: 36, sniper: 28, summoner: 18, zombie: 22, runner: 10, tank: 6, splitter: 6, brute: 4 },
  },
];

export function weaponPerks(weapon, rarIdx) {
  const out = [];
  for (let i = 1; i <= Math.min(rarIdx, weapon.perkNames.length); i++) {
    out.push(weapon.perkNames[i - 1]);
  }
  return out;
}

// Visual Squad Tier Compression (base-10 steps up to 10^12+)
export const TIERS = [
  { w: 1, name: 'Trooper', scale: 1.0, color: [0.93, 0.82, 0.63] },
  { w: 10, name: 'Sergeant', scale: 1.25, color: [0.18, 0.78, 0.92] },
  { w: 100, name: 'Champion', scale: 1.55, color: [0.96, 0.78, 0.22] },
  { w: 1000, name: 'Titan', scale: 1.9, color: [0.96, 0.44, 0.18] },
  { w: 10000, name: 'Colossus', scale: 2.3, color: [0.76, 0.34, 0.96] },
  { w: 100000, name: 'Avatar', scale: 2.7, color: [0.95, 0.22, 0.46] },
  { w: 1000000, name: 'Overlord', scale: 3.1, color: [0.25, 0.92, 0.86] },
  { w: 10000000, name: 'Singularity', scale: 3.5, color: [0.98, 0.96, 1.0] },
];

// 8 Enemy Types (1,800-enemy slow-marching hordes: mowable on Wave 1 without needing a lucky Nuke, ramping hard by Wave 5)
export const ENEMY_TYPES = {
  zombie: {
    name: 'Shambler', hp: 20, speed: 45, dmg: 16, radius: 13, score: 10, coins: 0.13,
    mesh: 'knight', color: [0.68, 0.12, 0.14], scale: [19, 27, 19], minWave: 1,
  },
  runner: {
    name: 'Stalker', hp: 16, speed: 71, dmg: 15, radius: 11, score: 15, coins: 0.17,
    mesh: 'knight', color: [0.82, 0.18, 0.24], scale: [17, 23, 17], minWave: 2, zigzag: true, evasive: true,
  },
  tank: {
    name: 'Juggernaut', hp: 150, speed: 30, dmg: 30, radius: 22, score: 50, coins: 0.50,
    mesh: 'boss_knight', color: [0.74, 0.11, 0.12], scale: [30, 44, 30], minWave: 3, kbResist: 0.8, armor: 'heavy',
  },
  shooter: {
    name: 'Plasma Drone', hp: 42, speed: 37, dmg: 18, radius: 14, score: 30, coins: 0.30,
    mesh: 'enemy_drone', color: [0.46, 0.24, 0.72], scale: [24, 28, 24], minWave: 4, ranged: 330, shielded: true,
  },
  splitter: {
    name: 'Mitosis Pod', hp: 80, speed: 36, dmg: 18, radius: 18, score: 38, coins: 0.38,
    mesh: 'enemy_pod', color: [0.62, 0.20, 0.74], scale: [25, 32, 25], minWave: 5, splits: 3,
  },
  brute: {
    name: 'Cyber-Brute', hp: 440, speed: 34, dmg: 38, radius: 26, score: 120, coins: 1.10,
    mesh: 'boss_knight', color: [0.78, 0.10, 0.14], scale: [38, 56, 38], minWave: 6, elite: true, armor: 'heavy',
  },
  sniper: {
    name: 'Laser Walker', hp: 58, speed: 31, dmg: 28, radius: 14, score: 50, coins: 0.48,
    mesh: 'enemy_drone', color: [0.28, 0.22, 0.72], scale: [25, 31, 25], minWave: 8, sniperRange: 440, shielded: true,
  },
  summoner: {
    name: 'Necro Core', hp: 320, speed: 26, dmg: 24, radius: 22, score: 95, coins: 0.90,
    mesh: 'enemy_summoner', color: [0.54, 0.18, 0.72], scale: [34, 48, 34], minWave: 12, summoner: true, elite: true, shielded: true,
  },
  colossus: {
    name: 'Siege Colossus', hp: 3200, speed: 24, dmg: 28, radius: 60, score: 1200, coins: 14.0,
    mesh: 'enemy_colossus', color: [0.88, 0.24, 0.08], scale: [165, 255, 165], minWave: 2,
    elite: true, colossus: true, armor: 'heavy', kbResist: 0.98,
  },
};

// 6 Boss Archetypes + Boss Affixes
export const BOSS_TYPES = [
  { kind: 'behemoth', name: 'CRIMSON WARLORD', color: [0.78, 0.10, 0.12], bars: 3, attacks: ['slam', 'summon', 'charge'] },
  { kind: 'hive', name: 'AMETHYST MATRIARCH', color: [0.54, 0.18, 0.68], bars: 3, attacks: ['radial', 'brood', 'acid'] },
  { kind: 'warmachine', name: 'IRON JUGGERNAUT', color: [0.82, 0.34, 0.12], bars: 4, attacks: ['spiral', 'sweepLaser', 'missiles'] },
  { kind: 'reaper', name: 'DREAD KNIGHT', color: [0.36, 0.22, 0.68], bars: 4, attacks: ['blinkSlash', 'voidPull', 'radial'] },
  { kind: 'colossus', name: 'GOLDEN COLOSSUS', color: [0.92, 0.68, 0.18], bars: 5, attacks: ['pylons', 'solarRing', 'meteor'] },
  { kind: 'singularity', name: 'THE OVERLORD', color: [0.64, 0.12, 0.28], bars: 6, mega: true, attacks: ['spokes', 'vortex', 'spiral', 'summon'] },
];

export const BOSS_AFFIXES = [
  { id: 'overclocked', name: 'Overclocked', desc: '+30% Attack Speed', cdMult: 0.72, hpMult: 1.0, speedMult: 1.25 },
  { id: 'armored', name: 'Titanium Plated', desc: '+45% Max HP', cdMult: 1.0, hpMult: 1.45, speedMult: 0.95 },
  { id: 'cryo', name: 'Cryo-Core', desc: 'Chilling Projectiles', cdMult: 0.92, hpMult: 1.15, chill: true },
  { id: 'volatile', name: 'Volatile Reactor', desc: 'Extra Hazards', cdMult: 0.85, hpMult: 1.1, extraHazards: 2 },
  { id: 'void', name: 'Void-Touched', desc: 'Periodic Gravity Pulse', cdMult: 0.9, hpMult: 1.25, pull: true },
];

// Powerups
export const POWERUPS = [
  { id: 'rapid', name: 'OVERCLOCK', color: '#ffd23f', rgb: [1.0, 0.82, 0.25], dur: 5.6 },
  { id: 'shield', name: 'AEGIS SHIELD', color: '#3ff6ff', rgb: [0.25, 0.96, 1.0], dur: 3.7 },
  { id: 'freeze', name: 'CRYO LOCK', color: '#60b5ff', rgb: [0.38, 0.71, 1.0], dur: 4.5 },
  { id: 'overdrive', name: 'SURGE CELL', color: '#d066ff', rgb: [0.82, 0.4, 1.0], dur: 0 },
];

// Shoot-to-Upgrade Gate Categories
export const CAT_COLOR = {
  army: '#3dff9a',
  stat: '#3ff6ff',
  special: '#ffd23f',
  weapon: '#d066ff',
};

export const GATE_TYPES = [
  {
    id: 'add_small', cat: 'army', w: 22,
    label: (g, m, t = 0) => `+${fmtNum(Math.max(1, Math.round(2.5 * m)) + t * 2)} Soldiers`,
    apply: (g, m, t = 0) => g.squad.add(Math.max(1, Math.round(2.5 * m)) + t * 2),
  },
  {
    id: 'add_big', cat: 'army', w: 14,
    label: (g, m, t = 0) => `+${fmtNum(Math.max(2, Math.round(5 * m)) + t * 4)} Soldiers`,
    apply: (g, m, t = 0) => g.squad.add(Math.max(2, Math.round(5 * m)) + t * 4),
  },
  {
    id: 'mult_army', cat: 'army', w: 6, minWave: 2,
    label: (g, m, t = 0) => `×${Math.min(2.8, 1.18 + Math.min(0.45, 0.08 * m) + t * 0.08).toFixed(2)} Army`,
    apply: (g, m, t = 0) => g.squad.add(Math.max(1, Math.round(g.squad.count * Math.min(1.8, 0.18 + Math.min(0.45, 0.08 * m) + t * 0.08)))),
  },
  {
    id: 'dmg', cat: 'stat', w: 18,
    label: (g, m, t = 0) => `+${Math.round(Math.min(55, 12 * m)) + t * 10}% Damage`,
    apply: (g, m, t = 0) => {
      const pct = (Math.round(Math.min(55, 12 * m)) + t * 10) / 100;
      g.stats.damage = Math.min(1e120, g.stats.damage + (g.stats.baseDamage || 1) * pct);
    },
  },
  {
    id: 'rof', cat: 'stat', w: 16,
    label: (g, m, t = 0) => `+${Math.round(Math.min(45, 10 * m)) + t * 8}% Fire Rate`,
    apply: (g, m, t = 0) => {
      const pct = (Math.round(Math.min(45, 10 * m)) + t * 8) / 100;
      g.stats.fireRate = Math.min(1e60, g.stats.fireRate + (g.stats.baseFireRate || 1) * pct);
    },
  },
  {
    id: 'crit', cat: 'stat', w: 13,
    label: (g, m, t = 0) => `+${Math.round(Math.min(35, 6 * m)) + t * 5}% Crit Chance`,
    apply: (g, m, t = 0) => {
      const pct = (Math.round(Math.min(35, 6 * m)) + t * 5) / 100;
      g.stats.crit = Math.min(10, g.stats.crit + pct);
    },
  },
  {
    id: 'crit_dmg', cat: 'stat', w: 11,
    label: (g, m, t = 0) => `+${Math.round(Math.min(120, 22 * m)) + t * 20}% Crit Dmg`,
    apply: (g, m, t = 0) => {
      const pct = (Math.round(Math.min(120, 22 * m)) + t * 20) / 100;
      g.stats.critMult = Math.min(1e6, g.stats.critMult + pct);
    },
  },
  {
    id: 'speed', cat: 'stat', w: 9,
    label: (g, m, t = 0) => `+${Math.round(Math.min(30, 10 * m)) + t * 5}% Move Speed`,
    apply: (g, m, t = 0) => {
      const pct = (Math.round(Math.min(30, 10 * m)) + t * 5) / 100;
      g.stats.moveSpeed = Math.max(g.stats.moveSpeed, Math.min(2.6, g.stats.moveSpeed + pct));
    },
  },
  {
    id: 'armor', cat: 'stat', w: 9,
    label: (g, m, t = 0) => `+${Math.min(4, Math.max(1, Math.round(0.9 * m))) + t} Armour`,
    apply: (g, m, t = 0) => {
      const add = Math.min(4, Math.max(1, Math.round(0.9 * m))) + t;
      g.stats.armor = Math.max(g.stats.armor, Math.min(30, g.stats.armor + add));
    },
  },
  {
    id: 'mk', cat: 'special', w: 10,
    label: (g, m, t = 0) => `Weapon +${Math.min(2, Math.max(1, Math.round(0.75 * m))) + Math.floor(t / 2)} MK`,
    apply: (g, m, t = 0) => {
      g.weaponMk += Math.min(2, Math.max(1, Math.round(0.75 * m))) + Math.floor(t / 2);
    },
  },
  {
    id: 'triple', cat: 'special', w: 8,
    label: (g, m, t = 0) => (t === 0 && g.stats.multi < 1) ? 'Triple Shot!' : `+${1 + t} Extra Barrel${t > 0 ? 's' : ''}`,
    apply: (g, m, t = 0) => { g.stats.multi = Math.min(MAX_MULTI, g.stats.multi + 1 + t); },
  },
  {
    id: 'drone', cat: 'special', w: 7,
    label: (g, m, t = 0) => {
      const n = Math.min(3, Math.max(1, Math.round(m * 0.45))) + t;
      return `+${n} Orbital Drone${n > 1 ? 's' : ''}`;
    },
    apply: (g, m, t = 0) => {
      g.addDrones(Math.min(3, Math.max(1, Math.round(m * 0.45))) + t);
    },
  },
  ...WEAPONS.map((w) => ({ id: 'w_' + w.id, cat: 'weapon', w: 9, weapon: w.id })),
];

// 24 In-Run Roguelite Level-Up Draft Perks
export const LEVEL_PERKS = [
  { id: 'chain', name: 'Tesla Arc', icon: '⚡', color: '#3ff6ff', max: 6, desc: (l) => `Shots arc lightning to ${2 + l} nearby enemies (${35 + l * 15}% dmg).`, apply: (g) => { g.perks.chain++; } },
  { id: 'drones', name: 'Orbital Drones', icon: '🛸', color: '#3dff9a', max: 8, desc: () => `Deploy +2 autonomous laser drones orbiting your squad.`, apply: (g) => { g.addDrones(2); } },
  { id: 'homing', name: 'Micro-Missiles', icon: '🚀', color: '#ff7b2e', max: 6, desc: (l) => `Every ${Math.max(2, 6 - l)} volleys launch homing micro-missiles.`, apply: (g) => { g.perks.homing++; } },
  { id: 'vortex', name: 'Singularity Core', icon: '🌀', color: '#c45cff', max: 5, desc: () => `Crits have a chance to pull nearby enemies into a vortex.`, apply: (g) => { g.perks.vortex++; } },
  { id: 'supercrit', name: 'Overcrit Matrix', icon: '💥', color: '#ffd23f', max: 10, desc: () => `+15% Crit Chance & +45% Crit Damage. >100% Crit deals 4×/8×!`, apply: (g) => { g.stats.crit += 0.15; g.stats.critMult += 0.45; } },
  { id: 'overclock', name: 'Hyper-Barrel', icon: '🔥', color: '#ff3868', max: 10, desc: () => `+24% Fire Rate & +1 Weapon MK level.`, apply: (g) => { g.stats.fireRate += (g.stats.baseFireRate || 1) * 0.24; g.weaponMk += 1; } },
  { id: 'heavy', name: 'Depleted Cores', icon: '🔩', color: '#ff952b', max: 12, desc: () => `+35% Weapon Damage.`, apply: (g) => { g.stats.damage += (g.stats.baseDamage || 1) * 0.35; } },
  { id: 'ricochet', name: 'Ricochet Matrix', icon: '☄️', color: '#38b6ff', max: 5, desc: () => `All projectiles gain +1 bounce to nearby foes.`, apply: (g) => { g.perks.ricochet++; } },
  { id: 'cryo_nova', name: 'Frostbite Aura', icon: '❄️', color: '#60b5ff', max: 5, desc: () => `Periodically freeze nearby enemies & boost damage vs chilled +25%.`, apply: (g) => { g.perks.cryoNova++; } },
  { id: 'execute', name: 'Volatile Kills', icon: '☠️', color: '#ff3b7a', max: 6, desc: () => `Enemies explode on death for AoE damage.`, apply: (g) => { g.perks.explodeDeath++; } },
  { id: 'vamp', name: 'Nanite Siphon', icon: '🩸', color: '#3dff9a', max: 6, desc: (level=0) => `Gain a soldier every ${Math.max(12,42-5*(level+1))} kills.`, apply: (g) => { g.perks.vamp++; } },
  { id: 'od_master', name: 'Overdrive Core', icon: '⚡', color: '#d066ff', max: 5, desc: () => `Overdrive charges 35% faster & grants +50% Overdrive damage.`, apply: (g) => { g.perks.odMult += 0.5; g.stats.odCharge *= 1.35; } },
  { id: 'boss_slayer', name: 'Titan Bane', icon: '👑', color: '#ffd23f', max: 8, desc: () => `+35% Damage against Elites and Bosses.`, apply: (g) => { g.stats.bossDmg += 0.35; } },
  { id: 'greed', name: 'Quantum Salvage', icon: '🪙', color: '#ffd23f', max: 8, desc: () => `+30% Coins & +25% XP earned from all sources.`, apply: (g) => { g.stats.coinMult *= 1.3; g.stats.xpMult *= 1.25; } },
  { id: 'pierce_all', name: 'Rail Penetration', icon: '💠', color: '#c45cff', max: 5, desc: () => `All weapons gain +2 Pierce & less falloff.`, apply: (g) => { g.perks.pierce += 2; } },
  { id: 'multishot', name: 'Split Chamber', icon: '🔱', color: '#3ff6ff', max: 6, desc: () => `+1 Extra projectile stream for your entire squad.`, apply: (g) => { g.stats.multi = Math.min(MAX_MULTI, g.stats.multi + 1); } },
  { id: 'reinforce', name: 'Drop Pod', icon: '🪖', color: '#3dff9a', max: 10, desc: () => `Immediately deploy +25% Squad Soldiers (min +12).`, apply: (g) => { g.squad.add(Math.max(12, Math.round(g.squad.count * 0.25))); } },
  { id: 'burn', name: 'Plasma Burn', icon: '🔥', color: '#ff6a2b', max: 5, desc: () => `Hits ignite enemies for stacking thermal damage over time.`, apply: (g) => { g.perks.burn++; } },
  { id: 'armor_up', name: 'Reactive Plating', icon: '🛡️', color: '#38b6ff', max: 8, desc: () => `+3 Armour & +50% Squad Regen.`, apply: (g) => { g.stats.armor += 3; g.stats.regen *= 1.5; } },
  { id: 'gate_amp', name: 'Gate Resonance', icon: '🚪', color: '#d066ff', max: 5, desc: () => `Shootable Gates upgrade 40% faster and grant +20% bonus.`, apply: (g) => { g.stats.gatePower *= 1.2; g.stats.gateCharge *= 1.4; } },
  { id: 'blast_amp', name: 'Concussive Force', icon: '💣', color: '#ff4268', max: 6, desc: () => `+25% Explosion Radius & +35% Blast Damage.`, apply: (g) => { g.stats.blastMult *= 1.35; g.stats.blastRadius *= 1.25; } },
  { id: 'swift', name: 'Thruster Boots', icon: '👟', color: '#3ff6ff', max: 5, desc: () => `+18% Move Speed & +15% Projectile Velocity.`, apply: (g) => { g.stats.moveSpeed = Math.min(2.8, g.stats.moveSpeed + 0.18); g.stats.projSpeed *= 1.15; } },
  { id: 'lucky', name: 'Hyper-Luck', icon: '🍀', color: '#3dff9a', max: 6, desc: () => `Higher rarity Gates & +35% Power-Up drop rate.`, apply: (g) => { g.stats.luck += 4; g.stats.dropMult *= 1.35; } },
];

// 6 Cross-Perk Duo Synergies (auto-unlocked when both perks reach Lv 2+)
export const DUO_SYNERGIES = [
  { id: 'thermal_shatter', req: ['cryo_nova', 'burn'], name: 'Thermal Shatter', icon: '❄️🔥', desc: 'Burning chilled enemies shatter in a 2.2× AoE blast on death!' },
  { id: 'implosion_chain', req: ['vortex', 'execute'], name: 'Implosion Chain', icon: '🌀☠️', desc: 'Kills inside a Vortex expand it & trigger bonus chain-detonations!' },
  { id: 'arc_conduit', req: ['chain', 'ricochet'], name: 'Arc Conduit', icon: '⚡☄️', desc: 'Every Ricochet bounce unleashes a free Chain-Lightning jump!' },
  { id: 'carpet_barrage', req: ['homing', 'blast_amp'], name: 'Carpet Barrage', icon: '🚀💣', desc: 'Homing Micro-Missiles split into 3 cluster sub-munitions!' },
  { id: 'blood_frenzy', req: ['supercrit', 'vamp'], name: 'Blood Frenzy', icon: '💥🩸', desc: 'Hyper-crits have a 15% chance to recruit a trooper. One per enemy in Horde.' },
  { id: 'overclock_swarm', req: ['overclock', 'drones'], name: 'Overclocked Swarm', icon: '🔥🛸', desc: 'Orbital Drones fire 2× faster!' },
];

// Armory categories, in display order
export const UPGRADE_CATS = [
  { id: 'fire', name: 'Firepower' },
  { id: 'squad', name: 'Squad' },
  { id: 'tactics', name: 'Tactics' },
  { id: 'econ', name: 'Economy' },
];

// Permanent Armory Upgrades (Medals) — accessible Run 1 entry + steep strategic late curves
export const UPGRADES = [
  { id: 'reserves', cat: 'squad', icon: '🪖', name: 'Reserves', max: 50, cost: (L) => 14 + L * 20 + Math.floor(L * L * 4.5), desc: (L) => `+${L * 3} starting soldiers`, apply: (g, L) => { g.squad.add(L * 3); } },
  // Permanent damage is additive per level and capped, so Super/Hyper-Crit and big multipliers are earned in-run
  { id: 'damage', cat: 'fire', icon: '🎯', name: 'Hollow Points', max: 25, cost: (L) => Math.floor(16 * Math.pow(1.34, L)), desc: (L) => `+${Math.min(25, L) * 8}% weapon damage`, apply: (g, L) => { g.stats.damage *= 1 + Math.min(25, L) * 0.08; } },
  { id: 'rof', cat: 'fire', icon: '⚡', name: 'Drill Sergeant', max: 25, cost: (L) => Math.floor(32 * Math.pow(1.32, L)), desc: (L) => `+${Math.min(25, L) * 6}% base fire rate`, apply: (g, L) => { g.stats.fireRate *= 1 + Math.min(25, L) * 0.06; } },
  { id: 'crit', cat: 'fire', icon: '✴️', name: 'Marksmanship', max: 16, cost: (L) => 34 + L * 34 + L * L * 5, desc: (L) => `+${Math.min(16, L) * 3}% crit chance`, apply: (g, L) => { g.stats.crit += Math.min(16, L) * 0.03; } },
  { id: 'crit_mult', cat: 'fire', icon: '💥', name: 'Lethality Core', max: 20, cost: (L) => 38 + L * 38 + L * L * 6, desc: (L) => `+${Math.min(20, L) * 25}% crit multiplier`, apply: (g, L) => { g.stats.critMult += Math.min(20, L) * 0.25; } },
  { id: 'multi', cat: 'fire', icon: '🔱', name: 'Twin Link', max: 3, cost: (L) => Math.floor(220 * Math.pow(3.2, L)), desc: (L) => `+${L} starting barrel stream(s)`, apply: (g, L) => { g.stats.multi = Math.min(MAX_MULTI, g.stats.multi + Math.min(3, L)); } },
  { id: 'mk_start', cat: 'fire', icon: '🛠️', name: 'Armoury Forge', max: 20, cost: (L) => Math.floor(60 * Math.pow(1.38, L)), desc: (L) => `Start runs at Weapon MK ${toRoman(1 + Math.min(20, L))}`, apply: (g, L) => { g.weaponMk += Math.min(20, L); } },
  { id: 'armor', cat: 'squad', icon: '🛡️', name: 'Reactive Kevlar', max: 15, cost: (L) => 28 + L * 30 + L * L * 5, desc: (L) => `+${L} starting armour`, apply: (g, L) => { g.stats.armor += Math.min(15, L); } },
  { id: 'medic', cat: 'squad', icon: '➕', name: 'Field Medic', max: 30, cost: (L) => 14 + L * 24 + L * L * 4, desc: (L) => `+${L * 40}% squad regeneration`, apply: (g, L) => { g.stats.regen *= 1 + L * 0.4; } },
  { id: 'drones', cat: 'squad', icon: '🛸', name: 'Drone Hangar', max: 10, cost: (L) => Math.floor(110 * Math.pow(2.0, L)), desc: (L) => `Start with ${L} orbital laser drone(s)`, apply: (g, L) => { if (L > 0) g.addDrones(L); } },
  { id: 'rerolls', cat: 'tactics', icon: '🎲', name: 'Draft Reroll Chip', max: 3, cost: (L) => Math.floor(55 * Math.pow(2.4, L)), desc: (L) => `+${L} extra Level-Up Draft Reroll(s) per run`, apply: (g, L) => { g.draftRerolls = (g.draftRerolls || 2) + L; } },
  { id: 'overdrive', cat: 'tactics', icon: '🔋', name: 'Surge Capacitor', max: 20, cost: (L) => 38 + L * 38 + L * L * 6, desc: (L) => `+${L * 15}% Overdrive charge & power`, apply: (g, L) => { g.stats.odCharge *= 1 + L * 0.15; g.perks.odMult += L * 0.15; } },
  { id: 'coin_gain', cat: 'econ', icon: '🪙', name: 'Salvage Rig', max: 50, cost: (L) => Math.floor(36 * Math.pow(1.30, L)), desc: (L) => `+${L * 20}% coins earned`, apply: (g, L) => { g.stats.coinMult *= 1 + L * 0.2; } },
  { id: 'xp_gain', cat: 'econ', icon: '📡', name: 'Combat Telemetry', max: 50, cost: (L) => Math.floor(36 * Math.pow(1.30, L)), desc: (L) => `+${L * 20}% XP earned`, apply: (g, L) => { g.stats.xpMult *= 1 + L * 0.2; } },
  { id: 'bounty', cat: 'econ', icon: '🏅', name: 'Bounty Hunter', max: 50, cost: (L) => Math.floor(50 * Math.pow(1.34, L)), desc: (L) => `+${L * 15}% Medals earned`, apply: () => {} },
  { id: 'gate_amp', cat: 'tactics', icon: '🚪', name: 'Gate Amplifier', max: 40, cost: (L) => Math.floor(42 * Math.pow(1.32, L)), desc: (L) => `+${L * 12}% Gate bonus & charge speed`, apply: (g, L) => { g.stats.gatePower *= 1 + L * 0.12; g.stats.gateCharge *= 1 + L * 0.12; } },
  { id: 'fieldkit', cat: 'fire', icon: '🎁', name: 'Field Kit', max: 6, cost: (L) => Math.floor(140 * Math.pow(2.8, L)), desc: (L) => `Start with ${RARITIES[Math.min(RARITIES.length - 1, L)].name} weapon`, apply: (g, L) => { g.weaponRar = Math.max(g.weaponRar, Math.min(RARITIES.length - 1, L)); } },
  { id: 'boss_bane', cat: 'tactics', icon: '🏰', name: 'Siege Protocol', max: 50, cost: (L) => Math.floor(40 * Math.pow(1.30, L)), desc: (L) => `+${L * 15}% damage vs Bosses & Elites`, apply: (g, L) => { g.stats.bossDmg += L * 0.15; } },
];

// 8 Prestige Ascension Nodes (purchased with Ascension Cores)
export const ASCENSION_NODES = [
  // Prestige bonuses grow linearly and are capped so a few Cores can't multiply damage by thousands
  { id: 'asc_dmg', cat: 'asc', icon: '⚛️', name: 'Quantum Arsenal', max: 10, cost: (L) => 1 + L * 2, desc: (L) => `+${Math.min(10, L) * 25}% ALL Damage`, apply: (g, L) => { g.stats.damage *= 1 + Math.min(10, L) * 0.25; } },
  { id: 'asc_army', cat: 'asc', icon: '🧬', name: 'Cloning Vats', max: 10, cost: (L) => 2 + L * 3, desc: (L) => `+${Math.min(10, L) * 20}% Starting Squad & Recruit power`, apply: (g, L) => { const m = 1 + Math.min(10, L) * 0.2; if (L > 0) { const bonus = Math.round(g.squad.count * (m - 1)); if (bonus > 0) g.squad.add(bonus); g.stats.recruitMult *= m; } } },
  { id: 'asc_medals', cat: 'asc', icon: '💰', name: 'War Economy', max: 30, cost: (L) => 1 + L * 2, desc: (L) => `×${fmtNum(Math.pow(1.5, L))} Medals & Coins`, apply: (g, L) => { g.stats.coinMult *= Math.pow(1.5, L); } },
  { id: 'asc_mk', cat: 'asc', icon: '📐', name: 'Eternal Blueprint', max: 10, cost: (L) => 2 + L * 2, desc: (L) => `+${Math.min(10, L)} Starting Weapon MK`, apply: (g, L) => { g.weaponMk += Math.min(10, L); } },
  { id: 'asc_perks', cat: 'asc', icon: '🃏', name: 'Tactical Genius', max: 2, cost: (L) => 4 + L * 8, desc: (L) => `+${L} Extra Card Choice on Level Up`, apply: () => {} },
  { id: 'asc_cores', cat: 'asc', icon: '💠', name: 'Core Harvester', max: 20, cost: (L) => 3 + L * 4, desc: (L) => `+${L * 25}% Ascension Cores from Mega-Bosses & Ascend`, apply: () => {} },
  { id: 'asc_gate', cat: 'asc', icon: '🌀', name: 'Gate Overcharge', max: 25, cost: (L) => 2 + L * 3, desc: (L) => `Gates start +${L} upgrade tier(s) higher`, apply: (g, L) => { g.stats.gateStartTier += L; } },
  { id: 'asc_warp', cat: 'asc', icon: '🚀', name: 'Hyper-Warp Drive', max: 20, cost: (L) => 2 + L * 3, desc: (L) => `Sector Warp grants +${L * 35}% extra starting soldiers & MK`, apply: () => {} },
];

// 24 Achievements with progress tracking for locked Feats
export const ACHIEVEMENTS = [
  { id: 'kill_100', name: 'First Blood', desc: 'Eliminate 100 enemies', reward: 15, progress: (g) => [g.save.kills + g.kills - g.run.banked, 100], check: (g) => g.save.kills + g.kills - g.run.banked >= 100 },
  { id: 'kill_2500', name: 'Horde Breaker', desc: 'Eliminate 2,500 enemies', reward: 45, progress: (g) => [g.save.kills + g.kills - g.run.banked, 2500], check: (g) => g.save.kills + g.kills - g.run.banked >= 2500 },
  { id: 'kill_25000', name: 'Extinction Event', desc: 'Eliminate 25,000 enemies', reward: 150, progress: (g) => [g.save.kills + g.kills - g.run.banked, 25000], check: (g) => g.save.kills + g.kills - g.run.banked >= 25000 },
  { id: 'wave_5', name: 'Boss Challenger', desc: 'Reach Level 5', reward: 20, progress: (g) => [Math.max(g.save.bestWave, g.wave), 5], check: (g) => g.wave >= 5 },
  { id: 'wave_10', name: 'Sector Breaker', desc: 'Reach Level 10', reward: 35, progress: (g) => [Math.max(g.save.bestWave, g.wave), 10], check: (g) => g.wave >= 10 },
  { id: 'wave_20', name: 'Vanguard Elite', desc: 'Reach Level 20', reward: 60, progress: (g) => [Math.max(g.save.bestWave, g.wave), 20], check: (g) => g.wave >= 20 },
  { id: 'wave_25', name: 'Singularity Witness', desc: 'Reach Level 25', reward: 80, progress: (g) => [Math.max(g.save.bestWave, g.wave), 25], check: (g) => g.wave >= 25 },
  { id: 'wave_100', name: 'Centurion', desc: 'Reach Level 100', reward: 250, progress: (g) => [Math.max(g.save.bestWave, g.wave), 100], check: (g) => g.wave >= 100 },
  { id: 'wave_500', name: 'Endless Commander', desc: 'Reach Level 500', reward: 800, progress: (g) => [Math.max(g.save.bestWave, g.wave), 500], check: (g) => g.wave >= 500 },
  { id: 'wave_1000', name: 'Millennium Legend', desc: 'Reach Level 1,000', reward: 2500, progress: (g) => [Math.max(g.save.bestWave, g.wave), 1000], check: (g) => g.wave >= 1000 },
  { id: 'colossus_1', name: 'Titan Toppler', desc: 'Fell your first Siege Colossus', reward: 30, progress: (g) => [g.colossusKills || 0, 1], check: (g) => (g.colossusKills || 0) >= 1 },
  { id: 'gate_evo3', name: 'Overcharger', desc: 'Evolve a Gate to Tier 3+', reward: 25, progress: (g) => [g.maxGateTier || 0, 3], check: (g) => (g.maxGateTier || 0) >= 3 },
  { id: 'army_50', name: 'Platoon', desc: 'Command 50 soldiers at once', reward: 20, progress: (g) => [g.squad.count, 50], check: (g) => g.squad.count >= 50 },
  { id: 'army_500', name: 'Battalion', desc: 'Command 500 soldiers at once', reward: 60, progress: (g) => [g.squad.count, 500], check: (g) => g.squad.count >= 500 },
  { id: 'army_10k', name: 'Legion', desc: 'Command 10,000 soldiers at once', reward: 200, progress: (g) => [g.squad.count, 10000], check: (g) => g.squad.count >= 10000 },
  { id: 'combo_50', name: 'Unstoppable', desc: 'Reach a 50× kill combo', reward: 30, progress: (g) => [g.combo, 50], check: (g) => g.combo >= 50 },
  { id: 'combo_200', name: 'Godlike Flow', desc: 'Reach a 200× kill combo', reward: 90, progress: (g) => [g.combo, 200], check: (g) => g.combo >= 200 },
  { id: 'boss_1', name: 'Giant Slayer', desc: 'Defeat your first Boss', reward: 25, progress: (g) => [g.bossKills, 1], check: (g) => g.bossKills >= 1 },
  { id: 'boss_10', name: 'Titan Crusher', desc: 'Defeat 10 Bosses in one run', reward: 120, progress: (g) => [g.bossKills, 10], check: (g) => g.bossKills >= 10 },
  { id: 'leg_wep', name: 'Golden Arsenal', desc: 'Wield a Legendary+ weapon', reward: 40, progress: (g) => [g.weaponRar, 4], check: (g) => g.weaponRar >= 4 },
  { id: 'mythic_wep', name: 'Cosmic Forge', desc: 'Wield a Mythic+ weapon', reward: 120, progress: (g) => [g.weaponRar, 5], check: (g) => g.weaponRar >= 5 },
  { id: 'overdrive_1', name: 'Maximum Surge', desc: 'Activate Overdrive', reward: 20, progress: (g) => [g.overdrive > 0 ? 1 : 0, 1], check: (g) => g.overdrive > 0 },
  { id: 'ascend_1', name: 'Reborn in Neon', desc: 'Ascend for the first time', reward: 200, progress: (g) => [g.save.ascensions, 1], check: (g) => g.save.ascensions >= 1 },
  { id: 'runs_5', name: 'Veteran', desc: 'Complete 5 deployments', reward: 25, progress: (g) => [g.save.runs, 5], check: (g) => g.save.runs >= 5 },
];
