// The canonical form of an elaborated design (src/ir.ts), by which two descriptions that differ only in code that a
// design's parameters leave unreachable, and in state that nothing reads, are seen to be the same design: every
// expression whose operands are constants is replaced by its value (with the reference interpreter's arithmetic,
// src/interpret.ts), and an AND or OR with a constant by what that constant leaves of it; a branch whose condition is
// a constant is replaced by the arm it takes; every assignment to a register, memory, local or signal that nothing
// reads is removed (until none is left; an output of an instance that is not a constant counts as read, by whatever
// reads the instance's ports); and then every register, memory, signal, table, function, procedure and local that is
// left unused is removed and the rest numbered again in their order. Two designs whose canonical forms are equal run alike, tick for tick, from every state that their remaining state and
// inputs share. The canonical form is a test's tool, never a way of running a design.

import type * as I from '../src/ir.ts';
import { sha256 } from '../src/index.ts';

const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;
const toSigned = (v: bigint, w: number): bigint => (v >> BigInt(w - 1) ? v - (1n << BigInt(w)) : v);

function binary(op: I.BinOp, a: bigint, b: bigint, ow: number, w: number): bigint {
  const mask = maskOf(w);
  const bw = BigInt(ow);
  switch (op) {
    case 'add': return (a + b) & mask;
    case 'sub': return (a - b) & mask;
    case 'mul': return (a * b) & mask;
    case 'divu': return b === 0n ? mask : a / b;
    case 'remu': return b === 0n ? a : a % b;
    case 'and': return a & b;
    case 'or': return a | b;
    case 'xor': return a ^ b;
    case 'shl': return b >= bw ? 0n : (a << b) & mask;
    case 'shr': return b >= bw ? 0n : a >> b;
    case 'sar': return (toSigned(a, ow) >> (b >= bw ? bw : b)) & mask;
    case 'eq': return a === b ? 1n : 0n;
    case 'ne': return a !== b ? 1n : 0n;
    case 'ltu': return a < b ? 1n : 0n;
    case 'leu': return a <= b ? 1n : 0n;
    case 'lts': return toSigned(a, ow) < toSigned(b, ow) ? 1n : 0n;
    case 'les': return toSigned(a, ow) <= toSigned(b, ow) ? 1n : 0n;
  }
}

const isConst = (e: I.Expr): e is { k: 'const'; w: number; v: bigint } => e.k === 'const';
const konst = (w: number, v: bigint): I.Expr => ({ k: 'const', w, v: v & maskOf(w) });

function fold(e: I.Expr, tables: I.Table[]): I.Expr {
  switch (e.k) {
    case 'const': case 'reg': case 'sig': case 'local':
      return e;
    case 'mem': return { ...e, index: fold(e.index, tables) };
    case 'table': {
      const index = fold(e.index, tables);
      if (isConst(index)) {
        const values = tables[e.table].values;
        return konst(e.w, index.v < BigInt(values.length) ? values[Number(index.v)] : 0n);
      }
      return { ...e, index };
    }
    case 'slice': {
      const x = fold(e.e, tables);
      return isConst(x) ? konst(e.w, x.v >> BigInt(e.lo)) : { ...e, e: x };
    }
    case 'not': {
      const x = fold(e.e, tables);
      return isConst(x) ? konst(e.w, ~x.v) : { ...e, e: x };
    }
    case 'neg': {
      const x = fold(e.e, tables);
      return isConst(x) ? konst(e.w, -x.v) : { ...e, e: x };
    }
    case 'zext': {
      const x = fold(e.e, tables);
      return isConst(x) ? konst(e.w, x.v) : { ...e, e: x };
    }
    case 'sext': {
      const x = fold(e.e, tables);
      if (!isConst(x)) return { ...e, e: x };
      const sign = 1n << BigInt(x.w - 1);
      return konst(e.w, x.v & sign ? x.v | (maskOf(e.w) ^ maskOf(x.w)) : x.v);
    }
    case 'cat': {
      const parts = e.parts.map((p) => fold(p, tables));
      if (parts.every(isConst)) {
        let v = 0n;
        for (const p of parts) v = (v << BigInt(p.w)) | (p as { v: bigint }).v;
        return konst(e.w, v);
      }
      return { ...e, parts };
    }
    case 'mux': {
      const c = fold(e.c, tables);
      const t = fold(e.t, tables);
      const f = fold(e.f, tables);
      if (isConst(c)) return c.v !== 0n ? t : f;
      return { ...e, c, t, f };
    }
    case 'call': return { ...e, args: e.args.map((a) => fold(a, tables)) };
    case 'bin': {
      const l = fold(e.l, tables);
      const r = fold(e.r, tables);
      if (isConst(l) && isConst(r)) return konst(e.w, binary(e.op, l.v, r.v, e.l.w, e.w));
      // An AND with all ones, or an OR with 0, is its other operand; an AND with 0 is 0 and an OR with all ones is all
      // ones (an expression has no effect but its value).
      if ((e.op === 'and' || e.op === 'or') && l.w === e.w && r.w === e.w) {
        const ones = maskOf(e.w);
        for (const [c, x] of [[l, r], [r, l]] as const) {
          if (!isConst(c)) continue;
          if (c.v === (e.op === 'and' ? ones : 0n)) return x;
          if (c.v === (e.op === 'and' ? 0n : ones)) return c;
        }
      }
      return { ...e, l, r };
    }
  }
}

function foldBody(body: I.Stmt[], tables: I.Table[]): I.Stmt[] {
  const out: I.Stmt[] = [];
  for (const s of body) {
    switch (s.k) {
      case 'set': {
        const place = s.place.k === 'mem' ? { ...s.place, index: fold(s.place.index, tables) } : s.place;
        out.push({ ...s, place, value: fold(s.value, tables) });
        break;
      }
      case 'if': {
        const cond = fold(s.cond, tables);
        const then = foldBody(s.then, tables);
        const els = foldBody(s.else, tables);
        if (isConst(cond)) out.push(...(cond.v !== 0n ? then : els));
        else out.push({ k: 'if', cond, then, else: els });
        break;
      }
      case 'match': {
        const subject = fold(s.subject, tables);
        const arms = s.arms.map((a) => ({ patterns: a.patterns, body: foldBody(a.body, tables) }));
        if (isConst(subject)) {
          const arm = arms.find((a) => a.patterns.some((p) => (subject.v & p.care) === p.value));
          if (arm) out.push(...arm.body);
        } else out.push({ k: 'match', subject, arms });
        break;
      }
      case 'for': {
        const { samePath: _, ...loop } = s; // changes nothing that the loop does
        out.push({ ...loop, body: foldBody(s.body, tables) });
        break;
      }
      case 'proc': out.push({ ...s, args: s.args.map((a) => fold(a, tables)) }); break;
      case 'return': out.push({ ...s, value: s.value && fold(s.value, tables) }); break;
    }
  }
  return out;
}

// What a design's code reads: registers, memories, signals, tables, functions and procedures; and the locals each
// routine (or tick body) reads.
type Uses = { regs: Set<number>; mems: Set<number>; sigs: Set<number>; tables: Set<number>; fns: Set<number>; procs: Set<number> };

function exprUses(e: I.Expr, u: Uses, locals: Set<number>): void {
  switch (e.k) {
    case 'const': return;
    case 'reg': u.regs.add(e.slot); return;
    case 'sig': u.sigs.add(e.slot); return;
    case 'local': locals.add(e.slot); return;
    case 'mem': u.mems.add(e.slot); exprUses(e.index, u, locals); return;
    case 'table': u.tables.add(e.table); exprUses(e.index, u, locals); return;
    case 'slice': case 'not': case 'neg': case 'zext': case 'sext': exprUses(e.e, u, locals); return;
    case 'cat': e.parts.forEach((p) => exprUses(p, u, locals)); return;
    case 'mux': exprUses(e.c, u, locals); exprUses(e.t, u, locals); exprUses(e.f, u, locals); return;
    case 'call': u.fns.add(e.fn); e.args.forEach((a) => exprUses(a, u, locals)); return;
    case 'bin': exprUses(e.l, u, locals); exprUses(e.r, u, locals); return;
  }
}

function bodyUses(body: I.Stmt[], u: Uses, locals: Set<number>): void {
  for (const s of body) {
    switch (s.k) {
      case 'set':
        if (s.place.k === 'mem') exprUses(s.place.index, u, locals);
        exprUses(s.value, u, locals);
        break;
      case 'if': exprUses(s.cond, u, locals); bodyUses(s.then, u, locals); bodyUses(s.else, u, locals); break;
      case 'match': exprUses(s.subject, u, locals); s.arms.forEach((a) => bodyUses(a.body, u, locals)); break;
      case 'for': locals.add(s.local); bodyUses(s.body, u, locals); break;
      case 'proc': u.procs.add(s.proc); s.args.forEach((a) => exprUses(a, u, locals)); break;
      case 'return': if (s.value) exprUses(s.value, u, locals); break;
    }
  }
}

// The body without its assignments to registers, memories and locals that are not read (`live`), and without the
// branches and loops that are left empty.
function prune(body: I.Stmt[], u: Uses, locals: Set<number>): I.Stmt[] {
  const out: I.Stmt[] = [];
  for (const s of body) {
    switch (s.k) {
      case 'set': {
        const p = s.place;
        const live = p.k === 'reg' ? u.regs.has(p.slot) : p.k === 'mem' ? u.mems.has(p.slot) : locals.has(p.slot);
        if (live) out.push(s);
        break;
      }
      case 'if': {
        const then = prune(s.then, u, locals);
        const els = prune(s.else, u, locals);
        if (then.length || els.length) out.push({ ...s, then, else: els });
        break;
      }
      case 'match': {
        const arms = s.arms.map((a) => ({ patterns: a.patterns, body: prune(a.body, u, locals) }));
        if (arms.some((a) => a.body.length)) out.push({ ...s, arms });
        break;
      }
      case 'for': {
        const b = prune(s.body, u, locals);
        if (b.length) out.push({ ...s, body: b });
        break;
      }
      default: out.push(s);
    }
  }
  return out;
}

// A routine's locals that its code reads (a routine's parameters always count, and a function's result).
function routineLocals(r: { params?: number[]; locals: number[]; body: I.Stmt[] }, u: Uses, isFn: boolean): Set<number> {
  const locals = new Set<number>();
  for (let i = 0; i < (r.params?.length ?? 0); i++) locals.add(i);
  if (isFn) locals.add(r.locals.length);
  bodyUses(r.body, u, locals);
  return locals;
}

// Numbers the kept elements of a list again, in the order of their names (paths) and then of their old numbers: the
// new number of each old one.
function renumber(n: number, keep: (i: number) => boolean, key: (i: number) => string): Map<number, number> {
  const kept = [...Array(n).keys()].filter(keep).sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a - b));
  return new Map(kept.map((old, i) => [old, i]));
}

// The elements of a list that a renumbering keeps, in their new order.
function inOrder<T>(list: T[], m: Map<number, number>): T[] {
  const out: T[] = [];
  for (const [old, i] of m) out[i] = list[old];
  return out;
}

export function canonical(d: I.Design): unknown {
  const tables = d.tables;
  let fns = d.fns.map((r) => ({ ...r, body: foldBody(r.body, tables) }));
  let procs = d.procs.map((r) => ({ ...r, body: foldBody(r.body, tables) }));
  let ticks = d.ticks.map((t) => ({ ...t, body: foldBody(t.body, tables) }));
  let comb = d.comb.map((c) => ({ ...c, value: fold(c.value, tables) }));
  // The signals that the host reads are read by something outside the design, but an output that is a constant (an
  // input that the host drives and nothing reads is left out, as any other signal that nothing reads).
  const constOut = new Set(comb.filter((c) => c.value.k === 'const').map((c) => c.signal));
  const hostSigs = new Set<number>(d.host.outputs.filter((o) => !constOut.has(o)));
  const hostMems = new Set<number>();
  const hostRegs = new Set<number>();
  for (const v of d.host.video) {
    hostMems.add(v.mem);
    hostSigs.add(v.frame);
    if (v.shown) { hostSigs.add(v.shown.columns); hostSigs.add(v.shown.rows); }
    if ('acrossSignal' in v.pixelShape) { hostSigs.add(v.pixelShape.acrossSignal); hostSigs.add(v.pixelShape.downSignal); }
  }
  for (const a of d.host.audio) { hostSigs.add(a.strobe); a.channels.forEach((c) => hostSigs.add(c)); }
  for (const s of [...d.host.media, ...d.host.save]) hostMems.add(s.mem);
  for (const k of [...d.host.keyboard, ...d.host.places, ...d.host.pads, ...d.host.time]) hostSigs.add(k.input);
  for (const p of d.host.pads) for (const s of p.sticks) { hostSigs.add(s.x); hostSigs.add(s.y); }
  for (const p of d.host.pointers) for (const x of [p.x, p.y, p.motionX, p.motionY, p.buttons, p.wheelX, p.wheelY]) if (x !== null) hostSigs.add(x);
  for (const s of [...d.host.media, ...d.host.save]) { if (s.length !== null) hostRegs.add(s.length); if (s.part) { hostSigs.add(s.part.at); hostSigs.add(s.part.fetch); } }
  let u: Uses;
  for (;;) {
    // What is read, from the tick bodies and the combinational assignments, through the routines they call.
    u = { regs: new Set(hostRegs), mems: new Set(hostMems), sigs: new Set(hostSigs), tables: new Set(), fns: new Set(), procs: new Set() };
    const tickLocals = ticks.map((t) => routineLocals(t, u, false));
    for (const c of comb) exprUses(c.value, u, new Set());
    // An output of an instance that is not a constant is observed by whatever reads the instance's ports.
    for (const c of comb) if (d.signals[c.signal].role === 'output' && c.value.k !== 'const') u.sigs.add(c.signal);
    const fnLocals = new Map<number, Set<number>>();
    const procLocals = new Map<number, Set<number>>();
    for (let grew = true; grew;) {
      grew = false;
      for (const i of [...u.fns]) if (!fnLocals.has(i)) { fnLocals.set(i, routineLocals(fns[i], u, true)); grew = true; }
      for (const i of [...u.procs]) if (!procLocals.has(i)) { procLocals.set(i, routineLocals(procs[i], u, false)); grew = true; }
    }
    // A combinational assignment of a signal that nothing reads is dropped, as is an assignment that nothing reads.
    const before = JSON.stringify([fns, procs, ticks, comb.length], (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).length;
    comb = comb.filter((c) => u.sigs.has(c.signal));
    fns = fns.map((r, i) => (fnLocals.has(i) ? { ...r, body: prune(r.body, u, fnLocals.get(i)!) } : r));
    procs = procs.map((r, i) => (procLocals.has(i) ? { ...r, body: prune(r.body, u, procLocals.get(i)!) } : r));
    ticks = ticks.map((t, i) => ({ ...t, body: prune(t.body, u, tickLocals[i]) }));
    const after = JSON.stringify([fns, procs, ticks, comb.length], (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).length;
    if (after === before) break;
  }
  // Calls reach functions and procedures only through the code that is left: the reachable ones are those used.
  const sigMap = renumber(d.signals.length, (i) => u.sigs.has(i) || comb.some((c) => c.signal === i), (i) => d.signals[i].path);
  const regMap = renumber(d.regs.length, (i) => u.regs.has(i), (i) => d.regs[i].path);
  const memMap = renumber(d.mems.length, (i) => u.mems.has(i), (i) => d.mems[i].path);
  const tabMap = renumber(d.tables.length, (i) => u.tables.has(i), (i) => d.tables[i].name);
  const fnMap = renumber(fns.length, (i) => u.fns.has(i), (i) => fns[i].name);
  const procMap = renumber(procs.length, (i) => u.procs.has(i), (i) => procs[i].name);
  const re = (e: I.Expr, loc: Map<number, number>): I.Expr => {
    switch (e.k) {
      case 'const': return e;
      case 'reg': return { ...e, slot: regMap.get(e.slot)! };
      case 'sig': return { ...e, slot: sigMap.get(e.slot)! };
      case 'local': return { ...e, slot: loc.get(e.slot)! };
      case 'mem': return { ...e, slot: memMap.get(e.slot)!, index: re(e.index, loc) };
      case 'table': return { ...e, table: tabMap.get(e.table)!, index: re(e.index, loc) };
      case 'slice': case 'not': case 'neg': case 'zext': case 'sext': return { ...e, e: re(e.e, loc) };
      case 'cat': return { ...e, parts: e.parts.map((p) => re(p, loc)) };
      case 'mux': return { ...e, c: re(e.c, loc), t: re(e.t, loc), f: re(e.f, loc) };
      case 'call': return { ...e, fn: fnMap.get(e.fn)!, args: e.args.map((a) => re(a, loc)) };
      case 'bin': return { ...e, l: re(e.l, loc), r: re(e.r, loc) };
    }
  };
  const reBody = (body: I.Stmt[], loc: Map<number, number>): I.Stmt[] => body.map((s): I.Stmt => {
    switch (s.k) {
      case 'set': {
        const p = s.place;
        const place: I.Place = p.k === 'reg' ? { k: 'reg', slot: regMap.get(p.slot)! } : p.k === 'mem' ? { k: 'mem', slot: memMap.get(p.slot)!, index: re(p.index, loc) } : { k: 'local', slot: loc.get(p.slot)! };
        return { ...s, place, value: re(s.value, loc) };
      }
      case 'if': return { ...s, cond: re(s.cond, loc), then: reBody(s.then, loc), else: reBody(s.else, loc) };
      case 'match': return { ...s, subject: re(s.subject, loc), arms: s.arms.map((a) => ({ patterns: a.patterns, body: reBody(a.body, loc) })) };
      case 'for': return { ...s, local: loc.get(s.local)!, body: reBody(s.body, loc) };
      case 'proc': return { ...s, proc: procMap.get(s.proc)!, args: s.args.map((a) => re(a, loc)) };
      case 'return': return { ...s, value: s.value && re(s.value, loc) };
    }
  });
  const sg = (i: number): number => sigMap.get(i)!;
  const sn = (i: number | null): number | null => (i === null ? null : sg(i));
  // (A medium that the machine does not read in parts has the form that it had before one could.)
  const st = ({ part, ...m }: I.Storage) => ({ ...m, mem: memMap.get(m.mem)!, length: m.length === null ? null : regMap.get(m.length)!, ...(part ? { part: { at: sg(part.at), fetch: sg(part.fetch) } } : {}) });
  const routine = (r: { name: string; params: number[]; locals: number[]; body: I.Stmt[] }, isFn: boolean) => {
    const used = routineLocals(r, u, isFn);
    const loc = renumber(r.locals.length + (isFn ? 1 : 0), (i) => used.has(i), () => "");
    return { name: r.name, params: r.params, locals: r.locals.filter((_w, i) => used.has(i)), body: reBody(r.body, loc) };
  };
  return {
    root: d.root,
    regs: inOrder(d.regs, regMap),
    mems: inOrder(d.mems, memMap),
    signals: inOrder(d.signals, sigMap),
    tables: inOrder(d.tables, tabMap),
    fns: inOrder(fns, fnMap).map((r) => routine(r, true)),
    procs: inOrder(procs, procMap).map((r) => routine(r, false)),
    // (Each signal has one assignment, so their order is that of the signals'.)
    comb: comb.map((c) => ({ signal: sigMap.get(c.signal)!, value: re(c.value, new Map()) })).sort((a, b) => a.signal - b.signal),
    ticks: ticks.map((t) => {
      const used = routineLocals(t, u, false);
      const loc = renumber(t.locals.length, (i) => used.has(i), () => "");
      return { instance: t.instance, locals: t.locals.filter((_w, i) => used.has(i)), body: reBody(t.body, loc) };
    }),
    host: {
      ...d.host,
      inputs: d.host.inputs.filter((i) => sigMap.has(i)).map(sg), outputs: d.host.outputs.filter((i) => sigMap.has(i)).map(sg),
      video: d.host.video.map((v) => ({ ...v, mem: memMap.get(v.mem)!, frame: sg(v.frame), shown: v.shown && { columns: sg(v.shown.columns), rows: sg(v.shown.rows) },
        pixelShape: 'acrossSignal' in v.pixelShape ? { acrossSignal: sg(v.pixelShape.acrossSignal), downSignal: sg(v.pixelShape.downSignal) } : v.pixelShape })),
      audio: d.host.audio.map((a) => ({ ...a, strobe: sg(a.strobe), channels: a.channels.map(sg) })),
      media: d.host.media.map(st), save: d.host.save.map(st),
      keyboard: d.host.keyboard.map((k) => ({ ...k, input: sg(k.input) })),
      places: d.host.places.map((k) => ({ ...k, input: sg(k.input) })),
      pads: d.host.pads.map(({ sticks, ...k }) => ({ ...k, input: sg(k.input), ...(sticks.length > 0 ? { sticks: sticks.map((s) => ({ x: sg(s.x), y: sg(s.y) })) } : {}) })),
      time: d.host.time.map((k) => ({ ...k, input: sg(k.input) })),
      pointers: d.host.pointers.map((p) => ({ ...p, x: sn(p.x), y: sn(p.y), motionX: sn(p.motionX), motionY: sn(p.motionY), buttons: sn(p.buttons), wheelX: sn(p.wheelX), wheelY: sn(p.wheelY) })),
    },
  };
}

// The SHA-256 of a design's canonical form.
export function canonicalHash(d: I.Design): string {
  const text = JSON.stringify(canonical(d), (_k, v) => (typeof v === 'bigint' ? `${v}n` : v));
  return sha256(new TextEncoder().encode(text));
}
