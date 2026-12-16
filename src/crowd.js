import * as THREE from 'three';

// Silhouettes for actors below ~30px on screen. Real depth, a few dozen
// triangles each. A lit face slit and stepped shoulders survive downsampling.
export function crowdGeometry(flying=false) {
  const points=[], colors=[];
  const dark=[.024,.035,.052,0], armour=[.58,.49,.47,1], helm=[.18,.21,.27,.45];
  const trim=[.41,.32,.25,.13], eye=flying?[.34,.08,1.95,0]:[1.9,.18,.015,0];
  function tri(a,b,c,col) {
    points.push(...a,...b,...c);
    colors.push(...col,...col,...col);
  }
  function wedge(x,y,z,w,h,d,top,col) {
    const ring = (span,v) => [[x-span,v,z+d],[x+span,v,z+d],[x+span,v,z-d],[x-span,v,z-d]];
    const base=ring(w,y), lid=ring(top,y+h);
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      tri(base[i],base[j],lid[i],col);
      if(top)tri(lid[i],base[j],lid[j],col);
    }
    if(top) {
      tri(lid[0],lid[1],lid[2],col);
      tri(lid[0],lid[2],lid[3],col);
    }
  }
  if(flying) {
    wedge(0,.28,0,.18,.48,.28,.3,dark);
    for(const s of [-1,1]) wedge(s*.48,.42,0,.2,.24,.18,.31,armour);
    wedge(0,.46,.29,.17,.16,.02,.12,eye);
  } else {
    wedge(0,.12,0,.2,.58,.16,.34,helm);
    wedge(0,.66,.035,.207,.29,.162,.146,dark);
    for(const s of [-1,1]) {
      wedge(s*.32,.41,0,.118,.33,.15,.13,armour);
      tri([s*.25,.63,.09],[s*.47,.67,.07],[s*.56,1.02,-.08],trim);
      tri([s*.155,.33,.14],[s*.32,0,.15],[s*.07,.02,.15],dark);
    }
    tri([-.134,.85,.211],[0,.723,.216],[.134,.85,.211],eye);
    tri([-.11,.56,.17],[0,.31,.17],[.11,.56,.17],armour);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,4));
  g.computeVertexNormals();
  return g;
}

export function armourMaterial(distant=false,rigTime=null) {
  const mat=distant
    ? new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide})
    : new THREE.MeshStandardMaterial({vertexColors:true,metalness:.53,roughness:.34});
  mat.customProgramCacheKey=()=>distant?'crowd':rigTime?'legion':'equipment';
  mat.onBeforeCompile=shader=>{
    if(rigTime){
      shader.uniforms.uClock=rigTime;
      shader.vertexShader=`
        attribute float joint, march;
        uniform float uClock;
      `+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float part=abs(joint);
        float phase=sign(joint)*march;
        if(part==1. || part==2.){
          // Rigid swing about either the hip or shoulder.
          float pivot=part==1.?.417:.698;
          float s=phase*(part==1.?.45:-.27);
          float c=sqrt(1.-s*s);
          transformed.yz=mat2(c,-s,s,c)*(position.yz-vec2(pivot,0.))+vec2(pivot,0.);
          transformed.y+=part==1.?max(0.,phase)*.039:0.;
        }else if(part==3.){
          float trail=clamp((-position.x-.08)*2.6,0.,1.);
          transformed.y+=sin(uClock*8.+position.x*11.+instanceMatrix[3].x)*trail*.073;
          transformed.z+=trail*abs(march)*.073;
        }else if(part==4.){
          float span=max(0.,abs(position.x)-.26);
          transformed.z+=sin(uClock*2.6)*span*.28;
          transformed.y+=cos(uClock*2.)*span*.14;
        }else if(part==7.||part==9.){
          float a=march + uClock*(part==9.?1.24:0.);
          transformed.yz=mat2(cos(a),-sin(a),sin(a),cos(a))*position.yz;
        }else if(part==8.){
          transformed.x-=march*.142;
        }else if(part==6.){
          float angle=uClock*.36, sn=sin(angle),cs=cos(angle);
          transformed.xy=mat2(cs,-sn,sn,cs)*(position.xy-vec2(0.,.818))+vec2(0.,.818);
        }
      `);
    }
    shader.vertexShader='varying vec3 vHot;\n'+shader.vertexShader.replace(
      '#include <color_vertex>',`
      #include <color_vertex>
      vHot=vec3(0.);
      #if defined(USE_COLOR_ALPHA) && defined(USE_INSTANCING_COLOR)
        // GLB alpha is a tint mask. Preserve trim, lens and visor colours.
        float intensity=max(instanceColor.r,max(instanceColor.g,instanceColor.b));
        float hit=clamp(intensity-1.,0.,1.);
        vec3 pigment = color.rgb*mix(vec3(1.),instanceColor.rgb,color.a);
        float glint=step(1.6,max(color.g,max(color.r,color.b)));
        vColor=vec4(mix(pigment,instanceColor*.68,hit*.35),1.);
        vHot=hit*instanceColor*.12 + color.rgb*glint*${distant?'.31':'1.'};
        ${rigTime?'if(joint==5.)vHot*=1.2+.55*sin(uClock*5.);':''}
      #elif defined(USE_INSTANCING_COLOR)
        vHot=max(instanceColor-vec3(1.),vec3(0.));
      #endif`
    );
    shader.fragmentShader='varying vec3 vHot;\n'+shader.fragmentShader.replace(
      '#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += vHot;'
    );
  };
  return mat;
}

// Pigment is stored in the existing vertex mask, not a unique material per unit.
export function finishArmour(kind,geo) {
  const {position:p,color:c}=geo.attributes;
  if(!c||c.itemSize!==4)return;
  const rgba=new Float32Array(c.count*4);
  for(let i=0;i<c.count;i++){
    const x=Math.abs(p.getX(i)), y=p.getY(i), z=p.getZ(i);
    let r=c.getX(i), g=c.getY(i), b=c.getZ(i), a=c.getW(i);
    if(kind==='trooper') {
      if(y>.8 && Math.abs(z)>.12 && y<.9 && x<.16 && a<.1) {
        r=.075;g=1.58;b=2.8;
      } else if(a>.9 && x>.25 && y>.42) {
        r=.96;g=.18;b=.024;a=.03;
      } else if(a<.1 && z>.14 && y>.4 && y<.65 && x<.13) {
        r=.026;g=.63;b=1.9;
      } else if(a>.9 && y>.7) a=.16;
    } else if(kind==='knight'||kind==='boss_knight'||kind==='enemy_colossus') {
      if(y>.65 && y<.85 && z>.085 && x<.14 && a<.1 && r<.4) {
        r=3.4;g=.24;b=.04;
      } else if(a<.1 && b>r && r<.5) {
        r*=.51;g*=.56;b*=.6;
      }
    }
    rgba.set([r,g,b,a],i*4);
  }
  geo.setAttribute('color',new THREE.BufferAttribute(rgba,4));
}
