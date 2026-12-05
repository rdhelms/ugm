// Readers, for checks, of the files of games made for Sierra's SCI interpreter in its first version (SCI0, 1988-1989):
// the resource map (RESOURCE.MAP), the resource volumes (RESOURCE.001, RESOURCE.002, ...), their two methods of
// compression, and fonts. They are written from the format as the game's own files have it: a check that a font read
// here reads a game's screen exactly is the evidence that they read it as the game does. Nothing in this repository
// holds any game's resources; a check reads them from a person's own copy.

import { readText, type BitmapFont, type Frame, type TextLine } from './glyphs.ts';

// A resource's type, as the high 5 bits of its 16-bit identifier give it.
export const SCI0_FONT = 7;

// One entry of RESOURCE.MAP: a resource's type and number, the volume that holds it (RESOURCE.<volume>, three figures)
// and where in that volume its header starts.
export type Sci0Entry = { type: number; number: number; volume: number; offset: number };

// The entries of a resource map: 6 bytes each, a 16-bit identifier (type in its high 5 bits, number in its low 11),
// then 32 bits whose high 6 give the volume and low 26 the offset, all little-endian; an identifier of FFFFh ends it.
export function sci0Map(map: Uint8Array): Sci0Entry[] {
  const view = new DataView(map.buffer, map.byteOffset, map.byteLength);
  const out: Sci0Entry[] = [];
  for (let p = 0; ; p += 6) {
    if (p + 6 > map.length) throw new Error('SCI0 resource map has no end mark');
    const id = view.getUint16(p, true);
    if (id === 0xFFFF) return out;
    const place = view.getUint32(p + 2, true);
    out.push({ type: id >> 11, number: id & 0x7FF, volume: place >>> 26, offset: place & 0x3FFFFFF });
  }
}

// A resource's data, from its volume: a header of four 16-bit little-endian words (its identifier; the size of what
// follows the first two words, these two words included; the size unpacked; the method: 0 stored, 1 LZW, 2 Huffman),
// then the packed bytes. The identifier must be the entry's.
export function sci0Resource(volume: Uint8Array, entry: Sci0Entry): Uint8Array {
  const view = new DataView(volume.buffer, volume.byteOffset, volume.byteLength);
  const at = entry.offset;
  const id = view.getUint16(at, true);
  if (id >> 11 !== entry.type || (id & 0x7FF) !== entry.number) throw new Error(`SCI0 resource ${entry.type}.${entry.number}: the volume holds ${id >> 11}.${id & 0x7FF} there`);
  const packed = view.getUint16(at + 2, true) - 4;
  const size = view.getUint16(at + 4, true);
  const method = view.getUint16(at + 6, true);
  const data = volume.subarray(at + 8, at + 8 + packed);
  const out = method === 0 ? data.slice() : method === 1 ? unpackLzw(data, size) : method === 2 ? unpackHuffman(data, size) : null;
  if (!out) throw new Error(`SCI0 resource ${entry.type}.${entry.number}: unknown method ${method}`);
  if (out.length !== size) throw new Error(`SCI0 resource ${entry.type}.${entry.number}: unpacked ${out.length} bytes, its header says ${size}`);
  return out;
}

// SCI0's LZW: codes of 9 bits at first, up to 12, taken from the bytes least significant bit first. Code 100h starts
// over, 101h ends; below 100h a code is that byte. Each code from 102h on stands for the bytes of the code before it
// and the first byte of the code after it: the string written for one code, plus one byte. When the next code to be
// assigned passes the largest that the width can hold, the width grows by one bit, up to 12; past FFFh no more are
// assigned.
function unpackLzw(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  const start = new Uint16Array(4096);
  const length = new Uint16Array(4096);
  let bit = 0;
  const bits = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) {
      if (bit >> 3 >= src.length) throw new Error('SCI0 LZW data ends early');
      v |= ((src[bit >> 3] >> (bit & 7)) & 1) << i;
    }
    return v;
  };
  let width = 9, last = 0x1FF, next = 0x102, wrote = 0;
  while (wrote < size) {
    const code = bits(width);
    if (code === 0x101) break;
    if (code === 0x100) { width = 9; last = 0x1FF; next = 0x102; continue; }
    let n: number;
    if (code > 0xFF) {
      if (code >= next) throw new Error(`SCI0 LZW code ${code.toString(16)} not yet assigned`);
      n = length[code] + 1;
      for (let i = 0; i < n && wrote < size; i++) out[wrote++] = out[start[code] + i];
    } else {
      n = 1;
      out[wrote++] = code;
    }
    if (next > last && width < 12) { width++; last = last * 2 + 1; }
    if (next <= last) { start[next] = wrote - n; length[next] = n; next++; }
  }
  return out.subarray(0, wrote);
}

// SCI0's Huffman coding: a byte giving the number of nodes, a byte that with 100h added is the code that ends the
// data, then the nodes, two bytes each, then the bits, most significant bit first. Decoding starts at node 0; at a
// node whose second byte is 0 the code is its first byte. Otherwise a 0 bit moves on by the second byte's high four
// bits in nodes, and a 1 bit by its low four; a 1 bit at a node whose low four bits are 0 is followed by eight bits
// that give the code, with 100h added.
function unpackHuffman(src: Uint8Array, size: number): Uint8Array {
  const count = src[0];
  const end = src[1] | 0x100;
  const nodes = src.subarray(2, 2 + 2 * count);
  let bit = (2 + 2 * count) * 8;
  const one = () => {
    if (bit >> 3 >= src.length) throw new Error('SCI0 Huffman data ends early');
    const v = (src[bit >> 3] >> (7 - (bit & 7))) & 1;
    bit++;
    return v;
  };
  const out: number[] = [];
  while (out.length < size) {
    let node = 0, code: number;
    for (;;) {
      if (nodes[node + 1] === 0) { code = nodes[node]; break; }
      if (one()) {
        const step = nodes[node + 1] & 0x0F;
        if (step === 0) { code = 0x100; for (let i = 0; i < 8; i++) code |= one() << (7 - i); break; }
        node += step * 2;
      } else node += (nodes[node + 1] >> 4) * 2;
    }
    if (code === end) break;
    out.push(code);
  }
  return Uint8Array.from(out);
}

// An SCI0 font resource as a bitmap font of the characters `codes` (a character's code is its index in the font): a
// 16-bit word (unused here), the number of characters, the height of a line, then for each character the offset of its
// glyph. A glyph is its width and its number of rows, then its rows from the top, each (width + 7) / 8 bytes, the
// leftmost pixel in the high bit of the first byte. A glyph's cell is the line's height: a glyph with fewer rows leaves
// the rest of its cell blank, and one with more must have no ink in the rows below the line.
export function sci0Font(data: Uint8Array, codes: Iterable<number>): BitmapFont {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = view.getUint16(2, true);
  const height = view.getUint16(4, true);
  const glyphs: BitmapFont['glyphs'] = new Map();
  for (const code of codes) {
    if (code >= count) continue;
    const at = view.getUint16(6 + 2 * code, true);
    const [w, h] = [data[at], data[at + 1]];
    const stride = (w + 7) >> 3;
    const pixels = new Uint8Array(w * height);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const on = (data[at + 2 + y * stride + (x >> 3)] >> (7 - (x & 7))) & 1;
      if (y < height) pixels[y * w + x] = on;
      else if (on) throw new Error(`SCI0 font: character ${code} has ink in row ${y}, below its line of ${height}`);
    }
    glyphs.set(String.fromCharCode(code), { width: w, pixels });
  }
  return { height, glyphs };
}

// The fonts of a game's files (by name, as RESOURCE.MAP and RESOURCE.00n), by resource number, each as sci0Font gives it
// for the characters `codes`. A map can name a resource in more than one volume (one per disk); the first named is read.
export function sci0Fonts(files: Map<string, Uint8Array>, codes: number[]): Map<number, BitmapFont> {
  const map = files.get('RESOURCE.MAP');
  if (!map) throw new Error('no RESOURCE.MAP');
  const out = new Map<number, BitmapFont>();
  for (const e of sci0Map(map)) {
    if (e.type !== SCI0_FONT || out.has(e.number)) continue;
    const name = `RESOURCE.${String(e.volume).padStart(3, '0')}`;
    const volume = files.get(name);
    if (!volume) throw new Error(`no ${name}, which holds font ${e.number}`);
    out.set(e.number, sci0Font(sci0Resource(volume, e), codes));
  }
  return out;
}

// The characters that sci0ScreenLines reads: the printable characters of ASCII, by their codes.
const PRINTABLE = Array.from({ length: 95 }, (_, i) => i + 32);

// The lines of text on `frame` that an SCI0 game (its files by name, as sci0Fonts takes them) drew in one of its own
// fonts, read exactly (glyphs.ts's readText) with each of its fonts, for the printable characters of ASCII: the lines of
// the one font that reads lines with no error. When no font, or more than one, does so, this says what each font read.
export function sci0ScreenLines(frame: Frame, files: Map<string, Uint8Array>): { font: number; lines: TextLine[] } {
  const results: { font: number; lines?: TextLine[]; error?: string }[] = [];
  for (const [font, glyphs] of sci0Fonts(files, PRINTABLE)) {
    try {
      results.push({ font, lines: readText(frame, glyphs) });
    } catch (e) {
      results.push({ font, error: (e as Error).message });
    }
  }
  const reading = results.filter((r) => r.lines?.length);
  if (reading.length !== 1) {
    throw new Error(`${reading.length} of the game's fonts read the screen: ${results.map((r) => `font ${r.font}: ${r.error ?? `${r.lines!.length} lines`}`).join('; ')}`);
  }
  return { font: reading[0].font, lines: reading[0].lines! };
}
