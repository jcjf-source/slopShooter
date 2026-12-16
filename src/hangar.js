import { Jukebox } from './jukebox.js';
import { TRACKS } from './score.js';
import { SECTORS } from './routes.js';
import { MODS, modFor, tuneColor } from './mods.js';
import { DEFAULT_MIX } from './mixer.js';
import { BIOMES, fmtNum, getBiome } from './utils.js';
import { WEAPON_MAP, LEVEL_PERKS, UPGRADES, BOSS_TYPES, DUO_SYNERGIES, ASCENSION_NODES } from './data.js';
import { KITS, KIT_MAP, DIRECTIVES, OPERATIONS, EVOLUTIONS, GOALS, MASTERY, starsIn, mastery,
  DIFFICULTIES, MISSIONS, missionFor, starReward,
  contractFor, kitAvailable, heatBonus, heatOf, dailyBreach, cleanPlan, defaultReserve } from './operations.js';
import { icon, installIcons } from './icons.js';

const $=id=>document.getElementById(id);
const pad=v=>String(v).padStart(2,'0');
export const clockText=seconds=>Math.floor(seconds/60)+':'+pad(Math.floor(seconds%60));
const ribbon=n=>'<span class="stars" aria-label="'+n+' stars">'+[0,1,2].map(i=>'<i class="'+(i<n?'lit':'')+'">'+icon('star')+'</i>').join('')+'</span>';
const ratio=(current,total)=>Math.max(0,Math.min(1,current/Math.max(1,total)));
function meter(value) {
  return `<div class="meter"><div style="width:${(value*100).toFixed(1)}%"></div></div>`;
}
export function profile(save) {
  // Ranks are cosmetic. Kit rewards are based on lifetime kills with each kit.
  const names=['Recruit','Trooper','Corporal','Sergeant','Lieutenant','Captain','Major','Colonel','Commander','Marshal'];
  const tier=Math.floor(Math.sqrt((save.kills||0)/500));
  const goal=500*(tier+1)**2;
  const from=500*tier**2;
  return {title:names[Math.min(names.length-1,Math.floor(tier/4))],tier:tier+1,
    goal,progress:ratio(save.kills-from,goal-from)};
}
const tabs=(entries,current)=>entries.map(([id,name])=>
  `<button data-page="${id}" class="${current===id?'on':''}" aria-pressed="${current===id}">${name}</button>`).join('');
const OK='<button data-close class="btn">Done '+icon('check')+'</button>';
const pages={
  horde:'Deployment',op:'Deployment',daily:'Deployment',kits:'Loadout',reserve:'Loadout',mods:'Loadout',heat:'Loadout',
  profile:'Codex',evolutions:'Codex',sectors:'Codex',threats:'Codex',help:'Field guide',settings:'Settings',music:'Soundtrack',
};
const hordeNav=[['horde','Endless horde'],['op','Operations'],['daily','Daily breach']];
const loadNav=[['kits','Starting kit'],['reserve','Reserve'],['mods','Mods'],['heat','Heat']];
const codexNav=[['profile','Career'],['evolutions','Evolutions'],['sectors','Sectors'],['threats','Enemies']];
const perkName=id=>LEVEL_PERKS.find(p=>p.id===id).name;
const rules=modifiers=>DIRECTIVES.filter(d=>modifiers.includes(d.id))
  .map(d=>`<div class="rule"><b>${d.name}</b> ${d.desc}</div>`).join('');

function missionCard(g,m,daily) {
  const hint={
    quickdraws:'Swap weapons within 1.65 seconds of a perfect dash.',
    clean:'Finish a wave without losing a soldier.',
    upgraded:'Shoot the gates on the right to upgrade them before crossing.',
    dodges:'Dash as a hostile shot is about to hit your squad.',
    links:'Stay inside a relay ring until it fills.',
  }[m.goal];
  const old=(daily?g.save.archive.daily:g.save.archive.ops)[m.id];
  const kit=KIT_MAP[m.kit];
  return `<article class="missionCard">
    <div class="mutedRow"><span class="label">${daily?m.id+' · UTC':m.label+' · Operation '+pad(m.index+1)}</span>${ribbon(old?.stars||0)}</div>
    <h2>${m.name}</h2>
    <div class="sectorName">${BIOMES[m.world].name} &nbsp; / &nbsp; ${m.waves} waves</div>
    <div class="objectives">
      <span>${icon('star')} Defeat ${BOSS_TYPES[m.boss].name.toLowerCase()} and clear the horde</span>
      <span>${icon('star')} ${GOALS[m.goal]} · ${m.count}</span>
      <span>${icon('star')} Clear in ${clockText(m.par)} or less</span>
    </div>
    ${hint?`<p class="fieldHint">${hint}</p>`:''}
    <div class="kitTitle" style="--c:${WEAPON_MAP[m.kit].color}">${icon(m.kit)}
      <div><b>${kit.name}</b><small>${WEAPON_MAP[m.kit].name}</small></div>
    </div>
    <p>${kit.desc} Reserve · ${WEAPON_MAP[m.reserve||defaultReserve(m.kit)].name}. Supplied gear only.</p>
    <div class="missionRules">${m.tier?`<div class="rule"><b>${m.label}</b> More titans, stronger hordes${m.tier===2?' and strikes every wave':''}.</div>`:''}${rules(m.heat)}</div>
    <p>Earn ${starReward(m)} medals per new star and a core for all three.</p>
    ${old?`<div class="recordLine">Best score <b>${fmtNum(old.score)}</b> · Fastest clear <b>${clockText(old.time)}</b></div>`:''}
  </article>`;
}

export function readDisplay() {
  let raw;
  try {raw=JSON.parse(localStorage.getItem('slopDisplay'));} catch {}
  const opts={ ...DEFAULT_MIX, quality:'auto', reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
    muted:false, music:true, scoreTrack:null, numbers:true, autoAim:true,autoRecruit:false,autoDraft:false };
  if(!raw||typeof raw!=='object')return opts;
  if(['auto','eco','balanced','ultra'].includes(raw.quality))opts.quality=raw.quality;
  if(Number.isInteger(raw.scoreTrack) && TRACKS[raw.scoreTrack])opts.scoreTrack=raw.scoreTrack;
  for(const [key,value] of Object.entries(opts)){
    if(typeof value==='boolean' && typeof raw[key]==='boolean')opts[key]=raw[key];
    if(typeof value==='number' && Number.isFinite(raw[key]))opts[key]=Math.round(Math.max(0,Math.min(100,raw[key])));
  }
  return opts;
}

export class Hangar {
  constructor(game,ui) {
    this.g=game;
    this.ui=ui;
    this.opts=readDisplay();
    this.box=new Jukebox(game);
    this.page='';
    this.op=game.plan.op;
    this.apply();
    installIcons();
    this.updateSound();
    $('btnMode').onclick=()=>this.open(game.plan.mode);
    $('btnDaily').onclick=()=>this.open('daily');
    $('btnLoadout').onclick=()=>this.open(game.plan.mode==='horde'?'kits':game.plan.mode);
    $('menuMedals').onclick=()=>ui.openShop('up');
    $('menuSettings').onclick=$('pauseSettings').onclick=()=>this.open('settings');
    $('btnHelp').onclick=()=>this.open('help');
    $('pauseHelp').onclick=()=>this.open('help');
    $('btnCodex').onclick=()=>this.open('evolutions');
    $('btnProfile').onclick=()=>this.open('profile');
    $('btnCloseHangar').onclick=()=>this.close();
    $('hangar').addEventListener('click',e=>this.handle(e));
    $('hangar').addEventListener('input', e => {
      const mix = e.target.dataset.mix;
      if (!Object.hasOwn(DEFAULT_MIX,mix)) return;
      game.audio.unlock();
      this.opts[mix] = Number(e.target.value);
      game.audio.setMix(this.opts);
      e.target.closest('label').querySelector('output').textContent = e.target.value + '%';
      try { localStorage.setItem('slopDisplay',JSON.stringify(this.opts)); } catch {}
    });
    const ash=document.querySelector('.ash');
    for(let i=1;i<=35;i++){
      const fleck=document.createElement('span');
      fleck.style.cssText=`left:${i*17%97}%;top:${48+i*13%60}%;--w:${2+i%9}px;--delay:-${i*1.35}s;--speed:${3.7+i%5}s`;
      ash.appendChild(fleck);
    }
  }
  apply() {
    const g=this.g,o=this.opts;
    if(g.renderer.budget.mode!==o.quality)g.renderer.setQuality(o.quality);
    g.audio.setMute(!!o.muted);
    if(!o.music || o.muted || !o.score || !o.master)this.box.close();
    g.audio.trackOverride=o.scoreTrack;
    g.audio.setMusic(!!o.music);
    g.audio.setMix(o);
    g.autoAim=!!o.autoAim;
    g.autoRecruit=!!o.autoRecruit;
    g.autoDraft=!!o.autoDraft;
    g.reducedMotion=!!o.reduced;
    g.renderer.reducedMotion=g.reducedMotion;
    if(g.reducedMotion)g.shake=g.renderer.chromatic=0;
    document.body.dataset.aim=g.autoAim?'auto':'manual';
    g.hideNumbers=!o.numbers;
    document.body.classList.toggle('reduced',g.reducedMotion);
    this.updateSound();
  }
  updateSound() {
    for(const id of ['btnMute','menuSound']){
      $(id).innerHTML=icon(this.g.audio.muted?'muted':'sound');
      $(id).setAttribute('aria-label',this.g.audio.muted?'Unmute sound':'Mute sound');
    }
    $('btnMusic').classList.toggle('off',!this.g.audio.musicOn);
    $('btnMusic').setAttribute('aria-pressed',String(this.g.audio.musicOn));
  }
  toggle(name,value) {
    this.opts[name]=value===undefined?!this.opts[name]:value;
    this.apply();
    try{localStorage.setItem('slopDisplay',JSON.stringify(this.opts));}catch{}
    if(this.page==='settings'||this.page==='music')this.draw(true);
  }
  title() {
    const g=this.g;
    const p=profile(g.save);
    const mission=contractFor(g.plan);
    $('profileRank').textContent='Rank '+pad(p.tier);
    $('profileName').textContent=p.title;
    $('rankXP').style.width=(2+98*p.progress)+'%';
    $('modeIcon').innerHTML=icon(g.plan.mode==='op'?'map':mission?'calendar':'horde');
    $('modeTitle').textContent=mission?.name||'Endless horde';
    const heat=heatOf(g.plan.heat);
    $('btnMode').classList.toggle('hardOp',!!mission?.tier);
    $('sectorLabel').textContent=mission ? (mission.tier?mission.label+'  /  ':'')+mission.waves+' waves' : (heat?'Heat '+heat+'  /  ':'')+'Wave '+pad(g.selectedSector);
    $('btnLoadout').innerHTML=icon(mission?'map':'loadout')+(mission?'Briefing':'Loadout');
    $('btnPlay').disabled=!g.renderer.supported;
    $('deployLabel').textContent='Deploy';
    $('bestTxt').innerHTML=[
      ['trophy','Best wave',g.save.bestWave],['star','Best score',g.save.bestScore],['skull','Total kills',g.save.kills],
    ].map(([id,label,val])=>`<div class="record"><i>${icon(id)}</i><div><small>${label}</small><b>${fmtNum(val)}</b></div></div>`).join('');
    $('shopReady').classList.toggle('hidden',!UPGRADES.some(u=>{
      const lv=g.save.up[u.id]||0;
      return lv<u.max && u.cost(lv)<=g.save.medals;
    })&&!ASCENSION_NODES.some(u=>{const lv=g.save.asc[u.id]||0;return lv<u.max&&u.cost(lv)<=g.save.cores;}));
  }
  open(page,preview=null) {
    if(!this.page){
      this.backTo=document.activeElement;
      this.op=preview?.baseId??this.g.plan.op;
      this.tier=preview?.tier??this.g.plan.tier;
      if(page!=='mods'||!this.modKit)this.modKit=this.g.plan.kit;
    }
    if(page==='mods' && (this.page==='kits'||this.page==='reserve'))
      this.modKit=this.page==='kits'?this.g.plan.kit:this.g.plan.reserve;
    if(this.page==='music' && page!=='music')this.box.close();
    if(page==='music' && this.page!=='music')this.box.open();
    this.page=page;
    this.draw();
    $('hangar').classList.remove('hidden');
    $('btnCloseHangar').focus({preventScroll:true});
  }
  close() {
    if(this.page==='music')this.box.close();
    this.page='';
    $('hangar').classList.add('hidden');
    if(!this.g.range && this.g.state==='menu'){
      this.g.save.plan=cleanPlan(this.g.save,this.g.plan);
      this.g.writeSave();
    }
    if(this.g.state==='menu')this.ui.renderMenu();
    if(this.backTo?.isConnected)this.backTo.focus({preventScroll:true});
  }
  handle(e) {
    const b=e.target.closest('button');
    if(!b||b.disabled)return;
    const d=b.dataset, g=this.g;
    if(d.music!==undefined) {
      this.box.handle(d.music,this);
      if(d.music!=='pin')this.draw(true);
      $('hangarBody').querySelector('[data-music="'+d.music+'"]')?.focus({preventScroll:true});
      return;
    }
    if(d.page) {
      if(this.page==='horde'&&loadNav.some(([id])=>id===d.page))g.plan.mode='horde';
      return this.open(d.page);
    }
    if(d.close!==undefined)return this.close();
    if (d.range !== undefined) {
      const page = this.page;
      this.close();
      const id=page==='mods'?this.modKit:page==='reserve'?g.plan.reserve:g.plan.kit;
      g.startRange(id,page,d.range?Number(d.range):g.plan.mods[id],page==='threats');
      return;
    }
    if (d.defaults !== undefined) {
      Object.assign(this.opts,DEFAULT_MIX,{ muted:false, music:true, scoreTrack:null });
      this.toggle('muted',false);
      return;
    }
    if(d.opt)return this.toggle(d.opt,d.val);
    if(d.op){this.op=d.op;this.draw(true);return;}
    if(d.tier!==undefined){this.tier=Number(d.tier);this.draw(true);return;}
    if(d.modKit)this.modKit=d.modKit;
    if(d.mod!==undefined){
      const id=this.modKit, level=Number(d.mod);
      if(level>0 && level<=mastery(g.save,id))g.plan.mods[id]=level;
      else if(!level)delete g.plan.mods[id];
    }
    if(d.kit){
      const slot=this.page==='reserve'?'reserve':'kit';
      const other=slot==='reserve'?'kit':'reserve';
      if(d.kit===g.plan[other]) g.plan[other]=g.plan[slot];
      g.plan[slot]=d.kit;
    }
    if(d.heat){
      const heat=g.plan.heat;
      g.plan.heat=heat.includes(d.heat)?heat.filter(id=>id!==d.heat):[...heat,d.heat];
    }
    if(d.reset!==undefined)g.plan.heat=[];
    if(d.sector)g.selectedSector=Number(d.sector);
    if(d.select!==undefined){
      g.plan.mode=this.page;
      if(this.page==='op'){
        g.plan.op=this.op;
        g.plan.tier=this.tier;
      }
      this.close();
      return;
    }
    this.draw(true);
  }
  draw(keep=false) {
    const g=this.g, plan=g.plan, page=this.page;
    const panel=$('hangarBody');
    const top=keep?panel.scrollTop:0;
    const inner=keep?panel.querySelector('.opList')?.scrollTop||0:0;
    let nav='', note='', body='', footer=OK;
    if(hordeNav.some(([k])=>k===page)){
      nav=tabs(hordeNav,page);
      note=starsIn(g.save)+' / '+OPERATIONS.length*DIFFICULTIES.length*3+' stars';
      footer=`<button data-select class="btn">${icon('check')} Select ${page==='op'?'operation':page==='daily'?'daily breach':'endless horde'}</button>`;
      if(page==='horde'){
        body=`<div class="sectionHead">Endless horde</div>
          <p>Break through wave 100 to face the Overlord, then push on in Overrun. A new sector opens every ten waves. Warp to a sector to restore your best saved build.</p>
          <div class="sectionHead">Starting sector</div><div class="choiceGrid">
          ${g.save.unlockedSectors.map(n=>`
            <button class="choice ${n===g.selectedSector?'picked':''}" data-sector="${n}">
              ${icon('map')}<span><b>Wave ${pad(n)}</b><small>${getBiome(n).name}</small></span>
              ${g.save.warpSnaps[n]?icon('star'):''}
            </button>`).join('')}
            <div class="choice locked">${icon('lock')}<span><b>Wave ${pad(g.save.unlockedSectors.at(-1)+10)}</b><small>Next sector</small></span></div>
          </div>
          <div class="sectionHead">Loadout</div><div class="choiceGrid">
            <button class="choice" data-page="kits">${icon(plan.kit)}<span><b>${KIT_MAP[plan.kit].name}</b><small>Starting kit</small></span>${icon('arrow')}</button>
            <button class="choice" data-page="reserve">${icon(plan.reserve)}<span><b>${WEAPON_MAP[plan.reserve].name}</b><small>Reserve weapon</small></span>${icon('arrow')}</button>
            <button class="choice" data-page="heat">${icon('heat')}<span><b>Heat ${heatOf(plan.heat)}</b><small>${heatBonus(heatOf(plan.heat)).toFixed(2)}× medals</small></span>${icon('arrow')}</button>
          </div>`;
      }else if(page==='op'){
        body=`<div class="levelTabs">${DIFFICULTIES.map((label,tier)=>{
          const total=MISSIONS[tier].reduce((sum,m)=>sum+(g.save.archive.ops[m.id]?.stars||0),0);
          return `<button aria-pressed="${tier===this.tier}" data-tier="${tier}">${label}<small>${icon('star')}${total}/36</small></button>`;
        }).join('')}</div>
        <div class="ops"><div class="opList">${MISSIONS[this.tier].map((m,i)=>`
          <button class="opChoice ${m.baseId===this.op?'picked':''}" data-op="${m.baseId}" aria-pressed="${m.baseId===this.op}">
            <span>${pad(i+1)}</span>${m.name}${ribbon(g.save.archive.ops[m.id]?.stars||0)}
          </button>`).join('')}</div>
          ${missionCard(g,missionFor(this.op,this.tier),false)}</div>`;
      }else{
        const m=dailyBreach();
        body=`<div class="dailyWrap">${missionCard(g,m,true)}<p>Everyone gets the same starting kit, wave plan, gates and draft seed for the day. Resets at midnight UTC. Scores are stored on this device.</p></div>`;
      }
    }else if(page==='mods'){
      const id=this.modKit;
      nav=tabs(loadNav,page);
      note='Mastery '+mastery(g.save,id)+' / 3';
      body=modBench(g,id);
      footer=`<button data-range class="btn alt" ${g.renderer.supported?'':'disabled'}>${icon('cross')} Firing range</button>` + OK;
    }else if(page==='heat'||page==='kits'||page==='reserve'){
      nav=tabs(loadNav,page);
      const total=heatOf(plan.heat);
      note='Heat '+total+'  /  '+heatBonus(total).toFixed(2)+'× medals';
      if(page==='kits'||page==='reserve'){
        const backup=page==='reserve';
        footer=`<button data-range class="btn alt" ${g.renderer.supported?'':'disabled'}>${icon('cross')} Firing range</button>` + OK;
        body=`<p class="loadoutHint">${backup?
          'Swap with Q or tap Swap. Both weapons share MK and rarity. Your '+KIT_MAP[plan.kit].name+' trait stays active.':
          'Your trait lasts all run. Swap to your '+WEAPON_MAP[plan.reserve].name+' reserve with Q or tap Swap.'}</p>
          <div class="kitGrid">${KITS.map(k=>{
            const w=WEAPON_MAP[k.id], open=kitAvailable(g.save,k);
            const current=(backup?plan.reserve:plan.kit)===k.id;
            const opposite=(backup?plan.kit:plan.reserve)===k.id;
            return `<button class="tile kitTile ${current?'picked':''}" data-kit="${k.id}" style="--c:${w.color}" ${open?'':'disabled'} aria-pressed="${current}">
              <span class="kitTitle">${icon(open?k.id:'lock')}<span><b>${backup?w.name:k.name}</b><small>${backup?w.action:w.name}</small></span>${current?icon('check'):opposite?'<em class="otherSlot">'+(backup?'Kit':'Reserve')+'</em>':''}</span>
              <span class="kitImage"><img src="./assets/kits/${k.id}.webp" alt=""></span>
              ${backup?
                `<span class="text"><b>+</b> ${w.benefit}</span><span class="text"><b>−</b> ${w.cost}</span>`:
                `<span class="perk">${k.trait}</span><span class="text">${k.desc}</span>`}
              ${plan.mods[k.id]?`<small class="unlock">${modFor(k.id,plan.mods[k.id]).name} mod</small>`:''}
              ${open?'':`<small class="unlock">Unlock · ${fmtNum(k.unlock)} kills or ${k.stars} stars</small>`}
            </button>`;
          }).join('')}</div>`;
      }else{
        body=`<p>Stack challenges for +15% medals and +10% mega-boss cores per Heat. Clear wave five from a fresh start to set a kit record.</p>
          <div class="kitGrid heatGrid">${DIRECTIVES.map(d=>{
            const on=plan.heat.includes(d.id);
            return `<button class="tile ${on?'picked':''}" data-heat="${d.id}" aria-pressed="${on}">
             <span class="mutedRow"><b>${d.name}</b><em>${on?icon('check'):''} +${d.heat}</em></span>
             <span class="text">${d.desc}</span>
            </button>`;
          }).join('')}</div>`;
        footer='<button class="link" data-reset>Clear all</button>'+OK;
      }
    }else if(codexNav.some(([id])=>id===page)){
      nav=tabs(codexNav,page);
      note=Object.keys(g.save.archive.evolved).length+' / '+EVOLUTIONS.length+' evolved';
      if(page==='sectors')note=g.save.archive.sectors.filter(s=>s.dangerous).length+' / 7 high risk';
      if(page==='threats') {
        note='Horde intel';
        if(g.state==='menu')footer=`<button data-range class="btn alt" ${g.renderer.supported?'':'disabled'}>${icon('cross')} Try twin rifts</button>` + OK;
      }
      body=page==='profile'?career(g):page==='sectors'?sectorBook(g):page==='threats'?threats():codex(g);
    }else if(page==='music'||page==='settings'){
      nav=tabs([['settings','Game & audio'],['music','Soundtrack']],page);
      body=page==='music'?this.box.view():settings(this.opts,g);
      if(page==='music')note=TRACKS.length+' tracks';
    }
    else body=guide(g);
    $('hangarTitle').textContent=pages[page];
    $('hangarNote').textContent=note;
    $('hangarNav').innerHTML=nav;
    panel.innerHTML=body;
    if(page==='music')this.box.spectrum($('spectrum'));
    $('hangarFooter').innerHTML=footer;
    panel.scrollTop=top;
    const list=panel.querySelector('.opList');
    if(list){
      list.scrollTop=inner;
      const active=list.querySelector('.picked');
      if(active)requestAnimationFrame(()=>{
        if(!active.isConnected)return;
        const rect=active.getBoundingClientRect(), view=list.getBoundingClientRect();
        if(rect.top<view.top)list.scrollTop+=rect.top-view.top;
        else if(rect.bottom>view.bottom)list.scrollTop+=rect.bottom-view.bottom;
      });
    }

  }
}

function modBench(g,id){
  const w=WEAPON_MAP[id], selected=g.plan.mods[id]||0;
  const k=KIT_MAP[id],kills=g.save.archive.kits[id].kills;
  return `<p>Choose one mod per weapon for Endless Horde. Test any mod in the range. Operations and Daily Breach use stock weapons.</p>
    <div class="modStrip">${KITS.map(o=>{
      const item=WEAPON_MAP[o.id];
      return `<button data-mod-kit="${o.id}" style="--c:${item.color}" aria-pressed="${o.id===id}" title="${item.name}">
        <img src="./assets/kits/${o.id}.webp" alt=""><b>${item.name}</b><small>${modFor(o.id,g.plan.mods[o.id])?.name||'Stock'}</small>
      </button>`;
    }).join('')}</div>
    <div class="modHeading"><span class="sectionHead">${w.name}</span><span>${k.name} · ${fmtNum(kills)} kills</span></div>
    <div class="kitGrid tunes">${[{name:'Stock',benefit:w.benefit,cost:w.cost},...MODS[id]].map((m,i)=>{
      const locked=i>mastery(g.save,id);
      return `<article class="tile ${i===selected?'picked':''}" style="--c:${tuneColor(i)}">
        <div class="kitTitle">${icon(locked?'lock':i===selected?'check':id)}<b>${m.name}</b></div>
        <span class="text"><b>+</b> ${m.benefit}</span><span class="text"><b>−</b> ${m.cost}</span>
        ${locked?`<small class="unlock">${fmtNum(MASTERY[i-1]-kills)} more ${k.name} kills</small>`:''}
        <div class="row">
          <button data-mod="${i}" class="btn small alt" aria-pressed="${i===selected}" ${locked?'disabled':''}>${locked?'Locked':i===selected?'Fitted':'Fit'}</button>
          <button data-range="${i}" class="link" aria-label="Try ${m.name} in range" ${g.renderer.supported?'':'disabled'}>${icon('cross')} Try</button>
        </div>
      </article>`;
    }).join('')}</div>`;
}

function sectorBook(g) {
  return `<p>After each ten-wave sector, choose your next route with 1 or 2. Finish the objective and clear ten waves for extra medals. High-risk routes also award a core. Auto-perks takes the standard route.</p>
    <div class="kitGrid worlds">${SECTORS.map((o,i)=>{
      const record=g.save.archive.sectors[i], b=BIOMES[i];
      return `<article class="tile" style="--c:${b.accent}">
        <div class="worldArt" style="--scene:url('./assets/textures/${o.art}.webp')">
          <strong>${b.name}</strong>${record.dangerous?icon('trophy'):''}
        </div>
        <span class="perk">${o.threat}</span><span class="text">${o.rule}</span>
        <span class="unlock">${record.cleared} cleared · ${record.completed} goals · ${record.dangerous} high risk</span>
      </article>`;
    }).join('')}</div>`;
}

function career(g) {
  const p=profile(g.save);
  return `<div class="sectionHead">Rank ${pad(p.tier)} · ${p.title}</div>
    <p>${fmtNum(g.save.kills)} lifetime kills · ${fmtNum(p.goal-g.save.kills)} to next rank · ${fmtNum(g.save.archive.victories)} core breaches.</p>
    ${meter(p.progress)}
    <div class="sectionHead">Kit mastery</div>
    <p>Earn 40, 150 and 500 medals at 2K, 15K and 75K kills per starting kit. The first two ranks each unlock a weapon mod. Every rank cuts swap cooldown by 0.2s and adds 0.25s to Quickdraw in Endless Horde.</p>
    <div class="kitGrid">${KITS.map(k=>{
      const r=g.save.archive.kits[k.id];
      const rank=mastery(g.save,k.id);
      return `<div class="tile" style="--c:${WEAPON_MAP[k.id].color}">
        <span class="kitTitle">${icon(k.id)}<span><b>${k.name}</b><small>${fmtNum(r.kills)} kills · ${rank}/3</small></span></span>
        ${meter(ratio(r.kills,MASTERY[rank]||1))}
        <span class="text">Wave ${r.wave} &nbsp;·&nbsp; Heat ${r.heat}</span>
      </div>`;
    }).join('')}</div>`;
}
function codex(g) {
  return `<p>Get both perks to level 2 in one run to unlock a duo. At level 3 each, look for the evolution in your next draft. Max out all upgrades to unlock repeatable Limit Breaks.</p>
    <div class="kitGrid">${EVOLUTIONS.map(e=>{
      const duo=DUO_SYNERGIES.find(d=>d.id===e.duo);
      const found=g.save.archive.evolved[e.id], active=g.save.archive.duos[e.duo];
      return `<article class="tile" style="--c:${e.color}">
        <span class="kitTitle">${icon(e.id)}<span><b>${e.name}</b><small>${found?'Evolved':active?'Duo found':'Undiscovered'}</small></span>${found?icon('check'):''}</span>
        <span class="recipe">${e.req.map(perkName).join(' + ')}</span>
        <span class="text"><b>${duo.name}</b> · ${duo.desc}</span>
        <span class="text"><b>Evolution</b> · ${e.desc()}</span></article>`;
    }).join('')}</div>`;
}
function threats() {
  const units=[
    ['custodian','Custodian','Wave 3','Silence the green banner before the rally. Killing the Custodian takes the speed boost away from its escort.','#73ffb8'],
    ['harrier','Harrier','Wave 7','The orange circle marks its landing. Move out of the ring or take it down before impact.','#ffab67'],
    ['leech','Leech','Wave 8','Dash to cut the purple tether. A full drain costs 25% charge or 1.5 seconds of active Overdrive.','#e292ff'],
    ['bellkeeper','Bellkeeper','Wave 11+','Kill it during the chime to stop the pulse. Once the gold ring spreads, dash through it or outrun it.','#ffe479'],
    ['colossus','Siege Colossus','Wave 2','Keep hitting the plates to interrupt its salvo. Overlapping blasts lose power. Each broken plate exposes more of the core and adds 25% damage.','#ff9659'],
  ];
  return `<div class="bestiary">${units.map(([id,name,wave,desc,col])=>
    `<article class="tile specimen" style="--c:${col}">
      <img width="100" height="100" src="./assets/kits/${id}.webp" alt="">
      <div><span class="kitTitle"><b>${name}</b><small>${wave}</small></span>
      <span class="text">${desc}</span></div></article>`).join('')}
    <article class="tile"><span class="kitTitle">${icon('cross')}<b>Landing armour</b></span>
      <span class="text">The four specialists arrive with segmented health bars. Stun them or cut the Leech’s link to break their armour early. Once the bar turns white, every hit deals full damage.</span></article>
    <article class="tile"><span class="kitTitle">${icon('cross')}<b>Twin rifts</b></span>
      <span class="text">From wave 4, tap a lane or press J / K / L. Shoot down the centre for gates. Earn five medals on each side where fewer than 12 troops cross the line.</span></article>
    <article class="tile" style="--c:#ffcb6e"><span class="kitTitle">${icon('horde')}<b>Adaptation</b></span>
      <span class="text">Every three waves the horde adapts to your sustained firepower and losses. Clean waves or rapid squad growth raise threat. Heavy losses lower it. Temporary boosts are ignored.</span></article>
    </div>`;
}

function settings(o,g) {
  return `<div class="sectionHead">Rendering</div>
    <div class="tabs quality">${['auto','eco','balanced','ultra'].map(q=>
      `<button data-opt="quality" data-val="${q}" aria-pressed="${q===o.quality}" class="${q===o.quality?'on':''}">${q}</button>`).join('')}</div>
    <p>${o.quality==='auto'?'Auto adjusts resolution and effects during play. Currently '+['Eco','Balanced','Ultra'][g.renderer.qualityLevel]+'.':o.quality==='eco'?'Direct rendering with fewer particles and contact shadows.':o.quality==='balanced'?'Volumetric lighting and bloom at a lower resolution.':'Full lighting, bloom, higher detail and dynamic shadows.'}</p>
    <div class="sectionHead mixHead">Sound <button class="link" data-defaults>Reset mix</button></div>
    <div class="mixSliders">${[['master','Master'],['weapons','Weapons'],['effects','Effects'],['score','Music']].map(([k,label])=>{
      const value=g.audio.mix[k];
      return `<label class="mixSlider"><span>${label}</span><output>${value}%</output>
        <input type="range" data-mix="${k}" min="0" max="100" value="${value}" aria-label="${label} volume"></label>`;
    }).join('')}</div>
    <div class="settingsGrid">${[['music','Music','music'],['muted','Mute all','sound'],['smallSpeakers','Phone EQ','sound'],
      ['reduced','Reduced motion','dash'],['numbers','Damage numbers','crit'],
      ['autoAim','Auto-aim','cross'],['autoRecruit','Auto-recruit','recruit'],['autoDraft','Auto-perks','cards']].map(([id,name,symbol])=>
      `<button data-opt="${id}" class="choice toggle ${o[id]?'picked':''}" aria-pressed="${!!o[id]}">${icon(symbol)}${name}<small>${o[id]?'ON':'OFF'}</small></button>`).join('')}</div>`;
}

function guide(g) {
  const tips=[
    ['horde','Hold the bridge','Drag anywhere on the battlefield to move, or use WASD or the arrow keys. Your squad fires automatically. Stay left to fight the horde.'],
    ['cross','Touch aim','Move with one thumb and drag a second finger to override auto-aim. Release to resume targeting. With auto-aim off, drag on the left to move and on the right to aim.'],
    ['gate','Claim gates','Cross to the right near the bottom of the bridge. Shoot a gate to improve it, then step through to collect it. Return left before the horde breaks through.'],
    ['horde','Twin rifts','In Horde, watch for two portals from wave 4. Tap a lane or use J / K / L. Drag or steer to take over. Cross behind the striped line to switch sides. The centre holds the gates.'],
    ['shield','Threat level','Every three Horde waves, the enemy adapts to your build. Fast growth and low losses raise threat. Heavy losses bring relief. Open the Codex to learn how to counter each new enemy.'],
    ['rifle','Swap & Quickdraw','Tap Swap or press Q. Your old weapon becomes your reserve when you take a new weapon gate. Both keep your current MK and rarity. Swap within 1.65 seconds of a perfect dash for +50% damage and instant spin, focus or first rail shot.'],
    ['cross','Intercept flanks','After wave 5, a warning marks where a group will break through. Clear every marked unit in four seconds for +2 MK on both weapons.'],
    ['hex','Secure relays','Stand inside a marked ring until it fills. A moving relay takes a steady hand. Rewards include free perk choices and reinforcements.'],
    ['dash','Phase dash','Tap Dash, right-click or press Space to dodge. A perfect dash earns charge. Against a boss on the left, it also breaks a shield or returns 8% of its health as damage. Dash during Last Stand to recover once per run.'],
    ['bolt','Overdrive','Kills charge the meter. Tap Overdrive or press E for a burst of firepower that clears nearby hostile shots.'],
    ['recruit','Reinforce','Spend coins on troops with Recruit or F. Every ten soldiers merge into one stronger unit. Keep moving to avoid red warnings.'],
    ['cards','Evolve perks','Choose a perk on level-up. Match the pairs in the Codex for special powers, or enable Auto-perks to draft while you fight.'],
    ['map','Sector routes','After every ten waves of Horde, choose your next destination. Take a high-risk route for additional hazards and a chance at a core. See the Codex for all seven sectors.'],
    ['cross','Firing range','Try every weapon, even before you unlock it. Solo isolates weapon audio. Tap the range controls to change targets, distance, rarity and squad size, or press Q, C, V and F. Use 1–6 to switch weapons and B to test mods. DPS measures health removed over four seconds.'],
    ['loadout','Shortcuts','T toggles auto-aim or mouse aim. R toggles auto-recruit, or rerolls a draft. G toggles auto-perks. M mutes sound. Escape or P pauses.'],
  ];
  return `<div class="guide">${tips.map(([id,name,text])=>`<div>${icon(id)}<div><b>${name}</b><p>${text}</p></div></div>`).join('')}</div>`;
}
