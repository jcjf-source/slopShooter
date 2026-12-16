import { BIOMES, DIVIDER_X, DIVIDER_HALF_W, DIVIDER_Y_MAX, clamp, dist2 } from './utils.js';
import { GOALS, randomStream } from './operations.js';

// Each high-risk course follows one readable rhythm for the whole sector.
// Every mark uses the ordinary hit test, dash window and damage limits.
export const SECTORS=[
  {art:'foundry', threat:'Lock grid', rule:'Two tracking lines cross at your last position.'},
  {art:'bay', threat:'Tidal sweep', rule:'Three parallel waves sweep from front to back.'},
  {art:'toxic', threat:'Spore bloom', rule:'A toxic burst spreads to both sides.'},
  {art:'solar', threat:'Sunfall', rule:'A chain of impacts follows your direction of travel.'},
  {art:'void', threat:'Gravity well', rule:'A vortex pulls the squad towards a delayed blast.'},
  {art:'core', threat:'Scissor beams', rule:'Crossed beams close over a third, timed strike.'},
  {art:'ice', threat:'Prism cage', rule:'A staggered row of light pillars divides the lanes.'},
];
const standard=[['links',5],['gates',12],['upgraded',7],['drives',9],['clean',3]];
const dangerous=[['dodges',8],['quickdraws',5],['links',7],['gates',16],['upgraded',10]];

export function courses(g,start){
  const r=g.run, n=BIOMES.length;
  const random=randomStream(r.seed+'/course/'+start);
  const next=Math.floor((start-1)/10)%n;
  const first=r.world===next?(next+1)%n:next;
  const alt=SECTORS.map((_,i)=>i).filter(i=>i!==first&&i!==r.world);
  const fresh=alt.filter(i=>!g.save.archive.sectors[i]?.dangerous);
  const pool=fresh.length&&random()<.72?fresh:alt;
  const second=pool[Math.floor(random()*pool.length)];
  let last=r.route?.goal;
  return [first,second].map((world,i)=>{
    const options=(i?dangerous:standard).filter(([goal])=>goal!==last);
    const [goal,count]=options[Math.floor(random()*options.length)];
    last=goal;
    return {world,start,end:start+9,goal,count,base:r[goal],dangerous:!!i,
      reward:i?90+Math.min(110,Math.floor(start/10)*10):35+Math.min(65,Math.floor(start/10)*5)};
  });
}

export function routeProgress(r) {
  const c=r.route;
  if(!c)return '';
  const n=clamp(r[c.goal]-c.base,0,c.count);
  return GOALS[c.goal]+' '+n+'/'+c.count+(n===c.count?' ✓':'');
}

export function settleRoute(g) {
  const {run:r,save}=g, c=r.route;
  if(!c||c.done||g.wave!==c.end)return;
  c.done=true;
  const rec=save.archive.sectors[c.world];
  rec.cleared++;
  c.success=r[c.goal]-c.base>=c.count;
  if(c.success) {
    r.routesWon++;
    r.routeMedals+=c.reward;
    save.medals+=c.reward;
    rec.completed++;
    if(c.dangerous) {
      rec.dangerous++;
      save.cores++;
    }
    g.ui.toast('SECTOR COMPLETE',BIOMES[c.world].name,'+'+c.reward+' medals'+(c.dangerous?' · +1 core':''));
    g.audio.achievement();
  }else{
    g.ui.toast('SECTOR SECURED',BIOMES[c.world].name,routeProgress(r));
  }
  g.writeSave();
}

export function sectorStrike(g) {
  const r=g.run, s=g.squad, world=r.world;
  const {x,y}=s;
  const from=g.hazards.length, source=SECTORS[world].threat;
  const beam=(ax,ay,bx,by,t)=>g.addBeamHazard(ax,ay,bx,by,t,12*g.diff.dmg,.054,source);
  const burst=(ax,ay,radius,t)=>g.addCircleHazard(ax,ay,radius,t,13*g.diff.dmg,world===2,.06,source);
  switch(world){
    case 0:
      beam(x,330,x,865,1.37);
      beam(16,y,624,y,1.63);
      break;
    case 1: {
      const rise=r.strikeCount%2===0?80:-80;
      for(let i=0;i<3;i++){
        const front=clamp(y-110,382,555)+i*110;
        beam(11,front-rise,629,front+rise,1.22+i*.29);
      }
      break;
    }
    case 2:
      burst(x,y,71,1.25);
      for(const side of [-1,1])if(x+side*124>20&&x+side*124<620)
        burst(x+side*124,y-15,59,1.94);
      break;
    case 3: {
      const dx=Math.abs(s.vx)>80?Math.sign(s.vx):(x<320?1:-1);
      for(let i=0;i<4;i++){
        const px=x+i*86*dx;
        if(px<3||px>637)break;
        burst(px,clamp(y+s.vy*.18*i,405,786),53,1.15+.24*i);
      }
      break;
    }
    case 4:
      burst(clamp(x+(x<320?31:-31),35,605),y-28,99,1.85);
      g.hazards.at(-1).well=true;
      break;
    case 5:
      beam(x-300,y-192,x+300,y+192,1.33);
      beam(x-300,y+192,x+300,y-192,1.33);
      burst(x,y,96,1.96);
      break;
    case 6:
      for(let i=-2;i<=2;i++){
        const cx=x+122*i;
        if(cx>16&&cx<624)beam(cx,345,cx,858,1.16+Math.abs(i)*.36);
      }
      break;
  }
  for(let i=from;i<g.hazards.length;i++){
    g.hazards[i].sector=world;
    g.hazards[i].lead=i===from;
  }
  g.audio.fieldWarn?.(world,x/400-.8);
  r.strikeCount++;
}

export function pullWell(g,h,dt) {
  const s=g.squad;
  if(s.dashTimer>0||s.y<400)return;
  const d=Math.sqrt(dist2(h.x,h.y,s.x,s.y));
  if(d<3||d>270)return;
  const pull=Math.min(.8,dt*(1-d/270)*(65+75*h.t/h.dur)/d);
  // No lane teleport and no forced gate pickups. Players can always steer out.
  const nextX=clamp(s.x+(h.x-s.x)*pull,34,606);
  s.y=clamp(s.y+(h.y-s.y)*pull,400,790);
  const margin=DIVIDER_HALF_W+18;
  s.x=s.y>=DIVIDER_Y_MAX ? nextX : s.x<DIVIDER_X ?
    Math.min(nextX,DIVIDER_X-margin) : Math.max(nextX,DIVIDER_X+margin);
}

// Three-dimensional motion conveys *what* is about to happen. The red HUD
// perimeter stays exact on every graphics setting, including battery saver.
export function drawSectorStrike(r,h,time) {
  const age=1-h.t/h.dur;
  if(h.kind==='beam') {
    const dx=h.x2-h.x1,dy=h.y2-h.y1;
    const x=h.x1+dx*age,y=h.y1+dy*age;
    r.pushGlow(x,y,9,22,1,.12,.19,.89);
    r.pushStreak(x,y,26,0,0,1,4,23,1,.28,.20,.63);
    if(r.qualityLevel>0){
      for(let i=0;i<6;i++){
        const t=(time*.42+i/6)%1;
        r.pushStreak(h.x1+dx*t,h.y1+dy*t,7,dx,dy,0,3,12,1,.14,.15,.6);
      }
    }
    return;
  }
  const x=h.x,y=h.y;
  const green=h.well?.13:h.acid?.04:.22,blue=h.acid||h.well?1:.085;
  const n=r.qualityLevel>0?14:7;
  for(let i=0;i<n;i++){
    const f=(time*.81+i*.38)%1;
    const a=2*Math.PI*i/n+(h.well?time*3+f*3:time*.4);
    const radius=(h.r+12)*(h.well?1.64-f*1.58:.93);
    const dx=Math.cos(a),dy=Math.sin(a);
    const z=h.well?1+f*f*36:4+30*(1-f);
    const px=x+dx*radius,py=y+dy*radius;
    if(h.well)r.pushStreak(px,py,z,-dy-dx*.51,dx-dy*.51,.2,4,5+5*f,.54,green,blue,.93);
    else r.pushGlow(px,py,z,7+3*age,1,green,blue,.84);
  }
  r.pushRing(x,y,(h.r+18)*age,1,green,blue,.9);
  r.pushGlow(x,y,13,28+26*age,h.well?.71:1,green,blue,.48);
  if(!h.well)r.pushStreak(x,y,245*(1-age)+31,0,0,1,4+age*6,30,1,green,blue,.92);
}
