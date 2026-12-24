// A Design that follows, beside everything that the machine does, which of its values it computed from some of its places:
// `withMarks` gives each register, each element of the memories that the machine writes, and each signal a mark, a bit that
// is 1 when what it holds was computed from a place whose mark was set. The marked Design is a Design like any other, so it
// runs on every tier, and what it does to the places of the Design that it was made from is what that Design does.
//
// Besides, it lists the ticks in which a marked value mattered: those in which a value with a mark was written anywhere or
// overwritten, or decided something (an if, a match, a mux, which element of a memory is read or written). A tool that asks how some values were computed has to look
// at these ticks alone (logic.ts), which are few among all.
//
// A mark follows values and not decisions: what a machine takes or writes because a marked value decided that it does has a
// mark only when it was itself computed from a marked one. (Of two constants, the one that a mux takes is a value of its
// condition.) Such a decision is one of the things that list a tick, wherever in the tick it is made.

import type * as I from './ir.ts';
import { readMemories } from './past.ts';
import { writtenMemories } from './rewind.ts';

// The most ticks that the list holds. (One that is full holds the first of them.)
export const LISTED = 2 ** 16;

export type Marked = {
  design: I.Design;
  // The places of the marks: of register r, of memory m (null: the machine never writes it, or never reads it, so that no
  // element has a mark), and of input signal s.
  reg: (r: number) => number;
  mem: (m: number) => number | null;
  input: (s: number) => number;
  listed: number; // the register that counts the ticks listed
  list: number; // the memory that lists them, counted from when `now` was 0
  now: number; // the register that counts the ticks
};

const ZERO: I.Expr = { k: 'const', w: 1, v: 0n };
const no = (e: I.Expr): boolean => e.k === 'const' && e.v === 0n;
const or = (a: I.Expr, b: I.Expr): I.Expr => (no(a) ? b : no(b) || a === b ? a : a.k === 'const' ? a : b.k === 'const' ? b : { k: 'bin', w: 1, op: 'or', l: a, r: b });
const not = (e: I.Expr): I.Expr => (e.k === 'const' ? { ...e, v: 1n - e.v } : { k: 'not', w: 1, e });
const and = (a: I.Expr, b: I.Expr): I.Expr => not(or(not(a), not(b)));
const is = (e: I.Expr, v: bigint): I.Expr => (e.k === 'const' ? { k: 'const', w: 1, v: e.v === v ? 1n : 0n } : { k: 'bin', w: 1, op: 'eq', l: e, r: { k: 'const', w: e.w, v } });
// Whether a mux takes one of two constants.
const ofTwo = (e: I.Expr & { k: 'mux' }): boolean => e.t.k === 'const' && e.f.k === 'const' && e.t.v !== e.f.v;
const mux = (c: I.Expr, t: I.Expr, f: I.Expr): I.Expr => (no(t) && no(f) ? ZERO : { k: 'mux', w: 1, c, t, f });

export function withMarks(d: I.Design): Marked {
  const R = d.regs.length;
  const reads = readMemories(d);
  const written = writtenMemories(d);
  const mems: (number | null)[] = [];
  const memSlots: I.MemSlot[] = [...d.mems];
  d.mems.forEach((m, i) => {
    if (!written.has(i) || !reads.has(i)) return mems.push(null);
    mems.push(memSlots.length);
    memSlots.push({ path: `mark ${m.path}`, width: 1, size: m.size, init: null });
  });
  const list = memSlots.length;
  memSlots.push({ path: 'mark list', width: 32, size: LISTED, init: null });
  const active = 2 * R;
  const listed = 2 * R + 1;
  const now = 2 * R + 2;
  const regs: I.RegSlot[] = [
    ...d.regs,
    ...d.regs.map((r) => ({ path: `mark ${r.path}`, width: 1, init: 0n })),
    { path: 'mark active', width: 1, init: 0n },
    { path: 'mark listed', width: 17, init: 0n },
    { path: 'mark now', width: 32, init: 0n },
  ];
  const S = d.signals.length;
  const signals: I.SignalSlot[] = [...d.signals, ...d.signals.map((s): I.SignalSlot => ({ path: `mark ${s.path}`, width: 1, role: s.role === 'input' ? 'input' : 'internal' })),
    ...d.signals.map((s): I.SignalSlot => ({ path: `mark deciding ${s.path}`, width: 1, role: 'internal' }))];
  const F = d.fns.length;
  // Whether a signal can have a mark at all: the mark of one that cannot is the constant 0.
  const signalMark: I.Expr[] = d.signals.map((_, k) => ({ k: 'sig', w: 1, slot: S + k }));
  // Whether a marked value decided anything while the signal was computed. (It matters in the ticks in which the signal is read.)
  const signalDecided: I.Expr[] = d.signals.map((s, k) => (s.role === 'input' ? ZERO : { k: 'sig', w: 1, slot: 2 * S + k }));

  // Where the locals of a routine are, and their marks: the parameters, their marks, the other locals, their marks.
  type Locals = { real: (i: number) => number; mark: (i: number) => number };
  const localsOf = (params: number, all: number): Locals => ({
    real: (i) => (i < params ? i : i + params),
    mark: (i) => (i < params ? i + params : i + all),
  });

  const known = new WeakMap<Locals, Map<I.Expr, I.Expr>>();
  const real = (e: I.Expr, l: Locals): I.Expr => {
    let of = known.get(l);
    if (!of) known.set(l, of = new Map());
    const had = of.get(e);
    if (had) return had;
    const x = ((): I.Expr => {
      switch (e.k) {
        case 'const': case 'reg': case 'sig': return e;
        case 'local': return { ...e, slot: l.real(e.slot) };
        case 'mem': case 'table': return { ...e, index: real(e.index, l) };
        case 'slice': case 'not': case 'neg': case 'zext': case 'sext': return { ...e, e: real(e.e, l) };
        case 'cat': return { ...e, parts: e.parts.map((p) => real(p, l)) };
        case 'mux': return { ...e, c: real(e.c, l), t: real(e.t, l), f: real(e.f, l) };
        case 'bin': return { ...e, l: real(e.l, l), r: real(e.r, l) };
        case 'call': return { ...e, args: e.args.map((a) => real(a, l)) };
      }
    })();
    of.set(e, x);
    return x;
  };

  const marks = new WeakMap<Locals, Map<I.Expr, I.Expr>>();
  const mark = (e: I.Expr, l: Locals): I.Expr => {
    let of = marks.get(l);
    if (!of) marks.set(l, of = new Map());
    let x = of.get(e);
    if (!x) of.set(e, x = markOf(e, l));
    return x;
  };
  const markOf = (e: I.Expr, l: Locals): I.Expr => {
    switch (e.k) {
      case 'const': return ZERO;
      case 'reg': return { k: 'reg', w: 1, slot: R + e.slot };
      case 'sig': return signalMark[e.slot];
      case 'local': return { k: 'local', w: 1, slot: l.mark(e.slot) };
      case 'table': return mark(e.index, l);
      case 'mem': {
        const m = mems[e.slot];
        return m === null ? mark(e.index, l) : { k: 'mem', w: 1, slot: m, index: real(e.index, l) };
      }
      case 'slice': {
        // Of values side by side, those that the slice takes bits of.
        if (e.e.k !== 'cat') return mark(e.e, l);
        let lo = e.e.w;
        return e.e.parts.reduce<I.Expr>((m, p) => {
          lo -= p.w;
          return lo + p.w <= e.lo || lo >= e.lo + e.w ? m : or(m, mark(p, l));
        }, ZERO);
      }
      case 'not': case 'neg': case 'zext': case 'sext': return mark(e.e, l);
      case 'cat': return e.parts.reduce<I.Expr>((m, p) => or(m, mark(p, l)), ZERO);
      case 'mux': return ofTwo(e) ? mark(e.c, l) : mux(real(e.c, l), mark(e.t, l), mark(e.f, l));
      case 'bin': {
        const a = mark(e.l, l);
        const b = mark(e.r, l);
        // The second operand is computed only when the first does not decide.
        if (e.w === 1 && (e.op === 'and' || e.op === 'or') && !no(b)) return or(a, e.op === 'and' ? mux(real(e.l, l), b, ZERO) : mux(real(e.l, l), ZERO, b));
        const m = or(a, b);
        if (no(m) || (e.op !== 'and' && e.op !== 'or')) return m;
        // Nothing of the other operand is left where one is all 0 (of an "and") or all 1 (of an "or"), and has no mark.
        const all = (x: I.Expr, its: I.Expr): I.Expr => and(not(its), is(real(x, l), e.op === 'and' ? 0n : (1n << BigInt(e.w)) - 1n));
        return and(m, not(or(all(e.l, a), all(e.r, b))));
      }
      case 'call': return { k: 'slice', w: 1, e: called(e, l), lo: 0 };
    }
  };
  // The fn that gives what a fn's result is marked with: bit 0 its mark, bit 1 whether a marked value decided anything in it.
  const called = (e: I.Expr & { k: 'call' }, l: Locals): I.Expr => ({ k: 'call', w: 2, fn: F + e.fn, args: [...e.args.map((a) => real(a, l)), ...e.args.map((a) => mark(a, l))] });

  // Whether a marked value decided anything while an expression was computed.
  const decidings = new WeakMap<Locals, Map<I.Expr, I.Expr>>();
  const decided = (e: I.Expr, l: Locals): I.Expr => {
    let of = decidings.get(l);
    if (!of) decidings.set(l, of = new Map());
    let x = of.get(e);
    if (!x) of.set(e, x = decidedIn(e, l));
    return x;
  };
  const decidedIn = (e: I.Expr, l: Locals): I.Expr => {
    switch (e.k) {
      case 'const': case 'reg': case 'local': return ZERO;
      case 'sig': return signalDecided[e.slot];
      case 'table': return decided(e.index, l);
      case 'mem': return mems[e.slot] === null ? decided(e.index, l) : or(decided(e.index, l), mark(e.index, l));
      case 'slice': case 'not': case 'neg': case 'zext': case 'sext': return decided(e.e, l);
      case 'cat': return e.parts.reduce<I.Expr>((m, p) => or(m, decided(p, l)), ZERO);
      case 'mux': return or(or(decided(e.c, l), ofTwo(e) ? ZERO : mark(e.c, l)), mux(real(e.c, l), decided(e.t, l), decided(e.f, l)));
      case 'bin': return or(decided(e.l, l), decided(e.r, l));
      case 'call': return e.args.reduce<I.Expr>((m, a) => or(m, decided(a, l)), { k: 'slice', w: 1, e: called(e, l), lo: 1 });
    }
  };

  const SET = (slot: number, value: I.Expr): I.Stmt => ({ k: 'set', place: { k: 'reg', slot }, lo: 0, w: 1, value });
  // `seen`: for a fn, the local that holds whether a marked value has decided anything in it; null: the register `active` does.
  const body = (b: I.Stmt[], l: Locals, widths: readonly number[], seen: number | null): I.Stmt[] => b.flatMap((s): I.Stmt[] => {
    const decides = (m: I.Expr): I.Stmt[] => {
      if (no(m)) return [];
      if (seen === null) return [SET(active, or({ k: 'reg', w: 1, slot: active }, m))];
      return [{ k: 'set', place: { k: 'local', slot: seen }, lo: 0, w: 1, value: or({ k: 'local', w: 1, slot: seen }, m) }];
    };
    switch (s.k) {
      case 'set': {
        const p = s.place;
        const value = real(s.value, l);
        const width = p.k === 'local' ? widths[p.slot] : p.k === 'reg' ? d.regs[p.slot].width : d.mems[p.slot].width;
        const whole = s.lo === 0 && s.w === width;
        const m = mark(s.value, l);
        if (p.k === 'local') {
          const slot = l.mark(p.slot);
          return [...decides(decided(s.value, l)), { k: 'set', place: { k: 'local', slot }, lo: 0, w: 1, value: whole ? m : or({ k: 'local', w: 1, slot }, m) }, { ...s, place: { k: 'local', slot: l.real(p.slot) }, value }];
        }
        if (p.k === 'reg') {
          const was: I.Expr = { k: 'reg', w: 1, slot: R + p.slot };
          const now = whole ? m : or(was, m);
          return [...decides(or(or(was, m), decided(s.value, l))), SET(R + p.slot, now), { ...s, value }];
        }
        const index = real(p.index, l);
        const set: I.Stmt = { ...s, place: { ...p, index }, value };
        const slot = mems[p.slot];
        if (slot === null) return [set];
        const was: I.Expr = { k: 'mem', w: 1, slot, index };
        const now = whole ? m : or(was, m);
        return [...decides([was, m, mark(p.index, l), decided(p.index, l), decided(s.value, l)].reduce(or)), { k: 'set', place: { k: 'mem', slot, index }, lo: 0, w: 1, value: now }, set];
      }
      case 'if': return [...decides(or(mark(s.cond, l), decided(s.cond, l))), { k: 'if', cond: real(s.cond, l), then: body(s.then, l, widths, seen), else: body(s.else, l, widths, seen) }];
      case 'match': return [...decides(or(mark(s.subject, l), decided(s.subject, l))), { k: 'match', subject: real(s.subject, l), arms: s.arms.map((a) => ({ ...a, body: body(a.body, l, widths, seen) })) }];
      case 'for': return [{ k: 'set', place: { k: 'local', slot: l.mark(s.local) }, lo: 0, w: 1, value: ZERO }, { k: 'for', local: l.real(s.local), from: s.from, to: s.to, body: body(s.body, l, widths, seen) }];
      case 'proc': return [...decides(s.args.map((a) => decided(a, l)).reduce(or, ZERO)), { k: 'proc', proc: s.proc, args: [...s.args.map((a) => real(a, l)), ...s.args.map((a) => mark(a, l))] }];
      case 'return': return [{ k: 'return', value: seen === null || !s.value ? null : { k: 'cat', w: 2, parts: [or({ k: 'local', w: 1, slot: seen }, decided(s.value, l)), mark(s.value, l)] } }];
    }
  });
  const bits = (n: number): number[] => Array.from({ length: n }, () => 1);
  const routine = (r: I.Routine, fn: boolean): I.Routine => {
    const P = r.params.length;
    const locals = [...r.params, ...bits(P), ...r.locals.slice(P), ...bits(r.locals.length - P), ...(fn ? [1] : [])];
    return { name: fn ? `mark ${r.name}` : r.name, params: [...r.params, ...bits(P)], locals, body: body(r.body, localsOf(P, r.locals.length), r.locals, fn ? locals.length - 1 : null) };
  };

  const none = localsOf(0, 0);
  const comb: I.CombAssign[] = [];
  const inputs = d.host.inputs;
  for (const c of d.comb) {
    comb.push(c);
    const m = mark(c.value, none);
    if (no(m)) signalMark[c.signal] = ZERO;
    comb.push({ signal: S + c.signal, value: m });
    const by = decided(c.value, none);
    if (no(by)) signalDecided[c.signal] = ZERO;
    comb.push({ signal: 2 * S + c.signal, value: by });
  }
  const reg = (slot: number): I.Expr => ({ k: 'reg', w: regs[slot].width, slot });
  const plus1 = (slot: number): I.Stmt => ({ k: 'set', place: { k: 'reg', slot }, lo: 0, w: regs[slot].width, value: { k: 'bin', w: regs[slot].width, op: 'add', l: reg(slot), r: { k: 'const', w: regs[slot].width, v: 1n } } });
  const ticks: I.TickBody[] = [
    { instance: '', locals: [], body: [SET(active, ZERO)] },
    ...d.ticks.map((t) => ({ instance: t.instance, locals: [...t.locals, ...bits(t.locals.length)], body: body(t.body, localsOf(0, t.locals.length), t.locals, null) })),
    { instance: '', locals: [], body: [
      { k: 'if', cond: { k: 'bin', w: 1, op: 'and', l: reg(active), r: { k: 'bin', w: 1, op: 'ltu', l: reg(listed), r: { k: 'const', w: 17, v: BigInt(LISTED) } } }, then: [
        { k: 'set', place: { k: 'mem', slot: list, index: reg(listed) }, lo: 0, w: 32, value: reg(now) },
        plus1(listed),
      ], else: [] },
      plus1(now),
    ] },
  ];
  const design: I.Design = {
    ...d, regs, mems: memSlots, signals, comb, ticks,
    fns: [...d.fns, ...d.fns.map((f) => routine(f, true))],
    procs: d.procs.map((p) => routine(p, false)),
    host: { ...d.host, inputs: [...inputs, ...inputs.map((s) => S + s)] },
  };
  return { design, reg: (r) => R + r, mem: (m) => mems[m], input: (s) => S + s, listed, list, now };
}
