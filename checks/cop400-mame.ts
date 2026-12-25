// National Semiconductor's COP410L, COP420 and COP444L (machines/cop400) against MAME's (src/devices/cpu/cop400, BSD-3-Clause) at
// MAME_REVISION. The corpus is UGM's own: this file makes it from a pseudo-random sequence. A unit is one of the three chips and
// the 16 opcodes of one high digit. It runs twice from a reset, with other digits in the RAM. Each run gives the processor
// STEPS cycles, whatever the address, every second byte one of the unit's opcodes, with other levels of its pins. After each are
// compared the address of the next, the places on the stack, all registers, the skip, the latches of the pins IN and of
// the timer, and the ports, and at the end the RAM. Where the two are meant to differ, test/cop400-oracle.cpp says so.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/cop400-oracle.cpp; test/cop400.test.ts compiles MAME's
// at that revision (fetched at test time, never stored here), and requires that it gives exactly these hashes. The check runs
// the corpus on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const FILE = 'machines/cop400/cop400.ugm';
export const STEPS = 3000;
const RECORD = 17;
export const SIZE = RECORD * STEPS + 128; // the bytes of a run's result
const CHIPS = ['COP410L', 'COP420', 'COP444L'];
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

type Step = [byte: number, l: number, g: number, in_pins: number]; // SI is in bit 4 of `g`, CKO in bit 4 of `in_pins`
export type Run = { model: number; ram: number[]; steps: Step[] };
export const runs: readonly Run[] = UNITS.flatMap(({ model, high }, unit) => [0, 1].map((again): Run => {
  const next = sequence((2 * unit + again + 1) * 0x9e3779b1);
  for (let i = 0; i < 8; i++) next(2);
  return { model, ram: Array.from({ length: 128 }, () => next(16)), steps: Array.from({ length: STEPS }, (_, i): Step => [i % 2 ? 16 * high + next(16) : next(256), next(256), next(32), next(32)]) };
}));

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its two results.
export const MAME_SAW: readonly string[] = [
  '86012ea8827c9840', '54be87798d818c0f', '6db77c601b3b114e', 'fb13ed8ff1b1b6b2', '58d45cfe5189357f', '9dbe7315c27de85b',
  '08a2e501b35ac620', '334d602c3c21716f', '062ce4cfd8341ad3', 'd00da5dfedf64228', '947a78de61c1d012', '98fac4b381ca7d90',
  '17b9e5631be3e575', '89f4c2a6e96d13d7', 'ffdfe31ecb9a7c8e', '9f9144e879acf167', '5465faf39c4f3136', 'ed2b219232b8361f',
  '3a3ab1ae03682cd8', '53a1e1f1d8932333', '04387d68298254fb', '1f3f8f0217ffa529', '54f50934476c6afc', 'a3aaa64c9e4a4198',
  '2d45f62c3c4c08a3', 'cc81ed53407d0448', 'f322c17b4b112c66', 'ecc1276383d391bb', 'd13364351703471c', 'f64d65c46f718e63',
  '5b469f5060abab72', '04b18eb9032d861d', 'be6c3f8235260f85', '1dfcfc064474ca28', 'c9bb7cbb5d7bd40b', 'be9f9503b44280bb',
  '53611b992afc1efb', 'ac4e98e86cab02b9', 'ac28523c0d5564bd', 'e432d73da62823f5', '7afe15114249f311', 'bc17f79a57623aa6',
  '301fafafae5f1abb', 'a32ca2d94ee06139', '66baf5c0da038bd4', '4dfdc9d828a09aaa', '8e7baf403352df72', '5a1250dec9db26de',
];
export const digests = (results: Uint8Array): string[] => UNITS.map((_, k) => sha256(results.subarray(2 * k * SIZE, 2 * (k + 1) * SIZE)).slice(0, 16));

const PLACES = [0x37, 0x3f, 0x7f]; // which bits of the RAM's address the chip has

export const resultsOf = async (env: Pick<CheckEnv, 'text'>): Promise<Uint8Array> => {
  const sources = [{ file: FILE, text: await env.text(FILE) }];
  const chips = CHIPS.map((_, model) => wasm(elaborate(sources, `cop400(MODEL = ${model})`)));
  const results = new Uint8Array(runs.length * SIZE);
  runs.forEach((run, k) => {
    const m = chips[run.model];
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(m.memSlot('ram'), Uint32Array.from(run.ram, (v, at) => ((at & ~PLACES[run.model]) === 0 ? v : 0)));
    const reg = (n: string): number => Number(m.reg(n));
    m.setInput('clock_enable', 1n);
    m.setInput('reset', 1n);
    m.settle();
    m.clock();
    m.setInput('reset', 0n);
    const out = results.subarray(k * SIZE, (k + 1) * SIZE);
    run.steps.forEach(([byte, l, g, pins], i) => {
      m.setInput('rom', BigInt(byte));
      m.setInput('l_in', BigInt(l));
      m.setInput('g_in', BigInt(g & 15));
      m.setInput('si', BigInt(g >> 4));
      m.setInput('in_pins', BigInt(pins & 15));
      m.setInput('cko', BigInt(pins >> 4));
      m.settle();
      m.clock();
      m.setReg('en', BigInt(reg('en') & 13));
      const [pc, sa, sb, sc] = [reg('pc'), reg('sa'), reg('sb'), run.model === 0 ? 0 : reg('sc')];
      out.set([pc & 255, pc >> 8, sa & 255, sa >> 8, sb & 255, sb >> 8, sc & 255, sc >> 8, reg('a'), reg('br') << 4 | reg('bd'), reg('c') | reg('skl') << 1 | reg('skip') << 2 | reg('serial') << 3 | (run.model === 0 ? 0 : reg('overflow') << 4),
        reg('en'), reg('q'), reg('port_g'), reg('port_d'), reg('sio'), run.model === 0 ? 0 : reg('il')], RECORD * i);
    });
    const ram = new Uint32Array(128);
    m.copyMemory(m.memSlot('ram'), ram);
    out.set(ram, RECORD * STEPS);
  });
  return results;
};

export const cop400Mame: Check = {
  id: 'cop400-mame',
  machine: 'cop400',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await resultsOf(env)).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      return { id: UNITS[k].id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of opcodes', items };
  },
};
