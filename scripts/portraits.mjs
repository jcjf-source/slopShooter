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
  const portraits = await page.evaluate(async () => {
    const THREE = await import('three');
    const { WEAPONS } = await import('/src/data.js');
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
    for (const weapon of WEAPONS) {
      const geo = kitModel(weapon.id,true);
      const obj = new THREE.Mesh(geo,material);
      rim.color.set(weapon.color);
      obj.rotation.z = .22;
      obj.updateMatrixWorld();
      const bounds = new THREE.Box3().setFromBufferAttribute(geo.clone().applyMatrix4(obj.matrixWorld)
        .applyMatrix4(camera.matrixWorldInverse).attributes.position);
      const centre = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const extent = Math.max(size.x,size.y/.44) * .544;
      camera.left = centre.x - extent;
      camera.right = centre.x + extent;
      camera.top = centre.y + extent*.44;
      camera.bottom = centre.y - extent*.44;
      camera.updateProjectionMatrix();
      scene.add(obj);
      renderer.render(scene,camera);
      files[weapon.id] = renderer.domElement.toDataURL('image/webp', .944).split(',')[1];
      scene.remove(obj);
      geo.dispose();
    }
    renderer.dispose();
    return files;
  });
  for(const [id, data] of Object.entries(portraits)) {
    const file = Buffer.from(data,'base64');
    writeFileSync(new URL(id+'.webp',root),file);
    console.log(id, Math.round(file.length/1024)+' KiB');
  }
});
