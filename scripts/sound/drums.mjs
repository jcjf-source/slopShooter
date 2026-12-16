import { Patch, sin, turn, hz, random } from './patch.mjs';
import { analogue, lowpass } from './synth.mjs';

function kick(crushed) {
  const duration = crushed ? .54 : .47;
  // Start with a sharp tap, fall onto the drum head and settle one semitone
  // below A1. Integrate the envelopes so the sweep has no phase resets.
  const fall = (t, height, speed) => height * (1 - Math.exp(-speed * t)) / speed;
  const head = t => turn * (49 * t + fall(t, 1010, 575) + fall(t, 159, 83) + fall(t, 27, 16));
  const drum = new Patch(duration)
    .layer(0, duration, .94, t => {
      const p = head(t);
      return (sin(p) + .235 * sin(2 * p + .48) + .116 * sin(3 * p)) * Math.exp(-t * (crushed ? 6.8 : 7.2));
    }, .00022, .088)
    .noise(.0005, .021, .82, 7960, 1520, { q: 1.53, decay: .004 })
    .sweep(.0005, .027, .41, 4130, 437, { ratio: .886, fm: 1.7, glide: .0033 });
  if (crushed) {
    const mid = lowpass(1.36);
    drum.layer(.009, .46, .34, t => {
      const p = head(t + .009);
      const x = Math.tanh(9 * (sin(2 * p) + .44 * sin(3 * p + .7)));
      return mid(x, 490 + 5200 * Math.exp(-12 * t)) * Math.exp(-t * 6);
    }, .021, .102);
    drum.noise(.003, .245, .25, 3070, 530, { q: 1.67, decay: .051 });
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

// A low tuned shell and a short burst of snare wire excite a gated room.
// Print the tail into the hit so its decay doesn't wash across the next beat.
function gatedSnare() {
  const air=lowpass(.72), body=lowpass(1.14,true), noise=random(95102);
  return new Patch(.55)
    .sweep(0,.264,1.09,346,168,{glide:.012,partials:[[1.96,.24],[2.82,.13]],decay:.083,grit:1.43})
    .sweep(.001,.169,.43,761,298,{glide:.007,decay:.047})
    .noise(.002,.194,1.12,4890,1430,{q:1.16,grit:1.83,decay:.071})
    .noise(.011,.317,.67,6760,2370,{q:.88,decay:.106,tremolo:.22,rate:92})
    .noise(.021,.246,.49,943,453,{q:1.63,decay:.079})
    .layer(.023,.297,1.14,(t,x)=>{
      const n=noise()*2-1;
      const v=air(n,3930-2070*x)+.93*body(n,618+131*sin(56*t));
      return v*(.73+.12*sin(171*t)+.07*sin(274*t))*Math.exp(-2.5*t);
    },.023,.036)
    .reflections([[.012,-.26],[.026,.27],[.042,.196],[.055,-.143],[.097,.081]],3410);
}

export function drums(add) {
  add('kick', kick(false), { highpass: 29, drive: 2.16 });
  add('piston', kick(true), { highpass: 28, drive: 2.41, lowpass: 8710 });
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
  add('snare',gatedSnare(), {drive:1.92, highpass:96,lowpass:9850});
  // A deep electronic rim shot for the slower, more open verses.
  add('rim',new Patch(.612)
    .sweep(0,.32,.89,441,181,{glide:.008,decay:.068,partials:[[1.83,.29],[2.56,.18]]})
    .sweep(.004,.255,.57,939,358,{glide:.013,decay:.041})
    .noise(.001,.17,.7,7480,3180,{q:1.1,decay:.042})
    .noise(.03,.448,.43,5680,956,{glide:.11,q:1.56,decay:.144,release:.16})
    .reflections([[.019,-.28],[.037,.24],[.068,.17],[.121,-.15],[.196,.09]],3240),
    {highpass:131,drive:1.74,lowpass:7940});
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
