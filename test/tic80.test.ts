// TIC-80 through the host boundary, with cartridges written here: the evidence of machines/tic80/claims.json covers what a
// program finds in memory and the picture, and has no test of the speakers, of what is kept, of the keys that are also
// gamepad buttons, or of what is said about a cartridge that cannot run.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session, type RunOutput } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { COLOURS } from '../checks/tic80-cards.ts';
import { machineDesign } from './load.ts';

const FRAME = 131072;
const design = machineDesign('tic80', 'tic80');
const cartridge = (text: string): Session => {
  const s = new Session(design, wasm);
  s.load('slot', new TextEncoder().encode(text + COLOURS));
  return s;
};
const last = (out: RunOutput) => out.frames[out.frames.length - 1];
const pixel = (f: { width: number; rgba: Uint8Array }, x: number, y: number): number[] => [...f.rgba.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 3)];
const [BLACK, RED, WHITE] = [[0x1a, 0x1c, 0x2c], [0xb1, 0x3e, 0x53], [0xf4, 0xf4, 0xf4]];

test('TIC-80: a cartridge draws, with its border, where the mouse is, and hears keys that are also buttons', () => {
  const s = cartridge(`-- script: lua
function TIC()
  cls(0)
  poke(0x3FF8, 2)
  local x, y, left, middle, right = mouse()
  rect(x, y, 4, 4, 12)
  if right and not middle and not left then pix(0, 0, 2) end
  if btn(4) then pix(1, 0, 2) end
  if btn(2) then pix(2, 0, 2) end
  if key(26) then pix(3, 0, 2) end
  if btn(8 + 7) then pix(4, 0, 2) end
end`);
  s.run(3 * FRAME);
  s.setInput('mouse_x', 48n);
  s.setInput('mouse_y', 54n);
  s.setInput('mouse_buttons', 2n);
  s.setInput('pad2', 0x80n);
  s.setInput('keys', (1n << 25n) | (1n << 59n)); // Z and the arrow to the left
  const picture = last(s.run(4 * FRAME));
  assert.deepEqual([picture.width, picture.height], [256, 144]);
  assert.deepEqual([pixel(picture, 7, 50), pixel(picture, 100, 3), pixel(picture, 47, 54), pixel(picture, 48, 54), pixel(picture, 51, 57), pixel(picture, 52, 57)], [RED, RED, BLACK, WHITE, WHITE, BLACK]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((x) => pixel(picture, 8 + x, 4)), [RED, RED, RED, RED, RED, BLACK]);
});

test('TIC-80: a sound effect has the frequency that TIC-80 gives its note, and on each side the loudness that memory says', () => {
  const s = cartridge(`-- script: lua
for i = 0, 15 do poke(0xFFE4 + i, i < 8 and 0xFF or 0) end
sfx(0, 'A-4')
function TIC() poke(0x14000, 0x5F) end`);
  s.run(6 * FRAME);
  const out = s.run(30 * FRAME);
  const [left, right] = [0, 1].map((c) => out.audio.flatMap((sound) => [...sound.channels[c]]));
  const swing = (v: number[]): number => v.reduce((a, b) => Math.max(a, b)) - v.reduce((a, b) => Math.min(a, b));
  const middle = left.reduce((a, b) => a + b) / left.length;
  const rises = left.filter((v, i) => i > 0 && v > middle && left[i - 1] <= middle).length;
  assert.ok(Math.abs(rises - 110) <= 1, `${rises} waves in half a second`);
  assert.ok(swing(left) > 0 && Math.abs(swing(left) / swing(right) - 3) < 0.1, `${swing(left)} and ${swing(right)}`);
});

test('TIC-80: what a program keeps with pmem is there when the cartridge is started again', () => {
  const program = '-- script: lua\npmem(3, pmem(3) + 258) function TIC() end';
  const first = cartridge(program);
  first.run(4 * FRAME);
  const kept = first.read('persistent');
  assert.deepEqual([...kept.subarray(12, 16)], [2, 1, 0, 0]);
  const second = cartridge(program);
  second.load('persistent', kept);
  second.run(4 * FRAME);
  assert.deepEqual([...second.read('persistent').subarray(12, 16)], [4, 2, 0, 0]);
});

test('TIC-80: says why a cartridge does not run', () => {
  const shown = (text: string): Buffer => Buffer.from(last(cartridge(text).run(8 * FRAME)).rgba);
  const saying = (...lines: string[]): Buffer =>
    shown(`-- script: lua\nfunction TIC() cls() for i, l in ipairs{${lines.map((l) => JSON.stringify(l)).join(',')}} do print(l, 3, i * 6 - 3, 12, true) end end`);
  const cases: string[][] = [
    ['-- script: lua\nx = 1', "'function TIC()...' isn't found :("],
    ['-- script: lua\nfunction TIC() x = = 1 end', '[string "-- script: lua..."]:2: unexpec', "ted symbol near '='"],
    ['// script: js\nfunction TIC() {}', 'This cartridge is written in js.', 'This TIC-80 runs only cartridges that', 'are written in Lua.'],
  ];
  for (const [text, ...lines] of cases) assert.ok(shown(text).equals(saying(...lines)), lines[0]);
  assert.ok(!shown('-- script: lua\nfunction TIC() x = y.z end').equals(shown('-- script: lua\nfunction TIC() end')));
});
