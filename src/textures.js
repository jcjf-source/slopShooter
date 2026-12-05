import * as THREE from 'three';

// Hand-painted 512x512 seamless game textures loaded from ./assets/textures/
// plus lightweight 64x64 procedural sprite/shadow masks (instant startup in Firefox).

const loader = new THREE.TextureLoader();

function loadTileTexture(url, { repeatX = 1, repeatY = 1, anisotropy = 1, mirror = false } = {}) {
  const tex = loader.load(url);
  const wrap = mirror ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeMaskTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createRoadTextures(maxAniso = 4) {
  return {
    map: loadTileTexture('./assets/textures/road_combat.jpg', {
      repeatX: 1,
      repeatY: 1,
      anisotropy: Math.min(4, maxAniso),
    }),
  };
}

export function createUpgradeDeckTextures(maxAniso = 4) {
  return {
    map: loadTileTexture('./assets/textures/road_upgrade.jpg', {
      repeatX: 1,
      repeatY: 1,
      anisotropy: Math.min(4, maxAniso),
    }),
  };
}

export function createCanyonWaterTextures() {
  return {
    map: loadTileTexture('./assets/textures/canyon_water.jpg', {
      repeatX: 8,
      repeatY: 8,
      anisotropy: 1,
      mirror: true,
    }),
  };
}

export function createCliffTextures() {
  return {
    map: loadTileTexture('./assets/textures/canyon_cliff.jpg', {
      repeatX: 2,
      repeatY: 6,
      anisotropy: 1,
      mirror: true,
    }),
  };
}

export function createShadowBlobTexture() {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(18, 14, 10, 0.56)');
  g.addColorStop(0.55, 'rgba(18, 14, 10, 0.34)');
  g.addColorStop(0.85, 'rgba(18, 14, 10, 0.10)');
  g.addColorStop(1.0, 'rgba(18, 14, 10, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return makeMaskTexture(c);
}

export function createGateCurtainTexture() {
  const w = 128, h = 128;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
  g.addColorStop(0.30, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.70, 'rgba(255, 255, 255, 0.24)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  return makeMaskTexture(c);
}

export function createGlowTexture() {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.15)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return makeMaskTexture(c);
}

export function createRingTexture() {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 18, 32, 32, 31);
  g.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.14)');
  g.addColorStop(0.76, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.92, 'rgba(255,255,255,0.35)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return makeMaskTexture(c);
}
