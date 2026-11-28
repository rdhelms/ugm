// The messages between the page (app.ts) and the worker that runs the Session (runner.ts).

import type { HostInfo, Source } from '../src/index.ts';

// A save state: a Session snapshot, and which run of which description it belongs to.
export type SaveState = {
  design: string; // the description's identity (see `designKey` in runner.ts)
  run: number; // the run of the worker it was taken in; a state from another run starts a new Session
  generation: number; // how many times that run's log had been cut back by a restore when the state was taken
  tick: number;
  logLength: number;
  state: Uint8Array;
  hash: string;
};

export type ToRunner =
  | { t: 'open'; sources: Source[]; root: string | null }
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
  signals: Value[]; // not state: the values settled during the last tick
  mems: { path: string; width: number; size: number }[];
  window: { path: string; width: number; from: number; values: bigint[] } | null;
};

export type FromRunner =
  | { t: 'opened'; info: HostInfo; root: string; design: string; run: number }
  | { t: 'choose'; roots: string[] } // the sources have more than one possible root component
  | { t: 'error'; message: string }
  | { t: 'frame'; name: string; width: number; height: number; rgba: Uint8Array }
  | { t: 'audio'; name: string; channels: Float32Array[] } // samples scaled to -1 .. 1
  | { t: 'status'; tick: number; running: boolean; ticksPerSecond: number }
  | { t: 'save'; name: string; bytes: Uint8Array } // the content of a save memory changed
  | { t: 'view'; view: StateView }
  | { t: 'snapshot'; state: SaveState };
