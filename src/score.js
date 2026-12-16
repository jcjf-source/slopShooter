import { TRACKS, CHORDS, REQUIEM } from './repertoire.js';
export { TRACKS };

// 128 bars per sector. The same theme returns with new harmony, orchestration
// or rhythm. Boss encounters insert their own eight-bar refrain without
// changing tempo. Each step is clocked by Web Audio, not the frame delta.
const form = [
  { name: 'theme' }, { name: 'pulse' },
  { name: 'answer', counter: true }, { name: 'lift', swap: true },
  { name: 'drop', swap: true }, { name: 'hymn', counter: true },
  { name: 'build', counter: true, swap: true }, { name: 'chorus' },
  { name: 'bridge', counter: true, swap: true }, { name: 'reply' },
  { name: 'pulse', counter: true }, { name: 'lift', counter: true },
  { name: 'hymn', swap: true }, { name: 'rise' },
  { name: 'drop', counter: true }, { name: 'finale' },
];
const starts = [0, 2, 7, 14];
const ratio = semitones => 2 ** (semitones / 12);
const BASS = { r: 0, f: 7, u: 12 };
const voices = {
  // Sample root relative to D4. Bass and acid lines use lower registers.
  bass: -29, motor: -29, grind: -29, acid: -17, squelch: -17,
  organ: -12, choir: -12, chant: -12, brass: -24, stab: -12,
  saw: 7, strings: 0, alto: 0, pluck: 0, toll: 0, razor: 0, crystal: 0,
};
// Articulation, register and send for the featured instruments.
const leads = {
  razor: { level: .26, offset: 0, send: true },
  saw: { level: .22, offset: 0, send: true },
  pluck: { level: .229, offset: 0, send: true },
  crystal: { level: .289, offset: 0, send: true },
  acid: { level: .286, offset: -12, send: true },
  stab: { level: .244, offset: -12, send: true },
  chant: { level: .252, offset: -12, send: 'hall' },
  choir: { level: .235, offset: 0, send: 'hall' },
  organ: { level: .268, offset: -12, send: 'hall' },
  brass: { level: .226, offset: -12, send: 'hall' },
};
const patterns = TRACKS.map(song => song.patterns.map(line => line.replaceAll(' ', '')));
const floor = [0, 4, 8, 12];
const half = [[0, 6, 11], [0, 3, 10, 14]];
const broken = [[0, 3, 6, 10], [0, 6, 9, 11], [0, 3, 8, 10, 14], [0, 7, 9, 14]];
const synth = [[0, 6, 8, 10], [0, 3, 8, 11, 14]];
const arp = [1, 3, 2, 3, 1, 2, 3, 2];

export class Score {
  constructor(mixer) {
    this.m = mixer;
    this.reset();
  }

  reset(take = 0) {
    this.take = take;
    this.step = 0;
    this.due = 0;
    this.wave = 1;
    this.world = undefined;
    this.style = undefined;
    this.bpm = TRACKS[0].bpm;
    this.bossBar = 0;
    this.boss = false;
    this.titan = false;
  }

  update(state) {
    const m = this.m;
    if (!m.active || m.solo || !m.musicOn || !m.mix.score || !m.samples.has('kick')) return;
    if (state.wave) this.wave = state.wave;
    if (state.world !== undefined) this.world = state.world;
    const now = m.now;
    // A new pin chosen while paused should start as soon as play resumes.
    if (this.world !== undefined && this.world !== this.style && this.due < now) this.step = 0;
    // Skip catch-up bursts after suspending the tab. The next subdivision
    // resumes the phrase, even if the simulation clock stopped for a hit.
    if (!this.due || this.due < now - .055) this.due = now + .018;
    while (this.due < now + .175) {
      const s = this.step % 16;
      if (!s) this.beginBar(state);
      this.s = s;
      this.at = this.due + (s % 2 ? this.song.shuffle * this.unit : 0);
      this.play(state);
      this.due += this.unit;
      this.step = (this.step + 1) % (form.length * 128);
    }
  }

  beginBar(state) {
    const style = (this.world ?? Math.floor((this.wave - 1) / 10)) % TRACKS.length;
    this.entering = this.style !== style;
    if (this.entering) {
      this.style = style;
      this.song = TRACKS[style];
      this.bpm = this.song.bpm;
      this.unit = 15 / this.bpm;
      this.m.syncEcho(this.bpm, this.due);
      this.step = 128 * starts[this.take % starts.length];
    }
    this.bar = Math.floor(this.step / 16);
    const position = this.bar % 8;
    const section = form[Math.floor(this.bar / 8)];
    const p = this.part = section.name;
    this.bossBar = this.boss && !this.entering ? (this.bossBar + 1) % 16 : 0;
    this.boss = !!state.boss;
    this.titan = this.boss || !!state.hasColossus;
    this.frenzy = this.boss && state.bossPhase >= 2;
    // The sector calls, the choir answers. Swap the phrases halfway through
    // to bring in the second half of the sector melody on longer fights.
    this.measure = this.boss ? this.bossBar % 8 : position;
    this.refrain = this.boss && (this.bossBar >= 4 && this.bossBar < 12);
    const counter = !this.boss && section.counter;
    const verses = this.refrain ? REQUIEM : counter ? this.song.counter : this.song.bars;
    const swap = !this.boss && section.swap;
    this.line = verses[(this.measure + (swap ? 4 : 0)) % 8];
    this.lead = counter ? this.song.answer : this.song.lead;
    if (this.refrain) this.lead = this.measure % 2 ? 'choir' : 'chant';
    else if (!this.boss && p === 'hymn') this.lead = 'choir';
    else if (!this.boss && p === 'reply') this.lead = style === 2 ? 'stab' : 'pluck';
    this.chord = CHORDS[this.line[0]];
    this.build = !this.boss && ['build', 'lift', 'rise'].includes(p);
    this.quiet = !this.titan && (p === 'hymn' || p === 'bridge' || (this.build && position < 3));
    this.peak = this.titan || ['chorus', 'drop', 'finale'].includes(p);
    this.gothic = this.boss || style === 4 || (!this.titan && p === 'hymn');
    this.pattern = patterns[style][(this.bar % 4 === 3 || p === 'pulse' || p === 'reply') ? 1 : 0];
  }

  hit(name, level, pan = 0, pitch = 1, send = false, delay = 0, duration = 0) {
    this.m.voice(name, level, { at: this.at, group: 'music', pan, pitch, delay, send, duration });
  }

  note(name, pitch, level, steps, pan = 0, send = false, delay = 0) {
    const sample = name === 'choir' && pitch > -6 ? 'alto' : name;
    this.m.voice(sample, level, {
      at: this.at, group: 'music', pulse: true, pitch: ratio(pitch - voices[sample]),
      duration: steps * this.unit, pan, send, delay,
    });
  }

  play(state) {
    const { s, measure, unit, style, part, chord } = this;
    const side = measure % 2 ? -1 : 1;
    const drive = !state.draft && !!state.overdrive;
    const intense = drive || this.peak || state.danger > .65;
    const hush = state.draft || (this.quiet && !drive);
    const cut = !intense && !state.draft && measure === 7 && s >= (this.build ? 13 : 14);
    if (!s) {
      if (!state.draft && !measure && !hush) this.hit('splash', .123, side * -.43, this.peak ? 1.04 : .87);
      if (!state.draft && !this.boss && measure === 7 && (this.build || part === 'bridge')) {
        this.hit('inlet', .184, -.15, this.bpm / 120);
      }
      this.changes(state.draft, hush);
    }
    if (state.draft) {
      // Decisions keep the harmony and clock, through the draft low pass.
      if (s % 8 === 0) this.note('motor', chord[0] - 36, .169, 6);
      if (s === 6 || s === 12) this.note('pluck', chord[s === 6 ? 3 : 2], .092, 4, side * .36, true);
      return;
    }
    // A new threat can announce itself without waiting for the next bar.
    if (!this.titan && (state.hasColossus || state.boss)) {
      this.titan = true;
      if (state.boss) this.note('chant', chord[1] - 12, .281, 6, -.19, 'hall');
      else this.note('brass', chord[0] - 24, .215, 6, -.19, 'hall');
      this.hit('anvil', .131, .37, .77, 'hall');
    }
    if (cut) return;
    this.rhythm(intense, drive, hush);
    this.bass(hush);
    this.motif(hush, intense);
    if (hush) return;

    // A higher register opens in Overdrive and in the final boss phase.
    const running = drive || this.frenzy || (style === 1 && this.peak) || (style === 6 && !this.build);
    if (s % 2 === 0 && (running || (part === 'pulse' && !this.boss))) {
      const index = (s / 2 + (measure % 2 ? 4 : 0)) % arp.length;
      const pitch = chord[arp[index]] + (drive && s % 8 === 6 ? 12 : 0);
      this.note(style === 5 && pitch <= 12 ? 'stab' : 'pluck', pitch, drive ? .115 : .083, 2.24, side * (s % 4 === 0 ? -.55 : .53));
    }
    if (this.build && measure >= 4) {
      const length = measure === 7 ? 1 : measure === 6 ? 2 : 4;
      if (s % length === 0) this.hit('snare', .092 + (.115 * (measure - 4 + s / 16)) / 4,
        .24 * Math.sin(s * 2), .88 + (measure - 4 + s / 16) * .16, false, unit * .065);
    }
  }

  changes(draft, hush) {
    const { style, chord: [root, a, b, c], measure, part, gothic, peak, boss } = this;
    const sacred = gothic || style === 3 || style === 5;
    const bed = sacred ? 'organ' : 'strings';
    const scale = draft ? .65 : hush ? 1.14 : sacred ? .94 : .85;
    const reversed = this.bar % 4 >= 2 ? -1 : 1;
    this.note(bed, a - 12, .132 * scale, 13.7, -.79 * reversed, 'hall');
    this.note(sacred ? 'choir' : bed, b - 12, .142 * scale, 14.1, .79 * reversed, 'hall', .021);
    if (boss && measure < 2) {
      this.note('choir', c - 12, .237, 13.8, -.34, 'hall', .014);
    } else if (hush || sacred || style === 1 || style === 6) {
      this.note(gothic ? 'organ' : 'strings', c - 12, .112 * scale, 13.8, -.23, 'hall', .014);
    }
    if (draft) return;
    if (gothic && measure % 4 === 0) this.note('toll', root - 12, .22, 26, .28, 'hall');
    if ((!hush && (peak || style === 3)) || (!measure && part === 'theme')) {
      this.note('brass', root - 24, boss ? .229 : .159, 8.5, -.16, 'hall');
    }
  }

  rhythm(intense, drive, hush) {
    const { m, at, s, style, measure, part, boss, gothic, frenzy, build } = this;
    const halfTime = gothic && !frenzy && !drive;
    const metal = style === 3 || style === 5 || (boss && (style === 2 || this.refrain));
    const house = style === 0 || style === 3 || style === 6;
    let kicks = floor;
    if (halfTime) kicks = half[measure % 2];
    else if (!drive && !frenzy && style === 2) kicks = broken[measure % 4];
    else if (!drive && !frenzy && style === 1) kicks = synth[measure % 2];
    if (hush) kicks = part === 'bridge' || build ? [0, 10] : [0];
    if (kicks.includes(s)) {
      const level = s ? .456 : .512;
      this.hit(metal ? 'piston' : 'kick', hush ? .292 : level, 0, halfTime ? .924 : 1);
      m.pump(Math.max(at, m.now), this.unit * 4, hush ? .78 : halfTime ? .64 : house ? .31 : .45);
    }
    if (hush) {
      if (measure >= 4 && s % 4 === 2) this.hit('shake', .101, s < 8 ? -.44 : .44, .91);
      return;
    }
    if (halfTime ? s === 8 : s % 8 === 4) {
      this.hit(!halfTime && house ? 'clap' : 'snare', halfTime ? .331 : .257, .032,
        halfTime ? .82 : style === 1 ? .92 : 1, halfTime ? 'hall' : false, .008);
      if (metal || (house && intense)) this.hit('snare', .126, -.17, 1.125, false, .016);
    }
    const fill = measure % 4 === 3 && s >= 11 && !build;
    if (s % 4 === 2 && !fill) {
      const open = !halfTime && (house || style === 5 || s === 14);
      const pan = s % 8 === 2 ? -.29 : .35;
      this.hit(open ? 'openHat' : 'hat', s % 8 === 2 ? .129 : .105, pan, s < 8 ? .963 : 1.021, false, .003);
    } else if (s && !fill && !halfTime && (s % 4 === 0 || (intense && s % 4 === 3))) {
      this.hit('hat', s % 2 ? .069 : .062, s % 2 ? -.43 : .34, s < 8 ? 1.18 : 1.07);
    }
    if (!halfTime && !fill && (s === 1 || s === 7 || s === 9 || s === 15)) {
      this.hit('shake', (s % 8 === 1 ? .06 : .089), s < 8 ? -.63 : .63, s % 8 === 1 ? .94 : 1.1);
    }
    if (fill) {
      if (s !== 12) this.hit('drum', s === 15 ? .233 : .182, (s - 13) * .28, 1.49 - (s - 11) * .181, false, 0, .325);
    } else if (halfTime && [3, 6, 10, 14].includes(s)) {
      this.hit('drum', s === 6 ? .239 : .168, s > 8 ? -.47 : .47, s % 4 === 2 ? 1.34 : .88, 'hall');
    } else if (metal && (s === 6 || s === 14 || (intense && s === 3))) {
      this.hit('anvil', s === 6 ? .132 : .103, s === 6 ? -.49 : .49, s === 6 ? .76 : 1.014, 'hall');
    }
  }

  bass(hush) {
    const { s, song, chord, pattern, gothic, frenzy } = this;
    const root = chord[0] - 36;
    if (hush || (gothic && !frenzy && (!this.boss || this.refrain))) {
      if (!s || s === 8 || (!hush && s === 14)) this.note('motor', root + (s === 14 ? 12 : 0), hush ? .232 : .348, s === 14 ? 1.85 : 6.2);
      return;
    }
    const code = pattern[s];
    if (BASS[code] === undefined) return;
    let gate = 1;
    while (pattern[s + gate] === '-') gate++;
    const high = code !== 'r';
    const level = song.bass === 'grind' ? .335 : .403;
    this.note(song.bass, root + BASS[code], high ? level * .74 : level, gate - .02);
  }

  motif(hush, intense) {
    const { s, style, part, line, measure, chord, boss, gothic, build, lead } = this;
    const pan = measure % 2 ? -.29 : .28;
    const theme = boss || ((part !== 'pulse' && part !== 'bridge') || measure >= 4);
    if (theme && (!build || measure < 6)) {
      for (let i = 1; i < line.length; i++) {
        const [step, interval, gate] = line[i];
        if (step !== s) continue;
        const accent = lead === 'acid' && (s % 4 === 0 || s === 7 || s === 13);
        const { offset, level, send } = leads[lead];
        this.note(accent ? 'squelch' : lead, interval + offset, level, gate, pan, send, .006);
        if (lead === 'razor' || lead === 'saw') {
          const octave = lead === 'razor' && interval <= 12 ? 12 : .084;
          this.note('pluck', interval + octave, .173, Math.min(gate, 3.4), -pan * 2.8, false, .021);
        } else if ((boss || (intense && part === 'drop')) && i === 1) {
          this.note(boss ? 'chant' : 'stab', interval - 12, .156, gate * 1.25, -pan * 2, 'hall');
        }
      }
    }
    if (hush) return;
    if (boss && measure < 2 && (s === 6 || s === 10)) {
      this.note('chant', chord[s === 6 ? 2 : 1] - 12, .29, 4.5, -pan * 1.96, 'hall');
    } else if (gothic && (s === 6 || s === 10)) {
      this.note('brass', chord[0] - 24 + (s === 6 ? 7 : 0), .159, 3.1, -pan * 1.97, 'hall');
    } else if (style === 0 || style === 3 || style === 6 || !theme) {
      if ((measure % 2 ? [2, 7, 13] : [3, 10]).includes(s)) {
        this.note('stab', chord[1] - 12, .113, 2.1, -.61, false);
        this.note('stab', chord[3] - 12, .105, 2.2, .63, true, .009);
      }
    } else if (style === 5 && (s === 3 || s === 11)) {
      this.note('chant', chord[2] - 12, .21, 3.4, s < 8 ? -.41 : .41, 'hall');
    }
  }
}
