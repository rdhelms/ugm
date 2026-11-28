// The compiled tier: a Design is translated once into JavaScript source, which the host's JavaScript engine (Node
// or a browser) turns into machine code. The translation is mechanical and the same for every Design; it knows
// nothing about any particular machine.
//
// The compiled code must compute exactly what the reference interpreter (interpret.ts) computes, tick for tick, and
// lockstep.ts checks that it does. It differs only in how it holds values:
//   - A value of at most 32 bits is a JavaScript number, and every operation on it is written so that the result is
//     again an integer in 0 .. 2^w - 1. A wider value is a bigint, as in the reference interpreter.
//   - Registers and signals of at most 32 bits live in one Uint32Array each; wider ones in arrays of bigints. Each
//     memory and table of at most 32 bits lives in the smallest typed array that holds its elements.
//   - Locals of routines and tick bodies are JavaScript local variables; routines are JavaScript functions.
// The state is reached from outside only through the Executor interface, by slot, as exact bigints, so state
// tools, snapshots, and hashes are the same as on every other executor.

import type * as I from './ir.ts';
import type { Executor, Tier } from './executor.ts';
import { checkFits } from './interpret.ts';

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

type Program = {
  source: string;
  create: (R: Uint32Array, RW: bigint[], S: Uint32Array, SW: bigint[], M: Cells[], T: Cells[], D: Uint16Array[]) => { settle: () => void; clock: () => void };
  regPos: number[]; // the index of each register in R (at most 32 bits) or RW (wider)
  sigPos: number[];
  regCount: [number, number]; // registers in R, in RW
  sigCount: [number, number];
  tables: Cells[];
  dispatch: Uint16Array[];
  runs: Map<string, (settle: () => void, clock: () => void, S: Uint32Array, SW: bigint[]) => (n: number, visit: (n: number) => boolean) => number>;
};

class Generator {
  readonly d: I.Design;
  readonly regPos: number[] = [];
  readonly sigPos: number[] = [];
  readonly regCount: [number, number] = [0, 0];
  readonly sigCount: [number, number] = [0, 0];
  readonly dispatch: Uint16Array[] = [];
  private readonly readers = new Map<string, string>(); // bounds-checked readers of memories and tables
  private temps = 0;
  private localWidths: number[] = [];
  // Within settle: expressions that comb "let" bindings share, each computed once into a constant.
  private shared: Set<I.Expr> | null = null;
  private hoisted = new Map<I.Expr, string>();
  private pending: string[] = [];

  constructor(d: I.Design) {
    this.d = d;
    for (const r of d.regs) this.regPos.push(this.regCount[isNumber(r.width) ? 0 : 1]++);
    for (const s of d.signals) this.sigPos.push(this.sigCount[isNumber(s.width) ? 0 : 1]++);
  }

  source(): string {
    const d = this.d;
    const parts: string[] = [];
    d.fns.forEach((r, i) => parts.push(this.routine(`F${i}`, r, fnWidth(r))));
    d.procs.forEach((r, i) => parts.push(this.routine(`P${i}`, r, null)));
    d.ticks.forEach((t, i) => parts.push(this.routine(`B${i}`, { name: t.instance, params: [], locals: t.locals, body: t.body }, null)));
    parts.push(this.settle());
    parts.push(`function clock() {\n${d.ticks.map((_, i) => `B${i}();`).join('\n')}\n}`);
    const head = [
      ...d.mems.map((_, i) => `const M${i} = M[${i}];`),
      ...d.tables.map((_, i) => `const T${i} = T[${i}];`),
      ...this.dispatch.map((_, i) => `const D${i} = D[${i}];`),
      ...this.readers.values(),
    ];
    return `"use strict";\n${PRELUDE}\nreturn function create(R, RW, S, SW, M, T, D) {\n${head.join('\n')}\n${parts.join('\n')}\nreturn { settle, clock };\n};\n`;
  }

  private settle(): string {
    const counts = new Map<I.Expr, number>();
    const count = (e: I.Expr): void => {
      const n = counts.get(e) ?? 0;
      counts.set(e, n + 1);
      if (n > 0) return;
      forChildren(e, count);
    };
    for (const c of this.d.comb) count(c.value);
    this.shared = new Set([...counts].filter(([e, n]) => n > 1 && !isLeaf(e)).map(([e]) => e));
    this.localWidths = [];
    const out: string[] = [];
    for (const c of this.d.comb) {
      const s = this.d.signals[c.signal];
      const value = this.expr(c.value);
      out.push(...this.pending.splice(0));
      out.push(`${isNumber(s.width) ? 'S' : 'SW'}[${this.sigPos[c.signal]}] = ${value};`);
    }
    this.shared = null;
    return `function settle() {\n${out.join('\n')}\n}`;
  }

  private routine(name: string, r: I.Routine, ret: number | null): string {
    this.localWidths = r.locals;
    const params = r.params.map((_, i) => `l${i}`);
    const decls = r.locals.slice(r.params.length).map((w, i) => `let l${i + r.params.length} = ${zero(w)};`);
    const body = this.block(r.body, ret);
    const end = ret === null ? '' : `\nreturn ${zero(ret)};`;
    return `function ${name}(${params.join(', ')}) { // ${r.name}\n${decls.join('\n')}\n${body}${end}\n}`;
  }

  // ----- statements --------------------------------------------------------------------------------------------

  private block(body: I.Stmt[], ret: number | null): string {
    return body.map((s) => this.stmt(s, ret)).join('\n');
  }

  private stmt(s: I.Stmt, ret: number | null): string {
    switch (s.k) {
      case 'set': return this.set(s);
      case 'if': return `if (${this.expr(s.cond)}) {\n${this.block(s.then, ret)}\n} else {\n${this.block(s.else, ret)}\n}`;
      case 'match': return this.match(s, ret);
      case 'for': {
        const w = this.localWidths[s.local];
        const k = `$k${this.temps++}`;
        const n = isNumber(w) ? '' : 'n';
        return `for (let ${k} = ${s.from}${n}; ${k} < ${s.to}${n}; ${k}++) {\nl${s.local} = ${k};\n${this.block(s.body, ret)}\n}`;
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
      const t = `${isNumber(pw) ? 'R' : 'RW'}[${this.regPos[p.slot]}]`;
      return `${t} = ${merge(t)};`;
    }
    // A write past the end of a memory changes nothing.
    const size = this.d.mems[p.slot].size;
    const iw = p.index.w;
    const i = `$i${this.temps++}`;
    const t = `M${p.slot}[${i}]`;
    if (isNumber(iw) && 2 ** iw <= size) return `{ const ${i} = ${this.expr(p.index)}; ${t} = ${merge(t)}; }`;
    if (isNumber(iw)) return `{ const ${i} = ${this.expr(p.index)}; if (${i} < ${size}) ${t} = ${merge(t)}; }`;
    const j = `$j${this.temps++}`;
    return `{ const ${j} = ${this.expr(p.index)}; if (${j} < ${size}n) { const ${i} = Number(${j}); ${t} = ${merge(t)}; } }`;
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
      const table = new Uint16Array(1 << w).fill(arms.length);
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
    if (this.shared?.has(e)) {
      let name = this.hoisted.get(e);
      if (!name) {
        const code = this.exprOnce(e);
        name = `$c${this.temps++}`;
        this.pending.push(`const ${name} = ${code};`);
        this.hoisted.set(e, name);
      }
      return name;
    }
    return this.exprOnce(e);
  }

  private exprOnce(e: I.Expr): string {
    const w = e.w;
    switch (e.k) {
      case 'const': return lit(e.v, w);
      case 'reg': return `${isNumber(w) ? 'R' : 'RW'}[${this.regPos[e.slot]}]`;
      case 'sig': return `${isNumber(w) ? 'S' : 'SW'}[${this.sigPos[e.slot]}]`;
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
      case 'mux': return `(${this.expr(e.c)} ? ${this.expr(e.t)} : ${this.expr(e.f)})`;
      case 'call': return `F${e.fn}(${e.args.map((a) => this.expr(a)).join(', ')})`;
      case 'bin': return this.binary(e);
    }
  }

  // A read of a memory or table; an index past the end reads 0.
  private read(array: string, size: number, w: number, index: I.Expr): string {
    const iw = index.w;
    if (index.k === 'const') return index.v < BigInt(size) ? `${array}[${index.v}]` : zero(w);
    const i = this.expr(index);
    if (isNumber(iw) && 2 ** iw <= size) return `${array}[${i}]`;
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

function isLeaf(e: I.Expr): boolean {
  return e.k === 'const' || e.k === 'reg' || e.k === 'sig' || e.k === 'local';
}

function forChildren(e: I.Expr, f: (e: I.Expr) => void): void {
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
function fnWidth(r: I.Routine): number {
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

const programs = new WeakMap<I.Design, Program>();

// The compiled program of a Design, made once per Design.
export function program(d: I.Design): Program {
  let p = programs.get(d);
  if (p) return p;
  const g = new Generator(d);
  const source = g.source();
  p = {
    source,
    create: new Function(source)(),
    regPos: g.regPos,
    sigPos: g.sigPos,
    regCount: g.regCount,
    sigCount: g.sigCount,
    tables: d.tables.map((t) => {
      const c = cells(t.width, t.values.length);
      t.values.forEach((v, i) => { c[i] = (isNumber(t.width) ? Number(v) : v) as never; });
      return c;
    }),
    dispatch: g.dispatch,
    runs: new Map(),
  };
  programs.set(d, p);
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
  private readonly p: Program;
  private readonly R: Uint32Array;
  private readonly RW: bigint[];
  private readonly S: Uint32Array;
  private readonly SW: bigint[];
  private readonly M: Cells[];
  private readonly runs = new Map<string, (n: number, visit: (n: number) => boolean) => number>();

  constructor(design: I.Design) {
    this.design = design;
    const p = (this.p = program(design));
    this.R = new Uint32Array(p.regCount[0]);
    this.RW = new Array<bigint>(p.regCount[1]).fill(0n);
    this.S = new Uint32Array(p.sigCount[0]);
    this.SW = new Array<bigint>(p.sigCount[1]).fill(0n);
    this.M = design.mems.map((m) => cells(m.width, m.size));
    design.regs.forEach((r, i) => this.setRegValue(i, r.init));
    const f = p.create(this.R, this.RW, this.S, this.SW, this.M, p.tables, p.dispatch);
    this.settle = f.settle;
    this.clock = f.clock;
  }

  step(): void {
    this.settle();
    this.clock();
  }

  run(ticks: number, watch: readonly number[], visit: (n: number) => boolean): number {
    const key = watch.join(',');
    let run = this.runs.get(key);
    if (!run) {
      let make = this.p.runs.get(key);
      if (!make) {
        const test = watch.map((s) => (isNumber(this.design.signals[s].width) ? `S[${this.p.sigPos[s]}] === 1` : `SW[${this.p.sigPos[s]}] === 1n`));
        const check = test.length === 0 ? '' : `if (${test.join(' || ')}) { if (visit(n)) { clock(); return n + 1; } }\n`;
        make = new Function('settle', 'clock', 'S', 'SW',
          `"use strict";\nreturn function run(ticks, visit) {\nlet n = 0;\nfor (; n < ticks; n++) {\nsettle();\n${check}clock();\n}\nreturn n;\n};`) as never;
        this.p.runs.set(key, make!);
      }
      run = make!(this.settle, this.clock, this.S, this.SW);
      this.runs.set(key, run);
    }
    return run(ticks, visit);
  }

  regValue(slot: number): bigint {
    const i = this.p.regPos[slot];
    return isNumber(this.design.regs[slot].width) ? BigInt(this.R[i]) : this.RW[i];
  }

  setRegValue(slot: number, value: bigint): void {
    const i = this.p.regPos[slot];
    if (isNumber(this.design.regs[slot].width)) this.R[i] = Number(value);
    else this.RW[i] = value;
  }

  memValue(slot: number, index: number): bigint {
    const v = this.M[slot][index];
    return typeof v === 'bigint' ? v : BigInt(v);
  }

  setMemValue(slot: number, index: number, value: bigint): void {
    const c = this.M[slot];
    if (Array.isArray(c)) c[index] = value;
    else c[index] = Number(value);
  }

  copyMemory(slot: number, into: Uint32Array): void {
    const c = this.M[slot];
    if (Array.isArray(c)) throw new Error(`memory ${this.design.mems[slot].path} is wider than 32 bits`);
    into.set(c);
  }

  signalValue(slot: number): bigint {
    const i = this.p.sigPos[slot];
    return isNumber(this.design.signals[slot].width) ? BigInt(this.S[i]) : this.SW[i];
  }

  setSignalValue(slot: number, value: bigint): void {
    const i = this.p.sigPos[slot];
    if (isNumber(this.design.signals[slot].width)) this.S[i] = Number(value);
    else this.SW[i] = value;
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

// The tier of compiled programs.
export const compiled: Tier = (design) => new CompiledMachine(design);
