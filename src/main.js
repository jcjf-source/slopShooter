import { threatLabel } from './pressure.js';
import { frontReadout, twinControls, LEAK_LIMIT, FRONT_MEDALS } from './lanes.js';
import { SECTORS, routeProgress } from './routes.js';
import { activeMod } from './mods.js';
import { meterState } from './arsenal.js';
import { bindRange, rangeState, rangeMeter, rangeKey, exitRange } from './rangeUI.js';
import { BIOMES, fmtNum, toRoman, clamp, DIVIDER_X } from './utils.js';
import { AudioFX } from './audio.js';
import { WEAPON_MAP, RARITIES, LEVEL_PERKS, DUO_SYNERGIES, UPGRADES, UPGRADE_CATS, ASCENSION_NODES, ACHIEVEMENTS, POWERUPS, getStatSynergy, computeWeaponProfile, multiShotStreams } from './data.js';
import { WebGLRenderer } from './renderer.js';
import { UIOverlay } from './overlay.js';
import { Hangar, clockText } from './hangar.js';
import { icon } from './icons.js';
import { KIT_MAP, EVOLUTIONS, GOALS, nextMission, objectiveStars, cleanPlan, autoPick } from './operations.js';
import { Game } from './game.js';

// ============================================================================
// Input Manager (Keyboard, Mouse, Right-Click Dash, Touch Joystick)
// ============================================================================
class Input {
  constructor() {
    this.keys = new Set();
    this.pointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.3, hasMoved: false };
    this.touch = { active: false, id: null, ox: 0, oy: 0, cx: 0, cy: 0 };
    this.aimStick={active:false,heading:null};
  }

  axis() {
    let x = 0, y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    if (this.touch.active) {
      const dx = this.touch.cx - this.touch.ox;
      const dy = this.touch.cy - this.touch.oy;
      const dist = Math.hypot(dx, dy);
      if (dist > 6) {
        const mag = Math.min(1, dist / 44);
        x += (dx / dist) * mag;
        y += (dy / dist) * mag;
      }
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }
}

// ============================================================================
// DOM UI Controller
// ============================================================================
// Drawn currency icons (emoji render differently on every OS)
const ICON_MEDAL = '<svg class="cIco" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2h4l1 5-3 1zM17 2h-4l-1 5 3 1z" fill="#e0484f"/><circle cx="12" cy="15" r="7" fill="#f5b82e" stroke="#fff3b0" stroke-width="1.5"/><path d="M12 11l1.2 2.5 2.7.3-2 1.9.5 2.7-2.4-1.3-2.4 1.3.5-2.7-2-1.9 2.7-.3z" fill="#7a4a06"/></svg>';
const ICON_CORE = '<svg class="cIco" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#d878ff" stroke="#f3d6ff" stroke-width="1"/></svg>';

class UIController {
  constructor() {
    this.el = (id) => document.getElementById(id);
    this.shopTab = 'up';
    this.buyMult = 1; // 1 | 10 | 'max'
    this.hc = {};
    this.game = null;
  }

  setText(id, val) {
    if (this.hc[id] === val) return;
    this.hc[id] = val;
    const node = this.el(id);
    if (node) node.textContent = val;
  }

  showBanner(title, sub, color) {
    const b = this.el('banner');
    b.style.setProperty('--c', color);
    b.querySelector('h2').textContent = title;
    b.querySelector('p').textContent = sub;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  toast(tag, title, desc) {
    const box = this.el('toasts');
    const div = document.createElement('div');
    div.className = 'toast'+(this.game?.state==='playing'?' inField':'');
    div.innerHTML = `<div class="tt">${tag}</div><div class="tn">${title}</div><div class="td">${desc}</div>`;
    if (box.children.length >= 2) box.firstElementChild.remove();
    box.appendChild(div);
    setTimeout(() => div.remove(), 3900);
  }

  syncOverlays() {
    const g = this.game;
    g.audio.setScene(g.state==='route'?'draft':g.state);
    rangeState(g);
    document.body.dataset.state = g.state;
    for (const [id,state] of Object.entries({
      hud:'playing', topBtns:'playing', actionBar:'playing', menu:'menu',
      routeMenu:'route', pauseMenu:'paused', victoryMenu:'victory', overMenu:'over', draftModal:'draft',
    })) this.el(id).classList.toggle('hidden',g.state !== state);
    if (g.state !== 'playing') {
      this.el('banner').classList.remove('show');
      this.resetInput?.();
    }
    if (g.state === 'menu') this.renderMenu();
    if (g.state === 'paused') this.renderPause();
    if (g.state === 'playing') {
      document.activeElement?.blur();
      this.updateHud(g,true);
    }
  }

  showRoutes(options) {
    this.syncOverlays();
    this.setText('routeWaves','Waves '+options[0].start+' – '+options[0].end);
    this.el('routes').innerHTML=options.map((c,i)=>{
      const biome=BIOMES[c.world], sector=SECTORS[c.world];
      return `<button class="routeChoice" data-route="${i}" style="--c:${biome.accent};--scene:url('./assets/textures/${sector.art}.webp')">
        <span class="routeArt"><small>${i?'High risk':'Standard'}</small><kbd>${i+1}</kbd><strong>${biome.name}</strong></span>
        <span class="routeDetails">
          <span class="routeRule"><b>${i?sector.threat:'Regular waves'}</b> ${i?sector.rule:'The usual mix of horde formations, bosses and field events.'}</span>
          <span class="routeGoal">${icon('star')} ${GOALS[c.goal]} · ${c.count}</span>
          <span class="routeReward">${ICON_MEDAL} +${c.reward} ${i?ICON_CORE+' +1':''}${icon('arrow')}</span>
        </span>
      </button>`;
    }).join('');
  }

  renderMenu() {
    const g = this.game;
    if (!g.save.unlockedSectors.includes(g.selectedSector)) g.selectedSector=1;
    this.el('menuMedals').innerHTML = `<span class="curChip medal">${ICON_MEDAL}${fmtNum(g.save.medals)}</span>
      <span class="curChip core">${ICON_CORE}${fmtNum(g.save.cores)}</span>`;
    this.hangar.title();
  }

  renderPause() {
    const g=this.game, r=g.run, m=r.mission;
    const kit=KIT_MAP[r.kit], w=WEAPON_MAP[g.weaponId], prof=computeWeaponProfile(w,g.stats);
    const mod=activeMod(g);
    const handling=mod?'<b>'+mod.name+' mod</b> '+mod.benefit+' '+mod.cost:'<b>'+w.action+'</b> '+w.benefit+' '+w.cost;
    this.el('pauseStage').textContent=`${m?.name || g.biome.name}  /  Wave ${g.wave}  /  ${clockText(r.time)}`;
    this.el('pauseObjective').innerHTML=`<b>${kit.name} · ${kit.trait}</b> ${kit.desc}
      <div>${m ? `${GOALS[m.goal]} ${fmtNum(r[m.goal])}/${m.count} · Par ${clockText(m.par)}` :
      `Heat ${r.heat} · ${fmtNum(g.kills)} kills · ${r.links} relays · ${r.gates} gates`}</div>`;
    if (g.range) {
      this.el('pauseStage').textContent = 'Firing range  /  ' + w.name;
      this.el('pauseObjective').innerHTML = `${handling}
        <div>Try any weapon. Practice has no rewards and leaves your career untouched.</div>`;
    } else {
      this.el('pauseObjective').insertAdjacentHTML('beforeend',`<div>${handling}</div>`);
    }
    if(r.pressure){
      const p=r.pressure;
      this.el('pauseObjective').insertAdjacentHTML('beforeend',
        `<div><b>Threat ${threatLabel(p)}</b> · Next review on wave ${p.next}. ${p.rank===5?'A clean streak adds up to three extra armour levels (+).':'Low losses and rapid growth bring tougher enemies.'} Heavy losses ease the pressure.</div>`);
    }
    if(twinControls(r)) {
      this.el('pauseObjective').insertAdjacentHTML('beforeend',
        `<div><b>Twin rifts</b> · Tap a lane or use J / K / L to move. Charge gates in the centre.${g.range?'':' Keep each side below '+LEAK_LIMIT+' crossings for +'+FRONT_MEDALS+' medals per side.'}</div>`);
    }
    if(r.route){
      const c=r.route, sector=SECTORS[c.world];
      this.el('pauseObjective').insertAdjacentHTML('beforeend',`<div><b>Waves ${c.start}–${c.end} · ${routeProgress(r)}</b> · +${c.reward} medals${c.dangerous?' and one core':''}</div>
        ${c.dangerous?`<div><b>${sector.threat}</b> ${sector.rule}</div>`:''}`);
    }
    const times=n=>'×'+(n<100?n.toFixed(2):fmtNum(n));
    const stats=[['Damage',times(prof.effDmg),'dmg'],['Fire rate',times(prof.effRof),'rof'],
      ['Critical',Math.round(prof.effCrit*100)+'%','crit'],['Crit damage',times(prof.effCritMult),'crit_dmg'],
      ['Streams',times(multiShotStreams(g.stats.multi)),'triple'],['Armour',g.stats.armor],['Speed',Math.round(g.stats.moveSpeed*100)+'%'],['Best combo',fmtNum(r.combo)]];
    this.el('buildStats').innerHTML=stats.map(([name,value,key])=>
      `<div class="${key?getStatSynergy(w.id,key)||'':''}"><small>${name}</small><b>${value}</b></div>`).join('');
    const perks=[...EVOLUTIONS,...LEVEL_PERKS].filter(p=>g.perkLevels[p.id]);
    this.el('pauseBuild').innerHTML=`<span class="current">${icon(w.id)}${w.name} MK ${toRoman(g.weaponMk)}</span>`+
      (g.range?'':`<span>${icon(g.reserveId)}Reserve · ${WEAPON_MAP[g.reserveId].name}</span>`)+
      DUO_SYNERGIES.filter(s=>g.duos.has(s.id)).map(s=>`<span class="duo">${s.name}</span>`).join('')+
      perks.map(p=>`<span style="--c:${p.color}">${icon(p.id)}${p.name} ${g.perkLevels[p.id]}</span>`).join('');
  }

  showDraft(choices, perkLevels) {
    this.syncOverlays();
    const g=this.game, w=WEAPON_MAP[g.weaponId];
    this.el('draftSub').textContent=`Level ${g.level}  /  ${w.name}  /  Choose one perk`;
    const map={ heavy:'dmg', overclock:'rof', supercrit:'crit', multishot:'triple' };
    const cards=choices.map((p,idx)=>{
      const lv=perkLevels[p.id]||0;
      const synergy=map[p.id] && getStatSynergy(w.id,map[p.id]);
      const evo=EVOLUTIONS.find(e=>e.req.includes(p.id)&&!perkLevels[e.id]);
      const pair=evo?.req.find(k=>k!==p.id);
      const ally=LEVEL_PERKS.find(a=>a.id===pair);
      const duo=DUO_SYNERGIES.find(d=>d.id===evo?.duo);
      const other=perkLevels[pair]||0;
      let hint='Squad upgrade', tag='';
      if(p.evolution){ hint='Evolution'; tag='evo'; }
      else if(p.limit){ hint='Limit break'; tag='evo'; }
      else if(evo && lv>=2 && other>=3){hint='Prepare '+evo.name; tag='evo';}
      else if(duo && lv>=1 && other>=2 && !g.duos.has(duo.id)){ hint='Unlock '+duo.name; tag='evo'; }
      else if(synergy==='nerf'){ hint='Weak on '+w.name; tag='nerf'; }
      else if(synergy==='best'){ hint='Boosts '+w.name; tag='best'; }
      else if(ally){ hint='Pairs with '+ally.name; tag=other?'best':''; }
      const pips=p.limit?'':Array.from({length:p.max},(_,i)=>`<i class="${i<lv?'on':i===lv?'next':''}"></i>`).join('');
      const card=document.createElement('button');
      card.className='draftCard';
      card.style.setProperty('--c',p.color);
      card.innerHTML=`<kbd>${idx+1}</kbd><span class="medallion">${icon(p.id)}</span>
        <span class="title">${p.name}</span>
        <span class="lv">${p.evolution?'Ultimate':p.limit?'Rank '+(lv+1):'Level '+(lv+1)+' / '+p.max}</span>
        <span class="pips">${pips}</span>
        <span class="desc">${p.desc(lv)}</span><span class="stamp ${tag}">${hint}</span>`;
      card.onclick=()=>g.pickDraft(idx);
      return card;
    });
    this.el('draftRow').replaceChildren(...cards);
    const reroll=this.el('btnReroll');
    reroll.innerHTML=`${icon('replay')} Reroll (${g.draftRerolls}) <kbd>R</kbd>`;
    reroll.disabled=g.draftRerolls<=0;
    g.audio.draftOpen?.(choices.length,choices.some(p=>p.evolution||map[p.id]&&getStatSynergy(w.id,map[p.id])==='best'));
  }

  hideDraft() {
    this.syncOverlays();
  }

  openShop(tab = this.shopTab) {
    const wasOpen = !this.el('shop').classList.contains('hidden');
    if (tab !== this.shopTab || !wasOpen) this.el('shopScroll').scrollTop = 0;
    if (!wasOpen) this.shopOpener=document.activeElement;
    this.shopTab = tab;
    this.el('shop').classList.remove('hidden');
    this.renderShop();
    if (!wasOpen) this.el("btnShopBack").focus({preventScroll:true});
  }

  closeShop() {
    this.el('shop').classList.add('hidden');
    if (this.game.state === 'menu') this.renderMenu();
    if (this.shopOpener?.isConnected) this.shopOpener.focus({preventScroll:true});
  }

  _calcBulk(item, curLvl, currency) {
    let count = 0;
    let totalCost = 0;
    const limit = this.buyMult === 'max' ? item.max - curLvl : Math.min(this.buyMult, item.max - curLvl);
    for (let i = 0; i < limit; i++) {
      const c = item.cost(curLvl + i);
      if (this.buyMult === 'max' && totalCost + c > currency) break;
      totalCost += c;
      count++;
    }
    if (count === 0 && curLvl < item.max) {
      count = 1;
      totalCost = item.cost(curLvl);
    }
    return { count, totalCost };
  }

  _shopCard(item, L, currency, accent) {
    const g = this.game;
    const maxed = L >= item.max;
    const { count, totalCost } = this._calcBulk(item, L, currency === 'medals' ? g.save.medals : g.save.cores);
    const have = g.save[currency];
    const can = !maxed && have >= totalCost;
    const cIco = currency === 'medals' ? ICON_MEDAL : ICON_CORE;
    const card = document.createElement('div');
    card.className = 'armCard' + (maxed ? ' max' : can ? ' can' : '');
    if (accent) card.style.setProperty('--c', accent);
    const now = L > 0 ? item.desc(L) : 'Not owned yet';
    const next = maxed ? '' : `<div class="nx">${count > 1 ? `+${count} → ` : '→ '}${item.desc(L + count)}</div>`;
    const btn = maxed
      ? 'COMPLETE'
      : can
        ? `<span>BUY${count > 1 ? ` +${count}` : ''}</span><span class="price">${cIco}${fmtNum(totalCost)}</span>`
        : `<span class="price no">${cIco}${fmtNum(totalCost)}</span><span class="need">NEED ${fmtNum(totalCost - have)}</span>`;
    card.innerHTML = `
      ${maxed ? '<div class="rib">MAX</div>' : ''}
      <div class="medallion">${icon(item.id.replace(/^asc_/, ''))}</div>
      <div class="armBody">
        <div class="title">${item.name}</div>
        <div class="lvRow"><span class="hudLbl">LEVEL</span><b>${L} / ${item.max}</b></div>
        <div class="armXp"><div style="width:${Math.min(100, (L / item.max) * 100).toFixed(1)}%"></div></div>
        <div class="desc"><div class="cur">${now}</div>${next}</div>
      </div>
      <button class="buy" ${can ? '' : 'disabled'} aria-label="${maxed ? 'Maxed' : `Buy ${item.name}`}">${btn}</button>
    `;
    card.querySelector('.buy').onclick = () => {
      if (!can) return;
      g.save[currency] -= totalCost;
      const levels = currency === 'medals' ? g.save.up : g.save.asc;
      levels[item.id] = L + count;
      g.writeSave();
      this.renderShop();
      const again = this.el('shopGrid').querySelector(`[data-id="${item.id}"]`);
      if (again) { again.classList.add('bought'); }
    };
    card.dataset.id = item.id;
    return card;
  }

  renderShop() {
    const g = this.game;
    this.el('shopMedals').innerHTML = `${ICON_MEDAL}<span>${fmtNum(g.save.medals)}</span>`;
    this.el('shopCores').innerHTML = `${ICON_CORE}<span>${fmtNum(g.save.cores)}</span>`;

    for (const [id, tab] of [['tabUp', 'up'], ['tabAsc', 'asc'], ['tabAch', 'ach']]) {
      const b = this.el(id);
      b.classList.toggle('on', this.shopTab === tab);
      b.setAttribute('aria-selected', this.shopTab === tab ? 'true' : 'false');
    }
    // Badges: purchases affordable right now, and achievements unlocked
    const affordable = (list, levels, have) => list.filter((it) => {
      const L = levels[it.id] || 0;
      return L < it.max && have >= it.cost(L);
    }).length;
    const upN = affordable(UPGRADES, g.save.up, g.save.medals);
    const ascN = affordable(ASCENSION_NODES, g.save.asc, g.save.cores) + (g.canAscend() ? 1 : 0);
    const setBadge = (id, n) => { const e = this.el(id); e.textContent = n; e.classList.toggle('hidden', !n); };
    setBadge('tabUpBadge', upN);
    setBadge('tabAscBadge', ascN);
    const achGot = ACHIEVEMENTS.filter((a) => g.save.ach[a.id]).length;
    this.el('tabAchBadge').textContent = `${achGot}/${ACHIEVEMENTS.length}`;

    this.el('bulkBar').classList.toggle('hidden', this.shopTab === 'ach');
    this.el('bulk1').classList.toggle('on', this.buyMult === 1);
    this.el('bulk10').classList.toggle('on', this.buyMult === 10);
    this.el('bulkMax').classList.toggle('on', this.buyMult === 'max');

    // Ascension plaque
    const ascBanner = this.el('ascBanner');
    ascBanner.classList.toggle('hidden', this.shopTab !== 'asc');
    if (this.shopTab === 'asc') {
      const ready = g.canAscend();
      const gain = g.ascensionCoresGain();
      ascBanner.classList.toggle('ready', ready);
      this.el('ascHead').textContent = ready ? 'ASCENSION READY' : 'ASCENSION LOCKED';
      this.el('ascInfo').innerHTML = ready
        ? `Reset your Medals and Upgrades for <b class="purple">+${fmtNum(gain)} Cores</b>. Sectors, Feats and Ascension nodes are kept.`
        : `Reach <b>Level 50</b> to ascend${g.save.ascensions > 0 ? ' again' : ''}. Best since last Ascension: <b>Lv ${fmtNum(g.save.ascWave || 1)}</b>. Mega-Bosses (every 25 levels) also drop Cores.`;
      const marks = [...new Set([Math.max(50, g.save.ascWave || 1), 75, 100, 150])].sort((a, b) => a - b).slice(0, 4);
      this.el('ascTable').innerHTML = marks.map((w) => `<div class="ascCell${w === g.save.ascWave && ready ? ' now' : ''}"><span class="hudLbl">${w === g.save.ascWave && ready ? 'NOW' : `AT LV ${w}`}</span><b>${ICON_CORE}${fmtNum(g.ascensionCoresAt(w))}</b></div>`).join('');
      const btnAsc = this.el('btnAscend');
      btnAsc.disabled = !ready;
      btnAsc.textContent = !ready ? 'LOCKED · LV 50'
        : this.ascArmed ? 'TAP AGAIN TO CONFIRM' : `ASCEND +${fmtNum(gain)} CORES`;
      btnAsc.classList.toggle('armed', !!this.ascArmed && ready);
    }

    const grid = this.el('shopGrid');
    const frag = document.createDocumentFragment();
    const head = (txt, sub) => {
      const h = document.createElement('div');
      h.className = 'catHead';
      h.innerHTML = `<span>${txt}</span>${sub ? `<small>${sub}</small>` : ''}`;
      frag.appendChild(h);
    };

    if (this.shopTab === 'up') {
      for (const cat of UPGRADE_CATS) {
        const items = UPGRADES.filter((u) => u.cat === cat.id);
        if (!items.length) continue;
        head(cat.name.toUpperCase());
        for (const u of items) frag.appendChild(this._shopCard(u, g.save.up[u.id] || 0, 'medals', null));
      }
    } else if (this.shopTab === 'asc') {
      head('ASCENSION NODES', 'Permanent · kept through every Ascension');
      for (const n of ASCENSION_NODES) frag.appendChild(this._shopCard(n, g.save.asc[n.id] || 0, 'cores', '#d878ff'));
    } else {
      head('FEATS', `${achGot} of ${ACHIEVEMENTS.length} unlocked`);
      for (const a of ACHIEVEMENTS) {
        const got = !!g.save.ach[a.id];
        let progHtml = '';
        if (!got && a.progress) {
          const [rawCur, max] = a.progress(g);
          const cur = Math.min(max, Math.max(0, rawCur || 0));
          const pct = Math.min(100, Math.round((cur / Math.max(1, max)) * 100));
          progHtml = `<div class="featProg"><div class="featBar"><div style="width:${pct}%"></div></div><span>${fmtNum(cur)} / ${fmtNum(max)}</span></div>`;
        }
        const card = document.createElement('div');
        card.className = 'featTile' + (got ? ' got' : '');
        card.innerHTML = `
          <div class="medallion">${icon(got?'trophy':'star')}</div>
          <div class="featBody"><div class="title">${a.name}</div><div class="fd">${a.desc}</div>${progHtml}</div>
          <div class="reward">${got ? 'UNLOCKED' : `${ICON_MEDAL}+${fmtNum(a.reward)}`}</div>
        `;
        frag.appendChild(card);
      }
    }
    grid.replaceChildren(frag);
  }

  showGameOver(medalsEarned) {
    const g=this.game, r=g.run, m=r.mission;
    this.syncOverlays();
    const next=r.mode==='op' && r.won && nextMission(m);
    this.el('btnNextOp').classList.toggle('hidden',!next);
    this.el('btnRestart2').classList.toggle('alt',!!next);
    const elapsed=Math.ceil(r.time*100);
    const time=m?clockText(elapsed/100)+'.'+String(elapsed%100).padStart(2,'0'):clockText(r.time);
    this.el('runTitle').textContent=`${m?.name || KIT_MAP[r.kit].name}   /   ${time}   /   Heat ${r.heat}`;
    this.el('overTitle').textContent=r.won ? m?'Operation clear':'Core breached' : r.retired?'Extracted':'Squad lost';
    const banner=this.el('overBanner');
    const record=!m && g.wave>g.runStartBestWave;
    banner.className='overBanner'+(record||r.won?' achieved':'');
    if (m) {
      const titles=['Clear '+m.waves+' waves',GOALS[m.goal]+' '+fmtNum(r[m.goal])+'/'+m.count,
        'Par '+clockText(m.par)];
      banner.innerHTML='<div class="resultGoals">'+objectiveStars(m,r).map((lit,i)=>
        '<span class="'+(lit?'lit':'')+'"><i>'+icon('star')+'</i>'+titles[i]+'</span>').join('')+'</div>';
    } else if (record) banner.textContent='New personal best  /  Wave '+g.wave;
    else if(r.overrun) banner.textContent='Overrun  /  '+fmtNum(r.cleared-100)+' extra waves cleared';
    else if (g.save.bestWave>g.wave) banner.textContent='Personal best  /  Wave '+g.save.bestWave;
    else banner.classList.add('hidden');
    const loss=g.lossBreakdown(1)[0];
    const extra=r.masteryRewards+r.rewards;
    this.el('overStats').innerHTML=`
      <span>Wave reached</span><b>${g.wave}${m?' / '+m.waves:''}</b>
      <span>Score</span><b>${fmtNum(g.score)}</b>
      <span>Horde kills</span><b>${fmtNum(g.kills)}</b>
      <span>Best combo</span><b>${fmtNum(r.combo)}</b>
      ${r.routesWon?`<span>Sector objectives</span><b>${r.routesWon} · +${fmtNum(r.routeMedals)}${ICON_MEDAL}</b>`:''}
      ${r.frontMedals?`<span>Fronts held</span><b>${r.frontMedals/FRONT_MEDALS} · +${fmtNum(r.frontMedals)}${ICON_MEDAL}</b>`:''}
      ${r.intercepts?`<span>Flanks cleared</span><b>${r.intercepts} · +${r.intercepts*2} MK</b>`:''}
      <span>Bosses defeated</span><b>${g.bossKills}</b>
      ${loss&&!r.won?`<span>Most losses</span><b class="danger">${loss.src} · ${loss.pct}%</b>`:''}
      ${g.save.cores>r.beginCores?`<span>Ascension cores</span><b class="purple">+${fmtNum(g.save.cores-r.beginCores)}${ICON_CORE}</b>`:''}
      <span class="medalRow">Run medals</span><b class="medalRow gold">+${fmtNum(g.save.medals-r.beginMedals)}${ICON_MEDAL}</b>`;
    const ready=UPGRADES.filter(u=>(g.save.up[u.id]||0)<u.max && u.cost(g.save.up[u.id]||0)<=g.save.medals);
    this.el('btnShop2').textContent=ready.length?'Armoury ('+ready.length+')':'Armoury';
    const tip=this.el('overTeaser');
    tip.className='overTeaser';
    tip.textContent=extra ? `Includes ${fmtNum(extra)} bonus medals for mastery and new stars.${r.coreReward?' +1 core for all three stars.':''}` :
      !r.gates ? (r.split?'Collect a gate in the centre for a lasting upgrade.':'Collect a gate on the right for a lasting upgrade.') :
      !r.drives ? 'Use Overdrive at full charge to clear enemy fire.' :
      !r.links ? 'Hold the glowing relay for a bonus before it expires.' :
      ready.length ? 'Visit the Armoury to strengthen your next Horde run.' : KIT_MAP[r.kit].desc;
  }

  updateHud(g, force = false) {
    if (g.state !== 'playing') return;
    const now = performance.now();
    if (!force && this._lastHud && now - this._lastHud < 85) return;
    this._lastHud = now;
    const r=g.run, m=r.mission;
    this.setText('hWave', g.wave+(m?' / '+m.waves:''));
    this.setText('hBiome', m?.name||g.biome?.name||'');
    this.setText('hSoldiers', fmtNum(g.squad.count));
    this.el('hSoldiers').classList.toggle('hurt', g.dangerLevel>0.12);
    const left=g.spawnQueue.length+g.enemies.length;
    const progress=clamp(1-left/Math.max(1,r.waveTotal||1),0,1);
    this.el('hWaveFill').style.transform='scaleX('+progress+')';
    const w=WEAPON_MAP[g.weaponId], rar=RARITIES[g.weaponRar];
    this.setText('hWeaponR',rar.name+' · MK '+toRoman(g.weaponMk));
    this.setText('hWeapon',w.name);
    if (this._weapon!==w.id) {
      this._weapon=w.id;
      this.el('hWeaponIcon').innerHTML='<img alt="" src="./assets/kits/'+w.id+'.webp">';
      this.el('hWeaponCard').style.setProperty('--gun',w.color);
      this.el('hWeaponIcon').style.color=w.color;
    }
    this.el('hWeaponCard').style.setProperty('--rar',rar.color);
    const meter = meterState(g);
    if (g.range) rangeMeter(g,meter,this);
    this.setText('gunAction',meter.label);
    this.el('gunFill').style.transform='scaleX('+meter.value+')';
    this.el('gunFill').style.background=w.color;
    this.setText('hMods',activeMod(g)?.name||(g.duos.size?g.duos.size+' duo'+(g.duos.size>1?'s':''):''));
    this.setText('hDps',fmtNum(g.estimateDps()*4));
    this.setText('hCoins',fmtNum(g.coins));
    this.setText('hScore',fmtNum(g.score));
    this.setText('hLevel','LV '+g.level);
    const pressure=r.pressure;
    const threat=this.el('hAdapt');
    threat.classList.toggle('hidden',!pressure);
    if(pressure) {
      this.setText('hAdapt','Threat '+threatLabel(pressure));
      threat.classList.toggle('high',pressure.rank>=3);
    }
    const moving=r.shift?.moving;
    const front=twinControls(r)?frontReadout(g):null;
    const line=this.el('frontLine');
    line.classList.toggle('hidden',!front);
    line.classList.toggle('choosing',!!moving);
    if(front){
      this.setText('frontLeft',moving?'':front.left);
      this.setText('frontRight',moving?'':front.right);
      line.dataset.focus=front.id;
      for(const button of line.children) {
        button.classList.toggle('enRoute',r.goTo===button.dataset.lane);
        button.setAttribute('aria-pressed',String(button.dataset.lane===front.id));
      }
      line.dataset.warn=front.danger?front.side:'';
      for(let side=0;side<2;side++){
        const cell=this.el(side?'frontR':'frontL');
        const held=Math.max(0,LEAK_LIMIT-(r.fronts?.leaks[side]||0));
        cell.classList.toggle('lost',!held);
        cell.lastElementChild.style.transform='scaleX('+held/LEAK_LIMIT+')';
      }
    }
    const xp=clamp(g.xp/Math.max(1,g.xpNext),0,1);
    this.el('hXp').style.transform='scaleX('+xp+')';
    const early=g.wave===1&&g.save.runs<=3&&!m;
    const touch=matchMedia('(pointer: coarse)').matches;
    const change=r.shift;
    const incoming=g.phase==='wave' && !g.boss && !g.spawnQueue.length && left>0 && left<=22 &&
      r.nextSplit!=null && r.nextSplit!==r.split;
    const note= change ? change.to ?
        (moving?'Twin Rifts · Choose a side':'Next · Gates move to centre') :
        (moving?'Single rift · Gates on right':'Next · Gates return right') :
      g.phase==='intermission'?'Wave clear  /  '+fmtNum(g.kills)+' kills':
      r.flank?.stage==='warning'?'Clear marked enemies in 4s · +2 MK':
      r.flank?.stage==='active'?'Flank ×'+r.flank.left+' · '+r.flank.t.toFixed(1)+'s · +2 MK':
      r.arrived && r.waveTime<3.4 ? r.split ?
        (touch?'Tap a lane · Gates in centre':'J / K / L · Gates in centre') :
        (g.boss?'Boss on left · Gates right':'Horde on left · Gates right') :
      incoming && !front?.danger && !(r.fronts?.warning>r.waveTime) ?
        (r.nextSplit?'Next · Twin Rifts · Gates centre':'Next · Single rift · Gates right') :
      front?.note ? front.note :
      (pressure?.changed||pressure?.extraChange) && r.waveTime<4.2 && r.waveTime>1.25 ?
        ((pressure.changed||pressure.extraChange)>0?'Horde adapting · Threat ':'Horde easing · Threat ')+threatLabel(pressure) :
      touch && !g.autoAim && r.time<7?'Left stick moves · Right stick aims':
      pressure && g.wave===2 && g.save.runs<=3 && g.hazards.some(h=>h.src==='Colossus missiles') ?
        (touch?'Dash':'Space')+' to dodge · Leave the red rings' :
      early&&r.time>1.8&&r.time<6?(touch?'Drag to move':'WASD or arrows to move')+' · Auto-fire':
      early&&r.time>=6&&r.time<=9&&r.link?.t>0?'Hold the ring to earn a free perk':
      early&&r.time>9&&r.time<15&&!r.gates?'Cross right to power up at a gate':
      !m&&g.save.runs<=3&&g.wave===2&&r.waveTime>1.8&&r.waveTime<6&&!r.swaps?
        (touch?'Tap Swap for your reserve':'Press Q for your reserve')+' · Same rank':
      !m&&g.save.runs<=3&&g.wave===3&&r.waveTime>1.8&&r.waveTime<6&&!r.quickdraws?
        'Perfect dash → swap for +50% damage':
      !m&&g.save.runs<=3&&g.wave>=2&&g.odCharge>=100&&!r.drives?
        (touch?'Tap Overdrive':'Press E')+' to clear incoming fire':
      m?`${GOALS[m.goal]}  ${fmtNum(r[m.goal])}/${m.count}  ·  ${clockText(r.time)} / ${clockText(m.par)}`:
      r.route && (r.waveTime<6||g.phase==='checkpoint') ? routeProgress(r)+' · Wave '+r.route.end :
      left>0 && left<15 ? (front?'Sweep the bridge':'Sweep left')+'  /  '+left+' remaining' : '';
    this.setText('fieldNote',note);

    // Combo indicator
    const cEl = this.el('combo');
    if (g.combo >= 5) {
      const mult = (1 + Math.min(5, Math.floor(g.combo / 10) * 0.45)).toFixed(1);
      const boostTxt = g.combo >= 100 ? ' · +60% XP/OD' : g.combo >= 50 ? ' · +35% XP/OD' : g.combo >= 25 ? ' · +15% XP/OD' : '';
      cEl.innerHTML = `${g.combo}× COMBO <small>SCORE ×${mult}${boostTxt}</small>`;
      cEl.classList.remove('hidden');
    } else {
      cEl.classList.add('hidden');
    }

    // Active Power-ups
    const pEl = this.el('powers');
    let pHtml = '';
    if (g.quickdraw>0) pHtml+='<div class="chip" style="color:#90ffb9">QUICKDRAW '+g.quickdraw.toFixed(1)+'s</div>';
    if (g.overdrive > 0) pHtml += `<div class="chip" style="color:#ffd23f">OVERDRIVE ${g.overdrive.toFixed(1)}s</div>`;
    for (const pw of POWERUPS) {
      if (g.powers[pw.id] > 0) {
        pHtml += `<div class="chip" style="color:${pw.color}">${pw.name} ${g.powers[pw.id].toFixed(1)}s</div>`;
      }
    }
    if (pHtml !== this._lastPowersHtml) {
      this._lastPowersHtml = pHtml;
      pEl.innerHTML = pHtml;
    }

    // Boss Bar
    const bb = this.el('bossBar');
    if (g.boss) {
      bb.classList.remove('hidden');
      this.setText('bossName', g.boss.getName());
      const perBar = g.boss.maxHp / g.boss.bars;
      const curBarIdx = Math.max(0, Math.ceil(g.boss.hp / perBar) - 1);
      const barFrac = clamp((g.boss.hp - curBarIdx * perBar) / perBar, 0, 1);
      this.el('bossFill').style.transform = `scaleX(${barFrac})`;
      this.setText('bossHpTxt', `${fmtNum(Math.max(0, g.boss.hp))} / ${fmtNum(g.boss.maxHp)}`);
      this.setText('bossBarsTxt', `PHASE ${g.boss.phase}/3  ·  ×${curBarIdx + 1} BARS`);
    } else {
      bb.classList.add('hidden');
    }

    const price=g.getRecruitCost(), alone=r.rules.has('alone');
    const rec=this.el('btnRecruit');
    rec.classList.toggle('ready',!alone && g.coins>=price);
    rec.disabled=alone||g.coins<price;
    this.setText('recruitCost',alone?'Locked':fmtNum(price)+' coins');
    const swap=this.el('btnSwap'), second=WEAPON_MAP[g.reserveId];
    const primed=g.drawWindow>0;
    if (second && this._reserve!==second.id) {
      this._reserve=second.id;
      this.el('swapIcon').innerHTML='<img alt="" src="./assets/kits/'+second.id+'.webp">';
      swap.style.setProperty('--c',second.color);
      swap.setAttribute('aria-label','Swap to '+second.name+' (Q)');
    }
    swap.disabled=g.swapCd>0;
    swap.classList.toggle('ready',!swap.disabled);
    swap.classList.toggle('primed',primed);
    swap.style.setProperty('--pct',100*(primed?g.drawWindow/1.65:1-g.swapCd/g.swapDelay)+'%');
    this.setText('swapTxt',primed?'Quickdraw':g.swapCd>0?g.swapCd.toFixed(1)+'s':second?.name.split(' ')[0]||'');
    const dash=this.el('btnDash'), cd=Math.max(0,g.squad.dashCd);
    dash.disabled=cd>0;
    dash.classList.toggle('ready',cd<=0);
    const perfect=cd<=0&&g.dashWindow();
    dash.classList.toggle('urgent',g.lastStand>0);
    dash.classList.toggle('counter',perfect&&!g.lastStand);
    dash.style.setProperty('--pct',100*(1-clamp(cd/g.stats.dashCd,0,1))+'%');
    this.setText('dashTxt',cd>0?cd.toFixed(1)+'s':g.lastStand>0?'Escape!':perfect?(g.boss && g.squad.x<DIVIDER_X?'Counter!':'Now!'):'Ready');
    const drive=this.el('btnOverdrive');
    drive.disabled=g.odCharge<100||g.overdrive>0;
    drive.classList.toggle('ready',!drive.disabled);
    drive.style.setProperty('--pct',(g.overdrive>0?100*g.overdrive/5.5:g.odCharge)+'%');
    this.setText('odTxt',g.overdrive>0?g.overdrive.toFixed(1)+'s':g.odCharge>=100?'Ready':Math.floor(g.odCharge)+'%');
    for(const [btn,key] of [['AutoAim','autoAim'],['AutoRecruit','autoRecruit'],['AutoDraft','autoDraft']]) {
      const b=this.el('btn'+btn), locked=key==='autoRecruit'&&alone;
      const on=g[key]&&!locked;
      b.classList.toggle('on',on);
      b.disabled=locked;
      b.setAttribute('aria-pressed',String(on));
      this.setText(key+'Txt',locked?'N/A':on?'On':'Off');
    }
  }
}

// ============================================================================
// Bootstrap & Loop
// ============================================================================
window.addEventListener('DOMContentLoaded', async () => {
  window.boot.update(60, 'Preparing graphics');
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  startGame().catch(error => {
    window.boot.failed();
    console.error(error);
  });
});

async function startGame() {
  const glCanvas = document.getElementById('glCanvas');
  const uiCanvas = document.getElementById('uiCanvas');

  const renderer = new WebGLRenderer(glCanvas);
  const overlay = new UIOverlay(uiCanvas, renderer);
  const audio = new AudioFX();
  const ui = new UIController();
  const input = new Input();
  const game = new Game(renderer, overlay, audio, ui);
  ui.game = game;
  ui.hangar = new Hangar(game,ui);
  ui.resetInput = () => {
    input.touch.active=input.aimStick.active=false;
    input.aimStick.heading=null;
    input.keys.clear();
  };
  const $=ui.el;
  window.game = game;

  if (!renderer.supported) {
    document.getElementById('glWarn').classList.remove('hidden');
  }

  // Size the canvases from the box the browser actually laid them out in. On phones,
  // innerWidth/innerHeight can disagree with the CSS 100% box (URL bar showing/hiding,
  // and stale values mid-rotation on iOS), which stretched the 3D view and misaligned the
  // 2D overlay. Measure once per frame and re-check after rotation settles.
  const glCanvasEl = document.getElementById('glCanvas');
  let resizeQueued = false, contextLost = false;
  function applyResize() {
    resizeQueued = false;
    const w = glCanvasEl.clientWidth || document.documentElement.clientWidth || window.innerWidth;
    const h = glCanvasEl.clientHeight || document.documentElement.clientHeight || window.innerHeight;
    renderer.resize(w, h);
    overlay.resize(w, h);
    if(renderer.supported && game.state!=='menu' && game.state!=='playing' && !contextLost) {
      game._updateCamera();
      game.render(input);
    }
  }
  function onResize() {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(applyResize);
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => {
    onResize();
    setTimeout(onResize, 250);
    setTimeout(onResize, 600);
  });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
  applyResize();
  bindRange(game,ui);
  ui.syncOverlays();

  function deploy() {
    if (!renderer.supported || contextLost) return;
    $('toasts').replaceChildren();
    ui.resetInput();
    if (game.range) {
      game.range.setup(game);
      return;
    }
    game.startRun(game.selectedSector);
  }
  function setPaused(paused) {
    if (game.state !== (paused?'playing':'paused') || contextLost) return;
    game.state = paused?'paused':'playing';
    ui.syncOverlays();
  }
  function interrupt() {
    ui.resetInput();
    setPaused(true);
  }
  function toggleDraft() {
    ui.hangar.toggle('autoDraft');
    if(game.state==='draft' && game.autoDraft) {
      const choice=autoPick(game,game.draftChoices);
      game.pickDraft(game.draftChoices.indexOf(choice));
    }
  }
  function menu() {
    game.state='menu';
    ui.syncOverlays();
  }
  window.addEventListener('blur',interrupt);
  document.addEventListener('visibilitychange',()=>{
    audio.setVisible(!document.hidden);
    if(document.hidden) interrupt();
  });
  glCanvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    interrupt();
    contextLost=true;
    $('btnResume').disabled=$('btnPlay').disabled=true;
    ui.toast('Rendering paused','Restoring the graphics context','Your run is paused.');
  });
  glCanvas.addEventListener('webglcontextrestored',()=>{
    contextLost=false;
    $('btnResume').disabled=$('btnPlay').disabled=false;
    renderer.resize(renderer.cssWidth,renderer.cssHeight,true);
    applyResize();
  });
  const moveTo=lane=>{
    if(game.state!=='playing'||!twinControls(game.run))return;
    game.run.goTo=lane;
    input.touch.active=false;
  };
  const bindings={
    KeyJ:()=>moveTo('left'),KeyK:()=>moveTo('centre'),KeyL:()=>moveTo('right'),
    Space:()=>game.triggerDash(input.axis()),KeyE:()=>game.triggerOverdrive(),KeyF:()=>game.recruit(),
    KeyQ:()=>game.swapWeapon(),KeyG:toggleDraft,KeyT:()=>ui.hangar.toggle('autoAim'),KeyR:()=>ui.hangar.toggle('autoRecruit'),
  };
  window.addEventListener('keydown', e=>{
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(e.target.matches?.('input[type=range]') && e.code!=='Escape')return;
    const key=e.code, esc=key==='Escape';
    if(game.state==='playing' && /^(Arrow|Key[AWSD])/.test(key)) {
      input.keys.add(key);
      e.preventDefault();
    }
    if(e.repeat)return;
    audio.unlock();
    if(key==='KeyM')return ui.hangar.toggle('muted');
    if(ui.hangar.page){ if(esc)ui.hangar.close(); return; }
    if(!$('shop').classList.contains('hidden')){ if(esc)ui.closeShop(); return; }
    if(game.state==='route'){
      if(key==='Digit1'||key==='Digit2')game.chooseRoute(Number(key.at(-1))-1);
      return;
    }
    if(game.state==='draft') {
      if(/^Digit[1-5]$/.test(key)) game.pickDraft(Number(key.at(-1))-1);
      else if(key==='KeyR')game.rerollDraft();
      else if(key==='KeyG')toggleDraft();
      return;
    }
    if (key==='KeyP'||esc) {
      setPaused(game.state==='playing');
      return;
    }
    if (rangeKey(game,key)) {
      e.preventDefault();
      return;
    }
    if (game.state==='playing'&&bindings[key]) {
      e.preventDefault();
      bindings[key]();
      ui.updateHud(game,true);
    } else if((key==='Enter'||key==='Space')&&!e.target.closest?.('button')) {
      e.preventDefault();
      if(game.state==='menu'||game.state==='over')deploy();
      else if(game.state==='paused')setPaused(false);
    } else if(key==='KeyR'&&(game.state==='over'||game.state==='paused'))deploy();
  });
  window.addEventListener('keyup',e=>input.keys.delete(e.code));
  document.addEventListener('pointerdown',()=>audio.unlock(),{passive:true});
  glCanvas.addEventListener('contextmenu',e=>e.preventDefault());
  glCanvas.addEventListener('pointerdown',e=>{
    if (game.state!=='playing')return;
    if (e.pointerType==='mouse'){
      if(e.button===2)game.triggerDash(input.axis());
      return;
    }
    // With auto-aim on, the first finger can move anywhere. The second
    // stick temporarily overrides aim. Manual mode splits the two halves.
    const aiming=input.touch.active||(!game.autoAim&&e.clientX>glCanvas.clientWidth*.5);
    const stick=aiming?input.aimStick:input.touch;
    if(stick.active)return;
    glCanvas.setPointerCapture(e.pointerId);
    Object.assign(stick,{active:true,id:e.pointerId,ox:e.clientX,oy:e.clientY,cx:e.clientX,cy:e.clientY});
    if(!game.autoAim && !input.aimStick.heading)input.aimStick.heading={x:0,y:-1};
  });
  glCanvas.addEventListener('pointermove',e=>{
    if(e.pointerType==='mouse'){
      input.pointer.x=e.clientX;
      input.pointer.y=e.clientY;
      input.pointer.hasMoved=true;
      input.aimStick.heading=null;
    } else {
      for(const stick of [input.touch,input.aimStick])if(stick.active&&stick.id===e.pointerId){
        stick.cx=e.clientX;
        stick.cy=e.clientY;
      }
    }
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])glCanvas.addEventListener(event,e=>{
    for(const stick of [input.touch,input.aimStick])if(stick.id===e.pointerId)stick.active=false;
  });
  document.addEventListener('click', e=>{
    const btn=e.target.closest('button');
    if(!btn)return;
    audio.unlock();
    if(['btnAscend','btnOverdrive','btnDash','btnReroll','btnSwap'].includes(btn.id))return;
    if (btn.classList.contains('buy'))audio.uiBuy();
    else audio.uiClick();
  },true);

  $('btnPlay').onclick=$('btnRestart1').onclick=$('btnRestart2').onclick=deploy;
  $('btnShop1').onclick=$('btnShop2').onclick=()=>ui.openShop('up');
  $('btnShopBack').onclick=()=>ui.closeShop();
  $('btnResume').onclick=()=>setPaused(false);
  $('btnPause').onclick=()=>setPaused(true);
  $('btnMenu1').onclick=()=>{
    if(game.range)return exitRange(game,ui);
    if(game.kills>0)game.retire();
    else menu();
  };
  $('routes').onclick=e=>{
    const b=e.target.closest('[data-route]');
    if(b)game.chooseRoute(Number(b.dataset.route));
  };
  $('btnReroll').onclick=()=>game.rerollDraft();
  $('btnDraftAuto').onclick=toggleDraft;
  $('btnContinue').onclick=()=>game.overrun();
  $('btnBank').onclick=()=>game.finishRun(true);
  $('btnMenu2').onclick=menu;
  $('btnNextOp').onclick=()=>{
    const r=game.run;
    const next=r.won && r.mode==='op' && nextMission(r.mission);
    if(!next)return;
    menu();
    ui.hangar.open('op',next);
  };
  $('btnMute').onclick=$('menuSound').onclick=()=>ui.hangar.toggle('muted');
  $('btnMusic').onclick=()=>ui.hangar.toggle('music');
  for(const [id,action] of [['frontL','KeyJ'],['frontC','KeyK'],['frontR','KeyL'],
    ['btnRecruit','KeyF'],['btnSwap','KeyQ'],['btnAutoRecruit','KeyR'],['btnDash','Space'],
    ['btnOverdrive','KeyE'],['btnAutoAim','KeyT'],['btnAutoDraft','KeyG']]){
    // A second finger while dragging does not reliably produce a click.
    // Register on contact so a short counter window survives a held joystick.
    const button=$(id);
    const perform=()=>{
      if(button.disabled||game.state!=='playing')return;
      bindings[action]();
      ui.updateHud(game,true);
    };
    button.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      e.preventDefault();
      audio.unlock();
      perform();
    });
    // Keyboard and accessibility activation have no preceding pointerdown.
    button.onclick=e=>{if(!e.detail||!window.PointerEvent)perform();};
  }

  document.getElementById('tabUp').onclick = () => ui.openShop('up');
  document.getElementById('tabAsc').onclick = () => ui.openShop('asc');
  document.getElementById('tabAch').onclick = () => ui.openShop('ach');

  document.getElementById('bulk1').onclick = () => { ui.buyMult = 1; ui.renderShop(); };
  document.getElementById('bulk10').onclick = () => { ui.buyMult = 10; ui.renderShop(); };
  document.getElementById('bulkMax').onclick = () => { ui.buyMult = 'max'; ui.renderShop(); };

  // Ascending wipes medals and upgrades, so it takes a second tap within 3 seconds
  document.getElementById('btnAscend').onclick = () => {
    if (!game.canAscend()) return;
    if (!ui.ascArmed) {
      ui.ascArmed = true;
      ui._ascArmedAt = performance.now();
      clearTimeout(ui._ascTimer);
      ui._ascTimer = setTimeout(() => { ui.ascArmed = false; ui.renderShop(); }, 3000);
      ui.renderShop();
      return;
    }
    if (performance.now() - ui._ascArmedAt < 400) return; // ignore an accidental double-tap
    ui.ascArmed = false;
    clearTimeout(ui._ascTimer);
    const gained = game.ascendNow();
    if (gained > 0) {
      audio.ascend();
      ui.toast('ASCENDED!', `+${gained} Ascension Cores`, 'Eternal power unlocked');
      ui.renderShop();
    }
  };

  $('btnExport').onclick=async()=>{
    const data=btoa(unescape(encodeURIComponent(JSON.stringify(game.save))));
    try {
      await navigator.clipboard.writeText(data);
      ui.toast('Save exported','Copied to clipboard','Keep this code to restore your progress.');
    } catch {
      prompt('Copy your save code',data);
    }
  };
  const restore=save=>{
    game.save=save;
    game.selectedSector=1;
    game.plan=cleanPlan(save,save.plan);
    ui.ascArmed=false;
    clearTimeout(ui._ascTimer);
    game.writeSave();
    menu();
    ui.renderShop();
  };
  $('btnImport').onclick=()=>{
    const raw=prompt('Paste your exported save code');
    if(!raw)return;
    try{
      const supplied=JSON.parse(decodeURIComponent(escape(atob(raw.trim()))));
      if(!supplied||!Number.isFinite(supplied.medals)||!supplied.up)throw Error();
      const save=game.loadSave(supplied);
      if(!confirm('Replace your progress with this save from wave '+save.bestWave+'?'))return;
      restore(save);
      ui.toast('Save imported','Progress restored','');
    }catch{alert('Invalid save code.');}
  };
  $('btnResetSave').onclick=()=>{
    if(!confirm('Erase all progress, including medals, upgrades, cores, sectors, feats and mastery?'))return;
    restore(game.loadSave({}));
    ui.toast('Save reset','Starting fresh','All career progress has been erased.');
  };

  // Keep input and simulation independent of GPU time. Menus are ordinary DOM
  // screens, so suspended games cost no continuous 3D frames or animation ticks.
  let last=performance.now(),playing=false;
  function frame(now) {
    const raw=Math.max(0,(now-last)*.001);
    last=now;
    if(game.state==='playing' && !document.hidden && !contextLost){
      if(playing)renderer.sampleFrame(raw);
      const dt=Math.min(playing?raw:1/60,.0667);
      const steps=Math.max(1,Math.ceil(dt*30-.01));
      for(let i=0;i<steps && game.state==='playing';i++)game.update(dt/steps,input);
      game.render(input);
      playing=game.state==='playing';
    } else {
      playing=false;
      if((game.state==='draft'||game.state==='route')&&!document.hidden) audio.updateMusic(Math.min(.05,raw),false,false,!!game.boss,{draft:true});
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  await window.boot.finish(renderer.world?.skyReady, audio.loading);
}
