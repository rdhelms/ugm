// What the checks of Sega's 16-bit boards (machines/sega-16bit) against MAME have in common: tiles, sprites, characters and roads at random, as the chips
// read them, whose kinds are the numbers of picture.ugm.

import { d, imm, type Asm68k } from './asm68k.ts';
import type { Words, Write } from './m68k-blanks.ts';
import { ym2151Rows } from './taito-sound.ts';
import { assembleZ80 } from './z80asm.ts';

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);

export type Random = (below: number) => number;

export const words = (r: Random, count: number): number[] => Array.from({ length: count }, () => r(65536));
export const bytes = (r: Random, count: number): Uint8Array => Uint8Array.from({ length: count }, () => r(256));

// Tiles, whose three planes lie one after another: some empty, some with little in them, some full.
export function tilesRom(r: Random, size: number): Uint8Array {
  const out = new Uint8Array(size);
  const plane = size / 3;
  for (let i = 0; i < plane; i += 8) {
    const how = r(4);
    if (how > 0) for (let k = 0; k < 24; k++) if (how > 1 || r(8) === 0) out[i + (k & 7) + (k >> 3) * plane] = r(256);
  }
  return out;
}

// Sprites, as bytes of two pixels: runs of one pixel's value and stretches of any, with a mark of a line's end (15) here and there.
export function spritesRom(r: Random, size: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let i = 0; i < size;) {
    const how = r(6), one = r(256), end = i + 4 * (1 + r(6));
    for (; i < end && i < size; i++) out[i] = how === 0 ? 0xff : how < 3 ? one : r(4) === 0 ? r(15) * 0x11 : r(256);
  }
  return out;
}

export function roadRom(r: Random, size: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i += 8) { const how = r(4), one = r(256); for (let k = 0; k < 8; k++) out[i + k] = how === 0 ? 0 : how === 1 ? 255 : how === 2 ? one : r(256); }
  return out;
}

// A word of the characters' RAM: a character, or for the last 256 words what they say about the layers, in which bit 15 of some chooses scrolling by lines or columns.
export const textWord = (r: Random, at: number): number => (at < 0x700 ? (r(3) === 0 ? 0 : r(65536)) : at >= 0x74c && at < 0x750 ? (r(3) === 0 ? 0x8000 : 0) | r(0x8000) : r(65536));

// The other boards', by the numbers of picture.ugm: 0 Hang-On's, 1 Space Harrier's, 2 System 16A's, 3 System 16B's.
export function oldSprite(r: Random, kind: 0 | 1 | 2 | 3): number[] {
  const top = r(230), bottom = Math.min(0xf0, top + r(r(4) === 0 ? 200 : 60)); // one of no height too
  const x = r(6) === 0 ? r(512) : 0x90 + r(0x160);
  const pitch = (r(3) === 0 ? -1 : 1) * r(24);
  if (kind === 0) return [(bottom << 8) | top, (r(128) << 9) | x, pitch & 0xffff, r(65536), (r(256) << 8) | (r(r(3) === 0 ? 64 : 20) << 2) | r(4), r(65536), r(65536), r(65536)];
  if (kind === 1) return [(bottom << 8) | top, (r(128) << 9) | x, (r(256) << 8) | (pitch & 0x7f), r(65536), (r(r(3) === 0 ? 64 : 20) << 8) | r(r(3) === 0 ? 64 : 20), r(65536), r(65536), r(65536)];
  if (kind === 2) return [(bottom << 8) | top, (r(128) << 9) | x, pitch & 0xffff, r(65536), r(65536), r(65536), r(65536), r(65536)];
  return [(bottom << 8) | top, (r(128) << 9) | x, (r(16) === 0 ? 0x4000 : 0) | (r(32) << 9) | (r(2) << 8) | (pitch & 0xff), r(65536), r(65536), r(3) === 0 ? 0 : r(65536), r(65536), r(65536)];
}

// Out Run's and the X Board's.
export function newSprite(r: Random, x: boolean): number[] {
  const size = (): number => [0x200, 0x200, 0x100 + r(0x200), r(0x800), 0x80 + r(0x80)][r(5)];
  const wide = size();
  return [
    (r(12) === 0 ? 0x5000 & r(65536) : 0) | (r(8) << 9) | (r(6) === 0 ? r(512) : 0x100 + r(224)), r(65536), (r(20) << 9) | (0xa0 + r(360)) & 0x1ff,
    (r(3) === 0 ? 0x4000 : 0) | (r(4) << 12) | size(), (r(8) << 13) | (r(12) === 0 ? 0x1000 : 0) | wide, x ? r(r(8) === 0 ? 300 : 90) : (r(r(8) === 0 ? 256 : 90) << 8) | r(128), r(256), r(65536),
  ];
}

// The road's RAM, for the chip with one road: of each line which line of its ROM, where that begins, and its colours.
export const oldRoad = (r: Random): number[] => {
  let at = r(0x1000);
  return Array.from({ length: 2048 }, (_, i) => (i < 0x100 ? (r(6) === 0 ? r(65536) : (r(3) << 10) | (r(4) << 8) | i) : i < 0x200 ? (at = r(20) === 0 ? r(0x1000) : (at + r(9) - 4) & 0xfff) : r(65536)));
};

// The road's RAM, for the chip with two roads.
export function newRoad(r: Random): number[] {
  const line = (): number => (r(5) === 0 ? 0x800 | r(128) : (r(256) << 1) | r(2) | (r(2) << 9));
  let at = r(0x1000);
  const place = (): number => (r(20) === 0 ? (at = r(0x1000)) : (at = (at + r(9) - 4) & 0xfff));
  return Array.from({ length: 2048 }, (_, i) => (i < 0x200 ? line() : i < 0x600 ? (r(4) === 0 ? 0x5f8 + r(0x200) : place()) : r(65536)));
}

// `count` writes of any of `make`'s words into a table that begins at `at`.
export const some = (r: Random, count: number, at: number, length: number, make: (index: number) => number): Write[] =>
  Array.from({ length: count }, () => { const i = r(length); return [at + 2 * i, make(i)]; });

export const put = (at: number, list: number[]): Write[] => list.map((w, i) => [at + 2 * i, w]);
export const table = (at: number, list: number[]): Words => ({ at, words: list });

// Waits about so many cycles of the 68000, by d0.
export const pause = (a: Asm68k, cycles: number, name: string): Asm68k => a.move('w', imm(Math.round(cycles / 10)), d(0)).label(name).db('f', 0, name);

// The sound part (machines/sega-16bit/sound.ugm).

export type Row = [at: number, value: number, wait: number]; // a port of the Z80 (below 100 hexadecimal) or an address, the byte to write there, and how many units of time to wait before the next

// A Z80 program that writes `rows`. A unit is 32 times `unit` cycles, by default 1280, a whole number of a YM2151's and of the sample player's samples (with 36 of a YM2203's too), and `later` moves
// all the writes within a sample. The first is after 24 ms or more (MAME gives one sample of the first 20 twice).
export function soundWriter(rows: Row[], later = 0, unit: 36 | 40 = 40): Uint8Array {
  const out = z80(`
        org 0
        di
        ld sp, 0xfff0
        ld ix, 0x1000
        jp first
        org 0x66
        retn
first
${'        nop\n'.repeat(later)}next    ld l, (ix+0)
        ld h, (ix+1)
        ld a, (ix+2)
        ld e, (ix+3)
        ld d, (ix+4)
        ld bc, 5
        add ix, bc
        ld c, a
        ld a, h
        or a
        ld a, c
        jr z, port
        ld (hl), a
        nop
        nop
        jp stored
stored  jp done
port    ld c, l
        out (c), a
        nop
        jp z, done
done
wait    dec de
        ld a, d
        or e
        nop
        nop
        jp nz, wait
        nop
        jp next
`);
  [[2, 0, 85] as Row, ...rows].forEach(([at, value, wait], k) => { const n = wait * unit - 6; out.set([at & 255, at >> 8, value, n & 255, n >> 8], 0x1000 + 5 * k); });
  return out;
}

// The sixteen channels of the sample player whose registers are at `at`, set and started at random. Before that each comes to an end, because what is below its place is in MAME what the computer's
// memory had there, until then.
export function sampleRows(r: Random, at: number, bank: () => number): Row[] {
  const rows: Row[] = [];
  const write = (to: number, value: number, wait = 1): void => { rows.push([at + to, value, wait]); };
  for (let c = 0; c < 128; c += 8) { write(c + 0x85, 0); write(c + 0x86, 2); }
  while (rows.length < 1500) {
    const c = 8 * r(16);
    write(c + 0x86, 0xff);
    for (const k of [2, 3]) write(c + k, r(3) === 0 ? r(256) : r(40));
    for (const k of [4, 5, 0x84, 0x85, 6]) write(c + k, r(256));
    write(c + 7, r(4) === 0 ? r(256) : 0x40 + r(0x60));
    write(c + 0x86, (bank() & 0xfc) | (r(2) << 1), 1 + r(8));
  }
  return rows;
}

// A Z80 program that keeps each byte that it is sent, counts the interrupts of the YM2151's or YM2203's timer, and writes and reads the sample player's registers and its own RAM.
const listener = (fm: 'YM2151' | 'YM2203'): Uint8Array => {
  const old = fm === 'YM2203';
  const ram = old ? '0xc' : '0xf', high = old ? '0' : '8', set = old ? ['ld (0xd000), a', 'ld (0xd001), a'] : ['out (0), a', 'out (1), a'];
  return z80(`
        org 0
        di
        ld sp, ${ram}${old ? '7' : 'f'}e0
        im 1
        jp start
        org 0x38
        push af
        ld a, (${ram}${high}00)
        inc a
        ld (${ram}${high}00), a
        ld a, ${old ? '0x27' : '0x14'}
        ${set[0]}
        call rest
        ld a, 0x35
        ${set[1]}
        pop af
        ei
        ret
rest    ret
        org 0x66
        push af
        push hl
        in a, (0x40)
        ld hl, (${ram}${high}02)
        ld (hl), a
        inc l
        ld (${ram}${high}02), hl
        ld l, a
        ld h, ${old ? '0xe0' : '0xf0'}
        ld (hl), a
        inc hl
        ld a, (hl)
        ld (${ram}${high}04), a
        pop hl
        pop af
        retn
start   ld hl, ${ram}${old ? '1' : '9'}00
        ld (${ram}${high}02), hl
        xor a
        ld (${ram}${high}00), a
        ld a, ${old ? '0x24' : '0x10'}
        ${set[0]}
        call rest
        ld a, 0x20
        ${set[1]}
        call rest
        ld a, ${old ? '0x27' : '0x14'}
        ${set[0]}
        call rest
        ld a, 0x35
        ${set[1]}
        ei
here    jr here
`);
};
export const LISTENER = listener('YM2151');
export const LISTENER_2203 = listener('YM2203');
