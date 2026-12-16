import assert from 'node:assert/strict';
import { fixture, stationary } from './fixture.mjs';
import { MODS, activeMod } from '../src/mods.js';
import { resetWeapon, tickWeapon } from '../src/arsenal.js';
import { TARGETS } from '../src/range.js';
import { WEAPONS } from '../src/data.js';
import { cleanPlan } from '../src/operations.js';

const original=Math.random;
const report=process.argv.includes('--report');
const table={};
const names=new Set();
for(const w of WEAPONS) {
  assert.equal(MODS[w.id].length,2);
  const g=fixture('unlock '+w.id);
  g.save.kills=300000;
  const config={mode:'horde',kit:w.id,mods:{[w.id]:2,unknown:1}};
  g.plan=cleanPlan(g.save,config);
  assert.deepEqual(g.plan.mods,{});
  g.save.archive.kits[w.id].kills=15000;
  g.plan=cleanPlan(g.save,config);
  assert.deepEqual(g.plan.mods,{[w.id]:2});
  g.startRun();
  assert.equal(activeMod(g),MODS[w.id][1]);
  g.swapWeapon();
  assert.equal(activeMod(g),null);
  g.startRun();
  assert.equal(activeMod(g),MODS[w.id][1]);
  g.plan.mode='op';
  g.startRun();
  assert.equal(activeMod(g),null);
  for(const m of MODS[w.id]){
    assert.ok(m.benefit && m.cost && !names.has(m.name));
    names.add(m.name);
  }
  for(let index=0;index<=2;index++){
    const g=fixture('benchmark');
    g.startRange(w.id,'mods',index);
    const mod=activeMod(g);
    const label=w.id+' / '+(mod?.name||'stock');
    const stats=table[label]={};
    for(let j=0;j<TARGETS.length+1;j++){
      const near=j===TARGETS.length;
      g.range.target=near?0:j;
      g.range.distance=near?0:1;
      g.range.setup(g);
      for(let i=0;i<5*60;i++)g.update(1/60,stationary);
      assert.ok(Number.isFinite(g.range.dps) && g.range.dps>0,label+' vs '+j);
      assert.ok(g.bullets.length<=820 && Number.isFinite(g.estimateDps()));
      stats[near?'Near':TARGETS[j].name]=g.range.dps;
    }
    g.range.choose(g,'mod');
    assert.equal(g.range.variant,(index+1)%3);
    assert.equal(g.range.dps,0);
    g.leaveRange();
    assert.equal(localStorage.getItem('squadSurgeV2'),null);
  }
}
assert.equal(names.size,12);
if(report)console.table(table);

function firstVolley(id,variant){
  const g=fixture('tuning');
  g.startRange(id,'',variant);
  g.range.target=4;
  g.range.size=1;
  g.range.setup(g);
  g.fireVolley();
  return g;
}
const volley=(id,variant)=>firstVolley(id,variant).trigger.pending.length+1;
assert.deepEqual([0,1,2].map(i=>volley('rifle',i)),[3,2,4]);
assert.deepEqual([0,1,2].map(i=>volley('rocket',i)),[2,3,1]);
assert.deepEqual([0,1,2].map(i=>firstVolley('shotgun',i).bullets.length),[6,1,8]);
assert.deepEqual([0,1,2].map(i=>firstVolley('laser',i).bullets.length),[1,3,1]);
assert.deepEqual([0,1,2].map(i=>firstVolley('sniper',i).bullets[0].pierce),[4,2,4]);
assert.ok(firstVolley('sniper',2).bullets[0].blast>90);
assert.ok(firstVolley('rocket',2).bullets[0].blast>110);
assert.ok(table['laser / Iris'].Column>table['laser / Fork'].Column);
assert.ok(table['shotgun / Quake'].Near>table['shotgun / Lance'].Near);
for(const variant of [0,1,2]){
  const g=firstVolley('machinegun',variant);
  resetWeapon(g);
  for(let i=0;i<60;i++)tickWeapon(g,1/60);
  assert.ok(variant===1?g.trigger.spin===1:variant===2?g.trigger.spin<.4:g.trigger.spin>.6);
  g.squad.dashTimer=.18;
  tickWeapon(g,1/60);
  assert.ok(variant===1?g.trigger.spin>.85:g.trigger.spin<.2);
}
console.log(`12 mastery mods, stock contracts, ${WEAPONS.length * 3 * (TARGETS.length + 1)} measured range scenarios and per-kit tradeoffs ✓`);
Math.random=original;
