// Standalone simulation checks for Horde pacing, adaptation and siege damage.
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
import { Enemy } from '../src/entities.js';
import { adaptHorde, hordeHealth, siegeHit, supplyChance, warpScale } from '../src/pressure.js';
import { waveScale } from '../src/utils.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' vs '+b);
function session(seed, wave=1) {
  const g=fixture(seed);
  g.autoDraft=true;
  g.startRun(wave);
  return g;
}

const random=Math.random;

// The adaptive director must not silently rebalance missions or the Range.
for(const mode of ['op','daily','range']) {
  const g=fixture('pressure/'+mode);
  if(mode==='range') g.startRange('rifle');
  else {g.plan.mode=mode;g.startRun();}
  assert.equal(g.run.mode,mode);
  assert.equal(g.run.pressure,undefined);
  assert.equal(g.diff.colossusHp,undefined);
  close(supplyChance(g,{elite:true}),.076*g.stats.dropMult);
}

{
  const g=session('pressure/drops');
  assert.equal(g.run.pressure.rank,0);
  assert.equal(g.run.pressure.next,4);
  close(g.diff.hp,hordeHealth(1));
  const dps=g._buildDps();
  g.overdrive=4;
  g.powers.rapid=4;
  g.quickdraw=4;
  close(g._buildDps(),dps);
  for(let i=0;i<100;i++)g.addXp(g.xpNext);
  assert.equal(g.level,2);
  g.startWave(2);
  for(let i=0;i<100;i++)g.addXp(g.xpNext);
  assert.equal(g.level,4);

  // Even perfect luck cannot keep generating supplies on every kill.
  g.run.lootRandom=()=>0;
  const dropCount=()=>g.pickups.filter(pk=>pk.kind==='power').length;
  const killBrute=()=>{
    const e=new Enemy('brute',100,80,g.diff);
    g.enemies.push(e);
    g.killEnemy(e);
  };
  close(supplyChance(g,new Enemy('brute',100,80,g.diff)),.005*g.stats.dropMult);
  killBrute();
  killBrute();
  assert.equal(dropCount(),1);
  g.run.time+=2;
  killBrute();
  assert.equal(dropCount(),2);
}

// Compare the same encounter at two power levels. The stronger build keeps
// a real advantage, and a powerful new draft gets a grace period.
function probe(opts={}) {
  const game={run:{mode:'horde',rules:new Set()},stats:{bossDmg:1},squad:{count:100},dronePower:0,...opts};
  return (wave,power,losses=0)=>{
    game.wave=wave;
    game._buildDps=()=>power/4;
    game.diff=waveScale(wave);
    adaptHorde(game,losses);
    return {...game.run.pressure,...game.diff};
  };
}
{
  const normal=probe(), stacked=probe(), surge=probe();
  for(let wave=1;wave<=34;wave++) {
    const power=hordeHealth(wave)*50000;
    const a=normal(wave,power);
    const b=stacked(wave,power*3);
    const c=surge(wave,wave<4?power:power*1000);
    assert.equal(a.rank,Math.min(5,Math.floor((wave-1)/3)));
    assert.equal(a.changed,Number(wave>1 && wave<=16 && wave%3===1));
    assert.equal(a.streak,Math.min(3,Math.max(0,Math.floor((wave-16)/3))));
    assert.ok(a.hp>0 && Number.isFinite(a.hp));
    assert.ok(b.hp>=a.hp && b.hp<3*a.hp);
    if(wave<=4)close(a.hp,c.hp);
    if(wave===7)assert.ok(c.hp>a.hp);
  }
  for(let wave=35;wave<=52;wave++) {
    const p=normal(wave,120,100);
    close(p.hp,hordeHealth(wave));
    if(wave===52)assert.equal(p.rank,0);
  }
}

{
  const squad={count:75};
  const play=probe({squad});
  play(14,100000);
  for (const [w,n,lost] of [[15,153,3],[16,747,345],[17,2196,411]]) {
    squad.count=n;
    const p=play(w,hordeHealth(w)*480,lost);
    assert.equal(p.rank,w===17?1:0);
  }
  // Actual collapse gets relief at the next review.
  for(let w=18;w<=20;w++) {
    squad.count=Math.ceil(squad.count*.4);
    assert.equal(play(w,100,3000).rank,w===20?0:1);
  }
}

{
  const squad={count:600};
  const play=probe({squad});
  let before;
  for(let w=1;w<=7;w++)before=play(w,9e6);
  squad.count=320;
  const recovery=play(8,8e6,340);
  assert.equal(recovery.rank,2);
  assert.equal(recovery.hp,before.hp);
  assert.ok(recovery.hp>=hordeHealth(8));
}
{
  const hull=(y=0)=>({def:{colossus:true},maxHp:1000,y});
  const salvo=hull();
  const single=siegeHit(hull(),1000,0);
  const approach=siegeHit(hull(-320),1000,0);
  assert.ok(approach>0 && approach<single);
  const burst=Array.from({length:10},()=>siegeHit(salvo,100,0));
  close(burst.reduce((a,b)=>a+b),single);
  assert.ok(burst.every(d=>d>0));
  assert.ok(burst[0]>burst[9]);
  assert.ok(siegeHit(salvo,100,2)>burst[9]);
  assert.ok(siegeHit(hull(),2000,0)>single);
  const splash=hull();
  assert.ok(siegeHit(splash,1000,0,true)<single);
  close(siegeHit(splash,1000,0),single);
  const g=session('pressure/expose');
  g.startWave(5);
  const e=new Enemy('colossus',100,-180,g.diff);
  close(e.maxHp,g.diff.colossusHp);
  for(let t=0;t<330;t++)e.update(1/30,g);
  assert.equal(e.exposed,true);
  assert.ok(siegeHit(e,10,11)>10);
  close(siegeHit(e,10,11),10);
  assert.ok(siegeHit(e,10,11.2)>10);
}

{
  const g=session('opening');
  assert.ok(!g.gates.some(gate=>gate.slot.weapon==='sniper'));
  g.startWave(2);
  const e=new Enemy('colossus',100,-120,g.diff);
  e.atkCd=0;
  for(let i=0;i<60;i++)e.update(1/30,g);
  assert.deepEqual(g.hazards.map(h=>h.dur),[1.55,1.55]);
  e.atkCd=0;
  for(let i=0;i<60;i++)e.update(1/30,g);
  assert.deepEqual(g.hazards.slice(2).map(h=>h.dur),[1.25,1.25,1.25]);
}

{
  const g=session('frenzy');
  g.duos.add('blood_frenzy');
  g.roll=()=>.1;
  const before=g.squad.count;
  for(let i=0;i<2;i++){
    const target=new Enemy('brute',100,50,g.diff);
    for(let j=0;j<50;j++)g._damageEnemy(target,1,2,true);
    assert.equal(g.squad.count,before+i+1);
  }
}

// Warp points may outlive an old save format. A legacy warp gets a usable
// formation at its destination and a fresh review window, like a snapshot.
for (const [output,relief] of [[5,.55],[72,.20],[110,0]]) {
  const warp=probe({warpSource:'snapshot',runStartWave:11});
  for (let wave=11;wave<=13;wave++) {
    const base=hordeHealth(wave);
    const p=warp(wave,base*output);
    close(p.hp,base*(1-relief*(13-wave)/2));
    assert.equal(p.rank,0);
  }
}
for(const wave of [11,21,31,51,101]) {
  const g=session('pressure/warp/'+wave,wave);
  assert.equal(g.warpSource,'fallback');
  close(g.diff.hp,hordeHealth(wave));
  assert.equal(g.run.pressure.next,wave+3);
  const output=g._buildDps()*4/g.diff.hp;
  assert.ok(Number.isFinite(output)&&output>60,'legacy wave '+wave+' output '+output);
  g.startWave(wave+10);
  const before=g._buildDps();
  g.startRun(wave+10);
  assert.equal(g.warpSource,'snapshot');
  assert.equal(g.run.pressure.rank,0);
  assert.equal(g.run.pressure.next,wave+13);
  close(g._buildDps(),before);
}
for(const wave of [1,4,10,25,50,100,250,1000,12000,40000]) {
  assert.ok(hordeHealth(wave+1)>hordeHealth(wave));
  assert.ok(Number.isFinite(warpScale(wave)));
}
Math.random=random;
console.log('Horde progression, supplies, siege damage and warp pressure OK');
