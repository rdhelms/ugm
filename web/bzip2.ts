// Unpacks a file that bzip2 packed, which some publishers' archives are. The format is as its authors' program reads it: blocks of up
// to 900,000 bytes, each sorted by the Burrows-Wheeler transform, whose places the move-to-front transform and up to six Huffman
// codes, changed every 50 symbols, make short.

export function bunzip2(file: Uint8Array): Uint8Array {
  let at = 0; // in bits
  const bits = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++, at++) {
      if (at >> 3 >= file.length) throw new Error('the bzip2 file ends too early');
      v = v * 2 + ((file[at >> 3] >> (7 - (at & 7))) & 1);
    }
    return v;
  };
  const parts: Uint8Array[] = [];
  while (at >> 3 < file.length) {
    if (bits(24) !== 0x425A68) throw new Error('not a bzip2 file');
    const most = (bits(8) - 0x30) * 100_000;
    let all = 0; // the checksum of the blocks' checksums
    for (;;) {
      const kind = bits(48);
      const sum = bits(32);
      if (kind === 0x177245385090) {
        if (sum !== all) throw new Error('the bzip2 file is damaged');
        at = (at + 7) & ~7;
        break;
      }
      if (kind !== 0x314159265359) throw new Error('the bzip2 file is damaged');
      const block = oneBlock(bits, most);
      if (crc(block) !== sum) throw new Error('the bzip2 file is damaged');
      all = ((all << 1 | all >>> 31) ^ sum) >>> 0;
      parts.push(block);
    }
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let n = 0;
  for (const p of parts) { out.set(p, n); n += p.length; }
  return out;
}

function oneBlock(bits: (n: number) => number, most: number): Uint8Array {
  if (bits(1) === 1) throw new Error('a block of an old bzip2 that mixed its bytes');
  const first = bits(24);
  const groups = bits(16);
  const front: number[] = []; // the bytes that the block has
  for (let g = 0; g < 16; g++) if (groups >> (15 - g) & 1) { const in_ = bits(16); for (let i = 0; i < 16; i++) if (in_ >> (15 - i) & 1) front.push(g * 16 + i); }
  const symbols = front.length + 2;
  const codes = bits(3);
  const order = Array.from({ length: codes }, (_, i) => i);
  const which = Array.from({ length: bits(15) }, () => {
    let j = 0;
    while (bits(1) === 1) j++;
    order.unshift(...order.splice(j, 1));
    return order[0];
  });
  // Of each code: for each length, the first code of it, and where its symbols begin in the list by length.
  const tables = order.map(() => {
    let length = bits(5);
    const lengths = Array.from({ length: symbols }, () => {
      while (bits(1) === 1) length += bits(1) === 1 ? -1 : 1;
      return length;
    });
    const list = lengths.map((n, s) => ({ n, s })).sort((a, b) => a.n - b.n || a.s - b.s).map(({ s }) => s);
    const count = Array.from({ length: 22 }, (_, n) => lengths.filter((l) => l === n).length);
    return { list, count };
  });
  const places = new Uint32Array(most);
  const counts = new Uint32Array(257);
  let n = 0;
  let run = 0;
  let weight = 1;
  const put = (byte: number, times: number): void => {
    if (n + times > most) throw new Error('the bzip2 file is damaged');
    places.fill(byte, n, n + times);
    counts[byte + 1] += times;
    n += times;
  };
  for (let read = 0; ; read++) {
    const { list, count } = tables[which[Math.floor(read / 50)]];
    let code = 0;
    let from = 0;
    let length = 0;
    do {
      length++;
      if (length > 20) throw new Error('the bzip2 file is damaged');
      code = (code - (count[length - 1] ?? 0)) * 2 + bits(1);
      from += count[length - 1] ?? 0;
    } while (code >= count[length]);
    const symbol = list[from + code];
    if (symbol < 2) { run += weight << symbol; weight <<= 1; continue; }
    if (run > 0) { put(front[0], run); run = 0; weight = 1; }
    if (symbol === symbols - 1) break;
    front.unshift(...front.splice(symbol - 1, 1));
    put(front[0], 1);
  }
  // Back from the sorted places: of each byte, which one comes next. The higher bits of `places` hold it.
  for (let b = 0; b < 256; b++) counts[b + 1] += counts[b];
  for (let i = 0; i < n; i++) places[counts[places[i] & 255]++] |= i << 8;
  const out: number[] = [];
  const block = new Uint8Array(n);
  let p = places[first] >>> 8;
  for (let i = 0; i < n; i++) { block[i] = places[p] & 255; p = places[p] >>> 8; }
  // Four equal bytes are followed by how many more there are.
  let same = 0;
  for (let i = 0; i < n; i++) {
    const byte = block[i];
    same = i > 0 && same > 0 && byte === block[i - 1] ? same + 1 : 1;
    out.push(byte);
    if (same === 4) { for (let m = block[++i] ?? 0; m > 0; m--) out.push(byte); same = 0; }
  }
  return Uint8Array.from(out);
}

const TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i << 24;
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04C11DB7 : c << 1;
  return c >>> 0;
});
function crc(bytes: Uint8Array): number {
  let c = 0xFFFFFFFF;
  for (const b of bytes) c = ((c << 8) ^ TABLE[(c >>> 24) ^ b]) >>> 0;
  return ~c >>> 0;
}
