// The Virtual Boy's sound chip (machines/virtual-boy/vsu.ugm), compared with a second one: `Second` below, which does
// in each tick of 200 ns what Guy Perfect's Virtual Boy - Sacred Tech Scroll (May 21, 2026) says of each channel, while
// the description brings its channels up to date only for a sample of its output or for a write.
//
// Each run fills the waves and the table of frequencies, starts the channels with values that a generator gives from the
// run's number, and then writes registers at times of its choice. The check runs the description on the WebAssembly tier
// (src/wasm.ts) and compares every sample of both sides with the second one's, after the filter that the Scroll gives
// for the output's capacitor: they must be within 1/4 of one of the 685 levels that the output has, because the two filters
// round differently.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';

const RUNS = 32;
const SAMPLES = 8000; // of a run, 0.19 s
const EACH = 120;     // the ticks of a sample
const TAPS = [14, 10, 13, 4, 8, 6, 9, 11];

type Channel = {
  on: boolean; auto: boolean; interval: number; left: number; right: number; written: number; frequency: number;
  level: number; first: number; grows: boolean; every: number; moves: boolean; repeats: boolean; wave: number;
  played: number; held: number; waited: number; place: number;
};

class Second {
  waves = Array.from({ length: 5 }, () => new Uint8Array(32));
  table = new Int8Array(32);
  channels: Channel[] = Array.from({ length: 6 }, () => ({
    on: false, auto: false, interval: 0, left: 0, right: 0, written: 0, frequency: 0, level: 0, first: 0, grows: false, every: 0,
    moves: false, repeats: false, wave: 0, played: 0, held: 0, waited: 0, place: 0,
  }));
  changes = false; again = false; modulates = false; clock = 0; step = 0; up = false; shift = 0; since = 0; until = 0; entry = 0;
  tap = 0; register = 0; bit = 0;

  private period(k: number): number { return (2048 - this.channels[k].frequency) * (k === 5 ? 10 : 1); }
  private interval(): number { return this.step * (this.clock ? 38400 : 4800); }
  private swept(): number {
    const { frequency } = this.channels[4];
    return frequency + (this.up ? 1 : -1) * (frequency >> this.shift);
  }

  tick(): void {
    this.channels.forEach((c, k) => {
      if (!c.on) return;
      if (--c.waited === 0) {
        c.place = (c.place + 1) & 31;
        c.waited = this.period(k);
        if (k === 5) {
          this.bit = 1 ^ ((this.register >> 7) & 1) ^ ((this.register >> TAPS[this.tap]) & 1);
          this.register = ((this.register << 1) | this.bit) & 0x7fff;
        }
      }
      if (++c.held === (c.every + 1) * 76800) {
        c.held = 0;
        if (!c.moves) { /* it stays */ }
        else if (!c.grows && c.level > 0) c.level--;
        else if (c.grows && c.level < 15) c.level++;
        else if (c.repeats) c.level = c.first;
      }
      if (k === 4) {
        if (this.step === 0) this.since = 0;
        else if (++this.since === this.until) {
          this.since = 0;
          this.until = this.interval();
          if (this.changes && !this.modulates) c.frequency = this.swept() & 2047;
          else if (this.changes && this.entry < 32) {
            c.frequency = (c.written + this.table[this.entry]) & 2047;
            this.entry++;
            if (this.entry === 32 && this.again) this.entry = 0;
          }
        }
        if (!this.modulates && this.swept() > 2047) c.on = false;
      }
      if (++c.played === (c.interval + 1) * 19200 && c.auto) c.on = false;
    });
  }

  output(): [number, number] {
    const sum = [0, 0];
    this.channels.forEach((c, k) => {
      if (!c.on) return;
      const sample = k === 5 ? 63 * this.bit : c.wave < 5 ? this.waves[c.wave][c.place] : 0;
      [c.left, c.right].forEach((side, s) => { if (side > 0 && c.level > 0) sum[s] += sample * (((side * c.level) >> 3) + 1); });
    });
    return [sum[0] >> 4, sum[1] >> 4];
  }

  write(address: number, v: number): void {
    if (address < 0x280) { if (this.channels.every((c) => !c.on)) this.waves[address >> 7][(address >> 2) & 31] = v & 63; }
    else if (address < 0x300) { if (!this.channels[4].on) this.table[(address >> 2) & 31] = v; }
    else if (address === 0x580) { if (v & 1) for (const c of this.channels) c.on = false; }
    else if (address >= 0x400 && address < 0x580) {
      const k = (address - 0x400) >> 6;
      const c = this.channels[k];
      const noise = (): void => { if (k === 5) this.register = this.bit = 0; };
      switch ((address >> 2) & 15) {
        case 0:
          Object.assign(c, { on: (v & 0x80) !== 0, auto: (v & 0x20) !== 0, interval: v & 31, played: 0, held: 0, place: 0, waited: this.period(k) });
          if (k === 4) { this.since = 0; this.until = this.interval(); this.entry = 0; if (!this.modulates && this.swept() > 2047) c.on = false; }
          noise();
          break;
        case 1: [c.left, c.right] = [v >> 4, v & 15]; break;
        case 2: c.written = (c.written & 0x700) | v; c.frequency = (c.frequency & 0x700) | v; break;
        case 3: c.written = (c.written & 0xff) | ((v & 7) << 8); c.frequency = (c.frequency & 0xff) | ((v & 7) << 8); break;
        case 4: c.level = c.first = v >> 4; c.grows = (v & 8) !== 0; c.every = v & 7; c.held = Math.min(c.held, (c.every + 1) * 76800 - 1); break;
        case 5:
          c.moves = (v & 1) !== 0;
          c.repeats = (v & 2) !== 0;
          if (k === 4) { this.changes = (v & 0x40) !== 0; this.again = (v & 0x20) !== 0; this.modulates = (v & 0x10) !== 0; }
          if (k === 5) this.tap = (v >> 4) & 7;
          noise();
          break;
        case 6: c.wave = v & 7; break;
        case 7:
          if (k !== 4) break;
          [this.clock, this.step, this.up, this.shift] = [v >> 7, (v >> 4) & 7, (v & 8) !== 0, v & 7];
          if (this.interval() > this.since) this.until = this.interval();
          break;
      }
    }
  }
}

type Write = { at: number; address: number; value: number };
function run(seed: number): Write[] {
  let state = (seed + 1) * 0x9e3779b9 >>> 0;
  const next = (n: number): number => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) % n;
  };
  const out: Write[] = [];
  let at = 0;
  const put = (address: number, value: number): void => { out.push({ at, address, value }); at += 1 + next(4); };
  const register = (k: number, r: number): void => {
    const free = next(256);
    // Levels that are heard; short envelopes; sweeps of short intervals, by enough places that some go on for long.
    const value = r === 0 ? (next(5) === 0 ? free : 0x80 | (next(3) === 0 ? 0x20 : 0) | next(16)) : r === 4 ? ((free | 0x10) & ~6)
      : r === 6 ? (next(6) === 0 ? free : next(5)) : r === 7 ? (free & 0x3f) | next(3) << 1 : free;
    put(0x400 + 0x40 * k + 4 * r, value);
  };
  for (let k = 0; k < 160; k++) put(4 * k, next(256));
  for (let k = 0; k < 32; k++) put(0x280 + 4 * k, next(256));
  const used = seed < 6 ? [seed] : [0, 1, 2, 3, 4, 5].filter(() => next(4) !== 0); // each channel alone first
  for (const k of used) for (const r of [1, 2, 3, 4, 5, 6, 7, 0]) register(k, r);
  while (at < EACH * SAMPLES) {
    at += next(30000);
    if (next(40) === 0) put(0x580, next(2));
    else if (next(10) === 0) put(4 * next(192), next(256));
    else if (used.length > 0) register(used[next(used.length)], next(8));
  }
  return out;
}

export const virtualBoySound: Check = {
  id: 'virtual-boy-sound',
  machine: 'virtual-boy',
  async run(env: CheckEnv): Promise<CheckResult> {
    const file = 'machines/virtual-boy/vsu.ugm';
    const design = elaborate([{ file, text: await env.text(file) }], 'vsu');
    const items: ItemResult[] = [];
    const keep = 0.022 / (0.022 + EACH / 5e6);
    for (let k = 0; k < RUNS; k++) {
      const m = wasm(design);
      const second = new Second();
      const writes = run(k);
      const outs = [m.signalSlot('sound_left'), m.signalSlot('sound_right')];
      const filtered = [0, 0];
      let last = [0, 0];
      let n = 0;
      const failures: string[] = [];
      for (let t = 0; t < EACH * SAMPLES; t++) {
        const w = writes[n]?.at === t ? writes[n++] : null;
        if (w) {
          m.setInput('select', 1n);
          m.setInput('address', BigInt(w.address >> 2));
          m.setInput('data', BigInt(w.value));
          second.write(w.address, w.value);
        } else if (t > 0 && writes[n - 1]?.at === t - 1) m.setInput('select', 0n);
        m.settle();
        m.clock();
        second.tick();
        if (t % EACH === EACH - 1) {
          m.settle();
          const now = second.output();
          for (const s of [0, 1]) {
            filtered[s] = keep * (filtered[s] + now[s] - last[s]);
            const got = ((m.signalNumber(outs[s]) << 16) >> 16) / 32;
            if (Math.abs(got - filtered[s]) > 0.25) failures.push(`sample ${(t + 1) / EACH}, ${s ? 'right' : 'left'}: ${got.toFixed(2)}, not ${filtered[s].toFixed(2)}`);
          }
          last = now;
        }
      }
      items.push({ id: `run ${k}`, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.length > 3 ? [`${failures.length} differences`, ...failures.slice(0, 3)] : failures });
    }
    return { check: 'virtual-boy-sound', unit: 'run', items };
  },
};
