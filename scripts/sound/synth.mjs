// Offline synthesis for the score. These oscillators, filters and voice
// ensembles run only when rebuilding the sample bank.
import { RATE, Patch, turn, sin, random } from './patch.mjs';

// Correct the two samples surrounding a saw / pulse discontinuity.
function edge(p, dt) {
  if (p < dt) return -((1 - p / dt) ** 2);
  if (p > 1 - dt) return (1 + (p - 1) / dt) ** 2;
  return 0;
}

// Variable-width pulse mixed with a saw. Each voice retains its own phase
// through sweeps, pitch bends and vibrato.
export function analogue(cents, pulse = 0) {
  const bank = cents.map((detune, i) => ({
    ratio: 2 ** (detune / 1200), phase: (.181 + .397 * i) % 1,
  }));
  const balance = 1 / Math.sqrt(bank.length);
  return (frequency, width = .5) => {
    let sum = 0;
    for (const osc of bank) {
      const dt = frequency * osc.ratio / RATE;
      const p = (osc.phase + dt) % 1;
      osc.phase = p;
      const a = 2 * p - 1 - edge(p, dt);
      const q = (p - width + 1) % 1;
      sum += a - pulse * (2 * q - 1 - edge(q, dt));
    }
    return sum * balance;
  };
}

// Two-pole resonant low pass. Separate instances can be cascaded
// around a saturation stage for a steeper rolloff on the acid bass.
export function lowpass(resonance = .7, band = false) {
  let a = 0, b = 0;
  const k = 1 / resonance;
  return (input, cutoff) => {
    const g = Math.tan(Math.PI * cutoff / RATE);
    const v = (a + g * (input - b)) / (1 + g * (g + k));
    const y = b + g * v;
    a = 2 * v - a;
    b = 2 * y - b;
    return band ? k * v : y;
  };
}

// A section of ten singers. The glottal buzz is filtered by three changing
// formants as the singers open from a rounded O to a broad A. Their entrances,
// breath, tuning and vibrato are independent, even when heard in mono.
export function choir(frequency, short) {
  const upper = frequency > 200;
  const rng = random(upper ? 3491 : 7098);
  const duration = short ? .79 : 2.74;
  const patch = new Patch(duration);
  for (let i = 0; i < 10; i++) {
    const f = frequency * 2 ** ((i * 5.2 - 23.4) / 1200);
    const delay = rng() * (short ? .042 : .112);
    const phase = rng() * turn;
    const rate = (4.8 + rng() * 1.1) * turn;
    const glottis = analogue([0], .06);
    const formants = [lowpass(4.3, true), lowpass(7, true), lowpass(8.1, true)];
    const spread = (.93 + rng() * .14) * (upper ? 1.19 : 1);
    let p = phase;
    patch.layer(delay, duration - delay, .55, t => {
      const vibrato = .011 * sin(rate * t + phase) * Math.min(1, t * 3.5) + .005 * sin(t * 8.5 + phase);
      const bend = 1 - .056 * Math.exp(-t * (short ? 52 : 16));
      const pitch = f * bend * (1 + vibrato);
      const breath = .5 * Math.exp(-t * 28);
      const x = glottis(pitch) * .74 + (rng() - .5) * (.04 + breath);
      p += turn * pitch / RATE;
      const open = (1 - Math.exp(-t * (short ? 37 : 8))) * (.87 + .12 * sin(t * 3.9 + phase)) * Math.min(1, (duration - t) * 1.56);
      const colour = formants[0](x, spread * (405 + open * 347))
        + .88 * formants[1](x, spread * (771 + open * 375))
        + .67 * formants[2](x, spread * (2510 + open * 132));
      const signal = colour + .102 * sin(p) + .044 * sin(2 * p + phase);
      return signal * (short ? Math.exp(-t * 2.2) : .84 + .16 * sin(t * 4.6 + phase));
    }, short ? .039 : .153, short ? .41 : .67);
  }
  return patch
    .noise(0, .159, .16, 1280, 2630, { q: .9, attack: .032, decay: .077 })
    .reflections([[.033, .17], [.049, -.121], [.093, .136], [.155, .088]], 2430);
}

export function organ(frequency) {
  // Each pipe has its own attack, tiny pressure variations and tuning. The
  // brightest ranks bloom a little later than the foundation.
  const patch = new Patch(2.63);
  for (const [ratio, gain, attack, phase] of [
    [.5, .32, .055, .15], [1, .51, .027, 0], [1.0018, .21, .041, .74],
    [2, .27, .019, 2.33], [2.007, .16, .031, 1.15], [2.998, .18, .04, .75],
    [3.998, .119, .023, .43], [5.993, .083, .034, 1.56], [8.008, .052, .044, .413],
    [10.011, .026, .03, .94], [11.98, .032, .051, 1.83],
  ]) {
    patch.layer(0, 2.63, gain, t => {
      const p = phase + turn * frequency * ratio * t + .081 * sin(4 * t + ratio) + .11 * sin(6.3 * t);
      const attackChiff = .42 * sin(2.02 * p) * Math.exp(-44 * t);
      return sin(p) + attackChiff;
    }, attack, .37);
  }
  return patch
    .noise(.004, .24, .21, 4800, 930, { q: 1.9, attack: .011 })
    .noise(.047, 2.56, .047, 3030, 1370, { q: 2.36, attack: .19, decay: 2.6, release: .48 })
    .reflections([[.041, .15], [.062, -.137], [.094, .09]]);
}
