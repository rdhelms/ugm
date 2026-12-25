// Runs the link dos_pc_instructions (machines/dos-pc/link.ugm) side by side on generated programs, on the compiled
// tier: the PC whose 80486DX runs whole instructions against the clock-level one, which is the ground truth. Each
// program is UGM's own machine code in RAM, reached from a BIOS ROM that holds one jump, with pseudo-random RAM, video
// ROM and hard disk, from a fixed seed. It is a sequence of STEPS steps, each drawn from the list below with
// pseudo-random addresses and values, and each ended by a write to port 80h, the link's corresponding tick; every
// second program first starts the processor's cache. The steps are what programs ask of the board and its cards:
// their registers written and read back; video memory written and read in bytes, words and doublewords, aligned and
// not, and by string instructions, in whatever mode the VGA's registers then give; memory at the borders of the board's
// memory and the I/O channel's; the A20 gate; the timer's, the drive's and the sound card's interrupts, waited for by
// HLT; sectors moved to and from the drive; and sound played and recorded by DMA. A step never keeps a value that
// depends on the instant at which it is read (a counter's count, the beam's place). The unit of the result is the
// program: it passes when the mapped states agree at every write to port 80h.

import { elaborateLink } from '../src/elaborate.ts';
import { LinkChecker } from '../src/link.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { machineDescription } from './tiers.ts';
import { Asm, mem, word } from './asm86.ts';

const LINK = 'dos_pc_instructions';
const PROGRAMS = 16;
const STEPS = 250;
const BUDGET = 40_000_000; // the most ticks of either machine between two writes to port 80h

const CODE = 0x10000; // where the program is, and the segment and offset it begins at
const CODE_SEGMENT = 0x1000;
const HANDLER = 0x0600; // the interrupts' handler, at 0000:0600h
const COUNT = 0x05F0; // the word that it counts interrupts in
const COUNTER = mem('', COUNT, 'ss'); // SS is 0
const STACK = 0x7000;
const SECTORS = 500; // the drive's first sectors, whose contents are pseudo-random and which the steps use
const DATA = [0x3000, 0x4000, 0x5000]; // the segments of RAM that the steps use, 64 KiB each

// Pseudo-random values: xorshift32, the same sequence on every host.
class Draw {
  private x: number;
  constructor(seed: number) { this.x = seed >>> 0 || 1; }
  bits(): number {
    let x = this.x;
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return (this.x = x);
  }
  below(n: number): number { return Math.floor(this.bits() / 2 ** 32 * n); }
  byte(): number { return this.below(256); }
  word(): number { return this.below(65536); }
  of<T>(list: readonly T[]): T { return list[this.below(list.length)]; }
}

type Step = (a: Asm, r: Draw, id: string) => void;

const out = (a: Asm, port: number, v: number): void => {
  a.mov('al', v);
  if (port < 0x100) a.out(port, 'al');
  else a.mov('dx', port).out('dx', 'al');
};
const read = (a: Asm, port: number): void => {
  if (port < 0x100) a.in('al', port);
  else a.mov('dx', port).in('al', 'dx');
};
// Adds what a step read (AL, AX or EAX) to EBX, which the link compares.
const keep = (a: Asm): void => { a.db(0x66, 0x01, 0xC3, 0x66, 0xC1, 0xC3, 0x05); }; // ADD EBX, EAX; ROL EBX, 5
const zeroHigh = (a: Asm): void => { a.db(0x66, 0x0F, 0xB6, 0xC0); }; // MOVZX EAX, AL

// An access of 1, 2 or 4 bytes, read or write, at segment:offset (ES and DI).
const access = (a: Asm, r: Draw, segment: number, offset: number): void => {
  a.mov('ax', segment).mov('es', 'ax').mov('di', offset);
  const size = r.of([1, 2, 4]);
  const write = r.below(2) === 0;
  const op = write ? 0x88 : 0x8A; // MOV r/m, r and MOV r, r/m; bit 0 set: words
  if (write) a.db(0x66, 0xB8).dw(r.word()).dw(r.word()); // MOV EAX, imm32
  else a.db(0x66, 0x31, 0xC0); // XOR EAX, EAX
  a.es();
  if (size === 1) a.db(op, 0x05);
  else if (size === 2) a.db(op | 1, 0x05);
  else a.db(0x66, op | 1, 0x05);
  if (!write) keep(a);
};

// Waits, halted, until the handler has counted one more interrupt than BP held; AX and the flags are then set again.
const wait = (a: Asm, id: string): void => {
  a.label(`${id}w`).sti().db(0xF4).cli(); // HLT, with interrupts taken only from the instruction after STI
  a.mov('ax', COUNTER).cmp('ax', 'bp').j('je', `${id}w`).db(0x31, 0xC0); // XOR AX, AX
};
const counted = (a: Asm): void => { a.mov('bp', COUNTER); };

// Waits until the drive is not busy and, with `data`, asks for a transfer of data.
const drive = (a: Asm, id: string, data: boolean): void => {
  a.mov('dx', 0x1F7).label(id).in('al', 'dx').test('al', 0x80).j('jnz', id);
  if (data) a.test('al', 0x08).j('jz', id);
};

const vgaRegister = (a: Asm, r: Draw, index: number, i: number, v: number): void => {
  out(a, index, i);
  out(a, index + 1, v);
  read(a, index + 1);
  zeroHigh(a);
  keep(a);
};

// The interrupt controllers set up, which forgets the requests made so far, with every line masked.
const controllers = (a: Asm): void => {
  for (const [port, vector, wiring] of [[0x20, 0x08, 0x04], [0xA0, 0x70, 0x02]]) {
    out(a, port, 0x11);
    for (const v of [vector, wiring, 0x01, 0xFF]) out(a, port + 1, v);
  }
};

const STEP: Step[] = [
  // The interrupt controllers: set up anew, their masks written and read, and the interrupts in service read.
  (a, r) => {
    controllers(a);
    for (const port of [0x20, 0xA0]) {
      out(a, port + 1, r.byte());
      read(a, port + 1);
      zeroHigh(a);
      keep(a);
      out(a, port, 0x0B);
      read(a, port);
      zeroHigh(a);
      keep(a);
      out(a, port + 1, 0xFF);
    }
  },
  // The DMA controllers' addresses, counts and modes, and the page registers, written and read back; every channel masked.
  (a, r) => {
    const second = r.below(2);
    const base = second ? 0xC0 : 0x00;
    const at = (n: number): number => base + n * (second ? 2 : 1);
    const channel = r.below(4);
    out(a, at(15), 0x0F);
    out(a, at(12), 0);
    for (const reg of [channel * 2, channel * 2 + 1]) {
      out(a, at(reg), r.byte());
      out(a, at(reg), r.byte());
      for (let k = 0; k < 2; k++) { read(a, at(reg)); zeroHigh(a); keep(a); }
    }
    out(a, at(11), (r.byte() & 0x3C) | channel);
    const page = r.of([0x81, 0x82, 0x83, 0x87, 0x89, 0x8A, 0x8B, 0x8F]);
    out(a, page, r.byte());
    read(a, page);
    zeroHigh(a);
    keep(a);
  },
  // The timer's counters 0 and 2: a mode and a count.
  (a, r) => {
    const counter = r.of([0, 2]);
    out(a, 0x43, counter << 6 | 0x30 | r.of([0, 2, 3]) << 1 | r.below(2));
    out(a, 0x40 + counter, r.byte());
    out(a, 0x40 + counter, r.byte());
  },
  // Port B: its bits that hold what is written.
  (a, r) => {
    out(a, 0x61, r.byte());
    read(a, 0x61);
    a.and('al', 0x0F);
    zeroHigh(a);
    keep(a);
  },
  // The setup memory's bytes, written and read back.
  (a, r) => {
    out(a, 0x70, 0x10 + r.below(48));
    out(a, 0x71, r.byte());
    read(a, 0x71);
    zeroHigh(a);
    keep(a);
  },
  // The A20 gate through port 92h: a word written at 1 MiB plus an offset with the gate closed or open, and read, with
  // the gate open, there and at the offset.
  (a, r) => {
    const offset = 0x8000 + r.below(0x7FE0);
    out(a, 0x92, r.of([0x00, 0x02]));
    a.mov('ax', 0xFFFF).mov('es', 'ax').mov('ax', r.word()).mov(mem('', offset + 0x10, 'es'), 'ax');
    out(a, 0x92, 0x02);
    a.db(0x66, 0x31, 0xC0).mov('ax', mem('', offset + 0x10, 'es')); // XOR EAX, EAX
    keep(a);
    a.mov('cx', 0).mov('es', 'cx').mov('ax', mem('', offset, 'es'));
    keep(a);
  },
  // The VGA's registers: the sequencer's, the graphics controller's and the CRT controller's.
  (a, r) => {
    vgaRegister(a, r, 0x3C4, r.below(5), r.byte() | 0x03);
    vgaRegister(a, r, 0x3CE, r.below(9), r.byte());
    vgaRegister(a, r, 0x3D4, 8 + r.below(17), r.byte() & 0x7F);
  },
  // The VGA's memory maps: chain 4 or planes, a window, and a write mode, so that video memory is reached in each.
  (a, r) => {
    vgaRegister(a, r, 0x3C4, 2, 0x0F);
    vgaRegister(a, r, 0x3C4, 4, r.of([0x0E, 0x06, 0x02]));
    vgaRegister(a, r, 0x3CE, 5, r.of([0x40, 0x00, 0x01, 0x02, 0x03, 0x08, 0x10]));
    vgaRegister(a, r, 0x3CE, 6, r.below(4) << 2 | 1);
    vgaRegister(a, r, 0x3CE, 8, r.of([0xFF, r.byte()]));
  },
  // The attribute controller, its index and data by one port, and the DAC's entries.
  (a, r) => {
    read(a, 0x3DA);
    out(a, 0x3C0, r.below(21) | 0x20);
    out(a, 0x3C0, r.byte());
    read(a, 0x3C1);
    zeroHigh(a);
    keep(a);
    out(a, 0x3C8, r.byte());
    a.mov('dx', 0x3C9);
    for (let k = 0; k < 6; k++) a.mov('al', r.byte()).out('dx', 'al');
    out(a, 0x3C7, r.byte());
    a.mov('dx', 0x3C9);
    for (let k = 0; k < 4; k++) { a.in('al', 'dx'); zeroHigh(a); keep(a); }
  },
  // Accesses to video memory, four times as likely as each other step but the next.
  ...Array.from({ length: 4 }, (): Step => (a, r) => {
    for (let k = 0; k < 8; k++) access(a, r, r.of([0xA000, 0xB000, 0xB800]), r.word() & 0x7FFF);
  }),
  // Accesses at the borders between the board's memory and the channel's, and in the video ROM and the BIOS.
  ...Array.from({ length: 2 }, (): Step => (a, r) => {
    for (let k = 0; k < 6; k++) {
      const [segment, offset] = r.of([[0x9000, 0xFFFC], [0xE000, 0xFFFC], [0xC000, 0x0000], [0xF000, 0x0100], [0xA000, 0xFFF0]]);
      access(a, r, segment, Math.min(offset + r.below(8), 0xFFFC));
    }
  }),
  // A string instruction between RAM and video memory, either way, or a fill of video memory.
  ...Array.from({ length: 2 }, (): Step => (a, r) => {
    const ram = r.of(DATA);
    const video = r.of([0xA000, 0xB800]);
    const kind = r.below(3);
    const width = r.of([1, 2, 4]);
    a.mov('ax', kind === 1 ? video : ram).mov('ds', 'ax').mov('ax', kind === 1 ? ram : video).mov('es', 'ax');
    a.mov('si', r.word() & 0x3FFF).mov('di', r.word() & 0x3FFF).mov('cx', 1 + r.below(60)).mov('ax', r.word()).cld();
    if (width === 4) a.db(0x66);
    a.rep();
    if (kind === 2) a.db(width === 1 ? 0xAA : 0xAB);
    else a.db(width === 1 ? 0xA4 : 0xA5);
    a.db(0x31, 0xC0); // XOR AX, AX
  }),
  // Memory moved within RAM.
  (a, r) => {
    a.mov('ax', r.of(DATA)).mov('ds', 'ax').mov('ax', r.of(DATA)).mov('es', 'ax');
    a.mov('si', r.word() & 0x7FFF).mov('di', r.word() & 0x7FFF).mov('cx', 1 + r.below(200)).cld().rep();
    if (r.below(2)) a.movsb();
    else a.movsw();
    for (let k = 0; k < 4; k++) access(a, r, r.of(DATA), r.word() & 0xFFF0);
  },
  // One interrupt of the timer's counter 0 (mode 0), waited for.
  (a, r, id) => {
    counted(a);
    out(a, 0x43, 0x30);
    controllers(a);
    out(a, 0x21, 0xFE);
    out(a, 0x40, r.byte());
    out(a, 0x40, r.below(4));
    wait(a, id);
    out(a, 0x21, 0xFF);
  },
  // A sector read from the drive, its interrupt waited for, and written to another place on it.
  (a, r, id) => {
    const command = (sector: number, c: number): void => {
      a.mov('dx', 0x1F2);
      for (const v of [1, sector & 0xFF, sector >> 8 & 0xFF, sector >> 16, 0xE0, c]) a.mov('al', v).out('dx', 'al').inc('dx');
    };
    counted(a);
    out(a, 0x3F6, 0x08);
    controllers(a);
    command(r.below(SECTORS), 0x20);
    out(a, 0x21, 0xFB);
    out(a, 0xA1, 0xBF);
    wait(a, `${id}a`);
    out(a, 0xA1, 0xFF);
    out(a, 0x21, 0xFF);
    drive(a, `${id}b`, true);
    a.mov('ax', r.of(DATA)).mov('es', 'ax').mov('ds', 'ax').mov('di', r.word() & 0x7FFE).mov('dx', 0x1F0).cld();
    if (r.below(2)) a.mov('cx', 256).rep().db(0x6D); // REP INSW
    else a.mov('cx', 128).db(0x66).rep().db(0x6D); // REP INSD
    drive(a, `${id}c`, false);
    out(a, 0x3F6, 0x0A);
    command(r.below(SECTORS), 0x30);
    drive(a, `${id}d`, true);
    a.mov('si', r.word() & 0x7FFE).mov('cx', 256).mov('dx', 0x1F0).cld().rep().db(0x6F); // REP OUTSW
    drive(a, `${id}e`, false);
  },
  // The sound card's mixer, and its DSP reset and asked for its version.
  (a, r, id) => {
    vgaRegister(a, r, 0x224, r.of([0x04, 0x0A, 0x22, 0x26, 0x30, 0x34, 0x3C, 0x44]), r.byte());
    out(a, 0x226, 1);
    a.mov('cx', 200).label(`${id}h`).db(0xEC).j('loop', `${id}h`); // IN AL, DX, 200 times
    out(a, 0x226, 0);
    a.mov('dx', 0x22E).label(`${id}r`).in('al', 'dx').test('al', 0x80).j('jz', `${id}r`);
    read(a, 0x22A);
    zeroHigh(a);
    keep(a);
    out(a, 0x22C, 0xE1);
    for (let k = 0; k < 2; k++) { read(a, 0x22A); zeroHigh(a); keep(a); }
  },
  // Samples of 8 or 16 bits played from RAM, or recorded to it, by DMA, and the interrupt that ends them waited for.
  (a, r, id) => {
    const wide = r.below(2) === 1;
    const record = r.below(2) === 1;
    const samples = 1 + r.below(40);
    const segment = r.of(DATA);
    const offset = r.word() & 0x7FFE;
    const at = (n: number): number => (wide ? 0xC0 + n * 2 : n);
    const address = segment * 16 + offset;
    const place = wide ? address >> 1 & 0xFFFF : address & 0xFFFF;
    counted(a);
    controllers(a);
    out(a, at(15), 0x0F);
    out(a, at(12), 0);
    out(a, at(11), (record ? 0x44 : 0x48) | 1); // a single transfer, to memory or from it, channel 1 or 5
    out(a, at(2), place & 0xFF);
    out(a, at(2), place >> 8);
    out(a, at(3), samples - 1);
    out(a, at(3), 0);
    out(a, wide ? 0x8B : 0x83, address >> 16);
    out(a, 0xD6, 0xC0); // the second controller's channel 0, by which the first asks for the bus: in cascade, unmasked
    out(a, 0xD4, 0);
    out(a, at(10), 1);
    out(a, 0x224, 0x80);
    out(a, 0x225, 0x02);
    out(a, 0x224, 0x81);
    out(a, 0x225, 0x22);
    a.mov('dx', 0x22C);
    const rate = 20000 + r.below(25000);
    for (const v of [record ? 0x42 : 0x41, rate >> 8, rate & 0xFF, (wide ? 0xB0 : 0xC0) | (record ? 0x08 : 0), r.of([0x00, 0x10]), samples - 1, 0]) a.mov('al', v).out('dx', 'al');
    out(a, 0x21, 0xDF);
    wait(a, id);
    out(a, 0x21, 0xFF);
    read(a, wide ? 0x22F : 0x22E);
    a.db(0x31, 0xC0); // XOR AX, AX
  },
];

// The program of `steps` steps, whose code begins at CODE, and the handler of its interrupts.
function program(r: Draw, steps: number, cache: boolean): Uint8Array {
  const a = new Asm(0);
  a.cli().db(0x31, 0xC0).mov('ss', 'ax').mov('sp', STACK);
  if (cache) a.db(0x0F, 0x09, 0x0F, 0x20, 0xC0, 0x66, 0x25, 0xFF, 0xFF, 0xFF, 0x9F, 0x0F, 0x22, 0xC0); // WBINVD; CR0's CD and NW clear
  const step = (f: Step, id: string): void => {
    f(a, r, id);
    a.out(0x80, 'al');
  };
  for (let k = 0; k < steps; k++) step(r.of(STEP), `s${k}`);
  a.label('end').db(0xF4).jmp('end');
  return a.build();
}

function handler(): Uint8Array {
  const a = new Asm(HANDLER);
  a.push('ax').mov('al', 0x20).out(0x20, 'al').out(0xA0, 'al').inc(word(COUNTER)).pop('ax').iret();
  return a.build();
}

export const dosPcLink: Check = {
  id: 'dos-pc-link-instructions',
  machine: 'dos-pc',
  async run(env: CheckEnv): Promise<CheckResult> {
    const { sources } = await machineDescription(env, 'dos-pc');
    const link = elaborateLink(sources, LINK);
    const items: ItemResult[] = [];
    for (let k = 0; k < PROGRAMS; k++) {
      const r = new Draw(0xD05_0000 + k);
      const machines = [compiled(link.lower), compiled(link.higher)];
      const all = (path: string, at: number, bytes: ArrayLike<number>): void => {
        for (const m of machines) {
          const slot = m.memSlot(path);
          for (let i = 0; i < bytes.length; i++) m.setMemValue(slot, at + i, BigInt(bytes[i]));
        }
      };
      const random = (n: number, width = 8): number[] => Array.from({ length: n }, () => r.below(2 ** width));
      all('board.ram', 0, random(0x60000));
      for (let v = 0; v < 256; v++) all('board.ram', v * 4, [HANDLER & 0xFF, HANDLER >> 8, 0, 0]);
      all('board.ram', HANDLER, handler());
      all('board.ram', COUNT, [0, 0]);
      const code = program(r, STEPS, k % 2 === 1);
      if (code.length > 0x10000) throw new Error('the program does not fit in its segment');
      all('board.ram', CODE, code);
      all('board.bios', 0xFFF0, [0xEA, 0, 0, CODE_SEGMENT & 0xFF, CODE_SEGMENT >> 8]);
      all('card.rom', 0, random(0x8000));
      // A record of each of those sectors, as if the machine had written it (machines/ata, `written`).
      all('disk_card.disk.written', 0, Array.from({ length: SECTORS }, (_, n) => [n, 0, ...random(256, 16)]).flat());
      for (const m of machines) m.setReg('disk_card.disk.used', BigInt(SECTORS * 258));
      const run = new LinkChecker(link, machines[0], machines[1]).run(STEPS, BUDGET);
      const failures: string[] = [];
      if (run.divergence) {
        const d = run.divergence;
        const diffs = d.differences.slice(0, 8).map((x) => `${x.path}${x.index === null ? '' : `[${x.index}]`}: higher ${x.higher}, mapped from lower ${x.mapped}`);
        failures.push(`at write ${d.point} to port 80h (lower tick ${d.lowerTick}, higher tick ${d.higherTick}): ${d.reason}${diffs.length ? `; ${diffs.join('; ')}` : ''}`);
      } else if (run.points !== STEPS) failures.push(`the run ended after ${run.points} writes to port 80h: ${run.ended}`);
      items.push({ id: `program ${k}`, passed: run.points, total: STEPS, failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};
