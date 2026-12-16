import assert from 'node:assert/strict';
import { fixture, stationary } from './fixture.mjs';
import { splitWave, laneAt, laneBounds, steerX, clampEnemyX, frontReadout, breach,
  bankFronts, twinControls, CROSSING_SECONDS, LEAK_LIMIT, FRONT_MEDALS, TWIN } from '../src/lanes.js';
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

// Drive real clear/checkpoint/next-wave transitions in both directions.
for(const rate of [20,30,60,120])for(const n of [3,4,7,8]){
  const calls=[];
  const audio=new Proxy({bridge:to=>calls.push(to)},{get:(o,k)=>o[k]??(()=>{})});
  const g=fixture('crossing/'+n,audio);
  const step=()=>g.update(1/rate,stationary);
  g.renderer.setSplit=split=>{g.renderer.bridge=Number(split);};
  g.renderer.moveBridge=value=>{g.renderer.bridge=value;};
  g.startRun();
  g.startWave(n);
  const to=!g.run.split;
  g.enemies.length=g.spawnQueue.length=g.gates.length=0;
  g.squad.x=to?232:350;
  g.squad.y=461;
  step();
  assert.equal(g.phase,'checkpoint');
  assert.equal(g.run.nextSplit,to);
  assert.equal(g.run.shift.to,to);
  step();
  assert.equal(g.phase,'intermission');
  assert.equal(twinControls(g.run),to);
  g.powers.shield=4;g.overdrive=4;g.comboTimer=4;
  let prev=g.renderer.bridge, maxStep=0, peak=0;
  for(let j=0;j<rate*2 && g.wave===n;j++){
    const x=g.squad.x;
    if(j===Math.round(.6*rate)){
      const left=g.phaseTimer;
      g.state='paused';step();
      assert.equal(g.phaseTimer,left);
      assert.equal(g.renderer.bridge,prev);
      g.state='playing';
    }
    assert.equal(g.enemies.length+g.gates.length,0);
    step();
    const next=g.renderer.bridge;
    const change=(to?1:-1)*(next-prev);
    assert.ok(change>=0 && change<1.5/(.81*CROSSING_SECONDS*rate)+1e-6);
    maxStep=Math.max(maxStep,Math.abs(g.squad.x-x));
    peak=Math.max(peak,Math.min(next,1-next));
    prev=next;
  }
  assert.ok(maxStep<=66/rate,'Divider pushed the squad too far in a single frame');
  assert.ok(peak>.45,'Missed the moving deck');
  assert.equal(g.renderer.bridge,Number(to));
  assert.equal(g.run.split,to);
  assert.equal(g.run.shift,null);
  assert.equal(g.wave,n+1);
  for(const buff of [g.overdrive,g.comboTimer,g.powers.shield])
    assert.ok(Math.abs(buff-3.3)<1/rate,'Extra crossing time spent a temporary boost');
  assert.ok(g.gates[0].reveal(g)<.1);
  for(let j=0;j<Math.ceil(rate*.3);j++)step();
  assert.equal(g.gates[0].reveal(g),1);
  assert.deepEqual(calls,[to]);
}
{
  const g=fixture('last gate');
  g.startRun();g.startWave(3);
  g.squad.x=510;
  g.comboTimer=8;
  g.spawnQueue.length=g.enemies.length=0;
  g.gates.length=1;
  const gate=g.gates[0];
  gate.y=g.squad.y-220;
  for(let i=0;i<170;i++)g.update(1/60,stationary);
  assert.equal(g.phase,'checkpoint');
  assert.equal(gate.slot.claimed,false);
  assert.equal(twinControls(g.run),false);
  for(let i=0;i<15;i++)g.update(1/60,stationary);
  assert.ok(gate.slot.claimed && g.run.shift.moving);
  assert.equal(g.run.gates,1);
  for(let i=0;i<36;i++)g.update(1/60,stationary);
  g.run.goTo='left';
  for(let i=0;i<54 && g.wave===3;i++)g.update(1/60,stationary);
  assert.ok(g.wave===4 && g.run.goTo==='left','Lane order lost at deploy');
  assert.ok(Math.abs(g.comboTimer-4.7)<.05,'The final gate and the crossing share the same intermission');
  for(let i=0;i<60;i++)g.update(1/60,stationary);
  assert.equal(g.squad.x,TWIN.left.centre);
  assert.equal(g.run.goTo,null);
}
// A fast clear can leave the entire belt outstanding. The same deck
// distance drives the artwork and every reward, even through a pause.
for(const hz of [20,30,60,120])for(const wave of [1,3,4,5]){
  const g=fixture('conveyor/'+wave);
  g.startRun();g.startWave(wave);
  g.boss=null;
  g.spawnQueue.length=g.enemies.length=0;
  g.squad.x=g.gates[0].cx;
  g.squad.y=710;
  const gates=g.gates.slice(), starts=gates.map(p=>p.y);
  const original=g.renderer.beltTravel||0;
  const arrivals=[];
  for(let i=0;i<hz*3.2 && g.gates.length;i++){
    if(i===hz){
      const y=g.gates.at(-1).y;
      g.state='paused';g.update(1/hz,stationary);g.state='playing';
      assert.equal(g.gates.at(-1).y,y);
    }
    const before=g.renderer.beltTravel||0;
    g.update(1/hz,stationary);
    assert.ok(g.renderer.beltTravel-before<1100/hz,'Gate jumped through a collection window');
    for(const p of g.gates)
      assert.ok(Math.abs((p.y-starts[gates.indexOf(p)])-(g.renderer.beltTravel-original))<1e-7,'Belt slipped');
    if(g.run.gates>arrivals.length){
      assert.equal(g.run.gates,arrivals.length+1,'Overlapping rewards');
      assert.ok(gates[arrivals.length].slot.claimed,'Rewards arrived out of order');
      arrivals.push(i/hz);
    }
  }
  assert.equal(arrivals.length,wave===5?4:3);
  assert.ok(Math.abs(arrivals.at(-1)-196/68)<1/hz+.001,'Late gate timing changed');
}
{
  const g=fixture('cancelled crossing');
  g.renderer.setSplit=split=>{g.renderer.bridge=Number(split);};
  g.renderer.moveBridge=value=>{g.renderer.bridge=value;};
  g.startRun();g.startWave(3);
  g.spawnQueue.length=g.enemies.length=g.gates.length=0;
  for(let i=0;i<44;i++)g.update(1/60,stationary);
  assert.ok(g.renderer.bridge>.4 && g.renderer.bridge<.6);
  g.startWave(3);
  assert.equal(g.renderer.bridge,0);
  assert.equal(g.gates[0].reveal(g),1);
}
console.log('Continuous deck travel, paused crossings, protected boosts and late gate collection ✓');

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
