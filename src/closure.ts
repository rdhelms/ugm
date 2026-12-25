// The closure tier: a Design is turned once into a tree of JavaScript closures over typed arrays, and running it
// calls those closures. It evaluates no generated code (no eval, no Function constructor, no generated source), so
// a host that may not evaluate code at run time can run any Design on it, including one that a person has just
// written. The translation is mechanical and the same for every Design; it knows nothing about any particular
// machine.
//
// It must compute exactly what the reference interpreter (interpret.ts) computes, tick for tick, and lockstep.ts
// checks that it does. It differs from the reference interpreter only in how it holds values:
//   - A value of at most 32 bits is a JavaScript number, and every operation on it is written so that the result is
//     again an integer in 0 .. 2^w - 1. A wider value is a bigint, as in the reference interpreter.
//   - Registers, signals and locals of at most 32 bits are elements of Float64Arrays; wider ones are elements of
//     arrays of bigints. Each memory and table of at most 32 bits lives in the smallest typed array that holds its
//     elements.
//   - The language allows no recursion, so at most one call of each routine runs at a time, and each routine (and
//     each tick body) has one fixed set of arrays for its locals, which the closures of its body hold directly. A
//     call evaluates every argument before it writes any parameter, and sets every other local to 0.
// The state is reached from outside only through the Executor interface, by slot, as exact bigints, so state
// tools, snapshots, and hashes are the same as on every other executor.

import type * as I from './ir.ts';
import type { Executor, Tier } from './executor.ts';
import { checkFits } from './interpret.ts';
import { Analysis, fnWidth, forChildren, isLeaf, readBeforeWritten } from './analysis.ts';

const NUMBER_BITS = 32; // values of at most this many bits are JavaScript numbers; wider values are bigints
const DISPATCH_BITS = 12; // the largest subject width for which a match is run through a table of arm indices

const isNumber = (w: number): boolean => w <= NUMBER_BITS;
const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;
const numMask = (w: number): number => (w === 32 ? 0xffffffff : 2 ** w - 1);

type N = () => number; // a value of at most 32 bits
type B = () => bigint; // a wider value (or any value, in the bigint path)
type T = () => boolean; // whether a value is not 0
type X = () => boolean; // a statement: true when a "return" ran

type Cells = Uint8Array | Uint16Array | Uint32Array | bigint[];

function cells(width: number, size: number): Cells {
  if (width <= 8) return new Uint8Array(size);
  if (width <= 16) return new Uint16Array(size);
  if (width <= 32) return new Uint32Array(size);
  return new Array<bigint>(size).fill(0n);
}

// What reads as some cells do, and tells `saw` of each element read.
const seeing = (c: Cells, saw: (index: number) => void): Cells => new Proxy(c, {
  get(_, key) {
    if (key === 'length') return c.length;
    const index = Number(key as string);
    saw(index);
    return c[index];
  },
});

// Where a register, signal or local is kept: element `i` of the number array, or of the bigint array.
type Home = { num: boolean; i: number };

function homes(widths: number[]): { homes: Home[]; n: number; b: number } {
  let n = 0;
  let b = 0;
  const h = widths.map((w) => (isNumber(w) ? { num: true, i: n++ } : { num: false, i: b++ }));
  return { homes: h, n, b };
}

// The locals of one routine or tick body. The slot after the last local holds a fn's return value.
type Frame = { widths: number[]; homes: Home[]; ln: Float64Array; lb: bigint[]; ret: Home | null };

function frame(locals: number[], ret: number | null): Frame {
  const h = homes(ret === null ? locals : [...locals, ret]);
  return {
    widths: locals,
    homes: h.homes.slice(0, locals.length),
    ln: new Float64Array(h.n),
    lb: new Array<bigint>(h.b).fill(0n),
    ret: ret === null ? null : h.homes[locals.length],
  };
}

const sx = (a: number, w: number): number => (a << (32 - w)) >> (32 - w);
const toSigned = (v: bigint, w: number): bigint => BigInt.asIntN(w, v);

// The closures of a whole Design, over one set of arrays.
class Builder {
  readonly d: I.Design;
  readonly R: Float64Array;
  readonly RB: bigint[];
  readonly S: Float64Array;
  readonly SB: bigint[];
  readonly regHome: Home[];
  readonly sigHome: Home[];
  readonly M: Cells[];
  private readonly read: Cells[]; // as the machine reads them
  readonly T: Cells[];
  private readonly fnFrames: Frame[];
  private readonly procFrames: Frame[];
  private readonly fnRuns: (X | null)[];
  private readonly procRuns: (X | null)[];
  private f: Frame; // the frame of the routine being built
  readonly a: Analysis;
  // Fixed values (analysis.ts): each is computed by `refresh` into a cell (see `cell`) or an element of FB, and read
  // from there.
  private readonly FB: bigint[] = [];
  private readonly fixedSlots = new Map<string, () => void>(); // by key: the closure that computes one
  private raw = false; // while building the closure of a fixed value itself, or of a pure fn
  // The number of the settle being computed: an expression that several comb assignments read is computed once in
  // each settle.
  readonly EP = new Float64Array(1);
  // The event-driven settle. D[t] is 1 when signal t (one that a settle computes) may no longer have the value of its
  // comb assignment: something that the assignment reads has changed since it was last computed. A settle computes
  // only these signals. A write to a register or memory that changes it marks the signals that read it; a signal
  // whose new value differs from its old one marks the signals that read it.
  readonly D: Uint8Array;
  private readonly readers = new Map<string, number[]>(); // by source ("r3", "m1", "s7"): the signals that read it
  private readonly markLists = new Map<string, Int32Array>();
  private readonly own: boolean[]; // the signals that a settle computes from their own comb assignments

  constructor(d: I.Design, saw?: Saw) {
    this.d = d;
    this.a = new Analysis(d);
    const r = homes(d.regs.map((x) => x.width));
    const s = homes(d.signals.map((x) => x.width));
    this.regHome = r.homes;
    // A signal that always has another signal's value is read from that signal's place.
    this.sigHome = s.homes.map((_, k) => s.homes[this.a.target[k]]);
    this.D = new Uint8Array(d.signals.length).fill(1);
    // The expressions that more than one place in the comb block reads (through "let" bindings).
    const counts = new Map<I.Expr, number>();
    const count = (e: I.Expr): void => {
      const n = counts.get(e) ?? 0;
      counts.set(e, n + 1);
      if (n === 0) forChildren(e, count);
    };
    for (const c of d.comb) count(c.value);
    this.shared = new Set([...counts].filter(([e, n]) => n > 1 && !isLeaf(e)).map(([e]) => e));
    this.own = d.signals.map(() => false);
    for (const c of d.comb) if (this.a.target[c.signal] === c.signal && !this.a.fixedSig[c.signal]) this.own[c.signal] = true;
    for (const c of d.comb) {
      if (!this.own[c.signal]) continue;
      const reads = new Set<string>();
      this.readsExpr(c.value, reads);
      for (const r of reads) {
        const list = this.readers.get(r);
        if (list) list.push(c.signal);
        else this.readers.set(r, [c.signal]);
      }
    }
    this.R = new Float64Array(r.n);
    this.RB = new Array<bigint>(r.b).fill(0n);
    this.S = new Float64Array(s.n);
    this.SB = new Array<bigint>(s.b).fill(0n);
    this.M = d.mems.map((m) => cells(m.width, m.size));
    this.read = saw ? this.M.map((c, slot) => seeing(c, (index) => saw(slot, index))) : this.M;
    this.T = d.tables.map((t) => {
      const c = cells(t.width, t.values.length);
      t.values.forEach((v, i) => { c[i] = (isNumber(t.width) ? Number(v) : v) as never; });
      return c;
    });
    this.fnFrames = d.fns.map((x) => frame(x.locals, fnWidth(x)));
    this.procFrames = d.procs.map((x) => frame(x.locals, null));
    this.fnRuns = d.fns.map(() => null);
    this.procRuns = d.procs.map(() => null);
    this.f = frame([], null);
  }

  // The body of a routine, built when first needed. Routines do not call themselves, directly or through others,
  // so building one builds only routines that do not need it.
  // A pure fn holds no fixed values of its own: refresh calls pure fns, and computes each fixed value only once.
  private fnRun(i: number): X {
    const r = this.fnRuns[i];
    if (r) return r;
    const raw = this.raw;
    this.raw = this.a.pure[i];
    try {
      return (this.fnRuns[i] = this.within(this.fnFrames[i], () => this.block(this.d.fns[i].body)));
    } finally {
      this.raw = raw;
    }
  }

  // The registers, memories that the machine writes, and computed signals that e reads, directly or in the fns it
  // calls, as "r3", "m1", "s7". Everything else that it reads changes only when the host writes it.
  private readonly fnReads: (Set<string> | null)[] = [];
  private readonly procReads: (Set<string> | null)[] = [];
  // (An expression that "let" bindings share is visited once.)
  private readsExpr(e: I.Expr, out: Set<string>, seen = new Set<I.Expr>()): void {
    if (seen.has(e)) return;
    seen.add(e);
    switch (e.k) {
      case 'reg': out.add(`r${e.slot}`); return;
      case 'sig': {
        const t = this.a.target[e.slot];
        if (this.own[t]) out.add(`s${t}`);
        return;
      }
      case 'mem': if (!this.a.readOnly[e.slot]) out.add(`m${e.slot}`); break;
      case 'call': for (const x of this.routineReads(this.fnReads, this.d.fns, e.fn)) out.add(x); break;
      default: break;
    }
    forChildren(e, (x) => this.readsExpr(x, out, seen));
  }

  private routineReads(cache: (Set<string> | null)[], routines: I.Routine[], i: number): Set<string> {
    const known = cache[i];
    if (known) return known;
    const out = new Set<string>();
    cache[i] = out;
    const body = (b: I.Stmt[]): void => {
      for (const st of b) {
        switch (st.k) {
          case 'set': this.readsExpr(st.value, out); if (st.place.k === 'mem') this.readsExpr(st.place.index, out); break;
          case 'if': this.readsExpr(st.cond, out); body(st.then); body(st.else); break;
          case 'match': this.readsExpr(st.subject, out); st.arms.forEach((a) => body(a.body)); break;
          case 'for': body(st.body); break;
          case 'proc':
            st.args.forEach((x) => this.readsExpr(x, out));
            for (const x of this.routineReads(this.procReads, this.d.procs, st.proc)) out.add(x);
            break;
          case 'return': if (st.value) this.readsExpr(st.value, out); break;
        }
      }
    };
    body(routines[i].body);
    return out;
  }

  // The signals to mark when the source changes: those that read it.
  marks(source: string): Int32Array {
    let list = this.markLists.get(source);
    if (!list) {
      list = Int32Array.from(this.readers.get(source) ?? []);
      this.markLists.set(source, list);
    }
    return list;
  }

  // Whether e is a fixed value read from where refresh put it.
  private hoistable(e: I.Expr): boolean {
    return !this.raw && !isLeaf(e) && this.a.fixed(e);
  }

  private built<V>(build: () => V): V {
    const raw = this.raw;
    this.raw = true;
    try {
      return build();
    } finally {
      this.raw = raw;
    }
  }

  // Where a fixed value of at most 32 bits is kept.
  private fixedPlace(e: I.Expr): { A: Float64Array; i: number } {
    const key = this.a.key(e);
    let place = this.fixedPlaces.get(key);
    if (!place) {
      const p = this.cell();
      place = p;
      this.fixedPlaces.set(key, p);
      const v = this.built(() => this.num(e));
      this.fixedSlots.set(key, () => { p.A[p.i] = v(); });
    }
    return place;
  }

  private fixedNum(e: I.Expr): N {
    const { A, i } = this.fixedPlace(e);
    return () => A[i];
  }

  private readonly fixedPlaces = new Map<string, { A: Float64Array; i: number }>();

  private fixedBig(e: I.Expr): B {
    const key = `b${this.a.key(e)}`;
    const FB = this.FB;
    let k = FB.length;
    if (!this.fixedSlots.has(key)) {
      FB.push(0n);
      const v = this.built(() => this.big(e));
      this.fixedSlots.set(key, () => { FB[k] = v(); });
      this.fixedIndex.set(key, k);
    } else k = this.fixedIndex.get(key)!;
    return () => FB[k];
  }

  private readonly fixedIndex = new Map<string, number>();

  // Computes every fixed signal (in comb order), then every fixed value.
  refresher(): () => void {
    const signals = this.d.comb.filter((c) => this.a.target[c.signal] === c.signal && this.a.fixedSig[c.signal]).map((c) => this.built(() => this.comb(c)));
    return () => {
      for (const f of signals) f();
      for (const f of this.fixedSlots.values()) f();
    };
  }

  // The comb assignments a settle computes in order, when marked: those of signals that are neither aliases nor
  // fixed. Each computes its signal and, when the value changes, marks the signals that read it.
  needed(): { signals: Int32Array; updates: (() => void)[] } {
    const cs = this.d.comb.filter((c) => this.own[c.signal]);
    return { signals: Int32Array.from(cs.map((c) => c.signal)), updates: cs.map((c) => this.update(c)) };
  }

  private update(c: I.CombAssign): () => void {
    const h = this.sigHome[c.signal];
    const k = h.i;
    const L = this.marks(`s${c.signal}`);
    const D = this.D;
    const n = L.length;
    if (h.num) {
      const S = this.S;
      const v = this.num(c.value);
      if (n === 0) return () => { S[k] = v(); };
      return () => {
        const x = v();
        if (S[k] !== x) {
          S[k] = x;
          for (let j = 0; j < n; j++) D[L[j]] = 1;
        }
      };
    }
    const SB = this.SB;
    const v = this.big(c.value);
    if (n === 0) return () => { SB[k] = v(); };
    return () => {
      const x = v();
      if (SB[k] !== x) {
        SB[k] = x;
        for (let j = 0; j < n; j++) D[L[j]] = 1;
      }
    };
  }

  private procRun(i: number): X {
    return (this.procRuns[i] ??= this.within(this.procFrames[i], () => this.block(this.d.procs[i].body)));
  }

  within<V>(f: Frame, build: () => V): V {
    const outer = this.f;
    this.f = f;
    try {
      return build();
    } finally {
      this.f = outer;
    }
  }

  // A tick body. Its locals start at 0 in every tick; only those it may read before writing them are set to 0.
  tickBody(t: I.TickBody): () => void {
    const f = frame(t.locals, null);
    const body = this.within(f, () => this.block(t.body));
    const reset = this.resetter(f, readBeforeWritten(t.body, t.locals));
    if (!reset) return body;
    return () => {
      reset();
      body();
    };
  }

  // Sets to 0 the locals of a frame that `early` marks, or null when it marks none.
  private resetter(f: Frame, early: boolean[]): (() => void) | null {
    const { ln, lb } = f;
    const nums = Int32Array.from(f.homes.filter((h, k) => early[k] && h.num).map((h) => h.i));
    const bigs = f.homes.filter((h, k) => early[k] && !h.num).map((h) => h.i);
    const n = nums.length;
    if (n === 0 && bigs.length === 0) return null;
    if (bigs.length === 0) {
      if (n === 1) {
        const k = nums[0];
        return () => { ln[k] = 0; };
      }
      return () => { for (let i = 0; i < n; i++) ln[nums[i]] = 0; };
    }
    return () => {
      for (let i = 0; i < n; i++) ln[nums[i]] = 0;
      for (const k of bigs) lb[k] = 0n;
    };
  }

  comb(c: I.CombAssign): () => void {
    const h = this.sigHome[c.signal];
    const k = h.i;
    if (h.num) {
      const S = this.S;
      const v = this.num(c.value);
      return () => { S[k] = v(); };
    }
    const SB = this.SB;
    const v = this.big(c.value);
    return () => { SB[k] = v(); };
  }

  // ----- statements --------------------------------------------------------------------------------------------

  block(body: I.Stmt[]): X {
    const s = body.map((x) => this.stmt(x));
    switch (s.length) {
      case 0: return () => false;
      case 1: return s[0];
      case 2: {
        const [a, b] = s;
        return () => a() || b();
      }
      case 3: {
        const [a, b, c] = s;
        return () => a() || b() || c();
      }
      case 4: {
        const [a, b, c, d] = s;
        return () => a() || b() || c() || d();
      }
      default: {
        const n = s.length;
        return () => {
          for (let i = 0; i < n; i++) if (s[i]()) return true;
          return false;
        };
      }
    }
  }

  private stmt(s: I.Stmt): X {
    switch (s.k) {
      case 'set': return this.set(s);
      case 'if': {
        const t = this.block(s.then);
        const lt = this.leafTest(s.cond);
        if (lt) {
          const { A, i, op, c } = lt;
          if (s.else.length === 0) {
            switch (op) {
              case 'eq': return () => (A[i] === c ? t() : false);
              case 'ne': return () => (A[i] !== c ? t() : false);
              case 'ltu': return () => (A[i] < c ? t() : false);
              case 'leu': return () => (A[i] <= c ? t() : false);
              case 'bit': return () => ((A[i] & c) !== 0 ? t() : false);
              case 'nbit': return () => ((A[i] & c) === 0 ? t() : false);
            }
          }
          const g = this.block(s.else);
          switch (op) {
            case 'eq': return () => (A[i] === c ? t() : g());
            case 'ne': return () => (A[i] !== c ? t() : g());
            case 'ltu': return () => (A[i] < c ? t() : g());
            case 'leu': return () => (A[i] <= c ? t() : g());
            case 'bit': return () => ((A[i] & c) !== 0 ? t() : g());
            case 'nbit': return () => ((A[i] & c) === 0 ? t() : g());
          }
        }
        const c = this.test(s.cond);
        if (s.else.length === 0) return () => (c() ? t() : false);
        const g = this.block(s.else);
        return () => (c() ? t() : g());
      }
      case 'match': return this.match(s);
      case 'for': {
        const body = this.block(s.body);
        const h = this.f.homes[s.local];
        if (h.num) {
          const ln = this.f.ln;
          const k = h.i;
          const from = Number(s.from);
          const to = Number(s.to);
          return () => {
            for (let i = from; i < to; i++) {
              ln[k] = i;
              if (body()) return true;
            }
            return false;
          };
        }
        const lb = this.f.lb;
        const k = h.i;
        const { from, to } = s;
        return () => {
          for (let i = from; i < to; i++) {
            lb[k] = i;
            if (body()) return true;
          }
          return false;
        };
      }
      case 'proc': {
        const call = this.call(this.procFrames[s.proc], this.d.procs[s.proc], s.args, this.procRun(s.proc));
        return () => {
          call();
          return false;
        };
      }
      case 'return': {
        if (!s.value) return () => true;
        const ret = this.f.ret!;
        if (ret.num) {
          const ln = this.f.ln;
          const k = ret.i;
          const v = this.num(s.value);
          return () => {
            ln[k] = v();
            return true;
          };
        }
        const lb = this.f.lb;
        const k = ret.i;
        const v = this.big(s.value);
        return () => {
          lb[k] = v();
          return true;
        };
      }
    }
  }

  private readonly resetters = new Map<Frame, (() => void) | null>();

  // A call: every argument is evaluated, then the callee's parameters are written and its other locals set to 0
  // (only those that it may read before writing them).
  private call(callee: Frame, routine: I.Routine, args: I.Expr[], run: X): () => void {
    const { ln, lb } = callee;
    const n = args.length;
    const homesOf = callee.homes.slice(0, n);
    const nums = homesOf.map((h) => h.num);
    let r = this.resetters.get(callee);
    if (r === undefined) {
      r = this.resetter(callee, readBeforeWritten(routine.body, routine.locals, routine.params.length));
      this.resetters.set(callee, r);
    }
    if (n === 0) return r ? () => { r(); run(); } : run;
    if (nums.every((x) => x)) {
      const a = args.map((x) => this.num(x));
      const at = homesOf.map((h) => h.i);
      // Every argument is evaluated before any parameter is written: an argument may call the same routine.
      if (n === 1) {
        const [a0] = a;
        const [k0] = at;
        if (!r) return () => { ln[k0] = a0(); run(); };
        return () => { const v0 = a0(); r(); ln[k0] = v0; run(); };
      }
      if (n === 2) {
        const [a0, a1] = a;
        const [k0, k1] = at;
        if (!r) return () => { const v0 = a0(); const v1 = a1(); ln[k0] = v0; ln[k1] = v1; run(); };
        return () => { const v0 = a0(); const v1 = a1(); r(); ln[k0] = v0; ln[k1] = v1; run(); };
      }
      if (n === 3) {
        const [a0, a1, a2] = a;
        const [k0, k1, k2] = at;
        if (!r) return () => { const v0 = a0(); const v1 = a1(); const v2 = a2(); ln[k0] = v0; ln[k1] = v1; ln[k2] = v2; run(); };
        return () => { const v0 = a0(); const v1 = a1(); const v2 = a2(); r(); ln[k0] = v0; ln[k1] = v1; ln[k2] = v2; run(); };
      }
    }
    const reset = r ?? ((): void => {});
    const vals = args.map((x, i) => (nums[i] ? this.num(x) : this.big(x))) as (() => number | bigint)[];
    const tmp: (number | bigint)[] = new Array(n);
    return () => {
      for (let i = 0; i < n; i++) tmp[i] = vals[i]();
      reset();
      for (let i = 0; i < n; i++) {
        const h = homesOf[i];
        if (h.num) ln[h.i] = tmp[i] as number;
        else lb[h.i] = tmp[i] as bigint;
      }
      run();
    };
  }

  private set(s: I.Stmt & { k: 'set' }): X {
    const p = s.place;
    const lo = s.lo;
    // The signals that a change to the register or memory written marks (none for a local).
    const L = p.k === 'local' ? new Int32Array(0) : this.marks(`${p.k === 'reg' ? 'r' : 'm'}${p.slot}`);
    const n = L.length;
    const D = this.D;
    if (p.k === 'mem') {
      const m = this.d.mems[p.slot];
      const pw = m.width;
      const size = m.size;
      const index = p.index;
      const whole = lo === 0 && s.w === pw;
      if (isNumber(pw)) {
        const c = this.M[p.slot] as Uint8Array | Uint16Array | Uint32Array;
        const v = this.num(s.value);
        const keep = numMask(pw) ^ (numMask(s.w) * 2 ** lo);
        // A write past the end changes nothing.
        if (isNumber(index.w)) {
          const i = this.num(index);
          if (n > 0) {
            return () => {
              const k = i();
              const x = v();
              if (k < size) {
                const y = whole ? x : ((c[k] & keep) | (x << lo)) >>> 0;
                if (c[k] !== y) {
                  c[k] = y;
                  for (let j = 0; j < n; j++) D[L[j]] = 1;
                }
              }
              return false;
            };
          }
          if (2 ** index.w <= size) {
            if (whole) return () => { c[i()] = v(); return false; };
            return () => { const k = i(); c[k] = (c[k] & keep) | (v() << lo); return false; };
          }
          if (whole) return () => { const k = i(); const x = v(); if (k < size) c[k] = x; return false; };
          return () => { const k = i(); const x = v(); if (k < size) c[k] = (c[k] & keep) | (x << lo); return false; };
        }
        const i = this.big(index);
        const bsize = BigInt(size);
        return () => {
          const j = i();
          const x = v();
          if (j < bsize) {
            const k = Number(j);
            const y = whole ? x : ((c[k] & keep) | (x << lo)) >>> 0;
            if (c[k] !== y) {
              c[k] = y;
              for (let q = 0; q < n; q++) D[L[q]] = 1;
            }
          }
          return false;
        };
      }
      const c = this.M[p.slot] as bigint[];
      const v = this.big(s.value);
      const field = maskOf(s.w) << BigInt(lo);
      const blo = BigInt(lo);
      const i = this.big(index);
      const bsize = BigInt(size);
      return () => {
        const j = i();
        const x = v();
        if (j < bsize) {
          const k = Number(j);
          const y = (c[k] & ~field) | (x << blo);
          if (c[k] !== y) {
            c[k] = y;
            for (let q = 0; q < n; q++) D[L[q]] = 1;
          }
        }
        return false;
      };
    }
    const pw = p.k === 'reg' ? this.d.regs[p.slot].width : this.f.widths[p.slot];
    const h = p.k === 'reg' ? this.regHome[p.slot] : this.f.homes[p.slot];
    const k = h.i;
    const whole = lo === 0 && s.w === pw;
    if (h.num) {
      const a = p.k === 'reg' ? this.R : this.f.ln;
      const keep = numMask(pw) ^ (numMask(s.w) * 2 ** lo);
      if (n > 0) {
        if (whole && s.value.k === 'const') {
          const c = Number(s.value.v);
          return () => {
            if (a[k] !== c) {
              a[k] = c;
              for (let j = 0; j < n; j++) D[L[j]] = 1;
            }
            return false;
          };
        }
        const v = this.num(s.value);
        if (whole) {
          return () => {
            const x = v();
            if (a[k] !== x) {
              a[k] = x;
              for (let j = 0; j < n; j++) D[L[j]] = 1;
            }
            return false;
          };
        }
        return () => {
          const x = ((a[k] & keep) | (v() << lo)) >>> 0;
          if (a[k] !== x) {
            a[k] = x;
            for (let j = 0; j < n; j++) D[L[j]] = 1;
          }
          return false;
        };
      }
      if (whole && s.value.k === 'const') {
        const c = Number(s.value.v);
        return () => { a[k] = c; return false; };
      }
      const x = whole ? this.leaf(s.value) : null;
      if (x) {
        const { A, i } = x;
        return () => { a[k] = A[i]; return false; };
      }
      const v = this.num(s.value);
      if (whole) return () => { a[k] = v(); return false; };
      if (pw === 32) return () => { a[k] = ((a[k] & keep) | (v() << lo)) >>> 0; return false; };
      return () => { a[k] = (a[k] & keep) | (v() << lo); return false; };
    }
    const a = p.k === 'reg' ? this.RB : this.f.lb;
    const v = this.big(s.value);
    const field = maskOf(s.w) << BigInt(lo);
    const blo = BigInt(lo);
    if (n > 0) {
      return () => {
        const x = whole ? v() : (a[k] & ~field) | (v() << blo);
        if (a[k] !== x) {
          a[k] = x;
          for (let j = 0; j < n; j++) D[L[j]] = 1;
        }
        return false;
      };
    }
    if (whole) return () => { a[k] = v(); return false; };
    return () => { a[k] = (a[k] & ~field) | (v() << blo); return false; };
  }

  private match(s: I.Stmt & { k: 'match' }): X {
    const w = s.subject.w;
    const full = maskOf(w);
    // The first arm that matches runs, so arms after one that matches every value never run.
    const arms: { patterns: I.Pattern[]; body: X }[] = [];
    for (const a of s.arms) {
      arms.push({ patterns: a.patterns, body: this.block(a.body) });
      if (a.patterns.some((p) => p.care === 0n)) break;
    }
    const none: X = () => false;
    if (isNumber(w)) {
      const v = this.num(s.subject);
      if (w <= DISPATCH_BITS) {
        // For each value of the subject, the body of the arm that runs for it.
        const bodies: X[] = new Array(1 << w);
        for (let x = 0; x < 1 << w; x++) {
          const a = arms.find((a) => a.patterns.some((p) => (BigInt(x) & p.care) === p.value));
          bodies[x] = a ? a.body : none;
        }
        return () => bodies[v()]();
      }
      if (arms.every((a) => a.patterns.every((p) => p.care === full || p.care === 0n))) {
        const byValue = new Map<number, X>();
        let fallback = none;
        for (const a of arms) {
          for (const p of a.patterns) {
            if (p.care === 0n) fallback = a.body;
            else if (!byValue.has(Number(p.value))) byValue.set(Number(p.value), a.body);
          }
          if (fallback !== none) break;
        }
        return () => (byValue.get(v()) ?? fallback)();
      }
      const tests = arms.map((a) => ({ care: a.patterns.map((p) => Number(p.care)), value: a.patterns.map((p) => Number(p.value)), body: a.body }));
      return () => {
        const x = v();
        for (const a of tests) {
          for (let j = 0; j < a.care.length; j++) if (((x & a.care[j]) >>> 0) === a.value[j]) return a.body();
        }
        return false;
      };
    }
    const v = this.big(s.subject);
    return () => {
      const x = v();
      for (const a of arms) {
        for (const p of a.patterns) if ((x & p.care) === p.value) return a.body();
      }
      return false;
    };
  }

  // ----- expressions -------------------------------------------------------------------------------------------

  // Whether the value of e is not 0.
  test(e: I.Expr): T {
    if (this.hoistable(e)) {
      if (isNumber(e.w)) {
        const x = this.fixedNum(e);
        return () => x() !== 0;
      }
      const x = this.fixedBig(e);
      return () => x() !== 0n;
    }
    if (this.isShared(e)) {
      if (isNumber(e.w)) {
        const x = this.num(e);
        return () => x() !== 0;
      }
      const x = this.big(e);
      return () => x() !== 0n;
    }
    const lt = this.leafTest(e);
    if (lt) {
      const { A, i, op, c } = lt;
      switch (op) {
        case 'eq': return () => A[i] === c;
        case 'ne': return () => A[i] !== c;
        case 'ltu': return () => A[i] < c;
        case 'leu': return () => A[i] <= c;
        case 'bit': return () => (A[i] & c) !== 0;
        case 'nbit': return () => (A[i] & c) === 0;
      }
    }
    const fused = this.fusedTest(e);
    if (fused) return fused;
    if (e.k === 'bin' && isNumber(e.l.w)) {
      const op = e.op;
      if (op === 'eq' || op === 'ne' || op === 'ltu' || op === 'leu') {
        const l = this.num(e.l);
        if (e.r.k === 'const') {
          const c = Number(e.r.v);
          switch (op) {
            case 'eq': return () => l() === c;
            case 'ne': return () => l() !== c;
            case 'ltu': return () => l() < c;
            case 'leu': return () => l() <= c;
          }
        }
        const r = this.num(e.r);
        switch (op) {
          case 'eq': return () => l() === r();
          case 'ne': return () => l() !== r();
          case 'ltu': return () => l() < r();
          case 'leu': return () => l() <= r();
        }
      }
      if (e.w === 1 && (op === 'and' || op === 'or')) {
        const a = this.test(e.l);
        const b = this.test(e.r);
        return op === 'and' ? () => a() && b() : () => a() || b();
      }
    }
    if (e.k === 'not' && e.w === 1) {
      const x = this.test(e.e);
      return () => !x();
    }
    if (e.k === 'slice' && e.w === 1 && isNumber(e.e.w)) {
      const x = this.num(e.e);
      const bit = 2 ** e.lo;
      return () => (x() & bit) !== 0;
    }
    if (isNumber(e.w)) {
      const x = this.num(e);
      return () => x() !== 0;
    }
    const x = this.big(e);
    return () => x() !== 0n;
  }

  // The value of an expression of at most 32 bits, as a number.
  // Where a number leaf is kept, so that the closure of the expression that reads it reads it directly: element i of
  // A. A constant, and a fixed value, is kept in a cell of its own, so that it is a leaf too.
  private leaf(e: I.Expr): { A: Float64Array; i: number } | null {
    if (!isNumber(e.w)) return null;
    if (this.hoistable(e)) return this.fixedPlace(e);
    switch (e.k) {
      case 'const': return this.constant(Number(e.v));
      case 'reg': return { A: this.R, i: this.regHome[e.slot].i };
      case 'local': return { A: this.f.ln, i: this.f.homes[e.slot].i };
      case 'sig': return { A: this.S, i: this.sigHome[e.slot].i };
      default: return null;
    }
  }

  private readonly constants = new Map<number, { A: Float64Array; i: number }>();
  private cellBlock = new Float64Array(0);
  private cellsUsed = 0;

  // A new element of an array of numbers, for a constant or a fixed value.
  private cell(): { A: Float64Array; i: number } {
    if (this.cellsUsed === this.cellBlock.length) {
      this.cellBlock = new Float64Array(256);
      this.cellsUsed = 0;
    }
    return { A: this.cellBlock, i: this.cellsUsed++ };
  }

  private constant(v: number): { A: Float64Array; i: number } {
    let c = this.constants.get(v);
    if (!c) {
      c = this.cell();
      c.A[c.i] = v;
      this.constants.set(v, c);
    }
    return c;
  }

  // The closure of an expression that reads a leaf (or two), when it has one: one closure instead of two or three.
  private fused(e: I.Expr): N | null {
    const w = e.w;
    const m = numMask(w);
    if (e.k === 'slice') {
      const x = this.leaf(e.e);
      if (!x) return null;
      const { A, i } = x;
      const lo = e.lo;
      if (lo === 0 && w === e.e.w) return () => A[i];
      if (lo + w === e.e.w) return () => A[i] >>> lo;
      if (lo === 0) return () => A[i] & m;
      return () => (A[i] >>> lo) & m;
    }
    if (e.k === 'zext' && isNumber(e.e.w)) return this.num(e.e);
    if (e.k === 'mem' || e.k === 'table') {
      const x = this.leaf(e.index);
      if (!x) return null;
      const { A, i } = x;
      const c = (e.k === 'mem' ? this.read[e.slot] : this.T[e.table]) as Uint8Array | Uint16Array | Uint32Array;
      const size = c.length;
      if (2 ** e.index.w <= size) return () => c[A[i]];
      return () => { const k = A[i]; return k < size ? c[k] : 0; };
    }
    if (e.k !== 'bin' || !isNumber(e.l.w)) return null;
    const x = this.leaf(e.l);
    if (!x) return this.fusedRight(e);
    const { A, i } = x;
    const op = e.op;
    if (e.r.k === 'const') {
      const c = Number(e.r.v);
      switch (op) {
        case 'add': return w === 32 ? () => (A[i] + c) >>> 0 : () => (A[i] + c) & m;
        case 'sub': return w === 32 ? () => (A[i] - c) >>> 0 : () => (A[i] - c) & m;
        case 'and': return w === 32 ? () => (A[i] & c) >>> 0 : () => A[i] & c;
        case 'or': return w === 32 ? () => (A[i] | c) >>> 0 : () => A[i] | c;
        case 'xor': return w === 32 ? () => (A[i] ^ c) >>> 0 : () => A[i] ^ c;
        case 'eq': return () => (A[i] === c ? 1 : 0);
        case 'ne': return () => (A[i] !== c ? 1 : 0);
        case 'ltu': return () => (A[i] < c ? 1 : 0);
        case 'leu': return () => (A[i] <= c ? 1 : 0);
        case 'shr': return c >= w ? () => 0 : () => A[i] >>> c;
        case 'shl': return c >= w ? () => 0 : w === 32 ? () => (A[i] << c) >>> 0 : () => (A[i] << c) & m;
        default: return null;
      }
    }
    const y = this.leaf(e.r);
    if (!y) return this.fusedLeft(e, A, i);
    const B = y.A;
    const j = y.i;
    switch (op) {
      case 'add': return w === 32 ? () => (A[i] + B[j]) >>> 0 : () => (A[i] + B[j]) & m;
      case 'sub': return w === 32 ? () => (A[i] - B[j]) >>> 0 : () => (A[i] - B[j]) & m;
      case 'and': return w === 32 ? () => (A[i] & B[j]) >>> 0 : () => A[i] & B[j];
      case 'or': return w === 32 ? () => (A[i] | B[j]) >>> 0 : () => A[i] | B[j];
      case 'xor': return w === 32 ? () => (A[i] ^ B[j]) >>> 0 : () => A[i] ^ B[j];
      case 'eq': return () => (A[i] === B[j] ? 1 : 0);
      case 'ne': return () => (A[i] !== B[j] ? 1 : 0);
      case 'ltu': return () => (A[i] < B[j] ? 1 : 0);
      case 'leu': return () => (A[i] <= B[j] ? 1 : 0);
      default: return null;
    }
  }

  // A binary operation whose left operand is a leaf and whose right one is not.
  private fusedLeft(e: I.Expr & { k: 'bin' }, A: Float64Array, i: number): N | null {
    const { op, w } = e;
    const m = numMask(w);
    if (op === 'shl' || op === 'shr' || op === 'sar' || op === 'divu' || op === 'remu' || op === 'lts' || op === 'les') return null;
    const r = this.num(e.r);
    switch (op) {
      case 'add': return w === 32 ? () => (A[i] + r()) >>> 0 : () => (A[i] + r()) & m;
      case 'sub': return w === 32 ? () => (A[i] - r()) >>> 0 : () => (A[i] - r()) & m;
      case 'mul': return w === 32 ? () => Math.imul(A[i], r()) >>> 0 : () => Math.imul(A[i], r()) & m;
      case 'and': return w === 32 ? () => (A[i] & r()) >>> 0 : () => A[i] & r();
      case 'or': return w === 32 ? () => (A[i] | r()) >>> 0 : () => A[i] | r();
      case 'xor': return w === 32 ? () => (A[i] ^ r()) >>> 0 : () => A[i] ^ r();
      case 'eq': return () => (A[i] === r() ? 1 : 0);
      case 'ne': return () => (A[i] !== r() ? 1 : 0);
      case 'ltu': return () => (A[i] < r() ? 1 : 0);
      case 'leu': return () => (A[i] <= r() ? 1 : 0);
    }
  }

  // A binary operation whose right operand is a leaf and whose left one is not.
  private fusedRight(e: I.Expr & { k: 'bin' }): N | null {
    const { op, w } = e;
    const m = numMask(w);
    if (op === 'shl' || op === 'shr' || op === 'sar' || op === 'divu' || op === 'remu' || op === 'lts' || op === 'les') return null;
    if (e.r.k === 'const') return null; // binary() has closures for these
    const y = this.leaf(e.r);
    if (!y) return null;
    const { A, i } = y;
    const l = this.num(e.l);
    switch (op) {
      case 'add': return w === 32 ? () => (l() + A[i]) >>> 0 : () => (l() + A[i]) & m;
      case 'sub': return w === 32 ? () => (l() - A[i]) >>> 0 : () => (l() - A[i]) & m;
      case 'mul': return w === 32 ? () => Math.imul(l(), A[i]) >>> 0 : () => Math.imul(l(), A[i]) & m;
      case 'and': return w === 32 ? () => (l() & A[i]) >>> 0 : () => l() & A[i];
      case 'or': return w === 32 ? () => (l() | A[i]) >>> 0 : () => l() | A[i];
      case 'xor': return w === 32 ? () => (l() ^ A[i]) >>> 0 : () => l() ^ A[i];
      case 'eq': return () => (l() === A[i] ? 1 : 0);
      case 'ne': return () => (l() !== A[i] ? 1 : 0);
      case 'ltu': return () => (l() < A[i] ? 1 : 0);
      case 'leu': return () => (l() <= A[i] ? 1 : 0);
    }
  }

  // A test that a choice (an if or a mux) makes itself, without a closure of its own: a number leaf compared with a
  // constant, or one bit of a number leaf (c is then the bit's value).
  // (nbit: the bit is 0).
  private leafTest(e: I.Expr): { A: Float64Array; i: number; op: 'eq' | 'ne' | 'ltu' | 'leu' | 'bit' | 'nbit'; c: number } | null {
    if (this.hoistable(e) || this.isShared(e)) return null;
    if (e.k === 'slice' && e.w === 1 && isNumber(e.e.w)) {
      const x = this.leaf(e.e);
      return x && { A: x.A, i: x.i, op: 'bit', c: 2 ** e.lo };
    }
    if (e.k !== 'bin' || e.r.k !== 'const' || !isNumber(e.l.w)) return null;
    const op = e.op;
    // A bit of a leaf compared with 0 or 1.
    if ((op === 'eq' || op === 'ne') && e.l.k === 'slice' && e.l.w === 1 && isNumber(e.l.e.w) && !this.hoistable(e.l) && !this.isShared(e.l)) {
      const x = this.leaf(e.l.e);
      if (!x) return null;
      const set = (op === 'eq') === (e.r.v === 1n);
      return { A: x.A, i: x.i, op: set ? 'bit' : 'nbit', c: 2 ** e.l.lo };
    }
    if (op !== 'eq' && op !== 'ne' && op !== 'ltu' && op !== 'leu') return null;
    const x = this.leaf(e.l);
    return x && { A: x.A, i: x.i, op, c: Number(e.r.v) };
  }

  // A comparison of two number leaves, as one closure.
  private fusedTest(e: I.Expr): T | null {
    if (e.k !== 'bin' || !isNumber(e.l.w)) return null;
    const op = e.op;
    if (op !== 'eq' && op !== 'ne' && op !== 'ltu' && op !== 'leu') return null;
    const x = this.leaf(e.l);
    const y = this.leaf(e.r);
    if (!x || !y) return null;
    const { A, i } = x;
    const B = y.A;
    const j = y.i;
    switch (op) {
      case 'eq': return () => A[i] === B[j];
      case 'ne': return () => A[i] !== B[j];
      case 'ltu': return () => A[i] < B[j];
      case 'leu': return () => A[i] <= B[j];
    }
  }

  // ----- shared expressions -------------------------------------------------------------------------------------

  // Expressions that more than one place in the comb block reads: each is computed at most once per settle.
  private readonly shared: Set<I.Expr>;
  private sharedOff: I.Expr | null = null;
  private readonly sharedClosures = new Map<I.Expr, N | B>();

  private isShared(e: I.Expr): boolean {
    return !this.raw && this.sharedOff !== e && this.shared.has(e);
  }

  private once<V extends number | bigint>(e: I.Expr, build: () => () => V, zero: V): () => V {
    const known = this.sharedClosures.get(e);
    if (known) return known as () => V;
    const outer = this.sharedOff;
    this.sharedOff = e;
    let v: () => V;
    try {
      v = build();
    } finally {
      this.sharedOff = outer;
    }
    const EP = this.EP;
    let at = -1;
    let value = zero;
    const f = (): V => {
      const n = EP[0];
      if (at !== n) {
        at = n;
        value = v();
      }
      return value;
    };
    this.sharedClosures.set(e, f as N | B);
    return f;
  }
  num(e: I.Expr): N {
    if (this.hoistable(e)) return this.fixedNum(e);
    if (this.isShared(e)) return this.once(e, () => this.num(e), 0);
    const fused = this.fused(e);
    if (fused) return fused;
    const w = e.w;
    const m = numMask(w);
    switch (e.k) {
      case 'const': {
        const v = Number(e.v);
        return () => v;
      }
      case 'reg': {
        const R = this.R;
        const k = this.regHome[e.slot].i;
        return () => R[k];
      }
      case 'sig': {
        const S = this.S;
        const k = this.sigHome[e.slot].i;
        return () => S[k];
      }
      case 'local': {
        const ln = this.f.ln;
        const k = this.f.homes[e.slot].i;
        return () => ln[k];
      }
      case 'mem':
      case 'table': {
        const c = (e.k === 'mem' ? this.read[e.slot] : this.T[e.table]) as Uint8Array | Uint16Array | Uint32Array;
        const size = c.length;
        // An index past the end reads 0.
        if (e.index.k === 'const') {
          const v = e.index.v < BigInt(size) ? c : null;
          const k = Number(e.index.v);
          if (!v) return () => 0;
          if (e.k === 'table') {
            const x = c[k];
            return () => x;
          }
          return () => c[k];
        }
        if (isNumber(e.index.w)) {
          const i = this.num(e.index);
          if (2 ** e.index.w <= size) return () => c[i()];
          return () => { const k = i(); return k < size ? c[k] : 0; };
        }
        const i = this.big(e.index);
        const bsize = BigInt(size);
        return () => { const k = i(); return k < bsize ? c[Number(k)] : 0; };
      }
      case 'slice': {
        const sw = e.e.w;
        const lo = e.lo;
        if (isNumber(sw)) {
          const x = this.num(e.e);
          if (lo === 0 && w === sw) return x;
          if (lo + w === sw) return () => x() >>> lo;
          if (lo === 0) return () => x() & m;
          return () => (x() >>> lo) & m;
        }
        const x = this.big(e.e);
        const blo = BigInt(lo);
        return () => Number(BigInt.asUintN(w, x() >> blo));
      }
      case 'not': {
        const x = this.num(e.e);
        return w === 32 ? () => ~x() >>> 0 : () => x() ^ m;
      }
      case 'neg': {
        const x = this.num(e.e);
        return w === 32 ? () => -x() >>> 0 : () => -x() & m;
      }
      case 'zext': {
        if (isNumber(e.e.w)) return this.num(e.e);
        break;
      }
      case 'sext': {
        const sw = e.e.w;
        if (!isNumber(sw)) break;
        const x = this.num(e.e);
        if (sw === w) return x;
        return w === 32 ? () => sx(x(), sw) >>> 0 : () => sx(x(), sw) & m;
      }
      case 'cat': {
        // The constant parts are one constant; each other part is shifted into place.
        let shift = w;
        let k = 0;
        const parts: { x: N; shift: number }[] = [];
        for (const p of e.parts) {
          shift -= p.w;
          if (p.k === 'const') k += Number(p.v) * 2 ** shift;
          else parts.push({ x: this.num(p), shift });
        }
        if (parts.length === 1) {
          const [{ x, shift: s0 }] = parts;
          if (k === 0 && s0 === 0) return x;
          if (w === 32) return () => ((x() << s0) | k) >>> 0;
          return () => (x() << s0) | k;
        }
        if (parts.length === 2) {
          const [a, b] = parts;
          const ax = a.x;
          const bx = b.x;
          const as = a.shift;
          const bs = b.shift;
          if (w === 32) return () => ((ax() << as) | (bx() << bs) | k) >>> 0;
          if (bs === 0 && k === 0) return () => (ax() << as) | bx();
          return () => (ax() << as) | (bx() << bs) | k;
        }
        const n = parts.length;
        const xs = parts.map((p) => p.x);
        const ss = parts.map((p) => p.shift);
        return () => {
          let v = k;
          for (let i = 0; i < n; i++) v |= xs[i]() << ss[i];
          return v >>> 0;
        };
      }
      case 'mux': {
        const lt = this.leafTest(e.c);
        const p = this.leaf(e.t);
        const q = this.leaf(e.f);
        if (p && q) {
          const { A: B, i: j } = p;
          const { A: C, i: k } = q;
          if (lt) {
            const { A, i, op, c } = lt;
            switch (op) {
              case 'eq': return () => (A[i] === c ? B[j] : C[k]);
              case 'ne': return () => (A[i] !== c ? B[j] : C[k]);
              case 'ltu': return () => (A[i] < c ? B[j] : C[k]);
              case 'leu': return () => (A[i] <= c ? B[j] : C[k]);
              case 'bit': return () => ((A[i] & c) !== 0 ? B[j] : C[k]);
              case 'nbit': return () => ((A[i] & c) === 0 ? B[j] : C[k]);
            }
          }
          const t = this.test(e.c);
          return () => (t() ? B[j] : C[k]);
        }
        const t = this.num(e.t);
        const g = this.num(e.f);
        if (lt && p) {
          const { A, i, op, c } = lt;
          const { A: B, i: j } = p;
          switch (op) {
            case 'eq': return () => (A[i] === c ? B[j] : g());
            case 'ne': return () => (A[i] !== c ? B[j] : g());
            case 'ltu': return () => (A[i] < c ? B[j] : g());
            case 'leu': return () => (A[i] <= c ? B[j] : g());
            case 'bit': return () => ((A[i] & c) !== 0 ? B[j] : g());
            case 'nbit': return () => ((A[i] & c) === 0 ? B[j] : g());
          }
        }
        if (lt && q) {
          const { A, i, op, c } = lt;
          const { A: C, i: k } = q;
          switch (op) {
            case 'eq': return () => (A[i] === c ? t() : C[k]);
            case 'ne': return () => (A[i] !== c ? t() : C[k]);
            case 'ltu': return () => (A[i] < c ? t() : C[k]);
            case 'leu': return () => (A[i] <= c ? t() : C[k]);
            case 'bit': return () => ((A[i] & c) !== 0 ? t() : C[k]);
            case 'nbit': return () => ((A[i] & c) === 0 ? t() : C[k]);
          }
        }
        if (lt) {
          const { A, i, op, c } = lt;
          switch (op) {
            case 'eq': return () => (A[i] === c ? t() : g());
            case 'ne': return () => (A[i] !== c ? t() : g());
            case 'ltu': return () => (A[i] < c ? t() : g());
            case 'leu': return () => (A[i] <= c ? t() : g());
            case 'bit': return () => ((A[i] & c) !== 0 ? t() : g());
            case 'nbit': return () => ((A[i] & c) === 0 ? t() : g());
          }
        }
        const c = this.test(e.c);
        if (p) {
          const { A, i } = p;
          return () => (c() ? A[i] : g());
        }
        if (q) {
          const { A, i } = q;
          return () => (c() ? t() : A[i]);
        }
        return () => (c() ? t() : g());
      }
      case 'call': {
        const callee = this.fnFrames[e.fn];
        const call = this.call(callee, this.d.fns[e.fn], e.args, this.fnRun(e.fn));
        const ret = callee.ret!;
        if (ret.num) {
          const ln = callee.ln;
          const k = ret.i;
          return () => { call(); return ln[k]; };
        }
        break;
      }
      case 'bin': {
        const n = this.binary(e);
        if (n) return n;
        break;
      }
    }
    const x = this.big(e);
    return () => Number(x());
  }

  // A binary operation of at most 32 bits, when its operands are numbers too (or it compares wider values).
  private binary(e: I.Expr & { k: 'bin' }): N | null {
    const { op, w } = e;
    const ow = e.l.w;
    const m = numMask(w);
    const shift = op === 'shl' || op === 'shr' || op === 'sar';
    if (!isNumber(ow)) {
      const l = this.big(e.l);
      const r = this.big(e.r);
      switch (op) {
        case 'eq': return () => (l() === r() ? 1 : 0);
        case 'ne': return () => (l() !== r() ? 1 : 0);
        case 'ltu': return () => (l() < r() ? 1 : 0);
        case 'leu': return () => (l() <= r() ? 1 : 0);
        case 'lts': return () => (toSigned(l(), ow) < toSigned(r(), ow) ? 1 : 0);
        case 'les': return () => (toSigned(l(), ow) <= toSigned(r(), ow) ? 1 : 0);
        default: return null;
      }
    }
    const l = this.num(e.l);
    if (shift) {
      if (e.r.k === 'const') {
        const k = e.r.v >= BigInt(w) ? w : Number(e.r.v);
        if (op === 'shl') {
          if (k >= w) return () => 0;
          return w === 32 ? () => (l() << k) >>> 0 : () => (l() << k) & m;
        }
        if (op === 'shr') {
          if (k >= w) return () => 0;
          if (k === 0) return l;
          return () => l() >>> k;
        }
        const s = Math.min(k, w - 1);
        return w === 32 ? () => (sx(l(), w) >> s) >>> 0 : () => (sx(l(), w) >> s) & m;
      }
      // The shift amount, as a number: every amount of at least w gives the same result.
      let r: N;
      if (isNumber(e.r.w)) r = this.num(e.r);
      else {
        const b = this.big(e.r);
        const bw = BigInt(w);
        r = () => { const v = b(); return v >= bw ? w : Number(v); };
      }
      if (op === 'shl') return w === 32 ? () => { const b = r(); return b >= w ? 0 : (l() << b) >>> 0; } : () => { const a = l(); const b = r(); return b >= w ? 0 : (a << b) & m; };
      if (op === 'shr') return () => { const a = l(); const b = r(); return b >= w ? 0 : a >>> b; };
      return w === 32
        ? () => { const a = l(); const b = r(); return (sx(a, w) >> (b >= w ? w - 1 : b)) >>> 0; }
        : () => { const a = l(); const b = r(); return (sx(a, w) >> (b >= w ? w - 1 : b)) & m; };
    }
    if (e.r.k === 'const') {
      const c = Number(e.r.v);
      switch (op) {
        case 'add': return w === 32 ? () => (l() + c) >>> 0 : () => (l() + c) & m;
        case 'sub': return w === 32 ? () => (l() - c) >>> 0 : () => (l() - c) & m;
        case 'and': return w === 32 ? () => (l() & c) >>> 0 : () => l() & c;
        case 'or': return w === 32 ? () => (l() | c) >>> 0 : () => l() | c;
        case 'xor': return w === 32 ? () => (l() ^ c) >>> 0 : () => l() ^ c;
        case 'mul': return w === 32 ? () => Math.imul(l(), c) >>> 0 : () => Math.imul(l(), c) & m;
        case 'divu': return c === 0 ? () => m : () => Math.floor(l() / c);
        case 'remu': return c === 0 ? l : () => l() % c;
        case 'eq': return () => (l() === c ? 1 : 0);
        case 'ne': return () => (l() !== c ? 1 : 0);
        case 'ltu': return () => (l() < c ? 1 : 0);
        case 'leu': return () => (l() <= c ? 1 : 0);
        default: break;
      }
    }
    const r = this.num(e.r);
    switch (op) {
      case 'add': return w === 32 ? () => (l() + r()) >>> 0 : () => (l() + r()) & m;
      case 'sub': return w === 32 ? () => (l() - r()) >>> 0 : () => (l() - r()) & m;
      case 'mul': return w === 32 ? () => Math.imul(l(), r()) >>> 0 : () => Math.imul(l(), r()) & m;
      // Division by zero gives all ones; the remainder of a division by zero is the dividend.
      case 'divu': return () => { const a = l(); const b = r(); return b === 0 ? m : Math.floor(a / b); };
      case 'remu': return () => { const a = l(); const b = r(); return b === 0 ? a : a % b; };
      case 'and': return w === 32 ? () => (l() & r()) >>> 0 : () => l() & r();
      case 'or': return w === 32 ? () => (l() | r()) >>> 0 : () => l() | r();
      case 'xor': return w === 32 ? () => (l() ^ r()) >>> 0 : () => l() ^ r();
      case 'eq': return () => (l() === r() ? 1 : 0);
      case 'ne': return () => (l() !== r() ? 1 : 0);
      case 'ltu': return () => (l() < r() ? 1 : 0);
      case 'leu': return () => (l() <= r() ? 1 : 0);
      case 'lts': return () => (sx(l(), ow) < sx(r(), ow) ? 1 : 0);
      case 'les': return () => (sx(l(), ow) <= sx(r(), ow) ? 1 : 0);
      default: return null;
    }
  }

  // The value of any expression as a bigint. An expression of at most 32 bits whose operands are numbers is
  // computed as a number and converted.
  big(e: I.Expr): B {
    const w = e.w;
    if (this.hoistable(e) && !isNumber(w)) return this.fixedBig(e);
    if (this.isShared(e) && !isNumber(w)) return this.once(e, () => this.big(e), 0n);
    if (isNumber(w) && narrow(e)) {
      const x = this.num(e);
      return () => BigInt(x());
    }
    const mask = maskOf(w);
    switch (e.k) {
      case 'const': {
        const v = e.v;
        return () => v;
      }
      case 'reg': {
        const RB = this.RB;
        const k = this.regHome[e.slot].i;
        return () => RB[k];
      }
      case 'sig': {
        const SB = this.SB;
        const k = this.sigHome[e.slot].i;
        return () => SB[k];
      }
      case 'local': {
        const lb = this.f.lb;
        const k = this.f.homes[e.slot].i;
        return () => lb[k];
      }
      case 'mem':
      case 'table': {
        const c = (e.k === 'mem' ? this.read[e.slot] : this.T[e.table]) as bigint[];
        const size = BigInt(c.length);
        const i = this.big(e.index);
        return () => { const k = i(); return k < size ? c[Number(k)] : 0n; };
      }
      case 'slice': {
        const x = this.big(e.e);
        const lo = BigInt(e.lo);
        return () => (x() >> lo) & mask;
      }
      case 'not': {
        const x = this.big(e.e);
        return () => ~x() & mask;
      }
      case 'neg': {
        const x = this.big(e.e);
        return () => -x() & mask;
      }
      case 'zext':
        return this.big(e.e);
      case 'sext': {
        const x = this.big(e.e);
        const sign = 1n << BigInt(e.e.w - 1);
        const ext = mask ^ maskOf(e.e.w);
        return () => { const v = x(); return v & sign ? v | ext : v; };
      }
      case 'cat': {
        const parts = e.parts.map((p) => ({ x: this.big(p), w: BigInt(p.w) }));
        return () => {
          let v = 0n;
          for (const p of parts) v = (v << p.w) | p.x();
          return v;
        };
      }
      case 'mux': {
        const c = this.test(e.c);
        const t = this.big(e.t);
        const g = this.big(e.f);
        return () => (c() ? t() : g());
      }
      case 'call': {
        const callee = this.fnFrames[e.fn];
        const call = this.call(callee, this.d.fns[e.fn], e.args, this.fnRun(e.fn));
        const ret = callee.ret!;
        const k = ret.i;
        if (ret.num) {
          const ln = callee.ln;
          return () => { call(); return BigInt(ln[k]); };
        }
        const lb = callee.lb;
        return () => { call(); return lb[k]; };
      }
      case 'bin':
        return bigBinary(e.op, this.big(e.l), this.big(e.r), e.l.w, mask);
    }
  }
}

// Whether `num` computes e without going through bigints: e and the operands it reads as numbers are at most 32
// bits wide.
function narrow(e: I.Expr): boolean {
  switch (e.k) {
    case 'zext': case 'sext': return isNumber(e.e.w);
    case 'bin': return isNumber(e.l.w);
    case 'call': return true;
    default: return true;
  }
}

function bigBinary(op: I.BinOp, l: B, r: B, ow: number, mask: bigint): B {
  const bw = BigInt(ow); // operand width
  switch (op) {
    case 'add': return () => (l() + r()) & mask;
    case 'sub': return () => (l() - r()) & mask;
    case 'mul': return () => (l() * r()) & mask;
    case 'divu': return () => { const a = l(); const b = r(); return b === 0n ? mask : a / b; };
    case 'remu': return () => { const a = l(); const b = r(); return b === 0n ? a : a % b; };
    case 'and': return () => l() & r();
    case 'or': return () => l() | r();
    case 'xor': return () => l() ^ r();
    case 'shl': return () => { const a = l(); const b = r(); return b >= bw ? 0n : (a << b) & mask; };
    case 'shr': return () => { const a = l(); const b = r(); return b >= bw ? 0n : a >> b; };
    case 'sar': return () => { const a = toSigned(l(), ow); const b = r(); return (a >> (b >= bw ? bw : b)) & mask; };
    case 'eq': return () => (l() === r() ? 1n : 0n);
    case 'ne': return () => (l() !== r() ? 1n : 0n);
    case 'ltu': return () => (l() < r() ? 1n : 0n);
    case 'leu': return () => (l() <= r() ? 1n : 0n);
    case 'lts': return () => (toSigned(l(), ow) < toSigned(r(), ow) ? 1n : 0n);
    case 'les': return () => (toSigned(l(), ow) <= toSigned(r(), ow) ? 1n : 0n);
  }
}

function slotOf(list: { path: string }[], path: string, what: string): number {
  const i = list.findIndex((x) => x.path === path);
  if (i < 0) throw new Error(`no ${what} "${path}"`);
  return i;
}

// An executor that runs the closures of a Design.
export type Saw = (slot: number, index: number) => void;

export class ClosureMachine implements Executor {
  readonly design: I.Design;
  readonly settle: () => void;
  readonly clock: () => void;
  private readonly b: Builder;
  private stale = true; // a memory was written from outside: the fixed values need computing
  private dirty = true; // a register or signal was written from outside: every signal needs computing

  // `saw` is told of each element of a memory that the machine reads, as it reads it.
  constructor(design: I.Design, saw?: Saw) {
    this.design = design;
    const b = new Builder(design, saw);
    this.b = b;
    const { signals, updates } = b.needed();
    const count = signals.length;
    const refresh = b.refresher();
    const EP = b.EP;
    const D = b.D;
    this.settle = () => {
      if (this.stale) {
        this.stale = false;
        this.dirty = true;
        refresh();
      }
      if (this.dirty) {
        this.dirty = false;
        D.fill(1);
      }
      EP[0]++;
      for (let i = 0; i < count; i++) {
        const t = signals[i];
        if (D[t] === 1) {
          D[t] = 0;
          updates[i]();
        }
      }
    };
    this.clock = sequence(design.ticks.map((t) => b.tickBody(t)));
    design.regs.forEach((r, i) => this.setRegValue(i, r.init));
    design.mems.forEach((m, i) => { if (m.init !== null) design.tables[m.init].values.forEach((v, k) => this.setMemValue(i, k, v)); });
  }

  step(): void {
    this.settle();
    this.clock();
  }

  run(ticks: number, watch: readonly number[], visit: (n: number) => boolean): number {
    const { settle, clock } = this;
    const S = this.b.S;
    const SB = this.b.SB;
    const homes = watch.map((s) => this.b.sigHome[s]);
    const nums = homes.filter((h) => h.num).map((h) => h.i);
    const bigs = homes.filter((h) => !h.num).map((h) => h.i);
    let n = 0;
    for (; n < ticks; n++) {
      settle();
      let hit = false;
      for (let k = 0; k < nums.length; k++) if (S[nums[k]] === 1) { hit = true; break; }
      if (!hit) for (let k = 0; k < bigs.length; k++) if (SB[bigs[k]] === 1n) { hit = true; break; }
      if (hit && visit(n)) {
        clock();
        return n + 1;
      }
      clock();
    }
    return n;
  }

  regValue(slot: number): bigint {
    const h = this.b.regHome[slot];
    return h.num ? BigInt(this.b.R[h.i]) : this.b.RB[h.i];
  }

  setRegValue(slot: number, value: bigint): void {
    const h = this.b.regHome[slot];
    if (h.num) this.b.R[h.i] = Number(value);
    else this.b.RB[h.i] = value;
    this.dirty = true;
  }

  memValue(slot: number, index: number): bigint {
    return BigInt(this.b.M[slot][index]);
  }

  setMemValue(slot: number, index: number, value: bigint): void {
    const c = this.b.M[slot];
    if (Array.isArray(c)) c[index] = value;
    else c[index] = Number(value);
    this.stale = true;
  }

  copyMemory(slot: number, into: Uint32Array, at = 0): void {
    const c = this.b.M[slot];
    if (Array.isArray(c)) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    into.set(c.subarray(at, Math.min(c.length, at + into.length)));
  }

  heldMemory(slot: number): Uint8Array | Uint16Array | Uint32Array | null {
    const c = this.b.M[slot];
    return Array.isArray(c) ? null : c;
  }

  writeMemory(slot: number, from: Uint32Array, at = 0): void {
    const c = this.b.M[slot];
    if (Array.isArray(c)) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    c.set(from.length > c.length - at ? from.subarray(0, Math.max(0, c.length - at)) : from, at);
    this.stale = true;
  }

  signalValue(slot: number): bigint {
    const h = this.b.sigHome[slot];
    return h.num ? BigInt(this.b.S[h.i]) : this.b.SB[h.i];
  }

  signalNumber(slot: number): number {
    const h = this.b.sigHome[slot];
    return h.num ? this.b.S[h.i] : Number(this.b.SB[h.i]);
  }

  setSignalValue(slot: number, value: bigint): void {
    const h = this.b.sigHome[slot];
    if (h.num) this.b.S[h.i] = Number(value);
    else this.b.SB[h.i] = value;
    this.dirty = true;
  }

  regSlot(path: string): number {
    return slotOf(this.design.regs, path, 'register');
  }

  memSlot(path: string): number {
    return slotOf(this.design.mems, path, 'memory');
  }

  signalSlot(path: string): number {
    return slotOf(this.design.signals, path, 'signal');
  }

  reg(path: string): bigint {
    return this.regValue(this.regSlot(path));
  }

  setReg(path: string, value: bigint): void {
    const i = this.regSlot(path);
    checkFits(value, this.design.regs[i].width, path);
    this.setRegValue(i, value);
  }

  signal(path: string): bigint {
    return this.signalValue(this.signalSlot(path));
  }

  setInput(path: string, value: bigint): void {
    const i = this.signalSlot(path);
    if (this.design.signals[i].role !== 'input') throw new Error(`"${path}" is not an input of the root`);
    checkFits(value, this.design.signals[i].width, path);
    this.setSignalValue(i, value);
  }
}

function sequence(fs: (() => unknown)[]): () => void {
  const n = fs.length;
  return () => {
    for (let i = 0; i < n; i++) fs[i]();
  };
}

// The tier of closure trees.
export const closures: Tier = (design) => new ClosureMachine(design);
export const closuresSeen = (saw: Saw): Tier => (design) => new ClosureMachine(design, saw);
