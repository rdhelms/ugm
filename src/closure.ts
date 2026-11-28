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
import { Analysis, fnWidth, forChildren, isLeaf } from './analysis.ts';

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
  readonly T: Cells[];
  private readonly fnFrames: Frame[];
  private readonly procFrames: Frame[];
  private readonly fnRuns: (X | null)[];
  private readonly procRuns: (X | null)[];
  private f: Frame; // the frame of the routine being built
  readonly a: Analysis;
  // Fixed values (analysis.ts): each is computed by `refresh` into an element of FN or FB, and read from there.
  private readonly FN: number[] = [];
  private readonly FB: bigint[] = [];
  private readonly fixedSlots = new Map<string, () => void>(); // by key: the closure that computes one
  private raw = false; // while building the closure of a fixed value itself, or of a pure fn
  // Lazy signals (analysis.ts): a signal is computed in a settle when first read, in the settle whose number is in
  // EP; ST holds the number of the settle that last computed each signal.
  readonly EP = new Float64Array(1);
  private readonly ST: Float64Array;
  private readonly getters: ((() => number) | (() => bigint) | null)[];
  private readonly lazy: boolean[]; // the lazy signals (analysis.ts) that are computed when first read

  constructor(d: I.Design) {
    this.d = d;
    this.a = new Analysis(d);
    const r = homes(d.regs.map((x) => x.width));
    const s = homes(d.signals.map((x) => x.width));
    this.regHome = r.homes;
    // A signal that always has another signal's value is read from that signal's place.
    this.sigHome = s.homes.map((_, k) => s.homes[this.a.target[k]]);
    this.ST = new Float64Array(d.signals.length).fill(-1);
    this.getters = d.signals.map(() => null);
    // The expressions that more than one place in the comb block reads (through "let" bindings).
    const counts = new Map<I.Expr, number>();
    const count = (e: I.Expr): void => {
      const n = counts.get(e) ?? 0;
      counts.set(e, n + 1);
      if (n === 0) forChildren(e, count);
    };
    for (const c of d.comb) count(c.value);
    this.shared = new Set([...counts].filter(([e, n]) => n > 1 && !isLeaf(e)).map(([e]) => e));
    // A lazy signal that a signal computed in every settle always reads (not only in one branch of a choice) is
    // computed in every settle too, in comb order, without the check of whether it has been.
    this.lazy = [...this.a.lazy];
    const value = new Map(d.comb.map((c) => [c.signal, c.value]));
    const always = (e: I.Expr): void => {
      switch (e.k) {
        case 'sig': {
          const t = this.a.target[e.slot];
          if (this.lazy[t]) {
            this.lazy[t] = false;
            always(value.get(t)!);
          }
          return;
        }
        case 'mux': always(e.c); return;
        case 'bin': always(e.l); if (e.op !== 'and' && e.op !== 'or') always(e.r); return;
        case 'call': e.args.forEach(always); return;
        default: forChildren(e, always);
      }
    };
    for (const c of d.comb) if (this.a.target[c.signal] === c.signal && !this.a.fixedSig[c.signal] && !this.lazy[c.signal]) always(c.value);
    this.R = new Float64Array(r.n);
    this.RB = new Array<bigint>(r.b).fill(0n);
    this.S = new Float64Array(s.n);
    this.SB = new Array<bigint>(s.b).fill(0n);
    this.M = d.mems.map((m) => cells(m.width, m.size));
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

  private fixedNum(e: I.Expr): N {
    const key = this.a.key(e);
    const FN = this.FN;
    let k = FN.length;
    if (!this.fixedSlots.has(key)) {
      FN.push(0);
      const v = this.built(() => this.num(e));
      this.fixedSlots.set(key, () => { FN[k] = v(); });
      this.fixedIndex.set(key, k);
    } else k = this.fixedIndex.get(key)!;
    return () => FN[k];
  }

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
    const resets = this.memoResets;
    return () => {
      for (const f of resets) f();
      for (const f of signals) f();
      for (const f of this.fixedSlots.values()) f();
    };
  }

  // A read of a lazy signal: it computes the signal once per settle.
  private getter(t: number): (() => number) | (() => bigint) {
    const known = this.getters[t];
    if (known) return known;
    const c = this.d.comb.find((x) => x.signal === t)!;
    const h = this.sigHome[t];
    const k = h.i;
    const EP = this.EP;
    const ST = this.ST;
    let g: (() => number) | (() => bigint);
    if (h.num) {
      const S = this.S;
      const v = this.num(c.value);
      g = () => {
        const e = EP[0];
        if (ST[t] !== e) {
          ST[t] = e;
          S[k] = v();
        }
        return S[k];
      };
    } else {
      const SB = this.SB;
      const v = this.big(c.value);
      g = () => {
        const e = EP[0];
        if (ST[t] !== e) {
          ST[t] = e;
          SB[k] = v();
        }
        return SB[k];
      };
    }
    this.getters[t] = g;
    return g;
  }

  // The comb assignments a settle computes in order: those of signals that are neither aliases, fixed, nor lazy.
  needed(): (() => void)[] {
    return this.d.comb.filter((c) => this.a.target[c.signal] === c.signal && !this.a.fixedSig[c.signal] && !this.lazy[c.signal]).map((c) => this.comb(c));
  }

  // The lazy signals, each computed if it has not been in this settle.
  rest(): (() => unknown)[] {
    return this.d.comb.filter((c) => this.a.target[c.signal] === c.signal && this.lazy[c.signal]).map((c) => this.getter(c.signal));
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

  tickBody(t: I.TickBody): () => void {
    const f = frame(t.locals, null);
    const body = this.within(f, () => this.block(t.body));
    const { ln, lb } = f;
    const clear = lb.length > 0;
    if (ln.length === 0 && !clear) return body;
    const n = ln.length;
    return () => {
      for (let i = 0; i < n; i++) ln[i] = 0;
      if (clear) lb.fill(0n);
      body();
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
        const c = this.test(s.cond);
        const t = this.block(s.then);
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
        const call = this.call(this.procFrames[s.proc], s.args, this.procRun(s.proc));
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

  // A call: every argument is evaluated, then the callee's parameters are written and its other locals set to 0.
  private call(callee: Frame, args: I.Expr[], run: X): () => void {
    const { ln, lb } = callee;
    const n = args.length;
    const homesOf = callee.homes.slice(0, n);
    const nums = homesOf.map((h) => h.num);
    // The locals after the parameters, by array.
    const firstN = homesOf.filter((h) => h.num).length;
    const firstB = n - firstN;
    const clearN = firstN < ln.length;
    const clearB = firstB < lb.length;
    const reset = (): void => {
      if (clearN) for (let i = firstN; i < ln.length; i++) ln[i] = 0;
      if (clearB) lb.fill(0n, firstB);
    };
    if (n === 0) return () => { reset(); run(); };
    if (nums.every((x) => x)) {
      const a = args.map((x) => this.num(x));
      const at = homesOf.map((h) => h.i);
      if (n === 1) {
        const [a0] = a;
        const [k0] = at;
        return () => { const v0 = a0(); reset(); ln[k0] = v0; run(); };
      }
      if (n === 2) {
        const [a0, a1] = a;
        const [k0, k1] = at;
        return () => { const v0 = a0(); const v1 = a1(); reset(); ln[k0] = v0; ln[k1] = v1; run(); };
      }
      if (n === 3) {
        const [a0, a1, a2] = a;
        const [k0, k1, k2] = at;
        return () => { const v0 = a0(); const v1 = a1(); const v2 = a2(); reset(); ln[k0] = v0; ln[k1] = v1; ln[k2] = v2; run(); };
      }
    }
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
            c[k] = whole ? x : (c[k] & keep) | (x << lo);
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
          c[k] = (c[k] & ~field) | (x << blo);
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
      const keep = numMask(pw) ^ (numMask(s.w) * 2 ** lo);
      if (pw === 32) return () => { a[k] = ((a[k] & keep) | (v() << lo)) >>> 0; return false; };
      return () => { a[k] = (a[k] & keep) | (v() << lo); return false; };
    }
    const a = p.k === 'reg' ? this.RB : this.f.lb;
    const v = this.big(s.value);
    if (whole) return () => { a[k] = v(); return false; };
    const field = maskOf(s.w) << BigInt(lo);
    const blo = BigInt(lo);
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
  // A. Not a constant, a lazy signal, or a fixed value.
  private leaf(e: I.Expr): { A: Float64Array; i: number } | null {
    if (!isNumber(e.w)) return null;
    switch (e.k) {
      case 'reg': return { A: this.R, i: this.regHome[e.slot].i };
      case 'local': return { A: this.f.ln, i: this.f.homes[e.slot].i };
      case 'sig': {
        const t = this.a.target[e.slot];
        if (this.lazy[t] && !this.raw) return null;
        return { A: this.S, i: this.sigHome[e.slot].i };
      }
      default: return null;
    }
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
      const c = (e.k === 'mem' ? this.M[e.slot] : this.T[e.table]) as Uint8Array | Uint16Array | Uint32Array;
      const size = c.length;
      if (2 ** e.index.w <= size) return () => c[A[i]];
      return () => { const k = A[i]; return k < size ? c[k] : 0; };
    }
    if (e.k !== 'bin' || !isNumber(e.l.w)) return null;
    const x = this.leaf(e.l);
    if (!x) return null;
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
    if (!y) return null;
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

  // A test of a leaf against a constant or another leaf, or of one bit of a leaf, as one closure.
  private fusedTest(e: I.Expr): T | null {
    if (e.k === 'slice' && e.w === 1) {
      const x = this.leaf(e.e);
      if (!x) return null;
      const { A, i } = x;
      const bit = 2 ** e.lo;
      return () => (A[i] & bit) !== 0;
    }
    if (e.k !== 'bin' || !isNumber(e.l.w)) return null;
    const op = e.op;
    if (op !== 'eq' && op !== 'ne' && op !== 'ltu' && op !== 'leu') return null;
    const x = this.leaf(e.l);
    if (!x) return null;
    const { A, i } = x;
    if (e.r.k === 'const') {
      const c = Number(e.r.v);
      switch (op) {
        case 'eq': return () => A[i] === c;
        case 'ne': return () => A[i] !== c;
        case 'ltu': return () => A[i] < c;
        case 'leu': return () => A[i] <= c;
      }
    }
    const y = this.leaf(e.r);
    if (!y) return null;
    const B = y.A;
    const j = y.i;
    switch (op) {
      case 'eq': return () => A[i] === B[j];
      case 'ne': return () => A[i] !== B[j];
      case 'ltu': return () => A[i] < B[j];
      case 'leu': return () => A[i] <= B[j];
    }
  }

  // ----- memoized expressions ----------------------------------------------------------------------------------
  //
  // An expression whose value depends only on a few number leaves (registers, signals, locals), constants, tables,
  // and memories that the machine does not write, is a function of those leaves until the host writes a memory.
  // Its closure keeps the leaves' values from its last evaluation and its value then, and evaluates the expression
  // again only when a leaf has changed. Each memory written from outside forgets every kept value (see refresh).

  private readonly memoResets: (() => void)[] = [];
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
  private memoOff: I.Expr | null = null; // the expression whose own closure is being built inside its memo
  private readonly fnDeps: ({ leaves: Set<string>; size: number } | null)[] = [];

  // The registers and signals a fn reads, and how many nodes its body has; null when it reads a memory that the
  // machine writes, or a value wider than 32 bits.
  private fnDep(i: number): { leaves: Set<string>; size: number } | null {
    if (i in this.fnDeps) return this.fnDeps[i];
    const leaves = new Set<string>();
    let size = 0;
    let ok = true;
    const ex = (e: I.Expr): void => {
      const d = this.deps(e, false);
      if (!d) ok = false;
      else {
        size += d.size;
        for (const x of d.leaves) leaves.add(x);
      }
    };
    const body = (b: I.Stmt[]): void => {
      for (const st of b) {
        size++;
        switch (st.k) {
          case 'set': ex(st.value); if (st.place.k === 'mem') ok = false; break;
          case 'if': ex(st.cond); body(st.then); body(st.else); break;
          case 'match': ex(st.subject); st.arms.forEach((a) => body(a.body)); break;
          case 'for': body(st.body); break;
          case 'proc': ok = false; break;
          case 'return': if (st.value) ex(st.value); break;
        }
      }
    };
    body(this.d.fns[i].body);
    const r = ok ? { leaves, size } : null;
    this.fnDeps[i] = r;
    return r;
  }

  // The leaves e reads ("r3", "s7", "l2"; with locals only when `locals`) and its number of nodes, or null.
  private deps(e: I.Expr, locals: boolean): { leaves: Set<string>; size: number } | null {
    const leaves = new Set<string>();
    let size = 0;
    let ok = true;
    const visit = (x: I.Expr): void => {
      if (!ok) return;
      size++;
      switch (x.k) {
        case 'reg': if (!isNumber(x.w)) ok = false; else leaves.add(`r${x.slot}`); return;
        case 'sig': if (!isNumber(x.w)) ok = false; else leaves.add(`s${this.a.target[x.slot]}`); return;
        case 'local': if (!isNumber(x.w)) ok = false; else if (locals) leaves.add(`l${x.slot}`); return;
        case 'mem': if (!this.a.readOnly[x.slot]) { ok = false; return; } break;
        case 'call': {
          const f = this.fnDep(x.fn);
          if (!f) { ok = false; return; }
          size += f.size;
          for (const l of f.leaves) leaves.add(l);
          break;
        }
        default: break;
      }
      forChildren(x, visit);
    };
    visit(e);
    return ok ? { leaves, size } : null;
  }

  // The memoized closure of e, when e is worth it.
  private memo(e: I.Expr): N | null {
    if (this.raw || this.memoOff === e || isLeaf(e) || !isNumber(e.w)) return null;
    const d = this.deps(e, true);
    if (!d || d.leaves.size === 0 || d.leaves.size > 4) return null;
    const exprs = [...d.leaves].map((l): I.Expr => {
      const k = Number(l.slice(1));
      return l[0] === 'r' ? { k: 'reg', w: 1, slot: k } : l[0] === 's' ? { k: 'sig', w: 1, slot: k } : { k: 'local', w: 1, slot: k };
    });
    const places = exprs.map((x) => this.leaf(x));
    // Leaves read from their places cost a comparison each; leaves read through closures (lazy signals) a call.
    const direct = places.every((p) => p !== null) && places.length <= 3;
    if (d.size < (direct ? 2 + places.length : 4 + 2 * places.length)) return null;
    const outer = this.memoOff;
    this.memoOff = e;
    let body: N;
    try {
      body = this.num(e);
    } finally {
      this.memoOff = outer;
    }
    let v = 0;
    if (direct) {
      const [p, q, r] = places as { A: Float64Array; i: number }[];
      let ka = NaN;
      let kb = NaN;
      let kc = NaN;
      this.memoResets.push(() => { ka = NaN; });
      if (places.length === 1) {
        const { A, i } = p;
        return () => {
          const x = A[i];
          if (x !== ka) {
            ka = x;
            v = body();
          }
          return v;
        };
      }
      if (places.length === 2) {
        const { A, i } = p;
        const B = q.A;
        const j = q.i;
        return () => {
          const x = A[i];
          const y = B[j];
          if (x !== ka || y !== kb) {
            ka = x;
            kb = y;
            v = body();
          }
          return v;
        };
      }
      const { A, i } = p;
      const B = q.A;
      const j = q.i;
      const C = r.A;
      const k = r.i;
      return () => {
        const x = A[i];
        const y = B[j];
        const z = C[k];
        if (x !== ka || y !== kb || z !== kc) {
          ka = x;
          kb = y;
          kc = z;
          v = body();
        }
        return v;
      };
    }
    const leafs = exprs.map((x) => this.num(x));
    if (leafs.length === 1) {
      const [a] = leafs;
      let ka = NaN;
      this.memoResets.push(() => { ka = NaN; });
      return () => {
        const x = a();
        if (x !== ka) {
          ka = x;
          v = body();
        }
        return v;
      };
    }
    if (leafs.length === 2) {
      const [a, b] = leafs;
      let ka = NaN;
      let kb = NaN;
      this.memoResets.push(() => { ka = NaN; });
      return () => {
        const x = a();
        const y = b();
        if (x !== ka || y !== kb) {
          ka = x;
          kb = y;
          v = body();
        }
        return v;
      };
    }
    const n = leafs.length;
    const keys = new Float64Array(n).fill(NaN);
    this.memoResets.push(() => { keys[0] = NaN; });
    return () => {
      let same = true;
      for (let j = 0; j < n; j++) {
        const x = leafs[j]();
        if (x !== keys[j]) {
          keys[j] = x;
          same = false;
        }
      }
      if (!same) v = body();
      return v;
    };
  }

  num(e: I.Expr): N {
    if (this.hoistable(e)) return this.fixedNum(e);
    if (this.isShared(e)) return this.once(e, () => this.num(e), 0);
    const memo = this.memo(e);
    if (memo) return memo;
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
        const t = this.a.target[e.slot];
        if (this.lazy[t] && !this.raw) return this.getter(t) as N;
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
        const c = (e.k === 'mem' ? this.M[e.slot] : this.T[e.table]) as Uint8Array | Uint16Array | Uint32Array;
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
        let shift = w;
        const parts = e.parts.map((p) => {
          shift -= p.w;
          return { x: this.num(p), shift };
        });
        if (parts.length === 2) {
          const [a, b] = parts;
          const ax = a.x;
          const bx = b.x;
          const as = a.shift;
          const bs = b.shift;
          if (w === 32) return () => ((ax() << as) | (bx() << bs)) >>> 0;
          if (bs === 0) return () => (ax() << as) | bx();
          return () => (ax() << as) | (bx() << bs);
        }
        const n = parts.length;
        const xs = parts.map((p) => p.x);
        const ss = parts.map((p) => p.shift);
        return () => {
          let v = 0;
          for (let i = 0; i < n; i++) v |= xs[i]() << ss[i];
          return v >>> 0;
        };
      }
      case 'mux': {
        const c = this.test(e.c);
        const t = this.num(e.t);
        const g = this.num(e.f);
        return () => (c() ? t() : g());
      }
      case 'call': {
        const callee = this.fnFrames[e.fn];
        const call = this.call(callee, e.args, this.fnRun(e.fn));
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
        const t = this.a.target[e.slot];
        if (this.lazy[t] && !this.raw) return this.getter(t) as B;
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
        const c = (e.k === 'mem' ? this.M[e.slot] : this.T[e.table]) as bigint[];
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
        const call = this.call(callee, e.args, this.fnRun(e.fn));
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
export class ClosureMachine implements Executor {
  readonly design: I.Design;
  readonly settle: () => void;
  readonly clock: () => void;
  private readonly settleNeeded: () => void; // computes every signal but the lazy ones
  private readonly settleRest: () => void; // computes the lazy signals not yet computed in this settle
  private readonly b: Builder;
  private readonly hostWatch: Set<number>;
  private stale = true; // a memory was written from outside: the fixed values need computing

  constructor(design: I.Design) {
    this.design = design;
    const b = new Builder(design);
    this.b = b;
    const needed = sequence(b.needed());
    const rest = sequence(b.rest());
    const refresh = b.refresher();
    const EP = b.EP;
    this.settleNeeded = () => {
      if (this.stale) {
        this.stale = false;
        refresh();
      }
      EP[0]++;
      needed();
    };
    this.settleRest = rest;
    this.settle = () => {
      this.settleNeeded();
      rest();
    };
    this.clock = sequence(design.ticks.map((t) => b.tickBody(t)));
    this.hostWatch = new Set(b.a.hostWatch);
    design.regs.forEach((r, i) => this.setRegValue(i, r.init));
    design.mems.forEach((m, i) => { if (m.init !== null) design.tables[m.init].values.forEach((v, k) => this.setMemValue(i, k, v)); });
  }

  step(): void {
    this.settle();
    this.clock();
  }

  // In every tick but the last, a run computes the lazy signals only where something reads them, unless it watches
  // signals other than the host's frame and strobe signals (which no signal is lazy). Before it calls visit, and in
  // the last tick, every signal is computed, so every signal value that anything outside can see is complete.
  run(ticks: number, watch: readonly number[], visit: (n: number) => boolean): number {
    const { settle, settleNeeded, settleRest, clock } = this;
    const host = watch.every((s) => this.hostWatch.has(s));
    const S = this.b.S;
    const SB = this.b.SB;
    const homes = watch.map((s) => this.b.sigHome[s]);
    const nums = homes.filter((h) => h.num).map((h) => h.i);
    const bigs = homes.filter((h) => !h.num).map((h) => h.i);
    let n = 0;
    for (; n < ticks; n++) {
      if (n === ticks - 1 || !host) settle();
      else settleNeeded();
      let hit = false;
      for (let k = 0; k < nums.length; k++) if (S[nums[k]] === 1) { hit = true; break; }
      if (!hit) for (let k = 0; k < bigs.length; k++) if (SB[bigs[k]] === 1n) { hit = true; break; }
      if (hit) {
        settleRest();
        if (visit(n)) {
          clock();
          return n + 1;
        }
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

  copyMemory(slot: number, into: Uint32Array): void {
    const c = this.b.M[slot];
    if (Array.isArray(c)) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    into.set(c);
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
