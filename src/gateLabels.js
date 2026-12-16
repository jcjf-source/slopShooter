import { RARITIES, getStatSynergy } from './data.js';
import { onBelt } from './lanes.js';
import { clamp } from './utils.js';

// Each stat has a silhouette that stays recognisable when there isn't room
// for another distant nameplate. Coordinates are local to a 24-unit shield.
const crest={
  army:'M6 4L12 2L18 4L19 12L16 13L15 19L12 21L9 19L8 13L5 12ZM6 9L10 11H14L18 9M12 11V17',
  dmg:'M4 15L14 5L20 4L19 10L9 20ZM4 11L13 20M14 6L18 10',
  rof:'M11 2H18L13 10H20L8 22L10 14H4Z',
  crit:'M12 2V8M12 16V22M2 12H8M16 12H22M12 4A8 8 0 1 0 12 20A8 8 0 1 0 12 4',
  crit_dmg:'M13 2L15 8L22 7L17 13L21 19L14 17L10 22L8 16L2 17L6 11L3 5L10 7Z',
  speed:'M4 6L10 12L4 18M12 6L18 12L12 18',
  armor:'M12 2L20 5V11Q20 17 12 22Q4 17 4 11V5ZM12 7V16',
  mk:'M4 10L12 4L20 10M4 18L12 12L20 18',
  triple:'M12 20V4M9 7L12 4L15 7M8 18L3 8L3 12M3 8L7 10M16 18L21 8L21 12M21 8L17 10',
  drone:'M7 10L12 7L17 10V15L12 18L7 15ZM2 6V14H6M22 6V14H18M5 6H1M23 6H19M11 12H13',
};
const paths={};
const inks=['#edfbff','#56ff99','#69cdff','#e399ff','#ffe57e','#ff8875','#f7acff','#f7f7ff'];

function badge(ctx,id,x,y,r,ink){
  const key=crest[id]?id:'army';
  const glyph=paths[key]??=new Path2D(crest[key]);
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(r/16,r/16);
  ctx.lineJoin='round';
  ctx.lineCap='round';
  ctx.beginPath();
  for(let j=0;j<6;j++){
    const t=(j+.5)*Math.PI/3;
    ctx.lineTo(16*Math.cos(t),16*Math.sin(t));
  }
  ctx.closePath();
  ctx.fillStyle='#041321ee';
  ctx.fill();
  ctx.strokeStyle=ink;
  ctx.lineWidth=1.55;
  ctx.stroke();
  ctx.translate(-12,-12);
  ctx.strokeStyle='#fff';
  ctx.lineWidth=2.2;
  ctx.stroke(glyph);
  ctx.restore();
}

export function drawGateLabels(ui,ctx,game){
  const {renderer:r,w,h,small}=ui;
  const tiny=h<=535;
  // In phone landscape the belt is so foreshortened that even a single
  // line of type can hide the next prize. Use the open sky on the right.
  // The twin layout needs that space for the second horde.
  const beside=tiny && w>=548 && w>=1.6*h && !game.run.split;
  const sq=game.squad;
  const belt=onBelt(game,sq.x);
  let above=h, count=0;
  for(const pair of game.gates){
    const slot=pair.slot;
    if(!slot||slot.claimed||pair.y<-580||pair.y>sq.y+34)continue;
    const foot=r.project(pair.cx,pair.y,2);
    const cap=r.project(pair.cx,pair.y,95);
    const centre=r.project(pair.cx,pair.y,49);
    if(foot.y>h+38 || cap.y<55 || !centre.visible)continue;
    const evolved=slot.evolvedUntil>game.time;
    const ink=evolved?'#ffda62':inks[slot.rar], rarity=RARITIES[slot.rar];
    const shown=pair.reveal(game)*clamp((pair.y+580)/145,0,1);
    if(shown<=.01)continue;
    ctx.save();
    ctx.globalAlpha=shown;
    if(!slot.weapon && (beside || centre.y<above-6)){
      const space=(beside?foot.y:Math.min(foot.y,above-3))-cap.y;
      const radius=Math.min(small?16:24,space*.405);
      if(radius>6){
        const y=cap.y+space*.5;
        ui._reserve(centre.x,y,2*radius,2*radius,true);
        badge(ctx,slot.def.id,centre.x,y,radius,ink);
      }
    }else if(slot.weapon){
      const span=centre.s*Math.min(140,(pair.x2-pair.x1)*.74);
      ui._reserve(centre.x,centre.y,span,span*.41,true);
    }
    // The inscription rides just above the uprights. Never draw through the
    // model, the squad count or a closer gate. Distant gates use one line.
    const primary=!count&&(!tiny||beside);
    const narrow=small&&game.run.split;
    // At high foreshortening keep the far gate visible as a hologram
    // until its text fits between the other two without covering a front.
    if(!beside && count>=2 && above-cap.y<22){ctx.restore();continue;}
    const text=slot.getLabel(game).toUpperCase();
    const size=primary?(beside?14:narrow?15:small?16:21):tiny?12:narrow?13:small?14:16;
    ctx.font='900 '+size+'px Barlow';
    const labelWidth=ctx.measureText(text).width;
    const wide=clamp((pair.x2-pair.x1)*cap.s,narrow?62:small?84:105,small?115:183);
    const edge=beside?r.project(pair.x2+14,pair.y,49).x:0;
    const limit=beside?clamp(w-edge-20,88,124):narrow?108:small?128:204;
    const width=Math.min(Math.max(wide,labelWidth+(narrow?13:21),primary?small?91:153:0),limit);
    const tier=slot.tier?' +'+slot.tier:'';
    const fill=clamp(slot.charge/Math.max(1,slot.chargeReq),0,1);
    const boosted=slot.weapon||game.range?null:getStatSynergy(game.weaponId,slot.def.id);
    const hint=game.range?(belt?'Charging':game.run.split?'Centre to test':'Cross right') :
      slot.weapon?(slot.weapon===game.weaponId?'Power up':slot.sub) :
      boosted==='best'?'Synergy':boosted==='nerf'?'Weak match':belt?'Charging':game.wave===1?'Shoot to upgrade':'';
    const sub=primary&&hint;
    const sh=sub?(small?11:14):0;
    const height=size+(primary?small?17:21:7)+sh;
    const x=clamp(beside?edge+14+width*.5:cap.x,width*.5+4,w-width*.5-4);
    const bottom=beside?Math.min(centre.y+height*.5,above-5,h-76):Math.min(cap.y+2,above-3);
    const y=bottom-height*.5;
    if(cap.y-bottom>8||bottom-height<(tiny?51:68)){ctx.restore();continue;}
    ui._reserve(x,y,width,height,true);
    above=bottom-height;
    count++;
    const a=x-width*.5,b=x+width*.5,top=bottom-height;
    if(beside){
      ctx.beginPath();
      ctx.moveTo(edge,centre.y);
      ctx.lineTo(a,y);
      ctx.strokeStyle=ink;ctx.lineWidth=1.5;ctx.stroke();
      ctx.fillStyle=ink;ctx.fillRect(edge-1.5,centre.y-1.5,3,3);
    }
    const cut=primary?7:4;
    ctx.beginPath();
    ctx.moveTo(a+cut,top);ctx.lineTo(b-cut,top);ctx.lineTo(b,top+cut);
    ctx.lineTo(b,bottom-cut);ctx.lineTo(b-cut,bottom);ctx.lineTo(a+cut,bottom);
    ctx.lineTo(a,bottom-cut);ctx.lineTo(a,top+cut);ctx.closePath();
    const wash=ctx.createLinearGradient(0,top,0,bottom);
    wash.addColorStop(0,evolved?'#714116fa':'#1d3447f9');wash.addColorStop(.5,'#07121eef');wash.addColorStop(1,'#02080fe9');
    ctx.fillStyle=wash;ctx.fill();
    ctx.strokeStyle=ink+(evolved?'ed':'95');ctx.lineWidth=evolved?1.65:1;ctx.stroke();
    ctx.fillStyle=ink;
    ctx.fillRect(a+cut,top,width-2*cut,1.6);
    ctx.textBaseline='middle';ctx.textAlign='center';
    if(primary){
      const meta=(evolved?'EVOLVED':rarity.name.toUpperCase())+tier;
      ctx.font='800 '+(small?10:12)+'px Barlow';
      const v=top+(small?8:10);
      ctx.fillText(meta,x,v,width-25);
      const gap=ctx.measureText(meta).width*.5+6;
      for(const sign of [-1,1]){
        const inset=gap+4;
        ctx.fillRect(x+sign*inset-2,v-1,4,2);
      }
    }
    ctx.fillStyle='#fffdf2';
    ctx.font='900 '+size+'px Barlow';
    ctx.fillText(text,x,primary?bottom-sh-size*.5-3:y+.5,width-11);
    if(sub){
      ctx.font='800 '+(small?10:12)+'px Barlow';
      ctx.fillStyle=boosted==='nerf'?'#ff9285':boosted==='best'?'#6bfbc8':ink;
      ctx.fillText(hint.toUpperCase(),x,bottom-sh*.5-2,width-10);
    }
    if(fill>0||belt){
      ctx.fillStyle='#020914';ctx.fillRect(a+cut,bottom-2,width-2*cut,4);
      ctx.fillStyle='#81fff3';ctx.fillRect(a+cut,bottom-2,(width-2*cut)*fill,4);
    }
    ctx.restore();
  }
}
