// The Varvara computer's events and screen through the host boundary, with a program written here (uxn-programs.ts):
// the evidence of machines/uxn/claims.json covers the processor, system, console and files, and has no test of these.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { machineDesign } from './load.ts';
import { paintProgram } from './uxn-programs.ts';

const FRAME = 65536;
const design = machineDesign('varvara_computer', 'uxn');

function session(): Session {
  const s = new Session(design, compiled);
  s.load('rom', paintProgram());
  return s;
}

// The colour of a pixel of a frame, as 0xRRGGBB.
const pixel = (f: { width: number; rgba: Uint8Array }, x: number, y: number) => {
  const i = (y * f.width + x) * 4;
  return (f.rgba[i] << 16) | (f.rgba[i + 1] << 8) | f.rgba[i + 2];
};
const lastFrame = (s: Session, frames: number) => {
  const out = s.run(frames * FRAME);
  return out.frames[out.frames.length - 1];
};

test('varvara: the screen is the size the program sets, and the mouse draws where its button is held', () => {
  const s = session();
  const first = lastFrame(s, 4);
  assert.deepEqual([first.width, first.height, pixel(first, 10, 20)], [64, 48, 0x000000]);
  s.setInput('mouse_x', 10n);
  s.setInput('mouse_y', 20n);
  assert.equal(pixel(lastFrame(s, 1), 10, 20), 0x000000); // moved, with no button held
  s.setInput('mouse_buttons', 1n);
  s.run(FRAME);
  s.setInput('mouse_x', 11n);
  const f = lastFrame(s, 1);
  assert.deepEqual([pixel(f, 10, 20), pixel(f, 11, 20), pixel(f, 12, 20)], [0x00ff00, 0x00ff00, 0x000000]);
});

test('varvara: each key pressed is one event with its character, and buttons are events with no key', () => {
  const s = session();
  s.run(4 * FRAME);
  const bit = (c: string) => 1n << BigInt(' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~'.indexOf(c));
  s.setInput('keys', bit('a'));
  assert.equal(pixel(lastFrame(s, 1), 5, 5), 0xff0000);
  s.setInput('keys', bit('a') | bit('c')); // "a" is still held: only "c" is a new key
  assert.equal(pixel(lastFrame(s, 1), 5, 5), 0x0000ff);
  s.setInput('keys', 0n);
  assert.equal(pixel(lastFrame(s, 1), 5, 5), 0x0000ff); // releasing a key is no event
  s.setInput('keys', bit('a'));
  assert.equal(pixel(lastFrame(s, 1), 5, 5), 0xff0000); // and a key released is a new key when pressed again
  s.setInput('buttons', 0x01n);
  assert.equal(pixel(lastFrame(s, 1), 5, 5), 0x000000);
  assert.equal(s.machine.memValue(s.machine.memSlot('v.dev'), 0x82), 0x01n);
});
