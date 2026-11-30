// Checks of the 8237A (machines/i8237) against what its data sheet says, driving its pins from here. They check this
// description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('i8237', 'i8237');

function dma() {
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
    s.setInput('rd', 1n);
    const v = out('dout');
    s.run(1);
    s.setInput('rd', 0n);
    s.run(1);
    return v;
  };
  return { s, out, write, read };
}

test('the 8237A moves one byte per request in single mode, steps the address, and masks the channel at the terminal count', () => {
  const d = dma();
  d.write(13, 0); // master clear
  d.write(11, 0x46); // channel 2: single mode, write to memory (as the PC BIOS reads the floppy)
  d.write(12, 0);
  d.write(4, 0x00);
  d.write(4, 0x10); // address 1000h
  d.write(5, 0x03);
  d.write(5, 0x00); // count 3: four bytes
  d.write(10, 0x02); // unmask channel 2
  assert.equal(d.out('hrq'), 0);
  d.s.setInput('dreq', 4n);
  assert.equal(d.out('hrq'), 1);
  d.s.setInput('hlda', 1n);
  const seen: string[] = [];
  for (let t = 0; t < 40; t++) {
    d.s.run(1);
    if (d.out('memw') === 1 && d.out('ior') === 1) seen.push(`${d.out('addr').toString(16)}:${d.out('dack')}`);
    if (d.out('tc') === 1) seen.push('tc');
  }
  assert.deepEqual([...new Set(seen)], ['1000:4', '1001:4', '1002:4', '1003:4', 'tc']);
  assert.equal(d.out('hrq'), 0, 'masked after the terminal count');
  assert.equal(d.read(8) & 0x0F, 0x04, 'the status shows channel 2\'s terminal count');
  assert.equal(d.read(8) & 0x0F, 0x00, 'and reading it cleared it');
});

test('the 8237A autoinitializes a channel at the terminal count, as the PC\'s refresh channel', () => {
  const d = dma();
  d.write(13, 0);
  d.write(11, 0x58); // channel 0: single mode, read from memory, autoinitialize
  d.write(0, 0xFE);
  d.write(0, 0xFF); // address FFFEh
  d.write(1, 0x01);
  d.write(1, 0x00); // count 1: two transfers
  d.write(10, 0x00);
  d.s.setInput('hlda', 1n);
  for (let k = 0; k < 3; k++) {
    d.s.setInput('dreq', 1n);
    d.s.run(1);
    d.s.setInput('dreq', 0n);
    d.s.run(6);
  }
  // Two transfers reached the terminal count and reloaded; the third left the address at FFFFh.
  d.write(12, 0);
  assert.equal(d.read(0) | (d.read(0) << 8), 0xFFFF);
  assert.equal(d.out('hrq'), 0);
});
