// Deterministic CPU benchmark. The same 1,800 targets take overlapping hits
// for ten seconds. No deaths, pickups, gate choices, rendering or Web Audio.
// Wall-clock results are informational, invariants are machine independent.
import assert from 'node:assert/strict';
import { fixture, stationary } from './fixture.mjs';
import { WEAPONS } from '../src/data.js';
import { Enemy } from '../src/entities.js';

const original=Math.random;
const report={};
for(const {id} of WEAPONS) {
  if(process.argv.length>2&&!process.argv.includes(id))continue;
  const g=fixture('crowd');
  g.startRun();
  g.wave=99;
  g.phase='wave';
  g.run.modifier=g.run.link=g.run.breach=null;
  g.spawnQueue.length=g.gates.length=0;
  g.weaponId=id;
  g.weaponMk=185;
  g.weaponRar=8;
  g.squad.count=12300000;
  g.squad.sync(true);
  Object.assign(g.stats,{multi:6,damage:19,fireRate:23,crit:1.6,critMult:5.8,blastMult:6,blastRadius:3.81,projSpeed:2.01});
  Object.assign(g.perks,{chain:4,ricochet:3,burn:3,pierce:5,homing:3});
  g.autoAim=true;
  g.addDrones(48);
  g.perkLevels.hive=1;
  g.duos.add('overclock_swarm');
  for(let i=0;i<1800;i++){
    const e=new Enemy('zombie',26+i%20*17,447-Math.floor(i/20)*11,g.diff,g.roll);
    e.hp=e.maxHp=1e48;
    e.speed=0;
    g.enemies.push(e);
  }
  const times=[];
  let shots=0,blasts=0;
  for(let i=0;i<360;i++){
    const start=performance.now();
    g.update(1/30,stationary);
    if(i>=60)times.push(performance.now()-start);
    shots=Math.max(shots,g.bullets.length);
    blasts=Math.max(blasts,g.delayedBlasts.length);
  }
  assert.equal(g.enemies.length,1800);
  assert.ok(g.enemies.every(e=>Number.isFinite(e.burnDmg+e.hp+e.x+e.y)));
  assert.ok(g.enemies.some(e=>e.burnDmg>0),'No impacts for '+id);
  assert.ok(shots<820 && blasts<=93);
  times.sort((x,y)=>x-y);
  report[id]={shots,blasts};
  for(const p of [50,95,99,100])report[id]['p'+p+' ms']=+times[Math.ceil(times.length*p/100)-1].toFixed(2);
}
Math.random=original;
console.table(report);
