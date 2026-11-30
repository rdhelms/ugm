// Synthesis: finding an expression that computes a target from inputs, given only samples of both.
//
// A sample set holds n samples. Each input (a leaf) and each target is a column: one value per sample, of a stated
// width. A Term is an expression over leaves and constants, built from the operations below, each of which the
// emitter (termText) writes in the description language with the same meaning. Nothing here knows any machine.
//
// The search is bottom-up enumeration (Bank): every term of size 1, then 2, and so on, keeping only the first term
// of each distinct column of values on the samples (two terms that agree on every sample cannot be told apart by
// them, so only the smaller is kept). On top of it:
//   - completion: a target that equals a term plus, or exclusive-or, a constant;
//   - few-input functions: a u1 target that is a function of a few u1 terms, whose expression is then searched for
//     over those terms alone;
//   - case splits: a target that no one term computes but each of a few terms (or a term plus a constant) computes
//     on part of the samples, with tests that tell the parts apart: u1 terms, and comparisons of a narrow term with
//     a constant (a decision tree, written as nested `?:`);
//   - splits on a u1 leaf: the samples where it is 1 and those where it is 0, each searched on its own;
//   - bits: a target whose every bit is found as a u1 target of its own, written as cat() of the bits.
// Each search runs on a small subset of the samples and checks its candidate on all of them; a sample on which it
// fails joins the subset and the search runs again (counterexample-guided search). A search gives up after a
// budget of work, counted in operations rather than time, so that it gives the same result on every host.

export type Op = 'leaf' | 'const' | 'add' | 'sub' | 'and' | 'or' | 'xor' | 'not' | 'slice' | 'shl' | 'shr' | 'cat' | 'eq' | 'ltu' | 'zero' | 'sext' | 'mux';

// n: for a leaf, its index; for a const, its value; for a slice, its lowest bit. The width of a slice or a sext is w.
// dep: the greatest `dep` of the leaves that the term reads (-1 if none): a target may restrict the leaves it reads.
export type Term = { op: Op; w: number; a: Term | null; b: Term | null; c: Term | null; n: number; size: number; dep: number };

export type Leaf = { name: string; w: number; dep: number; values: Uint32Array };

export const MAX_WIDTH = 30;

// Work done so far, in units of one candidate term built, or one test or term compared over a set of samples.
let work = 0;

export const maskOf = (w: number): number => (w >= 31 ? 0x7fffffff : 2 ** w - 1);

const mk = (op: Op, w: number, a: Term | null, b: Term | null, c: Term | null, n: number): Term => ({
  op, w, a, b, c, n,
  size: 1 + (a?.size ?? 0) + (b?.size ?? 0) + (c?.size ?? 0),
  dep: Math.max(a?.dep ?? -1, b?.dep ?? -1, c?.dep ?? -1),
});

export const leafTerm = (index: number, w: number, dep: number): Term => ({ op: 'leaf', w, a: null, b: null, c: null, n: index, size: 1, dep });
export const constTerm = (value: number, w: number): Term => mk('const', w, null, null, null, value);
export const sliceTerm = (t: Term, lo: number, w: number): Term => mk('slice', w, t, null, null, lo);
export const catTerm = (hi: Term, lo: Term): Term => mk('cat', hi.w + lo.w, hi, lo, null, 0);
export const muxTerm = (c: Term, t: Term, f: Term): Term => mk('mux', Math.max(t.w, f.w), c, t, f, 0);

// The column of values of a term, from the columns of the leaves (each of length n).
export function evaluate(t: Term, leaves: readonly Uint32Array[], n: number, memo: Map<Term, Uint32Array> = new Map()): Uint32Array {
  const known = memo.get(t);
  if (known) return known;
  let out: Uint32Array;
  if (t.op === 'leaf') out = leaves[t.n];
  else if (t.op === 'const') out = new Uint32Array(n).fill(t.n);
  else {
    const a = evaluate(t.a!, leaves, n, memo);
    const b = t.b ? evaluate(t.b, leaves, n, memo) : null;
    const c = t.c ? evaluate(t.c, leaves, n, memo) : null;
    out = new Uint32Array(n);
    apply(t, a, b, c, out, n);
  }
  memo.set(t, out);
  return out;
}

// Computes the column of t (whose operands' columns are a, b, c) into out.
function apply(t: Term, a: Uint32Array, b: Uint32Array | null, c: Uint32Array | null, out: Uint32Array, n: number): void {
  const m = maskOf(t.w);
  switch (t.op) {
    case 'add': for (let i = 0; i < n; i++) out[i] = (a[i] + b![i]) & m; return;
    case 'sub': for (let i = 0; i < n; i++) out[i] = (a[i] - b![i]) & m; return;
    case 'and': for (let i = 0; i < n; i++) out[i] = a[i] & b![i] & m; return;
    case 'or': for (let i = 0; i < n; i++) out[i] = a[i] | b![i]; return;
    case 'xor': for (let i = 0; i < n; i++) out[i] = a[i] ^ b![i]; return;
    case 'not': for (let i = 0; i < n; i++) out[i] = ~a[i] & m; return;
    case 'slice': for (let i = 0; i < n; i++) out[i] = (a[i] >>> t.n) & m; return;
    case 'shl': for (let i = 0; i < n; i++) out[i] = (a[i] << 1) & m; return;
    case 'shr': for (let i = 0; i < n; i++) out[i] = a[i] >>> 1; return;
    case 'cat': { const s = t.b!.w; for (let i = 0; i < n; i++) out[i] = (a[i] << s) | b![i]; return; }
    case 'eq': for (let i = 0; i < n; i++) out[i] = a[i] === b![i] ? 1 : 0; return;
    case 'ltu': for (let i = 0; i < n; i++) out[i] = a[i] < b![i] ? 1 : 0; return;
    case 'zero': for (let i = 0; i < n; i++) out[i] = a[i] === 0 ? 1 : 0; return;
    case 'sext': {
      const top = 2 ** (t.a!.w - 1);
      const ext = 2 ** t.w - 2 ** t.a!.w;
      for (let i = 0; i < n; i++) out[i] = a[i] >= top ? a[i] + ext : a[i];
      return;
    }
    case 'mux': for (let i = 0; i < n; i++) out[i] = a[i] !== 0 ? b![i] : c![i]; return;
    default: throw new Error(`no operation ${t.op}`);
  }
}

// A hash of a column of values of width w, as one number below 2^53: two columns that differ are unlikely to share it.
function columnKey(w: number, v: Uint32Array): number {
  let h1 = 0x811c9dc5 ^ w;
  let h2 = 0x9747b28c + w;
  for (let i = 0; i < v.length; i++) {
    h1 = Math.imul(h1 ^ v[i], 0x01000193);
    h2 = Math.imul(h2 + v[i], 0x5bd1e995) ^ (h2 >>> 15);
  }
  return (h1 >>> 0) * 2097152 + (h2 & 0x1fffff);
}

export type BankOptions = {
  maxSize: number;
  maxTerms: number;
  // Widths of the slices that a term may be cut into (at multiples of the width, besides single bits), and to
  // which a term may be sign-extended: the widths of the leaves and targets, and 4 (a digit).
  widths: readonly number[];
};

// Every distinct column of values that terms up to some size give on a set of samples, each with its smallest term.
export class Bank {
  readonly n: number;
  readonly terms: Term[] = [];
  readonly values: Uint32Array[] = [];
  readonly bySize: number[][] = [[]]; // bySize[s]: indices into terms of the terms of size s
  private readonly seen = new Set<number>();
  private readonly scratch: Uint32Array;
  private readonly opts: BankOptions;
  private readonly cap: number;
  full = false;

  constructor(leaves: readonly Term[], columns: readonly Uint32Array[], n: number, opts: BankOptions) {
    this.n = n;
    this.opts = opts;
    this.cap = Math.min(MAX_WIDTH, Math.max(...opts.widths, ...leaves.map((l) => l.w)) + 1);
    this.scratch = new Uint32Array(n);
    this.bySize.push([]);
    leaves.forEach((l, i) => this.add(l, columns[i]));
    for (const c of [constTerm(0, 1), constTerm(1, 1)]) this.add(c, new Uint32Array(n).fill(c.n));
  }

  // The size of the largest terms that the bank holds all of.
  get maxSize(): number {
    return this.bySize.length - 1;
  }

  // Adds every term of the next size; false when the bank is at its limit of size or of terms.
  next(): boolean {
    if (this.full || this.maxSize >= this.opts.maxSize) return false;
    this.grow(this.maxSize + 1);
    return !this.full;
  }

  // Grows the bank to its limit.
  fill(): void {
    while (this.next());
  }

  private add(t: Term, v: Uint32Array): void {
    if (this.terms.length >= this.opts.maxTerms) {
      this.full = true;
      return;
    }
    const key = columnKey(t.w, v);
    if (this.seen.has(key)) return;
    this.seen.add(key);
    while (this.bySize.length <= t.size) this.bySize.push([]);
    this.bySize[t.size].push(this.terms.length);
    this.terms.push(t);
    this.values.push(v);
  }

  // Adds the term op(terms[a], terms[b]) (b < 0 for a unary operation) if its column is new.
  private make(op: Op, w: number, a: number, b: number, n: number): void {
    work++;
    if (this.terms.length >= this.opts.maxTerms) {
      this.full = true;
      return;
    }
    const ta = this.terms[a];
    const tb = b >= 0 ? this.terms[b] : null;
    const probe: Term = { op, w, a: ta, b: tb, c: null, n, size: 0, dep: 0 };
    const out = this.scratch;
    apply(probe, this.values[a], tb ? this.values[b] : null, null, out, this.n);
    const key = columnKey(w, out);
    if (this.seen.has(key)) return;
    this.seen.add(key);
    const t = mk(op, w, ta, tb, null, n);
    while (this.bySize.length <= t.size) this.bySize.push([]);
    this.bySize[t.size].push(this.terms.length);
    this.terms.push(t);
    this.values.push(out.slice());
  }

  private grow(s: number): void {
    while (this.bySize.length <= s) this.bySize.push([]);
    const cap = this.cap;
    // Unary operations on terms of size s - 1.
    for (const i of [...this.bySize[s - 1]]) {
      if (this.full) return;
      const t = this.terms[i];
      if (t.op === 'const') continue;
      const w = t.w;
      this.make('not', w, i, -1, 0);
      if (w > 1) {
        this.make('zero', 1, i, -1, 0);
        for (let k = 0; k < w; k++) this.make('slice', 1, i, -1, k);
        for (const k of this.opts.widths) if (k > 1 && k < w) for (let lo = 0; lo + k <= w; lo += k) this.make('slice', k, i, -1, lo);
        this.make('shr', w, i, -1, 0);
      }
      if (w + 1 <= cap) this.make('shl', w + 1, i, -1, 0);
      for (const k of this.opts.widths) if (k > w && w > 1) this.make('sext', k, i, -1, 0);
    }
    // Binary operations on a term of size p and a term of size s - 1 - p.
    for (let p = 1; p <= s - 2; p++) {
      const q = s - 1 - p;
      for (const i of this.bySize[p]) {
        for (const j of this.bySize[q]) {
          if (this.full) return;
          const a = this.terms[i];
          const b = this.terms[j];
          const ca = a.op === 'const';
          const cb = b.op === 'const';
          if (ca && cb) continue;
          const ordered = p < q || (p === q && i <= j); // a commutative operation needs only one order
          const w = Math.max(a.w, b.w);
          if (ordered) {
            if (w + 1 <= cap || a.w !== b.w) this.make('add', Math.min(w + 1, cap), i, j, 0);
            // and of different widths: the narrower zero-extended, so the result is as narrow as it.
            if (a.w !== b.w && !ca && !cb) this.make('and', Math.min(a.w, b.w), i, j, 0);
            if (a.w === b.w) {
              this.make('and', w, i, j, 0);
              this.make('or', w, i, j, 0);
              this.make('xor', w, i, j, 0);
              this.make('eq', 1, i, j, 0);
            }
          }
          if (!cb) this.make('sub', w, i, j, 0);
          if (a.w === b.w && !(ca && b.w === 1)) this.make('ltu', 1, i, j, 0);
          if (a.w + b.w <= cap && !ca) this.make('cat', a.w + b.w, i, j, 0);
        }
      }
    }
  }
}

// ----- finding a term -------------------------------------------------------------------------------------------

export type Problem = {
  target: Uint32Array; // on the bank's samples
  w: number;
  depLimit: number; // the term may read only leaves whose dep is at most this
};

function matches(v: Uint32Array, t: Uint32Array, m: number): boolean {
  for (let i = 0; i < t.length; i++) if ((v[i] & m) !== t[i]) return false;
  return true;
}

// The smallest term of the bank, possibly completed by adding or exclusive-oring a constant, that gives the target
// on every sample.
export function findTerm(bank: Bank, p: Problem, from = 1, to = bank.maxSize + 2): Term | null {
  const m = maskOf(p.w);
  const t = p.target;
  const n = t.length;
  for (let s = from; s <= to; s++) {
    for (const i of bank.bySize[s] ?? []) {
      const term = bank.terms[i];
      if (term.dep <= p.depLimit && matches(bank.values[i], t, m)) return fit(term, p.w);
    }
    // A completed term of size s: a term of size s - 2, and a constant.
    for (const i of bank.bySize[s - 2] ?? []) {
      const term = bank.terms[i];
      if (term.dep > p.depLimit || term.op === 'const') continue;
      const v = bank.values[i];
      const add = (t[0] - v[0]) & m;
      let ok = true;
      for (let k = 1; k < n && ok; k++) ok = ((v[k] + add) & m) === t[k];
      if (ok) return mk('add', p.w, fit(term, p.w), constTerm(add, p.w), null, 0);
      const x = t[0] ^ (v[0] & m);
      ok = true;
      for (let k = 1; k < n && ok; k++) ok = ((v[k] & m) ^ x) === t[k];
      if (ok) return mk('xor', p.w, fit(term, p.w), constTerm(x, p.w), null, 0);
    }
  }
  return null;
}

// A term of width w that has t's value modulo 2^w: t itself when it already has width w.
export function fit(t: Term, w: number): Term {
  if (t.w === w) return t;
  if (t.w > w) return sliceTerm(t, 0, w);
  return t.op === 'const' ? constTerm(t.n, w) : t; // narrower terms are zero-extended where they are used
}

// A u1 target that is a function of a few u1 terms of the bank: those terms, chosen greedily (each step adds the
// term that leaves the fewest samples whose target the chosen terms do not determine), or null.
function fewInputs(bank: Bank, p: Problem, most: number): number[] | null {
  const n = p.target.length;
  const candidates: number[] = [];
  for (let s = 1; s <= Math.min(bank.maxSize, 4); s++) {
    for (const i of bank.bySize[s] ?? []) {
      const t = bank.terms[i];
      if (t.w === 1 && t.op !== 'const' && t.dep <= p.depLimit) candidates.push(i);
    }
  }
  const conflicts = (chosen: number[]): number => {
    work += 1 + (n >>> 6);
    const ones = new Map<number, number>();
    const all = new Map<number, number>();
    for (let k = 0; k < n; k++) {
      let key = 0;
      for (const c of chosen) key = key * 2 + bank.values[c][k];
      all.set(key, (all.get(key) ?? 0) + 1);
      if (p.target[k] === 1) ones.set(key, (ones.get(key) ?? 0) + 1);
    }
    let bad = 0;
    for (const [key, count] of all) {
      const o = ones.get(key) ?? 0;
      bad += Math.min(o, count - o);
    }
    return bad;
  };
  const chosen: number[] = [];
  let bad = conflicts(chosen);
  while (bad > 0 && chosen.length < most) {
    let best = -1;
    let bestBad = bad;
    for (const c of candidates) {
      if (chosen.includes(c)) continue;
      const b = conflicts([...chosen, c]);
      if (b < bestBad) {
        bestBad = b;
        best = c;
      }
    }
    if (best < 0) break;
    chosen.push(best);
    bad = bestBad;
  }
  if (bad === 0 && chosen.length > 0) return chosen;
  // Greedy choice misses functions such as exclusive or, in which no one input tells anything alone: try every
  // pair and triple of the inputs that matter most alone.
  const ranked = candidates
    .map((c) => ({ c, b: conflicts([c]) }))
    .sort((x, y) => x.b - y.b)
    .slice(0, 24)
    .map((x) => x.c);
  for (let i = 0; i < ranked.length; i++) {
    for (let j = i + 1; j < ranked.length; j++) {
      if (conflicts([ranked[i], ranked[j]]) === 0) return [ranked[i], ranked[j]];
    }
  }
  if (most >= 3) {
    for (let i = 0; i < ranked.length; i++) {
      for (let j = i + 1; j < ranked.length; j++) {
        for (let k = j + 1; k < ranked.length; k++) {
          if (conflicts([ranked[i], ranked[j], ranked[k]]) === 0) return [ranked[i], ranked[j], ranked[k]];
        }
      }
    }
  }
  return null;
}

// A u1 target as an expression over a few u1 terms of the bank (fewInputs).
function findFewInputs(bank: Bank, p: Problem, opts: BankOptions): Term | null {
  const inputs = fewInputs(bank, p, 4);
  if (!inputs) return null;
  const small = new Bank(inputs.map((_, k) => leafTerm(k, 1, -1)), inputs.map((i) => bank.values[i]), p.target.length, { ...opts, maxSize: 13, maxTerms: 20000, widths: [1] });
  small.fill();
  const t = findTerm(small, { ...p, depLimit: Infinity });
  return t && replaceLeaves(t, inputs.map((i) => bank.terms[i]));
}

// Sets of samples as bits of 32-bit words.
type Bits = Uint32Array;

function popcount(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function countAnd(a: Bits, b: Bits): number {
  let k = 0;
  for (let i = 0; i < a.length; i++) k += popcount(a[i] & b[i]);
  return k;
}

function bitsOf(n: number, has: (k: number) => boolean): Bits {
  const out = new Uint32Array((n + 31) >>> 5);
  for (let k = 0; k < n; k++) if (has(k)) out[k >>> 5] |= 1 << (k & 31);
  return out;
}

// The term with each leaf i replaced by parts[i].
export function replaceLeaves(t: Term, parts: readonly Term[]): Term {
  if (t.op === 'leaf') return parts[t.n];
  const a = t.a && replaceLeaves(t.a, parts);
  const b = t.b && replaceLeaves(t.b, parts);
  const c = t.c && replaceLeaves(t.c, parts);
  return { ...t, a, b, c, size: 1 + (a?.size ?? 0) + (b?.size ?? 0) + (c?.size ?? 0), dep: Math.max(a?.dep ?? -1, b?.dep ?? -1, c?.dep ?? -1) };
}

// A case split: a decision tree whose tests are u1 terms of the bank and whose leaves are terms of the bank, or
// terms of the bank plus a constant, each of which gives the target on the samples that reach it.
function findCases(bank: Bank, p: Problem, depth: number): Term | null {
  const n = p.target.length;
  const m = maskOf(p.w);
  const tests: { term: Term; yes: Bits; no: Bits }[] = [];
  for (let s = 1; s <= Math.min(bank.maxSize, 5) && tests.length < 3000; s++) {
    for (const i of bank.bySize[s] ?? []) {
      const t = bank.terms[i];
      if (t.w !== 1 || t.op === 'const' || t.dep > p.depLimit) continue;
      const v = bank.values[i];
      tests.push({ term: t, yes: bitsOf(n, (k) => v[k] === 1), no: bitsOf(n, (k) => v[k] === 0) });
    }
  }
  // The leaves: for each term and each of its most frequent differences from the target (0 among them), the samples
  // on which the term plus that difference gives the target.
  type Cover = { term: Term; on: Bits; count: number };
  const covers: Cover[] = [];
  let looked = 0;
  for (let s = 1; s <= bank.maxSize && looked < 40000; s++) {
    for (const i of bank.bySize[s] ?? []) {
      const term = bank.terms[i];
      if (term.dep > p.depLimit) continue;
      if (++looked > 40000) break;
      const v = bank.values[i];
      const offsets = new Map<number, number>();
      for (let k = 0; k < n; k++) {
        const d = (p.target[k] - v[k]) & m;
        offsets.set(d, (offsets.get(d) ?? 0) + 1);
      }
      for (const [d, count] of [...offsets].sort((x, y) => y[1] - x[1]).slice(0, 6)) {
        if (count < 2 && n > 8) break;
        const t = d === 0 ? fit(term, p.w) : mk('add', p.w, fit(term, p.w), constTerm(d, p.w), null, 0);
        covers.push({ term: t, on: bitsOf(n, (k) => ((v[k] + d) & m) === p.target[k]), count });
      }
    }
  }
  covers.sort((x, y) => y.count - x.count || x.term.size - y.term.size);
  // The leaves kept: a greedy cover of the samples (each next leaf covers the most samples that no leaf before it
  // covers), then the leaves that cover the most samples.
  const chosen: Cover[] = [];
  const uncovered = bitsOf(n, () => true);
  for (let k = 0; k < 12 && countAnd(uncovered, uncovered) > 0; k++) {
    let pick: Cover | null = null;
    let most = 0;
    for (const c of covers) {
      const got = countAnd(c.on, uncovered);
      if (got > most) {
        most = got;
        pick = c;
      }
    }
    work += covers.length;
    if (!pick) break;
    chosen.push(pick);
    for (let i = 0; i < uncovered.length; i++) uncovered[i] &= ~pick.on[i];
  }
  const top = [...chosen, ...covers.slice(0, 120).filter((c) => !chosen.includes(c))];
  // Thresholds: for a narrow term e, the tests e >= c, written c - 1 < e. The tests kept are those after which the
  // best of the commonest leaves on each side leave the fewest samples uncovered.
  const few = top.slice(0, 30);
  const scored: { term: Term; yes: Bits; no: Bits; miss: number }[] = [];
  let seen = 0;
  for (let s = 1; s <= Math.min(bank.maxSize, 5) && seen < 2000; s++) {
    for (const i of bank.bySize[s] ?? []) {
      const t = bank.terms[i];
      if (t.w < 2 || t.w > 6 || t.op === 'const' || t.dep > p.depLimit || ++seen > 2000) continue;
      const v = bank.values[i];
      for (const c of [...new Set(v)].sort((x, y) => x - y).slice(1)) {
        const yes = bitsOf(n, (k) => v[k] >= c);
        const no = bitsOf(n, (k) => v[k] < c);
        let a = 0;
        let b = 0;
        for (const cv of few) {
          a = Math.max(a, countAnd(cv.on, yes));
          b = Math.max(b, countAnd(cv.on, no));
        }
        work += few.length;
        scored.push({ term: mk('ltu', 1, constTerm(c - 1, t.w), t, null, 0), yes, no, miss: n - a - b });
      }
    }
  }
  scored.sort((x, y) => x.miss - y.miss || x.term.size - y.term.size);
  tests.push(...scored.slice(0, 300));
  const best = (set: Bits, size: number): { cover: Cover | null; count: number } => {
    let cover: Cover | null = null;
    let count = -1;
    for (const c of top) {
      const k = countAnd(c.on, set);
      if (k > count || (k === count && cover && c.term.size < cover.term.size)) {
        count = k;
        cover = c;
      }
    }
    return { cover, count };
  };
  const build = (set: Bits, d: number): Term | null => {
    const size = countAnd(set, set);
    const here = best(set, size);
    if (here.cover && here.count === size) return here.cover.term;
    if (d === 0) return null;
    // The test after which the best single term on each side leaves the fewest samples uncovered.
    let bestTest: (typeof tests)[number] | null = null;
    let bestMiss = Infinity;
    const yes = new Uint32Array(set.length);
    const no = new Uint32Array(set.length);
    work += tests.length * top.length;
    for (const t of tests) {
      for (let i = 0; i < set.length; i++) {
        yes[i] = set[i] & t.yes[i];
        no[i] = set[i] & t.no[i];
      }
      const ny = countAnd(yes, yes);
      if (ny === 0 || ny === size) continue;
      const miss = size - best(yes, ny).count - best(no, size - ny).count;
      if (miss < bestMiss || (miss === bestMiss && bestTest && t.term.size < bestTest.term.size)) {
        bestMiss = miss;
        bestTest = t;
      }
    }
    if (!bestTest || bestMiss >= size - here.count) return null;
    const y = build(set.map((x, i) => x & bestTest.yes[i]), d - 1);
    if (!y) return null;
    const f = build(set.map((x, i) => x & bestTest.no[i]), d - 1);
    if (!f) return null;
    return muxTerm(bestTest.term, y, f);
  };
  return build(bitsOf(n, () => true), depth);
}

export type SolveOptions = BankOptions & {
  start: number; // samples in the first subset
  rounds: number; // searches before giving up
  caseDepth: number; // the depth of a case split's decision tree
  splits: number; // nested splits on u1 leaves (solve)
  budget: number; // units of work that one call of solve may do before it gives up (bits get budgets of their own)
};

export const DEFAULT_SOLVE: SolveOptions = { maxSize: 7, maxTerms: 150000, widths: [1, 8, 16], start: 40, rounds: 12, caseDepth: 4, splits: 1, budget: 4e7 };

// Finds a term over the leaves that gives the target (a column over all samples) on every sample, or null. A leaf
// whose dep exceeds depLimit is not read.
export function solve(leaves: readonly Leaf[], target: Uint32Array, w: number, depLimit: number, opts: SolveOptions = DEFAULT_SOLVE, splits = opts.splits, deadline = work + opts.budget): Term | null {
  const total = target.length;
  if (total === 0) return constTerm(0, w);
  if (target.every((x) => x === target[0])) return constTerm(target[0], w);
  const once = solveOnce(leaves, target, w, depLimit, opts, deadline);
  if (once.term) return once.term;
  const split = once.bank && splits > 0 && work < deadline ? splitSolve(leaves, target, w, depLimit, opts, splits, deadline, once.bank, once.problem!) : null;
  if (split || w === 1) return split;
  // Bit by bit: each bit a u1 target of its own, solved with its own samples, banks and budget, without splits.
  const bits: Term[] = [];
  for (let b = w - 1; b >= 0; b--) {
    const t = solve(leaves, target.map((x) => (x >>> b) & 1), 1, depLimit, opts, 0);
    if (!t) return null;
    bits.push(t);
  }
  return bits.reduce((hi, lo) => catTerm(hi, lo));
}

function splitSolve(leaves: readonly Leaf[], target: Uint32Array, w: number, depLimit: number, opts: SolveOptions, splits: number, deadline: number, bank: Bank, p: Problem): Term | null {
  const total = target.length;
  // A split on a u1 leaf: the samples in which it is 1 and those in which it is 0, each solved on its own, with a
  // bank of its own. The leaves tried first are those on one side of which a single term comes nearest to the
  // target (as a flag that selects between two ways of computing a result does).
  const ranked: { leaf: number; score: number }[] = [];
  leaves.forEach((l, i) => {
    if (l.w !== 1 || l.dep > depLimit) return;
    const v = bank.values[bank.terms.findIndex((t) => t.op === 'leaf' && t.n === i)];
    if (!v) return;
    let score = 0;
    for (const side of [0, 1]) {
      const on: number[] = [];
      for (let k = 0; k < v.length; k++) if (v[k] === side) on.push(k);
      if (on.length === 0) {
        score = -1;
        break;
      }
      score = Math.max(score, bestCover(bank, p, on, 5) / on.length);
    }
    if (score >= 0) ranked.push({ leaf: i, score });
  });
  ranked.sort((x, y) => y.score - x.score);
  for (const { leaf } of ranked.slice(0, 2)) {
    if (work > deadline) break;
    const side = (value: number): Term | null => {
      const on: number[] = [];
      for (let k = 0; k < total; k++) if (leaves[leaf].values[k] === value) on.push(k);
      if (on.length === 0) return constTerm(0, w);
      const sub = leaves.map((l) => ({ ...l, values: Uint32Array.from(on, (k) => l.values[k]) }));
      return solve(sub, Uint32Array.from(on, (k) => target[k]), w, depLimit, opts, splits - 1, deadline);
    };
    const yes = side(1);
    if (!yes) continue;
    const no = side(0);
    if (!no) continue;
    return muxTerm(leafTerm(leaf, 1, leaves[leaf].dep), yes, no);
  }
  return null;
}

// The most samples of `on` on which one term of the bank, of at most `size`, gives the target.
function bestCover(bank: Bank, p: Problem, on: readonly number[], size: number): number {
  const m = maskOf(p.w);
  let best = 0;
  for (let s = 1; s <= Math.min(size, bank.maxSize); s++) {
    for (const i of bank.bySize[s] ?? []) {
      if (bank.terms[i].dep > p.depLimit) continue;
      const v = bank.values[i];
      let k = 0;
      for (const x of on) if ((v[x] & m) === p.target[x]) k++;
      if (k > best) best = k;
    }
  }
  return best;
}

// The counterexample-guided search without splits, and the last bank it searched.
function solveOnce(
  leaves: readonly Leaf[], target: Uint32Array, w: number, depLimit: number, opts: SolveOptions, deadline: number,
): { term: Term | null; bank: Bank | null; problem: Problem | null } {
  const total = target.length;
  const leafTerms = leaves.map((l, i) => leafTerm(i, l.w, l.dep));
  const columns = leaves.map((l) => l.values);
  const subset = firstSubset(target, w, opts.start);
  const inSubset = new Set(subset);
  for (let round = 0; round < opts.rounds && work < deadline; round++) {
    const n = subset.length;
    const cols = columns.map((c) => Uint32Array.from(subset, (k) => c[k]));
    const t = Uint32Array.from(subset, (k) => target[k]);
    const bank = new Bank(leafTerms, cols, n, opts);
    const p: Problem = { target: t, w, depLimit };
    // Each size as the bank reaches it: its terms, then its terms completed by a constant.
    let found = findTerm(bank, p, 1, 1) ?? findTerm(bank, p, 3, 3);
    while (!found && bank.next()) found = findTerm(bank, p, bank.maxSize, bank.maxSize) ?? findTerm(bank, p, bank.maxSize + 2, bank.maxSize + 2);
    if (!found) found = search(bank, p, opts);
    if (!found) return { term: null, bank, problem: p };
    const got = evaluate(found, columns, total);
    const m = maskOf(w);
    const wrong: number[] = [];
    for (let k = 0; k < total && wrong.length < 6; k++) if ((got[k] & m) !== target[k] && !inSubset.has(k)) wrong.push(k);
    if (wrong.length === 0) return { term: found, bank, problem: p };
    for (const k of wrong) {
      subset.push(k);
      inSubset.add(k);
    }
  }
  return { term: null, bank: null, problem: null };
}

function search(bank: Bank, p: Problem, opts: SolveOptions): Term | null {
  return (p.w === 1 ? findFewInputs(bank, p, opts) : null) ?? findCases(bank, p, opts.caseDepth);
}

// The first subset: for every bit of the target, a sample in which it is 0 and one in which it is 1 (where there
// are such), then samples spread over the rest.
function firstSubset(target: Uint32Array, w: number, size: number): number[] {
  const out = new Set<number>();
  for (let b = 0; b < w; b++) {
    for (const want of [0, 1]) {
      const k = target.findIndex((x) => ((x >>> b) & 1) === want);
      if (k >= 0) out.add(k);
    }
  }
  const seen = new Set<number>();
  for (let k = 0; k < target.length && out.size < size; k++) {
    if (!seen.has(target[k])) {
      seen.add(target[k]);
      out.add(k);
    }
  }
  const step = Math.max(1, Math.floor(target.length / size));
  for (let k = 0; k < target.length && out.size < size; k += step) out.add(k);
  return [...out];
}
