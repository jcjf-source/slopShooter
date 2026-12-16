import { clamp, mkScale } from './utils.js';
import { RARITIES } from './data.js';
import { MAX_GUNS } from './entities.js';

// Overlapping hits on a siege hull have diminishing returns. Resolve
// the integral over each incoming packet so ten hits at one instant do the
// same damage as one hit of their combined strength. Even a saturated hit
// always contributes. Counters and sustained burn bypass the hull. Direct
// hits and secondary blasts have separate budgets so splash cannot weaken
// the following direct hits.
export function siegeHit(target, damage, now, secondary=false) {
  if (damage <= 0) return 0;
  if (target.exposed) {
    if (target.def.colossus && (!target.breachAt || now>=target.breachAt)) {
      target.breachAt=now+.14;
      damage+=target.maxHp*.023;
    }
    return damage;
  }
  let ratio;
  if (target.def.specialist) ratio = (secondary ? .078 : .31) * (target.impactScale ?? 1);
  else if (target.def.colossus) {
    // Stronger plates on approach. The hull opens up when the titan
    // reaches its first firing position, giving room for a counterattack.
    ratio = target.y < -215 ? (secondary ? .003 : .016) : (secondary ? .015 : .081);
  } else ratio = secondary ? .007 : .052;
  const span = target.maxHp * ratio;
  const hits = secondary ? (target.area ??= {input:0,t:now}) : (target.contacts ??= {input:0,t:now});
  const arrival = hits.input * Math.exp((hits.t-now)*2.5);
  hits.input = arrival + damage;
  hits.t = now;
  return span * Math.log1p(damage / (span+arrival));
}

// A legacy checkpoint without a saved squad receives the base output of an
// unupgraded rifle formation at that sector. Permanent upgrades stay on top.
export function warpScale(w) {
  const size=8+Math.round(w*1.6 + w**.85*2.5);
  const guns=size<=MAX_GUNS ? size : MAX_GUNS*(size/MAX_GUNS)**.64;
  const rarity=RARITIES[Math.min(RARITIES.length-1,Math.floor(w/25))];
  const output=60*guns*mkScale(1+Math.floor((w-1)*.48))*rarity.mult;
  return Math.max(1,hordeHealth(w)*160/output);
}

// Horde only. Keep the scripted Operations, Daily and Range budgets intact.
// Smooth out the old 3.5x sector jumps. Early ranks accelerate sharply, then
// make room for the slower growth of weapon marks and merged formations.
export function hordeHealth(w) {
  const opening = [.80,2.1,4,8,15];
  if (w <= 5) return opening[Math.max(1,w)-1];
  return Math.min(1e230,
    15 * 2.35 ** Math.min(9,w-5)
    * 1.88 ** clamp(w-14,0,10)
    * 1.43 ** clamp(w-24,0,15)
    * 1.21 ** clamp(w-39,0,21)
    * 1.15 ** clamp(w-60,0,40)
    * 1.08 ** clamp(w-100,0,150)
    * 1.022 ** clamp(w-250,0,750)
    * 1.0055 ** clamp(w-1000,0,40000));
}

// Supply drops are a reward for taking a risk. The old elite rate generated
// dozens per wave, effectively permanent protection once Brutes appeared.
export function supplyChance(g, e) {
  if (!g.run.pressure) return (e.elite ? .076 : .0033) * g.stats.dropMult;
  if (e.def.colossus || g.run.time < g.run.pressure.nextDrop) return 0;
  return (e.elite ? .005 : .00115) * g.stats.dropMult;
}

// Each tier allows less sustained output per point of enemy health. Rank
// zero always uses the base curve, including when starting from a warp.
const outputPerHealth = [Infinity,470,180,72,28,11];

export const threatLabel=p=>p.rank+'/5'+'+'.repeat(p.streak);

export function adaptHorde(g, losses) {
  const { run, diff, wave } = g;
  if (run.mode !== 'horde' || run.mission) return;

  // Sample the sustainable build at wave boundaries. Never count a temporary
  // damage burst, reaction speed, or damage numbers inflated by overkill.
  const dps = clamp(g._buildDps()*4,120,1e230);
  const nominal = hordeHealth(wave);
  const p = run.pressure ??= {
    rank:0, next:wave + 3, changed:0, nextDrop:0,
    sample:dps, troops:g.squad.count, target:0, strength:0, stable:0, streak:0,
    // A badly depleted checkpoint can be weaker than the legacy fallback.
    // Give it two waves to rebuild, without changing or re-saving its stats.
    relief: g.warpSource==='snapshot' && wave===g.runStartWave
      ? clamp(1-dps/(90*nominal),0,.55) : 0,
  };
  p.changed = 0;
  p.extraChange = 0;
  if (losses != null) {
    const share = losses / Math.max(1,losses + g.squad.count);
    // A formation that replaces its losses and grows substantially is
    // winning too. Keep the final resistance tiers for clean waves only.
    const growth=g.squad.count/Math.max(1,p.troops);
    const thriving=p.rank<5 && growth>=1.18 && share<.23;
    p.stable += share<.04 || thriving ? 1 : share>.28 && growth<1.05 ? -2 : 0;
    // If a formation is collapsing mid-cycle, hold the extra health budget
    // until the next review. The underlying wave curve still advances.
    if (share>.28 && growth<.85) p.target=Math.min(p.target,p.strength);
  }
  p.troops=g.squad.count;
  const base = p.relief && wave < g.runStartWave+2
    ? nominal * (1-p.relief*(1-(wave-g.runStartWave)*.5)) : nominal;
  if (wave >= p.next) {
    const rank = p.rank, streak = p.streak;
    if (p.stable >= 2) p.rank = Math.min(5,rank + 1);
    else if (p.stable < 0) p.rank = Math.max(0,rank - 1);
    p.changed = p.rank-rank;
    // At the highest threat, three more nearly lossless waves allow a
    // further step. Cap the steps and back them off twice as quickly.
    if (p.rank < 5) p.streak = 0;
    else if (rank === 5 && p.stable === 3) p.streak = Math.min(3,p.streak+1);
    else p.streak = Math.max(0,p.streak-2);
    p.extraChange = p.streak - streak;
    p.stable = 0;
    p.next = wave + 3;
    // A three-wave delay and sublinear response leave a window for good loot
    // and keep an advantage for players who invested in the Armoury.
    const ratio = Math.min(dps,p.sample) * 2.5**p.streak / (base * outputPerHealth[p.rank]);
    p.target = base * Math.max(1,ratio)**.93;
  }
  p.sample = dps;
  // Ease into the new health target, and relax it on a costly wave.
  const lift = Math.min(p.target, Math.max(base,p.strength*2.85,Math.sqrt(p.strength)*Math.sqrt(p.target)));
  p.strength = Math.max(base,Math.min(lift,dps/11 * 2.5**p.streak));
  diff.hp = p.strength * (run.rules.has('siege') ? 1.45 : 1);
  // After the first guardian the marching ranks close the distance faster.
  // Leave projectile speeds and warning timers untouched for touch controls.
  diff.speed *= 1 + p.rank*.06 + clamp((wave-5)*.028,0,.24);
  diff.coin *= .75;

  // Secondary detonations must not scale without limit with enemy armour.
  diff.blastYield = Math.min(diff.hp*95,dps*.028);

  // Siege units need time to telegraph a salvo without forcing a fixed time
  // to kill. Armour penetration and Overdrive remain valuable counters.
  const siege = dps * Math.sqrt(g.stats.bossDmg) * (1 + Math.min(1.8,g.dronePower*.055));
  const sec = Math.min(4.2, .94 + wave*.19 + p.rank*.22);
  diff.colossusHp = clamp(3200*diff.hp, siege*sec, siege*(sec+1.95));
  diff.bossFloor = siege * (11 + p.rank*2);
  diff.bossCeiling = siege * (18 + p.rank*2.6);
}
