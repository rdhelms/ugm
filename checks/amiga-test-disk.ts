// UGM's test disk for the Amiga 500 (machines/amiga500): an ADF that this file assembles (asm68k.ts), under UGM's
// licence. Its boot block loads one program, which takes the machine over and uses each of the custom chips' main
// functions: the copper changes the background's colour every eighth line; the blitter clears a bit plane and draws a
// turning cube in it, line by line, one plane being drawn while the other is shown; three more bit planes hold a title
// and seven colour bars; seven sprites move over them, and the eighth follows the mouse, whose left button changes the
// cube's colour; and Paula plays a tune on four channels. Interfaces: the Amiga Hardware Reference Manual, and the Amiga
// ROM Kernel Reference Manual for the boot block. checks/amiga500-vamiga.ts compares its picture with vAmiga's.

import { Asm68k, abs, d, disp, imm, post } from './asm68k.ts';

const PROGRAM = 0x40000; // the program and its tables, all in the chip RAM
const COPPER = 0x41000;
const SPRITES = 0x41800; // the sprites' data, 72 bytes each
export const ARROW = SPRITES; // the first of them, which follows the mouse
const PLANES = 0x60000; // two for the cube, then three
const PLANE = 0x3000;
const ROW = 40; // bytes in a line of a plane
const FRAMES = 64; // of the cube's quarter turn
const STEPS = 256; // frames of the sprites' path
export const NOTE = 12; // frames of a note

// The title's letters, 5 rows of 5 dots each.
export const LETTERS: Record<string, string[]> = {
  A: ['01110', '10001', '11111', '10001', '10001'], D: ['11110', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '11110', '10000', '11111'], G: ['01111', '10000', '10011', '10001', '01111'],
  I: ['01110', '00100', '00100', '00100', '01110'], K: ['10001', '10010', '11100', '10010', '10001'],
  M: ['10001', '11011', '10101', '10001', '10001'], S: ['01111', '10000', '01110', '00001', '11110'],
  0: ['01110', '10011', '10101', '11001', '01110'], 1: ['00100', '01100', '00100', '00100', '01110'],
  2: ['11110', '00001', '01110', '10000', '11111'],
  T: ['11111', '00100', '00100', '00100', '00100'], U: ['10001', '10001', '10001', '10001', '01110'],
  ' ': ['00000', '00000', '00000', '00000', '00000'],
};
const TITLE = 'UGM AMIGA TEST DISK';
const BARS = [0x000, 0xff0, 0x0ff, 0x0f0, 0xf0f, 0xf00, 0x00f, 0xfff]; // the first is the background, the copper's

// ----- tables -----

// The cube's edges in frame `f`, each as the blitter's line registers: BLTCON0, BLTCON1, BLTAPT's low word, BLTAMOD,
// BLTBMOD, BLTSIZE and the first dot's word in the plane.
function cube(f: number): number[] {
  const turn = (f / FRAMES) * (Math.PI / 2);
  const tilt = 0.5;
  const corners = Array.from({ length: 8 }, (_, k) => {
    const [x, y, z] = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1];
    const [u, w] = [x * Math.cos(turn) - z * Math.sin(turn), x * Math.sin(turn) + z * Math.cos(turn)];
    const [v, depth] = [y * Math.cos(tilt) - w * Math.sin(tilt), y * Math.sin(tilt) + w * Math.cos(tilt)];
    const scale = 200 / (5 + depth);
    return [Math.round(160 + u * scale), Math.round(118 + v * scale)];
  });
  const out: number[] = [];
  for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) {
    const [[x, y], [x2, y2]] = [corners[a], corners[b]];
    const [dx, dy] = [Math.abs(x2 - x), Math.abs(y2 - y)];
    const [big, small] = [Math.max(dx, dy), Math.min(dx, dy)];
    const [left, up] = [x2 < x ? 1 : 0, y2 < y ? 1 : 0];
    const octant = dx >= dy ? 4 | (up << 1) | left : (left << 1) | up;
    const error = 4 * small - 2 * big;
    out.push(((x & 15) << 12) | 0x0bca, (error < 0 ? 0x40 : 0) | (octant << 2) | 1, error & 0xffff, (4 * (small - big)) & 0xffff,
      4 * small, ((big + 1) << 6) | 2, y * ROW + ((x >> 4) << 1));
  }
  return out;
}

// A sprite's position words, for its left edge x and top y in the display window and a height of 16 lines.
function position(x: number, y: number): number[] {
  const [h, v] = [x + 0x80, y + 0x2c];
  return [((v & 255) << 8) | ((h >> 1) & 255), (((v + 16) & 255) << 8) | ((v >> 8) << 2) | (((v + 16) >> 8) << 1) | (h & 1)];
}

const path = (step: number): number[] => Array.from({ length: 7 }, (_, k) => {
  const t = ((step + k * 14) / STEPS) * 2 * Math.PI;
  return position(Math.round(152 + 140 * Math.sin(t)), Math.round(110 + 80 * Math.sin(2 * t + 0.6)));
}).flat();

// A ball of 16 lines in three colours, and an arrow.
const BALL = Array.from({ length: 16 }, (_, y) => {
  let [a, b] = [0, 0];
  for (let x = 0; x < 16; x++) {
    const inside = (x - 7.5) ** 2 + (y - 7.5) ** 2 < 58;
    const light = (x - 5) ** 2 + (y - 5) ** 2;
    const color = !inside ? 0 : light < 8 ? 3 : light < 50 ? 2 : 1;
    a = (a << 1) | (color & 1);
    b = (b << 1) | (color >> 1);
  }
  return [a, b];
}).flat();
const POINTER = Array.from({ length: 16 }, (_, y) => (y < 11 ? [(0xffff << (15 - y)) & 0xffff, (0xffff << (15 - y)) & 0x7fff & (y ? 0xffff << (16 - y) : 0)] : [0, 0])).flat();

// The tune: the periods of the four channels for each note; a period of 0 rests.
const CLOCK = 3546895;
const period = (note: number): number => (note === 0 ? 0 : Math.round(CLOCK / (16 * 440 * 2 ** ((note - 69) / 12))));
export const TUNE = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]].flatMap((chord, bar) => Array.from({ length: 8 }, (_, k) => {
  const bass = k % 4 === 0 ? chord[0] - (bar === 2 ? 0 : 12) : k % 4 === 2 ? chord[0] : 0;
  const high = [chord[0], chord[1], chord[2], chord[0] + 12, chord[2], chord[1], chord[0], chord[2]][k] + 12;
  return [bass, high, k % 2 ? chord[1] : 0, k % 2 ? chord[2] : 0].map(period);
})).flat();
export const WAVE = [0, 40, 75, 98, 106, 98, 75, 40, 0, -40, -75, -98, -106, -98, -75, -40];

// The three planes of the title and the bars, 256 lines each.
function pictures(): Uint8Array {
  const out = new Uint8Array(3 * PLANE);
  [...TITLE].forEach((c, k) => LETTERS[c].forEach((row, r) => [...row].forEach((dot, x) => {
    if (dot === '0') return;
    for (let y = 0; y < 3; y++) for (let w = 0; w < 2; w++) {
      const at = 46 + (k * 6 + x) * 2 + w;
      out[(12 + r * 3 + y) * ROW + (at >> 3)] |= 0x80 >> (at & 7);
      out[PLANE + (12 + r * 3 + y) * ROW + (at >> 3)] |= 0x80 >> (at & 7);
      out[2 * PLANE + (12 + r * 3 + y) * ROW + (at >> 3)] |= 0x80 >> (at & 7);
    }
  })));
  for (let y = 212; y < 244; y++) for (let x = 0; x < ROW; x++) for (let p = 0; p < 3; p++) {
    if ((Math.floor(x / 5) >> p) & 1) out[p * PLANE + y * ROW + x] = 0xff;
  }
  return out;
}

// ----- the program -----

const at = (register: number) => abs(0xdff000 + register);

function program(): Uint8Array {
  const a = new Asm68k(PROGRAM);
  a.lea(abs(0xdff000), 5);
  a.move('w', imm(0x7fff), disp(0x9a, 5)).move('w', imm(0x7fff), disp(0x96, 5)).move('w', imm(0x7fff), disp(0x9c, 5));
  // The cube's planes cleared, and the pictures' planes copied.
  a.lea(abs(PLANES), 0).move('w', imm(2 * PLANE / 4 - 1), d(0)).label('clear').clr('l', post(0)).db('f', 0, 'clear');
  a.lea(abs('pictures'), 1).move('w', imm(3 * PLANE / 4 - 1), d(0)).label('copy').move('l', post(1), post(0)).db('f', 0, 'copy');
  // Sound: the same wave on the four channels, silent until a note.
  for (let c = 0; c < 4; c++) a.move('l', imm('wave'), disp(0xa0 + 16 * c, 5)).move('w', imm(WAVE.length / 2), disp(0xa4 + 16 * c, 5)).move('w', imm(400), disp(0xa6 + 16 * c, 5)).move('w', imm(0), disp(0xa8 + 16 * c, 5));
  // The state: A2 the cube's table, A3 the sprites' path, A4 the tune; D4 the plane to draw, D5 the plane shown, D6 the
  // frames left of a note, D7 the mouse's counters.
  a.lea(abs('cube'), 2).lea(abs('path'), 3).lea(abs('tune'), 4);
  a.move('l', imm(PLANES), d(4)).move('l', imm(PLANES + PLANE), d(5)).moveq(1, 6).move('w', disp(0x0a, 5), d(7));
  a.move('l', imm(COPPER), disp(0x80, 5)).move('w', imm(0), disp(0x88, 5)).move('w', imm(0x83ef), disp(0x96, 5)); // every channel but the disk's

  a.label('frame').btst(5, disp(0x1f, 5)).b('eq', 'frame').move('w', imm(0x20), disp(0x9c, 5));
  // The plane drawn in the last frame is shown, and the other one is cleared.
  a.dcw(0xc945); // EXG D4,D5
  a.move('w', d(5), abs('shown_low')).swap(5).move('w', d(5), abs('shown_high')).swap(5);
  a.b('sr', 'blitter');
  a.move('l', imm(0xffffffff), disp(0x44, 5)).move('l', imm(0x01000000), disp(0x40, 5)).move('w', imm(0), disp(0x66, 5)).move('l', d(4), disp(0x54, 5)).move('w', imm((210 << 6) | (ROW / 2)), disp(0x58, 5));
  // The cube's 12 edges.
  a.b('sr', 'blitter').move('w', imm(ROW), disp(0x60, 5)).move('w', imm(ROW), disp(0x66, 5)).move('l', imm(0xffff8000), disp(0x72, 5));
  a.moveq(11, 3).label('edge').b('sr', 'blitter');
  a.move('w', post(2), disp(0x40, 5)).move('w', post(2), disp(0x42, 5)).move('w', post(2), disp(0x52, 5)).move('w', post(2), disp(0x64, 5)).move('w', post(2), disp(0x62, 5));
  a.move('w', post(2), d(1)).moveq(0, 0).move('w', post(2), d(0)).add('l', d(4), 0).move('l', d(0), disp(0x48, 5)).move('l', d(0), disp(0x54, 5)).move('w', d(1), disp(0x58, 5)).db('f', 3, 'edge');
  a.dcw(0xb5fc).dcl('cube_end').b('ne', 'turning').lea(abs('cube'), 2).label('turning'); // CMPA.L #cube_end,A2
  // The sprites on their path.
  for (let k = 0; k < 7; k++) a.move('l', post(3), abs(`ball${k}`));
  a.dcw(0xb7fc).dcl('path_end').b('ne', 'moving').lea(abs('path'), 3).label('moving'); // CMPA.L #path_end,A3
  // The mouse: how far its counters moved since the last frame, added to the arrow's place, which stays in the window.
  a.move('w', disp(0x0a, 5), d(0)).move('w', d(0), d(1));
  a.sub('b', d(7), 1).dcw(0x4881).add('w', abs('arrow_x'), 1); // EXT.W D1
  a.b('pl', 'right').moveq(0, 1).label('right').cmpi('w', 312, d(1)).b('le', 'x_done').move('w', imm(312), d(1)).label('x_done').move('w', d(1), abs('arrow_x'));
  a.move('w', d(0), d(2)).lsr('w', 8, 2).lsr('w', 8, 7).sub('b', d(7), 2).dcw(0x4882).add('w', abs('arrow_y'), 2); // EXT.W D2
  a.b('pl', 'down').moveq(0, 2).label('down').cmpi('w', 195, d(2)).b('le', 'y_done').move('w', imm(195), d(2)).label('y_done').move('w', d(2), abs('arrow_y'));
  a.move('w', d(0), d(7));
  a.addi('w', 0x80, d(1)).addi('w', 0x2c, d(2)).move('w', d(2), d(0)).lsl('w', 8, 0).move('w', d(1), d(3)).lsr('w', 1, 3).or('b', d(3), 0).move('w', d(0), abs('arrow'));
  a.addi('w', 16, d(2)).lsl('w', 8, 2).andi('w', 1, d(1)).or('w', d(1), 2).move('w', d(2), abs('arrow_end'));
  // The mouse's button.
  a.move('w', imm(0xfff), d(0)).btst(6, abs(0xbfe001)).b('ne', 'up').move('w', imm(0xf80), d(0)).label('up').move('w', d(0), abs('cube_color'));
  // The tune: a note every NOTE frames, each fading.
  a.subq('w', 1, d(6)).b('ne', 'fade').moveq(NOTE, 6);
  for (let c = 0; c < 4; c++) a.move('w', post(4), d(0)).b('eq', `rest${c}`).move('w', d(0), disp(0xa6 + 16 * c, 5)).label(`rest${c}`);
  a.dcw(0xb9fc).dcl('tune_end').b('ne', 'playing').lea(abs('tune'), 4).label('playing'); // CMPA.L #tune_end,A4
  a.label('fade').move('w', d(6), d(0)).lsl('w', 1, 0);
  for (let c = 0; c < 4; c++) a.move('w', d(0), disp(0xa8 + 16 * c, 5));
  a.b('ra', 'frame');

  a.label('blitter').btst(6, disp(2, 5)).label('busy').btst(6, disp(2, 5)).b('ne', 'busy').rts();
  a.label('arrow_x').dcw(80).label('arrow_y').dcw(70);

  // The copper's list.
  a.org(COPPER);
  const set = (register: number, value: number): void => void a.dcw(register, value);
  for (const [r, v] of [[0x8e, 0x2c81], [0x90, 0x2cc1], [0x92, 0x38], [0x94, 0xd0], [0x100, 0x4200], [0x102, 0], [0x104, 0x24], [0x108, 0], [0x10a, 0]]) set(r, v);
  a.dcw(0xe0).label('shown_high').dcw((PLANES + PLANE) >>> 16, 0xe2).label('shown_low').dcw((PLANES + PLANE) & 0xffff);
  for (let p = 0; p < 3; p++) {
    const plane = PLANES + (2 + p) * PLANE;
    set(0xe4 + 4 * p, plane >>> 16);
    set(0xe6 + 4 * p, plane & 0xffff);
  }
  for (let k = 0; k < 8; k++) {
    set(0x120 + 4 * k, SPRITES >>> 16);
    set(0x122 + 4 * k, (SPRITES & 0xffff) + k * 72);
  }
  BARS.forEach((c, k) => {
    if (k) set(0x180 + 4 * k, c);
    if (k) set(0x182 + 4 * k, 0xfff);
  });
  a.dcw(0x182).label('cube_color').dcw(0xfff);
  for (let pair = 0; pair < 4; pair++) [[0x048, 0x28e, 0xfff], [0x820, 0xe80, 0xffc], [0x063, 0x2c7, 0xefe], [0x624, 0xc5a, 0xfef]][pair].forEach((c, k) => set(0x1a2 + 8 * pair + 2 * k, c));
  for (let line = 0; line < 256; line += 8) {
    const v = line + 0x2c;
    if (v === 0x104) a.dcw(0xffdf, 0xfffe); // the lines after 255, whose numbers start again
    a.dcw(((v & 255) << 8) | 0x07, 0xfffe);
    const t = line / 255;
    set(0x180, (Math.round(1 + 6 * t * t) << 8) | (Math.round(3 * t) << 4) | Math.round(4 + 6 * Math.sin(Math.PI * t)));
  }
  a.dcw(0xffff, 0xfffe);

  a.org(SPRITES);
  a.label('arrow').dcw(0).label('arrow_end').dcw(0).dcw(...POINTER, 0, 0);
  for (let k = 0; k < 7; k++) a.label(`ball${k}`).dcw(0, 0).dcw(...BALL, 0, 0);
  a.label('wave').dcb(WAVE.map((v) => v & 255));
  a.label('cube').dcw(...Array.from({ length: FRAMES }, (_, f) => cube(f)).flat()).label('cube_end');
  a.label('path').dcw(...Array.from({ length: STEPS }, (_, k) => path(k)).flat()).label('path_end');
  a.label('tune').dcw(...TUNE).label('tune_end');
  a.label('pictures').dcb(pictures());
  return a.bytes();
}

export const testDisk = (): Uint8Array => selfLoading(program(), PROGRAM);

// A disk whose boot block loads a program to an address in the RAM and jumps to it.
export function selfLoading(main: Uint8Array, to: number): Uint8Array {
  const adf = new Uint8Array(901120);
  adf.set(main, 1024);
  // The boot block: its request, in A1, reads the program from the sector after it on.
  const a = new Asm68k(0);
  a.dcl(0x444f5300, 0, 880); // "DOS", its type 0; the checksum; the root block
  a.move('w', imm(2), disp(0x1c, 1)).move('l', imm(Math.ceil(main.length / 512) * 512), disp(0x24, 1)).move('l', imm(to), disp(0x28, 1)).move('l', imm(1024), disp(0x2c, 1));
  a.jsr(disp(-456, 6)).jmp(abs(to)); // DoIO
  adf.set(a.bytes());
  // The checksum makes the 256 longs of the boot block add up to FFFFFFFF, each carry added back in.
  const view = new DataView(adf.buffer);
  let sum = 0;
  for (let k = 0; k < 1024; k += 4) {
    sum += view.getUint32(k);
    if (sum > 0xffffffff) sum -= 0xffffffff;
  }
  view.setUint32(4, 0xffffffff - sum);
  return adf;
}
