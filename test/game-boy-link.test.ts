// The Game Boy's link port (machines/dmg, game_boy's link ports; dmg_link and cgb_link): programs of this project's own
// on two Game Boys joined by the cable swap a byte, one clocking the transfer and the other taking its clock; one Game
// Boy with no cable receives 1s with its own clock and waits with the other's.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/host.ts';
import { compiled } from '../src/compile.ts';
import { machineDesign } from './load.ts';

const FRAME = 70224;

// A 32 KiB ROM-only cartridge that, from 0x100, writes `data` to SB and `control` to SC, waits until SC's bit 7 is 0,
// and then holds SB in B and IF in C (register pair BC): di; ld a, data; ldh (SB), a; ld a, control; ldh (SC), a; wait: ldh a, (SC);
// bit 7, a; jr nz, wait; ldh a, (SB); ld b, a; ldh a, (IF); ld c, a; jr $. With `color`, its header (0x143 = 0x80)
// chooses the Game Boy Color's colour mode.
function transfer(data: number, control: number, color = false): Uint8Array {
  const rom = new Uint8Array(0x8000);
  rom.set([0xf3, 0x3e, data, 0xe0, 0x01, 0x3e, control, 0xe0, 0x02, 0xf0, 0x02, 0xcb, 0x7f, 0x20, 0xfa, 0xf0, 0x01, 0x47, 0xf0, 0x0f, 0x4f, 0x18, 0xfe], 0x100);
  if (color) rom[0x143] = 0x80;
  return rom;
}

const INTERNAL = 0x81; // SC: start, with the internal clock
const EXTERNAL = 0x80; // SC: start, with the external clock
const WAIT_PC = 0x109; // the program's wait loop, from its first instruction

for (const [root, dir, color] of [['dmg_link', 'dmg', false], ['cgb_link', 'cgb', true]] as const) {
  test(`${root}: the Game Boy that clocks a transfer and the one that takes its clock swap their bytes, and both request the serial interrupt`, () => {
    for (const [first, second] of [[INTERNAL, EXTERNAL], [EXTERNAL, INTERNAL]]) {
      const s = new Session(machineDesign(root, dir), compiled);
      s.load('cartridge_1', transfer(0x5a, first, color));
      s.load('cartridge_2', transfer(0xa5, second, color));
      s.run(10 * FRAME);
      const reg = (r: string) => Number(s.machine.reg(r));
      assert.equal(reg('one.cpu.bc') >> 8, 0xa5, 'the first receives the second\'s byte');
      assert.equal(reg('two.cpu.bc') >> 8, 0x5a, 'the second receives the first\'s byte');
      assert.equal(reg('one.cpu.bc') & 0x08, 0x08, 'the first requests the serial interrupt');
      assert.equal(reg('two.cpu.bc') & 0x08, 0x08, 'the second requests the serial interrupt');
    }
  });
}

for (const [root, dir, color] of [['dmg', 'dmg', false], ['cgb', 'cgb', true]] as const) {
  test(`${root}: with no cable, a transfer with the internal clock receives 1s, and one with the external clock waits`, () => {
    const own = new Session(machineDesign(root, dir), compiled);
    own.load('cartridge', transfer(0x5a, INTERNAL, color));
    own.run(10 * FRAME);
    assert.equal(Number(own.machine.reg('board.cpu.bc')) >> 8, 0xff);
    const other = new Session(machineDesign(root, dir), compiled);
    other.load('cartridge', transfer(0x5a, EXTERNAL, color));
    other.run(10 * FRAME);
    assert.ok(Number(other.machine.reg('board.cpu.pc')) - WAIT_PC < 6, 'the program still waits for the transfer');
    assert.equal(Number(other.machine.reg('board.serial_data')), 0x5a);
  });
}
