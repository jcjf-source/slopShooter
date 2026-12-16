import { SECTORS } from './routes.js';
import * as THREE from 'three';
import { TWIN, STANDARD } from './lanes.js';
import { DIVIDER_Y_MAX, clamp, lerp } from './utils.js';
import { deckMaterial, noiseTexture, studioProbe } from './surfaces.js';

// Sky, accent, rift, key, haze and precipitation for each ten-wave sector.
export const WORLDS = [
  ['#fffffe','#48e4ed','#ff642d','#ffdbab','#739098', 0],
  ['#e070fa','#ff75cb','#72ceff','#ffb7dd','#945896', 1],
  ['#69cfa5','#a3fc54','#dafc46','#ccf898','#518572', 2],
  ['#ff8446','#ffad48','#ff3212','#ffad71','#ae583a', 0],
  ['#886de8','#9583ff','#de48ff','#cacaff','#564b91', 3],
  ['#ed4450','#ff4569','#ff9140','#ffaba1','#913648', 0],
  ['#78dffc','#d4faff','#75aaff','#def7ff','#6c9db9', 3],
];

const SKY_MAPS = SECTORS.map(s=>s.art);

function makeUniforms() {
  return {
    uCity: {value: null},
    uNoise: {value: noiseTexture()},
    uSky: {value: new THREE.Color(WORLDS[0][0])},
    uArc: {value: new THREE.Color(WORLDS[0][1])},
    uRift: {value: new THREE.Color(WORLDS[0][2])},
    uMist: {value: new THREE.Color(WORLDS[0][4])},
    uSplit: {value:0}, uBank: {value:0},
    uRifts: {value:new THREE.Vector4(-140,158,211,-312)},
    uTime: {value: 0}, uFlare: {value: 0}, uDrive: {value: 0},
    uBurst: {value: new THREE.Vector4(0,0,145,0)}, uHit: {value: new THREE.Color(1,1,1)},
    uPan: {value: new THREE.Vector2(0,1)}, uWeather: {value: 0},
  };
}

function background(scene, uniforms) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
    uniforms, depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv=uv; gl_Position=vec4(position.xy,1.,1.); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D uCity, uNoise;
      uniform vec3 uSky,uMist,uRift;
      uniform float uTime, uFlare;
      uniform vec2 uPan;
      void main(){
        vec2 q=vUv-.5;
        // The panoramas are 16:9. A portrait camera sees a narrower
        // section of the skyline at the same scale as the horizon.
        float shape=uPan.y/(1672./941.);
        vec2 crop=min(vec2(1.),vec2(shape,1./shape))*.964;
        float travel=min(.5-.5*crop.x,.245);
        vec2 uv=.5+q*crop+vec2(clamp(uPan.x,-travel,travel),0.);

        vec3 sky=texture2D(uCity,uv).rgb;
        float lum=dot(sky,vec3(.23,.68,.09));
        vec3 graded=sky*(vec3(.91)+uSky*.12);
        float cloud=texture2D(uNoise,uv*.051+vec2(uTime*.0008,0.)).r;
        float haze=(.5+cloud*.65)*smoothstep(.02,.65,lum);
        graded += uMist*haze*.11 + uRift*.095*uFlare*max(0.,.9-length(q-vec2(-.04,.46))*3.);
        gl_FragColor=vec4(graded*(.55+.53*vUv.y),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder=-100;
  m.frustumCulled=false;
  scene.add(m);
}

function portal(u) {
  // Polar flow around a dark core. The disk and the emissive segments are
  // separate from the frame so that approaching enemies occlude the light.
  const m = new THREE.Mesh(new THREE.PlaneGeometry(536,536),new THREE.ShaderMaterial({
    uniforms: u, transparent:true, depthWrite:false, side:THREE.FrontSide,
    vertexShader: `
      varying vec2 vUv;
      void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D uNoise;
      uniform float uTime,uFlare;
      uniform vec3 uRift;
      void main(){
        vec2 p=(vUv-.5)*3.;
        float r=length(p);
        if(r>1.48)discard;
        float t=uTime*.66;
        float theta=atan(p.y,p.x);
        float a=theta+r*2.4-t;
        vec2 s=vec2(cos(a),sin(a));
        float f=texture2D(uNoise,s*.065+r*.025).r;
        f+=texture2D(uNoise,s*.18+vec2(r*.078,t*.02)).r*.45;
        f+=texture2D(uNoise,s*.57+vec2(r*.31,t*.03)).r*.22;
        float edge=.87+.087*f+.019*cos(6.*a+t);
        float ring=exp(-24.*abs(r-edge));
        float fire=pow(max(0.,1.-abs(r-edge)*2.3),2.)*f*f;
        float coil=theta*4.+9.*log(.08+r)-t*4.+f*3.;
        float eddy=pow(.5+.5*sin(coil),5.)*smoothstep(.12,.74,r);
        float filaments=pow(.5+.5*sin(r*43.+a*4.+f*6.),6.);
        vec3 c=vec3(.003,.002,.009) + uRift * (
          (fire*1.18+ring*5.2)*(1.+uFlare) + .016*f*r + filaments*fire
          + eddy*(.26+f*.4) + .45*exp(-26.*abs(r-.42))*eddy);
        c+=vec3(1.,.76,.54)*(ring*ring*1.5+eddy*fire*.42);
        float cover=1.-smoothstep(.98,1.46,r);
        gl_FragColor=vec4(c,cover);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = -1;
  return m;
}

// Hundreds of architectural parts become a few static draw calls, grouped by surface.
class Batch {
  constructor() { this.items=[]; }
  add(x,y,z,w,h,d,color,roll=0,pitch=0,yaw=0) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch,yaw,roll));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),q,new THREE.Vector3(w,h,d));
    this.items.push([m,new THREE.Color(color)]);
  }
  // Every moving part has the same rotation at both stops. Only translation
  // and scale vary, so its matrix components can be interpolated directly.
  put(scene, mat, target, geo = new THREE.BoxGeometry()) {
    const mesh = new THREE.InstancedMesh(geo,mat,this.items.length);
    const moves=[];
    this.items.forEach(([m,c],i) => {
      mesh.setMatrixAt(i,m);
      mesh.setColorAt(i,c);
      const end=target.items[i][0].elements;
      for(let k=0;k<16;k++) {
        const start=m.elements[k];
        if(end[k]!==start)moves.push(i*16+k,start,end[k]-start);
      }
    });
    scene.add(mesh);
    const full=this.items.length, count=this.count??full;
    const data=mesh.instanceMatrix.array;
    return t=>{
      mesh.count=t>0?full:count;
      if(!moves.length)return;
      for(let i=0;i<moves.length;i+=3)data[moves[i]]=moves[i+1]+moves[i+2]*t;
      mesh.instanceMatrix.needsUpdate=true;
    };
  }
}

function structure(split) {
  const metal = new Batch(), ribs = new Batch(), lights = new Batch(), hot = new Batch();
  const dark='#222b38', steel='#667581', edge='#98a1a0', enamel='#d87530', base='#18232e';
  const span=2440, mid=0;
  // Underdeck, chamfered parapets, inset signal tracks, tension braces.
  metal.add(0,-36,mid,648,64,span,base);
  for (const side of [-1,1]) {
    const x=334*side;
    metal.add(x,-7,mid,28,39,span,dark);
    metal.add(x,12,mid,23,8,span,steel);
    metal.add(x,18,mid,16,6,span,base);
    lights.add(x-side*10,16,mid,3,3,span,'#a3dcea');
    ribs.add(x+24*side,-28,mid,14,span,14,dark,0,Math.PI*.5);
    ribs.add(x+18*side,-8,mid,8,span,8,steel,0,Math.PI*.5);
    for (let z=920;z>=-1160;z-=128) {
      const k=z/128;
      metal.add(x,-58,z,49,148,25,base);
      metal.add(x+side*6,-14,z,42,56,29,steel);
      metal.add(x,14,z,31,29,34,dark);
      metal.add(x,28,z,28,9,24,edge);
      metal.add(x,33,z,23,6,18,base);
      lights.add(x,36,z,15,5,12,'#ffffff');
      metal.add(x,23,z+64,22,10,85,Math.floor(k)%3===0 ? enamel : steel);
      metal.add(x,29,z+64,13,2,81,dark);
      metal.add(x+side*2,-56,z+64,16,13,159,steel,0,.68);
      if (Math.floor(k)%3===0) {
        metal.add(x+44*side,-78,z,22,198,24,dark,.4*side);
        metal.add(x+30*side,-196,z,63,280,72,base);
        metal.add(x+28*side,-95,z,68,32,78,steel);
        metal.add(x+30*side,-118,z,74,7,81,enamel);
        hot.add(x+30*side,-137,z,74,3,81,'#ffb487');
      }
    }
  }
  const end=DIVIDER_Y_MAX;
  const far=-1210;
  const core=split?0:199;
  const spacing=split?63:98.5;
  const tracks=split ? [TWIN.left.max,TWIN.centre.min,TWIN.centre.max,TWIN.right.min] :
    [STANDARD.left.max,STANDARD.right.min,645,673];
  for (const [i,edge] of tracks.entries()) {
    const x=edge-320;
    const recess=!split && i>=2 ? -13:0;
    metal.add(x,3+recess,(end+far)*.5,7,6,end-far,steel);
    hot.add(x,7+recess,(end+far)*.5,2,2,end-far,'#ffcf86');
    for(let z=end-6;z>far;z-=86)metal.add(x,7+recess,z,9,7,12,base);
    // Retract the crossover guides into the floor on a single front.
    const lift=split?0:-3;
    for(let z=end+24;z<925;z+=67) {
      metal.add(x,1+lift,z,6,2,41,base);
      lights.add(x,2+lift,z,3,1,20,'#879298');
    }
  }
  for (const s of [-1,1]) {
    const x=core+s*spacing;
    metal.add(x,1,0,8,3,span,dark);
    for(let z=920;z>=-1120;z-=72) {
      metal.add(x,3,z,8,2,56,steel);
      lights.add(x,3.5,z,4,2,38,'#d1ffff');
    }
    // Generator stacks at the head of the conveyor.
    metal.add(x,46,-1080,36,102,54,dark);
    metal.add(x,88,-1080,40,17,60,steel);
    lights.add(x,54,-1051,6,56,4,'#ddffff');
    for (let i=0;i<3;i++) metal.add(x,102+i*12,-1080,34-i*4,10,42,base);
  }
  metal.add(core,29,-1095,spacing*2,57,32,base);
  for(let j=0;j<3;j++) lights.add(core,17+j*11,-1076,spacing*1.5,4,4,'#96c3cc');
  // The same ring assembly fits both the full-size and paired portals.
  for(const origin of [split?-211:-140,211]) {
    // The second assembly rises from below the deck after the belt moves.
    // Omit all of its instances when the lift is completely retracted.
    const second=origin>0;
    if(second){ metal.count=metal.items.length; hot.count=hot.items.length; }
    const lift=second&&!split ? -RIFT_TRAVEL : 0;
    const scale=split||second ? .65 : 1;
    const y=158*scale+lift;
    for (let i=0;i<48;i++) {
      const a=i*Math.PI/24;
      const arc=(batch,r,w,h,d,z,col)=>batch.add(origin+r*scale*Math.sin(a),y+r*scale*Math.cos(a),z,w*scale,h*scale,d,col,-a);
      arc(metal,191,25.6,33,39,-1068,dark);
      arc(metal,191,22,20,8,-1044,steel);
      arc(hot,173,19,5,7,-1043,'#ffd397');
      if(i%4===0){
        arc(metal,201,31,56,60,-1060,base);
        arc(metal,214,22,25,64,-1056,enamel);
        arc(hot,193,5,22,8,-1027,'#ffffff');
      }
    }
    for (const s of [-1,1]) {
      const x=origin+s*192*scale;
      const mount=(batch,offset,h,z,w,height,d,c,roll=0)=>batch.add(x+offset*s*scale,h*scale+lift,z,w*scale,height*scale,d,c,roll);
      mount(metal,0,72,-1049,58,150,68,dark);
      mount(metal,0,32,-1046,75,60,88,steel);
      for(let k=0;k<7;k++) {
        mount(metal,0,60+k*12,-1012,38,10,12,base);
        mount(hot,0,63+k*12,-1004,21,2,4,'#faa155');
      }
      mount(metal,23,190,-1070,34,301,46,base,-s*.11);
      mount(metal,36,325,-1060,25,46,36,steel,-s*.11);
      mount(hot,40,352,-1060,12,9,12,'#ffffff');
    }
  }
  return {metal,ribs,lights,hot};
}

const RIFT_TRAVEL=416;

function bridge(scene,props,floor,belt,u) {
  const a=structure(false), b=structure(true);
  const parts=[
    a.metal.put(scene,props.char,b.metal),
    a.ribs.put(scene,props.char,b.ribs,new THREE.CylinderGeometry(.5,.5,1,8)),
    a.lights.put(scene,props.lamps,b.lights),
    a.hot.put(scene,props.reactor,b.hot),
  ];
  const left=props.rift, right=props.rift.clone();
  right.rotation.z=Math.PI;
  right.scale.setScalar(.65);
  scene.add(left,right);
  const plate=deck(scene,floor,belt);
  return t=>{
    for(const move of parts)move(t);
    plate(t);
    const size=lerp(1,.65,t);
    left.position.set(lerp(-140,-211,t),158*size,-1070);
    left.scale.setScalar(size);
    right.visible=t>0;
    right.position.set(211,158*.65-RIFT_TRAVEL*(1-t),-1070);
    u.uRifts.value.set(left.position.x,left.position.y,right.position.x,right.position.y);
    u.uSplit.value=t;
  };
}

function deck(scene, floor, belt) {
  function slab(x, z, width, length, y, mat, pitch) {
    const g = new THREE.PlaneGeometry(width,length,18,1);
    g.rotateX(-Math.PI/2);
    const {position:p, uv} = g.attributes;
    const colors = [];
    for (let i=0;i<p.count;i++) {
      const px = p.getX(i), pz = p.getZ(i);
      const shade = .45+.55*clamp((width*.5-Math.abs(px))/36,0,1);
      colors.push(shade,shade,shade);
      uv.setXY(i,px/width+.5,-(pz+z)/pitch);
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    const mesh = new THREE.Mesh(g,mat);
    mesh.position.set(x,y,z);
    mesh.receiveShadow=true;
    scene.add(mesh);
    return mesh;
  }
  const end=(1200+DIVIDER_Y_MAX)*.5, length=1200-DIVIDER_Y_MAX;
  const left=slab(-139.5,0,371,2440,0,floor,375);
  const centre=slab(199.5,0,251,2440,0,floor,375);
  const right=slab(211,0,218,2440,0,floor,375);
  const west=slab(60,end,28,length,0,floor,375);
  const east=slab(88,end,28,length,0,floor,375);
  const conveyor=slab(199.5,0,188,2440,.65,belt,216);
  return t=>{
    left.position.x=lerp(-139.5,-211,t);
    left.scale.x=lerp(1,218/371,t);
    west.position.x=lerp(60,-88,t);
    centre.position.x=conveyor.position.x=199.5*(1-t);
    centre.scale.x=lerp(1,148/251,t);
    conveyor.scale.x=lerp(1,119/188,t);
    east.visible=right.visible=t>0;
    east.position.x=lerp(339,88,t);
    right.position.x=lerp(353,211,t);
    right.scale.x=Math.max(.0001,t);
  };
}

// Windblown embers, rain and ion snow use a single GPU particle system.
function weather(scene,u) {
  const geo = new THREE.BufferGeometry();
  let seed=211;
  geo.setAttribute('position',new THREE.Float32BufferAttribute(
    Float32Array.from({length: 1800},()=> (seed=seed*16807%2147483647)/2147483647),3
  ));
  const mesh=new THREE.Points(geo,new THREE.ShaderMaterial({
    uniforms:u, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false,
    vertexShader:`
      uniform float uTime,uWeather;
      varying float vFade;
      void main(){
        float t=uTime*(.65+position.z);
        bool rain=uWeather==1.;
        vec3 p=(position-.5)*vec3(2650.,850.,2450.);
        p.y=mod(p.y+t*(rain?-560.:(uWeather==0.?42.:-48.)),850.)-250.;
        p.x+=sin(position.y*218.+t*.6)*(rain?6.:38.);
        vec4 pos=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*pos;
        gl_PointSize=clamp(2600./max(-pos.z,1.),1.3,6.)*(rain?3.8:1.);
        vFade=(.4+.35*cos(t*3.)) * smoothstep(250.,600.,abs(p.x)) * smoothstep(180.,650.,-pos.z);
      }`,
    fragmentShader:`
      varying float vFade;
      uniform float uWeather;
      uniform vec3 uArc;
      void main(){
        vec2 p=gl_PointCoord-.5;
        bool rain=uWeather==1.;
        if(rain)p.x=(p.x+p.y*.2)*8.;
        float a=max(0.,1.-2.*length(p))*vFade;
        vec3 col= uWeather==0.?vec3(3.,.71,.16):uArc;
        gl_FragColor=vec4(col,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled=false;
  mesh.renderOrder=3;
  scene.add(mesh);
  return mesh;
}

const danger = new THREE.Color('#ff4936');
const gold = new THREE.Color('#ffbf5c');
export class Foundry {
  constructor(scene, renderer) {
    const u = this.uniforms = makeUniforms();
    this.scene = scene;
    this.probe = studioProbe();
    scene.environment=this.probe;
    scene.environmentIntensity=.55;
    background(scene,u);
    const anisotropy=renderer.capabilities.getMaxAnisotropy();
    const floor=deckMaterial(false,anisotropy,u);
    this.belt=deckMaterial(true,anisotropy,u);
    this.props={
      char:new THREE.MeshStandardMaterial({roughness:.49,metalness:.69}),
      lamps:new THREE.MeshBasicMaterial(), reactor:new THREE.MeshBasicMaterial(),
      rift:portal(u),
    };
    // One set of GPU buffers for both formations. No new materials,
    // geometry allocation or scene duplication when a second front opens.
    this.positionBridge=bridge(scene,this.props,floor,this.belt,u);
    this.positionBridge(0);
    this.snow=weather(scene,u);
    this.hemisphere=new THREE.HemisphereLight('#cce6fe','#847663',.86);
    const sun=this.sun=new THREE.DirectionalLight('#ffdbab',2.1);
    sun.position.set(-395,610,410);
    sun.target.position.set(0,0,438);
    sun.castShadow=true;
    sun.shadow.mapSize.set(1024,1024);
    Object.assign(sun.shadow.camera,{ near: 100, far: 1640, left: -590, right:590, top:510, bottom:-510 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias=1.4;
    sun.shadow.bias=-.00025;
    const rim=this.rim=new THREE.DirectionalLight('#8affff',1.7);
    rim.position.set(220,205,-590);
    scene.add(this.hemisphere,sun,sun.target,rim);
    this.skyIndex=-1;
    this.skyLoader=new THREE.TextureLoader();
    this.select(0);
    this.pulse=0;
  }

  setSplit(amount) {
    if(this.uniforms.uSplit.value!==amount)this.positionBridge(amount);
  }

  select(index) {
    if (this.index===index) return;
    this.index=index;
    const [sky,arc,rift,key,mist,motion]=WORLDS[index] || WORLDS[0];
    this.palette = [sky,arc,rift,key,mist].map(c=>new THREE.Color(c));
    this.uniforms.uWeather.value=motion;
    // Load only this sector, retaining the previous sky while the new one decodes.
    // A retry or return to the menu may supersede a pending load.
    this.skyReady = index===this.skyIndex ? Promise.resolve() :
      this.skyLoader.loadAsync('./assets/textures/'+SKY_MAPS[index]+'.webp').then(tex=>{
        if(this.index!==index || this.skyIndex===index){ tex.dispose(); return; }
        tex.colorSpace=THREE.SRGBColorSpace;
        this.uniforms.uCity.value?.dispose();
        this.uniforms.uCity.value=tex;
        this.skyIndex=index;
      }).catch(err=>console.warn('Sector sky unavailable', err));
  }

  flash(x,z,r,g,b,energy) {
    if (energy < this.pulse) return;
    this.pulse=energy;
    this.uniforms.uHit.value.setRGB(r,g,b);
    this.uniforms.uBurst.value.set(x-320,z,115+energy*17,energy);
  }

  update(r,dt) {
    const u=this.uniforms;
    const [sky,arc,rift,key,mist] = this.palette;
    const heat=clamp(r.bossDanger,0,1), od=clamp(r.overdrive,0,1);
    this.pulse=Math.max(0,this.pulse-dt*8);
    u.uBurst.value.w=this.pulse;
    u.uTime.value=r.time;
    u.uBank.value=r.bank||0;
    u.uPan.value.set(r.camera.position.x*.00012,r.camera.aspect);
    u.uFlare.value=r.portalSurge+heat*.45;
    u.uDrive.value=od;
    u.uSky.value.copy(sky).lerp(danger,heat*.47);
    u.uMist.value.copy(mist).lerp(danger,heat*.23);
    u.uArc.value.copy(arc).lerp(gold,od*.9);
    u.uRift.value.copy(rift).lerp(danger,heat);
    this.scene.fog.color.copy(u.uMist.value);
    this.sun.color.copy(key).lerp(danger,heat*.27);
    this.sun.intensity=2.08+od*.38;
    this.rim.color.copy(arc).lerp(danger,heat*.52);
    this.rim.intensity=1.54+od*.42;
    this.props.lamps.color.copy(u.uArc.value).multiplyScalar(2.45+.38*Math.cos(r.time*3.4));
    this.props.reactor.color.copy(u.uRift.value).multiplyScalar(3.2+u.uFlare.value*2);
    const shift=((r.beltTravel||0)/216)%1;
    this.belt.map.offset.y=this.belt.normalMap.offset.y=this.belt.roughnessMap.offset.y=shift;
    this.snow.geometry.setDrawRange(0,r.qualityLevel===0?130:r.qualityLevel===1?320:600);
  }
}
