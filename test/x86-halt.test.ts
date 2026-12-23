// HLT and the interrupt that ends it, in every generation of the x86 family (machines/x86) and at both of its levels:
//   the 80386 Programmer's Reference Manual (Intel, 1986), HLT: when an interrupt ends the halt, the saved CS:IP is
//     that of the instruction after HLT, which therefore has not run;
//   the same, STI: an interrupt is taken after the instruction that follows STI, so that after STI; HLT a request that
//     was there before STI is taken once HLT has run, and HLT does not wait for ever.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { machineSources } from './load.ts';

const VECTOR = 0x20;
// 0:1000h. The interrupt's handler keeps CX in BX and its return address in DX.
const PROGRAM = [
  0x31, 0xC9, //       XOR CX,CX
  0x8E, 0xD1, //       MOV SS,CX
  0xBC, 0x00, 0x80, // MOV SP,8000h
  0xFB, //             STI
  0xF4, //             HLT
  0x41, //             INC CX: 0:1009h
  0xFA, //             CLI
  0xF4, //             HLT
];
const HANDLER = [0x89, 0xCB, 0x5A, 0x52, 0xCF]; // MOV BX,CX; POP DX; PUSH DX; IRET
const AFTER_HLT = 0x1009;

// 64 KiB on every byte lane of the bus, and a device that asks for an interrupt while `irq` is 1, until it is
// acknowledged.
const bench = (model: string, lanes: number): string => `
component halt_bench {
  in irq: u1;
  inst cpu: ${model};
  mem ram: u8[65536];
  reg taken: u1;
  comb {
    cpu.intr = irq == 1 && taken == 0;
    cpu.nmi = 0;
    cpu.hold = 0;
    cpu.reset = 0;
    cpu.busy = 0;
    cpu.error = 0;
    cpu.ready = 1;
    cpu.bs16 = 0;
    cpu.bs8 = 0;
    cpu.brdy = 0;
    cpu.ken = 0;
    cpu.cache_flush = 0;
    cpu.eads = 0;
    cpu.eaddr = 0;
    cpu.a20m = 0;
    let a: u16 = cpu.addr[15:0];
    cpu.din = cpu.inta == 1 ? ${VECTOR} : ${lanes === 1 ? 'ram[a]' : 'cat(ram[a + 3], ram[a + 2], ram[a + 1], ram[a])'};
  }
  tick {
    let a: u16 = cpu.addr[15:0];
    if cpu.inta == 1 {
      taken = 1;
    }
    if cpu.wr == 1 && cpu.io == 0 {
      for k: u3 in 0..${lanes} {
        if (cpu.be >> k)[0] == 1 {
          ram[a + zext(k, 16)] = (cpu.data >> (zext(k, 6) * 8))[7:0];
        }
      }
    }
  }
}`;

const INSTRUCTIONS = 'x86(GEN = 4, ADDR = 32, QUEUE_BITS = 5, FPU = 3, BUS = 2, TICK = 1';
for (const [name, dir, model, lanes] of [
  ['8088', 'i8088', 'i8088', 1],
  ['80386', 'i386', 'i386', 4],
  ['80486', 'i486', 'i486dx', 4],
  ['80486 by whole instructions', 'i486', `${INSTRUCTIONS})`, 4],
  ['80486 by whole instructions, 12 clocks a tick', 'i486', `${INSTRUCTIONS}, CLOCKS = 12)`, 4],
] as [string, string, string, number][]) {
  test(`${name}: the interrupt that ends HLT is taken before the instruction after it, also when it was there before STI; HLT`, () => {
    const design = elaborate([...machineSources(dir), { file: 'bench.ugm', text: bench(model, lanes) }], 'halt_bench');
    for (const before of [true, false]) {
      const s = new Session(design);
      const m = s.machine;
      const ram = new Uint32Array(65536);
      ram.set([0xEA, 0x00, 0x10, 0x00, 0x00], 0xFFF0);
      ram.set(PROGRAM, 0x1000);
      ram.set(HANDLER, 0x2000);
      ram.set([0x00, 0x20, 0x00, 0x00], VECTOR * 4);
      m.writeMemory(m.memSlot('ram'), ram);
      if (!before) s.run(1000);
      s.setInput('irq', 1n);
      s.run(2000);
      const reg = (i: number): number => Number(m.memValue(m.memSlot('cpu.r'), i)) & 0xFFFF;
      assert.deepEqual({ cxInHandler: reg(3), returnTo: reg(2), cx: reg(1) }, { cxInHandler: 0, returnTo: AFTER_HLT, cx: 1 },
        before ? 'asked for before STI' : 'asked for during the halt');
    }
  });
}
