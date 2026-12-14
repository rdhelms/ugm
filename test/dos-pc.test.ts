// Checks of the PC AT's keyboard controller (machines/i8042) with the keyboard behind it (machines/dos-pc/keyboard.ugm),
// and of the 80386's reset (machines/x86), driving their pins from here. They check these descriptions' own behaviour
// as the descriptions state it; the claims of machines/dos-pc and machines/i8042 rest on checks/dos-pc-rombios.ts.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { machineSources } from './load.ts';

// The controller and the keyboard, wired as the board wires them.
const BENCH = `
component kbd_bench {
  in a: u1;
  in rd: u1;
  in wr: u1;
  in din: u8;
  in keys: u84;
  out dout: u8;
  out irq: u1;
  out a20: u1;
  out rc: u1;
  inst kbc: i8042;
  inst kb: at_keyboard;
  comb {
    kbc.a = a;
    kbc.rd = rd;
    kbc.wr = wr;
    kbc.din = din;
    kbc.inport = 0xB0;
    kbc.kbd_in = kb.data;
    kbc.kbd_ready = kb.ready;
    kb.keys = keys;
    kb.byte_in = kbc.kbd_out;
    kb.send = kbc.kbd_send;
    kb.take = kbc.kbd_take;
    dout = kbc.dout;
    irq = kbc.irq;
    a20 = kbc.a20;
    rc = kbc.rc;
  }
}`;

function bench() {
  const s = new Session(elaborate([...machineSources('dos-pc'), { file: 'bench.ugm', text: BENCH }], 'kbd_bench'));
  const m = s.machine;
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
    s.run(2);
  };
  const read = (a: number): number => {
    s.setInput('a', BigInt(a));
    s.setInput('rd', 1n);
    const v = out('dout');
    s.run(1);
    s.setInput('rd', 0n);
    s.run(2);
    return v;
  };
  // Every byte the controller gives, while its output buffer fills within a few ticks.
  const drain = (): number[] => {
    const got: number[] = [];
    for (let k = 0; k < 40; k++) {
      if (read(1) & 1) got.push(read(0));
      else s.run(1);
    }
    return got;
  };
  return { s, out, write, read, drain };
}

test('the 8042 answers its self-test, interface test and command byte, and passes the keyboard\'s answers to a reset and to identify', () => {
  const b = bench();
  b.write(1, 0xAA);
  assert.deepEqual(b.drain(), [0x55]);
  b.write(1, 0xAB);
  assert.deepEqual(b.drain(), [0x00]);
  b.write(1, 0x60);
  b.write(0, 0x45);
  b.write(1, 0x20);
  assert.deepEqual(b.drain(), [0x45]);
  assert.equal(b.read(1) & 0x0C, 0x0C, 'the system flag, and the last write to the command port');
  b.write(1, 0x60);
  b.write(0, 0x00); // no translation: the keyboard's own bytes
  b.write(0, 0xFF);
  assert.deepEqual(b.drain(), [0xFA, 0xAA]);
  b.write(0, 0xF2);
  assert.deepEqual(b.drain(), [0xFA, 0xAB, 0x83]);
  b.write(0, 0xEE);
  assert.deepEqual(b.drain(), [0xEE]);
});

test('the keyboard sends a key\'s set 2 code, and F0h before it when released; the 8042 translates them to set 1 when asked', () => {
  const b = bench();
  b.write(1, 0x60);
  b.write(0, 0x00);
  b.s.setInput('keys', 1n << 29n); // A (set 1: 1Eh; set 2: 1Ch)
  assert.deepEqual(b.drain(), [0x1C]);
  b.s.setInput('keys', 0n);
  assert.deepEqual(b.drain(), [0xF0, 0x1C]);
  b.write(1, 0x60);
  b.write(0, 0x41); // translation, and the interrupt
  b.s.setInput('keys', 1n << 64n); // F7 (set 1: 41h; set 2: 83h)
  b.s.run(4);
  assert.equal(b.out('irq'), 1);
  assert.deepEqual(b.drain(), [0x41]);
  b.s.setInput('keys', 0n);
  assert.deepEqual(b.drain(), [0xC1]);
  b.s.setInput('keys', 1n << 0n); // Esc
  b.s.run(4);
  b.s.setInput('keys', 0n);
  assert.deepEqual(b.drain(), [0x01, 0x81]);
});

test('the 8042\'s output port drives the A20 gate and the reset request; command FEh pulses the reset for one tick', () => {
  const b = bench();
  assert.equal(b.out('a20'), 1, 'A20 is open at power-on');
  assert.equal(b.out('rc'), 0);
  b.write(1, 0xD1);
  b.write(0, 0xDD);
  assert.equal(b.out('a20'), 0);
  b.write(1, 0xD0);
  assert.deepEqual(b.drain(), [0xDD]);
  b.s.setInput('a', 1n);
  b.s.setInput('din', 0xFEn);
  b.s.setInput('wr', 1n);
  b.s.run(1);
  b.s.setInput('wr', 0n);
  assert.equal(b.out('rc'), 1);
  b.s.run(1);
  assert.equal(b.out('rc'), 0);
});

// The 80386 of the ROM bench (machines/i386/rom-bench.ugm) with a reset input: a program that sets a register and
// shuts down, and a reset that starts it again.
const RESET_BENCH = `
component reset_bench {
  in reset: u1;
  out shut: u1;
  inst cpu: i386;
  mem rom: u8[16];
  comb {
    cpu.intr = 0;
    cpu.nmi = 0;
    cpu.hold = 0;
    cpu.reset = reset;
    cpu.din = cpu.io == 1 ? 8'hFF : rom[cpu.addr[3:0]];
    shut = cpu.shut;
  }
}`;

test('the 80386 shuts down at a fault while a double fault is delivered, and a reset starts it at FFFFFFF0h with its general registers kept', () => {
  const s = new Session(elaborate([...machineSources('i386'), { file: 'bench.ugm', text: RESET_BENCH }], 'reset_bench'));
  const m = s.machine;
  // At FFFFFFF0h: INC BX; LIDT CS:[0FFFAh] (6 bytes of 0 at FFFFFFFAh: a limit of 0); INT 3, whose vector is past
  // that limit.
  const rom = new Uint32Array(16);
  rom.set([0x43, 0x2E, 0x0F, 0x01, 0x1E, 0xFA, 0xFF, 0xCC, 0, 0, 0, 0, 0, 0, 0, 0]);
  m.writeMemory(m.memSlot('rom'), rom);
  const shutAfter = (): number => {
    for (let t = 0; t < 2000; t++) {
      s.run(1);
      m.settle();
      if (Number(m.signal('shut')) === 1) return t;
    }
    return -1;
  };
  assert.notEqual(shutAfter(), -1, 'INT 3 with an IDT limit of 0 shuts the processor down');
  const bx = (): number => Number(m.memValue(m.memSlot('cpu.r'), 3));
  assert.equal(bx(), 1);
  s.setInput('reset', 1n);
  s.run(3);
  m.settle();
  assert.equal(Number(m.signal('shut')), 0, 'the reset ends the shutdown');
  s.setInput('reset', 0n);
  assert.notEqual(shutAfter(), -1, 'and the program runs again from FFFFFFF0h');
  assert.equal(bx(), 2, 'BX was kept, and incremented again');
});
