import { W, VIEW_H, SPAWN_FAR, FOG_CLEAR, FOG_FAR, DIVIDER_X, DIVIDER_HALF_W, DIVIDER_Y_MAX, rand, clamp, lerp, pick, weightedPick, fmtNum, toRoman } from './utils.js';
import { TIERS, WEAPONS, WEAPON_MAP, RARITIES, weaponPerks, ENEMY_TYPES, BOSS_TYPES, BOSS_AFFIXES, GATE_TYPES, POWERUPS, rollRarity, remapStatsForWeapon } from './data.js';

export const MAX_ARMY = 1e12;
export const MAX_GUNS = 52;
export const SOLDIER_HP = 30;
export const MAX_HIT_SHARE = 0.25;

// Armor with diminishing returns: 10 armor = 62% taken, 30 = 36%, floor 25%
export function armorTaken(armor) {
  return Math.max(0.25, 100 / (100 + 6 * Math.max(0, armor)));
}

export function fogAlpha(y) {
  if (y >= FOG_CLEAR) return 1;
  if (y <= FOG_FAR) return 0;
  const t = (y - FOG_FAR) / (FOG_CLEAR - FOG_FAR);
  return t * t * (3 - 2 * t);
}

// ============================================================================
// Squad
// ============================================================================
export class Squad {
  constructor() {
    this.x = 200;
    this.y = 690;
    this.vx = 0;
    this.vy = 0;
    this.count = 8;
    this.figures = [];
    this.fireCd = 0;
    this.gunMult = 1;
    this.bulletWidth = 1;
    this.hurtFlash = 0;
    this.dashTimer = 0;
    this.dashCd = 0;
    this.dashVx = 0;
    this.dashVy = 0;
    this.sync(true);
  }

  add(n) {
    const prev = this.count;
    this.count = Math.min(MAX_ARMY, Math.max(0, Math.round(this.count + n)));
    if (this.count !== prev) this.sync(false);
    return this.count - prev;
  }

  lose(n) {
    this.count = Math.max(0, Math.round(this.count - n));
    this.hurtFlash = 0.22;
    this.sync(false);
  }

  sync(silent = false) {
    let rem = this.count;
    const figs = [];
    const oldMaxTier = this.figures.length ? this.figures[0].tier : 0;

    // Greedy decomposition from highest tier down, capped to ~56 rendered figures
    for (let ti = TIERS.length - 1; ti >= 0; ti--) {
      const w = TIERS[ti].w;
      while (rem >= w && figs.length < 56) {
        figs.push({
          tier: ti,
          w,
          hp: SOLDIER_HP,
          wound: 0,
          ox: 0,
          oy: 0,
          recoil: 0,
          guns: 1,
        });
        rem -= w;
      }
    }
    if (rem > 0 && figs.length > 0) {
      figs[figs.length - 1].w += rem;
    }

    // Golden-angle spiral layout (largest tiers in center)
    const golden = 2.3999632;
    for (let i = 0; i < figs.length; i++) {
      const f = figs[i];
      const rad = i === 0 ? 0 : 12 + Math.sqrt(i) * 11;
      const ang = i * golden;
      f.ox = Math.cos(ang) * rad;
      f.oy = Math.sin(ang) * rad * 0.65;
    }

    // Effective firepower scaling above MAX_GUNS
    const effGuns = this.count <= MAX_GUNS ? this.count : MAX_GUNS * Math.pow(this.count / MAX_GUNS, 0.64);
    const numFigs = Math.max(1, figs.length);
    const totalStreams = Math.min(MAX_GUNS, numFigs);
    this.gunMult = effGuns / Math.max(1, totalStreams);
    this.bulletWidth = clamp(1 + Math.log10(Math.max(1, this.gunMult)) * 1.4, 1, 4.8);

    this.figures = figs;
    const newMaxTier = figs.length ? figs[0].tier : 0;
    if (!silent && newMaxTier > oldMaxTier && this._onMerge) {
      this._onMerge(TIERS[newMaxTier]);
    }
  }

  // pct: share of the whole squad this hit removes (scaled by armor, capped at 25% per hit),
  // so a huge blob can no longer shrug off telegraphed attacks. source feeds the "Killed by" breakdown.
  takeDamage(dmg, area = false, game = null, pct = 0, source = 'Enemy fire') {
    if (this.dashTimer > 0 || (game && (game.powers.shield > 0 || game.lastStand > 0))) return;
    const armorMult = armorTaken(game ? game.stats.armor : 0);
    const finalDmg = dmg * armorMult;
    this.hurtFlash = 0.2;
    const before = this.count;

    if (this.figures.length === 0) {
      this.count = 0;
    } else {
      // Pick a figure (front or random)
      const idx = Math.floor(Math.random() * Math.min(this.figures.length, 10));
      const f = this.figures[idx];
      if (f.tier === 0 && f.w === 1) {
        f.hp -= finalDmg;
        if (f.hp <= 0) {
          this.lose(1);
        }
      } else {
        const mult = area ? Math.min(8, Math.sqrt(f.w) * 1.6) : 1;
        f.wound += finalDmg * mult;
        const lost = Math.floor(f.wound / SOLDIER_HP);
        if (lost > 0) {
          f.wound -= lost * SOLDIER_HP;
          this.lose(Math.min(this.count, lost));
        }
      }

      // Proportional losses: expected loss = count * pct * armor, rounded stochastically
      if (pct > 0 && this.count > 0) {
        const expected = Math.min(before * MAX_HIT_SHARE, before * pct * armorMult);
        let n = Math.floor(expected);
        if (Math.random() < expected - n) n++;
        const already = before - this.count;
        if (n > already) this.lose(Math.min(this.count, n - already));
      }
    }

    const lostTotal = before - this.count;
    if (lostTotal > 0 && game && game.onSquadLoss) game.onSquadLoss(lostTotal, source);
  }

  update(dt, axis, game) {
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    if (this.dashCd > 0) this.dashCd = Math.max(0, this.dashCd - dt);

    const prevX = this.x;
    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      this.x += this.dashVx * dt;
      this.y += this.dashVy * dt;
      if (Math.random() < 0.75) {
        game.spawnGlowParticle(this.x + rand(-18, 18), this.y, 20, 26, [0.25, 0.95, 1.0], 0.25);
      }
    } else {
      const spd = 280 * game.stats.moveSpeed * (game.overdrive > 0 ? 1.25 : 1);
      this.vx = axis.x * spd;
      this.vy = axis.y * spd;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }

    this.x = clamp(this.x, 34, W - 34);
    this.y = clamp(this.y, 400, 790);

    // Keep squad out of the open split-bridge canyon gap when north of DIVIDER_Y_MAX
    if (this.y < DIVIDER_Y_MAX) {
      const gapL = DIVIDER_X - DIVIDER_HALF_W - 18;
      const gapR = DIVIDER_X + DIVIDER_HALF_W + 18;
      if (this.x > gapL && this.x < gapR) {
        this.x = prevX < DIVIDER_X ? gapL : gapR;
      }
    }

    // Passive HP regen
    if (game.stats.regen > 0 && this.figures.length > 0) {
      const heal = 1.8 * game.stats.regen * dt;
      for (let i = 0; i < Math.min(4, this.figures.length); i++) {
        const f = this.figures[i];
        f.hp = Math.min(SOLDIER_HP, f.hp + heal);
        f.wound = Math.max(0, f.wound - heal * 0.5);
      }
    }

    for (const f of this.figures) {
      if (f.recoil > 0) f.recoil = Math.max(0, f.recoil - dt * 6);
    }
  }

  draw(renderer, game) {
    const aimAngle = Math.atan2(game.aim.x - this.x, -(game.aim.y - this.y));
    const moving = Math.hypot(this.vx, this.vy) > 15;
    const t = game.time;
    const shieldOn = game.powers.shield > 0 || this.dashTimer > 0;
    const od = game.overdrive > 0;

    for (let i = 0; i < this.figures.length; i++) {
      const f = this.figures[i];
      const tier = TIERS[f.tier];
      const sx = 24 * tier.scale;
      const sy = 32 * tier.scale;
      const bob = moving ? Math.abs(Math.sin(t * 14 + i * 0.7)) * 4.5 : Math.sin(t * 3 + i) * 1.0;
      const sway = moving ? Math.sin(t * 14 + i * 0.7) * 0.08 : 0;
      const r = this.hurtFlash > 0 ? 1.0 : od ? 1.0 : tier.color[0];
      const g = this.hurtFlash > 0 ? 0.35 : od ? 0.85 : tier.color[1];
      const b = this.hurtFlash > 0 ? 0.45 : od ? 0.35 : tier.color[2];
      const em = this.hurtFlash > 0 ? 2.2 : shieldOn ? 1.4 : od ? 1.2 : i === 0 ? 0.5 : 0.25;
      const fx = this.x + f.ox;
      const fy = this.y + f.oy;
      const surfH = renderer.getSurfaceHeight ? renderer.getSurfaceHeight(fx, fy) : 0;

      renderer.pushMesh(
        'trooper',
        fx,
        fy,
        surfH + bob,
        sx, sy, sx,
        aimAngle,
        r, g, b, 1.0, em,
        0, sway
      );

      // Every trooper visibly holds the squad's currently equipped 3D weapon pointed along aimAngle, with live kickback recoil!
      const cosA = Math.cos(aimAngle);
      const sinA = Math.sin(aimAngle);
      const kick = (f.recoil || 0) * 8.5;
      const handX = fx + cosA * (sx * 0.34) - sinA * (sx * 0.24) - sinA * kick;
      const handY = fy - sinA * (sx * 0.34) - cosA * (sx * 0.24) + cosA * kick;
      const wScale = sx * 0.72;
      renderer.pushMesh(
        `wep_${game.weaponId}`,
        handX,
        handY,
        surfH + bob + sy * 0.26,
        wScale, wScale, wScale,
        aimAngle - Math.PI * 0.5,
        1.0, 1.0, 1.0, 1.0, em * 0.5 + (f.recoil || 0) * 0.8
      );
    }

    if (shieldOn) {
      renderer.pushRing(this.x, this.y, 48 + Math.sin(t * 10) * 3, 0.25, 0.95, 1.0, 0.65);
    }
    if (od) {
      renderer.pushRing(this.x, this.y, 58 + Math.sin(t * 16) * 5, 1.0, 0.78, 0.2, 0.55);
    }
  }
}

// ============================================================================
// Enemy
// ============================================================================
export class Enemy {
  constructor(kind, x, y, diff) {
    const def = ENEMY_TYPES[kind];
    this.kind = kind;
    this.def = def;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.maxHp = def.hp * diff.hp;
    this.hp = this.maxHp;
    this.speed = def.speed * diff.speed;
    this.dmg = def.dmg * diff.dmg;
    this.radius = def.radius;
    this.elite = !!def.elite;
    this.score = def.score;
    this.coins = def.coins * diff.coin;
    this.scaleX = def.scale[0];
    this.scaleY = def.scale[1];
    this.scaleZ = def.scale[2];

    this.flash = 0;
    this.slow = 0;
    this.burn = 0;
    this.burnDmg = 0;
    this.atkCd = rand(0.2, 0.9);
    this.phase = rand(0, Math.PI * 2);
    this.chargeTelegraph = 0;
    this.chargeTimer = 0;
    this.chargeDirX = 0;
    this.chargeDirY = 1;
    this.sniperAim = 0;
    this.summonCd = rand(2.5, 4.5);
  }

  update(dt, game) {
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);
    if (this.slow > 0) this.slow = Math.max(0, this.slow - dt);
    if (this.atkCd > 0) this.atkCd = Math.max(0, this.atkCd - dt);

    if (this.burn > 0) {
      this.burn = Math.max(0, this.burn - dt);
      this.hp -= this.burnDmg * dt * (this.y < -820 ? 0.08 : 1); // Portal Rift Shield
      if (Math.random() < 0.25) {
        game.spawnSpark(this.x, this.y, this.scaleY * 0.6, [1.0, 0.45, 0.1], 1.2);
      }
      if (this.hp <= 0) {
        game.killEnemy(this);
        return false;
      }
    }

    const freezeMult = game.powers.freeze > 0 ? 0.28 : this.slow > 0 ? 0.55 : 1.0;
    const sq = game.squad;
    // While north of the canyon split, steer within the Left Combat Deck; once breached, flank freely
    const targetX = this.y <= DIVIDER_Y_MAX ? Math.min(sq.x, DIVIDER_X - DIVIDER_HALF_W - 16) : sq.x;
    const dx = targetX - this.x;
    const dy = sq.y - this.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = dx / d;
    const ny = dy / d;

    // Brisk entry from deep horizon fog (-1040 -> -250); Colossus lumbers out slowly!
    if (this.y < -250 && this.kind !== 'colossus') {
      this.y += Math.max(this.speed * freezeMult, 210) * dt;
      this.x = clamp(this.x, 22, DIVIDER_X - DIVIDER_HALF_W - this.radius);
      return true;
    }

    // Special enemy behaviors
    if (this.stunTimer > 0) {
      this.stunTimer -= dt;
      return true;
    }
    if (this.kind === 'colossus') {
      if (this.salvoPause > 0) {
        // Halted in place while launching a dodgeable missile barrage
        this.salvoPause -= dt * freezeMult;
        this.salvoCd = (this.salvoCd || 0) - dt * freezeMult;
        if (this.salvoShots > 0 && this.salvoCd <= 0) {
          this.salvoShots--;
          this.salvoCd = 0.42;
          // 1 aimed dodgeable impact circle + 1 flanking missile shot
          const hx = clamp(sq.x + rand(-48, 48), 44, W - 44);
          const hy = clamp(sq.y + rand(-36, 36), VIEW_H * 0.42, VIEW_H - 64);
          game.addCircleHazard(hx, hy, 74, 1.25, this.dmg * 1.15, false, 0.07, 'Colossus missiles');
          const mDx = hx - this.x;
          const mDy = hy - this.y;
          const mDist = Math.hypot(mDx, mDy) || 1;
          game.spawnEnemyBullet(
            this.x + (this.salvoShots % 2 === 0 ? -52 : 52),
            this.y,
            (mDx / mDist) * 280,
            (mDy / mDist) * 280,
            this.dmg * 0.9,
            [1.0, 0.42, 0.14],
            12,
            0.03,
            'Colossus missiles'
          );
          game.spawnGlowParticle(this.x, this.y, 190, 42, [1.0, 0.48, 0.14], 0.22);
        }
      } else if (this.y > -780 && this.atkCd <= 0) {
        // Pause march & telegraph missile salvo!
        this.salvoPause = 1.65;
        this.salvoShots = 3;
        this.salvoCd = 0.25;
        this.atkCd = 5.4;
        this.flash = 0.16;
        if (game.audio.colossusSalvoWarn) game.audio.colossusSalvoWarn();
        game.addFloatText(this.x, this.y, 265, '⚠ COLOSSUS SALVO!', '#ff7b2e', 18);
      } else {
        // Glacial, monumental march down the track
        const stepSpd = this.y < -600 ? Math.max(this.speed, 26) : this.speed;
        this.x += nx * stepSpd * freezeMult * dt;
        this.y += ny * stepSpd * freezeMult * dt;
      }
    } else if (this.kind === 'brute') {
      if (this.chargeTimer > 0) {
        this.chargeTimer -= dt;
        this.x += this.chargeDirX * this.speed * 3.5 * freezeMult * dt;
        this.y += this.chargeDirY * this.speed * 3.5 * freezeMult * dt;
      } else if (this.chargeTelegraph > 0) {
        this.chargeTelegraph -= dt;
        if (this.chargeTelegraph <= 0) {
          this.chargeTimer = 0.62;
          this.chargeDirX = nx;
          this.chargeDirY = ny;
        }
      } else if (d < 290 && this.atkCd <= 0) {
        this.chargeTelegraph = 0.65;
        this.atkCd = 3.6;
      } else {
        this.x += nx * this.speed * freezeMult * dt;
        this.y += ny * this.speed * freezeMult * dt;
      }
    } else if (this.kind === 'shooter') {
      if (d > this.def.ranged) {
        this.x += nx * this.speed * freezeMult * dt;
        this.y += ny * this.speed * freezeMult * dt;
      } else {
        this.x += Math.sin(game.time * 2.2 + this.phase) * 32 * freezeMult * dt;
        if (this.atkCd <= 0) {
          this.atkCd = 1.9 / Math.max(0.4, freezeMult);
          game.spawnEnemyBullet(this.x, this.y, nx * 270, ny * 270, this.dmg, [0.75, 0.35, 1.0], 7, 0.005, 'Shooter bullets');
        }
      }
    } else if (this.kind === 'sniper') {
      if (d > this.def.sniperRange) {
        this.x += nx * this.speed * freezeMult * dt;
        this.y += ny * this.speed * freezeMult * dt;
      } else if (this.atkCd <= 0) {
        this.atkCd = 3.2;
        game.addBeamHazard(this.x, this.y, sq.x + nx * 160, sq.y + ny * 160, 0.85, this.dmg * 1.45);
      }
    } else if (this.kind === 'summoner') {
      if (d > 260) {
        this.x += nx * this.speed * freezeMult * dt;
        this.y += ny * this.speed * freezeMult * dt;
      }
      this.summonCd -= dt * freezeMult;
      if (this.summonCd <= 0 && game.enemies.length < 180) {
        this.summonCd = 4.2;
        for (let k = -1; k <= 1; k += 2) {
          const m = new Enemy('zombie', clamp(this.x + k * 28, 30, W - 30), this.y + 12, game.diff);
          m.maxHp *= 0.65;
          m.hp = m.maxHp;
          game.enemies.push(m);
        }
        game.spawnRing(this.x, this.y, 44, [0.6, 0.25, 1.0], 0.35);
      }
    } else if (this.def.zigzag) {
      const zig = Math.sin(game.time * 7 + this.phase) * 95;
      this.x += (nx * this.speed + zig) * freezeMult * dt;
      this.y += ny * this.speed * freezeMult * dt;
    } else {
      this.x += nx * this.speed * freezeMult * dt;
      this.y += ny * this.speed * freezeMult * dt;
    }

    // Keep enemies on the Left Combat Deck north of the canyon gap; below DIVIDER_Y_MAX they spill across
    const maxX = this.y <= DIVIDER_Y_MAX ? DIVIDER_X - DIVIDER_HALF_W - this.radius : W - 22;
    this.x = clamp(this.x, 22, maxX);

    // Contact attack against squad
    const hitR = this.radius + 24;
    if (d < hitR && this.atkCd <= 0) {
      this.atkCd = 0.68;
      const brute = this.kind === 'brute';
      sq.takeDamage(this.dmg, brute, game, brute ? 0.03 : 0.005, brute ? 'Brute charge' : 'Melee swarm');
      game.audio.hurt();
    }

    // Despawn if way past bottom
    if (this.y > VIEW_H + 80) return false;
    return true;
  }

  draw(renderer, game) {
    const a = fogAlpha(this.y);
    if (a <= 0.02) return;
    const c = this.def.color;
    const hit = this.flash > 0;
    const cryo = this.slow > 0 || game.powers.freeze > 0;
    const r = hit ? 1.0 : cryo ? 0.35 : c[0];
    const g = hit ? 1.0 : cryo ? 0.78 : c[1];
    const b = hit ? 1.0 : cryo ? 1.0 : c[2];
    const em = hit ? 2.6 : this.elite ? 0.65 : 0.25;
    const rot = Math.atan2(game.squad.x - this.x, game.squad.y - this.y);
    const squash = hit ? 1.12 : 1.0;

    // Rhythmic marching animation (stride bounce + shoulder sway)
    const stride = game.time * (this.speed * 0.14) + this.phase * 2.0;
    const bob = Math.abs(Math.sin(stride)) * 3.2;
    const sway = Math.sin(stride) * 0.09;
    const surfH = renderer.getSurfaceHeight ? renderer.getSurfaceHeight(this.x, this.y) : 0;

    renderer.pushMesh(
      this.def.mesh,
      this.x, this.y, surfH + bob,
      this.scaleX * squash, this.scaleY / squash, this.scaleZ * squash,
      rot, r, g, b, a, em,
      0, sway
    );

    // Siege Colossus visual states: Rift Shield while emerging from portal + molten core flare as armor breaks
    if (this.def.colossus) {
      if (this.y < -820) {
        renderer.pushRing(this.x, this.y, 92 + Math.sin(game.time * 8) * 6, 0.78, 0.34, 1.0, 0.85 * a);
      } else if ((this.breakStage || 0) > 0) {
        const pulse = 0.6 + 0.4 * Math.sin(game.time * (5 + this.breakStage * 2));
        renderer.pushGlow(this.x, this.y + 34, this.scaleY * 0.62, (36 + this.breakStage * 16) * pulse, 1.0, 0.36, 0.08, 0.75 * a);
      }
    }
  }
}

// ============================================================================
// Boss (6 Archetypes + Affixes + Multi-phase Transitions + Shield Pylons)
// ============================================================================
export class Boss {
  constructor(wave, num, game) {
    const defIdx = (num - 1) % BOSS_TYPES.length;
    // Every 25th wave guarantees Singularity Mega-Boss
    const def = wave % 25 === 0 ? BOSS_TYPES[5] : BOSS_TYPES[defIdx];
    this.def = def;
    this.kind = def.kind;
    this.mega = !!def.mega;
    this.bars = def.bars;
    this.num = num;
    this.wave = wave;

    // Affix starting Wave 30+
    this.affix = wave >= 30 ? pick(BOSS_AFFIXES) : null;
    const hpMult = this.affix ? this.affix.hpMult : 1;
    const realDps = Math.max(120, game.estimateDps() * 4);
    // Bosses scale primarily from waveScale with a modest floor so god-tier builds can genuinely melt them
    const minSeconds = this.mega ? 18 : Math.min(10, 5.5 + num * 1.1);
    this.maxHp = Math.max(3000 * game.diff.hp * (this.mega ? 1.75 : 1), realDps * minSeconds) * hpMult;
    this.hp = this.maxHp;

    this.x = 196;
    this.y = -240;
    this.homeY = 175;
    this.radius = this.mega ? 62 : 50;
    this.dmg = 22 * game.diff.dmg;
    this.state = 'enter';
    this.phase = 1; // 1 -> 2 (<66%) -> 3 (<33%)
    this.invuln = 0;
    this.flash = 0;
    this.atkTimer = 1.4;
    this.atkCount = 0;
    this.spiralAng = 0;
    this.sweepTimer = 0;
    this.sweepAng = 0;
    this.chargeTargetX = W * 0.5;
    this.chargeTargetY = 580;
    this.pylons = [];
  }

  getName() {
    const prefix = this.affix ? `[${this.affix.name.toUpperCase()}] ` : '';
    const tierTag = this.num > 1 ? ` MK-${toRoman(this.num)}` : '';
    return `${prefix}${this.def.name}${tierTag}`;
  }

  takeDamage(amt, game) {
    if (this.invuln > 0) return 0;
    const alivePylons = this.pylons.filter((p) => p.hp > 0).length;
    const shieldMult = alivePylons > 0 ? 0.3 : 1.0;
    const real = amt * shieldMult;
    this.hp -= real;
    this.flash = 0.08;

    // Phase shifts at 66% and 33% HP
    const frac = this.hp / this.maxHp;
    if (this.phase === 1 && frac <= 0.66 && this.hp > 0) {
      this._enterPhase(2, game);
    } else if (this.phase === 2 && frac <= 0.33 && this.hp > 0) {
      this._enterPhase(3, game);
    }
    return real;
  }

  _enterPhase(p, game) {
    this.phase = p;
    this.invuln = 0.9;
    game.audio.bossPhase();
    game.addShake(16);
    game.spawnRing(this.x, this.y, 180, this.def.color, 0.9);
    game.addFloatText(this.x, this.y, 85, `PHASE ${p}!`, '#ffd23f', 24);
    // Enraged burst (bullets already in flight stay: no free screen clear)
    const burst = p >= 3 ? 32 : 16;
    for (let i = 0; i < burst; i++) {
      const a = (i / burst) * Math.PI * 2;
      game.spawnEnemyBullet(this.x, this.y, Math.cos(a) * 230, Math.sin(a) * 230, this.dmg * 0.9, this.def.color, 8, 0.01, 'Boss bullets');
    }
  }

  update(dt, game) {
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);

    const freeze = game.powers.freeze > 0 ? 0.5 : 1.0;
    const phaseBoost = 1 + (this.phase - 1) * 0.25;
    const cdMult = (this.affix ? this.affix.cdMult : 1) / phaseBoost;

    // Update orbiting shield pylons
    for (let i = this.pylons.length - 1; i >= 0; i--) {
      const py = this.pylons[i];
      if (py.hp <= 0) {
        game.explode(py.x, py.y, 55, 0, [1.0, 0.85, 0.25], true);
        this.pylons.splice(i, 1);
        continue;
      }
      py.ang += dt * 1.4;
      py.x = this.x + Math.cos(py.ang) * 95;
      py.y = this.y + Math.sin(py.ang) * 70;
    }

    // Sweeping laser attack
    if (this.sweepTimer > 0) {
      this.sweepTimer -= dt * freeze;
      this.sweepAng += dt * 1.15 * freeze;
      const lx = this.x + Math.cos(this.sweepAng) * 900;
      const ly = this.y + Math.sin(this.sweepAng) * 900;
      game.renderer.pushStreak(
        (this.x + lx) * 0.5, (this.y + ly) * 0.5, 22,
        Math.cos(this.sweepAng), Math.sin(this.sweepAng), 0,
        12, 450, 1.0, 0.2, 0.45, 0.9
      );
      // Point-to-segment distance check against squad
      const sq = game.squad;
      const ux = lx - this.x, uy = ly - this.y;
      const t = clamp(((sq.x - this.x) * ux + (sq.y - this.y) * uy) / (ux * ux + uy * uy), 0, 1);
      const px = this.x + ux * t, py = this.y + uy * t;
      if (Math.hypot(sq.x - px, sq.y - py) < 28) {
        sq.takeDamage(this.dmg * 1.6 * dt, true, game, 0.06 * dt, 'Boss laser');
      }
    }

    if (this.state === 'enter') {
      this.y += 170 * dt;
      if (this.y >= this.homeY) {
        this.y = this.homeY;
        this.state = 'fight';
      }
      return;
    }

    if (this.state === 'windup') {
      this.atkTimer -= dt * freeze;
      if (this.atkTimer <= 0) {
        this.state = 'charge';
        this.atkTimer = 0.72;
      }
      return;
    }

    if (this.state === 'charge') {
      this.atkTimer -= dt * freeze;
      const dx = this.chargeTargetX - this.x;
      const dy = this.chargeTargetY - this.y;
      const d = Math.hypot(dx, dy) || 1;
      this.x += (dx / d) * 520 * freeze * dt;
      this.y += (dy / d) * 520 * freeze * dt;
      if (Math.hypot(game.squad.x - this.x, game.squad.y - this.y) < this.radius + 26) {
        game.squad.takeDamage(this.dmg * 1.8 * dt * 4, true, game, 0.15 * dt, 'Boss charge');
      }
      if (this.atkTimer <= 0 || d < 20) {
        this.state = 'return';
        game.addShake(12);
        game.spawnRing(this.x, this.y, 110, this.def.color, 0.8);
      }
      return;
    }

    if (this.state === 'return') {
      this.x = lerp(this.x, 196, dt * 3.5);
      this.y = lerp(this.y, this.homeY, dt * 3.5);
      if (Math.abs(this.y - this.homeY) < 12) {
        this.y = this.homeY;
        this.state = 'fight';
        this.atkTimer = 1.1 * cdMult;
      }
      return;
    }

    // Fight state: weave cleanly inside Left Combat Deck (x: 81..311)
    this.x = 196 + Math.sin(game.time * 1.15 * phaseBoost) * 110;
    this.y = this.homeY + Math.cos(game.time * 1.6) * 26;

    // Affix: Void pull
    if (this.affix && this.affix.pull) {
      const dx = this.x - game.squad.x;
      const dy = this.y - game.squad.y;
      const d = Math.hypot(dx, dy) || 1;
      game.squad.x += (dx / d) * 32 * dt;
      game.squad.y += (dy / d) * 32 * dt;
    }

    this.atkTimer -= dt * freeze;
    if (this.atkTimer <= 0) {
      const atk = this.def.attacks[this.atkCount % this.def.attacks.length];
      this.atkCount++;
      this._doAttack(atk, game);
      this.atkTimer = Math.max(0.75, (2.2 - Math.min(0.8, this.num * 0.08)) * cdMult);
      // Phase 3: layer a second, different attack on top (never a second charge/spiral, which take over the timer)
      if (this.phase >= 3 && this.state === 'fight') {
        const combo = this.def.attacks.filter((a) => a !== atk && a !== 'charge' && a !== 'spiral');
        if (combo.length > 0) this._doAttack(combo[this.atkCount % combo.length], game);
      }
    }
  }

  _doAttack(atk, game) {
    const sq = game.squad;
    const extra = this.affix && this.affix.extraHazards ? this.affix.extraHazards : 0;

    switch (atk) {
      case 'slam':
      case 'meteor': {
        const count = (atk === 'meteor' ? 4 : 3) + this.phase + extra;
        for (let i = 0; i < count; i++) {
          const hx = i === 0 ? sq.x : rand(60, W - 60);
          const hy = i === 0 ? sq.y : rand(VIEW_H * 0.42, VIEW_H - 70);
          game.addCircleHazard(hx, hy, 78, 1.05, this.dmg * 1.4, false);
        }
        break;
      }
      case 'charge': {
        this.state = 'windup';
        this.atkTimer = 0.7;
        this.chargeTargetX = sq.x;
        this.chargeTargetY = clamp(sq.y, VIEW_H * 0.45, VIEW_H - 90);
        game.addFloatText(this.x, this.y, 90, '⚠ INCOMING CHARGE!', '#ff3868', 18);
        break;
      }
      case 'summon':
      case 'brood': {
        const kind = atk === 'brood' ? 'runner' : pick(['zombie', 'runner', 'tank']);
        const n = 4 + this.phase * 2;
        for (let i = 0; i < n; i++) {
          const ex = clamp(this.x + rand(-130, 130), 30, W - 30);
          game.enemies.push(new Enemy(kind, ex, this.y + rand(20, 60), game.diff));
        }
        game.spawnRing(this.x, this.y, 95, this.def.color, 0.75);
        break;
      }
      case 'radial':
      case 'solarRing': {
        const n = (atk === 'solarRing' ? 18 : 14) + this.phase * 3;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + this.spiralAng;
          game.spawnEnemyBullet(this.x, this.y, Math.cos(a) * 240, Math.sin(a) * 240, this.dmg * 0.85, this.def.color, 8, 0.01, 'Boss bullets');
        }
        this.spiralAng += 0.35;
        break;
      }
      case 'acid': {
        for (let i = 0; i < 3 + extra; i++) {
          game.addCircleHazard(rand(60, W - 60), rand(VIEW_H * 0.44, VIEW_H - 80), 84, 1.15, this.dmg, true, 0.05, 'Acid pools');
        }
        break;
      }
      case 'spiral': {
        const arms = 4 + this.phase;
        for (let i = 0; i < arms; i++) {
          const a = this.spiralAng + (i / arms) * Math.PI * 2;
          game.spawnEnemyBullet(this.x, this.y, Math.cos(a) * 260, Math.sin(a) * 260, this.dmg * 0.8, this.def.color, 7, 0.01, 'Boss bullets');
        }
        this.spiralAng += 0.55;
        this.atkTimer = 0.45;
        break;
      }
      case 'sweepLaser':
      case 'spokes': {
        this.sweepAng = Math.PI * 0.2;
        this.sweepTimer = 2.0;
        game.addFloatText(this.x, this.y, 90, '⚠ SWEEPING LASER!', '#ff3868', 18);
        break;
      }
      case 'missiles': {
        for (let i = -1; i <= 1; i++) {
          const dx = sq.x - this.x + i * 50;
          const dy = sq.y - this.y;
          const d = Math.hypot(dx, dy) || 1;
          game.spawnEnemyBullet(this.x, this.y, (dx / d) * 320, (dy / d) * 320, this.dmg * 1.1, [1.0, 0.55, 0.2], 10, 0.03, 'Boss missiles');
        }
        break;
      }
      case 'blinkSlash': {
        this.x = rand(85, 310);
        game.spawnRing(this.x, this.y, 90, [0.5, 0.35, 1.0], 0.8);
        game.addBeamHazard(this.x, this.y, sq.x, sq.y + 80, 0.75, this.dmg * 1.35, 0.06, 'Boss blink slash');
        break;
      }
      case 'voidPull':
      case 'vortex': {
        game.addCircleHazard(sq.x, sq.y, 105, 1.25, this.dmg * 1.5, false, 0.08, 'Void pull');
        const dx = this.x - sq.x, dy = this.y - sq.y;
        const d = Math.hypot(dx, dy) || 1;
        sq.x = clamp(sq.x + (dx / d) * 55, 34, W - 34);
        sq.y = clamp(sq.y + (dy / d) * 55, VIEW_H * 0.38, VIEW_H - 52);
        break;
      }
      case 'pylons': {
        if (this.pylons.length === 0) {
          for (let i = 0; i < 3; i++) {
            this.pylons.push({
              ang: (i / 3) * Math.PI * 2,
              x: this.x,
              y: this.y,
              maxHp: this.maxHp * 0.08,
              hp: this.maxHp * 0.08,
            });
          }
          game.addFloatText(this.x, this.y, 95, 'SHIELD PYLONS ACTIVE!', '#ffd23f', 16);
        } else {
          this._doAttack('solarRing', game);
        }
        break;
      }
    }
  }

  draw(renderer, game) {
    const a = fogAlpha(this.y);
    if (a <= 0.02) return;
    const hit = this.flash > 0;
    const c = this.def.color;
    const r = hit ? 1.0 : c[0];
    const g = hit ? 1.0 : c[1];
    const b = hit ? 1.0 : c[2];
    const em = hit ? 2.8 : this.invuln > 0 ? 1.8 : 0.45;

    const s = this.mega ? 96 : 78;
    const stride = game.time * 5.2;
    const bob = Math.abs(Math.sin(stride)) * 4.5;
    const sway = Math.sin(stride) * 0.06;
    const rot = Math.atan2(game.squad.x - this.x, game.squad.y - this.y) * 0.45;
    const surfH = renderer.getSurfaceHeight ? renderer.getSurfaceHeight(this.x, this.y) : 0;

    // Giant Armored Shield Boss Knight
    renderer.pushMesh(
      'boss_knight',
      this.x, this.y, surfH + bob,
      s, s * 1.25, s,
      rot,
      r, g, b, a, em,
      0, sway
    );

    // Shield Pylons
    for (const py of this.pylons) {
      if (py.hp <= 0) continue;
      renderer.pushMesh('diamond', py.x, py.y, 14, 18, 34, 18, game.time * 3, 1.0, 0.85, 0.25, a, 1.6);
      renderer.pushRing(this.x, this.y, 95, 1.0, 0.85, 0.25, 0.35);
    }
  }
}

// ============================================================================
// Shoot-to-Upgrade Gate Pair
// ============================================================================
class GateSlot {
  constructor(def, rar, wave, startTier = 0) {
    this.def = def;
    this.cat = def.cat;
    this.rar = rar;
    this.baseRar = rar;
    this.wave = wave;
    this.tier = startTier;
    this.charge = 0;
    this.chargeReq = 100;
    this.flash = 0;
    this.claimed = false;
    this.weapon = def.weapon || null;
    this.sub = '';
    this._syncSub();
  }

  _syncSub() {
    if (this.weapon) {
      const w = WEAPON_MAP[this.weapon];
      const perks = weaponPerks(w, this.rar);
      this.sub = perks.length ? perks[perks.length - 1] : 'Switch Weapon';
    } else {
      this.sub = 'SHOOT TO UPGRADE';
    }
  }

  getMag(game) {
    const rarMult = RARITIES[clamp(this.rar, 0, RARITIES.length - 1)].mult;
    // Smooth logarithmic wave scaling so gates stay rewarding without overflowing at Wave 200+
    const waveMult = 1 + Math.log2(1 + this.wave * 0.35) * 0.55;
    const evoMult = 1 + this.tier * 0.28;
    return rarMult * waveMult * evoMult * game.stats.gatePower;
  }

  getLabel(game) {
    if (this.weapon) {
      const w = WEAPON_MAP[this.weapon];
      if (game.weaponId === this.weapon) {
        return `${w.name} +${1 + this.tier} MK`;
      }
      return this.tier > 0 ? `${w.name} +${this.tier} MK` : w.name;
    }
    return this.def.label(game, this.getMag(game), this.tier);
  }

  pump(dmg, game) {
    if (this.claimed) return;
    this.flash = 0.08;
    this.charge += dmg * game.stats.gateCharge;
    if (this.charge >= this.chargeReq) {
      this.charge -= this.chargeReq;
      this.tier++;
      this.chargeReq *= 2.15;
      let rarUp = false;
      if (this.tier % 3 === 0 && this.rar < Math.min(RARITIES.length - 1, this.baseRar + 2)) {
        this.rar++;
        this._syncSub();
        rarUp = true;
      }
      if (rarUp && game.audio.gateRarityUp) game.audio.gateRarityUp(this.rar);
      else game.audio.gateTick(this.tier);
      return true;
    }
    if (game.audio.gatePump) game.audio.gatePump(this.charge / Math.max(1, this.chargeReq));
    return false;
  }

  apply(game) {
    if (this.claimed) return;
    this.claimed = true;
    if (this.weapon) {
      if (game.weaponId === this.weapon) {
        game.weaponMk += 1 + Math.floor(this.tier / 2);
        game.weaponRar = Math.max(game.weaponRar, this.rar);
      } else {
        const oldWeapon = game.weaponId;
        remapStatsForWeapon(game.stats, oldWeapon, this.weapon);
        game.weaponId = this.weapon;
        game.weaponRar = Math.max(game.weaponRar, this.rar);
        game.weaponMk = Math.max(game.weaponMk + Math.floor(this.tier / 2), 1 + Math.floor(this.tier / 2));
        game.freshArsenal = 6.0;
      }
    } else {
      this.def.apply(game, this.getMag(game), this.tier);
    }
  }
}

export class GatePair {
  constructor(wave, game, minRar = 0, startY = -210, excludeIds = [], forceWeapon = null, preferredWeaponId = null) {
    this.y = startY;
    this.x1 = 398;
    this.x2 = W - 24;
    this.cx = (this.x1 + this.x2) * 0.5;
    this.done = false;
    let def = null;
    if (forceWeapon === true && preferredWeaponId) {
      def = GATE_TYPES.find((t) => t.weapon === preferredWeaponId) || null;
    }
    if (!def) {
      const pool = GATE_TYPES.filter((t) => {
        if (t.minWave && wave < t.minWave) return false;
        if (excludeIds.includes(t.id)) return false;
        if (forceWeapon === true && !t.weapon) return false;
        if (forceWeapon === false && t.weapon) return false;
        return true;
      });
      const chosenPool = pool.length ? pool : GATE_TYPES;
      def = weightedPick(chosenPool, (t) => t.w);
    }
    const rar = rollRarity(wave, minRar, game.stats.luck);
    const req = Math.max(520, game.estimateDps() * 4 * 4.0);

    this.slot = new GateSlot(def, rar, wave, game.stats.gateStartTier);
    this.slot.chargeReq = req;
    this.right = this.slot;
    this.left = null;
  }

  update(dt, game) {
    this.y += 68 * dt;
    if (this.slot.flash > 0) this.slot.flash = Math.max(0, this.slot.flash - dt);

    // Collect upgrade/weapon only if squad enters the right-side gate
    if (!this.slot.claimed && this.y >= game.squad.y - 24 && this.y <= game.squad.y + 38) {
      if (game.squad.x >= DIVIDER_X) {
        this.slot.apply(game);
        this.done = true;
        return this.slot;
      }
    }

    // Expire cleanly if player skipped it by staying on the left combat lane
    if (this.y > VIEW_H + 60) {
      this.done = true;
    }
    return null;
  }

  draw(renderer, game = null) {
    const a = fogAlpha(this.y);
    if (a <= 0.02 || this.slot.claimed) return;
    const slot = this.slot;
    const rar = RARITIES[clamp(slot.rar, 0, RARITIES.length - 1)];
    const wObj = slot.weapon ? WEAPON_MAP[slot.weapon] : null;
    const t = game ? game.time : 0;

    // Gate curtain & aura reflect the gate's RARITY (with special glowing aura for Fabled, Cosmic & Singularity)
    const col = slot.flash > 0 ? [1.0, 1.0, 1.0] : rar.rgb;
    const aura = rar.aura || rar.rgb;
    const postCol = rar.darkCore ? [0.92, 0.96, 1.0] : rar.glowEffect ? aura : [0.72, 0.78, 0.84];
    const postEm = rar.glowEffect ? 1.45 : 0.25;

    // Right-side metallic gate posts + translucent glowing energy curtain
    renderer.pushMesh('gate_post', this.x1, this.y, 0, 12, 84, 12, 0, postCol[0], postCol[1], postCol[2], a, postEm);
    renderer.pushMesh('gate_post', this.x2, this.y, 0, 12, 84, 12, 0, postCol[0], postCol[1], postCol[2], a, postEm);

    if (renderer.pushGate) {
      const opacity = rar.darkCore ? 0.95 : 0.86;
      renderer.pushGate(this.x1, this.x2, this.y, 0, 78, col[0], col[1], col[2], opacity * a);
    }

    // Pulsing glowing aura for Fabled (red), Cosmic (purple), and Singularity (black core + silver glow)
    if (rar.glowEffect) {
      const pulse = 0.72 + 0.28 * Math.sin(t * 6.5 + this.y * 0.02);
      const glowA = (rar.darkCore ? 0.92 : 0.78) * pulse * a;
      renderer.pushGlow(this.x1, this.y, 52, 42 * pulse, aura[0], aura[1], aura[2], glowA);
      renderer.pushGlow(this.x2, this.y, 52, 42 * pulse, aura[0], aura[1], aura[2], glowA);
      renderer.pushGlow(this.cx, this.y, 32, 68 * pulse, aura[0], aura[1], aura[2], glowA * 0.85);
      renderer.pushRing(this.cx, this.y, 92 + Math.sin(t * 5) * 8, aura[0], aura[1], aura[2], 0.55 * a);
    }

    // Display the unique 3D weapon model directly on weapon gates with a rarity-colored halo
    if (wObj) {
      const bob = Math.sin(t * 3.8 + this.y * 0.01) * 5;
      renderer.pushMesh(
        `wep_${wObj.id}`,
        this.cx, this.y, 74 + bob,
        66, 66, 66,
        Math.sin(t * 1.8) * 0.35,
        1.0, 1.0, 1.0, a, slot.flash > 0 ? 2.2 : rar.glowEffect ? 0.85 : 0.45
      );
      const haloSize = rar.glowEffect ? 62 : 46;
      renderer.pushGlow(this.cx, this.y, 92 + bob, haloSize, aura[0], aura[1], aura[2], (rar.glowEffect ? 0.88 : 0.62) * a);
    }
  }
}

// ============================================================================
// Barrel (Right-Side Ramp Weapon Reward) & Pickup
// ============================================================================
export class Barrel {
  constructor(x, y, hp = 60, weaponId = 'rifle', rar = 0) {
    this.x = x;
    this.y = y;
    this.hp = hp;
    this.maxHp = hp;
    this.weaponId = weaponId;
    this.rar = rar;
    this.flash = 0;
    this.roll = Math.random() * Math.PI * 2;
  }
  update(dt) {
    this.y += 66 * dt;
    this.roll += 4.2 * dt;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);
    return this.y < VIEW_H + 60 && this.hp > 0;
  }
  claimWeapon(game) {
    const w = WEAPON_MAP[this.weaponId] || WEAPONS[0];
    const rarObj = RARITIES[clamp(this.rar, 0, RARITIES.length - 1)];
    if (game.weaponId === this.weaponId) {
      game.weaponMk += 1;
      game.weaponRar = Math.max(game.weaponRar, this.rar);
      return { title: `${w.name.toUpperCase()} +1 MK`, color: rarObj.color };
    }
    game.weaponId = this.weaponId;
    game.weaponRar = Math.max(game.weaponRar, this.rar);
    return { title: `${rarObj.name.toUpperCase()} ${w.name.toUpperCase()}`, color: w.color };
  }
  draw(renderer) {
    const a = fogAlpha(this.y);
    if (a <= 0.02) return;
    const em = this.flash > 0 ? 2.4 : 0.25;
    const surfH = renderer.getSurfaceHeight ? renderer.getSurfaceHeight(this.x, this.y) : 0;
    const barrelScale = 78;
    const radius = barrelScale * 0.48;
    const w = WEAPON_MAP[this.weaponId] || WEAPONS[0];

    // Horizontal rolling wooden barrel flush on the ramp/bridge surface
    renderer.pushMesh(
      'barrel',
      this.x, this.y, surfH + radius,
      barrelScale, barrelScale, barrelScale,
      0, 1.0, 1.0, 1.0, a, em,
      this.roll, 0
    );

    // Upright weapon launcher mounted on top of the barrel (tinted to the weapon's color)
    renderer.pushMesh(
      'launcher',
      this.x, this.y, surfH + radius * 1.92,
      64, 64, 64,
      0, w.rgb[0], w.rgb[1], w.rgb[2], a, em * 0.7,
      0, 0
    );

    // Golden fire glow behind/around the barrel top (matches reference flame aura)
    renderer.pushGlow(this.x, this.y - 6, surfH + radius * 1.7, 58, 1.0, 0.72, 0.16, 0.78 * a);
  }
}

export class Pickup {
  constructor(x, y, kind, val = 1, pwIdx = 0) {
    this.x = x;
    this.y = y;
    this.kind = kind; // 'coin' | 'power'
    this.val = val;
    this.pwIdx = pwIdx;
    this.life = 14;
    this.age = 0;
  }
  update(dt, game) {
    this.life -= dt;
    this.age += dt;
    if (this.life <= 0) return false;
    const sq = game.squad;
    const dx = sq.x - this.x;
    const dy = sq.y - this.y;
    const d2 = dx * dx + dy * dy;

    // Snappy 0.10s drop pop, then all coins & powerups zip rapidly into the squad
    if (this.age > 0.10 || this.kind === 'power' || d2 < 200 * 200) {
      const d = Math.sqrt(d2) || 1;
      const spd = this.kind === 'power' ? 1350 : Math.min(1650, 850 + this.age * 1100);
      this.x += (dx / d) * spd * dt;
      this.y += (dy / d) * spd * dt;
    } else {
      this.y += 20 * dt;
    }

    if (d2 < 1024) {
      game.collectPickup(this);
      return false;
    }
    return this.y < VIEW_H + 60;
  }
  draw(renderer, game) {
    const a = fogAlpha(this.y);
    if (a <= 0.02) return;
    if (this.kind === 'coin') {
      renderer.pushMesh('diamond', this.x, this.y, 8 + Math.sin(game.time * 6 + this.x) * 3, 10, 14, 10, game.time * 4, 1.0, 0.84, 0.2, a, 1.3);
    } else {
      const pw = POWERUPS[this.pwIdx];
      renderer.pushMesh('diamond', this.x, this.y, 12 + Math.sin(game.time * 5) * 4, 18, 24, 18, game.time * 3, pw.rgb[0], pw.rgb[1], pw.rgb[2], a, 1.9);
      renderer.pushGlow(this.x, this.y, 20, 26, pw.rgb[0], pw.rgb[1], pw.rgb[2], 0.55 * a);
    }
  }
}
