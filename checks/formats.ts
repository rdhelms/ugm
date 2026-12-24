// Readers, for checks, of the file formats in which test programs and their expected results are published: ZIP
// archives (stored, deflated, imploded or shrunk entries), tar archives, LHA archives (stored entries, and those of the
// methods -lh4- to -lh7-), and PNG images (non-interlaced, grey or RGB(A), 1 to 8 bits per sample).
// They use only what every JavaScript host has (DecompressionStream), so that checks stay host-neutral.

async function inflate(data: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Expands a shrunk ZIP entry (method 1 in PKWARE's APPNOTE.TXT, section 5.1), as PKZIP 1 made them: each code of 9 to
// 13 bits is a byte, or a string that an earlier code began, with one byte more. Code 256 and then 1 makes the codes a
// bit longer; 256 and then 2 frees the codes of the strings that begin no other.
function unshrink(data: Uint8Array, size: number): Uint8Array {
  let bit = 0;
  let bits = 9;
  const read = (): number => {
    let v = 0;
    for (let i = 0; i < bits; i++, bit++) v |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
    return v;
  };
  const strings: ({ from: number; last: number } | null)[] = Array(8192).fill(null); // by code, from 257
  const text = (code: number): number[] => {
    const out: number[] = [];
    let c = code;
    for (; c > 256 && out.length <= 8192; c = strings[c]!.from) out.push(strings[c]!.last);
    return [...out, c].reverse();
  };
  const out = new Uint8Array(size);
  let n = 0;
  let before = -1;
  while (n < size) {
    const code = read();
    if (code === 256) {
      if (read() === 1) bits++;
      else {
        const begins = new Set(strings.map((s) => s?.from));
        for (let c = 257; c < 8192; c++) if (!begins.has(c)) strings[c] = null;
      }
      continue;
    }
    // A code that is not given yet is the one that this step gives: the string before, and its first byte again.
    const t = code < 256 || strings[code] ? text(code) : [...text(before), text(before)[0]];
    out.set(t.slice(0, size - n), n);
    n += t.length;
    if (before >= 0) {
      const free = strings.indexOf(null, 257);
      if (free > 0) strings[free] = { from: before, last: t[0] };
    }
    before = code;
  }
  return out;
}

// Expands an imploded ZIP entry (method 6 in PKWARE's APPNOTE.TXT, section 5.3), as PKZIP 1 made them: literal bytes,
// and copies of 2 or 3 bytes and more out of the last 4 or 8 KiB, whose parts are written in Shannon-Fano codes. The
// codes' lengths come first. largeWindow and literalCodes are bits 1 and 2 of the entry's flags.
function explode(data: Uint8Array, size: number, largeWindow: boolean, literalCodes: boolean): Uint8Array {
  let at = 0;
  // A code of n symbols, from the lengths of their codes: from "length:bits" to the symbol.
  const code = (n: number): Map<string, number> => {
    const lengths: number[] = [];
    for (let k = data[at++] + 1; k > 0; k--) {
      const b = data[at++];
      for (let i = 0; i <= b >> 4; i++) lengths.push((b & 15) + 1);
    }
    if (lengths.length !== n) throw new Error('an imploded ZIP entry is damaged');
    // The longest codes are the lowest, from 0; among codes of one length, the last symbol has the lowest.
    const order = lengths.map((length, symbol) => ({ length, symbol })).sort((a, b) => b.length - a.length || b.symbol - a.symbol);
    const out = new Map<string, number>();
    let next = 0; // the code, as the first bits of 16
    for (const { length, symbol } of order) {
      out.set(`${length}:${next >> (16 - length)}`, symbol);
      next += 1 << (16 - length);
    }
    return out;
  };
  const literals = literalCodes ? code(256) : null;
  const lengths = code(64);
  const distances = code(64);
  let bit = at * 8;
  const read = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
    return v;
  };
  const symbol = (of: Map<string, number>): number => {
    let v = 0;
    for (let length = 1; length <= 16; length++) {
      v = (v << 1) | read(1);
      const s = of.get(`${length}:${v}`);
      if (s !== undefined) return s;
    }
    throw new Error('an imploded ZIP entry is damaged');
  };
  const out = new Uint8Array(size);
  for (let n = 0; n < size;) {
    if (read(1) === 1) {
      out[n++] = literals ? symbol(literals) : read(8);
      continue;
    }
    const lowBits = largeWindow ? 7 : 6;
    const low = read(lowBits);
    const distance = (symbol(distances) << lowBits) + low + 1;
    let length = symbol(lengths);
    if (length === 63) length += read(8);
    for (length += literals ? 3 : 2; length > 0 && n < size; length--, n++) out[n] = n >= distance ? out[n - distance] : 0;
  }
  return out;
}

// The files of a ZIP archive, by their path in it (directories are left out).
export async function unzip(zip: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = zip.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a ZIP archive: no end of central directory');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let k = 0; k < count; k++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP central directory is damaged');
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compressed = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const body = zip.subarray(start, start + compressed);
    if (method === 0) files.set(name, body.slice());
    else if (method === 8) files.set(name, await inflate(body, 'deflate-raw'));
    else if (method === 6) files.set(name, explode(body, size, (flags & 2) !== 0, (flags & 4) !== 0));
    else if (method === 1) files.set(name, unshrink(body, size));
    else throw new Error(`${name}: ZIP compression method ${method} is not read`);
  }
  return files;
}

// The file at a path in a tar archive (POSIX.1-1988's format, ustar, or the one before it).
export function tarFile(tar: Uint8Array, path: string): Uint8Array {
  const field = (at: number, length: number): string => new TextDecoder('latin1').decode(tar.subarray(at, at + length)).replace(/\0.*$/s, '');
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const size = parseInt(field(at + 124, 12).trim(), 8);
    const prefix = field(at + 257, 5) === 'ustar' ? field(at + 345, 155) : '';
    if ((prefix === '' ? '' : `${prefix}/`) + field(at, 100) === path) return tar.slice(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`the tar archive holds no ${path}`);
}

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

// The file of a name in an LHA archive (.lzh) whose entries have headers of the levels 0, 1 or 2; the name as the archive
// has it, in Shift JIS. The file is checked against the CRC-16 that the archive holds for it.
export function lzhFile(lzh: Uint8Array, name: string): Uint8Array {
  const view = new DataView(lzh.buffer, lzh.byteOffset, lzh.byteLength);
  const text = (from: number, to: number): string => new TextDecoder('shift_jis').decode(lzh.subarray(from, to));
  for (let at = 0; at + 21 < lzh.length && lzh[at] !== 0;) {
    const method = text(at + 2, at + 7), level = lzh[at + 20];
    const size = view.getUint32(at + 11, true);
    let compressed = view.getUint32(at + 7, true);
    if (!/^-l[hz].-$/.test(method) || level > 2) throw new Error('not an LHA archive with headers of the levels 0, 1 or 2');
    const nameEnd = at + 22 + lzh[at + 21]; // in levels 0 and 1
    let entry = level === 2 ? '' : text(at + 22, nameEnd);
    const crc = view.getUint16(level === 2 ? at + 21 : nameEnd, true);
    let start = level === 2 ? at + view.getUint16(at, true) : at + 2 + lzh[at];
    if (level > 0) {
      // Further headers, each beginning with its kind and followed by the length of the next; 1 is the file's name.
      let p = level === 2 ? at + 26 : start;
      for (let length = view.getUint16(p - 2, true); length > 0; length = view.getUint16(p - 2, true)) {
        if (length < 3) throw new Error('an LHA archive is damaged');
        if (lzh[p] === 1) entry = text(p + 1, p + length - 2);
        p += length;
        if (level === 1) { start += length; compressed -= length; }
      }
    }
    if (entry === name) {
      const data = lzh.subarray(start, start + compressed);
      const [distances, bits] = ({ '-lh4-': [14, 4], '-lh5-': [14, 4], '-lh6-': [16, 5], '-lh7-': [17, 5] } as Record<string, [number, number]>)[method] ?? [0, 0];
      if (distances === 0 && method !== '-lh0-') throw new Error(`${name}: the LHA method ${method} is not read`);
      const file = distances === 0 ? data.slice() : unlzh(data, size, distances, bits);
      let sum = 0;
      for (const b of file) { sum ^= b; for (let i = 0; i < 8; i++) sum = (sum >> 1) ^ (sum & 1 ? 0xa001 : 0); }
      if (file.length !== size || sum !== crc) throw new Error(`${name}: the file is not the one that the LHA archive was made of`);
      return file;
    }
    at = start + compressed;
  }
  throw new Error(`the LHA archive holds no ${name}`);
}

export type Image = { width: number; height: number; channels: number; depth: number; samples: Uint16Array };

// The samples of a PNG image, row by row, `channels` per pixel. A palette image is read as its palette's colours:
// 3 channels of depth 8.
export async function decodePng(png: Uint8Array): Promise<Image> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (view.getUint32(0) !== 0x89504e47) throw new Error('not a PNG image');
  let width = 0, height = 0, depth = 0, channels = 0, indexed = false;
  let palette = new Uint8Array(0);
  const idat: Uint8Array[] = [];
  for (let p = 8; p < png.length;) {
    const length = view.getUint32(p);
    const type = new TextDecoder().decode(png.subarray(p + 4, p + 8));
    const data = png.subarray(p + 8, p + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(p + 8);
      height = view.getUint32(p + 12);
      depth = data[8];
      const colour = data[9];
      indexed = colour === 3;
      channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colour] ?? 0;
      if (channels === 0 || data[12] !== 0 || depth > 8) throw new Error(`PNG colour type ${colour}, depth ${depth} or interlacing is not read`);
    } else if (type === 'PLTE') {
      palette = data.slice();
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    p += 12 + length;
  }
  const raw = await inflate(new Uint8Array(idat.flatMap((d) => [...d])), 'deflate');
  const bpp = Math.max(1, (channels * depth) >> 3); // bytes per pixel, for the filters
  const stride = Math.ceil((width * channels * depth) / 8);
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[y * stride + x - bpp] : 0;
      const b = y > 0 ? rows[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? rows[(y - 1) * stride + x - bpp] : 0;
      const paeth = (): number => {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      };
      const predictor = [0, a, b, (a + b) >> 1, filter === 4 ? paeth() : 0][filter];
      rows[y * stride + x] = (line[x] + predictor) & 0xff;
    }
  }
  const samples = new Uint16Array(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let k = 0; k < width * channels; k++) {
      const bit = k * depth;
      samples[y * width * channels + k] = (rows[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
    }
  }
  if (!indexed) return { width, height, channels, depth, samples };
  const rgb = new Uint16Array(width * height * 3);
  for (let p = 0; p < width * height; p++) {
    if (samples[p] * 3 + 2 >= palette.length) throw new Error(`PNG palette index ${samples[p]} is not in the palette`);
    for (let c = 0; c < 3; c++) rgb[p * 3 + c] = palette[samples[p] * 3 + c];
  }
  return { width, height, channels: 3, depth: 8, samples: rgb };
}
