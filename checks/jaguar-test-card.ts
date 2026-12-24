// UGM's test card for the Atari Jaguar (machines/jaguar), under UGM's licence: a cartridge that this file assembles
// (checks/asm68k.ts, checks/asmjaguar.ts), which Play serves. Each part of the console has a share: the graphics processor
// has the Blitter shade the ground line by line, 4 pixels at a time, and lay a disc over it that turns and grows; the object
// processor lays a ball and two lines of text over that, out of the cartridge; the 68000 reads the pad, which moves the
// ball, and writes the list of objects at each vertical interrupt; and the signal processor plays two tones, one on each
// side, a sample at each interrupt of the serial port. A and B turn the disc, and C holds its size.
//
// The check runs the card on the WebAssembly tier and judges:
// - on the console of each standard, the picture after 90 frames, dot for dot, as this file computes it from the numbers with which the graphics processor
//   says it drew the disc; the colours are those of the tables in machines/jaguar-tom/tom.ugm;
// - the tones, over the 60 frames after: 440 Hz on the left and 660 Hz on the right, within 1 Hz.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { abs, Asm68k, d, imm, ind, post } from './asm68k.ts';
import { AsmJaguar } from './asmjaguar.ts';
import { range } from './genesis-ares.ts';
import { frequency } from './genesis-test-card.ts';
import { startRom, waves } from './jaguar-start-rom.ts';
import { FONT, glyph } from './neo-geo-test-card.ts';

export const FILES = ['jaguar/jaguar', 'jaguar/eeprom', 'jaguar-tom/tom', 'jaguar-tom/risc', 'jaguar-tom/blitter', 'jaguar-tom/objects', 'jaguar-jerry/jerry', 'm68000/m68000']
  .map((name) => `machines/${name}.ugm`);

const WIDTH = 320;
const HEIGHT = 200;
const LEFT = 16; // the ground's first pixel in the picture's 352, and its first line
const TOP = 19;

// ----- what the cartridge holds -----

const DISC = 128;
// A dot of the disc, a CRY colour: 0 is not drawn.
const disc = (x: number, y: number): number => {
  const [dx, dy] = [x - 63.5, y - 63.5];
  const far = Math.hypot(dx, dy);
  if (far > 63) return 0;
  const tile = (((x >> 4) ^ (y >> 4)) & 1) === 1;
  if (dx > 8 && Math.abs(dy) < 5) return 0x88ff; // a hand, so that its turning shows
  return ((tile ? 0xf4 : 0x2b) << 8) | Math.round(230 - 2 * far);
};
const BALL = 32;
const ball = (x: number, y: number): number => {
  const [dx, dy] = [x - 15.5, y - 15.5];
  return dx * dx + dy * dy > 15.8 * 15.8 ? 0 : Math.min(15, 1 + Math.floor(Math.hypot(dx + 6, dy + 6) / 1.6));
};
const TEXT = ['UGM TEST CARD  ATARI JAGUAR', 'PAD MOVES   A B TURN   C HOLDS SIZE'];
const ROWS = [8, 184]; // on the ground
const LETTERS: Record<string, string> = { ...FONT, F: '_PP^PPP', I: 'NDDDDDN', J: 'GBBBBRL', L: 'PPPPPP_', P: '^QQ^PPP', Z: '_ABDHP_' };
const LINES = TEXT.map((t) => [...t.padStart(20 + (t.length >> 1)).padEnd(WIDTH / 8)]);
const textDot = (line: number, x: number, y: number): number => { const rows = LETTERS[LINES[line][x >> 3]]; return rows && x % 8 < 5 && y < 7 ? glyph(rows)[y][x & 7] & 1 : 0; };
// The table of colours: the ball's 16, and the text's 2 from 16 on.
const TABLE = [0, ...range(15).map((k) => 0x4f00 | (240 - 13 * k)), 0, 0x88ff];
const SINES = range(256).map((k) => Math.round(16384 * Math.sin((2 * Math.PI * k) / 256))); // 16384 is 1

const packed = (width: number, height: number, bits: number, dot: (x: number, y: number) => number): number[] =>
  range((width * height * bits) / 8).map((at) => { const first = (at * 8) / bits; return range(8 / bits).reduce((v, k) => (v << bits) | dot((first + k) % width, Math.floor((first + k) / width)), 0); });
const halves = (ws: number[]): number[] => ws.flatMap((w) => [(w >> 8) & 0xff, w & 0xff]);
const DATA = 0x804000;
const PARTS = {
  disc: halves(range(DISC * DISC).map((k) => disc(k % DISC, k >> 7))),
  ball: packed(BALL, BALL, 4, ball),
  text0: packed(WIDTH, 8, 1, (x, y) => textDot(0, x, y)),
  text1: packed(WIDTH, 8, 1, (x, y) => textDot(1, x, y)),
  sines: SINES.flatMap((v) => halves([v >> 16, v])),
  colours: halves(TABLE),
};
type Part = keyof typeof PARTS;
const AT = {} as Record<Part, number>;
let end = DATA;
for (const name of Object.keys(PARTS) as Part[]) { AT[name] = end; end = (end + PARTS[name].length + 15) & ~15; }

// ----- the RAM -----

const LIST = 0x2000;
const READY = 0x3000; // the last frame that is drawn, and the last that is shown
const SHOWN = 0x3004;
const TURN = 0x3008; // by how much the disc's angle and that of its size go on for each frame
const GROW = 0x300c;
const NUMBERS = 0x3010; // du, dv, u, v of the disc's first dot, for each buffer
const DISC_RAM = 0x8000;
const GROUND = 0x40000; // two buffers, so far apart
const APART = 0x20000;

// ----- the list of objects -----

const phrase = (...fields: [value: number, at: number][]): number[] => { const v = fields.reduce((p, [value, at]) => p | (BigInt(value) << BigInt(at)), 0n); return [Number(v >> 32n), Number(v & 0xffffffffn)]; };
const HALF = (y: number): number => 24 + 2 * (TOP - 1 + y); // the half line in which a line of the ground is drawn: the one before it is shown
const bitmap = (at: number, next: number, x: number, y: number, height: number, depth: number, phrases: number, index: number, open: number): number[] => [
  ...phrase([HALF(y), 3], [height, 14], [next >> 3, 24], [at >> 3, 43]),
  ...phrase([LEFT + x, 0], [depth, 12], [1, 15], [phrases, 18], [phrases, 28], [index, 38], [open, 47]),
];
const PLACE = { ground: LIST + 0x10, ball: LIST + 0x20, text0: LIST + 0x30, text1: LIST + 0x40, stop: LIST + 0x50 };
const START = [40, 84]; // the ball's
const LIST_LONGS = [
  ...phrase([3, 0], [HALF(0), 3], [1, 14], [PLACE.stop >> 3, 24]), // to the stop above the ground
  ...phrase([3, 0], [HALF(HEIGHT), 3], [2, 14], [PLACE.stop >> 3, 24]), // and below it
  ...bitmap(GROUND, PLACE.ball, 0, 0, HEIGHT, 4, WIDTH / 4, 0, 0),
  ...bitmap(AT.ball, PLACE.text0, 0, 0, BALL, 2, BALL / 16, 0, 1),
  ...bitmap(AT.text0, PLACE.text1, 0, ROWS[0], 8, 0, WIDTH / 64, 8, 1),
  ...bitmap(AT.text1, PLACE.stop, 0, ROWS[1], 8, 0, WIDTH / 64, 8, 1),
  0, 4,
];

// ----- the graphics processor's program -----

const GPU = 0xf03000;
const B = { base1: 0xf02200, flags1: 0xf02204, clip: 0xf02208, pixel1: 0xf0220c, step1: 0xf02210, part1: 0xf02214, fraction1: 0xf02218, inc1: 0xf0221c, incPart1: 0xf02220,
  base2: 0xf02224, flags2: 0xf02228, mask2: 0xf0222c, pixel2: 0xf02230, step2: 0xf02234, cmd: 0xf02238, count: 0xf0223c, patd: 0xf02268, iinc: 0xf02270, light: 0xf0227c };
const BY_PHRASES = 0 << 16;
const BY_PIXELS = 1 << 16;
const BY_FRACTIONS = 3 << 16;
const window = (width: number): number => { const e = Math.floor(Math.log2(width)); return (4 << 3) | (((e << 2) | ((width / 2 ** e - 1) * 4)) << 9); }; // of pixels of 16 bits
// The ground: line y has the colour hue(y), and its light grows by STEP a pixel, in 65536ths, from first(y).
const hue = (y: number): number => (((y >> 4) + 1) << 4) | 0x3;
const STEP = 0x4800;
const first = (y: number): number => 0x300000 + y * 0x6000;
const SQUARE = 160; // the part of the ground that the disc is drawn into
const CORNER = [80, 20];

function graphics(): Uint8Array {
  const a = new AsmJaguar(GPU);
  const put = (v: number, at: number): void => { a.set(at, 20).set(v, 21).store('store', 21, 20); };
  const give = (from: number, at: number): void => { a.set(at, 20).store('store', from, 20); };
  const idle = (name: string): void => { a.set(B.cmd, 20).label(name).two('load', 20, 21).number('btst', 0, 21).jr('eq', name).nop(); };
  a.set(0, 10).set(0, 11).set(READY, 1).set('frame', 26).set('line', 27); // r10 the disc's angle, r11 that of its size
  a.label('frame').two('load', 1, 2).set(SHOWN, 3).two('load', 3, 4).two('cmp', 2, 4).jump('ne', 26).nop();
  a.quick('addq', 1, 2); // r2 the frame to draw, r3 its buffer
  a.two('move', 2, 5).number('moveq', 1, 6).two('and', 6, 5).shlq(17, 5).set(GROUND, 3).two('add', 5, 3);
  // The ground. r7 the line, r8 its first light, r9 its colours.
  give(3, B.base1);
  put(window(WIDTH) | BY_PHRASES, B.flags1);
  put(4 * STEP, B.iinc);
  a.number('moveq', 0, 7).set(first(0), 8);
  a.label('line').two('move', 7, 9).quick('shrq', 4, 9).quick('addq', 1, 9).shlq(4, 9).quick('addq', 3, 9).shlq(8, 9);
  a.two('move', 9, 12).shlq(16, 12).two('or', 12, 9);
  a.set(B.patd, 20).store('store', 9, 20).quick('addq', 4, 20).store('store', 9, 20);
  a.two('move', 8, 12).set(B.light, 20).set(STEP, 21);
  for (let k = 0; k < 4; k++) a.store('store', 12, 20).two('add', 21, 12).quick('addq', 4, 20);
  a.two('move', 7, 12).shlq(16, 12);
  give(12, B.pixel1);
  put((1 << 16) | WIDTH, B.count);
  put((1 << 16) | (1 << 12), B.cmd); // the pattern, shaded
  idle('shading');
  a.set(first(1) - first(0), 21).two('add', 21, 8).quick('addq', 1, 7).set(HEIGHT, 21).two('cmp', 21, 7).jump('ne', 27).nop();
  // The angles, and the sine and the cosine of the first: r13, r14.
  a.set(TURN, 20).two('load', 20, 21).two('add', 21, 10).set(GROW, 20).two('load', 20, 21).two('add', 21, 11);
  const sine = (angle: number, to: number, by: number): void => { a.two('move', angle, to).quick('addq', 32, to); if (by) a.quick('addq', by, to); a.quick('subq', 32, to).shlq(24, to).quick('shrq', 22, to).set(AT.sines, 20).two('add', 20, to).two('load', to, to); };
  sine(10, 13, 0);
  a.two('move', 10, 15);
  for (let k = 0; k < 2; k++) a.quick('addq', 32, 15);
  sine(15, 14, 0);
  sine(11, 16, 0);
  // r13 = dv, r14 = du: a dot of the disc for a pixel, in 65536ths; r16 the size's 1024ths.
  a.quick('sharq', 5, 16).set(1100, 21).two('add', 21, 16);
  for (const n of [13, 14]) a.two('imult', 16, n).quick('sharq', 8, n);
  // r17 = 80 du, r18 = 80 dv, r5 = u, r6 = v of the first dot.
  for (const [n, to] of [[14, 17], [13, 18]]) a.two('move', n, to).shlq(6, to).two('move', n, 21).shlq(4, 21).two('add', 21, to);
  a.set(64 << 16, 5).two('move', 5, 6).two('sub', 17, 5).two('add', 18, 5).two('sub', 18, 6).two('sub', 17, 6);
  // What it is drawn with goes to the RAM, for the check.
  a.two('move', 2, 21).number('moveq', 1, 22).two('and', 22, 21).shlq(4, 21).set(NUMBERS, 20).two('add', 21, 20);
  for (const n of [14, 13, 5, 6]) a.store('store', n, 20).quick('addq', 4, 20);
  // The pointer has the places' whole parts in one register and their fractions in another, y above x.
  a.set(0xffff0000, 24).set(0xffff, 25);
  const pair = (x: number, y: number, whole: number, part: number): void => {
    a.two('move', x, 21).quick('shrq', 16, 21).two('move', y, 22).two('and', 24, 22).two('or', 22, 21);
    give(21, whole);
    a.two('move', x, 21).two('and', 25, 21).two('move', y, 22).shlq(16, 22).two('or', 22, 21);
    give(21, part);
  };
  pair(5, 6, B.pixel1, B.fraction1);
  pair(14, 13, B.inc1, B.incPart1);
  // To the next line: back by 160 pixels, and one down: -dv - 160 du, du - 160 dv.
  a.two('move', 13, 5).one('neg', 5).two('sub', 17, 5).two('sub', 17, 5).two('move', 14, 6).two('sub', 18, 6).two('sub', 18, 6);
  pair(5, 6, B.step1, B.part1);
  put(DISC_RAM, B.base1);
  put(window(DISC) | BY_FRACTIONS, B.flags1);
  put((DISC << 16) | DISC, B.clip);
  give(3, B.base2);
  put(window(WIDTH) | BY_PIXELS, B.flags2);
  put((CORNER[1] << 16) | CORNER[0], B.pixel2);
  put((1 << 16) | (-SQUARE & 0xffff), B.step2);
  a.number('moveq', 0, 21).set(B.patd, 20).store('store', 21, 20).quick('addq', 4, 20).store('store', 21, 20);
  put((SQUARE << 16) | SQUARE, B.count);
  // The source is read, clipped to A1's window, and copied where it is not 0; both steps are added, A1's with its fraction.
  put(1 | (1 << 6) | (1 << 8) | (1 << 9) | (1 << 10) | (1 << 11) | (0xc << 21) | (1 << 27), B.cmd);
  idle('turning');
  a.store('store', 2, 1).jump('always', 26).nop();
  return a.bytes();
}

// ----- the signal processor's -----

const DSP = 0xf1b000;
const SCLK = 19;
const RATE = 26590906 / (64 * (SCLK + 1));
const NOTES = [440, 660];

function sound(): Uint8Array {
  const a = new AsmJaguar(DSP);
  a.set('start', 0).jump('always', 0).nop().org(DSP + 16).set('sample', 30).jump('always', 30).nop();
  // Registers of bank 0: r1, r2 the tones' places, r3, r4 their steps, r5 the sine, r6 the right word's address, r31 the stack.
  a.label('sample').set(0xf1a100, 30).two('load', 30, 29);
  for (const k of [0, 1]) {
    a.two('add', 3 + k, 1 + k).two('move', 1 + k, 7).quick('shrq', 25, 7).shlq(2, 7).two('add', 5, 7).two('load', 7, 8).quick('sharq', 2, 8);
    a.two('move', 6, 9);
    if (k === 0) a.quick('addq', 4, 9); // the left word's
    a.store('store', 8, 9);
  }
  a.number('bclr', 3, 29).number('bset', 10, 29).two('load', 31, 28).quick('addq', 2, 28).quick('addqt', 4, 31).jump('always', 28).store('store', 29, 30);
  a.label('start').set(DSP + 0x1000, 31).number('moveq', 0, 1).number('moveq', 0, 2);
  NOTES.forEach((hz, k) => a.set(Math.round((hz / RATE) * 2 ** 32), 3 + k));
  a.set(0xf1d200, 5).set(0xf1a148, 6);
  a.set(0xf1a150, 20).number('moveq', SCLK, 21).store('store', 21, 20).quick('addq', 4, 20).number('moveq', 0x15, 21).store('store', 21, 20);
  a.set(0xf1a100, 20).number('moveq', 1, 21).shlq(5, 21).store('store', 21, 20);
  a.label('wait').jr('always', 'wait').nop();
  return a.bytes();
}

// ----- the 68000's -----

export function testCard(): Uint8Array {
  const code = { gpu: graphics(), dsp: sound() };
  const a = new Asm68k(0x800000);
  a.org(0x800400).dcl(0x04040404, 0x802000, 0).org(0x802000);
  const copy = (name: string, from: number | string, to: number, longs: number): void => { a.lea(abs(from), 0).lea(abs(to), 1).move('w', imm(longs - 1), d(7)).label(name).move('l', post(0), post(1)).db('f', 7, name); };
  a.move('l', imm(0x00070007), abs(0xf0210c)).move('l', imm(0x00070007), abs(0xf1a10c));
  for (const at of [READY, SHOWN]) a.move('l', imm(0), abs(at));
  a.move('l', imm(1), abs(TURN)).move('l', imm(1), abs(GROW));
  copy('disc', AT.disc, DISC_RAM, PARTS.disc.length / 4);
  copy('list', 'objects', LIST, LIST_LONGS.length);
  a.lea(abs(AT.colours), 0).lea(abs(0xf00400), 1).move('w', imm(TABLE.length - 1), d(7)).label('colours').move('w', post(0), post(1)).db('f', 7, 'colours');
  copy('graphics', 'gpu', GPU, code.gpu.length / 4);
  copy('sound', 'dsp', DSP, code.dsp.length / 4);
  a.move('w', imm(START[0]), d(2)).move('w', imm(START[1]), d(3));
  a.move('l', imm('shown'), abs(0x100)); // the vector 64
  a.move('w', imm(LIST), abs(0xf00020)).move('w', imm(0), abs(0xf00022));
  a.move('w', imm(HALF(HEIGHT) | 1), abs(0xf0004e)).move('w', imm(1), abs(0xf000e0));
  a.move('l', imm(GPU), abs(0xf02110)).move('l', imm(1), abs(0xf02114)).move('l', imm(DSP), abs(0xf1a110)).move('l', imm(1), abs(0xf1a114));
  a.label('wait').stop(0x2000).b('ra', 'wait');
  // Below the ground, once in a frame: the list again, with the last ground that is drawn and the ball's place.
  a.label('shown').move('l', abs(READY), d(0)).move('l', d(0), abs(SHOWN));
  a.andi('l', 1, d(0)).swap(0).add('l', d(0), 0).addi('l', GROUND, d(0)).lsl('l', 8, 0).ori('l', PLACE.ball >> 11, d(0));
  a.move('l', d(0), abs(PLACE.ground)).move('l', imm(LIST_LONGS[5]), abs(PLACE.ground + 4));
  a.move('l', imm(LIST_LONGS[8]), abs(PLACE.ball)).move('w', d(3), d(0)).andi('l', 0xffff, d(0)).lsl('l', 4, 0).addi('l', LIST_LONGS[9], d(0)).move('l', d(0), abs(PLACE.ball + 4));
  a.move('w', d(2), d(0)).andi('l', 0xffff, d(0)).addi('l', LIST_LONGS[11], d(0)).move('l', d(0), abs(PLACE.ball + 12));
  for (const [k, at] of [[12, PLACE.text0], [16, PLACE.text1]]) a.move('l', imm(LIST_LONGS[k]), abs(at)).move('l', imm(LIST_LONGS[k + 1]), abs(at + 4));
  // The pad: a direction or a button is 0 while it is held.
  const column = (code: number): void => { a.move('w', imm(0x8100 | code), abs(0xf14000)); };
  column(0xfe);
  a.move('w', abs(0xf14000), d(4)).move('w', abs(0xf14002), d(5)).lsr('w', 8, 4);
  for (const [bit, n, by, last] of [[0, 3, -2, 0], [1, 3, 2, HEIGHT - BALL], [2, 2, -2, 0], [3, 2, 2, WIDTH - BALL]]) {
    a.btst(bit, d(4)).b('ne', `not${bit}`).cmpi('w', last, d(n)).b('eq', `not${bit}`);
    if (by < 0) a.subq('w', -by, d(n)); else a.addq('w', by, d(n));
    a.label(`not${bit}`);
  }
  a.moveq(1, 0).btst(1, d(5)).b('ne', 'no_a').moveq(4, 0).label('no_a');
  column(0xfd);
  a.move('w', abs(0xf14002), d(5)).btst(1, d(5)).b('ne', 'no_b').moveq(-3, 0).label('no_b').move('l', d(0), abs(TURN));
  column(0xfb);
  a.moveq(1, 0).move('w', abs(0xf14002), d(5)).btst(1, d(5)).b('ne', 'no_c').moveq(0, 0).label('no_c').move('l', d(0), abs(GROW));
  a.move('w', imm(0x0101), abs(0xf000e0)).move('w', imm(0), abs(0xf000e2)).rte();
  a.org((a.here + 7) & ~7).label('objects').dcl(...LIST_LONGS).label('gpu').dcb(code.gpu).label('dsp').dcb(code.dsp);
  if (a.here > DATA) throw new Error('the program reaches the data');
  for (const name of Object.keys(PARTS) as Part[]) a.org(AT[name]).dcb(PARTS[name]);
  return a.bytes();
}

// ----- what comes of it -----

// The tables of colours in Tom's description, in which `v; n` is v for n times.
function table(source: string, name: string): number[] {
  const list = new RegExp(`const ${name}: u8\\[\\d+\\] = \\[([^\\]]*)\\]`).exec(source)![1];
  return list.split(',').flatMap((part) => { const [v, n] = part.split(';').map(Number); return Array.from({ length: n || 1 }, () => v); });
}
export function colours(tom: string): (cry: number) => number {
  const [red, green] = [table(tom, 'JAGUAR_CRY_RED'), table(tom, 'JAGUAR_CRY_GREEN')];
  return (cry) => {
    const [row, column, light] = [cry >> 12, (cry >> 8) & 15, cry & 0xff];
    const lit = (v: number): number => Math.floor((v * light) / 255);
    return (lit(red[cry >> 8]) << 16) | (lit(green[(row > 7 ? 15 - row : row) * 16 + column]) << 8) | lit(red[(15 - row) * 16 + column]);
  };
}

// The consoles of each standard: the columns of 2 clocks and the lines that the start-up program's times show, the first line of
// the ground, and the ticks in a frame.
const CONSOLES = [
  { name: 'NTSC', root: 'jaguar', columns: 704, lines: 238, top: TOP, frame: 262 * 845 },
  { name: 'PAL', root: 'jaguar(PAL = 1)', columns: 739, lines: 283, top: TOP - 5, frame: 312 * 851 },
];
// The picture as CRY colours, of a disc drawn with du, dv, u and v; 0 is black. A pixel is 4 clocks wide.
function dots([du, dv, u, v]: number[], columns: number, lines: number, top: number): Uint16Array {
  return Uint16Array.from({ length: columns * lines }, (_, k) => {
    const [x, y] = [((k % columns) >> 1) - LEFT, Math.floor(k / columns) - top];
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return 0;
    for (const line of [0, 1]) if (y >= ROWS[line] && y < ROWS[line] + 8 && textDot(line, x, y - ROWS[line])) return TABLE[17];
    const [bx, by] = [x - START[0], y - START[1]];
    if (bx >= 0 && bx < BALL && by >= 0 && by < BALL && ball(bx, by)) return TABLE[ball(bx, by)];
    const [px, py] = [x - CORNER[0], y - CORNER[1]];
    if (px >= 0 && px < SQUARE && py >= 0 && py < SQUARE) {
      const across = (u + px * du - py * dv) >> 16;
      const down = (v + px * dv + py * du) >> 16;
      if (across >= 0 && across < DISC && down >= 0 && down < DISC && disc(across, down)) return disc(across, down);
    }
    return (hue(y) << 8) | ((first(y) + x * STEP) >> 16);
  });
}

export const jaguarTestCard: Check = {
  id: 'jaguar-test-card',
  machine: 'jaguar',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const colour = colours(sources.find((x) => x.file.endsWith('tom.ugm'))!.text);
    const items: ItemResult[] = [];
    for (const { name, root, columns, lines, top, frame } of CONSOLES) {
      const s = new Session(elaborate(sources, root), wasm);
      s.load('cartridge', testCard());
      s.load('start_rom', startRom());
      s.load('tables', waves());
      s.run(Math.round(frame * 89.5));
      const long = (at: number): number => Number(s.machine.memValue(s.machine.memSlot('ram'), at >> 2)) | 0;
      const drawn = long(SHOWN);
      const expected = dots(range(4).map((k) => long(NUMBERS + 16 * (drawn & 1) + 4 * k)), columns, lines, top);
      const shown = s.run(frame, { untilFrame: true }).frames[0];
      let wrong = drawn && shown?.width === columns && shown.height === lines ? 0 : expected.length;
      if (!wrong) expected.forEach((cry, k) => { if (((shown.rgba[4 * k] << 16) | (shown.rgba[4 * k + 1] << 8) | shown.rgba[4 * k + 2]) !== colour(cry)) wrong++; });
      items.push({ id: `${name}: the picture, the shaded ground, the disc, the ball and the text`, passed: wrong ? 0 : 1, total: 1, failures: wrong ? [`${wrong} dots differ`] : [] });
      const audio = s.run(frame * 60).audio.find((x) => x.name === 'sound')!;
      NOTES.forEach((hz, k) => {
        const got = frequency(audio.channels[k], (name === 'PAL' ? 13296950 : 13295453) / 128);
        const ok = Math.abs(got.hz - hz) < 1 && got.span > 8000;
        items.push({ id: `${name}: the tone on the ${['left', 'right'][k]}, ${hz} Hz`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`${got.hz.toFixed(2)} Hz, ${got.span} high`] });
      });
    }
    return { check: this.id, unit: 'part', items };
  },
};
