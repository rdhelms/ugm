// The Amiga 500 (machines/amiga500, root amiga500) against the emulator vAmiga (https://github.com/dirkwhoffmann/vAmiga,
// its core MPL-2.0) at revision VAMIGA_REVISION, set up as an Amiga 500 with the original chips, 512 KiB of chip RAM and
// 512 KiB of slow RAM. test/amiga500-vamiga.test.ts builds vAmiga at that revision (fetched at test time, never stored
// here), drives it by test/amiga500-vamiga-oracle.cpp and requires that it gives exactly the hashes recorded here.
//
// The programs are:
// - vAmigaTS (https://github.com/dirkwhoffmann/vAmigaTS, GPL-3.0; fetched when the check runs, never stored here), its
//   author's suite of small programs that show on the screen what one detail of the chips or the processor does: every
//   program for a PAL Amiga with a 68000 and the original chips that fits the start-up ROM below
//   (checks/amiga500-vamigats.ts lists them). Those left out are the programs for the 68010 and later processors and
//   their coprocessors, NTSC, and the registers and modes that only later chips have.
// - UGM's own: its test disk (checks/amiga-test-disk.ts), and lists of blits whose registers are pseudo-random (blitRom).
//
// Neither machine runs Commodore's Kickstart: both start from UGM's own ROM (checks/amiga-boot.ts), which holds the
// program's disk; the units named "from the drive" read it from the disk drive in its place. A unit passes when the
// picture is the same in each of its 716 x 285 pixels, by the 4 bits of each colour, FRAMES frames after power-on, or,
// for the blits, when every word that they write to the RAM and the blitter's zero flag after each are the same.
//
// Where the pictures differ, vAmiga is not always right. The photographs that vAmigaTS holds of a real Amiga 500 with the
// same program side with machines/amiga500 in Denise/Sprites/collision/sprcoll8, CIA/TOD/tod/toddelay1 and todpulse2b,
// and Mainboard/Ports/POT/potout1, potout3, potout5 and potout6, among others.

import { elaborate } from '../src/elaborate.ts';
import type { Design } from '../src/ir.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { unitsOfRun } from './singlestep.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { amigaBootRom } from './amiga-boot.ts';
import { testDisk } from './amiga-test-disk.ts';
import { PROGRAMS } from './amiga500-vamigats.ts';
import { Asm68k, abs, d, disp, imm, post } from './asm68k.ts';

export const VAMIGA_REVISION = '6691bdd8687f3762bad7cab25feca662964dfb01';
export const VAMIGATS_REVISION = '119af0adc097a93ce5b6d3bfd30f72efd44f0fa8';
export const FILES = [
  'machines/amiga500/amiga500.ugm', 'machines/amiga500/fastram.ugm', 'machines/agnus/agnus.ugm', 'machines/denise/denise.ugm', 'machines/paula/paula.ugm',
  'machines/mos6526/mos6526.ugm', 'machines/m68000/m68000.ugm',
];
export const FRAMES = 12;
export const DRIVE_FRAMES = 250; // for the programs that the drive loads
const FRAME_TICKS = 313 * 227 * 2;

export type Run = {
  id: string;
  adf?: string; // the URL of the program's disk; absent for UGM's programs
  drive: boolean; // whether the disk is in the drive, not in the ROM
  blits?: { kind: BlitKind; seed: number };
  frames: number;
  hash: string; // the first 16 digits of the SHA-256 of what vAmiga gives (picture or memory)
  agrees: boolean; // whether machines/amiga500 gives the same
};

const url = (path: string): string => `https://raw.githubusercontent.com/dirkwhoffmann/vAmigaTS/${VAMIGATS_REVISION}/${path}`;

function suite(): Run[] {
  const runs: Run[] = [];
  let group = '';
  for (const entry of PROGRAMS.trim().split(/\s+/)) {
    if (!entry.includes(':')) {
      group = entry;
      continue;
    }
    const [name, hash] = entry.replace('!', '').split(':');
    const [folder, disk] = name.includes('/') ? name.split('/') : [name, name];
    runs.push({ id: `${group}/${folder}`, adf: url(`${group}/${folder}/${disk}.adf`), drive: false, frames: FRAMES, hash, agrees: !entry.startsWith('!') });
  }
  return runs;
}

// Programs of the suite that also run from the drive, with what vAmiga then gives.
const FROM_DRIVE: [string, string][] = [
  ['Agnus/Blitter/bbusy/bbusy1', 'ef64369dbf972662'],
  ['Agnus/Copper/coptim/coptim1', '6c005011da0d1fa5'],
  ['Agnus/DDF/DDF/ddf1', '662a2bf398066a2a'],
  ['Agnus/DIW/OLDDIW/diw1', '94e777b4a67fe774'],
  ['CIA/CIA/Timer/timer1', '67b49a9905ae7d53'],
  ['CPU/Timing/MOVE1/MOVE1W', '4395639aa3dd096b'],
  ['Denise/Registers/BPLCON2/dualpf5', '1ee4252809c873ad'],
  ['Denise/Sprites/general/sprites1', '15f330c119961337'],
  ['Mainboard/UART/tbeirq/tbeirq1', 'b23b00d228d5e3ae'],
];

// ----- UGM's blits -----

export type BlitKind = 'copy' | 'fill' | 'line';
const BLITS = 220; // in a list
const SOURCE = 0x8000; // the pattern that the blits read
const RESULTS = 0x10000; // 2 KiB for each blit's output
const FLAGS = 0x4000; // DMACONR after each blit, a word each
export const ECS_BASE = 0x100000; // what is added to these addresses for the chips after the Amiga 500's
const LISTS: [BlitKind, number, string][] = [
  ['copy', 1, '148c1559f3b25baf'],
  ['copy', 2, '5f51de0acf2d9f34'],
  ['copy', 3, '7c0da881da074348'],
  ['fill', 1, '26cf923ede84ca96'],
  ['fill', 2, '7c3f2ded49efb2dc'],
  ['fill', 3, 'e4bf36f57859e6fc'],
  ['line', 1, '9c51da5ba41d9804'],
  ['line', 2, 'ccaac96902fff5aa'],
  ['line', 3, '71726be494dcd828'],
];

// A ROM that fills the chip RAM at SOURCE with a pattern and runs a list of blits, each after the one before has ended.
// Two kinds of blit on which vAmiga is known to depart from the chip or from itself are left out: those that use none of
// the four channels, and fills that use all four. With `ecs` the blits use what the chips after the Amiga 500's have
// besides: the registers that hold the size in two words and the minterm alone, and the second MiB of the chip RAM, which
// the program first clears. Left out there are the lines that use channel C without A or together with B: PUAE, which
// checks/amiga1200-puae.ts compares with, and vAmiga draw them differently.
export function blitRom(kind: BlitKind, seed: number, ecs = false): Uint8Array {
  let s = (seed * 2654435761 + 12345) >>> 0;
  const random = (n: number): number => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
  const line = kind === 'line';
  const modulo = (): number => 2 * (random(20) - 10);
  const high = ecs ? ECS_BASE : 0;
  const source = (): number => high + SOURCE + 0x1000 + 2 * random(0x400);
  const words: number[] = [];
  const long = (v: number): void => void words.push((v >>> 16) & 0xffff, v & 0xffff);
  for (let k = 0; k < BLITS; k++) {
    const width = line ? 2 : 1 + random(6);
    const height = line ? 2 + random(40) : 1 + random(8);
    let channels = line && random(4) ? 0b1011 : 1 + random(15);
    if (kind === 'fill' && channels === 15) channels = 0b1011;
    if (ecs && line && (channels & 2) && (channels & 12) !== 8) channels = 0b1011;
    const minterm = random(4) ? random(256) : line ? 0xca : 0xf0;
    const mode = line ? (random(2) << 6) | (random(8) << 2) | (random(2) << 1) | 1
      : ((kind === 'fill' ? 1 + random(3) : 0) << 3) | (random(2) << 2) | (random(2) << 1);
    const out = high + RESULTS + k * 0x800 + 0x400;
    words.push((random(16) << 12) | (channels << 8) | (ecs ? random(256) : minterm), (random(16) << 12) | mode);
    words.push(random(2) ? 0xffff : random(65536), random(2) ? 0xffff : random(65536)); // the first and last word's masks
    long(line && random(4) ? out : source()); // C
    long(source()); // B
    long(line ? 2 * (random(200) - 100) : source()); // A, or the line's error term
    long(out); // D
    words.push(...(line ? [20, 2 * random(60), -2 * random(60), 20] : [modulo(), modulo(), modulo(), modulo()]).map((v) => v & 0xffff)); // C, B, A, D
    words.push(random(65536), random(65536), line && random(4) ? 0x8000 : random(65536)); // C, B, A
    if (ecs) words.push((random(256) << 8) | minterm, height, width);
    else words.push((height << 6) | width);
  }
  const at = (register: number) => abs(0xdff000 + register);
  const LIST = 0xfc8000;
  const a = new Asm68k(0xfc0000);
  a.dcl(0xc08000, 'start').label('start');
  a.move('w', imm(0x7fff), at(0x9a)).move('w', imm(0x7fff), at(0x96)).move('b', imm(3), abs(0xbfe201)).move('b', imm(0), abs(0xbfe001)).move('w', imm(0x8240), at(0x96));
  if (ecs) a.lea(abs(high), 0).move('l', imm((RESULTS + BLITS * 0x800) / 4), d(0)).label('clear').clr('l', post(0)).subq('l', 1, d(0)).b('ne', 'clear');
  a.lea(abs(high + SOURCE), 0).move('l', imm(0x12345678), d(1)).move('w', imm(0xfff), d(0));
  a.label('fill').move('l', d(1), d(2)).lsl('l', 5, 2).add('l', d(1), 2).addi('l', 0x3c6ef35f, d(2)).move('l', d(2), d(1)).swap(2).move('w', d(2), post(0)).db('f', 0, 'fill');
  a.lea(abs(LIST), 1).lea(abs(high + FLAGS), 2).move('w', imm(BLITS - 1), d(7));
  a.label('next').lea(at(0), 0);
  for (const r of [0x40, 0x42, 0x44, 0x46, 0x48, 0x4a, 0x4c, 0x4e, 0x50, 0x52, 0x54, 0x56, 0x60, 0x62, 0x64, 0x66, 0x70, 0x72, 0x74, ...(ecs ? [0x5a, 0x5c, 0x5e] : [0x58])]) a.move('w', post(1), disp(r, 0));
  a.label('busy').move('w', disp(2, 0), d(0)).andi('w', 0x4000, d(0)).b('ne', 'busy').nop().nop().nop().nop().move('w', disp(2, 0), post(2)).db('f', 7, 'next');
  a.label('end').b('ra', 'end');
  const rom = new Uint8Array(0x40000);
  rom.set(a.bytes());
  words.forEach((v, k) => rom.set([v >> 8, v & 255], LIST - 0xfc0000 + 2 * k));
  return rom;
}

// The part of the chip RAM that a list of blits leaves its results in, as big-endian bytes.
export const BLIT_MEMORY = { from: FLAGS, to: RESULTS + BLITS * 0x800 };

// ----- the runs -----

export const RUNS: Run[] = [
  ...suite(),
  ...FROM_DRIVE.map(([path, hash]): Run => ({ id: `${path} from the drive`, adf: url(`${path}/${path.slice(path.lastIndexOf('/') + 1)}.adf`), drive: true, frames: DRIVE_FRAMES, hash, agrees: true })),
  { id: "UGM's test disk", drive: false, frames: 60, hash: 'b76c22b942cb7291', agrees: true },
  ...LISTS.map(([kind, seed, hash]): Run => ({ id: `UGM's ${BLITS} blits: ${kind} ${seed}`, drive: false, blits: { kind, seed }, frames: 20, hash, agrees: true })),
];

// The ROM of a run, and the disk in the drive if it has one.
export async function media(env: CheckEnv, run: Run): Promise<{ rom: Uint8Array; disk: Uint8Array | null }> {
  if (run.blits) return { rom: blitRom(run.blits.kind, run.blits.seed), disk: null };
  const adf = run.adf ? await env.fetch(run.adf) : testDisk();
  return run.drive ? { rom: amigaBootRom(), disk: adf } : { rom: amigaBootRom(adf), disk: null };
}

// What a run gives: the picture, a byte from 0 to 15 for each colour of each pixel, or the blits' memory.
function result(design: Design, run: Run, rom: Uint8Array, disk: Uint8Array | null): Uint8Array {
  const session = new Session(design, wasm);
  session.load('kickstart', rom);
  if (disk) session.load('disk', disk);
  if (run.blits) {
    session.run(FRAME_TICKS * (run.frames - 1));
    const words = new Uint32Array(0x40000);
    session.machine.copyMemory(session.machine.memSlot('board.chip'), words);
    const out = new Uint8Array(BLIT_MEMORY.to - BLIT_MEMORY.from);
    for (let k = 0; k < out.length; k += 2) {
      const w = words[(BLIT_MEMORY.from + k) / 2];
      out[k] = w >> 8;
      out[k + 1] = w & 255;
    }
    return out;
  }
  // vAmiga's picture number `frames` is the frame before its beam's `frames`th return to the top.
  let frames = run.frames - 1;
  while (session.tick < FRAME_TICKS * (run.frames + 3)) {
    const { frames: [picture] } = session.run(200000, { untilFrame: true });
    if (!picture || --frames > 0) continue;
    const step = picture.height > 285 ? 2 : 1; // an interlaced picture has the other field's lines between this one's
    const out = new Uint8Array(716 * 285 * 3);
    for (let y = 0; y < 285; y++) for (let x = 0; x < 716; x++) for (let c = 0; c < 3; c++) {
      out[(y * 716 + x) * 3 + c] = picture.rgba[(y * step * 716 + x) * 4 + c] >> 4;
    }
    return out;
  }
  return new Uint8Array(0);
}

const agreeing = RUNS.filter((r) => r.agrees);
const differing = RUNS.filter((r) => !r.agrees);

async function check(id: string, env: CheckEnv, runs: Run[], units?: readonly string[]): Promise<CheckResult> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'amiga500');
  const byId = new Map(runs.map((r) => [r.id, r]));
  const items: ItemResult[] = [];
  for (const unit of unitsOfRun(runs.map((r) => r.id), units)) {
    const run = byId.get(unit)!;
    const { rom, disk } = await media(env, run);
    const same = sha256(result(design, run, rom, disk)).startsWith(run.hash);
    items.push({ id: unit, passed: same ? 1 : 0, total: 1, failures: same ? [] : [`the ${run.blits ? 'memory' : 'picture'} differs from vAmiga's`] });
  }
  return { check: id, unit: 'program', items };
}

export const amiga500VAmiga: Check = {
  id: 'amiga500-vamiga',
  machine: 'amiga500',
  divide: { slices: 12, units: async () => agreeing.map((r) => r.id) },
  run(env, units) { return check(this.id, env, agreeing, units); },
};

export const amiga500VAmigaDiffers: Check = {
  id: 'amiga500-vamiga-differs',
  machine: 'amiga500',
  run(env) { return check(this.id, env, differing); },
};
