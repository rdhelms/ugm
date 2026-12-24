// UGM's test card for the Intellivision (machines/intellivision, root intellivision): the console's program, in the place
// of the EXEC, which this file assembles (checks/asm1610.ts), the graphics ROM with this file's own letters, and a
// cartridge, all under UGM's licence, so that it runs with no other file. Each interrupt of the picture chip sets the
// chip's registers and copies the 16 lines of the two controllers to a lamp each. The picture is 12 rows of 20 cards:
// ROWS says what each holds. The text of row 10 is the cartridge's, which the program copies from 5000h.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges:
// - each row of cards and the border: every dot, as this file's own drawing of ROWS gives it, by the places and sizes that
//   machines/stic/stic.ugm states, in the colours of machines/intellivision/intellivision.ugm's table;
// - each direction of the disc, button and key of both controllers, held alone, and the disc at a stick's place in
//   between: the lamps lit are the lines that the Intellivision Wiki's page Hand Controller gives for it;
// - the tone, within 1 Hz of 3,579,545 Hz / (32 * TONE);
// - the cartridge alone (root intellivision_cartridge) with the files of CARTRIDGES: what it gives at each address, and
//   what a write changes.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { image1610 } from './asm1610.ts';

export const INTELLIVISION_FILES = ['intellivision/intellivision.ugm', 'intellivision/cartridge.ugm', 'cp1610/cp1610.ugm', 'stic/stic.ugm', 'stic/ra39600.ugm', 'ay38914/ay38914.ugm', 'ay38910/ay38910.ugm'].map((f) => `machines/${f}`);
const HZ = 3579545 / 2;
const FRAME = 14934 * 2; // ticks
const TONE = 254; // about 440 Hz

// The letters, 5 by 7 dots, from the second dot of a card and its first line on.
const LETTERS: Record<string, string> = {
  A: '.###. #...# #...# ##### #...# #...# #...#', C: '.#### #.... #.... #.... #.... #.... .####', D: '####. #...# #...# #...# #...# #...# ####.',
  E: '##### #.... #.... ####. #.... #.... #####', F: '##### #.... #.... ####. #.... #.... #....', G: '.#### #.... #.... #..## #...# #...# .####',
  H: '#...# #...# #...# ##### #...# #...# #...#', I: '.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.', L: '#.... #.... #.... #.... #.... #.... #####',
  M: '#...# ##.## #.#.# #.#.# #...# #...# #...#', N: '#...# ##..# ##..# #.#.# #..## #..## #...#', O: '.###. #...# #...# #...# #...# #...# .###.',
  R: '####. #...# #...# ####. #.#.. #..#. #...#', S: '.#### #.... #.... .###. ....# ....# ####.', T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
  U: '#...# #...# #...# #...# #...# #...# .###.', V: '#...# #...# #...# #...# #...# .#.#. ..#..',
};
const SOLID = 0x40;
const LAMP = 0x41;
const SHAPE = 0x42; // two patterns, for the objects
const SHAPE_BYTES = [0x80, 0xc0, 0xe0, 0xf0, 0xf8, 0xfc, 0xfe, 0xff, 0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x80];

// The graphics ROM: the letters at their code less 20h, and the patterns above.
export function intellivisionGraphics(): Uint8Array {
  const out = new Uint8Array(2048);
  for (const [c, lines] of Object.entries(LETTERS)) lines.split(' ').forEach((l, k) => { out[(c.charCodeAt(0) - 32) * 8 + k] = [...l].reduce((v, d, j) => (d === '#' ? v | (0x40 >> j) : v), 0); });
  out.fill(0xff, SOLID * 8, SOLID * 8 + 8);
  out.set([0, 0x3c, 0x7e, 0x7e, 0x7e, 0x7e, 0x3c, 0], LAMP * 8);
  out.set(SHAPE_BYTES, SHAPE * 8);
  return out;
}

// Cards, as words of the System RAM: a pattern of the ROM in one of the 16 colours, on the colour stack's.
const card = (pattern: number, colour: number): number => (pattern << 3) | (colour & 7) | ((colour & 8) << 9);
const words = (text: string, colour: number, indent = Math.floor((20 - text.length) / 2)): number[] =>
  Array.from({ length: 20 }, (_, k) => card((text[k - indent] ?? ' ').charCodeAt(0) - 32, colour));
const ADVANCE = 0x2000; // the next colour of the stack from this card on
const SQUARES = 0x1000; // a card of four coloured squares: 3 bits each, the last split
const squares = (a: number, b: number, c: number, d: number): number => SQUARES | a | (b << 3) | (c << 6) | ((d & 3) << 9) | ((d & 4) << 11);
const [OFF, ON] = [0, 6]; // a lamp's colours
const STACK = [1, 3, 9, 0]; // the backgrounds
const BORDER = 4;
const CARTRIDGE_TEXT = words('FROM THE CARTRIDGE', 7);
const lamps = (name: string): number[] => words(name, 7, 1).map((w, k) => (k >= 10 && k < 18 ? card(LAMP, OFF) : w));
const NAMES = ['the title', 'the console\'s name', 'the four colours of the stack', 'the 16 colours', 'coloured squares', 'objects above', 'objects', 'objects below', 'the left controller, untouched', 'the right controller, untouched', 'the cartridge\'s text', 'the empty last row'];
const ROWS: number[][] = [
  words('UGM TEST CARD', 7),
  words('INTELLIVISION', 6),
  Array.from({ length: 20 }, (_, k) => card(0, 0) | (k % 5 === 4 ? ADVANCE : 0)),
  Array.from({ length: 20 }, (_, k) => (k < 2 || k > 17 ? 0 : card(SOLID, k - 2))),
  Array.from({ length: 20 }, (_, k) => (k < 2 || k > 17 ? 0 : squares(k & 7, (k + 2) & 7, (k * 3) & 7, (k + 5) & 7))),
  words('', 0), words('', 0), words('', 0),
  lamps('LEFT'), lamps('RIGHT'),
  CARTRIDGE_TEXT,
  words('', 0),
];

// The objects: the place of the first dot and line, by the chip's registers, and what the registers say of the rest.
type Thing = { x: number; y: number; wide: 0 | 1; tall: 0 | 1; size: number; across: 0 | 1; down: 0 | 1; colour: number };
const THINGS: Thing[] = [
  { x: 16, y: 50, wide: 0, tall: 0, size: 0, across: 0, down: 0, colour: 2 },
  { x: 32, y: 50, wide: 0, tall: 1, size: 0, across: 1, down: 0, colour: 7 },
  { x: 48, y: 50, wide: 1, tall: 0, size: 1, across: 0, down: 1, colour: 13 },
  { x: 72, y: 50, wide: 0, tall: 1, size: 1, across: 1, down: 1, colour: 6 },
  { x: 88, y: 50, wide: 1, tall: 1, size: 0, across: 0, down: 0, colour: 11 },
  { x: 112, y: 50, wide: 0, tall: 0, size: 2, across: 0, down: 0, colour: 10 },
  { x: 124, y: 52, wide: 1, tall: 0, size: 2, across: 1, down: 0, colour: 5 },
  { x: 136, y: 54, wide: 1, tall: 0, size: 1, across: 0, down: 0, colour: 8 }, // behind the one before
];
const REGISTERS = [
  ...THINGS.map((t) => t.x | 0x200 | (t.wide << 10)),
  ...THINGS.map((t) => t.y | (t.tall << 7) | (t.size << 8) | (t.across << 10) | (t.down << 11)),
  ...THINGS.map((t) => (SHAPE << 3) | (t.colour & 7) | ((t.colour & 8) << 9)),
];

const list = (all: number[]): string => Array.from({ length: Math.ceil(all.length / 20) }, (_, k) => `.word ${all.slice(20 * k, 20 * k + 20).join(', ')}`).join('\n        ');
const PROGRAM = `
        .org $1000
        J start             ; the processor's start, and a word
        NOP
interrupt:
        PSHR R0             ; 1004h: the picture chip's registers are open
        PSHR R1
        PSHR R2
        PSHR R4
        PSHR R5
        MVO R0, $20         ; show this frame
        MVI $21, R0         ; with the colour stack
        MVII #registers, R4
        CLRR R5
place:  MVI@ R4, R0
        MVO@ R0, R5
        CMPI #$18, R5
        BNEQ place
        MVII #colours, R4
        MVII #$28, R5
paint:  MVI@ R4, R0
        MVO@ R0, R5
        CMPI #$2D, R5
        BNEQ paint
        CLRR R0
        MVO R0, $30
        MVO R0, $31
        MVO R0, $32
        MVI $1FF, R0        ; the left controller, then the right
        MVII #$200 + 170, R4
        JSR R5, lamps
        MVI $1FE, R0
        MVII #$200 + 190, R4
        JSR R5, lamps
        PULR R5
        PULR R4
        PULR R2
        PULR R1
        PULR R0
        PULR R7

; The 8 lines in R0, the highest first, to lamps from R4 on.
lamps:  PSHR R5
        SWAP R0
        MVII #8, R1
lamp:   MVII #${card(LAMP, OFF)}, R2
        SLLC R0
        BC dark
        MVII #${card(LAMP, ON)}, R2
dark:   MVO@ R2, R4
        DECR R1
        BNEQ lamp
        PULR R7

start:  MVII #$300, R6
        MVII #rows, R4
        MVII #$200, R5
        MVII #240, R1
copy:   MVI@ R4, R0
        MVO@ R0, R5
        DECR R1
        BNEQ copy
        MVII #$5000, R4     ; the cartridge's text
        MVII #$2C8, R5
        MVII #20, R1
        MVI $5000, R0
        CMPI #$FFFF, R0
        BEQ none
text:   MVI@ R4, R0
        MVO@ R0, R5
        DECR R1
        BNEQ text
none:   MVII #${TONE & 0xff}, R0  ; the tone, on the first channel
        MVO R0, $1F0
        MVII #${TONE >> 8}, R0
        MVO R0, $1F4
        MVII #$3E, R0
        MVO R0, $1F8
        MVII #12, R0
        MVO R0, $1FB
        CLRR R0
        MVO R0, $1FC
        MVO R0, $1FD
        EIS
stay:   B stay

registers:
        ${list(REGISTERS)}
colours: .word ${[...STACK, BORDER].join(', ')}
rows:   ${list(ROWS.map((r, k) => (k === 10 ? words('NO CARTRIDGE', 0) : r)).flat())}
`;

// The program in the place of the EXEC.
export function intellivisionExec(): Uint8Array {
  return image1610(PROGRAM, 0x1000, 0x1000);
}

// A checksum as the Intellicart's manual has it: CRC-16 with 1021h, from FFFFh.
function checksum(bytes: number[]): number[] {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return [crc >> 8, crc & 0xff];
}
const bytesOf = (all: number[]): number[] => all.flatMap((w) => [w >> 8, w & 0xff]);

// A .rom file: its parts, each from a page of 256 words on; and for ranges of pages within a 2,048, what is allowed.
type Part = { page: number; words: number[] };
type Range = { first: number; last: number; allow: number };
function romFile(parts: Part[], ranges: Range[]): Uint8Array {
  const access = new Array<number>(16).fill(0);
  const bounds = new Array<number>(32).fill(0x07);
  for (const { first, last, allow } of ranges) {
    access[first >> 4] |= allow << (first & 8 ? 4 : 0);
    bounds[(first >> 4) + (first & 8 ? 16 : 0)] = ((first & 7) << 4) | (last & 7);
  }
  const tables = [...access, ...bounds];
  return Uint8Array.from([0xa8, parts.length, parts.length ^ 0xff,
    ...parts.flatMap((p) => { const body = [p.page, p.page + p.words.length / 256 - 1, ...bytesOf(p.words)]; return [...body, ...checksum(body)]; }),
    ...tables, ...checksum(tables)]);
}
const filled = (length: number, f: (k: number) => number): number[] => Array.from({ length }, (_, k) => f(k) & 0xffff);

// The card's cartridge.
export function intellivisionCartridge(): Uint8Array {
  return romFile([{ page: 0x50, words: [...CARTRIDGE_TEXT, ...new Array<number>(236).fill(0)] }], [{ first: 0x50, last: 0x50, allow: 1 }]);
}

// The cartridge alone. Every file's word k is mixed(k). A trial reads an address (null: no answer), or writes a word.
const mixed = (k: number): number => ((k * 0x9e37) ^ (k >> 3)) & 0xffff;
type Trial = [at: number, wanted: number | null] | [at: number, write: 'write', word: number];
type Cartridge = { name: string; file: Uint8Array; config?: string; trials: Trial[] };
const raw = (length: number): Uint8Array => Uint8Array.from(bytesOf(filled(length, mixed)));
const CARTRIDGES: Cartridge[] = [
  { name: 'words alone, 4,096 of them', file: raw(4096), trials: [[0x4fff, null], [0x5000, mixed(0)], [0x5fff, mixed(4095)], [0x6000, null], [0xd000, null], [0x5000, 'write', 1], [0x5000, mixed(0)]] },
  { name: 'words alone, 16,384 of them', file: raw(16384), trials: [[0x5000, mixed(0)], [0x6fff, mixed(8191)], [0x7000, null], [0xcfff, null], [0xd000, mixed(8192)], [0xdfff, mixed(12287)], [0xe000, null], [0xf000, mixed(12288)], [0xffff, mixed(16383)]] },
  { name: 'words with a configuration',
    file: raw(0x2000),
    config: '; words and where they go\r\n[vars]\r\nname = "$0000 - $0FFF = $9000"\r\n[mapping]\r\n$0000 - $07FF = $4800 ; the first\r\n$0800 - $0FFF = $7000 PAGE 1\r\n$1000 - $11ff = $a300\r\n'
      + '[preload]\n$1800 - $1FFF = $2000\n[memattr]\n$D000 - $D3FF = RAM 16\n$8800 - $88FF = RAM 8\n$8900 - $89FF = WOM 16\n[bankswitch]\n$6000 - $67FF\n[macro]\n$0000 - $00FF = $B000',
    trials: [[0x4800, mixed(0)], [0x4fff, mixed(0x7ff)], [0x47ff, null], [0x5000, null], [0x7000, null], [0x9000, null], [0xb000, null], [0xa2ff, null], [0xa300, mixed(0x1000)], [0xa4ff, mixed(0x11ff)], [0xa500, null],
      [0x2000, null], [0x46, 'write', 0xff20], [0x6000, mixed(0x1800)], [0x67ff, mixed(0x1fff)], [0x46, 'write', 0x25], [0x6010, mixed(0x1d10)], [0x6800, null],
      [0xd000, 'write', 0x1234], [0xd000, 0x1234], [0xd3ff, 'write', 0xffff], [0xd3ff, 0xffff], [0xd400, null], [0x8800, 'write', 0x5678], [0x8800, 0x78], [0x8900, 'write', 0x9abc], [0x8900, null], [0x46, 'write', 0x89], [0x6000, 0x9abc]] },
  { name: 'a .rom file',
    file: romFile([{ page: 0x50, words: filled(0x800, mixed) }, { page: 0x10, words: filled(0x1000, (k) => mixed(k + 0x800)) }],
      [{ first: 0x50, last: 0x57, allow: 1 }, { first: 0xd9, last: 0xda, allow: 3 }, { first: 0x80, last: 0x87, allow: 9 }, { first: 0x98, last: 0x9f, allow: 11 }, { first: 0x28, last: 0x28, allow: 7 }]),
    trials: [[0x5000, mixed(0)], [0x57ff, mixed(0x7ff)], [0x5800, null], [0x1000, null], [0x48, 'write', 0x10], [0x59, 'write', 0x14], [0x8000, mixed(0x800)], [0x87ff, mixed(0xfff)], [0x9800, mixed(0xc00)], [0x9801, 'write', 0x4321], [0x8401, 0x4321],
      [0xd8ff, null], [0xd900, 'write', 0xfedc], [0xd900, 0xfedc], [0xdaff, 0], [0xdb00, null], [0x2800, 'write', 0xfedc], [0x2800, 0xdc], [0x2900, null], [0x5001, 'write', 0], [0x5001, mixed(1)]] },
];

// The lines that the wiki's page gives for what is held, 1 where a line goes low.
const KEYS: [name: string, lines: number][] = [
  ['the upper button', 0xa0], ['the lower left button', 0x60], ['the lower right button', 0xc0],
  ['1', 0x81], ['2', 0x41], ['3', 0x21], ['4', 0x82], ['5', 0x42], ['6', 0x22], ['7', 0x84], ['8', 0x44], ['9', 0x24], ['Clear', 0x88], ['0', 0x48], ['Enter', 0x28],
];
const DISC = [0x04, 0x14, 0x16, 0x06, 0x02, 0x12, 0x13, 0x03, 0x01, 0x11, 0x19, 0x09, 0x08, 0x18, 0x1c, 0x0c]; // clockwise from up

const PALETTE = [0x000000, 0x002dff, 0xff3d10, 0xc9cfab, 0x386b3f, 0x00a756, 0xfaea50, 0xfffcff, 0xbdacc8, 0x24b8ff, 0xffb41f, 0x546e00, 0xff4e57, 0xa496ff, 0x75cc80, 0xb51a58];
const [WIDTH, HEIGHT, LEFT, TOP] = [192, 240, 13, 24];

// The picture that the card means, as the number of each dot's colour. An object's x of 8 and y of 8 are the first card's
// corner; the last column of the cards is one dot narrower.
function drawing(): Uint8Array {
  const graphics = intellivisionGraphics();
  const out = new Uint8Array(WIDTH * HEIGHT).fill(BORDER);
  const dot = (x: number, y: number, c: number): void => { if (x >= LEFT && x < LEFT + 159 && y >= TOP && y < TOP + 192) out[y * WIDTH + x] = c; };
  let stack = 0;
  ROWS.forEach((row, r) => row.forEach((w, c) => {
    const four = (w & 0x1800) === SQUARES;
    if (!four && w & ADVANCE) stack = (stack + 1) & 3;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
      const back = STACK[stack];
      let colour = back;
      if (four) {
        const part = [w & 7, (w >> 3) & 7, (w >> 6) & 7, ((w >> 9) & 3) | ((w >> 11) & 4)][(y >> 3) * 2 + (x >> 2)];
        if (part !== 7) colour = part;
      } else if ((graphics[(w >> 3 & 0xff) * 8 + (y >> 1)] >> (7 - x)) & 1) colour = (w & 7) | ((w >> 9) & 8);
      dot(LEFT + 8 * c + x, TOP + 16 * r + y, colour);
    }
  }));
  for (const t of [...THINGS].reverse()) {
    const lines = t.tall ? 16 : 8;
    for (let y = 0; y < lines << t.size; y++) for (let x = 0; x < 8 << t.wide; x++) {
      const line = y >> t.size;
      const bits = SHAPE_BYTES[t.down ? lines - 1 - line : line];
      const across = x >> t.wide;
      if ((bits >> (t.across ? across : 7 - across)) & 1) dot(LEFT + t.x - 8 + x, TOP + 2 * (t.y - 8) + y, t.colour);
    }
  }
  return out;
}

export const intellivisionTestCard: Check = {
  id: 'intellivision-test-card',
  machine: 'intellivision',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(INTELLIVISION_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures }); };
    const s = new Session(elaborate(files, 'intellivision'), wasm);
    s.load('exec_rom', intellivisionExec());
    s.load('graphics_rom', intellivisionGraphics());
    s.load('cartridge', intellivisionCartridge());
    // Stick and keys: at rest a stick is at 128.
    const hold = (side: string, held: number, across = 128, down = 128): void => {
      s.setInput(`hand_${side}`, BigInt(held));
      s.setInput(`${side}_across`, BigInt(across));
      s.setInput(`${side}_down`, BigInt(down));
    };
    const show = (): Uint8Array => {
      const f = s.run(3 * FRAME).frames.at(-1)!;
      return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, k) => PALETTE.indexOf((f.rgba[4 * k] << 16) | (f.rgba[4 * k + 1] << 8) | f.rgba[4 * k + 2]));
    };
    hold('left', 0);
    hold('right', 0);
    s.run(6 * FRAME);
    const picture = show();
    const wanted = drawing();
    const differ = (from: number, to: number, cards: boolean): string[] => {
      const out: string[] = [];
      for (let y = from; y < to; y++) for (let x = 0; x < WIDTH; x++) {
        const inside = x >= LEFT && x < LEFT + 159 && y >= TOP && y < TOP + 192;
        const k = y * WIDTH + x;
        if (inside === cards && picture[k] !== wanted[k]) out.push(`(${x}, ${y}) has colour ${picture[k]}, not ${wanted[k]}`);
      }
      return out.slice(0, 3);
    };
    NAMES.forEach((name, r) => judge(name, differ(TOP + 16 * r, TOP + 16 * r + 16, true)));
    judge('the border', differ(0, HEIGHT, false));
    // The lines of a controller by its lamps, the highest first.
    const lines = (f: Uint8Array, row: number): number => Array.from({ length: 8 }, (_, k) => (f[(TOP + 16 * row + 8) * WIDTH + LEFT + 80 + 8 * k + 4] === ON ? 0x80 >> k : 0)).reduce((a, b) => a | b, 0);
    const pressed = (id: string, side: string, want: number): void => {
      const f = show();
      const got = [lines(f, 8), lines(f, 9)];
      const all = side === 'left' ? [want, 0] : [0, want];
      judge(id, got[0] === all[0] && got[1] === all[1] ? [] : [`left ${got[0].toString(16)}h, right ${got[1].toString(16)}h, not ${all.map((v) => `${v.toString(16)}h`).join(' and ')}`]);
      hold(side, 0);
    };
    for (const side of ['left', 'right']) {
      KEYS.forEach(([name, want], k) => { hold(side, 16 << k); pressed(`${side}: ${name}`, side, want); });
      ([['up', 1, 0], ['up and right', 9, 2], ['right', 8, 4], ['down and right', 10, 6], ['down', 2, 8], ['down and left', 6, 10], ['left', 4, 12], ['up and left', 5, 14]] as const)
        .forEach(([name, held, d]) => { hold(side, held); pressed(`${side}: disc ${name}`, side, DISC[d]); });
      for (let d = 0; d < 16; d++) {
        const turn = (d * Math.PI) / 8;
        hold(side, 0, Math.round(128 + 100 * Math.sin(turn)), Math.round(128 - 100 * Math.cos(turn)));
        pressed(`${side}: the stick ${d} sixteenths of a turn from up`, side, DISC[d]);
      }
    }
    // The tone: the rising crossings of the samples' mean, over the time from the first to the last.
    const samples = s.run(HZ).audio[0].channels[0];
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    const rises = [...samples.keys()].filter((i) => i > 0 && samples[i - 1] < mean && samples[i] >= mean);
    const hz = rises.length > 1 ? ((rises.length - 1) * HZ) / 8 / (rises.at(-1)! - rises[0]) : 0;
    const want = HZ / (16 * TONE);
    judge(`the tone: ${want.toFixed(2)} Hz`, Math.abs(hz - want) <= 1 ? [] : [`${hz.toFixed(2)} Hz`]);

    const alone = elaborate(files, 'intellivision_cartridge');
    for (const c of CARTRIDGES) {
      const { machine: m } = new Session(alone, wasm);
      const store = (memory: string, bytes: Uint8Array): void => { m.writeMemory(m.memSlot(memory), Uint32Array.from(bytes)); };
      store('file', c.file);
      m.setReg('length', BigInt(c.file.length));
      if (c.config !== undefined) {
        store('config', new TextEncoder().encode(c.config));
        m.setReg('config_length', BigInt(c.config.length));
      }
      const wrong: string[] = [];
      let ticks = 0;
      for (m.settle(); m.signal('ready') === 0n && ticks < 20000; ticks++) { m.clock(); m.settle(); }
      if (ticks === 20000) wrong.push('it is not ready after 20,000 ticks');
      for (const [at, what, word] of c.trials) {
        m.setInput('at', BigInt(at));
        if (what === 'write') {
          m.setInput('din', BigInt(word!));
          m.setInput('write', 1n);
          m.settle();
          m.clock();
          m.setInput('write', 0n);
          continue;
        }
        m.settle();
        const got = m.signal('has') === 0n ? null : Number(m.signal('dout'));
        const told = (v: number | null): string => (v === null ? 'no answer' : `${v.toString(16)}h`);
        if (got !== what) wrong.push(`${at.toString(16)}h gives ${told(got)}, not ${told(what)}`);
      }
      judge(`the cartridge: ${c.name}`, wrong);
    }
    return { check: this.id, unit: 'part', items };
  },
};
