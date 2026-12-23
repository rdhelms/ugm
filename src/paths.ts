// Paths: code that the WebAssembly tier (wasm.ts) makes while a machine runs, for the program that the machine runs.
//
// The machine is a description of a processor, or of any other machine that carries out a program held in its memory:
// a loop of its tick runs one step of the program after another, and most of what a step does, such as finding which
// instruction the next bytes are, it does again in the same way each time that the program comes to the same place. The
// description says which values tell the places of the program apart ("same_path", syntax.ts). When steps of the loop
// have started often at one place, the tier records what the next steps do from there: a Recorder interprets them,
// without changing the machine, both with the values that the machine has and with expressions over the state that the
// first step starts from. A branch whose condition those expressions leave open is taken the way the values say, and
// becomes a test. The record, a path, is then compiled into a function that makes the tests and computes the state
// after the steps. The function stops where a test fails, with the state as it is at the start of the step that the
// test belongs to, and the loop goes on from there as always. So a path never changes what a machine does: it only
// does it with less work, and it stays right when the program in memory is changed, because the bytes of the program
// that it was made for are among its tests.
//
// None of this knows what the described machine is.

import type * as I from './ir.ts';
import { forChildren, fnWidth } from './analysis.ts';
import { expressions } from './optimize.ts';
import { Body, LOAD, Module, STORE, T_I32, T_I64, alignOf, bytesOf, kindOf, typesOf, type Kind } from './wasmcode.ts';

// ----- values and nodes --------------------------------------------------------------------------------------------

// A value of a width: a number for at most 32 bits, a bigint for more.
type Val = number | bigint;

const wide = (w: number): boolean => w > 32;
const MASKS_N = Array.from({ length: 33 }, (_, w) => 2 ** w - 1);
const MASKS_B = Array.from({ length: 65 }, (_, w) => (1n << BigInt(w)) - 1n);
const maskN = (w: number): number => MASKS_N[w < 32 ? w : 32];
const maskB = (w: number): bigint => (w <= 64 ? MASKS_B[w] : (1n << BigInt(w)) - 1n);
const maskV = (w: number): Val => (wide(w) ? maskB(w) : MASKS_N[w]);
const toVal = (v: bigint, w: number): Val => (wide(w) ? v : Number(v));
const big = (v: Val): bigint => (typeof v === 'bigint' ? v : BigInt(v));
const isZero = (v: Val): boolean => v === 0 || v === 0n;
// The value v of any width as one of width w: its low w bits.
const fit = (v: Val, w: number): Val => (wide(w) ? big(v) & maskB(w) : typeof v === 'number' ? (w >= 32 ? v : v & maskN(w)) : Number(v & maskB(w)));
const andV = (a: Val, b: Val): Val => (typeof a === 'number' ? (a & (b as number)) >>> 0 : a & (b as bigint));
const orV = (a: Val, b: Val): Val => (typeof a === 'number' ? (a | (b as number)) >>> 0 : a | (b as bigint));
const xorV = (a: Val, b: Val): Val => (typeof a === 'number' ? (a ^ (b as number)) >>> 0 : a ^ (b as bigint));
const shrV = (v: Val, n: number): Val => (typeof v === 'number' ? (n >= 32 ? 0 : v >>> n) : v >> BigInt(n));
// The least number of the form 2^n - 1 that is no less than v.
const below = (v: Val): Val => (typeof v === 'number' ? (v === 0 ? 0 : v >= 0x80000000 ? 0xffffffff : 2 ** (32 - Math.clz32(v)) - 1) : v === 0n ? 0n : (1n << BigInt(v.toString(2).length)) - 1n);

type Op = 'const' | 'reg' | 'sig' | 'cell' | 'step' | 'load' | 'table' | 'fn' | 'slice' | 'zext' | 'sext' | 'mux' | I.BinOp;
const OPS: Op[] = ['const', 'reg', 'sig', 'cell', 'step', 'load', 'table', 'fn', 'slice', 'zext', 'sext', 'mux', 'add', 'sub', 'mul', 'divu', 'remu', 'and', 'or', 'xor', 'shl', 'shr', 'sar', 'eq', 'ne', 'ltu', 'leu', 'lts', 'les'];
const OP = Object.fromEntries(OPS.map((o, i) => [o, i])) as Record<Op, number>;

// An expression over the state at the start of a path.
type Node = {
  id: number; // 0: a constant, which is not shared
  op: Op;
  w: number;
  v: Val; // its value as the path was recorded
  can: Val; // the bits that may be 1, whatever the state
  a: Node | null;
  b: Node | null;
  c: Node | null;
  // reg, sig: the slot; cell: the memory (and `at` the element); load: the memory (and `bytes` how many of its elements,
  // each of 8 bits, from element a, the first the lowest); table: the table; fn: the fn; slice: the lowest bit.
  n: number;
  at: number;
  bytes: number;
  args: Node[] | null; // fn: its arguments
};

const isC = (x: Node): boolean => x.op === 'const';

// Why a path ends where it does.
class Stop extends Error {}

// What a path does, in order. A test belongs to step `step` of the path, whose own writes come after all its tests.
type Act =
  | { k: 'load'; node: Node }
  | { k: 'test'; cond: Node; holds: boolean; step: number }
  | { k: 'store'; mem: number; at: Node; value: Node; bytes: number };

// The state that differs from the state at the start of the path: the registers (by slot) and the elements of
// memories (by CELLS * (memory + 1) + element) with their nodes.
type State = Map<number, Node>;
const CELLS = 64; // a memory of at most so many elements is held element by element

// The steps of a path, what they do, and what they write of that state: all writes in order, and how many of them come
// before each step and, last, before the path's end.
export type Path = { steps: number; acts: Act[]; writes: [slot: number, value: Node][]; before: number[] };

// A loop with "same_path".
export type PathLoop = {
  loop: I.Stmt & { k: 'for' };
  locals: number[]; // the widths of the locals of the routine that it is in
  keys: I.Expr[]; // samePath
  ends: I.Expr[]; // conditions that are 0 when a path is entered, since the loop ends at a step where one is 1
  inKey: number; // how many of the first keys are the 64 bits by which a place is found
  places: number; // the address of its table of places
};

// What paths need of the tier.
export type PathHost = {
  design: I.Design; // the Design that the module was made from
  memAt: number[]; // the address of each memory
  tabAt: number[]; // the address of each table
  fnAt: (number | null)[]; // the address of the table of each tabled fn
  regAt: number[]; // the address of each register
  sigs: (string[] | bigint)[]; // the names of each signal's globals, or its constant value
  regClass: bigint[]; // the bits of `changed` that a write of each register sets
  memClass: bigint[]; // the same for each memory
  loops: PathLoop[];
  next: number; // the address of the table that gives, for each path, the next path of its place
  bytes: Bytes; // what recorders have found where the program is
};

// The elements of memories that paths have been made for as parts of the program, with the values that they had. One
// that a recorder finds with another value than an earlier one did is from then on not taken for the program: a program
// that writes parts of itself mostly writes the same few, such as the constants of its instructions.
export class Bytes {
  private readonly seen = new Map<number, Val>();
  private readonly changing = new Set<number>();
  private static key(mem: number, index: number): number { return mem * 2 ** 32 + index; }
  // Whether the element is one that changes, now that it holds v.
  found(mem: number, index: number, v: Val): boolean {
    const k = Bytes.key(mem, index);
    if (this.changing.has(k)) return true;
    const was = this.seen.get(k);
    if (was === undefined) this.seen.set(k, v);
    else if (was !== v) { this.changing.add(k); return true; }
    return false;
  }
  changes(mem: number, index: number): boolean { return this.changing.has(Bytes.key(mem, index)); }
}

export const PLACES = 1 << 15; // the entries of a loop's table of places, a power of 2
export const PLACE_BYTES = 16;
export const MOST_PATHS = 1 << 13; // the most paths of one machine, about 80 MB of WebAssembly

const MOST_STEPS = 40; // the most steps of a path
const MOST_ACTS = 260; // the most acts, after which a path ends with the step that it is in
const MOST_NODES = 60000;

// Whether evaluating an expression can do more than compute on values that are at hand: a memory's read, or a call.
const heavyOf = new WeakMap<I.Expr, boolean>();
function heavy(e: I.Expr): boolean {
  let h = heavyOf.get(e);
  if (h === undefined) {
    h = e.k === 'mem' || e.k === 'call' || e.k === 'mux';
    forChildren(e, (x) => { h ||= heavy(x); });
    heavyOf.set(e, h);
  }
  return h;
}

// ----- the arithmetic of the reference interpreter, on Vals ----------------------------------------------------------

const signedN = (v: number, w: number): number => (w >= 32 ? v | 0 : (v << (32 - w)) >> (32 - w));

function binaryVal(op: I.BinOp, a: Val, b: Val, ow: number, w: number): Val {
  if (typeof a === 'number' && !wide(w)) {
    if (typeof b === 'number') {
      const m = maskN(w);
      switch (op) {
        case 'add': return ((a + b) & m) >>> 0;
        case 'sub': return ((a - b) & m) >>> 0;
        case 'mul': return (Math.imul(a, b) & m) >>> 0;
        case 'divu': return b === 0 ? m : Math.floor(a / b);
        case 'remu': return b === 0 ? a : a % b;
        case 'and': return (a & b) >>> 0;
        case 'or': return (a | b) >>> 0;
        case 'xor': return (a ^ b) >>> 0;
        case 'shl': return b >= ow ? 0 : ((a << b) & m) >>> 0;
        case 'shr': return b >= ow ? 0 : a >>> b;
        case 'sar': return ((signedN(a, ow) >> Math.min(b, 31)) & m) >>> 0;
        case 'eq': return a === b ? 1 : 0;
        case 'ne': return a !== b ? 1 : 0;
        case 'ltu': return a < b ? 1 : 0;
        case 'leu': return a <= b ? 1 : 0;
        case 'lts': return signedN(a, ow) < signedN(b, ow) ? 1 : 0;
        case 'les': return signedN(a, ow) <= signedN(b, ow) ? 1 : 0;
      }
    }
  }
  const x = big(a);
  const y = big(b);
  const m = maskB(w);
  const bw = BigInt(ow);
  const s = (v: bigint): bigint => BigInt.asIntN(ow, v);
  let r: bigint;
  switch (op) {
    case 'add': r = (x + y) & m; break;
    case 'sub': r = (x - y) & m; break;
    case 'mul': r = (x * y) & m; break;
    case 'divu': r = y === 0n ? m : x / y; break;
    case 'remu': r = y === 0n ? x : x % y; break;
    case 'and': r = x & y; break;
    case 'or': r = x | y; break;
    case 'xor': r = x ^ y; break;
    case 'shl': r = y >= bw ? 0n : (x << y) & m; break;
    case 'shr': r = y >= bw ? 0n : x >> y; break;
    case 'sar': r = (s(x) >> (y >= bw ? bw : y)) & m; break;
    case 'eq': r = x === y ? 1n : 0n; break;
    case 'ne': r = x !== y ? 1n : 0n; break;
    case 'ltu': r = x < y ? 1n : 0n; break;
    case 'leu': r = x <= y ? 1n : 0n; break;
    case 'lts': r = s(x) < s(y) ? 1n : 0n; break;
    case 'les': r = s(x) <= s(y) ? 1n : 0n; break;
  }
  return toVal(r, w);
}

// The arm that a match runs for a value of its subject. For a subject of at most 12 bits, found once for each value.
const armsOf = new WeakMap<I.Stmt, Int32Array>();
function armOf(s: I.Stmt & { k: 'match' }, v: Val): { body: I.Stmt[] } | undefined {
  const find = (): number => { const x = big(v); return s.arms.findIndex((a) => a.patterns.some((p) => (x & p.care) === p.value)); };
  if (s.subject.w > 12) return s.arms[find()];
  let known = armsOf.get(s); // (one more than the arm's place, so that 0 is not yet known; -1: none)
  if (!known) armsOf.set(s, known = new Int32Array(1 << s.subject.w));
  const i = known[Number(v)] ||= find() + 1 || -1;
  return s.arms[i - 1];
}

const memos = new WeakMap<I.Routine, Map<string, Node> | null>();

// The nodes of constants that expressions name, and those of small numbers.
const named = new WeakMap<I.Expr, Node>();
const SMALL = 256;
const small: (Node | undefined)[] = new Array(65 * SMALL).fill(undefined);

// ----- recording ---------------------------------------------------------------------------------------------------

// Where a recorder reads the machine's state, which it never writes.
export type Source = {
  reg: (slot: number) => bigint;
  mem: (slot: number, index: number) => number | bigint;
  sig: (slot: number) => bigint;
};

// A local that holds null holds 0; one that holds undefined is not known.
type Frame = { locals: (Node | null | undefined)[]; widths: number[]; result: Node | null };
type Write = { mem: number; at: Node; value: Node };

export class Recorder {
  private readonly d: I.Design;
  private readonly host: PathHost;
  private readonly from: Source;
  private readonly shared = new Map<number, Node[]>();
  private nodes = 1;
  private readonly known = new Map<Node, Val>(); // what the tests so far have shown
  private readonly state: State = new Map();
  private readonly written: Path['writes'] = []; // every write of the state
  private writes: Write[] = []; // the step's writes of memories that are not held element by element
  private readonly version: number[]; // how many of the path's acts so far store into each memory
  private readonly stored: Map<number, Val>[]; // the elements that they stored, as recorded
  private acts: Act[] = [];
  private step = 0;

  constructor(host: PathHost, from: Source) {
    this.host = host;
    this.d = host.design;
    this.from = from;
    this.version = this.d.mems.map(() => 0);
    this.stored = this.d.mems.map(() => new Map());
  }

  // The path from the start of step k of a loop, or null when it has no step.
  record(l: PathLoop, k: number): Path | null {
    const before = [0];
    let acts = 0;
    let steps = 0;
    try {
      const at: Frame = { locals: [], widths: l.locals, result: null };
      l.keys.forEach((e, i) => {
        const x = this.expr(e, at);
        if (isC(x)) return;
        // The places' own test is made before the path is entered.
        if (i < l.inKey) this.learn(x, x.v); else this.value(x);
      });
      while (steps < MOST_STEPS && this.acts.length < MOST_ACTS && this.nodes < MOST_NODES && BigInt(k + steps) < l.loop.to) {
        this.step = steps;
        const f: Frame = { locals: new Array(l.locals.length).fill(undefined), widths: l.locals, result: null };
        const w = l.locals[l.loop.local];
        f.locals[l.loop.local] = this.bin('add', this.node('step', w, toVal(BigInt(k), w), maskV(w), null, null, null, 0), this.constant(w, steps));
        if (steps === 0) l.ends.forEach((e) => this.learn(this.expr(e, f), 0));
        if (l.loop.until && this.truth(this.expr(l.loop.until, f))) break;
        if (this.block(l.loop.body, f)) break;
        this.commit();
        steps++;
        before.push(this.written.length);
        acts = this.acts.length;
      }
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
    }
    if (steps === 0) return null;
    return { steps, acts: this.acts.slice(0, acts), writes: this.written, before };
  }

  // ----- nodes -----

  private constant(w: number, v: Val | bigint): Node {
    const x = fit(v, w);
    const k = x < SMALL && w <= 64 ? w * SMALL + Number(x) : -1;
    if (k >= 0 && small[k]) return small[k];
    const node: Node = { id: 0, op: 'const', w, v: x, can: x, a: null, b: null, c: null, n: 0, at: 0, bytes: 0, args: null };
    if (k >= 0) small[k] = node;
    return node;
  }

  private node(op: Op, w: number, v: Val, can: Val, a: Node | null, b: Node | null, c: Node | null, n: number, at = 0, bytes = 0, args: Node[] | null = null): Node {
    if (w > 64) throw new Stop('a computed value of more than 64 bits');
    // A key that few nodes share, and then a comparison of all that tells two nodes apart.
    let h = OP[op] * 31 + w;
    for (const x of [a, b, c]) h = (Math.imul(h, 0x01000193) ^ (x === null ? 7 : x.id !== 0 ? x.id : 0x40000 + Number(typeof x.v === 'bigint' ? x.v & 0xffffffn : x.v & 0xffffff))) | 0;
    h = (Math.imul(h, 0x01000193) ^ (n * 65 + at)) | 0;
    if (args) for (const x of args) h = (Math.imul(h, 0x01000193) ^ x.id) | 0;
    const list = this.shared.get(h);
    const same = (x: Node | null, y: Node | null): boolean => x === y || (x !== null && y !== null && x.id === 0 && y.id === 0 && x.w === y.w && x.v === y.v);
    if (list) {
      for (const x of list) {
        if (x.op === op && x.w === w && x.n === n && x.at === at && x.bytes === bytes && same(x.a, a) && same(x.b, b) && same(x.c, c)
          && (args === null || args.every((y, i) => same(x.args![i], y)))) return this.now(x);
      }
    }
    const x: Node = { id: this.nodes++, op, w, v, can, a, b, c, n, at, bytes, args };
    if (list) list.push(x); else this.shared.set(h, [x]);
    return x;
  }

  // A node, or the constant that a test has shown it to be.
  private now(x: Node): Node {
    if (x.id === 0) return x;
    const v = this.known.get(x);
    return v === undefined ? x : this.constant(x.w, v);
  }

  private zext(a: Node, w: number): Node {
    if (w === a.w) return a;
    if (isC(a)) return this.constant(w, a.v);
    if (a.op === 'zext') return this.zext(a.a!, w);
    return this.node('zext', w, fit(a.v, w), fit(a.can, w), a, null, null, 0);
  }

  private sext(a: Node, w: number): Node {
    if (w === a.w) return a;
    const v = toVal(BigInt.asUintN(w, BigInt.asIntN(a.w, big(a.v))), w);
    if (isC(a)) return this.constant(w, v);
    if (isZero(shrV(a.can, a.w - 1))) return this.zext(a, w);
    return this.node('sext', w, v, maskV(w), a, null, null, 0);
  }

  // Bits lo .. lo + w - 1 of a.
  private slice(a: Node, lo: number, w: number): Node {
    if (lo === 0 && w === a.w) return a;
    const v = fit(shrV(a.v, lo), w);
    if (isC(a)) return this.constant(w, v);
    const can = fit(shrV(a.can, lo), w);
    if (isZero(can)) return this.constant(w, 0);
    switch (a.op) {
      case 'zext':
        return lo + w <= a.a!.w ? this.slice(a.a!, lo, w) : this.zext(this.slice(a.a!, lo, a.a!.w - lo), w);
      case 'slice': return this.slice(a.a!, a.n + lo, w);
      case 'sext': if (lo + w <= a.a!.w) return this.slice(a.a!, lo, w); break;
      case 'shl':
        if (isC(a.b!)) {
          const n = Number(a.b!.v);
          if (lo >= n) return this.slice(a.a!, lo - n, w);
        }
        break;
      case 'shr':
        if (isC(a.b!)) {
          const n = Number(a.b!.v);
          if (lo + n + w <= a.w) return this.slice(a.a!, lo + n, w);
        }
        break;
      case 'add': case 'sub': case 'mul':
        if (lo === 0) return this.bin(a.op, this.slice(a.a!, 0, w), this.slice(a.b!, 0, w));
        break;
      case 'and': case 'or': case 'xor': {
        const x = this.slice(a.a!, lo, w);
        const y = this.slice(a.b!, lo, w);
        if (isC(x) || isC(y) || (x.op !== 'slice' && y.op !== 'slice') || w === 1) return this.bin(a.op, x, y);
        break;
      }
      case 'mux': {
        const x = this.slice(a.b!, lo, w);
        const y = this.slice(a.c!, lo, w);
        if (isC(x) || isC(y) || this.same(x, y)) return this.mux(a.a!, x, y);
        break;
      }
      case 'load':
        // Whole elements of a load of several.
        if (lo % 8 === 0 && w % 8 === 0 && a.bytes > 1 && a.at === this.version[a.n]) return this.load(a.n, this.bin('add', a.a!, this.constant(a.a!.w, lo / 8)), w / 8, v);
        break;
    }
    return this.node('slice', w, v, can, a, null, null, lo);
  }

  private same(x: Node, y: Node): boolean {
    return x === y || (isC(x) && isC(y) && x.w === y.w && x.v === y.v);
  }

  private not(a: Node): Node {
    return this.bin('xor', a, this.constant(a.w, maskV(a.w)));
  }

  private mux(c: Node, t: Node, f: Node): Node {
    if (isC(c)) return isZero(c.v) ? f : t;
    if (this.same(t, f)) return t;
    const w = t.w;
    if (w === 1) {
      if (isC(t) && isC(f)) return isZero(t.v) ? this.not(c) : c;
      if (isC(t)) return isZero(t.v) ? this.bin('and', this.not(c), f) : this.bin('or', c, f);
      if (isC(f)) return isZero(f.v) ? this.bin('and', c, t) : this.bin('or', this.not(c), t);
    }
    // One bit of a value set to c: (x | K) when c, (x & ~K) when not.
    if (w > 1 && f.op === 'and' && isC(f.b!)) {
      const bit = xorV(f.b!.v, maskV(w));
      const n = big(bit).toString(2).length - 1;
      const x = t.op === 'or' && isC(t.b!) && t.b!.v === bit ? t.a! : null;
      if (x && this.same(x, f.a!) && big(bit) === 1n << BigInt(n)) return this.bin('or', f, this.bin('shl', this.zext(c, w), this.constant(8, n)));
    }
    return this.node('mux', w, isZero(c.v) ? f.v : t.v, orV(t.can, f.can), c, t, f, 0);
  }

  // cat: `hi` above `lo`.
  private cat(hi: Node, lo: Node): Node {
    const w = hi.w + lo.w;
    if (isC(hi) && isC(lo)) return this.constant(w, (big(hi.v) << BigInt(lo.w)) | big(lo.v));
    if (w > 64) throw new Stop('a computed value of more than 64 bits');
    // Two neighbouring parts of one value.
    if (hi.op === 'slice' && lo.op === 'slice' && hi.a === lo.a && hi.n === lo.n + lo.w) return this.slice(hi.a!, lo.n, w);
    if (isC(hi) && isZero(hi.v)) return this.zext(lo, w);
    const h = this.bin('shl', this.zext(hi, w), this.constant(8, lo.w));
    return this.bin('or', h, this.zext(lo, w));
  }

  private bin(op: I.BinOp, l: Node, r: Node): Node {
    const ow = l.w;
    const w = op === 'eq' || op === 'ne' || op === 'ltu' || op === 'leu' || op === 'lts' || op === 'les' ? 1 : ow;
    if (ow > 64 && !(isC(l) && isC(r))) throw new Stop('a computed value of more than 64 bits');
    if (isC(l) && isC(r)) return this.constant(w, binaryVal(op, l.v, r.v, ow, w));
    const zero = (): Node => this.constant(w, 0);
    let a = l;
    let b = r;
    const swaps = op === 'add' || op === 'mul' || op === 'and' || op === 'or' || op === 'xor' || op === 'eq' || op === 'ne';
    if (swaps && (isC(a) || (!isC(b) && a.id > b.id))) [a, b] = [b, a];
    const kb = isC(b);
    const all = maskV(ow);
    switch (op) {
      case 'sub':
        if (kb) return this.bin('add', a, this.constant(ow, -big(b.v) & maskB(ow)));
        if (a === b) return zero();
        // (x + k) - y as (x - y) + k
        if (a.op === 'add' && isC(a.b!)) return this.bin('add', this.bin('sub', a.a!, b), a.b!);
        break;
      case 'add':
        if (kb && isZero(b.v)) return a;
        if (kb && a.op === 'add' && isC(a.b!)) return this.bin('add', a.a!, this.bin('add', a.b!, b));
        // (x + k) + y as (x + y) + k
        if (!kb && a.op === 'add' && isC(a.b!)) return this.bin('add', this.bin('add', a.a!, b), a.b!);
        if (!kb && b.op === 'add' && isC(b.b!)) return this.bin('add', this.bin('add', a, b.a!), b.b!);
        break;
      case 'mul':
        if (kb && isZero(b.v)) return zero();
        if (kb && big(b.v) === 1n) return a;
        break;
      case 'and':
        if (a === b) return a;
        if (isZero(andV(a.can, b.can))) return zero();
        if (kb) {
          if (andV(a.can, b.v) === a.can) return a;
          if (a.op === 'and' && isC(a.b!)) return this.bin('and', a.a!, this.bin('and', a.b!, b));
          // One operand of an or that the constant leaves nothing of.
          if (a.op === 'or') {
            if (isZero(andV(a.a!.can, b.v))) return this.bin('and', a.b!, b);
            if (isZero(andV(a.b!.can, b.v))) return this.bin('and', a.a!, b);
          }
        }
        break;
      case 'or': {
        if (a === b || (kb && isZero(b.v))) return a;
        if (kb && b.v === all) return b;
        if (kb && a.op === 'or' && isC(a.b!)) return this.bin('or', a.a!, this.bin('or', a.b!, b));
        const joined = this.joined(a, b) ?? this.joined(b, a);
        if (joined) return joined;
        break;
      }
      case 'xor':
        if (a === b) return zero();
        if (kb && isZero(b.v)) return a;
        if (kb && a.op === 'xor' && isC(a.b!)) return this.bin('xor', a.a!, this.bin('xor', a.b!, b));
        if (kb && w === 1) {
          // The negation of a comparison.
          const x = a.a;
          const y = a.b;
          switch (a.op) {
            case 'eq': return this.bin('ne', x!, y!);
            case 'ne': return this.bin('eq', x!, y!);
            case 'ltu': return this.bin('leu', y!, x!);
            case 'leu': return this.bin('ltu', y!, x!);
            case 'lts': return this.bin('les', y!, x!);
            case 'les': return this.bin('lts', y!, x!);
          }
        }
        break;
      case 'shl': case 'shr': case 'sar':
        if (kb) {
          const n = big(b.v);
          if (n === 0n) return a;
          if (op === 'sar') {
            if (isZero(shrV(a.can, ow - 1))) return this.bin('shr', a, b);
            if (n >= BigInt(ow)) return this.bin('sar', a, this.constant(8, ow - 1));
            break;
          }
          if (n >= BigInt(ow)) return zero();
          if (op === 'shr') return this.zext(this.slice(a, Number(n), ow - Number(n)), ow);
          if (a.op === 'shl' && isC(a.b!)) return this.bin('shl', a.a!, this.constant(16, big(a.b!.v) + n));
          const can = fit(big(a.can) << n, ow);
          if (isZero(can)) return zero();
          return this.node('shl', ow, binaryVal('shl', a.v, b.v, ow, ow), can, a, this.constant(8, n), null, 0);
        }
        break;
      case 'eq': case 'ne': {
        const eq = op === 'eq';
        const truth = (t: boolean): Node => this.constant(1, t === eq ? 1 : 0);
        if (a === b) return truth(true);
        if (kb) {
          if (!isZero(andV(b.v, xorV(a.can, all)))) return truth(false);
          if (ow === 1) return isZero(b.v) === eq ? this.not(a) : a;
          if (a.op === 'zext') return this.bin(op, a.a!, this.constant(a.a!.w, b.v));
          if (a.op === 'add' && isC(a.b!)) return this.bin(op, a.a!, this.bin('sub', b, a.b!));
          if (a.op === 'xor' && isC(a.b!)) return this.bin(op, a.a!, this.bin('xor', b, a.b!));
          if (a.op === 'mux' && isC(a.b!) && isC(a.c!)) {
            const [t, f] = [a.b!.v === b.v, a.c!.v === b.v];
            if (t === f) return truth(t);
            return t === eq ? a.a! : this.not(a.a!);
          }
        }
        if (a.op === 'zext' && b.op === 'zext' && a.a!.w === b.a!.w) return this.bin(op, a.a!, b.a!);
        break;
      }
      case 'ltu':
        if (a === b) return zero();
        if (kb && below(a.can) < b.v) return this.constant(1, 1);
        if (kb && isZero(b.v)) return zero();
        if (isC(a) && a.v === all) return zero();
        break;
      case 'leu':
        if (a === b || (isC(a) && isZero(a.v))) return this.constant(1, 1);
        if (kb && below(a.can) <= b.v) return this.constant(1, 1);
        break;
      case 'lts': case 'les':
        if (a === b) return this.constant(1, op === 'les' ? 1 : 0);
        break;
    }
    const v = binaryVal(op, a.v, b.v, ow, w);
    return this.node(op, w, v, this.canOf(op, a, b, w), a, b, null, 0);
  }

  private canOf(op: I.BinOp, a: Node, b: Node, w: number): Val {
    const all = maskV(w);
    switch (op) {
      case 'and': return andV(a.can, b.can);
      case 'or': case 'xor': return orV(a.can, b.can);
      case 'add': {
        const s = big(below(a.can)) + big(below(b.can));
        return s <= big(all) ? below(toVal(s, w)) : all;
      }
      case 'mul': {
        const s = big(below(a.can)) * big(below(b.can));
        return s <= big(all) ? below(toVal(s, w)) : all;
      }
      case 'shr': case 'divu': return op === 'divu' ? all : below(a.can);
      case 'remu': return all;
      default: return all;
    }
  }

  // The or of `lo`, and `hi` just above its bits, when both are loads of neighbouring elements of one memory: one load.
  private joined(lo: Node, hi: Node): Node | null {
    if (hi.op !== 'shl' || !isC(hi.b!)) return null;
    const n = Number(hi.b!.v);
    if (n % 8 !== 0) return null;
    const x = lo.op === 'zext' ? lo.a! : lo;
    const y = hi.a!.op === 'zext' ? hi.a!.a! : hi.a!;
    if (x.op !== 'load' || y.op !== 'load' || x.n !== y.n || x.at !== y.at || x.at !== this.version[x.n] || x.w !== n || x.bytes * 8 !== n || y.bytes * 8 !== y.w) return null;
    const bytes = x.bytes + y.bytes;
    if (bytes > 8 || bytes * 8 > lo.w || !this.follows(x.a!, y.a!, x.bytes)) return null;
    if (!this.within(x.n, x.a!)) return null;
    const v = toVal(big(x.v) | (big(y.v) << BigInt(n)), bytes * 8);
    return this.zext(this.load(x.n, x.a!, bytes, v), lo.w);
  }

  // Whether node y is x + n.
  private follows(x: Node, y: Node, n: number): boolean {
    return x.w === y.w && this.same(this.bin('add', x, this.constant(x.w, n)), y);
  }

  // Whether 8 elements of a memory from index `at` are there, which a test shows once for an index.
  private within(mem: number, at: Node): boolean {
    const last = this.d.mems[mem].size - 8;
    // (The indices after `at` must not wrap at its width either.)
    const most = Math.min(last, at.w > 32 ? last : 2 ** at.w - 8);
    if (most < 0) return false;
    if (isC(at)) return big(at.v) <= BigInt(most);
    const c = this.bin('leu', at, this.constant(at.w, most));
    if (isZero(c.v)) return false;
    this.truth(c);
    return true;
  }

  private load(mem: number, at: Node, bytes: number, v: Val): Node {
    const before = this.nodes;
    const w = this.d.mems[mem].width * bytes;
    const x = this.node('load', w, v, maskV(w), at, null, null, mem, this.version[mem], bytes);
    if (x.id >= before) this.acts.push({ k: 'load', node: x });
    return x;
  }

  // ----- tests -----

  // Whether a condition holds: known, or as recorded and from here on tested.
  private truth(c: Node): boolean {
    if (isC(c)) return !isZero(c.v);
    const holds = !isZero(c.v);
    if (c.w !== 1) return this.truth(this.bin('ne', c, this.constant(c.w, 0)));
    this.acts.push({ k: 'test', cond: c, holds, step: this.step });
    this.learn(c, c.v);
    return holds;
  }

  // The value of a node: known, or as recorded and from here on tested.
  private value(x: Node): Node {
    if (isC(x)) return x;
    if (x.w > 64) throw new Stop('a value of more than 64 bits tested');
    const v = this.constant(x.w, x.v);
    this.truth(this.bin('eq', x, v));
    return this.constant(x.w, x.v);
  }

  // Notes that x has the value v, and what follows for the nodes that it is made of.
  private learn(x: Node, v: Val): void {
    if (isC(x) || this.known.has(x)) return;
    this.known.set(x, v);
    const one = x.w === 1 && !isZero(v);
    switch (x.op) {
      case 'zext': this.learn(x.a!, fit(v, x.a!.w)); break;
      case 'eq': case 'ne':
        if (one === (x.op === 'eq') && isC(x.b!)) this.learn(x.a!, x.b!.v);
        break;
      case 'and': if (one) { this.learn(x.a!, 1); this.learn(x.b!, 1); } break;
      case 'xor': if (isC(x.b!)) this.learn(x.a!, xorV(v, x.b!.v)); break;
      case 'add': if (isC(x.b!)) this.learn(x.a!, binaryVal('sub', v, x.b!.v, x.w, x.w)); break;
      case 'or':
        if (isZero(v) || isZero(andV(x.a!.can, x.b!.can))) { this.learn(x.a!, andV(v, x.a!.can)); this.learn(x.b!, andV(v, x.b!.can)); }
        break;
    }
  }

  // ----- the state -----

  private reg(slot: number): Node {
    const x = this.state.get(slot);
    if (x) return this.now(x);
    const w = this.d.regs[slot].width;
    if (w > 64) return this.opaque(slot, w);
    return this.node('reg', w, toVal(this.from.reg(slot), w), maskV(w), null, null, null, slot);
  }

  private readonly opaques = new Map<number, Node>();
  // A register of more than 64 bits, which a path can only copy to a register.
  private opaque(slot: number, w: number): Node {
    let x = this.opaques.get(slot);
    if (!x) this.opaques.set(slot, x = { id: this.nodes++, op: 'reg', w, v: this.from.reg(slot), can: maskV(w), a: null, b: null, c: null, n: slot, at: 0, bytes: 0, args: null });
    return x;
  }

  private element(mem: number, index: number): Val {
    const w = this.d.mems[mem].width;
    const v = this.stored[mem].get(index);
    if (v !== undefined) return v;
    const x = this.from.mem(mem, index);
    return wide(w) ? BigInt(x) : Number(x);
  }

  private static cell(mem: number, index: number, regs: number): number {
    return regs + mem * CELLS + index;
  }

  private read(mem: number, at: Node): Node {
    const { size, width } = this.d.mems[mem];
    if (isC(at)) {
      if (big(at.v) >= BigInt(size)) return this.constant(width, 0);
      const i = Number(at.v);
      if (size <= CELLS) {
        const x = this.state.get(Recorder.cell(mem, i, this.d.regs.length));
        if (x) return this.now(x);
        return this.node('cell', width, this.element(mem, i), maskV(width), null, null, null, mem, i);
      }
    } else {
      const fits = 2 ** at.w <= size;
      if (!fits) {
        const inside = this.bin('ltu', at, this.constant(at.w, size));
        if (!this.truth(inside)) return this.constant(width, 0);
      }
      // (An element that the path has written is in the state, not yet in the memory.)
      if (size <= CELLS && this.cellsWritten(mem)) return this.read(mem, this.value(at));
    }
    // The step's own writes, the last first.
    for (let k = this.writes.length - 1; k >= 0; k--) {
      const x = this.writes[k];
      if (x.mem === mem && this.equal(x.at, at)) return this.now(x.value);
    }
    const i = Number(at.v);
    const x = this.load(mem, at, 1, this.element(mem, i));
    // What is at a place that the path's own start gives is most often the program: its value is tested.
    return isC(at) && !isC(x) && x.op === 'load' && !this.host.bytes.found(mem, i, x.v) ? this.value(x) : x;
  }

  private cellsWritten(mem: number): boolean {
    const first = Recorder.cell(mem, 0, this.d.regs.length);
    for (const k of this.state.keys()) if (k >= first && k < first + CELLS) return true;
    return false;
  }

  // Whether two indices are equal: known, or as recorded and from here on tested.
  private equal(x: Node, y: Node): boolean {
    if (x.w !== y.w) { const w = Math.max(x.w, y.w); return this.equal(this.zext(x, w), this.zext(y, w)); }
    if (this.same(x, y)) return true;
    const base = (n: Node): Node => (n.op === 'add' && isC(n.b!) ? n.a! : n);
    if (base(x) === base(y)) return false;
    return this.truth(this.bin('eq', x, y));
  }

  private write(p: I.Place, lo: number, w: number, value: Node, f: Frame): void {
    if (p.k === 'local') { f.locals[p.slot] = this.merged(f.widths[p.slot], lo, w, value, () => this.local(p.slot, f)); return; }
    if (p.k === 'reg') { this.put(p.slot, this.merged(this.d.regs[p.slot].width, lo, w, value, () => this.reg(p.slot))); return; }
    const { size, width } = this.d.mems[p.slot];
    let at = this.expr(p.index, f);
    if (size <= CELLS) at = this.value(at);
    if (isC(at)) {
      if (big(at.v) >= BigInt(size)) return;
      if (size <= CELLS) {
        this.put(Recorder.cell(p.slot, Number(at.v), this.d.regs.length), this.merged(width, lo, w, value, () => this.read(p.slot, at)));
        return;
      }
    } else if (2 ** at.w > size && !this.truth(this.bin('ltu', at, this.constant(at.w, size)))) return;
    const v = this.merged(width, lo, w, value, () => this.read(p.slot, at));
    this.writes.push({ mem: p.slot, at, value: v });
  }

  private put(slot: number, x: Node): void {
    this.state.set(slot, x);
    this.written.push([slot, x]);
  }

  private merged(pw: number, lo: number, w: number, value: Node, old: () => Node): Node {
    if (lo === 0 && w === pw) return value;
    if (pw > 64) throw new Stop('a part of a value of more than 64 bits written');
    const keep = this.bin('and', old(), this.constant(pw, maskB(pw) ^ (maskB(w) << BigInt(lo))));
    return this.bin('or', keep, this.bin('shl', this.zext(value, pw), this.constant(8, lo)));
  }

  // The end of a step: its writes of memories, made.
  private commit(): void {
    const ws = this.writes;
    const stores: Act[] = [];
    for (let i = 0; i < ws.length;) {
      // Neighbouring elements that take the neighbouring bytes of one value: one store.
      let n = 1;
      let value = ws[i].value;
      const { mem, at } = ws[i];
      if (this.d.mems[mem].width === 8) {
        while (n < 8 && i + n < ws.length && ws[i + n].mem === mem && this.follows(at, ws[i + n].at, n)) n++;
        for (n = n >= 8 ? 8 : n >= 4 ? 4 : n >= 2 ? 2 : 1; n > 1; n /= 2) {
          const whole = this.gathered(ws.slice(i, i + n).map((x) => x.value));
          if (whole && this.within(mem, at)) { value = whole; break; }
        }
      }
      stores.push({ k: 'store', mem, at, value, bytes: n });
      for (let j = 0; j < n; j++) this.stored[mem].set(Number(ws[i + j].at.v), ws[i + j].value.v);
      i += n;
    }
    // (The tests and loads that the stores need come before them all.)
    this.acts.push(...stores);
    for (const x of ws) this.version[x.mem]++;
    this.writes = [];
  }

  // The value whose bytes, the lowest first, are the given ones; null when they are not parts of one value.
  private gathered(bytes: Node[]): Node | null {
    const w = 8 * bytes.length;
    if (bytes.every(isC)) return this.constant(w, bytes.reduce((v, x, i) => v | (big(x.v) << BigInt(8 * i)), 0n));
    const last = bytes[bytes.length - 1];
    if (last.op === 'slice' && last.n >= w - 8) {
      const lo = last.n - (w - 8);
      const whole = last.a!;
      if (bytes.every((x, i) => this.same(this.slice(whole, lo + 8 * i, 8), x))) return this.slice(whole, lo, w);
    }
    // Neighbouring loads.
    let v: Node | null = this.zext(bytes[0], w);
    for (let i = 1; i < bytes.length && v; i++) v = bytes[i].op === 'load' ? this.joined(v, this.bin('shl', this.zext(bytes[i], w), this.constant(8, 8 * i))) : null;
    return v;
  }

  // ----- expressions and statements -----

  private local(slot: number, f: Frame): Node {
    const x = f.locals[slot];
    // (In the loop's own routine, a local that no step has written may hold what came before the loop.)
    if (x === undefined) throw new Stop('a local of the routine read');
    if (x === null) return this.constant(f.widths[slot], 0);
    return this.now(x);
  }

  private expr(e: I.Expr, f: Frame): Node {
    switch (e.k) {
      case 'const': {
        let x = named.get(e);
        if (!x) named.set(e, x = this.constant(e.w, e.v));
        return x;
      }
      case 'reg': return this.reg(e.slot);
      case 'local': return this.local(e.slot, f);
      case 'sig': {
        const s = this.host.sigs[e.slot];
        if (typeof s === 'bigint') return this.constant(e.w, s);
        if (e.w > 64) throw new Stop('a signal of more than 64 bits');
        return this.node('sig', e.w, toVal(this.from.sig(e.slot), e.w), maskV(e.w), null, null, null, e.slot);
      }
      case 'mem': return this.read(e.slot, this.expr(e.index, f));
      case 'table': {
        const t = this.d.tables[e.table];
        const at = this.expr(e.index, f);
        const v = big(at.v) < BigInt(t.values.length) ? t.values[Number(at.v)] : 0n;
        if (isC(at)) return this.constant(e.w, v);
        if (2 ** at.w > t.values.length && !this.truth(this.bin('ltu', at, this.constant(at.w, t.values.length)))) return this.constant(e.w, 0);
        return this.node('table', e.w, toVal(v, e.w), maskV(e.w), at, null, null, e.table);
      }
      case 'slice': {
        const x = this.expr(e.e, f);
        return x.w > 64 && !isC(x) && !(e.lo === 0 && e.w === x.w) ? this.never() : this.slice(x, e.lo, e.w);
      }
      case 'not': return this.not(this.expr(e.e, f));
      case 'neg': return this.bin('sub', this.constant(e.w, 0), this.expr(e.e, f));
      case 'zext': return this.zext(this.expr(e.e, f), e.w);
      case 'sext': return this.sext(this.expr(e.e, f), e.w);
      case 'cat': {
        let x = this.expr(e.parts[0], f);
        for (let i = 1; i < e.parts.length; i++) x = this.cat(x, this.expr(e.parts[i], f));
        return x;
      }
      case 'mux': {
        const c = this.expr(e.c, f);
        if (isC(c) || heavy(e.t) || heavy(e.f)) return this.expr(this.truth(c) ? e.t : e.f, f);
        const t = this.expr(e.t, f);
        return this.mux(this.now(c), t, this.expr(e.f, f));
      }
      case 'bin': {
        const l = this.expr(e.l, f);
        if (e.w === 1 && (e.op === 'and' || e.op === 'or')) {
          // Neither operand changes anything, so the second is needed only when the first does not decide.
          const decides = e.op === 'or';
          if (isC(l) ? !isZero(l.v) === decides : heavy(e.r) && this.truth(l) === decides) return this.constant(1, decides ? 1 : 0);
        }
        return this.bin(e.op, this.now(l), this.expr(e.r, f));
      }
      case 'call': return this.call(e, f);
    }
  }

  // The results so far, by its arguments, of a fn that reads nothing but them; null for any other fn.
  private memoOf(r: I.Routine): Map<string, Node> | null {
    let memo = memos.get(r);
    if (memo === undefined) {
      const pure = (body: I.Stmt[]): boolean => {
        let own = true;
        expressions(body, function visit(e): void { if (e.k === 'reg' || e.k === 'mem' || e.k === 'sig') own = false; forChildren(e, visit); });
        const calls: number[] = [];
        expressions(body, function visit(e): void { if (e.k === 'call') calls.push(e.fn); forChildren(e, visit); });
        return own && calls.every((n) => this.memoOf(this.d.fns[n]) !== null);
      };
      memos.set(r, null);
      memos.set(r, memo = pure(r.body) ? new Map() : null);
    }
    return memo;
  }

  private never(): never { throw new Stop('a part of a value of more than 64 bits'); }

  private call(e: I.Expr & { k: 'call' }, f: Frame): Node {
    const r = this.d.fns[e.fn];
    const args = e.args.map((x) => this.expr(x, f));
    const at = this.host.fnAt[e.fn];
    const inner: Frame = { locals: [...args, ...new Array(r.locals.length - args.length).fill(null)], widths: r.locals, result: null };
    if (at !== null && !args.every(isC)) {
      // A tabled fn reads its table; its value here is what its body gives for the values here.
      const known: Frame = { ...inner, locals: inner.locals.map((x) => x && this.constant(x.w, x.v)) };
      this.block(r.body, known);
      const w = fnWidth(r);
      return this.node('fn', w, known.result?.v ?? 0, maskV(w), null, null, null, e.fn, 0, 0, args.map((x) => this.now(x)));
    }
    const memo = args.every(isC) ? this.memoOf(r) : null;
    const key = memo && args.map((x) => x.v).join();
    const had = memo?.get(key!);
    if (had) return had;
    this.block(r.body, inner);
    const x = inner.result ?? this.constant(e.w, 0);
    if (memo && memo.size < 4096) memo.set(key!, x);
    return x;
  }

  // Whether the body returns.
  private block(body: I.Stmt[], f: Frame): boolean {
    for (const s of body) if (this.stmt(s, f)) return true;
    return false;
  }

  private stmt(s: I.Stmt, f: Frame): boolean {
    switch (s.k) {
      case 'set': this.write(s.place, s.lo, s.w, this.expr(s.value, f), f); return false;
      case 'if': return this.block(this.truth(this.expr(s.cond, f)) ? s.then : s.else, f);
      case 'match': {
        const x = this.expr(s.subject, f);
        const arm = armOf(s, x.v);
        if (!isC(x)) this.value(x);
        return arm ? this.block(arm.body, f) : false;
      }
      case 'for': {
        const w = f.widths[s.local];
        for (let i = s.from; i < s.to; i++) {
          if (s.until && this.truth(this.expr(s.until, f))) return false;
          f.locals[s.local] = this.constant(w, i);
          if (this.block(s.body, f)) return true;
        }
        return false;
      }
      case 'proc': {
        const r = this.d.procs[s.proc];
        const args = s.args.map((x) => this.expr(x, f));
        this.block(r.body, { locals: [...args, ...new Array(r.locals.length - args.length).fill(null)], widths: r.locals, result: null });
        return false;
      }
      case 'return':
        if (s.value) f.result = this.expr(s.value, f);
        return true;
    }
  }
}

// ----- the code of paths --------------------------------------------------------------------------------------------

// The module of some paths: function p<i>, exported, takes the number of the step from which the loop is to go on, and
// returns the number of the step from which it is to go on after the path: the same number when a test of the path's
// first step fails.
export function pathModule(host: PathHost, paths: readonly { loop: PathLoop; path: Path }[]): Uint8Array {
  const m = new Module();
  m.memoryFrom = ['main', 'memory'];
  const globals = new Map<string, number>();
  const all = paths.map((p) => new PathCode(host, p.path));
  const importAll = (names: string[], w: number): void => names.forEach((n, i) => { if (!globals.has(n)) globals.set(n, m.importGlobal('main', n, typesOf(kindOf(w))[i])); });
  for (const c of all) {
    c.sigs.forEach((s) => importAll(host.sigs[s] as string[], host.design.signals[s].width));
  }
  globals.set('changed', m.importGlobal('main', 'changed', T_I64));
  all.forEach((c, i) => {
    const f = m.declare(`p${i}`, [T_I32], [T_I32], `p${i}`);
    m.define(f, c.body(paths[i].loop, (n) => globals.get(n)!));
  });
  return m.bytes();
}

// Whether a node is the value that a place of the state has at the start of the path.
const isStart = (slot: number, x: Node, regs: number): boolean =>
  (slot < regs ? x.op === 'reg' && x.n === slot : x.op === 'cell' && regs + x.n * CELLS + x.at === slot);

class PathCode {
  readonly sigs = new Set<number>(); // the signals that the path reads
  private readonly host: PathHost;
  private readonly d: I.Design;
  private readonly path: Path;
  private readonly tested: number[]; // the steps that have a test, in order
  private readonly uses = new Map<Node, number>(); // how often each node is read on the way through the whole path
  private readonly live = new Set<Node>(); // every node that some way through the path reads
  private readonly program = new Set<Act>(); // tests that an element of a memory, at a place that is known, has a value
  private b = new Body(1);
  private global: (name: string) => number = () => 0;
  // The locals that hold nodes: those made on the way through the whole path, in order, and those of an exit.
  private readonly made = new Map<Node, { ls: number; order: number }>();
  private count = 0;
  private exit: { from: number; made: Map<Node, number>; uses: Map<Node, number> } | null = null;

  constructor(host: PathHost, path: Path) {
    this.host = host;
    this.d = host.design;
    this.path = path;
    const tested = new Set<number>();
    const visit = (x: Node, first: (n: Node) => boolean): void => {
      if (!first(x)) return;
      if (x.op === 'sig') this.sigs.add(x.n);
      for (const y of [x.a, x.b, x.c, ...(x.args ?? [])]) if (y) visit(y, first);
    };
    const main = (x: Node): void => visit(x, (n) => {
      const k = this.uses.get(n) ?? 0;
      this.uses.set(n, k + 1);
      this.live.add(n);
      return k === 0;
    });
    for (const a of path.acts) {
      if (a.k === 'test') {
        const c = a.cond;
        const x = c.a!;
        const program = a.holds && c.op === 'eq' && isC(c.b!) && x.op === 'load' && x.bytes === 1 && this.d.mems[x.n].width === 8 && isC(x.a!) && !host.bytes.changes(x.n, Number(x.a!.v));
        if (program) this.program.add(a); else main(c);
        tested.add(program && c.a!.at === 0 ? 0 : a.step);
      } else if (a.k === 'store') { main(a.at); main(a.value); }
    }
    this.stateAt(path.steps, new Map()).forEach((x, slot) => { if (!isStart(slot, x, this.d.regs.length)) main(x); });
    this.tested = [...tested].sort((x, y) => x - y);
    const once = (n: Node): boolean => {
      if (this.live.has(n)) return false;
      this.live.add(n);
      return true;
    };
    const start: State = new Map();
    let from = 0;
    for (const s of this.tested) {
      this.stateAt(s, start, from);
      for (; from < path.before[s]; from++) {
        const [slot, x] = path.writes[from];
        if (start.get(slot) === x && !isStart(slot, x, this.d.regs.length)) visit(x, once);
      }
    }
  }

  // Makes `state`, which has the first `from` writes of the path, the state at the start of a step, or at the path's end.
  private stateAt(step: number, state: State, from = 0): State {
    for (let i = from; i < this.path.before[step]; i++) state.set(...this.path.writes[i]);
    return state;
  }

  body(l: PathLoop, global: (name: string) => number): Body {
    this.global = global;
    const b = this.b;
    // Every step of the path must be a step of the loop.
    b.get(0);
    b.i32(l.loop.to - BigInt(this.path.steps));
    b.op(0x4b); // gt_u
    b.if();
    b.get(0);
    b.op(0x0f);
    b.end();
    // The exits: the code of the whole path is inside a block for each step that has tests, the last step's the
    // outermost, and the code after each block's end is that of the step's exit.
    const exits = new Map<number, object>();
    for (const s of [...this.tested].reverse()) exits.set(s, b.block());
    const from = new Map<number, number>(); // how many locals were made before the first test of each step
    const leave = (step: number): void => {
      if (!from.has(step)) from.set(step, this.count);
      b.brIf(exits.get(step)!);
    };
    // The tests of the program's bytes: those of memory as the path finds it are made first, the others in their step.
    const groups = new Map<number, (Act & { k: 'test' })[]>();
    for (const a of this.program) {
      if (a.k !== 'test') continue;
      const g = a.cond.a!.at === 0 ? -1 : a.step;
      const list = groups.get(g);
      if (list) list.push(a); else groups.set(g, [a]);
    }
    const group = (g: number, step: number): void => {
      const list = groups.get(g);
      if (!list) return;
      groups.delete(g);
      this.bytes(list, () => leave(step));
    };
    group(-1, 0);
    for (const a of this.path.acts) {
      if (a.k === 'load') { if (this.live.has(a.node)) this.keep(a.node); continue; }
      if (a.k === 'test') {
        if (this.program.has(a)) { group(a.step, a.step); continue; }
        this.gen(a.cond);
        if (a.holds) b.op(0x45); // eqz
        leave(a.step);
        continue;
      }
      this.address(a.mem, a.at);
      this.gen(a.value);
      this.store(a.mem, a.bytes, kindOf(a.value.w));
    }
    this.finish(this.stateAt(this.path.steps, new Map()), this.path.steps, this.classes(this.path.acts.length));
    const start: State = new Map();
    let has = 0;
    for (const s of this.tested) {
      b.end();
      const uses = new Map<Node, number>();
      this.exit = { from: from.get(s)!, made: new Map(), uses };
      const visit = (x: Node): void => {
        const n = uses.get(x) ?? 0;
        uses.set(x, n + 1);
        if (n > 0 || this.at(x) !== null) return;
        for (const y of [x.a, x.b, x.c, ...(x.args ?? [])]) if (y) visit(y);
      };
      this.stateAt(s, start, has);
      has = this.path.before[s];
      start.forEach((x, slot) => { if (!isStart(slot, x, this.d.regs.length)) visit(x); });
      this.finish(start, s, this.classes(this.path.acts.findIndex((a) => a.k === 'test' && a.step === s)));
      this.exit = null;
    }
    // (Every way above has returned.)
    b.op(0x00);
    return b;
  }

  // The bits of `changed` for the stores among the first n acts.
  private classes(n: number): bigint {
    let bits = 0n;
    for (let i = 0; i < n; i++) { const a = this.path.acts[i]; if (a.k === 'store') bits |= this.host.memClass[a.mem]; }
    return bits;
  }

  // Leaves the path after `steps` steps, with the state `s`.
  private finish(s: State, steps: number, bits: bigint): void {
    const b = this.b;
    const regs = this.d.regs.length;
    const put: { slot: number; x: Node; ls: number[] | null }[] = [];
    // Every value is computed before any is written, since they are computed from the state that the path found.
    s.forEach((x, slot) => {
      if (isStart(slot, x, regs)) return;
      if (isC(x)) { put.push({ slot, x, ls: null }); return; }
      if (x.w > 64) { // (another register, which is all that a node of more than 64 bits is)
        const ls = [0, 8].map((half) => { const l = b.local(T_I64); b.i32(0); b.mem(0x29, 3, this.host.regAt[x.n] + half); b.set(l); return l; });
        put.push({ slot, x, ls });
        return;
      }
      const at = this.at(x);
      if (at !== null) { put.push({ slot, x, ls: [at] }); return; }
      this.gen(x);
      const ls = this.at(x) ?? b.local(typesOf(kindOf(x.w))[0]);
      b.set(ls);
      put.push({ slot, x, ls: [ls] });
    });
    for (const { slot, x, ls } of put) {
      const value = (): void => { if (ls === null) this.constant(x.v, kindOf(x.w)); else ls.forEach((l) => b.get(l)); };
      if (slot < regs) {
        bits |= this.host.regClass[slot];
        const at = this.host.regAt[slot];
        const k = kindOf(x.w);
        if (k === 'pair') {
          for (const half of [0, 1]) {
            b.i32(0);
            if (ls === null) b.i64(BigInt.asIntN(64, BigInt(x.v) >> BigInt(64 * half))); else b.get(ls[half]);
            b.mem(0x37, 3, at + 8 * half);
          }
        }
        else { b.i32(0); value(); b.mem(k === 'i32' ? 0x36 : 0x37, k === 'i32' ? 2 : 3, at); }
      } else {
        const mem = Math.floor((slot - regs) / CELLS);
        bits |= this.host.memClass[mem];
        const eb = bytesOf(this.d.mems[mem].width);
        b.i32(0);
        value();
        b.mem(STORE[`${eb}${kindOf(this.d.mems[mem].width)}`], alignOf(eb), this.host.memAt[mem] + ((slot - regs) % CELLS) * eb);
      }
    }
    if (bits) {
      b.gget(this.global('changed'));
      b.i64(bits);
      b.op(0x84);
      b.gset(this.global('changed'));
    }
    b.get(0);
    if (steps) { b.i32(steps); b.op(0x6a); }
    b.op(0x0f);
  }

  // Tests that bytes of memories have the values that they had: as few loads as their places allow.
  private bytes(list: (Act & { k: 'test' })[], leave: () => void): void {
    const b = this.b;
    const at = new Map<number, number>();
    for (const a of list) at.set(this.host.memAt[a.cond.a!.n] + Number(a.cond.a!.a!.v), Number(a.cond.b!.v));
    const places = [...at.keys()].sort((x, y) => x - y);
    for (let i = 0; i < places.length;) {
      let n = 1;
      while (n < 8 && places[i + n] === places[i] + n) n++;
      n = n >= 8 ? 8 : n >= 4 ? 4 : n >= 2 ? 2 : 1;
      let v = 0n;
      for (let j = 0; j < n; j++) v |= BigInt(at.get(places[i] + j)!) << BigInt(8 * j);
      const k: Kind = n === 8 ? 'i64' : 'i32';
      b.i32(0);
      b.mem(LOAD[`${n}${k}`], 0, places[i]);
      this.constant(v, k);
      b.op(k === 'i64' ? 0x52 : 0x47); // ne
      leave();
      i += n;
    }
  }

  // ----- nodes -----

  // The local that holds a node here, or null.
  private at(x: Node): number | null {
    const own = this.exit?.made.get(x);
    if (own !== undefined) return own;
    const at = this.made.get(x);
    return at && (!this.exit || at.order < this.exit.from) ? at.ls : null;
  }

  private hold(x: Node): number {
    const ls = this.b.local(typesOf(kindOf(x.w))[0]);
    if (this.exit) this.exit.made.set(x, ls); else this.made.set(x, { ls, order: this.count++ });
    return ls;
  }

  // Computes a node into a local, when none holds it.
  private keep(x: Node): void {
    if (this.at(x) !== null) return;
    this.once(x);
    this.b.set(this.hold(x));
  }

  private constant(v: Val, k: Kind): void {
    if (k === 'i32') this.b.i32(v);
    else if (k === 'i64') this.b.i64(v);
    else { this.b.i64(BigInt.asUintN(64, big(v))); this.b.i64(big(v) >> 64n); }
  }

  // Pushes a node's value.
  private gen(x: Node): void {
    if (isC(x)) { this.constant(x.v, kindOf(x.w)); return; }
    const at = this.at(x);
    if (at !== null) { this.b.get(at); return; }
    if (x.op === 'load' && this.exit) throw new Error('a load that the path did not keep');
    this.once(x);
    if (((this.exit ? this.exit.uses : this.uses).get(x) ?? 0) > 1) this.b.tee(this.hold(x));
  }

  private address(mem: number, at: Node): void {
    this.gen(at);
    if (kindOf(at.w) === 'i64') this.b.op(0xa7);
    const eb = bytesOf(this.d.mems[mem].width);
    if (eb > 1) { this.b.i32(alignOf(eb)); this.b.op(0x74); }
  }

  private store(mem: number, bytes: number, k: Kind): void {
    const eb = bytes > 1 ? bytes : bytesOf(this.d.mems[mem].width);
    this.b.mem(STORE[`${eb}${k}`], bytes > 1 ? 0 : alignOf(eb), this.host.memAt[mem]);
  }

  private mask(k: Kind, w: number): void {
    if (k === 'i32') { if (w < 32) { this.b.i32(maskN(w)); this.b.op(0x71); } }
    else if (w < 64) { this.b.i64(maskB(w)); this.b.op(0x83); }
  }

  private convert(from: Kind, to: Kind): void {
    if (from === 'i32' && to === 'i64') this.b.op(0xad);
    if (from === 'i64' && to === 'i32') this.b.op(0xa7);
  }

  // Pushes a node's value sign-extended to the whole of its kind.
  private signed(x: Node): void {
    const b = this.b;
    this.gen(x);
    if (x.w < 32) { b.i32(32 - x.w); b.op(0x74); b.i32(32 - x.w); b.op(0x75); }
    if (x.w > 32 && x.w < 64) { b.i64(64 - x.w); b.op(0x86); b.i64(64 - x.w); b.op(0x87); }
  }

  private once(x: Node): void {
    const b = this.b;
    const k = kindOf(x.w);
    switch (x.op) {
      case 'const': this.constant(x.v, k); return;
      case 'reg': b.i32(0); b.mem(k === 'i32' ? 0x28 : 0x29, k === 'i32' ? 2 : 3, this.host.regAt[x.n]); return;
      case 'sig': b.gget(this.global((this.host.sigs[x.n] as string[])[0])); return;
      case 'step': b.get(0); this.convert('i32', k); return;
      case 'cell': {
        const eb = bytesOf(x.w);
        b.i32(0);
        b.mem(LOAD[`${eb}${k}`], alignOf(eb), this.host.memAt[x.n] + x.at * eb);
        return;
      }
      case 'load': {
        this.address(x.n, x.a!);
        const at = this.host.memAt[x.n];
        if (x.bytes === 1) { const eb = bytesOf(x.w); b.mem(LOAD[`${eb}${k}`], alignOf(eb), at); return; }
        const ls = b.local(T_I32);
        b.set(ls);
        for (let i = 0; i < x.bytes;) {
          const left = x.bytes - i;
          const n = left >= 8 ? 8 : left >= 4 ? 4 : left >= 2 ? 2 : 1;
          b.get(ls);
          b.mem(LOAD[`${n}${k}`], 0, at + i);
          if (i) { this.constant(k === 'i32' ? 8 * i : BigInt(8 * i), k); b.op(k === 'i32' ? 0x74 : 0x86, k === 'i32' ? 0x72 : 0x84); }
          i += n;
        }
        return;
      }
      case 'table': {
        const eb = bytesOf(x.w);
        this.gen(x.a!);
        if (kindOf(x.a!.w) === 'i64') b.op(0xa7);
        if (eb > 1) { b.i32(alignOf(eb)); b.op(0x74); }
        b.mem(LOAD[`${eb}${k}`], alignOf(eb), this.host.tabAt[x.n]);
        return;
      }
      case 'fn': {
        const eb = bytesOf(x.w);
        let shift = 0;
        for (let i = x.args!.length - 1; i >= 0; i--) {
          this.gen(x.args![i]);
          if (shift) { b.i32(shift); b.op(0x74); b.op(0x72); }
          shift += x.args![i].w;
        }
        if (eb > 1) { b.i32(alignOf(eb)); b.op(0x74); }
        b.mem(LOAD[`${eb}i32`], alignOf(eb), this.host.fnAt[x.n]!);
        return;
      }
      case 'slice': {
        const y = x.a!;
        const from = kindOf(y.w);
        this.gen(y);
        if (x.n) { if (from === 'i32') { b.i32(x.n); b.op(0x76); } else { b.i64(x.n); b.op(0x88); } }
        this.convert(from, k);
        // (Bits above that cannot be 1 need no mask.)
        if (x.n + x.w < y.w && !isZero(shrV(y.can, x.n + x.w))) this.mask(k, x.w);
        return;
      }
      case 'zext': this.gen(x.a!); this.convert(kindOf(x.a!.w), k); return;
      case 'sext':
        this.signed(x.a!);
        if (k === 'i64' && x.a!.w <= 32) b.op(0xac);
        this.mask(k, x.w);
        return;
      case 'mux':
        this.gen(x.b!);
        this.gen(x.c!);
        this.gen(x.a!);
        b.op(0x1b); // select
        return;
      default: this.binary(x, k);
    }
  }

  private binary(x: Node, k: Kind): void {
    const b = this.b;
    const l = x.a!;
    const r = x.b!;
    const ow = l.w;
    const ok = kindOf(ow);
    const i32 = ok === 'i32';
    switch (x.op) {
      case 'add': case 'sub': case 'mul': {
        this.gen(l);
        this.gen(r);
        b.op(x.op === 'add' ? (i32 ? 0x6a : 0x7c) : x.op === 'sub' ? (i32 ? 0x6b : 0x7d) : (i32 ? 0x6c : 0x7e));
        const most = x.op === 'sub' ? null : x.op === 'add' ? big(below(l.can)) + big(below(r.can)) : big(below(l.can)) * big(below(r.can));
        if (most === null || most > maskB(ow)) this.mask(k, ow);
        return;
      }
      case 'and': case 'or': case 'xor':
        this.gen(l);
        this.gen(r);
        b.op(x.op === 'and' ? (i32 ? 0x71 : 0x83) : x.op === 'or' ? (i32 ? 0x72 : 0x84) : (i32 ? 0x73 : 0x85));
        return;
      case 'eq': case 'ne': case 'ltu': case 'leu':
        this.gen(l);
        this.gen(r);
        b.op({ eq: [0x46, 0x51], ne: [0x47, 0x52], ltu: [0x49, 0x54], leu: [0x4d, 0x58] }[x.op][i32 ? 0 : 1]);
        return;
      case 'lts': case 'les':
        this.signed(l);
        this.signed(r);
        b.op({ lts: [0x48, 0x53], les: [0x4c, 0x57] }[x.op][i32 ? 0 : 1]);
        return;
      case 'divu': case 'remu': {
        const by = b.local(typesOf(ok)[0]);
        this.gen(l);
        this.gen(r);
        b.set(by);
        const of = b.local(typesOf(ok)[0]);
        b.set(of);
        b.get(by);
        b.op(i32 ? 0x45 : 0x50);
        b.if([typesOf(k)[0]]);
        if (x.op === 'divu') this.constant(maskV(ow), k); else b.get(of);
        b.else();
        b.get(of);
        b.get(by);
        b.op(x.op === 'divu' ? (i32 ? 0x6e : 0x80) : (i32 ? 0x70 : 0x82));
        b.end();
        return;
      }
      case 'shl': case 'shr': case 'sar': {
        const sar = x.op === 'sar';
        const code = { shl: [0x74, 0x86], shr: [0x76, 0x88], sar: [0x75, 0x87] }[x.op][i32 ? 0 : 1];
        const value = (): void => { if (sar) this.signed(l); else this.gen(l); };
        const by = (n: number): void => { if (i32) b.i32(n); else b.i64(n); };
        const mask = (): void => {
          if (x.op === 'shl' && isC(r) && isZero(shrV(l.can, ow - Number(r.v)))) return;
          if (x.op !== 'shr') this.mask(k, ow);
        };
        if (isC(r)) {
          value();
          by(Math.min(Number(r.v), ow - 1));
          b.op(code);
          mask();
          return;
        }
        // The amount, at most ow - 1, and whether the shift is by ow or more.
        const rk = kindOf(r.w);
        const amount = b.local(typesOf(rk)[0]);
        this.gen(r);
        b.set(amount);
        const clamped = (): void => {
          b.get(amount);
          this.constant(rk === 'i32' ? ow - 1 : BigInt(ow - 1), rk);
          b.get(amount);
          this.constant(rk === 'i32' ? ow : BigInt(ow), rk);
          b.op(rk === 'i32' ? 0x49 : 0x54, 0x1b);
          this.convert(rk, ok);
        };
        value();
        clamped();
        b.op(code);
        mask();
        if (sar) return;
        this.constant(i32 ? 0 : 0n, ok);
        b.get(amount);
        this.constant(rk === 'i32' ? ow : BigInt(ow), rk);
        b.op(rk === 'i32' ? 0x49 : 0x54, 0x1b);
        return;
      }
      default: throw new Error(`no code for ${x.op}`);
    }
  }
}
