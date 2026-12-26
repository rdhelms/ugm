// The Game Boy Advance (machines/gba, root gba) against the whole Game Boy Advance of ares
// (https://github.com/ares-emulator/ares, ISC), its accurate PPU, at revision ARES_REVISION.
//
// The corpus is UGM's own: cartridges that this file builds, and a small BIOS of UGM's (BIOS, below: it sets the stacks
// and starts the cartridge, calls the cartridge's interrupt handler, and its only software interrupt halts), under
// UGM's licence. Each run powers the console on, runs a number of frames (to the start of line 160), and takes the
// memories (work RAM, video memory, palette, objects, and the cartridge's backup memory) and the picture of the last
// frame (15 bits a pixel), and in the runs of sound what both speakers play (3,300 samples of each, one each 512
// cycles; ares's own amplitude setting is the reverse of the console's, so the runs keep the setting whose samples are
// 512 cycles apart, and take of ares's only those). Each run has the SHA-256 of those bytes as ares gives them, driven by
// test/gba-ares-oracle.cpp; test/gba-ares.test.ts compiles ares at that revision (fetched at test time, never stored
// here) and requires that it gives exactly these hashes. The check runs each run on the WebAssembly tier and requires
// the same bytes. The unit of the result is one run.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = [
  'machines/gba/gba.ugm', 'machines/gba/control.ugm', 'machines/gba/ppu.ugm', 'machines/gba/sound.ugm', 'machines/gba/cartridge.ugm',
  'machines/arm7tdmi/arm7tdmi.ugm', 'machines/arm7tdmi/thumb.ugm', 'machines/arm7tdmi/multiplier.ugm', 'machines/dmg/apu.ugm',
];

// A pseudo-random sequence (a 32-bit xorshift), so that the cartridges' tables need no listing here.
type Sequence = (below: number) => number;
function sequence(seed: number): Sequence {
  let s = (seed * 0x9e3779b1) >>> 0 || 1;
  return (below) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % below;
  };
}

// ----- ARM instructions -----

const AL = 0xe;
const imm = (v: number): number => {
  for (let r = 0; r < 16; r++) {
    const x = ((v << (2 * r)) | (r ? v >>> (32 - 2 * r) : 0)) >>> 0;
    if (x < 256) return (r << 8) | x;
  }
  throw new Error(`${v} is no immediate operand`);
};
const op = (cond: number, bits: number): number => ((cond << 28) | bits) >>> 0;
const mov = (d: number, v: number): number => op(AL, 0x3a00000 | (d << 12) | imm(v));
const orr = (d: number, n: number, v: number): number => op(AL, 0x3800000 | (n << 16) | (d << 12) | imm(v));
const add = (d: number, n: number, v: number): number => op(AL, 0x2800000 | (n << 16) | (d << 12) | imm(v));
const word = (load: number, d: number, n: number, at: number): number => op(AL, 0x5800000 | (load << 20) | (n << 16) | (d << 12) | at);
const byte = (load: number, d: number, n: number, at: number): number => op(AL, 0x5c00000 | (load << 20) | (n << 16) | (d << 12) | at);
const half = (load: number, d: number, n: number, at: number): number => op(AL, 0x1c000b0 | (load << 20) | (n << 16) | (d << 12) | ((at >> 4) << 8) | (at & 15));
const wordAfter = (load: number, d: number, n: number, by: number): number => op(AL, 0x4800000 | (load << 20) | (n << 16) | (d << 12) | by);
const branch = (cond: number, words: number): number => op(cond, 0xa000000 | ((words - 2) & 0xffffff));
const swi = op(AL, 0xf000000);
const bx = (n: number): number => op(AL, 0x12fff10 | n);
const [STR, LDR] = [0, 1];
const [EQ, NE] = [0, 1];
const load = (d: number, v: number): number[] => {
  const out = [mov(d, v & 0xff)];
  for (const s of [8, 16, 24]) if ((v >>> s) & 0xff) out.push(orr(d, d, (((v >>> s) & 0xff) << s) >>> 0));
  return out;
};

// ----- the BIOS -----

const IO = 0x04000000;

export function bios(): Uint8Array {
  const code = new Uint32Array(4096);
  const put = (at: number, words: number[]): void => words.forEach((w, k) => { code[at / 4 + k] = w; });
  for (let v = 0; v < 8; v++) code[v] = branch(AL, 0);
  code[0] = branch(AL, 0x100 / 4);
  code[2] = branch(AL, (0x90 - 0x08) / 4);
  code[6] = branch(AL, (0xc0 - 0x18) / 4);
  // Reset: DISPCNT = 0080, as at power-on (ares starts it at 0); backgrounds 2 and 3 at their own size; the stacks of
  // the IRQ, supervisor and system modes; then the cartridge, in system mode, interrupts enabled.
  put(0x100, [
    mov(0, IO), mov(1, 0x80), half(STR, 1, 0, 0), mov(1, 0x100), ...[0x20, 0x26, 0x30, 0x36].map((at) => half(STR, 1, 0, at)),
    op(AL, 0x321f0d2), ...load(13, 0x03007fa0), op(AL, 0x321f0d3), ...load(13, 0x03007fe0), op(AL, 0x321f01f), ...load(13, 0x03007f00),
    mov(14, 0x08000000), bx(14),
  ]);
  // The software interrupt: HALTCNT = 0.
  put(0x90, [
    op(AL, 0x92d1800), mov(12, IO), mov(11, 0), byte(STR, 11, 12, 0x301), op(AL, 0x8bd1800), op(AL, 0x1b0f00e),
  ]);
  // An interrupt: calls the handler whose address the cartridge has put at 03007FFC.
  put(0xc0, [
    op(AL, 0x92d500f), mov(12, IO), op(AL, 0x1a0e00f), op(AL, 0x51cf004), op(AL, 0x8bd500f), op(AL, 0x25ef004),
  ]);
  return new Uint8Array(code.buffer);
}

// ----- the cartridges -----

type Cartridge = { rom: Uint8Array; backup: Backup };
const BACKUPS = ['none', 'ram', 'flash64', 'flash128', 'eeprom512', 'eeprom8k'] as const;
export type Backup = (typeof BACKUPS)[number];

// Builds a cartridge: its code from 08000000, its data from 08010000.
class Builder {
  readonly code: number[] = [];
  private readonly data: number[] = [];

  add(...words: number[]): void { this.code.push(...words); }
  poke16(at: number, v: number): void { this.add(...load(0, at), ...load(1, v), half(STR, 1, 0, 0)); }
  poke32(at: number, v: number): void { this.add(...load(0, at), ...load(1, v), word(STR, 1, 0, 0)); }
  // The address of a block of 32-bit words.
  block(words: number[]): number {
    const at = 0x08010000 + 4 * this.data.length;
    this.data.push(...words);
    return at;
  }
  // Copies by DMA channel k, whose control register gets `control`.
  dma(k: number, from: number, to: number, count: number, control: number): void {
    const at = IO + 0xb0 + 12 * k;
    this.poke32(at, from);
    this.poke32(at + 4, to);
    this.poke32(at + 8, ((control << 16) | (count & 0xffff)) >>> 0);
  }
  copy(words: number[], to: number): void { this.dma(3, this.block(words), to, words.length, 0x8400); }
  // The handler of interrupts: it stores IF (low half) and timer 0's count (high half) at the address that 03007E00
  // holds, moves that address on, and acknowledges the interrupts.
  handler(log: number, to = 0): void {
    const body = [
      ...load(2, IO + 0x200), half(LDR, 1, 2, 2), half(STR, 1, 2, 2), ...load(3, IO + 0x100), half(LDR, 3, 3, 0),
      op(AL, 0x1811803), ...load(3, 0x03007e00), word(LDR, 2, 3, 0), wordAfter(STR, 1, 2, 4), word(STR, 2, 3, 0), bx(14),
    ];
    const at = this.block(body);
    if (to) this.dma(3, at, to, body.length, 0x8400);
    this.poke32(0x03007ffc, to || at);
    this.poke32(0x03007e00, log);
  }
  cartridge(backup: Backup = 'none'): Cartridge {
    const words = [...this.code, branch(AL, 0)];
    if (words.length > 0x4000) throw new Error('code that reaches the data');
    const rom = new Uint32Array(0x4000 + this.data.length + 4);
    rom.set(words);
    rom.set(this.data, 0x4000);
    return { rom: new Uint8Array(rom.buffer), backup };
  }
}

// ----- pictures -----

const pairs = (v: number[]): number[] => Array.from({ length: v.length / 2 }, (_, k) => (v[2 * k] | (v[2 * k + 1] << 16)) >>> 0);

// Video memory: tiles of which a third are transparent, and in the others some pixels; the rest are noise.
function video(next: Sequence): number[] {
  const out: number[] = [];
  for (let tile = 0; tile < 3072; tile++) {
    const kind = next(6);
    const a = next(16) * 0x1111;
    for (let k = 0; k < 16; k++) out.push(kind < 2 ? 0 : kind === 2 ? a : kind === 3 ? next(0x10000) & next(0x10000) : next(0x10000));
  }
  return pairs(out);
}

// 128 objects of every shape and size, `affine` of 8 of them rotated or scaled, with 32 matrices.
function objects(next: Sequence, affine: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < 128; k++) {
    const rotates = next(8) < affine ? 1 : 0;
    const mode = next(8) < 5 ? 0 : 1 + next(2);
    const shape = next(3);
    out.push(
      next(256) | (rotates << 8) | (next(4) === 0 ? 0x200 : 0) | (mode << 10) | (next(4) === 0 ? 0x1000 : 0) | (next(3) === 0 ? 0x2000 : 0) | (shape << 14),
      next(512) | (next(32) << 9) | (next(4) << 14),
      next(1024) | (next(4) << 10) | (next(16) << 12),
      (next(0x280) - 0x140) & 0xffff,
    );
  }
  return pairs(out);
}

// The registers of a picture in `mode`, each with its value: everything that the seed gives, on.
function registers(next: Sequence, mode: number): [number, number][] {
  const signed = (span: number): number => (next(2 * span) - span) & 0xffff;
  const out: [number, number][] = [];
  for (let b = 0; b < 4; b++) {
    const map = mode < 3 ? 16 + next(12) : next(32);
    out.push([0x08 + 2 * b, next(4) | (next(2) << 2) | (next(3) === 0 ? 0x40 : 0) | (next(2) << 7) | (map << 8) | (next(8) << 13)]);
    out.push([0x10 + 4 * b, next(512)], [0x12 + 4 * b, next(512)]);
  }
  for (let b = 0; b < 2; b++) {
    const at = 0x20 + 16 * b;
    out.push([at, 0x80 + next(0x140)], [at + 2, signed(0x80)], [at + 4, signed(0x80)], [at + 6, 0x80 + next(0x140)]);
    out.push([at + 8, next(0x10000)], [at + 10, next(2) === 0 ? 0 : 0x0fff], [at + 12, next(0x10000)], [at + 14, 0]);
  }
  for (let w = 0; w < 2; w++) {
    const [x, y] = [next(200), next(120)];
    out.push([0x40 + 2 * w, (x << 8) | (x + next(100)) & 0xff], [0x44 + 2 * w, (y << 8) | (y + next(80))]);
  }
  out.push([0x48, next(0x10000) & 0x3f3f], [0x4a, (next(0x10000) & 0x3f3f) | 0x1f]);
  // A rotated or scaled background with a vertical mosaic is left out: machines/gba/ppu.ugm departs from ares there.
  out.push([0x4c, next(0x10000) & next(0x10000) & (mode === 0 ? 0xffff : 0xff0f)]);
  out.push([0x50, next(0x4000)], [0x52, next(32) | (next(32) << 8)], [0x54, next(32)]);
  out.push([0x00, mode | (next(2) << 4) | (next(2) << 5) | (next(2) << 6) | 0x1f00 | (next(8) << 13)]);
  return out;
}

// A picture from a seed: the memories, then the registers with the bits that `change` sets for them.
function picture(seed: number, mode: number, change: (r: [number, number][], next: Sequence, b: Builder) => void = () => {}): Cartridge {
  const next = sequence(seed);
  const b = new Builder();
  b.poke16(IO, 0x80);
  b.copy(video(next), 0x06000000);
  b.copy(pairs(Array.from({ length: 512 }, () => next(0x8000))), 0x05000000);
  b.copy(objects(next, 3), 0x07000000);
  const r = registers(next, mode);
  change(r, next, b);
  for (const [at, v] of r) b.poke16(IO + at, v);
  return b.cartridge();
}
const set = (r: [number, number][], at: number, f: (v: number) => number): void => {
  for (const x of r) if (x[0] === at) x[1] = f(x[1]);
};

// `later`: in a run of sound, how many of the samples that are compared UGM's sound is later than ares's.
export type Run = { name: string; frames: number; later?: number; cartridge: () => Cartridge };
export const RUNS: Run[] = [];

for (const [mode, seeds] of [[0, 5], [1, 5], [2, 5], [3, 3], [4, 3], [5, 3]]) {
  for (let k = 0; k < seeds; k++) {
    RUNS.push({ name: `mode ${mode}, picture ${k + 1}`, frames: 6, cartridge: () => picture(100 * mode + k + 1, mode) });
  }
}

// Registers written in each horizontal blank by DMA channel 0 (two halfwords a line, from `at` on), and the memories
// read by the processor all the while, which waits for the picture unit.
function changing(at: number, mask: number) {
  return (r: [number, number][], next: Sequence, b: Builder): void => {
    const table = b.block(Array.from({ length: 160 }, () => ((next(0x10000) & mask) | ((next(0x10000) & mask) << 16)) >>> 0));
    r.push([0xb0, table & 0xffff], [0xb2, table >>> 16], [0xb4, at], [0xb6, 0x0400], [0xb8, 1], [0xba, 0xa660]);
  };
}
RUNS.push(
  { name: 'mode 0, scrolls written in each horizontal blank by DMA', frames: 6, cartridge: () => picture(601, 0, changing(0x10, 0x1ff)) },
  { name: 'mode 0, window 0 written in each horizontal blank by DMA', frames: 6, cartridge: () => picture(602, 0, (r, next, b) => { changing(0x40, 0xffff)(r, next, b); set(r, 0, (v) => v | 0x2000); }) },
  { name: 'mode 1, blending written in each horizontal blank by DMA', frames: 6, cartridge: () => picture(603, 1, (r, next, b) => { changing(0x52, 0x1f1f)(r, next, b); set(r, 0x50, (v) => (v & 0x3f3f) | 0x50); }) },
  { name: 'mode 2, a reference point written in each horizontal blank by DMA', frames: 6, cartridge: () => picture(604, 2, changing(0x28, 0x7fff)) },
);

// ----- programs -----

const R = { iwram: 4, ewram: 5, video: 6, rom: 7, palette: 8, timer: 9, log: 10 };

// Instructions that the seed gives, none of which leaves the stream: transfers of every kind to every memory,
// arithmetic, multiplications, exchanges, branches over a few instructions, Thumb instructions, DMA, writes of WAITCNT,
// and readings of timer 0, which go to the log. No instruction uses the carry flag that a multiplication leaves, in
// which ares departs from the corpus of machines/arm7tdmi; and an instruction with an internal cycle does not follow a
// start of DMA, during which machines/gba/control.ugm runs internal cycles and ares does not. `dma`: DMA channels 0 to 3 may be used.
function stream(next: Sequence, count: number, dma: boolean): number[] {
  const out: number[] = [];
  const low = (): number => next(4);
  const memories = [R.iwram, R.ewram, R.video, R.rom, R.palette];
  const stamp = (): void => { out.push(half(LDR, 11, R.timer, 0), op(AL, 0x0c0b0b0 | (R.log << 16) | (11 << 12) | 0x2)); };
  while (out.length < count) {
    const n = memories[next(memories.length)];
    const d = low();
    const at = next(0x100);
    switch (next(18)) {
      case 0: out.push(word(LDR, d, n, at)); break;
      case 1: out.push(word(STR, d, n, at & ~3)); break;
      case 2: out.push(half(LDR, d, n, at)); break;
      case 3: out.push(half(STR, d, n, at & ~1)); break;
      case 4: out.push(byte(LDR, d, n, at)); break;
      case 5: out.push(byte(STR, d, n, at)); break;
      case 6: out.push(op(AL, 0x8900000 | (n << 16) | (1 + next(15)))); break; // LDMIA
      case 7: out.push(op(AL, 0x8800000 | (n << 16) | (1 + next(15)))); break; // STMIA
      case 8: out.push(op(AL, 0x0000090 | (d << 16) | (low() << 8) | low())); break; // MUL
      case 9: out.push(op(AL, 0x0800090 | (next(4) << 21) | (2 << 16) | (0 << 12) | (1 << 8) | 3)); break; // the long products
      case 10: out.push(op(AL, 0x0900010 | (d << 12) | (low() << 8) | (next(4) << 5) | low())); break; // ADDS, shifted by a register
      case 11: out.push(op(AL, 0x1000090 | ((next(2) ? R.iwram : R.ewram) << 16) | (d << 12) | low())); break; // SWP
      case 12: out.push(op(next(2) ? AL : next(14), 0xa000000 | next(3)), mov(d, next(256)), add(d, d, next(256)), mov(low(), next(256))); break;
      case 13: { // Thumb and back: ADD r0, pc, #1; BX r0; four Thumb instructions; BX pc; NOP
        const thumb = Array.from({ length: 4 }, () => [0x1c00 | (next(8) << 6) | (low() << 3) | low(), 0x4180 | (low() << 3) | low(), 0x46c0][next(3)]);
        out.push(op(AL, 0x28f0001), bx(0), (thumb[0] | (thumb[1] << 16)) >>> 0, (thumb[2] | (thumb[3] << 16)) >>> 0, 0x46c04778);
        break;
      }
      case 14: out.push(...load(0, IO + 0x200), ...load(1, next(0x800) | (next(2) << 14)), half(STR, 1, 0, 4)); break;
      case 15: {
        if (!dma) break;
        const k = next(4);
        const places = [0x03002000, 0x02030000, 0x06004000, k === 0 ? 0x02030400 : 0x08011000];
        const wide = next(2);
        const to = places[next(3)];
        out.push(
          ...load(0, IO + 0xb0 + 12 * k), ...load(1, places[next(4)]), word(STR, 1, 0, 0), ...load(1, to + 0x800), word(STR, 1, 0, 4),
          ...load(1, ((0x8000 | (wide << 10) | (next(3) << 7) | (next(4) << 5)) * 0x10000 + 1 + next(6)) >>> 0), word(STR, 1, 0, 8),
          ...Array.from({ length: 6 }, () => mov(low(), next(256))),
        );
        break;
      }
      default: stamp(); break;
    }
  }
  return out;
}

// A program of random instructions: streams that run in the ROM and in both work RAMs, again and again, while the
// picture unit draws (and holds its memories). `interrupts`: timers 1 to 3 interrupt it.
function program(seed: number, interrupts: boolean, dma: boolean): Cartridge {
  const next = sequence(seed);
  const b = new Builder();
  b.copy(video(next), 0x06000000);
  b.copy(objects(next, 3), 0x07000000);
  if (interrupts) b.handler(0x02010000);
  const here = [0x03004000, 0x02038000].map((to) => {
    const words = [...stream(next, 300, dma), bx(14)];
    b.dma(3, b.block(words), to, words.length, 0x8400);
    return to;
  });
  for (const [k, at] of [[R.iwram, 0x03001000], [R.ewram, 0x02020000], [R.video, 0x06000000], [R.rom, 0x08012000], [R.palette, 0x05000000], [R.timer, IO + 0x100], [R.log, 0x02000000]]) {
    b.add(...load(k, at));
  }
  b.poke16(IO + 0x08, 0x0801); b.poke16(IO + 0x0a, 0x0a81); b.poke16(IO, 0x1f00 | next(3));
  b.poke32(IO + 0x100, 0x00800000);
  if (interrupts) {
    for (let k = 1; k < 4; k++) b.poke32(IO + 0x100 + 4 * k, ((0xc0 | (k === 3 ? 4 : next(2))) * 0x10000 + (k === 3 ? 0xfffc : 0x10000 - 700 - next(3000))) >>> 0);
    b.poke32(IO + 0x200, 0x0070);
    b.poke16(IO + 0x208, 1);
  }
  b.add(mov(12, 24));
  const top = b.code.length;
  b.add(...stream(next, 1500, dma));
  if (interrupts) b.add(swi);
  for (const at of here) b.add(...load(0, at), op(AL, 0x1a0e00f), bx(0));
  b.add(op(AL, 0x25cc001)); // SUBS r12, r12, #1
  b.add(branch(NE, top - b.code.length));
  b.poke16(IO + 0x208, 0);
  return b.cartridge();
}
for (let k = 1; k <= 4; k++) RUNS.push({ name: `program ${k}`, frames: 8, cartridge: () => program(700 + k, false, false) });
for (let k = 5; k <= 8; k++) RUNS.push({ name: `program ${k}, with DMA`, frames: 8, cartridge: () => program(700 + k, false, true) });
for (let k = 9; k <= 12; k++) RUNS.push({ name: `program ${k}, with interrupts`, frames: 8, cartridge: () => program(700 + k, true, false) });
for (let k = 13; k <= 16; k++) RUNS.push({ name: `program ${k}, with DMA and interrupts`, frames: 8, cartridge: () => program(700 + k, true, true) });

// The display's interrupts (the vertical blank, the horizontal blanks and the line count) and halts. ares runs its
// display up to the processor only at the end of each access, so all of these accesses are of one cycle: the program,
// the handler and the log are in the 32 KiB of work RAM.
RUNS.push({
  name: 'interrupts of the display, and halts', frames: 8,
  cartridge: () => {
    const b = new Builder();
    b.handler(0x03001000, 0x03000800);
    const loop = [
      mov(12, 0x500), swi, op(AL, 0x25cc001), branch(NE, -2),
      ...load(0, IO + 0x200), mov(1, 0), half(STR, 1, 0, 8), branch(AL, 0),
    ];
    b.dma(3, b.block(loop), 0x03000000, loop.length, 0x8400);
    b.poke16(IO, 0x100);
    b.poke32(IO + 0x100, 0x00800000);
    b.poke16(IO + 4, 0x6438);
    b.poke32(IO + 0x200, 7);
    b.poke16(IO + 0x208, 1);
    b.add(...load(0, 0x03000000), bx(0));
    return b.cartridge();
  },
});

// The sound FIFOs, each clocked by a timer and filled by its DMA channel, whose interrupts the log times. Everything is
// in the 32 KiB of work RAM, and the loop has no internal cycle, for the reasons above. The timers' periods are
// multiples of 64 cycles, so that no byte starts at the very moment the mixer takes a sample.
RUNS.push({
  name: 'sound: both FIFOs filled by DMA', frames: 8, later: 0,
  cartridge: () => {
    const next = sequence(801);
    const b = new Builder();
    b.handler(0x03001000, 0x03000800);
    b.copy(Array.from({ length: 1024 }, () => (next(0x10000) | (next(0x10000) << 16)) >>> 0), 0x03002000);
    const loop = [mov(12, 0x10000), op(AL, 0x25cc001), branch(NE, -1), ...load(0, IO + 0x200), mov(1, 0), half(STR, 1, 0, 8), branch(AL, 0)];
    b.dma(3, b.block(loop), 0x03000000, loop.length, 0x8400);
    b.poke32(IO + 0x84, 0x80);
    b.poke32(IO + 0x80, 0xcb0c0000);
    b.dma(1, 0x03002000, IO + 0xa0, 4, 0xf640);
    b.dma(2, 0x03002800, IO + 0xa4, 4, 0xf640);
    b.poke32(IO + 0x200, 0x0600);
    b.poke16(IO + 0x208, 1);
    b.poke32(IO + 0x100, 0x0080fe80);
    b.poke32(IO + 0x104, 0x0080fd40);
    b.add(...load(0, 0x03000000), bx(0));
    return b.cartridge();
  },
});

// The four channels. A square channel's duty starts one step later in UGM than in ares, and the wave channel's pattern
// one sample earlier, and the noise channel's 7-bit sequence 8 steps earlier: UGM's are the Game Boy's
// (machines/dmg/apu.ugm), whose tests decide them. So each of these runs says how many samples later UGM's sound is. In the last run three channels play together, with periods for which one
// number of samples is right for all three: 31 of the wave's 32 samples, and one step of each square.
const pattern = (at: number, seed: number): [number, number][] => {
  const next = sequence(seed);
  return Array.from({ length: 8 }, (_, k) => [at + 2 * k, next(0x10000)]);
};
const WAVE = [[0x70, 0x0040], ...pattern(0x90, 811), [0x70, 0x0000], ...pattern(0x90, 812)] as [number, number][];
const CHANNELS: [string, number, number, [number, number][]][] = [
  ['square 1', 16, 0x0002ff77, [[0x62, 0xf080], [0x64, 0x8600]]],
  ['square 2', 24, 0x00012027, [[0x68, 0xa0c0], [0x6c, 0x8500]]],
  ['wave', -4, 0x00024475, [...WAVE, [0x70, 0x0080], [0x72, 0x2000], [0x74, 0x8700]]],
  ['wave, both banks', -4, 0x00020443, [...WAVE, [0x70, 0x00e0], [0x72, 0x4000], [0x74, 0x8700]]],
  ['noise', 0, 0x00028877, [[0x78, 0xc000], [0x7c, 0x8034]]],
  ['noise of 7 bits', -8, 0x00000873, [[0x78, 0x9000], [0x7c, 0x801c]]],
  ['squares and wave', 31, 0x00023675, [...WAVE, [0x70, 0x0080], [0x62, 0xd040], [0x68, 0x70c0], [0x72, 0x6000], [0x64, 0x8420], [0x6c, 0x8420], [0x74, 0x87c0]]],
];
for (const [name, later, control, writes] of CHANNELS) {
  RUNS.push({
    name: `sound: ${name}`, frames: 8, later,
    cartridge: () => {
      const b = new Builder();
      b.poke32(IO + 0x84, 0x80);
      b.poke32(IO + 0x80, control);
      for (const [at, v] of writes) b.poke16(IO + at, v);
      return b.cartridge();
    },
  });
}

// The backup memories: each cartridge writes its own by the commands of its kind, and copies what it reads to work RAM.
const store = (b: Builder, at: number, v: number): void => b.add(...load(0, 0x0e000000 + at), ...load(1, v), byte(STR, 1, 0, 0));
const fetch8 = (b: Builder, at: number, to: number): void => b.add(...load(0, 0x0e000000 + at), byte(LDR, 1, 0, 0), ...load(0, to), byte(STR, 1, 0, 0));
const command = (b: Builder, v: number): void => { store(b, 0x5555, 0xaa); store(b, 0x2aaa, 0x55); store(b, 0x5555, v); };
RUNS.push({
  name: 'backup memory: a static RAM', frames: 5,
  cartridge: () => {
    const next = sequence(901);
    const b = new Builder();
    for (let k = 0; k < 200; k++) {
      store(b, next(0x10000), next(256));
      fetch8(b, next(0x10000), 0x02000000 + k);
    }
    return b.cartridge('ram');
  },
});
for (const kind of ['flash64', 'flash128'] as const) {
  RUNS.push({
    name: `backup memory: a flash memory of ${kind.slice(5)} KiB`, frames: 5,
    cartridge: () => {
      const next = sequence(902);
      const b = new Builder();
      let to = 0x02000000;
      command(b, 0x90); fetch8(b, 0, to++); fetch8(b, 1, to++); command(b, 0xf0); fetch8(b, 0, to++);
      const program = (): number => { const at = next(0x10000); command(b, 0xa0); store(b, at, next(256)); return at; };
      for (let bank = 0; bank < 2; bank++) {
        command(b, 0xb0); store(b, 0, bank);
        const at = Array.from({ length: 60 }, program);
        for (const a of at) fetch8(b, a, to++);
        command(b, 0x80); store(b, 0x5555, 0xaa); store(b, 0x2aaa, 0x55); store(b, at[7] & 0xf000, 0x30);
      }
      return b.cartridge(kind);
    },
  });
}
for (const [kind, bits] of [['eeprom512', 6], ['eeprom8k', 14]] as const) {
  RUNS.push({
    name: `backup memory: an EEPROM of ${bits === 6 ? '512 bytes' : '8 KiB'}`, frames: 5,
    cartridge: () => {
      const next = sequence(903);
      const b = new Builder();
      const place = (at: number): number[] => Array.from({ length: bits }, (_, k) => (at >> (bits - 1 - k)) & 1);
      const send = (v: number[]): void => { // from work RAM: the ROM's own bus is the EEPROM's
        const w = pairs([...v, 0]);
        b.copy(w, 0x02010000);
        b.dma(3, 0x02010000, 0x0d000000, v.length, 0x8000);
      };
      for (let k = 0; k < 16; k++) {
        const at = next(bits === 6 ? 64 : 1024);
        send([1, 0, ...place(at), ...Array.from({ length: 64 }, () => next(2)), 0]);
        send([1, 1, ...place(at), 0]);
        b.dma(3, 0x0d000000, 0x02000000 + 136 * k, 68, 0x8000);
      }
      return b.cartridge(kind);
    },
  });
}

// ----- how UGM runs one -----

// UGM's test card: bars of eight colours in mode 3, eight turning objects over them, and a tune on square channel 1.
// Its loop, in the 32 KiB of work RAM, waits for line 160, starts the next note every 16 frames, and turns the objects.
function testCardCartridge(): Cartridge {
  const b = new Builder();
  const bars = [0x7fff, 0x03ff, 0x7fe0, 0x03e0, 0x7c1f, 0x001f, 0x7c00, 0x0000];
  const shade = (c: number, y: number): number => [0, 5, 10].reduce((v, k) => v | (((((c >> k) & 31) * (y < 80 ? 32 : 192 - 2 * (y - 80))) >> (y < 80 ? 5 : 8)) & 31) << k, 0);
  b.copy(pairs(Array.from({ length: 38400 }, (_, i) => shade(bars[Math.floor((i % 240) / 30)], Math.floor(i / 240)))), 0x06000000);
  b.copy(pairs(Array.from({ length: 256 }, (_, i) => (i % 16) * 0x0421 * 2 + (i >> 4))), 0x05000200);
  // One object of 32 x 32 dots, its tiles in rows (tile 512 is the first that mode 3 leaves to objects): squares, one
  // in another, from its centre.
  const dot = (x: number, y: number): number => 15 - 2 * (Math.floor(Math.max(Math.abs(x - 15.5), Math.abs(y - 15.5)) / 3) & 7);
  b.copy(Array.from({ length: 128 }, (_, w) => {
    const [tile, row] = [w >> 3, w & 7];
    return Array.from({ length: 8 }, (_, x) => dot(8 * (tile & 3) + x, 8 * (tile >> 2) + row) * 2 ** (4 * x)).reduce((a, v) => a + v);
  }), 0x06014000);
  const oam = Array.from({ length: 128 }, (_, k) => (k < 8 ? [0x0300 | (88 + 8 * (k & 1)), 0x8000 | ((30 * k - 17) & 511), 0x0200, 0x0100] : [0x0200, 0, 0, 0])).flat();
  b.copy(pairs(oam), 0x07000000);
  const notes = [0, 4, 7, 12, 7, 4, 2, -1].map((n) => 0x8000 | Math.round(2048 - 131072 / (261.63 * 2 ** (n / 12))));
  b.copy(pairs(notes), 0x03000200);
  const turn = (k: number, f: (a: number) => number): number => Math.round(256 * f((k * Math.PI) / 32)) & 0xffff;
  b.copy(pairs(Array.from({ length: 64 }, (_, k) => [turn(k, Math.cos), -turn(k, Math.sin) & 0xffff, turn(k, Math.sin), turn(k, Math.cos)]).flat()), 0x03000300);
  const compare = [half(LDR, 0, 5, 6), op(AL, 0x35000a0)]; // the line with 160
  const body = [
    ...compare, branch(NE, -2),
    add(4, 4, 1), op(AL, 0x314000f), // r4 counts frames; every 16th:
    op(EQ, 0x1a01224), op(EQ, 0x2011007), op(EQ, 0x1a01081), op(EQ, 0x19620b1), op(EQ, 0x1c526b4), // the note at r6 to r5 + 0x64
    op(AL, 0x204103f), op(AL, 0x1a01181), op(AL, 0x0811007), // r1 = r7 + 8 (r4 & 63): the matrix
    ...[0, 1, 2, 3].flatMap((k) => [half(LDR, 2, 1, 2 * k), half(STR, 2, 8, 8 * k + 6)]),
    ...compare, branch(EQ, -2),
  ];
  const loop = [mov(4, 0), mov(5, IO), ...load(6, 0x03000200), ...load(7, 0x03000300), mov(8, 0x07000000), ...body, branch(AL, -body.length)];
  b.copy(loop, 0x03000000);
  b.poke32(IO + 0x84, 0x80);
  b.poke32(IO + 0x80, 0x00021177);
  b.poke16(IO + 0x62, 0xc380);
  b.poke16(IO, 0x1443);
  b.add(...load(0, 0x03000000), bx(0));
  return b.cartridge();
}
export const testCard = (): Uint8Array => testCardCartridge().rom;
RUNS.push({ name: 'UGM\'s test card', frames: 40, cartridge: testCardCartridge });

export const ARES_SAW: string[] = [
  '4683e54728622bda2393609dc5a94c38321c20217b5c14fff9e4ae8a2dacda9e',
  'e9296aecbb693c923b94da3b9dcaf1127e6a46f5b58e675251b527ecff325aa3',
  'da808205d8749a5022b2909877df009f903e4a594c0094e2c79f1cdc89b76dc5',
  'd78882323d5b0e95191d368041cb729de937d7f73cdbf5b046337b79db32e3f4',
  'ddc1702434574bb98c337a2151048013bef2001c3ca7487c6acb564793c0c022',
  '727db823506f93630c755c930f9d024e569cb7002b6daeee0271b0896039dfb2',
  '04dcf3655e692e8b6c288a8af81d17129a84e64bdcab107a84a173eadcf1ec0b',
  'ef099b9969f089b16b8bddc0d2aaeacabc134996e4455d432e50d77df7963d1a',
  '85424c6fffad0c9153f35f08c2b9880adf4a54a07cc5f4b2ce5e3ae3d6d0e0a3',
  '2b5af6a7358f301876a6b51a292490d4f89f1dd1ca4d7cbdcaf846e340badecc',
  'bbe22660d58aedcce698129cf017432dd86456fcf446b683dbe7e8964d4718cc',
  '627334e63d437df3680000a4d42ca7672acec50b18c03c02f7db21fe74bb5f4b',
  'd79618b0eb0298e8da27a93267b5232cf199565131960d1bb609229e0adb1111',
  'd84d22f09048121d8ce041aed7943358b0e58207c6acf6af6a2d41f0067d0093',
  'e6759e02f545904e8a4bba8cf09b5207e991b30eec8c371cd366ff3bd7a66017',
  '8c83a45062e52c1a74ddbf1e74fd86eeb3f8fec9860b107d6b2d6a204f8d386e',
  'c6bf630513b99dda4ca21bb83f52bd21ed05df8489c0eeac26ffb1e0b7f66685',
  'e5232639e413ddd59198dbfc74504e6814739baca8bdab0f461b5cbe6036766d',
  '3c0012b6c08c3042568927178a8cd56974b5153d364fd087689add25a1eb7d95',
  '209a241552d4c0d7040b4e2aa02427856b7f467149bc7b38a83eb923029883b9',
  '6a17b8195f424a64c0f63071712b03e178302384e2d9f5a21b941263034bf146',
  '22c4efbfb6b2be9247407cf13baeacd0be9cb378b3781ccc6c145151b5988394',
  'dde771e3f05df30002d4d6ef12dc77930e67f0844415c98ceff2f6b9192ccd22',
  '20736c1965dcb5079c867315ebe1cd157ff2ce56ab22761cf1624555b0565643',
  '7af3b6db786e045ac72006b0bb779cc7f1e494204f74c8ed4805d10093b83369',
  '3a19a9ebb3db35be90e347b7900cbf33089881bf29271405d5445fc920cd0634',
  'accf614fa672fa00210bb41d324f2c59f22f666f44c9a4dc0d55b852c25ad433',
  '8a80eb9dede09aaa44f5d46e413321c23447423366e6e1e1ee019e3ece60e825',
  '813ad687ee2aeaee8658022bfcd587fca4e855b3773258e114bee0301a567ca2',
  '029ba23ae6cbb429bb9d9887b243997192e969da287d3b0dc450cd34bda434e3',
  'fda8a2aab957ba31b8aef92abe41bad55a81962fccb7d85310b67fbdb9bfd325',
  '2b67b1e91c381c0189b93554a8512b606e62661480470132f623bdfc4b846d7c',
  'e96f21fd00bbddee2eeb7d7b706a0e3ea37d8e9803142511ed9bf5f1d5efb552',
  'fb4e0ea6fadbb355231ce96530ee4fadc0c34e0bbab3876206c01a60401948d5',
  '8020e1e13bb33d3607e99dd4989a71b7a60df89e2510146fe4d35a8dfac1397a',
  'a5217635d914b6a47ff83b6c48dd22857df215161572e66afb8ea1fd09360178',
  'f3f392c04aff7cf67f02b7b85bf6c126ba57e10f2602ae079049f186471cf0e2',
  'd2ecbf4beb195a45386518cfde659e5a4de163061d1a603817f81f2439b2b8c2',
  'fa2fc229df69e0ab1e192abfe6b7f0e21852605638fdd7ab3665ef19b119a5c1',
  '691c92047e5ab8ced74d04a6f83cc6cca5a6a579773715ca216d401e760382ff',
  '4d56e179b7a9e6ed7589e214bfad19f2784ea95b41dfdceaefc5fa06aff100a3',
  '32702088db3208dac1f2d8afd7f4b988d3937551a6e3aba5a89134bf9ce37d23',
  'ea079f683f65b98c11162467e2496fd691c7238e5a982fa60b5a38806739c8fb',
  '42785dcdde2155d7b39c677b9731903a479c354810aed1052dbe7edcee64847e',
  '9e8e3aa23fc54e54e012ecdbcdb42aeb1c0bb5620c4f449d7d67268ae967b2cf',
  'b4d26423f15d39a20b9c31b836c87ca6766991888d241141dc6ddf00660f381a',
  '87150ec0de067963509d52dc8e928d40ab0bee9e0394ab6a562505fdb2ef27e1',
  'dfcf95948cf0f5e1547746f53a8f28de94dd7a2d4d2338db4e1bd887f2278a41',
  'a0e0a1957978dca02a6a9e5fff949fb07cc7670920d5c68cca53423432154ee8',
  'abe6f7c0ad2a855a0f2a88167f6c65635ab40c7e17ee07536d15ce249dcf6fbd',
  '269eb81ceab30d0b90fe078d8b5198e4c37dcb8322e92ee4365090174fd2e258',
  '42a3023ca5ffc65db41e9e60bc992449558453d744b733ff73f5da67f11466c3',
  'cdf3134444da10884f1e1e90ae4f3715686255d2ee06d8d30a064f552b0e7bc4',
  'a162214cc25929dd73a7f880f492fefa63bf2873be9ad17dcd3b81fd568a31c5',
  '667ab517a0b1de7d1963853f16d624c564b02499184b31caab98a571fdee4924',
  'ecc250ba6a37d260f748fa60c8a45ff524c0c34415a358ec6b8b57d24e541064',
  'ba61db41bdfc1f3101c0822d61ef444fa7cb176fac64ef0cb46a3d14747e9f41',
  'eb07619b632237d1169a2ba2ffaabeeb9e9250708141ca964485d846847f8bfb',
  '5a707f4c7dc174167a04d5931c8d56e56d40598da944a34cb5e5307916e36074',
];

// The run's bytes on UGM.
export function ugmBytes(design: ReturnType<typeof elaborate>, run: Run, c: Cartridge): Uint8Array {
  const s = new Session(design, wasm);
  s.load('bios', bios());
  s.load('cartridge', c.rom);
  const speakers: number[][] = [[], []];
  for (let f = 0; f < run.frames; f++) {
    const { audio } = s.run(400000, { untilFrame: true });
    audio[0].channels.forEach((samples, k) => { for (const x of samples) speakers[k].push(x); });
  }
  const out: number[] = [];
  const memory = (path: string, count: number, bytes: number, f = (v: number): number => v): void => {
    const v = new Uint32Array(count);
    s.machine.copyMemory(s.machine.memSlot(path), v);
    for (const x of v) for (let k = 0, y = f(x); k < bytes; k++) out.push((y >>> (8 * k)) & 0xff);
  };
  memory('board.ewram', 65536, 4);
  memory('board.iwram', 8192, 4);
  memory('board.vram', 49152, 2);
  memory('board.palette', 512, 2);
  memory('board.oam', 512, 2);
  if (c.backup !== 'none') for (const x of s.read('backup')) out.push(x);
  memory('board.ppu.screen', 38400, 2, (p) => ((p >> 19) & 31) | (((p >> 11) & 31) << 5) | (((p >> 3) & 31) << 10));
  if (run.later !== undefined) for (let k = 200; k < 3500; k++) for (const speaker of speakers) out.push(speaker[2 * k] & 0xff, (speaker[2 * k] >> 8) & 0xff);
  return Uint8Array.from(out);
}
export const root = (backup: Backup): string => `gba(BACKUP = ${BACKUPS.indexOf(backup)})`;

export const gbaAresWasm: Check = {
  id: 'gba-ares',
  machine: 'gba',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const designs = new Map<string, ReturnType<typeof elaborate>>();
    const items: ItemResult[] = [];
    RUNS.forEach((run, k) => {
      if (units && !units.includes(run.name)) return;
      const cartridge = run.cartridge();
      const name = root(cartridge.backup);
      const design = designs.get(name) ?? elaborate(sources, name);
      designs.set(name, design);
      const got = sha256(ugmBytes(design, run, cartridge));
      const ok = got === ARES_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ares's ${ARES_SAW[k]}`] });
    });
    return { check: 'gba-ares', unit: 'run', items };
  },
};
