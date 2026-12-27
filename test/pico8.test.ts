// PICO-8 through the host boundary, with cartridges written here: the evidence of machines/pico8/claims.json covers what a program finds in
// memory, the picture and the samples, and has no test of the picture as it is sent out, of the speaker, of the mouse, of what is kept, or
// of what is said about a file or a program that cannot run.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session, type RunOutput } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { machineDesign } from './load.ts';

const FRAME = 36750;
const design = machineDesign('pico8', 'pico8');
const inserted = (file: string): Session => {
  const s = new Session(design, wasm);
  s.load('slot', new TextEncoder().encode(file));
  return s;
};
const cartridge = (program: string): Session => inserted(`pico-8 cartridge // http://www.pico-8.com\nversion 41\n__lua__\n${program}\n`);
const last = (out: RunOutput) => out.frames[out.frames.length - 1];
const pixel = (f: { width: number; rgba: Uint8Array }, x: number, y: number): number[] => [...f.rgba.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 3)];
const [BLACK, RED, WHITE] = [[0, 0, 0], [0xff, 0x00, 0x4d], [0xff, 0xf1, 0xe8]];

test('PICO-8: a cartridge draws where the mouse is, and hears its buttons', () => {
  const s = cartridge(`poke(0x5f2d, 1)
function _draw()
  cls()
  rectfill(stat(32), stat(33), stat(32) + 3, stat(33) + 3, 7)
  if (stat(34) == 2) pset(0, 0, 8)
  if (btn(4)) pset(1, 0, 8)
  if (btn(5)) pset(2, 0, 8)
  if (btn(1, 1)) pset(3, 0, 8)
end`);
  s.run(12 * FRAME);
  s.setInput('mouse_x', 40n);
  s.setInput('mouse_y', 50n);
  s.setInput('mouse_buttons', 2n);
  s.setInput('pad1', 0x10n);
  s.setInput('pad2', 0x02n);
  const picture = last(s.run(6 * FRAME));
  assert.deepEqual([picture.width, picture.height], [128, 128]);
  assert.deepEqual([pixel(picture, 39, 50), pixel(picture, 40, 50), pixel(picture, 43, 53), pixel(picture, 44, 53)], [BLACK, WHITE, WHITE, BLACK]);
  assert.deepEqual([0, 1, 2, 3].map((x) => pixel(picture, x, 0)), [RED, RED, BLACK, RED]);
});

test('PICO-8: a sound has the frequency of its note', () => {
  // Pitch 33 is the A of 440 Hz.
  const s = cartridge('for i = 0, 31 do poke2(0x3200 + i * 2, 33 | 5 << 9) end poke(0x3241, 32) sfx(0) function _draw() end');
  s.run(30 * FRAME);
  const level = s.run(30 * FRAME).audio.flatMap((sound) => [...sound.channels[0]]);
  const middle = (level.reduce((a, b) => Math.max(a, b)) + level.reduce((a, b) => Math.min(a, b))) / 2;
  const rises = level.filter((v, i) => i > 0 && v > middle && level[i - 1] <= middle).length;
  assert.ok(Math.abs(rises - 220) <= 1, `${rises} waves in half a second`);
});

test('PICO-8: what a program keeps with dset is there when the cartridge is started again', () => {
  const program = "cartdata('ugm_test') dset(3, dget(3) + 258.5) function _draw() end";
  const first = cartridge(program);
  first.run(12 * FRAME);
  const kept = first.read('persistent');
  assert.deepEqual([...kept.subarray(12, 16)], [0, 0x80, 2, 1]);
  const second = cartridge(program);
  second.load('persistent', kept);
  second.run(12 * FRAME);
  assert.deepEqual([...second.read('persistent').subarray(12, 16)], [0, 0, 5, 2]);
});

test('PICO-8: says why a file or a program does not run', () => {
  const shown = (s: Session): Buffer => Buffer.from(last(s.run(20 * FRAME)).rgba);
  const saying = (title: string, message: string): Buffer =>
    shown(cartridge(`color(14) print(${JSON.stringify(title)}) poke(0x5f36, 0x80) color(6) print(${JSON.stringify(message)}) function _draw() end`));
  const cases: [Session, string, string][] = [
    [inserted('This is not a cartridge.'), 'no cartridge', 'this file does not hold a game that this pico-8 can read'],
    [cartridge('x = = 1'), 'syntax error', "cartridge:1: unexpected symbol near '='"],
    [cartridge('camera(50, 50) clip(0, 0, 9, 9) x = y.z'), 'runtime error', "cartridge:1: attempt to index global 'y' (a nil value)"],
  ];
  for (const [s, title, message] of cases) assert.ok(shown(s).equals(saying(title, message)), title);
});
