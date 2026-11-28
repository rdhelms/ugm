// The side-by-side check of a Link (ir.ts): runs the lower and the higher machine together, on any executors, and at
// every pair of corresponding ticks compares the higher state with the state mapped from the lower one.

import type { Link } from './ir.ts';
import { recordsWrites, type Executor, type RecordsWrites } from './executor.ts';
import { evaluatorFor } from './interpret.ts';

export type LinkDifference = { path: string; index: number | null; higher: bigint; mapped: bigint };

export type LinkDivergence = {
  point: number; // the number of corresponding ticks that matched before this one
  lowerTick: number;
  higherTick: number;
  reason: string;
  differences: LinkDifference[];
};

// ended: 'points' when the requested number of corresponding ticks matched; 'stopped' when neither machine reached
// another corresponding tick within the tick budget (for example, both halted).
export type LinkRun = { points: number; lowerTicks: number; higherTicks: number; ended: 'points' | 'stopped' | 'diverged'; divergence: LinkDivergence | null };

export class LinkChecker {
  private readonly link: Link;
  private readonly lower: Executor;
  private readonly higher: Executor;
  private readonly maps: ({ k: 'reg'; path: string; higher: number; value: () => bigint } | { k: 'mem'; path: string; higher: number; lower: number })[];

  constructor(link: Link, lower: Executor, higher: Executor) {
    if (lower.design !== link.lower || higher.design !== link.higher) throw new Error('the machines are not of the link\'s Designs');
    this.link = link;
    this.lower = lower;
    this.higher = higher;
    this.maps = link.maps.map((m) => (m.k === 'reg' ? { ...m, value: evaluatorFor(lower, m.value, link.tables) } : m));
  }

  // Runs both machines from their current states through `points` corresponding ticks. `budget` is the most ticks
  // either machine may run between two corresponding ticks.
  run(points: number, budget: number): LinkRun {
    const result: LinkRun = { points: 0, lowerTicks: 0, higherTicks: 0, ended: 'points', divergence: null };
    const lo = this.lower;
    const hi = this.higher;
    // Without write records from both executors, every memory is compared in full at every corresponding tick.
    const incremental = recordsWrites(lo) && recordsWrites(hi);
    if (incremental) {
      lo.recordWrites(true);
      hi.recordWrites(true);
    }
    try {
      let first = true;
      while (result.points < points) {
        const lo = this.advance(this.lower, this.link.atLower, budget);
        const hi = this.advance(this.higher, this.link.atHigher, budget);
        result.lowerTicks += lo.ticks;
        result.higherTicks += hi.ticks;
        if (!lo.at && !hi.at) {
          result.ended = 'stopped';
          return result;
        }
        if (lo.at !== hi.at) {
          const which = lo.at ? 'higher' : 'lower';
          return this.diverged(result, `the ${which} machine reached no corresponding tick within ${budget} ticks`, []);
        }
        const differences = this.compare(first || !incremental);
        first = false;
        if (differences.length > 0) return this.diverged(result, 'the mapped states differ', differences);
        result.points++;
        this.lower.clock();
        this.higher.clock();
        result.lowerTicks++;
        result.higherTicks++;
      }
      return result;
    } finally {
      if (incremental) {
        lo.recordWrites(false);
        hi.recordWrites(false);
      }
    }
  }

  private diverged(result: LinkRun, reason: string, differences: LinkDifference[]): LinkRun {
    result.ended = 'diverged';
    result.divergence = { point: result.points, lowerTick: result.lowerTicks, higherTick: result.higherTicks, reason, differences };
    return result;
  }

  // Ticks `m` until a settled tick has `at` set (or any settled tick when `at` is null); that tick is not clocked.
  private advance(m: Executor, at: number | null, budget: number): { at: boolean; ticks: number } {
    for (let ticks = 0; ticks <= budget; ticks++) {
      m.settle();
      if (at === null || m.signalValue(at) === 1n) return { at: true, ticks };
      m.clock();
    }
    return { at: false, ticks: budget + 1 };
  }

  // Compares every mapped element: memories in full when `full`, otherwise only the elements that either executor
  // wrote since the previous corresponding tick.
  private compare(full: boolean): LinkDifference[] {
    const out: LinkDifference[] = [];
    const lo = this.lower;
    const hi = this.higher;
    for (const m of this.maps) {
      if (m.k === 'reg') {
        const mapped = m.value();
        const higher = hi.regValue(m.higher);
        if (mapped !== higher) out.push({ path: m.path, index: null, higher, mapped });
        continue;
      }
      const size = this.link.higher.mems[m.higher].size;
      const indices: Iterable<number> = full
        ? Array.from({ length: size }, (_, i) => i)
        : new Set([...(hi as Executor & RecordsWrites).takeWrites(m.higher), ...(lo as Executor & RecordsWrites).takeWrites(m.lower)]);
      for (const i of indices) {
        const h = hi.memValue(m.higher, i);
        const l = lo.memValue(m.lower, i);
        if (h !== l) out.push({ path: m.path, index: i, higher: h, mapped: l });
      }
    }
    if (full && recordsWrites(lo) && recordsWrites(hi)) {
      for (let i = 0; i < this.link.higher.mems.length; i++) hi.takeWrites(i);
      for (let i = 0; i < this.link.lower.mems.length; i++) lo.takeWrites(i);
    }
    return out;
  }
}
