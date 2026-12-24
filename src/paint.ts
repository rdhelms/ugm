// Painting on the picture of a running machine: which colours each pixel of a part of it can have, and which bits
// (pixels.ts) to change for one.
//
// The bits of a pixel are told apart into layers, such as a sprite and what is behind it: a layer lies in front of another
// when changing it hides what the other holds. The colours are those that the machine itself shows when a layer of the pixel
// holds something else, so nothing here knows of palettes. A layer of more bits than MOST says a colour by itself.

import { BITS, keyOf, type Ask, type Bit, type Pixels } from './pixels.ts';

const APART = 64; // bits whose elements lie further from each other than this are taken for different layers at first
const EACH = 4; // up to this many bits of a layer, everything that it can hold is tried for each pixel
const SEEN = 3; // at how many pixels each thing is then tried
const MOST = 8; // up to this many, for the pixels of the box together, which take their colours from one palette

type Ways = Map<number, readonly Bit[]>; // for each colour that a pixel can have, the bits to change
type Laid = { place: number; depth: number; layer: Bit[] };

export class Painting {
  readonly pixels: Pixels;
  readonly ways: Ways[]; // of each place of the box, on the layer that shows now if that one can have the colour
  readonly front: Ways[][]; // of each place, on each layer that lies in front of that one and shows nothing now, nearest first
  private readonly own: { layer: Bit[]; deltas: number[] }[] = []; // of each place, where the bits say the colour by themselves
  private readonly flipped = new Set<Bit>();
  private common: Bit[] = []; // the bits of one layer, in the shape that most of them have

  constructor(pixels: Pixels) {
    this.pixels = pixels;
    this.ways = pixels.bits.map((_, i) => new Map([[pixels.colour(i), []]]));
    this.front = pixels.bits.map(() => []);
  }

  // Finds the colours, a row at a time, once the bits are found.
  *learn(): Generator<number> {
    const { pixels } = this;
    const { width, height } = pixels.box;
    for (let r = 0; r < height; r++) this.leavePalettes(r);
    this.complete();
    const pool = new Map<number, Laid[]>(); // by how many bits
    for (let r = 0; r < height; r++) {
      const layers = this.layers(r);
      const asks: Ask[] = [];
      const depths: number[] = []; // of the layer that each ask is about
      const add = (place: number, depth: number, flips: readonly Bit[]): void => {
        asks.push({ column: place - r * width, bits: pixels.bits[place], flips });
        depths.push(depth);
      };
      const single: { place: number; layer: Bit[]; first: number }[] = [];
      layers.forEach((of, column) => {
        const place = r * width + column;
        for (const [depth, layer] of of.entries()) {
          if (layer.length <= EACH) for (let v = 1; v < 2 ** layer.length; v++) add(place, depth, layer.filter((_, i) => (v >> i) & 1));
          else if (layer.length <= MOST) pool.set(layer.length, [...(pool.get(layer.length) ?? []), { place, depth, layer }]);
          else if (!this.own[place]) {
            this.own[place] = { layer, deltas: [] };
            single.push({ place, layer, first: asks.length });
            for (const b of layer) add(place, depth, [b]);
          }
        }
      });
      const colours = pixels.colours(r, asks);
      const singles = new Set(single.flatMap((s) => s.layer.map((_, i) => s.first + i)));
      asks.forEach(({ column, flips }, i) => {
        if (!singles.has(i)) this.offer(r * width + column, depths[i], colours[i], flips);
      });
      for (const s of single) this.own[s.place].deltas = s.layer.map((_, i) => colours[s.first + i]);
      yield r + 1;
    }
    for (const of of pool.values()) this.together(of);
  }

  // Takes a colour that a layer of a pixel can show, 0 being the depth of the layer that shows now.
  private offer(place: number, depth: number, colour: number, flips: readonly Bit[]): void {
    if (colour === this.pixels.colour(place)) return;
    const [ways, front] = [this.ways[place], this.front[place]];
    const way = ways.get(colour);
    if (!way || (depth === 0 && front.some((f) => f?.get(colour) === way))) ways.set(colour, flips);
    if (depth === 0) return;
    const on = (front[depth - 1] ??= new Map());
    if (!on.has(colour)) on.set(colour, flips);
  }

  // The bits to change for a colour at a place, or null if the pixel cannot have it. on: how many layers in front of the one
  // that shows, or as far in front as one of the pixel's can have it.
  flips(place: number, colour: number, on = 0): readonly Bit[] | null {
    const way = this.front[place].slice(0, on).filter((w) => w?.has(colour)).at(-1)?.get(colour) ?? this.ways[place].get(colour);
    if (way) return way;
    const own = this.own[place];
    if (!own) return null;
    // Each bit moves the parts of the colour by so much; the largest first.
    const flips: Bit[] = [];
    const left = parts(colour).map((v, k) => v - parts(this.pixels.colour(place))[k]);
    const moves = own.deltas.map((c, i) => ({ bit: own.layer[i], by: parts(c).map((v, k) => v - parts(this.pixels.colour(place))[k]) }));
    const size = (x: readonly number[]): number => x.reduce((n, v) => n + v * v, 0);
    for (const { bit, by } of moves.sort((a, b) => size(b.by) - size(a.by))) {
      const next = left.map((v, k) => v - by[k]);
      if (size(next) >= size(left)) continue;
      flips.push(bit);
      next.forEach((v, k) => { left[k] = v; });
    }
    return flips;
  }

  // Whether a pixel can have colours that are not among its ways.
  any(place: number): boolean {
    return this.own[place] !== undefined;
  }

  // Paints a pixel (see flips); false if it cannot have the colour. Painting also changes the pixels that the same bits say elsewhere.
  paint(place: number, colour: number, on = 0): boolean {
    const flips = this.flips(place, colour, on);
    if (!flips) return false;
    for (const b of this.pixels.bits[place]) this.flipped.delete(b);
    for (const b of flips) this.flipped.add(b);
    return true;
  }

  // The bits that the painting changes.
  get painted(): Bit[] {
    return [...this.flipped];
  }

  set painted(bits: readonly Bit[]) {
    this.flipped.clear();
    for (const b of bits) this.flipped.add(b);
  }

  // Adds the bits that changed nothing because two colours of a palette are the same, by the shape of the layers that have
  // all of theirs.
  private complete(): void {
    const { bits } = this.pixels;
    const start = (key: number, bit: number): string => `${key % 32}:${bit}`;
    const shapes = new Map<string, { of: Bit[]; count: number; starts: Set<string> }>();
    for (const g of bits.flatMap(near)) {
      const s = shapes.get(shape(g)) ?? { of: g, count: 0, starts: new Set<string>() };
      s.count++;
      s.starts.add(start(keyOf(g[0]), g[0] % BITS));
      shapes.set(shape(g), s);
    }
    const common = [...shapes.values()].sort((a, b) => b.count - a.count)[0];
    if (!common) return;
    this.common = common.of;
    const memory = (b: Bit): number => Math.floor(keyOf(b) / 2 ** 32);
    bits.forEach((all, place) => {
      const more = near(all).flatMap((g) => {
        if (g.length >= common.of.length || memory(g[0]) !== memory(common.of[0])) return [];
        const fits = common.of.map((b) => {
          const key = keyOf(g[0]) - (keyOf(b) - keyOf(common.of[0]));
          const bit = (g[0] % BITS) - ((b % BITS) - (common.of[0] % BITS));
          return bit < 0 || !common.starts.has(start(key, bit)) ? [] : common.of.map((c) => (key + keyOf(c) - keyOf(common.of[0])) * BITS + bit + (c % BITS) - (common.of[0] % BITS));
        }).filter((f) => g.every((b) => f.includes(b)));
        return fits.length === 1 ? fits[0] : [];
      });
      if (more.length > 0) bits[place] = [...new Set([...all, ...more])].sort((a, b) => a - b);
    });
  }

  // Leaves out what says a colour that other pixels show too when they are told to, such as an entry of a palette.
  private leavePalettes(r: number): void {
    const { pixels } = this;
    const { width } = pixels.box;
    const row = pixels.bits.slice(r * width, (r + 1) * width);
    const asks: Ask[] = [];
    const tried: { keys: number[]; first: number }[] = [];
    const known = new Set<string>();
    row.forEach((bits) => {
      const of = new Map<number, Bit[]>();
      for (const b of bits) of.set(keyOf(b), [...(of.get(keyOf(b)) ?? []), b]);
      // Elements that follow each other and that each say more than a few bits are taken as one colour.
      const runs: number[][] = [];
      for (const [key, some] of of) {
        if (some.length <= EACH) continue;
        if (runs.at(-1)?.at(-1) === key - 1) runs.at(-1)!.push(key);
        else runs.push([key]);
      }
      for (const keys of runs) {
        const rest = bits.filter((b) => !keys.includes(keyOf(b)));
        if (rest.length === 0 || rest.length > MOST || known.has(String(keys))) continue;
        // Another pixel is told to be what this one is, and is looked at with the colour changed and without.
        const other = row.findIndex((x) => shape(x) === shape(rest) && !x.some((b) => bits.includes(b)));
        if (other < 0) continue;
        known.add(String(keys));
        const same = row[other].filter((b, i) => pixels.held([b]) !== pixels.held([rest[i]]));
        const colour = of.get(keys[0])!;
        const all = [...row[other], ...colour];
        tried.push({ keys, first: asks.length });
        asks.push({ column: other, bits: all, flips: same }, { column: other, bits: all, flips: [...same, ...colour] });
      }
    });
    if (asks.length === 0) return;
    const colours = pixels.colours(r, asks);
    const gone = new Set(tried.flatMap(({ keys, first }) => (colours[first] === colours[first + 1] ? [] : keys)));
    if (gone.size > 0) pixels.bits.forEach((bits, i) => { if (bits.some((b) => gone.has(keyOf(b)))) pixels.bits[i] = bits.filter((b) => !gone.has(keyOf(b))); });
  }

  // Bits that lie near each other, as the layers of the common shape that they are made up of, if they are.
  private copies(g: Bit[]): Bit[][] {
    const { common } = this;
    const out: Bit[][] = [];
    const left = new Set(g);
    for (const first of g) {
      if (!left.has(first)) continue;
      const copy = common.map((b) => first + b - common[0]);
      if (!copy.every((b) => left.delete(b))) return [g];
      out.push(copy);
    }
    return out;
  }

  // The layers of each pixel of a row, the one that shows first, then those in front of it that show nothing now.
  private layers(r: number): Bit[][][] {
    const { pixels } = this;
    const { width } = pixels.box;
    const out = pixels.bits.slice(r * width, (r + 1) * width).map((bits) => near(bits).flatMap((g) => this.copies(g)));
    const asks: Ask[] = [];
    const pairs: { column: number; a: number; b: number; first: number }[] = [];
    out.forEach((of, column) => {
      const bits = pixels.bits[r * width + column];
      of.forEach((front, a) => of.forEach((behind, b) => {
        if (a === b) return;
        pairs.push({ column, a, b, first: asks.length });
        asks.push({ column, bits, flips: front }, ...behind.map((x) => ({ column, bits, flips: [...front, x] })));
      }));
    });
    if (asks.length === 0) return out;
    const colours = pixels.colours(r, asks);
    const hides = pairs.map((p) => out[p.column][p.b].every((_, i) => colours[p.first + 1 + i] === colours[p.first]));
    return out.map((of, column) => {
      const over = of.map(() => new Set<number>()); // the layers that each lies in front of
      pairs.forEach((p, i) => { if (p.column === column && hides[i]) over[p.a].add(p.b); });
      const joined: { bits: Bit[]; of: number[] }[] = [];
      of.forEach((bits, a) => {
        const same = joined.find((j) => j.of.every((b) => !over[a].has(b) && !over[b].has(a)));
        if (same) { same.bits.push(...bits); same.of.push(a); }
        else joined.push({ bits: [...bits], of: [a] });
      });
      const depth = (j: { of: number[] }): number => Math.max(...j.of.map((a) => over[a].size));
      return joined.sort((a, b) => depth(a) - depth(b)).map((j) => j.bits.sort((a, b) => a - b));
    });
  }

  // Tries everything that layers of as many bits can hold, each at some of the pixels.
  private together(of: readonly Laid[]): void {
    const { pixels } = this;
    const { width, height } = pixels.box;
    const count = 2 ** of[0].layer.length;
    const now = of.map(({ layer }) => pixels.held(layer));
    const found = new Map<number, Set<number>>(); // the colours seen of each thing held
    const see = (v: number, colour: number): void => void found.set(v, (found.get(v) ?? new Set()).add(colour));
    of.forEach(({ place }, i) => see(now[i], pixels.colour(place)));
    const asks = Array.from({ length: height }, () => [] as { v: number; ask: Ask }[]);
    const flips = (i: number, v: number): Bit[] => of[i].layer.filter((_, k) => ((v ^ now[i]) >> k) & 1);
    for (let v = 0; v < count; v++) for (let k = 0; k < SEEN; k++) {
      const i = Math.floor((((v / count + k) / SEEN) * of.length)) % of.length;
      const { place } = of[i];
      asks[Math.floor(place / width)].push({ v, ask: { column: place % width, bits: pixels.bits[place], flips: flips(i, v) } });
    }
    asks.forEach((row, r) => pixels.colours(r, row.map((x) => x.ask)).forEach((c, i) => see(row[i].v, c)));
    // What shows other colours at other pixels lets what is behind it through.
    of.forEach(({ place, depth }, i) => { for (const [v, [c, ...more]] of found) if (more.length === 0) this.offer(place, depth, c, flips(i, v)); });
  }
}

// How some bits lie to each other.
const shape = (g: readonly Bit[]): string => g.map((b) => `${keyOf(b) - keyOf(g[0])}:${(b % BITS) - (g[0] % BITS)}`).join(' ');

const parts = (colour: number): number[] => [colour >> 16, colour >> 8, colour].map((v) => v & 255);

// Bits in ascending order, by where they lie.
function near(bits: readonly Bit[]): Bit[][] {
  const out: Bit[][] = [];
  for (const b of bits) {
    const last = out.at(-1);
    if (last && keyOf(b) - keyOf(last.at(-1)!) <= APART) last.push(b);
    else out.push([b]);
  }
  return out;
}
