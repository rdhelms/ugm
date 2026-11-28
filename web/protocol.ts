// The messages between the page (app.ts) and the worker that runs the Session (runner.ts).

import type { HostInfo, Source } from '../src/index.ts';

// A save state: a Session snapshot, and which Session of which description it was taken in.
export type SaveState = {
  design: string; // the description's identity (see `designKey` in runner.ts)
  run: string; // the Session it was taken in; a state of any other Session starts a new Session
  generation: number; // how many restores had cut back that Session's log when the state was taken
  tick: number;
  logLength: number;
  state: Uint8Array;
  hash: string;
};

// 'compiled': the compiled tier when the build generated the description's program, else the reference interpreter.
export type TierChoice = 'compiled' | 'reference';

export type ToRunner =
  | { t: 'open'; sources: Source[]; root: string | null; roots: string[] | null; tier: TierChoice } // roots: the candidates, when known
  | { t: 'run' }
  | { t: 'pause' }
  | { t: 'step'; ticks: number; untilFrame: boolean }
  | { t: 'speed'; factor: number | null } // null: as fast as the host can run
  | { t: 'input'; name: string; value: bigint }
  | { t: 'load'; name: string; bytes: Uint8Array }
  | { t: 'snapshot' }
  | { t: 'restore'; state: SaveState }
  | { t: 'view'; memory: string | null; from: number; count: number };

export type Value = { path: string; width: number; value: bigint };

export type StateView = {
  tick: number;
  hash: string;
  regs: Value[];
  inputs: Value[];
  signals: Value[]; // not state: the values that settle from this state
  mems: { path: string; width: number; size: number }[];
  window: { path: string; width: number; from: number; values: bigint[] } | null;
};

export type FromRunner =
  | { t: 'opened'; info: HostInfo; root: string; design: string; run: string; tier: string }
  | { t: 'choose'; roots: string[] } // the sources have more than one possible root component
  | { t: 'error'; message: string }
  | { t: 'frame'; name: string; width: number; height: number; rgba: Uint8Array }
  | { t: 'audio'; name: string; channels: Float32Array[] } // samples scaled to -1 .. 1
  | { t: 'status'; tick: number; running: boolean; ticksPerSecond: number }
  | { t: 'save'; name: string; bytes: Uint8Array } // the content of a save memory changed
  | { t: 'view'; view: StateView }
  | { t: 'snapshot'; state: SaveState };
