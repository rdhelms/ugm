// The reference interpreter. Its behaviour defines what every Design means (see ir.ts for the model).
//
// Each expression and statement of the Design is turned once into a JavaScript closure over the machine's state
// arrays. All values are JavaScript bigints, so every width is exact; nothing here uses floating point, and
// nothing reads time, randomness, or any other state of the host.

import type * as I from './ir.ts';
import { forChildren } from './analysis.ts';
import type { Executor, RecordsWrites, Tier } from './executor.ts';

type Frame = bigint[]; // a routine's locals, followed by one slot for its return value
type Eval = (f: Frame) => bigint;
type Exec = (f: Frame) => boolean; // true when a "return" ran

const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;

type Env = {
  regs: bigint[];
  mems: bigint[][];
  sigs: bigint[];
  tables: I.Table[];
  fns: (I.Routine & { run?: Exec })[];
  procs: (I.Routine & { run?: Exec })[];
  // when on: the elements written in each memory; always: how many writes each memory has taken (copyMemory)
  writes: { on: boolean; mems: Set<number>[]; counts: number[] };
};

function toSigned(v: bigint, w: number): bigint {
  return v >= 1n << BigInt(w - 1) ? v - (1n << BigInt(w)) : v;
}

function expr(e: I.Expr, env: Env): Eval {
  const w = e.w;
  const mask = maskOf(w);
  switch (e.k) {
    case 'const': {
      const v = e.v;
      return () => v;
    }
    case 'reg': {
      const regs = env.regs;
      const slot = e.slot;
      return () => regs[slot];
    }
    case 'sig': {
      const sigs = env.sigs;
      const slot = e.slot;
      return () => sigs[slot];
    }
    case 'local': {
      const slot = e.slot;
      return (f) => f[slot];
    }
    case 'mem':
    case 'table': {
      const cells = e.k === 'mem' ? env.mems[e.slot] : env.tables[e.table].values;
      const size = BigInt(cells.length);
      const index = expr(e.index, env);
      // An index past the end reads 0.
      return (f) => {
        const i = index(f);
        return i < size ? cells[Number(i)] : 0n;
      };
    }
    case 'slice': {
      const x = expr(e.e, env);
      const lo = BigInt(e.lo);
      return (f) => (x(f) >> lo) & mask;
    }
    case 'not': {
      const x = expr(e.e, env);
      return (f) => ~x(f) & mask;
    }
    case 'neg': {
      const x = expr(e.e, env);
      return (f) => -x(f) & mask;
    }
    case 'zext':
      return expr(e.e, env);
    case 'sext': {
      const x = expr(e.e, env);
      const sign = 1n << BigInt(e.e.w - 1);
      const ext = mask ^ maskOf(e.e.w);
      return (f) => {
        const v = x(f);
        return v & sign ? v | ext : v;
      };
    }
    case 'cat': {
      const parts = e.parts.map((p) => ({ x: expr(p, env), w: BigInt(p.w) }));
      return (f) => {
        let v = 0n;
        for (const p of parts) v = (v << p.w) | p.x(f);
        return v;
      };
    }
    case 'mux': {
      const c = expr(e.c, env);
      const t = expr(e.t, env);
      const g = expr(e.f, env);
      return (f) => (c(f) !== 0n ? t(f) : g(f));
    }
    case 'call': {
      const r = env.fns[e.fn];
      const args = e.args.map((a) => expr(a, env));
      const n = r.locals.length;
      return (f) => {
        const callee: Frame = new Array(n + 1).fill(0n);
        for (let i = 0; i < args.length; i++) callee[i] = args[i](f);
        r.run!(callee);
        return callee[n];
      };
    }
    case 'bin':
      return binary(e.op, expr(e.l, env), expr(e.r, env), e.l.w, mask);
  }
}

function binary(op: I.BinOp, l: Eval, r: Eval, ow: number, mask: bigint): Eval {
  const bw = BigInt(ow); // operand width
  switch (op) {
    case 'add': return (f) => (l(f) + r(f)) & mask;
    case 'sub': return (f) => (l(f) - r(f)) & mask;
    case 'mul': return (f) => (l(f) * r(f)) & mask;
    // Division by zero gives all ones; the remainder of a division by zero is the dividend.
    case 'divu': return (f) => { const b = r(f); return b === 0n ? mask : l(f) / b; };
    case 'remu': return (f) => { const a = l(f); const b = r(f); return b === 0n ? a : a % b; };
    case 'and': return (f) => l(f) & r(f);
    case 'or': return (f) => l(f) | r(f);
    case 'xor': return (f) => l(f) ^ r(f);
    // Shifting by the width or more gives 0 (shl, shr) or copies of the sign bit (sar).
    case 'shl': return (f) => { const a = l(f); const b = r(f); return b >= bw ? 0n : (a << b) & mask; };
    case 'shr': return (f) => { const a = l(f); const b = r(f); return b >= bw ? 0n : a >> b; };
    case 'sar': return (f) => { const a = toSigned(l(f), ow); const b = r(f); return (a >> (b >= bw ? bw : b)) & mask; };
    case 'eq': return (f) => (l(f) === r(f) ? 1n : 0n);
    case 'ne': return (f) => (l(f) !== r(f) ? 1n : 0n);
    case 'ltu': return (f) => (l(f) < r(f) ? 1n : 0n);
    case 'leu': return (f) => (l(f) <= r(f) ? 1n : 0n);
    case 'lts': return (f) => (toSigned(l(f), ow) < toSigned(r(f), ow) ? 1n : 0n);
    case 'les': return (f) => (toSigned(l(f), ow) <= toSigned(r(f), ow) ? 1n : 0n);
  }
}

function block(body: I.Stmt[], env: Env): Exec {
  const stmts = body.map((s) => stmt(s, env));
  return (f) => {
    for (const s of stmts) if (s(f)) return true;
    return false;
  };
}

function stmt(s: I.Stmt, env: Env): Exec {
  switch (s.k) {
    case 'set': {
      const value = expr(s.value, env);
      const lo = BigInt(s.lo);
      const field = maskOf(s.w) << lo;
      const p = s.place;
      if (p.k === 'mem') {
        const cells = env.mems[p.slot];
        const size = BigInt(cells.length);
        const index = expr(p.index, env);
        const writes = env.writes;
        const written = writes.mems[p.slot];
        const counts = writes.counts;
        const slot = p.slot;
        // A write past the end changes nothing.
        return (f) => {
          const i = index(f);
          const v = value(f);
          if (i < size) {
            const n = Number(i);
            cells[n] = (cells[n] & ~field) | (v << lo);
            counts[slot]++;
            if (writes.on) written.add(n);
          }
          return false;
        };
      }
      const cells = p.k === 'reg' ? env.regs : null;
      const slot = p.slot;
      if (cells) {
        return (f) => {
          cells[slot] = (cells[slot] & ~field) | (value(f) << lo);
          return false;
        };
      }
      return (f) => {
        f[slot] = (f[slot] & ~field) | (value(f) << lo);
        return false;
      };
    }
    case 'if': {
      const c = expr(s.cond, env);
      const t = block(s.then, env);
      const g = block(s.else, env);
      return (f) => (c(f) !== 0n ? t(f) : g(f));
    }
    case 'match': {
      const subject = expr(s.subject, env);
      const arms = s.arms.map((a) => ({ patterns: a.patterns, body: block(a.body, env) }));
      return (f) => {
        const v = subject(f);
        for (const a of arms) {
          for (const p of a.patterns) if ((v & p.care) === p.value) return a.body(f);
        }
        return false;
      };
    }
    case 'for': {
      const body = block(s.body, env);
      const { local, from, to } = s;
      return (f) => {
        for (let i = from; i < to; i++) {
          f[local] = i;
          if (body(f)) return true;
        }
        return false;
      };
    }
    case 'proc': {
      const r = env.procs[s.proc];
      const args = s.args.map((a) => expr(a, env));
      const n = r.locals.length;
      return (f) => {
        const callee: Frame = new Array(n + 1).fill(0n);
        for (let i = 0; i < args.length; i++) callee[i] = args[i](f);
        r.run!(callee);
        return false;
      };
    }
    case 'return': {
      if (!s.value) return () => true;
      const value = expr(s.value, env);
      return (f) => {
        f[f.length - 1] = value(f);
        return true;
      };
    }
  }
}

function compileRoutines(env: Env): void {
  // Routines refer to each other by index, so each one's closure is created before any of them runs.
  for (const r of [...env.fns, ...env.procs]) {
    let compiled: Exec | null = null;
    r.run = (f) => {
      compiled ??= block(r.body, env);
      return compiled(f);
    };
  }
}

// The value of an expression that reads no state, no signals, and no locals.
export function evaluateConstant(e: I.Expr, tables: I.Table[]): bigint {
  const env: Env = { regs: [], mems: [], sigs: [], tables, fns: [], procs: [], writes: { on: false, mems: [], counts: [] } };
  return expr(e, env)([0n]);
}

// A constant expression of local 0 (and of tables), as a function of local 0's value.
export function constantFunction(e: I.Expr, tables: I.Table[]): (local0: bigint) => bigint {
  const env: Env = { regs: [], mems: [], sigs: [], tables, fns: [], procs: [], writes: { on: false, mems: [], counts: [] } };
  const f = expr(e, env);
  return (local0) => f([local0]);
}

// The reference executor: one machine described by a Design, with its state, its signals, and the two phases of a
// tick.
export class Machine implements Executor, RecordsWrites {
  readonly design: I.Design;
  readonly regs: bigint[];
  readonly mems: bigint[][]; // written from outside only through setMemValue and writeMemory, which count writes
  readonly sigs: bigint[];
  private readonly env: Env;
  private readonly combs: { slot: number; value: Eval }[];
  private readonly tickBodies: { body: Exec; frame: number }[];

  constructor(design: I.Design) {
    this.design = design;
    this.regs = design.regs.map((r) => r.init);
    this.mems = design.mems.map((m) => (m.init === null ? new Array<bigint>(m.size).fill(0n) : [...design.tables[m.init].values]));
    this.sigs = design.signals.map(() => 0n);
    const env: Env = {
      regs: this.regs,
      mems: this.mems,
      sigs: this.sigs,
      tables: design.tables,
      fns: design.fns.map((r) => ({ ...r })),
      procs: design.procs.map((r) => ({ ...r })),
      writes: { on: false, mems: design.mems.map(() => new Set<number>()), counts: design.mems.map(() => 0) },
    };
    this.env = env;
    compileRoutines(env);
    this.combs = design.comb.map((c) => ({ slot: c.signal, value: expr(c.value, env) }));
    this.tickBodies = design.ticks.map((t) => ({ body: block(t.body, env), frame: t.locals.length + 1 }));
  }

  // Phase 1 of a tick: compute every signal from the state and the host inputs.
  settle(): void {
    const none: Frame = [0n];
    for (const c of this.combs) this.sigs[c.slot] = c.value(none);
  }

  // Phase 2 of a tick: run every tick body against the settled signals.
  clock(): void {
    for (const t of this.tickBodies) t.body(new Array(t.frame).fill(0n));
  }

  step(): void {
    this.settle();
    this.clock();
  }

  // An expression over this machine's state and signals (one that calls no routines), as a function of the
  // current state. `tables` are the tables its `table` nodes index.
  // `index` is the value of local 0 (link.ts's element maps); 0 when not given.
  evaluator(e: I.Expr, tables: I.Table[] = this.design.tables): (index?: bigint) => bigint {
    const x = expr(e, { ...this.env, tables, fns: [], procs: [] });
    const frame: Frame = [0n, 0n];
    return (index = 0n) => {
      frame[0] = index;
      return x(frame);
    };
  }

  // Starts (or stops) recording which elements of each memory are written; takeWrites returns and clears them.
  recordWrites(on: boolean): void {
    this.env.writes.on = on;
    for (const s of this.env.writes.mems) s.clear();
  }

  takeWrites(mem: number): number[] {
    const set = this.env.writes.mems[mem];
    const out = [...set];
    set.clear();
    return out;
  }

  run(ticks: number, watch: readonly number[], visit: (n: number) => boolean): number {
    let n = 0;
    for (; n < ticks; n++) {
      this.settle();
      let stop = false;
      for (const s of watch) {
        if (this.sigs[s] === 1n) {
          stop = visit(n);
          break;
        }
      }
      this.clock();
      if (stop) return n + 1;
    }
    return n;
  }

  // ----- access by slot -----

  regValue(slot: number): bigint {
    return this.regs[slot];
  }

  setRegValue(slot: number, value: bigint): void {
    this.regs[slot] = value;
  }

  memValue(slot: number, index: number): bigint {
    return this.mems[slot][index];
  }

  setMemValue(slot: number, index: number, value: bigint): void {
    this.mems[slot][index] = value;
    this.env.writes.counts[slot]++;
  }

  // The elements of each memory of more than 2^20 elements (a disk, say) as numbers, in the array that the fast tiers hold such elements in, as heldMemory last made them, and the
  // count of writes the memory had taken then: while no write has come since, they are not made from each element again.
  private readonly copies = new Map<number, { count: number; cells: Uint8Array | Uint16Array | Uint32Array }>();

  copyMemory(slot: number, into: Uint32Array, at = 0): void {
    const cells = this.mems[slot];
    const n = Math.max(0, Math.min(cells.length - at, into.length));
    const held = this.heldMemory(slot);
    if (held) into.set(held.subarray(at, at + n));
    else for (let i = 0; i < n; i++) into[i] = Number(cells[at + i]);
  }

  heldMemory(slot: number): Uint8Array | Uint16Array | Uint32Array | null {
    const cells = this.mems[slot];
    const { width } = this.design.mems[slot];
    if (cells.length <= 1 << 20 || width > 32) return null;
    const count = this.env.writes.counts[slot];
    let copy = this.copies.get(slot);
    if (!copy || copy.count !== count) {
      copy = { count, cells: copy?.cells ?? new (width <= 8 ? Uint8Array : width <= 16 ? Uint16Array : Uint32Array)(cells.length) };
      for (let i = 0; i < cells.length; i++) copy.cells[i] = Number(cells[i]);
      this.copies.set(slot, copy);
    }
    return copy.cells;
  }

  writeMemory(slot: number, from: Uint32Array, at = 0): void {
    const cells = this.mems[slot];
    for (let i = 0, n = Math.min(cells.length - at, from.length); i < n; i++) cells[at + i] = from[i] === 0 ? 0n : BigInt(from[i]);
    this.env.writes.counts[slot]++;
  }

  signalValue(slot: number): bigint {
    return this.sigs[slot];
  }

  signalNumber(slot: number): number {
    return Number(this.sigs[slot]);
  }

  setSignalValue(slot: number, value: bigint): void {
    this.sigs[slot] = value;
  }

  // ----- access by name, for hosts, checks, and tools -----

  regSlot(path: string): number {
    const i = this.design.regs.findIndex((r) => r.path === path);
    if (i < 0) throw new Error(`no register "${path}"`);
    return i;
  }

  memSlot(path: string): number {
    const i = this.design.mems.findIndex((m) => m.path === path);
    if (i < 0) throw new Error(`no memory "${path}"`);
    return i;
  }

  signalSlot(path: string): number {
    const i = this.design.signals.findIndex((s) => s.path === path);
    if (i < 0) throw new Error(`no signal "${path}"`);
    return i;
  }

  reg(path: string): bigint {
    return this.regs[this.regSlot(path)];
  }

  setReg(path: string, value: bigint): void {
    const i = this.regSlot(path);
    checkFits(value, this.design.regs[i].width, path);
    this.regs[i] = value;
  }

  signal(path: string): bigint {
    return this.sigs[this.signalSlot(path)];
  }

  setInput(path: string, value: bigint): void {
    const i = this.signalSlot(path);
    if (this.design.signals[i].role !== 'input') throw new Error(`"${path}" is not an input of the root`);
    checkFits(value, this.design.signals[i].width, path);
    this.sigs[i] = value;
  }
}

// An expression over the state and signals of any executor (one that calls no routines), as a function of its
// current state, with the meaning the reference interpreter gives it. `tables` are the tables its `table` nodes
// index. The function's argument, 0 when not given, is the value of local 0, which an expression may read as an
// index (link.ts's element maps).
export function evaluatorFor(x: Executor, e: I.Expr, tables: I.Table[]): (index?: bigint) => bigint {
  if (x instanceof Machine) return x.evaluator(e, tables);
  // The registers and signals that the expression reads are copied in before each evaluation; memories, which may
  // be large, are read element by element.
  const regSlots = new Set<number>();
  const sigSlots = new Set<number>();
  const used = (y: I.Expr): void => {
    if (y.k === 'reg') regSlots.add(y.slot);
    else if (y.k === 'sig') sigSlots.add(y.slot);
    forChildren(y, used);
  };
  used(e);
  const regs: bigint[] = [];
  const sigs: bigint[] = [];
  const mems = x.design.mems.map((m, slot) =>
    new Proxy<bigint[]>([], { get: (_t, k) => (k === 'length' ? m.size : x.memValue(slot, Number(k))) }),
  );
  const env: Env = { regs, mems, sigs, tables, fns: [], procs: [], writes: { on: false, mems: [], counts: [] } };
  const f = expr(e, env);
  const frame: Frame = [0n, 0n];
  return (index = 0n) => {
    for (const r of regSlots) regs[r] = x.regValue(r);
    for (const g of sigSlots) sigs[g] = x.signalValue(g);
    frame[0] = index;
    return f(frame);
  };
}

// The tier of the reference interpreter.
export const interpreter: Tier = (design) => new Machine(design);

export function checkFits(value: bigint, width: number, what: string): void {
  if (value < 0n || value > maskOf(width)) throw new Error(`${value} does not fit in u${width} (${what})`);
}
