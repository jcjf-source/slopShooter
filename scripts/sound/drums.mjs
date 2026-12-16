import { Patch, sin, turn, hz } from './patch.mjs';
import { analogue, lowpass } from './synth.mjs';

function kick(crushed) {
  const duration = crushed ? .52 : .39;
  // Start with a sharp tap, fall onto the drum head and settle one semitone
  // below A1. Integrate the envelopes so the sweep has no phase resets.
  const fall = (t, height, speed) => height * (1 - Math.exp(-speed * t)) / speed;
  const head = t => turn * (51 * t + fall(t, 1080, 555) + fall(t, 145, 75) + fall(t, 26, 14));
  const drum = new Patch(duration)
    .layer(0, duration, .94, t => {
      const p = head(t);
      return (sin(p) + .17 * sin(2 * p + .48)) * Math.exp(-t * (crushed ? 6 : 8.9));
    }, .00022, .088)
    .noise(.0005, .021, .82, 7960, 1520, { q: 1.53, decay: .004 })
    .sweep(.0005, .027, .41, 4130, 437, { ratio: .886, fm: 1.7, glide: .0033 });
  if (crushed) {
    const mid = lowpass(1.36);
    drum.layer(.009, .46, .55, t => {
      const p = head(t + .009);
      const x = Math.tanh(9 * (sin(2 * p) + .44 * sin(3 * p + .7)));
      return mid(x, 490 + 5200 * Math.exp(-12 * t)) * Math.exp(-t * 6);
    }, .021, .102);
    drum.noise(.003, .245, .44, 3070, 530, { q: 1.67, decay: .051 });
  }
  return drum;
}

function cymbal(length, decay, open) {
  // Six free-running pulse trains strike a resonant high noise band.
  const metal = [323, 516, 613, 845, 1156, 1722].map(f => {
    const pulse = analogue([0], 1);
    return () => pulse(f);
  });
  return new Patch(length)
    .noise(0, length, .9, 10110, 6170, { q: 1.84, decay })
    .noise(.001, length - .001, .5, 7400, 5210, { mode: 'high', decay: decay * .72 })
    .layer(0, length, open ? .34 : .24, t => {
      let value = 0;
      for (const wave of metal) value += wave();
      return Math.tanh(value) * Math.exp(-t / decay);
    }, .00031, length * .17)
    .sweep(0, .025, .19, 11780, 5530, { glide: .004, ratio: .38, fm: 2.54 });
}

export function drums(add) {
  add('kick', kick(false), { highpass: 29, drive: 2.16 });
  add('piston', kick(true), { highpass: 32, drive: 2.95, lowpass: 9730 });
  const clap = new Patch(.313);
  for (const [at, strength] of [[0, 1], [.009, .75], [.022, .94], [.029, .67]]) {
    clap.noise(at, .027, strength, 1810, 963, { q: 2, decay: .0066 })
      .noise(at, .021, .46 * strength, 6230, 2400, { q: 1.22, decay: .009 });
  }
  add('clap', clap
    .noise(.031, .28, .68, 2500, 1475, { q: 1.91, decay: .077 })
    .noise(.026, .25, .37, 6350, 3590)
    .reflections([[.012, -.26], [.024, .18], [.038, .16]], 5600),
    { highpass: 464, drive: 1.92 });
  add('snare', new Patch(.42)
    .sweep(0, .237, .87, 407, 188, { glide: .009, partials: [[2, .16], [2.92, .13]], decay: .071 })
    .sweep(.002, .13, .39, 760, 329, { glide: .006 })
    .noise(.001, .15, .82, 4130, 1650, { grit: 1.81 })
    .noise(.014, .38, .58, 7440, 2730, { tremolo: .26, rate: 77, q: 1.2, decay: .091 })
    .noise(.025, .29, .44, 1274, 640, { q: 1.47 })
    .reflections([[.018, .24], [.036, -.21], [.056, .19], [.091, -.13], [.143, .089]], 5970),
    { drive: 1.83, highpass: 118 });
  add('hat', cymbal(.079, .016, false), { highpass: 5140 });
  add('openHat', cymbal(.283, .076, true), { highpass: 4570 });
  add('shake', new Patch(.157)
    .noise(0, .114, .85, 9170, 5630, { q: 1.48, attack: .022, decay: .033, rate: 136, tremolo: .59 })
    .noise(.038, .115, .46, 6400, 7340, { attack: .009, rate: 73, tremolo: .61 }),
    { highpass: 3430 });
  add('splash', new Patch(1.38)
    .noise(0, 1.38, .73, 11970, 5280, { q: 1.16, motion: .21, rate: 5.4, tremolo: .22, decay: .37 })
    .noise(0, 1.27, .5, 5800, 3310, { mode: 'high', q: .96 })
    .noise(.016, 1.23, .34, 4710, 1560, { q: 1.52, motion: .17, rate: 8.6 })
    .sweep(.001, .63, .21, 6820, 4130, { glide: .07, ratio: 1.52, fm: 1.73 }),
    { highpass: 2270 });
  add('drum', new Patch(.706)
    .sweep(.005, .67, .86, 166, 76, {
      glide: .031, partials: [[1.55, .4], [2.04, .27], [2.28, .11], [3.62, .14]], grit: 1.35, decay: .144,
    })
    .sweep(.012, .485, .58, 219, 118, { glide: .011, fm: .47, ratio: 2.4, decay: .135 })
    .noise(0, .081, .85, 3470, 690, { q: 1.77 })
    .noise(.006, .54, .37, 580, 144)
    .reflections([[.019, .18], [.037, -.27], [.069, .24], [.097, -.15], [.196, .09]], 1180),
    { drive: 1.42, highpass: 52 });
  add('anvil', new Patch(.563)
    .noise(0, .051, .88, 5100, 2920, { q: 1.47, decay: .013 })
    .sweep(0, .23, .73, 492, 241, { glide: .013, ratio: 2.19, fm: 3.24, grit: 1.54 })
    .layer(0, .56, .47, t => {
      const p = t * turn * hz(62);
      return (sin(p) + sin(p * 2.31) * .77 + sin(p * 4.13) * .41) * Math.exp(-7.8 * t);
    })
    .reflections([[.031, .21], [.062, -.187], [.123, .09]]),
    { highpass: 134, drive: 1.82 });
  // One full bar at 120 BPM. Playback rate follows each sector's tempo.
  add('inlet', new Patch(2)
    .layer(0, 2, .58, (t, x) => {
      const p = turn * hz(38) * (2 ** (t * 1.5) - 1) / (1.5 * Math.LN2);
      return x ** 3 * (sin(p + 2.6 * sin(p * 1.002)) + .36 * sin(p * 1.986));
    }, .05, .013)
    .noise(0, 2, .63, 349, 10400, { q: 2.21, glide: 1.9, attack: 1.98, decay: 5 }),
    { highpass: 247, lowpass: 9680 });
}
