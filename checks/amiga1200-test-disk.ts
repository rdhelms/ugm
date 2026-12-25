// UGM's test disk for the Amiga 1200 (machines/amiga1200): an ADF that this file assembles (asm68k.ts), under UGM's
// licence. Its boot block loads one program, which takes the machine over and uses what the AA chips and the 68020 have
// and the Amiga 500's have not: a picture in 8 bit planes that hold and modify 24-bit colours (HAM8), fetched 64 bits at
// a time; below it, from a line on which the copper changes the mode, 256 colours of the palette side by side; two balls
// in 15 colours, each of two attached sprites 64 dots wide, on paths that the processor looks up with scaled indices;
// and an arrow that follows the mouse, whose left button changes its colour. Paula plays the tune of amiga-test-disk.ts.
// Interfaces: the Amiga Hardware Reference Manual, and Commodore's specification of the AA chip set.
// checks/amiga1200-puae.ts compares its picture with PUAE's.

import { LETTERS, NOTE, TUNE, WAVE, selfLoading } from './amiga-test-disk.ts';
import { Asm68k, abs, d, disp, imm, post } from './asm68k.ts';

const PROGRAM = 0x50000; // the program and its tables, all in the chip RAM
const COPPER = 0x51000;
const SPRITES = 0x52000; // five of them, SPRITE_BYTES each
const PLANES = 0x54000;
const [WIDTH, HEIGHT, PICTURE_LINES] = [320, 256, 232]; // the lines after the picture show the palette
const PLANE = (WIDTH / 8) * HEIGHT;
const SIZE = 64; // of a ball, and of every sprite's lines
const SPRITE_BYTES = (SIZE + 2) * 16;
const STEPS = 256; // frames of the balls' path
const TITLE = 'UGM AMIGA 1200 TEST DISK';

type Vector = [number, number, number];
const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a: Vector, b: Vector, t: number): Vector => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];
const unit = (a: Vector): Vector => along([0, 0, 0], a, 1 / Math.sqrt(dot(a, a)));

// ----- the picture: three mirror balls on a chequered floor, under an evening sky -----

const LIGHT = unit([-0.6, 0.7, -0.5]);
const BALLS: [Vector, number, Vector][] = [[[0, 1, 6], 1, [1, 0.45, 0.35]], [[-2.3, 0.8, 7.4], 0.8, [0.4, 0.9, 0.5]], [[2.1, 0.7, 5.2], 0.7, [0.45, 0.6, 1]]];

// The distance along a ray to a ball that it meets, or 0.
function meets(from: Vector, way: Vector, [centre, radius]: [Vector, number, Vector]): number {
  const to = along(from, centre, -1);
  const b = dot(to, way);
  const h = b * b - dot(to, to) + radius * radius;
  return h > 0 && -b - Math.sqrt(h) > 0.001 ? -b - Math.sqrt(h) : 0;
}

function seen(from: Vector, way: Vector, depth: number): Vector {
  let [near, ball] = [Infinity, -1];
  BALLS.forEach((b, k) => { const t = meets(from, way, b); if (t && t < near) [near, ball] = [t, k]; });
  if (ball >= 0) {
    const at = along(from, way, near);
    const normal = unit(along(at, BALLS[ball][0], -1));
    const bounce = unit(along(way, normal, -2 * dot(way, normal)));
    const mirrored = depth ? seen(at, bounce, depth - 1) : [0.2, 0.2, 0.3];
    const lit = Math.max(0, dot(normal, LIGHT));
    const shine = Math.max(0, dot(bounce, LIGHT)) ** 32;
    return BALLS[ball][2].map((c, k) => c * (0.12 + 0.4 * lit + 0.5 * mirrored[k]) + 0.8 * shine) as Vector;
  }
  if (way[1] < 0) {
    const at = along(from, way, -from[1] / way[1]);
    const dark = BALLS.some((b) => meets(at, LIGHT, b)) ? 0.35 : 1;
    const white = (Math.floor(at[0]) + Math.floor(at[2])) & 1;
    const far = Math.min(1, at[2] / 40);
    return ([white ? 0.95 : 0.25, white ? 0.9 : 0.1, white ? 0.8 : 0.3] as Vector).map((c, k) => c * dark * (1 - far) + [0.95, 0.55, 0.35][k] * far) as Vector;
  }
  const up = Math.sqrt(Math.min(1, way[1] * 1.8));
  return [0.95 - 0.85 * up, 0.55 - 0.4 * up, 0.35 + 0.2 * up];
}

// A dot's colour, from 0 to 255 in each of red, green and blue.
function colorAt(x: number, y: number): number[] {
  const letter = LETTERS[TITLE[Math.floor((x - 16) / 12)] ?? ' '][Math.floor((y - 10) / 3)];
  if (x >= 16 && letter?.[Math.floor(((x - 16) % 12) / 2)] === '1') return [255, 255, 255];
  return seen([0, 1.5, 0], unit([(x - 160) / 200, (100 - y) / 200, 1]), 3).map((c) => Math.round(255 * Math.min(1, c)));
}

// Colours 0 to 63 are 4 levels each of red, green and blue; the next are the spectrum; the last 16 are the sprites'.
const BASE = Array.from({ length: 64 }, (_, k) => [(k >> 4) * 85, ((k >> 2) & 3) * 85, (k & 3) * 85]);
const SPECTRUM = Array.from({ length: 176 }, (_, k) => [0, 2, 4].map((c) => {
  const t = Math.abs(((k * 6) / 176 + c) % 6 - 3);
  return Math.round(255 * Math.min(1, Math.max(0, t - 1)));
}));
// A ball's shades, of which 9 to 11 are the arrow's too.
const SHADES = Array.from({ length: 16 }, (_, k) => [Math.min(255, 60 + 20 * k), Math.min(255, 12 + 16 * k), Math.max(0, 8 * k - 20)]);
const PALETTE = [...BASE, ...SPECTRUM, ...SHADES];

function planes(): Uint8Array {
  const out = new Uint8Array(8 * PLANE);
  for (let y = 0; y < HEIGHT; y++) {
    let held = PALETTE[0];
    for (let x = 0; x < WIDTH; x++) {
      let value = 0;
      if (y >= PICTURE_LINES) {
        value = Math.floor((x * 256) / WIDTH);
      } else {
        // The nearest colour to the wanted one: one of the 64, or the last dot's with 6 bits of one part replaced.
        const wanted = colorAt(x, y);
        const choices: [number, number[]][] = BASE.map((c, k) => [k << 2, c]);
        [[2, 0], [3, 1], [1, 2]].forEach(([how, part]) => {
          const bits = Math.min(63, Math.max(0, Math.round((wanted[part] - (held[part] & 3)) / 4)));
          choices.push([(bits << 2) | how, held.map((c, k) => (k === part ? (bits << 2) | (c & 3) : c))]);
        });
        let least = Infinity;
        let best = held;
        for (const [v, c] of choices) {
          const off = (c[0] - wanted[0]) ** 2 + 2 * (c[1] - wanted[1]) ** 2 + (c[2] - wanted[2]) ** 2;
          if (off < least) [least, value, best] = [off, v, c];
        }
        held = best;
      }
      for (let p = 0; p < 8; p++) if ((value >> p) & 1) out[p * PLANE + y * (WIDTH / 8) + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return out;
}

// ----- the sprites -----

// Bit planes `low` and `low` + 1 of the ball, as the lines of a sprite of 64 dots: 4 words of one, then of the other.
function ball(low: number): number[] {
  const words: number[] = [];
  for (let y = 0; y < SIZE; y++) for (const plane of [low, low + 1]) for (let word = 0; word < 4; word++) {
    let bits = 0;
    for (let k = 0; k < 16; k++) {
      const [u, v] = [(word * 16 + k - 31.5) / 32, (y - 31.5) / 32];
      const inside = u * u + v * v < 1;
      const lit = inside ? -0.5 * u - 0.6 * v + 0.62 * Math.sqrt(1 - u * u - v * v) : 0;
      const shade = inside ? 1 + Math.min(14, Math.floor(15 * Math.max(0, lit))) : 0;
      bits = (bits << 1) | ((shade >> plane) & 1);
    }
    words.push(bits);
  }
  return words;
}
const ARROW = Array.from({ length: SIZE }, (_, y) => (y < 13 ? [(0xffff << (15 - y)) & 0xffff, 0, 0, 0, y ? (0xffff << (16 - y)) & 0x7fff : 0, 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0, 0])).flat();

// A sprite's two position words, for its left edge x and top y in the display window; bit 7 of the second attaches it.
function position(x: number, y: number): number[] {
  const [h, v] = [x + 0x80, y + 0x2c];
  return [((v & 255) << 8) | ((h >> 1) & 255), (((v + SIZE) & 255) << 8) | 0x80 | ((v >> 8) << 2) | (((v + SIZE) >> 8) << 1) | (h & 1)];
}
const path = (step: number): number[] => {
  const t = (step / STEPS) * 2 * Math.PI;
  return position(Math.round(128 + 126 * Math.sin(t)), Math.round(84 + 76 * Math.sin(2 * t + 0.6)));
};

// ----- the program -----

function program(): Uint8Array {
  const a = new Asm68k(PROGRAM);
  a.lea(abs(0xdff000), 5);
  a.move('w', imm(0x7fff), disp(0x9a, 5)).move('w', imm(0x7fff), disp(0x96, 5)).move('w', imm(0x7fff), disp(0x9c, 5));
  // The palette: 8 banks of 32 colours, each first with its high 4 bits of red, green and blue, then with the low ones.
  a.lea(abs('palette'), 0).moveq(0, 1).label('bank');
  for (const low of [0, 0x200]) {
    a.move('w', d(1), d(2)).ori('w', 0x0c00 | low, d(2)).move('w', d(2), disp(0x106, 5)).lea(disp(0x180, 5), 1).moveq(31, 0);
    a.label(`color${low}`).move('w', post(0), post(1)).db('f', 0, `color${low}`);
  }
  a.addi('w', 0x2000, d(1)).b('ne', 'bank').move('w', imm(0x0c00), disp(0x106, 5));
  // Sound: the same wave on the four channels, silent until a note.
  for (let c = 0; c < 4; c++) a.move('l', imm('wave'), disp(0xa0 + 16 * c, 5)).move('w', imm(WAVE.length / 2), disp(0xa4 + 16 * c, 5)).move('w', imm(400), disp(0xa6 + 16 * c, 5)).move('w', imm(0), disp(0xa8 + 16 * c, 5));
  // The state: A2 the balls' path, A4 the tune; D3 the step on the path, D6 the frames left of a note, D7 the mouse's counters.
  a.lea(abs('path'), 2).lea(abs('tune'), 4).moveq(0, 3).moveq(1, 6).move('w', disp(0x0a, 5), d(7));
  a.move('l', imm(COPPER), disp(0x80, 5)).move('w', imm(0), disp(0x88, 5)).move('w', imm(0x83af), disp(0x96, 5));

  a.label('frame').btst(5, disp(0x1f, 5)).b('eq', 'frame').move('w', imm(0x20), disp(0x9c, 5));
  // The balls, half the path apart.
  for (const k of [0, 1]) {
    a.move('l', d(3), d(0)).addi('w', k * (STEPS / 2), d(0)).andi('w', STEPS - 1, d(0)).dcw(0x2232, 0x0400); // MOVE.L (A2,D0.W*4),D1
    for (const s of [2 * k, 2 * k + 1]) a.move('w', d(1), abs(SPRITES + s * SPRITE_BYTES + 8));
    a.swap(1);
    for (const s of [2 * k, 2 * k + 1]) a.move('w', d(1), abs(SPRITES + s * SPRITE_BYTES));
  }
  a.addq('w', 1, d(3));
  // The mouse: how far its counters moved since the last frame, added to the arrow's place, which stays in the window.
  a.move('w', disp(0x0a, 5), d(0)).move('w', d(0), d(1));
  a.sub('b', d(7), 1).dcw(0x4881).add('w', abs('arrow_x'), 1); // EXT.W D1
  a.b('pl', 'right').moveq(0, 1).label('right').cmpi('w', 312, d(1)).b('le', 'x_done').move('w', imm(312), d(1)).label('x_done').move('w', d(1), abs('arrow_x'));
  a.move('w', d(0), d(2)).lsr('w', 8, 2).lsr('w', 8, 7).sub('b', d(7), 2).dcw(0x4882).add('w', abs('arrow_y'), 2); // EXT.W D2
  a.b('pl', 'down').moveq(0, 2).label('down').cmpi('w', 190, d(2)).b('le', 'y_done').move('w', imm(190), d(2)).label('y_done').move('w', d(2), abs('arrow_y'));
  a.move('w', d(0), d(7));
  // Its position words, from its place: the line in bits 15..8 and the dot's bits 8..1; then the line after its last
  // with that line's bit 8 in bit 1, and the dot's bit 0.
  a.addi('w', 0x80, d(1)).addi('w', 0x2c, d(2)).move('w', d(2), d(0)).lsl('w', 8, 0).move('w', d(1), d(4)).lsr('w', 1, 4).or('b', d(4), 0).move('w', d(0), abs(SPRITES + 4 * SPRITE_BYTES));
  a.addi('w', SIZE, d(2)).dcw(0xe9c2, 0x45c1).lsl('w', 8, 2).andi('w', 1, d(1)).or('w', d(1), 2).add('w', d(4), 4).or('w', d(4), 2).move('w', d(2), abs(SPRITES + 4 * SPRITE_BYTES + 8)); // BFEXTU D2{23:1},D4
  // The mouse's button changes the first colour of the arrow.
  a.move('w', imm(0xfa3), d(0)).btst(6, abs(0xbfe001)).b('ne', 'up').move('w', imm(0x3cf), d(0)).label('up').move('w', d(0), abs('arrow_color'));
  // The tune: a note every NOTE frames, each fading.
  a.subq('w', 1, d(6)).b('ne', 'fade').moveq(NOTE, 6);
  for (let c = 0; c < 4; c++) a.move('w', post(4), d(0)).b('eq', `rest${c}`).move('w', d(0), disp(0xa6 + 16 * c, 5)).label(`rest${c}`);
  a.dcw(0xb9fc).dcl('tune_end').b('ne', 'playing').lea(abs('tune'), 4).label('playing'); // CMPA.L #tune_end,A4
  a.label('fade').move('w', d(6), d(0)).lsl('w', 1, 0);
  for (let c = 0; c < 4; c++) a.move('w', d(0), disp(0xa8 + 16 * c, 5));
  a.b('ra', 'frame');
  a.label('arrow_x').dcw(80).label('arrow_y').dcw(70);
  a.label('wave').dcb(WAVE.map((v) => v & 255));
  a.label('path').dcw(...Array.from({ length: STEPS }, (_, k) => path(k)).flat());
  a.label('tune').dcw(...TUNE).label('tune_end');
  const half = (c: number[], shift: number): number => c.reduce((n, v) => (n << 4) | ((v >> shift) & 15), 0);
  a.label('palette');
  for (let bank = 0; bank < 8; bank++) for (const shift of [4, 0]) a.dcw(...PALETTE.slice(bank * 32, bank * 32 + 32).map((c) => half(c, shift)));

  // The copper's list. 8 planes are BPLCON0's bit 4; bit 0 lets the registers of the later chips work. Every fetch and
  // every sprite's line is 64 bits (FMODE); the sprites' colours are the last 16 (BPLCON4).
  a.org(COPPER);
  const set = (register: number, value: number): void => void a.dcw(register, value);
  for (const [r, v] of [[0x8e, 0x2c81], [0x90, 0x2cc1], [0x92, 0x38], [0x94, 0xb8], [0x100, 0x0a11], [0x102, 0], [0x104, 0x24], [0x106, 0x0c00], [0x108, 0], [0x10a, 0], [0x10c, 0x00ff], [0x1fc, 0x000f]]) set(r, v);
  const point = (register: number, address: number): void => { set(register, address >>> 16); set(register + 2, address & 0xffff); };
  for (let p = 0; p < 8; p++) point(0xe0 + 4 * p, PLANES + p * PLANE);
  for (let k = 0; k < 8; k++) point(0x120 + 4 * k, k < 5 ? SPRITES + k * SPRITE_BYTES : SPRITES + 5 * SPRITE_BYTES);
  set(0x106, 0xec00); // colours 224 to 255
  a.dcw(0x1b2).label('arrow_color').dcw(0xfa3);
  set(0x106, 0x0c00);
  const line = PICTURE_LINES + 0x2c;
  if (line > 255) a.dcw(0xffdf, 0xfffe); // the lines after 255, whose numbers start again
  a.dcw(((line & 255) << 8) | 0x07, 0xfffe, 0x100, 0x0211, 0xffff, 0xfffe);

  a.org(SPRITES);
  for (let k = 0; k < 4; k++) a.dcw(0, 0, 0, 0, 0, 0, 0, 0, ...ball(2 * (k & 1)), 0, 0, 0, 0, 0, 0, 0, 0);
  a.dcw(0, 0, 0, 0, 0, 0, 0, 0, ...ARROW, 0, 0, 0, 0, 0, 0, 0, 0);
  a.dcw(0, 0, 0, 0, 0, 0, 0, 0);
  a.org(PLANES).dcb(planes());
  return a.bytes();
}

export const amiga1200TestDisk = (): Uint8Array => selfLoading(program(), PROGRAM);
