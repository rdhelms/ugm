// Checks of the NS16450 UART (machines/ns16450) against National Semiconductor's data sheet "INS8250A/NS16450/NS16C450
// Universal Asynchronous Receiver/Transmitter", and of the Microsoft serial mouse (machines/serialmouse) against its
// protocol as CuteMouse 1.9's PROTOCOL.TXT gives it, driving their pins from here. They check these descriptions' own
// behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session } from '../src/index.ts';
import { machineDesign } from './load.ts';

const LSR = 5;

function uart() {
  const s = new Session(machineDesign('ns16450', 'ns16450'));
  const m = s.machine;
  const out = (name: string): number => {
    m.settle();
    return Number(m.signal(name));
  };
  const set = (name: string, v: number) => s.setInput(name, BigInt(v));
  const write = (a: number, x: number): void => {
    set('a', a);
    set('din', x);
    set('wr', 1);
    s.run(1);
    set('wr', 0);
    s.run(1);
  };
  const read = (a: number): number => {
    set('a', a);
    set('rd', 1);
    const v = out('dout');
    s.run(1);
    set('rd', 0);
    s.run(1);
    return v;
  };
  // A register's value, without the effect of a read.
  const peek = (a: number): number => {
    set('a', a);
    return out('dout');
  };
  // n edges of the crystal; `sin` is held at `line` (a function of the edge's number, from 0) while they pass. The
  // values of `sout` after each.
  const edges = (n: number, line: (k: number) => number = () => 1): number[] => {
    const seen: number[] = [];
    set('xclk', 1);
    for (let k = 0; k < n; k++) {
      set('sin', line(k));
      s.run(1);
      seen.push(out('sout'));
    }
    set('xclk', 0);
    return seen;
  };
  set('sin', 1);
  return { s, write, read, peek, edges, out, set };
}

// A serial character as it is on the line, one value for each clock of the 16 (16 clocks a bit): a start bit, the
// data bits from bit 0, the parity bit when `parity` is given, and `stop` clocks of stop bit.
function character(data: number, bits: number, parity: number | null, stop: number): number[] {
  const line = Array(16).fill(0);
  for (let i = 0; i < bits; i++) line.push(...Array(16).fill((data >> i) & 1));
  if (parity !== null) line.push(...Array(16).fill(parity));
  line.push(...Array(stop).fill(1));
  return line;
}

test('the NS16450 resets as its data sheet says: IER, LCR and MCR 0, IIR 01h (no interrupt), LSR 60h (both transmitter registers empty), SOUT marking and no modem output asserted', () => {
  const u = uart();
  assert.deepEqual([1, 2, 3, 4, 5].map(u.peek), [0x00, 0x01, 0x00, 0x00, 0x60]);
  assert.equal(u.peek(6) & 0x0F, 0, 'no change in the modem status');
  assert.deepEqual(['sout', 'dtr', 'rts', 'out1', 'out2', 'intr'].map(u.out), [1, 0, 0, 0, 0, 0]);
});

test('the NS16450 keeps its divisor latch at registers 0 and 1 while LCR bit 7 (DLAB) is set, RBR/THR and IER there otherwise; it keeps the scratch byte; IER, MCR and IIR read their unused bits as 0', () => {
  const u = uart();
  u.write(3, 0x80);
  u.write(0, 0x0C);
  u.write(1, 0x01);
  assert.deepEqual([u.read(0), u.read(1), u.read(3)], [0x0C, 0x01, 0x80]);
  u.write(3, 0x03);
  u.write(1, 0xFF);
  u.write(4, 0xFF);
  u.write(7, 0xA5);
  assert.deepEqual([u.read(1), u.read(4), u.read(7), u.read(3)], [0x0F, 0x1F, 0xA5, 0x03]);
  u.write(4, 0x00);
  u.write(3, 0x80);
  assert.deepEqual([u.read(0), u.read(1)], [0x0C, 0x01], 'the divisor was not touched');
});

test('the NS16450 sends a character as the data sheet frames it: a start bit, the data bits from bit 0, the parity bit and the stop bits, each 16 clocks of the baud rate generator; THRE is set when THR moves to the shift register and TEMT when the stop bits end', () => {
  for (const [lcr, data, bits, parity, stop] of [
    [0x03, 0x55, 8, null, 16], // 8 data bits, no parity, 1 stop bit
    [0x1A, 0x41, 7, 0, 16], // 7 data bits, even parity (0x41 has two 1s), 1 stop bit
    [0x0E, 0x41, 7, 1, 32], // 7 data bits, odd parity, 2 stop bits
    [0x04, 0x15, 5, null, 24], // 5 data bits, 1.5 stop bits
    [0x3B, 0x00, 8, 0, 16], // 8 data bits, stick parity 0 (bits 5 and 4 set)
    [0x2B, 0x00, 8, 1, 16], // stick parity 1 (bit 5 set, bit 4 clear)
  ] as const) {
    const u = uart();
    u.write(3, 0x80);
    u.write(0, 3); // a divisor of 3: a clock of the 16 every 3 edges of the crystal
    u.write(1, 0);
    u.write(3, lcr);
    u.write(0, data);
    assert.equal(u.peek(LSR) & 0x60, 0x00, 'THR holds the character');
    const want = character(data, bits, parity, stop);
    const line = u.edges(3 * (want.length + 16));
    const start = line.indexOf(0);
    assert.ok(start >= 0 && start < 3, `the start bit begins at the first clock of the 16 (edge ${start})`);
    const sent = Array.from({ length: want.length }, (_, k) => line[start + 3 * k]);
    assert.deepEqual(sent, want, `LCR ${lcr.toString(16)}: the character on the line`);
    assert.equal(line.slice(start + 3 * want.length).every((v) => v === 1), true, 'then the line marks');
    assert.equal(u.peek(LSR) & 0x60, 0x60, 'THRE and TEMT');
  }
});

test('the NS16450 sends a character written while another goes out as soon as the first one\'s stop bit ends; TEMT stays clear until then', () => {
  const u = uart();
  u.write(3, 0x80);
  u.write(0, 1);
  u.write(3, 0x03);
  u.write(0, 0xF0);
  const first = u.edges(2);
  assert.equal(u.peek(LSR) & 0x60, 0x20, 'THR is empty again, and the shift register is not');
  u.write(0, 0x0F);
  const line = [...first, ...u.edges(16 * 21)];
  const want = [...character(0xF0, 8, null, 16), ...character(0x0F, 8, null, 16)];
  const start = line.indexOf(0);
  assert.deepEqual(line.slice(start, start + want.length), want);
  assert.equal(u.peek(LSR) & 0x60, 0x60);
});

test('the NS16450 receives a character on SIN: the start bit checked in its middle, each bit sampled in its middle; data ready, and reading RBR clears it; a second character before RBR is read sets overrun', () => {
  const u = uart();
  u.write(3, 0x80);
  u.write(0, 1);
  u.write(3, 0x03);
  const a = [...Array(20).fill(1), ...character(0xA5, 8, null, 16)];
  u.edges(a.length, (k) => a[k]);
  assert.equal(u.peek(LSR) & 0x1F, 0x01, 'data ready, no error');
  assert.equal(u.read(0), 0xA5);
  assert.equal(u.peek(LSR) & 0x01, 0, 'reading RBR clears data ready');
  const two = [...character(0x12, 8, null, 16), ...character(0x34, 8, null, 16)];
  u.edges(two.length, (k) => two[k]);
  assert.equal(u.read(LSR) & 0x03, 0x03, 'overrun');
  assert.equal(u.read(0), 0x34, 'RBR holds the newer character');
  assert.equal(u.peek(LSR) & 0x1F, 0x00, 'reading LSR cleared overrun');
  // A fall of the line for less than half a bit is not a start bit.
  const glitch = [0, 0, 0, 0, 0, 0, ...Array(40).fill(1)];
  u.edges(glitch.length, (k) => glitch[k]);
  assert.equal(u.peek(LSR) & 0x01, 0, 'no character');
  // With 7 data bits, RBR's bit 7 reads 0 although the line carried a 1 there.
  u.write(3, 0x02);
  const seven = [...character(0xFF, 7, null, 16), ...Array(16).fill(1)];
  u.edges(seven.length, (k) => seven[k]);
  assert.equal(u.read(0), 0x7F);
});

test('the NS16450 reports a wrong parity bit, a spacing stop bit (framing error), and a break (the line spacing for a whole character), with RBR 0, and waits for the line to mark before the next start bit', () => {
  const u = uart();
  u.write(3, 0x80);
  u.write(0, 1);
  u.write(3, 0x1B); // 8 data bits, even parity
  const bad = character(0x01, 8, 0, 16);
  u.edges(bad.length, (k) => bad[k]);
  assert.equal(u.read(LSR) & 0x1F, 0x05, 'parity error');
  u.read(0);
  u.write(3, 0x03);
  const framing = [...character(0x81, 8, null, 0), ...Array(16).fill(0), ...Array(20).fill(1)];
  u.edges(framing.length, (k) => framing[k]);
  assert.equal(u.read(LSR) & 0x1F, 0x09, 'framing error');
  u.read(0);
  const brk = [...Array(16 * 30).fill(0), ...Array(40).fill(1)];
  u.edges(brk.length, (k) => brk[k]);
  assert.equal(u.read(LSR) & 0x1F, 0x19, 'break and framing error, one character');
  assert.equal(u.read(0), 0x00);
  assert.equal(u.peek(LSR) & 0x01, 0, 'the receiver waited for the line to mark: one character for the whole break');
});

test('the NS16450\'s interrupts come in the data sheet\'s order of priority, each shown in IIR and reset as the data sheet says, and only those that IER enables raise INTR', () => {
  const u = uart();
  u.write(3, 0x80);
  u.write(0, 1);
  u.write(3, 0x03);
  assert.equal(u.peek(2), 0x01);
  // Holding register empty: enabling it while THR is empty gives the interrupt at once; reading IIR resets it.
  u.write(1, 0x02);
  assert.deepEqual([u.out('intr'), u.read(2), u.read(2), u.out('intr')], [1, 0x02, 0x01, 0]);
  u.write(1, 0x00);
  // All four pending: a character with an overrun and a framing error, THR emptied, and DCD changed.
  const chars = [...character(0x11, 8, null, 16), ...character(0x22, 8, null, 0), ...Array(16).fill(0), ...Array(20).fill(1)];
  u.edges(chars.length, (k) => chars[k]);
  u.write(0, 0x00);
  u.edges(4);
  u.set('dcd', 1);
  u.s.run(1);
  assert.equal(u.peek(2), 0x01, 'none is enabled');
  assert.equal(u.out('intr'), 0);
  u.write(1, 0x0F);
  assert.equal(u.read(2), 0x06, 'receiver line status first');
  assert.equal(u.out('intr'), 1);
  u.read(LSR);
  assert.equal(u.read(2), 0x04, 'then received data');
  u.read(0);
  assert.equal(u.read(2), 0x02, 'then the holding register empty, which this read of IIR resets');
  assert.equal(u.read(2), 0x00, 'then modem status');
  assert.equal(u.read(6), 0x88, 'DCD, and DCD changed');
  assert.deepEqual([u.read(2), u.out('intr')], [0x01, 0]);
  // Writing THR resets the holding register empty interrupt too.
  u.write(1, 0x02);
  u.write(0, 0x55);
  assert.equal(u.peek(2), 0x01, 'THR is full');
});

test('the NS16450\'s modem status: CTS, DSR and DCD changes and the trailing edge of RI set the change bits, which a read of MSR clears', () => {
  const u = uart();
  u.set('cts', 1);
  u.set('dsr', 1);
  u.set('ri', 1);
  u.s.run(1);
  assert.equal(u.read(6), 0x73, 'CTS, DSR and RI asserted; CTS and DSR changed, RI has not ended');
  assert.equal(u.read(6), 0x70);
  u.set('ri', 0);
  u.set('cts', 0);
  u.s.run(1);
  assert.equal(u.read(6), 0x25, 'DSR; CTS changed, RI ended');
});

test('the NS16450 in loopback (MCR bit 4): SOUT marks and no modem output is asserted, the transmitter\'s output is received, and DTR, RTS, OUT 1 and OUT 2 read as DSR, CTS, RI and DCD', () => {
  const u = uart();
  u.write(3, 0x80);
  u.write(0, 1);
  u.write(3, 0x03);
  u.write(4, 0x1F);
  assert.deepEqual(['dtr', 'rts', 'out1', 'out2'].map(u.out), [0, 0, 0, 0]);
  assert.equal(u.read(6) & 0xF0, 0xF0);
  u.write(4, 0x11);
  assert.equal(u.read(6) & 0xF0, 0x20, 'DTR is read as DSR');
  u.write(0, 0xC3);
  const line = u.edges(16 * 12, () => 0);
  assert.equal(line.every((v) => v === 1), true, 'SOUT marks; SIN is not heard');
  assert.equal(u.read(0), 0xC3);
});

test('the NS16450\'s baud rate generator divides the crystal by the divisor: at 1.8432 MHz a divisor of 96 gives 1200 bits a second, 1536 edges of the crystal a bit', () => {
  const u = uart();
  u.write(3, 0x80);
  u.write(0, 96);
  u.write(1, 0);
  u.write(3, 0x02);
  u.write(0, 0x00);
  const line = u.edges(1536 * 10);
  const start = line.indexOf(0);
  const end = line.indexOf(1, start);
  assert.equal(end - start, 1536 * 8, 'the start bit and 7 data bits of 0');
  assert.equal(1843200 / (16 * 96), 1200);
});

// The Microsoft serial mouse, with TICKS ticks a second: `bits` reads what its TxD line sends, at 1200 bits a second,
// sampled in the middle of each bit, as 7-bit characters with one stop bit; null when the line has marked for a whole
// character.
function mouse() {
  const s = new Session(machineDesign('ms_serial_mouse', 'serialmouse'));
  const set = (name: string, v: number) => s.setInput(name, BigInt(v));
  const BIT = 4772727 / 1200;
  const txd = () => {
    s.machine.settle();
    return Number(s.machine.signal('txd'));
  };
  // The bytes sent in the next `seconds`, each with the tick of its start bit.
  const bytes = (seconds: number): { at: number; byte: number; stop: number }[] => {
    const out: { at: number; byte: number; stop: number }[] = [];
    const end = s.tick + Math.round(seconds * 4772727);
    while (s.tick < end) {
      if (txd() === 1) {
        s.run(1);
        continue;
      }
      const at = s.tick;
      const sample = (k: number) => {
        s.run(Math.round(at + (k + 0.5) * BIT) - s.tick);
        return txd();
      };
      if (sample(0) !== 0) continue;
      let byte = 0;
      for (let k = 1; k <= 7; k++) byte |= sample(k) << (k - 1);
      out.push({ at, byte, stop: sample(8) });
    }
    return out;
  };
  return { s, set, txd, bytes, BIT };
}

test('the Microsoft serial mouse sends nothing until DTR and RTS are both asserted, then \'M\' as a 7-bit character at 1200 bits a second with one stop bit', () => {
  const m = mouse();
  m.set('dtr', 1);
  assert.deepEqual(m.bytes(0.05), [], 'without RTS it has no power');
  m.set('rts', 1);
  const got = m.bytes(0.05);
  assert.deepEqual(got.map((b) => [b.byte, b.stop]), [[0x4D, 1]]);
  // Dropped and raised again, RTS makes it send 'M' again.
  m.set('rts', 0);
  m.s.run(4772);
  m.set('rts', 1);
  assert.deepEqual(m.bytes(0.05).map((b) => b.byte), [0x4D]);
});

// The motion and buttons that a report's three bytes give, by the protocol: the first byte with bit 6 set.
function report(b: number[]): { left: number; right: number; dx: number; dy: number } {
  assert.equal(b[0] & 0x40, 0x40, 'the first byte is marked by bit 6');
  assert.equal(b[1] & 0x40, 0, 'the second is not');
  assert.equal(b[2] & 0x40, 0, 'the third is not');
  const signed = (v: number) => (v >= 128 ? v - 256 : v);
  return { left: (b[0] >> 5) & 1, right: (b[0] >> 4) & 1, dx: signed(((b[0] & 0x03) << 6) | (b[1] & 0x3F)), dy: signed(((b[0] & 0x0C) << 4) | (b[2] & 0x3F)) };
}

test('the Microsoft serial mouse reports its motion and buttons in three bytes as the protocol gives them, at once when they change; a motion beyond -128..127 goes in the reports that follow; with no change it sends nothing', () => {
  const m = mouse();
  m.set('dtr', 1);
  m.set('rts', 1);
  m.bytes(0.02);
  assert.deepEqual(m.bytes(0.1), [], 'nothing has changed');
  m.set('move_x', 5);
  m.set('move_y', 0x10000 - 3);
  let got = m.bytes(0.03);
  assert.equal(got.length, 3);
  assert.equal(got[1].at - got[0].at, Math.round(9 * m.BIT), 'a start bit, 7 data bits and a stop bit a byte, one after another');
  assert.deepEqual(report(got.map((b) => b.byte)), { left: 0, right: 0, dx: 5, dy: -3 });
  m.set('buttons', 1);
  assert.deepEqual(report(m.bytes(0.03).map((b) => b.byte)), { left: 1, right: 0, dx: 0, dy: 0 });
  m.set('buttons', 2);
  assert.deepEqual(report(m.bytes(0.03).map((b) => b.byte)), { left: 0, right: 1, dx: 0, dy: 0 });
  m.set('buttons', 0);
  m.set('move_x', 5 + 300);
  m.set('move_y', 0x10000 - 3 - 200);
  got = m.bytes(0.1);
  const reports = [0, 3, 6].map((k) => report(got.slice(k, k + 3).map((b) => b.byte)));
  assert.equal(got.length, 9);
  assert.deepEqual(reports.map((r) => [r.dx, r.dy]), [[127, -128], [127, -72], [46, 0]]);
  assert.deepEqual(m.bytes(0.1), [], 'everything has been reported');
});
