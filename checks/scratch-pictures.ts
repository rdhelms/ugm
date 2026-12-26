// Writes a picture as a PNG file with 8 bits each of red, green, blue and alpha, not compressed.

import { crc32 } from '../web/zip.ts';

const u32 = (n: number): number[] => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];

export function png(w: number, h: number, at: (x: number, y: number) => number[]): Uint8Array {
  const rows = Array.from({ length: h }, (_, y) => [0, ...Array.from({ length: w }, (_, x) => at(x, y)).flat()]).flat();
  if (rows.length > 65535) throw new Error('the picture is too large for one block that is not compressed');
  let [a, b] = [1, 0];                                 // Adler-32
  for (const v of rows) {
    a = (a + v) % 65521;
    b = (b + a) % 65521;
  }
  const size = [rows.length & 255, rows.length >> 8];
  const stream = [0x78, 0x01, 1, ...size, ...size.map((v) => v ^ 255), ...rows, ...u32(b * 65536 + a)];
  const part = (name: string, data: number[]): number[] => {
    const named = [...new TextEncoder().encode(name), ...data];
    return [...u32(data.length), ...named, ...u32(crc32(Uint8Array.from(named)))];
  };
  return Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...part('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]), ...part('IDAT', stream), ...part('IEND', [])]);
}
