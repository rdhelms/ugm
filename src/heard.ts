// Listening to a machine: what it plays through every sound output of its Design for a stretch of time, and which pitch a
// change of what it plays has. Two runs of one machine that differ in a single thing differ in the sound only by what that
// thing says, so the pitch of one voice among many is found without knowing how the machine mixes its voices, or that it
// has any.

import { hostReads, hostWatchOf } from './analysis.ts';
import type { Design } from './ir.ts';
import type { Past } from './past.ts';

const RATE = 32000; // about how many samples in a second are kept; a machine that gives more has as many of them added up as fit
const LOWEST = 30; // Hz, of the pitches told
const CLEAR = 0.95; // how near a shorter period must come to the best one to be taken for it

// What was heard at one sound output: its channels, and how many samples each has in a second.
export type Heard = { rate: number; channels: Float32Array[] };

export class Ear {
  private readonly design: Design;
  private readonly watch: number[];
  private readonly reads: number[];
  private readonly outputs: { strobe: number; many: number; rate: number; channels: { slot: number; shift: number }[]; sums: number[]; count: number; kept: number[][] }[];

  constructor(design: Design) {
    this.design = design;
    this.watch = hostWatchOf(design);
    this.reads = hostReads(design);
    this.outputs = design.host.audio.map((a) => {
      const rate = Number(a.rate.num) / Number(a.rate.den);
      const many = Math.max(1, Math.round(rate / RATE));
      return { strobe: a.strobe, many, rate: rate / many, channels: a.channels.map((slot) => ({ slot, shift: 32 - this.design.signals[slot].width })), sums: a.channels.map(() => 0), count: 0, kept: a.channels.map(() => []) };
    });
  }

  // Forgets what it heard.
  begin(): void {
    for (const o of this.outputs) {
      o.count = 0;
      o.sums.fill(0);
      o.kept = o.kept.map(() => []);
    }
  }

  // Runs a machine to tick `to` and hears it. Given another sound that began at the same time, it stops where this one is
  // unlike it, and tells whether it was.
  listen(past: Past, to: number, other?: readonly Heard[]): boolean {
    const m = past.machine;
    let unlike = false;
    past.runTo(to, this.watch, () => {
      this.outputs.forEach((o, k) => {
        if (m.signalNumber(o.strobe) !== 1) return;
        for (let c = 0; c < o.channels.length; c++) o.sums[c] += (m.signalNumber(o.channels[c].slot) << o.channels[c].shift) >> o.channels[c].shift;
        if (++o.count < o.many) return;
        o.count = 0;
        for (let c = 0; c < o.sums.length; c++) {
          const v = Math.fround(o.sums[c] / o.many);
          if (other && other[k].channels[c][o.kept[c].length] !== v && o.kept[c].length < other[k].channels[c].length) unlike = true;
          o.kept[c].push(v);
          o.sums[c] = 0;
        }
      });
      return unlike;
    }, this.reads);
    return unlike;
  }

  heard(): Heard[] {
    return this.outputs.map((o) => ({ rate: o.rate, channels: o.kept.map((x) => Float32Array.from(x)) }));
  }
}

export const alikeHeard = (a: readonly Heard[], b: readonly Heard[]): boolean =>
  a.every((x, k) => x.channels.every((c, i) => c.length === b[k].channels[i].length && c.every((v, j) => v === b[k].channels[i][j])));

// Its samples between -1 and 1.
export const levels = (d: Design, x: readonly Heard[]): Heard[] =>
  x.map((o, k) => ({ rate: o.rate, channels: o.channels.map((c, i) => c.map((v) => v / 2 ** (d.signals[d.host.audio[k].channels[i]].width - 1))) }));

// ----- pitch -----

// The Fourier transform, in place, of as many numbers as a power of two.
function transform(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let half = 1; half < n; half *= 2) {
    for (let k = 0; k < half; k++) {
      const c = Math.cos((Math.PI * k) / half);
      const s = -Math.sin((Math.PI * k) / half);
      for (let i = k; i < n; i += 2 * half) {
        const j = i + half;
        const x = re[j] * c - im[j] * s;
        const y = re[j] * s + im[j] * c;
        re[j] = re[i] - x;
        im[j] = im[i] - y;
        re[i] += x;
        im[i] += y;
      }
    }
  }
}

const windowAt = (i: number, n: number): number => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n);

// How much of each frequency a sound has, over all channels of an output, from its part `from` (0 to 1) to its end.
export type Spectrum = { power: Float64Array; length: number; rate: number };
export function spectrumOf(x: Heard, from: number): Spectrum {
  const first = Math.round(x.channels[0].length * from);
  const length = x.channels[0].length - first;
  let n = 1;
  while (n < 2 * length) n *= 2;
  const power = new Float64Array(n);
  for (const c of x.channels) {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    let mean = 0;
    for (let i = 0; i < length; i++) mean += c[first + i] / length;
    for (let i = 0; i < length; i++) re[i] = (c[first + i] - mean) * windowAt(i, length);
    transform(re, im);
    for (let i = 0; i < n; i++) power[i] += re[i] * re[i] + im[i] * im[i];
  }
  return { power, length, rate: x.rate };
}

export const loudness = (s: Spectrum): number => s.power.reduce((a, b) => a + b, 0);

// How well what has a spectrum repeats after any time: its autocorrelation, made even for the window. A sound with a pitch
// repeats after one wave of it, and after every whole number of waves.
const FINER = 2; // how many times as many places as samples it has
const evens = new Map<string, Float64Array>(); // what the window alone does to it
export class Repeats {
  readonly clear: number; // how well it repeats after the time after which it does best (1: wholly)
  private readonly values: Float64Array;
  private readonly rate: number; // places in a second
  private readonly most: number;
  private readonly first: number;

  constructor(s: Spectrum) {
    const n = s.power.length;
    const wide = (power: Float64Array): Float64Array => {
      const re = new Float64Array(n * FINER);
      re.set(power.subarray(0, n / 2));
      re.set(power.subarray(n / 2), n * FINER - n / 2);
      transform(re, new Float64Array(n * FINER));
      return re;
    };
    const key = `${n} ${s.length}`;
    let even = evens.get(key);
    if (!even) {
      const re = Float64Array.from({ length: n }, (_, i) => (i < s.length ? windowAt(i, s.length) : 0));
      const im = new Float64Array(n);
      transform(re, im);
      const w = wide(re.map((v, i) => v * v + im[i] * im[i]));
      if (evens.size > 8) evens.clear();
      evens.set(key, even = w.map((v) => v / w[0]));
    }
    this.rate = s.rate * FINER;
    this.most = Math.min((s.length * FINER) >> 1, Math.floor(this.rate / LOWEST));
    const re = wide(s.power);
    this.values = Float64Array.from({ length: this.most + 2 }, (_, i) => (re[0] > 0 ? Math.min(1, re[i] / re[0] / even[i]) : 0));
    let first = 1;
    while (first < this.most && this.values[first] > 0) first++;
    this.first = first;
    let clear = 0;
    for (let i = first; i < this.most; i++) clear = Math.max(clear, this.values[i]);
    this.clear = clear;
  }

  // How well it repeats after one wave of a frequency, in Hz.
  at(hz: number): number {
    const t = this.rate / hz;
    const i = Math.floor(t);
    if (!(t >= this.first && i < this.most)) return 0;
    return this.values[i] + (t - i) * (this.values[i + 1] - this.values[i]);
  }

  // The frequencies after one wave of which it repeats better than after a little more or less, and `clear` at least, the
  // highest first.
  peaks(clear: number): number[] {
    const out: number[] = [];
    for (let i = this.first; i < this.most; i++) {
      const [a, b, c] = [this.values[i - 1], this.values[i], this.values[i + 1]];
      if (b >= clear && b >= a && b > c) out.push(this.rate / (i + (0.5 * (a - c)) / (a - 2 * b + c)));
    }
    return out;
  }

  // Its pitch in Hz: 0 when it has none.
  get pitch(): number {
    return this.clear > 0 ? this.peaks(CLEAR * this.clear)[0] ?? 0 : 0;
  }
}

// What has come into a sound that was not in another, and what has gone from it.
export function changeOf(before: Spectrum, after: Spectrum): { come: Spectrum; gone: Spectrum } {
  const part = (sign: number): Spectrum => ({ ...before, power: before.power.map((v, i) => Math.max(0, sign * (after.power[i] - v))) });
  return { come: part(1), gone: part(-1) };
}

const SILENT = 1e-7; // the power of a semitone below which nobody hears it: a wave between -0.001 and 0.001
// A picture of a sound: of each of `columns` equal parts of its time, how much it has of each semitone from `lowest` on
// (0 to 255, 60 dB from the first to the last; all 0 when it is silent), column by column. The sounds are given as `levels` gives them.
export function pictureOf(sounds: readonly Heard[], columns: number, lowest: number, semitones: number): Uint8Array {
  const power = new Float64Array(columns * semitones);
  // Low semitones lie close together, and are told apart only over a longer time.
  for (const [seconds, first, last] of [[0.25, 0, Math.max(0, 60 - lowest)], [0.07, Math.max(0, 60 - lowest), semitones]] as const) {
    for (const x of sounds) for (let c = 0; c < columns; c++) {
      const all = x.channels[0].length;
      const half = Math.round((seconds * x.rate) / 2);
      const middle = Math.round(((c + 0.5) / columns) * all);
      const part = { rate: x.rate, channels: x.channels.map((v) => v.subarray(Math.max(0, middle - half), Math.min(all, middle + half))) };
      if (part.channels[0].length < 16) continue;
      const s = spectrumOf(part, 0);
      const places = s.power.length / s.rate;
      for (let p = first; p < last; p++) {
        const hz = (n: number): number => 440 * 2 ** ((lowest + p + n - 69) / 12);
        let most = 0;
        for (let i = Math.round(hz(-0.5) * places); i <= Math.min(s.power.length / 2, Math.round(hz(0.5) * places)); i++) most = Math.max(most, s.power[i]);
        power[c * semitones + p] += most / s.length ** 2;
      }
    }
  }
  const most = power.reduce((a, b) => Math.max(a, b), 0);
  return Uint8Array.from(power, (v) => (v > 0 && most > SILENT ? Math.max(0, Math.round(255 * (1 + Math.log10(v / most) / 6))) : 0));
}
