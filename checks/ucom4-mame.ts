// The uCOM-43, uPD557L and uCOM-44 (machines/ucom4, root ucom4_bench) against MAME's uPD553, uPD557L and uPD552
// (src/devices/cpu/ucom4, BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes it from a pseudo-random
// sequence. A unit is one of the three chips and the 16 opcodes of one high digit. It runs twice from a reset, with other digits in the
// RAM. Each run gives the processor STEPS instructions, whatever the address, every second one of the unit's opcodes, with other
// levels of its pins. After each are compared the address of the next, the last place on the stack, the accumulator, DPl, DPh, the
// carry, the skip and the other flags, the ports, and the machine cycles that it took, and at the end the RAM.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/ucom4-oracle.cpp; test/ucom4.test.ts compiles MAME's
// at that revision (fetched at test time, never stored here), and requires that it gives exactly these hashes. The check runs
// the corpus on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/ucom4/bench.ugm', 'machines/ucom4/ucom4.ugm'];
export const STEPS = 3000;
const RECORD = 12;
export const SIZE = RECORD * STEPS + 128; // the bytes of a run's result
const CHIPS = ['uCOM-43', 'uPD557L', 'uCOM-44'];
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

type Step = [opcode: number, second: number, pins: number, interrupt: number];
export type Run = { model: number; ram: number[]; steps: Step[] };
export const runs: readonly Run[] = UNITS.flatMap(({ model, high }, unit) => [0, 1].map((again): Run => {
  const next = sequence((2 * unit + again + 1) * 0x9e3779b1);
  for (let i = 0; i < 8; i++) next(2);
  return {
    model, ram: Array.from({ length: 128 }, () => next(16)),
    steps: Array.from({ length: STEPS }, (_, i): Step => [i % 2 ? 16 * high + next(16) : next(256), next(256), next(65536), next(2)]),
  };
}));

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its two results.
export const MAME_SAW: readonly string[] = [
  'f8d2964e49ee91ff', '680675c1012f33ea', '0660b38e23cd3adb', 'd1c0785b4d6e2e67', '8559f9d12292161c', 'a1656dbb97f3b162',
  'bbba09df56a4a1ad', 'e2f3e6652f9c5147', 'd0d482674706bd89', '4f5ba9ea039a9ba6', 'cbe95adc9c0ecc5d', 'c75842a2de2545a1',
  '81d2953b76223a82', '631d2a1032c4bf29', '5726538214bcc09b', '82d84a1d7ab0a89a', '1273faecd1c7f247', '5995fa4f894bfffe',
  'd9a8eecc8ea96f5f', '6a935a4726a3bf74', 'b7adcf0a9736a241', 'c15517b6d4c18f73', 'dac691a8a470b135', 'c02a5cb1603c8a66',
  '3f2104b648419ff1', '093a3e4464125599', 'a356b1c614082337', '743fa71b266bdf04', '2790a0da727419dd', '8395ccf9f6d6ce1e',
  'edb92a2502964058', '19be51269af051b4', '5228c3cf75d5c0c7', 'c6c5c4002b75df8e', '2a1840f67ae343ed', 'db11f909b92449e9',
  '6296c61755ac5cce', 'c62a07ab9be753e2', '991e223ca54d5ece', '3cf8d8f0f57dc573', '4388e28f40f18730', 'f2b930f1d7d7c8f9',
  '80950941863f2ff0', '7609d014af3ec9c2', 'd60feab81246441c', '68be301085f55ea6', '8df7774c32da02ca', '09ba89894ec5afb7',
];
export const digests = (results: Uint8Array): string[] => UNITS.map((_, k) => sha256(results.subarray(2 * k * SIZE, 2 * (k + 1) * SIZE)).slice(0, 16));

const isThere = (model: number, at: number): boolean => at < 0x40 || (model !== 2 && (at < 0x50 || at >= 0x70));

export const resultsOf = async (env: Pick<CheckEnv, 'text'>): Promise<Uint8Array> => {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const chips = CHIPS.map((_, model) => wasm(elaborate(sources, `ucom4_bench(MODEL = ${model})`)));
  const results = new Uint8Array(runs.length * SIZE);
  runs.forEach((run, k) => {
    const m = chips[run.model];
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(m.memSlot('cpu.ram'), Uint32Array.from(run.ram, (v, at) => (isThere(run.model, at) ? v : 0)));
    const reg = (n: string): number => Number(m.reg(`cpu.${n}`));
    m.setInput('int', 0n);
    m.setInput('reset', 1n);
    m.settle();
    m.clock();
    m.setInput('reset', 0n);
    const out = results.subarray(k * SIZE, (k + 1) * SIZE);
    run.steps.forEach(([opcode, second, pins, interrupt], i) => {
      m.setInput('pins', BigInt(pins));
      m.setInput('int', BigInt(interrupt));
      let cycles = 0;
      do {
        m.setInput('rom', BigInt(reg('state') === 2 ? second : opcode));
        m.settle();
        m.clock();
        cycles++;
      } while (reg('state') !== 0);
      const [pc, stack, ports] = [reg('pc'), Number(m.reg('cpu.stack') & 0x7ffn), reg('latches')];
      out.set([pc & 255, pc >> 8, stack & 255, stack >> 8, reg('acc') | reg('dpl') << 4, reg('dph') | reg('carry') << 4 | reg('saved') << 5 | reg('timer_f') << 6 | reg('int_f') << 7,
        reg('inte_f') | reg('skip') << 1, cycles, ports & 255, (ports >> 8) & 255, (ports >> 16) & 255, ports >> 24], RECORD * i);
    });
    const ram = new Uint32Array(128);
    m.copyMemory(m.memSlot('cpu.ram'), ram);
    out.set(ram, RECORD * STEPS);
  });
  return results;
};

export const ucom4Mame: Check = {
  id: 'ucom4-mame',
  machine: 'ucom4',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await resultsOf(env)).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      return { id: UNITS[k].id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of opcodes', items };
  },
};
