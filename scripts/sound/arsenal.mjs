import { Patch, sin, turn } from './patch.mjs';

const weight = [[2, .48], [3, .27], [5, .12]];

// Purely fictional timbres. Round robins are separate performances of the
// transients, not just pitch changes to the same waveform.
export function arsenal(add) {
  for (let n = 0; n < 4; n++) {
    const pitch = [1, .967, 1.036, .99][n];
    const seed = 277 + 17911 * n;

    // Short ion pulses. The third pulse gets its own bright octave accent.
    add('pulse', new Patch(.25, seed)
      .noise(0, .043, .87, 6300, 1420, { q: 1.32, grit: 1.8 })
      .sweep(.001, .112, .61, 2730, 482 * pitch, { glide: .014, fm: 1.45, ratio: 1.52, grit: 1.27 })
      .sweep(.003, .138, .37, 1380, 875 * pitch, { glide: .009, fm: .51, ratio: 2, decay: .038 })
      .noise(.006, .132, .52, 5320, 638, { q: 6.26, motion: .17, glide: .016 })
      .sweep(.002, .152, .65, 387 * pitch, 109, { glide: .01, grit: 1.64, partials: weight })
      .sweep(.008, .107, .27, 1120, 317 * pitch, { glide: .024, partials: [[2.01, .24]] })
      .noise(.012, .16, .32, 1260, 210, { q: 1.5 })
      .clink(.03 + .001 * n, .17, 1.52)
      .reflections([[.015, .22], [.057, .13], [.114, .066]]), { drive: 1.55 });

    // Each rotary hit has two hard edges and a short dry, gritty midrange.
    add('rotor', new Patch(.178, seed * 2)
      .clink(0, .55, .72 * pitch, .48)
      .noise(.001, .039, 1.12, 5400, 2300, { grit: 2.4, q: 1.18 })
      .noise(.002, .095, .96, 1440, 440, { glide: .011, grit: 2.25, q: .95 })
      .sweep(.001, .108, .7, 251 * pitch, 92 * pitch, { glide: .01, partials: weight, grit: 1.9 })
      .noise(.012, .114, .66, 420, 155, { q: 1.52 })
      .clink(.032 + .002 * n, .44, 1.09 * pitch, .5)
      .reflections([[.0125, .24], [.055, .085]]), { drive: 1.76, highpass: 58, lowpass: 10200 });

    if (n === 3) continue;
    // A central wall of air, shattering fragments, then a falling, broad tail.
    add('scatter', new Patch(.69, seed * 5)
      .clink(0, .48, .58)
      .noise(.001, .07, 1.68, 7160, 2110, { glide: .013, grit: 2.8 })
      .noise(.002, .217, 1.42, 2100, 219 * pitch, { grit: 2.2, glide: .032, q: .65 })
      .noise(.008, .32, .76, 490, 85, { q: 1.14, grit: 2, glide: .041 })
      .sweep(.002, .325, 1.03, 265 * pitch, 58 * pitch, { glide: .025, partials: weight, grit: 2.5 })
      .sweep(.006, .23, .35, 660, 105 * pitch, { fm: .7, ratio: 1.77, grit: 2.2 })
      .noise(.035, .565, .4, 2530, 246, { q: .75, tremolo: .45, rate: 29, motion: .34 })
      .noise(.032, .55, .42, 362, 96, { q: 1.5, attack: .014 })
      .clink(.079, .24, 1.65 * pitch)
      .clink(.138, .17, 1.21 / pitch)
      .reflections([[.018, .22], [.037, .17], [.108, .12], [.158, .085], [.236, .041]], 3800),
      { drive: 1.4, lowpass: 13300 });

    // Capacitor discharge. A narrow crack, a steep pitch dive through a
    // sustained fifth and a distinct, distant repeat.
    add('rail', new Patch(.94, seed * 19)
      .noise(0, .085, 1.32, 9100, 1870, { glide: .02, grit: 3.1 })
      .sweep(0, .185, .68, 4640 * pitch, 144, { glide: .025, ratio: 1.96, fm: 1.9, decay: .054 })
      .sweep(.001, .382, .97, 880, 49, { glide: .016, partials: weight, grit: 2 })
      .noise(.011, .333, .84, 1230, 167, { q: 1.1, motion: .4, grit: 1.8 })
      .sweep(.016, .487, .38, 1510, 73.42, { glide: .032, partials: [[2.01, .7], [3, .4]], fm: 2.83 })
      .noise(.035, .672, .42, 4920, 367, { q: 4.1, motion: .16, rate: 7.9 })
      .sweep(.064, .596, .202, 486 * pitch, 221, { attack: .038, vibrato: .026, wobble: 26, ratio: 3.1, fm: 1.06 })
      .clink(.107, .22, .89 * pitch, 2.1)
      .reflections([[.028, -.14], [.061, .22], [.172, .26], [.225, .074], [.344, .091], [.51, .032]], 4700),
      { drive: 1.47, lowpass: 16200 });

    // Pods bark in pairs. Hollow low-mid thumps, then the exhaust swells
    // *after* each transient and sweeps away from the listener.
    add('pod', new Patch(.634, seed * 23)
      .clink(0, .48, .44 * pitch, 1.3)
      .noise(.002, .106, .76, 2300, 378, { q: 1.44, grit: 2 })
      .sweep(.004, .243, .94, 290, 61 * pitch, { glide: .036, partials: weight, grit: 2.4 })
      .sweep(.008, .166, .24, 740, 144, { ratio: 3.16, fm: 1.6 })
      .noise(.019, .51, .72, 820, 175, { q: .92, motion: .43, attack: .052, grit: 1.9 })
      .noise(.015, .478, .59, 3100, 538 * pitch, { q: 3.7, motion: .09, rate: 31, attack: .046, decay: .148 })
      .noise(.032, .545, .54, 3730, 1270, { q: .76, tremolo: .6, rate: 42, attack: .038 })
      .sweep(.033, .54, .153, 1045, 324 * pitch, { glide: .177, fm: .77, attack: .047, vibrato: .028 })
      .reflections([[.017, .15], [.08, .1], [.138, .074]]), { drive: 1.36 });
  }

  // An octave of glass, a low drum of energy and a falling after-tone.
  // One coherent strike replaces the scatter cloud when Lance is fitted.
  for (let i=0;i<2;i++) {
    const base=1+i*.051;
    add('lance',new Patch(.681,3023+i*71)
      .clink(0,.64,.67*base)
      .noise(0,.082,.87,6100,670,{q:1.6,grit:2.3})
      .sweep(.002,.153,.88,1860,238*base,{glide:.017,ratio:1.37,fm:2.1,grit:1.66})
      .sweep(.005,.365,.93,165,56*base,{glide:.024,partials:weight,grit:1.75})
      .noise(.02,.49,.5,1660,254,{attack:.022,q:2.83,rate:29,tremolo:.57})
      .sweep(.028,.465,.32,1160,280*base,{glide:.14,ratio:1.93,fm:.47,vibrato:.018})
      .reflections([[.027,.21],[.084,.13],[.138,.067]]),{drive:1.52});
    add('comet',new Patch(.345,707+i*179)
      .clink(0,.37,1.22*base)
      .noise(.001,.076,.77,3420,1240,{q:1.7,grit:1.45})
      .sweep(.003,.162,.9,439,89*base,{glide:.013,partials:weight,grit:1.67})
      .sweep(.011,.228,.3,374,1740*base,{ratio:2.18,fm:1.19,glide:.097,attack:.021})
      .noise(.014,.315,.85,4140,510,{q:2.16,motion:.13,tremolo:.5,rate:58,attack:.037})
      .reflections([[.022,.19],[.096,.067]]),{drive:1.47});
  }

  // Low resonant core and a delayed halo for Nova, Meteor and Quake.
  add('thunder',new Patch(.816,1975)
    .noise(0,.142,.81,1700,280,{q:.91,grit:2.44})
    .sweep(.002,.428,.99,225,45,{partials:weight,glide:.041,grit:1.6})
    .noise(.027,.708,.616,324,125,{q:1.66,motion:.26,tremolo:.32,rate:19,attack:.037})
    .noise(.047,.615,.42,3430,226,{q:.8,attack:.045})
    .sweep(.064,.55,.37,340,77,{glide:.15,fm:1.1,ratio:.75,attack:.067})
    .reflections([[.073,.24],[.149,.125]]),{drive:1.83});

  // Short, pitched air intake at spin or focus lock.
  add('phaseLock',new Patch(.39,337)
    .sweep(0,.145,.67,380,750,{ratio:1.47,fm:1.02,glide:.023})
    .sweep(.026,.292,.51,187,127,{glide:.018,partials:weight,grit:1.5})
    .noise(0,.3,.56,3360,1175,{q:1.9,rate:47,tremolo:.62,attack:.015})
    .clink(.054,.31,1.39)
    .reflections([[.043,.12],[.084,.095]]));

  add('pulseCrown', new Patch(.365)
    .sweep(0, .19, .54, 2610, 586, { glide: .016, ratio: 1.5, fm: 1.44 })
    .sweep(.003, .195, .75, 674, 144, { glide: .026, partials: weight, grit: 1.44 })
    .noise(0, .072, .8, 4210, 880, { q: 3.1 })
    .reflections([[.046, .23], [.092, .17], [.139, .075]]));

  add('ratchet', new Patch(.32)
    .clink(0, .65, .55)
    .clink(.012, .47, 1.74)
    .noise(.003, .114, .76, 848, 4510, { q: 1.7, decay: .087, tremolo: .44, rate: 93 })
    .clink(.072, .44, 1.09)
    .noise(.096, .104, .94, 5274, 467, { q: 1.55, grit: 2.12, glide: .011 })
    .clink(.104, .76, .46, 1.41)
    .sweep(.106, .12, .7, 333, 127, { glide: .006, partials: weight, grit: 1.4 })
    .clink(.123, .56, 1.47)
    .clink(.161, .19, 1.69));

  add('spool', new Patch(.325)
    .noise(0, .22, .85, 412, 3820, { q: 3.9, motion: .13, decay: .45, attack: .18, release: .02 })
    .layer(0, .24, .49, (t, x) => {
      const p = turn * t * (78 + 47 * x + 147 * x ** 5);
      return x * (.6 * sin(p) + .35 * sin(2.01 * p) + .21 * sin(4 * p + sin(1.51 * p)));
    }, .04, .009)
    .sweep(.001, .222, .43, 191, 49, { partials: weight, decay: .096 })
    .noise(.009, .213, .74, 140, 1076, { q: 4.4, attack: .162, decay: .6, motion: .085 })
    .clink(.203, .23, 1.1));

  add('cutIn', new Patch(.318)
    .sweep(0, .139, .75, 510, 108, { partials: weight, fm: 1.44 })
    .noise(0, .176, .58, 7900, 1350, { grit: 1.83, q: 2.8 })
    .sweep(.003, .154, .42, 171, 892, { glide: .027, fm: 1.35, ratio: 1.49 })
    .reflections([[.039, .21], [.077, .16], [.153, .084]]));
  add('cutOut', new Patch(.338)
    .sweep(0, .275, .52, 716, 62, { glide: .074, fm: 1.42, ratio: 2.13, partials: weight })
    .noise(.014, .28, .54, 2620, 420, { q: 1.46, attack: .012 })
    .clink(.057, .28, .87));

  // Continuous voices are joined with a cyclic crossfade. The game moves
  // the formants and level with spin and focus, independent of frame rate.
  add('turbine', new Patch(1.2)
    .layer(0, 1.2, .58, t => {
      const p = turn * 117 * t + .5 * sin(14 * t);
      return (.52 * sin(p) + .24 * sin(2 * p) + .13 * sin(6.5 * p) + .09 * sin(10 * p))
        * (.66 + .34 * sin(.25 * p));
    })
    .noise(0, 1.2, .52, 711, 675, { decay: 15, q: 2.1, rate: 29, tremolo: .74 })
    .noise(0, 1.2, .23, 3150, 3100, { decay: 17, q: 1.8, rate: 58, tremolo: .87 }),
    { loop: .2, drive: 1.86 });

  add('prism', new Patch(2.33)
    .layer(0, 2.33, .57, t => {
      const p = turn * 110 * t + .14 * sin(17 * t);
      const shimmer = .72 * sin(p * 1.5 + .8 * sin(18 * t));
      const detune = 1.34 * sin(.84 + 3.8 * t);
      return (.41 * sin(p + shimmer) + .38 * sin(2 * p + detune + shimmer) +
        .24 * sin(3 * p - detune) + .147 * sin(6 * p + shimmer) + .071 * sin(10 * p + detune) +
        .118 * sin(4.016 * p + .71 * sin(t * 9)) + .092 * sin(4.983 * p))
        * (.83 + .14 * sin(36 * t) + .07 * sin(89 * t));
    })
    .noise(0, 2.33, .31, 1620, 1440, { q: 3.44, decay: 99, rate: 5.1, motion: .24 })
    .noise(0, 2.33, .237, 4320, 3780, { q: 1.43, decay: 99, rate: 28, tremolo: .8 }),
    { loop: .33, drive: 1.62 });
}
