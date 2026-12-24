// UGM's own cartridges for the Neo Geo (machines/neo-geo), under UGM's licence: they are built here from their parts, for
// the checks and the test card.

import { abs, Asm68k } from './asm68k.ts';

// A cartridge: the program of the 68000 (as the 68000 sees it, highest byte of a word first), the fixed tiles, the
// program of the Z80, the sampled sound for ADPCM-A and, when it has one of its own, for ADPCM-B, and the sprite tiles.
export type Cartridge = { program: Uint8Array; fixed: Uint8Array; sound: Uint8Array; sampleA: Uint8Array; sampleB?: Uint8Array; sprites: Uint8Array };

// The two bytes of each word in the opposite order, as dumps of the 68000's ROMs have them.
export const swapped = (bytes: Uint8Array): Uint8Array => bytes.map((_, i) => bytes[i ^ 1]);

// The cartridge as a .neo file (machines/neo-geo/neo-geo.ugm says how it is laid out).
export function neoFile(c: Cartridge): Uint8Array {
  const parts = [swapped(c.program), c.fixed, c.sound, c.sampleA, c.sampleB ?? new Uint8Array(0), c.sprites];
  const out = new Uint8Array(4096 + parts.reduce((n, p) => n + p.length, 0));
  out.set([0x4e, 0x45, 0x4f, 1]);
  const view = new DataView(out.buffer);
  let at = 4096;
  parts.forEach((p, k) => {
    view.setUint32(4 + 4 * k, p.length, true);
    out.set(p, at);
    at += p.length;
  });
  return out;
}

// `size` bytes that start with `bytes`, and then hold what `fill` gives for each place.
export function sized(bytes: Uint8Array, size: number, fill: (at: number) => number = () => 0): Uint8Array {
  if (bytes.length > size) throw new Error(`${bytes.length} bytes do not fit in ${size}`);
  const out = Uint8Array.from({ length: size }, (_, at) => fill(at));
  out.set(bytes);
  return out;
}

// A sprite tile (16 rows of 16 colours, 0 to 15) and a fixed one (8 rows of 8) as the ROMs hold them.
export function spriteTile(rows: readonly (readonly number[])[]): number[] {
  const out = new Array<number>(128).fill(0);
  rows.forEach((row, y) => row.forEach((colour, x) => {
    const at = (x < 8 ? 64 : 0) + 4 * y;
    [0, 2, 1, 3].forEach((byte, bit) => { out[at + byte] |= ((colour >> bit) & 1) << (x & 7); });
  }));
  return out;
}
export function fixedTile(rows: readonly (readonly number[])[]): number[] {
  const out = new Array<number>(32).fill(0);
  rows.forEach((row, y) => row.forEach((colour, x) => { out[[16, 24, 0, 8][x >> 1] + y] |= colour << (4 * (x & 1)); }));
  return out;
}

// What the resistors of the console make of a colour's word, as 0xRRGGBB: MAME's neogeo_v.cpp (machines/lspc2), whose
// resistor to ground for a colour that is both dark and in shadow is a whole number of ohms.
export function shown(word: number, shadow: 0 | 1 = 0): number {
  const conductance = [3900, 2200, 1000, 470, 220].map((r) => 1 / r);
  const all = conductance.reduce((a, b) => a + b);
  const dark = word >> 15;
  const ground = dark && shadow ? 1 / 147 : dark ? 1 / 8200 : shadow ? 1 / 150 : 0;
  const level = (high: number, low: number): number => {
    const bits = (((word >> high) & 15) << 1) | ((word >> low) & 1);
    return Math.floor((255 * conductance.reduce((sum, g, k) => sum + ((bits >> k) & 1) * g, 0)) / (all + ground) + 0.5);
  };
  return (level(8, 14) << 16) | (level(4, 13) << 8) | level(0, 12);
}

// The 68000's addresses.
export const RAM = 0x100000;
export const WATCHDOG = 0x300001;
export const LSPC = 0x3c0000;
export const PALETTES = 0x400000;
export const latchAt = (k: number, v: 0 | 1): number => 0x3a0001 + 2 * k + 16 * v;

// What a cartridge says of itself, which start-up ROMs read, from 0x100 on: the name of the console, the cartridge's
// number (UGM's own cartridges have 0), its size, where the RAM is that a MVS keeps for it, that no logo is shown, the lists of its
// options (none), and jumps to `start`, and to its answers when a player presses Start, when its demo is to end and when a coin
// is put in.
export const header = (labels: { player: string; demoEnd: string; coin: string }) => (a: Asm68k): void => {
  a.org(0x100);
  a.dcb([0x4e, 0x45, 0x4f, 0x2d, 0x47, 0x45, 0x4f, 0]).dcw(0).dcl(0x80000, 0x10f000).dcw(0x100).dcb([2, 0]).dcl(0, 0, 0);
  for (const label of ['start', labels.player, labels.demoEnd, labels.coin]) a.jmp(abs(label));
};

// A program from its code: the vectors, those of `vectors` with an address or a label each, what `more` puts before 0x200, and the
// code from there on, which has the label `start`. A cartridge's interrupts of levels 1 to 3 go to the labels `level1` to `level3`.
export function program(code: (a: Asm68k) => void, more: (a: Asm68k) => void = () => {}, vectors: Record<number, string | number> = { 25: 'level1', 26: 'level2', 27: 'level3' }): Uint8Array {
  const a = new Asm68k(0);
  a.dcl(0x0010f300, 'start');
  for (let v = 2; v < 64; v++) a.dcl(vectors[v] ?? 'halt');
  more(a);
  a.org(0x200);
  a.label('halt').b('ra', 'halt');
  code(a);
  return a.bytes();
}
