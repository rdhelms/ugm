// The turns of a running machine's recent past: a turn is what the machine does from the end of one picture to the end of
// the next, in which most games take one step. Turns holds what the machine kept at the start of every turn, and can live
// any of them again with other values in some places, to see what comes of them (outcome), or to see how the machine
// computes what some places then hold (follow).
//
// What the person's controllers held is taken to change only between turns: a change in the middle of one is moved to the
// start of the next. So the turns are not always those that the Session went through, but the machine itself lives through every one.
//
// Nothing here changes the Session, but for a capture that its Rewind makes of the state that it is in.

import type * as I from './ir.ts';
import type { Executor, Tier } from './executor.ts';
import { Analysis, hostWatchOf } from './analysis.ts';
import { withMarks, type Marked } from './marks.ts';
import { captureBefore, readMemories, ticksIn } from './past.ts';
import { writtenMemories, type Rewind } from './rewind.ts';
import { Parts } from './content.ts';
import { bin, constant, INPUT, isC, leaf, made, PASSING, Trace, type Cell, type Node } from './trace.ts';
import { big, toVal, type Val } from './values.ts';

const STEADY = 8; // how many values a place holds at most at the ends of turns when any other shows that a machine went astray
const OFTEN = 4; // how many times a place changes at least in a turn that a processor works with
const MOST_LISTED = 6000; // a turn in which what is followed matters in more ticks is not followed

export type Given = readonly (readonly [Cell, Val])[]; // places, and what is put there

// Expressions of what some places hold at the end of a turn, over what the machine kept at its start, and those that decided
// what it did (each of one bit, and true or not as its value says).
export type Followed = { ends: Node[]; decided: Node[] };

const keyOf = (c: Cell): number => (c.index === INPUT ? -1 - c.slot : c.index < 0 ? c.slot : (c.slot + 1) * 2 ** 32 + c.index);
const cellOf = (k: number): Cell => (k < 0 ? { slot: -1 - k, index: INPUT } : k < 2 ** 32 ? { slot: k, index: -1 } : { slot: Math.floor(k / 2 ** 32) - 1, index: k % 2 ** 32 });

// The same machine without what only a host sees: its sound, and what it writes to memories that it never reads.
function quiet(d: I.Design): I.Design {
  const reads = readMemories(d);
  const seen = (b: I.Stmt[]): I.Stmt[] => b.flatMap((s): I.Stmt[] => {
    switch (s.k) {
      case 'set': return s.place.k === 'mem' && !reads.has(s.place.slot) ? [] : [s];
      case 'if': return [{ ...s, then: seen(s.then), else: seen(s.else) }];
      case 'match': return [{ ...s, arms: s.arms.map((a) => ({ ...a, body: seen(a.body) })) }];
      case 'for': return [{ ...s, body: seen(s.body) }];
      default: return [s];
    }
  });
  return {
    ...d,
    procs: d.procs.map((p) => ({ ...p, body: seen(p.body) })),
    ticks: d.ticks.map((t) => ({ ...t, body: seen(t.body) })),
    host: { ...d.host, audio: [], video: d.host.video.slice(0, 1) },
  };
}

const quieted = new WeakMap<I.Design, { design: I.Design; marked: Marked }>();
function quietOf(d: I.Design): { design: I.Design; marked: Marked } {
  let q = quieted.get(d);
  if (!q) {
    const design = quiet(d);
    quieted.set(d, q = { design, marked: withMarks(design) });
  }
  return q;
}

function copyMem(from: Executor, to: Executor, slot: number, { width, size }: I.MemSlot): void {
  if (width > 32) { for (let k = 0; k < size; k++) to.setMemValue(slot, k, from.memValue(slot, k)); return; }
  const all = new Uint32Array(size);
  from.copyMemory(slot, all);
  to.writeMemory(slot, all);
}

// What a place held at the start of each turn: `values[i]` from turn `turns[i]` on.
type History = { turns: number[]; values: Val[] };

export class Turns {
  readonly design: I.Design;
  count = 0; // how many turns there are; turn `count` is the end of the last
  varied: Cell[] = []; // the places that did not hold the same at the start of every turn
  private readonly marked: Marked;
  private readonly tier: Tier;
  private readonly machine: Executor;
  private marking: Executor | null = null;
  private readonly parts: Parts;
  private readonly frame: number;
  private readonly watch: number[];
  private longest = 1; // about how many ticks a turn takes at most
  private readonly changing: number[]; // the memories that the machine writes and reads
  private readonly given: readonly boolean[];
  private readonly baseRegs: bigint[];
  private readonly baseInputs: bigint[];
  private readonly base: Uint32Array[]; // by the place in `changing`
  private readonly histories = new Map<number, History>();

  // The rest of the living: what the machine goes through turn by turn.
  private readonly living: Generator<number, void>;

  // The last `most` turns that the Rewind reaches, once `live` has been through them.
  constructor(rewind: Rewind, tier: Tier, most: number) {
    const d = rewind.session.design;
    if (d.host.video.length === 0) throw new Error('the machine shows no picture, so it has no turns');
    this.design = d;
    this.tier = tier;
    const q = quietOf(d);
    this.marked = q.marked;
    this.machine = tier(q.design);
    this.frame = d.host.video[0].frame;
    this.watch = hostWatchOf(q.design);
    this.given = new Analysis(d).given;
    const reads = readMemories(d);
    const written = writtenMemories(d);
    this.changing = d.mems.flatMap((m, i) => (written.has(i) && reads.has(i) && m.width <= 32 ? [i] : []));

    rewind.capture();
    const s = rewind.session;
    // What a person puts into the machine while it runs is no turn's: the turns begin after the last of it.
    const loaded = s.log.map((e) => e.kind).lastIndexOf('load');
    const from = Math.max(rewind.earliest, s.tick - Math.round(most * 1.02 * ticksIn(d, 60)));
    let k = captureBefore(rewind, from);
    while (k < rewind.count - 1 && rewind.kept[k].logLength <= loaded) k++;
    const m = this.machine;
    rewind.copyTo(k, m);
    this.parts = new Parts(d);
    this.parts.contents = s.contents(rewind.kept[k].logLength);
    let tick = rewind.kept[k].tick;
    const events = s.log.slice(rewind.kept[k].logLength);
    let made = 0;
    const control = (): void => {
      for (; made < events.length && events[made].tick <= tick; made++) {
        const e = events[made];
        if (e.kind === 'input') m.setInput(e.name, e.value);
      }
    };
    // Runs a turn, and says how many ticks it took; null when the machine is where the Session is before the turn ends.
    const turn = (): number | null => {
      control();
      let at = false;
      const ran = this.parts.run(m, Math.max(0, s.tick - tick), this.watch, () => (at = m.signalNumber(this.frame) === 1), [this.frame]);
      tick += ran;
      return at ? ran : null;
    };
    this.living = this.through(most, turn, control);
    turn();
    control();
    this.baseRegs = d.regs.map((_, i) => m.regValue(i));
    this.baseInputs = d.host.inputs.map((i) => m.signalValue(i));
    this.base = this.changing.map((i) => { const all = new Uint32Array(d.mems[i].size); m.copyMemory(i, all); return all; });

  }

  // Lives through the turns, and yields how many it has been through.
  live(): Generator<number, void> {
    return this.living;
  }

  private *through(most: number, turn: () => number | null, control: () => void): Generator<number, void> {
    const d = this.design;
    const m = this.machine;
    const regs = [...this.baseRegs];
    const held = [...this.baseInputs];
    const cells = this.base.map((x) => x.slice());
    const scratch = this.base.map((x) => new Uint32Array(x.length));
    const see = (k: number, was: Val, now: Val): void => {
      let h = this.histories.get(k);
      if (!h) this.histories.set(k, h = { turns: [0], values: [was] });
      h.turns.push(this.count);
      h.values.push(now);
    };
    while (this.count < most) {
      const ran = turn();
      if (ran === null) break;
      this.longest = Math.max(this.longest, ran);
      this.count++;
      regs.forEach((v, i) => {
        const now = m.regValue(i);
        if (now === v) return;
        see(i, toVal(v, d.regs[i].width), toVal(now, d.regs[i].width));
        regs[i] = now;
      });
      this.changing.forEach((slot, k) => {
        const now = m.heldMemory?.(slot) ?? (m.copyMemory(slot, scratch[k]), scratch[k]);
        const was = cells[k];
        for (let i = 0; i < was.length; i++) {
          if (now[i] === was[i]) continue;
          see((slot + 1) * 2 ** 32 + i, was[i], now[i]);
          was[i] = now[i];
        }
      });
      control();
      d.host.inputs.forEach((slot, k) => {
        const v = m.signalValue(slot);
        if (v === held[k]) return;
        see(-1 - slot, toVal(held[k], d.signals[slot].width), toVal(v, d.signals[slot].width));
        held[k] = v;
      });
      yield this.count;
    }
    this.varied = [...this.histories.keys()].map(cellOf);
  }

  // Runs a machine to the end of the turn, and says how many ticks that took; null when none comes.
  private toEnd(m: Executor): number | null {
    let at = false;
    const ran = this.parts.run(m, 3 * this.longest, this.watch, () => (at = m.signalNumber(this.frame) === 1), [this.frame]);
    return at ? ran : null;
  }

  // What a place held at the start of a turn. (An input: during it.)
  at(turn: number, c: Cell): Val {
    const h = this.histories.get(keyOf(c));
    if (!h) return this.first(c);
    let lo = 0;
    for (let hi = h.turns.length; hi - lo > 1;) {
      const mid = (lo + hi) >> 1;
      if (h.turns[mid] <= turn) lo = mid; else hi = mid;
    }
    return h.values[lo];
  }

  private first(c: Cell): Val {
    const d = this.design;
    if (c.index === INPUT) return toVal(this.baseInputs[d.host.inputs.indexOf(c.slot)], d.signals[c.slot].width);
    if (c.index < 0) return toVal(this.baseRegs[c.slot], d.regs[c.slot].width);
    const k = this.changing.indexOf(c.slot);
    return k < 0 ? toVal(this.machine.memValue(c.slot, c.index), d.mems[c.slot].width) : this.base[k][c.index];
  }

  // Whether a place did not hold the same at the start of every turn.
  varies(c: Cell): boolean {
    return this.histories.has(keyOf(c));
  }

  // A machine that holds what this one never writes.
  get contents(): Executor {
    return this.machine;
  }

  // Of the varied registers and elements of memories of at most PASSING elements, those that a processor is working with when
  // a picture ends: they change at once, and time and again until the next one does.
  busy(): Cell[] {
    const m = this.machine;
    const cells = this.varied.filter((c) => c.index !== INPUT && (c.index < 0 || this.design.mems[c.slot].size <= PASSING));
    const out = new Set<Cell>();
    for (let k = 0; k < 8; k++) {
      this.put(m, Math.floor((k * this.count) / 8));
      const times = cells.map(() => 0);
      const early = cells.map(() => false);
      let held = cells.map((c) => this.held(m, c));
      const see = (ticks: number, first: boolean): void => {
        this.parts.run(m, ticks, [], () => false);
        const now = cells.map((c) => this.held(m, c));
        now.forEach((v, i) => { if (v !== held[i]) { times[i]++; early[i] ||= first; } });
        held = now;
      };
      const step = Math.ceil(this.longest / 32);
      for (let n = 0; n < 8; n++) see(Math.min(8, step), true);
      for (let n = 0; n < 32; n++) see(step, false);
      cells.forEach((c, i) => { if (early[i] && times[i] >= OFTEN) out.add(c); });
    }
    return [...out];
  }

  // Of the busy places, those that held few values at the starts of the turns.
  private get steady(): { cell: Cell; values: Set<Val> }[] {
    return (this.steadyPlaces ??= this.busy().map((cell) => ({ cell, values: new Set(this.values(cell, STEADY + 1)) })).filter((p) => p.values.size <= STEADY));
  }

  private held(m: Executor, c: Cell): Val {
    return c.index < 0 ? toVal(m.regValue(c.slot), this.design.regs[c.slot].width) : toVal(m.memValue(c.slot, c.index), this.design.mems[c.slot].width);
  }

  // How many values a place held at the starts of the turns, up to `most`.
  values(c: Cell, most = Infinity): Val[] {
    const h = this.histories.get(keyOf(c));
    if (!h) return [this.first(c)];
    const out = new Set<Val>();
    for (const v of h.values) if (out.size < most) out.add(v);
    return [...out];
  }

  private steadyPlaces: { cell: Cell; values: Set<Val> }[] | null = null;
  private at0: { turn: number; cells: Uint32Array[] } | null = null;

  // Gives a machine the state of turn `turn` (by default, the first).
  private put(m: Executor, turn = 0): void {
    if (this.at0?.turn !== turn) {
      const cells = this.at0?.cells ?? this.base.map((x) => x.slice());
      for (const [k, h] of this.histories) {
        if (k < 2 ** 32) continue;
        const c = cellOf(k);
        cells[this.changing.indexOf(c.slot)][c.index] = this.at(turn, c) as number;
      }
      this.at0 = { turn, cells };
    }
    this.changing.forEach((slot, k) => m.writeMemory(slot, this.at0!.cells[k]));
    this.baseRegs.forEach((v, i) => m.setRegValue(i, this.histories.has(i) ? big(this.at(turn, { slot: i, index: -1 })) : v));
    this.design.host.inputs.forEach((slot, k) => m.setSignalValue(slot, this.histories.has(-1 - slot) ? big(this.at(turn, { slot, index: INPUT })) : this.baseInputs[k]));
  }

  private give(m: Executor, given: Given): void {
    for (const [c, v] of given) {
      if (c.index === INPUT) m.setSignalValue(c.slot, big(v));
      else if (c.index < 0) m.setRegValue(c.slot, big(v));
      else m.setMemValue(c.slot, c.index, big(v));
    }
  }

  // What `cells` hold at the end of turn `turn`, when it starts with `given` in their places; null when the machine goes
  // astray: it does not come to the end of a picture, or not to where it was at the end of any turn.
  outcome(turn: number, given: Given, cells: readonly Cell[]): Val[] | null {
    const { machine: m, steady } = this;
    this.put(m, turn);
    this.give(m, given);
    if (this.toEnd(m) === null || steady.some(({ cell, values }) => !values.has(this.held(m, cell)))) return null;
    return cells.map((c) => this.held(m, c));
  }

  // The ticks of a turn in which what is computed from `leaves` matters, and how long the turn is; null when it does not end.
  private marks(turn: number, given: Given, leaves: readonly Cell[]): { listed: number; length: number } | null {
    const { design, reg, mem, input, listed, now } = this.marked;
    this.marking ??= (() => {
      const m = this.tier(design);
      this.design.mems.forEach((x, i) => {
        if (this.changing.includes(i)) return;
        copyMem(this.machine, m, i, x);
      });
      return m;
    })();
    const m = this.marking;
    this.put(m, turn);
    this.give(m, given);
    this.design.regs.forEach((_, i) => m.setRegValue(reg(i), 0n));
    this.design.host.inputs.forEach((i) => m.setSignalValue(input(i), 0n));
    this.design.mems.forEach((x, i) => { const k = mem(i); if (k !== null) m.writeMemory(k, new Uint32Array(x.size)); });
    for (const c of leaves) {
      if (c.index === INPUT) m.setSignalValue(input(c.slot), 1n);
      else if (c.index < 0) m.setRegValue(reg(c.slot), 1n);
      else m.setMemValue(mem(c.slot)!, c.index, 1n);
    }
    m.setRegValue(listed, 0n);
    m.setRegValue(now, 0n);
    const length = this.toEnd(m);
    return length === null ? null : { listed: Number(m.regValue(listed)), length };
  }

  // In how many ticks of a turn what is computed from `leaves` matters.
  matters(turn: number, given: Given, leaves: readonly Cell[]): number {
    return this.marks(turn, given, leaves)?.listed ?? Infinity;
  }

  // How the machine computes what `cells` hold at the end of the turn from what `leaves` held at its start. Every other
  // place is taken as the number that it held. Null when that matters in too many ticks.
  follow(turn: number, given: Given, leaves: readonly Cell[], cells: readonly Cell[]): Followed | null {
    const marks = this.marks(turn, given, leaves);
    if (!marks || marks.listed > MOST_LISTED) return null;
    const ticks = Array.from({ length: marks.listed }, (_, k) => Number(this.marking!.memValue(this.marked.list, k)));
    const x = this.machine;
    this.put(x, turn);
    this.give(x, given);
    const f = new Follow(x, this.parts, this.given, leaves);
    let at = 0;
    for (const t of ticks) {
      if (t > at) this.parts.run(x, t - at, [], () => false);
      at = t;
      f.tick(); // (which leaves the machine as it was before the tick)
    }
    this.parts.run(x, marks.length - at, [], () => false);
    return { ends: cells.map((c) => f.end(c)), decided: f.choices };
  }
}

// Follows what is computed from some places of a machine, in the ticks that a marked Design lists (marks.ts).
class Follow extends Trace {
  readonly choices: Node[] = [];
  protected override readonly exact = true;
  private readonly nodes = new Map<number, Node>(); // what the places hold now that hold something computed from the leaves
  private readonly leafInputs = new Set<number>(); // the inputs among the leaves
  private readonly seen = new Set<Node>();

  constructor(from: Executor, parts: Parts, given: readonly boolean[], leaves: readonly Cell[]) {
    super(from, parts, given);
    for (const cell of leaves) {
      if (cell.index === INPUT) { this.leafInputs.add(cell.slot); continue; }
      const w = cell.index < 0 ? this.design.regs[cell.slot].width : this.design.mems[cell.slot].width;
      const v = cell.index < 0 ? from.regValue(cell.slot) : from.memValue(cell.slot, cell.index);
      this.nodes.set(this.key(cell.slot, cell.index), leaf(w, toVal(v, w), { op: 'cell', cell }));
    }
  }

  // Runs the tick that the machine is about to run.
  tick(): void {
    this.regs.fill(undefined);
    for (const m of this.mems) m.clear();
    this.step();
    for (const k of this.old.keys()) {
      const c = cellOf(k);
      const x = c.index < 0 ? this.regs[c.slot]! : this.mems[c.slot].get(c.index)!;
      if (isC(x)) this.nodes.delete(k);
      else this.nodes.set(k, x);
    }
  }

  protected override first(cell: Cell, w: number, v: Val): Node {
    return this.nodes.get(this.key(cell.slot, cell.index)) ?? constant(w, v, cell.index < 0 ? [] : [cell]);
  }

  protected override input(slot: number): Node | undefined {
    const x = this.inputs.get(slot);
    return this.leafInputs.has(slot) ? x : undefined;
  }

  protected override read(slot: number, at: Node): Node {
    const { size, width } = this.design.mems[slot];
    if (!isC(at) && this.given[slot]) {
      const i = big(at.v);
      return made(width, i < BigInt(size) ? toVal(this.from.memValue(slot, Number(i)), width) : toVal(0n, width), { op: 'pick', a: at, how: { mem: slot } });
    }
    if (!isC(at)) this.decidedAt(at);
    if (big(at.v) >= BigInt(size)) return constant(width, toVal(0n, width));
    return this.element(slot, Number(at.v));
  }

  protected override decided(cond: Node): void {
    if (this.seen.has(cond)) return;
    this.seen.add(cond);
    this.choices.push(cond);
  }

  protected override decidedAt(at: Node): void {
    const is = bin('eq', at, constant(at.w, at.v));
    if (!isC(is)) this.decided(is);
  }

  // What a place holds, where the machine is now: no tick since the last one followed wrote what was computed from a leaf.
  end(c: Cell): Node {
    const [w, v] = c.index < 0 ? [this.design.regs[c.slot].width, this.from.regValue(c.slot)] : [this.design.mems[c.slot].width, this.from.memValue(c.slot, c.index)];
    const now = toVal(v, w);
    const x = this.first(c, w, now);
    return x.v === now ? x : constant(w, now);
  }
}
