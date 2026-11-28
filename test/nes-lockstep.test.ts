// The NES on the compiled tier against the reference interpreter, in lockstep, on the test programs of
// test/nes-programs.ts: states, every signal, frames and samples are compared every few thousand dots, with the
// controllers changing during the run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InputEvent } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { design } from './load.ts';
import { nrom, picture, REGISTERS } from './nes-programs.ts';

const NES = design('nes', 'machines/mos6502', 'machines/nes');
const FRAME_TICKS = 341 * 262;

function agree(cartridge: Uint8Array, frames: number, pads: [number, bigint][]): void {
  const log: InputEvent[] = [
    { tick: 0, kind: 'load', name: 'cartridge', bytes: cartridge },
    ...pads.map(([tick, value]): InputEvent => ({ tick, kind: 'input', name: 'pad1', value })),
  ];
  const r = lockstep(NES, compiled, log, frames * FRAME_TICKS, { every: 5000 });
  if (r) assert.fail(describe(r));
}

test('the NES agrees with the reference interpreter on the picture program, with the controller in use', () => {
  agree(nrom(picture(11, 5)), 7, [[2 * FRAME_TICKS + 1000, 0b1001_0001n], [4 * FRAME_TICKS + 77, 0b0110_0010n], [6 * FRAME_TICKS, 0n]]);
});

test('the NES agrees with the reference interpreter on the register program', () => {
  agree(nrom(REGISTERS), 5, []);
});
