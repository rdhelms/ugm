// Reruns the core test suite of the WebAssembly specification (https://github.com/WebAssembly/spec, test/core,
// Apache-2.0) at the tag of release 2.0 against machines/webassembly on the WebAssembly tier (the other tiers agree
// with it by the machine's tier agreement check, checks/tiers.ts). A script of the suite defines modules, calls their
// functions, and says what each call returns or why it traps (checks/wast.ts). The scripts are fetched at test time.
//
// Each module runs on a machine of its own, which this check, as the embedder, gives what the suite's host module
// "spectest" exports. The cases of a script are its modules, each of which is instantiated or traps as the script
// says, and its calls and reads of globals: every result has the bits that the script gives, or is a NaN where it
// asks for one, and every trap is for the script's reason. Not cases: modules that the script says are refused before
// they run (the description does not validate modules); and, since one machine holds one module, modules that import
// from another module of the script, with the calls of them and any later calls of the modules they import from. The
// vector instructions' scripts (test/core/simd) are not run. The unit of the result is the script: it passes when all
// of its cases pass.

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

// The traps' reasons as the suite words them, by the description's numbers.
const WHY: Record<number, string> = {
  1: 'unreachable', 2: 'integer divide by zero', 3: 'integer overflow', 4: 'invalid conversion to integer',
  5: 'out of bounds memory access', 6: 'out of bounds table access', 7: 'undefined element', 8: 'uninitialized element',
  9: 'indirect call type mismatch', 10: 'call stack exhausted',
};
const MAX_TICKS = 20_000_000;

// The module imports from another module than the suite's host module.
class Unlinked extends Error {
  readonly from: string[];
  constructor(from: string[]) {
    super('imports from another module');
    this.from = from;
  }
}

// A module on a machine of its own.
export class Instance {
  readonly m: Executor;
  readonly why: string | null; // why its start trapped, if it did
  private readonly exports = new Map<string, { kind: number; index: number }>();
  private readonly signals: { imports: number; ready: number; hosted: number; stopped: number };

  constructor(design: Design, bytes: Uint8Array) {
    const m = (this.m = wasm(design));
    this.signals = { imports: m.signalSlot('vm.imports'), ready: m.signalSlot('vm.ready'), hosted: m.signalSlot('vm.hosted'), stopped: m.signalSlot('vm.stopped') };
    m.writeMemory(m.memSlot('vm.module'), Uint32Array.from(bytes));
    m.setInput('length', BigInt(bytes.length));
    m.setInput('linked', 1n);
    this.why = this.wait(() => this.link(bytes));
    for (let k = 0; k < Number(m.reg('vm.export_n')); k++) {
      this.exports.set(hex(this.name(bytes, this.of('export_at', k)).bytes), { kind: this.of('export_kind', k), index: this.of('export_index', k) });
    }
  }

  of(mem: string, k: number): number { return Number(this.m.memValue(this.m.memSlot(`vm.${mem}`), k)); }

  private name(bytes: Uint8Array, at: number): { bytes: Uint8Array; end: number } {
    let n = 0;
    for (let s = 0; ; s += 7) {
      const b = bytes[at++];
      n += (b & 0x7f) << s;
      if (b < 128) break;
    }
    return { bytes: bytes.subarray(at, at + n), end: at + n };
  }

  // What the host module "spectest" exports: functions that do nothing here, four globals, a table and a memory.
  private link(bytes: Uint8Array): void {
    const globals: Record<string, bigint> = { global_i32: 666n, global_i64: 666n, global_f32: 0x4426a666n, global_f64: 0x4084d4cccccccccdn };
    const others: string[] = [];
    for (let k = 0; k < Number(this.m.reg('vm.import_n')); k++) {
      const from = this.name(bytes, this.of('import_at', k));
      const what = new TextDecoder().decode(this.name(bytes, from.end).bytes);
      const module = new TextDecoder().decode(from.bytes);
      const set = (mem: string, v: bigint): void => this.m.setMemValue(this.m.memSlot(`vm.${mem}`), this.of('import_index', k), v);
      if (module !== 'spectest') others.push(module);
      else if (this.of('import_kind', k) === 3) set('globals', globals[what]);
      else if (this.of('import_kind', k) === 1) {
        set('table_size', 10n);
        set('table_max', 20n);
      } else if (this.of('import_kind', k) === 2) {
        this.m.setReg('vm.pages', 1n);
        this.m.setReg('vm.page_max', 2n);
      }
    }
    if (others.length > 0) throw new Unlinked(others);
  }

  // Runs until the machine is ready or has trapped; the reason of a trap.
  private wait(link: () => void): string | null {
    const { imports, ready, hosted, stopped } = this.signals;
    const m = this.m;
    let linked = false;
    let ran = 0;
    for (;;) {
      const watch = linked ? [ready, hosted, stopped] : [imports, ready, hosted, stopped];
      ran += m.run(MAX_TICKS, watch, () => {
        if (!linked && m.signalNumber(imports) === 1) {
          link();
          linked = true;
          return true;
        }
        return true;
      });
      m.settle();
      if (m.signalNumber(stopped) === 1) {
        const t = Number(m.reg('vm.trapped'));
        return WHY[t] ?? `trap ${t}`;
      }
      if (m.signalNumber(ready) === 1) return null;
      m.setInput('done', BigInt(m.signalNumber(hosted)));
      m.step();
      m.setInput('done', 0n);
      if (ran >= MAX_TICKS) return 'no end';
    }
  }

  // Does an action: its results' bits, or the reason of its trap.
  act(a: Action): bigint[] | string {
    const e = this.exports.get(hex(a.name));
    if (!e) return 'no such export';
    const m = this.m;
    if (a.get) return [m.memValue(m.memSlot('vm.globals'), e.index)];
    const stack = m.memSlot('vm.stack');
    a.args.forEach((v, k) => m.setMemValue(stack, k, v.bits as bigint));
    m.setInput('entry', BigInt(e.index));
    m.setInput('call', 1n);
    m.step();
    m.setInput('call', 0n);
    const why = this.wait(() => {});
    if (why !== null) return why;
    return Array.from({ length: this.of('type_results', this.of('func_type', e.index)) }, (_, k) => m.memValue(stack, k));
  }
}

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
  // The last module defined, and those with names; null: one that is not a case.
  let last: Instance | null = null;
  const named = new Map<string, Instance | null>();
  const registered = new Map<string, Instance | null>();
  const changed = new Set<Instance | null>(); // by modules that import from them
  const define = (line: number, bytes: Uint8Array, why: string | null): Instance | null => {
    try {
      const i = new Instance(design, bytes);
      judge(line, why === null ? (i.why === null ? null : `the module's start trapped: ${i.why}`) : i.why !== null && i.why.startsWith(why) ? null : `${i.why ?? 'no trap'}, not: ${why}`);
      return i;
    } catch (e) {
      if (!(e instanceof Unlinked)) throw e;
      for (const name of e.from) changed.add(registered.get(name) ?? null);
      return null;
    }
  };
  for (const c of await readScript(`${unit}.wast`, source)) {
    if (c.k === 'module') {
      last = define(c.line, c.bytes, null);
      if (c.id !== null) named.set(c.id, last);
    } else if (c.k === 'register') {
      registered.set(c.as, c.id === null ? last : named.get(c.id) ?? null);
    } else if (c.k === 'module-trap') {
      define(c.line, c.bytes, c.why);
    } else if (c.k === 'action' || c.k === 'return' || c.k === 'trap') {
      const on = c.action.module === null ? last : named.get(c.action.module) ?? null;
      if (on === null || changed.has(on)) continue;
      const got = on.act(c.action);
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
