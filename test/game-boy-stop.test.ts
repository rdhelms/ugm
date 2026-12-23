// STOP without a speed switch on the Game Boys (machines/dmg/dmg.ugm; Pan Docs, "Using the STOP Instruction"), with a
// program of this project's own.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { machineDesign } from './load.ts';

const FRAME = 70224;
const A = 1n << 4n; // of `buttons`
const RIGHT = 1n;

// A 32 KiB ROM-only cartridge that, from 0x100, selects P1's lines of A, B, Select and Start, enables the VBlank
// interrupt request alone, with IME = 0 and no request present, stops, and then counts in B the times it has continued:
// di; ld b, 0; ld a, 0x10; ldh (P1), a; ld a, 1; ldh (IE), a; xor a; ldh (IF), a; stop; inc b; jr $.
function stops(color: boolean): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set([0xf3, 0x06, 0x00, 0x3e, 0x10, 0xe0, 0x00, 0x3e, 0x01, 0xe0, 0xff, 0xaf, 0xe0, 0x0f, 0x10, 0x00, 0x04, 0x18, 0xfe], 0x100);
  if (color) rom[0x143] = 0x80;
  return rom;
}

for (const root of ['dmg', 'cgb']) {
  test(`${root}: STOP lasts until a button whose lines P1 selects is held, whatever interrupt is requested; with one held already, STOP halts`, () => {
    const start = () => {
      const s = new Session(machineDesign(root, root), compiled);
      s.load('cartridge', stops(root === 'cgb'));
      return s;
    };
    const continued = (s: Session) => Number(s.machine.reg('board.cpu.bc')) >> 8;
    const stopped = start();
    stopped.run(10 * FRAME);
    assert.equal(continued(stopped), 0);
    stopped.setInput('buttons', RIGHT);
    stopped.run(2 * FRAME);
    assert.equal(continued(stopped), 0, 'P1 does not select the line of Right');
    stopped.setInput('buttons', A);
    stopped.run(FRAME);
    assert.equal(continued(stopped), 1);

    const held = start();
    held.setInput('buttons', A);
    held.run(10 * FRAME);
    assert.equal(continued(held), 1, 'the VBlank request ends the halt');
  });
}
