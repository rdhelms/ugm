// Rockwell's B6000 and B6100 (machines/b6000) against MAME's (src/devices/cpu/rw5000, BSD-3-Clause) at MAME_REVISION. The corpus is
// UGM's own: this file makes it from a pseudo-random sequence. A unit is one of the two chips and the 16 opcodes of one high
// digit. It runs twice from a reset, with other digits in the RAM. Each run gives the processor STEPS instructions, whatever
// the address, every second one of the unit's opcodes, with other levels of its pins. After each are compared the address of the next, the
// place on the stack and whether it is used, the accumulator, the carry, the skip, B, the digit that it points to, the strobe, the segments and
// the speaker, and at the end the RAM.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/b6000-oracle.cpp; test/b6000.test.ts compiles MAME's
// at that revision (fetched at test time, never stored here), and requires that it gives exactly these hashes. The check runs
// the corpus on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const FILE = 'machines/b6000/b6000.ugm';
export const STEPS = 3000;
const RECORD = 10;
export const SIZE = RECORD * STEPS + 64; // the bytes of a run's result
const CHIPS = ['B6000', 'B6100'];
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

type Step = [opcode: number, pins: number];
export type Run = { model: number; ram: number[]; steps: Step[] };
export const runs: readonly Run[] = UNITS.flatMap(({ model, high }, unit) => [0, 1].map((again): Run => {
  const next = sequence((2 * unit + again + 1) * 0x9e3779b1);
  for (let i = 0; i < 8; i++) next(2);
  return { model, ram: Array.from({ length: 64 }, () => next(16)), steps: Array.from({ length: STEPS }, (_, i): Step => [i % 2 ? 16 * high + next(16) : next(256), next(256)]) };
}));

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its two results.
export const MAME_SAW: readonly string[] = [
  '7805a777697048e6', '16d5cc835288f168', 'be3722985adcba80', '9dcfe541fba07eac', '0c2c75fe97deb88a', '74ac18cf72b60f40',
  '68e88c4fff95174f', '390a4d69bc21c346', 'bddc092752885252', '88e1422ab928ab64', '38a42580bbd64c6e', '18d8dc6c714bbd3d',
  '1fb9c246db133890', 'f23cf2b2ebfe710e', '9eddbba3ce617cba', 'a604f2da778f0bb7', '18d926892693ea3c', 'cabde72330973f96',
  '996a750476a13d74', '34782345a51ff594', 'e5096e4c1e2c5d77', 'c2a4c3f5e371f43e', 'e8cae936675ce79e', 'e35ccbceb2601f6d',
  'd4b9c87e231515ef', '3820b14fb7bdf9ef', '3ce19e810be955cc', 'fce816c449687016', 'de2acc460a93f0c5', 'df1bd6191ea7e5f8',
  '6bc952f50840bf87', '7ec627d4ab589284',
];
export const digests = (results: Uint8Array): string[] => UNITS.map((_, k) => sha256(results.subarray(2 * k * SIZE, 2 * (k + 1) * SIZE)).slice(0, 16));

const isThere = (model: number, at: number): boolean => (at & 15) < (model === 0 && at >= 16 ? 11 : 12);

export const resultsOf = async (env: Pick<CheckEnv, 'text'>): Promise<Uint8Array> => {
  const sources = [{ file: FILE, text: await env.text(FILE) }];
  const chips = CHIPS.map((_, model) => wasm(elaborate(sources, `b6000(MODEL = ${model})`)));
  const results = new Uint8Array(runs.length * SIZE);
  runs.forEach((run, k) => {
    const m = chips[run.model];
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(m.memSlot('ram'), Uint32Array.from(run.ram, (v, at) => (isThere(run.model, at) ? v : 0)));
    const reg = (n: string): number => Number(m.reg(n));
    m.setInput('reset', 1n);
    m.settle();
    m.clock();
    m.setInput('reset', 0n);
    const out = results.subarray(k * SIZE, (k + 1) * SIZE);
    run.steps.forEach(([opcode, pins], i) => {
      m.setInput('rom', BigInt(opcode));
      m.setInput('kb', BigInt(pins & 15));
      m.setInput('din', BigInt(pins >> 4));
      m.settle();
      m.clock();
      const [pc, s, strobe, segments, c] = [reg('pc'), reg('s'), reg('strobe'), reg('segments'), reg('c')];
      out.set([pc & 255, pc >> 8 | reg('in_subroutine') << 2 | reg('skip') << 3 | c << 4 | (run.model ? c : reg('speaker')) << 5, s & 255, s >> 8 | reg('a') << 4, reg('bl') | reg('bu') << 4, reg('place'),
        strobe & 255, strobe >> 8, segments & 255, segments >> 8], RECORD * i);
    });
    const ram = new Uint32Array(64);
    m.copyMemory(m.memSlot('ram'), ram);
    out.set(ram, RECORD * STEPS);
  });
  return results;
};

export const b6000Mame: Check = {
  id: 'b6000-mame',
  machine: 'b6000',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await resultsOf(env)).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      return { id: UNITS[k].id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of opcodes', items };
  },
};
