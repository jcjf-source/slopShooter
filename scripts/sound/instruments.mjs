import { Patch, sin, turn, hz } from './patch.mjs';
import { analogue, lowpass, choir, organ } from './synth.mjs';
import { drums } from './drums.mjs';

// Bass samples are rooted at A1. A single sub oscillator stays phase-stable
// under the detuned upper voices. The even partials carry bass onto phones.
function bass(mode) {
  const rolling = mode === 'motor', grit = mode === 'grind';
  const length = rolling ? .94 : grit ? .54 : .41;
  const f = hz(33);
  const osc = analogue(grit ? [-16, -4, 9, 17] : [-5, 4], rolling ? .36 : .64);
  const detune = analogue([-9, 12], .88);
  const filter = lowpass(grit ? 1.74 : 1.12);
  return new Patch(length).layer(0, length, 1, t => {
    const attack = Math.exp(-t * (rolling ? 16 : 32));
    const q = f * (1 + attack * (grit ? .13 : .024));
    const p = turn * f * t;
    const tone = osc(q * 2, .34 + .102 * sin(t * 9)) + .44 * detune(q * 4);
    const bite = grit ? 880 + 2110 * attack + 509 * sin(t * 31)
      : rolling ? 420 + 1350 * attack + 147 * sin(t * 13) : 280 + 2540 * attack;
    const rasp = filter(Math.tanh(tone * (grit ? 2.8 : 1.28)), bite);
    const body = .82 * sin(p) + .265 * sin(2 * p) + .127 * sin(3 * p + .36);
    return (body + rasp * (grit ? .94 : .66)) * Math.exp(-t * (rolling ? 1.1 : grit ? 3.2 : 5.6));
  }, .0034, .084);
}

function acid(accent) {
  const osc = analogue([0], .22);
  const a = lowpass(accent ? 5.7 : 4.2), b = lowpass(.76);
  return new Patch(.489).layer(0, .489, .76, t => {
    const env = Math.exp(-t * (accent ? 10 : 16));
    const cutoff = (accent ? 2430 : 1140) * env + 193;
    const saw = osc(hz(45) * (1 - .053 * Math.exp(-t * 126)));
    const v = Math.tanh(1.5 * a(saw, cutoff));
    return b(v + saw * .16, cutoff * 1.19) * Math.exp(-t * 4.5);
  }, .002, .09);
}

function brass() {
  const low = analogue([-7, 0, 6], .13);
  const high = analogue([-11, -4, 4, 13]);
  const growl = lowpass(1.53);
  return new Patch(1.46)
    .layer(0, 1.46, .8, t => {
      const f = hz(38) * (1 - .104 * Math.exp(-t * 23) + .003 * sin(t * 25));
      const v = low(f) + .66 * high(f * 2);
      const power = (1 - Math.exp(-t * 24)) * Math.exp(-t * 3.2);
      const filter = growl(Math.tanh(v * 1.57), 440 + 3170 * power);
      return (filter + sin(turn * hz(38) * t) * .313) * Math.exp(-t * 1.77);
    }, .054, .446)
    .noise(.01, .91, .28, 1640, 295, { q: 1.26, motion: .22, rate: 5, attack: .05 })
    .reflections([[.019, .162], [.048, -.13], [.093, .104], [.156, .089]]);
}

function strings() {
  const saw = analogue([-21, -9, -5, 0, 5, 13, 18], .24);
  const air = analogue([-18, -6, 7, 15]);
  const tone = lowpass(.79);
  return new Patch(2.62)
    .layer(0, 2.62, .83, t => {
      const f = hz(62) * (1 + .002 * sin(4.1 * t));
      const v = saw(f, .37 + .11 * sin(6 * t)) + .27 * air(f * 2);
      return tone(v, 1180 + 550 * sin(t * 3.7) + 181 * sin(t * 10));
    }, .216, .44)
    .noise(.031, 2.51, .112, 3150, 1280, { q: 1.52, attack: .257, decay: 2.5, motion: .39, rate: .83, release: .73 })
    .reflections([[.012, .37], [.027, -.19], [.052, .16], [.116, .09]]);
}

function lead() {
  const saw = analogue([-12, -6, 0, 4, 13], .29);
  const edge = analogue([-3, 5], .85);
  const tone = lowpass(1.04);
  return new Patch(1.65)
    .layer(0, 1.65, .74, t => {
      const slide = .052 * Math.exp(-t * 78);
      const f = hz(69) * (1 - slide + .006 * sin(34 * t) * Math.min(1, t * 3));
      const v = saw(f, .28 + .19 * sin(t * 6)) + .38 * edge(f * .5);
      const layer = tone(v, 1540 + 2240 * Math.exp(-t * 10) + 337 * sin(13 * t));
      return Math.tanh(layer * 1.4) * Math.exp(-.78 * t);
    }, .023, .28)
    .reflections([[.017, -.25], [.031, .17], [.069, .116]]);
}

// A second lead for the opening theme. The lower saw and its bright octave
// are printed together, so the octave still speaks over rapid fire even on
// phones where the bass and the detuned low voices nearly disappear.
function razor() {
  const main = analogue([-11, -5, -2, 2, 7, 12], .27);
  const upper = analogue([-17, -5, 4, 14], .39);
  const tone = lowpass(1.31);
  return new Patch(1.36)
    .layer(0, 1.36, .73, t => {
      const pitch = 1 - .032 * Math.exp(-t * 113) + .005 * sin(31 * t) * Math.min(1, t * 5);
      const f = hz(62) * pitch;
      const body = main(f, .44 + .16 * sin(6.7 * t));
      const bite = upper(f * 2, .28 + .15 * sin(13 * t));
      const input = body + (.66 + .25 * Math.exp(-t * 9)) * bite;
      const cutoff = 2760 + 3240 * Math.exp(-t * 15) + 415 * sin(t * 21);
      return tone(Math.tanh(input * 1.73), cutoff) * Math.exp(-.79 * t);
    }, .009, .24)
    .reflections([[.014, .21], [.028, -.147], [.053, .126]], 4700);
}

function pluck(stab) {
  const saw = analogue(stab ? [-17, -3, 5, 14] : [-8, 3, 11], stab ? .12 : .71);
  const filter = lowpass(stab ? 1.61 : 1.28);
  const f = hz(stab ? 50 : 62);
  return new Patch(.82).layer(0, .82, .77, t => {
    const env = Math.exp(-t * (stab ? 11 : 17));
    const p = turn * f * t;
    const v = saw(f * (1 - .012 * env), .346 + .1 * env);
    const fm = sin(p + 2.29 * env * sin(2 * p + .1)) * (stab ? .23 : .71);
    return (filter(v, 540 + env * (stab ? 4010 : 2950)) + fm) * Math.exp(-t * (stab ? 4.3 : 5.7));
  }, .004, .17).reflections([[.012, .21], [.034, -.19], [.063, .11]]);
}

function bell() {
  const tone = new Patch(2.47);
  const f = hz(62);
  for (const [ratio, gain, decay] of [
    [.502, .38, .72], [1, .67, .67], [1.004, .45, .583], [1.201, .26, .416],
    [1.502, .33, .46], [2.008, .45, .41], [2.509, .14, .355], [2.941, .33, .34],
    [3.761, .34, .24], [4.09, .17, .25], [5.27, .23, .16], [7.09, .12, .096],
  ]) {
    tone.sweep(0, 2.47, gain, f * ratio, f * ratio, { attack: .003, release: .4, decay });
  }
  return tone.noise(0, .046, .48, 5340, 1320)
    .reflections([[.024, .19], [.066, -.175], [.097, .14], [.159, .13]]);
}

function crystal() {
  const chime = new Patch(1.215);
  for (const [ratio, gain, decay] of [
    [1, .63, .386], [.994, .34, .319], [2.003, .33, .236], [3.011, .18, .155],
    [4.007, .26, .104], [5.43, .14, .041], [6.8, .146, .033],
  ]) {
    const f = ratio * hz(62);
    chime.sweep(0, 1.215, gain, f * 1.018, f, { glide: .009, attack: .003, release: .226, decay });
  }
  return chime
    .noise(0, .049, .12, 5780, 1790)
    .reflections([[.018, .16], [.039, -.11], [.061, .136]], 4890);
}

// Print one copy of each articulation. The arrangement transposes the samples
// and clocks their envelopes. No oscillators run during gameplay.
export function instruments(add) {
  drums(add);
  add('bass', bass('pick'), { lowpass: 3780, drive: 1.43 });
  add('motor', bass('motor'), { lowpass: 3430, drive: 1.45 });
  add('grind', bass('grind'), { lowpass: 4180, drive: 1.71 });
  add('acid', acid(false), { highpass: 78, drive: 1.63 });
  add('squelch', acid(true), { highpass: 77, drive: 1.92 });
  add('brass', brass(), { lowpass: 5070, drive: 1.79 });
  add('strings', strings(), { highpass: 149, lowpass: 4410, drive: 1.19 });
  add('saw', lead(), { highpass: 160, lowpass: 6400, drive: 1.46 });
  add('razor', razor(), { highpass: 177, lowpass: 6640, drive: 1.28 });
  add('pluck', pluck(false), { highpass: 166, lowpass: 5900, drive: 1.48 });
  add('stab', pluck(true), { highpass: 139, lowpass: 5780, drive: 1.71 });
  add('choir', choir(hz(50), false), { highpass: 122, lowpass: 4230, drive: 1.11 });
  add('alto', choir(hz(62), false), { highpass: 158, lowpass: 4860, drive: 1.12 });
  add('chant', choir(hz(50), true), { highpass: 132, lowpass: 4960, drive: 1.25 });
  add('organ', organ(hz(50)), { highpass: 89, lowpass: 5310, drive: 1.26 });
  add('toll', bell(), { highpass: 120, lowpass: 5300, drive: 1.08 });
  add('crystal', crystal(), { highpass: 175, lowpass: 6800, drive: 1.2 });
}
