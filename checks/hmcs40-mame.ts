// The HMCS43, HMCS44A and HMCS45A (machines/hmcs40, root hmcs40_bench) against MAME's HD38750, HD38800 and HD38820
// (src/devices/cpu/hmcs40, BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes it from a pseudo-random
// sequence. A unit is one of the three chips and 64 opcodes that follow one another. It runs twice from a reset, with other digits in the RAM.
// Each run gives the processor STEPS instructions, whatever the address, every second one of the unit's opcodes, with other
// levels of its pins and another word where P looks. After each are compared the address of the next, the last place on the
// stack, A, B, X, Y, SPX, SPY, the status, the carry, the timer, the interrupts' requests and masks, the pins R and D, and the machine
// cycles that it took, and at the end the RAM.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/hmcs40-oracle.cpp; test/hmcs40.test.ts compiles MAME's
// at that revision (fetched at test time, never stored here), and requires that it gives exactly these hashes. The check runs
// the corpus on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/hmcs40/bench.ugm', 'machines/hmcs40/hmcs40.ugm'];
export const STEPS = 3000;
const RECORD = 17;
export const SIZE = RECORD * STEPS + 160; // the bytes of a run's result
const CHIPS = ['HMCS43', 'HMCS44A', 'HMCS45A'];
const hex = (v: number): string => v.toString(16).toUpperCase().padStart(3, '0');
const UNITS = CHIPS.flatMap((chip, model) => Array.from({ length: 16 }, (_, high) => ({ id: `${chip}, ${hex(64 * high)} to ${hex(64 * high + 63)}`, model, high })));

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

type Step = [opcode: number, pattern: number, r: number, d: number, interrupts: number];
export type Run = { model: number; ram: number[]; steps: Step[] };
export const runs: readonly Run[] = UNITS.flatMap(({ model, high }, unit) => [0, 1].map((again): Run => {
  const next = sequence((2 * unit + again + 1) * 0x9e3779b1);
  for (let i = 0; i < 8; i++) next(2);
  return {
    model, ram: Array.from({ length: 160 }, () => next(16)),
    steps: Array.from({ length: STEPS }, (_, i): Step => [i % 2 ? 64 * high + next(64) : next(1024), next(1024), next(65536) * 65536 + next(65536), next(65536), next(4)]),
  };
}));

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its two results.
export const MAME_SAW: readonly string[] = [
  '8a9af63d0de1e6bd', '72dbf3f521a2ba37', '90e2ec864486ceb3', '91becbb661084a04', '61cdcce5c567804f', '9d3d4538d41563cc',
  'ab36c59fef3dd24e', '36db0f534beb5532', '61cb775a7493480a', 'ea3c56a539a7abbe', 'eee1b28cee4a5ffd', 'f0ca001be1ea89c0',
  'a9349f220128cd24', 'f96df0aa44ffc44b', '0332fdba42349919', 'b120d96a24c5abb8', '01bac69b9583cab9', '10d05050eab17448',
  'f8c23737cb73e145', 'cfd6c71b134b760d', '898ad0da8fbb6e7b', '055ee7b6da92ce2d', '9477f133d0e355d6', 'adb53183fe12e0e1',
  'ac90cb9271374e9c', '3878b7154abb241e', '1adf5a99dbb4ab6d', '75d324b98dbab983', '25a7f2db95ba7793', '203f702b2ee72a5b',
  '3fc1719034df81bf', 'a8f6411d99749e9e', '273480246a7d41dc', 'c5fd32f544d145bb', '1429cee6726a6f84', 'fb65374c7ea36137',
  'eb0e5dd17b50c4f0', 'c0b0bac90e60d6f5', 'ad9b8d998fefd01a', 'adc874dd0e906a02', 'bf5a3cc567157fd4', '485198b4c2ec5c21',
  '062e0c1f8b610038', 'd1f88bb7db786327', '5aecd5bcf493dff3', '0456f7c7fefb3e2b', '071787a0ffeac856', '001817c9036f27e1',
];
export const digests = (results: Uint8Array): string[] => UNITS.map((_, k) => sha256(results.subarray(2 * k * SIZE, 2 * (k + 1) * SIZE)).slice(0, 16));

export const resultsOf = async (env: Pick<CheckEnv, 'text'>): Promise<Uint8Array> => {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const chips = CHIPS.map((_, model) => wasm(elaborate(sources, `hmcs40_bench(MODEL = ${model})`)));
  const results = new Uint8Array(runs.length * SIZE);
  runs.forEach((run, k) => {
    const m = chips[run.model];
    const digits = run.model === 0 ? 80 : 160;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(m.memSlot('cpu.ram'), Uint32Array.from(run.ram, (v, at) => (at < digits ? v : 0)));
    const reg = (n: string): number => Number(m.reg(`cpu.${n}`));
    m.setInput('int0', 0n);
    m.setInput('int1', 0n);
    m.setInput('reset', 1n);
    m.settle();
    m.clock();
    m.setInput('reset', 0n);
    const out = results.subarray(k * SIZE, (k + 1) * SIZE);
    run.steps.forEach(([opcode, pattern, r, d, interrupts], i) => {
      m.setInput('r_in', BigInt(r));
      m.setInput('d_in', BigInt(d));
      m.setInput('int0', BigInt(interrupts & 1));
      m.setInput('int1', BigInt(interrupts >> 1));
      let cycles = 0;
      do {
        m.setInput('rom', BigInt(reg('state') === 2 ? pattern : opcode));
        m.settle();
        m.clock();
        cycles++;
      } while (reg('state') !== 0);
      const [pc, stack, ports, pins] = [reg('pc'), Number(m.reg('cpu.stack') & 0x7ffn), reg('ports'), reg('pins')];
      out.set([pc & 255, pc >> 8, stack & 255, stack >> 8, reg('a') | reg('b') << 4, reg('x') | reg('spx') << 4, reg('y') | reg('spy') << 4,
        reg('s') | reg('c') << 1 | reg('cf') << 2 | reg('ie') << 3 | reg('iri') << 4 | reg('irt') << 5 | reg('if0') << 6 | reg('if1') << 7,
        reg('tf') | reg('tc') << 4, reg('prescaler'), cycles, ports & 255, (ports >>> 8) & 255, (ports >>> 16) & 255, ports >>> 24, pins & 255, pins >> 8], RECORD * i);
    });
    const ram = new Uint32Array(160);
    m.copyMemory(m.memSlot('cpu.ram'), ram);
    out.set(ram, RECORD * STEPS);
  });
  return results;
};

export const hmcs40Mame: Check = {
  id: 'hmcs40-mame',
  machine: 'hmcs40',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await resultsOf(env)).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      return { id: UNITS[k].id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of opcodes', items };
  },
};
