// Checks of the 8259A (machines/i8259) against what its data sheet says, driving its pins from here. They check this
// description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('i8259', 'i8259');

function chip() {
  const s = new Session(design);
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  const out = (name: string): number => {
    m.settle();
    return Number(m.signal(name));
  };
  const write = (a0: number, x: number): void => {
    s.setInput('a0', BigInt(a0));
    s.setInput('din', BigInt(x));
    s.setInput('wr', 1n);
    s.run(2);
    s.setInput('wr', 0n);
    s.run(1);
  };
  const read = (a0: number): number => {
    s.setInput('a0', BigInt(a0));
    s.setInput('rd', 1n);
    const v = out('dout');
    s.setInput('rd', 0n);
    return v;
  };
  const ack = (): number => {
    for (let k = 0; k < 2; k++) {
      s.setInput('inta', 1n);
      s.run(2);
      if (k === 1) {
        const v = out('dout');
        s.setInput('inta', 0n);
        s.run(1);
        return v;
      }
      s.setInput('inta', 0n);
      s.run(1);
    }
    return -1;
  };
  const request = (lines: number): void => {
    s.setInput('ir', BigInt(lines));
    s.run(1);
  };
  return { s, out, write, read, ack, request };
}

test('the 8259A, set up as the IBM PC\'s BIOS sets it up, gives the vector of the highest request, nested by priority', () => {
  const c = chip();
  c.write(0, 0x13); // ICW1: edge-triggered, single, ICW4 needed
  c.write(1, 0x08); // ICW2: vectors 08h-0Fh
  c.write(1, 0x09); // ICW4: 8086 mode, buffered
  c.write(1, 0xFC); // OCW1: only lines 0 and 1 unmasked
  assert.equal(c.read(1), 0xFC);
  assert.equal(c.out('intr'), 0);
  c.request(0x04); // line 2 is masked
  assert.equal(c.out('intr'), 0);
  c.request(0x06); // line 1 rises
  assert.equal(c.out('intr'), 1);
  assert.equal(c.ack(), 0x09);
  assert.equal(c.out('intr'), 0, 'line 1 is in service');
  c.request(0x07); // line 0 rises: higher priority, so it nests
  assert.equal(c.out('intr'), 1);
  assert.equal(c.ack(), 0x08);
  c.write(0, 0x0B); // OCW3: read ISR
  assert.equal(c.read(0), 0x03);
  c.write(0, 0x20); // non-specific EOI: line 0
  assert.equal(c.read(0), 0x02);
  c.write(0, 0x61); // specific EOI of line 1
  assert.equal(c.read(0), 0x00);
  c.request(0x00);
  c.request(0x02); // a new rise of line 1
  c.write(0, 0x0A); // OCW3: read IRR
  assert.equal(c.read(0), 0x06, 'IRR holds line 1 and the masked line 2');
  assert.equal(c.out('intr'), 1);
});

test('the 8259A in level mode with automatic EOI requests while a line is high and keeps nothing in service', () => {
  const c = chip();
  c.write(0, 0x1B); // ICW1: level-triggered, single, ICW4 needed
  c.write(1, 0x70); // ICW2: vectors 70h-77h
  c.write(1, 0x03); // ICW4: 8086 mode, automatic EOI
  c.write(1, 0x00);
  c.request(0x80);
  assert.equal(c.ack(), 0x77);
  c.write(0, 0x0B);
  assert.equal(c.read(0), 0x00, 'nothing in service');
  assert.equal(c.out('intr'), 1, 'line 7 is still high');
  c.request(0x00);
  assert.equal(c.out('intr'), 0, 'a level request ends when its line falls');
});
