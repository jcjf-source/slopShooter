// Lookbook stills from the game's own models. A loadout screen shouldn't
// allocate a second WebGL context on a phone or wait for a shader compile.
import { mkdirSync, writeFileSync } from 'node:fs';
import { withBrowser } from '../tests/harness.mjs';
const root = new URL('../assets/kits/', import.meta.url);
mkdirSync(root, { recursive:true });

await withBrowser(async (browser, origin) => {
  const page = await browser.newPage();
  page.on('console', m => { if (m.type() === 'error') console.error(m.text()); });
  await page.route('**/__studio', route => route.fulfill({ contentType:'text/html',
    body: '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>' }));
  await page.goto(origin + '/__studio');
  const portraits = await page.evaluate(async enemiesOnly => {
    const THREE = await import('three');
    const { WEAPONS, ENEMY_TYPES } = await import('/src/data.js');
    const { kitModel } = await import('/src/kitModels.js');
    const { studioProbe } = await import('/src/surfaces.js');
    const renderer = new THREE.WebGLRenderer({ alpha:true, antialias:true, preserveDrawingBuffer:true });
    renderer.setSize(750,330);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.17;
    const scene = new THREE.Scene();
    scene.environment = studioProbe();
    scene.environmentIntensity = .46;
    const lamp = (color, energy, x, y, z) => {
      const l = new THREE.DirectionalLight(color, energy);
      l.position.set(x,y,z);
      scene.add(l);
      return l;
    };
    lamp(0xffedc8,2.97,-2,4,2);
    lamp(0xa6d5ff,3.15,1,2,-2);
    lamp(0xffab72,1.81,-2,-1,-2);
    const rim = lamp(0xffffff,1.6,2,-1,1);
    const camera = new THREE.OrthographicCamera(-1,1,.44,-.44,.01,100);
    camera.position.set(3.36,2.3,8);
    camera.lookAt(0,0,0);
    camera.updateMatrixWorld();
    const material = new THREE.MeshStandardMaterial({ vertexColors:true, metalness:.68, roughness:.345 });
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a=1.;')
        .replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*step(1.44,max(vColor.r,max(vColor.g,vColor.b)));');
    };
    const files = {};
    function frame(id,geo,aspect,color) {
      const obj = new THREE.Mesh(geo,material);
      rim.color.set(color);
      if (aspect < 1) obj.rotation.z = .22;
      obj.updateMatrixWorld();
      const bounds = new THREE.Box3().setFromBufferAttribute(geo.clone().applyMatrix4(obj.matrixWorld)
        .applyMatrix4(camera.matrixWorldInverse).attributes.position);
      const centre = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const extent = Math.max(size.x,size.y/aspect) * .544;
      camera.left = centre.x - extent;
      camera.right = centre.x + extent;
      camera.top = centre.y + extent*aspect;
      camera.bottom = centre.y - extent*aspect;
      camera.updateProjectionMatrix();
      scene.add(obj);
      renderer.render(scene,camera);
      files[id] = renderer.domElement.toDataURL('image/webp', .944).split(',')[1];
      scene.remove(obj);
      geo.dispose();
    }
    if (!enemiesOnly) for (const w of WEAPONS) frame(w.id,kitModel(w.id,true),.44,w.color);

    // Bake the same per-instance tint as crowd.js into transparent stills.
    const { guardian, specialist } = await import('/src/legion.js');
    const { specialists } = await import('/src/specialists.js');
    renderer.setSize(256,256);
    camera.position.set(2.5,2.25,8);
    camera.lookAt(0,0,0);
    camera.updateMatrixWorld();
    material.metalness = .52;
    for (const [id, def] of Object.entries({ ...specialists, colossus:ENEMY_TYPES.colossus })) {
      const geo=id==='colossus'?guardian('siege'):specialist(id);
      const [x,y,z]=def.scale;
      geo.scale(x/y,1,z/y);
      const c=geo.attributes.color;
      for (let i=0;i<c.count;i++) {
        const mask=c.getW(i);
        for (let j=0;j<3;j++) c.array[4*i+j] *= 1 + mask * (def.color[j]-1);
      }
      frame(id, geo, 1, def.ink||'#ff763a');
    }
    renderer.dispose();
    return files;
  }, process.argv.includes('--enemies'));
  for(const [id, data] of Object.entries(portraits)) {
    const file = Buffer.from(data,'base64');
    writeFileSync(new URL(id+'.webp',root),file);
    console.log(id, Math.round(file.length/1024)+' KiB');
  }
});
