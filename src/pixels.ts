// What the pixels of a running machine's picture are made of: for a part of the picture last shown, which bits of what the
// machine keeps say the colour of each pixel, and which colours the machine shows there when those bits are others. With
// that, a person can paint on the picture, and what they paint is what the game itself then keeps and draws.
//
// Nothing here knows how a machine makes its picture. It has another machine live through the making of the picture again
// (past.ts), row after row, with bits of the memories changed that the machine read on the way, and looks at which pixels
// come out in another colour. A bit of a tile or of a sprite changes the one pixel that it says (and the same pixel in
// every other place where the machine draws that tile). A bit that says more than that, such as one of a map of tiles, of a
// palette or of a program, changes pixels that other bits tell apart, and is left out.

import type { Design } from './ir.ts';
import type { Tier } from './executor.ts';
import type { Rewind } from './rewind.ts';
import { closuresSeen } from './closure.ts';
import { captureBefore, Past, put, read, type Mark } from './past.ts';
import { PASSING, type Cell } from './trace.ts';
import { writtenMemories } from './rewind.ts';

export type Box = { x: number; y: number; width: number; height: number };

// A bit of an element of a memory, as one number.
export type Bit = number;
export const BITS = 128; // more than an element that is read here has
export const SLOTS = 2 ** 32;
export const bitOf = (c: Cell, bit: number): Bit => (c.slot * SLOTS + c.index) * BITS + bit;
export const keyOf = (b: Bit): number => Math.floor(b / BITS);
export const cellOf = (key: number): Cell => ({ slot: Math.floor(key / SLOTS), index: key % SLOTS });
export const placeOf = (b: Bit): { cell: Cell; bit: number } => ({ cell: cellOf(keyOf(b)), bit: b % BITS });

// A picture that the machine has shown: which of its videos, the tick of its frame signal, that of the frame before it, and
// its size.
export type Shown = { video: number; tick: number; before: number; width: number; height: number };

const SLICES = 1024; // into how many parts the time of a picture is cut to find when each row of it is written
const LEAD = 2.5; // how many rows before it is written the making of a row begins: a sprite is looked up a row or two before
const APART = 64; // elements of a memory this far from each other are taken for different things
const BESIDE = 8; // how many columns beside the box are looked at too, so that it cuts through no tile
const CLOSE = 8; // pixels fewer columns and rows apart than this are of one tile, and other bits say each
const MAP = 9; // the fewest pixels of one row that only a bit which says more than a pixel changes

// A trial: a machine lives on from some time with some elements holding something else, each XORed with a number, and the
// trial tells what comes out otherwise.
export type Trial = (changes: readonly [key: number, by: bigint][]) => number[];
type Decides = { key: number; what: number[] };

// Asks for the colour of the pixel at a column of the box when, of `bits`, those of `flips` are the other way.
export type Ask = { column: number; bits: readonly Bit[]; flips: readonly Bit[] };

// Bits to change, by element.
export function changesOf(bits: Iterable<Bit>): [key: number, by: bigint][] {
  const out = new Map<number, bigint>();
  for (const b of bits) out.set(keyOf(b), (out.get(keyOf(b)) ?? 0n) | (1n << BigInt(b % BITS)));
  return [...out];
}

const allOf = (d: Design, key: number): bigint => (1n << BigInt(widthOf(d, key))) - 1n;
const widthOf = (d: Design, key: number): number => d.mems[cellOf(key).slot].width;

// The elements, of `keys` in ascending order, that decide something, each with what comes out otherwise when all its bits do.
// Elements that lie apart are tried apart: a map of tiles that names others hides that the tiles are others too.
export function deciding(d: Design, trial: Trial, keys: readonly number[]): Decides[] {
  const out: Decides[] = [];
  const split = (part: readonly number[]): void => {
    const what = trial(part.map((k) => [k, allOf(d, k)]));
    if (what.length === 0) return;
    if (part.length === 1) return void out.push({ key: part[0], what });
    const half = part.length >> 1;
    split(part.slice(0, half));
    split(part.slice(half));
  };
  let first = 0;
  for (let i = 1; i <= keys.length; i++) {
    if (i < keys.length && keys[i] - keys[i - 1] <= APART) continue;
    split(keys.slice(first, i));
    first = i;
  }
  return out;
}

// What comes out otherwise with each bit of the elements found, by element and bit; those bits that change nothing are left
// out, and so is an element from the first bit on for which `fits` says no. Elements that decide other things are tried at
// once, a bit of each. One bit can do what all of them together do not, such as one that names another picture: an element
// that seems to say many things is tried again alone.
export function eachBit(d: Design, trial: Trial, found: readonly Decides[], fits: (key: number, what: number[]) => boolean): Map<number, Map<number, number[]>> {
  const groups: { of: Decides[]; taken: Set<number> }[] = [];
  for (const x of found) {
    let g = groups.find((y) => widthOf(d, y.of[0].key) === widthOf(d, x.key) && !x.what.some((p) => y.taken.has(p)));
    if (!g) groups.push(g = { of: [], taken: new Set() });
    g.of.push(x);
    for (const p of x.what) g.taken.add(p);
  }
  const out = new Map<number, Map<number, number[]>>();
  for (const { of, taken } of groups) {
    let left = of;
    for (const x of of) out.set(x.key, new Map());
    for (let bit = 0; bit < widthOf(d, of[0].key) && left.length > 0; bit++) {
      const by = 1n << BigInt(bit);
      const what = trial(left.map(({ key }) => [key, by]));
      const together = what.every((p) => taken.has(p));
      left = left.filter((x) => {
        let own = left.length === 1 ? what : together ? what.filter((p) => x.what.includes(p)) : trial([[x.key, by]]);
        if (own.length === 0) return true;
        if (!fits(x.key, own)) {
          if (left.length > 1 && together) own = trial([[x.key, by]]);
          if (!fits(x.key, own)) return !out.delete(x.key);
        }
        if (own.length > 0) out.get(x.key)!.set(bit, own);
        return true;
      });
    }
    if (of.length === 1) continue;
    for (const { key } of left) {
      if (alike([...out.get(key)!.values()])) continue;
      const bits = new Map<number, number[]>();
      for (let bit = 0; bit < widthOf(d, key) && alike([...bits.values()]); bit++) {
        const own = trial([[key, 1n << BigInt(bit)]]);
        if (own.length > 0) bits.set(bit, own);
      }
      if ([...bits.values()].every((own) => fits(key, own))) out.set(key, bits);
      else out.delete(key);
    }
  }
  return out;
}

// Whether bits that change the same things mostly change all the same ones: the bits of one pixel do, wherever it is shown.
export function alike(sets: readonly number[][]): boolean {
  let over = 0;
  let unlike = 0;
  const has = sets.map((x) => new Set(x));
  sets.forEach((a, i) => sets.slice(i + 1).forEach((b, j) => {
    const both = a.filter((p) => has[i + 1 + j].has(p)).length;
    if (both === 0) return;
    over++;
    if (2 * both < a.length + b.length - both) unlike++;
  }));
  return 3 * unlike <= over;
}

export class Pixels {
  readonly box: Box;
  readonly shown: Shown;
  runs = 0;
  // The bits that say the pixel at each place of the box, row by row, in ascending order.
  readonly bits: Bit[][];
  readonly from: number[] = []; // for each row of the box, the tick from which on the machine makes it
  private readonly design: Design;
  private readonly past: Past;
  private readonly start: Mark; // the machine after the picture before
  private end: Mark | null = null; // and when the picture is done
  private readonly picture: number; // the memory of the video
  private readonly final: Uint32Array; // the picture
  private readonly until: number[] = []; // and the one after which it is written
  private readonly written: Set<number>;
  private readonly left: number; // the first column looked at, and how many are
  private readonly across: number;
  private readonly row: Uint32Array;
  private readonly rewind: Rewind;

  constructor(rewind: Rewind, tier: Tier, shown: Shown, box: Box) {
    this.rewind = rewind;
    this.shown = shown;
    this.box = box;
    this.design = rewind.session.design;
    this.picture = this.design.host.video[shown.video].mem;
    this.written = writtenMemories(this.design);
    this.bits = Array.from({ length: box.width * box.height }, () => []);
    this.left = Math.max(0, box.x - BESIDE);
    this.across = Math.min(shown.width, box.x + box.width + BESIDE) - this.left;
    this.row = new Uint32Array(shown.width);
    this.past = new Past(rewind, captureBefore(rewind, shown.before + 1), tier);
    this.past.runTo(shown.before + 1);
    this.start = this.past.mark();
    this.past.runTo(shown.tick);
    this.final = new Uint32Array(shown.width * shown.height);
    this.past.machine.copyMemory(this.picture, this.final);
  }

  // Finds the bits, a row at a time; gives the rows done after each.
  *find(): Generator<number> {
    this.time();
    const reads = this.reads();
    const { x, width, height } = this.box;
    const { left, across } = this;
    const sets = new Map<Bit, number[]>(); // the pixels that each bit changes, by their place among those looked at
    const wide = new Set<number>(); // the elements known to say more than a pixel
    let before = new Set<number>();
    for (let r = 0; r < height; r++) {
      const until = this.until[r];
      const test = this.tester(r);
      const near = [...reads].filter(([key, at]) => !wide.has(key) && at.some((t) => t >= this.from[r] && t < until)).map(([key]) => key).sort((a, b) => a - b);
      // What the machine did not read for the row before is mostly what is of this row alone.
      const found = [near.filter((k) => !before.has(k)), near.filter((k) => before.has(k))].flatMap((keys) => deciding(this.design, test, keys));
      before = new Set(near);
      const each = eachBit(this.design, test, found, (key, pixels) => {
        const fits = !this.many(pixels);
        if (!fits) wide.add(key);
        else wide.delete(key);
        return fits;
      });
      for (const [key, bits] of each) for (const [bit, pixels] of bits) sets.set(key * BITS + bit, [...(sets.get(key * BITS + bit) ?? []), ...pixels.map((p) => r * across + p)]);
      yield r + 1;
    }
    for (const [b, pixels] of this.fine(sets, wide)) for (const p of pixels) {
      const column = (p % across) + left - x;
      if (column >= 0 && column < width) this.bits[Math.floor(p / across) * width + column].push(b);
    }
    this.keepLasting();
    for (const b of this.bits) b.sort((a, c) => a - c);
  }

  // The colours of pixels of row r of the box, each with some of its bits, and no others of them, changed.
  colours(r: number, asks: readonly Ask[]): number[] {
    const out = new Array<number>(asks.length);
    const runs: { bits: Map<Bit, boolean>; asks: number[] }[] = [];
    asks.forEach(({ flips, bits }, i) => {
      const fits = (g: Map<Bit, boolean>): boolean => bits.every((b) => (g.get(b) ?? flips.includes(b)) === flips.includes(b));
      let run = runs.find((g) => fits(g.bits));
      if (!run) runs.push(run = { bits: new Map(), asks: [] });
      for (const b of bits) run.bits.set(b, flips.includes(b));
      run.asks.push(i);
    });
    const show = this.shower(r);
    for (const run of runs) {
      const row = show(changesOf([...run.bits].flatMap(([b, on]) => (on ? [b] : []))));
      for (const i of run.asks) out[i] = row[this.box.x + asks[i].column - this.left];
    }
    return out;
  }

  // The colour of a pixel of the box in the picture as it was shown.
  colour(place: number): number {
    const { x, y, width } = this.box;
    return this.final[(y + Math.floor(place / width)) * this.shown.width + x + (place % width)];
  }

  // What some bits hold when the picture is done, as a number, the first bit the lowest.
  held(bits: readonly Bit[]): number {
    this.end ??= (() => {
      this.past.back(this.start);
      this.past.runTo(this.shown.tick);
      return this.past.mark();
    })();
    return bits.reduce((n, b, i) => {
      const { slot, index } = cellOf(keyOf(b));
      const cells = this.end!.mems[slot];
      return n + Number((BigInt(cells ? cells[index] : this.past.machine.memValue(slot, index)) >> BigInt(b % BITS)) & 1n) * 2 ** i;
    }, 0);
  }

  // The lowest 32 bits of what an element holds when the picture is done.
  element(key: number): number {
    return this.held(Array.from({ length: Math.min(32, widthOf(this.design, key)) }, (_, i) => key * BITS + i));
  }

  // The picture as the machine makes it when some bits are the other way.
  with(flips: Iterable<Bit>): Uint32Array {
    const { past, start, shown } = this;
    const m = past.machine;
    past.back(start);
    const changes = changesOf(flips).map(([key, by]) => ({ ...cellOf(key), by, now: 0n }));
    for (const c of changes) m.setMemValue(c.slot, c.index, c.now = m.memValue(c.slot, c.index) ^ c.by);
    // What the machine wrote anew before it made the rows is changed again.
    for (const from of [...new Set(this.from)].sort((a, b) => a - b)) {
      past.runTo(from);
      for (const c of changes) if (m.memValue(c.slot, c.index) !== c.now) m.setMemValue(c.slot, c.index, c.now = m.memValue(c.slot, c.index) ^ c.by);
    }
    past.runTo(shown.tick);
    const out = new Uint32Array(shown.width * shown.height);
    m.copyMemory(this.picture, out);
    for (const c of changes) if (!this.written.has(c.slot)) m.setMemValue(c.slot, c.index, m.memValue(c.slot, c.index) ^ c.by);
    return out;
  }

  // Leaves out the bits of what the machine only passes a row through, such as a line of sprites: what it held of the row is
  // gone when the picture is done.
  private keepLasting(): void {
    const { past, start, shown, box } = this;
    const m = past.machine;
    past.back(start);
    past.runTo(shown.tick);
    const all = [...new Set(this.bits.flat().map(keyOf))].filter((key) => this.written.has(cellOf(key).slot));
    const final = new Map(all.map((key) => [key, read(m, cellOf(key))]));
    const gone = new Set<number>();
    for (let r = 0; r < box.height; r++) {
      const keys = [...new Set(this.bits.slice(r * box.width, (r + 1) * box.width).flat().map(keyOf))].filter((key) => final.has(key) && !gone.has(key));
      if (keys.length === 0) continue;
      past.back(start);
      past.runTo(this.from[r]);
      for (const key of keys) put(m, cellOf(key), read(m, cellOf(key)) ^ allOf(this.design, key));
      past.runTo(shown.tick);
      for (const key of keys) if (read(m, cellOf(key)) === final.get(key)) gone.add(key);
    }
    this.bits.forEach((bits, i) => { this.bits[i] = bits.filter((b) => !gone.has(keyOf(b))); });
  }

  // Whether there are more pixels in a row side by side than a bit of a pixel has.
  private many(pixels: readonly number[]): boolean {
    let row = 1;
    for (let i = 1; i < pixels.length; i++) {
      row = pixels[i] === pixels[i - 1] + 1 ? row + 1 : 1;
      if (row >= MAP) return true;
    }
    return false;
  }

  // Of the bits, those that say one pixel, in each place where the machine draws it.
  private fine(sets: Map<Bit, number[]>, wide: ReadonlySet<number>): Map<Bit, number[]> {
    const of = new Map<number, Bit[]>(); // by element
    for (const b of sets.keys()) if (!wide.has(keyOf(b))) of.set(keyOf(b), [...(of.get(keyOf(b)) ?? []), b]);
    const has = new Map([...sets].map(([b, pixels]) => [b, new Set(pixels)]));
    // The bits of one element say the same pixels or others: those of a map's change some that others of them change too.
    for (const [key, bits] of of) if (!alike(bits.map((b) => sets.get(b)!))) of.delete(key);
    // A bit that says more changes pixels of one tile that other bits tell apart. (A pixel shown larger, or beside itself in
    // a mirror, is changed by all of its bits alike.)
    const at = new Map<number, Bit[]>(); // the bits that change each pixel
    for (const b of [...of.values()].flat()) for (const p of sets.get(b)!) at.set(p, [...(at.get(p) ?? []), b]);
    const beside = (b: Bit, p: number): number[] => sets.get(b)!.filter((q) => q !== p && Math.abs((p % this.across) - (q % this.across)) < CLOSE && Math.abs(Math.floor(p / this.across) - Math.floor(q / this.across)) < CLOSE);
    const most = new Map([...at.values()].flat().map((b) => [b, 0]));
    for (const b of most.keys()) most.set(b, sets.get(b)!.reduce((n, p) => Math.max(n, beside(b, p).length), 0));
    const apart = (b: Bit, p: number, q: number): boolean => at.get(p)!.some((c) => !has.get(c)!.has(q) && most.get(c)! < most.get(b)!);
    const more = (b: Bit): boolean => most.get(b)! > 1 && 2 * sets.get(b)!.filter((p) => beside(b, p).filter((q) => apart(b, p, q) && apart(b, q, p)).length > 1).length > sets.get(b)!.length;
    for (const key of [...of].flatMap(([key, bits]) => (bits.some(more) ? [key] : []))) of.delete(key);
    return new Map([...of.values()].flat().map((b) => [b, sets.get(b)!]));
  }

  // Finds when the machine writes each row of the box: it starts the picture with every pixel wrong, and looks from when on
  // each is right.
  private time(): void {
    const { past, start, final } = this;
    const { width, height, tick } = this.shown;
    const wrong = 2 ** this.design.mems[this.picture].width - 1;
    past.back(start);
    past.machine.writeMemory(this.picture, final.map((v) => v ^ wrong));
    const lo = new Array<number>(height).fill(start.tick);
    const hi = new Array<number>(height).fill(-1);
    const step = Math.max(1, Math.ceil((tick - start.tick) / SLICES));
    for (let t = start.tick; t < tick;) {
      t = Math.min(tick, t + step);
      past.runTo(t);
      for (let y = 0; y < height; y++) {
        if (hi[y] >= 0) continue;
        past.machine.copyMemory(this.picture, this.row, y * width);
        let right = 0;
        for (let x = 0; x < width; x++) if (this.row[x] === final[y * width + x]) right++;
        if (right === 0) lo[y] = t;
        if (right === width) hi[y] = t;
      }
    }
    const apart = hi.slice(1).map((t, i) => t - hi[i]).filter((n) => n > 0).sort((a, b) => a - b);
    const lead = Math.round(LEAD * Math.max(step, apart[apart.length >> 1] ?? 0));
    for (let r = 0; r < this.box.height; r++) {
      const y = this.box.y + r;
      this.from[r] = Math.max(start.tick, lo[y] - lead);
      this.until[r] = hi[y] < 0 ? tick : hi[y];
    }
    // What a mark holds leaves out a picture that only the host reads.
    past.machine.writeMemory(this.picture, final);
  }

  // The elements of memories that the machine reads while it makes the rows, each with the ticks in which it does. (A
  // memory of few elements is where a machine passes things on, or keeps its palette.)
  private reads(): Map<number, number[]> {
    const { past, rewind, start } = this;
    const first = Math.min(...this.from);
    past.back(start);
    past.runTo(first);
    const out = new Map<number, number[]>();
    let now = -1;
    const slow = new Past(rewind, captureBefore(rewind, start.tick), closuresSeen((slot, index) => {
      if (now < 0 || slot === this.picture || this.design.mems[slot].size <= PASSING || index >= this.design.mems[slot].size) return;
      const key = slot * SLOTS + index;
      const at = out.get(key);
      if (!at) out.set(key, [now]);
      else if (at[at.length - 1] !== now) at.push(now);
    }));
    slow.back(past.mark());
    const last = Math.max(...this.until);
    for (now = first; now < last; now++) slow.runTo(now + 1);
    return out;
  }

  // A trial of row r of the box: which of the pixels looked at in it differ when some elements hold something else from the
  // time on at which the machine begins to make it.
  private tester(r: number): Trial {
    const { across, final } = this;
    const at = (this.box.y + r) * this.shown.width + this.left;
    const show = this.shower(r);
    return (changes) => {
      const row = show(changes);
      const out: number[] = [];
      for (let i = 0; i < across; i++) if (row[i] !== final[at + i]) out.push(i);
      return out;
    };
  }

  // Shows the pixels looked at in row r of the box as they are with some elements changed.
  private shower(r: number): (changes: readonly (readonly [key: number, by: bigint])[]) => Uint32Array {
    const { past, picture, left, across } = this;
    const m = past.machine;
    const at = (this.box.y + r) * this.shown.width;
    past.back(this.start);
    past.runTo(this.from[r]);
    const mark = past.mark();
    const part = this.row.subarray(0, across);
    const change = (key: number, by: bigint): void => {
      const { slot, index } = cellOf(key);
      m.setMemValue(slot, index, m.memValue(slot, index) ^ by);
    };
    return (changes) => {
      this.runs++;
      past.back(mark);
      for (const [key, by] of changes) change(key, by);
      past.runTo(this.until[r]);
      m.copyMemory(picture, part, at + left);
      // (Going back to a mark leaves the memories as they are that nothing in the machine writes.)
      for (const [key, by] of changes) if (!this.written.has(cellOf(key).slot)) change(key, by);
      return part;
    };
  }
}
