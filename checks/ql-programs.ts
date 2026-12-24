// UGM's own programs for the Sinclair QL, which take the place of its start-up ROM: programs of steps (m68k-steps.ts).

import { abs, Asm68k, imm } from './asm68k.ts';
import { type BasicStep, type Runner, stepsBytes, stepsCode } from './m68k-steps.ts';

export type Step = BasicStep;

export const SCENE = 0x30000;   // the number of the picture that is shown, a word; FFFF at the end
export const LOGGED = 0x30004;  // where the log ends
export const LOG = 0x31000;     // what was read, a word each
export const INTERRUPTS = 0x18021;
const STEPS = 0x1000;           // where the steps begin in the ROM

const RUNNER: Runner = {
  scene: SCENE,
  logged: LOGGED,
  log: LOG,
  steps: STEPS,
  begin: () => {},
  picture: (a, name) => { a.move('b', imm(8), abs(INTERRUPTS)).label(`${name}_on`).btst(3, abs(INTERRUPTS)).b('eq', `${name}_on`); },
};

export function rom(steps: readonly Step[]): Uint8Array {
  const a = new Asm68k(0);
  a.dcl(0x3f000, 'start');
  a.org(0x400);
  stepsCode(a, RUNNER);
  const code = a.bytes(), data = stepsBytes(RUNNER, steps);
  if (code.length > STEPS) throw new Error('the program is longer than its place');
  const out = new Uint8Array(0xc000);
  if (STEPS + data.length > out.length) throw new Error('the steps are longer than the ROM');
  out.set(code);
  out.set(data, STEPS);
  return out;
}
