// The condition under which a machine makes a change (reason.ts), on one of the places that it keeps something in: its text
// in the description language, and the ends that can be moved.

import type { Cell } from './trace.ts';

export const maxOf = (w: number): bigint => (1n << BigInt(w)) - 1n;

export type Reason = {
  cell: Cell;
  width: number;
  held: bigint; // what it held when the machine made the change
  // The values with which the change comes, as ranges from their first to their last, in order; and, when only some of
  // the bits decide, which (`mask`), and what they are in those values.
  comes: [bigint, bigint][];
  bits: { mask: bigint; values: bigint[] } | null;
  every: boolean; // whether every value was tried; if not, a value between two others that agree was taken to agree too
  before: bigint; // what it held a 60th of a second earlier
  turned: boolean; // whether the change would not have come with that
  tick: number; // the tick before which the other values were put there
};

const number = (v: bigint): string => (v < 1000n ? String(v) : `0x${v.toString(16).toUpperCase()}`);

export const MOST_CASES = 3; // the most conditions joined by || that are told

// The condition that a Reason is, in the description language, with `name` for the place: `text`, or, with `others`, the
// one that the value held meets, of so many more.
export function conditionOf(r: Reason, name: string): { text: string; others: number } {
  const all = casesOf(r, name);
  if (all.length <= MOST_CASES) return { text: all.map((c) => (all.length > 1 && c.text.includes(' && ') ? `(${c.text})` : c.text)).join(' || '), others: 0 };
  return { text: all.find((c) => c.held)!.text, others: all.length - 1 };
}

export function casesOf(r: Reason, name: string): { text: string; held: boolean }[] {
  const max = maxOf(r.width);
  if (r.width === 1) return [{ text: `${name} == ${r.comes[0][0]}`, held: true }];
  const [first, last] = [r.comes[0], r.comes.at(-1)!];
  // Every value but one.
  if (r.comes.length === 2 && first[0] === 0n && last[1] === max) {
    if (last[0] - first[1] === 2n) return [{ text: `${name} != ${number(first[1] + 1n)}`, held: true }];
  }
  if (r.bits && r.bits.values.length < r.comes.length) {
    const { mask, values } = r.bits;
    const k = mask.toString(2).length - 1;
    if (mask === 1n << BigInt(k)) return [{ text: `${name}[${k}] == ${values[0] >> BigInt(k)}`, held: true }];
    return values.map((v) => ({ text: `(${name} & 0x${mask.toString(16).toUpperCase()}) == ${number(v)}`, held: (r.held & mask) === v }));
  }
  return r.comes.map(([a, b]) => ({
    text: a === b ? `${name} == ${number(a)}` : [...(a === 0n ? [] : [`${name} >= ${number(a)}`]), ...(b === max ? [] : [`${name} <= ${number(b)}`])].join(' && '),
    held: a <= r.held && r.held <= b,
  }));
}

// An end of the values with which a change comes: the first or the last of them, or the only one.
export type Edge = 'first' | 'last' | 'only';

// The ends of a Reason's values that can be moved, and where each is.
export function edgesOf(r: Reason): { edge: Edge; at: bigint }[] {
  if (r.comes.length !== 1 || r.width === 1) return [];
  const [lo, hi] = r.comes[0];
  if (lo === hi) return [{ edge: 'only', at: lo }];
  return [...(lo === 0n ? [] : [{ edge: 'first' as const, at: lo }]), ...(hi === maxOf(r.width) ? [] : [{ edge: 'last' as const, at: hi }])];
}
