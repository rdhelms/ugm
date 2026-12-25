// UGM's own electronic games for machines/light-games, one for each family of chips, and the check that their lamps, contacts,
// sounder and front are as their boards say. No sold game was compared.
//
// The game with a TMS1100, whose board has everything that a board can have, is a program, the texts of the chip's two tables, and
// a board. Over and over the program asks for the contacts at each of the pins R6 to R10, and shows what it found as four lamps
// of a row, one row for each pin; while the contact of key 0 is closed it moves R11, which sounds a tone, and those of the
// keys 1 and 2 set R12 and R13.
//
// The game with a B6000 shows, at each of the pins STR0 to STR3, the digit that KB1 to KB4 make there, and sounds a tone while the contact
// of DIN1, DIN4, DIN2 or DIN3 is closed at that pin.
//
// The game with a COP421 shows, while each of the pins D0 to D3 is 0, which of IN0 to IN3 and G0 to G3 (at D0 and D1) or of L0 to L7 (at D2 and D3) are 1,
// and SO gives what SI was, so that a contact of SI at one of the four sounds a tone.
//
// The game with a PIC1650 shows, while each of the pins RD0 to RD3 is 0, which of RA0 to RA7 (at RD0 and RD1) or RB0 to RB7 (at RD2 and RD3) are 1.
// RD7 is the lowest bit of what the chip counted, so that a contact of RTCC at one of the four sounds a tone.
//
// The game with an MM76 shows, at each of the pins DIO1 and DIO2, which of PI1 to PI8 are 1, and at DIO3 and DIO4 the segments that the chip's
// table has for the digit PI1 to PI4. PI5 to PI8 and INT0 are 1 while no contact is closed. A contact of INT0 or of INT1 sounds the beeper.
//
// The game with a uPD553 shows, at each of the pins E0 to E3, which of A0 to A3 and B0 to B3 are 1, and H0 is 1 for a while after INT rose, so
// that a contact of INT at one of the four sounds a tone.

import { FONT } from './neo-geo-pocket-rom.ts';
import { ALWAYS, BEEP, BOARD_SIZE, LAMPS, record, type Box, type Colour } from './light-games-board.ts';
import { assembleTMS1100 } from './tms1100-asm.ts';
import { assembleUCOM4 } from './ucom4-asm.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const LIGHT_GAMES_FILES = ['machines/light-games/light_games.ugm', 'machines/tms1000/tms1000.ugm', 'machines/b6000/b6000.ugm', 'machines/cop400/cop400.ugm', 'machines/pic1650/pic1650.ugm', 'machines/pps41/pps41.ugm', 'machines/ucom4/ucom4.ugm', 'machines/cabinet/cabinet.ugm'];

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
export const micro = MICRO + USUAL.map(([opcode, does]) => `${[...opcode].reverse().join('')} ${ORDER_OF_OUTPUTS.map((bit) => (does >> bit) & 1).join('')}\n`).join('');
const meant = (opcode: number): number => USUAL.reduce((all, [bits, does]) => ([...bits].every((b, k) => b === '-' || Number(b) === ((opcode >> (7 - k)) & 1)) ? all | does : all), 0);

// ---- The board ----

const [R, O, NOT] = [(n: number): number => n, (n: number): number => 16 + n, 128];
const BUTTONS = ['p1 button 1', 'p1 button 2', 'p2 left', 'p1 start'];
const WIRING = Uint8Array.from({ length: 32 }, (_, k) => [0x04, 0x05, 0x12, 0x0c][k] ?? 0x40);
const [FIRST, OTHER, TOGGLE, RESET, KEYS] = [5, 6, 7, 8, 10];

type Shape = { index: number; kind: 'rectangle' | 'ellipse' | 'rhombus' | 'text'; box: Box; text: string; turns: number };
const LIGHTS: { lines: number[]; lit: Colour }[] = [
  ...Array.from({ length: 4 * ROWS }, (_, k) => ({ lines: [R(k >> 2), O(k % 4)], lit: [255 - 9 * k, 40 + 10 * k, 20 + 60 * (k % 4)] as Colour })),
  { lines: [R(5) | NOT], lit: [250, 10, 20] }, { lines: [R(0), R(5) | NOT, O(5)], lit: [10, 250, 20] }, { lines: [R(1), O(6)], lit: [20, 30, 250] },
  { lines: [R(2), O(7) | NOT], lit: [240, 240, 10] }, { lines: [R(3), O(4)], lit: [10, 240, 240] }, { lines: [R(0), O(7)], lit: [255, 255, 255] }, { lines: [R(14)], lit: [255, 200, 100] },
];
const ALWAYS_ON = 4 * ROWS, DIM = LIGHTS.length - 1;
const DARK = (k: number): Colour => [30 + k, 20, 50 - k];
const PAPER = LAMPS, INK = LAMPS + 1, KEY = LAMPS + 12;
const STILL = new Map<number, Colour>([[PAPER, [24, 24, 28]], [INK, [230, 220, 210]], ...Array.from({ length: KEYS }, (_, k) => [KEY + k, [60 + 5 * k, 70, 90]] as [number, Colour])]);
const thing = (index: number, kind: Shape['kind'], x: number, y: number, w: number, h: number, text = '', turns = 0): Shape => ({ index, kind, box: { x, y, w, h }, text, turns });
const FRONT: Shape[] = [
  thing(PAPER, 'rectangle', 0, 0, BOARD_SIZE, BOARD_SIZE),
  ...LIGHTS.map((_, k) => (k < 4 * ROWS ? thing(k, 'rectangle', 20 + 30 * (k % 4), 10 + 30 * (k >> 2), 22, 21) : thing(k, 'ellipse', 20 + 50 * (k - 4 * ROWS), 170, 41, 26))),
  thing(ALWAYS_ON, 'text', 160, 10, 8 * 11, 8, 'A lamp too.'),
  thing(INK, 'text', 160, 30, 16 * 14, 24, 'Straight, 2x3!'), thing(INK, 'text', 480, 20, 8, 8 * 12, 'to the right', 1),
  thing(INK, 'text', 160, 70, 8 * 11, 8, 'upside down', 2), thing(INK, 'text', 450, 20, 16, 16 * 7, 'to left', 3),
  thing(INK, 'rhombus', 300, 100, 61, 38),
  thing(INK, 'rectangle', 500, 490, 40, 60), // more than the picture has places for
  ...Array.from({ length: KEYS }, (_, k) => thing(KEY + k, 'rectangle', 10 + 48 * k, 420, 40, 30)),
  thing(INK, 'text', 14, 426, 8, 8, '0'),
];

const numberOf = (index: number): number => (index === 4 * ROWS - 1 ? LAMPS - 1 : index); // one lamp has the highest number there is
const boardWith = (more: number[]): Uint8Array => Uint8Array.from([
  ...LIGHTS.flatMap((l, k) => [...record.colour(numberOf(k), DARK(k)), ...record.lamp(numberOf(k), l.lines, l.lit)]),
  ...[...STILL].flatMap(([k, c]) => record.colour(k, c)),
  ...FRONT.flatMap((s) => (s.kind === 'text' ? record.text(numberOf(s.index), s.box, s.text, s.turns) : record[s.kind](numberOf(s.index), s.box))),
  ...Array.from({ length: KEYS }, (_, k) => record.touch(KEY + k, k)).flat(),
  ...record.contact(0, [R(6)], 0), ...record.contact(1, [R(6)], 1), ...record.contact(2, [R(6)], 2), ...record.contact(3, [], 3),
  ...record.contact(4 | NOT, [R(7)], 2), ...record.contact(FIRST, [R(8)], 0), ...record.contact(OTHER, [R(8)], 1), ...record.contact(TOGGLE, [R(8)], 2),
  ...record.contact(RESET, [ALWAYS], 50), ...record.contact(9, [R(9), O(5)], 0), ...record.contact(9, [R(9), O(5)], 1), ...record.contact(9, [R(10), O(7)], 0),
  ...record.setting(FIRST, 1, true), ...record.setting(OTHER, 1, false), ...record.setting(TOGGLE, 15, false),
  ...record.sounder([R(11)], 1), ...record.sounder([R(12), O(5)], 0.5), ...record.sounder([R(13)], -1),
  ...more, ...record.end(),
]);
const board = boardWith([]);

export const lightGamesRom = (): Uint8Array => assembleTMS1100(SOURCE);
export const lightGamesMicro = (): Uint8Array => new TextEncoder().encode(micro);
export const lightGamesOutput = (): Uint8Array => new TextEncoder().encode(OUTPUT);
export const lightGamesBoard = (): Uint8Array => board;
export const lightGamesWiring = (): Uint8Array => WIRING;

// ---- The game with a B6000 ----

const PLACES = 4;
const B6000_LOOP = [
  ...[0x05, 0x04, 0x06, 0x07].flatMap((tdin, j) => [
    0x4f - j, 0x76,             // LAX j, ATBZ: only STRj is 1, and no segment
    0x4f, 0x6f, 0x00, 0x78,     // LAX 0, READ, which skips the NOP, COMP: A is KB
    0x58,                       // EXC 0: the digit is A
    0x3b, tdin, 0x39,           // SC, TDIN, RSC: C is DIN's bit
    0x03, 0x00, 0x00, 0x00, 0x00, // TKBS: the digit's segments, and C to the speaker
  ]),
  0xc0, 0x00,                   // TRA 0, and what it skips
];
const b6000Rom = Uint8Array.from({ length: 1024 }, () => 0);
B6000_LOOP.reduce((at, op) => { b6000Rom[0x1c0 + at] = op; return (at >> 1) | (((at >> 1 === 0 ? 1 : 0) ^ (at >> 1) ^ at) & 1) << 5; }, 0);
const SEGMENTS_OF = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0, 0, 0, 0x20, 0x40, 0];
const [STR, SEG, SPK, KB, DIN] = [(n: number): number => n, (n: number): number => 16 + n, 26, (n: number): number => n, (n: number): number => 4 + n];
// The keys: a contact for each of them, at a pin STR and to an input.
const B6000_KEYS: [str: number, input: number][] = [[0, KB(0)], [0, KB(1)], [1, KB(2)], [2, KB(3)], [3, KB(0)], [0, DIN(0)], [1, DIN(3)], [2, DIN(1)], [3, DIN(2)]];
const [SMALL_LIT, SMALL_DARK]: Colour[] = [[250, 30, 20], [40, 10, 10]];
// The board of a game with a row of lamps for each of four pins that choose them.
const boardOf = (lamps: number, linesOf: (k: number) => number[], contacts: number[][], ...sounder: number[]): Uint8Array => Uint8Array.from([
  ...Array.from({ length: lamps * PLACES }, (_, k) => [...record.colour(k, SMALL_DARK), ...record.lamp(k, linesOf(k), SMALL_LIT), ...record.rectangle(k, { x: 10 + 20 * (k % lamps), y: 10 + 20 * Math.floor(k / lamps), w: 12, h: 12 })]).flat(),
  ...contacts.flat(), ...record.sounder(sounder, 1), ...record.end(),
]);
const b6000Board = boardOf(7, (k) => [STR(Math.floor(k / 7)), SEG(k % 7)], B6000_KEYS.map(([str, input], k) => record.contact(k, [STR(str)], input)), SPK);

// ---- The game with a COP421 ----

const COP400_LOOP = [[0x0d], [0x0c], [0x0a], [0x33, 0x87]].flatMap((lbi, j) => [
  0x33, 0x68, ...lbi, 0x33, 0x3e, // LEI 8: L is not driven; LBI, OBD: only Dj is 0
  ...(j < 2 ? [0x33, 0x28, 0x06, 0x33, 0x2a] : [0x33, 0x2e]), // ININ, X, ING: the RAM is IN and A is G; or INL
  0x33, 0x3c, 0x33, 0x6c,         // CAMQ, LEI 12: L shows them
  ...Array.from({ length: 8 }, () => 0x44),
]);
const COP400_START = [0x00, 0x33, 0x5f];  // CLRA; OGI 15
const cop400Rom = Uint8Array.from({ length: 1024 }, (_, at) => [...COP400_START, ...COP400_LOOP, 0x60, COP400_START.length][at] ?? 0x44); // and JMP to the loop
const [D, SO] = [(n: number): number => 8 + n, 16];
const [LOW, GATE, IN, SERIAL] = [(n: number): number => n, (n: number): number => 8 + n, (n: number): number => 12 + n, 16];
const COP400_KEYS: [d: number, input: number][] = [[0, IN(0)], [0, IN(3)], [1, IN(1)], [1, IN(2)], [0, GATE(0)], [1, GATE(3)], [2, LOW(0)], [2, LOW(7)], [3, LOW(4)], [3, LOW(2)], [0, SERIAL], [2, SERIAL]];
// The lamp of a row that shows an input, or -1.
const lampFor = (input: number): number => (input >= SERIAL ? -1 : input >= 12 ? input - 12 : input >= 8 ? input - 4 : input ^ 4);
const cop400Board = boardOf(8, (k) => [D(k >> 3) | NOT, k & 7], COP400_KEYS.map(([d, input], k) => record.contact(k, [D(d) | NOT], input)), SO);

// ---- The game with a PIC1650 ----

const PIC1650_LOOP = [0, 1, 2, 3].flatMap((j) => [
  0x067, 0xc7f & ~(1 << j), 0x601, 0xd80, 0x028, // CLRF F7; MOVLW; BTFSC F1,0; IORLW 80; MOVWF F8: only RDj is 0, and RD7 is the count's
  0x200 | (j < 2 ? 5 : 6), 0x027,                // MOVF F5 or F6; MOVWF F7: the port C shows it
  ...Array.from({ length: 8 }, () => 0),
]);
const PIC1650_START = [0xcff, 0x025, 0x026];     // MOVLW FF; MOVWF F5; MOVWF F6
const pic1650Program = [...PIC1650_START, ...PIC1650_LOOP, 0xa00 | PIC1650_START.length]; // and GOTO the loop
pic1650Program[0x1ff] = 0xa00;                   // where a reset begins: GOTO 0
const pic1650Rom = Uint8Array.from({ length: 1024 }, (_, at) => ((pic1650Program[at >> 1] ?? 0) >> (at & 1 ? 8 : 0)) & 255);
const [RC, RD, RTCC] = [(n: number): number => 16 + n, (n: number): number => 24 + n, 32];
const PIC1650_KEYS: [d: number, input: number][] = [[0, 0], [0, 7], [1, 3], [1, 4], [2, 8], [2, 13], [3, 10], [3, 15], [1, RTCC], [3, RTCC]];
const pic1650Board = boardOf(8, (k) => [RD(k >> 3) | NOT, RC(k & 7)], PIC1650_KEYS.map(([d, input], k) => record.contact(k, [RD(d) | NOT], input)), RD(7));

// ---- The game with an MM76 ----

// A page's 64 bytes come in the order of a shift register.
const MM76_ORDER: number[] = [0];
while (MM76_ORDER.length < 64) { const at = MM76_ORDER.at(-1)!; MM76_ORDER.push((at >> 1) | ((at >> 1 === 0 ? 1 : 0) ^ (at >> 1) ^ at) % 2 << 5); }
const MM76_START = 7;                                        // the page where a reset begins
const pin = (n: number, does: number): number[] => [0x20 | n, 0x1f, 0x00, does]; // LB, EOB 3, NOP, and SB or RB: the pin DIO n + 1
const [SET, CLEAR] = [0x10, 0x14];
const to = (page: number): number[] => [0x30 | (~page & 15), 0xff]; // TR and T: to the page's first byte
const within = (n: number): number => 0xc0 | (~MM76_ORDER[n] & 63);  // T: to byte n of the page
const MM76_PAGES: number[][] = [0, 1, 2, 3].map((j) => [
  0x70, 0x18, 0x19, ...pin((j + 3) % 4, CLEAR), ...pin(j, SET), 0x00, // LAI 0, OA, OB: no lamp is lit while the pins change
  0x4a, ...(j < 2 ? [0x18, 0x4b, 0x45, 0x19]                 // I1, OA, I2C, COM, OB
    : [0x20, 0x00, 0x58, 0x70, 0x0d, 0x00, 0x0e, 0x0f]),     // I1, LB 0, NOP, X: the digit is in the RAM; LAI 0, RC, NOP, SEG1, SEG2
  ...Array.from({ length: 8 }, () => 0), ...to(j + 1),
]);
// INT0L passes over the next instruction while INT0 is 0, and INT1H while INT1 is 1. DIO5 is the beeper's.
MM76_PAGES[4] = [...pin(4, 0x00), 0x04, within(9), SET, ...to(0), 0x05, within(14), SET, ...to(0), CLEAR, ...to(0)];
MM76_PAGES[MM76_START] = to(0);
const mm76Rom = Uint8Array.from({ length: 1024 }, () => 0);
MM76_PAGES.forEach((page, k) => page.forEach((op, n) => { mm76Rom[64 * k + MM76_ORDER[n]] = op; }));
const SEGMENT_OF_RIO = [6, 4, 2, 0, 1, 3, 5, 7];             // which output of the table SEG1 and SEG2 give to each of RIO1 to RIO8
const patternOf = (digit: number): number => (digit * 0x1d + 0x35) & 255;
// The inputs are the digit inverted, its lowest bit first, and 1 for no carry.
const mm76Output = new TextEncoder().encode(`# UGM's own table\n.i 5\n.o 8\n.p 16\n${Array.from({ length: 16 }, (_, v) =>
  `${[0, 1, 2, 3].map((b) => 1 - ((v >> b) & 1)).join('')}1 ${Array.from({ length: 8 }, (_, n) => (patternOf(v) >> n) & 1).join('')}\n`).join('')}.e\n`);
const [DIO, RIO, PI, INT0, INT1] = [(n: number): number => n, (n: number): number => 12 + n, (n: number): number => n, 29, 30];
const MM76_IDLE = 0xf0 + 2 ** INT0;
const MM76_KEYS: [line: number, input: number][] = [[DIO(0), PI(0)], [DIO(0), PI(6)], [DIO(1), PI(3)], [DIO(1), PI(4)], [DIO(2), PI(0)], [DIO(2), PI(1)], [DIO(3), PI(2)], [DIO(3), PI(3)], [ALWAYS, INT0], [ALWAYS, INT1]];
const mm76Board = boardOf(8, (k) => [DIO(k >> 3), RIO(k & 7)], MM76_KEYS.map(([line, input], k) => record.contact(k, [line], input)), DIO(4), BEEP);

// ---- The game with a uPD553 ----

const UCOM4_ROW = 64;
const ucom4Rom = assembleUCOM4([0, 1, 2, 3].map((j) => `
  at ${UCOM4_ROW * j}
row${j}:
  LI 0          ; no lamp is lit while the pins change
  LDZ 5
  OP
  LDZ 6
  OP
  LI ${1 << j}
  LDZ 4
  OP
  IA
  LDZ 5
  OP
  LDZ 1
  IP
  LDZ 6
  OP
  LDZ 7
  LI 0
  TIT           ; passes over the jump after INT rose
  JCP out${j}
  LI 1
out${j}:
  OP
  ${'NOP\n  '.repeat(8)}JMP row${(j + 1) % 4}`).join('\n'));
const UCOM4_LOOP = 4 * 31; // cycles, one more for each time that INT rises
const [E, F, H, INT] = [(n: number): number => 8 + n, (n: number): number => 12 + n, 20, 16];
const UCOM4_KEYS: [e: number, input: number][] = [[0, 0], [0, 7], [1, 1], [1, 6], [2, 2], [2, 5], [3, 3], [3, 4], [0, INT], [2, INT]];
const ucom4Board = boardOf(8, (k) => [E(k >> 3), F(k & 7)], UCOM4_KEYS.map(([e, input], k) => record.contact(k, [E(e)], input)), H);

// ---- What it should show ----

// The thing that each dot is of.
const dots = new Uint8Array(BOARD_SIZE * BOARD_SIZE);
for (const { index, kind, box, text, turns } of FRONT) {
  const [long, tall] = turns % 2 === 0 ? [box.w, box.h] : [box.h, box.w];
  for (let v = 0; v < box.h; v++) for (let u = 0; u < box.w; u++) {
    if (box.x + u >= BOARD_SIZE || box.y + v >= BOARD_SIZE) continue;
    if (kind === 'ellipse' && ((u + 0.5) / box.w - 0.5) ** 2 + ((v + 0.5) / box.h - 0.5) ** 2 > 0.25) continue;
    if (kind === 'rhombus' && Math.abs((u + 0.5) / box.w - 0.5) + Math.abs((v + 0.5) / box.h - 0.5) > 0.5) continue;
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

export const lightGamesCard: Check = {
  id: 'light-games-test-card',
  machine: 'light-games',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(LIGHT_GAMES_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, wrong: string[]): void => { items.push({ id, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.slice(0, 3) }); };
    const start = (tables: Record<string, Uint8Array>): Session => {
      const s = new Session(elaborate(files, 'tms1000_game'), wasm);
      for (const [storage, bytes] of Object.entries({ rom: lightGamesRom(), micro: lightGamesMicro(), board, wiring: WIRING, ...tables })) s.load(storage, bytes);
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
        const colour = k < LIGHTS.length ? mixed(DARK(k), LIGHTS[k].lit, k === DIM ? dim : lit.has(k) ? 256 : 0) : k >= KEY && light.has(k - KEY) ? mixed(STILL.get(k)!, [255, 255, 255], 110) : [...STILL.get(k)!];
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

    const s = start({ output: lightGamesOutput() });
    let now = seen(s);
    judge('nothing held: the lamps, the letters and the shapes', looks(now, new Set([FIRST])));
    judge('nothing held: silence', only(now.levels, 0));
    const slot = s.machine.memSlot('tables.micro_table.table'), inverted = s.machine.reg('tables.micro_table.inverted');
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

    // A key that slows the chip down to a quarter.
    const slow = start({ output: lightGamesOutput(), board: boardWith(record.speed(0, 64)) });
    slow.setInput('p1', 0x10n);
    slow.run(15 * FRAME);
    const slower = Array.from(slow.run(60 * FRAME).audio[0].channels[0], Number), falls = slower.filter((v, i) => i > 0 && v < slower[i - 1]).length, should = 15 * FRAME / (2 * (LOOP + 5));
    judge('the tone at a quarter of the speed', Math.abs(falls - should) <= 1.5 ? [] : [`the level falls ${falls} times, not ${should}`]);

    // The games of the other families: which of the lamps are lit while keys are held, and how often the tone rises in half a second.
    const small = (chip: string, root: string, storages: Record<string, Uint8Array>, across: number, ticks: number, sets: number[][], lit: (held: number[], k: number) => boolean, rate: (held: number[]) => number): void => {
      const s = new Session(elaborate(files, root), wasm);
      for (const [storage, bytes] of Object.entries({ ...storages, wiring: Uint8Array.from({ length: 32 }, (_, k) => (k < 12 ? 4 + k : 0x40)) })) s.load(storage, bytes);
      for (const held of sets) {
        s.setInput('p1', BigInt(held.reduce((all, k) => all | 16 << k, 0)));
        s.run(ticks);
        const { frames, audio } = s.run(ticks);
        const wrong: string[] = [];
        for (let k = 0; k < across * PLACES; k++) {
          const at = 4 * (BOARD_SIZE * (16 + 20 * Math.floor(k / across)) + 16 + 20 * (k % across));
          const [is, colour] = [[0, 1, 2].map((c) => frames.at(-1)!.rgba[at + c]), lit(held, k) ? SMALL_LIT : SMALL_DARK];
          if (is.some((v, c) => v !== colour[c])) wrong.push(`the lamp ${k % across} of row ${Math.floor(k / across)} is ${is.join()}, not ${colour.join()}`);
        }
        const levels = Array.from(audio[0].channels[0], Number), rises = levels.filter((v, i) => i > 0 && v > levels[i - 1]).length;
        if (Math.abs(rises - rate(held)) > 2) wrong.push(`the sounder's level rises ${rises} times, not ${Math.round(rate(held))}`);
        judge(`with a ${chip}: ${held.length ? `the keys ${held.join()}` : 'nothing held'}`, wrong);
      }
    };
    const eachOf = (keys: unknown[]): number[][] => [[], ...keys.map((_, k) => [k])];
    small('B6000', 'b6000_game', { rom: b6000Rom, board: b6000Board }, 7, 20_000, [...eachOf(B6000_KEYS), [0, 1, 2, 3, 4], [5, 7]], (held, k) => {
      const digit = held.reduce((all, h) => all | (B6000_KEYS[h][0] === Math.floor(k / 7) && B6000_KEYS[h][1] < 4 ? 1 << B6000_KEYS[h][1] : 0), 0);
      return ((SEGMENTS_OF[digit] >> (k % 7)) & 1) === 1;
    }, (held) => held.filter((h) => B6000_KEYS[h][1] >= 4).length * 20_000 / B6000_LOOP.length);
    small('COP421', 'cop400_game(MODEL = 1, CLOCK = 640000)', { rom: cop400Rom, board: cop400Board }, 8, 20_000, [...eachOf(COP400_KEYS), [0, 1, 2, 3, 4, 5], [6, 7, 8, 9], [10, 11]],
      (held, k) => !held.some((h) => COP400_KEYS[h][0] === k >> 3 && lampFor(COP400_KEYS[h][1]) === (k & 7)),
      (held) => held.filter((h) => COP400_KEYS[h][1] === SERIAL).length * 20_000 / (COP400_LOOP.length + 2));
    small('PIC1650', 'pic1650_game(MODEL = 1, CLOCK = 160000)', { rom: pic1650Rom, board: pic1650Board }, 8, 20_000, [...eachOf(PIC1650_KEYS), [0, 1, 2, 3], [4, 5, 6, 7]],
      (held, k) => !held.some((h) => PIC1650_KEYS[h][0] === k >> 3 && PIC1650_KEYS[h][1] !== RTCC && (PIC1650_KEYS[h][1] & 7) === (k & 7)),
      (held) => (held.some((h) => PIC1650_KEYS[h][1] === RTCC) ? 20_000 / (PIC1650_LOOP.length + 2) / 2 : 0));
    small('MM76', `pps41_game(MODEL = 1, CLOCK = 160000, IDLE = ${MM76_IDLE})`, { rom: mm76Rom, output: mm76Output, board: mm76Board }, 8, 20_000, [...eachOf(MM76_KEYS), [0, 1, 2, 3], [4, 5, 6, 7]], (held, k) => {
      const levels = held.reduce((all, h) => all ^ (MM76_KEYS[h][0] === k >> 3 ? 1 << MM76_KEYS[h][1] : 0), MM76_IDLE & 255);
      return (((k < 16 ? levels >> (k & 7) : patternOf(levels & 15) >> SEGMENT_OF_RIO[k & 7])) & 1) === 1;
    }, (held) => (held.some((h) => MM76_KEYS[h][0] === ALWAYS) ? 2400 / 2 : 0));
    small('uPD553', 'ucom4_light_game(MODEL = 0, CLOCK = 160000)', { rom: ucom4Rom, board: ucom4Board }, 8, 20_000, [...eachOf(UCOM4_KEYS), [0, 1, 2, 3], [4, 5, 6, 7], [8, 9]],
      (held, k) => held.some((h) => UCOM4_KEYS[h][0] === k >> 3 && UCOM4_KEYS[h][1] === (k & 7)),
      (held) => { const n = held.filter((h) => UCOM4_KEYS[h][1] === INT).length; return n * 20_000 / (UCOM4_LOOP + n); });
    return { check: this.id, unit: 'part', items };
  },
};
