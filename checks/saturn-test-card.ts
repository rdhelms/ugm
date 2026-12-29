// UGM's test card for the Saturn (machines/saturn), under UGM's licence: a disc whose program this file assembles, which Play serves.
// Each part of the console has a share: the sprite chip draws two cubes with pictures and shades, one of them see-through; the picture
// chip turns a floor in perspective under them, lets a line of text wave, and shades the sky line by line; the second main processor
// works the wave out; the system controller carries each picture's lists to the chips; the sound processor plays a tune on the
// sound chip by its timer; the manager reads the pad, whose directions move the cubes and whose buttons A and B turn all faster and back;
// and the disc drive reads the program and its lists.
//
// The check runs the card on the WebAssembly tier, and judges:
// - the picture at the card's step FRAME, where the check has it stay, dot for dot, once as it is and once with the cubes moved as far
//   as the pad moves them: each has the SHA-256 of the one that Ymir's Saturn shows (checks/saturn-ymir.ts);
// - the sound: a tone of 220 Hz on the left, and on the right the tune's first eight notes, each within 1.5 Hz.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { Asm68k, abs, d, imm, ind } from './asm68k.ts';
import { AsmSh2 } from './asmsh2.ts';
import { frequency } from './genesis-test-card.ts';
import { FONT, glyph } from './neo-geo-test-card.ts';
import { saturnDisc } from './saturn-disc.ts';
import { SATURN_FILES } from './saturn-programs-ymir.ts';
import { startRom } from './saturn-start-rom.ts';
import { checkOf, type Comparison, type Sources } from './saturn-ymir.ts';

const START = 0x06004000;
const STEPS = 256; // after which the cubes and the floor are where they were
export const FRAME = 100;
const range = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

// ----- where things are -----

const VDP1 = 0x25c00000;
const PICTURES = 0x10000; // in VDP1's memory: the cubes' pictures; and the shades of their corners
const SHADES = 0x18000;
const VDP1_REGISTERS = 0x25d00000;
const VDP2 = 0x25e00000;
const [LETTERS_AT, TEXT_MAP, WAVE, TURN, SKY] = [0x0000, 0x4000, 0x8000, 0x8400, 0x8800];
const SLOPES = 0x20000;
const FLOOR = 0x40000;
const FLOOR_MAP = 0x60000;
const COLOURS = 0x25f00000;
const VDP2_REGISTERS = 0x25f80000;
const SCU = 0x25fe0000;
const SMPC = 0x20100000;
const SOUND = 0x25a00000;
const CALLED = 0x06070000; // the step for the second processor, and then its answer; both are used past the caches
const UNCACHED = 0x20000000;
const WAVES = 0x06071000; // where it puts the wave
export const STATE = 0x06072000; // the step; the cubes' place, across and down; the buttons that are held

// ----- the pictures -----

const LETTERS: Record<string, string> = { ...FONT, F: '_PP^PPP', L: 'PPPPPP_', P: '^QQ^PPP' };
const CHARACTERS = Object.keys(LETTERS);
const TEXT = [[2, 'UGM TEST CARD   SEGA SATURN'], [25, 'PAD MOVES   A FASTER   B BACK']] as const;
const rgb = (r: number, g: number, b: number): number => 0x8000 | (b << 10) | (g << 5) | r;
const letter = (c: string, x: number, y: number): boolean => x >= 0 && x < 5 && y >= 0 && y < 7 && !!LETTERS[c] && glyph(LETTERS[c])[y][x] === 1;
// A side of a cube, 32 x 32 dots.
const side = (hue: number) => (x: number, y: number): number => {
  if (Math.min(x, y, 31 - x, 31 - y) < 2 || letter('UGM'[Math.floor((x - 7) / 6)], (x - 7) % 6, Math.floor((y - 9) / 2))) return rgb(31, 31, 31);
  const light = 16 + ((x ^ y) & 4);
  return hue ? rgb(light + 6, light, 8) : rgb(8, light, light + 6);
};
const packed = (nibbles: number[]): number[] => range(nibbles.length / 4, (i) => (nibbles[4 * i] << 12) | (nibbles[4 * i + 1] << 8) | (nibbles[4 * i + 2] << 4) | nibbles[4 * i + 3]);
const pairs = (bytes: number[]): number[] => range(bytes.length / 2, (i) => (bytes[2 * i] << 8) | bytes[2 * i + 1]);
const longs = (values: number[]): number[] => values.flatMap((v) => [(v >>> 16) & 0xffff, v & 0xffff]);

const HORIZON = 120;
const angle = (step: number): number => (2 * Math.PI * step) / STEPS;
const fixed = (v: number, unit = 65536): number => Math.round(v * unit) >>> 0;

// The list of VDP1's commands for a step: where the cubes are, and their sides that face the person.
const LIST_WORDS = 16 * 9;
const CORNERS = range(8, (k) => [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1]);
const SIDES = [[0, 1, 3, 2], [5, 4, 6, 7], [4, 0, 2, 6], [1, 5, 7, 3], [4, 5, 1, 0], [2, 3, 7, 6]];
function drawing(step: number): number[] {
  const list: number[][] = [[9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 319, 223, 0, 0, 0, 0], [10, 0, 0, 0, 0, 0, 160, 104]];
  // The cubes go round each other; the one behind is drawn first.
  const away = (cube: number): number => (cube ? -1 : 1) * Math.sin(angle(step) + 0.4);
  [0, 1].sort((p, q) => away(q) - away(p)).forEach((cube) => {
    const [a, b] = [angle(step) * (cube ? -1 : 1), angle(step) * 2 + cube];
    const points = CORNERS.map(([x, y, z]) => {
      const [x1, z1] = [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)];
      const [y2, z2] = [y * Math.cos(b) - z1 * Math.sin(b), z1 * Math.cos(b) + y * Math.sin(b)];
      const near = 200 / (6 + z2 + 1.9 * away(cube));
      return [Math.round((x1 + (cube ? 1.9 : -1.9) * Math.cos(angle(step) + 0.4)) * near), Math.round((y2 - 0.1) * near)];
    });
    SIDES.forEach((s, k) => {
      const [p, q, , r] = s.map((c) => points[c]);
      if ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) <= 0) return;
      // A picture of 32 x 32 dots of 15-bit colours, with shades; the second cube lets half of what is behind it through.
      list.push([2, 0, 0xe8 | (cube ? 3 : 4), 0, (PICTURES + cube * 2048) >> 3, (4 << 8) | 32, ...s.flatMap((c) => points[c]), (SHADES + (k % 4) * 8) >> 3, 0]);
    });
  });
  list.push([0x8000]);
  return range(LIST_WORDS, (i) => (list[i >> 4]?.[i & 15] ?? 0) & 0xffff);
}
// The table by which the picture chip turns the floor.
const TURN_WORDS = 48;
function turning(step: number): number[] {
  const [c, s] = [Math.cos(angle(step)), Math.sin(angle(step))];
  const far = 160;
  return longs([
    fixed(-160), fixed(-far), 0, 0, 0, fixed(1), 0, fixed(c, 1024) << 6, fixed(-s, 1024) << 6, 0, fixed(s, 1024) << 6, fixed(c, 1024) << 6, 0,
    0, 0, 0, 0, fixed((step * 512) / STEPS), fixed(128), fixed(1), fixed(1), (SLOPES / 4) * 65536, fixed(1), 0,
  ]);
}
// How far a line of the floor is: over the horizon nothing of it is seen.
const slopes = (): number[] => longs(range(256, (y) => (y <= HORIZON + 2 ? 0x80000000 : fixed(24 / (y - HORIZON)) & 0xffffff)));
const sky = (): number[] => range(256, (y) => rgb(Math.min(12, y >> 4), Math.min(18, y >> 3), 12 + Math.min(19, y >> 3)));

// ----- the tune -----

const NOTES = [0, 4, 7, 12, 11, 7, 4, 2, 5, 9, 12, 17, 14, 9, 5, 2];
const LOW = 220;
const WAVE_SAMPLES = 64;
export const hertz = (note: number): number => 440 * 2 ** (note / 12);
// The chip's number for a pitch: how many halvings or doublings, and the rest in 1,024 steps.
function pitch(hz: number): number {
  const ratio = (hz * WAVE_SAMPLES) / 44100;
  const octave = Math.floor(Math.log2(ratio));
  return ((octave & 15) << 11) | Math.round((ratio / 2 ** octave - 1) * 1024);
}
const STEPS_OF_TIMER = 48;
const NOTE = 2 * 128 * STEPS_OF_TIMER; // samples
export const BEAT = 0x700; // in the sound's memory: how many notes have begun
function soundProgram(): Uint8Array {
  const CHIP = 0x100000;
  const [TICK, FORGET, TIMER, WAVE_AT] = [0x702, CHIP + 0x422, CHIP + 0x418, 0x1000];
  const a = new Asm68k(0);
  a.dcl(0x6f0, 'start');
  for (let v = 2; v < 64; v++) a.dcl(v === 26 ? 'timer' : 'stands');
  a.org(0x100).label('start').dcw(0x46fc, 0x2700).clr('l', abs(BEAT)).move('w', imm(0x20f), abs(CHIP + 0x400));
  // The slots 0 and 1: a wave that goes round, the first at once and on the left, the second by the tune and on the right.
  [LOW, hertz(NOTES[0])].forEach((hz, n) => {
    [0x20, WAVE_AT, 0, WAVE_SAMPLES, n ? (6 << 6) | 0x1f : 0x1f, n ? (12 << 5) | 14 : 14, 0, 0, pitch(hz), 0, 0, 0xc000 | (n ? 0x0f00 : 0x1f00)].forEach((w, i) => a.move('w', imm(w), abs(CHIP + 32 * n + 2 * i)));
  });
  a.ori('w', 0x1800, abs(CHIP));
  // Timer A counts 128 samples at a time: it comes twice in each note.
  const TIMES = 0x0700 | (256 - STEPS_OF_TIMER);
  a.move('w', imm(TIMES), abs(TIMER)).move('w', imm(0x40), abs(FORGET)).move('w', imm(0x40), abs(CHIP + 0x426)).move('w', imm(0x40), abs(CHIP + 0x41e)).dcw(0x46fc, 0x2000);
  a.label('stands').b('ra', 'stands');
  a.label('timer').push().move('w', imm(0x40), abs(FORGET)).move('w', imm(TIMES), abs(TIMER));
  a.addq('w', 1, abs(TICK)).move('w', abs(TICK), d(0)).andi('w', 1, d(0)).b('eq', 'starts');
  // Between two notes the voice is let go.
  a.andi('w', 0xf7ff, abs(CHIP + 32)).ori('w', 0x1000, abs(CHIP + 32)).b('ra', 'done');
  a.label('starts').move('w', abs(BEAT), d(1)).andi('w', NOTES.length - 1, d(1)).lsl('w', 1, 1).lea(abs('tune'), 1).dcw(0xd2c1); // ADDA.W D1,A1
  a.move('w', ind(1), abs(CHIP + 32 + 0x10)).ori('w', 0x1800, abs(CHIP + 32)).addq('w', 1, abs(BEAT));
  a.label('done').pop().rte();
  a.label('tune').dcw(...NOTES.map((n) => pitch(hertz(n))));
  a.org(WAVE_AT).dcw(...range(WAVE_SAMPLES, (i) => Math.round(9000 * (Math.sin((2 * Math.PI * i) / WAVE_SAMPLES) + 0.3 * Math.sin((6 * Math.PI * i) / WAVE_SAMPLES))) & 0xffff));
  return a.bytes();
}

// ----- the program -----

const REGISTERS: [number, number][] = [
  [0x0e, 0x13b4], // two halves of each bank; the second holds the floor's slopes, the third its characters, the fourth its map
  [0x10, 0x04ee], [0x12, 0xeeee], [0x14, 0xeeee], [0x16, 0xeeee], [0x18, 0xeeee], [0x1a, 0xeeee], [0x1c, 0xeeee], [0x1e, 0xeeee],
  [0x20, 0x0011], [0x28, 0x0000], [0x2a, 0x1000], [0x30, 0x8000], [0x38, 0x8008], [0x3a, 0], [0x3c, 0], [0x3e, 0],
  [0x40, TEXT_MAP / 0x2000 * 0x101], [0x42, TEXT_MAP / 0x2000 * 0x101], ...range(8, (i): [number, number] => [0x50 + 2 * i, (FLOOR_MAP / 0x2000) * 0x101]),
  [0x70, 0], [0x72, 0], [0x74, 0], [0x76, 0], [0x78, 1], [0x7a, 0], [0x7c, 1], [0x7e, 0], [0x9a, 2], [0xa0, 0], [0xa2, WAVE >> 1],
  [0xac, 0x8000 | (SKY >> 17)], [0xae, SKY >> 1], [0xb0, 0], [0xb4, 1], [0xb6, 0], [0xbc, 0], [0xbe, TURN >> 1],
  [0xe0, 0x0023], [0xe4, 0], [0xe6, 0], ...range(4, (i): [number, number] => [0xf0 + 2 * i, 0x0505]), [0xf8, 6], [0xfa, 0], [0xfc, 2], [0xec, 0], [0x110, 0],
  [0x00, 0x8000],
];
const BAND = 1 + CHARACTERS.length;
const map = (): number[] => {
  const cells = Array<number>(4096).fill(0);
  // The second line's letters stand on a dark band.
  TEXT.forEach(([row, text], line) => {
    if (line) cells.fill(BAND + CHARACTERS.indexOf(' '), (row - 1) * 64, (row + 2) * 64);
    [...text].forEach((c, i) => { cells[row * 64 + ((40 - text.length) >> 1) + i] = 1 + line * CHARACTERS.length + CHARACTERS.indexOf(c); });
  });
  return cells;
};

export function testCard(last = 0): Uint8Array {
  const a = new AsmSh2(START);
  // The constants so far, which the program jumps over.
  let pools = 0;
  const pool = (): void => { a.b('bra', `on${++pools}`).op('nop').pool().label(`on${pools}`); };
  const blocks: [string, number, number[]][] = [
    ['letters', VDP2 + LETTERS_AT, [Array<number>(64).fill(0), ...[0, 5].flatMap((under) => CHARACTERS.map((c) => range(64, (i) => (letter(c, i & 7, i >> 3) ? 1 + (i >> 4) : under))))].flatMap(packed)],
    ['text', VDP2 + TEXT_MAP, map()],
    ['slopes', VDP2 + SLOPES, slopes()],
    ['sky', VDP2 + SKY, sky()],
    ['floor', VDP2 + FLOOR, pairs(range(2 * 64, (i) => (i < 64 ? 0x20 : 0x24) + (((i & 7) ^ ((i >> 3) & 7)) & 3)))],
    ['floor_map', VDP2 + FLOOR_MAP, range(4096, (i) => ((((i >> 1) ^ (i >> 7)) & 1) * 2))],
    ['colours', COLOURS, range(0x28, (i) => (i >= 0x24 ? rgb(6 + (i & 3), 9 + (i & 3), 14) : i >= 0x20 ? rgb(24 + (i & 3), 22 + (i & 3), 18) : [0, rgb(31, 31, 31), rgb(31, 31, 20), rgb(31, 28, 12), rgb(31, 22, 6), rgb(3, 4, 9)][i] ?? 0))],
    ['sides', VDP1 + PICTURES, [0, 1].flatMap((hue) => range(1024, (i) => side(hue)(i & 31, i >> 5)))],
    ['shades', VDP1 + SHADES, range(16, (i) => { const v = 16 + [6, 2, -4, 0][(i + (i >> 2)) & 3]; return (v << 10) | (v << 5) | v; })],
    ['nothing', VDP1, [0x8000]],
  ];
  const wait = (label: string, at: number, bit: number, set: boolean): void => {
    a.set(at, 1).label(label).load('b', 1, 0).byte('tst', bit).b(set ? 'bt' : 'bf', label);
  };
  const manager = (command: number, label: string): void => {
    wait(label, SMPC + 0x63, 1, false);
    a.movi(1, 0).store('b', 0, 1).set(SMPC + 0x1f, 1).movi(command, 0).store('b', 0, 1);
    wait(`${label}_ends`, SMPC + 0x63, 1, false);
  };

  // What stands still goes to the chips: rows of an address, how many halves of words, and where they are.
  a.set(0xf0, 0).one('ldcSr', 0).set(0x06003ff0, 15);
  a.set(VDP2_REGISTERS, 1).movi(0, 0).store('w', 0, 1);
  a.set('rows', 8);
  a.label('row').loadPost('l', 8, 1).two('tst', 1, 1).b('bt', 'copied').loadPost('l', 8, 2).loadPost('l', 8, 3);
  a.label('half').loadPost('w', 3, 0).store('w', 0, 1).one('dt', 2).b('bfs', 'half').addi(2, 1).b('bra', 'row').op('nop').label('copied');
  pool();
  a.set('registers', 8).set(REGISTERS.length, 2).set(VDP2_REGISTERS, 3);
  a.label('register').loadPost('w', 8, 0).loadPost('w', 8, 4).two('add', 3, 0).one('dt', 2).two('mov', 0, 1).b('bfs', 'register').store('w', 4, 1);
  // VDP1 shows its new picture at each of the television's, wiped before.
  a.set(VDP1_REGISTERS, 1);
  [0, 0, 2, 0, 0, (40 << 9) | 223].forEach((v, i) => a.set(v, 0).storeAt('w', 2 * i, 1));
  pool();

  // The sound processor's program.
  manager(7, 'silent');
  a.set(SOUND + 0x100400, 1).set(0x20f, 0).store('w', 0, 1);
  a.set('sound', 3).set(SOUND, 1).set((soundProgram().length + 1) >> 1, 2).label('note').loadPost('w', 3, 0).store('w', 0, 1).one('dt', 2).b('bfs', 'note').addi(2, 1);
  manager(6, 'loud');
  // The second main processor's.
  a.set(0x26000250, 1).set('second', 0).store('l', 0, 1);
  pool();
  manager(3, 'second_off');
  manager(2, 'second_on');
  a.set(STATE, 14).movi(0, 0).storeAt('l', 0, 14).storeAt('l', 4, 14).storeAt('l', 8, 14).storeAt('l', 12, 14);
  pool();

  // ----- each picture -----
  a.label('picture').load('l', 14, 10);
  // The second processor is called with the step, and answers when the wave is there.
  a.set(CALLED + UNCACHED, 1).store('l', 10, 1).set(0x21000000, 1).store('w', 1, 1);
  a.set(VDP2_REGISTERS + 5, 1);
  a.label('shown').load('b', 1, 0).byte('tst', 8).b('bf', 'shown').label('blank').load('b', 1, 0).byte('tst', 8).b('bt', 'blank');
  a.set(CALLED + UNCACHED + 4, 1).label('answer').load('l', 1, 0).two('cmpeq', 10, 0).b('bf', 'answer');
  // The controller carries the step's drawing, its table for the floor and the wave, on its three channels.
  const carry = (channel: number, to: number, bytes: number, from: () => void): void => {
    from();
    a.set(SCU + 0x20 * channel, 1).store('l', 0, 1).set(to, 0).storeAt('l', 4, 1, 0).set(bytes, 0).storeAt('l', 8, 1, 0).set(0x101, 0).storeAt('l', 12, 1, 0).movi(7, 0).storeAt('l', 20, 1, 0).set(0x101, 0).storeAt('l', 16, 1, 0);
    a.label(`carried${channel}`).set(SCU + 0x7c, 1).load('l', 1, 0).set(0x3330, 2).two('tst', 2, 0).b('bf', `carried${channel}`);
  };
  const row = (table: string, bytes: number) => (): void => { a.set(bytes, 0).two('mull', 0, 10).one('stsMacl', 0).set(table, 1).two('add', 1, 0); };
  carry(0, VDP1, LIST_WORDS * 2, row('drawings', LIST_WORDS * 2));
  pool();
  carry(1, VDP2 + TURN, TURN_WORDS * 2, row('turnings', TURN_WORDS * 2));
  pool();
  carry(2, VDP2 + WAVE, 224 * 4, () => a.set(WAVES, 0));
  // The cubes' place is in the drawing's second command.
  a.set(VDP1 + 32 + 12, 1).loadAt('l', 4, 14, 0).set(160, 2).two('add', 2, 0).store('w', 0, 1).loadAt('l', 8, 14, 0).addi(104, 0).storeAt('w', 2, 1);
  pool();

  // The pad: what the manager has answered since the last picture, and the next question.
  wait('asked', SMPC + 0x63, 1, false);
  a.set(SMPC + 0x20, 1).loadAt('b', 5, 1).two('extub', 0, 2).one('shll8', 2).loadAt('b', 7, 1).two('extub', 0, 0).two('or', 0, 2).two('not', 2, 2).two('extuw', 2, 2);
  a.set('asks', 3).loadPost('l', 3, 4).two('cmpeq', 4, 4).loadAt('l', 12, 14, 0).two('tst', 0, 0).b('bts', 'unasked').movi(1, 0).b('bra', 'buttons').op('nop').label('unasked').movi(0, 2).label('buttons').storeAt('l', 12, 14, 0);
  a.set(SMPC, 1).movi(0, 0).storeAt('b', 1, 1).movi(8, 0).storeAt('b', 3, 1).set(0xf0, 0).storeAt('b', 5, 1).set(SMPC + 0x63, 3).movi(1, 0).store('b', 0, 3).set(SMPC + 0x1f, 3).movi(0x10, 0).store('b', 0, 3);
  pool();
  // Right, left, down and up are the bits 15 to 12; A is bit 10, and B bit 8.
  const held = (bit: number, label: string, then: () => void): void => {
    a.set(1 << bit, 0).two('tst', 0, 2).b('bt', label);
    then();
    a.label(label);
  };
  const place = (offset: number, by: number, most: number) => (): void => {
    a.loadAt('l', offset, 14, 3).addi(by, 3).set(most, 0).two(by > 0 ? 'cmpgt' : 'cmpge', by > 0 ? 0 : 3, by > 0 ? 3 : 0).b('bt', `edge${offset}${by > 0 ? 'up' : 'down'}`).storeAt('l', offset, 14, 3).label(`edge${offset}${by > 0 ? 'up' : 'down'}`);
  };
  held(15, 'not_right', place(4, 2, 80));
  held(14, 'not_left', place(4, -2, -80));
  held(13, 'not_down', place(8, 2, 60));
  held(12, 'not_up', place(8, -2, -60));
  pool();
  a.movi(1, 5);
  held(10, 'not_a', () => a.movi(3, 5));
  held(8, 'not_b', () => a.movi(-1, 5));
  a.set(last, 0).two('cmpeq', 0, 10).b('bf', 'goes_on').two('tst', 0, 0).b('bt', 'goes_on').movi(0, 5).label('goes_on');
  a.two('add', 5, 10).two('extub', 10, 10).store('l', 10, 14).set('picture', 0).one('jmp', 0).op('nop').pool();

  // The second processor: for each line, how far it stands aside.
  a.label('second').set(0xf0, 0).one('ldcSr', 0).set(0xfffffe92, 1).movi(0x11, 0).store('b', 0, 1);
  a.label('waits').set(0xfffffe11, 1).label('called').load('b', 1, 0).byte('tst', 0x80).b('bt', 'called').movi(0, 0).store('b', 0, 1);
  a.set(CALLED + UNCACHED, 8).load('l', 8, 2).set(WAVES + UNCACHED, 3).set(224, 4).two('mov', 2, 5).two('add', 5, 5);
  a.label('line').two('mov', 5, 0).byte('and', 0x7f).one('shll2', 0).set('sines', 1).loadIndex('l', 1, 0).store('l', 0, 3).addi(4, 3).one('dt', 4).b('bfs', 'line').addi(2, 5);
  a.b('bra', 'waits').storeAt('l', 4, 8, 2).pool();
  a.label('asks').dcl(0);

  a.label('sines').dcl(...range(128, (i) => fixed(6 * Math.sin((2 * Math.PI * i) / 128)) & 0x7ffff00));
  a.label('rows');
  for (const [name, to, data] of blocks) a.dcl(to, data.length, name);
  a.dcl(0).label('registers').dcw(...REGISTERS.flat());
  for (const [name, , data] of blocks) a.label(name).dcw(...data);
  a.label('sound').dcw(...pairs([...soundProgram(), 0]));
  if (a.here % 4) a.dcw(0);
  a.label('drawings');
  for (let s = 0; s < STEPS; s++) a.dcw(...drawing(s));
  a.label('turnings');
  for (let s = 0; s < STEPS; s++) a.dcw(...turning(s));
  return saturnDisc('UGM TEST CARD', START, [{ name: 'CARD.BIN', data: a.bytes() }]);
}

// ----- the check -----

const CLOCK = 11289600;
const SECONDS = 4; // in which every unit's picture has come to stand still
const HELD = [0, 0x0a00]; // the pad's buttons, as both take them: none; right and down
const started = (sources: Sources): Session => {
  const session = new Session(elaborate(sources, 'saturn'), wasm);
  session.load('bios', startRom());
  session.load('disc', testCard(FRAME));
  return session;
};

export const saturnCard: Comparison = {
  id: 'saturn-test-card',
  machine: 'saturn',
  unit: 'part',
  units: ['the picture: the cubes, the floor, the sky and the text', 'the picture after the pad has moved the cubes'],
  cases: 1,
  files: SATURN_FILES,
  disc: () => testCard(FRAME),
  orders: (unit) => [8, 0, HELD[unit], 2, SECONDS * 60, 3],
  runner: (sources) => (unit) => {
    const session = started(sources);
    session.setInput('keys_1', BigInt(HELD[unit]));
    session.run(CLOCK * SECONDS);
    const picture = session.run(CLOCK / 10).frames.at(-1)!;
    return [picture.width, picture.height, ...new Uint32Array(picture.rgba.buffer, picture.rgba.byteOffset, picture.width * picture.height)];
  },
  judged: (answer) => answer.map((v, i) => (i < 2 ? v : (v | 0xff000000) >>> 0)),
  saw: ['d4818d964f58a2df', 'ba04169780b71ada'],
};

const pictures = checkOf(saturnCard);
export const saturnTestCard: Check = {
  ...pictures,
  async run(env: CheckEnv): Promise<CheckResult> {
    const result = await pictures.run(env);
    const session = started(await Promise.all(SATURN_FILES.map(async (file) => ({ file, text: await env.text(file) }))));
    const sound: number[][] = [[], []];
    for (let i = 0; i < SECONDS + 1; i++) for (const { channels } of session.run(CLOCK).audio) channels.forEach((c, side) => { for (const v of c) sound[side].push(v); });
    const tone = (id: string, side: number, from: number, count: number, hz: number): void => {
      const got = frequency(Int32Array.from(sound[side].slice(from, from + count)), 44100);
      const ok = Math.abs(got.hz - hz) < 1.5 && got.span > 4000;
      result.items.push({ id, passed: Number(ok), total: 1, failures: ok ? [] : [`${got.hz.toFixed(2)} Hz, ${got.span} high`] });
    };
    tone(`the tone on the left, ${LOW} Hz`, 0, 3 * 44100, 44100, LOW);
    // The first note begins with the sound on the right.
    const first = sound[1].findIndex((v) => Math.abs(v) > 500);
    NOTES.slice(0, 8).forEach((note, i) => tone(`note ${i + 1} on the right, ${hertz(note).toFixed(1)} Hz`, 1, first + i * NOTE + 200, NOTE / 2 - 700, hertz(note)));
    return result;
  },
};
