// Makes a characters' ROM for the NEC PC-9801 out of the Shinonome fonts, which their authors gave to the public domain,
// because NEC's own ROM is not among what NEC allows to be passed on. The layout is machines/pc98/video.ugm's:
//
//   0 256 characters of 8 x 8 dots, 800 of 8 x 16, 1800 the 94 rows of JIS X 0208 with 96 characters of 16 x 16 each, a byte
//   of the left half and one of the right half for each line
//
// NEC's own characters beyond the two JIS standards: the signs of 8 x 16 at 80-9F and E0-F7, the Latin letters and the
// katakana of half a width in the rows 9 and 10, and the lines for frames in the rows 11 (half a width) and 12. The
// signs and the frames are drawn here from what each of them shows. The other characters of NEC (row 13 on) are left
// empty.

import { narrow, shinonome, type Font } from './shinonome.ts';

const SIZE = 0x48000;
const ROW = 96 * 32;

// The arms of a frame's character in the order up, down, left, right, each 0 none, 1 thin, 2 thick: those that Unicode
// has from 250C to 254B, in whose order NEC has them.
const FRAMES = '0101 0102 0201 0202 0110 0120 0210 0220 1001 1002 2001 2002 1010 1020 2010 2020 1101 1102 2101 1201 2201 2102 1202 2202 '
  + '1110 1120 2110 1210 2210 2120 1220 2220 0111 0121 0112 0122 0211 0221 0212 0222 1011 1021 1012 1022 2011 2021 2012 2022 '
  + '1111 1121 1112 1122 2111 1211 2211 2121 2112 1221 1212 2122 1222 2221 2212 2222';

type Dots = { width: number; height: number; at: (x: number, y: number) => boolean };

const rowsOf = (d: Dots): number[] => Array.from({ length: d.height }, (_, y) => {
  let to = 0;
  for (let x = 0; x < d.width; x++) if (d.at(x, y)) to |= 0x80000000 >>> x;
  return to >>> 0;
});

// A frame's character. A thin arm is a dot wide, and a thick one two.
function frame(arms: string, width: number, height: number): Dots {
  const [up, down, left, right] = [...arms].map(Number) as [number, number, number, number];
  const cx = width / 2 - 1;
  const cy = height / 2 - 1;
  const within = (n: number, centre: number, arm: number): boolean => arm > 0 && n >= centre && n < centre + arm;
  return {
    width, height,
    at: (x, y) => (y <= cy && within(x, cx, up)) || (y >= cy && within(x, cx, down)) || (x <= cx && within(y, cy, left)) || (x >= cx && within(y, cy, right)),
  };
}
// The broken lines 2504 to 250B, with 3 or 4 parts, across or down.
function broken(n: number, width: number, height: number): Dots {
  const parts = n < 4 ? 3 : 4;
  const down = (n & 2) !== 0;
  const arm = (n & 1) + 1;
  const long = down ? height : width;
  const centre = (down ? width : height) / 2 - 1;
  return {
    width, height,
    at: (x, y) => {
      const [along, off] = down ? [y, x] : [x, y];
      const part = Math.floor(along * parts / long);
      return off >= centre && off < centre + arm && along !== Math.ceil((part + 1) * long / parts) - 1;
    },
  };
}
const line = (n: number, width: number, height: number): Dots => frame(['0011', '0022', '1100', '2200'][n]!, width, height);
const frames = (width: number, height: number): Dots[] => [
  ...[0, 1, 2, 3].map((n) => line(n, width, height)), ...Array.from({ length: 8 }, (_, n) => broken(n, width, height)),
  ...FRAMES.split(' ').map((a) => frame(a, width, height)),
];

// The signs of half a width, from 80 on and from E0 on.
function signs(height: number): Map<number, Dots> {
  const width = 8;
  const to = new Map<number, Dots>();
  const set = (code: number, at: (x: number, y: number) => boolean): void => { to.set(code, { width, height, at }); };
  const unit = height / 8;
  for (let n = 1; n <= 8; n++) set(0x7f + n, (_, y) => y >= height - n * unit);
  for (let n = 1; n <= 7; n++) set(0x87 + n, (x) => x < n);
  for (const [n, arms] of ['1111', '1011', '0111', '1110', '1101'].entries()) to.set(0x8f + n, frame(arms, width, height));
  set(0x94, (_, y) => y === 0);
  to.set(0x95, frame('0011', width, height));
  to.set(0x96, frame('1100', width, height));
  set(0x97, (x) => x === 7);
  for (const [n, arms] of ['0101', '0110', '1001', '1010'].entries()) {
    const square = frame(arms, width, height);
    to.set(0x98 + n, square);
    // The same with a round corner: without the dot in the corner.
    to.set(0x9c + n, { width, height, at: (x, y) => !(x === 3 && y === height / 2 - 1) && square.at(x, y) });
  }
  const upper = height / 2 - 2;
  const double = (y: number): boolean => y === upper || y === upper + 3;
  set(0xe0, (_, y) => double(y));
  set(0xe1, (x, y) => x === 3 || (x > 3 && double(y)));
  set(0xe2, (x, y) => x === 3 || double(y));
  set(0xe3, (x, y) => x === 3 || (x < 3 && double(y)));
  const down = (y: number): number => (y + 0.5) / height * 8;
  set(0xe4, (x, y) => x + 0.5 + down(y) >= 8);
  set(0xe5, (x, y) => x + 0.5 <= down(y));
  set(0xe6, (x, y) => x + 0.5 >= down(y));
  set(0xe7, (x, y) => x + 0.5 + down(y) <= 8);
  const slash = (x: number, y: number): boolean => Math.floor(7.999 - down(y)) === x;
  const back = (x: number, y: number): boolean => Math.floor(down(y)) === x;
  set(0xee, slash);
  set(0xef, back);
  set(0xf0, (x, y) => slash(x, y) || back(x, y));
  return to;
}
// Those that are characters of JIS X 0208, whose dots are taken two by two.
const NARROWED: [number, number][] = [
  [0x1c, 0x222a], [0x1d, 0x222b], [0x1e, 0x222c], [0x1f, 0x222d], [0xec, 0x217c], [0xed, 0x217b], [0xf1, 0x315f], [0xf2, 0x472f],
  [0xf3, 0x376e], [0xf4, 0x467c], [0xf5, 0x3b7e], [0xf6, 0x4a2c], [0xf7, 0x4943],
];
// The suits of cards, which JIS X 0208 lacks: spades, hearts, diamonds, clubs.
const SUITS = ['00183C7EFFFF7E18183C', '0066FFFFFFFF7E3C1800', '00183C7EFFFF7E3C1800', '00183C3CDBFFFF5A183C'];

function charactersOf(kanji: Font, half: Font, small: Font): Uint8Array {
  const rom = new Uint8Array(SIZE);
  const put = (at: number, rows: number[], height: number, step = 1): void => {
    for (let y = 0; y < height; y++) rom[at + y * step] = (rows[y] ?? 0) >>> 24;
  };
  const cell = (row: number, column: number): number => 0x1800 + (row - 1) * ROW + column * 32;
  const whole = (row: number, column: number, rows: number[]): void => {
    put(cell(row, column), rows, 16, 2);
    put(cell(row, column) + 1, rows.map((r) => (r << 8) >>> 0), 16, 2);
  };

  for (let c = 0; c < 256; c++) {
    const tall = half.glyph(c)?.rows;
    const low = small.glyph(c)?.rows;
    if (tall !== undefined) put(0x800 + c * 16, tall, 16);
    if (low !== undefined) put(c * 8, low.slice(2, 10), 8);
  }
  for (const [code, dots] of signs(16)) put(0x800 + code * 16, rowsOf(dots), 16);
  for (const [code, dots] of signs(8)) put(code * 8, rowsOf(dots), 8);
  for (const [code, of] of NARROWED) {
    const rows = narrow(kanji.glyph(of)!.rows, 16);
    put(0x800 + code * 16, rows, 16);
    put(code * 8, Array.from({ length: 8 }, (_, y) => (rows[y * 2]! | rows[y * 2 + 1]!) >>> 0), 8);
  }
  for (const [n, text] of SUITS.entries()) {
    const rows = text.match(/../g)!.map((b) => parseInt(b, 16) * 0x1000000);
    put(0x800 + (0xe8 + n) * 16, [0, 0, 0, ...rows], 16);
    put((0xe8 + n) * 8, rows.slice(1, 9), 8);
  }

  for (let row = 1; row <= 94; row++) {
    for (let column = 1; column <= 94; column++) {
      const dots = kanji.glyph(((row + 32) << 8) | (column + 32))?.rows;
      if (dots !== undefined) whole(row, column, dots);
    }
  }
  for (let column = 1; column <= 94; column++) {
    put(cell(9, column), half.glyph(column + 32)!.rows, 16, 2);
    if (column < 64) put(cell(10, column), half.glyph(column + 0xa0)!.rows, 16, 2);
  }
  // The frames begin at the fourth character of their rows.
  for (const [n, dots] of frames(8, 16).entries()) put(cell(11, n + 4), rowsOf(dots), 16, 2);
  for (const [n, dots] of frames(16, 16).entries()) whole(12, n + 4, rowsOf(dots));
  return rom;
}

// The ROM from the archive of Shinonome's sources (tar).
export function charactersRom(archive: Uint8Array): Uint8Array {
  const font = shinonome(archive);
  return charactersOf(font('shnmk16'), font('shnm8x16r'), font('shnm6x12r'));
}
