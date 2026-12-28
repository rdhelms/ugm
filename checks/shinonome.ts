// The Shinonome fonts, which their authors gave to the public domain, as the makers of characters' ROMs take them.

import { tarFile } from './formats.ts';

export type Glyph = { width: number; rows: number[] };        // each row's leftmost dot in bit 31
export type Font = { glyph: (code: number) => Glyph | null };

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

// Rows whose dots are each `by` dots wide.
export const wide = (rows: number[], width: number, by: number): number[] => rows.map((r) => {
  let to = 0;
  for (let x = 0; x < width * by; x++) if ((r >>> (31 - Math.floor(x / by))) & 1) to |= 0x80000000 >>> x;
  return to >>> 0;
});
export const tall = (rows: number[]): number[] => rows.flatMap((r) => [r, r]);
// Each two neighbouring dots of a row as one.
export const narrow = (rows: number[], width: number): number[] => rows.map((r) => {
  let to = 0;
  for (let x = 0; x < width; x++) if ((r >>> (31 - x)) & 1) to |= 0x80000000 >>> (x >> 1);
  return to >>> 0;
});

// The fonts by their files' names, from the archive of their sources (tar).
export const shinonome = (archive: Uint8Array) => (name: string): Font => readBdf(tarFile(archive, `xfonts-shinonome-0.9.11/bdf/${name}.bdf`));
