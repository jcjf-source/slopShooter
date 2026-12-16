// These are performed at build time. No oscillators, resonators or singer
// models run in the game. The choir and pipes have their own 22.05 kHz bank.
import { Patch, sin, turn, hz, random, RATE, ease } from './patch.mjs';

const vowels = {
  a:[709,1160,2490,3440], e:[504,1710,2440,3330], i:[290,2110,2790,3580],
  o:[467,824,2460,3200], u:[323,681,2250,3260], m:[270,1010,2190,3100],
};
const unit = t => Math.max(0,Math.min(1,t));
const glide = t => ease(unit(t));

// A bank of damped resonators following a changing vocal tract. The poles
// move at control rate. Each singer keeps a separate glottal pulse and
// independent entrances, vowel timing, inhalation, drift and release.
function tract(bandwidth) {
  const r=Math.exp(-Math.PI*bandwidth/RATE), r2=r*r;
  let c=0, x1=0, y1=0, y2=0;
  return {
    tune(f){ c=2*r*Math.cos(turn*f/RATE); },
    sing(x){
      const y=(1-r)*(x-x1)+c*y1-r2*y2;
      x1=x;y2=y1;y1=y;
      return y;
    },
  };
}

function schola(midi,syllable,seconds,seed) {
  const rng=random(seed), sound=new Patch(seconds,seed+109);
  const vowel=syllable.at(-1), onset=syllable.length>1?syllable[0]:'';
  const upper=midi>=57, bass=midi<47;
  const target=vowels[vowel];
  const from=onset==='n'||onset==='m'?vowels.m:onset==='l'?vowels.i:
    onset==='r'?vowels.e:onset==='s'?vowels.u:target;
  for(let i=0;i<9;i++){
    const delay=.006+rng()*.058;
    const f=hz(midi)*2**((i-4)*.00236+(rng()-.5)*.0012);
    const vib=turn*(4.45+rng()*1.08), jitter=rng()*turn;
    const size=(.94+rng()*.12)*(upper?1.135:bass?.91:1);
    const dip=.023+rng()*.045;
    const shift=.095+rng()*.059;
    const lift=onset==='s'?.092:onset? .025:.009;
    const resonators=[tract(83),tract(111),tract(167),tract(244)];
    let ph=rng(), n=0, air=0;
    // The rising open phase has a shallow slope. Closing the glottis much
    // faster supplies the overtones for the upper vocal formants.
    sound.layer(delay,seconds-delay,.113,t=>{
      const mouth=glide((t-lift)/shift);
      if((n++&31)===0){
        const space=size*(1+.016*sin(t*2.5+jitter)-.028*glide((t-seconds+.64)/.6));
        for(let k=0;k<4;k++)resonators[k].tune(space*(from[k]+(target[k]-from[k])*mouth));
      }
      const vibrato=sin(t*vib+jitter+.23*sin(4.4*t))*(.0068+.002*sin(jitter+3*t))*glide(t*3.3);
      const pitch=f*(1-dip*Math.exp(-t*20)+vibrato+.004*sin(t*7.8+jitter)+.0021*sin(t*17.3+jitter));
      ph+=pitch/RATE;if(ph>=1)ph--;
      const noise=rng()*2-1;
      air+=.46*(noise-air);
      const breath=(.026+.12*Math.exp(-t*23))*air;
      const source=ph<.52?sin(Math.PI*ph/.52):ph<.708?-2.766*sin(Math.PI*(ph-.52)/.188):0;
      const open=onset==='s'?glide((t-.067)*18):onset==='r'?.76+.24*sin(t*turn*27)*(1-mouth):
        onset?.35+.65*mouth:1;
      const vocal=source*open+breath;
      const [a,b,c,d]=resonators;
      const voice=a.sing(vocal)+b.sing(vocal)*.73+c.sing(vocal)*.53+d.sing(vocal)*.29;
      const edge=onset==='s'?.093*(noise-air)*(1-glide(t*9.2)):0;
      const airColumn=.075*sin(turn*(ph-.124))+.029*sin(turn*ph*2);
      const level=(.80+.12*sin(t*3.55+jitter)+.08*sin(t*1.23+jitter))*(1+.12*glide((t-.1)*1.5));
      return (voice+open*airColumn+edge)*level;
    },onset?.031:.083,.36);
  }
  return sound.reflections([[.027,.18],[.068,-.14],[.109,.12],[.148,.065]],2800);
}

// Stop registrations. Each pipe speaks on a slightly different wind ramp.
// The 16' pedal has a stable pitch centre. Mutations, reeds and the drifting
// celeste live on separate manuals and are independently voiced in the score.
const stops={
  foundation:[
    [1,.73],[1.002,.39],[2,.28],[2.002,.18],[3.004,.085],[4,.093],[6,.038],[8,.022],
  ],
  mixture:[
    [1,.57],[.9986,.51],[2.004,.43],[3.001,.25],[4,.31],[4.01,.2],[5.996,.19],
    [7.99,.132],[8.015,.087],[9.98,.04],[11.98,.09],[16.004,.033],[18,.017],
  ],
  reed:[
    [1,.63],[2,.29],[2.003,.19],[3,.37],[4,.141],[5.002,.152],[6.002,.103],
    [7.008,.086],[8,.051],[9,.048],[10.02,.037],[12,.022],[13,.014],
  ],
  pedal:[
    [1,.82],[1.0004,.32],[2,.38],[2.003,.26],[3,.21],[3.992,.161],
    [4.003,.1],[6,.087],[8,.076],[10,.019],[12.009,.028],[15,.017],
  ],
  celeste:[
    [1,.51],[1.0054,.42],[1.997,.19],[2.009,.1],[3,.056],[4,.04],[4.02,.033],[5.01,.02],
  ],
};

function pipes(name,midi,seconds){
  const rng=random(8713+midi);
  const patch=new Patch(seconds);
  const base=hz(midi), isPedal=name==='pedal';
  for(const [ratio,amplitude] of stops[name]){
    const phase=turn*rng(), delay=.002+rng()*(isPedal?.033:.012);
    const freq=base*ratio;
    const attack=(isPedal?.064:.02)+rng()*.031;
    const drift=.8+rng()*3;
    patch.layer(delay,seconds-delay,amplitude*.48,t=>{
      const air=sin(drift*t+phase)*.053+.027*sin(t*7.035);
      const speech=Math.exp(-t*45);
      const p=turn*freq*t+phase+air+.39*speech;
      return (sin(p)+.29*speech*sin(p*2.012))*(1+.02*sin(t*4.13+phase));
    },attack,.16);
  }
  const chiff=name==='reed'?.119:name==='mixture'?.088:.054;
  return patch.noise(.001,.16,chiff,3810,820,{q:2.4,attack:.008,decay:.043,release:.05})
    .noise(.017,seconds-.03,.038,2240,1470,{q:1.06,attack:.1,decay:6,release:.32})
    .reflections([[.018,.141],[.041,-.16],[.073,.134],[.129,.11]],3100);
}

export function cathedral(add){
  // Pitch centres lie near the sung line to avoid exaggerated shifts of
  // the vocal formants. The consonants carry through soft attacks in mono.
  for(const [key,syllable,midi,seconds,seed] of [
    ['voxLow','o',40,4.82,808],['voxHum','mu',45,3.4,839],
    ['voxO','o',50,3.8,104],['voxA','a',51,3.54,812],
    ['voxNo','no',50,2.84,340],['voxRe','re',52,2.38,905],
    ['voxSa','sa',53,2.73,161],['voxLu','lu',54,2.94,205],
    ['voxLi','li',55,2.19,718],['voxHigh','a',62,3.5,114],
    ['voxAir','e',64,2.75,600],
  ]) add(key,schola(midi,syllable,seconds,seed),{highpass:57,lowpass:6320,drive:1.16});

  for(const [name,midi,seconds] of [
    ['pedal',33,4.65],['foundation',50,3.85],['reed',60,2.93],
    ['mixture',62,3.12],['celeste',65,2.9],
  ])add(name,pipes(name,midi,seconds),{highpass:24,lowpass:8050,drive:.82});
}
