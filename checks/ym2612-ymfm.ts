// The YM2612 (machines/ym2612) against ymfm's YM2612 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles).
// The corpus is UGM's own: the runs below (register writes among runs of samples), each with the SHA-256 of what
// ymfm's YM2612 gives for it at revision YMFM_REVISION, driven by test/ym2612-oracle.cpp: 5 bytes per sample, the sums
// of the six channels' DAC values on the left and on the right (each 16-bit little-endian two's complement), as
// ymfm's ym2612::generate sums them before scaling the sum to its output, and then the status byte.
// test/ym2612.test.ts compiles ymfm at that revision (fetched at test time, never stored here) and requires that it
// gives exactly these hashes, so anyone with a C++ compiler can regenerate them. The check runs each run on the
// WebAssembly tier and requires the same bytes. The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import { YMFM_REVISION } from './ym3812-ymfm.ts';

export { YMFM_REVISION };
export const FILES = ['machines/ym2612/ym2612.ugm', 'machines/ym3812/ym3812.ugm'];

// A run: register writes ([part, register, value]) and runs of samples (a count).
export type Command = [number, number, number] | number;

// A channel's instrument (channel 0-5): for each operator in the order 1, 2, 3, 4, its registers [30, 40, 50, 60,
// 70, 80, 90]; then B0 (feedback, algorithm) and B4 (outputs, AM and PM sensitivity).
export function voice(ch: number, ops: number[][], b0: number, b4 = 0xC0): Command[] {
  const part = ch >= 3 ? 1 : 0;
  const c = ch % 3;
  const out: Command[] = [];
  [0, 8, 4, 12].forEach((offset, k) => [0x30, 0x40, 0x50, 0x60, 0x70, 0x80, 0x90].forEach((base, i) => out.push([part, base + offset + c, ops[k][i]])));
  out.push([part, 0xB0 + c, b0], [part, 0xB4 + c, b4]);
  return out;
}
const freq = (ch: number, block: number, fnum: number): Command[] =>
  [[ch >= 3 ? 1 : 0, 0xA4 + (ch % 3), (block << 3) | (fnum >> 8)], [ch >= 3 ? 1 : 0, 0xA0 + (ch % 3), fnum & 0xFF]];
const key = (ch: number, ops = 0xF): Command => [0, 0x28, (ops << 4) | (ch >= 3 ? 4 : 0) | (ch % 3)];

// An operator that sounds at once and holds: detune 0, multiple mul, total level tl, attack 31, no decay, sustain 0.
const held = (tl: number, mul = 1): number[] => [mul, tl, 0x1F, 0x00, 0x00, 0x0F, 0x00];
const CHANNELS = [0, 1, 2, 3, 4, 5];

const SCENARIOS: [string, Command[]][] = [
  ['a four-operator tone in series, its first and second decay, sustain and release', [
    ...voice(0, [[0x01, 0x20, 0x1F, 0x05, 0x02, 0x24, 0], [0x02, 0x30, 0x1C, 0x04, 0x01, 0x34, 0], [0x01, 0x28, 0x1A, 0x06, 0x03, 0x44, 0], [0x01, 0x00, 0x1F, 0x08, 0x04, 0x57, 0]], 0x00),
    ...freq(0, 4, 0x284), key(0), 4000, key(0, 0), 4000]],
  ['each of the eight algorithms, with each feedback level, in both parts', [
    ...[1, 4].flatMap((ch) => [...voice(ch, [held(0x18, 3), held(0x20, 1), held(0x24, 2), held(0x00, 1)], 0x00), ...freq(ch, 3, 0x26A + ch), key(ch)]), 200,
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((alg) => [0, 3, 7].flatMap((fb): Command[] => [[0, 0xB1, (fb << 3) | alg], [1, 0xB1, (fb << 3) | (7 - alg)], 250]))]],
  ['frequency numbers in every block, with multiples and detunes', [
    ...voice(2, [held(0x7F), held(0x7F), held(0x7F), held(0x00)], 0x07),
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((block) => [0x000, 0x0FF, 0x29A, 0x400, 0x5C3, 0x7FF].flatMap((f, i): Command[] =>
      [...freq(2, block, f), [0, 0x30 + 12 + 2, ((i + block) & 7) << 4 | ((block * 3 + i) & 15)], ...(block === 0 && i === 0 ? [key(2)] : []), 60]))]],
  ['attack, decay and release rates from slow to instant on every channel, with each key scale rate', [
    ...CHANNELS.flatMap((c) => voice(c, [held(0x7F), held(0x7F), held(0x7F), [0x01, 0x04 * c, ((c & 3) << 6) | (31 - 4 * c), 0x10 + 2 * c, 0x08 + c, ((c * 2) << 4) | (15 - c), 0]], 0x07)),
    ...CHANNELS.flatMap((c) => [...freq(c, c, 0x200 + 0x51 * c), key(c)]), 9000,
    ...CHANNELS.map((c) => key(c, 0)), 9000]],
  ['the eight SSG-EG modes, keyed and released', [
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((mode): Command[] => {
      const ch = mode % 6;
      return [...voice(ch, [held(0x7F), held(0x7F), held(0x7F), [0x01, 0x00, 0x1F, 0x1A, 0x14, 0x3F, 0x08 | mode]], 0x07), ...freq(ch, 4, 0x300), key(ch), 3000, key(ch, 0), 800];
    })]],
  ['the LFO at each frequency, with AM and PM at each sensitivity, and off', [
    ...CHANNELS.flatMap((c) => voice(c, [held(0x7F), held(0x7F), held(0x7F), [0x01, 0x10, 0x1F, 0x80, 0x00, 0x0F, 0]], 0x07, 0xC0 | ((c & 3) << 4) | (c + 2))),
    ...CHANNELS.flatMap((c) => [...freq(c, 3 + (c & 3), 0x400 + 0x77 * c), key(c)]),
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((rate): Command[] => [[0, 0x22, 0x08 | rate], 1500]), [0, 0x22, 0x00], 600, [0, 0x22, 0x0F], 600]],
  ['the third channel\'s operators at their own frequencies, then CSM', [
    ...voice(2, [held(0x10), held(0x10), held(0x10), held(0x00)], 0x07),
    [0, 0x27, 0x40], [0, 0xAD, 0x22], [0, 0xA9, 0x81], [0, 0xAE, 0x1A], [0, 0xAA, 0x40], [0, 0xAC, 0x2C], [0, 0xA8, 0x10],
    ...freq(2, 4, 0x2A0), key(2), 2000, [0, 0x27, 0x00], 500, [0, 0x27, 0x40], 500, key(2, 0), 300,
    ...voice(2, [[0x01, 0x10, 0x1F, 0x0F, 0x0F, 0xFF, 0], [0x01, 0x10, 0x1F, 0x0F, 0x0F, 0xFF, 0], [0x01, 0x10, 0x1F, 0x0F, 0x0F, 0xFF, 0], [0x01, 0x00, 0x1F, 0x0F, 0x0F, 0xFF, 0]], 0x07),
    [0, 0x24, 0xF0], [0, 0x25, 0x00], [0, 0x27, 0x85], 3000, [0, 0x27, 0x95], 1000]],
  ['the timers: A and B, their flags, their resets, and stopped', [
    [0, 0x24, 0xFF], [0, 0x25, 0x01], [0, 0x26, 0xFE], 10, [0, 0x27, 0x0F], 200, [0, 0x27, 0x3F], 50, [0, 0x27, 0x0E], 300,
    [0, 0x27, 0x33], 100, [0, 0x26, 0x80], [0, 0x27, 0x0A], 5000, [0, 0x27, 0x30], 20]],
  ['the DAC in channel 5\'s place, at several values, to each side, and off', [
    ...voice(5, [held(0x7F), held(0x7F), held(0x7F), held(0x08)], 0x07), ...freq(5, 4, 0x300), key(5), 100,
    [0, 0x2B, 0x80], ...[0x00, 0x7F, 0x80, 0xFF, 0x40, 0xC3].flatMap((v): Command[] => [[0, 0x2A, v], 50, [0, 0x2C, 0x08], 50, [0, 0x2C, 0x00], 50]),
    [1, 0xB6, 0x80], 100, [1, 0xB6, 0x40], 100, [1, 0xB6, 0x00], 100, [1, 0xB6, 0xC0], [0, 0x2B, 0x00], 300]],
  ['outputs to the left, the right, both and neither, and frequency writes held until their low byte', [
    ...voice(3, [held(0x08, 2), held(0x7F), held(0x7F), held(0x00)], 0x38), ...freq(3, 3, 0x2F0), key(3), 300,
    ...[0x40, 0x80, 0xC0, 0x00, 0xC0].flatMap((o): Command[] => [[1, 0xB4, o], 300]),
    [1, 0xA4, 0x22], 300, [0, 0xA4, 0x13], [1, 0xA0, 0x55], 300, [1, 0xA3, 0x00], [1, 0xA7, 0x3F], 300,
    [0, 0x80 + 12, 0x0F], key(3, 0), 6000, 3000, key(3), 100]],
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

// Random writes to every register of both parts among runs of samples, after every operator is given a fast attack,
// and with keys written more often than other registers.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [];
  for (const part of [0, 1]) for (const offset of [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]) out.push([part, 0x50 + offset, 0x18 + int(8)]);
  for (let i = 0; i < 400; i++) {
    if (int(5) === 0) out.push([0, 0x28, int(256)]);
    else out.push([int(2), int(256), int(256)]);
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
  "4494ee273a2f127d3392c5de8ca06b4d7206914baeb5620ef4b2faa2c0dac9d7",
  "929db6d34836676bf7361ccfd35bd23efc77e730b7983e1c53c819fce2d49a12",
  "5befce00cff8b326377b8b2efa839bb9b7e5d3ab205d87e3c4455e500cc88cde",
  "02b106937f0dcab29d9c375d8f59fc465c834d839e751dc5e5616a8b6fa5dba3",
  "ac71d54dd99525a573b8c684be59116ae463303190eb99177d5f756029ca8b1f",
  "fc83a3fdd1b791c0fd055d3d1fb9522fe1e96b821723038e9a076c843fccd620",
  "e9f343f697c4ada2aa5849393bbce2dae6e7b25f2216e5c634f33beabb57d4b1",
  "0a9ba4a9d423f5af8c3fae73cf50574c48198459a5fa1a8fbabe2bde3c63b45c",
  "26bb3d9276e9c639ca038ddd53f5c1e1a9dcd473501bcdbc15b5ceea9d377030",
  "41d41ff5e793a4344f7a6dc81ef16eb49b87c9678baa7128afe078e4b07491a5",
  "493545039719fd024737cff1c6dc3dbeafcc26a8a5a9f39ff079cae044fc9487",
  "7d1c2a49fa9eeca1c298bc628eeff4d44391632d701715424cf8d9683d0fc3bb",
  "bafe326ed64345ea9708d362cca0ec04e3fe93d1130103140d1934b11810be07",
  "a04eb49b33a81d9e5be52c57bd9b3f66e5fc3308b2bee557312a0b88870767ee",
  "ee78a0e6a0b8f78547e7d6576a581581410c6a6c3294d9c3704669349f38f818",
  "561185d98c95d5a9172a1cce30cf9bd7afbb6227ca349e0a2f9dcfc051f03432",
  "95d885354a07d3a8002b3a8663c93cd5c6f0cd565176b4d722605a7e482eca6b",
  "f3f1180f262deec304c779b4aedcaf1c5d4b6737d5569c84c62832d7f45f3f15",
];

// What a YM2612 gives for a run, in the bytes test/ym2612-oracle.cpp writes.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const put = (a: number, v: number) => {
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(v));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  for (const c of commands) {
    if (typeof c !== 'number') {
      put(2 * c[0], c[1]);
      put(2 * c[0] + 1, c[2]);
      continue;
    }
    s.setInput('a', 0n);
    for (let i = 0; i < c; i++) {
      s.setInput('step', 1n);
      s.run(1);
      s.setInput('step', 0n);
      s.machine.settle();
      const l = Number(s.machine.signal('left')) << 20 >> 20;
      const r = Number(s.machine.signal('right')) << 20 >> 20;
      out.push(l & 0xFF, (l >> 8) & 0xFF, r & 0xFF, (r >> 8) & 0xFF, Number(s.machine.signal('dout')));
    }
  }
  return Uint8Array.from(out);
}

export function ym2612Ymfm(id: string, tier?: Tier): Check {
  return {
    id,
    machine: 'ym2612',
    async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
      const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'ym2612');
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
export const ym2612YmfmWasm = ym2612Ymfm('ym2612-ymfm', wasm);
