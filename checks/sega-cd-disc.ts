// UGM's disc for the Sega CD, which Play serves: a program that stands in the place of Sega's start-up ROM, and the disc whose
// picture, music and bell it uses. It is UGM's own, under UGM's licence.
//
// The disc: track 1 has data, 4 sectors of zeros, 16 of a picture as 64 stamps of 32 x 32 dots, and 4 of a bell as the RF5C164
// plays it; track 2 is music that repeats.
//
// The second processor reads the disc: the picture goes to the memory that is handed over, and the bell through its own RAM to the
// RF5C164. It lets the drive play track 2 again and again. The picture turner turns and scales the picture, which goes on
// without end, for 20 pictures a second, which the Genesis moves to the video memory in two parts. The pad's directions move the picture.
// B rings the bell; C pauses the music and lets it go on. As many balls lie below as the program has been started, up to 8,
// which the battery's RAM keeps.

import { abs, an, Asm68k, d, disp, imm, ind, post } from './asm68k.ts';
import { dataAndMusic, discImage, rung, tune, type Disc } from './compact-discs.ts';
import { command, control, range, register, transfer } from './genesis-ares.ts';

// ----- a start-up ROM -----

export const GATE = 0xa12000; // the Genesis's registers of the unit
export const UNIT = 0xff8000; // the second processor's
export const STACK = 0xfe00; // the page of the second processor's stack, in its RAM
export const COUNTS = 0xf000; // there: the interrupts of each level that it has had, a word each
const CODE = 0x8000; // where the ROM holds the second processor's program, which begins its RAM

const vectors = (a: Asm68k, stack: number, levels: number): void => {
  a.dcl(stack, 'start');
  for (let v = 2; v < 64; v++) a.dcl(v >= 25 && v < 25 + levels ? `level${v - 24}` : 'halt');
};

// A start-up ROM with a program for each processor. The Genesis's has a2 at the VDP's control port and a3 at its data port, and
// first puts the other in its place. a4 is each one's registers of the unit.
export function startUpRom(main: (a: Asm68k) => void, second: (a: Asm68k) => void): Uint8Array {
  const b = new Asm68k(0);
  vectors(b, STACK + 0x100, 6);
  b.org(0x400).label('start').lea(abs(UNIT), 4);
  second(b);
  b.label('halt').b('ra', 'halt');
  for (let level = 1; level <= 6; level++) b.label(`level${level}`).addq('w', 1, abs(COUNTS + 2 * level)).rte();
  const code = b.bytes();
  if (code.length > COUNTS) throw new Error(`the second processor's program takes ${code.length} bytes`);

  const a = new Asm68k(0);
  vectors(a, 0xfffe00, 0);
  a.org(0x400).label('start').moveToSr(imm(0x2700)).lea(abs(0xc00004), 2).lea(abs(0xc00000), 3).lea(abs(GATE), 4);
  a.move('b', imm(2), disp(1, 4)).lea(abs(CODE), 0).lea(abs(0x20000), 1).move('w', imm((code.length + 3) >> 2), d(0));
  a.label('copy').move('l', post(0), post(1)).db('f', 0, 'copy').move('b', imm(1), disp(1, 4));
  main(a);
  a.label('halt').b('ra', 'halt');
  const first = a.bytes();
  if (first.length > CODE) throw new Error(`the Genesis's program takes ${first.length} bytes`);
  const rom = new Uint8Array(0x20000);
  rom.set(first);
  rom.set(code, CODE);
  return rom;
}

// ----- the disc -----

const PICTURE = [4, 16]; // the first sector and how many
const BELL = [20, 4];
const COLOURS = 12; // that go round: 1 to 12

// 256 x 256 dots, whose edges fit each other: a wheel on a chequered ground.
function dotAt(x: number, y: number): number {
  const [across, down] = [x - 127.5, y - 127.5];
  const r = Math.hypot(across, down);
  if (r > 112 || r < 14) return (x >> 5) + (y >> 5) & 1 ? 14 : 15;
  if (r > 106 || r < 20) return 13;
  return 1 + (Math.floor((Math.atan2(down, across) / (2 * Math.PI) + 1) * 3 * COLOURS + r / 13) % COLOURS);
}
// The stamps, each of 16 cells, column by column.
const stamps = (): number[] => range(64).flatMap((s) => range(16).flatMap((cell) => range(32).map((k) => {
  const x = (s & 7) * 32 + (cell >> 2) * 8 + (k & 3) * 2;
  const y = (s >> 3) * 32 + (cell & 3) * 8 + (k >> 2);
  return (dotAt(x, y) << 4) | dotAt(x + 1, y);
})));
const bell = (): number[] => rung(BELL[1] * 2048, 16276).map((v) => { const n = Math.round(110 * v); return n < 0 ? -n : 0x80 | n; });

export function discFiles(): Disc {
  const held = new Uint8Array((BELL[0] + BELL[1]) * 2048);
  held.set(stamps(), PICTURE[0] * 2048);
  held.set(bell(), BELL[0] * 2048);
  return dataAndMusic(held, tune([440, 554, 659, 880, 370, 440, 587, 740], [[220, 277, 330], [147, 185, 220]], 150));
}
export const disc = (): Uint8Array => discImage(discFiles());

// ----- both programs -----

// What each side tells the other, at 10 and 20 of the unit's registers.
const RINGS = 0x10; // how many times B has been pressed, modulo 256
const PAUSES = 0x11; // C
const HELD = 0x13; // the pad's directions, 0 for each that is held: right, left, down, up from bit 3 down
const BALLS = 0x20; // 0x100 and how many

const [CELLS, LINES] = [24, 18]; // the turned picture, in cells
const [ACROSS, DOWN] = [CELLS * 8, LINES * 8];
const [MAP, IMAGE, LINE_VECTORS] = [0x18000, 0x20000, 0x28000]; // in the memory that is handed over; the stamps are at 200

// ----- the second processor's -----

const OWN = 0x80000; // where it has the memory that is handed over
const VIEWS = 128; // of the picture's turn, after which it begins again
const BELL_AT = 0x20000; // in its RAM
const PCM = 0xff0001;
const [SENT, PLACE, MOVED, SEEN] = [0x7000, 0x7010, 0x7020, 0x7030]; // a command's digits; where the music begins; how far the pad has moved the picture; what has been seen
const DOT = 2048;

// For each view, in 2048ths of a dot: where the first line begins, and the step from dot to dot.
const views = (): number[] => range(VIEWS).flatMap((k) => {
  const turn = (2 * Math.PI * k) / VIEWS;
  const size = 1.3 + 0.7 * Math.cos(turn);
  const [x, y] = [size * Math.cos(turn), size * Math.sin(turn)];
  return [128 - (x * ACROSS - y * DOWN) / 2, 128 - (y * ACROSS + x * DOWN) / 2, x, y].map((v) => Math.round(v * DOT) >>> 0);
});

const chip = (a: Asm68k, from: number, ...values: number[]): void => {
  a.move('b', imm(from), disp(5, 4));
  for (const v of values) a.move('b', imm(v), disp(7, 4));
};
const tell = (a: Asm68k, digits: number[]): void => {
  a.lea(abs(SENT), 0);
  for (const pair of [0, 2, 4, 6, 8]) a.move('w', imm(((digits[pair] ?? 0) << 8) | (digits[pair + 1] ?? 0)), post(0));
  a.b('sr', 'tell');
};
const pcm = (a: Asm68k, r: number, v: number): void => { a.move('b', imm(v), abs(PCM + 2 * r)).nop().nop(); };
// Reads sectors, the first in the disc's first second, to the memory `to` (as at FF8004) from address `at` on.
const load = (a: Asm68k, [first, count]: number[], to: number, at: number): void => {
  a.move('w', imm((Math.floor(first / 10) << 4) | first % 10), d(4)).move('w', imm(count - 1), d(5)).move('w', imm(at >> 3), d(6)).move('b', imm(to), d(7));
  tell(a, [3, 0, 0, 0, 0, 2, Math.floor(first / 10), first % 10]);
  a.b('sr', 'load');
};

function second(a: Asm68k): void {
  a.moveToSr(imm(0x2000)).move('w', imm(0x32), disp(0x32, 4)).move('b', imm(4), disp(0x37, 4));
  // The balls: the battery's RAM holds one fewer, and FF at first.
  a.move('b', abs(0xfe0201), d(0)).addq('b', 1, d(0)).cmpi('b', 8, d(0)).b('cs', 'counted').moveq(7, 0);
  a.label('counted').move('b', d(0), abs(0xfe0201)).andi('w', 0xff, d(0)).addi('w', 0x101, d(0)).move('w', d(0), disp(BALLS, 4));
  tell(a, [1]);
  for (let k = 0; k < 3; k++) tell(a, [0]);
  a.move('w', imm(0x4000), disp(0x34, 4));
  tell(a, [2, 0, 0, 5, 0, 2]);
  a.move('w', disp(0x3a, 4), abs(PLACE)).move('w', disp(0x3c, 4), abs(PLACE + 2)).move('w', disp(0x3e, 4), abs(PLACE + 4));

  a.label('waits').btst(1, disp(3, 4)).b('eq', 'waits');
  load(a, PICTURE, 7, 0x200);
  a.lea(abs(OWN + MAP), 0).moveq(4, 0).label('map').move('w', d(0), post(0)).addq('w', 4, d(0)).cmpi('w', 260, d(0)).b('ne', 'map');
  load(a, BELL, 5, BELL_AT);
  chip(a, 15, 0);
  // The bell, in two banks of the RF5C164's RAM, and after it a silence that repeats.
  a.lea(abs(BELL_AT), 0);
  for (const bank of [0, 1]) {
    pcm(a, 7, 0x80 | bank);
    a.lea(abs(PCM + 0x2000), 1).move('w', imm(0xfff), d(0)).label(`bell${bank}`).move('b', post(0), ind(1)).addq('w', 2, an(1)).db('f', 0, `bell${bank}`);
  }
  pcm(a, 7, 0x82);
  pcm(a, 0x1000, 0x80);
  pcm(a, 0x1001, 0xff);
  pcm(a, 8, 0xff);
  pcm(a, 7, 0xc0);
  for (const [r, v] of [0xff, 0xff, 0x00, 0x04, 0x00, 0x20, 0x00].entries()) pcm(a, r, v);
  a.b('sr', 'play');

  a.clr('l', abs(MOVED)).clr('l', abs(MOVED + 4)).clr('l', abs(SEEN)).moveq(0, 7); // d7: the view's place in the table
  a.label('turns').btst(1, disp(3, 4)).b('eq', 'turns');
  a.move('l', abs(MOVED), d(2)).move('l', abs(MOVED + 4), d(3)).move('b', disp(HELD, 4), d(0));
  for (const [bit, reg, less] of [[0, 3, true], [1, 3, false], [2, 2, true], [3, 2, false]] as [number, number, boolean][]) {
    a.btst(bit, d(0)).b('ne', `free${bit}`);
    if (less) a.subi('l', 4 * DOT, d(reg));
    else a.addi('l', 4 * DOT, d(reg));
    a.label(`free${bit}`);
  }
  a.move('l', d(2), abs(MOVED)).move('l', d(3), abs(MOVED + 4));
  a.lea(abs('views'), 0).adda(d(7), 0).addi('w', 16, d(7)).andi('w', VIEWS * 16 - 1, d(7));
  a.add('l', post(0), 2).add('l', post(0), 3).move('l', post(0), d(4)).move('l', post(0), d(5));
  a.lea(abs(OWN + LINE_VECTORS), 1).move('w', imm(DOWN - 1), d(1));
  a.label('line').move('l', d(2), d(0)).lsr('l', 8, 0).move('w', d(0), post(1)).move('l', d(3), d(0)).lsr('l', 8, 0).move('w', d(0), post(1));
  a.move('w', d(4), post(1)).move('w', d(5), post(1)).sub('l', d(5), 2).add('l', d(4), 3).db('f', 1, 'line');
  a.clr('w', abs(COUNTS + 2)).move('w', imm(3), disp(0x58, 4)).move('w', imm(MAP >> 2), disp(0x5a, 4)).move('w', imm(LINES - 1), disp(0x5c, 4));
  a.move('w', imm(IMAGE >> 2), disp(0x5e, 4)).clr('w', disp(0x60, 4)).move('w', imm(ACROSS), disp(0x62, 4)).move('w', imm(DOWN), disp(0x64, 4)).move('w', imm(LINE_VECTORS >> 2), disp(0x66, 4));
  // While it turns: the bell, the pause, and the music again after its end.
  a.move('b', disp(RINGS, 4), d(0)).cmp('b', abs(SEEN), 0).b('eq', 'no_bell').move('b', d(0), abs(SEEN));
  pcm(a, 8, 0xff);
  a.moveq(120, 1).label('stops').db('f', 1, 'stops');
  pcm(a, 8, 0xfe);
  a.label('no_bell').move('b', disp(PAUSES, 4), d(0)).cmp('b', abs(SEEN + 1), 0).b('eq', 'no_pause').move('b', d(0), abs(SEEN + 1));
  a.btst(0, d(0)).b('eq', 'goes_on');
  tell(a, [6]);
  a.b('ra', 'no_pause').label('goes_on');
  tell(a, [7]);
  a.label('no_pause');
  tell(a, [0]);
  a.cmpi('b', 12, disp(0x38, 4)).b('ne', 'not_over').b('sr', 'play');
  a.label('not_over').tst('w', abs(COUNTS + 2)).b('eq', 'not_over').move('b', imm(1), disp(3, 4)).b('ra', 'turns');

  a.label('play').lea(abs(SENT), 0).move('w', imm(0x300), post(0)).move('l', abs(PLACE), post(0)).move('w', abs(PLACE + 4), post(0)).clr('w', post(0)); // and on into `tell`
  // Sends the digits at SENT with their check, and waits for the interrupt after the answer.
  a.label('tell').lea(abs(SENT), 0).moveq(15, 1).moveq(8, 0).label('sum').sub('b', post(0), 1).db('f', 0, 'sum').andi('b', 15, d(1)).move('b', d(1), ind(0));
  a.clr('w', abs(COUNTS + 8)).lea(abs(SENT), 0).lea(disp(0x42, 4), 1).moveq(4, 0).label('digits').move('w', post(0), post(1)).db('f', 0, 'digits');
  a.label('told').tst('w', abs(COUNTS + 8)).b('eq', 'told').rts();
  // The sector d4 (its frame, in BCD) and d5 more, to the memory d7 from d6 on.
  a.label('load');
  chip(a, 15, 0);
  chip(a, 1, 0x22);
  chip(a, 8, 0x00, 0x00, 0x84, 0x00, 0x00, 0x20);
  a.label('sector').clr('w', abs(COUNTS + 10)).label('comes').tst('w', abs(COUNTS + 10)).b('eq', 'comes');
  a.move('b', imm(15), disp(5, 4)).move('b', disp(7, 4), d(0)).move('b', imm(6), disp(5, 4)).cmp('b', disp(7, 4), 4).b('ne', 'sector');
  a.move('b', imm(9), disp(5, 4)).move('b', disp(7, 4), d(0)).lsl('w', 8, 0).move('b', imm(8), disp(5, 4)).move('b', disp(7, 4), d(0)).addq('w', 4, d(0));
  a.move('b', d(7), disp(4, 4)).move('w', d(6), disp(0x0a, 4));
  chip(a, 2, 0xff, 0x07);
  a.move('b', d(0), disp(7, 4)).lsr('w', 8, 0).move('b', d(0), disp(7, 4)).move('b', imm(0), disp(7, 4));
  a.label('goes').btst(7, disp(4, 4)).b('eq', 'goes');
  chip(a, 7, 0);
  a.addi('w', 2048 >> 3, d(6)).addq('w', 1, d(4)).move('w', d(4), d(0)).andi('w', 15, d(0)).cmpi('w', 10, d(0)).b('ne', 'same_ten').addq('w', 6, d(4));
  a.label('same_ten').db('f', 5, 'sector').rts();
  a.label('views').dcl(...views());
}

// ----- the Genesis's -----

const TILES = [0x001, 0x1c0]; // of the two pictures of which one is shown
const PLANES = [0xa000, 0xc000];
const BALL = 0x380; // its first tile, and its colours' line 1
const SPRITES = 0xf800;
const colour = (r: number, g: number, b: number): number => (b << 9) | (g << 5) | (r << 1);
const hue = (k: number): number => { const [r, g, b] = [0, 1, 2].map((third) => Math.round(3.5 + 3.5 * Math.cos(2 * Math.PI * (k / COLOURS - third / 3)))); return colour(r, g, b); };
const ball = (): number[] => range(4).flatMap((cell) => range(16).map((k) => {
  const dots = range(4).map((n) => {
    const [x, y] = [(cell >> 1) * 8 + (k & 1) * 4 + n - 7.5, (cell & 1) * 8 + (k >> 1) - 7.5];
    return Math.hypot(x, y) > 7.4 ? 0 : 1 + Math.min(6, Math.floor(Math.hypot(x + 2.5, y + 2.5) / 1.6));
  });
  return dots.reduce((v, dot) => (v << 4) | dot, 0);
}));

function main(a: Asm68k): void {
  const at = (code: number, to: number): void => { a.move('l', imm(command(code, to)), ind(2)); };
  const words = (label: string, count: number): void => { a.lea(abs(label), 0).move('w', imm(count - 1), d(0)).label(`${label}_go`).move('w', post(0), ind(3)).db('f', 0, `${label}_go`); };
  control(a, ...[[0, 0x04], [1, 0x14], [2, PLANES[1] >> 10], [3, 0], [4, 7], [5, SPRITES >> 9], [7, 0], [10, 0xff], [11, 0], [12, 0x81], [13, 0x3f], [15, 2], [16, 1], [17, 0], [18, 0]].map(([r, v]) => register(r, v)));
  for (const v of [0x9f, 0xbf, 0xdf, 0xff]) a.move('b', imm(v), abs(0xc00011)); // no tones
  at(1, 0);
  a.moveq(0, 0).move('w', imm(0x7fff), d(1)).label('clear').move('w', d(0), ind(3)).db('f', 1, 'clear');
  at(5, 0);
  a.move('l', d(0), ind(3));
  at(3, 0);
  words('colours', 32);
  at(1, BALL * 32);
  words('ball', 64);
  for (const [k, plane] of PLANES.entries()) {
    for (let line = 0; line < LINES; line++) {
      at(1, plane + (4 + line) * 128 + 8 * 2);
      a.move('w', imm(TILES[k] + line), d(0)).moveq(CELLS - 1, 1).label(`row${k}_${line}`).move('w', d(0), ind(3)).addi('w', LINES, d(0)).db('f', 1, `row${k}_${line}`);
    }
  }
  a.move('b', imm(0x40), abs(0xa10009)).move('b', imm(0x40), abs(0xa10003));
  a.moveq(-1, 5).moveq(0, 6); // d5: the pad as it was; d6: the colours' place, in bytes
  a.move('b', imm(0xff), disp(HELD, 4)).move('b', imm(2), disp(3, 4));
  a.label('begins').move('w', disp(BALLS, 4), d(0)).b('eq', 'begins').andi('w', 0xf, d(0));
  at(1, SPRITES);
  a.moveq(1, 1).move('w', imm(128 + 100), d(2)).label('sprite');
  a.move('w', imm(128 + 194), ind(3)).move('w', d(1), d(3)).cmp('b', d(0), 1).b('ne', 'not_last').moveq(0, 3);
  a.label('not_last').ori('w', 0x500, d(3)).move('w', d(3), ind(3)).move('w', imm(0x2000 | BALL), ind(3)).move('w', d(2), ind(3));
  a.addi('w', 15, d(2)).addq('w', 1, d(1)).cmpi('w', 9, d(1)).b('ne', 'sprite');
  control(a, register(1, 0x54));

  a.label('shows');
  const half = ACROSS * DOWN / 4;
  for (const k of [0, 1]) {
    a.label(`given${k}`).btst(0, disp(3, 4)).b('eq', `given${k}`);
    for (const part of [0, 1]) {
      const [from, to] = [0x200000 + IMAGE + part * half, TILES[k] * 32 + part * half];
      a.b('sr', 'blank');
      // The VDP takes each word one late from this memory: the first one is put in after the others.
      transfer(a, from + 2, half >> 1, command(1, to));
      at(1, to);
      a.move('w', abs(from), ind(3));
    }
    control(a, register(2, PLANES[k] >> 10));
    a.move('b', imm(2), disp(3, 4)); // the memory goes back
    a.lea(abs('hues'), 0).adda(d(6), 0).addq('w', 2, d(6)).cmpi('w', 2 * COLOURS, d(6)).b('ne', `round${k}`).moveq(0, 6);
    a.label(`round${k}`);
    at(3, 2);
    for (let n = 0; n < COLOURS; n += 2) a.move('l', post(0), ind(3));
  }
  a.b('ra', 'shows');

  // Waits for the next blank, and reads the pad then.
  a.label('blank').move('w', ind(2), d(0)).btst(3, d(0)).b('ne', 'blank').label('drawn').move('w', ind(2), d(0)).btst(3, d(0)).b('eq', 'drawn');
  a.move('b', abs(0xa10003), d(0)).move('b', d(0), disp(HELD, 4)).move('b', d(0), d(1)).not('b', d(1)).and('b', d(5), 1).move('b', d(0), d(5));
  a.btst(4, d(1)).b('eq', 'no_b').move('b', disp(RINGS, 4), d(2)).addq('b', 1, d(2)).move('b', d(2), disp(RINGS, 4));
  a.label('no_b').btst(5, d(1)).b('eq', 'no_c').move('b', disp(PAUSES, 4), d(2)).addq('b', 1, d(2)).move('b', d(2), disp(PAUSES, 4));
  a.label('no_c').rts();

  a.label('colours').dcw(colour(0, 0, 1), ...range(COLOURS).map(hue), colour(7, 7, 7), colour(1, 1, 3), colour(0, 1, 2));
  a.dcw(0, ...range(7).map((k) => colour(7 - k, 7 - k, 7 - (k >> 1))), ...range(8).map(() => 0));
  a.label('hues').dcw(...range(2 * COLOURS).map((k) => hue(k % COLOURS)));
  a.label('ball').dcw(...ball());
}

export const startRom = (): Uint8Array => startUpRom(main, second);
