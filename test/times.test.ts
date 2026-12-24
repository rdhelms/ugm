// A processor that counts its clocks in a register of 32 bits runs on when the count begins again from 0, or passes its
// middle: it runs the same with all its times moved on by any number.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { wasm } from '../src/wasm.ts';
import { design } from './load.ts';

// The bench of each, the instructions that its memory answers with (or, for the Jaguar's, holds) (each adds 1 to register 1), where they begin, and
// the registers that hold times.
const PROCESSORS = [
  {
    root: 'sh2_bench', dir: 'machines/sh2', data: 0x71017101n, pc: 0x20001000n,
    times: ['now', 'until', 'bus_at', 'write_at', 'mul_at', 'mac_at', 'div_at', 'dma_at', 'frt_at', 'wdt_at', 'timer_at'],
  },
  {
    root: 'r3000_bench', dir: 'machines/r3000', data: 0x24210001n, pc: 0x1000n,
    times: ['now', 'until', 'unit_at', 'gte_at', 'bus_at', 'queue_at', 'use_at'],
  },
  {
    root: 'jaguar_risc_bench', dir: 'machines/jaguar-tom', data: 0n, pc: 0xf03000n,
    times: ['now', 'until', 'bus_at', 'outside_at', 'div_at', 'load_at'],
  },
];

for (const p of PROCESSORS) {
  test(`${p.root} runs on as its times pass 80000000h and 100000000h`, () => {
    const bench = design(p.root, p.dir);
    const run = (from: number): bigint => {
      const m = wasm(bench);
      m.setInput('data', p.data);
      if (p.root === 'sh2_bench') m.setReg('cpu.started', 1n); // it is past its reset
      if (p.root === 'jaguar_risc_bench') {
        const own = m.memSlot('cpu.own');
        for (let i = 0; i < 1024; i++) m.setMemValue(own, i, 0x08210821n); // ADDQ #1,R1, twice
        m.setReg('cpu.go', 1n);
      }
      m.setReg('cpu.pc', p.pc);
      for (let i = 0; i < 64; i++) m.step();
      const by = BigInt.asUintN(32, BigInt(from) - m.reg('cpu.until'));
      for (const t of p.times) m.setReg(`cpu.${t}`, BigInt.asUintN(32, m.reg(`cpu.${t}`) + by));
      const r = m.memSlot('cpu.r');
      const first = m.memValue(r, 1);
      for (let i = 0; i < 2000; i++) m.step();
      return m.memValue(r, 1) - first;
    };
    const plain = run(4096);
    assert.ok(plain > 100n, `${plain} instructions in 2000 ticks`);
    for (const end of [0x80000000, 0x100000000]) for (let k = 0; k < 8; k++) {
      assert.equal(run(end - 1000 - k), plain, `from ${(end - 1000 - k).toString(16)}`);
    }
  });
}
