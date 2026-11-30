// Checks of the 8255 (machines/i8255) against what its data sheet says, driving its pins from here. They check this
// description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('i8255', 'i8255');

function ppi() {
  const s = new Session(design);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  const out = (name: string): number => {
    m.settle();
    return Number(m.signal(name));
  };
  const write = (a: number, x: number): void => {
    s.setInput('a', BigInt(a));
    s.setInput('din', BigInt(x));
    s.setInput('wr', 1n);
    s.run(1);
    s.setInput('wr', 0n);
    s.run(1);
  };
  const read = (a: number): number => {
    s.setInput('a', BigInt(a));
    return out('dout');
  };
  return { s, write, read, out };
}

test('the 8255 set up as the IBM PC\'s BIOS sets it reads port A and C from their pins and drives port B', () => {
  const p = ppi();
  p.write(3, 0x99); // A input, C input, B output, all mode 0
  p.s.setInput('pa_in', 0x1Cn);
  p.s.setInput('pc_in', 0xA5n);
  assert.equal(p.read(0), 0x1C);
  assert.equal(p.read(2), 0xA5);
  p.write(1, 0x4B);
  assert.equal(p.out('pb'), 0x4B);
  assert.equal(p.read(1), 0x4B, 'an output port reads as its latch');
  assert.equal(p.out('mode'), 0x99);
});

test('a mode word clears the latches, and bit set and reset changes one bit of port C', () => {
  const p = ppi();
  p.write(3, 0x80); // every port an output
  p.write(2, 0xF0);
  p.write(3, 0x80);
  assert.equal(p.out('pc'), 0x00, 'the mode word cleared the latch');
  p.write(3, 0x03); // set PC1
  p.write(3, 0x0F); // set PC7
  p.write(3, 0x0E); // clear PC7
  p.write(3, 0x09); // set PC4
  assert.equal(p.out('pc'), 0x12);
  assert.equal(p.read(2), 0x12);
  p.write(3, 0x88); // C upper input, the rest output
  p.write(2, 0x0F);
  p.s.setInput('pc_in', 0xA0n);
  assert.equal(p.read(2), 0xAF, 'the upper half from the pins, the lower from the latch');
});
