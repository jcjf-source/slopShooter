import { Enemy, GatePair } from './entities.js';
import { WEAPON_MAP } from './data.js';
import { steerX, TWIN } from './lanes.js';
import { clamp } from './utils.js';

// The range reuses the squad, collision, weapon, effects and rendering paths.
// It has no wave director, combat rewards, game over, career stats or save.
export const TARGETS = [
  { name: 'Swarm', kind: 'runner', rows: 9, cols: 10, step: 33, hp: 44, speed: 59 },
  { name: 'Armour', kind: 'tank', rows: 3, cols: 4, step: 68, hp: 1480, speed: 18 },
  { name: 'Shields', kind: 'shooter', rows: 4, cols: 6, step: 51, hp: 324, speed: 24 },
  { name: 'Column', kind: 'zombie', rows: 14, cols: 1, step: 51, hp: 396, speed: 32 },
  { name: 'Siege', kind: 'colossus', rows: 1, cols: 1, step: 0, hp: 38000, speed: 0 },
  { name: 'Twin rifts', kind: 'runner', rows: 8, cols: 5, step: 32, hp: 126, speed: 50, split: true },
];
export const GRADES = [0, 2, 3, 5, 8];
export const SQUADS = [8, 1, 48];

export class RangeSession {
  constructor(id, returnPage = '', twin = false) {
    this.id = id;
    this.returnPage = returnPage;
    this.variant = 0;
    this.target = twin ? TARGETS.findIndex(t => t.split) : 0;
    this.grade = 0;
    this.size = 0;
    this.distance = 1;
    this.solo = false;
  }

  setup(g) {
    if (!Object.hasOwn(WEAPON_MAP,this.id)) this.id = 'rifle';
    const old = g.range ? g.squad : null;
    g.audio.stopWeapon?.();
    g._resetRuntime(this);
    const { rows, cols, step, split = false } = TARGETS[this.target];
    g.run.split = split;
    if (split) g.renderer.setSplit?.(true);
    g.state = 'playing';
    g.phase = 'range';
    g.weaponRar = GRADES[this.grade];
    g.squad.count = SQUADS[this.size];
    g.squad.sync(true);
    const x = old?.x ?? (split ? TWIN.left.centre : 190);
    g.squad.y = old?.y ?? 732;
    g.squad.x = steerX(g, x, x, g.squad.y);
    g.aim.x = 191;
    g.aim.y = 251;
    g.odCharge = 100;
    this.damage = 0;
    this.buckets = [];
    this.rolling = 0;
    this.dps = 0;
    this.next = .1;
    this.elapsed = 0;
    this.targets = [];
    this.front = this.distance ? 320 : split ? 454 : 564;
    const banks = split ? [TWIN.left.centre, TWIN.right.centre] : [190];
    for (const centre of banks) for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      this.targets.push({
        x: centre + (j - (cols-1)*.5) * step * (this.target === 0 ? .951 : 1),
        y: this.front - i*step, phase: i*.374 + j*1.72, enemy: null,
      });
    }
    const gate = new GatePair(1,g,0,258,[],false);
    gate.slot.getLabel = () => 'TEST GATE';
    gate.slot.chargeReq = 680;
    g.gates.push(gate);
    this.tick(g,0);
    g._updateCamera();
    g.ui.syncOverlays();
  }

  choose(g, item) {
    if (item === 'target') this.target = (this.target + 1) % TARGETS.length;
    else if (item === 'grade') this.grade = (this.grade + 1) % GRADES.length;
    else if (item === 'size') this.size = (this.size + 1) % SQUADS.length;
    else if (item === 'distance') this.distance ^= 1;
    else if (item === 'mod') this.variant=(this.variant+1)%3;
    else if (Object.hasOwn(WEAPON_MAP,item)) {
      if(this.id!==item)this.variant=0;
      this.id=item;
    }
    else return;
    this.setup(g);
  }

  tick(g, dt) {
    this.elapsed += dt;
    g.run.time = this.elapsed;
    g.run.fireTrail = Math.max(0, g.run.fireTrail-dt);
    if (g.overdrive <= 0) g.odCharge = Math.min(100,g.odCharge+dt*44);
    const slot = g.gates[0].slot;
    slot.flash = Math.max(0,slot.flash-dt);
    if (slot.tier > 5) {
      slot.tier = slot.charge = 0;
      slot.rar = slot.baseRar;
      slot.chargeReq = 680;
    }
    // Four-second rolling actual damage, counting health removed, including
    // burn and splash. No credit for overkill or shooting the practice gate.
    if (this.elapsed >= this.next) {
      this.next += .1;
      this.rolling += this.damage;
      this.buckets.push(this.damage);
      if (this.buckets.length > 40) this.rolling -= this.buckets.shift();
      this.dps = Math.round(this.rolling / Math.max(1,this.buckets.length * .1));
      this.damage = 0;
    }
    const def = TARGETS[this.target];
    for (const point of this.targets) {
      let e = point.enemy;
      if (e && e.hp <= 0) {
        point.wait = def.cols === 1 ? .17 : .54;
        point.enemy = e = null;
      }
      if (point.wait > 0) { point.wait -= dt; continue; }
      if (!e) {
        e = new Enemy(def.kind,point.x,point.y,g.diff);
        e.entering = false;
        e.hp = e.maxHp = def.hp;
        e.phase = point.phase;
        point.enemy = e;
        g.enemies.push(e);
      }
      e.flash = Math.max(0,e.flash-dt);
      e.slow = Math.max(0,e.slow-dt);
      if (e.burn > 0) {
        e.burn -= dt;
        g._damageEnemy(e,e.burnDmg*dt,0,true);
        if (e.burn <= 0) e.burnDmg = e.burnStacks = 0;
      }
      const sway = this.target === 2 ? 21 : this.target === 4 ? 71 : this.target === 3 ? 0 : 6;
      point.y += def.speed * dt * (e.slow ? .46 : 1);
      if (point.y > this.front + def.step) point.y -= def.step*def.rows;
      const x = point.x + Math.sin(this.elapsed*1.84+point.phase)*sway;
      e.x += (x-e.x)*clamp(dt*13,0,1);
      e.y = Math.abs(e.y-point.y)>95 ? point.y : e.y + (point.y-e.y)*clamp(dt*9,0,1);
    }
  }
}
