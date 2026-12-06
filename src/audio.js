// Procedural Web Audio synthesizer + optional .mp3/.wav sample loader.
// Signal flow:
//   sfx voices  -> sfxBus  -> sfxComp (gentle) ----------------\
//   delay send  -> delay (filtered slapback) -> sfxComp         >-> glue limiter -> master
//   music voices -> musicBus -> musicDuck (sidechain-style) ---/
// Music and SFX are compressed separately so kicks and blasts never pump the whole mix;
// a fast limiter on the sum only catches true peaks. Big impacts briefly duck the music.
// Music is scheduled ahead on the audio clock (lookahead scheduler) so the groove stays tight
// regardless of frame rate. Spammy SFX use a voice cap and repetition attenuation.

const PENTATONIC = [
  293.66, 329.63, 392.0, 440.0, 523.25,
  587.33, 659.25, 783.99, 880.0, 1046.5,
];

// 4-bar D-minor progression: Dm -> Bb -> C -> A
const CHORD_ROOTS = [73.42, 58.27, 65.41, 55.0];
const CHORD_ARPS = [
  [293.66, 349.23, 440.0, 587.33], // Dm
  [233.08, 293.66, 349.23, 466.16], // Bb
  [261.63, 329.63, 392.0, 523.25], // C
  [220.0, 277.18, 329.63, 440.0],  // A
];

const jitter = (v, pct = 0.06) => v * (1 + (Math.random() * 2 - 1) * pct);

const MASTER_GAIN = 0.6;
// Music lookahead scheduler: how far ahead notes are queued on the audio clock
const LOOKAHEAD = 0.15;
// Max simultaneous low-priority SFX voices, split so horde explosions never mute the player's own gun
const WEAPON_VOICE_CAP = 12;
const WORLD_VOICE_CAP = 22;
// Repetition attenuation: heat decays with this time constant (seconds)
const REP_TAU = 0.3;

export class AudioFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.panLeft = null;
    this.panRight = null;
    this.musicBus = null;
    this.musicFilter = null;
    this.musicDuck = null;
    this.delayIn = null;
    this.muted = false;
    this.musicOn = true;
    this.last = new Map();
    this.heat = new Map();
    this.noiseBuf = null;
    this.samples = new Map();
    this.beatStep = 0;
    this.nextNoteTime = 0;
    // Per-trigger state set by _can(): volume scale + split spam pool ('weapon' | 'world' | false)
    this._volScale = 1;
    this._spamPool = false;
    this._weaponVoices = 0;
    this._worldVoices = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      // SFX: moderate compression so dense fights stay even without squashing transients
      const sfxComp = ctx.createDynamicsCompressor();
      sfxComp.threshold.value = -16;
      sfxComp.knee.value = 10;
      sfxComp.ratio.value = 3.5;
      sfxComp.attack.value = 0.006;
      sfxComp.release.value = 0.12;

      // Music: light glue only, then a ducking gain driven by big SFX events
      const musicComp = ctx.createDynamicsCompressor();
      musicComp.threshold.value = -18;
      musicComp.knee.value = 12;
      musicComp.ratio.value = 2.5;
      musicComp.attack.value = 0.01;
      musicComp.release.value = 0.2;

      // Final brickwall-ish limiter on the sum: only catches true peaks
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.08;

      // Only tame the very top (fizz above ~10 kHz); presence range is left open
      const air = ctx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 10000;
      air.gain.value = -2;

      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_GAIN;

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.85;

      // Fixed stereo lane panners (Left Combat Horde vs Right Upgrade Gates) — zero per-sound GC!
      if (ctx.createStereoPanner) {
        this.panLeft = ctx.createStereoPanner();
        this.panLeft.pan.value = -0.28;
        this.panLeft.connect(this.sfxBus);
        this.panRight = ctx.createStereoPanner();
        this.panRight.pan.value = 0.34;
        this.panRight.connect(this.sfxBus);
      }

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.42;

      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 18000;
      this.musicFilter.Q.value = 0.85;

      this.musicDuck = ctx.createGain();
      this.musicDuck.gain.value = 1;

      // Subtle filtered slapback delay for musical space on chimes, railguns & arps
      const delay = ctx.createDelay(0.4);
      delay.delayTime.value = 0.13;
      const fb = ctx.createGain();
      fb.gain.value = 0.24;
      const dFilt = ctx.createBiquadFilter();
      dFilt.type = 'lowpass';
      dFilt.frequency.value = 2600;
      const wet = ctx.createGain();
      wet.gain.value = 0.2;

      this.delayIn = ctx.createGain();
      this.delayIn.gain.value = 1.0;
      this.delayIn.connect(delay);
      delay.connect(dFilt);
      dFilt.connect(fb);
      fb.connect(delay);
      dFilt.connect(wet);
      wet.connect(sfxComp);

      this.sfxBus.connect(sfxComp);
      this.musicBus.connect(musicComp);
      musicComp.connect(this.musicFilter);
      this.musicFilter.connect(this.musicDuck);

      sfxComp.connect(limiter);
      this.musicDuck.connect(limiter);
      limiter.connect(air);
      air.connect(this.master);
      this.master.connect(ctx.destination);

      this._buildNoise();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  // Optional hybrid sample hook: drop .mp3/.wav files in assets/audio/ and call loadSample('rifle', './assets/audio/rifle.wav')
  async loadSample(key, url) {
    if (!this.ctx) this.unlock();
    if (!this.ctx) return;
    const res = await fetch(url);
    const arr = await res.arrayBuffer();
    const buf = await this.ctx.decodeAudioData(arr);
    this.samples.set(key, buf);
  }

  _playSample(key, vol = 0.5, rateJitter = 0.06) {
    const buf = this.samples.get(key);
    if (!buf || !this.ctx) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = jitter(1, rateJitter);
    const g = this.ctx.createGain();
    g.gain.value = vol * this._volScale;
    src.connect(g);
    g.connect(this.sfxBus);
    this._track(src);
    src.start();
    return true;
  }

  _buildNoise() {
    const len = this.ctx.sampleRate * 1.0;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Slightly warm pink-ish noise (smoother than harsh white noise)
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99 * b0 + w * 0.055;
      b1 = 0.96 * b1 + w * 0.095;
      b2 = 0.85 * b2 + w * 0.18;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.35)));
    }
    this.noiseBuf = buf;
  }

  setMute(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : MASTER_GAIN, this.ctx.currentTime, 0.025);
    }
  }

  // Briefly pull the music down under a big impact (sidechain-style), then let it recover
  duckMusic(depth = 0.5, hold = 0.06, release = 0.35) {
    if (!this.musicDuck || !this.ctx) return;
    const t = this.ctx.currentTime;
    const g = this.musicDuck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(Math.max(0.05, 1 - depth), t + 0.015);
    g.setValueAtTime(Math.max(0.05, 1 - depth), t + 0.015 + hold);
    g.linearRampToValueAtTime(1, t + 0.015 + hold + release);
  }

  // Gate a trigger. `spam` sounds (fired many times a second) also get:
  //  - a global voice cap, so hordes never stack dozens of identical voices
  //  - repetition attenuation: the more often a key fires, the quieter each repeat
  //  - random level variation so rapid repeats don't sound machine-identical
  _can(key, cdMs, spam = false) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    const now = performance.now();
    const prev = this.last.get(key) || 0;
    if (now - prev < cdMs) return false;
    const pool = spam === 'weapon' ? 'weapon' : spam ? 'world' : false;
    if (pool === 'weapon' && this._weaponVoices >= WEAPON_VOICE_CAP) return false;
    if (pool === 'world' && this._worldVoices >= WORLD_VOICE_CAP) return false;
    this.last.set(key, now);

    this._spamPool = pool;
    if (pool) {
      const dtS = prev ? (now - prev) / 1000 : 10;
      const h = (this.heat.get(key) || 0) * Math.exp(-dtS / REP_TAU) + 1;
      this.heat.set(key, h);
      // 1 for isolated hits, ~0.45 once a key is firing continuously
      const rep = Math.max(0.45, 1 / Math.sqrt(h));
      this._volScale = rep * jitter(1, 0.15);
    } else {
      this._volScale = 1;
    }
    return true;
  }

  _track(node) {
    const pool = this._spamPool;
    if (!pool) return;
    if (pool === 'weapon') {
      this._weaponVoices++;
      node.onended = () => { this._weaponVoices = Math.max(0, this._weaponVoices - 1); };
    } else {
      this._worldVoices++;
      node.onended = () => { this._worldVoices = Math.max(0, this._worldVoices - 1); };
    }
  }

  _sfxDest(pan = 0) {
    if (pan < -0.05 && this.panLeft) return this.panLeft;
    if (pan > 0.05 && this.panRight) return this.panRight;
    return this.sfxBus;
  }

  // Zero-click filtered oscillator voice. `at` = absolute audio-clock start time (music scheduler).
  _tone({
    type = 'triangle',
    f0 = 220,
    f1 = f0,
    dur = 0.1,
    vol = 0.12,
    atk = 0.004,
    delay = 0,
    at = 0,
    lp = 0,
    lpEnd = 0,
    q = 1,
    bus = 'sfx',
    sendDelay = 0,
    pan = 0,
  }) {
    const ctx = this.ctx;
    const t = (at || ctx.currentTime) + delay;
    if (bus !== 'music') vol *= this._volScale;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(atk, dur * 0.35));
    g.gain.exponentialRampToValueAtTime(0.0004, t + dur);

    let node = osc;
    if (lp > 0) {
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.Q.value = q;
      flt.frequency.setValueAtTime(lp, t);
      if (lpEnd > 0 && lpEnd !== lp) {
        flt.frequency.exponentialRampToValueAtTime(Math.max(40, lpEnd), t + dur);
      }
      node.connect(flt);
      node = flt;
    }

    node.connect(g);
    g.connect(bus === 'music' ? this.musicBus : this._sfxDest(pan));
    if (sendDelay > 0 && this.delayIn) {
      const send = ctx.createGain();
      send.gain.value = sendDelay;
      g.connect(send);
      send.connect(this.delayIn);
    }

    if (bus !== 'music') this._track(osc);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  // Zero-click swept filtered noise burst
  _noise({
    dur = 0.08,
    vol = 0.12,
    atk = 0.002,
    freq = 1600,
    freqEnd = freq,
    type = 'bandpass',
    q = 1.0,
    delay = 0,
    at = 0,
    bus = 'sfx',
    pan = 0,
  }) {
    if (!this.noiseBuf) return;
    const ctx = this.ctx;
    const t = (at || ctx.currentTime) + delay;
    if (bus !== 'music') vol *= this._volScale;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    // Random start offset in noise buffer so consecutive bursts never phase-lock
    const offset = Math.random() * Math.max(0.01, this.noiseBuf.duration - dur - 0.05);

    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(Math.max(40, freq), t);
    if (freqEnd !== freq) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(atk, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(bus === 'music' ? this.musicBus : this._sfxDest(pan));

    if (bus !== 'music') this._track(src);
    src.start(t, offset, dur + 0.02);
  }

  // Short bright transient (the "snap" at the front of a shot or impact) so sounds cut through
  _click(vol = 0.05, freq = 4200, dur = 0.012) {
    this._noise({ dur, vol, atk: 0.0008, freq: jitter(freq, 0.12), type: 'highpass', q: 0.7 });
  }

  // ==========================================================================
  // Distinct, Punchy Weapon SFX
  // ==========================================================================
  shoot(weaponId) {
    const cd = weaponId === 'machinegun' ? 58 : weaponId === 'laser' ? 95 : 65;
    if (!this._can('shoot_' + weaponId, cd, 'weapon')) return;
    if (this._playSample('shoot_' + weaponId, 0.42)) return;

    switch (weaponId) {
      case 'rifle':
        // Crisp tactical plasma carbine: punchy low-mid thump + clean filtered snap
        this._click(0.05, 5200);
        this._tone({ type: 'triangle', f0: jitter(250, 0.1), f1: 72, dur: 0.065, vol: 0.13, lp: 3600, lpEnd: 900 });
        this._noise({ dur: 0.032, vol: 0.08, freq: jitter(2800, 0.14), freqEnd: 1100, type: 'bandpass', q: 1.2 });
        break;

      case 'machinegun':
        // Tight mechanical rotary bark (filtered, punchy, non-fatiguing)
        this._click(0.035, 4800, 0.009);
        this._tone({ type: 'sawtooth', f0: jitter(185, 0.12), f1: 68, dur: 0.045, vol: 0.085, lp: 2400, lpEnd: 500 });
        this._noise({ dur: 0.022, vol: 0.065, freq: jitter(3200, 0.16), type: 'bandpass', q: 1.4 });
        break;

      case 'shotgun':
        // Heavy chest-thumping blast + wide resonant crackle + subtle pump click
        this._click(0.07, 3800, 0.016);
        this._tone({ type: 'sine', f0: jitter(135, 0.08), f1: 36, dur: 0.16, vol: 0.24 });
        this._noise({ dur: 0.14, vol: 0.22, freq: jitter(3200, 0.1), freqEnd: 420, type: 'lowpass', q: 1.0 });
        this._noise({ dur: 0.025, vol: 0.06, freq: 2400, type: 'bandpass', delay: 0.095 });
        break;

      case 'sniper':
        // Deep heavy sci-fi rail-laser discharge: sub-bass cannon drop + resonant lowpass laser sweep
        this._click(0.06, 5000, 0.014);
        this._tone({ type: 'sine', f0: jitter(112, 0.04), f1: 34, dur: 0.28, vol: 0.28, atk: 0.004 });
        this._tone({ type: 'sawtooth', f0: jitter(460, 0.05), f1: 88, dur: 0.24, vol: 0.16, atk: 0.004, lp: 3200, lpEnd: 240, q: 3.2, sendDelay: 0.45 });
        this._tone({ type: 'triangle', f0: jitter(310, 0.04), f1: 128, dur: 0.22, vol: 0.11, atk: 0.008, lp: 2200, sendDelay: 0.5 });
        this._noise({ dur: 0.095, vol: 0.10, freq: 2600, freqEnd: 300, type: 'lowpass', q: 1.4 });
        break;

      case 'rocket':
        // Pneumatic tube thoomp + airy filtered whoosh
        this._click(0.04, 3400, 0.014);
        this._tone({ type: 'triangle', f0: jitter(170, 0.08), f1: 52, dur: 0.16, vol: 0.20, lp: 1600, lpEnd: 500 });
        this._noise({ dur: 0.22, vol: 0.16, atk: 0.02, freq: 700, freqEnd: 2600, type: 'bandpass', q: 1.3 });
        break;

      case 'laser':
        // Smooth velvet dual-harmonic beam hum (filtered triangle, zero harsh beep)
        this._tone({ type: 'triangle', f0: jitter(440, 0.06), f1: 480, dur: 0.11, vol: 0.085, atk: 0.012, lp: 3000, sendDelay: 0.25 });
        this._tone({ type: 'sine', f0: jitter(660, 0.06), f1: 720, dur: 0.10, vol: 0.05, atk: 0.012 });
        break;
    }
  }

  // ==========================================================================
  // Impacts, Kills, Rewards & Alerts
  // ==========================================================================
  hit(critLevel = 0, tag = 'normal') {
    if (tag === 'armor_res') {
      if (!this._can('armorRes', 70, true)) return;
      // Metallic ricochet clang when light weapons hit Heavy Armor
      this._tone({ type: 'triangle', f0: jitter(1920, 0.08), f1: 1480, dur: 0.048, vol: 0.07, lp: 6500 });
      this._tone({ type: 'sine', f0: jitter(3100, 0.06), f1: 2450, dur: 0.038, vol: 0.045 });
      return;
    }
    if (tag === 'meatshot') {
      if (!this._can('meatshot', 70, true)) return;
      // Punchy close-range shotgun bass thump + mid crunch
      this._tone({ type: 'sine', f0: jitter(102, 0.08), f1: 36, dur: 0.095, vol: 0.14 });
      this._noise({ dur: 0.06, vol: 0.09, freq: 1800, freqEnd: 420, type: 'bandpass', q: 1.2 });
      return;
    }
    if (tag === 'armor_pierce') {
      if (!this._can('armorPierce', 70, true)) return;
      // Crunchy armor-crack confirming AP penetration
      this._tone({ type: 'sawtooth', f0: jitter(330, 0.08), f1: 88, dur: 0.075, vol: 0.095, lp: 3200, lpEnd: 700 });
      this._noise({ dur: 0.055, vol: 0.08, freq: 2200, freqEnd: 460, type: 'bandpass', q: 1.8 });
    } else if (tag === 'shield_melt') {
      if (!this._can('shieldMelt', 70, true)) return;
      // Plasma shield overload shimmer
      this._tone({ type: 'triangle', f0: jitter(1120, 0.06), f1: 580, dur: 0.068, vol: 0.075, lp: 4800, sendDelay: 0.22 });
    }
    if (critLevel >= 2) {
      if (!this._can('hypercrit', 75, true)) return;
      this._click(0.04, 6000);
      this._tone({ type: 'triangle', f0: jitter(880, 0.05), f1: 1320, dur: 0.10, vol: 0.11, lp: 5500, sendDelay: 0.3 });
      this._tone({ type: 'sine', f0: 1320, f1: 1760, dur: 0.12, vol: 0.08, delay: 0.025 });
    } else if (critLevel === 1) {
      if (!this._can('crit', 70, true)) return;
      this._click(0.03, 5500, 0.01);
      this._tone({ type: 'triangle', f0: jitter(660, 0.09), f1: 880, dur: 0.065, vol: 0.085, lp: 4500 });
    } else if (tag === 'normal' || tag === 'swarm_shred' || tag === 'shield_res') {
      if (!this._can('hit', 75, true)) return;
      // Soft impact thud with a tiny tick so it reads under the music
      this._click(0.018, 3600, 0.008);
      this._tone({ type: 'sine', f0: jitter(175, 0.15), f1: 78, dur: 0.032, vol: 0.048 });
    }
  }

  ricochet() {
    if (!this._can('ricochet', 80, true)) return;
    this._tone({ type: 'sine', f0: jitter(1760, 0.1), f1: 2640, dur: 0.055, vol: 0.06, sendDelay: 0.22 });
  }

  clusterPop() {
    if (!this._can('clusterPop', 50, true)) return;
    this._tone({ type: 'sine', f0: jitter(145, 0.12), f1: 38, dur: 0.13, vol: 0.12 });
    this._noise({ dur: 0.11, vol: 0.10, freq: 2200, freqEnd: 260, type: 'lowpass', q: 0.9 });
  }

  kill(combo = 1) {
    if (!this._can('kill', 70, true)) return;
    // Soft muted pentatonic pluck (subtle & musical even during huge horde clears, panned left toward Combat Deck)
    const note = PENTATONIC[Math.min(PENTATONIC.length - 1, Math.floor(combo / 4))];
    this._tone({ type: 'triangle', f0: note, f1: note * 1.01, dur: 0.085, vol: 0.065, lp: 3000, lpEnd: 1200, sendDelay: 0.22, pan: -0.25 });
  }

  coin() {
    if (!this._can('coin', 80, true)) return;
    this._tone({ type: 'sine', f0: jitter(1174.66, 0.04), f1: 1567.98, dur: 0.07, vol: 0.05, sendDelay: 0.18 });
  }

  // Rising mechanical ratchet as bullets charge a Right-Lane Gate (0..1 progress)
  gatePump(progress = 0.5) {
    if (!this._can('gatePump', 65, 'world')) return;
    const f = 460 + Math.min(1, Math.max(0, progress)) * 520;
    this._tone({ type: 'triangle', f0: jitter(f, 0.04), f1: f * 1.12, dur: 0.036, vol: 0.055, lp: 3600, pan: 0.34 });
  }

  gateTick(tier = 1) {
    if (!this._can('gateTick', 60)) return;
    const note = PENTATONIC[Math.min(PENTATONIC.length - 1, tier)];
    this._tone({ type: 'triangle', f0: note, f1: note * 1.12, dur: 0.09, vol: 0.11, lp: 4200, sendDelay: 0.35, pan: 0.34 });
  }

  // Slot-machine jackpot sparkle when a weapon gate evolves to a higher rarity!
  gateRarityUp(rar = 1) {
    if (!this._can('gateRarityUp', 140)) return;
    const base = 523.25 * Math.pow(1.12, Math.min(5, rar));
    [base, base * 1.25, base * 1.5, base * 2.0].forEach((f, i) => {
      this._tone({ type: 'triangle', f0: f, dur: 0.16, vol: 0.095, delay: i * 0.042, lp: 5500, sendDelay: 0.45, pan: 0.34 });
    });
  }

  // Escalating heavy metallic crack when Siege Colossus armor breaks (stage 1..4)
  armorBreak(stage = 1) {
    if (!this._can('armorBreak', 120)) return;
    this.duckMusic(0.32, 0.05, 0.3);
    const pitch = 1 + (stage - 1) * 0.18;
    this._click(0.08, 4200 * pitch, 0.02);
    this._tone({ type: 'sawtooth', f0: 210 * pitch, f1: 58, dur: 0.24, vol: 0.16, lp: 2400, lpEnd: 320, pan: -0.25 });
    this._noise({ dur: 0.22, vol: 0.17, freq: 2600 * pitch, freqEnd: 280, type: 'bandpass', q: 1.4, pan: -0.25 });
    if (stage >= 3) {
      this._tone({ type: 'triangle', f0: 880 * pitch, f1: 1320 * pitch, dur: 0.18, vol: 0.08, delay: 0.04, sendDelay: 0.4, pan: -0.25 });
    }
  }

  // Industrial twin-tone warning klaxon when Siege Colossus halts for its 3-missile salvo
  colossusSalvoWarn() {
    if (!this._can('colossusSalvo', 450)) return;
    for (let i = 0; i < 2; i++) {
      this._tone({ type: 'sawtooth', f0: 311.13, f1: 293.66, dur: 0.14, vol: 0.13, atk: 0.01, delay: i * 0.18, lp: 1500, lpEnd: 700, pan: -0.28 });
    }
  }

  // Crisp electric capacitor-ready chime when Overdrive reaches 100%
  overdriveReady() {
    if (!this._can('odReady', 600)) return;
    this._tone({ type: 'sine', f0: 587.33, f1: 880, dur: 0.14, vol: 0.11, sendDelay: 0.35 });
    this._tone({ type: 'triangle', f0: 1174.66, f1: 1760, dur: 0.22, vol: 0.09, delay: 0.07, lp: 5500, sendDelay: 0.45 });
  }

  // rar = weapon rarity index for weapon gates (-1 for stat gates). Rare+ weapons get a flourish,
  // Legendary+ a full fanfare with a sub drop.
  gateClaim(rar = -1) {
    if (!this._can('gateClaim', 120)) return;
    const notes = [440, 587.33, 880];
    notes.forEach((f, idx) => {
      this._tone({ type: 'triangle', f0: f, f1: f * 1.005, dur: 0.24, vol: 0.13, delay: idx * 0.05, lp: 4800, sendDelay: 0.45, pan: 0.34 });
    });
    if (rar >= 2) {
      // Rare / Epic: sparkle run above the chord
      const run = rar >= 3 ? [1174.66, 1396.9, 1760, 2349.3] : [1174.66, 1760];
      run.forEach((f, i) => {
        this._tone({ type: 'sine', f0: f, dur: 0.18, vol: 0.05, delay: 0.16 + i * 0.05, sendDelay: 0.5 });
      });
    }
    if (rar >= 4) {
      // Legendary and above: duck music, sub drop and a sustained bright power chord
      this.duckMusic(0.5, 0.5, 0.7);
      this._tone({ type: 'sine', f0: 110, f1: 40, dur: 0.6, vol: 0.22 });
      [293.66, 440, 587.33, 739.99].forEach((f) => {
        this._tone({ type: 'sawtooth', f0: f, dur: 0.7, vol: 0.045, atk: 0.03, delay: 0.32, lp: 3800, lpEnd: 1200, sendDelay: 0.5 });
      });
      this._noise({ dur: 0.6, vol: 0.04, atk: 0.15, freq: 8500, type: 'highpass', delay: 0.3 });
    }
  }

  explode(big = false) {
    if (!this._can(big ? 'explodeBig' : 'explode', big ? 100 : 65, !big)) return;
    if (big) this.duckMusic(0.45, 0.08, 0.45);
    this._click(big ? 0.08 : 0.05, 3000, big ? 0.02 : 0.014);
    this._tone({ type: 'sine', f0: big ? 98 : 118, f1: 24, dur: big ? 0.46 : 0.24, vol: big ? 0.32 : 0.18 });
    this._noise({
      dur: big ? 0.48 : 0.24,
      vol: big ? 0.28 : 0.16,
      freq: big ? 2400 : 2800,
      freqEnd: 140,
      type: 'lowpass',
      q: 0.9,
    });
  }

  dash() {
    if (!this._can('dash', 110)) return;
    this._noise({ dur: 0.16, vol: 0.16, atk: 0.015, freq: 900, freqEnd: 2600, type: 'bandpass', q: 1.5 });
    this._tone({ type: 'sine', f0: 460, f1: 160, dur: 0.14, vol: 0.14 });
  }

  overdrive() {
    if (!this._can('overdrive', 300)) return;
    this.duckMusic(0.4, 0.1, 0.5);
    this._tone({ type: 'sawtooth', f0: 73.42, f1: 293.66, dur: 0.42, vol: 0.18, lp: 1800, lpEnd: 5000, sendDelay: 0.4 });
    [293.66, 440, 587.33, 880].forEach((f, i) => {
      this._tone({ type: 'triangle', f0: f, dur: 0.32, vol: 0.11, delay: i * 0.045, lp: 4800, sendDelay: 0.45 });
    });
  }

  levelUp() {
    if (!this._can('lvl', 180)) return;
    [293.66, 440, 587.33, 659.25, 880].forEach((f, idx) => {
      this._tone({ type: 'triangle', f0: f, dur: 0.28, vol: 0.13, delay: idx * 0.055, lp: 4800, sendDelay: 0.5 });
    });
  }

  bossWarn() {
    if (!this._can('bossWarn', 500)) return;
    this.duckMusic(0.55, 0.8, 0.6);
    // Deep cinematic brass horn swell (filtered sawtooth, not raw buzz)
    for (let i = 0; i < 2; i++) {
      this._tone({ type: 'sawtooth', f0: 110, f1: 108, dur: 0.42, vol: 0.18, atk: 0.04, delay: i * 0.48, lp: 650, lpEnd: 320, sendDelay: 0.45 });
      this._tone({ type: 'sawtooth', f0: 146.83, f1: 138.59, dur: 0.42, vol: 0.12, atk: 0.04, delay: i * 0.48, lp: 720, lpEnd: 340, sendDelay: 0.45 });
    }
  }

  bossPhase() {
    if (!this._can('bossPhase', 300)) return;
    this.duckMusic(0.5, 0.15, 0.6);
    this._tone({ type: 'sawtooth', f0: 146.83, f1: 55, dur: 0.48, vol: 0.22, lp: 900, lpEnd: 220 });
    this._noise({ dur: 0.42, vol: 0.22, freq: 950, freqEnd: 160, type: 'lowpass' });
  }

  hurt() {
    if (!this._can('hurt', 110)) return;
    this.duckMusic(0.25, 0.03, 0.25);
    this._tone({ type: 'triangle', f0: 140, f1: 52, dur: 0.12, vol: 0.16, lp: 650 });
    this._noise({ dur: 0.07, vol: 0.10, freq: 700, freqEnd: 200, type: 'lowpass' });
  }

  // Low double-thump; intensity 0..1 rises as the squad shrinks
  heartbeat(intensity = 0.5) {
    if (!this._can('heartbeat', 400)) return;
    const vol = 0.12 + 0.14 * intensity;
    this._tone({ type: 'sine', f0: 70, f1: 42, dur: 0.14, vol, lp: 300 });
    this._tone({ type: 'sine', f0: 62, f1: 38, dur: 0.16, vol: vol * 0.8, lp: 280, delay: 0.17 });
  }

  merge() {
    if (!this._can('merge', 200)) return;
    this._tone({ type: 'triangle', f0: 392, f1: 587.33, dur: 0.18, vol: 0.13, lp: 4200, sendDelay: 0.4 });
    this._tone({ type: 'sine', f0: 587.33, f1: 880, dur: 0.22, vol: 0.11, delay: 0.07, sendDelay: 0.4 });
  }

  // ==========================================================================
  // Perk effects, pickups, progression & UI
  // ==========================================================================
  // Tesla Arc: short electric crackle + buzzy zap
  chainZap() {
    if (!this._can('chainZap', 90, true)) return;
    this._click(0.035, 6500, 0.01);
    this._tone({ type: 'sawtooth', f0: jitter(1400, 0.15), f1: 420, dur: 0.07, vol: 0.05, lp: 5200, lpEnd: 1400, q: 4 });
    this._noise({ dur: 0.06, vol: 0.06, freq: jitter(3800, 0.2), freqEnd: 1600, type: 'bandpass', q: 3.5 });
    this._noise({ dur: 0.03, vol: 0.04, freq: jitter(5200, 0.2), type: 'bandpass', q: 5, delay: 0.035 });
  }

  // Micro-Missiles: twin tube pop + rising airy whoosh
  missileLaunch() {
    if (!this._can('missile', 120, true)) return;
    this._click(0.03, 3200, 0.012);
    this._tone({ type: 'triangle', f0: jitter(220, 0.1), f1: 520, dur: 0.12, vol: 0.06, lp: 2600 });
    this._noise({ dur: 0.18, vol: 0.07, atk: 0.015, freq: 900, freqEnd: 3400, type: 'bandpass', q: 1.6 });
  }

  // Singularity Core: deep reversed "suck" pulling inward
  vortex() {
    if (!this._can('vortex', 250)) return;
    this._noise({ dur: 0.55, vol: 0.11, atk: 0.25, freq: 3200, freqEnd: 260, type: 'bandpass', q: 2.2 });
    this._tone({ type: 'sine', f0: 240, f1: 48, dur: 0.6, vol: 0.14, atk: 0.2 });
    this._tone({ type: 'triangle', f0: 720, f1: 180, dur: 0.5, vol: 0.04, atk: 0.15, lp: 2400, sendDelay: 0.35 });
  }

  // Sector Warp deploy: rising hyperspace sweep resolving into a bright chord
  warp() {
    if (!this._can('warp', 500)) return;
    this.duckMusic(0.6, 0.5, 0.8);
    this._noise({ dur: 0.7, vol: 0.12, atk: 0.4, freq: 300, freqEnd: 6000, type: 'bandpass', q: 1.4 });
    this._tone({ type: 'sawtooth', f0: 55, f1: 440, dur: 0.7, vol: 0.12, atk: 0.3, lp: 600, lpEnd: 5000, sendDelay: 0.3 });
    [587.33, 880, 1174.66].forEach((f, i) => {
      this._tone({ type: 'triangle', f0: f, dur: 0.45, vol: 0.09, delay: 0.62 + i * 0.03, lp: 5000, sendDelay: 0.5 });
    });
    this._click(0.06, 4000, 0.02);
  }

  // Power-up pickup: bright two-note grab, distinct from gate claims and coins
  powerUp() {
    if (!this._can('powerUp', 120)) return;
    this._click(0.03, 6000, 0.01);
    this._tone({ type: 'square', f0: 659.25, f1: 659.25, dur: 0.09, vol: 0.05, lp: 3800 });
    this._tone({ type: 'square', f0: 987.77, f1: 1318.5, dur: 0.16, vol: 0.05, delay: 0.07, lp: 4800, sendDelay: 0.35 });
  }

  // Achievement unlocked: ascending major sparkle fanfare
  achievement() {
    if (!this._can('achievement', 600)) return;
    this.duckMusic(0.35, 0.4, 0.6);
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
      this._tone({ type: 'triangle', f0: f, dur: 0.3, vol: 0.1, delay: i * 0.07, lp: 6000, sendDelay: 0.5 });
    });
    this._tone({ type: 'sine', f0: 2349.3, f1: 2637, dur: 0.5, vol: 0.04, delay: 0.3, sendDelay: 0.6 });
    this._noise({ dur: 0.4, vol: 0.03, atk: 0.1, freq: 8000, type: 'highpass', delay: 0.28 });
  }

  // Game over: low impact, then a slow falling minor phrase
  gameOver() {
    if (!this._can('gameOver', 1000)) return;
    this.duckMusic(0.95, 2.5, 1.0);
    this._tone({ type: 'sine', f0: 90, f1: 28, dur: 0.9, vol: 0.3 });
    this._noise({ dur: 0.7, vol: 0.16, freq: 1600, freqEnd: 120, type: 'lowpass' });
    [440, 349.23, 293.66, 220].forEach((f, i) => {
      this._tone({ type: 'triangle', f0: f, f1: f * 0.985, dur: 0.55, vol: 0.1, atk: 0.02, delay: 0.35 + i * 0.28, lp: 2200, lpEnd: 700, sendDelay: 0.5 });
    });
  }

  // Level-up draft opens: soft whoosh then one tick per card dealt; a shimmer when a card synergizes
  draftOpen(cards = 3, synergy = false) {
    if (!this._can('draftOpen', 300)) return;
    const d0 = 0.28; // let the level-up chime land first
    this._noise({ dur: 0.22, vol: 0.06, atk: 0.08, freq: 600, freqEnd: 3000, type: 'bandpass', q: 1.2, delay: d0 });
    for (let i = 0; i < cards; i++) {
      this._tone({ type: 'triangle', f0: 1046.5 + i * 130, dur: 0.05, vol: 0.05, delay: d0 + 0.12 + i * 0.06, lp: 5000 });
    }
    if (synergy) {
      const t = d0 + 0.14 + cards * 0.06;
      this._tone({ type: 'sine', f0: 1760, f1: 2349.3, dur: 0.35, vol: 0.05, delay: t, sendDelay: 0.6 });
      this._noise({ dur: 0.3, vol: 0.025, atk: 0.06, freq: 9000, type: 'highpass', delay: t });
    }
  }

  // Draft card chosen: confident confirm
  draftPick() {
    if (!this._can('draftPick', 120)) return;
    this._click(0.04, 4500, 0.012);
    this._tone({ type: 'triangle', f0: 587.33, dur: 0.12, vol: 0.09, lp: 4200 });
    this._tone({ type: 'triangle', f0: 880, dur: 0.18, vol: 0.08, delay: 0.06, lp: 4200, sendDelay: 0.35 });
  }

  // Menu / button click: tiny tactile tick
  uiClick() {
    if (!this._can('uiClick', 40)) return;
    this._click(0.035, 5000, 0.008);
    this._tone({ type: 'sine', f0: 1800, f1: 1400, dur: 0.03, vol: 0.035 });
  }

  // Armory / Ascension purchase: register "ka-ching"
  uiBuy() {
    if (!this._can('uiBuy', 80)) return;
    this._click(0.04, 5500, 0.01);
    this._tone({ type: 'square', f0: 1318.5, dur: 0.06, vol: 0.04, lp: 5000 });
    this._tone({ type: 'square', f0: 1760, dur: 0.14, vol: 0.04, delay: 0.05, lp: 5500, sendDelay: 0.3 });
  }

  // Ascension: huge rising chord swell
  ascend() {
    if (!this._can('ascend', 800)) return;
    this._tone({ type: 'sawtooth', f0: 73.42, f1: 146.83, dur: 1.0, vol: 0.12, atk: 0.3, lp: 500, lpEnd: 3000 });
    [293.66, 440, 587.33, 880, 1174.66].forEach((f, i) => {
      this._tone({ type: 'triangle', f0: f, dur: 0.8, vol: 0.08, atk: 0.05, delay: 0.25 + i * 0.09, lp: 5500, sendDelay: 0.55 });
    });
    this._noise({ dur: 0.9, vol: 0.04, atk: 0.4, freq: 7000, type: 'highpass', delay: 0.2 });
  }

  // ==========================================================================
  // Driving 4-Bar D-Minor Electronic Action Music Loop (Dynamic State Machine)
  // ==========================================================================
  updateMusic(dt, playing, overdrive, hasBoss, opts = {}) {
    if (!this.musicOn || this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const draft = !!opts.draft;
    if (!playing && !draft) return;

    const danger = opts.danger || 0;
    const bossPhase = opts.bossPhase || (hasBoss ? 1 : 0);
    const hasColossus = !!opts.hasColossus;
    const now = this.ctx.currentTime;

    // Smooth lowpass muffle during Drafts (420 Hz) and Danger / Last Stand (480..2200 Hz)
    if (this.musicFilter) {
      const targetFreq = draft
        ? 420
        : danger > 0.35
          ? Math.max(480, 14000 - danger * 13000)
          : 18000;
      this.musicFilter.frequency.setTargetAtTime(targetFreq, now, 0.09);
    }

    // 16th-note grid: ~122 BPM normal, ~132 BPM boss/colossus, ~144 BPM overdrive or Boss Phase 3
    const intense = hasBoss || hasColossus;
    const stepDur = (overdrive || bossPhase >= 3) ? 0.104 : intense ? 0.113 : 0.123;
    // Resync after a pause, tab switch or long hitch instead of firing a burst of late notes
    if (this.nextNoteTime < now - 0.05) this.nextNoteTime = now + 0.03;
    while (this.nextNoteTime < now + LOOKAHEAD) {
      this._musicStep(this.nextNoteTime, stepDur, overdrive, intense, bossPhase, hasColossus);
      this.nextNoteTime += stepDur;
    }
  }

  _musicStep(at, stepDur, overdrive, hasBoss, bossPhase = 0, hasColossus = false) {
    const totalStep = this.beatStep++ % 64;
    const bar = (totalStep >> 4) & 3;  // 0..3
    const step = totalStep & 15;       // 0..15 (16th notes in bar)
    const root = CHORD_ROOTS[bar];
    const arp = CHORD_ARPS[bar];

    // 1. Punchy 4-on-the-floor Kick (beats 0, 4, 8, 12 + syncopated 14 on Boss/Overdrive + 10 on Phase 3)
    if (step % 4 === 0 || ((hasBoss || overdrive) && step === 14) || (bossPhase >= 3 && step === 10)) {
      this._tone({ type: 'sine', f0: 132, f1: 42, dur: 0.11, vol: 0.22, atk: 0.002, bus: 'music', at });
      this._noise({ dur: 0.012, vol: 0.04, freq: 1800, type: 'bandpass', bus: 'music', at });
    }

    // 2. Crisp Snare on beats 2 & 4 (steps 4, 12) + urgent ghost hit on Boss Phase 2+
    if (step === 4 || step === 12 || (bossPhase >= 2 && step === 15)) {
      const ghost = step === 15;
      this._tone({ type: 'triangle', f0: 195, f1: 110, dur: ghost ? 0.045 : 0.08, vol: ghost ? 0.06 : 0.11, bus: 'music', at });
      this._noise({ dur: ghost ? 0.05 : 0.10, vol: ghost ? 0.06 : 0.12, freq: 2100, freqEnd: 1200, type: 'highpass', bus: 'music', at });
    }

    // 3. Soft Shuffling Hi-Hats (off-beat 8ths, or driving 16ths in Boss/Colossus/Overdrive)
    if (step % 2 === 1 || ((hasBoss || overdrive) && step % 2 === 0)) {
      const open = step === 14;
      this._noise({
        dur: open ? 0.075 : 0.022,
        vol: step % 4 === 2 ? 0.055 : 0.032,
        freq: 7200,
        type: 'highpass',
        bus: 'music',
        at,
      });
    }

    // 4. Warm Filter-Swept Plucky Synth Bass (driving octave groove)
    if (step % 2 === 0 || ((overdrive || bossPhase >= 2) && step % 4 === 3)) {
      const oct = (step % 4 === 2) ? 2.0 : 1.0;
      this._tone({
        type: 'sawtooth',
        f0: root * oct,
        dur: stepDur * 1.4,
        vol: step % 4 === 0 ? 0.11 : 0.075,
        atk: 0.005,
        lp: overdrive ? 1050 : hasBoss ? 860 : 680,
        lpEnd: 170,
        q: 2.2,
        bus: 'music',
        at,
      });
    }

    // 4b. Sub-Brass Swell during Siege Colossus or Boss Phases 2-3
    if ((hasColossus || bossPhase >= 2) && (step === 0 || (bossPhase >= 3 && step === 8))) {
      this._tone({
        type: 'sawtooth',
        f0: root,
        f1: root * 0.99,
        dur: stepDur * 4.5,
        vol: 0.085,
        atk: 0.03,
        lp: bossPhase >= 3 ? 620 : 440,
        lpEnd: 180,
        bus: 'music',
        at,
      });
    }

    // 5. Melodic Pluck Arpeggio (gentle normally, brighter during Boss / Overdrive)
    if (step % 2 === 0 && (overdrive || hasBoss || step % 4 === 0)) {
      const note = arp[(step >> 1) % arp.length] * (overdrive || bossPhase >= 3 ? 2 : 1);
      this._tone({
        type: 'triangle',
        f0: note,
        dur: stepDur * 1.6,
        vol: overdrive ? 0.06 : hasBoss ? 0.048 : 0.032,
        atk: 0.008,
        lp: overdrive ? 3600 : 2600,
        lpEnd: 480,
        bus: 'music',
        at,
        sendDelay: 0.35,
      });
    }
  }
}
