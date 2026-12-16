// Rebuild only when Three.js, the module surface or fonts change. Pages serves the checked-in files.
import { build } from 'esbuild';
import { readdir, readFile, mkdir, copyFile } from 'node:fs/promises';

const vendor = 'assets/vendor';
await mkdir(vendor, { recursive: true });
const exports = new Set();
for (const entry of await readdir('src')) {
  if (!entry.endsWith('.js')) continue;
  const js = await readFile('src/' + entry, 'utf8');
  for (const [, name] of js.matchAll(/\bTHREE\.(\w+)/g)) exports.add(name);
}
exports.delete('GLTFLoader');
await build({
  stdin: {
    contents: `export { ${[...exports].sort().join(',')} } from 'three';
      export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';`,
    resolveDir: process.cwd(),
  },
  format: 'esm', bundle: true, minify: true, target: 'es2020',
  outfile: vendor + '/three.js',
});
await copyFile('node_modules/three/LICENSE', vendor + '/three-LICENSE.txt');
const fonts = 'node_modules/@fontsource/barlow-condensed';
for (const weight of [600, 800, 900]) {
  await copyFile(fonts + '/files/barlow-condensed-latin-' + weight + '-normal.woff2', vendor + '/barlow-' + weight + '.woff2');
}
await copyFile(fonts + '/LICENSE', vendor + '/barlow-LICENSE.txt');
