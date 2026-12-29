// Checks of the 6502's interrupt and control inputs (machines/mos6502: clock_enable, irq, nmi, res, rdy, so) and of its
// decimal_enable parameter. SingleStepTests has no cases for these inputs. The expected bus cycles here are written from the MCS6500
// hardware manual and the NESdev wiki pages "CPU interrupts" and "CPU pin out and signal description"; they are
// derived from documentation, not recorded from hardware.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Machine, elaborate } from '../src/index.ts';
import { sources } from './load.ts';

const bench = (decimal: number) => `
component pins_bench {
  in irq: u1;
  in nmi: u1;
  in res: u1;
  in rdy: u1;
  in so: u1;
  in clock_enable: u1;
  inst cpu: mos6502(decimal_enable = ${decimal});
  inst ram: ram64k;
  wire data: u8;
  comb {
    data = cpu.rw == 1 ? ram.dout : cpu.dout;
    ram.addr = cpu.addr;
    ram.din = data;
    ram.we = !cpu.rw & clock_enable;
    cpu.din = data;
    cpu.clock_enable = clock_enable;
    cpu.irq = irq;
    cpu.nmi = nmi;
    cpu.res = res;
    cpu.rdy = rdy;
    cpu.so = so;
  }
}`;

const designs = [0, 1].map((decimal) =>
  elaborate([...sources('machines/mos6502'), { file: 'pins_bench.ugm', text: bench(decimal) }], 'pins_bench'));

type Cycle = string; // "R 0200" or "W 01FD"

class Bench {
  readonly m: Machine;
  private get ram(): bigint[] {
    return this.m.mems[this.m.memSlot('ram.m')] as bigint[];
  }

  // The processor at an instruction boundary: the next cycle fetches the opcode at pc.
  constructor(program: Record<number, number[]>, regs: Record<string, number> = {}, decimal = 1) {
    this.m = new Machine(designs[decimal]);
    for (const [at, bytes] of Object.entries(program)) bytes.forEach((b, i) => (this.ram[Number(at) + i] = BigInt(b)));
    this.pins({ clock_enable: 1, rdy: 1 });
    const all = { pc: 0x0200, s: 0xfd, ...regs };
    for (const [name, v] of Object.entries(all)) this.m.setReg(`cpu.${name}`, BigInt(v));
    this.m.setReg('cpu.ab', BigInt(all.pc));
  }

  pins(values: Record<string, number>): void {
    for (const [name, v] of Object.entries(values)) this.m.setInput(name, BigInt(v));
  }

  // Runs n ticks and returns the bus cycle of each.
  run(n: number): Cycle[] {
    const out: Cycle[] = [];
    for (let k = 0; k < n; k++) {
      this.m.settle();
      const addr = Number(this.m.signal('cpu.addr')).toString(16).toUpperCase().padStart(4, '0');
      out.push(`${this.m.signal('cpu.rw') === 1n ? 'R' : 'W'} ${addr}`);
      this.m.clock();
    }
    return out;
  }

  reg(name: string): number {
    return Number(this.m.reg(`cpu.${name}`));
  }

  mem(at: number): number {
    return Number(this.ram[at]);
  }
}

const NOP = 0xea;
const nops = (n: number) => new Array(n).fill(NOP);
const VECTORS = { 0xfffa: [0x00, 0x90], 0xfffc: [0x00, 0xa0], 0xfffe: [0x00, 0xb0] }; // NMI 9000, RES A000, IRQ B000

test('reset: seven cycles, three stack reads, then the RES vector; S drops by 3 and I is set', () => {
  const b = new Bench({ 0x0200: nops(8), ...VECTORS }, { s: 0x00, i: 0 });
  b.pins({ res: 1 });
  assert.deepEqual(b.run(3), ['R 0200', 'R 0200', 'R 0200']);
  b.pins({ res: 0 });
  assert.deepEqual(b.run(8), ['R 0200', 'R 0200', 'R 0100', 'R 01FF', 'R 01FE', 'R FFFC', 'R FFFD', 'R A000']);
  assert.equal(b.reg('s'), 0xfd);
  assert.equal(b.reg('i'), 1);
  assert.equal(b.reg('pc'), 0xa001);
});

test('reset leaves a halted (JAM) processor', () => {
  const b = new Bench({ 0x0200: [0x02], ...VECTORS });
  b.run(12);
  assert.equal(b.reg('halted'), 1);
  b.pins({ res: 1 });
  b.run(2);
  b.pins({ res: 0 });
  assert.deepEqual(b.run(8).slice(5), ['R FFFC', 'R FFFD', 'R A000']);
});

test('IRQ: sampled in one cycle, polled in the last cycle of an instruction; pushes P with B clear', () => {
  // NOP takes two cycles: its opcode fetch, then its last cycle. An IRQ seen during the opcode fetch is polled in
  // the last cycle, so the interrupt sequence follows that NOP.
  const b = new Bench({ 0x0200: nops(8), ...VECTORS }, { i: 0, n: 1, c: 1 });
  assert.deepEqual(b.run(2), ['R 0200', 'R 0201']);
  b.pins({ irq: 1 });
  assert.deepEqual(b.run(1), ['R 0201']); // the opcode fetch of the second NOP
  assert.deepEqual(b.run(8), ['R 0202', 'R 0202', 'R 0202', 'W 01FD', 'W 01FC', 'W 01FB', 'R FFFE', 'R FFFF']);
  assert.deepEqual(b.run(1), ['R B000']);
  assert.deepEqual([b.mem(0x1fd), b.mem(0x1fc), b.mem(0x1fb)], [0x02, 0x02, 0b1010_0001]);
  assert.equal(b.reg('i'), 1);
});

test('IRQ: seen first in the last cycle of an instruction, it waits for the end of the next one', () => {
  const b = new Bench({ 0x0200: nops(8), ...VECTORS }, { i: 0 });
  b.run(1); // opcode fetch of the first NOP
  b.pins({ irq: 1 });
  assert.deepEqual(b.run(5), ['R 0201', 'R 0201', 'R 0202', 'R 0202', 'R 0202']);
  assert.deepEqual(b.run(1), ['W 01FD']);
});

test('IRQ is ignored while I is set, and a released IRQ is forgotten', () => {
  const b = new Bench({ 0x0200: nops(16), ...VECTORS }, { i: 1 });
  b.pins({ irq: 1 });
  assert.ok(b.run(10).every((c) => c.startsWith('R 02')));
  const c = new Bench({ 0x0200: nops(16), ...VECTORS }, { i: 0 });
  c.run(2);
  c.pins({ irq: 1 });
  c.run(1);
  c.pins({ irq: 0 }); // seen in the opcode fetch only; polled in the NOP's last cycle, so it is still taken
  assert.deepEqual(c.run(4), ['R 0202', 'R 0202', 'R 0202', 'W 01FD']);
  const d = new Bench({ 0x0200: nops(16), ...VECTORS }, { i: 0 });
  d.run(1);
  d.pins({ irq: 1 });
  d.run(1); // seen only in the NOP's last cycle, then released: the next poll finds nothing
  d.pins({ irq: 0 });
  assert.ok(d.run(10).every((x) => x.startsWith('R 02')));
});

test('CLI and SEI change I after their poll: one instruction runs after CLI, and SEI can be interrupted', () => {
  // CLI; NOP; NOP with the IRQ line held: the NOP after CLI runs, then the interrupt sequence.
  const b = new Bench({ 0x0200: [0x58, ...nops(8)], ...VECTORS }, { i: 1 });
  b.pins({ irq: 1 });
  assert.deepEqual(b.run(5), ['R 0200', 'R 0201', 'R 0201', 'R 0202', 'R 0202']);
  assert.deepEqual(b.run(1), ['R 0202']); // the second cycle of the interrupt sequence
  // SEI with the IRQ line seen in its opcode fetch: the interrupt follows SEI and pushes P with I set.
  const c = new Bench({ 0x0200: [0x78, ...nops(8)], ...VECTORS }, { i: 0 });
  c.pins({ irq: 1 });
  assert.deepEqual(c.run(8), ['R 0200', 'R 0201', 'R 0201', 'R 0201', 'W 01FD', 'W 01FC', 'W 01FB', 'R FFFE']);
  assert.equal(c.mem(0x1fb) & 0b0000_0100, 0b0000_0100);
  // An IRQ seen first in SEI's last cycle finds I set.
  const d = new Bench({ 0x0200: [0x78, ...nops(8)], ...VECTORS }, { i: 0 });
  d.run(1);
  d.pins({ irq: 1 });
  assert.ok(d.run(10).every((x) => x.startsWith('R 02')));
});

test('a taken branch that stays in its page does not poll in its last cycle', () => {
  // BNE +0 taken (Z = 0) takes three cycles. An IRQ first seen in its second cycle is polled only at the end of
  // the following instruction.
  const b = new Bench({ 0x0200: [0xd0, 0x00, ...nops(8)], ...VECTORS }, { i: 0, z: 0 });
  b.run(1);
  b.pins({ irq: 1 });
  assert.deepEqual(b.run(5), ['R 0201', 'R 0202', 'R 0202', 'R 0203', 'R 0203']);
  assert.deepEqual(b.run(1), ['R 0203']);
  // A taken branch into the next page takes four cycles and polls in its last one.
  const c = new Bench({ 0x02f0: [0xd0, 0x20], 0x0312: nops(4), ...VECTORS }, { pc: 0x02f0, i: 0, z: 0 });
  c.run(2);
  c.pins({ irq: 1 });
  assert.deepEqual(c.run(5), ['R 02F2', 'R 0212', 'R 0312', 'R 0312', 'W 01FD']);
});

test('NMI: one interrupt per change of the pin to active, through the NMI vector', () => {
  const b = new Bench({ 0x0200: nops(32), 0x9000: nops(32), ...VECTORS }, { i: 1 });
  b.run(1);
  b.pins({ nmi: 1 }); // held: only the change counts, and I does not mask it
  assert.deepEqual(b.run(11), ['R 0201', 'R 0201', 'R 0202', 'R 0202', 'R 0202', 'W 01FD', 'W 01FC', 'W 01FB', 'R FFFA', 'R FFFB', 'R 9000']);
  assert.ok(b.run(20).every((c) => c.startsWith('R 90')));
  b.pins({ nmi: 0 });
  b.run(2);
  b.pins({ nmi: 1 });
  assert.ok(b.run(10).some((c) => c === 'R FFFA'));
});

test('NMI detected by the fourth cycle of BRK takes over its vector; B stays set in the pushed P', () => {
  const run = (nmiAt: number) => {
    const b = new Bench({ 0x0200: [0x00, 0x00], ...VECTORS }, { i: 0 });
    const cycles = b.run(nmiAt);
    b.pins({ nmi: 1 });
    cycles.push(...b.run(7 - nmiAt));
    return { cycles, p: b.mem(0x1fb), pc: b.reg('pc') };
  };
  // NMI seen in cycle 4 (pushing PCL): the vector, read in cycle 6, is the NMI's.
  const hijacked = run(3);
  assert.deepEqual(hijacked.cycles.slice(5), ['R FFFA', 'R FFFB']);
  assert.equal(hijacked.p & 0b0011_0000, 0b0011_0000);
  // NMI seen first in cycle 5 (pushing P): BRK keeps its vector, and the NMI follows the handler's first
  // instruction.
  const late = run(4);
  assert.deepEqual(late.cycles.slice(5), ['R FFFE', 'R FFFF']);
});

test('NMI and IRQ pending together: the NMI is taken', () => {
  const b = new Bench({ 0x0200: nops(8), ...VECTORS }, { i: 0 });
  b.run(1);
  b.pins({ nmi: 1, irq: 1 });
  assert.deepEqual(b.run(10).slice(8), ['R FFFA', 'R FFFB']);
});

test('RDY low stops the processor in its next read cycle and repeats it; write cycles go on', () => {
  // JSR $0300 reads the stack in its cycle 3 and writes it in its cycles 4 and 5.
  const b = new Bench({ 0x0200: [0x20, 0x00, 0x03], 0x0300: nops(4) });
  assert.deepEqual(b.run(2), ['R 0200', 'R 0201']);
  b.pins({ rdy: 0 });
  assert.deepEqual(b.run(4), ['R 01FD', 'R 01FD', 'R 01FD', 'R 01FD']); // cycle 3 reads the stack, and repeats
  b.pins({ rdy: 1 });
  assert.deepEqual(b.run(2), ['R 01FD', 'W 01FD']);
  b.pins({ rdy: 0 });
  assert.deepEqual(b.run(3), ['W 01FC', 'R 0202', 'R 0202']); // the write goes on; the read after it stops
  b.pins({ rdy: 1 });
  assert.deepEqual(b.run(2), ['R 0202', 'R 0300']);
});

test('clock_enable 0 holds the processor', () => {
  const b = new Bench({ 0x0200: [0xa9, 0x42, ...nops(4)] });
  b.pins({ clock_enable: 0 });
  assert.deepEqual(b.run(3), ['R 0200', 'R 0200', 'R 0200']);
  b.pins({ clock_enable: 1 });
  assert.deepEqual(b.run(2), ['R 0200', 'R 0201']);
  b.pins({ clock_enable: 0, irq: 1, nmi: 1 }); // pins are not sampled in held ticks
  b.run(5);
  assert.equal(b.reg('irq_seen') + b.reg('nmi_pending'), 0);
  b.pins({ clock_enable: 1 });
  b.run(1);
  assert.equal(b.reg('a'), 0x42);
});

test('decimal_enable = 0: ADC and SBC compute in binary although D is set', () => {
  // SED; CLC; LDA #$19; ADC #$28; STA $10; SEC; LDA #$20; SBC #$01; STA $11
  const program = [0xf8, 0x18, 0xa9, 0x19, 0x69, 0x28, 0x85, 0x10, 0x38, 0xa9, 0x20, 0xe9, 0x01, 0x85, 0x11];
  const run = (enable: number) => {
    const b = new Bench({ 0x0200: program }, {}, enable);
    b.run(22);
    return [b.mem(0x10), b.mem(0x11), b.reg('d')];
  };
  assert.deepEqual(run(1), [0x47, 0x19, 1]);
  assert.deepEqual(run(0), [0x41, 0x1f, 1]);
});

test('S.O.: a change from 0 to 1 sets V at the end of the cycle that sees it; holding it or releasing it does not', () => {
  // CLV at 0200, then BVC to itself: the loop that waits for S.O. A taken branch to itself takes three cycles.
  const b = new Bench({ 0x0200: [0xb8, 0x50, 0xfe, ...nops(4)], ...VECTORS }, { v: 1 });
  b.run(2);
  assert.equal(b.reg('v'), 0);
  assert.ok(b.run(9).every((c) => ['R 0201', 'R 0202', 'R 0203'].includes(c)), 'BVC loops while V is clear');
  b.pins({ so: 1 });
  b.run(1);
  assert.equal(b.reg('v'), 1);
  b.m.setReg('cpu.v', 0n);
  b.run(4);
  assert.equal(b.reg('v'), 0, 'S.O. held: no new change, V stays as the program left it');
  b.pins({ so: 0 });
  b.run(1);
  assert.equal(b.reg('v'), 0);
  b.pins({ so: 1 });
  b.run(1);
  assert.equal(b.reg('v'), 1);
  assert.ok(b.run(6).includes('R 0203'), 'BVC falls through once V is set');
});
