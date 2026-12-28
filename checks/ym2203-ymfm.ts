// The YM2203 (machines/ym2203) against ymfm's YM2203 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles):
// its FM part, its prescaler, its timers and its status. The corpus is UGM's own: the runs below (register writes among
// runs of samples), each with the SHA-256 of what ymfm's YM2203 gives for it at revision YMFM_REVISION, driven by
// test/ym2203-oracle.cpp: 3 bytes per sample, the FM output (16-bit little-endian two's complement) and the status byte.
// test/ym2203.test.ts compiles ymfm at that revision (fetched at test time, never stored here) and requires that it gives
// exactly these hashes. The check runs each run on the WebAssembly tier and requires the same bytes. The unit of the
// result is one run.
//
// In the runs of the square waves, the bytes are how long each of channel A's halves lasts (lengths, checks/ym2608-ymfm.ts).
//
// Not compared: the levels of the square waves, which are the YM2149's of machines/ay38910 (checks/ay38910-mame.ts
// compares them with MAME's), and a change of the prescaler while a timer runs.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { RUNS as OF_YM2612, voice } from './ym2612-ymfm.ts';
import { lengths } from './ym2608-ymfm.ts';
import { YMFM_REVISION } from './ym3812-ymfm.ts';

export { YMFM_REVISION };
export const FILES = ['machines/ym2203/ym2203.ugm', 'machines/ym2612/ym2612.ugm', 'machines/ym3812/ym3812.ugm', 'machines/ay38910/ay38910.ugm'];

// A run: writes of a register ([register, value]), writes of an address alone ([address]), runs of samples (a count),
// and runs of the square waves ({ squares: a count of 4 cycles }).
export type Command = [number, number] | [number] | number | { squares: number };

const held = (tl: number, mul = 1): number[] => [mul, tl, 0x1F, 0x00, 0x00, 0x0F, 0x00];
const CHANNELS = [0, 1, 2];
const instrument = (ch: number, ops: number[][], b0: number): Command[] => voice(ch, ops, b0).map((c) => (typeof c === 'number' ? c : [c[1], c[2]]));
const freq = (ch: number, block: number, fnum: number): Command[] => [[0xA4 + ch, (block << 3) | (fnum >> 8)], [0xA0 + ch, fnum & 0xFF]];
const key = (ch: number, ops = 0xF): Command => [0x28, (ops << 4) | ch];

const SCENARIOS: [string, Command[]][] = [
  ['three channels of four operators at full level, past what 16 bits hold, then each a step quieter', [
    ...CHANNELS.flatMap((c) => [...instrument(c, [held(0), held(0), held(0), held(0)], 0x07), ...freq(c, 4, 0x300), key(c)]), 600,
    ...Array.from({ length: 24 }, (_, k): Command[] => [...CHANNELS.flatMap((c) => [0, 4, 8, 12].map((op): Command => [0x40 + op + c, 4 * k])), 60]).flat()]],
  ['the prescaler at 6, 3 and 2, chosen in each order, with the busy flag at each', [
    ...instrument(1, [held(0x10, 2), held(0x18), held(0x14, 3), held(0)], 0x2C), ...freq(1, 4, 0x280), key(1), 100,
    [0x2E], 100, [0x90, 0], 20, [0x2E], 50, [0x2F], 100, [0x90, 0], 20, [0x2E], 50, [0x2D], 100, [0x90, 0], 20, [0x2F], 50, [0x2D], [0x2E], 50, [0x2D], 50]],
  ...([[6, 0x001], [6, 0x123], [3, 0x035], [2, 0x035]] as const).map(([prescaler, period]): [string, Command[]] => [
    `the square waves' pitch, with the prescaler at ${prescaler} and a period of ${period}`,
    [[prescaler === 6 ? 0x2D : prescaler === 3 ? 0x2E : 0x2F], [0x08, 0x0F], [0x00, period & 0xFF], [0x01, period >> 8], [0x07, 0x3E], { squares: 6000 }]]),
];

// The YM2612's runs, without the writes to the part that this chip does not have and, in the random ones, without the
// prescaler's addresses.
const SHARED = OF_YM2612.map(([name, commands]): [string, Command[]] => [`of the YM2612: ${name}`,
  commands.flatMap((c): Command[] => (typeof c === 'number' ? [c] : c[0] === 1 || (c[1] >= 0x2D && c[1] <= 0x2F) ? [] : [[c[1], c[2]]]))]);

export const RUNS: [string, Command[]][] = [...SCENARIOS, ...SHARED];

// The SHA-256 of ymfm's bytes for each run, in the order of RUNS.
export const YMFM_HEARD: string[] = [
  '66b93c7613fa3abb64f06ddcb517fc5af517d13afa5cb8ff3e5222fa5f9b1d68',
  'f208db011aa62d595f421ad9c9597f4a3ce54a28c9d66c554a764b6c8de61da7',
  '86fc8a341b4d5bc8dc3fa5317199ae7712f6f0df0b74738775ee9923f30d4306',
  '55adee43cf43a19bb582a7480e893440496c0cb88ce89aab6773cee82e8f577d',
  '989883751220c5fe9d618cbaad7f57274b4198fbef8766bc26bde279e6e772f6',
  '473022f57f60497010382efe76d8628fc8eef6db59b67e5fc9e79c6bd6baa308',
  'd430f29193a05aa8795f7deb915ae5c7b11a94765fdf78e7c30b0a7e1129b8d0',
  'edeafceeb78e2c6348a0a1d984cb4292e0a9f9c2172222d0954786bd29140b0f',
  '8f8182f280b32889d4b935c06f7d4476e09ad305662ef22968d133d8fa37933a',
  '3672a71f02e99aa4549ec65847244f5c928ca8f8dd9ecfbf13dbc366be18c51c',
  '64075e525d0f43a956bc8de88a881334bc307fc3711b4b1df14c8d1b63d57df3',
  '92410d6f9898d4f5ebcd67cd45e324e14167a2f2c94e6c2da0185872eebdf50c',
  '47ee578a8450aafae12217eacebdfc9ef1074b594b9c2f4467febffe511395aa',
  '762b6986440dfb8489fe720f2e0e06b6cfe70a2fbb839c4a584a51df4bc050c8',
  'c852024caf115ac9d5e85997c9beb3e9b1983b4262e8045fbee7a5e7a83f7272',
  'ab612b3a2dcf0c2aef92d1c999dbaf51d2499b56c008e111a990fea627cd05f9',
  'b4f04f6e23641378c1162368dcb6ffe77afdd1f2c12d44cbec611e3b6a7b308e',
  'd4aec39e4d1fe5a4f86de7c287209a745edab3afc2c6634c60c7bdee8e5f39b9',
  '52d9692aafcf74a55d86e5124e0aed5939c64403504f05c215d462f9404e4299',
  '951397bf60b92cb02cb110b1938bf3687463c3501d37422b2db68bf765c6257b',
  '7ff8684c9c83bc34d695e6e6e6ec6eb22dc60aaf6cf3ce67da77334a46e06b48',
  '6833b2bac7188c864b624e3925c6b4efd57286b23e801518438602ae9f8ecd2f',
  'e4592b114a5c6d5f4d5ddbaac7ac47dba7421cddf670dae263003c364c92befe',
  '283ed44486c526dc3511ab168be4e2a5de6bfa9ba287d84c573516f9e7c3bc8d',
];

// What a YM2203 gives for a run, in the bytes that test/ym2203-oracle.cpp writes.
export function heard(s: Session, commands: Command[]): Uint8Array {
  const out: number[] = [];
  const set = (name: string, v: number) => s.setInput(name, BigInt(v));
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
    if (!Array.isArray(c) && typeof c !== 'number') {
      const levels: number[] = [];
      set('clock', 1);
      for (let i = 0; i < c.squares; i++) {
        s.run(4);
        s.machine.settle();
        levels.push(Number(s.machine.signal('ssg')) > 0 ? 1 : 0);
      }
      set('clock', 0);
      out.push(...lengths(levels));
      continue;
    }
    if (typeof c !== 'number') {
      put(0, c[0]);
      if (c.length === 2) put(1, c[1]);
      continue;
    }
    set('a', 0);
    set('clock', 1);
    for (let i = 0; i < c; i++) {
      s.run(12 * prescale);
      s.machine.settle();
      const v = Number(s.machine.signal('fm'));
      out.push(v & 0xFF, v >> 8, Number(s.machine.signal('dout')));
    }
    set('clock', 0);
  }
  return Uint8Array.from(out);
}

// The corpus on the WebAssembly tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts).
export const ym2203Ymfm: Check = {
  id: 'ym2203-ymfm',
  machine: 'ym2203',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'ym2203');
    const items: ItemResult[] = [];
    RUNS.forEach(([name, commands], k) => {
      if (units && !units.includes(name)) return;
      const got = sha256(heard(new Session(design, wasm), commands));
      const ok = got === YMFM_HEARD[k];
      items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ymfm's ${YMFM_HEARD[k]}`] });
    });
    return { check: 'ym2203-ymfm', unit: 'run', items };
  },
};
