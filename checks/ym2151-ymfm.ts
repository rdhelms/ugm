// The YM2151 (machines/ym2151) against ymfm's YM2151 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles).
// The corpus is UGM's own: the runs below (register writes among runs of samples), each with the SHA-256 of what
// ymfm's YM2151 gives for it at revision YMFM_REVISION, driven by test/ym2151-oracle.cpp: 5 bytes per sample, the left
// and the right output (each 16-bit little-endian two's complement) and then the status byte. test/ym2151.test.ts
// compiles ymfm at that revision (fetched at test time, never stored here) and requires that it gives exactly these
// hashes, so anyone with a C++ compiler can regenerate them. The check runs each run on the WebAssembly tier and
// requires the same bytes. The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import { YMFM_REVISION } from './ym3812-ymfm.ts';

export { YMFM_REVISION };
export const FILES = ['machines/ym2151/ym2151.ugm', 'machines/ym3812/ym3812.ugm'];

// A run: register writes ([register, value]) and runs of samples (a count).
export type Command = [number, number] | number;

// A channel's instrument: for each operator in the order M1, M2, C1, C2, its registers [40, 60, 80, A0, C0, E0]; then
// register 20 (outputs, feedback, algorithm) and 38 (PM and AM sensitivity).
function voice(c: number, ops: number[][], r20: number, r38 = 0): Command[] {
  const out: Command[] = [];
  ops.forEach((regs, k) => [0x40, 0x60, 0x80, 0xA0, 0xC0, 0xE0].forEach((base, i) => out.push([base + c + 8 * k, regs[i]])));
  out.push([0x20 + c, r20], [0x38 + c, r38]);
  return out;
}
const note = (c: number, kc: number, kf = 0): Command[] => [[0x28 + c, kc], [0x30 + c, kf << 2]];
const key = (c: number, ops = 0xF): Command => [0x08, (ops << 3) | c];

// An operator that sounds at once and holds: detune 0, multiple 1, total level tl, attack 31, no decay, sustain 0.
const held = (tl: number, mul = 1): number[] => [mul, tl, 0x1F, 0x00, 0x00, 0x0F];

const SCENARIOS: [string, Command[]][] = [
  ['a four-operator tone in series, its first and second decay, sustain and release', [
    ...voice(0, [[0x01, 0x20, 0x1F, 0x05, 0x02, 0x24], [0x02, 0x30, 0x1C, 0x04, 0x01, 0x34], [0x01, 0x28, 0x1A, 0x06, 0x03, 0x44], [0x01, 0x00, 0x1F, 0x08, 0x04, 0x57]], 0xC0),
    ...note(0, 0x4A), key(0), 4000, key(0, 0), 4000]],
  ['each of the eight algorithms, with each feedback level', [
    ...voice(1, [held(0x18, 3), held(0x20, 1), held(0x24, 2), held(0x00, 1)], 0xC0), ...note(1, 0x3E, 17), key(1), 200,
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((alg) => [0, 3, 7].flatMap((fb): Command[] => [[0x21, 0xC0 | (fb << 3) | alg], 250]))]],
  ['the key codes of every octave, with key fractions, multiples and both detunes', [
    ...voice(2, [held(0x7F), held(0x7F), held(0x7F), held(0x00)], 0xC7),
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((oct) => [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14, 15].flatMap((n): Command[] =>
      [...note(2, (oct << 4) | n, (oct * 7 + n * 5) & 63), [0x40 + 2 + 24, ((n & 7) << 4) | ((oct + n) & 15)], [0xC0 + 2 + 24, (n & 3) << 6], ...(oct === 0 && n === 0 ? [key(2)] : []), 60]))]],
  ['attack, decay and release rates from slow to instant on every channel, with each key scale rate', [
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((c) => voice(c,
      [held(0x7F), held(0x7F), held(0x7F), [0x01, 0x04 * c, ((c & 3) << 6) | (31 - 3 * c), 0x10 + 2 * c, 0x08 + c, ((c * 2) << 4) | (15 - c)]], 0xC7)),
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((c) => [...note(c, (c << 4) | ((c * 3) & 15)), key(c)]), 9000,
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((c) => key(c, 0)), 9000]],
  ['the LFO\'s four waveforms, with AM and PM at each sensitivity and depth, and the LFO held by the test register', [
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((c) => voice(c, [held(0x7F), held(0x7F), held(0x7F), [0x01, 0x10, 0x1F, 0x80, 0x00, 0x0F]], 0xC7, (c << 4) | (c & 3))),
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((c) => [...note(c, 0x30 + c * 9, c * 7), key(c)]),
    ...[0, 1, 2, 3].flatMap((w) => [0xC8, 0xF0, 0x70].flatMap((rate): Command[] =>
      [[0x1B, w], [0x18, rate], [0x19, 0x7F], [0x19, 0x80 | 0x7F], 1500, [0x19, 0x20], [0x19, 0x80 | 0x11], 1000])),
    [0x01, 0x02], 500, [0x01, 0x00], 500]],
  ['the noise on channel 7 at several frequencies, beside a tone', [
    ...voice(7, [held(0x7F), held(0x7F), held(0x7F), [0x01, 0x08, 0x1F, 0x00, 0x05, 0x1A]], 0xC7),
    ...voice(6, [held(0x7F), held(0x7F), held(0x7F), held(0x10)], 0x47), ...note(6, 0x4E), key(6), key(7),
    ...[0x80, 0x9F, 0x90, 0x85, 0x00, 0x8A].flatMap((n): Command[] => [[0x0F, n], 800]), key(7, 0), 2000]],
  ['the timers: A and B, their flags, their resets, and CSM keying every operator', [
    [0x10, 0xFF], [0x11, 0x01], [0x12, 0xFE], 10, [0x14, 0x0F], 200, [0x14, 0x3F], 50, [0x14, 0x0E], 300, [0x14, 0x33], 100,
    ...voice(3, [held(0x10), held(0x20), held(0x30), [0x01, 0x00, 0x1F, 0x00, 0x00, 0x0F]], 0xC4), ...note(3, 0x55),
    [0x10, 0xF0], [0x11, 0x00], [0x14, 0x85], 300, [0x14, 0x95], 400, [0x14, 0x00], 600, [0x12, 0x80], [0x14, 0x0A], 5000, [0x14, 0x30], 20]],
  ['outputs to the left, the right, both and neither, and a channel left silent for longer than 4096 samples', [
    ...voice(4, [held(0x08, 2), held(0x7F), held(0x7F), held(0x00)], 0x78), ...note(4, 0x3A), key(4), 300,
    ...[0x40, 0x80, 0xC0, 0x00, 0xC0].flatMap((o): Command[] => [[0x24, o | 0x38], 300]),
    [0xE0 + 4 + 24, 0x0F], [0xE0 + 4, 0x0F], key(4, 0), 6000, 3000, key(4), 100]],
];

// xorshift32, so that the random runs are the same on every host.
function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

// Random writes to every register among runs of samples, after every operator is given a fast attack, and with keys
// written more often than other registers.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  for (let s = 0; s < 32; s++) out.push([0x80 + s, 0x18 + int(8)]);
  for (let i = 0; i < 400; i++) {
    const r = int(5) === 0 ? 0x08 : int(256);
    out.push([r, int(256)]);
    if (int(3) === 0) out.push(1 + int(200));
  }
  out.push(2000);
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((seed): [string, Command[]] => [`random writes to every register, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of ymfm's bytes for each run, in the order of RUNS.
export const YMFM_HEARD: string[] = [
  "f8aec8b285adb54a84c8464fb3919b837eca0d74b68b7454f7d8dbb1817f2ccd",
  "79504bcb7e71eecd6f57a2b5a615cc61c1eb80e052f9d9582d79c56ee3c1218c",
  "b8f1bf2561b1dadc96866d7558f8d2d4e2c860ac93a60f1f04c9c4a0640b7220",
  "c507751f2ee75c32d4ed67fb3e3da8498357d43e643233f5dfc041fd22aea4bf",
  "b664e15d0a601268fa8df4dd71e03776543f2a5fa039f21c6809208a03c292ed",
  "e54250697adc7f17a12da00b4b70e7ac42391dc03b62b6441fc3ecb75e6db111",
  "b54f753486cdd72be084fa49645336db4c5377ba59f298e102f61b45eba0ed4f",
  "0275b367b2d3eb65df001bee46421e7cc74861f2c0050abc3461717a6354b23a",
  "16576b5055d8a77f59aa9b702d98ebadb8e444bab73d21b32315b9daeafdf16b",
  "44d5727b7ccbf2af577669eb614e4c1bd5e0e492e72cedbf4395dccd9b547d6d",
  "bd02c810b6587634ebd659b272c2e1cb8cb8ab6082974effd3f410c7965538fd",
  "1796965a192706d72c5c378abdd19ef6901dbd349a8206ab903b2e4f01d02cce",
  "41ded5c9baa98049e5a4676d5c1956f4ea1a2d396192fb247693387ab6417bba",
  "4e8502f1d661a8bcc7cc3a848579b61a150eabfcfbcd8e055d7c6b2348270109",
  "581315475abec9b96569ca58631fcbeb0afb0df2c81df6aff587a7e1f915a421",
  "82d7de8994459f1653d9cfd4980d294ba86b098b214d1fda223df29b2abd7f86",
];

// What a YM2151 gives for a run, in the bytes test/ym2151-oracle.cpp writes.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const put = (a0: number, v: number) => {
    s.setInput('a0', BigInt(a0));
    s.setInput('din', BigInt(v));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  s.setInput('a0', 1n);
  for (const c of commands) {
    if (typeof c !== 'number') {
      put(0, c[0]);
      put(1, c[1]);
      continue;
    }
    for (let i = 0; i < c; i++) {
      s.setInput('step', 1n);
      s.run(1);
      s.setInput('step', 0n);
      s.machine.settle();
      const l = Number(s.machine.signal('left'));
      const r = Number(s.machine.signal('right'));
      out.push(l & 0xFF, l >> 8, r & 0xFF, r >> 8, Number(s.machine.signal('dout')));
    }
  }
  return Uint8Array.from(out);
}

export function ym2151Ymfm(id: string, tier?: Tier): Check {
  return {
    id,
    machine: 'ym2151',
    async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
      const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'ym2151');
      const items: ItemResult[] = [];
      RUNS.forEach(([name, commands], k) => {
        if (units && !units.includes(name)) return;
        const got = sha256(heard(new Session(design, tier), commands));
        const ok = got === YMFM_HEARD[k];
        items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ymfm's ${YMFM_HEARD[k]}`] });
      });
      return { check: id, unit: 'run', items };
    },
  };
}

// The corpus on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts).
export const ym2151YmfmWasm = ym2151Ymfm('ym2151-ymfm', wasm);
