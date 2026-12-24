// The rule by which a number of a running machine goes on: what it becomes in a turn (turns.ts), as expressions of what the
// machine kept at the turn's start, and which of them it becomes when.
//
// Three things together find it:
//   - Following a turn (Turns.follow) gives the expression that the number was computed with, and the conditions that
//     decided what the machine did in it.
//   - The turns that the machine went through say which of the conditions found so far matter to the number: a small tree
//     of conditions (Rule) is made that gives, for every turn, an expression that is right in it. A turn that no expression
//     found so far is right in is followed.
//   - Trials on the machine itself (Turns.outcome) put the tree to the test: a turn is lived again with other values in the
//     places that the conditions name, and a trial that comes out otherwise than the tree says is one more turn to learn
//     from.
// When two turns came out differently though all that is known to matter was the same in both, turns lived again with a part
// of the one's places in the other tell which place it was that mattered, and it is taken among those that are known.
//
// Nothing here knows what machine it is, or of what kind its programs are: a game made in UGM, which has none, is found out
// about in the same way.

import { bin, cat, constant, INPUT, isC, leaf, leavesOf, PASSING, slice, type Cell, type Node } from './trace.ts';
import { cellKey, evaluate, keyOf, leafKey, Plain, TABLED, whole, type Tables } from './plain.ts';
import type { Given, Turns } from './turns.ts';
import { same, widthOf } from './past.ts';
import { big, toVal, type Val } from './values.ts';

// value null: what the number becomes in such a case was not found.
export type Rule = { k: 'is'; value: Node | null } | { k: 'if'; cond: Node; then: Rule; else: Rule };

export type Logic = {
  rule: Rule | null; // null while there is none
  turns: number; // the turns that the machine went through
  right: number; // in how many of them the number became what the rule says
  trials: number; // how many trials in a row came out as the rule says, since the last that did not
  followed: number; // how many turns were followed
};

export type Options = {
  trials?: number; // how many trials in a row have to come out as the rule says
  ms?: number; // about how long it may take
};

const MOST_FOLLOWED = 400;
const MOST_LEAVES = 96; // the most places that are taken to matter
const MOST_CASES = 8; // how many values a place holds at most that is not followed, and says by its value which case it is
const MOST_DEEP = 24; // conditions, one within the other
const BATCH = 20; // how many trials are made before the rule is looked at again

// A turn that was lived: a turn of the machine's with `given` in some places, what the places known to matter held at its
// start, and the number at its end. `followed`: in which round. `weight`: how many of the machine's own turns it stands for.
type Sample = { turn: number; given: Given; x: Map<number, Val>; end: Val; followed: number; weight: number };

// The place that a leaf is what was held in.
export const placeOf = (x: Node): Cell => (x.op === 'input' ? { slot: x.signal, index: INPUT } : (x as Node & { op: 'cell' }).cell);

class Learner {
  private readonly turns: Turns;
  private readonly cells: readonly Cell[]; // of the number, the highest first
  private readonly width: number;
  readonly leaves: Cell[] = [];
  private readonly plain: Plain;
  private readonly tables: Tables;
  private samples: Sample[] = [];
  private readonly formulas = new Map<string, { node: Node; round: number; right: boolean[] }>(); // `right`: by sample
  private readonly conds = new Map<string, { node: Node; is: boolean[] }>(); // `is`: by sample
  private readonly opaque = new Set<number>(); // the leaves that are not followed
  followed = 0;
  trials = 0;
  private round = 1; // of the leaves: a sample followed in an earlier one is followed again when it is needed
  private seed = 0x2545f491;
  // The places that a processor works with, and those with other values in which the machine goes astray.
  private readonly busy: Set<number>;

  constructor(turns: Turns, cells: readonly Cell[]) {
    this.turns = turns;
    this.cells = cells;
    this.width = cells.reduce((n, c) => n + widthOf(turns.design, c), 0);
    this.tables = { table: (t, i) => turns.design.tables[t].values[i] ?? 0n, mem: turns.contents };
    this.plain = new Plain(this.tables);
    this.busy = new Set(turns.busy().map(cellKey));
    this.leaves.push(...cells, ...turns.varied.filter((c) => c.index === INPUT));
    this.sampled();
  }

  private random(n: number): number {
    let x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed % n;
  }

  private knows(c: Cell): boolean {
    return this.leaves.some((l) => same(l, c));
  }

  // What the number is when its cells hold `values`.
  private joined(values: readonly Val[]): Val {
    if (values.length === 1) return values[0];
    return toVal(values.reduce<bigint>((n, v, i) => (n << BigInt(widthOf(this.turns.design, this.cells[i]))) | big(v), 0n), this.width);
  }

  // The samples of the machine's own turns, those that are alike in every known place and came out alike as one.
  private sampled(): void {
    const trials = this.samples.filter((s) => s.given.length > 0);
    const by = new Map<string, Sample>();
    for (let turn = 0; turn < this.turns.count; turn++) {
      const end = this.joined(this.cells.map((c) => this.turns.at(turn + 1, c)));
      const x = this.heldBy(turn, []);
      const key = [...x.values(), end].join();
      const had = by.get(key);
      if (had) had.weight++;
      else by.set(key, { turn, given: [], x, end, followed: 0, weight: 1 });
    }
    for (const s of trials) s.x = this.heldBy(s.turn, s.given);
    this.samples = [...by.values(), ...trials];
  }

  private heldBy(turn: number, given: Given): Map<number, Val> {
    const x = new Map(this.leaves.map((c) => [cellKey(c), this.turns.at(turn, c)]));
    for (const [c, v] of given) if (x.has(cellKey(c))) x.set(cellKey(c), v);
    return x;
  }

  // More places are known to matter. What was found without them may still be right in many a turn, and what is found with
  // them comes before it.
  private renew(cells: readonly Cell[]): void {
    this.leaves.push(...cells);
    this.round++;
    for (const c of this.conds.values()) c.is = [];
    for (const f of this.formulas.values()) f.right = [];
    this.sampled();
  }

  private value(x: Node, s: Sample): Val {
    return evaluate(x, (k) => s.x.get(k)!, this.tables);
  }

  // The places that are followed.
  private get open(): Cell[] {
    return this.leaves.filter((c) => !this.opaque.has(cellKey(c)));
  }

  private hide(c: Cell): void {
    this.opaque.add(cellKey(c));
    const w = widthOf(this.turns.design, c);
    const x = leaf(w, toVal(0n, w), c.index === INPUT ? { op: 'input', signal: c.slot } : { op: 'cell', cell: c });
    const values = this.turns.values(c, MOST_CASES + 1);
    if (c.index === INPUT || values.length > MOST_CASES) for (let k = 0; k < w; k++) this.condition(slice(x, k, 1));
    else for (const v of values) this.condition(bin('eq', x, constant(w, v)));
  }

  // Follows a sample, and takes what it shows. False when it could not be followed.
  private follow(s: Sample): boolean {
    let f = this.turns.follow(s.turn, s.given, this.open, this.cells);
    // A place that says where a program goes on, such as the address that a routine returns to, and an input that a machine
    // looks at in every tick make too much follow from them: such a place is not followed, and what it held says by itself
    // which case it is.
    while (!f && this.open.length > 0) {
      const matters = this.open.map((c) => this.turns.matters(s.turn, s.given, [c]));
      this.hide(this.open[matters.indexOf(Math.max(...matters))]);
      f = this.turns.follow(s.turn, s.given, this.open, this.cells);
    }
    s.followed = this.round;
    this.followed++;
    if (!f) return false;
    const end = f.ends.reduce(cat);
    // A number that was computed from a place that did not always hold the same: the place matters.
    const from = new Map<number, Cell>();
    const look = (x: Node): void => {
      if (isC(x)) for (const c of x.from) if (this.turns.varies(c) && !this.busy.has(cellKey(c)) && !this.knows(c)) from.set(cellKey(c), c);
      if ('a' in x) look(x.a);
      if ('b' in x) look(x.b);
    };
    look(end);
    if (from.size > 0 && this.leaves.length + from.size <= MOST_LEAVES) {
      this.renew([...from.values()]);
      return this.follow(this.samples.find((x) => x.turn === s.turn && x.given === s.given) ?? this.samples[0]);
    }
    const x = this.plain.of(end);
    if (whole(x)) this.formulas.set(keyOf(x), { node: x, round: this.round, right: [] });
    for (const c of f.decided) this.condition(c);
    return true;
  }

  private condition(x: Node): void {
    let y = this.plain.of(x);
    if (y.op === 'not') y = y.a;
    if (isC(y) || !whole(y)) return;
    // Of two conditions that are both so, each is one.
    if (y.op === 'and' || y.op === 'or') { this.condition(y.a); this.condition(y.b); return; }
    const k = keyOf(y);
    if (!this.conds.has(k)) this.conds.set(k, { node: y, is: [] });
  }

  private rightIn(f: { node: Node; right: boolean[] }, s: number): boolean {
    return (f.right[s] ??= this.value(f.node, this.samples[s]) === this.samples[s].end);
  }

  // The rule for the samples `of`; or those among them that nothing known tells apart. With `anyhow`, a rule that is right
  // in as many as it can.
  private tree(of: readonly number[], anyhow: boolean, depth = 0): { rule: Rule } | { alike: number[] } {
    const formulas = [...this.formulas.values()].sort((a, b) => b.round - a.round || a.node.n - b.node.n);
    // To each sample the formula that is right in most.
    let left = [...of];
    const label = new Map<number, number>();
    let commonest: Node | null = null;
    for (let n = 0; left.length > 0; n++) {
      let best: number[] = [];
      for (const f of formulas) {
        const r = left.filter((s) => this.rightIn(f, s));
        if (n === 0 && r.length > best.length) commonest = f.node;
        if (r.length > best.length) best = r;
        if (n === 0 && r.length === of.length) return { rule: { k: 'is', value: f.node } };
      }
      if (best.length === 0) {
        if (!anyhow) return { alike: left };
        best = left;
      }
      best.forEach((s) => label.set(s, n));
      const taken = new Set(best);
      left = left.filter((s) => !taken.has(s));
    }
    const entropy = (part: readonly number[]): number => {
      const count = new Map<number, number>();
      for (const s of part) count.set(label.get(s)!, (count.get(label.get(s)!) ?? 0) + 1);
      return [...count.values()].reduce((e, n) => e - n * Math.log2(n / part.length), 0);
    };
    let best: { node: Node; cost: number; yes: number[]; no: number[] } | null = null;
    const now = entropy(of);
    if (depth < MOST_DEEP) for (const c of this.conds.values()) {
      const yes: number[] = [];
      const no: number[] = [];
      for (const s of of) ((c.is[s] ??= big(this.value(c.node, this.samples[s])) === 1n) ? yes : no).push(s);
      if (yes.length === 0 || no.length === 0) continue;
      const cost = entropy(yes) + entropy(no) + 0.01 * c.node.n;
      if ((!best || cost < best.cost) && (!anyhow || cost < now)) best = { node: c.node, cost, yes, no };
    }
    if (!best) return anyhow ? { rule: { k: 'is', value: commonest } } : { alike: [...of] };
    const a = this.tree(best.yes, anyhow, depth + 1);
    if ('alike' in a) return a;
    const b = this.tree(best.no, anyhow, depth + 1);
    if ('alike' in b) return b;
    // A condition that a side does without is none.
    const all = (r: Rule, part: readonly number[]): boolean => part.every((s) => this.says(r, this.samples[s]) === this.samples[s].end);
    if (all(a.rule, best.no)) return a;
    if (all(b.rule, best.yes)) return b;
    // Nor is one with which a rule that is not right in all is not right in more.
    const right = (r: Rule, part: readonly number[]): number => part.reduce((n, s) => n + Number(this.says(r, this.samples[s]) === this.samples[s].end), 0);
    const plain: Rule = { k: 'is', value: commonest };
    if (anyhow && right(a.rule, best.yes) + right(b.rule, best.no) <= right(plain, of)) return { rule: plain };
    return { rule: { k: 'if', cond: best.node, then: a.rule, else: b.rule } };
  }

  ruleOf(anyhow = false): { rule: Rule } | { alike: number[] } {
    return this.tree(this.samples.map((_, i) => i), anyhow);
  }

  private says(r: Rule, s: Sample): Val | null {
    const x = applied(r, (c) => big(this.value(c, s)) === 1n);
    return x && this.value(x, s);
  }

  // In how many of the machine's own turns a rule is right.
  right(r: Rule): number {
    return this.samples.reduce((n, s) => n + (s.given.length === 0 && this.says(r, s) === s.end ? s.weight : 0), 0);
  }

  // Of samples that nothing known tells apart though they came out differently, follows some, or finds a place that
  // matters. False when neither helps.
  tell(alike: readonly number[]): boolean {
    const of = alike.map((s) => this.samples[s]);
    const formulas = [...this.formulas.values()];
    const unexplained = alike.filter((s) => !formulas.some((f) => this.rightIn(f, s))).map((s) => this.samples[s]);
    const next = (all: readonly Sample[]): Sample | undefined => all.find((s) => s.followed !== this.round);
    const first = next(unexplained);
    if (first) { this.follow(first); return true; }
    // Two that came out by different formulas.
    for (const a of of.slice(0, 12)) for (const b of of) {
      const f = formulas.find(({ node }) => this.value(node, a) === a.end && this.value(node, b) !== b.end);
      if (!f) continue;
      const c = this.difference(a, b, f.node);
      if (c) {
        this.renew([c]);
        if (this.busy.has(cellKey(c))) this.hide(c);
        return true;
      }
      const one = next([a, b]);
      if (one) { this.follow(one); return true; }
    }
    const any = next(of);
    if (any) this.follow(any);
    return any !== undefined;
  }

  // A place that matters: with what sample b has in it, sample a comes out otherwise than formula f says.
  private difference(a: Sample, b: Sample, f: Node): Cell | null {
    const held = (s: Sample, c: Cell): Val => s.given.find(([x]) => same(x, c))?.[1] ?? this.turns.at(s.turn, c);
    // Those of a large memory first, then those of a small one, then registers; and last what a processor works with.
    const kind = (c: Cell): number => (this.busy.has(cellKey(c)) ? 3 : c.index < 0 ? 2 : this.turns.design.mems[c.slot].size <= PASSING ? 1 : 0);
    let differ = this.turns.varied.filter((c) => c.index !== INPUT && !this.knows(c) && held(a, c) !== held(b, c)).sort((x, y) => kind(x) - kind(y));
    const said = this.value(f, a);
    // Whether it comes out as f says: null when the machine goes astray.
    const goes = (cells: readonly Cell[]): boolean | null => {
      const o = this.outcome(a.turn, [...a.given, ...cells.map((c): [Cell, Val] => [c, held(b, c)])]);
      return o === null ? null : o === said;
    };
    // The place with which, after those before it, it comes out as with all of `cells`, which is not as f says.
    const place = (cells: readonly Cell[], o: boolean | null): Cell => {
      let lo = 0;
      let hi = cells.length;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (goes(cells.slice(0, mid)) !== o) lo = mid; else hi = mid;
      }
      return cells[hi - 1];
    };
    for (;;) {
      const cells = differ.filter((c) => !this.busy.has(cellKey(c)));
      const o = cells.length === 0 ? true : goes(cells);
      if (o === true) break;
      const c = place(cells, o);
      if (o === false) return c;
      this.busy.add(cellKey(c));
    }
    // Nothing that a game keeps, so the program was somewhere else when the turn began, and a place of few values says where.
    for (;;) {
      const o = differ.length === 0 ? true : goes(differ);
      if (o === true) return null;
      const c = place(differ, o);
      if (this.turns.values(c, MOST_CASES + 1).length <= MOST_CASES) return c;
      differ = differ.filter((x) => x !== c);
    }
  }

  private outcome(turn: number, given: Given): Val | null {
    const o = this.turns.outcome(turn, given, this.cells);
    return o && this.joined(o);
  }

  // Lives a turn again with something changed: other values, that they held in other turns, in some places that the rule
  // reads; a value with which one of the conditions found just turns; or what another turn began with in every place that
  // is not known to matter. False when it came out otherwise than the rule says, and it is then a sample.
  trial(rule: Rule, places: readonly { cell: Cell; values: Val[] }[]): boolean {
    const from = this.samples[this.random(this.samples.length)];
    const given = new Map<number, [Cell, Val]>(from.given.map((g) => [cellKey(g[0]), [g[0], g[1]]]));
    const kind = this.random(6);
    if (kind === 0) {
      const turn = this.random(this.turns.count);
      for (const c of this.turns.varied) {
        if (c.index === INPUT || this.busy.has(cellKey(c)) || this.knows(c)) continue;
        const v = this.turns.at(turn, c);
        if (v !== this.turns.at(from.turn, c)) given.set(cellKey(c), [c, v]);
      }
    } else if (kind > 1) {
      const one = this.turning(rule, from);
      if (!one) return true;
      given.set(cellKey(one[0]), one);
    } else {
      for (let n = 1 + this.random(3); n > 0 && places.length > 0; n--) {
        const p = places[this.random(places.length)];
        given.set(cellKey(p.cell), [p.cell, p.values[this.random(p.values.length)]]);
      }
    }
    const { turn } = from;
    const all = [...given.values()];
    const end = this.outcome(turn, all);
    if (end === null) return true;
    const s: Sample = { turn, given: all, x: this.heldBy(turn, all), end, followed: 0, weight: 1 };
    if (this.says(rule, s) === end) { this.trials++; return true; }
    this.trials = 0;
    this.samples.push(s);
    return false;
  }

  // A place, and a value for it, with which one of the conditions by which the rule comes to what it is in a sample turns.
  private turning(rule: Rule, from: Sample): [Cell, Val] | null {
    const on: Node[] = [];
    for (let x = rule; x.k === 'if'; x = big(this.value(x.cond, from)) === 1n ? x.then : x.else) on.push(x.cond);
    if (on.length === 0) return null;
    const node = on[this.random(on.length)];
    const leaves = leavesOf(node).filter((x) => x.w <= TABLED);
    if (leaves.length === 0) return null;
    const x = leaves[this.random(leaves.length)];
    const cell = placeOf(x);
    const held = (v: number): Val => evaluate(node, (k) => (k === leafKey(x) ? v : from.x.get(k)!), this.tables);
    const now = held(Number(from.x.get(leafKey(x))!));
    const turns: number[] = [];
    if (this.opaque.has(cellKey(cell)) || this.turns.values(cell, 6).length < 6) turns.push(...this.turns.values(cell).map(Number).filter((v) => held(v) !== now));
    else for (let v = 0; v < 2 ** x.w; v++) if (held(v) !== now && ((v > 0 && held(v - 1) === now) || (v < 2 ** x.w - 1 && held(v + 1) === now))) turns.push(v);
    return turns.length === 0 ? null : [cell, turns[this.random(turns.length)]];
  }

  // The places that a rule reads, and the values to try in each: those that it held, and, for a number of many values, those
  // beside the ends of the conditions.
  places(rule: Rule): { cell: Cell; values: Val[] }[] {
    const out = new Map<number, { cell: Cell; values: Set<Val> }>();
    const see = (x: Node): void => {
      const leaves = leavesOf(x);
      for (const l of leaves) if (!out.has(leafKey(l))) out.set(leafKey(l), { cell: placeOf(l), values: new Set(this.turns.values(placeOf(l), 256)) });
      if (leaves.length !== 1 || this.turns.values(placeOf(leaves[0]), 6).length < 6) return;
      const { values } = out.get(leafKey(leaves[0]))!;
      const w = leaves[0].w;
      const ends = (y: Node): void => {
        if (isC(y) && y.w === w) for (const d of [-1n, 0n, 1n]) values.add(toVal(BigInt.asUintN(w, big(y.v) + d), w));
        if ('a' in y) ends(y.a);
        if ('b' in y) ends(y.b);
      };
      ends(x);
    };
    expressionsOf(rule).forEach(see);
    return [...out.values()].map((p) => ({ cell: p.cell, values: [...p.values] })).filter((p) => p.values.length > 1);
  }
}

// The expression that a rule comes to.
export function applied(r: Rule, holds: (cond: Node) => boolean): Node | null {
  while (r.k === 'if') r = holds(r.cond) ? r.then : r.else;
  return r.value;
}

// The conditions and the values of a rule.
export const expressionsOf = (r: Rule): Node[] => (r.k === 'if' ? [r.cond, ...expressionsOf(r.then), ...expressionsOf(r.else)] : r.value ? [r.value] : []);

const shape = (r: Rule): string => (r.k === 'is' ? (r.value ? keyOf(r.value) : '') : `[${keyOf(r.cond)}|${shape(r.then)}|${shape(r.else)}]`);

// Finds the rule of the number that the machine keeps at `cells`, the highest first. Yields what it has so far, so that a
// host can do other things between.
export function* logicOf(turns: Turns, cells: readonly Cell[], { trials = 300, ms = 60000 }: Options = {}): Generator<Logic, Logic> {
  const end = performance.now() + ms;
  const l = new Learner(turns, cells);
  const now = (rule: Rule | null): Logic => ({ rule, turns: turns.count, right: rule ? l.right(rule) : 0, trials: l.trials, followed: l.followed });
  const over = (): boolean => performance.now() > end || l.followed > MOST_FOLLOWED;
  let last: Rule | null = null;
  for (;;) {
    // A rule that is right in every sample.
    const r = l.ruleOf();
    if ('alike' in r) {
      if (over() || !l.tell(r.alike)) {
        l.trials = 0;
        const any = l.ruleOf(true);
        return now('rule' in any ? any.rule : null);
      }
      yield now(last);
      continue;
    }
    if (last === null || shape(last) !== shape(r.rule)) l.trials = 0;
    last = r.rule;
    // Trials, until enough in a row come out as the rule says.
    const places = l.places(last);
    let failed = false;
    for (let idle = 0; !failed && l.trials < trials && idle < trials / BATCH;) {
      if (over()) return now(last);
      const before = l.trials;
      for (let n = 0; n < BATCH; n++) if (!l.trial(last, places)) failed = true;
      if (l.trials === before) idle++;
      yield now(last);
    }
    if (!failed) return now(last);
  }
}
