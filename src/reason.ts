// Why a machine made a change when it did: which of the other numbers that it keeps decided that it would (Reason), with
// which of their values it does, and which one change to the game's own content moves such a decision, so that what came
// at 100 comes at 50.
//
// A trace (trace.ts) of the ticks that end with the change says what the machine read in them, and what each place held
// while it was read. A place decided the change when the change does not come with something else in the place at that
// time, which another machine finds out by living through those ticks again (past.ts), once for each value put there. It
// is the machine itself that answers, so the answer is the same for a program of any processor and for a game made in
// UGM, and it says what the machine does with a value, not how its program is thought to work.
//
// What it leaves out, because it tells a person nothing or too much:
//   - places that held the same for as long as the Rewind goes back, such as the instructions of a program that was loaded;
//   - registers, and elements of memories of at most PASSING elements, that held a value only for a moment (HELD), and
//     every place that held WORKING values or more in the ticks traced: what a processor is working with;
//   - what the machine wrote in the ticks traced without computing it from anything that it keeps, such as the place to
//     return to from a routine: what led to that being written is itself among what the trace saw;
//   - what was computed in those ticks from another place that decided the change: that place is told;
//   - places whose condition has more than MOST_CASES cases, when others have fewer: for the most part these hold parts of
//     addresses, with some of which a program goes astray.
//
// Nothing here changes the Session, but for a capture that its Rewind makes of the state that it is in.

import type { Tier } from './executor.ts';
import { Analysis } from './analysis.ts';
import type { Change, Stop } from './cause.ts';
import { captureBefore, differences, equal, Past, put, read, same, ticksIn, widthOf, type Mark } from './past.ts';
import type { Rewind } from './rewind.ts';
import { INPUT, leavesOf, PASSING, Trace, type Cell, type Life } from './trace.ts';
import { big } from './values.ts';
import { casesOf, edgesOf, maxOf, MOST_CASES, type Edge, type Reason } from './condition.ts';

export { conditionOf, edgesOf, type Edge, type Reason } from './condition.ts';

// Why a change came: the places that decided it, those that had just turned so first, then those in memories of more than
// PASSING elements, and of these those whose condition is the simplest.
// `reads`: what the machine read in memories of more than PASSING elements in the ticks traced, the last read first.
export type Why = { reasons: Reason[]; reads: Cell[] };

const HELD = 2000; // a register that holds a value for less than one part in HELD of a second only passes it on
const WORKING = 4; // how many values a place holds in the ticks traced when a processor is working with it
const MOST_REASONS = 5;
const SPREAD = 16; // how many values, evenly spread, are tried in a place that no other value tried yet speaks for

const MARKS_BYTES = 128 * 2 ** 20; // about the most that the states kept to go back to take

const unique = <T>(v: T[]): T[] => [...new Set(v)];

// Lives through the ticks up to a change with other values in a place.
class Trials {
  readonly past: Past;
  readonly cells: readonly Cell[];
  private readonly was: readonly bigint[];
  readonly end: number;

  constructor(rewind: Rewind, cells: readonly Cell[], change: Change, tier: Tier, from: number) {
    const d = rewind.session.design;
    this.cells = cells;
    this.was = change.was;
    this.past = new Past(rewind, captureBefore(rewind, from), tier);
    this.past.runTo(from);
    const start = this.past.mark();
    // Some ticks are allowed for a change that comes a little later than it did, unless the value goes on changing.
    this.past.runTo(change.tick + 1);
    const after = this.value();
    const later = change.tick + 1 + ticksIn(d, HELD);
    this.past.runTo(later);
    this.end = equal(this.value(), after) ? later : change.tick + 1;
    this.past.back(start);
  }

  value(): bigint[] {
    return this.cells.map((c) => read(this.past.machine, c));
  }

  // The state in tick `tick`, once its events are made: the machine is at an earlier one.
  at(tick: number): Mark {
    this.past.runTo(tick);
    this.past.makeEvents();
    return this.past.mark();
  }

  // Whether the change comes with `v` in a place from tick `tick` on, which is at `at` or after it. The machine is then at
  // tick `end`.
  comes(at: Mark, tick: number, cell: Cell, v: bigint): boolean {
    this.past.back(at);
    this.past.runTo(tick);
    this.past.makeEvents();
    put(this.past.machine, cell, v);
    this.past.runTo(this.end);
    return !equal(this.value(), this.was.map((x, i) => (same(this.cells[i], cell) ? v : x)));
  }
}

// The places that decided a change, looked for in about `ms` milliseconds.
export function reasonsOf(rewind: Rewind, cells: readonly Cell[], change: Change, tier: Tier, ms = 4000): Why {
  if (change.writes.length === 0) return { reasons: [], reads: [] };
  const began = performance.now();
  const d = rewind.session.design;
  const { readOnly } = new Analysis(d);
  const longest = Math.min(ticksIn(d, 60), change.tick - rewind.earliest + 1);

  // As many ticks are traced as a quarter of the time is enough for.
  const past = new Past(rewind, captureBefore(rewind, change.tick + 1 - longest), tier);
  past.runTo(change.tick + 1 - longest);
  const first = past.mark();
  const lookBack = (n: number): Trace => {
    past.back(first);
    past.runTo(change.tick + 1 - n);
    past.makeEvents();
    const t = new Trace(past.machine, readOnly, true);
    while (past.tick <= change.tick) {
      past.makeEvents((s, v) => t.setInput(s, v));
      t.step();
      past.tick++;
    }
    return t;
  };
  let n = Math.min(64, longest);
  let trace: Trace;
  for (;;) {
    const t0 = performance.now();
    trace = lookBack(n);
    const more = Math.min(longest, Math.floor((n * ms) / 4 / (performance.now() - t0)), 16 * n);
    if (more < 2 * n) break;
    n = more;
  }
  const start = change.tick + 1 - n;

  // The places worth trying, the last read first.
  const passing = (c: Cell): boolean => c.index === -1 || (c.index >= 0 && d.mems[c.slot].size <= PASSING);
  const long = Math.min(n, ticksIn(d, HELD));
  const lasts = (l: Life): boolean => Math.min(l.until, n) - l.since >= long;
  const key = (c: Cell): string => `${c.slot} ${c.index}`;
  const held = new Map<string, number>(); // how many values each place held, while it was read
  for (const l of trace.lives) held.set(key(l.cell), (held.get(key(l.cell)) ?? 0) + 1);
  const working = (l: Life): boolean => held.get(key(l.cell))! >= WORKING && !cells.some((c) => same(c, l.cell));
  const varied = new Map<string, boolean>();
  const varies = (c: Cell): boolean => {
    if (cells.some((x) => same(x, c))) return true;
    if (c.index === INPUT) return rewind.session.log.some((e) => e.kind === 'input' && e.name === d.signals[c.slot].path && e.value !== read(past.machine, c));
    if (!varied.has(key(c))) varied.set(key(c), rewind.history([c]).some((v, _, all) => v[0] !== all[0][0]));
    return varied.get(key(c))!;
  };
  // (A register that a trace starts with holds what an earlier tick computed: it is told by its first Life.)
  const starts = new Set(trace.lives.filter((l) => l.since === 0 && lasts(l)).map((l) => key(l.cell)));
  const sources = (l: Life): Cell[] => leavesOf(l.node).flatMap((x) => (x.op === 'cell' ? [x.cell] : x.op === 'input' ? [{ slot: x.signal, index: INPUT }] : []));
  const computed = (l: Life): boolean => sources(l).some((c) => !passing(c) || starts.has(key(c)));
  const lives = trace.lives.filter((l) => (!passing(l.cell) || lasts(l)) && !working(l) && (l.since === 0 || computed(l)) && varies(l.cell)).sort((a, b) => b.last - a.last);

  const trials = new Trials(rewind, cells, change, tier, start);
  type Tried = { life: Life; tick: number; at: Mark; held: bigint; width: number; known: Map<bigint, boolean> };
  // The states that trials go back to: that of every tick in which a place is first read, or, when these would take too
  // much memory, of as many ticks as do not, from which a trial runs on to its own.
  const ticks = unique(lives.map((l) => l.read)).sort((a, b) => a - b);
  const marks: Mark[] = [trials.at(start)];
  const size = marks[0].mems.reduce((n, x) => n + (x === null ? 0 : x instanceof Uint32Array ? x.byteLength : 16 * x.length), 1);
  const apart = Math.ceil(ticks.length / Math.max(1, Math.floor(MARKS_BYTES / size)));
  ticks.forEach((t, k) => { if (k % apart === 0) marks.push(trials.at(start + t)); });
  const tried: Tried[] = lives.map((life) => {
    const held = big(life.node.v);
    return { life, tick: start + life.read, at: marks.filter((m) => m.tick <= start + life.read).at(-1)!, held, width: widthOf(d, life.cell), known: new Map([[held, true]]) };
  });
  const comes = (t: Tried, v: bigint): boolean => {
    if (!t.known.has(v)) t.known.set(v, trials.comes(t.at, t.tick, t.life.cell, v));
    return t.known.get(v)!;
  };
  const decides = (t: Tried): boolean => [...t.known.values()].includes(false);
  const bitsOf = (w: number): bigint[] => Array.from({ length: w }, (_, k) => 1n << BigInt(k));
  const spread = (w: number): bigint[] => Array.from({ length: SPREAD }, (_, k) => (maxOf(w) * BigInt(k)) / BigInt(SPREAD));

  // A place decides when any other value in it keeps the change from coming: first the values that differ most are tried in
  // each place, and then more of them. The last Life of a place that decides is told.
  const enough = began + 0.7 * ms;
  const told = (t: Tried): boolean => tried.some((x) => x !== t && decides(x) && same(x.life.cell, t.life.cell));
  for (const values of [
    (t: Tried) => [t.held ^ maxOf(t.width), 0n, t.held + 1n, t.held - 1n, t.held ^ (1n << BigInt(t.width - 1))],
    (t: Tried) => [...bitsOf(t.width).map((b) => t.held ^ b), ...spread(t.width)],
  ]) {
    for (const t of tried) {
      if (told(t)) continue;
      for (const v of unique(values(t).map((x) => BigInt.asUintN(t.width, x)))) if (!decides(t) && performance.now() < enough) comes(t, v);
    }
  }
  let found = tried.filter((t) => decides(t));
  found = found.filter((t) => t.life.since === 0 || !sources(t.life).some((c) => !same(c, t.life.cell) && found.some((x) => same(x.life.cell, c))));

  // What each held a 60th of a second before.
  const before = new Map<Tried, bigint>();
  const frame = ticksIn(d, 60);
  const earlier = new Past(rewind, captureBefore(rewind, Math.max(rewind.earliest, start - frame)), tier);
  for (const t of [...found].sort((a, b) => a.tick - b.tick)) {
    earlier.runTo(Math.max(rewind.earliest, t.tick - frame));
    before.set(t, read(earlier.machine, t.life.cell));
  }
  const turned = (t: Tried): boolean => !comes(t, before.get(t)!);
  found.sort((a, b) => Number(turned(b)) - Number(turned(a)));
  found = found.slice(0, 2 * MOST_REASONS);

  // The values with which it comes: those between two that differ are tried until neighbours do, and then, while there
  // is time, every one.
  found.forEach((t, k) => {
    const until = performance.now() + Math.max(0, began + ms - performance.now()) / (found.length - k);
    const inTime = (): boolean => performance.now() < until;
    const near = [1n, -1n, 2n, -2n].map((x) => t.held + x);
    for (const v of unique([...near, 0n, maxOf(t.width), ...bitsOf(t.width).map((b) => t.held ^ b), ...spread(t.width)].map((x) => BigInt.asUintN(t.width, x)))) if (inTime()) comes(t, v);
    for (let more = true; more && inTime();) {
      more = false;
      const values = sorted(t.known);
      for (let i = 1; i < values.length && inTime(); i++) {
        const [[a, x], [b, y]] = [values[i - 1], values[i]];
        if (x === y || b - a === 1n) continue;
        comes(t, (a + b) / 2n);
        more = true;
      }
    }
    if (t.width <= 12) for (let v = 0n; v <= maxOf(t.width) && inTime(); v++) comes(t, v);
  });
  const reasons = found.map((t): Reason => ({
    cell: t.life.cell, width: t.width, held: t.held, comes: rangesOf(t.known, t.width), bits: bitsIn(t.known, t.width),
    every: BigInt(t.known.size) === maxOf(t.width) + 1n, before: before.get(t)!, turned: turned(t), tick: t.tick,
  }));
  const cases = (r: Reason): number => casesOf(r, '').length;
  const simple = reasons.filter((r) => cases(r) <= MOST_CASES);
  const all = (simple.length > 0 ? simple : reasons).sort((a, b) => Number(b.turned) - Number(a.turned) || Number(passing(a.cell)) - Number(passing(b.cell)) || cases(a) - cases(b));
  return { reasons: all.slice(0, MOST_REASONS), reads: [...trace.reads.values()].reverse() };
}

const sorted = (known: ReadonlyMap<bigint, boolean>): [bigint, boolean][] => [...known].sort(([a], [b]) => (a < b ? -1 : 1));

// The ranges of the values with which it comes: a value not tried is as the nearest one tried below it, or else above it.
function rangesOf(known: ReadonlyMap<bigint, boolean>, width: number): [bigint, bigint][] {
  const out: [bigint, bigint][] = [];
  let was = false;
  for (const [i, [v, comes]] of sorted(known).entries()) {
    if (comes && !was) out.push([i === 0 ? 0n : v, v]);
    if (!comes && was) out.at(-1)![1] = v - 1n;
    was = comes;
  }
  if (was) out.at(-1)![1] = maxOf(width);
  return out;
}

// The bits that decide, when what the others are makes no difference in any value tried.
function bitsIn(known: ReadonlyMap<bigint, boolean>, width: number): Reason['bits'] {
  let mask = 0n;
  for (let k = 0n; k < BigInt(width); k++) if ([...known].some(([v, comes]) => known.get(v ^ (1n << k)) === !comes)) mask |= 1n << k;
  if (mask === maxOf(width)) return null;
  const by = new Map<bigint, boolean>();
  for (const [v, comes] of known) {
    if (by.has(v & mask) && by.get(v & mask) !== comes) return null;
    by.set(v & mask, comes);
  }
  return { mask, values: sorted(by).filter(([, comes]) => comes).map(([v]) => v) };
}

// ----- moving a condition -----

// The changes of one byte that move an end of a Reason's values to `to`, looked for in about `ms` milliseconds: first in
// the bytes that hold a number next to where the end is, then in every other, by as much as the end moves, and then
// every change of the bytes that hold such a number. Those that make the least other difference come first.
export function movesOf(rewind: Rewind, cells: readonly Cell[], change: Change, why: Why, r: Reason, edge: Edge, to: bigint, tier: Tier, most = 3, ms = 4000): Stop[] {
  const until = performance.now() + ms;
  const d = rewind.session.design;
  const max = maxOf(r.width);
  const from = edgesOf(r).find((e) => e.edge === edge)?.at;
  const [lo, hi] = r.comes[0];
  if (from === undefined || to < 0n || to > max || to === from || (edge === 'first' && to > hi) || (edge === 'last' && to < lo)) return [];
  const { readOnly } = new Analysis(d);
  const trials = new Trials(rewind, cells, change, tier, r.tick);
  const at = trials.at(r.tick);
  const m = trials.past.machine;

  // What the changed game must do: come with the new end, and not with the value past it; and with the other end as before.
  const wanted: [bigint, boolean][] = [[to, true]];
  if (edge !== 'last' && to > 0n) wanted.push([to - 1n, false]);
  if (edge !== 'first' && to < max) wanted.push([to + 1n, false]);
  if (edge !== 'only') wanted.push([edge === 'first' ? hi : lo, true]);
  // How the game goes on, unchanged, with a value with which it does as the changed one does.
  const comesNow = (v: bigint): boolean => v >= lo && v <= hi;
  const alike = wanted.find(([v, comes]) => comesNow(v) === comes);
  const goOn = (): Mark => { trials.past.runTo(trials.end + 2 * ticksIn(d, 60)); return trials.past.mark(); };
  let usual: Mark | null = null;
  if (alike) { trials.comes(at, r.tick, r.cell, alike[0]); usual = goOn(); }

  const out: Stop[] = [];
  const done = new Set<string>();
  const attempt = (c: Cell, byte: number, now: number): void => {
    const key = `${c.slot} ${c.index} ${byte} ${now}`;
    if (done.has(key) || performance.now() > until) return;
    done.add(key);
    const old = m.memValue(c.slot, c.index);
    const was = Number((old >> BigInt(8 * byte)) & 0xffn);
    if (now === was) return;
    const value = old ^ (BigInt(was ^ now) << BigInt(8 * byte));
    // (The machine may write a memory that a mark holds, so the byte is set again after each time that it goes back.)
    const changed: Mark = readOnly[c.slot] ? at : withElement(at, c, value);
    if (readOnly[c.slot]) m.setMemValue(c.slot, c.index, value);
    if (wanted.every(([v, comes]) => trials.comes(changed, r.tick, r.cell, v) === comes)) {
      let others = 0;
      if (alike && usual) {
        trials.comes(changed, r.tick, r.cell, alike[0]);
        others = differences(goOn(), usual, [c, r.cell, ...cells]);
      }
      out.push({ cell: c, byte, was, now, value, others, kept: readOnly[c.slot] });
    }
    trials.past.back(at);
    m.setMemValue(c.slot, c.index, old);
  };

  trials.past.back(at);
  const lasting = (c: Cell): boolean => readOnly[c.slot] || rewind.history([c]).every((v, _, all) => v[0] === all[0][0]);
  const bytes = why.reads.filter((c) => !same(c, r.cell) && !cells.some((x) => same(x, c)) && lasting(c)).flatMap((cell) => {
    const w = widthOf(d, cell);
    const v = m.memValue(cell.slot, cell.index);
    return Array.from({ length: Math.ceil(w / 8) }, (_, byte) => ({ cell, byte, limit: Math.min(256, 2 ** (w - 8 * byte)), held: Number((v >> BigInt(8 * byte)) & 0xffn) }));
  });
  const by = Number(BigInt.asIntN(32, to - from));
  const low = Number(from & 0xffn);
  const beside = (held: number): boolean => [low - 1, low, low + 1, -low - 1, -low, -low + 1].some((x) => (x & 0xff) === held);
  const near = bytes.filter((b) => beside(b.held));
  for (const list of [near, bytes]) {
    for (const b of list) for (const step of [by, -by]) if (out.length < most) attempt(b.cell, b.byte, (((b.held + step) % b.limit) + b.limit) % b.limit);
  }
  for (const b of near) for (let v = 0; v < b.limit && out.length === 0; v++) attempt(b.cell, b.byte, v);
  return out.sort((a, b) => a.others - b.others);
}

// A mark with something else in an element of a memory.
function withElement(mark: Mark, c: Cell, value: bigint): Mark {
  return { ...mark, mems: mark.mems.map((x, i) => {
    if (i !== c.slot || x === null) return x;
    const cells = x.slice() as typeof x;
    cells[c.index] = (Array.isArray(cells) ? value : Number(value)) as never;
    return cells;
  }) };
}
