// Lockstep: runs one Design on two tiers with the same input log and finds where they first disagree.
//
// Two runs agree after n ticks when their encoded states (state.ts) are equal, every signal has the same value
// (both as settled in tick n - 1), and they gave the same frames and audio samples. The check compares the runs
// every `every` ticks and after every input event. At the first comparison where they disagree, it bisects between
// that comparison and the one before, restoring both runs from snapshots, until it finds a tick n such that the
// runs agree after n - 1 ticks and disagree after n ticks. The state on which they agreed is part of the report, so
// one tick from it on each tier reproduces the disagreement.

import type { Design } from './ir.ts';
import { sameHeld, type Executor, type Tier } from './executor.ts';
import { interpreter } from './interpret.ts';
import { Session, type InputEvent, type RunOutput, type SessionSnapshot } from './host.ts';
import { diffStates, encodeState, type Difference } from './state.ts';
import { sha256 } from './sha256.ts';

export type Divergence = {
  tick: number; // the runs agree after tick - 1 ticks and disagree after `tick` ticks; 0: their initial states differ
  agreed: Uint8Array | null; // the encoded state after tick - 1 ticks and the events at that tick (null when tick is 0)
  hashes: [string, string]; // the state hashes of the two runs after `tick` ticks
  state: Difference[]; // a: the first tier, b: the second
  signals: { path: string; a: bigint; b: bigint }[]; // signals that differ after `tick` ticks (as settled in its last tick)
  outputs: string[]; // frames and samples of the last tick that differ
};

export type LockstepOptions = {
  tiers?: [Tier, Tier]; // default: the reference interpreter, then the tier given as `candidate`
  every?: number; // ticks between comparisons (default 1)
  start?: Uint8Array; // an encoded state of the Design (state.ts) that both runs start from (default: the initial state)
};

// Where a bisection starts: both runs' snapshots at `tick`, taken before the input events of that tick, which are
// applied again after each restore (so that no snapshot is taken after the events, when the runs then agree).
type Point = { a: SessionSnapshot; b: SessionSnapshot; tick: number; events: readonly InputEvent[] };

function apply(s: Session, e: InputEvent): void {
  if (e.kind === 'input') s.setInput(e.name, e.value);
  else s.load(e.name, e.bytes, e.label);
}

export function lockstep(design: Design, candidate: Tier, log: readonly InputEvent[], ticks: number, options: LockstepOptions = {}): Divergence | null {
  const [ta, tb] = options.tiers ?? [interpreter, candidate];
  const every = Math.max(1, options.every ?? 1);
  const begin = (): [Session, Session] => {
    const a = new Session(design, ta);
    const b = new Session(design, tb);
    if (options.start) {
      for (const s of [a, b]) s.restore({ tick: 0, logLength: 0, state: options.start });
    }
    return [a, b];
  };
  const [a, b] = begin();
  let differences = compare(design, a, b, null, null, false);
  if (differences) return report(design, a, b, 0, null, differences);
  let k = 0;
  let t = 0;
  while (t < ticks) {
    const events = k;
    for (; k < log.length && log[k].tick <= t; k++) {
      const e = log[k];
      if (e.tick < t) throw new Error('log events are not in tick order');
      apply(a, e);
      apply(b, e);
    }
    const next = Math.min(t + every, ticks, k < log.length ? Math.max(log[k].tick, t + 1) : Infinity);
    const oa = a.run(next - t);
    const ob = b.run(next - t);
    differences = compare(design, a, b, oa, ob, true);
    if (differences) {
      // No snapshot is taken while the runs agree; the point to bisect from is found again by running both from the
      // start, with the events before tick t, to tick t.
      const [ra, rb] = begin();
      let at = 0;
      for (let j = 0; j < events; j++) {
        const e = log[j];
        if (e.tick > at) {
          ra.run(e.tick - at);
          rb.run(e.tick - at);
          at = e.tick;
        }
        apply(ra, e);
        apply(rb, e);
      }
      if (t > at) {
        ra.run(t - at);
        rb.run(t - at);
      }
      return bisect(design, ra, rb, { a: ra.snapshot(), b: rb.snapshot(), tick: t, events: log.slice(events, k) }, next);
    }
    t = next;
  }
  return null;
}

// What differs between two runs, or null when they agree.
function compare(design: Design, a: Session, b: Session, oa: RunOutput | null, ob: RunOutput | null, settled: boolean): string[] | null {
  const out: string[] = [];
  if (!sameState(design, a.machine, b.machine)) out.push('state');
  if (settled) {
    for (let i = 0; i < design.signals.length; i++) {
      if (a.machine.signalValue(i) !== b.machine.signalValue(i)) {
        out.push('signals');
        break;
      }
    }
  }
  if (oa && ob) out.push(...outputDifferences(oa, ob));
  return out.length ? out : null;
}

// Whether two machines of one Design hold the same state: the same encoded state (state.ts), compared value by value
// without encoding it.
let cellsA = new Uint32Array(0);
let cellsB = new Uint32Array(0);
function sameState(design: Design, x: Executor, y: Executor): boolean {
  for (let i = 0; i < design.regs.length; i++) if (x.regValue(i) !== y.regValue(i)) return false;
  for (const s of design.host.inputs) if (x.signalValue(s) !== y.signalValue(s)) return false;
  for (let slot = 0; slot < design.mems.length; slot++) {
    const m = design.mems[slot];
    if (m.width > 32) {
      for (let i = 0; i < m.size; i++) if (x.memValue(slot, i) !== y.memValue(slot, i)) return false;
      continue;
    }
    let p = x.heldMemory?.(slot);
    let q = y.heldMemory?.(slot);
    if (sameHeld(p, q)) continue;
    if (!p) {
      if (cellsA.length < m.size) cellsA = new Uint32Array(m.size);
      x.copyMemory(slot, p = cellsA);
    }
    if (!q) {
      if (cellsB.length < m.size) cellsB = new Uint32Array(m.size);
      y.copyMemory(slot, q = cellsB);
    }
    for (let i = 0; i < m.size; i++) if (p[i] !== q[i]) return false;
  }
  return true;
}

function outputDifferences(oa: RunOutput, ob: RunOutput): string[] {
  const out: string[] = [];
  if (oa.ticks !== ob.ticks) out.push(`ran ${oa.ticks} and ${ob.ticks} ticks`);
  if (oa.frames.length !== ob.frames.length) out.push(`${oa.frames.length} and ${ob.frames.length} frames`);
  oa.frames.forEach((f, i) => {
    const g = ob.frames[i];
    if (!g) return;
    if (f.name !== g.name || f.tick !== g.tick) out.push(`frame ${i}: ${f.name} at tick ${f.tick} and ${g.name} at tick ${g.tick}`);
    else if (f.width !== g.width || f.height !== g.height || f.pixelShape.across !== g.pixelShape.across || f.pixelShape.down !== g.pixelShape.down) out.push(`frame ${f.name} at tick ${f.tick}: sizes or pixel shapes differ`);
    else if (!sameBytes(f.rgba, g.rgba)) out.push(`frame ${f.name} at tick ${f.tick}: pixels differ`);
  });
  oa.audio.forEach((x, i) => {
    x.channels.forEach((c, j) => {
      const d = ob.audio[i].channels[j];
      if (c.length !== d.length) out.push(`audio ${x.name} channel ${j}: ${c.length} and ${d.length} samples`);
      else for (let n = 0; n < c.length; n++) {
        if (c[n] !== d[n]) {
          out.push(`audio ${x.name} channel ${j} sample ${n}: ${c[n]} and ${d[n]}`);
          break;
        }
      }
    });
  });
  return out;
}

function sameBytes(x: Uint8Array, y: Uint8Array): boolean {
  if (x.length !== y.length) return false;
  let i = 0;
  if (x.byteOffset % 4 === 0 && y.byteOffset % 4 === 0) {
    // Four bytes at a time, then the rest one by one.
    const a = new Uint32Array(x.buffer, x.byteOffset, x.length >>> 2);
    const b = new Uint32Array(y.buffer, y.byteOffset, x.length >>> 2);
    for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false;
    i = a.length * 4;
  }
  for (; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

// The runs agree after from.tick ticks and disagree after hi ticks, with no input events in between.
function bisect(design: Design, a: Session, b: Session, from: Point, hi: number): Divergence {
  const back = (): void => {
    a.restore(from.a);
    b.restore(from.b);
    for (const e of from.events) {
      apply(a, e);
      apply(b, e);
    }
  };
  const probe = (n: number): string[] | null => {
    back();
    const oa = a.run(n - from.tick);
    const ob = b.run(n - from.tick);
    return compare(design, a, b, oa, ob, true);
  };
  let lo = from.tick;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (probe(mid)) hi = mid;
    else lo = mid;
  }
  back();
  a.run(lo - from.tick);
  b.run(lo - from.tick);
  const agreed = encodeState(a.machine);
  const oa = a.run(1);
  const ob = b.run(1);
  return report(design, a, b, hi, agreed, outputDifferences(oa, ob));
}

function report(design: Design, a: Session, b: Session, tick: number, agreed: Uint8Array | null, outputs: string[]): Divergence {
  const ea = encodeState(a.machine);
  const eb = encodeState(b.machine);
  const signals: Divergence['signals'] = [];
  if (agreed) {
    design.signals.forEach((s, i) => {
      const x = a.machine.signalValue(i);
      const y = b.machine.signalValue(i);
      if (x !== y) signals.push({ path: s.path, a: x, b: y });
    });
  }
  return {
    tick,
    agreed,
    hashes: [sha256(ea), sha256(eb)],
    state: diffStates(design, ea, eb),
    signals,
    outputs: outputs.filter((o) => o !== 'state' && o !== 'signals'),
  };
}

// A readable account of a divergence, for test failures and tools.
export function describe(d: Divergence, limit = 20): string {
  const lines = [`the tiers ${d.tick === 0 ? 'start in different states' : `agree after ${d.tick - 1} ticks and disagree after ${d.tick}`}`];
  lines.push(`state hashes ${d.hashes[0]} and ${d.hashes[1]}`);
  for (const x of d.state.slice(0, limit)) lines.push(`state ${x.path}${x.index === null ? '' : `[${x.index}]`}: ${x.a} and ${x.b}`);
  for (const x of d.signals.slice(0, limit)) lines.push(`signal ${x.path}: ${x.a} and ${x.b}`);
  for (const x of d.outputs.slice(0, limit)) lines.push(x);
  return lines.join('\n');
}
