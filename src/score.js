// "Cross the Divide". A 64-bar arrangement. The score follows the game
// state at the *next subdivision* so changes leave the groove intact.
const scales = [
  [0, 2, 3, 5, 7, 8, 10],
  [0, 2, 3, 5, 7, 9, 10],
  [0, 1, 3, 5, 7, 8, 10],
  [0, 2, 4, 5, 7, 9, 11],
  [0, 2, 3, 6, 7, 8, 11],
  [0, 1, 3, 5, 7, 8, 11],
  [0, 2, 4, 6, 7, 9, 11],
];
const changes = [
  [0, 0, -2, -1, 0, 2, -2, 3],
  [0, 0, 3, 2, 0, -1, 3, -1],
  [0, 1, 0, -1, 0, 3, 1, 1],
  [-2, -2, 0, -1, -2, 2, 0, 0],
  [0, -2, 0, 1, 0, 4, 1, -2],
  [0, 0, -1, 1, 0, -2, 1, -1],
  [0, 2, -2, 4, 0, 4, 1, 0],
];
const hooks = [
  [7, 9, 11, 8, 7, 6, 4, 6],
  [7, 11, 10, 9, 7, 9, 12, 11],
  [7, 8, 4, 7, 9, 8, 7, 4],
  [9, 11, 13, 14, 11, 10, 9, 8],
  [7, 10, 11, 13, 14, 11, 10, 8],
  [7, 4, 7, 8, 9, 8, 7, 4],
  [11, 10, 8, 7, 9, 11, 15, 14],
];
// Keep the key centre common across transitions. Rhythms, mode, harmony
// and lead timbre change together on the next bar at a sector boundary.
const arrangements=[
  {tempo:124, lead:'pluck', accents:[0,3,7,10], percussion:[6,14]},
  {tempo:130, lead:'celesta', accents:[0,3,6,11]},
  {tempo:118, lead:'acid', accents:[2,3,6,13]},
  {tempo:126, lead:'pluck', accents:[0,4,7,14], choir:true},
  {tempo:108, lead:'celesta', accents:[0,5,9,14], choir:true},
  {tempo:136, lead:'acid', accents:[0,2,8,11], percussion:[3,6,11,14]},
  {tempo:116, lead:'celesta', accents:[0,6,10,15], choir:true},
];
const kicks = [
  [0, 6, 10], [0, 3, 10, 14], [0, 6, 8, 11], [0, 7, 10],
  [0, 6, 10, 14], [0, 3, 8, 10], [0, 4, 8, 12], [0, 3, 6, 10, 13],
];
const bass = [
  [0, 3, 6, 10, 12], [0, 2, 6, 9, 12, 15], [0, 6, 8, 11, 14], [0, 3, 6, 8, 10, 12, 15],
];
const ratio = semitones => 2 ** (semitones / 12);
function degree(scale, i) {
  return scale[(i % 7 + 7) % 7] + 12 * Math.floor(i / 7);
}

export class Score {
  constructor(mixer) {
    this.m = mixer;
    this.step = 0;
    this.due = 0;
    this.wave = 1;
    this.bpm = 124;
  }
  update({ boss, danger, bossPhase, overdrive, hasColossus, draft, wave, world }) {
    const m = this.m;
    if (!m.active || m.solo || !m.musicOn || !m.mix.score || !m.samples.has('kick')) return;
    if (wave) this.wave = wave;
    if (world !== undefined) this.world = world;
    const t = m.now;
    if (this.due < t - .06) this.due = t + .018;
    while (this.due < t + .164) {
      const beat = this.step % 16, bar = Math.floor(this.step / 16);
      if (!beat) {
        const style = (this.world ?? Math.floor((this.wave - 1) / 10)) % arrangements.length;
        this.style = style;
        const base = arrangements[style].tempo;
        this.bpm = base + (boss ? 10 : hasColossus ? 4 : 0) + (overdrive ? 8 : 0);
      }
      const hot = !!(boss || overdrive || hasColossus || danger > .65);
      this.play(this.due, bar, beat, hot, boss, bossPhase, overdrive, draft);
      this.due += 15 / this.bpm;
      this.step = (this.step + 1) % 1024;
    }
  }
  play(at, bar, s, hot, boss, phase, drive, draft) {
    const play = (name, level, pitch = 1, pan = 0, send = false, delay = 0, duration = 0) =>
      this.m.voice(name, level, { at, pitch, pan, delay, duration, send, group: 'music' });
    const style = this.style||0;
    const track=arrangements[style];
    const scale = scales[style], seq = changes[style];
    const part = Math.floor(bar / 8), measure = bar % 8;
    const root = boss && measure%2===0 ? (phase>=2?-3:0) :
      seq[(measure + (part % 2 ? 4 : 0)) % 8];
    const pitch = n => ratio(degree(scale, n));
    const gap = !hot && (part === 4 || (measure === 7 && s >= 12));
    const open = !hot && [0, 3, 4].includes(part);
    const step = 15 / this.bpm;
    const side = (bar % 2 ? -1 : 1);

    if (s === 0) {
      if (!measure && part !== 4) play('wash', .123, hot ? 1.09 : .86, side * .36);
      play('pad', .174, pitch(root + 2), -.61, true, 0, step * 18);
      play(track.choir?'halo':'pad', .139, pitch(root + (part === 4 ? 6 : 4)), .59, true, .021, step * 18);
      if (hot || part === 6) play('brass', .222, pitch(root), -.14);
      else if (!(bar % 4)) play('brass', .143, pitch(root - 3), -.21);
    }
    // The draft holds a filtered, half-time version of the same harmony.
    if (draft) {
      if (s === 0 || s === 8) play('bass', .16, pitch(root - 7));
      return;
    }

    if(!gap && track.percussion?.includes(s) && (!open||measure%2)){
      play('anvil',hot?.129:.082,s>8?1.13:.89,s>8?.44:-.42,true);
    }
    if(style===4 && s===8)play('halo',.107,pitch(root-3),-.32,true,0,step*15);
    if(style===6 && s===13 && !hot)play('celesta',.065,pitch(root+7),-.46,true);
    const motif = hooks[style];
    const kick = hot && (drive || phase >= 2) ? 6 : (measure + style + part) % 8;
    if (!gap && kicks[kick].includes(s)) play('kick', s === 0 ? .395 : .34, hot ? 1.06 : 1);
    if (!gap && (s === 12 || (s === 4 && !open))) play('snare', .232, hot ? 1.02 : .94, .04);
    if (s === 15 && (measure === 3 || measure === 7) && !gap) play('snare', .13, 1.19, -.29, true);
    if (!gap && (s % 4 === 2 || (!open && s % 4 === 0) || (drive && s % 2))) {
      const ghost = s % 4 !== 2;
      play('hat', ghost ? .064 : .113, ghost ? 1.19 : .96, s % 8 === 2 ? -.34 : .32, false, ghost ? .009 : 0);
    }
    const fill = measure === 7 || (hot && measure % 4 === 3);
    if (fill && [10, 13, 14, 15].includes(s)) {
      play('tom', .19 + (s === 15 ? .056 : 0), s === 10 ? 1.36 : 1.06 - (s - 13) * .14, (s - 12) * .16);
    } else if (hot && (s === 3 || s === 11)) {
      play('tom', .115, s === 3 ? 1.28 : .84, s === 3 ? -.52 : .48);
    }
    const pattern = hot ? 3 : (part + style) % 3;
    if ((!gap && bass[pattern].includes(s)) || (gap && !s)) {
      const octave = (s === 6 || s === 15) && !open ? 0 : -7;
      play('bass', s === 0 ? .3 : .255, pitch(root + octave + (s === 11 ? 4 : 0)), 0, false, .006, step * 2.85);
    }
    if ((boss || (part === 2 && measure % 2 === 0)) && [6, 10].includes(s)) {
      play('brass', .164, pitch(root + (s === 6 ? 4 : 0)), .32, true, 0, step * 2.3);
    }
    // A call across two bars answered by a variation in the upper register.
    const pulse=track.accents.indexOf(s);
    if ((style!==0 || part !== 0 || bar > 3 || hot) && pulse>=0 && (!open || pulse%2===0)) {
      const i = pulse + 4 * (bar % 2);
      const n = motif[(i + (measure >= 4 ? 2 : 0)) % 8] + (part === 4 ? 2 : 0) - 7;
      play(track.lead, open ? .141 : .119, pitch(n), side * .28, true, .008);
      if(boss && pulse===2)play('anvil',.123,.71,side*-.35,true,.012);
    }
    if ((drive || phase >= 2 || part === 7) && s % 4 === 2 && !gap) {
      play(style===5?'acid':'pluck', .092, pitch(root + (s === 2 || s === 14 ? 4 : 7)), -side * .48, true);
    }
  }
}
