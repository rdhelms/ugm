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
import { expressions, statements } from './optimize.ts';
import { andV, armOf, below, big, binaryVal, fit, isZero, maskB, maskN, maskV, orV, shrV, toVal, wide, xorV, type Val } from './values.ts';
import { INSTRUCTIONS, NAN, type Instruction } from './instructions.ts';
import { Body, LOAD, Module, STORE, markWritten, T_F32, T_F64, T_I32, T_I64, alignOf, bytesOf, kindOf, typesOf, type Kind } from './wasmcode.ts';

// ----- values and nodes --------------------------------------------------------------------------------------------

// Bounds are kept, as numbers, of values of up to so many bits, and looked for in the nodes that so many others lead to.
const EXACT = 50;
const DEEP = 6;

type Op = 'const' | 'reg' | 'sig' | 'cell' | 'step' | 'load' | 'table' | 'fn' | 'call' | 'inst' | 'pair' | 'slice' | 'zext' | 'sext' | 'mux' | I.BinOp;
const OPS: Op[] = ['const', 'reg', 'sig', 'cell', 'step', 'load', 'table', 'fn', 'call', 'inst', 'pair', 'slice', 'zext', 'sext', 'mux', 'add', 'sub', 'mul', 'divu', 'remu', 'and', 'or', 'xor', 'shl', 'shr', 'sar', 'eq', 'ne', 'ltu', 'leu', 'lts', 'les'];
const OP = Object.fromEntries(OPS.map((o, i) => [o, i])) as Record<Op, number>;

// An expression over the state at the start of a path. A value of more than 64 bits is a 'pair' of its low 64 bits (a) and
// the others (b), or a constant.
type Node = {
  id: number; // 0: a constant, which is not shared
  op: Op;
  w: number;
  v: Val; // its value as the path was recorded
  can: Val; // the bits that may be 1, whatever the state
  a: Node | null;
  b: Node | null;
  c: Node | null;
  // reg, sig: the slot (of a register of more than 64 bits, `at` 0 for its low 64 bits and 1 for the others); cell: the
  // memory (and `at` the element); load: the memory (and `bytes` how many of its elements, each of 8 bits, from element a,
  // the first the lowest); table: the table; fn: the fn, whose table is read; call: the fn, which is called (and `at`
  // which half of its result); inst: the fn, whose instruction (its `sameAs`) computes it; slice: the lowest bit.
  n: number;
  at: number;
  bytes: number;
  args: Node[] | null; // fn, call, inst: its arguments (call: a pair as its two halves)
  next: Node | null; // another node with the same key (Recorder.node)
  shown: Node | null; // the constant that a test has shown it to be
  by: Act | null; // the test that has (null: it was so when the path was entered)
  // What it is at least and at most, by `can` and by what tests have shown, and the tests that have. (Kept for up to EXACT bits.)
  least: number;
  most: number;
  leastBy: Act | null;
  mostBy: Act | null;
  // What its path's code (PathCode) holds of it, for the way through the whole path and for the exit made last: how
  // often it is read, and the local that holds it (-1: none).
  uses: number;
  live: boolean; // whether some way through the path reads it
  ls: number;
  order: number; // how many locals held nodes of the way through the whole path before
  exit: number; // the exit made last that reads it (0: none), and for that exit:
  exitUses: number;
  exitLs: number;
};

const isC = (x: Node): boolean => x.id === 0;

// Calls f for each node that a node is computed from, but for constants.
function each(x: Node, f: (y: Node) => void): void {
  if (x.a && x.a.id) f(x.a);
  if (x.b && x.b.id) f(x.b);
  if (x.c && x.c.id) f(x.c);
  if (x.args) for (const y of x.args) if (y.id) f(y);
}

// Why a path ends where it does.
class Stop extends Error {}

// A test: `guard` when what comes after it in its step must not be done if it fails, such as a load from past the memory's end;
// `needed` when another test was left out because this one shows the same.
type Test = { k: 'test'; cond: Node; holds: boolean; step: number; guard: boolean; needed: boolean };

// What a path does, in order. A test belongs to step `step` of the path, whose own writes come after all its tests.
type Act =
  | { k: 'load'; node: Node }
  | { k: 'call'; halves: Node[] }
  | Test
  | { k: 'store'; mem: number; at: Node; value: Node; bytes: number };

// The places of the state are numbered: the registers by their slots, and after them the elements of memories, CELLS for
// each memory.
const CELLS = 64; // a memory of at most so many elements is held element by element

// In place of the test that has shown something: it follows from several.
const MIXED: Act = { k: 'call', halves: [] };

// The steps of a path, what they do, and what they write of that state: all writes in order, and how many of them come
// before each step and, last, before the path's end. `starts` has, by slot, what the path has read of the state that it
// starts from.
// `again`: it ends at the place where it starts.
export type Path = { steps: number; again: boolean; acts: Act[]; writes: [slot: number, value: Node][]; before: number[]; starts: Map<number, Node> };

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
  called: (CalledFn | null)[]; // the fns that paths can call, each of which the module exports as F and its number
  writtenAt: (number | null)[]; // the address of the marks of each memory whose writes are followed (wasm.ts, Layout.written)
  programAt: (number | null)[]; // for each memory that holds programs (programMemories), the address of one byte for each element
  regAt: number[]; // the address of each register
  sigs: (string[] | bigint)[]; // the names of each signal's globals, or its constant value
  regClass: bigint[]; // the bits of `changed` that a write of each register sets
  memClass: bigint[]; // the same for each memory
  loops: PathLoop[];
  next: number; // the address of the table that gives, for each path, the next path of its place
  bytes: Bytes; // what recorders have found where the program is
  steady: Steady; // and in the state
  relies: (mem: number, index: number) => boolean; // see programMemories
};

// The memories of which a loop with "same_path" reads the element that the first of the values that tell its places apart is the
// index of: those that hold nothing but programs, for a machine that keeps them apart from what they work on. Such an element
// seldom changes, so a path does not test it: whoever makes the path says that it relies on the element (PathHost.relies), and
// all paths are given up when one is written. When that has come too often, relies gives false: paths then test what they read there.
// (Not for memories of bytes, of which paths test eight at once.)
export function programMemories(d: I.Design): Set<number> {
  const out = new Set<number>();
  const loops: (I.Stmt & { k: 'for' })[] = [];
  for (const r of [...d.ticks, ...d.procs]) statements(r.body, (s) => { if (s.k === 'for' && s.samePath) loops.push(s); });
  for (const l of loops) {
    const key = l.samePath![0];
    if (key.k !== 'reg') continue;
    const isKey = (e: I.Expr): boolean => (e.k === 'reg' && e.slot === key.slot) || (e.k === 'slice' && e.lo === 0 && isKey(e.e)) || (e.k === 'zext' && isKey(e.e));
    const seen = new Set<I.Stmt[]>();
    const look = (body: I.Stmt[]): void => {
      if (seen.has(body)) return;
      seen.add(body);
      expressions(body, function visit(e): void {
        if (e.k === 'mem' && isKey(e.index) && d.mems[e.slot].width > 8 && d.mems[e.slot].size > CELLS) out.add(e.slot);
        if (e.k === 'call') look(d.fns[e.fn].body);
        forChildren(e, visit);
      });
      statements(body, (s) => { if (s.k === 'proc') look(d.procs[s.proc].body); });
    };
    look(l.body);
  }
  return out;
}

// The elements of memories that paths have been made for as parts of the program, with the values that they had. One
// that a recorder finds with another value than an earlier one did is from then on not taken for the program: a program
// that writes parts of itself mostly writes the same few, such as the constants of its instructions.
export class Bytes {
  private readonly seen: (Map<number, Val> | undefined)[] = []; // by memory
  private readonly changing: (Set<number> | undefined)[] = [];
  // Whether the element is one that changes, now that it holds v.
  found(mem: number, index: number, v: Val): boolean {
    if (this.changes(mem, index)) return true;
    const seen = this.seen[mem] ??= new Map();
    const was = seen.get(index);
    if (was === undefined) seen.set(index, v);
    else if (was !== v) { (this.changing[mem] ??= new Set()).add(index); return true; }
    return false;
  }
  changes(mem: number, index: number): boolean { return this.changing[mem]?.has(index) ?? false; }
}

// The places of the state that no path writes, or only with the value that they have, and that every recorder has found
// with one value, such as what a processor's mode is: a path is made for that value, and tests it once.
const SIGHTINGS = 16; // how many recorders have to have found it
const MOST_BITS = 10; // of the arguments of a tabled fn, for which it is found out which of them make a difference
const FEW_BITS = 3; // so many are computed with instead of reading the table
const ALL_BITS: [number, number][] = [[-1, -1]];
export class Steady {
  private readonly seen: ({ v: Val; times: number } | undefined)[]; // by slot
  private readonly changing: boolean[];
  constructor(d: I.Design) {
    const slots = d.regs.length + d.mems.length * CELLS;
    this.seen = new Array(slots).fill(undefined);
    this.changing = new Array(slots).fill(false);
  }
  // Whether the place is one of those, now that a recorder finds it with the value v.
  found(slot: number, v: Val): boolean {
    if (this.changing[slot]) return false;
    const x = this.seen[slot];
    if (!x) { this.seen[slot] = { v, times: 1 }; return false; }
    if (x.v !== v) { this.changing[slot] = true; return false; }
    return ++x.times > SIGHTINGS;
  }
  written(slot: number, v: Val | null): void {
    if (v === null || this.seen[slot]?.v !== v) this.changing[slot] = true;
  }

  // The bits of the arguments of a tabled fn that make a difference to its value, when the arguments that are constants
  // are as given: the argument and the bit in it, and the values for all combinations of them (the first bit the lowest).
  private readonly tables = new Map<string, { bits: [arg: number, bit: number][]; values: Val[] }>();
  reads(fn: number, args: Node[], of: (args: Node[]) => Val): { bits: [arg: number, bit: number][]; values: Val[] } {
    let key = `${fn}`;
    const open: [number, number][] = [];
    args.forEach((x, i) => { if (isC(x)) key += `,${x.v}`; else { key += ','; for (let j = 0; j < x.w; j++) open.push([i, j]); } });
    let r = this.tables.get(key);
    if (r) return r;
    if (open.length > MOST_BITS) r = { bits: ALL_BITS, values: [] };
    else {
      const all: Val[] = [];
      for (let k = 0; k < 2 ** open.length; k++) {
        const at = args.map(() => 0);
        open.forEach(([i, j], n) => { at[i] += ((k >> n) & 1) * 2 ** j; });
        all.push(of(args.map((x, i) => (isC(x) ? x : constant(x.w, at[i])))));
      }
      const used = open.map((_, n) => n).filter((n) => all.some((v, k) => v !== all[k ^ (1 << n)]));
      r = { bits: used.map((n) => open[n]), values: Array.from({ length: 2 ** used.length }, (_, k) => all[used.reduce((at, n, i) => at + (((k >> i) & 1) << n), 0)]) };
    }
    this.tables.set(key, r);
    return r;
  }
}

export const PLACES = 1 << 15; // the entries of a loop's table of places, a power of 2
export const PLACE_BYTES = 16;
export const MOST_PATHS = 1 << 13; // the most paths of one machine, about 80 MB of WebAssembly

const LEAST_STEPS = 8; // a path of so many steps
const LEAST_ACTS = 80; // and acts ends where another one starts, or where it starts itself
const MOST_STEPS = 240; // the most steps of a path
const MOST_ACTS = 260; // the most acts, after which a path ends with the step that it is in
// The most acts and computed values of a path with its last step. A step that would take it further, such as one that moves much of a
// memory, is not in it: engines refuse a function of more than 50,000 locals or 7,654,321 bytes, and are slow to compile a long one.
const LONGEST = 4000;
const MOST_NODES = 20000;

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

// The fns that a path can call instead of taking them apart, each with the registers that it reads: those that read no
// other state. A path always calls those that compute with values of more than 64 bits, and calls another one that reads
// no register when the way that it takes depends on what the path does not know (Code.call): what such a fn does, as
// rounding a number does, differs from one value to the next, so that tests of the way it took would fail. (A fn that an
// instruction computes, `sameAs`, is not called: the path has the instruction.)
export type CalledFn = { regs: number[]; always: boolean };
export function calledFns(d: I.Design): (CalledFn | null)[] {
  type Seen = { regs: Set<number>; alone: boolean; wide: boolean; ways: boolean };
  const seen: (Seen | undefined)[] = [];
  const look = (n: number): Seen => {
    if (seen[n]) return seen[n];
    const { body, params } = d.fns[n];
    const ways = body.some((s) => s.k !== 'return' && s.k !== 'set');
    const x: Seen = seen[n] = { regs: new Set(), alone: true, wide: ways && params.some((w) => w > 64), ways };
    expressions(body, function visit(e: I.Expr): void {
      if (e.k === 'reg') x.regs.add(e.slot);
      if (e.k === 'mem' || e.k === 'sig') x.alone = false;
      if (e.k === 'call' && !d.fns[e.fn].sameAs) { const y = look(e.fn); y.regs.forEach((r) => x.regs.add(r)); x.alone &&= y.alone; x.wide ||= y.wide; x.ways ||= y.ways; }
      if (e.k === 'bin' && e.l.w > 64 && (['add', 'sub', 'mul', 'divu', 'remu', 'ltu', 'leu', 'lts', 'les'].includes(e.op) || (['shl', 'shr', 'sar'].includes(e.op) && e.r.k !== 'const'))) x.wide = true;
      forChildren(e, visit);
    });
    return x;
  };
  return d.fns.map((f, i) => { const x = look(i); return !f.sameAs && x.alone && (x.wide || (x.ways && x.regs.size === 0)) ? { regs: [...x.regs], always: x.wide } : null; });
}

function nodeOf(id: number, op: Op, w: number, v: Val, can: Val, a: Node | null, b: Node | null, c: Node | null, n: number, at: number, bytes: number, args: Node[] | null, next: Node | null): Node {
  return { id, op, w, v, can, a, b, c, n, at, bytes, args, next, shown: null, by: null, least: 0, most: w > EXACT ? Infinity : typeof can === 'number' ? (can === 0 ? 0 : 2 ** (32 - Math.clz32(can)) - 1) : Number(below(can)), leastBy: null, mostBy: null, uses: 0, live: false, ls: -1, order: 0, exit: 0, exitUses: 0, exitLs: -1 };
}

// The nodes of constants: those of small numbers are made once.
const SMALL = 256;
const small: (Node | undefined)[] = new Array(65 * SMALL).fill(undefined);
function constant(w: number, v: Val): Node {
  const x = fit(v, w);
  if (w > 64 || x >= SMALL) return nodeOf(0, 'const', w, x, x, null, null, null, 0, 0, 0, null, null);
  return small[w * SMALL + Number(x)] ??= nodeOf(0, 'const', w, x, x, null, null, null, 0, 0, 0, null, null);
}

const keyOf = (x: Node | null): number => (x === null ? 7 : x.id !== 0 ? x.id : 0x40000 + (typeof x.v === 'bigint' ? Number(x.v & 0xffffffn) : x.v & 0xffffff));
const alike = (x: Node | null, y: Node | null): boolean => x === y || (x !== null && y !== null && x.id === 0 && y.id === 0 && x.w === y.w && x.v === y.v);

// An index of a memory as a key, and whether two indices are certainly of different elements: those that differ by a constant.
const placeKey = (at: Node): number | string => (isC(at) ? `${at.v}` : at.id);
const apart = (x: Node, y: Node): boolean => {
  if (x.w !== y.w) return false;
  if (isC(x) && isC(y)) return x.v !== y.v;
  const [a, i] = x.op === 'add' && isC(x.b!) ? [x.a!, big(x.b!.v)] : [x, 0n];
  const [b, j] = y.op === 'add' && isC(y.b!) ? [y.a!, big(y.b!.v)] : [y, 0n];
  return a === b && i !== j;
};

// ----- recording ---------------------------------------------------------------------------------------------------

// The nodes of the path being recorded, by their keys.
const buckets: (Node | null)[] = new Array(1 << 12).fill(null);

// What the Recorder made last for a tier has as `state` and `slots`: one array for all, since a machine can have very many slots.
const stateOf = new WeakMap<PathHost, { state: (Node | undefined)[]; slots: number[] }>();

// Where a recorder reads the machine's state, which it never writes.
export type Source = {
  reg: (slot: number) => Val; // (a bigint for a register of more than 64 bits too)
  mem: (slot: number, index: number) => Val;
  sig: (slot: number) => bigint;
};

// A local that holds null holds 0; one that holds undefined is not known.
type Frame = { locals: (Node | null | undefined)[]; widths: number[]; result: Node | null };
type Write = { mem: number; at: Node; value: Node };

export class Recorder {
  private readonly d: I.Design;
  private readonly host: PathHost;
  private readonly from: Source;
  private nodes = 1;
  private readonly keyed: (number | undefined)[] = [undefined]; // by a node's id, its place in `buckets`
  private readonly state: (Node | undefined)[]; // by slot, what the path has read or written of the state
  private readonly slots: number[]; // which those are
  private readonly wrote: boolean[]; // whether it has written each memory that is held element by element
  private readonly written: Path['writes'] = []; // every write of the state
  private writes: Write[] = []; // the step's writes of memories that are not held element by element
  private readonly version: number[]; // how many of the path's acts so far store into each memory
  private readonly stored: (Map<number, Val> | undefined)[] = []; // the elements that they stored, as recorded
  private readonly holds: (Map<number | string, { at: Node; value: Node }> | undefined)[] = []; // see `holding`
  private acts: Act[] = [];
  private readonly bounded: [node: Node, least: number, most: number, leastBy: Act | null, mostBy: Act | null][] = []; // the nodes whose bounds tests have shown, and what was known before
  private readonly learned: Node[] = []; // the nodes that tests have shown to be constants, in order
  private step = 0;
  private first = 0; // the first act of the step
  private testing: Act | null = null; // the test from which something is being learned
  private trying = false; // see `untested`
  private readonly starts = new Map<number, Node>(); // see Path
  private readonly slices = new Map<number, Node>(); // the bits taken of values computed from two others, by value, lowest bit and width

  constructor(host: PathHost, from: Source) {
    this.host = host;
    this.d = host.design;
    this.from = from;
    this.version = this.d.mems.map(() => 0);
    this.wrote = this.d.mems.map(() => false);
    let known = stateOf.get(host);
    if (!known) stateOf.set(host, known = { state: new Array(this.d.regs.length + this.d.mems.length * CELLS).fill(undefined), slots: [] });
    ({ state: this.state, slots: this.slots } = known);
    for (const x of this.slots) this.state[x] = undefined;
    this.slots.length = 0;
    buckets.fill(null);
  }

  // The path from the start of step k of a loop, or null when it has no step.
  record(l: PathLoop, k: number, known: (key: bigint) => boolean): Path | null {
    const before = [0];
    let acts = 0;
    let steps = 0;
    let again = false;
    try {
      const code = Code.of(this.host).loop(l);
      const at: Frame = { locals: [], widths: l.locals, result: null };
      const start: Val[] = [];
      code.keys.forEach((e, i) => {
        const x = e(this, at);
        start.push(x.v);
        if (isC(x)) return;
        // The places' own test is made before the path is entered.
        if (i < l.inKey) this.learn(x, x.v); else this.value(x);
      });
      while (steps < MOST_STEPS && this.acts.length < MOST_ACTS && this.nodes < MOST_NODES && BigInt(k + steps) < l.loop.to) {
        this.step = steps;
        const f: Frame = { locals: new Array(l.locals.length).fill(undefined), widths: l.locals, result: null };
        const w = l.locals[l.loop.local];
        f.locals[l.loop.local] = this.bin('add', this.node('step', w, toVal(BigInt(k), w), maskV(w), null, null, null, 0), this.constant(w, steps));
        if (steps === 0) code.ends.forEach((e) => this.learn(e(this, f), 0));
        if (code.until && this.truth(code.until(this, f))) break;
        // Where the program goes on at a place that it has computed, as after a return, the path goes on only at the same one.
        if (steps > 0) {
          let key = 0n;
          let same = true;
          code.keys.forEach((e, i) => { const x = this.value(e(this, f)); same &&= x.v === start[i]; if (i < l.inKey) key = (key << BigInt(x.w)) | big(x.v); });
          if (steps >= LEAST_STEPS && this.acts.length >= LEAST_ACTS) {
            again = same && code.ends.every((e) => { const x = this.now(e(this, f)); return isC(x) && isZero(x.v); });
            if (again) acts = this.acts.length; // (with the tests that it is there)
            if (again || known(key)) break;
          }
        }
        if (code.body(this, f)) break;
        this.commit();
        steps++;
        before.push(this.written.length);
        acts = this.acts.length;
      }
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
    }
    if (steps === 0) return null;
    return { steps, again, acts: this.acts.slice(0, acts), writes: this.written, before, starts: this.starts };
  }

  // ----- nodes -----

  private act(a: Act): void {
    if (this.acts.length >= LONGEST) throw new Stop('a step of too many acts');
    this.acts.push(a);
  }

  private constant(w: number, v: Val): Node { return constant(w, v); }

  private node(op: Op, w: number, v: Val, can: Val, a: Node | null, b: Node | null, c: Node | null, n: number, at = 0, bytes = 0, args: Node[] | null = null): Node {
    if (w > 64) throw new Stop('a computed value of more than 64 bits');
    if (this.nodes >= MOST_NODES) throw new Stop('too many computed values');
    // A key that few nodes share, and then a comparison of all that tells two nodes apart.
    let h = OP[op] * 31 + w;
    h = (Math.imul(h, 0x01000193) ^ keyOf(a)) | 0;
    h = (Math.imul(h, 0x01000193) ^ keyOf(b)) | 0;
    h = (Math.imul(h, 0x01000193) ^ keyOf(c)) | 0;
    h = (Math.imul(h, 0x01000193) ^ (n * 65 + at)) | 0;
    if (args) for (const x of args) h = (Math.imul(h, 0x01000193) ^ x.id) | 0;
    const k = (h ^ (h >>> 13)) & (buckets.length - 1);
    for (let x = buckets[k]; x; x = x.next) {
      if (x.op === op && x.w === w && x.n === n && x.at === at && x.bytes === bytes && alike(x.a, a) && alike(x.b, b) && alike(x.c, c)
        && (args === null || args.every((y, i) => alike(x!.args![i], y)))) return x.shown ?? x;
    }
    const x = nodeOf(this.nodes++, op, w, v, can, a, b, c, n, at, bytes, args, buckets[k]);
    buckets[k] = x;
    this.keyed[x.id] = k;
    return x;
  }

  // A node, or the constant that a test has shown it to be.
  now(x: Node): Node { return x.shown ?? x; }

  // The value of w bits, more than 64, with the given low 64 bits and others.
  private pair(hi: Node, lo: Node, w: number): Node {
    const v = (big(hi.v) << 64n) | big(lo.v);
    if (isC(hi) && isC(lo)) return this.constant(w, v);
    this.keyed[this.nodes] = undefined;
    return nodeOf(this.nodes++, 'pair', w, v, (big(hi.can) << 64n) | big(lo.can), lo, hi, null, 0, 0, 0, null, null);
  }
  private low(x: Node): Node { return isC(x) ? this.constant(64, x.v) : this.now(x.a!); }
  private high(x: Node): Node { return isC(x) ? this.constant(x.w - 64, big(x.v) >> 64n) : this.now(x.b!); }

  zext(a: Node, w: number): Node {
    if (w === a.w) return a;
    if (isC(a)) return this.constant(w, a.v);
    if (w > 64) return a.w > 64 ? this.pair(this.zext(this.high(a), w - 64), this.low(a), w) : this.pair(this.constant(w - 64, 0), this.zext(a, 64), w);
    if (a.op === 'zext') return this.zext(a.a!, w);
    return this.node('zext', w, fit(a.v, w), fit(a.can, w), a, null, null, 0);
  }

  sext(a: Node, w: number): Node {
    if (w === a.w) return a;
    const v = toVal(BigInt.asUintN(w, BigInt.asIntN(a.w, big(a.v))), w);
    if (isC(a)) return this.constant(w, v);
    if (isZero(shrV(a.can, a.w - 1))) return this.zext(a, w);
    if (w > 64) {
      if (a.w > 64) return this.pair(this.sext(this.high(a), w - 64), this.low(a), w);
      const lo = this.sext(a, 64);
      return this.pair(this.slice(this.bin('sar', lo, this.constant(8, 63)), 0, w - 64), lo, w);
    }
    return this.node('sext', w, v, maskV(w), a, null, null, 0);
  }

  // Bits lo .. lo + w - 1 of a.
  slice(a: Node, lo: number, w: number): Node {
    if (lo === 0 && w === a.w) return a;
    const v = fit(shrV(a.v, lo), w);
    if (isC(a)) return this.constant(w, v);
    if (a.w > 64) {
      if (lo >= 64) return this.slice(this.high(a), lo - 64, w);
      if (lo + w <= 64) return this.slice(this.low(a), lo, w);
      const from = this.slice(this.low(a), lo, 64 - lo);
      return this.cat(this.slice(this.high(a), 0, lo + w - 64), from);
    }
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
      case 'add': case 'sub': case 'mul': case 'and': case 'or': case 'xor': case 'mux': {
        // (Of a sum, bits do not depend on higher ones.)
        if (lo > 0 && lo + w < a.w && (a.op === 'add' || a.op === 'sub' || a.op === 'mul')) return this.slice(this.slice(a, 0, lo + w), lo, w);
        if (a.op === 'add' && isC(a.b!) && a.w <= EXACT) {
          // Bits that are the same in all numbers between its bounds.
          const least = Math.floor(this.least(a) / 2 ** lo);
          if (least === Math.floor(this.most(a) / 2 ** lo)) return this.constant(w, v);
          // The highest bit of x - n is 1 when x is less than n, unless x is so large that it is 1 for that.
          const n = 2 ** a.w - Number(a.b!.v);
          if (w === 1 && lo === a.w - 1 && n <= 2 ** lo && this.most(a.a!) - n < 2 ** lo) return this.bin('ltu', a.a!, this.constant(a.w, toVal(BigInt(n), a.w)));
        }
        const borrow = w === 1 && this.borrow(a, lo);
        if (borrow) return borrow;
        // Kept, as a value that many others are computed from, each from two of them, would be come to in very many ways.
        const key = (a.id * 64 + lo) * 65 + w;
        const kept = this.slices.get(key);
        if (kept) return this.now(kept);
        const x = this.sliceOfTwo(a, lo, w) ?? this.node('slice', w, v, can, a, null, null, lo);
        this.slices.set(key, x);
        return x;
      }
      case 'load':
        // Whole elements of a load of several.
        if (lo % 8 === 0 && w % 8 === 0 && a.bytes > 1 && a.at === this.version[a.n]) return this.load(a.n, this.bin('add', a.a!, this.constant(a.a!.w, lo / 8)), w / 8, v);
        break;
    }
    return this.node('slice', w, v, can, a, null, null, lo);
  }

  // Bit n of the sum or the difference of two values of n bits, as a comparison; or null.
  private borrow(a: Node, n: number): Node | null {
    if (n > 48 || a.a!.op !== 'zext' || a.a!.a!.w !== n) return null;
    const x = a.a!.a!;
    if (a.op === 'sub' && a.b!.op === 'zext' && a.b!.a!.w === n) return this.bin('ltu', x, a.b!.a!);
    if (a.op !== 'add' || !isC(a.b!) || a.w !== n + 1) return null;
    const k = Number(a.b!.v);
    const all = 2 ** n;
    // x + k has the bit when x is at least 2^n - k; x - (2^n - (k - 2^n)), when x is less than that.
    if (k < all) return this.not(this.bin('ltu', x, this.constant(n, toVal(BigInt(all - k), n))));
    return k === all ? this.constant(1, 1) : this.bin('ltu', x, this.constant(n, toVal(BigInt(2 * all - k), n)));
  }

  // The same of a value computed from two, when it is computed from bits of these; or null.
  private sliceOfTwo(a: Node, lo: number, w: number): Node | null {
    if (a.op === 'mux') {
      const x = this.slice(a.b!, lo, w);
      const y = this.slice(a.c!, lo, w);
      return isC(x) || isC(y) || this.same(x, y) ? this.mux(a.a!, x, y) : null;
    }
    if (a.op === 'add' || a.op === 'sub' || a.op === 'mul') return lo === 0 ? this.bin(a.op, this.slice(a.a!, 0, w), this.slice(a.b!, 0, w)) : null;
    const x = this.slice(a.a!, lo, w);
    const y = this.slice(a.b!, lo, w);
    return isC(x) || isC(y) || (x.op !== 'slice' && y.op !== 'slice') || w === 1 ? this.bin(a.op as I.BinOp, x, y) : null;
  }

  private same(x: Node, y: Node): boolean {
    return x === y || (isC(x) && isC(y) && x.w === y.w && x.v === y.v);
  }

  not(a: Node): Node {
    return this.bin('xor', a, this.constant(a.w, maskV(a.w)));
  }

  mux(c: Node, t: Node, f: Node): Node {
    if (isC(c)) return isZero(c.v) ? f : t;
    if (this.same(t, f)) return t;
    const w = t.w;
    if (w > 64) return this.pair(this.mux(c, this.high(t), this.high(f)), this.mux(c, this.low(t), this.low(f)), w);
    if (w === 1) {
      if (isC(t) && isC(f)) return isZero(t.v) ? this.not(c) : c;
      if (isC(t)) return isZero(t.v) ? this.bin('and', this.not(c), f) : this.bin('or', c, f);
      if (isC(f)) return isZero(f.v) ? this.bin('and', c, t) : this.bin('or', this.not(c), t);
      if (this.same(t, this.not(f))) return this.bin('xor', c, f);
    }
    // One bit of a value set to c: (x | K) when c, (x & ~K) when not.
    if (w > 1 && f.op === 'and' && isC(f.b!) && t.op === 'or' && isC(t.b!) && this.same(t.a!, f.a!) && t.b!.v === xorV(f.b!.v, maskV(w))) {
      const bit = big(t.b!.v);
      const n = bit.toString(2).length - 1;
      if (bit === 1n << BigInt(n)) return this.bin('or', f, this.bin('shl', this.zext(c, w), this.constant(8, n)));
    }
    return this.node('mux', w, isZero(c.v) ? f.v : t.v, orV(t.can, f.can), c, t, f, 0);
  }

  // cat: `hi` above `lo`.
  cat(hi: Node, lo: Node): Node {
    const w = hi.w + lo.w;
    if (isC(hi) && isC(lo)) return this.constant(w, (big(hi.v) << BigInt(lo.w)) | big(lo.v));
    if (w > 64) {
      if (lo.w === 64) return this.pair(hi, lo, w);
      if (lo.w > 64) return this.pair(this.cat(hi, this.high(lo)), this.low(lo), w);
      return this.pair(this.slice(hi, 64 - lo.w, w - 64), this.cat(this.slice(hi, 0, 64 - lo.w), lo), w);
    }
    // Two neighbouring parts of one value.
    if (hi.op === 'slice' && lo.op === 'slice' && hi.a === lo.a && hi.n === lo.n + lo.w) return this.slice(hi.a!, lo.n, w);
    if (isC(hi) && isZero(hi.v)) return this.zext(lo, w);
    const h = this.bin('shl', this.zext(hi, w), this.constant(8, lo.w));
    return this.bin('or', h, this.zext(lo, w));
  }

  bin(op: I.BinOp, l: Node, r: Node): Node {
    const ow = l.w;
    const w = op === 'eq' || op === 'ne' || op === 'ltu' || op === 'leu' || op === 'lts' || op === 'les' ? 1 : ow;
    if (isC(l) && isC(r)) return this.constant(w, binaryVal(op, l.v, r.v, ow, w));
    if (ow > 64) return this.halves(op, l, r);
    const zero = (): Node => this.constant(w, 0);
    let a = l;
    let b = r;
    const swaps = op === 'add' || op === 'mul' || op === 'and' || op === 'or' || op === 'xor' || op === 'eq' || op === 'ne';
    if (swaps && (isC(a) || (!isC(b) && a.id > b.id))) [a, b] = [b, a];
    const kb = isC(b);
    const all = maskV(ow);
    switch (op) {
      case 'sub':
        if (kb) return this.bin('add', a, this.constant(ow, binaryVal('sub', wide(ow) ? 0n : 0, b.v, ow, ow)));
        if (a === b) return zero();
        // (x + k) - y as (x - y) + k
        if (a.op === 'add' && isC(a.b!)) return this.bin('add', this.bin('sub', a.a!, b), a.b!);
        // x - (y + k) as (x - y) - k, and x - (x - y) as y
        if (b.op === 'add' && isC(b.b!)) return this.bin('sub', this.bin('sub', a, b.a!), b.b!);
        if (b.op === 'sub' && b.a === a) return b.b!;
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
        if (kb && Number(b.v) === 1) return a;
        break;
      case 'and':
        if (a === b) return a;
        if (w === 1 && !kb) { const x = this.nextTo(a, b, 'ltu', 'ne') ?? this.nextTo(b, a, 'ltu', 'ne'); if (x) return x; }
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
        if (w === 1 && !kb) { const x = this.nextTo(a, b, 'leu', 'eq') ?? this.nextTo(b, a, 'leu', 'eq'); if (x) return x; }
        if (a === b || (kb && isZero(b.v))) return a;
        if (kb && b.v === all) return b;
        if (kb && a.op === 'or' && isC(a.b!)) return this.bin('or', a.a!, this.bin('or', a.b!, b));
        const joined = this.joined(a, b) ?? this.joined(b, a);
        if (joined) return joined;
        break;
      }
      case 'xor':
        if (a === b) return zero();
        if (w === 1 && !kb) { const x = this.less(a, b) ?? this.less(b, a); if (x) return x; }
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
          const n = Number(b.v);
          if (n === 0) return a;
          if (op === 'sar') {
            if (isZero(shrV(a.can, ow - 1))) return this.bin('shr', a, b);
            if (n >= ow) return this.bin('sar', a, this.constant(8, ow - 1));
            break;
          }
          if (n >= ow) return zero();
          if (op === 'shr') return this.zext(this.slice(a, n, ow - n), ow);
          if (a.op === 'shl' && isC(a.b!)) return this.bin('shl', a.a!, this.constant(16, Number(a.b!.v) + n));
          const can = typeof a.can === 'number' ? ((a.can << n) & maskN(ow)) >>> 0 : (a.can << BigInt(n)) & maskB(ow);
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
        if (kb && ow <= EXACT && (Number(b.v) < this.least(a) || Number(b.v) > this.most(a))) return truth(false);
        if (a.op === 'zext' && b.op === 'zext' && a.a!.w === b.a!.w) return this.bin(op, a.a!, b.a!);
        break;
      }
      case 'ltu':
        if (a === b) return zero();
        if (kb && isZero(b.v)) return zero();
        if (isC(a) && a.v === all) return zero();
        // (Whether a number is at most another is asked in one way.)
        if (kb) return this.bin('leu', a, this.constant(ow, binaryVal('sub', b.v, wide(ow) ? 1n : 1, ow, ow)));
        if (isC(a)) {
          const x = this.bin('leu', b, a);
          if (isC(x) || x.op !== 'leu') return this.not(x);
          [a, b] = [x.b!, x.a!];
          return this.node('ltu', 1, binaryVal('ltu', a.v, b.v, a.w, 1), 1, a, b, null, 0);
        }
        if (a.op === 'zext' && b.op === 'zext' && a.a!.w === b.a!.w) return this.bin(op, a.a!, b.a!);
        break;
      case 'leu':
        if (a === b || (isC(a) && isZero(a.v))) return this.constant(1, 1);
        if (isC(a)) return this.bin('ltu', this.constant(ow, binaryVal('sub', a.v, wide(ow) ? 1n : 1, ow, ow)), b);
        if (kb && below(a.can) <= b.v) return this.constant(1, 1);
        if (kb && ow <= EXACT) {
          const c = Number(b.v);
          const most = this.most(a);
          if (most <= c) return this.constant(1, 1);
          if (this.least(a) > c) return zero();
          // x + k at most c, where the sum cannot be too large for its width, as x at most c - k
          if (a.op === 'add' && isC(a.b!) && this.most(a.a!) + Number(a.b!.v) < 2 ** ow) return this.bin('leu', a.a!, this.constant(ow, binaryVal('sub', b.v, a.b!.v, ow, ow)));
        }
        if (kb && a.op === 'zext') return this.bin('leu', a.a!, this.constant(a.a!.w, b.v));
        if (a.op === 'zext' && b.op === 'zext' && a.a!.w === b.a!.w) return this.bin(op, a.a!, b.a!);
        break;
      case 'lts': case 'les':
        if (a === b) return this.constant(1, op === 'les' ? 1 : 0);
        break;
    }
    const v = binaryVal(op, a.v, b.v, ow, w);
    return this.node(op, w, v, this.canOf(op, a, b, w), a, b, null, 0);
  }

  // x at most c, or x = c + 1: x at most c + 1. And x more than c, and x not c + 1: x more than c + 1.
  private nextTo(a: Node, b: Node, order: 'leu' | 'ltu', equal: 'eq' | 'ne'): Node | null {
    if (a.op !== order || b.op !== equal || !isC(b.b!)) return null;
    const [x, c] = order === 'leu' ? [a.a!, a.b!] : [a.b!, a.a!];
    if (!isC(c) || x !== b.a || isZero(b.b!.v) || c.v !== binaryVal('sub', b.b!.v, wide(x.w) ? 1n : 1, x.w, x.w)) return null;
    return order === 'leu' ? this.bin('leu', x, b.b!) : this.bin('ltu', b.b!, x);
  }

  // The sign of x - y xor whether that difference is too large for its width: whether x is less than y as signed numbers.
  // (Too large: x and y have different signs, and so have x and the difference.)
  private less(sign: Node, over: Node): Node | null {
    if (sign.op !== 'slice' || over.op !== 'and') return null;
    const d = sign.a!;
    const n = d.w - 1;
    if (sign.n !== n) return null;
    for (const [p, q] of [[over.a!, over.b!], [over.b!, over.a!]]) {
      // q: the signs of x and of the difference; p: those of x and y, where y may be a constant.
      if (q.op !== 'xor' || (q.a !== sign && q.b !== sign)) continue;
      const s = q.a === sign ? q.b! : q.a!;
      if (s.op !== 'slice' || s.n !== n || s.a!.w !== d.w) continue;
      const x = s.a!;
      const y = this.bin('sub', x, d);
      if (this.same(p, this.bin('xor', s, this.slice(y, n, 1)))) return this.bin('lts', x, y);
    }
    return null;
  }

  // An operation on values of more than 64 bits, by their halves.
  private halves(op: I.BinOp, l: Node, r: Node): Node {
    const { w } = l;
    if (op === 'shl' || op === 'shr') {
      r = this.value(r); // (at one place of the program mostly the same)
      const n = r.v >= w ? w : Number(r.v);
      if (n === 0) return l;
      if (n === w) return this.constant(w, 0);
      return op === 'shr' ? this.zext(this.slice(l, n, w - n), w) : this.cat(this.slice(l, 0, w - n), this.constant(n, 0));
    }
    if (op === 'mul' || op === 'divu' || op === 'remu' || op === 'sar' || op === 'lts' || op === 'les') throw new Stop(`${op} of values of more than 64 bits`);
    const [a, b, c, d] = [this.low(l), this.high(l), this.low(r), this.high(r)];
    switch (op) {
      case 'and': case 'or': case 'xor': return this.pair(this.bin(op, b, d), this.bin(op, a, c), w);
      case 'eq': return this.bin('and', this.bin('eq', a, c), this.bin('eq', b, d));
      case 'ne': return this.bin('or', this.bin('ne', a, c), this.bin('ne', b, d));
      case 'ltu': case 'leu': return this.bin('or', this.bin('ltu', b, d), this.bin('and', this.bin('eq', b, d), this.bin(op, a, c)));
      default: {
        const lo = this.bin(op, a, c);
        const carry = this.zext(op === 'add' ? this.bin('ltu', lo, a) : this.bin('ltu', a, c), w - 64);
        return this.pair(this.bin(op, this.bin(op, b, d), carry), lo, w);
      }
    }
  }

  private canOf(op: I.BinOp, a: Node, b: Node, w: number): Val {
    const all = maskV(w);
    switch (op) {
      case 'and': return andV(a.can, b.can);
      case 'or': case 'xor': return orV(a.can, b.can);
      case 'add': case 'mul': {
        const x = below(a.can);
        const y = below(b.can);
        // (A number that is not exact here is above any of 32 bits.)
        const most = typeof x === 'number' && typeof y === 'number' ? (op === 'add' ? x + y : x * y) : op === 'add' ? big(x) + big(y) : big(x) * big(y);
        return most <= all ? below(most) : all;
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
    if (!this.within(x.n, x.a!, bytes)) return null;
    const v = toVal(big(x.v) | (big(y.v) << BigInt(n)), bytes * 8);
    return this.zext(this.load(x.n, x.a!, bytes, v), lo.w);
  }

  // Whether node y is x + n.
  private follows(x: Node, y: Node, n: number): boolean {
    return x.w === y.w && this.same(this.bin('add', x, this.constant(x.w, n)), y);
  }

  // Whether `bytes` elements of a memory from index `at` are there, which a test shows.
  private within(mem: number, at: Node, bytes: number): boolean {
    const last = this.d.mems[mem].size - bytes;
    // (The indices after `at` must not wrap at its width either.)
    const most = Math.min(last, at.w > 32 ? last : 2 ** at.w - bytes);
    if (most < 0) return false;
    if (isC(at)) return at.v <= most;
    let c = this.bin('leu', at, this.constant(at.w, most));
    if (isZero(c.v)) return false;
    // (For elements after x, x is tested: one test then shows it for several of them.)
    if (!isC(c) && at.op === 'add' && isC(at.b!) && at.b!.v < most) {
      const x = this.bin('leu', at.a!, this.constant(at.w, most - Number(at.b!.v)));
      if (!isZero(x.v)) c = x;
    }
    this.truth(c, true);
    return true;
  }

  private load(mem: number, at: Node, bytes: number, v: Val): Node {
    const before = this.nodes;
    const w = this.d.mems[mem].width * bytes;
    const x = this.node('load', w, v, maskV(w), at, null, null, mem, this.version[mem], bytes);
    if (x.id >= before) this.act({ k: 'load', node: x });
    return x;
  }

  // ----- tests -----

  // Whether a condition holds: known, or as recorded and from here on tested.
  truth(c: Node, guard = false): boolean {
    if (isC(c)) return !isZero(c.v);
    const holds = !isZero(c.v);
    if (c.w !== 1) return this.truth(this.bin('ne', c, this.constant(c.w, 0)), guard);
    // One that shows more than an earlier one of the step about the same number takes its place.
    if (guard && !this.trying && c.op === 'leu' && isC(c.b!)) {
      const by = c.a!.mostBy;
      if (by?.k === 'test' && by.guard && by.step === this.step && by.holds && by.cond.op === 'leu' && by.cond.a === c.a) {
        by.cond = c;
        this.testing = by;
        this.learn(c, c.v);
        this.testing = null;
        return holds;
      }
    }
    const test: Test = { k: 'test', cond: c, holds, step: this.step, guard, needed: false };
    this.act(test);
    this.testing = test;
    this.learn(c, c.v);
    this.testing = null;
    return holds;
  }

  // The tests of the step that others show too are left out.
  private spare(): void {
    const { acts } = this;
    // Whether a test other than t has shown something.
    const other = (by: Act | null, t: Test): boolean => {
      if (by === t || by === MIXED) return false;
      if (by?.k === 'test') by.needed = true;
      return true;
    };
    let n = this.first;
    for (let i = n; i < acts.length; i++) {
      const t = acts[i];
      if (t.k === 'test' && !t.guard && !t.needed) {
        const { op, a, b } = t.cond;
        const [x, c] = a && b && isC(b) ? [a, b] : a && b && isC(a) ? [b, a] : [null, null];
        if (x && c && x.w <= EXACT) {
          const k = Number(c.v);
          if ((op === 'eq' || op === 'ne') && x.shown && other(x.by, t)) continue;
          if (op === 'leu' || op === 'ltu') {
            // The test asks whether x is at most k (leu), or more than k (ltu).
            if ((op === 'leu') === t.holds ? x.most <= k && other(x.mostBy, t) : x.least > k && other(x.leastBy, t)) continue;
          }
        }
      }
      acts[n++] = t;
    }
    acts.length = n;
  }

  // The value of a node: known, or as recorded and from here on tested.
  value(x: Node): Node {
    if (isC(x)) return x;
    if (x.w > 64) return this.pair(this.value(this.high(x)), this.value(this.low(x)), x.w);
    const v = this.constant(x.w, x.v);
    const acts = this.acts.length;
    this.truth(this.bin('eq', x, v));
    // (The test may be one of what x is made of.)
    if (!x.shown) {
      this.testing = this.acts[acts] ?? MIXED;
      this.learn(x, x.v);
      this.testing = null;
    }
    return v;
  }

  // Notes that x has the value v, and what follows for the nodes that it is made of.
  private learn(x: Node, v: Val): void {
    if (isC(x) || x.shown) return;
    x.shown = this.constant(x.w, v);
    x.by = this.testing;
    this.learned.push(x);
    const one = x.w === 1 && !isZero(v);
    switch (x.op) {
      case 'pair': this.learn(x.a!, big(v) & maskB(64)); this.learn(x.b!, toVal(big(v) >> 64n, x.w - 64)); break;
      case 'zext': this.learn(x.a!, fit(v, x.a!.w)); break;
      case 'shl': {
        // (Of the bits that the shift leaves nothing of, nothing is known.)
        const n = isC(x.b!) ? Number(x.b!.v) : x.w;
        if (n < x.w && isZero(shrV(x.a!.can, x.w - n))) this.learn(x.a!, shrV(v, n));
        break;
      }
      case 'load':
        // Of several elements: each.
        if (x.bytes > 1 && x.at === this.version[x.n]) for (let i = 0; i < x.bytes; i++) this.learn(this.load(x.n, this.bin('add', x.a!, this.constant(x.a!.w, i)), 1, fit(shrV(v, 8 * i), 8)), fit(shrV(v, 8 * i), 8));
        break;
      case 'eq': case 'ne':
        if (one === (x.op === 'eq') && isC(x.b!)) this.learn(x.a!, x.b!.v);
        else if (isC(x.b!) && x.a!.w <= EXACT) {
          const y = x.a!;
          const k = Number(x.b!.v);
          if (k === y.least) this.bound(y, k + 1, Infinity, y.leastBy);
          else if (k === y.most) this.bound(y, 0, k - 1, y.mostBy);
        }
        break;
      case 'and': if (one) { this.learn(x.a!, 1); this.learn(x.b!, 1); } break;
      case 'leu': case 'ltu': {
        const [y, k] = isC(x.b!) ? [x.a!, x.b!] : [x.b!, x.a!];
        if (!isC(k) || y.w > EXACT) break;
        if ((x.op === 'leu') === one) this.bound(y, 0, Number(k.v)); else this.bound(y, Number(k.v) + 1, Infinity);
        break;
      }
      case 'slice': {
        // The highest bits.
        const y = x.a!;
        if (y.w > EXACT || x.n + x.w !== y.w) break;
        this.bound(y, Number(v) * 2 ** x.n, (Number(v) + 1) * 2 ** x.n - 1);
        break;
      }
      case 'xor': if (isC(x.b!)) this.learn(x.a!, xorV(v, x.b!.v)); break;
      case 'add': if (isC(x.b!)) this.learn(x.a!, binaryVal('sub', v, x.b!.v, x.w, x.w)); break;
      case 'or':
        if (isZero(v) || isZero(andV(x.a!.can, x.b!.can))) { this.learn(x.a!, andV(v, x.a!.can)); this.learn(x.b!, andV(v, x.b!.can)); }
        break;
    }
  }

  // Notes that x is at least `least` and at most `most`, and what follows for the nodes that it is made of. `using`: the
  // test that has shown something else that this follows from.
  private bound(x: Node, least: number, most: number, using: Act | null = null): void {
    if (isC(x) || x.w > EXACT) return;
    const by = using?.k === 'test' && using !== this.testing && using.step === this.step ? MIXED : using === MIXED ? MIXED : this.testing;
    if (least <= x.least && least === 0 ? most > x.most : least < x.least && most > x.most) return;
    this.bounded.push([x, x.least, x.most, x.leastBy, x.mostBy]);
    if (least > 0 && least >= x.least) { x.least = least; x.leastBy = by; }
    if (most <= x.most) { x.most = most; x.mostBy = by; }
    const all = 2 ** x.w;
    most = Math.min(most, all - 1);
    if (x.op === 'zext') this.bound(x.a!, least, most, using);
    if (x.op === 'add' && isC(x.b!)) {
      const k = Number(x.b!.v);
      if (least >= k) this.bound(x.a!, least - k, most - k, using);
      else if (most < k) this.bound(x.a!, least - k + all, most - k + all, using);
    }
    if (x.op === 'slice' && x.n === 0 && x.a!.w <= EXACT) this.bound(x.a!, 0, 2 ** x.a!.w - all + most, using);
  }

  // The most that a value can be, and the least.
  private most(x: Node, deep = 0): number {
    if (isC(x)) return Number(x.v);
    let { most } = x;
    if (deep > DEEP || x.w > EXACT) return most;
    const of = (y: Node): number => this.most(y, deep + 1);
    const all = 2 ** x.w;
    switch (x.op) {
      case 'zext': most = Math.min(most, of(x.a!)); break;
      case 'and': most = Math.min(most, of(x.a!), of(x.b!)); break;
      case 'or': most = Math.min(most, of(x.a!) + of(x.b!)); break;
      case 'slice': most = Math.min(most, x.n === 0 ? this.mostOfLow(x.a!, x.w, deep + 1) : Math.floor(of(x.a!) / 2 ** x.n)); break;
      case 'shl': if (isC(x.b!)) { const y = of(x.a!) * 2 ** Number(x.b!.v); if (y < all) most = Math.min(most, y); } break;
      case 'add': {
        const y = of(x.a!);
        const k = of(x.b!);
        if (y + k < all) most = Math.min(most, y + k);
        else if (isC(x.b!) && this.least(x.a!, deep + 1) + k >= all) most = Math.min(most, y + k - all);
        break;
      }
    }
    return most;
  }
  // The most that the low w bits of a value can be.
  private mostOfLow(x: Node, w: number, deep: number): number {
    if (w >= x.w) return this.most(x, deep);
    const low = Number(below(fit(x.can, w)));
    if (deep > DEEP || x.w > EXACT) return low;
    const whole = this.most(x, deep);
    if (whole <= low) return whole;
    switch (x.op) {
      case 'zext': return Math.min(low, this.mostOfLow(x.a!, w, deep + 1));
      case 'or': return Math.min(low, this.mostOfLow(x.a!, w, deep + 1) + this.mostOfLow(x.b!, w, deep + 1));
      case 'shl': {
        const n = isC(x.b!) ? Number(x.b!.v) : -1;
        return n < 0 ? low : n >= w ? 0 : Math.min(low, this.mostOfLow(x.a!, w - n, deep + 1) * 2 ** n);
      }
    }
    return low;
  }
  private least(x: Node, deep = 0): number {
    if (isC(x)) return Number(x.v);
    let { least } = x;
    if (deep > DEEP || x.w > EXACT) return least;
    if (x.op === 'zext') least = Math.max(least, this.least(x.a!, deep + 1));
    if (x.op === 'or') least = Math.max(least, this.least(x.a!, deep + 1), this.least(x.b!, deep + 1));
    if (x.op === 'add' && isC(x.b!)) {
      const k = Number(x.b!.v);
      const all = 2 ** x.w;
      const y = this.least(x.a!, deep + 1);
      if (y + k >= all) least = Math.max(least, y + k - all);
      else if (this.most(x.a!, deep + 1) + k < all) least = Math.max(least, y + k);
    }
    return least;
  }

  // ----- the state -----

  private know(slot: number, x: Node): Node {
    if (!this.state[slot]) this.slots.push(slot);
    return this.state[slot] = x;
  }

  // What the path finds at a place of the state: as recorded, where that is always the same.
  private found(slot: number, x: Node): Node {
    this.starts.set(slot, x);
    this.know(slot, x);
    return this.host.steady.found(slot, x.v) ? this.value(x) : x;
  }

  reg(slot: number): Node {
    const x = this.state[slot];
    if (x) return x.shown ?? x;
    const w = this.d.regs[slot].width;
    const v = this.from.reg(slot);
    if (w <= 64) return this.found(slot, this.node('reg', w, v, maskV(w), null, null, null, slot));
    const half = (bits: number, at: number): Node => this.node('reg', bits, toVal((big(v) >> BigInt(64 * at)) & maskB(bits), bits), maskV(bits), null, null, null, slot, at);
    return this.know(slot, this.pair(half(w - 64, 1), half(64, 0), w));
  }

  private element(mem: number, index: number): Val {
    return this.stored[mem]?.get(index) ?? this.from.mem(mem, index);
  }

  private static cell(mem: number, index: number, regs: number): number {
    return regs + mem * CELLS + index;
  }

  read(mem: number, at: Node): Node {
    const { size, width } = this.d.mems[mem];
    if (isC(at)) {
      if (at.v >= size) return this.constant(width, 0);
      if (size <= CELLS) {
        const i = Number(at.v);
        const slot = Recorder.cell(mem, i, this.d.regs.length);
        const x = this.state[slot];
        if (x) return x.shown ?? x;
        const y = this.node('cell', width, this.element(mem, i), maskV(width), null, null, null, mem, i);
        return width <= 64 ? this.found(slot, y) : this.know(slot, y);
      }
    } else {
      const fits = 2 ** at.w <= size;
      if (!fits) {
        const inside = this.bin('ltu', at, this.constant(at.w, size));
        if (!this.truth(inside, true)) return this.constant(width, 0);
      }
      // (An element that the path has written is in the state, not yet in the memory.)
      if (size <= CELLS && this.wrote[mem]) return this.read(mem, this.value(at));
    }
    // The step's own writes, the last first.
    for (let k = this.writes.length - 1; k >= 0; k--) {
      const x = this.writes[k];
      if (x.mem === mem && this.equal(x.at, at)) return this.now(x.value);
    }
    const held = this.holding(mem)?.get(placeKey(at));
    if (held) return this.now(held.value);
    const i = Number(at.v);
    if (isC(at) && this.host.programAt[mem] !== null && this.host.relies(mem, i)) return this.constant(width, this.element(mem, i));
    const x = this.load(mem, at, 1, this.element(mem, i));
    this.holding(mem)?.set(placeKey(at), { at, value: x });
    // What is at a place that the path's own start gives is most often the program: its value is tested.
    return isC(at) && !isC(x) && x.op === 'load' && !this.host.bytes.found(mem, i, x.v) ? this.value(x) : x;
  }

  // Whether two indices are equal: known, or as recorded and from here on tested.
  private equal(x: Node, y: Node): boolean {
    if (x.w !== y.w) { const w = Math.max(x.w, y.w); return this.equal(this.zext(x, w), this.zext(y, w)); }
    if (this.same(x, y)) return true;
    if (apart(x, y)) return false;
    return this.truth(this.bin('eq', x, y));
  }

  // What the path knows of the elements of a memory from having read or written them, by their indices. Not for a memory of
  // bytes, whose neighbours are read and written together (`joined`, `gathered`).
  private holding(mem: number): Map<number | string, { at: Node; value: Node }> | null {
    return this.d.mems[mem].width === 8 ? null : (this.holds[mem] ??= new Map());
  }

  // Where a write of an element of a memory goes; null when there is no such element.
  place(mem: number, at: Node): Node | null {
    const { size } = this.d.mems[mem];
    if (size <= CELLS) at = this.value(at);
    if (isC(at)) return at.v < size ? at : null;
    return 2 ** at.w <= size || this.truth(this.bin('ltu', at, this.constant(at.w, size)), true) ? at : null;
  }

  write(mem: number, at: Node, value: Node): void {
    if (this.host.programAt[mem] !== null) throw new Stop('a write of a program');
    if (this.d.mems[mem].size <= CELLS) {
      this.wrote[mem] = true;
      this.put(Recorder.cell(mem, Number(at.v), this.d.regs.length), value);
    } else this.writes.push({ mem, at, value });
  }

  put(slot: number, x: Node): void {
    this.know(slot, x);
    this.host.steady.written(slot, isC(x) ? x.v : null);
    this.written.push([slot, x]);
  }

  // The end of a step: its writes of memories, made.
  private commit(): void {
    this.commitWrites();
    this.spare();
    this.first = this.acts.length;
  }
  private commitWrites(): void {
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
          if (whole && this.within(mem, at, n)) { value = whole; break; }
        }
      }
      stores.push({ k: 'store', mem, at, value, bytes: n });
      for (let j = 0; j < n; j++) (this.stored[mem] ??= new Map()).set(Number(ws[i + j].at.v), ws[i + j].value.v);
      i += n;
    }
    // (The tests and loads that the stores need come before them all.)
    this.acts.push(...stores);
    for (const { mem, at, value } of ws) {
      this.version[mem]++;
      const holds = this.holding(mem);
      if (!holds) continue;
      // Of an element that may be the written one, nothing is known any more.
      for (const [k, x] of holds) if (!apart(x.at, at)) holds.delete(k);
      holds.set(placeKey(at), { at, value });
    }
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

  local(slot: number, f: Frame): Node {
    const x = f.locals[slot];
    // (In the loop's own routine, a local that no step has written may hold what came before the loop.)
    if (x === undefined) throw new Stop('a local of the routine read');
    return x === null ? this.constant(f.widths[slot], 0) : x.shown ?? x;
  }

  signal(slot: number, w: number): Node {
    if (w > 64) throw new Stop('a signal of more than 64 bits');
    return this.node('sig', w, toVal(this.from.sig(slot), w), maskV(w), null, null, null, slot);
  }

  look(table: number, w: number, at: Node): Node {
    const { values } = this.d.tables[table];
    const v = at.v < values.length ? values[Number(at.v)] : 0n;
    if (isC(at)) return this.constant(w, v);
    if (2 ** at.w > values.length && !this.truth(this.bin('ltu', at, this.constant(at.w, values.length)), true)) return this.constant(w, 0);
    return this.node('table', w, toVal(v, w), maskV(w), at, null, null, table);
  }

  part(x: Node, lo: number, w: number): Node {
    return this.slice(x, lo, w);
  }

  // What f gives, or null when it cannot do without a test: then nothing is left of it.
  untested(f: () => Node): Node | null {
    const { nodes } = this;
    const acts = this.acts.length;
    const learned = this.learned.length;
    const bounded = this.bounded.length;
    let x: Node | null = null;
    const { trying } = this;
    this.trying = true;
    try {
      x = f();
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
    }
    this.trying = trying;
    if (x && !this.acts.slice(acts).some((a) => a.k === 'test')) return x;
    this.acts.length = acts;
    for (const y of this.learned.splice(learned)) { y.shown = null; y.by = null; }
    for (const [y, least, most, leastBy, mostBy] of this.bounded.splice(bounded).reverse()) { y.least = least; y.most = most; y.leastBy = leastBy; y.mostBy = mostBy; }
    for (const x of this.keyed.splice(nodes)) if (x !== undefined) buckets[x] = buckets[x]!.next;
    return null;
  }

  // Before a call of a fn that reads registers: they have the values that they had, and the machine has them too.
  readable(slots: number[]): void {
    for (const slot of slots) {
      this.value(this.reg(slot));
      if (this.written.some((x) => x[0] === slot)) throw new Stop('a fn called that reads a register that the path writes');
    }
  }

  // A call of a fn, whose result is v.
  result(fn: number, w: number, args: Node[], v: Val): Node {
    const parts = args.flatMap((x) => (x.w > 64 ? [this.low(x), this.high(x)] : [this.now(x)]));
    const before = this.nodes;
    const half = (bits: number, at: number): Node => this.node('call', bits, toVal((big(v) >> BigInt(64 * at)) & maskB(bits), bits), maskV(bits), null, null, null, fn, at, 0, parts);
    const halves = w > 64 ? [half(64, 0), half(w - 64, 1)] : [half(w, 0)];
    if (this.nodes > before) this.act({ k: 'call', halves });
    return w > 64 ? this.pair(halves[1], halves[0], w) : halves[0];
  }

  instruction(fn: number, w: number, args: Node[], v: Val): Node {
    return this.node('inst', w, v, maskV(w), null, null, null, fn, 0, 0, args.map((x) => x.shown ?? x));
  }

  // `of` gives the fn's value for constants.
  tabled(fn: number, w: number, args: Node[], v: Val, of: (args: Node[]) => Val): Node {
    args = args.map((x) => x.shown ?? x);
    const { bits, values } = this.host.steady.reads(fn, args, of);
    if (bits.length === 0) return this.constant(w, v);
    if (bits !== ALL_BITS && bits.length <= FEW_BITS && w === 1) {
      const from = (n: number, at: number): Node => {
        if (n === bits.length) return this.constant(1, values[at]);
        const [arg, bit] = bits[n];
        return this.mux(this.slice(args[arg], bit, 1), from(n + 1, at + 2 ** n), from(n + 1, at));
      };
      return from(0, 0);
    }
    // (Bits of the arguments that make no difference need not be known.)
    const masks = args.map(() => 0);
    if (bits !== ALL_BITS) {
      for (const [arg, bit] of bits) masks[arg] += 2 ** bit;
      args = args.map((x, i) => (isC(x) || masks[i] === Number(maskV(x.w)) ? x : this.bin('and', x, this.constant(x.w, masks[i]))));
    }
    return this.node('fn', w, v, maskV(w), null, null, null, fn, 0, 0, args);
  }
}

// The expressions and statements of a Design as functions that do them on nodes, each made when it is first needed.
type Get = (r: Recorder, f: Frame) => Node;
type Run = (r: Recorder, f: Frame) => boolean; // whether it returns
type Called = { run: Run; own: boolean; memo: Map<number | string, Node>; bits: number }; // see `called`

const codeOf = new WeakMap<PathHost, Code>();
class Code {
  private readonly host: PathHost;
  private readonly d: I.Design;
  private readonly fns: (Called | undefined)[] = [];
  private readonly procs: (Run | undefined)[] = [];
  private readonly loops = new Map<PathLoop, { keys: Get[]; ends: Get[]; until: Get | null; body: Run }>();

  constructor(host: PathHost) {
    this.host = host;
    this.d = host.design;
  }

  static of(host: PathHost): Code {
    let c = codeOf.get(host);
    if (!c) codeOf.set(host, c = new Code(host));
    return c;
  }

  loop(l: PathLoop): { keys: Get[]; ends: Get[]; until: Get | null; body: Run } {
    let x = this.loops.get(l);
    if (!x) {
      const { until, body } = l.loop;
      this.loops.set(l, x = { keys: l.keys.map((e) => this.expr(e)), ends: l.ends.map((e) => this.expr(e)), until: until ? this.expr(until) : null, body: this.block(body) });
    }
    return x;
  }

  private expr(e: I.Expr): Get {
    const { w } = e;
    switch (e.k) {
      case 'const': { const x = constant(w, e.v); return () => x; }
      case 'reg': { const { slot } = e; return (r) => r.reg(slot); }
      case 'local': { const { slot } = e; return (r, f) => r.local(slot, f); }
      case 'sig': {
        const { slot } = e;
        const s = this.host.sigs[slot];
        if (typeof s === 'bigint') { const x = constant(w, s); return () => x; }
        return (r) => r.signal(slot, w);
      }
      case 'mem': { const { slot } = e; const at = this.expr(e.index); return (r, f) => r.read(slot, at(r, f)); }
      case 'table': { const { table } = e; const at = this.expr(e.index); return (r, f) => r.look(table, w, at(r, f)); }
      case 'slice': {
        const { lo } = e;
        if (e.e.k === 'reg') { const { slot } = e.e; return (r) => r.part(r.reg(slot), lo, w); }
        if (e.e.k === 'local') { const { slot } = e.e; return (r, f) => r.part(r.local(slot, f), lo, w); }
        const x = this.expr(e.e);
        return (r, f) => r.part(x(r, f), lo, w);
      }
      case 'not': { const x = this.expr(e.e); return (r, f) => r.not(x(r, f)); }
      case 'neg': { const zero = constant(w, 0); const x = this.expr(e.e); return (r, f) => r.bin('sub', zero, x(r, f)); }
      case 'zext': { const x = this.expr(e.e); return (r, f) => r.zext(x(r, f), w); }
      case 'sext': { const x = this.expr(e.e); return (r, f) => r.sext(x(r, f), w); }
      case 'cat': {
        const parts = e.parts.map((x) => this.expr(x));
        return (r, f) => {
          let x = parts[0](r, f);
          for (let i = 1; i < parts.length; i++) x = r.cat(x, parts[i](r, f));
          return x;
        };
      }
      case 'mux': {
        const c = this.expr(e.c);
        const t = this.expr(e.t);
        const o = this.expr(e.f);
        if (heavy(e.t) || heavy(e.f)) return (r, f) => (r.truth(c(r, f)) ? t : o)(r, f);
        return (r, f) => {
          const x = c(r, f);
          if (isC(x)) return (isZero(x.v) ? o : t)(r, f);
          const y = t(r, f);
          return r.mux(r.now(x), y, o(r, f));
        };
      }
      case 'bin': {
        const { op } = e;
        const x = this.expr(e.l);
        // (Most operands on the right are constants, and most values compared with them are, in a path.)
        if (e.r.k === 'const') {
          const y = constant(e.r.w, e.r.v);
          if (op !== 'eq' && op !== 'ne') return (r, f) => r.bin(op, x(r, f), y);
          const [same, other] = [constant(1, op === 'eq' ? 1 : 0), constant(1, op === 'eq' ? 0 : 1)];
          return (r, f) => { const l = x(r, f); return isC(l) ? (l.v === y.v ? same : other) : r.bin(op, l, y); };
        }
        const y = this.expr(e.r);
        if (w === 1 && (op === 'and' || op === 'or')) {
          // Neither operand changes anything, so the second is needed only when the first does not decide.
          const decides = op === 'or';
          const decided = constant(1, decides ? 1 : 0);
          const much = heavy(e.r);
          return (r, f) => {
            const l = x(r, f);
            if (isC(l) ? !isZero(l.v) === decides : much && r.truth(l) === decides) return decided;
            return r.bin(op, r.now(l), y(r, f));
          };
        }
        return (r, f) => { const l = x(r, f); return r.bin(op, r.now(l), y(r, f)); };
      }
      case 'call': return this.call(e);
    }
  }

  // A fn: `own` when it reads nothing but its arguments, and then its results so far (`memo`) by its arguments, of `bits`
  // bits together.
  private called(n: number): Called {
    let c = this.fns[n];
    if (!c) {
      const { body, params } = this.d.fns[n];
      let own = true;
      const visit = (e: I.Expr): void => {
        if (e.k === 'reg' || e.k === 'mem' || e.k === 'sig' || (e.k === 'call' && !this.called(e.fn).own)) own = false;
        forChildren(e, visit);
      };
      expressions(body, visit);
      this.fns[n] = c = { run: (r, f) => (c!.run = this.block(body))(r, f), own, memo: new Map(), bits: params.reduce((x, y) => x + y, 0) };
    }
    return c;
  }

  private call(e: I.Expr & { k: 'call' }): Get {
    const r = this.d.fns[e.fn];
    const args = e.args.map((x) => this.expr(x));
    const { length } = args;
    const tabled = this.host.fnAt[e.fn] !== null;
    const widths = r.locals;
    const w = fnWidth(r);
    const zero = constant(w, 0);
    const callee = this.called(e.fn);
    const { own, memo, bits } = callee;
    // What the fn gives for constants.
    const known = (r: Recorder, locals: (Node | null)[]): Node => {
      if (!own) return run(r, locals);
      let key: number | string;
      if (bits <= 52) { key = 0; for (let i = 0; i < length; i++) key = key * 2 ** widths[i] + Number(locals[i]!.v); }
      else { key = ''; for (let i = 0; i < length; i++) key += `${locals[i]!.v},`; }
      let x = memo.get(key);
      if (!x) { x = run(r, locals); if (memo.size < 4096) memo.set(key, x); }
      return x;
    };
    const run = (r: Recorder, locals: (Node | null)[]): Node => {
      const f: Frame = { locals, widths, result: null };
      callee.run(r, f);
      return f.result ?? zero;
    };
    return (r, f) => {
      const locals: (Node | null)[] = new Array(widths.length).fill(null);
      let all = true;
      for (let i = 0; i < length; i++) { const x = args[i](r, f); locals[i] = x; all &&= isC(x); }
      if (all) return known(r, locals);
      if (this.d.fns[e.fn].sameAs) return r.instruction(e.fn, w, locals.slice(0, length) as Node[], known(r, locals.map((x) => x && constant(x.w, x.v))).v);
      const called = this.host.called[e.fn];
      if (!tabled && !called) return run(r, locals);
      if (!tabled && !called!.always) {
        const x = r.untested(() => run(r, [...locals]));
        if (x) return x;
      }
      if (!tabled) r.readable(called!.regs);
      // A tabled fn reads its table; its value here is what its body gives for the values here. So is a called one's.
      const from = locals.slice(0, length) as Node[];
      from.forEach((x, i) => { locals[i] = constant(x.w, x.v); });
      if (!tabled) return r.result(e.fn, w, from, known(r, locals).v);
      return r.tabled(e.fn, w, from, known(r, locals).v, (xs) => { const all = new Array(widths.length).fill(null); xs.forEach((x, i) => { all[i] = x; }); return known(r, all).v; });
    };
  }

  private block(body: I.Stmt[]): Run {
    const list = body.map((s) => this.stmt(s));
    const { length } = list;
    if (length === 1) return list[0];
    return (r, f) => {
      for (let i = 0; i < length; i++) if (list[i](r, f)) return true;
      return false;
    };
  }

  private stmt(s: I.Stmt): Run {
    switch (s.k) {
      case 'set': return this.set(s);
      case 'if': {
        const c = this.expr(s.cond);
        const t = this.block(s.then);
        const o = this.block(s.else);
        return (r, f) => (r.truth(c(r, f)) ? t : o)(r, f);
      }
      case 'match': {
        const subject = this.expr(s.subject);
        const arms = new Map<{ body: I.Stmt[] }, Run>(s.arms.map((a) => [a, this.block(a.body)]));
        return (r, f) => {
          const x = subject(r, f);
          const arm = armOf(s, x.v);
          if (!isC(x)) r.value(x);
          return arm ? arms.get(arm)!(r, f) : false;
        };
      }
      case 'for': {
        const until = s.until ? this.expr(s.until) : null;
        const body = this.block(s.body);
        return (r, f) => {
          const w = f.widths[s.local];
          for (let i = s.from; i < s.to; i++) {
            f.locals[s.local] = constant(w, i);
            if (until && r.truth(until(r, f))) return false;
            if (body(r, f)) return true;
          }
          return false;
        };
      }
      case 'proc': {
        const args = s.args.map((x) => this.expr(x));
        const { proc } = s;
        const { body, locals: widths } = this.d.procs[proc];
        return (r, f) => {
          const locals: (Node | null)[] = new Array(widths.length).fill(null);
          for (let i = 0; i < args.length; i++) locals[i] = args[i](r, f);
          (this.procs[proc] ??= this.block(body))(r, { locals, widths, result: null });
          return false;
        };
      }
      case 'return': {
        const value = s.value ? this.expr(s.value) : null;
        return (r, f) => { if (value) f.result = value(r, f); return true; };
      }
    }
  }

  private set(s: I.Stmt & { k: 'set' }): Run {
    const { place: p, lo, w } = s;
    const value = this.expr(s.value);
    // The value to store at a place of pw bits, of which `old` gives those that the statement leaves.
    const merged = (pw: number): ((r: Recorder, value: Node, old: () => Node) => Node) => {
      if (lo === 0 && w === pw) return (_, x) => x;
      const others = constant(pw, maskB(pw) ^ (maskB(w) << BigInt(lo)));
      const by = constant(8, lo);
      return (r, x, old) => { const keep = r.bin('and', old(), others); return r.bin('or', keep, r.bin('shl', r.zext(x, pw), by)); };
    };
    const { slot } = p;
    if (p.k === 'local') {
      let all: boolean | null = null; // whether the whole local is set
      let whole: ReturnType<typeof merged> | null = null;
      return (r, f) => {
        all ??= lo === 0 && w === f.widths[slot];
        if (all) { f.locals[slot] = value(r, f); return false; }
        whole ??= merged(f.widths[slot]); f.locals[slot] = whole(r, value(r, f), () => r.local(slot, f));
        return false;
      };
    }
    if (p.k === 'reg') {
      if (lo === 0 && w === this.d.regs[slot].width) return (r, f) => { r.put(slot, value(r, f)); return false; };
      const whole = merged(this.d.regs[slot].width);
      return (r, f) => { r.put(slot, whole(r, value(r, f), () => r.reg(slot))); return false; };
    }
    const index = this.expr(p.index);
    const whole = merged(this.d.mems[slot].width);
    return (r, f) => {
      const x = value(r, f);
      const at = r.place(slot, index(r, f));
      if (at) r.write(slot, at, whole(r, x, () => r.read(slot, at)));
      return false;
    };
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
  const calls = new Map<number, number>();
  for (const c of all) {
    for (const n of c.calls) {
      const { params } = host.design.fns[n];
      if (!calls.has(n)) calls.set(n, m.import('main', `F${n}`, params.flatMap((w) => typesOf(kindOf(w))), typesOf(kindOf(fnWidth(host.design.fns[n])))));
    }
  }
  const importAll = (names: string[], w: number): void => names.forEach((n, i) => { if (!globals.has(n)) globals.set(n, m.importGlobal('main', n, typesOf(kindOf(w))[i])); });
  for (const c of all) {
    c.sigs.forEach((s) => importAll(host.sigs[s] as string[], host.design.signals[s].width));
  }
  globals.set('changed', m.importGlobal('main', 'changed', T_I64));
  globals.set('mark', m.importGlobal('main', 'mark', T_I32));
  all.forEach((c, i) => {
    const f = m.declare(`p${i}`, [T_I32], [T_I32], `p${i}`);
    m.define(f, c.body(paths[i].loop, (n) => globals.get(n)!, (n) => calls.get(n)!));
  });
  return m.bytes();
}

// Whether a node is the value that a place of the state has at the start of the path.
const isStart = (slot: number, x: Node, regs: number): boolean =>
  (slot < regs ? (x.op === 'pair' ? isStart(slot, x.a!, regs) && x.a!.at === 0 && isStart(slot, x.b!, regs) && x.b!.at === 1 : x.op === 'reg' && x.n === slot) : x.op === 'cell' && regs + x.n * CELLS + x.at === slot);

// A place of the state: a register, or an element of a memory held element by element.
type Place = { slot: number; at: number; bytes: number; store: number; align: number; bits: bigint }; // bits: of `changed`
const placesOf = new WeakMap<PathHost, Map<number, Place>>();
function placeOf(host: PathHost, slot: number): Place {
  let known = placesOf.get(host);
  if (!known) placesOf.set(host, known = new Map());
  let p = known.get(slot);
  if (!p) {
    const { regs, mems } = host.design;
    const i = slot - regs.length;
    const mem = Math.floor(i / CELLS);
    const w = i < 0 ? regs[slot].width : mems[mem].width;
    const k = kindOf(w);
    const eb = i < 0 ? (k === 'i32' ? 4 : 8) : bytesOf(w);
    p = {
      slot,
      at: i < 0 ? host.regAt[slot] : host.memAt[mem] + (i % CELLS) * eb,
      bytes: k === 'pair' ? 16 : eb,
      store: STORE[`${eb}${k === 'pair' ? 'i64' : k}`],
      align: alignOf(eb),
      bits: i < 0 ? host.regClass[slot] : host.memClass[mem],
    };
    known.set(slot, p);
  }
  return p;
}

const near = new DataView(new ArrayBuffer(16)); // where neighbouring constants are put together

// `bytes` bytes at an address that have a value; `early`: at the start of the path too.
type Fixed = { at: number; bytes: number; v: bigint; early: boolean };

class PathCode {
  readonly sigs = new Set<number>(); // the signals that the path reads
  readonly calls = new Set<number>(); // the fns that it calls
  private readonly host: PathHost;
  private readonly d: I.Design;
  private readonly path: Path;
  private readonly tested: number[]; // the steps that have a test, in order
  private readonly fixed = new Map<Act, Fixed>(); // tests that something at a known address has a value
  private b = new Body(1);
  private global: (name: string) => number = () => 0;
  private fn: (n: number) => number = () => 0;
  private count = 0; // the locals that hold nodes made on the way through the whole path
  private exit = 0; // the exit being made (0: none; the first is 1)
  private from = 0; // the locals among `count` that were made before the first test of the exit's step
  // The state at the start of a step, or at the path's end: the places that the path writes, in the order of their
  // addresses, and the node that each holds there (null: what it holds at the start of the path).
  private readonly places: Place[];
  private readonly held: (Node | null)[];
  private readonly rank = new Map<number, number>(); // by slot, the place's number among them
  private done = 0; // how many of the path's writes `held` has
  private top: object = {}; // the start of the path's code

  constructor(host: PathHost, path: Path) {
    this.host = host;
    this.d = host.design;
    this.path = path;
    const slots = new Set<number>();
    for (const w of path.writes) slots.add(w[0]);
    this.places = [...slots].map((slot) => placeOf(host, slot)).sort((x, y) => x.at - y.at);
    this.places.forEach((p, i) => this.rank.set(p.slot, i));
    this.held = this.places.map(() => null);
    const tested = new Set<number>();
    const main = (x: Node): void => {
      x.live = true;
      if (x.uses++ > 0) return;
      if (x.op === 'sig') this.sigs.add(x.n);
      if (x.op === 'call') this.calls.add(x.n);
      each(x, main);
    };
    for (const a of path.acts) {
      if (a.k === 'test') {
        const fixed = this.fixedOf(a);
        if (fixed) this.fixed.set(a, fixed); else main(a.cond);
        tested.add(fixed?.early ? 0 : a.step);
      } else if (a.k === 'store') { if (!isC(a.at)) main(a.at); if (!isC(a.value)) main(a.value); }
    }
    this.stateAt(path.steps);
    for (const x of this.held) if (x && !isC(x)) main(x);
    this.tested = [...tested].sort((x, y) => x - y);
    const once = (x: Node): void => {
      if (x.live) return;
      x.live = true;
      if (x.op === 'sig') this.sigs.add(x.n);
      if (x.op === 'call') this.calls.add(x.n);
      each(x, once);
    };
    this.stateAt(0);
    for (const s of this.tested) {
      const from = this.done;
      this.stateAt(s);
      for (let i = from; i < this.done; i++) {
        const x = this.held[this.rank.get(path.writes[i][0])!];
        if (x && !isC(x)) once(x);
      }
    }
  }

  private fixedOf(a: Test): Fixed | null {
    const c = a.cond;
    let x = c;
    let v = a.holds ? 1n : 0n;
    if (c.op === 'eq' || c.op === 'ne') {
      if ((c.op === 'eq') !== a.holds || !isC(c.b!)) return null;
      x = c.a!;
      v = big(c.b!.v);
    } else if (c.op === 'xor' && isC(c.b!)) { x = c.a!; v ^= 1n; }
    if (x.op === 'load') {
      if (x.bytes !== 1 || this.d.mems[x.n].width !== 8 || !isC(x.a!) || this.host.bytes.changes(x.n, Number(x.a!.v))) return null;
      return { at: this.host.memAt[x.n] + Number(x.a!.v), bytes: 1, v, early: x.at === 0 };
    }
    if (x.op !== 'reg' && x.op !== 'cell') return null;
    const p = placeOf(this.host, x.op === 'reg' ? x.n : this.d.regs.length + x.n * CELLS + x.at);
    return p.bytes > 8 ? null : { at: p.at, bytes: p.bytes, v, early: false };
  }

  // Makes `held` the state at the start of a step, or at the path's end.
  private stateAt(step: number): void {
    const { writes, before } = this.path;
    if (before[step] < this.done) { this.done = 0; this.held.fill(null); }
    for (; this.done < before[step]; this.done++) {
      const [slot, x] = writes[this.done];
      this.held[this.rank.get(slot)!] = isStart(slot, x, this.d.regs.length) ? null : x;
    }
  }

  body(l: PathLoop, global: (name: string) => number, fn: (n: number) => number): Body {
    this.global = global;
    this.fn = fn;
    const b = this.b;
    this.top = b.loop();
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
    const groups = new Map<number, Fixed[]>();
    for (const [a, x] of this.fixed) {
      if (a.k !== 'test') continue;
      const g = x.early || a.step === 0 ? -1 : a.step;
      const list = groups.get(g);
      if (list) list.push(x); else groups.set(g, [x]);
    }
    const group = (g: number, step: number): void => {
      const list = groups.get(g);
      if (!list) return;
      groups.delete(g);
      this.bytes(list, () => leave(step));
    };
    group(-1, 0);
    let bits = 0n; // of `changed`, for the stores so far
    const stored = new Map<number, bigint>(); // the same before each step that has tests
    for (const a of this.path.acts) {
      if (a.k === 'load') { if (a.node.live) this.keep(a.node); continue; }
      if (a.k === 'call') {
        // (Of two halves, one may have been called for already, with the same arguments.)
        if (!a.halves.some((x) => x.live && this.at(x) < 0)) continue;
        const { n, args } = a.halves[0];
        const kinds = this.d.fns[n].params.flatMap((w) => typesOf(kindOf(w)));
        args!.forEach((x, i) => { this.gen(x); this.convert(kindOf(x.w), kinds[i] === T_I64 ? 'i64' : 'i32'); });
        b.call(this.fn(n));
        for (const x of [...a.halves].reverse()) {
          this.convert(a.halves.length > 1 ? 'i64' : kindOf(x.w), kindOf(x.w));
          b.set(this.at(x) >= 0 ? this.at(x) : this.hold(x));
        }
        continue;
      }
      if (a.k === 'test') {
        if (!stored.has(a.step)) stored.set(a.step, bits);
        if (this.fixed.has(a)) { group(a.step, a.step); continue; }
        this.gen(a.cond);
        if (a.holds) b.op(0x45); // eqz
        leave(a.step);
        continue;
      }
      bits |= this.host.memClass[a.mem];
      this.address(a.mem, a.at);
      const written = this.host.writtenAt[a.mem];
      const to = written === null ? 0 : b.local(T_I32);
      if (written !== null) b.tee(to);
      this.gen(a.value);
      this.store(a.mem, a.bytes, kindOf(a.value.w));
      if (written !== null) {
        const eb = bytesOf(this.d.mems[a.mem].width);
        markWritten(b, () => b.get(to), eb, written, this.global('mark'));
        if (a.bytes > 1) markWritten(b, () => { b.get(to); b.i32(a.bytes - 1); b.op(0x6a); }, eb, written, this.global('mark'));
      }
    }
    this.stateAt(this.path.steps);
    this.finish(this.path.steps, bits);
    const read = (x: Node): void => {
      if (x.exit !== this.exit) { x.exit = this.exit; x.exitUses = 0; x.exitLs = -1; }
      if (x.exitUses++ > 0 || this.at(x) >= 0) return;
      each(x, read);
    };
    for (const s of this.tested) {
      b.end();
      this.exit++;
      this.from = from.get(s)!;
      this.stateAt(s);
      for (const x of this.held) if (x && !isC(x)) read(x);
      this.finish(s, stored.get(s) ?? 0n);
    }
    // (Every way above has returned.)
    b.op(0x00);
    b.end();
    b.op(0x00);
    return b;
  }

  // Leaves the path after `steps` steps, with the state that `held` has; `bits` of `changed` are set for what has been
  // stored.
  private finish(steps: number, bits: bigint): void {
    const b = this.b;
    const { places, held } = this;
    // Every value is computed before any is written, since they are computed from the state that the path found.
    const put: { p: Place; ls: number; high: number }[] = [];
    for (let i = 0; i < places.length; i++) {
      const x = held[i];
      if (x === null || isC(x)) continue;
      const p = places[i];
      if (x.w > 64) {
        const [ls, high] = [x.a!, x.b!].map((half) => {
          const l = b.local(T_I64);
          this.gen(half);
          this.convert(kindOf(half.w), 'i64');
          b.set(l);
          return l;
        });
        put.push({ p, ls, high });
        continue;
      }
      let ls = this.at(x);
      if (ls < 0) {
        this.gen(x);
        ls = this.at(x);
        if (ls < 0) ls = b.local(typesOf(kindOf(x.w))[0]);
        b.set(ls);
      }
      put.push({ p, ls, high: -1 });
    }
    for (const { p, ls, high } of put) {
      b.i32(0);
      b.get(ls);
      b.mem(p.store, p.align, p.at);
      if (high >= 0) { b.i32(0); b.get(high); b.mem(p.store, p.align, p.at + 8); }
    }
    this.constants(steps);
    for (let i = 0; i < places.length; i++) if (held[i] !== null && places[i].bits && !this.unchanged(i, steps)) bits |= places[i].bits;
    if (bits) {
      b.gget(this.global('changed'));
      b.i64(bits);
      b.op(0x84);
      b.gset(this.global('changed'));
    }
    b.get(0);
    if (steps) { b.i32(steps); b.op(0x6a); }
    if (this.path.again && this.exit === 0) { b.set(0); b.br(this.top); } else b.op(0x0f);
  }

  // Whether what a place is to hold after `steps` steps is a constant that those steps have shown it to hold already.
  private unchanged(i: number, steps: number): boolean {
    const x = this.held[i];
    const start = this.path.starts.get(this.places[i].slot);
    return x !== null && isC(x) && !!start?.shown && start.shown.v === x.v && (start.by === null || (start.by.k === 'test' && start.by.step < steps));
  }

  // Writes the constants among what `held` has: those of neighbouring places together, up to 8 bytes at a time.
  private constants(steps: number): void {
    const b = this.b;
    let start = 0; // the address of the bytes that wait in `near`, and how many they are
    let n = 0;
    const flush = (): void => {
      for (let i = 0; i < n;) {
        const size = n - i >= 8 ? 8 : n - i >= 4 ? 4 : n - i >= 2 ? 2 : 1;
        b.i32(0);
        if (size === 8) {
          const high = near.getInt32(i + 4, true);
          if (high === 0 && near.getInt32(i, true) >= 0) b.i64(near.getInt32(i, true)); else b.i64(near.getBigInt64(i, true));
        } else b.i32(size === 4 ? near.getInt32(i, true) : size === 2 ? near.getUint16(i, true) : near.getUint8(i));
        b.mem(size === 8 ? 0x37 : size === 4 ? 0x36 : size === 2 ? 0x3b : 0x3a, 0, start + i);
        i += size;
      }
      n = 0;
    };
    for (let i = 0; i < this.places.length; i++) {
      const x = this.held[i];
      if (x === null || !isC(x) || this.unchanged(i, steps)) continue;
      const { at, bytes } = this.places[i];
      if (at !== start + n || n + bytes > 8) { flush(); start = at; }
      if (bytes === 16) { near.setBigUint64(0, big(x.v) & maskB(64), true); n = 8; flush(); start = at + 8; near.setBigUint64(0, big(x.v) >> 64n, true); n = 8; continue; }
      if (bytes === 8) near.setBigUint64(n, big(x.v), true);
      else if (bytes === 4) near.setUint32(n, Number(x.v), true);
      else if (bytes === 2) near.setUint16(n, Number(x.v), true);
      else near.setUint8(n, Number(x.v));
      n += bytes;
    }
    flush();
  }

  // Tests that bytes have the values that they had: as few loads as their places allow.
  private bytes(list: Fixed[], leave: () => void): void {
    const b = this.b;
    const at = new Map<number, number>();
    for (const x of list) for (let i = 0; i < x.bytes; i++) at.set(x.at + i, Number((x.v >> BigInt(8 * i)) & 255n));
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

  // The local that holds a node here, or -1.
  private at(x: Node): number {
    if (this.exit === 0) return x.ls;
    if (x.exit === this.exit && x.exitLs >= 0) return x.exitLs;
    return x.ls >= 0 && x.order < this.from ? x.ls : -1;
  }

  private hold(x: Node): number {
    const ls = this.b.local(typesOf(kindOf(x.w))[0]);
    if (this.exit) x.exitLs = ls; else { x.ls = ls; x.order = this.count++; }
    return ls;
  }

  // Computes a node into a local, when none holds it.
  private keep(x: Node): void {
    if (this.at(x) >= 0) return;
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
    if (at >= 0) { this.b.get(at); return; }
    if (x.op === 'call' || (x.op === 'load' && this.exit)) throw new Error(`a ${x.op} that the path did not keep`);
    this.once(x);
    if ((this.exit ? x.exitUses : x.uses) > 1) this.b.tee(this.hold(x));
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
      case 'reg': b.i32(0); b.mem(k === 'i32' ? 0x28 : 0x29, k === 'i32' ? 2 : 3, this.host.regAt[x.n] + 8 * x.at); return;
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
      case 'inst': {
        this.raw(x);
        const { params, result } = this.instructionOf(x);
        if (result === 6 || result === 7) { this.convert(kindOf(params[0]), 'i32'); return; }
        if (result === 1) return;
        // One NAN for all, as the fn gives.
        const number = b.local(result === 32 ? T_F32 : T_F64);
        b.tee(number);
        b.op(result === 32 ? 0xbc : 0xbd);
        this.constant(NAN[result], k);
        b.get(number); b.get(number);
        b.op(result === 32 ? 0x5b : 0x61, 0x1b);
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

  private instructionOf(x: Node): Instruction { return INSTRUCTIONS.get(this.d.fns[x.n].sameAs!)!; }

  // Pushes what an instruction gives, a floating-point number as such. An operand that another such instruction gives for this one
  // alone needs no step through its bits (Code.number, wasm.ts).
  private raw(x: Node): void {
    const { params, code } = this.instructionOf(x);
    x.args!.forEach((y, i) => {
      const w = params[i];
      if (code === 0x67 || code === 0x79) { this.gen(y); return; }
      if (y.op === 'inst' && this.at(y) < 0 && (this.exit ? y.exitUses : y.uses) <= 1) {
        const { result } = this.instructionOf(y);
        if (result === 32 || result === 64) { this.raw(y); return; }
      }
      this.gen(y);
      this.b.op(w === 32 ? 0xbe : 0xbf);
    });
    this.b.op(code);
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
        if (below(r.can) < ow) {
          value();
          this.gen(r);
          this.convert(kindOf(r.w), ok);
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
