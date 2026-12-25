// Programs of UGM's own for the Z80 of Taito's sound side (machines/taito-sound), by which the checks of the boards that have it compare it with MAME.

import { assembleZ80 } from './z80asm.ts';

const z80 = (source: string): Uint8Array => assembleZ80(new Map([['p.asm', source]]), 'p.asm').memory.slice(0, 0x8000);
export const SILENT = z80('        org 0\n        di\nhere    jr here\n');

type Row = [a: number, value: number, wait: number];

// A Z80 program that writes a table's bytes to the sound chip: each row of `rows` is its a1 and a0, a value, and how many units of
// time to wait before the next. A unit is so many cycles that they are a whole number of the chip's samples, so that every write falls at the same point
// between two samples, away from both.
export function writer(rows: Row[], unit: 720 | 960 = 720): Uint8Array {
  const out = z80(`
        org 0
        di
        ld sp, 0xdff0
        ld hl, 0x1000
        ld d, 0xe0
${'        nop\n'.repeat(8)}next    ld e, (hl)
        inc hl
        ld a, (hl)
        inc hl
        ld (de), a
        ld c, (hl)
        inc hl
        ld b, (hl)
        inc hl
${'        nop\n'.repeat(6)}wait    dec bc
        ld a, b
        or c
        nop
        jr nz, wait
        jr next
`);
  rows.forEach(([at, value, wait], k) => { const n = (unit * wait - 90) / 30; out.set([at, value, n & 0xff, n >> 8], 0x1000 + 4 * k); }); // a row takes 90 + 30 n cycles
  return out;
}

// Rows for `writer`: the YM2610's FM channels keyed at random with random tones, or its sampled sound, random bytes at random places and rates.
// MAME gives each of its samples 9 times, the first of them mixed with the one before.
export function ym2610Rows(r: (below: number) => number, part: 'FM' | 'ADPCM'): Row[] {
  const rows: Row[] = [];
  const write = (at: number, value: number, wait = 1): void => { rows.push([at >> 8 << 1, at & 0xff, 1], [(at >> 8 << 1) | 1, value, wait]); };
  if (part === 'FM') {
    for (const c of [1, 2, 0x101, 0x102]) {
      for (let o = c; o < c + 16; o += 4) { write(0x30 + o, r(128)); write(0x40 + o, r(40)); write(0x50 + o, 0x10 + r(16) + r(4) * 64); write(0x60 + o, r(32)); write(0x70 + o, r(32)); write(0x80 + o, r(256)); }
      write(0xa4 + c, r(64)); write(0xa0 + c, r(256)); write(0xb0 + c, r(64)); write(0xb4 + c, r(4) === 0 ? r(256) : 0xc0 | r(64));
    }
    while (rows.length < 400) write(0x28, (r(3) === 0 ? 0 : r(16) << 4) | [1, 2, 5, 6][r(4)], 1 + r(12));
  } else {
    write(0x101, 0x30 + r(16));
    while (rows.length < 400) {
      if (r(4) === 0) {
        const first = r(400);
        write(0x10, 0x01); write(0x11, r(3) === 0 ? r(4) << 6 : 0xc0); write(0x12, first & 255); write(0x13, first >> 8); write(0x14, (first + r(8)) & 255); write(0x15, first >> 8);
        write(0x19, r(256)); write(0x1a, r(256)); write(0x1b, r(256)); write(0x10, 0x80 | (r(2) << 4), 1 + r(20));
      } else {
        const c = r(6), first = r(400);
        write(0x108 + c, (r(4) << 6) | r(32)); write(0x110 + c, first & 255); write(0x118 + c, first >> 8); write(0x120 + c, (first + r(4)) & 255); write(0x128 + c, first >> 8);
        write(0x100, (r(6) === 0 ? 0x80 : 0) | (1 << c), 1 + r(12));
      }
    }
  }
  return rows;
}

// Rows for `writer`: the YM2151's voices keyed at random with random tones. Its unit is 960.
export function ym2151Rows(r: (below: number) => number): Row[] {
  const rows: Row[] = [];
  const write = (at: number, value: number, wait = 1): void => { rows.push([0, at, 1], [1, value, wait]); };
  for (let c = 0; c < 8; c++) {
    write(0x20 + c, (r(4) === 0 ? 0x40 << r(2) : 0xc0) | r(64)); write(0x28 + c, 0x30 + r(48)); write(0x30 + c, r(64) * 4); write(0x38 + c, r(8) * 16 + r(4));
    for (let s = c; s < 32; s += 8) { write(0x40 + s, r(128)); write(0x60 + s, r(48)); write(0x80 + s, 0x10 + r(16) + r(4) * 64); write(0xa0 + s, r(32)); write(0xc0 + s, r(256)); write(0xe0 + s, r(256)); }
  }
  while (rows.length < 1500) { write(0x08, r(8) | (r(16) << 3), 1 + r(60)); if (r(3) === 0) write(0x28 + r(8), 0x30 + r(48), 1 + r(20)); }
  return rows;
}

// A program that gives the 68000 four nibbles made of the four that it was given, well after that one has read (MAME runs the two processors in turns), copies bytes
// of its ROM's banks and of the sound chip's registers to its RAM, and counts that chip's timer's interrupts.
// With `banks` it chooses none but so many.
export function linkProgram(chip: 'YM2610' | 'YM2151', banks?: number): Uint8Array {
  // Where the chip's status is, and which registers are its timer A's highest bits and its timers' control.
  const [status, first, control] = chip === 'YM2610' ? ['0xe000', '0x24', '0x27'] : ['0xe001', '0x10', '0x14'];
  return z80(`
        org 0
        di
        ld sp, 0xdff0
        im 1
        jp start
        org 0x38
        push af
        ld a, (0xc010)
        inc a
        ld (0xc010), a
        ld a, (${status})
        and 0x7f
        ld (0xc011), a
        ld a, ${control}
        ld (0xe000), a
        ld a, 0x15
        ld (0xe001), a
        pop af
        ei
        reti
        org 0x66
        push af
        ld a, 1
        ld (0xc012), a
        pop af
        retn
start   ld hl, 0xc013
        inc (hl)
        ld ix, 0xc100
        xor a
        ld (0xc012), a
        ld a, ${first}
        ld (0xe000), a
        ld a, 0x40
        ld (0xe001), a
        ld a, ${control}
        ld (0xe000), a
        ld a, 0x15
        ld (0xe001), a
        ld a, 5
        ld (0xe200), a
        ld (0xe201), a
        ld a, 6
        ld (0xe200), a
        ld (0xe201), a
        ei
look    ld a, (0xc012)
        or a
        jr z, look
        ld de, 900
rest    dec de
        ld a, d
        or e
        jr nz, rest
        ld (0xc012), a
        ld (0xe200), a
        ld b, 4
        ld hl, 0xc020
take    ld a, (0xe201)
        ld (hl), a
        inc hl
        djnz take
        ld a, (0xe201)
        ld (hl), a
        xor a
        ld (0xe200), a
        ld b, 4
        ld hl, 0xc020
give    ld a, (hl)
        add a, b
        ld (0xe201), a
        inc hl
        djnz give
        ld a, (0xc021)
${banks === undefined ? '' : `        and ${banks - 1}\n`}        ld (0xf200), a
        ld a, (0x4567)
        ld (ix+0), a
        ld a, (0x7ffe)
        ld (ix+1), a
        ld a, (0xe202)
        ld (ix+2), a
        ld a, (0xe100)
        ld (ix+3), a
        xor a
        ld (0xe000), a
        ld a, (0xc022)
        ld (0xe001), a
        ld a, (0xe001)
        ld (ix+4), a
        ld bc, 5
        add ix, bc
        jr look
`);
}
