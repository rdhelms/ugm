// UGM's test card for the Amstrad CPC computers (machines/amstrad-cpc, root amstrad_cpc): a start-up ROM that this file
// assembles (checks/z80asm.ts), under UGM's licence, which runs with no other ROM. It shows three bands of the usual
// picture of 640 x 200:
//   1  lines 0 to 86, mode 0: 16 bars, of pens 0 to 15
//   2  lines 87 to 138, mode 1: 4 bars, of pens 0 to 3
//   3  lines 139 to 199, mode 2: 8 bars, in turn of pen 0, pen 1, and lines one pixel wide of the two
// and it holds a tone: the sound generator's channel B, a square wave of volume 12 and period 142, 440 Hz.
//
// Evidence: it is one of the runs of checks/amstrad-cpc-chips.ts, which compares each picture with another emulator's.

import { assembleZ80 } from './z80asm.ts';

// The bytes of a line of 80 for each band.
const bit = (x: number, k: number): number => (x >> k) & 1;
const BANDS: number[][] = [
  Array.from({ length: 80 }, (_, i) => Math.floor(i / 5)).map((p) => bit(p, 0) * 0xc0 + bit(p, 1) * 0x0c + bit(p, 2) * 0x30 + bit(p, 3) * 0x03),
  Array.from({ length: 80 }, (_, i) => Math.floor(i / 20)).map((p) => bit(p, 0) * 0xf0 + bit(p, 1) * 0x0f),
  Array.from({ length: 80 }, (_, i) => [0x00, 0xff, 0xaa, 0x00, 0xff, 0x55, 0x00, 0xcc][Math.floor(i / 10)]),
];
// The hardware colours of pens 0 to 15, and the border's.
const INKS = [0x14, 0x0b, 0x0c, 0x12, 0x15, 0x0a, 0x0d, 0x13, 0x04, 0x0e, 0x18, 0x16, 0x1f, 0x07, 0x1a, 0x00, 0x14];

export const TEST_CARD = `
        org 0
        di
        ld sp, 0xbff0
        im 1
        jr start
        defs 0x38 - $
        ei
        ret
start   ld bc, 0x7f89           ; mode 1, the lower ROM shown and the upper one hidden
        out (c), c
        ld bc, 0xf782           ; the 8255: port A an output, B an input, C an output
        out (c), c
        ld hl, crtc + 15        ; the 6845's registers, from 15 down to 0
        ld bc, 0xbc0f
next    out (c), c
        inc b
        ld a, (hl)
        out (c), a
        dec b
        dec hl
        dec c
        jp p, next
        ld hl, inks
        ld de, 0x1000           ; D counts to pen 16, the border
        ld b, 0x7f
ink     out (c), e
        ld a, (hl)
        or 0x40
        out (c), a
        inc hl
        inc e
        ld a, d
        cp e
        jr nc, ink
; the picture, a line at a time: A its number, DE its address
        ld de, 0xc000
        xor a
line    ld hl, bands
        cp 87
        jr c, copy
        ld hl, bands + 80
        cp 139
        jr c, copy
        ld hl, bands + 160
copy    push de
        ld bc, 80
        ldir
        pop de
        ld hl, 0x0800
        add hl, de
        jr nc, below
        ld bc, 0xc050
        add hl, bc
below   ex de, hl
        inc a
        cp 200
        jr nz, line
; the tone
        ld hl, sound
        ld e, 4
tone    ld a, (hl)
        ld d, 0xc0
        call psg
        ld a, (hl)
        ld d, 0x80
        call psg
        dec e
        jr nz, tone
; each picture's modes: the interrupts come 70 lines before its first line, and then after every 52
wait    ld b, 0xf5
        in a, (c)
        rra
        jr nc, wait
        ei
        halt
        ld bc, 0x7f88
        out (c), c
        halt
        halt
        halt
        ld bc, 0x7f89
        out (c), c
        halt
        ld bc, 0x7f8a
        out (c), c
        halt
        di
        jr wait
; A to the sound generator, as BDIR and BC1 in D say, and HL to the next byte
psg     ld b, 0xf4
        out (c), a
        ld b, 0xf6
        out (c), d
        ld d, 0
        out (c), d
        inc hl
        ret
crtc    defb 63, 40, 46, 0x8e, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0, 0, 0
inks    defb ${INKS.join(', ')}
sound   defb 2, 142, 3, 0, 7, 0x3d, 9, 12
bands
${BANDS.map((band) => `        defb ${band.join(', ')}`).join('\n')}
`;

// The 32 KiB of the computer's ROMs: the card, and an empty BASIC.
export function testCard(): Uint8Array {
  const out = new Uint8Array(32768);
  out.set(assembleZ80(new Map([['card.asm', TEST_CARD]]), 'card.asm').memory.subarray(0, 0x4000));
  return out;
}
