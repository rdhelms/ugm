// Makes a characters' ROM for the Sharp X68000 (F00000-FBFFFF) out of the Shinonome fonts, which their authors gave to the
// public domain, because Sharp's own ROM is not among what Sharp allows to be passed on. The layout is the X68000's:
//
//   F00000 the 16 x 16 characters of JIS X 0208's rows 1 to 8, F05E00 rows 16 to 47, F1D600 rows 48 to 84
//   F3A000 256 characters of 8 x 8, F3A800 of 8 x 16, F3B800 of 12 x 12, F3D000 of 12 x 24
//   F40000 the 24 x 24 characters, in the order of the 16 x 16 ones
//
// Shinonome has 16 x 16, 12 x 12, 8 x 16 and 6 x 12 dots. The larger characters are the 12 x 12 and the 6 x 12 ones with
// each dot doubled, and the 8 x 8 ones are the middle of the 6 x 12 ones.

import { tarFile } from './formats.ts';

type Glyph = { width: number; rows: number[] };        // each row's leftmost dot in bit 31
type Font = { glyph: (code: number) => Glyph | null };

// The X Window System's font format BDF, as Shinonome's files use it: every character has the font's whole box.
function readBdf(file: Uint8Array): Font {
  const glyphs = new Map<number, Glyph>();
  for (const part of new TextDecoder('latin1').decode(file).split('STARTCHAR').slice(1)) {
    const code = Number(/^ENCODING (\d+)/m.exec(part)![1]);
    const width = Number(/^BBX (\d+)/m.exec(part)![1]);
    const rows = part.slice(part.indexOf('BITMAP') + 6, part.indexOf('ENDCHAR')).trim().split(/\s+/);
    glyphs.set(code, { width, rows: rows.map((r) => (parseInt(r, 16) << (32 - 4 * r.length)) >>> 0) });
  }
  return { glyph: (code) => glyphs.get(code) ?? null };
}

type Fonts = {
  kanji16: Font; // JIS X 0208 of 16 x 16
  kanji12: Font; // and of 12 x 12
  half16: Font;  // JIS X 0201 of 8 x 16
  half12: Font;  // and of 6 x 12
};

const SIZE = 0xc0000;

// Rows whose dots are each `by` dots wide.
const wide = (rows: number[], width: number, by: number): number[] => rows.map((r) => {
  let to = 0;
  for (let x = 0; x < width * by; x++) if ((r >>> (31 - Math.floor(x / by))) & 1) to |= 0x80000000 >>> x;
  return to >>> 0;
});
const tall = (rows: number[]): number[] => rows.flatMap((r) => [r, r]);
// Each two neighbouring dots of a row as one.
const narrow = (rows: number[], width: number): number[] => rows.map((r) => {
  let to = 0;
  for (let x = 0; x < width; x++) if ((r >>> (31 - x)) & 1) to |= 0x80000000 >>> (x >> 1);
  return to >>> 0;
});

// The hiragana at 86-9F and E0-FD of the characters of half a width, as JIS X 0208's row 4.
const HIRAGANA = new Map<number, number>([
  ...[0x72, 0x21, 0x23, 0x25, 0x27, 0x29, 0x63, 0x65, 0x67, 0x43].map((c, i): [number, number] => [0x86 + i, 0x2400 | c]),
  ...[0x22, 0x24, 0x26, 0x28, 0x2a, 0x2b, 0x2d, 0x2f, 0x31, 0x33, 0x35, 0x37, 0x39, 0x3b, 0x3d].map((c, i): [number, number] => [0x91 + i, 0x2400 | c]),
  ...[0x3f, 0x41, 0x44, 0x46, 0x48, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x4f, 0x52, 0x55, 0x58, 0x5b, 0x5e, 0x5f, 0x60, 0x61, 0x62, 0x64, 0x66,
    0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x6d, 0x6f, 0x73].map((c, i): [number, number] => [0xe0 + i, 0x2400 | c]),
]);

function charactersOf(f: Fonts): Uint8Array {
  const rom = new Uint8Array(SIZE);
  const put = (at: number, rows: number[], height: number, bytes: number): void => {
    for (let y = 0; y < height; y++) for (let b = 0; b < bytes; b++) rom[at + y * bytes + b] = ((rows[y] ?? 0) >>> (24 - 8 * b)) & 255;
  };
  for (let row = 1; row <= 84; row++) {
    if (row > 8 && row < 16) continue;
    for (let cell = 1; cell <= 94; cell++) {
      const n = ((row > 8 ? row - 7 : row) - 1) * 94 + cell - 1;
      const code = ((row + 32) << 8) | (cell + 32);
      const a = f.kanji16.glyph(code);
      if (a !== null) put(n * 32, a.rows, 16, 2);
      const b = f.kanji12.glyph(code);
      if (b !== null) put(0x40000 + n * 72, tall(wide(b.rows, 12, 2)), 24, 3);
    }
  }
  for (let c = 0; c < 256; c++) {
    const kana = HIRAGANA.get(c);
    const tallOne = kana === undefined ? f.half16.glyph(c)?.rows : narrow(f.kanji16.glyph(kana)!.rows, 16);
    const small = kana === undefined ? f.half12.glyph(c)?.rows : narrow(f.kanji12.glyph(kana)!.rows, 12);
    if (tallOne !== undefined) put(0x3a800 + 16 * c, tallOne, 16, 1);
    if (small === undefined) continue;
    put(0x3a000 + 8 * c, small.slice(2, 10), 8, 1);
    put(0x3b800 + 24 * c, wide(small, 6, 2), 12, 2);
    put(0x3d000 + 48 * c, tall(wide(small, 6, 2)), 24, 2);
  }
  return rom;
}

// The ROM from the archive of Shinonome's sources (tar).
export function charactersRom(archive: Uint8Array): Uint8Array {
  const font = (name: string): Font => readBdf(tarFile(archive, `xfonts-shinonome-0.9.11/bdf/${name}.bdf`));
  return charactersOf({ kanji16: font('shnmk16'), kanji12: font('shnmk12'), half16: font('shnm8x16r'), half12: font('shnm6x12r') });
}
