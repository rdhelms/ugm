// Where a machine took what it keeps from: for bits of what it holds in its memories at some time, the bits that it copied
// them from, back to the content that a person loaded, such as a cartridge.
//
// Nothing here knows how a machine copies. It finds when the bits last became what they are, has another machine live
// through the moment before again (past.ts) with each thing changed that it read then, and sees which of the bits come out
// otherwise. Where they were written before the Rewind begins, the bytes around them are looked for in the content.

import type { Design } from './ir.ts';
import type { Tier } from './executor.ts';
import type { Rewind } from './rewind.ts';
import { closuresSeen } from './closure.ts';
import { captureBefore, Past, read, ticksIn } from './past.ts';
import { BITS, cellOf, deciding, eachBit, keyOf, SLOTS, type Bit, type Trial } from './pixels.ts';
import { PASSING } from './trace.ts';
import { memoryBytes } from './words.ts';

// A dot: one bit of a picture, `source`, in every place where the machine has it: there, and in `copies`, which it made of it.
// `content`: whether the source is in the content that a person loaded.
export type Dot = { source: Bit; copies: Bit[]; content: boolean };

const STEPS = 4; // through how many copies the bits are followed
const PARTS = 64; // into how many parts a stretch of time is cut to find when the machine wrote something
const LONGEST = 40; // the longest moment looked at in one, as a part of a second
const MOST_COPIES = 16; // a bit that decides more than so many others is no source of a copy, but what steers it
const NEEDLE = 16; // how many bytes that are the same tell where others came from
const NEEDLE_KINDS = 4; // and how many different ones must be among them

export class Origins {
  private readonly rewind: Rewind;
  private readonly tier: Tier;
  private readonly design: Design;
  private readonly media: Map<number, number>; // the memories of content, and how many elements of each the content fills
  private readonly past: Past;
  private seen: Set<number> | null = null;
  private slow: Past | null = null;

  constructor(rewind: Rewind, tier: Tier) {
    this.rewind = rewind;
    this.tier = tier;
    this.design = rewind.session.design;
    this.media = new Map(this.design.host.media.filter((m) => !m.part).map((m) => [m.mem, m.length === null ? this.design.mems[m.mem].size : Number(rewind.session.machine.regValue(m.length))]));
    this.past = new Past(rewind, rewind.count - 1, this.tier);
  }

  // Finds the dots of some bits, as the machine held them at tick `at`. It works for about `ms` milliseconds.
  *of(bits: readonly Bit[], at: number, ms = Infinity): Generator<void, Dot[]> {
    const end = performance.now() + ms;
    const done: Dot[] = [];
    let open: Dot[] = [...new Set(bits)].map((source) => ({ source, copies: [], content: false }));
    const times = new Map(open.map((d) => [d.source, at]));
    const settle = (): void => {
      open = open.filter((d) => {
        d.content = this.media.has(cellOf(keyOf(d.source)).slot);
        if (d.content) done.push(d);
        return !d.content;
      });
    };
    settle();
    for (let step = 0; step < STEPS && open.length > 0; step++) {
      const next = new Map<Bit, Dot>();
      for (const time of new Set(times.values())) {
        const of = open.filter((d) => times.get(d.source) === time);
        const found = new Map<Bit, { source: Bit; at: number }>();
        for (const _ of this.step(of.map((d) => d.source), time, end, found)) yield;
        for (const d of of) {
          const from = found.get(d.source);
          if (!from) { done.push(d); continue; }
          const same = next.get(from.source);
          if (same) same.copies.push(d.source, ...d.copies);
          else next.set(from.source, { source: from.source, copies: [d.source, ...d.copies], content: false });
          times.set(from.source, from.at);
        }
      }
      open = [...next.values()];
      settle();
    }
    done.push(...open);
    return this.lookFor(done, at);
  }

  // One step back: what the machine last wrote the bits from, before tick `at`, and when.
  private *step(bits: readonly Bit[], at: number, end: number, found: Map<Bit, { source: Bit; at: number }>): Generator<void> {
    const { rewind, past } = this;
    if (at < rewind.earliest) return;
    const keys = [...new Set(bits.map(keyOf))].sort((a, b) => a - b);
    const cells = keys.map(cellOf);
    const wanted = new Set(bits);
    const last = captureBefore(rewind, at);
    past.moveTo(last);
    past.runTo(at);
    const now = cells.map((c) => read(past.machine, c));
    const history = rewind.history(cells);
    // By capture, the elements that became what they are after it.
    const since = new Map<number, number[]>();
    cells.forEach((_, i) => {
      let k = last;
      while (k >= 0 && history[k][i] === now[i]) k--;
      if (k >= 0) since.set(k, [...(since.get(k) ?? []), i]);
    });
    for (const k of [...since.keys()].sort((a, b) => b - a)) {
      const of = since.get(k)!;
      const until = k === last ? at : Math.min(at, rewind.kept[k + 1].tick);
      for (const m of this.moments(k, until, cells, now, of)) {
        if (performance.now() > end) return;
        this.sources(k, m, keys, now, wanted, found);
        yield;
      }
    }
  }

  // The moments between capture k and tick `until` in which the machine made elements `of` what they are.
  private moments(k: number, until: number, cells: ReturnType<typeof cellOf>[], now: bigint[], of: number[]): { from: number; to: number; of: number[] }[] {
    const { past } = this;
    past.moveTo(k);
    // The last tick before which each is not yet what it is, to a part of the stretch, and then to a part of that.
    const narrow = (from: number, to: number, which: number[]): Map<number, number> => {
      const step = Math.max(1, Math.ceil((to - from) / PARTS));
      const at = new Map(which.map((i) => [i, from]));
      for (let t = from; t < to; t += step) {
        past.runTo(t);
        for (const i of which) if (read(past.machine, cells[i]) !== now[i]) at.set(i, t);
      }
      return at;
    };
    const coarse = Math.max(1, Math.ceil((until - past.tick) / PARTS));
    const first = narrow(past.tick, until, of);
    const groups = new Map<number, number[]>();
    for (const [i, t] of first) groups.set(t, [...(groups.get(t) ?? []), i]);
    const fine = Math.max(1, Math.ceil(coarse / PARTS));
    const ends: { t: number; i: number }[] = [];
    past.moveTo(k);
    for (const t of [...groups.keys()].sort((a, b) => a - b)) {
      past.runTo(t);
      for (const [i, x] of narrow(t, Math.min(until, t + coarse), groups.get(t)!)) ends.push({ t: x, i });
    }
    ends.sort((a, b) => a.t - b.t);
    const longest = ticksIn(this.design, 60 * LONGEST);
    const out: { from: number; to: number; of: number[] }[] = [];
    for (const { t, i } of ends) {
      const g = out.at(-1);
      if (g && t + fine - g.from <= longest) { g.to = t + fine; g.of.push(i); }
      else out.push({ from: t, to: t + fine, of: [i] });
    }
    const lead = ticksIn(this.design, 60 * 200);
    return out.map((g) => ({ ...g, from: Math.max(this.rewind.kept[k].tick, g.from - lead), to: Math.min(until, g.to) }));
  }

  // What elements `m.of` were written from in a moment.
  private sources(k: number, m: { from: number; to: number; of: number[] }, keys: number[], now: bigint[], wanted: ReadonlySet<Bit>, found: Map<Bit, { source: Bit; at: number }>): void {
    const { past, design } = this;
    if (past.tick > m.from || past.tick < this.rewind.kept[k].tick) past.moveTo(k);
    past.runTo(m.from);
    const mark = past.mark();
    const seen = this.reads(k, mark, m.to);
    const targets = m.of.map((i) => ({ key: keys[i], cell: cellOf(keys[i]), now: now[i] }));
    const own = new Set(targets.map((t) => t.key));
    const near = [...seen].filter((key) => !own.has(key)).sort((a, b) => a - b);
    // What comes out otherwise: the bits of the targets, by their place among them.
    const written = new Set<number>(design.mems.map((_, i) => i).filter((i) => mark.mems[i] !== null));
    const trial: Trial = (changes) => {
      past.back(mark);
      const change = ([key, by]: readonly [number, bigint]): void => {
        const { slot, index } = cellOf(key);
        past.machine.setMemValue(slot, index, past.machine.memValue(slot, index) ^ by);
      };
      changes.forEach(change);
      past.runTo(m.to);
      const out: number[] = [];
      targets.forEach((t, i) => {
        let other = read(past.machine, t.cell) ^ t.now;
        for (let bit = 0; other > 0n; bit++, other >>= 1n) if (other & 1n) out.push(i * BITS + bit);
      });
      for (const c of changes) if (!written.has(cellOf(c[0]).slot)) change(c);
      return out;
    };
    const decides = deciding(design, trial, near).filter((x) => new Set(x.what.map((p) => Math.floor(p / BITS))).size <= MOST_COPIES);
    const best = new Map<Bit, { source: Bit; at: number; many: number }>();
    for (const [key, bits] of eachBit(design, trial, decides, () => true)) for (const [bit, what] of bits) {
      if (what.length <= MOST_COPIES) for (const p of what) {
        const target = targets[Math.floor(p / BITS)].key * BITS + (p % BITS);
        const known = best.get(target);
        if (wanted.has(target) && (!known || what.length < known.many)) best.set(target, { source: key * BITS + bit, at: m.from, many: what.length });
      }
    }
    for (const [target, { source, at }] of best) found.set(target, { source, at });
    past.back(mark);
  }

  // The elements of memories that the machine reads from a mark, of capture k, to a tick.
  private reads(k: number, mark: ReturnType<Past['mark']>, to: number): Set<number> {
    const { design } = this;
    this.seen = null;
    this.slow ??= new Past(this.rewind, k, closuresSeen((slot, index) => {
      if (this.seen && design.mems[slot].size > PASSING && index < design.mems[slot].size) this.seen.add(slot * SLOTS + index);
    }));
    this.slow.moveTo(k);
    this.slow.back(mark);
    this.seen = new Set();
    this.slow.runTo(to);
    const seen = this.seen;
    this.seen = null;
    return seen;
  }

  // Looks in the content for the bytes that lie around the sources that are not in it.
  private lookFor(dots: Dot[], at: number): Dot[] {
    const { past, design, rewind } = this;
    const open = dots.filter((d) => !d.content);
    if (open.length === 0) return dots;
    past.moveTo(captureBefore(rewind, at));
    past.runTo(Math.max(past.tick, at));
    const content = [...this.media].map(([slot, elements]) => {
      const per = Math.ceil(design.mems[slot].width / 8);
      return { slot, per, bytes: memoryBytes(design, past.machine, design.mems[slot].path).subarray(0, elements * per) };
    });
    // The place in the content of each byte of the memories, as it is found.
    const places = new Map<number, Map<number, { slot: number; per: number; at: number } | null>>();
    for (const slot of new Set(open.map((d) => cellOf(keyOf(d.source)).slot))) places.set(slot, new Map());
    for (const d of open) {
      const { slot, index } = cellOf(keyOf(d.source));
      const per = Math.ceil(design.mems[slot].width / 8);
      const bit = d.source % BITS;
      const byte = index * per + (bit >> 3);
      const known = places.get(slot)!;
      if (!known.has(byte)) this.place(memoryBytes(design, past.machine, design.mems[slot].path), byte, content, known);
      const there = known.get(byte);
      if (!there) continue;
      d.copies.push(d.source);
      d.source = (there.slot * SLOTS + Math.floor(there.at / there.per)) * BITS + 8 * (there.at % there.per) + (bit & 7);
      d.content = true;
    }
    return dots;
  }

  private place(bytes: Uint8Array, byte: number, content: readonly { slot: number; per: number; bytes: Uint8Array }[], known: Map<number, { slot: number; per: number; at: number } | null>): void {
    let best: { from: number; to: number; order: number; at: number; slot: number; per: number } | null = null;
    for (const order of [1, 2]) {
      const turn = (i: number): number => i ^ (order - 1); // the byte that comes i-th in the content
      const first = Math.max(0, Math.min(bytes.length - NEEDLE, (byte & -NEEDLE)));
      const needle = Uint8Array.from({ length: NEEDLE }, (_, i) => bytes[turn(first + i)]);
      if (new Set(needle).size < NEEDLE_KINDS) continue;
      for (const c of content) {
        for (let p = c.bytes.indexOf(needle[0]); p >= 0 && p + NEEDLE <= c.bytes.length; p = c.bytes.indexOf(needle[0], p + 1)) {
          let n = 1;
          while (n < NEEDLE && c.bytes[p + n] === needle[n]) n++;
          if (n < NEEDLE) continue;
          let from = first;
          let to = first + NEEDLE;
          while (from > 0 && p - (first - from) > 0 && bytes[turn(from - 1)] === c.bytes[p - (first - from) - 1]) from--;
          while (to < bytes.length && p + to - first < c.bytes.length && bytes[turn(to)] === c.bytes[p + to - first]) to++;
          if (!best || to - from > best.to - best.from) best = { from, to, order, at: p - (first - from), slot: c.slot, per: c.per };
        }
      }
    }
    if (!best) return void known.set(byte, null);
    for (let i = best.from; i < best.to; i++) known.set(i ^ (best.order - 1), { slot: best.slot, per: best.per, at: best.at + i - best.from });
    if (!known.has(byte)) known.set(byte, null);
  }
}

// What to change for the painted pixels, each given as its bits, to have the bits of `flipped` the other way: the bits of
// the content. The bits of a pixel that the content cannot say, as copies of one bit would have to differ or a bit is not
// found in it, are `passing`: to change them where the machine holds them lasts until it writes them anew.
export function changesFor(dots: readonly Dot[], pixels: readonly (readonly Bit[])[], flipped: ReadonlySet<Bit>): { content: Bit[]; passing: Bit[] } {
  const asked = new Set(pixels.flat());
  const of = new Map<Bit, Dot>();
  for (const d of dots) for (const b of [d.source, ...d.copies]) if (asked.has(b)) of.set(b, d);
  const kept = new Set<Dot>();
  for (const d of dots) {
    const own = [d.source, ...d.copies].filter((b) => asked.has(b));
    if (d.content && own.length > 0 && own.every((b) => flipped.has(b))) kept.add(d);
  }
  // A pixel is kept with all of its bits, or with none.
  for (let more = true; more;) {
    more = false;
    for (const bits of pixels) {
      const on = bits.filter((b) => flipped.has(b));
      if (on.every((b) => kept.has(of.get(b)!))) continue;
      for (const b of on) more = kept.delete(of.get(b)!) || more;
    }
  }
  return {
    content: [...kept].map((d) => d.source),
    passing: [...flipped].filter((b) => asked.has(b) && !kept.has(of.get(b)!)),
  };
}
