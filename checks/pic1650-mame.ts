// General Instrument's PIC1655 and PIC1650 (machines/pic1650) against MAME's (src/devices/cpu/pic16c5x, BSD-3-Clause) at MAME_REVISION.
// The corpus is UGM's own: this file makes it from a pseudo-random sequence. A unit is one of the two chips and the 256 instructions
// of one high digit. It runs twice from a reset, with other values in the RAM. Each run gives the processor STEPS
// instructions, whatever the address, every second one of the unit's, with other levels of its pins, and RTCC falls in some cycles. After
// each are compared the address of the next, the return addresses, all registers, the ports and the number of cycles, and at the end the RAM.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/pic1650-oracle.cpp; test/pic1650.test.ts compiles MAME's
// at that revision (fetched at test time, never stored here), and requires that it gives exactly these hashes. The check runs
// the corpus on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const FILE = 'machines/pic1650/pic1650.ugm';
export const STEPS = 2000;
const RECORD = 15;
export const SIZE = RECORD * STEPS + 32; // the bytes of a run's result
const CHIPS = ['PIC1655', 'PIC1650'];
const UNITS = CHIPS.flatMap((chip, model) => Array.from({ length: 16 }, (_, high) => ({ id: `${chip}, ${high.toString(16).toUpperCase()}00 to ${high.toString(16).toUpperCase()}FF`, model, high })));

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

type Step = { instruction: number; pins: number[]; falls: number }; // falls: bit n is the instruction's cycle n
export const runs: readonly { model: number; ram: number[]; steps: Step[] }[] = UNITS.flatMap(({ model, high }, unit) => [0, 1].map((again) => {
  const next = sequence((2 * unit + again + 1) * 0x9e3779b1);
  for (let i = 0; i < 8; i++) next(2);
  return {
    model, ram: Array.from({ length: 32 }, () => next(256)),
    steps: Array.from({ length: STEPS }, (_, i): Step => ({ instruction: i % 2 ? 256 * high + next(256) : next(4096), pins: [next(256), next(256), next(256), next(256)], falls: next(8) })),
  };
}));

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its two results.
export const MAME_SAW: readonly string[] = [
  '7c0b8e452cfabb84', 'f60d43ebf2b0fade', '9c75a493a5b1e712', 'acf157d3172113c0', '884304284893e09c', '256bd2ae0b5d2634',
  '44db8bc428b6ba71', 'a0ad2634aafd6809', '8ad4eb189c32718b', '6cd87431cb6f38b2', '66ca51ae6f150bdc', 'fd337b9aa5fbec38',
  'f726e20f4a317f27', '529ce80fa2351bfa', 'a63f8ea1803a71e7', '952f1e5e2ddddf89', 'a23262f7727b264e', '2894028c33b48b4f',
  '88c4be93e15a177f', '2b40b4f9f42a3830', '9563e9ed678142f5', '64ed7c17ec269d66', '13e5238f5a93fd60', '0417e8e2ed15e45a',
  '3d359d91f349b0ba', 'bb60ad6e3c54c89a', '72a4b232a80d25e1', '8d9f2a309e7463ea', '2b98d1d6c3025521', '0313c8b2b2c413c8',
  'b30df42f3e5e108c', 'bc1f83452c263446',
];
export const digests = (results: Uint8Array): string[] => UNITS.map((_, k) => sha256(results.subarray(2 * k * SIZE, 2 * (k + 1) * SIZE)).slice(0, 16));

export const resultsOf = async (env: Pick<CheckEnv, 'text'>): Promise<Uint8Array> => {
  const sources = [{ file: FILE, text: await env.text(FILE) }];
  const chips = CHIPS.map((_, model) => wasm(elaborate(sources, `pic1650(MODEL = ${model})`)));
  const results = new Uint8Array(runs.length * SIZE);
  runs.forEach((run, k) => {
    const m = chips[run.model];
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(m.memSlot('ram'), Uint32Array.from(run.ram, (v, at) => (at < 8 + run.model ? 0 : v)));
    const reg = (n: string): number => Number(m.reg(n));
    m.setInput('clock_enable', 1n);
    m.setInput('reset', 1n);
    m.settle();
    m.clock();
    m.setInput('reset', 0n);
    const out = results.subarray(k * SIZE, (k + 1) * SIZE);
    run.steps.forEach(({ instruction, pins, falls }, i) => {
      m.setInput('rom', BigInt(instruction));
      ['a_in', 'b_in', 'c_in', 'd_in'].forEach((name, p) => m.setInput(name, BigInt(pins[p])));
      let cycles = 0;
      do {
        m.setInput('fell', BigInt((falls >> cycles) & 1));
        m.settle();
        m.clock();
        cycles++;
      } while (reg('waits') !== 0);
      const addresses = ['pc', 'top', 'below'].map(reg).flatMap((v) => [v & 255, v >> 8]);
      out.set([...addresses, reg('w'), 0xf8 | reg('flags'), reg('chosen'), ...['counter', 'port_a', 'port_b', 'port_c', 'port_d'].map(reg), cycles], RECORD * i);
    });
    const ram = new Uint32Array(32);
    m.copyMemory(m.memSlot('ram'), ram);
    out.set(ram, RECORD * STEPS);
  });
  return results;
};

export const pic1650Mame: Check = {
  id: 'pic1650-mame',
  machine: 'pic1650',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await resultsOf(env)).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      return { id: UNITS[k].id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of instructions', items };
  },
};
