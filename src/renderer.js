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

const MAX_MESH_INST = 2000;
const MAX_SHADOWS = 2200;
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
const _cSkyBase = new THREE.Color('#ffffff');
const _cSkyDanger = new THREE.Color('#9c4458');
const _cFogBase = new THREE.Color('#d4c6ab');
const _cFogDanger = new THREE.Color('#6b2a3b');
const _cSunBase = new THREE.Color('#ffe7c2');
const _cSunDanger = new THREE.Color('#ff8a6b');
const _cFillBase = new THREE.Color('#6ba8ff');
const _cFillDanger = new THREE.Color('#d84bff');
const _cBcnBase = new THREE.Color('#ffe37a');
const _cBcnDanger = new THREE.Color('#ff2e58');
const _cTmp = new THREE.Color();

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
    this.portalSurge = 0;
    this._portalSpin = 0;
    this._lastRenderTime = 0;
    this.biomeColor = new THREE.Color('#ffe7c2');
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

    // Fast BasicShadowMap (1024x1024, tightly fitted to bridge) — crisp grounded shadows in Firefox
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#8fb6d8');
    // Push horizon fog past the Rift Portal (z = -1050) so the portal stands out crisply while hiding the -2800 bridge end!
    this.scene.fog = new THREE.Fog('#d4c6ab', 1850, 3650);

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
    // Sculptural warm-key / cool-fill lighting rig (avoids flat washed-out 4.1 intensity)
    this.hemiLight = new THREE.HemisphereLight('#b8dcff', '#614933', 0.68);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffe7c2', 1.85);
    this.sunLight.position.set(440, 620, 460);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 150;
    this.sunLight.shadow.camera.far = 2100;
    this.sunLight.shadow.camera.left = -360;
    this.sunLight.shadow.camera.right = 360;
    this.sunLight.shadow.camera.top = 700;
    this.sunLight.shadow.camera.bottom = -460;
    this.sunLight.shadow.bias = -0.0012;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
    this.sunLight.target.position.set(0, 0, 140);

    // Cool rear-left rim fill light to separate dark silhouettes from the deck
    this.fillLight = new THREE.DirectionalLight('#6ba8ff', 0.42);
    this.fillLight.position.set(-420, 320, -450);
    this.scene.add(this.fillLight);
  }

  _initEnvironment() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.roadTex = createRoadTextures(maxAniso);
    this.waterTex = createCanyonWaterTextures();
    this.cliffTex = createCliffTextures();

    // 1-Draw-Call Vertex-Colored Sky Dome (warm dusty horizon -> crisp muted-blue zenith)
    const skyGeo = new THREE.SphereGeometry(2800, 20, 12);
    const skyPos = skyGeo.attributes.position;
    const skyCols = new Float32Array(skyPos.count * 3);
    const cH = new THREE.Color('#dfd1b5');
    const cM = new THREE.Color('#8fb6d8');
    const cZ = new THREE.Color('#4876a8');
    const cTmp = new THREE.Color();
    for (let i = 0; i < skyPos.count; i++) {
      const ny = Math.max(0, skyPos.getY(i) / 2800);
      if (ny < 0.28) cTmp.copy(cH).lerp(cM, ny / 0.28);
      else cTmp.copy(cM).lerp(cZ, Math.min(1, (ny - 0.28) / 0.65));
      skyCols[i * 3] = cTmp.r;
      skyCols[i * 3 + 1] = cTmp.g;
      skyCols[i * 3 + 2] = cTmp.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(skyCols, 3));
    const skyDome = new THREE.Mesh(
      skyGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
    );
    this.scene.add(skyDome);
    this.skyDome = skyDome;

    // Crisp procedural mechanical chevron conveyor belt texture (recessed edges + metallic slats + cyan chevrons)
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 256;
    const cctx = cv.getContext('2d');
    cctx.fillStyle = '#2a313b';
    cctx.fillRect(0, 0, 256, 256);
    const gL = cctx.createLinearGradient(0, 0, 28, 0);
    gL.addColorStop(0, 'rgba(0,0,0,0.65)'); gL.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = gL; cctx.fillRect(0, 0, 28, 256);
    const gR = cctx.createLinearGradient(256, 0, 228, 0);
    gR.addColorStop(0, 'rgba(0,0,0,0.65)'); gR.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = gR; cctx.fillRect(228, 0, 28, 256);
    for (let y = 0; y < 256; y += 32) {
      cctx.fillStyle = '#3e4856';
      cctx.fillRect(14, y, 228, 6);
      cctx.fillStyle = 'rgba(0,0,0,0.45)';
      cctx.fillRect(14, y + 6, 228, 3);
    }
    cctx.strokeStyle = 'rgba(79, 210, 255, 0.55)';
    cctx.lineWidth = 10;
    cctx.lineCap = 'round';
    for (let y = 40; y < 256; y += 128) {
      cctx.beginPath();
      cctx.moveTo(64, y - 22); cctx.lineTo(128, y + 18); cctx.lineTo(192, y - 22);
      cctx.stroke();
    }
    const convMap = new THREE.CanvasTexture(cv);
    convMap.wrapS = convMap.wrapT = THREE.RepeatWrapping;
    convMap.anisotropy = maxAniso;
    convMap.colorSpace = THREE.SRGBColorSpace;
    this.upgradeTex = { map: convMap };

    // Muted warm sandstone deck with vertex-color curb AO so gold/orange squads & pickups pop cleanly
    const roadMat = new THREE.MeshLambertMaterial({ map: this.roadTex.map, vertexColors: true, color: '#cabca4' });
    const upgradeMat = new THREE.MeshLambertMaterial({ map: this.upgradeTex.map });
    const underMat = new THREE.MeshLambertMaterial({ color: '#3a3d42' });
    const railMat = new THREE.MeshLambertMaterial({ color: '#525760' });
    const railCapMat = new THREE.MeshLambertMaterial({ color: '#737982' });
    const tieMat = new THREE.MeshLambertMaterial({ color: '#2d3138' });

    // Split-Bridge Layout extending far into the horizon mist (-2800) so the back end is never visible!
    const farZ = -2800;
    const splitZ = DIVIDER_Y_MAX;
    const upperLen = splitZ - farZ;
    const upperCenterZ = farZ + upperLen * 0.5;
    const foreLen = 1200 - splitZ;
    const foreCenterZ = splitZ + foreLen * 0.5;

    const tileSize = 360;
    const buildDeckGeo = (w, len, cx, cz) => {
      const geo = new THREE.PlaneGeometry(w, len, 8, 1);
      geo.rotateX(-Math.PI * 0.5);
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), pz = pos.getZ(i);
        uv.setXY(i, (px + cx) / tileSize, -(pz + cz) / tileSize);
        const nx = (px / w) + 0.5;
        let shade = 1.0;
        if (nx < 0.14) shade = 0.68 + (nx / 0.14) * 0.32;
        if (nx > 0.86) shade = Math.min(shade, 0.68 + ((1 - nx) / 0.14) * 0.32);
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = shade;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      uv.needsUpdate = true;
      return geo;
    };

    // 1A. Left Combat Deck (wx: -325..+46 -> width 371)
    const leftDeck = new THREE.Mesh(buildDeckGeo(371, upperLen, -139.5, upperCenterZ), roadMat);
    leftDeck.position.set(-139.5, 0, upperCenterZ);
    leftDeck.receiveShadow = true;
    this.scene.add(leftDeck);

    const leftUnder = new THREE.Mesh(new THREE.BoxGeometry(375, 52, upperLen), underMat);
    leftUnder.position.set(-141.5, -27, upperCenterZ);
    this.scene.add(leftUnder);

    // 1B. Right Upgrade/Weapon Deck (wx: +74..+325 -> width 251)
    const rightDeck = new THREE.Mesh(buildDeckGeo(251, upperLen, 199.5, upperCenterZ), roadMat);
    rightDeck.position.set(199.5, 0, upperCenterZ);
    rightDeck.receiveShadow = true;
    this.scene.add(rightDeck);

    const rightUnder = new THREE.Mesh(new THREE.BoxGeometry(255, 52, upperLen), underMat);
    rightUnder.position.set(201.5, -27, upperCenterZ);
    this.scene.add(rightUnder);

    // 1B-ii. Flush Mechanical Conveyor Belt running the entire length of the Right Deck down off-screen
    // (Canyon divider wall stays at splitZ so the squad can step freely onto the foreground conveyor!)
    const convW = 186;
    const convCenterX = 199.5;
    const convEndZ = 1200;
    const convLen = convEndZ - farZ;
    const convCenterZ = farZ + convLen * 0.5;

    const convGeo = new THREE.PlaneGeometry(convW, convLen);
    convGeo.rotateX(-Math.PI * 0.5);
    const cUv = convGeo.attributes.uv;
    for (let i = 0; i < cUv.count; i++) {
      cUv.setY(i, cUv.getY(i) * (convLen / 220));
    }
    cUv.needsUpdate = true;
    const convBelt = new THREE.Mesh(convGeo, upgradeMat);
    convBelt.position.set(convCenterX, 0.9, convCenterZ);
    convBelt.receiveShadow = true;
    this.scene.add(convBelt);

    // Flush slim steel conveyor edge trim strips along both sides of the full-length belt
    const convSideGeo = new THREE.BoxGeometry(6, 3.2, convLen);
    for (const sx of [convCenterX - convW * 0.5 - 2, convCenterX + convW * 0.5 + 2]) {
      const sRail = new THREE.Mesh(convSideGeo, railMat);
      sRail.position.set(sx, 1.6, convCenterZ);
      this.scene.add(sRail);
    }

    // 1C. Unified Foreground Concourse (wx: -325..+325 -> width 650, wz: splitZ..1200)
    const foreDeck = new THREE.Mesh(buildDeckGeo(650, foreLen, 0, foreCenterZ), roadMat);
    foreDeck.position.set(0, 0, foreCenterZ);
    foreDeck.receiveShadow = true;
    this.scene.add(foreDeck);

    const foreUnder = new THREE.Mesh(new THREE.BoxGeometry(676, 52, foreLen), underMat);
    foreUnder.position.set(0, -27, foreCenterZ);
    this.scene.add(foreUnder);

    // Outer bridge guardrails (extending all the way to farZ = -2800)
    const fullBridgeLen = 1200 - farZ;
    const fullBridgeCenterZ = farZ + fullBridgeLen * 0.5;
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(24, 26, fullBridgeLen), railMat);
      rail.position.set(side * 334, 11, fullBridgeCenterZ);
      rail.castShadow = true;
      rail.receiveShadow = true;
      this.scene.add(rail);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(28, 5, fullBridgeLen), railCapMat);
      cap.position.set(side * 334, 25, fullBridgeCenterZ);
      this.scene.add(cap);
    }

    // Static Instanced Bridge Architecture: Repeating Parapet Stanchions, Warm Beacons, Support Piers & Cross-Beams
    const stanZs = [];
    for (let z = 780; z >= farZ + 100; z -= 220) stanZs.push(z);
    const stanIM = new THREE.InstancedMesh(new THREE.BoxGeometry(36, 46, 36), railCapMat, stanZs.length * 2);
    this.beaconMat = new THREE.MeshBasicMaterial({ color: '#ffe37a' });
    const bcnIM = new THREE.InstancedMesh(new THREE.BoxGeometry(10, 10, 10), this.beaconMat, stanZs.length * 2);
    stanIM.castShadow = true;
    let si = 0;
    for (const z of stanZs) {
      for (const sx of [-334, 334]) {
        _mat4.makeTranslation(sx, 22, z);
        stanIM.setMatrixAt(si, _mat4);
        _mat4.makeTranslation(sx, 50, z);
        bcnIM.setMatrixAt(si, _mat4);
        si++;
      }
    }
    stanIM.instanceMatrix.needsUpdate = true;
    bcnIM.instanceMatrix.needsUpdate = true;
    this.scene.add(stanIM);
    this.scene.add(bcnIM);

    const pierZs = stanZs.filter((_, idx) => idx % 2 === 0);
    const pierIM = new THREE.InstancedMesh(new THREE.BoxGeometry(46, 230, 56), underMat, pierZs.length * 3);
    const braceIM = new THREE.InstancedMesh(new THREE.BoxGeometry(680, 18, 28), railMat, pierZs.length);
    let pi = 0, bi = 0;
    for (const z of pierZs) {
      for (const px of [-290, 60, 290]) {
        _mat4.makeTranslation(px, -140, z);
        pierIM.setMatrixAt(pi++, _mat4);
      }
      _mat4.makeTranslation(0, -40, z);
      braceIM.setMatrixAt(bi++, _mat4);
    }
    pierIM.instanceMatrix.needsUpdate = true;
    braceIM.instanceMatrix.needsUpdate = true;
    this.scene.add(pierIM);
    this.scene.add(braceIM);

    // Distant fog-faded monolith spires for canyon parallax scale
    const spireMat = new THREE.MeshLambertMaterial({ color: '#788492' });
    const spireDefs = [
      [-920, -1450, 160, 680], [-640, -1650, 120, 520], [720, -1520, 150, 620],
      [980, -1320, 180, 540], [-1150, -900, 140, 420], [1120, -950, 160, 460],
    ];
    for (const [x, z, w, h] of spireDefs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), spireMat);
      m.position.set(x, h * 0.5 - 240, z);
      this.scene.add(m);
    }

    // 1D. Colossal Animated Rift Portal Archway at the far end of the Left Combat Deck (z = -1050)
    const portalX = -139.5;
    const portalZ = -1050;
    const portalGroup = new THREE.Group();
    portalGroup.position.set(portalX, 0, portalZ);

    const pObsidian = new THREE.MeshLambertMaterial({ color: '#1b1d28' });
    const pGold = new THREE.MeshLambertMaterial({ color: '#d8a63c' });
    const pRuneGlow = new THREE.MeshBasicMaterial({ color: '#ff3878' });
    const pVioletGlow = new THREE.MeshBasicMaterial({ color: '#c855ff' });

    // Twin stepped obsidian monolithic pillars flanking the 370u Left Combat Deck
    for (const side of [-1, 1]) {
      const px = side * 172;
      const base = new THREE.Mesh(new THREE.BoxGeometry(62, 48, 66), pObsidian);
      base.position.set(px, 24, 0); portalGroup.add(base);
      const col = new THREE.Mesh(new THREE.BoxGeometry(46, 260, 48), pObsidian);
      col.position.set(px, 155, 0); portalGroup.add(col);
      // Burnished gold trim collars & glowing vertical rune strips
      const trimLow = new THREE.Mesh(new THREE.BoxGeometry(56, 12, 56), pGold);
      trimLow.position.set(px, 52, 0); portalGroup.add(trimLow);
      const trimHigh = new THREE.Mesh(new THREE.BoxGeometry(56, 14, 56), pGold);
      trimHigh.position.set(px, 272, 0); portalGroup.add(trimHigh);
      const rune = new THREE.Mesh(new THREE.BoxGeometry(10, 195, 52), pRuneGlow);
      rune.position.set(px - side * 12, 158, 2); portalGroup.add(rune);
      // Angled obsidian + gold horn spire crowning each pillar
      const horn = new THREE.Mesh(new THREE.ConeGeometry(28, 120, 4), pObsidian);
      horn.position.set(px + side * 14, 336, 0);
      horn.rotation.z = side * -0.26;
      portalGroup.add(horn);
      const hornTip = new THREE.Mesh(new THREE.ConeGeometry(12, 52, 4), pGold);
      hornTip.position.set(px + side * 24, 382, 0);
      hornTip.rotation.z = side * -0.26;
      portalGroup.add(hornTip);
    }

    // Massive overhead keystone arch lintel + glowing violet crest crystal
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(396, 46, 54), pObsidian);
    lintel.position.set(0, 286, 0); portalGroup.add(lintel);
    const lintelGold = new THREE.Mesh(new THREE.BoxGeometry(408, 10, 60), pGold);
    lintelGold.position.set(0, 262, 0); portalGroup.add(lintelGold);
    const keystone = new THREE.Mesh(new THREE.BoxGeometry(84, 72, 64), pObsidian);
    keystone.position.set(0, 304, 4); portalGroup.add(keystone);
    const crownGem = new THREE.Mesh(new THREE.OctahedronGeometry(28, 0), pRuneGlow);
    crownGem.position.set(0, 314, 24);
    crownGem.scale.set(0.85, 1.45, 0.85);
    portalGroup.add(crownGem);
    this.portalGem = crownGem;

    // Procedural Swirling Void-Rift Vortex Texture (crimson-violet spiral energy)
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 256; pCanvas.height = 256;
    const pctx = pCanvas.getContext('2d');
    const rg = pctx.createRadialGradient(128, 128, 8, 128, 128, 126);
    rg.addColorStop(0.0, 'rgba(255, 235, 250, 1.0)');
    rg.addColorStop(0.22, 'rgba(255, 58, 120, 0.96)');
    rg.addColorStop(0.55, 'rgba(148, 36, 224, 0.88)');
    rg.addColorStop(0.82, 'rgba(42, 10, 72, 0.72)');
    rg.addColorStop(1.0, 'rgba(12, 4, 24, 0.0)');
    pctx.fillStyle = rg;
    pctx.fillRect(0, 0, 256, 256);
    // Spiral energy arms
    pctx.save();
    pctx.translate(128, 128);
    for (let arm = 0; arm < 6; arm++) {
      pctx.rotate((Math.PI * 2) / 6);
      pctx.strokeStyle = arm % 2 === 0 ? 'rgba(255, 130, 180, 0.75)' : 'rgba(180, 95, 255, 0.65)';
      pctx.lineWidth = 10;
      pctx.lineCap = 'round';
      pctx.beginPath();
      for (let t = 0; t <= 1; t += 0.05) {
        const ang = t * 2.4;
        const rad = 12 + t * 102;
        const x = Math.cos(ang) * rad;
        const y = Math.sin(ang) * rad;
        if (t === 0) pctx.moveTo(x, y);
        else pctx.lineTo(x, y);
      }
      pctx.stroke();
    }
    pctx.restore();
    const portalTex = new THREE.CanvasTexture(pCanvas);
    portalTex.colorSpace = THREE.SRGBColorSpace;

    // Outer dark void backing + rotating swirling rift disc + counter-rotating bright inner core
    const voidBack = new THREE.Mesh(
      new THREE.PlaneGeometry(318, 260),
      new THREE.MeshBasicMaterial({ color: '#12051f', transparent: true, opacity: 0.92, side: THREE.DoubleSide })
    );
    voidBack.position.set(0, 132, -8);
    portalGroup.add(voidBack);

    const vortexOuter = new THREE.Mesh(
      new THREE.PlaneGeometry(324, 268),
      new THREE.MeshBasicMaterial({ map: portalTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    vortexOuter.position.set(0, 134, 2);
    vortexOuter.renderOrder = 1;
    portalGroup.add(vortexOuter);
    this.portalOuter = vortexOuter;

    const vortexInner = new THREE.Mesh(
      new THREE.PlaneGeometry(210, 178),
      new THREE.MeshBasicMaterial({ map: portalTex, color: '#ff88bb', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    vortexInner.position.set(0, 134, 6);
    vortexInner.renderOrder = 2;
    portalGroup.add(vortexInner);
    this.portalInner = vortexInner;

    // Glowing rift energy spill on the stone bridge floor in front of the portal threshold
    const floorSpill = new THREE.Mesh(
      new THREE.PlaneGeometry(330, 180),
      new THREE.MeshBasicMaterial({ map: portalTex, color: '#ff3878', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    floorSpill.rotation.x = -Math.PI * 0.5;
    floorSpill.position.set(0, 1.4, 72);
    portalGroup.add(floorSpill);
    this.portalSpill = floorSpill;

    // Glowing threshold bar
    const threshBar = new THREE.Mesh(new THREE.BoxGeometry(316, 6, 14), pVioletGlow);
    threshBar.position.set(0, 3, 4);
    portalGroup.add(threshBar);

    this.scene.add(portalGroup);

    // Inner Canyon Gap Curbs + Glowing Lane Trim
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

    const seamPlate = new THREE.Mesh(new THREE.BoxGeometry(44, 4, 16), railCapMat);
    seamPlate.position.set(60, 1.5, splitZ);
    this.scene.add(seamPlate);
    const bollardGeo = new THREE.CylinderGeometry(6, 7, 16, 6);
    for (const bx of [43, 77]) {
      const bol = new THREE.Mesh(bollardGeo, railCapMat);
      bol.position.set(bx, 8, splitZ + 2);
      this.scene.add(bol);
    }

    const tieGeo = new THREE.BoxGeometry(34, 9, 14);
    for (let tz = splitZ - 110; tz >= farZ + 100; tz -= 220) {
      const tie = new THREE.Mesh(tieGeo, tieMat);
      tie.position.set(60, -18, tz);
      this.scene.add(tie);
    }

    // 2. Darker teal-olive canyon water below + Soft Bridge Shadow plane grounding the 240u drop!
    const waterMat = new THREE.MeshLambertMaterial({ map: this.waterTex.map, color: '#3f5e56' });
    const waterGeo = new THREE.PlaneGeometry(5400, 5600);
    waterGeo.rotateX(-Math.PI * 0.5);
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.set(0, -240, -800);
    water.receiveShadow = false;
    this.scene.add(water);

    const waterShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(760, fullBridgeLen),
      new THREE.MeshBasicMaterial({ color: '#081014', transparent: true, opacity: 0.48, depthWrite: false })
    );
    waterShadow.rotation.x = -Math.PI * 0.5;
    waterShadow.position.set(-40, -238, fullBridgeCenterZ);
    this.scene.add(waterShadow);

    // 3. Stepped Strata Canyon Cliffs with wet darkened shoreline extending into horizon mist
    const cliffMat = new THREE.MeshLambertMaterial({ map: this.cliffTex.map, vertexColors: true, color: '#9c8c72' });
    for (const side of [-1, 1]) {
      const cliffGeo = new THREE.PlaneGeometry(960, 5200, 7, 22);
      cliffGeo.rotateX(-Math.PI * 0.5);
      const posAttr = cliffGeo.attributes.position;
      const colAttr = new Float32Array(posAttr.count * 3);
      for (let i = 0; i < posAttr.count; i++) {
        const px = posAttr.getX(i), pz = posAttr.getZ(i);
        const t = side < 0 ? (480 - px) / 960 : (px + 480) / 960;
        const stepped = Math.floor(t * 4.5) / 4.5 * 0.65 + t * 0.35;
        const h = -245 + stepped * 430 + Math.sin(pz * 0.008 + px * 0.02) * 28;
        posAttr.setY(i, h);
        const wet = Math.max(0.45, Math.min(1.0, (h + 245) / 140));
        colAttr[i * 3] = colAttr[i * 3 + 1] = colAttr[i * 3 + 2] = wet;
      }
      cliffGeo.setAttribute('color', new THREE.BufferAttribute(colAttr, 3));
      cliffGeo.computeVertexNormals();
      const cliff = new THREE.Mesh(cliffGeo, cliffMat);
      cliff.position.set(side * 830, 0, -900);
      this.scene.add(cliff);
    }
  }

  _initInstancedMeshes() {
    // Fast MeshLambertMaterial with 1-ALU alpha tint-masking so sculpted gold/steel/visor accents stay crisp!
    const armorMat = new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true });
    armorMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        #if defined( USE_COLOR_ALPHA ) && defined( USE_INSTANCING_COLOR )
          // Undo default full multiply and apply selective alpha tint-mask (a=1 team armor, a=0 pure gold/steel/visor)
          vColor.xyz = color.rgb;
          float flashBoost = max( 1.0, max( instanceColor.r, max( instanceColor.g, instanceColor.b ) ) );
          vec3 instTint = mix( vec3( 1.0 ), instanceColor.rgb, color.a );
          vColor.xyz *= mix( vec3( flashBoost ), instTint, step( flashBoost, 1.05 ) );
        #endif`
      );
    };

    const defs = {
      trooper: { geo: buildTrooperGeometry(), mat: armorMat, max: 96, cast: true },
      knight: { geo: buildKnightGeometry(), mat: armorMat, max: MAX_MESH_INST, cast: false },
      boss_knight: { geo: buildBossKnightGeometry(), mat: armorMat, max: 400, cast: true },
      enemy_drone: { geo: buildKnightGeometry(), mat: armorMat, max: 900, cast: false },
      enemy_pod: { geo: buildKnightGeometry(), mat: armorMat, max: 700, cast: false },
      enemy_summoner: { geo: buildBossKnightGeometry(), mat: armorMat, max: 200, cast: false },
      enemy_colossus: { geo: buildBossKnightGeometry(), mat: armorMat, max: 24, cast: true },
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
      'enemy_drone', 'enemy_pod', 'enemy_summoner', 'enemy_colossus',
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

    // Push grounded elliptical contact shadow for non-shadow-casting units AND far Colossi/Bosses outside the shadow-map frustum (y < -280)
    if (
      this.shadowCount < MAX_SHADOWS &&
      (kind === 'knight' || kind === 'enemy_drone' || kind === 'enemy_pod' || kind === 'enemy_summoner' || kind === 'gate_post'
        || ((kind === 'enemy_colossus' || kind === 'boss_knight') && y < -280))
    ) {
      const sIdx = this.shadowCount++;
      const rad = sx * 0.68;
      _pos.set(x - 320 - rad * 0.24, 0.55, y - rad * 0.22);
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

  setBiome(biome) {
    if (biome && biome.accent) {
      this.biomeColor.set(biome.accent);
    }
  }

  triggerPortalSurge(amount = 1.0) {
    this.portalSurge = Math.min(1.6, Math.max(this.portalSurge, amount));
  }

  render() {
    if (!this.supported) return;

    const dt = clamp(this.time - this._lastRenderTime, 0, 0.05);
    this._lastRenderTime = this.time;
    this.portalSurge = Math.max(0, this.portalSurge - dt * 0.72);

    // Keep the stone bridge road completely static so enemies visibly march toward the squad;
    // scroll ONLY the right-side mechanical conveyor belt in exact sync with the 68 u/s gates!
    this.roadTex.map.offset.y = 0;
    this.upgradeTex.map.offset.y = (this.time * (68 / 220)) % 1;

    // Gentle natural river drift beneath the static stone bridge
    this.waterTex.map.offset.y = (this.time * 0.025) % 1;
    this.waterTex.map.offset.x = Math.sin(this.time * 0.25) * 0.03;

    // Reactive Atmosphere: biome tinting + bossDanger crimson tension + Overdrive golden surge
    const dng = clamp(this.bossDanger, 0, 1);
    const od = clamp(this.overdrive, 0, 1);
    if (this.skyDome) {
      _cTmp.copy(_cSkyBase).lerp(this.biomeColor, 0.14).lerp(_cSkyDanger, dng * 0.36);
      if (od > 0.01) _cTmp.lerp(_cBcnBase, od * 0.16);
      this.skyDome.material.color.copy(_cTmp);
    }
    this.scene.fog.color.copy(_cFogBase).lerp(this.biomeColor, 0.16).lerp(_cFogDanger, dng * 0.34);
    this.sunLight.color.copy(_cSunBase).lerp(_cSunDanger, dng * 0.42);
    this.sunLight.intensity = 1.85 + od * 0.45 - dng * 0.22;
    this.fillLight.color.copy(_cFillBase).lerp(this.biomeColor, 0.22).lerp(_cFillDanger, dng * 0.65);
    this.fillLight.intensity = 0.42 + dng * 0.36 + od * 0.15;
    if (this.beaconMat) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * (dng > 0.2 ? 9.5 : 2.8));
      this.beaconMat.color.copy(_cBcnBase).lerp(this.biomeColor, 0.25).lerp(_cBcnDanger, dng * (0.55 + 0.45 * pulse));
    }

    // Living Rift Portal: spin, scale & floor spill surge dramatically when Colossi or Bosses emerge!
    const surge = Math.max(this.portalSurge, dng * 0.65);
    this._portalSpin += dt * (1.15 + surge * 3.8);
    if (this.portalOuter) {
      this.portalOuter.rotation.z = this._portalSpin;
      const pScale = 0.96 + Math.sin(this.time * 3.8) * 0.05 + surge * 0.20;
      this.portalOuter.scale.set(pScale, pScale, 1);
    }
    if (this.portalInner) {
      this.portalInner.rotation.z = -this._portalSpin * 1.85;
      const iScale = 0.92 + Math.cos(this.time * 5.2) * 0.08 + surge * 0.28;
      this.portalInner.scale.set(iScale, iScale, 1);
    }
    if (this.portalGem) {
      this.portalGem.rotation.y = this.time * (2.4 + surge * 4.2);
      this.portalGem.position.y = 314 + Math.sin(this.time * 4.0) * (6 + surge * 8);
      const gs = 1 + surge * 0.35;
      this.portalGem.scale.set(0.85 * gs, 1.45 * gs, 0.85 * gs);
    }
    if (this.portalSpill) {
      this.portalSpill.material.opacity = clamp(0.42 + Math.sin(this.time * 4.5) * 0.14 + surge * 0.38, 0.25, 0.96);
    }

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
