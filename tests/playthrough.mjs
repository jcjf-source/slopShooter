// Exercise the full combat loop at a fixed 30 Hz using the actual mission rules.
// This is a tuning tool, not an assertion that every strategy must win.
import { patrol } from './fronts.mjs';
import { Game } from '../src/game.js';
import { OPERATIONS, KITS, randomStream } from '../src/operations.js';
import { getStatSynergy, ASCENSION_NODES, UPGRADES } from '../src/data.js';
import { fmtNum, dist2, clamp } from '../src/utils.js';

const dummy = new Proxy({},{get:()=>()=>{}});
globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
const [mode='op',runs='1',filter='',maxWave='15']=process.argv.slice(2);
const cases=mode==='op'?OPERATIONS:mode==='daily'?[{id:'today'}]:KITS;
const max=Number(maxWave);
const rate=+(process.env.HZ||30);
const rng=Math.random;
for (let i=0;i<Number(runs);i++) for(const m of cases) {
  if(filter && !filter.split(',').includes(m.id))continue;
  Math.random=randomStream('test/'+m.id+'/'+i);
  const g=new Game({setBiome(){},updateCamera(){},pushStreak(){},scroll:0,overdrive:0,chromatic:0,bossDanger:0},{},dummy,dummy);
  g.plan={mode,kit:m.id,op:m.id,heat:process.env.HEAT?.split(',')||[],tier:Number(process.env.TIER||0)};
  if(mode==='horde')g.save.kills=m.unlock||0;
  if(process.env.MID_ACCOUNT){
    for(const u of UPGRADES)g.save.up[u.id]=Math.min(6,u.max-1);
  }
  if(process.env.MAX_ACCOUNT) {
    for(const u of UPGRADES)g.save.up[u.id]=u.max;
    for(const n of ASCENSION_NODES)g.save.asc[n.id]=n.max;
  }
  g.autoAim=true;
  g.autoDraft=true;
  g.autoRecruit=true;
  if(process.env.HIGH_RISK){
    const pick=g.chooseRoute.bind(g);
    g.chooseRoute=()=>pick(1);
  }
  g.startRun(1);
  if(process.env.RESERVE)g.swapWeapon();
  const axis={x:0,y:0},input={axis:()=>axis,touch:{active:false},pointer:{}};
  let wave=g.wave,peak=0,maxStep=0, lastTime=0, lastDetails=0, maxBullets=0;
  const begin=performance.now();
  for(let t=0;t<rate*Math.max(500,max*48) && g.state==='playing' && g.wave<=max;t++){
    const sq=g.squad;
    let tx=195+90*Math.sin(t/rate*1.45),ty=690;
    const relay=g.run.link;
    const near=g.enemies.some(e=>e.y>540);
    const gate=g.gates.find(p=>p.y>=(process.env.TARGET_GATES?408:535)&&p.y<=sq.y+30&&(!p.slot.weapon||p.slot.weapon===g.weaponId)
      &&getStatSynergy(g.weaponId,p.slot.def.id)!=='nerf');
    if(g.run.split)tx=patrol(g);
    if(gate&& !near){tx=gate.cx;ty=650;}
    else if(relay?.t>0&&!near){tx=relay.x;ty=relay.y;}
    if(g.drawWindow>.1 && (g.run.mission?.goal==='quickdraws'||process.env.SWAP))g.swapWeapon();
    if(g.odCharge>=100 && (g.boss||g.enemies.length>125))g.triggerOverdrive();
    let evade=g.lastStand>0;
    for(const h of g.hazards){
      if(h.t>.34)continue;
      if(h.kind==='circle' && dist2(sq.x,sq.y,h.x,h.y)<(h.r+12)**2)evade=true;
      if(h.kind==='beam' && Math.abs((sq.x-h.x1)*(h.y2-h.y1)-(sq.y-h.y1)*(h.x2-h.x1))<28*Math.hypot(h.y2-h.y1,h.x2-h.x1))evade=true;
    }
    if(evade||g.enemyBullets.some(b=>dist2(b.x,b.y,sq.x,sq.y)<57*57)){
      if(g.run.split){
        tx=patrol(g);
        if(sq.dashCd<=0){
          // Do not let incoming shots keep steering the pilot away from
          // the last occupied bank. Dodge towards it or along the bank.
          const across=Math.abs(tx-sq.x)>124;
          g.triggerDash(across?{x:Math.sign(tx-sq.x),y:0}:{x:0,y:sq.y>699?-1:1});
        }
      }else{
        tx=sq.x>190?54:339;
        if(sq.dashCd<=0)g.triggerDash({x:Math.sign(tx-sq.x),y:0});
      }
    }
    const dist=Math.max(15,Math.hypot(tx-sq.x,ty-sq.y));
    axis.x=clamp((tx-sq.x)/dist,-1,1);
    axis.y=clamp((ty-sq.y)/dist,-1,1);
    const frame=process.env.PROFILE ? [g.enemies.length,g.bullets.length,g.delayedBlasts.length,g.enemyBullets.length,g.pickups.length,g.kills,g.squad.count] : null;
    const start=performance.now();
    g.update(1/rate,input);
    peak=Math.max(peak,g.enemies.length);
    maxBullets=Math.max(maxBullets,g.bullets.length);
    if(process.env.DETAIL && (g.run.time-lastDetails>=5||g.state==='over')){
      const n=g.enemies.length, b=g.boss;
      const e=g.enemies.filter(r=>r.def.colossus)[0]||[...g.enemies].sort((a,b)=>b.y-a.y)[0];
      console.log(' w'+g.wave, Math.round(g.run.waveTime||0)+'s',n+' live',g.bullets.length+' shots',
        e?[e.kind,Math.round(e.x),Math.round(e.y),fmtNum(e.hp)+'/'+fmtNum(e.maxHp)].join(' '):'clear',
        b?'boss '+b.phase+' '+fmtNum(b.hp)+'/'+fmtNum(b.maxHp):'', 'troops '+fmtNum(g.squad.count),
        'dps '+fmtNum(g.estimateDps()*4), 'lvl '+g.level,'slow '+g.powers.freeze.toFixed(1));
      lastDetails=g.run.time;
    }
    const elapsed=performance.now()-start;
    if(frame && elapsed>=10)console.log('Slow',elapsed.toFixed(1)+'ms','W'+g.wave,'t'+t,g.weaponId,
      'enemies',frame[0],'shots',frame[1],'blasts',frame[2],'incoming',frame[3],'drops',frame[4],
      'deaths',g.kills-frame[5],'soldiers',fmtNum(frame[6]),'->',fmtNum(g.squad.count));
    maxStep=Math.max(maxStep,elapsed);
    if(!Number.isFinite(g.score+g.estimateDps()+g.coins+g.xp))throw Error('Non-finite result');
    if(wave!==g.wave) {
      if(process.env.TRACE==='1')console.log(g.weaponId,'MK'+g.weaponMk,g.dronePower+'d',g.weaponRar+'r', 'wave',wave,'time',(g.run.time-lastTime).toFixed(2),'soldiers',fmtNum(g.squad.count),'damage',fmtNum(g.estimateDps()),'hp',fmtNum(g.diff.hp),'level',g.level,'threat',g.run.pressure?.rank??'-','fronts',g.run.split?2:1);
      lastTime=g.run.time;
      wave=g.wave;
    }
  }
  if(process.env.DETAIL||process.env.TRACE==='1')console.log('losses', g.lossBreakdown(), 'perks',g.perkLevels,'stats',g.stats);
  const r=g.run;
  console.log(m.id.padEnd(10),i+1,r.won?'win':g.state,'W'+g.wave,'★'+r.stars,Math.round(r.time)+'s','K'+g.kills,'link'+r.links,'gate'+r.gates,'flank'+r.intercepts,'perf'+r.dodges,'qd'+r.quickdraws,'clean'+r.clean,'combo'+r.combo,'OD'+r.drives,'up'+r.upgraded,
    'cmd'+g.level,'sq'+fmtNum(g.squad.count),'peak'+peak,'shots'+maxBullets,'worst'+Math.round(maxStep)+'ms',Math.round((performance.now()-begin)/100)/10+'s');
}
Math.random=rng;
