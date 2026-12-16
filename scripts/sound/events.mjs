import { Patch, sin, turn } from './patch.mjs';

const thick = [[2, .57], [3.02, .24], [4.98, .16]];

export function events(add) {
  for (let n = 0; n < 3; n++) {
    const seed = 481 + 51893 * n, p = [1, .92, 1.067][n];
    // A short, satisfyingly chunky centre on each hit. Armour, shield and
    // critical layers still have to be identifiable over it at low volume.
    add('impact', new Patch(.162, seed)
      .noise(0, .03, .87, 4820, 980, { q: 1.44, grit: 1.4 })
      .sweep(.002, .125, .83, 373 * p, 86 * p, { glide: .01, grit: 2.2, partials: thick })
      .noise(.003, .119, .68, 1460, 138, { q: .74, motion: .42 })
      .noise(.022, .117, .49, 3100, 870, { q: 1.62, tremolo: .84, rate: 66 }));
    add('plate', new Patch(.24, seed)
      .clink(0, .85, 1.03 * p, 1.5)
      .noise(0, .084, .76, 4050, 646, { q: 1.14, grit: 2 })
      .sweep(.001, .144, .71, 444, 215 * p, { fm: 1.7, ratio: 2.77, partials: thick, glide: .006 })
      .clink(.011, .36, 1.79 / p)
      .clink(.053, .18, .67 * p));
    add('blast', new Patch(.853, seed)
      .noise(0, .109, 1.12, 3621, 546, { q: 1.17, grit: 2.62, glide: .014 })
      .noise(.004, .47, 1.16, 910, 123, { q: .87, motion: .36, rate: 12, grit: 2, glide: .052 })
      .sweep(.002, .534, .98, 177 * p, 42, { partials: thick, glide: .036, grit: 1.74 })
      .noise(.022, .671, .86, 246, 56, { q: .92, motion: .44, rate: 9, grit: 1.78 })
      .noise(.043, .634, .31, 4220, 173, { q: .84, tremolo: .88, rate: 26 * p })
      .clink(.113, .27, .61 * p)
      .clink(.177 * p, .18, 1.6)
      .clink(.306 * p, .11, .8)
      .reflections([[.034, .19], [.098, .21], [.159, .17], [.265, .093]], 1700),
      { drive: 1.61, lowpass: 9700, highpass: 31 });
  }

  add('shield', new Patch(.269)
    .sweep(0, .206, .42, 1150, 338, { fm: 2.8, ratio: 1.57, glide: .039 })
    .sweep(.003, .243, .19, 1570, 514, { glide: .037, ratio: .77, fm: 1.66 })
    .noise(.004, .216, 1.29, 4250, 857, { q: 3.4, motion: .34, grit: 1.48 })
    .reflections([[.031, .16], [.072, .13]]));
  add('glass', new Patch(.315)
    .noise(0, .113, .77, 6750, 1384, { q: 1.42, grit: 1.33 })
    .noise(.018, .248, .43, 4765, 1546, { q: 2.7, tremolo: .89, rate: 53, motion: .33 })
    .clink(0, .76, 1.33)
    .clink(.033, .44, 2.12)
    .clink(.068, .25, 1.88)
    .clink(.094, .14, 2.47)
    .sweep(.002, .212, .65, 737, 120, { fm: 2.34, partials: thick, glide: .016 }));
  add('arc', new Patch(.244)
    .noise(0, .153, .9, 6900, 1080, { q: 1.1, motion: .36, rate: 64, tremolo: .53 })
    .sweep(0, .11, .73, 3070, 148, { fm: 2.43, ratio: 1.48, glide: .014 })
    .sweep(.02, .136, .43, 97, 132, { grit: 2.33, fm: 2.9, ratio: 6.13, decay: .047 })
    .reflections([[.021, .22], [.055, .11]]));
  add('deflect', new Patch(.298)
    .clink(0, .76, .95)
    .noise(.004, .24, .69, 5190, 808, { q: 6.1, motion: .14, rate: 14 })
    .sweep(.009, .217, .184, 1540, 931, { glide: .038, fm: 1.26, vibrato: .051, wobble: 34 }));

  // Hydraulic rails. A slow spool and two damped latches line up with the
  // conveyor reaching its stops. Keep this well below the warning cues.
  add('gantry',new Patch(1.49)
    .layer(.04,1.18,.43,(t,x)=>{
      const slide=sin(Math.PI*x);
      const drive=turn*(48*t+26*(t-1.18*sin(turn*x)/turn));
      return slide*(sin(drive)+.47*sin(2.02*drive)+.14*sin(6*drive+.3*sin(19*drive)));
    })
    .noise(.03,1.19,.62,201,498,{glide:.64,q:1.45,attack:.6,decay:1.28,tremolo:.34,rate:25,release:.47})
    .noise(.14,.97,.38,3460,630,{glide:.52,q:1.12,attack:.34,decay:.97,release:.43})
    .sweep(1.12,.34,.73,172,53,{glide:.029,partials:thick,decay:.075})
    .clink(1.12,.34,.48,1.82)
    .clink(1.18,.22,.41,1.48)
    .reflections([[.039,.19],[.096,.11]],1600),{highpass:51,lowpass:3350,drive:1.51});

  // Movement and power
  add('rush', new Patch(.497)
    .noise(0, .357, .72, 6320, 317, { q: 1.53, attack: .049, decay: .14, glide: .081 })
    .noise(.003, .354, .83, 450, 155, { q: 1.32, grit: 1.88 })
    .sweep(.002, .294, .65, 175, 51, { glide: .063, partials: thick })
    .sweep(.018, .308, .33, 984, 271, { fm: 1.33, glide: .088, attack: .044 })
    .clink(.144, .28, .53)
    .reflections([[.052, .18], [.139, .12]]));
  add('lift', new Patch(.96)
    .layer(0, .532, .58, (t, x) => {
      const p = turn * (42 * t + 89 * t * x * x);
      return (.36 + .64 * x) * (sin(p) + .71 * sin(1.5 * p) + .35 * sin(3.012 * p + sin(7 * p)));
    }, .08, .028)
    .noise(0, .543, .75, 349, 4780, { glide: .47, attack: .49, decay: 1, release: .067, q: 1.86 })
    .noise(.016, .575, .79, 159, 734, { q: .96, attack: .42, decay: 1, tremolo: .45, rate: 17 })
    .sweep(.51, .4, .94, 280, 55, { glide: .037, grit: 2.3, partials: thick })
    .noise(.508, .377, .86, 4120, 420, { q: 1.44 })
    .reflections([[.041, .14], [.163, .085]]));
  // Descending confirmation pair sits in the phone midrange where the
  // broad mechanical rumbles have the least energy.
  add('rift',new Patch(.681)
    .sweep(0,.19,.72,1340,1110,{glide:.048,attack:.015,release:.068,decay:.22,partials:[[2,.21],[3,.11]]})
    .sweep(.009,.227,.61,660,553,{glide:.042,attack:.019,decay:.171,fm:.66,ratio:2})
    .sweep(.221,.31,.67,1130,829,{glide:.071,attack:.012,decay:.237,release:.12,partials:[[2,.27],[3,.09]]})
    .sweep(.234,.362,.76,564,414,{glide:.062,attack:.017,decay:.22,fm:.71,ratio:2})
    .noise(.228,.26,.13,2830,1150,{q:2})
    .reflections([[.048,.18],[.118,.091]]),{highpass:190,lowpass:5100,drive:1.36});
  add('alarm', new Patch(.583)
    .sweep(0, .438, .78, 77, 73.42, { decay: .37, attack: .028, release: .17, grit: 1.85, partials: thick })
    .sweep(0, .476, .58, 133, 110, { decay: .31, attack: .04, fm: 1.44, ratio: 2, partials: thick })
    .sweep(.04, .386, .33, 365, 293, { decay: .24, attack: .01, fm: .88, ratio: 2, partials: thick })
    .noise(0, .475, .27, 1510, 214, { q: 2.12, motion: .36 })
    .reflections([[.035, .16], [.156, .135]]), { drive: 1.76 });
  add('hurt', new Patch(.397)
    .noise(.001, .173, .76, 870, 227, { q: 1.3, grit: 2 })
    .clink(.002, .43, .54)
    .sweep(.002, .283, .85, 247, 81, { fm: 1.85, ratio: 2.83, glide: .073, grit: 2, partials: thick })
    .sweep(.115, .267, .58, 144, 54, { fm: 1.13, ratio: 3.21, partials: thick, glide: .063 })
    .noise(.142, .24, .37, 1640, 146));
  add('heart', new Patch(.383)
    .sweep(0, .181, .96, 107, 53, { partials: thick, glide: .047, attack: .005 })
    .noise(.006, .134, .31, 360, 191, { q: .7, attack: .004 })
    .sweep(.16, .178, .63, 122, 64, { partials: thick, glide: .06, attack: .006 }),
    { lowpass: 640 });

  // Tonal confirmation and UI, printed at D4. Small, pitched intervals make
  // gate progress, a level, a full meter and a cash-out different by ear.
  add('tap', new Patch(.092)
    .noise(0, .025, .64, 5650, 2700, { q: 1.11 })
    .sweep(.001, .077, .87, 1020, 466, { glide: .006, partials: [[2, .15]] })
    .clink(.009, .23, .84, .33));
  add('ping', new Patch(.333)
    .sweep(0, .281, .82, 342, 293.665, { glide: .004, decay: .063, fm: 1.42, ratio: 2, partials: [[2, .21], [3, .11]] })
    .sweep(.003, .243, .34, 884, 881, { glide: .014 })
    .noise(0, .028, .44, 3510, 1310, { q: 1.52 })
    .reflections([[.067, .21]]));
  add('chime', new Patch(.888)
    .sweep(0, .86, .53, 299, 293.665, { glide: .008, attack: .002, fm: .4, ratio: 2, partials: [[2, .21], [3, .16], [4.003, .09]] })
    .sweep(.004, .797, .31, 588, 586, { attack: .012, fm: .44, ratio: 1.49 })
    .sweep(0, .36, .24, 1178, 1174, { fm: .35, ratio: 2.77 })
    .clink(0, .18, .63)
    .reflections([[.085, .17], [.172, .098]]));

  // The bridge bed is played from two different offsets for stereo width.
  add('wind', new Patch(3.72)
    .noise(0, 3.72, .66, 131, 97, { q: 1.56, rate: .62, motion: .31, decay: 300 })
    .noise(0, 3.72, .47, 510, 310, { q: 1.74, motion: .41, rate: .29, decay: 80 })
    .noise(0, 3.72, .19, 1740, 2120, { q: .8, rate: .84, motion: .48, decay: 91 })
    .sweep(0, 3.72, .11, 73.42, 73.42, { decay: 75, vibrato: .016, wobble: .61, partials: thick }),
    { loop: .52, lowpass: 4230, highpass: 46 });

  // Cold rain on the signal rails. Independent micro impacts are printed
  // into the loop to keep even the busiest storm down to two live voices.
  const rain=new Patch(3.64,713)
    .noise(0,3.64,.59,230,179,{ q:1.08, decay:88, motion:.12, rate:.62 })
    .noise(0,3.64,.44,1710,1470,{ q:.47, decay:73, motion:.18, rate:.5 })
    .noise(0,3.64,.22,4270,5700,{ q:1.32, decay:55, motion:.21, rate:.76 });
  for(let i=0;i<165;i++) {
    const at=rain.random()*3.56, pitch=940+rain.random()*3780;
    rain.noise(at,.038,.11+rain.random()*.35,pitch*1.84,pitch,{ q:3.52, attack:.001, decay:.009 });
    rain.sweep(at+.001,.054,.046,pitch,pitch*1.57,{ glide:.013, decay:.01 });
  }
  add('rain',rain,{loop:.54,highpass:66,lowpass:8500});

  const kiln=new Patch(3.51,1231)
    .noise(0,3.51,.87,196,165,{ q:.77, decay:81, motion:.41, rate:.423, grit:1.2 })
    .noise(0,3.51,.33,650,715,{ q:.86, decay:52, motion:.54, rate:.49 })
    .noise(0,3.51,.24,2620,1520,{ q:.96, decay:99, tremolo:.76, rate:.35, motion:.31 })
    .sweep(0,3.51,.25,55,55,{ vibrato:.037, wobble:.47, decay:70, partials:thick });
  for(let i=0;i<57;i++) {
    const pitch=300+kiln.random()*2200;
    kiln.noise(kiln.random()*3.4,.072,kiln.random()*.78,pitch*2.5,pitch*.38,
      {q:2.3, decay:.009, grit:2.4, glide:.009});
  }
  add('kiln',kiln,{loop:.49,highpass:39,lowpass:5620});

  add('void',new Patch(3.99,530)
    .noise(0,3.99,.45,320,275,{q:1.82,motion:.27,rate:.28,decay:81})
    .noise(0,3.99,.33,1470,780,{q:3.1,motion:.41,rate:.33,decay:120})
    .layer(0,3.99,.3,t=>{
      const p=turn*73.416*t+.8*sin(t*4.04);
      return .7*sin(p)+.35*sin(p*3+.33*sin(t*6.8))+.21*sin(p*5.987+sin(t*4))+
        .13*sin(p*8.985+1.8*sin(t*7.5))+.16*sin(p*4.997+1.54*sin(t*3.8));
    }),
    {loop:.74,highpass:41,lowpass:6400});
}
