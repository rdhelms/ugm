// Runs fusetest (the regression tests of the Fuse emulator, by Philip Kendall, GPL-2) on each ZX Spectrum (MODELS:
// machines/zx48, root zx48; machines/zx128, roots zx128, zx128(PLUS2A = 1) and zx_plus3) on the compiled tier. Its
// source is fetched at a fixed revision of Fuse's repository and assembled here (z80asm.ts). Sinclair's ROM is not
// used: fusetest needs of it only RST 0x10, which prints the character in A, so the ROM here is a program of this
// check's own (HARNESS) that copies fusetest to 0xA000 (where its BASIC loader puts it), calls it with the stack
// below 0xA000 (where its loader's CLEAR puts it), keeps what RST 0x10 prints, and halts with interrupts disabled
// when fusetest returns. On the 128 and the +2A it first writes 0x10 to port 0x7FFD and to 0x5B5C, where the 128's
// own ROM keeps what it last wrote there and fusetest looks for it: bank 0 at 0xC000, as BASIC has it. Every ROM of
// these two holds the harness, since fusetest changes which is shown.  fusetest prints the frame length, the machine
// type it guesses and the contention offset it measures, then one line for each of its tests: "passed", "failed
// (0x..)", "incomplete (B=0x..)" or "skipped". The items are the frame length (passing when it is that of the model's
// frame: 69 888 T-states on the 48K, 0x8000 + 0x9100; 70 908 on the others, 0x8000 + 0x94fc), the machine type
// (passing when it is the model's), and each test that fusetest runs on the machine that it takes it for (passing
// when it passed).

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { assembleZ80 } from './z80asm.ts';

export const FUSETEST_REVISION = 4115;
const FUSETEST = `https://svn.code.sf.net/p/fuse-emulator/code/!svn/bc/${FUSETEST_REVISION}/trunk/fusetest`;
const SOURCES = ['fusetest.asm', 'tests.asm', 'sync.asm', 'delay.asm', 'atiming.asm', 'print.asm', 'framelength.asm', 'guessmachine.asm', 'first.asm'];
export type Model = { id: string; machine: string; root: string; files: string[]; frame: number; length: string; type: string };
export const MODELS: Model[] = [
  { id: 'zx48-fusetest', machine: 'zx48', root: 'zx48', files: ['zx48/zx48', 'tape-deck/tape-deck', 'z80/z80'], frame: 69888, length: '9100', type: '48K' },
  { id: 'zx128-fusetest', machine: 'zx128', root: 'zx128', files: ['zx128/zx128', 'zx48/zx48', 'tape-deck/tape-deck', 'z80/z80', 'ay38910/ay38910'], frame: 70908, length: '94fc', type: '128K' },
  { id: 'zx128-fusetest-plus2a', machine: 'zx128', root: 'zx128(PLUS2A = 1)', files: ['zx128/zx128', 'zx48/zx48', 'tape-deck/tape-deck', 'z80/z80', 'ay38910/ay38910'], frame: 70908, length: '94fc', type: '+3' },
  { id: 'zx128-fusetest-plus3', machine: 'zx128', root: 'zx_plus3', files: ['zx128/zx128', 'zx48/zx48', 'tape-deck/tape-deck', 'z80/z80', 'ay38910/ay38910', 'upd765/upd765a'], frame: 70908, length: '94fc', type: '+3' },
];
const MAX_FRAMES = 2000;
const PROGRAM = 0x1000; // where HARNESS keeps fusetest in its ROM
const PRINTED = 0x9000; // where RST 0x10 keeps what is printed, below the stack; the address of its end is at 0x8FFE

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
        ld (0x8ffe), hl
        ld sp, 0xa000
        ld a, 0x10
        ld (0x5b5c), a
        ld bc, 0x7ffd
        out (c), a
        ld hl, ${PROGRAM}
        ld de, 0xa000
        ld bc, length
        ldir
        ld hl, done
        push hl
        jp 0xa000
print   push hl
        ld hl, (0x8ffe)
        ld (hl), a
        inc hl
        ld (0x8ffe), hl
        pop hl
        ret
done    di
        halt
`;

export type FusetestRun = { lines: string[]; frames: number; halted: boolean };

// Runs fusetest on a fresh machine and returns the lines it printed.
export async function runFusetest(env: CheckEnv, model: Model): Promise<FusetestRun> {
  const decoder = new TextDecoder();
  const files = new Map(await Promise.all(SOURCES.map(async (f) => [f, decoder.decode(await env.fetch(`${FUSETEST}/${f}`))] as [string, string])));
  const program = assembleZ80(files, 'fusetest.asm');
  if (program.start !== 0xa000 || program.entry !== 0xa000) throw new Error(`fusetest assembles to ${program.start.toString(16)}, entry ${program.entry}`);
  const length = program.end - program.start;
  const harness = assembleZ80(new Map([['harness.asm', `length equ ${length}\n${HARNESS}`]]), 'harness.asm');
  const rom = harness.memory.slice(0, 0x4000);
  rom.set(program.memory.subarray(program.start, program.end), PROGRAM);

  const design = elaborate(await Promise.all(model.files.map(async (f) => ({ file: `machines/${f}.ugm`, text: await env.text(`machines/${f}.ugm`) }))), model.root);
  const s = new Session(design, compiled);
  const board = model.machine === 'zx48' ? '' : 'board.';
  const firmware = new Uint8Array(design.mems.find((m) => m.path === `${board}rom`)!.size);
  for (let at = 0; at < firmware.length; at += rom.length) firmware.set(rom, at);
  s.load('firmware', firmware);
  const m = s.machine;
  let frames = 0;
  let halted = false;
  while (frames < MAX_FRAMES && !halted) {
    s.run(model.frame);
    frames++;
    halted = m.reg(`${board}cpu.halted`) === 1n && m.reg(`${board}cpu.iff1`) === 0n;
  }
  const ram = m.memSlot(`${board}ram`);
  // Where the RAM holds address `a`, 0x8000-0xBFFF: on the 128 and the +2A, in bank 2.
  const at = (a: number): number => (model.machine === 'zx48' ? a - 0x8000 : a);
  const end = Number(m.memValue(ram, at(0x8ffe)) | (m.memValue(ram, at(0x8fff)) << 8n));
  const bytes: number[] = [];
  for (let a = PRINTED; a < end && a < 0xa000; a++) bytes.push(Number(m.memValue(ram, at(a))));
  const lines = String.fromCharCode(...bytes).split('\r');
  return { lines, frames, halted };
}

// The items of a run (see the top of this file).
export function fusetestItems(run: FusetestRun, model: Model): ItemResult[] {
  const items: ItemResult[] = [];
  const item = (id: string, ok: boolean, why: string): void => { items.push({ id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [why] }); };
  const find = (prefix: string): string | undefined => run.lines.find((l) => l.startsWith(prefix));
  const frame = find('Frame length ');
  item('Frame length', frame === `Frame length 0x8000 + 0x${model.length}`, `printed "${frame ?? '(nothing)'}"`);
  const machine = find('Machine type: ');
  item('Machine type', machine === `Machine type: ${model.type}`, `printed "${machine ?? '(nothing)'}"`);
  for (const line of run.lines) {
    const m = /^(.*)\.\.\. (passed|failed.*|incomplete.*|skipped)$/.exec(line);
    if (!m || m[2] === 'skipped') continue;
    item(m[1], m[2] === 'passed', m[2]);
  }
  if (!run.halted) item('Finished', false, `fusetest had not returned after ${run.frames} frames`);
  return items;
}

export const zxFusetests: Check[] = MODELS.map((model) => ({
  id: model.id,
  machine: model.machine,
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: model.id, unit: 'test', items: fusetestItems(await runFusetest(env, model), model) };
  },
}));
