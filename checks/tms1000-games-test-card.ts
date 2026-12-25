// UGM's own electronic game for machines/tms1000-games, and the check that its lamps, contacts, sounder and front are as
// its board says. No sold game was compared.
//
// The game is a program for a TMS1100, the texts of the chip's two tables, and a board. Over and over the program asks for the
// contacts at each of the pins R6 to R10, and shows what it found as four lamps of a row, one row for each pin; while the
// contact of key 0 is closed it moves R11, which sounds a tone, and those of the keys 1 and 2 set R12 and R13.

import { FONT } from './neo-geo-pocket-rom.ts';
import { ALWAYS, BOARD_SIZE, record, type Box, type Colour } from './tms1000-games-board.ts';
import { assembleTMS1100 } from './tms1100-asm.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const TMS1000_GAMES_FILES = ['machines/tms1000-games/tms1000_games.ugm', 'machines/tms1000/tms1000.ugm', 'machines/cabinet/cabinet.ugm'];

// ---- The program ----

const ROWS = 5;
const each = (what: (j: number) => string): string => Array.from({ length: ROWS }, (_, j) => what(j)).join('\n');
const level = (name: string, next: string, page: number, bit: number, pin: number): string => `
        page 0,${page}
${name}: TCY 0
        LDX 0
        TBIT1 ${bit}
        BR up${page}
        TCY ${pin}
        RSTR
        GO ${next}
up${page}: TCY ${pin}
        SETR
        GO ${next}`;
const SOURCE = `
        page 0,15
        LDX 1
        TCY 0
        TCMIY 0
        GO keys
        page 0,0
keys:   LDX 0
${each((j) => `        TCY ${6 + j}\n        SETR\n        TKA\n        RSTR\n        TCY ${j}\n        TAM`)}
        GO row0
${each((j) => `        page 0,${1 + j}
row${j}: TCY ${j}
        TMA
        YNEA
        TDO
        SETR
${'        LDX 0\n'.repeat(8)}        RSTR
        GO ${j === ROWS - 1 ? 'tone' : `row${j + 1}`}`)}
        page 0,6
tone:   LDX 0
        TCY 14
        SETR
        LDX 0
        RSTR
        TCY 0
        TBIT1 0
        BR on
        TCY 11
        RSTR
        GO first
on:     LDX 1
        TCY 0
        TBIT1 0
        BR low
        SBIT 0
        TCY 11
        SETR
        GO first
low:    RBIT 0
        TCY 11
        RSTR
        GO first
${level('first', 'second', 7, 1, 12)}
${level('second', 'keys', 8, 2, 13)}
`;
const LOOP = 141; // instructions from one `keys` to the next, 5 more while key 0 is held

// ---- The two tables ----

// What the adder does with each opcode, as nearly every customer ordered it. The inputs are the opcode's bits, the lowest first.
const MICRO = `# UGM's own text of the usual table
.i 8
.o 16
.phase 1110110000000011
`;
const OUTPUT = `# the inputs: A, its lowest bit first, and the status latch
.i 5
.o 8
.p 8
.phase 11111101
1---- 10000000
-1--- 01000000
--1-- 00100000
---1- 00010000
----1 00001000
----- 00000100
0000- 00000010
~---- 00000001
.e
`;
// The usual table, the opcodes' bits from the highest on, and which bits of the machine's \`micro\` are 1.
const USUAL: [string, number][] = [
  ['0100----', 0x0108], ['0101----', 0x9080], ['0110----', 0x8068], ['0111----', 0x0134], ['01110---', 0x0002], ['011110--', 0x0002], ['0111110-', 0x0002], ['01111110', 0x0002],
  ['00000000', 0x1402], ['00000001', 0x0c30], ['00000010', 0xd002], ['00000011', 0x2404], ['00000100', 0x8019], ['00000101', 0x8038], ['0000011-', 0x0414],
  ['00000110', 0x0002], ['00000111', 0x0001], ['00001000', 0x0104], ['00001110', 0x1100], ['00100000', 0x000a], ['00100001', 0x0404], ['00100010', 0x0408],
  ['00100011', 0x8004], ['001001--', 0x2000], ['00100100', 0x8019], ['00100101', 0x8038], ['00100110', 0x0004], ['001110--', 0x1580], ['0011110-', 0x0834],
  ['00111100', 0x0400], ['00111110', 0x0434], ['00111111', 0x1400],
];
// The table's outputs in its own order: which bit of \`micro\` each is.
const ORDER_OF_OUTPUTS = [14, 3, 2, 5, 4, 12, 7, 0, 9, 11, 1, 10, 15, 8, 6, 13];
const micro = MICRO + USUAL.map(([opcode, does]) => `${[...opcode].reverse().join('')} ${ORDER_OF_OUTPUTS.map((bit) => (does >> bit) & 1).join('')}\n`).join('');
const meant = (opcode: number): number => USUAL.reduce((all, [bits, does]) => ([...bits].every((b, k) => b === '-' || Number(b) === ((opcode >> (7 - k)) & 1)) ? all | does : all), 0);

// ---- The board ----

const [R, O, NOT] = [(n: number): number => n, (n: number): number => 16 + n, 128];
const BUTTONS = ['p1 button 1', 'p1 button 2', 'p2 left', 'p1 start'];
const WIRING = Uint8Array.from({ length: 32 }, (_, k) => [0x04, 0x05, 0x12, 0x0c][k] ?? 0x40);
const [FIRST, OTHER, TOGGLE, RESET, KEYS] = [5, 6, 7, 8, 10];

type Shape = { index: number; kind: 'rectangle' | 'ellipse' | 'text'; box: Box; text: string; turns: number };
const LAMPS: { lines: number[]; lit: Colour }[] = [
  ...Array.from({ length: 4 * ROWS }, (_, k) => ({ lines: [R(k >> 2), O(k % 4)], lit: [255 - 9 * k, 40 + 10 * k, 20 + 60 * (k % 4)] as Colour })),
  { lines: [R(5) | NOT], lit: [250, 10, 20] }, { lines: [R(0), R(5) | NOT, O(5)], lit: [10, 250, 20] }, { lines: [R(1), O(6)], lit: [20, 30, 250] },
  { lines: [R(2), O(7) | NOT], lit: [240, 240, 10] }, { lines: [R(3), O(4)], lit: [10, 240, 240] }, { lines: [R(0), O(7)], lit: [255, 255, 255] }, { lines: [R(14)], lit: [255, 200, 100] },
];
const ALWAYS_ON = 4 * ROWS, DIM = LAMPS.length - 1;
const DARK = (k: number): Colour => [30 + k, 20, 50 - k];
const PAPER = 128, INK = 129, KEY = 140;
const STILL = new Map<number, Colour>([[PAPER, [24, 24, 28]], [INK, [230, 220, 210]], ...Array.from({ length: KEYS }, (_, k) => [KEY + k, [60 + 5 * k, 70, 90]] as [number, Colour])]);
const thing = (index: number, kind: Shape['kind'], x: number, y: number, w: number, h: number, text = '', turns = 0): Shape => ({ index, kind, box: { x, y, w, h }, text, turns });
const FRONT: Shape[] = [
  thing(PAPER, 'rectangle', 0, 0, BOARD_SIZE, BOARD_SIZE),
  ...LAMPS.map((_, k) => (k < 4 * ROWS ? thing(k, 'rectangle', 20 + 30 * (k % 4), 10 + 30 * (k >> 2), 22, 21) : thing(k, 'ellipse', 20 + 50 * (k - 4 * ROWS), 170, 41, 26))),
  thing(ALWAYS_ON, 'text', 160, 10, 8 * 11, 8, 'A lamp too.'),
  thing(INK, 'text', 160, 30, 16 * 14, 24, 'Straight, 2x3!'), thing(INK, 'text', 480, 20, 8, 8 * 12, 'to the right', 1),
  thing(INK, 'text', 160, 70, 8 * 11, 8, 'upside down', 2), thing(INK, 'text', 450, 20, 16, 16 * 7, 'to left', 3),
  thing(INK, 'rectangle', 500, 490, 40, 60), // more than the picture has places for
  ...Array.from({ length: KEYS }, (_, k) => thing(KEY + k, 'rectangle', 10 + 48 * k, 420, 40, 30)),
  thing(INK, 'text', 14, 426, 8, 8, '0'),
];

const board = Uint8Array.from([
  ...LAMPS.flatMap((l, k) => [...record.colour(k, DARK(k)), ...record.lamp(k, l.lines, l.lit)]),
  ...[...STILL].flatMap(([k, c]) => record.colour(k, c)),
  ...FRONT.flatMap((s) => (s.kind === 'text' ? record.text(s.index, s.box, s.text, s.turns) : record[s.kind](s.index, s.box))),
  ...Array.from({ length: KEYS }, (_, k) => record.touch(KEY + k, k)).flat(),
  ...record.contact(0, [R(6)], 1), ...record.contact(1, [R(6)], 2), ...record.contact(2, [R(6)], 4), ...record.contact(3, [], 8),
  ...record.contact(4 | NOT, [R(7)], 4), ...record.contact(FIRST, [R(8)], 1), ...record.contact(OTHER, [R(8)], 2), ...record.contact(TOGGLE, [R(8)], 4),
  ...record.contact(RESET, [ALWAYS], 16), ...record.contact(9, [R(9), O(5)], 3), ...record.contact(9, [R(10), O(7)], 1),
  ...record.setting(FIRST, 1, true), ...record.setting(OTHER, 1, false), ...record.setting(TOGGLE, 15, false),
  ...record.sounder([R(11)], 1), ...record.sounder([R(12), O(5)], 0.5), ...record.sounder([R(13)], -1),
  ...record.end(),
]);

export const tms1000GamesRom = (): Uint8Array => assembleTMS1100(SOURCE);
export const tms1000GamesMicro = (): Uint8Array => new TextEncoder().encode(micro);
export const tms1000GamesOutput = (): Uint8Array => new TextEncoder().encode(OUTPUT);
export const tms1000GamesBoard = (): Uint8Array => board;
export const tms1000GamesWiring = (): Uint8Array => WIRING;

// ---- What it should show ----

// The thing that each dot is of.
const dots = new Uint8Array(BOARD_SIZE * BOARD_SIZE);
for (const { index, kind, box, text, turns } of FRONT) {
  const [long, tall] = turns % 2 === 0 ? [box.w, box.h] : [box.h, box.w];
  for (let v = 0; v < box.h; v++) for (let u = 0; u < box.w; u++) {
    if (box.x + u >= BOARD_SIZE || box.y + v >= BOARD_SIZE) continue;
    if (kind === 'ellipse' && ((u + 0.5) / box.w - 0.5) ** 2 + ((v + 0.5) / box.h - 0.5) ** 2 > 0.25) continue;
    if (kind === 'text') {
      const [along, over] = [[u, v], [v, box.w - 1 - u], [box.w - 1 - u, box.h - 1 - v], [box.h - 1 - v, u]][turns];
      const column = Math.floor((along + 0.5) * 8 * text.length / long), row = Math.floor((over + 0.5) * 8 / tall);
      const bits = parseInt(FONT.substr(2 * (8 * (text.charCodeAt(column >> 3) - 32) + row), 2), 16);
      if (((bits >> (7 - column % 8)) & 1) === 0) continue;
    }
    dots[BOARD_SIZE * (box.y + v) + box.x + u] = index;
  }
}

// The levels of K that the program finds at R6 to R10 while these keys are held.
const found = (held: Set<number>): number[] => {
  const on = (key: number, bits: number): number => (held.has(key) ? bits : 0);
  return [on(0, 1) | on(1, 2) | on(2, 4), 4 ^ on(4, 4), on(FIRST, 1) | on(OTHER, 2) | on(TOGGLE, 4), on(9, 3), 0].map((v) => v | on(3, 8));
};
const mixed = (from: Colour, to: Colour, share: number): number[] => from.map((v, k) => (v * (256 - share) + to[k] * share) >> 8);

export const tms1000GamesCard: Check = {
  id: 'tms1000-games-test-card',
  machine: 'tms1000-games',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(TMS1000_GAMES_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, wrong: string[]): void => { items.push({ id, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.slice(0, 3) }); };
    const start = (tables: Record<string, Uint8Array>): Session => {
      const s = new Session(elaborate(files, 'tms1000_game'), wasm);
      for (const [storage, bytes] of Object.entries({ rom: tms1000GamesRom(), micro: tms1000GamesMicro(), board, wiring: WIRING, ...tables })) s.load(storage, bytes);
      return s;
    };
    const FRAME = 1000; // instructions, a sixtieth of a second
    // The picture after half a second, and the sounder's levels in its second half.
    const seen = (s: Session): { rgba: ArrayLike<number>; levels: number[] } => {
      const { frames } = s.run(15 * FRAME);
      const last = s.run(15 * FRAME);
      return { rgba: (last.frames.at(-1) ?? frames.at(-1))!.rgba, levels: Array.from(last.audio[0].channels[0], Number) };
    };
    const lampsOf = (rows: number[], other = false): Set<number> => new Set([
      ...rows.flatMap((v, r) => [0, 1, 2, 3].filter((b) => (v >> (other ? 3 - b : b)) & 1).map((b) => 4 * r + b)),
      20, 21, 23, ...(!other && rows[1] !== 0 ? [22] : []), ...(!other && rows[3] !== 3 ? [24] : []),
    ]);
    const differ = (rgba: ArrayLike<number>, lit: Set<number>, light: Set<number>, dim = Math.floor(2 * FRAME / LOOP * 256 / 40)): string[] => {
      const wrong: string[] = [];
      for (let at = 0; at < dots.length && wrong.length < 3; at++) {
        const k = dots[at];
        const colour = k < LAMPS.length ? mixed(DARK(k), LAMPS[k].lit, k === DIM ? dim : lit.has(k) ? 256 : 0) : k >= KEY && light.has(k - KEY) ? mixed(STILL.get(k)!, [255, 255, 255], 110) : [...STILL.get(k)!];
        const is = [0, 1, 2].map((c) => rgba[4 * at + c]);
        // How often the dim lamp is on differs by one time from frame to frame.
        if (is.some((v, c) => Math.abs(v - colour[c]) > (k === DIM ? 16 : 0))) wrong.push(`the dot ${at % BOARD_SIZE}, ${Math.floor(at / BOARD_SIZE)} is ${is.join()}, not ${colour.join()} (${k})`);
      }
      return wrong;
    };
    const press = (s: Session, key: number | null): void => {
      if (key !== null) { s.setInput('x', BigInt(30 + 48 * key)); s.setInput('y', 445n); }
      s.setInput('pressed', key === null ? 0n : 1n);
    };
    const only = (levels: number[], v: number): string[] => (levels.length > 1000 && levels.every((l) => l === v) ? [] : [`the sounder's level is ${[...new Set(levels)].slice(0, 4).join()}, not ${v}`]);
    const looks = (now: ReturnType<typeof seen>, held: Set<number>): string[] => differ(now.rgba, lampsOf(found(held)), held);

    const s = start({ output: tms1000GamesOutput() });
    let now = seen(s);
    judge('nothing held: the lamps, the letters and the shapes', looks(now, new Set([FIRST])));
    judge('nothing held: silence', only(now.levels, 0));
    const slot = s.machine.memSlot('micro_table.table'), inverted = s.machine.reg('micro_table.inverted');
    judge('the adder\'s table, for each opcode', Array.from({ length: 256 }, (_, k) => k).filter((k) => {
      const gives = Number(s.machine.memValue(slot, k) ^ inverted) ^ 0x3fc8;
      return ORDER_OF_OUTPUTS.reduce((all, bit, n) => all | ((gives >> n) & 1) << bit, 0) !== meant(k);
    }).map((k) => `the opcode ${k.toString(16)}`));

    BUTTONS.forEach((name, k) => {
      const pad = k === 2 ? 'p2' : 'p1';
      s.setInput(pad, 1n << BigInt([4, 5, 2, 12][k]));
      now = seen(s);
      judge(`key ${k} by the pad (${name})`, looks(now, new Set([FIRST, k])));
      if (k === 0) {
        const rises = now.levels.filter((v, i) => i > 0 && v > now.levels[i - 1]).length, is = 15 * FRAME / (2 * (LOOP + 5));
        judge('the tone', [...(Math.abs(rises - is) <= 1.5 ? [] : [`the level rises ${rises} times, not ${is}`]), ...(now.levels.every((v) => v === 0 || v === 10000) ? [] : ['a level is neither 0 nor 10000'])]);
      } else judge(`the sounder's level with key ${k}`, only(now.levels, [0, 5000, -10000, 0][k]));
      s.setInput(pad, 0n);
    });
    s.setInput('p1', 0b10_0000n);
    s.setInput('p2', 0b100n);
    now = seen(s);
    judge('two keys on two pads, and the sum of two levels', [...looks(now, new Set([FIRST, 1, 2])), ...only(now.levels, -5000)]);
    s.setInput('p1', 0n);
    s.setInput('p2', 0n);

    for (const k of [0, 1, 2, 3, 4, 9]) {
      press(s, k);
      now = seen(s);
      judge(`key ${k} by the pointer`, looks(now, new Set([FIRST, k])));
    }
    press(s, null);
    judge('the pointer let go', looks(seen(s), new Set([FIRST])));
    const steps: [string, number, Set<number>][] = [['the switch\'s other setting', OTHER, new Set([OTHER])], ['the switch\'s first setting again', FIRST, new Set([FIRST])],
      ['the key that stays', TOGGLE, new Set([FIRST, TOGGLE])], ['the key that stays, pressed again', TOGGLE, new Set([FIRST])]];
    for (const [name, key, held] of steps) {
      press(s, key);
      const during = looks(seen(s), new Set([...held, key]));
      press(s, null);
      judge(name, [...(held.has(key) ? during : []), ...looks(seen(s), held)]);
    }
    press(s, RESET);
    judge('the reset held: only the lamp without a pin that is 1', differ(seen(s).rgba, new Set([ALWAYS_ON]), new Set([FIRST, RESET]), 0));
    press(s, null);
    judge('the reset let go', looks(seen(s), new Set([FIRST])));

    // The levels of the pins O as bytes: the four lamps of a row the other way round, O5 1.
    const other = start({ levels: Uint8Array.from({ length: 32 }, (_, v) => 0x20 | [0, 1, 2, 3].reduce((all, b) => all | ((v >> b) & 1) << (3 - b), 0)) });
    other.setInput('p1', 0x10n);
    judge('the levels of the pins O as bytes', differ(seen(other).rgba, lampsOf(found(new Set([FIRST, 0])), true), new Set([FIRST, 0])));
    return { check: this.id, unit: 'part', items };
  },
};
