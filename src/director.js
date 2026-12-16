import { flankX, clampEnemyX } from './lanes.js';
import { sectorStrike } from './routes.js';
import { BIOMES, DIVIDER_X, SPAWN_FAR, clamp, dist2, waveScale, weightedPick } from './utils.js';
import { ENEMY_TYPES, WAVE_ARCHETYPES } from './data.js';
import { Enemy } from './entities.js';
import { randomStream } from './operations.js';

const RELAYS=[
  {id:'cache',name:'Draft cache',color:'#ffbb50',rgb:[1,.62,.12],reward:'Bonus perk',apply:g=>{
    g.pendingDrafts++;
    g.openDraft();
  }},
  {id:'reserves',name:'Drop zone',color:'#55ffc1',rgb:[.1,1,.6],reward:'Reinforcements',apply:g=>{
    g.squad.add(Math.max(12,Math.ceil(g.squad.count*.18)));
    g.powers.shield=Math.max(g.powers.shield,3);
  }},
  {id:'surge',name:'Arc relay',color:'#8af5ff',rgb:[.25,.92,1],reward:'Surge + freeze',apply:g=>{
    g.odCharge=100;
    g.powers.freeze=Math.max(g.powers.freeze,4);
  }},
  {id:'forge',name:'Field forge',color:'#da95ff',rgb:[.76,.35,1],reward:'+3 weapon MK',apply:g=>{
    g.weaponMk+=3;
    if(!g.run.rules.has('draft'))g.draftRerolls++;
  }},
];

export function planWave(g,n) {
  const {run}=g;
  const m=run.mission;
  const key=run.seed+'/wave/'+n;
  const draw=randomStream(key+'/events');
  const isBoss=n%5===0||n===m?.waves;
  const route=!m&&n>=run.route?.start&&n<=run.route?.end?run.route:null;
  const world=run.world=m?.world??route?.world??Math.floor((n-1)/10)%BIOMES.length;
  g.biome=BIOMES[world];
  g.renderer.setBiome(g.biome);
  const diff=waveScale(n);
  if(m?.tier){
    diff.speed*=m.tier===2 ? 1.17 : 1.08;
    diff.hp*=m.tier===2 ? 2.15+n*.12 : 1.28+n*.055;
    diff.dmg*=m.tier===2 ? 1.55 : 1.2;
  }
  if(run.rules.has('rush'))diff.speed*=1.28;
  if(run.rules.has('siege'))diff.hp*=1.45;
  g.diff=diff;
  const special=m && (n%2===1 || n===m.waves);
  const pattern=special?m.pattern:null;
  const available=WAVE_ARCHETYPES.filter(a=>n>=a.minWave && a.id!==run.lastPattern);
  const pick=available[Math.floor(draw()*available.length)];
  const arch=pattern ? WAVE_ARCHETYPES.find(a=>a.id===pattern)||null : !isBoss ? pick : null;
  run.lastPattern=arch?.id||'';
  g.waveArchetype=arch;
  const rng=randomStream(key+'/enemy');
  const pool=Object.entries(ENEMY_TYPES).filter(([kind,def])=>kind!=='colossus' &&
    (n>=def.minWave || (arch && arch.weights[kind]>=20 && n+2>=def.minWave)));
  const count=m ? 1100+n*39+(m.tier||0)*120 : 1800;
  const curves={zombie:[72,-.45,24],runner:[18,.4,44],tank:[8,.35,28],shooter:[12,.35,34],
    splitter:[9,.25,27],brute:[4,.2,18],sniper:[6,.22,22],summoner:[3,.15,13]};
  const weights=Object.fromEntries(pool.map(([kind])=>{
    const [base,growth,bound]=curves[kind];
    return [kind,arch?.weights[kind]??(growth>0?Math.min(bound,base+growth*n):Math.max(bound,base+growth*n))];
  }));
  g.spawnQueue.length=0;
  for(let i=0;i<count;i++) {
    const [kind]=weightedPick(pool,([id])=>weights[id],rng);
    g.spawnQueue.push(kind);
  }
  // At most four siege titans, distributed across the waves of reinforcements.
  const giants=Math.min(m ? 2+(m.tier||0) : 4,Math.floor((n+1)/3)+(m?.tier||0));
  for(let i=0;i<giants;i++){
    const index=Math.floor(count*(.28+(i+.5)/(giants+.8)*.58));
    g.spawnQueue.splice(index,0,'colossus');
  }
  run.waveTotal=g.spawnQueue.length;
  run.lossesThisWave=0;
  run.waveTime=0;
  run.rearguard=0;
  run.routed=false;
  run.levelsThisWave=0;
  run.waveKills=g.kills;
  run.row=0;
  run.form=n===1 && !m ? 0 : Math.floor(draw()*4);
  run.wavesRng=randomStream(key+'/rows');
  run.gateRng=randomStream(key+'/gates');
  run.bossRng=randomStream(key+'/guardian');
  run.strike=run.rules.has('orbit')?4:8;
  run.modifier=run.rules.has('orbit')?'orbit':isBoss||n<3?null:['crossfire','meteor','surge',null][Math.floor(draw()*4)];
  run.strikeCount=0;
  if(route?.dangerous) {run.modifier='sector';run.strike=4.8;}
  if(m?.tier===2 && !run.modifier)run.modifier=draw()<.5?'crossfire':'meteor';
  const bonus= n===1?RELAYS[0]:RELAYS[Math.floor(draw()*RELAYS.length)];
  run.link={
    bonus, x:n===1?109:draw()<.48?100+draw()*150:460+draw()*93,
    y:n===1?554:542+draw()*161, radius:64, t:0, delay:n===1?4.5:3+draw()*3,
    duration:n===1?14:10.5, track:n>3&&draw()<.45, progress:0, inside:false,
  };
  if(run.split) {
    run.link.x=run.link.x<320?111:529;
    if(n===4 && !run.rules.has('orbit'))run.modifier=null;
  }
  run.link.origin=run.link.x;
  g.spawnTimer=.08;
  return isBoss;
}

export function spawnRow(g,maxLive) {
  const r=g.run;
  const rng=r.wavesRng;
  const row=r.row++;
  const surge=r.modifier==='surge' && row%14<6;
  const cols=Math.min(maxLive-g.enemies.length,g.spawnQueue.length,surge?25:22);
  // Break up the uniform wall with wedges, split columns and staggered rushes.
  const form=(r.form+Math.floor(row/15))%4;
  const middle=193+Math.sin(row*.33)*48;
  const y=SPAWN_FAR+22+rng()*28;
  for(let i=0;i<cols;i++) {
    const kind=g.spawnQueue.pop();
    const v=cols===1?.5:i/(cols-1);
    let ex=28+v*328, ey=y;
    if(form===1)ey+=58*(1-Math.abs(v*2-1));
    if(form===2)ex=28+v*271+(v>.5?57:0);
    if(form===3)ex=middle+(v-.5)*238;
    const jitter=rng()*10-5;
    const x=r.split?flankX(r,row,i,cols,form,kind,jitter):clamp(ex+jitter,23,354);
    const e=new Enemy(kind,x,ey+rng()*15-7,g.diff,r.enemyRandom);
    if(r.split)e.x=clampEnemyX(g,e,x);
    g.enemies.push(e);
    if(kind==='colossus')g.renderer.triggerPortalSurge?.(1.25);
  }
  // Short pressure pulses, not extra spawn timers tied to the frame rate.
  const interval=surge?.094:form===1?.118:form===2?.154:.136;
  return (interval+(row%15===14?.34:0))*(1+3*g.warpRamp/10);
}

export function tickField(g,dt) {
  const r=g.run;
  r.time+=dt;
  r.waveTime+=dt;
  r.fireTrail=Math.max(0,r.fireTrail-dt);
  if(r.dashImpact && g.squad.dashTimer<=0) {
    r.dashImpact=false;
    g.explode(g.squad.x,g.squad.y,166,g.estimateDps()*.9,[1,.36,.07]);
  }
  if(g.phase!=='wave') {r.link=null; return;}
  if(r.link)tickRelay(g,dt);
  if(!r.modifier||r.modifier==='surge')return;
  r.strike-=dt;
  if(r.strike>0)return;
  const {x,y}=g.squad;
  if(r.modifier==='sector' && !(r.rules.has('orbit')&&r.strikeCount%2)){
    sectorStrike(g);
    r.strike=r.rules.has('orbit')?4:6;
    return;
  }
  if(r.modifier==='sector')r.strikeCount++;
  g.audio.fieldWarn?.(r.modifier==='crossfire'?0:3,x/400-.8);
  if(r.modifier==='crossfire'){
    g.addBeamHazard(40,420,615,740,1.42,12*g.diff.dmg,.04,'Crossfire');
    g.addBeamHazard(600,420,20,740,1.42,12*g.diff.dmg,.04,'Crossfire');
  } else {
    g.addCircleHazard(x,y,79,1.28,13*g.diff.dmg,false,.055,'Orbital strike');
    if(r.rules.has('orbit')){
      g.addCircleHazard(x<DIVIDER_X?507:160,y-48,66,1.48,11*g.diff.dmg,false,.045,'Orbital strike');
    }
  }
  r.strike=r.modifier==='sector'?4:r.modifier==='orbit'?5:8;
}

function tickRelay(g,dt) {
  const r=g.run;
  const a=r.link;
  if(r.waveTime<a.delay)return;
  a.t+=dt;
  if(a.t>a.duration){r.link=null;return;}
  if(a.track)a.x=a.origin+Math.sin(a.t*1.46)*38;
  a.inside=dist2(a.x,a.y,g.squad.x,g.squad.y)<a.radius*a.radius;
  a.progress=clamp(a.progress+(a.inside?dt/.94:-dt*.25),0,1);
  if(a.progress<1)return;
  r.links++;
  r.link=null;
  g.score+=1250*g.wave;
  g.audio.gateClaim(3);
  g.spawnRing(a.x,a.y,144,a.bonus.rgb,.55);
  g.renderer.flash?.(a.x,a.y,a.bonus.rgb,3);
  g.addFloatText(a.x,a.y,68,a.bonus.reward.toUpperCase(),a.bonus.color,19);
  a.bonus.apply(g);
}
