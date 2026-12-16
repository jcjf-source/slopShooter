import { Enemy } from './entities.js';
import { planFlank } from './flanks.js';
import { randomStream } from './operations.js';
import { clampEnemyX, laneAt, onBelt, TWIN } from './lanes.js';
import { clamp, DIVIDER_Y_MAX, W, VIEW_H } from './utils.js';

// These actors take places in the existing wave budget. They are never part of
// the random enemy pool, so operation and daily seeds still give the same rolls.
export const specialists = {
  custodian: {
    name:'Custodian', mesh:'enemy_custodian', specialist:true, elite:true, armor:'heavy',
    hp:1100, speed:54, dmg:30, radius:34, score:240, coins:2, kbResist:.95,
    scale:[72,93,67], color:[.02,.85,.5], glow:[.08,1,.6], ink:'#70ffbe',
    warning:'STOP THE RALLY', interrupt:'RALLY STOPPED', duration:1.9, cue:'pylons',
  },
  harrier: {
    name:'Harrier', mesh:'enemy_harrier', specialist:true, elite:true, evasive:true,
    hp:800, speed:91, dmg:26, radius:31, score:220, coins:2, kbResist:1,
    scale:[64,79,67], color:[1,.29,.035], glow:[1,.32,.07], ink:'#ffb068',
    warning:'DODGE THE RING', interrupt:'LEAP STOPPED', duration:1.6, cue:'charge',
  },
  leech: {
    name:'Leech', mesh:'enemy_leech', specialist:true, elite:true, shielded:true,
    hp:900, speed:63, dmg:21, radius:32, score:230, coins:2, kbResist:.9,
    scale:[68,77,72], color:[.63,.12,.97], glow:[.85,.19,1], ink:'#edacff',
    warning:'DASH TO BREAK', interrupt:'LINK CUT', duration:2, cue:'sweepLaser',
  },
  bellkeeper: {
    name:'Bellkeeper', mesh:'enemy_bellkeeper', specialist:true, elite:true,
    hp:1150, speed:48, dmg:22, radius:35, score:270, coins:2.25, kbResist:.98,
    scale:[77,94,74], color:[.96,.71,.22], glow:[1,.8,.12], ink:'#ffe679',
    warning:'SILENCE THE BELL', interrupt:'BELL SILENCED', duration:1.1, cue:'slam',
  },
};

const arrival=1.18;
function nextUnit(run,wave){
  if(wave<10)return wave===3?'custodian':wave===7?'harrier':'leech';
  // Deal from a fresh bag when everyone has had a turn. Reconstructing the
  // order from the sector seed also works when entering through Sector Warp.
  const sector=Math.floor(wave/10);
  const rng=randomStream(run.seed+'/roster/'+sector);
  const deck=['custodian','leech','harrier'];
  for(let i=2;i>0;i--){
    const j=Math.floor(rng()*(i+1));
    [deck[i],deck[j]]=[deck[j],deck[i]];
  }
  deck.splice(sector===1?0:Math.floor(rng()*4),0,'bellkeeper');
  let index=0;
  for(let n=sector*10+1;n<wave;n++)if(n%5 && !planFlank(run,n))index++;
  return deck[index%deck.length];
}

export function planSortie(run,wave) {
  if(run.mode!=='horde' || run.mission || run.flank || wave<3 || wave===4 || wave%5===0)return null;
  const rng=randomStream(run.seed+'/specialist/'+wave);
  const kind=nextUnit(run,wave);
  // Keep the landing zone entirely on a combat deck even in the narrow layout.
  const x=run.split?(rng()<.5?TWIN.left:TWIN.right).centre:105+rng()*161;
  return {kind,x,y:0,at:3.05+rng()*1.52,stage:'waiting',t:0,unit:null,echo:null};
}

function takePlaces(g,n){
  let slots=0;
  for(let i=g.spawnQueue.length-1;i>=0 && slots<n;i--){
    if(g.spawnQueue[i]==='colossus')continue;
    g.spawnQueue.splice(i,1);
    slots++;
  }
  return slots;
}

const waveSpeed=305;
const band=24;
const distance=(sq,w)=>Math.hypot(sq.x-w.x,sq.y-w.y);
export function sortieWindow(g){
  const event=g.run.sortie;
  if(!event)return false;
  const wave=event.echo;
  if(wave)return distance(g.squad,wave)<=Math.min(wave.max,wave.r+.42*waveSpeed)+band;
  const tether=event.unit?.siphon;
  return tether>0 && tether<=.42;
}

export function tickSortie(g,dt,maxLive) {
  const event=g.run.sortie;
  if(!event)return;
  if(event.echo){
    // Sound travels independently once the bell has rung. A dash through
    // the front consumes it, so the receding edge can never damage twice.
    const wave=event.echo;
    wave.r=Math.min(wave.max,wave.r+dt*waveSpeed);
    const reached=distance(g.squad,wave)<=wave.r+band;
    if(reached)g.squad.takeDamage(wave.damage,true,g,.07,'Bellkeeper shockwave');
    if(reached || wave.r>=wave.max){
      event.echo=null;
      if(!event.unit)g.run.sortie=null;
    }
    return;
  }
  if(event.unit)return;
  if(event.stage==='waiting'){
    if(g.run.waveTime<event.at)return;
    event.stage='arrival';
    event.y=Math.min(228,g.squad.y-228);
    event.t=arrival;
    g.audio.threat?.(specialists[event.kind].cue,(event.x-320)/360);
    return;
  }
  event.t-=dt;
  if(event.t>0)return;

  if(g.enemies.length>=maxLive || !takePlaces(g,1)){g.run.sortie=null;return;}

  const {x,y,kind}=event;
  const unit=event.unit=new Specialist(g,kind,x,y,maxLive);
  event.stage='active';
  g.enemies.push(unit);
  unit.windUp(g);
  g.spawnRing(x,y,103,unit.def.glow,.41);
  g.renderer.flash?.(x,y,unit.def.glow,2.9);
}

class Specialist extends Enemy {
  constructor(g,kind,x,y,maxLive){
    super(kind,x,y,g.diff,g.run.enemyRandom,specialists[kind]);
    // Take one snapshot. Volleys, counter-picks, burn and Overdrive can all
    // beat the cast. Avoid both one-hit erasures and unkillable late stragglers.
    const rank=g.run.pressure?.rank||0;
    const power=clamp(g._buildDps()*4,1,1e230)*Math.sqrt(g.stats.bossDmg)*(1+Math.min(.4,g.dronePower*.035));
    const seconds=this.def.duration+.58+.13*rank;
    this.maxHp=this.hp=clamp(this.maxHp,power*seconds,power*(seconds+.58));
    // A single set of landing plates catches overlapping shots and splash.
    // Time, a stun or severing the tether opens it. The plates never return
    // on a second cast, even when the player's build changes mid-fight.
    this.guard=this.def.duration+1;
    this.impactScale=.92-.06*rank;
    this.exposed=false;
    this.hitTint=this.def.color.map(c=>.23+c*.77);
    this.maxLive=maxLive;
    this.escort=[];
    this.rallied=false;
    this.landing=null;
    this.siphon=0;
    this.height=0;
    this.cooldown=0;
    this.windup=0;
  }

  windUp(g){
    this.windup=this.def.duration;
    this.atkCd=this.windup+.48;
    if(this.kind==='harrier'){
      this.launchX=this.x;
      this.launchY=this.y;
      const sq=g.squad;
      // A jump can cross the ravine in the air, but it must land on the
      // common platform if the target is on a different deck.
      const away=onBelt(g,sq.x) || laneAt(g,this.x)!==laneAt(g,sq.x);
      const y=away?Math.max(DIVIDER_Y_MAX+36,sq.y):sq.y;
      this.crossing=away && this.y<=DIVIDER_Y_MAX;
      g.addCircleHazard(sq.x,y,62,this.windup,this.dmg,false,.08,'Harrier leap');
      this.landing=g.hazards.at(-1);
      this.landing.tint='#ff842e';
    } else if(this.kind==='leech')this.siphon=this.windup;
  }

  update(dt,g){
    // Stun can arrive even in mid-flight. Cancel the pending impact rather
    // than letting the ground marker fire while the creature hangs in place.
    if(this.landing && this.stunTimer>0)this.abortJump(g);
    // A dash severs the tether even if the same dash stuns the caster.
    if(this.siphon>0 && g.squad.dashTimer>0){
      this.siphon=this.windup=0;
      this.cooldown=3;
      this.stunTimer=.85;
      g.audio.armorBreak?.(2);
      g.spawnRing(this.x,this.y,85,this.def.glow,.31);
      g.addFloatText(this.x,this.y,102,'LINK CUT','#92fff7',16);
    }
    if(!this.exposed){
      this.guard=Math.max(0,this.guard-dt);
      if(this.stunTimer>0 || !this.guard){
        this.exposed=true;
        this.guard=0;
        g.spawnRing(this.x,this.y,73,this.def.glow,.26);
        g.renderer.flash?.(this.x,this.y,this.def.glow,1.35);
      }
    }
    return super.update(dt,g);
  }

  act(dt,g,nx,ny,slow){
    if(this.windup>0) {
      if(this.landing){
        // Use the exact same time source as the damaging circle. Horizontal
        // movement waits until takeoff and is fastest midway through the arc.
        const mark=this.landing;
        this.windup=Math.max(0,mark.t-dt);
        const t=1-Math.min(1,this.windup/.56);
        const u=this.crossing?Math.max(0,(t-.38)/.62):t;
        const glide=u*u*(3-2*u);
        this.x=this.launchX+(mark.x-this.launchX)*glide;
        // Reach the apron before crossing. No position snaps through the
        // middle of the belt, even when the target is hugging a divider.
        if(this.crossing) {
          this.y=t<.38 ? this.launchY+(DIVIDER_Y_MAX+1-this.launchY)*t/.38 :
            DIVIDER_Y_MAX+1+(mark.y-DIVIDER_Y_MAX-1)*u;
        } else this.y=this.launchY+(mark.y-this.launchY)*t;
        this.height=4*t*(1-t)*145;
        if(this.windup<=0){
          this.landing=null;
          this.cooldown=3.4;
          this.atkCd=.65;
          g.audio.fieldStrike?.(3);
          g.renderer.flash?.(mark.x,mark.y,this.def.glow,4);
        }
      } else {
        this.atkCd=.54;
        // Ice still delays a cast, but a slow applied by every pellet
        // should not keep an active link or rally winding up indefinitely.
        this.windup=Math.max(0,this.windup-dt*(.68+.32*slow));
        if(this.siphon>0)this.siphon=this.windup;
        if(this.windup<=0){
          if(this.kind==='leech')this.drain(g);
          else if(this.kind==='bellkeeper')this.toll(g);
          else this.rally(g);
        }
      }
      return;
    }
    this.x+=nx*this.speed*dt*slow;
    this.y+=ny*this.speed*dt*slow;
    if(this.cooldown>0){
      this.cooldown-=dt*slow;
      if(this.cooldown<=0){
        this.windUp(g);
        g.audio.threat?.(this.def.cue,(this.x-320)/360);
      }
    }
  }

  rally(g){
    // Pull a lance of runners from the queue only when the cast succeeds.
    // Early kills avoid the whole rush, late kills cut its speed immediately.
    const count=takePlaces(g,Math.min(this.maxLive-g.enemies.length,15));
    for(let i=0;i<count;i++){
      const ally=new Enemy(i%3?'zombie':'runner',this.x,this.y-50-Math.floor(i/5)*26,g.diff,g.run.enemyRandom);
      ally.x=clampEnemyX(g,ally,this.x+(i%5-2)*27);
      ally.speed*=2.35;
      this.escort.push(ally);
      g.enemies.push(ally);
    }
    this.rallied=count>0;
    g.spawnRing(this.x,this.y,183,this.def.glow,.55);
    g.audio.fieldStrike?.(6);
  }

  drain(g){
    this.cooldown=3.2;
    const active=g.overdrive>0;
    const taken=Math.min(active?1.5:25,active?g.overdrive:g.odCharge);
    if(taken<=0)return;
    if(active)g.overdrive-=taken;
    else g.odCharge-=taken;
    g.audio.vortex?.();
    g.spawnRing(g.squad.x,g.squad.y,88,this.def.glow,.33);
    const value=active?taken.toFixed(1)+'s':Math.ceil(taken)+'%';
    g.addFloatText(g.squad.x,g.squad.y,112,'−'+value+' OD',this.def.ink,17);
  }

  toll(g){
    const {x,y}=this;
    // A little space beyond the current position leaves an alternative
    // to dashing if the player still has room to retreat.
    g.run.sortie.echo={x,y,r:0,max:distance(g.squad,this)+84,damage:this.dmg};
    g.audio.bellkeeper?.((x-320)/360);
    g.renderer.flash?.(x,y,this.def.glow,4);
  }

  abortJump(g){
    const i=g.hazards.indexOf(this.landing);
    if(i>=0)g.hazards.splice(i,1);
    this.landing=null;
    this.windup=this.height=0;
    this.cooldown=3.4;
  }

  retire(g){
    if(this.windup>0)g.addFloatText(this.x,this.y,this.height+84,this.def.interrupt,this.def.ink,17);
    if(this.landing)this.abortJump(g);
    if(this.rallied)for(const ally of this.escort)ally.speed/=2.35;
    if(g.run.sortie?.echo)g.run.sortie.unit=null;
    else g.run.sortie=null;
    g.spawnRing(this.x,this.y,102,this.def.glow,.37);
    g.audio.armorBreak?.(1);
  }

  draw(r,g){
    const d=this.def, phase=g.time*6+this.phase;
    const lift=this.kind==='leech'?13+Math.sin(phase*.7)*5:this.height;
    const swing=this.windup>0?0:Math.sin(g.time*this.speed*.12+this.phase);
    const rot=Math.atan2(g.squad.x-this.x,g.squad.y-this.y);
    // Keep distinct armour colours legible under sustained rapid fire.
    const c=this.flash>0?this.hitTint:this.slow>0||g.powers.freeze>0?[.4,.8,1]:d.color;
    r.pushMesh(d.mesh,this.x,this.y,lift,this.scaleX,this.scaleY,this.scaleZ,rot,...c,1,
      this.flash>0?1.8:.74,0,swing*.05,swing*.84);
    if(!this.exposed){
      const radius=this.radius+11;
      for(const side of [-1,1]){
        const x=this.x+side*radius;
        r.pushStreak(x,this.y,lift+this.scaleY*.55,0,0,1,4,this.scaleY*.62,...d.glow,.84);
        r.pushGlow(x,this.y,lift+this.scaleY*.56,21,...d.glow,.64);
      }
    }
    const progress=1-this.windup/d.duration;
    r.pushGlow(this.x,this.y,lift+this.scaleY*.7,24+progress*8,...d.glow,.67);
    // While jumping the only ring should be the marked landing zone.
    if(!this.landing){
      r.pushRing(this.x,this.y,48+Math.sin(phase)*4,...d.glow,.9);
      if(this.windup>0)r.pushRing(this.x,this.y,44+56*(1-progress),...d.glow,.6);
    }
    if(this.rallied)for(const e of this.escort){
      if(e.hp>0)r.pushStreak(e.x,e.y-18,15,0,1,0,4,16,...d.glow,.86);
    }
  }
}

function drawEcho(ui,ctx,wave){
  ctx.save();
  // Keep the pressure front on the bridge, using the same world-space
  // radius as collision. The dark stroke separates it from bright floors.
  ctx.beginPath();
  for(const [x,y] of [[0,-540],[W,-540],[W,VIEW_H],[0,VIEW_H]]){
    const p=ui.renderer.project(x,y,1);
    ctx.lineTo(p.x,p.y);
  }
  ctx.closePath();
  ctx.clip();
  ui._circle(ctx,wave.x,wave.y,wave.r);
  // Keep nearby squad counts and gate labels readable as the wave passes.
  ctx.globalCompositeOperation='destination-over';
  ctx.strokeStyle='#fffad4';ctx.lineWidth=2;ctx.stroke();
  ctx.strokeStyle='#ffbf1b';ctx.lineWidth=5;ctx.stroke();
  ctx.strokeStyle='#712804';ctx.lineWidth=8;ctx.stroke();
  if(wave.r>band){
    ui._circle(ctx,wave.x,wave.y,wave.r-band);
    ctx.lineWidth=2;ctx.setLineDash([4,7]);ctx.strokeStyle='#fff7a3';ctx.stroke();
  }
  ctx.restore();
}

// A single, high-contrast action prompt. Reserve space before the normal
// damage text so the cue stays visible in a fully upgraded formation.
export function drawSortie(ui,ctx,g){
  const event=g.run.sortie;
  if(!event || event.stage==='waiting')return;
  const unit=event.unit;
  const {x,y}=unit||event;
  const def=specialists[event.kind];
  const color=def.ink;
  const p=ui.renderer.project(x,y,(unit?.height||0)+def.scale[1]*1.35+17);
  ctx.save();
  if(event.echo){
    drawEcho(ui,ctx,event.echo);
  } else if(!unit){
    ui._circle(ctx,x,y,74);
    ctx.fillStyle=color+'44';ctx.fill();
    ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke();
    ui._circle(ctx,x,y,74*event.t/arrival);
    ctx.strokeStyle='#ffffff';ctx.stroke();
  } else if(unit.siphon>0){
    const a=ui.renderer.project(x,y,60), b=ui.renderer.project(g.squad.x,g.squad.y,28);
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
    ctx.lineWidth=5;ctx.strokeStyle='#190932cc';ctx.stroke();
    ctx.lineWidth=2.8;ctx.strokeStyle=color;ctx.stroke();
    ctx.setLineDash([6,10]);ctx.lineDashOffset=g.time*63;
    ctx.lineWidth=1.7;ctx.strokeStyle='#fff';ctx.stroke();
    ctx.setLineDash([]);
  }
  const title=def.name.toUpperCase();
  const rush=unit?.rallied && unit.escort.some(e=>e.hp>0);
  const action=rush?'RALLY ACTIVE':def.warning;
  const charging=unit?.windup>0;
  const time=charging?unit.windup:event.t;
  const countdown=title+'  '+Math.max(.1,time).toFixed(1)+'s';
  let label=title;
  if(event.echo)label='DASH THROUGH';
  else if(!unit)label=countdown;
  else if(charging||rush)label=action;
  const subtitle=charging?countdown:'';
  const f=ui.small?12:15;
  ctx.font='900 '+f+'px Barlow';
  ctx.textAlign='center';ctx.textBaseline='middle';
  const detail=subtitle?f+1:0;
  const w=Math.max(ctx.measureText(label).width,ctx.measureText(subtitle).width)+19, h=f+11+detail;
  // A tracking camera can project the left combat lane to the right of
  // screen centre. Follow the actual lane when moving around gate labels.
  const side=g.run.split && x>W*.5 ? 1 : -1;
  const top=g.run.split && ui.small && ui.h>535 ? 98 : 59;
  const base=clamp(p.y-h*.5,top+h*.5,ui.h-h*.5-(ui.small&&ui.h>535?146:76));
  for(let i=0;i<12;i++){
    const offset=i<2?0:i<4?w*.59:i<6?w:i<8?-w*.6:i<10?-w:ui.w;
    const cx=clamp(p.x+side*offset,w/2+5,ui.w-w/2-5);
    const cy=base-(i%2)*(h+4);
    if(cy-h*.5<top)continue;
    if(!ui._reserve(cx,cy,w,h))continue;
    if(i){
      ctx.strokeStyle=color;ctx.lineWidth=1.2;ctx.beginPath();
      ctx.moveTo(p.x,p.y+4);ctx.lineTo(cx,cy);ctx.stroke();
    }
    ui._plate(ctx,cx,cy,w,h,color);
    ctx.fillStyle=color;ctx.fillText(label,cx,cy-2+detail*.5);
    if(subtitle){
      ctx.font='800 '+(f-1)+'px Barlow';
      ctx.fillStyle='#fff8ef';ctx.fillText(subtitle,cx,cy-2-detail*.5);
    }
    if(unit){
      const left=cx-w/2+6;
      ctx.fillStyle='#522847';ctx.fillRect(left,cy+h/2-5,w-12,3);
      ctx.fillStyle=unit.exposed?'#fff':def.ink;
      ctx.fillRect(left,cy+h/2-5,(w-12)*clamp(unit.hp/unit.maxHp,0,1),3);
      if(!unit.exposed){
        // Armoured health is segmented. A plain white bar means full damage.
        ctx.fillStyle='#102231';
        for(let j=1;j<5;j++)ctx.fillRect(left+(w-12)*j/5-1,cy+h/2-5,2,3);
      }
    }
    break;
  }
  ctx.restore();
}
