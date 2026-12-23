// The NES on the fast tiers (compiled, closure and WebAssembly) against the reference interpreter, in lockstep, on the
// test programs of test/nes-programs.ts: states, every signal, frames and samples are compared every few thousand dots,
// with the controllers changing during the run.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import type { InputEvent } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import type { Tier } from '../src/index.ts';
import { design } from './load.ts';
import { nrom, picture, REGISTERS } from './nes-programs.ts';

const NES = design('nes', 'machines/mos6502', 'machines/ay38910', 'machines/nes');
const FRAME_TICKS = 341 * 262;

function agree(tier: Tier, cartridge: Uint8Array, frames: number, pads: [number, bigint][]): void {
  const log: InputEvent[] = [
    { tick: 0, kind: 'load', name: 'cartridge', bytes: cartridge },
    ...pads.map(([tick, value]): InputEvent => ({ tick, kind: 'input', name: 'pad1', value })),
  ];
  const r = lockstep(NES, tier, log, frames * FRAME_TICKS, { every: 5000 });
  if (r) assert.fail(describe(r));
}

for (const [name, tier] of [['compiled', compiled], ['closure', closures], ['wasm', wasm]] as const) {
  test(`the NES on the ${name} tier agrees with the reference interpreter on the picture program, with the controller in use`, () => {
    agree(tier, nrom(picture(11, 5)), 7, [[2 * FRAME_TICKS + 1000, 0b1001_0001n], [4 * FRAME_TICKS + 77, 0b0110_0010n], [6 * FRAME_TICKS, 0n]]);
  });

  test(`the NES on the ${name} tier agrees with the reference interpreter on the register program`, () => {
    agree(tier, nrom(REGISTERS), 5, []);
  });
}
