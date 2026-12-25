// An executor holds the state of one machine described by a Design and runs its ticks (ir.ts gives the tick model).
//
// The reference interpreter (interpret.ts) is the executor whose behaviour defines what a Design means. Every other
// executor, such as the compiled one (compile.ts), must give the same state, signals, and host outputs as the
// reference interpreter after every tick, and is checked against it (lockstep.ts). State tools (state.ts) and the
// host boundary (host.ts) reach a machine only through this interface, so they work the same on every executor, and
// a state saved from one executor can be restored into another.

import type { Design } from './ir.ts';

export interface Executor {
  readonly design: Design;

  // Phase 1 of a tick: compute every signal from the state and the host inputs.
  settle(): void;
  // Phase 2 of a tick: run every tick body against the settled signals.
  clock(): void;
  // One whole tick: settle, then clock.
  step(): void;
  // Runs up to `ticks` ticks. In each tick, after settling and before clocking, if any signal in `watch` is 1, it
  // calls visit(n), where n is the number of ticks this call has finished so far; when visit returns true, that
  // tick is clocked and run returns. Returns the number of ticks run. Given `reads`, visit reads no signal but those
  // (registers and memories it may read), so an executor may leave every other signal of the tick unsettled when it
  // calls visit; without it, every signal is settled.
  run(ticks: number, watch: readonly number[], visit: (n: number) => boolean, reads?: readonly number[]): number;

  // Values by slot (an index into design.regs, design.mems, or design.signals). A value written must fit in the
  // width of its slot.
  regValue(slot: number): bigint;
  setRegValue(slot: number, value: bigint): void;
  memValue(slot: number, index: number): bigint;
  setMemValue(slot: number, index: number, value: bigint): void;
  // Copies into.length elements (as many of them as the memory has) of a memory whose elements are at most 32 bits
  // wide, from element `at` on, into `into`.
  copyMemory(slot: number, into: Uint32Array, at?: number): void;
  // Sets from.length elements (as many of them as the memory has) of a memory whose elements are at most 32 bits
  // wide, from element `at` on, from `from`; each value must fit in the memory's width.
  writeMemory(slot: number, from: Uint32Array, at?: number): void;
  // The elements of a memory where the executor holds them, to be read and not written, and only until it runs again;
  // null when it does not hold them as such an array. An executor that has none leaves it out.
  heldMemory?(slot: number): Uint8Array | Uint16Array | Uint32Array | null;
  // Which parts of a large memory may have changed, so that a host need not compare all of it: `mark` begins a new count
  // and returns its number; `writtenSince` gives the blocks of WRITTEN_BLOCK elements (block b holds the elements from
  // b * WRITTEN_BLOCK on) in which the machine or the host has written since `mark` returned `since`, in order, or null
  // for a memory whose writes the executor does not follow. An executor that follows none leaves both out.
  mark?(): number;
  writtenSince?(slot: number, since: number): number[] | null;
  signalValue(slot: number): bigint;
  // The value of a signal of at most 32 bits, as a number.
  signalNumber(slot: number): number;
  setSignalValue(slot: number, value: bigint): void;

  // Access by path, for hosts, checks, and tools.
  regSlot(path: string): number;
  memSlot(path: string): number;
  signalSlot(path: string): number;
  reg(path: string): bigint;
  setReg(path: string, value: bigint): void;
  signal(path: string): bigint;
  setInput(path: string, value: bigint): void;
}

// The elements of a block of a memory (writtenSince).
export const WRITTEN_BLOCK = 4096;

// A way of running Designs: it makes an executor for a Design, in the Design's initial state.
export type Tier = (design: Design) => Executor;

// An executor that can report which memory elements it has written. The link checker (link.ts) uses it, when both
// executors provide it, to compare only the memory elements written between corresponding ticks.
export interface RecordsWrites {
  // Starts or stops recording, and forgets what was recorded.
  recordWrites(on: boolean): void;
  // The indices of memory `slot` written since recording started or since the last takeWrites of that memory.
  takeWrites(slot: number): number[];
}

export function recordsWrites(e: Executor): e is Executor & RecordsWrites {
  return typeof (e as Partial<RecordsWrites>).recordWrites === 'function' && typeof (e as Partial<RecordsWrites>).takeWrites === 'function';
}

// Whether two arrays are of one kind and hold the same: compared 32 bits at a time, which makes comparing the whole of
// large memories at every corresponding tick cheap. False says only that this does not show them equal.
export function sameHeld(a: Uint8Array | Uint16Array | Uint32Array | null | undefined, b: Uint8Array | Uint16Array | Uint32Array | null | undefined): boolean {
  if (!a || !b || a.BYTES_PER_ELEMENT !== b.BYTES_PER_ELEMENT || a.length !== b.length || a.byteOffset % 4 !== 0 || b.byteOffset % 4 !== 0) return false;
  const words = Math.floor(a.byteLength / 4);
  const x = new Uint32Array(a.buffer, a.byteOffset, words);
  const y = new Uint32Array(b.buffer, b.byteOffset, words);
  for (let i = 0; i < words; i++) if (x[i] !== y[i]) return false;
  for (let i = words * 4 / a.BYTES_PER_ELEMENT; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
