// Checks of the CGA (machines/cga) against what IBM's Technical Reference says, driving its pins from here. They
// check this description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('cga', 'cga');

function card() {
  const s = new Session(design);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  const out = (name: string): number => {
    m.settle();
    return Number(m.signal(name));
  };
  const port = (a: number, x: number): void => {
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(x));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  const poke = (at: number, x: number): void => {
    s.setInput('vaddr', BigInt(at));
    s.setInput('vdin', BigInt(x));
    s.setInput('vwr', 1n);
    s.run(1);
    s.setInput('vwr', 0n);
  };
  const pixel = (x: number, y: number): number => Number(m.memValue(m.memSlot('screen'), y * 640 + x));
  return { s, out, port, poke, pixel };
}

const FRAME = 304 * 262;

test('the CGA shows 80-column text in the attribute\'s colours, from the start address', () => {
  const c = card();
  c.port(8, 0x09); // 80 columns, video on
  c.poke(0, 0x41); // 'A'
  c.poke(1, 0x1E); // yellow on blue
  c.s.run(FRAME);
  const row = (y: number) => Array.from({ length: 8 }, (_, x) => (c.pixel(x, y) === 0xFFFF55 ? 1 : c.pixel(x, y) === 0x0000AA ? 0 : 9)).join('');
  assert.doesNotMatch(row(0) + row(3), /9/, 'every dot is the foreground or the background');
  assert.match(row(3), /1/, 'the glyph has ink');
  assert.equal(c.pixel(8, 0), 0x000000, 'the next cell is black on black');
  // The start address moves the screen by one character.
  c.port(4, 13);
  c.port(5, 1);
  c.s.run(FRAME);
  assert.equal(c.pixel(0, 3), 0x000000, 'the character is no longer at the top left');
});

test('the CGA shows 320 x 200 in palette 1 at high intensity, two dots a pixel, and its status shows the beam', () => {
  const c = card();
  c.port(8, 0x0A); // graphics, video on
  c.port(9, 0x31); // palette 1, intensity, background blue
  c.poke(0, 0b00011011); // pixels 0, 1, 2, 3
  c.s.run(FRAME);
  assert.deepEqual([0, 2, 4, 6].map((x) => c.pixel(x, 0)), [0x0000AA, 0x55FFFF, 0xFF55FF, 0xFFFFFF]);
  assert.equal(c.pixel(1, 0), 0x0000AA);
  c.port(10, 0);
  // Somewhere in a frame the beam is in vertical retrace, and somewhere it is in the picture.
  const seen = new Set<number>();
  for (let t = 0; t < FRAME; t += 97) {
    c.s.run(97);
    seen.add(c.out('dout') & 0x09);
  }
  assert.ok(seen.has(0x00) && seen.has(0x09) && seen.has(0x01));
});
