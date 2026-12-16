import assert from 'node:assert/strict';
import { fixture, stationary } from './fixture.mjs';
import { specialist } from '../src/legion.js';
import { planSortie, tickSortie, drawSortie } from '../src/specialists.js';
import { planFlank } from '../src/flanks.js';
import { splitWave, TWIN } from '../src/lanes.js';

// With the camera following a squad at the left rail, even a Bellkeeper
// in the left lane can project right of centre. Its warning must still fit
// beside a stack of centre/right prizes and below the HUD.
for(const split of [false,true])for(const y of [62,320]){
  const printed=[];
  const ctx=new Proxy({
    measureText:t=>({width:t.length*6}),fillText:t=>printed.push(t),
  },{get:(o,k)=>o[k]??(()=>{})});
  const ui={small:true,w:384,h:832,
    renderer:{project:()=>({x:214,y})},_plate(){},
    _reserve:(x,y,w,h)=>x+w/2<245 && y-h/2>=(split?98:59),
  };
  const unit={x:210,y:0,windup:.8,hp:80,maxHp:100};
  drawSortie(ui,ctx,{run:{split,sortie:{stage:'active',unit,kind:'bellkeeper'}}});
  assert.deepEqual(printed,['SILENCE THE BELL','BELLKEEPER  0.8s']);
}

const original=Math.random;
const roster=['custodian','harrier','leech'];
const run={seed:'night shift',mode:'horde'};
const plan=wave=>planSortie({...run,split:splitWave(run,wave),flank:planFlank(run,wave)},wave);
for(let wave=1;wave<=100;wave++){
  const event=plan(wave);
  assert.deepEqual(event,plan(wave));
  assert.equal(!!event,wave>=3 && wave!==4 && wave%5!==0 && !planFlank(run,wave));
  for(const mode of ['range','daily','op'])assert.equal(planSortie({...run,mode},wave),null);
  assert.equal(planSortie({...run,mission:{}},wave),null);
  if(event&&splitWave(run,wave))assert.ok([TWIN.left.centre,TWIN.right.centre].includes(event.x));
}
assert.deepEqual([3,7,8].map(n=>plan(n).kind),roster);
for(let sector=1;sector<10;sector++){
  const first=sector*10+1;
  const order=Array.from({length:9},(_,i)=>plan(first+i)).filter(Boolean).map(event=>event.kind);
  assert.equal(new Set(order.slice(0,4)).size,4);
  if(sector===1)assert.equal(order[0],'bellkeeper');
}
for(const id of [...roster,'bellkeeper']){
  const geo=specialist(id);
  const count=geo.attributes.position.count;
  assert.ok(count>600 && count<=3300);
  for(const attr of Object.values(geo.attributes)){
    assert.equal(attr.count,count);
    assert.ok(attr.array.every(Number.isFinite));
  }
  geo.dispose();
}
{
  // Run the actual director, rather than only calling the event in isolation.
  const g=fixture('director');
  g.startRun();
  g.autoDraft=true;
  g.startWave(3);
  g.run.sortie.at=.1;
  g.squad.fireCd=20;
  for(let i=0;i<96;i++)g.update(1/60,stationary);
  assert.equal(g.run.sortie.unit.kind,'custodian');
  assert.equal(g.enemies.filter(e=>e.def.specialist).length,1);
  assert.equal(g.enemies.length+g.spawnQueue.length,g.run.waveTotal);
}

function deploy(wave,cap=1800,setup=()=>{}){
  const g=fixture('sortie/'+wave);
  g.startRun();
  g.autoDraft=true;
  g.startWave(wave);
  setup(g);
  const r=g.run, total=g.spawnQueue.length;
  const titans=()=>g.spawnQueue.filter(k=>k==='colossus').length;
  const before=titans();
  r.waveTime=r.sortie.at;
  tickSortie(g,1/60,cap);
  assert.equal(r.sortie.stage,'arrival');
  assert.equal(g.enemies.length,0);
  for(let i=0;i<72 && r.sortie;i++)tickSortie(g,1/60,cap);
  assert.equal(g.spawnQueue.length+g.enemies.length,total);
  assert.ok(g.enemies.length<=cap);
  assert.equal(titans(),before);
  return [g,r.sortie?.unit];
}
function step(g,unit,frames,hz=60){
  for(let i=0;i<frames;i++){
    unit.update(1/hz,g);
    g._updateHazards(1/hz);
  }
}
function remove(g,u){
  g._damageEnemy(u,u.maxHp*100);
  assert.equal(g.run.sortie,null);
  assert.ok(!g.enemies.includes(u));
}
// The landing guard catches overlapping fire from the first appearance.
for(const rate of [20,30,60,120]){
  for(const n of [3,7,8,11]){
    const [g,u]=deploy(n,1800,g=>{
      g.run.flank=null;
      g.run.sortie=planSortie(g.run,n);
    });
    const full=u.maxHp;
    const duration=u.def.duration;
    const time=g.time;
    assert.ok(!u.exposed && u.guard>duration);
    for(let i=0;i<rate;i++){
      g.time=time+i/rate;
      g._damageEnemy(u,full*.65/rate,0,false);
      g._damageEnemy(u,full*.65/rate,0,true);
      step(g,u,1,rate);
    }
    assert.ok(u.hp>0 && u.hp<full,'An incidental volley erased '+u.kind);
    step(g,u,Math.ceil((duration+.05)*rate),rate);
    assert.ok(u.exposed);
    const hp=u.hp;
    g._damageEnemy(u,full*.01);
    assert.ok(Math.abs((hp-u.hp)/full-.01)<1e-6,'Landing guard did not drop');
    step(g,u,rate*3,rate);
    assert.ok(u.exposed,'A second cast reset the guard');
  }
}
{
  const [g,u]=deploy(3);
  // Focused damage can interrupt even the very first rally.
  for(let frame=0;u.hp>0 && frame<100;frame++){
    g.time+=1/60;
    step(g,u,1);
    g._damageEnemy(u,u.maxHp*5/60);
  }
  assert.ok(u.hp<=0 && !u.rallied);
}
{
  const [g,u]=deploy(7);
  u.stunTimer=.4;
  step(g,u,1);
  assert.ok(u.exposed && !u.landing);
}
assert.equal(deploy(3,0)[0].run.sortie,null);
{
  const [g,u]=deploy(3,6);
  step(g,u,127);
  assert.equal(g.enemies.length,6);
}
{
  const [g,u]=deploy(3);
  const total=g.spawnQueue.length+g.enemies.length;
  const titans=g.spawnQueue.filter(k=>k==='colossus').length;
  step(g,u,88);
  assert.equal(u.escort.length,0);
  step(g,u,35);
  assert.equal(u.escort.length,15);
  assert.equal(g.spawnQueue.length+g.enemies.length,total);
  assert.equal(g.spawnQueue.filter(k=>k==='colossus').length,titans);
  assert.ok(u.escort.every(e=>e.speed>e.def.speed*g.diff.speed*2));
  remove(g,u);
  assert.ok(u.escort.every(e=>Math.abs(e.speed-e.def.speed*g.diff.speed)<1e-8));
}
{
  const [g,u]=deploy(3);
  g.powers.freeze=2.5;
  step(g,u,120);
  assert.equal(u.rallied,false);
  remove(g,u);
}
for(const hz of [30,60,120]){
  const [g,u]=deploy(7);
  g.squad.add(500);
  const count=g.squad.count;
  step(g,u,Math.round(hz*1.35),hz);
  assert.ok(u.height>125 && g.dashWindow());
  assert.equal(g.squad.count,count);
  step(g,u,Math.round(hz*.3),hz);
  assert.ok(g.squad.count<count);
  assert.equal(u.height,0);
  assert.equal(g.hazards.length,0);
  assert.ok(g.lossBreakdown().some(line=>line.src==='Harrier leap'));
}
{
  const [g,u]=deploy(7);
  g.squad.x=575;
  const count=g.squad.count;
  step(g,u,100);
  assert.equal(g.squad.count,count);
}
for(const stun of [false,true]){
  const [g,u]=deploy(7);
  g.addCircleHazard(96,91,25,3,1);
  step(g,u,77);
  assert.ok(u.height>0);
  if(stun){u.stunTimer=.75;step(g,u,1);}
  else remove(g,u);
  assert.deepEqual(g.hazards.map(h=>h.x),[96]);
}
{
  const [g,u]=deploy(8,1800,g=>{
    g.run.sortie.kind='harrier';
    g.run.sortie.x=TWIN.left.centre;
    g.squad.x=TWIN.right.centre;g.squad.y=400;
  });
  for(let i=0;i<98;i++){
    step(g,u,1);
    if(u.y<=520)assert.ok(u.x<TWIN.left.max);
    assert.ok(Number.isFinite(u.x+u.y+u.height));
  }
  assert.ok(u.x>TWIN.right.min && u.y>520);
  assert.deepEqual(g.run.fronts.leaks,[0,0]);
}
{
  const [g,u]=deploy(8);
  g.odCharge=100;
  step(g,u,105);
  assert.equal(g.odCharge,100);
  assert.ok(g.dashWindow());
  step(g,u,19);
  assert.equal(g.odCharge,75);
  assert.equal(g.dashWindow(),false);
  remove(g,u);
  g.squad.fireCd=8;
  g.odPending=25;
  for(let i=0;i<165;i++)g.update(1/60,stationary);
  assert.equal(g.odCharge,100);
}
{
  const [g,u]=deploy(8);
  g.overdrive=3;
  step(g,u,122);
  assert.equal(g.overdrive,1.5);
  assert.equal(g.odCharge,0);
}
for(const perfect of [false,true]){
  const [g,u]=deploy(8);
  g.odCharge=64;
  step(g,u,perfect?102:47);
  assert.equal(g.dashWindow(),perfect);
  g.triggerDash({x:1,y:0});
  step(g,u,1);
  assert.equal(u.siphon,0);
  assert.equal(g.odCharge,perfect?92:64);
  assert.ok(u.stunTimer>0);
}
function bell(){
  return deploy(11,1800,g=>{
    g.run.flank=null;
    g.run.sortie=planSortie(g.run,11);
    g.squad.x=g.run.sortie.x;
    g.squad.add(250);
  });
}
{
  const [g,u]=bell();
  assert.equal(u.kind,'bellkeeper');
  step(g,u,44);
  assert.equal(g.run.sortie.echo,null);
  remove(g,u);
}
{
  // The number of visible damage labels must never change blast damage.
  const outcomes=[true,false].map(hide=>{
    const [g,u]=bell();
    g.hideNumbers=hide;
    g.floatTexts.length=0;
    g.explode(u.x,u.y,64,u.maxHp*.55,[1,.6,.1]);
    return u.hp/u.maxHp;
  });
  assert.ok(outcomes[0]>.45 && outcomes[0]<1);
  assert.equal(outcomes[0],outcomes[1]);
}
{
  // High threat tightens burst mitigation on the next arrival. A pickup
  // mid-encounter never increases the health of a specialist already in play.
  const loss=rank=>{
    const [g,u]=deploy(41,1800,g=>{
      g.run.flank=null;
      g.run.pressure.rank=rank;
      g.run.sortie=planSortie(g.run,41);
    });
    const hp=u.maxHp;
    g.weaponMk+=10;
    g._damageEnemy(u,hp*.8);
    assert.equal(u.maxHp,hp);
    return 1-u.hp/hp;
  };
  const easy=loss(0),hard=loss(5);
  assert.ok(hard>0 && hard<easy && easy<1);
}
for(const hz of [30,60,120])for(const action of ['wait','dash','retreat']){
  const [g,u]=bell();
  const count=g.squad.count;
  step(g,u,69);
  assert.ok(g.run.sortie.echo);
  g._damageEnemy(u,u.maxHp*100);
  assert.equal(g.run.sortie.unit,null);
  assert.ok(!g.dashWindow());
  if(action==='retreat'){g.squad.x=604;g.squad.y=790;}
  for(let frame=0;frame<hz*4;frame++){
    if(action==='dash' && g.dashWindow() && !g.run.dodges)g.triggerDash({x:0,y:-1});
    if(g.squad.dashTimer>0)g.squad.update(1/hz,{x:0,y:0},g);
    tickSortie(g,1/hz,1800);
  }
  assert.equal(g.run.sortie,null);
  assert.equal(g.run.dodges,action==='dash'?1:0);
  assert.equal(g.squad.count<count,action==='wait');
  if(action==='wait')assert.equal(g.lossBreakdown()[0].src,'Bellkeeper shockwave');
}
Math.random=original;
console.log('Specialist rotation, geometry, rally interrupts, leap timing, split decks, tether cuts, recharge and shockwave counters ✓');
