// Rewind and run-ahead: a Session goes back to any tick of its recent past, and shows what it would show some frames
// ahead, for every Design alike.
//
// A Rewind keeps captures of a Session's state: the tick of each, and how many events the Session's log held then. It
// holds the state of the newest capture whole, as the shadow, and each older capture as the values in which it differs
// from the capture after it, so that going back from the newest capture to an older one sets only the values that
// differ. The values of a memory are compared, kept and set in chunks of CHUNK elements: a chunk is kept when any of
// its elements differs. The kept differences take at most `budget` bytes, counted as `bytes` says; the oldest
// captures are dropped to keep them so.
//
// A capture that comes less than `spacing` ticks after the capture before it is dropped when the next capture is made,
// its differences joined into those of the capture before it, so that captures made often, as run-ahead makes them,
// hold no more than captures `spacing` ticks apart; the newest capture is never dropped so.
//
// Going back to a tick (seek) returns the machine to the newest capture at or before it, with the Session's tick and
// log as they were then, and then makes again each event of the log that came after that capture and before the tick
// (or those of the tick too, as many as are asked), at its tick, running the machine to the tick. A Design is deterministic (host.ts), so the machine reaches the state
// it had at that tick, and the log holds what it held then.
//
// A memory that no tick body writes changes only when the host loads it (Session.load, which the log records), so a
// capture compares such a memory only when the log has a load of it since the capture before. (The memory of a medium that
// the machine reads in parts changes as the machine runs, and is compared each time.) Of a memory whose writes the
// executor follows (Executor.writtenSince), only the blocks written since the capture before are compared.
//
// Only a Rewind changes the Session's state, tick and log backwards while the Rewind keeps it: a Session restored or
// written any other way needs a new Rewind.

import { writtenIn } from './analysis.ts';
import type { Design } from './ir.ts';
import { WRITTEN_BLOCK, type Executor } from './executor.ts';
import type { Session, VideoFrame } from './host.ts';
import { allZero } from './zeros.ts';

// The elements of a memory compared, kept and set as one.
export const CHUNK = 256;
// The elements copied from a memory at once to compare them, a whole number of chunks.
const BLOCK = CHUNK * 256;
// What `bytes` counts for each kept chunk and each kept value of a register or input, besides the values' own bytes.
const CHUNK_COST = 48;
const VALUE_COST = 24;

type Cells = Uint8Array | Uint16Array | Uint32Array;
// The values of the elements `at` .. at + CHUNK - 1 of memory `mem`, as many as it has.
type Chunk = { mem: number; at: number; values: Cells | bigint[] };
// How a capture differs from the capture after it: its values where they differ.
type Back = { regs: Map<number, bigint>; inputs: Map<number, bigint>; chunks: Map<number, Chunk>; bytes: number };
type Capture = { tick: number; logLength: number; back: Back | null };

const chunkKey = (mem: number, at: number): number => mem * 2 ** 32 + at;
const cellsFor = (width: number, size: number): Cells => (width <= 8 ? new Uint8Array(size) : width <= 16 ? new Uint16Array(size) : new Uint32Array(size));
const chunkBytes = (c: Chunk): number => CHUNK_COST + (Array.isArray(c.values) ? c.values.length * 16 : c.values.byteLength);

// The memories that change while the Design runs: those that it writes, and those of media that it reads in parts.
export const writtenMemories = (d: Design): Set<number> => new Set([...writtenIn(d), ...d.host.media.flatMap((m) => (m.part ? [m.mem] : []))]);

export class Rewind {
  readonly session: Session;
  // The most bytes that the kept differences take (`bytes`).
  budget: number;
  // Captures closer together than this many ticks are joined (see above).
  spacing: number;
  private readonly captures: Capture[] = [];
  private readonly shadowRegs: bigint[];
  private readonly shadowInputs: bigint[];
  private readonly shadowMems: (Cells | bigint[])[];
  private readonly written: Set<number>;
  private readonly storageMem: Map<string, number>;
  private scratch = new Uint32Array(BLOCK);
  private keptBytes = 0;
  // The machine's mark (Executor.mark) at the moment when the shadow last held the machine's state; 0: it has none.
  private since: number;
  // How long the last capture took, in milliseconds.
  lastCaptureMs = 0;

  // Starts with a capture of the Session's state as it is.
  constructor(session: Session, budget: number, spacing = 0) {
    this.session = session;
    this.budget = budget;
    this.spacing = spacing;
    const d = session.design;
    const m = session.machine;
    this.since = m.mark?.() ?? 0;
    this.written = writtenMemories(d);
    this.storageMem = new Map([...d.host.media, ...d.host.save].map((x) => [x.name, x.mem]));
    this.shadowRegs = d.regs.map((_, i) => m.regValue(i));
    this.shadowInputs = d.host.inputs.map((s) => m.signalValue(s));
    this.shadowMems = d.mems.map((x, slot) => {
      if (x.width > 32) return Array.from({ length: x.size }, (_, i) => m.memValue(slot, i));
      const cells = cellsFor(x.width, x.size);
      for (let at = 0; at < x.size; at += BLOCK) {
        const n = Math.min(BLOCK, x.size - at);
        m.copyMemory(slot, this.scratch.subarray(0, n), at);
        if (!allZero(this.scratch.subarray(0, n))) cells.set(this.scratch.subarray(0, n), at);
      }
      return cells;
    });
    this.captures.push({ tick: session.tick, logLength: session.log.length, back: null });
  }

  // The tick of the oldest capture: the earliest tick that seek can reach.
  get earliest(): number {
    return this.captures[0].tick;
  }

  // The number of captures kept.
  get count(): number {
    return this.captures.length;
  }

  // The bytes that the kept differences take.
  get bytes(): number {
    return this.keptBytes;
  }

  // The bytes that the shadow takes: about the size of the machine's state.
  get shadowBytes(): number {
    return this.shadowMems.reduce((n, c) => n + (Array.isArray(c) ? c.length * 16 : c.byteLength), (this.shadowRegs.length + this.shadowInputs.length) * 16);
  }

  // Captures the Session's state as it is now.
  capture(): void {
    this.take(true);
    this.trim();
  }

  // Returns the Session to the state it had at `tick` with the first `events` events of its log made (by default, every
  // event of a tick before `tick`, and none of a tick at or after it): `tick` is at least `earliest` and at most the
  // Session's tick, and each of those events is of a tick at or before `tick`. It goes back to the newest capture made
  // at or before tick `from` (at most `tick`; `tick` when not given) with at most those events made, and runs on from
  // it to `tick`, making the rest of those events at their ticks. Every capture after that one is dropped. Returns the
  // frames that running on made, in order, such as the frame of tick f when seeking to f + 1 from f: the newest `keep`
  // of them (every one when not given).
  seek(tick: number, from = tick, events?: number, keep = Infinity): VideoFrame[] {
    const s = this.session;
    const made = events ?? s.log.findIndex((e) => e.tick >= tick);
    const count = made < 0 ? s.log.length : made;
    if (!Number.isInteger(tick) || !Number.isInteger(from) || from > tick || tick > s.tick || from < this.earliest) {
      throw new Error(`the rewind reaches ticks ${this.earliest} to ${s.tick}; it cannot go to tick ${tick} from tick ${from}`);
    }
    if (!Number.isInteger(count) || count > s.log.length || (count > 0 && s.log[count - 1].tick > tick)) throw new Error(`the Session never was at tick ${tick} with ${count} events made`);
    this.take(false);
    let k = this.captures.length - 1;
    while (k > 0 && (this.captures[k].tick > from || this.captures[k].logLength > count)) k--;
    const target = this.captures[k];
    if (target.tick > from || target.logLength > count) throw new Error(`no capture of the rewind is at or before tick ${from} with at most ${count} events made`);
    const replayed = s.log.slice(target.logLength, count);
    this.goBack(k);
    s.returnTo(target.tick, target.logLength);
    const frames: VideoFrame[] = [];
    const runTo = (end: number): void => {
      while (s.tick < end) {
        frames.push(...s.run(end - s.tick, { untilFrame: true }).frames);
        if (frames.length > keep) frames.splice(0, frames.length - keep);
      }
    };
    for (const e of replayed) {
      runTo(e.tick);
      if (e.kind === 'input') s.setInput(e.name, e.value);
      else s.load(e.name, e.bytes, e.label);
    }
    runTo(tick);
    return frames;
  }

  // The captures kept, the oldest first: the tick of each, and how many events the Session's log held then.
  get kept(): { tick: number; logLength: number }[] {
    return this.captures.map(({ tick, logLength }) => ({ tick, logLength }));
  }

  // The values that some registers (index -1) and elements of memories had in each capture, the oldest first.
  history(cells: readonly { slot: number; index: number }[]): bigint[][] {
    const now = cells.map(({ slot, index }) => (index < 0 ? this.shadowRegs[slot] : BigInt(this.shadowMems[slot][index])));
    const out = [now];
    for (let k = this.captures.length - 2; k >= 0; k--) {
      const back = this.captures[k].back!;
      out.unshift(cells.map(({ slot, index }, i) => {
        if (index < 0) return back.regs.get(slot) ?? out[0][i];
        const at = index - (index % CHUNK);
        const chunk = back.chunks.get(chunkKey(slot, at));
        return chunk ? BigInt(chunk.values[index - at]) : out[0][i];
      }));
    }
    return out;
  }

  // Gives another machine of the same Design the state of capture k. The Session and the captures stay as they are.
  copyTo(k: number, into: Executor): void {
    const d = this.session.design;
    const regs = [...this.shadowRegs];
    const inputs = [...this.shadowInputs];
    const chunks = new Map<number, Chunk>();
    for (let i = this.captures.length - 2; i >= k; i--) {
      const back = this.captures[i].back!;
      for (const [r, v] of back.regs) regs[r] = v;
      for (const [r, v] of back.inputs) inputs[r] = v;
      for (const [key, c] of back.chunks) chunks.set(key, c);
    }
    regs.forEach((v, r) => into.setRegValue(r, v));
    inputs.forEach((v, r) => into.setSignalValue(d.host.inputs[r], v));
    const put = (slot: number, at: number, values: Cells | bigint[]): void => {
      if (Array.isArray(values)) values.forEach((v, i) => into.setMemValue(slot, at + i, v));
      else for (let i = 0; i < values.length; i += BLOCK) into.writeMemory(slot, Uint32Array.from(values.subarray(i, i + BLOCK)), at + i);
    };
    this.shadowMems.forEach((values, slot) => put(slot, 0, values));
    for (const c of chunks.values()) put(c.mem, c.at, c.values);
  }

  // Drops every capture: the Rewind keeps only a capture of the Session's state as it is now.
  forget(): void {
    this.take(false);
    this.captures.splice(0, this.captures.length - 1);
    this.keptBytes = 0;
  }

  // Makes the newest capture of the Session's state as it is now, when it has run or logged anything since the newest
  // capture; with `join`, the capture before drops as the description says.
  private take(join: boolean): void {
    const s = this.session;
    const last = this.captures[this.captures.length - 1];
    if (s.tick < last.tick || s.log.length < last.logLength) throw new Error('the Session went back without its rewind');
    if (s.tick === last.tick && s.log.length === last.logLength) return;
    const t0 = performance.now();
    const back = this.differences(last.logLength);
    last.back = back;
    this.keptBytes += back.bytes;
    this.captures.push({ tick: s.tick, logLength: s.log.length, back: null });
    const n = this.captures.length;
    if (join && n >= 3 && this.captures[n - 2].tick - this.captures[n - 3].tick < this.spacing) {
      const older = this.captures[n - 3];
      this.keptBytes -= older.back!.bytes + back.bytes;
      older.back = joined(older.back!, back);
      this.keptBytes += older.back.bytes;
      this.captures.splice(n - 2, 1);
    }
    this.lastCaptureMs = performance.now() - t0;
  }

  // Drops the oldest captures while the kept differences take more than the budget.
  private trim(): void {
    while (this.keptBytes > this.budget && this.captures.length > 1) {
      this.keptBytes -= this.captures.shift()!.back!.bytes;
    }
  }

  // The values of the newest capture that differ from the machine's, which the shadow then takes. `logLength`: the
  // newest capture's.
  private differences(logLength: number): Back {
    const s = this.session;
    const m = s.machine;
    const d = s.design;
    const back: Back = { regs: new Map(), inputs: new Map(), chunks: new Map(), bytes: 0 };
    const since = this.since;
    this.since = m.mark?.() ?? 0;
    for (let i = 0; i < d.regs.length; i++) {
      const v = m.regValue(i);
      if (v !== this.shadowRegs[i]) {
        back.regs.set(i, this.shadowRegs[i]);
        this.shadowRegs[i] = v;
      }
    }
    d.host.inputs.forEach((slot, i) => {
      const v = m.signalValue(slot);
      if (v !== this.shadowInputs[i]) {
        back.inputs.set(i, this.shadowInputs[i]);
        this.shadowInputs[i] = v;
      }
    });
    back.bytes += (back.regs.size + back.inputs.size) * VALUE_COST;
    const loaded = new Set<number>();
    for (let i = logLength; i < s.log.length; i++) {
      const e = s.log[i];
      if (e.kind === 'load') loaded.add(this.storageMem.get(e.name)!);
    }
    d.mems.forEach((x, slot) => {
      if (!this.written.has(slot) && !loaded.has(slot)) return;
      const shadow = this.shadowMems[slot];
      const blocks = m.writtenSince?.(slot, since) ?? null;
      const ranges = blocks ? blocks.map((b) => [b * WRITTEN_BLOCK, Math.min(x.size, (b + 1) * WRITTEN_BLOCK)]) : [[0, x.size]];
      if (Array.isArray(shadow)) {
        for (const [from, to] of ranges) for (let at = from; at < to; at += CHUNK) {
          let old: bigint[] | null = null;
          for (let i = at; i < Math.min(x.size, at + CHUNK); i++) {
            const v = m.memValue(slot, i);
            if (v === shadow[i]) continue;
            old ??= shadow.slice(at, Math.min(x.size, at + CHUNK));
            shadow[i] = v;
          }
          if (old) add(back, { mem: slot, at, values: old });
        }
        return;
      }
      const compare = (at: number, n: number): void => {
        const cells = this.scratch.subarray(0, n);
        m.copyMemory(slot, cells, at);
        compareBlock(shadow, cells, at, (c) => add(back, { mem: slot, at: c, values: shadow.slice(c, Math.min(x.size, c + CHUNK)) }));
      };
      for (const [from, to] of ranges) for (let at = from; at < to; at += BLOCK) compare(at, Math.min(BLOCK, to - at));
    });
    return back;
  }

  // Returns the shadow and the machine from the newest capture to capture k, dropping the captures after k.
  private goBack(k: number): void {
    const s = this.session;
    const m = s.machine;
    const d = s.design;
    const regs = new Set<number>();
    const inputs = new Set<number>();
    const chunks = new Map<number, { mem: number; at: number }>();
    for (let i = this.captures.length - 2; i >= k; i--) {
      const back = this.captures[i].back!;
      for (const [r, v] of back.regs) { this.shadowRegs[r] = v; regs.add(r); }
      for (const [r, v] of back.inputs) { this.shadowInputs[r] = v; inputs.add(r); }
      for (const [key, c] of back.chunks) {
        const shadow = this.shadowMems[c.mem];
        if (Array.isArray(shadow)) for (let j = 0; j < c.values.length; j++) shadow[c.at + j] = (c.values as bigint[])[j];
        else shadow.set(c.values as Cells, c.at);
        chunks.set(key, { mem: c.mem, at: c.at });
      }
      this.keptBytes -= back.bytes;
      this.captures[i].back = null;
    }
    this.captures.length = k + 1;
    for (const r of regs) m.setRegValue(r, this.shadowRegs[r]);
    for (const r of inputs) m.setSignalValue(d.host.inputs[r], this.shadowInputs[r]);
    for (const { mem, at } of chunks.values()) {
      const shadow = this.shadowMems[mem];
      const end = Math.min(d.mems[mem].size, at + CHUNK);
      if (Array.isArray(shadow)) for (let i = at; i < end; i++) m.setMemValue(mem, i, shadow[i]);
      else {
        const cells = this.scratch.subarray(0, end - at);
        cells.set(shadow.subarray(at, end));
        m.writeMemory(mem, cells, at);
      }
    }
    this.since = m.mark?.() ?? 0;
  }
}

function add(back: Back, c: Chunk): void {
  back.chunks.set(chunkKey(c.mem, c.at), c);
  back.bytes += chunkBytes(c);
}

// For each chunk of `cells` (the elements from `at` on) that differs from the shadow, calls keep with the element at
// which the chunk starts, before the shadow takes the chunk's values. (A function of its own, so that the engine keeps
// its loop optimized.)
function compareBlock(shadow: Cells, cells: Uint32Array, at: number, keep: (chunk: number) => void): void {
  for (let c = 0; c < cells.length; c += CHUNK) {
    const end = Math.min(cells.length, c + CHUNK);
    let i = c;
    while (i < end && shadow[at + i] === cells[i]) i++;
    if (i === end) continue;
    keep(at + c);
    shadow.set(cells.subarray(c, end), at + c);
  }
}

// How capture A differs from capture C, from how A differs from B and how B differs from C: A's values where A
// differs from B, and B's where only B differs from C (which are A's too).
function joined(a: Back, b: Back): Back {
  const out: Back = { regs: new Map(b.regs), inputs: new Map(b.inputs), chunks: new Map(b.chunks), bytes: 0 };
  for (const [k, v] of a.regs) out.regs.set(k, v);
  for (const [k, v] of a.inputs) out.inputs.set(k, v);
  for (const [k, c] of a.chunks) out.chunks.set(k, c);
  out.bytes = (out.regs.size + out.inputs.size) * VALUE_COST;
  for (const c of out.chunks.values()) out.bytes += chunkBytes(c);
  return out;
}

// Run-ahead: runs the Session on with its inputs as they are until it has made `frames` video frames, or for at most
// `limit` ticks, and returns the newest frame of each video it made; then returns the Session to the state, tick and
// log it had, so that its run goes on as if it had not run ahead. Makes a capture of the state it starts from.
export function runAhead(rewind: Rewind, frames: number, limit: number): VideoFrame[] {
  const s = rewind.session;
  const tick = s.tick;
  const events = s.log.length;
  rewind.capture();
  const latest = new Map<string, VideoFrame>();
  let made = 0;
  while (made < frames && s.tick - tick < limit) {
    const out = s.run(limit - (s.tick - tick), { untilFrame: true });
    if (out.frames.length === 0) break;
    made++;
    for (const f of out.frames) latest.set(f.name, f);
  }
  rewind.seek(tick, tick, events);
  return [...latest.values()];
}
