// Rewrites a Design, for a fast tier that keeps tables (wasm.ts), so that work which depends on few bits of the
// registers is looked up instead of computed again: a processor asks the same questions of the same instruction bytes
// millions of times a second. Like optimize.ts, which applies it last, it computes exactly the same states, signals
// and outputs, by the same rules for every Design, and none is about any particular machine.
//   - A fn that reads no memory and no signal, but registers, and whose parameters and the bits of the registers that
//     it and the fns it calls read are together at most TABLE_BITS bits, becomes a fn of those bits: each call gives
//     them as arguments, and `tabled` (ir.ts) asks the tier for a table of its results.
//   - A chain of ifs, each in the else of the one before, whose conditions depend on the same few bits of registers and
//     locals (at most CHAIN_BITS together) becomes a match on those bits, which a tier runs as one jump.

import type * as I from './ir.ts';
import { fnWidth, forChildren } from './analysis.ts';
import { bodySize, expressions, statements } from './optimize.ts';

const TABLE_BITS = 17; // the most bits that a fn made to be tabled is a function of
const TABLE_ENTRIES = 2 ** 20; // the most results that the tables made here hold together
const TABLE_LEAST = 24; // the least size, with the fns it calls, of a fn that a table is worth
const CHAIN_BITS = 11; // the most bits that the conditions of a chain made a match depend on
const CHAIN_LEAST = 4; // the fewest ifs of a chain made a match

const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;

// Bits of registers (`r3`) and locals (`l3`): for each, the mask of those read.
type Bits = Map<string, bigint>;

const add = (into: Bits, k: string, mask: bigint): void => { into.set(k, (into.get(k) ?? 0n) | mask); };
const count = (b: Bits): number => {
  let n = 0;
  for (const m of b.values()) n += m.toString(2).replaceAll('0', '').length;
  return n;
};

// The bits that an expression reads of registers and locals, added to `into`; false when it reads other state, or calls
// a fn for which `call` says so.
function bitsOf(e: I.Expr, into: Bits, call: (e: I.Expr & { k: 'call' }) => boolean): boolean {
  const place = (x: I.Expr): string | null => (x.k === 'reg' ? `r${x.slot}` : x.k === 'local' ? `l${x.slot}` : null);
  if (e.k === 'mem' || e.k === 'sig') return false;
  const own = place(e);
  if (own !== null) { add(into, own, maskOf(e.w)); return true; }
  if (e.k === 'slice') {
    const p = place(e.e);
    if (p !== null) { add(into, p, maskOf(e.w) << BigInt(e.lo)); return true; }
  }
  if (e.k === 'bin' && e.op === 'and' && e.r.k === 'const') {
    const p = place(e.l);
    if (p !== null) { add(into, p, e.r.v); return true; }
  }
  if (e.k === 'call' && !call(e)) return false;
  let ok = true;
  forChildren(e, (x) => { ok &&= bitsOf(x, into, call); });
  return ok;
}

// The runs of adjacent 1 bits of a mask, the lowest first.
function runsOf(mask: bigint): { lo: number; w: number }[] {
  const out: { lo: number; w: number }[] = [];
  for (let at = 0; mask >> BigInt(at); at++) {
    if (((mask >> BigInt(at)) & 1n) === 0n) continue;
    const last = out[out.length - 1];
    if (last && last.lo + last.w === at) last.w++;
    else out.push({ lo: at, w: 1 });
  }
  return out;
}

const bitsAt = (e: I.Expr, lo: number, w: number): I.Expr => (lo === 0 && w === e.w ? e : { k: 'slice', w, e, lo });

// An expression with each part that `f` gives another for replaced by it, from the top down.
function mapped(e: I.Expr, f: (e: I.Expr) => I.Expr | null): I.Expr {
  const other = f(e);
  if (other) return other;
  const go = (x: I.Expr): I.Expr => mapped(x, f);
  switch (e.k) {
    case 'const': case 'reg': case 'sig': case 'local': return e;
    case 'mem': case 'table': { const index = go(e.index); return index === e.index ? e : { ...e, index }; }
    case 'slice': case 'not': case 'neg': case 'zext': case 'sext': { const x = go(e.e); return x === e.e ? e : { ...e, e: x }; }
    case 'bin': { const l = go(e.l); const r = go(e.r); return l === e.l && r === e.r ? e : { ...e, l, r }; }
    case 'mux': { const c = go(e.c); const t = go(e.t); const g = go(e.f); return c === e.c && t === e.t && g === e.f ? e : { ...e, c, t, f: g }; }
    case 'cat': { const parts = e.parts.map(go); return parts.every((p, i) => p === e.parts[i]) ? e : { ...e, parts }; }
    case 'call': { const args = e.args.map(go); return args.every((a, i) => a === e.args[i]) ? e : { ...e, args }; }
  }
}

// A body with its expressions given by `f`, its locals numbered by `local`, and each chain of ifs given by `chain`.
function mappedBody(b: I.Stmt[], f: (e: I.Expr) => I.Expr, local: (l: number) => number, chain: (s: I.Stmt & { k: 'if' }) => I.Stmt): I.Stmt[] {
  const go = (x: I.Stmt[]): I.Stmt[] => mappedBody(x, f, local, chain);
  return b.map((s): I.Stmt => {
    switch (s.k) {
      case 'set': return { ...s, value: f(s.value), place: s.place.k === 'mem' ? { ...s.place, index: f(s.place.index) } : s.place.k === 'local' ? { ...s.place, slot: local(s.place.slot) } : s.place };
      case 'if': return chain({ ...s, cond: f(s.cond), then: go(s.then), else: go(s.else) });
      case 'match': return { ...s, subject: f(s.subject), arms: s.arms.map((a) => ({ ...a, body: go(a.body) })) };
      case 'for': return { ...s, local: local(s.local), body: go(s.body), ...(s.until && { until: f(s.until) }), ...(s.samePath && { samePath: s.samePath.map(f) }) };
      case 'proc': return { ...s, args: s.args.map(f) };
      case 'return': return s.value ? { ...s, value: f(s.value) } : s;
    }
  });
}

// ----- fns of few bits ---------------------------------------------------------------------------------------------

class Lifter {
  private readonly d: I.Design;
  private readonly fns: I.Routine[];
  private readonly reads: (Bits | null)[] = []; // the bits of registers that each fn and those it calls read (null: other state)
  private readonly lifted = new Map<number, number>(); // the fn of a fn's bits
  private readonly tabled = new Map<number, boolean>();
  private entries = 0;

  constructor(d: I.Design) {
    this.d = d;
    this.fns = [...d.fns];
  }

  run(): I.Design {
    const same = (l: number): number => l;
    const body = (b: I.Stmt[]): I.Stmt[] => mappedBody(b, (e) => this.calls(e), same, (s) => s);
    const memo = new Map<I.Expr, I.Expr>();
    const comb = this.d.comb.map((c) => ({ ...c, value: this.calls(c.value, memo) }));
    const ticks = this.d.ticks.map((t) => ({ ...t, body: body(t.body) }));
    const procs = this.d.procs.map((p) => ({ ...p, body: body(p.body) }));
    this.d.fns.forEach((r, i) => { this.fns[i] = { ...r, body: body(r.body) }; });
    return { ...this.d, comb, ticks, procs, fns: this.fns };
  }

  // An expression whose calls of fns worth a table call those of their bits. An expression that several share stays
  // shared (`memo`).
  private calls(e: I.Expr, memo = new Map<I.Expr, I.Expr>()): I.Expr {
    const visit = (x: I.Expr): I.Expr => {
      const done = memo.get(x);
      if (done) return done;
      const out = mapped(x, (y) => {
        if (y !== x) return visit(y);
        if (y.k !== 'call' || !this.worth(y.fn)) return null;
        return { ...y, fn: this.lift(y.fn), args: [...y.args.map(visit), ...this.bits(y.fn, (slot) => ({ k: 'reg', w: this.d.regs[slot].width, slot }))] };
      });
      memo.set(x, out);
      return out;
    };
    return visit(e);
  }

  private readsOf(i: number, within: number[] = []): Bits | null {
    if (this.reads[i] !== undefined) return this.reads[i];
    if (within.includes(i)) return null;
    const bits: Bits = new Map();
    let ok = true;
    expressions(this.d.fns[i].body, (e) => {
      ok &&= bitsOf(e, bits, (c) => {
        const inner = this.readsOf(c.fn, [...within, i]);
        inner?.forEach((mask, k) => add(bits, k, mask));
        return inner !== null;
      });
    });
    for (const k of [...bits.keys()]) if (k[0] === 'l') bits.delete(k);
    return (this.reads[i] = ok ? bits : null);
  }

  private size(i: number): number {
    const r = this.d.fns[i];
    let n = bodySize(r.body);
    const visit = (e: I.Expr): void => {
      if (e.k === 'call') n += this.size(e.fn);
      forChildren(e, visit);
    };
    expressions(r.body, visit);
    return n;
  }

  private worth(i: number): boolean {
    let yes = this.tabled.get(i);
    if (yes === undefined) {
      const r = this.d.fns[i];
      const reads = this.readsOf(i);
      const bits = reads ? count(reads) + r.params.reduce((n, w) => n + w, 0) : 0;
      yes = reads !== null && reads.size > 0 && bits <= TABLE_BITS && fnWidth(r) <= 32 && this.entries + 2 ** bits <= TABLE_ENTRIES && this.size(i) >= TABLE_LEAST;
      if (yes) this.entries += 2 ** bits;
      this.tabled.set(i, yes);
    }
    return yes;
  }

  // The arguments for the bits of registers that fn i reads, of the registers as `reg` gives them.
  private bits(i: number, reg: (slot: number) => I.Expr): I.Expr[] {
    return [...this.readsOf(i)!].flatMap(([k, mask]) => runsOf(mask).map(({ lo, w }) => bitsAt(reg(Number(k.slice(1))), lo, w)));
  }

  // The fn of fn i's parameters and, after them, of the bits of registers that it reads.
  private lift(i: number): number {
    const have = this.lifted.get(i);
    if (have !== undefined) return have;
    const r = this.d.fns[i];
    const n = r.params.length;
    const more: number[] = [];
    const regs = new Map<number, I.Expr>();
    for (const [k, mask] of this.readsOf(i)!) {
      const slot = Number(k.slice(1));
      const width = this.d.regs[slot].width;
      const parts: I.Expr[] = [];
      let at = 0;
      for (const { lo, w } of runsOf(mask)) {
        if (lo > at) parts.unshift({ k: 'const', w: lo - at, v: 0n });
        parts.unshift({ k: 'local', w, slot: n + more.length });
        more.push(w);
        at = lo + w;
      }
      if (at < width) parts.unshift({ k: 'const', w: width - at, v: 0n });
      regs.set(slot, parts.length === 1 ? parts[0] : { k: 'cat', w: width, parts });
    }
    const local = (l: number): number => (l < n ? l : l + more.length);
    const f = (e: I.Expr): I.Expr => mapped(e, (x) => {
      if (x.k === 'reg') return regs.get(x.slot)!;
      if (x.k === 'local') return { ...x, slot: local(x.slot) };
      if (x.k === 'call') return { ...x, fn: this.lift(x.fn), args: [...x.args.map(f), ...this.bits(x.fn, (slot) => regs.get(slot)!)] };
      return null;
    });
    const at = this.fns.push(r) - 1;
    this.lifted.set(i, at);
    this.fns[at] = {
      name: r.name,
      params: [...r.params, ...more],
      locals: [...r.locals.slice(0, n), ...more, ...r.locals.slice(n)],
      body: mappedBody(r.body, f, local, (s) => s),
      ...(this.worth(i) && { tabled: true }),
    };
    return at;
  }
}

// ----- chains of ifs -----------------------------------------------------------------------------------------------

const OVER = 2 ** 32;

// The value of an expression that reads only registers and locals whose values `at` gives, or NaN when its value or one
// that it is computed from may be wider than 32 bits, or it does what this does not compute.
function valueOf(e: I.Expr, at: (k: string) => number): number {
  if (e.w > 32) return NaN;
  const go = (x: I.Expr): number => valueOf(x, at);
  const fit = (v: number): number => (e.w === 32 ? v >>> 0 : (v & (2 ** e.w - 1)) >>> 0);
  switch (e.k) {
    case 'const': return Number(e.v);
    case 'reg': return at(`r${e.slot}`);
    case 'local': return at(`l${e.slot}`);
    case 'slice': return e.e.w > 32 ? NaN : fit(go(e.e) >>> e.lo);
    case 'not': return fit(~go(e.e));
    case 'zext': return go(e.e);
    case 'mux': return go(e.c) !== 0 ? go(e.t) : go(e.f);
    case 'cat': return e.parts.reduce((v, p) => v * 2 ** p.w + go(p), 0);
    case 'bin': {
      if (e.l.w > 32 || e.r.w > 32) return NaN;
      const l = go(e.l);
      const r = go(e.r);
      if (Number.isNaN(l + r)) return NaN;
      switch (e.op) {
        case 'and': return (l & r) >>> 0;
        case 'or': return (l | r) >>> 0;
        case 'xor': return (l ^ r) >>> 0;
        case 'add': return (l + r) % OVER % 2 ** e.w;
        case 'sub': return fit(l - r);
        case 'eq': return l === r ? 1 : 0;
        case 'ne': return l !== r ? 1 : 0;
        case 'ltu': return l < r ? 1 : 0;
        case 'leu': return l <= r ? 1 : 0;
        case 'shr': return r >= 32 ? 0 : l >>> r;
        default: return NaN;
      }
    }
    default: return NaN;
  }
}

// A match for the longest run of ifs, from s down its elses, whose conditions depend on few enough bits; s itself when
// the run is short.
function chained(s: I.Stmt & { k: 'if' }, widthOf: (k: string) => number): I.Stmt {
  const bits: Bits = new Map();
  const arms: { cond: I.Expr; body: I.Stmt[] }[] = [];
  let rest: I.Stmt[] = [s];
  while (rest.length === 1 && rest[0].k === 'if') {
    const { cond, then, else: otherwise } = rest[0];
    const more: Bits = new Map(bits);
    if (!bitsOf(cond, more, () => false) || count(more) > CHAIN_BITS) break;
    more.forEach((mask, k) => bits.set(k, mask));
    arms.push({ cond, body: then });
    rest = otherwise;
  }
  if (arms.length < CHAIN_LEAST) return s;
  const fields = [...bits].flatMap(([k, mask]) => runsOf(mask).map((r) => ({ k, ...r })));
  const width = fields.reduce((n, f) => n + f.w, 0);
  const patterns: I.Pattern[][] = arms.map(() => []);
  const values = new Map<string, number>();
  for (let v = 0; v < 2 ** width; v++) {
    values.clear();
    let at = width;
    for (const f of fields) {
      at -= f.w;
      values.set(f.k, (values.get(f.k) ?? 0) + ((v >>> at) & (2 ** f.w - 1)) * 2 ** f.lo);
    }
    for (let i = 0; i < arms.length; i++) {
      const x = valueOf(arms[i].cond, (k) => values.get(k)!);
      if (Number.isNaN(x)) return s;
      if (x !== 0) { patterns[i].push({ care: maskOf(width), value: BigInt(v) }); break; }
    }
  }
  const parts = fields.map((f): I.Expr => bitsAt({ k: f.k[0] === 'r' ? 'reg' : 'local', w: widthOf(f.k), slot: Number(f.k.slice(1)) }, f.lo, f.w));
  const kept = arms.map((a, i) => ({ patterns: patterns[i], body: a.body })).filter((a) => a.patterns.length > 0);
  if (rest.length) kept.push({ patterns: [{ care: 0n, value: 0n }], body: rest });
  return { k: 'match', subject: parts.length === 1 ? parts[0] : { k: 'cat', w: width, parts }, arms: kept };
}

function chains(d: I.Design): I.Design {
  const body = (b: I.Stmt[], locals: readonly number[]): I.Stmt[] => {
    let ifs = 0;
    statements(b, (s) => { if (s.k === 'if') ifs++; });
    if (ifs < CHAIN_LEAST) return b;
    const widthOf = (k: string): number => (k[0] === 'r' ? d.regs[Number(k.slice(1))].width : locals[Number(k.slice(1))]);
    const go = (x: I.Stmt[]): I.Stmt[] => x.map((s): I.Stmt => {
      switch (s.k) {
        case 'if': {
          // From the top of the chain down, so that each run is as long as it can be.
          const m = chained(s, widthOf);
          if (m.k === 'match') return { ...m, arms: m.arms.map((a) => ({ ...a, body: go(a.body) })) };
          return { ...s, then: go(s.then), else: go(s.else) };
        }
        case 'match': return { ...s, arms: s.arms.map((a) => ({ ...a, body: go(a.body) })) };
        case 'for': return { ...s, body: go(s.body) };
        default: return s;
      }
    });
    return go(b);
  };
  return {
    ...d,
    ticks: d.ticks.map((t) => ({ ...t, body: body(t.body, t.locals) })),
    procs: d.procs.map((p) => ({ ...p, body: body(p.body, p.locals) })),
    fns: d.fns.map((f) => (f.tabled ? f : { ...f, body: body(f.body, f.locals) })),
  };
}

export function tabulate(d: I.Design): I.Design {
  return chains(new Lifter(d).run());
}
