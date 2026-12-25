// Rockwell's PPS-4/1 processors (machines/pps41) against MAME's (src/devices/cpu/pps41, BSD-3-Clause) at MAME_REVISION. The corpus is
// UGM's own: this file makes it from a pseudo-random sequence. A unit is one of the five chips and the 16 opcodes of one high
// digit. It runs twice from a reset, with other digits in the RAM. Each run gives the processor STEPS instructions, whatever the address, every
// second one of the unit's opcodes, with other levels of its pins. After each are compared the address of the next, the places on the
// stack, all registers, what is passed over, the pins that the chip drives, and the tone, and at the end the RAM. The logic array of the segments
// has numbers of no meaning.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/pps41-oracle.cpp; test/pps41.test.ts compiles MAME's
// at that revision (fetched at test time, never stored here), and requires that it gives exactly these hashes. The check runs
// the corpus on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const FILE = 'machines/pps41/pps41.ugm';
export const STEPS = 3000;
const RECORD = 19;
export const SIZE = RECORD * STEPS + 128; // the bytes of a run's result
const CHIPS = ['MM75', 'MM76EL', 'MM78', 'MM77LA', 'MM78LA'];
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

type Step = [opcode: number, p: number, dio: number, more: number, rio: number]; // `more`: DIO9 to DIO12, INT0, INT1 and DATAI
export type Run = { model: number; ram: number[]; steps: Step[] };
export const runs: readonly Run[] = UNITS.flatMap(({ model, high }, unit) => [0, 1].map((again): Run => {
  const next = sequence((2 * unit + again + 1) * 0x9e3779b1);
  for (let i = 0; i < 8; i++) next(2);
  return { model, ram: Array.from({ length: 128 }, () => next(16)), steps: Array.from({ length: STEPS }, (_, i): Step => [i % 2 ? 16 * high + next(16) : next(256), next(256), next(256), next(128), next(256)]) };
}));

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its two results.
export const MAME_SAW: readonly string[] = [
  '61601302f580e918', 'bf1877af4f07f0d5', '164c16be3c2551c2', '7e689c6d1cc334cb', 'e50a515cbaa0cca0', '13ff04243734543c',
  'b84a0cf0a1e8d234', '16d746a8f2b32d3b', '027849e9511d392e', 'a4a7b7cb83ca5fdd', '964fb997b88df313', '7bd7299684c5fcdd',
  'f6012c84be658905', '2c63bc598a8d03df', '7a280f2a25a67df5', '4a41a1a1b251e7a0', '17dfa9a81b53e279', 'bcb7c594dfd726d0',
  '9a6bf4c6a82c7278', '79c4a3d11cbd12d0', '3190d30e7400c09a', '8bf25494d4cab174', '93ff4482fb5d71e9', '45a484dc8e30150f',
  'bac3efb52014a08a', '52a7512f5fe9e608', 'f649bebde4600a9d', '838b8d83ba5adc55', 'e4df8a63fab6fc27', '9aca82e29c75d295',
  'd3598e811e36197d', '16116a4035fcaa5c', '16ba4b025ee92d1d', '42a4a3038c0aa592', 'c94cda80f4e2b1aa', 'baa70eb7199605af',
  'b26f3895b94265a6', '65ad29f093ce56b9', '1691a3404852b8a8', 'a33da50fb3c1254a', 'd3d5cc474f3f999c', '88b3fcc127675224',
  '8e9764ccde4712e3', '184eb7f8ce3f9f80', '64bccbe1396b1575', '9f5d053274b14177', '00a244d97395a123', '86ff4056d30d65f2',
  'a60ae600c41b6396', '4d0e717b2066c922', 'b7c7762f66f8a07c', '3a4dea05d4f423bf', 'a7db003b5d99adbc', '530aedffbea414f2',
  '35da78507db867cf', '47c6546a826f8ae6', '1f2a0289d430f7b1', 'db6dda1eeec40bd8', '83c843a742708946', '2cd16b95e82f769e',
  '56a9e2758bcff34f', '711c7a8a080d762e', '86104a700c7f86f5', '3df8e98debdbd1c8', 'a7ee53249e909a8d', '76015ae15ad5a060',
  '8cd66e6c980e836e', '1aff63d9cc823831', '3bd4717c8c7bcb68', 'ea65b1f2b7417f1d', 'ed899020c55c22ce', '3381481ea262af36',
  '212e3f9d72a5fcd2', 'e1c3e4d5de89aa86', '7391997337370a05', 'ca1ca210e1bb35b3', '67b0ba271e7b7305', 'fc89a7a02154459a',
  '527023249e642ea2', '577f37ea1b488db6',
];
export const digests = (results: Uint8Array): string[] => UNITS.map((_, k) => sha256(results.subarray(2 * k * SIZE, 2 * (k + 1) * SIZE)).slice(0, 16));

const isThere = (model: number, at: number): boolean => (model < 2 ? at < 48 : model !== 3 || at < 64 || (at & 31) < 8 || (at & 31) >> 3 === 2);
const array = (model: number, inputs: number): number => (Math.imul(inputs + 1, 0x9e3779b1) >>> 3) & (model < 2 ? 0xff : model === 3 ? 0x3ff : 0xfffffff);

export const resultsOf = async (env: Pick<CheckEnv, 'text'>): Promise<Uint8Array> => {
  const sources = [{ file: FILE, text: await env.text(FILE) }];
  const chips = CHIPS.map((_, model) => wasm(elaborate(sources, `pps41(MODEL = ${model})`)));
  const results = new Uint8Array(runs.length * SIZE);
  runs.forEach((run, k) => {
    const m = chips[run.model];
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(m.memSlot('ram'), Uint32Array.from(run.ram, (v, at) => (isThere(run.model, at) ? v : 0)));
    const reg = (n: string): number => Number(m.reg(n));
    const [older, tone] = [run.model < 2, run.model > 2];
    m.setInput('int0', 1n);
    m.setInput('int1', 1n);
    m.setInput('reset', 1n);
    m.settle();
    m.clock();
    m.setInput('reset', 0n);
    const out = results.subarray(k * SIZE, (k + 1) * SIZE);
    run.steps.forEach(([opcode, p, dio, more, rio], i) => {
      m.setInput('rom', BigInt(opcode));
      m.setInput('p', BigInt(p));
      m.setInput('dio_in', BigInt(dio | (more & 15) << 8));
      m.setInput('int0', BigInt(more >> 4 & 1));
      m.setInput('int1', BigInt(more >> 5 & 1));
      m.setInput('sdi', BigInt(more >> 6));
      m.setInput('rio_in', BigInt(rio));
      m.settle();
      m.setInput('segments', BigInt(array(run.model, Number(m.signal('digit')))));
      do { m.settle(); m.clock(); } while (reg('second') === 1);
      const [pc, sa, sb, d, r] = [reg('pc'), reg('sa'), older ? 0 : reg('sb'), reg('pins_d'), reg('pins_r')];
      out.set([pc & 255, pc >> 8, sa & 255, sa >> 8, sb & 255, sb >> 8, reg('a') | reg('x') << 4, reg('s') | reg('c') << 4 | reg('c_seen') << 5 | reg('skip') << 6, reg('b'), reg('place'), reg('passing'),
        d & 255, d >> 8, r & 255, r >> 8, reg('flags') | reg('pulse') << 2 | (tone ? reg('speaker') << 3 : 0), ...(tone ? [reg('period'), reg('count'), reg('tone') | reg('turn') << 1] : [0, 0, 0])], RECORD * i);
    });
    const ram = new Uint32Array(128);
    m.copyMemory(m.memSlot('ram'), ram);
    out.set(ram, RECORD * STEPS);
  });
  return results;
};

export const pps41Mame: Check = {
  id: 'pps41-mame',
  machine: 'pps41',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await resultsOf(env)).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      return { id: UNITS[k].id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of opcodes', items };
  },
};
