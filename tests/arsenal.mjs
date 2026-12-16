import assert from 'node:assert/strict';
import { fixture, stationary } from './fixture.mjs';
import { cadence, drawCharge, meterState, rayContacts, tickWeapon } from '../src/arsenal.js';
import { WEAPONS, WEAPON_MAP, computeWeaponProfile, getWeaponMatchup } from '../src/data.js';
import { TARGETS } from '../src/range.js';
import { DIVIDER_X, DIVIDER_HALF_W } from '../src/utils.js';

const random = Math.random;
const ids = WEAPONS.map(w=>w.id);
assert.equal(new Set(ids).size,6);
assert.equal(new Set(WEAPONS.map(w=>w.action)).size,6);
assert.equal(new Set(WEAPONS.map(w=>w.color)).size,6);
const audioLog = () => {
  const events = [];
  const bus = new Proxy({}, {get:(_,name)=>(...args)=>events.push([name,...args])});
  return {bus, events, named: name=>events.filter(e=>e[0]===name)};
};
const advance = (g,sec,rate=60) => {
  for(let i=0;i<Math.round(sec*rate);i++)g.update(1/rate,stationary);
};

// Capture the real emissions and sounds, including the time between sub-shots.
// Trigger scheduling should stay inside one frame even at mobile frame rates.
for (const w of WEAPONS) for (const hz of [30,60,120]) {
  const audio=audioLog(), g=fixture(w.id,audio.bus);
  g.startRange(w.id);
  g.range.target=4;
  g.range.setup(g);
  const timing=cadence(g,w,computeWeaponProfile(w,g.stats));
  const fire=g._emitVolley.bind(g), emitted=[];
  let frame=0;
  g._emitVolley=(shot,part)=>{
    emitted.push({frame,part});
    fire(shot,part);
  };
  for(;frame<2*hz;frame++) {
    g.update(1/hz,stationary);
    if(w.id==='sniper' && frame===1) {
      assert.ok(g.trigger.charging);
      assert.equal(g.beams.length,0);
      assert.equal(meterState(g).label,'Charging');
      let rays=0;
      drawCharge(g,{energy:{add(){rays++;}},pushGlow(){}});
      assert.equal(rays,1);
    }
  }
  assert.ok(g.range.dps>0,w.id+' deals damage at '+hz+' Hz');
  const volleys=emitted.filter(e=>e.part===0);
  assert.ok(volleys.length>=2);
  assert.equal(audio.named('shoot').length,volleys.length);
  assert.ok(audio.named('shoot').every(e=>e[1]===w.id));
  assert.ok(Math.abs(volleys[0].frame/hz-(w.id==='sniper'?.244:0))<=1.01/hz);
  if(w.id==='sniper')assert.ok(audio.named('charge').length>=volleys.length);
  if(w.id==='rifle'||w.id==='rocket'){
    const gap=w.id==='rifle'?.072:.163;
    const parts=w.id==='rifle'?3:2;
    assert.equal(timing.count,parts);
    for(let i=0;i<parts;i++){
      assert.equal(emitted[i].part,i);
      assert.ok(Math.abs(emitted[i].frame/hz-i*gap)<=1.01/hz);
    }
    assert.equal(audio.named('shoot')[0][2].gap,gap);
  }
  if(w.id!=='machinegun'){
    const total=(volleys.at(-1).frame-volleys[0].frame)/hz;
    assert.ok(Math.abs(total-(volleys.length-1)*timing.cycle)<1.1/hz,w.id+' sustains its cadence at '+hz);
  }
  if(['laser','sniper'].includes(w.id))assert.equal(g.bullets.length,0);
  if(w.id==='machinegun')assert.equal(g.trigger.spin,1);
  if(w.id==='laser')assert.equal(g.trigger.focus,1);
  assert.ok(w.benefit && w.cost);
}
console.log('Six trigger patterns, sound events and charge pilot at 30/60/120 Hz ✓');

const measured={};
for(const w of WEAPONS){
  const g=fixture('matchups');
  g.save.kills=900000;
  g.save.archive.kits[w.id].kills=100000;
  const initial=JSON.stringify(g.save);
  g.startRange(w.id);
  assert.equal(g.run.rank,0);
  measured[w.id]={};
  for(const t of TARGETS){
    advance(g,4.2);
    assert.ok(g.range.dps>0 && g.range.buckets.length===40,w.id+' vs '+t.name);
    measured[w.id][t.name]=g.range.dps;
    g.range.choose(g,'target');
  }
  for(const item of ['distance','grade','grade','grade','grade','size','size'])g.range.choose(g,item);
  assert.equal(g.squad.count,48);
  assert.equal(g.weaponRar,8);
  advance(g,1);
  assert.ok(g.range.dps>0);
  assert.ok(g.bullets.length<=820);
  assert.equal(g.swapWeapon(),false);
  g.leaveRange();
  assert.equal(g.state,'menu');
  assert.equal(JSON.stringify(g.save),initial);
  assert.equal(localStorage.getItem('squadSurgeV2'),null);
}
assert.ok(measured.laser.Shields > measured.rocket.Shields);
assert.ok(measured.sniper.Armour > measured.machinegun.Armour);
assert.ok(measured.sniper.Column > measured.shotgun.Column);
assert.ok(measured.rocket.Swarm > measured.sniper.Swarm);
assert.equal(getWeaponMatchup('sniper',{armor:'heavy'}).mult,1.55);
assert.ok(getWeaponMatchup('rifle',{armor:'heavy'},1).mult>1);
assert.ok(getWeaponMatchup('laser',{shielded:true}).mult>1);
assert.ok(getWeaponMatchup('shotgun',{evasive:true}).mult>1);
console.log(`All ${WEAPONS.length * TARGETS.length} range matchups, rolling DPS, maximum range squad and career isolation ✓`);

{
  const g=fixture('scatter');
  const b={originX:100,originY:700,weaponId:'shotgun'};
  assert.deepEqual([550,350,50].map(y=>g._rangeBonus(b,{x:100,y})),[1.65,1,.72]);
  assert.equal(g._rangeBonus({...b,weaponId:'rifle'},{x:100,y:550}),1);
  g.startRange('sniper');
  const enemy=(x,y)=>({x,y,radius:15,hp:10});
  g.enemies=[enemy(200,250),enemy(200,430),enemy(200,640),enemy(500,300)];
  const ray={x:200,y:730,vx:0,vy:-1,lane:'left',width:1,weaponId:'sniper'};
  const line=rayContacts(g,ray);
  assert.deepEqual(line.hits.map(h=>h.target.y),[640,430,250]);
  const clipped=rayContacts(g,{...ray,y:320,vx:1,vy:0});
  assert.equal(clipped.length,DIVIDER_X-DIVIDER_HALF_W-ray.x);
  assert.equal(clipped.hits.length,0);
  g.squad.x=491;
  g.gates.length=0;
  g.enemies=[enemy(165,130)];
  tickWeapon(g,1/60);
  assert.equal(g.trigger.firing,false);
  g.autoAim=false;
  tickWeapon(g,1/60);
  assert.equal(g.trigger.firing,true);
  g.autoAim=true;
  tickWeapon(g,1/60);
  assert.equal(g.trigger.charging,false);
}
for(const [gun,property] of [['machinegun','spin'],['laser','focus']]) {
  const g=fixture(gun);
  g.startRange(gun);
  const w=WEAPON_MAP[gun], prof=computeWeaponProfile(w,g.stats);
  const base=cadence(g,w,prof);
  for(let i=0;i<120;i++)tickWeapon(g,1/60);
  assert.equal(g.trigger[property],1);
  const held=cadence(g,w,prof);
  assert.ok(held.frequency*held.power>base.frequency*base.power*2);
  g.squad.dashTimer=.1;
  tickWeapon(g,1/60);
  assert.ok(g.trigger[property]<.2);
  g.squad.dashTimer=0;
  g.trigger[property]=1;
  g.squad.x=500;
  tickWeapon(g,1/60);
  assert.ok(g.trigger[property]<.25);
  if(gun==='laser') {
    g.trigger.focus=1;
    g.aim.y=g.squad.y+250;
    g.aim.x=g.squad.x;
    tickWeapon(g,1/60);
    assert.ok(g.trigger.focus<.5);
  }
}
console.log('Range falloff, lane clipping, manual aim and lost spin/focus ✓');

{
  const audio=audioLog(), g=fixture('draw',audio.bus);
  g.save.kills=150000;
  g.plan.reserve='sniper';
  g.startRun();
  const stats=structuredClone(g.stats);
  g.weaponMk=17;g.weaponRar=4;
  g.fireVolley();
  const previous=g.trigger, round=g.bullets[0];
  assert.equal(previous.pending.length,2);
  assert.ok(g.swapWeapon());
  assert.equal(g.swapWeapon(),false);
  assert.equal(g.weaponId,'sniper');
  assert.equal(g.reserveId,'rifle');
  assert.equal(g.trigger.pending.length,0);
  assert.equal(round.weaponId,'rifle');
  assert.ok(g.bullets.includes(round));
  assert.equal(g.run.kit,'rifle');
  assert.ok(g.drawTime>0 && g.swapCd>0);
  for(let i=0;i<51;i++){g.swapCd=0;g.swapWeapon();}
  assert.equal(g.weaponMk,17);
  assert.equal(g.weaponRar,4);
  assert.deepEqual(g.stats,stats);
  const sq=g.squad;
  g.spawnEnemyBullet(sq.x+51,sq.y,0,0,5,[1,0,0]);
  assert.ok(g.dashWindow());
  g.triggerDash({x:1,y:0});
  assert.equal(g.enemyBullets.length,0);
  assert.equal(g.swapCd,0);
  assert.ok(g.swapWeapon());
  assert.equal(g.weaponId,'sniper');
  assert.equal(g.run.quickdraws,1);
  assert.equal(g.drawTime,0);
  assert.equal(g.drawWindow,0);
  assert.equal(g.fireBonus(),1.5);
  g.enemies.push({x:180,y:20,hp:50,radius:10,entering:true});
  tickWeapon(g,1/60);
  assert.equal(g.trigger.charging,false);
  assert.equal(audio.named('shoot').at(-1)[1],'sniper');
  assert.equal(audio.named('equip').at(-1)[2],true);
  assert.equal(g.swapWeapon(),false);
  assert.equal(g.run.quickdraws,1);
  g.equipWeapon('rocket',true);
  assert.equal(g.quickdraw,0);
  assert.equal(g.run.quickdraws,1);
}
{
  const audio=audioLog(), g=fixture('counter',audio.bus);
  g.startRun();
  const sq=g.squad;
  g.powers.shield=1;
  sq.takeDamage(100,true,g);
  assert.equal(audio.named('hurt').length,0);
  g.powers.shield=0;
  sq.takeDamage(1,false,g);
  assert.equal(audio.named('hurt').length,1);
  g.startWave(100);
  const boss=g.boss;
  assert.ok(boss.finale && boss.maxHp>0 && Number.isFinite(boss.maxHp));
  sq.x=188;
  boss.pylons=[{x:80,y:60,hp:12},{x:sq.x,y:135,hp:13}];
  boss.deflect(g);
  assert.equal(boss.pylons[1].hp,0);
  assert.equal(boss.hp,boss.maxHp);
  boss.deflect(g);
  boss.deflect(g);
  assert.ok(Math.abs(boss.hp/boss.maxHp-.92)<.001);
  for (const phase of [2,3]){
    boss.invuln=0;
    boss.takeDamage(boss.maxHp*100,g);
    assert.equal(boss.phase,phase);
    assert.ok(boss.hp>0);
  }
  for(let i=0;i<900;i++)g.spawnEnemyBullet(1,1,0,1,2,[1,0,0]);
  assert.equal(g.enemyBullets.length,450);
}
console.log('Kit swaps preserve builds and in-flight rounds, perfect counters break shields, finale phases hold ✓');

function signature(quality){
  const g=fixture('quality');
  g.renderer.qualityLevel=quality;
  g.hideNumbers=g.reducedMotion=!quality;
  g.plan={mode:'op',op:'signal',tier:1};
  g.autoDraft=true;
  g.startRun();
  g.triggerOverdrive();
  for(let i=0;i<570;i++) {
    g.update(1/60,stationary);
    if(!quality)for(let j=0;j<12;j++)g.fx();
    g._updateCamera();
  }
  assert.ok(g.kills>10);
  assert.ok(g.particles.length<=(quality?1050:240));
  return {kills:g.kills,score:g.score,soldiers:g.squad.count,crit:g.stats.crit,
    shots:g.volleyCount,enemies:g.enemies.length,perks:g.perkLevels,
    drops:g.pickups.map(p=>[p.kind,p.pwIdx]),rng:g.roll()};
}
assert.deepEqual(signature(0),signature(2),'visual settings must leave seeded combat alone');
console.log('Identical seeded combat outcomes with Eco and Ultra visual budgets ✓');
{
  const g=fixture('gate optics');
  g.startRange('laser');
  g._rollCrit=value=>({dmg:value,critLv:0});
  const gp=g.gates[0];
  const beam={x:gp.cx,weaponId:'laser',dmg:50,ray:true,rgb:[.1,1,.6]};
  gp.slot.charge=0;
  g._impactGate(beam,gp);
  assert.equal(gp.slot.charge,85);
  g._impactGate({...beam,ray:false},gp);
  assert.equal(gp.slot.charge,135);
  g._impactGate({...beam,weaponId:'sniper'},gp);
  assert.equal(gp.slot.charge,185);
  console.log('Prism gate bonus excludes drones and rail shots ✓');
}
Math.random=random;
