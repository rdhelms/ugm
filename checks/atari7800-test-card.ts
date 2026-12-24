// UGM's test card for the Atari 7800 (machines/atari7800, root atari7800): a cartridge of 128 KiB with banks, 16 KiB of RAM
// and a POKEY at 0450h, which this file assembles (test/asm6502.ts), under UGM's licence. Its picture is 14 bands of 16
// lines, some of them empty, each with the read mode that an interrupt at its start sets:
//   the words of TITLE, from characters; then BANDS, objects whose bytes are PATTERN in each of MARIA's six modes; objects
//   that overlap, and leave the line on the right and come in on the left; eight squares whose bytes the program
//   copies from the eight banks of the ROM to the cartridge's RAM; and 19 lamps, lit while the direction, button or
//   switch that each stands for is held.
// It holds a tone of the TIA; while Select is held, it holds one of the POKEY instead, and drives the 6532's port B so that
// the consoles' one-button triggers stay off.
//
// The check runs the card from power-on on the WebAssembly tier (src/wasm.ts) and judges:
// - each band: every dot of its lines, as this file's own drawing of the card's tables gives it, by the rules that
//   machines/maria/maria.ugm states, in the colours of machines/atari7800/atari7800.ugm's table;
// - the lamps, with each direction, button and switch held, alone;
// - the two tones, within 1 Hz of 3 579 545 Hz / 114 / (2 * (31 + 1)) and of 1 789 773 Hz / 28 / (2 * (71 + 1)).

import { assemble, image } from '../test/asm6502.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const ATARI7800_FILES = ['atari7800/atari7800.ugm', 'atari7800/cartridge.ugm', 'maria/maria.ugm', 'mos6502/mos6502.ugm', 'tia/tia.ugm', 'mos6532/mos6532.ugm', 'pokey/pokey.ugm'].map((f) => `machines/${f}`);
const FRAME = 454 * 263; // ticks
const HZ = 7159090;
const [WIDTH, HEIGHT, BAND, BYTES] = [320, 224, 16, 16384];

// The colours: the background, then the colours 1 to 3 of each palette.
const BACKGROUND = 0x00;
const PALETTES = [[0x46, 0x4a, 0x4e], [0x02, 0x04, 0x05], [0x1a, 0x1c, 0x1f], [0x94, 0x98, 0x9c], [0xc4, 0xc8, 0xcc], [0x26, 0x2a, 0x2e], [0x64, 0x68, 0x6c], [0x0a, 0x0c, 0x0f]];

// The graphics: byte `column` of row `row`, from the top, at C000h + column on the page 15 - row.
const LETTERS: Record<string, string> = {
  A: '.###. #...# #...# ##### #...# #...# #...#', C: '.#### #.... #.... #.... #.... #.... .####', D: '####. #...# #...# #...# #...# #...# ####.',
  E: '##### #.... #.... ####. #.... #.... #####', G: '.#### #.... #.... #..## #...# #...# .####', M: '#...# ##.## #.#.# #.#.# #...# #...# #...#',
  R: '####. #...# #...# ####. #.#.. #..#. #...#', S: '.#### #.... #.... .###. ....# ....# ####.', T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
  U: '#...# #...# #...# #...# #...# #...# .###.', ' ': '..... ..... ..... ..... ..... ..... .....',
};
const TITLE = 'UGM TEST CARD';
const FONT = 64; // the first letter's column
const SOLID = 63;
const CODES = Object.keys(LETTERS);
const graphics = (row: number, column: number): number => {
  if (column < SOLID) return (column * 27 + (row >> 2) * 9) & 0xff; // PATTERN
  if (column === SOLID) return row > 1 && row < 14 ? 0xff : 0;
  const line = LETTERS[CODES[column - FONT]]?.split(' ')[(row >> 1) - 1] ?? '.....';
  return [...line].reduce((v, c, k) => (c === '#' ? v | (0x40 >> k) : v), 0);
};
// A byte of the ROM's bank `bank`, which the program copies to row `row` of a square.
const banked = (bank: number, row: number): number => (((bank + 1) * 0x1d) ^ (row * 0x11)) & 0xff;

type Thing = { at: number; column: number; bytes: number; palette: number; two?: boolean }; // at: in cells; two: write mode 1
type Band = { name: string; mode: number; list: Thing[] };
const row = (n: number, f: (k: number) => Thing): Thing[] => Array.from({ length: n }, (_, k) => f(k));
const sorts = (two: boolean): Thing[] => row(two ? 4 : 8, (k) => ({ at: (two ? 6 + 37 * k : 6 + 18 * k), column: two ? 16 * k : 7 * k, bytes: two ? 14 : 4, palette: two ? 4 * (k & 1) : k, two }));
const EMPTY: Band = { name: '', mode: 0, list: [] };
const BANDS: Band[] = [
  EMPTY,
  { name: 'the title', mode: 3, list: [{ at: (160 - 4 * TITLE.length) >> 1, column: -1, bytes: TITLE.length, palette: 7 }] },
  EMPTY,
  { name: '160A', mode: 0, list: sorts(false) }, { name: '160B', mode: 0, list: sorts(true) },
  { name: '320A', mode: 3, list: sorts(false) }, { name: '320B', mode: 2, list: sorts(true) },
  { name: '320C', mode: 3, list: sorts(true) }, { name: '320D', mode: 2, list: sorts(false) },
  { name: 'objects that overlap and cross the edges', mode: 0, list: [
    { at: 20, column: 0, bytes: 12, palette: 3 }, { at: 30, column: 20, bytes: 12, palette: 2 }, { at: 148, column: 5, bytes: 6, palette: 0 }, { at: 246, column: 9, bytes: 6, palette: 6, two: true }] },
  { name: 'the ROM\'s banks', mode: 0, list: row(8, (k) => ({ at: 12 + 18 * k, column: 256 + k, bytes: 1, palette: 4 })) },
  EMPTY,
  { name: 'the lamps', mode: 0, list: row(19, (k) => ({ at: 5 + 8 * k, column: SOLID, bytes: 1, palette: 1 })) },
  EMPTY,
];
const LAMPS = BANDS.length - 2;
const LIT = 2; // the palette of a lamp that is lit

// The lamps: where the program reads each, and what the byte's bit is while it is held. Those of a console's trigger,
// which either button pulls low, stand after a controller's buttons.
const READ: [address: number, bit: number, held: 0 | 1][] = [
  ...[0x10, 0x20, 0x40, 0x80].map((b): [number, number, 0] => [0x280, b, 0]), [0x09, 0x80, 1], [0x08, 0x80, 1], [0x0c, 0x80, 0],
  ...[0x01, 0x02, 0x04, 0x08].map((b): [number, number, 0] => [0x280, b, 0]), [0x0b, 0x80, 1], [0x0a, 0x80, 1], [0x0d, 0x80, 0],
  ...[0x01, 0x02, 0x08, 0x40, 0x80].map((b): [number, number, 0] => [0x282, b, 0]),
];

function source(): string {
  const lists: number[] = [];
  const headers: string[] = [];
  let at = 0x1900;
  const bytes = (...b: number[]): void => { headers.push(` .byte ${b.join(', ')}`); at += b.length; };
  for (const band of BANDS) {
    lists.push(at);
    for (const o of band.list) {
      const shape = (o.palette << 5) | (32 - o.bytes);
      const place = o.column >= 256 ? 0x4000 + o.column - 256 : 0xc000 + o.column;
      if (o.column < 0) bytes(0x00, 0x60, 0x1c, shape, o.at); // the characters' numbers, at 1C00h
      else bytes(place & 0xff, o.two ? 0xc0 : 0x40, place >> 8, shape, o.at);
    }
    bytes(0, 0);
  }
  const blank = lists[0];
  const entry = (flags: number, list: number): string => ` .byte ${flags}, ${list >> 8}, ${list & 0xff}`;
  return `
        .org $C000
${Array.from({ length: BAND }, (_, k) => ` .byte ${Array.from({ length: 256 }, (_, c) => graphics(BAND - 1 - k, c)).join(', ')}`).join('\n')}
        .org $D000
start:  SEI
        CLD
        LDA #$07
        STA $01
        LDA #$7F
        STA $3C
        LDX #$FF
        TXS
        INX
copy:   LDA data,X
        STA $1800,X
        LDA data+256,X
        STA $1900,X
        LDA data+512,X
        STA $1A00,X
        INX
        BNE copy
        LDX #${TITLE.length - 1}
letter: LDA title,X
        STA $1C00,X
        DEX
        BPL letter
        LDX #31
colour: LDA colours,X
        STA $20,X
        DEX
        BPL colour
        LDA #7          ; from each bank, 16 bytes to the RAM at 4000h, a page each
        STA $80
bank:   LDA $80
        STA $8000
        LDA #$4F
        STA $82
        LDA $80
        STA $81
        LDX #0
        LDY #0
square: LDA $A000,X
        STA ($81),Y
        DEC $82
        INX
        CPX #16
        BNE square
        DEC $80
        BPL bank
        LDA #$C0
        STA $34
        LDA #$18
        STA $2C
        LDA #$00
        STA $30
        STA $281        ; the sticks are inputs
        STA $282
        LDA #4          ; the TIA's tone
        STA $15
        LDA #31
        STA $17
        LDA #3          ; the POKEY's
        STA $45F
        LDA #71
        STA $450
        LDA #0
        STA $458
        STA $85
picture: BIT $28
        BMI picture
blank:  BIT $28
        BPL blank
        LDA #0
        STA $86         ; the band that the next interrupt starts
        LDA #$40
        STA $3C
        LDX #${READ.length - 1}
lamp:   LDA lows,X
        STA $83
        LDA highs,X
        STA $84
        LDY #0
        LDA ($83),Y
        EOR held,X
        AND bits,X
        BEQ dark
        LDA #${(LIT << 5) | 31}
        BNE show
dark:   LDA #${(1 << 5) | 31}
show:   LDY places,X
        STA ${lists[LAMPS]},Y
        DEX
        BPL lamp
        LDA $282        ; Select
        AND #2
        BEQ other
        LDA #8
        STA $19
        LDA #0
        STA $451
        STA $283
        BEQ picture
other:  LDA #0
        STA $19
        LDA #$A8
        STA $451
        LDA #$14
        STA $283
        JMP picture

band:   PHA
        TXA
        PHA
        LDX $86
        LDA modes,X
        STA $24
        STA $24
        STA $3C
        INC $86
        PLA
        TAX
        PLA
        RTI
none:   RTI

title:  .byte ${[...TITLE].map((c) => FONT + CODES.indexOf(c)).join(', ')}
colours: .byte ${Array.from({ length: 32 }, (_, k) => (k % 4 ? PALETTES[k >> 2][k % 4 - 1] : BACKGROUND)).map((c, k) => (c)).join(', ')}
modes:  .byte ${BANDS.map((b) => 0x40 | b.mode).join(', ')}
lows:   .byte ${READ.map(([a]) => a & 0xff).join(', ')}
highs:  .byte ${READ.map(([a]) => a >> 8).join(', ')}
bits:   .byte ${READ.map(([, b]) => b).join(', ')}
held:   .byte ${READ.map(([, , h]) => (h ? 0 : 0xff)).join(', ')}
places: .byte ${READ.map((_, k) => 5 * k + 3).join(', ')}
data:
${entry(8, blank)}
${lists.map((l) => entry(0x80 | (BAND - 1), l)).join('\n')}
${entry(15, blank)}
        .org data+256
${headers.join('\n')}
        .org $FFF8
        .word $FFFF, band, start, none
`;
}

export function atari7800TestCard(): Uint8Array {
  const program = image(assemble(source()), 0xc000, 0x10000, 0xff);
  const out = new Uint8Array(128 + 8 * BYTES);
  out.set([1, ...new TextEncoder().encode('ATARI7800'.padEnd(16, '\0') + 'UGM TEST CARD')]);
  out.set([0, 2, 0, 0, 0, 0x46, 1, 1, 0], 49); // 128 KiB, the board, two joysticks, NTSC
  out.set(program, 128 + 7 * BYTES);
  for (let bank = 0; bank < 8; bank++) for (let r = 0; r < BAND; r++) out[128 + bank * BYTES + 0x2000 + r] = banked(bank, r);
  return out;
}

// The colours that MARIA gives for the lines of a band, with the lamps of `lit` lit.
function drawn(band: Band, lit: readonly number[]): Uint8Array {
  const out = new Uint8Array(WIDTH * BAND);
  for (let y = 0; y < BAND; y++) {
    const cells = new Uint8Array(256); // of palette * 4 + colour
    band.list.forEach((o, n) => {
      const palette = o.column === SOLID && lit.includes(n) ? LIT : o.palette;
      for (let k = 0; k < o.bytes; k++) {
        const b = o.column < 0 ? graphics(y, FONT + CODES.indexOf(TITLE[k])) : o.column >= 256 ? banked(o.column - 256, y) : graphics(y, o.column + k);
        const colours = o.two
          ? [[(b >> 2) & 3, b >> 6], [b & 3, (b >> 4) & 3]].map(([p, c]) => ((palette & 4) << 2) | (p << 2) | c)
          : [6, 4, 2, 0].map((s) => (palette << 2) | ((b >> s) & 3));
        colours.forEach((c, i) => { if (c & 3) cells[(o.at + k * colours.length + i) & 0xff] = c; });
      }
    });
    for (let x = 0; x < WIDTH; x++) {
      const c = cells[x >> 1];
      const [b4, b3, b2, b1, b0] = [4, 3, 2, 1, 0].map((s) => (c >> s) & 1);
      const left = x % 2 === 0;
      const v = band.mode === 0 ? c : band.mode === 2 ? (b4 << 4) | ((left ? b1 : b0) << 1) | (left ? b3 : b2) : (c & 0x1c) | ((left ? b1 : b0) << 1);
      out[y * WIDTH + x] = v & 3 ? PALETTES[v >> 2][(v & 3) - 1] : BACKGROUND;
    }
  }
  return out;
}

export const atari7800TestCardCheck: Check = {
  id: 'atari7800-test-card',
  machine: 'atari7800',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(ATARI7800_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const table = /MARIA_PALETTE: u24\[256\] = \[([^\]]*)\]/.exec(sources[0].text)![1].match(/0x\w+/g)!.map(Number);
    const s = new Session(elaborate(sources, 'atari7800'), wasm);
    s.load('cartridge', atari7800TestCard());
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures }); };
    const show = (port: string, v: number): Uint8ClampedArray | Uint8Array => {
      for (const p of ['pad1', 'pad2', 'switches']) s.setInput(p, BigInt(p === port ? v : 0));
      return s.run(3 * FRAME).frames.at(-1)!.rgba;
    };
    const wrong = (rgba: Uint8ClampedArray | Uint8Array, n: number, lit: readonly number[]): string[] => {
      const out: string[] = [];
      drawn(BANDS[n], lit).forEach((c, i) => {
        const at = 4 * (n * BAND * WIDTH + i);
        const got = (rgba[at] << 16) | (rgba[at + 1] << 8) | rgba[at + 2];
        if (got !== table[c]) out.push(`(${i % WIDTH}, ${n * BAND + Math.floor(i / WIDTH)}) is ${got.toString(16)}, not ${table[c].toString(16)}`);
      });
      return out.slice(0, 3);
    };
    // The tone: the rising crossings of the samples' mean, over the time from the first to the last.
    const tone = (id: string, want: number): void => {
      const samples = s.run(HZ).audio[0].channels[0];
      const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
      const rises = [...samples.keys()].filter((i) => i > 0 && samples[i - 1] < mean && samples[i] >= mean);
      const hz = rises.length > 1 ? ((rises.length - 1) * HZ) / 148 / (rises.at(-1)! - rises[0]) : 0;
      judge(`${id}: ${want.toFixed(2)} Hz`, Math.abs(hz - want) <= 1 ? [] : [`${hz.toFixed(2)} Hz`]);
    };
    const still = show('', 0);
    BANDS.forEach((b, n) => { if (b !== EMPTY) judge(b.name, wrong(still, n, [])); });
    judge('the bands with nothing in them', BANDS.flatMap((b, n) => (b === EMPTY ? wrong(still, n, []) : [])));
    tone('the TIA\'s tone', HZ / 2 / 114 / 64);
    for (const [port, first] of [['pad1', 0], ['pad2', 7]] as const) {
      ['up', 'down', 'left', 'right', 'the left button', 'the right button'].forEach((name, k) => {
        judge(`${name} of controller ${port === 'pad1' ? 1 : 2}`, wrong(show(port, 1 << k), LAMPS, k < 4 ? [first + k] : [first + k, first + 6]));
      });
    }
    ['Reset', 'Select', 'Pause', 'the left difficulty switch', 'the right difficulty switch'].forEach((name, k) => judge(name, wrong(show('switches', 1 << k), LAMPS, [14 + k])));
    s.setInput('pad1', 0x10n);
    s.setInput('switches', 2n);
    judge('the left button with port B driven', wrong(s.run(3 * FRAME).frames.at(-1)!.rgba, LAMPS, [4, 15]));
    tone('the POKEY\'s tone', HZ / 4 / 28 / 144);
    return { check: this.id, unit: 'part', items };
  },
};
