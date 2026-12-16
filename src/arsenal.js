import { activeMod, beamPower } from './mods.js';
import { laneAt, laneBounds, gateLane, canHit } from './lanes.js';
import { DIVIDER_Y_MAX, W, VIEW_H, SPAWN_FAR, clamp } from './utils.js';
import { TIERS } from './data.js';

export const panAt = x => clamp((x / W - .5) * 1.72, -.88, .88);
export const depthAt = (g, y) => clamp((g.squad.y - y) / 1200, 0, 1);

export function resetWeapon(g) {
  g.audio.stopWeapon?.();
  g.squad.fireCd = 0;
  g.trigger = {
    id: g.weaponId, lane: laneAt(g,g.squad.x), pending: [], angle: null,
    roll: 0, spin: activeMod(g)?.id==='gyro'?.36:0, focus: 0, charging: false, chargeTime: 0, cycle: 1, gap: 0,
    firing: false, part: 0, pulse: 0, power: 1, lastDash: false, proc: 1,
    kickTime:1,kick:0,kickX:0,
  };
  return g.trigger;
}

// Authoritative timings for simulation, sound, recoil, the meter and DPS.
// Extra rate above the animation budget goes into the current discharge.
// Keep the game's existing square-root scaling above 5x base rate.
export function cadence(g, w, prof, sustained=false) {
  const t = g.trigger?.id === w.id ? g.trigger : null;
  const rapid = sustained ? 1 : (g.powers.rapid > 0 ? 2 : 1) * (g.overdrive > 0 ? 2.2 : 1);
  const mod=activeMod(g);
  const raw = w.rate * (mod?.rate||1) * prof.effRof * (g.weaponRar >= 3 ? 1.2 : 1) * rapid;
  const cap = w.rate * 5;
  let effective = Math.min(raw, cap);
  const spin = sustained ? 1 : t?.spin||0;
  if (w.id === 'machinegun') effective *= 1 + (mod?.ramp||1.06) * spin;
  let frequency = effective;
  let count = 1, gap = 0, power = 1;
  if (w.id === 'rifle') {
    count = mod?.parts?.length||3;
    frequency = Math.min(6.6, effective);
    gap = Math.min(mod?.gap||.072, (count===4?.185:.201) / frequency);
  } else if (w.id === 'machinegun') {
    frequency = Math.min(19, effective);
    if(mod?.id==='furnace')power=.7+.53*spin;
  } else if (w.id === 'shotgun') {
    frequency = Math.min(3.65,effective);
  } else if (w.id === 'sniper') {
    frequency = Math.min(2.88,effective);
  } else if (w.id === 'rocket') {
    frequency = Math.min(2.58,effective);
    count = mod?.count||2;
    gap = count===1?0:Math.min(mod?.gap||.163, .26 / frequency);
  } else if (w.id === 'laser') {
    // Beam damage is integrated in short intervals, with no travelling bolt.
    frequency = clamp(effective * 1.45, 8, 14);
    power = beamPower(mod,sustained?1:t?.focus||0);
    if(mod?.id==='fork')power/=3;
  }
  const cycle = 1 / Math.max(.2, frequency);
  power *= mod?.power||1;
  if (mod?.id==='lance')power*=w.pellets+(g.weaponRar>=3?2:0);
  return { cycle, count, gap, frequency, power, effective, mod,
    damageScale: Math.sqrt(Math.max(1, raw / cap)) * effective * cycle * power };
}

export function tickWeapon(g, dt) {
  const s = g.squad, id = g.weaponId;
  const t = g.trigger?.id === id ? g.trigger : resetWeapon(g);
  const mod=activeMod(g);
  const lane=laneAt(g,s.x), belt=gateLane(g,lane);
  // Manual aim may shoot down an empty lane, including at the separator.
  const target = g.autoAim===false || g.manualStick ? (g.enemies.length || g.gates.length || g.boss || g.barrels.length) : belt ? (g.gates.some(a=>!a.slot.claimed && a.y<s.y+40) ||
    g.boss?.y>DIVIDER_Y_MAX || g.enemies.some(e=>e.y>DIVIDER_Y_MAX)) :
    ((g.run?.split ? g.enemies.some(e=>canHit(g,lane,e)) : g.enemies.length) || g.boss || g.barrels.length);
  const firing = !(g.drawTime>0) && !!target;
  const angle = Math.atan2(g.aim.y - s.y, g.aim.x - s.x);
  const turn = t.angle == null ? 0 : Math.max(0,Math.abs(Math.atan2(Math.sin(angle - t.angle), Math.cos(angle - t.angle))) - dt * .18);
  const dash = s.dashTimer > 0;
  if (t.lane !== lane || (dash && !t.lastDash)) {
    t.spin *= mod?.id==='gyro'?.91:.18;
    t.focus = 0;
  }
  t.angle = angle;
  t.lane = lane;
  t.firing = firing;
  t.lastDash = dash;
  t.pulse = Math.max(0, t.pulse - dt);
  if (id === 'machinegun') {
    const change = firing && !dash ? mod?.spin||.693 : mod?.id==='gyro'?-.27:-1.29;
    t.spin=clamp(t.spin+dt*change,0,1);
  }
  if (id === 'laser') {
    const iris=mod?.id==='iris';
    t.focus=mod?.id==='fork'?1:clamp(t.focus+dt*(firing&&!dash?(iris?.405:.79):-2)-turn*(iris?.85:.47),0,1);
  }
  if (g.quickdraw>0) {
    if(id==='machinegun')t.spin=1;
    if(id==='laser')t.focus=1;
  }
  t.roll = (t.roll + dt * (id === 'laser' ? 4 * t.focus : 26 * t.spin)) % (Math.PI * 2);
  g.audio.drive?.(id, firing, id === 'laser' ? t.focus : t.spin, panAt(s.x), g.overdrive > 0, mod);

  // Follow-through is intentional. The squad can move and retarget while
  // finishing a burst. A kit change always clears the old trigger queue.
  let remaining = dt;
  while (t.pending.length && (t.pending[0].due -= remaining) <= 0) {
    const next = t.pending.shift();
    g._emitVolley(next.shot, next.part);
    remaining = Math.max(0, -next.due);
  }
  s.fireCd = Math.max(-.034, s.fireCd - dt);
  if (!firing) {
    if (t.charging) {
      t.charging = false;
      s.fireCd = 0;
      g.audio.stopWeapon?.();
    }
    return;
  }
  const charge=mod?.charge||.244;
  if (id === 'sniper' && !t.charging && !(g.quickdraw>0 && t.chargeTime===0) && s.fireCd <= Math.min(charge+.008, t.cycle * .43)) {
    // The first shot must also wind up. Subsequent charges fit into recovery.
    if (s.fireCd <= 0) s.fireCd = charge;
    t.chargeTime = s.fireCd;
    t.charging = true;
    g.audio.charge?.(s.fireCd, panAt(s.x),mod);
  }
  if (s.fireCd <= 0) {
    if(id==='sniper' && !t.chargeTime)t.chargeTime=charge;
    t.charging = false;
    g.fireVolley();
  }
}

// A single camera impulse for the whole squad. The quick attack and
// damped return are sampled in seconds, including at 30 Hz on touchscreens.
const impulses = {rifle:1.35, machinegun:.78, shotgun:7.6, sniper:10, rocket:4.3, laser:0};
export function recoil(g,shot,boosted,part) {
  if(g.reducedMotion)return;
  const t=g.trigger;
  t.kickTime=g.time;
  t.kick=impulses[t.id] * (boosted?1.57:1) / (shot.mod?.pitch||1);
  t.kickX= t.id==='rocket' ? (part%2?-.92:.92) :
    t.id==='machinegun' ? (g.volleyCount%2?1.3:-1.3) : Math.cos(t.angle||-Math.PI/2);
}

export function recoilOffset(g) {
  const t=g.trigger;
  if(!t?.kick || g.reducedMotion)return 0;
  const age=g.time-t.kickTime;
  if(age<0||age>.32)return 0;
  const hz=t.id==='sniper'?29:t.id==='shotgun'?33:t.id==='rocket'?39:55;
  return t.kick*Math.exp(-hz*.59*age)*Math.sin(.94+hz*age);
}

export function meterState(g) {
  const t = g.trigger;
  if (!t || t.id !== g.weaponId) return { value: 0, label: 'Ready' };
  if (g.quickdraw>0) return {value:g.quickdraw/g.drawDuration,label:'Quickdraw'};
  const mod=activeMod(g);
  const recovery = 1 - clamp(g.squad.fireCd / t.cycle, 0, 1);
  switch (t.id) {
    case 'machinegun': return { value: t.spin, label: t.spin >= .99 ? 'Full spin' : 'Spin ' + Math.round(t.spin * 100) + '%' };
    case 'sniper': return { value: t.charging ? 1 - g.squad.fireCd / t.chargeTime : recovery, label: t.charging ? 'Charging' : 'Capacitor' };
    case 'rocket': return { value: recovery, label: mod?.count===1?'Meteor':t.pending.length||t.pulse ? 'Salvo '+(t.part+1)+' / '+(mod?.count||2) : 'Cycling' };
    case 'laser': return { value: t.focus, label: mod?.id==='fork'?'Triple beam':'Focus ' + beamPower(mod,t.focus).toFixed(1) + '×' };
    case 'shotgun': {
      const near = Math.hypot(g.aim.x - g.squad.x, g.aim.y - g.squad.y) < 255;
      return { value: recovery, label: mod?.id==='lance'?'Heavy bolt':near && t.firing ? mod?.id==='quake'?'Close +120%':'Close +65%' : 'Scatter' };
    }
    default: return { value: t.pending.length ? (t.part + 1) / (mod?.parts?.length||3) : recovery,
      label: t.part >= (mod?.id==='double'?1:2) && t.pulse ? 'Crit pulse' : mod?.id==='double'?'Twin pulse':mod?.id==='echo'?'Four pulses':'Triple pulse' };
  }
}

// Shared pose for a figure, its hand-held model and its actual emitter.
// In world coordinates forward is -Y, height is a separate coordinate.
export function emitter(g, f, i, moving) {
  const s = g.squad;
  const scale = TIERS[f.tier].scale;
  const x = s.x + f.ox, y = s.y + f.oy;
  const angle = -Math.atan2(g.aim.x - x, y - g.aim.y);
  const dx = -Math.sin(angle), dy = -Math.cos(angle);
  const kick = (f.recoil || 0) * 7.3;
  const handX = x - dy * 10.7 * scale + dx * (9.2 * scale - kick);
  const handY = y + dx * 10.7 * scale + dy * (9.2 * scale - kick);
  const bob = moving ? Math.abs(Math.sin(g.time * 14 + i * .7)) * 4.5 : Math.sin(g.time * 3 + i);
  const size = ({ rifle: 27, machinegun: 31, shotgun: 32, sniper: 34, rocket: 30, laser: 31 })[g.weaponId] * scale;
  const tip = g.weaponId === 'sniper' ? 1 : g.weaponId === 'rocket' ? .717 : .80;
  const h = bob + 20 * scale;
  return { x, y, angle, dx, dy, bob, h, handX, handY, size,
    tipX: handX + dx * size * tip, tipY: handY + dy * size * tip };
}

// Clip a ray to its corridor *before* collecting contacts. Path distance
// orders the actual targets, including pylons, gates and breached enemies.
export function rayContacts(g, b, guide = false) {
  const bounds=laneBounds(g,b.lane), x=b.x, y=b.y;
  const speed = Math.hypot(b.vx, b.vy) || 1;
  const dx = b.vx / speed, dy = b.vy / speed;
  let length = 2010;
  if (dy < 0) length = Math.min(length, (SPAWN_FAR - y) / dy);
  if (dy > 0) length = Math.min(length, (VIEW_H + 40 - y) / dy);
  if (dx < 0) length = Math.min(length, (8 - x) / dx);
  if (dx > 0) length = Math.min(length, (W - 8 - x) / dx);
  if ((dx>0 && bounds.max<W) || (dx<0 && bounds.min>0)) {
    const wall = dx>0 ? bounds.max : bounds.min;
    const cross = Math.max(0, (wall - x) / dx);
    const approach = y <= DIVIDER_Y_MAX ? 0 : dy < 0 ? (DIVIDER_Y_MAX - y) / dy : Infinity;
    if (y + cross * dy <= DIVIDER_Y_MAX || dy < 0) length = Math.min(length, Math.max(cross, approach));
  }
  if (guide) return { x, y, dx, dy, length };
  const hits = [];
  function add(target, radius, kind) {
    const tx = target.x - x, ty = target.y - y;
    const d = tx * dx + ty * dy, side = dx * ty - dy * tx;
    if (d < -radius || d > length + radius || Math.abs(side) > radius) return;
    hits.push({ d: clamp(d, 0, length), target, kind });
  }
  if (bounds.gates) {
    for (const gp of g.gates) {
      if (gp.slot.claimed) continue;
      const d = (gp.y - y) / (dy || 1);
      if (d >= -20 && d <= length && x + dx * d >= gp.x1 - 8 && x + dx * d <= gp.x2 + 8)
        hits.push({ d: Math.max(0, d), target: gp, kind: 'gate' });
    }
  }
  if (g.boss && (!bounds.gates || g.boss.y > DIVIDER_Y_MAX)) {
    for (const py of g.boss.pylons) if (py.hp > 0) add(py, 26, 'pylon');
    add(g.boss, g.boss.radius + 10, 'boss');
  }
  const pad = (b.weaponId === 'sniper' ? 7 : 10) + b.width * 2;
  for (const e of g.enemies) {
    if (e.entering || e.hp <= 0 || !canHit(g,b.lane,e)) continue;
    add(e, e.radius + pad, 'enemy');
  }
  hits.sort((a, b) => a.d - b.d);
  return { x, y, dx, dy, length, hits };
}

// The pilot line, stream and impact are all based on the same aim and
// emitter. A sustained beam follows moving hands between simulation ticks.
export function drawCharge(g, r) {
  const t = g.trigger;
  if (!t?.charging || !g.squad.figures.length || !r.energy) return;
  const s = g.squad;
  const scale = 1 - clamp(s.fireCd / t.chargeTime, 0, 1);
  const origin = emitter(g, s.figures[0], 0, Math.hypot(s.vx, s.vy) > 15);
  const lane=laneAt(g,s.x);
  const {muzzleMin,muzzleMax}=laneBounds(g,lane);
  const x=clamp(origin.tipX,muzzleMin,muzzleMax);
  const y=origin.tipY;
  const vx=(g.aim.y<=DIVIDER_Y_MAX ? clamp(g.aim.x,muzzleMin+8,muzzleMax-8) : g.aim.x)-x;
  const guide=rayContacts(g,{ x,y,vx,vy:g.aim.y-y,lane },true);
  r.energy.add(6,x,y,origin.h,x+guide.dx*guide.length,y+guide.dy*guide.length,24,5,.38+scale*.55,scale);
  for(let i = 0; i < 6; i++) {
    const a = i*Math.PI/3 + scale*2.1;
    const d = (1-scale)*38+6;
    r.pushGlow(x+Math.cos(a)*d,y+Math.sin(a)*d,origin.h+Math.sin(a)*d*.5,4+scale*2,.69,.18,1,.75);
  }
}

export function drawRay(g, r, bm, age) {
  const laser = bm.kind === 'laser';
  let x = bm.x, y = bm.y, h = bm.h;
  const endX = x + bm.dx * bm.len, endY = y + bm.dy * bm.len;
  const t = g.trigger;
  if (laser && g.squad.figures[bm.fi] && t?.firing && t.id === 'laser') {
    const pose = emitter(g,g.squad.figures[bm.fi],bm.fi,Math.hypot(g.squad.vx,g.squad.vy)>15);
    x = pose.tipX;
    y = pose.tipY;
    h = pose.h;
  }
  const intensity = laser ? Math.min(1, age*3.4) : age**1.26;
  const level = (bm.main ? .87 : .48) * intensity;
  const focus = t?.focus || 0;
  r.energy.add(laser?4:3,x,y,h,endX,endY,22,bm.width*(laser?1.72:1.91),level,focus,bm.fi);
  if (bm.struck && bm.len < 1320) {
    r.pushGlow(endX,endY,23,17+focus*14,...bm.rgb,.72*intensity);
  }
  if (!laser && bm.main && bm.len > 100) {
    for(let i=1;i<=bm.rings;i++){
      const d=bm.len*i/(bm.rings+1);
      r.pushGlow(bm.x+bm.dx*d,bm.y+bm.dy*d,21,10+age*7,.67,.06,1,intensity*.57);
    }
  }
}

export function drawRound(r, b, dx, dy) {
  const type = b.weaponId;
  const laser = type === 'laser', rail = type === 'sniper';
  const factor = Math.min(1.63, Math.sqrt(b.width));
  const h = 19 + (b.h - 19) * Math.max(0,1-b.age*3);
  let kind, span, size;
  if (type === 'rocket' || b.homing) {
    kind = 5;
    span = 85;
    size = 10;
    const s = b.homing ? 10 : clamp(14 * factor,13,22);
    r.pushMesh('proj_rocket', b.x, b.y, h, s,s,s,Math.atan2(b.vx,b.vy),1,1,1,1,.65);
    r.pushGlow(b.x - dx * 10,b.y - dy * 10,h,15,1,.075,.03,.72);
  } else if (type === 'machinegun') {
    kind = 1;
    span = 78;
    size = 4.85;
  } else if (type === 'shotgun') {
    kind = 2;
    span = b.tuning==='lance'?103:34;
    size = b.tuning==='lance'?11:6.4;
  } else {
    kind = laser ? 4 : rail ? 3 : 0;
    span = b.boosted ? 91 : 62;
    size = b.boosted ? 9.75 : 7.1;
  }
  span = Math.min(span * Math.min(b.len, 1.43), b.age*Math.hypot(b.vx,b.vy)+12);
  if (r.energy) {
    r.energy.add(kind,b.x-dx*span,b.y-dy*span,h,b.x,b.y,h,size*factor,b.boosted?1:.88,Number(b.boosted),b.originX);
  } else r.pushStreak(b.x,b.y,h,dx,dy,0,size,span*.5,...b.rgb,1);
}
