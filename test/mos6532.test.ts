// Checks of the 6532 (machines/mos6532) against what its data sheet says, driving its pins from here. They check this
// description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('mos6532', 'mos6532');

function riot() {
  const s = new Session(design);
  s.setInput('clock_enable', 1n);
  const m = s.machine;
  const idle = (): void => { s.setInput('cs', 0n); s.run(1); };
  const access = (rs: number, addr: number, rw: number, din = 0): number => {
    s.setInput('cs', 1n);
    s.setInput('rs', BigInt(rs));
    s.setInput('rw', BigInt(rw));
    s.setInput('addr', BigInt(addr));
    s.setInput('din', BigInt(din));
    m.settle();
    const v = Number(m.signal('dout'));
    s.run(1);
    s.setInput('cs', 0n);
    return v;
  };
  return { s, m, idle, write: (rs: number, addr: number, v: number) => access(rs, addr, 0, v), read: (rs: number, addr: number) => access(rs, addr, 1) };
}

test('the 6532 keeps 128 bytes of RAM, and port B reads its data register on its output bits and its pins on the others', () => {
  const r = riot();
  r.write(1, 0x05, 0xA7);
  r.write(1, 0x7F, 0x3C);
  assert.equal(r.read(1, 0x05), 0xA7);
  assert.equal(r.read(1, 0x7F), 0x3C);
  r.write(0, 0x03, 0xF0); // DDRB: the upper half outputs
  r.write(0, 0x02, 0x5A);
  r.s.setInput('pb_in', 0x0Fn);
  assert.equal(r.read(0, 0x02), 0x5F);
  r.s.setInput('pa_in', 0x81n);
  r.write(0, 0x01, 0xFF);
  r.write(0, 0x00, 0x00);
  assert.equal(r.read(0, 0x00), 0x81, 'port A reads its pins');
});

test('the 6532 timer counts every 64 cycles after a first count, then every cycle past 0 with its flag set, until read', () => {
  const r = riot();
  r.write(0, 0x16, 3); // TIM64T = 3
  assert.equal(r.read(0, 0x04), 2, 'counted once right after the write');
  for (let i = 0; i < 62; i++) r.idle();
  assert.equal(r.read(0, 0x04), 2);
  assert.equal(r.read(0, 0x04), 1);
  for (let i = 0; i < 126; i++) r.idle();
  assert.equal(r.read(0, 0x05) & 0x80, 0, 'no flag before it passes 0');
  assert.equal(r.read(0, 0x05) & 0x80, 0x80, 'the flag is set as it passes 0');
  assert.equal(r.read(0, 0x05) & 0x80, 0x80, 'reading the flags does not clear the timer flag');
  const t1 = r.read(0, 0x04);
  assert.ok(t1 >= 0xFC, 'past 0 it counts down from FFh');
  assert.equal(r.read(0, 0x05) & 0x80, 0, 'reading the timer cleared its flag');
  const t2 = r.read(0, 0x04);
  assert.equal(r.read(0, 0x04), t2, 'and it counts at its interval again');
});
