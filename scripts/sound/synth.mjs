// Offline synthesis for the score. These oscillators, filters and voice
// ensembles run only when rebuilding the sample bank.
import { RATE } from './patch.mjs';

// Correct the two samples surrounding a saw / pulse discontinuity.
function edge(p, dt) {
  if (p < dt) return -((1 - p / dt) ** 2);
  if (p > 1 - dt) return (1 + (p - 1) / dt) ** 2;
  return 0;
}

// Variable-width pulse mixed with a saw. Each voice retains its own phase
// through sweeps, pitch bends and vibrato.
export function analogue(cents, pulse = 0, spread = .397) {
  const bank = cents.map((detune, i) => ({
    ratio: 2 ** (detune / 1200), phase: (.181 + spread * i) % 1,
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
