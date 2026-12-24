// The TMS1000, TMS1100 and TMS1400 (machines/tms1000, root tms1000_bench) against MAME's (src/devices/cpu/tms1000, BSD-3-Clause) at
// MAME_REVISION. The corpus is UGM's own: this file makes it from a pseudo-random sequence. A unit is one of the three chips
// and the 16 opcodes of one high digit. It runs twice from a reset, with other digits in the RAM: once with the usual
// table of what the adder does with each opcode, and once with a table of the sequence's own. Each run gives the
// processor STEPS instructions, whatever the address, every second one of the unit's opcodes, and other levels of the pins K.
// After each instruction are compared the address of the next, A, X, Y, the status, the status latch and the pins R and O
// (as the 5 bits that choose their levels), and at the end the RAM.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/tms1000-oracle.cpp; test/tms1000.test.ts compiles
// MAME's at that revision (fetched at test time, never stored here), takes the usual table from its Microvision driver,
// and requires that it gives exactly these hashes. The check runs the corpus on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/tms1000/bench.ugm', 'machines/tms1000/tms1000.ugm'];
export const STEPS = 3000;
export const SIZE = 9 * STEPS + 128; // the bytes of a run's result
const CHIPS = ['TMS1000', 'TMS1100', 'TMS1400'];
const UNITS = CHIPS.flatMap((chip, model) => Array.from({ length: 16 }, (_, high) => ({ id: `${chip}, ${high.toString(16).toUpperCase()}0 to ${high.toString(16).toUpperCase()}F`, model, high })));

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

export type Run = { model: number; table: number[] | null; ram: number[]; steps: [opcode: number, k: number][] }; // table: null for the usual
export const runs: readonly Run[] = UNITS.flatMap(({ model, high }, unit) => [0, 1].map((own): Run => {
  const next = sequence((2 * unit + own + 1) * 0x9e3779b1);
  for (let i = 0; i < 8; i++) next(2);
  return {
    model, table: own ? Array.from({ length: 256 }, () => next(65536)) : null, ram: Array.from({ length: 128 }, () => next(16)),
    steps: Array.from({ length: STEPS }, (_, i) => [i % 2 ? 16 * high + next(16) : next(256), next(16)]),
  };
}));

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its two results.
export const MAME_SAW: readonly string[] = [
  '6b2ab2f849dd57d7', '9e5638591e86a8d4', '33f86a577288ee73', 'b39f8c5b8523aef9', 'cdd48e4ca0ebce79', '60d3c25e7588f052',
  '9482ecc30a2a8c32', 'fcb7d7840c557517', '85b5573947e14fdd', '40316286ba7f7889', 'e5a5783eeda11f18', 'f6ada636c744a3e9',
  'b2ac2f5d24161242', 'c24b5bc94700d82f', '14328bd36e80bca8', 'e364cc00fa3b1285', 'e17e2e03e1b59939', '85550ffc86f925b2',
  'e25f428add1c8470', '751fc2f6eeff4608', '76007aab76de55ed', '9ca45fcfc5f5fc64', '452d4905c17e8dab', '461febd2b71c9cd9',
  '50b3be3efe24b485', '79e32f71e2863bcf', 'cff6b43a589a98f1', '3c3d4a765b634773', '462f903d56d40178', '66c0f3455acaec42',
  '25594e244ce7a9c3', '7c5da30d20b2ab50', 'd704489bdec65b62', 'd730ca9585b03ba7', 'efd41f7339821c71', '51f5d3451acdeb6f',
  'd93b0c1b494b52fc', 'd18fef5d77fd88df', '3190ecf5b8c2f78d', '7167d0dee2f321a1', '0bbf0b0c9ea90e5f', '27caa2cac5006769',
  '6883ea9810117b22', 'c913a567784ea0d7', '4e123d6ed1d2c2cb', '25d5c9af1ea3b18b', '386b8df98819466c', 'c6c4d551d4bef574',
];
export const digests = (results: Uint8Array): string[] => UNITS.map((_, k) => sha256(results.subarray(2 * k * SIZE, 2 * (k + 1) * SIZE)).slice(0, 16));

export const tms1000Mame: Check = {
  id: 'tms1000-mame',
  machine: 'tms1000',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const chips = [0, 1, 2].map((model) => wasm(elaborate(sources, `tms1000_bench(MODEL = ${model})`)));
    const results = new Uint8Array(runs.length * SIZE);
    runs.forEach((run, k) => {
      const m = chips[run.model];
      const digits = run.model === 0 ? 64 : 128;
      m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
      m.writeMemory(m.memSlot('cpu.ram'), Uint32Array.from(run.ram.slice(0, digits)));
      m.setInput('usual', run.table ? 0n : 1n);
      const out = results.subarray(k * SIZE, (k + 1) * SIZE);
      run.steps.forEach(([opcode, pins], i) => {
        m.setInput('rom', BigInt(opcode));
        m.setInput('k', BigInt(pins));
        m.setInput('table', BigInt(run.table?.[opcode] ?? 0));
        m.settle();
        m.clock();
        m.settle();
        const signal = (n: string): number => Number(m.signal(`cpu.${n}`));
        const reg = (n: string): number => Number(m.reg(`cpu.${n}`));
        const [address, r] = [signal('address'), signal('r')];
        out.set([address & 255, address >> 8, reg('a'), reg('x'), reg('y'), reg('status') | reg('status_latch') << 1, r & 255, r >> 8, signal('o')], 9 * i);
      });
      const ram = new Uint32Array(digits);
      m.copyMemory(m.memSlot('cpu.ram'), ram);
      out.set(ram, 9 * STEPS);
    });
    const items = digests(results).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      return { id: UNITS[k].id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of opcodes', items };
  },
};
