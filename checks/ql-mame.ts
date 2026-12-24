// The Sinclair QL (machines/ql) against MAME's own driver for it, compiled: MAME's sinclair/ql.cpp (BSD-3-Clause, revision
// MAME_REVISION), set "ql", built by test/mame.ts. The corpus is UGM's own: programs of checks/ql-programs.ts, which take
// the place of the start-up ROM in both, and a cartridge that is made here.
//
// Each run's result is two hashes, each of which MAME's run gives as test/ql-mame.test.ts requires:
// - the pictures: for each picture that the program shows, once it has been shown for HELD frames, its 512 x 256 pixels, a
//   byte each: 4 for green, 2 for red and 1 for blue, added. Of a program that shows pixels that flash, both pictures, in the
//   order of their bytes;
// - the log: the words that the program read (16-bit little-endian each).
//
// MAME has no microdrives, does not set the clock, gives the clock of the computer that it runs on, and lets the processor at
// the RAM at any time; and it needs Sinclair's own program for the second processor. So those are left out: the sources
// of machines/ql say what they rest on. The serial ports' lines, whose levels with nothing plugged in MAME gives otherwise
// than Sinclair's "QL Technical Guide", are left out too, and so are the ZX8302's other addresses from 18000 to 1BFFF, at which MAME
// has nothing.

import { elaborate } from '../src/elaborate.ts';
import { Session, type VideoFrame } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { INTERRUPTS, LOG, LOGGED, rom, SCENE, type Step } from './ql-programs.ts';

export const MAME_REVISION = 'mame0270';
export const HELD = 5;
export const FLASH = 60; // frames in which a picture that flashes has been seen in both states

// ----- the programs ------------------------------------------------------------------------------------------------------

export type Run = { name: string; steps: Step[]; cartridge?: Uint8Array; flashes?: boolean };

const CONTROL = 0x18063;
const FIRST = 0x20000, SECOND = 0x28000, WORDS = 0x4000;
const mode = (v: number): Step => ['p', CONTROL, v];
// Pictures of words that depend on a seed; the bits that flash, 14 12 10 8 of a word, are 0 in the second.
const drawn: Step[] = [['fill', FIRST, WORDS, 77, 0xffff, 0], ['fill', SECOND, WORDS, 99, 0xaaff, 0]];

export const RUNS: Run[] = [
  { name: 'pictures of four colours', steps: [mode(2), ...drawn, mode(0), 'show', mode(0x80), 'show', mode(2), 'show', mode(0x82), 'show', ['fill', FIRST, 256, 5, 0xff00, 0], ['fill', FIRST + 0x7e00, 256, 6, 0xffff, 0x00ff], mode(0), 'show'] },
  { name: 'pictures of eight colours', steps: [mode(2), ...drawn, mode(0x88), 'show', mode(0x8a), 'show', ['fill', SECOND + 0x4000, 512, 5, 0xaa0f, 0], mode(0x88), 'show'] },
  { name: 'pixels that flash', steps: [mode(2), ...drawn, mode(8), ['wait', 1], 'show', ['wait', FLASH]], flashes: true },
  { name: 'memories', steps: [['w', 0x35000, 0x1234, 0x5678], ['p', 0x35001, 0xab], ['p', 0x35002, 0xcd], ['r', 0x35000, 2], ['r', 0, 8], ['w', 0x20, 0xdead], ['r', 0x20, 1],
    ['w', 0x3fffe, 0x4321], ['r', 0x3fffe, 2], ['w', 0x40000, 0xbeef], ['r', 0x40000, 1], ['r', 0x10000, 2], ['r', 0xc000, 8], ['r', 0xfff8, 6], ['w', 0xc000, 0x1111], ['r', 0xc000, 1], ['r', 0x14000, 4]],
  cartridge: new Uint8Array(16384).map((_, i) => (i * 41 + (i >> 7) + 3) & 255) },
  { name: 'the interrupt of a picture', steps: [['p', INTERRUPTS, 0x1f], ['t', INTERRUPTS, 1, 8], ['wait', 1], ['t', INTERRUPTS, 3, 8], ['p', INTERRUPTS, 7], ['t', INTERRUPTS, 1, 8], ['p', INTERRUPTS, 8], ['t', INTERRUPTS, 1, 8]] },
];

// ----- what they give ----------------------------------------------------------------------------------------------------

export type Result = { pictures: string; log: string };

export function hashesOf(run: Run, pictures: Uint8Array[], log: ArrayLike<number>): Result {
  const hashes = pictures.map((p) => sha256(p));
  const kept = run.flashes ? [...new Set(hashes)].sort() : hashes;
  return { pictures: sha256(new TextEncoder().encode(kept.join('\n'))), log: sha256(new Uint8Array(Uint16Array.from(log).buffer)) };
}

const pictureOf = ({ rgba }: VideoFrame): Uint8Array => Uint8Array.from({ length: rgba.length / 4 }, (_, i) => (rgba[4 * i]! & 2) | (rgba[4 * i + 1]! & 4) | (rgba[4 * i + 2]! & 1));

const TICKS = 7_500_000; // in a second

// What UGM gives for a run.
export function played(s: Session, run: Run): { pictures: Uint8Array[]; log: Uint32Array } {
  s.load('firmware', rom(run.steps));
  if (run.cartridge) s.load('cartridge_rom', run.cartridge);
  const slot = s.machine.memSlot('ram');
  const read = (at: number, words: number): Uint32Array => { const out = new Uint32Array(words); s.machine.copyMemory(slot, out, (at - 0x20000) / 2); return out; };
  const pictures: Uint8Array[] = [];
  for (let shown = 0, frames = 0; s.tick < 20 * TICKS;) {
    const out = s.run(600_000, { untilFrame: true }).frames;
    const [now] = read(SCENE, 1);
    if (now === 0xffff) break;
    if (now !== shown) { shown = now!; frames = 0; continue; }
    if (out.length === 0 || shown === 0) continue;
    frames++;
    if (frames === HELD || (run.flashes && frames > HELD)) pictures.push(pictureOf(out[0]!));
  }
  const [high, low] = read(LOGGED, 2);
  return { pictures, log: read(LOG, Math.max(0, high! * 65536 + low! - LOG) / 2) };
}

// The hashes of what MAME gives for each run, in the order of RUNS.
export const MAME_SEEN: Result[] = [
  { pictures: '75103a21a762e1f4143f262232912fa3d6018779b04438e1b3853b719d081ef6', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '378516e5c8aa8e5bcd42240c67284211936572da81467220dee36cf1622c684a', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: '39e6b332f1cbb3f267395fbdcea7fe67c72eb20cdbe0c7ff6170bc87107d742e', log: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: 'a5fa6e78230e00343a9252fa40262f9407b969e86881b5ac48fdb9fe8a3df86c' },
  { pictures: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', log: '5e4ccd44d8c56140d66320d1c9aa04142617dec2f7a0f23060fa0bdcfbe5103c' },
];

const FILES = ['ql', 'video', 'peripheral', 'ipc', 'microdrive'].map((f) => `machines/ql/${f}.ugm`).concat('machines/m68000/m68000.ugm');

async function runAll(env: CheckEnv, tier: Tier, units: readonly string[]): Promise<ItemResult[]> {
  const files = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const design = elaborate(files, 'ql');
  return RUNS.filter((r) => units.includes(r.name)).map((r) => {
    const { pictures, log } = played(new Session(design, tier), r);
    const got = hashesOf(r, pictures, log);
    const want = MAME_SEEN[RUNS.indexOf(r)];
    const failures = (['pictures', 'log'] as const).filter((p) => got[p] !== want?.[p]).map((p) => `the ${p} differ from MAME's`);
    return { id: r.name, passed: failures.length === 0 ? 1 : 0, total: 1, failures };
  });
}

const NAMES = RUNS.map((r) => r.name);
export const qlMame: Check = {
  id: 'ql-mame',
  machine: 'ql',
  divide: { slices: 2, units: async () => NAMES },
  async run(env: CheckEnv, units: readonly string[] = NAMES): Promise<CheckResult> {
    return { check: 'ql-mame', unit: 'run', items: await runAll(env, wasm, units) };
  },
};
