import * as THREE from 'three';

// The same set of stamped shapes drives the albedo, height and packed surface maps.
// No image downloads, readbacks from WebGL or per-frame texture generation.
function paintSurface(belt, anisotropy) {
  const size = belt ? 256 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const height = document.createElement('canvas');
  height.width = height.height = size;
  const relief = height.getContext('2d', { willReadFrequently: true });
  let seed = 1417;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const grey = v => 'rgb(' + v + ',' + v + ',' + v + ')';
  const stamp = (col, value, draw) => {
    ctx.fillStyle = col;
    relief.fillStyle = grey(value);
    draw(ctx);
    draw(relief);
  };
  function rect(x, y, w, h, col, v) {
    stamp(col, v, c => c.fillRect(x, y, w, h));
  }
  function plate(x, y, w, h, cut, col, v) {
    stamp(col, v, c => {
      c.beginPath();
      c.moveTo(x + cut, y);
      c.lineTo(x + w - cut, y);
      c.lineTo(x + w, y + cut);
      c.lineTo(x + w, y + h - cut);
      c.lineTo(x + w - cut, y + h);
      c.lineTo(x + cut, y + h);
      c.lineTo(x, y + h - cut);
      c.lineTo(x, y + cut);
      c.closePath();
      c.fill();
    });
  }
  function chevron(x, y, w, h, d, col, v) {
    stamp(col, v, c => {
      c.beginPath();
      c.moveTo(x - w, y);
      c.lineTo(x, y + h);
      c.lineTo(x + w, y);
      c.lineTo(x + w, y + d);
      c.lineTo(x, y + h + d);
      c.lineTo(x - w, y + d);
      c.closePath();
      c.fill();
    });
  }
  rect(0, 0, size, size, '#0d1721', 55);
  if (belt) {
    for (let y = 0; y < size; y += 32) {
      plate(4, y, 248, 30, 5, '#475565', 120);
      rect(14, y + 2, 228, 3, '#657788', 135);
      for (let i = 0; i < 5; i++) rect(23, y + 7 + i * 4, 210, 2, '#222f39', 106);
      for (const x of [6, 239]) rect(x, y + 4, 11, 20, '#19242a', 86);
    }
    for (const y of [14, 138]) {
      chevron(128, y, 63, 33, 18, '#19323b', 111);
      chevron(128, y + 5, 58, 31, 9, '#39b2be', 129);
      chevron(128, y + 25, 59, 31, 5, '#387388', 124);
    }
  } else {
    const panel = (x, y, w, h) => {
      plate(x + 1, y + 1, w - 2, h - 2, 9, '#44515b', 100);
      plate(x + 3, y + 3, w - 6, h - 6, 8, '#8996a0', 128);
      const shade = Math.floor(rnd() * 16);
      plate(x + 4, y + 4, w - 8, h - 8, 8, 'rgb(' + (82+shade) + ',' + (97+shade) + ',' + (110+shade) + ')', 133);
      for (const dx of [11, w - 11]) {
        for (const dy of [11, h - 11]) {
          stamp('#28343c', 88, c => {
            c.beginPath();
            c.arc(x + dx, y + dy, 3, 0, Math.PI*2);
            c.fill();
          });
          rect(x + dx - 1, y + dy - 1, 2, 2, '#727a78', 126);
        }
      }
      const slotX = x + w / 2;
      for (const dy of [9, h - 12]) plate(slotX - 12, y + dy, 24, 4, 2, '#2d3840', 105);
      if (h > 108) {
        for (let i = 0; i < 5; i++) {
          rect(x + 12, y + h/2 + i*6 - 12, 12, 3, '#344453', 111);
          rect(x + w - 24, y + h/2 + i*6 - 12, 12, 3, '#344453', 111);
        }
      }
    };
    for (let row = 0; row < 4; row++) {
      const y = row * 128;
      panel(0, y, 112, 128);
      panel(112, y, 288, 128);
      panel(400, y, 112, 128);
      for (const x of [77, 431]) {
        rect(x, y + 1, 4, 126, '#d4c6a5', 137);
        rect(x - 6, y + 19, 3, 16, '#e88937', 139);
        rect(x - 6, y + 38, 3, 7, '#e88937', 139);
      }
    }
    for (const x of [19, 483]) {
      rect(x, 0, 10, 512, '#272e33', 114);
      for (let y = 0; y < 512; y += 24) {
        stamp('#c47836', 120, c => {
          c.beginPath();
          c.moveTo(x,y); c.lineTo(x+10,y+7); c.lineTo(x+10,y+19); c.lineTo(x,y+12); c.fill();
        });
      }
    }
    for (let i = 0; i < 18; i++) {
      const x = 90 + rnd()*332;
      const y = rnd()*512;
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(x+rnd()*50-25,y+rnd()*70);
      ctx.strokeStyle = 'rgba(210,211,222,0.22)';
      ctx.lineWidth = rnd()*1.5;
      ctx.stroke();
    }
  }

  const albedo = ctx.getImageData(0,0,size,size);
  const h = relief.getImageData(0,0,size,size).data;
  const packed = new Uint8Array(size*size*4);
  const normals = new Uint8Array(packed.length);
  const idx = (x,y) => (((y & (size-1))*size + (x & (size-1))) << 2);
  // Periodic value noise in two octaves gives the metal uneven patches of wear.
  const noise = Float32Array.from({length: 1024}, rnd);
  const sample = (x, y) => noise[(x&31) + (y&31)*32];
  function field(x, y) {
    const ix = x|0, iy = y|0, fx = x - ix, fy = y - iy;
    return (sample(ix, iy) * (1-fx) + sample(ix+1, iy)*fx) * (1-fy)
      + (sample(ix, iy+1) * (1-fx) + sample(ix+1, iy+1)*fx) * fy;
  }
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const i = idx(x,y);
    const grain = rnd() - .5;
    const cloud = field(x*32/size,y*32/size) + .5*field(x*128/size,y*128/size) - .75;
    const wear = cloud * 19 + grain*23;
    for (let c=0;c<3;c++) albedo.data[i+c] += wear;
    packed[i]=255;
    packed[i+1]=Math.min(242,Math.max(46, (belt?130:110)+cloud*95+grain*48));
    packed[i+2]=belt?168:142;
    packed[i+3]=255;
    const dx = (h[idx(x-1,y)]-h[idx(x+1,y)])*.036 + grain*.09;
    const dy = (h[idx(x,y+1)]-h[idx(x,y-1)])*.036 + (rnd()-.5)*.09;
    const inv = 127 / Math.sqrt(dx*dx+dy*dy+1);
    normals[i]=128+dx*inv; normals[i+1]=128+dy*inv; normals[i+2]=128+inv; normals[i+3]=255;
  }
  ctx.putImageData(albedo,0,0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.DataTexture(normals, size, size);
  const surface = new THREE.DataTexture(packed, size, size);
  normalMap.flipY = surface.flipY = true;
  for (const tex of [map,normalMap,surface]) {
    tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
    tex.anisotropy = Math.min(4, anisotropy);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
  }
  return { map, normalMap, roughnessMap: surface, metalnessMap: surface };
}

export function deckMaterial(belt, anisotropy, uniforms) {
  const mat = new THREE.MeshStandardMaterial({
    ...paintSurface(belt, anisotropy), metalness: 1, roughness: 1, vertexColors: true,
    normalScale: new THREE.Vector2(.82,.82),
  });
  // Analytic light pools keyed to world space. Use the stamped normal and
  // roughness to break up the reflections without redrawing the scene.
  mat.customProgramCacheKey = () => belt ? 'conveyor' : 'plating';
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vWorld;\n' + shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nvWorld = (modelMatrix * vec4(transformed,1.)).xyz;'
    );
    shader.fragmentShader = `
      varying vec3 vWorld;
      uniform vec3 uArc, uRift;
      uniform float uTime, uFlare, uSplit, uBank;
      uniform vec4 uRifts;
      uniform vec4 uBurst;
      uniform vec3 uHit;
    ` + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      vec2 p = vWorld.xz + normal.xy * 16.;
      float glints = max(0.,1.04-roughnessFactor);
      glints *= glints;
      float x = min(abs(p.x-uRifts.x), abs(p.x-uRifts.z)+max(0.,103.-uRifts.w)*1.65);
      float width = 36. + (p.y + 1120.)*.068;
      float light = exp(-x / width) * exp(-abs(p.y + 885.)*.0023);
      float rim = exp(-max(0.,325. - abs(p.x))*.043);
      float blink = max(0.,1. - length(p-uBurst.xy)/uBurst.z);
      totalEmissiveRadiance += glints * (
        uRift * light * (.65 + uFlare)
        + uArc * rim * .8
        + uHit * blink*blink*uBurst.w);
      if(uSplit>.48) {
        float unfold=smoothstep(.48,.99,uSplit);
        // Keep selection on the steel itself. Running lights flow away
        // from the squad towards the rift on the currently targeted bank.
        float bank=abs(vWorld.x)<88.?0.:sign(vWorld.x);
        float lit=1.-step(.5,abs(bank-uBank));
        float pulse=smoothstep(.5,.92,cos(vWorld.z*.042+uTime*5.));
        float edge=min(abs(abs(vWorld.x)-114.),abs(abs(vWorld.x)-301.));
        float rail=1.-smoothstep(2.,5.,edge);
        float band=1.-smoothstep(3.,7.,abs(vWorld.z-520.));
        float chevron=1.-smoothstep(1.,5.,abs(vWorld.z-501.+abs(abs(vWorld.x)-211.)*.32));
        float dash=1.-smoothstep(.84,1.,abs(sin(vWorld.x*.14)));
        vec3 tint=mix(vec3(1.,.32,.046),vec3(.065,1.22,1.59),lit);
        float combat=step(.5,abs(bank));
        totalEmissiveRadiance += unfold*combat*tint*(rail*(.22+lit*(.28+1.35*pulse))
          +band*dash*.86 + chevron*lit*(1.-step(62.,abs(abs(vWorld.x)-211.)))*1.46);
        totalEmissiveRadiance += unfold*lit*vec3(.03,.22,.29)*glints;
      }
      ${belt ? `
        float emit = smoothstep(.22,.46,diffuseColor.g - diffuseColor.r);
        totalEmissiveRadiance += uArc * emit * (.36+.18*cos(vWorld.z*.01-uTime*3.));
      ` : ''}
    `);
  };
  return mat;
}

// A compact radiance probe. Three.js convolves this once for the roughness mips.
// Floating-point values preserve the bright strip lights in metal highlights.
export function studioProbe() {
  const w = 128, h = 64;
  const buf = new Uint16Array(w*h*4);
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const u=x/w, v=y/h;
    const softbox = v > .57 && v < .84 && (x%32<5) ? 2.9 : 0;
    const warm = Math.exp(-Math.abs(u-.25)*12-Math.abs(v-.56)*18)*3;
    const cool = .16+Math.max(0,v-.42)*.75;
    const c = [cool*.62+softbox+warm, cool+softbox+warm*.46, cool*1.22+softbox+warm*.19,1];
    for (let k=0;k<4;k++) buf[(y*w+x)*4+k]=THREE.DataUtils.toHalfFloat(c[k]);
  }
  const tex = new THREE.DataTexture(buf,w,h,THREE.RGBAFormat,THREE.HalfFloatType);
  tex.mapping=THREE.EquirectangularReflectionMapping;
  tex.magFilter=tex.minFilter=THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function noiseTexture() {
  let s = 149;
  const data = Uint8Array.from({length: 128*128}, () => {
    s = (Math.imul(1664525,s)+1013904223)>>>0;
    return s>>>24;
  });
  const t = new THREE.DataTexture(data,128,128,THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
