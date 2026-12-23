// The SNES (machines/snes, root snes) against the whole SNES of ares (https://github.com/ares-emulator/ares, ISC),
// its accurate PPU, at revision ARES_REVISION.
// The corpus is UGM's own: cartridges that this file builds (asm65816.ts), under UGM's licence, each with the internal
// header from which the console finds its board. Each run powers the console on with a cartridge and the buttons of
// controller 1 held, runs a number of frames, and takes the picture of the last (its shown lines, two pixels a dot,
// red, green and blue at machines/snes-ppu's levels), then WRAM, the sound unit's RAM, and the cartridge's RAM if it
// has any. Each run has the SHA-256 of those bytes as ares gives them, driven by test/snes-ares-oracle.cpp;
// test/snes-ares.test.ts compiles ares at that revision (fetched at test time, never stored here) and requires that it
// gives exactly these hashes. ares starts its memories with patterns; the oracle sets them to 0 after power-on, as
// machines/snes starts them, and every cartridge writes every register it depends on. ares's reset writes the
// processor's state to the stack (01FD-01FF), where the 65C816's reset reads (its data sheet), so every cartridge first
// writes 0 there. The check runs each run on the WebAssembly tier and requires the same bytes. The unit of the result is
// one run.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleGsu } from './asmgsu.ts';
import { assembleUpd7725, back, JMPSO, jump, load, move, type Operation } from './asmupd7725.ts';
import { assemble65816, cartridgeImage, romOffset, type Layout } from './asm65816.ts';
import { BRR, DIRECTORY, program as spcProgram, registers as spcRegisters } from './snes-sound-snes-spc.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = [
  'machines/snes/snes.ugm', 'machines/snes/sound.ugm', 'machines/snes-ppu/snes-ppu.ugm', 'machines/wdc65816/wdc65816.ugm',
  'machines/spc700/spc700.ugm', 'machines/sdsp/sdsp.ugm', 'machines/gsu/gsu.ugm',
  'machines/sa1/sa1.ugm', 'machines/upd7725/upd7725.ugm',
];

// A pseudo-random sequence (a 32-bit xorshift), so that the cartridges' tables need no listing here.
function sequence(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s;
  };
}

// A tile of 8 x 8 colour indices (row by row) in the PPU's planar layout, as VRAM words: 2, 4 or 8 bits a pixel.
function tileWords(pixels: number[], bpp: 2 | 4 | 8): number[] {
  const words: number[] = [];
  for (let pair = 0; pair < bpp / 2; pair++) {
    for (let y = 0; y < 8; y++) {
      let lo = 0;
      let hi = 0;
      for (let x = 0; x < 8; x++) {
        const c = pixels[y * 8 + x];
        lo |= ((c >> (2 * pair)) & 1) << (7 - x);
        hi |= ((c >> (2 * pair + 1)) & 1) << (7 - x);
      }
      words.push(lo | (hi << 8));
    }
  }
  return words;
}

// Tiles whose pixels follow from k: stripes, blocks and noise, with colour 0 (transparent) in some of them.
function tiles(count: number, bpp: 2 | 4 | 8, seed: number): number[] {
  const next = sequence(seed);
  const colours = 1 << bpp;
  const words: number[] = [];
  for (let k = 0; k < count; k++) {
    const kind = k % 4;
    const a = next() % colours;
    const b = next() % colours;
    const pixels = Array.from({ length: 64 }, (_, i) => {
      const x = i & 7;
      const y = i >> 3;
      if (kind === 0) return ((x + y) & 2) ? a : b;
      if (kind === 1) return x < 4 === y < 4 ? a : 0;
      if (kind === 2) return next() % colours;
      return x === y || x === 7 - y ? b : (y & 1 ? a : 0);
    });
    words.push(...tileWords(pixels, bpp));
  }
  return words;
}

// A data block: its 24-bit address in the cartridge and its bytes.
type Block = { at: number; bytes: number[] };
const words = (w: number[]): number[] => w.flatMap((v) => [v & 0xff, (v >> 8) & 0xff]);

// A cartridge's description: registers (address, value) written in order during forced blank after every register is
// set, uploads to VRAM (word address, words), CGRAM (colours from 0) and OAM (bytes from 0), HDMA channels, code of
// its own (run after the uploads and the writes; it may end in a loop of its own), its layout (LoROM by default), and
// its RAM's length in bytes (2 KiB times a power of two; none by default) and its processor.
export type Cartridge = {
  regs: [number, number][];
  vram?: [number, number[]][];
  cgram?: number[];
  oam?: number[];
  hdma?: { channel: number; control: number; target: number; table: number[]; indirect?: number[] }[];
  code?: string;
  data?: Block[];
  layout?: Layout;
  ram?: number;
  chip?: Chip;
};

// The cartridge's processor: the header's type byte, its map mode if it is not the layout's, whether the header leaves
// out the RAM's size, and the processor's own file, which then ends the cartridge's.
type Chip = { type: number; mode?: number; unsized?: boolean; file?: Uint8Array };

// The registers that every cartridge writes first, in forced blank: INIDISP, then every other PPU register 0 (the
// scroll and mode 7 registers twice), VMAIN 0x80, and the 5A22's NMITIMEN to MEMSEL 0, WRIO 0xFF.
function init(): string[] {
  const out = ['  lda #$8f', '  sta $2100'];
  for (let r = 0x2101; r <= 0x2133; r++) {
    if (r === 0x2104 || r === 0x2118 || r === 0x2119 || r === 0x2122 || r === 0x2115) continue;
    out.push(`  stz $${r.toString(16)}`);
    if ((r >= 0x210d && r <= 0x2114) || (r >= 0x211b && r <= 0x2120)) out.push(`  stz $${r.toString(16)}`);
  }
  out.push('  lda #$80', '  sta $2115', '  stz $4200', '  lda #$ff', '  sta $4201');
  for (let r = 0x4202; r <= 0x420d; r++) out.push(`  stz $${r.toString(16)}`);
  return out;
}

// The code that copies a block to a PPU port by DMA channel 0: mode, B-bus register, block, length.
function dma(mode: number, port: number, at: number, length: number): string[] {
  return [
    `  lda #$${mode.toString(16)}`, '  sta $4300', `  lda #$${port.toString(16)}`, '  sta $4301',
    `  ldx #$${(at & 0xffff).toString(16)}`, '  stx $4302', `  lda #$${(at >> 16).toString(16)}`, '  sta $4304',
    `  ldx #$${(length & 0xffff).toString(16)}`, '  stx $4305', '  lda #$01', '  sta $420b',
  ];
}

// The internal header that a cartridge's ROM has at 00:FFB0, before the processor's vectors: the title, the map mode,
// the chips (0 ROM alone, 2 ROM, RAM and a battery), the sizes of the ROM and the RAM as powers of two of 1 KiB (0 for
// no RAM), and the checksum with its complement.
function header(c: Cartridge, image: Uint8Array): void {
  const at = romOffset(c.layout ?? 'lorom', 0xffb0)!;
  const log2 = (n: number) => Math.ceil(Math.log2(n / 1024));
  image.fill(0, at, at + 0x30);
  image.set(Array.from('UGM'.padEnd(21), (ch) => ch.charCodeAt(0)), at + 0x10);
  image.set([c.chip?.mode ?? { lorom: 0x20, hirom: 0x21, exlorom: 0x20, exhirom: 0x25 }[c.layout ?? 'lorom'], c.chip?.type ?? (c.ram ? 2 : 0), log2(image.length), c.ram && !c.chip?.unsized ? log2(c.ram) : 0], at + 0x25);
  image.set([0xff, 0xff], at + 0x2c);
  const sum = image.reduce((n, b) => (n + b) & 0xffff, 0);
  image.set([~sum & 0xff, (~sum >> 8) & 0xff, sum & 0xff, sum >> 8], at + 0x2c);
}

// The cartridge's image: its code at 00:8000, its blocks after it.
export function build(c: Cartridge): Uint8Array {
  const layout = c.layout ?? 'lorom';
  const high = layout.endsWith('hirom');
  const blocks: Block[] = [...(c.data ?? [])];
  // Places the data in banks from 01 (LoROM 32 KiB a bank at 8000; HiROM 64 KiB a bank from C1:0000), after the
  // SA-1's program where there is one.
  let bank = c.chip?.mode === 0x23 ? 0x10 : 1;
  let offset = 0;
  const place = (bytes: number[]): number => {
    const size = high ? 0x10000 : 0x8000;
    if (bytes.length > size) throw new Error('a block larger than a bank');
    if (offset + bytes.length > size) { bank++; offset = 0; }
    const at = high ? ((0xc0 + bank) << 16) | offset : (bank << 16) | (0x8000 + offset);
    offset += bytes.length;
    blocks.push({ at, bytes });
    return at;
  };
  const code: string[] = ['  .org $008000', 'reset:', '  sei', '  clc', '  xce', '  rep #$10', '  .i16', '  sep #$20', '  .a8',
    '  stz $01fd', '  stz $01fe', '  stz $01ff', '  ldx #$1fff', '  txs', '  pea $0000', '  pld', '  phk', '  plb', ...init()];
  for (const [at, w] of c.vram ?? []) {
    code.push('  lda #$80', '  sta $2115', `  ldx #$${at.toString(16)}`, '  stx $2116', ...dma(1, 0x18, place(words(w)), w.length * 2));
  }
  if (c.cgram) code.push('  stz $2121', ...dma(0, 0x22, place(words(c.cgram)), c.cgram.length * 2));
  if (c.oam) code.push('  stz $2102', '  stz $2103', ...dma(0, 0x04, place(c.oam), c.oam.length));
  for (const [r, v] of c.regs) code.push(`  lda #$${v.toString(16)}`, `  sta $${r.toString(16)}`);
  let hdmaEnable = 0;
  for (const h of c.hdma ?? []) {
    const base = 0x4300 + 16 * h.channel;
    const table = place(h.table);
    code.push(
      `  lda #$${h.control.toString(16)}`, `  sta $${base.toString(16)}`, `  lda #$${h.target.toString(16)}`, `  sta $${(base + 1).toString(16)}`,
      `  ldx #$${(table & 0xffff).toString(16)}`, `  stx $${(base + 2).toString(16)}`, `  lda #$${(table >> 16).toString(16)}`, `  sta $${(base + 4).toString(16)}`,
    );
    if (h.indirect) {
      const data = place(h.indirect);
      if ((data >> 16) !== (table >> 16)) throw new Error('an indirect HDMA table and its data in two banks');
      code.push(`  lda #$${(data >> 16).toString(16)}`, `  sta $${(base + 7).toString(16)}`);
    }
    hdmaEnable |= 1 << h.channel;
  }
  if (hdmaEnable) code.push(`  lda #$${hdmaEnable.toString(16)}`, '  sta $420c');
  code.push(...(c.code ?? '').split('\n'), 'forever:', '  bra forever');
  code.push('  .org $00ffea', '  .word nmi', '  .org $00ffee', '  .word irq', '  .org $00fffc', '  .word reset');
  if (!/^nmi:/m.test(c.code ?? '')) code.push('  .org $00f000', 'nmi:', 'irq:', '  rti');
  const a = assemble65816(code.join('\n'));
  for (const b of blocks) b.bytes.forEach((v, i) => a.bytes.set(b.at + i, v));
  const image = cartridgeImage(a, layout);
  header(c, image);
  return c.chip?.file ? Uint8Array.from([...image, ...c.chip.file]) : image;
}

// A tile map of n entries: tile numbers below `tilesCount`, palettes below `palettes`, flips and priority.
function tileMap(n: number, tilesCount: number, palettes: number, seed: number): number[] {
  const next = sequence(seed);
  return Array.from({ length: n }, () => {
    const r = next();
    return (r % tilesCount) | (((r >>> 12) % palettes) << 10) | (r & 0xe000);
  });
}
const colours = (n: number, seed: number): number[] => {
  const next = sequence(seed);
  return Array.from({ length: n }, () => next() & 0x7fff);
};


// OAM: 128 objects at positions, tiles, palettes, priorities and flips from the sequence, then the high table (bit 0
// of each pair X's bit 8, bit 1 the size); `xHigh` masks which objects may take X's bit 8.
function objects(seed: number, sizeMask: number): number[] {
  const next = sequence(seed);
  const low: number[] = [];
  const high = new Array(32).fill(0);
  for (let k = 0; k < 128; k++) {
    const r = next();
    const x = r & 0x1ff;
    low.push(x & 0xff, (r >>> 9) % 240, (r >>> 17) & 0xff, ((r >>> 25) & 0x7f) | ((r & 1) << 7));
    const big = (next() & sizeMask) === 0 ? 1 : 0;
    high[k >> 2] |= (((x >> 8) & 1) | (big << 1)) << (2 * (k & 3));
  }
  return [...low, ...high];
}

// An offset-per-tile map (BG3's): entries with the sequence's offsets, each with the bits `enable` (13 BG1, 14 BG2,
// 15 vertical in mode 4).
function offsets(n: number, seed: number, enable: number): number[] {
  const next = sequence(seed);
  return Array.from({ length: n }, () => {
    const r = next();
    return (r & 0x3ff) | (r & enable);
  });
}

// Mode 7's VRAM: the map of 128 x 128 tile numbers in the low bytes, 256 tiles of 8 x 8 bytes in the high bytes.
function mode7(seed: number): number[] {
  const next = sequence(seed);
  const out: number[] = [];
  for (let i = 0; i < 0x4000; i++) {
    const tile = i >> 6;
    const x = i & 7;
    const y = (i >> 3) & 7;
    const pixel = tile % 3 === 0 ? (x === 0 || y === 0 ? 0 : tile) : (x ^ y ^ tile) & 0xff;
    out.push((next() & 0xff) | (pixel << 8));
  }
  return out;
}

// Code that waits for n frames' starts of vertical blank (polling HVBJOY), then the code that writes registers.
function wait(n: number): string {
  const out: string[] = [];
  for (let k = 0; k < n; k++) out.push(`wa${k}:`, '  lda $4212', `  bmi wa${k}`, `wb${k}:`, '  lda $4212', `  bpl wb${k}`);
  return out.join('\n') + '\n';
}
const regsCode = (regs: [number, number][]): string => regs.map(([r, v]) => `  lda #$${v.toString(16)}\n  sta $${r.toString(16)}`).join('\n');

// HDMA tables: BG1's horizontal scroll in steps (mode 2: two bytes for the same register), CGRAM's colour 0 by line
// pair (mode 3 indirect: address, address, colour low, high), the fixed colour, and window 1's edges (mode 1).
function scrollTable(): number[] {
  const out: number[] = [];
  for (let k = 0; k < 28; k++) out.push(8, (k * 11) & 0xff, (k * 11) >> 8);
  return [...out, 0];
}
function cgramWrites(seed: number): number[] {
  const next = sequence(seed);
  const out: number[] = [];
  for (let k = 0; k < 0x10 + 12; k++) {
    const c = next() & 0x7fff;
    out.push(0, 0, c & 0xff, c >> 8);
  }
  return out;
}
function fixedTable(): number[] {
  const out: number[] = [0x80 | 40];
  for (let k = 0; k < 40; k++) out.push(0x20 | (k & 31));
  out.push(30, 0x45, 0x81 | 0x7f, ...Array.from({ length: 0x7f }, (_, k) => 0x80 | (k & 31)), 0);
  return out;
}
function windowTable(): number[] {
  const out: number[] = [];
  for (let k = 0; k < 56; k++) out.push(4, (k * 3) & 0xff, (255 - k * 2) & 0xff);
  return [...out, 0];
}

// The 5A22's timing, recorded in WRAM from 7E:1000 (one byte each, in order): the multiplier's and divider's results
// read during and after their 8 and 16 cycles; the H and V counters latched by SLHV and by WRIO (each read twice,
// low then high, and STAT78); the same after a DMA of 2 KiB; the iterations (16 bits) of a loop between two starts of
// vertical blank in banks 00 (2.68 MHz) and 80 with MEMSEL's FastROM (3.58 MHz), with HDMA running; the counters at
// the entry of an H and V IRQ and of a V IRQ; the bits of controller 1 read by hand through 4016; and then, while NMI
// and the automatic reading run, each frame's count, the counters at the NMI handler's entry and JOY1.
function timing(): string {
  let r = 0x7e1000;
  const out: string[] = [];
  const keep = () => { out.push(`  sta $${r.toString(16)}`); r++; };
  const read = (reg: number) => { out.push(`  lda $${reg.toString(16)}`); keep(); };
  const COUNTERS = [0x213c, 0x213c, 0x213d, 0x213d, 0x213f];
  const counters = () => { for (const reg of COUNTERS) read(reg); };
  const loop = (name: string) => {
    out.push(`${name}a:`, '  lda $4212', `  bpl ${name}a`, `${name}b:`, '  lda $4212', `  bmi ${name}b`, '  ldx #$0000',
      `${name}c:`, '  inx', '  lda $4212', `  bpl ${name}c`, '  rep #$20', '  .a16', '  txa', `  sta $${r.toString(16)}`, '  sep #$20', '  .a8');
    r += 2;
  };
  out.push('  lda #$5a', '  sta $4202', '  lda #$c3', '  sta $4203');
  for (let k = 0; k < 3; k++) { read(0x4216); read(0x4217); }
  out.push('  ldx #$abcd', '  stx $4204', '  lda #$37', '  sta $4206');
  for (let k = 0; k < 4; k++) { read(0x4214); read(0x4215); read(0x4216); read(0x4217); }
  out.push('ta:', '  lda $4212', '  bpl ta', '  lda $2137');
  counters();
  out.push('  nop', '  nop', '  lda #$7f', '  sta $4201', '  lda #$ff', '  sta $4201');
  counters();
  out.push('  lda $2137', '  lda #$80', '  sta $2115', '  ldx #$0000', '  stx $2116', '  lda #$01', '  sta $4300', '  lda #$18', '  sta $4301',
    '  ldx #$8000', '  stx $4302', '  stz $4304', '  ldx #$0800', '  stx $4305', '  lda #$01', '  sta $420b', '  lda $2137');
  counters();
  out.push('  lda #$02', '  sta $4310', '  lda #$0d', '  sta $4311', '  ldx #$8000', '  stx $4312', '  stz $4314', '  lda #$02', '  sta $420c');
  loop('lp');
  out.push('  lda #$01', '  sta $420d', '  jml fast', 'fa0:', 'fast = fa0 + $800000', '  .org fast');
  loop('lf');
  out.push('  jml slow', 'sl0:', 'slow = sl0 - $800000', '  .org slow', '  stz $420c', '  stz $420d');
  out.push('  lda #$50', '  sta $4207', '  stz $4208', '  lda #$64', '  sta $4209', '  stz $420a', '  stz $10', '  lda #$30', '  sta $4200', '  cli',
    'ti:', '  lda $10', '  beq ti', '  lda #$80', '  sta $4209', '  lda #$20', '  sta $4200', 'tj:', '  lda $10', '  cmp #$02', '  bne tj', '  sei', '  stz $4200');
  const irqAt = r;
  r += 10;
  out.push('  lda #$01', '  sta $4016', '  stz $4016');
  for (let k = 0; k < 16; k++) read(0x4016);
  const nmiAt = r;
  out.push('  lda #$81', '  sta $4200', 'tk:', '  bra tk');
  // IRQ: the counters, at irqAt for the first and irqAt + 5 for the second.
  out.push('irq:', '  lda $2137', '  lda $10', '  bne iq2');
  for (const [k, reg] of COUNTERS.entries()) out.push(`  lda $${reg.toString(16)}`, `  sta $${(irqAt + k).toString(16)}`);
  out.push('  bra iq3', 'iq2:');
  for (const [k, reg] of COUNTERS.entries()) out.push(`  lda $${reg.toString(16)}`, `  sta $${(irqAt + 5 + k).toString(16)}`);
  out.push('iq3:', '  lda $4211', '  inc $10', '  rti');
  // NMI: the frame count, the counters, JOY1 after the automatic reading.
  out.push('nmi:', '  lda $2137', '  lda $4210');
  for (const [k, reg] of COUNTERS.entries()) out.push(`  lda $${reg.toString(16)}`, `  sta $${(nmiAt + 1 + k).toString(16)}`);
  out.push(`  lda $${nmiAt.toString(16)}`, '  inc a', `  sta $${nmiAt.toString(16)}`, 'nj:', '  lda $4212', '  lsr', '  bcs nj', '  lda $4218', `  sta $${(nmiAt + 6).toString(16)}`,
    '  lda $4219', `  sta $${(nmiAt + 7).toString(16)}`, '  rti');
  return out.join('\n');
}

// The sound unit's program (checks/snes-sound-snes-spc.ts's first, with its S-DSP registers, sample directory and
// samples), as one block from 0x0200, sent through the ports by the boot ROM's protocol (fullsnes, "Uploader"), then
// started; after it the main processor records port 0 at each of 64 changes, from 7E:1000. The block is in the
// cartridge at `from`; `dsp` is the S-DSP's registers that the program writes.
function sound(from = 0x018000, dsp = spcRegisters(true)): Cartridge {
  const block = new Array(0x300 + BRR.length).fill(0);
  const put = (at: number, bytes: number[]) => bytes.forEach((b, i) => { block[at - 0x200 + i] = b; });
  put(0x200, spcProgram(8));
  put(0x300, dsp);
  put(0x400, DIRECTORY);
  put(0x500, BRR);
  return {
    regs: [[0x2100, 0x80]],
    data: [{ at: from, bytes: block }],
    code: [
      'sw1:', '  ldx $2140', '  cpx #$bbaa', '  bne sw1',
      '  ldx #$0200', '  stx $2142', '  lda #$01', '  sta $2141', '  lda #$cc', '  sta $2140',
      'sw2:', '  cmp $2140', '  bne sw2',
      '  ldx #$0000',
      'sw3:', `  lda $${from.toString(16).padStart(6, '0')},x`, '  sta $2141', '  txa', '  sta $2140',
      'sw4:', '  cmp $2140', '  bne sw4', '  inx', `  cpx #$${block.length.toString(16)}`, '  bne sw3',
      '  ldy #$0200', '  sty $2142', '  stz $2141', '  txa', '  inc a', '  inc a', '  ora #$01', '  sta $2140',
      'sw5:', '  cmp $2140', '  bne sw5',
      '  ldx #$0000',
      'sw6:', '  lda $2140', 'sw7:', '  cmp $2140', '  beq sw7', '  lda $2140', '  sta $7e1000,x', '  inx', '  cpx #$0040', '  bne sw6',
    ].join('\n'),
  };
}

// The B bus and the A bus's ports, recorded in WRAM: VRAM written with VMAIN's four mappings and both increments and
// read back through VMDATAREAD by DMA (B to A) to 7E:2000; CGRAM and OAM read back by DMA to 7E:2400 and 7E:2600;
// bytes sent by DMA to WMDATA (2180) from the cartridge and from WRAM (which the 5A22 does not carry); then single
// reads from 7E:1000: WMDATA, STAT77, STAT78, a register that cannot be read (2104), 4000 (no device) and the
// multiplier's registers read as 16 bits.
function ports(): Cartridge {
  const dmaB = (mode: number, port: number, to: number, length: number): string[] => [
    `  lda #$${(0x80 | mode).toString(16)}`, '  sta $4300', `  lda #$${port.toString(16)}`, '  sta $4301',
    `  ldx #$${(to & 0xffff).toString(16)}`, '  stx $4302', `  lda #$${(to >> 16).toString(16)}`, '  sta $4304',
    `  ldx #$${length.toString(16)}`, '  stx $4305', '  lda #$01', '  sta $420b',
  ];
  const out: string[] = [];
  for (const [k, vmain] of [0x80, 0x84, 0x88, 0x8c, 0x00, 0x01].entries()) {
    out.push(`  lda #$${vmain.toString(16)}`, '  sta $2115', `  ldx #$${(0x100 * k + 0x40).toString(16)}`, '  stx $2116', '  ldx $2139');
    out.push(...dmaB(1, 0x39, 0x7e2000 + 0x40 * k, 0x40));
  }
  out.push('  stz $2121', ...dmaB(0, 0x3b, 0x7e2400, 0x200));
  out.push('  stz $2102', '  stz $2103', ...dmaB(0, 0x38, 0x7e2600, 0x220));
  out.push('  ldx #$3000', '  stx $2181', '  stz $2183');
  out.push('  lda #$00', '  sta $4300', '  lda #$80', '  sta $4301', '  ldx #$8000', '  stx $4302', '  stz $4304', '  ldx #$0100', '  stx $4305', '  lda #$01', '  sta $420b');
  out.push('  ldx #$2000', '  stx $4302', '  lda #$7e', '  sta $4304', '  ldx #$0040', '  stx $4305', '  lda #$01', '  sta $420b');
  out.push('  ldx #$3010', '  stx $2181', '  stz $2183');
  let r = 0x7e1000;
  const keep = (reg: number) => { out.push(`  lda $${reg.toString(16)}`, `  sta $${(r++).toString(16)}`); };
  for (const reg of [0x2180, 0x2180, 0x213e, 0x213f, 0x2104, 0x2106, 0x4000, 0x4016, 0x4017]) keep(reg);
  out.push('  lda #$12', '  sta $4202', '  lda #$34', '  sta $4203', '  nop', '  nop', '  nop', '  nop', '  rep #$20', '  .a16', '  lda $4216',
    `  sta $${r.toString(16)}`, '  sep #$20', '  .a8');
  return {
    vram: [[0x0000, Array.from({ length: 0x800 }, (_, i) => (i * 0x9e37 + 0x1234) & 0xffff)]],
    cgram: colours(256, 151),
    oam: Array.from({ length: 544 }, (_, i) => (i * 37 + 11) & 0xff),
    regs: [[0x2100, 0x80]],
    code: out.join('\n'),
  };
}

// A HiROM cartridge of 192 KiB (mirrored by ares's rule to 256 KiB of address space): bytes read from banks C0-C3,
// 40-43, 00 and 80 (8000-FFFF) and 3F, recorded from 7E:1000, then a block moved from C1:0000 to WRAM by MVN.
function hiromReads(): Cartridge {
  const out: string[] = [];
  let r = 0x7e1000;
  for (const a of [0xc00010, 0xc10123, 0xc2fffe, 0xc30001, 0xc3abcd, 0x400010, 0x41f000, 0x438001, 0x009000, 0x80fff0, 0x3f8123, 0xbfc000, 0xfe0010, 0x7d1234]) {
    out.push(`  lda.l $${a.toString(16)}`, `  sta $${(r++).toString(16)}`);
  }
  out.push('  rep #$30', '  .a16', '  ldx #$0000', '  ldy #$2000', '  lda #$00ff', '  mvn $c1,$7e', '  sep #$20', '  .a8', '  phk', '  plb');
  const fill = (bank: number) => Array.from({ length: 0x10000 }, (_, i) => (i * 7 + bank * 31 + (i >> 8)) & 0xff);
  return {
    layout: 'hirom',
    regs: [[0x2100, 0x80]],
    data: [{ at: 0xc10000, bytes: fill(1) }, { at: 0xc20000, bytes: fill(2) }],
    code: out.join('\n'),
  };
}

// A LoROM cartridge of 96 KiB (mirrored by ares's rule to 128 KiB of address space): bytes read from banks 00-05,
// 40-45, 80-85, C0-C5 and 7D, recorded from 7E:1000.
function loromReads(): Cartridge {
  const out: string[] = [];
  let r = 0x7e1000;
  for (const a of [0x018123, 0x02fffe, 0x038001, 0x04c000, 0x05ffff, 0x408000, 0x420123, 0x450010, 0x818123, 0x83ffff, 0xc20123, 0xc50010, 0x7d8000, 0xff8000]) {
    out.push(`  lda.l $${a.toString(16)}`, `  sta $${(r++).toString(16)}`);
  }
  const fill = (bank: number) => Array.from({ length: 0x8000 }, (_, i) => (i * 13 + bank * 71 + (i >> 9)) & 0xff);
  return { regs: [[0x2100, 0x80]], data: [{ at: 0x018000, bytes: fill(1) }, { at: 0x028000, bytes: fill(2) }], code: out.join('\n') };
}

// A cartridge with RAM: bytes written to its RAM at `writes`, then each of `reads` (its RAM, its ROM and the places
// with neither) recorded from 7E:1000, then 64 bytes of the RAM at writes[0] moved to WRAM by DMA.
function ramCartridge(layout: Layout, ram: number, data: Block[], writes: number[], reads: number[]): Cartridge {
  const out: string[] = [];
  writes.forEach((a, i) => out.push(`  lda #$${((i * 0x35 + 0x5a) & 0xff).toString(16)}`, `  sta.l $${a.toString(16)}`));
  reads.forEach((a, i) => out.push(`  lda.l $${a.toString(16)}`, `  sta $${(0x1000 + i).toString(16)}`));
  out.push('  ldx #$3000', '  stx $2181', '  stz $2183', ...dma(0, 0x80, writes[0], 64));
  return { layout, ram, regs: [[0x2100, 0x80]], data, code: out.join('\n') };
}

// A bank's bytes, for telling the banks of a cartridge's ROM apart.
const bankBytes = (at: number, length: number): Block => ({ at, bytes: Array.from({ length }, (_, i) => (i * 13 + (at >> 16) * 71 + (i >> 9)) & 0xff) });

// The bytes of a program that runs at `at`, with 8-bit A and 16-bit X and Y.
function program(at: number, source: string): Block {
  const a = assemble65816(`  .org $${at.toString(16).padStart(6, '0')}\n  .a8\n  .i16\n${source}`);
  const bytes = new Array(Math.max(...a.bytes.keys()) + 1 - at).fill(0);
  for (const [k, b] of a.bytes) bytes[k - at] = b;
  return { at, bytes };
}

// A block of code that runs in the work RAM at 00:`at`, from the cartridge's bank `bank`, and the code that sends it
// there and jumps to it.
function inWram(at: number, bank: number, source: string): { data: Block; code: string } {
  const { bytes } = program(at, source);
  const from = (bank << 16) | 0x8000;
  return {
    data: { at: from, bytes },
    code: [`  ldx #$${at.toString(16)}`, '  stx $2181', '  stz $2183', ...dma(0, 0x80, from, bytes.length), `  jmp $${at.toString(16)}`].join('\n'),
  };
}

// The Super FX's instructions: programs of a few bytes (bank 01), each run from registers of its own (banks 02 and on:
// 64 bytes for each program, R0 to R15, then PBR, SCBR, SCMR, CFGR and CLSR). Every opcode runs after each of no
// prefix, ALT1, ALT2 and ALT3, with FROM and TO naming other registers; MOVE and MOVES run with WITH. After each program
// the main processor records R0 to R15, SFR, ROMBR, RAMBR, CBR and how often it saw the chip running, from 7F:0000.
function gsuInstructions(): Cartridge {
  const next = sequence(501);
  const programs: number[] = [];
  const registers: number[] = [];
  let count = 0;
  const add = (bytes: number[], fixed: Record<number, (at: number) => number> = {}) => {
    if (bytes.length > 16) throw new Error('a program of more than 16 bytes');
    const at = 0x8000 + 16 * count++;
    programs.push(...bytes, ...new Array(16 - bytes.length).fill(0x01));
    const r = Array.from({ length: 16 }, () => next() & 0xffff);
    for (const [k, v] of Object.entries(fixed)) r[Number(k)] = v(at);
    r[15] = at;
    registers.push(...words(r), 1, next() & 0x3f, 0x18 | (next() & 0x27), next() & 0xa0, next() & 1, ...new Array(27).fill(0));
  };
  const more = [0xd3, 0xd4, 0xd5, 0x00, 0x01]; // INC R3, INC R4, INC R5, STOP, NOP
  for (const alt of [[], [0x3d], [0x3e], [0x3f]]) {
    for (let op = 1; op < 256; op++) {
      const n = op & 15;
      const from = 0xb0 | (next() & 15);
      const to = 0x10 | (next() % 15);
      const start = [from, to, ...alt, op];
      const high = op >> 4;
      if (op >= 0x98 && op < 0x9e) {
        // JMP and LJMP, to the second of the INCs.
        const target = (at: number) => at + alt.length + 4;
        const far = alt[0] === 0x3d || alt[0] === 0x3f;
        add([0xb0, 0x10, ...alt, op, ...more], far ? { 0: target, [n]: () => 1 } : { [n]: target });
      } else if (op === 0x3c) {
        add([...start, ...more], { 12: (at) => (at & 16 ? 1 : 0x8001), 13: (at) => at + start.length + 1 });
      } else if (op >= 0x05 && op < 0x10) add([...start, 0x02, ...more]);
      else if ((high === 0xa || high === 0xf) && n === 15 && alt[0] !== 0x3e) {
        if (high === 0xf && alt.length === 0) add([...start, (0x8000 + 16 * count + 5) & 0xff, (0x8000 + 16 * count) >> 8, ...more]);
      } else if (high === 0xa) add([...start, next() & 0xff, 0x00, 0x01]);
      else if (high === 0xf) add([...start, next() & 0xff, next() & 0xff, 0x00, 0x01]);
      else add([...start, 0x00, 0x01]);
    }
  }
  for (let n = 0; n < 15; n++) {
    add([0x20 | n, 0x10 | ((n * 7 + 3) % 15), 0x00, 0x01]);
    add([0x20 | n, 0xb0 | ((n * 11 + 5) & 15), 0x00, 0x01]);
  }
  add([0x23, 0x1f, ...more], { 3: (at) => at + 3 });
  const code = inWram(0x400, 0x0f, `
    ldx #$8000
    stx $10
    lda #$02
    sta $12
    ldx #$0000
    stx $16
    ldx #$${count.toString(16)}
    stx $18
  next:
    ldy #$0020
    lda [$10],y
    sta $3034
    iny
    lda [$10],y
    sta $3038
    iny
    lda [$10],y
    sta $303a
    iny
    lda [$10],y
    sta $3037
    iny
    lda [$10],y
    sta $3039
    ldy #$0000
  put:
    lda [$10],y
    tyx
    sta $3000,x
    iny
    cpy #$0020
    bne put
    ldx #$0000
  wait:
    inx
    lda $3030
    and #$20
    bne wait
    stx $14
    ldx $16
    ldy #$0000
  get:
    lda $3000,y
    sta $7f0000,x
    inx
    iny
    cpy #$0020
    bne get
    ${[0x3030, 0x3031, 0x3036, 0x303c, 0x303e, 0x303f, 0x14, 0x15].map((r) => `lda $${r.toString(16)}\n    sta $7f0000,x\n    inx`).join('\n    ')}
    stx $16
    rep #$20
    .a16
    lda $10
    clc
    adc #$0040
    bne same
    lda #$8000
    inc $12
  same:
    sta $10
    dec $18
    sep #$20
    .a8
    beq done
    jmp next
  done:
    bra done`);
  const data: Block[] = [code.data, { at: 0x018000, bytes: programs }];
  for (let k = 0; k * 0x8000 < registers.length; k++) data.push({ at: ((2 + k) << 16) | 0x8000, bytes: registers.slice(k * 0x8000, (k + 1) * 0x8000) });
  return { ram: 0x10000, chip: { type: 0x15 }, regs: [[0x2100, 0x80]], data, code: code.code };
}

// Pictures that the Super FX draws: 256 x `height` pixels of 16 colours plotted into tiles in its RAM (a product of the
// coordinates, dithered in the lower half; then a column plotted over it alone, which reads the tiles back, from bytes
// of the ROM by GETC with COLOR's high-nibble mode), then its sum of the diagonal's pixels by RPIX, stored with SM. It
// draws one from the cache at 21 MHz, stops with an interrupt, and the processor, which waited for it in WAI, moves the
// tiles to VRAM by DMA; then it draws one again at 10.7 MHz, while the processor takes the ROM and the RAM from it now
// and then and records what it reads of them itself (the vectors, the bus's last value) from 7E:3000.
function gsuPicture(height: 128 | 160 | 192): Cartridge {
  const scmr = { 128: 0x01, 160: 0x05, 192: 0x21 }[height];
  const drawing = assembleGsu(`
    ibt r0, #1
    cmode
    ibt r2, #0
    iwt r5, #${height}
    iwt r6, #${height / 2}
    ibt r7, #0
    cache
  row:
    from r2
    cmp r6
    bne same
    nop
    ibt r0, #3
    cmode
  same:
    ibt r1, #0
    iwt r12, #256
    iwt r13, #pixel
  pixel:
    from r1
    umult r2
    hib
    to r3
    from r1
    lsr
    add r3
    color
    loop
    plot
    inc r2
    from r2
    cmp r5
    bne row
    nop
    ibt r0, #5
    cmode
    ibt r0, #2
    romb
    iwt r14, #$8123
    ibt r2, #0
    move r12, r5
    move r13, r15
    getc
    inc r14
    ibt r1, #100
    plot
    loop
    inc r2
    ibt r1, #0
    ibt r2, #0
    ibt r4, #0
    iwt r12, #128
    move r13, r15
    rpix
    with r4
    add r0
    inc r1
    loop
    inc r2
    iwt r8, #$7f00
    from r4
    stw (r8)
    getb
    inc r8
    inc r8
    stb (r8)
    sm ($7f04), r4
    stop
    nop`, 0x8000);
  const code = inWram(0x400, 0x04, `
    lda #$5c
    sta $010c
    ldx #irq
    stx $010d
    stz $010f
    lda #$20
    sta $3037
    lda #$05
    sta $3034
    lda #$01
    sta $3039
    stz $3038
    lda #$${(0x18 | scmr).toString(16)}
    sta $303a
    ldx #$8000
    stx $301e
    wai
    cli
    nop
    sei
    jsr upload
    lda #$0f
    sta $2100
    lda #$80
    sta $3037
    stz $3039
    ldx #$8000
    stx $301e
    ldx #$0000
  again:
    lda $00ffee
    sta $7e3000,x
    inx
    lda $00fffa
    sta $7e3000,x
    inx
    lda $700000
    sta $7e3000,x
    inx
    lda #$${(0x08 | scmr).toString(16)}
    sta $303a
    lda $00ffee
    sta $7e3000,x
    inx
    lda #$${(0x10 | scmr).toString(16)}
    sta $303a
    lda $708000,x
    sta $7e3000,x
    inx
    lda #$${(0x18 | scmr).toString(16)}
    sta $303a
    ldy #$0060
  pause:
    dey
    bne pause
    lda $3030
    and #$20
    bne again
    stx $20
  forever:
    bra forever
  irq:
    lda $3031
    sta $7e2fff
    lda $3030
    sta $7e2ffe
    rti
  upload:
    lda #$80
    sta $2115
    ldx #$2000
    stx $2116
    lda #$01
    sta $4300
    lda #$18
    sta $4301
    ldx #$0000
    stx $4302
    lda #$70
    sta $4304
    ldx #$${(height * 128).toString(16)}
    stx $4305
    lda #$01
    sta $420b
    rts`);
  // BG1's map: the tiles by columns, with the last tile's row again below the picture.
  const map = Array.from({ length: 1024 }, (_, i) => (i & 31) * (height / 8) + Math.min(i >> 5, height / 8 - 1));
  return {
    ram: 0x8000,
    chip: { type: 0x13, unsized: true },
    vram: [[0x0000, map]],
    cgram: colours(256, 511),
    regs: [[0x2105, 0x01], [0x2107, 0x00], [0x210b, 0x02], [0x212c, 0x01], [0x2100, 0x80]],
    data: [code.data, { at: 0x058000, bytes: drawing }, bankBytes(0x028000, 0x8000)],
    code: `${code.code}\nnmi:\n  rti\nirq:\n  jml $00010c`,
  };
}

// ----- the SA-1 -----

// The SA-1's cartridge: its processor starts at 01:8000 (`second`), and the main processor's program runs in the work
// RAM (`main`), so that the two meet in the ROM only where a program means them to.
function sa1Cartridge(second: string, main: string, more: Partial<Cartridge> = {}): Cartridge {
  const code = inWram(0x400, 0x0f, `
    lda #$ff
    sta $2229
    lda #$80
    sta $2226
    lda #$5c
    sta $3000
    ldx #$8000
    stx $3001
    lda #$01
    sta $3003
    ldx #$3000
    stx $2203
    stz $2200
    ${main}`);
  return {
    ram: 0x20000, chip: { type: 0x35, mode: 0x23 }, regs: [[0x2100, 0x80]],
    ...more,
    data: [code.data, program(0x018000, `
      sei
      clc
      xce
      rep #$10
      sep #$20
      lda #$ff
      sta $222a
      lda #$80
      sta $2227
      ldx #$37ff
      txs
      pea $3000
      pld
      ldx #$0000
      stx $10
      lda #$41
      sta $12
      lda #$80
      sta $2210
      stz $2211
      ldy #$0000
      ${second}
    stopped:
      bra stopped
    ; Records the timer at 41:Y.
    mark:
      pha
      lda $2302
      sta [$10],y
      iny
      lda $2303
      sta [$10],y
      iny
      lda $2304
      sta [$10],y
      iny
      lda $2305
      sta [$10],y
      iny
      pla
      rts
      .org $01f000
    markl:
      jsr mark
      rtl`), ...(more.data ?? [])],
    code: `${code.code}\n${more.code ?? 'nmi:\n  rti\nirq:\n  jml $00010c'}`,
  };
}

// Instructions of each kind that differs in its bus cycles, with a record of the timer after each group; it returns
// by RTL. It is assembled for each memory that it runs in.
const sa1Instructions = (at: number): Block => program(at, `
    nop
    nop
    jsl $01f000
    jmp one
    nop
  one:
    jmp two
  two:
    nop
    jsl $01f000
    bra three
  three:
    bra four
    nop
  four:
    brl five
  five:
    sec
    bcc five
    bcs six
  six:
    jsl $01f000
    jsr sub
    jsr sub+1
    php
    jsl $01f000
    lda #^after
    pha
    pea after
    php
    rti
  after:
    plp
    jsl $01f000
    lda $008123
    lda $0f8124
    lda $c01235
    sta $400100
    lda $400100
    sta $6101
    lda $6101
    sta $3080
    lda $80
    sta $0081
    lda $4000
    lda $2301
    jsl $01f000
    rep #$20
    .a16
    lda $80
    inc $3080
    asl $80
    sta $410100-$10000
    inc $6102
    pha
    pla
    lda $6102
    pei ($80)
    plx
    tax
    lda $008000,x
    sep #$20
    .a8
    jsl $01f000
    phy
    phb
    rep #$20
    .a16
    lda #$0017
    ldx #$8200
    ldy #$3090
    mvn $01,$00
    lda #$0010
    ldx #$30a0
    ldy #$0200
    mvn $00,$40
    lda #$0010
    ldx #$0210
    ldy #$30bf
    mvp $40,$00
    sep #$20
    .a8
    plb
    ply
    jsl $01f000
    rtl
  sub:
    nop
    nop
    rts`);

// The code by which the SA-1 runs sa1Instructions in the ROM (bank 02), the I-RAM and the BW-RAM.
const SA1_INSTRUCTIONS = `
    jsl $028000
    jsl $003100
    jsl $420000`;
const SA1_COPIES = (): Block[] => [sa1Instructions(0x028000), { ...sa1Instructions(0x003100), at: 0x038000 }, { ...sa1Instructions(0x420000), at: 0x048000 }];
const SA1_COPY = `
    phy
    phb
    rep #$20
    .a16
    lda #$01ff
    ldx #$8000
    ldy #$3100
    mvn $03,$00
    lda #$01ff
    ldx #$8000
    ldy #$0000
    mvn $04,$42
    sep #$20
    .a8
    plb
    ply
    jsr mark`;

// The SA-1 alone: instructions in each memory with its timer read after each group; products, quotients and sums of
// products of random operands; bit fields of every length; the BW-RAM as pixels; protected writes; and blocks of the ROM.
function sa1Alone(): Cartridge {
  const next = sequence(601);
  const operands = Array.from({ length: 512 }, (_, k) => (k % 16 < 4 ? [0, 0x8000, 0x7fff, 0xffff, 1, 3][next() % 6] : next() & 0xffff));
  const megabyte = (n: number): Block => ({ at: (n * 0x20 + 0x11) << 16 | 0x8000, bytes: Array.from({ length: 16 }, () => next() & 0xff) });
  const loop = (name: string, control: number, results: number[]) => `
    lda #$${control.toString(16)}
    sta $2250
    ldx #$0000
  ${name}:
    lda $058000,x
    sta $2251
    lda $058001,x
    sta $2252
    lda $058002,x
    sta $2253
    lda $058003,x
    sta $2254
    ${results.map((a) => `lda $${a.toString(16)}\n    sta [$10],y\n    iny`).join('\n    ')}
    inx
    inx
    inx
    inx
    cpx #$0400
    bne ${name}`;
  return sa1Cartridge(`
    ${SA1_COPY}
    ${SA1_INSTRUCTIONS}
    ${loop('products', 0, [0x2306, 0x2307, 0x2308, 0x2309, 0x230a, 0x230b])}
    ${loop('quotients', 1, [0x2306, 0x2307, 0x2308, 0x2309])}
    ${loop('sums', 2, [0x2306, 0x2307, 0x2308, 0x2309, 0x230a, 0x230b])}
    jsr mark
    ldx #$0000
  fields:
    txa
    bit #$3f
    bne same
    phx
    rep #$20
    .a16
    txa
    lsr
    lsr
    lsr
    lsr
    tax
    sep #$20
    .a8
    lda $018000+places,x
    sta $2259
    lda $018001+places,x
    sta $225a
    lda $018002+places,x
    sta $225b
    plx
  same:
    lda $058000,x
    sta $2258
    lda $230c
    sta [$10],y
    iny
    lda $230d
    sta [$10],y
    iny
    inx
    cpx #$0180
    bne fields
    jsr mark
    ldx #$0000
  pixels:
    txa
    lsr
    and #$80
    sta $223f
    lda $058000,x
    sta $600400,x
    lda $600400,x
    sta [$10],y
    iny
    inx
    cpx #$0200
    bne pixels
    lda #$83
    sta $2225
    ldx #$0000
  window:
    lda $058100,x
    sta $6000,x
    lda $6000,x
    sta [$10],y
    iny
    inx
    cpx #$0040
    bne window
    lda #$02
    sta $2225
    lda $6000
    sta $6001
    jsr mark
    lda #$55
    sta $222a
    ldx #$0000
  guard:
    lda $058000,x
    sta $3200,x
    inx
    cpx #$0300
    bne guard
    ldx #$0000
  copy:
    lda $3200,x
    sta [$10],y
    iny
    inx
    cpx #$0300
    bne copy
    lda #$ff
    sta $222a
    stz $2227
    lda #$01
    sta $f0
  ready:
    lda $f1
    beq ready
    ldx #$0000
  shut:
    txa
    sta $400300,x
    inx
    cpx #$0200
    bne shut
    lda #$80
    sta $2227
    ldx #$0000
  blocks:
    ${[0x118000, 0x318000, 0x918000, 0xb18000, 0xc88000, 0xd88000, 0xe88000, 0xf88000].map((a) => `lda $${a.toString(16)},x\n    sta [$10],y\n    iny`).join('\n    ')}
    inx
    cpx #$0010
    bne blocks
    jsr mark
    lda #$01
    sta $f2
    jmp stopped
  places = *-$018000
    .long $058011, $c2f123, $003085, $400100, $006123, $500000, $002300, $f88000, $ffffff`, `
  shared:
    lda $30f0
    beq shared
    lda #$02
    sta $2228
    stz $2226
    lda #$03
    sta $2220
    lda #$82
    sta $2221
    lda #$01
    sta $2222
    lda #$80
    sta $2223
    lda #$01
    sta $30f1
  over:
    lda $30f2
    beq over
    ldx #$0000
  blocks:
    ${[0x118000, 0x318000, 0x918000, 0xb18000, 0xc88000, 0xd88000, 0xe88000, 0xf88000].map((a, k) => `lda $${a.toString(16)},x\n    sta $7e${(0x3000 + 16 * k).toString(16)},x`).join('\n    ')}
    inx
    cpx #$0010
    bne blocks
  forever:
    bra forever`, { data: [...SA1_COPIES(), { at: 0x058000, bytes: words(operands) }, megabyte(0), megabyte(1), megabyte(2), megabyte(3)] });
}

// The SA-1 beside the main processor. First it runs its instructions once for each way in which the main processor uses
// the memories they share: the I-RAM, the BW-RAM, the ROM, a program in the ROM, and DMA from all three. Then the
// interrupts: its timer's in each of its modes, its DMA's, and requests of each processor to the other, with SIV and
// SNV in place of the console's vectors; it records its timer in each, and the main processor the beam. Last it is
// held, and reset to another address.
function sa1Beside(): Cartridge {
  const timed = (control: number, hcnt: number, vcnt: number, body: string) => `
    stz $220a
    lda #$f0
    sta $220b
    lda #$${control.toString(16)}
    sta $2210
    ldx #$${hcnt.toString(16)}
    stx $2212
    ldx #$${vcnt.toString(16)}
    stx $2214
    stz $2211
    lda #$40
    sta $220a
    cli
    ldx #$0600
    ${body}
    sei`;
  const label = (() => { let n = 0; return () => `t${n++}`; })();
  const mixed = () => { const l = label(); return `${l}:\n    lda $3080\n    nop\n    lda $6200\n    clc\n    lda $008123\n    dex\n    bne ${l}`; };
  const moves = (control: number, source: number, target: number, length: number) => `
    lda #$${control.toString(16)}
    sta $2230
    ldx #$${(source & 0xffff).toString(16)}
    stx $2232
    lda #$${(source >> 16).toString(16)}
    sta $2234
    ldx #$${length.toString(16)}
    stx $2238
    ldx #$${(target & 0xffff).toString(16)}
    stx $2235
    lda #$${(target >> 16).toString(16)}
    sta $2237
    jsr mark`;
  return sa1Cartridge(`
    ${SA1_COPY}
    ${[1, 2, 3, 4, 5].map((k) => `${SA1_INSTRUCTIONS}
    ${moves(0x84, 0x008000, 0x401000, 0x101)}
    ${moves(0x80, 0xc08123, 0x003400, 0x7f)}
    ${moves(0x81, 0x401011, 0x003480, 0x7f)}
    ${moves(0x86, 0x003401, 0x401200, 0xff)}
    lda #$0${k}
    sta $f0`).join('\n')}
    lda #$5c
    sta $3008
    sta $300c
    ldx #service
    stx $3009
    stx $300d
    lda #$01
    sta $300b
    sta $300f
    ${timed(0x01, 100, 0, mixed())}
    ${timed(0x01, 0, 0, mixed())}
    ${timed(0x02, 0, 40, mixed())}
    ${timed(0x03, 200, 30, mixed())}
    ${timed(0x83, 300, 5, mixed())}
    ${timed(0x81, 500, 0, `waits:\n    wai\n    dex\n    cpx #$05e0\n    bne waits`)}
    stz $220a
    lda #$f0
    sta $220b
    lda #$20
    sta $220a
    cli
    ${moves(0x84, 0x008000, 0x401000, 0x21)}
    nop
    ${moves(0x86, 0x003401, 0x401200, 0x20)}
    lda #$b0
    sta $220a
    lda #$80
    sta $2210
    ldx $f4
    stx $220c
    stx $220e
    lda #$06
    sta $f0
  beside:
    inx
    nop
    lda $3080
    sec
    lda $6200
    tax
    lda $0081
    lda $f1
    beq beside
  asleep:
    wai
    lda $f1
    cmp #$02
    bne asleep
    sei
    sty $14
  spin:
    inc $f2
    bra spin
  service:
    pha
    jsr mark
    lda $2301
    sta [$10],y
    iny
    lda #$f0
    sta $220b
    lda $f3
    inc
    sta $f3
    and #$0f
    ora #$d0
    sta $2209
    pla
    rti
    .org $01e000
    clc
    xce
    rep #$10
    sep #$20
    lda #$ff
    sta $222a
    ldx #$37ff
    txs
    pea $3000
    pld
    ldy $14
    jsr mark
    lda $f2
    lda #$07
    sta $f0`, `
    ldx #$300c
    stx $2205
    ldx #$3008
    stx $2207
    ldx #service
    stx $30f4
    stz $30
    stz $31
    ldx #$0000
  first:
    lda $3700,x
    lda $30f0
    beq first
  second:
    lda $6123
    sta $6124
    lda $401000
    lda $30f0
    cmp #$02
    bne second
  third:
    ldx #$0040
  rom:
    lda $008123,x
    lda $c08123
    dex
    bne rom
    lda $30f0
    cmp #$03
    bne third
    jsl $0e8000
  fifth:
    ${dma(0, 0x80, 0x003000, 0x80).join('\n')}
    ${dma(0, 0x80, 0x400000, 0x80).join('\n')}
    ${dma(0, 0x80, 0x058000, 0x80).join('\n')}
    lda $30f0
    cmp #$05
    bne fifth
  sixth:
    ldx #$0100
  still:
    dex
    bne still
    lda $30f0
    cmp #$06
    bne sixth
    lda #$a0
    sta $2202
    sta $2201
    lda #$80
    sta $4200
    cli
    stz $32
    ldx #$0000
  ask:
    lda $32
    and #$0f
    ora #$80
    sta $2200
    ldx $32
  pause:
    nop
    inx
    clc
    lda $3080
    cpx #$0180
    bne pause
    lda $32
    and #$0f
    ora #$10
    sta $2200
    ldx #$0100
  rest:
    nop
    tay
    clc
    lda $400200
    dex
    bne rest
    lda $32
    cmp #$20
    bne on
    lda #$01
    sta $30f1
  on:
    inc $32
    lda $32
    cmp #$38
    bne ask
    lda #$02
    sta $30f1
    lda #$80
    sta $2200
    wai
    sei
    stz $4200
    ldx #$0200
  let:
    dex
    bne let
    lda #$40
    sta $2200
    ldx #$0100
  held:
    dex
    bne held
    lda $30f2
    sta $34
    stz $2200
    ldx #$0100
  free:
    dex
    bne free
    lda #$20
    sta $2200
    ldx #$e000
    stx $3001
    ldx #$0010
  reset2:
    dex
    bne reset2
    stz $2200
  over:
    lda $30f0
    cmp #$07
    bne over
  forever:
    bra forever
  service:
    pha
    phx
    ldx $30
    lda $2137
    lda $213f
    ${[0x213c, 0x213c, 0x213d, 0x213d, 0x2300].map((r) => `lda $${r.toString(16)}\n    sta $7e3000,x\n    inx`).join('\n    ')}
    stx $30
    lda #$a0
    sta $2202
    plx
    pla
    rti`, {
    data: [...SA1_COPIES(), bankBytes(0x058000, 0x8000), program(0x0e8000, `
  fourth:
    lda $30f0
    nop
    cmp #$04
    bne fourth
    rtl`)],
  });
}

// The SA-1's conversion of bitmaps to tiles, at 8, 4 and 2 bits a pixel. It draws in the BW-RAM through its window of
// pixels; the main processor reads the bitmap by DMA while the chip converts it, to the work RAM and to VRAM for the
// picture (4 bits a pixel, and 2 on BG3); then the chip converts tiles from the pixels in BRF.
function sa1Pictures(): Cartridge {
  const picture = (depth: number, size: number, length: number) => `
    lda #$${((size << 2) | depth).toString(16)}
    sta $2231
    ldx #$2000
    stx $2232
    lda #$40
    sta $2234
    ldx #$0400
    stx $2235
  ready${depth}:
    lda $2300
    and #$20
    beq ready${depth}
    ${dma(0, 0x80, 0x402000, length).join('\n')}
    lda #$80
    sta $2231
    lda #$20
    sta $2202`;
  const tiles = (depth: number, port: number, length: number) => `
    ldx #$${port.toString(16)}
    stx $2116
    lda #$${(0x14 | depth).toString(16)}
    sta $2231
    ldx #$2000
    stx $2232
    lda #$40
    sta $2234
    ldx #$0400
    stx $2235
    ${dma(1, 0x18, 0x402000, length).join('\n')}
    lda #$80
    sta $2231`;
  return sa1Cartridge(`
    lda #$b0
    sta $2230
    ldx #$0000
  draw:
    rep #$20
    .a16
    txa
    lsr
    lsr
    lsr
    lsr
    lsr
    lsr
    lsr
    sta $20
    txa
    eor $20
    sep #$20
    .a8
    lsr
    lsr
    lsr
    sta $604000,x
    inx
    bne draw
    jsr mark
    lda #$01
    sta $f0
  taken:
    lda $f1
    beq taken
    ${[0, 1, 2].map((depth) => `
    lda #$a0
    sta $2230
    lda #$0${depth}
    sta $2231
    ldx #$0400
    stx $2235
    ldx #$0000
  row${depth}:
    lda $058000,x
    sta $2240
    lda $058001,x
    sta $2241
    lda $058002,x
    sta $2242
    lda $058003,x
    sta $2243
    lda $058004,x
    sta $2244
    lda $058005,x
    sta $2245
    lda $058006,x
    sta $2246
    lda $058007,x
    sta $2247
    lda $058008,x
    sta $2248
    lda $058009,x
    sta $224f
    ${Array(8).fill('inx').join('\n    ')}
    cpx #$0040
    bne row${depth}
    stz $2230
    ldx #$0000
  keep${depth}:
    lda $3400,x
    sta [$10],y
    iny
    inx
    cpx #$0080
    bne keep${depth}`).join('\n')}`, `
  drawn:
    lda $30f0
    beq drawn
    ldx #$3000
    stx $2181
    lda #$01
    sta $2183
    ${picture(0, 3, 0x1000)}
    ${picture(1, 4, 0x1000)}
    ${picture(2, 5, 0x1000)}
    ${tiles(1, 0x2000, 0x6000)}
    ${tiles(2, 0x6000, 0x3000)}
    lda #$01
    sta $30f1
    lda #$0f
    sta $2100
  forever:
    bra forever`, {
    data: [bankBytes(0x058000, 0x8000)],
    vram: [[0x0000, Array.from({ length: 1024 }, (_, i) => Math.min(i, 767))], [0x0400, Array.from({ length: 1024 }, (_, i) => Math.min(i, 767) | 0x0400)]],
    cgram: colours(256, 611),
    regs: [[0x2105, 0x01], [0x2107, 0x00], [0x2109, 0x04], [0x210b, 0x02], [0x210c, 0x06], [0x212c, 0x05], [0x2100, 0x80]],
  });
}

// The uPD7725's program for the runs with it, which is UGM's own (Nintendo's DSP-1 to DSP-4 have others). With `pairs`,
// it first runs pairs of instructions: for each, it takes ten words from the console (the address of the pair, A, B, K,
// L, TR, TRB, DP, RP and the RAM's word at DP), runs an OP and an RT made from the sequence, and gives fifteen: A, B, K,
// L, TR, TRB, DP, RP, SR, and the flags of A and B as each of the 24 conditions on them sees them; then, asked for the
// address `rest`, its RAM. After that, and without `pairs` at once: the conditions on DP and those that never change,
// calls nested as deep as the stack, SR as each of its bits is written, DR used by 8 bits and by 16; and for ever a
// count that DR follows, so that what the console reads there tells how much time has passed for the chip.
const DSP_PAIRS = 700;
const DSP_RUNS = 1600;
const DSP_FLAGS = [
  ['jnca', 'jnza', 'jnova0', 'jnova1'], ['jnsa0', 'jnsa1', 'jncb', 'jnzb'], ['jnovb0', 'jnovb1', 'jnsb0', 'jnsb1'],
  ['jca', 'jza', 'jova0', 'jova1'], ['jsa0', 'jsa1', 'jcb', 'jzb'], ['jovb0', 'jovb1', 'jsb0', 'jsb1'],
];
const DSP_SR = [0x0001, 0x0002, 0x0080, 0x0100, 0x0200, 0x0800, 0x2000, 0x4000, 0x937c, 0xffff, 0x0400, 0x6b83, 0x0000];
function dspProgram(pairs: boolean): { bytes: Uint8Array; labels: Map<string, number> } {
  const next = sequence(801);
  let n = 0;
  const label = (): string => `l${n++}`;
  // The console has used DR.
  const used = () => { const l = label(); return [l, jump('jrqm', l)]; };
  const give = (from: string) => [move('dr', from), ...used()];
  // 1 if the condition holds, else 0.
  const tell = (condition: string) => {
    const [yes, end] = [label(), label()];
    return [jump(condition, yes), load('dr', 0), jump('jmp', end), yes, load('dr', 1), end, ...used()];
  };
  // The conditions on the flags, four at a time in DP's high half: a 1 where one does not hold.
  const flagWord = (four: string[]) => [
    load('dp', 0),
    ...four.flatMap((c, k) => { const l = label(); return [jump(c, l), move('non', 'trb', { dph: 1 << k }), l]; }),
    ...give('dp'),
  ];
  const operation = (): [string, string, Operation] => {
    const r = next();
    const q = next();
    const src = ['trb', 'a', 'b', 'tr', 'dp', 'rp', 'ro', 'sgn', 'drnf', 'sr', 'sim', 'sil', 'k', 'l', 'mem', 'mem'][r & 15];
    const dst = ['non', 'a', 'b', 'tr', 'dp', 'rp', 'sol', 'som', 'k', 'klr', 'klm', 'l', 'trb', 'mem', 'non', 'non'][(r >>> 4) & 15];
    return [dst, src, { alu: (r >>> 8) & 15, acc: (r >>> 12) & 1, p: (r >>> 13) & 3, dpl: q & 3, dph: (q >>> 2) & 15, rpdcr: (q >>> 6) & 1 }];
  };
  const table = Array.from({ length: 1024 }, () => next() & 0xffff);
  const first = [
    'more', move('non', 'dr'),
    ...['sol', 'a', 'b', 'k', 'l', 'tr', 'trb', 'dp', 'rp'].flatMap((to) => [...used(), move(to, 'dr')]), ...used(), move('mem', 'drnf'),
    jump('call', 'go'),
    ...['a', 'b', 'k', 'l', 'tr', 'trb', 'dp', 'rp', 'sr'].flatMap(give), ...DSP_FLAGS.flatMap(flagWord),
    jump('jmp', 'more'),
    'go', JMPSO,
    'rest', load('a', 0), load('tr', 0x100),
    'cell', move('dp', 'a'), ...give('mem'), move('non', 'trb', { alu: 9 }), move('b', 'a'),
    move('non', 'tr', { alu: 3, acc: 1 }), jump('jnzb', 'cell'),
  ];
  const depth = pairs ? 15 : 16; // `rest` was reached by a call
  return assembleUpd7725([
    load('sr', 0),
    ...(pairs ? first : []),
    load('dp', 0), 'low', ...['jdpl0', 'jdpln0', 'jdplf', 'jdplnf'].flatMap(tell), move('non', 'trb', { dpl: 1 }), jump('jdpln0', 'low'),
    ...['jnsiak', 'jsiak', 'jnsoak', 'jsoak', 'jnrqm', 'jrqm'].flatMap(tell),
    load('a', 0), jump('call', 'deep0'), ...give('a'), jump('hcall', 'far'), jump('hjmp', 'on'),
    ...Array.from({ length: depth }, (_, k) => [
      `deep${k}`, move('non', 'trb', { alu: 9 }), ...(k + 1 < depth ? [jump('call', `deep${k + 1}`)] : []), back('non', 'trb', { alu: 9 }),
    ]).flat(),
    'far', load('dr', 0x1234), ...used(), back('tr', 'a'),
    'on', ...give('tr'),
    ...DSP_SR.flatMap((v) => [load('sr', v), ...give('sr')]),
    // A byte that DR takes by 8 bits changes its low half only.
    load('dr', 0xa55a), load('sr', 0x0400), ...used(), move('tr', 'drnf'), load('sr', 0), ...give('tr'),
    load('sr', 0x0400), load('a', 0),
    'count', move('dr', 'a', { alu: 9 }), jump('jmp', 'count'),
    ...(pairs ? ['pairs', ...Array.from({ length: DSP_PAIRS }, () => [move(...operation()), back(...operation())]).flat()] : []),
  ], table);
}

// The main processor's side: it waits for RQM before each word, and keeps the words that the chip gives for the pairs
// from 7F:0000, and what follows them from 7E:2000: each word's halves, with the high half of SR before, between and
// after them; then the bytes of the count, read after waits of 0 to 7 steps, with a write to SR, which does nothing,
// among them. `dr` and `sr` are the addresses of the chip's registers.
function dspCode(dr: number, sr: number, pairs: boolean): string {
  const at = (n: number): string => `$${n.toString(16).padStart(6, '0')}`;
  const poll = (l: string): string[] => [`${l}:`, `  lda.l ${at(sr)}`, `  bpl ${l}`];
  const keep = (from: number): string[] => [`  lda.l ${at(from)}`, '  sta $2000,y', '  iny'];
  const wide = (lines: string[]): string[] => ['  rep #$20', '  .a16', ...lines, '  sep #$20', '  .a8'];
  // n words from the inputs to the chip, and n words from the chip to 7F.
  const give = (l: string, n: number): string[] => [
    `  lda #${n}`, '  sta $14', ...poll(l), ...wide(['  lda [$10],y', `  sta.l ${at(dr)}`, '  iny', '  iny']), '  dec $14', `  bne ${l}`,
  ];
  const take = (l: string, n: number): string[] => [
    `  lda #${n & 0xff}`, '  sta $14', ...poll(l), ...wide([`  lda.l ${at(dr)}`, '  sta.l $7f0000,x', '  inx', '  inx']), '  dec $14', `  bne ${l}`,
  ];
  const words = 16 * 4 + 6 + 1 + 1 + 1 + DSP_SR.length;
  return [
    ...(pairs ? [
      '  ldx #$8000', '  stx $10', '  lda #$01', '  sta $12', `  ldx #${DSP_RUNS}`, '  stx $16', '  ldx #$0000', '  ldy #$0000',
      'pair:', ...give('inputs', 10), ...take('outputs', 15), ...wide(['  dec $16']), '  bne pair',
      ...give('ends', 10), ...take('cells', 256),
    ] : []),
    '  lda #$7e', '  pha', '  plb', '  ldx #$0000', '  ldy #$0000',
    'word:', ...poll('ready'), ...keep(sr), ...keep(dr), ...keep(sr), '  and #$10', '  beq whole', ...keep(dr), ...keep(sr),
    'whole:', '  inx', `  cpx #${words}`, '  bne word',
    ...poll('half'), '  lda #$c3', `  sta.l ${at(dr)}`, ...poll('merged'), ...keep(dr), ...keep(dr),
    '  ldx #$0000',
    'count:', '  txa', '  and #$07', '  beq now', 'later:', '  dec a', '  bne later',
    'now:', ...keep(dr), ...keep(sr), '  lda #$ff', `  sta.l ${at(sr)}`, '  inx', '  cpx #512', '  bne count',
    '  lda #$00', '  pha', '  plb',
  ].join('\n');
}

// Pairs of the uPD7725's instructions, on a LoROM board.
function dspInstructions(): Cartridge {
  const { bytes, labels } = dspProgram(true);
  const next = sequence(802);
  const at = labels.get('pairs')!;
  const inputs = Array.from({ length: DSP_RUNS }, (_, k) => [
    at + 2 * (k < DSP_PAIRS ? k : next() % DSP_PAIRS),
    ...Array.from({ length: 9 }, () => {
      const r = next();
      return [0, 1, 0x7fff, 0x8000, 0xffff][r >>> 28] ?? r & 0xffff;
    }),
  ]).flat();
  return {
    chip: { type: 0x03, file: bytes }, regs: [[0x2100, 0x80]],
    data: [{ at: 0x018000, bytes: words([...inputs, labels.get('rest')!, ...new Array(9).fill(0)]) }],
    code: dspCode(0x308000, 0x30c000, true),
  };
}

// The uPD7725 on the other boards: what follows the pairs, after the board's map is read around the chip.
function dspBoard(layout: Layout, ram: number, dr: number, sr: number, data: Block[], writes: number[], reads: number[]): Cartridge {
  const c = ramCartridge(layout, ram, data, writes, reads);
  return { ...c, chip: { type: ram === 0 ? 0x03 : 0x05, file: dspProgram(false).bytes }, code: `${c.code}\n${dspCode(dr, sr, false)}` };
}

// Raster effects: an H IRQ on every line (HTIME 0x60) whose handler latches the counters, reads OPVCT three times
// (low byte, high bit, low byte) and writes the last (the line) to the fixed colour, to BG1's horizontal scroll and,
// from line 100, to the brightness, mid-line. It writes nothing to WRAM but its stack: ares's processor may have run past the
// frame's end when ares takes WRAM.
function raster(): Cartridge {
  return {
    vram: [[0x0000, tileMap(0x400, 256, 8, 161)], [0x2000, tiles(256, 4, 162)]],
    cgram: colours(256, 163),
    regs: [
      [0x2105, 0x01], [0x2107, 0x00], [0x210b, 0x02], [0x212c, 0x01], [0x2130, 0x00], [0x2131, 0x21],
      [0x4207, 0x60], [0x4208, 0x00], [0x2100, 0x0f],
    ],
    code: [
      '  lda #$10', '  sta $4200', '  cli',
      'rl:', '  bra rl',
      'irq:', '  pha', '  lda $4211', '  lda $2137', '  lda $213d', '  lda $213d', '  lda $213d', '  sta $2132', '  sta $210d', '  stz $210d',
      '  cmp #$64', '  bcc ir1', '  and #$0f', '  sta $2100',
      'ir1:', '  pla', '  rti',
      'nmi:', '  rti',
    ].join('\n'),
  };
}

// UGM's test card, which Play serves (machines/snes/setups.json): in mode 1, BG1 shows columns of colours 0 to 15
// by rows of palettes 0 to 6 (each 4-bit tile one solid colour; palette p's colour i is red 2i, green 4p + 3, blue
// 31 - 2i; colour 0 is transparent and shows the backdrop, dark blue), 8 objects of 16 x 16 (concentric squares in 4 colours) along a diagonal over them; then
// the 5A22 sends the sound unit the program of the sound run, which keys two voices on again and again, without the
// echo and at a quarter of the main volume.
function testCardCartridge(): Cartridge {
  const cgram = new Array(256).fill(0);
  cgram[0] = 8 << 10;
  for (let p = 0; p < 8; p++) for (let i = 1; i < 16; i++) cgram[16 * p + i] = (2 * i) | ((4 * p + 3) << 5) | ((31 - 2 * i) << 10);
  [0x7fff, 0x03ff, 0x7c1f, 0x0010].forEach((c, i) => { cgram[129 + i] = c; });
  const solid = Array.from({ length: 16 }, (_, k) => tileWords(new Array(64).fill(k), 4)).flat();
  const map = Array.from({ length: 1024 }, (_, i) => (((i & 31) >> 1) & 15) | ((((i >> 5) >> 2) & 7) << 10));
  // The objects' 16 x 16 tile: four 8 x 8 tiles (0, 1, 16, 17), concentric squares from the centre.
  const square = (tx: number, ty: number) => tileWords(Array.from({ length: 64 }, (_, i) => {
    const x = tx * 8 + (i & 7);
    const y = ty * 8 + (i >> 3);
    return 1 + (Math.floor(Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) / 2) & 3);
  }), 4);
  const objectTiles = new Array(16 * 32).fill(0);
  [[0, 0, 0], [1, 1, 0], [16, 0, 1], [17, 1, 1]].forEach(([n, tx, ty]) => square(tx, ty).forEach((w, j) => { objectTiles[16 * n + j] = w; }));
  const oam: number[] = [];
  for (let k = 0; k < 128; k++) oam.push(...(k < 8 ? [24 + 28 * k, 16 + 24 * k, 0, 0x30] : [0, 240, 0, 0]));
  oam.push(0xaa, 0xaa, ...new Array(30).fill(0));
  // The sound run's S-DSP registers without the echo, at a quarter of its main volume.
  const dsp = spcRegisters(false).map((v, i, all) => (i % 2 === 1 && (all[i - 1] === 0x0c || all[i - 1] === 0x1c) ? 0x20 : v));
  const s = sound(0x0f8000, dsp);
  return {
    vram: [[0x0000, map], [0x2000, solid], [0x6000, objectTiles]],
    cgram,
    oam,
    regs: [[0x2101, 0x03], [0x2105, 0x01], [0x2107, 0x00], [0x210b, 0x02], [0x212c, 0x11], [0x2100, 0x0f]],
    data: s.data,
    code: s.code,
  };
}

// UGM's test card, as the file of a LoROM cartridge.
export function testCard(): Uint8Array {
  return build(testCardCartridge());
}

export type Run = { name: string; cartridge: () => Cartridge; frames: number; lines: 224 | 239; buttons: number };

export const RUNS: Run[] = [
  {
    name: 'mode 0: four backgrounds of 2-bit tiles, maps of 64 x 32, 32 x 64, 32 x 32 and 64 x 64 entries, 16 x 16 tiles on BG3, scrolls',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [
        [0x0000, tileMap(0x800, 128, 8, 1)], [0x0800, tileMap(0x800, 128, 8, 2)], [0x1000, tileMap(0x400, 128, 8, 3)],
        [0x1800, tileMap(0x1000, 128, 8, 4)], [0x4000, tiles(128, 2, 5)], [0x5000, tiles(256, 2, 6)],
      ],
      cgram: colours(128, 7),
      regs: [
        [0x2105, 0x40], [0x2107, 0x01], [0x2108, 0x0a], [0x2109, 0x10], [0x210a, 0x1b], [0x210b, 0x44], [0x210c, 0x55],
        [0x210d, 13], [0x210d, 0], [0x210e, 7], [0x210e, 0], [0x210f, 0x30], [0x210f, 0x01], [0x2110, 0xf0], [0x2110, 0x00],
        [0x2111, 3], [0x2111, 0], [0x2112, 0x99], [0x2112, 0], [0x2113, 0x40], [0x2113, 0x02], [0x2114, 0x22], [0x2114, 0x01],
        [0x212c, 0x0f], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'mode 1: two backgrounds of 4-bit tiles and one of 2-bit tiles with its priority bit, 128 objects of 16 x 16 and 32 x 32 (more than 32 on some lines)',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [
        [0x0000, tileMap(0x1000, 256, 8, 11)], [0x1000, tileMap(0x400, 256, 8, 12)], [0x1400, tileMap(0x400, 128, 8, 13)],
        [0x2000, tiles(256, 4, 14)], [0x4000, tiles(128, 2, 15)], [0x6000, tiles(512, 4, 16)],
      ],
      cgram: colours(256, 17),
      oam: objects(18, 0x0f),
      regs: [
        [0x2101, 0x63], [0x2105, 0x09], [0x2107, 0x03], [0x2108, 0x10], [0x2109, 0x14], [0x210b, 0x22], [0x210c, 0x04],
        [0x210d, 0x21], [0x210d, 0x00], [0x210e, 0x80], [0x210e, 0x01], [0x210f, 0x05], [0x210f, 0x00], [0x2110, 0x11], [0x2110, 0x00],
        [0x2111, 0x77], [0x2111, 0x00], [0x2112, 0x00], [0x2112, 0x00], [0x212c, 0x17], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'mode 1 objects of 8 x 8 and 64 x 64, the second name table, OAM priority rotation (OAMADDH bit 7), objects past the left and right edges',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, tileMap(0x400, 64, 8, 21)], [0x2000, tiles(64, 4, 22)], [0x4000, tiles(1024, 4, 23)]],
      cgram: colours(256, 24),
      oam: objects(25, 0x1f),
      regs: [
        [0x2101, 0xaa], [0x2102, 0x40], [0x2103, 0x80], [0x2105, 0x01], [0x2107, 0x00], [0x210b, 0x02], [0x212c, 0x11],
        [0x2100, 0x0c],
      ],
    }),
  },
  {
    name: 'mode 2: offset-per-tile from BG3\'s map moving BG1 and BG2 by columns, horizontally and vertically',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [
        [0x0000, tileMap(0x800, 256, 8, 31)], [0x0800, tileMap(0x400, 256, 8, 32)],
        [0x0c00, offsets(0x400, 33, 0x6000)], [0x2000, tiles(256, 4, 34)],
      ],
      cgram: colours(256, 35),
      regs: [
        [0x2105, 0x02], [0x2107, 0x01], [0x2108, 0x08], [0x2109, 0x0c], [0x210b, 0x22],
        [0x210d, 0x13], [0x210d, 0x00], [0x210e, 0x05], [0x210e, 0x00], [0x210f, 0x40], [0x210f, 0x00], [0x2110, 0x03], [0x2110, 0x00],
        [0x2111, 0x08], [0x2111, 0x00], [0x2112, 0x00], [0x2112, 0x00], [0x212c, 0x03], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'mode 3: BG1 of 8-bit tiles in direct colour, BG2 of 4-bit tiles, 16 x 16 tiles on BG1',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, tileMap(0x400, 256, 8, 41)], [0x0400, tileMap(0x400, 256, 8, 42)], [0x2000, tiles(256, 8, 43)], [0x6000, tiles(256, 4, 44)]],
      cgram: colours(256, 45),
      regs: [
        [0x2105, 0x13], [0x2107, 0x00], [0x2108, 0x04], [0x210b, 0x62], [0x2130, 0x01],
        [0x210d, 0x31], [0x210d, 0x00], [0x210e, 0x09], [0x210e, 0x00], [0x212c, 0x03], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'mode 4: offset-per-tile from BG3\'s map choosing horizontal or vertical by entry, BG1 of 8-bit tiles, BG2 of 2-bit tiles',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [
        [0x0000, tileMap(0x400, 256, 8, 51)], [0x0400, tileMap(0x400, 256, 8, 52)], [0x0800, offsets(0x400, 53, 0xe000)],
        [0x2000, tiles(256, 8, 54)], [0x6000, tiles(256, 2, 55)],
      ],
      cgram: colours(256, 56),
      regs: [
        [0x2105, 0x04], [0x2107, 0x00], [0x2108, 0x04], [0x2109, 0x08], [0x210b, 0x62],
        [0x210d, 0x07], [0x210d, 0x00], [0x210e, 0x02], [0x210e, 0x00], [0x210f, 0x11], [0x210f, 0x00],
        [0x212c, 0x03], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'mode 5: two backgrounds of high-resolution tiles (4-bit and 2-bit), main and sub screens, objects',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, tileMap(0x800, 512, 8, 61)], [0x0800, tileMap(0x400, 256, 8, 62)], [0x2000, tiles(512, 4, 63)], [0x5000, tiles(256, 2, 64)], [0x6000, tiles(256, 4, 65)]],
      cgram: colours(256, 66),
      oam: objects(67, 0x07),
      regs: [
        [0x2101, 0x03], [0x2105, 0x05], [0x2107, 0x01], [0x2108, 0x08], [0x210b, 0x52],
        [0x210d, 0x0b], [0x210d, 0x00], [0x210e, 0x03], [0x210e, 0x00], [0x212c, 0x11], [0x212d, 0x02], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'mode 6: offset-per-tile on one background of high-resolution 4-bit tiles; mode 1 with pseudo-high resolution (SETINI bit 3)',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, tileMap(0x400, 256, 8, 71)], [0x0800, offsets(0x400, 72, 0x2000)], [0x2000, tiles(512, 4, 73)], [0x0400, tileMap(0x400, 256, 8, 74)]],
      cgram: colours(256, 75),
      regs: [
        [0x2105, 0x06], [0x2107, 0x00], [0x2109, 0x08], [0x210b, 0x02],
        [0x210d, 0x05], [0x210d, 0x00], [0x212c, 0x01], [0x212d, 0x01], [0x2100, 0x0f],
      ],
      code: wait(1) + regsCode([[0x2105, 0x01], [0x2108, 0x04], [0x210b, 0x22], [0x2133, 0x08], [0x212c, 0x01], [0x212d, 0x02]]),
    }),
  },
  {
    name: 'mode 7: a rotation and scaling about a centre, with scrolls and the screen flipped; outside the map, tile 0 (M7SEL bits 7..6 = 3)',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, mode7(81)]],
      cgram: colours(256, 82),
      regs: [
        [0x2105, 0x07], [0x211a, 0xc3], [0x211b, 0xd0], [0x211b, 0x00], [0x211c, 0x80], [0x211c, 0x00], [0x211d, 0x80], [0x211d, 0xff],
        [0x211e, 0xd0], [0x211e, 0x00], [0x211f, 0x80], [0x211f, 0x00], [0x2120, 0x70], [0x2120, 0x00],
        [0x210d, 0x10], [0x210d, 0x00], [0x210e, 0x08], [0x210e, 0x00], [0x212c, 0x01], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'mode 7: the map repeated (M7SEL bits 7..6 = 0) and transparent outside it (2), with EXTBG on BG2, and a scale below 1',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, mode7(91)]],
      cgram: colours(256, 92),
      regs: [
        [0x2105, 0x07], [0x211a, 0x00], [0x211b, 0x40], [0x211b, 0x02], [0x211c, 0x20], [0x211c, 0x00], [0x211d, 0xe0], [0x211d, 0xff],
        [0x211e, 0x40], [0x211e, 0x02], [0x211f, 0x80], [0x211f, 0x00], [0x2120, 0x80], [0x2120, 0x00],
        [0x210d, 0x40], [0x210d, 0x00], [0x210e, 0x30], [0x210e, 0x00], [0x212c, 0x01], [0x2100, 0x0f],
      ],
      code: wait(1) + regsCode([[0x211a, 0x80], [0x2133, 0x40], [0x212c, 0x03]]),
    }),
  },
  {
    name: 'windows and colour math: two windows on every layer with each logic, the colour window, the sub screen and the fixed colour, added, subtracted and halved',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [
        [0x0000, tileMap(0x400, 256, 8, 101)], [0x0400, tileMap(0x400, 256, 8, 102)], [0x0800, tileMap(0x400, 128, 8, 103)],
        [0x2000, tiles(256, 4, 104)], [0x4000, tiles(128, 2, 105)], [0x6000, tiles(256, 4, 106)],
      ],
      cgram: colours(256, 107),
      oam: objects(108, 0x07),
      regs: [
        [0x2101, 0x03], [0x2105, 0x01], [0x2107, 0x00], [0x2108, 0x04], [0x2109, 0x08], [0x210b, 0x22], [0x210c, 0x04],
        [0x2123, 0x3a], [0x2124, 0xc9], [0x2125, 0xb3], [0x2126, 0x30], [0x2127, 0xa0], [0x2128, 0x60], [0x2129, 0xe8],
        [0x212a, 0x6c], [0x212b, 0x09], [0x212c, 0x13], [0x212d, 0x04], [0x212e, 0x13], [0x212f, 0x04],
        [0x2130, 0x12], [0x2131, 0x73], [0x2132, 0x2a], [0x2132, 0x45], [0x2132, 0x9c], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'colour math subtracted and halved against the fixed colour, outside the colour window, brightness 9',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, tileMap(0x400, 256, 8, 111)], [0x0400, tileMap(0x400, 256, 8, 112)], [0x2000, tiles(256, 4, 113)]],
      cgram: colours(256, 114),
      oam: objects(115, 0x07),
      regs: [
        [0x2101, 0x03], [0x2105, 0x01], [0x2107, 0x00], [0x2108, 0x04], [0x210b, 0x22],
        [0x2125, 0x20], [0x2126, 0x58], [0x2127, 0xc0], [0x2128, 0x10], [0x2129, 0x40], [0x212b, 0x04],
        [0x212c, 0x13], [0x212d, 0x00], [0x2130, 0x20], [0x2131, 0xd5], [0x2132, 0xe7], [0x2100, 0x09],
      ],
    }),
  },
  {
    name: 'mosaic of sizes 4 and 16 on backgrounds in modes 1 and 7, with the mosaic\'s start line set mid-frame',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, tileMap(0x400, 256, 8, 121)], [0x0400, tileMap(0x400, 128, 8, 122)], [0x2000, tiles(256, 4, 123)], [0x4000, tiles(128, 2, 124)]],
      cgram: colours(256, 125),
      regs: [
        [0x2105, 0x01], [0x2106, 0x35], [0x2107, 0x00], [0x2108, 0x04], [0x210b, 0x22], [0x210c, 0x04],
        [0x210d, 0x03], [0x210d, 0x00], [0x212c, 0x07], [0x2100, 0x0f],
      ],
    }),
  },
  {
    name: 'HDMA: BG1\'s scroll by line (mode 2, two registers written twice), CGRAM by line (indirect, mode 3), the fixed colour by line with repeated entries, and a window\'s edges',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, tileMap(0x400, 256, 8, 131)], [0x0400, tileMap(0x400, 256, 8, 132)], [0x2000, tiles(256, 4, 133)]],
      cgram: colours(256, 134),
      regs: [
        [0x2105, 0x01], [0x2107, 0x00], [0x2108, 0x04], [0x210b, 0x22], [0x212c, 0x03], [0x2123, 0x02], [0x2126, 0x10], [0x2127, 0x80],
        [0x212e, 0x01], [0x2131, 0x22], [0x2130, 0x00], [0x2100, 0x0f],
      ],
      hdma: [
        { channel: 1, control: 0x03, target: 0x0d, table: scrollTable() },
        { channel: 2, control: 0x43, target: 0x21, table: [0x90, 0x00, 0x00, 0x8c, 0x04, 0x00, 0x00], indirect: cgramWrites(140) },
        { channel: 3, control: 0x00, target: 0x32, table: fixedTable() },
        { channel: 4, control: 0x01, target: 0x26, table: windowTable() },
      ],
    }),
  },
  {
    name: 'overscan (SETINI bit 2): 239 lines, with objects on the lines past 224',
    frames: 3, lines: 239, buttons: 0,
    cartridge: () => ({
      vram: [[0x0000, tileMap(0x400, 256, 8, 141)], [0x2000, tiles(256, 4, 142)], [0x6000, tiles(512, 4, 143)]],
      cgram: colours(256, 144),
      oam: objects(145, 0x0f),
      regs: [[0x2101, 0x03], [0x2105, 0x01], [0x2107, 0x00], [0x210b, 0x02], [0x2133, 0x04], [0x212c, 0x11], [0x2100, 0x0f]],
    }),
  },
  {
    name: 'the 5A22\'s timing: multiplier, divider, counter latches, DMA, loops at 2.68 and 3.58 MHz with HDMA, H/V and V IRQs, controller reads by hand and automatic, NMI',
    frames: 6, lines: 224, buttons: 0x999,
    cartridge: () => ({ regs: [[0x2100, 0x80]], code: timing() }),
  },
  {
    name: 'the sound unit: a program sent through the ports by the boot ROM\'s protocol and started, its timers and the S-DSP with echo, and the main processor reading port 0',
    frames: 40, lines: 224, buttons: 0,
    cartridge: sound,
  },
  {
    name: 'the B bus\'s ports: VRAM by its four mappings and both increments, CGRAM and OAM read back by DMA; WMDATA by DMA and reads; STAT77, STAT78 and open bus',
    frames: 3, lines: 224, buttons: 0,
    cartridge: ports,
  },
  {
    name: 'HiROM: a cartridge of 192 KiB read through banks 00-3F, 40-7D, 80-BF and C0-FF with its mirror, and a block moved by MVN',
    frames: 2, lines: 224, buttons: 0,
    cartridge: hiromReads,
  },
  {
    name: 'LoROM: a cartridge of 96 KiB read through banks 00-7D and 80-FF with its mirror',
    frames: 2, lines: 224, buttons: 0,
    cartridge: loromReads,
  },
  {
    name: 'LoROM with 8 KiB of RAM: the RAM and its mirrors in banks 70-7D and F0-FF, and the ROM beside them',
    frames: 2, lines: 224, buttons: 0,
    cartridge: () => ramCartridge('lorom', 0x2000, [bankBytes(0x018000, 0x8000)],
      [0x700000, 0x700001, 0x701fff, 0x712345, 0x7d8765, 0xf0a003, 0xfffffe, 0x018004],
      [0x700000, 0x702001, 0x70ffff, 0x714345, 0x7d6765, 0xf02003, 0xfe1ffe, 0x018004, 0x6f8123, 0xef8123, 0x400123, 0x006000, 0x207000]),
  },
  {
    name: 'LoROM of more than 2 MiB with 128 KiB of RAM: the RAM at 0000-7FFF and the ROM at 8000-FFFF of banks 70-7D and F0-FF',
    frames: 2, lines: 224, buttons: 0,
    cartridge: () => ramCartridge('lorom', 0x20000, [bankBytes(0x3f8000, 0x8000), bankBytes(0x428000, 0x8000)],
      [0x700000, 0x707fff, 0x710000, 0x737ffe, 0x740001, 0x7d1234, 0xf22222, 0xff3333, 0x708010],
      [0x700000, 0x747fff, 0x750000, 0xf77ffe, 0x700001, 0x791234, 0x722222, 0x7b3333, 0x708010, 0x7f3333, 0x3f8123, 0xbf8123, 0xc2ffff, 0x7d8123, 0xff8123, 0x6f0000]),
  },
  {
    name: 'HiROM with 32 KiB of RAM: the RAM at 6000-7FFF of banks 20-3F and A0-BF',
    frames: 2, lines: 224, buttons: 0,
    cartridge: () => ramCartridge('hirom', 0x8000, [bankBytes(0xc10000, 0x10000)],
      [0x206000, 0x217fff, 0x226123, 0x237000, 0xa56001, 0xbf7ffe, 0x006000, 0x216000],
      [0x206000, 0x257fff, 0xb66123, 0x3f7000, 0x216001, 0x237ffe, 0x006000, 0x1f7000, 0x806001, 0xa06000, 0x218123, 0xc16000]),
  },
  {
    name: 'ExHiROM of more than 4 MiB with 8 KiB of RAM: the ROM\'s first 4 MiB in banks 80-FF and the rest in banks 00-7D',
    frames: 2, lines: 224, buttons: 0,
    cartridge: () => ramCartridge('exhirom', 0x2000, [bankBytes(0xc10000, 0x10000), bankBytes(0xff0000, 0x10000), bankBytes(0x410000, 0x10000), bankBytes(0x420000, 0x10000)],
      [0x206000, 0x217fff, 0xbf6123, 0x006001],
      [0x3f6000, 0x207fff, 0xa06123, 0x006001, 0xc10123, 0xff4567, 0xbf8123, 0x410123, 0x018123, 0x42fffe, 0x7d0123, 0x3f9000, 0x818123, 0x530001]),
  },
  {
    name: 'ExLoROM of more than 4 MiB with 8 KiB of RAM: the ROM\'s first 4 MiB in banks 80-FF and the rest in banks 00-7D',
    frames: 2, lines: 224, buttons: 0,
    cartridge: () => ramCartridge('exlorom', 0x2000, [bankBytes(0x818000, 0x8000), bankBytes(0xff8000, 0x8000), bankBytes(0x018000, 0x8000), bankBytes(0x028000, 0x8000)],
      [0x700000, 0x711fff, 0xf06123, 0x708010],
      [0x702000, 0x7d7fff, 0xff2123, 0x708010, 0x818123, 0xff8123, 0x018123, 0x02fffe, 0x7d8123, 0x538001, 0x410123, 0xc10123]),
  },
  {
    name: 'the Super FX: every instruction after each prefix, from registers of its own, at both clock and both multiplier speeds',
    frames: 100, lines: 224, buttons: 0,
    cartridge: gsuInstructions,
  },
  ...([128, 160, 192] as const).map((height): Run => ({
    name: `the Super FX drawing 256 x ${height} pixels: its cache, PLOT with its options, RPIX, GETB and GETC, its interrupt, and its buses taken by the main processor`,
    frames: 30, lines: 224, buttons: 0,
    cartridge: () => gsuPicture(height),
  })),
  {
    name: 'the SA-1 alone: its instructions in the ROM, the I-RAM and the BW-RAM, by its timer; its arithmetic, bit fields, pixels, protected writes and blocks of the ROM',
    frames: 30, lines: 224, buttons: 0,
    cartridge: sa1Alone,
  },
  {
    name: 'the SA-1 beside the main processor: the memories they share and how they wait for each other, its timer, its DMA, and interrupts both ways',
    frames: 40, lines: 224, buttons: 0,
    cartridge: sa1Beside,
  },
  {
    name: 'the SA-1 converting bitmaps to tiles, as the main processor reads them and from its registers, at 8, 4 and 2 bits a pixel',
    frames: 40, lines: 224, buttons: 0,
    cartridge: sa1Pictures,
  },
  {
    name: 'the uPD7725 alone: pairs of its instructions, its jumps, its calls and its status, with a program of UGM\'s own, on a LoROM board',
    frames: 45, lines: 224, buttons: 0,
    cartridge: dspInstructions,
  },
  {
    name: 'the uPD7725 with LoROM of at most 1 MiB and 8 KiB of RAM: the chip in banks 20-3F and A0-BF',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => dspBoard('lorom', 0x2000, 0x208000, 0x20c000, [bankBytes(0x018000, 0x8000)], [0x700000, 0x711fff, 0x7d8765, 0x018004],
      [0x700000, 0x7d9fff, 0xf0a765, 0x018004, 0x818123, 0x1f8123, 0xbfffff, 0x408123, 0x6f8123, 0x206000]),
  },
  {
    name: 'the uPD7725 with LoROM of more than 1 MiB and 32 KiB of RAM: the chip in banks 60-6F and E0-EF',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => dspBoard('lorom', 0x8000, 0x600000, 0x604000, [bankBytes(0x218000, 0x8000), bankBytes(0x3f8000, 0x8000)], [0x700000, 0x717ffe, 0x708765],
      [0x700000, 0xfd7ffe, 0x700765, 0x708765, 0x218123, 0xbf8123, 0xef7fff, 0x408123, 0x6f8123, 0x206000]),
  },
  {
    name: 'the uPD7725 with HiROM without RAM: the chip at 6000-7FFF of banks 00-1F and 80-9F',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => dspBoard('hirom', 0, 0x006000, 0x007000, [bankBytes(0xc10000, 0x10000)], [0x206000],
      [0x206000, 0x9f7fff, 0x418123, 0xc10123, 0x018123, 0x3f7000, 0x7d0123]),
  },
  {
    name: 'the uPD7725 with HiROM and 8 KiB of RAM: the chip at 6000-7FFF of banks 00-1F, the RAM there in banks 20-3F',
    frames: 3, lines: 224, buttons: 0,
    cartridge: () => dspBoard('hirom', 0x2000, 0x806000, 0x807000, [bankBytes(0xc10000, 0x10000)], [0x206000, 0x3f7ffe],
      [0x216000, 0xbf7ffe, 0x1f7fff, 0x418123, 0xc10123, 0x018123, 0x700000]),
  },
  {
    name: 'raster effects: an H IRQ on every line writing the fixed colour, BG1\'s scroll and the brightness mid-line',
    frames: 4, lines: 224, buttons: 0,
    cartridge: raster,
  },
  {
    name: 'UGM\'s test card: colour bars of 7 palettes in mode 1 with 8 objects of 16 x 16, and the sound run\'s program playing',
    frames: 30, lines: 224, buttons: 0,
    cartridge: testCardCartridge,
  },
];

// The SHA-256 of ares's bytes for each run, in the order of RUNS.
export const ARES_SAW: string[] = [
  'd20eb47c74ec09ec78e61ab6e907ae73648e6f72a3417f0ba3c8a718acdf1b12',
  '0001c04fa340cc213d2d795af67d5ac2b686557425d507d246da5f69582867d5',
  '042acbf92366bcef6e54af888c756ae22b9ab2e173b2c5f153811e07ba7b2cd5',
  'c043a7daa2cc9db5867057fc24d3319756d2e61debfdb29e328b87aa1fba6076',
  '69805a504a518c1d837cf78627c07324ea51de33a8a7a7015440881f78e33197',
  '76ac56f2eed23219c6d29a58010acf71d270e3d3adee8e26f1510639229abdf8',
  '14b6cf971862a97aca455363b5adf2a9e54df79cc04f3ae1291586bd6012f428',
  'f0ab8d05dad2721c10de053e46fdfe0c0dd8f1f7d2a041e4b1a1c434fac8cd52',
  '9c76c17bfc39a1baaf07bcabe928c33854f898cdc78ec67b0afcca4cdf8ff71b',
  '7243f2f6875c287098dc1fd490c6655a384750b7c4c9283f4366bb97a923fb73',
  '7a14b1ea4ace4e4f518db8cc22c4c9eb6b383bafc8a4322b679183f78275ece9',
  '38911b76827c29057474da854dcad336975f8ab5a261814c41aed5b0bf1d1258',
  '11d5270af6c3cf467fc3ca8c18e4e5f57c65647182fbbb56c67f27609d174242',
  'b718ba7df4c645eb7e0a73f0320c051684386d7f0181691c0348cc3fb7ebcfd4',
  '052eae4688e4ea999a96939dadca485b53af6fe526b42da98d9e2918a7bcef56',
  '2558dd9859d0759400d79e69da70fc247d8e85742af5ef18128caa35a6963e62',
  '693830d9d73c818932d7687e492e59727641b707545d55be3ea46d09bfade4a5',
  'cb4057b97ab2c08a6d11d207d755d67a9926cff9b2d2e207e6bec99854e9d5c8',
  '5ad9c22eca8f64c6acdcab4b7c8b6e089bf69f243146c7a77d98ce01561cb42d',
  '2faa5b1fbe2a7ac85395ad247c60ec67be235bf2e786322330fb15ddefc37384',
  'fba355d6d4ec1e8b076dc57fb08ff10470f4f2c5d290562c276279ee8e195372',
  'b83e51232a71082178fc694180e38d9d92588ac7a444c1969aa4be3bb8d6afca',
  '63f955d43268902e0392b3b258d411cba2467b32ec4735d12cb0659dc7fb1117',
  'd16816c1975c3c7388ca9e0a48cadd2cb4daea9e175e62115b394d791e0233b7',
  '843290f75b21154d98441fd04dcbfb8e3a48550d17b03ebc2b3a650abe975893',
  '6c321d7fed2d592cf08523d5d4ac82218f927b414859faff3c9a1efa3019cc51',
  '3eefb2b6f6445ee6a2ba949444ba094e4c659e0cd9d2044166bdd54b51427045',
  '82f61205250185d37f75825ec689b87128e5631ada3844d413c3485b12385e38',
  '31b5a812026c9d94325da62857c1d1a6b30e52c186c127181873aa5c9f80af13',
  '1df1cfec9a0fd78593f7e181a6baf5398de5f29b39ca1e275262d17c8f8e6480',
  '9486e28e7d091a1389d202551f6f2d57831c396a3d2f9c29a904f747cf3f3bcf',
  '25fa40c659a8434cb87962d96dd3f518bbdd2588d3f26b0042dfcbba034e07c6',
  '1ea54ca13d3d66dc1ca5e78fd2ff228b2e17872bff8ee4f567c5e47f52cc96a6',
  'f45b7a41fe7e2306f69c390fa7d69b356c7d562d881a4113c9e80752124f32cf',
  'fe6453879a4e08474c3ae3144fc4cfe8a518a4ec8eb1e980d2691f9ed92e5ca1',
  'e5028f91f4a7e6a76ca94962bfe09fa1d9d8550fc8b06c41eb757eb9d32c5fc6',
  '27bdae60c829666d6aca0745f396712a36f47ae6fb3765787991a2aa59dee09b',
  '82f9b753a0d8e20f5e83635a191db49a63c33b2f6833fe7256e73de4ab49c9c2',
  'edf4944ead4f0917f97b5c1e797ce487d0f8170a40680380c983fe7a6ebadd78',
];

// The run's bytes on UGM, with the cartridge's file (by default the run's): the picture's lines, WRAM, the sound
// unit's RAM and the cartridge's RAM.
export function ugmBytes(s: Session, run: Run, file = build(run.cartridge())): Uint8Array {
  const ram = run.cartridge().ram ?? 0;
  s.load('cartridge', file);
  if (run.buttons) s.setInput('pad1', BigInt(run.buttons));
  let frame = null;
  for (let k = 0; k < run.frames; k++) frame = s.run(400000, { untilFrame: true }).frames[0] ?? null;
  const picture = new Uint8Array(run.lines * 512 * 3);
  if (frame && frame.width === 512 && frame.height === run.lines) {
    for (let i = 0; i < run.lines * 512; i++) picture.set(frame.rgba.subarray(i * 4, i * 4 + 3), i * 3);
  }
  const memory = (path: string, length: number): Uint8Array => {
    const slot = s.machine.memSlot(path);
    const cells = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    return Uint8Array.from(cells.subarray(0, length));
  };
  const parts = [picture, memory('board.wram', 0x20000), memory('board.sound.aram', 0x10000), memory('board.cart_ram', ram)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export const snesAresWasm: Check = {
  id: 'snes-ares',
  machine: 'snes',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'snes');
    const items: ItemResult[] = [];
    RUNS.forEach((run, k) => {
      if (units && !units.includes(run.name)) return;
      const got = sha256(ugmBytes(new Session(design, wasm), run));
      const ok = got === ARES_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`SHA-256 ${got}; ares's ${ARES_SAW[k]}`] });
    });
    return { check: 'snes-ares', unit: 'run', items };
  },
};
