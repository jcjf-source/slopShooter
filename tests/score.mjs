// Exercise complete arrangements without rendering 2.5 hours of PCM. Use the
// actual sample lengths and include notes waiting for the look-ahead window.
import assert from 'node:assert/strict';
import { banks, rate } from '../assets/audio/cues.js';
import { Score, TRACKS } from '../src/score.js';
import { VOICE_LIMITS } from '../src/mixer.js';

const cues = banks.instruments.cues;
const states = [
  {}, { hasColossus: true, overdrive: true }, { draft: true },
  { boss: true }, { boss: true, bossPhase: 2, overdrive: true },
];
let peak = 0;

function probe(world, state) {
  const track = TRACKS[world];
  const voices = [];
  const heard = new Set();
  const mixer = {
    now: 0, active: true, musicOn: true, mix: { score: 66 }, samples: new Set(Object.keys(cues)),
    syncEcho(bpm) { assert.equal(bpm, track.bpm); },
    pump(at, beat) {
      assert.ok(at >= this.now);
      assert.ok(Math.abs(beat - 60 / track.bpm) < 1e-7);
    },
    voice(name, level, { at, delay, pitch, duration, group, pan }) {
      assert.equal(group, 'music');
      assert.ok(cues[name], 'Missing instrument ' + name);
      assert.ok(pitch >= .22 && pitch <= 4, 'Playback rate clipped on ' + name);
      assert.ok(at + delay >= this.now && at + delay < this.now + .24);
      assert.ok(level > 0 && level < 1 && Math.abs(pan) <= 1);
      const length = Math.min(cues[name][0][1] / rate / pitch, duration || Infinity);
      for (let i = voices.length - 1; i >= 0; i--) {
        if (voices[i] <= this.now) voices.splice(i, 1);
      }
      voices.push(at + delay + length);
      peak = Math.max(peak, voices.length);
      assert.ok(voices.length <= VOICE_LIMITS.music, track.title + ' exceeded music polyphony');
      heard.add(name);
    },
  };
  const score = new Score(mixer);
  const duration = 128 * 240 / track.bpm;
  let counter = false;
  for (let frame = 0; frame / 30 < duration; frame++) {
    mixer.now = frame / 30;
    score.update({ world, ...state });
    if (track.counter.includes(score.line)) counter = true;
  }
  if (!state.boss) assert.ok(counter);
  if (state.draft) assert.ok(!heard.has('kick') && !heard.has('piston'));
  else assert.ok(heard.has('kick') || heard.has('piston'));
  if (state.boss) assert.ok(heard.has('chant') && heard.has('toll'));
  // There should be no drift after wrapping the entire 128-bar arrangement.
  assert.ok(Math.abs(score.due - duration - .018 - score.step * 15 / track.bpm) < 1e-7);
}

for (const [world, track] of TRACKS.entries()) {
  for (const line of track.patterns) assert.match(line, /^[ruf.][ruf.-]{3}( [ruf.-]{4}){3}$/);
  assert.equal(track.bars.length, 8);
  assert.equal(track.counter.length, 8);
  for (const state of states) probe(world, state);
}
console.log(TRACKS.length + ' complete arrangements × ' + states.length + ' states, peak ' + peak + ' scheduled voices ✓');
