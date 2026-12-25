// UGM's test card for the Commodore 64 (machines/c64, root c64 with CART = 3): an Ultimax cartridge of 16 KiB that
// this file assembles (test/asm6502.ts), under UGM's licence, which runs with no KERNAL, BASIC or character ROM. ROML
// (its first 8 KiB, at $8000) holds the screen's characters and colours; ROMH (the next 8 KiB, at $E000) holds the
// program, and in its upper 4 KiB, which the VIC-II reads at $3000-$3FFF, the sprites' shapes (at $3000) and the
// characters' (at $3800). The card sets the VIC-II to 25 rows of 40 characters on a blue background (colour 6) in a
// light blue border (14), fills the screen with sixteen bars of a solid character in the sixteen colours over a
// checkerboard of white, places eight sprites over the checkerboard (sprite 2 twice as wide, sprite 3 twice as tall,
// sprite 5 in multicolour, sprite 7 behind the checkerboard's white), and then holds a tone: the SID's voice 1, a
// triangle wave at the frequency number 7492, gate on, sustain 15, volume 15.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts), with PAL, with NTSC, and with PAL from a
// .crt file (CART = 5), and judges two parts of each. Two more parts are the banks of .crt files of the kinds 5 and 19:
// a program of this file's in the place of the KERNAL chooses each of 64 banks and copies a byte of it to $0400 and on.
// - the picture of the 20th frame: every pixel of the 384 x 272 picture as the card's tables give it by the rules of
//   the Commodore 64 Programmer's Reference Guide (chapter 3: the screen and colour memory, character and sprite
//   shapes, a sprite's place by its X and Y registers, sprite priorities, expansion and multicolour), with the display
//   window that Christian Bauer's VIC-II article gives for 25 rows and 40 columns (X 24 to 343, lines 51 to 250, the
//   first pixel of the picture at X $1F0 of line 16, or with NTSC at X $1F8 of line 41 of 235 lines), the sprites shown from the line after their Y register, and
//   the colours of machines/vic-ii's palette;
// - the SID's tone, over frames 20 to 79: 439.98 Hz within 1 Hz (the data sheet's rate: the frequency number x the
//   clock / 2^24, with the clock 17 734 475 / 18 Hz), and 456.72 Hz with NTSC's clock, 45 000 000 / 44 Hz.

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { wasm } from '../src/wasm.ts';

export const C64_FILES = ['machines/c64/c64.ugm', 'machines/c1541/c1541.ugm', 'machines/mos6522/mos6522.ugm', 'machines/mos6510/mos6510.ugm', 'machines/mos6502/mos6502.ugm', 'machines/vic-ii/vic_ii.ugm', 'machines/sid/mos6581.ugm', 'machines/mos6526/mos6526.ugm'];

const CLOCKS = [17734475 / 18, 45000000 / 44]; // PAL, NTSC
export const C64_FRAME = 63 * 312; // ticks in a frame with PAL
const WIDTH = 384;
const HEIGHTS = [272, 235];
const FRAMES = [63 * 312, 65 * 263];
const BORDER = 14;
const BACKGROUND = 6;
const FREQUENCY = 7492;

// machines/vic-ii's palette (vic_ii.ugm, PALETTE).
const PALETTE = [
  0x000000, 0xffffff, 0x813338, 0x75cec8, 0x8e3c97, 0x56ac4d, 0x2e2c9b, 0xedf171,
  0x8e5029, 0x553800, 0xc46c71, 0x4a4a4a, 0x7b7b7b, 0xa9ff9f, 0x706deb, 0xb2b2b2,
];

// The characters' shapes, 8 rows of 8 pixels (bit 7 the leftmost): 0 blank, 1 solid, 2 a checker of 2 x 2 squares.
const CHARS: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
  [0xcc, 0xcc, 0x33, 0x33, 0xcc, 0xcc, 0x33, 0x33],
];
// The screen: rows 2-9 hold the bars (columns 4-35, two to a colour), rows 12-22 the checkerboard in white.
const screenChar = (row: number, col: number): number => (row >= 2 && row <= 9 && col >= 4 && col < 36 ? 1 : row >= 12 && row <= 22 ? 2 : 0);
const screenColour = (row: number, col: number): number => (screenChar(row, col) === 1 ? (col - 4) >> 1 : 1);

// The sprites' shapes, 21 rows of 3 bytes: shape 0 a ring 24 pixels wide (hires), shape 1 four bands of the
// multicolour pairs 01, 10, 11 and 01 (multicolour).
const RING: number[] = Array.from({ length: 21 }, (_, y) => (y < 2 || y > 18 ? [0xff, 0xff, 0xff] : [0xc0, 0x00, 0x03])).flat();
const BANDS: number[] = Array.from({ length: 21 }, (_, y) => new Array(3).fill([0x55, 0xaa, 0xff, 0x55][Math.min(3, Math.floor(y / 6))])).flat();
type Sprite = { x: number; y: number; colour: number; shape: 0 | 1; xexp: boolean; yexp: boolean; multi: boolean; behind: boolean };
const SPRITES: Sprite[] = Array.from({ length: 8 }, (_, k) => ({
  x: 40 + 36 * k,
  y: 150 + 8 * (k & 1),
  colour: [1, 2, 3, 4, 5, 7, 8, 10][k],
  shape: k === 5 ? 1 : 0,
  xexp: k === 2,
  yexp: k === 3,
  multi: k === 5,
  behind: k === 7,
}));
const MULTI0 = 13; // $D025
const MULTI1 = 0; // $D026
const bitsOf = (f: (s: Sprite) => boolean): number => SPRITES.reduce((m, s, k) => m | (f(s) ? 1 << k : 0), 0);

// The card's 16 KiB: ROML, then ROMH.
export function testCard(): Uint8Array {
  const screen = Array.from({ length: 1000 }, (_, i) => screenChar(Math.floor(i / 40), i % 40));
  const colours = Array.from({ length: 1000 }, (_, i) => screenColour(Math.floor(i / 40), i % 40));
  const vic: [number, number][] = [
    ...SPRITES.flatMap((s, k): [number, number][] => [[2 * k, s.x & 0xff], [2 * k + 1, s.y]]),
    [0x10, SPRITES.reduce((m, s, k) => m | ((s.x >> 8) << k), 0)],
    [0x11, 0x1b], [0x16, 0x08], [0x18, 0x1e], [0x20, BORDER], [0x21, BACKGROUND],
    [0x15, 0xff], [0x17, bitsOf((s) => s.yexp)], [0x1b, bitsOf((s) => s.behind)], [0x1c, bitsOf((s) => s.multi)],
    [0x1d, bitsOf((s) => s.xexp)], [0x25, MULTI0], [0x26, MULTI1],
    ...SPRITES.map((s, k): [number, number] => [0x27 + k, s.colour]),
  ];
  const sid: [number, number][] = [[0x18, 0x0f], [0x00, FREQUENCY & 0xff], [0x01, FREQUENCY >> 8], [0x05, 0x00], [0x06, 0xf0], [0x04, 0x11]];
  const lines = [
    '.org $8000',
    `screen: .byte ${screen.join(', ')}`,
    `colours: .byte ${colours.join(', ')}`,
    `vic: .byte ${vic.flat().join(', ')}`,
    `sid: .byte ${sid.flat().join(', ')}`,
    '.org $E000',
    'start: SEI',
    ' CLD',
    ' LDX #$FF',
    ' TXS',
    // The VIC-II's registers, from the table of register and value pairs.
    ' LDX #0',
    'vic_loop: LDA vic+1,X',
    ' LDY vic,X',
    ' STA $D000,Y',
    ' INX',
    ' INX',
    ` CPX #${2 * vic.length}`,
    ' BNE vic_loop',
    // The screen and colour memory, 250 bytes at a time from each quarter.
    ' LDX #0',
    'copy: ',
    ...[0, 250, 500, 750].flatMap((q) => [` LDA screen+${q},X`, ` STA $0400+${q},X`, ` LDA colours+${q},X`, ` STA $D800+${q},X`]),
    ' INX',
    ' CPX #250',
    ' BNE copy',
    // The sprites' pointers: shape 0 at $3000 (block 192), shape 1 at $3040 (193).
    ...SPRITES.flatMap((s, k) => [` LDA #${192 + s.shape}`, ` STA $07F8+${k}`]),
    // The SID.
    ' LDX #0',
    'sid_loop: LDA sid+1,X',
    ' LDY sid,X',
    ' STA $D400,Y',
    ' INX',
    ' INX',
    ` CPX #${2 * sid.length}`,
    ' BNE sid_loop',
    'hold: JMP hold',
    'quiet: RTI',
    '.org $F000',
    `.byte ${RING.join(', ')}`,
    '.org $F040',
    `.byte ${BANDS.join(', ')}`,
    '.org $F800',
    `.byte ${CHARS.flat().join(', ')}`,
    '.org $FFFA',
    '.word quiet, start, quiet',
  ];
  const a = assemble(lines.join('\n'));
  const out = new Uint8Array(16384);
  out.set(image(a, 0x8000, 0xa000, 0), 0);
  out.set(image(a, 0xe000, 0x10000, 0), 8192);
  return out;
}

type Chip = readonly [number, Uint8Array]; // its address and its bytes
export function crtFile(kind: number, exrom: number, game: number, chips: readonly Chip[]): Uint8Array {
  const word = (v: number): number[] => [v >> 8, v & 255];
  const text = (t: string, n: number): number[] => Array.from({ length: n }, (_, k) => t.charCodeAt(k) || (n === 16 ? 32 : 0));
  const chip = ([at, bytes]: Chip, bank: number): number[] =>
    [...text('CHIP', 4), 0, 0, ...word(16 + bytes.length), 0, 0, ...word(kind === 0 ? 0 : bank), ...word(at), ...word(bytes.length), ...bytes];
  return Uint8Array.from([
    ...text('C64 CARTRIDGE', 16), 0, 0, 0, 0x40, 1, 0, 0, kind, exrom, game, 0, 0, 0, 0, 0, 0, ...text('UGM TEST CARD', 32), ...chips.flatMap(chip),
  ]);
}
export const testCardFile = (): Uint8Array => crtFile(0, 1, 0, [[0x8000, testCard().subarray(0, 8192)], [0xe000, testCard().subarray(8192)]]);

// Whether each bank of a .crt file of a kind comes to $8000 when the program chooses it.
const BANK_BYTE = (bank: number): number => (37 * bank + 11) & 255;
const BANKS = image(assemble(`.org $E000
start: SEI
 LDX #$37
 STX $01
 LDX #$2F
 STX $00
 LDX #0
loop: STX $DE00
 LDA $9ABC
 STA $0400,X
 INX
 CPX #64
 BNE loop
hold: JMP hold
.org $FFFA
.word start, start, start`), 0xe000, 0x10000, 0);
function banks(design: Design, kind: number, name: string): ItemResult {
  const m = wasm(design);
  const chip = (_: unknown, k: number): Chip => [0x8000, new Uint8Array(8192).fill(BANK_BYTE(k), 0x1abc, 0x1abd)];
  m.writeMemory(m.memSlot('board.cart.rom'), Uint32Array.from(crtFile(kind, 0, 1, Array.from({ length: 64 }, chip))));
  m.writeMemory(m.memSlot('board.kernal'), Uint32Array.from(BANKS));
  m.run(4000, [], () => true);
  const wrong = Array.from({ length: 64 }, (_, k) => k).filter((k) => Number(m.memValue(m.memSlot('board.ram'), 0x400 + k)) !== BANK_BYTE(k));
  return { id: `the banks of a .crt file of kind ${kind} (${name})`, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.length === 0 ? [] : [`other bytes from the banks ${wrong.join(', ')}`] };
}

// The picture that the card's tables give, as 0xRRGGBB pixels.
export function testCardPicture(ntsc: 0 | 1): Uint32Array {
  const height = HEIGHTS[ntsc];
  const out = new Uint32Array(WIDTH * height);
  for (let py = 0; py < height; py++) {
    const line = ntsc === 1 ? (py + 41) % 263 : py + 16;
    for (let px = 0; px < WIDTH; px++) {
      const x = px < 8 ? px + (ntsc === 1 ? 0x1f8 : 0x1f0) : px - 8; // the X before 0, then 0..
      let colour = BACKGROUND;
      let foreground = false;
      const inside = x >= 24 && x <= 343 && line >= 51 && line <= 250;
      if (inside) {
        const col = (x - 24) >> 3;
        const row = (line - 51) >> 3;
        const ch = screenChar(row, col);
        foreground = ((CHARS[ch][(line - 51) & 7] >> (7 - ((x - 24) & 7))) & 1) === 1;
        if (foreground) colour = screenColour(row, col);
      }
      // The sprites, sprite 0 in front.
      for (let k = 0; k < 8; k++) {
        const s = SPRITES[k];
        const dx = x - s.x;
        const dy = line - (s.y + 1);
        if (dx < 0 || dx >= (s.xexp ? 48 : 24) || dy < 0 || dy >= (s.yexp ? 42 : 21)) continue;
        const sx = s.xexp ? dx >> 1 : dx;
        const sy = s.yexp ? dy >> 1 : dy;
        const shape = s.shape === 0 ? RING : BANDS;
        const byte = shape[sy * 3 + (sx >> 3)];
        let c: number | null = null;
        if (s.multi) {
          const pair = (byte >> (6 - 2 * ((sx & 7) >> 1))) & 3;
          c = pair === 0 ? null : pair === 1 ? MULTI0 : pair === 2 ? s.colour : MULTI1;
        } else if ((byte >> (7 - (sx & 7))) & 1) c = s.colour;
        if (c === null) continue;
        if (!s.behind || !foreground) colour = c;
        break;
      }
      if (!inside) colour = BORDER;
      out[py * WIDTH + px] = PALETTE[colour];
    }
  }
  return out;
}

// A tone's frequency: the rising crossings of the samples' mean, over the time from the first to the last.
function frequency(samples: Int32Array, rate: number): { hz: number; span: number } {
  let mean = 0;
  for (const s of samples) mean += s;
  mean /= samples.length;
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i - 1] < mean && samples[i] >= mean) {
      if (first < 0) first = i;
      else count++;
      last = i;
    }
  }
  let low = Infinity;
  let high = -Infinity;
  for (const s of samples) { low = Math.min(low, s); high = Math.max(high, s); }
  return { hz: count > 0 ? (count * rate) / (last - first) : 0, span: high - low };
}

// What a machine that runs the card shows and sounds: the two parts of the check, their names after `name`.
export function judgeCard(s: Session, ntsc: 0 | 1, name: string): ItemResult[] {
  const [frame, height, clock] = [FRAMES[ntsc], HEIGHTS[ntsc], CLOCKS[ntsc]];
  const hz = (FREQUENCY * clock) / 2 ** 24;
  s.run(frame * 19 + frame / 2 | 0);
  const shown = s.run(frame, { untilFrame: true }).frames[0];
  const expected = testCardPicture(ntsc);
  const picture: ItemResult = { id: `${name}the picture: sixteen colour bars over a checkerboard, and eight sprites`, passed: 0, total: 1, failures: [] };
  if (!shown || shown.width !== WIDTH || shown.height !== height) {
    picture.failures.push(`the frame is ${shown ? `${shown.width} x ${shown.height}` : 'missing'}, not ${WIDTH} x ${height}`);
  } else {
    const rgba = shown.rgba;
    let wrong = 0;
    let firstWrong = '';
    for (let i = 0; i < expected.length; i++) {
      const got = (rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2];
      if (got !== expected[i]) {
        if (wrong === 0) firstWrong = `(${i % WIDTH}, ${Math.floor(i / WIDTH)}) is ${got.toString(16)}, not ${expected[i].toString(16)}`;
        wrong++;
      }
    }
    if (wrong === 0) picture.passed = 1;
    else picture.failures.push(`${wrong} pixels differ; the first: ${firstWrong}`);
  }
  const sound = s.run(frame * 60).audio;
  const got = frequency(sound.find((x) => x.name === 'sound')!.channels[0], clock / 20);
  const ok = got.span > 0 && Math.abs(got.hz - hz) <= 1;
  const tone: ItemResult = { id: `${name}the SID's tone: ${hz.toFixed(2)} Hz`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`${got.hz.toFixed(2)} Hz (from ${got.span} apart at most), not ${hz.toFixed(2)} Hz`] };
  return [picture, tone];
}

export const c64TestCard: Check = {
  id: 'c64-test-card',
  machine: 'c64',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(C64_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const judged = (root: string, card: Uint8Array, ntsc: 0 | 1, name: string): ItemResult[] => {
      const s = new Session(elaborate(files, root), wasm);
      s.load('cartridge', card);
      return judgeCard(s, ntsc, name);
    };
    return { check: this.id, unit: 'part', items: [
      ...judged('c64(CART = 3)', testCard(), 0, ''),
      ...judged('c64(CART = 3, NTSC = 1)', testCard(), 1, 'with NTSC, '),
      ...judged('c64(CART = 5)', testCardFile(), 0, 'from a .crt file, '),
      banks(elaborate(files, 'c64(CART = 5)'), 5, 'Ocean'), banks(elaborate(files, 'c64(CART = 5)'), 19, 'Magic Desk'),
    ] };
  },
};
