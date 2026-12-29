// Random well-formed descriptions, with random host input logs, for checking executors against each other.
//
// Each description is source text in the description language, so it passes through the parser and elaboration
// like any other. The generator uses every construct of the language: constants and tables, global and component
// functions, procedures, components with parameters and instances, ports, registers, memories, wires, comb and
// tick blocks, every statement, operator, and built-in, every number form, match patterns with "?" digits, and
// every host declaration.
// It favours the values where wrong arithmetic shows: widths around 32 bits and wider, all-ones and sign-bit values,
// shifts by the width and more, division by zero, and memory indexes past the end. The same seed always gives the
// same description and log.

import type { InputEvent } from '../src/index.ts';
import type { Tally } from '../src/tally.ts';

export class Random {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  // mulberry32
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  range(lo: number, hi: number): number {
    return lo + this.int(hi - lo + 1);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(xs: readonly T[]): T {
    return xs[this.int(xs.length)];
  }
  shuffle<T>(xs: T[]): T[] {
    for (let i = xs.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  }
  bits(w: number): bigint {
    let v = 0n;
    for (let i = 0; i < w; i += 30) v = (v << 30n) | BigInt(this.int(1 << 30));
    return v & ((1n << BigInt(w)) - 1n);
  }
  // A w-bit value, often one at an edge.
  value(w: number): bigint {
    const max = (1n << BigInt(w)) - 1n;
    const sign = 1n << BigInt(w - 1);
    switch (this.int(10)) {
      case 0: return 0n;
      case 1: return 1n & max;
      case 2: return max;
      case 3: return sign;
      case 4: return sign - 1n;
      case 5: return BigInt(this.int(8)) & max;
      case 6: return (max - 1n) & max;
      default: return this.bits(w);
    }
  }
}

export type Generated = { text: string; root: string; log: InputEvent[]; ticks: number };

type Val = { code: string; w: number };
type Mem = { name: string; w: number; size: number };
type Routine = { name: string; params: number[]; ret: number | null };
type Port = { name: string; w: number };
type Comp = {
  name: string;
  ins: Port[];
  outs: Port[];
  regs: Port[];
  mems: Mem[];
  wires: Port[];
  insts: { name: string; comp: Comp }[];
  params: { name: string; w: number; given: boolean }[]; // given: the parameter has a default
  fns: Routine[];
  procs: Routine[];
};
type Mode = 'const' | 'global' | 'fn' | 'proc' | 'tick' | 'comb';
type Scope = {
  mode: Mode;
  values: Val[]; // values that may be read
  vars: Val[]; // locals that may be assigned
  regs: Val[]; // registers that may be assigned
  mems: Mem[]; // memories and tables that may be read
  wmems: Mem[]; // memories that may be written
  fns: Routine[];
  procs: Routine[];
  ret: number | null;
};

const WIDTHS = [1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 9, 12, 15, 16, 16, 17, 24, 30, 31, 31, 32, 32, 32, 33, 33, 40, 48, 53, 63, 64, 64, 65, 80, 100, 127, 128];
// The widths of the elements of memories and tables: fewer of more than 64 bits, which the WebAssembly tier does not
// hold (a description with such a memory has no module), so that it runs most descriptions.
const ELEMENT_WIDTHS = [1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 9, 12, 15, 16, 16, 17, 24, 30, 31, 31, 32, 32, 32, 33, 33, 40, 48, 53, 63, 64, 64, 65, 100];
const mask = (w: number): bigint => (1n << BigInt(w)) - 1n;
const bitLength = (n: number): number => (n <= 1 ? 1 : Math.ceil(Math.log2(n)));

class Generator {
  private readonly r: Random;
  private n = 0;
  private consts: Val[] = [];
  private tables: Mem[] = [];
  private globalFns: Routine[] = [];
  private out: string[] = [];

  // seldom: each statement of a tick block runs only when a random expression is 0, so that registers and memories
  // keep their values for some ticks and the signals that read them need not change.
  private readonly seldom: boolean;
  // share: a component gives some of its registers and memories to its instances (syntax.ts, setting), so that tick
  // bodies of several instances read and write one register or memory.
  private readonly share: boolean;

  // steps: the tick block of the root runs a loop with "same_path", often as a processor does: one instruction of a
  // small random program a step, which the program itself may write.
  private readonly steps: boolean;

  constructor(seed: number, seldom = false, share = false, steps = false) {
    this.r = new Random(seed);
    this.seldom = seldom;
    this.share = share;
    this.steps = steps;
  }

  private name(prefix: string): string {
    return `${prefix}${this.n++}`;
  }

  private width(max = 128): number {
    let w = this.r.pick(WIDTHS);
    while (w > max) w = this.r.pick(WIDTHS);
    return w;
  }

  private elementWidth(): number {
    return this.r.pick(ELEMENT_WIDTHS);
  }

  // ----- numbers -----------------------------------------------------------------------------------------------

  private sized(v: bigint, w: number): string {
    switch (this.r.int(4)) {
      case 0: return `${w}'h${v.toString(16)}`;
      case 1: return `${w}'b${v.toString(2)}`;
      case 2: return `${w}'d${groups(v.toString(10), 3)}`;
      default: return `${w}'d${v}`;
    }
  }

  private unsized(v: bigint): string {
    switch (this.r.int(4)) {
      case 0: return `0x${groups(v.toString(16), 4)}`;
      case 1: return `0b${v.toString(2)}`;
      default: return `${v}`;
    }
  }

  private number(w: number, sized: boolean): string {
    const v = this.r.value(w);
    return sized || this.r.chance(0.5) ? this.sized(v, w) : this.unsized(v);
  }

  // ----- expressions -------------------------------------------------------------------------------------------

  // An expression of width w. When `sized` is true the expression has its own width; otherwise its width may come
  // from where it is used.
  private expr(sc: Scope, w: number, sized: boolean, depth: number): string {
    if (depth <= 0 || this.r.chance(0.2)) return this.leaf(sc, w, sized, depth);
    const r = this.r;
    const sub = (ww: number, s: boolean) => this.expr(sc, ww, s, depth - 1);
    const options: (() => string)[] = [
      () => `(${sub(w, sized)} ${r.pick(['+', '-', '*', '&', '|', '^'])} ${sub(w, false)})`,
      () => `(${sub(w, sized)} ${r.pick(['/', '%'])} ${r.chance(0.2) ? this.number(w, false) : sub(w, false)})`,
      () => `(${sub(w, sized)} ${r.pick(['<<', '>>'])} ${this.amount(sc, w, depth - 1)})`,
      () => `sar(${sub(w, sized)}, ${this.amount(sc, w, depth - 1)})`,
      () => `${r.pick(['~', '-'])}${this.paren(sub(w, sized))}`,
      () => `(${sub(1, false)} ? ${sub(w, sized)} : ${sub(w, false)})`,
      () => {
        const bw = Math.min(128, w + this.r.pick([0, 1, 2, 8, 16, 32, 40]));
        const lo = this.r.int(bw - w + 1);
        return `(${sub(bw, true)})[${lo + w - 1}:${lo}]`;
      },
      () => {
        const sw = this.r.range(1, w);
        return `${r.pick(['zext', 'sext'])}(${sub(sw, true)}, ${w})`;
      },
      () => {
        const parts: string[] = [];
        let left = w;
        while (left > 0) {
          const pw = r.chance(0.3) ? left : r.range(1, left);
          parts.push(sub(pw, true));
          left -= pw;
        }
        return `cat(${parts.join(', ')})`;
      },
    ];
    if (w === 1) {
      options.push(
        () => {
          const ow = this.width();
          return `(${sub(ow, true)} ${r.pick(['==', '!=', '<', '<=', '>', '>='])} ${sub(ow, false)})`;
        },
        () => {
          const ow = this.width();
          return `${r.pick(['slt', 'sle', 'sgt', 'sge'])}(${sub(ow, true)}, ${sub(ow, false)})`;
        },
        () => `(${sub(1, false)} ${r.pick(['&&', '||'])} ${sub(1, false)})`,
        () => `!${this.paren(sub(1, false))}`,
        () => {
          const bw = this.width();
          return `(${sub(bw, true)})[${r.int(bw)}]`;
        },
      );
    }
    const fns = sc.fns.filter((f) => f.ret === w);
    if (fns.length) {
      options.push(() => {
        const f = r.pick(fns);
        return `${f.name}(${f.params.map((p) => sub(p, false)).join(', ')})`;
      });
    }
    const mems = sc.mems.filter((m) => m.w === w);
    if (mems.length) {
      options.push(() => {
        const m = r.pick(mems);
        return `${m.name}[${this.index(sc, m.size, depth - 1)}]`;
      });
    }
    return r.pick(options)();
  }

  private paren(code: string): string {
    return code.startsWith('(') && code.endsWith(')') ? code : `(${code})`;
  }

  private leaf(sc: Scope, w: number, sized: boolean, depth: number): string {
    const r = this.r;
    const same = sc.values.filter((v) => v.w === w);
    if (same.length && r.chance(0.6)) return r.pick(same).code;
    const mems = sc.mems.filter((m) => m.w === w);
    if (mems.length && r.chance(0.3)) {
      const m = r.pick(mems);
      return `${m.name}[${this.index(sc, m.size, Math.min(depth, 1))}]`;
    }
    if (sc.values.length && r.chance(0.5)) {
      const v = r.pick(sc.values);
      if (v.w > w) {
        const lo = r.int(v.w - w + 1);
        return `${v.code}[${lo + w - 1}:${lo}]`;
      }
      if (v.w < w) return `${r.pick(['zext', 'sext'])}(${v.code}, ${w})`;
      return v.code;
    }
    return this.number(w, sized);
  }

  // A shift amount: any width, or an unsized constant.
  private amount(sc: Scope, w: number, depth: number): string {
    if (this.r.chance(0.6)) return `${this.r.pick([0, 1, 2, 3, w - 1, w, w + 1, 64, 200, this.r.int(w + 2)])}`;
    return this.expr(sc, this.r.pick([1, 3, 5, 6, 7, 8, 16, 32, 32, 33, 64]), true, depth);
  }

  // A memory index: any width, or an unsized constant; sometimes past the end.
  private index(sc: Scope, size: number, depth: number): string {
    if (this.r.chance(0.3)) return `${this.r.int(size + 2)}`;
    const iw = this.r.pick([bitLength(size), bitLength(size), bitLength(size) + 1, Math.max(1, bitLength(size) - 1), 32, 33, 40]);
    return this.expr(sc, iw, true, depth);
  }

  // ----- statements --------------------------------------------------------------------------------------------

  private child(sc: Scope): Scope {
    return { ...sc, values: [...sc.values], vars: [...sc.vars] };
  }

  private block(sc: Scope, count: number, depth: number): string[] {
    const out: string[] = [];
    for (let i = 0; i < count; i++) out.push(this.stmt(sc, depth));
    return out;
  }

  private body(sc: Scope, depth: number): string {
    return `{\n${this.block(this.child(sc), this.r.range(0, 3), depth - 1).join('\n')}\n}`;
  }

  private stmt(sc: Scope, depth: number): string {
    const r = this.r;
    const options: [number, () => string][] = [
      [3, () => {
        const w = this.width();
        const name = this.name('v');
        const typed = r.chance(0.5);
        const mutable = sc.mode !== 'comb' && r.chance(0.5);
        const s = `${mutable ? 'var' : 'let'} ${name}${typed ? `: u${w}` : ''} = ${this.expr(sc, w, !typed, 3)};`;
        sc.values.push({ code: name, w });
        if (mutable) sc.vars.push({ code: name, w });
        return s;
      }],
    ];
    const targets = [...sc.vars, ...sc.regs];
    if (targets.length || sc.wmems.length) options.push([6, () => this.assign(sc, targets)]);
    if (depth > 0) {
      options.push(
        [2, () => {
          let s = `if ${this.paren(this.expr(sc, 1, false, 3))} ${this.body(sc, depth)}`;
          if (r.chance(0.5)) s += ` else ${r.chance(0.4) ? this.stmtIf(sc, depth) : this.body(sc, depth)}`;
          return s;
        }],
        [2, () => this.match(sc, depth)],
        [1, () => {
          const w = r.chance(0.8) ? r.range(1, 6) : r.pick([31, 32, 33, 64]);
          const from = r.int(Math.min(4, 2 ** w));
          const to = Math.min(from + r.int(4), 2 ** w);
          const name = this.name('i');
          const inner = this.child(sc);
          inner.values.push({ code: name, w });
          return `for ${name}: u${w} in ${from}..${to} {\n${this.block(inner, r.range(1, 3), depth - 1).join('\n')}\n}`;
        }],
      );
    }
    if (sc.procs.length) {
      options.push([2, () => {
        const p = r.pick(sc.procs);
        return `${p.name}(${p.params.map((w) => this.expr(sc, w, false, 2)).join(', ')});`;
      }]);
    }
    options.push([1, () => {
      const value = sc.ret === null ? '' : ` ${this.expr(sc, sc.ret, false, 2)}`;
      return r.chance(0.8) ? `if ${this.paren(this.expr(sc, 1, false, 2))} { return${value}; }` : `return${value};`;
    }]);
    const total = options.reduce((a, [k]) => a + k, 0);
    let x = r.int(total);
    for (const [k, f] of options) {
      if (x < k) return f();
      x -= k;
    }
    throw new Error('unreachable');
  }

  private stmtIf(sc: Scope, depth: number): string {
    return `if ${this.paren(this.expr(sc, 1, false, 2))} ${this.body(sc, depth)} else ${this.body(sc, depth)}`;
  }

  private assign(sc: Scope, targets: Val[]): string {
    const r = this.r;
    const field = (base: string, w: number): string => {
      const k = r.int(4);
      if (k === 0 && w > 1) {
        const lo = r.int(w);
        const hi = r.range(lo, w - 1);
        return `${base}[${hi}:${lo}] = ${this.expr(sc, hi - lo + 1, false, 3)};`;
      }
      if (k === 1) return `${base}[${r.int(w)}] = ${this.expr(sc, 1, false, 3)};`;
      return `${base} = ${this.expr(sc, w, false, 3)};`;
    };
    if (sc.wmems.length && (!targets.length || r.chance(0.4))) {
      const m = r.pick(sc.wmems);
      return field(`${m.name}[${this.index(sc, m.size, 2)}]`, m.w);
    }
    const t = r.pick(targets);
    return field(t.code, t.w);
  }

  private match(sc: Scope, depth: number): string {
    const r = this.r;
    const w = r.chance(0.7) ? r.pick([1, 2, 3, 4, 8, 8, 12, 16]) : this.width();
    const subject = this.expr(sc, w, true, 3);
    const arms: string[] = [];
    const count = r.range(1, 5);
    for (let i = 0; i < count; i++) {
      const pats: string[] = [];
      const n = r.range(1, 3);
      for (let j = 0; j < n; j++) pats.push(this.pattern(w));
      arms.push(`${pats.join(' | ')} => ${this.body(sc, depth)}`);
    }
    return `match ${this.paren(subject)} {\n${arms.join('\n')}\n}`;
  }

  private pattern(w: number): string {
    const r = this.r;
    const k = r.int(8);
    if (k === 0) return '_';
    if (k <= 2 && w <= 24) {
      // binary digits, some of them "?"
      let s = '';
      for (let i = 0; i < w; i++) s += r.chance(0.3) ? '?' : r.chance(0.5) ? '1' : '0';
      return r.chance(0.5) ? `0b${s}` : `${w}'b${s}`;
    }
    if (k === 3 && w % 4 === 0) {
      let s = '';
      for (let i = 0; i < w / 4; i++) s += r.chance(0.3) ? '?' : r.int(16).toString(16);
      return r.chance(0.5) ? `0x${s}` : `${w}'h${s}`;
    }
    const v = r.chance(0.5) ? r.value(w) : BigInt(r.int(Math.min(4, 2 ** w)));
    return r.chance(0.5) ? this.sized(v, w) : this.unsized(v);
  }

  // ----- declarations ------------------------------------------------------------------------------------------

  private constScope(): Scope {
    return { mode: 'const', values: [...this.consts], vars: [], regs: [], mems: [], wmems: [], fns: [], procs: [], ret: null };
  }

  private constants(): void {
    for (let i = this.r.range(0, 3); i > 0; i--) {
      const w = this.width();
      const name = this.name('k');
      this.out.push(`const ${name}: u${w} = ${this.expr(this.constScope(), w, false, 2)};`);
      this.consts.push({ code: name, w });
    }
    for (let i = this.r.range(0, 2); i > 0; i--) {
      const w = this.elementWidth();
      const size = this.r.range(1, 9);
      const name = this.name('t');
      const values = Array.from({ length: size }, () => this.expr(this.constScope(), w, false, 1));
      this.out.push(`const ${name}: u${w}[${size}] = [${values.join(', ')}${this.r.chance(0.3) ? ',' : ''}];`);
      this.tables.push({ name, w, size });
    }
  }

  private routine(kind: 'fn' | 'proc', sc: Scope, name: string): Routine {
    const params = Array.from({ length: this.r.range(0, 3) }, () => this.width());
    const ret = kind === 'fn' ? this.width() : null;
    const inner: Scope = { ...sc, values: [...sc.values], vars: [], mode: kind, ret };
    const names = params.map((w) => {
      const p = this.name('a');
      inner.values.push({ code: p, w });
      return `${p}: u${w}`;
    });
    const body = this.block(inner, this.r.range(1, 5), 2);
    if (ret !== null) body.push(`return ${this.expr(inner, ret, false, 3)};`);
    this.out.push(`${kind} ${name}(${names.join(', ')})${ret === null ? '' : ` -> u${ret}`} {\n${body.join('\n')}\n}`);
    return { name, params, ret };
  }

  private globals(): void {
    for (let i = this.r.range(0, 2); i > 0; i--) {
      const sc: Scope = { ...this.constScope(), mode: 'global', mems: [...this.tables], fns: [...this.globalFns] };
      this.globalFns.push(this.routine('fn', sc, this.name('g')));
    }
  }

  private component(name: string, children: Comp[], root: boolean): Comp {
    const r = this.r;
    const ports = (prefix: string, n: number) => Array.from({ length: n }, () => ({ name: this.name(prefix), w: this.width() }));
    const c: Comp = {
      name,
      ins: ports('p', r.range(0, 3)),
      outs: ports('q', r.range(root ? 0 : 1, 3)),
      regs: ports('r', r.range(1, 4)),
      mems: Array.from({ length: r.range(0, 3) }, () => ({ name: this.name('m'), w: this.elementWidth(), size: r.pick([1, 2, 3, 5, 8, 16, 17, 64]) })),
      wires: ports('w', r.range(0, 3)),
      insts: children.length ? Array.from({ length: r.range(0, 2) }, () => ({ name: this.name('c'), comp: r.pick(children) })) : [],
      fns: [],
      procs: [],
      params: root ? [] : Array.from({ length: r.chance(0.4) ? r.range(1, 2) : 0 }, () => ({ name: this.name('n'), w: this.width(), given: r.chance(0.5) })),
    };
    // Parameters are constants of each instance; a default is a constant expression.
    const params: Val[] = c.params.map((p) => ({ code: p.name, w: p.w }));
    const paramScope = (): Scope => ({ ...this.constScope(), values: [...this.consts, ...params] });
    const lines: string[] = [];
    const host: string[] = [];
    let frame: Port | null = null;
    let strobe: Port | null = null;
    let screen: Mem | null = null;
    if (root) {
      if (r.chance(0.7)) {
        const width = r.range(1, 4);
        const height = r.range(1, 3);
        screen = { name: this.name('m'), w: 24, size: width * height };
        c.mems.push(screen);
        frame = { name: this.name('w'), w: 1 };
        c.wires.push(frame);
        host.push(`host video ${this.name('h')}(memory = ${screen.name}, width = ${width}, height = ${height}, frame = ${frame.name});`);
      }
      if (r.chance(0.7)) {
        strobe = { name: this.name('w'), w: 1 };
        c.wires.push(strobe);
        const level = { name: this.name('w'), w: r.range(1, 32) };
        c.wires.push(level);
        const channels = [level.name, ...[...c.ins, ...c.outs].filter((p) => p.w <= 32 && r.chance(0.3)).map((p) => p.name)];
        host.push(`host audio ${this.name('h')}(samples = ${r.range(1, 48000)}, ${r.chance(0.5) ? `seconds = ${r.range(1, 3)}, ` : ''}strobe = ${strobe.name}, channels = [${channels.join(', ')}]);`);
      }
      host.push(`host clock ${this.name('h')}(ticks = ${r.range(1, 1000000)}${r.chance(0.3) ? `, seconds = ${r.range(1, 5)}` : ''});`);
      const stores = c.mems.filter((m) => m !== screen);
      r.shuffle(stores);
      for (const m of stores.slice(0, r.range(0, stores.length))) host.push(`host ${r.pick(['media', 'save'])} ${this.name('h')}(memory = ${m.name});`);
    }
    for (const p of c.ins) lines.push(`in ${p.name}: u${p.w};`);
    for (const p of c.outs) lines.push(`out ${p.name}: u${p.w};`);
    for (const p of c.regs) lines.push(`reg ${p.name}: u${p.w}${r.chance(0.6) ? ` = ${this.expr(paramScope(), p.w, false, 2)}` : ''};`);
    for (const m of c.mems) {
      // Some memories start with the contents of a table of their width and size.
      let init = '';
      if (r.chance(0.3)) {
        const t = this.name('t');
        lines.push(`const ${t}: u${m.w}[${m.size}] = [${Array.from({ length: m.size }, () => this.sized(r.value(m.w), m.w)).join(', ')}];`);
        init = ` = ${t}`;
      }
      lines.push(`mem ${m.name}: u${m.w}[${r.chance(0.2) ? `(${m.size} * 1)` : m.size}]${init};`);
    }
    for (const p of c.wires) lines.push(`wire ${p.name}: u${p.w};`);
    for (const i of c.insts) {
      const args = i.comp.params.filter((p) => !p.given || r.chance(0.5)).map((p) => `${p.name} = ${this.expr(this.constScope(), p.w, false, 2)}`);
      if (this.share) args.push(...this.gives(c, i.comp));
      lines.push(`inst ${i.name}: ${i.comp.name}${args.length ? `(${r.shuffle(args).join(', ')})` : ''};`);
    }
    lines.push(...host);
    // Constants and tables of this component, visible only in it.
    const own: Val[] = [];
    const ownTables: Mem[] = [];
    for (let i = r.chance(0.5) ? r.range(1, 2) : 0; i > 0; i--) {
      const w = this.width();
      const name = this.name('k');
      lines.push(`const ${name}: u${w} = ${this.expr(paramScope(), w, false, 2)};`);
      own.push({ code: name, w });
    }
    if (r.chance(0.3)) {
      const w = this.elementWidth();
      const size = r.range(1, 5);
      const name = this.name('t');
      lines.push(`const ${name}: u${w}[${size}] = [${Array.from({ length: size }, () => this.expr(paramScope(), w, false, 1)).join(', ')}];`);
      ownTables.push({ name, w, size });
    }
    // Fns read state, the component's inputs, constants, and tables; they never read the component's other signals,
    // so calling them from the comb block cannot form a loop.
    const state: Val[] = [...c.regs.map((p) => ({ code: p.name, w: p.w })), ...this.consts, ...params, ...own];
    const tables = [...this.tables, ...ownTables];
    const fnScope = (): Scope => ({
      mode: 'fn', values: [...state, ...c.ins.map((p) => ({ code: p.name, w: p.w }))], vars: [], regs: [],
      mems: [...c.mems, ...tables], wmems: [], fns: [...this.globalFns, ...c.fns], procs: [], ret: null,
    });
    for (let i = r.range(0, 2); i > 0; i--) {
      const at = this.out.length;
      c.fns.push(this.routine('fn', fnScope(), this.name('f')));
      lines.push(this.out.splice(at)[0]);
    }
    // Every signal of this component and its instances may be read in the tick block and in procedures.
    const signals: Val[] = [
      ...[...c.ins, ...c.outs, ...c.wires].map((p) => ({ code: p.name, w: p.w })),
      ...c.insts.flatMap((i) => [...i.comp.ins, ...i.comp.outs].map((p) => ({ code: `${i.name}.${p.name}`, w: p.w }))),
    ];
    const tickScope = (): Scope => ({
      mode: 'tick', values: [...state, ...signals], vars: [], regs: c.regs.map((p) => ({ code: p.name, w: p.w })),
      mems: [...c.mems, ...tables], wmems: c.mems, fns: [...this.globalFns, ...c.fns], procs: [...c.procs], ret: null,
    });
    for (let i = r.range(0, 2); i > 0; i--) {
      const at = this.out.length;
      c.procs.push(this.routine('proc', tickScope(), this.name('s')));
      lines.push(this.out.splice(at)[0]);
    }
    lines.push(this.comb(c, state, tables, frame, strobe));
    if (r.chance(0.9)) {
      const sc = tickScope();
      let body = this.block(sc, r.range(1, 7), 3);
      const guards = tickScope();
      if (this.seldom) body = body.map((st) => (/^(let|var) /.test(st) ? st : `if (${this.expr(guards, 2, false, 2)}) == 2'd0 {\n${st}\n}`));
      if (root && this.steps) body.splice(r.int(body.length + 1), 0, this.stepping(tickScope(), c, lines));
      if (screen) body.push(`${screen.name}[${this.index(sc, screen.size, 2)}] = ${this.expr(sc, 24, false, 2)};`);
      lines.push(`tick {\n${body.join('\n')}\n}`);
    }
    const header = c.params.map((p) => `${p.name}: u${p.w}${p.given ? ` = ${this.expr(this.constScope(), p.w, false, 2)}` : ''}`);
    this.out.push(`component ${name}${header.length ? `(${header.join(', ')})` : ''} {\n${lines.join('\n')}\n}`);
    return c;
  }

  // A loop with "same_path". Its keys are few enough bits that its steps often start at the same place.
  private stepping(sc: Scope, c: Comp, lines: string[]): string {
    const r = this.r;
    const w = r.pick([5, 6, 7]);
    const name = this.name('i');
    const keys: string[] = [];
    const body: string[] = [];
    const seldom = (scope: Scope, count: number, depth: number, bits: number): string[] =>
      this.block(scope, count, depth).map((st) => (/^(let|var) /.test(st) || r.chance(0.5) ? st : `if (${this.expr(sc, bits, false, 2)}) == ${bits}'d0 {\n${st}\n}`));
    if (r.chance(0.7)) {
      const pw = r.range(2, 5);
      const program = this.name('m');
      const pc = this.name('r');
      const values = Array.from({ length: 2 ** pw }, () => `8'd${r.int(256)}`);
      const t = this.name('t');
      lines.push(`const ${t}: u8[${2 ** pw}] = [${values.join(', ')}];`, `mem ${program}: u8[${2 ** pw}] = ${t};`, `reg ${pc}: u${pw};`);
      c.mems.push({ name: program, w: 8, size: 2 ** pw });
      keys.push(pc);
      const op = this.name('v');
      const inner = this.child(sc);
      inner.values.push({ code: name, w }, { code: op, w: 8 });
      inner.mems = [...inner.mems, { name: program, w: 8, size: 2 ** pw }];
      if (r.chance(0.3)) inner.wmems = [...inner.wmems, { name: program, w: 8, size: 2 ** pw }];
      body.push(`let ${op} = ${program}[${pc}];`, `${pc} = ${pc} + 1;`);
      const arms = Array.from({ length: 8 }, (_, i) => {
        const to = r.chance(0.2) ? `\nif ${this.paren(this.expr(inner, 1, false, 2))} { ${pc} = ${r.int(2 ** pw)}; }` : '';
        return `0b${i.toString(2).padStart(3, '0')}????? => {\n${seldom(this.child(inner), r.range(0, 2), 1, 1).join('\n')}${to}\n}`;
      });
      body.push(`match ${op} {\n${arms.join('\n')}\n}`);
    } else {
      const inner = this.child(sc);
      inner.values.push({ code: name, w });
      body.push(...seldom(inner, r.range(1, 5), 2, 2));
    }
    for (let i = r.range(keys.length ? 0 : 1, 2); i > 0; i--) keys.push(this.expr(this.child(sc), r.range(1, 3), true, 2));
    if (r.chance(0.1)) keys.push(this.expr(sc, 64, true, 1));
    return `for ${name}: u${w} in ${r.int(3)}..${r.range(8, 32)} same_path(${keys.join(', ')}) {\n${body.join('\n')}\n}`;
  }

  // The comb block: drives every output and wire of the component and every input of its instances, in an order in
  // which each assignment reads only signals driven before it, so that no combinational loop forms. The outputs of
  // an instance are read only after all of its inputs are driven.
  private comb(c: Comp, state: Val[], tables: Mem[], frame: Port | null, strobe: Port | null): string {
    const r = this.r;
    const sc: Scope = {
      mode: 'comb', values: [...state, ...c.ins.map((p) => ({ code: p.name, w: p.w }))], vars: [], regs: [],
      mems: [...c.mems, ...tables], wmems: [], fns: [...this.globalFns, ...c.fns], procs: [], ret: null,
    };
    const pending = new Map(c.insts.map((i) => [i.name, i.comp.ins.length]));
    const ready = (i: { name: string; comp: Comp }) => {
      for (const p of i.comp.outs) sc.values.push({ code: `${i.name}.${p.name}`, w: p.w });
    };
    for (const i of c.insts) if (i.comp.ins.length === 0) ready(i);
    const targets = r.shuffle([
      ...[...c.outs, ...c.wires].map((p) => ({ code: p.name, w: p.w, inst: null as null | { name: string; comp: Comp } })),
      ...c.insts.flatMap((i) => i.comp.ins.map((p) => ({ code: `${i.name}.${p.name}`, w: p.w, inst: i }))),
    ]);
    const lines: string[] = [];
    for (const t of targets) {
      while (r.chance(0.3)) {
        const w = this.width();
        const name = this.name('v');
        lines.push(`let ${name} = ${this.expr(sc, w, true, 3)};`);
        sc.values.push({ code: name, w });
      }
      const special = (frame && t.code === frame.name) || (strobe && t.code === strobe.name);
      const value = special && r.chance(0.7) && sc.values.length
        ? `(${r.pick(sc.values).code}[0] == 1'b1)`
        : this.expr(sc, t.w, false, 3);
      lines.push(`${t.code} = ${value};`);
      sc.values.push({ code: t.code, w: t.w });
      if (t.inst) {
        const left = pending.get(t.inst.name)! - 1;
        pending.set(t.inst.name, left);
        if (left === 0) ready(t.inst);
      }
    }
    return `comb {\n${lines.join('\n')}\n}`;
  }

  // Settings that give state of component c to an instance of component child: a memory of the same width, whole when
  // of the same size and otherwise element by element at indices that wrap within it; a register of the same width, or
  // an element of a memory of that width.
  private gives(c: Comp, child: Comp): string[] {
    const r = this.r;
    const out: string[] = [];
    for (const m of child.mems) {
      const from = c.mems.filter((x) => x.w === m.w);
      if (from.length === 0 || r.chance(0.3)) continue;
      const big = r.pick(from);
      if (big.size === m.size && r.chance(0.5)) {
        out.push(`${m.name} = ${big.name}`);
      } else {
        const i = this.name('i');
        out.push(`${m.name}[${i}] = ${big.name}[(zext(${i}, 16) * ${r.range(1, 7)} + ${r.range(0, 99)}) % ${big.size}]`);
      }
    }
    for (const x of child.regs) {
      const regs = c.regs.filter((y) => y.w === x.w).map((y) => y.name);
      const cells = c.mems.filter((y) => y.w === x.w).map((y) => `${y.name}[${r.int(y.size)}]`);
      if (regs.length + cells.length === 0 || r.chance(0.4)) continue;
      out.push(`${x.name} = ${r.pick([...regs, ...cells])}`);
    }
    return out;
  }

  description(): Generated {
    const r = this.r;
    this.constants();
    this.globals();
    const comps: Comp[] = [];
    for (let i = r.range(0, 2); i > 0; i--) comps.push(this.component(this.name('x'), [...comps], false));
    const root = this.component(this.name('x'), comps, true);
    const text = this.out.join('\n\n') + '\n';
    return { text, root: root.name, log: this.log(root, text), ticks: r.range(20, 200) };
  }

  expression(): Generated {
    const r = this.r;
    const regs = Array.from({ length: r.range(1, 4) }, () => ({ code: this.name('r'), w: this.width() }));
    const mems = Array.from({ length: r.range(0, 2) }, () => ({ name: this.name('m'), w: this.elementWidth(), size: r.pick([1, 3, 4, 17]) }));
    const sc: Scope = { mode: 'tick', values: regs, vars: [], regs: [], mems, wmems: [], fns: [], procs: [], ret: null };
    const w = this.width();
    const lines = [
      ...regs.map((x) => `reg ${x.code}: u${x.w} = ${this.sized(r.value(x.w), x.w)};`),
      ...mems.map((m) => `mem ${m.name}: u${m.w}[${m.size}];`),
      `reg result: u${w};`,
      `tick {\n${mems.map((m) => `${m.name}[${r.int(m.size)}] = ${this.sized(r.value(m.w), m.w)};`).join('\n')}\nresult = ${this.expr(sc, w, false, 3)};\n}`,
    ];
    return { text: `component e {\n${lines.join('\n')}\n}\n`, root: 'e', log: [], ticks: 2 };
  }

  private log(root: Comp, text: string): InputEvent[] {
    const r = this.r;
    const stores = [...text.matchAll(/host (?:media|save) (\w+)\(memory = (\w+)\)/g)].map((m) => ({
      name: m[1],
      mem: root.mems.find((x) => x.name === m[2])!,
    }));
    const log: InputEvent[] = [];
    let tick = 0;
    for (let i = r.range(0, 12); i > 0; i--) {
      tick += r.chance(0.3) ? 0 : r.range(1, 30);
      if (stores.length && r.chance(0.2)) {
        const s = r.pick(stores);
        const per = Math.ceil(s.mem.w / 8);
        const count = r.range(0, s.mem.size);
        const bytes = new Uint8Array(count * per);
        for (let k = 0; k < count; k++) {
          let v = r.value(s.mem.w);
          for (let j = 0; j < per; j++, v >>= 8n) bytes[k * per + j] = Number(v & 0xffn);
        }
        log.push({ tick, kind: 'load', name: s.name, bytes });
      } else if (root.ins.length) {
        const p = r.pick(root.ins);
        log.push({ tick, kind: 'input', name: p.name, value: r.value(p.w) });
      }
    }
    return log;
  }
}

// Digit groups separated by "_", as numbers in descriptions may be written.
function groups(digits: string, size: number): string {
  if (digits.length <= size) return digits;
  const out: string[] = [];
  for (let i = digits.length; i > 0; i -= size) out.unshift(digits.slice(Math.max(0, i - size), i));
  return out.join('_');
}

export function randomDescription(seed: number, seldom = false, share = false, steps = false): Generated {
  return new Generator(seed, seldom, share, steps).description();
}

// A small description whose tick stores one random expression, over registers with random initial values, in a
// register. A disagreement on it points at one expression.
export function randomExpression(seed: number): Generated {
  return new Generator(seed).expression();
}

// A description whose tick runs loops that do much the same to one element of a memory after another, as the ones do that the
// WebAssembly tier computes four steps at once (src/lanes.ts), or nearly so: elements that overlap by a few places, ends that a
// register holds or that lie past a memory, conditions, sums, elements at computed places, and values that one step leaves to the
// next. `numbers`: the text of machines/webassembly/float.ugm, whose fns the loops then call.
export function randomLoops(seed: number, numbers = ''): Generated {
  const r = new Random(seed);
  const mems = Array.from({ length: 5 }, (_, i) => ({ name: `m${i}`, w: i === 0 ? 32 : r.pick([1, 5, 8, 8, 16, 24, 31, 32, 32, 32, 33, 48, 64, 64]), size: r.pick([40, 64, 100, 256]) }));
  const regs = [8, 16, 32, 32, 64].map((w, i) => ({ name: `r${i}`, w }));
  type Known = { code: string; w: number }[];
  const fit = (code: string, from: number, w: number): string => (from === w ? code : from > w ? `(${code})[${w - 1}:0]` : `${r.pick(['zext', 'sext'])}(${code}, ${w})`);
  const place = (size: number, step: string): string => r.pick([
    step, step, `${step} + ${r.int(6)}`, `${step} + ${r.int(size)}`, `${step} + at`, `at + ${step}`, `at + ${r.int(5)} + ${step}`, `at + (${step} + from)`,
  ]);
  const expr = (known: Known, w: number, depth: number, step: string): string => {
    const sub = (ww: number): string => expr(known, ww, depth - 1, step);
    if (depth <= 0 || r.chance(0.15)) {
      const k = r.int(5);
      if (k === 0) return `${w}'d${r.value(w)}`;
      if (k === 1) { const x = r.pick(regs); return fit(x.name, x.w, w); }
      if (k === 2 && known.length) { const x = r.pick(known); return fit(x.code, x.w, w); }
      if (r.chance(0.1)) return fit(`T[${depth > 0 ? sub(8) : 'i[6:0]'}]`, 24, w);
      const m = r.pick(mems);
      return fit(`${m.name}[${r.chance(0.8) ? place(m.size, step) : `zext(${depth > 0 ? sub(8) : 'r0'}, 32)`}]`, m.w, w);
    }
    if (numbers && (w === 32 || w === 64) && r.chance(0.5)) {
      const f = `f${w}`;
      return r.pick([
        () => `${f}_${r.pick(['add', 'mul', 'min', 'max'])}(${sub(w)}, ${sub(w)})`,
        () => `${f}_sqrt(${sub(w)})`,
        () => `zext(clz32(${sub(32)}), ${w})`,
        () => (w === 64 ? `f64_from_f32(${sub(32)})` : `f32_from_f64(${sub(64)})`),
      ])();
    }
    const options: (() => string)[] = [
      () => `(${sub(w)} ${r.pick(['+', '-', '*', '&', '|', '^'])} ${sub(w)})`,
      () => `(${sub(w)} ${r.pick(['+', '^'])} ${sub(w)})`,
      () => `(${sub(w)} ${r.pick(['<<', '>>'])} ${r.int(w + 2)})`,
      () => `(${sub(w)} ${r.pick(['<<', '>>'])} ${sub(5)})`,
      () => `sar(${sub(w)}, ${r.chance(0.5) ? r.int(w + 2) : sub(6)})`,
      () => `(${sub(w)} ${r.pick(['/', '%'])} ${sub(w)})`,
      () => `(~${sub(w)})`,
      () => `(-${sub(w)})`,
      () => `(${cond(known, depth - 1, step)} ? ${sub(w)} : ${sub(w)})`,
      () => (w > 1 ? `cat(${sub(w >> 1)}, ${sub(w - (w >> 1))})` : cond(known, depth - 1, step)),
      () => { const from = r.pick([8, 16, 32, 33, 64].filter((x) => x >= w)); const lo = r.int(from - w + 1); return `(${sub(from)})[${lo + w - 1}:${lo}]`; },
      () => `${r.pick(['zext', 'sext'])}(${sub(r.range(1, w))}, ${w})`,
    ];
    if (w === 32) options.push(() => `least(${sub(32)}, ${sub(32)})`, () => `stairs(${sub(32)}, ${sub(8)})`);
    return r.pick(options)();
  };
  const cond = (known: Known, depth: number, step: string): string => {
    const w = r.pick([1, 8, 16, 32, 32, 64]);
    const two = (): string => `${expr(known, w, depth - 1, step)}, ${expr(known, w, depth - 1, step)}`;
    if (numbers && r.chance(0.4)) { const x = r.pick([32, 64]); return `(${r.pick([`f${x}_lt`, `f${x}_eq`])}(${expr(known, x, depth - 1, step)}, ${expr(known, x, depth - 1, step)}) == 1)`; }
    return r.pick([
      () => { const [a, b] = [expr(known, w, depth - 1, step), expr(known, w, depth - 1, step)]; return `(${a} ${r.pick(['==', '!=', '<', '<=', '>', '>='])} ${b})`; },
      () => `(${r.pick(['slt', 'sle', 'sgt', 'sge'])}(${two()}))`,
      () => (depth > 0 ? `(${cond(known, depth - 1, step)} ${r.pick(['&&', '||'])} ${cond(known, depth - 1, step)})` : `(${step} < limit)`),
      () => (depth > 0 ? `!(${cond(known, depth - 1, step)})` : `(${step} > from)`),
    ])();
  };
  let n = 0;
  const stmts = (known: Known, vars: Known, step: string, depth: number, targets: typeof mems): string[] => {
    const own = [...known];
    const mine = [...vars];
    return Array.from({ length: r.range(1, 3) }, (): string => {
      const store = (): string => {
        const m = r.pick(targets);
        const to = r.chance(0.9) ? place(m.size, step) : `zext(${expr(own, 8, 1, step)}, 32)`;
        const e = expr(own, m.w, 3, step);
        return `${m.name}[${to}] = ${e};`;
      };
      const options: (() => string)[] = [store, store, store, () => {
        const v = { code: `v${n++}`, w: r.pick([1, 8, 16, 32, 32, 32, 64]) };
        const s = `${r.chance(0.5) ? 'let' : 'var'} ${v.code}: u${v.w} = ${expr(own, v.w, 3, step)};`;
        own.push(v);
        if (s.startsWith('var')) mine.push(v);
        return s;
      }];
      if (mine.length) options.push(() => { const v = r.pick(mine); return `${v.code} = ${expr(own, v.w, 2, step)};`; });
      if (depth > 0) {
        const inner = (): string => stmts(own, mine, step, depth - 1, targets).join('\n');
        options.push(
          () => `if ${cond(own, 2, step)} {\n${inner()}\n}${r.chance(0.5) ? ` else {\n${inner()}\n}` : ''}`,
          () => { const k = `k${n++}`; own.push({ code: k, w: 32 }); const s = `for ${k}: u32 in 0..${r.range(1, 5)} {\n${inner()}\n}`; own.pop(); return s; },
          () => { const w = r.pick([2, 8, 32]); return `match ${expr(own, w, 2, step)} {\n${r.int(4)} => {\n${inner()}\n}\n${r.range(4, 9) % 2 ** w} | ${w}'b${'?'.repeat(w - 1)}1 => {\n${inner()}\n}\n_ => {\n${inner()}\n}\n}`; },
        );
      }
      return r.pick(options)();
    });
  };
  const loops = Array.from({ length: 4 }, (_, i) => {
    const first = r.pick([0, 0, 0, 1, 3]);
    const to = first + r.pick([16, 17, 23, 32, 40, 64, 100, 256]);
    const [before, after] = r.pick([['', ''], ['if i >= n { return; }\n', ''], ['if i < n {\n', '\n}'], ['if n <= i { return; }\n', '']]);
    const targets = r.shuffle([...mems]).slice(0, r.range(1, 2));
    const sum = r.chance(0.4) ? { code: `s${i}`, w: r.pick([8, 16, 32, 32]), op: r.pick(['+', '|', '^']) } : null;
    const body = stmts([{ code: 'i', w: 32 }, { code: 'limit', w: 32 }], [], 'i', 2, targets);
    if (sum) body.push(r.pick([(x: string) => x, (x: string) => `if ${cond([], 1, 'i')} { ${x} }`])(`${sum.code} = ${sum.code} ${sum.op} ${expr([], sum.w, 2, 'i')};`));
    if (r.chance(0.1)) body.push('at = at + 1;');
    const loop = `for i: u32 in ${first}..${to} {\n${before}${body.join('\n')}${after}\n}`;
    return `proc p${i}(n: u32, start: u32, from: u32, limit: u32) {\nvar at: u32 = start;\n${sum ? `var ${sum.code}: u${sum.w} = r0[${Math.min(sum.w, 8) - 1}:0]${sum.w > 8 ? ' == 0 ? 1 : 0' : ''};\n` : ''}${loop}\n${sum ? `r3 = r3 + zext(${sum.code}, 32);\n` : ''}}`;
  });
  const calls = loops.map((_, i) => {
    const few = (): string => r.pick(['0', '1', '3', 'zext(r0[3:0], 32)', `${r.int(40)}`]);
    return `p${i}(${r.pick(['0', '15', '16', '19', '38', 'zext(r0[5:0], 32)', 'zext(r0, 32)', 'r2', '300'])}, ${r.pick([few(), few(), few(), 'r2'])}, ${few()}, ${few()});`;
  });
  const fills = mems.map((m) => `${m.name}[i] = ${numbers && m.w === 32 && r.chance(0.7) ? 'x & 0xC1FFFFFF | (x[31:29] == 0 ? 0x7F800000 : 0x3C000000)' : fit('x', 32, m.w)};`);
  const text = `${numbers}
const T: u24[100] = [${Array.from({ length: 100 }, () => r.value(24)).join(', ')}];
fn least(a: u32, b: u32) -> u32 { return a < b ? a : b; }
fn stairs(a: u32, b: u8) -> u32 {
if b == 0 { return a; }
var x: u32 = a;
if b[0] == 1 { if a > 1000 { return a / zext(b, 32); } x = a * 3; }
for k: u32 in 0..3 { if (x >> k[4:0])[0] == 1 { return x + k; } }
return x ^ zext(b, 32);
}
component loops {
${regs.map((x) => `reg ${x.name}: u${x.w} = ${r.value(x.w)};`).join('\n')}
reg seed: u32 = ${r.bits(32)};
reg again: u3;
${mems.map((m) => `mem ${m.name}: u${m.w}[${m.size}];`).join('\n')}
${loops.join('\n')}
tick {
again = again + 1;
if again == 1 {
for i: u32 in 0..256 {
let x: u32 = ((i + seed) * 0x9E3779B1 ^ (i + seed) >> 7) * 0x85EBCA77;
${fills.join('\n')}
}
}
seed = seed * 0x5851F42D + 0x14057B7F;
r0 = seed[31:24];
r1 = r1 ^ seed[23:8];
r2 = r2 + zext(seed[31:28], 32);
r4 = r4 + zext(seed, 64);
${calls.join('\n')}
}
}
`;
  return { text, root: 'loops', log: [], ticks: 24 };
}

// A tally of `tests` tests (src/tally.ts) that no machine need have counted: tests never made, tests that always go one way,
// and tests that go both. A module made for any tally computes the same.
export function randomTally(seed: number, tests: number): Tally {
  const r = new Random(seed);
  const made = Float64Array.from({ length: tests }, () => (r.chance(0.2) ? 0 : 2 ** r.range(0, 20)));
  const zero = made.map((n) => Math.floor(n * (r.chance(0.5) ? r.int(2) : r.int(100) / 100)));
  return { made, zero };
}
