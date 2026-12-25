// UGM's own cartridge for the Emerson Arcadia 2001 (machines/arcadia-2001), and the check that the machine shows what the
// cartridge means and sounds as it means.
//
// As it starts, the cartridge tries the console's memory, the rows that the 2637 tells while it draws, and what it tells
// of the objects. Then it shows one of three pages: the first has all characters, and in hexadecimal digits the number of
// the first trial that fails, or 00, what the objects touch, the keys, the sticks and the cartridge's own parts; A shows
// the board mode with blocks, in the opposite colours, and B blocks only, whose rows the cartridge moves one by one. A key
// on the left plays a tone of its own, one on the right a noise, and Start makes them less loud.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FONT } from './neo-geo-pocket-rom.ts';
import { assembleS2650 } from './s2650-asm.ts';

export const ARCADIA_2001_FILES = ['machines/arcadia-2001/arcadia_2001.ugm', 'machines/s2637/s2637.ugm', 'machines/s2650/s2650.ugm', 'machines/kit/font.ugm'];
const LINE = 227;

// A page: 26 rows of characters, the chip's registers, and the objects' places. `graphics`, `background`, `looks` and `scroll`
// are as programmed.
type Page = { screen: number[]; graphics: number; background: number; board: boolean; looks: [number, number]; down: number; moved: number; places: number[]; flag: boolean };
const code = (c: string): number => (c === ' ' ? 0 : /\d/.test(c) ? 0x10 + Number(c) : 0x1a + c.charCodeAt(0) - 65);
const text = (s: string): number[] => [...s.padEnd(16)].map(code);
const count = (n: number, from: number): number[] => Array.from({ length: n }, (_, k) => (from + k) & 255);
const mixed = (n: number, step: number): number[] => Array.from({ length: n }, (_, k) => (k * step + (k >> 4) * 11 + 5) & 255);
const WHITE = 0;
const BLACK = 7;
const PAGES: Page[] = [
  {
    screen: [...text(''), ...text(' ARCADIA 2001'), ...text('').map((c) => c | 0x40), ...text(''), ...Array<number>(80).fill(0), ...text(''),
      ...count(256, 0), ...text('')].slice(0, 416),
    graphics: 0x40, background: 0x80 | BLACK, board: false, looks: [0x80 | 3 << 3 | 5, 0x40 | 1 << 3 | 6], down: 0xed, moved: 0,
    places: [160, 60, 158, 65, 96, 142, 92, 150], flag: false,
  },
  {
    screen: [...count(64, 0), ...count(16, 0x70), 0xc0, ...mixed(15, 29), ...mixed(48, 53).map((c, k) => (k % 16 === 0 ? 0x81 : c)), 0x40, ...count(15, 0xb1), ...count(48, 0xe0), ...Array<number>(208).fill(3)],
    graphics: 2 << 3 | 6, background: 5 << 3 | 1, board: true, looks: [4 << 3 | 1, 0xc0 | WHITE << 3 | 2], down: 0xe5, moved: 5,
    places: [200, 44, 190, 170, 90, 100, 84, 104], flag: true,
  },
  {
    screen: mixed(416, 37), graphics: 0x80, background: 0x88 | 4, board: false, looks: [6 << 3 | 1, 3 << 3 | 2], down: 0xc8, moved: 0,
    places: [150, 90, 142, 94, 40, 20, 0, 80], flag: false,
  },
];
const LATER = 0x88 | 6; // the third page's background from the end of its field on, though the cartridge sets it in the field
const DOTS = [
  0x3c, 0x42, 0xa5, 0x81, 0xa5, 0x99, 0x42, 0x3c, 0x18, 0x3c, 0x7e, 0xff, 0xff, 0x7e, 0x3c, 0x18, 0xff, 0x81, 0xbd, 0xa5, 0xa5, 0xbd, 0x81, 0xff,
  0x01, 0x03, 0x07, 0x0f, 0x1f, 0x3f, 0x7f, 0xff, 0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55, 0xcc, 0xcc, 0x33, 0x33, 0xcc, 0xcc, 0x33, 0x33,
  0x18, 0x18, 0x18, 0xff, 0xff, 0x18, 0x18, 0x18, 0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81,
];
const SHOWN = 4; // the first row of the numbers, of which each has four characters
const volume = (p: Page): number => p.moved << 5;
const pitch = (p: Page): number => (p.board ? 0x80 : 0);

const bytes = (list: number[]): string => Array.from({ length: Math.ceil(list.length / 16) }, (_, k) => `        DEFB ${list.slice(16 * k, 16 * k + 16).join(',')}`).join('\n');
const PROGRAM = `
        BCTA,UN start
        RETC,UN
start:  PPSU 0x20
        CPSU 0x47
        CPSL 0xFF
        PPSL 0x02               ; compare without signs
        EORZ R0
        STRA,R0 0x18FE
; Trial 1: the memory that no picture uses, and the same through its other addresses.
        LODI,R3 48
one:    LODZ R3
        ADDI,R0 7
        STRA,R0 0x1ACF,R3
        BDRR,R3 one
        LODI,R3 32
one2:   LODZ R3
        ADDI,R0 99
        STRA,R0 0x1CCF,R3
        BDRR,R3 one2
        LODI,R3 48
one3:   LODA,R0 0x16CF,R3
        SUBI,R0 7
        COMZ R3
        BCFA,EQ failed1
        BDRR,R3 one3
        LODI,R3 32
one4:   LODA,R0 0x18CF,R3
        SUBI,R0 99
        COMZ R3
        BCFA,EQ failed1
        BDRR,R3 one4
; Trial 2: the rows that the chip tells in a picture of 26, from the end of one VRST to the beginning of the next.
        LODI,R0 0xED
        STRA,R0 0x18FC
        LODI,R0 0x40
        STRA,R0 0x19F8
        LODI,R0 0x80
        STRA,R0 0x19F9
        BSTA,UN ends
        BSTA,UN shows
        BSTA,UN ends
        LODA,R0 0x18FF
        COMI,R0 0xFF
        BCFA,EQ failed2
        BSTA,UN shows
        LODI,R1 0
        LODI,R2 0xFF
two:    LODA,R0 0x18FF
        COMZ R2
        BCTR,EQ same
        STRZ R2
        STRA,R0 0x1ACF,R1,+
same:   TPSU 0x80
        BCFR,EQ two
        COMI,R1 28              ; those of the field, FD, and FF as VRST begins, or not yet that
        BCFA,LT failed2
two2:   LODA,R0 rows-1,R1
        COMA,R0 0x1ACF,R1
        BCFA,EQ failed2
        BDRR,R1 two2
        BCTR,UN three
rows:
${bytes([...count(13, 0xf0), ...count(13, 0xf0), 0xfd, 0xff])}
; Trial 3: two objects on each other and on a character are told after the picture, once, and not after the next VRST;
; and the sticks are not measured while the picture is drawn.
three:  LODI,R3 208
        LODI,R0 3
three2: STRA,R0 0x17FF,R3
        BDRR,R3 three2
        LODI,R3 64
three3: LODA,R0 dots-1,R3
        STRA,R0 0x197F,R3
        BDRR,R3 three3
        LODI,R0 150
        STRA,R0 0x18F0
        STRA,R0 0x18F1
        STRA,R0 0x18F2
        STRA,R0 0x18F3
        EORZ R0
        STRA,R0 0x18F4
        STRA,R0 0x18F6
        BSTA,UN ends
        BSTA,UN shows
        LODA,R0 0x19FE
        COMI,R0 0xFF
        BCFA,EQ failed3
        BSTA,UN ends
        LODA,R0 0x19FC
        COMI,R0 0xFC
        BCFA,EQ failed3
        LODA,R0 0x19FC
        COMI,R0 0xFF
        BCFA,EQ failed3
        LODA,R0 0x19FD
        COMI,R0 0xFE
        BCFA,EQ failed3
        LODA,R0 0x19FD
        COMI,R0 0xFF
        BCFA,EQ failed3
        BSTA,UN shows
        BSTA,UN ends
        BSTA,UN shows
        LODA,R0 0x19FC
        COMI,R0 0xFF
        BCFA,EQ failed3
        LODA,R0 0x19FD
        COMI,R0 0xFF
        BCFA,EQ failed3
        EORZ R0
        BCTR,UN card
failed1: LODI,R0 0x11
        BCTR,UN card
failed2: LODI,R0 0x22
        BCTR,UN card
failed3: LODI,R0 0x33

; 18D0: the numbers that the first page shows. 18E1 the page, 18E2 which way the sticks are measured, 18E8 to 18EB the
; page's places in the cartridge.
card:   STRA,R0 0x18D0
        LODI,R0 0xFF
        STRA,R0 0x18E1
        EORZ R0
        STRA,R0 0x18E2
        LODA,R0 *part1
        STRA,R0 0x18DE
        LODA,R0 *part2
        STRA,R0 0x18DF
        LODA,R0 *part3
        STRA,R0 0x18E0

picture: BSTA,UN shows
        LODA,R0 0x18E1
        COMI,R0 2
        BCFA,EQ still
; The third page: the next row's place across is set in each row, and in the fourth another background.
        LODI,R3 0
wait:   LODA,R0 0x18FF
        ANDI,R0 0x0F
        COMZ R3
        BCFR,EQ wait
        ADDI,R3 1
        LODZ R3
        RRR,R0
        RRR,R0
        RRR,R0
        ANDI,R0 0xE0
        STRZ R1
        LODA,R0 0x18FE
        ANDI,R0 0x1F
        IORZ R1
        STRA,R0 0x18FE
        COMI,R3 4
        BCFR,EQ rows3
        LODI,R0 ${LATER}
        STRA,R0 0x19F9
rows3:  COMI,R3 13
        BCFR,EQ wait
still:  BSTA,UN ends
        LODA,R0 0x19FC
        STRA,R0 0x18D1
        LODA,R0 0x19FD
        STRA,R0 0x18D2
        LODA,R3 0x18E2          ; the sticks, down and across in turn
        LODA,R0 0x19FF
        STRA,R0 0x18D4,R3
        LODA,R0 0x19FE
        STRA,R0 0x18D6,R3
        LODI,R0 1
        EORZ R3
        STRA,R0 0x18E2
        BSTA,UN set
; The keys: the console's choose the page.
        LODA,R0 0x1908
        STRA,R0 0x18D3
        LODI,R3 0
        TMI,R0 0x02
        BCFR,EQ not_a
        LODI,R3 1
not_a:  TMI,R0 0x04
        BCFR,EQ not_b
        LODI,R3 2
not_b:  LODZ R3
        COMA,R0 0x18E1
        BCTR,EQ keys
        STRA,R0 0x18E1
        BSTA,UN page
        BSTA,UN ends
        BSTA,UN set
; A key's column, from 0, and its bit make its pitch.
keys:   LODI,R1 0
        LODI,R3 6
column: LODZ R3
        COMI,R0 4
        BCTR,LT left
        ADDI,R0 1               ; the columns on the right are 4 to 6
left:   STRZ R2
        LODA,R0 0x18FF,R2
        STRA,R0 0x18D7,R3
        ANDI,R0 0x0F
        BCTR,EQ next
        STRZ R1
        LODZ R3
        RRL,R0
        RRL,R0
        RRL,R0
        RRL,R0
        IORZ R1
        STRZ R1
next:   BDRR,R3 column
        LODA,R0 0x18FE          ; how loud, and the tone or the noise
        ANDI,R0 0xE0
        COMI,R1 0
        BCTR,EQ quiet
        IORI,R0 0x07
        COMI,R1 0x40
        BCTR,LT tone
        IORI,R0 0x10
        BCTR,UN loud
tone:   IORI,R0 0x08
loud:   LODA,R3 0x18D3
        ANDI,R3 0x01
        BCTR,EQ quiet
        ANDI,R0 0xFB
quiet:  STRA,R0 0x18FE
        LODA,R0 0x18FD
        ANDI,R0 0x80
        IORZ R1
        STRA,R0 0x18FD
        LODA,R0 0x18E1
        BCFA,EQ picture
; The first page's numbers.
        LODI,R3 0
        LODI,R2 0
number: LODA,R0 0x18D0,R3
        STRZ R1
        RRR,R0
        RRR,R0
        RRR,R0
        RRR,R0
        ANDI,R0 0x0F
        ADDI,R0 0x10
        STRA,R0 ${0x1800 + 16 * SHOWN},R2
        LODZ R1
        ANDI,R0 0x0F
        ADDI,R0 0x10
        STRA,R0 ${0x1801 + 16 * SHOWN},R2
        ADDI,R2 4
        ADDI,R3 1
        COMI,R3 17
        BCFR,EQ number
        BCTA,UN picture

; A page's characters.
page:   RRL,R3
        RRL,R3
        LODI,R2 4
page2:  LODA,R0 pages,R3
        ADDI,R3 1
        STRA,R0 0x18E8,R2,-
        BRNR,R2 page2
        LODI,R3 208
page3:  LODA,R0 *0x18EA,R3
        STRA,R0 0x17FF,R3
        LODA,R0 *0x18E8,R3
        STRA,R0 0x19FF,R3
        BDRR,R3 page3
        RETC,UN
; A page's registers, with the sticks' way in the background.
set:    LODA,R3 0x18E1
        COMI,R3 3
        RETC,GT
        LODZ R3
        RRL,R0
        RRL,R0
        RRL,R0
        RRL,R0
        STRZ R3
        CPSU 0x40
        LODA,R0 registers+15,R3
        BCTR,EQ no_flag
        PPSU 0x40
no_flag: LODA,R0 0x18E2
        RRR,R0
        RRR,R0
        IORA,R0 registers+9,R3
        STRA,R0 0x19F9
        LODA,R0 registers+8,R3
        STRA,R0 0x19F8
        LODA,R0 registers+10,R3
        STRA,R0 0x19FA
        LODA,R0 registers+11,R3
        STRA,R0 0x19FB
        LODA,R0 registers+12,R3
        STRA,R0 0x18FC
        LODA,R0 0x18FD
        ANDI,R0 0x7F
        IORA,R0 registers+13,R3
        STRA,R0 0x18FD
        LODA,R0 0x18FE
        ANDI,R0 0x1F
        IORA,R0 registers+14,R3
        STRA,R0 0x18FE
        LODI,R2 0
set2:   LODA,R0 registers,R3
        STRA,R0 0x18F0,R2
        ADDI,R3 1
        ADDI,R2 1
        COMI,R2 8
        BCFR,EQ set2
        RETC,UN

; Until the picture begins, and until it ends.
shows:  TPSU 0x80
        BCTR,EQ shows
        RETC,UN
ends:   TPSU 0x80
        BCFR,EQ ends
        RETC,UN

part1:  DEFB 0x0F,0xFF
part2:  DEFB 0x2F,0xFF
part3:  DEFB 0x4F,0xFF
pages:
${bytes(PAGES.flatMap((_, k) => [0, 208].flatMap((half) => [(0x07ff + 416 * k + half) & 255, (0x07ff + 416 * k + half) >> 8])))}
registers:
${PAGES.map((p) => bytes([...p.places, p.graphics, p.background, p.looks[1], p.looks[0], p.down, pitch(p), volume(p), p.flag ? 1 : 0])).join('\n')}
dots:
${bytes(DOTS)}
        ORG 0x0800
${PAGES.map((p) => bytes(p.screen)).join('\n')}
        ORG 0x0FFF
        DEFB 0xA1
`;

const PART_ENDS = [0xa1, 0xb2, 0xc3];
// Of 4, 8 or 12 KiB, of which each 4 end with a byte of their own.
export function arcadia2001Cartridge(parts = 1): Uint8Array {
  const out = new Uint8Array(4096 * parts);
  out.set(assembleS2650(PROGRAM, 4096).memory);
  for (let k = 0; k < parts; k++) out[4096 * k + 4095] = PART_ENDS[k];
  return out;
}

const FIGURES = [
  '', '.......#......#......#......#......#......#......#......#.......', '#........#........#........#........#........#........#........#', '#'.repeat(64),
  '#'.repeat(16), '......##'.repeat(8), `${'.'.repeat(48)}${'#'.repeat(16)}`, '##......'.repeat(8), `${'#'.repeat(16)}${'......##'.repeat(6)}`, `${'#'.repeat(16)}${'##......'.repeat(6)}`,
  `${'##......'.repeat(6)}${'#'.repeat(16)}`, `${'......##'.repeat(6)}${'#'.repeat(16)}`,
  ...[(c: number, r: number) => c + r >= 7, (c: number, r: number) => c <= r, (c: number, r: number) => c + r <= 7, (c: number, r: number) => c >= r]
    .map((f) => Array.from({ length: 64 }, (_, k) => (f(k & 7, k >> 3) ? '#' : '.')).join('')),
];
const SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.,+$';
// Whether a character has a dot there.
function dot(character: number, column: number, row: number, blocks: boolean): boolean {
  const c = character & 63;
  if (blocks) return ((c >> ((row < 4 ? 0 : 3) + (column < 3 ? 2 : column < 6 ? 1 : 0))) & 1) !== 0;
  if (c < 16) return FIGURES[c][8 * row + column] === '#';
  const row8 = c >= 0x38 ? DOTS[8 * (c - 0x38) + row] : parseInt(FONT.substr(16 * (SIGNS.charCodeAt(c - 16) - 32) + 2 * row, 2), 16);
  return ((row8 >> (7 - column)) & 1) !== 0;
}

type Shown = { page: number; numbers: number[] };
// The picture as the Guide's rules give it, and which bits the collisions then clear.
function drawing(pal: boolean, shown: Shown): { picture: Uint32Array; touched: number; met: number } {
  const [width, height] = pal ? [184, 269] : [188, 242];
  const p = PAGES[shown.page];
  const screen = p.screen.slice();
  if (shown.page === 0) {
    shown.numbers.forEach((n, k) => {
      screen[16 * SHOWN + 4 * k] = 0x10 + (n >> 4);
      screen[16 * SHOWN + 4 * k + 1] = 0x10 + (n & 15);
    });
  }
  const picture = new Uint32Array(width * height);
  const left = (width - 128) / 2;
  const [tall, rows] = [p.background & 0x80 ? 8 : 16, p.graphics & 0x40 ? 26 : 13];
  const blocks: boolean[] = [];
  for (let r = 0, on = false; r < rows; r++) {
    if (screen[16 * r] === 0xc0) on = true;
    if (screen[16 * r] === 0x40) on = false;
    blocks.push(on || (p.graphics & 0x80) !== 0);
  }
  let [touched, met] = [0, 0];
  for (let y = 0; y < height; y++) {
    const of = y - (255 - p.down);
    const r = Math.floor(of / tall);
    const inside = r >= 0 && r < rows;
    const moved = shown.page === 2 ? r & 7 : p.moved;
    const background = shown.page === 2 && r >= rows ? LATER : p.background;
    for (let x = 0; x < width; x++) {
      const across = x - left - moved;
      let colour = background & 7;
      let on = false;
      if (inside && across >= 0 && across < 128) {
        const c = screen[16 * r + (across >> 3)];
        on = dot(c, across & 7, Math.floor(((of % tall) * 8) / tall), blocks[r]);
        if (p.board) colour = on ? ((c & 0x40 ? p.background : p.graphics) >> 3) & 7 : (c & 0x80 ? p.background : p.graphics) & 7;
        else if (on) colour = ((c >> 6) << 1) | ((background >> 3) & 1);
      }
      let here = 0;
      let lit = 7;
      for (let k = 0; k < 4; k++) {
        const looks = p.looks[k >> 1];
        const first = 256 - p.places[2 * k];
        const line = (looks >> (k & 1 ? 6 : 7)) & 1 ? y - first : (y - first) >> 1;
        const column = x - left + 43 - p.places[2 * k + 1];
        if (p.places[2 * k] === 0 || line < 0 || line > 7 || column < 0 || column > 7 || ((DOTS[8 * k + line] >> (7 - column)) & 1) === 0) continue;
        here |= 1 << k;
        lit &= ~(looks >> (k & 1 ? 0 : 3));
      }
      if (here !== 0) {
        colour = ~lit & 7;
        if (on) touched |= here;
        [[0, 1], [0, 2], [1, 2], [0, 3], [1, 3], [2, 3]].forEach(([a, b], k) => {
          const bit = [0, 1, 3, 2, 4, 5][k];
          if ((here >> a) & (here >> b) & 1) met |= 1 << bit;
        });
      }
      if (p.flag) colour ^= 7;
      picture[y * width + x] = (colour & 2 ? 0 : 0xff0000) | (colour & 4 ? 0 : 0xff00) | (colour & 1 ? 0 : 0xff);
    }
  }
  return { picture, touched, met };
}

export const arcadia2001TestCard: Check = {
  id: 'arcadia-2001-test-card',
  machine: 'arcadia-2001',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(ARCADIA_2001_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.slice(0, 3) }); };
    const start = (pal: boolean, parts: number): { s: Session; frame: number; differ: (shown: { page?: number; keys?: number[]; console?: number; sticks?: number[] }) => string[] } => {
      const s = new Session(elaborate(files, `arcadia_2001(PAL = ${pal ? 1 : 0})`), wasm);
      for (const stick of ['left_across', 'left_down', 'right_across', 'right_down']) s.setInput(stick, 128n);
      s.load('cartridge', arcadia2001Cartridge(parts));
      const frame = LINE * (pal ? 312 : 262);
      const kept = [PART_ENDS[0], parts > 1 ? PART_ENDS[1] : 0xff, parts > 1 ? PART_ENDS[parts - 1] : 0xff];
      const first = drawing(pal, { page: 0, numbers: [] });
      const differ = (shown: { page?: number; keys?: number[]; console?: number; sticks?: number[] }): string[] => {
        const numbers = [0, 0xf0 | (15 & ~first.touched), 0xc0 | (63 & ~first.met), 0xf8 | (shown.console ?? 0), ...(shown.sticks ?? [112, 112, 112, 112]),
          ...(shown.keys ?? [0, 0, 0, 0, 0, 0]).map((k) => 0xf0 | k), ...kept];
        const { picture } = drawing(pal, { page: shown.page ?? 0, numbers });
        const { rgba } = s.run(frame * 2).frames.at(-1)!;
        const out: string[] = [];
        if (rgba.length !== 4 * picture.length) return ['the picture has another size'];
        picture.forEach((meant, k) => {
          const got = (rgba[4 * k] << 16) | (rgba[4 * k + 1] << 8) | rgba[4 * k + 2];
          if (got !== meant) out.push(`(${k % (pal ? 184 : 188)}, ${Math.floor(k / (pal ? 184 : 188))}) is ${got.toString(16)}, not ${meant.toString(16)}`);
        });
        return out;
      };
      s.run(frame * 40);
      return { s, frame, differ };
    };
    const { s, frame, differ } = start(false, 1);
    // What it sounds, in lines between two changes, and the levels.
    const heard = (frames: number): { spans: number[]; levels: number[] } => {
      const samples = Array.from(s.run(frame * frames).audio[0].channels[0], Number);
      const changes = samples.flatMap((v, k) => (k > 0 && v !== samples[k - 1] ? [k] : []));
      return { spans: changes.slice(1).map((v, k) => ((v - changes[k]) * 64) / LINE), levels: [...new Set(samples)].sort((a, b) => a - b) };
    };
    judge('the first page, with 00 when all the card\'s trials hold', differ({}));
    judge('silence', heard(10).levels.join() === '0' ? [] : ['it sounds']);
    for (const [k, name] of ['A', 'B'].entries()) {
      s.setInput('console_keys', BigInt(2 << k));
      s.run(frame * 6);
      judge(`the page of ${name}`, differ({ page: k + 1 }));
    }
    s.setInput('console_keys', 1n);
    s.run(frame * 6);
    judge('the first page again, with Start', differ({ console: 1 }));
    s.setInput('console_keys', 0n);

    const NAMES = ['1', '4', '7', 'Clear', '2', '5', '8', '0', '3', '6', '9', 'Enter'];
    for (const [side, input] of ['left_keys', 'right_keys'].entries()) {
      const wrong: string[] = [];
      NAMES.forEach((name, k) => {
        s.setInput(input, 1n << BigInt(4 + k));
        s.run(frame * 3);
        const at = 3 * side + (k >> 2);
        const bit = 8 >> (k & 3);
        wrong.push(...differ({ keys: Array.from({ length: 6 }, (_, c) => (c === at ? bit : 0)) }).map((d) => `${name}: ${d}`));
        const every = ((at + 1) << 4 | bit) + 1; // lines
        const { spans, levels } = heard(side ? 60 : 10);
        if (levels.join() !== '0,7168') wrong.push(`${name}: the levels are ${levels}`);
        const times = spans.map((v) => v / every);
        if (times.length < (side ? 20 : 5) || times.some((v) => Math.abs(v - Math.round(v)) > 0.05 || Math.round(v) < 1)) wrong.push(`${name}: the level lasts ${spans.slice(0, 4)} lines`);
        const longer = times.filter((v) => Math.round(v) > 1).length;
        if (side ? longer < times.length / 4 || longer > (times.length * 3) / 4 : longer > 0) wrong.push(`${name}: ${longer} of ${times.length} levels last longer`);
        s.setInput(input, 0n);
        s.run(frame * 3);
      });
      judge(`the keys of the ${side ? 'right' : 'left'} controller, and their ${side ? 'noises' : 'tones'}`, wrong);
    }
    s.setInput('left_keys', 1n << 4n);
    s.setInput('console_keys', 1n);
    s.run(frame * 3);
    judge('Start makes a tone less loud', heard(10).levels.join() === '0,3072' ? [] : ['the levels are others']);
    s.setInput('left_keys', 0n);
    s.setInput('console_keys', 0n);

    for (const [side, name] of ['left', 'right'].entries()) {
      const wrong: string[] = [];
      for (const [bit, stick, end, meant] of [[0, 'down', 0, 0], [1, 'down', 255, 254], [2, 'across', 0, 0], [3, 'across', 255, 254]] as const) {
        const sticks = [112, 112, 112, 112];
        sticks[2 * side + (bit >> 1)] = meant;
        s.setInput(`${name}_keys`, 1n << BigInt(bit));
        s.run(frame * 14);
        wrong.push(...differ({ sticks }).map((d) => `direction ${bit}: ${d}`));
        s.setInput(`${name}_keys`, 0n);
        s.setInput(`${name}_${stick}`, BigInt(end));
        s.run(frame * 14);
        wrong.push(...differ({ sticks }).map((d) => `${stick} ${end}: ${d}`));
        s.setInput(`${name}_${stick}`, 128n);
        s.run(frame * 14);
      }
      judge(`the ${name} stick`, wrong);
    }
    judge('a cartridge of 8 KiB', start(false, 2).differ({}));
    judge('a cartridge of 12 KiB', start(false, 3).differ({}));
    const pal = start(true, 1);
    const wrong = pal.differ({});
    for (const page of [1, 2]) {
      pal.s.setInput('console_keys', BigInt(1 << page));
      pal.s.run(pal.frame * 6);
      wrong.push(...pal.differ({ page }));
    }
    judge('the three pages with PAL', wrong);
    return { check: this.id, unit: 'part', items };
  },
};
