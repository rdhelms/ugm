// LHA archives (.lzh, .lha), in which most of Japan's free games were passed on: reading their files.

// Expands an entry of an LHA archive that one of the methods -lh4- to -lh7- made: blocks of up to 65535 symbols, each
// block with its own prefix codes. A symbol below 256 is a byte; another is a copy of 3 bytes or more, and a second code
// says how many bits the distance has. Places before the start hold spaces. `distances` is the number of symbols of the
// second code, and `distanceBits` the bits in which a block says how many of them it gives a code.
function unlzh(data: Uint8Array, size: number, distances: number, distanceBits: number): Uint8Array {
  let bit = 0;
  const read = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v = (v << 1) | (((data[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1);
    return v;
  };
  // The reader of a prefix code's symbols, from the lengths of their codes (0: the symbol has none). The shortest codes
  // are the lowest; among codes of one length, the first symbol has the lowest.
  const code = (lengths: number[]): (() => number) => {
    const count: number[] = Array(17).fill(0);
    for (const l of lengths) if (l > 0) count[l]++;
    const order = lengths.map((length, symbol) => ({ length, symbol })).filter((x) => x.length > 0).sort((a, b) => a.length - b.length || a.symbol - b.symbol).map((x) => x.symbol);
    return () => {
      let v = 0, first = 0, before = 0;
      for (let length = 1; length <= 16; length++) {
        v = (v << 1) | read(1);
        if (v - first < count[length]) return order[before + v - first];
        before += count[length];
        first = (first + count[length]) << 1;
      }
      throw new Error('an entry of an LHA archive is damaged');
    };
  };
  const always = (symbol: number) => (): number => symbol; // a block with one symbol of a code writes no code for it
  // A code whose lengths are written in 3 bits each, or in more for 7 and above. After the length of the symbol number
  // `gap`, 2 bits say how many symbols that follow have no code.
  const short = (symbols: number, bits: number, gap: number): (() => number) => {
    const n = read(bits);
    if (n === 0) return always(read(bits));
    if (n > symbols) throw new Error('an entry of an LHA archive is damaged');
    const lengths: number[] = [];
    while (lengths.length < n) {
      let length = read(3);
      if (length === 7) while (read(1) === 1) length++;
      if (length > 16) throw new Error('an entry of an LHA archive is damaged');
      lengths.push(length);
      if (lengths.length === gap) for (let k = read(2); k > 0; k--) lengths.push(0);
    }
    return code(lengths);
  };
  // The code of bytes and copies, whose lengths are written in a short code of their own.
  const long = (): (() => number) => {
    const length = short(19, 5, 3);
    const n = read(9);
    if (n === 0) return always(read(9));
    const lengths: number[] = [];
    while (lengths.length < n) {
      const l = length();
      if (l > 2) lengths.push(l - 2);
      else for (let k = l === 0 ? 1 : l === 1 ? read(4) + 3 : read(9) + 20; k > 0; k--) lengths.push(0);
    }
    return code(lengths);
  };
  const out = new Uint8Array(size);
  let left = 0;
  let symbol = always(0), distance = always(0);
  for (let n = 0; n < size;) {
    if (bit > data.length * 8) throw new Error('an entry of an LHA archive is damaged');
    if (left === 0) {
      left = read(16);
      symbol = long();
      distance = short(distances, distanceBits, 0);
      if (left === 0) throw new Error('an entry of an LHA archive is damaged');
    }
    left--;
    const s = symbol();
    if (s < 256) { out[n++] = s; continue; }
    const bits = distance();
    const back = (bits === 0 ? 0 : (1 << (bits - 1)) + read(bits - 1)) + 1;
    for (let length = s - 253; length > 0 && n < size; length--, n++) out[n] = n >= back ? out[n - back] : 0x20;
  }
  return out;
}

type LzhEntry = { name: string; bytes: () => Uint8Array };

// The files of an LHA archive whose entries have headers of the levels 0, 1 or 2, by the names that it has for them, in Shift JIS,
// with "/" between a directory and what is in it. Directory entries are left out. The entries that are stored, and those of the
// methods -lh4- to -lh7-, can be read; each file is checked against the CRC-16 that the archive holds for it.
function lzhEntries(lzh: Uint8Array): LzhEntry[] {
  const view = new DataView(lzh.buffer, lzh.byteOffset, lzh.byteLength);
  // FF stands between the names of a path in a header of its own, and is no character in Shift JIS.
  const text = (from: number, to: number): string => {
    const parts: string[] = [];
    for (let at = from; at <= to;) {
      const end = lzh.subarray(at, to).indexOf(0xff);
      const next = end < 0 ? to : at + end;
      parts.push(new TextDecoder('shift_jis').decode(lzh.subarray(at, next)));
      at = next + 1;
    }
    return parts.join('/');
  };
  const out: LzhEntry[] = [];
  for (let at = 0; at + 21 < lzh.length && lzh[at] !== 0;) {
    const method = text(at + 2, at + 7), level = lzh[at + 20];
    const size = view.getUint32(at + 11, true);
    let compressed = view.getUint32(at + 7, true);
    if (!/^-l[hz].-$/.test(method) || level > 2) throw new Error('not an LHA archive with headers of the levels 0, 1 or 2');
    const nameEnd = at + 22 + lzh[at + 21]; // in levels 0 and 1
    let file = level === 2 ? '' : text(at + 22, nameEnd), directory = '';
    const crc = view.getUint16(level === 2 ? at + 21 : nameEnd, true);
    let start = level === 2 ? at + view.getUint16(at, true) : at + 2 + lzh[at];
    if (level > 0) {
      // Further headers, each beginning with its kind and followed by the length of the next; 1 is the file's name, and 2 the
      // directory that it is in.
      let p = level === 2 ? at + 26 : start;
      for (let length = view.getUint16(p - 2, true); length > 0; length = view.getUint16(p - 2, true)) {
        if (length < 3 || p + length > lzh.length) throw new Error('an LHA archive is damaged');
        if (lzh[p] === 1) file = text(p + 1, p + length - 2);
        if (lzh[p] === 2) directory = text(p + 1, p + length - 2);
        p += length;
        if (level === 1) { start += length; compressed -= length; }
      }
    }
    const name = `${directory === '' || directory.endsWith('/') ? directory : `${directory}/`}${file}`.replaceAll('\\', '/').replace(/^\/+/, '');
    const data = lzh.subarray(start, start + compressed);
    if (method !== '-lhd-') out.push({ name, bytes: () => fileOf(name, method, data, size, crc) });
    at = start + compressed;
  }
  return out;
}

function fileOf(name: string, method: string, data: Uint8Array, size: number, crc: number): Uint8Array {
  const [distances, bits] = ({ '-lh4-': [14, 4], '-lh5-': [14, 4], '-lh6-': [16, 5], '-lh7-': [17, 5] } as Record<string, [number, number]>)[method] ?? [0, 0];
  if (distances === 0 && method !== '-lh0-') throw new Error(`${name}: the LHA method ${method} is not read`);
  const file = distances === 0 ? data.slice() : unlzh(data, size, distances, bits);
  let sum = 0;
  for (const b of file) { sum ^= b; for (let i = 0; i < 8; i++) sum = (sum >> 1) ^ (sum & 1 ? 0xa001 : 0); }
  if (file.length !== size || sum !== crc) throw new Error(`${name}: the file is not the one that the LHA archive was made of`);
  return file;
}

export const lzhFiles = (lzh: Uint8Array): { name: string; bytes: Uint8Array }[] => {
  const entries = lzhEntries(lzh);
  if (entries.length === 0) throw new Error('not an LHA archive, or one that holds no file');
  return entries.map(({ name, bytes }) => ({ name, bytes: bytes() }));
};

// The file of a name in an LHA archive.
export function lzhFile(lzh: Uint8Array, name: string): Uint8Array {
  const entry = lzhEntries(lzh).find((e) => e.name === name);
  if (!entry) throw new Error(`the LHA archive holds no ${name}`);
  return entry.bytes();
}
