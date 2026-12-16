import * as THREE from 'three';
import { clamp } from './utils.js';

export const QUALITY_NAMES = ['eco','balanced','ultra'];

export class RenderBudget {
  constructor() {
    this.mobile = matchMedia('(pointer: coarse)').matches;
    this.start = this.mobile ? 1 : 2;
    this.mode='auto';
    this.level=this.start;
    this.scale=1;
    this.reset();
  }
  reset() {
    this.window=0;
    this.frames=0;
    this.slow=0;
    this.fast=0;
  }
  choose(mode) {
    const id = QUALITY_NAMES.indexOf(mode);
    this.mode=id<0?'auto':mode;
    this.level=id<0?this.start:id;
    this.scale=1;
    this.reset();
  }
  resolution(w,h) {
    const cap=[660000,1320000,2800000][this.level];
    const maxDpr=[1,1.45,1.8][this.level];
    return Math.min(window.devicePixelRatio||1,maxDpr,Math.sqrt(cap/(w*h))) * this.scale;
  }
  sample(dt) {
    // Hysteresis: one expensive shader compile or a tab switch must not lower quality.
    if(this.mode!=='auto' || !(dt>0))return false;
    // Bound single-frame stalls but keep sampling on hardware below 4 fps.
    this.window+=Math.min(dt,.12);
    ++this.frames;
    if(this.window<1.35 || this.frames<12) return false;
    const avg=this.window/this.frames;
    this.window=this.frames=0;
    this.slow=avg>(this.level===2?.024:.036)?this.slow+1:0;
    this.fast=avg<.0185?this.fast+1:0;
    if(avg>.065 && this.level>0) {
      this.level--;
      this.scale=.86;
    } else if(this.slow>=2 && (this.scale>.8 || this.level>0)) {
      if(this.scale>.8)this.scale=.78;
      else { this.level--; this.scale=1; }
    } else if(this.fast>=9 && (this.scale<1 || this.level<this.start)) {
      if(this.scale<1)this.scale=1;
      else { this.level++; this.scale=.78; }
    } else return false;
    this.reset();
    return true;
  }
}

const vertex = `
  varying vec2 vUv;
  void main(){
    vUv=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }
`;

function pass(uniforms,fragmentShader) {
  return new THREE.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader,
    depthWrite:false,depthTest:false, toneMapped:false});
}

// Integrate in world space up to the depth of the visible surface, at 1/3 or
// 1/4 width. Light shafts are volumes, independent of the screen-space bloom.
const scatter = `
  varying vec2 vUv;
  uniform sampler2D uDepth,uNoise;
  uniform mat4 uInverse;
  uniform vec3 uEye, uMist, uArc, uRift;
  uniform float uTime, uFlare, uDrive;
  uniform vec4 uRifts;
  void main() {
    float z=texture2D(uDepth,vUv).x;
    vec4 end=uInverse*vec4(vUv*2.-1.,z*2.-1.,1.);
    vec3 ray=end.xyz/end.w-uEye;
    float dist=min(length(ray),3300.);
    vec3 stepRay=normalize(ray)*dist/float(STEPS);
    // Screen-fixed noise, so pausing and slow motion don't shimmer.
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec3 p=uEye + stepRay*(.23+.54*jitter);
    vec3 light=vec3(0.);
    float air=1.;
    float stride=dist/float(STEPS);
    for(int i=0;i<STEPS;++i) {
      vec2 uv=(p.xz+vec2(.48,-.32)*p.y)*.000036 + vec2(uTime*.0011,uTime*.00029);
      float mist=texture2D(uNoise,uv).r*.7+texture2D(uNoise,uv*3.7).r*.3;
      float edge=smoothstep(270.,800.,abs(p.x));
      float altitude=1.-smoothstep(-90.,570.,p.y);
      float d=(.3+mist)*altitude*(.18+.82*edge);
      vec2 a=p.xy-uRifts.xy, b=p.xy-uRifts.zw;
      // The lift is occluded until the second rift clears the deck.
      b.y+=min(0.,uRifts.w-103.)*-1.5;
      float beam=exp(-abs(p.z+1060.)*.0026-sqrt(min(dot(a,a),dot(b,b)))*.0054);
      float shafts=pow(max(0.,sin((p.x-.65*p.y-p.z*.14)*.0105+1.1)),7.);
      float spots=exp(-abs(abs(p.x)-342.)*.015-abs(p.y-30.)*.008);
      float density=stride*(.000129*d+.000021);
      vec3 scatter=uMist*(.59+.44*mist) + uArc*spots*(.47+uDrive) + vec3(1.32,1.06,.64)*shafts*edge*.54;
      light+=air*(scatter*density + uRift*beam*stride*(.00018+uFlare*.00034));
      air*=max(0.,1.-density);
      p+=stepRay;
    }
    gl_FragColor=vec4(light,air);
  }
`;

const blur = `
  varying vec2 vUv;
  uniform sampler2D uSource;
  uniform vec2 uRadius;
  uniform float uFilter;
  vec3 tap(vec2 uv){
    vec3 rgb=texture2D(uSource,uv).rgb;
    float l=max(rgb.r,max(rgb.g,rgb.b));
    return min(rgb,vec3(7.))*mix(1.,smoothstep(.57,1.58,l),uFilter);
  }
  void main(){
    vec2 d=uRadius;
    gl_FragColor=vec4((tap(vUv+d)+tap(vUv-d)+tap(vUv+d*vec2(-1.,1.))+tap(vUv+d*vec2(1.,-1.)))*.25,1.);
  }
`;

const composite = `
  varying vec2 vUv;
  uniform sampler2D uSource,uLight,uBloom,uHalo;
  uniform float uDrive,uFringe;
  uniform vec2 uPixel, uAirTexel;
  // Fit the illumination to the scene without turning low-res mist into a
  // visible grid. Reject samples across a large discontinuity in transmission.
  vec4 atmosphere(vec2 uv){
    vec4 a=texture2D(uLight,uv);
    vec4 x=texture2D(uLight,uv+uAirTexel*vec2(.58,.58));
    vec4 y=texture2D(uLight,uv+uAirTexel*vec2(-.58,.58));
    vec4 z=texture2D(uLight,uv+uAirTexel*vec2(.58,-.58));
    vec4 w=texture2D(uLight,uv-uAirTexel*.58);
    vec4 k=max(vec4(0.),1.-abs(vec4(x.a,y.a,z.a,w.a)-a.a)*15.);
    return (a*2.+x*k.x+y*k.y+z*k.z+w*k.w)/(2.+dot(k,vec4(1.)));
  }
  #ifdef SMOOTH_EDGES
    // Sample along the local edge tangent before tone mapping. Use compressed
    // luma for edge detection so a single HDR flash can't wash over a silhouette.
    float luma(vec3 rgb){
      float l=dot(rgb,vec3(.25,.6,.15));
      return l/(.25+l);
    }
    vec3 soften(vec3 center) {
      vec2 texel=uPixel*.75;
      float nw=luma(texture2D(uSource,vUv+texel*vec2(-1.,1.)).rgb);
      float ne=luma(texture2D(uSource,vUv+texel).rgb);
      float sw=luma(texture2D(uSource,vUv-texel).rgb);
      float se=luma(texture2D(uSource,vUv+texel*vec2(1.,-1.)).rgb);
      vec2 axis=vec2(nw+ne-sw-se,nw+sw-ne-se);
      float contrast=length(axis);
      if (contrast<.09) return center;
      vec2 d=axis/contrast*texel*1.05;
      vec3 filtered=.5*(texture2D(uSource,vUv+d).rgb+texture2D(uSource,vUv-d).rgb);
      return mix(center,filtered,smoothstep(.09,.6,contrast)*.56);
    }
  #endif
  // Filmlike shoulder preserving saturated highlights on the rift and plasma.
  vec3 curve(vec3 c){
    return clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);
  }
  void main(){
    vec2 p=vUv-.5;
    vec2 offset=p*dot(p,p)*uFringe;
    vec3 center=texture2D(uSource,vUv).rgb;
    vec3 c=center;
    #ifdef SMOOTH_EDGES
      c=soften(c);
    #endif
    if(uFringe>0.)c.rb=vec2(texture2D(uSource,vUv+offset).r,texture2D(uSource,vUv-offset).b);
    vec4 air=atmosphere(vUv);
    c=c*air.a+air.rgb;
    c+=texture2D(uBloom,vUv).rgb*.195+texture2D(uHalo,vUv).rgb*.316;
    float edge=dot(p,p);
    c*=1.04-.8*edge;
    c+=vec3(.31,.12,.006)*uDrive*edge*edge*3.;
    c=curve(c*.91);
    c=mix(vec3(dot(c,vec3(.21,.72,.07))),c,1.055);
    c+=vec3(.001,.004,.008)*(1.-c);
    gl_FragColor=vec4(max(c,vec3(0.)),1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb+=(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5)/255.;
  }
`;

export class Atmosphere {
  constructor(renderer, uniforms) {
    this.renderer=renderer;
    this.canHDR=renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    const type=this.canHDR?THREE.HalfFloatType:THREE.UnsignedByteType;
    this.main=new THREE.WebGLRenderTarget(1,1,{type});
    this.main.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
    const small=()=>new THREE.WebGLRenderTarget(1,1,{type,depthBuffer:false});
    this.haze=small();
    this.bloom=small();
    this.halo=small();
    this.blur=small();
    this.camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    this.uniforms={
      ...uniforms, uDepth:{value:this.main.depthTexture}, uInverse:{value:new THREE.Matrix4()},
      uSource:{value:this.main.texture}, uEye:{value:new THREE.Vector3()},
      uLight:{value:this.haze.texture}, uBloom:{value:this.bloom.texture},
      uHalo:{value:this.halo.texture}, uFringe:{value:0}, uPixel:{value:new THREE.Vector2()}, uAirTexel:{value:new THREE.Vector2()},
    };
    this.scatter=[null,pass(this.uniforms,'#define STEPS 6\n'+scatter),pass(this.uniforms,'#define STEPS 12\n'+scatter)];
    this.blurPass=pass({uSource:{value:null}, uFilter:{value:1}, uRadius:{value:new THREE.Vector2()}},blur);
    this.finish=[null,pass(this.uniforms,composite),pass(this.uniforms,'#define SMOOTH_EDGES\n'+composite)];
    this.quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.finish[1]);
    this.quad.frustumCulled=false;
  }

  resize(w,h,level) {
    const div=level===2?3:4;
    this.level=level;
    if(level===0) {
      for(const t of [this.main,this.haze,this.bloom,this.blur,this.halo]) t.setSize(1,1);
      return;
    }
    this.main.setSize(w,h);
    const sw=Math.ceil(w/div), sh=Math.ceil(h/div);
    this.haze.setSize(sw,sh);
    this.bloom.setSize(sw,sh);
    this.blur.setSize(Math.ceil(sw/2),Math.ceil(sh/2));
    this.halo.setSize(Math.ceil(sw/2),Math.ceil(sh/2));
    this.uniforms.uPixel.value.set(1/w,1/h);
    this.uniforms.uAirTexel.value.set(1/sw,1/sh);
  }

  _draw(target,material) {
    this.quad.material=material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad,this.camera);
  }
  _filter(src,dest,factor,threshold) {
    const u=this.blurPass.uniforms;
    u.uSource.value=src.texture;
    u.uFilter.value=threshold;
    u.uRadius.value.set(factor/src.width,factor/src.height);
    this._draw(dest,this.blurPass);
  }
  render(scene,camera,fringe) {
    const gl=this.renderer;
    gl.info.reset();
    if(!this.level) {
      gl.setRenderTarget(null);
      gl.render(scene,camera);
      return;
    }
    gl.setRenderTarget(this.main);
    gl.render(scene,camera);
    const u=this.uniforms;
    u.uEye.value.copy(camera.position);
    u.uFringe.value=clamp(fringe-.0012,0,.007);
    u.uInverse.value.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
    this._draw(this.haze,this.scatter[this.level]);
    this._filter(this.main,this.bloom,1,1);
    this._filter(this.bloom,this.blur,1.1,0);
    this._filter(this.blur,this.halo,1.32,0);
    this._draw(null,this.finish[this.level]);
  }
}
