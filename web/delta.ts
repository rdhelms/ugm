// Bytes written as what they share with others: runs that are also in one of several sources, by where they are there, and
// the bytes between those runs. Whoever has the same sources can make the bytes again; whoever has not cannot, and what
// is written holds no run of a source that is much longer than RUN. A file of a game's saves (saves.ts) is written so,
// beside the game's own content.
//
// The form: the length of the bytes; then, again and again, how many bytes are given here, those bytes, and the run that
// follows them: 0 for none, at the end, or 1 + the number of its source, where it starts there and how long it is. Each
// number is in groups of 7 bits, the lowest first, of which every one but the last has its highest bit set.

export const RUN = 32; // the shortest run that is looked for

const at32 = (b: Uint8Array, p: number): number => b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24);
function hashAt(b: Uint8Array, p: number): number {
  let h = at32(b, p);
  for (let i = 4; i < RUN; i += 4) h = Math.imul(h ^ (h >>> 15), 0x9e3779b1) ^ at32(b, p + i);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}
function sameFor(a: Uint8Array, p: number, b: Uint8Array, q: number): number {
  const most = Math.min(a.length - p, b.length - q);
  let n = 0;
  while (n < most && a[p + n] === b[q + n]) n++;
  return n;
}
// How many bytes from `p` on are the same byte.
function uniformFor(b: Uint8Array, p: number): number {
  let n = 1;
  while (p + n < b.length && b[p + n] === b[p]) n++;
  return n;
}

// The runs of RUN bytes at every multiple of RUN in the sources, by their hash: 1 + their number, counted through the
// sources one after another. Of runs with one hash the first is kept, and of a run of one byte none.
type Index = { slots: Int32Array; firsts: number[] };
function indexOf(sources: readonly Uint8Array[]): Index {
  const firsts: number[] = [];
  let count = 0;
  for (const s of sources) {
    firsts.push(count);
    count += Math.floor(s.length / RUN);
  }
  const slots = new Int32Array(2 ** Math.ceil(Math.log2(Math.max(2, 2 * count))));
  sources.forEach((s, k) => {
    for (let i = 0; (i + 1) * RUN <= s.length; i++) {
      const p = i * RUN;
      if (s[p] === s[p + 1] && uniformFor(s.subarray(p, p + RUN), 0) === RUN) continue;
      const slot = hashAt(s, p) & (slots.length - 1);
      if (slots[slot] === 0) slots[slot] = firsts[k] + i + 1;
    }
  });
  return { slots, firsts };
}

// A writer for these sources. A source longer than `indexed` is compared only with bytes of its own length, each byte with
// the one at the same place.
export function deltas(sources: readonly Uint8Array[], indexed = Infinity): (bytes: Uint8Array) => Uint8Array {
  let index: Index | null = null; // made when it is first needed
  return (bytes) => {
    index ??= indexOf(sources.map((s) => (s.length > indexed ? s.subarray(0, 0) : s)));
    const { slots, firsts } = index;
    const parts: Uint8Array[] = [];
    const numbers = (...list: number[]): void => {
      const out: number[] = [];
      for (let n of list) {
        for (; n >= 128; n = Math.floor(n / 128)) out.push(128 + (n % 128));
        out.push(n);
      }
      parts.push(Uint8Array.from(out));
    };
    numbers(bytes.length);
    let given = 0; // where the bytes that are not written yet start
    const run = (p: number, source: number, q: number, length: number): void => {
      numbers(p - given);
      parts.push(bytes.subarray(given, p));
      numbers(source + 1, q, length);
      given = p + length;
    };
    // The source of the last run, and how far its places are from those here: what goes on after a changed byte is most
    // often the same content. At first, a source of the same length, at the same places.
    let last = sources.findIndex((s) => s.length === bytes.length);
    let shift = 0;
    let p = 0;
    while (p + RUN <= bytes.length) {
      if (last >= 0) {
        const s = sources[last];
        const q = p + shift;
        if (q >= 0 && q + RUN <= s.length && s[q] === bytes[p] && s[q + RUN - 1] === bytes[p + RUN - 1]) {
          const n = sameFor(bytes, p, s, q);
          if (n >= RUN) {
            run(p, last, q, n);
            p += n;
            continue;
          }
        }
      }
      if (bytes[p] === bytes[p + 1] && at32(bytes, p) === at32(bytes, p + 4)) {
        const n = uniformFor(bytes, p);
        if (n >= RUN) {
          p += n - RUN + 1;
          continue;
        }
      }
      const block = slots[hashAt(bytes, p) & (slots.length - 1)] - 1;
      if (block >= 0) {
        let k = firsts.length - 1;
        while (firsts[k] > block) k--;
        let q = (block - firsts[k]) * RUN;
        let n = sameFor(bytes, p, sources[k], q);
        if (n >= RUN) {
          while (p > given && q > 0 && bytes[p - 1] === sources[k][q - 1]) { p--; q--; n++; }
          run(p, k, q, n);
          p += n;
          last = k;
          shift = q - (p - n);
          continue;
        }
      }
      p++;
    }
    numbers(bytes.length - given);
    parts.push(bytes.subarray(given));
    numbers(0);
    const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let at = 0;
    for (const x of parts) {
      out.set(x, at);
      at += x.length;
    }
    return out;
  };
}

// What a delta says, one thing after another: bytes that it gives, and runs of a source. First, how long the bytes are.
type Piece = { given: Uint8Array } | { source: number; from: number; length: number };
const damaged = (): never => { throw new Error('it is damaged'); };
function read(delta: Uint8Array): { length: number; pieces: Piece[] } {
  let at = 0;
  const number = (): number => {
    for (let n = 0, scale = 1; ; scale *= 128) {
      const b = at < delta.length && scale <= 2 ** 42 ? delta[at++] : damaged();
      n += (b & 127) * scale;
      if (b < 128) return n;
    }
  };
  const length = number();
  const pieces: Piece[] = [];
  for (;;) {
    const given = number();
    if (at + given > delta.length) damaged();
    pieces.push({ given: delta.subarray(at, at + given) });
    at += given;
    const source = number();
    if (source === 0) break;
    pieces.push({ source: source - 1, from: number(), length: number() });
  }
  if (at !== delta.length) damaged();
  return { length, pieces };
}

// The sources that a delta has a run of, by their numbers.
export const sourcesIn = (delta: Uint8Array): number[] => [...new Set(read(delta).pieces.flatMap((x) => ('source' in x ? [x.source] : [])))];

// The bytes that a writer for the same sources wrote as `delta`, which takes a run of those of them that sourcesIn names. most:
// the most bytes that there may be; without it, more than any storage of a machine holds.
export function undelta(delta: Uint8Array, sources: readonly (Uint8Array | undefined)[], most = 2 ** 31): Uint8Array {
  const { length, pieces } = read(delta);
  // The pieces are as long as they say before anything is made of that length.
  if (pieces.reduce((n, x) => n + ('given' in x ? x.given.length : x.length), 0) !== length) damaged();
  if (pieces.some((x) => 'source' in x && x.from + x.length > (sources[x.source]?.length ?? -1))) damaged();
  const out = new Uint8Array(length <= most ? length : damaged());
  let n = 0;
  for (const x of pieces) {
    const bytes = 'given' in x ? x.given : sources[x.source]!.subarray(x.from, x.from + x.length);
    out.set(bytes, n);
    n += bytes.length;
  }
  return out;
}
