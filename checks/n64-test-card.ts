// UGM's test card for the Nintendo 64 (machines/n64), under UGM's licence: a cartridge that this file assembles
// (checks/asmmips.ts), which Play serves. Each part of the console has a share: the signal processor turns the corners of two
// cubes with its vector unit and makes the sound, two tones, one on each side; the processor lays the corners out on the
// screen with its floating point, sets every triangle up, and reads the pad, whose stick moves the cubes and whose buttons A
// and B turn them faster and back; and the drawing chip draws the sky, the floor and the cubes, with textures in
// perspective, depths and smooth edges, and two lines of text, into two pictures that take turns.
//
// The check runs the card on the WebAssembly tier, on the console of each standard, and judges:
// - the picture that the console shows as the card's FRAMEth, dot for dot: it has the SHA-256 of the one that ares's
//   Nintendo 64 (https://github.com/ares-emulator/ares, ISC, its drawing chip paraLLEl-RDP, MIT) shows, driven by
//   test/n64-ares-oracle.cpp; test/n64-test-card.test.ts compiles ares (fetched at test time, never stored here) and requires
//   that it gives exactly these hashes;
// - the tones, over the second after: 440 Hz on the left and 660 Hz on the right, within 1 Hz.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { AsmMips, COP0, R } from './asmmips.ts';
import { range } from './genesis-ares.ts';
import { frequency } from './genesis-test-card.ts';
import { FILES } from './n64-ares.ts';
import { startRom } from './n64-start-rom.ts';
import { FONT, glyph } from './neo-geo-test-card.ts';

const { zero, v0, v1, a0, a1, a2, a3, t0, t1, t2, t3, t4, t5, t6, t7, s0, s1, s2, s3, s4, s5, s6, s7, t8, t9, gp, fp, ra } = R;

const WIDTH = 320;
const HEIGHT = 240;
const ENTRY = 0x80000400;

// ----- the memory -----

const PICTURES = [0x200000, 0x240000];
const DEPTHS = 0x280000;
const LISTS = [0x2c0000, 0x2c8000]; // of the drawing chip's commands
const SOUND = 0x2d0000; // three stretches of 2 KiB
const PAD = 0x2d4000; // the list of messages, and 64 bytes on its answer
export const FRAME = 100;
export const STATE = 0x2d5000; // the number of the picture that is shown; then the cubes' place, across and down
const WORK = 0x802d6000; // corners and vertices, in the cache

// ----- what the cartridge holds -----

const rgba = (r: number, g: number, b: number): number => ((r >> 3) << 11) | ((g >> 3) << 6) | ((b >> 3) << 1) | 1;
const LETTERS: Record<string, string> = { ...FONT, F: '_PP^PPP', L: 'PPPPPP_', P: '^QQ^PPP', '6': 'NPP^QQN', '4': 'BFJR_BB' };
const letter = (c: string, x: number, y: number): boolean => { const rows = LETTERS[c]; return !!rows && x >= 0 && x < 5 && y >= 0 && y < 7 && glyph(rows)[y][x] === 1; };
// 32 x 32 pixels each: a side of a cube, and the floor's four tiles.
const side = (x: number, y: number): number => {
  if (Math.min(x, y, 31 - x, 31 - y) < 2) return rgba(255, 255, 255);
  if (letter('UGM'[Math.floor((x - 7) / 6)], (x - 7) % 6, Math.floor((y - 9) / 2))) return rgba(255, 255, 255);
  return rgba(150 + ((x ^ y) & 4) * 6, 150 + ((x ^ y) & 4) * 6, 160);
};
const floor = (x: number, y: number): number => ((x >> 4) ^ (y >> 4) ? rgba(230, 226, 214) : rgba(70, 92, 110));
const TEXT = ['UGM TEST CARD   NINTENDO 64', 'STICK MOVES   A FASTER   B BACK'];
const LINES = TEXT.map((t) => t.padStart((40 + t.length) >> 1).padEnd(40));
const SINES = (n: number): number[] => range(n).map((k) => Math.round(32767 * Math.sin((2 * Math.PI * k) / n)) & 0xffff);
const halves = (hs: number[]): number[] => range(hs.length >> 1).map((k) => ((hs[2 * k] << 16) | hs[2 * k + 1]) >>> 0);
const texture = (dot: (x: number, y: number) => number): number[] => halves(range(1024).map((k) => dot(k & 31, k >> 5)));
const floats = (...vs: number[]): number[] => [...new Uint32Array(new Float32Array(vs).buffer)];

// ----- the drawing chip's commands -----

type Mix = [a: number, b: number, c: number, d: number]; // (a - b) * c + d
const NONE: Mix = [15, 15, 31, 7];
const TEXEL = 1, CONSTANT = 3, SHADE = 4;
const combine = (colour: Mix, alpha: number): number[] => {
  const [a, b, c, d] = colour;
  return [((0x3c << 24) | (a << 20) | (c << 15) | (7 << 12) | (7 << 9) | (a << 5) | c) >>> 0, ((b << 28) | (b << 24) | (7 << 21) | (7 << 18) | (d << 15) | (7 << 12) | (alpha << 9) | (d << 6) | (7 << 3) | alpha) >>> 0];
};
const modes = (high: number, low: number): number[] => [(0x2f << 24) | high, low];
const PERSPECTIVE = 0x80000, MIXED = 0x2c00, FILL = 0x300000, PLAIN = 0x30; // four pixels of a texture mixed; no noise in alpha
const SMOOTH = 0x00552048; // edges mixed with what is behind them
const DEPTH = 0x30; // compared and written
const OPAQUE = 0x0f0a4000, HOLES = 1;
const [PIPE, LOADED, DONE_DRAWING] = [[0x27000000, 0], [0x26000000, 0], [0x29000000, 0]];
const corner = (x: number, y: number): number => ((x * 4) << 12) | (y * 4);
const tile = (format: number, size: number, line: number, n: number, mask: number): number[] => [((0x35 << 24) | (format << 21) | (size << 19) | (line << 9)) >>> 0, (n << 24) | (mask << 14) | (mask << 4)];
const loadSquare = (address: number): number[] => [
  ...PIPE, (0x3d << 24) | (2 << 19) | 31, address, ...tile(0, 2, 8, 7, 0), 0x34000000, (7 << 24) | corner(31, 31), ...LOADED, ...tile(0, 2, 8, 0, 5), 0x32000000, corner(31, 31),
];
// A line of text, with its shadow.
const line = (address: number, y: number): number[] => [
  ...PIPE, (0x3d << 24) | (4 << 21) | (1 << 19) | 159, address, ...tile(4, 1, 20, 7, 0), 0x34000000, (7 << 24) | corner(159, 7), ...LOADED, ...tile(4, 0, 20, 0, 0), 0x32000000, corner(319, 7),
  ...[[1, 0x000000ff], [0, 0xffffffff]].flatMap(([by, colour]) => [...PIPE, 0x3a000000, colour, ((0x24 << 24) | corner(WIDTH, y + by + 8)) >>> 0, corner(by, y + by), 0, (1024 << 16) | 1024]),
];

// ----- the signal processor's program -----

// Its memory: a sine of 256 steps; the corners' places x, y, z; three rows that turn them; what comes of it; then where the
// sound goes (0: none is asked for), the tones' places in the sine and their steps; and from 800h on the sound.
const [CORNERS, ROWS, TURNED, ASKED, MADE] = [0x200, 0x230, 0x260, 0x290, 0x800];
const SAMPLES = 512;
function signal(): number[] {
  const a = new AsmMips(0);
  a.label('start');
  for (const k of range(6)) a.vload('q', 1 + k, 0, CORNERS + 16 * k, 0);
  for (const k of range(3)) a.v('vmulf', 7, 1, 4 + k, 8).v('vmacf', 7, 2, 4 + k, 9).v('vmacf', 7, 3, 4 + k, 10).vstore('q', 7, 0, TURNED + 16 * k, 0);
  a.mem('lw', 9, ASKED, 0).li(8, MADE).b('beq', 9, 0, 'end').li(10, MADE + 4 * SAMPLES);
  range(2).forEach((k) => a.mem('lw', 11 + k, ASKED + 4 + 4 * k, 0).mem('lw', 13 + k, ASKED + 12 + 4 * k, 0));
  a.label('sample');
  range(2).forEach((k) => a.op('addu', 11 + k, 11 + k, 13 + k).shift('srl', 15, 11 + k, 23).imm('andi', 15, 15, 0x1fe).mem('lh', 16, 0, 15).shift('sra', 16, 16, 2).mem('sh', 16, 2 * k, 8));
  a.imm('addiu', 8, 8, 4).b('bne', 8, 10, 'sample').nop();
  range(2).forEach((k) => a.mem('sw', 11 + k, ASKED + 4 + 4 * k, 0));
  a.li(8, MADE).mtc0(8, 0).mtc0(9, 1).li(8, 4 * SAMPLES - 1).mtc0(8, 3).label('busy').mfc0(8, 6).b('bne', 8, 0, 'busy').nop();
  a.label('end').break().nop().b('beq', 0, 0, 'start').nop();
  return a.words();
}
const CORNER = 0x4000;
const signalMemory = (): number[] => [...halves(SINES(256)), ...halves([0, 1, 2].flatMap((axis) => range(8).map((k) => ((k >> axis) & 1 ? CORNER : -CORNER) & 0xffff)))];

// ----- the processor's -----

// A vertex: x and y on the screen, red, green, blue, alpha, the place in the texture times w, w, and the depth.
const VERTEX = 40;
const NEAR = 2; // the distance whose w is 1
const FOCUS = 200;
const vertex = (x: number, y: number, z: number, s: number, t: number, colour: number[]): number[] => {
  const w = NEAR / z;
  return floats(160 + (FOCUS * x) / z, 130 + (FOCUS * y) / z, ...colour, 255, s * 32 * w, t * 32 * w, 32767 * w, 32767 * (1 - w));
};
const [TOP, HORIZON, FAR, CLOSE] = [[24, 40, 96], [214, 150, 120], [214, 150, 120], [255, 255, 255]];
const flat = (x: number, y: number, colour: number[]): number[] => floats(x, y, ...colour, 255, 0, 0, 32767, 32767);
const GROUND = 1.7;
const BACKDROP = [
  ...flat(0, 0, TOP), ...flat(320, 0, TOP), ...flat(0, 144, HORIZON), ...flat(320, 144, HORIZON),
  ...[[-28, 30, FAR], [28, 30, FAR], [-2.6, 2.6, CLOSE], [2.6, 2.6, CLOSE]].map(([x, z, c]) => vertex(x as number, GROUND, z as number, 8 * (x as number), -8 * (z as number), c as number[])).flat(),
];
// The sides of a cube: four corners in turn, and a colour.
const SIDES: [number[], number[]][] = [
  [[0, 1, 3, 2], [255, 120, 110]], [[5, 4, 6, 7], [120, 200, 255]], [[4, 0, 2, 6], [255, 214, 110]], [[1, 5, 7, 3], [140, 240, 140]], [[4, 5, 1, 0], [226, 150, 255]], [[2, 3, 7, 6], [255, 255, 255]],
];
// What a console of each standard needs: the picture's registers from 14h on but for its scales, and the tones' steps.
export const NOTES = [440, 660];
const DAC = 2207;
const RATES = [49656530, 48681818].map((clock) => clock / (DAC + 1)); // PAL, NTSC
const STANDARDS = [
  [0x0404233a, 625, 0x00150c69, 0x0c6f0c6e, 0x00800300, 0x005f0239, 0x0009026b],
  [0x03e52239, 525, 3093, 0x0c150c15, 0x006c02ec, 0x002501ff, 0x000e0204],
].map((list, k) => [...list, ...NOTES.map((hz) => Math.round((hz / RATES[k]) * 2 ** 32))]);

export function testCard(): Uint8Array {
  const a = new AsmMips(ENTRY);
  let made = 0;
  const name = (): string => `made${made++}`;
  const uncached = (address: number): number => (0xa0000000 | address) >>> 0;
  const write = (address: number, v: number | string): void => { a.li(t0, address).li(t1, v).mem('sw', t1, 0, t0); };
  const until = (address: number, mask: number, set: boolean): void => { const l = name(); a.li(t0, address).label(l).mem('lw', t1, 0, t0).li(t2, mask).op('and', t1, t1, t2).b(set ? 'beq' : 'bne', t1, zero, l).nop(); };
  const copy = (from: number | string, to: number, words: number): void => {
    const l = name();
    a.li(t0, from).li(t1, to).li(t2, words).label(l).mem('lw', t3, 0, t0).mem('sw', t3, 0, t1).imm('addiu', t0, t0, 4).imm('addiu', t2, t2, -1).b('bne', t2, zero, l).imm('addiu', t1, t1, 4);
  };
  const physical = (label: string): (() => number) => () => a.value(label) & 0x1fffffff;
  const number = (f: number, v: number): void => { a.li(t0, floats(v)[0]).mtc1(t0, f); };
  const [SP, DPC, MI, VI, AI, SI] = [0xa4040000, 0xa4100000, 0xa4300000, 0xa4400000, 0xa4500000, 0xa4800000];
  const program = signal();

  // Results too small for a number of 32 bits become 0.
  a.li(R.sp, 0x80380000).li(t0, 0x01000000).ctc1(t0, 31);
  copy('signal_memory', 0xa4000000, signalMemory().length);
  copy('signal', 0xa4001000, program.length);
  write(SP + 0x40000, 0);
  for (const k of range(3)) write(uncached(STATE + 4 * k), 0);
  // The picture and the sound of this standard; s4 is its row of the table.
  a.li(t0, 0x80000300).mem('lw', t0, 0, t0).li(t1, STANDARDS[0].length * 4).hilo('multu', t0, t1).mflo(t0).li(s4, 'standards').op('addu', s4, s4, t0);
  a.li(t0, 0xa4000000);
  range(2).forEach((k) => a.mem('sw', zero, ASKED + 4 + 4 * k, t0).mem('lw', t1, 28 + 4 * k, s4).mem('sw', t1, ASKED + 12 + 4 * k, t0));
  a.li(t0, VI);
  range(7).forEach((k) => a.mem('lw', t1, 4 * k, s4).mem('sw', t1, 0x14 + 4 * k, t0));
  a.li(t1, 0x200).mem('sw', t1, 0x30, t0).li(t1, 0x400).mem('sw', t1, 0x34, t0).li(t1, WIDTH).mem('sw', t1, 8, t0).li(t1, 2).mem('sw', t1, 12, t0).li(t1, PICTURES[0]).mem('sw', t1, 4, t0).li(t1, 0x13012).mem('sw', t1, 0, t0);
  write(AI + 16, DAC);
  write(AI + 20, 15);
  write(AI + 8, 1);
  copy('messages', uncached(PAD), 32);
  write(DPC + 12, 0x15); // the lists are in the main memory
  // s0 the number of the picture to draw (number 0 is black), s1 the cubes' angle, s2 the sound's stretch.
  a.li(s0, 1).li(s1, 0).li(s2, 0);

  // ----- once a picture -----
  a.label('picture');
  until(MI + 8, 8, true);
  a.li(t0, VI).mem('sw', zero, 16, t0).imm('addiu', t1, s0, -1);
  a.li(t2, uncached(STATE)).mem('sw', t1, 0, t2);
  a.imm('andi', t1, t1, 1).shift('sll', t1, t1, 18).li(t2, PICTURES[0]).op('addu', t1, t1, t2).mem('sw', t1, 4, t0);

  // The pad: what it said to the last question, and the question again. s3: how far the cubes turn.
  until(SI + 0x18, 3, false);
  a.li(t0, uncached(PAD + 64)).li(t1, uncached(STATE)).mem('lbu', t2, 4, t0).mem('lb', t3, 6, t0).mem('lb', t4, 7, t0).op('subu', t4, zero, t4);
  a.li(s3, 3).imm('andi', t5, t2, 0x80).b('beq', t5, zero, 'no_a').nop().li(s3, 9).label('no_a').imm('andi', t5, t2, 0x40).b('beq', t5, zero, 'no_b').nop().li(s3, -3).label('no_b');
  [[t3, 4, 2400], [t4, 8, 1300]].forEach(([by, at, most], k) => {
    a.mem('lw', t5, at, t1).op('addu', t5, t5, by).imm('slti', t6, t5, most).b('bne', t6, zero, `below${k}`).nop().li(t5, most).label(`below${k}`);
    a.imm('slti', t6, t5, -most).b('beq', t6, zero, `above${k}`).nop().li(t5, -most).label(`above${k}`).mem('sw', t5, at, t1);
  });
  a.li(t0, SI).li(t1, PAD).mem('sw', t1, 0, t0).li(t1, 0x1fc007c0).mem('sw', t1, 16, t0);
  until(SI + 0x18, 3, false);
  a.li(t0, SI).li(t1, PAD + 64).mem('sw', t1, 0, t0).li(t1, 0x1fc007c0).mem('sw', t1, 4, t0);
  a.op('addu', s1, s1, s3);

  // The rows that turn a cube, by the angle and by half of it: v0, v1 the sine and the cosine of the one, a0, a1 of the other.
  const sine = (from: number, to: number): void => { a.li(t0, 'sines').shift('sll', t1, from, 22).shift('srl', t1, t1, 21).op('addu', t0, t0, t1).mem('lh', to, 0, t0); };
  a.shift('sra', t2, s1, 1).imm('addiu', t3, s1, 256).imm('addiu', t4, t2, 256);
  sine(s1, v0);
  sine(t3, v1);
  sine(t2, a0);
  sine(t4, a1);
  const times = (to: number, x: number, y: number): void => { a.hilo('mult', x, y).mflo(to).shift('sra', to, to, 15); };
  times(t5, a0, v0);
  times(t6, a0, v1);
  times(t7, a1, v0);
  times(t8, a1, v1);
  a.li(t9, 0xa4000000 + ROWS).op('subu', t2, zero, v0).op('subu', t3, zero, a0);
  // x' = cos x + sin z; y' = sin sin' x + cos' y - cos sin' z; z' = -sin cos' x + sin' y + cos cos' z
  a.op('subu', t6, zero, t6).op('subu', t7, zero, t7);
  const rows = [[v1, zero, v0], [t5, a1, t6], [t7, a0, t8]];
  rows.forEach(([x, y, z], k) => {
    a.li(t0, 0xffff).op('and', t1, y, t0).shift('sll', t4, x, 16).op('or', t1, t1, t4).mem('sw', t1, 16 * k, t9).shift('sll', t1, z, 16).mem('sw', t1, 16 * k + 4, t9);
  });
  // The signal processor's work, with a stretch of sound while the sound's interface has room for one.
  a.li(t0, AI).mem('lw', t1, 12, t0).li(s5, 0).bltz(t1, 'full').nop().shift('sll', t2, s2, 11).li(s5, SOUND).op('addu', s5, s5, t2);
  a.imm('addiu', s2, s2, 1).li(t2, 3).b('bne', s2, t2, 'full').nop().li(s2, 0).label('full');
  a.li(t0, 0xa4000000).mem('sw', s5, ASKED, t0);
  write(SP + 0x10, 5);
  a.nop();
  until(SP + 0x10, 1, true);
  a.b('beq', s5, zero, 'silent').nop().li(t0, AI).mem('sw', s5, 0, t0).li(t1, 4 * SAMPLES).mem('sw', t1, 4, t0).label('silent');

  // The list of commands: s7 its end so far.
  a.imm('andi', t0, s0, 1).shift('sll', t0, t0, 15).li(s7, uncached(LISTS[0])).op('addu', s7, s7, t0);
  const emit = (label: string): void => { a.li(a0, label).li(a1, `${label}_end`).jal('emit').nop(); };
  const triangle = (at: number, ...three: number[]): void => { [a0, a1, a2].forEach((r, k) => a.imm('addiu', r, at, VERTEX * three[k])); a.jal('triangle').nop(); };
  emit('clear');
  a.imm('andi', t0, s0, 1).shift('sll', t0, t0, 18).li(t1, PICTURES[0]).op('addu', t0, t0, t1).mem('sw', t0, -52, s7);
  // The sky and the floor, which comes nearer by a quarter of a tile's pixels a picture.
  a.li(s6, 'backdrop');
  triangle(s6, 0, 1, 2);
  triangle(s6, 1, 3, 2);
  emit('floor');
  a.li(t9, WORK + 0x400).imm('andi', t0, s0, 63).mtc1(t0, 1).ofInt(1, 1);
  number(2, (32 * 0.5) / 32767);
  a.float('mul', 1, 1, 2);
  range(4 * VERTEX / 4).forEach((k) => {
    a.mem('lwc1', 3, 4 * VERTEX + 4 * k, s6);
    if (k % 10 === 7) a.mem('lwc1', 4, 4 * VERTEX + 4 * k + 4, s6).float('mul', 4, 4, 1).float('sub', 3, 3, 4);
    a.mem('swc1', 3, 4 * k, t9);
  });
  triangle(t9, 0, 1, 2);
  a.li(t9, WORK + 0x400);
  triangle(t9, 1, 3, 2);
  emit('cubes');
  // The cubes: f20 half a side, f21..f23 the place of the middle.
  a.li(t0, uncached(STATE));
  range(2).forEach((k) => a.mem('lw', t1, 4 + 4 * k, t0).mtc1(t1, 1).ofInt(21 + k, 1));
  number(1, 1 / 1500);
  a.float('mul', 21, 21, 1).float('mul', 22, 22, 1);
  number(23, 4.5);
  number(20, 1);
  a.jal('cube').nop();
  // The small one goes round the other.
  a.shift('sll', t2, s1, 1).imm('addiu', t3, t2, 256);
  sine(t2, v0);
  sine(t3, v1);
  number(2, 1.5 / 32768);
  a.mtc1(v0, 1).ofInt(1, 1).float('mul', 1, 1, 2).float('add', 21, 21, 1).mtc1(v1, 1).ofInt(1, 1).float('mul', 1, 1, 2).float('add', 23, 23, 1);
  number(20, 0.5);
  a.jal('cube').nop();
  emit('text');
  // It is drawn, and is the next to be shown.
  a.li(t0, DPC).imm('andi', t1, s0, 1).shift('sll', t1, t1, 15).li(t2, LISTS[0]).op('addu', t1, t1, t2).mem('sw', t1, 0, t0).li(t2, 0x1fffffff).op('and', t2, t2, s7).mem('sw', t2, 4, t0);
  until(MI + 8, 0x20, true);
  write(MI, 0x800);
  a.b('beq', zero, zero, 'picture').imm('addiu', s0, s0, 1);

  // ----- commands that are always the same -----
  a.label('emit').mem('lw', t0, 0, a0).imm('addiu', a0, a0, 4).mem('sw', t0, 0, s7).b('bne', a0, a1, 'emit').imm('addiu', s7, s7, 4).jr(ra).nop();

  // ----- a cube -----
  a.label('cube').move(fp, ra).li(t8, 0xa4000000 + TURNED).li(t9, WORK).li(t7, 8);
  number(10, 2 / 32768);
  a.float('mul', 10, 10, 20);
  number(11, FOCUS);
  number(12, NEAR);
  number(13, 160);
  number(14, 130);
  number(15, 32767);
  // Where each corner is on the screen: x, y, w, depth.
  a.label('place');
  range(3).forEach((k) => {
    // The signal processor's memory gives the processor whole words.
    a.imm('andi', t0, t7, 1).imm('addiu', t1, t8, 0).shift('srl', t1, t1, 2).shift('sll', t1, t1, 2).mem('lw', t2, 16 * k, t1);
    a.b('beq', t0, zero, `first${k}`).nop().shift('sll', t2, t2, 16).label(`first${k}`).shift('sra', t2, t2, 16);
    a.mtc1(t2, 1).ofInt(1, 1).float('mul', 1, 1, 10).float('add', 2 + k, 1, 21 + k);
  });
  a.float('div', 5, 12, 4).float('div', 6, 11, 4).float('mul', 2, 2, 6).float('add', 2, 2, 13).float('mul', 3, 3, 6).float('add', 3, 3, 14);
  a.float('mul', 5, 5, 15).float('sub', 6, 15, 5);
  [2, 3, 5, 6].forEach((f, k) => a.mem('swc1', f, 4 * k, t9));
  a.imm('addiu', t8, t8, 2).imm('addiu', t9, t9, 16).imm('addiu', t7, t7, -1).b('bne', t7, zero, 'place').nop();
  // Each side: gp where it is in the table.
  a.li(gp, 'sides').label('side').li(t9, WORK + 0x200);
  number(16, 32 * 32 / 32767);
  range(4).forEach((k) => {
    a.mem('lw', t0, 4 * k, gp).shift('sll', t0, t0, 4).li(t1, WORK).op('addu', t0, t0, t1);
    range(4).forEach((n) => a.mem('lwc1', n, 4 * n, t0));
    a.float('mul', 4, 2, 16).mem('swc1', 0, VERTEX * k, t9).mem('swc1', 1, VERTEX * k + 4, t9).mem('swc1', 2, VERTEX * k + 32, t9).mem('swc1', 3, VERTEX * k + 36, t9);
    a.mem(k === 1 || k === 2 ? 'swc1' : 'sw', k === 1 || k === 2 ? 4 : zero, VERTEX * k + 24, t9).mem(k > 1 ? 'swc1' : 'sw', k > 1 ? 4 : zero, VERTEX * k + 28, t9);
    range(4).forEach((n) => a.mem('lw', t2, 16 + 4 * n, gp).mem('sw', t2, VERTEX * k + 8 + 4 * n, t9));
  });
  // Is it seen from the front?
  const at = (f: number, k: number, y: number): void => { a.mem('lwc1', f, VERTEX * k + 4 * y, t9); };
  at(0, 0, 0); at(1, 0, 1); at(2, 1, 0); at(3, 1, 1); at(4, 2, 0); at(5, 2, 1);
  a.float('sub', 2, 2, 0).float('sub', 3, 3, 1).float('sub', 4, 4, 0).float('sub', 5, 5, 1).float('mul', 2, 2, 5).float('mul', 3, 3, 4);
  a.float('less', 0, 3, 2).bc1(false, 'behind').nop();
  triangle(t9, 0, 1, 2);
  a.li(t9, WORK + 0x200);
  triangle(t9, 0, 2, 3);
  a.label('behind').imm('addiu', gp, gp, 32).li(t0, 'sides_end').b('bne', gp, t0, 'side').nop().jr(fp).nop();

  // ----- a triangle of the vertices at a0, a1, a2 -----
  // Shaded, with a texture and a depth. f0..f5: x and y of the highest, the middle and the lowest vertex, y in quarters.
  a.label('triangle');
  number(30, 4);
  number(31, 0.25);
  for (const [p, q, l] of [[a0, a1, 'one'], [a1, a2, 'two'], [a0, a1, 'three']] as const) {
    a.mem('lwc1', 1, 4, p).mem('lwc1', 3, 4, q).float('less', 0, 3, 1).bc1(false, l).nop().move(t0, p).move(p, q).move(q, t0).label(l);
  }
  [a0, a1, a2].forEach((r, k) => a.mem('lwc1', 2 * k, 0, r).mem('lwc1', 2 * k + 1, 4, r).float('mul', 2 * k + 1, 2 * k + 1, 30).float('floor', 2 * k + 1, 2 * k + 1).mfc1(t1 + k, 2 * k + 1).ofInt(2 * k + 1, 2 * k + 1).float('mul', 2 * k + 1, 2 * k + 1, 31));
  // f6, f7 the long edge; f8, f9 the upper one; f16, f17 the lower one; f18 twice the area.
  a.float('sub', 6, 4, 0).float('sub', 7, 5, 1).float('sub', 8, 2, 0).float('sub', 9, 3, 1).float('sub', 16, 4, 2).float('sub', 17, 5, 3);
  a.float('mul', 18, 8, 7).float('mul', 19, 6, 9).float('sub', 18, 18, 19);
  number(28, 16);
  a.float('abs', 19, 18).float('less', 0, 19, 28).bc1(true, 'thin').nop();
  a.mfc1(t4, 18).shift('srl', t4, t4, 31).imm('xori', t4, t4, 1); // 1: the long edge is on the left
  number(28, 1);
  a.float('div', 18, 28, 18);
  // The slopes: f24 of the long edge, f25 of the upper, f26 of the lower; f27 from the highest vertex up to a whole line.
  a.mtc1(zero, 24).mtc1(zero, 25).mtc1(zero, 26).mtc1(zero, 29);
  for (const [slope, dx, dy] of [[24, 6, 7], [25, 8, 9], [26, 16, 17]]) { const l = name(); a.float('less', 0, 29, dy).bc1(false, l).nop().float('div', slope, dx, dy).label(l); }
  a.float('floor', 27, 1).ofInt(27, 27).float('sub', 27, 27, 1);
  number(28, 65536);
  const fixed = (r: number, f: number): void => { a.float('mul', 19, f, 28).float('toLong', 19, 19).mfc1(r, 19); };
  a.shift('sll', t4, t4, 23).li(t5, 0x0f000000).op('or', t4, t4, t5).imm('andi', t3, t3, 0x3fff).op('or', t4, t4, t3).mem('sw', t4, 0, s7);
  a.imm('andi', t2, t2, 0x3fff).shift('sll', t2, t2, 16).imm('andi', t1, t1, 0x3fff).op('or', t2, t2, t1).mem('sw', t2, 4, s7);
  a.float('mul', 10, 27, 24).float('add', 10, 10, 0).float('mul', 11, 27, 25).float('add', 11, 11, 0);
  [2, 26, 10, 24, 11, 25].forEach((f, k) => { fixed(t0, f); a.mem('sw', t0, 8 + 4 * k, s7); });
  // Each number that changes over it: at the start, for a pixel to the right, down the long edge, and for a line down.
  range(8).forEach((k) => {
    a.mem('lwc1', 10, 8 + 4 * k, a0).mem('lwc1', 11, 8 + 4 * k, a1).mem('lwc1', 12, 8 + 4 * k, a2).float('sub', 11, 11, 10).float('sub', 12, 12, 10);
    a.float('mul', 13, 7, 11).float('mul', 19, 9, 12).float('sub', 13, 13, 19).float('mul', 13, 13, 18);
    a.float('mul', 14, 8, 12).float('mul', 19, 6, 11).float('sub', 14, 14, 19).float('mul', 14, 14, 18);
    a.float('mul', 15, 13, 24).float('add', 15, 15, 14).float('mul', 19, 27, 15).float('add', 10, 10, 19);
    [10, 13, 15, 14].forEach((f, n) => {
      fixed(t0, f);
      if (k === 7) { a.mem('sw', t0, 160 + 4 * n, s7); return; }
      const base = 32 + 64 * (k >> 2) + 2 * (k & 3) + [0, 8, 32, 40][n];
      a.shift('srl', t1, t0, 16).mem('sh', t1, base, s7).mem('sh', t0, base + 16, s7);
    });
  });
  a.mem('sh', zero, 102, s7);
  for (const at of [110, 118, 126, 134, 142, 150, 158]) a.mem('sh', zero, at, s7);
  a.imm('addiu', s7, s7, 176).label('thin').jr(ra).nop();

  // ----- the tables -----
  const table = (label: string, ...ws: (number | (() => number))[]): void => { a.label(label).word(...ws).label(`${label}_end`); };
  // Words that name a place in the cartridge's program are filled in by its label.
  const placed = (ws: number[], label: string): (number | (() => number))[] => { let used = false; return ws.map((w, k) => (!used && ws[k - 1] !== undefined && (ws[k - 1] >>> 24) === 0x3d ? ((used = true), physical(label)) : w)); };
  const whole = [0x2d000000, corner(WIDTH, HEIGHT)];
  // The picture's pixels are filled too, although the sky and the floor hide them all: the edges of those are mixed by how
  // much of a pixel is covered, which the memory holds, and what it holds before anything is written is not the same on
  // every console.
  const filled = (address: number, v: number): number[] => [(0x3f << 24) | (2 << 19) | (WIDTH - 1), address, 0x37000000, v, (0x36 << 24) | corner(WIDTH - 1, HEIGHT - 1), 0, ...PIPE];
  table('clear', ...PIPE, ...whole, ...modes(FILL, 0), ...filled(DEPTHS, 0xfffcfffc), ...filled(0, 0x00010001), 0x3e000000, DEPTHS, ...modes(PLAIN, SMOOTH), ...combine([NONE[0], NONE[1], NONE[2], SHADE], 6));
  table('floor', ...placed(loadSquare(0), 'floor_dots'), ...PIPE, ...modes(PERSPECTIVE | MIXED | PLAIN, SMOOTH), ...combine([TEXEL, 15, SHADE, 7], 6));
  table('cubes', ...placed(loadSquare(0), 'side_dots'), ...PIPE, ...modes(PERSPECTIVE | MIXED | PLAIN, SMOOTH | DEPTH), ...combine([TEXEL, 15, SHADE, 7], 6));
  table('text', ...PIPE, ...modes(PLAIN, OPAQUE | HOLES), ...combine([NONE[0], NONE[1], NONE[2], CONSTANT], TEXEL), 0x39000000, 0x80,
    ...placed(line(0, 10), 'line0'), ...placed(line(0, 222), 'line1'), ...DONE_DRAWING);
  table('standards', ...STANDARDS.flat());
  table('messages', 0xff010401, 0xffffffff, 0xfe000000, ...range(12).map(() => 0), 1, ...range(16).map(() => 0));
  table('sides', ...SIDES.flatMap(([corners, colour]) => [...corners, ...floats(...colour, 255)]));
  table('backdrop', ...BACKDROP);
  table('sines', ...halves(SINES(1024)));
  table('signal_memory', ...signalMemory());
  table('signal', ...program);
  while (a.here % 8) a.nop();
  table('side_dots', ...texture(side));
  table('floor_dots', ...texture(floor));
  LINES.forEach((text, n) => table(`line${n}`, ...range(320).map((k) => range(8).reduce((v, d) => { const x = (k % 40) * 8 + d; return ((v << 4) | (letter(text[x >> 3], x & 7, Math.floor(k / 40)) ? 15 : 0)) >>> 0; }, 0))));
  const code = a.bytes();
  const rom = new Uint8Array(0x101000);
  const view = new DataView(rom.buffer);
  [0x80371240, 15, ENTRY].forEach((v, k) => view.setUint32(4 * k, v));
  [...'UGM TEST CARD'.padEnd(20)].forEach((c, k) => { rom[0x20 + k] = c.charCodeAt(0); });
  rom.set(code, 0x1000);
  return rom;
}

// ----- what comes of it -----

// Runs the card up to its FRAMEth picture and gives that as the console shows it.
export function shown(session: Session): Uint32Array {
  const ram = session.machine.memSlot('rdram');
  for (let k = 0; k < 4 * FRAME; k++) {
    const picture = session.run(100000, { untilFrame: true }).frames[0];
    if (picture && Number(session.machine.memValue(ram, STATE >> 2)) === FRAME) {
      return Uint32Array.from({ length: picture.width * picture.height }, (_, at) => (picture.rgba[4 * at] << 16) | (picture.rgba[4 * at + 1] << 8) | picture.rgba[4 * at + 2]);
    }
  }
  throw new Error('the picture does not come');
}

// The SHA-256 of the FRAMEth picture's dots as ares's console shows it, of red, green and blue in turn, eight bits each.
export const ARES_SAW = [
  '6af69358b5104fe309c58662d5e570f8ac7d2aff28cf04a6f5740f8ccd6afe5f',
  'bc346857a2f5ca7831b048d77223d59eb1f3d9fc3011450099bc2a533031d7e1',
];
export const hash = (dots: Uint32Array): string => sha256(Uint8Array.from({ length: 3 * dots.length }, (_, k) => dots[Math.floor(k / 3)] >> (16 - 8 * (k % 3))));

export const n64TestCard: Check = {
  id: 'n64-test-card',
  machine: 'n64',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    for (const [k, standard] of ['NTSC', 'PAL'].entries()) {
      const session = new Session(elaborate(sources, `n64(PAL = ${k})`), wasm);
      session.load('start_rom', startRom());
      session.load('cartridge', testCard());
      const same = hash(shown(session)) === ARES_SAW[k];
      items.push({ id: `${standard}: the picture, the cubes, the floor, the sky and the text`, passed: Number(same), total: 1, failures: same ? [] : ["it is not the one that ares's console shows"] });
      const audio = session.run(1953125).audio[0];
      NOTES.forEach((hz, n) => {
        const got = frequency(audio.channels[n], 1953125 / 20);
        const ok = Math.abs(got.hz - hz) < 1 && got.span > 8000;
        items.push({ id: `${standard}: the tone on the ${['left', 'right'][n]}, ${hz} Hz`, passed: Number(ok), total: 1, failures: ok ? [] : [`${got.hz.toFixed(2)} Hz, ${got.span} high`] });
      });
    }
    return { check: this.id, unit: 'part', items };
  },
};
