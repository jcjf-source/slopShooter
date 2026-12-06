import { fmtNum, W, clamp } from './utils.js';
import { RARITIES, CAT_COLOR, POWERUPS, WEAPON_MAP, getStatSynergy } from './data.js';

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
  }

  resize(cssWidth, cssHeight) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.25);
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

    // 1. Ground telegraphs (hazards, sniper beams, sweeping boss lasers)
    this._drawHazards(ctx, game);

    // 2. Shoot-to-Upgrade Gate Frames & Evolution Bars
    for (const gp of game.gates) {
      this._drawGatePair(ctx, gp, game);
    }

    // 3. Elite / Boss / Shield Pylon world health bars & squad headcount badge
    this._drawWorldBars(ctx, game);

    // 4. Floating damage numbers & callouts
    this._drawFloatTexts(ctx, game);

    // 5. Aim reticle (desktop) or touch joystick
    if (input.touch.active) {
      this._drawJoystick(ctx, input.touch);
    } else if (game.state === 'playing' && !game.autoAim) {
      this._drawReticle(ctx, game);
    }

    // 6. Red screen-edge vignette that scales with recent squad losses
    if (game.dangerLevel > 0.02) this._drawDangerVignette(ctx, game);

    // 7. Tactical Radar (bottom-right)
    if (game.state === 'playing' || game.state === 'paused') {
      this._drawRadar(ctx, game);
    }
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

  _drawHazards(ctx, game) {
    const r = this.renderer;
    for (const hz of game.hazards) {
      if (hz.kind === 'beam') {
        const a = r.project(hz.x1, hz.y1, 6);
        const b = r.project(hz.x2, hz.y2, 6);
        if (!a.visible && !b.visible) continue;
        const p = clamp(1 - hz.t / hz.dur, 0, 1);
        ctx.save();
        ctx.strokeStyle = hz.active ? '#ff2a55' : `rgba(255,60,100,${0.35 + 0.55 * p})`;
        ctx.lineWidth = hz.active ? Math.max(4, 14 * a.s) : Math.max(1.5, 4 * a.s);
        if (!hz.active) ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const p = r.project(hz.x, hz.y, 1);
      if (!p.visible) continue;
      const prog = clamp(1 - hz.t / hz.dur, 0, 1);
      const radPx = hz.r * p.s * 0.92;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(1, 0.52);
      ctx.fillStyle = hz.acid ? 'rgba(180,40,255,0.22)' : `rgba(255,40,70,${0.14 + 0.28 * prog})`;
      ctx.beginPath();
      ctx.arc(0, 0, radPx, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = hz.acid ? '#d04bff' : '#ff3858';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radPx, 0, Math.PI * 2);
      ctx.stroke();

      // Inner expanding timer ring
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, radPx * prog, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawGatePair(ctx, gp, game) {
    const r = this.renderer;
    const g = gp.slot;
    if (!g || g.claimed || gp.y < -520) return;

    const pTop = r.project(gp.cx, gp.y, 78);
    const pBot = r.project(gp.cx, gp.y, 4);
    const pL = r.project(gp.x1, gp.y, 38);
    const pR = r.project(gp.x2, gp.y, 38);
    if (!pTop.visible && !pBot.visible) return;

    const boxW = Math.max(85, Math.abs(pR.x - pL.x));
    const midX = (pL.x + pR.x) * 0.5;
    const midY = (pTop.y + pBot.y) * 0.54;

    const rar = RARITIES[clamp(g.rar, 0, RARITIES.length - 1)];
    const wObj = g.weapon ? WEAPON_MAP[g.weapon] : null;
    // Always color gate badge & charge bar by RARITY (Common -> Rare -> Epic -> Legendary -> Mythic -> Cosmic -> Singularity)
    const col = rar.color;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Compact rarity/evo pill above the main number (zero shadowBlur for 60fps in Firefox)
    const tagFs = boxW < 120 ? 10 : 12;
    ctx.font = tagFs === 10 ? '900 10px system-ui,sans-serif' : '900 12px system-ui,sans-serif';
    const tierTag = g.tier > 0 ? ` · +${g.tier}` : '';
    const prefix = wObj ? 'WEAPON · ' : '';
    const tagTxt = `${prefix}${rar.name.toUpperCase()}${tierTag}`;
    if (rar.glowEffect) {
      // Extra outer halo stroke for Fabled (red), Cosmic (purple), and Singularity (silver/black)
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = rar.darkCore ? 'rgba(220, 234, 250, 0.65)' : col;
      ctx.strokeText(tagTxt, midX, pTop.y + tagFs * 0.8);
    }
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = rar.darkCore ? 'rgba(4, 5, 8, 0.98)' : 'rgba(8, 18, 36, 0.92)';
    ctx.strokeText(tagTxt, midX, pTop.y + tagFs * 0.8);
    ctx.fillStyle = col;
    ctx.fillText(tagTxt, midX, pTop.y + tagFs * 0.8);

    // Bold arcade main bonus label directly over the 3D translucent curtain
    const mainFs = boxW < 115 ? 16 : boxW < 165 ? 22 : 28;
    ctx.font = mainFs === 16 ? '900 16px system-ui,sans-serif' : mainFs === 22 ? '900 22px system-ui,sans-serif' : '900 28px system-ui,sans-serif';
    ctx.lineWidth = mainFs >= 22 ? 5 : 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10, 22, 46, 0.94)';
    const label = g.getLabel(game);
    ctx.strokeText(label, midX, midY);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, midX, midY);

    const syn = !wObj && g.def ? getStatSynergy(game.weaponId, g.def.id) : null;
    if (syn === 'best') {
      ctx.font = '900 12px system-ui,sans-serif';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.strokeText('★ GREAT SYNERGY', midX, midY + mainFs * 0.68);
      ctx.fillStyle = '#4dff9a';
      ctx.fillText('★ GREAT SYNERGY', midX, midY + mainFs * 0.68);
    } else if (syn === 'nerf') {
      ctx.font = '900 12px system-ui,sans-serif';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.95)';
      ctx.strokeText('⚠ NERFS WEAPON', midX, midY + mainFs * 0.68);
      ctx.fillStyle = '#ff5268';
      ctx.fillText('⚠ NERFS WEAPON', midX, midY + mainFs * 0.68);
    } else if (g.sub) {
      ctx.font = '800 11px system-ui,sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(g.sub, midX, midY + mainFs * 0.68);
      ctx.fillStyle = '#e8f6ff';
      ctx.fillText(g.sub, midX, midY + mainFs * 0.68);
    }

    // Slim shoot-to-upgrade progress bar along the bottom edge
    const barW = boxW * 0.78;
    const barY = pBot.y - 4;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(midX - barW * 0.5, barY, barW, 4);
    ctx.fillStyle = col;
    ctx.fillRect(midX - barW * 0.5, barY, barW * clamp(g.charge / g.chargeReq, 0, 1), 4);
    ctx.restore();
  }

  _drawWorldBars(ctx, game) {
    const r = this.renderer;
    // Squad floating count & shield indicator
    const sp = r.project(game.squad.x, game.squad.y, 58);
    if (sp.visible) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '900 13px system-ui,sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3;
      const label = `⚔ ${fmtNum(game.squad.count)}`;
      ctx.strokeText(label, sp.x, sp.y);
      ctx.fillText(label, sp.x, sp.y);
      ctx.restore();
    }

    // Elite / Tank / Colossus HP bars
    for (const e of game.enemies) {
      const isCol = !!(e.def && e.def.colossus);
      if (!isCol && !e.elite && e.kind !== 'tank' && e.kind !== 'summoner') continue;
      if (e.y < (isCol ? -980 : -360)) continue;
      const p = r.project(e.x, e.y, e.scaleY + (isCol ? 18 : 14));
      if (!p.visible) continue;
      const w = isCol ? clamp(96 * p.s, 54, 124) : clamp(44 * p.s, 22, 64);
      const h = isCol ? 8 : 4;
      const frac = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillRect(p.x - w * 0.5 - (isCol ? 1 : 0), p.y - (isCol ? 1 : 0), w + (isCol ? 2 : 0), h + (isCol ? 2 : 0));
      ctx.fillStyle = isCol ? '#ff4d2e' : e.elite ? '#ff3868' : '#ff952b';
      ctx.fillRect(p.x - w * 0.5, p.y, w * frac, h);
      if (isCol) {
        const shielded = e.y < -820;
        ctx.strokeStyle = shielded ? '#d066ff' : '#ffe37a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(p.x - w * 0.5 - 1, p.y - 1, w + 2, h + 2);
        ctx.fillStyle = shielded ? '#e5b8ff' : '#ffe37a';
        ctx.font = '900 11px system-ui,sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(shielded ? `COLOSSUS · RIFT SHIELD` : `COLOSSUS · ${fmtNum(Math.max(0, e.hp))}`, p.x, p.y - 5);
      } else if (e.chargeTelegraph > 0) {
        ctx.fillStyle = '#ffd23f';
        ctx.font = '900 16px system-ui,sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚠', p.x, p.y - 6);
      }
    }

    // Powerup labels
    for (const pk of game.pickups) {
      if (pk.kind !== 'power' || pk.y < -420) continue;
      const p = r.project(pk.x, pk.y, 34);
      if (!p.visible) continue;
      const pw = POWERUPS[pk.pwIdx];
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '800 11px system-ui,sans-serif';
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
    for (let i = 0; i < fts.length; i++) {
      const ft = fts[i];
      const p = r.project(ft.x, ft.y, ft.z);
      if (!p.visible) continue;
      const alpha = clamp(ft.life / ft.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      // Quantize to 3 cached font strings to avoid Firefox glyph-cache thrashing
      const raw = ft.size * Math.max(0.75, p.s * 0.9);
      const font = raw >= 21 ? '900 22px system-ui,sans-serif'
        : raw >= 15 ? '900 16px system-ui,sans-serif'
          : '800 12px system-ui,sans-serif';
      if (font !== lastFont) {
        ctx.font = font;
        lastFont = font;
      }
      if (raw >= 15) ctx.strokeText(ft.text, p.x, p.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, p.x, p.y);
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

  _drawJoystick(ctx, touch) {
    ctx.save();
    ctx.strokeStyle = 'rgba(63,246,255,0.45)';
    ctx.fillStyle = 'rgba(63,246,255,0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(touch.ox, touch.oy, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(63,246,255,0.75)';
    ctx.beginPath();
    ctx.arc(touch.cx, touch.cy, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawRadar(ctx, game) {
    const compact = this.w <= 600 || this.h <= 500;
    const rw = compact ? 58 : 82, rh = compact ? 84 : 116;
    const rx = this.w - rw - (compact ? 8 : 12);
    let bottom = this.h - (compact ? 10 : 14);
    // On phones the action bar spans the full width: lift the radar above it instead of under it.
    const bar = this._actionBar || (this._actionBar = document.getElementById('actionBar'));
    if (bar && !bar.classList.contains('hidden')) {
      const r = bar.getBoundingClientRect();
      if (r.height > 0 && r.right > rx && r.top < bottom) bottom = r.top - 8;
    }
    const ry = bottom - rh;
    ctx.save();
    ctx.fillStyle = 'rgba(6, 12, 28, 0.72)';
    ctx.strokeStyle = 'rgba(63, 246, 255, 0.32)';
    ctx.lineWidth = 1.2;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);

    const mapX = (x) => rx + clamp(x / W, 0, 1) * rw;
    const mapY = (y) => ry + clamp((y + 1060) / 1960, 0, 1) * rh;

    // Rift Portal marker at top of Left Combat Deck
    ctx.fillStyle = '#ff3878';
    ctx.fillRect(mapX(24), mapY(-1050) - 1, mapX(362) - mapX(24), 3);

    // Upcoming Right-Lane Gates plotted as rarity-colored bars
    for (const gp of game.gates) {
      if (gp.slot.claimed || gp.y < -1060 || gp.y > 900) continue;
      const rar = RARITIES[clamp(gp.slot.rar, 0, RARITIES.length - 1)];
      ctx.fillStyle = rar.color;
      ctx.fillRect(mapX(gp.x1), mapY(gp.y) - 1.5, mapX(gp.x2) - mapX(gp.x1), 3);
    }

    // Chaff Enemies (strided for 60fps) + Always draw Colossi & Elites as bright diamonds!
    ctx.fillStyle = 'rgba(255, 70, 110, 0.85)';
    for (let i = 0; i < game.enemies.length; i += 2) {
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
