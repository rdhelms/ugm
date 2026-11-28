// The UGM core: one description language, its reference interpreter, and the host boundary.

export { parse, DescriptionError } from './syntax.ts';
export { elaborate, elaborateLink, type Source } from './elaborate.ts';
export { LinkChecker, type LinkRun, type LinkDivergence, type LinkDifference } from './link.ts';
export { Machine, interpreter } from './interpret.ts';
export type { Executor, Tier } from './executor.ts';
export { snapshot, restore, stateHash, encodeState, decodeState, diffStates, type Difference } from './state.ts';
export { Session, replay, type HostInfo, type InputEvent, type VideoFrame, type AudioSamples, type RunOutput, type SessionSnapshot } from './host.ts';
export { sha256 } from './sha256.ts';
export type * from './ir.ts';
