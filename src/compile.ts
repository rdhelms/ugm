// The compiled tier: a Design is translated once into JavaScript source, which the host's JavaScript engine (Node
// or a browser) turns into machine code. The translation is mechanical and the same for every Design; it knows
// nothing about any particular machine.
//
// The compiled code must compute exactly what the reference interpreter (interpret.ts) computes, tick for tick, and
// lockstep.ts checks that it does. It differs only in how it holds values:
//   - A value of at most 32 bits is a JavaScript number, and every operation on it is written so that the result is
//     again an integer in 0 .. 2^w - 1. A wider value is a bigint, as in the reference interpreter.
//   - A register or signal of at most 30 bits is a JavaScript variable of the compiled program (a value that the
//     engine always holds as a small integer); one of 31 or 32 bits is an element of a Uint32Array; a wider one is
//     an element of an array of bigints. Each memory and table of at most 32 bits lives in the smallest typed array
//     that holds its elements.
//   - Locals of routines and tick bodies are JavaScript local variables; routines are JavaScript functions.
//   - A value that depends only on constants, tables, and memories that no tick body writes (such as content that
//     the host loads) cannot change while the machine runs. Each such signal and expression is computed once into a
//     variable, again at the first settle after the host writes a memory, and read from there.
//   - A comb signal that only comb assignments read (no tick body, procedure, or fn that they call, and not the host
//     while it runs the machine) is computed when a comb assignment first reads it in a settle, if at all. Settling
//     changes no state, so it gets the same value. In the last tick of each run, and before the host is called back
//     during a run, every signal is computed, so every signal value that anything outside can see is complete.
// The state is reached from outside only through the Executor interface, by slot, as exact bigints, so state
// tools, snapshots, and hashes are the same as on every other executor.
//
// The generated source is built only from a fixed vocabulary: JavaScript keywords, the helpers below, names made of
// a letter and a slot number (l3, r12, M0, F2, ...), and numeric literals. No name or other text of a description
// appears in it, and nothing a person loads into a machine's memories ever reaches it. A host that may not evaluate
// code at run time uses `programModule` ahead of time and the `precompiled` tier instead of `compiled`.

import type * as I from './ir.ts';
import type { Executor, Tier } from './executor.ts';
import { checkFits } from './interpret.ts';
import { sha256 } from './sha256.ts';
import { Analysis, fnWidth, forChildren, guards, isLeaf, SourceFinder, type Literal } from './analysis.ts';

const NUMBER_BITS = 32; // values of at most this many bits are JavaScript numbers; wider values are bigints

const isNumber = (w: number): boolean => w <= NUMBER_BITS;
const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;
const lit = (v: bigint, w: number): string => (isNumber(w) ? (v < 10n ? `${v}` : `0x${v.toString(16)}`) : `0x${v.toString(16)}n`);
const zero = (w: number): string => (isNumber(w) ? '0' : '0n');
// Wraps a number expression that is an integer of at most 53 bits, or an int32, to its low w bits (w <= 32).
const wrap = (code: string, w: number): string => (w === 32 ? `((${code}) >>> 0)` : `((${code}) & ${lit(maskOf(w), w)})`);

type Cells = Uint8Array | Uint16Array | Uint32Array | bigint[];

function cells(width: number, size: number): Cells {
  if (width <= 8) return new Uint8Array(size);
  if (width <= 16) return new Uint16Array(size);
  if (width <= 32) return new Uint32Array(size);
  return new Array<bigint>(size).fill(0n);
}

// Helpers that the generated code calls. Each takes and returns values in the representation described above.
const PRELUDE = `
const sx = (a, w) => (a << (32 - w)) >> (32 - w);
const amt = (b) => (b < 9007199254740991n ? Number(b) : 9007199254740991);
const divu = (a, b, m) => (b === 0 ? m : (a / b) >>> 0);
const remu = (a, b) => (b === 0 ? a : a % b);
const shl = (a, b, w, m) => (b >= w ? 0 : ((a << b) & m) >>> 0);
const shr = (a, b, w) => (b >= w ? 0 : a >>> b);
const sar = (a, b, w, m) => ((sx(a, w) >> (b >= w ? w - 1 : b)) & m) >>> 0;
const bdivu = (a, b, m) => (b === 0n ? m : a / b);
const bremu = (a, b) => (b === 0n ? a : a % b);
const bshl = (a, b, w) => (b >= w ? 0n : BigInt.asUintN(w, a << BigInt(b)));
const bshr = (a, b, w) => (b >= w ? 0n : a >> BigInt(b));
const bsar = (a, b, w) => BigInt.asUintN(w, BigInt.asIntN(w, a) >> BigInt(b >= w ? w : b));
`;

// The largest subject width for which a match whose patterns have "?" bits is compiled to a lookup table.
const DISPATCH_BITS = 12;
// The most bits that the parameters of a fn compiled to a table of its results may have together.
const TABLED_BITS = 12;
// Registers and signals of at most this many bits are variables of the compiled program.
const VARIABLE_BITS = 30;

type Value = number | bigint;
type Dispatch = Uint16Array | Uint32Array; // for each value of a match subject, the index of the arm that runs
type Instance = {
  settle: () => void;
  clock: () => void;
  invalidate: () => void; // a memory was written from outside: recompute what depends only on memories
  run: (ticks: number, visit: (n: number) => boolean) => number; // watches the host's frame and strobe signals
  runWatching: (ticks: number, watch: readonly number[], visit: (n: number) => boolean) => number;
  getReg: (slot: number) => Value;
  setReg: (slot: number, v: Value) => void;
  getSig: (slot: number) => Value;
  setSig: (slot: number, v: Value) => void;
};

// The function that the generated source defines: it makes one running instance from the machine's arrays.
export type Factory = (R: Uint32Array, RW: bigint[], S: Uint32Array, SW: bigint[], M: Cells[], T: Cells[], D: Dispatch[]) => Instance;

type Generated = {
  source: string;
  key: string; // the SHA-256 of the source
  counts: { R: number; RW: number; S: number; SW: number };
  hostWatch: number[];
  dispatch: Dispatch[];
};

type Program = {
  create: Factory;
  counts: { R: number; RW: number; S: number; SW: number };
  hostWatch: number[]; // the frame and strobe signals of the host interface
  tables: Cells[];
  dispatch: Dispatch[];
};

// Where the compiled program keeps each register or signal: a variable, or an element of one of its arrays.
function homes(items: { width: number }[], prefix: string, narrow: string, wide: string, counts: Record<string, number>): string[] {
  return items.map((x, i) => {
    if (x.width <= VARIABLE_BITS) return `${prefix}${i}`;
    const a = isNumber(x.width) ? narrow : wide;
    return `${a}[${counts[a]++}]`;
  });
}

// A switch over slots that reads or writes each home. A slot whose home is not its own (an alias) is never written. A
// write from outside may change what any value of the settle is computed from, so the next settle computes them all.
function accessors(name: string, h: string[], own: string[]): string {
  const get = h.map((x, i) => `case ${i}: return ${x};`).join('\n');
  const set = h.map((x, i) => (x === own[i] ? `case ${i}: ${x} = v; break;` : '')).join('\n');
  return `function get${name}(i) {\nswitch (i) {\n${get}\n}\n}\nfunction set${name}(i, v) {\n$all = 1;\nswitch (i) {\n${set}\n}\n}`;
}

// A value that the settle computes: an eagerly computed comb signal, or an expression that comb assignments share
// (a node), with the guard test under which settleNeeded computes it (null: always).
type Item = { sig: number | null; node: number | null; expr: I.Expr; test: string | null };
// Consecutive items with the same test and the same roots, computed together when their flag is set.
type Group = { flag: string; test: string | null; items: Item[] };

class Generator {
  readonly d: I.Design;
  readonly counts = { R: 0, RW: 0, S: 0, SW: 0 };
  readonly regHome: string[];
  readonly sigHome: string[]; // where each signal's value is read from: its own home, or that of the signal it equals
  private readonly sigOwn: string[]; // where each signal would be kept if it had a value of its own
  readonly hostWatch: number[];
  readonly dispatch: Dispatch[] = [];
  private readonly readers = new Map<string, string>(); // bounds-checked readers of memories and tables
  private temps = 0;
  private localWidths: number[] = [];
  private readonly a: Analysis;
  private readonly pure: boolean[];
  private readonly fixedSig: boolean[];
  private readonly lazy: boolean[];
  private guardedSigs = new Set<number>(); // the signals whose comb assignment settleNeeded computes only when its guard holds
  private readonly target: number[];
  private readonly fixedVars = new Map<string, string>(); // the code of each fixed expression, and its variable
  private raw = false; // while generating the code of a fixed value itself
  private readonly memos: string[] = []; // the variables of the fns that keep their last arguments and result
  private readonly below = new Map<number, bigint>(); // locals of the loops being generated, each below its bound
  // The change-driven settle (plan): the groups of items in the order a settle computes them; the shared expressions
  // that are nodes, each with its variable; and for each register and memory, and each item that settleNeeded may
  // leave uncomputed, the statements that set the flags of the groups to compute again when it changes.
  private groups: Group[] = [];
  private readonly nodes = new Map<I.Expr, string>();
  private nodesOn = false; // while generating the settle's items, which read nodes from their variables
  private regMarks: string[] = [];
  private memMarks: string[] = [];
  private readonly itemMarks = new Map<Item, string>();

  constructor(d: I.Design) {
    this.d = d;
    const a = new Analysis(d);
    this.a = a;
    this.pure = a.pure;
    this.fixedSig = a.fixedSig;
    this.lazy = a.lazy;
    this.target = a.target;
    this.hostWatch = a.hostWatch;
    this.regHome = homes(d.regs, 'r', 'R', 'RW', this.counts);
    this.sigOwn = homes(d.signals, 's', 'S', 'SW', this.counts);
    this.sigHome = d.signals.map((x, k) => {
      const c = a.constant[k];
      return c !== null ? lit(c, x.width) : this.sigOwn[a.target[k]];
    });
  }

  private key(e: I.Expr): string {
    return this.a.key(e);
  }

  private fixed(e: I.Expr): boolean {
    return this.a.fixed(e);
  }

  // A read of a signal: through the function that computes it when it is computed when first read.
  private sigRead(slot: number): string {
    const t = this.target[slot];
    return this.lazy[t] && !this.raw ? `G${t}()` : this.sigHome[slot];
  }

  private hoistable(e: I.Expr): boolean {
    return !this.raw && !isLeaf(e) && this.fixed(e);
  }

  // The variable that holds a fixed expression.
  private fixedVar(e: I.Expr): string {
    this.raw = true;
    const code = this.exprOnce(e);
    this.raw = false;
    let name = this.fixedVars.get(code);
    if (!name) {
      name = `$v${this.temps++}`;
      this.fixedVars.set(code, name);
    }
    return name;
  }

  // Recomputes every fixed signal (in comb order) and then every fixed expression.
  private refresh(): string {
    const out: string[] = [];
    this.raw = true;
    for (const c of this.d.comb) {
      if (this.sigHome[c.signal] === this.sigOwn[c.signal] && this.fixedSig[c.signal]) out.push(`${this.sigOwn[c.signal]} = ${this.exprOnce(c.value)};`);
    }
    this.raw = false;
    for (const [code, name] of this.fixedVars) out.push(`${name} = ${code};`);
    const forget = this.memos.filter((m) => m.startsWith('$h')).map((m) => `\n${m} = 0;`).join('');
    return `function refresh() {\nstale = false;\n${out.join('\n')}\n}\nfunction invalidate() {\nstale = true;\n$all = 1;${forget}\n}`;
  }

  source(): string {
    const d = this.d;
    this.plan();
    const parts: string[] = [];
    // A pure fn holds no fixed variables of its own: refresh calls pure fns, and computes fixed values only once.
    const tabled = d.fns.map((_, i) => this.tabled(i));
    d.fns.forEach((r, i) => {
      this.raw = this.pure[i];
      if (tabled[i]) {
        parts.push(this.routine(`H${i}`, r, fnWidth(r)), this.tableOf(i, r));
      } else if (this.remembers(i)) {
        parts.push(this.routine(`H${i}`, r, fnWidth(r)), this.remembered(i, r));
      } else {
        parts.push(this.routine(`F${i}`, r, fnWidth(r)));
      }
      this.raw = false;
    });
    d.procs.forEach((r, i) => parts.push(this.routine(`P${i}`, r, null)));
    d.ticks.forEach((t, i) => parts.push(this.routine(`B${i}`, { name: t.instance, params: [], locals: t.locals, body: t.body }, null)));
    parts.push(this.settle());
    parts.push(this.refresh());
    parts.push(`function clock() {\n${d.ticks.map((_, i) => `B${i}();`).join('\n')}\n}`);
    const one = (slot: number): string => `${this.sigHome[slot]} === ${isNumber(d.signals[slot].width) ? '1' : '1n'}`;
    const checkAll = this.hostWatch.length ? `if (${this.hostWatch.map(one).join(' || ')}) { settleRest(); if (visit(n)) { clock(); return n + 1; } }\n` : '';
    parts.push(`function run(ticks, visit) {\nlet n = 0;\nfor (; n < ticks; n++) {\nif (n === ticks - 1) settle(); else settleNeeded();\n${checkAll}clock();\n}\nreturn n;\n}`);
    // A watched signal is exact after settleNeeded unless its comb assignment is guarded (settleRest completes those);
    // when every watched one is exact, the rest of the settle waits for a tick in which one of them is 1.
    const exact = d.signals.map((_, k) => !this.guardedSigs.has(this.target[k]));
    const watchGet = d.signals.map((_, k) => `case ${k}: return ${this.sigRead(k)};`).join('\n');
    parts.push(`const EXACT = [${exact.join(', ')}];
function watchSig(i) {
switch (i) {
${watchGet}
}
}
function runWatching(ticks, watch, visit) {
let exact = true;
for (let k = 0; k < watch.length; k++) if (!EXACT[watch[k]]) exact = false;
let n = 0;
for (; n < ticks; n++) {
if (n === ticks - 1 || !exact) settle(); else settleNeeded();
for (let k = 0; k < watch.length; k++) {
const v = watchSig(watch[k]);
if (v === 1 || v === 1n) {
if (exact && n !== ticks - 1) settleRest();
if (visit(n)) { clock(); return n + 1; }
break;
}
}
clock();
}
return n;
}`);
    parts.push(accessors('Reg', this.regHome, this.regHome), accessors('Sig', this.sigHome, this.sigOwn));
    // The tables of the tabled fns, each filled after those of the fns that it calls.
    const filled = new Set<number>();
    const fill = (i: number): void => {
      if (filled.has(i)) return;
      filled.add(i);
      this.callees(d.fns[i].body).forEach((j) => { if (tabled[j]) fill(j); });
      parts.push(this.fillTable(i, d.fns[i]));
    };
    d.fns.forEach((_, i) => { if (tabled[i]) fill(i); });
    // Variables, not lets: the engine then checks no temporal dead zone on each access from the functions below.
    const variables = [...this.regHome, ...this.sigOwn.filter((h, i) => h === this.sigHome[i])].filter((h) => !h.includes('['));
    const head = [
      ...(variables.length ? [`var ${variables.map((v) => `${v} = 0`).join(', ')};`] : []),
      `var stale = true, $all = 0, E = 0${this.groups.map((g) => `, ${g.flag} = 1`).join('')}${[...this.nodes.values()].map((v) => `, ${v} = ${zero(this.nodeWidth(v))}`).join('')}${this.memos.map((v) => `, ${v} = 0`).join('')}${[...this.fixedVars.values()].map((v) => `, ${v} = 0`).join('')}${this.d.signals.map((_, k) => (this.lazy[k] ? `, $e${k} = -1` : '')).join('')};`,
      ...d.mems.map((_, i) => `const M${i} = M[${i}];`),
      ...d.tables.map((_, i) => `const T${i} = T[${i}];`),
      ...this.dispatch.map((_, i) => `const D${i} = D[${i}];`),
      ...this.readers.values(),
    ];
    return `"use strict";\n${PRELUDE}\nreturn function create(R, RW, S, SW, M, T, D) {\n${head.join('\n')}\n${parts.join('\n')}\nreturn { settle, clock, invalidate, run, runWatching, getReg, setReg, getSig, setSig };\n};\n`;
  }

  // Whether a fn is compiled to a table of its results, one for each value of its parameters: its result depends only
  // on its arguments (it reads no register, signal or memory, and calls only such fns), its result is a number, and
  // its parameters have at most TABLED_BITS bits together. The table is filled when the program is created, by the
  // routine that computes the fn (H), so a call gives exactly what that routine gives.
  private tabled(i: number): boolean {
    const seen = new Set<number>();
    const noMemory = (j: number): boolean => {
      if (seen.has(j)) return true;
      seen.add(j);
      let ok = this.pure[j];
      const visit = (e: I.Expr): void => {
        if (e.k === 'mem') ok = false;
        if (e.k === 'call' && !noMemory(e.fn)) ok = false;
        forChildren(e, visit);
      };
      this.exprsOf(this.d.fns[j].body, visit);
      return ok;
    };
    const r = this.d.fns[i];
    const bits = r.params.reduce((n, w) => n + w, 0);
    return bits > 0 && bits <= TABLED_BITS && isNumber(fnWidth(r)) && noMemory(i);
  }

  // Calls f on each expression of a body, at its top.
  private exprsOf(b: I.Stmt[], f: (e: I.Expr) => void): void {
    for (const st of b) {
      if (st.k === 'set') { f(st.value); if (st.place.k === 'mem') f(st.place.index); }
      else if (st.k === 'if') { f(st.cond); this.exprsOf(st.then, f); this.exprsOf(st.else, f); }
      else if (st.k === 'match') { f(st.subject); st.arms.forEach((a) => this.exprsOf(a.body, f)); }
      else if (st.k === 'for') this.exprsOf(st.body, f);
      else if (st.k === 'proc') st.args.forEach(f);
      else if (st.k === 'return' && st.value) f(st.value);
    }
  }

  // The fns that a body calls.
  private callees(b: I.Stmt[]): Set<number> {
    const out = new Set<number>();
    const visit = (e: I.Expr): void => {
      if (e.k === 'call') out.add(e.fn);
      forChildren(e, visit);
    };
    this.exprsOf(b, visit);
    return out;
  }

  // A tabled fn: its table, indexed by its arguments side by side (the first the highest), and its lookup.
  private tableOf(i: number, r: I.Routine): string {
    const w = fnWidth(r);
    const size = 2 ** r.params.reduce((n, x) => n + x, 0);
    const array = w <= 8 ? 'Uint8Array' : w <= 16 ? 'Uint16Array' : 'Uint32Array';
    const ps = r.params.map((_, k) => `l${k}`);
    let index = '';
    let shift = 0;
    for (let k = r.params.length - 1; k >= 0; k--) {
      index = shift === 0 ? ps[k] : `(${ps[k]} * ${2 ** shift}) + ${index}`;
      shift += r.params[k];
    }
    return `const Q${i} = new ${array}(${size});\nfunction F${i}(${ps.join(', ')}) {\nreturn Q${i}[${index}];\n}`;
  }

  private fillTable(i: number, r: I.Routine): string {
    const ps = r.params.map((_, k) => `l${k}`);
    const loops = ps.map((p, k) => `for (let ${p} = 0; ${p} < ${2 ** r.params[k]}; ${p}++) {`).join('\n');
    return `${loops}\nQ${i}[${(() => {
      let index = '';
      let shift = 0;
      for (let k = r.params.length - 1; k >= 0; k--) {
        index = shift === 0 ? ps[k] : `(${ps[k]} * ${2 ** shift}) + ${index}`;
        shift += r.params[k];
      }
      return index;
    })()}] = H${i}(${ps.join(', ')});\n${ps.map(() => '}').join('\n')}`;
  }

  // Whether a fn keeps its last arguments and result: it is pure (its result depends only on its arguments, and on
  // memories that only the host writes), its parameters are numbers, and it computes on values wider than 32 bits,
  // which costs more than comparing its arguments.
  private remembers(i: number): boolean {
    const r = this.d.fns[i];
    if (!this.pure[i] || !r.params.every(isNumber)) return false;
    let wide = r.locals.some((w) => !isNumber(w));
    const visit = (e: I.Expr): void => {
      if (!isNumber(e.w)) wide = true;
      forChildren(e, visit);
    };
    const body = (b: I.Stmt[]): void => {
      for (const st of b) {
        if (st.k === 'set') { visit(st.value); if (st.place.k === 'mem') visit(st.place.index); }
        else if (st.k === 'if') { visit(st.cond); body(st.then); body(st.else); }
        else if (st.k === 'match') { visit(st.subject); st.arms.forEach((a) => body(a.body)); }
        else if (st.k === 'for') body(st.body);
        else if (st.k === 'return' && st.value) visit(st.value);
      }
    };
    body(r.body);
    return wide;
  }

  // A fn that keeps its last arguments and result: it calls the routine that computes it (H) only when an argument
  // differs from the last call's, or when the host has written a memory since then.
  private remembered(i: number, r: I.Routine): string {
    const ps = r.params.map((_, k) => `l${k}`);
    const last = ps.map((_, k) => `$a${i}_${k}`);
    this.memos.push(`$h${i}`, `$z${i}`, ...last);
    const same = ps.map((p, k) => ` && ${p} === ${last[k]}`).join('');
    return `function F${i}(${ps.join(', ')}) {
if ($h${i}${same}) return $z${i};
${ps.map((p, k) => `${last[k]} = ${p};`).join('\n')}
$z${i} = H${i}(${ps.join(', ')});
$h${i} = 1;
return $z${i};
}`;
  }

  // The plan of the change-driven settle. The settle computes an item only when something it can change with may have
  // changed since it was last computed, and gives the same values as computing every item:
  //   - An item that settleNeeded always computes (unguarded) is computed again whenever one of its roots changes: a
  //     register or memory that it reads, directly or through the unguarded items that it reads (a write in the clock
  //     phase that changes the value sets the flags of the groups whose roots hold it). So whenever its sources may
  //     have changed, it and everything unguarded that reads it are computed again in the same settle, in comb order.
  //   - An item that settleNeeded may leave uncomputed (guarded) is compared with its value when computed, and when the
  //     value changes, sets the flags of the groups that read it (directly or through unguarded items).
  //   - A write from outside (a register, a signal, or a memory) sets every flag.
  // A shared expression that may read a guarded item, directly or through unguarded ones, is no node: it is computed
  // where it is used, so that every node is exact once settleNeeded has run.
  private plan(): void {
    const d = this.d;
    const a = this.a;
    const guard = guards(a);
    const test = (g: Literal[]): string => g.map((l) => (l.reg ? `${this.regHome[l.slot]} === ${lit(l.value, this.d.regs[l.slot].width)}` : `${this.sigHome[l.slot]} === ${lit(l.value, this.d.signals[l.slot].width)}`)).join(' && ');
    const eager = d.comb.filter((c) => this.sigHome[c.signal] === this.sigOwn[c.signal] && !this.fixedSig[c.signal] && !this.lazy[c.signal]);
    const sigTest = new Map<number, string | null>();
    for (const c of eager) {
      const g = guard[c.signal] ?? [];
      sigTest.set(c.signal, g.length ? test(g) : null);
    }
    // The expressions that the eager signals' assignments share (as comb "let" bindings do).
    const counts = new Map<I.Expr, number>();
    const count = (e: I.Expr): void => {
      if (isLeaf(e) || this.fixed(e)) return;
      const n = counts.get(e) ?? 0;
      counts.set(e, n + 1);
      if (n === 0) forChildren(e, count);
    };
    for (const c of eager) count(c.value);
    const shared = new Set([...counts].filter(([, n]) => n > 1).map(([e]) => e));
    const finder = new SourceFinder(a);
    const sources = new Map<I.Expr, ReturnType<SourceFinder['of']>>();
    const sourcesOf = (e: I.Expr) => {
      let s = sources.get(e);
      if (!s) {
        s = finder.of(e, (x) => shared.has(x));
        sources.set(e, s);
      }
      return s;
    };
    // Which shared expressions may read a guarded signal (tainted), directly or through unguarded values.
    const sigTainted = new Map<number, boolean>();
    const exprTainted = new Map<I.Expr, boolean>();
    const tainted = (e: I.Expr): boolean => {
      let t = exprTainted.get(e);
      if (t === undefined) {
        const s = sourcesOf(e);
        t = [...s.sigs].some((k) => sigTest.get(k) !== undefined && (sigTest.get(k) !== null || sigTainted.get(k) === true)) || [...s.stops].some(tainted);
        exprTainted.set(e, t);
      }
      return t;
    };
    for (const c of eager) sigTainted.set(c.signal, sigTest.get(c.signal) !== null || tainted(c.value));
    // The items in the order a settle computes them: the signals in comb order, each node just before the first item
    // that reads it. A node is computed under a guard only when every item that reads it is a signal of one run of
    // consecutive signals with that guard.
    const run = new Map<number, number>(); // each eager signal's run of consecutive signals with the same test
    eager.forEach((c, i) => run.set(c.signal, i > 0 && sigTest.get(c.signal) === sigTest.get(eager[i - 1].signal) ? run.get(eager[i - 1].signal)! : i));
    const users = new Map<I.Expr, { sigs: number[]; nodes: number }>();
    const nodeExprs = [...shared].filter((e) => !tainted(e));
    const isNode = new Set(nodeExprs);
    // The shared expressions that an expression reads first: itself when it is shared, else those it stops at.
    const firsts = (e: I.Expr, root: boolean): Iterable<I.Expr> => (root && shared.has(e) ? [e] : sourcesOf(e).stops);
    const use = (e: I.Expr, sig: number | null, root = false): void => {
      for (const x of firsts(e, root)) {
        if (!isNode.has(x)) { use(x, sig); continue; }
        const u = users.get(x) ?? { sigs: [], nodes: 0 };
        if (sig === null) u.nodes++; else u.sigs.push(sig);
        users.set(x, u);
      }
    };
    for (const c of eager) use(c.value, c.signal, true);
    for (const e of nodeExprs) use(e, null);
    const items: Item[] = [];
    const placed = new Set<I.Expr>();
    const place = (e: I.Expr, root = false): void => {
      for (const x of firsts(e, root)) {
        if (!isNode.has(x)) { place(x); continue; }
        if (placed.has(x)) continue;
        placed.add(x);
        place(x);
        const u = users.get(x)!;
        const one = u.nodes === 0 && u.sigs.every((k) => run.get(k) === run.get(u.sigs[0]));
        const name = `$n${this.nodes.size}`;
        this.nodes.set(x, name);
        this.nodeWidths.set(name, x.w);
        items.push({ sig: null, node: this.nodes.size - 1, expr: x, test: one ? sigTest.get(u.sigs[0])! : null });
      }
    };
    for (const c of eager) {
      place(c.value, true);
      items.push({ sig: c.signal, node: null, expr: c.value, test: sigTest.get(c.signal)! });
    }
    // Each item's roots and the guarded items it reads, directly or through unguarded items.
    const roots = new Map<Item, Set<string>>();
    const reads = new Map<Item, Set<Item>>();
    const bySig = new Map<number, Item>();
    const byNode = new Map<I.Expr, Item>();
    for (const it of items) {
      if (it.sig !== null) bySig.set(it.sig, it);
      else byNode.set(it.expr, it);
      const r = new Set<string>();
      const g = new Set<Item>();
      // A signal whose value is a shared expression reads only that expression.
      const whole = it.sig !== null && shared.has(it.expr);
      const s = whole ? { regs: new Set<number>(), mems: new Set<number>(), sigs: new Set<number>(), stops: new Set([it.expr]) } : sourcesOf(it.expr);
      s.regs.forEach((x) => r.add(`r${x}`));
      s.mems.forEach((x) => r.add(`m${x}`));
      const from = (dep: Item | undefined): void => {
        if (!dep) return; // an input, or a signal that no settle computes: it changes only when the host writes
        if (dep.test !== null) g.add(dep);
        else { roots.get(dep)!.forEach((x) => r.add(x)); reads.get(dep)!.forEach((x) => g.add(x)); }
      };
      s.sigs.forEach((k) => from(bySig.get(k)));
      const stops = (e: I.Expr, root = false): void => {
        for (const x of root ? s.stops : sourcesOf(e).stops) {
          if (isNode.has(x)) from(byNode.get(x));
          else {
            const inner = sourcesOf(x);
            inner.regs.forEach((y) => r.add(`r${y}`));
            inner.mems.forEach((y) => r.add(`m${y}`));
            inner.sigs.forEach((k) => from(bySig.get(k)));
            stops(x);
          }
        }
      };
      stops(it.expr, true);
      roots.set(it, r);
      reads.set(it, g);
    }
    // The groups: the items of one instance of the description with the same test, each item joining the last group
    // of its instance and test when everything it reads is computed before that group's end (otherwise it starts a
    // new group). An item computed in a group is computed in that group's place.
    const instance = (it: Item): string => {
      const k = it.sig ?? users.get(it.expr)!.sigs[0] ?? -1;
      const path = k >= 0 ? d.signals[k].path : '';
      return path.slice(0, Math.max(0, path.lastIndexOf('.')));
    };
    const deps = new Map<Item, Item[]>();
    for (const it of items) {
      const out: Item[] = [];
      const whole = it.sig !== null && shared.has(it.expr);
      const visit = (e: I.Expr, root: boolean): void => {
        const src = root && whole ? null : sourcesOf(e);
        if (src) src.sigs.forEach((k) => { const x = bySig.get(k); if (x) out.push(x); });
        for (const x of root && whole ? [e] : src!.stops) {
          if (isNode.has(x)) out.push(byNode.get(x)!);
          else visit(x, false);
        }
      };
      visit(it.expr, true);
      deps.set(it, out);
    }
    const groupOf = new Map<Item, Group>();
    const lastOf = new Map<string, number>();
    for (const it of items) {
      const k = `${it.test}|${instance(it)}`;
      const at = lastOf.get(k);
      const index = (g: Group): number => this.groups.indexOf(g);
      if (at !== undefined && deps.get(it)!.every((x) => index(groupOf.get(x)!) <= at)) {
        this.groups[at].items.push(it);
        groupOf.set(it, this.groups[at]);
      } else {
        this.groups.push({ flag: `$d${this.groups.length}`, test: it.test, items: [it] });
        groupOf.set(it, this.groups[this.groups.length - 1]);
        lastOf.set(k, this.groups.length - 1);
      }
    }
    const marks = (gs: Iterable<Group>): string => {
      const flags = [...new Set([...gs].map((g) => g.flag))];
      return flags.length ? `${flags.join(' = ')} = 1;` : '';
    };
    const rootOf = new Map<string, Group[]>();
    for (const it of items) for (const x of roots.get(it)!) rootOf.set(x, [...(rootOf.get(x) ?? []), groupOf.get(it)!]);
    this.regMarks = d.regs.map((_, i) => marks(rootOf.get(`r${i}`) ?? []));
    this.memMarks = d.mems.map((_, i) => marks(rootOf.get(`m${i}`) ?? []));
    for (const it of items) {
      if (it.test === null) continue;
      const readers = items.filter((x) => reads.get(x)!.has(it) && groupOf.get(x) !== groupOf.get(it)).map((x) => groupOf.get(x)!);
      this.itemMarks.set(it, marks(readers));
    }
  }

  private readonly nodeWidths = new Map<string, number>();

  private nodeWidth(v: string): number {
    return this.nodeWidths.get(v)!;
  }

  // The statements that compute the items of a group when its flag is set.
  private group(g: Group): string[] {
    const out = [`if (${g.flag}) {\n${g.flag} = 0;`];
    for (const it of g.items) {
      const home = it.sig !== null ? this.sigHome[it.sig] : this.nodes.get(it.expr)!;
      const value = it.sig !== null ? this.expr(it.expr) : this.exprOnce(it.expr);
      const mark = this.itemMarks.get(it);
      if (mark) {
        const x = `$t${this.temps++}`;
        out.push(`const ${x} = ${value};\nif (${x} !== ${home}) { ${home} = ${x}; ${mark} }`);
      } else {
        out.push(`${home} = ${value};`);
      }
    }
    out.push('}');
    return out;
  }

  private settle(): string {
    this.localWidths = [];
    this.nodesOn = true;
    const out: string[] = [];
    let open: string | null = null;
    for (const g of this.groups) {
      if (g.test !== open) {
        if (open !== null) out.push('}');
        if (g.test !== null) out.push(`if (${g.test}) {`);
        open = g.test;
      }
      out.push(...this.group(g));
    }
    if (open !== null) out.push('}');
    // The guarded groups, each computed whatever its guard, in order: before the host sees the signals, every one is
    // complete. The lazy signals are computed again first (E++): one computed in this settle may have read a guarded
    // signal that was not computed, where its own value did not matter.
    const guarded = this.groups.filter((g) => g.test !== null);
    this.guardedSigs = new Set(guarded.flatMap((g) => g.items.filter((it) => it.sig !== null).map((it) => it.sig!)));
    const complete = guarded.flatMap((g) => this.group(g));
    this.nodesOn = false;
    const lazy = this.d.comb.filter((c) => this.lazy[c.signal]);
    const getters = lazy.map((c) => {
      const k = c.signal;
      return `function G${k}() {\nif ($e${k} !== E) {\n$e${k} = E;\n${this.sigOwn[k]} = ${this.expr(c.value)};\n}\nreturn ${this.sigOwn[k]};\n}`;
    });
    return [
      `function markAll() {\n${this.groups.map((g) => `${g.flag} = 1;`).join('\n')}\n}`,
      `function settleNeeded() {\nif (stale) refresh();\nif ($all) { $all = 0; markAll(); }\nE++;\n${out.join('\n')}\n}`,
      `function settleRest() {\n${complete.length ? 'E++;\n' : ''}${complete.join('\n')}\n${lazy.map((c) => `G${c.signal}();`).join('\n')}\n}`,
      'function settle() {\nsettleNeeded();\nsettleRest();\n}',
      ...getters,
    ].join('\n');
  }

  private routine(name: string, r: I.Routine, ret: number | null): string {
    this.localWidths = r.locals;
    const params = r.params.map((_, i) => `l${i}`);
    const decls = r.locals.slice(r.params.length).map((w, i) => `let l${i + r.params.length} = ${zero(w)};`);
    const body = this.block(r.body, ret);
    const end = ret === null ? '' : `\nreturn ${zero(ret)};`;
    return `function ${name}(${params.join(', ')}) {\n${decls.join('\n')}\n${body}${end}\n}`;
  }

  // ----- statements --------------------------------------------------------------------------------------------

  private block(body: I.Stmt[], ret: number | null): string {
    return body.map((s) => this.stmt(s, ret)).join('\n');
  }

  private stmt(s: I.Stmt, ret: number | null): string {
    switch (s.k) {
      case 'set': return this.set(s);
      case 'if': return `if (${this.test(s.cond)}) {\n${this.block(s.then, ret)}\n} else {\n${this.block(s.else, ret)}\n}`;
      case 'match': return this.match(s, ret);
      case 'for': {
        const w = this.localWidths[s.local];
        const k = `$k${this.temps++}`;
        const n = isNumber(w) ? '' : 'n';
        // While the body runs, the loop's local is below `to`, unless the body writes it.
        const kept = !writesLocal(s.body, s.local);
        const before = this.below.get(s.local);
        if (kept) this.below.set(s.local, s.to);
        const body = this.block(s.body, ret);
        if (before === undefined) this.below.delete(s.local); else this.below.set(s.local, before);
        return `for (let ${k} = ${s.from}${n}; ${k} < ${s.to}${n}; ${k}++) {\nl${s.local} = ${k};\n${body}\n}`;
      }
      case 'proc': return `P${s.proc}(${s.args.map((a) => this.expr(a)).join(', ')});`;
      case 'return': return s.value ? `return ${this.expr(s.value)};` : 'return;';
    }
  }

  private set(s: I.Stmt & { k: 'set' }): string {
    const p = s.place;
    const pw = p.k === 'local' ? this.localWidths[p.slot] : p.k === 'reg' ? this.d.regs[p.slot].width : this.d.mems[p.slot].width;
    const v = this.expr(s.value);
    const merge = (target: string): string => {
      if (s.lo === 0 && s.w === pw) return v;
      const keep = maskOf(pw) ^ (maskOf(s.w) << BigInt(s.lo));
      if (!isNumber(pw)) return `(${target} & ${lit(keep, pw)}) | (${isNumber(s.w) ? `BigInt(${v})` : v} << ${s.lo}n)`;
      const merged = `(${target} & ${lit(keep, pw)}) | (${v} << ${s.lo})`;
      // A typed array keeps the low 32 bits of what is stored; a 32-bit local must be made unsigned.
      return p.k === 'local' && pw === 32 ? `(${merged}) >>> 0` : merged;
    };
    if (p.k === 'local') return `l${p.slot} = ${merge(`l${p.slot}`)};`;
    if (p.k === 'reg') {
      const t = this.regHome[p.slot];
      const mark = this.regMarks[p.slot];
      if (!mark) return `${t} = ${merge(t)};`;
      // A write that changes the register's value sets the flags of the groups that it is a root of.
      const x = `$t${this.temps++}`;
      return `{ const ${x} = ${pw === 32 ? `(${merge(t)}) >>> 0` : merge(t)}; if (${x} !== ${t}) { ${t} = ${x}; ${mark} } }`;
    }
    // A write past the end of a memory changes nothing.
    const size = this.d.mems[p.slot].size;
    const iw = p.index.w;
    const i = `$i${this.temps++}`;
    const t = `M${p.slot}[${i}]`;
    const mark = this.memMarks[p.slot];
    let write = `${t} = ${merge(t)};`;
    if (mark) {
      // A write that changes the element's value sets the flags of the groups that the memory is a root of.
      const x = `$t${this.temps++}`;
      write = `{ const ${x} = ${pw === 32 ? `(${merge(t)}) >>> 0` : merge(t)}; if (${x} !== ${t}) { ${t} = ${x}; ${mark} } }`;
    }
    if (isNumber(iw) && (2 ** iw <= size || this.inRange(p.index, size))) return `{ const ${i} = ${this.expr(p.index)}; ${write} }`;
    if (isNumber(iw)) return `{ const ${i} = ${this.expr(p.index)}; if (${i} < ${size}) ${write} }`;
    const j = `$j${this.temps++}`;
    return `{ const ${j} = ${this.expr(p.index)}; if (${j} < ${size}n) { const ${i} = Number(${j}); ${write} } }`;
  }

  private match(s: I.Stmt & { k: 'match' }, ret: number | null): string {
    const w = s.subject.w;
    const full = maskOf(w);
    // The first arm that matches runs, so arms after one that matches every value never run.
    const arms: { patterns: I.Pattern[]; body: I.Stmt[]; all: boolean }[] = [];
    for (const a of s.arms) {
      const all = a.patterns.some((p) => p.care === 0n);
      arms.push({ patterns: a.patterns, body: a.body, all });
      if (all) break;
    }
    const v = `$m${this.temps++}`;
    const head = `const ${v} = ${this.expr(s.subject)};`;
    const body = (a: { body: I.Stmt[] }): string => `{\n${this.block(a.body, ret)}\n}`;
    if (isNumber(w) && arms.every((a) => a.all || a.patterns.every((p) => p.care === full))) {
      const cases = arms.map((a) =>
        a.all ? `default: ${body(a)}` : `${a.patterns.map((p) => `case ${lit(p.value, w)}:`).join(' ')} ${body(a)} break;`);
      return `{ ${head}\nswitch (${v}) {\n${cases.join('\n')}\n} }`;
    }
    if (isNumber(w) && w <= DISPATCH_BITS) {
      // A table from each possible value to the index of the arm that runs for it (arms.length: none).
      const table = (arms.length < 0xffff ? new Uint16Array(1 << w) : new Uint32Array(1 << w)).fill(arms.length);
      for (let x = 0; x < 1 << w; x++) {
        const k = arms.findIndex((a) => a.patterns.some((p) => (BigInt(x) & p.care) === p.value));
        if (k >= 0) table[x] = k;
      }
      const d = this.dispatch.push(table) - 1;
      const cases = arms.map((a, k) => `case ${k}: ${body(a)} break;`);
      return `{ ${head}\nswitch (D${d}[${v}]) {\n${cases.join('\n')}\n} }`;
    }
    const test = (p: I.Pattern): string => {
      if (p.care === 0n) return 'true';
      if (!isNumber(w)) return `(${v} & ${lit(p.care, w)}) === ${lit(p.value, w)}`;
      if (p.care === full) return `${v} === ${lit(p.value, w)}`;
      return `((${v} & ${lit(p.care, w)}) >>> 0) === ${lit(p.value, w)}`;
    };
    const chain = arms.map((a) => `if (${a.patterns.map(test).join(' || ')}) ${body(a)}`).join(' else ');
    return `{ ${head}\n${chain} }`;
  }

  // ----- expressions -------------------------------------------------------------------------------------------

  private expr(e: I.Expr): string {
    if (this.hoistable(e)) return this.fixedVar(e);
    if (this.nodesOn && !this.raw) {
      const v = this.nodes.get(e);
      if (v !== undefined) return v;
    }
    return this.exprOnce(e);
  }

  private exprOnce(e: I.Expr): string {
    const w = e.w;
    switch (e.k) {
      case 'const': return lit(e.v, w);
      case 'reg': return this.regHome[e.slot];
      case 'sig': return this.sigRead(e.slot);
      case 'local': return `l${e.slot}`;
      case 'mem': return this.read(`M${e.slot}`, this.d.mems[e.slot].size, w, e.index);
      case 'table': return this.read(`T${e.table}`, this.d.tables[e.table].values.length, w, e.index);
      case 'slice': {
        const x = this.expr(e.e);
        const sw = e.e.w;
        if (isNumber(sw)) {
          if (e.lo === 0 && w === sw) return x;
          if (e.lo + w === sw) return `(${x} >>> ${e.lo})`;
          return `((${x} >>> ${e.lo}) & ${lit(maskOf(w), w)})`;
        }
        const shifted = e.lo === 0 ? x : `(${x} >> ${e.lo}n)`;
        return isNumber(w) ? `Number(BigInt.asUintN(${w}, ${shifted}))` : `BigInt.asUintN(${w}, ${shifted})`;
      }
      case 'not': {
        const x = this.expr(e.e);
        if (!isNumber(w)) return `(${x} ^ ${lit(maskOf(w), w)})`;
        return w === 32 ? `(~${x} >>> 0)` : `(${x} ^ ${lit(maskOf(w), w)})`;
      }
      case 'neg': {
        const x = this.expr(e.e);
        return isNumber(w) ? wrap(`-${x}`, w) : `BigInt.asUintN(${w}, -${x})`;
      }
      case 'zext': {
        const x = this.expr(e.e);
        return isNumber(e.e.w) && !isNumber(w) ? `BigInt(${x})` : x;
      }
      case 'sext': {
        const x = this.expr(e.e);
        const sw = e.e.w;
        if (isNumber(w)) return wrap(`sx(${x}, ${sw})`, w);
        if (isNumber(sw)) return `BigInt.asUintN(${w}, BigInt(sx(${x}, ${sw})))`;
        return `BigInt.asUintN(${w}, BigInt.asIntN(${sw}, ${x}))`;
      }
      case 'cat': {
        let shift = w;
        const parts = e.parts.map((p) => {
          shift -= p.w;
          const x = this.expr(p);
          if (isNumber(w)) return shift === 0 ? x : `(${x} << ${shift})`;
          const b = isNumber(p.w) ? `BigInt(${x})` : x;
          return shift === 0 ? b : `(${b} << ${shift}n)`;
        });
        const joined = `(${parts.join(' | ')})`;
        return w === 32 ? `(${joined} >>> 0)` : joined;
      }
      case 'mux': return `(${this.test(e.c)} ? ${this.expr(e.t)} : ${this.expr(e.f)})`;
      case 'call': return `F${e.fn}(${e.args.map((a) => this.expr(a)).join(', ')})`;
      case 'bin': return this.binary(e);
    }
  }

  // A JavaScript condition that is true when the value of e is not 0.
  private test(e: I.Expr): string {
    if ((this.nodesOn && !this.raw && this.nodes.has(e)) || this.hoistable(e)) return this.expr(e);
    if (e.k === 'bin') {
      const cmp = { eq: '===', ne: '!==', ltu: '<', leu: '<=' } as Record<string, string>;
      if (e.op in cmp) return `(${this.expr(e.l)} ${cmp[e.op]} ${this.expr(e.r)})`;
      if (e.w === 1 && (e.op === 'and' || e.op === 'or')) return `(${this.test(e.l)} ${e.op === 'and' ? '&&' : '||'} ${this.test(e.r)})`;
    }
    if (e.k === 'not' && e.w === 1) return `!${this.test(e.e)}`;
    return this.expr(e);
  }

  // Whether an index is a loop's local whose bound is at most `size`.
  private inRange(index: I.Expr, size: number): boolean {
    const b = index.k === 'local' ? this.below.get(index.slot) : undefined;
    return b !== undefined && b <= BigInt(size);
  }

  // A read of a memory or table; an index past the end reads 0.
  private read(array: string, size: number, w: number, index: I.Expr): string {
    const iw = index.w;
    if (index.k === 'const') return index.v < BigInt(size) ? `${array}[${index.v}]` : zero(w);
    const i = this.expr(index);
    if (isNumber(iw) && (2 ** iw <= size || this.inRange(index, size))) return `${array}[${i}]`;
    const name = `r${array}${isNumber(iw) ? '' : 'b'}`;
    if (!this.readers.has(name)) {
      this.readers.set(name, isNumber(iw)
        ? `const ${name} = (i) => (i < ${size} ? ${array}[i] : ${zero(w)});`
        : `const ${name} = (i) => (i < ${size}n ? ${array}[Number(i)] : ${zero(w)});`);
    }
    return `${name}(${i})`;
  }

  private binary(e: I.Expr & { k: 'bin' }): string {
    const { op, w } = e;
    const ow = e.l.w;
    const a = this.expr(e.l);
    const b = this.expr(e.r);
    const m = lit(maskOf(w), w);
    const num = isNumber(w);
    // A 1-bit value compared with a constant is itself or its complement.
    if ((op === 'eq' || op === 'ne') && ow === 1 && (e.l.k === 'const' || e.r.k === 'const')) {
      const [x, c] = e.r.k === 'const' ? [a, e.r.v] : [b, (e.l as I.Expr & { k: 'const' }).v];
      return (c === 1n) === (op === 'eq') ? x : `(${x} ^ 1)`;
    }
    switch (op) {
      case 'eq': return `(${a} === ${b} ? 1 : 0)`;
      case 'ne': return `(${a} !== ${b} ? 1 : 0)`;
      case 'ltu': return `(${a} < ${b} ? 1 : 0)`;
      case 'leu': return `(${a} <= ${b} ? 1 : 0)`;
      case 'lts':
      case 'les': {
        const cmp = op === 'lts' ? '<' : '<=';
        return isNumber(ow)
          ? `(sx(${a}, ${ow}) ${cmp} sx(${b}, ${ow}) ? 1 : 0)`
          : `(BigInt.asIntN(${ow}, ${a}) ${cmp} BigInt.asIntN(${ow}, ${b}) ? 1 : 0)`;
      }
      case 'add': return num ? wrap(`${a} + ${b}`, w) : `BigInt.asUintN(${w}, ${a} + ${b})`;
      case 'sub': return num ? wrap(`${a} - ${b}`, w) : `BigInt.asUintN(${w}, ${a} - ${b})`;
      case 'mul': return num ? wrap(`Math.imul(${a}, ${b})`, w) : `BigInt.asUintN(${w}, ${a} * ${b})`;
      case 'divu': return num ? `divu(${a}, ${b}, ${m})` : `bdivu(${a}, ${b}, ${m})`;
      case 'remu': return num ? `remu(${a}, ${b})` : `bremu(${a}, ${b})`;
      case 'and': return num && w === 32 ? `((${a} & ${b}) >>> 0)` : `(${a} & ${b})`;
      case 'or': return num && w === 32 ? `((${a} | ${b}) >>> 0)` : `(${a} | ${b})`;
      case 'xor': return num && w === 32 ? `((${a} ^ ${b}) >>> 0)` : `(${a} ^ ${b})`;
      case 'shl':
      case 'shr':
      case 'sar': {
        // The shift amount, as a number. Every amount of at least w bits gives the same result.
        if (e.r.k === 'const') {
          const k = e.r.v >= BigInt(w) ? w : Number(e.r.v);
          if (op === 'shl') return k >= w ? zero(w) : num ? wrap(`${a} << ${k}`, w) : `BigInt.asUintN(${w}, ${a} << ${k}n)`;
          if (op === 'shr') return k >= w ? zero(w) : num ? `(${a} >>> ${k})` : `(${a} >> ${k}n)`;
          return num ? wrap(`sx(${a}, ${w}) >> ${Math.min(k, w - 1)}`, w) : `BigInt.asUintN(${w}, BigInt.asIntN(${w}, ${a}) >> ${k}n)`;
        }
        const k = isNumber(e.r.w) ? b : `amt(${b})`;
        if (op === 'shl') return num ? `shl(${a}, ${k}, ${w}, ${m})` : `bshl(${a}, ${k}, ${w})`;
        if (op === 'shr') return num ? `shr(${a}, ${k}, ${w})` : `bshr(${a}, ${k}, ${w})`;
        return num ? `sar(${a}, ${k}, ${w}, ${m})` : `bsar(${a}, ${k}, ${w})`;
      }
    }
  }
}

// Whether a body writes a local (in any of its statements, at any depth).
function writesLocal(body: I.Stmt[], local: number): boolean {
  return body.some((st) => {
    switch (st.k) {
      case 'set': return st.place.k === 'local' && st.place.slot === local;
      case 'if': return writesLocal(st.then, local) || writesLocal(st.else, local);
      case 'match': return st.arms.some((a) => writesLocal(a.body, local));
      case 'for': return st.local === local || writesLocal(st.body, local);
      default: return false;
    }
  });
}

const generated = new WeakMap<I.Design, Generated>();

// The generated source of a Design and what goes with it, made once per Design.
function generate(d: I.Design): Generated {
  let g = generated.get(d);
  if (g) return g;
  const gen = new Generator(d);
  const source = gen.source();
  g = { source, key: sha256(new TextEncoder().encode(source)), counts: gen.counts, hostWatch: gen.hostWatch, dispatch: gen.dispatch };
  generated.set(d, g);
  return g;
}

function assemble(d: I.Design, g: Generated, create: Factory): Program {
  return {
    create,
    counts: g.counts,
    hostWatch: g.hostWatch,
    tables: d.tables.map((t) => {
      const c = cells(t.width, t.values.length);
      t.values.forEach((v, i) => { c[i] = (isNumber(t.width) ? Number(v) : v) as never; });
      return c;
    }),
    dispatch: g.dispatch,
  };
}

// The generated source of a Design, as JavaScript.
export function programSource(d: I.Design): string {
  return generate(d).source;
}

// The generated program of a Design as an ES module, for a host to build ahead of time. It exports `key`, which
// identifies the program, and `create`, its Factory.
export function programModule(d: I.Design): { key: string; text: string } {
  const g = generate(d);
  return { key: g.key, text: `export const key = '${g.key}';\nexport const create = (function () {\n${g.source}})();\n` };
}

const programs = new WeakMap<I.Design, Program>();

// The compiled program of a Design, evaluated at run time, made once per Design.
export function program(d: I.Design): Program {
  let p = programs.get(d);
  if (!p) {
    const g = generate(d);
    p = assemble(d, g, new Function(g.source)() as Factory);
    programs.set(d, p);
  }
  return p;
}

function slotOf(list: { path: string }[], path: string, what: string): number {
  const i = list.findIndex((x) => x.path === path);
  if (i < 0) throw new Error(`no ${what} "${path}"`);
  return i;
}

// An executor that runs the compiled program of a Design.
export class CompiledMachine implements Executor {
  readonly design: I.Design;
  readonly settle: () => void;
  readonly clock: () => void;
  private readonly f: Instance;
  private readonly hostWatch: Set<number>;
  private readonly M: Cells[];

  constructor(design: I.Design, p: Program = program(design)) {
    this.design = design;
    const c = p.counts;
    this.M = design.mems.map((m) => cells(m.width, m.size));
    this.f = p.create(new Uint32Array(c.R), new Array<bigint>(c.RW).fill(0n), new Uint32Array(c.S), new Array<bigint>(c.SW).fill(0n), this.M, p.tables, p.dispatch);
    this.hostWatch = new Set(p.hostWatch);
    design.regs.forEach((r, i) => this.setRegValue(i, r.init));
    design.mems.forEach((m, i) => { if (m.init !== null) design.tables[m.init].values.forEach((v, k) => this.setMemValue(i, k, v)); });
    this.settle = this.f.settle;
    this.clock = this.f.clock;
  }

  step(): void {
    this.settle();
    this.clock();
  }

  run(ticks: number, watch: readonly number[], visit: (n: number) => boolean): number {
    const host = watch.length === this.hostWatch.size && watch.every((s) => this.hostWatch.has(s));
    return host ? this.f.run(ticks, visit) : this.f.runWatching(ticks, watch, visit);
  }

  regValue(slot: number): bigint {
    return BigInt(this.f.getReg(slot));
  }

  setRegValue(slot: number, value: bigint): void {
    this.f.setReg(slot, isNumber(this.design.regs[slot].width) ? Number(value) : value);
  }

  memValue(slot: number, index: number): bigint {
    return BigInt(this.M[slot][index]);
  }

  setMemValue(slot: number, index: number, value: bigint): void {
    const c = this.M[slot];
    if (Array.isArray(c)) c[index] = value;
    else c[index] = Number(value);
    this.f.invalidate();
  }

  copyMemory(slot: number, into: Uint32Array): void {
    const c = this.M[slot];
    if (Array.isArray(c)) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    into.set(into.length < c.length ? c.subarray(0, into.length) : c);
  }

  writeMemory(slot: number, from: Uint32Array): void {
    const c = this.M[slot];
    if (Array.isArray(c)) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    c.set(from.length > c.length ? from.subarray(0, c.length) : from);
    this.f.invalidate();
  }

  signalValue(slot: number): bigint {
    return BigInt(this.f.getSig(slot));
  }

  signalNumber(slot: number): number {
    return this.f.getSig(slot) as number;
  }

  setSignalValue(slot: number, value: bigint): void {
    this.f.setSig(slot, isNumber(this.design.signals[slot].width) ? Number(value) : value);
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

// The tier of compiled programs, which it evaluates at run time.
export const compiled: Tier = (design) => new CompiledMachine(design);

// The tier of programs built ahead of time with programModule: it runs a Design only when `modules` holds the
// program generated from exactly that Design, and evaluates no code itself.
export function precompiled(modules: Iterable<{ key: string; create: Factory }>): Tier {
  const byKey = new Map([...modules].map((m) => [m.key, m.create]));
  const made = new WeakMap<I.Design, Program>();
  return (design) => {
    let p = made.get(design);
    if (!p) {
      const g = generate(design);
      const create = byKey.get(g.key);
      if (!create) throw new Error(`no program built ahead of time for ${design.root} (${g.key})`);
      p = assemble(design, g, create);
      made.set(design, p);
    }
    return new CompiledMachine(design, p);
  };
}
