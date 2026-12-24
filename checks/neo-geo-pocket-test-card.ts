// UGM's test cards for the Neo Geo Pocket and the Neo Geo Pocket Color: cartridges that this file writes with UGM's
// assembler (asm900.ts), under UGM's licence. Eight bars of the console's shades or of eight colours; below them, on the
// older console, four patterns of single dots, and on the Color, ramps of red, green, blue and gray; the names of the
// buttons, which light up while they are held; eight balls that go round; a square that the direction keys move; and a
// tune on two tones. checks/neo-geo-pocket-ares.ts compares both with ares.

import { cartridge } from './neo-geo-pocket-ares.ts';

const range = (count: number): number[] => Array.from({ length: count }, (_, k) => k);
const words = (list: number[]): number[] => list.flatMap((w) => [w & 0xff, w >> 8]);

// The card's own characters, from 100h on, where the console's font ends: 8 rows of 8 dots of colours 0 to 3.
const SHAPES = [
  ...[1, 2, 3].map((c) => range(8).map(() => String(c).repeat(8))),
  range(8).map(() => '01010101'),
  range(8).map((y) => (y % 2 ? '11111111' : '00000000')),
  range(8).map((y) => (y % 2 ? '01010101' : '10101010')),
  range(8).map((y) => range(8).map((x) => (x === y ? 1 : 0)).join('')),
  ['00111100', '01223310', '12233331', '12333331', '13333331', '13333331', '01333310', '00111100'],
  ['11111111', '12222221', '12333321', '12333321', '12333321', '12333321', '12222221', '11111111'],
];
const [SOLID, PATTERN, BALL, SQUARE] = [0x100, 0x103, 0x107, 0x108];
const characters = SHAPES.flatMap((rows) => rows.flatMap((row) => words([parseInt(row, 4)])));

const [COLUMNS, ROWS] = [32, 32];
const LAMPS: [string, number, number][] = [['A', 2, 0x10], ['B', 5, 0x20], ['OPTION', 8, 0x40]]; // text, column, bit of the keys
const LAMP_ROW = 16;
const TUNE = [72, 76, 79, 84, 83, 79, 76, 74, 72, 77, 81, 84, 83, 81, 77, 74, 71, 74, 79, 83, 81, 79, 74, 71, 72, 76, 79, 76, 72, 67, 72, 0];
const BASS = [48, 48, 53, 53, 55, 55, 48, 48];
// The counts of a tone's half period at 96000 a second.
const tone = (note: number): number => (note === 0 ? 1 : Math.round(96000 / (440 * 2 ** ((note - 69) / 12))));

function card(color: boolean): Uint8Array {
  const back = new Array<number>(COLUMNS * ROWS).fill(0);
  const front = new Array<number>(COLUMNS * ROWS).fill(0);
  const palette = (p: number): number => (color ? p << 9 : p << 13);
  const text = (t: string, x: number, y: number, p: number): void => [...t].forEach((c, k) => { front[y * COLUMNS + x + k] = c.charCodeAt(0) | palette(p); });
  const [PLAIN, LIT] = color ? [10, 11] : [1, 0];
  text('UGM TEST CARD', 3, 1, PLAIN);
  for (const [t, x] of LAMPS) text(t, x, LAMP_ROW, PLAIN);
  // Bar k has colour k + 1 of the back plane's palettes from 0 on; the older console's last two are on the front plane.
  range(8).forEach((k) => {
    for (const y of range(6)) for (const x of [2 + 2 * k, 3 + 2 * k]) {
      if (color || k < 6) back[(3 + y) * COLUMNS + x] = (SOLID + (k % 3)) | palette(Math.floor(k / 3));
      else front[(3 + y) * COLUMNS + x] = (SOLID + k - 6) | palette(0);
    }
  });
  if (color) {
    // Fifteen steps of each of red, green, blue and gray: the first two in palettes 3 to 12 of the back plane.
    range(4).forEach((r) => range(15).forEach((k) => {
      const at = (10 + r) * COLUMNS + 2 + k;
      if (r < 2) back[at] = (SOLID + (k % 3)) | palette(3 + 5 * r + Math.floor(k / 3));
      else front[at] = (SOLID + (k % 3)) | palette(5 * (r - 2) + Math.floor(k / 3));
    }));
  } else {
    range(4).forEach((k) => {
      for (const y of range(4)) for (const x of range(4)) front[(10 + y) * COLUMNS + 2 + 4 * k + x] = (PATTERN + k) | palette(1);
    });
  }

  const rgb = (r: number, g: number, b: number): number => r | (g << 4) | (b << 8);
  const bars = [[15, 15, 15], [15, 15, 0], [0, 15, 15], [0, 15, 0], [15, 0, 15], [15, 0, 0], [0, 0, 15], [0, 0, 0]].map(([r, g, b]) => rgb(r, g, b));
  const fours = (list: number[]): number[] => range(Math.ceil(list.length / 3)).flatMap((k) => [0, ...range(3).map((n) => list[3 * k + n] ?? 0)]);
  const steps = range(15).map((k) => k + 1);
  const colors: [number, number[]][] = [
    [0x8200, words([[15, 6, 6], [6, 15, 6], [8, 8, 15], [15, 15, 6], [15, 6, 15], [6, 15, 15], [15, 10, 4], [12, 12, 12], [15, 15, 15]]
      .flatMap(([r, g, b]) => [0, rgb(r >> 1, g >> 1, b >> 1), rgb(15, 15, 15), rgb(r, g, b)]))],
    [0x8280, words(fours([...bars, 0, ...steps.map((k) => rgb(k, 0, 0)), ...steps.map((k) => rgb(0, k, 0))]))],
    [0x8300, words([...fours([...steps.map((k) => rgb(0, 0, k)), ...steps.map((k) => rgb(k, k, k))]), 0, 0, 0, rgb(15, 15, 15), 0, 0, 0, rgb(15, 13, 0)])],
    [0x83e0, words([rgb(2, 3, 5)])],
    [0x8c00, range(9)],
  ];
  const shades: [number, number[]][] = [[0x8100, [0, 4, 0, 7, 0, 7, 0, 7, 0, 0, 1, 2, 0, 3, 4, 5, 0, 6, 7, 3, 0, 7, 7, 7]]];
  const circle = (n: number, middle: number, r: number): number => Math.round(middle + r * Math.sin((2 * Math.PI * n) / 128));
  const round = range(128).flatMap((n) => [circle(n + 32, 76, 64), circle(n, 72, 56)]);
  const notes = range(32).flatMap((k) => [tone(TUNE[k]), tone(BASS[k >> 2])]);

  // XIX walks the balls' places. RAM: 4000 the count of frames, 4001 the last one seen, 4002 the square's x and y.
  return cartridge(color, `
      ld xwa,blank
      ld (0x6fcc),xwa
      ld.w (0x4000),0
      ld.w (0x4002),0x4850
      ld xhl,0x8800                  ; the balls, in front of both planes, and the square
      ld b,8
ball: ld.w (xhl+),${0x1800 | BALL}
      ld.w (xhl+),0
      djnz b,ball
      ld.w (xhl+),${0x1800 | SQUARE}
      ld.b (0x8118),0x80
      ld.b (0xb8),0x55               ; the tones, from this processor
      ld.b (0xb9),0xaa
      ld.b (0xa1),0xc0               ; the third tone is silent
      ld.b (0xa1),0x3f
      ld.b (0x8004),160
      ld.b (0x8005),152
      ei 0
wait: ld.b (0x6f),0x4e
      ld a,(0x4000)
      cp a,(0x4001)
      jr z,wait
      ld (0x4001),a

      ld xhl,0x8802                  ; the balls go round
      ld b,8
      ld xwa,0
      ld a,(0x4000)
place: and a,0x7f
      ld xix,round
      add xix,xwa
      add xix,xwa
      ld de,(xix)
      ld (xhl),de
      inc 4,xhl
      add a,16
      djnz b,place

      ld de,(0x4002)                 ; the square follows the keys
      ld a,(0x6f82)
      bit 0,a
      jr z,not_up
      dec 1,d
not_up: bit 1,a
      jr z,not_down
      inc 1,d
not_down: bit 2,a
      jr z,not_left
      dec 1,e
not_left: bit 3,a
      jr z,not_right
      inc 1,e
not_right: ld (0x4002),de
      ld (0x8822),de
${LAMPS.map(([t, x, bit], n) => `
      ld w,${palette(PLAIN) >> 8}
      ld c,a
      and c,${bit}
      jr z,dark${n}
      ld w,${palette(LIT) >> 8}
dark${n}: ${range(t.length).map((k) => `ld (${0x9801 + 2 * (LAMP_ROW * COLUMNS + x + k)}),w`).join('\n      ')}`).join('\n')}

      ld xwa,0                       ; the tune: a note each 8 frames, which fades
      ld a,(0x4000)
      srl 1,a
      and a,0x7c
      ld xix,notes
      add xix,xwa
      ld wa,(xix)
      ld b,0x80
      calr play
      ld wa,(xix+2)
      ld b,0xa0
      calr play
      ld a,(0x4000)
      and a,7
      add a,0x92
      ld (0xa0),a
      ld (0xa1),a
      ld.b (0xa0),0xb6
      ld.b (0xa1),0xb6
      jrl wait

play: ld de,wa                       ; the ten bits of WA for the tone whose order is B
      and a,15
      or a,b
      ld (0xa1),a
      srl 4,de
      ld (0xa1),e
      ret

blank: inc.b 1,(0x4000)
      reti
round: db ${round.join(',')}
notes: dw ${notes.join(',')}`,
  [[0xa000 + 16 * SOLID, characters], [0x9000, words(back)], [0x9800, words(front)], ...(color ? colors : shades)]);
}

export function neoGeoPocketCard(): Uint8Array { return card(false); }
export function neoGeoPocketColorCard(): Uint8Array { return card(true); }
