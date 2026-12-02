// What the fast tiers (compile.ts, closure.ts) learn about a Design before they run it, to skip work whose result
// the reference interpreter would not change. Every fact here follows from the Design alone, by the same rules for
// every Design; none is about any particular machine.
//   - Aliases: a signal that the comb block sets to another signal, or to an expression that an earlier comb
//     assignment computes from the same values, always has that signal's value. (Not so for a register: registers
//     change while tick bodies run; signals do not.)
//   - Fixed values: a value that depends only on constants, tables, and memories that no tick body or procedure
//     writes (such as content that the host loads) cannot change while the machine runs. It needs computing only
//     after the host writes a memory.
//   - Lazy signals: a comb signal that only comb assignments read (no tick body, no procedure or fn that one calls,
//     and not the host while it runs the machine) need be computed in a settle only when a comb assignment reads it.

import type * as I from './ir.ts';

export function isLeaf(e: I.Expr): boolean {
  return e.k === 'const' || e.k === 'reg' || e.k === 'sig' || e.k === 'local';
}

export function forChildren(e: I.Expr, f: (e: I.Expr) => void): void {
  switch (e.k) {
    case 'const': case 'reg': case 'sig': case 'local': return;
    case 'mem': case 'table': f(e.index); return;
    case 'slice': case 'not': case 'neg': case 'zext': case 'sext': f(e.e); return;
    case 'bin': f(e.l); f(e.r); return;
    case 'mux': f(e.c); f(e.t); f(e.f); return;
    case 'cat': e.parts.forEach(f); return;
    case 'call': e.args.forEach(f); return;
  }
}

// The result width of a fn, from its return statements (elaboration guarantees that a fn returns).
export function fnWidth(r: I.Routine): number {
  let w = 1;
  const visit = (body: I.Stmt[]): void => {
    for (const s of body) {
      if (s.k === 'return' && s.value) w = s.value.w;
      else if (s.k === 'if') { visit(s.then); visit(s.else); }
      else if (s.k === 'match') for (const a of s.arms) visit(a.body);
      else if (s.k === 'for') visit(s.body);
    }
  };
  visit(r.body);
  return w;
}

export class Analysis {
  readonly d: I.Design;
  // For each signal: the comb assignment's constant, when the comb block sets it to a constant; otherwise null.
  readonly constant: (bigint | null)[];
  // For each signal: the signal whose value it always has (itself, when it is no alias).
  readonly target: number[];
  readonly hostWatch: number[]; // the frame and strobe signals of the host interface
  readonly readOnly: boolean[]; // memories that no tick body or procedure writes
  readonly pure: boolean[]; // fns that read only their locals, constants, tables, and read-only memories
  readonly fixedSig: boolean[]; // signals whose value is a fixed value
  readonly lazy: boolean[]; // signals computed when first read in a settle
  private readonly fixedExpr = new Map<I.Expr, boolean>();

  constructor(d: I.Design) {
    this.d = d;
    this.constant = d.signals.map(() => null);
    this.target = d.signals.map((_, i) => i);
    const computed = new Map<string, number>();
    for (const c of d.comb) {
      const k = c.signal;
      if (c.value.k === 'const') {
        this.constant[k] = c.value.v;
        continue;
      }
      const j = c.value.k === 'sig' ? c.value.slot : computed.get(this.key(c.value));
      if (j !== undefined) {
        this.constant[k] = this.constant[j];
        this.target[k] = this.target[j];
      } else {
        computed.set(this.key(c.value), k);
      }
    }
    this.hostWatch = [...new Set([...d.host.video.map((v) => v.frame), ...d.host.audio.map((a) => a.strobe)])];
    this.readOnly = d.mems.map(() => true);
    const writes = (body: I.Stmt[]): void => {
      for (const st of body) {
        if (st.k === 'set' && st.place.k === 'mem') this.readOnly[st.place.slot] = false;
        else if (st.k === 'if') { writes(st.then); writes(st.else); }
        else if (st.k === 'match') st.arms.forEach((a) => writes(a.body));
        else if (st.k === 'for') writes(st.body);
      }
    };
    [...d.procs, ...d.ticks].forEach((r) => writes(r.body));
    // A fn is pure until a read of state or signals, or a call of an impure fn, is found in it.
    this.pure = d.fns.map(() => true);
    for (let changed = true; changed;) {
      changed = false;
      d.fns.forEach((f, i) => {
        if (this.pure[i] && !this.pureBody(f.body)) {
          this.pure[i] = false;
          changed = true;
        }
      });
    }
    this.fixedSig = d.signals.map(() => false);
    for (const c of d.comb) this.fixedSig[c.signal] = this.fixed(c.value);
    // The signals that code running in the clock phase reads, and those the host watches while it runs.
    const clockReads = d.signals.map(() => false);
    const fnsSeen = new Set<number>();
    const procsSeen = new Set<number>();
    const scanExpr = (e: I.Expr): void => {
      if (e.k === 'sig') clockReads[e.slot] = clockReads[this.target[e.slot]] = true;
      if (e.k === 'call' && !fnsSeen.has(e.fn)) {
        fnsSeen.add(e.fn);
        scanBody(d.fns[e.fn].body);
      }
      forChildren(e, scanExpr);
    };
    const scanBody = (body: I.Stmt[]): void => {
      for (const st of body) {
        switch (st.k) {
          case 'set': scanExpr(st.value); if (st.place.k === 'mem') scanExpr(st.place.index); break;
          case 'if': scanExpr(st.cond); scanBody(st.then); scanBody(st.else); break;
          case 'match': scanExpr(st.subject); st.arms.forEach((a) => scanBody(a.body)); break;
          case 'for': scanBody(st.body); break;
          case 'proc':
            st.args.forEach(scanExpr);
            if (!procsSeen.has(st.proc)) {
              procsSeen.add(st.proc);
              scanBody(d.procs[st.proc].body);
            }
            break;
          case 'return': if (st.value) scanExpr(st.value); break;
        }
      }
    };
    d.ticks.forEach((t) => scanBody(t.body));
    for (const w of this.hostWatch) clockReads[w] = clockReads[this.target[w]] = true;
    this.lazy = d.signals.map(() => false);
    for (const c of d.comb) {
      const k = c.signal;
      this.lazy[k] = this.ownValue(k) && !this.fixedSig[k] && !clockReads[k];
    }
    // A signal that the value of a comb signal computed in every settle reads whatever the values are (outside the
    // arms of a mux, the second operand of a condition's && or ||, and the fns that it calls) is computed in every
    // settle too, so it is not lazy: computing it in its place in comb order costs less than asking whether it has
    // been computed at each read.
    const always = (e: I.Expr, out: number[], test: boolean): void => {
      switch (e.k) {
        case 'sig': out.push(this.target[e.slot]); return;
        case 'mux': always(e.c, out, true); return;
        case 'call': e.args.forEach((x) => always(x, out, false)); return;
        case 'bin':
          if (test && e.w === 1 && (e.op === 'and' || e.op === 'or')) { always(e.l, out, true); return; }
          break;
        case 'not':
          if (test && e.w === 1) { always(e.e, out, true); return; }
          break;
      }
      forChildren(e, (x) => always(x, out, false));
    };
    const reads = new Map<number, number[]>();
    for (const c of d.comb) {
      const out: number[] = [];
      always(c.value, out, false);
      reads.set(c.signal, out);
    }
    for (let changed = true; changed;) {
      changed = false;
      for (const c of d.comb) {
        if (!this.ownValue(c.signal) || this.fixedSig[c.signal] || this.lazy[c.signal]) continue;
        for (const s of reads.get(c.signal)!) {
          if (this.lazy[s]) {
            this.lazy[s] = false;
            changed = true;
          }
        }
      }
    }
  }

  // Whether a comb signal is computed into a place of its own: it is neither an alias nor a constant.
  ownValue(k: number): boolean {
    return this.target[k] === k && this.constant[k] === null;
  }

  // A text that is the same for two expressions exactly when they are the same computation on the same values.
  key(e: I.Expr): string {
    let head: string;
    switch (e.k) {
      case 'const': return `${e.w}'${e.v}`;
      case 'sig': return `s${this.target[e.slot]}`;
      case 'reg': case 'local': return `${e.k[0]}${e.slot}`;
      case 'mem': head = `m${e.slot}`; break;
      case 'table': head = `t${e.table}`; break;
      case 'call': head = `f${e.fn}`; break;
      case 'bin': head = e.op; break;
      case 'slice': head = `slice${e.lo}`; break;
      default: head = e.k;
    }
    const parts: string[] = [];
    forChildren(e, (x) => parts.push(this.key(x)));
    return `${head}:${e.w}(${parts.join(',')})`;
  }

  private pureExpr(e: I.Expr): boolean {
    switch (e.k) {
      case 'reg': case 'sig': return false;
      case 'mem': return this.readOnly[e.slot] && this.pureExpr(e.index);
      case 'call': return this.pure[e.fn] && e.args.every((a) => this.pureExpr(a));
      default: {
        let ok = true;
        forChildren(e, (x) => { ok &&= this.pureExpr(x); });
        return ok;
      }
    }
  }

  private pureBody(body: I.Stmt[]): boolean {
    return body.every((st) => {
      switch (st.k) {
        case 'set': return st.place.k === 'local' && this.pureExpr(st.value);
        case 'if': return this.pureExpr(st.cond) && this.pureBody(st.then) && this.pureBody(st.else);
        case 'match': return this.pureExpr(st.subject) && st.arms.every((a) => this.pureBody(a.body));
        case 'for': return this.pureBody(st.body);
        case 'return': return st.value === null || this.pureExpr(st.value);
        case 'proc': return false;
      }
    });
  }

  // Whether the value of e cannot change while the machine runs: it reads no register, local, or signal other than
  // fixed signals, and no memory that the machine writes.
  fixed(e: I.Expr): boolean {
    let f = this.fixedExpr.get(e);
    if (f === undefined) {
      switch (e.k) {
        case 'reg': case 'local': f = false; break;
        case 'sig': f = this.fixedSig[e.slot]; break;
        case 'mem': f = this.readOnly[e.slot] && this.fixed(e.index); break;
        case 'call': f = this.pure[e.fn] && e.args.every((a) => this.fixed(a)); break;
        default: {
          let ok = true;
          forChildren(e, (x) => { ok &&= this.fixed(x); });
          f = ok;
        }
      }
      this.fixedExpr.set(e, f);
    }
    return f;
  }
}

// What a value computed in a settle can change with: the registers, memories and signals that its expression reads,
// where a read of a lazy signal stands for what that signal's own assignment reads, and a call of a fn for what its
// body reads (and so on through the lazy signals and fns that those read and call). A signal that is constant, or
// whose value is fixed, is left out: it changes only when the host writes. `stops` holds the subexpressions at which
// the caller asked the search to stop.
export type Sources = { regs: Set<number>; mems: Set<number>; sigs: Set<number>; stops: Set<I.Expr> };

export class SourceFinder {
  private readonly a: Analysis;
  private readonly value = new Map<number, I.Expr>();
  private readonly fnSources = new Map<number, Sources>();
  private readonly lazySources = new Map<number, Sources>();

  constructor(a: Analysis) {
    this.a = a;
    for (const c of a.d.comb) this.value.set(c.signal, c.value);
  }

  // The sources of e, not looking inside the subexpressions for which `stop` is true (other than e itself).
  of(e: I.Expr, stop: (e: I.Expr) => boolean = () => false): Sources {
    const out = SourceFinder.empty();
    this.expr(e, out, (x) => x !== e && stop(x));
    return out;
  }

  private static empty(): Sources {
    return { regs: new Set(), mems: new Set(), sigs: new Set(), stops: new Set() };
  }

  private static merge(into: Sources, from: Sources): void {
    from.regs.forEach((x) => into.regs.add(x));
    from.mems.forEach((x) => into.mems.add(x));
    from.sigs.forEach((x) => into.sigs.add(x));
  }

  private expr(e: I.Expr, out: Sources, stop: (e: I.Expr) => boolean): void {
    const a = this.a;
    if (stop(e)) {
      out.stops.add(e);
      return;
    }
    if (e.k === 'reg') out.regs.add(e.slot);
    else if (e.k === 'mem') out.mems.add(e.slot);
    else if (e.k === 'sig') {
      const t = a.target[e.slot];
      if (a.constant[t] === null && !a.fixedSig[t]) {
        if (a.lazy[t]) SourceFinder.merge(out, this.lazy(t));
        else out.sigs.add(t);
      }
    } else if (e.k === 'call') SourceFinder.merge(out, this.fn(e.fn));
    forChildren(e, (x) => this.expr(x, out, stop));
  }

  private body(b: I.Stmt[], out: Sources): void {
    const never = (): boolean => false;
    for (const st of b) {
      switch (st.k) {
        case 'set': this.expr(st.value, out, never); if (st.place.k === 'mem') this.expr(st.place.index, out, never); break;
        case 'if': this.expr(st.cond, out, never); this.body(st.then, out); this.body(st.else, out); break;
        case 'match': this.expr(st.subject, out, never); st.arms.forEach((arm) => this.body(arm.body, out)); break;
        case 'for': this.body(st.body, out); break;
        case 'proc': st.args.forEach((x) => this.expr(x, out, never)); break;
        case 'return': if (st.value) this.expr(st.value, out, never); break;
      }
    }
  }

  // A fn or lazy signal that reaches itself adds nothing more (its entry is in the map while it is being found).
  private fn(i: number): Sources {
    let s = this.fnSources.get(i);
    if (!s) {
      s = SourceFinder.empty();
      this.fnSources.set(i, s);
      this.body(this.a.d.fns[i].body, s);
    }
    return s;
  }

  private lazy(k: number): Sources {
    let s = this.lazySources.get(k);
    if (!s) {
      s = SourceFinder.empty();
      this.lazySources.set(k, s);
      this.expr(this.value.get(k)!, s, () => false);
    }
    return s;
  }
}

// The locals of a routine or tick body that it may read before it writes them, and so may read as the 0 that every
// local starts as: for each local, whether some path through the body reads it (or writes part of it) before any
// statement writes all of it. The first `assigned` locals (a routine's parameters) are written before the body runs.
export function readBeforeWritten(body: I.Stmt[], locals: number[], assigned = 0): boolean[] {
  const early = locals.map(() => false);
  const expr = (e: I.Expr, done: Set<number>): void => {
    if (e.k === 'local' && !done.has(e.slot)) early[e.slot] = true;
    forChildren(e, (x) => expr(x, done));
  };
  // The locals written on every path through b, given those written before it.
  const block = (b: I.Stmt[], before: Set<number>): Set<number> => {
    let done = new Set(before);
    for (const st of b) {
      switch (st.k) {
        case 'set':
          expr(st.value, done);
          if (st.place.k === 'mem') expr(st.place.index, done);
          if (st.place.k === 'local') {
            if (st.lo !== 0 || st.w !== locals[st.place.slot]) expr({ k: 'local', w: st.w, slot: st.place.slot }, done);
            done.add(st.place.slot);
          }
          break;
        case 'if': {
          expr(st.cond, done);
          const t = block(st.then, done);
          const f = block(st.else, done);
          done = new Set([...t].filter((x) => f.has(x)));
          break;
        }
        case 'match': {
          expr(st.subject, done);
          const arms = st.arms.map((a) => block(a.body, done));
          if (!st.arms.some((a) => a.patterns.some((p) => p.care === 0n))) arms.push(done);
          done = new Set([...arms[0]].filter((x) => arms.every((a) => a.has(x))));
          break;
        }
        case 'for':
          block(st.body, new Set([...done, st.local]));
          break;
        case 'proc':
          st.args.forEach((x) => expr(x, done));
          break;
        case 'return':
          if (st.value) expr(st.value, done);
          break;
      }
    }
    return done;
  };
  block(body, new Set(Array.from({ length: assigned }, (_, i) => i)));
  return early;
}

// A literal: the condition that a signal (or a register, with `reg`) has the value `value`.
export type Literal = { slot: number; value: bigint; reg?: true };
type Condition = Map<string, Literal>; // a conjunction of literals, by `${slot}=${value}` (`r${slot}=${value}`); empty: always

const lit1 = (slot: number, value: bigint): Condition => new Map([[`${slot}=${value}`, { slot, value }]]);
const litReg = (slot: number, value: bigint): Condition => new Map([[`r${slot}=${value}`, { slot, value, reg: true }]]);
const both = (a: Condition, b: Condition): Condition => (b.size === 0 ? a : a.size === 0 ? b : new Map([...a, ...b]));
const either = (a: Condition | undefined, b: Condition): Condition => (a === undefined ? b : new Map([...a].filter(([k]) => b.has(k))));
// A condition without its literals on the registers `written`.
const without = (c: Condition, written: ReadonlySet<number>): Condition => {
  if (written.size === 0 || ![...c.values()].some((l) => l.reg && written.has(l.slot))) return c;
  return new Map([...c].filter(([, l]) => !(l.reg && written.has(l.slot))));
};

// The guards of a Design's comb signals: for each signal that a settle computes eagerly (own value, not fixed, not
// lazy), the literals that hold in every tick in which anything reads its value (empty when nothing is known); null
// for every other signal. Everything that reads a signal is a tick body, a procedure or fn that one calls, the host
// (the frame and strobe signals), or another comb signal, which reads it only in the ticks in which its own value is
// read. A read inside `if c` happens only when c is not 0, inside `else` only when c is 0, inside a mux's arms only
// when its condition picks that arm, and after `if c { .. return }` (with no else) only when c is 0. So in a tick in
// which some literal of a signal's guard is false, nothing reads the signal, and a settle may leave it uncomputed.
// A literal is kept only on a value that is known before the guarded signal is computed: a host input, a fixed or
// constant signal, an unguarded eagerly computed signal earlier in comb order, or a register. A settle runs before
// the clock phase, so a register has in it the value that the clock phase starts with; a condition on a register
// gives a literal only where no statement that runs before the condition in the clock phase (in an earlier tick body,
// or earlier in the same one, or in the procedure's caller before the call) may have written that register.
export function guards(a: Analysis): (Literal[] | null)[] {
  const d = a.d;
  const n = d.signals.length;
  const order = new Array<number>(n).fill(-1); // the position in comb order of each signal's assignment
  d.comb.forEach((c, i) => { order[c.signal] = i; });
  const eager = d.signals.map((_, k) => order[k] >= 0 && a.ownValue(k) && !a.fixedSig[k] && !a.lazy[k]);
  const value = new Map<number, I.Expr>(); // the comb assignment of each signal
  for (const c of d.comb) value.set(c.signal, c.value);
  // The registers that a body may write, with the procedures it calls.
  const procWrites = new Map<number, Set<number>>();
  const writesOf = (body: I.Stmt[], out: Set<number>): Set<number> => {
    for (const st of body) {
      switch (st.k) {
        case 'set': if (st.place.k === 'reg') out.add(st.place.slot); break;
        case 'if': writesOf(st.then, out); writesOf(st.else, out); break;
        case 'match': st.arms.forEach((arm) => writesOf(arm.body, out)); break;
        case 'for': writesOf(st.body, out); break;
        case 'proc': {
          let w = procWrites.get(st.proc);
          if (!w) {
            w = new Set();
            procWrites.set(st.proc, w); // a procedure that calls itself adds nothing more
            writesOf(d.procs[st.proc].body, w);
          }
          w.forEach((r) => out.add(r));
          break;
        }
      }
    }
    return out;
  };
  const implied = new Map<string, Condition>();
  // The literals that a condition's being true (or false) implies. A signal's literal implies those of its comb
  // assignment's value: wherever the signal is read, it has that value. A register gives a literal only when it is
  // not in `written`, the registers that may have been written before the condition is evaluated.
  const literals = (e: I.Expr, truth: number, written: ReadonlySet<number>): Condition => {
    // A comparison of a wider signal or register with a constant, when it is true.
    if (e.k === 'bin' && e.op === (truth === 1 ? 'eq' : 'ne') && e.l.w > 1) {
      const [s, c] = e.r.k === 'const' ? [e.l, e.r] : e.l.k === 'const' ? [e.r, e.l] : [null, null];
      if (s?.k === 'sig' && c?.k === 'const') return lit1(a.target[s.slot], c.v);
      if (s?.k === 'reg' && c?.k === 'const') return written.has(s.slot) ? new Map() : litReg(s.slot, c.v);
    }
    if (e.w !== 1) return new Map();
    if (e.k === 'reg') return written.has(e.slot) ? new Map() : litReg(e.slot, BigInt(truth));
    if (e.k === 'sig') {
      const t = a.target[e.slot];
      const key = `${t}=${truth}`;
      let c = implied.get(key);
      if (!c) {
        const v = value.get(t);
        // A comb value reads the registers as the settle found them.
        c = v && a.ownValue(t) ? both(lit1(t, BigInt(truth)), literals(v, truth, new Set())) : lit1(t, BigInt(truth));
        implied.set(key, c);
      }
      return c;
    }
    if (e.k === 'not') return literals(e.e, 1 - truth, written);
    if (e.k === 'bin') {
      if ((e.op === 'eq' || e.op === 'ne') && e.l.w === 1) {
        const [s, c] = e.r.k === 'const' ? [e.l, e.r] : e.l.k === 'const' ? [e.r, e.l] : [null, null];
        if (s && c && c.k === 'const') return literals(s, (Number(c.v) ^ (e.op === 'ne' ? 1 : 0)) === 1 ? truth : 1 - truth, written);
      }
      if (e.op === 'and' && truth === 1) return both(literals(e.l, 1, written), literals(e.r, 1, written));
      if (e.op === 'or' && truth === 0) return both(literals(e.l, 0, written), literals(e.r, 0, written));
    }
    return new Map();
  };
  // Every signal that an expression or body reads, with the condition under which it reads it.
  type Reads = Map<number, Condition>;
  const add = (out: Reads, slot: number, c: Condition): void => { out.set(slot, either(out.get(slot), c)); };
  // The state of a walk through a body: what it reads, and the registers that may have been written before the
  // statement it is at (in a procedure or fn: since the routine began).
  type Walk = { out: Reads; written: Set<number> };
  const note = (w: Walk, slot: number, c: Condition): void => add(w.out, slot, c);
  const routineReads = new Map<string, Reads>();
  const callee = (key: string, body: I.Stmt[]): Reads => {
    let r = routineReads.get(key);
    if (!r) {
      r = new Map();
      routineReads.set(key, r); // a routine that calls itself reads nothing more
      stmts(body, new Map(), { out: r, written: new Set() });
    }
    return r;
  };
  // A routine's literals on registers that its caller may have written before the call do not hold.
  const called = (w: Walk, r: Reads, c: Condition): void => {
    for (const [s, inner] of r) note(w, s, both(c, without(inner, w.written)));
  };
  const expr = (e: I.Expr, c: Condition, w: Walk): void => {
    if (e.k === 'sig') note(w, a.target[e.slot], c);
    else if (e.k === 'mux') {
      expr(e.c, c, w);
      expr(e.t, both(c, literals(e.c, 1, w.written)), w);
      expr(e.f, both(c, literals(e.c, 0, w.written)), w);
      return;
    } else if (e.k === 'bin' && e.w === 1 && (e.op === 'and' || e.op === 'or')) {
      // In a chain x1 & x2 & .. & xn, when one operand f is 0 the result is 0 whatever the others are, so the others
      // are read only when f is 1 (and dually for |). Only one operand can be f: were two operands both stale, they
      // could give a wrong result together. f is the operand whose literals are on the values earliest in comb order
      // (a register's is before every signal's), which a settle is likeliest to know first.
      const op = e.op;
      const decides = op === 'and' ? 1 : 0;
      const operands: I.Expr[] = [];
      const flat = (x: I.Expr): void => {
        if (x.k === 'bin' && x.w === 1 && x.op === op) { flat(x.l); flat(x.r); } else operands.push(x);
      };
      flat(e);
      const known = operands.map((x) => new Map([...literals(x, decides, w.written)].filter(([, l]) => l.reg || !a.lazy[l.slot])));
      const latest = (m: Condition): number => Math.max(...[...m.values()].map((l) => (l.reg ? -1 : order[l.slot])));
      let f = -1;
      known.forEach((m, k) => { if (m.size > 0 && (f < 0 || latest(m) < latest(known[f]))) f = k; });
      operands.forEach((x, k) => expr(x, f < 0 || k === f ? c : both(c, known[f]), w));
      return;
    } else if (e.k === 'call') {
      called(w, callee(`f${e.fn}`, d.fns[e.fn].body), c);
    }
    forChildren(e, (x) => expr(x, c, w));
  };
  const returns = (body: I.Stmt[]): boolean => {
    const last = body[body.length - 1];
    return last !== undefined && (last.k === 'return' || (last.k === 'if' && returns(last.then) && returns(last.else)));
  };
  // Walks a body under condition c; returns the condition that holds after it (for the statements that follow), and
  // leaves in w.written every register that it may write.
  const stmts = (body: I.Stmt[], c: Condition, w: Walk): Condition => {
    const branch = (b: I.Stmt[], bc: Condition, written: Set<number>): Set<number> => {
      const inner: Walk = { out: w.out, written: new Set(written) };
      stmts(b, bc, inner);
      return inner.written;
    };
    for (const st of body) {
      switch (st.k) {
        case 'set':
          expr(st.value, c, w);
          if (st.place.k === 'mem') expr(st.place.index, c, w);
          if (st.place.k === 'reg') w.written.add(st.place.slot);
          break;
        case 'if': {
          expr(st.cond, c, w);
          const yes = literals(st.cond, 1, w.written);
          const no = literals(st.cond, 0, w.written);
          const t = branch(st.then, both(c, yes), w.written);
          const f = branch(st.else, both(c, no), w.written);
          t.forEach((r) => w.written.add(r));
          f.forEach((r) => w.written.add(r));
          const tr = returns(st.then);
          const fr = returns(st.else);
          if (tr && !fr) c = both(c, no);
          else if (fr && !tr) c = both(c, yes);
          break;
        }
        case 'match': {
          // An arm with one pattern that cares about every bit of a signal or register runs only when it has that
          // value.
          expr(st.subject, c, w);
          const s = st.subject;
          const full = (1n << BigInt(s.w)) - 1n;
          const start = new Set(w.written);
          st.arms.forEach((arm) => {
            const one = arm.patterns.length === 1 && arm.patterns[0].care === full;
            const p = one && s.k === 'sig' ? lit1(a.target[s.slot], arm.patterns[0].value)
              : one && s.k === 'reg' && !start.has(s.slot) ? litReg(s.slot, arm.patterns[0].value)
              : new Map<string, Literal>();
            branch(arm.body, both(c, p), start).forEach((r) => w.written.add(r));
          });
          break;
        }
        case 'for':
          // The body runs again after itself: what it writes may have been written before any of its conditions.
          writesOf(st.body, w.written);
          stmts(st.body, c, w);
          break;
        case 'proc': {
          st.args.forEach((x) => expr(x, c, w));
          called(w, callee(`p${st.proc}`, d.procs[st.proc].body), c);
          writesOf([st], w.written);
          break;
        }
        case 'return': if (st.value) expr(st.value, c, w); break;
      }
    }
    return c;
  };
  // The reads of the clock phase and the host, and those of each comb assignment's value. The tick bodies run in
  // order, each after the ones before it have written what they write.
  const outside: Reads = new Map();
  const clockWritten = new Set<number>();
  for (const t of d.ticks) {
    const w: Walk = { out: outside, written: new Set(clockWritten) };
    stmts(t.body, new Map(), w);
    writesOf(t.body, clockWritten);
  }
  for (const h of a.hostWatch) add(outside, a.target[h], new Map());
  const combReads = d.comb.map((cb) => {
    const r: Reads = new Map();
    expr(cb.value, new Map(), { out: r, written: new Set() });
    return r;
  });
  const usable = (l: Literal, at: number, banned: Set<number>): boolean => {
    if (l.reg) return true;
    const s = l.slot;
    if (banned.has(s)) return false;
    if (d.signals[s].role === 'input' || a.constant[s] !== null || a.fixedSig[s]) return true;
    return eager[s] && order[s] < at;
  };
  const banned = new Set<number>();
  for (;;) {
    const need: (Condition | undefined)[] = new Array(n).fill(undefined);
    for (const [s, c] of outside) need[s] = either(need[s], c);
    // Readers come after what they read in comb order, so a reverse pass sees each reader's guard first.
    for (let i = d.comb.length - 1; i >= 0; i--) {
      const k = d.comb[i].signal;
      if (!eager[k] && !a.lazy[k]) continue;
      let g = need[k];
      if (eager[k]) {
        g = new Map([...(g ?? new Map<string, Literal>())].filter(([, l]) => usable(l, i, banned)));
        need[k] = g;
      }
      if (g === undefined) continue; // nothing reads it
      for (const [s, c] of combReads[i]) need[s] = either(need[s], both(c, g));
    }
    const more = d.signals.map((_, k) => k).filter((k) => eager[k] && (need[k]?.size ?? 0) > 0 && !banned.has(k));
    // A literal's signal must itself be computed in every settle; ban the guarded ones and recompute.
    const used = new Set<number>();
    for (const k of more) for (const l of need[k]!.values()) if (!l.reg) used.add(l.slot);
    const bad = [...used].filter((s) => eager[s] && (need[s]?.size ?? 0) > 0);
    if (bad.length === 0) return d.signals.map((_, k) => (eager[k] ? [...(need[k] ?? new Map<string, Literal>()).values()] : null));
    bad.forEach((s) => banned.add(s));
  }
}
