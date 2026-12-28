// Checks of the CMOS 6502's interrupts, its reset, RDY, WAI and STP (machines/wdc65c02), for which SingleStepTests has
// no cases. The expected bus cycles are written from WDC's W65C02S data sheet; they are not recorded from hardware.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Machine, elaborate } from '../src/index.ts';
import { sources } from './load.ts';

const design = elaborate([...sources('machines/wdc65c02'), { file: 'pins_bench.ugm', text: `
component pins_bench {
  in irq: u1;
  in nmi: u1;
  in res: u1;
  in rdy: u1;
  inst cpu: wdc65c02;
  mem m: u8[65536];
  comb {
    cpu.din = cpu.rw == 1 ? m[cpu.addr] : cpu.dout;
    cpu.clock_enable = 1;
    cpu.irq = irq;
    cpu.nmi = nmi;
    cpu.res = res;
    cpu.rdy = rdy;
  }
  tick { if cpu.rw == 0 { m[cpu.addr] = cpu.dout; } }
}` }], 'pins_bench');

const WAI = 0xcb;
const STP = 0xdb;
const NOP = 0xea;

// The processor before the opcode fetch at 0200, where `code` is, then NOPs. Vectors: NMI 9000, RES A000, IRQ B000.
class Bench {
  readonly m = new Machine(design);

  constructor(code: number[], regs: Record<string, number> = {}) {
    const ram = this.m.mems[this.m.memSlot('m')] as bigint[];
    ram.fill(BigInt(NOP));
    code.forEach((b, k) => (ram[0x200 + k] = BigInt(b)));
    [0x00, 0x90, 0x00, 0xa0, 0x00, 0xb0].forEach((b, k) => (ram[0xfffa + k] = BigInt(b)));
    this.pins({ rdy: 1 });
    for (const [name, v] of Object.entries({ pc: 0x200, ab: 0x200, s: 0xfd, ...regs })) this.m.setReg(`cpu.${name}`, BigInt(v));
  }

  pins(values: Record<string, number>): void {
    for (const [name, v] of Object.entries(values)) this.m.setInput(name, BigInt(v));
  }

  // Runs n ticks and returns the bus cycle of each.
  run(n: number): string {
    const out: string[] = [];
    for (let k = 0; k < n; k++) {
      this.m.settle();
      out.push((this.m.signal('cpu.rw') === 1n ? 'R' : 'W') + this.m.signal('cpu.addr').toString(16).toUpperCase().padStart(4, '0'));
      this.m.clock();
    }
    return out.join(' ');
  }

  reg(name: string): number {
    return Number(this.m.reg(`cpu.${name}`));
  }
}

test('IRQ: pushes the address and P with B clear, sets I, and clears D', () => {
  const b = new Bench([], { i: 0, d: 1 });
  b.pins({ irq: 1 });
  assert.equal(b.run(2), 'R0200 R0201');
  assert.equal(b.run(8), 'R0201 R0201 W01FD W01FC W01FB RFFFE RFFFF RB000');
  assert.equal(Number(b.m.mems[b.m.memSlot('m')][0x1fb]), 0x28);
  assert.deepEqual([b.reg('i'), b.reg('d')], [1, 0]);
});

test('NMI: taken once for each change from 0 to 1, whatever I is', () => {
  const b = new Bench([], { i: 1 });
  b.pins({ nmi: 1 });
  assert.equal(b.run(10), 'R0200 R0201 R0201 R0201 W01FD W01FC W01FB RFFFA RFFFB R9000');
  assert.equal(b.run(5), 'R9001 R9001 R9002 R9002 R9003');
});

test('reset: three stack reads, then the RES vector; sets I and clears D', () => {
  const b = new Bench([], { s: 0x00, i: 0, d: 1 });
  b.pins({ res: 1 });
  b.run(3);
  b.pins({ res: 0 });
  assert.equal(b.run(8), 'R0200 R0200 R0100 R01FF R01FE RFFFC RFFFD RA000');
  assert.deepEqual([b.reg('s'), b.reg('i'), b.reg('d')], [0xfd, 1, 0]);
});

test('RDY at 0 repeats the cycle in progress', () => {
  const b = new Bench([0xad, 0x34, 0x12]); // LDA 1234
  b.run(3);
  b.pins({ rdy: 0 });
  assert.equal(b.run(3), 'R1234 R1234 R1234');
  b.pins({ rdy: 1 });
  assert.equal(b.run(2), 'R1234 R0203');
});

test('WAI waits for an interrupt: with I at 1 the next instruction follows, with I at 0 the handler', () => {
  for (const [i, next] of [[1, 'R0201 R0202 R0202'], [0, 'R0201 R0201 W01FD']] as const) {
    const b = new Bench([WAI], { i });
    assert.equal(b.run(20), ['R0200', ...new Array<string>(19).fill('R0201')].join(' '));
    b.pins({ irq: 1 });
    b.run(2);
    assert.equal(b.run(3), next);
  }
});

test('STP ends only with a reset', () => {
  const b = new Bench([STP], { i: 0 });
  b.run(4);
  b.pins({ irq: 1, nmi: 1 });
  assert.equal(b.run(12), new Array<string>(12).fill('R0201').join(' '));
  b.pins({ irq: 0, nmi: 0, res: 1 });
  b.run(1);
  b.pins({ res: 0 });
  assert.match(b.run(8), /RFFFC RFFFD RA000$/);
});
