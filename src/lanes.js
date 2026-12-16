import { W, DIVIDER_X, DIVIDER_HALF_W, DIVIDER_Y_MAX, clamp } from './utils.js';
import { randomStream } from './operations.js';

// World X always increases from left to right. A projectile keeps its launch
// lane even if the squad crosses the bridge while the shot is in flight.
export const FORK = 232;
const mirrored = W - FORK;
const half = DIVIDER_HALF_W;
const leftEdge = FORK - half, rightEdge = mirrored + half;
const cut = DIVIDER_Y_MAX;

function corridor(id, min, max, gates = false) {
  return { id, min, max, gates, centre:(min+max)/2,
    muzzleMin:min ? min + 4 : 22, muzzleMax:max === W ? W - 22 : max - 4 };
}

export const STANDARD = {
  left:corridor('left',0,DIVIDER_X-half),
  right:corridor('right',DIVIDER_X+half,W,true),
};
export const TWIN = {
  left:corridor('left',0,leftEdge),
  centre:corridor('centre',FORK+half,mirrored-half,true),
  right:corridor('right',rightEdge,W),
};

const bankAt = (split,x) => split ? (x<FORK?'left':x<mirrored?'centre':'right') : x<DIVIDER_X?'left':'right';
export const laneAt = (g,x) => bankAt(g.run?.split,x);
// Commands during a change refer to the incoming formation. The old rules
// still apply to the last collectible gate until the conveyor is clear.
export const twinControls = r => r.shift?.moving ? r.shift.to : r.split;
export const focusBank = x => Math.sign(TWIN[bankAt(true,x)].centre-W/2);
export const laneBounds = (g,id) => (g.run?.split?TWIN:STANDARD)[id];
export const gateLane = (g,id) => id===(g.run?.split?'centre':'right');
export const onBelt = (g,x) => gateLane(g,laneAt(g,x));
export const canHit = (g,id,e) => e.y>cut || (g.run?.split ? id===(e.x<W/2?'left':'right') : id==='left');

export function steerX(g,prevX,x,y) {
  if(y>=cut)return x;
  const shift=g.run?.shift;
  if (shift?.moving) {
    // The dividers lower for the crossing. Ease the new clearance in so a
    // squad standing on a future rail never jumps sideways on the last frame.
    const t=clamp((shift.progress-.58)/.36,0,1);
    if(!t)return x;
    const bank=bankAt(shift.to,prevX);
    const {min,max}=(shift.to?TWIN:STANDARD)[bank];
    const inset=t*(half+18)-half;
    return clamp(x,min+inset,max-inset);
  }
  const b=laneBounds(g,laneAt(g,prevX));
  return clamp(x,b.min+18,b.max-18);
}

// A tapped bank is a movement order, subject to the same speed, dash and
// wall rules as dragging. The first manual input takes control immediately.
export function frontAxis(g, axis, step=1) {
  const run=g.run, id=run.goTo;
  if (!id) return axis;
  if (axis.x || axis.y || !twinControls(run)) { run.goTo=null; return axis; }
  const s=g.squad;
  if (s.y<cut && bankAt(true,s.x)!==id) return {x:0,y:1};
  const dx=TWIN[id].centre - s.x;
  if(Math.abs(dx)<=step)run.goTo=null;
  return {x:clamp(dx/Math.max(step,.001),-1,1),y:0};
}

export function clampEnemyX(g,e,x) {
  if(e.y>cut)return clamp(x,22,W-22);
  if(!g.run?.split)return clamp(x,22,DIVIDER_X-half-e.radius);
  return e.x<W/2 ? clamp(x,22,leftEdge-e.radius) : clamp(x,rightEdge+e.radius,W-22);
}

export function splitWave(run,n) {
  if(run.mode!=='horde')return false;
  if(n<=10)return n===4||n===8;
  const slot=n%10;
  // One early and two late encounters. Sector starts and boss entrances
  // always use the conventional layout.
  const rng=randomStream(run.seed+'/deck/'+Math.floor((n-1)/10));
  const a=2+Math.floor(rng()*3);
  const b=6+Math.floor(rng()*2);
  const c=b===7?9:8+Math.floor(rng()*2);
  return slot===a||slot===b||slot===c;
}

// Only the natural gap between different decks uses the moving bridge.
// A new run, a direct start or a change of training target snaps to its
// correct, fully assembled deck before the first rendered frame.
export const INTERMISSION_SECONDS=.7;
export const CROSSING_SECONDS=1.4;
export const BELT_SPEED=68;
// The last gate used to be placed 220 units ahead of the formation and
// collected 24 units before contact. Keep that deadline. Accelerate the
// whole belt together so prizes never teleport onto each other.
const CLEAR_LEAD=220;
export const GATE_REACH=24;
const FEED_TIME=(CLEAR_LEAD-GATE_REACH)/BELT_SPEED;
const ease=t=>t*t*(3-2*t);
export function beltStep(g,dt) {
  let step=BELT_SPEED*dt;
  const feed=g.run.feed;
  if(feed){
    const t=feed.progress;
    feed.progress=Math.min(1,t+dt/FEED_TIME);
    step+=feed.extra*(ease(feed.progress)-ease(t));
    if(feed.progress===1)g.run.feed=null;
  }
  return step;
}
export function previewDeck(g) {
  const r=g.run, to=r.nextSplit;
  r.shift=to!==!!r.split ? {to, moving:false, progress:0} : null;
  const last=g.gates.at(-1);
  const extra=last?g.squad.y-CLEAR_LEAD-last.y:0;
  r.feed=extra>0?{extra,progress:0}:null;
}

function clearFire(g) {
  g.bullets.length=g.beams.length=g.delayedBlasts.length=g.vortexes.length=0;
  if(g.trigger)g.trigger.pending.length=0;
}

export function startCrossing(g) {
  const r=g.run;
  if(!r.shift)return;
  // The last gate can use some or all of the normal intermission.
  // Only spend the remainder on combo and power timers while the deck moves.
  r.shift.buffRate=clamp(g.phaseTimer,0,INTERMISSION_SECONDS)/CROSSING_SECONDS;
  r.shift.moving=true;
  r.goTo=null;
  clearFire(g);
  g.gates.length=g.enemyBullets.length=g.hazards.length=0;
  g.audio.bridge?.(r.shift.to);
}

export function moveDeck(g) {
  const shift=g.run.shift;
  if(!shift?.moving)return;
  const t=shift.progress=clamp(1-g.phaseTimer/CROSSING_SECONDS,0,1);
  // Briefly signal the incoming layout before the mechanism engages, then
  // settle on the new deck before any new units or gate labels appear.
  const u=clamp((t-.09)/.81,0,1);
  const p=u*u*(3-2*u);
  g.renderer.moveBridge?.(shift.to?p:1-p);
}

export function configureLanes(g,n) {
  const r=g.run;
  const split=splitWave(r,n);
  if(!!r.split!==split || r.shift?.moving) {
    // Do not carry rounds, vortexes or pending bursts onto a different deck.
    clearFire(g);
    g.renderer.setSplit?.(split);
  }
  r.arrived=r.shift?.moving && r.shift.to===split;
  if(!r.arrived || !split)r.goTo=null;
  r.shift=null;
  r.feed=null;
  r.split=split;
  r.nextSplit=splitWave(r,n+1);
  if(g.squad.y<cut)g.squad.x=steerX(g,g.squad.x,g.squad.x,g.squad.y);
  r.fronts=split ? {
    first:randomStream(r.seed+'/front/'+n)()<.5?0:1,
    leaks:[0,0], titans:0, warning:0,
  } : null;
}

// Keep the total budget unchanged. Divert most of each reinforcement pulse
// to one side, then invert the pressure. Titans take turns on opposing banks.
export function flankX(r,row,col,cols,form,kind,jitter) {
  const f=r.fronts;
  const lead=(f.first+Math.floor(row/18))%2;
  const pivot=Math.round(cols*(row%18<12?.72:.5));
  const near=col<pivot;
  const side=kind==='colossus' ? (f.first+f.titans++)%2 : near ? lead : 1-lead;
  const i=near?col:col-pivot, count=near?pivot:cols-pivot;
  const v=count>1?i/(count-1):.5;
  const width= form===3 ? 112 : 165;
  const shift=form===3?Math.cos(row*.39)*27:0;
  const x=TWIN.left.centre + (v-.5)*width + jitter + shift;
  return side?W-x:x;
}

export const LEAK_LIMIT=12;
export const FRONT_MEDALS=5;
export function breach(g,e) {
  if(!g.run.split || e.crossed || e.y<=cut || e.def.specialist)return;
  e.crossed=true;
  const f=g.run.fronts, side=e.x<W/2?0:1;
  if(++f.leaks[side]===LEAK_LIMIT) {
    f.warning=g.run.waveTime+1.7;
    f.side=side;
    g.audio.fieldWarn?.(0,side?.68:-.68);
  }
}

export function bankFronts(g) {
  const r=g.run, f=r.fronts;
  if(!f || f.banked)return;
  f.banked=true;
  const safe=f.leaks.filter(v=>v<LEAK_LIMIT).length;
  if(!safe)return;
  const bonus=safe*FRONT_MEDALS;
  r.frontMedals=(r.frontMedals||0)+bonus;
  g.save.medals+=bonus;
  g.addFloatText(g.squad.x,g.squad.y,106,(safe===2?'BOTH FRONTS HELD':'FRONT HELD')+'  +'+bonus+' MEDALS','#ffe392',18);
  g.audio.gateTick(2);
}

// Read the two leading edges once per HUD refresh. Late survivors on the
// apron are valid targets for either bank, independent of their origin.
export function frontReadout(g) {
  const f=g.run.fronts;
  let left=0,right=0,l=-1100,r=-1100;
  for(const e of g.enemies) {
    if(e.y>cut)continue;
    if(e.x<W/2){ left++; l=Math.max(l,e.y); }
    else { right++; r=Math.max(r,e.y); }
  }
  const id=bankAt(twinControls(g.run),g.squad.x);
  if (!f) return {left,right,id};
  const exposed=id==='right'?l:id==='left'?r:Math.max(l,r);
  const danger=exposed>295;
  const side=exposed===l?'left':'right';
  return {left,right,id,danger,side,
    note:f.warning>g.run.waveTime ? (f.side?'Right':'Left')+' front breached' :
      g.run.waveTime<3.4 ? 'Twin Rifts · Gates in centre' :
      danger ? 'Defend the '+side+' front' :
      !g.spawnQueue.length && left+right>0 && (!left||!right) ? 'Sweep '+(left?'left':'right')+'  /  '+(left+right)+' remaining' :
      g.wave===4 && g.run.waveTime<11 ? 'Hold the line · +5 medals per front' : ''};
}
