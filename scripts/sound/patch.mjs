// Offline patch building blocks. All durations are in seconds. Only the printed
// waveforms ship to the sound engine, so filter cost is independent of the phone.
export const RATE = 44100;
export const turn = Math.PI * 2;
export const sin = Math.sin;
export const hz = midi => 440 * 2 ** ((midi - 69) / 12);
export const ease = x => x * x * (3 - 2 * x);
export const frames = t => Math.round(t * RATE);

export function random(seed = 1) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

// Topology-preserving state-variable filter. The filtered noise layers give
// the sound its surface and dimensions, particularly on small speakers.
function filter(mode, q) {
  let s1 = 0, s2 = 0;
  const k = 1 / q;
  return (input, frequency) => {
    const g = Math.tan(Math.PI / RATE * Math.min(18700, Math.max(20, frequency)));
    const a = 1 / (1 + g * (g + k));
    const mid = a * (s1 + g * (input - s2));
    const low = s2 + g * mid;
    s1 = 2 * mid - s1;
    s2 = 2 * low - s2;
    return mode === 'low' ? low : mode === 'high' ? input - k * mid - low : k * mid;
  };
}

export class Patch {
  constructor(duration, seed = 731) {
    this.samples = new Float32Array(frames(duration));
    this.random = random(seed);
  }

  // A designer can describe a whole layer with a sample function of time and
  // normalised age. Every layer has a very short de-click at either end.
  layer(at, duration, gain, signal, attack = .00035, release = .004) {
    const start = frames(at), n = frames(duration);
    const end = Math.min(n, this.samples.length - start);
    const ramp = Math.max(1, frames(attack)), tail = Math.max(1, frames(release));
    for (let j = 0; j < end; j++) {
      const env = Math.min(1, j / ramp, (n - j) / tail);
      this.samples[start + j] += signal(j / RATE, j / n) * gain * env;
    }
    return this;
  }

  // Exponential pitch fall/rise, optional ratio FM, partials and drive.
  sweep(at, duration, gain, from, to, {
    glide = .024, decay = duration * .24, attack, release, partials = [],
    fm = 0, ratio = 2.36, grit = 0, vibrato = 0, wobble = 15, phase = 0,
  } = {}) {
    return this.layer(at, duration, gain, t => {
      const pitch = to + (from - to) * Math.exp(-t / glide);
      phase += turn / RATE * pitch * (1 + vibrato * sin(turn * t * wobble));
      const mod = fm * sin(phase * ratio) * Math.exp(-t / (duration * .23));
      let v = sin(phase + mod);
      for (const [multiple, amp] of partials) v += amp * sin(multiple * phase + mod);
      const env = Math.exp(-t / decay);
      return grit ? Math.tanh(v * env * grit) / Math.tanh(grit) : v * env;
    }, attack, release);
  }

  noise(at, duration, gain, from, to, {
    glide = duration * .3, decay = duration * .24, attack, release,
    q = .74, mode = 'band', grit = 0, tremolo = 0, rate = 23, motion = 0,
  } = {}) {
    const run = filter(mode, q);
    return this.layer(at, duration, gain, t => {
      const f = to + (from - to) * Math.exp(-t / glide);
      const fc = f * (1 + motion * sin(turn * t * rate));
      const band = run(this.random() * 2 - 1, fc);
      const colour = mode === 'high' ? 1 : Math.sqrt(q * 4800 / Math.max(90, fc));
      const amp = Math.exp(-t / decay) * (1 - tremolo * (.5 - .5 * sin(turn * t * rate)));
      const v = band * amp * colour;
      return grit ? Math.tanh(v * grit) / Math.tanh(grit) : v;
    }, attack, release);
  }

  // Small inharmonic resonators excited in succession, like two materials
  // coming into contact. These are intentionally different for each patch.
  clink(at, gain, pitch = 1, size = 1) {
    this.noise(at, .017 * size, gain, pitch * 5100, pitch * 2130, { q: 1.6 });
    for (const [frequency, level, duration] of [
      [596, .4, .042], [892, .25, .029], [1860, .26, .095], [3082, .18, .057], [5830, .08, .07],
    ]) {
      const f = frequency * pitch;
      this.sweep(at, duration * size, gain * level, f * 1.04, f, { glide: .001 });
    }
    return this;
  }

  // Fixed-distance early bounces are part of the source. The space around
  // the squad is added at runtime in stereo.
  reflections(taps, cutoff = 3100) {
    const copy = this.samples.slice();
    const low = filter('low', .67);
    for (let i = 0; i < copy.length; i++) copy[i] = low(copy[i], cutoff);
    for (const [at, gain] of taps) {
      const d = frames(at);
      for (let i = d; i < copy.length; i++) this.samples[i] += gain * copy[i - d];
    }
    return this;
  }

  print({ drive = 1.25, highpass = 36, lowpass = 14100, loop = 0 } = {}) {
    const data = this.samples, dc = filter('high', .72), air = filter('low', .72);
    const n = data.length, seam = frames(loop);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      data[i] = air(dc(Math.tanh(drive * data[i]), highpass), lowpass);
    }
    // For a loop, join the natural tail back to the running head *before*
    // cutting it off. The derivative is continuous across the wrap point.
    for (let i = 0; i < seam; i++) {
      const mix = ease(i / seam);
      data[n - seam + i] = data[n - seam + i] * (1 - mix) + data[i] * mix;
    }
    const out = data.subarray(seam);
    if (!seam) {
      for (let i = 0; i < out.length; i++) out[i] *= Math.min(1, i / 12, (out.length - i - 1) / 200);
    }
    for (const x of out) peak = Math.max(peak, Math.abs(x));
    if (!(peak > 0 && peak < 50)) throw Error('Invalid patch');
    for (let i = 0; i < out.length; i++) out[i] *= .93 / peak;
    return out;
  }
}
