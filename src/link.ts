// The side-by-side check of a Link (ir.ts): runs the lower and the higher machine together, on any executors, and at
// every pair of corresponding ticks compares the higher state with the state mapped from the lower one.

import type { Design, Link } from './ir.ts';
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

type Reached = { at: boolean; ticks: number };

// The signals that an executor's run watches to find the ticks in which `at` is 1: the host's frame and strobe
// signals when `at` is one of them, since an executor may run fastest watching those (compile.ts); `at` alone
// otherwise.
function watching(design: Design, at: number): number[] {
  const host = [...new Set([...design.host.video.map((v) => v.frame), ...design.host.audio.map((a) => a.strobe)])];
  return host.includes(at) ? host : [at];
}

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
  // either machine may run between two corresponding ticks. `inputs`, when given, is called at each pair of
  // corresponding ticks once their states agree, before either machine clocks, with the number of pairs before it;
  // the inputs it sets on either machine hold from that tick on. Each machine runs through its executor's `run`, so
  // that ticks between corresponding ones run at the executor's full speed.
  run(points: number, budget: number, inputs?: (point: number) => void): LinkRun {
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
        let higher: Reached | null = null;
        let differences: LinkDifference[] = [];
        const lower = this.reach(lo, this.link.atLower, budget, () => {
          higher = this.reach(hi, this.link.atHigher, budget, () => {
            differences = this.compare(first || !incremental);
            first = false;
            if (differences.length > 0 || !inputs) return;
            inputs(result.points);
            lo.settle();
            hi.settle();
          });
        });
        // The lower machine reached no corresponding tick: run the higher one to learn whether it does.
        const h: Reached = higher ?? this.reach(hi, this.link.atHigher, budget, () => {});
        result.lowerTicks += lower.ticks;
        result.higherTicks += h.ticks;
        if (!lower.at && !h.at) {
          result.ended = 'stopped';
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

  // Runs `m` until a settled tick has `at` set (any tick when `at` is null), calls `there` in that tick, then clocks
  // it. At most budget + 1 ticks run. ticks: the ticks run, the corresponding one included.
  private reach(m: Executor, at: number | null, budget: number, there: () => void): Reached {
    if (at === null) {
      m.settle();
      there();
      m.clock();
      return { at: true, ticks: 1 };
    }
    let reached = false;
    const ticks = m.run(budget + 1, watching(m.design, at), () => {
      if (m.signalValue(at) !== 1n) return false;
      reached = true;
      there();
      return true;
    });
    return { at: reached, ticks };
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
