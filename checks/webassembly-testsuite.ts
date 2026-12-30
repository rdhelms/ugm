// Reruns the core test suite of the WebAssembly specification (https://github.com/WebAssembly/spec, test/core,
// Apache-2.0) at the tag of release 2.0 against machines/webassembly on the WebAssembly tier (the other tiers agree
// with it by the machine's tier agreement check, checks/tiers.ts). A script of the suite defines modules, calls their
// functions, and says what each call returns or why it traps (checks/wast.ts). The scripts are fetched at test time.
//
// The modules of a script are given to one machine, one after another. This check is its embedder: it gives each
// module what it imports, from the earlier modules that the script has registered and from the suite's host module
// "spectest", which it makes in the machine's store. The cases of a script are its modules, each of which is
// instantiated, traps, or is refused for what it imports, as the script says, and its calls and reads of globals: every
// result has the bits that the script gives, or is a NaN where it asks for one, and every trap is for the script's
// reason. Not cases: modules that the script says are refused before they run (the description does not validate
// modules). The vector instructions' scripts (test/core/simd) are not run. The unit of the result is the script: it
// passes when all of its cases pass.

import { elaborate } from '../src/elaborate.ts';
import type { Design } from '../src/ir.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { unitsOfRun } from './singlestep.ts';
import { readScript, type Action, type Value } from './wast.ts';

export const REVISION = 'fffc6e12fa454e475455a7b58d3b5dc343980c10';
const url = (unit: string): string => `https://raw.githubusercontent.com/WebAssembly/spec/${REVISION}/test/core/${unit}.wast`;
export const FILES = ['float', 'webassembly', 'bench'].map((f) => `machines/webassembly/${f}.ugm`);

// Every script of test/core that has a case.
export const UNITS = [
  'address', 'align', 'binary-leb128', 'binary', 'block', 'br', 'br_if', 'br_table', 'bulk', 'call', 'call_indirect',
  'comments', 'const', 'conversions', 'custom', 'data', 'elem', 'endianness', 'exports', 'f32', 'f32_bitwise',
  'f32_cmp', 'f64', 'f64_bitwise', 'f64_cmp', 'fac', 'float_exprs', 'float_literals', 'float_memory', 'float_misc',
  'forward', 'func', 'func_ptrs', 'global', 'i32', 'i64', 'if', 'imports', 'inline-module', 'int_exprs',
  'int_literals', 'labels', 'left-to-right', 'linking', 'load', 'local_get', 'local_set', 'local_tee', 'loop',
  'memory', 'memory_copy', 'memory_fill', 'memory_grow', 'memory_init', 'memory_redundancy', 'memory_size',
  'memory_trap', 'names', 'nop', 'ref_func', 'ref_is_null', 'ref_null', 'return', 'select', 'skip-stack-guard-page',
  'stack', 'start', 'store', 'switch', 'table', 'table_copy', 'table_fill', 'table_get', 'table_grow', 'table_init',
  'table_set', 'table_size', 'token', 'traps', 'type', 'unreachable', 'unreached-valid', 'unwind',
];

const UNKNOWN = 'unknown import';
const INCOMPATIBLE = 'incompatible import type';

// The traps' reasons as the suite words them, by the description's numbers.
const WHY: Record<number, string> = {
  1: 'unreachable', 2: 'integer divide by zero', 3: 'integer overflow', 4: 'invalid conversion to integer',
  5: 'out of bounds memory access', 6: 'out of bounds table access', 7: 'undefined element', 8: 'uninitialized element',
  9: 'indirect call type mismatch', 10: 'call stack exhausted', 13: INCOMPATIBLE,
};
const MAX_TICKS = 20_000_000;

const OWN = 0x80000000; // machines/webassembly, import_to

// What a module exports, by name: its kind (0 a function, 1 a table, 2 a memory, 3 a global) and its place in the store.
export type Exports = Map<string, { kind: number; at: number }>;

// The machine of a script, with the instances of its modules.
export class Store {
  readonly m: Executor;
  private readonly signals: { imports: number; ready: number; hosted: number; stopped: number };
  private end = 0; // of the modules' bytes
  private readonly spectest: Exports = new Map();

  constructor(design: Design) {
    const m = (this.m = wasm(design));
    this.signals = { imports: m.signalSlot('vm.imports'), ready: m.signalSlot('vm.ready'), hosted: m.signalSlot('vm.hosted'), stopped: m.signalSlot('vm.stopped') };
  }

  of(mem: string, k: number): number { return Number(this.m.memValue(this.m.memSlot(`vm.${mem}`), k)); }
  private set(mem: string, k: number, v: bigint | number): void { this.m.setMemValue(this.m.memSlot(`vm.${mem}`), k, BigInt(v)); }

  // What the host module "spectest" exports: functions that do nothing here, four globals, a table and a memory.
  private host(): Exports {
    const { m, spectest } = this;
    if (spectest.size > 0) return spectest;
    const next = (reg: string): number => { const n = Number(m.reg(`vm.${reg}`)); m.setReg(`vm.${reg}`, BigInt(n + 1)); return n; };
    const add = (name: string, kind: number, at: number): void => { spectest.set(hex(new TextEncoder().encode(name)), { kind, at }); };
    const TYPES: [string, number, bigint][] = [['i32', 0x7f, 666n], ['i64', 0x7e, 666n], ['f32', 0x7d, 0x4426a666n], ['f64', 0x7c, 0x4084d4cccccccccdn]];
    for (const [name, type, v] of TYPES) {
      const g = next('global_n');
      this.set('globals', g, v);
      this.set('global_type', g, type);
      this.set('global_free', g, 0);
      add(`global_${name}`, 3, g);
    }
    const t = next('table_n');
    for (const [mem, v] of [['table_type', 0x70], ['table_size', 10], ['table_max', 20], ['table_most', 20]] as const) this.set(mem, t, v);
    add('table', 1, t);
    const last = next('memories');
    this.set('memory_at', last + 1, this.of('memory_at', last) + this.of('memory_pages', last) * 8192);
    for (const [mem, v] of [['memory_pages', 1], ['memory_max', 2], ['memory_most', 2]] as const) this.set(mem, last + 1, v);
    add('memory', 2, last + 1);
    FUNCTIONS.forEach(([name], k) => add(name, 0, OWN + k));
    return spectest;
  }

  private name(at: number): { bytes: Uint8Array; end: number } {
    let n = 0;
    for (let s = 0; ; s += 7) {
      const b = this.of('module', at++);
      n += (b & 0x7f) << s;
      if (b < 128) break;
    }
    return { bytes: Uint8Array.from({ length: n }, (_, k) => this.of('module', at + k)), end: at + n };
  }

  // Tells the machine what the module imports; the reason why it can not be linked.
  private link(from: (module: string) => Exports | undefined): string | null {
    for (let k = 0; k < Number(this.m.reg('vm.import_n')); k++) {
      const module = this.name(this.of('import_at', k));
      const by = new TextDecoder().decode(module.bytes);
      const x = (by === 'spectest' ? this.host() : from(by))?.get(hex(this.name(module.end).bytes));
      if (!x) return UNKNOWN;
      const kind = this.of('import_kind', k);
      if (x.kind !== kind) return INCOMPATIBLE;
      if (x.at >= OWN && this.typeText(this.of('import_type', k)) !== FUNCTIONS[x.at - OWN][1]) return INCOMPATIBLE;
      this.set('import_to', k, x.at);
    }
    return null;
  }

  // The parameters of a type without results; null for one with some.
  private typeText(type: number): string | null {
    return this.of('type_results', type) > 0 ? null : Array.from({ length: this.of('type_params', type) }, (_, k) => VALUES[this.of('module', this.of('type_at', type) + k)]).join(' ');
  }

  // Gives the machine a module. Its exports, or the reason why it has none.
  instantiate(bytes: Uint8Array, from: (module: string) => Exports | undefined): Exports | string {
    const { m } = this;
    const module = m.memSlot('vm.module');
    bytes.forEach((b, i) => m.setMemValue(module, this.end + i, BigInt(b)));
    m.setInput('from', BigInt(this.end));
    m.setInput('length', BigInt(bytes.length));
    this.order(ORDER.load);
    this.end += bytes.length;
    const why = this.wait(from);
    if (why !== null) return why;
    return new Map(Array.from({ length: Number(m.reg('vm.export_n')) }, (_, k) => [hex(this.name(this.of('export_at', k)).bytes), { kind: this.of('export_kind', k), at: this.of('export_index', k) }]));
  }

  // Says what the machine is to do.
  private order(what: number): void {
    this.m.setInput('what', BigInt(what));
    this.m.step();
    this.m.setInput('what', 0n);
  }

  // Runs until the machine is ready or has trapped; the reason of a trap.
  private wait(from: (module: string) => Exports | undefined): string | null {
    const { imports, ready, hosted, stopped } = this.signals;
    const m = this.m;
    let ran = 0;
    for (;;) {
      ran += m.run(MAX_TICKS, [imports, ready, hosted, stopped], () => true);
      m.settle();
      if (m.signalNumber(stopped) === 1) {
        const t = Number(m.reg('vm.trapped'));
        return WHY[t] ?? `trap ${t}`;
      }
      if (m.signalNumber(ready) === 1) return null;
      if (m.signalNumber(imports) === 1) {
        const why = this.link(from);
        this.order(why === null ? ORDER.linked : ORDER.undo);
        if (why !== null) return why;
      } else if (m.signalNumber(hosted) === 1) {
        this.order(ORDER.done);
      }
      if (ran >= MAX_TICKS) return 'no end';
    }
  }

  // Does an action: its results' bits, or the reason of its trap.
  act(exports: Exports, a: Action): bigint[] | string {
    const e = exports.get(hex(a.name));
    if (!e) return 'no such export';
    const m = this.m;
    if (a.get) return [m.memValue(m.memSlot('vm.globals'), e.at)];
    const stack = m.memSlot('vm.stack');
    const top = Number(m.reg('vm.top'));
    a.args.forEach((v, k) => m.setMemValue(stack, top + k, v.bits as bigint));
    m.setInput('entry', BigInt(e.at));
    this.order(ORDER.call);
    const why = this.wait(() => undefined);
    if (why !== null) return why;
    return Array.from({ length: this.of('type_results', this.of('func_type', e.at)) }, (_, k) => m.memValue(stack, top + k));
  }
}

const ORDER = { load: 1, linked: 2, call: 3, done: 4, undo: 5 }; // (machines/webassembly)
const VALUES: Record<number, string> = { 0x7f: 'i32', 0x7e: 'i64', 0x7d: 'f32', 0x7c: 'f64' };
const FUNCTIONS: [name: string, params: string][] = [
  ['print', ''], ['print_i32', 'i32'], ['print_i64', 'i64'], ['print_f32', 'f32'], ['print_f64', 'f64'], ['print_i32_f32', 'i32 f32'], ['print_f64_f64', 'f64 f64'],
];

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

const same = (want: Value, got: bigint): boolean => {
  if (want.bits === 'any') return got !== 0n;
  if (want.bits !== 'nan') return want.bits === got;
  return want.type === 'f32' ? got === 0x7fc00000n || got === 0xffc00000n : got === 0x7ff8000000000000n || got === 0xfff8000000000000n;
};
const shown = (r: bigint[] | string): string => (typeof r === 'string' ? `trap: ${r}` : `[${r.map((x) => `0x${x.toString(16)}`).join(', ')}]`);

export async function runScript(design: Design, unit: string, source: string): Promise<ItemResult> {
  const item: ItemResult = { id: unit, passed: 0, total: 0, failures: [] };
  const judge = (line: number, problem: string | null): void => {
    item.total++;
    if (problem === null) item.passed++;
    else if (item.failures.length < 5) item.failures.push(`line ${line}: ${problem}`);
  };
  const store = new Store(design);
  // What the last module exports, and those with names; null: one that was not instantiated.
  let last: Exports | null = null;
  const named = new Map<string, Exports | null>();
  const registered = new Map<string, Exports>();
  const define = (line: number, bytes: Uint8Array, why: string | null): Exports | null => {
    const got = store.instantiate(bytes, (name) => registered.get(name));
    if (why === null) judge(line, typeof got === 'string' ? `the module was not instantiated: ${got}` : null);
    else judge(line, typeof got === 'string' && got.startsWith(why) ? null : `${typeof got === 'string' ? got : 'a module'}, not: ${why}`);
    return typeof got === 'string' ? null : got;
  };
  for (const c of await readScript(`${unit}.wast`, source)) {
    if (c.k === 'module') {
      last = define(c.line, c.bytes, null);
      if (c.id !== null) named.set(c.id, last);
    } else if (c.k === 'register') {
      const x = c.id === null ? last : named.get(c.id);
      if (x) registered.set(c.as, x);
    } else if (c.k === 'module-trap' || c.k === 'unlinkable') {
      define(c.line, c.bytes, c.why);
    } else if (c.k !== 'refused') {
      const on = c.action.module === null ? last : named.get(c.action.module);
      const got = on ? store.act(on, c.action) : 'no such module';
      if (c.k === 'trap') judge(c.line, typeof got === 'string' && c.why.startsWith(got) ? null : `${shown(got)}, not the trap: ${c.why}`);
      else if (c.k === 'action') judge(c.line, typeof got === 'string' ? shown(got) : null);
      else judge(c.line, typeof got !== 'string' && got.length === c.results.length && got.every((g, k) => same(c.results[k], g)) ? null : `${shown(got)}, not [${c.results.map((v) => (typeof v.bits === 'string' ? v.bits : `0x${v.bits.toString(16)}`)).join(', ')}]`);
    }
  }
  return item;
}

async function runSuite(env: CheckEnv, only?: readonly string[]): Promise<ItemResult[]> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'webassembly_bench');
  const items: ItemResult[] = [];
  for (const unit of unitsOfRun(UNITS, only)) items.push(await runScript(design, unit, new TextDecoder().decode(await env.fetch(url(unit)))));
  return items;
}

export const webassemblyTestsuite: Check = {
  id: 'webassembly-testsuite',
  machine: 'webassembly',
  async run(env, units) {
    return { check: 'webassembly-testsuite', unit: 'script', items: await runSuite(env, units) };
  },
};
