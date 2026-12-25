// Pictures for the Amiga 1200 (machines/amiga1200), made for comparing the display of two of them: a start-up ROM shows
// one after the other, each for the same number of fields. A picture is a copper list, the data of the sprites, and
// bit planes of pseudo-random bits that all the pictures share.

import { Asm68k, abs, d, imm, post } from './asm68k.ts';

const ORIGIN = 0xf80000;
export const COPPER = 0x1000; // where a picture's copper list goes, and its sprites
export const SPRITES = 0x6000;
export const NOTHING = 0x5000; // 64 bytes of 0: the sprite that is not there
export const PLANES = 0x10000; // 256 KiB of pseudo-random bits
export const FIELDS = 6; // for which each picture is shown
export const COLLISIONS = 0x800; // CLXDAT after each picture's last field, a word each

const at = (register: number) => abs(0xdff000 + register);

// The words that go to an address.
export type Block = { at: number; words: number[] };

// The ROM that shows the pictures, each given as the blocks to put in the memory. Before the first one it shows a field
// of white, by which the comparison finds the first one's fields.
export function picturesRom(pictures: Block[][]): Uint8Array {
  const a = new Asm68k(ORIGIN);
  a.dcl(0x200000, 'start');
  a.label('start').move('w', imm(0x7fff), at(0x9a)).move('w', imm(0x7fff), at(0x96)).move('w', imm(0x7fff), at(0x9c))
    .move('b', imm(3), abs(0xbfe201)).move('b', imm(0), abs(0xbfe001))
    .move('w', imm(0), at(0x100)).move('w', imm(0), at(0x106)).move('w', imm(0), at(0x180));
  a.lea(abs(COLLISIONS), 0).move('w', imm((PLANES - COLLISIONS) / 4 - 1), d(0)).label('clear').clr('l', post(0)).db('f', 0, 'clear');
  // The pseudo-random bits: x = x * 0x41C64E6D + 0x3039, whose words of bits 31..16 are used.
  a.lea(abs(PLANES), 0).move('l', imm(1), d(0)).move('w', imm(0xffff), d(7)).label('fill');
  for (let k = 0; k < 2; k++) {
    a.dcw(0x4c3c, 0x0000, 0x41c6, 0x4e6d) // MULU.L #$41C64E6D,D0
      .addi('l', 0x3039, d(0)).swap(0).move('w', d(0), post(0)).swap(0);
  }
  a.db('f', 7, 'fill');
  a.b('sr', 'field').move('w', imm(0x0fff), at(0x180)).b('sr', 'field').move('w', imm(0), at(0x180));
  a.lea(abs('list'), 1).lea(abs(COLLISIONS), 2).label('next').move('l', post(1), d(6)).b('eq', 'end');
  a.label('block').move('l', post(1), d(0)).dcw(0x2040); // MOVEA.L D0,A0
  a.move('w', post(1), d(0)).label('copy').move('w', post(1), post(0)).db('f', 0, 'copy');
  a.subq('l', 1, d(6)).b('ne', 'block');
  a.move('l', imm(COPPER), at(0x80)).move('w', imm(0x83a0), at(0x96));
  a.moveq(FIELDS - 1, 5).label('hold').b('sr', 'field').move('w', at(0x0e), d(1)).db('f', 5, 'hold').move('w', d(1), post(2));
  a.move('w', imm(0x03a0), at(0x96)).move('w', imm(0), at(0x100)).b('ra', 'next');
  a.label('end').b('ra', 'end');
  a.label('field').move('w', imm(0x20), at(0x9c)).label('wait').move('w', at(0x1e), d(0)).andi('w', 0x20, d(0)).b('eq', 'wait').rts();
  a.org(ORIGIN + 0x400).label('list');
  const words: number[] = [];
  const long = (v: number) => words.push(v >>> 16, v & 0xffff);
  for (const blocks of pictures) {
    long(blocks.length);
    for (const b of blocks) {
      long(b.at);
      words.push(b.words.length - 1, ...b.words);
    }
  }
  long(0);
  const head = a.bytes();
  const rom = new Uint8Array(0x80000).fill(0xff);
  rom.set(head);
  if (head.length + words.length * 2 > rom.length) throw new Error('the pictures do not fit in the ROM');
  words.forEach((w, k) => { rom[head.length + 2 * k] = w >> 8; rom[head.length + 2 * k + 1] = w & 0xff; });
  return rom;
}

// A copper list and the data that it needs.
export class Picture {
  readonly words: number[] = [];
  readonly blocks: Block[] = [];

  set(register: number, value: number): this { this.words.push(register, value & 0xffff); return this; }
  // A register of 32 bits: the high word's, then the low word's.
  long(register: number, value: number): this { return this.set(register, value >>> 16).set(register + 2, value & 0xffff); }
  // Waits for a line and a colour clock (even).
  wait(line: number, clock = 0): this {
    if (line > 255 && !this.past) { this.words.push(0xffdf, 0xfffe); this.past = true; }
    this.words.push(((line & 0xff) << 8) | clock | 1, 0xfffe);
    return this;
  }
  private past = false;
  color(n: number, rgb: number, con3 = 0x0c00): this {
    const high = ((rgb >> 12) & 0xf00) | ((rgb >> 8) & 0xf0) | ((rgb >> 4) & 0xf);
    const low = ((rgb >> 8) & 0xf00) | ((rgb >> 4) & 0xf0) | (rgb & 0xf);
    const bank = (con3 & 0x1fff) | ((n >> 5) << 13);
    return this.set(0x106, bank & ~0x200).set(0x180 + (n & 31) * 2, high).set(0x106, bank | 0x200).set(0x180 + (n & 31) * 2, low);
  }
  // All 256 colours.
  palette(colors: (n: number) => number, con3 = 0x0c00): this {
    for (let bank = 0; bank < 8; bank++) {
      for (const low of [0, 1]) {
        this.set(0x106, (con3 & 0x1dff) | (bank << 13) | (low << 9));
        for (let k = 0; k < 32; k++) {
          const c = colors(bank * 32 + k);
          this.set(0x180 + 2 * k, low === 0 ? ((c >> 12) & 0xf00) | ((c >> 8) & 0xf0) | ((c >> 4) & 0xf) : ((c >> 8) & 0xf00) | ((c >> 4) & 0xf0) | (c & 0xf));
        }
      }
    }
    return this.set(0x106, con3);
  }
  put(address: number, words: number[]): this { this.blocks.push({ at: address, words }); return this; }
  end(): Block[] { return [{ at: COPPER, words: [...this.words, 0xffff, 0xfffe] }, ...this.blocks]; }
}

// Pseudo-random numbers, the same for the same seed.
class Chance {
  private state: number;
  constructor(seed: number) { this.state = seed >>> 0; }
  // 0 <= n < below.
  below(below: number): number {
    this.state = (Math.imul(this.state, 0x41c64e6d) + 0x3039) >>> 0;
    return Math.floor(((this.state >>> 8) / 0x1000000) * below);
  }
  one(of: number): boolean { return this.below(of) === 0; }
  bits(n: number): number { return this.below(1 << n); }
}

// Where the copper also writes registers: nowhere, in the first slots of lines, before the planes are fetched, or at
// places all over the picture.
export type Changes = 'none' | 'lines' | 'anywhere';

// A picture of pseudo-random settings.
export function randomPicture(seed: number, changes: Changes = 'none'): Block[] {
  const r = new Chance(seed * 0x9e3779b1);
  for (let k = 0; k < 4; k++) r.bits(8);
  const p = new Picture();
  const resolution = r.below(3); // 0 low, 1 high, 2 super-high
  const fmode = r.bits(4) | (r.one(8) ? 0x4000 : 0) | (r.one(4) ? 0x8000 : 0);
  const planeWords = [1, 2, 2, 4][fmode & 3];
  const spriteWords = [1, 2, 2, 4][(fmode >> 2) & 3];
  const most = Math.min(8, (8 >> resolution) * planeWords);
  const planes = r.one(3) ? most : r.below(most + 1);
  const kind = r.below(4); // 1: hold and modify, 2: two playfields
  const con0 = () => ((planes & 7) << 12) | ((planes >> 3) << 4) | [0, 0x8000, 0x40][resolution] | (kind === 1 ? 0x800 : kind === 2 ? 0x400 : 0) | 0x201;
  // BPLCON1's steps of 35 and 70 ns are left out: the emulator that is compared with does not make them.
  const con1 = () => r.bits(16) & 0xccff;
  const con2 = () => r.below(5) | (r.below(5) << 3) | (r.bits(1) << 6) | (r.one(4) ? 0x200 : 0);
  const con3 = (r.bits(3) << 10) | (r.bits(2) << 6) | (r.one(4) ? 0x20 : 0) | (r.one(4) ? 2 : 0);
  const con4 = r.one(2) ? 0x11 : r.bits(16);
  p.set(0x1fc, fmode).set(0x100, con0()).set(0x102, con1()).set(0x104, con2()).set(0x10c, con4);
  p.set(0x8e, ((0x1c + r.below(60)) << 8) | (0x60 + r.below(0x60))).set(0x90, ((0x80 + r.below(0x100)) << 8) | r.below(0xd0));
  // The last of the fetch units starts by slot D8: what a fetch does that crosses the line's end is not known.
  const start = 0x18 + 4 * r.below(20);
  const unit = Math.max(8, (8 >> resolution) * planeWords);
  const units = Math.floor((0xd8 - start) / unit);
  p.set(0x92, start).set(0x94, start + (units - r.below(units >> 1)) * unit - 4 * r.below(Math.min(3, unit / 4)));
  p.set(0x108, (r.below(80) - 40) * 2).set(0x10a, (r.below(80) - 40) * 2);
  for (let k = 0; k < 8; k++) p.long(0xe0 + 4 * k, PLANES + 0x5000 + r.below(0x4000) * 2 + k * 0x4000);
  // Colour 0 and the one that BPLCON4 makes of it are the same: the emulator that is compared with shows the former in the
  // first 8 dots of a line's window, whatever BPLCON4 says, where one playfield and no sprite is there.
  const colors = Array.from({ length: 256 }, () => r.below(0x1000000));
  colors[con4 >> 8] = colors[0];
  p.palette((n) => colors[n], con3);
  for (let n = 0; n < 8; n++) {
    if (r.one(4)) { p.long(0x120 + 4 * n, NOTHING); continue; }
    const repeated = (fmode & 0x8000) !== 0 && r.one(2);
    const words: number[] = [];
    const control = (w: number) => { words.push(w); for (let k = 1; k < spriteWords; k++) words.push(0); };
    let line = 0x1b + r.below(100);
    for (let part = 0; part < 2; part++) {
      const height = 2 * (1 + r.below(24));
      const x = 90 + r.below(repeated ? 160 : 340);
      control(((line & 0xff) << 8) | ((x >> 1) & 0x7f) | (repeated ? 0x80 : (x >> 1) & 0x80));
      const end = line + height;
      control(((end & 0xff) << 8) | (r.bits(1) << 7) | (r.bits(2) << 3) | ((line >> 8) << 2) | ((end >> 8) << 1) | (x & 1));
      for (let k = 0; k < (repeated ? height / 2 : height) * 2 * spriteWords; k++) words.push(r.bits(16));
      line = end + 1 + r.below(20);
    }
    control(0);
    control(0);
    const at = SPRITES + n * 0x800;
    p.put(at, words).long(0x120 + 4 * n, at);
  }
  // What counts as a collision: planes that count at all, and the bits that they must have.
  const counted = () => (r.one(2) ? r.bits(2) : 0);
  p.set(0x98, (r.bits(4) << 12) | (r.bits(6) & r.bits(6)) << 6 | r.bits(6)).set(0x10e, (counted() << 6) | r.bits(2));
  if (changes !== 'none') {
    let line = 0x28;
    while (p.words.length < 1700) {
      line += r.below(6);
      if (line > 0x118) break;
      p.wait(line, 2 * r.below(changes === 'lines' ? 8 : 110));
      const [register, value] = [[0x102, con1()], [0x104, con2()], [0x180 + 2 * r.bits(5), r.bits(12)], [0x108, (r.below(80) - 40) * 2], [0x10a, (r.below(80) - 40) * 2],
        [0x106, (con3 & 0xe3ff) | (r.bits(3) << 10)], [0x100, r.one(2) ? con0() : 0x201], [0x10c, (con4 & 0xff00) | r.bits(8)]][r.below(8)];
      p.set(register, value);
    }
  }
  return p.end();
}
