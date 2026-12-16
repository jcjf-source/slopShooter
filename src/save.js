import { LEVEL_PERKS, DUO_SYNERGIES, WEAPON_MAP, RARITIES, UPGRADES, ASCENSION_NODES, ACHIEVEMENTS, MAX_MULTI } from './data.js';
import { newArchive, cleanPlan, EVOLUTIONS, LIMITS } from './operations.js';
import { MAX_ARMY } from './entities.js';
import { clamp } from './utils.js';

export const WARP_SNAP_VERSION = 1;
export const MAX_DRONE_POWER = 72;
export const MULT_STATS = ['regen', 'odCharge', 'coinMult', 'xpMult', 'gatePower', 'gateCharge',
  'blastMult', 'blastRadius', 'projSpeed', 'dropMult', 'recruitMult'];
const perkDefs=[...LEVEL_PERKS,...EVOLUTIONS,...LIMITS];
const additive=['moveSpeed','armor','bossDmg','luck'];
const perkStats=['chain','homing','vortex','ricochet','cryoNova','explodeDeath','vamp','dashNova','pierce','burn'];
const finite=(n,max=Number.MAX_SAFE_INTEGER,min=0)=>Number.isFinite(n)?clamp(n,min,max):min;
const whole=(n,max,min=0)=>Math.floor(finite(n,max,min));

function levels(source,items,trim=true){
  const values={};
  for (const item of items){
    const level=source?.[item.id];
    // Retain over-cap purchases for the existing balance-change refunds.
    if (Number.isSafeInteger(level) && level>0 && (trim||level<=10000))
      values[item.id]=trim?Math.min(level,item.max,1e7):level;
  }
  return values;
}

// Only copy known numeric deltas from a v1 snapshot. An invalid snapshot uses
// the normal curve-based warp kit without throwing away the rest of the career.
export function cleanSnapshot(s){
  if(s?.v!==WARP_SNAP_VERSION||!(s.power>0)||!Number.isFinite(s.power)||
    typeof s.weaponId!=='string'||!Object.hasOwn(WEAPON_MAP,s.weaponId)||
    !s.split||typeof s.split!=='object')return null;
  const stats={}, perks={}, split={};
  for(const k of MULT_STATS)stats[k]=finite(s.stats?.[k],1e6,1);
  for(const k of additive)stats[k]=finite(s.stats?.[k],1e5);
  stats.multi=whole(s.stats?.multi,MAX_MULTI);
  for(const k of perkStats)perks[k]=whole(s.perks?.[k],32);
  perks.odMult=finite(s.perks?.odMult,1e6);
  split.damageBase=finite(s.split.damageBase,1e120,1);
  split.fireRateBase=finite(s.split.fireRateBase,1e12,1);
  for(const k of ['damage','fireRate','critBase','crit','critMultBase','critMult']){
    split[k]=finite(s.split[k],k.startsWith('crit')?1e6:1e12);
  }
  const duos=DUO_SYNERGIES.filter(d=>Array.isArray(s.duos)&&s.duos.includes(d.id)).map(d=>d.id);
  const snap={
    v:WARP_SNAP_VERSION, power:s.power, weaponId:s.weaponId,
    rar:whole(s.rar,RARITIES.length-1), mk:whole(s.mk,1e8),
    count:whole(s.count,MAX_ARMY), drones:whole(s.drones,MAX_DRONE_POWER),
    level:whole(s.level,1e7,1),pendingDrafts:whole(s.pendingDrafts,40),
    perkLevels:levels(s.perkLevels,perkDefs),duos,stats,perks,split,
  };
  if(typeof s.reserveId==='string'&&Object.hasOwn(WEAPON_MAP,s.reserveId))snap.reserveId=s.reserveId;
  return snap;
}

export function readCareer(data){
  const obj=data && typeof data==='object'?data:{};
  const save={
    medals:whole(obj.medals,1e100), cores:whole(obj.cores), ascensions:whole(obj.ascensions),
    bestWave:whole(obj.bestWave,1e8,1), bestScore:whole(obj.bestScore,1e200),
    kills:whole(obj.kills), runs:whole(obj.runs), unlockedSectors:[1],warpSnaps:{},
    up:levels(obj.up,UPGRADES,false),asc:levels(obj.asc,ASCENSION_NODES,false),ach:{},
    archive:newArchive(obj.archive),
  };
  save.ascWave=Number.isFinite(obj.ascWave)?whole(obj.ascWave,save.bestWave,1):save.bestWave;
  for(const a of ACHIEVEMENTS)if(obj.ach?.[a.id])save.ach[a.id]=true;
  if(Array.isArray(obj.unlockedSectors)){
    const sectors=obj.unlockedSectors.filter(n=>Number.isSafeInteger(n)&&n>1&&n%10===1&&n<=save.bestWave);
    for(const n of [...new Set(sectors)].sort((a,b)=>a-b)){
      save.unlockedSectors.push(n);
      const snap=cleanSnapshot(obj.warpSnaps?.[n]);
      if(snap)save.warpSnaps[n]=snap;
    }
  }
  save.plan=cleanPlan(save,obj.plan);
  return save;
}
