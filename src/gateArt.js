import * as THREE from 'three';
import { Forge } from './legion.js';

// Origin at the deck, local +X facing out from the opening. The lamps pick
// up the rarity tint from the instance. All metal shares the armour batch.
export function gatePylon(){
  const f=new Forge();
  const dark=[.014,.024,.046,0], blue=[.055,.105,.16,0], steel=[.29,.38,.44,0];
  const edge=[.72,.78,.8,0], brass=[.88,.37,.065,0], paint=[.9,.9,.9,1];
  f.plate(0,.04,0,1.29,.08,1.48,dark,.9);
  f.plate(0,.10,0,1.17,.064,1.33,steel,.87);
  f.plate(0,.22,0,1.02,.19,1.21,blue,.79);
  f.plate(0,.54,0,.84,.65,.85,dark,.98);
  f.plate(0,.87,0,.92,.11,.98,steel,1.13);
  f.plate(0,.944,0,1.07,.07,1.13,blue,.78);
  f.plate(0,.986,0,.66,.03,.75,paint,.8);
  for(const s of [-1,1]){
    f.plate(.36*s,.56,0,.12,.55,.72,steel,.9);
    f.plate(.385*s,.565,0,.062,.39,.76,paint);
    f.plate(0,.555,s*.42,.53,.45,.11,blue,.94);
    f.plate(0,.55,s*.49,.265,.405,.056,paint,.95);
    f.plate(0,.8,s*.446,.73,.037,.08,edge);
    for(let j=0;j<2;j++)f.plate(0,.19+.07*j,s*.56,.55,.036,.106,brass,.99,.04);
  }
  return f.mesh();
}

// Fold the bottom of a single veil onto the tread. Interpolate local space
// separately on the two faces, so light pools on the moving belt instead
// of spilling out over the banks. All gates are one instanced draw.
export function gateFields(capacity, clock){
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute([
    -.5,0,0, .5,0,0, .5,1,0, -.5,1,0,
    -.5,0,-.46, .5,0,-.46, .5,0,.72, -.5,0,.72,
  ],3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute([
    0,0,1,0,1,1,0,1, 0,-.46,1,-.46,1,.72,0,.72,
  ],2));
  geo.setAttribute('floorFace',new THREE.Float32BufferAttribute([0,0,0,0,1,1,1,1],1));
  geo.setIndex([0,1,2,2,3,0, 4,6,5,6,4,7]);
  geo.setAttribute('state',new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(THREE.DynamicDrawUsage));
  const mat=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.FrontSide,
    uniforms:{uTime:clock,uMotion:{value:1}},
    vertexShader:`
      attribute float floorFace;
      attribute vec4 state;
      varying vec3 pos;
      varying vec4 fx;
      varying vec3 tint;
      void main(){
        pos=vec3(uv,floorFace);
        fx=state;
        tint=instanceColor;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      uniform float uTime,uMotion;
      varying vec3 pos,tint;
      varying vec4 fx;
      float beam(float x,float b){return 1.-smoothstep(0.,b+fwidth(x),abs(x));}
      float lattice(vec2 p){
        vec2 k=vec2(1.,1.732);
        vec2 a=mod(p,k)-k*.5, b=mod(p+k*.5,k)-k*.5;
        vec2 q=abs(dot(a,a)<dot(b,b)?a:b);
        float d=max(q.x,dot(q,vec2(.5,.866)));
        float fw=fwidth(d);
        return smoothstep(.412-fw,.493,d)*(1.-smoothstep(.28,.52,fw));
      }
      void main(){
        float t=uTime*uMotion;
        float x=pos.x,y=pos.y;
        float edge=min(x,1.-x);
        float lit=fx.z;
        float charge=1.-smoothstep(fx.y-.007,fx.y+.009,x);
        float halo=1.-smoothstep(.0,.2,edge);
        vec3 hot=mix(tint,vec3(1.),.46);
        float alpha=1.;
        vec3 rgb;
        if(pos.z>.5){
          float foot=1.-smoothstep(.0,.66,abs(y));
          float z=y-.35+.38*abs(x-.5);
          float arrows=(beam(z,.039)+.55*beam(z-.16,.031))*smoothstep(.1,.35,y+.10);
          float runner=beam(edge-.055,.026);
          rgb=tint*(.44+foot+arrows*1.52+runner*1.3)+hot*(.65*arrows+.32*lit);
          alpha=smoothstep(0.,.05,edge)*min(1.,foot*foot*.65+arrows*.92+runner*foot);
        }else{
          float scan=beam(y-fract(t*.5+x*.04),.115);
          float hex=lattice(vec2(x*12.,y*6.5));
          float rim=beam(edge-.052,.019)+beam(y-.978,.027);
          float rail=beam(y-.064,.052);
          float stepLight=smoothstep(.04,.13,fract(x*15.));
          float pulse=.5+.5*cos(t*3.-x*7.);
          vec3 glass=mix(vec3(.009,.018,.043),tint*.105,.88-fx.w*.68);
          float bright=halo*.68+rim*1.4+rail*(.4+charge*2.3)*stepLight+lit*.56;
          rgb=glass+tint*(.055+hex*.22+.095*scan+.13*scan*hex+.09*pulse+bright)+
            hot*(rim*.63+rail*charge*stepLight*1.4+lit*.25);
          alpha=min(.99,.61+.17*hex+.19*halo+rim*.45+rail*.56+.13*lit);
        }
        gl_FragColor=vec4(rgb,alpha*fx.x);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new THREE.InstancedMesh(geo,mat,capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0,new THREE.Color());
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled=false;
  mesh.renderOrder=2;
  mesh.count=0;
  return mesh;
}
