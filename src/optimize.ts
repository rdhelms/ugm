// Rewrites a Design into one that computes exactly the same states, signals and outputs with less work, for a fast
// tier to translate. Every rewrite follows from the meaning of the Design's expressions and statements (interpret.ts),
// by the same rules for every Design; none is about any particular machine. The registers, memories, signals, tables
// and host interface keep their slots, so an executor of the rewritten Design is an executor of the given one. The
// checks of the tiers against the reference interpreter, which runs the Design as given, check these rewrites too.
//   - Values known where they are read: a register, local, memory element or condition that has one value on every
//     path to a statement (a write, a condition or a match's arm gave it) is read as that value, and what follows
//     from it is computed here: a branch never taken goes, and so does a write of the value that its place has.
//   - Loops of few steps are written out, step by step, each with its own value of the loop's local.
//   - A loop whose remaining steps do nothing once some condition holds ends there (`until`, ir.ts).
//   - A routine called with constant arguments gets a copy of its own for them, when that makes it smaller.

import type * as I from './ir.ts';
import { forChildren, isLeaf, readBeforeWritten } from './analysis.ts';
import { tabulate } from './tabulate.ts';

const UNROLL_STEPS = 16; // the most steps of a loop that is written out
const UNROLL_SIZE = 1200; // the largest that a loop written out may be, in statements and expression nodes
const UNROLL_CALLED = 24000; // the largest that the routines which all its steps call may be together, counted for each step
const COPIES = 16; // the most copies of one routine
const COPIES_SIZE = 12000; // the largest that one routine's copies may be together, in statements and expression nodes
const SMALLER = 0.9; // the largest part of its routine's size that a copy may have
const KEY_LENGTH = 160; // the longest text of an expression whose value is remembered

const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;
const signed = (v: bigint, w: number): bigint => BigInt.asIntN(w, v);

// The value of a binary operation on constants, as the reference interpreter computes it. `ow` is the operands' width.
function binary(op: I.BinOp, a: bigint, b: bigint, ow: number, w: number): bigint {
  const m = maskOf(w);
  const bw = BigInt(ow);
  switch (op) {
    case 'add': return (a + b) & m;
    case 'sub': return (a - b) & m;
    case 'mul': return (a * b) & m;
    case 'divu': return b === 0n ? m : a / b;
    case 'remu': return b === 0n ? a : a % b;
    case 'and': return a & b;
    case 'or': return a | b;
    case 'xor': return a ^ b;
    case 'shl': return b >= bw ? 0n : (a << b) & m;
    case 'shr': return b >= bw ? 0n : a >> b;
    case 'sar': return (signed(a, ow) >> (b >= bw ? bw : b)) & m;
    case 'eq': return a === b ? 1n : 0n;
    case 'ne': return a !== b ? 1n : 0n;
    case 'ltu': return a < b ? 1n : 0n;
    case 'leu': return a <= b ? 1n : 0n;
    case 'lts': return signed(a, ow) < signed(b, ow) ? 1n : 0n;
    case 'les': return signed(a, ow) <= signed(b, ow) ? 1n : 0n;
  }
}

const constant = (w: number, v: bigint): I.Expr => ({ k: 'const', w, v });
const isConst = (e: I.Expr, v?: bigint): e is I.Expr & { k: 'const' } => e.k === 'const' && (v === undefined || e.v === v);

// What is known at a point of a routine: the value of each of some expressions (by its text, `Text.key`), with the
// state that it reads: `r3` register 3, `l3` local 3, `m3` any element of memory 3, `m3:5` its element 5.
type Fact = { v: bigint; reads: readonly string[] };
type Facts = Map<string, Fact>;

// The largest value that an expression can have, as far as its form tells.
const largestOf = new WeakMap<I.Expr, bigint>();
function largest(e: I.Expr, tables: readonly I.Table[]): bigint {
  let v = largestOf.get(e);
  if (v === undefined) {
    v = computeLargest(e, tables);
    largestOf.set(e, v);
  }
  return v;
}

function computeLargest(e: I.Expr, tables: readonly I.Table[]): bigint {
  const m = maskOf(e.w);
  const least = (a: bigint, b: bigint): bigint => (a < b ? a : b);
  const most = (a: bigint, b: bigint): bigint => (a > b ? a : b);
  const of = (x: I.Expr): bigint => largest(x, tables);
  switch (e.k) {
    case 'const': return e.v;
    case 'table': return tableLargest(tables[e.table]);
    case 'zext': return of(e.e);
    case 'slice': return least(m, of(e.e) >> BigInt(e.lo));
    case 'mux': return most(of(e.t), of(e.f));
    case 'cat': {
      let v = 0n;
      for (const p of e.parts) v = (v << BigInt(p.w)) | of(p);
      return v;
    }
    case 'bin':
      switch (e.op) {
        case 'and': return least(of(e.l), of(e.r));
        case 'or': case 'xor': return maskOf(Math.max(1, most(of(e.l), of(e.r)).toString(2).length));
        case 'add': { const s = of(e.l) + of(e.r); return s <= m ? s : m; }
        case 'mul': { const s = of(e.l) * of(e.r); return s <= m ? s : m; }
        case 'shr': return isConst(e.r) ? of(e.l) >> e.r.v : of(e.l);
        case 'remu': return isConst(e.r) && e.r.v > 0n ? least(of(e.l), e.r.v - 1n) : of(e.l);
        case 'divu': return isConst(e.r) && e.r.v > 0n ? of(e.l) / e.r.v : m;
        case 'shl': { const s = isConst(e.r) && e.r.v < 256n ? of(e.l) << e.r.v : m; return s <= m ? s : m; }
      }
      return m;
    default: return m;
  }
}

const tableMost = new WeakMap<I.Table, bigint>();
function tableLargest(t: I.Table): bigint {
  let v = tableMost.get(t);
  if (v === undefined) {
    v = t.values.reduce((a, b) => (b > a ? b : a), 0n);
    tableMost.set(t, v);
  }
  return v;
}

// Calls f on each expression of a body, at its top, at every depth of statements.
export function expressions(b: I.Stmt[], f: (e: I.Expr) => void): void {
  for (const st of b) {
    switch (st.k) {
      case 'set': f(st.value); if (st.place.k === 'mem') f(st.place.index); break;
      case 'if': f(st.cond); expressions(st.then, f); expressions(st.else, f); break;
      case 'match': f(st.subject); st.arms.forEach((a) => expressions(a.body, f)); break;
      case 'for': st.samePath?.forEach(f); if (st.until) f(st.until); expressions(st.body, f); break;
      case 'proc': st.args.forEach(f); break;
      case 'return': if (st.value) f(st.value); break;
    }
  }
}

// Calls f on each statement of a body, at every depth.
export function statements(b: I.Stmt[], f: (s: I.Stmt) => void): void {
  for (const st of b) {
    f(st);
    if (st.k === 'if') { statements(st.then, f); statements(st.else, f); }
    else if (st.k === 'match') st.arms.forEach((a) => statements(a.body, f));
    else if (st.k === 'for') statements(st.body, f);
  }
}

// The statements and expression nodes of a body.
export function bodySize(b: I.Stmt[]): number {
  let n = 0;
  statements(b, () => n++);
  expressions(b, function visit(e): void {
    n++;
    forChildren(e, visit);
  });
  return n;
}

class Optimizer {
  private readonly d: I.Design;
  private readonly fns: I.Routine[] = [];
  private readonly procs: I.Routine[] = [];
  private readonly copies = new Map<string, number>(); // the copy of a routine for its constant arguments
  private readonly spent = new Map<string, { n: number; size: number }>(); // each routine's copies
  private readonly keys = new WeakMap<I.Expr, string | null>();
  private readonly fnReads: string[][] = [];
  private readonly procWrites: string[][] = [];
  private readonly procSizes: number[] = []; // of each and all that it calls
  private readonly known = new Map<number, bigint>(); // the signals that the comb block sets to a constant
  private routine: I.Routine = { name: '', params: [], locals: [], body: [] }; // the routine being rewritten, as given

  constructor(d: I.Design) {
    this.d = d;
  }

  run(): I.Design {
    const d = this.d;
    d.fns.forEach((_, i) => { this.fnReads[i] = this.reach(d.fns, i, (r) => this.readsOf(r.body), fnCalls); });
    d.procs.forEach((_, i) => { this.procWrites[i] = this.reach(d.procs, i, (r) => [...writesOf(r.body)].filter((x) => x[0] !== 'l'), procCalls); });
    d.procs.forEach((_, i) => { this.procSizes[i] = this.reach(d.procs, i, (r) => [`${d.procs.indexOf(r)}`], procCalls).reduce((n, c) => n + bodySize(d.procs[Number(c)].body), 0); });
    // The routines keep their numbers; copies come after them.
    d.fns.forEach((r) => this.fns.push(r));
    d.procs.forEach((r) => this.procs.push(r));
    // One memo for every comb value: the comb block shares subexpressions, and no statement runs between them.
    const memo = new Map<I.Expr, I.Expr>();
    const comb = d.comb.map((c) => {
      const value = this.expr(c.value, new Map(), memo);
      if (value.k === 'const') this.known.set(c.signal, value.v);
      return { signal: c.signal, value };
    });
    const whole = (r: I.Routine): I.Routine => ({ ...r, body: this.body(r, new Map()) });
    d.fns.forEach((r, i) => { this.fns[i] = whole(r); });
    d.procs.forEach((r, i) => { this.procs[i] = whole(r); });
    const ticks = d.ticks.map((t) => ({ ...t, body: this.body({ name: t.instance, params: [], locals: t.locals, body: t.body }, new Map()) }));
    const out: I.Design = { ...d, comb, ticks, fns: this.fns, procs: this.procs };
    dropUnused(out);
    return out;
  }

  // What the routine i and those it calls, at any depth, give by `own`.
  private reach(list: I.Routine[], i: number, own: (r: I.Routine) => Iterable<string>, calls: (r: I.Routine) => Set<number>): string[] {
    const seen = new Set<number>();
    const out = new Set<string>();
    const visit = (j: number): void => {
      if (seen.has(j)) return;
      seen.add(j);
      for (const x of own(list[j])) out.add(x);
      calls(list[j]).forEach(visit);
    };
    visit(i);
    return [...out];
  }

  // The state other than locals that a body's expressions read.
  private readsOf(b: I.Stmt[]): Set<string> {
    const out = new Set<string>();
    expressions(b, function visit(e): void {
      if (e.k === 'reg') out.add(`r${e.slot}`);
      if (e.k === 'mem') out.add(`m${e.slot}`);
      forChildren(e, visit);
    });
    return out;
  }

  // ----- what is known ---------------------------------------------------------------------------------------------

  // A text that is the same for two expressions only when they are the same computation; null when it is long.
  private key(e: I.Expr): string | null {
    let k = this.keys.get(e);
    if (k !== undefined) return k;
    switch (e.k) {
      case 'const': k = `${e.w}'${e.v}`; break;
      case 'reg': k = `r${e.slot}`; break;
      case 'sig': k = `s${e.slot}`; break;
      case 'local': k = `l${e.slot}`; break;
      default: {
        const head = e.k === 'mem' ? `m${e.slot}` : e.k === 'table' ? `t${e.table}` : e.k === 'call' ? `f${e.fn}` : e.k === 'bin' ? e.op : e.k === 'slice' ? `slice${e.lo}` : e.k;
        let parts: string | null = '';
        forChildren(e, (x) => {
          const p = parts === null ? null : this.key(x);
          parts = p === null ? null : `${parts}${parts ? ',' : ''}${p}`;
        });
        k = parts === null ? null : `${head}:${e.w}(${parts})`;
        if (k !== null && k.length > KEY_LENGTH) k = null;
      }
    }
    this.keys.set(e, k);
    return k;
  }

  private reads(e: I.Expr): string[] {
    const out = new Set<string>();
    const visit = (x: I.Expr): void => {
      if (x.k === 'reg') out.add(`r${x.slot}`);
      else if (x.k === 'local') out.add(`l${x.slot}`);
      else if (x.k === 'mem') out.add(x.index.k === 'const' ? `m${x.slot}:${x.index.v}` : `m${x.slot}`);
      else if (x.k === 'call') this.fnReads[x.fn].forEach((r) => out.add(r));
      forChildren(x, visit);
    };
    visit(e);
    return [...out];
  }

  private learn(facts: Facts, e: I.Expr, v: bigint): void {
    if (e.k === 'const') return;
    const k = this.key(e);
    if (k !== null) facts.set(k, { v, reads: this.reads(e) });
  }

  // Adds what a condition's being true (not 0) or false (0) tells.
  private assume(facts: Facts, c: I.Expr, truth: boolean): void {
    if (c.w === 1) this.learn(facts, c, truth ? 1n : 0n);
    else if (!truth) this.learn(facts, c, 0n);
    if (c.k === 'not' && c.w === 1) { this.assume(facts, c.e, !truth); return; }
    if (c.k !== 'bin') return;
    if (c.op === 'and' && truth && c.w === 1) { this.assume(facts, c.l, true); this.assume(facts, c.r, true); }
    if (c.op === 'or' && !truth) { this.assume(facts, c.l, false); this.assume(facts, c.r, false); }
    if (c.op === 'eq' || c.op === 'ne') {
      const same = (c.op === 'eq') === truth;
      this.learn(facts, { ...c, op: c.op === 'eq' ? 'ne' : 'eq' }, truth ? 0n : 1n);
      if (same && c.r.k === 'const') this.learn(facts, c.l, c.r.v);
      if (!same && c.r.k === 'const' && c.l.w === 1) this.learn(facts, c.l, 1n - c.r.v);
    }
  }

  // Forgets what a write of `place` may change.
  private forget(facts: Facts, places: readonly string[]): void {
    if (facts.size === 0 || places.length === 0) return;
    const gone = new Set(places);
    for (const [k, f] of facts) {
      for (const r of f.reads) {
        const colon = r.indexOf(':');
        // An element of a memory changes with a write of it, or of an element that is not known; a read of an element
        // that is not known changes with a write of any (`m3?`).
        if (gone.has(r) || (colon > 0 ? gone.has(r.slice(0, colon)) : r[0] === 'm' && gone.has(`${r}?`))) { facts.delete(k); break; }
      }
    }
  }

  private static placeOf(p: I.Place): string[] {
    if (p.k === 'reg') return [`r${p.slot}`];
    if (p.k === 'local') return [`l${p.slot}`];
    return p.index.k === 'const' ? [`m${p.slot}:${p.index.v}`, `m${p.slot}?`] : [`m${p.slot}`];
  }

  private static both(a: Facts, b: Facts): Facts {
    const out: Facts = new Map();
    for (const [k, f] of a) if (b.get(k)?.v === f.v) out.set(k, f);
    return out;
  }

  // ----- expressions -----------------------------------------------------------------------------------------------

  // An expression of the same width and value as e wherever the facts hold. `memo` holds the results for the
  // expressions already rewritten with the same facts.
  private expr(e: I.Expr, facts: Facts, memo = new Map<I.Expr, I.Expr>()): I.Expr {
    const done = memo.get(e);
    if (done) return done;
    let out = this.rebuilt(e, facts, memo);
    if (out.k !== 'const' && facts.size && (out.w === 1 || isLeaf(out) || out.k === 'mem')) {
      const k = this.key(out);
      const f = k === null ? undefined : facts.get(k);
      if (f) out = constant(out.w, f.v);
    }
    memo.set(e, out);
    return out;
  }

  private rebuilt(e: I.Expr, facts: Facts, memo: Map<I.Expr, I.Expr>): I.Expr {
    const go = (x: I.Expr): I.Expr => this.expr(x, facts, memo);
    switch (e.k) {
      case 'const': case 'reg': case 'local': return e;
      case 'sig': {
        const v = this.known.get(e.slot);
        return v === undefined ? e : constant(e.w, v);
      }
      case 'mem': {
        const index = go(e.index);
        if (index.k === 'const' && index.v >= BigInt(this.d.mems[e.slot].size)) return constant(e.w, 0n);
        return index === e.index ? e : { ...e, index };
      }
      case 'table': {
        const index = go(e.index);
        const values = this.d.tables[e.table].values;
        if (index.k === 'const') return constant(e.w, index.v < BigInt(values.length) ? values[Number(index.v)] : 0n);
        return index === e.index ? e : { ...e, index };
      }
      case 'slice': return this.slice(go(e.e), e.lo, e.w, e);
      case 'not': {
        const x = go(e.e);
        if (x.k === 'const') return constant(e.w, x.v ^ maskOf(e.w));
        if (x.k === 'not') return x.e;
        if (x.k === 'bin' && x.op === 'eq') return { ...x, op: 'ne' };
        if (x.k === 'bin' && x.op === 'ne') return { ...x, op: 'eq' };
        return x === e.e ? e : { ...e, e: x };
      }
      case 'neg': {
        const x = go(e.e);
        if (x.k === 'const') return constant(e.w, -x.v & maskOf(e.w));
        return x === e.e ? e : { ...e, e: x };
      }
      case 'zext': {
        const x = go(e.e);
        if (x.w === e.w) return x;
        if (x.k === 'const') return constant(e.w, x.v);
        if (x.k === 'zext') return { ...e, e: x.e };
        return x === e.e ? e : { ...e, e: x };
      }
      case 'sext': {
        const x = go(e.e);
        if (x.w === e.w) return x;
        if (x.k === 'const') return constant(e.w, signed(x.v, x.w) & maskOf(e.w));
        return x === e.e ? e : { ...e, e: x };
      }
      case 'cat': {
        const parts = e.parts.map(go);
        if (parts.length === 1) return parts[0];
        if (parts.every((p) => p.k === 'const')) {
          let v = 0n;
          for (const p of parts) v = (v << BigInt(p.w)) | (p as I.Expr & { k: 'const' }).v;
          return constant(e.w, v);
        }
        return parts.every((p, i) => p === e.parts[i]) ? e : { ...e, parts };
      }
      case 'mux': {
        const c = go(e.c);
        if (c.k === 'const') return go(c.v !== 0n ? e.t : e.f);
        return this.mux(c, go(e.t), go(e.f), e);
      }
      case 'call': {
        const args = e.args.map(go);
        return this.call(e, args.every((a, i) => a === e.args[i]) ? e.args : args);
      }
      case 'bin': return this.bin(e.op, go(e.l), go(e.r), e);
    }
  }

  private slice(x: I.Expr, lo: number, w: number, e: I.Expr): I.Expr {
    if (lo === 0 && x.w === w) return x;
    if (x.k === 'const') return constant(w, (x.v >> BigInt(lo)) & maskOf(w));
    if (x.k === 'slice') return this.slice(x.e, x.lo + lo, w, e);
    if (x.k === 'zext') {
      if (lo >= x.e.w) return constant(w, 0n);
      if (lo + w <= x.e.w) return this.slice(x.e, lo, w, e);
      return { k: 'zext', w, e: this.slice(x.e, lo, x.e.w - lo, e) };
    }
    if (x.k === 'cat') {
      let at = x.w;
      for (const p of x.parts) {
        at -= p.w;
        if (lo >= at && lo + w <= at + p.w) return this.slice(p, lo - at, w, e);
      }
    }
    return e.k === 'slice' && x === e.e && e.lo === lo && e.w === w ? e : { k: 'slice', w, e: x, lo };
  }

  private mux(c: I.Expr, t: I.Expr, f: I.Expr, e: I.Expr & { k: 'mux' }): I.Expr {
    if (t === f || (isConst(t) && isConst(f, t.v))) return t;
    if (e.w === 1 && isConst(t) && isConst(f)) {
      const test: I.Expr = c.w === 1 ? c : { k: 'bin', w: 1, op: 'ne', l: c, r: constant(c.w, 0n) };
      return t.v === 1n ? test : this.negated(test);
    }
    if (c.k === 'not' && c.w === 1) return { ...e, c: c.e, t: f, f: t };
    return c === e.c && t === e.t && f === e.f ? e : { ...e, c, t, f };
  }

  private negated(c: I.Expr): I.Expr {
    if (c.k === 'not') return c.e;
    if (c.k === 'const') return constant(1, 1n - c.v);
    if (c.k === 'bin' && c.op === 'eq') return { ...c, op: 'ne' };
    if (c.k === 'bin' && c.op === 'ne') return { ...c, op: 'eq' };
    if (c.k === 'bin' && c.op === 'ltu') return { ...c, op: 'leu', l: c.r, r: c.l };
    if (c.k === 'bin' && c.op === 'leu') return { ...c, op: 'ltu', l: c.r, r: c.l };
    return { k: 'not', w: 1, e: c };
  }

  private bin(op: I.BinOp, l: I.Expr, r: I.Expr, e: I.Expr & { k: 'bin' }): I.Expr {
    const w = e.w;
    const ow = l.w;
    if (l.k === 'const' && r.k === 'const') return constant(w, binary(op, l.v, r.v, ow, w));
    // A constant operand of a commutative operation goes on the right.
    if (l.k === 'const' && (op === 'eq' || op === 'ne' || op === 'and' || op === 'or' || op === 'xor' || op === 'add' || op === 'mul')) [l, r] = [r, l];
    if (r.k === 'const') {
      const v = r.v;
      const all = maskOf(ow);
      switch (op) {
        case 'and': if (v === 0n) return r; if (v === all) return l; break;
        case 'or': if (v === 0n) return l; if (v === all) return r; break;
        case 'xor': if (v === 0n) return l; break;
        case 'add': case 'sub': if (v === 0n) return l; break;
        case 'mul': if (v === 0n) return r; if (v === 1n) return l; break;
        case 'shl': case 'shr': if (v === 0n) return l; if (v >= BigInt(ow)) return constant(w, 0n); break;
        case 'sar': if (v === 0n) return l; break;
        case 'divu': if (v === 1n) return l; break;
        case 'eq': case 'ne': {
          if (ow === 1) return (v === 1n) === (op === 'eq') ? l : this.negated(l);
          if (l.k === 'zext') {
            if (v > maskOf(l.e.w)) return constant(1, op === 'eq' ? 0n : 1n);
            return this.bin(op, l.e, constant(l.e.w, v), { ...e, l: l.e });
          }
          if (l.k === 'mux' && isConst(l.t) && isConst(l.f)) {
            const t = (l.t.v === v) === (op === 'eq');
            const f = (l.f.v === v) === (op === 'eq');
            if (t === f) return constant(1, t ? 1n : 0n);
            const test: I.Expr = l.c.w === 1 ? l.c : { k: 'bin', w: 1, op: 'ne', l: l.c, r: constant(l.c.w, 0n) };
            return t ? test : this.negated(test);
          }
          if (v > largest(l, this.d.tables)) return constant(1, op === 'eq' ? 0n : 1n);
          break;
        }
        case 'ltu':
          if (v === 0n) return constant(1, 0n);
          if (largest(l, this.d.tables) < v) return constant(1, 1n);
          break;
        case 'leu':
          if (largest(l, this.d.tables) <= v) return constant(1, 1n);
          break;
      }
    } else if (l.k === 'const') {
      if (op === 'ltu' && l.v >= largest(r, this.d.tables)) return constant(1, 0n);
      if (op === 'leu') {
        if (l.v === 0n) return constant(1, 1n);
        if (l.v > largest(r, this.d.tables)) return constant(1, 0n);
      }
      if ((op === 'shl' || op === 'shr') && l.v === 0n) return l.w === w ? l : constant(w, 0n);
    }
    return op === e.op && l === e.l && r === e.r ? e : { ...e, op, l, r };
  }

  // ----- routines --------------------------------------------------------------------------------------------------

  private body(r: I.Routine, facts: Facts): I.Stmt[] {
    const outer = this.routine;
    this.routine = r;
    const b = withoutUnread(this.block(r.body, facts).body);
    this.routine = outer;
    return b;
  }

  // The number of the copy of routine i for the constants among its arguments; i when it has no copy for them.
  private copyFor(kind: 'f' | 'p', i: number, args: I.Expr[]): number {
    const list = kind === 'f' ? this.fns : this.procs;
    const given = args.map((a) => (a.k === 'const' ? `${a.v}` : '')).join(',');
    if (!/\d/.test(given)) return i;
    const key = `${kind}${i}:${given}`;
    const have = this.copies.get(key);
    if (have !== undefined) return have;
    const of = kind === 'f' ? this.d.fns : this.d.procs;
    if (i >= of.length) return i;
    const spent = this.spent.get(`${kind}${i}`) ?? { n: 0, size: 0 };
    this.spent.set(`${kind}${i}`, spent);
    if (spent.n >= COPIES || spent.size >= COPIES_SIZE) return i;
    // The routine's own number while its copy is made, for a call of it with the same constants inside it.
    this.copies.set(key, i);
    const r = of[i];
    if (r.sameAs) return i;
    const facts: Facts = new Map();
    args.forEach((a, k) => { if (a.k === 'const') this.learn(facts, { k: 'local', w: r.params[k], slot: k }, a.v); });
    const body = this.body(r, facts);
    const size = bodySize(body);
    if (size > SMALLER * bodySize(r.body)) return i;
    spent.n++;
    spent.size += size;
    const at = list.push({ ...r, body }) - 1;
    if (kind === 'f') this.fnReads[at] = this.fnReads[i]; else { this.procWrites[at] = this.procWrites[i]; this.procSizes[at] = this.procSizes[i]; }
    this.copies.set(key, at);
    return at;
  }

  private call(e: I.Expr & { k: 'call' }, args: I.Expr[]): I.Expr {
    const fn = this.copyFor('f', e.fn, args);
    // A fn whose body is one return of a constant is that constant.
    const b = this.fns[fn]?.body;
    if (fn >= this.d.fns.length && b?.length === 1 && b[0].k === 'return' && b[0].value?.k === 'const') return constant(e.w, b[0].value.v);
    return fn === e.fn && args === e.args ? e : { ...e, fn, args };
  }

  // The statements that do what those of b do wherever the facts hold, which become those that hold after b; ends:
  // whether every path through b returns.
  private block(b: I.Stmt[], facts: Facts): { body: I.Stmt[]; ends: boolean } {
    const out: I.Stmt[] = [];
    for (const s of b) if (this.stmt(s, facts, out)) return { body: out, ends: true };
    return { body: out, ends: false };
  }

  private static replace(facts: Facts, by: Facts): void {
    if (facts === by) return;
    facts.clear();
    for (const [k, f] of by) facts.set(k, f);
  }

  // Appends what statement s becomes to out; whether every path through it returns.
  private stmt(s: I.Stmt, facts: Facts, out: I.Stmt[]): boolean {
    switch (s.k) {
      case 'set': {
        const value = this.expr(s.value, facts);
        const place: I.Place = s.place.k === 'mem' ? { ...s.place, index: this.expr(s.place.index, facts) } : s.place;
        const size = place.k === 'reg' ? this.d.regs[place.slot].width : place.k === 'mem' ? this.d.mems[place.slot].width : 0;
        if (place.k === 'mem' && place.index.k === 'const' && place.index.v >= BigInt(this.d.mems[place.slot].size)) return false;
        // The place as an expression, when s writes all of it (of a local: when the value is as wide as the reads of it
        // that the facts name, which are the local's width).
        const read: I.Expr = place.k === 'mem' ? { k: 'mem', w: size, slot: place.slot, index: place.index } : { k: place.k, w: size || s.w, slot: place.slot };
        const whole = s.lo === 0 && (place.k === 'local' ? this.routine.locals[place.slot] === s.w : size === s.w);
        if (whole && value.k === 'const' && (place.k !== 'mem' || place.index.k === 'const')) {
          const f = facts.get(this.key(read)!);
          if (f?.v === value.v) return false;
          this.forget(facts, Optimizer.placeOf(place));
          this.learn(facts, read, value.v);
        } else {
          this.forget(facts, Optimizer.placeOf(place));
        }
        out.push({ ...s, place, value });
        return false;
      }
      case 'if': {
        const cond = this.expr(s.cond, facts);
        if (cond.k === 'const') {
          const r = this.block(cond.v !== 0n ? s.then : s.else, facts);
          out.push(...r.body);
          return r.ends;
        }
        const yes: Facts = new Map(facts);
        const no: Facts = new Map(facts);
        this.assume(yes, cond, true);
        this.assume(no, cond, false);
        const t = this.block(s.then, yes);
        const f = this.block(s.else, no);
        Optimizer.replace(facts, t.ends ? no : f.ends ? yes : Optimizer.both(yes, no));
        if (t.body.length === 0 && f.body.length === 0) return false;
        if (t.body.length === 0 && cond.w === 1) out.push({ k: 'if', cond: this.negated(cond), then: f.body, else: [] });
        else out.push({ k: 'if', cond, then: t.body, else: f.body });
        return t.ends && f.ends;
      }
      case 'match': {
        const subject = this.expr(s.subject, facts);
        if (subject.k === 'const') {
          const arm = s.arms.find((a) => a.patterns.some((p) => (subject.v & p.care) === p.value));
          if (!arm) return false;
          const r = this.block(arm.body, facts);
          out.push(...r.body);
          return r.ends;
        }
        const full = maskOf(subject.w);
        const all = s.arms.some((a) => a.patterns.some((p) => p.care === 0n));
        let after: Facts | null = all ? null : new Map(facts);
        let ends = all;
        const arms = s.arms.map((a) => {
          const inside: Facts = new Map(facts);
          if (a.patterns.length === 1 && a.patterns[0].care === full) this.learn(inside, subject, a.patterns[0].value);
          const r = this.block(a.body, inside);
          if (!r.ends) {
            after = after === null ? inside : Optimizer.both(after, inside);
            ends = false;
          }
          return { patterns: a.patterns, body: r.body };
        });
        Optimizer.replace(facts, after ?? new Map());
        out.push({ k: 'match', subject, arms });
        return ends;
      }
      case 'for': return this.loop(s, facts, out);
      case 'proc': {
        const args = s.args.map((a) => this.expr(a, facts));
        const proc = this.copyFor('p', s.proc, args);
        this.forget(facts, this.procWrites[s.proc]);
        if (this.procs[proc].body.length === 0 && proc >= this.d.procs.length) return false;
        out.push({ k: 'proc', proc, args });
        return false;
      }
      case 'return':
        out.push(s.value ? { k: 'return', value: this.expr(s.value, facts) } : s);
        return true;
    }
  }

  private loop(s: I.Stmt & { k: 'for' }, facts: Facts, out: I.Stmt[]): boolean {
    const steps = s.to - s.from;
    if (steps <= 0n) return false;
    const at: I.Expr = { k: 'local', w: this.routine.locals[s.local], slot: s.local };
    // A loop is written out when its steps are small. The routines that they call count where the steps differ in nothing
    // (they do not read which step it is): there is then little to gain, and the generator may write a routine in place of
    // each call.
    const alike = !localReads((f) => expressions(s.body, f)).has(s.local);
    const called = alike ? [...procCalls({ name: '', params: [], locals: [], body: s.body })].reduce((n, c) => n + this.procSizes[c], 0) : 0;
    if (!s.samePath && steps <= BigInt(UNROLL_STEPS) && Number(steps) * called <= UNROLL_CALLED && Number(steps) * bodySize(s.body) <= 4 * UNROLL_SIZE) {
      const inside: Facts = new Map(facts);
      const steps: I.Stmt[] = [];
      let ends = false;
      for (let i = s.from; i < s.to && !ends; i++) {
        this.forget(inside, [`l${s.local}`]);
        this.learn(inside, at, i);
        const r = this.block(s.body, inside);
        steps.push(...r.body);
        ends = r.ends;
      }
      if (bodySize(steps) <= UNROLL_SIZE && !localReads((f) => expressions(steps, f)).has(s.local)) {
        this.forget(inside, [`l${s.local}`]);
        Optimizer.replace(facts, inside);
        out.push(...steps);
        return ends;
      }
    }
    // What holds at the start of every step: what no step changes.
    const written = [...writesOf(s.body), `l${s.local}`];
    for (const c of procCalls({ name: '', params: [], locals: [], body: s.body })) written.push(...this.procWrites[c]);
    this.forget(facts, written);
    const start: Facts = new Map(facts);
    let body = this.block(s.body, new Map(start)).body;
    const until = this.quiet(body, s, start);
    if (until) {
      const inside: Facts = new Map(start);
      this.assume(inside, until, false);
      body = this.block(s.body, inside).body;
    }
    if (body.length === 0) return false;
    const samePath = s.samePath && { samePath: s.samePath.map((e) => this.expr(e, start)) };
    out.push({ ...s, ...samePath, body, ...(until && { until }) });
    return false;
  }

  // A condition that, when it holds at the start of a step of loop s, makes that step and every later one do nothing:
  // the step (`body`, rewritten where the condition holds) writes nothing but locals that no later read finds, and the
  // condition reads none of those, so it still holds at the start of the next step; it reads the loop's own local only to
  // ask whether that is less than something, which it is in no later step either (not in a loop with `samePath`, whose
  // paths ask before the local has its value). A read outside the loop may find a
  // local's value, and so may one in the loop that comes before the step's own write of the local.
  private quiet(body: I.Stmt[], s: I.Stmt & { k: 'for' }, start: Facts): I.Expr | null {
    let kept: boolean[] | null = null;
    // Whether c's being `holds` is such a condition.
    const does = (c: I.Expr, holds: boolean): boolean => {
      const counted = !holds && !s.samePath && c.k === 'bin' && (c.op === 'ltu' || c.op === 'leu') && c.l.k === 'local' && c.l.slot === s.local;
      const own = localReads((f) => f(counted ? c.r : c));
      if (own.has(s.local)) return false;
      const facts: Facts = new Map(start);
      this.assume(facts, c, holds);
      const left = this.block(body, facts).body;
      let nothing = true;
      statements(withoutUnread(left), (st) => {
        nothing &&= !(st.k === 'proc' || st.k === 'return' || (st.k === 'set' && st.place.k !== 'local'));
      });
      if (!nothing) return false;
      const dead = new Set<number>(); // the locals that the step writes
      statements(left, (st) => {
        if (st.k === 'set' && st.place.k === 'local') dead.add(st.place.slot);
        if (st.k === 'for') dead.add(st.local);
      });
      if (dead.size) kept ??= this.keptBy(s);
      return ![...dead].some((l) => kept![l] || own.has(l));
    };
    // The conditions of the step's own ifs: each whole, or, when it is not such a condition, each operand of its &&.
    const found: I.Expr[] = [];
    const visit = (c: I.Expr): void => {
      if (c.w !== 1 || c.k === 'const') return;
      if (does(c, false)) found.push(this.negated(c));
      else if (does(c, true)) found.push(c);
      else if (c.k === 'bin' && c.op === 'and') { visit(c.l); visit(c.r); }
    };
    for (const st of body) if (st.k === 'if') visit(st.cond);
    return found.length ? found.reduce((l, r) => ({ k: 'bin', w: 1, op: 'or', l, r })) : null;
  }

  // For each local of the routine, whether a read outside loop s, or one in a step of it before the step has written
  // the local, may find the value that an earlier step wrote.
  private keptBy(s: I.Stmt & { k: 'for' }): boolean[] {
    const kept = readBeforeWritten(s.body, this.routine.locals);
    const count = (b: I.Stmt[]): Map<number, number> => {
      const n = new Map<number, number>();
      expressions(b, function visit(e): void {
        if (e.k === 'local') n.set(e.slot, (n.get(e.slot) ?? 0) + 1);
        forChildren(e, visit);
      });
      return n;
    };
    const inside = count(s.body);
    for (const [l, n] of count(this.routine.body)) if (n > (inside.get(l) ?? 0)) kept[l] = true;
    return kept;
  }
}

// The locals that the expressions given to `each`'s callback read.
function localReads(each: (f: (e: I.Expr) => void) => void): Set<number> {
  const out = new Set<number>();
  each(function visit(e): void {
    if (e.k === 'local') out.add(e.slot);
    forChildren(e, visit);
  });
  return out;
}

// A body without its writes of locals that it never reads.
function withoutUnread(b: I.Stmt[]): I.Stmt[] {
  for (;;) {
    const read = localReads((f) => expressions(b, f));
    let changed = false;
    const keep = (body: I.Stmt[]): I.Stmt[] => body.flatMap((s): I.Stmt[] => {
      switch (s.k) {
        case 'set':
          if (s.place.k !== 'local' || read.has(s.place.slot)) return [s];
          changed = true;
          return [];
        case 'if': {
          const t = keep(s.then);
          const f = keep(s.else);
          if (t.length || f.length) return [{ ...s, then: t, else: f }];
          changed = true;
          return [];
        }
        case 'match': {
          const arms = s.arms.map((a) => ({ patterns: a.patterns, body: keep(a.body) }));
          if (arms.some((a) => a.body.length)) return [{ ...s, arms }];
          changed = true;
          return [];
        }
        case 'for': {
          const body = keep(s.body);
          if (body.length) return [{ ...s, body }];
          changed = true;
          return [];
        }
        default: return [s];
      }
    });
    b = keep(b);
    if (!changed) return b;
  }
}

function fnCalls(r: I.Routine): Set<number> {
  const out = new Set<number>();
  expressions(r.body, function visit(e): void {
    if (e.k === 'call') out.add(e.fn);
    forChildren(e, visit);
  });
  return out;
}

function procCalls(r: I.Routine): Set<number> {
  const out = new Set<number>();
  statements(r.body, (s) => { if (s.k === 'proc') out.add(s.proc); });
  return out;
}

// Empties the routines that nothing calls any more; every routine keeps its number.
function dropUnused(d: I.Design): void {
  const fns = new Set<number>();
  const procs = new Set<number>();
  const visit = (b: I.Stmt[], e: I.Expr | null): void => {
    const seen = new Set<I.Expr>();
    const expr = (x: I.Expr): void => {
      if (seen.has(x)) return;
      seen.add(x);
      if (x.k === 'call' && !fns.has(x.fn)) { fns.add(x.fn); visit(d.fns[x.fn].body, null); }
      forChildren(x, expr);
    };
    if (e) expr(e);
    expressions(b, expr);
    statements(b, (s) => { if (s.k === 'proc' && !procs.has(s.proc)) { procs.add(s.proc); visit(d.procs[s.proc].body, null); } });
  };
  d.comb.forEach((c) => visit([], c.value));
  d.ticks.forEach((t) => visit(t.body, null));
  const empty = (r: I.Routine): I.Routine => ({ name: r.name, params: [], locals: [], body: [] });
  d.fns = d.fns.map((r, i) => (fns.has(i) ? r : empty(r)));
  d.procs = d.procs.map((r, i) => (procs.has(i) ? r : empty(r)));
}

// The registers (`r3`), locals (`l3`) and memories (`m3`) that a body's own statements may write.
function writesOf(b: I.Stmt[]): Set<string> {
  const out = new Set<string>();
  statements(b, (s) => {
    if (s.k === 'set') out.add(`${s.place.k === 'reg' ? 'r' : s.place.k === 'local' ? 'l' : 'm'}${s.place.slot}`);
    if (s.k === 'for') out.add(`l${s.local}`);
  });
  return out;
}

const rewritten = new WeakMap<I.Design, I.Design>();

// The Design that `d` is rewritten to, made once per Design.
export function optimize(d: I.Design): I.Design {
  let o = rewritten.get(d);
  if (!o) {
    o = tabulate(new Optimizer(d).run());
    dropUnused(o);
    rewritten.set(d, o);
  }
  return o;
}
