// Checks of what machines/pc-engine does and ares's PC Engine does not: the forms in which it takes a HuCard's file. And
// that its sound comes out: the bass note of UGM's test card, the strongest frequency below the melody's.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session, sha256 } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { testCard } from '../checks/pc-engine-ares.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('pc_engine', 'pc-engine');
const FRAME = 262 * 1365;
const CLOCK = 236250000 / 11;

test('a HuCard\'s file with a copier\'s header, or with the bits of each byte in the opposite order, runs as the ROM itself does', () => {
  const rom = testCard();
  const reversed = rom.map((b) => Array.from({ length: 8 }, (_, k) => ((b >> k) & 1) << (7 - k)).reduce((m, v) => m | v, 0));
  const headed = (file: Uint8Array): Uint8Array => { const out = new Uint8Array(512 + file.length); out.set(file, 512); return out; };
  const picture = (file: Uint8Array): string => {
    const s = new Session(design, wasm);
    s.load('hucard', file);
    return sha256(s.run(4 * FRAME).frames.at(-1)!.rgba);
  };
  const want = picture(rom);
  assert.notEqual(picture(new Uint8Array(rom.length)), want, 'the test card draws a picture');
  assert.equal(picture(reversed), want, 'reversed');
  assert.equal(picture(headed(rom)), want, 'with a header');
  assert.equal(picture(headed(reversed)), want, 'reversed, with a header');
});

test('the test card\'s bass note comes out of the PC Engine\'s speakers at its pitch', () => {
  const s = new Session(design, wasm);
  s.load('hucard', testCard());
  s.run(3 * FRAME);
  const out = s.run(60 * FRAME).audio[0]; // within the 64 frames of the first bass note, about a second
  for (const side of out.channels) {
    // How much of the frequency `hz` the sound holds.
    const strength = (hz: number): number => {
      const step = (2 * Math.PI * hz * 384) / CLOCK;
      return Math.hypot(side.reduce((m, v, k) => m + v * Math.cos(step * k), 0), side.reduce((m, v, k) => m + v * Math.sin(step * k), 0));
    };
    const heard = Array.from({ length: 101 }, (_, k) => [strength(100 + k), 100 + k]).sort(([a], [b]) => b - a)[0][1];
    assert.equal(heard, 131);
  }
});
