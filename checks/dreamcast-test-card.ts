// UGM's test card for the Dreamcast (machines/dreamcast), under UGM's licence: a disc whose program this file assembles, which Play
// serves. Each part of the console has a share: the main processor turns and lights two cubes and a floor by its instructions for
// matrices and vectors, and sends them through its store queues to the tile accelerator; the graphics chip draws them with textures in
// perspective, the second cube see-through; the sound processor plays a tune on the sound chip by its timer; the system chip asks the
// controller, whose directions or stick move the cubes and whose buttons A and B turn all faster and back; and the disc drive reads the
// program.
//
// The check runs the card on the WebAssembly tier, and judges:
// - the picture at the card's step FRAME, where the check has it stay: at each of a row of places, whose colours this file works out by
//   itself, by a drawing of its own of the cubes' sides, the floor and the sky, the colour is the expected one within NEAR in each part;
//   once as the picture is and once with the cubes moved as far as the controller moves them;
// - the sound: a tone of 220 Hz on the left, and on the right the tune's first eight notes, each within 1.5 Hz.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { assembleArm } from './arm-asm.ts';
import { AsmSh2 } from './asmsh2.ts';
import { discImage } from './compact-discs.ts';
import { dreamcastDisc } from './dreamcast-disc.ts';
import { DREAMCAST_FILES, fontsArchive } from './dreamcast-flycast.ts';
import { START } from './dreamcast-programs.ts';
import { startRom } from './dreamcast-start-rom.ts';
import { frequency } from './genesis-test-card.ts';
import { FONT, glyph } from './neo-geo-test-card.ts';

const STEPS = 256; // after which everything is where it was
export const FRAME = 100;
const range = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
const bits = new DataView(new ArrayBuffer(4));
const real = (v: number): number => { bits.setFloat32(0, v); return bits.getUint32(0); };
type Point = [x: number, y: number, z: number];

// ----- where things are -----

const PICTURE = 0xa05f8000; // the graphics chip's registers
const SYSTEM = 0xa05f6900; // which events came
const MAPLE = 0xa05f6c00;
const VIDEO = 0xa5000000; // the picture's memory in a row
const TEXTURES = 0xa4700000; // and as textures lie in it
const [TILES, LISTS, SHAPES] = [0x180000, 0x100000, 0x000100]; // in it: the tiles, the lists of each, and the shapes
const FRAMES = [0x200000, 0x2a0000];
const SOUND = 0xa0800000;
const ASKED = 0xac300000; // the question to the controller, and its answer
export const STATE = 0xac300100; // the step; how far the cubes are moved, across and down, as real numbers and as whole ones

// ----- the shapes -----

const angle = (step: number): number => (2 * Math.PI * step) / STEPS;
const [LENS, MIDDLE, HIGH] = [520, 320, 240];
const LIGHT: Point = [-0.5, 0.6, -0.62];
// How a cube is turned at a step, and where it is.
function placed(cube: number, step: number): { turn: (p: Point) => Point; at: Point } {
  const [a, b] = [angle(step) * (cube ? -1 : 1), angle(step) * 2 + cube];
  const turn = ([x, y, z]: Point): Point => {
    const [x1, z1] = [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)];
    return [x1, y * Math.cos(b) - z1 * Math.sin(b), z1 * Math.cos(b) + y * Math.sin(b)];
  };
  const side = cube ? 1 : -1;
  return { turn, at: [1.9 * side * Math.cos(angle(step) + 0.4), 0.5, 8 - 1.9 * side * Math.sin(angle(step) + 0.4)] };
}
// The matrix that takes a cube's corners to the picture (its columns one after another), and the light as the cube sees it, with what
// lights every side.
function seen(cube: number, step: number): number[] {
  const { turn, at } = placed(cube, step);
  const column = ([x, y, z]: Point, w: number): number[] => [LENS * x + MIDDLE * z, -LENS * y + HIGH * z, 0, z + w * 0];
  const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Point[]).map(turn);
  return [...axes.flatMap((p) => column(p, 0)), ...column(at, 1), ...axes.map((p) => 0.38 * p.reduce((s, v, i) => s + v * LIGHT[i], 0)), 0.6];
}
const CORNERS = range(8, (k): Point => [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1]);
const SIDES: [Point, number[]][] = [[[0, 0, -1], [0, 1, 2, 3]], [[0, 0, 1], [5, 4, 7, 6]], [[-1, 0, 0], [4, 0, 6, 2]], [[1, 0, 0], [1, 5, 3, 7]], [[0, -1, 0], [4, 5, 0, 1]], [[0, 1, 0], [2, 3, 6, 7]]];
const cube = (): number[] => SIDES.flatMap(([out, corners]) => [...out, 1, ...corners.flatMap((c, i) => [...CORNERS[c], 1, i & 1, 1 - (i >> 1)])]);
// The floor turns under them: its corners stay, and the places in its texture turn.
const FLOOR: Point[] = [[-60, -1.6, 60], [60, -1.6, 60], [-6, -1.6, 2], [6, -1.6, 2]];
function floorAt(step: number, x: number, z: number): [number, number] {
  const [c, s] = [Math.cos(angle(step)), Math.sin(angle(step))];
  return [(x * c - (z - 7) * s) / 4, (x * s + (z - 7) * c) / 4];
}
const floor = (step: number): number[] => [0, 0, 0, 1, ...FLOOR.flatMap(([x, y, z]) => [x, y, z, 1, ...floorAt(step, x, z)])];
const STILL = [LENS, 0, 0, 0, 0, -LENS, 0, 0, MIDDLE, HIGH, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1];

// ----- the textures -----

const LETTERS: Record<string, string> = { ...FONT, F: '_PP^PPP', L: 'PPPPPP_', P: '^QQ^PPP' };
const letter = (c: string, x: number, y: number): boolean => x >= 0 && x < 5 && y >= 0 && y < 7 && !!LETTERS[c] && glyph(LETTERS[c])[y][x] === 1;
const grey = (v: number): number => (v << 11) | (v << 6) | v; // 565
const sideDot = (x: number, y: number): number =>
  (Math.min(x, y, 31 - x, 31 - y) < 2 || letter('UGM'[Math.floor((x - 7) / 6)], (x - 7) % 6, Math.floor((y - 9) / 2)) ? 31 : 20 + ((x ^ y) & 4));
const floorDot = (x: number, y: number): number => ((x ^ y) & 16 ? 29 : 17) + ((x ^ y) & 1);
// The dots of a square texture in the chip's own order, in which a dot's place has the bits of `y` and `x` in turn.
const spread = (v: number): number => range(5, (i) => ((v >> i) & 1) << (2 * i)).reduce((a, b) => a | b);
const turned = (dot: (x: number, y: number) => number): number[] => {
  const out = Array<number>(1024).fill(0);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) out[(spread(x) << 1) | spread(y)] = grey(dot(x, y));
  return out;
};
const TEXT = ['UGM TEST CARD   SEGA DREAMCAST', 'PAD MOVES   A FASTER   B BACK'];
const words = (): number[] => range(32, (y) => range(256, (x) => {
  const line = TEXT[y >> 4];
  const at = x - ((256 - line.length * 8) >> 1);
  return at >= 0 && letter(line[at >> 3] ?? ' ', (at & 7) - 1, (y & 15) - 4) ? 0xfffc : 0x4013;
})).flat();

// ----- what the tile accelerator is given: rows of 8 words -----

const TEXTURED = 8;
const FACED = 0x20; // the corners have a brightness, and the head the colour
const head = (list: number, kind: number, deep: number, shade: number, texture: number, face: number[] = [0, 0, 0, 0]): number[] =>
  [0x80800000 | (list << 24) | kind | 2, deep, shade, texture, ...(kind & FACED ? face.map(real) : [0, 0, 0, 0])];
const corner = (last: boolean, x: number, y: number, z: number, u: number, v: number, colour: number): number[] => [last ? 0xf0000000 : 0xe0000000, real(x), real(y), real(z), real(u), real(v), colour, 0];
const LATER = 0xc0000000; // drawn where it is as near as what is there, or nearer
const FRONT = 3 << 27; // only the sides that face the person
const [SOLID, GLASS] = [0x20800000, 0x94900000]; // without mist; the second mixed by alpha
const SMOOTH = 1 << 13;
const BRIGHT = 3 << 6; // the texture's colour by the corners'
const texture = (at: number, form: number): number => (((form << 27) | ((TEXTURES + at) >>> 3 & 0x1fffff)) >>> 0);
const [SIDE_AT, FLOOR_AT, WORDS_AT] = [0, 0x1000, 0x2000];
const RED = [1, 1, 0.55, 0.35];
const BLUE = [0.6, 0.4, 0.7, 1];
const GROUND = [1, 0.85, 0.95, 0.8];
const HEADS = {
  floor: head(0, TEXTURED | FACED, LATER, SOLID | SMOOTH | BRIGHT | (2 << 3) | 2, texture(FLOOR_AT, 1), GROUND),
  red: head(0, TEXTURED | FACED, LATER | FRONT, SOLID | BRIGHT | (2 << 3) | 2, texture(SIDE_AT, 1), RED),
  blue: head(2, TEXTURED | FACED, LATER | FRONT, GLASS | BRIGHT | (2 << 3) | 2, texture(SIDE_AT, 1), BLUE),
};
const [HORIZON, TOP, LOW_SKY] = [HIGH - 1, 0xff102040, 0xffb0c8e8];
const SKY = [head(0, 0, LATER, SOLID, 0), ...[[0, 0], [640, 0], [0, HORIZON + 24], [640, HORIZON + 24]].map(([x, y], i) => corner(i === 3, x, y, 0.001, 0, 0, i < 2 ? TOP : LOW_SKY))].flat();
const LINES = [0, 1].flatMap((line) => {
  const y = line ? 432 : 16;
  return [head(2, TEXTURED, LATER, GLASS | BRIGHT | (5 << 3) | 2, (texture(WORDS_AT, 2) | (1 << 26)) >>> 0),
    ...range(4, (i) => corner(i === 3, i & 1 ? 576 : 64, y + 16 * (i & 2), 10, i & 1, (line + (i >> 1)) / 2, 0xffffffff))].flat();
});

// ----- the tune -----

const NOTES = [0, 4, 7, 12, 11, 7, 4, 2, 5, 9, 12, 17, 14, 9, 5, 2];
const LOW = 220;
const WAVE_SAMPLES = 64;
const hertz = (note: number): number => 440 * 2 ** (note / 12);
// The chip's number for a pitch: how many halvings or doublings, and the rest in 1,024 steps.
function pitch(hz: number): number {
  const ratio = (hz * WAVE_SAMPLES) / 44100;
  const octave = Math.floor(Math.log2(ratio));
  return ((octave & 15) << 11) | Math.round((ratio / 2 ** octave - 1) * 1024);
}
const STEPS_OF_TIMER = 48;
const NOTE = 2 * 128 * STEPS_OF_TIMER; // samples
function soundProgram(): number[] {
  const WAVE_AT = 0x1000;
  // The slots 0 and 1: a wave that goes round, from the place after its last sample, which holds the first one again, to the first. The slot 0
  // begins at once and is on the left, the slot 1 plays the tune and is on the right.
  const slot = (n: number): number[] => [0x200, WAVE_AT, 0, WAVE_SAMPLES, n ? (12 << 6) | 31 : 31, n ? (12 << 5) | 14 : 14, pitch(n ? hertz(NOTES[0]) : LOW), 0, 0, 0xf00 | (n ? 0x0f : 0x1f), 0x0024];
  const code = assembleArm(`
CHIP = $800000
  B start
  .org $40
start: LDR r0, =CHIP
  LDR r1, =slots
  MOV r2, r0
  MOV r3, #2
slot: MOV r4, #11
word: LDR r5, [r1], #4
  STR r5, [r2], #4
  SUBS r4, r4, #1
  BNE word
  ADD r2, r2, #84
  SUBS r3, r3, #1
  BNE slot
  LDR r6, =CHIP+$2800
  MOV r5, #15
  STR r5, [r6]
  LDR r5, =$C200              ; the first begins
  STR r5, [r0]
  LDR r7, =TIMES
  MOV r8, #0                  ; half notes that have gone
  MOV r9, #$40
next: STR r7, [r6, #$90]
  STR r9, [r6, #$A4]
  TST r8, #1
  BNE ends
  AND r1, r8, #30
  LDR r2, =tune
  ADD r2, r2, r1, LSL #1
  LDR r2, [r2]
  STR r2, [r0, #$98]
  LDR r5, =$C200
  B key
ends: LDR r5, =$8200          ; between two notes the slot is let go
key: STR r5, [r0, #$80]
  ADD r8, r8, #1
  ; The timer counts 128 samples at a time, and comes twice in each note.
wait: LDR r5, [r6, #$A0]
  TST r5, #$40
  BEQ wait
  B next
TIMES = $700+256-${STEPS_OF_TIMER}
  .pool
slots: .word ${[...slot(0), ...slot(1)].join(', ')}
tune: .word ${NOTES.map((n) => pitch(hertz(n))).join(', ')}
  .org ${WAVE_AT}
  .half ${range(WAVE_SAMPLES + 1, (i) => Math.round(9000 * (Math.sin((2 * Math.PI * i) / WAVE_SAMPLES) + 0.3 * Math.sin((6 * Math.PI * i) / WAVE_SAMPLES))) & 0xffff).join(', ')}
`, 0, WAVE_AT + 2 * WAVE_SAMPLES + 4);
  return [...new Uint32Array(code.buffer, code.byteOffset, code.length / 4)];
}

// ----- the program -----

// The instructions of the SH-4 that the SH-2 lacks: of two of its registers for real numbers, or of one and a register or none.
const REAL = { add: 0xf000, sub: 0xf001, mul: 0xf002, div: 0xf003, mov: 0xf00c, loadPost: 0xf009, load: 0xf008, storePre: 0xf00b, store: 0xf00a } as const;

export function cardProgram(last = 0): Uint8Array {
  const a = new AsmSh2(START, true);
  const f = (name: keyof typeof REAL, m: number, n: number): AsmSh2 => a.dcw(REAL[name] | (n << 8) | (m << 4));
  const one = (n: number): AsmSh2 => a.dcw(0xf09d | (n << 8));
  const whole = (r: number, n: number): AsmSh2 => a.dcw(0x405a | (r << 8), 0xf02d | (n << 8)); // LDS Rm,FPUL; FLOAT FPUL,FRn
  const queued = (): AsmSh2 => a.dcw(0x0c83).addi(32, 12); // PREF @R12
  const put = (at: number, v: number | string): AsmSh2 => a.set(at, 1).set(v, 0).store('l', 0, 1);
  const wait = (at: number, mask: number, name: string, set = true): void => { a.set(at, 1).set(mask, 2).label(name).load('l', 1, 0).two('tst', 2, 0).b(set ? 'bt' : 'bf', name); };
  let pools = 0;
  const pool = (): void => { a.b('bra', `on${++pools}`).op('nop').pool().label(`on${pools}`); };
  const call = (name: string): AsmSh2 => a.set(name, 0).one('jsr', 0).op('nop');

  a.set(0x8c00f000, 15).set(0x40001, 0).dcw(0x406a); // LDS R0,FPSCR: small numbers count as 0
  put(0xff000038, 0x10).set(0xff00003c, 1).store('l', 0, 1); // the store queues go to the accelerator
  a.set(0xe0000000, 12);
  a.set(STATE, 14).movi(0, 0);
  for (let i = 0; i < 5; i++) a.storeAt('l', 4 * i, 14);
  // What stands still goes to the picture's memory: rows of an address, how many halves of words, and where they are.
  a.set('rows', 8);
  a.label('row').loadPost('l', 8, 1).two('tst', 1, 1).b('bt', 'copied').loadPost('l', 8, 2).loadPost('l', 8, 3);
  a.label('half').loadPost('w', 3, 0).store('w', 0, 1).one('dt', 2).b('bfs', 'half').addi(2, 1).b('bra', 'row').op('nop').label('copied');
  pool();
  // The sound processor's program.
  put(0xa0702c00, 1);
  a.set('sound', 3).set(SOUND, 1).set(soundProgram().length, 2).label('note').loadPost('l', 3, 0).store('l', 0, 1).one('dt', 2).b('bfs', 'note').addi(4, 1);
  put(0xa0702c00, 0);
  pool();
  a.set('registers', 8).set(REGISTERS.length, 2).set(PICTURE, 3);
  a.label('register').loadPost('l', 8, 1).loadPost('l', 8, 0).two('add', 3, 1).one('dt', 2).b('bfs', 'register').store('l', 0, 1);
  // A television's picture comes in two halves, each with every second line.
  a.set(PICTURE + 0xd0, 1).load('l', 1, 0).byte('tst', 0x10).b('bf', 'halves');
  put(PICTURE + 0x5c, 479 << 10 | 319 | 1 << 20);
  put(PICTURE + 0x44, 0x800005);
  a.b('bra', 'shows').op('nop').label('halves');
  put(PICTURE + 0x5c, 239 << 10 | 319 | 321 << 20);
  put(PICTURE + 0x44, 5);
  a.label('shows');
  pool();
  // The controller's question.
  a.set(ASKED, 1);
  [0x80000001, (ASKED & 0x1fffffff) + 32, 0x01002009, 0x01000000].forEach((v, i) => a.set(v, 0).storeAt('l', 4 * i, 1));
  put(MAPLE + 0x8c, 0x6155404f);
  put(MAPLE + 0x80, 0xc3500000);
  put(MAPLE + 0x04, ASKED & 0x1fffffff);
  put(MAPLE + 0x10, 0);
  put(MAPLE + 0x14, 1);
  a.movi(0, 13);
  pool();

  // ----- each picture -----
  a.label('picture').load('l', 14, 10);
  put(SYSTEM, 0xffffffff);
  put(MAPLE + 0x18, 1);
  a.set(PICTURE + 0x144, 1).set(0x80000000, 0).store('l', 0, 1).load('l', 1, 0);
  pool();
  a.set('sky', 4).movi(SKY.length / 8, 5); call('send');
  a.set('no_way', 0).two('mov', 0, 9);
  const shape = (matrices: string | null, header: string, count: number, table: string, length = 0): void => {
    if (matrices) a.set(80, 0).two('mull', 0, 10).one('stsMacl', 4).set(matrices, 0).two('add', 0, 4);
    else a.set('still', 4);
    a.set(header, 5).movi(count, 6);
    if (length) a.set(length, 0).two('mull', 0, 10).one('stsMacl', 7).set(table, 0).two('add', 0, 7);
    else a.set(table, 7);
    call('draw');
  };
  shape(null, 'floor_head', 1, 'floors', 112);
  a.set(STATE + 4, 9);
  shape('red_ways', 'red', 6, 'cube');
  a.set('end', 4).movi(1, 5); call('send');
  pool();
  shape('blue_ways', 'blue', 6, 'cube');
  a.set('lines', 4).movi(LINES.length / 8, 5); call('send');
  a.set('end', 4).movi(1, 5); call('send');
  wait(SYSTEM, 1 << 9, 'taken');
  pool();
  // R13: which of the two pictures is drawn.
  a.set('frames', 1).two('mov', 13, 0).one('shll2', 0).loadIndex('l', 1, 11);
  a.set(PICTURE + 0x60, 1).store('l', 11, 1).set(PICTURE + 0x14, 1).set(0xffffffff, 0).store('l', 0, 1);
  wait(SYSTEM, 4, 'drawn');
  put(SYSTEM, 8);
  wait(SYSTEM, 8, 'shown');
  a.set(PICTURE + 0x50, 1).store('l', 11, 1).set(1280, 0).two('add', 0, 11).storeAt('l', 4, 1, 11).movi(1, 0).two('xor', 0, 13);
  pool();

  // The controller: a bit of the third word is 0 where a button is held; the fourth has the stick's places.
  wait(MAPLE + 0x18, 1, 'asked', false);
  a.movi(1, 5).set(ASKED + 32, 1).load('l', 1, 0).two('extub', 0, 0).byte('cmpeq', 8).far('bf', 'unheld').loadAt('l', 8, 1, 2).two('not', 2, 2).loadAt('l', 12, 1, 3);
  // Along a line: the stick from the middle, then the two directions.
  const along = (offset: number, less: number, more: number, most: number): void => {
    a.two('extub', 3, 4).set(-128, 0).two('add', 0, 4).one('shar', 4).one('shar', 4).one('shar', 4).one('shar', 4).one('shar', 4).one('shlr8', 3);
    [[less, -4], [more, 4]].forEach(([bit, by]) => a.two('mov', 2, 0).byte('tst', 1 << bit).b('bt', `not${bit}`).addi(by, 4).label(`not${bit}`));
    a.two('add', 4, 4).loadAt('l', offset + 12, 14, 0).two('add', 0, 4);
    [[-most, 'cmpge'], [most, 'cmpge']].forEach(([v, name], i) => {
      a.set(v as number, 0).two(name as 'cmpge', i ? 4 : 0, i ? 0 : 4).b('bt', `in${offset}${i}`).two('mov', 0, 4).label(`in${offset}${i}`);
    });
    a.storeAt('l', offset + 12, 14, 4);
    whole(4, 0).two('mov', 14, 1).addi(offset + 4, 1);
    f('store', 0, 1);
    pool();
  };
  a.movi(1, 5).two('mov', 2, 0).byte('tst', 4).b('bt', 'not_a').movi(3, 5).label('not_a').two('mov', 2, 0).byte('tst', 2).b('bt', 'not_b').movi(-1, 5).label('not_b');
  along(0, 6, 7, 160);
  along(4, 4, 5, 40);
  a.label('unheld');
  a.set(last, 0).two('cmpeq', 0, 10).b('bf', 'goes_on').two('tst', 0, 0).b('bt', 'goes_on').movi(0, 5).label('goes_on');
  a.two('add', 5, 10).two('extub', 10, 10).store('l', 10, 14).set('picture', 0).one('jmp', 0).op('nop').pool();

  // R5 rows of 8 words from R4 on go to the accelerator.
  a.label('send').movi(8, 1).two('mov', 12, 2).label('send1').loadPost('l', 4, 0).store('l', 0, 2).one('dt', 1).b('bfs', 'send1').addi(4, 2);
  queued().one('dt', 5).b('bf', 'send').op('rts').op('nop');

  // R6 shapes of four corners from R7 on, by the matrix and the light at R4, with the head at R5, moved by the two numbers at R9.
  a.label('draw');
  for (let i = 0; i < 16; i++) f('loadPost', 4, i);
  a.dcw(0xfbfd); // FRCHG: they are the matrix
  for (let i = 8; i < 12; i++) f('loadPost', 4, i);
  a.two('mov', 9, 1);
  f('loadPost', 1, 12);
  f('load', 1, 13);
  a.label('side').two('mov', 5, 3).two('mov', 12, 2).movi(8, 1).label('head').loadPost('l', 3, 0).store('l', 0, 2).one('dt', 1).b('bfs', 'head').addi(4, 2);
  queued();
  for (let i = 0; i < 4; i++) f('loadPost', 7, i);
  a.dcw(0xf2ed); // FIPR FV8,FV0: how the light falls on the side
  f('mov', 3, 14);
  a.movi(4, 3).set(0xe0000000, 2);
  a.label('corner');
  for (let i = 0; i < 4; i++) f('loadPost', 7, i);
  a.dcw(0xf1fd); // FTRV XMTRX,FV0
  one(4);
  f('div', 3, 4);
  f('mul', 4, 0);
  f('mul', 4, 1);
  f('add', 12, 0);
  f('add', 13, 1);
  f('loadPost', 7, 5);
  f('loadPost', 7, 6);
  a.two('mov', 12, 1).addi(32, 1).movi(0, 0).storePre('l', 0, 1);
  for (const r of [14, 6, 5, 4, 1, 0]) f('storePre', r, 1);
  a.movi(1, 0).two('cmpeq', 0, 3).b('bf', 'more').set(0xf0000000, 2).label('more').storePre('l', 2, 1);
  queued().one('dt', 3).b('bf', 'corner').one('dt', 6).b('bf', 'side').op('rts').op('nop').pool();

  // ----- the tables -----
  if (a.here % 4) a.op('nop');
  const rows: [string, number, number[]][] = [
    ['side_dots', TEXTURES + SIDE_AT, turned(sideDot)], ['floor_dots', TEXTURES + FLOOR_AT, turned(floorDot)], ['words', TEXTURES + WORDS_AT, words()],
    ['tiles', VIDEO + TILES, tiles().flatMap((v) => [v & 0xffff, v >>> 16])],
    // What is where nothing else is: a black plane.
    ['ground', VIDEO, [0, 0, 0, 0, ...range(3, (i) => [real(i & 1 ? 640 : 0), real(i >> 1 ? 480 : 0), real(0.0001), 0xff000000]).flat()].flatMap((v) => [v & 0xffff, v >>> 16])],
  ];
  a.label('rows');
  for (const [name, to, data] of rows) a.dcl(to, data.length, name);
  a.dcl(0).label('registers').dcl(...REGISTERS.flat()).label('frames').dcl(...FRAMES);
  a.label('sky').dcl(...SKY).label('lines').dcl(...LINES).label('end').dcl(...Array<number>(8).fill(0));
  a.label('floor_head').dcl(...HEADS.floor).label('red').dcl(...HEADS.red).label('blue').dcl(...HEADS.blue);
  a.label('no_way').dcl(0, 0).label('still').dcl(...STILL.map(real)).label('cube').dcl(...cube().map(real));
  a.label('sound').dcl(...soundProgram());
  a.label('red_ways').dcl(...range(STEPS, (s) => seen(0, s)).flat().map(real)).label('blue_ways').dcl(...range(STEPS, (s) => seen(1, s)).flat().map(real));
  a.label('floors').dcl(...range(STEPS, floor).flat().map(real));
  for (const [name, , data] of rows) a.label(name).dcw(...data);
  return a.bytes();
}
// For each tile where its lists are: the solid shapes' and the see-through ones', 64 bytes of each.
const EMPTY = 0x80000000;
const tiles = (): number[] => range(300, (i) => [((i === 299 ? 0x80000000 : 0) | (Math.floor(i / 20) << 8) | ((i % 20) << 2)) >>> 0, LISTS + 64 * i, EMPTY, LISTS + 64 * 300 + 64 * i, EMPTY]).flat();
const REGISTERS: [number, number][] = [
  [0x08, 0], [0x20, 0], [0x2c, TILES], [0x48, 1], [0x4c, 160], [0x50, FRAMES[1]], [0x54, FRAMES[1] + 1280], [0x68, 639 << 16], [0x6c, 479 << 16], [0x74, 0], [0x78, real(0.0001)], [0x7c, 0x0027df],
  [0x80, 7], [0x88, real(0.0001)], [0x8c, 1 << 24], [0x98, 0x402000], [0xe4, 0], [0xf4, 0x400], [0x40, 0],
  [0x124, LISTS], [0x128, SHAPES], [0x12c, LISTS + 0x20000], [0x130, LISTS], [0x13c, (14 << 16) | 19], [0x140, 0x202], [0x164, LISTS + 64 * 600],
];

export const testCard = (last = 0): Uint8Array => discImage({ sheet: 'disc.gdi', files: dreamcastDisc('UGM TEST CARD', [{ name: '1ST_READ.BIN', data: cardProgram(last) }]) });

// ----- the check -----

const SECONDS = 5; // in which the card has come to its step FRAME and stays
const NEAR = 16; // the picture has 32 steps of red and of blue, 8 apart, and the chip rounds down at each of its multiplications
const HELD = [0, 1 << 6 | 1 << 4]; // the controller's buttons: none; right and down
const MOVED = [[0, 0], [160, 40]];
const mixed = (a: number[], b: number[], part: number): number[] => a.map((v, i) => v * part + b[i] * (1 - part));
const dotOf = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: number[], b: number[]): number[] => a.map((v, i) => v - b[i]);
const rgb = (c: number): number[] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

// How near the ray through a place of the picture meets a cube's front, and the colour there.
function sideAt(which: number, step: number, face: number[], x: number, y: number): { deep: number; colour: number[] } | null {
  const { turn, at } = placed(which, step);
  const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Point[]).map(turn);
  const inside = (p: number[]): number[] => axes.map((a) => dotOf(a, p)); // as the cube sees a direction
  const [from, way] = [inside(at.map((v) => -v)), inside([(x - MIDDLE) / LENS, (HIGH - y) / LENS, 1])];
  for (const [out, corners] of SIDES) {
    const k = out.findIndex((v) => v !== 0);
    if (dotOf(out, way) >= 0) continue;
    const deep = (out[k] - from[k]) / way[k];
    const p = from.map((v, i) => v + way[i] * deep);
    const [origin, across, up] = [CORNERS[corners[0]], CORNERS[corners[1]], CORNERS[corners[2]]];
    const [u, v] = [dotOf(minus(p, origin), minus(across, origin)) / 4, 1 - dotOf(minus(p, origin), minus(up, origin)) / 4];
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
    const light = Math.min(1, Math.max(0, 0.6 + 0.38 * dotOf(turn(out), LIGHT)));
    const shade = sideDot(Math.floor(u * 32), Math.floor(v * 32)) / 31;
    return { deep, colour: face.slice(1).map((c) => 255 * c * light * shade) };
  }
  return null;
}
export function colourAt(step: number, [right, down]: number[], x: number, y: number): number[] {
  let [colour, deep] = [mixed(rgb(LOW_SKY), rgb(TOP), Math.min(1, y / (HORIZON + 24))), Infinity];
  if (y > HIGH) {
    const z = (1.6 * LENS) / (y - HIGH);
    const across = ((x - MIDDLE) * z) / LENS;
    if (z >= 2 && z <= 60 && Math.abs(across) <= 6 + (54 * (z - 2)) / 58) {
      const [u, v] = floorAt(step, across, z).map((c) => (((c % 1) + 1) % 1) * 32 - 0.5);
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const dot = (a: number, b: number): number => floorDot((i + a) & 31, (j + b) & 31) / 31;
      const row = (b: number): number => dot(0, b) + (dot(1, b) - dot(0, b)) * (u - i);
      deep = z;
      colour = GROUND.slice(1).map((c) => 255 * c * (row(0) + (row(1) - row(0)) * (v - j)));
    }
  }
  const [red, blue] = [RED, BLUE].map((face, i) => sideAt(i, step, face, x - right, y - down));
  if (red && red.deep < deep) [colour, deep] = [red.colour, red.deep];
  return blue && blue.deep < deep ? mixed(blue.colour, colour, BLUE[0]) : colour;
}

const PLACES = range(37, (j) => range(63, (i) => [8 + 10 * i, 60 + 10 * j])).flat(); // between the two lines of text

export const dreamcastTestCard: Check = {
  id: 'dreamcast-test-card',
  machine: 'dreamcast',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(DREAMCAST_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'dreamcast');
    const items: CheckResult['items'] = [];
    const [bios, disc] = [startRom(await fontsArchive(env)), testCard(FRAME)];
    const sound: number[][] = [[], []];
    HELD.forEach((held, i) => {
      const session = new Session(design, wasm);
      session.load('bios', bios);
      session.load('disc', disc);
      session.setInput('keys_1', BigInt(held));
      for (let s = 0; s < SECONDS; s++) {
        const { audio } = session.run(1000000);
        if (i === 0) for (const { channels } of audio) channels.forEach((c, side) => { for (const v of c) sound[side].push(v); });
      }
      const { width, height, rgba } = session.run(40000).frames.at(-1)!;
      const failures = width === 640 && height === 480 ? [] : [`${width} by ${height} dots`];
      for (const [x, y] of failures.length ? [] : PLACES) {
        // Where a side or a dot of a texture ends within a dot of the place, the colour may be either's or between them.
        const near = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => colourAt(FRAME, MOVED[i], x + 0.5 + a, y + 0.5 + b));
        const got = [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];
        if (got.some((v, k) => v < Math.min(...near.map((c) => c[k])) - NEAR || v > Math.max(...near.map((c) => c[k])) + NEAR)) {
          failures.push(`at ${x}, ${y}: ${got} in the place of ${near[0].map(Math.round)}`);
        }
      }
      items.push({ id: i ? 'the picture after the controller has moved the cubes' : 'the picture: the cubes, the floor and the sky', passed: Number(!failures.length), total: 1, failures });
    });
    const tone = (id: string, side: number, from: number, count: number, hz: number): void => {
      const got = frequency(Int32Array.from(sound[side].slice(from, from + count)), 44100);
      const ok = Math.abs(got.hz - hz) < 1.5 && got.span > 1000;
      items.push({ id, passed: Number(ok), total: 1, failures: ok ? [] : [`${got.hz.toFixed(2)} Hz, ${got.span} high`] });
    };
    tone(`the tone on the left, ${LOW} Hz`, 0, 3 * 44100, 44100, LOW);
    // The first note begins with the sound on the right.
    const first = sound[1].findIndex((v) => Math.abs(v) > 200);
    NOTES.slice(0, 8).forEach((note, i) => tone(`note ${i + 1} on the right, ${hertz(note).toFixed(1)} Hz`, 1, first + i * NOTE + 200, NOTE / 2 - 700, hertz(note)));
    return { check: 'dreamcast-test-card', unit: 'part', items };
  },
};
