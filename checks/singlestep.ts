// Runs single-instruction test cases (such as those of the SingleStepTests corpora) against any Design.
//
// A case names its state by the paths of the Design's registers and memories: it sets some registers and memory
// cells, runs a number of ticks, checks the signals through a callback, and then compares registers and cells with
// the values it expects. Everything that is true of only one processor (the names of its registers, the meaning
// of its bus signals) belongs to the caller.

import { Machine } from '../src/interpret.ts';
import type { Design } from '../src/ir.ts';
import type { Executor } from '../src/executor.ts';
import type { CheckEnv } from '../src/evidence.ts';

// A run over a corpus that several checks read (the tiers of one Check.sharedRun, say), made once for each env and each
// choice of units, every unit when none is given, so that the corpus is fetched, parsed and run once for all of them.
export function runOnce<R>(run: (env: CheckEnv, units?: readonly string[]) => Promise<R>): (env: CheckEnv, units?: readonly string[]) => Promise<R> {
  const made = new WeakMap<CheckEnv, Map<string, Promise<R>>>();
  return (env, units) => {
    const byUnits = made.get(env) ?? new Map<string, Promise<R>>();
    made.set(env, byUnits);
    const key = units ? JSON.stringify(units) : '';
    let r = byUnits.get(key);
    if (!r) {
      r = run(env, units);
      byUnits.set(key, r);
    }
    return r;
  };
}

// The units of a run (Check.divide): every unit of `all`, or only those that `only` names, in the order of `all`. A
// unit that `all` does not have fails the run.
export function unitsOfRun<T extends string>(all: readonly T[], only?: readonly string[]): T[] {
  const unknown = (only ?? []).filter((u) => !all.includes(u as T));
  if (unknown.length > 0) throw new Error(`the corpus has no units ${unknown.join(', ')}`);
  return all.filter((u) => !only || only.includes(u));
}

export type Cell = { mem: string; index: number; value: bigint };

export type Case<E extends Executor = Machine> = {
  name: string;
  regs: [string, bigint][]; // registers to set before the first tick; every other register starts at its initial value
  cells: Cell[]; // memory cells to set; every other cell starts at 0
  ticks: number;
  // Called for t = 0 .. ticks with the signals settled from the state after t ticks: for t < ticks these are the
  // signals that tick t + 1 sees. Returns a description of what differs, or null.
  signals?: (m: E, t: number) => string | null;
  // Called after `signals` for the same t: true ends the case there, before its `ticks`, for a case that ends when
  // the machine says so rather than after a number of ticks it knows. A case that does not end by `ticks` fails.
  until?: (m: E, t: number) => boolean;
  expectRegs: [string, bigint][];
  expectCells: Cell[];
};

const hex = (v: bigint): string => `0x${v.toString(16)}`;

// One machine that runs case after case, on the reference interpreter or on any other tier (`make`). Between cases
// it resets every register to its initial value and every memory cell that a case set, expected, or reported with
// `touch` to 0, so a case costs time in proportion to its own size, not to the size of the machine's memories.
export class CaseRunner<E extends Executor = Machine> {
  readonly machine: E;
  private readonly regSlots = new Map<string, number>();
  private readonly memSlots = new Map<string, number>();
  private dirty: { slot: number; index: number }[] = [];

  constructor(design: Design, make?: (design: Design) => E) {
    this.machine = make ? make(design) : (new Machine(design) as Executor as E);
    design.regs.forEach((r, i) => this.regSlots.set(r.path, i));
    design.mems.forEach((m, i) => this.memSlots.set(m.path, i));
  }

  private reg(path: string): number {
    const i = this.regSlots.get(path);
    if (i === undefined) throw new Error(`no register "${path}"`);
    return i;
  }

  private mem(path: string): number {
    const i = this.memSlots.get(path);
    if (i === undefined) throw new Error(`no memory "${path}"`);
    return i;
  }

  // Records that a memory cell may have changed, so that the next case starts with it at 0.
  touch(mem: string, index: number): void {
    this.dirty.push({ slot: this.mem(mem), index });
  }

  private reset(): void {
    const m = this.machine;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    for (const d of this.dirty) m.setMemValue(d.slot, d.index, 0n);
    this.dirty = [];
  }

  // Runs one case and returns every difference found; an empty list means that the case passes.
  run(c: Case<E>): string[] {
    const m = this.machine;
    this.reset();
    for (const [path, v] of c.regs) m.setRegValue(this.reg(path), v);
    for (const cell of [...c.cells, ...c.expectCells]) this.touch(cell.mem, cell.index);
    for (const cell of c.cells) m.setMemValue(this.mem(cell.mem), cell.index, cell.value);
    const out: string[] = [];
    m.settle();
    for (let t = 0; t <= c.ticks; t++) {
      const d = c.signals?.(m, t) ?? null;
      if (d !== null) {
        out.push(`after ${t} ticks: ${d}`);
        break;
      }
      if (c.until?.(m, t)) break;
      if (t === c.ticks && c.until) out.push(`it did not end within ${c.ticks} ticks`);
      if (t < c.ticks) {
        m.clock();
        m.settle();
      }
    }
    for (const [path, v] of c.expectRegs) {
      const got = m.regValue(this.reg(path));
      if (got !== v) out.push(`${path} is ${hex(got)}, expected ${hex(v)}`);
    }
    for (const cell of c.expectCells) {
      const got = m.memValue(this.mem(cell.mem), cell.index);
      if (got !== cell.value) out.push(`${cell.mem}[${hex(BigInt(cell.index))}] is ${hex(got)}, expected ${hex(cell.value)}`);
    }
    return out;
  }
}
