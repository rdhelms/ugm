// UGM's own programs for the Sharp X68000, which take the place of its start-up ROM: programs of steps (m68k-steps.ts), whose
// steps are in the characters' ROM (F00000).

import { abs, Asm68k } from './asm68k.ts';
import { type BasicStep, type Runner, stepsBytes, stepsCode } from './m68k-steps.ts';

export type Step = BasicStep;

export const SCENE = 0x1000;   // the number of the picture that is shown, a word; FFFF at the end
export const LOG = 0x10000;    // what was read, a word each
export const LOGGED = 0x1004;  // where the log ends
const GPIP = 0xe88001;

const RUNNER: Runner = {
  scene: SCENE,
  logged: LOGGED,
  log: LOG,
  steps: 0xf00000,
  begin: () => {},
  picture: (a, name) => { a.label(`${name}_on`).btst(4, abs(GPIP)).b('eq', `${name}_on`).label(`${name}_off`).btst(4, abs(GPIP)).b('ne', `${name}_off`); },
};

export function startUpRom(): Uint8Array {
  const a = new Asm68k(0xff0000);
  a.dcl(0x8000, 'start');
  a.org(0xff0400);
  stepsCode(a, RUNNER);
  const rom = new Uint8Array(0x20000);
  rom.set(a.bytes(), 0x10000);
  return rom;
}

export function program(steps: readonly Step[]): Uint8Array {
  const rom = new Uint8Array(0xc0000), bytes = stepsBytes(RUNNER, steps);
  if (bytes.length > rom.length) throw new Error('the program is longer than the characters\' ROM');
  rom.set(bytes);
  return rom;
}
