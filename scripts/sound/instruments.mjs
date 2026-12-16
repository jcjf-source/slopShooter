import { Patch, sin, turn, hz, RATE } from './patch.mjs';
import { analogue, lowpass } from './synth.mjs';
import { drums } from './drums.mjs';

// Print the sub, octave saws and an overdriven midrange in parallel. The
// low oscillator is never detuned. The moving midrange carries the riff
// through a phone's high pass without needing another live voice.
function bass(mode) {
  const held=mode==='motor', torn=mode==='grind';
  const length=held?1.59:torn?.85:.71;
  const f=hz(33);
  const saw=analogue(torn?[-14,-4,5,13]:[-7,0,7],.25,held?.11:.069);
  const buzz=analogue([-17,1,19],.53,.143);
  const cab=lowpass(.84), bite=lowpass(1.42,true), edge=lowpass(.81);
  let p=0;
  return new Patch(length).layer(0,length,1,t=>{
    const pick=Math.exp(-t*(held?11:23));
    const drift=sin(t*(held?4.6:9.2));
    const q=f*(1+.073*Math.exp(-t*91)+.002*drift);
    p+=turn*q/RATE;
    const body=.92*sin(p)+.31*sin(2*p+.1)+.183*sin(3*p+.29);
    const a=saw(q*2,.43+.11*drift);
    const b=buzz(q*4,.31+.14*sin(t*10));
    const raw=a+.46*b+.26*sin(3*p+.78*sin(2*p));
    const drive=Math.tanh(raw*(torn?3.8:2.26)+body*.34);
    const tone=cab(drive,(held?292:torn?752:481)+(held?660:torn?1660:1090)*pick+133*drift);
    const rasp=bite(drive,395+(torn?190:90)*drift+625*pick);
    const amp=edge(Math.tanh(tone*1.52+rasp*(torn?.81:.66)),torn?2260:1390);
    const env=(.79+.21*pick)*Math.exp(-t*(held?.52:torn?1.44:1.22));
    return (body*1.03+amp*(held?.49:torn?.82:.67))*env;
  },.003,.109);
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
  const low = analogue([-7, 0, 6], .13, .096);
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
      return tone(v, 824 + 380 * sin(t * 2.5) + 135 * sin(t * 7));
    }, .216, .44)
    .noise(.031, 2.51, .112, 3150, 1280, { q: 1.52, attack: .257, decay: 2.5, motion: .39, rate: .83, release: .73 })
    .reflections([[.012, .37], [.027, -.19], [.052, .16], [.116, .09]]);
}

function lead() {
  const saw = analogue([-12, -6, 0, 4, 13], .29, .113);
  const edge = analogue([-3, 5], .85);
  const tone = lowpass(1.04);
  return new Patch(1.65)
    .layer(0, 1.65, .74, t => {
      const slide = .052 * Math.exp(-t * 78);
      const f = hz(69) * (1 - slide + .006 * sin(34 * t) * Math.min(1, t * 3));
      const v = saw(f, .28 + .19 * sin(t * 6)) + .38 * edge(f * .5);
      const layer = tone(v, 1210 + 1750 * Math.exp(-t * 8) + 321 * sin(6 * t));
      return Math.tanh(layer * 1.4) * Math.exp(-.78 * t);
    }, .023, .28)
    .reflections([[.017, -.25], [.031, .17], [.069, .116]]);
}

// A slow unison bend into a low octave, with the fifth heard through a
// resonant cabinet. The edge recedes after the attack, leaving the bass
// space to articulate underneath sustained notes.
function razor() {
  const lower=analogue([-12,-5,0,5,13],.31,.107);
  const upper=analogue([-17,-6,3,19],.37,.181);
  const tone=lowpass(1.12), cabinet=lowpass(.86);
  return new Patch(2.36)
    .layer(0,2.36,.79,t=>{
      const slide=1-.094*Math.exp(-t*35)+.004*sin(28*t)*Math.min(1,t*2);
      const f=hz(50)*slide;
      const body=lower(f,.38+.13*sin(4.3*t));
      const octave=upper(f*2,.32+.19*sin(7*t));
      const input=body+.74*octave+.14*sin(turn*hz(50)*t*3);
      const opening=1-Math.exp(-t*41);
      const colour=1660+opening*(1830*Math.exp(-t*3.2)+680*sin(t*5.1));
      const v=tone(Math.tanh(input*1.64),colour);
      return cabinet(Math.tanh(v*1.35)+.18*body,3670)*Math.exp(-t*.51);
    },.017,.44)
    .reflections([[.009,.19],[.027,-.15],[.055,.17],[.12,.1]],2200);
}

// Detuned low strings through a resonant sweep, with a long downward bend
// to land the end of a phrase. The pitch stays flat until the final third.
function descent() {
  const saw=analogue([-18,-8,1,11,19],.36);
  const fifth=analogue([-7,2,8],.2);
  const band=lowpass(1.32), cab=lowpass(.81);
  return new Patch(2.24)
    .layer(0,2.24,.83,t=>{
      const f=hz(38)*(1-.045*Math.exp(-t*21)) * 2**(-(Math.max(0,t-1.37)**2.4));
      const raw=saw(2*f)+.73*fifth(3*f)+.32*sin(turn*t*hz(38));
      const colour=401+1930*(1-Math.exp(-t*14))*Math.exp(-t*1.52);
      return cab(Math.tanh(2.21*band(raw,colour)),2710)*Math.exp(-t*.54);
    },.051,.44)
    .noise(.045,1.74,.178,1043,337,{attack:.14,q:1.12,motion:.24,rate:5})
    .reflections([[.023,-.27],[.059,.31],[.093,.12],[.16,-.14]],1550);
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

// The lead opens with a scoop and a sharp filter envelope, melts into
// narrow pulse waves and picks up vibrato only on longer held notes.
function signal() {
  const a=analogue([-18,-7,-3,2,8,17],.46,.123), b=analogue([-9,1,10],.61,.261);
  const sweep=lowpass(1.2), high=lowpass(.93), nasal=lowpass(1.57,true);
  return new Patch(2.14).layer(0,2.14,.71,t=>{
    const bite=Math.exp(-t*9.5), width=.44+.21*sin(4.3*t);
    const f=hz(60)*(1-.13*Math.exp(-t*57)+.011*sin(33.2*t)*Math.min(1,Math.max(0,(t-.154)*4)));
    const raw=a(f,width)+b(.5*f,.37+.17*sin(9*t))*.71;
    const filtered=sweep(raw,1490+3400*bite+555*sin(5.26*t));
    const mid=nasal(raw,942+320*bite+176*sin(t*9));
    return high(Math.tanh(1.51*filtered+.61*mid),4620)*Math.exp(-.59*t);
  },.014,.31).reflections([[.008,-.18],[.021,.29],[.04,.139],[.061,-.11]],3910);
}

// Phase-locked sub and detuned fifth through a hard-clipped mid band.
function claw(){
  const a=analogue([-11,1,13],.36), b=analogue([-7,9],.12);
  const scoop=lowpass(1.64,true), cone=lowpass(.81), fizz=lowpass(1.86,true);
  const output=new Patch(1.18);
  let phase=0;
  return output.layer(0,1.18,.68,t=>{
    const pick=Math.exp(-t*35);
    const f=hz(38)*(1+.126*pick+.0017*sin(t*18));
    phase+=turn*f/RATE;
    const raw=a(f)+b(f*1.5)*.8+.57*sin(phase*2+.38*sin(phase*3));
    const drive=Math.tanh(raw*5.3);
    const grit=drive-.52*scoop(drive,649)+.48*fizz(drive,2100+1600*pick);
    return (.53*sin(phase)+cone(Math.tanh(grit*2.15),1710+2100*pick+302*sin(t*17)))*Math.exp(-t*2.7);
  },.003,.19).noise(.001,.062,.42,2930,707,{q:1.74,decay:.018})
    .reflections([[.011,-.19],[.028,.15],[.089,.08]]);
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
  add('bass', bass('pick'), { highpass: 26, lowpass: 3410, drive: 1.64 });
  add('motor', bass('motor'), { highpass: 26, lowpass: 3050, drive: 1.54 });
  add('grind', bass('grind'), { highpass: 27, lowpass: 3950, drive: 1.89 });
  add('acid', acid(false), { highpass: 78, drive: 1.63 });
  add('squelch', acid(true), { highpass: 77, drive: 1.92 });
  add('brass', brass(), { lowpass: 5070, drive: 1.79 });
  add('strings', strings(), { highpass: 149, lowpass: 4410, drive: 1.19 });
  add('signal',signal(),{highpass:141,lowpass:6270,drive:1.42});
  add('claw',claw(),{highpass:58,lowpass:4580,drive:1.73});
  add('saw', lead(), { highpass: 160, lowpass: 6400, drive: 1.46 });
  add('razor', razor(), { highpass: 131, lowpass: 4160, drive: 1.38 });
  add('descent', descent(), { highpass: 110, lowpass: 3410, drive: 1.67 });
  add('pluck', pluck(false), { highpass: 166, lowpass: 5900, drive: 1.48 });
  add('stab', pluck(true), { highpass: 139, lowpass: 5780, drive: 1.71 });
  add('toll', bell(), { highpass: 120, lowpass: 5300, drive: 1.08 });
  add('crystal', crystal(), { highpass: 175, lowpass: 6800, drive: 1.2 });
}
