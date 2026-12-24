// Living through the recent past of a Session again: a Design is deterministic, so a second machine of the same Design,
// given the state of a capture of a Rewind (rewind.ts) and then the events that the Session's log holds, does again what
// the Session's machine did. It can go back to any tick that it marked, and live on from there with something changed,
// which shows what that thing decided. The Session itself stays as it is.

import type { Design, Expr } from './ir.ts';
import type { Executor, Tier } from './executor.ts';
import { Session, type InputEvent } from './host.ts';
import { Parts, type Content } from './content.ts';
import { forChildren } from './analysis.ts';
import { expressions } from './optimize.ts';
import { writtenMemories, type Rewind } from './rewind.ts';
import { INPUT, type Cell } from './trace.ts';

export const same = (a: Cell, b: Cell): boolean => a.slot === b.slot && a.index === b.index;
export const read = (m: Executor, c: Cell): bigint => (c.index === INPUT ? m.signalValue(c.slot) : c.index < 0 ? m.regValue(c.slot) : m.memValue(c.slot, c.index));
export const put = (m: Executor, c: Cell, v: bigint): void => (c.index === INPUT ? m.setSignalValue(c.slot, v) : c.index < 0 ? m.setRegValue(c.slot, v) : m.setMemValue(c.slot, c.index, v));
export const widthOf = (d: Design, c: Cell): number => (c.index === INPUT ? d.signals[c.slot] : c.index < 0 ? d.regs[c.slot] : d.mems[c.slot]).width;
export const equal = (a: readonly bigint[], b: readonly bigint[]): boolean => a.every((v, i) => v === b[i]);

// The name of a cell, as rules name it.
export const cellName = (d: Design, c: Cell): string =>
  c.index === INPUT ? `machine.${d.signals[c.slot].path}` : c.index < 0 ? `machine.${d.regs[c.slot].path}` : `machine.${d.mems[c.slot].path}[0x${c.index.toString(16).toUpperCase()}]`;

// The ticks in one part in `n` of a second, or as many as a machine without a clock is given for it.
export const ticksIn = (d: Design, n: number): number => (d.host.clock ? Math.max(1, Math.round(Number(d.host.clock.num) / Number(d.host.clock.den) / n)) : Math.round(60000 / n));

// The latest capture at or before a tick, or the earliest.
export function captureBefore(rewind: Rewind, tick: number): number {
  let k = rewind.count - 1;
  while (k > 0 && rewind.kept[k].tick > tick) k--;
  return k;
}

// The memories that a Design reads: not those that only the host does, such as a picture.
export function readMemories(d: Design): Set<number> {
  const out = new Set<number>();
  const look = (e: Expr): void => { if (e.k === 'mem') out.add(e.slot); forChildren(e, look); };
  for (const c of d.comb) look(c.value);
  for (const r of [...d.ticks, ...d.procs, ...d.fns]) expressions(r.body, look);
  return out;
}

// The state of a machine at one time, but for the memories that nothing changes or that only the host reads.
export type Mark = { tick: number; event: number; contents: ReadonlyMap<string, Content>; regs: bigint[]; inputs: bigint[]; mems: (Uint32Array | bigint[] | null)[] };

// How many registers and elements of memories hold something else in one mark than in another, but for `without`.
export function differences(a: Mark, b: Mark, without: readonly Cell[]): number {
  let n = 0;
  const counts = (slot: number, index: number): boolean => !without.some((c) => c.slot === slot && c.index === index);
  a.regs.forEach((v, slot) => { if (v !== b.regs[slot] && counts(slot, -1)) n++; });
  a.mems.forEach((x, slot) => {
    const y = b.mems[slot];
    if (x === null || y === null) return;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i] && counts(slot, i)) n++;
  });
  return n;
}

export class Past {
  readonly machine: Executor;
  tick = 0;
  readonly parts: Parts;
  private event = 0; // how many of the events it has made
  private readonly rewind: Rewind;
  private readonly session: Session;
  private events: InputEvent[] = [];
  private changing: boolean[] = []; // the memories that a mark holds: those that change and that the machine reads

  // From capture k of a Rewind on, to the end of the Session's log.
  constructor(rewind: Rewind, k: number, tier: Tier) {
    const d = rewind.session.design;
    this.rewind = rewind;
    this.session = new Session(d, tier);
    this.machine = this.session.machine;
    this.parts = new Parts(d);
    this.moveTo(k);
  }

  // Goes to capture k of the Rewind. (A mark is one of the capture that the machine came from.)
  moveTo(k: number): void {
    const { rewind } = this;
    const d = rewind.session.design;
    const { tick, logLength } = rewind.kept[k];
    this.tick = tick;
    this.event = 0;
    this.events = rewind.session.log.slice(logLength);
    this.parts.contents = rewind.session.contents(logLength);
    const written = writtenMemories(d);
    for (const e of this.events) if (e.kind === 'load') for (const x of [...d.host.media, ...d.host.save]) if (x.name === e.name) written.add(x.mem);
    const read = readMemories(d);
    this.changing = d.mems.map((_, i) => written.has(i) && read.has(i));
    rewind.copyTo(k, this.machine);
  }

  // The events of ticks before `to` are made, and those of `to` itself when it runs on from there.
  // `visit` is called in the ticks in which a signal of `watch` is 1, as an Executor's run calls it, and ends the run after
  // the tick in which it returns true.
  runTo(to: number, watch: readonly number[] = [], visit: () => boolean = () => false, reads?: readonly number[]): void {
    let ended = false;
    while (this.tick < to && !ended) {
      this.makeEvents();
      const next = this.events[this.event]?.tick ?? Infinity;
      const n = Math.min(to, next) - this.tick;
      this.tick += this.parts.run(this.machine, n, watch, () => (ended = visit()), reads);
    }
  }

  // Makes the events of the tick that it is at, and tells `input` of each input.
  makeEvents(input: (signal: number, value: bigint) => void = () => {}): void {
    for (; this.event < this.events.length && this.events[this.event].tick <= this.tick; this.event++) {
      const e = this.events[this.event];
      if (e.kind === 'load') {
        this.session.load(e.name, e.bytes);
        this.parts.contents = new Map([...this.parts.contents, [e.name, e.bytes]]);
      } else {
        this.machine.setInput(e.name, e.value);
        input(this.machine.signalSlot(e.name), e.value);
      }
    }
  }

  mark(): Mark {
    const m = this.machine;
    const d = m.design;
    return {
      tick: this.tick,
      event: this.event,
      contents: this.parts.contents,
      regs: d.regs.map((_, i) => m.regValue(i)),
      inputs: d.host.inputs.map((s) => m.signalValue(s)),
      mems: d.mems.map((x, i) => {
        if (!this.changing[i]) return null;
        if (x.width > 32) return Array.from({ length: x.size }, (_, k) => m.memValue(i, k));
        const cells = new Uint32Array(x.size);
        m.copyMemory(i, cells);
        return cells;
      }),
    };
  }

  back(to: Mark): void {
    const m = this.machine;
    this.tick = to.tick;
    this.event = to.event;
    this.parts.contents = to.contents;
    to.regs.forEach((v, i) => m.setRegValue(i, v));
    to.inputs.forEach((v, i) => m.setSignalValue(m.design.host.inputs[i], v));
    to.mems.forEach((cells, i) => {
      if (cells instanceof Uint32Array) m.writeMemory(i, cells);
      else cells?.forEach((v, k) => m.setMemValue(i, k, v));
    });
  }
}
