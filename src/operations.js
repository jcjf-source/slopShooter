import { BIOMES, clamp } from './utils.js';
import { WEAPON_MAP, DUO_SYNERGIES, LEVEL_PERKS, MAX_MULTI } from './data.js';

// The starting weapon defines a passive for the entire run, even after a gate swap.
export const KITS = [
  { id:'rifle', name:'Vanguard', trait:'Pulse dash', desc:'Dash to clear hostile shots and stun enemies around your launch point.', unlock:0 },
  { id:'shotgun', name:'Breach', trait:'Aftershock', desc:'Dash into the front line to detonate a shockwave on arrival.', unlock:0 },
  { id:'laser', name:'Prism', trait:'Hot swap', desc:'Every gate you collect grants 3 seconds of rapid fire.', unlock:0 },
  { id:'machinegun', name:'Bastion', trait:'Kinetic shield', desc:'Gain 1.4s of shielding every 240 kills. Start with piercing rounds.', unlock:12000, stars:3 },
  { id:'sniper', name:'Spectre', trait:'Ghost round', desc:'Every fourth volley strikes through the entire column at double damage.', unlock:48000, stars:9 },
  { id:'rocket', name:'Wildfire', trait:'Fire trail', desc:'Hits leave delayed incendiary blasts that chase the horde.', unlock:120000, stars:18 },
];
export const KIT_MAP=Object.fromEntries(KITS.map(k=>[k.id,k]));
export const MASTERY=[2000,15000,75000];
export const defaultReserve = id => id==='rifle'||id==='sniper' ? 'shotgun' :
  id==='machinegun'||id==='shotgun' ? 'laser' : 'rifle';

export const DIRECTIVES = [
  {id:'rush', name:'Stampede', desc:'Enemies move 28% faster.', heat:1},
  {id:'siege', name:'Iron legion', desc:'The horde has 45% more health.', heat:1},
  {id:'orbit', name:'Skyfall', desc:'Dodge an orbital strike every 5 seconds.', heat:2},
  {id:'rogue', name:'Apex', desc:'All bosses gain an affix and attack 20% faster.', heat:2},
  {id:'dark', name:'Blackout', desc:'Enemies drop no temporary powers.', heat:2},
  {id:'draft', name:'Blind draw', desc:'One fewer draft choice and no rerolls.', heat:2},
  {id:'alone', name:'Last company', desc:'Recruiting with coins is disabled.', heat:3},
];
export const HEAT_VALUE=Object.fromEntries(DIRECTIVES.map(m=>[m.id,m.heat]));
export const heatOf=ids=>ids.reduce((sum,id)=>sum+(HEAT_VALUE[id]||0),0);
export const heatBonus=heat=>1+heat*.15;

export const GOALS = {
  gates:'Gates claimed', links:'Relays secured', drives:'Overdrives', combo:'Best combo',
  dodges:'Perfect dashes', upgraded:'Gates upgraded', duos:'Duos online', quickdraws:'Quickdraws', clean:'Flawless waves',
};

// A mission supplies a fixed kit, a biome, a rush pattern and one of six guardians.
// One star for victory, then an independent field objective and time trial.
export const OPERATIONS = [
  ['first','First light',0,'rifle',3,0,'march',[], 'gates',3,61],
  ['runners','Red tide',1,'shotgun',3,1,'swarm',['rush'],'combo',1200,53],
  ['ice','Cold front',6,'laser',4,2,'battery',['orbit'],'links',3,70],
  ['foundry','Molten steel',3,'rocket',5,0,'armored',['siege'],'drives',6,84],
  ['signal','Lost signal',2,'machinegun',5,3,'swarm',['dark'],'upgraded',4,84],
  ['night','Night shift',4,'sniper',5,4,'march',['rogue'],'gates',9,83],
  ['gauntlet','Gauntlet',5,'shotgun',6,2,'swarm',['orbit','rush'],'dodges',5,116],
  ['violet','Violet storm',1,'laser',6,1,'battery',['siege','draft'],'links',5,97],
  ['zero','Zero reserve',6,'rifle',7,3,'march',['alone','dark'],'combo',1450,130],
  ['ghost','Ghost circuit',4,'sniper',8,4,'armored',['orbit','rogue','siege'],'dodges',6,133],
  ['impact','Critical mass',3,'rocket',9,1,'armored',['rush','rogue','draft'],'upgraded',8,150],
  ['eclipse','Total eclipse',5,'machinegun',10,5,'battery',['rush','dark','siege','orbit'],'links',8,190],
].map(([id,name,world,kit,waves,boss,pattern,heat,goal,count,par],i)=>
  ({id,name,world,kit,waves,boss,pattern,heat,goal,count,par,index:i}));

// Higher difficulties are authored remixes. Each has its own reserve,
// directives, objective, guardian, seed, best time and one-time star rewards.
export const DIFFICULTIES = ['Standard','Veteran','Nightmare'];
const veterans = [
  ['rocket','orbit','dodges',4, 90],
  ['machinegun','dark','links',4, 87],
  ['sniper','rogue','quickdraws',3, 108],
  ['laser','rush','gates',13, 121],
  ['shotgun','alone','combo',1450, 125],
  ['rifle','siege','upgraded',7, 117],
  ['rocket','draft','quickdraws',5, 146],
  ['sniper','dark','clean',4, 139],
  ['laser','orbit','dodges',8, 159],
  ['machinegun','dark','links',9, 176],
  ['shotgun','alone','drives',12, 196],
  ['rocket','rogue','upgraded',11, 217],
];
const nightmares = [
  ['sniper','battery','orbit','siege','quickdraws',5, 130],
  ['rocket','armored','alone','draft','gates',13, 131],
  ['shotgun','march','rush','dark','clean',3, 157],
  ['machinegun','swarm','dark','rogue','upgraded',9, 175],
  ['laser','battery','orbit','siege','quickdraws',7, 166],
  ['rifle','armored','draft','rush','links',8, 164],
  ['sniper','march','siege','rogue','dodges',11, 189],
  ['rocket','swarm','alone','dark','drives',11, 187],
  ['machinegun','battery','orbit','rogue','links',9, 212],
  ['shotgun','swarm','rush','draft','quickdraws',9, 231],
  ['laser','march','siege','dark','upgraded',13, 247],
  ['rifle','armored','alone','rogue','quickdraws',10, 280],
];
export const MISSIONS=DIFFICULTIES.map((label,tier)=>OPERATIONS.map(m=>{
  const out={...m,baseId:m.id, tier, label, reserve:defaultReserve(m.kit)};
  if(!tier)return out;
  const i=m.index, nightmare=tier===2;
  out.id=m.id+'.'+tier;
  out.world=(m.world+(nightmare?4:2))%BIOMES.length;
  out.waves+=tier*2;
  out.boss=m.boss===5 ? 5 : (m.boss+tier*2)%6;
  if(nightmare){
    const [kit,pattern,a,b,goal,count,par]=nightmares[i];
    Object.assign(out,{kit, pattern, heat:[...m.heat,a,b],goal,count,par,
      reserve:m.kit===kit?defaultReserve(kit):m.kit});
  }else{
    const [reserve,extra,goal,count,par]=veterans[i];
    Object.assign(out,{reserve,heat:[...m.heat,extra],goal,count,par});
  }
  return out;
}));
const allMissions=MISSIONS.flat();
export const missionFor=(op,tier=0)=>MISSIONS[tier]?.find(m=>m.baseId===op)||MISSIONS[0][0];
export function nextMission(m) {
  if(!m || !Number.isInteger(m.tier))return null;
  return MISSIONS[m.tier]?.[m.index+1] || MISSIONS[m.tier+1]?.[0] || null;
}
export function objectiveStars(m,run){
  return [run.won,run.won && run[m.goal]>=m.count,run.won && run.time<=m.par];
}
export const starReward=m=>m.tier==null ? 70 : [40,65,95][m.tier];

// A fresh stream per system isolates draft offers and gate rolls from particle
// randomness, frame timings, rerolls and the number of enemies shot.
export function randomStream(key) {
  let seed=2166136261;
  for(const ch of key)seed=Math.imul(seed^ch.charCodeAt(0),16777619);
  return ()=>{
    seed=(seed+0x6D2B79F5)|0;
    let x=Math.imul(seed^(seed>>>15),1|seed);
    x^=x+Math.imul(x^(x>>>7),61|x);
    return ((x^(x>>>14))>>>0)/4294967296;
  };
}
function intervalStream(key){
  const next=randomStream(key);
  return (a=0,b=1)=>a+next()*(b-a);
}

export function dailyBreach(date=new Date()) {
  const id=date.toISOString().slice(0,10);
  const roll=randomStream('breach/'+id);
  const draw=items=>items[Math.floor(roll()*items.length)];
  const first=draw(DIRECTIVES.filter(d=>d.heat<=2));
  const second=draw(DIRECTIVES.filter(d=>d!==first&&d.heat<=2));
  const heat=[first.id,second.id], kit=draw(KITS).id;
  const reserve=draw(KITS.filter(k=>k.id!==kit)).id;
  const waves=4+Math.floor(roll()*5);
  const objectives=[['links',waves-1],['upgraded',waves],['drives',waves],
    ['combo',950+50*waves],['gates',Math.ceil(waves*1.5)]];
  if(heat.includes('orbit'))objectives.push(['quickdraws',waves-1],['dodges',waves]);
  const [goal,count]=draw(objectives);
  const boss=Math.floor(roll()*6);
  return {id,name:'Daily breach',world:Math.floor(roll()*BIOMES.length),kit,reserve,waves,
    boss,pattern:draw(['swarm','march','battery','armored']),heat,goal,count,
    par:Math.ceil(waves*17.5)+(boss===5?15:7)};
}

function whole(value,limit=Number.MAX_SAFE_INTEGER){
  return Number.isFinite(value) ? clamp(Math.floor(value),0,limit) : 0;
}
export function newArchive(data={}) {
  const records={};
  for (const k of KITS) {
    const r=data?.kits?.[k.id]||{};
    records[k.id]={kills:whole(r.kills),wave:whole(r.wave),heat:whole(r.heat,heatOf(Object.keys(HEAT_VALUE)))};
  }
  const sectors=BIOMES.map((_,i)=>{
    const record=data?.sectors?.[i];
    const cleared=whole(record?.cleared),completed=whole(record?.completed,cleared);
    return {cleared,completed,dangerous:whole(record?.dangerous,completed)};
  });
  const out={kits:records,sectors,duos:{},evolved:{},ops:{},daily:{},victories:whole(data?.victories)};
  for(const d of DUO_SYNERGIES)if(data?.duos?.[d.id])out.duos[d.id]=true;
  for(const e of EVOLUTIONS)if(data?.evolved?.[e.id])out.evolved[e.id]=true;
  function record(page,id) {
    const r=data?.[page]?.[id];
    if(!r||typeof r!=='object')return;
    out[page][id]={stars:whole(r.stars,3),score:whole(r.score,1e200),
      time:Number.isFinite(r.time)?clamp(r.time,0,864000):0};
  }
  for(const m of allMissions)record('ops',m.id);
  const dates=Object.keys(data?.daily||{}).filter(k=>/^\d{4}-\d{2}-\d{2}$/.test(k));
  for(const key of dates.sort().slice(-32))record('daily',key);
  return out;
}
export function starsIn(save) {
  return allMissions.reduce((s,m)=>s+whole(save.archive.ops[m.id]?.stars,3),0);
}
export function kitAvailable(save,k) {
  return !k.unlock || save.kills>=k.unlock || starsIn(save)>=k.stars;
}
export function mastery(save,kit) {
  const kills=save.archive.kits[kit].kills;
  return MASTERY.filter(x=>kills>=x).length;
}
export function cleanPlan(save, plan={}) {
  const kit=KITS.find(k=>k.id===plan?.kit && kitAvailable(save,k))?.id || 'rifle';
  const reserve=KITS.find(k=>k.id===plan?.reserve && k.id!==kit && kitAvailable(save,k))?.id || defaultReserve(kit);
  const mods={};
  for(const k of KITS){
    const variant=plan?.mods?.[k.id];
    if([1,2].includes(variant)&&mastery(save,k.id)>=variant)mods[k.id]=variant;
  }
  return {
    mods,
    mode:['horde','op','daily'].includes(plan?.mode)?plan.mode:'horde',
    tier:whole(plan?.tier,2),
    op:OPERATIONS.find(m=>m.id===plan?.op)?.id||OPERATIONS[0].id,
    kit, reserve,
    heat:DIRECTIVES.filter(d=>Array.isArray(plan?.heat)&&plan.heat.includes(d.id)).map(d=>d.id),
  };
}
export function contractFor(plan) {
  if(plan.mode==='op')return missionFor(plan.op,plan.tier);
  if(plan.mode==='daily')return dailyBreach();
  return null;
}
export function createRun(save,plan) {
  const mission=contractFor(plan);
  const kit=mission?.kit||plan.kit;
  const directives=mission?.heat||plan.heat;
  const seed=mission ? plan.mode+'/'+mission.id : plan.mode==='range'?'calibration':String(Math.random());
  return {
    beginMedals:save.medals, beginCores:save.cores,
    reserve:mission ? mission.reserve||defaultReserve(kit) : plan.reserve||defaultReserve(kit),
    mods:mission?{}:{...plan.mods},
    route:null,routesWon:0,routeMedals:0,world:0,
    swaps:0, quickdraws:0, clean:0, intercepts:0, flank:null,
    kit, mission, mode:plan.mode, heat:heatOf(directives), rules:new Set(directives),
    seed, draftRandom:randomStream(seed+'/drafts'), rank:mission || plan.mode==='range' ? 0:mastery(save,kit),
    random:intervalStream(seed+'/combat'), lootRandom:randomStream(seed+'/drops'),
    enemyRandom:intervalStream(seed+'/enemy'), fx:intervalStream(seed+'/visuals'),
    gates:0, links:0, drives:0, combo:0, dodges:0, upgraded:0, duos:0,
    time:0, cleared:0, rewards:0, stars:0, won:false, paid:false, banked:0, masteryRewards:0,
    link:null, modifier:null, lastPattern:'', fireTrail:0, dashImpact:false, overrun:false,
  };
}

export function bankKills(g) {
  const {save,run}=g;
  const earned=g.kills-run.banked;
  if(earned<=0)return;
  run.banked=g.kills;
  save.kills+=earned;
  const rec=save.archive.kits[run.kit];
  const before=mastery(save,run.kit);
  rec.kills+=earned;
  const after=mastery(save,run.kit);
  for(let i=before;i<after;i++){
    const bonus=[40,150,500][i];
    save.medals+=bonus;
    run.masteryRewards+=bonus;
    g.ui.toast('KIT MASTERY',KIT_MAP[run.kit].name+'  '+['I','II','III'][i], '+'+bonus+' medals'+(i<2?' · New weapon mod':''));
  }
}

// Commit exactly once per cleared wave. Mission and daily results cannot
// unlock horde warps, set a horde score record or farm first-clear rewards.
export function clearWave(g) {
  const {run,save,wave}=g;
  if(run.cleared>=wave)return false;
  run.cleared=wave;
  if(!run.lossesThisWave)run.clean++;
  bankKills(g);
  const rec=save.archive.kits[run.kit];
  if(!run.mission) {
    rec.wave=Math.max(rec.wave,wave);
    if(wave>=5 && g.runStartWave===1)rec.heat=Math.max(rec.heat,run.heat);
    if(wave===100){
      save.archive.victories++;
      run.won=true;
    }
  } else if(wave===run.mission.waves) {
    run.won=true;
    const m=run.mission;
    run.stars=objectiveStars(m,run).filter(Boolean).length;
    const daily=run.mode==='daily';
    const book=daily?save.archive.daily:save.archive.ops;
    const old=book[m.id]||{};
    const best=Math.max(old.stars||0,run.stars);
    run.rewards=(best-(old.stars||0))*starReward(m);
    if(best===3 && old.stars!==3){save.cores++;run.coreReward=1;}
    book[m.id]={score:Math.max(old.score||0,g.score),stars:best,time:Math.min(old.time||Infinity,run.time)};
    if(daily) {
      for(const key of Object.keys(book).sort().slice(0,-32))delete book[key];
    }
  }
  g.writeSave();
  return run.won && !run.overrun;
}

const evolutionData = [
  ['whiteout','Whiteout','#71e0ff','Every frost pulse freezes the entire bridge and ignites its front ranks.'],
  ['horizon','Event horizon','#cf91ff','Collapsing vortices erupt, then pull nearby survivors back into the blast.'],
  ['tempest','Storm lance','#44edff','Every fifth volley fires a piercing arc down the combat lane.'],
  ['barrage','Meteor rain','#ff924e','Overdrive calls down six blasts along the bridge.'],
  ['harvest','Soul engine','#ff547b','Every 100 kills, recover up to 10% of your peak squad and gain a shield if you healed.'],
  ['hive','Hive mind','#6dffb4','Drones pierce crowds and seek targets across the entire combat lane.'],
];
export const EVOLUTIONS=evolutionData.map(([id,name,color,desc],i)=>{
  const duo=DUO_SYNERGIES[i];
  return {id,name,color,req:duo.req,duo:duo.id,icon:duo.icon,desc:()=>desc,max:1,evolution:true,apply:g=>{
    g.save.archive.evolved[id]=true;
    g.audio.achievement();
    g.ui.toast('EVOLUTION',name,desc);
    g.spawnRing(g.squad.x,g.squad.y,160,[1,.65,.19],.55);
    g.writeSave();
  }};
});
export const LIMITS=[
  ['limit_power','Redline','+10% base damage and +2 weapon MK.',g=>{
    g.stats.damage+=g.stats.baseDamage*.1;
    g.weaponMk+=2;
  }],
  ['limit_guard','Rebuild','Recover 15% of the squad and gain 3 seconds of shielding.',g=>{
    g.squad.add(Math.max(12,Math.round(g.squad.count*.15)));
    g.powers.shield=Math.max(3,g.powers.shield);
  }],
  ['limit_surge','Capacitor','Fill Overdrive and add 10% Overdrive damage.',g=>{
    g.odCharge=100;
    g.perks.odMult+=.1;
  }],
].map(([id,name,desc,apply])=>({id,name,desc:()=>desc,apply,color:'#ffbb57',max:Infinity,limit:true}));

export function draftPool(g) {
  const rank=id=>g.perkLevels[id]||0;
  const evos=EVOLUTIONS.filter(e=>!rank(e.id) && e.req.every(id=>rank(id)>=3));
  const available=LEVEL_PERKS.filter(p=>rank(p.id)<p.max && !(p.id==='multishot'&&g.stats.multi>=MAX_MULTI));
  if(!available.length && !evos.length)return [...LIMITS];
  const count=3+(g.run.mission?0:g.save.asc.asc_perks||0)-Number(g.run.rules.has('draft'));
  const rng=g.run.draftRandom;
  const choices=[];
  if(evos.length)choices.push(evos[Math.floor(rng()*evos.length)]);
  // Surface a companion often enough that a build can be pursued deliberately.
  if(rng()<.68) {
    const links=EVOLUTIONS.flatMap(e=>e.req.filter((p,i)=>rank(e.req[1-i])>0 && rank(p)<3));
    const pool=available.filter(p=>links.includes(p.id));
    if(pool.length) {
      const companion=pool[Math.floor(rng()*pool.length)];
      available.splice(available.indexOf(companion),1);
      choices.push(companion);
    }
  }
  while(choices.length<count && available.length)choices.push(available.splice(Math.floor(rng()*available.length),1)[0]);
  return choices;
}

export function autoPick(g,choices) {
  if(choices[0]?.evolution)return choices[0];
  if(choices[0]?.limit)return choices[g.squad.count<20?1:0];
  const weapon=WEAPON_MAP[g.weaponId];
  const preferred=weapon.bestStats.includes('rof')?'overclock':'supercrit';
  const priority=['chain','execute','pierce_all','drones','homing',preferred,'multishot','heavy'];
  return choices.find(c=>EVOLUTIONS.some(e=>e.req.includes(c.id)&&e.req.some(k=>k!==c.id&&g.perkLevels[k])&&(g.perkLevels[c.id]||0)<3))
    ||choices.find(c=>priority.includes(c.id))||choices[0];
}
