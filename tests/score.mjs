// Exercise complete arrangements without rendering 2.5 hours of PCM. Use the
// actual sample lengths and include notes waiting for the look-ahead window.
import assert from 'node:assert/strict';
import { banks } from '../assets/audio/cues.js';
import { Score, TRACKS, trackForWave } from '../src/score.js';
import { VOICE_LIMITS } from '../src/mixer.js';

const cues = {...banks.instruments.cues,...banks.cathedral.cues};
const pipes=new Set(['foundation','pedal','reed','mixture','celeste']);
const chapter=Array.from({length:20},(_,i)=>trackForWave(i+1));
assert.deepEqual(chapter,[0,0,0,0,3,3,3,4,4,4,1,1,1,1,5,5,5,6,6,6]);
for(let w=1;w<=1000;w+=10){
  const families=[w,w+4,w+7].map(n=>TRACKS[trackForWave(n)].family);
  assert.equal(new Set(families).size,3);
}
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
      assert.ok(at + delay >= this.now && at + delay < this.now + .3);
      assert.ok(level > 0 && level < 1 && Math.abs(pan) <= 1);
      const bank=banks.cathedral.cues[name]?banks.cathedral:banks.instruments;
      const length = Math.min(cues[name][0][1] / bank.sampleRate / pitch, duration || Infinity);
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
  const sections=new Set();
  for (let frame = 0; frame / 30 < duration; frame++) {
    mixer.now = frame / 30;
    score.update({ world, ...state });
    sections.add(score.section);
  }
  assert.equal(sections.size,16);
  assert.ok(heard.size>0);
  const drums=heard.has('kick')||heard.has('piston');
  if(track.family==='synth'){
    assert.equal(drums,!state.draft);
    assert.ok([...heard].every(id=>id in banks.instruments.cues));
  } else if(track.family==='organ'){
    assert.ok(heard.has('pedal') && heard.has('foundation'));
    assert.ok([...heard].every(id=>pipes.has(id)),'Only organ ranks in '+track.title);
    if(!state.draft)assert.ok(heard.has('mixture')&&heard.has('reed'));
  } else {
    assert.ok(heard.has('voxLow'));
    assert.ok([...heard].every(id=>id.startsWith('vox')||(id==='toll'&&world===6&&state.boss)),
      'Unexpected accompaniment in '+track.title);
    if(!state.draft)assert.ok(heard.size>=6);
  }
  // There should be no drift after wrapping the entire 128-bar arrangement.
  assert.ok(Math.abs(score.due - duration - .018 - score.step * 15 / track.bpm) < 1e-7);
}

for (const [world, track] of TRACKS.entries()) {
  assert.ok(Number.isInteger(track.key),track.title+' needs a transposition in semitones');
  assert.ok(track.bpm>=64 && track.bpm<=104,track.title+' tempo outside the score range');
  if(track.family==='synth'){
    for(const line of track.patterns)assert.match(line,/^[rubtdxf.][rubtdxf.-]{3}( [rubtdxf.-]{4}){3}$/);
    const themes=[track.bars,track.counter,track.bridge,track.finale];
    assert.equal(track.patterns.length,4);
    assert.equal(new Set(themes.map(t=>JSON.stringify(t))).size,4);
    for(const theme of themes){
      assert.equal(theme.length,8);
      for(const [, ...notes] of theme){
        let prev=-1;
        for(const [at,n,len] of notes){
          assert.ok(Number.isInteger(at)&&at>prev&&Number.isInteger(n)&&len>0&&at+len<=16);
          prev=at;
        }
      }
    }
  }
  for (const state of states) probe(world, state);
}
console.log(TRACKS.length + ' complete arrangements × ' + states.length + ' states, peak ' + peak + ' scheduled voices ✓');
