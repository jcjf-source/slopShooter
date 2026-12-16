import assert from 'node:assert/strict';
import { fixture, stationary } from './fixture.mjs';
import { splitWave, laneAt, laneBounds, steerX, clampEnemyX, frontReadout, breach,
  bankFronts, LEAK_LIMIT, FRONT_MEDALS, TWIN } from '../src/lanes.js';
import { SPAWN_FAR, DIVIDER_Y_MAX as line } from '../src/utils.js';
import { WEAPONS, GATE_TYPES } from '../src/data.js';
import { Enemy, GatePair } from '../src/entities.js';
import { rayContacts } from '../src/arsenal.js';
import { spawnRow } from '../src/director.js';

const schedule=(seed,mode='horde')=>Array.from({length:100},(_,i)=>i+1).filter(n=>splitWave({mode,seed},n));
const deck=schedule('two');
assert.deepEqual(deck.slice(0,2),[4,8]);
assert.deepEqual(deck,schedule('two'));
assert.notDeepEqual(deck,schedule('not two'));
assert.ok(deck.every(n=>n%5!==0 && n%10!==1));
for(let s=1;s<=9;s++)assert.equal(deck.filter(n=>Math.trunc(n/10)===s).length,3);
for(const mode of ['op','daily','range'])assert.deepEqual(schedule('two',mode),[]);

function twin() {
  const g=fixture('two');
  g.renderer.setSplit=value=>{g.renderer.split=value;};
  g.startRun();
  g.startWave(4);
  g.squad.y=730;
  g.autoAim=true;
  assert.ok(g.run.split && g.renderer.split);
  return g;
}
{
  const g=twin();
  assert.equal(g.spawnQueue.length,g.run.waveTotal);
  assert.ok(g.gates.every(gate=>gate.cx===320 && gate.x1>TWIN.centre.min && gate.x2<TWIN.centre.max));
  while(g.spawnQueue.length)spawnRow(g,3000);
  assert.equal(g.enemies.length,g.run.waveTotal);
  const l=g.enemies.filter(e=>e.x<320).length;
  assert.ok(Math.abs(l/g.enemies.length-.5)<.07,l+' enemies left');
  for(const e of g.enemies){
    const bounds=laneBounds(g,laneAt(g,e.x));
    assert.ok(!bounds.gates && e.x>=bounds.min && e.x<=bounds.max && e.y>=SPAWN_FAR);
    assert.equal(e.x,clampEnemyX(g,e,e.x));
  }
  g.enemies=[];
  g.trigger={pending:[{delay:.1}]};
  g.delayedBlasts.push({});
  g.bullets.push({});
  g.vortexes.push({});
  g.startWave(5);
  assert.equal(g.run.split,false);
  assert.equal(g.run.fronts,null);
  assert.equal(g.renderer.split,false);
  assert.ok(g.boss && g.gates.every(p=>p.cx>400));
  for(const list of [g.trigger.pending,g.delayedBlasts,g.bullets,g.vortexes])assert.equal(list.length,0);
}

{
  const g=twin(), s=g.squad;
  const left=new Enemy('runner',110,160,g.diff);
  const right=new Enemy('runner',530,410,g.diff);
  g.enemies=[left,right];
  const gate=g.gates[0];
  gate.y=330;
  g.gates=[gate];
  for(const [x,id,target] of [[110,'left',110],[320,'centre',320],[530,'right',530]]){
    assert.equal(laneAt(g,x),id);
    for(const v of [0,640])assert.equal(laneAt(g,steerX(g,x,v,line-10)),id);
    assert.equal(steerX(g,x,640-x,line+1),640-x);
    s.x=x;
    g._updateAim(stationary,1);
    assert.ok(Math.abs(g.aim.x-target)<.1);
    const ray={x:s.x,y:s.y,vx:0,vy:-1,lane:id,width:2,weaponId:'laser'};
    assert.deepEqual(rayContacts(g,ray).hits.map(h=>h.target),[id==='centre'?gate:id==='right'?right:left]);
    if(x!==320){
      const beam=rayContacts(g,{...ray,y:230,vx:x<320?1:-1,vy:0});
      assert.equal(beam.length,108);
      assert.equal(beam.hits.length,0);
    }
  }
  g._buildGrid();
  const b={x:right.x,y:right.y,lane:'left',width:5};
  assert.equal(g._firstHit(b,110,s.y),null,'A diagonal shot cannot hit the far bank');
  b.lane='right';
  assert.equal(g._firstHit(b,530,s.y),right);
  const before=right.hp;
  g.explode(left.x,left.y,800,1,[1,0,0],true);
  assert.ok(left.hp<left.maxHp);
  assert.equal(right.hp,before);
  s.x=110;
  const hud=frontReadout(g);
  assert.ok(hud.danger && hud.id==='left' && hud.side==='right' && hud.left===1 && hud.right===1);
  right.x=303;right.y=615;
  s.x=320;
  g._updateAim(stationary,1);
  assert.equal(g.aim.x,right.x,'A breach has priority over a gate');
  assert.equal(frontReadout(g).right,0);
  gate.y=s.y;
  for(s.x of [110,530])assert.equal(gate.update(0,g),null);
  s.x=320;
  assert.equal(gate.update(0,g),gate.slot);
  assert.equal(gate.slot.claimed,true);
}

for(const lost of [0,1,2]){
  const g=twin();
  const before=g.save.medals;
  for(const [side,x] of [110,530].entries()){
    const count=LEAK_LIMIT-1+Number(side<lost);
    for(let j=0;j<count;j++) {
      const e=new Enemy('runner',x,line,g.diff);
      breach(g,e);
      e.y++;
      breach(g,e);
      breach(g,e);
    }
    assert.equal(g.run.fronts.leaks[side],count);
  }
  bankFronts(g);bankFronts(g);
  assert.equal(g.save.medals-before,(2-lost)*FRONT_MEDALS);
}
console.log('Seeded split decks, lane geometry, projectiles, centre gates and front medals ✓');

for(const weapon of WEAPONS)for(const side of ['left','centre','right']){
  const g=fixture('range/'+weapon.id+side);
  const log=JSON.stringify(g.save);
  g.startRange(weapon.id,'threats',0,true);
  g.autoAim=true;
  g.squad.x=TWIN[side].centre;
  g.squad.sync(true);
  assert.ok(g.run.split && g.gates[0].cx===320);
  const hit=new Set();
  const damage=g._damageEnemy.bind(g);
  g._damageEnemy=(e,...args)=>{hit.add(laneAt(g,e.x));return damage(e,...args);};
  for(let i=0;i<180;i++)g.update(1/60,stationary);
  const slot=g.gates[0].slot;
  assert.deepEqual([...hit],side==='centre'?[]:[side],weapon.id+' on '+side);
  assert.equal(slot.charge>0 || slot.tier>0,side==='centre',weapon.id+' gate on '+side);
  g.range.choose(g,'target');
  assert.equal(g.run.split,false);
  g.leaveRange();
  assert.equal(log,JSON.stringify(g.save));
}
console.log('All six kits can cover either bank and charge the centre without leaking damage ✓');

{
  // Reproduction of an endless wave. Repeated spreads used to shove the
  // last three Brutes back out of range each time they walked into view.
  const g=twin();
  g.spawnQueue.length=0;
  g.gates.length=0;
  g.run.link=g.run.sortie=g.run.flank=g.run.modifier=null;
  g.squad.x=530;
  g.weaponId='shotgun';
  g.weaponRar=3;
  for(const x of [450,532,600]) {
    const e=new Enemy('brute',x,-220,g.diff);
    e.hp=e.maxHp=1e14;
    g.enemies.push(e);
  }
  g._spawnBullet(530,740,0,-500,10,1,1,0,[1,1,1],2,2,{weaponId:'shotgun',kb:3.5});
  const e=g.enemies[1];
  g._impactEnemy(g.bullets.pop(),e);
  assert.equal(e.y,-220);
  g.autoDraft=true;
  for(let frame=0;frame<60*30 && g.phase==='wave';frame++)g.update(1/60,stationary);
  assert.equal(g.run.routed,true);
  assert.equal(g.phase,'checkpoint');
  assert.equal(g.kills,3);
}
{
  const g=twin();
  g.stats.armor=51;
  g.stats.moveSpeed=2.8;
  g.stats.multi=6;
  const capped=['armor','speed','triple'];
  for(const gate of GATE_TYPES)if(capped.includes(gate.id))gate.apply(g,1);
  assert.deepEqual([g.stats.armor,g.stats.moveSpeed,g.stats.multi],[51,2.8,6]);
  for(let i=0;i<150;i++)assert.ok(!capped.includes(new GatePair(20,g,0,0,[],false).slot.def.id));
  g._recordWarpSnap(11);
  g.stats.armor=0;
  g._applyWarpSnap(g.save.warpSnaps[11]);
  assert.equal(g.stats.armor,51);
}
console.log('Long-range knockback, rear guard cleanup and over-cap gate protection ✓');

for(const rate of [20,30,60,120]){
  const g=twin(), s=g.squad;
  s.x=109;s.y=405;
  g.run.goTo='right';
  for(let frame=0;frame<rate*2;frame++){
    const x=s.x,y=s.y;
    s.update(1/rate,{x:0,y:0},g);
    assert.ok(Math.hypot(x-s.x,y-s.y)<=280*g.stats.moveSpeed/rate+1e-6);
    if(s.y<line)assert.equal(laneAt(g,s.x),'left');
  }
  assert.equal(s.x,531);
  assert.equal(g.run.goTo,null);
  g.run.goTo='centre';
  s.update(1/rate,{x:0,y:1},g);
  assert.equal(g.run.goTo,null);
  assert.equal(s.x,531);
}
console.log('Lane selection uses normal movement speed, respects walls and allows manual override ✓');
