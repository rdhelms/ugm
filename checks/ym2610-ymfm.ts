// The YM2610 (machines/ym2610) against ymfm's YM2610 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles):
// its FM part, both parts of its sampled sound, its timers and its status. The corpus is UGM's own: the runs below
// (register writes among runs of samples), each with the SHA-256 of what ymfm's YM2610 gives for it at revision
// YMFM_REVISION, driven by test/ym2610-oracle.cpp: 6 bytes per sample, the output on the left and on the right (each
// 16-bit little-endian two's complement), the status byte and the byte of the ends' flags. test/ym2610.test.ts compiles
// ymfm at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The
// check runs each run on the WebAssembly tier, in machines/ym2610/bench.ugm, and requires the same bytes. The unit of the
// result is one run.
//
// Not compared: the SSG, which is the YM2149 of machines/ay38910 (checks/ay38910-mame.ts compares it with MAME's).

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { voice, type Command } from './ym2612-ymfm.ts';
import { YMFM_REVISION } from './ym3812-ymfm.ts';

export { YMFM_REVISION };
export const FILES = ['machines/ym2610/bench.ugm', 'machines/ym2610/ym2610.ugm', 'machines/ym2612/ym2612.ugm', 'machines/y8950/y8950.ugm', 'machines/ym3812/ym3812.ugm', 'machines/ay38910/ay38910.ugm'];

const held = (tl: number, mul = 1): number[] => [mul, tl, 0x1F, 0x00, 0x00, 0x0F, 0x00];
// The channels that the chip has, by the numbers of the YM2612's.
const CHANNELS = [1, 2, 4, 5];
const freq = (ch: number, block: number, fnum: number): Command[] =>
  [[ch >= 3 ? 1 : 0, 0xA4 + (ch % 3), (block << 3) | (fnum >> 8)], [ch >= 3 ? 1 : 0, 0xA0 + (ch % 3), fnum & 0xFF]];
const key = (ch: number, ops = 0xF): Command => [0, 0x28, (ops << 4) | (ch >= 3 ? 4 : 0) | (ch % 3)];

// An ADPCM-A channel's start and end block, and its level with its sides.
const sampleA = (c: number, start: number, end: number, level = 0xDF): Command[] => [
  [1, 0x10 + c, start & 0xFF], [1, 0x18 + c, start >> 8], [1, 0x20 + c, end & 0xFF], [1, 0x28 + c, end >> 8], [1, 0x08 + c, level]];
// ADPCM-B's start and end block, its rate, volume and sides.
const sampleB = (start: number, end: number, rate: number, level = 0xFF, sides = 0xC0): Command[] => [
  [0, 0x11, sides], [0, 0x12, start & 0xFF], [0, 0x13, start >> 8], [0, 0x14, end & 0xFF], [0, 0x15, end >> 8],
  [0, 0x19, rate & 0xFF], [0, 0x1A, rate >> 8], [0, 0x1B, level]];

const SCENARIOS: [string, Command[]][] = [
  ['each of the eight algorithms on each of the four channels, and the two channels that the chip does not have', [
    ...[0, 1, 2, 3, 4, 5].flatMap((c) => [...voice(c, [held(0x10, 2), held(0x18, 1), held(0x14, 3), held(0x00, 1)], 0x20), ...freq(c, 2 + c, 0x22A + 40 * c)]),
    key(0), key(3), 300, ...CHANNELS.flatMap((c) => [key(c), 100]),
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((alg): Command[] => [...CHANNELS.map((c): Command => [c >= 3 ? 1 : 0, 0xB0 + (c % 3), ((alg + c) & 7) << 3 | alg]), 200])]],
  ['four channels at full level, past what 16 bits hold, with the outputs to either side', [
    ...CHANNELS.flatMap((c) => [...voice(c, [held(0), held(0), held(0), held(0)], 0x07), ...freq(c, 4, 0x300), key(c)]), 600,
    [0, 0xB5, 0x80], [1, 0xB6, 0x40], 300, [0, 0xB5, 0x00], 300]],
  ['the LFO, the third channel\'s own frequencies and CSM, and the timers', [
    ...CHANNELS.flatMap((c) => [...voice(c, [held(0x20, 1), held(0x20, 2), held(0x20, 1), [0x01, 0x08, 0x1F, 0x85, 0x02, 0x2F, 0x00]], 0x04, 0xC0 | 0x30 | c), ...freq(c, 4, 0x280 + c), key(c)]),
    [0, 0x22, 0x0D], 2000, [0, 0x27, 0x40], [0, 0xAD, 0x22], [0, 0xA9, 0x81], [0, 0xAE, 0x1A], [0, 0xAA, 0x40], [0, 0xAC, 0x2C], [0, 0xA8, 0x10], 800,
    [0, 0x24, 0xF0], [0, 0x25, 0x01], [0, 0x26, 0xFC], [0, 0x27, 0x8F], 2000, [0, 0x27, 0xBF], 200]],
  ['ADPCM-A: six channels with their own starts, ends and volumes, stopped, started again and at their ends', [
    [1, 0x01, 0x3F], ...[0, 1, 2, 3, 4, 5].flatMap((c) => sampleA(c, 0x120 * c + 3, 0x120 * c + 3 + c, 0xC0 | (0x1F - 3 * c))),
    [1, 0x00, 0x3F], 1500, [1, 0x00, 0x84], 500, [1, 0x00, 0x04], 4000, [0, 0x1C, 0x05], 100, [1, 0x00, 0x01], 2000, [0, 0x1C, 0x00], 100, [1, 0x00, 0x3F], 6000]],
  ['ADPCM-A: every volume of a channel and of all together, and each side', [
    ...sampleA(1, 0x4000, 0x47FF), [1, 0x01, 0x3F], [1, 0x00, 0x02],
    ...Array.from({ length: 32 }, (_, v): Command[] => [[1, 0x09, [0xC0, 0x80, 0x40, 0x00][v & 3] | v], 40]).flat(), [1, 0x09, 0xDF],
    ...Array.from({ length: 64 }, (_, v): Command[] => [[1, 0x01, v], 25]).flat()]],
  ['ADPCM-A: an end that the address passes only in its low 20 bits, and addresses at the top of the memory', [
    [1, 0x01, 0x3F], ...sampleA(0, 0x2FFE, 0x0FFF), ...sampleA(3, 0xFFFE, 0xFFFF), [1, 0x00, 0x09], 5000]],
  ['ADPCM-B: rates, volumes and sides, to its end, repeated, stopped and reset', [
    ...sampleB(0x100, 0x102, 0x5555), [0, 0x10, 0x80], 6000, [0, 0x1C, 0x80], 50, [0, 0x1C, 0x00], [0, 0x10, 0x90], 6000,
    ...sampleB(0x100, 0x103, 0xFFFF, 0x80, 0x80), 2000, ...sampleB(0x2000, 0x2004, 0x0123, 0x40, 0x40), 2000, [0, 0x10, 0x00], 300, [0, 0x10, 0x01], 100,
    ...sampleB(0xFFFE, 0x0001, 0xC000), [0, 0x10, 0x80], 4000, [0, 0x10, 0x00], 200]],
  ['all of it together', [
    ...CHANNELS.flatMap((c) => [...voice(c, [held(0x08, 2), held(0x10), held(0x08, 3), held(0)], 0x3C), ...freq(c, 3, 0x240 + 60 * c), key(c)]),
    [1, 0x01, 0x3F], ...[0, 1, 2, 3, 4, 5].flatMap((c) => sampleA(c, 0x500 * c, 0x500 * c + 0x40)), [1, 0x00, 0x3F], ...sampleB(0x7000, 0x7040, 0x9000), [0, 0x10, 0x80], 8000]],
];

function random(seed: number): (n: number) => number {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

// Random writes to every register of both parts among runs of samples, with those that start sounds written more often
// than others, and the ends of the sampled sounds kept near their starts.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [[1, 0x01, 0x3F]];
  for (const part of [0, 1]) for (const offset of [1, 2, 5, 6, 9, 10, 13, 14]) out.push([part, 0x50 + offset, 0x18 + int(8)]);
  for (let i = 0; i < 400; i++) {
    const kind = int(12);
    if (kind < 2) out.push([0, 0x28, int(256)]);
    else if (kind === 2) out.push([1, 0x00, int(4) === 0 ? 0x80 | int(64) : int(64)]);
    else if (kind === 3) { const s = int(65536); out.push(...sampleA(int(6), s, (s + int(4)) & 0xFFFF, int(256))); }
    else if (kind === 4) { const s = int(65536); out.push(...sampleB(s, (s + int(3)) & 0xFFFF, int(65536), int(256), int(256)), [0, 0x10, 0x80 | int(128)]); }
    else out.push([int(2), int(256), int(256)]);
    if (int(3) === 0) out.push(1 + int(200));
  }
  out.push(2000);
  return out;
}

export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((seed): [string, Command[]] => [`random writes to every register, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of ymfm's bytes for each run, in the order of RUNS.
export const YMFM_HEARD: string[] = [
  '6c1bcfc5967c4b949f45741dfdd129dd97fba3450d87eed338eb90b42ec75abc',
  'b0d1f042f8896c68b33d762028bde766baf669d78558baaa61127eb29816c611',
  'ffccabcc6f9ece4a8b436c1453ca91d21d4f681a627ef84bf1268a587890f973',
  '1600ac272cda736ace5e047384540b460fe75c452a057bce49b671539f51420d',
  '53a5b05ee8c82b223be15a046fe1ef473a50c5f81a24e3a97a8845173e6f8922',
  '8e58e9592e60b2561891024cc32a5e59bd0bc7b89b3d99acb272d57e88838908',
  'bd109732c389847bca2ae537ee0f91205330963aa2813624ce7aab9a912b0b47',
  '2a0d38b46c871351ee3bb24b47da03f2f8b6a37c98ba945c8e782b761ccd1420',
  '0fbaff6197ea640982cbf584f40e508ed59642e4bc80417c4af637b3aa558e53',
  '5fb130c7f4e72d0507d52e27afe76d32f490f43b1bb075531733d218ff7af38b',
  'c7c4b9015b02f46cda4452912d9cf72c31c5b43ffae7d5bad12a63ec90070924',
  'af9637291b15bd5f0fe7f14ce06cf478957859788671f2581e862a476613fa33',
  '1eb9fddb6401f2b590a35d1d87bfe8681704985e6f8354661db66268ed89e321',
  'b4d183253114938caeb1584a9d2d94498341ec004b1af69d44b7fbcd33fea59b',
  '68b7d2f6e282387d8ca461b73782cf3e64734c456a54fe76839fbd85176f71a8',
  '1e9f4421ab8530c94cbf329f0875cf8c8247cb99322ee4cf30dde2b8d5442f69',
];

// What the bench gives for a run, in the bytes that test/ym2610-oracle.cpp writes.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const set = (name: string, v: number) => s.setInput(name, BigInt(v));
  const put = (a: number, v: number) => {
    set('a', a);
    set('din', v);
    set('wr', 1);
    s.run(1);
    set('wr', 0);
    s.run(1);
  };
  for (const c of commands) {
    if (typeof c !== 'number') {
      put(2 * c[0], c[1]);
      put(2 * c[0] + 1, c[2]);
      continue;
    }
    set('run', 1);
    const [l, r, status, ends] = s.run(144 * c).audio[0].channels;
    set('run', 0);
    for (let i = 0; i < c; i++) out.push(l[i] & 0xFF, (l[i] >> 8) & 0xFF, r[i] & 0xFF, (r[i] >> 8) & 0xFF, status[i] & 0xFF, ends[i] & 0xFF);
  }
  return Uint8Array.from(out);
}

// The corpus on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts).
export const ym2610Ymfm: Check = {
  id: 'ym2610-ymfm',
  machine: 'ym2610',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'ym2610_bench');
    const items: ItemResult[] = [];
    RUNS.forEach(([name, commands], k) => {
      if (units && !units.includes(name)) return;
      const got = sha256(heard(new Session(design, wasm), commands));
      const ok = got === YMFM_HEARD[k];
      items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ymfm's ${YMFM_HEARD[k]}`] });
    });
    return { check: 'ym2610-ymfm', unit: 'run', items };
  },
};
