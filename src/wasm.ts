// The WebAssembly tier: a Design is translated once into a WebAssembly module, which the host's engine (Node or a
// browser) turns into machine code. Like the compiled tier (compile.ts), the translation is mechanical and the same
// for every Design, and knows nothing about any particular machine. It writes the module's bytes itself (no library),
// so a host can build a module ahead of time or in a page.
//
// The module must compute exactly what the reference interpreter (interpret.ts) computes, tick for tick, and
// lockstep.ts checks that it does. It keeps the compiled tier's ways of skipping work (fixed values recomputed only
// after the host writes a memory, lazy signals, guarded signals, fns as tables of their results, fns that keep their
// last result, dispatch tables for matches), by the same analysis (analysis.ts). It differs in how it holds values:
//   - A value of at most 32 bits is an i32, one of 33 to 64 bits an i64, and one of 65 to 128 bits a pair of i64s
//     (low, then high). Every operation is written so that its result is again an integer in 0 .. 2^w - 1. A Design
//     with a value wider than 128 bits, or a memory or table whose elements are wider than 64 bits, has no module
//     (wasmSupport says why), and runs on another tier.
//   - Additions, subtractions, products, quotients, remainders, shifts by a computed amount, sign extensions and
//     ordered comparisons of pairs are computed by the host's JavaScript, with bigints, through one import.
//   - Registers and signals are globals of the module; memories, tables, dispatch tables and the tables of tabled fns
//     are in its one linear memory. The host reaches the state only through the Executor interface, by slot, as exact
//     bigints, so state tools, snapshots, and hashes are the same as on every other executor.

import type * as I from './ir.ts';
import type { Executor, Tier } from './executor.ts';
import { checkFits } from './interpret.ts';
import { bodySize, expressions, optimize, statements } from './optimize.ts';
import { Analysis, fnWidth, forChildren, guards, hostReads, isLeaf, readBeforeWritten, type Literal } from './analysis.ts';

// ----- the binary format -----------------------------------------------------------------------------------------

const T_I32 = 0x7f;
const T_I64 = 0x7e;

function uleb(out: number[], v: number): void {
  do {
    let b = v & 0x7f;
    v = Math.floor(v / 128);
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
}

function sleb(out: number[], v: bigint): void {
  for (;;) {
    const b = Number(v & 0x7fn);
    v >>= 7n;
    if ((v === 0n && (b & 0x40) === 0) || (v === -1n && (b & 0x40) !== 0)) {
      out.push(b);
      return;
    }
    out.push(b | 0x80);
  }
}

// Appends the bytes of `from` to `out` (one at a time: a spread of a long array overflows a browser worker's stack).
function append(out: number[], from: ArrayLike<number>): void {
  for (let i = 0; i < from.length; i++) out.push(from[i]);
}

function name(out: number[], s: string): void {
  const b = new TextEncoder().encode(s);
  uleb(out, b.length);
  append(out, b);
}

function section(out: number[], id: number, body: number[]): void {
  out.push(id);
  uleb(out, body.length);
  append(out, body);
}

type Kind = 'i32' | 'i64' | 'pair';

// Why a Design has no module.
export class Unsupported extends Error {}

function kindOf(w: number): Kind {
  if (w <= 32) return 'i32';
  if (w <= 64) return 'i64';
  if (w <= 128) return 'pair';
  throw new Unsupported(`a value of ${w} bits (the WebAssembly tier holds at most 128)`);
}

const typesOf = (k: Kind): number[] => (k === 'i32' ? [T_I32] : k === 'i64' ? [T_I64] : [T_I64, T_I64]);
const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;
const s32 = (v: bigint): bigint => BigInt.asIntN(32, v);
const s64 = (v: bigint): bigint => BigInt.asIntN(64, v);

// The body of one function, with its locals and the labels of the blocks it is inside.
class Body {
  readonly code: number[] = [];
  readonly locals: number[] = []; // the types of the locals after the parameters
  private readonly params: number;
  private readonly labels: (object | null)[] = [];

  constructor(params: number) {
    this.params = params;
  }

  local(t: number): number {
    this.locals.push(t);
    return this.params + this.locals.length - 1;
  }

  // Locals for a value of a kind: one, or two for a pair (low, high).
  locs(k: Kind): number[] {
    return typesOf(k).map((t) => this.local(t));
  }

  op(...b: number[]): void { this.code.push(...b); }
  i32(v: bigint | number): void { this.code.push(0x41); sleb(this.code, s32(BigInt(v))); }
  i64(v: bigint | number): void { this.code.push(0x42); sleb(this.code, s64(BigInt(v))); }
  get(i: number): void { this.code.push(0x20); uleb(this.code, i); }
  set(i: number): void { this.code.push(0x21); uleb(this.code, i); }
  tee(i: number): void { this.code.push(0x22); uleb(this.code, i); }
  gget(i: number): void { this.code.push(0x23); uleb(this.code, i); }
  gset(i: number): void { this.code.push(0x24); uleb(this.code, i); }
  call(f: number): void { this.code.push(0x10); uleb(this.code, f); }
  mem(op: number, align: number, offset: number): void { this.code.push(op); uleb(this.code, align); uleb(this.code, offset); }

  // Blocks: bt is a block type's bytes. Each returns the label that branches to it.
  private open(op: number, bt: number[]): object {
    const label = {};
    this.code.push(op, ...bt);
    this.labels.push(label);
    return label;
  }
  block(bt: number[] = [0x40]): object { return this.open(0x02, bt); }
  loop(bt: number[] = [0x40]): object { return this.open(0x03, bt); }
  if(bt: number[] = [0x40]): object { return this.open(0x04, bt); }
  else(): void { this.code.push(0x05); }
  end(): void { this.code.push(0x0b); this.labels.pop(); }
  private depth(label: object): number {
    const i = this.labels.lastIndexOf(label);
    if (i < 0) throw new Error('branch to a block it is not inside');
    return this.labels.length - 1 - i;
  }
  br(label: object): void { this.code.push(0x0c); uleb(this.code, this.depth(label)); }
  brIf(label: object): void { this.code.push(0x0d); uleb(this.code, this.depth(label)); }
  brTable(targets: object[], otherwise: object): void {
    this.code.push(0x0e);
    uleb(this.code, targets.length);
    for (const t of targets) uleb(this.code, this.depth(t));
    uleb(this.code, this.depth(otherwise));
  }
}

class Module {
  private readonly types: string[] = [];
  private readonly typeBytes: number[][] = [];
  private readonly imports: { mod: string; field: string; type: number }[] = [];
  private readonly funcs: { type: number; body: Body | null; exported: string | null; name: string }[] = [];
  readonly globals: { type: number; exported: string | null }[] = [];
  pages = 1;
  readonly data: { offset: number; bytes: Uint8Array }[] = [];
  private defining = false;

  type(params: number[], results: number[]): number {
    const key = `${params.join(',')}:${results.join(',')}`;
    let i = this.types.indexOf(key);
    if (i < 0) {
      i = this.types.length;
      this.types.push(key);
      const b = [0x60];
      uleb(b, params.length);
      b.push(...params);
      uleb(b, results.length);
      b.push(...results);
      this.typeBytes.push(b);
    }
    return i;
  }

  // The block type of a value of a kind.
  blockType(k: Kind): number[] {
    if (k === 'i32') return [T_I32];
    if (k === 'i64') return [T_I64];
    const b: number[] = [];
    sleb(b, BigInt(this.type([], [T_I64, T_I64])));
    return b;
  }

  import(mod: string, field: string, params: number[], results: number[]): number {
    if (this.defining) throw new Error('imports come before functions');
    this.imports.push({ mod, field, type: this.type(params, results) });
    return this.imports.length - 1;
  }

  // Declares a function, to be given its body later; returns its index.
  // Its name (in the module's name section, for profilers) is made of a letter and a number, or a word of this file.
  declare(name: string, params: number[], results: number[], exported: string | null = null): number {
    this.defining = true;
    this.funcs.push({ type: this.type(params, results), body: null, exported, name });
    return this.imports.length + this.funcs.length - 1;
  }

  define(index: number, body: Body): void {
    this.funcs[index - this.imports.length].body = body;
  }

  global(type: number, exported: string | null): number {
    this.globals.push({ type, exported });
    return this.globals.length - 1;
  }

  bytes(): Uint8Array {
    const out = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
    const vec = (items: number[][]): number[] => {
      const b: number[] = [];
      uleb(b, items.length);
      for (const x of items) append(b, x);
      return b;
    };
    section(out, 1, vec(this.typeBytes));
    section(out, 2, vec(this.imports.map((x) => { const b: number[] = []; name(b, x.mod); name(b, x.field); b.push(0x00); uleb(b, x.type); return b; })));
    section(out, 3, vec(this.funcs.map((f) => { const b: number[] = []; uleb(b, f.type); return b; })));
    const memory = [0x01];
    uleb(memory, this.pages);
    uleb(memory, this.pages);
    section(out, 5, vec([memory]));
    section(out, 6, vec(this.globals.map((g) => (g.type === T_I32 ? [T_I32, 0x01, 0x41, 0x00, 0x0b] : [T_I64, 0x01, 0x42, 0x00, 0x0b]))));
    const exports: number[][] = [];
    const exp = (n: string, kind: number, i: number): void => { const b: number[] = []; name(b, n); b.push(kind); uleb(b, i); exports.push(b); };
    exp('memory', 0x02, 0);
    this.funcs.forEach((f, i) => { if (f.exported) exp(f.exported, 0x00, this.imports.length + i); });
    this.globals.forEach((g, i) => { if (g.exported) exp(g.exported, 0x03, i); });
    section(out, 7, vec(exports));
    section(out, 10, vec(this.funcs.map((f) => {
      const body = f.body!;
      const b: number[] = [];
      const runs: [number, number][] = [];
      for (const t of body.locals) {
        if (runs.length && runs[runs.length - 1][1] === t) runs[runs.length - 1][0]++;
        else runs.push([1, t]);
      }
      uleb(b, runs.length);
      for (const [n, t] of runs) { uleb(b, n); b.push(t); }
      append(b, body.code);
      b.push(0x0b);
      const sized: number[] = [];
      uleb(sized, b.length);
      append(sized, b);
      return sized;
    })));
    section(out, 11, vec(this.data.map((s) => {
      const b = [0x00, 0x41];
      sleb(b, BigInt(s.offset));
      b.push(0x0b);
      uleb(b, s.bytes.length);
      append(b, s.bytes);
      return b;
    })));
    // The name section: the names of the functions.
    const names: number[] = [];
    name(names, 'name');
    const fnNames = vec(this.funcs.map((f, i) => { const b: number[] = []; uleb(b, this.imports.length + i); name(b, f.name); return b; }));
    names.push(0x01);
    uleb(names, fnNames.length);
    append(names, fnNames);
    section(out, 0, names);
    return Uint8Array.from(out);
  }
}

// ----- the operations on pairs that the host computes ----------------------------------------------------------

// The operations of the import `wide`: (op, a, b, w) -> a pair; `wide_test`: (op, a, b, w) -> an i32.
const WIDE = { add: 0, sub: 1, mul: 2, divu: 3, remu: 4, shl: 5, shr: 6, sar: 7, neg: 8, sext: 9 } as const;
const WIDE_TEST = { ltu: 0, leu: 1, lts: 2, les: 3 } as const;

const pairValue = (lo: bigint, hi: bigint): bigint => (BigInt.asUintN(64, hi) << 64n) | BigInt.asUintN(64, lo);

function wide(op: number, alo: bigint, ahi: bigint, blo: bigint, bhi: bigint, w: number): bigint[] {
  const a = pairValue(alo, ahi);
  const b = pairValue(blo, bhi);
  const m = maskOf(w);
  const bw = BigInt(w);
  const signed = (x: bigint, width: bigint): bigint => BigInt.asIntN(Number(width), x);
  let r: bigint;
  switch (op) {
    case WIDE.add: r = (a + b) & m; break;
    case WIDE.sub: r = (a - b) & m; break;
    case WIDE.mul: r = (a * b) & m; break;
    case WIDE.divu: r = b === 0n ? m : a / b; break;
    case WIDE.remu: r = b === 0n ? a : a % b; break;
    case WIDE.shl: r = b >= bw ? 0n : (a << b) & m; break;
    case WIDE.shr: r = b >= bw ? 0n : a >> b; break;
    case WIDE.sar: r = (signed(a, bw) >> (b >= bw ? bw : b)) & m; break;
    case WIDE.neg: r = -a & m; break;
    case WIDE.sext: r = signed(a, b) & m; break; // b: the width of a
    default: throw new Error(`no wide operation ${op}`);
  }
  return [s64(BigInt.asUintN(64, r)), s64(r >> 64n)];
}

function wideTest(op: number, alo: bigint, ahi: bigint, blo: bigint, bhi: bigint, w: number): number {
  const a = pairValue(alo, ahi);
  const b = pairValue(blo, bhi);
  const sa = BigInt.asIntN(w, a);
  const sb = BigInt.asIntN(w, b);
  switch (op) {
    case WIDE_TEST.ltu: return a < b ? 1 : 0;
    case WIDE_TEST.leu: return a <= b ? 1 : 0;
    case WIDE_TEST.lts: return sa < sb ? 1 : 0;
    case WIDE_TEST.les: return sa <= sb ? 1 : 0;
    default: throw new Error(`no wide test ${op}`);
  }
}

// ----- translation -----------------------------------------------------------------------------------------------

const DISPATCH_BITS = 12; // the widest match subject compiled to a table from each value to the index of its arm
const SWITCH_VALUES = 4096; // the most values a match of whole patterns may jump among by a table of branches
const TABLED_BITS = 12; // the most bits that the parameters of a fn compiled to a table of its results may have
const INLINE_SIZE = 40; // the largest routine (in statements and expression nodes) written in place of every call
// The largest routine written in place of its one call. A larger one stays a function of its own, so that no function
// of the module grows past what an engine compiles in bounded memory (a browser's worker has less than Node).
const ONCE_SIZE = 3000;

const bytesOf = (w: number): number => (w <= 8 ? 1 : w <= 16 ? 2 : w <= 32 ? 4 : 8);
const alignOf = (b: number): number => (b === 1 ? 0 : b === 2 ? 1 : b === 4 ? 2 : 3);
const LOAD: Record<string, number> = { '1i32': 0x2d, '2i32': 0x2f, '4i32': 0x28, '1i64': 0x31, '2i64': 0x33, '4i64': 0x35, '8i64': 0x29 };
const STORE: Record<string, number> = { '1i32': 0x3a, '2i32': 0x3b, '4i32': 0x36, '1i64': 0x3c, '2i64': 0x3d, '4i64': 0x3e, '8i64': 0x37 };

// Where the module keeps the state, for the executor.
export type Layout = {
  regs: string[][]; // each register's globals, by export name (low first)
  sigs: (string[] | bigint)[]; // each signal's globals (those of the signal it equals), or its constant value
  mems: { at: number; bytes: number }[]; // each memory's address and the bytes of each element
  stale: string; // the global that is 1 when the host has written a memory since the last settle
  changed: string; // the global whose bits the host sets when it writes a register, a memory or an input (Changes)
  hostWatch: number[];
};

export type WasmProgram = { bytes: Uint8Array; layout: Layout };

type Place = { k: 'g'; g: number[] } | { k: 'c'; v: bigint };

class Generator {
  private readonly d: I.Design;
  private readonly a: Analysis;
  private readonly m = new Module();
  private readonly regG: number[][];
  private readonly sigPlace: Place[];
  private readonly epoch: number[] = [];
  private readonly E: number;
  private readonly stale: number;
  private readonly changed: number;
  private readonly changes: Changes;
  private order: Step[] | null = null;
  private readonly memAt: number[] = [];
  private readonly tabAt: number[] = [];
  private readonly qAt: number[] = [];
  private top = 0; // the next free address of the linear memory
  private readonly fnF: number[] = []; // the function that a call of each fn calls
  private readonly fnH: number[] = []; // the function that computes each tabled or remembering fn
  private readonly procF: number[] = [];
  private readonly tickF: number[] = [];
  private readonly getter: number[] = [];
  private readonly fWide: number;
  private readonly fWideTest: number;
  private readonly fVisit: number;
  private readonly tabled: boolean[];
  private readonly remembers: boolean[];
  private readonly memo: { args: number[][]; result: number[]; have: number }[] = [];
  private readonly fixedG = new Map<string, { g: number[]; e: I.Expr }>();
  // While generating one function:
  private b: Body = new Body(0);
  private localIdx: number[][] = []; // each IR local's wasm locals (low first)
  private localWidths: number[] = [];
  private raw = false; // while generating the code of a fixed value or a pure fn
  private shared: Set<I.Expr> | null = null;
  private hoisted = new Map<I.Expr, number[]>();
  private retTo: object | null = null; // the block that a return leaves, in a routine written in place of its call
  private readonly inlined = new Set<I.Routine>(); // the routines being written in place, which do not write themselves
  private readonly inlineFn: boolean[];
  private readonly inlineProc: boolean[];

  constructor(d: I.Design) {
    this.d = d;
    const a = new Analysis(d);
    this.a = a;
    const m = this.m;
    for (const x of d.mems) if (x.width > 64) throw new Unsupported(`a memory of ${x.width}-bit elements (${x.path})`);
    for (const x of d.tables) if (x.width > 64) throw new Unsupported(`a table of ${x.width}-bit values`);
    this.fWide = m.import('env', 'wide', [T_I32, T_I64, T_I64, T_I64, T_I64, T_I32], [T_I64, T_I64]);
    this.fWideTest = m.import('env', 'wide_test', [T_I32, T_I64, T_I64, T_I64, T_I64, T_I32], [T_I32]);
    this.fVisit = m.import('env', 'visit', [T_I32], [T_I32]);
    const globals = (w: number, prefix: string): number[] => typesOf(kindOf(w)).map((t, j) => m.global(t, `${prefix}${j ? 'h' : ''}`));
    this.regG = d.regs.map((r, i) => globals(r.width, `r${i}`));
    const own: (number[] | null)[] = d.signals.map((s, k) => (a.ownValue(k) || !d.comb.some((c) => c.signal === k) ? globals(s.width, `s${k}`) : null));
    this.sigPlace = d.signals.map((_, k) => {
      const t = a.target[k];
      const c = a.constant[t];
      if (c !== null) return { k: 'c', v: c };
      return { k: 'g', g: own[t] ?? own[k]! };
    });
    // The settle's count (E) and the count at which each lazy signal was last computed: 64 bits, which never wrap.
    d.signals.forEach((_, k) => { if (a.lazy[k]) this.epoch[k] = m.global(T_I64, null); });
    this.E = m.global(T_I64, null);
    this.stale = m.global(T_I32, 'stale');
    this.changed = m.global(T_I64, 'changed');
    this.changes = new Changes(a);
    // The linear memory: memories, tables, dispatch tables and the tables of tabled fns, each aligned to 8 bytes.
    for (const x of d.mems) this.memAt.push(this.alloc(bytesOf(x.width) * x.size));
    for (const t of d.tables) {
      const b = bytesOf(t.width);
      const at = this.alloc(b * t.values.length);
      this.tabAt.push(at);
      const buf = new Uint8Array(b * t.values.length);
      const view = new DataView(buf.buffer);
      t.values.forEach((v, i) => {
        if (b === 1) view.setUint8(i, Number(v));
        else if (b === 2) view.setUint16(i * 2, Number(v), true);
        else if (b === 4) view.setUint32(i * 4, Number(v), true);
        else view.setBigUint64(i * 8, v, true);
      });
      if (buf.length) m.data.push({ offset: at, bytes: buf });
    }
    this.tabled = d.fns.map((_, i) => this.isTabled(i));
    this.remembers = d.fns.map((_, i) => !this.tabled[i] && this.isRemembering(i));
    // The routines written in place of their calls: small ones, and those called from one place up to ONCE_SIZE.
    const fnCalls = d.fns.map(() => 0);
    const procCalls = d.procs.map(() => 0);
    const countCalls = (e: I.Expr): void => {
      if (e.k === 'call') fnCalls[e.fn]++;
      forChildren(e, countCalls);
    };
    const countBody = (body: I.Stmt[]): void => {
      expressions(body, countCalls);
      statements(body, (st) => { if (st.k === 'proc') procCalls[st.proc]++; });
    };
    [...d.fns, ...d.procs, ...d.ticks].forEach((r) => countBody(r.body));
    d.comb.forEach((c) => countCalls(c.value));
    // A routine's size once the routines written in place in it are: a routine called from one place is written in
    // place only while that size is at most ONCE_SIZE.
    const fnIn: (boolean | null)[] = d.fns.map(() => null);
    const procIn: (boolean | null)[] = d.procs.map(() => null);
    const grown = new Map<I.Routine, number>();
    const expanded = (r: I.Routine): number => {
      let n = grown.get(r);
      if (n !== undefined) return n;
      n = 0;
      statements(r.body, (st) => {
        n!++;
        if (st.k === 'proc' && procInPlace(st.proc)) n! += expanded(d.procs[st.proc]);
      });
      expressions(r.body, function visit(e: I.Expr): void {
        n!++;
        if (e.k === 'call' && fnInPlace(e.fn)) n! += expanded(d.fns[e.fn]);
        forChildren(e, visit);
      });
      grown.set(r, n);
      return n;
    };
    const inPlace = (calls: number, r: I.Routine): boolean => bodySize(r.body) <= INLINE_SIZE || (calls === 1 && expanded(r) <= ONCE_SIZE);
    const fnInPlace = (i: number): boolean => (fnIn[i] ??= !this.tabled[i] && !this.remembers[i] && inPlace(fnCalls[i], d.fns[i]));
    const procInPlace = (i: number): boolean => (procIn[i] ??= inPlace(procCalls[i], d.procs[i]));
    this.inlineFn = d.fns.map((_, i) => fnInPlace(i));
    this.inlineProc = d.procs.map((_, i) => procInPlace(i));
    // Functions, in a fixed order, so that every call knows its callee's index.
    const sig = (r: I.Routine): number[] => r.params.flatMap((w) => typesOf(kindOf(w)));
    d.fns.forEach((r, i) => {
      const res = typesOf(kindOf(fnWidth(r)));
      if (this.tabled[i] || this.remembers[i]) this.fnH[i] = m.declare(`H${i}`, sig(r), res);
      this.fnF[i] = m.declare(`F${i}`, sig(r), res);
      if (this.tabled[i]) {
        const bits = r.params.reduce((n, w) => n + w, 0);
        this.qAt[i] = this.alloc(bytesOf(fnWidth(r)) * 2 ** bits);
      }
    });
    d.procs.forEach((r, i) => this.procF.push(m.declare(`P${i}`, sig(r), [])));
    d.ticks.forEach((_, i) => this.tickF.push(m.declare(`B${i}`, [], [])));
    d.comb.forEach((c) => { if (a.lazy[c.signal]) this.getter[c.signal] = m.declare(`G${c.signal}`, [], typesOf(kindOf(d.signals[c.signal].width))); });
  }

  private alloc(bytes: number): number {
    const at = this.top;
    this.top = Math.ceil((this.top + bytes) / 8) * 8;
    return at;
  }

  program(): WasmProgram {
    const d = this.d;
    const m = this.m;
    const fSettleNeeded = m.declare('settleNeeded', [], []);
    const fSettleRest = m.declare('settleRest', [], []);
    const fSettle = m.declare('settle', [], [], 'settle');
    const fRefresh = m.declare('refresh', [], []);
    const fClock = m.declare('clock', [], [], 'clock');
    const fRun = m.declare('run', [T_I32], [T_I32], 'run');
    const fSettleHost = m.declare('settleHost', [], []);
    const fRunHost = m.declare('runHost', [T_I32], [T_I32], 'runHost');
    const fInit = m.declare('init', [], [], 'init');
    d.fns.forEach((r, i) => {
      this.raw = this.a.pure[i];
      if (this.tabled[i]) {
        this.routine(this.fnH[i], r, fnWidth(r));
        this.tableLookup(i, r);
      } else if (this.remembers[i]) {
        this.routine(this.fnH[i], r, fnWidth(r));
        this.rememberer(i, r);
      } else {
        this.routine(this.fnF[i], r, fnWidth(r));
      }
      this.raw = false;
    });
    d.procs.forEach((r, i) => this.routine(this.procF[i], r, null));
    d.ticks.forEach((t, i) => this.routine(this.tickF[i], { name: t.instance, params: [], locals: t.locals, body: t.body }, null));
    this.begin(0);
    this.settleNeeded(fRefresh);
    m.define(fSettleNeeded, this.b);
    this.settle(fSettleRest);
    this.begin(0);
    this.b.call(fSettleNeeded);
    this.b.call(fSettleRest);
    m.define(fSettle, this.b);
    this.begin(0);
    this.clock();
    m.define(fClock, this.b);
    this.run(fRun, fSettle, fRefresh, fSettleRest);
    this.settleHost(fSettleHost);
    this.run(fRunHost, fSettle, fRefresh, fSettleHost);
    this.refresh(fRefresh);
    this.init(fInit);
    m.pages = Math.max(1, Math.ceil(this.top / 65536));
    const exportName = (g: number): string => this.m.globals[g].exported!;
    return {
      bytes: m.bytes(),
      layout: {
        regs: this.regG.map((g) => g.map(exportName)),
        sigs: this.sigPlace.map((p) => (p.k === 'c' ? p.v : p.g.map(exportName))),
        mems: d.mems.map((x, i) => ({ at: this.memAt[i], bytes: bytesOf(x.width) })),
        stale: 'stale',
        changed: 'changed',
        hostWatch: this.a.hostWatch,
      },
    };
  }

  // Starts the body of a function with `params` wasm parameters.
  private begin(params: number): void {
    this.b = new Body(params);
  }

  // Whether a fn is compiled to a table of its results (as in compile.ts): its result depends only on its arguments,
  // it reads no memory, its result is at most 32 bits, and its parameters have at most TABLED_BITS bits together, or
  // the rewriting of the Design asks for its table (tabulate.ts).
  private isTabled(i: number): boolean {
    const seen = new Set<number>();
    const noMemory = (j: number): boolean => {
      if (seen.has(j)) return true;
      seen.add(j);
      let ok = this.a.pure[j];
      const visit = (e: I.Expr): void => {
        if (e.k === 'mem') ok = false;
        if (e.k === 'call' && !noMemory(e.fn)) ok = false;
        forChildren(e, visit);
      };
      expressions(this.d.fns[j].body, visit);
      return ok;
    };
    const r = this.d.fns[i];
    const bits = r.params.reduce((n, w) => n + w, 0);
    return bits > 0 && (bits <= TABLED_BITS || r.tabled === true) && fnWidth(r) <= 32 && noMemory(i);
  }

  // Whether a fn keeps its last arguments and result: it is pure, its parameters are at most 32 bits, and it computes
  // on pairs, whose operations the host computes.
  private isRemembering(i: number): boolean {
    const r = this.d.fns[i];
    if (!this.a.pure[i] || !r.params.every((w) => w <= 32)) return false;
    let wide = r.locals.some((w) => w > 64);
    expressions(r.body, function visit(e: I.Expr): void {
      if (e.w > 64) wide = true;
      forChildren(e, visit);
    });
    return wide;
  }

  // ----- routines ------------------------------------------------------------------------------------------------

  private routine(f: number, r: I.Routine, ret: number | null): void {
    const params = r.params.flatMap((w) => typesOf(kindOf(w)));
    this.begin(params.length);
    this.retTo = null;
    this.localWidths = r.locals;
    this.localIdx = [];
    let at = 0;
    r.params.forEach((w, i) => {
      const n = typesOf(kindOf(w)).length;
      this.localIdx[i] = Array.from({ length: n }, (_, j) => at + j);
      at += n;
    });
    for (let i = r.params.length; i < r.locals.length; i++) this.localIdx[i] = this.b.locs(kindOf(r.locals[i]));
    this.block(r.body, ret);
    if (ret !== null) this.zero(kindOf(ret));
    this.m.define(f, this.b);
  }

  private tableLookup(i: number, r: I.Routine): void {
    this.begin(r.params.length);
    this.lookupFrom(i, r, r.params.map((_, k) => k));
    this.m.define(this.fnF[i], this.b);
  }

  // A tabled fn's result, in place of a call, from its arguments on the stack.
  private lookup(i: number, r: I.Routine): void {
    const ls = r.params.map(() => this.b.local(T_I32));
    [...ls].reverse().forEach((x) => this.b.set(x));
    this.lookupFrom(i, r, ls);
  }

  // The result of a tabled fn, from its arguments in the locals `args`.
  private lookupFrom(i: number, r: I.Routine, args: number[]): void {
    const w = fnWidth(r);
    const b = bytesOf(w);
    let shift = 0;
    let first = true;
    for (let k = r.params.length - 1; k >= 0; k--) {
      this.b.get(args[k]);
      if (shift) { this.b.i32(shift); this.b.op(0x74); }
      if (!first) this.b.op(0x72);
      first = false;
      shift += r.params[k];
    }
    if (b > 1) { this.b.i32(alignOf(b)); this.b.op(0x74); }
    this.b.mem(LOAD[`${b}i32`], alignOf(b), this.qAt[i]);
  }

  private rememberer(i: number, r: I.Routine): void {
    const m = this.m;
    const k = kindOf(fnWidth(r));
    const memo = {
      args: r.params.map(() => [m.global(T_I32, null)]),
      result: typesOf(k).map((t) => m.global(t, null)),
      have: m.global(T_I32, null),
    };
    this.memo[i] = memo;
    this.begin(r.params.length);
    const b = this.b;
    b.gget(memo.have);
    r.params.forEach((_, j) => { b.get(j); b.gget(memo.args[j][0]); b.op(0x46, 0x71); });
    b.if();
    memo.result.forEach((g) => b.gget(g));
    b.op(0x0f);
    b.end();
    r.params.forEach((_, j) => { b.get(j); b.gset(memo.args[j][0]); });
    r.params.forEach((_, j) => b.get(j));
    b.call(this.fnH[i]);
    [...memo.result].reverse().forEach((g) => b.gset(g));
    b.i32(1);
    b.gset(memo.have);
    memo.result.forEach((g) => b.gget(g));
    m.define(this.fnF[i], b);
  }

  // Fills the tables of the tabled fns, each after those of the fns it calls.
  private init(f: number): void {
    this.begin(0);
    const filled = new Set<number>();
    const fill = (i: number): void => {
      if (filled.has(i)) return;
      filled.add(i);
      callees(this.d.fns[i].body).forEach((j) => { if (this.tabled[j]) fill(j); });
      const r = this.d.fns[i];
      const bits = r.params.reduce((n, w) => n + w, 0);
      const b = this.b;
      const x = b.local(T_I32);
      const out = b.block();
      const loop = b.loop();
      b.get(x);
      b.i32(2 ** bits);
      b.op(0x4f); // ge_u
      b.brIf(out);
      // The address, then the result for the arguments taken from x's bits (the first parameter the highest).
      b.get(x);
      if (bytesOf(fnWidth(r)) > 1) { b.i32(alignOf(bytesOf(fnWidth(r)))); b.op(0x74); }
      let shift = bits;
      for (const w of r.params) {
        shift -= w;
        b.get(x);
        if (shift) { b.i32(shift); b.op(0x76); }
        b.i32(maskOf(w));
        b.op(0x71);
      }
      b.call(this.fnH[i]);
      b.mem(STORE[`${bytesOf(fnWidth(r))}i32`], alignOf(bytesOf(fnWidth(r))), this.qAt[i]);
      b.get(x);
      b.i32(1);
      b.op(0x6a);
      b.set(x);
      b.br(loop);
      b.end();
      b.end();
    };
    this.d.fns.forEach((_, i) => { if (this.tabled[i]) fill(i); });
    this.m.define(f, this.b);
  }

  // ----- the settle ----------------------------------------------------------------------------------------------

  // The code of settleNeeded, written into the function being generated: every signal that the clock phase may read
  // in this tick (each guarded one only when its guard holds), with each expression that comb assignments share
  // computed once.
  private settleNeeded(fRefresh: number): void {
    const d = this.d;
    const a = this.a;
    const counts = new Map<I.Expr, number>();
    const count = (e: I.Expr): void => {
      const n = counts.get(e) ?? 0;
      counts.set(e, n + 1);
      if (n > 0) return;
      forChildren(e, count);
    };
    for (const c of d.comb) count(c.value);
    const guard = guards(a);
    this.localWidths = [];
    this.localIdx = [];
    this.shared = new Set([...counts].filter(([e, n]) => n > 1 && !isLeaf(e)).map(([e]) => e));
    this.hoisted = new Map();
    const b = this.b;
    b.gget(this.stale);
    b.if();
    b.call(fRefresh);
    b.end();
    b.gget(this.E);
    b.i64(1);
    b.op(0x7c);
    b.gset(this.E);
    // The tests that the signal being computed is inside of, the outermost first.
    const open: { test: string; outer: Map<I.Expr, number[]> }[] = [];
    const close = (n: number): void => {
      while (open.length > n) {
        b.end();
        this.hoisted = open.pop()!.outer;
      }
    };
    const kept = this.changes.signals;
    const since = b.local(T_I64);
    b.gget(this.changed);
    b.set(since);
    b.i64(0);
    b.gset(this.changed);
    this.order ??= settleOrder(a, guard, kept);
    for (const step of this.order) {
      const { signal, value, guard: g, mask } = step;
      const tests = testsOf(step);
      close(shared(tests, open.map((o) => o.test)));
      for (let i = open.length; i < tests.length; i++) {
        if (mask !== null) {
          b.get(since);
          b.i64(mask);
          b.op(0x83, 0x50, 0x45); // and, eqz, eqz
        } else {
          this.guardTest([g[i]]);
        }
        b.if();
        open.push({ test: tests[i], outer: this.hoisted });
        this.hoisted = new Map(this.hoisted);
      }
      this.hoist(value);
      this.expr(value);
      this.storeSig(signal);
    }
    close(0);
    this.shared = null;
    this.hoisted = new Map();
  }

  // settleRest: the guarded signals whatever their guards, after the lazy signals are made to be computed again; and
  // the lazy signals' getters.
  private settle(fRest: number): void {
    const d = this.d;
    const a = this.a;
    const guard = guards(a);
    const guarded = d.comb.filter((c) => a.ownValue(c.signal) && !a.fixedSig[c.signal] && !a.lazy[c.signal] && (guard[c.signal]?.length ?? 0) > 0);
    this.shared = null;
    this.hoisted = new Map();
    this.begin(0);
    if (guarded.length) {
      this.b.gget(this.E);
      this.b.i64(1);
      this.b.op(0x7c);
      this.b.gset(this.E);
    }
    for (const c of guarded) {
      this.expr(c.value);
      this.storeSig(c.signal);
    }
    for (const c of d.comb) {
      if (!a.lazy[c.signal]) continue;
      this.b.call(this.getter[c.signal]);
      for (let j = 0; j < typesOf(kindOf(d.signals[c.signal].width)).length; j++) this.b.op(0x1a);
    }
    this.m.define(fRest, this.b);
    // The lazy signals' getters.
    for (const c of d.comb) {
      const k = c.signal;
      if (!a.lazy[k]) continue;
      this.begin(0);
      this.localIdx = [];
      const g = (this.sigPlace[k] as { g: number[] }).g;
      this.b.gget(this.epoch[k]);
      this.b.gget(this.E);
      this.b.op(0x52); // ne
      this.b.if();
      this.b.gget(this.E);
      this.b.gset(this.epoch[k]);
      this.expr(c.value);
      [...g].reverse().forEach((x) => this.b.gset(x));
      this.b.end();
      g.forEach((x) => this.b.gget(x));
      this.m.define(this.getter[k], this.b);
    }
  }

  // settleHost: what settleRest computes that the host's reads in a visit (hostReads) depend on: the guarded signals
  // that those signals' values read, at any depth, whatever their guards, after the lazy signals are made to be
  // computed again; and the getters of the lazy signals among those that the host reads.
  private settleHost(f: number): void {
    const d = this.d;
    const a = this.a;
    const guard = guards(a);
    const reads = new Set(hostReads(d).map((s) => a.target[s]));
    const value = new Map(d.comb.map((c) => [c.signal, c.value]));
    const cone = new Set<number>();
    const fnsSeen = new Set<number>();
    const pending = [...reads];
    const scan = (e: I.Expr): void => {
      if (e.k === 'sig') pending.push(a.target[e.slot]);
      if (e.k === 'call' && !fnsSeen.has(e.fn)) {
        fnsSeen.add(e.fn);
        expressions(d.fns[e.fn].body, scan);
      }
      forChildren(e, scan);
    };
    while (pending.length > 0) {
      const k = pending.pop()!;
      if (cone.has(k)) continue;
      cone.add(k);
      const v = value.get(k);
      if (v) scan(v);
    }
    const guarded = d.comb.filter((c) => cone.has(c.signal) && a.ownValue(c.signal) && !a.fixedSig[c.signal] && !a.lazy[c.signal] && (guard[c.signal]?.length ?? 0) > 0);
    this.shared = null;
    this.hoisted = new Map();
    this.begin(0);
    if (guarded.length) {
      this.b.gget(this.E);
      this.b.i64(1);
      this.b.op(0x7c);
      this.b.gset(this.E);
    }
    for (const c of guarded) {
      this.expr(c.value);
      this.storeSig(c.signal);
    }
    for (const c of d.comb) {
      if (!a.lazy[c.signal] || !reads.has(c.signal)) continue;
      this.b.call(this.getter[c.signal]);
      for (let j = 0; j < typesOf(kindOf(d.signals[c.signal].width)).length; j++) this.b.op(0x1a);
    }
    this.m.define(f, this.b);
  }

  private storeSig(k: number): void {
    const g = (this.sigPlace[k] as { g: number[] }).g;
    [...g].reverse().forEach((x) => this.b.gset(x));
  }

  // The condition that every literal holds, as an i32.
  private guardTest(g: Literal[]): void {
    g.forEach((l, i) => {
      const w = l.reg ? this.d.regs[l.slot].width : this.d.signals[l.slot].width;
      const k = kindOf(w);
      if (l.reg) this.regG[l.slot].forEach((x) => this.b.gget(x));
      else this.sigValue(l.slot, true);
      this.constant(l.value, k);
      this.eq(k);
      if (i > 0) this.b.op(0x71);
    });
  }

  // Recomputes every fixed signal (in comb order) and then every fixed expression; forgets the remembered results.
  private refresh(f: number): void {
    this.begin(0);
    this.localIdx = [];
    this.localWidths = [];
    this.raw = true;
    for (const c of this.d.comb) {
      const p = this.sigPlace[c.signal];
      if (p.k === 'g' && this.a.ownValue(c.signal) && this.a.fixedSig[c.signal]) {
        this.expr(c.value);
        this.storeSig(c.signal);
      }
    }
    for (const { g, e } of this.fixedG.values()) {
      this.expr(e);
      [...g].reverse().forEach((x) => this.b.gset(x));
    }
    this.raw = false;
    for (const mm of this.memo) {
      if (!mm) continue;
      this.b.i32(0);
      this.b.gset(mm.have);
    }
    this.b.i32(0);
    this.b.gset(this.stale);
    this.m.define(f, this.b);
  }

  // run(ticks): settles each tick (only what the clock phase needs, except in the last tick), and when a frame or
  // strobe signal of the host is 1, completes the settle and calls visit(n); clocks the tick; returns the ticks run.
  private run(f: number, fSettle: number, fRefresh: number, fRest: number): void {
    this.begin(1);
    const b = this.b;
    const n = b.local(T_I32);
    const done = b.block();
    const next = b.loop();
    b.get(n); b.get(0); b.op(0x4f); b.brIf(done);
    b.get(n); b.get(0); b.i32(1); b.op(0x6b); b.op(0x46);
    b.if(); b.call(fSettle); b.else(); this.settleNeeded(fRefresh); b.end();
    if (this.a.hostWatch.length) {
      this.a.hostWatch.forEach((s, i) => {
        const k = kindOf(this.d.signals[s].width);
        this.sigValue(s, true);
        this.constant(1n, k);
        this.eq(k);
        if (i > 0) b.op(0x72);
      });
      b.if();
      b.call(fRest);
      b.get(n); b.call(this.fVisit);
      b.if(); this.clock(); b.get(n); b.i32(1); b.op(0x6a); b.op(0x0f); b.end();
      b.end();
    }
    this.clock();
    b.get(n); b.i32(1); b.op(0x6a); b.set(n);
    b.br(next);
    b.end();
    b.end();
    b.get(n);
    this.m.define(f, b);
  }

  // The code of the clock phase, written into the function being generated: every tick body, in order.
  private clock(): void {
    for (const t of this.d.ticks) this.inline({ name: t.instance, params: [], locals: t.locals, body: t.body }, [], null, false);
  }

  // Writes a routine in place of a call of it: its arguments into new locals, then its body in a block that its
  // returns leave (with the value, for a fn). Every local that the body may read before writing it is set to 0 first,
  // as at a call.
  private inline(r: I.Routine, args: I.Expr[], ret: number | null, raw: boolean): void {
    const b = this.b;
    const params = r.params.map((w, i) => {
      const k = kindOf(w);
      this.exprAs(args[i], k);
      const ls = b.locs(k);
      [...ls].reverse().forEach((x) => b.set(x));
      return ls;
    });
    const saved = { localIdx: this.localIdx, localWidths: this.localWidths, retTo: this.retTo, raw: this.raw };
    this.localIdx = params;
    for (let i = r.params.length; i < r.locals.length; i++) this.localIdx[i] = b.locs(kindOf(r.locals[i]));
    readBeforeWritten(r.body, r.locals, r.params.length).forEach((early, i) => {
      if (!early || i < r.params.length) return;
      this.zero(kindOf(r.locals[i]));
      [...this.localIdx[i]].reverse().forEach((x) => b.set(x));
    });
    this.localWidths = r.locals;
    this.raw = raw;
    this.inlined.add(r);
    const k = ret === null ? null : kindOf(ret);
    this.retTo = b.block(k ? this.m.blockType(k) : [0x40]);
    this.block(r.body, ret);
    if (k) this.zero(k);
    b.end();
    this.inlined.delete(r);
    Object.assign(this, saved);
  }

  // ----- statements ----------------------------------------------------------------------------------------------

  private block(body: I.Stmt[], ret: number | null): void {
    let marked = false; // whether the writes from here to the next statement that may return are noted
    body.forEach((s, i) => {
      if (s.k === 'set' && !marked) {
        let mask = 0n;
        for (let j = i; j < body.length && !mayReturn(body[j]); j++) {
          const st = body[j];
          if (st.k === 'set') mask |= this.changes.of(st.place);
        }
        if (mask) {
          this.b.gget(this.changed);
          this.b.i64(mask);
          this.b.op(0x84);
          this.b.gset(this.changed);
        }
        marked = true;
      }
      if (mayReturn(s)) marked = false;
      this.stmt(s, ret);
    });
  }

  private stmt(s: I.Stmt, ret: number | null): void {
    const b = this.b;
    switch (s.k) {
      case 'set': this.set(s); return;
      case 'if':
        this.test(s.cond);
        b.if();
        this.block(s.then, ret);
        if (s.else.length) { b.else(); this.block(s.else, ret); }
        b.end();
        return;
      case 'match': this.match(s, ret); return;
      case 'for': {
        const w = this.localWidths[s.local];
        const k = kindOf(w);
        if (k === 'pair') throw new Unsupported('a loop over a local of more than 64 bits');
        const counter = b.local(typesOf(k)[0]);
        const c = (v: bigint): void => (k === 'i32' ? b.i32(v) : b.i64(v));
        c(s.from);
        b.set(counter);
        const out = b.block();
        const loop = b.loop();
        b.get(counter);
        c(s.to);
        b.op(k === 'i32' ? 0x4f : 0x5a); // ge_u
        b.brIf(out);
        if (s.until) { this.test(s.until); b.brIf(out); }
        b.get(counter);
        b.set(this.localIdx[s.local][0]);
        this.block(s.body, ret);
        b.get(counter);
        c(1n);
        b.op(k === 'i32' ? 0x6a : 0x7c);
        b.set(counter);
        b.br(loop);
        b.end();
        b.end();
        return;
      }
      case 'proc': {
        const r = this.d.procs[s.proc];
        if (this.inlineProc[s.proc] && !this.inlined.has(r)) { this.inline(r, s.args, null, false); return; }
        s.args.forEach((x, i) => this.exprAs(x, kindOf(r.params[i])));
        b.call(this.procF[s.proc]);
        return;
      }
      case 'return':
        if (s.value) this.exprAs(s.value, kindOf(ret!));
        if (this.retTo) b.br(this.retTo); else b.op(0x0f);
        return;
    }
  }

  // The value to store at a place whose width is pw: v, or, for a part of it, the old value with the bits of the
  // field replaced. `old` pushes the place's value.
  private merged(s: I.Stmt & { k: 'set' }, pw: number, old: () => void): void {
    const k = kindOf(pw);
    if (s.lo === 0 && s.w === pw) {
      this.exprAs(s.value, k);
      return;
    }
    const keep = maskOf(pw) ^ (maskOf(s.w) << BigInt(s.lo));
    old();
    this.constant(keep, k);
    this.logic(k, 'and');
    this.exprAs(s.value, k);
    this.shlConst(k, s.lo, pw);
    this.logic(k, 'or');
  }

  private set(s: I.Stmt & { k: 'set' }): void {
    const b = this.b;
    const p = s.place;
    if (p.k === 'local') {
      const pw = this.localWidths[p.slot];
      const ls = this.localIdx[p.slot];
      this.merged(s, pw, () => ls.forEach((x) => b.get(x)));
      [...ls].reverse().forEach((x) => b.set(x));
      return;
    }
    if (p.k === 'reg') {
      const pw = this.d.regs[p.slot].width;
      const gs = this.regG[p.slot];
      this.merged(s, pw, () => gs.forEach((x) => b.gget(x)));
      [...gs].reverse().forEach((x) => b.gset(x));
      return;
    }
    // A write past the end of a memory changes nothing.
    const mem = this.d.mems[p.slot];
    const k = kindOf(mem.width);
    const eb = bytesOf(mem.width);
    const at = this.memAt[p.slot];
    const addr = b.local(T_I32);
    const store = (): void => {
      b.get(addr);
      this.merged(s, mem.width, () => { b.get(addr); b.mem(LOAD[`${eb}${k}`], alignOf(eb), at); });
      b.mem(STORE[`${eb}${k}`], alignOf(eb), at);
    };
    this.index(p.index, mem.size, eb, addr, store);
  }

  // Computes an index into `addr` (scaled to bytes) and runs `then` when it is below `size`; with `otherwise`, the
  // two leave a value of kind `result`.
  private index(index: I.Expr, size: number, eb: number, addr: number, then: () => void, otherwise?: () => void, result?: Kind): void {
    const b = this.b;
    const scale = (): void => { if (eb > 1) { b.i32(alignOf(eb)); b.op(0x74); } };
    const bt = result ? this.m.blockType(result) : [0x40];
    if (index.k === 'const') {
      if (index.v < BigInt(size)) { b.i32(index.v * BigInt(eb)); b.set(addr); then(); } else otherwise?.();
      return;
    }
    const ik = kindOf(index.w);
    if (ik === 'i32') {
      this.expr(index);
      if (2 ** index.w <= size) {
        scale();
        b.set(addr);
        then();
        return;
      }
      const t = b.local(T_I32);
      b.tee(t);
      b.i32(size);
      b.op(0x49); // lt_u
      b.if(bt);
      b.get(t);
      scale();
      b.set(addr);
    } else if (ik === 'i64') {
      const t = b.local(T_I64);
      this.expr(index);
      b.tee(t);
      b.i64(size);
      b.op(0x54); // lt_u
      b.if(bt);
      b.get(t);
      b.op(0xa7);
      scale();
      b.set(addr);
    } else {
      const [lo, hi] = b.locs('pair');
      this.expr(index);
      b.set(hi);
      b.tee(lo);
      b.i64(size);
      b.op(0x54);
      b.get(hi);
      b.op(0x50); // eqz
      b.op(0x71);
      b.if(bt);
      b.get(lo);
      b.op(0xa7);
      scale();
      b.set(addr);
    }
    then();
    if (otherwise) { b.else(); otherwise(); }
    b.end();
  }

  private match(s: I.Stmt & { k: 'match' }, ret: number | null): void {
    const b = this.b;
    const w = s.subject.w;
    const k = kindOf(w);
    const full = maskOf(w);
    // The first arm that matches runs, so arms after one that matches every value never run.
    const arms: { patterns: I.Pattern[]; body: I.Stmt[]; all: boolean }[] = [];
    for (const arm of s.arms) {
      const all = arm.patterns.some((p) => p.care === 0n);
      arms.push({ patterns: arm.patterns, body: arm.body, all });
      if (all) break;
    }
    const v = b.locs(k);
    this.expr(s.subject);
    [...v].reverse().forEach((x) => b.set(x));
    if (arms.length === 0) return;
    const wholes = arms.every((a) => a.all || a.patterns.every((p) => p.care === full));
    const top = wholes ? Math.max(0, ...arms.flatMap((a) => (a.all ? [] : a.patterns.map((p) => Number(p.value))))) : 0;
    if (k === 'i32' && (w <= DISPATCH_BITS || (wholes && top < SWITCH_VALUES))) {
      // Nested blocks: a table of branches jumps to the block after which the arm's code follows.
      const out = b.block();
      const labels: object[] = [];
      for (let i = arms.length - 1; i >= 0; i--) labels[i] = b.block();
      const none = arms.findIndex((a) => a.all);
      if (w <= DISPATCH_BITS) {
        // A table from each value to the index of the arm that runs for it (arms.length: none).
        const n = 1 << w;
        const table = new Uint16Array(n).fill(arms.length);
        for (let x = 0; x < n; x++) {
          const i = arms.findIndex((a) => a.patterns.some((p) => (BigInt(x) & p.care) === p.value));
          if (i >= 0) table[x] = i;
        }
        const at = this.alloc(2 * n);
        this.m.data.push({ offset: at, bytes: new Uint8Array(table.buffer) });
        b.get(v[0]);
        b.i32(1);
        b.op(0x74);
        b.mem(LOAD['2i32'], 1, at);
        b.brTable(labels, out);
      } else {
        const targets: object[] = [];
        const otherwise = none >= 0 ? labels[none] : out;
        for (let x = 0; x <= top; x++) {
          const i = arms.findIndex((a) => a.patterns.some((p) => p.value === BigInt(x)) || a.all);
          targets.push(i >= 0 ? labels[i] : out);
        }
        b.get(v[0]);
        b.brTable(targets, otherwise);
      }
      for (let i = 0; i < arms.length; i++) {
        b.end();
        this.block(arms[i].body, ret);
        b.br(out);
      }
      b.end();
      return;
    }
    // A chain of tests.
    let depth = 0;
    for (const arm of arms) {
      if (arm.all) {
        this.block(arm.body, ret);
        break;
      }
      arm.patterns.forEach((p, i) => {
        v.forEach((x) => b.get(x));
        if (p.care !== full) { this.constant(p.care, k); this.logic(k, 'and'); }
        this.constant(p.value, k);
        this.eq(k);
        if (i > 0) b.op(0x72);
      });
      b.if();
      this.block(arm.body, ret);
      b.else();
      depth++;
    }
    for (let i = 0; i < depth; i++) b.end();
  }

  // ----- expressions ---------------------------------------------------------------------------------------------

  private zero(k: Kind): void {
    if (k === 'i32') this.b.i32(0);
    else if (k === 'i64') this.b.i64(0);
    else { this.b.i64(0); this.b.i64(0); }
  }

  private constant(v: bigint, k: Kind): void {
    if (k === 'i32') this.b.i32(v);
    else if (k === 'i64') this.b.i64(v);
    else { this.b.i64(BigInt.asUintN(64, v)); this.b.i64(v >> 64n); }
  }

  // Masks the value on the stack, of kind k, to its low w bits.
  private mask(k: Kind, w: number): void {
    if (k === 'i32') { if (w < 32) { this.b.i32(maskOf(w)); this.b.op(0x71); } }
    else if (k === 'i64') { if (w < 64) { this.b.i64(maskOf(w)); this.b.op(0x83); } }
    else if (w < 128) { this.b.i64(maskOf(w - 64)); this.b.op(0x83); }
  }

  // Converts the value on the stack from kind `from` to kind `to`: zero-extended, or its low bits.
  private convert(from: Kind, to: Kind): void {
    const b = this.b;
    if (from === to) return;
    if (from === 'i32') { b.op(0xad); if (to === 'pair') b.i64(0); return; }
    if (from === 'i64') { if (to === 'pair') b.i64(0); else b.op(0xa7); return; }
    b.op(0x1a); // drop the high half
    if (to === 'i32') b.op(0xa7);
  }

  // The equality of the two values of kind k on the stack, as an i32.
  private eq(k: Kind): void {
    const b = this.b;
    if (k === 'i32') { b.op(0x46); return; }
    if (k === 'i64') { b.op(0x51); return; }
    const [blo, bhi, ahi] = [b.local(T_I64), b.local(T_I64), b.local(T_I64)];
    b.set(bhi); b.set(blo); b.set(ahi);
    b.get(blo); b.op(0x85); // a.lo ^ b.lo
    b.get(ahi); b.get(bhi); b.op(0x85);
    b.op(0x84); b.op(0x50); // (..|..) == 0
  }

  // A bitwise operation on the two values of kind k on the stack.
  private logic(k: Kind, op: 'and' | 'or' | 'xor'): void {
    const b = this.b;
    const code = { and: [0x71, 0x83], or: [0x72, 0x84], xor: [0x73, 0x85] }[op];
    if (k === 'i32') { b.op(code[0]); return; }
    if (k === 'i64') { b.op(code[1]); return; }
    const [blo, bhi, ahi] = [b.local(T_I64), b.local(T_I64), b.local(T_I64)];
    b.set(bhi); b.set(blo); b.set(ahi);
    b.get(blo); b.op(code[1]);
    b.get(ahi); b.get(bhi); b.op(code[1]);
  }

  // Shifts the value on the stack, of kind k and width w, left by a constant s < w, keeping w bits.
  private shlConst(k: Kind, s: number, w: number): void {
    const b = this.b;
    if (s === 0) return;
    if (k === 'i32') { b.i32(s); b.op(0x74); this.mask(k, w); return; }
    if (k === 'i64') { b.i64(s); b.op(0x86); this.mask(k, w); return; }
    const [lo, hi] = [b.local(T_I64), b.local(T_I64)];
    b.set(hi); b.set(lo);
    if (s >= 64) {
      b.i64(0);
      b.get(lo); b.i64(s - 64); b.op(0x86);
    } else {
      b.get(lo); b.i64(s); b.op(0x86);
      b.get(hi); b.i64(s); b.op(0x86);
      b.get(lo); b.i64(64 - s); b.op(0x88);
      b.op(0x84);
    }
    this.mask(k, w);
  }

  // Shifts the pair on the stack right by a constant s < 128 (logically), leaving a pair.
  private shrPairConst(s: number): void {
    const b = this.b;
    if (s === 0) return;
    const [lo, hi] = [b.local(T_I64), b.local(T_I64)];
    b.set(hi); b.set(lo);
    if (s >= 64) {
      b.get(hi); b.i64(s - 64); b.op(0x88);
      b.i64(0);
    } else {
      b.get(lo); b.i64(s); b.op(0x88);
      b.get(hi); b.i64(64 - s); b.op(0x86);
      b.op(0x84);
      b.get(hi); b.i64(s); b.op(0x88);
    }
  }

  // Pushes a signal's value. A lazy signal is read through its getter, except while generating raw code.
  private sigValue(slot: number, plain = false): void {
    const p = this.sigPlace[slot];
    if (p.k === 'c') { this.constant(p.v, kindOf(this.d.signals[slot].width)); return; }
    const t = this.a.target[slot];
    if (this.a.lazy[t] && !this.raw && !plain) { this.b.call(this.getter[t]); return; }
    p.g.forEach((x) => this.b.gget(x));
  }

  private hoistable(e: I.Expr): boolean {
    return !this.raw && !isLeaf(e) && this.a.fixed(e);
  }

  // Before a comb assignment's value: computes each shared expression that it reads, and that is not yet computed in
  // this part of the settle, into locals (the inner ones first), as compile.ts does.
  private hoist(e: I.Expr): void {
    if (!this.shared || this.raw || this.hoistable(e) || this.hoisted.has(e)) return;
    forChildren(e, (x) => this.hoist(x));
    if (!this.shared.has(e)) return;
    const k = kindOf(e.w);
    this.exprOnce(e);
    const ls = this.b.locs(k);
    [...ls].reverse().forEach((x) => this.b.set(x));
    this.hoisted.set(e, ls);
  }

  private fixedGlobal(e: I.Expr): number[] {
    const key = this.a.key(e);
    let f = this.fixedG.get(key);
    if (!f) {
      f = { g: typesOf(kindOf(e.w)).map((t) => this.m.global(t, null)), e };
      this.fixedG.set(key, f);
    }
    return f.g;
  }

  // Pushes the value of e, of kind kindOf(e.w).
  private expr(e: I.Expr): void {
    if (this.hoistable(e)) { this.fixedGlobal(e).forEach((x) => this.b.gget(x)); return; }
    const h = this.raw ? undefined : this.hoisted.get(e);
    if (h) { h.forEach((x) => this.b.get(x)); return; }
    this.exprOnce(e);
  }

  // Pushes the value of e converted (zero-extended or truncated) to kind k.
  private exprAs(e: I.Expr, k: Kind): void {
    this.expr(e);
    this.convert(kindOf(e.w), k);
  }

  // Pushes an i32 that is not 0 when the value of e is not 0.
  private test(e: I.Expr): void {
    const k = kindOf(e.w);
    this.expr(e);
    if (k === 'i64') { this.b.i64(0); this.b.op(0x52); }
    else if (k === 'pair') { this.b.op(0x84); this.b.op(0x50); this.b.op(0x45); }
  }

  private exprOnce(e: I.Expr): void {
    const b = this.b;
    const w = e.w;
    const k = kindOf(w);
    switch (e.k) {
      case 'const': this.constant(e.v, k); return;
      case 'reg': this.regG[e.slot].forEach((x) => b.gget(x)); return;
      case 'sig': this.sigValue(e.slot); return;
      case 'local': this.localIdx[e.slot].forEach((x) => b.get(x)); return;
      case 'mem': this.read(this.memAt[e.slot], this.d.mems[e.slot].size, bytesOf(this.d.mems[e.slot].width), kindOf(this.d.mems[e.slot].width), k, e.index); return;
      case 'table': this.read(this.tabAt[e.table], this.d.tables[e.table].values.length, bytesOf(this.d.tables[e.table].width), kindOf(this.d.tables[e.table].width), k, e.index); return;
      case 'slice': {
        const sw = e.e.w;
        const sk = kindOf(sw);
        this.expr(e.e);
        if (e.lo === 0 && w === sw) return;
        if (sk === 'i32') {
          if (e.lo) { b.i32(e.lo); b.op(0x76); }
          if (e.lo + w < sw) this.mask(k, w);
          return;
        }
        if (sk === 'i64') {
          if (e.lo) { b.i64(e.lo); b.op(0x88); }
          this.convert('i64', k);
          if (e.lo + w < sw || k === 'i32') this.mask(k, w);
          return;
        }
        this.shrPairConst(e.lo);
        this.convert('pair', k);
        this.mask(k, w);
        return;
      }
      case 'not':
        this.expr(e.e);
        if (k === 'pair') {
          const hi = b.local(T_I64);
          b.set(hi);
          b.i64(-1); b.op(0x85);
          b.get(hi); b.i64(maskOf(w - 64)); b.op(0x85);
        } else {
          this.constant(maskOf(w), k);
          b.op(k === 'i32' ? 0x73 : 0x85);
        }
        return;
      case 'neg':
        if (k === 'pair') { this.wide(WIDE.neg, e.e, null, w); return; }
        this.zero(k);
        this.expr(e.e);
        b.op(k === 'i32' ? 0x6b : 0x7d);
        this.mask(k, w);
        return;
      case 'zext': this.exprAs(e.e, k); return;
      case 'sext': {
        const sw = e.e.w;
        const sk = kindOf(sw);
        if (sk === 'pair') { this.wide(WIDE.sext, e.e, { k: 'const', w: 32, v: BigInt(sw) }, w); return; }
        this.expr(e.e);
        if (sk === 'i32') {
          if (sw < 32) { b.i32(32 - sw); b.op(0x74); b.i32(32 - sw); b.op(0x75); }
          if (k !== 'i32') b.op(0xac); // extend_s to i64
        } else if (sw < 64) {
          b.i64(64 - sw); b.op(0x86); b.i64(64 - sw); b.op(0x87);
        }
        if (k === 'i32') { this.mask(k, w); return; }
        if (k === 'i64') { this.mask(k, w); return; }
        // A pair: the high half is the sign of the low half.
        const lo = b.local(T_I64);
        b.tee(lo);
        b.get(lo); b.i64(63); b.op(0x87);
        this.mask(k, w);
        return;
      }
      case 'cat': {
        let shift = w;
        e.parts.forEach((p, i) => {
          shift -= p.w;
          this.exprAs(p, k);
          this.shlConst(k, shift, w);
          if (i > 0) this.logic(k, 'or');
        });
        return;
      }
      case 'mux':
        this.test(e.c);
        b.if(this.m.blockType(k));
        this.expr(e.t);
        b.else();
        this.expr(e.f);
        b.end();
        return;
      case 'call': {
        const r = this.d.fns[e.fn];
        if (this.inlineFn[e.fn] && !this.inlined.has(r)) { this.inline(r, e.args, fnWidth(r), this.raw || this.a.pure[e.fn]); return; }
        e.args.forEach((x, i) => this.exprAs(x, kindOf(r.params[i])));
        if (this.tabled[e.fn]) { this.lookup(e.fn, r); return; }
        b.call(this.fnF[e.fn]);
        return;
      }
      case 'bin': this.binary(e); return;
    }
  }

  // A read of a memory or table; an index past the end reads 0.
  private read(at: number, size: number, eb: number, ek: Kind, k: Kind, index: I.Expr): void {
    const b = this.b;
    const addr = b.local(T_I32);
    this.index(index, size, eb, addr, () => {
      b.get(addr);
      b.mem(LOAD[`${eb}${ek}`], alignOf(eb), at);
      this.convert(ek, k);
    }, () => this.zero(k), k);
  }

  // An operation on pairs that the host computes; r null: zero.
  private wide(op: number, l: I.Expr, r: I.Expr | null, w: number): void {
    this.b.i32(op);
    this.exprAs(l, 'pair');
    if (r) this.exprAs(r, 'pair'); else this.zero('pair');
    this.b.i32(w);
    this.b.call(this.fWide);
  }

  private binary(e: I.Expr & { k: 'bin' }): void {
    const b = this.b;
    const { op, w } = e;
    const ow = e.l.w;
    const k = kindOf(w);
    const ok = kindOf(ow);
    const both = (): void => { this.expr(e.l); this.expr(e.r); };
    // Sign-extends the value on the stack (of kind ok, width ow) to the whole of its kind.
    const sx = (): void => {
      if (ok === 'i32' && ow < 32) { b.i32(32 - ow); b.op(0x74); b.i32(32 - ow); b.op(0x75); }
      if (ok === 'i64' && ow < 64) { b.i64(64 - ow); b.op(0x86); b.i64(64 - ow); b.op(0x87); }
    };
    switch (op) {
      case 'eq': case 'ne':
        both();
        this.eq(ok);
        if (op === 'ne') b.op(0x45);
        return;
      case 'ltu': case 'leu': case 'lts': case 'les': {
        if (ok === 'pair') {
          b.i32(WIDE_TEST[op]);
          this.expr(e.l); this.expr(e.r);
          b.i32(ow);
          b.call(this.fWideTest);
          return;
        }
        const signed = op === 'lts' || op === 'les';
        this.expr(e.l); if (signed) sx();
        this.expr(e.r); if (signed) sx();
        const codes = { ltu: [0x49, 0x54], leu: [0x4d, 0x58], lts: [0x48, 0x53], les: [0x4c, 0x57] }[op];
        b.op(codes[ok === 'i32' ? 0 : 1]);
        return;
      }
      case 'and': case 'or': case 'xor': both(); this.logic(k, op); return;
      case 'add': case 'sub': case 'mul': {
        if (k === 'pair') { this.wide(WIDE[op], e.l, e.r, w); return; }
        both();
        const codes = { add: [0x6a, 0x7c], sub: [0x6b, 0x7d], mul: [0x6c, 0x7e] }[op];
        b.op(codes[k === 'i32' ? 0 : 1]);
        this.mask(k, w);
        return;
      }
      case 'divu': case 'remu': {
        if (k === 'pair') { this.wide(WIDE[op], e.l, e.r, w); return; }
        const t = typesOf(k)[0];
        const [x, y] = [b.local(t), b.local(t)];
        this.expr(e.l); b.set(x);
        this.expr(e.r); b.tee(y);
        b.op(k === 'i32' ? 0x45 : 0x50); // eqz
        b.if(this.m.blockType(k));
        if (op === 'divu') this.constant(maskOf(w), k); else b.get(x);
        b.else();
        b.get(x); b.get(y);
        b.op(op === 'divu' ? (k === 'i32' ? 0x6e : 0x80) : (k === 'i32' ? 0x70 : 0x82));
        b.end();
        return;
      }
      case 'shl': case 'shr': case 'sar': {
        if (e.r.k === 'const') {
          // Every amount of at least w bits gives the same result.
          const s = e.r.v >= BigInt(w) ? w : Number(e.r.v);
          if (op !== 'sar' && s >= w) { this.zero(k); return; }
          if (k === 'pair') {
            if (op === 'shl') { this.expr(e.l); this.shlConst(k, s, w); return; }
            if (op === 'shr') { this.expr(e.l); this.shrPairConst(s); return; }
            this.wide(WIDE.sar, e.l, e.r, w);
            return;
          }
          this.expr(e.l);
          if (op === 'shl') { this.shlConst(k, s, w); return; }
          if (op === 'shr') { if (s) { this.constant(BigInt(s), k); b.op(k === 'i32' ? 0x76 : 0x88); } return; }
          sx();
          this.constant(BigInt(Math.min(s, w - 1)), k);
          b.op(k === 'i32' ? 0x75 : 0x87);
          this.mask(k, w);
          return;
        }
        if (k === 'pair') { this.wide(WIDE[op], e.l, e.r, w); return; }
        // The amount as an i32 clamped to w: every amount of at least w bits gives the same result.
        const t = typesOf(k)[0];
        const x = b.local(t);
        this.expr(e.l); b.set(x);
        const c = b.local(T_I32);
        const rk = kindOf(e.r.w);
        this.expr(e.r);
        if (rk === 'i32') {
          b.set(c); b.i32(w); b.get(c); b.get(c); b.i32(w); b.op(0x4f); b.op(0x1b); // c >= w ? w : c
        } else if (rk === 'i64') {
          const t64 = b.local(T_I64);
          b.tee(t64); b.i64(w); b.op(0x5a); b.set(c);
          b.i32(w); b.get(t64); b.op(0xa7); b.get(c); b.op(0x1b);
        } else {
          const [lo, hi] = [b.local(T_I64), b.local(T_I64)];
          b.set(hi); b.set(lo);
          b.get(hi); b.op(0x50); b.op(0x45); // hi != 0
          b.get(lo); b.i64(w); b.op(0x5a); b.op(0x72); b.set(c);
          b.i32(w); b.get(lo); b.op(0xa7); b.get(c); b.op(0x1b);
        }
        b.set(c);
        const amount = (): void => { b.get(c); if (k === 'i64') b.op(0xad); };
        if (op === 'sar') {
          b.get(x); sx();
          b.i32(w - 1); b.get(c); b.get(c); b.i32(w - 1); b.op(0x4b); b.op(0x1b); // min(c, w - 1)
          if (k === 'i64') b.op(0xad);
          b.op(k === 'i32' ? 0x75 : 0x87);
          this.mask(k, w);
          return;
        }
        b.get(c); b.i32(w); b.op(0x4f); // c >= w
        b.if(this.m.blockType(k));
        this.zero(k);
        b.else();
        b.get(x); amount();
        if (op === 'shl') { b.op(k === 'i32' ? 0x74 : 0x86); this.mask(k, w); } else b.op(k === 'i32' ? 0x76 : 0x88);
        b.end();
        return;
      }
    }
  }
}

function callees(b: I.Stmt[]): Set<number> {
  const out = new Set<number>();
  expressions(b, function visit(e: I.Expr): void {
    if (e.k === 'call') out.add(e.fn);
    forChildren(e, visit);
  });
  return out;
}

// Whether a statement holds a return, at any depth.
function mayReturn(s: I.Stmt): boolean {
  let found = false;
  statements([s], (x) => { found ||= x.k === 'return'; });
  return found;
}

// The comb signals that a settle may leave as they are because nothing that their values depend on has been written
// since they were computed: each eagerly computed signal, unguarded (so computed from right values whenever it is
// computed), whose value depends, through the signals and fns that it reads, on no register or memory that every tick
// writes. `mask` gives each such signal the set of the classes of registers and memories that it depends on, one bit
// for each class, and the module keeps the classes written since the last settle in the global `changed`; the host sets
// every bit of it when it writes a register, a memory or an input. The registers and memories on which the same
// signals depend are one class.
const CLASSES = 64;
class Changes {
  readonly signals: (bigint | null)[];
  private readonly classes = new Map<string, bigint>();

  constructor(a: Analysis) {
    const d = a.d;
    const always = new Set<string>();
    const note = (b: I.Stmt[], sure: boolean, seen: Set<number>): void => {
      for (const s of b) {
        switch (s.k) {
          case 'set': if (sure && s.place.k !== 'local') always.add(sourceOf(s.place)); break;
          case 'proc':
            if (sure && !seen.has(s.proc)) note(d.procs[s.proc].body, true, new Set([...seen, s.proc]));
            break;
        }
        if (mayReturn(s)) sure = false;
      }
    };
    for (const t of d.ticks) note(t.body, true, new Set());
    const guard = guards(a);
    const value = new Map(d.comb.map((c) => [c.signal, c.value]));
    const fnSources = new Map<number, Set<string>>();
    const sources = new Map<number, Set<string>>();
    const from = (e: I.Expr, out: Set<string>, seen: Set<I.Expr>): void => {
      if (seen.has(e)) return;
      seen.add(e);
      if (e.k === 'reg') out.add(`r${e.slot}`);
      else if (e.k === 'mem' && !a.readOnly[e.slot]) out.add(`m${e.slot}`);
      else if (e.k === 'sig') ofSignal(a.target[e.slot]).forEach((x) => out.add(x));
      else if (e.k === 'call') {
        let f = fnSources.get(e.fn);
        if (!f) {
          f = new Set();
          fnSources.set(e.fn, f);
          const inner = new Set<I.Expr>();
          expressions(d.fns[e.fn].body, (x) => from(x, f!, inner));
        }
        f.forEach((x) => out.add(x));
      }
      forChildren(e, (x) => from(x, out, seen));
    };
    const ofSignal = (k: number): Set<string> => {
      let s = sources.get(k);
      if (!s) {
        s = new Set();
        sources.set(k, s);
        const v = value.get(k);
        if (v) from(v, s, new Set());
        else s.add('host'); // an input, which only the host writes
      }
      return s;
    };
    const readers = new Map<string, number[]>();
    const kept = d.signals.map((_, k) => {
      if (!value.has(k) || !a.ownValue(k) || a.fixedSig[k] || a.lazy[k] || (guard[k]?.length ?? 0) > 0) return false;
      const s = ofSignal(k);
      if ([...s].some((x) => always.has(x))) return false;
      s.forEach((x) => { const l = readers.get(x); if (l) l.push(k); else readers.set(x, [k]); });
      return true;
    });
    const bits = new Map<string, bigint>();
    for (const [x, ks] of readers) {
      const text = ks.join(',');
      let bit = bits.get(text);
      if (bit === undefined) bits.set(text, bit = 1n << BigInt(Math.min(bits.size, CLASSES - 1)));
      this.classes.set(x, bit);
    }
    this.signals = kept.map((yes, k) => (yes ? [...ofSignal(k)].reduce((m, x) => m | this.classes.get(x)!, 0n) : null));
  }

  // The class of the register or memory that a statement writes, as a mask (0: no signal that is kept reads it).
  of(p: I.Place): bigint {
    return p.k === 'local' ? 0n : this.classes.get(sourceOf(p)) ?? 0n;
  }
}

const sourceOf = (p: I.Place): string => `${p.k === 'reg' ? 'r' : 'm'}${p.slot}`;

// What a settle computes, in order: each signal with its guard, or the mask of the changes that it is computed after
// (Changes; null: in every settle).
type Step = { signal: number; value: I.Expr; guard: Literal[]; mask: bigint | null };

const LEAST_GROUP = 8; // the least expression nodes that a settle tests for a change to skip

// The tests that a step's signal is computed inside of: each literal of its guard, or the test of its mask.
const testsOf = (s: Step): string[] => (s.mask !== null ? [`m${s.mask}`] : s.guard.map(literalText));
const literalText = (l: Literal): string => `${l.reg ? 'r' : 's'}${l.slot}=${l.value}`;

// The number of first elements that two lists share.
function shared(x: string[], y: string[]): number {
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

// The signals that a settle computes eagerly, each after those that it reads, with those that share tests next to each
// other where that order allows. The literals of each guard are in one order for all guards, those of the most guards
// first, so that a test which many signals share is made once for all of them.
function settleOrder(a: Analysis, guard: (Literal[] | null)[], masks: (bigint | null)[]): Step[] {
  const d = a.d;
  const list = d.comb.filter((c) => a.ownValue(c.signal) && !a.fixedSig[c.signal] && !a.lazy[c.signal]);
  const at = new Map(list.map((c, i) => [c.signal, i]));
  const value = new Map(d.comb.map((c) => [c.signal, c.value]));
  // The eagerly computed signals that an expression reads, at any depth of lazy signals and fns.
  const fnSeen = new Map<number, Set<number>>();
  const lazySeen = new Map<number, Set<number>>();
  const reads = (e: I.Expr, out: Set<number>, seen: Set<I.Expr>): void => {
    if (seen.has(e)) return;
    seen.add(e);
    if (e.k === 'sig') signal(a.target[e.slot], out);
    if (e.k === 'call') {
      let f = fnSeen.get(e.fn);
      if (!f) {
        f = new Set();
        fnSeen.set(e.fn, f);
        const inner = new Set<I.Expr>();
        expressions(d.fns[e.fn].body, (x) => reads(x, f!, inner));
      }
      f.forEach((x) => out.add(x));
    }
    forChildren(e, (x) => reads(x, out, seen));
  };
  const signal = (k: number, out: Set<number>): void => {
    if (at.has(k)) { out.add(k); return; }
    if (!a.lazy[k]) return;
    let l = lazySeen.get(k);
    if (!l) {
      l = new Set();
      lazySeen.set(k, l);
      reads(value.get(k)!, l, new Set());
    }
    l.forEach((x) => out.add(x));
  };
  const uses = new Map<string, number>();
  for (const c of list) for (const l of guard[c.signal] ?? []) uses.set(literalText(l), (uses.get(literalText(l)) ?? 0) + 1);
  const byUse = (x: Literal, y: Literal): number => {
    const [s, t] = [literalText(x), literalText(y)];
    return uses.get(t)! - uses.get(s)! || (s < t ? -1 : s > t ? 1 : 0);
  };
  const steps = list.map((c): Step => ({ signal: c.signal, value: c.value, guard: [...guard[c.signal] ?? []].sort(byUse), mask: masks[c.signal] }));
  const waits = list.map((c, i) => {
    const out = new Set<number>();
    reads(c.value, out, new Set());
    for (const l of steps[i].guard) if (!l.reg) signal(a.target[l.slot], out);
    out.delete(c.signal);
    return new Set([...out].map((k) => at.get(k)!));
  });
  const tests = steps.map(testsOf);
  const next = list.map((): number[] => []);
  waits.forEach((w, i) => w.forEach((j) => next[j].push(i)));
  const left = waits.map((w) => w.size);
  const ready = new Set(list.map((_, i) => i).filter((i) => left[i] === 0));
  const out: Step[] = [];
  let open: string[] = [];
  while (ready.size) {
    // The next: one that needs the fewest of the open tests closed, then the fewest more opened, then the first.
    let pick = -1;
    let best = 0;
    for (const i of ready) {
      const n = shared(tests[i], open);
      const cost = (open.length - n) * 1024 + tests[i].length - n;
      if (pick < 0 || cost < best || (cost === best && i < pick)) { pick = i; best = cost; }
    }
    ready.delete(pick);
    open = tests[pick];
    out.push(steps[pick]);
    for (const j of next[pick]) if (--left[j] === 0) ready.add(j);
  }
  if (out.length !== list.length) throw new Error('comb signals that read each other');
  // A group too small to be worth its test is computed in every settle.
  for (let i = 0; i < out.length;) {
    let j = i;
    let n = 0;
    for (; j < out.length && out[j].mask === out[i].mask; j++) n += nodes(out[j].value);
    if (out[i].mask !== null && n < LEAST_GROUP) for (let k = i; k < j; k++) out[k] = { ...out[k], mask: null };
    i = j;
  }
  return out;
}

function nodes(e: I.Expr): number {
  let n = 1;
  forChildren(e, (x) => { n += nodes(x); });
  return n;
}

const programs = new WeakMap<I.Design, WasmProgram | Unsupported>();

// The module of a Design, made once per Design; throws Unsupported when the Design has none.
export function wasmProgram(d: I.Design): WasmProgram {
  let p = programs.get(d);
  if (!p) {
    try {
      p = new Generator(optimize(d)).program();
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      p = e;
    }
    programs.set(d, p);
  }
  if (p instanceof Unsupported) throw p;
  return p;
}

// Why a Design has no module (null: it has one).
export function wasmSupport(d: I.Design): string | null {
  try {
    wasmProgram(d);
    return null;
  } catch (e) {
    if (e instanceof Unsupported) return e.message;
    throw e;
  }
}

type Exports = {
  memory: WebAssembly.Memory;
  settle: () => void;
  clock: () => void;
  run: (ticks: number) => number;
  runHost: (ticks: number) => number;
  init: () => void;
  [name: string]: unknown;
};

function slotOf(list: { path: string }[], path: string, what: string): number {
  const i = list.findIndex((x) => x.path === path);
  if (i < 0) throw new Error(`no ${what} "${path}"`);
  return i;
}

// An executor that runs the module of a Design.
export class WasmMachine implements Executor {
  readonly design: I.Design;
  private readonly ex: Exports;
  private readonly regs: WebAssembly.Global[][];
  private readonly sigs: (WebAssembly.Global[] | bigint)[];
  private readonly views: (Uint8Array | Uint16Array | Uint32Array | BigUint64Array)[];
  private readonly stale: WebAssembly.Global;
  private readonly changed: WebAssembly.Global;
  private readonly hostWatch: Set<number>;
  private readonly hostReads: Set<number>;
  private visit: (n: number) => boolean = () => false;

  constructor(design: I.Design, module: WebAssembly.Module, layout: Layout) {
    this.design = design;
    const instance = new WebAssembly.Instance(module, { env: { wide, wide_test: wideTest, visit: (n: number) => (this.visit(n) ? 1 : 0) } });
    this.ex = instance.exports as Exports;
    const g = (n: string): WebAssembly.Global => this.ex[n] as WebAssembly.Global;
    this.regs = layout.regs.map((x) => x.map(g));
    this.sigs = layout.sigs.map((x) => (typeof x === 'bigint' ? x : x.map(g)));
    this.stale = g(layout.stale);
    this.changed = g(layout.changed);
    this.hostWatch = new Set(layout.hostWatch);
    this.hostReads = new Set(hostReads(design));
    const buffer = this.ex.memory.buffer;
    this.views = design.mems.map((m, i) => {
      const { at, bytes } = layout.mems[i];
      return bytes === 1 ? new Uint8Array(buffer, at, m.size) : bytes === 2 ? new Uint16Array(buffer, at, m.size) : bytes === 4 ? new Uint32Array(buffer, at, m.size) : new BigUint64Array(buffer, at, m.size);
    });
    this.ex.init();
    design.regs.forEach((r, i) => this.setRegValue(i, r.init));
    design.mems.forEach((m, i) => { if (m.init !== null) design.tables[m.init].values.forEach((v, k) => this.setMemValue(i, k, v)); });
    this.stale.value = 1;
    this.changed.value = -1n;
  }

  settle(): void { this.ex.settle(); }
  clock(): void { this.ex.clock(); }

  step(): void {
    this.ex.settle();
    this.ex.clock();
  }

  run(ticks: number, watch: readonly number[], visit: (n: number) => boolean, reads?: readonly number[]): number {
    if (watch.length === this.hostWatch.size && watch.every((s) => this.hostWatch.has(s))) {
      this.visit = visit;
      try {
        // A visitor that reads only the host's signals needs only what they depend on settled (settleHost).
        return reads && reads.every((s) => this.hostReads.has(s)) ? this.ex.runHost(ticks) : this.ex.run(ticks);
      } finally {
        this.visit = () => false;
      }
    }
    let n = 0;
    for (; n < ticks; n++) {
      this.ex.settle();
      if (watch.some((s) => this.signalValue(s) === 1n) && visit(n)) {
        this.ex.clock();
        return n + 1;
      }
      this.ex.clock();
    }
    return n;
  }

  private static read(g: WebAssembly.Global[]): bigint {
    if (g.length === 2) return pairValue(g[0].value as bigint, g[1].value as bigint);
    const v = g[0].value as number | bigint;
    return typeof v === 'bigint' ? BigInt.asUintN(64, v) : BigInt(v >>> 0);
  }

  private static write(g: WebAssembly.Global[], v: bigint): void {
    if (g.length === 2) { g[0].value = s64(BigInt.asUintN(64, v)); g[1].value = s64(v >> 64n); return; }
    if (typeof g[0].value === 'bigint') g[0].value = s64(v);
    else g[0].value = Number(s32(v));
  }

  regValue(slot: number): bigint { return WasmMachine.read(this.regs[slot]); }
  setRegValue(slot: number, value: bigint): void {
    WasmMachine.write(this.regs[slot], value);
    this.changed.value = -1n;
  }

  memValue(slot: number, index: number): bigint { return BigInt(this.views[slot][index]); }

  setMemValue(slot: number, index: number, value: bigint): void {
    const v = this.views[slot];
    if (v instanceof BigUint64Array) v[index] = value;
    else v[index] = Number(value);
    this.stale.value = 1;
    this.changed.value = -1n;
  }

  copyMemory(slot: number, into: Uint32Array, at = 0): void {
    const c = this.views[slot];
    if (c instanceof BigUint64Array) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    into.set(c.subarray(at, Math.min(c.length, at + into.length)));
  }

  writeMemory(slot: number, from: Uint32Array, at = 0): void {
    const c = this.views[slot];
    if (c instanceof BigUint64Array) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    c.set(from.length > c.length - at ? from.subarray(0, Math.max(0, c.length - at)) : from, at);
    this.stale.value = 1;
    this.changed.value = -1n;
  }

  signalValue(slot: number): bigint {
    const s = this.sigs[slot];
    return typeof s === 'bigint' ? s : WasmMachine.read(s);
  }

  signalNumber(slot: number): number {
    const s = this.sigs[slot];
    if (typeof s === 'bigint') return Number(s);
    return (s[0].value as number) >>> 0;
  }

  setSignalValue(slot: number, value: bigint): void {
    const s = this.sigs[slot];
    if (typeof s !== 'bigint') WasmMachine.write(s, value);
    this.changed.value = -1n;
  }

  regSlot(path: string): number { return slotOf(this.design.regs, path, 'register'); }
  memSlot(path: string): number { return slotOf(this.design.mems, path, 'memory'); }
  signalSlot(path: string): number { return slotOf(this.design.signals, path, 'signal'); }
  reg(path: string): bigint { return this.regValue(this.regSlot(path)); }

  setReg(path: string, value: bigint): void {
    const i = this.regSlot(path);
    checkFits(value, this.design.regs[i].width, path);
    this.setRegValue(i, value);
  }

  signal(path: string): bigint { return this.signalValue(this.signalSlot(path)); }

  setInput(path: string, value: bigint): void {
    const i = this.signalSlot(path);
    if (this.design.signals[i].role !== 'input') throw new Error(`"${path}" is not an input of the root`);
    checkFits(value, this.design.signals[i].width, path);
    this.setSignalValue(i, value);
  }
}

const modules = new WeakMap<I.Design, WebAssembly.Module>();

// The tier of WebAssembly modules, which it makes and compiles when it first runs a Design. A Design that has no
// module (wasmSupport) throws Unsupported.
export const wasm: Tier = (design) => {
  const p = wasmProgram(design);
  let module = modules.get(design);
  if (!module) {
    module = new WebAssembly.Module(p.bytes as BufferSource);
    modules.set(design, module);
  }
  return new WasmMachine(design, module, p.layout);
};

// Compiles a Design's module without blocking (as a page must for a large module), so that `wasm` then runs it.
export async function prepareWasm(design: I.Design): Promise<void> {
  if (modules.has(design)) return;
  modules.set(design, await WebAssembly.compile(wasmProgram(design).bytes as BufferSource));
}
