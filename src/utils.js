// Core math, big-number formatting, infinite wave scaling, 3D matrices, and biome palettes

export const W = 640;
export const VIEW_H = 900;
export const SPAWN_FAR = -1040;
export const SPAWN_NEAR = -700;
export const FOG_FAR = -1070;
export const FOG_CLEAR = -940;
export const DIVIDER_X = 380;
export const DIVIDER_HALF_W = 14;
export const DIVIDER_Y_MAX = 520;

export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist2 = (x1, y1, x2, y2) => (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];

export function weightedPick(items, weightFn, random = Math.random) {
  let total = 0;
  for (let i = 0; i < items.length; i++) total += Math.max(0, weightFn(items[i]));
  if (total <= 0) return items[0];
  let r = random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= Math.max(0, weightFn(items[i]));
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function hexToRgb(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Big-number formatter supporting up to 1e308 cleanly
const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
export function fmtNum(n) {
  if (!Number.isFinite(n)) return n > 0 ? 'MAX' : '0';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs < 1000) return sign + (abs < 10 && abs % 1 !== 0 ? abs.toFixed(1) : Math.floor(abs).toString());
  const tier = Math.floor(Math.log10(abs) / 3);
  if (tier < SUFFIXES.length) {
    const val = abs / Math.pow(10, tier * 3);
    const str = val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2);
    return sign + str.replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1') + SUFFIXES[tier];
  }
  return sign + abs.toExponential(2).replace('+', '');
}

export function toRoman(num) {
  if (num <= 1) return 'I';
  if (num > 3999) return `MK-${fmtNum(num)}`;
  const map = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let n = Math.floor(num), out = '';
  for (const [v, s] of map) {
    while (n >= v) { out += s; n -= v; }
  }
  return out;
}

// Safe multi-regime scaling curve engineered for Levels 1..50,000+ without Infinity
// Smooth on Waves 1..5, steep from Wave 6+, PLUS a 3.5x Sector HP wall every 10 levels (W10, W20, W30...)!
export function waveScale(level) {
  const w = Math.max(1, level);
  const w1 = w - 1;
  const sectorTier = Math.floor(w / 10);
  const sectorHpMult = Math.pow(3.5, Math.min(sectorTier, 12))
    * Math.pow(1.45, Math.min(Math.max(0, sectorTier - 12), 100));

  const hp = (1 + 1.25 * w1)
    * sectorHpMult
    * Math.pow(1.18, Math.min(w1, 4))
    * Math.pow(1.42, Math.min(Math.max(0, w1 - 4), 40))
    * Math.pow(1.14, Math.min(Math.max(0, w1 - 44), 206))
    * Math.pow(1.022, Math.min(Math.max(0, w1 - 250), 750))
    * Math.pow(1.0055, Math.min(Math.max(0, w1 - 1000), 40000));

  const dmg = (1 + 0.42 * w1)
    * Math.pow(1.06, Math.min(w1, 4))
    * Math.pow(1.12, Math.min(Math.max(0, w1 - 4), 60))
    * Math.pow(1.045, Math.min(Math.max(0, w1 - 64), 236))
    * Math.pow(1.006, Math.min(Math.max(0, w1 - 300), 40000));

  const coin = (1 + 0.20 * w1)
    * Math.pow(1.024, Math.min(w1, 250))
    * Math.pow(1.010, Math.min(Math.max(0, w1 - 250), 40000));

  const speed = 1 + Math.min(1.5, 0.025 * w1 + 0.002 * Math.max(0, w1 - 40));

  return {
    hp: Math.min(hp, 1e290),
    dmg: Math.min(dmg, 1e290),
    coin: Math.min(coin, 1e290),
    speed,
  };
}

// Multi-regime Weapon MK multiplier engineered for MK 1..50,000+ without Infinity overflow
export function mkScale(mk) {
  const m = Math.max(0, mk - 1);
  const val = Math.pow(1.09, Math.min(m, 25))
    * Math.pow(1.045, Math.min(Math.max(0, m - 25), 125))
    * Math.pow(1.012, Math.min(Math.max(0, m - 150), 850))
    * Math.pow(1.003, Math.min(Math.max(0, m - 1000), 40000));
  return Math.min(val, 1e120);
}

// 7 distinct Neon Biomes shifting every 10 levels
export const BIOMES = [
  { name: 'CYBER CORRIDOR', grid: '#17d9ff', rail: '#2288ff', fog: '#04091a', accent: '#3ff6ff' },
  { name: 'SYNTHWAVE BAY', grid: '#ff38b8', rail: '#8f38ff', fog: '#14051c', accent: '#ff70d9' },
  { name: 'TOXIC SECTOR', grid: '#2dff7a', rail: '#00c48c', fog: '#03160d', accent: '#6dffaa' },
  { name: 'SOLAR FOUNDRY', grid: '#ff952b', rail: '#ff4b2b', fog: '#1b0903', accent: '#ffd24d' },
  { name: 'VOID NEXUS', grid: '#9b5cff', rail: '#4f3dff', fog: '#0b041c', accent: '#c59bff' },
  { name: 'CRIMSON CORE', grid: '#ff2b55', rail: '#b80036', fog: '#1a0309', accent: '#ff6e88' },
  { name: 'PRISMATIC RIFT', grid: '#4df7ff', rail: '#ff52e5', fog: '#0b0c1e', accent: '#ffffff' },
];

export function getBiome(level) {
  const idx = Math.floor(Math.max(0, level - 1) / 10) % BIOMES.length;
  return BIOMES[idx];
}

// Minimal Column-Major 4x4 Matrix library for WebGL2 + CPU projection
export const mat4 = {
  create() {
    const out = new Float32Array(16);
    out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
    return out;
  },
  identity(out) {
    out.fill(0);
    out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
    return out;
  },
  perspective(out, fovy, aspect, near, far) {
    const f = 1.0 / Math.tan(fovy / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[11] = -1;
    if (far != null && far !== Infinity) {
      const nf = 1 / (near - far);
      out[10] = (far + near) * nf;
      out[14] = 2 * far * near * nf;
    } else {
      out[10] = -1;
      out[14] = -2 * near;
    }
    return out;
  },
  lookAt(out, eye, center, up) {
    let x0, x1, x2, y0, y1, y2, z0, z1, z2, len;
    const eyex = eye[0], eyey = eye[1], eyez = eye[2];
    const upx = up[0], upy = up[1], upz = up[2];
    const centerx = center[0], centery = center[1], centerz = center[2];

    z0 = eyex - centerx;
    z1 = eyey - centery;
    z2 = eyez - centerz;
    len = Math.hypot(z0, z1, z2);
    if (len === 0) z2 = 1;
    else { len = 1 / len; z0 *= len; z1 *= len; z2 *= len; }

    x0 = upy * z2 - upz * z1;
    x1 = upz * z0 - upx * z2;
    x2 = upx * z1 - upy * z0;
    len = Math.hypot(x0, x1, x2);
    if (len === 0) { x0 = 0; x1 = 0; x2 = 0; }
    else { len = 1 / len; x0 *= len; x1 *= len; x2 *= len; }

    y0 = z1 * x2 - z2 * x1;
    y1 = z2 * x0 - z0 * x2;
    y2 = z0 * x1 - z1 * x0;

    out[0] = x0; out[1] = y0; out[2] = z0; out[3] = 0;
    out[4] = x1; out[5] = y1; out[6] = z1; out[7] = 0;
    out[8] = x2; out[9] = y2; out[10] = z2; out[11] = 0;
    out[12] = -(x0 * eyex + x1 * eyey + x2 * eyez);
    out[13] = -(y0 * eyex + y1 * eyey + y2 * eyez);
    out[14] = -(z0 * eyex + z1 * eyey + z2 * eyez);
    out[15] = 1;
    return out;
  },
  multiply(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    for (let i = 0; i < 4; i++) {
      const b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
      out[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return out;
  },
  invert(out, a) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;

    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1.0 / det;

    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  },
};
