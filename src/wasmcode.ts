// The binary format of WebAssembly, as the WebAssembly tier (wasm.ts) and its paths (paths.ts) write it: a function's
// body, instruction by instruction, and a module's sections. A value of a Design of at most 32 bits is an i32 here, one
// of 33 to 64 bits an i64, and one of 65 to 128 bits a pair of i64s (low, then high).

import { WRITTEN_BLOCK } from './executor.ts';

export const T_I32 = 0x7f;
export const T_I64 = 0x7e;
export const T_F32 = 0x7d;
export const T_F64 = 0x7c;

function uleb(out: number[], v: number): void {
  do {
    let b = v & 0x7f;
    v = Math.floor(v / 128);
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
}

// (Numbers are faster than bigints.)
function sleb32(out: number[], n: number): void {
  for (;;) {
    const b = n & 0x7f;
    n >>= 7;
    if ((n === 0 && (b & 0x40) === 0) || (n === -1 && (b & 0x40) !== 0)) { out.push(b); return; }
    out.push(b | 0x80);
  }
}

function sleb(out: number[], v: bigint): void {
  if (v >= -0x80000000n && v < 0x80000000n) { sleb32(out, Number(v)); return; }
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
export function append(out: number[], from: ArrayLike<number>): void {
  for (let i = 0; i < from.length; i++) out.push(from[i]);
}

const encoder = new TextEncoder();
export function name(out: number[], s: string): void {
  const b = encoder.encode(s);
  uleb(out, b.length);
  append(out, b);
}

function section(out: ArrayLike<number>[], id: number, body: ArrayLike<number>[]): void {
  const head = [id];
  uleb(head, body.reduce((n, x) => n + x.length, 0));
  out.push(head, ...body);
}

export type Kind = 'i32' | 'i64' | 'pair';

// Why a Design has no module.
export class Unsupported extends Error {}

export function kindOf(w: number): Kind {
  if (w <= 32) return 'i32';
  if (w <= 64) return 'i64';
  if (w <= 128) return 'pair';
  throw new Unsupported(`a value of ${w} bits (the WebAssembly tier holds at most 128)`);
}

export const typesOf = (k: Kind): number[] => (k === 'i32' ? [T_I32] : k === 'i64' ? [T_I64] : [T_I64, T_I64]);
export const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;
export const s32 = (v: bigint): bigint => BigInt.asIntN(32, v);
export const s64 = (v: bigint): bigint => BigInt.asIntN(64, v);

// The body of one function, with its locals and the labels of the blocks it is inside.
export class Body {
  readonly code: number[] = [];
  readonly locals: number[] = []; // the types of the locals after the parameters
  readonly hints: { at: number; way: 0 | 1 }[] = []; // the way that the branch at a place in `code` nearly always goes
  private readonly params: number;
  private readonly taken: number[] = []; // the locals in use, in the order in which they were taken
  private readonly free = new Map<number, number[]>(); // by type
  private readonly labels: (object | null)[] = [];

  constructor(params: number) {
    this.params = params;
  }

  // A new local, which `release` may give to others later. An engine compiles a function in time and memory that grow with
  // its blocks times its locals, so what is written in one place after another shares them.
  local(t: number): number {
    const x = this.kept(t);
    this.taken.push(x);
    return x;
  }

  // A local for the whole function, which no `release` gives to others.
  kept(t: number): number {
    const free = this.free.get(t)?.pop();
    if (free !== undefined) return free;
    this.locals.push(t);
    return this.params + this.locals.length - 1;
  }

  // The locals taken since `mark` hold nothing that is read again: the next ones may be the same.
  mark(): number { return this.taken.length; }
  release(mark: number): void {
    for (const x of this.taken.splice(mark).reverse()) {
      const t = this.locals[x - this.params];
      if (!this.free.has(t)) this.free.set(t, []);
      this.free.get(t)!.push(x);
    }
  }

  // Locals for a value of a kind: one, or two for a pair (low, high).
  locs(k: Kind): number[] {
    return typesOf(k).map((t) => this.local(t));
  }

  // Takes back all that was written since `now` gave `then`.
  now(): { code: number; hints: number; labels: number; taken: number } { return { code: this.code.length, hints: this.hints.length, labels: this.labels.length, taken: this.taken.length }; }
  back(then: { code: number; hints: number; labels: number; taken: number }): void {
    this.code.length = then.code;
    this.hints.length = then.hints;
    this.labels.length = then.labels;
    this.release(then.taken);
  }

  op(...b: number[]): void { for (let i = 0; i < b.length; i++) this.code.push(b[i]); }
  i32(v: bigint | number): void { this.code.push(0x41); sleb32(this.code, typeof v === 'number' ? v | 0 : Number(s32(v))); }
  i64(v: bigint | number): void {
    this.code.push(0x42);
    if (typeof v === 'number' && v === (v | 0)) sleb32(this.code, v); else sleb(this.code, s64(BigInt(v)));
  }
  get(i: number): void { this.code.push(0x20); uleb(this.code, i); }
  set(i: number): void { this.code.push(0x21); uleb(this.code, i); }
  tee(i: number): void { this.code.push(0x22); uleb(this.code, i); }
  gget(i: number): void { this.code.push(0x23); uleb(this.code, i); }
  gset(i: number): void { this.code.push(0x24); uleb(this.code, i); }
  call(f: number): void { this.code.push(0x10); uleb(this.code, f); }
  callIndirect(type: number): void { this.code.push(0x11); uleb(this.code, type); uleb(this.code, 0); }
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
  // Tells the engine the way that the branch written next nearly always goes: 0, its condition is 0.
  hint(way: 0 | 1): void { this.hints.push({ at: this.code.length, way }); }
  brIf(label: object): void { this.code.push(0x0d); uleb(this.code, this.depth(label)); }
  brTable(targets: object[], otherwise: object): void {
    this.code.push(0x0e);
    uleb(this.code, targets.length);
    for (const t of targets) uleb(this.code, this.depth(t));
    uleb(this.code, this.depth(otherwise));
  }
}

export class Module {
  private readonly types: string[] = [];
  private readonly typeBytes: number[][] = [];
  private readonly imports: { mod: string; field: string; type: number }[] = [];
  private readonly funcs: { type: number; body: Body | null; exported: string | null; name: string }[] = [];
  private readonly importedGlobals: { mod: string; field: string; type: number }[] = [];
  readonly globals: { type: number; exported: string | null }[] = []; // those of its own, after the imported ones
  pages = 1;
  memoryFrom: [mod: string, field: string] | null = null; // the import that gives its memory (null: a memory of its own)
  tableFrom: [mod: string, field: string] | null = null; // the import that gives its table of functions
  table: string | null = null; // the name under which it exports a table of functions of its own (null: it has none)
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
    return this.importedGlobals.length + this.globals.length - 1;
  }

  importGlobal(mod: string, field: string, type: number): number {
    if (this.globals.length) throw new Error('imported globals come before the module\'s own');
    this.importedGlobals.push({ mod, field, type });
    return this.importedGlobals.length - 1;
  }

  // The name under which a global of the module's own is exported.
  exportedAs(global: number): string {
    return this.globals[global - this.importedGlobals.length].exported!;
  }

  bytes(): Uint8Array {
    // In parts, which are copied once, at the end.
    const out: ArrayLike<number>[] = [[0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]];
    const vec = (items: ArrayLike<number>[], count = items.length): ArrayLike<number>[] => {
      const b: number[] = [];
      uleb(b, count);
      return [b, ...items];
    };
    section(out, 1, vec(this.typeBytes));
    const imported = (mod: string, field: string, what: number[]): number[] => { const b: number[] = []; name(b, mod); name(b, field); append(b, what); return b; };
    const functionType = (type: number): number[] => { const b = [0x00]; uleb(b, type); return b; };
    section(out, 2, vec([
      ...this.imports.map((x) => imported(x.mod, x.field, functionType(x.type))),
      ...(this.memoryFrom ? [imported(...this.memoryFrom, [0x02, 0x00, 0x00])] : []),
      ...(this.tableFrom ? [imported(...this.tableFrom, [0x01, 0x70, 0x00, 0x00])] : []),
      ...this.importedGlobals.map((g) => imported(g.mod, g.field, [0x03, g.type, 0x01])),
    ]));
    section(out, 3, vec(this.funcs.map((f) => { const b: number[] = []; uleb(b, f.type); return b; })));
    if (this.table !== null) section(out, 4, vec([[0x70, 0x00, 0x01]]));
    const memory = [0x01];
    uleb(memory, this.pages);
    uleb(memory, this.pages);
    if (!this.memoryFrom) section(out, 5, vec([memory]));
    section(out, 6, vec(this.globals.map((g) => (g.type === T_I32 ? [T_I32, 0x01, 0x41, 0x00, 0x0b] : [T_I64, 0x01, 0x42, 0x00, 0x0b]))));
    const exports: number[][] = [];
    const exp = (n: string, kind: number, i: number): void => { const b: number[] = []; name(b, n); b.push(kind); uleb(b, i); exports.push(b); };
    if (!this.memoryFrom) exp('memory', 0x02, 0);
    if (this.table !== null) exp(this.table, 0x01, 0);
    this.funcs.forEach((f, i) => { if (f.exported) exp(f.exported, 0x00, this.imports.length + i); });
    this.globals.forEach((g, i) => { if (g.exported) exp(g.exported, 0x03, this.importedGlobals.length + i); });
    section(out, 7, vec(exports));
    const localsOf = (body: Body): number[] => {
      const b: number[] = [];
      const runs: [number, number][] = [];
      for (const t of body.locals) {
        if (runs.length && runs[runs.length - 1][1] === t) runs[runs.length - 1][0]++;
        else runs.push([1, t]);
      }
      uleb(b, runs.length);
      for (const [n, t] of runs) { uleb(b, n); b.push(t); }
      return b;
    };
    // The hints, in the section of WebAssembly's branch hinting, which an engine that does not know it leaves alone. A place
    // is counted from the first byte of the function's locals.
    const hinted = this.funcs.flatMap((f, i) => {
      const { hints } = f.body!;
      if (hints.length === 0) return [];
      const b: number[] = [];
      const before = localsOf(f.body!).length;
      uleb(b, this.imports.length + i);
      uleb(b, hints.length);
      for (const h of hints) { uleb(b, before + h.at); b.push(1, h.way); }
      return [b];
    });
    if (hinted.length > 0) {
      const head: number[] = [];
      name(head, 'metadata.code.branch_hint');
      section(out, 0, [head, ...vec(hinted)]);
    }
    section(out, 10, vec(this.funcs.flatMap((f) => {
      const { code } = f.body!;
      const b = localsOf(f.body!);
      const size: number[] = [];
      uleb(size, b.length + code.length + 1);
      return [size, b, code, [0x0b]];
    }), this.funcs.length));
    section(out, 11, vec(this.data.flatMap((s) => {
      const b = [0x00, 0x41];
      sleb(b, BigInt(s.offset));
      b.push(0x0b);
      uleb(b, s.bytes.length);
      return [b, s.bytes];
    }), this.data.length));
    // The name section: the names of the functions.
    const names: number[] = [];
    name(names, 'name');
    const fnNames = vec(this.funcs.map((f, i) => { const b: number[] = []; uleb(b, this.imports.length + i); name(b, f.name); return b; }));
    names.push(0x01);
    uleb(names, fnNames.reduce((n, x) => n + x.length, 0));
    section(out, 0, [names, ...fnNames]);
    const bytes = new Uint8Array(out.reduce((n, x) => n + x.length, 0));
    let at = 0;
    for (const x of out) { bytes.set(x, at); at += x.length; }
    return bytes;
  }
}

// The bytes in which the linear memory holds an element of w bits, the alignment of a load or store of so many bytes, and the
// opcodes that load and store them as a value of a kind.
export const bytesOf = (w: number): number => (w <= 8 ? 1 : w <= 16 ? 2 : w <= 32 ? 4 : 8);
export const alignOf = (b: number): number => (b === 1 ? 0 : b === 2 ? 1 : b === 4 ? 2 : 3);
export const LOAD: Record<string, number> = { '1i32': 0x2d, '2i32': 0x2f, '4i32': 0x28, '1i64': 0x31, '2i64': 0x33, '4i64': 0x35, '8i64': 0x29 };
export const STORE: Record<string, number> = { '1i32': 0x3a, '2i32': 0x3b, '4i32': 0x36, '1i64': 0x3c, '2i64': 0x3d, '4i64': 0x3e, '8i64': 0x37 };

// Gives the block (executor.ts, WRITTEN_BLOCK) of the element of `eb` bytes at the address that `address` pushes, from the
// memory's first byte on, the mark that the global holds. The marks of the memory's blocks start at `marks`.
export function markWritten(b: Body, address: () => void, eb: number, marks: number, mark: number): void {
  address();
  b.i32(Math.log2(WRITTEN_BLOCK) + alignOf(eb)); b.op(0x76);
  b.i32(2); b.op(0x74);
  b.gget(mark);
  b.mem(STORE['4i32'], 2, marks);
}
