// The side-by-side check of a Link (ir.ts): runs the lower and the higher machine together, on any executors, and at
// every pair of corresponding ticks compares the higher state with the state mapped from the lower one.

import type { Design, Link } from './ir.ts';
import { recordsWrites, type Executor, type RecordsWrites } from './executor.ts';
import { evaluatorFor } from './interpret.ts';
import { Analysis, hostWatchOf } from './analysis.ts';

export type LinkDifference = { path: string; index: number | null; higher: bigint; mapped: bigint };

export type LinkDivergence = {
  point: number; // the number of corresponding ticks that matched before this one
  lowerTick: number;
  higherTick: number;
  reason: string;
  differences: LinkDifference[];
};

// ended: 'points' when the requested number of corresponding ticks matched; 'stopped' when neither machine reached
// another corresponding tick within the tick budget (for example, both halted); 'limit' when the lower machine
// reached no corresponding tick before its limit of ticks in all, and the higher machine did within the budget.
export type LinkRun = { points: number; lowerTicks: number; higherTicks: number; ended: 'points' | 'stopped' | 'limit' | 'diverged'; divergence: LinkDivergence | null };

type Reached = { at: boolean; ticks: number };

// The signals that an executor's run watches to find the ticks in which `at` is 1: those that a host watches when `at` is one of them, since an executor may run fastest watching those (compile.ts); `at` alone
// otherwise.
function watching(design: Design, at: number): number[] {
  const host = hostWatchOf(design);
  return host.includes(at) ? host : [at];
}

// Whether two arrays are of one kind and hold the same: compared 32 bits at a time, which makes comparing the whole of
// large memories at every corresponding tick cheap. False says only that this does not show them equal.
function sameHeld(a: Uint8Array | Uint16Array | Uint32Array | null | undefined, b: Uint8Array | Uint16Array | Uint32Array | null | undefined): boolean {
  if (!a || !b || a.BYTES_PER_ELEMENT !== b.BYTES_PER_ELEMENT || a.length !== b.length || a.byteOffset % 4 !== 0 || b.byteOffset % 4 !== 0) return false;
  const words = Math.floor(a.byteLength / 4);
  const x = new Uint32Array(a.buffer, a.byteOffset, words);
  const y = new Uint32Array(b.buffer, b.byteOffset, words);
  for (let i = 0; i < words; i++) if (x[i] !== y[i]) return false;
  for (let i = words * 4 / a.BYTES_PER_ELEMENT; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class LinkChecker {
  private readonly link: Link;
  private readonly lower: Executor;
  private readonly higher: Executor;
  // fixed: neither Design's ticks write the memory on either side, so it changes only between runs
  // when: whether the map holds at the current corresponding tick (always, without a condition); compared: whether it
  // has been compared in full since run() began
  private readonly maps: ((
    | { k: 'reg'; path: string; higher: number; value: () => bigint }
    | { k: 'mem'; path: string; higher: number; lower: number; offset: number; fixed: boolean }
    | { k: 'elem'; path: string; higher: number; value: (index: bigint) => bigint }
  ) & { when: () => boolean; compared: boolean })[];
  private readonly whenLower: (() => bigint) | null;
  private readonly whenHigher: (() => bigint) | null;

  constructor(link: Link, lower: Executor, higher: Executor) {
    if (lower.design !== link.lower || higher.design !== link.higher) throw new Error('the machines are not of the link\'s Designs');
    if ([link.lower, link.higher].some((d) => d.host.media.some((m) => m.part))) throw new Error('a link\'s machines read no medium in parts');
    this.link = link;
    this.lower = lower;
    this.higher = higher;
    const lowerFixed = new Analysis(link.lower).readOnly;
    const higherFixed = new Analysis(link.higher).readOnly;
    this.maps = link.maps.map((m) => {
      const cond = m.when === null ? null : evaluatorFor(lower, m.when, link.tables);
      const extra = { when: cond === null ? () => true : () => cond() === 1n, compared: false };
      return m.k === 'mem'
        ? { ...m, ...extra, fixed: lowerFixed[m.lower] && higherFixed[m.higher] }
        : { ...m, ...extra, value: evaluatorFor(lower, m.value, link.tables) };
    });
    this.whenLower = link.whenLower ? evaluatorFor(lower, link.whenLower, link.tables) : null;
    this.whenHigher = link.whenHigher ? evaluatorFor(higher, link.whenHigher, link.tables) : null;
  }

  // Runs the lower machine to its next corresponding tick, settled and not yet clocked, within `budget` ticks, and
  // sets the higher machine's state to the state mapped from the lower one there; run() then starts from that pair of
  // corresponding ticks. The link must map every register and memory of the higher Design. Returns false, changing
  // the higher machine in nothing, when the lower machine reaches no corresponding tick within the budget.
  adopt(budget: number): boolean {
    const lo = this.lower;
    const hi = this.higher;
    const regs = new Set(this.maps.flatMap((m) => (m.k === 'reg' ? [m.higher] : [])));
    const mems = new Set(this.maps.flatMap((m) => (m.k === 'reg' ? [] : [m.higher])));
    const unmapped = [
      ...this.link.higher.regs.filter((_, slot) => !regs.has(slot)).map((r) => r.path),
      ...this.link.higher.mems.filter((_, slot) => !mems.has(slot)).map((x) => x.path),
    ];
    if (unmapped.length > 0) throw new Error(`the link does not map ${unmapped.join(', ')}, so the higher state cannot be taken from the lower one`);
    for (let n = 0; ; n++) {
      lo.settle();
      if (lo.signalValue(this.link.atLower) === 1n && (this.whenLower === null || this.whenLower() === 1n)) break;
      if (n === budget) return false;
      lo.clock();
    }
    for (const m of this.maps) {
      if (m.k === 'reg') hi.setRegValue(m.higher, m.value());
      else if (m.k === 'elem') for (let i = 0; i < this.link.higher.mems[m.higher].size; i++) hi.setMemValue(m.higher, i, m.value(BigInt(i)));
      else for (let i = 0; i < this.link.higher.mems[m.higher].size; i++) hi.setMemValue(m.higher, i, lo.memValue(m.lower, m.offset + i));
    }
    return true;
  }

  // Runs both machines from their current states through `points` corresponding ticks. `budget` is the most ticks
  // either machine may run between two corresponding ticks. `inputs`, when given, is called at each pair of
  // corresponding ticks once their states agree, before either machine clocks, with the number of pairs before it;
  // the inputs it sets on either machine hold from that tick on. `limit`, when given, is the most ticks that the lower
  // machine may run in all: the run ends at the last pair of corresponding ticks within it ('stopped' when the higher
  // machine, too, reaches no other within the budget). Each machine runs through its executor's `run`, so that ticks
  // between corresponding ones run at the executor's full speed.
  run(points: number, budget: number, inputs?: (point: number) => void, limit = Infinity): LinkRun {
    const result: LinkRun = { points: 0, lowerTicks: 0, higherTicks: 0, ended: 'points', divergence: null };
    const lo = this.lower;
    const hi = this.higher;
    // Without write records from both executors, every memory is compared in full at every corresponding tick.
    const incremental = recordsWrites(lo) && recordsWrites(hi);
    if (incremental) {
      lo.recordWrites(true);
      hi.recordWrites(true);
    }
    for (const m of this.maps) m.compared = false;
    try {
      let first = true;
      while (result.points < points) {
        let higher: Reached | null = null;
        let differences: LinkDifference[] = [];
        // reach runs up to room + 1 ticks, the corresponding one included.
        const room = Math.min(budget, limit - result.lowerTicks - 1);
        if (room < 0) {
          result.ended = 'limit';
          return result;
        }
        const lower = this.reach(lo, this.link.atLower, this.whenLower, room, () => {
          higher = this.reach(hi, this.link.atHigher, this.whenHigher, budget, () => {
            differences = this.compare(first, !incremental);
            first = false;
            if (differences.length > 0 || !inputs) return;
            inputs(result.points);
            lo.settle();
            hi.settle();
          });
        });
        // The lower machine reached no corresponding tick: run the higher one to learn whether it does.
        const h: Reached = higher ?? this.reach(hi, this.link.atHigher, this.whenHigher, budget, () => {});
        result.lowerTicks += lower.ticks;
        result.higherTicks += h.ticks;
        if (!lower.at && !h.at) {
          result.ended = 'stopped';
          return result;
        }
        // The higher machine reached one, and the lower one might have past its limit.
        if (!lower.at && room < budget) {
          result.ended = 'limit';
          return result;
        }
        if (lower.at !== h.at) {
          const which = lower.at ? 'higher' : 'lower';
          return this.diverged(result, `the ${which} machine reached no corresponding tick within ${budget} ticks`, [], 0);
        }
        if (differences.length > 0) return this.diverged(result, 'the mapped states differ', differences, 1);
        result.points++;
      }
      return result;
    } finally {
      if (incremental) {
        lo.recordWrites(false);
        hi.recordWrites(false);
      }
    }
  }

  // `at`: 1 when the ticks counted include the corresponding tick at which the machines diverged, 0 when they do not.
  private diverged(result: LinkRun, reason: string, differences: LinkDifference[], at: number): LinkRun {
    result.ended = 'diverged';
    result.divergence = { point: result.points, lowerTick: result.lowerTicks - at, higherTick: result.higherTicks - at, reason, differences };
    return result;
  }

  // Runs `m` until a settled tick has `at` set and `when` (if any) 1 (any tick when `at` is null), calls `there` in
  // that tick, then clocks it. At most budget + 1 ticks run. ticks: the ticks run, the corresponding one included.
  private reach(m: Executor, at: number | null, when: (() => bigint) | null, budget: number, there: () => void): Reached {
    if (at === null) {
      m.settle();
      there();
      m.clock();
      return { at: true, ticks: 1 };
    }
    let reached = false;
    const ticks = m.run(budget + 1, watching(m.design, at), () => {
      if (m.signalValue(at) !== 1n || (when !== null && when() !== 1n)) return false;
      reached = true;
      there();
      return true;
    });
    return { at: reached, ticks };
  }

  // Compares every mapped element of the maps that hold at this corresponding tick. The first time in a run that a
  // memory's map holds, the memory is compared in full; after that, none of a memory that neither Design writes, and
  // of the others the elements that either executor wrote since the map was last compared, or every element when
  // `full`. A memory mapped element by element from expressions is compared in full whenever its map holds, since any
  // part of the lower state may change an element.
  private compare(first: boolean, full: boolean): LinkDifference[] {
    const out: LinkDifference[] = [];
    const lo = this.lower;
    const hi = this.higher;
    // The elements written since the previous corresponding tick, taken once for each memory of either Design.
    const written = (e: Executor, slot: number, cache: Map<number, number[]>): number[] => {
      let w = cache.get(slot);
      if (!w) {
        w = (e as Executor & RecordsWrites).takeWrites(slot);
        cache.set(slot, w);
      }
      return w;
    };
    const hiWritten = new Map<number, number[]>();
    const loWritten = new Map<number, number[]>();
    // The memories of maps that do not hold here, whose writes are kept until their maps are compared.
    const keepHigher = new Set<number>();
    const keepLower = new Set<number>();
    for (const m of this.maps) {
      if (!m.when()) {
        if (m.k !== 'reg') keepHigher.add(m.higher);
        if (m.k === 'mem') keepLower.add(m.lower);
        continue;
      }
      const whole = !m.compared;
      m.compared = true;
      if (m.k === 'reg') {
        const mapped = m.value();
        const higher = hi.regValue(m.higher);
        if (mapped !== higher) out.push({ path: m.path, index: null, higher, mapped });
        continue;
      }
      if (m.k === 'elem') {
        out.push(...this.compareElements(m.path, m.higher, m.value));
        if (!first && !full) written(hi, m.higher, hiWritten);
        continue;
      }
      const size = this.link.higher.mems[m.higher].size;
      if (m.fixed && !whole) continue;
      if (whole || full) {
        if (!first && !full) {
          written(hi, m.higher, hiWritten);
          written(lo, m.lower, loWritten);
        }
        out.push(...this.compareAll(m.path, m.higher, m.lower, m.offset));
        continue;
      }
      const set = new Set(written(hi, m.higher, hiWritten));
      for (const i of written(lo, m.lower, loWritten)) if (i >= m.offset && i < m.offset + size) set.add(i - m.offset);
      for (const i of set) {
        const h = hi.memValue(m.higher, i);
        const l = lo.memValue(m.lower, m.offset + i);
        if (h !== l) out.push({ path: m.path, index: i, higher: h, mapped: l });
      }
    }
    if ((first || full) && recordsWrites(lo) && recordsWrites(hi)) {
      for (let i = 0; i < this.link.higher.mems.length; i++) if (!keepHigher.has(i)) hi.takeWrites(i);
      for (let i = 0; i < this.link.lower.mems.length; i++) if (!keepLower.has(i)) lo.takeWrites(i);
    }
    return out;
  }

  // Every element of higher memory `higher` against its value mapped from the lower state.
  private compareElements(path: string, higher: number, value: (index: bigint) => bigint): LinkDifference[] {
    const out: LinkDifference[] = [];
    const h = this.link.higher.mems[higher];
    const hv = h.width <= 32 ? new Uint32Array(h.size) : null;
    if (hv) this.higher.copyMemory(higher, hv);
    for (let i = 0; i < h.size; i++) {
      const hb = hv ? BigInt(hv[i]) : this.higher.memValue(higher, i);
      const mb = value(BigInt(i));
      if (hb !== mb) out.push({ path, index: i, higher: hb, mapped: mb });
    }
    return out;
  }

  // Every element of higher memory `higher` against lower memory `lower` from `offset`.
  private compareAll(path: string, higher: number, lower: number, offset: number): LinkDifference[] {
    const out: LinkDifference[] = [];
    const h = this.link.higher.mems[higher];
    const l = this.link.lower.mems[lower];
    if (offset === 0 && h.size === l.size && sameHeld(this.higher.heldMemory?.(higher), this.lower.heldMemory?.(lower))) return out;
    if (h.width <= 32 && l.width <= 32) {
      const hv = new Uint32Array(h.size);
      const lv = new Uint32Array(l.size);
      this.higher.copyMemory(higher, hv);
      this.lower.copyMemory(lower, lv);
      for (let i = 0; i < h.size; i++) {
        if (hv[i] !== lv[offset + i]) out.push({ path, index: i, higher: BigInt(hv[i]), mapped: BigInt(lv[offset + i]) });
      }
      return out;
    }
    for (let i = 0; i < h.size; i++) {
      const hb = this.higher.memValue(higher, i);
      const lb = this.lower.memValue(lower, offset + i);
      if (hb !== lb) out.push({ path, index: i, higher: hb, mapped: lb });
    }
    return out;
  }
}
