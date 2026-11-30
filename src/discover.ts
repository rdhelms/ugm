// Discovery: a description of a processor, found by running experiments on the processor as a black box.
//
// What the discoverer is given is only what a test harness wired to a real chip could give: the names and widths
// of the registers that a program can see, the widths of the address and the data bus, and a way to run one
// instruction from chosen registers while answering the processor's reads from memory, which records every bus
// access (its address, its data, and whether it is a write) and the registers afterwards (BlackBox). It is given
// no instruction set, no encoding, and no description. Everything that is true of only one processor belongs to
// the black box (for a description of a processor, `designBlackBox` with that processor's pins), never here.
//
// The discoverer assumes only that the processor is a stored-program machine: the first access of an instruction
// reads it, at an address computed from the registers, and the value read (the selector) decides what the
// instruction does. For every value of the selector it runs experiments, groups them by their shape (the sequence
// of reads and writes), and finds by synthesis (synthesis.ts) a term for every address, every value written, and
// every register afterwards, and terms that tell the shapes apart. It writes the result as a description in the
// language, which runs one instruction per tick on a memory of every address (emit).
//
// The result is a hypothesis that agrees with every experiment that was run, nothing more. What backs any claim
// about it is a check against evidence, as for every other description.

import * as S from './synthesis.ts';
import type { Design } from './ir.ts';
import type { Executor, Tier } from './executor.ts';

export type Register = { name: string; width: number };
export type Access = { address: number; value: number; write: boolean };
export type Observation = { registers: number[]; accesses: Access[]; ended: boolean };

// A processor seen from outside. run() starts one instruction from the given registers. Each read of an address
// that this run has neither read nor written before is answered by read(address, index), where index is the
// access's position in the instruction (0 for its first access); later reads of that address see the same value,
// or the value written to it. ended is false when the instruction did not end within the black box's limit of
// accesses (the processor stopped, for example), and then the registers are those at that limit.
export interface BlackBox {
  readonly registers: readonly Register[];
  readonly addressWidth: number;
  readonly dataWidth: number;
  run(registers: readonly number[], read: (address: number, index: number) => number): Observation;
}

// How a description of a processor is wired as a black box: its programmer-visible registers, the memory that
// answers its reads, its bus signals, and how to start it at an instruction boundary.
export type Pins = {
  registers: { name: string; path: string }[];
  memory: string; // the memory that the bus reads and writes, indexed by the address
  address: string; // the signal that holds the address of the current access
  data: string; // the signal that holds the data of the current access
  read: string; // the signal that is 1 when the current access is a read, 0 when it is a write
  boundary: string; // the signal that is 1 in the access that begins an instruction
  copies: [string, string][]; // [register path, register name]: registers that start equal to a visible register
  limit: number; // the most accesses of one instruction
};

// A description of a processor on a bus, run as a black box on any tier: one tick is one access.
export function designBlackBox(design: Design, tier: Tier, pins: Pins): BlackBox {
  const m: Executor = tier(design);
  const regs = pins.registers.map((r) => m.regSlot(r.path));
  const copies = pins.copies.map(([path, name]) => [m.regSlot(path), pins.registers.findIndex((r) => r.name === name)] as const);
  const mem = m.memSlot(pins.memory);
  const addr = m.signalSlot(pins.address);
  const data = m.signalSlot(pins.data);
  const rd = m.signalSlot(pins.read);
  const boundary = m.signalSlot(pins.boundary);
  const width = (slot: number): number => design.regs[slot].width;
  return {
    registers: pins.registers.map((r, i) => ({ name: r.name, width: width(regs[i]) })),
    addressWidth: design.signals[addr].width,
    dataWidth: design.mems[mem].width,
    run(values, read) {
      design.regs.forEach((r, i) => m.setRegValue(i, r.init));
      regs.forEach((slot, i) => m.setRegValue(slot, BigInt(values[i])));
      for (const [slot, i] of copies) m.setRegValue(slot, BigInt(values[i]));
      const known = new Set<number>();
      const accesses: Access[] = [];
      let ended = false;
      for (let t = 0; t <= pins.limit; t++) {
        m.settle();
        if (t > 0 && m.signalNumber(boundary) === 1) {
          ended = true;
          break;
        }
        if (t === pins.limit) break;
        const a = m.signalNumber(addr);
        const write = m.signalNumber(rd) === 0;
        if (!write && !known.has(a)) {
          m.setMemValue(mem, a, BigInt(read(a, t)));
          m.settle();
        }
        known.add(a);
        accesses.push({ address: a, value: m.signalNumber(data), write });
        m.clock();
      }
      const out = regs.map((slot) => Number(m.regValue(slot)));
      for (const a of known) m.setMemValue(mem, a, 0n);
      return { registers: out, accesses, ended };
    },
  };
}

// ----- experiments ------------------------------------------------------------------------------------------------

// A deterministic generator (xorshift32), so that a discovery is the same on every run.
export class Random {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.s = x;
    return x;
  }
  below(n: number): number {
    return this.next() % n;
  }
  bits(w: number): number {
    return w >= 32 ? this.next() : this.next() & S.maskOf(w);
  }
}

// One experiment: the registers it started from, the values that its reads were answered with (by access index),
// and what the black box observed.
export type Sample = { start: number[]; script: Map<number, number>; seen: Observation };

// Values that hardware treats specially more often than chance would choose them: the extremes, the sign bits, and
// values equal or close to another value of the same experiment.
function pick(r: Random, w: number, pool: number[]): number {
  const m = S.maskOf(w);
  const roll = r.below(16);
  if (roll < 8 || w === 1) return r.bits(w);
  if (roll < 11) return [0, 1, m, m - 1, 2 ** (w - 1), 2 ** (w - 1) - 1][r.below(6)] & m;
  if (pool.length === 0) return r.bits(w);
  const other = pool[r.below(pool.length)] & m;
  return [other, (other + 1) & m, (other - 1) & m, ~other & m, (-other) & m][r.below(5)];
}

export class Lab {
  readonly box: BlackBox;
  readonly r: Random;
  runs = 0;

  constructor(box: BlackBox, seed: number) {
    this.box = box;
    this.r = new Random(seed);
  }

  // Runs one experiment. Reads at access indices that the script gives are answered from it; every other fresh
  // read is answered with a chosen value, which joins the script.
  run(start: number[], script: Map<number, number>): Sample {
    const used = new Map(script);
    const pool = [...start, ...script.values()];
    const seen = this.box.run(start, (_address, index) => {
      let v = used.get(index);
      if (v === undefined) {
        v = pick(this.r, this.box.dataWidth, pool);
        used.set(index, v);
        pool.push(v);
      }
      return v;
    });
    this.runs++;
    return { start, script: used, seen };
  }

  // An experiment from chosen registers, with the selector as the value of the first read.
  fresh(selector: number | null): Sample {
    const pool: number[] = [];
    const start = this.box.registers.map((reg) => {
      const v = pick(this.r, reg.width, pool);
      pool.push(v);
      return v;
    });
    const script = new Map<number, number>();
    if (selector !== null) script.set(0, selector);
    return this.run(start, script);
  }
}

// ----- the behaviour of one selector --------------------------------------------------------------------------------

// A leaf of a group: a register's value before the instruction, the data of a read, or a term over earlier leaves.
type GroupLeaf =
  | { kind: 'reg'; reg: number; w: number; dep: number }
  | { kind: 'data'; access: number; w: number; dep: number }
  | { kind: 'derived'; term: S.Term; w: number; dep: number };

// The behaviour of a selector in one shape: every access after the first, and every register afterwards.
export type Group = {
  kinds: string; // 'r' and 'w' per access; '' with ended false for a stop
  ended: boolean;
  leaves: GroupLeaf[];
  addresses: (S.Term | null)[]; // for access i (null for access 0, whose address is the fetch's)
  values: (S.Term | null)[]; // for a write at access i, the value written
  outputs: S.Term[]; // for register r, its value afterwards
};

// The behaviour of a selector: its groups, in the order of a decision list, and for every group but the last a test,
// a u1 term over `guard`, that is 1 for the samples of that group and 0 for those of the groups after it. Every group
// begins with the same `shared` accesses, whose terms are those of `base`; tests read only what those accesses give.
export type Behaviour = { groups: Group[]; base: Group; shared: number; tests: S.Term[]; guard: GroupLeaf[]; samples: number };

export type DiscoverOptions = {
  seed: number;
  samples: number; // experiments per selector, before those that fill rare shapes
  least: number; // samples that every shape gets, where the experiments find it often enough
  bases: number; // experiments perturbed in each leaf, to find which leaves each target depends on
  validation: number; // fresh experiments that check each selector's behaviour, in each round
  rounds: number; // rounds of learning a selector, each with the experiments that the round before got wrong
  solve: S.SolveOptions;
};

export const DEFAULT_DISCOVER: DiscoverOptions = {
  seed: 6502,
  samples: 300,
  least: 60,
  bases: 12,
  validation: 600,
  rounds: 4,
  solve: S.DEFAULT_SOLVE,
};

const shapeOf = (o: Observation): string => (o.ended ? o.accesses.map((a) => (a.write ? 'w' : 'r')).join('') : '');

// The column of every leaf of a group over some samples.
function columns(leaves: readonly GroupLeaf[], samples: readonly Sample[]): Uint32Array[] {
  const out: Uint32Array[] = [];
  const n = samples.length;
  for (const l of leaves) {
    if (l.kind === 'reg') out.push(Uint32Array.from(samples, (s) => s.start[l.reg]));
    else if (l.kind === 'data') out.push(Uint32Array.from(samples, (s) => s.seen.accesses[l.access]?.value ?? 0));
    else out.push(S.evaluate(l.term, out, n));
  }
  return out;
}

const asLeaves = (leaves: readonly GroupLeaf[], cols: readonly Uint32Array[]): S.Leaf[] =>
  leaves.map((l, i) => ({ name: `l${i}`, w: l.w, dep: l.dep, values: cols[i] }));

function remap(t: S.Term, map: readonly number[]): S.Term {
  if (t.op === 'leaf') return { ...t, n: map[t.n] };
  return { ...t, a: t.a && remap(t.a, map), b: t.b && remap(t.b, map), c: t.c && remap(t.c, map) };
}

// What each target of a shape depends on, found by changing one leaf of an experiment at a time and seeing which
// targets change. Targets: 'a<i>' the address of access i, 'v<i>' the value that write i writes, 'o<r>' register r
// afterwards. Leaves: 'r<r>' register r before, 'd<i>' the data of read i. Every experiment of the same shape joins
// `samples`: a pair that differs in one leaf and in the target is the sample that rules out a term not reading it.
function influences(lab: Lab, bases: readonly Sample[], samples: Sample[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const mark = (target: string, leaf: string): void => {
    let s = out.get(target);
    if (!s) out.set(target, (s = new Set()));
    s.add(leaf);
  };
  const box = lab.box;
  for (const base of bases) {
    const acc = base.seen.accesses;
    const pool = [...base.start, ...base.script.values()];
    const tries: { leaf: string; start: number[]; script: Map<number, number> }[] = [];
    for (let r = 0; r < box.registers.length; r++) {
      for (let k = 0; k < 2; k++) {
        const start = [...base.start];
        let v = pick(lab.r, box.registers[r].width, pool);
        if (v === start[r]) v = (v ^ 1) & S.maskOf(box.registers[r].width);
        start[r] = v;
        tries.push({ leaf: `r${r}`, start, script: base.script });
      }
    }
    for (let i = 1; i < acc.length; i++) {
      if (acc[i].write || !base.script.has(i)) continue;
      for (let k = 0; k < 2; k++) {
        const script = new Map(base.script);
        let v = pick(lab.r, box.dataWidth, pool);
        if (v === acc[i].value) v = (v ^ 1) & S.maskOf(box.dataWidth);
        script.set(i, v);
        tries.push({ leaf: `d${i}`, start: base.start, script });
      }
    }
    for (const t of tries) {
      const s = lab.run(t.start, t.script);
      const got = s.seen;
      if (shapeOf(got) !== shapeOf(base.seen)) {
        mark('shape', t.leaf);
        continue;
      }
      samples.push(s);
      for (let i = 1; i < got.accesses.length; i++) {
        if (got.accesses[i].address !== acc[i].address) mark(`a${i}`, t.leaf);
        if (got.accesses[i].write && got.accesses[i].value !== acc[i].value) mark(`v${i}`, t.leaf);
      }
      got.registers.forEach((v, r) => {
        if (v !== base.seen.registers[r]) mark(`o${r}`, t.leaf);
      });
    }
  }
  return out;
}

// Learns one group: every address, value written and register afterwards, as terms over its leaves.
function learnGroup(lab: Lab, given: readonly Sample[], opts: DiscoverOptions): Group | null {
  const samples = [...given];
  const box = lab.box;
  const first = samples[0].seen;
  const kinds = shapeOf(first);
  const ended = first.ended;
  const leaves: GroupLeaf[] = box.registers.map((reg, r) => ({ kind: 'reg', reg: r, w: reg.width, dep: -1 }));
  const n = ended ? first.accesses.length : 0;
  for (let i = 1; i < n; i++) if (!first.accesses[i].write) leaves.push({ kind: 'data', access: i, w: box.dataWidth, dep: i });
  const leafKey = (l: GroupLeaf): string | null => (l.kind === 'reg' ? `r${l.reg}` : l.kind === 'data' ? `d${l.access}` : null);
  const infl = influences(lab, samples.slice(0, opts.bases), samples);
  const widths = [...new Set([1, 4, box.dataWidth, box.addressWidth, ...box.registers.map((r) => r.width)])].sort((a, b) => a - b);
  const sopts: S.SolveOptions = { ...opts.solve, widths };

  // Finds a term for a target column (attempts below). A derived leaf is added for every term found that is not a
  // leaf itself, so that later targets can use it.
  const find = (target: Uint32Array, w: number, depLimit: number, key: string): S.Term | null => {
    const cols = columns(leaves, samples);
    const all = asLeaves(leaves, cols);
    const on = infl.get(key) ?? new Set<string>();
    const chosen: number[] = [];
    leaves.forEach((l, i) => {
      if (l.dep > depLimit) return;
      const k = leafKey(l);
      if (l.kind === 'derived' ? [...reads(l.term)].some((x) => on.has(x)) : on.has(k!)) chosen.push(i);
    });
    // Attempts: the leaves that the target depends on, and the derived leaves that read one of them; then, for a u1
    // target, every leaf.
    // Changing one leaf rarely changes a u1 target that depends on it only at a boundary (as a zero flag depends on
    // each bit of a result only when the others are 0), so the experiments can miss such a leaf; a wider target
    // changes with almost every change of a leaf it depends on.
    const every = leaves.map((_, i) => i).filter((i) => leaves[i].dep <= depLimit);
    const attempts = chosen.length < every.length && w === 1 ? [chosen, every] : [chosen];
    for (const idx of attempts) {
      const t = S.solve(idx.map((i) => all[i]), target, w, depLimit, sopts);
      if (t) return remap(t, idx);
    }
    return null;
  };
  // The registers and reads that a term reads, through derived leaves.
  const reads = (t: S.Term, out = new Set<string>()): Set<string> => {
    if (t.op === 'leaf') {
      const l = leaves[t.n];
      const k = leafKey(l);
      if (k !== null) out.add(k);
      else if (l.kind === 'derived') reads(l.term, out);
    }
    for (const x of [t.a, t.b, t.c]) if (x) reads(x, out);
    return out;
  };
  const derive = (t: S.Term): void => {
    if (t.op !== 'leaf' && t.op !== 'const') leaves.push({ kind: 'derived', term: t, w: t.w, dep: t.dep });
  };

  const addresses: (S.Term | null)[] = [null];
  const values: (S.Term | null)[] = [null];
  // For each access: the value of a write first (an address may be computed from the value written), then the
  // address.
  for (let i = 1; i < n; i++) {
    let v: S.Term | null = null;
    if (first.accesses[i].write) {
      v = find(Uint32Array.from(samples, (s) => s.seen.accesses[i].value), box.dataWidth, i - 1, `v${i}`);
      if (!v) return null;
      derive(v);
    }
    const a = find(Uint32Array.from(samples, (s) => s.seen.accesses[i].address), box.addressWidth, i - 1, `a${i}`);
    if (!a) return null;
    addresses.push(a);
    values.push(v);
    derive(a);
  }
  const outputs: S.Term[] = new Array(box.registers.length);
  // Wide registers first, so that flags can be found from their results.
  const order = box.registers.map((_, r) => r).sort((x, y) => box.registers[y].width - box.registers[x].width);
  for (const r of order) {
    const target = Uint32Array.from(samples, (s) => s.seen.registers[r]);
    const t = find(target, box.registers[r].width, Infinity, `o${r}`);
    if (!t) return null;
    outputs[r] = t;
    derive(t);
  }
  return { kinds, ended, leaves, addresses, values, outputs };
}

// The samples, of the given shape, on which a group's terms do not give what the black box observed.
function wrongIn(g: Group, samples: readonly Sample[]): Sample[] {
  if (samples.length === 0) return [];
  const cols = columns(g.leaves, samples);
  const n = samples.length;
  const bad = new Set<number>();
  const memo = new Map<S.Term, Uint32Array>();
  const check = (t: S.Term | null, w: number, want: (s: Sample) => number): void => {
    if (!t) return;
    const v = S.evaluate(t, cols, n, memo);
    const m = S.maskOf(w);
    for (let k = 0; k < n; k++) if ((v[k] & m) !== want(samples[k])) bad.add(k);
  };
  g.addresses.forEach((t, i) => check(t, 32, (s) => s.seen.accesses[i].address));
  g.values.forEach((t, i) => check(t, 32, (s) => s.seen.accesses[i].value));
  g.outputs.forEach((t, r) => check(t, g.leaves[r].w, (s) => s.seen.registers[r]));
  return [...bad].map((k) => samples[k]);
}

// Whether group h agrees with group g on g's first k accesses, on h's samples: the same kinds, and g's terms give
// h's addresses and values.
function sharesPrefix(g: Group, h: Group, k: number, samples: readonly Sample[]): boolean {
  if (!g.ended || !h.ended || g.kinds.length < k || h.kinds.length < k || g.kinds.slice(0, k) !== h.kinds.slice(0, k)) return false;
  if (samples.length === 0) return true;
  const cols = columns(g.leaves, samples);
  const n = samples.length;
  const memo = new Map<S.Term, Uint32Array>();
  for (let i = 1; i < k; i++) {
    const a = S.evaluate(g.addresses[i]!, cols, n, memo);
    for (let s = 0; s < n; s++) if (a[s] !== samples[s].seen.accesses[i].address) return false;
    const t = g.values[i];
    if (!t) continue;
    const v = S.evaluate(t, cols, n, memo);
    for (let s = 0; s < n; s++) if (v[s] !== samples[s].seen.accesses[i].value) return false;
  }
  return true;
}

// The leaves that tests read: the first group's leaves, at their own indices, then every other group's derived
// leaves that read only registers and the data of the shared prefix's reads (whose leaves have the same indices in
// every group, since the groups share the prefix's kinds).
function guardLeaves(groups: readonly Group[], shared: number): GroupLeaf[] {
  const out: GroupLeaf[] = [...groups[0].leaves];
  const base = out.filter((l) => l.kind !== 'derived').length;
  for (const g of groups.slice(1)) {
    const map: number[] = [];
    g.leaves.forEach((l, i) => {
      if (l.dep > shared - 1) return;
      if (l.kind !== 'derived') {
        if (i < base) map[i] = i;
        return;
      }
      const reads = (t: S.Term): boolean => (t.op === 'leaf' ? map[t.n] !== undefined : [t.a, t.b, t.c].every((x) => !x || reads(x)));
      if (!reads(l.term)) return;
      map[i] = out.length;
      out.push({ kind: 'derived', term: remap(l.term, map), w: l.w, dep: l.dep });
    });
  }
  return out;
}

// Learns the behaviour of one selector, or null when some target or test was not found.
export function learnSelector(lab: Lab, selector: number, opts: DiscoverOptions): { behaviour: Behaviour | null; failure: string | null } {
  const bySample = new Map<string, Sample[]>();
  const add = (s: Sample): void => {
    const k = shapeOf(s.seen);
    let list = bySample.get(k);
    if (!list) bySample.set(k, (list = []));
    list.push(s);
  };
  for (let k = 0; k < opts.samples; k++) add(lab.fresh(selector));
  // Shapes found in at least 1% of the experiments get at least `least` samples.
  for (let extra = 0; extra < opts.samples * 10; extra++) {
    const thin = [...bySample.values()].some((l) => l.length < opts.least && l.length * 100 >= opts.samples);
    if (!thin) break;
    add(lab.fresh(selector));
  }
  let shapes = [...bySample.entries()].filter(([, l]) => l.length * 100 >= opts.samples || l.length >= opts.least / 4);
  // The most common shape first.
  shapes.sort((x, y) => y[1].length - x[1].length);
  let failure: string | null = null;
  for (let round = 0; round < opts.rounds; round++) {
    const groups: Group[] = [];
    for (const [kinds, list] of shapes) {
      const g = learnGroup(lab, list, opts);
      if (!g) {
        failure = `no terms for the shape "${kinds || 'stop'}"`;
        return { behaviour: null, failure };
      }
      groups.push(g);
    }
    // The shared prefix: the longest prefix of accesses on which every group agrees with the first.
    let shared = Math.min(...groups.map((g) => (g.ended ? g.kinds.length : 1)));
    while (shared > 1 && !groups.every((g, i) => sharesPrefix(groups[0], g, shared, shapes[i][1]))) shared--;
    if (groups.length === 1) shared = groups[0].ended ? groups[0].kinds.length : 1;
    // Tests, as a decision list: each test is 1 for the samples of one group and 0 for those of the groups not yet
    // chosen; the group whose test is found first comes first. A test reads the leaves that the shared prefix
    // gives (guardLeaves).
    const base = groups[0];
    const guard = guardLeaves(groups, shared);
    let left = shapes.map((_, i) => i);
    const order: number[] = [];
    const tests: S.Term[] = [];
    while (left.length > 1) {
      const rest = left.flatMap((i) => shapes[i][1]);
      const cols = columns(guard, rest);
      let found = -1;
      for (const i of left) {
        const target = Uint32Array.from(rest, (s) => (shapeOf(s.seen) === shapes[i][0] ? 1 : 0));
        const t = S.solve(asLeaves(guard, cols), target, 1, shared - 1, { ...opts.solve, budget: opts.solve.budget / 3 });
        if (t) {
          tests.push(t);
          found = i;
          break;
        }
      }
      if (found < 0) {
        failure = `no test that tells the shapes ${left.map((i) => `"${shapes[i][0] || 'stop'}"`).join(', ')} apart`;
        return { behaviour: null, failure };
      }
      order.push(found);
      left = left.filter((i) => i !== found);
    }
    order.push(...left);
    groups.splice(0, groups.length, ...order.map((i) => groups[i]));
    shapes = order.map((i) => shapes[i]);
    const behaviour: Behaviour = { groups, base, shared, tests, guard, samples: shapes.reduce((k, [, l]) => k + l.length, 0) };
    // Fresh experiments: each one that the behaviour gets wrong joins the samples of its shape.
    let wrong = 0;
    const fresh: Sample[] = [];
    for (let k = 0; k < opts.validation; k++) fresh.push(lab.fresh(selector));
    const byShape = new Map<string, Sample[]>();
    for (const s of fresh) {
      const k = shapeOf(s.seen);
      if (!byShape.has(k)) byShape.set(k, []);
      byShape.get(k)!.push(s);
    }
    // Which group the tests choose for each fresh sample.
    const chosen = chooseGroups(behaviour, fresh);
    fresh.forEach((s, k) => {
      const g = chosen[k];
      if (g < 0 || groups[g].kinds !== shapeOf(s.seen) || groups[g].ended !== s.seen.ended) {
        wrong++;
        add(s);
      }
    });
    for (const [k, list] of byShape) {
      const gi = groups.findIndex((g) => g.kinds === k);
      if (gi < 0) continue;
      for (const s of wrongIn(groups[gi], list)) {
        wrong++;
        add(s);
      }
    }
    if (wrong === 0) return { behaviour, failure: null };
    shapes = [...bySample.entries()].filter(([, l]) => l.length * 100 >= opts.samples || l.length >= opts.least / 4);
    shapes.sort((x, y) => y[1].length - x[1].length);
    failure = `${wrong} of ${opts.validation} fresh experiments disagree`;
  }
  return { behaviour: null, failure };
}

// The group that the tests of a behaviour choose for each sample (-1 when a sample lacks a shared access).
function chooseGroups(b: Behaviour, samples: readonly Sample[]): number[] {
  const ok = samples.map((s) => s.seen.accesses.length >= b.shared);
  const cols = columns(b.guard, samples);
  const tv = b.tests.map((t) => S.evaluate(t, cols, samples.length));
  return samples.map((_, k) => {
    if (!ok[k]) return b.groups.length === 1 ? 0 : -1;
    for (let i = 0; i < tv.length; i++) if (tv[i][k] === 1) return i;
    return b.groups.length - 1;
  });
}

// ----- the whole processor -----------------------------------------------------------------------------------------

export type Discovery = {
  registers: Register[];
  addressWidth: number;
  dataWidth: number;
  fetch: S.Term; // the address of the first access, over the registers
  behaviours: (Behaviour | null)[]; // by selector
  failures: Map<number, string>;
  runs: number;
};

// Discovers every selector, or those of `only` (whose behaviours are the same as in a discovery of every selector:
// each selector's experiments come from a generator seeded by the seed and the selector alone).
export function discover(box: BlackBox, opts: DiscoverOptions = DEFAULT_DISCOVER, only: readonly number[] | null = null, log: (s: string) => void = () => {}): Discovery {
  const lab = new Lab(box, opts.seed);
  let runs = 0;
  // The address of the first access, over the registers.
  const first: Sample[] = [];
  for (let k = 0; k < 200; k++) first.push(lab.fresh(null));
  if (!first.every((s) => s.seen.accesses.length > 0 && !s.seen.accesses[0].write)) throw new Error('an instruction does not begin with a read');
  const regLeaves: S.Leaf[] = box.registers.map((reg, r) => ({ name: reg.name, w: reg.width, dep: -1, values: Uint32Array.from(first, (s) => s.start[r]) }));
  const fetch = S.solve(regLeaves, Uint32Array.from(first, (s) => s.seen.accesses[0].address), box.addressWidth, -1, opts.solve);
  if (!fetch) throw new Error('no term for the address of the first access');
  const behaviours: (Behaviour | null)[] = [];
  const failures = new Map<number, string>();
  const count = 2 ** box.dataWidth;
  for (let v = 0; v < count; v++) {
    if (only && !only.includes(v)) {
      behaviours.push(null);
      continue;
    }
    const start = performance.now();
    const own = new Lab(box, (opts.seed ^ Math.imul(v + 1, 0x9e3779b1)) >>> 0);
    const { behaviour, failure } = learnSelector(own, v, opts);
    runs += own.runs;
    behaviours.push(behaviour);
    if (failure) failures.set(v, failure);
    log(`${v.toString(16).padStart(2, '0')}: ${failure ?? `${behaviour!.groups.length} shape(s)`} (${(performance.now() - start).toFixed(0)} ms)`);
  }
  return { registers: [...box.registers], addressWidth: box.addressWidth, dataWidth: box.dataWidth, fetch, behaviours, failures, runs: runs + lab.runs };
}

// ----- writing the description ---------------------------------------------------------------------------------------

const hexOf = (v: number): string => v.toString(16).toUpperCase();

// The text of a term, whose leaf i is written as names[i].
export function termText(t: S.Term, names: readonly string[]): string {
  const at = (x: S.Term, w: number): string => {
    const s = termText(x, names);
    if (x.w === w) return s;
    if (x.w < w) return x.op === 'const' ? `${w}'h${hexOf(x.n)}` : `zext(${s}, ${w})`;
    return `${paren(s)}[${w - 1}:0]`;
  };
  const paren = (s: string): string => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : `(${s})`);
  switch (t.op) {
    case 'leaf': return names[t.n];
    case 'const': return `${t.w}'h${hexOf(t.n)}`;
    case 'add': return `${paren(at(t.a!, t.w))} + ${paren(at(t.b!, t.w))}`;
    case 'sub': return `${paren(at(t.a!, t.w))} - ${paren(at(t.b!, t.w))}`;
    case 'and': {
      // Operands wider than the result are cut to it: the bits above it are 0 in the narrower operand.
      return `${paren(at(t.a!, t.w))} & ${paren(at(t.b!, t.w))}`;
    }
    case 'or': return `${paren(at(t.a!, t.w))} | ${paren(at(t.b!, t.w))}`;
    case 'xor': return `${paren(at(t.a!, t.w))} ^ ${paren(at(t.b!, t.w))}`;
    case 'not': return `~${paren(termText(t.a!, names))}`;
    case 'slice': {
      const s = paren(termText(t.a!, names));
      return t.w === 1 ? `${s}[${t.n}]` : `${s}[${t.n + t.w - 1}:${t.n}]`;
    }
    case 'shl': return `${paren(at(t.a!, t.w))} << 1`;
    case 'shr': return `${paren(at(t.a!, t.w))} >> 1`;
    case 'cat': {
      const parts: string[] = [];
      const flat = (x: S.Term): void => {
        if (x.op === 'cat') {
          flat(x.a!);
          flat(x.b!);
        } else parts.push(x.op === 'const' ? `${x.w}'h${hexOf(x.n)}` : termText(x, names));
      };
      flat(t);
      return `cat(${parts.join(', ')})`;
    }
    case 'eq': return `${paren(termText(t.a!, names))} == ${paren(termText(t.b!, names))}`;
    case 'ltu': return `${paren(termText(t.a!, names))} < ${paren(termText(t.b!, names))}`;
    case 'zero': return `${paren(termText(t.a!, names))} == 0`;
    case 'sext': return `sext(${termText(t.a!, names)}, ${t.w})`;
    case 'mux': return `${paren(termText(t.a!, names))} ? ${paren(at(t.b!, t.w))} : ${paren(at(t.c!, t.w))}`;
  }
}

// The description of a discovery: one component whose tick runs one instruction. A selector whose behaviour was
// not found stops the processor, as `halted` does.
export function emit(d: Discovery, name: string, comment: string): string {
  const L: string[] = [];
  const out = (indent: number, s: string): void => {
    L.push(`${'  '.repeat(indent)}${s}`);
  };
  for (const line of comment.split('\n')) L.push(`// ${line}`.trimEnd());
  L.push('');
  L.push(`component ${name} {`);
  out(1, 'out sync: u1; // 1 while the processor runs instructions; 0 once it has stopped');
  out(1, 'out known: u1; // 1 while the selector of the next instruction has a discovered behaviour');
  out(0, '');
  for (const r of d.registers) out(1, `reg ${r.name}: u${r.width};`);
  out(1, 'reg halted: u1;');
  out(1, `mem m: u${d.dataWidth}[${2 ** d.addressWidth}];`);
  out(0, '');
  const regNames = d.registers.map((r) => r.name);
  const fetch = termText(d.fetch, regNames);
  const knownList = d.behaviours.map((b, v) => (b ? v : -1)).filter((v) => v >= 0);
  out(1, 'comb {');
  out(2, 'sync = !halted;');
  out(2, `known = KNOWN[m[${fetch}]];`);
  out(1, '}');
  out(0, '');
  const known = Array.from({ length: 2 ** d.dataWidth }, (_, v) => (knownList.includes(v) ? 1 : 0));
  out(1, `const KNOWN: u1[${known.length}] = [${known.join(', ')}];`);
  out(0, '');
  out(1, 'tick {');
  out(2, 'if halted == 1 {');
  out(3, 'return;');
  out(2, '}');
  out(2, `let d0: u${d.dataWidth} = m[${fetch}];`);
  out(2, 'match d0 {');
  d.behaviours.forEach((b, v) => {
    if (!b) return;
    out(3, `${d.dataWidth}'h${hexOf(v)} => {`);
    emitBehaviour(b, d, out, 4);
    out(3, '}');
  });
  out(3, '_ => { halted = 1; }');
  out(2, '}');
  out(1, '}');
  L.push('}');
  return `${L.join('\n')}\n`;
}

function emitBehaviour(b: Behaviour, d: Discovery, out: (indent: number, s: string) => void, indent: number): void {
  // The shared prefix and the tests, with the first group's leaves.
  const g0 = b.base;
  const need0 = declarer({ ...g0, leaves: b.guard }, 'p', d, out);
  for (let i = 1; i < b.shared; i++) emitAccess(g0, i, need0, out, indent, d);
  if (b.groups.length === 1) {
    emitRest(g0, b.shared, need0, d, out, indent);
    return;
  }
  const tests = b.tests.map((t) => need0.text(t, indent));
  b.groups.forEach((g, gi) => {
    const head = gi === 0 ? 'if' : gi < b.groups.length - 1 ? '} else if' : '} else';
    out(indent, gi < b.groups.length - 1 ? `${head} (${tests[gi]}) == 1 {` : `${head} {`);
    emitRest(g, b.shared, g === g0 ? need0.inner() : declarer(g, `g${gi}_`, d, out), d, out, indent + 1);
  });
  out(indent, '}');
}

// Writes terms over a group's leaves: registers and reads by their names, and each derived leaf as a `let`,
// declared before the first statement that needs it.
type Declarer = { text: (t: S.Term, indent: number) => string; inner: () => Declarer };

function declarer(g: Group, prefix: string, d: Discovery, out: (indent: number, s: string) => void, done: Set<number> = new Set(), parentPrefix = prefix): Declarer {
  const names = g.leaves.map((l, i) => (l.kind === 'reg' ? d.registers[l.reg].name : l.kind === 'data' ? `d${l.access}` : `${done.has(i) ? parentPrefix : prefix}${i}`));
  const need = (t: S.Term, indent: number): void => {
    if (t.op === 'leaf') {
      const l = g.leaves[t.n];
      if (l.kind === 'derived' && !done.has(t.n)) {
        need(l.term, indent);
        out(indent, `let ${names[t.n]}: u${l.w} = ${termText(l.term, names)};`);
        done.add(t.n);
      }
      return;
    }
    for (const x of [t.a, t.b, t.c]) if (x) need(x, indent);
  };
  return {
    text: (t, indent) => {
      need(t, indent);
      return termText(t, names);
    },
    // For a nested block: leaves declared so far keep their names; the rest are declared inside it.
    inner: () => declarer(g, `${prefix}i`, d, out, new Set(done), prefix),
  };
}

// The text of a term as a value of width w: zero-extended or cut to it.
function textAt(t: S.Term, w: number, dec: Declarer, indent: number): string {
  const s = dec.text(t, indent);
  if (t.w === w) return s;
  if (t.op === 'const') return `${w}'h${hexOf(t.n & S.maskOf(w))}`;
  return t.w < w ? `zext(${s}, ${w})` : `(${s})[${w - 1}:0]`;
}

function emitAccess(g: Group, i: number, dec: Declarer, out: (indent: number, s: string) => void, indent: number, d: Discovery): void {
  const a = textAt(g.addresses[i]!, d.addressWidth, dec, indent);
  if (g.kinds[i] === 'w') out(indent, `m[${a}] = ${textAt(g.values[i]!, d.dataWidth, dec, indent)};`);
  else out(indent, `let d${i}: u${d0Width(g, i)} = m[${a}];`);
}

const d0Width = (g: Group, i: number): number => g.leaves.find((l) => l.kind === 'data' && l.access === i)!.w;

function emitRest(g: Group, shared: number, dec: Declarer, d: Discovery, out: (indent: number, s: string) => void, indent: number): void {
  if (g.ended) for (let i = shared; i < g.kinds.length; i++) emitAccess(g, i, dec, out, indent, d);
  const changes: string[] = [];
  g.outputs.forEach((t, r) => {
    const l = t.op === 'leaf' ? g.leaves[t.n] : null;
    if (l && l.kind === 'reg' && l.reg === r) return;
    const w = d.registers[r].width;
    out(indent, `let next_${d.registers[r].name}: u${w} = ${textAt(t, w, dec, indent)};`);
    changes.push(d.registers[r].name);
  });
  for (const r of changes) out(indent, `${r} = next_${r};`);
  if (!g.ended) out(indent, 'halted = 1;');
}
