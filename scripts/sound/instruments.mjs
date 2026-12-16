import { Patch, sin, turn, hz } from './patch.mjs';

const harmonics = [[2, .41], [3, .23], [4, .18], [5, .14], [6, .08], [7, .053]];

// Short resampled instruments allow tempo, arrangement and orchestration
// to change independently without a streaming decoder or a download per song.
export function instruments(add) {
  add('kick', new Patch(.368)
    .noise(0, .036, .8, 5140, 820, { q: 1.4 })
    .sweep(0, .094, .35, 830, 112, { glide: .007, grit: 1.67 })
    .sweep(.001, .353, .94, 207, 47, { glide: .018, partials: [[2, .29], [3, .11]], grit: 2, decay: .082 }),
    { highpass: 28, drive: 1.46 });
  add('snare', new Patch(.35)
    .sweep(0, .174, .85, 322, 178, { glide: .009, partials: [[2, .2], [3.02, .1]] })
    .sweep(.001, .094, .38, 622, 336, { glide: .005 })
    .noise(.002, .146, .71, 3820, 1287, { grit: 1.83 })
    .noise(.013, .264, .62, 6820, 2756, { tremolo: .31, rate: 61, q: 1.04 })
    .noise(.022, .22, .53, 1410, 770, { q: 1.66 })
    .reflections([[.016, .27], [.039, .21], [.083, .11]]), { drive: 1.73, highpass: 105 });
  add('hat', new Patch(.105)
    .noise(0, .068, .71, 11880, 6620, { q: 1.62, decay: .014 })
    .noise(0, .094, .49, 7840, 5730, { mode: 'high' })
    .sweep(0, .041, .16, 6740, 5700, { ratio: .43, fm: 2.6 }),
    { highpass: 4350 });
  add('wash', new Patch(1.32)
    .noise(0, 1.32, .72, 11210, 5240, { q: 1.07, motion: .14, rate: 6.2, tremolo: .17 })
    .noise(0, 1.16, .48, 5500, 3710, { mode: 'high', q: .81 })
    .noise(.016, 1.17, .37, 4700, 1360, { q: 1.53, motion: .17, rate: 9 }),
    { highpass: 2200 });
  add('tom', new Patch(.489)
    .sweep(0, .47, .86, 158, 72, { glide: .034, partials: harmonics, grit: 1.54 })
    .sweep(.003, .227, .33, 256, 141, { glide: .014, fm: .6, ratio: 2.4 })
    .noise(0, .087, .51, 2240, 485)
    .noise(.02, .35, .27, 450, 93));

  add('bass', new Patch(.493)
    .sweep(0, .478, .68, 93, hz(38), { glide: .006, fm: .88, ratio: 2, grit: 1.71, decay: .156, partials: harmonics })
    .sweep(.002, .429, .53, 75, hz(38) * .997, { glide: .011, partials: [[2, .24], [3, .16]] })
    .sweep(.001, .276, .33, 156, hz(50), { glide: .01, fm: 1.41, grit: 2, ratio: 2, partials: harmonics }),
    { lowpass: 2800, drive: 1.62 });
  add('pluck', new Patch(.625)
    .sweep(0, .61, .6, 309, hz(62), { glide: .007, fm: 1.92, ratio: 2, partials: harmonics })
    .sweep(.003, .569, .48, 298, hz(62) * .995, { glide: .012, partials: harmonics })
    .sweep(.001, .26, .26, 602, hz(74), { glide: .01, fm: 1.32, ratio: 2, partials: harmonics })
    .noise(0, .068, .21, 3440, 1120),
    { lowpass: 6500, drive: 1.63 });
  add('brass', new Patch(.876)
    .sweep(0, .865, .57, 122, hz(50), { glide: .034, decay: .352, attack: .029, fm: .47, ratio: 2, partials: harmonics })
    .sweep(0, .85, .56, 140, hz(50) * 1.014, { glide: .026, decay: .283, attack: .018, partials: harmonics })
    .sweep(.008, .847, .38, 286, hz(62) * .99, { glide: .028, decay: .25, attack: .052, partials: harmonics })
    .noise(.018, .477, .24, 780, 230, { motion: .12, attack: .019 }),
    { lowpass: 5100, drive: 1.77 });
  add('pad', new Patch(2.56)
    .layer(0, 2.56, .36, (t, x) => {
      const p = turn * hz(62) * t;
      let v = 0;
      for (const f of [.99, .998, 1.006, 1.012]) {
        const a = p * f + .32 * sin(3.8 * t * f);
        v += sin(a) + .38 * sin(2 * a) + .26 * sin(3 * a) + .13 * sin(4 * a) + .11 * sin(5 * a);
      }
      return v * (.81 - .26 * x);
    }, .235, .86)
    .noise(.04, 2.48, .13, 880, 1670, { q: 1.52, attack: .382, decay: 2.5, motion: .41, rate: .88, release: .81 }),
    { lowpass: 3680, highpass: 105 });

  // Resampled at written D4. The beating is inside each note, so these stay
  // wide when doubled but keep a solid centre on a mono phone speaker.
  const d=hz(62);
  add('celesta', new Patch(1.62)
    .layer(0,1.6,.61,(t)=>{
      const p=turn*d*t;
      return sin(p)*Math.exp(-2.55*t) + sin(p*2.003)*.41*Math.exp(-4*t)
        + sin(p*2.994)*.29*Math.exp(-5.6*t)
        + (sin(p*4.21)+sin(p*5.13))*.24*Math.exp(-17*t);
    },.0014,.33)
    .noise(0,.059,.12,5140,1830,{q:1.4})
    .reflections([[.016,.13],[.041,.084]]),{highpass:160,lowpass:6100});
  add('halo',new Patch(2.83)
    .layer(0,2.8,.32,(t,x)=>{
      const p=turn*d*t;
      let value=0;
      for(const f of [.993,.997,1.004,1.008]) {
        const v=p*f+.32*sin(29*t+400*f)*x;
        value+=sin(v)*.73+sin(v*2)*.38+sin(v*3)*(.34+.22*sin(t*2.7))
          +sin(v*5)*.164+sin(v*7)*(.073+.051*sin(t*3.9));
      }
      return value;
    },.372,.812)
    .noise(.04,2.73,.145,1540,2752,{q:1.76,attack:.44,release:.99,decay:2.12,motion:.41,rate:.51}),
    {highpass:168,lowpass:4050,drive:1.09});
  add('acid',new Patch(.475)
    .layer(0,.47,.79,(t)=>{
      const p=turn*d*t;
      return Math.exp(-7.5*t)*sin(p+(.33+3.8*Math.exp(-19*t))*sin(2*p));
    },.003,.082)
    .sweep(.002,.386,.49,d*.53,d*.5,{glide:.012,decay:.121,partials:harmonics}),
    {drive:1.81,highpass:95,lowpass:3380});
  add('anvil',new Patch(.616)
    .noise(0,.049,.81,4900,1980,{q:1.51,decay:.012})
    .sweep(0,.493,.63,172,112,{glide:.013,ratio:2.59,fm:3.41,grit:1.45})
    .layer(0,.58,.32,t=>{
      const phase=t*turn*286;
      return (sin(phase)+sin(phase*2.31)*.72+sin(phase*3.98)*.37)*Math.exp(-9*t);
    })
    .reflections([[.026,.18],[.063,.17],[.16,.073]]),{highpass:94,drive:1.35});
}
