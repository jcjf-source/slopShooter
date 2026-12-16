import { EnergyBatch } from './energy.js';
import { kitModel } from './kitModels.js';
import { WEAPONS } from './data.js';
import * as THREE from 'three';
import { clamp, BIOMES } from './utils.js';
import { trooper, invader, guardian, specialist } from './legion.js';
import { Foundry } from './foundry.js';
import { Atmosphere, RenderBudget } from './atmosphere.js';
import { armourMaterial, crowdGeometry, finishArmour } from './crowd.js';
import {
  createShadowBlobTexture,
  createGateCurtainTexture,
  createGlowTexture,
  createRingTexture,
} from './textures.js';
import {
  buildKnightGeometry,
  buildBossKnightGeometry,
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
    this._lastRenderTime = 0;
    this.budget = new RenderBudget();
    this.qualityLevel = this.budget.level;
    this.camPos = [0, 560, 1340];

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      this.supported = false;
      return;
    }

    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = this.qualityLevel===2;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#223d48');
    this.scene.fog = new THREE.Fog('#8196a2', 1600, 4100);
    this.camera = new THREE.PerspectiveCamera(50, 1, 25, 5000);
    this.gltfLoader = null;
    this.world = new Foundry(this.scene, this.renderer);
    this.atmosphere = new Atmosphere(this.renderer, this.world.uniforms);
    this._initInstancedMeshes();
    this._initGateCurtains();
    this._initEnergyLayers();
    this.energy = new EnergyBatch(this.scene, this.world.uniforms.uTime);
    this._loadBlenderModels();
    this.updateCamera(200);
  }

  setSplit(value) {
    this.split=value;
    this.world?.setSplit(value);
  }

  getSurfaceHeight(x) {
    if(this.split)return Math.abs(x-320)<60?.8:0;
    return x > 420 && x < 617 ? .8 : 0;
  }

  flash(x,y,color,energy=1) {
    this.world?.flash(x,y,color[0],color[1],color[2],energy);
  }

  _initInstancedMeshes() {
    const armorMat = armourMaterial();
    const crowdMat = armourMaterial(true);
    const rig=armourMaterial(false,this.world.uniforms.uTime);
    const defs = {
      crowd: { geo: crowdGeometry(), mat: crowdMat, max: MAX_MESH_INST, cast: false },
      flying: { geo: crowdGeometry(true), mat: crowdMat, max: MAX_MESH_INST, cast: false },
      trooper: { geo: trooper(), mat: rig, max: 96, cast: true },
      knight: { geo: invader(), mat: rig, max: 128, cast: false },
      boss_knight: { geo: invader(true), mat: rig, max: 128, cast: true },
      enemy_drone: { geo: buildKnightGeometry(), mat: armorMat, max: 900, cast: false },
      enemy_pod: { geo: buildKnightGeometry(), mat: armorMat, max: 700, cast: false },
      enemy_summoner: { geo: buildBossKnightGeometry(), mat: armorMat, max: 200, cast: false },
      enemy_custodian: { geo: specialist('custodian'), mat: rig, max: 2, cast: true },
      enemy_harrier: { geo: specialist('harrier'), mat: rig, max: 2, cast: true },
      enemy_leech: { geo: specialist('leech'), mat: rig, max: 2, cast: true },
      enemy_bellkeeper: { geo: specialist('bellkeeper'), mat: rig, max: 2, cast: true },
      enemy_colossus: { geo: guardian("siege"), mat: rig, max: 8, cast: true },
      proj_rocket: { geo: buildProjectileRocketGeometry(), mat: armorMat, max: 320, cast: false },
      gate_post: { geo: buildGatePostGeometry(), mat: armorMat, max: 64, cast: false },
      box: { geo: buildBoxGeometry(), mat: armorMat, max: 128, cast: false },
      diamond: { geo: buildDiamondGeometry(), mat: armorMat, max: 780, cast: false },
      prism: { geo: buildPrismGeometry(), mat: armorMat, max: 64, cast: false },
      cylinder: { geo: buildCylinderGeometry(), mat: armorMat, max: 64, cast: false },
    };

    for(const w of WEAPONS) defs['wep_'+w.id]={geo:kitModel(w.id),mat:rig,max:80,cast:false};
    for(const id of ['behemoth','hive','warmachine','reaper','colossus','singularity']){
      defs['guardian_'+id]={geo:guardian(id),mat:rig,max:1,cast:true};
    }
    this.meshes = {};
    this.meshList = [];
    for (const [kind, def] of Object.entries(defs)) {
      if(def.mat===rig) {
        const march=new THREE.InstancedBufferAttribute(new Float32Array(def.max),1);
        def.geo.setAttribute('march',march.setUsage(THREE.DynamicDrawUsage));
      }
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
      this.gltfLoader = new THREE.GLTFLoader();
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
    finishArmour(kind, geo);
    slot.mesh.geometry.dispose();
    slot.mesh.geometry = geo;
  }

  _loadBlenderModels() {
    const models = [
      'enemy_drone', 'enemy_pod', 'enemy_summoner',
      'proj_rocket',
    ];
    for (const kind of models) {
      this.registerModel(kind, `./assets/models/${kind}.glb`).catch(() => console.warn(`Using embedded geometry for ${kind}`));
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

  setQuality(mode) {
    this.budget.choose(mode);
    this.resize(this.cssWidth,this.cssHeight,true);
  }

  sampleFrame(dt) {
    if(this.supported && this.budget.sample(dt)) this.resize(this.cssWidth,this.cssHeight,true);
  }

  resize(cssWidth, cssHeight, force=false) {
    this.qualityLevel=this.budget.level;
    this.dpr = this.budget.resolution(cssWidth, cssHeight);
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    const w = Math.max(2, Math.floor(cssWidth * this.dpr));
    const h = Math.max(2, Math.floor(cssHeight * this.dpr));
    if (!force && w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    if (this.supported) {
      this.renderer.shadowMap.enabled = this.qualityLevel===2;
      this.renderer.setDrawingBufferSize(this.cssWidth,this.cssHeight,this.dpr);
      this.atmosphere.resize(w,h,this.qualityLevel);
    }
  }

  setBiome(biome) {
    this.world?.select(Math.max(0,BIOMES.indexOf(biome)));
  }

  updateCamera(squadX, shakeX = 0, shakeY = 0, range=false) {
    if (!this.supported) return;
    const aspect = this.cssWidth / this.cssHeight;
    const portrait=clamp((1.22-aspect)/.76,0,1);
    // Frame both banks on a narrow screen. Keep some follow for aiming.
    const camX=(squadX-320)*(this.split?.2:.24+portrait*.46)+shakeX*.54;
    this.camera.fov=49+portrait*23+(this.reducedMotion?0:this.overdrive*1.9);
    this.camera.aspect = aspect;
    // The extra row of range controls eats into the bottom of short displays.
    // Shift the optical centre, including 2D projection and pointer unprojection.
    const shift=range && this.cssWidth<740 && this.cssHeight>=536 ?
      clamp(177-this.cssHeight*.212,0,61):0;
    if(shift>0)this.camera.setViewOffset(this.cssWidth,this.cssHeight,0,shift,this.cssWidth,this.cssHeight);
    else if(this.camera.view?.enabled)this.camera.clearViewOffset();
    else this.camera.updateProjectionMatrix();
    this.camPos[0]=camX;
    this.camPos[1]=436+portrait*(this.split?442:379)+shakeY*.48;
    this.camPos[2]=1280+portrait*20;
    this.camera.position.set(...this.camPos);
    this.camera.lookAt(camX*(.33+.40*portrait),0,222+portrait*6);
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
      s: clamp(.5*this.cssHeight*this.camera.projectionMatrix.elements[5]/cw, 0.05, 3.0),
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
    this.details = 0;
    this.energy.count = 0;
    this.glowCount = 0;
    this.streakCount = 0;
    this.ringCount = 0;
  }

  pushMesh(kind, x, y, h, sx, sy, sz, rotY, r, g, b, a = 1, emissive = 0.25, rotX = 0, rotZ = 0, march=0) {
    const actor = kind==='knight' || kind==='boss_knight' || kind==='enemy_drone' || kind==='enemy_summoner' || kind==='enemy_pod';
    if (actor && sy<72) {
      // Reserve detailed geometry for the front ranks. Never remove a threat.
      const limit = this.qualityLevel===2 ? 94 : this.qualityLevel===1 ? 36 : 14;
      if (y < 338-this.qualityLevel*160 || this.details>=limit) {
        kind = kind==='enemy_drone' || kind==='enemy_summoner' ? 'flying' : 'crowd';
      } else this.details++;
    }
    const slot = this.meshes[kind];
    if (!slot || slot.count >= slot.max) return;
    const idx = slot.count++;
    slot.mesh.geometry.attributes.march?.setX(idx,march);

    _pos.set(x - 320, h, y);
    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _scale.set(sx, sy, sz);
    _mat4.compose(_pos, _quat, _scale);
    slot.mesh.setMatrixAt(idx, _mat4);

    const flash = emissive > 1.5 ? 1.0 + (emissive - 1.5) * 0.9 : 1.0;
    _color.setRGB(r * flash, g * flash, b * flash);
    slot.mesh.setColorAt(idx, _color);

    if (
      this.shadowCount < MAX_SHADOWS &&
      (actor || kind.startsWith('enemy_') || kind.startsWith('guardian_') || kind==='gate_post' || kind==='trooper')
    ) {
      const sIdx = this.shadowCount++;
      const rad = sx * (actor ? .84 : 1.1);
      _pos.set(x - 320 - rad * 0.24, 1.05, y - rad * 0.22);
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
    _color.setRGB(r * a * 1.65, g * a * 1.65, b * a * 1.65);
    this.glowMesh.setColorAt(idx, _color);
  }

  pushStreak(x, y, h, dx, dy, dh, width, halfLen, r, g, b, a = 1) {
    if (this.streakCount >= MAX_STREAKS) return;
    const idx = this.streakCount++;
    _pos.set(x - 320, h, y);
    _dir.set(dx, dh, dy).normalize();
    _side.crossVectors(_up, _dir);
    if (_side.lengthSq() < 1e-5) _side.set(1, 0, 0);
    else _side.normalize();
    _realUp.crossVectors(_dir, _side).normalize();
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
    im.visible = count > 0;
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

  triggerPortalSurge(amount = 1.0) {
    this.portalSurge = Math.min(1.6, Math.max(this.portalSurge, amount));
  }

  render() {
    if (!this.supported) return;

    const dt = clamp(this.time - this._lastRenderTime, 0, 0.05);
    this._lastRenderTime = this.time;
    this.portalSurge = Math.max(0, this.portalSurge - dt * 0.72);

    this.world.update(this,dt);

    for (let i = 0; i < this.meshList.length; i++) {
      const {mesh,count}=this.meshList[i];
      const march=mesh.geometry.attributes.march;
      if(march&&count)march.needsUpdate=true;
      this._uploadInstanced(mesh,count);
    }
    this._uploadInstanced(this.shadowMesh, this.shadowCount);
    this._uploadInstanced(this.glowMesh, this.glowCount);
    this._uploadInstanced(this.streakMesh, this.streakCount);
    this._uploadInstanced(this.ringMesh, this.ringCount);

    this.energy.upload();
    this.atmosphere.render(this.scene, this.camera, this.chromatic);
  }
}
