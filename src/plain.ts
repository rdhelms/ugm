// Expressions as a Trace makes them (trace.ts), computed again for other values of their leaves and written in the plainest
// form that is at hand. A machine's program says "at least 31" as it can, say as the carry of a sum; what the expression
// is for every value of its leaves says it as it is.
//
// An expression of one leaf of at most TABLED bits is compared with a plainer one for every value of the leaf. One of more
// leaves is compared for some hundred values of them, so its plainer form is what logic.ts goes on to try on the machine.

import type { Executor } from './executor.ts';
import { bin, cat, constant, INPUT, isC, leavesOf, made, not, partsOf, sext, slice, zext, type Cell, type Node } from './trace.ts';
import { big, binaryVal, fit, isZero, maskB, shrV, toVal, type Val } from './values.ts';
import { maxOf } from './condition.ts';

export const TABLED = 12;
const SOME = 200; // for how many values of its leaves an expression of more than one is compared

// What a pick takes its elements from.
export type Tables = { table: (table: number, index: number) => bigint; mem: Executor };

export const cellKey = (c: Cell): number => (c.index === INPUT ? -1 - c.slot : c.index < 0 ? c.slot : (c.slot + 1) * 2 ** 32 + c.index);
// What tells the leaves of expressions apart.
export const leafKey = (x: Node): number => (x.op === 'input' ? -1 - x.signal : x.op === 'cell' ? cellKey(x.cell) : NaN);

// Whether an expression can be computed again: nothing of it was left out.
export const whole = (x: Node): boolean => x.op !== 'lost' && partsOf(x).every(whole);

export function evaluate(x: Node, of: (leaf: number) => Val, t: Tables): Val {
  switch (x.op) {
    case 'const': return x.v;
    case 'cell': case 'input': return of(leafKey(x));
    case 'zext': return fit(evaluate(x.a, of, t), x.w);
    case 'sext': return toVal(BigInt.asUintN(x.w, BigInt.asIntN(x.a.w, big(evaluate(x.a, of, t)))), x.w);
    case 'not': return toVal(~big(evaluate(x.a, of, t)) & maskB(x.w), x.w);
    case 'slice': return fit(shrV(evaluate(x.a, of, t), x.lo), x.w);
    case 'cat': return toVal((big(evaluate(x.a, of, t)) << BigInt(x.b.w)) | big(evaluate(x.b, of, t)), x.w);
    case 'pick': {
      const a = evaluate(x.a, of, t);
      if ('of' in x.how) return x.how.of[isZero(a) ? 1 : 0];
      if ('table' in x.how) return toVal(t.table(x.how.table, Number(a)), x.w);
      const m = x.how.mem;
      return big(a) < BigInt(t.mem.design.mems[m].size) ? toVal(t.mem.memValue(m, Number(a)), x.w) : toVal(0n, x.w);
    }
    case 'lost': return x.v;
    default: return binaryVal(x.op, evaluate(x.a, of, t), evaluate(x.b, of, t), x.a.w, x.w);
  }
}

// A name for an expression that two of the same form share.
const keys = new WeakMap<Node, string>();
export function keyOf(x: Node): string {
  let k = keys.get(x);
  if (k === undefined) {
    const parts = partsOf(x).map(keyOf).join(' ');
    k = x.op === 'const' ? `${x.v}'${x.w}` : x.op === 'cell' || x.op === 'input' ? `@${leafKey(x)}` : x.op === 'lost' ? `lost ${x.v} ${x.w}`
      : `(${x.op}${x.op === 'slice' ? ` ${x.lo}` : x.op === 'pick' ? ` ${'of' in x.how ? x.how.of.join(',') : JSON.stringify(x.how)}` : ''} ${x.w} ${parts})`;
    keys.set(x, k);
  }
  return k;
}

const num = (w: number, v: bigint): Node => constant(w, toVal(BigInt.asUintN(w, v), w));
const sized = (x: Node, w: number): Node => (x.w > w ? slice(x, 0, w) : zext(x, w));

// The expression of the same form over other parts, with what the builders of trace.ts make plainer.
function over(x: Node, a: Node, b: Node | null): Node {
  switch (x.op) {
    case 'zext': return zext(a, x.w);
    case 'sext': return sext(a, x.w);
    case 'not': return not(a);
    case 'slice': return slice(a, x.lo, x.w);
    case 'cat': return cat(a, b!);
    case 'pick': return made(x.w, x.v, { op: 'pick', a, how: x.how });
    case 'const': case 'cell': case 'input': case 'lost': return x;
    default: return bin(x.op, a, b!);
  }
}

// A value of a leaf's set as an expression of one bit, when a few comparisons say it: `has[v]` for every value v.
function within(leaf: Node, has: Uint8Array): Node | null {
  const w = leaf.w;
  const all = has.length;
  const count = has.reduce((n, x) => n + x, 0);
  if (count === 0 || count === all) return num(1, count === 0 ? 0n : 1n);
  // One bit says it.
  for (let k = 0; k < w; k++) {
    let on = true;
    let off = true;
    for (let v = 0; v < all && (on || off); v++) { const bit = (v >> k) & 1; if (bit !== has[v]) on = false; else off = false; }
    if (on) return slice(leaf, k, 1);
    if (off) return not(slice(leaf, k, 1));
  }
  const ranges = (want: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let v = 0; v < all; v++) if (has[v] === want) { if (v > 0 && has[v - 1] === want) out.at(-1)![1] = v; else out.push([v, v]); }
    return out;
  };
  const least = (v: number): Node => bin('leu', num(w, BigInt(v)), leaf); // at least v
  const range = ([a, b]: [number, number]): Node => (a === b ? bin('eq', leaf, num(w, BigInt(a))) : a === 0 ? not(least(b + 1)) : b === all - 1 ? least(a) : bin('and', least(a), not(least(b + 1))));
  const yes = ranges(1);
  const no = ranges(0);
  // Some bits say it: they have one value, or not that one.
  if (Math.min(yes.length, no.length) > 1) {
    let mask = 0;
    for (let k = 0; k < w; k++) for (let v = 0; v < all; v++) if (has[v] !== has[v ^ (1 << k)]) { mask |= 1 << k; break; }
    for (const want of [1, 0]) {
      const first = has.indexOf(want) & mask;
      if (mask !== all - 1 && has.every((x, v) => (x === want) === ((v & mask) === first))) {
        const is = bin('eq', bin('and', leaf, num(w, BigInt(mask))), num(w, BigInt(first)));
        return want === 1 ? is : not(is);
      }
    }
  }
  if (no.length < yes.length) return no.length > 2 ? null : not(no.map(range).reduce((a, b) => bin('or', a, b)));
  return yes.length > 2 ? null : yes.map(range).reduce((a, b) => bin('or', a, b));
}

// A comparison without what both sides have, and one shift for two.
function folded(x: Node): Node {
  if ((x.op === 'eq' || x.op === 'ne') && isC(x.b)) {
    const { a, b } = x;
    if (a.op === 'zext' && big(b.v) <= maskB(a.a.w)) return bin(x.op, a.a, num(a.a.w, big(b.v)));
    if (a.op === 'add' && isC(a.b)) return bin(x.op, a.a, num(a.w, big(b.v) - big(a.b.v)));
  }
  if (x.op === 'shl' && x.a.op === 'shl' && isC(x.b) && isC(x.a.b)) return bin('shl', x.a.a, num(x.b.w, big(x.b.v) + big(x.a.b.v)));
  return x;
}

export class Plain {
  private readonly tables: Tables;
  private readonly known = new Map<string, Node>();
  private seed = 1;

  constructor(tables: Tables) {
    this.tables = tables;
  }

  of(x: Node): Node {
    const k = keyOf(x);
    let y = this.known.get(k);
    if (!y) this.known.set(k, y = whole(x) ? this.make(x) : x);
    return y;
  }

  private make(x: Node): Node {
    if (isC(x) || x.op === 'cell' || x.op === 'input') return x;
    const leaves = [...new Map(leavesOf(x).map((l) => [leafKey(l), l])).values()];
    if (leaves.length === 0) return constant(x.w, x.v);
    if (leaves.length === 1 && leaves[0].w <= TABLED) {
      const y = this.ofOne(x, leaves[0]);
      if (y) return y;
    }
    const parts = partsOf(x).map((p) => this.of(p));
    let y = folded(over(x, parts[0], parts[1] ?? null));
    if (keyOf(y) !== keyOf(x)) return this.of(y);
    // The high bits of a value above its low bits, which were computed apart: the value.
    if (y.op === 'cat' && y.a.op === 'slice' && y.a.lo === y.b.w && y.a.lo + y.w - y.b.w === y.a.a.w && this.alike(y.b, slice(y.a.a, 0, y.b.w), leaves)) return y.a.a;
    if (leaves.length > 1) y = this.sum(x, leaves) ?? this.compared(x, leaves) ?? y;
    return y;
  }

  // A plainer form for an expression of one leaf, equal to it for every value of the leaf.
  private ofOne(x: Node, leaf: Node): Node | null {
    const all = 2 ** leaf.w;
    const f = Array.from({ length: all }, (_, v) => evaluate(x, () => toVal(BigInt(v), leaf.w), this.tables));
    if (x.w === 1) return within(leaf, Uint8Array.from(f, Number));
    const is = (y: Node): boolean => f.every((v, k) => evaluate(y, () => toVal(BigInt(k), leaf.w), this.tables) === v);
    const zero = big(f[0]);
    const l = sized(leaf, x.w);
    const forms: (() => Node | null)[] = [
      () => num(x.w, zero),
      () => l,
      () => bin('add', l, num(x.w, zero)),
      () => bin('sub', num(x.w, zero), l),
      () => { const y = Array.from({ length: leaf.w }, (_, k) => k).find((k) => k > 0 && big(f[1 << k]) === 1n); return y ? sized(slice(leaf, y, leaf.w - y), x.w) : null; },
      () => bin('xor', l, num(x.w, zero)),
      () => bin('and', l, num(x.w, f.reduce<bigint>((a, v) => a | big(v), 0n))),
      () => bin('or', l, num(x.w, zero)),
      () => { const y = big(f[1]) - zero; const k = y > 0n ? y.toString(2).length - 1 : 0; return y === 1n << BigInt(k) ? bin('add', bin('shl', l, num(x.w, BigInt(k))), num(x.w, zero)) : null; },
    ];
    for (const form of forms) {
      const y = form();
      if (y && is(y)) return y;
    }
    // One of two numbers, as a condition says.
    const values = [...new Set(f)];
    if (values.length === 2) {
      const c = within(leaf, Uint8Array.from(f, (v) => Number(v === values[1])));
      if (c && c.op !== 'not') return made(x.w, x.v, { op: 'pick', a: c, how: { of: [values[1], values[0]] } });
      if (c && c.op === 'not') return made(x.w, x.v, { op: 'pick', a: c.a, how: { of: [values[0], values[1]] } });
    }
    return null;
  }

  private random(): number {
    let x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return (this.seed = x >>> 0);
  }

  // Whether two expressions of these leaves have the same value for some hundred values of the leaves.
  alike(x: Node, y: Node, leaves: readonly Node[]): boolean {
    this.seed = 0x9e3779b9;
    for (let n = 0; n < SOME; n++) {
      const v = new Map(leaves.map((l) => {
        const max = maxOf(l.w);
        const r = BigInt(this.random());
        return [leafKey(l), toVal(n % 4 === 0 ? [0n, 1n & max, max, max - (1n & max)][Number(r % 4n)] : n % 4 === 1 ? r % 16n & max : ((BigInt(this.random()) << 32n) | r) & max, l.w)];
      }));
      const of = (k: number): Val => v.get(k)!;
      if (evaluate(x, of, this.tables) !== evaluate(y, of, this.tables)) return false;
    }
    return true;
  }

  // A sum of leaves, each added or subtracted some power of two of times, and a number.
  private sum(x: Node, leaves: readonly Node[]): Node | null {
    if (x.w === 1) return null;
    const at = (ones: number): bigint => big(evaluate(x, (k) => (k === ones ? toVal(1n, 32) : 0), this.tables));
    if (leaves.some((l) => l.w > 32)) return null;
    const zero = at(NaN);
    let y: Node | null = null;
    const less: Node[] = [];
    for (const l of leaves) {
      const times = BigInt.asIntN(x.w, at(leafKey(l)) - zero);
      const n = times < 0n ? -times : times;
      if (n === 0n) continue;
      if ((n & (n - 1n)) !== 0n) return null;
      const by = n.toString(2).length - 1;
      const term = by === 0 ? sized(l, x.w) : bin('shl', sized(l, x.w), num(x.w, BigInt(by)));
      if (times < 0n) less.push(term);
      else y = y === null ? term : bin('add', y, term);
    }
    if (y === null) { if (less.length > 0) return null; y = num(x.w, 0n); }
    for (const t of less) y = bin('sub', y, t);
    y = bin('add', y, num(x.w, zero));
    return this.alike(x, y, leaves) ? y : null;
  }

  // A comparison of two leaves.
  private compared(x: Node, leaves: readonly Node[]): Node | null {
    if (x.w !== 1 || leaves.length !== 2) return null;
    const w = Math.max(...leaves.map((l) => l.w));
    const [a, b] = leaves.map((l) => zext(l, w));
    for (const [p, q] of [[a, b], [b, a]]) for (const op of ['leu', 'eq', 'les'] as const) {
      const y = bin(op, p, q);
      if (keyOf(y) === keyOf(x)) return null;
      if (this.alike(x, y, leaves)) return y;
      if (this.alike(x, not(y), leaves)) return not(y);
    }
    return null;
  }
}
