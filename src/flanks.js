import { randomStream } from './operations.js';
import { Enemy } from './entities.js';
import { clamp } from './utils.js';

// A short diversion of the incoming wave. These units already count towards
// the horde. Neither a full field nor a missed intercept can stall the wave.
const groups=[
  {name:'Rush', pattern:['runner','runner','runner','brute','runner','zombie'], size:24},
  {name:'Phalanx', pattern:['tank','zombie','brute','zombie','shooter'], size:15},
  {name:'Volley', pattern:['runner','shooter','zombie','shooter','runner'], size:20},
];
const warning=2.35, windowTime=4;

export function planFlank(run,n) {
  if(n<6 || n%5===0 || run.mission)return null;
  const sector=Math.floor((n-1)/10);
  const random=randomStream(run.seed+'/flanks/'+sector);
  const early=1+Math.floor(random()*4);
  const late=6+Math.floor(random()*4);
  const slot=n%10;
  const third=early===2?3:2;
  if(!sector ? slot!==6 && slot!==9 : slot!==early && slot!==late && !(slot===third && run.route?.dangerous))return null;
  const roll=randomStream(run.seed+'/flank/'+n);
  const group=groups[n===6?0:Math.floor(roll()*groups.length)];
  const east=roll()>=.5;
  return {group,x:run.split?(east?531:109):(east?274:98),y:0,at:4.6+roll()*2.5,
    stage:'waiting',t:0,targets:[],left:0};
}

export function tickFlank(g,dt,maxLive) {
  const r=g.run,f=r.flank;
  if(!f)return;
  const pan=f.x<160?-.71:f.x>400?.71:.42;
  if(f.stage==='waiting') {
    if(r.waveTime<f.at)return;
    f.stage='warning';
    f.t=warning;
    f.y=Math.min(282,g.squad.y-220);
    g.audio.flank?.('open',pan);
    return;
  }
  f.t-=dt;
  if(f.stage==='warning' && f.t<=0) {
    const count=Math.min(f.group.size,maxLive-g.enemies.length);
    if(count<6){r.flank=null;return;}
    // Reserve the same number of ordinary spawns, leaving all titans in place.
    for(let i=g.spawnQueue.length-1;i>=0 && f.left<count;i--) {
      if(g.spawnQueue[i]==='colossus')continue;
      g.spawnQueue.splice(i,1);
      f.left++;
    }
    if(!f.left){r.flank=null;return;}
    for(let i=0;i<f.left;i++){
      const col=i%5-2,row=Math.floor(i/5);
      const x=f.x+col*24+(row%2?8:-8),y=f.y-row*26-Math.abs(col)*8;
      const type=f.group.pattern[i%f.group.pattern.length];
      const unit=new Enemy(type,x,y,g.diff,r.enemyRandom);
      unit.atkCd=.72+row*.095;
      f.targets.push(unit);
      g.enemies.push(unit);
    }
    f.stage='active';
    f.t=windowTime;
    g.spawnRing(f.x,f.y,120,[1,.18,.055],.41);
    g.renderer.flash?.(f.x,f.y,[1,.095,.05],3.7);
    g.audio.flank?.('arrive',pan);
  } else if(f.stage==='active') {
    let left=0,x=0,y=0;
    for(const e of f.targets)if(e.hp>0){left++;x+=e.x;y+=e.y;}
    f.left=left;
    if(!left) {
      f.stage='cleared';
      f.t=1.16;
      f.targets.length=0;
      r.intercepts++;
      g.weaponMk+=2;
      g.score+=750*g.wave;
      g.spawnRing(f.x,f.y,162,[.1,1,.8],.43);
      g.audio.flank?.('clear',pan);
    } else if(f.t<=0)r.flank=null;
    else {f.x=x/left;f.y=y/left;}
  } else if(f.stage==='cleared' && f.t<=0)r.flank=null;
}

export function drawFlank(renderer,f,time) {
  if(f.stage==='warning'){
    const amount=clamp(1-f.t/warning,0,1);
    const radius=39+amount*36;
    const {x,y}=f;
    renderer.pushRing(x,y,radius,1,.14,.029,.9);
    renderer.pushRing(x,y,radius*(.94-.21*amount),1,.5,.12,.7);
    renderer.pushGlow(x,y,10,35+amount*25,1,.06,.014,.75);
    const n=renderer.qualityLevel===0?8:16;
    for(let i=0;i<n;i++){
      const a=i*2*Math.PI/n+time*1.8;
      const h=6+amount*(21+Math.cos(2*a)*7);
      const px=x+Math.cos(a)*radius,py=y+Math.sin(a)*radius;
      renderer.pushStreak(px,py,h,0,0,1,3,h,1,.24,.06,.94);
    }
  } else if(f.stage==='active') {
    for(const e of f.targets)if(e.hp>0)renderer.pushGlow(e.x,e.y,3,24,1,.105,.021,.73);
  }
}
