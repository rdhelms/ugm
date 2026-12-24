// UGM's test card for the Sega 32X (machines/sega-32x), under UGM's licence: a cartridge that this file assembles
// (checks/asm68k.ts, checks/asmsh2.ts), which Play serves. The two SH-2s draw a floor of tiles that turns and grows, each one
// half of the lines, into the frame buffer that is not shown; over it lie the Genesis's own ball, which the pad's
// directions move, and two lines of its text. A and B turn the floor, and C holds its size. The second SH-2 also plays two
// tones, one on each side, a sample at each interrupt of the sound.
//
// The check runs the card on the WebAssembly tier and judges:
// - the picture after 60 frames, dot for dot: the floor, as this file computes it from the numbers with which the SH-2s
//   say they drew it, under the Genesis's planes and sprite by the 32X's rule, a dot of the Genesis where it has one;
// - the tones, over the 60 frames after: 440 Hz on the left and 660 Hz on the right, within 1 Hz.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { abs, d, imm, ind, post, type Asm68k } from './asm68k.ts';
import type { AsmSh2 } from './asmsh2.ts';
import { command, control, range, register, words } from './genesis-ares.ts';
import { frequency } from './genesis-test-card.ts';
import { FONT, glyph } from './neo-geo-test-card.ts';
import { cartridge, DATA, FILES } from './sega-32x-ares.ts';
import { masterRom, slaveRom, vectors } from './sega-32x-start-rom.ts';

const WIDTH = 320;
const HEIGHT = 224;

// ----- what the cartridge holds -----

const TILE = 128; // the floor repeats after so many dots, each way
// A dot of the floor: 1 to 127 are the colours of one half of its tiles, 128 to 254 those of the other.
const floor = (): Uint8Array => Uint8Array.from({ length: TILE * TILE }, (_, k) => {
  const [x, y] = [k % TILE, k >> 7];
  const far = Math.hypot((x & 31) - 15.5, (y & 31) - 15.5) / 22;
  return 1 + 127 * (((x >> 5) ^ (y >> 5)) & 1) + Math.min(126, Math.floor(126 * far));
});
const rgb5 = (r: number, g: number, b: number): number => [r, g, b].reduce((c, v, k) => c | (Math.round(31 * Math.max(0, Math.min(1, v))) << (5 * k)), 0);
const COLOURS = range(256).map((k) => {
  if (k === 0) return 0;
  const at = ((k - 1) % 127) / 126;
  return k < 128 ? rgb5(0.1 + 0.5 * (1 - at) ** 3, 0.75 - 0.6 * at, 1 - 0.6 * at) : rgb5(1 - 0.35 * at, 0.8 - 0.75 * at, 0.35 * (1 - at) ** 2);
});
const SINES = range(256).map((k) => Math.round(16384 * Math.sin((2 * Math.PI * k) / 256)) & 0xffff); // 16384 is 1

const LETTERS: Record<string, string> = { ...FONT, 2: 'NQABDH_', 3: '_BDBAQN', F: '_PP^PPP', L: 'PPPPPP_', P: '^QQ^PPP', X: 'QQJDJQQ', Z: '_ABDHP_' };
const TEXT = ['UGM TEST CARD  SEGA 32X', 'PAD MOVES   A B TURN   C HOLDS SIZE'];
const ROWS = [1, 26];
const CHARACTERS = Object.keys(LETTERS);
const FIRST_LETTER = 1; // the tile of the first character
const BALL_TILE = 64; // the ball's 16 tiles, by its columns
const BALL_SIZE = 32;
const ball = (x: number, y: number): number => {
  const [dx, dy] = [x - 15.5, y - 15.5];
  return dx * dx + dy * dy > 15.8 * 15.8 ? 0 : Math.min(15, 3 + Math.floor(Math.hypot(dx + 6, dy + 6) / 1.8));
};
// The Genesis's colours (blue in bits 11..9, green 7..5, red 3..1): the backdrop, the text, its ground, and the ball's.
const GENESIS = [0, 0xeee, 0x200, ...range(13).map((k) => { const v = Math.max(1, 7 - Math.floor(k / 2)); return (Math.max(0, v - 2) << 9) | (Math.max(0, v - 1) << 5) | (Math.min(7, v + 1) << 1); })];
const tileOf = (dot: (x: number, y: number) => number): number[] => range(8).flatMap((y) => [0, 4].map((x) => range(4).reduce((w, k) => (w << 4) | dot(x + k, y), 0)));
const TILES = [
  ...range(BALL_TILE).flatMap((t) => { const c = CHARACTERS[t - FIRST_LETTER]; return tileOf(c ? (x, y) => glyph(LETTERS[c])[y][x] : () => 0); }),
  ...range(16).flatMap((t) => tileOf((x, y) => ball((t >> 2) * 8 + x, (t & 3) * 8 + y))),
];
const LINES = TEXT.map((t) => [...t.padStart(20 + (t.length >> 1)).padEnd(40)].map((c) => FIRST_LETTER + CHARACTERS.indexOf(c)));

const AT = { floor: DATA, colours: DATA + 0x4000, sines: DATA + 0x4200, genesis: DATA + 0x4400, tiles: DATA + 0x4420, lines: DATA + 0x5000 };

// ----- the Genesis's program -----

const PLANE = 0xc000;
const SPRITES = 0xd800;
const START = [144, 96];

function genesis(a: Asm68k): void {
  for (const [r, v] of [[0, 4], [2, 0x30], [3, 0x3c], [4, 7], [5, 0x6c], [7, 0], [10, 0xff], [11, 0], [13, 0x3f], [16, 1], [17, 0], [18, 0]]) control(a, register(r, v));
  a.move('l', imm(command(1, 0)), ind(2)).move('w', imm(0x7fff), d(7)).label('clear').move('w', imm(0), ind(3)).db('f', 7, 'clear');
  a.move('l', imm(command(5, 0)), ind(2)).move('l', imm(0), ind(3));
  const copy = (name: string, from: number, code: number, to: number, count: number): void => {
    a.move('l', imm(command(code, to)), ind(2)).lea(abs(0x880000 + from), 0).move('w', imm(count - 1), d(7)).label(name).move('w', post(0), ind(3)).db('f', 7, name);
  };
  copy('colours', AT.genesis, 3, 0, 16);
  copy('tiles', AT.tiles, 1, 0, TILES.length);
  LINES.forEach((line, k) => copy(`line${k}`, AT.lines + 80 * k, 1, PLANE + 128 * ROWS[k], line.length));
  a.move('b', imm(0x40), abs(0xa10009)).move('b', imm(0x40), abs(0xa10003));
  a.move('w', imm(0x8003), abs(0xa15100)).move('l', imm(0), abs(0xa15128)).move('l', imm(0), abs(0xa15120)).move('l', imm(0), abs(0xa15124));
  control(a, register(1, 0x44));
  // d2, d3 the ball's place; each vertical blanking the ball moves and the pad goes to the SH-2s.
  a.move('w', imm(START[0]), d(2)).move('w', imm(START[1]), d(3));
  a.label('shown').move('w', ind(2), d(0)).btst(3, d(0)).b('ne', 'shown');
  a.label('blank').move('w', ind(2), d(0)).btst(3, d(0)).b('eq', 'blank');
  a.move('l', imm(command(1, SPRITES)), ind(2));
  a.move('w', d(3), d(0)).addi('w', 128, d(0)).move('w', d(0), ind(3)).move('w', imm(0x0f00), ind(3)).move('w', imm(0x8000 | BALL_TILE), ind(3));
  a.move('w', d(2), d(0)).addi('w', 128, d(0)).move('w', d(0), ind(3));
  a.move('b', abs(0xa10003), d(4)).move('w', d(4), abs(0xa15128)); // bits 5..0: C, B, right, left, down and up, 0 while held
  a.move('b', imm(0), abs(0xa10003)).nop().nop().move('b', abs(0xa10003), d(5)).move('w', d(5), abs(0xa1512a)).move('b', imm(0x40), abs(0xa10003)); // bit 4: A
  for (const [bit, n, by, end] of [[0, 3, -2, 0], [1, 3, 2, HEIGHT - BALL_SIZE], [2, 2, -2, 0], [3, 2, 2, WIDTH - BALL_SIZE]]) {
    a.btst(bit, d(4)).b('ne', `not${bit}`).cmpi('w', end, d(n)).b('eq', `not${bit}`);
    if (by < 0) a.subq('w', -by, d(n)); else a.addq('w', by, d(n));
    a.label(`not${bit}`);
  }
  a.b('ra', 'shown');
}

// ----- the SH-2s' -----

const RAM = { floor: 0x06010000, sines: 0x06014000, phase: 0x06014200 };
const SHARED = 0x26020000; // past the cache: 0 the number of the frame to draw, 4 the one that the second SH-2 has drawn, 8 du, 12 dv, 16 u and 20 v of the first dot
export const DRAWN = 0x100; // from there: these four for the buffer 0, and at 0x110 for 1
const HALF = HEIGHT / 2;
const LINE_TABLE = 0x100; // the first line's word

// Draws HALF lines from r9 on, the floor's place at the first dot in r14 (across) and r13 (down), its step in r6 and r7: a
// place is a number of 32 bits of which the highest 7 are the floor's dot.
const drawHalf = (s: AsmSh2, name: string): void => {
  s.set(RAM.floor, 8).set(0x3f80, 10).set(HALF, 12);
  s.label(`${name}line`).two('mov', 14, 4).two('mov', 13, 5).set(WIDTH / 2, 11);
  s.label(`${name}dots`);
  for (const to of [2, 3]) {
    s.two('mov', 5, 0).one('shlr16', 0).one('shlr2', 0).two('and', 10, 0).two('mov', 4, 1).one('shlr16', 1).one('shlr8', 1).one('shlr', 1).two('or', 1, 0);
    s.loadIndex('b', 8, to).two('add', 6, 4).two('add', 7, 5);
  }
  s.two('extub', 3, 3).one('shll8', 2).two('or', 3, 2).store('w', 2, 9).one('dt', 11).b('bfs', `${name}dots`).addi(2, 9);
  s.two('sub', 7, 14).two('add', 6, 13).one('dt', 12).b('bf', `${name}line`);
};
const cacheOn = (s: AsmSh2): void => { s.set(0xfffffe92, 1).movi(0x10, 0).store('b', 0, 1).movi(1, 0).store('b', 0, 1); };
const copy = (s: AsmSh2, name: string, from: number, to: number, longs: number): void => {
  s.set(0x02000000 + from, 1).set(to, 2).set(longs, 3).label(name).loadPost('l', 1, 0).store('l', 0, 2).one('dt', 3).b('bfs', name).addi(4, 2);
};
// The first dot of a half and the step, out of the shared numbers.
const take = (s: AsmSh2): void => { s.set(SHARED, 1).loadAt('l', 8, 1, 6).loadAt('l', 12, 1, 7).loadAt('l', 16, 1, 14).loadAt('l', 20, 1, 13); };

function first(s: AsmSh2): void {
  cacheOn(s);
  s.set(0x20004000, 1).set(0x8000, 0).store('w', 0, 1); // the picture is the SH-2s'
  copy(s, 'floor', AT.floor, RAM.floor, (TILE * TILE) / 4);
  copy(s, 'colour', AT.colours, 0x20004200, 128);
  // The lines' places, in both buffers, and the picture of numbers of colours.
  s.movi(0, 5).label('tables').set(0x2000410a, 1).two('mov', 5, 0).store('w', 0, 1).label('chosen').load('w', 1, 0).byte('and', 1).two('cmpeq', 0, 5).b('bf', 'chosen');
  s.set(0x24000000, 1).set(LINE_TABLE, 0).set(HEIGHT, 3).set(WIDTH / 2, 4).label('table').store('w', 0, 1).two('add', 4, 0).one('dt', 3).b('bfs', 'table').addi(2, 1);
  s.addi(1, 5).movi(2, 0).two('cmpeq', 0, 5).b('bf', 'tables');
  s.set(0x20004100, 1).movi(1, 0).store('w', 0, 1).b('bra', 'begin').op('nop').pool();
  // On the stack: 0 the frame, 4 the angle, 8 the size's angle.
  s.label('begin').movi(0, 0).storePre('l', 0, 15).storePre('l', 0, 15).storePre('l', 0, 15);
  s.label('frame');
  // The pad: B turns one way, A the other, else it turns by itself; C holds the size.
  s.loadAt('l', 4, 15, 4).set(1, 5).loadGbr('w', 0x28).byte('tst', 0x10).b('bf', 'no_b').movi(-3, 5).label('no_b');
  s.loadGbr('w', 0x2a).byte('tst', 0x10).b('bf', 'no_a').movi(4, 5).label('no_a').two('add', 5, 4).storeAt('l', 4, 15, 4);
  s.loadAt('l', 8, 15, 5).loadGbr('w', 0x28).byte('tst', 0x20).b('bt', 'held').addi(1, 5).label('held').storeAt('l', 8, 15, 5);
  // The step: the sine and the cosine, 16384 for 1, by the size, 2048 for 1, make a dot, which is 1 << 25.
  s.set(RAM.sines, 8);
  const sine = (of: number, to: number): void => { s.two('extub', of, 0).two('add', 0, 0).loadIndex('w', 8, to); };
  sine(5, 6);
  for (let k = 0; k < 4; k++) s.one('shar', 6);
  s.set(3072, 1).two('add', 1, 6); // and up to 1024 more or less
  s.two('mov', 4, 9).set(64, 1).two('add', 1, 9);
  sine(9, 2); sine(4, 3);
  s.two('mulsw', 2, 6).one('stsMacl', 10).two('mulsw', 3, 6).one('stsMacl', 11); // du, dv
  s.b('bra', 'place').op('nop').pool();
  // The first dot: from the middle of the picture, 160 dots to the left and 112 up.
  s.label('place').set(-160, 0).two('mull', 0, 10).one('stsMacl', 12).two('mull', 0, 11).one('stsMacl', 13).set(HALF, 0).two('mull', 0, 11).one('stsMacl', 1).two('add', 1, 12);
  s.two('mull', 0, 10).one('stsMacl', 1).two('sub', 1, 13);
  s.set(SHARED, 1).storeAt('l', 8, 1, 10).storeAt('l', 12, 1, 11).storeAt('l', 16, 1, 12).storeAt('l', 20, 1, 13);
  s.set(0x2000410a, 2).load('w', 2, 0).byte('and', 1).one('shll2', 0).one('shll2', 0).set(SHARED + DRAWN, 2).two('add', 0, 2);
  s.storeAt('l', 0, 2, 10).storeAt('l', 4, 2, 11).storeAt('l', 8, 2, 12).storeAt('l', 12, 2, 13);
  s.loadAt('l', 0, 15, 0).addi(1, 0).storeAt('l', 0, 15, 0).store('l', 0, 1); // the second SH-2 begins
  take(s);
  s.set(0x24000000 + 2 * LINE_TABLE, 9);
  drawHalf(s, 'a');
  s.b('bra', 'wait').op('nop').pool();
  s.label('wait').loadAt('l', 0, 15, 2).set(SHARED + 4, 1).label('other').load('l', 1, 0).two('cmpeq', 0, 2).b('bf', 'other');
  // The buffer is shown from the next vertical blanking on.
  s.set(0x2000410a, 1).load('w', 1, 0).byte('and', 1).byte('xor', 1).two('mov', 0, 2).store('w', 0, 1);
  s.label('swap').load('w', 1, 0).byte('and', 1).two('cmpeq', 0, 2).b('bf', 'swap').b('bra', 'frame').op('nop').pool();
}

// The sound: 1046 clocks a sample.
const CYCLE = 1046;
const RATE = (3 * 53693175) / 7 / CYCLE;
const NOTES = [440, 660];
const LOUD = 6; // the sine of 16384 goes down by so many bits

function second(s: AsmSh2): void {
  cacheOn(s);
  copy(s, 'sine', AT.sines, RAM.sines, 128);
  s.set(RAM.phase, 1).movi(0, 0).storeAt('l', 0, 1, 0).storeAt('l', 4, 1, 0);
  s.set(0x20004032, 1).set(CYCLE + 1, 0).store('w', 0, 1).set(0x20004030, 1).set(0x105, 0).store('w', 0, 1);
  s.set(0x20004001, 1).movi(1, 0).store('b', 0, 1).movi(0, 0).one('ldcSr', 0);
  s.set(SHARED, 1).movi(0, 0).storeAt('l', 4, 1, 0);
  s.label('again').set(SHARED, 1).label('new').load('l', 1, 0).loadAt('l', 4, 1, 2).two('cmpeq', 0, 2).b('bt', 'new').storePre('l', 0, 15);
  take(s);
  // HALF lines further down.
  s.set(HALF, 0).two('mull', 0, 7).one('stsMacl', 1).two('sub', 1, 14).two('mull', 0, 6).one('stsMacl', 1).two('add', 1, 13);
  s.set(0x24000000 + 2 * LINE_TABLE + HALF * WIDTH, 9);
  drawHalf(s, 'b');
  s.loadPost('l', 15, 0).set(SHARED, 1).storeAt('l', 4, 1, 0).b('bra', 'again').op('nop').pool();
}

function interrupts(s: AsmSh2): void {
  s.label('sample');
  for (const r of [0, 1, 2, 3, 4]) s.storePre('l', r, 15);
  s.set(0x2000401c, 1).store('w', 0, 1).set(RAM.phase, 1).set(RAM.sines, 4);
  NOTES.forEach((hz, k) => {
    s.loadAt('l', 4 * k, 1, 2).set(Math.round((hz / RATE) * 2 ** 32), 0).two('add', 0, 2).storeAt('l', 4 * k, 1, 2);
    s.two('mov', 2, 0).one('shlr16', 0).one('shlr8', 0).two('add', 0, 0).loadIndex('w', 4, 3);
    for (let n = 0; n < LOUD; n++) s.one('shar', 3);
    s.set(CYCLE / 2, 0).two('add', 0, 3).set(0x20004034 + 2 * k, 0).store('w', 3, 0);
  });
  for (const r of [4, 3, 2, 1, 0]) s.loadPost('l', 15, r);
  s.op('rte').op('nop').pool();
}

export const testCard = (): Uint8Array => cartridge({
  genesis, first, second, interrupts,
  handlers: { second: { 67: 'sample' } },
  data: (rom) => {
    rom.set(floor(), AT.floor);
    words(AT.colours, COLOURS, rom);
    words(AT.sines, SINES, rom);
    words(AT.genesis, GENESIS, rom);
    words(AT.tiles, TILES, rom);
    LINES.forEach((line, k) => words(AT.lines + 80 * k, line, rom));
  },
});

// ----- the check -----

const LEVEL = [0, 52, 87, 116, 144, 172, 206, 255]; // of the Genesis's 3 bits (machines/sega315-5313)
const five = (v: number): number => (v << 3) | (v >> 2);

// The picture, from the numbers with which its floor was drawn.
export function testCardPicture([du, dv, u, v]: number[]): Uint32Array {
  const dots = floor();
  return Uint32Array.from({ length: WIDTH * HEIGHT }, (_, k) => {
    const [x, y] = [k % WIDTH, Math.floor(k / WIDTH)];
    const row = ROWS.indexOf(y >> 3);
    const [bx, by] = [x - START[0], y - START[1]];
    const own = bx >= 0 && by >= 0 && bx < BALL_SIZE && by < BALL_SIZE && ball(bx, by) ? ball(bx, by)
      : row >= 0 ? glyph(LETTERS[CHARACTERS[LINES[row][x >> 3] - FIRST_LETTER]])[y & 7][x & 7] : 0;
    if (own) { const c = GENESIS[own]; return (LEVEL[(c >> 1) & 7] << 16) | (LEVEL[(c >> 5) & 7] << 8) | LEVEL[(c >> 9) & 7]; }
    const across = (u + Math.imul(x, du) - Math.imul(y, dv)) >>> 25;
    const down = (v + Math.imul(x, dv) + Math.imul(y, du)) >>> 25;
    const c = COLOURS[dots[down * TILE + across]];
    return (five(c & 31) << 16) | (five((c >> 5) & 31) << 8) | five((c >> 10) & 31);
  });
}

const FRAME = 127840; // ticks in a frame

export const sega32xTestCard: Check = {
  id: 'sega-32x-test-card',
  machine: 'sega-32x',
  async run(env: CheckEnv): Promise<CheckResult> {
    const s = new Session(elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sega_32x'), wasm);
    s.load('cartridge', testCard());
    s.load('vectors', vectors());
    s.load('master_rom', masterRom());
    s.load('slave_rom', slaveRom());
    s.run(FRAME * 59 + FRAME / 2);
    const shown = s.run(FRAME, { untilFrame: true }).frames[0];
    const ram = new Uint32Array(65536);
    s.machine.copyMemory(s.machine.memSlot('unit.sdram'), ram);
    const buffer = Number(s.machine.reg('unit.active')) ^ 1; // the one that is shown
    const numbers = range(4).map((k) => ram[((SHARED & 0x3ffff) + DRAWN) / 4 + 4 * buffer + k] | 0);
    const expected = testCardPicture(numbers);
    let wrong = shown?.width === WIDTH && shown.height === HEIGHT ? 0 : expected.length;
    if (!wrong) for (let k = 0; k < expected.length; k++) if (((shown.rgba[4 * k] << 16) | (shown.rgba[4 * k + 1] << 8) | shown.rgba[4 * k + 2]) !== expected[k]) wrong++;
    const items: ItemResult[] = [{ id: 'the picture: the floor that the SH-2s drew, under the Genesis\'s ball and text', passed: wrong || !numbers[0] ? 0 : 1, total: 1, failures: wrong || !numbers[0] ? [`${wrong} dots differ`] : [] }];
    const sound = s.run(FRAME * 60).audio.find((x) => x.name === 'pulses')!;
    NOTES.forEach((hz, k) => {
      const got = frequency(sound.channels[k], 53693175 / 1008);
      const ok = Math.abs(got.hz - hz) < 1 && got.span > 8000;
      items.push({ id: `the tone on the ${['left', 'right'][k]}: ${hz} Hz`, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`${got.hz.toFixed(2)} Hz, ${got.span} high`] });
    });
    return { check: this.id, unit: 'part', items };
  },
};
