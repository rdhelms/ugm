// WASM-4 through the host boundary, with a cartridge written here: the evidence of machines/wasm4/claims.json covers
// what a program finds in memory, and has no test of the picture's colours, the speakers, the saved disk, or the third
// and fourth gamepads.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { IMPORTS } from '../checks/wasm4-cards.ts';
import { assemble } from '../checks/wast.ts';
import { machineDesign } from './load.ts';

const FRAME = 16384;
const design = machineDesign('wasm4', 'wasm4');

// In each frame: at first the first colour is set to red; a square of the fourth colour is drawn where the mouse is;
// the third and fourth gamepads, as a number of 16 bits, are written to the disk; and a tone is played.
const CARTRIDGE = `(module ${IMPORTS}
  (func (export "start") (i32.store (i32.const 4) (i32.const 0xFF0000)))
  (func (export "update")
    (i32.store16 (i32.const 0x14) (i32.const 0x4))
    (call $rect (i32.load16_s (i32.const 0x1A)) (i32.load16_s (i32.const 0x1C)) (i32.const 8) (i32.const 8))
    (drop (call $diskw (i32.const 0x18) (i32.const 2)))
    (call $tone (i32.const 440) (i32.const 10) (i32.const 100) (i32.const 0))))`;

async function session(): Promise<Session> {
  const s = new Session(design, wasm);
  s.load('cartridge', await assemble('cartridge', CARTRIDGE));
  return s;
}

test('WASM-4: a cartridge sets the colours, follows the mouse, sounds, and saves to the disk', async () => {
  const s = await session();
  const pixel = (f: { width: number; rgba: Uint8Array }, x: number, y: number) => [...f.rgba.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 3)];
  s.run(3 * FRAME);
  s.setInput('mouse_x', 40n);
  s.setInput('mouse_y', 50n);
  s.setInput('pad3', 0x12n);
  s.setInput('pad4', 0x81n);
  const out = s.run(4 * FRAME);
  const picture = out.frames[out.frames.length - 1];
  assert.deepEqual([picture.width, picture.height], [160, 160]);
  assert.deepEqual([pixel(picture, 39, 50), pixel(picture, 40, 50), pixel(picture, 47, 57), pixel(picture, 48, 57)], [[255, 0, 0], [0x07, 0x18, 0x21], [0x07, 0x18, 0x21], [255, 0, 0]]);
  assert.ok(out.audio.some((sound) => sound.channels.some((c) => c.some((v) => v !== 0))));
  assert.deepEqual([...s.read('disk').subarray(0, 4)], [2, 0, 0x12, 0x81]);
});

test('WASM-4: a file that is no WebAssembly program, and one that asks for a function that WASM-4 does not have, stop the console', async () => {
  const stopped = (bytes: Uint8Array): bigint => {
    const s = new Session(design, wasm);
    s.load('cartridge', bytes);
    s.run(4 * FRAME);
    return s.machine.reg('doing');
  };
  assert.equal(stopped(Uint8Array.from({ length: 100 }, (_, i) => i)), 10n);
  assert.equal(stopped(await assemble('other', '(module (import "env" "fly" (func $fly)) (func (export "update") (call $fly)))')), 10n);
});
