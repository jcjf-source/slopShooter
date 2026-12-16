// npm run sound. The checked-in banks are ordinary mono PCM WAV files.
// One HTTP request per bank, no runtime synthesis, worker, codec or CDN.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { arsenal } from './sound/arsenal.mjs';
import { events } from './sound/events.mjs';
import { instruments } from './sound/instruments.mjs';
import { RATE } from './sound/patch.mjs';

const root = new URL('../assets/audio/', import.meta.url);
mkdirSync(root, { recursive: true });
let index = '// Printed by npm run sound. Cue points and lengths are in mono frames.\n';
const banks = {};
for (const build of [arsenal, events, instruments]) {
  const file = build.name;
  const clips = [], cues = {};
  let length = 0;
  build((name, patch, options) => {
    if (Object.values(banks).some(bank=>Object.hasOwn(bank.cues,name))) {
      throw new Error('Duplicate audio cue across banks: '+name);
    }
    const samples = patch.print(options);
    (cues[name] ??= []).push([length, samples.length]);
    clips.push(samples);
    length += samples.length;
  });
  const wav = Buffer.alloc(44 + length * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(length * 2, 40);
  let off = 44;
  for (const samples of clips) {
    for (const sample of samples) {
      wav.writeInt16LE(Math.round(sample * 32767), off);
      off += 2;
    }
  }
  writeFileSync(new URL(file + '.wav', root), wav);
  const hash = createHash('sha256').update(wav).digest('hex').slice(0, 10);
  banks[file] = { hash, length, cues };
  console.log(file, clips.length, 'clips', (length / RATE).toFixed(2) + 's', Math.round(wav.length / 1024), 'KiB');
}
index += 'export const rate = ' + RATE + ';\n';
index += 'export const banks = {\n';
for (const [key, { hash, length, cues }] of Object.entries(banks)) {
  index += '  ' + key + ': { hash: "' + hash + '", length: ' + length + ', cues: {\n';
  for (const [name, clips] of Object.entries(cues)) index += '    ' + name + ': ' + JSON.stringify(clips) + ',\n';
  index += '  } },\n';
}
writeFileSync(new URL('cues.js', root), index + '};\n');
