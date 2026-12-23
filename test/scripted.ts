// Runs and states that more than one test file starts a tier from: the scripted run of the square machine, and a random
// state of any Design.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { interpreter, Session, snapshot, type Design, type InputEvent, type Tier } from '../src/index.ts';
import { design, root } from './load.ts';
import { Random } from './random.ts';

export const FRAME = 3072; // ticks per frame of the square machine
export const square = () => design('square', 'machines/square');

// The scripted run of determinism.test.ts, as a log.
export const SCRIPT: InputEvent[] = [
  { tick: 0, kind: 'load', name: 'cartridge', bytes: readFileSync(join(root, 'machines/square/cartridge.bin')) },
  { tick: 0, kind: 'load', name: 'counter', bytes: new Uint8Array([0xfe, 0x00]) },
  { tick: 0, kind: 'input', name: 'buttons', value: 0b10010n },
  { tick: FRAME * 3 + 17, kind: 'input', name: 'buttons', value: 0b01001n },
  { tick: FRAME * 5 + 17, kind: 'input', name: 'buttons', value: 0n },
];
export const SCRIPT_TICKS = FRAME * 5 + 517;

export function scripted(tier: Tier): Session {
  const s = new Session(square(), tier);
  for (const e of SCRIPT) {
    s.run(e.tick - s.tick);
    if (e.kind === 'input') s.setInput(e.name, e.value);
    else s.load(e.name, e.bytes);
  }
  s.run(SCRIPT_TICKS - s.tick);
  return s;
}

// The hash of the state that the scripted run ends in, on every tier and every host.
export const SCRIPTED_HASH = 'c72d826783117cefa39ccc0b03cfe6698741a37b843face437a85b207d08de30';

export const mos6502 = () => design('mos6502_bench', 'machines/mos6502');

// An encoded state of a Design in which every register, and every element of each memory up to the 65536th, holds
// a random value.
export function randomState(d: Design, seed: number): Uint8Array {
  const r = new Random(seed);
  const m = interpreter(d);
  d.regs.forEach((x, i) => m.setRegValue(i, r.value(x.width)));
  d.mems.forEach((x, i) => {
    for (let j = 0; j < Math.min(x.size, 65536); j++) m.setMemValue(i, j, r.bits(x.width));
  });
  return snapshot(m);
}
