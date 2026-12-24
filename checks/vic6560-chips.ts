// The 6561 (machines/vic6560, root vic6560_bench) against floooh/chips' (chips/m6561.h, zlib, at the revision CHIPS_REVISION of
// checks/amstrad-cpc-chips.ts). The corpus is UGM's own: the runs below, each a memory, a colour memory and writes of registers
// at given cycles, with the SHA-256 of the picture that floooh/chips' code gives for it after 3 frames, driven by
// test/vic6560-chips-oracle.c. test/vic6560.test.ts compiles floooh/chips' file (fetched at test time, never stored here) and
// requires that it gives exactly these hashes. The unit of the result is one run.
//
// Two things in floooh/chips' code are not as the description has them, which follows CLK there (vic6560.ugm), and the oracle allows for
// them: its cycles are counted from 3 cycles later in a line, and register 1 counts single lines, so that the oracle gives it
// twice the value. Not in the runs: registers 3 and 4 as read, which that difference changes; numbers of columns that do not end in the line; a change of
// the numbers of rows and columns or of the characters' height inside the rows; and the sound, whose pitch test/vic6560.test.ts measures.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/vic6560/vic6560.ugm', 'machines/vic6560/bench.ugm'];
export const LINE = 71;
export const FRAME = 312 * LINE;
export const FRAMES = 3;
export const [WIDTH, HEIGHT] = [232, 272];

// A write: the register takes the value at the end of the cycle, counted from power-on.
export type Write = { cycle: number; register: number; value: number };
export type Run = { name: string; memory: Uint8Array; colors: Uint8Array; writes: Write[] };

// xorshift32, so that the runs are the same on every host.
type Random = (n: number) => number;
function random(seed: number): Random {
  let x = seed >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

type Setting = { registers: number[]; later?: Write[] };
// The registers 0 to 15 as the VIC-20's KERNAL sets them for a picture of 22 columns and 23 rows, with `changed` in place of some.
const registers = (changed: Record<number, number> = {}): number[] => [12, 38, 22, 23 << 1, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0, 0, 0x50, 0x1b].map((v, k) => changed[k] ?? v);
const at = (line: number, cycle: number, register: number, value: number): Write => ({ cycle: 2 * FRAME + line * LINE + cycle, register, value });

const SCENARIOS: [string, Setting][] = [
  ['22 columns and 23 rows', { registers: registers() }],
  ['reversed', { registers: registers({ 15: 0x63 }) }],
  ['characters of 16 lines', { registers: registers({ 3: (11 << 1) | 1 }) }],
  ['a picture as large as the screen', { registers: registers({ 0: 5, 1: 10, 2: 29, 3: 36 << 1 }) }],
  ['the character codes at address bit 9', { registers: registers({ 2: 0x80 | 22, 5: 0x7d }) }],
  ['no columns', { registers: registers({ 2: 0 }) }],
  ['no rows', { registers: registers({ 3: 0 }) }],
  ['one column and one row', { registers: registers({ 2: 1, 3: 2 }) }],
  ['rows that go on past the frame', { registers: registers({ 1: 100, 3: 40 << 1 }) }],
  ['the border and the background change inside lines', { registers: registers(), later: Array.from({ length: 200 }, (_, k) => at(40 + k, 20 + (k * 7) % 45, 15, (k * 37) & 0xff)) }],
  ['the auxiliary colour changes inside lines', { registers: registers(), later: Array.from({ length: 180 }, (_, k) => at(78 + k, 17 + (k * 5) % 44, 14, (k * 53) & 0xff)) }],
  ['the characters\' and the codes\' places change inside lines', { registers: registers(), later: Array.from({ length: 180 }, (_, k) => at(78 + k, 14 + (k * 11) % 50, 5, (k * 41) & 0xff)) }],
  ['each line begins at another column', { registers: registers(), later: Array.from({ length: 184 }, (_, k) => at(75 + k, 70, 0, 6 + (k * 3) % 11)) }],
];

function fuzz(seed: number): Setting {
  const int = random(seed);
  const columns = 1 + int(28);
  const first = 1 + int(64 - 2 * columns);
  const top = 1 + int(120);
  const later: Write[] = [];
  for (let line = 0; line < 305; line++) {
    for (let n = int(4); n > 0; n--) later.push(at(line, int(LINE), [5, 14, 15][int(3)], int(256)));
  }
  later.sort((a, b) => a.cycle - b.cycle);
  const apart = later.filter((w, k) => w.cycle !== later[k - 1]?.cycle); // one write in a cycle
  return { registers: registers({ 0: first, 1: top, 2: columns | (int(2) << 7), 3: (int(64) << 1) | int(2), 5: int(256), 14: int(256), 15: int(256) }), later: apart };
}

const noise = (seed: number, n: number, values: number): Uint8Array => {
  const int = random(seed);
  return Uint8Array.from({ length: n }, () => int(values));
};
// Every run of the corpus.
export const RUNS: Run[] = [...SCENARIOS, ...[1, 2, 3, 4, 5, 6, 7, 8].map((seed): [string, Setting] => [`random registers and writes, seed ${seed}`, fuzz(seed)])]
  .map(([name, setting], k) => ({
    name,
    memory: noise(100 + k, 16384, 256),
    colors: noise(200 + k, 1024, 16),
    writes: [...setting.registers.map((value, register) => ({ cycle: register, register, value })), ...setting.later ?? []],
  }));

// The SHA-256 of the picture that floooh/chips gives for each run, a byte for each pixel's colour, in the order of RUNS.
export const CHIPS_SAW: string[] = [
  '5bbce028827c9961cc2d344f373ca886022ad76231c142fdd08e908cd6f17221',
  '1740c102835e6a6eab1dd75cfecffc79ab6572ef6360bddfda9a2878908fcfbe',
  '951d979ae933b6efa481db20e3be24785ae97a8b7fff3d7dc0b681d71105b873',
  'd28315a529e0f121f3d8577e68dd680101cc9664b8d5893f1a45f8d3c09c7992',
  'c1de073210dd4f0f68c8a6b4d34b6d745a1e53c99920d3d7a2d2cf98d7d13a43',
  '5af94b7dd8e26a26fbbc4bc4fb91faabd23aef13410f78526930216a0be92346',
  '5af94b7dd8e26a26fbbc4bc4fb91faabd23aef13410f78526930216a0be92346',
  '729ed4e2767fa0b203620c9576ade12dca62100106508bbb1f9935b0c7753b1c',
  'df9bf82395410eee2400ca3a88d92484e7ff90019cc2e7a47058cfd4150b02f1',
  'd6c343606e2a7643ce0bcfb63b3d1aebddb0568c6b13a76f2249fa6f2c3f77cc',
  '5018be866dfb731369e11b99c54ca76b8ef944dfa786952d2fe78afb9cf89b79',
  'cf704c8446f0867225f730e2d67afec3a7456a353f81e1a32e35643b0503dfcf',
  'ce3212c891d17fcb3ef97a06b798b90d1e3bbd22502e1d1d6af4d1d598024acc',
  'e0b3134cfa07a31fb8dd6bc1cda4a9389030609760bcf99f89989e36745ee2e6',
  '8696608dc649f675e97f618f54dd33b3e880ee4f7cb2a8f95ae0e28f27e82eb3',
  '9510e4406c3401d5abca70c93b3ff0c174f7586b2cba4680fe223a5e1d1b22a1',
  '814b3863927c10f3f842a66efb99ddbba13c8df94c3c5198e3cc514ae0cc0471',
  'af4cf33f8b672c30fbd3525a21f2c7937e70bf6abb734f19b84ea0995e17c187',
  '30b9b046a33d0d6438f3263ad68d28d25587f4958b10236089c933a26bced455',
  'a37a44c68f4016c42c6a6599413158f55eda187c6de3f15d54e81ad727fa52cd',
  '82a7d7993b527ce5f0e30960af93b81338a6845fbdd7bf154ebbcd855bfa172c',
];

// The picture that the description gives for a run.
export async function saw(env: CheckEnv, run: Run): Promise<Uint8Array> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'vic6560_bench');
  const palette = /PAL_COLORS: u24\[16\] = \[([^\]]*)\]/.exec(await env.text(FILES[0]))![1].match(/0x[0-9A-F]{6}/g)!.map(Number);
  const s = new Session(design, wasm);
  s.load('memory', run.memory);
  s.load('colors', run.colors);
  let cycle = 0;
  for (const w of run.writes) {
    s.run(w.cycle - cycle);
    s.setInput('rs', BigInt(w.register));
    s.setInput('din', BigInt(w.value));
    s.setInput('access', 1n);
    s.run(1);
    s.setInput('access', 0n);
    cycle = w.cycle + 1;
  }
  s.run(FRAMES * FRAME - cycle);
  const picture = s.machine.memSlot('chip.picture');
  return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, k) => palette.indexOf(Number(s.machine.memValue(picture, k))));
}

export const vic6560Chips: Check = {
  id: 'vic6560-chips',
  machine: 'vic6560',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items: ItemResult[] = [];
    for (const [k, run] of RUNS.entries()) {
      const ok = sha256(await saw(env, run)) === CHIPS_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['not the picture that floooh/chips gives'] });
    }
    return { check: 'vic6560-chips', unit: 'run', items };
  },
};
