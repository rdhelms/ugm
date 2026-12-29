// Loops whose steps do the same to one element of a memory after another, as WebAssembly's vectors of 128 bits compute them:
// four steps at once. The WebAssembly tier (wasm.ts) writes such a loop twice, first as this file has it, for as many whole
// fours of steps as there are, and then as it is, for the steps that are left. Whatever a step does that this file has no way
// for, it leaves to the loop as it is.
//
// Four steps at once do each statement for all four before the next statement. That gives what one step after another gives
// when no step reads or writes an element that another of the four writes. Every element that a step writes, and every one that
// it reads of a memory that the loop writes, is therefore at a place that is the step's number more than a place that does
// not change in the loop; and the code compares these places, before the loop begins, for a distance of 1 to 3.
//
// A value of at most 32 bits is a part of 32 bits of one vector, as in a local of the tier. One of 33 to 64 bits is a part of
// one of two vectors. A condition is a vector whose parts are all 1 bits or all 0 bits.

import { WRITTEN_BLOCK } from './executor.ts';
import type * as I from './ir.ts';
import { INSTRUCTIONS, NAN } from './instructions.ts';
import { forChildren, readBeforeWritten } from './analysis.ts';
import { expressions, statements } from './optimize.ts';
import { alignOf, bytesOf, LOAD, markWritten, maskOf, STORE, T_I32, type Body } from './wasmcode.ts';

const T_V128 = 0x7b;
const FEWEST = 16; // steps of a loop that is written so
const MOST_TURNS = 8; // of a loop inside it, which is written out turn by turn
const GUARDED = 24; // the size from which on statements under a condition are left out when none of the four meets it

const V = {
  load: 0, load32splat: 9, store: 11, const: 12, shuffle: 13, splat8: 15, splat16: 16, splat32: 17, splat64: 18, get32: 27, put32: 28, eq32: 55, ne32: 56, lts32: 57, ltu32: 58, les32: 61, leu32: 62,
  not: 77, and: 78, andnot: 79, or: 80, xor: 81, select: 82, any: 83, load8lane: 84, load16lane: 85, load32lane: 86, load64lane: 87, load32zero: 92, load64zero: 93,
  demote: 94, promote: 95, narrow8: 102, narrow16: 134, widen8: 137, low16: 169, shl32: 171, sar32: 172, shr32: 173, neg32: 161, add32: 174, sub32: 177, mul32: 181, minu32: 183,
  low64s: 199, high64s: 200, low64: 201, high64: 202, shl64: 203, shr64: 205, add64: 206, sub64: 209, mul64: 213, eq64: 214, ne64: 215, lts64: 216, les64: 218,
} as const;

// Of WebAssembly's instructions for one number (instructions.ts), those for the numbers of a vector.
const OF_NUMBERS: ReadonlyMap<string, number> = new Map([
  ['f32.eq', 65], ['f32.ne', 66], ['f32.lt', 67], ['f32.gt', 68], ['f32.le', 69], ['f32.ge', 70],
  ['f64.eq', 71], ['f64.ne', 72], ['f64.lt', 73], ['f64.gt', 74], ['f64.le', 75], ['f64.ge', 76],
  ['f32.ceil', 103], ['f32.floor', 104], ['f32.trunc', 105], ['f32.nearest', 106], ['f32.sqrt', 227],
  ['f32.add', 228], ['f32.sub', 229], ['f32.mul', 230], ['f32.div', 231], ['f32.min', 232], ['f32.max', 233],
  ['f64.ceil', 116], ['f64.floor', 117], ['f64.trunc', 122], ['f64.nearest', 148], ['f64.sqrt', 239],
  ['f64.add', 240], ['f64.sub', 241], ['f64.mul', 242], ['f64.div', 243], ['f64.min', 244], ['f64.max', 245],
]);

// Whether the engine has vectors: a module of one function that makes one.
export const VECTORS: boolean = WebAssembly.validate(new Uint8Array([
  0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 5, 1, 0x60, 0, 1, T_V128, 3, 2, 1, 0, 10, 10, 1, 8, 0, 0x41, 0, 0xfd, V.splat8, 0xfd, 98, 0x0b,
]));

// What the tier gives: the ways to the state, and how it writes a value that does not change in the loop.
export type Lanes = {
  b: Body;
  d: I.Design;
  scalar(e: I.Expr, bits: 32 | 64): void; // pushes the value of e as one of 32 or 64 bits
  pure(fn: number): boolean; // whether what a fn gives depends on its arguments alone
  localAt(local: number): number; // the module's local that holds one of at most 32 bits
  memAt: readonly number[];
  writtenAt: readonly (number | null)[];
  mark: number;
  tableAt: readonly number[];
  noted(places: I.Place[]): void; // notes, for the lazy signals, that these are written
};

class Other extends Error { }

// What a local holds: the vectors, in locals of the module, and, when it is the step's number and more, how much more; or what
// it is in every step. `number`: it is a floating-point number, and where that is no number, its bits are not yet NAN's.
type Value = { at: number[]; more?: I.Expr; number?: boolean } | { v: bigint };
type Made = { at: number[]; number: boolean };
type Gives = Made & { w: number; done: number | null };
type Scope = { locals: Map<number, Value>; widths: readonly number[]; outer: ReadonlySet<number> | null }; // outer: the locals that the loop changes, where the others are the tier's

// Writes the loop's whole fours of steps, from the step that the local `counter` holds on, and leaves in it the first step that
// is not done. `after`: whether a statement outside of the loop reads the local. Returns whether it wrote anything.
export function writeLanes(h: Lanes, s: I.Stmt & { k: 'for' }, widths: readonly number[], counter: number, after: (local: number) => boolean): boolean {
  if (!VECTORS || widths[s.local] > 32 || s.to - s.from < BigInt(FEWEST) || s.to >= 1n << 31n) return false;
  const changed = new Set<number>([s.local]);
  let plain = true;
  statements(s.body, (x) => { if (x.k === 'set') { if (x.place.k === 'local') changed.add(x.place.slot); else if (x.place.k === 'reg') plain = false; } else if (x.k === 'for') changed.add(x.local); else if (x.k === 'proc') plain = false; });
  if (!plain) return false;
  // A step takes nothing from the step before it but what is in memories.
  // (But for sums, below.)
  const sums = sumsOf(s, after);
  const early = readBeforeWritten([{ k: 'set', place: { k: 'local', slot: s.local }, lo: 0, w: widths[s.local], value: { k: 'const', w: widths[s.local], v: 0n } }, ...s.body], [...widths]);
  if ([...changed].some((l) => !sums.has(l) && (early[l] || after(l)))) return false;
  const then = h.b.now();
  try {
    new Writer(h, s, widths, counter, changed, sums).write();
    h.b.release(then.taken);
    return true;
  } catch (e) {
    if (!(e instanceof Other)) throw e;
    h.b.back(then);
    return false;
  }
}

// The locals that every step adds to, or joins with by `or` or `xor`, and that the loop does not read otherwise. The four add
// to sums of their own, which are added when the fours are done.
type Sum = 'add' | 'or' | 'xor';
function sumsOf(s: I.Stmt & { k: 'for' }, after: (local: number) => boolean): Map<number, Sum> {
  const sums = new Map<number, Sum>();
  const uses = new Map<number, number>();
  statements(s.body, (x) => { if (x.k === 'set' && x.place.k === 'local') uses.set(x.place.slot, (uses.get(x.place.slot) ?? 0) + 1); });
  expressions(s.body, function visit(e): void { if (e.k === 'local') uses.set(e.slot, (uses.get(e.slot) ?? 0) + 1); forChildren(e, visit); });
  statements(s.body, (x) => { if (x.k === 'set' && x.place.k === 'local' && uses.get(x.place.slot) === 2 && after(x.place.slot) && addedTo(x)) sums.set(x.place.slot, addedTo(x)!.op); });
  return sums;
}

// What a statement adds to the local that it sets.
function addedTo(s: I.Stmt & { k: 'set' }): { op: Sum; rest: I.Expr } | null {
  const own = (e: I.Expr): boolean => s.place.k === 'local' && e.k === 'local' && e.slot === s.place.slot;
  const go = (e: I.Expr): { op: Sum; rest: I.Expr } | null => {
    if (e.k !== 'bin' || (e.op !== 'add' && e.op !== 'or' && e.op !== 'xor')) return null;
    const { op } = e;
    for (const [x, y] of [[e.l, e.r], [e.r, e.l]]) {
      if (own(x)) return { op, rest: y };
      const more = go(x);
      if (more?.op === op) return { op, rest: { ...e, l: more.rest, r: y } };
    }
    return null;
  };
  return s.lo === 0 && s.w === s.value.w && s.w <= 32 ? go(s.value) : null;
}

const key = (e: I.Expr): string => JSON.stringify(e, (_, v) => (typeof v === 'bigint' ? `${v}n` : v));
const mayReturn = (s: I.Stmt): boolean => { let yes = false; statements([s], (x) => { yes ||= x.k === 'return'; }); return yes; };

class Writer {
  private readonly b: Body;
  private readonly d: I.Design;
  private readonly written = new Set<number>(); // the memories that the loop writes
  // What is computed before the loop: a value in every part of a vector, by its expression, and the places of elements.
  private readonly splats = new Map<string, { e: I.Expr; at: number }>();
  private readonly places = new Map<string, { slot: number; base: I.Expr; at: number; writes: boolean }>();
  private readonly scaled = new Map<number, number>(); // the step's number times the bytes of an element
  private numbers = -1; // a vector of the four steps' numbers
  private readonly sums: ReadonlyMap<number, Sum>;
  private readonly sumAt = new Map<number, number>(); // the vector of the four's own sums
  private readonly scattered = new Set<number>(); // the memories of which it writes elements anywhere
  private readonly works = new Map<number, number>(); // by fn
  private depth = 0;

  private readonly h: Lanes;
  private readonly s: I.Stmt & { k: 'for' };
  private readonly widths: readonly number[];
  private readonly counter: number;
  private readonly changed: ReadonlySet<number>; // the locals that the loop sets

  constructor(h: Lanes, s: I.Stmt & { k: 'for' }, widths: readonly number[], counter: number, changed: ReadonlySet<number>, sums: ReadonlyMap<number, Sum>) {
    this.h = h;
    this.sums = sums;
    this.b = h.b;
    this.d = h.d;
    this.s = s;
    this.widths = widths;
    this.counter = counter;
    this.changed = changed;
    statements(s.body, (x) => { if (x.k === 'set' && x.place.k === 'mem') this.written.add(x.place.slot); });
  }

  private v(op: number): void { this.b.op(0xfd); this.leb(op); }
  private leb(n: number): void { let x = n; do { this.b.op(x > 127 ? (x & 127) | 128 : x); x >>>= 7; } while (x); }
  private at(op: number, align: number, offset: number, lane?: number): void { this.v(op); this.leb(align); this.leb(offset); if (lane !== undefined) this.b.op(lane); }
  private lane(op: number, lane: number): void { this.v(op); this.b.op(lane); }
  private shuffle(from: number[]): void { this.v(V.shuffle); this.b.op(...from.flatMap((x) => [4 * x, 4 * x + 1, 4 * x + 2, 4 * x + 3])); }
  private local(): number { return this.b.local(T_V128); }
  private keep(): number { const at = this.local(); this.b.set(at); return at; }
  private all(v: bigint): void { // the same 32 bits in every part
    this.v(V.const);
    for (let i = 0; i < 4; i++) for (let j = 0n; j < 32n; j += 8n) this.b.op(Number((v >> j) & 255n));
  }
  private all64(v: bigint): void {
    this.v(V.const);
    for (let i = 0; i < 2; i++) for (let j = 0n; j < 64n; j += 8n) this.b.op(Number((v >> j) & 255n));
  }
  private cut(w: number): void { if (w < 32) { this.all(maskOf(w)); this.v(V.and); } }

  // ----- the loop

  write(): void {
    const { b, s } = this;
    const body = [...s.body];
    let end: I.Expr | null = null; // the step before which the loop ends, when that is before s.to
    const top: Scope = { locals: new Map(), widths: this.widths, outer: this.changed };
    const isStep = (e: I.Expr): boolean => (e.k === 'zext' && isStep(e.e)) || (e.k === 'local' && e.slot === s.local);
    const limit = (e: I.Expr, ends: boolean): boolean => {
      if (e.k === 'not') return limit(e.e, !ends);
      if (e.k !== 'bin' || e.op !== (ends ? 'leu' : 'ltu') || !isStep(ends ? e.r : e.l)) return false;
      const n = this.steady(ends ? e.l : e.r, top);
      if (!n || n.w > 32) return false;
      end = n;
      return true;
    };
    const first = body[0];
    const same = (e: I.Expr): boolean => { const n = end; return limit(e, false) && key(n!) === key(end!); };
    if (s.until) {
      if (!limit(s.until, true)) throw new Other();
      if (body.length === 1 && first.k === 'if' && first.else.length === 0 && same(first.cond)) body.splice(0, 1, ...first.then);
    } else if (first?.k === 'if' && first.else.length === 0) {
      if (first.then.length === 1 && first.then[0].k === 'return' && first.then[0].value === null) { if (limit(first.cond, true)) body.shift(); else throw new Other(); }
    }
    if (body.length === 0) throw new Other();

    const start = b.code.length;
    this.run(body, top, null, null);
    const code = b.code.splice(start);
    if (!this.places.size && !this.scattered.size) throw new Other();

    // The step before which the last whole four ends, in `last`.
    const last = b.local(T_I32);
    const t = b.local(T_I32);
    b.i32(s.to);
    if (end) { b.set(last); this.h.scalar(end, 32); b.tee(t); b.get(last); b.get(t); b.get(last); b.op(0x49, 0x1b); }
    b.i32(3); b.op(0x6b); b.set(last);
    const out = b.block();
    b.get(last); b.i32(s.from); b.op(0x4c); b.brIf(out); // le_s
    for (const p of this.places.values()) { // every element lies within its memory
      const room = Math.min(this.d.mems[p.slot].size, 2 ** Math.min(p.base.w, 31)) - Number(s.to);
      if (room < 0) { b.br(out); continue; }
      this.h.scalar(p.base, 32); b.tee(p.at); b.i32(room); b.op(0x4b); b.brIf(out); // gt_u
    }
    const places = [...this.places.values()];
    places.forEach((p, i) => places.forEach((q, j) => {
      if (p.slot !== q.slot || !p.writes || i === j || (q.writes && j < i)) return;
      // The distance plus 3 is 3, or more than 6.
      b.get(p.at); b.get(q.at); b.op(0x6b); b.tee(t); b.i32(0); b.op(0x47);
      b.get(t); b.i32(3); b.op(0x6a); b.i32(6); b.op(0x4d, 0x71); b.brIf(out);
    }));
    for (const { slot, at } of places) if (bytesOf(this.d.mems[slot].width) > 1) { b.get(at); b.i32(alignOf(bytesOf(this.d.mems[slot].width))); b.op(0x74); b.set(at); }
    const sets: I.Place[] = [];
    statements(body, (x) => { if (x.k === 'set' && x.place.k === 'mem') sets.push(x.place); });
    this.h.noted(sets);
    for (const { e, at } of this.splats.values()) { this.h.scalar(e, e.w > 32 ? 64 : 32); this.v(e.w > 32 ? V.splat64 : V.splat32); b.set(at); }
    for (const at of this.sumAt.values()) { this.all(0n); b.set(at); }
    const loop = b.loop();
    for (const [bytes, at] of this.scaled) { b.get(this.counter); if (bytes > 1) { b.i32(alignOf(bytes)); b.op(0x74); } b.set(at); }
    if (this.numbers >= 0) { b.get(this.counter); this.v(V.splat32); this.v(V.const); for (let i = 0; i < 4; i++) b.op(i, 0, 0, 0); this.v(V.add32); b.set(this.numbers); }
    for (const x of code) b.code.push(x);
    b.get(this.counter); b.i32(4); b.op(0x6a); b.tee(this.counter);
    b.get(last); b.op(0x48); b.brIf(loop); // lt_s
    b.end();
    for (const { slot, at, writes } of places) if (writes && this.h.writtenAt[slot] !== null) this.marked(slot, at);
    for (const [slot, at] of this.sumAt) {
      const op = this.sums.get(slot)!;
      const w = this.widths[slot];
      const sum: I.Expr = { k: 'local', w, slot };
      this.h.scalar(sum, 32);
      for (let i = 0; i < 4; i++) { b.get(at); this.lane(V.get32, i); b.op(op === 'add' ? 0x6a : op === 'or' ? 0x72 : 0x73); }
      if (op === 'add' && w < 32) { b.i32(maskOf(w)); b.op(0x71); }
      b.set(this.h.localAt(slot));
    }
    b.end();
  }

  // Marks the blocks (executor.ts, WRITTEN_BLOCK) of the elements that the loop has written of a memory.
  private marked(slot: number, at: number): void {
    const { b } = this;
    const eb = bytesOf(this.d.mems[slot].width);
    const by = Math.log2(WRITTEN_BLOCK) + alignOf(eb);
    const k = b.local(T_I32);
    const most = b.local(T_I32);
    b.get(at); b.get(this.counter); b.i32(1); b.op(0x6b); b.i32(alignOf(eb)); b.op(0x74, 0x6a); b.i32(by); b.op(0x76); b.set(most);
    b.get(at); b.i32(Number(this.s.from) * eb); b.op(0x6a); b.i32(by); b.op(0x76); b.set(k);
    const loop = b.loop();
    b.get(k); b.i32(2); b.op(0x74); b.gget(this.h.mark); b.mem(0x36, 2, this.h.writtenAt[slot]!);
    b.get(k); b.i32(1); b.op(0x6a); b.tee(k); b.get(most); b.op(0x4d); b.brIf(loop); // le_u
    b.end();
  }

  // ----- statements

  // Does the statements for the steps whose part of `under` is 1 bits (null: for all four). In a fn, `gives` holds what is
  // returned, and which steps have returned.
  private run(body: I.Stmt[], scope: Scope, under: number | null, gives: Gives | null): void {
    const { b } = this;
    for (const [i, s] of body.entries()) {
      switch (s.k) {
        case 'set': {
          // (What a step that has returned computes, nothing reads.)
          if (s.lo !== 0) throw new Other();
          const m = under;
          if (s.place.k === 'mem') { this.store(s, scope, m); break; }
          if (s.place.k !== 'local') throw new Other();
          const { slot } = s.place;
          if (s.w !== scope.widths[slot]) throw new Other();
          const sum = scope.outer ? this.sums.get(slot) : undefined;
          if (sum) {
            const at = this.sumAt.get(slot) ?? this.local();
            this.sumAt.set(slot, at);
            this.vec(addedTo(s)!.rest, scope);
            if (m !== null) { b.get(m); this.v(V.and); }
            b.get(at); this.v(sum === 'add' ? V.add32 : sum === 'or' ? V.or : V.xor); b.set(at);
            break;
          }
          const old = scope.locals.get(slot);
          if (m === null) {
            const c = this.known(s.value, scope);
            if (c !== null) { scope.locals.set(slot, { v: c }); break; }
          }
          if (m === null) {
            const from = this.made(s.value, scope);
            if (s.value.k === 'local') from.at = this.copied(from.at);
            scope.locals.set(slot, { ...from, more: this.along(s.value, scope) ?? undefined });
          } else if (old && 'at' in old) this.chosen(this.value(s.value, scope), old.at, m); else throw new Other();
          break;
        }
        case 'if': {
          const c = this.known(s.cond, scope);
          if (c !== null) { this.run(c === 0n ? s.else : s.then, scope, under, gives); break; }
          const m = under;
          this.mask(s.cond, scope);
          const cond = this.keep();
          statements([s], (x) => { // what a step does not set keeps what it had, or is 0
            if (x.k !== 'set' || x.place.k !== 'local') return;
            const had = scope.locals.get(x.place.slot);
            if (had && 'at' in had) { scope.locals.set(x.place.slot, { at: had.number ? this.asBits(had.at) : had.at }); return; }
            const at = Array.from({ length: scope.widths[x.place.slot] > 32 ? 2 : 1 }, () => this.local());
            for (const l of at) { if (at.length === 2) this.all64(had?.v ?? 0n); else this.all(had?.v ?? 0n); b.set(l); }
            scope.locals.set(x.place.slot, { at });
          });
          const leaves = gives !== null && mayReturn(s);
          if (leaves && gives.done === null) { gives.done = this.local(); this.all(0n); b.set(gives.done); }
          for (const [part, on] of [[s.then, true], [s.else, false]] as const) {
            if (part.length === 0) continue;
            if (m === null) { b.get(cond); if (!on) this.v(V.not); }
            else if (on) { b.get(m); b.get(cond); this.v(V.and); } else { b.get(m); b.get(cond); this.v(V.andnot); }
            const some = this.keep();
            this.guarded(part, some, gives, () => this.run(part, scope, some, gives));
          }
          if (!leaves) break;
          // The rest is for the steps that have not returned.
          const rest = body.slice(i + 1);
          this.guarded(rest, under, gives, () => this.run(rest, scope, under, gives));
          return;
        }
        case 'for': {
          if (s.until || s.samePath || s.to - s.from > BigInt(MOST_TURNS)) throw new Other();
          for (let i = s.from; i < s.to; i++) { scope.locals.set(s.local, { v: i }); this.run(s.body, scope, under, gives); }
          break;
        }
        case 'match': {
          // As one if after another.
          const go = (i: number): I.Stmt[] => {
            if (i === s.arms.length) return [];
            const { patterns, body: then } = s.arms[i];
            const all = maskOf(s.subject.w);
            let cond: I.Expr | null = null;
            for (const p of patterns) {
              if (p.care === 0n) return then;
              const e: I.Expr = { k: 'bin', w: 1, op: 'eq', l: p.care === all ? s.subject : { k: 'bin', w: s.subject.w, op: 'and', l: s.subject, r: { k: 'const', w: s.subject.w, v: p.care } }, r: { k: 'const', w: s.subject.w, v: p.value } };
              cond = cond ? { k: 'bin', w: 1, op: 'or', l: cond, r: e } : e;
            }
            return cond ? [{ k: 'if', cond, then, else: go(i + 1) }] : go(i + 1);
          };
          if (s.arms.length > 8) throw new Other();
          this.run(go(0), scope, under, gives);
          break;
        }
        case 'return': {
          if (!gives || !s.value) throw new Other();
          let m = under; // the steps that return here: those that have not yet
          if (gives.done !== null) {
            if (m === null) { b.get(gives.done); this.v(V.not); } else { b.get(m); b.get(gives.done); this.v(V.andnot); }
            m = this.keep();
          }
          if (m !== null) this.chosen(this.value(s.value, scope, gives.w), gives.at, m);
          else { const got = this.made(s.value, scope, gives.w); gives.at.forEach((l, k) => { b.get(got.at[k]); b.set(l); }); gives.number = got.number; }
          if (under === null) return; // no step goes on
          b.get(gives.done!); b.get(under); this.v(V.or); b.set(gives.done!);
          return;
        }
        default: throw new Other();
      }
    }
  }

  // Writes statements so that they are left out when that is worth asking and none of the steps of `under` that go on does them.
  private guarded(part: I.Stmt[], under: number | null, gives: Gives | null, write: () => void): void {
    const { b } = this;
    if (this.work(part) < GUARDED || (under === null && !gives?.done)) { write(); return; }
    if (gives?.done) { if (under === null) { b.get(gives.done); this.v(V.not); } else { b.get(under); b.get(gives.done); this.v(V.andnot); } } else b.get(under!);
    this.v(V.any);
    b.if();
    write();
    b.end();
  }

  // About how many instructions statements take.
  private work(body: I.Stmt[]): number {
    let n = 0;
    const { d, works } = this;
    const visit = (e: I.Expr): void => {
      n++;
      if (e.k === 'mem' || e.k === 'table') n += 8;
      if (e.k === 'bin' && (e.op === 'divu' || e.op === 'remu')) n += 16;
      if (e.k === 'call' && !d.fns[e.fn].sameAs) {
        if (!works.has(e.fn)) { works.set(e.fn, 0); works.set(e.fn, this.work(d.fns[e.fn].body)); }
        n += works.get(e.fn)!;
      }
      forChildren(e, visit);
    };
    expressions(body, visit);
    return n;
  }

  // Gives the locals `to` what `from` holds for the steps of m.
  private chosen(from: number[], to: number[], m: number): void {
    to.forEach((l, i) => {
      this.b.get(from[i]); this.b.get(l); this.b.get(m);
      if (to.length === 2) this.v(i ? V.high64s : V.low64s);
      this.v(V.select); this.b.set(l);
    });
  }

  private copied(from: number[]): number[] { return from.map((x) => { this.b.get(x); return this.keep(); }); }

  private store(s: I.Stmt & { k: 'set' }, scope: Scope, m: number | null): void {
    const { b } = this;
    if (s.place.k !== 'mem') return;
    const mem = this.d.mems[s.place.slot];
    if (s.w !== mem.width) throw new Other();
    const base = this.along(s.place.index, scope);
    if (!base) { this.scatter(s, s.place.slot, s.place.index, scope, m); return; }
    const place = this.place(s.place.slot, base, true);
    const eb = bytesOf(mem.width);
    const from = this.value(s.value, scope);
    from.forEach((x, i) => {
      place();
      b.get(x);
      if (m !== null) {
        place(); this.loaded(eb, s.place.k === 'mem' ? s.place.slot : 0, 16 * i);
        b.get(m); if (eb === 8) this.v(i ? V.high64s : V.low64s);
        this.v(V.select);
      }
      const at = this.h.memAt[s.place.k === 'mem' ? s.place.slot : 0] + 16 * i;
      if (eb >= 4) { this.at(V.store, alignOf(eb), at); return; }
      b.get(x); this.v(V.narrow16);
      if (eb === 1) { this.v(V.const); for (let j = 0; j < 16; j++) b.op(0); this.v(V.narrow8); this.lane(V.get32, 0); b.mem(0x36, 0, at); }
      else { const two = this.keep(); b.get(two); this.v(29); b.op(0); b.mem(0x37, 1, at); }
    });
  }

  // Writes elements anywhere in a memory, one after another, when nothing else in the loop reads or writes that memory.
  private scatter(s: I.Stmt & { k: 'set' }, slot: number, to: I.Expr, scope: Scope, m: number | null): void {
    const { b } = this;
    const { width, size: count } = this.d.mems[slot];
    let uses = 0;
    statements(this.s.body, (x) => { if (x.k === 'set' && x.place.k === 'mem' && x.place.slot === slot) uses++; });
    if (width > 32 || uses > 1 || [...this.places.values()].some((p) => p.slot === slot)) throw new Other();
    this.scattered.add(slot);
    const eb = bytesOf(width) as 1 | 2 | 4;
    const { index, within } = this.indexes(to, count, scope);
    const [from] = this.value(s.value, scope);
    let on = within ?? m;
    if (within !== null && m !== null) { b.get(within); b.get(m); this.v(V.and); on = this.keep(); }
    const marks = this.h.writtenAt[slot];
    const address = b.local(T_I32);
    for (let i = 0; i < 4; i++) {
      if (on !== null) { b.get(on); this.lane(V.get32, i); b.if(); }
      b.get(index); this.lane(V.get32, i); if (eb > 1) { b.i32(alignOf(eb)); b.op(0x74); } b.tee(address);
      b.get(from); this.lane(V.get32, i); b.mem(STORE[`${eb}i32`], alignOf(eb), this.h.memAt[slot]);
      if (marks !== null) markWritten(b, () => b.get(address), eb, marks, this.h.mark);
      if (on !== null) b.end();
    }
  }

  // Pushes the address, less the memory's own, of the element of the first of the four steps.
  private place(slot: number, base: I.Expr, writes: boolean): () => void {
    if (this.scattered.has(slot)) throw new Other();
    const eb = bytesOf(this.d.mems[slot].width);
    const k = `${slot} ${key(base)}`;
    let p = this.places.get(k);
    if (!p) this.places.set(k, p = { slot, base, at: this.b.local(T_I32), writes });
    p.writes ||= writes;
    if (!this.scaled.has(eb)) this.scaled.set(eb, this.b.local(T_I32));
    const by = this.scaled.get(eb)!;
    const { at } = p;
    return () => { this.b.get(at); this.b.get(by); this.b.op(0x6a); };
  }

  // With the address pushed: the elements there, as a vector.
  private loaded(eb: number, slot: number, more = 0): void {
    const at = this.h.memAt[slot] + more;
    if (eb >= 4) { this.at(V.load, alignOf(eb), at); return; }
    this.at(eb === 1 ? V.load32zero : V.load64zero, alignOf(eb), at);
    if (eb === 1) this.v(V.widen8);
    this.v(V.low16);
  }

  // ----- values

  // e with every local that is the same in every step in place of its name, when nothing in it changes in the loop.
  private steady(e: I.Expr, scope: Scope): I.Expr | null {
    switch (e.k) {
      case 'const': case 'reg': return e;
      case 'sig': return null;
      case 'local': {
        const x = scope.locals.get(e.slot);
        if (x) return 'v' in x ? { k: 'const', w: e.w, v: x.v } : null;
        return scope.outer && !scope.outer.has(e.slot) ? e : null;
      }
      case 'mem': if (this.written.has(e.slot)) return null; break;
      case 'call': if (!this.d.fns[e.fn].sameAs && !this.h.pure(e.fn)) return null; break;
      default: break;
    }
    let same = true;
    const part = (x: I.Expr): I.Expr => { const y = this.steady(x, scope); if (!y) same = false; return y ?? x; };
    let r: I.Expr;
    switch (e.k) {
      case 'mem': case 'table': r = { ...e, index: part(e.index) }; break;
      case 'slice': case 'not': case 'neg': case 'zext': case 'sext': r = { ...e, e: part(e.e) }; break;
      case 'bin': r = { ...e, l: part(e.l), r: part(e.r) }; break;
      case 'mux': r = { ...e, c: part(e.c), t: part(e.t), f: part(e.f) }; break;
      case 'cat': r = { ...e, parts: e.parts.map(part) }; break;
      case 'call': r = { ...e, args: e.args.map(part) }; break;
      default: return null;
    }
    return same ? r : null;
  }

  // What e is in every step, when the code need not run to tell.
  private known(e: I.Expr, scope: Scope): bigint | null {
    if (e.k === 'const') return e.v;
    if (e.k === 'local') { const x = scope.locals.get(e.slot); return x && 'v' in x ? x.v : null; }
    if (e.k === 'zext') return this.known(e.e, scope);
    if (e.k === 'slice') { const x = this.known(e.e, scope); return x === null ? null : (x >> BigInt(e.lo)) & maskOf(e.w); }
    if (e.k === 'not') { const x = this.known(e.e, scope); return x === null ? null : x ^ maskOf(e.w); }
    if (e.k === 'bin') {
      const l = this.known(e.l, scope);
      const r = l === null ? null : this.known(e.r, scope);
      if (l === null || r === null) return null;
      switch (e.op) {
        case 'eq': return BigInt(l === r);
        case 'ne': return BigInt(l !== r);
        case 'ltu': return BigInt(l < r);
        case 'leu': return BigInt(l <= r);
        case 'add': return (l + r) & maskOf(e.w);
        case 'sub': return (l - r) & maskOf(e.w);
        case 'mul': return (l * r) & maskOf(e.w);
        case 'and': return l & r;
        case 'or': return l | r;
        default: return null;
      }
    }
    return null;
  }

  // The place that an index is the step's number more than, or null.
  private along(index: I.Expr, scope: Scope): I.Expr | null {
    if (index.w > 32) return null;
    const zero: I.Expr = { k: 'const', w: index.w, v: 0n };
    const isStep = (e: I.Expr): boolean => (e.k === 'zext' ? isStep(e.e) : e.k === 'local' && scope.outer !== null && e.slot === this.s.local);
    const go = (e: I.Expr): I.Expr | null => {
      if (isStep(e)) return zero;
      if (e.k === 'local') { const x = scope.locals.get(e.slot); return x && 'at' in x && x.more ? x.more : null; }
      if (e.k !== 'bin' || e.op !== 'add') return null;
      for (const [x, y] of [[e.l, e.r], [e.r, e.l]]) {
        const rest = this.steady(y, scope);
        const base = rest && go(x);
        if (base) return base === zero ? rest : { k: 'bin', w: e.w, op: 'add', l: base, r: rest };
      }
      return null;
    };
    return go(index);
  }

  // The locals that hold a value: one vector, or two.
  private made(e: I.Expr, scope: Scope, w = e.w): Made {
    if (e.k === 'local' && e.w > 32 === w > 32) { const x = scope.locals.get(e.slot); if (x && 'at' in x) return { at: x.at, number: x.number ?? false }; }
    if (e.k === 'call' && e.w === w && this.known(e, scope) === null && !this.steady(e, scope)) {
      const { sameAs } = this.d.fns[e.fn];
      if (!sameAs) return this.called(e, scope);
      if (OF_NUMBERS.has(sameAs) && w > 1 || sameAs === 'f32.demote_f64' || sameAs === 'f64.promote_f32') {
        if (w > 32) return { at: this.two(e, scope, true), number: true };
        this.number(e, scope, 0);
        return { at: [this.keep()], number: true };
      }
    }
    return { at: this.value(e, scope, w), number: false };
  }

  // The same with the bits of what is no number as NAN has them.
  private asBits(at: number[]): number[] {
    const { b } = this;
    return at.map((x) => {
      b.get(x); if (at.length === 2) this.all64(NAN[64]); else this.all(NAN[32]);
      b.get(x); b.get(x); this.v(OF_NUMBERS.get(at.length === 2 ? 'f64.eq' : 'f32.eq')!); this.v(V.select);
      return this.keep();
    });
  }

  private value(e: I.Expr, scope: Scope, w = e.w): number[] {
    if (e.k === 'local' && e.w > 32 === w > 32) { const x = scope.locals.get(e.slot); if (x && 'at' in x) return x.number ? this.asBits(x.at) : x.at; }
    if (w > 64) throw new Other();
    if (w <= 32) { this.vec(e, scope); return [this.keep()]; }
    return this.two(e.w === w ? e : { k: 'zext', w, e }, scope, false);
  }

  // Pushes a value of at most 32 bits.
  private vec(e: I.Expr, scope: Scope): void {
    const { b } = this;
    const { w } = e;
    if (w > 32) throw new Other();
    const c = this.known(e, scope);
    if (c !== null) { this.all(c); return; }
    if (e.k === 'local') {
      const x = scope.locals.get(e.slot);
      if (x && 'at' in x) { b.get(x.number ? this.asBits(x.at)[0] : x.at[0]); return; }
      if (scope.outer && e.slot === this.s.local) { if (this.numbers < 0) this.numbers = this.local(); b.get(this.numbers); return; }
      if (!scope.outer || scope.outer.has(e.slot)) { this.all(0n); return; } // (never read)
    }
    const steady = this.steady(e, scope);
    if (steady) { b.get(this.splat(steady)); return; }
    switch (e.k) {
      case 'mem': case 'table': this.element(e, scope); return;
      case 'slice':
        if (e.e.w > 32) {
          const from = this.two(e.e, scope, false);
          for (const x of from) { b.get(x); if (e.lo % 32) { b.i32(e.lo); this.v(V.shr64); } }
          this.shuffle(e.lo > 0 && e.lo % 32 === 0 ? [1, 3, 5, 7] : [0, 2, 4, 6]);
          this.cut(w);
          return;
        }
        this.vec(e.e, scope);
        if (e.lo) { b.i32(e.lo); this.v(V.shr32); }
        if (e.lo + w < e.e.w) this.cut(w);
        return;
      case 'not':
        this.vec(e.e, scope);
        if (w === 32) this.v(V.not); else { this.all(maskOf(w)); this.v(V.xor); }
        return;
      case 'neg': this.vec(e.e, scope); this.v(V.neg32); this.cut(w); return;
      case 'zext': this.vec(e.e, scope); return;
      case 'sext':
        this.vec(e.e, scope);
        if (e.e.w < 32) { b.i32(32 - e.e.w); this.v(V.shl32); b.i32(32 - e.e.w); this.v(V.sar32); }
        this.cut(w);
        return;
      case 'cat': {
        let shift = w;
        e.parts.forEach((p, i) => {
          shift -= p.w;
          this.vec(p, scope);
          if (shift) { b.i32(shift); this.v(V.shl32); }
          if (i > 0) this.v(V.or);
        });
        return;
      }
      case 'mux': {
        const which = this.known(e.c, scope);
        if (which !== null) { this.vec(which === 0n ? e.f : e.t, scope); return; }
        this.vec(e.t, scope); this.vec(e.f, scope); this.mask(e.c, scope); this.v(V.select);
        return;
      }
      case 'call': {
        const { sameAs } = this.d.fns[e.fn];
        if (!sameAs) { const x = this.called(e, scope); b.get(x.number ? this.asBits(x.at)[0] : x.at[0]); return; }
        if (w === 1) { this.mask(e, scope); b.i32(31); this.v(V.shr32); return; }
        if (sameAs === 'i32.clz') { this.vec(e.args[0], scope); this.each(this.keep(), null, 0x67); return; }
        if (w !== 32) throw new Other();
        this.number(e, scope, 0);
        b.get(this.asBits([this.keep()])[0]);
        return;
      }
      case 'bin': this.binary(e, scope); return;
      default: throw new Other();
    }
  }

  private splat(e: I.Expr): number {
    const k = key(e);
    let x = this.splats.get(k);
    if (!x) this.splats.set(k, x = { e, at: this.local() });
    return x.at;
  }

  private binary(e: I.Expr & { k: 'bin' }, scope: Scope): void {
    const { b } = this;
    const { w } = e;
    if (e.w === 1 && !['and', 'or', 'xor', 'add', 'sub', 'mul', 'divu', 'remu', 'shl', 'shr', 'sar'].includes(e.op)) { this.mask(e, scope); b.i32(31); this.v(V.shr32); return; }
    if (e.op === 'shl' || e.op === 'shr' || e.op === 'sar') {
      const by = this.known(e.r, scope);
      const signed = (): void => { this.vec(e.l, scope); if (w < 32) { b.i32(32 - w); this.v(V.shl32); b.i32(32 - w); this.v(V.sar32); } };
      if (by !== null) {
        if (by >= BigInt(w) && e.op !== 'sar') { this.all(0n); return; }
        if (e.op === 'sar') signed(); else this.vec(e.l, scope);
        b.i32(by >= BigInt(w) ? w - 1 : by); this.v(e.op === 'shl' ? V.shl32 : e.op === 'shr' ? V.shr32 : V.sar32);
        if (e.op !== 'shr') this.cut(w);
        return;
      }
      if (e.r.w > 32) throw new Other();
      this.vec(e.r, scope);
      if (e.op === 'sar') { this.all(BigInt(w - 1)); this.v(V.minu32); }
      const r = this.keep();
      if (e.op === 'sar') signed(); else this.vec(e.l, scope);
      this.each(this.keep(), r, e.op === 'shl' ? 0x74 : e.op === 'shr' ? 0x76 : 0x75);
      if (e.op !== 'sar' && 2 ** e.r.w > w) { b.get(r); this.all(BigInt(w)); this.v(V.ltu32); this.v(V.and); }
      if (e.op !== 'shr') this.cut(w);
      return;
    }
    if (e.op === 'divu' || e.op === 'remu') {
      const l = this.value(e.l, scope)[0];
      const r = this.value(e.r, scope)[0];
      b.get(r); this.all(0n); this.v(V.eq32);
      const none = this.keep();
      if (e.op === 'divu') this.all(maskOf(w)); else b.get(l);
      this.all(1n); b.get(r); b.get(none); this.v(V.select);
      this.each(l, this.keep(), e.op === 'divu' ? 0x6e : 0x70);
      b.get(none); this.v(V.select);
      return;
    }
    this.vec(e.l, scope);
    this.vec(e.r, scope);
    this.v({ add: V.add32, sub: V.sub32, mul: V.mul32, and: V.and, or: V.or, xor: V.xor }[e.op as 'add']);
    if (e.op === 'add' || e.op === 'sub' || e.op === 'mul') this.cut(w);
  }

  // An instruction that vectors have not, for one part after another.
  private each(l: number, r: number | null, op: number): void {
    const { b } = this;
    for (let i = 0; i < 4; i++) {
      b.get(l); this.lane(V.get32, i);
      if (r !== null) { b.get(r); this.lane(V.get32, i); }
      b.op(op);
      if (i === 0) this.v(V.splat32); else this.lane(V.put32, i);
    }
  }

  // Pushes a condition: whether e is not 0.
  private mask(e: I.Expr, scope: Scope): void {
    const { b } = this;
    const c = this.known(e, scope);
    if (c !== null) { this.all(c === 0n ? 0n : maskOf(32)); return; }
    if (e.k === 'zext') { this.mask(e.e, scope); return; }
    if (e.w > 32) { for (const x of this.two(e, scope, false)) { b.get(x); this.all64(0n); this.v(V.ne64); } this.shuffle([0, 2, 4, 6]); return; }
    if (e.w === 1 && !this.steady(e, scope)) {
      if (e.k === 'not') { this.mask(e.e, scope); this.v(V.not); return; }
      if (e.k === 'mux') { this.mask(e.t, scope); this.mask(e.f, scope); this.mask(e.c, scope); this.v(V.select); return; }
      if (e.k === 'call') {
        const { sameAs } = this.d.fns[e.fn];
        const op = sameAs && OF_NUMBERS.get(sameAs);
        if (op) {
          if (INSTRUCTIONS.get(sameAs)!.params[0] === 32) { for (const x of e.args) this.number(x, scope, 0); this.v(op); return; }
          const args = e.args.map((x) => this.two(x, scope, true));
          for (const half of [0, 1]) { for (const x of args) b.get(x[half]); this.v(op); }
          this.shuffle([0, 2, 4, 6]);
          return;
        }
      }
      if (e.k === 'bin') {
        const op = { and: V.and, or: V.or, xor: V.xor }[e.op as 'and'];
        if (op) { this.mask(e.l, scope); this.mask(e.r, scope); this.v(op); return; }
        const than = { eq: V.eq32, ne: V.ne32, ltu: V.ltu32, leu: V.leu32, lts: V.lts32, les: V.les32 }[e.op as 'eq'];
        if (than) {
          const { w } = e.l;
          if (w > 32) {
            const [x, y] = [this.two(e.l, scope, false), this.two(e.r, scope, false)];
            const signed = e.op === 'lts' || e.op === 'les';
            if (signed && w < 64) throw new Other();
            const unsigned = e.op === 'ltu' || e.op === 'leu'; // vectors compare such numbers with a sign only
            for (const half of [0, 1]) {
              for (const z of [x, y]) { b.get(z[half]); if (unsigned) { this.all64(1n << 63n); this.v(V.xor); } }
              this.v({ eq: V.eq64, ne: V.ne64, ltu: V.lts64, lts: V.lts64, leu: V.les64, les: V.les64 }[e.op as 'eq']);
            }
            this.shuffle([0, 2, 4, 6]);
            return;
          }
          for (const x of [e.l, e.r]) { this.vec(x, scope); if (w < 32 && (e.op === 'lts' || e.op === 'les')) { b.i32(32 - w); this.v(V.shl32); } }
          this.v(than);
          return;
        }
      }
    }
    if (e.k === 'slice' && e.w === 1 && e.e.w <= 32) { this.vec(e.e, scope); if (e.lo < 31) { b.i32(31 - e.lo); this.v(V.shl32); } b.i32(31); this.v(V.sar32); return; }
    this.vec(e, scope);
    this.all(0n);
    this.v(V.ne32);
  }

  // An operand of an instruction on floating-point numbers of 32 bits, or, with `half`, those of 64 bits in one of the two
  // vectors: as in wasm.ts (number), without a step through the bits of what is no number.
  private number(e: I.Expr, scope: Scope, half: number, made: ReadonlyMap<I.Expr, number[]> | null = null): void {
    const { b } = this;
    const sameAs = e.k === 'call' ? this.d.fns[e.fn].sameAs : undefined;
    const it = sameAs ? INSTRUCTIONS.get(sameAs)! : null;
    if (e.k === 'local') { const x = scope.locals.get(e.slot); if (x && 'at' in x && x.number) { b.get(x.at[half]); return; } }
    if (e.w <= 32) {
      if (e.k === 'call' && !sameAs && this.known(e, scope) === null && !this.steady(e, scope)) { b.get(this.called(e, scope).at[0]); return; }
      if (!it || it.result !== 32 || this.steady(e, scope)) { this.vec(e, scope); return; }
      const { args } = e as I.Expr & { k: 'call' };
      if (sameAs === 'f32.demote_f64') {
        for (const x of this.two(args[0], scope, true)) { b.get(x); this.v(V.demote); }
        this.shuffle([0, 1, 4, 5]);
        return;
      }
      const op = OF_NUMBERS.get(sameAs!);
      if (!op) throw new Other();
      for (const x of args) this.number(x, scope, 0);
      this.v(op);
      return;
    }
    if (!it || made!.has(e)) { this.half(e, scope, half, made!); return; }
    const { args } = e as I.Expr & { k: 'call' };
    if (sameAs === 'f64.promote_f32') { this.part(args[0], scope, made!); if (half) { const x = this.local(); b.tee(x); b.get(x); this.shuffle([2, 3, 0, 1]); } this.v(V.promote); return; }
    const op = OF_NUMBERS.get(sameAs!);
    if (!op) throw new Other();
    for (const x of args) this.number(x, scope, half, made);
    this.v(op);
  }

  // A value of 33 to 64 bits, in two vectors; as numbers: one that is no number may have any of the bits that say so.
  private two(e: I.Expr, scope: Scope, numbers: boolean): number[] {
    const { b } = this;
    if (e.w > 64) throw new Other();
    if (e.k === 'local') { const x = scope.locals.get(e.slot); if (x && 'at' in x) return x.number && !numbers ? this.asBits(x.at) : x.at; }
    // What is of at most 32 bits is computed once for both, and so is what a fn gives.
    const made = new Map<I.Expr, number[]>();
    const visit = (x: I.Expr): void => {
      if (x.w <= 32) { if (x.k !== 'const' && !(x.k === 'local' && scope.locals.has(x.slot))) { this.vec(x, scope); made.set(x, [this.keep()]); } return; }
      if (x.k === 'local' || x.k === 'const') return;
      if (x.k === 'mem') { made.set(x, this.elements(x, scope)); return; }
      if (x.k === 'mux') { this.mask(x.c, scope); made.set(x.c, [this.keep()]); visit(x.t); visit(x.f); return; }
      if (x.k === 'call' && !this.d.fns[x.fn].sameAs) { const y = this.called(x, scope); made.set(x, y.number ? this.asBits(y.at) : y.at); return; }
      forChildren(x, visit);
    };
    visit(e);
    const only = made.get(e);
    if (only) return only;
    return [0, 1].map((half) => { if (numbers) this.number(e, scope, half, made); else this.half(e, scope, half, made); return this.keep(); });
  }

  // Pushes a value of at most 32 bits that `two` has computed.
  private part(e: I.Expr, scope: Scope, made: ReadonlyMap<I.Expr, number[]>): void {
    const x = made.get(e);
    if (x) this.b.get(x[0]); else this.vec(e, scope);
  }

  // Pushes one of the two vectors of a value of 33 to 64 bits.
  private half(e: I.Expr, scope: Scope, half: number, made: ReadonlyMap<I.Expr, number[]>): void {
    const { b } = this;
    const { w } = e;
    const cut = (): void => { if (w < 64) { this.all64(maskOf(w)); this.v(V.and); } };
    const wide = (x: I.Expr): void => { // zero-extended
      if (x.w > 32) { this.half(x, scope, half, made); return; }
      if (x.k === 'const') { this.all64(x.v); return; }
      this.part(x, scope, made); this.v(half ? V.high64 : V.low64);
    };
    const x = made.get(e);
    if (x) { b.get(x[half]); return; }
    const steady = e.k === 'const' ? null : this.steady(e, scope);
    if (steady && steady.k !== 'const') { b.get(this.splat(steady)); return; }
    switch (e.k) {
      case 'const': this.all64(e.v); return;
      case 'local': {
        const l = scope.locals.get(e.slot);
        if (l) { if ('v' in l) this.all64(l.v); else b.get(l.number ? this.asBits(l.at)[half] : l.at[half]); return; }
        this.all64(0n);
        return;
      }
      case 'zext': wide(e.e); return;
      case 'sext':
        if (e.e.w !== 32) throw new Other();
        this.part(e.e, scope, made); this.v(half ? V.high64s : V.low64s); cut();
        return;
      case 'cat': {
        let shift = w;
        e.parts.forEach((p, i) => {
          shift -= p.w;
          wide(p);
          if (shift) { b.i32(shift); this.v(V.shl64); }
          if (i > 0) this.v(V.or);
        });
        return;
      }
      case 'slice':
        this.half(e.e, scope, half, made);
        if (e.lo) { b.i32(e.lo); this.v(V.shr64); }
        cut();
        return;
      case 'not': this.half(e.e, scope, half, made); this.v(V.not); cut(); return;
      case 'mux': this.half(e.t, scope, half, made); this.half(e.f, scope, half, made); b.get(made.get(e.c)![0]); this.v(half ? V.high64s : V.low64s); this.v(V.select); return;
      case 'call': {
        this.number(e, scope, half, made);
        const n = this.keep();
        b.get(this.asBits([n, n])[half]);
        return;
      }
      case 'bin': {
        if (e.op === 'shl' || e.op === 'shr') {
          const by = this.known(e.r, scope);
          if (by === null) throw new Other();
          if (by >= BigInt(w)) { this.all64(0n); return; }
          this.half(e.l, scope, half, made); b.i32(by); this.v(e.op === 'shl' ? V.shl64 : V.shr64);
          if (e.op === 'shl') cut();
          return;
        }
        const op = { add: V.add64, sub: V.sub64, mul: V.mul64, and: V.and, or: V.or, xor: V.xor }[e.op as 'add'];
        if (!op) throw new Other();
        this.half(e.l, scope, half, made); this.half(e.r, scope, half, made); this.v(op); cut();
        return;
      }
      default: throw new Other();
    }
  }

  // What a fn gives, its body written in place of the call.
  private called(e: I.Expr & { k: 'call' }, scope: Scope): Made {
    const r = this.d.fns[e.fn];
    if (this.depth > 12) throw new Other();
    const inside: Scope = { locals: new Map(), widths: r.locals, outer: null };
    const set = new Set<number>();
    statements(r.body, (x) => { if (x.k === 'set' && x.place.k === 'local') set.add(x.place.slot); });
    e.args.forEach((x, i) => {
      const c = this.known(x, scope);
      const from = c === null ? this.made(x, scope, r.params[i]) : { at: [], number: false };
      inside.locals.set(i, c !== null ? { v: c } : { at: set.has(i) ? this.copied(from.at) : from.at, number: from.number, more: this.along(x, scope) ?? undefined });
    });
    const gives: Gives = { at: Array.from({ length: e.w > 32 ? 2 : 1 }, () => this.local()), w: e.w, done: null, number: false };
    this.depth++;
    this.run(r.body, inside, null, gives);
    this.depth--;
    return gives;
  }

  // ----- elements of memories and tables

  private element(e: I.Expr & { k: 'mem' | 'table' }, scope: Scope): void {
    const { b } = this;
    const { width: held, count, at } = this.source(e);
    if (held > 32) throw new Other();
    const eb = bytesOf(held);
    if (e.k === 'mem') {
      const base = this.along(e.index, scope);
      if (base) { this.place(e.slot, base, false)(); this.loaded(eb, e.slot); return; }
      if (this.written.has(e.slot)) throw new Other();
    }
    const { index, within } = this.indexes(e.index, count, scope);
    const address = (i: number): void => { b.get(index); this.lane(V.get32, i); if (eb > 1) { b.i32(alignOf(eb)); b.op(0x74); } };
    if (eb === 4) {
      address(0); this.at(V.load32zero, 2, at);
      for (let i = 1; i < 4; i++) { const so = this.keep(); address(i); b.get(so); this.at(V.load32lane, 2, at, i); }
    } else for (let i = 0; i < 4; i++) { address(i); b.mem(LOAD[`${eb as 1 | 2}i32`], alignOf(eb), at); if (i === 0) this.v(V.splat32); else this.lane(V.put32, i); }
    if (within !== null) { b.get(within); this.v(V.and); }
  }

  private elements(e: I.Expr & { k: 'mem' }, scope: Scope): number[] {
    const { b } = this;
    const { count, at } = this.source(e);
    const base = this.along(e.index, scope);
    if (base) { const place = this.place(e.slot, base, false); return [0, 1].map((half) => { place(); this.loaded(8, e.slot, 16 * half); return this.keep(); }); }
    if (this.written.has(e.slot)) throw new Other();
    const { index, within } = this.indexes(e.index, count, scope);
    return [0, 2].map((i) => {
      const address = (k: number): void => { b.get(index); this.lane(V.get32, k); b.i32(3); b.op(0x74); };
      address(i); this.at(V.load64zero, 3, at);
      const so = this.keep();
      address(i + 1); b.get(so); this.at(V.load64lane, 3, at, 1);
      if (within !== null) { b.get(within); this.v(i ? V.high64s : V.low64s); this.v(V.and); }
      return this.keep();
    });
  }

  private source(e: I.Expr & { k: 'mem' | 'table' }): { width: number; count: number; at: number } {
    if (e.k === 'mem') { const m = this.d.mems[e.slot]; return { width: m.width, count: m.size, at: this.h.memAt[e.slot] }; }
    const t = this.d.tables[e.table];
    return { width: t.width, count: t.values.length, at: this.h.tableAt[e.table] };
  }

  // Four indexes, those past the end as 0, and which are not (null: all).
  private indexes(e: I.Expr, count: number, scope: Scope): { index: number; within: number | null } {
    const { b } = this;
    if (e.w > 32) throw new Other();
    this.vec(e, scope);
    const index = this.keep();
    if (2 ** e.w <= count) return { index, within: null };
    b.get(index); this.all(BigInt(count)); this.v(V.ltu32);
    const within = this.keep();
    b.get(index); b.get(within); this.v(V.and);
    return { index: this.keep(), within };
  }
}
