// The SM510, SM511, SM512 and SM5A (machines/sm510, root sm510_bench) against MAME's (src/devices/cpu/sm510, BSD-3-Clause) at
// MAME_REVISION. The corpus is UGM's own: this file makes it from a pseudo-random sequence. A unit is one of the four chips
// and the 16 opcodes of one high digit. It runs twice from a reset, with other digits in the RAM and another melody; the SM510 once
// with its sounding pins R and once with plain ones. Each run gives the processor STEPS instructions, whatever the
// address, every second one of the unit's opcodes, with other levels of the pins K, BA and B, and waits a machine cycle in
// place of an instruction while the chip is halted. After each are compared the address of the next, the stack, A, BL, BM, BP,
// the carry, the skip, the halt and the other flags, the pins S and R, the divider and 16 of the segments, and at the end
// the RAM. MAME does an instruction's work as it begins and lets its time pass after it: the driver gives MAME's divider the
// steps up to the instruction's last byte before the work, and the others after it.
//
// Each unit has the SHA-256 of this as MAME gives it, driven by test/sm510-oracle.cpp; test/sm510.test.ts compiles MAME's
// at that revision (fetched at test time, never stored here), and requires that it gives exactly these hashes. The check runs
// the corpus on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/sm510/bench.ugm', 'machines/sm510/sm510.ugm'];
export const STEPS = 3000;
const RECORD = 14;
export const SIZE = RECORD * STEPS + 128; // the bytes of a run's result
const CHIPS = ['SM510', 'SM511', 'SM512', 'SM5A'];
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

export type Run = { model: number; direct: number; ram: number[]; melody: number[]; steps: [opcode: number, second: number, pins: number][] };
export const runs: readonly Run[] = UNITS.flatMap(({ model, high }, unit) => [0, 1].map((direct): Run => {
  const next = sequence((2 * unit + direct + 1) * 0x9e3779b1);
  for (let i = 0; i < 8; i++) next(2);
  const second = (opcode: number): number => (model === 3 && opcode === 0x5e ? 4 * next(2) : (model === 1 || model === 2) && opcode === 0x60 ? 0x30 + next(8) : next(256));
  return {
    model, direct, ram: Array.from({ length: 128 }, () => next(16)), melody: Array.from({ length: 256 }, () => next(64)),
    steps: Array.from({ length: STEPS }, (_, i) => {
      const opcode = i % 2 ? 16 * high + next(16) : next(256);
      return [opcode, second(opcode), next(64)];
    }),
  };
}));

// What MAME gives for each unit: the first 8 bytes, in hexadecimal digits, of the SHA-256 of its two results.
export const MAME_SAW: readonly string[] = [
  '863439be3d401de2', '25020eae41544a7f', '6a3e14f3b597b2e6', '0b5686f657ce2723', 'bbde6e8c663f59ca', 'd365cc1c0fedac7e',
  '1662d9932f1f0f56', '7e23de839fd0a15f', '23481f98475300bf', '562f8b7db02bd16d', 'dcf4a2cfd5647321', '3a7934e6289a3782',
  'e0650aed0497ebef', '22f8cee41472ed62', '5e348ef824889d8e', 'd144cbbd62de5da4', 'b97522cb8ce2e06c', '3ed394101d8dc1af',
  '2e15512051c6409c', 'd4f97fc0ce671c76', 'a8433f8588826573', 'cac91b4fded3093d', '7650afe430e80430', '689991d3d10b1ac3',
  '69cbaf6fa356e6a2', '0fc8b829197eb48e', '166a507392d0c737', '00d42125a025323f', 'e86927b024fe7146', 'f4ffaef2f4438599',
  '8ca15fabc7cb7575', '990cd6b60ac9e070', 'f4a9f2076f2f0c32', '778665635c4baaf8', '275edc9248a3e57c', '1ea910667bfe6429',
  'd879ef02457d06dd', '7dd0b96e5bfaee86', '0a6036d273ad7dbb', 'e79ce9516f868687', '7beff1a330987cd6', '07aa059d37638261',
  '03964e7dba64d91b', '4b4078126f23928e', '3f3b1d4b3596a843', '63861a8e3f43fd05', 'facc2f987118b247', '2578f6131d98b9b3',
  '55322b0c4bbf54d4', '62161fdd0d360cbd', '1bc9083e4d29627d', '51864ea590f2841f', '87f68716b25e9f39', 'd6194bc5e65d70c8',
  'dd3f7130e49e891d', 'f93eb51832aa8044', 'a7c72721cda12767', '433a3648fc17ba10', '0ba131b2cf91964b', '150ff160aff9bb2d',
  '041dedc5f6da9b54', '23dbdc069acf8611', '95f073f5e70a5502', '6a4ac2c36fa74c60',
];
export const digests = (results: Uint8Array): string[] => UNITS.map((_, k) => sha256(results.subarray(2 * k * SIZE, 2 * (k + 1) * SIZE)).slice(0, 16));

export const resultsOf = async (env: Pick<CheckEnv, 'text'>): Promise<Uint8Array> => {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const chips = CHIPS.map((_, model) => wasm(elaborate(sources, `sm510_bench(MODEL = ${model})`)));
  const results = new Uint8Array(runs.length * SIZE);
  runs.forEach((run, k) => {
    const m = chips[run.model];
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(m.memSlot('cpu.ram'), Uint32Array.from(run.ram));
    m.setInput('direct', BigInt(run.direct));
    const signal = (n: string): number => Number(m.signal(`cpu.${n}`));
    const reg = (n: string): number => Number(m.reg(`cpu.${n}`));
    const tick = (): void => {
      if (run.model === 1 || run.model === 2) m.setInput('note', BigInt(run.melody[reg('place')]));
      m.settle();
      m.clock();
    };
    m.setInput('reset', 1n);
    m.clock();
    m.setInput('reset', 0n);
    const out = results.subarray(k * SIZE, (k + 1) * SIZE);
    run.steps.forEach(([opcode, second, pins], i) => {
      m.setInput('k', BigInt(pins & 15));
      m.setInput('ba', BigInt((pins >> 4) & 1));
      m.setInput('b', BigInt((pins >> 5) & 1));
      m.setInput('asked', BigInt(i & 15));
      m.setInput('rom', BigInt(opcode));
      tick();
      m.setInput('rom', BigInt(second));
      while (reg('wait') !== 0 || reg('state') !== 0) tick();
      m.settle();
      const [pc, stack, divider, segments] = [reg('pc'), reg('stack'), reg('divider'), signal('segments')];
      const flags = reg('carry') | reg('skip') << 1 | reg('halted') << 2 | reg('second') << 3 | (run.model === 3 ? reg('within') << 4 | reg('cb') << 5 | reg('dot') << 6 : reg('off') << 4);
      out.set([pc & 255, pc >> 8, stack & 255, (stack >> 8) & 255, stack >> 16, reg('acc') | reg('bl') << 4, reg('bm') | reg('bp') << 4, flags,
        signal('s'), signal('r'), divider & 255, divider >> 8, segments & 255, segments >> 8], RECORD * i);
    });
    const ram = new Uint32Array(128);
    m.copyMemory(m.memSlot('cpu.ram'), ram);
    out.set(run.model < 3 ? ram : ram.map((_, at) => ram[(at >= 0x40 ? 0x40 : at & 0x30) | Math.min(at & 15, 12)]), RECORD * STEPS);
  });
  return results;
};

export const sm510Mame: Check = {
  id: 'sm510-mame',
  machine: 'sm510',
  async run(env: CheckEnv): Promise<CheckResult> {
    const items = digests(await resultsOf(env)).map((got, k): ItemResult => {
      const ok = got === MAME_SAW[k];
      return { id: UNITS[k].id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: this.id, unit: 'group of opcodes', items };
  },
};
