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
