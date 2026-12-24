// Runs Patrik Rak's Z80 test suite (z80test 1.2a, https://github.com/raxoft/z80test, MIT licence) on the ZX Spectrum
// 48K (machines/zx48, root zx48) on the compiled tier. Each of its programs runs every tested instruction over many
// states of the processor and compares a CRC of the results with the CRC that its readme says was "obtained from a
// real 48K Spectrum with Zilog Z80 CPU". The programs are the .tap files of the 1.2a release archive, fetched at
// test time and named by the archive's SHA-256.
//
// Sinclair's ROM is not used: a program needs of it only CHAN-OPEN (0x1601), which it calls once, and RST 0x10,
// which prints the character in A. The ROM here is a program of this check's own (HARNESS): CHAN-OPEN returns, RST
// 0x10 keeps the character in the screen's memory from PRINTED, and the program, put at 0x8000 as its BASIC loader
// puts it, is called with the stack below it and halts with interrupts disabled when it returns.
//
// A program prints one line for each of its tests: its number and name, then "OK", "FAILED" with the CRC found and
// the CRC expected, or "Skipped". It skips a test of SCF or CCF as NEC's or ST's Z80s give them when the test of
// Zilog's Z80 before it passed (main.asm, .failcheck), as on the Spectrum whose results it holds. The items are the
// tests of a program that it runs (`program: number name`); a test passes when it prints "OK". The unit of the
// result is one test; each program is a check of its own.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { unzip } from './formats.ts';
import { assembleZ80 } from './z80asm.ts';

const ARCHIVE = 'https://github.com/raxoft/z80test/releases/download/v1.2a/z80test-1.2a.zip';
export const ARCHIVE_SHA256 = '7df0443d703e6b3114ea04b4cdef3e13b91421c62e37185c1036d06864cacbaf';
export const FILES = ['machines/zx48/zx48.ugm', 'machines/tape-deck/tape-deck.ugm', 'machines/z80/z80.ugm'];
const FRAME = 69888;
const MAX_FRAMES = 200_000;
const PRINTED = 0x6000; // where RST 0x10 keeps what is printed; the address of its end is at 0x5FFE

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
        ld (0x5ffe), hl
        ld sp, 0x7ff0
        ld iy, 0x5c3a
        ld hl, done
        push hl
        jp 0x8000
print   push hl
        ld hl, (0x5ffe)
        ld (hl), a
        inc hl
        ld (0x5ffe), hl
        pop hl
        ret
done    di
        halt
        org 0x1601
        ret
`;

// The code block of a .tap file: its start address and its bytes (the second block of the code's header and data).
function codeOf(tap: Uint8Array): { start: number; bytes: Uint8Array } {
  const blocks: Uint8Array[] = [];
  for (let at = 0; at + 2 <= tap.length;) {
    const n = tap[at] | (tap[at + 1] << 8);
    blocks.push(tap.subarray(at + 2, at + 2 + n));
    at += 2 + n;
  }
  for (let k = 0; k + 1 < blocks.length; k++) {
    const h = blocks[k];
    if (h[0] === 0x00 && h[1] === 3) return { start: h[14] | (h[15] << 8), bytes: blocks[k + 1].subarray(1, blocks[k + 1].length - 1) };
  }
  throw new Error('the .tap file holds no code block');
}

export type Z80testRun = { lines: string[]; frames: number; halted: boolean };

// Runs one program of the suite on a fresh machine and returns the lines it printed, with the control codes it
// prints for the screen's layout (23 and its two bytes: TAB) left out.
export async function runZ80test(env: CheckEnv, program: string): Promise<Z80testRun> {
  const archive = await env.fetch(ARCHIVE);
  if (sha256(archive) !== ARCHIVE_SHA256) throw new Error(`the z80test archive's SHA-256 is ${sha256(archive)}`);
  const tap = (await unzip(archive)).get(`z80test-1.2a/${program}.tap`);
  if (!tap) throw new Error(`no ${program}.tap in the archive`);
  const code = codeOf(tap);
  if (code.start !== 0x8000) throw new Error(`${program} loads at ${code.start.toString(16)}`);
  const harness = assembleZ80(new Map([['harness.asm', HARNESS]]), 'harness.asm');
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'zx48');
  const s = new Session(design, compiled);
  s.load('firmware', harness.memory.slice(0, 0x4000));
  const m = s.machine;
  const ram = m.memSlot('ram');
  code.bytes.forEach((b, k) => m.setMemValue(ram, k, BigInt(b)));
  let frames = 0;
  let halted = false;
  while (frames < MAX_FRAMES && !halted) {
    s.run(FRAME);
    frames++;
    halted = m.reg('cpu.halted') === 1n && m.reg('cpu.iff1') === 0n;
  }
  const vram = m.memSlot('vram');
  const end = Number(m.memValue(vram, 0x1ffe) | (m.memValue(vram, 0x1fff) << 8n));
  const bytes: number[] = [];
  for (let a = PRINTED; a < end && a < 0x8000; a++) {
    const b = Number(m.memValue(vram, a - 0x4000));
    if (b === 23) a += 2;
    else bytes.push(b);
  }
  return { lines: String.fromCharCode(...bytes).split('\r'), frames, halted };
}

// The items of a run (see the top of this file).
export function z80testItems(program: string, run: Z80testRun): ItemResult[] {
  const items: ItemResult[] = [];
  for (let k = 0; k < run.lines.length; k++) {
    const m = /^(\d{3}) (.*?)(OK|FAILED|Skipped)$/.exec(run.lines[k]);
    if (!m || m[3] === 'Skipped') continue;
    const ok = m[3] === 'OK';
    items.push({ id: `${program}: ${m[1]} ${m[2].trim()}`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [(run.lines[k + 1] ?? '').trim()] });
  }
  if (!run.halted) items.push({ id: `${program}: finished`, passed: 0, total: 1, failures: [`it had not returned after ${run.frames} frames`] });
  return items;
}

function z80test(program: string): Check {
  return {
    id: `zx48-z80test-${program.slice(3)}`,
    machine: 'zx48',
    async run(env: CheckEnv): Promise<CheckResult> {
      return { check: this.id, unit: 'test', items: z80testItems(program, await runZ80test(env, program)) };
    },
  };
}

export const zx48Z80testFull = z80test('z80full');
export const zx48Z80testCcf = z80test('z80ccf');
export const zx48Z80testMemptr = z80test('z80memptr');
