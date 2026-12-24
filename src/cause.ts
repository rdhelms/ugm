// What changed a value: when a running machine last changed a number that it keeps, what the new value was computed from,
// and which one change to the game's own content would keep the machine from making that change.
//
// lastChange finds the tick that last changed the value, by having another machine live through the recent past again
// (past.ts), and has the ticks before it traced (trace.ts), which gives the value as an expression over what the machine
// kept, such as `machine.ram[0x32] - 1`, and says which elements of the game's content the numbers in it came from. (Why
// the machine made the change at that moment is what reason.ts finds.)
//
// stopsOf tries changes to the content: it lives through the stretch before the change again with one byte that the
// machine read in it changed, and keeps those with which the value does not change. Of these it puts first the ones that
// make the least other difference to the machine's state some time later. It knows nothing of what a byte means to the
// machine, so it finds the same in a program of any processor and in the data of a game made in UGM.
//
// Neither changes the Session, but for a capture that its Rewind makes of the state that it is in.

import type { Design, NamedPlace } from './ir.ts';
import type { Executor, Tier } from './executor.ts';
import { Analysis } from './analysis.ts';
import { evaluatorFor } from './interpret.ts';
import { captureBefore, cellName, differences, equal, Past, put, read, same, ticksIn, widthOf, type Mark } from './past.ts';
import type { Rewind } from './rewind.ts';
import type { Found } from './search.ts';
import { leavesOf, PASSING, Trace, type Cell, type Node } from './trace.ts';
import { big } from './values.ts';

export type { Cell } from './trace.ts';
export { cellName } from './past.ts';

// A piece of a formula's text. With `cell`, the text names what the machine keeps there; with `from`, it is a number that
// was computed from those elements of memories that the machine never writes.
export type Piece = { text: string; cell?: Cell; from?: Cell[] };

// What an element of the value, or a register, took in the ticks traced: what it held at their start (`was`) and at their
// end (`now`), and the formula of what it holds.
export type Write = { cell: Cell; was: bigint; now: bigint; formula: Piece[] };

export type Change = {
  tick: number; // the tick, as the Session counts, whose tick bodies made the change
  was: bigint[]; // what the cells held a thousandth of a second before, when none of them had begun to change
  now: bigint[]; // and after the tick
  writes: Write[]; // empty when no tick body did: the change came with what the host loaded or set
  start: number; // the tick from which on the ticks were traced
  reads: Cell[]; // what the machine read in memories of more than PASSING elements in those ticks, the last read first
};

// A change of one byte: byte `byte` (0 the lowest) of what the machine keeps at `cell` becomes `now`, and with it the
// element becomes `value`. `others`: how many registers and elements of memories, besides the value's own and those of
// the pictures, then differ from what they would have been. `kept`: whether the machine never writes the element.
export type Stop = { cell: Cell; byte: number; was: number; now: number; value: bigint; others: number; kept: boolean };

// ----- the places of a value -----

export const cellsOfFound = (d: Design, f: Found): Cell[] => {
  const mem = d.mems.findIndex((m) => m.path === f.path);
  if (f.index === null) return [{ slot: d.regs.findIndex((r) => r.path === f.path), index: -1 }];
  return Array.from({ length: f.form.parts }, (_, k) => ({ slot: mem, index: f.index! + (f.form.low ? k : f.form.parts - 1 - k) }));
};

// The cells of a place that rules name, as its indices are now.
export function cellsOfPlace(m: Executor, p: NamedPlace): Cell[] {
  const out: Cell[] = [];
  for (const { place } of [...p.parts].reverse()) {
    if (place.k === 'reg') out.push({ slot: place.slot, index: -1 });
    if (place.k !== 'mem') continue;
    const i = evaluatorFor(m, place.index, m.design.tables)();
    if (i < BigInt(m.design.mems[place.slot].size)) out.push({ slot: place.slot, index: Number(i) });
  }
  return out.filter((c, i) => out.findIndex((x) => same(x, c)) === i);
}

// ----- finding the change -----

// How long a Trace may take in all, in milliseconds, before a longer one is not tried.
const TRACE_MS = 1500;
const PARTS = 16; // into how many parts a stretch is cut to find the part in which the value changed

// The last change that a machine made to a value, whose bits are what it keeps at `cells`, before tick `until` (by default,
// before now); null when the value was then what it was at the earliest tick that the Rewind reaches.
export function lastChange(rewind: Rewind, cells: readonly Cell[], tier: Tier, until = rewind.session.tick): Change | null {
  const last = lastTick(rewind, cells, tier, until);
  return last && trace(rewind, cells, last.tick, last.now, tier);
}

// The tick of that change, and what the cells held after it.
function lastTick(rewind: Rewind, cells: readonly Cell[], tier: Tier, until: number): { tick: number; now: bigint[] } | null {
  rewind.capture();
  if (until < rewind.earliest) return null;
  let k = captureBefore(rewind, until);
  let past = new Past(rewind, k, tier);
  const value = (): bigint[] => cells.map((c) => read(past.machine, c));
  past.runTo(until);
  const now = value();
  const history = rewind.history(cells);
  const from = k;
  while (k >= 0 && equal(history[k], now)) k--;
  if (k < 0) return null;
  past = new Past(rewind, k, tier);
  // The value is not `now` at tick lo, and is `now` at tick hi.
  let lo = past.tick;
  let hi = k === from ? until : rewind.kept[k + 1].tick;
  while (hi - lo > 1) {
    const step = Math.ceil((hi - lo) / PARTS);
    const start = past.mark();
    let last = lo;
    for (let t = lo; t < hi; t += step) {
      past.runTo(t);
      if (!equal(value(), now)) last = t;
    }
    past.back(start);
    past.runTo(last);
    lo = last;
    hi = Math.min(last + step, hi);
  }
  return { tick: lo, now };
}

// Of `candidates`, elements of the game's content, those that the machine took what it last wrote at `cell` from: it lives
// through the stretch before that write again with each of them changed, and keeps those with which it writes something
// else. It goes back a twentieth of a second, and then half a second when that finds none, for about `ms` milliseconds.
export function sourcesOf(rewind: Rewind, cell: Cell, candidates: readonly Cell[], tier: Tier, ms = Infinity): Cell[] {
  const end = performance.now() + ms;
  const last = lastTick(rewind, [cell], tier, rewind.session.tick);
  if (!last) return [];
  for (const part of [20, 2]) {
    const from = Math.max(rewind.earliest, last.tick - ticksIn(rewind.session.design, part));
    const past = new Past(rewind, captureBefore(rewind, from), tier);
    past.runTo(from);
    const start = past.mark();
    const found: Cell[] = [];
    for (const c of candidates) {
      if (performance.now() > end) return found;
      past.back(start);
      const old = read(past.machine, c);
      put(past.machine, c, old ^ 1n);
      past.runTo(last.tick + 1);
      if (read(past.machine, cell) !== last.now[0]) found.push(c);
      put(past.machine, c, old);
    }
    if (found.length > 0 || from === rewind.earliest) return found;
  }
  return [];
}

// Traces the ticks up to and with tick `tick`: more and more of them, until the formulas are made of what the machine
// keeps in memories, or of as few registers as longer ones find too. (A number of several elements changes over some
// ticks, all of which are traced.)
function trace(rewind: Rewind, cells: readonly Cell[], tick: number, now: bigint[], tier: Tier): Change {
  const d = rewind.session.design;
  const { given } = new Analysis(d);
  const longest = Math.min(ticksIn(d, 60), tick - rewind.earliest + 1);
  const past = new Past(rewind, captureBefore(rewind, tick + 1 - longest), tier);
  past.runTo(tick + 1 - longest);
  const start = past.mark();
  past.runTo(Math.max(past.tick, tick - ticksIn(d, 1000)));
  const was = cells.map((c) => read(past.machine, c));
  let best: { change: Change; open: number } | null = null;
  const began = performance.now();
  for (let n = Math.min(64, longest); ; n = Math.min(4 * n, longest)) {
    const t0 = performance.now();
    past.back(start);
    past.runTo(tick + 1 - n);
    past.makeEvents();
    const first = cells.map((c) => read(past.machine, c));
    const t = new Trace(past.machine, past.parts, given);
    while (past.tick <= tick) {
      past.makeEvents((s, v) => t.setInput(s, v));
      t.step();
      past.tick++;
    }
    const nodes = cells.map((c) => t.at(c));
    const writes = cells.flatMap((cell, i): Write[] => (now[i] === first[i] ? [] : [{ cell, was: first[i], now: now[i], formula: formulaOf(past.machine, nodes[i]) }]));
    const registers = new Set(nodes.flatMap((x) => leavesOf(x)).filter((x) => x.op === 'cell' && x.cell.index < 0)).size;
    const open = registers + PASSING * cells.filter((_, i) => now[i] !== was[i] && now[i] === first[i]).length;
    if (best === null || open < best.open) best = { change: { tick, was, now, writes, start: tick + 1 - n, reads: [...t.reads.values()].reverse() }, open };
    const took = performance.now() - t0;
    if (open === 0 || n === longest || performance.now() - began + 4 * took > TRACE_MS) return best.change;
  }
}

// ----- formulas -----

const decimal = (v: bigint): string => (v < 1000n ? String(v) : `0x${v.toString(16).toUpperCase()}`);

// A sum: the times that each term is in it, and the number added.
type Sum = { terms: Map<Node, bigint>; add: bigint; from: Cell[] };

function sumOf(x: Node, times: bigint, w: number, s: Sum): Sum {
  switch (x.op) {
    case 'const':
      s.add += times * big(x.v);
      for (const c of x.from) if (!s.from.some((y) => same(c, y))) s.from.push(c);
      return s;
    case 'add': sumOf(x.a, times, w, s); return sumOf(x.b, times, w, s);
    case 'sub': sumOf(x.a, times, w, s); return sumOf(x.b, -times, w, s);
    case 'not': s.add -= times; return sumOf(x.a, -times, w, s); // ~x is -x - 1
    case 'mul': if (x.b.op === 'const' && x.b.from.length === 0) return sumOf(x.a, times * big(x.b.v), w, s); break;
    case 'shl': if (x.b.op === 'const' && x.b.from.length === 0) return sumOf(x.a, times << big(x.b.v), w, s); break;
    case 'cat': sumOf(x.a, times << BigInt(x.b.w), w, s); x = x.b; break;
    case 'zext': x = x.a; break;
  }
  // What is narrower than the sum wraps by itself, so a sum in it is a term.
  if (x.op === 'const') return sumOf(x, times, w, s);
  s.terms.set(x, (s.terms.get(x) ?? 0n) + times);
  return s;
}

const SIGNS: Partial<Record<Node['op'], string>> = { mul: '*', divu: '/', remu: '%', and: '&', or: '|', xor: '^', shl: '<<', shr: '>>', sar: '>>', eq: '==', ne: '!=', ltu: '<', leu: '<=', lts: '<', les: '<=' };

// Of the elements that a number of `w` bits was computed from, those that hold it, whichever of `as` it is told as, or that
// hold its bytes one by one; all of them when none do. (The rest are, for the most part, what made the machine compute it,
// such as the instructions of a program around the number.)
function origins(m: Executor, from: readonly Cell[], w: number, ...as: bigint[]): { from?: Cell[] } {
  if (from.length === 0) return {};
  const holding = (v: bigint): Cell[] => from.filter((c) => read(m, c) === v);
  for (const v of as) {
    const whole = holding(v);
    if (whole.length > 0) return { from: whole };
  }
  const bytes: Cell[][] = [];
  if (w > 8) for (let v = as[0]; v > 0n; v >>= 8n) bytes.push(holding(v & 0xffn));
  return { from: bytes.length > 1 && bytes.every((b) => b.length > 0) ? from.filter((c) => bytes.some((b) => b.includes(c))) : [...from] };
}

// The text of an expression, in the form of the description language's.
export function formulaOf(m: Executor, x: Node, within = false): Piece[] {
  const d = m.design;
  const paren = (p: Piece[]): Piece[] => (within ? [{ text: '(' }, ...p, { text: ')' }] : p);
  switch (x.op) {
    case 'const': return [{ text: decimal(big(x.v)), ...origins(m, x.from, x.w, big(x.v)) }];
    case 'cell': return [{ text: cellName(d, x.cell), cell: x.cell }];
    case 'input': return [{ text: `machine.${d.signals[x.signal].path}` }];
    case 'zext': return formulaOf(m, x.a, within);
    case 'lost': {
      const parts = x.leaves.flatMap((y, i) => [...(i > 0 ? [{ text: ', ' }] : []), ...formulaOf(m, y)]);
      return [{ text: 'a long calculation with ' }, ...parts];
    }
    case 'pick': return [{ text: 'a choice by ' }, ...formulaOf(m, x.a, true)];
    case 'sext': return [{ text: 'sext(' }, ...formulaOf(m, x.a), { text: `, ${x.w})` }];
    case 'slice': return [...formulaOf(m, x.a, true), { text: x.w === 1 ? `[${x.lo}]` : `[${x.lo + x.w - 1}:${x.lo}]` }];
    case 'not': return [{ text: '~' }, ...formulaOf(m, x.a, true)];
    case 'cat': return [{ text: 'cat(' }, ...formulaOf(m, x.a), { text: ', ' }, ...formulaOf(m, x.b), { text: ')' }];
    case 'add': case 'sub': case 'mul': case 'shl': {
      const mask = (1n << BigInt(x.w)) - 1n;
      const s = sumOf(x, 1n, x.w, { terms: new Map(), add: 0n, from: [] });
      // The number of the size below half that a coefficient is, modulo the width, and its sign.
      const signed = (v: bigint): bigint => BigInt.asIntN(x.w, v & mask);
      if (s.terms.has(x)) break; // no sum, but a product or a shift of two values
      const terms = [...s.terms].map(([node, times]) => ({ node, times: x.w === 1 ? times & 1n : signed(times) })).filter((t) => t.times !== 0n).sort((a, b) => Number(b.times > 0n) - Number(a.times > 0n));
      const add = x.w === 1 ? s.add & 1n : signed(s.add);
      const out: Piece[] = [];
      for (const { node, times } of terms) {
        const by = times < 0n ? -times : times;
        out.push({ text: out.length === 0 ? (times < 0n ? '-' : '') : times < 0n ? ' - ' : ' + ' }, ...formulaOf(m, node, terms.length > 1 || add !== 0n || by !== 1n || times < 0n), ...(by === 1n ? [] : [{ text: ` * ${decimal(by)}` }]));
      }
      const from = origins(m, s.from, x.w, add & mask, add < 0n ? -add : add);
      if (out.length === 0) return [{ text: decimal(add & mask), ...from }];
      if (add !== 0n || s.from.length > 0) out.push({ text: add < 0n ? ' - ' : ' + ' }, { text: decimal(add < 0n ? -add : add), ...from });
      return paren(joined(out));
    }
  }
  return paren([...formulaOf(m, x.a, true), { text: ` ${SIGNS[x.op]} ` }, ...formulaOf(m, x.b, true)]);
}

// The pieces without those that are empty.
const joined = (p: Piece[]): Piece[] => p.filter((x) => x.text !== '');

export const textOf = (p: readonly Piece[]): string => p.map((x) => x.text).join('');

// ----- changes that stop it -----

const MOST_OTHERS = 32; // a change that makes more places different is no answer
const MOST_READS = 48; // how many of the last elements read are tried
const MOST_COMPARED = 4; // how many changes of each byte are run on to compare what else they make different later

// The changes of one byte with which the machine does not make `change`: of each byte the one that makes the least other
// difference, and of these the first `most`. It tries for at most about `ms` milliseconds.
export function stopsOf(rewind: Rewind, cells: readonly Cell[], change: Change, tier: Tier, most = 3, ms = Infinity): Stop[] {
  const began = performance.now();
  const end = began + ms;
  const enough = began + (2 * ms) / 3; // when it stops trying changes, and compares those that it found
  const d = rewind.session.design;
  const { given } = new Analysis(d);
  const past = new Past(rewind, captureBefore(rewind, change.start), tier);
  const m = past.machine;
  past.runTo(change.start);
  const start = past.mark();
  const value = (): bigint[] => cells.map((c) => read(m, c));
  // The value before the change and after it, and some time later: `soon` allows for a change that comes a little later
  // than it did.
  const was = value();
  past.runTo(change.tick + 1);
  const after = value();
  const soon = change.tick + 1 + Math.max(64, Math.min(2048, change.tick - change.start));
  past.runTo(soon);
  const settled = equal(value(), after);
  const early = past.mark();
  const later = soon + 2 * ticksIn(d, 60);
  past.runTo(later);
  const stays = equal(value(), after);
  const late = past.mark();

  // What the machine reads there, in the order in which it is worth trying: the numbers of the formula, then what the
  // machine never writes, then what it has not written for as long as the Rewind goes back (a program that it loaded).
  const constants = change.writes.flatMap((w) => w.formula.flatMap((p) => p.from ?? []));
  const lasting = (c: Cell): boolean => { const h = rewind.history([c]); return h.every((v) => v[0] === h[0][0]); };
  const reads = change.reads.filter((c) => !cells.some((x) => same(x, c)));
  const kept = reads.filter((c) => given[c.slot]).slice(0, MOST_READS);
  const candidates = [...constants, ...kept];
  if (candidates.length < MOST_READS) candidates.push(...reads.filter((c) => !given[c.slot] && lasting(c)).slice(0, MOST_READS - candidates.length));

  const stops: (Stop & { mark: Mark })[] = [];
  const tried: Cell[] = [];
  const trying = (c: Cell, v: bigint, run: () => void): void => {
    past.back(start);
    const old = m.memValue(c.slot, c.index);
    m.setMemValue(c.slot, c.index, v);
    run();
    m.setMemValue(c.slot, c.index, old);
  };
  for (const c of candidates) {
    if (tried.some((x) => same(x, c)) || performance.now() > enough) continue;
    tried.push(c);
    past.back(start);
    const old = m.memValue(c.slot, c.index);
    const width = d.mems[c.slot].width;
    // An element that the change does not depend on is left out by one trial, with every bit of it changed.
    let matters = false;
    trying(c, old ^ ((1n << BigInt(width)) - 1n), () => { past.runTo(change.tick + 1); matters = !equal(value(), after); });
    if (!matters) continue;
    for (let byte = 0; byte * 8 < width; byte++) {
      const bits = Math.min(8, width - byte * 8);
      const held = Number((old >> BigInt(byte * 8)) & ((1n << BigInt(bits)) - 1n));
      for (let x = 0; x < 1 << bits && performance.now() <= enough; x++) {
        if (x === held) continue;
        const v = old ^ (BigInt(held ^ x) << BigInt(byte * 8));
        trying(c, v, () => {
          past.runTo(change.tick + 1);
          if (!equal(value(), was)) return;
          past.runTo(soon);
          if (settled && !equal(value(), was)) return;
          const mark = past.mark();
          stops.push({ cell: c, byte, was: held, now: x, value: v, others: differences(mark, early, [c, ...cells]), kept: given[c.slot], mark });
        });
      }
    }
  }
  stops.sort((a, b) => a.others - b.others);

  // The machine keeps the value whatever it is, and not only the one that it was: a program that doubles a number leaves
  // 0 as it is. So other values are put in its place, near the one that it was, of which the machine changes each when
  // its content is as it was.
  const lowest = cells[0];
  const bits = widthOf(d, lowest);
  const stands = (v: bigint): boolean => { put(m, lowest, v); past.runTo(soon); return read(m, lowest) === v; };
  const near = [1n, 2n, -1n].map((n) => BigInt.asUintN(bits, was[0] + n)).filter((v, i, all) => v !== was[0] && all.indexOf(v) === i)
    .filter((v) => { past.back(start); return !stands(v); });

  const compared: Stop[] = [];
  for (const { mark, ...s } of stops) {
    if (performance.now() > end && (compared.length > 0 || performance.now() > end + ms / 3)) break;
    if (compared.filter((x) => same(x.cell, s.cell) && x.byte === s.byte).length === MOST_COMPARED) continue;
    let whatever = true;
    for (const v of near) if (whatever) trying(s.cell, s.value, () => { whatever = stands(v); });
    if (whatever) trying(s.cell, s.value, () => {
      past.back(mark);
      past.runTo(later);
      if (stays && !equal(value(), was)) return;
      const others = differences(past.mark(), late, [s.cell, ...cells]);
      if (others <= MOST_OTHERS) compared.push({ ...s, others });
    });
  }
  compared.sort((a, b) => a.others - b.others);
  // Of the changes of one byte, the first.
  return compared.filter((s, i) => compared.findIndex((x) => same(x.cell, s.cell) && x.byte === s.byte) === i).slice(0, most);
}
