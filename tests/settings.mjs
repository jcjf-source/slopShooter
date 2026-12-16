import assert from 'node:assert/strict';
import { RenderBudget } from '../src/atmosphere.js';
import { readDisplay } from '../src/hangar.js';
import { memoryStore } from './fixture.mjs';
import { MISSIONS, nextMission, objectiveStars } from '../src/operations.js';

globalThis.localStorage=memoryStore();
globalThis.window={devicePixelRatio:3};
globalThis.matchMedia=query=>({matches:query.includes('reduce')});
const defaults=readDisplay();
assert.equal(defaults.reduced,true);
localStorage.setItem('slopDisplay','{');
assert.deepEqual(readDisplay(),defaults);
localStorage.setItem('slopDisplay',JSON.stringify({quality:'unknown',reduced:'false',music:false,score:-7,master:116,numbers:1,weapons:'99',legacy:'unused'}));
assert.deepEqual(readDisplay(),{...defaults,score:0,master:100,music:false});
for(const [pin,saved] of [[0,0],[6,6],[-1,null],[7,null],['4',null],[null,null]]) {
  localStorage.setItem('slopDisplay',JSON.stringify({scoreTrack:pin}));
  assert.equal(readDisplay().scoreTrack,saved);
}
for(const mobile of [false,true]){
  globalThis.matchMedia=()=>({matches:mobile});
  const b=new RenderBudget();
  const initial=mobile?1:2;
  assert.equal(b.level,initial);
  b.sample(13);
  function frames(n,hz) {for(let i=0;i<n;i++)b.sample(1/hz);}
  frames(100,60);
  assert.equal(b.level,initial);
  assert.equal(b.scale,1);
  frames(220,25);
  assert.ok(b.level<initial);
  frames(55,4);
  assert.equal(b.level,0);
  frames(4800,60);
  assert.equal(b.level,initial);
  assert.equal(b.scale,1);
  for(const [level,name] of ['eco','balanced','ultra'].entries()){
    b.choose(name);
    frames(300,8);
    assert.equal(b.level,level);
    const dpr=b.resolution(3840,2160);
    assert.ok(3840*2160*dpr*dpr<=[660000,1320000,2800000][level]+1);
    assert.ok(b.resolution(250,560)<=[1,1.45,1.8][level]);
  }
  b.choose('auto');
  assert.equal(b.level,initial);
}
const all=MISSIONS.flat();
for(const [i,m] of all.entries()){
  assert.equal(nextMission(m),all[i+1]??null);
  const timed={won:true,[m.goal]:m.count,time:m.par+.002};
  assert.deepEqual(objectiveStars(m,timed),[true,true,false]);
  timed.time=m.par;
  timed[m.goal]--;
  assert.deepEqual(objectiveStars(m,timed),[true,false,true]);
  timed.won=false;
  assert.deepEqual(objectiveStars(m,timed),[false,false,false]);
}
console.log('Display recovery, adaptive rendering, operation order and partial stars ✓');
