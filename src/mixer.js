import { banks, rate } from '../assets/audio/cues.js';

// Prepare samples as the downloads arrive. Newer browsers can make
// AudioBuffers before the gesture, without opening a playback device.
const cache = new Map();
function fetchBank(id) {
  if (cache.has(id)) return cache.get(id);
  const url = new URL('../assets/audio/' + id + '.wav?v=' + banks[id].hash, import.meta.url);
  const request = fetch(url).then(async response => {
    if (!response.ok) throw Error('Audio download failed (' + response.status + ')');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== 44 + banks[id].length * 2) throw Error('Incomplete ' + id + ' sound bank');
    return { pcm: new Int16Array(bytes, 44) };
  }).catch(error => {
    cache.delete(id);
    throw error;
  });
  cache.set(id, request);
  return request;
}

function decode(id, pcm, ctx) {
  const sampleRate=banks[id].sampleRate??rate;
  const samples = new Map();
  for (const [name, cuts] of Object.entries(banks[id].cues)) {
    const clips = cuts.map(([start, length]) => {
      const buffer = ctx ? ctx.createBuffer(1, length, sampleRate)
        : new AudioBuffer({ numberOfChannels: 1, length, sampleRate });
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) channel[i] = pcm[start + i] / 32768;
      return buffer;
    });
    samples.set(name, clips);
  }
  return samples;
}

// Timing and variation must never advance the encounter RNG.
export function generator(seed) {
  return () => {
    seed = Math.imul(1664525, seed) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296;
  };
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const DEFAULT_MIX = Object.freeze({ master: 88, weapons: 100, effects: 88, score: 66, smallSpeakers: false });
export const VOICE_LIMITS = Object.freeze({ weapon: 17, world: 17, alert: 9, danger: 7, ui: 10, music: 27 });
const ramps = new WeakMap();

export function glide(param, target, at, seconds = .035) {
  // Avoid queuing an automation event per frame for stationary parameters.
  const prev = ramps.get(param);
  // An earlier fade supersedes the planned release of a scheduled note.
  if (prev?.target === target && prev.at<=at && (target!==0 || prev.at+prev.seconds<=at+seconds)) return;
  let value = param.value;
  if (prev) {
    const progress = clamp((at - prev.at) / prev.seconds, 0, 1);
    value = prev.from + (prev.target - prev.from) * progress;
  }
  // Explicitly anchor the start. A ramp after a long idle period must not
  // interpolate all the way from the previous event (e.g. across a mute).
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(at);
  else param.cancelScheduledValues(at);
  param.setValueAtTime(value, at);
  ramps.set(param, { from: value, target, at, seconds });
  param.linearRampToValueAtTime(target, at + seconds);
}

function room(ctx, input, output) {
  // A stereo impulse of the empty bridge. Early asymmetric wall reflections
  // carry the transients, diffuse, increasingly dark echoes sit behind them.
  const random = generator(130971);
  const length = Math.round(.68 * ctx.sampleRate);
  const ir = ctx.createBuffer(2, length, ctx.sampleRate);
  const darken = Math.exp(-8 / ctx.sampleRate), damp = Math.exp(-9.6 / ctx.sampleRate);
  const start = Math.ceil(.029 * ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let lo = 0, mid = 0;
    let air = .48 * darken ** start, level = .029 * damp ** start;
    for (let i = start; i < length; i++) {
      const t = i / ctx.sampleRate;
      const white = random() * 2 - 1;
      mid += (white - mid) * (.085 + air);
      lo += (mid - lo) * .044;
      data[i] = (mid - lo * .82) * level * Math.min(1, (t - .029) * 45);
      air *= darken;
      level *= damp;
    }
    const taps = ch ? [[.013, .37], [.029, .26], [.052, -.15], [.089, .12]]
      : [[.009, .34], [.023, .21], [.047, .17], [.078, -.1]];
    for (const [t, level] of taps) {
      const at = Math.round(t * ctx.sampleRate);
      data[at] += .65 * level;
      data[at + 1] += .35 * level;
    }
  }
  const verb = ctx.createConvolver();
  verb.normalize = false;
  verb.buffer = ir;
  input.connect(verb).connect(output);
}

// A separate, dark stereo hall for the organ, vocals and tuned percussion.
// One shared impulse keeps the cost independent of polyphony. Late energy is
// band-limited and fades faster in the treble to keep the alert range clear.
function hall(ctx, input, output) {
  const random = generator(5317);
  const rate = ctx.sampleRate;
  const ir = ctx.createBuffer(2, Math.round(rate * 2.8), rate);
  const darken = Math.exp(-2.8 / rate), damp = Math.exp(-2.46 / rate);
  const start = Math.ceil(.029 * rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let hi = 0, lo = 0, air = .48, level = .029;
    for (let i = start; i < data.length; i++) {
      const t = i / rate - .029;
      const noise = random() * 2 - 1;
      hi += (noise - hi) * (.12 + air);
      lo += (hi - lo) * .039;
      data[i] = (hi - lo) * level * Math.min(1, t * 24);
      air *= darken;
      level *= damp;
    }
    for (const [time, intensity] of [[.033, .23], [.047, -.19], [.071, .146], [.097, .12]]) {
      data[Math.round(rate * (time + random() * .014))] += intensity;
    }
  }
  const verb = ctx.createConvolver();
  verb.normalize = false;
  verb.buffer = ir;
  input.connect(verb).connect(output);
}

function bus(ctx, target, level = 1) {
  const node = ctx.createGain();
  node.gain.value = level;
  if (target) node.connect(target);
  return node;
}

export class Mixer {
  constructor() {
    this.ctx = null;
    this.mix = { ...DEFAULT_MIX };
    this.muted = false;
    this.musicOn = true;
    this.visible = true;
    this.scene = 'menu';
    this.samples = new Map();
    this.pending = new Map();
    this.next = new Map();
    this.last = new Map();
    this.voices = Object.fromEntries(Object.keys(VOICE_LIMITS).map(name => [name, []]));
    this.random = generator(7123);
    this.retryAfter = 0;
    if (typeof window !== 'undefined') this.preload();
  }

  get now() { return this.ctx?.currentTime || 0; }
  get active() { return this.ctx && !this.muted && this.visible && this.mix.master > 0; }
  get ready() { return this.loading || Promise.resolve(); }

  preload() {
    this.loading = Promise.all(Object.keys(banks).map(async id => {
      if (this.pending.has(id) || this.samples.has(Object.keys(banks[id].cues)[0])) return;
      try {
        this.pending.set(id, await fetchBank(id));
        this.install();
      } catch (error) {
        // Audio is optional on restricted browsers. Retry on a later gesture.
        this.retryAfter = performance.now() + 4000;
        console.warn('Audio unavailable for ' + id, error);
      }
    }));
    return this.loading;
  }

  install() {
    if (!this.ctx && typeof AudioBuffer !== 'function') return;
    for (const [id, bank] of this.pending) {
      if (!bank.samples) {
        try {
          bank.samples = decode(id, bank.pcm, this.ctx);
          // The cache retains just the decoded sounds, not the downloads too.
          bank.pcm = null;
        } catch (error) {
          if (this.ctx) throw error;
          // Older WebKit exposes AudioBuffer but requires createBuffer().
          return;
        }
      }
      for (const [name, clips] of bank.samples) this.samples.set(name, clips);
      this.pending.delete(id);
    }
  }

  unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      try { this.connect(new AC({ latencyHint: 'interactive' })); }
      catch (e) { console.warn('Web Audio unavailable', e); return; }
    }
    if (this.retryAfter && performance.now() > this.retryAfter) {
      this.retryAfter = 0;
      this.preload();
    }
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      this.ctx.resume().catch(() => {});
    }
  }

  connect(ctx) {
    this.ctx = ctx;
    this.install();
    this.output = bus(ctx, ctx.destination, 0);
    // Keep a final soft ceiling, independent of compressor implementation.
    // The centre 72% is linear. Only the peaks bend into the final 24%.
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => {
      const x = i / 1024 - 2, a = Math.abs(x);
      return a < .72 ? x : Math.sign(x) * (.72 + .24 * Math.tanh((a - .72) / .24));
    });
    const headroom = bus(ctx, ceiling, .5);
    ceiling.connect(this.output);
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -11;
    glue.knee.value = 7;
    glue.ratio.value = 3;
    glue.attack.value = .005;
    glue.release.value = .14;
    glue.connect(headroom);
    this.body = ctx.createBiquadFilter();
    this.body.type = 'peaking';
    this.body.frequency.value = 550;
    this.body.Q.value = .76;
    this.body.connect(glue);
    this.lowCut = ctx.createBiquadFilter();
    this.lowCut.type = 'highpass';
    this.lowCut.Q.value = -.8;
    this.lowCut.connect(this.body);

    this.roomLevel = bus(ctx, this.lowCut, .45);
    this.roomFeed = bus(ctx);
    room(ctx, this.roomFeed, this.roomLevel);
    this.playField = bus(ctx, this.lowCut, this.scene === 'playing' ? 1 : 0);
    this.playField.connect(this.roomFeed);
    this.combatDuck = bus(ctx, this.playField);
    this.edge = ctx.createBiquadFilter();
    this.edge.type = 'highshelf';
    this.edge.frequency.value = 2450;
    // Keep the sub and the transient. Only carve out the middle of the
    // weapon sound while an actionable warning needs to cut through it.
    this.warningSpace=ctx.createBiquadFilter();
    this.warningSpace.type='peaking';
    this.warningSpace.frequency.value=948;
    this.warningSpace.Q.value=.78;
    // Keep the attack and low end of repeated bursts. A broad, shallow
    // notch leaves the line of the synth audible under continuous fire.
    this.scoreSpace = ctx.createBiquadFilter();
    this.scoreSpace.type = 'peaking';
    this.scoreSpace.frequency.value = 840;
    this.scoreSpace.Q.value = .63;
    this.edge.connect(this.scoreSpace).connect(this.warningSpace).connect(this.playField);
    this.weaponTrim = bus(ctx, this.edge);
    this.channel = {
      weapon: bus(ctx, this.weaponTrim),
      danger: bus(ctx, this.playField),
      world: bus(ctx, this.combatDuck),
      alert: bus(ctx, this.lowCut),
      ui: bus(ctx, this.lowCut),
    };
    this.channel.alert.connect(this.roomFeed);

    // Score, including the stereo return, never crosses into the effects bus.
    this.musicLevel = bus(ctx, this.lowCut, 0);
    this.musicDuck = bus(ctx, this.musicLevel);
    this.scoreFilter = ctx.createBiquadFilter();
    this.scoreFilter.type = 'lowpass';
    this.scoreFilter.frequency.value = 14500;
    this.scoreFilter.Q.value = -5;
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 920;
    presence.Q.value = .69;
    presence.gain.value = 1.32;
    this.scoreFilter.connect(presence).connect(this.musicDuck);
    this.channel.music = bus(ctx, this.scoreFilter, 1.42);
    this.pumpBus = bus(ctx, this.channel.music);
    this.hall = bus(ctx);
    hall(ctx, this.hall, bus(ctx, this.pumpBus, .48));
    // A deeper send for acoustic ensembles. Both feed the same stereo
    // impulse response, keeping convolution cost constant on phones.
    this.nave=bus(ctx,this.hall,1.62);
    this.echo = bus(ctx);
    this.echoReturn = bus(ctx, this.pumpBus);
    this.taps = [];
    for (const [stereo, beats] of [[-.84, .75], [.84, 1.5]]) {
      const delay = ctx.createDelay(1.5);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2450;
      filter.Q.value = -3;
      this.taps.push({ delay, beats });
      delay.delayTime.value = beats * 60 / 96;
      this.echo.connect(delay).connect(filter);
      filter.connect(bus(ctx, delay, .18));
      const side = ctx.createStereoPanner();
      side.pan.value = stereo;
      filter.connect(side).connect(bus(ctx, this.echoReturn, stereo < 0 ? .32 : .21));
    }
    this.applyLevels();
  }

  endPhrase(at){
    // Roll the preceding ensemble into the room as the next downbeat
    // arrives. A long held pedal must not sound under the new harmony.
    for(const voice of this.voices.music)this.release(voice,.23,at);
  }

  syncEcho(bpm, at) {
    if (this.echoTempo === bpm) return;
    // Fade the old repeats across the transition. Sliding a live delay's
    // time with the tempo would bend the pitch of the previous melody.
    const start = Math.max(this.now, at);
    if (this.echoTempo) {
      const level = this.echoReturn.gain;
      level.cancelScheduledValues(this.now);
      level.setTargetAtTime(0, Math.max(this.now, start - .025), .004);
      level.setTargetAtTime(1, start + 23 / bpm, .093);
    }
    for (const { delay, beats } of this.taps) {
      delay.delayTime.cancelScheduledValues(this.now);
      delay.delayTime.setValueAtTime(beats * 60 / bpm, start);
    }
    this.echoTempo = bpm;
  }

  // The kick keys the tonal instruments and both returns, never the drums,
  // gameplay or warning buses. The release scales with the track's tempo.
  pump(at, beat, floor) {
    const level = this.pumpBus.gain;
    level.cancelScheduledValues(at);
    level.setValueAtTime(1, at);
    level.linearRampToValueAtTime(floor, at + .005);
    level.linearRampToValueAtTime(floor + .08, at + beat * .14);
    level.linearRampToValueAtTime(.9, at + beat * .44);
    level.linearRampToValueAtTime(1, at + beat * .69);
  }

  setMix(options) {
    for (const k of Object.keys(DEFAULT_MIX)) {
      if (k === 'smallSpeakers') {
        if (typeof options[k] === 'boolean') this.mix[k] = options[k];
      }
      else if (Number.isFinite(options[k])) this.mix[k] = clamp(options[k], 0, 100);
    }
    this.applyLevels();
  }

  setMute(muted) {
    this.muted = !!muted;
    this.applyLevels();
  }

  setSolo(enabled) {
    this.solo = !!enabled;
    this.applyLevels();
  }

  setMusic(enabled) {
    this.musicOn = !!enabled;
    this.applyLevels();
  }

  setVisible(visible) {
    this.visible = !!visible;
    this.applyLevels();
  }

  applyLevels() {
    if (!this.ctx) return;
    const { master, weapons, effects, score, smallSpeakers } = this.mix;
    const t = this.now, music = this.scene === 'playing' || this.scene === 'draft' || this.previewIndex >= 0;
    glide(this.output.gain, this.active ? (master / 100) ** 1.35 : 0, t, .02);
    glide(this.lowCut.frequency, smallSpeakers ? 112 : 32, t);
    glide(this.body.gain, smallSpeakers ? 2.3 : 0, t);
    glide(this.roomLevel.gain, smallSpeakers ? .26 : .45, t);
    glide(this.channel.weapon.gain, (weapons / 100) ** 1.45, t);
    for (const name of ['world', 'ui', 'alert', 'danger']) glide(this.channel[name].gain, this.solo ? 0 : (effects / 100) ** 1.45, t);
    glide(this.musicLevel.gain, this.musicOn && music && !this.solo ? (score / 100) ** 1.45 : 0, t, .04);
    glide(this.playField.gain, this.scene === 'playing' ? 1 : 0, t, .026);
    glide(this.scoreFilter.frequency, this.scene === 'draft' ? 530 : 13800, t, .22);
  }

  allowed(name, gap) {
    if (!this.active) return false;
    const t = this.now;
    if (t < (this.last.get(name) ?? -Infinity) + gap) return false;
    this.last.set(name, t);
    return true;
  }

  warnMix(hold=.29) {
    if(!this.active||this.solo||!this.mix.effects)return;
    const gain=this.warningSpace.gain,t=this.now;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(-5.5*this.mix.effects/100,t,.009);
    gain.setTargetAtTime(0,t+hold,.061);
    this.duck(.69,hold,.16,true);
  }

  duck(level, hold, release, world = false) {
    if (!this.active) return;
    const t = this.now;
    const gain = (world ? this.combatDuck : this.musicDuck).gain;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(level, t, .006);
    gain.setTargetAtTime(1, t + hold, release * .32);
  }

  // Round robins plus independent gain and pitch variation. End times are
  // tracked on the audio clock, even if a slow frame delays onended callbacks.
  voice(name, volume, {
    group = 'world', pitch = 1, pan = 0, jitter = 0, delay = 0, at = this.now,
    loop = false, offset = 0, duration = 0, send = false, pulse = false, tail = .032,
  } = {}) {
    if (!this.active || (this.solo && group!=='weapon') ||
        (group === 'music' && (!this.musicOn || !this.mix.score))) return;
    if (group!=='weapon' && group!=='music' && this.mix.effects===0 && !loop) return;
    const variants = this.samples.get(name);
    if (!variants) return;
    const ctx = this.ctx, start = Math.max(ctx.currentTime, at + delay);
    const pool = this.voices[group];
    for (let i = pool.length - 1; i >= 0; i--) {
      if (pool[i].end <= this.now) pool.splice(i, 1);
    }
    if (pool.length >= VOICE_LIMITS[group]) return;
    const idx = this.next.get(name) ?? 0;
    const clip = variants[idx];
    if (variants.length > 1) this.next.set(name, (idx + 1) % variants.length);
    const source = ctx.createBufferSource();
    source.buffer = clip;
    source.loop = loop;
    const speed = clamp(pitch * (1 + jitter * (this.random() * 2 - 1)), .22, 4);
    source.playbackRate.value = speed;
    const amp = bus(ctx, null, volume * (1 - jitter * this.random()));
    source.connect(amp);
    const out = pulse ? this.pumpBus : this.channel[group];
    let panner;
    if (pan || loop) {
      panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      amp.connect(panner).connect(out);
    } else amp.connect(out);
    if (send === 'nave') amp.connect(this.nave);
    else if (send === 'hall') amp.connect(this.hall);
    else if (send) amp.connect(this.echo);
    const length = loop ? Infinity : (clip.duration - offset) / speed;
    const end = start + (duration ? Math.min(length, duration) : length);
    const voice = { source, amp, panner, start, end, name };
    pool.push(voice);
    source.start(start, offset);
    if (duration && duration < length) {
      const fade=Math.min(tail,duration*.5);
      this.release(voice,fade,end-fade);
    }
    return voice;
  }

  release(voice, fade = .064, at = this.now) {
    if (!voice || voice.end <= at) return;
    if (voice.start > at) {
      // Cancel an unplayed sub-pulse rather than playing it during the fade.
      voice.end = at;
      voice.source.stop(at);
      return;
    }
    const seconds=Math.min(voice.end-at,fade);
    glide(voice.amp.gain, 0, at, seconds);
    voice.end = at + seconds;
    voice.source.stop(voice.end + .002);
  }
}
