import { drawSortie } from './specialists.js';
import { TWIN, STANDARD, onBelt } from './lanes.js';
import { fmtNum, W, clamp } from './utils.js';
import { RARITIES, POWERUPS, getStatSynergy } from './data.js';

// Crisp 2D Canvas overlay synchronized with WebGL2 projection:
// Renders shootable Gate holographic banners, floating damage numbers, ground telegraphs,
// boss/elite HP bars, tactical radar, aim reticle, and touch joystick.
export class UIOverlay {
  constructor(canvas, renderer) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.renderer = renderer;
    this.dpr = 1;
    this.w = 1;
    this.h = 1;
    this.blocks=[];
  }

  resize(cssWidth, cssHeight) {
    this.dpr = Math.min(window.devicePixelRatio || 1, Math.max(1,Math.min(2,Math.sqrt(1650000/(cssWidth*cssHeight)))));
    this.small=cssWidth<=740||cssHeight<=535;
    this.w = Math.max(1, cssWidth);
    this.h = Math.max(1, cssHeight);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
  }

  draw(game, input) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    if (game.state === 'menu') return;

    if (game.dangerLevel > 0.02) this._drawDangerVignette(ctx, game);
    this.blocks.length=0;
    // The nearest gate always takes priority when the labels would collide.
    this.gateTop = this.h-(this.small && this.h>535?115:7);
    for (const gp of game.gates) this._drawGatePair(ctx, gp, game);
    this._drawWorldBars(ctx, game);
    if(game.run.sortie)drawSortie(this,ctx,game);
    if(game.run.flank)this._drawFlank(ctx,game.run.flank);
    this._drawRelay(ctx,game);
    this._drawFloatTexts(ctx, game);
    this._drawHazards(ctx, game);
    this._drawIncoming(ctx, game);

    // 5. Aim reticle (desktop) or touch joystick
    if(input.touch.active)this._drawJoystick(ctx,input.touch);
    if(input.aimStick?.active)this._drawJoystick(ctx,input.aimStick,true);
    if(game.state==='playing' && (!game.autoAim||game.manualStick))this._drawReticle(ctx,game);

    if (!this.small && this.w>1020 && !game.range) this._drawRadar(ctx,game);
  }

  _drawIncoming(ctx, game) {
    const sq=game.squad;
    const canDash=sq.dashCd<=0 && game.dashWindow();
    if(!canDash && !game.enemyBullets.length)return;
    // Batch paths instead of a draw call per projectile. A dark perimeter
    // separates the red warning from even the brightest beam and muzzle flash.
    const r=this.renderer;
    ctx.save();
    ctx.beginPath();
    for (const eb of game.enemyBullets) {
      const p=r.project(eb.x,eb.y,18);
      if(!p.visible || eb.y<-210)continue;
      const size=Math.max(this.small?3.25:3.75, p.s*eb.size*.94);
      ctx.moveTo(p.x+size,p.y);
      ctx.arc(p.x,p.y,size,0,Math.PI*2);
    }
    ctx.strokeStyle='#390923';
    ctx.lineWidth=this.small?2.9:4;
    ctx.stroke();
    ctx.strokeStyle='#ff3058';
    ctx.lineWidth=this.small?1.6:2.4;
    ctx.stroke();
    ctx.fillStyle='#ff3458';ctx.fill();
    ctx.beginPath();
    for (const eb of game.enemyBullets) {
      const p=r.project(eb.x,eb.y,18);
      if(!p.visible || eb.y<-210)continue;
      const size=Math.max(this.small?1.58:1.88, p.s*eb.size*.51);
      ctx.moveTo(p.x+size,p.y);
      ctx.arc(p.x,p.y,size,0,Math.PI*2);
    }
    ctx.fillStyle='#fff4c5';ctx.fill();
    if(canDash) {
      const p=r.project(sq.x,sq.y,18);
      const rad=Math.max(23,p.s*60);
      ctx.beginPath();
      for(let i=0;i<4;i++){
        const a=Math.PI*.5*i+.46;
        ctx.moveTo(p.x+Math.cos(a)*rad,p.y+Math.sin(a)*rad);
        ctx.arc(p.x,p.y,rad,a,a+.65);
      }
      ctx.lineWidth=5;ctx.strokeStyle='#091c28';ctx.stroke();
      ctx.lineWidth=2.5;ctx.strokeStyle='#80fff0';ctx.stroke();
    }
    ctx.restore();
  }

  _drawDangerVignette(ctx, game) {
    const a = Math.min(1, game.dangerLevel);
    const w = this.w, h = this.h;
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.72);
    g.addColorStop(0, 'rgba(255, 30, 70, 0)');
    g.addColorStop(1, `rgba(255, 30, 70, ${(0.55 * a).toFixed(3)})`);
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Project the actual footprint. A fixed screen ellipse would make the
  // edge of a dodge unreliable after changing the aspect ratio or field of view.
  _circle(ctx,x,y,radius,end=1) {
    ctx.beginPath();
    const points=Math.max(4,Math.ceil(36*end));
    for(let i=0;i<=points;i++){
      const a=(i/points*end-.25)*Math.PI*2;
      const p=this.renderer.project(x+Math.cos(a)*radius,y+Math.sin(a)*radius,1);
      if(!i)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
    }
    if(end===1)ctx.closePath();
  }

  _drawHazards(ctx,game) {
    const r=this.renderer;
    ctx.save();
    for (const hz of game.hazards) {
      const p=clamp(1-hz.t/hz.dur,0,1);
      const color=hz.tint || (hz.acid?'#df7bff':'#ff4454');
      ctx.fillStyle=color;
      ctx.strokeStyle=color;
      ctx.globalAlpha=.15+.23*p;
      if (hz.kind==='beam') {
        const angle=Math.atan2(hz.y2-hz.y1,hz.x2-hz.x1);
        const x=Math.sin(angle)*26, y=-Math.cos(angle)*26;
        const a=r.project(hz.x1,hz.y1,3),b=r.project(hz.x2,hz.y2,3);
        ctx.beginPath();
        for(const [i,j] of [[hz.x1+x,hz.y1+y],[hz.x2+x,hz.y2+y],[hz.x2-x,hz.y2-y],[hz.x1-x,hz.y1-y]]) {
          const q=r.project(i,j,3);
          ctx.lineTo(q.x,q.y);
        }
        ctx.closePath();ctx.fill();
        ctx.globalAlpha=.9;
        ctx.lineWidth=1.5;
        ctx.stroke();
        ctx.strokeStyle='#fff3df';
        ctx.lineWidth=1.5+p*1.8;
        ctx.setLineDash([9,6]);
        ctx.beginPath();ctx.moveTo(a.x,a.y);
        ctx.lineTo(a.x+(b.x-a.x)*p,a.y+(b.y-a.y)*p);
        ctx.stroke();ctx.setLineDash([]);
      } else {
        const q=r.project(hz.x,hz.y,2);
        if(!q.visible)continue;
        const radius=hz.r+18;
        this._circle(ctx,hz.x,hz.y,radius);
        ctx.fill();
        ctx.globalAlpha=1;
        ctx.lineWidth=2.5;
        ctx.stroke();
        this._circle(ctx,hz.x,hz.y,radius*p);
        ctx.strokeStyle='#ffefdb';ctx.lineWidth=1.5;ctx.stroke();
        if(p>.66){
          ctx.font='900 20px Barlow';
          ctx.textAlign='center';
          ctx.fillStyle='#fff7e5';
          ctx.fillText('!',q.x,q.y+6);
        }
      }
    }
    ctx.restore();
  }

  _plate(ctx,x,y,w,h,col) {
    const a=x-w/2,b=x+w/2,c=y-h/2,d=y+h/2;
    ctx.beginPath();
    ctx.moveTo(a,c+5);ctx.lineTo(a+5,c);ctx.lineTo(b,c);
    ctx.lineTo(b,d-5);ctx.lineTo(b-5,d);ctx.lineTo(a,d);ctx.closePath();
    ctx.fillStyle='#04111cee';ctx.fill();
    ctx.strokeStyle=col;ctx.lineWidth=1;ctx.stroke();
  }

  // Place tactical information first, then fit rewards and numbers in the
  // remaining space. Only projected labels participate in this small list.
  _reserve(x,y,w,h,force=false) {
    const b=this.blocks,hw=w*.5,hh=h*.5;
    if(!force){
      if(y<hh+4||y+hh>this.h-4)return false;
      for(let i=0;i<b.length;i+=4) {
        if(Math.abs(b[i]-x)<hw+b[i+2]+3 && Math.abs(b[i+1]-y)<hh+b[i+3]+3)return false;
      }
    }
    b.push(x,y,hw,hh);
    return true;
  }

  _drawFlank(ctx,f){
    if(f.stage==='waiting')return;
    const pending=f.stage==='warning',done=f.stage==='cleared';
    const color=done?'#72ffd1':'#ffb477';
    const label=done?'CLEAR   +2 MK':(pending?f.group.name.toUpperCase()+' IN  ':'FLANK ×'+f.left+'   ')+Math.max(0,f.t).toFixed(1)+'s';
    const p=this.renderer.project(f.x,f.y,pending?89:76);
    ctx.save();
    if(pending){
      this._circle(ctx,f.x,f.y,78);
      ctx.fillStyle='rgba(255,85,24,.25)';ctx.fill();
      ctx.strokeStyle='#ff6f3a';ctx.lineWidth=2;
      ctx.setLineDash([5,6]);ctx.stroke();ctx.setLineDash([]);
    } else if(!done) {
      ctx.beginPath();
      for(const e of f.targets){
        if(e.hp<=0)continue;
        const q=this.renderer.project(e.x,e.y,e.scaleY+13);
        ctx.moveTo(q.x-4,q.y-5);ctx.lineTo(q.x+4,q.y-5);ctx.lineTo(q.x,q.y+1);ctx.closePath();
      }
      ctx.strokeStyle='#471227';ctx.lineWidth=2;ctx.stroke();
      ctx.fillStyle='#ffd395';ctx.fill();
    }
    ctx.font='900 '+(this.small?12:15)+'px Barlow';
    ctx.textAlign='center';ctx.textBaseline='middle';
    const w=ctx.measureText(label).width+19;
    const x=clamp(p.x,w/2+5,this.w-w/2-5);
    let y=p.y-15;
    for(let j=0;j<3;j++,y-=23){
      if(this._reserve(x,y,w,22)){
        this._plate(ctx,x,y,w,22,color);
        ctx.fillStyle=color;ctx.fillText(label,x,y);
        break;
      }
    }
    ctx.restore();
  }

  _drawRelay(ctx,game) {
    const a=game.run.link;
    if(!a || a.t<=0)return;
    const p=this.renderer.project(a.x,a.y,1);
    const q=this.renderer.project(a.x,a.y-a.radius,1);
    const col=a.bonus.color;
    ctx.save();
    ctx.globalAlpha=a.inside?.28:.12;
    ctx.fillStyle=col;
    this._circle(ctx,a.x,a.y,a.radius);
    ctx.fill();
    ctx.globalAlpha=1;ctx.strokeStyle=col;ctx.lineWidth=2;
    ctx.setLineDash([8,5]);ctx.stroke();ctx.setLineDash([]);
    if(a.progress>0) {
      this._circle(ctx,a.x,a.y,a.radius,a.progress);
      ctx.lineWidth=5;ctx.strokeStyle='#fff';ctx.stroke();
    }
    if(!a.inside && this._reserve(p.x,p.y,22,22)){
      ctx.translate(p.x,p.y);ctx.rotate(Math.PI/4);
      ctx.fillStyle=col;
      ctx.fillRect(-5,-5,10,10);
      ctx.strokeRect(-9,-9,18,18);
    }
    ctx.restore();
    ctx.save();
    const label=(a.inside?'HOLD  '+Math.floor(a.progress*100)+'%':a.bonus.reward.toUpperCase()+'  '+Math.ceil(a.duration-a.t)+'s');
    ctx.font='800 '+(this.small?12:14)+'px Barlow';
    const w=ctx.measureText(label).width+20;
    const x=clamp(p.x,w*.5+5,this.w-w*.5-5);
    let y=q.y-(a.inside?29:13);
    if(!this._reserve(x,y,w,21)){
      const lower=this.renderer.project(a.x,a.y+a.radius,1).y+15;
      const bottom=this.h-(this.h>535?(this.small?145:125):62);
      if(lower<=bottom && this._reserve(x,lower,w,21))y=lower;
      else {
        let found=false;
        for(let i=0;i<4;i++) {
          y-=22;
          if(this._reserve(x,y,w,21)){found=true;break;}
        }
        if(!found){ctx.restore();return;}
      }
      ctx.strokeStyle=col;ctx.lineWidth=1.5;
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,p.y+(y>p.y?12:-12));ctx.stroke();
    }
    this._plate(ctx,x,y,w,21,col);
    ctx.fillStyle=col;ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(label,x,y);
    ctx.restore();
  }

  _drawGatePair(ctx,gp,game){
    const g=gp.slot, r=this.renderer;
    if(!g||g.claimed||gp.y<-600||gp.y>game.squad.y+48)return;
    const p=r.project(gp.cx,gp.y,43);
    const foot=r.project(gp.cx,gp.y,1);
    const l=r.project(gp.x1,gp.y,42);
    const width=Math.abs(p.x-l.x)*2;
    const near=gp.y>50;
    const tiny=this.h<=535;
    const detail=near&&!tiny;
    const h=detail?(this.small?51:61):tiny?(near?34:20):34;
    const w=clamp(width*.9,tiny?86:this.small?94:108,this.small?131:184);
    const x=clamp(p.x,w/2+7,this.w-w/2-7);
    let y=Math.min(this.gateTop-h/2,p.y);
    if(foot.y>this.h+36||y<60||p.y-y>h*.8)return;
    this.gateTop=y-h/2-5;
    this._reserve(x,y,w,h,true);
    const rar=RARITIES[g.rar], col=rar.color;
    const boost=g.weapon||game.range?null:getStatSynergy(game.weaponId,g.def.id);
    const charging=onBelt(game,game.squad.x) && gp.y<game.squad.y;
    const active=g.flash>0 || (charging&&near);
    const legend=(g.weapon?'SWAP':'SHOOT TO UPGRADE');
    let sub=g.weapon===game.weaponId?'POWER UP':g.weapon?g.sub:legend;
    if(boost==='best')sub='SYNERGY';
    if(boost==='nerf')sub='WEAK MATCH';
    if(game.range)sub=charging?'CHARGING':game.run.split?'CENTRE TO TEST':'CROSS RIGHT TO TEST';
    ctx.save();
    ctx.globalAlpha=clamp((gp.y+600)/155,.12,1);
    ctx.textAlign='center';ctx.textBaseline='middle';
    this._plate(ctx,x,y,w,h,active?'#68ffff':col);
    const left=x-w*.5, top=y-h*.5;
    if(detail||!tiny||near) {
      ctx.fillStyle=col;
      ctx.font='800 '+(detail&&!this.small?13:10)+'px Barlow';
      const tier=g.tier?'  +'+g.tier:'';
      const kind=detail&&g.weapon?'KIT  /  ':'';
      ctx.fillText(kind+rar.name.toUpperCase()+tier,x,top+(detail&&!this.small?11:8),w-12);
    }
    ctx.fillStyle='#fff9ed';
    ctx.font='900 '+(detail?(this.small?17:22):tiny?13:15)+'px Barlow';
    ctx.fillText(g.getLabel(game).toUpperCase(),x,y+(detail?0:tiny&&!near?0:6),w-11);
    if(detail){
      ctx.font='800 '+(this.small?10:12)+'px Barlow';
      ctx.fillStyle=boost==='best'?'#65ffc1':boost==='nerf'?'#ff7468':'#a5c9d9';
      ctx.fillText(sub.toUpperCase(),x,top+h-(this.small?10:12),w-12);
    }
    if(g.charge>0||active){
      ctx.fillStyle='#031119';
      ctx.fillRect(left+4,top+h-3,w-8,4);
      ctx.fillStyle='#77fafa';
      ctx.fillRect(left+4,top+h-3,(w-8)*clamp(g.charge/g.chargeReq,0,1),4);
    }
    ctx.restore();
  }

  _drawWorldBars(ctx, game) {
    const r = this.renderer;
    const sp=r.project(game.squad.x,game.squad.y,64);
    if(sp.visible){
      ctx.save();
      const stand=game.lastStand>0;
      const label=stand?'DASH NOW':'× '+fmtNum(game.squad.count);
      const col=stand?'#ffe07d':game.powers.shield>0?'#7af4fb':'#f0faef';
      ctx.font='900 '+(this.small?13:16)+'px Barlow';
      const width=ctx.measureText(label).width+16;
      this._reserve(sp.x,sp.y-8,width,19,true);
      this._plate(ctx,sp.x,sp.y-8,width,19,col);
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=col;
      ctx.fillText(label,sp.x,sp.y-8);
      ctx.restore();
    }

    // Only mark a handful of wounded heavy units nearest the squad.
    let budget=this.small?6:14;
    for (const e of game.enemies) {
      const isCol = !!(e.def && e.def.colossus);
      if(e.def.specialist)continue;
      if (!isCol && !e.elite && e.kind !== 'tank' && e.kind !== 'summoner') continue;
      if (!isCol && (budget<=0 || (e.hp>=e.maxHp && !e.chargeTelegraph)))continue;
      if (e.y < (isCol ? -980 : -50)) continue;
      if (!isCol)budget--;
      const p = r.project(e.x, e.y, e.scaleY + (isCol ? 18 : 14));
      if (!p.visible) continue;
      const w = isCol ? clamp(96 * p.s, 71, 124) : clamp(44 * p.s, 22, 64);
      if(isCol && !this._reserve(p.x,p.y-3,Math.max(w,94),26))continue;
      const h = isCol ? 8 : 4;
      const frac = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillRect(p.x - w * 0.5 - (isCol ? 1 : 0), p.y - (isCol ? 1 : 0), w + (isCol ? 2 : 0), h + (isCol ? 2 : 0));
      ctx.fillStyle = isCol ? '#ff4d2e' : e.elite ? '#ff3868' : '#ff952b';
      ctx.fillRect(p.x - w * 0.5, p.y, w * frac, h);
      if (isCol) {
        const shielded = e.entering;
        if(!shielded) {
          ctx.fillStyle='#0b0b13';
          for(let j=1;j<5;j++)ctx.fillRect(p.x+w*(j/5-.5)-1,p.y,2,h);
        }
        ctx.strokeStyle = shielded ? '#d066ff' : '#ffe37a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(p.x - w * 0.5 - 1, p.y - 1, w + 2, h + 2);
        ctx.fillStyle = shielded ? '#e5b8ff' : e.exposed ? '#84ffec' : '#ffe37a';
        ctx.font = '900 12px Barlow';
        ctx.textAlign = 'center';
        ctx.strokeStyle='#170a0b';
        ctx.lineWidth=3;
        const name=shielded?'RIFT SHIELD':e.exposed?'CORE EXPOSED':e.breakStage===4?'MELTDOWN  2×':
          e.breakStage?'CORE  '+(1+.25*e.breakStage)+'× DMG':'COLOSSUS';
        ctx.strokeText(name,p.x,p.y-5);
        ctx.fillText(name,p.x,p.y-5);
      } else if (e.chargeTelegraph > 0) {
        ctx.fillStyle = '#ffd23f';
        ctx.font = '900 16px Barlow';
        ctx.textAlign = 'center';
        ctx.fillText('!', p.x, p.y - 6);
      }
    }

    // Powerup labels
    for (const pk of game.pickups) {
      if (pk.kind !== 'power' || pk.y < -420) continue;
      const p = r.project(pk.x, pk.y, 34);
      if (!p.visible) continue;
      if(!this._reserve(p.x,p.y-5,75,15))continue;
      const pw = POWERUPS[pk.pwIdx];
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '800 13px Barlow';
      ctx.strokeStyle='#061721'; ctx.lineWidth=3;
      ctx.strokeText(pw.name,p.x,p.y);
      ctx.fillStyle = pw.color;
      ctx.fillText(pw.name, p.x, p.y);
      ctx.restore();
    }

    // Boss shield pylons HP
    if (game.boss && game.boss.pylons) {
      for (const py of game.boss.pylons) {
        if (py.hp <= 0) continue;
        const p = r.project(py.x, py.y, 48);
        if (!p.visible) continue;
        const w = 36;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(p.x - w * 0.5, p.y, w, 4);
        ctx.fillStyle = '#ffd23f';
        ctx.fillRect(p.x - w * 0.5, p.y, w * clamp(py.hp / py.maxHp, 0, 1), 4);
      }
    }
  }

  _drawFloatTexts(ctx, game) {
    const r = this.renderer;
    const fts = game.floatTexts;
    if (fts.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 2.5;
    let lastFont = '';
    let notices=0;
    // Keep the newest number in a cluster, leaving space between glyphs.
    const compact=this.small;
    for (let i = fts.length-1; i >= 0; i--) {
      const ft = fts[i];
      const p = r.project(ft.x, ft.y, ft.z);
      if (!p.visible) continue;
      const alpha = clamp(ft.life / ft.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      // Quantize to 3 cached font strings to avoid Firefox glyph-cache thrashing
      const notice=ft.size>=17&&ft.text.length>6&&!ft.text.startsWith('!');
      if(notice && notices>=(compact?2:3))continue;
      if(!notice && !this._reserve(p.x,p.y-6,ft.text.length*7+5,13))continue;
      const raw = notice?(this.small?16:22):ft.size * Math.max(0.79, p.s * 0.85);
      const font = raw >= 21 ? '900 22px Barlow'
        : raw >= 15 ? '900 16px Barlow'
          : '800 12px Barlow';
      if (font !== lastFont) {
        ctx.font = font;
        lastFont = font;
      }
      const max=this.w-15;
      const offset=notice?Math.min(max*.5,ctx.measureText(ft.text).width*.5+5):0;
      const x=clamp(p.x,offset,this.w-offset);
      let y=p.y-(notice?(compact?19:25):0);
      if(notice){
        const height=compact?17:23;
        let fits=false;
        for(let move=0;move<3;move++){
          if(y<(compact?62:20))break;
          if(this._reserve(x,y-height*.4,offset*2,height)){fits=true;break;}
          y-=height+5;
        }
        if(!fits)continue;
        notices++;
      }
      ctx.strokeText(ft.text,x,y,max);
      ctx.fillStyle=ft.color;
      ctx.fillText(ft.text,x,y,max);
    }
    ctx.restore();
  }

  _drawReticle(ctx, game) {
    const p = this.renderer.project(game.aim.x, game.aim.y, 4);
    if (!p.visible) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = game.overdrive > 0 ? '#ffd23f' : 'rgba(63,246,255,0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.moveTo(-16, 0); ctx.lineTo(-7, 0);
    ctx.moveTo(7, 0); ctx.lineTo(16, 0);
    ctx.moveTo(0, -16); ctx.lineTo(0, -7);
    ctx.moveTo(0, 7); ctx.lineTo(0, 16);
    ctx.stroke();
    ctx.restore();
  }

  _drawJoystick(ctx, touch, aiming=false) {
    ctx.save();
    ctx.strokeStyle = aiming?'#ffc164ac':'rgba(63,246,255,0.45)';
    ctx.fillStyle = aiming?'#ff801523':'rgba(63,246,255,0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(touch.ox, touch.oy, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = aiming?'#ffb05fcc':'rgba(63,246,255,0.75)';
    ctx.beginPath();
    const dx=touch.cx-touch.ox,dy=touch.cy-touch.oy;
    const f=Math.min(1,44/Math.max(1,Math.hypot(dx,dy)));
    ctx.arc(touch.ox+dx*f, touch.oy+dy*f, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawRadar(ctx, game) {
    const rw=76,rh=112;
    const side=clamp(this.w*.018,14,34);
    const rx=this.w-rw-side,ry=this.h-rh-side;
    ctx.save();
    ctx.fillStyle = 'rgba(6, 12, 28, 0.72)';
    ctx.strokeStyle = 'rgba(63, 246, 255, 0.32)';
    ctx.lineWidth = 1.2;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);

    const mapX = (x) => rx + clamp(x / W, 0, 1) * rw;
    const mapY = (y) => ry + clamp((y + 1060) / 1960, 0, 1) * rh;

    ctx.fillStyle = '#ff3878';
    const banks=game.run.split?[TWIN.left,TWIN.right]:[STANDARD.left];
    for(const bank of banks)ctx.fillRect(mapX(bank.min+8),mapY(-1050)-1,(bank.max-bank.min-16)*rw/W,3);

    // Upcoming gates on the active conveyor.
    for (const gp of game.gates) {
      if (gp.slot.claimed || gp.y < -1060 || gp.y > 900) continue;
      const rar = RARITIES[clamp(gp.slot.rar, 0, RARITIES.length - 1)];
      ctx.fillStyle = rar.color;
      ctx.fillRect(mapX(gp.x1), mapY(gp.y) - 1.5, mapX(gp.x2) - mapX(gp.x1), 3);
    }

    // Chaff Enemies (strided for 60fps) + Always draw Colossi & Elites as bright diamonds!
    ctx.fillStyle = 'rgba(255, 70, 110, 0.85)';
    for (let i = 0; i < game.enemies.length; i += Math.max(1,Math.ceil(game.enemies.length/190))) {
      const e = game.enemies[i];
      if (!e.elite) ctx.fillRect(mapX(e.x) - 1.2, mapY(e.y) - 1.2, 2.4, 2.4);
    }
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i];
      if (!e.elite) continue;
      const isCol = !!(e.def && e.def.colossus);
      const ex = mapX(e.x), ey = mapY(e.y);
      const sz = isCol ? 4.5 : 2.8;
      ctx.fillStyle = isCol ? '#ff9d2e' : '#ff52e5';
      ctx.beginPath();
      ctx.moveTo(ex, ey - sz); ctx.lineTo(ex + sz, ey); ctx.lineTo(ex, ey + sz); ctx.lineTo(ex - sz, ey);
      ctx.closePath();
      ctx.fill();
    }

    // Boss
    if (game.boss) {
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.arc(mapX(game.boss.x), mapY(game.boss.y), 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Squad
    ctx.fillStyle = '#3ff6ff';
    ctx.beginPath();
    ctx.arc(mapX(game.squad.x), mapY(game.squad.y), 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
