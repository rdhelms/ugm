// Runs fusetest (the regression tests of the Fuse emulator, by Philip Kendall, GPL-2) on the ZX Spectrum 48K
// (machines/zx48, root zx48) on the compiled tier. Its source is fetched at a fixed revision of Fuse's repository
// and assembled here (z80asm.ts). Sinclair's ROM is not used: fusetest needs of it only RST 0x10, which prints the
// character in A, so the ROM here is a program of this check's own (HARNESS) that copies fusetest to 0xA000 (where
// its BASIC loader puts it), calls it with the stack below 0xA000 (where its loader's CLEAR puts it), keeps what
// RST 0x10 prints, and halts with interrupts disabled when fusetest returns.
//
// fusetest prints the frame length, the machine type it guesses and the contention offset it measures, then one
// line for each of its tests: "passed", "failed (0x..)", "incomplete (B=0x..)" or "skipped". The items are the
// frame length (passing when it is 0x8000 + 0x9100, the 69 888 T-states of a 48K frame), the machine type (passing
// when it is "48K"), and each test that fusetest runs on a 48K (passing when it passed).

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { assembleZ80 } from './z80asm.ts';

export const FUSETEST_REVISION = 4115;
const FUSETEST = `https://svn.code.sf.net/p/fuse-emulator/code/!svn/bc/${FUSETEST_REVISION}/trunk/fusetest`;
const SOURCES = ['fusetest.asm', 'tests.asm', 'sync.asm', 'delay.asm', 'atiming.asm', 'print.asm', 'framelength.asm', 'guessmachine.asm', 'first.asm'];
const FILES = ['machines/zx48/zx48.ugm', 'machines/z80/z80.ugm'];
const FRAME = 69888;
const MAX_FRAMES = 2000;
const PROGRAM = 0x1000; // where HARNESS keeps fusetest in its ROM
const PRINTED = 0xc000; // where RST 0x10 keeps what is printed; the address of its end is at 0xBFFE

const HARNESS = `
        org 0
        di
        jp init
        org 0x10
        jp print
        org 0x38
        ei
        ret
init    ld hl, ${PRINTED}
        ld (0xbffe), hl
        ld sp, 0xa000
        ld hl, ${PROGRAM}
        ld de, 0xa000
        ld bc, length
        ldir
        ld hl, done
        push hl
        jp 0xa000
print   push hl
        ld hl, (0xbffe)
        ld (hl), a
        inc hl
        ld (0xbffe), hl
        pop hl
        ret
done    di
        halt
`;

export type FusetestRun = { lines: string[]; frames: number; halted: boolean };

// Runs fusetest on a fresh machine and returns the lines it printed.
export async function runFusetest(env: CheckEnv): Promise<FusetestRun> {
  const decoder = new TextDecoder();
  const files = new Map(await Promise.all(SOURCES.map(async (f) => [f, decoder.decode(await env.fetch(`${FUSETEST}/${f}`))] as [string, string])));
  const program = assembleZ80(files, 'fusetest.asm');
  if (program.start !== 0xa000 || program.entry !== 0xa000) throw new Error(`fusetest assembles to ${program.start.toString(16)}, entry ${program.entry}`);
  const length = program.end - program.start;
  const harness = assembleZ80(new Map([['harness.asm', `length equ ${length}\n${HARNESS}`]]), 'harness.asm');
  const rom = harness.memory.slice(0, 0x4000);
  rom.set(program.memory.subarray(program.start, program.end), PROGRAM);

  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'zx48');
  const s = new Session(design, compiled);
  s.load('firmware', rom);
  const m = s.machine;
  let frames = 0;
  let halted = false;
  while (frames < MAX_FRAMES && !halted) {
    s.run(FRAME);
    frames++;
    halted = m.reg('cpu.halted') === 1n && m.reg('cpu.iff1') === 0n;
  }
  const ram = m.memSlot('ram');
  const end = Number(m.memValue(ram, 0x3ffe) | (m.memValue(ram, 0x3fff) << 8n));
  const bytes: number[] = [];
  for (let a = PRINTED; a < end && a < 0x10000; a++) bytes.push(Number(m.memValue(ram, a - 0x8000)));
  const lines = String.fromCharCode(...bytes).split('\r');
  return { lines, frames, halted };
}

// The items of a run (see the top of this file).
export function fusetestItems(run: FusetestRun): ItemResult[] {
  const items: ItemResult[] = [];
  const item = (id: string, ok: boolean, why: string): void => { items.push({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why] }); };
  const find = (prefix: string): string | undefined => run.lines.find((l) => l.startsWith(prefix));
  const frame = find('Frame length ');
  item('Frame length', frame === 'Frame length 0x8000 + 0x9100', `printed "${frame ?? '(nothing)'}"`);
  const machine = find('Machine type: ');
  item('Machine type', machine === 'Machine type: 48K', `printed "${machine ?? '(nothing)'}"`);
  for (const line of run.lines) {
    const m = /^(.*)\.\.\. (passed|failed.*|incomplete.*|skipped)$/.exec(line);
    if (!m || m[2] === 'skipped') continue;
    item(m[1], m[2] === 'passed', m[2]);
  }
  if (!run.halted) item('Finished', false, `fusetest had not returned after ${run.frames} frames`);
  return items;
}

export const zx48Fusetest: Check = {
  id: 'zx48-fusetest',
  machine: 'zx48',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'test', items: fusetestItems(await runFusetest(env)) };
  },
};
