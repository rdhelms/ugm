// Checks of what machines/neo-geo does and the comparison with ares's Neo Geo leaves out (checks/neo-geo-ares.ts): the arcade
// board's own fixed tiles and sound program and the latch that puts the cartridge's in their place, and the memory card's lock;
// and that its setups give a cartridge's file a memory that holds it.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { abs, d, imm, type Asm68k } from '../checks/asm68k.ts';
import { soundOf, startRom } from '../checks/neo-geo-ares.ts';
import { latchAt, LSPC, neoFile, PALETTES, program, RAM, shown, sized, swapped, WATCHDOG } from '../checks/neo-geo-cartridge.ts';
import { chooseRoot, parseSetups } from '../web/setup.ts';
import { machineDesign, root } from './load.ts';

const FRAME = 264 * 768;
const cartridge = (code: (a: Asm68k) => void, fixed: Uint8Array = new Uint8Array(0x20000), sound: Uint8Array = new Uint8Array(0x20000)): Uint8Array => neoFile({
  program: sized(program((a) => {
    a.label('start');
    code(a);
    a.label('hold').move('b', d(0), abs(WATCHDOG)).b('ra', 'hold');
    a.label('level1').label('level2').label('level3').rte();
  }), 0x80000),
  fixed, sound, sampleA: new Uint8Array(0x100), sprites: new Uint8Array(0x100),
});
const memory = (s: Session, path: string): Uint32Array => {
  const slot = s.machine.memSlot(path);
  const cells = new Uint32Array(s.design.mems[slot].size);
  s.machine.copyMemory(slot, cells);
  return cells;
};

test('the arcade board shows its own fixed tiles and runs its own sound program until the latch puts the cartridge\'s in their place', () => {
  const tiles = (colour: number): Uint8Array => new Uint8Array(0x20000).fill(colour * 0x11); // two pixels a byte
  // Each writes its number into the Z80's RAM again and again.
  const sound = (number: number): Uint8Array => sized(soundOf(` org 0\nagain: ld a,${number}\n ld (0xf800),a\n jr again\n`), 0x20000);
  const [red, green] = [0x4f00, 0x20f0];
  const game = (own: 0 | 1): Uint8Array => cartridge((a) => {
    a.move('w', imm(red), abs(PALETTES + 2)).move('w', imm(green), abs(PALETTES + 4));
    a.move('w', imm(1), abs(LSPC + 4)).move('w', imm(0x7000), abs(LSPC)).move('w', imm(0x4ff), d(1));
    a.label('tile').move('w', imm(1), abs(LSPC + 2)).db('f', 1, 'tile');
    a.move('b', d(0), abs(latchAt(5, own)));
  }, tiles(2), sound(2));
  const run = (own: 0 | 1, board: boolean): [number, number] => {
    const s = new Session(machineDesign('neogeo_mvs(MIB = 1)', 'neo-geo'), wasm);
    s.load('bios', swapped(startRom()));
    if (board) {
      s.load('board_tiles', tiles(1));
      s.load('sound_bios', sound(1));
    }
    s.load('cartridge', game(own));
    s.run(6 * FRAME);
    return [memory(s, 'board.video.picture')[112 * 320 + 160], memory(s, 'board.sound_ram')[0]];
  };
  assert.deepEqual(run(0, true), [shown(red), 1], 'the board\'s');
  assert.deepEqual(run(1, true), [shown(green), 2], 'the cartridge\'s');
  assert.equal(run(0, false)[1], 2, 'a board without a sound program of its own runs the cartridge\'s');
});

test('the memory card takes what is written only while it is unlocked, and keeps it for the next time', () => {
  const s = new Session(machineDesign('neogeo_aes(MIB = 1)', 'neo-geo'), wasm);
  s.load('bios', swapped(startRom()));
  s.load('cartridge', cartridge((a) => {
    // latch 4: the card's data; latch 2 at 0 and latch 3 at 1: unlocked.
    const card = 0x800000;
    a.move('w', abs(card + 6), d(3)).move('w', d(3), abs(RAM));
    a.move('b', d(0), abs(latchAt(4, 1))).move('w', abs(card + 6), d(3)).move('w', d(3), abs(RAM + 2));
    a.move('w', imm(0x11), abs(card));
    a.move('b', d(0), abs(latchAt(2, 0))).move('w', imm(0x22), abs(card + 2));
    a.move('b', d(0), abs(latchAt(3, 1))).move('w', imm(0x33), abs(card + 4));
    a.move('b', d(0), abs(latchAt(2, 1))).move('w', imm(0x44), abs(card + 8));
  }));
  const before = new Uint8Array(2048);
  before[3] = 0x5a;
  s.load('memory_card', before);
  s.run(4 * FRAME);
  assert.deepEqual([...memory(s, 'board.ram').subarray(0, 2)], [0xffff, 0xff5a], 'what is read before and after the latch gives the card\'s data');
  assert.deepEqual([...s.read('memory_card').subarray(0, 6)], [0, 0, 0x33, 0x5a, 0, 0]);
});

test('every setup that takes a cartridge opens the root with the least memory that holds its file, up to 128 MiB', () => {
  const file = join(root, 'machines', 'neo-geo', 'setups.json');
  const { setups } = parseSetups(JSON.parse(readFileSync(file, 'utf8')), file, () => new Uint8Array(1));
  const taking = setups.filter((s) => 'cartridge' in s.storages && s.storages.cartridge.given !== null);
  assert.deepEqual(taking.map((s) => s.roots), [['neogeo_aes'], ['neogeo_aes'], ['neogeo_mvs']]);
  const MIB = 2 ** 20;
  const sizes: [number, number | null][] = [[1, 16], [16 * MIB, 16], [16 * MIB + 1, 32], [33 * MIB, 64], [65 * MIB, 96], [97 * MIB, 128], [128 * MIB, 128], [128 * MIB + 1, null]];
  for (const s of taking) for (const [length, mib] of sizes) {
    const given = { length, sha256: '', head: new Uint8Array(0), blob: new Blob([]) };
    assert.equal(chooseRoot(s, 'game.neo', given), mib === null ? null : `${s.roots[0]}(MIB = ${mib})`, `${length} bytes`);
  }
});
