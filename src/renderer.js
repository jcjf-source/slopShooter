import * as THREE from 'three';
import { clamp, hexToRgb, DIVIDER_Y_MAX } from './utils.js';
import {
  createRoadTextures,
  createUpgradeDeckTextures,
  createCanyonWaterTextures,
  createCliffTextures,
  createShadowBlobTexture,
  createGateCurtainTexture,
  createGlowTexture,
  createRingTexture,
} from './textures.js';
import {
  buildTrooperGeometry,
  buildKnightGeometry,
  buildBossKnightGeometry,
  buildWeaponRifleGeometry,
  buildWeaponMachinegunGeometry,
  buildWeaponShotgunGeometry,
  buildWeaponSniperGeometry,
  buildWeaponRocketGeometry,
  buildWeaponLaserGeometry,
  buildProjectileRocketGeometry,
  buildGatePostGeometry,
  buildBoxGeometry,
  buildDiamondGeometry,
  buildPrismGeometry,
  buildCylinderGeometry,
} from './models.js';

const MAX_MESH_INST = 760;
const MAX_SHADOWS = 1024;
const MAX_GATES = 24;
const MAX_GLOWS = 2400;
const MAX_STREAKS = 3200;
const MAX_RINGS = 200;

// Reusable scratch objects (zero per-frame GC allocations)
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);
const _realUp = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _rotMat = new THREE.Matrix4();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hitPt = new THREE.Vector3();
const _vp = new THREE.Matrix4();

export class WebGLRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.supported = true;

    this.width = 1;
    this.height = 1;
    this.cssWidth = 1;
    this.cssHeight = 1;
    this.dpr = 1;

    this.scroll = 0;
    this.time = 0;
    this.chromatic = 0.0012;
    this.overdrive = 0;
    this.bossDanger = 0;
    this.camPos = [0, 560, 1340];

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: (window.devicePixelRatio || 1) <= 1,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      this.supported = false;
      return;
    }

    // Fast BasicShadowMap (512x512) — crisp grounded shadows with minimal Firefox/ANGLE overhead
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#7d8b6c');
    this.scene.fog = new THREE.Fog('#8b9676', 1150, 2650);

    this.camera = new THREE.PerspectiveCamera(44, 1, 20, 5000);
    this.gltfLoader = null;

    this._initLights();
    this._initEnvironment();
    this._initInstancedMeshes();
    this._initGateCurtains();
    this._initEnergyLayers();
    this._loadBlenderModels();
  }

  getSurfaceHeight() {
    return 0;
  }

  _initLights() {
    this.hemiLight = new THREE.HemisphereLight('#e8f2ff', '#7b6a4e', 1.2);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 2.35);
    this.sunLight.position.set(-460, 860, 520);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(512, 512);
    this.sunLight.shadow.camera.near = 200;
    this.sunLight.shadow.camera.far = 2300;
    this.sunLight.shadow.camera.left = -460;
    this.sunLight.shadow.camera.right = 460;
    this.sunLight.shadow.camera.top = 950;
    this.sunLight.shadow.camera.bottom = -780;
    this.sunLight.shadow.bias = -0.001;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
    this.sunLight.target.position.set(0, 0, 140);

    this.fillLight = new THREE.DirectionalLight('#9ec7ff', 0.55);
    this.fillLight.position.set(420, 320, -450);
    this.scene.add(this.fillLight);
  }

  _initEnvironment() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.roadTex = createRoadTextures(maxAniso);
    this.upgradeTex = createUpgradeDeckTextures(maxAniso);
    this.waterTex = createCanyonWaterTextures();
    this.cliffTex = createCliffTextures();

    const roadMat = new THREE.MeshLambertMaterial({ map: this.roadTex.map });
    const upgradeMat = new THREE.MeshLambertMaterial({ map: this.upgradeTex.map });
    const underMat = new THREE.MeshLambertMaterial({ color: '#45433f' });
    const railMat = new THREE.MeshLambertMaterial({ color: '#4b4e54' });
    const railCapMat = new THREE.MeshLambertMaterial({ color: '#6b7078' });
    const tieMat = new THREE.MeshLambertMaterial({ color: '#2d3138' });

    // Split-Bridge Layout:
    // Canyon gap spans wx [+46..+74] (x [366..394]) from wz = -1500 down to wz = DIVIDER_Y_MAX (650).
    // Below wz = 650, both decks merge into a unified foreground concourse so the squad can move freely.
    const splitZ = DIVIDER_Y_MAX;
    const upperLen = splitZ - (-1500);       // 2150
    const upperCenterZ = -1500 + upperLen * 0.5;
    const foreLen = 1200 - splitZ;           // 550
    const foreCenterZ = splitZ + foreLen * 0.5;

    // Helper: assign true world-space planar UVs so every deck segment has identical 1:1 texel scale
    // and aligns seamlessly across the split-bridge foreground junction at wz = splitZ!
    const tileSize = 360;
    const applyWorldUVs = (geo, cx, cz) => {
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) + cx) / tileSize, -(pos.getZ(i) + cz) / tileSize);
      }
      uv.needsUpdate = true;
    };

    // 1A. Left Combat Deck (wx: -325..+46 -> width 371)
    const leftGeo = new THREE.PlaneGeometry(371, upperLen);
    leftGeo.rotateX(-Math.PI * 0.5);
    applyWorldUVs(leftGeo, -139.5, upperCenterZ);
    const leftDeck = new THREE.Mesh(leftGeo, roadMat);
    leftDeck.position.set(-139.5, 0, upperCenterZ);
    leftDeck.receiveShadow = true;
    this.scene.add(leftDeck);

    const leftUnder = new THREE.Mesh(new THREE.BoxGeometry(375, 86, upperLen), underMat);
    leftUnder.position.set(-141.5, -44, upperCenterZ);
    this.scene.add(leftUnder);

    // 1B. Right Upgrade/Weapon Deck (wx: +74..+325 -> width 251)
    // Uses the same warm sandstone roadMat so the bridge stonework flows seamlessly into the foreground!
    const rightGeo = new THREE.PlaneGeometry(251, upperLen);
    rightGeo.rotateX(-Math.PI * 0.5);
    applyWorldUVs(rightGeo, 199.5, upperCenterZ);
    const rightDeck = new THREE.Mesh(rightGeo, roadMat);
    rightDeck.position.set(199.5, 0, upperCenterZ);
    rightDeck.receiveShadow = true;
    this.scene.add(rightDeck);

    const rightUnder = new THREE.Mesh(new THREE.BoxGeometry(255, 86, upperLen), underMat);
    rightUnder.position.set(201.5, -44, upperCenterZ);
    this.scene.add(rightUnder);

    // 1B-ii. Recessed Metallic Conveyor Belt inset inside the Right Deck + Steel Roller Housing at wz = splitZ
    const convW = 204;
    const convCenterX = 199.5;
    const convEndZ = splitZ - 14;
    const convLen = convEndZ - (-1500);
    const convCenterZ = -1500 + convLen * 0.5;

    const convGeo = new THREE.PlaneGeometry(convW, convLen);
    convGeo.rotateX(-Math.PI * 0.5);
    applyWorldUVs(convGeo, convCenterX, convCenterZ);
    const convBelt = new THREE.Mesh(convGeo, upgradeMat);
    convBelt.position.set(convCenterX, 0.8, convCenterZ);
    convBelt.receiveShadow = true;
    this.scene.add(convBelt);

    // Slim steel conveyor side rails
    const convSideGeo = new THREE.BoxGeometry(6, 5, convLen);
    for (const sx of [convCenterX - convW * 0.5 - 2, convCenterX + convW * 0.5 + 2]) {
      const sRail = new THREE.Mesh(convSideGeo, railMat);
      sRail.position.set(sx, 2.5, convCenterZ);
      this.scene.add(sRail);
    }

    // Front steel roller cylinder + beveled dock sill housing where conveyor terminates cleanly
    const rollerGeo = new THREE.CylinderGeometry(5.5, 5.5, convW + 4, 10);
    rollerGeo.rotateZ(Math.PI * 0.5);
    const roller = new THREE.Mesh(rollerGeo, railCapMat);
    roller.position.set(convCenterX, 3.2, convEndZ + 2);
    this.scene.add(roller);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(convW + 18, 5, 16), railMat);
    sill.position.set(convCenterX, 2.5, convEndZ + 11);
    this.scene.add(sill);

    const sillTrim = new THREE.Mesh(new THREE.BoxGeometry(convW + 6, 1.8, 2.6), new THREE.MeshBasicMaterial({ color: '#38d9ff' }));
    sillTrim.position.set(convCenterX, 5.4, convEndZ + 14);
    this.scene.add(sillTrim);

    for (const bx of [convCenterX - convW * 0.5 - 6, convCenterX + convW * 0.5 + 6]) {
      const capBlock = new THREE.Mesh(new THREE.BoxGeometry(10, 9, 18), railCapMat);
      capBlock.position.set(bx, 4.5, convEndZ + 11);
      this.scene.add(capBlock);
    }

    // 1C. Unified Foreground Concourse (wx: -325..+325 -> width 650, wz: splitZ..1200)
    const foreGeo = new THREE.PlaneGeometry(650, foreLen);
    foreGeo.rotateX(-Math.PI * 0.5);
    applyWorldUVs(foreGeo, 0, foreCenterZ);
    const foreDeck = new THREE.Mesh(foreGeo, roadMat);
    foreDeck.position.set(0, 0, foreCenterZ);
    foreDeck.receiveShadow = true;
    this.scene.add(foreDeck);

    const foreUnder = new THREE.Mesh(new THREE.BoxGeometry(676, 86, foreLen), underMat);
    foreUnder.position.set(0, -44, foreCenterZ);
    this.scene.add(foreUnder);

    // Outer bridge guardrails
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(24, 24, 2700), railMat);
      rail.position.set(side * 334, 10, -150);
      this.scene.add(rail);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(28, 5, 2700), railCapMat);
      cap.position.set(side * 334, 23, -150);
      this.scene.add(cap);
    }

    // Inner Canyon Gap Curbs + Glowing Lane Trim (clean visual divider without a clunky wall!)
    const amberTrim = new THREE.MeshBasicMaterial({ color: '#ff9d2e' });
    const cyanTrim = new THREE.MeshBasicMaterial({ color: '#38d9ff' });

    const leftCurb = new THREE.Mesh(new THREE.BoxGeometry(8, 10, upperLen), railMat);
    leftCurb.position.set(44, 5, upperCenterZ);
    this.scene.add(leftCurb);
    const leftTrim = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, upperLen), amberTrim);
    leftTrim.position.set(41, 10.5, upperCenterZ);
    this.scene.add(leftTrim);

    const rightCurb = new THREE.Mesh(new THREE.BoxGeometry(8, 10, upperLen), railMat);
    rightCurb.position.set(76, 5, upperCenterZ);
    this.scene.add(rightCurb);
    const rightTrim = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, upperLen), cyanTrim);
    rightTrim.position.set(79, 10.5, upperCenterZ);
    this.scene.add(rightTrim);

    // Gap End Abutment Plate + Twin Corner Bollards at wz = splitZ (650)
    const seamPlate = new THREE.Mesh(new THREE.BoxGeometry(44, 4, 16), railCapMat);
    seamPlate.position.set(60, 1.5, splitZ);
    this.scene.add(seamPlate);
    const bollardGeo = new THREE.CylinderGeometry(6, 7, 16, 6);
    for (const bx of [43, 77]) {
      const bol = new THREE.Mesh(bollardGeo, railCapMat);
      bol.position.set(bx, 8, splitZ + 2);
      this.scene.add(bol);
    }

    // Recessed Steel I-Beam Cross-Ties spanning the canyon gap for 3D bridge depth
    const tieGeo = new THREE.BoxGeometry(34, 9, 14);
    for (let tz = splitZ - 110; tz >= -1400; tz -= 220) {
      const tie = new THREE.Mesh(tieGeo, tieMat);
      tie.position.set(60, -18, tz);
      this.scene.add(tie);
    }

    // 2. Murky emerald/olive canyon water below the split bridge (no shadow receiving!)
    const waterMat = new THREE.MeshLambertMaterial({ map: this.waterTex.map });
    const waterGeo = new THREE.PlaneGeometry(4200, 4200);
    waterGeo.rotateX(-Math.PI * 0.5);
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.set(0, -240, -150);
    water.receiveShadow = false;
    this.scene.add(water);

    // 3. Steep rocky canyon walls flanking the outer sides
    const cliffMat = new THREE.MeshLambertMaterial({ map: this.cliffTex.map });
    for (const side of [-1, 1]) {
      const cliffGeo = new THREE.PlaneGeometry(900, 3600, 4, 12);
      const posAttr = cliffGeo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const px = posAttr.getX(i);
        const py = posAttr.getY(i);
        posAttr.setZ(i, Math.sin(py * 0.011 + px * 0.019) * 30 + Math.cos(py * 0.023) * 16);
      }
      cliffGeo.computeVertexNormals();
      const cliff = new THREE.Mesh(cliffGeo, cliffMat);
      cliff.position.set(side * 860, -80, -250);
      cliff.rotation.y = side * -Math.PI * 0.36;
      cliff.rotation.x = -Math.PI * 0.5;
      cliff.rotation.order = 'YXZ';
      this.scene.add(cliff);
    }
  }

  _initInstancedMeshes() {
    // Fast MeshLambertMaterial (zero PBR/bump overhead, instant Firefox shader compile)
    const armorMat = new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true });

    const defs = {
      trooper: { geo: buildTrooperGeometry(), mat: armorMat, max: 96, cast: true },
      knight: { geo: buildKnightGeometry(), mat: armorMat, max: MAX_MESH_INST, cast: false },
      boss_knight: { geo: buildBossKnightGeometry(), mat: armorMat, max: 24, cast: true },
      wep_rifle: { geo: buildWeaponRifleGeometry(), mat: armorMat, max: 80, cast: false },
      wep_machinegun: { geo: buildWeaponMachinegunGeometry(), mat: armorMat, max: 80, cast: false },
      wep_shotgun: { geo: buildWeaponShotgunGeometry(), mat: armorMat, max: 80, cast: false },
      wep_sniper: { geo: buildWeaponSniperGeometry(), mat: armorMat, max: 80, cast: false },
      wep_rocket: { geo: buildWeaponRocketGeometry(), mat: armorMat, max: 80, cast: false },
      wep_laser: { geo: buildWeaponLaserGeometry(), mat: armorMat, max: 80, cast: false },
      proj_rocket: { geo: buildProjectileRocketGeometry(), mat: armorMat, max: 320, cast: false },
      gate_post: { geo: buildGatePostGeometry(), mat: armorMat, max: 64, cast: false },
      box: { geo: buildBoxGeometry(), mat: armorMat, max: 128, cast: false },
      diamond: { geo: buildDiamondGeometry(), mat: armorMat, max: 128, cast: false },
      prism: { geo: buildPrismGeometry(), mat: armorMat, max: 64, cast: false },
      cylinder: { geo: buildCylinderGeometry(), mat: armorMat, max: 64, cast: false },
    };

    this.meshes = {};
    this.meshList = [];
    for (const [kind, def] of Object.entries(defs)) {
      const im = new THREE.InstancedMesh(def.geo, def.mat, def.max);
      im.count = 0;
      im.castShadow = def.cast;
      im.receiveShadow = false;
      im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, _color.setRGB(1, 1, 1));
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(im);
      const slot = { mesh: im, count: 0, max: def.max };
      this.meshes[kind] = slot;
      this.meshList.push(slot);
    }
  }

  // Async non-blocking hot-swap of sculpted Blender .glb models into instanced pools
  async registerModel(kind, url, { normalize = false } = {}) {
    const slot = this.meshes[kind];
    if (!slot) return;
    if (!this.gltfLoader) {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      this.gltfLoader = new GLTFLoader();
    }
    const gltf = await this.gltfLoader.loadAsync(url);
    let found = null;
    gltf.scene.traverse((obj) => {
      if (!found && obj.isMesh && obj.geometry) found = obj;
    });
    if (!found) return;
    const geo = found.geometry.clone();
    if (normalize) {
      geo.computeBoundingBox();
      const bb = geo.boundingBox;
      const h = Math.max(0.001, bb.max.y - bb.min.y);
      geo.translate(-(bb.min.x + bb.max.x) * 0.5, -bb.min.y, -(bb.min.z + bb.max.z) * 0.5);
      geo.scale(1 / h, 1 / h, 1 / h);
    }
    slot.mesh.geometry.dispose();
    slot.mesh.geometry = geo;
  }

  _loadBlenderModels() {
    const models = [
      'trooper', 'knight', 'boss_knight',
      'wep_rifle', 'wep_machinegun', 'wep_shotgun',
      'wep_sniper', 'wep_rocket', 'wep_laser',
      'proj_rocket',
    ];
    for (const kind of models) {
      this.registerModel(kind, `./assets/models/${kind}.glb`).catch(() => {});
    }
  }

  _initGateCurtains() {
    this.gateCurtainTex = createGateCurtainTexture();
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.translate(0, 0.5, 0);

    this.gatePool = [];
    for (let i = 0; i < MAX_GATES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#2596ff',
        alphaMap: this.gateCurtainTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.renderOrder = 2;
      this.scene.add(m);
      this.gatePool.push(m);
    }
    this.gateCount = 0;
  }

  _initEnergyLayers() {
    const shadowTex = createShadowBlobTexture();
    const glowTex = createGlowTexture();
    const ringTex = createRingTexture();

    // Grounded contact shadow discs under every knight, trooper, boss & gate post (0 shadow-map cost!)
    const shadowGeo = new THREE.PlaneGeometry(2, 2);
    shadowGeo.rotateX(-Math.PI * 0.5);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, MAX_SHADOWS);
    this.shadowMesh.count = 0;
    this.shadowMesh.frustumCulled = false;
    this.shadowMesh.renderOrder = 1;
    this.shadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.shadowMesh);
    this.shadowCount = 0;

    const glowGeo = new THREE.PlaneGeometry(2, 2);
    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.glowMesh = new THREE.InstancedMesh(glowGeo, glowMat, MAX_GLOWS);
    this.glowMesh.count = 0;
    this.glowMesh.frustumCulled = false;
    this.glowMesh.renderOrder = 4;
    this.glowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.glowMesh.setColorAt(0, _color.setRGB(1, 1, 1));
    this.glowMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.glowMesh);
    this.glowCount = 0;

    // Crisp tapered needle/arrowhead texture for streakMesh (eliminates blurry additive oval washout)
    const boltCanvas = document.createElement('canvas');
    boltCanvas.width = 64;
    boltCanvas.height = 64;
    const bctx = boltCanvas.getContext('2d');
    const bg = bctx.createLinearGradient(0, 0, 0, 64);
    bg.addColorStop(0.0, 'rgba(255,255,255,0)');
    bg.addColorStop(0.18, 'rgba(255,255,255,0.98)');
    bg.addColorStop(0.55, 'rgba(255,255,255,0.85)');
    bg.addColorStop(1.0, 'rgba(255,255,255,0)');
    bctx.fillStyle = bg;
    bctx.beginPath();
    bctx.moveTo(32, 2);
    bctx.quadraticCurveTo(50, 18, 44, 38);
    bctx.lineTo(32, 62);
    bctx.lineTo(20, 38);
    bctx.quadraticCurveTo(14, 18, 32, 2);
    bctx.closePath();
    bctx.fill();
    const boltTex = new THREE.CanvasTexture(boltCanvas);

    const streakGeo = new THREE.PlaneGeometry(2, 2);
    streakGeo.rotateX(-Math.PI * 0.5);
    const streakMat = new THREE.MeshBasicMaterial({
      map: boltTex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.streakMesh = new THREE.InstancedMesh(streakGeo, streakMat, MAX_STREAKS);
    this.streakMesh.count = 0;
    this.streakMesh.frustumCulled = false;
    this.streakMesh.renderOrder = 4;
    this.streakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streakMesh.setColorAt(0, _color.setRGB(1, 1, 1));
    this.streakMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.streakMesh);
    this.streakCount = 0;

    const ringGeo = new THREE.PlaneGeometry(2, 2);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      map: ringTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
    this.ringMesh.count = 0;
    this.ringMesh.frustumCulled = false;
    this.ringMesh.renderOrder = 3;
    this.ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringMesh.setColorAt(0, _color.setRGB(1, 1, 1));
    this.ringMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.ringMesh);
    this.ringCount = 0;
  }

  resize(cssWidth, cssHeight) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    const w = Math.max(2, Math.floor(cssWidth * this.dpr));
    const h = Math.max(2, Math.floor(cssHeight * this.dpr));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    if (this.supported) {
      this.renderer.setPixelRatio(this.dpr);
      this.renderer.setSize(this.cssWidth, this.cssHeight, false);
    }
  }

  setBiome(biome) {
    if (!this.supported || !biome) return;
    const tint = biome.fog ? hexToRgb(biome.fog) : [0.52, 0.58, 0.46];
    const r = clamp(0.46 + tint[0] * 0.35, 0.35, 0.85);
    const g = clamp(0.52 + tint[1] * 0.30, 0.38, 0.85);
    const b = clamp(0.40 + tint[2] * 0.30, 0.30, 0.82);
    this.scene.background.setRGB(r, g, b);
    this.scene.fog.color.setRGB(r, g, b);
  }

  updateCamera(squadX, shakeX = 0, shakeY = 0) {
    if (!this.supported) return;
    const camX = (squadX - 320) * 0.28 + shakeX * 0.8;
    const aspect = this.width / Math.max(1, this.height);
    const baseFov = aspect < 0.9 ? 52 + (0.9 - aspect) * 26 : 46;
    this.camera.fov = clamp(baseFov, 42, 74);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.camPos[0] = camX;
    this.camPos[1] = 560 + shakeY * 0.5;
    this.camPos[2] = 1340;
    this.camera.position.set(this.camPos[0], this.camPos[1], this.camPos[2]);
    this.camera.lookAt(camX * 0.30, 0, 320);
    this.camera.updateMatrixWorld();

    _vp.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
  }

  project(x, y, h = 0) {
    if (!this.supported) return { x: 0, y: 0, s: 1, visible: false };
    const wx = x - 320;
    const wy = h;
    const wz = y;
    const m = _vp.elements;
    const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
    const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
    const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
    if (cw <= 0.001) return { x: 0, y: 0, s: 0, visible: false };
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    return {
      x: (ndcX * 0.5 + 0.5) * this.cssWidth,
      y: (0.5 - ndcY * 0.5) * this.cssHeight,
      s: clamp(720 / cw, 0.05, 3.0),
      visible: ndcX > -1.4 && ndcX < 1.4 && ndcY > -1.4 && ndcY < 1.4,
    };
  }

  unproject(clientX, clientY) {
    if (!this.supported) return { x: 320, y: 450 };
    _ndc.x = (clientX / Math.max(1, this.cssWidth)) * 2 - 1;
    _ndc.y = 1 - (clientY / Math.max(1, this.cssHeight)) * 2;
    _raycaster.setFromCamera(_ndc, this.camera);
    const hit = _raycaster.ray.intersectPlane(_groundPlane, _hitPt);
    if (!hit) return { x: 320, y: 450 };
    return { x: clamp(_hitPt.x + 320, -200, 840), y: clamp(_hitPt.z, -750, 900) };
  }

  beginFrame() {
    if (!this.supported) return;
    for (let i = 0; i < this.meshList.length; i++) this.meshList[i].count = 0;
    for (let i = 0; i < this.gateCount; i++) this.gatePool[i].visible = false;
    this.shadowCount = 0;
    this.gateCount = 0;
    this.glowCount = 0;
    this.streakCount = 0;
    this.ringCount = 0;
  }

  pushMesh(kind, x, y, h, sx, sy, sz, rotY, r, g, b, a = 1, emissive = 0.25, rotX = 0, rotZ = 0) {
    const slot = this.meshes[kind];
    if (!slot || slot.count >= slot.max) return;
    const idx = slot.count++;

    _pos.set(x - 320, h, y);
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _scale.set(sx, sy, sz);
    _mat4.compose(_pos, _quat, _scale);
    slot.mesh.setMatrixAt(idx, _mat4);

    const flash = emissive > 1.5 ? 1.0 + (emissive - 1.5) * 0.9 : 1.0;
    _color.setRGB(r * flash, g * flash, b * flash);
    slot.mesh.setColorAt(idx, _color);

    // Push grounded elliptical contact shadow slightly offset away from upper-left sun
    if (
      this.shadowCount < MAX_SHADOWS &&
      (kind === 'knight' || kind === 'trooper' || kind === 'boss_knight' || kind === 'gate_post')
    ) {
      const sIdx = this.shadowCount++;
      const rad = sx * 0.68;
      _pos.set(x - 320 + rad * 0.28, 0.55, y - rad * 0.22);
      _quat.identity();
      _scale.set(rad * 1.12, 1, rad * 0.92);
      _mat4.compose(_pos, _quat, _scale);
      this.shadowMesh.setMatrixAt(sIdx, _mat4);
    }
  }

  pushGate(x1, x2, y, h, height, r, g, b, alpha = 0.85) {
    if (this.gateCount >= MAX_GATES) return;
    const m = this.gatePool[this.gateCount++];
    const cx = (x1 + x2) * 0.5 - 320;
    const w = Math.abs(x2 - x1);
    m.position.set(cx, h, y);
    m.scale.set(w, height, 1);
    m.material.color.setRGB(r, g, b);
    m.material.opacity = clamp(alpha, 0, 0.95);
    m.visible = true;
  }

  pushGlow(x, y, h, size, r, g, b, a = 1) {
    if (this.glowCount >= MAX_GLOWS) return;
    const idx = this.glowCount++;
    _pos.set(x - 320, h, y);
    _scale.set(size, size, 1);
    _mat4.compose(_pos, this.camera.quaternion, _scale);
    this.glowMesh.setMatrixAt(idx, _mat4);
    _color.setRGB(r * a, g * a, b * a);
    this.glowMesh.setColorAt(idx, _color);
  }

  pushStreak(x, y, h, dx, dy, dh, width, halfLen, r, g, b, a = 1) {
    if (this.streakCount >= MAX_STREAKS) return;
    const idx = this.streakCount++;
    _pos.set(x - 320, h, y);
    _dir.set(dx, dh, dy).normalize();
    _side.crossVectors(_dir, _up);
    if (_side.lengthSq() < 1e-5) _side.set(1, 0, 0);
    else _side.normalize();
    _realUp.crossVectors(_side, _dir).normalize();
    _rotMat.makeBasis(_side, _realUp, _dir);
    _quat.setFromRotationMatrix(_rotMat);
    _scale.set(width, 1, halfLen);
    _mat4.compose(_pos, _quat, _scale);
    this.streakMesh.setMatrixAt(idx, _mat4);
    _color.setRGB(r * a * 1.25, g * a * 1.25, b * a * 1.25);
    this.streakMesh.setColorAt(idx, _color);
  }

  pushRing(x, y, radius, r, g, b, a = 1) {
    if (this.ringCount >= MAX_RINGS) return;
    const idx = this.ringCount++;
    _pos.set(x - 320, 2.0, y);
    _quat.identity();
    _scale.set(radius, 1, radius);
    _mat4.compose(_pos, _quat, _scale);
    this.ringMesh.setMatrixAt(idx, _mat4);
    _color.setRGB(r * a, g * a, b * a);
    this.ringMesh.setColorAt(idx, _color);
  }

  _uploadInstanced(im, count) {
    im.count = count;
    if (count > 0) {
      im.instanceMatrix.clearUpdateRanges();
      im.instanceMatrix.addUpdateRange(0, count * 16);
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) {
        im.instanceColor.clearUpdateRanges();
        im.instanceColor.addUpdateRange(0, count * 3);
        im.instanceColor.needsUpdate = true;
      }
    }
  }

  render() {
    if (!this.supported) return;

    const roadOffset = (this.scroll / 360) % 1;
    this.roadTex.map.offset.y = roadOffset;
    this.upgradeTex.map.offset.y = roadOffset;

    this.waterTex.map.offset.y = (this.scroll / 1200 + this.time * 0.015) % 1;
    this.waterTex.map.offset.x = Math.sin(this.time * 0.25) * 0.04;

    this.sunLight.intensity = 2.35 + this.overdrive * 0.5;

    for (let i = 0; i < this.meshList.length; i++) {
      this._uploadInstanced(this.meshList[i].mesh, this.meshList[i].count);
    }
    this._uploadInstanced(this.shadowMesh, this.shadowCount);
    this._uploadInstanced(this.glowMesh, this.glowCount);
    this._uploadInstanced(this.streakMesh, this.streakCount);
    this._uploadInstanced(this.ringMesh, this.ringCount);

    this.renderer.render(this.scene, this.camera);
  }
}
