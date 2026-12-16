import assert from 'node:assert/strict';
import { planFlank, tickFlank } from '../src/flanks.js';
import { pullWell } from '../src/routes.js';
import { fixture, stationary } from './fixture.mjs';
import { recoilOffset } from '../src/arsenal.js';
import { DIVIDER_X, DIVIDER_HALF_W } from '../src/utils.js';

const original=Math.random;
const g=fixture('ambush');
g.startRun();
const plans=r=>Array.from({length:100},(_,i)=>planFlank(r,i+1));
const safe=plans(g.run);
assert.deepEqual(plans(g.run),safe);
assert.equal(safe.filter(Boolean).length,20);
assert.ok(safe.every((f,i)=>!f||i>=5&&(i+1)%5!==0));
assert.ok(plans({...g.run,mission:{}}).every(f=>!f));
assert.equal(plans({...g.run,route:{dangerous:true}}).filter(Boolean).length,29);

function trigger(cap=1800){
  g.startRun();
  g.startWave(6);
  g.run.waveTime=8;
  const queue=g.spawnQueue.length;
  const titans=()=>g.spawnQueue.filter(kind=>kind==='colossus').length;
  const before=titans();
  tickFlank(g,.01,cap);
  assert.equal(g.run.flank.stage,'warning');
  for(let i=0;i<73;i++)tickFlank(g,1/30,cap);
  assert.equal(g.enemies.length+g.spawnQueue.length,queue);
  assert.equal(titans(),before);
  return g.run.flank;
}
assert.equal(trigger(5),null);
assert.equal(trigger(10).targets.length,10);
const event=trigger();
assert.equal(event.targets.length,24);
assert.ok(event.targets.every(e=>!e.entering&&e.atkCd>.5&&e.y<g.squad.y-150));
const mark=g.weaponMk;
for(const e of event.targets)g._damageEnemy(e,1e25);
tickFlank(g,.03,1800);
assert.equal(g.run.intercepts,1);
assert.equal(event.stage,'cleared');
for(let i=0;i<60;i++)tickFlank(g,1/30,1800);
assert.equal(g.run.flank,null);
assert.equal(g.weaponMk,mark+2);
const missed=trigger();
for(let i=0;i<140;i++)tickFlank(g,1/30,1800);
assert.equal(g.run.flank,null);
assert.equal(g.run.intercepts,0);
assert.ok(missed.targets.every(e=>g.enemies.includes(e)));
for(const side of [-1,1]){
  g.squad.x=DIVIDER_X+side*(18+DIVIDER_HALF_W);
  g.squad.y=441;
  const x=g.squad.x;
  pullWell(g,{x:DIVIDER_X-side*42,y:440,t:1,dur:1},1/30);
  assert.equal(g.squad.x,x);
}
for(const id of ['rifle','machinegun','shotgun','sniper','rocket','laser']){
  const h=fixture(id);
  h.startRange(id);
  h.fireVolley();
  assert.equal(recoilOffset(h)>0,id!=='laser');
  h.reducedMotion=true;
  assert.equal(recoilOffset(h),0);
  h.update(1/30,stationary);
}
Math.random=original;
console.log('Timed flanks, crowd limits, intercept rewards, gravity, recoil and reduced motion ✓');
