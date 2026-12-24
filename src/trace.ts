// Tracing where values come from: a Trace runs ticks of any Design as the reference interpreter does, and keeps for every
// value, besides the value itself, the expression over earlier state that it was computed with. It starts from the state
// that an executor is in, which it reads and never changes.
//
// What an expression is made of (its leaves):
//   - `cell` nodes: what the machine kept at a place when the value was read there. A register, or an element of a memory
//     of at most PASSING elements (a processor's register file, say), is followed through every write that the Trace
//     sees, so a leaf names it only as it was when the Trace started. A memory of more elements is where a machine keeps
//     things for longer, so an element of one is a leaf wherever it is read, whatever was written there before.
//   - `input` nodes: what a host input held.
//   - constants: numbers of the description, and what the machine reads in a memory that it never writes, such as the
//     cartridge that a person loaded. A constant knows the elements of such memories that it was computed from (`from`).
// A choice (an if, a match, the condition of a mux) is taken as the values say, and is not part of the expression: the
// expression says how a value was computed this time, and not when it is computed.
//
// A Trace that keeps lives (Life) also knows what each place held while the machine read it, and from when until when.
//
// Nothing here knows what the described machine is.

import type * as I from './ir.ts';
import type { Executor } from './executor.ts';
import { Analysis } from './analysis.ts';
import { Parts } from './content.ts';
import { armOf, big, binaryVal, fit, isZero, maskB, maskV, shrV, toVal, wide, type Val } from './values.ts';

export const PASSING = 64;
// The most elements that a constant is known to have been computed from; those beyond are left out.
const MOST_FROM = 8;
// The most nodes of an expression, counted as a tree. One that would have more becomes a `lost` node, which knows only its
// value and some of its leaves: an expression that long tells a person nothing, and would take ever more memory.
const MOST_NODES = 200;

// An element of a memory, a register (index -1), or what a host input holds (index INPUT, `slot` its signal).
export type Cell = { slot: number; index: number };
export const INPUT = -2;

// What a place that the machine writes, or a host input, held while the machine read it: `node`, from tick `since` of the
// Trace on (0: from its start or before) until tick `until` (Infinity: to its end), first read in tick `read` and last
// read in tick `last`. A register or an input that is written the value that it holds goes on with one Life.
export type Life = { cell: Cell; since: number; until: number; read: number; last: number; node: Node };

// `n`: how many nodes the expression has, counted as a tree.
export type Node = { w: number; v: Val; n: number } & Form;
type Form =
  | { op: 'const'; from: readonly Cell[] }
  | { op: 'cell'; cell: Cell }
  | { op: 'input'; signal: number }
  | { op: 'slice'; a: Node; lo: number }
  | { op: 'zext' | 'sext' | 'not'; a: Node }
  | { op: 'cat'; a: Node; b: Node } // a above b
  | { op: 'pick'; a: Node; how: Pick } // a function of a: one of two constants, or an element of a table
  | { op: 'lost'; leaves: readonly Node[] }
  | { op: I.BinOp; a: Node; b: Node };
// What a pick gives for each value of `a`: the first of two constants when it is not 0 and else the second, or the element
// with its number of a table of the description or, for one of the kinds of Trace that logic.ts makes, of a memory that the
// machine never writes.
export type Pick = { of: readonly [Val, Val] } | { table: number } | { mem: number };

type Const = Node & { op: 'const' };

const NONE: readonly Cell[] = [];
export const isC = (x: Node): x is Const => x.op === 'const';
export const constant = (w: number, v: Val, from: readonly Cell[] = NONE): Const => ({ w, v, n: 1, op: 'const', from });

function union(a: readonly Cell[], b: readonly Cell[]): readonly Cell[] {
  if (b.length === 0 || a === b) return a;
  if (a.length === 0) return b;
  const out = [...a];
  for (const x of b) if (out.length < MOST_FROM && !out.some((y) => y.slot === x.slot && y.index === x.index)) out.push(x);
  return out;
}

// The nodes that a node is computed from.
export const partsOf = (x: Node): Node[] => ('b' in x ? [x.a, x.b] : 'a' in x ? [x.a] : []);

// The leaves of an expression that are not constants, each once.
export function leavesOf(x: Node, out: Node[] = []): Node[] {
  if (x.op === 'cell' || x.op === 'input') { if (!out.includes(x)) out.push(x); }
  else if (x.op === 'lost') { for (const y of x.leaves) if (!out.includes(y)) out.push(y); }
  else for (const y of partsOf(x)) leavesOf(y, out);
  return out;
}

export const leaf = (w: number, v: Val, f: Form): Node => ({ w, v, n: 1, ...f });

// A node computed from others, or what is left of it when it is too long.
export function made(w: number, v: Val, f: Form): Node {
  const n = 1 + ('a' in f ? f.a.n : 0) + ('b' in f ? f.b.n : 0);
  const x: Node = { w, v, n, ...f };
  return n <= MOST_NODES ? x : leaf(w, v, { op: 'lost', leaves: leavesOf(x).slice(0, MOST_FROM) });
}

// ----- building expressions, in the simplest form that is at hand -----

export function zext(a: Node, w: number): Node {
  if (w === a.w) return a;
  const v = fit(a.v, w);
  if (isC(a)) return constant(w, v, a.from);
  if (a.op === 'zext') return zext(a.a, w);
  return made(w, v, { op: 'zext', a });
}

export function sext(a: Node, w: number): Node {
  if (w === a.w) return a;
  const v = toVal(BigInt.asUintN(w, BigInt.asIntN(a.w, big(a.v))), w);
  return isC(a) ? constant(w, v, a.from) : made(w, v, { op: 'sext', a });
}

export function slice(a: Node, lo: number, w: number): Node {
  if (lo === 0 && w === a.w) return a;
  const v = fit(shrV(a.v, lo), w);
  switch (a.op) {
    case 'const': return constant(w, v, a.from);
    case 'slice': return slice(a.a, a.lo + lo, w);
    case 'zext':
      if (lo >= a.a.w) return constant(w, v);
      return lo + w <= a.a.w ? slice(a.a, lo, w) : zext(slice(a.a, lo, a.a.w - lo), w);
    case 'sext': if (lo + w <= a.a.w) return slice(a.a, lo, w); break;
    case 'cat':
      if (lo >= a.b.w) return slice(a.a, lo - a.b.w, w);
      if (lo + w <= a.b.w) return slice(a.b, lo, w);
      return cat(slice(a.a, 0, lo + w - a.b.w), slice(a.b, lo, a.b.w - lo));
    case 'not': return not(slice(a.a, lo, w));
    case 'and': case 'or': case 'xor': return bin(a.op, slice(a.a, lo, w), slice(a.b, lo, w));
    // The low bits of a sum are the sum of the low bits.
    case 'add': case 'sub': case 'mul': if (lo === 0) return bin(a.op, slice(a.a, 0, w), slice(a.b, 0, w)); break;
    case 'shl': {
      if (!isC(a.b)) break;
      const by = Number(a.b.v);
      if (lo + w <= by) return constant(w, v);
      if (lo >= by) return slice(a.a, lo - by, w);
      if (lo === 0) return bin('shl', slice(a.a, 0, w), a.b);
      break;
    }
  }
  return made(w, v, { op: 'slice', a, lo });
}

export function cat(a: Node, b: Node): Node {
  const w = a.w + b.w;
  const v = toVal((big(a.v) << BigInt(b.w)) | big(b.v), w);
  if (isC(a) && isC(b)) return constant(w, v, union(b.from, a.from));
  if (isC(a) && isZero(a.v) && a.from.length === 0) return zext(b, w);
  if (a.op === 'slice' && b.op === 'slice' && a.a === b.a && a.lo === b.lo + b.w) return slice(a.a, b.lo, w);
  return made(w, v, { op: 'cat', a, b });
}

export function not(a: Node): Node {
  if (a.op === 'not') return a.a;
  const v = toVal(~big(a.v) & maskB(a.w), a.w);
  return isC(a) ? constant(a.w, v, a.from) : made(a.w, v, { op: 'not', a });
}

const COMPARES = new Set<I.BinOp>(['eq', 'ne', 'ltu', 'leu', 'lts', 'les']);

export function bin(op: I.BinOp, a: Node, b: Node): Node {
  const w = COMPARES.has(op) ? 1 : a.w;
  const v = binaryVal(op, a.v, b.v, a.w, w);
  if (isC(a) && isC(b)) return constant(w, v, union(a.from, b.from));
  const swaps = op === 'add' || op === 'and' || op === 'or' || op === 'xor' || op === 'mul';
  if (swaps && isC(a)) [a, b] = [b, a];
  if (isC(b)) {
    const x = big(b.v);
    const all = x === maskB(a.w);
    switch (op) {
      case 'sub': return bin('add', a, constant(w, toVal(-x & maskB(w), w), b.from));
      case 'add':
        if (x === 0n) return a;
        if (a.op === 'add' && isC(a.b)) return bin('add', a.a, bin('add', a.b, b));
        break;
      case 'and': {
        if (x === 0n) return constant(w, v, b.from);
        if (all) return a;
        // The low bits of a value.
        const n = x.toString(2).length;
        if (x === (1n << BigInt(n)) - 1n) return zext(slice(a, 0, n), w);
        break;
      }
      case 'or': if (x === 0n) return a; if (all) return constant(w, v, b.from); break;
      case 'xor': if (x === 0n) return a; if (all) return not(a); break;
      case 'mul': if (x === 1n) return a; break;
      case 'shl': if (x === 0n) return a; if (x >= BigInt(w)) return constant(w, v); break;
      case 'shr':
        if (x >= BigInt(w)) return constant(w, v);
        return zext(slice(a, Number(x), w - Number(x)), w);
      case 'sar': if (x === 0n) return a; break;
      case 'eq': case 'ne': if (a.w === 1) return (x === 1n) === (op === 'eq') ? a : not(a); break;
    }
  }
  return made(w, v, { op, a, b });
}

// ----- running -----

type Frame = { locals: Node[]; result: Node | null };

export class Trace {
  readonly design: I.Design;
  ticks = 0; // how many ticks it has run
  // The elements of memories that the machine never writes, and those of memories of more than PASSING elements, in the
  // order in which they were last read.
  readonly reads = new Map<number, Cell>();
  private readonly leaves = new Map<number, Node>(); // what was last read at each of them
  protected readonly from: Executor;
  protected readonly given: readonly boolean[];
  private readonly parts: Parts;
  protected readonly regs: (Node | undefined)[];
  protected readonly mems: Map<number, Node>[]; // the elements written or read so far
  private readonly sigs: { at: number; node: Node }[]; // the signals, each as of the tick `at`
  protected readonly inputs = new Map<number, Node>();
  private readonly comb: (I.Expr | null)[];
  // The state before the tick's own writes, for the signals, which are settled before them: null when it is unchanged.
  protected readonly old = new Map<number, Node>();
  private settled = false; // whether signals are being computed
  // With `keepsLives`: every Life so far, in the order in which they were first read, and the last of each place.
  readonly lives: Life[] = [];
  private readonly living = new Map<number, Life>();
  private readonly written = new Map<number, number>(); // the tick from which on a place holds what was last written to it
  private readonly keepsLives: boolean;
  // Whether an expression says what the value would be whatever its leaves hold, as long as the machine decides the same.
  protected readonly exact: boolean = false;

  constructor(from: Executor, parts = new Parts(from.design), given: readonly boolean[] = new Analysis(from.design).given, keepsLives = false) {
    const d = from.design;
    this.design = d;
    this.from = from;
    this.given = given;
    this.parts = parts;
    this.keepsLives = keepsLives;
    this.regs = d.regs.map(() => undefined);
    this.mems = d.mems.map(() => new Map());
    this.sigs = d.signals.map(() => ({ at: -1, node: constant(1, 0) }));
    this.comb = d.signals.map(() => null);
    for (const c of d.comb) this.comb[c.signal] = c.value;
    for (const s of d.host.inputs) this.setInput(s, from.signalValue(s));
  }

  setInput(signal: number, value: bigint): void {
    const w = this.design.signals[signal].width;
    if (this.inputs.has(signal) && this.inputs.get(signal)!.v !== toVal(value, w)) this.wrote(this.key(signal, INPUT), this.ticks);
    this.inputs.set(signal, leaf(w, toVal(value, w), { op: 'input', signal }));
  }

  // Runs one tick.
  step(): void {
    this.old.clear();
    const asked = this.parts.media.flatMap((p, k) => (isZero(this.signal(p.fetch).v) ? [] : [{ k, at: Number(this.signal(p.at).v) }]));
    for (const t of this.design.ticks) this.block(t.body, { locals: t.locals.map((w) => constant(w, wide(w) ? 0n : 0)), result: null });
    this.ticks++;
    for (const { k, at } of asked) this.fill(k, at);
  }

  // Fills the memory of a medium that the machine reads in parts, as the host does after a tick that asks for it.
  private fill(k: number, from: number): void {
    const { mem, per } = this.parts.media[k];
    const { size, width } = this.design.mems[mem];
    const bytes = this.parts.bytes(k, from);
    for (let index = 0; index < size; index++) {
      let v = 0n;
      for (let j = per - 1; j >= 0; j--) v = (v << 8n) | BigInt(bytes[index * per + j] ?? 0);
      this.mems[mem].set(index, leaf(width, toVal(v, width), { op: 'cell', cell: { slot: mem, index } }));
      this.wrote(this.key(mem, index), this.ticks);
    }
  }

  // What the machine keeps at a cell now, as an expression.
  at(c: Cell): Node {
    return c.index < 0 ? this.reg(c.slot) : this.element(c.slot, c.index);
  }

  // The value of a signal in the last tick begun.
  private signal(slot: number): Node {
    const s = this.sigs[slot];
    if (s.at === this.ticks) return s.node;
    const e = this.comb[slot];
    if (e === null) return this.input(slot) ?? constant(this.design.signals[slot].width, toVal(this.from.signalValue(slot), this.design.signals[slot].width));
    const was = this.settled;
    this.settled = true;
    const node = this.expr(e, { locals: [], result: null });
    this.settled = was;
    s.at = this.ticks;
    s.node = node;
    return node;
  }

  protected input(slot: number): Node | undefined {
    const x = this.inputs.get(slot);
    if (x) this.saw(this.key(slot, INPUT), slot, INPUT, x);
    return x;
  }

  protected key(slot: number, index: number): number {
    return index === INPUT ? -1 - slot : index < 0 ? slot : (slot + 1) * 2 ** 32 + index;
  }

  // A place holds something else from tick `from` on.
  private wrote(key: number, from: number): void {
    if (!this.keepsLives) return;
    this.written.set(key, from);
    const life = this.living.get(key);
    if (life) life.until = Math.min(life.until, from);
  }

  // The machine read `node` at a place.
  private saw(key: number, slot: number, index: number, node: Node): void {
    if (!this.keepsLives) return;
    const life = this.living.get(key);
    // What a tick body reads after a write of the same tick is held from the next tick on; what a signal reads then is
    // what the place held before.
    if (this.old.has(key)) {
      if (this.settled && life) life.last = this.ticks;
      if (!this.settled || life) return;
    }
    const since = Math.min(this.written.get(key) ?? 0, this.ticks);
    if (life && life.since === since) {
      life.last = this.ticks;
      return;
    }
    const next: Life = { cell: { slot, index }, since, until: Infinity, read: this.ticks, last: this.ticks, node };
    this.living.set(key, next);
    this.lives.push(next);
  }

  private before(key: number): Node | undefined {
    return this.settled ? this.old.get(key) : undefined;
  }

  private reg(slot: number): Node {
    const old = this.before(slot);
    if (old) return old;
    const x = this.regs[slot];
    if (x) return x;
    const w = this.design.regs[slot].width;
    return (this.regs[slot] = this.first({ slot, index: -1 }, w, toVal(this.from.regValue(slot), w)));
  }

  // What a place that the machine writes is taken to hold when it is first read, `v`.
  protected first(cell: Cell, w: number, v: Val): Node {
    return leaf(w, v, { op: 'cell', cell });
  }

  // A value decided what the machine did: `cond`, of one bit, in an if, a match or a mux, or as `at` the element of a memory
  // that it read or wrote.
  protected decided(_cond: Node): void {}
  protected decidedAt(_at: Node): void {}

  // What an element holds, as it was written.
  protected element(slot: number, index: number): Node {
    const old = this.before(this.key(slot, index));
    if (old) return old;
    const x = this.mems[slot].get(index);
    if (x) return x;
    const w = this.design.mems[slot].width;
    const v = toVal(this.from.memValue(slot, index), w);
    const node: Node = this.given[slot] ? constant(w, v, [{ slot, index }]) : this.first({ slot, index }, w, v);
    this.mems[slot].set(index, node);
    return node;
  }

  // What reading an element gives.
  protected read(slot: number, at: Node): Node {
    const { size, width } = this.design.mems[slot];
    if (big(at.v) >= BigInt(size)) return constant(width, wide(width) ? 0n : 0);
    const index = Number(at.v);
    const x = this.element(slot, index);
    const k = this.key(slot, index);
    if (!this.given[slot]) this.saw(k, slot, index, x);
    if (size <= PASSING && !this.given[slot]) return x;
    this.reads.delete(k);
    this.reads.set(k, { slot, index });
    if (this.given[slot]) return x;
    // Reads of one value at one place are one leaf.
    let known = this.leaves.get(k);
    if (!known || known.v !== x.v) this.leaves.set(k, known = leaf(width, x.v, { op: 'cell', cell: { slot, index } }));
    return known;
  }

  private set(key: number, now: Node, was: () => Node): Node {
    if (!this.old.has(key)) this.old.set(key, was());
    return now;
  }

  private merged(old: () => Node, lo: number, x: Node, w: number): Node {
    if (lo === 0 && x.w === w) return x;
    let whole = x;
    if (lo > 0) whole = cat(whole, slice(old(), 0, lo));
    if (lo + x.w < w) whole = cat(slice(old(), lo + x.w, w - lo - x.w), whole);
    return whole;
  }

  private write(s: I.Stmt & { k: 'set' }, f: Frame): void {
    const p = s.place;
    if (p.k === 'local') {
      const x = this.expr(s.value, f);
      f.locals[p.slot] = this.merged(() => f.locals[p.slot], s.lo, x, f.locals[p.slot].w);
      return;
    }
    if (p.k === 'reg') {
      const x = this.expr(s.value, f);
      const was = (): Node => this.reg(p.slot);
      const held = was().v;
      const now = this.regs[p.slot] = this.set(p.slot, this.merged(was, s.lo, x, this.design.regs[p.slot].width), was);
      if (now.v !== held) this.wrote(p.slot, this.ticks + 1);
      return;
    }
    const at = this.expr(p.index, f);
    if (!isC(at)) this.decidedAt(at);
    const x = this.expr(s.value, f);
    const { size, width } = this.design.mems[p.slot];
    if (big(at.v) >= BigInt(size)) return;
    const index = Number(at.v);
    const was = (): Node => this.element(p.slot, index);
    this.wrote(this.key(p.slot, index), this.ticks + 1);
    this.mems[p.slot].set(index, this.set(this.key(p.slot, index), this.merged(was, s.lo, x, width), was));
  }

  // Runs statements; true when a "return" ran.
  private block(body: I.Stmt[], f: Frame): boolean {
    for (const s of body) {
      switch (s.k) {
        case 'set': this.write(s, f); break;
        case 'if': {
          const c = this.expr(s.cond, f);
          if (!isC(c)) this.decided(c);
          if (this.block(isZero(c.v) ? s.else : s.then, f)) return true;
          break;
        }
        case 'match': {
          const subject = this.expr(s.subject, f);
          if (!isC(subject)) this.matched(s, subject);
          const arm = armOf(s, subject.v);
          if (arm && this.block(arm.body, f)) return true;
          break;
        }
        case 'for': {
          const w = f.locals[s.local].w;
          for (let i = s.from; i < s.to; i++) {
            f.locals[s.local] = constant(w, toVal(i, w));
            if (this.block(s.body, f)) return true;
          }
          break;
        }
        case 'proc': this.call(this.design.procs[s.proc], s.args, f); break;
        case 'return':
          if (s.value) f.result = this.expr(s.value, f);
          return true;
      }
    }
    return false;
  }

  // The patterns that said which arm of a match ran.
  private matched(s: I.Stmt & { k: 'match' }, x: Node): void {
    for (const a of s.arms) for (const p of a.patterns) {
      if (p.care === 0n) return;
      const is = bin('eq', bin('and', x, constant(x.w, toVal(p.care, x.w))), constant(x.w, toVal(p.value, x.w)));
      if (isC(is)) continue;
      this.decided(is);
      if (!isZero(is.v)) return;
    }
  }

  private call(r: I.Routine, args: I.Expr[], f: Frame): Node | null {
    const locals: Node[] = r.locals.map((w) => constant(w, wide(w) ? 0n : 0));
    args.forEach((a, i) => { locals[i] = this.expr(a, f); });
    const g: Frame = { locals, result: null };
    this.block(r.body, g);
    return g.result;
  }

  private expr(e: I.Expr, f: Frame): Node {
    switch (e.k) {
      case 'const': return constant(e.w, toVal(e.v, e.w));
      case 'reg': {
        const x = this.reg(e.slot);
        this.saw(e.slot, e.slot, -1, x);
        return x;
      }
      case 'sig': return this.signal(e.slot);
      case 'local': return f.locals[e.slot];
      case 'mem': return this.read(e.slot, this.expr(e.index, f));
      case 'table': {
        const values = this.design.tables[e.table].values;
        const at = this.expr(e.index, f);
        const v = toVal(big(at.v) < BigInt(values.length) ? values[Number(at.v)] : 0n, e.w);
        return isC(at) ? constant(e.w, v, at.from) : made(e.w, v, { op: 'pick', a: at, how: { table: e.table } });
      }
      case 'slice': return slice(this.expr(e.e, f), e.lo, e.w);
      case 'not': return not(this.expr(e.e, f));
      case 'neg': return bin('sub', constant(e.w, wide(e.w) ? 0n : 0), this.expr(e.e, f));
      case 'zext': return zext(this.expr(e.e, f), e.w);
      case 'sext': return sext(this.expr(e.e, f), e.w);
      case 'cat': {
        let x = this.expr(e.parts[0], f);
        for (let i = 1; i < e.parts.length; i++) x = cat(x, this.expr(e.parts[i], f));
        return x;
      }
      case 'mux': {
        const c = this.expr(e.c, f);
        const x = this.expr(isZero(c.v) ? e.f : e.t, f);
        // One of two numbers of the description is a value that the condition gives, not a choice of what to compute.
        if (!isC(c) && e.t.k === 'const' && e.f.k === 'const' && e.t.v !== e.f.v) {
          if (e.w === 1 && c.w === 1) return isZero(x.v) === isZero(c.v) ? c : not(c);
          return made(e.w, x.v, { op: 'pick', a: c, how: { of: [toVal(e.t.v, e.w), toVal(e.f.v, e.w)] } });
        }
        if (!isC(c)) this.decided(c);
        return x;
      }
      case 'bin': {
        const a = this.expr(e.l, f);
        // Neither operand changes anything, so the second is needed only when the first does not decide.
        if (e.w === 1 && (isC(a) || !this.exact) && ((e.op === 'and' && isZero(a.v)) || (e.op === 'or' && !isZero(a.v)))) return a;
        return bin(e.op, a, this.expr(e.r, f));
      }
      case 'call': return this.call(this.design.fns[e.fn], e.args, f)!;
    }
  }
}
