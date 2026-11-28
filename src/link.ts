// The side-by-side check of a Link (ir.ts): runs the lower and the higher Machine together, and at every pair of
// corresponding ticks compares the higher state with the state mapped from the lower one.

import type { Link } from './ir.ts';
import type { Machine } from './interpret.ts';

export type LinkDifference = { path: string; index: number | null; higher: bigint; mapped: bigint };

export type Divergence = {
  point: number; // the number of corresponding ticks that matched before this one
  lowerTick: number;
  higherTick: number;
  reason: string;
  differences: LinkDifference[];
};

// ended: 'points' when the requested number of corresponding ticks matched; 'stopped' when neither machine reached
// another corresponding tick within the tick budget (for example, both halted).
export type LinkRun = { points: number; lowerTicks: number; higherTicks: number; ended: 'points' | 'stopped' | 'diverged'; divergence: Divergence | null };

export class LinkChecker {
  private readonly link: Link;
  private readonly lower: Machine;
  private readonly higher: Machine;
  private readonly maps: ({ k: 'reg'; path: string; higher: number; value: () => bigint } | { k: 'mem'; path: string; higher: number; lower: number })[];

  constructor(link: Link, lower: Machine, higher: Machine) {
    if (lower.design !== link.lower || higher.design !== link.higher) throw new Error('the machines are not of the link\'s Designs');
    this.link = link;
    this.lower = lower;
    this.higher = higher;
    this.maps = link.maps.map((m) => (m.k === 'reg' ? { ...m, value: lower.evaluator(m.value, link.tables) } : m));
  }

  // Runs both machines from their current states through `points` corresponding ticks. `budget` is the most ticks
  // either machine may run between two corresponding ticks.
  run(points: number, budget: number): LinkRun {
    const result: LinkRun = { points: 0, lowerTicks: 0, higherTicks: 0, ended: 'points', divergence: null };
    this.lower.recordWrites(true);
    this.higher.recordWrites(true);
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
        const differences = this.compare(first);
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
      this.lower.recordWrites(false);
      this.higher.recordWrites(false);
    }
  }

  private diverged(result: LinkRun, reason: string, differences: LinkDifference[]): LinkRun {
    result.ended = 'diverged';
    result.divergence = { point: result.points, lowerTick: result.lowerTicks, higherTick: result.higherTicks, reason, differences };
    return result;
  }

  // Ticks `m` until a settled tick has `at` set (or any settled tick when `at` is null); that tick is not clocked.
  private advance(m: Machine, at: number | null, budget: number): { at: boolean; ticks: number } {
    for (let ticks = 0; ticks <= budget; ticks++) {
      m.settle();
      if (at === null || m.sigs[at] === 1n) return { at: true, ticks };
      m.clock();
    }
    return { at: false, ticks: budget + 1 };
  }

  // Compares every mapped element; memories in full at the first corresponding tick, and after that only the
  // elements that either machine wrote since the previous one.
  private compare(full: boolean): LinkDifference[] {
    const out: LinkDifference[] = [];
    for (const m of this.maps) {
      if (m.k === 'reg') {
        const mapped = m.value();
        const higher = this.higher.regs[m.higher];
        if (mapped !== higher) out.push({ path: m.path, index: null, higher, mapped });
        continue;
      }
      const hi = this.higher.mems[m.higher];
      const lo = this.lower.mems[m.lower];
      const indices = full ? hi.keys() : new Set([...this.higher.takeWrites(m.higher), ...this.lower.takeWrites(m.lower)]);
      for (const i of indices) if (hi[i] !== lo[i]) out.push({ path: m.path, index: i, higher: hi[i], mapped: lo[i] });
    }
    if (full) {
      for (let i = 0; i < this.higher.mems.length; i++) this.higher.takeWrites(i);
      for (let i = 0; i < this.lower.mems.length; i++) this.lower.takeWrites(i);
    }
    return out;
  }
}
