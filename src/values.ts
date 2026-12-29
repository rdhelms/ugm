// Values of any width as the tools that follow a run in JavaScript hold them (paths.ts, cause.ts), and the arithmetic of the
// reference interpreter (interpret.ts) on them.

import type * as I from './ir.ts';

// A value of a width: a number for at most 32 bits, a bigint for more.
export type Val = number | bigint;

export const wide = (w: number): boolean => w > 32;
const MASKS_N = Array.from({ length: 33 }, (_, w) => 2 ** w - 1);
const MASKS_B = Array.from({ length: 65 }, (_, w) => (1n << BigInt(w)) - 1n);
export const maskN = (w: number): number => MASKS_N[w < 32 ? w : 32];
export const maskB = (w: number): bigint => (w <= 64 ? MASKS_B[w] : (1n << BigInt(w)) - 1n);
export const maskV = (w: number): Val => (wide(w) ? maskB(w) : MASKS_N[w]);
export const toVal = (v: bigint, w: number): Val => (wide(w) ? v : Number(v));
export const big = (v: Val): bigint => (typeof v === 'bigint' ? v : BigInt(v));
export const isZero = (v: Val): boolean => v === 0 || v === 0n;
// The value v of any width as one of width w: its low w bits.
export const fit = (v: Val, w: number): Val => (wide(w) ? big(v) & maskB(w) : typeof v === 'number' ? (w >= 32 ? v : v & maskN(w)) : Number(v & maskB(w)));
export const andV = (a: Val, b: Val): Val => (typeof a === 'number' ? (a & (b as number)) >>> 0 : a & (b as bigint));
export const orV = (a: Val, b: Val): Val => (typeof a === 'number' ? (a | (b as number)) >>> 0 : a | (b as bigint));
export const xorV = (a: Val, b: Val): Val => (typeof a === 'number' ? (a ^ (b as number)) >>> 0 : a ^ (b as bigint));
export const shrV = (v: Val, n: number): Val => (typeof v === 'number' ? (n >= 32 ? 0 : v >>> n) : v >> BigInt(n));
// The least number of the form 2^n - 1 that is no less than v.
export const below = (v: Val): Val => {
  if (typeof v === 'number') return v === 0 ? 0 : v >= 0x80000000 ? 0xffffffff : 2 ** (32 - Math.clz32(v)) - 1;
  if (v >= 1n << 64n) return (1n << BigInt(v.toString(2).length)) - 1n;
  const high = Number(v >> 32n);
  return MASKS_B[high ? 64 - Math.clz32(high) : 32 - Math.clz32(Number(v))];
};

const signedN = (v: number, w: number): number => (w >= 32 ? v | 0 : (v << (32 - w)) >> (32 - w));

export function binaryVal(op: I.BinOp, a: Val, b: Val, ow: number, w: number): Val {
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
export function armOf(s: I.Stmt & { k: 'match' }, v: Val): { body: I.Stmt[] } | undefined {
  const find = (): number => { const x = big(v); return s.arms.findIndex((a) => a.patterns.some((p) => (x & p.care) === p.value)); };
  if (s.subject.w > 12) return s.arms[find()];
  let known = armsOf.get(s); // (one more than the arm's place, so that 0 is not yet known; -1: none)
  if (!known) armsOf.set(s, known = new Int32Array(1 << s.subject.w));
  const i = known[Number(v)] ||= find() + 1 || -1;
  return s.arms[i - 1];
}
