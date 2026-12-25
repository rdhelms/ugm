// The PC Engine (machines/pc-engine, root pc_engine) against the whole PC Engine of ares
// (https://github.com/ares-emulator/ares, ISC), its accurate picture chips, at revision ARES_REVISION. The corpus is
// UGM's own: HuCards that this file builds (test/asm6502.ts), under UGM's licence. Each run powers the console on with
// a HuCard and some of the pad's buttons held, runs a number of frames, and takes the last one's picture
// (machines/huc6260's: 1104 x 240 pixels, red, green and blue), then the RAM, the video memory, the sprite table, the
// colours, the sound generator's registers and the HuCard's RAM. Each run has the SHA-256 of those bytes as ares gives
// them, driven by test/pc-engine-ares-oracle.cpp; test/pc-engine-ares.test.ts compiles ares at that revision (fetched
// at test time, never stored here) and requires that it gives exactly these hashes. The check runs each run on the
// WebAssembly tier and requires the same bytes. The unit of the result is one run.
//
// Not compared: the sound (checks/huc6280-psg-mame.ts compares the generator's with MAME's). The cards do not rely on
// what ares does otherwise than SingleStepTests' cases of the processor, which machines/huc6280 follows (the order of
// the cycles of read-modify-write and TST instructions and of block moves, and the length of an instruction after
// SET), nor on what machines/huc6270 says that it does otherwise.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assemble6280 } from '../test/asm6502.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = [
  'machines/pc-engine/pc-engine.ugm', 'machines/huc6280/huc6280.ugm', 'machines/huc6280/psg.ugm', 'machines/huc6270/huc6270.ugm',
  'machines/huc6260/huc6260.ugm',
];

// A pseudo-random sequence (a 32-bit xorshift), so that the cards' tables need no listing here.
export function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// ----- building a HuCard -----

// A card: the display controller's registers (number, value) and the encoder's mode, video memory (word address,
// words), colours (from a number on), the sprite table (words), and code, which runs after all of them are written,
// with interrupts off; its labels `irq1`, `irq2` and `timer`, if it has them, are the interrupts' handlers. `size` is the
// ROM's length in KiB.
export type Card = {
  regs?: [number, number][];
  mode?: number;
  vram?: [number, number[]][];
  colors?: [number, number[]][];
  sprites?: number[];
  code?: string;
  second?: Pick<Card, 'regs' | 'vram' | 'sprites'>; // of a SuperGrafx's second display controller (checks/supergrafx-ares.ts)
  size?: number;
  fill?: (at: number) => number; // the ROM's bytes that hold nothing else
};

export const hex = (v: number): string => `$${v.toString(16)}`;
// The display controller's ports are at 0100-0103 here, a repeat of 0000-0003, which the assembler would take for the
// zero page.
export const vdc = (r: number, v: number): string => `st0 #${r}\n st1 #${v & 0xff}\n st2 #${v >> 8}\n`;
export const SPRITES_AT = 0x7f00; // where the sprite table's source is in video memory

const PERIODS = [[5, 0], [6, 0], [7, 0], [8, 0], [9, 0x10], [0x0a, 0x0202], [0x0b, 0x041f], [0x0c, 0x0f02], [0x0d, 239], [0x0e, 4]];

export function build(card: Card): Uint8Array {
  const image = new Uint8Array((card.size ?? 256) * 1024);
  if (card.fill) for (let k = 0; k < image.length; k++) image[k] = card.fill(k);
  let free = 0x2000;
  // Puts bytes in the ROM's banks from 1 on, and gives the code that moves them to a picture chip's port.
  const move = (bytes: number[], port: number): string => {
    let code = '';
    for (let k = 0; k < bytes.length; k += 0x2000) {
      const part = bytes.slice(k, k + 0x2000);
      if ((free & 0x1fff) + part.length > 0x2000) free = (free + 0x1fff) & ~0x1fff;
      image.set(part, free);
      code += ` lda #${free >> 13}\n tam #$04\n tia ${hex(0x4000 | (free & 0x1fff))},${hex(port)},${hex(part.length)}\n`;
      free += part.length;
    }
    return code;
  };
  const words = (w: number[]): number[] => w.flatMap((v) => [v & 0xff, v >> 8]);
  let code = ` .org $e000
reset: sei
 csh
 cld
 clc
 clv
 lda #$ff
 tam #$01
 lda #$f8
 tam #$02
 cla
 cly
 ldx #$ff
 txs
 lda #$07
 sta $1402
 stz $0c01
 stz $1403
 lda $0100
`;
  for (const [r, v] of PERIODS) code += vdc(r, v);
  code += ` lda #${card.mode ?? 0}\n sta $0400\n`;
  // What ST0, ST1 and ST2 write goes to the SuperGrafx's second display controller while 6 of its HuC6202 is 1.
  const toSecond = (what: string): string => ` lda #1\n sta $010e\n${what} stz $010e\n`;
  const memory = (of: Pick<Card, 'vram' | 'sprites'>, port: number): string =>
    [...(of.vram ?? []), ...(of.sprites ? [[SPRITES_AT, of.sprites] as [number, number[]]] : [])].map(([at, w]) => `${vdc(0, at)} st0 #2\n${move(words(w), port)}`).join('');
  const { second } = card;
  code += memory(card, 2);
  if (second) code += toSecond(PERIODS.map(([r, v]) => vdc(r, v)).join('') + memory(second, 0x12));
  for (const [at, w] of card.colors ?? []) code += ` lda #${at & 0xff}\n sta $0402\n lda #${at >> 8}\n sta $0403\n${move(words(w), 0x404)}`;
  // The sprite table's transfer only now: ares's block moves write one cycle earlier than machines/huc6280's, which
  // would tell in how long a write waits for the transfer.
  for (const [r, v] of [[0x0f, 0x10], [0x13, SPRITES_AT], ...(card.regs ?? [])]) code += vdc(r, v);
  if (second) code += toSecond([[0x0f, 0x10], [0x13, SPRITES_AT], ...(second.regs ?? [])].map(([r, v]) => vdc(r, v)).join(''));
  code += `${card.code ?? ''}\nforever: bra forever\n`;
  for (const name of ['irq1', 'timer']) if (!new RegExp(`^${name}:`, 'm').test(code)) code += `${name}: rti\n`;
  code += ` .org $fff6\n .word ${/^irq2:/m.test(code) ? 'irq2' : 'reset'}, irq1, timer, reset, reset\n`;
  const a = assemble6280(code);
  for (const [at, b] of a.bytes) image[at - 0xe000] = b;
  if (Math.max(...[...a.bytes.keys()].filter((at) => at < 0xfff6)) >= 0xfff6) throw new Error('the code is too long');
  return image;
}

// ----- what the cards show -----

// Background tiles (16 words each: planes 0 and 1, then 2 and 3) and sprite patterns (64 words: each plane's 16 lines)
// whose dots come from a sequence: noise, stripes, blocks and frames, each with colour 0 in some.
function dots(size: 8 | 16, k: number, next: (n: number) => number): number[] {
  const a = next(16);
  const b = next(16);
  return Array.from({ length: size * size }, (_, i) => {
    const x = i % size;
    const y = Math.floor(i / size);
    if (k % 4 === 0) return next(16);
    if (k % 4 === 1) return (x + y) & 2 ? a : b;
    if (k % 4 === 2) return x < size / 2 === y < size / 2 ? a : 0;
    return x === 0 || y === 0 || x === size - 1 ? b : x === y ? a : 0;
  });
}
export const plane = (d: number[], size: number, y: number, p: number): number =>
  Array.from({ length: size }, (_, x) => ((d[y * size + x] >> p) & 1) << (size - 1 - x)).reduce((m, v) => m | v, 0);
export function tiles(count: number, seed: number): number[] {
  const next = sequence(seed);
  return Array.from({ length: count }, (_, k) => {
    const d = dots(8, k, next);
    return [0, 2].flatMap((p) => Array.from({ length: 8 }, (_, y) => plane(d, 8, y, p) | (plane(d, 8, y, p + 1) << 8)));
  }).flat();
}
export function patterns(count: number, seed: number): number[] {
  const next = sequence(seed);
  return Array.from({ length: count }, (_, k) => {
    const d = dots(16, k, next);
    return [0, 1, 2, 3].flatMap((p) => Array.from({ length: 16 }, (_, y) => plane(d, 16, y, p)));
  }).flat();
}
// A map of tiles from number `first` on.
export function map(size: number, first: number, count: number, seed: number): number[] {
  const next = sequence(seed);
  return Array.from({ length: size }, () => (first + next(count)) | (next(16) << 12));
}
export const palette = (seed: number, size = 512): number[] => { const next = sequence(seed); return Array.from({ length: size }, () => next(512)); };

// 64 sprites with places over the display and beside it, and every size, flip and priority.
export function sprites(seed: number, first: number, count: number, spread = 240): number[] {
  const next = sequence(seed);
  return Array.from({ length: 64 }, () => [
    40 + next(spread), next(330), ((first + next(count)) << 1) | next(2), next(16) | (next(2) << 7) | (next(2) << 8) | (next(2) << 11) | (next(4) << 12) | (next(2) << 15),
  ]).flat();
}

export const TILES_AT = 0x2000;   // 256 tiles: numbers from 200
const PATTERNS_AT = 0x4000; // 128 patterns: numbers from 100
export const scene = (seed: number, mapSize = 2048): Pick<Card, 'vram' | 'colors' | 'sprites'> => ({
  vram: [[0, map(mapSize, 0x200, 256, seed)], [TILES_AT, tiles(256, seed + 1)], [PATTERNS_AT, patterns(128, seed + 2)]],
  colors: [[0, palette(seed + 3)]],
  sprites: sprites(seed + 4, 0x100, 128),
});

// ----- code for the cards -----

// Records A in the RAM from 2200 on; $00-$01 hold the place.
export const RECORD = `
record: sta ($00)
 inc $00
 bne recorded
 inc $01
recorded: rts
`;
export const START_RECORD = ' stz $00\n lda #$22\n sta $01\n';
export const put = (from: string): string => ` lda ${from}\n jsr record\n`;
// Waits for the vertical blanking interrupt, which the handler counts in $10.
export const FRAME = `
frame: lda $10
same_frame: cmp $10
 beq same_frame
 rts
`;
export const times = (n: number, f: (k: number) => string): string => Array.from({ length: n }, (_, k) => f(k)).join('');

// Line interrupts, at which the card changes the scroll and colours: an interrupt every few lines, whose handler writes
// the next line's number, both scrolls, the colour 0 and that of the border from tables.
export const splits = (seed: number): Card => {
  const s = scene(seed);
  const next = sequence(seed + 9);
  const table = (name: string, n: number) => `${name}: .byte ${Array.from({ length: 64 }, () => next(n)).join(',')}\n`;
  return {
    ...s,
    regs: [[9, 0x50], [6, 70], [5, 0xcd]],
    code: ` ldx #0
 lda #5
 sta $1402
 cli
 jmp forever
irq1: pha
 lda $0100
 sta $12
 bit #$20
 beq not_blank
 clx
 st0 #6
 st1 #70
 st2 #0
not_blank: lda $12
 bit #$04
 beq done
 inx
 txa
 and #$3f
 tax
 st0 #7
 lda scroll_x,x
 sta $0102
 st2 #0
 st0 #8
 lda scroll_y,x
 sta $0102
 st2 #1
 stz $0402
 stz $0403
 lda colors,x
 sta $0404
 and #1
 sta $0405
 lda colors,x
 sta $0404
 stz $0405
 txa
 asl A
 asl A
 clc
 adc #70
 st0 #6
 sta $0102
 cla
 rol A
 sta $0103
done: pla
 rti
${table('scroll_x', 256)}${table('scroll_y', 256)}${table('colors', 256)}`,
  };
};

// The transfers: from video memory to video memory in each direction, timed by the timer and seen in the status and the
// interrupts, one that the display ends, accesses that wait for one, and the sprite table's, once and each frame.
export const transfers: Card = {
  ...scene(700),
  regs: [[0x0f, 3], [5, 0x0008]],
  code: `${START_RECORD} stz $10
 lda #5
 sta $1402
 cli
 jsr frame
 lda #$7f
 sta $0c00
 lda #1
 sta $0c01
${times(4, (k) => `${vdc(0x0f, 3 | (k << 2))}${vdc(0x10, 0x2100 + 0x123 * k)}${vdc(0x11, 0x6000 + 0x400 * k)}${vdc(0x12, 0x1ff - k)}${put('$0c00')}wait${k}: lda $11
 beq wait${k}
 jsr record
 stz $11
${put('$0c00')}`)}
${vdc(0x12, 0x7f)}${vdc(0, 0x6800)} st0 #2
 st1 #$34
 st2 #$12
${put('$0c00')}${vdc(1, 0x6100)}${vdc(0x12, 0x0f)}${vdc(1, 0x6101)} st0 #2
${put('$0102')}${put('$0103')}${put('$0102')}${put('$0103')}${put('$0c00')}
 jsr frame
${vdc(0x0f, 3)}${vdc(5, 0x00c8)}${vdc(0x10, 0)}${vdc(0x11, 0x5000)}${vdc(0x12, 0x7000)}
 jsr frame
${put('$11')}${put('$0c00')} stz $11
${vdc(0x13, SPRITES_AT)} jsr frame
 jsr frame
${put('$11')}${vdc(0x0f, 0x13)} jsr frame
 jsr frame
${put('$11')} sei
 jmp forever
irq1: pha
 lda $0100
 tsb $11
 bit #$20
 beq not_blank
 inc $10
not_blank: pla
 rti
${RECORD}${FRAME}`,
};

// Times read from the timer, at both speeds: of accesses to each chip in the display and outside it, of the transfers'
// waits, of the timer's own start, period and requests, and the interrupt control's registers.
export const timing: Card = {
  ...scene(800),
  regs: [[5, 0xc0]],
  code: `${START_RECORD}
 lda #$7f
 sta $0c00
 lda #1
 sta $0c01
${times(3, (part) => `${part === 1 ? ' csl\n' : part === 2 ? ` csh\n${times(6, (k) => ` ldx #0\nlong${k}: dex\n bne long${k}\n`)}` : ''}${times(6, (k) => {
    const access = [' lda $0100\n', ' lda $0404\n', ' st0 #5\n', ' lda $0800\n', ' lda $2200\n', ' stz $0402\n'][k];
    return ` ldx #0\n ldy #6\nloop${part}_${k}: ${access.trim()}\n dex\n bne loop${part}_${k}\n dey\n bne loop${part}_${k}\n${put('$0c00')}`;
  })}`)}
 csh
 lda #3
 sta $0c00
 stz $0c01
 lda #1
 sta $0c01
${times(40, () => `${put('$1403')}${put('$0c00')} nop\n`)}
 stz $1403
${put('$1403')} lda #$55
 sta $0800
${put('$1400')}${put('$1402')}${put('$0c00')} lda #2
 sta $1402
${put('$1402')}${put('$1401')}
 stz $10
 lda #3
 sta $1402
 cli
 ldx #0
 ldy #0
count: inx
 bne count
 iny
 cpy #60
 bne count
 sei
${put('$10')} stz $0c01
 cla
 sta $1403
${put('$0c00')}
 tii $0800,$3000,16
 tii $1000,$3010,16
 tii $1400,$3020,16
 jmp forever
timer: pha
 sta $1403
 inc $10
 lda $0c00
 jsr record
 pla
 rti
${RECORD}`,
};

// The pad, read as games do, and the sound generator's registers.
export const pad: Card = {
  code: `${START_RECORD}
${times(4, (k) => ` lda #${k}\n sta $1000\n nop\n lda $1000\n and #$7f\n jsr record\n`)}
${put('$1c00')}
 stz $0800
 lda #$db
 sta $0801
 lda #$23
 sta $0808
${times(6, (c) => ` lda #${c}\n sta $0800\n lda #${17 * c + 3}\n sta $0802\n lda #${c + 1}\n sta $0803\n stz $0804\n ldx #0
fill${c}: txa\n eor #${c}\n and #$1f\n sta $0806\n inx\n cpx #32\n bne fill${c}
 lda #${0x80 | (c * 5 + 6)}\n sta $0804\n lda #${0xf0 - 13 * c}\n sta $0805\n lda #${c === 5 ? 0x9a : 0x11}\n sta $0807\n`)}
 lda #$81
 sta $0809
 jmp forever
${RECORD}`,
};

// The bytes that each bank of the card gives, at places over the whole of it.
export const banks = (size: number, extra = ''): Card => ({
  size,
  fill: (at) => ((at >> 13) * 37 + (at & 0xff) * 5 + (at >> 8)) & 0xff,
  code: `${START_RECORD}${extra} ldx #0
each: txa
 tam #$04
${put('$4000')}${put('$4a5b')}${put('$5fff')} inx
 bpl each
 jmp forever
${RECORD}`,
});
const populous = (): Card => {
  const card = banks(512, ` lda #$40\n tam #$04\n lda #$43\n tam #$08\n${times(8, (k) => ` lda #${0x31 * k + 7 & 0xff}\n sta ${hex(0x4000 + 0x777 * k)}\n sta ${hex(0x6100 + 0x321 * k)}\n`)}`);
  const fill = card.fill!;
  return { ...card, fill: (at) => (at >= 0x1f26 && at < 0x1f2e ? 'POPULOUS'.charCodeAt(at - 0x1f26) : fill(at)) };
};
const FIGHTER = times(4, (k) => ` sta ${hex(0xfff0 + k)}\n${times(8, (b) => ` lda #${0x40 + 9 * b}\n tam #$04\n${put('$4123')}`)}`) + ' sta $fff2\n';

// Periods of the display from a sequence, in ranges that hold the usual and unusual ones.
const periods = (seed: number): Card => {
  const next = sequence(seed);
  const mode = next(4);
  const hdw = 8 + next(mode === 0 ? 40 : mode === 1 ? 56 : 80);
  return {
    ...scene(seed),
    mode: mode | (next(2) << 2),
    regs: [[9, next(8) << 4], [0x0a, next(32) | (next(12) << 8)], [0x0b, hdw | (next(20) << 8)], [0x0c, next(20) | (next(40) << 8)], [0x0d, 100 + next(200)], [0x0e, next(20)],
      [7, next(1024)], [8, next(512)], [6, 64 + next(100)], [5, 0xcf]],
    // Every interrupt's status and the time it came at, by a counter that the program keeps.
    code: `${START_RECORD} lda #5
 sta $1402
 cli
busy: inx
 bne busy
 iny
 bra busy
irq1: lda $01
 cmp #$3f
 beq full
 txa
 jsr record
 lda $0100
 jsr record
 rti
full: lda $0100
 rti
${RECORD}`,
  };
};

// Writes and reads of video memory all through the frame, in parts that the picture does not show, and colours changed
// within lines.
const busy: Card = {
  ...scene(900),
  regs: [[5, 0x08c0], [0, 0x6000], [1, 0x0000]],
  code: `${START_RECORD} lda #$3f
 sta $01
 cly
again: clx
fill: st0 #2
 stx $0102
 sty $0103
 lda $0102
 clc
 adc $0103
 sta $3e00,x
 stx $0402
 stz $0403
 tya
 sta $0404
 stz $0405
 inx
 bne fill
 iny
 cpy #13
 bne again
 jmp forever`,
};

// UGM's test card, which Play serves: eight colour bars over eight ramps, eight balls that go round over them, a square
// that the pad moves, and a tune on two channels.
export const SOLID = Array.from({ length: 16 }, (_, k) => (k < 8 ? 0x00ff : 0)); // every dot has colour 1
export const RAMP = Array.from({ length: 16 }, (_, k) => (k < 8 ? 0x66aa : 0x011e)); // colours 1 to 8 from left to right
const shape = (inside: (x: number, y: number) => number): number[] => {
  const d = Array.from({ length: 256 }, (_, i) => inside(i & 15, i >> 4));
  return [0, 1, 2, 3].flatMap((p) => Array.from({ length: 16 }, (_, y) => plane(d, 16, y, p)));
};
export const BALL = shape((x, y) => { const r = Math.hypot(x - 7.5, y - 7.5); return r > 8 ? 0 : 1 + Math.min(6, Math.floor(Math.hypot(x - 5, y - 5) / 1.8)); });
const SQUARE = shape((x, y) => (Math.min(x, y, 15 - x, 15 - y) < 3 ? 1 : 0));
const BARS = [0o777, 0o770, 0o707, 0o700, 0o077, 0o070, 0o007, 0o222]; // green, red and blue
const shade = (c: number, k: number): number => [6, 3, 0].reduce((v, at) => v | (Math.round((((c >> at) & 7) * k) / 7) << at), 0);
const NOTES = [262, 330, 392, 523, 392, 330, 294, 349, 440, 587, 440, 349, 247, 294, 392, 494];
const BASS = [131, 147, 98, 131];
export const bytes = (name: string, v: number[]): string => `${name}: .byte ${v.map((x) => x & 0xff).join(',')}\n`;
const channelPeriods = (name: string, hz: number[]): string => {
  const p = hz.map((f) => Math.round(3579545 / 32 / f));
  return bytes(`${name}_low`, p) + bytes(`${name}_high`, p.map((v) => v >> 8));
};
const word = (offset: number): string => ` clc\n adc #${offset}\n sta $0102\n cla\n adc #0\n sta $0103\n`;
export const testCardParts = (): Card => ({
  vram: [
    [0, Array.from({ length: 2048 }, (_, k) => ((k & 31) >> 2 << 12) | (k >> 6 < 18 ? 0x200 : 0x201))],
    [TILES_AT, [...SOLID, ...RAMP]], [PATTERNS_AT, [...BALL, ...SQUARE]],
  ],
  colors: [[0, Array.from({ length: 512 }, (_, k) => {
    const c = BARS[(k >> 4) & 7];
    if (k < 256) return k & 15 && (k & 15) < 9 ? shade(c, 8 - (k & 15)) : 0;
    return k >> 4 === 24 ? 0o777 : k & 15 ? shade(c, 8 - (k & 15)) : 0;
  })]],
  sprites: new Array<number>(256).fill(0),
  regs: [[5, 0xc8]],
  code: ` lda #$ff
 sta $10
 lda #120
 sta $11
 sta $12
 lda #$ff
 sta $0801
 ldx #1
channel: stx $0800
 lda #$40
 sta $0804
 stz $0804
 cly
wave: cla
 cpy #16
 bcc low
 lda #31
low: sta $0806
 iny
 cpy #32
 bne wave
 lda #$ff
 sta $0805
 dex
 bpl channel
 lda #5
 sta $1402
 cli
 jmp forever
irq1: lda $0100
 inc $10
 lda #1
 sta $1000
 lda #3
 sta $1000
 lda #1
 sta $1000
 lda $1000
 lsr A
 bcs not_up
 dec $12
not_up: lsr A
 bcs not_right
 inc $11
not_right: lsr A
 bcs not_down
 inc $12
not_down: lsr A
 bcs not_left
 dec $11
not_left: ${vdc(0, SPRITES_AT)} st0 #2
 clx
ball: txa
 asl A
 asl A
 asl A
 asl A
 asl A
 clc
 adc $10
 tay
 lda round,y
${word(64)} tya
 clc
 adc #64
 tay
 lda round,y
${word(40)} st1 #0
 st2 #2
 txa
 ora #$80
 sta $0102
 st2 #0
 inx
 cpx #8
 bne ball
 lda $12
${word(64)} lda $11
${word(32)} st1 #2
 st2 #2
 st1 #$88
 st2 #0
 stz $0800
 lda $10
 and #15
 bne sounding
 lda $10
 lsr A
 lsr A
 lsr A
 lsr A
 tax
 lda notes_low,x
 sta $0802
 lda notes_high,x
 sta $0803
 lda #31
 sta $13
 txa
 lsr A
 lsr A
 tax
 lda #1
 sta $0800
 lda bass_low,x
 sta $0802
 lda bass_high,x
 sta $0803
 lda #$96
 sta $0804
 stz $0800
sounding: lda $13
 ora #$80
 sta $0804
 dec $13
 rti
${bytes('round', Array.from({ length: 256 }, (_, k) => Math.round(112 + 90 * Math.sin((k * Math.PI) / 128))))}${channelPeriods('notes', NOTES)}${channelPeriods('bass', BASS)}`,
});
export const testCard = (): Uint8Array => build(testCardParts());

// ----- the runs -----

export type Run = { name: string; card: () => Card; frames: number; lines?: number; buttons?: number };
export const show = (name: string, card: Card, frames = 3, lines = 262): Run => ({ name, card: () => card, frames, lines });

export const RUNS: Run[] = [
  show('nothing shown: the background and the sprites off', { colors: [[0, palette(5)]] }),
  show('a background of 32 x 32 tiles, 256 dots a line', { ...scene(100, 1024), regs: [[9, 0], [5, 0x80]] }),
  show('a background of 64 x 64 tiles, scrolled', { ...scene(110, 4096), regs: [[9, 0x50], [7, 0x1b5], [8, 0x137], [5, 0x80]] }),
  show('a background of 128 x 64 tiles at 7.16 MHz, 344 dots a line', { ...scene(120, 8192), mode: 1, regs: [[9, 0x60], [7, 0x3a3], [8, 0x1f1], [0x0a, 0x0302], [0x0b, 0x062a], [5, 0x80]] }, 5),
  show('a background of 128 x 32 tiles at 10.74 MHz, 512 dots a line', { ...scene(130, 4096), mode: 2, regs: [[9, 0x20], [7, 0x2f], [0x0a, 0x0a02], [0x0b, 0x043f], [5, 0x80]] }),
  show('64 sprites of every size, over the background and behind it', { ...scene(140), regs: [[5, 0xc0]] }),
  show('sprites alone, many on a line', { ...scene(150), sprites: sprites(151, 0x100, 128, 60), regs: [[5, 0x40]] }),
  show('sprites and the background at 7.16 MHz in the memory widths of two planes', { ...scene(160), mode: 1, regs: [[9, 0x97], [0x0a, 0x0302], [0x0b, 0x062a], [5, 0xc0]] }),
  show('the other half of the background\'s planes', { ...scene(170), regs: [[9, 0x13], [5, 0xc0]] }),
  show('grays, with 263 lines a frame', { ...scene(180), mode: 0x84, regs: [[5, 0xc0]] }, 3, 263),
  show('scrolls and colours changed by line interrupts', splits(200), 4),
  show('scrolls and colours changed by line interrupts at 10.74 MHz', { ...splits(210), mode: 2, regs: [[9, 0x50], [0x0a, 0x0a02], [0x0b, 0x043f], [6, 70], [5, 0xcd]] }, 4),
  show('video memory and sprite table transfers', transfers, 14),
  show('the times of accesses, the timer and its interrupts', timing, 16),
  ...[0x3a, 0xc5].map((buttons): Run => ({ name: `the pad with buttons ${buttons.toString(16)}, and the sound generator's registers`, card: () => pad, frames: 1, buttons })),
  show('the banks of a ROM of 256 KiB', banks(256), 1),
  show('the banks of a ROM of 384 KiB', banks(384), 1),
  show('the banks of a ROM of 768 KiB', banks(768), 1),
  show('the banks of a ROM of 1 MiB', banks(1024), 1),
  show('the parts of a ROM of 2.5 MiB', banks(2560, FIGHTER), 1),
  show('a card with RAM, known by the name of Populous', populous(), 1),
  show('video memory used all through the frame', busy, 6),
  { name: 'UGM\'s test card, with the pad held right', card: testCardParts, frames: 40, buttons: 0x20 },
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((seed): Run => {
    const card = periods(300 + 17 * seed);
    return show(`periods of the display from a sequence, seed ${seed}`, card, 3, card.mode! & 4 ? 263 : 262);
  }),
];

// The SHA-256 of ares's bytes for each run, in the order of RUNS.
export const ARES_SAW: string[] = [
  '9f0cc32afd892fbdb053d0cf3137f5e00a0fed23179c93457ab383117f47f779',
  '7ee01072b07a9ed29d1c7d192f4e1d0fd98208a4d9f4d97b3b05b96a4f28db02',
  '59589a971977a8bd2c3aa9734216142cb201c205570219ff4d72b4cfd2af6594',
  'efed5ca502fa28f0617f608053105a9e46a5a7aa705bc066fbcf53366938991a',
  '5f71c119e6f223ab4a539065d5b0b4be0290dfec173edc34016ac80ba27d1d3a',
  '9ac447c47814f6e04bff070452278347b4fb6fdf44d9f1c8c67b81e73adb871f',
  '0681c1b9cd11888aee973b773ac0c2e2d0ea7d3acf9fac0004f378c17c558d0d',
  'c76f361991a3d4a25e8f29ec2cc7602872625df893cb465157ff98de03c18617',
  '538b569281dd27638011462765fb6d175e8e979fa5c7f2f3f2e9b2ed1236acb8',
  '9224fa79f7a0bfae8f3a822e9e4902b754e8d57af4f6cf757a626443407d593b',
  '26917a3c04526e3e22167631222b6b73b63572c42d4d2c7a02f0e60e15fed889',
  'c720cc554a6cf4ab5037b820a6a6d0e092b3ddb3a866b3be1b8dbbaa9134f118',
  '4b7db44c9b5c95bd357b85eba4eef44136d1b6911fca62644e7d0579bd79a127',
  'c38d3abb89dab8cdd79896ac97246177a79ac9b4a5912ea518ba9bb3df6e114a',
  'a02b23e5763047b9a802567b8271f9ffc56da2e385c9a3b4585bccd91b4fc4da',
  'b2837d0e1e59f35040603b8c0c6cfaf7d49e98bc4f3882f39d2e957e3416a6b8',
  'd5e0f2c0ad4aeb94823a6877fbfffd44aa68740525905f6bb3d373c898c485df',
  'f3ec4900e1c026714edc44356752e15cabb68745ab86cef9bfd95a1d6eaffd45',
  '38aa3009de59080630ebce07839c556beeb32203b75a6e800d526b3dcd955eda',
  '3aade45ca8f8a631a40aa258b0a5d017541ed8a07adc3ddb0a96edc5166aa9dd',
  '02758838ab51e97a333d10d0b57dfc56ae8b86d1386bc88666485953d4806b26',
  '4d666bdaacecd56a66663e84aee9153480f7c1ab0da196a86499b81c35671c28',
  '6ec72634be74cbc0a9d5b96ec0a6d71cd114978fc144d8a0255186253393f22f',
  '125c718befe6a0652605af5aa0aaea4dd1769fcc7ed2fc5a87ede02dda8c164b',
  '81780c5c5cf01ef05885250c6d24bc8d32a057fae8336290baf825431547635f',
  '2997101b3bfc0239029ddfb55a7b1dc8543533659c0e7f28b3fadb1afe15572f',
  '96957fc75038ed8bb7bff3ce54d97ce46f9cf3ccea4038a629b9cdee4e7349df',
  'e72eb659c109234015ecab897877505b63929edaa9bc65bf0e510b9b54577b0f',
  'a3d86ad72de52c217505ce0790f9da50e3c536040c7bc5884f06870bcb5a02fa',
  '19dcc91ad23512b1731b7870d1c916704a137efe0823fd74e93165182002fadb',
  '57359560028b8fe01cd1d2f9b0f68e88e1d6565219c8c5f01160dc1ed83052ec',
  '138db1d4fc0a0b9964e37451ab673efcf9da2ef64c072cb3b833667177244864',
];

// Everything that a run compares, as test/pc-engine-ares-oracle.cpp writes it.
export function saw(s: Session, run: Run, file: Uint8Array): Uint8Array {
  s.load('hucard', file);
  s.setInput('pad', BigInt(run.buttons ?? 0));
  s.run(RESET_TICKS + run.frames * (run.lines ?? 262) * 1365);
  return Uint8Array.from([...consoleState(s), ...memory(s, 'board.card_ram')]);
}
export function memory(s: Session, path: string): number[] {
  const slot = s.machine.memSlot(path);
  const cells = new Uint32Array(s.design.mems[slot].size);
  s.machine.copyMemory(slot, cells);
  return Array.from(cells);
}
// The part of it that does not depend on what is joined to the console: the picture and the console's own memories.
export function consoleState(s: Session): number[] {
  const half = (v: number[]): number[] => v.flatMap((x) => [x & 0xff, x >> 8]);
  const picture = memory(s, 'board.vce.screen').flatMap((c) => [c >> 16, (c >> 8) & 0xff, c & 0xff]);
  const six = (path: string): number[] => memory(s, `board.psg.${path}`).slice(0, 6);
  return [
    ...picture, ...memory(s, 'board.ram'), ...half(memory(s, 'board.vdc.vram')), ...half(memory(s, 'board.vdc.satb')), ...half(memory(s, 'board.vce.colors')),
    ...half(six('period')), ...six('control').map((v) => v & 0xdf), ...six('channel_balance'), ...memory(s, 'board.psg.wave').slice(0, 192),
  ];
}
// The ticks before the master clock cycle in which the processor starts its first instruction.
export const RESET_TICKS = 133;

export const pcEngineAres: Check = {
  id: 'pc-engine-ares',
  machine: 'pc-engine',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'pc_engine');
    const items: ItemResult[] = [];
    for (const [k, run] of RUNS.entries()) {
      const ok = sha256(saw(new Session(design, wasm), run, build(run.card()))) === ARES_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the picture or the memories differ from ares\'s'] });
    }
    return { check: 'pc-engine-ares', unit: 'run', items };
  },
};
