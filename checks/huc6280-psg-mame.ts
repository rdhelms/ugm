// The HuC6280's sound generator (machines/huc6280/psg.ugm) against MAME's (src/devices/sound/c6280.cpp, BSD-3-Clause),
// at revision MAME_REVISION, from which the description is derived. The corpus is UGM's own: the runs below (writes to
// the registers and runs of samples), each with the SHA-256 of what MAME's code gives for it, driven by
// test/huc6280-psg-oracle.cpp: the left and the right output of each sample, each 16-bit little-endian.
// test/huc6280-psg.test.ts compiles MAME's file at that revision (fetched at test time, never stored here) and
// requires that it gives exactly these hashes. The check runs each run on the WebAssembly tier (the other tiers agree
// with it by the machine's tier agreement check, checks/tiers.ts). The unit of the result is one run.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const MAME_REVISION = 'mame0270';
export const FILES = ['machines/huc6280/psg.ugm'];

// A command: a byte written to a register ([register, byte]), after which the generator makes a sample; or a count of
// samples.
export type Command = [number, number] | number;

const channel = (c: number, period: number, volume: number, balance = 0xff): Command[] =>
  [[0, c], [2, period & 0xff], [3, period >> 8], [4, 0x80 | volume], [5, balance]];
const wave = (c: number, f: (k: number) => number): Command[] => [[0, c], [4, 0x40], [4, 0], ...Array.from({ length: 32 }, (_, k): Command => [6, f(k) & 31])];
const saw = (k: number): number => k;
const square = (k: number): number => (k < 16 ? 31 : 0);
const sine = (k: number): number => Math.round(15.5 + 15.5 * Math.sin((k * Math.PI) / 16));

const SCENARIOS: [string, Command[]][] = [
  ['silence', [500]],
  ['six waves at different periods, volumes and balances', [
    [1, 0xff], ...[0, 1, 2, 3, 4, 5].flatMap((c) => [...wave(c, [saw, square, sine][c % 3]), ...channel(c, 0x40 + 77 * c, 31 - 3 * c, 0xff - 0x13 * c)]), 60000]],
  ['every volume and both balances', [
    ...wave(0, square), ...channel(0, 3, 31),
    ...Array.from({ length: 32 }, (_, v): Command[] => [[4, 0x80 | v], 200]).flat(),
    ...Array.from({ length: 16 }, (_, v): Command[] => [[1, (v << 4) | (15 - v)], [5, 0xff], 200, [1, 0xff], [5, ((15 - v) << 4) | v], 200]).flat()]],
  ['periods 0 and 1, and a period changed within a sample', [
    [1, 0xff], ...wave(2, saw), ...channel(2, 0, 31), 20000, [2, 1], 100, [2, 0], [3, 8], 5000, [2, 5], [3, 0], 3000]],
  ['direct output, and a wave started again after it', [
    [1, 0xee], ...wave(3, sine), ...channel(3, 40, 30), 700, [4, 0xde], ...Array.from({ length: 64 }, (_, k): Command[] => [[6, (k * 7) & 0xff], 30]).flat(), [4, 0x9e], 2000]],
  ['noise at every period on channels 4 and 5', [
    [1, 0xff], ...channel(4, 9, 31, 0xf4), ...channel(5, 9, 29, 0x4f),
    ...Array.from({ length: 32 }, (_, n): Command[] => [[0, 4], [7, 0x80 | n], [0, 5], [7, 0x80 | (31 - n)], 4000]).flat(), [7, 0], 500]],
  ['channel 0 bent by channel 1 at each depth, held and let go', [
    [1, 0xff], ...wave(0, saw), ...wave(1, sine), ...channel(1, 3, 31), ...channel(0, 0x120, 31), [8, 2],
    ...[1, 2, 3].flatMap((depth): Command[] => [[9, depth], 20000, [9, 0x80 | depth], 3000]), [9, 0], 3000, [8, 0], [9, 3], [2, 3], [3, 0], 5000]],
  ['waves written while the channel is on and off', [
    [1, 0xff], ...wave(1, saw), ...channel(1, 20, 31), 333, ...Array.from({ length: 40 }, (_, k): Command[] => [[6, (31 - k) & 31], 17]).flat(), [4, 0], ...Array.from({ length: 7 }, (): Command => [6, 31]), [4, 0x9f], 3000]],
];

// Writes from a sequence (a 32-bit xorshift) to every register, with short runs of samples between them.
function fuzz(seed: number): Command[] {
  let x = seed;
  const next = (n: number): number => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
  const out: Command[] = [[1, 0xff]];
  for (let k = 0; k < 1500; k++) {
    const r = next(12);
    out.push([r, r === 3 ? next(2) : r === 4 ? (next(256) | (next(3) ? 0x80 : 0)) & (next(3) ? 0xbf : 0xff) : next(256)], next(90));
  }
  return out;
}

// Every run of the corpus, by name.
export const RUNS: [string, Command[]][] = [
  ...SCENARIOS,
  ...[1, 2, 3, 4].map((seed): [string, Command[]] => [`writes from a sequence, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of MAME's bytes for each run, in the order of RUNS.
export const MAME_HEARD: string[] = [
  '2da42fb1d7bd8524e83d5a1e332bad697c8769ba430770a19bec630eb8ffcaa8',
  '0ee19f97ec0827b25dfc6cd010b62c0aec061d4b87ca56c7c3e12cab64848b4b',
  '4327d7ec28c2014148f580dd5526bfe7cab820499949a25d6ac7037bf1e3fe0a',
  'afb8f1327668dd3ea9cb7831719ef87e3bf7ef32b9d60370c35a9bdc7d5e954f',
  'd5a6ba81986e8b0fad57d7d8b70bcf71b9ade4c4fc7c505feaa629b52ab82c00',
  'e5354c13efa378c28c836fde568517f098fb7fdc758723a2bc0b1ea682af8003',
  'da340af6e311b319d29da4ac2090e871dd2eca731908d5b65ff9f37f7d34affb',
  'c88544501973bbc30ee5bbecc1f94e40985f13297e5b6e2a09720c773a15206c',
  'a931a242d8fcde4299e49ccff44f2f8d6ef8c82d6797fffdac3ce8bcaf532128',
  'd809b3722f2e38d31169eacd7572b796f039aa6c5844d02057b12baf67090beb',
  '9cb5322addba3d45f78021e386a2542eb7a1c2681b9fc7462de12154e40909fa',
  '1eb387a87f40c504425276fa6baaed1c55c6e0764ecf3f1418ffe214a6c7301f',
];

// What the generator gives for a run, in the bytes that test/huc6280-psg-oracle.cpp writes. A sample takes 6 ticks; a
// write takes effect in the first of them.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const take = (): void => {
    s.machine.settle();
    for (const name of ['left', 'right']) {
      const v = Number(s.machine.signal(name));
      out.push(v & 0xff, v >> 8);
    }
  };
  for (const c of commands) {
    if (typeof c === 'number') {
      for (let k = 0; k < c; k++) {
        s.run(6);
        take();
      }
      continue;
    }
    s.setInput('address', BigInt(c[0]));
    s.setInput('din', BigInt(c[1]));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(5);
    take();
  }
  return Uint8Array.from(out);
}

export const huc6280PsgMame: Check = {
  id: 'huc6280-psg-mame',
  machine: 'huc6280',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'huc6280_psg');
    const items = RUNS.map(([name, commands], k): ItemResult => {
      const ok = sha256(heard(new Session(design, wasm), commands)) === MAME_HEARD[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the output differs from MAME\'s'] };
    });
    return { check: 'huc6280-psg-mame', unit: 'run', items };
  },
};
