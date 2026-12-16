import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
import { bankKills, cleanPlan, clearWave, dailyBreach, draftPool, EVOLUTIONS, GOALS, HEAT_VALUE, KITS,
  kitAvailable, MASTERY, mastery, MISSIONS, newArchive, starReward, starsIn } from '../src/operations.js';
import { ASCENSION_NODES, DUO_SYNERGIES, LEVEL_PERKS, MAX_MULTI, UPGRADES, WEAPON_MAP } from '../src/data.js';
import { MAX_ARMY } from '../src/entities.js';
const original=Math.random;
const all=MISSIONS.flat();
assert.equal(all.length,36);
assert.equal(new Set(all.map(m=>m.id)).size,36);
for (const m of all){
  assert.ok(WEAPON_MAP[m.kit] && WEAPON_MAP[m.reserve] && m.reserve!==m.kit);
  assert.ok(GOALS[m.goal] && m.count>0 && m.par>m.waves*10);
  assert.ok(m.heat.every(d=>HEAT_VALUE[d]));
  assert.equal(m.heat.length,new Set(m.heat).size);
  assert.ok(m.goal!=='quickdraws'||m.heat.includes('orbit')||m.tier===2);
  const g=fixture(m.id);
  g.plan={mode:'op',op:m.baseId,tier:m.tier};
  const config=()=>{
    g.startRun(11);
    return [g.run.seed,g.wave,g.run.kit,g.weaponId,g.reserveId,g.squad.count,g.weaponMk,
      g.weaponRar,g.swapDelay,g.stats,g.biome.name,g.gates.map(p=>[p.slot.def.id,p.slot.rar]),
      g.spawnQueue.slice(0,48),draftPool(g).map(c=>c.id)];
  };
  const fresh=config();
  assert.equal(g.run.mission.id,m.id);
  assert.equal(g.wave,1);
  g.save.kills=2000000;
  g.save.archive.kits[m.kit].kills=100000;
  for(const u of UPGRADES)g.save.up[u.id]=u.max;
  for(const u of ASCENSION_NODES)g.save.asc[u.id]=u.max;
  assert.deepEqual(config(),fresh,m.id+' supplied kit must ignore permanent boosts');
  const end=(time,goal,expected,extra)=>{
    g.startWave(m.waves);
    assert.equal(g.boss.def.name!==undefined,true);
    const r=g.run;
    r.time=time;
    r[m.goal]=goal;
    r.lossesThisWave=1;
    g.score=123456;
    assert.equal(clearWave(g),true);
    assert.equal(r.stars,expected);
    assert.equal(r.rewards,extra*starReward(m));
    const before=structuredClone(g.save.archive);
    assert.equal(clearWave(g),false);
    assert.deepEqual(g.save.archive,before);
    g.finishRun(true);
    const paid=g.save.medals;
    g.finishRun(true);
    assert.equal(g.save.medals,paid);
    assert.equal(g.save.bestWave,1);
    assert.equal(g.save.bestScore,0);
    assert.deepEqual(g.save.unlockedSectors,[1]);
  };
  end(m.par+.01,m.count-1,1,1);
  g.startRun();
  end(m.par,m.count-1,2,1);
  g.startRun();
  end(m.par-.2,m.count,3,1);
  g.startRun();
  end(m.par,m.count,3,0);
  assert.equal(g.save.cores,1);
  assert.equal(g.save.archive.ops[m.id].time,m.par-.2);
  assert.equal(starsIn(g.save),3);
}
console.log('36 independent operations, supplied gear, seeded waves, par thresholds and one-time payouts ✓');

{
  const d=t=>dailyBreach(new Date(t));
  assert.deepEqual(d('2026-12-16T00:00:00Z'),d('2026-12-16T23:59:59Z'));
  assert.notEqual(d('2026-12-16T23:59:59Z').id,d('2026-12-17T00:00:00Z').id);
  const g=fixture('daily');
  g.plan={mode:'daily'};
  for(let i=0;i<65;i++){
    const m=d(Date.UTC(2026,0,i+1));
    assert.ok(GOALS[m.goal] && m.kit!==m.reserve);
    g.startRun();
    g.run.mission=m;
    g.wave=m.waves;
    g.run[m.goal]=m.count;
    g.run.time=m.par;
    clearWave(g);
    assert.equal(g.run.stars,3);
    assert.equal(g.run.rewards,210);
    g.finishRun(true);
  }
  assert.equal(Object.keys(g.save.archive.daily).length,32);
  assert.equal(g.save.archive.daily['2026-01-01'],undefined);
  assert.equal(starsIn(g.save),0);
  assert.equal(g.save.cores,65);
  assert.deepEqual(newArchive(g.save.archive),g.save.archive);
}
{
  const g=fixture('rewards');
  for(let i=0;i<6;i++)g.save.archive.ops[all[i].id]={stars:3};
  assert.ok(KITS.every(k=>kitAvailable(g.save,k)));
  g.startRun();
  let rank=0;
  for(const limit of MASTERY){
    g.kills=limit-1;bankKills(g);
    assert.equal(mastery(g.save,'rifle'),rank);
    g.kills++;bankKills(g);bankKills(g);
    assert.equal(mastery(g.save,'rifle'),++rank);
  }
  assert.equal(g.save.kills,75000);
  assert.equal(g.save.medals,690);
  g.startRun();
  assert.ok(Math.abs(g.swapDelay-1.8)<1e-9);
  assert.equal(g.drawDuration,3);
}
console.log('UTC daily rotation, 32-day history, roster unlocks, mastery and banking ✓');

for(const evolution of EVOLUTIONS){
  const g=fixture('evolve');
  g.startRun();
  for(let n=1;n<=3;n++){
    for(const id of evolution.req)g._applyPerk(LEVEL_PERKS.find(p=>p.id===id));
    assert.equal(g.duos.has(evolution.duo),n>=2);
  }
  assert.equal(draftPool(g)[0],evolution);
  g._applyPerk(evolution);
  assert.ok(!draftPool(g).includes(evolution));
  assert.equal(g.save.archive.evolved[evolution.id],true);
  assert.equal(g.save.archive.duos[evolution.duo],true);
}
{
  const g=fixture('limit');
  g.startRun();
  for(const p of [...LEVEL_PERKS,...EVOLUTIONS])g.perkLevels[p.id]=p.max;
  const offers=draftPool(g);
  assert.equal(offers.length,3);
  assert.ok(offers.every(o=>o.limit));
  g._applyPerk(offers[0]);
  assert.equal(g.weaponMk,3);
}
console.log('All duo combinations, evolutions and overflowing draft pool ✓');

{
  const g=fixture('warp');
  g.startRun();
  g.squad.add(157);
  g.equipWeapon('laser',true);
  g.addDrones(4);
  for(const id of ['burn','cryo_nova','heavy','overclock','supercrit','gate_amp']){
    const perk=LEVEL_PERKS.find(p=>p.id===id);
    for(let i=0;i<3;i++)g._applyPerk(perk);
  }
  g._applyPerk(EVOLUTIONS[0]);
  g.startWave(11);
  const expected={weapon:g.weaponId,reserve:g.reserveId,mk:g.weaponMk,drones:g.dronePower,
    size:g.squad.count,damage:g.stats.damage,fireRate:g.stats.fireRate,crit:g.stats.crit,gate:g.stats.gatePower};
  const snap=g.save.warpSnaps[11];
  assert.ok(snap.power>1);
  g.save=g.loadSave();
  g.startRun(11);
  assert.equal(g.warpSource,'snapshot');
  assert.deepEqual({weapon:g.weaponId,reserve:g.reserveId,mk:g.weaponMk,drones:g.dronePower,
    size:g.squad.count,damage:g.stats.damage,fireRate:g.stats.fireRate,crit:g.stats.crit,gate:g.stats.gatePower},expected);
  assert.equal(g.perkLevels.whiteout,1);
  assert.ok(g.duos.has(DUO_SYNERGIES[0].id));
  assert.ok(g.perks.chain>=2);
  assert.equal(g.medalsEarned(),0);
  g.startWave(51);
  assert.ok(g.canAscend() && g.ascendNow()>0);
  g.startRun(51);
  assert.equal(g.canAscend(),false);
  assert.equal(g.ascendNow(),0);
  assert.equal(g.medalsEarned(),0);
  g.startWave(52);
  assert.equal(g.canAscend(),true);
  clearWave(g);
  assert.ok(g.medalsEarned()<30);
  const unsafe={
    ...snap,level:-1,pendingDrafts:999,duos:['invalid',DUO_SYNERGIES[0].id],
    perkLevels:{burn:800,cryo_nova:'2',invalid:true},split:{damage:'NaN',critBase:Infinity},
    count:1e100, drones:9000, rar:65,stats:{dashCd:-1,armor:80,multi:600,damage:-90,fireRate:0,gatePower:-1},
  };
  g.save=g.loadSave({bestWave:71,medals:199,up:{bad:5,damage:-1},ach:{extra:true},asc:[],
    plan:{mode:'evil',kit:'sniper',reserve:'rifle',heat:['rush','rush','bogus']},
    unlockedSectors:[11,11,14,21,5001,'1'],warpSnaps:{11:unsafe,21:{v:1,weaponId:[]}},
  });
  assert.equal(g.save.medals,199);
  assert.equal(g.save.ascWave,71);
  assert.equal(g.save.plan.mode,'horde');
  assert.equal(g.save.plan.kit,'rifle');
  assert.deepEqual(g.save.plan.heat,['rush']);
  assert.deepEqual(g.save.up,{});
  assert.deepEqual(g.save.ach,{});
  assert.deepEqual(g.save.unlockedSectors,[1,11,21]);
  assert.deepEqual(g.save.warpSnaps[11].perkLevels,{burn:5});
  assert.deepEqual(g.save.warpSnaps[11].duos,[DUO_SYNERGIES[0].id]);
  g.plan=cleanPlan(g.save,g.save.plan);
  g.autoDraft=true;
  g.startRun(11);
  assert.equal(g.squad.count,MAX_ARMY);
  assert.ok(g.dronePower<=72 && g.drones.length<=18 && g.stats.multi<=MAX_MULTI);
  assert.ok(Number.isFinite(g.estimateDps()) && g.estimateDps()>0);
  assert.ok(g.stats.dashCd>0);
  g.startRun(21);
  assert.equal(g.warpSource,'fallback');
  assert.ok(g.squad.count>0 && Number.isFinite(g.estimateDps()));
  localStorage.setItem('squadSurgeV2','{');
  assert.deepEqual(g.loadSave().unlockedSectors,[1]);
}
console.log('Warp restores, legacy saves, invalid data recovery and ascension safeguards ✓');
{
  const g=fixture('endgame');
  g.startRun();
  g.startWave(100);
  g.boss=null;g.spawnQueue.length=0;g.enemies.length=0;
  g._updateDirector(1/60);
  assert.equal(g.state,'victory');
  assert.equal(g.save.archive.victories,1);
  g.overrun();
  assert.equal(g.state,'playing');
  g._updateDirector(3);
  g._updateDirector(1);
  assert.equal(g.state,'route');
  g.chooseRoute(1);
  assert.equal(g.wave,101);
  assert.ok(g.save.warpSnaps[101]);
  assert.equal(clearWave(g),false);
  assert.equal(g.save.archive.victories,1);
  g.gameOver();
  assert.equal(g.run.paid,true);
}
console.log('Core breach, Overrun and extraction ✓');
Math.random=original;

{
  const {courses,settleRoute,sectorStrike,routeProgress}=await import('../src/routes.js');
  const {tickField}=await import('../src/director.js');
  const {BIOMES}=await import('../src/utils.js');
  const rng=Math.random;
  for(let id=0;id<BIOMES.length;id++){
    const g=fixture('hazards/'+id);
    g.startRun(1);
    g.wave=10;
    g._nextWave();
    assert.equal(g.state,'route');
    const [normal,danger]=g.routeOptions;
    assert.notEqual(normal.world,danger.world);
    assert.notEqual(normal.goal,danger.goal);
    assert.deepEqual(courses(g,11),g.routeOptions);
    danger.world=id;
    g.chooseRoute(1);
    assert.equal(g.state,'playing');
    assert.equal(g.biome,BIOMES[id]);
    assert.equal(g.run.modifier,'sector');
    g.run.strike=.1;
    tickField(g,.11);
    assert.ok(g.hazards.length>=1 && g.hazards.length<=5);
    assert.ok(g.hazards.every(h=>h.sector===id && h.t>1));
    g._updateHazards(.1);
    if(id===4)assert.notEqual(g.squad.x,200);
    for(let i=0;i<130;i++)g._updateHazards(1/60);
    assert.equal(g.hazards.length,0);
    sectorStrike(g);
    assert.ok(g.hazards.length);
    const p=g.run.route;
    g.run[p.goal]=p.base+p.count;
    assert.ok(routeProgress(g.run).includes('✓'));
    const medals=g.save.medals;
    settleRoute(g);
    assert.equal(g.save.cores,0);
    g.wave=20;
    settleRoute(g);
    settleRoute(g);
    assert.equal(g.save.cores,1);
    assert.equal(g.save.medals-medals,p.reward);
    assert.deepEqual(g.loadSave().archive.sectors[id],{cleared:1,completed:1,dangerous:1});
    g.autoDraft=true;
    g._nextWave();
    assert.equal(g.wave,21);
    assert.equal(g.run.route.dangerous,false);
    g.wave=30;
    settleRoute(g);
    assert.equal(g.save.cores,1);
    assert.equal(g.save.medals-medals,p.reward);
  }
  Math.random=rng;
}
console.log('Seven route hazards, deterministic choices, automatic routing and one-time sector rewards ✓');
