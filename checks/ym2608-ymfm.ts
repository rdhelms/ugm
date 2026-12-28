// The YM2608 (machines/ym2608) against ymfm's YM2608 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles):
// its FM part, its rhythm sounds, its sampled sound, its timers, its prescaler, its status, and the pitch of its square
// waves. The corpus is UGM's own: the runs below (register writes among runs of samples), each with the SHA-256 of what
// ymfm's YM2608 gives for it at revision YMFM_REVISION, driven by test/ym2608-oracle.cpp: 6 bytes per sample, the output on
// the left and on the right (each 16-bit little-endian two's complement), the status byte of part II and that of part I;
// or, in the runs of the square waves, how long each of channel A's halves lasts. test/ym2608.test.ts compiles ymfm at
// that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check
// runs each run on the WebAssembly tier, in machines/ym2608/bench.ugm, and requires the same bytes. The unit of the result is
// one run.
//
// Not compared: the levels of the square waves, which are the YM2149's of machines/ay38910 (checks/ay38910-mame.ts compares
// them with MAME's); the sampled sound's memory as the processor reads and writes it, which is not described; and a change
// of the prescaler while a timer runs.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { RUNS as OF_YM2612, voice } from './ym2612-ymfm.ts';
import { YMFM_REVISION } from './ym3812-ymfm.ts';

export { YMFM_REVISION };
export const FILES = ['machines/ym2608/bench.ugm', 'machines/ym2608/ym2608.ugm', 'machines/ym2610/ym2610.ugm', 'machines/ym2612/ym2612.ugm',
  'machines/y8950/y8950.ugm', 'machines/ym3812/ym3812.ugm', 'machines/ay38910/ay38910.ugm'];

// A run: writes of a register ([part, register, value]), writes of an address of part I alone ([address]), runs of samples (a
// count), and runs of the square waves ({ squares: a count of 8 cycles }).
export type Command = [number, number, number] | [number] | number | { squares: number };

const held = (tl: number, mul = 1): number[] => [mul, tl, 0x1F, 0x00, 0x00, 0x0F, 0x00];
const CHANNELS = [0, 1, 2, 3, 4, 5];
const freq = (ch: number, block: number, fnum: number): Command[] =>
  [[ch >= 3 ? 1 : 0, 0xA4 + (ch % 3), (block << 3) | (fnum >> 8)], [ch >= 3 ? 1 : 0, 0xA0 + (ch % 3), fnum & 0xFF]];
const key = (ch: number, ops = 0xF): Command => [0, 0x28, (ops << 4) | (ch >= 3 ? 4 : 0) | (ch % 3)];
// The sampled sound's start and end block, its rate, volume and sides, with blocks of 4 bytes (kind 0) or 32 (1 or 2).
const sample = (start: number, end: number, rate: number, level = 0xFF, sides = 0xC0, kind = 0): Command[] => [
  [1, 0x01, sides | kind], [1, 0x02, start & 0xFF], [1, 0x03, start >> 8], [1, 0x04, end & 0xFF], [1, 0x05, end >> 8],
  [1, 0x09, rate & 0xFF], [1, 0x0A, rate >> 8], [1, 0x0B, level]];

const SCENARIOS: [string, Command[]][] = [
  ['six channels at full level, past what 16 bits hold, three of them heard and then all', [
    ...CHANNELS.flatMap((c) => [...voice(c, [held(0), held(0), held(0), held(0)], 0x07), ...freq(c, 4, 0x300 + 8 * c), key(c)]), 400,
    [0, 0x29, 0x9F], 600, [0, 0xB5, 0x80], [1, 0xB6, 0x40], 300, [0, 0x29, 0x1F], 300]],
  ['the timers, their flags held at 0 and cleared, and the LFO', [
    [0, 0x29, 0x83], ...CHANNELS.flatMap((c) => [...voice(c, [held(0x20, 1), held(0x20, 2), held(0x20, 1), [0x01, 0x08, 0x1F, 0x85, 0x02, 0x2F, 0x00]], 0x04, 0xC0 | 0x30 | c), ...freq(c, 4, 0x280 + c), key(c)]),
    [0, 0x22, 0x0D], [0, 0x24, 0xF0], [0, 0x25, 0x01], [0, 0x26, 0xFC], [0, 0x27, 0x0F], 1500, [1, 0x10, 0x80], 500, [1, 0x10, 0x01], 500,
    [1, 0x10, 0x02], 500, [1, 0x10, 0x00], [0, 0x27, 0x3F], 500]],
  ['the rhythm sounds: each alone, all together to their ends, stopped, at each volume and on each side', [
    [0, 0x11, 0x3F], ...[0, 1, 2, 3, 4, 5].flatMap((c): Command[] => [[0, 0x18 + c, 0xDF], [0, 0x10, 1 << c], 700]), 9000, [0, 0x10, 0x3F], 300, [0, 0x10, 0x9A], 9000,
    [0, 0x10, 0x04], ...Array.from({ length: 32 }, (_, v): Command[] => [[0, 0x1A, [0xC0, 0x80, 0x40, 0x00][v & 3] | v], 40]).flat(), [0, 0x1A, 0xDF],
    ...Array.from({ length: 64 }, (_, v): Command[] => [[0, 0x11, v], 25]).flat()]],
  ['the sampled sound: from its memory in blocks of both lengths, to its end, repeated, past its last block, stopped and reset', [
    [1, 0x10, 0x00], ...sample(0x100, 0x120, 0x5555), [1, 0x00, 0xA0], 3000, ...sample(0x100, 0x110, 0x5555, 0x80, 0x80, 2), [1, 0x00, 0xB0], 5000,
    ...sample(0xFFF0, 0x0008, 0xC000, 0xFF, 0x40), [1, 0x00, 0xA0], 1000, [1, 0x0C, 0x20], [1, 0x0D, 0x00], ...sample(0x18, 0x10, 0xF000), [1, 0x00, 0xA0], 1500, [1, 0x00, 0x00], 100, [1, 0x00, 0x01], 100]],
  ['the sampled sound: from the processor, a byte at a time', [
    [1, 0x10, 0x00], [1, 0x01, 0xC0], [1, 0x09, 0x00], [1, 0x0A, 0x40], [1, 0x0B, 0xFF], [1, 0x00, 0x80],
    ...Array.from({ length: 200 }, (_, i): Command[] => [[1, 0x08, (i * 73) & 0xFF], 8]).flat()]],
  ['the prescaler at 6, 3 and 2, chosen in each order, with the busy flag at each', [
    ...voice(1, [held(0x10, 2), held(0x18), held(0x14, 3), held(0)], 0x2C), ...freq(1, 4, 0x280), key(1), 100,
    [0x2E], 100, [0, 0x90, 0], 20, [0x2E], 50, [0x2F], 100, [0, 0x90, 0], 20, [0x2E], 50, [0x2D], 100, [0, 0x90, 0], 20, [0x2F], 50, [0x2D], [0x2E], 50, [0x2D], 50]],
  ...([[6, 0x001], [6, 0x007], [6, 0x123], [3, 0x035], [2, 0x035]] as const).map(([prescaler, period]): [string, Command[]] => [
    `the square waves' pitch, with the prescaler at ${prescaler} and a period of ${period}`,
    [[prescaler === 6 ? 0x2D : prescaler === 3 ? 0x2E : 0x2F], [0, 0x08, 0x0F], [0, 0x00, period & 0xFF], [0, 0x01, period >> 8], [0, 0x07, 0x3E], { squares: 6000 }]]),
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
// than others, and the sampled sound's end kept near its start. Left out: the prescaler's addresses, and the memory's reads
// and writes by the processor.
function fuzz(seed: number): Command[] {
  const int = random(seed);
  const out: Command[] = [[0, 0x11, 0x3F], [0, 0x29, 0x9F]];
  for (const part of [0, 1]) for (const offset of CHANNELS.slice(0, 3).flatMap((c) => [c, c + 4, c + 8, c + 12])) out.push([part, 0x50 + offset, 0x18 + int(8)]);
  for (let i = 0; i < 400; i++) {
    const kind = int(12);
    if (kind < 2) out.push([0, 0x28, int(256)]);
    else if (kind === 2) out.push([0, 0x10, int(4) === 0 ? 0x80 | int(64) : int(64)]);
    else if (kind === 3) out.push([0, 0x18 + int(6), int(256)]);
    else if (kind === 4) { const s = int(65536); out.push(...sample(s, (s + int(40)) & 0xFFFF, int(65536), int(256), int(4) << 6, int(4)), [1, 0x00, [0x80, 0xA0, 0xB0, 0x00, 0x01][int(5)]]); }
    else {
      const part = int(2), r = int(256);
      if (part === 0 ? r < 0x2D || r > 0x2F : r !== 0) out.push([part, r, int(256)]);
    }
    if (int(3) === 0) out.push(1 + int(200));
  }
  out.push(2000);
  return out;
}

// The YM2612's runs, without the random ones and the DAC's.
const SHARED = OF_YM2612.filter(([name]) => !name.startsWith('random') && !name.includes('DAC')).map(([name, commands]): [string, Command[]] =>
  [`of the YM2612: ${name}`, [[0, 0x29, 0x9F], ...commands]]);

export const RUNS: [string, Command[]][] = [
  ...SCENARIOS, ...SHARED,
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((seed): [string, Command[]] => [`random writes to every register, seed ${seed}`, fuzz(seed)]),
];

// The SHA-256 of ymfm's bytes for each run, in the order of RUNS.
export const YMFM_HEARD: string[] = [
  'b52d8f6dfc9fb069601e0e6bca4c4bdc16cf84a14ece2d8e86abadca28b60e82',
  '10b7a5617cfc2f6b3fd5a3e86dd20d44e75d76e2ebd412f4c57134bf69bfcbb6',
  '5092f267b5ed64eef9d366f1abb5cb21fecf811267c35b49abdeb52e2802e1c0',
  '2b217b62ccbe91e0324c2ea7c356482369a1c5b85a092030f685f7f4544a12b6',
  '0ae8d59425c8324254b7bc6b17f1c9d4be10a4651835cb250dd505e5666714d3',
  '440ea7b871b3110b08399af0bcbfd165ddf5a5ebc0de5bf50118f4a33648ca41',
  '86fc8a341b4d5bc8dc3fa5317199ae7712f6f0df0b74738775ee9923f30d4306',
  '1ef7fdb42b9bc902e81f29b5609a79509929c6a7ca164b8d7663990a9333624e',
  '55adee43cf43a19bb582a7480e893440496c0cb88ce89aab6773cee82e8f577d',
  '989883751220c5fe9d618cbaad7f57274b4198fbef8766bc26bde279e6e772f6',
  '473022f57f60497010382efe76d8628fc8eef6db59b67e5fc9e79c6bd6baa308',
  'a5b7e89c0e92bc7994b0d154c551274395b6774722493c13dfab70186f3edc67',
  'e4ac5ca34a9f4a2054b96e730b2959e71cec02194e3acf6768eb8d7b48042a77',
  '7cd04f8b7a414f5b64b776d01279432900eb54bf056f55de552a70d9dc9b13e4',
  '8ae30179eefffd3d9a31f7517bcbc23d2fda0df140a011ac07613781b3a42df0',
  '3817cd84dd2d93453635bed767c0aeb6b8338fc9bed70c70f375820a1fec863a',
  'e6526bf49ea7deb97529ad289c12e88d302bf3fbef211c315e94cb45cce1cdab',
  '8ddd178cfb37ecb7c8744133b035f1ef925efc47e2f34e121577e77bfdf8b26d',
  '2a234136c8edfbb9ed9ee0c544d47ae6f1deffdb96cc570607c2476f2f76be15',
  'b9970d70cef1e5915486bec69f277094d964bf7380a69ea8fc06f80b94fb3275',
  '5972689d871552aba326bde8153424e8dde46dc0065129cdb3b4a3a38582ca52',
  '1ae6b755b488778adbc566d9103a89dd2ff4e13b3b33a593f1a53896ce84435d',
  '016126a6a9a173a2b84942851b141dce8dc300c5db3a251cf008b6da13aea2ba',
  'afc7002a0c6c4c06449cc028141f7f99afae0dc980fc8497ac8949eb31a86b34',
  'eb96089c865e916ae3b5f68891da5eee08bfdccfc883e457e72fc549ebf7d4c1',
  '3f2c3786b16e898267a6269c81e19257f63ed9c7ef32cef6782e9e3e98a62652',
  'b7cda48eda65805bd007934eb33e745b2735e590d02c063c00fc7ed1d998d799',
  '041fe331954640a66d0cccf7a5ca1499833c84ad52add9ae98d3557fe9064d53',
];

// How long each value lasts in `values`, but for the first and the last, in two bytes each: the first 20 at most.
export function lengths(values: ArrayLike<number>): Uint8Array {
  const out: number[] = [];
  for (let i = 1, from = -1; i < values.length; i++) {
    if (values[i] === values[i - 1]) continue;
    if (from >= 0) out.push((i - from) & 0xFF, (i - from) >> 8);
    from = i;
  }
  return Uint8Array.from(out.slice(0, 40));
}

// What the bench gives for a run, in the bytes that test/ym2608-oracle.cpp writes, and the square waves' as lengths().
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const set = (name: string, v: number) => s.setInput(name, BigInt(v));
  const get = (name: string) => { s.machine.settle(); return Number(s.machine.signal(name)); };
  let prescale = 6;
  const put = (a: number, v: number) => {
    set('a', a);
    set('din', v);
    set('wr', 1);
    s.run(1);
    set('wr', 0);
    s.run(1);
    if (a === 0) prescale = v === 0x2D ? 6 : v === 0x2F ? 2 : v === 0x2E && prescale === 6 ? 3 : prescale;
  };
  for (const c of commands) {
    if (typeof c === 'number') {
      for (let i = 0; i < c; i++) {
        set('run', 1);
        s.run(6 * prescale);
        set('run', 0);
        const l = get('left'), r = get('right');
        set('a', 2);
        const high = get('dout');
        set('a', 0);
        out.push(l & 0xFF, l >> 8, r & 0xFF, r >> 8, high, get('dout'));
      }
    } else if (!Array.isArray(c)) {
      const levels: number[] = [];
      set('run', 1);
      for (let i = 0; i < c.squares; i++) {
        s.run(2);
        levels.push(get('ssg') > 0 ? 1 : 0);
      }
      set('run', 0);
      out.push(...lengths(levels));
    } else if (c.length === 1) {
      put(0, c[0]);
    } else {
      put(2 * c[0], c[1]);
      put(2 * c[0] + 1, c[2]);
    }
  }
  return Uint8Array.from(out);
}

// The corpus on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts).
export const ym2608Ymfm: Check = {
  id: 'ym2608-ymfm',
  machine: 'ym2608',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'ym2608_bench');
    const items: ItemResult[] = [];
    RUNS.forEach(([name, commands], k) => {
      if (units && !units.includes(name)) return;
      const got = sha256(heard(new Session(design, wasm), commands));
      const ok = got === YMFM_HEARD[k];
      items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ymfm's ${YMFM_HEARD[k]}`] });
    });
    return { check: 'ym2608-ymfm', unit: 'run', items };
  },
};
