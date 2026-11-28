// The UGM core: one description language, its reference interpreter, and the host boundary.

export { parse, DescriptionError } from './syntax.ts';
export { elaborate, elaborateLink, type Source } from './elaborate.ts';
export { LinkChecker, type LinkRun, type Divergence, type LinkDifference } from './link.ts';
export { Machine } from './interpret.ts';
export { snapshot, restore, stateHash, encodeState, decodeState, diffStates, type Difference } from './state.ts';
export { Session, replay, type HostInfo, type InputEvent, type VideoFrame, type AudioSamples, type RunOutput, type SessionSnapshot } from './host.ts';
export { sha256 } from './sha256.ts';
export type * from './ir.ts';
