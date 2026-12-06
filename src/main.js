import { fmtNum, toRoman, clamp, getBiome } from './utils.js';
import { AudioFX } from './audio.js';
import { WEAPON_MAP, RARITIES, weaponPerks, UPGRADES, ASCENSION_NODES, ACHIEVEMENTS, POWERUPS, getStatSynergy, computeWeaponProfile, multiShotStreams } from './data.js';
import { WebGLRenderer } from './renderer.js';
import { UIOverlay } from './overlay.js';
import { Game } from './game.js';

// ============================================================================
// Input Manager (Keyboard, Mouse, Right-Click Dash, Touch Joystick)
// ============================================================================
class Input {
  constructor() {
    this.keys = new Set();
    this.pointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.3, hasMoved: false };
    this.touch = { active: false, id: null, ox: 0, oy: 0, cx: 0, cy: 0 };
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
    div.className = 'toast';
    div.innerHTML = `<div class="tt">${tag}</div><div class="tn">${title}</div><div class="td">${desc}</div>`;
    box.appendChild(div);
    setTimeout(() => div.remove(), 3900);
  }

  syncOverlays() {
    const g = this.game;
    const playing = g.state === 'playing' || g.state === 'draft';
    this.el('hud').classList.toggle('hidden', g.state === 'menu');
    this.el('buildStats').classList.toggle('hidden', g.state === 'menu');
    this.el('topBtns').classList.toggle('hidden', g.state === 'menu');
    this.el('actionBar').classList.toggle('hidden', !playing);
    this.el('menu').classList.toggle('hidden', g.state !== 'menu');
    this.el('pauseMenu').classList.toggle('hidden', g.state !== 'paused');
    this.el('overMenu').classList.toggle('hidden', g.state !== 'over');
    if (g.state !== 'draft') this.el('draftModal').classList.add('hidden');
    if (g.state === 'menu') this.renderMenu();
  }

  renderMenu() {
    const g = this.game;
    this.el('menuMedals').textContent = `🎖 ${fmtNum(g.save.medals)} MEDALS  ·  ✦ ${fmtNum(g.save.cores)} ASCENSION CORES`;
    this.el('bestTxt').textContent = `Best Level: ${fmtNum(g.save.bestWave)}  ·  Best Score: ${fmtNum(g.save.bestScore)}  ·  Total Kills: ${fmtNum(g.save.kills)}`;

    const box = this.el('sectorList');
    box.innerHTML = '';
    const sectors = g.save.unlockedSectors || [1];
    if (!sectors.includes(g.selectedSector)) g.selectedSector = sectors[0];
    for (const sec of sectors) {
      const b = document.createElement('button');
      b.className = 'sectorBtn' + (sec === g.selectedSector ? ' on' : '');
      b.textContent = sec === 1 ? 'Lv 1 (Start)' : `Warp Lv ${sec}`;
      b.onclick = () => {
        g.selectedSector = sec;
        this.renderMenu();
      };
      box.appendChild(b);
    }
    this.el('btnPlay').textContent = g.selectedSector > 1 ? `DEPLOY TO LV ${g.selectedSector}` : 'DEPLOY';
  }

  showDraft(choices, perkLevels) {
    const modal = this.el('draftModal');
    const row = this.el('draftRow');
    const sub = this.el('draftSub');
    const frag = document.createDocumentFragment();
    const perkStatMap = { heavy: 'dmg', overclock: 'rof', supercrit: 'crit', multishot: 'triple' };
    const curWep = this.game ? WEAPON_MAP[this.game.weaponId] : null;
    if (sub && this.game) {
      sub.textContent = curWep
        ? `LEVEL ${this.game.level} · EQUIPPED: ${curWep.name.toUpperCase()} · CHOOSE 1 MODULE`
        : `LEVEL ${this.game.level} · CHOOSE 1 SYNERGY MODULE`;
    }
    choices.forEach((p, idx) => {
      const curLv = perkLevels[p.id] || 0;
      const syn = curWep && perkStatMap[p.id] ? getStatSynergy(curWep.id, perkStatMap[p.id]) : null;
      const stampHtml = syn === 'best'
        ? `<div class="stamp best">★ SYNERGY · ${curWep.name.toUpperCase()}</div>`
        : syn === 'nerf'
          ? `<div class="stamp nerf">⚠ NERFS ${curWep.name.toUpperCase()}</div>`
          : `<div class="stamp neutral">UNIVERSAL SQUAD MODULE</div>`;
      const pipCount = Math.min(p.max, 10);
      const filled = Math.min(curLv, pipCount);
      let pipsHtml = '';
      for (let i = 0; i < pipCount; i++) {
        const cls = i < filled ? 'pip on' : i === filled ? 'pip next' : 'pip';
        pipsHtml += `<div class="${cls}"></div>`;
      }
      const card = document.createElement('div');
      card.className = 'draftCard';
      card.style.setProperty('--c', p.color);
      card.innerHTML = `
        <div class="cardHdr"></div>
        <div class="medallion">${p.icon}</div>
        <div class="title">${p.name}</div>
        <div class="pips">${pipsHtml}</div>
        <div class="lv">LV ${curLv + 1} / ${p.max}</div>
        <div class="desc">${p.desc(curLv)}</div>
        ${stampHtml}
        <div class="keyHint"><kbd>${idx + 1}</kbd>CLICK OR PRESS ${idx + 1}</div>
      `;
      card.onclick = () => this.game.pickDraft(idx);
      frag.appendChild(card);
    });
    row.replaceChildren(frag);
    modal.classList.remove('hidden');
    if (this.game && this.game.audio.draftOpen) {
      const anySynergy = choices.some((p) => curWep && perkStatMap[p.id] && getStatSynergy(curWep.id, perkStatMap[p.id]) === 'best');
      this.game.audio.draftOpen(choices.length, anySynergy);
    }
  }

  hideDraft() {
    this.el('draftModal').classList.add('hidden');
  }

  openShop(tab = this.shopTab) {
    this.shopTab = tab;
    this.el('shop').classList.remove('hidden');
    this.renderShop();
  }

  closeShop() {
    this.el('shop').classList.add('hidden');
    if (this.game.state === 'menu') this.renderMenu();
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

  renderShop() {
    const g = this.game;
    this.el('shopMedals').textContent = `🎖 ${fmtNum(g.save.medals)} MEDALS`;
    this.el('shopCores').textContent = `✦ ${fmtNum(g.save.cores)} CORES`;

    this.el('tabUp').classList.toggle('on', this.shopTab === 'up');
    this.el('tabAsc').classList.toggle('on', this.shopTab === 'asc');
    this.el('tabAch').classList.toggle('on', this.shopTab === 'ach');
    this.el('bulkBar').classList.toggle('hidden', this.shopTab === 'ach');

    this.el('bulk1').classList.toggle('on', this.buyMult === 1);
    this.el('bulk10').classList.toggle('on', this.buyMult === 10);
    this.el('bulkMax').classList.toggle('on', this.buyMult === 'max');

    // Ascension Banner
    const ascBanner = this.el('ascBanner');
    ascBanner.classList.toggle('hidden', this.shopTab !== 'asc');
    if (this.shopTab === 'asc') {
      const gain = g.ascensionCoresGain();
      this.el('ascInfo').innerHTML = g.canAscend()
        ? `<b>ASCENSION READY:</b> Reset Medal Upgrades & Medals for <span class="purple">+${fmtNum(gain)} Ascension Cores</span>. Keeps Sectors, Achievements & Ascension Nodes!`
        : `Reach <b>Level 50</b> to unlock Ascension${g.save.ascensions > 0 ? ' again' : ''} (best since last Ascension: Lv ${fmtNum(g.save.ascWave || 1)}). Mega-Bosses at Lv 25+ also drop Cores!`;
      const btnAsc = this.el('btnAscend');
      btnAsc.disabled = !g.canAscend();
      btnAsc.textContent = !g.canAscend() ? 'LOCKED (LV 50)'
        : this.ascArmed ? `CONFIRM: RESET MEDALS & UPGRADES?` : `ASCEND (+${fmtNum(gain)} ✦)`;
      btnAsc.classList.toggle('armed', !!this.ascArmed && g.canAscend());
    }

    const grid = this.el('shopGrid');
    grid.innerHTML = '';

    if (this.shopTab === 'up') {
      for (const u of UPGRADES) {
        const L = g.save.up[u.id] || 0;
        const maxed = L >= u.max;
        const { count, totalCost } = this._calcBulk(u, L, g.save.medals);
        const card = document.createElement('div');
        card.className = 'card' + (maxed ? ' got' : '');
        card.innerHTML = `
          <div>
            <div class="n">${u.name}</div>
            <div class="pips">LV ${L} / ${u.max}</div>
            <div class="d">${L > 0 ? u.desc(L) : u.desc(1)}</div>
          </div>
          <button ${maxed || g.save.medals < totalCost ? 'disabled' : ''}>
            ${maxed ? 'MAXED' : `BUY +${count} · ${fmtNum(totalCost)} 🎖`}
          </button>
        `;
        card.querySelector('button').onclick = () => {
          if (maxed || g.save.medals < totalCost) return;
          g.save.medals -= totalCost;
          g.save.up[u.id] = L + count;
          g.writeSave();
          this.renderShop();
        };
        grid.appendChild(card);
      }
    } else if (this.shopTab === 'asc') {
      for (const n of ASCENSION_NODES) {
        const L = g.save.asc[n.id] || 0;
        const maxed = L >= n.max;
        const { count, totalCost } = this._calcBulk(n, L, g.save.cores);
        const card = document.createElement('div');
        card.className = 'card' + (maxed ? ' got' : '');
        card.innerHTML = `
          <div>
            <div class="n" style="color:#e5b8ff">${n.name}</div>
            <div class="pips">RANK ${L} / ${n.max}</div>
            <div class="d">${L > 0 ? n.desc(L) : n.desc(1)}</div>
          </div>
          <button class="ascBtn" ${maxed || g.save.cores < totalCost ? 'disabled' : ''}>
            ${maxed ? 'MAXED' : `UPGRADE +${count} · ${fmtNum(totalCost)} ✦`}
          </button>
        `;
        card.querySelector('button').onclick = () => {
          if (maxed || g.save.cores < totalCost) return;
          g.save.cores -= totalCost;
          g.save.asc[n.id] = L + count;
          g.writeSave();
          this.renderShop();
        };
        grid.appendChild(card);
      }
    } else {
      for (const a of ACHIEVEMENTS) {
        const got = !!g.save.ach[a.id];
        const card = document.createElement('div');
        card.className = 'card ' + (got ? 'got' : 'locked');
        card.innerHTML = `
          <div>
            <div class="n">${got ? '★ ' : ''}${a.name}</div>
            <div class="d">${a.desc}</div>
          </div>
          <div class="rw">${got ? 'UNLOCKED' : `REWARD: +${a.reward} 🎖`}</div>
        `;
        grid.appendChild(card);
      }
    }
  }

  showGameOver(medalsEarned) {
    const g = this.game;
    this.syncOverlays();
    this.el('overStats').innerHTML = `
      <span>Level Reached</span><span>${fmtNum(g.wave)}</span>
      <span>Final Score</span><span>${fmtNum(g.score)}</span>
      <span>Enemies Eliminated</span><span>${fmtNum(g.kills)}</span>
      <span>Bosses Defeated</span><span>${fmtNum(g.bossKills)}</span>
      ${g.lossBreakdown().map((l, i) => `<span>${i === 0 ? 'Killed by' : '&nbsp;'}</span><span class="danger">${l.src} (${l.pct}% of losses)</span>`).join('')}
      <span>Medals Earned</span><span class="gold">+${fmtNum(medalsEarned)} 🎖</span>
      <span>Total Medals</span><span class="gold">${fmtNum(g.save.medals)} 🎖</span>
    `;
  }

  updateHud(g, force = false) {
    if (g.state === 'menu') return;
    const now = performance.now();
    if (!force && this._lastHud && now - this._lastHud < 100) return;
    this._lastHud = now;
    const biome = getBiome(g.wave);
    this.setText('hWave', `${g.wave}`);
    this.setText('hBiome', biome.name);
    this.setText('hSoldiers', fmtNum(g.squad.count));
    const sEl = this.el('hSoldiers');
    if (sEl) sEl.classList.toggle('hurt', g.dangerLevel > 0.12);

    const w = WEAPON_MAP[g.weaponId];
    const rar = RARITIES[g.weaponRar];
    const prof = computeWeaponProfile(w, g.stats);
    this.setText('hWeaponR', `${rar.name} · MK ${toRoman(g.weaponMk)}`);
    this.setText('hWeapon', w.name);
    const wEl = this.el('hWeapon');
    if (wEl) wEl.style.color = rar.color;
    const wCard = this.el('hWeaponCard');
    if (wCard) {
      wCard.style.borderColor = rar.color;
      wCard.style.setProperty('--rar', rar.color);
    }
    this.setText('hMods', w.buildHint || 'Standard');

    this.setText('hDps', fmtNum(g.estimateDps() * 4));
    this.setText('hCoins', fmtNum(g.coins));
    this.setText('hScore', fmtNum(g.score));
    this.setText('hLevel', `LV ${g.level}`);
    const xpBar = this.el('hXp');
    if (xpBar) xpBar.style.transform = `scaleX(${clamp(g.xp / Math.max(1, g.xpNext), 0, 1)})`;

    // Live Earned Build Stats Strip (shows effective values + green ★ synergy / red ⚠ nerf border)
    const setPill = (pillId, valId, text, statKey) => {
      this.setText(valId, text);
      const pill = this.el(pillId);
      if (!pill) return;
      const syn = statKey ? getStatSynergy(w.id, statKey) : null;
      pill.classList.toggle('best', syn === 'best');
      pill.classList.toggle('nerf', syn === 'nerf');
    };
    setPill('bsDmg', 'bvDmg', `×${prof.effDmg >= 100 ? fmtNum(prof.effDmg) : prof.effDmg.toFixed(2)}`, 'dmg');
    setPill('bsRof', 'bvRof', `×${prof.effRof >= 100 ? fmtNum(prof.effRof) : prof.effRof.toFixed(2)}`, 'rof');
    setPill('bsCrit', 'bvCrit', `${Math.round(prof.effCrit * 100)}%`, 'crit');
    setPill('bsCdmg', 'bvCdmg', `×${prof.effCritMult.toFixed(1)}`, 'crit_dmg');
    setPill('bsMulti', 'bvMulti', `×${multiShotStreams(g.stats.multi).toFixed(1)}`, 'triple');
    setPill('bsArmor', 'bvArmor', `${g.stats.armor}`, null);
    setPill('bsSpeed', 'bvSpeed', `${Math.round(g.stats.moveSpeed * 100)}%`, null);

    // Combo indicator
    const cEl = this.el('combo');
    if (g.combo >= 5) {
      const mult = (1 + Math.min(5, Math.floor(g.combo / 10) * 0.45)).toFixed(1);
      cEl.innerHTML = `${g.combo}× COMBO <small>SCORE ×${mult}</small>`;
      cEl.classList.remove('hidden');
    } else {
      cEl.classList.add('hidden');
    }

    // Active Power-ups
    const pEl = this.el('powers');
    let pHtml = '';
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
      this.setText('bossName', `${g.boss.getName()} · PHASE ${g.boss.phase}/3`);
      const perBar = g.boss.maxHp / g.boss.bars;
      const curBarIdx = Math.max(0, Math.ceil(g.boss.hp / perBar) - 1);
      const barFrac = clamp((g.boss.hp - curBarIdx * perBar) / perBar, 0, 1);
      this.el('bossFill').style.transform = `scaleX(${barFrac})`;
      this.setText('bossHpTxt', `${fmtNum(Math.max(0, g.boss.hp))} / ${fmtNum(g.boss.maxHp)}`);
      this.setText('bossBarsTxt', `×${curBarIdx + 1} BARS`);
    } else {
      bb.classList.add('hidden');
    }

    // Action Bar buttons
    const rCost = g.getRecruitCost();
    const recBtn = this.el('btnRecruit');
    recBtn.classList.toggle('ready', g.coins >= rCost);
    recBtn.classList.toggle('off', g.coins < rCost);
    this.setText('recruitCost', `${fmtNum(rCost)} coins · [F]`);

    const dashBtn = this.el('btnDash');
    if (g.squad.dashCd <= 0) {
      dashBtn.classList.add('ready');
      this.setText('dashTxt', 'READY · [Space]');
    } else {
      dashBtn.classList.remove('ready');
      this.setText('dashTxt', `${g.squad.dashCd.toFixed(1)}s`);
    }

    const odBtn = this.el('btnOverdrive');
    odBtn.classList.toggle('surge', g.odCharge >= 100 && g.overdrive <= 0);
    this.setText('odTxt', g.overdrive > 0 ? 'ACTIVE!' : g.odCharge >= 100 ? 'READY · [E]' : `${Math.floor(g.odCharge)}%`);

    this.el('btnAutoRecruit').classList.toggle('on', g.autoRecruit);
    this.setText('autoRecruitTxt', g.autoRecruit ? 'ON · [R]' : 'OFF · [R]');
    this.el('btnAutoAim').classList.toggle('on', g.autoAim);
    this.setText('autoAimTxt', g.autoAim ? 'ON · [T]' : 'OFF · [T]');
    this.el('btnAutoDraft').classList.toggle('on', g.autoDraft);
    this.setText('autoDraftTxt', g.autoDraft ? 'AUTO · [G]' : 'MANUAL · [G]');
  }
}

// ============================================================================
// Bootstrap & Loop
// ============================================================================
window.addEventListener('DOMContentLoaded', () => {
  const glCanvas = document.getElementById('glCanvas');
  const uiCanvas = document.getElementById('uiCanvas');

  const renderer = new WebGLRenderer(glCanvas);
  const overlay = new UIOverlay(uiCanvas, renderer);
  const audio = new AudioFX();
  const ui = new UIController();
  const input = new Input();
  const game = new Game(renderer, overlay, audio, ui);
  ui.game = game;
  window.game = game;

  if (!renderer.supported) {
    document.getElementById('glWarn').classList.remove('hidden');
  }

  // Size the canvases from the box the browser actually laid them out in. On phones,
  // innerWidth/innerHeight can disagree with the CSS 100% box (URL bar showing/hiding,
  // and stale values mid-rotation on iOS), which stretched the 3D view and misaligned the
  // 2D overlay. Measure once per frame and re-check after rotation settles.
  const glCanvasEl = document.getElementById('glCanvas');
  let resizeQueued = false;
  function applyResize() {
    resizeQueued = false;
    const w = glCanvasEl.clientWidth || document.documentElement.clientWidth || window.innerWidth;
    const h = glCanvasEl.clientHeight || document.documentElement.clientHeight || window.innerHeight;
    renderer.resize(w, h);
    overlay.resize(w, h);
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
  ui.syncOverlays();

  // Keyboard bindings
  window.addEventListener('keydown', (e) => {
    audio.unlock();
    input.keys.add(e.code);

    if (e.code === 'KeyM') {
      audio.setMute(!audio.muted);
      document.getElementById('btnMute').textContent = audio.muted ? '🔇' : '🔊';
      return;
    }

    if (!document.getElementById('shop').classList.contains('hidden')) {
      if (e.code === 'Escape') ui.closeShop();
      return;
    }

    if (game.state === 'draft') {
      if (e.code === 'Digit1') game.pickDraft(0);
      else if (e.code === 'Digit2') game.pickDraft(1);
      else if (e.code === 'Digit3') game.pickDraft(2);
      else if (e.code === 'Digit4') game.pickDraft(3);
      else if (e.code === 'Digit5') game.pickDraft(4);
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (game.state === 'playing') game.triggerDash(input.axis());
      else if (game.state === 'menu' || game.state === 'over') game.startRun(game.selectedSector);
    } else if (e.code === 'Enter') {
      if (game.state === 'menu' || game.state === 'over') game.startRun(game.selectedSector);
    } else if (e.code === 'KeyE') {
      game.triggerOverdrive();
    } else if (e.code === 'KeyF') {
      game.recruit();
    } else if (e.code === 'KeyT') {
      game.autoAim = !game.autoAim;
    } else if (e.code === 'KeyG') {
      game.autoDraft = !game.autoDraft;
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (game.state === 'playing') { game.state = 'paused'; ui.syncOverlays(); }
      else if (game.state === 'paused') { game.state = 'playing'; ui.syncOverlays(); }
    } else if (e.code === 'KeyR') {
      if (game.state === 'playing') game.autoRecruit = !game.autoRecruit;
      else if (game.state === 'paused' || game.state === 'over') game.startRun(game.selectedSector);
    }
  });

  window.addEventListener('keyup', (e) => input.keys.delete(e.code));

  // Mouse & Right-click Dash
  window.addEventListener('mousemove', (e) => {
    input.pointer.x = e.clientX;
    input.pointer.y = e.clientY;
    input.pointer.hasMoved = true;
  });
  window.addEventListener('mousedown', (e) => {
    audio.unlock();
    if (e.button === 2 && game.state === 'playing') {
      game.triggerDash(input.axis());
    }
  });
  window.addEventListener('contextmenu', (e) => {
    if (game.state === 'playing') e.preventDefault();
  });

  // Touch joystick
  glCanvas.addEventListener('touchstart', (e) => {
    audio.unlock();
    if (input.touch.active || e.changedTouches.length === 0) return;
    const t = e.changedTouches[0];
    input.touch = { active: true, id: t.identifier, ox: t.clientX, oy: t.clientY, cx: t.clientX, cy: t.clientY };
  }, { passive: true });
  glCanvas.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === input.touch.id) {
        input.touch.cx = t.clientX;
        input.touch.cy = t.clientY;
      }
    }
  }, { passive: true });
  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === input.touch.id) input.touch.active = false;
    }
  };
  glCanvas.addEventListener('touchend', endTouch);
  glCanvas.addEventListener('touchcancel', endTouch);

  // Auto-pause on tab blur
  window.addEventListener('blur', () => {
    if (game.state === 'playing') {
      game.state = 'paused';
      ui.syncOverlays();
    }
  });

  // Button wiring
  // UI sounds for every button via one delegated listener (shop cards are rebuilt on each render).
  // Capture phase so the sound fires even if a handler re-renders the button away. Disabled buttons
  // never fire click, so a shop-card button click is always a successful purchase.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    audio.unlock();
    // Ascend has its own swell; Dash and Overdrive already play their ability sounds
    if (btn.id === 'btnAscend' || btn.id === 'btnDash' || btn.id === 'btnOverdrive') return;
    if (btn.closest('.card')) audio.uiBuy();
    else audio.uiClick();
  }, true);

  document.getElementById('btnPlay').onclick = () => { audio.unlock(); game.startRun(game.selectedSector); };
  document.getElementById('btnShop1').onclick = () => { audio.unlock(); ui.openShop('up'); };
  document.getElementById('btnShop2').onclick = () => { audio.unlock(); ui.openShop('up'); };
  document.getElementById('btnShopBack').onclick = () => ui.closeShop();
  document.getElementById('btnResume').onclick = () => { game.state = 'playing'; ui.syncOverlays(); };
  document.getElementById('btnRestart1').onclick = () => game.startRun(game.selectedSector);
  document.getElementById('btnRestart2').onclick = () => game.startRun(game.selectedSector);
  document.getElementById('btnMenu2').onclick = () => { game.state = 'menu'; ui.syncOverlays(); };

  document.getElementById('btnMute').onclick = () => {
    audio.unlock();
    audio.setMute(!audio.muted);
    document.getElementById('btnMute').textContent = audio.muted ? '🔇' : '🔊';
  };
  document.getElementById('btnMusic').onclick = () => {
    audio.unlock();
    audio.musicOn = !audio.musicOn;
    document.getElementById('btnMusic').style.opacity = audio.musicOn ? '1' : '0.45';
  };
  document.getElementById('btnPause').onclick = () => {
    if (game.state === 'playing') { game.state = 'paused'; ui.syncOverlays(); }
    else if (game.state === 'paused') { game.state = 'playing'; ui.syncOverlays(); }
  };

  document.getElementById('btnRecruit').onclick = () => game.recruit();
  document.getElementById('btnAutoRecruit').onclick = () => { game.autoRecruit = !game.autoRecruit; };
  document.getElementById('btnDash').onclick = () => game.triggerDash(input.axis());
  document.getElementById('btnOverdrive').onclick = () => game.triggerOverdrive();
  document.getElementById('btnAutoAim').onclick = () => { game.autoAim = !game.autoAim; };
  document.getElementById('btnAutoDraft').onclick = () => { game.autoDraft = !game.autoDraft; };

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

  document.getElementById('btnExport').onclick = () => {
    const data = btoa(unescape(encodeURIComponent(JSON.stringify(game.save))));
    navigator.clipboard?.writeText(data).then(
      () => ui.toast('SAVE EXPORTED', 'Copied to clipboard', 'Store safely!'),
      () => prompt('Copy your save code:', data)
    );
  };
  document.getElementById('btnImport').onclick = () => {
    const raw = prompt('Paste your exported save code:');
    if (!raw) return;
    try {
      const parsed = JSON.parse(decodeURIComponent(escape(atob(raw.trim()))));
      game.save = { ...game.loadSave(), ...parsed };
      if (typeof parsed.ascWave !== 'number') game.save.ascWave = game.save.bestWave || 1;
      Game.refundOverCap(game.save);
      game.writeSave();
      ui.renderShop();
      ui.toast('SAVE IMPORTED', 'Progress restored', '');
    } catch {
      alert('Invalid save code.');
    }
  };

  // Main Animation Loop (skip redundant 3D + shadow renders while modal/pause is open; throttle menu)
  let last = performance.now();
  let lastMenuRender = 0;
  let lastRenderedState = '';
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const pausedModal = game.state === 'draft' || game.state === 'paused' || game.state === 'over';
    if (game.state === 'menu') {
      if (now - lastMenuRender >= 66 || lastRenderedState !== 'menu') {
        lastMenuRender = now;
        game.update(0.066, input);
        game.render(input);
      }
    } else if (!pausedModal) {
      game.update(dt, input);
      game.render(input);
    } else if (lastRenderedState !== game.state) {
      ui.updateHud(game, true);
    }
    lastRenderedState = game.state;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
});
