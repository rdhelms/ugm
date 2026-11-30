// Checks of the 8253 (machines/i8253) against what its data sheet says, driving its pins from here. They check this
// description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('i8253', 'i8253');

function timer() {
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
  // n rising edges of the clock of counter i, with its gate high; the output after each.
  const clocks = (i: number, n: number): number[] => {
    s.setInput('gate', 7n);
    const seen: number[] = [];
    for (let k = 0; k < n; k++) {
      s.setInput('clk', BigInt(1 << i));
      s.run(1);
      s.setInput('clk', 0n);
      seen.push((out('outs') >> i) & 1);
    }
    return seen;
  };
  return { write, read, clocks, out };
}

test('the 8253 in mode 3 gives a square wave of the period written; a count of 0 is 65536, as the PC BIOS sets it', () => {
  const t = timer();
  t.write(3, 0x36); // counter 0, low then high, mode 3
  t.write(0, 0x00);
  t.write(0, 0x00);
  const wave = t.clocks(0, 1 + 65536 * 2);
  // One edge loads the count; then 32768 edges high, 32768 low, and again.
  assert.equal(wave.slice(1, 32768).every((v) => v === 1), true);
  assert.equal(wave[32768], 0, 'low after half the period');
  assert.equal(wave.slice(32768, 65536).every((v) => v === 0), true);
  assert.equal(wave[65536], 1, 'high again after the whole period');
});

test('the 8253 in mode 3 with an odd count is high for (N + 1) / 2 clocks and low for (N - 1) / 2', () => {
  const t = timer();
  t.write(3, 0xB6); // counter 2, low then high, mode 3
  t.write(2, 5);
  t.write(2, 0);
  assert.deepEqual(t.clocks(2, 1 + 10), [1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1]);
});

test('the 8253 in mode 2 goes low for one clock in each period; in mode 0 it goes high at the terminal count and stays', () => {
  const t = timer();
  t.write(3, 0x54); // counter 1, low byte only, mode 2
  t.write(1, 4);
  assert.deepEqual(t.clocks(1, 1 + 8), [1, 1, 1, 0, 1, 1, 1, 0, 1]);
  t.write(3, 0x10); // counter 0, low byte only, mode 0
  assert.equal(t.out('outs') & 1, 0, 'low once the control word is written');
  t.write(0, 3);
  assert.deepEqual(t.clocks(0, 1 + 5), [0, 0, 0, 1, 1, 1]);
});

test('the 8253 latches a counter\'s value, which reads low byte then high byte while the count goes on', () => {
  const t = timer();
  t.write(3, 0x34); // counter 0, low then high, mode 2
  t.write(0, 0x34);
  t.write(0, 0x12); // 1234h
  t.clocks(0, 1 + 4); // load, then 4 counts: 1230h
  t.write(3, 0x00); // latch counter 0
  t.clocks(0, 3);
  assert.equal(t.read(0), 0x30);
  assert.equal(t.read(0), 0x12);
});
