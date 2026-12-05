import * as THREE from 'three';

// Stylized multi-part procedural 3D meshes with vertex colors for metallic trim,
// dark visors, shields, and weapons. Normalized to [0..1] height (origin at feet y=0).
// Any mesh kind can also be hot-swapped at runtime with a .glb via renderer.registerModel().

function bakePart(geom, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], color = [1, 1, 1] } = {}) {
  const g = geom.index ? geom.toNonIndexed() : geom.clone();
  const mat = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
  mat.compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    q,
    new THREE.Vector3(scale[0], scale[1], scale[2])
  );
  g.applyMatrix4(mat);
  g.computeVertexNormals();

  const count = g.attributes.position.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = color[0];
    cols[i * 3 + 1] = color[1];
    cols[i * 3 + 2] = color[2];
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return g;
}

function mergeParts(parts) {
  let totalVerts = 0;
  for (const p of parts) totalVerts += p.attributes.position.count;

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const p of parts) {
    const c = p.attributes.position.count;
    pos.set(p.attributes.position.array, offset * 3);
    norm.set(p.attributes.normal.array, offset * 3);
    col.set(p.attributes.color.array, offset * 3);
    uv.set(p.attributes.uv.array, offset * 2);
    offset += c;
    p.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

// ============================================================================
// 1. Player Armored Trooper (faces -Z toward incoming horde)
// ============================================================================
export function buildTrooperGeometry() {
  const parts = [];
  const armor = [1.0, 1.0, 1.0];
  const trim = [0.76, 0.84, 0.94];
  const dark = [0.22, 0.25, 0.30];
  const gun = [0.32, 0.36, 0.42];
  const muzzle = [0.75, 0.85, 0.95];

  // Boots & armored legs
  parts.push(bakePart(new THREE.CylinderGeometry(0.11, 0.13, 0.38, 8), { pos: [-0.16, 0.19, 0.02], color: dark }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.11, 0.13, 0.38, 8), { pos: [0.16, 0.19, -0.02], color: dark }));

  // Armored chest & backpack
  parts.push(bakePart(new THREE.CylinderGeometry(0.27, 0.22, 0.38, 10), { pos: [0, 0.54, 0], scale: [1.15, 1, 0.82], color: armor }));
  parts.push(bakePart(new THREE.BoxGeometry(0.32, 0.28, 0.16), { pos: [0, 0.56, 0.20], color: trim }));

  // Rounded shoulder pauldrons
  parts.push(bakePart(new THREE.SphereGeometry(0.16, 10, 8), { pos: [-0.33, 0.65, 0], scale: [1.0, 0.9, 1.0], color: armor }));
  parts.push(bakePart(new THREE.SphereGeometry(0.16, 10, 8), { pos: [0.33, 0.65, 0], scale: [1.0, 0.9, 1.0], color: armor }));

  // Domed helmet + dark visor (weapon is rendered dynamically in right hand via wep_<id>)
  parts.push(bakePart(new THREE.SphereGeometry(0.21, 12, 10), { pos: [0, 0.87, 0], scale: [0.96, 0.92, 1.02], color: armor }));
  parts.push(bakePart(new THREE.BoxGeometry(0.28, 0.09, 0.14), { pos: [0, 0.86, -0.15], color: dark }));

  return mergeParts(parts);
}

// ============================================================================
// 2. Enemy Armored Shield Knight (faces +Z toward player)
// ============================================================================
export function buildKnightGeometry() {
  const parts = [];
  const armor = [1.0, 1.0, 1.0];
  const shieldCol = [0.92, 0.92, 0.92];
  const shieldRim = [0.58, 0.54, 0.54];
  const dark = [0.24, 0.20, 0.22];
  const steel = [0.78, 0.80, 0.84];

  // Legs (slight marching stance — low-poly optimized for 500+ instanced horde)
  parts.push(bakePart(new THREE.CylinderGeometry(0.10, 0.12, 0.36, 5), { pos: [-0.14, 0.18, 0.06], rot: [0.18, 0, 0], color: dark }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.10, 0.12, 0.36, 5), { pos: [0.14, 0.18, -0.06], rot: [-0.18, 0, 0], color: dark }));

  // Armored torso + waist skirt
  parts.push(bakePart(new THREE.CylinderGeometry(0.24, 0.20, 0.38, 6), { pos: [0, 0.52, 0], scale: [1.1, 1, 0.82], color: armor }));
  parts.push(bakePart(new THREE.ConeGeometry(0.24, 0.20, 6), { pos: [0, 0.36, 0], color: dark }));

  // Rounded pauldrons
  parts.push(bakePart(new THREE.SphereGeometry(0.15, 6, 5), { pos: [-0.30, 0.63, 0], color: armor }));
  parts.push(bakePart(new THREE.SphereGeometry(0.15, 6, 5), { pos: [0.30, 0.63, 0], color: armor }));

  // Medieval rounded helmet + face guard + brim
  parts.push(bakePart(new THREE.SphereGeometry(0.20, 7, 5), { pos: [0, 0.85, 0], scale: [0.95, 0.98, 1.0], color: armor }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.22, 0.25, 0.07, 7), { pos: [0, 0.80, 0], color: shieldRim }));
  parts.push(bakePart(new THREE.BoxGeometry(0.22, 0.12, 0.12), { pos: [0, 0.78, 0.14], color: dark }));

  // Large curved kite shield held in front-right (+Z)
  parts.push(bakePart(new THREE.BoxGeometry(0.42, 0.50, 0.08), { pos: [0.24, 0.48, 0.26], rot: [0.06, -0.32, 0], color: shieldCol }));
  parts.push(bakePart(new THREE.ConeGeometry(0.23, 0.22, 4), { pos: [0.24, 0.18, 0.27], rot: [Math.PI, -0.32 + Math.PI * 0.25, 0], scale: [1.1, 1, 0.35], color: shieldRim }));

  // Sword held in left hand
  parts.push(bakePart(new THREE.BoxGeometry(0.06, 0.48, 0.10), { pos: [-0.34, 0.54, 0.18], rot: [0.55, 0, 0.15], color: steel }));

  return mergeParts(parts);
}

// ============================================================================
// 3. Giant Shield Boss Knight (matches the huge red knight in reference)
// ============================================================================
export function buildBossKnightGeometry() {
  const parts = [];
  const armor = [1.0, 1.0, 1.0];
  const shieldCol = [0.95, 0.90, 0.90];
  const trim = [0.64, 0.58, 0.58];
  const dark = [0.18, 0.16, 0.18];
  const steel = [0.85, 0.88, 0.92];

  // Heavy greaves / legs
  parts.push(bakePart(new THREE.CylinderGeometry(0.14, 0.16, 0.38, 10), { pos: [-0.18, 0.19, 0.08], rot: [0.15, 0, 0], color: dark }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.14, 0.16, 0.38, 10), { pos: [0.18, 0.19, -0.06], rot: [-0.15, 0, 0], color: dark }));

  // Massive broad breastplate + tassets
  parts.push(bakePart(new THREE.CylinderGeometry(0.32, 0.24, 0.42, 10), { pos: [0, 0.56, 0], scale: [1.22, 1, 0.88], color: armor }));
  parts.push(bakePart(new THREE.ConeGeometry(0.30, 0.24, 10), { pos: [0, 0.36, 0], color: armor }));

  // Oversized rounded shoulder pauldrons
  parts.push(bakePart(new THREE.SphereGeometry(0.22, 12, 10), { pos: [-0.42, 0.68, 0.02], scale: [1.05, 0.95, 1.05], color: armor }));
  parts.push(bakePart(new THREE.SphereGeometry(0.22, 12, 10), { pos: [0.42, 0.68, 0.02], scale: [1.05, 0.95, 1.05], color: armor }));

  // Left arm + heavy war-axe/blade
  parts.push(bakePart(new THREE.CylinderGeometry(0.10, 0.09, 0.34, 8), { pos: [-0.46, 0.46, 0.14], rot: [0.45, 0, 0.2], color: armor }));
  parts.push(bakePart(new THREE.BoxGeometry(0.08, 0.56, 0.14), { pos: [-0.52, 0.36, 0.34], rot: [0.9, 0, 0.12], color: steel }));

  // Heavy dome helmet with brim & crest
  parts.push(bakePart(new THREE.SphereGeometry(0.22, 12, 10), { pos: [0, 0.88, 0.02], scale: [0.98, 1.02, 1.02], color: armor }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.24, 0.28, 0.07, 12), { pos: [0, 0.83, 0.02], color: trim }));
  parts.push(bakePart(new THREE.BoxGeometry(0.22, 0.13, 0.14), { pos: [0, 0.80, 0.18], color: dark }));
  parts.push(bakePart(new THREE.BoxGeometry(0.06, 0.16, 0.34), { pos: [0, 1.02, 0], color: trim }));

  // Giant curved heater/kite shield on right side (+Z)
  parts.push(bakePart(new THREE.BoxGeometry(0.54, 0.62, 0.10), { pos: [0.32, 0.48, 0.32], rot: [0.05, -0.35, 0], color: shieldCol }));
  parts.push(bakePart(new THREE.ConeGeometry(0.30, 0.26, 4), { pos: [0.32, 0.12, 0.33], rot: [Math.PI, -0.35 + Math.PI * 0.25, 0], scale: [1.1, 1, 0.36], color: trim }));

  return mergeParts(parts);
}

// ============================================================================
// 4. Horizontal Bulging Wooden Barrel (origin at center, rolls around X axis)
// ============================================================================
export function buildBarrelGeometry() {
  // Lathe profile for a classic bulging oak barrel
  const pts = [];
  const segs = 10;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0..1 along barrel length
    const y = (t - 0.5) * 1.15;
    const bulge = Math.sin(t * Math.PI);
    const r = 0.38 + bulge * 0.13;
    pts.push(new THREE.Vector2(r, y));
  }
  // Close end caps
  const profile = [
    new THREE.Vector2(0.001, -0.575),
    new THREE.Vector2(0.36, -0.575),
    ...pts,
    new THREE.Vector2(0.36, 0.575),
    new THREE.Vector2(0.001, 0.575),
  ];
  const g = new THREE.LatheGeometry(profile, 20);
  // Rotate so cylinder axis lies along X (horizontal rolling barrel!)
  g.rotateZ(Math.PI * 0.5);
  g.computeVertexNormals();
  return g;
}

// ============================================================================
// 5. Six Unique 3D Weapon Models + 3D Flying Rocket Projectile
// ============================================================================
export function buildWeaponRifleGeometry() {
  const parts = [];
  const gun = [0.24, 0.28, 0.34];
  const chrome = [0.72, 0.78, 0.84];
  const cyan = [0.25, 0.96, 1.0];

  // Bullpup receiver + angled stock + grip + mag
  parts.push(bakePart(new THREE.BoxGeometry(0.95, 0.22, 0.16), { pos: [0.04, 0.42, 0], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.42, 0.26, 0.14), { pos: [0.62, 0.36, 0], rot: [0, 0, -0.12], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.11, 0.24, 0.10), { pos: [0.20, 0.22, 0], rot: [0, 0, -0.2], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.12, 0.26, 0.10), { pos: [-0.14, 0.22, 0], rot: [0, 0, 0.15], color: chrome }));
  // Shrouded chrome barrel + muzzle brake
  parts.push(bakePart(new THREE.CylinderGeometry(0.055, 0.055, 0.52, 7), { pos: [-0.64, 0.44, 0], rot: [0, 0, Math.PI * 0.5], color: chrome }));
  parts.push(bakePart(new THREE.BoxGeometry(0.12, 0.13, 0.12), { pos: [-0.90, 0.44, 0], color: gun }));
  // Top rail + reflex optic + glowing cyan plasma vents
  parts.push(bakePart(new THREE.BoxGeometry(0.16, 0.11, 0.11), { pos: [0.12, 0.60, 0], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.44, 0.06, 0.19), { pos: [-0.24, 0.45, 0], color: cyan }));
  return mergeParts(parts);
}

export function buildWeaponMachinegunGeometry() {
  const parts = [];
  const gun = [0.24, 0.26, 0.30];
  const steel = [0.66, 0.70, 0.76];
  const gold = [1.0, 0.82, 0.25];

  // Cylindrical motor housing
  parts.push(bakePart(new THREE.CylinderGeometry(0.20, 0.22, 0.52, 8), { pos: [0.34, 0.42, 0], rot: [0, 0, Math.PI * 0.5], color: gun }));
  // 6 rotary steel barrels
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push(bakePart(new THREE.CylinderGeometry(0.036, 0.036, 0.96, 5), {
      pos: [-0.36, 0.42 + Math.cos(a) * 0.115, Math.sin(a) * 0.115],
      rot: [0, 0, Math.PI * 0.5],
      color: steel,
    }));
  }
  // Twin gold barrel clamp rings
  parts.push(bakePart(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 8), { pos: [-0.20, 0.42, 0], rot: [0, 0, Math.PI * 0.5], color: gold }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 8), { pos: [-0.68, 0.42, 0], rot: [0, 0, Math.PI * 0.5], color: gold }));
  // Underslung ammo drum + gold feed + top chainsaw handle
  parts.push(bakePart(new THREE.CylinderGeometry(0.20, 0.20, 0.26, 8), { pos: [0.22, 0.17, 0.05], rot: [Math.PI * 0.5, 0, 0], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.12, 0.16, 0.14), { pos: [0.22, 0.28, 0.08], color: gold }));
  parts.push(bakePart(new THREE.BoxGeometry(0.54, 0.06, 0.07), { pos: [0.18, 0.70, 0], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.06, 0.18, 0.07), { pos: [0.42, 0.60, 0], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.06, 0.18, 0.07), { pos: [-0.06, 0.60, 0], color: gun }));
  return mergeParts(parts);
}

export function buildWeaponShotgunGeometry() {
  const parts = [];
  const gun = [0.25, 0.26, 0.30];
  const steel = [0.64, 0.68, 0.74];
  const orange = [1.0, 0.48, 0.18];

  // Broad receiver + short angled trench stock
  parts.push(bakePart(new THREE.BoxGeometry(0.68, 0.28, 0.24), { pos: [0.18, 0.42, 0], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.36, 0.22, 0.18), { pos: [0.66, 0.34, 0], rot: [0, 0, -0.22], color: gun }));
  // Twin side-by-side oversized barrels + flared orange choke muzzles
  for (const sz of [-0.085, 0.085]) {
    parts.push(bakePart(new THREE.CylinderGeometry(0.075, 0.08, 0.82, 7), { pos: [-0.50, 0.46, sz], rot: [0, 0, Math.PI * 0.5], color: steel }));
    parts.push(bakePart(new THREE.CylinderGeometry(0.105, 0.078, 0.16, 7), { pos: [-0.92, 0.46, sz], rot: [0, 0, Math.PI * 0.5], color: orange }));
  }
  // Chunky orange pump forend + top heat-shield
  parts.push(bakePart(new THREE.BoxGeometry(0.42, 0.14, 0.24), { pos: [-0.38, 0.31, 0], color: orange }));
  parts.push(bakePart(new THREE.BoxGeometry(0.56, 0.05, 0.22), { pos: [-0.22, 0.58, 0], color: gun }));
  return mergeParts(parts);
}

export function buildWeaponSniperGeometry() {
  const parts = [];
  const gun = [0.22, 0.24, 0.30];
  const chrome = [0.76, 0.80, 0.88];
  const violet = [0.82, 0.40, 1.0];

  // Sleek rear chassis + twin parallel electromagnetic rails + glowing violet core
  parts.push(bakePart(new THREE.BoxGeometry(0.64, 0.22, 0.16), { pos: [0.52, 0.38, 0], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(1.38, 0.065, 0.11), { pos: [-0.38, 0.50, 0], color: chrome }));
  parts.push(bakePart(new THREE.BoxGeometry(1.38, 0.065, 0.11), { pos: [-0.38, 0.34, 0], color: chrome }));
  parts.push(bakePart(new THREE.BoxGeometry(1.22, 0.065, 0.08), { pos: [-0.32, 0.42, 0], color: violet }));
  // Capacitor fin collars along rails
  for (const cx of [0.05, -0.25, -0.55, -0.85]) {
    parts.push(bakePart(new THREE.BoxGeometry(0.06, 0.26, 0.17), { pos: [cx, 0.42, 0], color: gun }));
  }
  // Long sniper scope + violet lens
  parts.push(bakePart(new THREE.CylinderGeometry(0.065, 0.055, 0.54, 7), { pos: [0.30, 0.64, 0], rot: [0, 0, Math.PI * 0.5], color: gun }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.058, 0.058, 0.06, 7), { pos: [0.03, 0.64, 0], rot: [0, 0, Math.PI * 0.5], color: violet }));
  return mergeParts(parts);
}

export function buildWeaponRocketGeometry() {
  const parts = [];
  const gun = [0.24, 0.26, 0.30];
  const steel = [0.62, 0.66, 0.72];
  const crimson = [1.0, 0.22, 0.41];

  // Boxy 2x2 armored missile pod casing + collars
  parts.push(bakePart(new THREE.BoxGeometry(0.92, 0.46, 0.46), { pos: [0.06, 0.46, 0], color: gun }));
  parts.push(bakePart(new THREE.BoxGeometry(0.10, 0.52, 0.52), { pos: [-0.36, 0.46, 0], color: steel }));
  parts.push(bakePart(new THREE.BoxGeometry(0.10, 0.52, 0.52), { pos: [0.46, 0.46, 0], color: steel }));
  // 4 protruding crimson warhead cones in 2x2 grid
  for (const ry of [0.34, 0.58]) {
    for (const rz of [-0.12, 0.12]) {
      parts.push(bakePart(new THREE.ConeGeometry(0.095, 0.32, 7), { pos: [-0.56, ry, rz], rot: [0, 0, Math.PI * 0.5], color: crimson }));
    }
  }
  // Top crimson laser-designator box + grip
  parts.push(bakePart(new THREE.BoxGeometry(0.28, 0.12, 0.16), { pos: [0.02, 0.74, 0], color: crimson }));
  parts.push(bakePart(new THREE.BoxGeometry(0.14, 0.20, 0.12), { pos: [0.16, 0.14, 0], color: gun }));
  return mergeParts(parts);
}

export function buildWeaponLaserGeometry() {
  const parts = [];
  const body = [0.78, 0.84, 0.88];
  const dark = [0.22, 0.26, 0.30];
  const emerald = [0.24, 1.0, 0.60];

  // White-silver emitter body + rear battery
  parts.push(bakePart(new THREE.CylinderGeometry(0.15, 0.19, 0.66, 7), { pos: [0.38, 0.42, 0], rot: [0, 0, Math.PI * 0.5], color: body }));
  parts.push(bakePart(new THREE.BoxGeometry(0.24, 0.32, 0.24), { pos: [0.76, 0.42, 0], color: dark }));
  // 3 splayed focusing prongs converging toward front
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    parts.push(bakePart(new THREE.BoxGeometry(0.84, 0.065, 0.075), {
      pos: [-0.30, 0.42 + Math.cos(a) * 0.16, Math.sin(a) * 0.16],
      color: body,
    }));
  }
  // Floating faceted emerald crystal core + front hex aperture ring
  parts.push(bakePart(new THREE.OctahedronGeometry(0.18, 0), { pos: [-0.28, 0.42, 0], scale: [1.7, 0.85, 0.85], color: emerald }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.18, 0.18, 0.07, 6), { pos: [-0.78, 0.42, 0], rot: [0, 0, Math.PI * 0.5], color: emerald }));
  return mergeParts(parts);
}

export function buildProjectileRocketGeometry() {
  const parts = [];
  const silver = [0.82, 0.86, 0.90];
  const crimson = [1.0, 0.22, 0.41];
  const flame = [1.0, 0.72, 0.16];

  // Oriented along +Z so rotY = atan2(vx, vy) points nose forward
  parts.push(bakePart(new THREE.CylinderGeometry(0.16, 0.16, 0.92, 7), { pos: [0, 0, 0], rot: [Math.PI * 0.5, 0, 0], color: silver }));
  parts.push(bakePart(new THREE.ConeGeometry(0.17, 0.42, 7), { pos: [0, 0, 0.66], rot: [Math.PI * 0.5, 0, 0], color: crimson }));
  parts.push(bakePart(new THREE.BoxGeometry(0.56, 0.05, 0.28), { pos: [0, 0, -0.34], color: crimson }));
  parts.push(bakePart(new THREE.BoxGeometry(0.05, 0.56, 0.28), { pos: [0, 0, -0.34], color: crimson }));
  parts.push(bakePart(new THREE.ConeGeometry(0.14, 0.36, 6), { pos: [0, 0, -0.72], rot: [-Math.PI * 0.5, 0, 0], color: flame }));
  return mergeParts(parts);
}

export function buildLauncherGeometry() {
  return buildWeaponRocketGeometry();
}

// ============================================================================
// 6. Metallic Gate Post (origin at base y=0, height=1)
// ============================================================================
export function buildGatePostGeometry() {
  const parts = [];
  const metal = [0.68, 0.74, 0.80];
  const cap = [0.85, 0.90, 0.95];
  const base = [0.42, 0.46, 0.52];

  parts.push(bakePart(new THREE.BoxGeometry(1.35, 0.08, 1.35), { pos: [0, 0.04, 0], color: base }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.45, 0.50, 0.88, 8), { pos: [0, 0.50, 0], color: metal }));
  parts.push(bakePart(new THREE.CylinderGeometry(0.54, 0.48, 0.08, 8), { pos: [0, 0.96, 0], color: cap }));

  return mergeParts(parts);
}

// ============================================================================
// 7. Utility Primitives (normalized [0..1] height, origin at y=0)
// ============================================================================
export function buildBoxGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  return bakePart(g, { color: [1, 1, 1] });
}

export function buildDiamondGeometry() {
  const g = new THREE.OctahedronGeometry(0.55, 0);
  g.scale(1, 0.92, 1);
  g.translate(0, 0.5, 0);
  return bakePart(g, { color: [1, 1, 1] });
}

export function buildPrismGeometry() {
  const g = new THREE.CylinderGeometry(0.28, 0.5, 1, 6);
  g.translate(0, 0.5, 0);
  return bakePart(g, { color: [1, 1, 1] });
}

export function buildCylinderGeometry() {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  g.translate(0, 0.5, 0);
  return bakePart(g, { color: [1, 1, 1] });
}
