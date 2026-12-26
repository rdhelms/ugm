// The files of a 7z archive whose content is compressed with LZMA or LZMA2, as the format's publisher describes both in the LZMA SDK's
// 7zFormat.txt and lzma-specification.txt, which Igor Pavlov placed in the public domain.

import { crc32 } from '../web/zip.ts';

const METHODS: Record<string, (data: Uint8Array, props: Uint8Array, size: number) => Uint8Array> = { '30101': lzma, '21': lzma2 };

type Folder = { method: string; props: Uint8Array; size: number };

export function sevenZip(file: Uint8Array): Map<string, Uint8Array> {
  if (hex(file.subarray(0, 6)) !== '377abcaf271c') throw new Error('not a 7z archive');
  const start = new DataView(file.buffer, file.byteOffset + 12, 16);
  const at = 32 + Number(start.getBigUint64(0, true));
  let header = file.subarray(at, at + Number(start.getBigUint64(8, true)));
  // The header may be compressed too, as the one file of an archive of its own.
  while (header[0] === 0x17) {
    const { folders, packed, position } = streams(new Reader(header, 1));
    header = unpacked(file, position, packed, folders)[0];
  }
  const r = new Reader(header, 0);
  r.expect(1, 'a header');
  let id = r.byte();
  if (id !== 4) throw new Error('7z: the archive holds no streams');
  const { folders, packed, position, sizes, crcs } = streams(r);
  const contents = unpacked(file, position, packed, folders);
  id = r.byte();
  if (id !== 5) throw new Error('7z: the archive holds no list of files');
  const count = r.number();
  let names: string[] = [];
  let empty: boolean[] = Array<boolean>(count).fill(false);
  for (let kind = r.byte(); kind !== 0; kind = r.byte()) {
    const size = r.number();
    const end = r.p + size;
    if (kind === 0x0e) empty = r.bits(count);
    if (kind === 0x11) {
      r.expect(0, 'names within the header');
      names = new TextDecoder('utf-16le').decode(r.take(end - r.p)).split('\0').slice(0, count);
    }
    r.p = end;
  }
  const out = new Map<string, Uint8Array>();
  const parts = sizes.flatMap((of, k) => {
    let p = 0;
    return of.map((n) => contents[k].subarray(p, (p += n)));
  });
  names.filter((_, k) => !empty[k]).forEach((name, k) => {
    if (crcs[k] !== undefined && crc32(parts[k]) !== crcs[k]) throw new Error(`7z: ${name} is damaged`);
    out.set(name, parts[k]);
  });
  return out;
}

const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

class Reader {
  data: Uint8Array;
  p: number;
  constructor(data: Uint8Array, p: number) { this.data = data; this.p = p; }
  byte(): number { return this.data[this.p++]; }
  take(n: number): Uint8Array { return this.data.subarray(this.p, (this.p += n)); }
  expect(value: number, what: string): void { if (this.byte() !== value) throw new Error(`7z: ${what} was expected`); }
  // A number whose first byte says, by its leading ones, how many bytes follow.
  number(): number {
    const first = this.byte();
    let value = 0;
    for (let k = 0, mask = 0x80; k < 8; k++, mask >>= 1) {
      if (!(first & mask)) return value + (first & (mask - 1)) * 2 ** (8 * k);
      value += this.byte() * 2 ** (8 * k);
    }
    return value;
  }
  bits(n: number): boolean[] {
    const bytes = this.take(Math.ceil(n / 8));
    return Array.from({ length: n }, (_, k) => ((bytes[k >> 3] >> (7 - (k & 7))) & 1) === 1);
  }
  sums(n: number): (number | undefined)[] {
    const known = this.byte() === 1 ? Array<boolean>(n).fill(true) : this.bits(n);
    return known.map((k) => (k ? this.byte() + this.byte() * 0x100 + this.byte() * 0x10000 + this.byte() * 0x1000000 : undefined));
  }
}

type Streams = { position: number; packed: number[]; folders: Folder[]; sizes: number[][]; crcs: (number | undefined)[] };

function streams(r: Reader): Streams {
  r.expect(6, 'where the packed streams are');
  const position = r.number();
  const packed = Array<number>(r.number()).fill(0);
  for (let id = r.byte(); id !== 0; id = r.byte()) {
    if (id === 9) packed.forEach((_, k) => { packed[k] = r.number(); });
    else if (id === 10) r.sums(packed.length);
    else throw new Error(`7z: an unknown property ${id}`);
  }
  r.expect(7, 'how the streams are packed');
  r.expect(11, 'the folders');
  const folders = Array.from({ length: r.number() }, (): Folder => ({ method: '', props: new Uint8Array(0), size: 0 }));
  r.expect(0, 'folders within the header');
  for (const f of folders) {
    r.expect(1, 'one method');
    const flags = r.byte();
    f.method = [...r.take(flags & 15)].map((b) => b.toString(16).padStart(2, '0')).join('').replace(/^0+/, '');
    if (!METHODS[f.method] || flags >> 4 !== 2) throw new Error(`7z: the method ${f.method} is neither LZMA nor LZMA2`);
    f.props = r.take(r.number());
  }
  r.expect(12, 'the sizes of the folders');
  for (const f of folders) f.size = r.number();
  let crcs: (number | undefined)[] = [];
  let id = r.byte();
  if (id === 10) { crcs = r.sums(folders.length); id = r.byte(); }
  if (id !== 0) throw new Error(`7z: an unknown property ${id}`);
  let sizes = folders.map((f) => [f.size]);
  if (r.data[r.p] === 8) {
    r.byte();
    let counts = folders.map(() => 1);
    id = r.byte();
    if (id === 13) { counts = counts.map(() => r.number()); id = r.byte(); }
    if (id === 9) {
      sizes = folders.map((f, k) => {
        const but = Array.from({ length: Math.max(0, counts[k] - 1) }, () => r.number());
        return counts[k] === 0 ? [] : [...but, f.size - but.reduce((a, b) => a + b, 0)];
      });
      id = r.byte();
    }
    if (id === 10) {
      const whole = crcs;
      const unknown = counts.reduce((n, c, k) => n + (c === 1 && whole[k] !== undefined ? 0 : c), 0);
      const read = r.sums(unknown);
      crcs = counts.flatMap((c, k) => (c === 1 && whole[k] !== undefined ? [whole[k]] : read.splice(0, c)));
      id = r.byte();
    }
    if (id !== 0) throw new Error(`7z: an unknown property ${id}`);
  }
  if (r.data[r.p] === 0) r.byte();
  return { position, packed, folders, sizes, crcs };
}

function unpacked(file: Uint8Array, position: number, packed: number[], folders: Folder[]): Uint8Array[] {
  let p = 32 + position;
  return folders.map((f, k) => METHODS[f.method](file.subarray(p, (p += packed[k])), f.props, f.size));
}

function lzma(data: Uint8Array, props: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  decoder(out, props[0])(data, 0, size, 0);
  return out;
}

// LZMA2: pieces, each stored as it is or compressed with LZMA, which goes on with what the piece before it learnt or begins anew.
function lzma2(data: Uint8Array, _: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let decode = decoder(out, 0);
  let props = 0;
  let begin = 0; // of what matches may go back to
  for (let p = 0, n = 0; data[p] !== 0;) {
    const kind = data[p];
    const bytes = data[p + 1] * 256 + data[p + 2] + 1;
    if (kind === 1 || kind >= 0xe0) begin = n;
    if (kind < 3) {
      out.set(data.subarray(p + 3, p + 3 + bytes), n);
      n += bytes;
      p += 3 + bytes;
    } else if (kind >= 0x80) {
      const packed = data[p + 3] * 256 + data[p + 4] + 1;
      p += 5;
      if (kind >= 0xc0) props = data[p++];
      if (kind >= 0xa0) decode = decoder(out, props);
      const end = n + bytes + (kind & 31) * 65536;
      decode(data.subarray(p, p + packed), n, end, begin);
      n = end;
      p += packed;
    } else throw new Error('LZMA2: an unknown kind of piece');
  }
  return out;
}

// LZMA: a range coder whose bits' chances are learnt, and matches with what came before. It writes `out` from `n` to `end`, as `data`
// says; `begin` is where the content that it goes on with begins.
function decoder(out: Uint8Array, props: number): (data: Uint8Array, n: number, end: number, begin: number) => void {
  const lc = props % 9;
  const lp = Math.floor(props / 9) % 5;
  const pb = Math.floor(props / 45);
  const chances = (n: number): Uint16Array => new Uint16Array(n).fill(1024);
  let data: Uint8Array = new Uint8Array(0);
  let p = 0;
  let range = 0;
  let code = 0;
  const more = (): void => {
    if (range < 0x1000000) {
      range = (range << 8) >>> 0;
      code = ((code << 8) | (data[p++] ?? 0)) >>> 0;
    }
  };
  const bit = (of: Uint16Array, i: number): number => {
    more();
    const bound = (range >>> 11) * of[i];
    if (code < bound) {
      range = bound;
      of[i] += (2048 - of[i]) >> 5;
      return 0;
    }
    range -= bound;
    code -= bound;
    of[i] -= of[i] >> 5;
    return 1;
  };
  const tree = (of: Uint16Array, from: number, bits: number): number => {
    let m = 1;
    for (let k = 0; k < bits; k++) m = (m << 1) | bit(of, from + m);
    return m - (1 << bits);
  };
  const reversed = (of: Uint16Array, from: number, bits: number): number => {
    let m = 1;
    let v = 0;
    for (let k = 0; k < bits; k++) {
      const b = bit(of, from + m);
      m = (m << 1) | b;
      v |= b << k;
    }
    return v;
  };
  const lengths = () => ({ choice: chances(2), low: chances(16 << 3), mid: chances(16 << 3), high: chances(256) });
  const lengthOf = (l: ReturnType<typeof lengths>, place: number): number =>
    bit(l.choice, 0) === 0 ? tree(l.low, place << 3, 3) : bit(l.choice, 1) === 0 ? 8 + tree(l.mid, place << 3, 3) : 16 + tree(l.high, 0, 8);
  const literal = chances(0x300 << (lc + lp));
  const [isMatch, isRep, isRep0, isRep1, isRep2, isRep0Long] = [chances(192), chances(12), chances(12), chances(12), chances(12), chances(192)];
  const [slots, special, aligned] = [chances(4 << 6), chances(128), chances(16)];
  const [matchLength, repLength] = [lengths(), lengths()];
  let state = 0;
  let reps = [0, 0, 0, 0];
  return (from, n, end, begin) => {
    data = from;
    code = ((data[1] << 24) | (data[2] << 16) | (data[3] << 8) | data[4]) >>> 0;
    range = 0xffffffff;
    p = 5;
    while (n < end) {
      const place = (n - begin) & ((1 << pb) - 1);
      if (bit(isMatch, (state << 4) + place) === 0) {
        const from = 0x300 * ((((n - begin) & ((1 << lp) - 1)) << lc) + ((n > begin ? out[n - 1] : 0) >> (8 - lc)));
        let symbol = 1;
        if (state >= 7) {
          let matched = out[n - reps[0] - 1];
          while (symbol < 0x100) {
            const m = (matched >> 7) & 1;
            matched <<= 1;
            const b = bit(literal, from + ((1 + m) << 8) + symbol);
            symbol = (symbol << 1) | b;
            if (m !== b) break;
          }
        }
        while (symbol < 0x100) symbol = (symbol << 1) | bit(literal, from + symbol);
        out[n++] = symbol;
        state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
        continue;
      }
      let length: number;
      if (bit(isRep, state) !== 0) {
        if (bit(isRep0, state) === 0) {
          if (bit(isRep0Long, (state << 4) + place) === 0) {
            state = state < 7 ? 9 : 11;
            out[n] = out[n - reps[0] - 1];
            n++;
            continue;
          }
        } else if (bit(isRep1, state) === 0) reps = [reps[1], reps[0], reps[2], reps[3]];
        else if (bit(isRep2, state) === 0) reps = [reps[2], reps[0], reps[1], reps[3]];
        else reps = [reps[3], reps[0], reps[1], reps[2]];
        length = lengthOf(repLength, place);
        state = state < 7 ? 8 : 11;
      } else {
        length = lengthOf(matchLength, place);
        state = state < 7 ? 7 : 10;
        const slot = tree(slots, Math.min(length, 3) << 6, 6);
        let distance = slot;
        if (slot >= 4) {
          const direct = (slot >> 1) - 1;
          distance = ((2 | (slot & 1)) << direct) >>> 0;
          if (slot < 14) distance += reversed(special, distance - slot, direct);
          else {
            let v = 0;
            for (let k = 0; k < direct - 4; k++) {
              more();
              range >>>= 1;
              const b = code >= range ? 1 : 0;
              if (b) code -= range;
              v = v * 2 + b;
            }
            distance += v * 16 + reversed(aligned, 0, 4);
          }
        }
        if (distance === 0xffffffff) break; // the mark of the end
        reps = [distance, reps[0], reps[1], reps[2]];
      }
      const from = n - reps[0] - 1;
      if (from < begin) throw new Error('LZMA: a match with what is before the beginning');
      for (let k = 0; k < length + 2 && n < end; k++, n++) out[n] = out[from + k];
    }
  };
}
