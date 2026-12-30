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
//   - Additions, subtractions, products, quotients, remainders, arithmetic right shifts, sign extensions and ordered
//     comparisons of pairs are computed by the host's JavaScript, with bigints, through one import.
//   - Registers and signals are globals of the module; memories, tables, dispatch tables and the tables of tabled fns
//     are in its one linear memory. The host reaches the state only through the Executor interface, by slot, as exact
//     bigints, so state tools, snapshots, and hashes are the same as on every other executor.

import type * as I from './ir.ts';
import { WRITTEN_BLOCK, type Executor, type Tier } from './executor.ts';
import { checkFits } from './interpret.ts';
import { Bytes, Steady, calledFns, MOST_PATHS, PLACES, PLACE_BYTES, Recorder, pathModule, programMemories, type Path, type PathHost, type PathLoop } from './paths.ts';
import { bodySize, expressions, optimize, statements } from './optimize.ts';
import { Body, LOAD, Module, STORE, markWritten, T_F32, T_F64, T_I32, T_I64, Unsupported, alignOf, bytesOf, kindOf, maskOf, s32, s64, typesOf, type Kind } from './wasmcode.ts';
import { INSTRUCTIONS, NAN, type Instruction } from './instructions.ts';
import { firstArm, mostly, oddsOf, worthAlways, worthBoth, worthSkipping, type Odds, type Tally } from './tally.ts';
import { PASSING } from './trace.ts';
import type { Saw } from './closure.ts';
import { Analysis, fnWidth, forChildren, guards, hostReads, isLeaf, readBeforeWritten, type Literal } from './analysis.ts';
import { writeLanes } from './lanes.ts';
import { copyBytes, emptyPieces } from './zeros.ts';

// ----- the operations on pairs that the host computes ----------------------------------------------------------

// The operations on pairs. The import `wide` computes those that the module does not: (op, a, b, w) -> a pair.
const WIDE = { add: 0, sub: 1, mul: 2, divu: 3, remu: 4, sar: 5, neg: 6, sext: 7 } as const;

const pairValue = (lo: bigint, hi: bigint): bigint => (BigInt.asUintN(64, hi) << 64n) | BigInt.asUintN(64, lo);

function wide(op: number, alo: bigint, ahi: bigint, blo: bigint, bhi: bigint, w: number): bigint[] {
  const a = pairValue(alo, ahi);
  const b = pairValue(blo, bhi);
  const m = maskOf(w);
  const bw = BigInt(w);
  const signed = (x: bigint, width: bigint): bigint => BigInt.asIntN(Number(width), x);
  let r: bigint;
  switch (op) {
    case WIDE.divu: r = b === 0n ? m : a / b; break;
    case WIDE.remu: r = b === 0n ? a : a % b; break;
    case WIDE.sar: r = (signed(a, bw) >> (b >= bw ? bw : b)) & m; break;
    default: throw new Error(`no wide operation ${op}`);
  }
  return [s64(BigInt.asUintN(64, r)), s64(r >> 64n)];
}

// ----- translation -----------------------------------------------------------------------------------------------

const DISPATCH_BITS = 12; // the widest match subject compiled to a table from each value to the index of its arm
const SWITCH_VALUES = 4096; // the most values a match of whole patterns may jump among by a table of branches
const TABLED_BITS = 12; // the most bits that the parameters of a fn compiled to a table of its results may have
const INLINE_SIZE = 40; // the largest routine (in statements and expression nodes) written in place of every call
// The largest routine written in place of its one call. A larger one stays a function of its own, so that no function
// of the module grows past what an engine compiles in bounded memory (a browser's worker has less than Node).
const ONCE_SIZE = 3000;
// A body whose expanded size is more than CROWDED calls the small routines whose expanded size is more than FEW, for the
// same reason: with them in place, a body that calls them in hundreds of places would become many times as large.
const CROWDED = 35000;
const FEW = 20;
// The largest tick body written into the loop that runs the machine. A larger one is called, for the same reason. It is
// more than ONCE_SIZE because each tick runs every body: calling two bodies of 3,000 to 6,000 cost the SNES 5% of its speed.
const TICK_SIZE = 10000;

const COUNT_BYTES = 8; // the counts of one test, in a module that counts them
const CALLED = 20; // what a call costs, in expression nodes, where the choice between two ways of computing depends on it

// The writes of a memory of more elements than this are followed (Executor.writtenSince): comparing a smaller one costs
// a host little.
const FOLLOWED_OVER = 2 ** 18;

// Where the module keeps the state, for the executor.
export type Layout = {
  regs: number[]; // each register's address: 4 bytes up to 32 bits, 8 up to 64, else 16 (low half first)
  sigs: (string[] | bigint)[]; // each signal's globals (those of the signal it equals), or its constant value
  mems: { at: number; bytes: number }[]; // each memory's address and the bytes of each element
  written: (number | null)[]; // for each memory whose writes are followed, the address of its blocks' marks, 32 bits each
  program: (number | null)[]; // for each memory that holds programs (paths.ts, programMemories), the address of one byte for each element: whether a path relies on it
  mark: string; // the global that holds the mark that a write gives its block
  stale: string; // the global that is 1 when the host has written a memory since the last settle
  round: string | null; // the global that counts the rounds of a module that tells what it reads (wasmSeen); null: it does not
  changed: string; // the global whose bits the host sets when it writes a register, a memory or an input (Changes)
  hostWatch: number[];
  paths: PathHost | null; // what its paths need (paths.ts); null: no loop of it has any
  bytes: number; // the bytes of the linear memory that all this takes
  tests: number; // how many tests it has (tally.ts)
};

export type WasmProgram = { bytes: Uint8Array; layout: Layout };

type Place = { k: 'g'; g: number[] } | { k: 'c'; v: bigint };

class Generator {
  // A routine's size once the routines written in place in it are.
  private readonly expanded: (r: I.Routine) => number;
  private readonly d: I.Design;
  private readonly a: Analysis;
  private readonly m = new Module();
  private readonly regAt: number[] = []; // the address of each register, of 4 bytes, 8 or 16 by its kind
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
  private readonly fWideMul: number;
  private readonly fWideDiv: number;
  private readonly fVisit: number;
  private readonly tabled: boolean[];
  private readonly remembers: boolean[];
  private readonly memo: { args: number[][]; result: number[]; have: number }[] = [];
  private readonly fixedG = new Map<string, { g: number[]; e: I.Expr }>();
  // While generating one function:
  private b: Body = new Body(0);
  private localIdx: number[][] = []; // each IR local's wasm locals (low first)
  private localWidths: number[] = [];
  private current: I.Routine | null = null; // the routine whose statements are being written
  private raw = false; // while generating the code of a fixed value or a pure fn
  private shared: Set<I.Expr> | null = null;
  private hoisted = new Map<I.Expr, number[]>();
  private retTo: object | null = null; // the block that a return leaves, in a routine written in place of its call
  private readonly inlined = new Set<I.Routine>(); // the routines being written in place, which do not write themselves
  private crowded = false; // whether the body being written is of more than CROWDED
  private readonly loops: PathLoop[] = []; // the loops that have paths
  private nextPath = 0; // the address of the table that gives, for each path, the next path of its place (0: none)
  private often = 0; // the global that holds how often steps start at a place before a path is made for it
  private readonly pathType: number;
  private readonly fRecord: number;
  private readonly fRewrite: number;
  private readonly inlineFn: boolean[];
  private readonly inlineProc: boolean[];
  // In a module that tells what it reads: for each memory of more elements than it is asked to leave out, the address of
  // one byte for each element, which holds the round in which it was last told; and the global that holds the round.
  private readonly toldAt: (number | null)[] = [];
  private readonly round: number = 0;
  private readonly writtenAt: (number | null)[]; // Layout.written
  private readonly programAt: (number | null)[]; // Layout.program
  private readonly mark: number;
  private readonly fSaw: number = 0;
  private tests = 0; // the number of the next test (tally.ts)
  private readonly tally: Tally | null;
  private counted: number | null = null; // in a function that counts tests, the local that holds what a test found
  private readonly countsAt: number | null; // in a module that counts its tests, where it keeps the counts

  // `seenOver`: for a module that tells what it reads. `tests`: a tally of the tests, for a module made for it, or the address
  // at which a module counts them: for each test 32 bits for how often it was made, and 32 for how often it found 0.
  constructor(d: I.Design, seenOver: number | null, tests: Tally | number | null = null) {
    this.d = d;
    this.tally = typeof tests === 'number' ? null : tests;
    this.countsAt = typeof tests === 'number' ? tests : null;
    const a = new Analysis(d);
    this.a = a;
    const m = this.m;
    for (const x of d.mems) if (x.width > 64) throw new Unsupported(`a memory of ${x.width}-bit elements (${x.path})`);
    for (const x of d.tables) if (x.width > 64) throw new Unsupported(`a table of ${x.width}-bit values`);
    this.fWide = m.import('env', 'wide', [T_I32, T_I64, T_I64, T_I64, T_I64, T_I32], [T_I64, T_I64]);
    this.fVisit = m.import('env', 'visit', [T_I32], [T_I32]);
    this.fRecord = m.import('env', 'record', [T_I32, T_I32, T_I32], []);
    this.fRewrite = m.import('env', 'rewrite', [], []);
    if (seenOver !== null) this.fSaw = m.import('env', 'saw', [T_I32, T_I32], []);
    this.fWideDiv = m.declare('wideDiv', [T_I64, T_I64, T_I64, T_I64, T_I32, T_I32], [T_I64, T_I64]);
    this.fWideMul = m.declare('wideMul', [T_I64, T_I64, T_I64, T_I64], [T_I64, T_I64]);
    this.pathType = m.type([T_I32], [T_I32]);
    const globals = (w: number, prefix: string): number[] => typesOf(kindOf(w)).map((t, j) => m.global(t, `${prefix}${j ? 'h' : ''}`));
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
    if (seenOver !== null) this.round = m.global(T_I32, 'round');
    this.mark = m.global(T_I32, 'mark');
    this.changes = new Changes(a);
    // The linear memory: registers, memories, tables, dispatch tables and the tables of tabled fns, each aligned to 8 bytes.
    d.regs.forEach((x, i) => { if (x.width <= 32) { this.regAt[i] = this.top; this.top += 4; } });
    this.alloc(0);
    d.regs.forEach((x, i) => { if (x.width > 32) this.regAt[i] = this.alloc(x.width <= 64 ? 8 : 16); });
    for (const x of d.mems) this.memAt.push(this.alloc(bytesOf(x.width) * x.size));
    this.writtenAt = d.mems.map((x) => (x.size > FOLLOWED_OVER ? this.alloc(4 * Math.ceil(x.size / WRITTEN_BLOCK)) : null));
    const programs = programMemories(d);
    this.programAt = d.mems.map((x, i) => (programs.has(i) ? this.alloc(x.size) : null));
    if (seenOver !== null) for (const x of d.mems) this.toldAt.push(x.size > seenOver ? this.alloc(x.size) : null);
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
    // A routine called from one place is written in place only while its expanded size is at most ONCE_SIZE.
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
        if (e.k === 'call' && fnInPlace(e.fn) && !d.fns[e.fn].sameAs) n! += expanded(d.fns[e.fn]);
        forChildren(e, visit);
      });
      grown.set(r, n);
      return n;
    };
    this.expanded = expanded;
    const inPlace = (calls: number, r: I.Routine): boolean => bodySize(r.body) <= INLINE_SIZE || (calls === 1 && expanded(r) <= ONCE_SIZE);
    const fnInPlace = (i: number): boolean => (fnIn[i] ??= !this.tabled[i] && !this.remembers[i] && inPlace(fnCalls[i], d.fns[i]));
    const procInPlace = (i: number): boolean => (procIn[i] ??= inPlace(procCalls[i], d.procs[i]));
    this.inlineFn = d.fns.map((_, i) => fnInPlace(i));
    this.inlineProc = d.procs.map((_, i) => procInPlace(i));
    // Functions, in a fixed order, so that every call knows its callee's index.
    const called = calledFns(d);
    const sig = (r: I.Routine): number[] => r.params.flatMap((w) => typesOf(kindOf(w)));
    d.fns.forEach((r, i) => {
      const res = typesOf(kindOf(fnWidth(r)));
      if (this.tabled[i] || this.remembers[i]) this.fnH[i] = m.declare(`H${i}`, sig(r), res);
      this.fnF[i] = m.declare(`F${i}`, sig(r), res, called[i] ? `F${i}` : null);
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
    this.wideMul();
    this.wideDiv();
    this.run(fRun, fSettle, fRefresh, fSettleRest, fClock);
    this.settleHost(fSettleHost);
    this.run(fRunHost, fSettle, fRefresh, fSettleHost, fClock);
    this.refresh(fRefresh);
    this.init(fInit);
    const bytes = this.top;
    if (this.countsAt !== null) this.top = this.countsAt + COUNT_BYTES * this.tests;
    m.pages = Math.max(1, Math.ceil(this.top / 65536));
    const exportName = (g: number): string => this.m.exportedAs(g);
    return {
      bytes: m.bytes(),
      layout: {
        regs: this.regAt,
        sigs: this.sigPlace.map((p) => (p.k === 'c' ? p.v : p.g.map(exportName))),
        mems: d.mems.map((x, i) => ({ at: this.memAt[i], bytes: bytesOf(x.width) })),
        written: this.writtenAt,
        program: this.programAt,
        mark: 'mark',
        stale: 'stale',
        round: this.round ? 'round' : null,
        changed: 'changed',
        hostWatch: this.a.hostWatch,
        bytes,
        tests: this.tests,
        paths: this.loops.length === 0 ? null : {
          design: d,
          memAt: this.memAt,
          tabAt: this.tabAt,
          fnAt: d.fns.map((_, i) => (this.tabled[i] ? this.qAt[i] : null)),
          called: calledFns(d),
          writtenAt: this.writtenAt,
          programAt: this.programAt,
          relies: () => false,
          regAt: this.regAt,
          sigs: this.sigPlace.map((p) => (p.k === 'c' ? p.v : p.g.map(exportName))),
          regClass: d.regs.map((_, i) => this.changes.of({ k: 'reg', slot: i })),
          memClass: d.mems.map((_, i) => this.changes.of({ k: 'mem', slot: i, index: { k: 'const', w: 1, v: 0n } })),
          loops: this.loops,
          next: this.nextPath,
          bytes: new Bytes(),
          steady: new Steady(this.d),
        },
      },
    };
  }

  // Begins what runs when the i32 on the stack is not 0, as the next test: it is counted, or the engine told its way.
  private if(bt?: number[]): void {
    const b = this.b;
    const odds = this.odds();
    if (this.countsAt !== null) {
      const at = this.countsAt + COUNT_BYTES * (this.tests - 1);
      const x = this.counted ??= b.kept(T_I32);
      b.set(x);
      this.countOne(at);
      b.i32(0); b.i32(0); b.mem(0x28, 2, at + 4); b.get(x); b.op(0x45, 0x6a); b.mem(0x36, 2, at + 4);
      b.get(x);
    }
    const way = odds && mostly(odds);
    if (way !== null) b.hint(way);
    b.if(bt);
  }

  private countOne(at: number): void {
    const b = this.b;
    b.i32(0); b.i32(0); b.mem(0x28, 2, at); b.i32(1); b.op(0x6a); b.mem(0x36, 2, at);
  }

  // Takes the number of the next test; what is known of it (null without a tally).
  private odds(): Odds | null {
    const i = this.tests++;
    return this.tally && oddsOf(this.tally, i);
  }

  // What the next test will be, without taking its number.
  private nextOdds(): Odds | null {
    return this.tally && oddsOf(this.tally, this.tests);
  }

  // Starts the body of a function with `params` wasm parameters.
  private begin(params: number): void {
    this.counted = null;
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
    this.current = r;
    this.crowded = this.expanded(r) > CROWDED;
    this.block(r.body, ret);
    this.crowded = false;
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
    this.if();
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
    this.if();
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
        const odds = this.nextOdds();
        if (mask !== null && odds && worthAlways(odds, this.settledWith(step))) {
          this.odds();
          b.op(0x1a);
          b.block();
        } else {
          this.if();
        }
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

  // The expression nodes of the values that a settle computes after the same test of changes as `step`, from it on.
  private settledWith(step: Step): number {
    let n = 0;
    for (let i = this.order!.indexOf(step); i < this.order!.length && this.order![i].mask === step.mask; i++) n += nodes(this.order![i].value, this.d.fns);
    return n;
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
      this.if();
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

  private loadReg(slot: number): void {
    const b = this.b;
    const k = kindOf(this.d.regs[slot].width);
    b.i32(0);
    b.mem(k === 'i32' ? 0x28 : 0x29, k === 'i32' ? 2 : 3, this.regAt[slot]);
    if (k === 'pair') { b.i32(0); b.mem(0x29, 3, this.regAt[slot] + 8); }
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
      if (l.reg) this.loadReg(l.slot);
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
  // The clock phase is written into the loop once: the one after a visit that ends the run is a call.
  private run(f: number, fSettle: number, fRefresh: number, fRest: number, fClock: number): void {
    this.begin(1);
    const b = this.b;
    const n = b.local(T_I32);
    const done = b.block();
    const next = b.loop();
    b.get(n); b.get(0); b.op(0x4f); b.brIf(done);
    b.get(n); b.get(0); b.i32(1); b.op(0x6b); b.op(0x46);
    this.if(); b.call(fSettle); b.else(); this.settleNeeded(fRefresh); b.end();
    if (this.a.hostWatch.length) {
      this.a.hostWatch.forEach((s, i) => {
        const k = kindOf(this.d.signals[s].width);
        this.sigValue(s, true);
        this.constant(1n, k);
        this.eq(k);
        if (i > 0) b.op(0x72);
      });
      this.if();
      b.call(fRest);
      b.get(n); b.call(this.fVisit);
      this.if(); b.call(fClock); b.get(n); b.i32(1); b.op(0x6a); b.op(0x0f); b.end();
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

  // The code of the clock phase, written into the function being generated: every tick body, in order; one larger than
  // TICK_SIZE is called instead.
  private clock(): void {
    this.d.ticks.forEach((t, i) => {
      const r = { name: t.instance, params: [], locals: t.locals, body: t.body };
      if (this.expanded(r) > TICK_SIZE) this.b.call(this.tickF[i]);
      else this.inline(r, [], null, false);
    });
  }

  // Whether the body being written takes a routine in place that is written in place of its calls. It depends on the Design
  // alone, so that each module of a Design (wasmProgramFor) has its tables and its tests in the same places.
  private takes(r: I.Routine): boolean {
    return !this.inlined.has(r) && (!this.crowded || this.expanded(r) <= FEW || bodySize(r.body) > INLINE_SIZE);
  }

  // Writes a routine in place of a call of it: its arguments into new locals, then its body in a block that its
  // returns leave (with the value, for a fn). Every local that the body may read before writing it is set to 0 first,
  // as at a call.
  private inline(r: I.Routine, args: I.Expr[], ret: number | null, raw: boolean): void {
    const b = this.b;
    const mark = b.mark();
    const params = r.params.map((w, i) => {
      const k = kindOf(w);
      this.exprAs(args[i], k);
      const ls = b.locs(k);
      [...ls].reverse().forEach((x) => b.set(x));
      return ls;
    });
    const saved = { localIdx: this.localIdx, localWidths: this.localWidths, retTo: this.retTo, raw: this.raw, current: this.current };
    this.localIdx = params;
    for (let i = r.params.length; i < r.locals.length; i++) this.localIdx[i] = b.locs(kindOf(r.locals[i]));
    readBeforeWritten(r.body, r.locals, r.params.length).forEach((early, i) => {
      if (!early || i < r.params.length) return;
      this.zero(kindOf(r.locals[i]));
      [...this.localIdx[i]].reverse().forEach((x) => b.set(x));
    });
    this.localWidths = r.locals;
    this.current = r;
    this.raw = raw;
    this.inlined.add(r);
    const k = ret === null ? null : kindOf(ret);
    this.retTo = b.block(k ? this.m.blockType(k) : [0x40]);
    this.block(r.body, ret);
    if (k) this.zero(k);
    b.end();
    this.inlined.delete(r);
    Object.assign(this, saved);
    b.release(mark);
  }

  // ----- statements ----------------------------------------------------------------------------------------------

  private block(body: I.Stmt[], ret: number | null): void {
    let marked = false; // whether the writes from here to the next statement that may return are noted
    let after = 0; // the statements before this one are done
    body.forEach((s, i) => {
      if (i < after) return;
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
      const mark = this.b.mark();
      const n = this.storeTogether(body, i);
      if (n) after = i + n; else this.stmt(s, ret);
      this.b.release(mark);
    });
  }

  // Bytes of a memory at a place that a local tells, and 1, 2 and so on after it, are read and written together where all
  // lie within the memory. `at`: how many after it an index is, or null.
  private after(index: I.Expr, local: number | null): { local: number; at: number } | null {
    const e = index.k === 'bin' && index.op === 'add' && index.r.k === 'const' && index.r.v < 4n ? { base: index.l, at: Number(index.r.v) } : { base: index, at: 0 };
    if (e.base.k !== 'local' || e.base.w !== 32 || (local !== null && e.base.slot !== local)) return null;
    return { local: e.base.slot, at: e.at };
  }

  private together(slot: number, local: number, n: number, then: (address: () => void, at: number) => void, otherwise: () => void, result?: Kind): void {
    const b = this.b;
    const place = this.localIdx[local][0];
    b.get(place); b.i32(this.d.mems[slot].size - n); b.op(0x4d); // le_u
    this.if(result ? this.m.blockType(result) : [0x40]);
    then(() => b.get(place), this.memAt[slot]);
    b.else();
    otherwise();
    b.end();
  }

  // Emits the 4 or 2 writes from statement i on, if they are of such bytes, and returns how many they are.
  private storeTogether(body: I.Stmt[], i: number): number {
    const first = body[i];
    if (first.k !== 'set' || first.place.k !== 'mem') return 0;
    const { slot } = first.place;
    const from = this.after(first.place.index, null);
    if (!from || from.at !== 0 || this.d.mems[slot].width !== 8 || this.d.mems[slot].size < 4) return 0;
    const plain = (e: I.Expr): boolean => {
      if (e.k !== 'local' && e.k !== 'const' && e.k !== 'slice' && e.k !== 'zext' && e.k !== 'bin' && e.k !== 'cat') return false;
      let yes = true;
      forChildren(e, (x) => { yes &&= plain(x); });
      return yes;
    };
    const values: I.Expr[] = [];
    for (let j = i; j < body.length && values.length < 4; j++) {
      const st = body[j];
      if (st.k !== 'set' || st.place.k !== 'mem' || st.place.slot !== slot || st.w !== 8 || st.lo !== 0 || !plain(st.value)) break;
      if (this.after(st.place.index, from.local)?.at !== values.length) break;
      values.push(st.value);
    }
    const n = values.length === 4 ? 4 : values.length >= 2 ? 2 : 0;
    if (n === 0) return 0;
    // Neighbouring parts of one value are one part of it.
    const parts: I.Expr[] = [];
    for (const v of values.slice(0, n)) {
      const last = parts.at(-1);
      if (last?.k === 'slice' && v.k === 'slice' && last.e.k === 'local' && v.e.k === 'local' && last.e.slot === v.e.slot && v.lo === last.lo + last.w) parts[parts.length - 1] = { ...last, w: last.w + v.w };
      else parts.push(v);
    }
    this.together(slot, from.local, n, (address, at) => {
      const { b } = this;
      address();
      this.expr(parts.length === 1 ? parts[0] : { k: 'cat', w: 8 * n, parts: [...parts].reverse() });
      b.mem(STORE[`${n as 2 | 4}i32`], 0, at);
      const written = this.writtenAt[slot];
      if (written !== null) for (const last of [0, n - 1]) markWritten(b, () => { address(); if (last) { b.i32(last); b.op(0x6a); } }, 1, written, this.mark);
    }, () => { for (let j = i; j < i + n; j++) this.stmt(body[j], null); });
    return n;
  }

  // Whether a joined value is of such bytes, which are then read.
  private loadTogether(e: I.Expr & { k: 'cat' }): boolean {
    const n = e.parts.length;
    const low = e.parts[n - 1];
    if (n > 4 || low.k !== 'mem' || (this.toldAt[low.slot] ?? null) !== null) return false;
    const { slot } = low;
    const from = this.after(low.index, null);
    if (!from || from.at !== 0 || this.d.mems[slot].width !== 8 || this.d.mems[slot].size < 4) return false;
    if (!e.parts.every((p, i) => p.k === 'mem' && p.slot === slot && this.after(p.index, from.local)?.at === n - 1 - i)) return false;
    const bytes = n === 3 ? 4 : n;
    this.together(slot, from.local, bytes, (address, at) => {
      address();
      this.b.mem(LOAD[`${bytes as 2 | 4}i32`], 0, at);
      if (n === 3) this.mask('i32', 24);
    }, () => this.joined(e), 'i32');
    return true;
  }

  private stmt(s: I.Stmt, ret: number | null): void {
    const b = this.b;
    switch (s.k) {
      case 'set': this.set(s); return;
      case 'if':
        this.test(s.cond);
        this.if();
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
        if (k === 'i32' && !s.samePath && !this.round && !this.raw) this.fours(s, counter);
        const comes = b.local(T_I32); // for a loop that has paths: whether the step comes first, or after a path
        const long = s.to - s.from > BigInt(LONG);
        if (s.samePath && !long) { b.i32(1); b.set(comes); }
        const out = b.block();
        const loop = b.loop();
        b.get(counter);
        c(s.to);
        b.op(k === 'i32' ? 0x4f : 0x5a); // ge_u
        b.brIf(out);
        b.get(counter);
        b.set(this.localIdx[s.local][0]);
        if (s.until) { this.test(s.until); b.brIf(out); }
        let body = s.body;
        if (k === 'i32' && s.samePath && !this.round && this.hasPaths(s, s.samePath)) {
          // What returns before the step does anything comes before its paths.
          const first = body.findIndex((x) => !(x.k === 'if' && x.else.length === 0 && x.then.length === 1 && x.then[0].k === 'return'));
          const ends = body.slice(0, first < 0 ? body.length : first);
          this.block(ends, ret);
          body = body.slice(ends.length);
          this.paths(s, s.samePath, [...(s.until ? [s.until] : []), ...ends.map((x) => (x as I.Stmt & { k: 'if' }).cond)], counter, comes, loop);
        }
        this.block(body, ret);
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
        if (this.inlineProc[s.proc] && this.takes(r)) { this.inline(r, s.args, null, false); return; }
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

  // Writes the steps of a loop that are done four at once (lanes.ts), when they can be.
  private fours(s: I.Stmt & { k: 'for' }, counter: number): void {
    const body = this.current?.body;
    if (!body) return;
    const { b, d } = this;
    let writes = false;
    statements(s.body, (x) => { if (x.k === 'set' && x.place.k === 'mem' && this.programAt[x.place.slot] !== null) writes = true; });
    if (writes) return;
    const outside = (local: number): boolean => {
      let reads = false;
      expressions([{ k: 'if', cond: { k: 'const', w: 1, v: 1n }, then: without(body, s), else: [] }], function visit(e): void {
        if (e.k === 'local' && e.slot === local) reads = true;
        forChildren(e, visit);
      });
      return reads;
    };
    const mask = (places: I.Place[]): bigint => places.reduce((m, p) => m | this.changes.of(p), 0n);
    writeLanes({
      b, d, memAt: this.memAt, writtenAt: this.writtenAt, tableAt: this.tabAt, mark: this.mark,
      scalar: (e, bits) => this.exprAs(e, bits === 32 ? 'i32' : 'i64'),
      localAt: (local) => this.localIdx[local][0],
      pure: (fn) => this.a.pure[fn],
      noted: (places) => { const m = mask(places); if (m) { b.gget(this.changed); b.i64(m); b.op(0x84); b.gset(this.changed); } },
    }, s, this.localWidths, counter, outside);
  }

  // Whether a loop with "same_path" can have paths: what its steps start from is in registers, memories and signals
  // alone, and what they leave is too. The local variables of a step are then nobody else's.
  private hasPaths(s: I.Stmt & { k: 'for' }, keys: I.Expr[]): boolean {
    const first = keys.every((e) => e.w <= 64) && this.current !== null;
    if (!first) return false;
    const reads = (each: (f: (e: I.Expr) => void) => void): Map<number, number> => {
      const n = new Map<number, number>();
      each(function visit(e): void {
        if (e.k === 'local') n.set(e.slot, (n.get(e.slot) ?? 0) + 1);
        forChildren(e, visit);
      });
      return n;
    };
    if (reads((f) => keys.forEach(f)).size) return false;
    const inside = reads((f) => { if (s.until) f(s.until); expressions(s.body, f); });
    const all = reads((f) => expressions(this.current!.body, f));
    return [...all].every(([l, n]) => (inside.get(l) ?? 0) === 0 || inside.get(l) === n);
  }

  // At the start of a step of a loop that has paths: runs the paths of the place at which the step starts, each until
  // one does a step, and then goes on with the loop from the step after it. When none does, the step runs as always.
  // A step that comes first in the loop, or after a path, is then counted: when enough of them have started here, the
  // host is asked to record a path. (The steps after it are in that path, and need none of their own.) In a loop of very many
  // steps, which mostly ends in the middle of what the program does, the first is not counted, but one at a place that is not
  // beyond that of the step before, as where the program does something once more.
  //
  // The places are in a table of PLACES entries of PLACE_BYTES bytes: the 64 bits of the first of the loop's keys, the
  // steps counted, and the first path (its number in the module's table of functions; 0: none). A place is at one of
  // the two entries that its key gives.
  private paths(s: I.Stmt & { k: 'for' }, keys: I.Expr[], ends: I.Expr[], counter: number, comes: number, next: object): void {
    const b = this.b;
    if (!this.often) {
      this.often = this.m.global(T_I32, 'often');
      this.nextPath = this.alloc(4 * MOST_PATHS);
      this.m.table = 'paths';
    }
    let inKey = 0;
    let bits = 0;
    while (inKey < keys.length && bits + keys[inKey].w <= 64) bits += keys[inKey++].w;
    let l = this.loops.findIndex((x) => x.loop === s);
    if (l < 0) l = this.loops.push({ loop: s, locals: this.localWidths, keys, ends, inKey, places: this.alloc(PLACE_BYTES * PLACES) }) - 1;
    const at = this.loops[l].places;
    const key = b.local(T_I64);
    const entry = b.local(T_I32);
    const path = b.local(T_I32);
    const to = b.local(T_I32);
    keys.slice(0, inKey).forEach((e, i) => {
      if (i) { b.get(key); b.i64(e.w); b.op(0x86); }
      this.exprAs(e, 'i64');
      if (i) b.op(0x84);
      b.set(key);
    });
    b.get(key); b.i64(PLACE_HASH); b.op(0x7e); b.i64(64 - Math.log2(PLACES)); b.op(0x88, 0xa7);
    b.i32(Math.log2(PLACE_BYTES)); b.op(0x74); b.set(entry);
    if (s.to - s.from > BigInt(LONG)) {
      const last = b.local(T_I64);
      b.get(key); b.get(last); b.op(0x58); b.get(comes); b.op(0x72); b.set(comes); // le_u
      b.get(key); b.set(last);
    }
    const out = b.block();
    const found = b.block();
    const is = (): void => { b.get(entry); b.mem(0x29, 3, at); b.get(key); b.op(0x51); b.brIf(found); };
    is();
    b.get(entry); b.i32(PLACE_BYTES); b.op(0x73); b.set(entry);
    is();
    b.get(comes); b.op(0x45); b.brIf(out);
    // A new place takes the entry of the two that has no path, or this one.
    b.get(entry); b.mem(0x28, 2, at + 12);
    this.if();
    b.get(entry); b.i32(PLACE_BYTES); b.op(0x73); b.set(entry);
    b.end();
    b.get(entry); b.get(key); b.mem(0x37, 3, at);
    b.get(entry); b.i64(0); b.mem(0x37, 3, at + 8);
    b.end();
    b.get(entry); b.mem(0x28, 2, at + 12); b.set(path);
    const none = b.block();
    const each = b.loop();
    b.get(path); b.op(0x45); b.brIf(none);
    b.get(counter); b.get(path); b.callIndirect(this.pathType); b.tee(to);
    b.get(counter); b.op(0x47);
    this.if();
    b.get(to); b.set(counter);
    b.i32(1); b.set(comes);
    b.br(next);
    b.end();
    b.get(path); b.i32(2); b.op(0x74); b.mem(0x28, 2, this.nextPath); b.set(path);
    b.br(each);
    b.end();
    b.end();
    b.get(comes); b.op(0x45); b.brIf(out);
    b.get(entry);
    b.get(entry); b.mem(0x28, 2, at + 8); b.i32(1); b.op(0x6a); b.tee(to);
    b.mem(0x36, 2, at + 8);
    b.get(to); b.gget(this.often); b.op(0x4e); // ge_s: the number may have fallen
    this.if();
    b.i32(l); b.get(entry); b.get(counter); b.call(this.fRecord);
    b.end();
    b.end();
    b.i32(0); b.set(comes);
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
      const k = kindOf(pw);
      const at = this.regAt[p.slot];
      b.i32(0);
      this.merged(s, pw, () => this.loadReg(p.slot));
      if (k === 'pair') {
        const hi = b.local(T_I64);
        b.set(hi);
        b.mem(0x37, 3, at);
        b.i32(0); b.get(hi); b.mem(0x37, 3, at + 8);
        return;
      }
      if (k === 'i32') b.mem(0x36, 2, at); else b.mem(0x37, 3, at);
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
      const written = this.writtenAt[p.slot];
      if (written !== null) markWritten(b, () => b.get(addr), eb, written, this.mark);
      const program = this.programAt[p.slot];
      if (program !== null) {
        b.get(addr); b.i32(alignOf(eb)); b.op(0x76); b.mem(LOAD['1i32'], 0, program);
        b.if();
        b.call(this.fRewrite);
        b.end();
      }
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
      this.if(bt);
      b.get(t);
      scale();
      b.set(addr);
    } else if (ik === 'i64') {
      const t = b.local(T_I64);
      this.expr(index);
      b.tee(t);
      b.i64(size);
      b.op(0x54); // lt_u
      this.if(bt);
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
      this.if(bt);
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
      // Each arm is a test. The one that runs in most of the runs is tried first, which a processor guesses better.
      const first = this.tests;
      const runs = arms.map(() => this.odds()?.made ?? 0);
      const best = firstArm(runs);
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
        if (best >= 0) {
          const arm = b.local(T_I32);
          b.tee(arm); b.i32(best); b.op(0x46);
          b.hint(1);
          b.brIf(labels[best]);
          b.get(arm);
        }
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
        if (this.countsAt !== null) this.countOne(this.countsAt + COUNT_BYTES * (first + i));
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
      this.if();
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

  // Shifts the pair in two locals by the amount in the local c, which is less than 128, leaving a pair. (WebAssembly takes
  // the amount of a shift of 64 bits modulo 64.)
  private shiftPair(op: 'shl' | 'shr', [lo, hi]: number[], c: number, w: number): void {
    const b = this.b;
    const amount = (): void => { b.get(c); b.op(0xad); };
    const [left, right] = [0x86, 0x88];
    b.get(c); b.i32(64); b.op(0x4f); // c >= 64
    this.if(this.m.blockType('pair'));
    if (op === 'shl') { b.i64(0); b.get(lo); amount(); b.op(left); }
    else { b.get(hi); amount(); b.op(right); b.i64(0); }
    b.else();
    // The bits that go from one half to the other are shifted by 1 and by 63 - c, so that none go for an amount of 0.
    const [from, to, own, other] = op === 'shl' ? [lo, hi, left, right] : [hi, lo, right, left];
    const across = (): void => {
      b.get(to); amount(); b.op(own);
      b.get(from); b.i64(1); b.op(other);
      b.i64(63); amount(); b.op(0x7d); b.op(other);
      b.op(0x84);
    };
    const within = (): void => { b.get(from); amount(); b.op(own); };
    if (op === 'shl') { within(); across(); } else { across(); within(); }
    b.end();
    if (op === 'shl') this.mask('pair', w);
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
      case 'reg': this.loadReg(e.slot); return;
      case 'sig': this.sigValue(e.slot); return;
      case 'local': this.localIdx[e.slot].forEach((x) => b.get(x)); return;
      case 'mem': this.read(this.memAt[e.slot], this.d.mems[e.slot].size, bytesOf(this.d.mems[e.slot].width), kindOf(this.d.mems[e.slot].width), k, e.index, e.slot); return;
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
      case 'cat': if (!this.loadTogether(e)) this.joined(e); return;
      case 'mux':
        this.test(e.c);
        if (k !== 'pair' && this.tally) {
          const spare = this.nextOdds()!;
          if (worthBoth(spare, this.cost(e.t) + this.cost(e.f))) {
            this.odds();
            const c = b.local(T_I32);
            b.set(c);
            this.expr(e.t);
            this.expr(e.f);
            b.get(c);
            b.op(0x1b); // select
            return;
          }
        }
        this.if(this.m.blockType(k));
        this.expr(e.t);
        b.else();
        this.expr(e.f);
        b.end();
        return;
      case 'call': {
        const r = this.d.fns[e.fn];
        if (r.sameAs) { this.instruction(INSTRUCTIONS.get(r.sameAs)!, e.args); return; }
        if (this.inlineFn[e.fn] && this.takes(r)) { this.inline(r, e.args, fnWidth(r), this.raw || this.a.pure[e.fn]); return; }
        e.args.forEach((x, i) => this.exprAs(x, kindOf(r.params[i])));
        if (this.tabled[e.fn]) { this.lookup(e.fn, r); return; }
        b.call(this.fnF[e.fn]);
        return;
      }
      case 'bin': this.binary(e); return;
    }
  }

  private joined(e: I.Expr & { k: 'cat' }): void {
    const k = kindOf(e.w);
    let shift = e.w;
    e.parts.forEach((p, i) => {
      shift -= p.w;
      this.exprAs(p, k);
      this.shlConst(k, shift, e.w);
      if (i > 0) this.logic(k, 'or');
    });
  }

  // An operand of an instruction on floating-point numbers, as such a number. What another such instruction gives needs
  // no step through its bits: only which bits a number has that is no number would be lost, and no instruction asks.
  private number(e: I.Expr, w: I.Width): void {
    const same = e.k === 'call' ? this.d.fns[e.fn].sameAs : undefined;
    const { params, result, code } = same ? INSTRUCTIONS.get(same)! : { params: [], result: 1, code: 0 };
    if (result === 32 || result === 64) {
      (e as I.Expr & { k: 'call' }).args.forEach((x, i) => this.number(x, params[i]));
      this.b.op(code);
      return;
    }
    this.exprAs(e, kindOf(w));
    this.b.op(w === 32 ? 0xbe : 0xbf);
  }

  // What an instruction gives for its operands; one on floating-point numbers, for their bits, as bits.
  private instruction({ params, result, code }: Instruction, args: I.Expr[]): void {
    const b = this.b;
    if (result === 6 || result === 7) { // it counts bits
      this.exprAs(args[0], kindOf(params[0]));
      b.op(code);
      this.convert(kindOf(params[0]), 'i32');
      return;
    }
    args.forEach((x, i) => this.number(x, params[i]));
    b.op(code);
    if (result === 1) return;
    const number = b.local(result === 32 ? T_F32 : T_F64);
    b.tee(number);
    b.op(result === 32 ? 0xbc : 0xbd);
    if (result === 32) b.i32(NAN[32]); else b.i64(NAN[64]);
    b.get(number); b.get(number);
    b.op(result === 32 ? 0x5b : 0x61, 0x1b);
  }

  // A read of a memory or table; an index past the end reads 0.
  private read(at: number, size: number, eb: number, ek: Kind, k: Kind, index: I.Expr, slot = -1): void {
    const b = this.b;
    const addr = b.local(T_I32);
    this.index(index, size, eb, addr, () => {
      const told = this.toldAt[slot] ?? null;
      if (told !== null) {
        const element = b.local(T_I32);
        b.get(addr); b.i32(alignOf(eb)); b.op(0x76); b.tee(element);
        b.mem(LOAD['1i32'], 0, told);
        b.gget(this.round); b.op(0x47);
        this.if();
        b.get(element); b.gget(this.round); b.mem(STORE['1i32'], 0, told);
        b.i32(slot); b.get(element); b.call(this.fSaw);
        b.end();
      }
      b.get(addr);
      b.mem(LOAD[`${eb}${ek}`], alignOf(eb), at);
      this.convert(ek, k);
    }, () => this.zero(k), k);
  }

  // The product of two pairs, (al, ah, bl, bh) -> a pair, from the products of the halves of the low halves.
  private wideMul(): void {
    this.begin(4);
    const b = this.b;
    const [al, ah, bl, bh] = [0, 1, 2, 3];
    const low = (x: number): void => { b.get(x); b.i64(0xffffffff); b.op(0x83); };
    const high = (x: number): void => { b.get(x); b.i64(32); b.op(0x88); };
    const [m, n] = [b.local(T_I64), b.local(T_I64)];
    b.get(al); b.get(bl); b.op(0x7e);
    high(al); low(bl); b.op(0x7e);
    low(al); low(bl); b.op(0x7e); b.i64(32); b.op(0x88, 0x7c); b.set(m);
    low(al); high(bl); b.op(0x7e); low(m); b.op(0x7c); b.set(n);
    high(al); high(bl); b.op(0x7e); high(m); b.op(0x7c); high(n); b.op(0x7c);
    b.get(al); b.get(bh); b.op(0x7e, 0x7c);
    b.get(ah); b.get(bl); b.op(0x7e, 0x7c);
    this.m.define(this.fWideMul, b);
  }

  // (al, ah, bl, bh, w, 0 for the quotient or 1 for the remainder) -> a pair, by long division in digits of 32 bits
  // (Knuth's algorithm D for a divisor of two digits). The host divides by what has more than 64 bits.
  private wideDiv(): void {
    this.begin(6);
    const b = this.b;
    const [al, ah, bl, bh, w, rest] = [0, 1, 2, 3, 4, 5];
    const [qh, s, d, u, l, rem] = [0, 1, 2, 3, 4, 5].map(() => b.local(T_I64));
    b.get(bh); b.op(0x50, 0x45); b.get(bl); b.op(0x50, 0x72);
    b.if();
    b.get(rest); b.i32(WIDE.divu); b.op(0x6a);
    b.get(al); b.get(ah); b.get(bl); b.get(bh); b.get(w); b.call(this.fWide); b.op(0x0f);
    b.end();
    // The high half of the quotient, and what is left of the high half to divide with the low one.
    b.get(ah); b.get(bl); b.op(0x80); b.set(qh);
    b.get(ah); b.get(bl); b.op(0x82); b.set(u);
    // The divisor with its highest bit set, and the rest shifted alike.
    b.get(bl); b.op(0x79); b.set(s);
    b.get(bl); b.get(s); b.op(0x86); b.set(d);
    b.get(u); b.get(s); b.op(0x86);
    b.get(al); b.i64(1); b.op(0x88); b.i64(63); b.get(s); b.op(0x7d, 0x88, 0x84); b.set(u);
    b.get(al); b.get(s); b.op(0x86); b.set(l);
    // One digit of the quotient, from u and the next digit of l; u is then what is left.
    const digit = (next: () => void): number => {
      const [q, r] = [b.local(T_I64), b.local(T_I64)];
      const high = (): void => { b.get(d); b.i64(32); b.op(0x88); };
      b.get(u); high(); b.op(0x80); b.set(q);
      b.get(u); high(); b.op(0x82); b.set(r);
      const out = b.block();
      const again = b.loop();
      b.get(q); b.i64(32); b.op(0x88, 0x50, 0x45);
      b.get(q); b.get(d); b.i64(0xffffffff); b.op(0x83, 0x7e);
      b.get(r); b.i64(32); b.op(0x86); next(); b.op(0x84, 0x56, 0x72); // gt_u
      b.op(0x45);
      b.brIf(out);
      b.get(q); b.i64(1); b.op(0x7d); b.set(q);
      b.get(r); high(); b.op(0x7c); b.tee(r);
      b.i64(32); b.op(0x88, 0x50);
      b.brIf(again);
      b.end();
      b.end();
      b.get(u); b.i64(32); b.op(0x86); next(); b.op(0x7c);
      b.get(q); b.get(d); b.op(0x7e, 0x7d); b.set(u);
      return q;
    };
    const q1 = digit(() => { b.get(l); b.i64(32); b.op(0x88); });
    const q0 = digit(() => { b.get(l); b.i64(0xffffffff); b.op(0x83); });
    b.get(u); b.get(s); b.op(0x88); b.set(rem);
    b.get(rest);
    b.if();
    b.get(rem); b.i64(0); b.op(0x0f);
    b.end();
    b.get(q1); b.i64(32); b.op(0x86); b.get(q0); b.op(0x7c);
    b.get(qh);
    this.m.define(this.fWideDiv, b);
  }

  // An operation on pairs; r null: zero. The module computes all but a shift to the right that keeps the sign, by an
  // amount that varies, which the host does.
  private wide(op: number, l: I.Expr, r: I.Expr | null, w: number): void {
    const b = this.b;
    if (op === WIDE.add || op === WIDE.sub || op === WIDE.neg) {
      const [al, ah, bl, bh] = [b.local(T_I64), b.local(T_I64), b.local(T_I64), b.local(T_I64)];
      if (op === WIDE.neg) this.zero('pair'); else this.exprAs(l, 'pair');
      b.set(ah); b.set(al);
      this.exprAs(op === WIDE.neg ? l : r!, 'pair');
      b.set(bh); b.set(bl);
      const code = op === WIDE.add ? 0x7c : 0x7d;
      const lo = b.local(T_I64);
      b.get(al); b.get(bl); b.op(code); b.tee(lo);
      b.get(ah); b.get(bh); b.op(code);
      if (op === WIDE.add) b.get(lo); else b.get(al); // the carry or the borrow of the low half
      if (op === WIDE.add) b.get(al); else b.get(bl);
      b.op(0x54, 0xad, code);
      this.mask('pair', w);
      return;
    }
    if (op === WIDE.mul) {
      this.exprAs(l, 'pair');
      this.exprAs(r!, 'pair');
      b.call(this.fWideMul);
      this.mask('pair', w);
      return;
    }
    if (op === WIDE.divu || op === WIDE.remu) {
      this.exprAs(l, 'pair');
      this.exprAs(r!, 'pair');
      b.i32(w);
      b.i32(op === WIDE.remu ? 1 : 0);
      b.call(this.fWideDiv);
      return;
    }
    if (op === WIDE.sext || (op === WIDE.sar && r!.k === 'const')) {
      const amount = (r as I.Expr & { k: 'const' }).v;
      const sw = op === WIDE.sext ? Number(amount) : w;
      const s = op === WIDE.sext ? 0 : amount >= BigInt(w) ? w - 1 : Number(amount);
      this.exprAs(l, 'pair');
      if (sw < 128) { b.i64(128 - sw); b.op(0x86); b.i64(128 - sw); b.op(0x87); }
      if (s > 0) {
        const [lo, hi] = [b.local(T_I64), b.local(T_I64)];
        b.set(hi); b.set(lo);
        if (s < 64) {
          b.get(lo); b.i64(s); b.op(0x88); b.get(hi); b.i64(64 - s); b.op(0x86, 0x84);
          b.get(hi); b.i64(s); b.op(0x87);
        } else {
          b.get(hi); b.i64(s - 64); b.op(0x87);
          b.get(hi); b.i64(63); b.op(0x87);
        }
      }
      this.mask('pair', w);
      return;
    }
    this.b.i32(op);
    this.exprAs(l, 'pair');
    if (r) this.exprAs(r, 'pair'); else this.zero('pair');
    this.b.i32(w);
    this.b.call(this.fWide);
  }

  // About what computing e here costs, in expression nodes, counted up to `most`; what may cost much more than its nodes
  // is taken as costing CALLED, and what has been computed already as costing 1.
  private cost(e: I.Expr, most = 100): number {
    if (this.hoistable(e) || (!this.raw && this.hoisted.has(e))) return 1;
    const { k } = e;
    const lazy = k === 'sig' && this.a.lazy[this.a.target[e.slot]];
    let n = k === 'call' || lazy || kindOf(e.w) === 'pair' || (k === 'bin' && (e.op === 'divu' || e.op === 'remu')) ? CALLED : 1;
    forChildren(e, (x) => { if (n < most) n += this.cost(x, most - n); });
    return n;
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
          // a < b when its high half is less, or the same with a lesser low half; a <= b when b < a does not hold.
          const swap = op === 'leu' || op === 'les';
          const [al, ah, bl, bh] = [b.local(T_I64), b.local(T_I64), b.local(T_I64), b.local(T_I64)];
          const high = (): void => {
            if ((op === 'lts' || op === 'les') && ow < 128) { b.i64(128 - ow); b.op(0x86); b.i64(128 - ow); b.op(0x87); }
          };
          this.expr(e.l); high(); b.set(ah); b.set(al);
          this.expr(e.r); high(); b.set(bh); b.set(bl);
          const [xl, xh, yl, yh] = swap ? [bl, bh, al, ah] : [al, ah, bl, bh];
          b.get(xl); b.get(yl); b.op(0x54);
          b.get(xh); b.get(yh); b.op(op === 'lts' || op === 'les' ? 0x53 : 0x54);
          b.get(xh); b.get(yh); b.op(0x51, 0x1b);
          if (swap) b.op(0x45);
          return;
        }
        const signed = op === 'lts' || op === 'les';
        this.expr(e.l); if (signed) sx();
        this.expr(e.r); if (signed) sx();
        const codes = { ltu: [0x49, 0x54], leu: [0x4d, 0x58], lts: [0x48, 0x53], les: [0x4c, 0x57] }[op];
        b.op(codes[ok === 'i32' ? 0 : 1]);
        return;
      }
      case 'and': case 'or':
        // Of a test, a module that counts makes each operand's, and one made for a tally those that are worth it.
        if (w === 1 && (this.countsAt !== null || this.tally)) {
          this.expr(e.l);
          const odds = this.nextOdds();
          if (odds && !worthSkipping(odds.made === 0 ? 0 : op === 'and' ? 1 - odds.yes : odds.yes, this.cost(e.r))) {
            this.odds();
            this.expr(e.r);
            this.logic(k, op);
            return;
          }
          this.if([T_I32]);
          if (op === 'and') { this.expr(e.r); b.else(); b.i32(0); } else { b.i32(1); b.else(); this.expr(e.r); }
          b.end();
          return;
        }
        both();
        this.logic(k, op);
        return;
      case 'xor': both(); this.logic(k, op); return;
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
        this.if(this.m.blockType(k));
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
        if (k === 'pair' && op === 'sar') { this.wide(WIDE.sar, e.l, e.r, w); return; }
        // The amount as an i32 clamped to w: every amount of at least w bits gives the same result.
        const x = b.locs(k); // low half first
        this.expr(e.l); for (const l of [...x].reverse()) b.set(l);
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
          b.get(x[0]); sx();
          b.i32(w - 1); b.get(c); b.get(c); b.i32(w - 1); b.op(0x4b); b.op(0x1b); // min(c, w - 1)
          if (k === 'i64') b.op(0xad);
          b.op(k === 'i32' ? 0x75 : 0x87);
          this.mask(k, w);
          return;
        }
        b.get(c); b.i32(w); b.op(0x4f); // c >= w
        this.if(this.m.blockType(k));
        this.zero(k);
        b.else();
        if (k === 'pair') this.shiftPair(op, x, c, w);
        else {
          b.get(x[0]); amount();
          if (op === 'shl') { b.op(k === 'i32' ? 0x74 : 0x86); this.mask(k, w); } else b.op(k === 'i32' ? 0x76 : 0x88);
        }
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

// A body without one of the loops in it.
function without(b: I.Stmt[], loop: I.Stmt): I.Stmt[] {
  return b.flatMap((s): I.Stmt[] => {
    if (s === loop) return [];
    if (s.k === 'if') return [{ ...s, then: without(s.then, loop), else: without(s.else, loop) }];
    if (s.k === 'for') return [{ ...s, body: without(s.body, loop) }];
    if (s.k === 'match') return [{ ...s, arms: s.arms.map((a) => ({ ...a, body: without(a.body, loop) })) }];
    return [s];
  });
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
    for (; j < out.length && out[j].mask === out[i].mask; j++) n += nodes(out[j].value, d.fns);
    if (out[i].mask !== null && n < LEAST_GROUP) for (let k = i; k < j; k++) out[k] = { ...out[k], mask: null };
    i = j;
  }
  return out;
}

// The nodes of an expression, and those in the loops of each fn that it calls: one without a loop costs about as much as
// the test that would skip it.
function nodes(e: I.Expr, fns: I.Routine[]): number {
  let n = 1;
  if (e.k === 'call') statements(fns[e.fn].body, (s) => { if (s.k === 'for') n += bodySize(s.body); });
  forChildren(e, (x) => { n += nodes(x, fns); });
  return n;
}

const programs = new WeakMap<I.Design, WasmProgram | Unsupported>();
const seeingPrograms = new WeakMap<I.Design, WasmProgram | Unsupported>();

// The module of a Design, made once per Design; throws Unsupported when the Design has none. One with `seeing` tells
// which elements of memories it reads (wasmSeen).
export function wasmProgram(d: I.Design, seeing = false): WasmProgram {
  const made = seeing ? seeingPrograms : programs;
  let p = made.get(d);
  if (!p) {
    try {
      p = new Generator(optimize(d), seeing ? PASSING : null).program();
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      p = e;
    }
    made.set(d, p);
  }
  if (p instanceof Unsupported) throw p;
  return p;
}

// The module of a Design made for what `tally` says that its machine does. It computes what the Design's other module does,
// and lays out its linear memory as that one does (WasmMachine.adopt).
export function wasmProgramFor(d: I.Design, tally: Tally): WasmProgram {
  return new Generator(optimize(d), null, tally).program();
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

const OFTEN = 3000; // how many steps start at a place before a path is made for it: about as many as repay making it
// Making paths may take this part of the time that the machine runs before more steps are asked for: a program that goes
// on to new places runs each path less. The number rises with the square of how far the time is beyond that.
const SHARE = 0.15;
const LONG = 512; // a loop of more steps is of very many
const NEVER = -0x40000000; // a count of steps from which no path is made for a place
const LATER = -20000; // a count of steps for a place whose next step gave no path
const FORGETS = 12; // how often all paths are given up because the program was written, before paths test it instead
const EACH = 6; // the most paths of one place
const TOGETHER = 24; // how many paths are waited for before their module is made while the machine runs

// The paths of one machine: recorded when its module asks (Generator.paths), compiled some at a time, and put into the
// module's table of functions, where it finds them.
type Made = { module: WebAssembly.Module; places: number[] }; // for each path of a module of paths, its place in the table

const PLACE_HASH = 0x9e3779b97f4a7c15n; // spreads the places of a loop over its table

class Paths {
  private readonly host: PathHost;
  private readonly from: ConstructorParameters<typeof Recorder>[1];
  private readonly ex: Exports;
  private readonly table: WebAssembly.Table;
  private readonly words: Uint32Array;
  private readonly counts: Int32Array;
  private readonly keys: BigUint64Array;
  private waiting: { loop: number; entry: number; key: bigint; path: Path }[] = [];
  readonly modules: Made[];
  private readonly often: number;
  private readonly memory: Uint8Array;
  private readonly program: (Uint8Array | null)[]; // see Layout.program
  private forgets = 0;
  private made = 1; // the number of the next path

  // `modules`: those that a machine has made whose linear memory this one's now holds.
  constructor(host: PathHost, m: Executor, ex: Exports, modules: readonly Made[], often: number) {
    this.host = host;
    this.often = often;
    this.modules = [...modules];
    this.ex = ex;
    this.table = ex.paths as WebAssembly.Table;
    this.words = new Uint32Array(ex.memory.buffer);
    this.counts = new Int32Array(ex.memory.buffer);
    this.keys = new BigUint64Array(ex.memory.buffer);
    const { regs, mems } = host.design;
    const bytes = new Uint8Array(ex.memory.buffer);
    const halves = new Uint16Array(ex.memory.buffer);
    this.from = {
      reg: (i) => (regs[i].width <= 32 ? this.words[host.regAt[i] / 4] : m.regValue(i)),
      mem: (i, k) => {
        const w = mems[i].width;
        const at = host.memAt[i];
        return w <= 8 ? bytes[at + k] : w <= 16 ? halves[at / 2 + k] : w <= 32 ? this.words[at / 4 + k] : m.memValue(i, k);
      },
      sig: (i) => m.signalValue(i),
    };
    this.memory = bytes;
    this.program = host.programAt.map((at, i) => (at === null ? null : bytes.subarray(at, at + mems[i].size)));
    for (const x of modules) this.place(x);
    this.ask();
  }

  // Whether a path relies on an element of a memory that holds programs.
  reliesOn(mem: number, index: number): boolean { return this.program[mem]?.[index] === 1; }

  // Gives up all paths, since an element that one relies on is written. (Their functions stay in the table.)
  forget(): void {
    this.forgets++;
    this.waiting = [];
    this.program.forEach((x) => x?.fill(0));
    for (const l of this.host.loops) this.memory.fill(0, l.places, l.places + PLACES * PLACE_BYTES);
  }

  private making = 0; // the milliseconds that making paths has taken
  private running = 0; // those that the machine has run, with that

  // Tells the module how many steps ask for the next path.
  private ask(): void {
    const much = this.often < OFTEN ? 0 : this.making / (SHARE * (this.running + 100));
    (this.ex.often as WebAssembly.Global).value = Math.floor(this.often * Math.max(1, much * much));
  }

  // The machine has run for so many milliseconds.
  ran(ms: number): void { this.running += ms; this.ask(); }

  private place({ module, places }: Made): void {
    const made = new WebAssembly.Instance(module, { main: this.ex as WebAssembly.ModuleImports }).exports;
    this.made += places.length;
    this.table.grow(Math.max(0, this.made - this.table.length));
    places.forEach((n, i) => this.table.set(n, made[`p${i}`] as () => void));
  }

  get count(): number { return this.made - 1; }

  // Whether a place of a loop, given by the 64 bits by which it is found, has a path, or one that is not yet made.
  private has(l: PathLoop, key: bigint): boolean {
    const at = Number(((key * PLACE_HASH) & 0xffffffffffffffffn) >> BigInt(64 - Math.log2(PLACES))) * PLACE_BYTES;
    return [at, at ^ PLACE_BYTES].some((x) => {
      const entry = l.places + x;
      return this.keys[entry / 8] === key && (this.words[entry / 4 + 3] !== 0 || this.counts[entry / 4 + 2] === NEVER);
    });
  }

  // Records the path that starts at step `step` of a loop, at the place of the entry.
  record(loop: number, entry: number, step: number): void {
    const l = this.host.loops[loop];
    const at = l.places + entry;
    if (this.made + this.waiting.length >= MOST_PATHS) { this.counts[at / 4 + 2] = NEVER; return; }
    const began = performance.now();
    this.host.relies = (mem, index) => { if (this.forgets >= FORGETS) return false; this.program[mem]![index] = 1; return true; };
    const path = new Recorder(this.host, this.from).record(l, step, (key) => this.has(l, key));
    this.making += performance.now() - began;
    this.counts[at / 4 + 2] = path ? NEVER : LATER;
    if (!path) return;
    this.waiting.push({ loop, entry, key: this.keys[at / 8], path });
    if (this.waiting.length >= TOGETHER) this.make();
  }

  // Compiles the paths recorded and puts each last among those of its place.
  make(): void {
    if (this.waiting.length === 0) return;
    const began = performance.now();
    const list = this.waiting;
    this.waiting = [];
    const bytes = pathModule(this.host, list.map((x) => ({ loop: this.host.loops[x.loop], path: x.path })));
    const first = this.made;
    const made = { module: new WebAssembly.Module(bytes as BufferSource), places: list.map((_, i) => first + i) };
    this.modules.push(made);
    this.place(made);
    this.making += performance.now() - began;
    this.ask();
    list.forEach((x, i) => {
      const at = this.host.loops[x.loop].places + x.entry;
      if (this.keys[at / 8] !== x.key) return; // another place has taken the entry
      const n = first + i;
      let link = at / 4 + 3;
      let before = 0;
      for (; this.words[link] !== 0; before++) link = this.host.next / 4 + this.words[link];
      this.words[link] = n;
      this.counts[at / 4 + 2] = before + 1 < EACH ? 0 : NEVER;
    });
  }
}

// All that a WasmMachine holds between two runs, for another machine of the same Design's modules, in this worker or in
// another one: its linear memory, which pieces of it are empty (emptyPieces) if that is known, the globals that hold its
// signals and marks, and the paths that it has made.
export type Held = { memory: Uint8Array; empty?: Uint8Array; globals: [string, number | bigint][]; paths: readonly Made[] };

// An executor that runs a module of a Design.
export class WasmMachine implements Executor {
  readonly design: I.Design;
  private readonly layout: Layout;
  private readonly saw: Saw;
  private readonly often: number;
  private readonly hostWatch: Set<number>;
  private readonly hostReads: Set<number>;
  private visit: (n: number) => boolean = () => false;
  // What follows is of the instance of the module, which `adopt` changes for another.
  private ex!: Exports;
  private regs!: (Uint32Array | BigUint64Array)[];
  private sigs!: (WebAssembly.Global[] | bigint)[];
  private views!: (Uint8Array | Uint16Array | Uint32Array | BigUint64Array)[];
  private written!: (Uint32Array | null)[];
  private marked!: WebAssembly.Global;
  private stale!: WebAssembly.Global;
  private changed!: WebAssembly.Global;
  private round!: WebAssembly.Global | null;
  private paths: Paths | null = null;

  constructor(design: I.Design, module: WebAssembly.Module, layout: Layout, often = OFTEN, saw: Saw = () => {}) {
    this.design = design;
    this.layout = layout;
    this.often = often;
    this.saw = saw;
    this.hostWatch = new Set(layout.hostWatch);
    this.hostReads = new Set(hostReads(design));
    this.begin(module);
    design.regs.forEach((r, i) => this.setRegValue(i, r.init));
    design.mems.forEach((m, i) => { if (m.init !== null) design.tables[m.init].values.forEach((v, k) => this.setMemValue(i, k, v)); });
    this.follow([]);
  }

  // Makes an instance of a module of the Design, whose state is all 0.
  private begin(module: WebAssembly.Module): void {
    const { design, layout } = this;
    const instance = new WebAssembly.Instance(module, { env: {
      wide,
      visit: (n: number) => (this.visit(n) ? 1 : 0),
      saw: this.saw,
      record: (loop: number, entry: number, step: number) => this.paths!.record(loop, entry, step),
      rewrite: () => this.paths!.forget(),
    } });
    this.ex = instance.exports as Exports;
    const g = (n: string): WebAssembly.Global => this.ex[n] as WebAssembly.Global;
    this.sigs = layout.sigs.map((x) => (typeof x === 'bigint' ? x : x.map(g)));
    this.stale = g(layout.stale);
    this.changed = g(layout.changed);
    this.round = layout.round === null ? null : g(layout.round);
    const buffer = this.ex.memory.buffer;
    this.regs = design.regs.map((x, i) => (x.width <= 32 ? new Uint32Array(buffer, layout.regs[i], 1) : new BigUint64Array(buffer, layout.regs[i], x.width <= 64 ? 1 : 2)));
    this.views = design.mems.map((m, i) => {
      const { at, bytes } = layout.mems[i];
      return bytes === 1 ? new Uint8Array(buffer, at, m.size) : bytes === 2 ? new Uint16Array(buffer, at, m.size) : bytes === 4 ? new Uint32Array(buffer, at, m.size) : new BigUint64Array(buffer, at, m.size);
    });
    this.written = design.mems.map((m, i) => (layout.written[i] === null ? null : new Uint32Array(buffer, layout.written[i], Math.ceil(m.size / WRITTEN_BLOCK))));
    this.marked = g(layout.mark);
    if (this.round) this.round.value = 1;
    this.ex.init();
    this.stale.value = 1;
    this.changed.value = -1n;
  }

  // Follows the paths of the state that the instance holds, `made` before it, and those made from here on.
  private follow(made: readonly Made[]): void {
    if (!this.layout.paths) return;
    this.paths = new Paths(this.layout.paths, this, this.ex, made, this.often);
  }

  held(): Held {
    const h = this.holds();
    const memory = new Uint8Array(h.memory.length);
    const empty = emptyPieces(h.memory);
    copyBytes(h.memory, memory, empty);
    return { ...h, memory, empty };
  }

  // What `held` gives, whose memory is the machine's own.
  private holds(): Held {
    return {
      memory: new Uint8Array(this.ex.memory.buffer, 0, this.layout.bytes),
      globals: Object.entries(this.ex).flatMap(([name, x]): [string, number | bigint][] => (x instanceof WebAssembly.Global ? [[name, x.value as number | bigint]] : [])),
      paths: this.paths?.modules ?? [],
    };
  }

  hold(h: Held): void {
    if (h.memory.byteLength !== this.layout.bytes) throw new Error('what a machine of another module held');
    copyBytes(h.memory, new Uint8Array(this.ex.memory.buffer, 0, h.memory.length), h.empty ?? emptyPieces(h.memory));
    for (const [name, value] of h.globals) (this.ex[name] as WebAssembly.Global).value = value;
    this.stale.value = 1;
    this.changed.value = -1n;
    this.follow(h.paths);
  }

  // What a machine whose module counts its tests has counted.
  tally(): Tally {
    const { bytes, tests } = this.layout;
    const counts = new Uint32Array(this.ex.memory.buffer, bytes, 2 * tests);
    const every = (odd: number): Float64Array => Float64Array.from({ length: tests }, (_, i) => counts[2 * i + odd]);
    return { made: every(0), zero: every(1) };
  }

  // Goes on, from where it is, with another module of its Design (wasmProgramFor).
  adopt(module: WebAssembly.Module): void {
    const h = this.holds();
    this.begin(module);
    this.hold(h);
  }

  // How many paths (paths.ts) have been made so far.
  get pathsMade(): number { return this.paths?.count ?? 0; }

  // Begins another round of a machine that tells what it reads: it tells of each element again.
  again(): void {
    if (this.round) this.round.value = (this.round.value as number) % 255 + 1;
  }

  settle(): void { this.ex.settle(); }
  clock(): void { this.ex.clock(); }

  step(): void {
    this.ex.settle();
    this.ex.clock();
  }

  run(ticks: number, watch: readonly number[], visit: (n: number) => boolean, reads?: readonly number[]): number {
    // (With nothing to watch, nothing is visited, and the module's own loop may stop at the host's signals all the same.)
    if (watch.length === 0 || (watch.length === this.hostWatch.size && watch.every((s) => this.hostWatch.has(s)))) {
      if (watch.length > 0) this.visit = visit;
      const began = performance.now();
      try {
        // A visitor that reads only the host's signals needs only what they depend on settled (settleHost).
        return watch.length === 0 || reads && reads.every((s) => this.hostReads.has(s)) ? this.ex.runHost(ticks) : this.ex.run(ticks);
      } finally {
        this.visit = () => false;
        this.paths?.make();
        this.paths?.ran(performance.now() - began);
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

  regValue(slot: number): bigint {
    const r = this.regs[slot];
    return r.length === 2 ? pairValue(r[0] as bigint, r[1] as bigint) : BigInt(r[0]);
  }
  setRegValue(slot: number, value: bigint): void {
    const r = this.regs[slot];
    if (r instanceof Uint32Array) r[0] = Number(value);
    else { r[0] = value; if (r.length === 2) r[1] = value >> 64n; }
    this.changed.value = -1n;
  }

  memValue(slot: number, index: number): bigint { return BigInt(this.views[slot][index]); }

  setMemValue(slot: number, index: number, value: bigint): void {
    const v = this.views[slot];
    if (this.paths?.reliesOn(slot, index) && BigInt(v[index]) !== value) this.paths.forget();
    if (v instanceof BigUint64Array) v[index] = value;
    else v[index] = Number(value);
    this.wrote(slot, index, 1);
    this.stale.value = 1;
    this.changed.value = -1n;
  }

  private wrote(slot: number, at: number, count: number): void {
    if (count > 0) this.written[slot]?.fill(this.marked.value as number, Math.floor(at / WRITTEN_BLOCK), Math.floor((at + count - 1) / WRITTEN_BLOCK) + 1);
  }

  mark(): number { return ++this.marked.value; }

  writtenSince(slot: number, since: number): number[] | null {
    const w = this.written[slot];
    if (!w) return null;
    const out: number[] = [];
    for (let b = 0; b < w.length; b++) if (w[b] >= since) out.push(b);
    return out;
  }

  copyMemory(slot: number, into: Uint32Array, at = 0): void {
    const c = this.views[slot];
    if (c instanceof BigUint64Array) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    into.set(c.subarray(at, Math.min(c.length, at + into.length)));
  }

  heldMemory(slot: number): Uint8Array | Uint16Array | Uint32Array | null {
    const c = this.views[slot];
    return c instanceof BigUint64Array ? null : c;
  }

  writeMemory(slot: number, from: Uint32Array, at = 0): void {
    const c = this.views[slot];
    if (c instanceof BigUint64Array) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    if (this.layout.program[slot] !== null && this.paths) {
      for (let i = 0; i < from.length && at + i < c.length; i++) if (this.paths.reliesOn(slot, at + i) && c[at + i] !== from[i]) { this.paths.forget(); break; }
    }
    c.set(from.length > c.length - at ? from.subarray(0, Math.max(0, c.length - at)) : from, at);
    this.wrote(slot, at, from.length);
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

// Runs a machine of the Design from what another held, for `ticks` ticks in which the host changes nothing, and counts
// its tests.
export function tallyOf(design: I.Design, h: Held, ticks: number): Tally {
  const { layout, bytes } = new Generator(optimize(design), null, h.memory.byteLength).program();
  const m = new WasmMachine(design, new WebAssembly.Module(bytes as BufferSource), layout);
  m.hold(h);
  m.run(ticks, [], () => false);
  return m.tally();
}

const modules = new WeakMap<I.Design, WebAssembly.Module>();
const seeingModules = new WeakMap<I.Design, WebAssembly.Module>();

// The tier of WebAssembly modules, which it makes and compiles when it first runs a Design. A Design that has no
// module (wasmSupport) throws Unsupported.
export const wasm: Tier = (design) => machineOf(design);

// The same tier, making a path (paths.ts) for each place at which `often` steps have started: for checks, which run a
// machine for far fewer ticks than a person does.
export const wasmWithPaths = (often: number) => (design: I.Design): WasmMachine => machineOf(design, often);

// The same tier, telling `saw` of the elements of memories of more than PASSING elements that the machine reads: of each
// once in a round, at about half of the tier's speed (WasmMachine.again).
export const wasmSeen = (saw: Saw) => (design: I.Design): WasmMachine => {
  const p = wasmProgram(design, true);
  let module = seeingModules.get(design);
  if (!module) seeingModules.set(design, module = new WebAssembly.Module(p.bytes as BufferSource));
  return new WasmMachine(design, module, p.layout, undefined, saw);
};

function machineOf(design: I.Design, often?: number): WasmMachine {
  const p = wasmProgram(design);
  let module = modules.get(design);
  if (!module) {
    module = new WebAssembly.Module(p.bytes as BufferSource);
    modules.set(design, module);
  }
  return new WasmMachine(design, module, p.layout, often);
}

// The module that the machines that `wasm` makes of a Design run, once it is compiled; and has those that it makes from
// here on run another of the Design's modules (wasmProgramFor).
export const usedModule = (design: I.Design): WebAssembly.Module => modules.get(design)!;
export function useModule(design: I.Design, module: WebAssembly.Module): void { modules.set(design, module); }

// The same tier, with a module made for a tally that `tally` gives for a number of tests: for checks.
export const wasmFor = (tally: (tests: number) => Tally, often?: number) => (design: I.Design): WasmMachine => {
  const m = machineOf(design, often);
  const p = wasmProgramFor(design, tally(wasmProgram(design).layout.tests));
  m.adopt(new WebAssembly.Module(p.bytes as BufferSource));
  return m;
};

// Compiles a Design's module without blocking (as a page must for a large module), so that `wasm` then runs it.
export async function prepareWasm(design: I.Design): Promise<void> {
  if (modules.has(design)) return;
  modules.set(design, await WebAssembly.compile(wasmProgram(design).bytes as BufferSource));
}
