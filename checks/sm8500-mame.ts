// The SM85CPU (machines/sm8521, root sm8500_bench) against MAME's (src/devices/cpu/sm8500, BSD-3-Clause) at
// MAME_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A case is an
// instruction, or four in turn, with registers, flags, memory and perhaps an interrupt. Both processors run it to the
// start of the next instruction, and what is compared is the number of clocks, all of the processor's registers, and
// each byte outside that was written, with its address. The units are the opcodes in groups of eight; `four`, four
// instructions; and `interrupts`, an instruction or a halt with an interrupt before it, whose own clocks are not
// compared. Each has the SHA-256 of its cases as MAME gives them, driven by test/sm8500-oracle.cpp; test/sm8500.test.ts
// compiles MAME's at that revision (fetched at test time, never stored here) and requires that it gives exactly these
// hashes. The check runs the cases on the WebAssembly tier.
//
// No case has these, which MAME's does as its own code happens to, and the description otherwise:
// 5A with a pointer that goes up (MAME's writes the difference of its comparison to the pointer), and 5B but with a
// pointer that goes up (MAME's takes the byte at the address for another address). Nor has any a high byte of the stack pointer that is not used and is not 0, which MAME's clears when it comes into use; a
// stack on the processor's own registers; or a word pushed from where the stack is.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/sm8521/bench.ugm', 'machines/sm8521/sm8500.ugm'];
const CASES = 256; // of each unit
const REGISTERS = 264;
const WRITTEN = 12; // the most bytes outside that a case writes
export const SIZE = 13 + REGISTERS + 3 * WRITTEN;
export const UNITS: readonly string[] = [
  ...Array.from({ length: 32 }, (_, k) => `${(8 * k).toString(16).padStart(2, '0')} to ${(8 * k + 7).toString(16).padStart(2, '0')}`),
  'four', 'interrupts',
];

// The processor's registers with an address of their own, from which a case starts: the address and the description's name.
const STATES: readonly (readonly [number, string])[] = [
  [0x10, 'enable0'], [0x11, 'enable1'], [0x12, 'asked0'], [0x13, 'asked1'], [0x19, 'sys'], [0x1a, 'ckc'], [0x1c, 'sph'], [0x1d, 'spl'],
  [0x1e, 'state'], [0x1f, 'flags'],
];
export type Case = {
  steps: number; // instructions
  shift: number; // how far the image of the registers R0 and on is turned
  pc: number;
  request: number; // the interrupt that waits, or 15
  halted: number;
  states: number[]; // of STATES
  code: number[]; // at pc
};

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// The memory outside (65,536 bytes), and the registers (264). An interrupt's program is at 2000 and every 16 bytes from
// there, and does nothing.
export function images(): Uint8Array[] {
  const next = sequence(0x8500);
  const memory = Uint8Array.from({ length: 65536 }, () => next(256));
  for (let k = 0; k < 16; k++) {
    memory.set([0x20, k << 4], 0x1000 + 2 * k);
    memory[0x2000 + (k << 4)] = 0xff;
  }
  return [memory, Uint8Array.from({ length: REGISTERS }, () => next(256))];
}

const EDGES = [0, 1, 0x0f, 0x7f, 0x80, 0x99, 0xfe, 0xff];
const ASKS = [[0, 0], [0, 0x80], [0, 0x40], [0, 0x10], [0, 0x08], [0, 0x01], [1, 0x40], [1, 0x10], [1, 0x04]]; // bits of asked0 and asked1

// Instructions of three bytes, of two and of one that neither jump nor use the stack: ranges of opcodes.
const PLAIN: readonly (readonly [number, number, number])[] = [
  [0x40, 0x47, 3], [0x50, 0x57, 3], [0x60, 0x67, 3], [0x78, 0x7f, 3], [0x00, 0x0d, 2], [0xa0, 0xcf, 2], [0xfa, 0xfc, 1],
];

export function cases(unit: string): Case[] {
  const k = UNITS.indexOf(unit);
  const next = sequence((k + 1) * 0x9e3779b1);
  return Array.from({ length: CASES }, (): Case => {
    const interrupts = unit === 'interrupts';
    const states = STATES.map(() => next(256));
    if (!(states[4] & 0x40)) states[6] = 0;
    states[7] = 0x24 + next(0xdc);
    const request = interrupts ? 1 + next(10) : 15;
    if (interrupts && request < 9) {
      states[2 + ASKS[request][0]] |= ASKS[request][1];
      if (next(4) !== 0) {
        states[ASKS[request][0]] |= ASKS[request][1];
        states[9] |= 1;
      }
    }
    const byte = (): number => (next(4) === 0 ? EDGES[next(8)] : next(256));
    let code: number[];
    if (unit === 'four') {
      code = Array.from({ length: 4 }, () => PLAIN[next(PLAIN.length)])
        .flatMap(([from, to, length]) => [from + next(to - from + 1), byte(), byte()].slice(0, length));
    } else {
      do code = [k < 32 ? 8 * k + next(8) : 0xff, byte(), byte(), byte()];
      while ((code[0] === 0x5a && code[1] >> 6 === 1) || (code[0] === 0x5b && code[1] >> 6 !== 1)
        || (code[0] >> 1 === 0x0f && Math.abs(code[1] - states[7]) < 4));
    }
    return {
      steps: unit === 'four' ? 4 : 1, shift: next(256), pc: 0x4000 + next(0x8000), request, halted: interrupts ? next(2) : 0, states, code,
    };
  });
}

// A case as test/sm8500-oracle.cpp reads it.
export const caseBytes = (c: Case): number[] =>
  [c.steps, c.shift, c.pc & 0xff, c.pc >> 8, c.request, c.halted, ...c.states, c.code.length, ...c.code];

export class Runner {
  private readonly m: Executor;
  private readonly memory: Uint8Array;
  private readonly registers: Uint8Array;
  private readonly outside: number;
  private readonly inside: number;
  private readonly signals: Record<string, number>;

  constructor(m: Executor) {
    this.m = m;
    [this.memory, this.registers] = images();
    this.outside = m.memSlot('memory');
    this.inside = m.memSlot('cpu.r');
    this.signals = Object.fromEntries(['ready', 'halted', 'wr', 'addr', 'dout'].map((n) => [n, m.signalSlot(`cpu.${n}`)]));
    m.writeMemory(this.outside, Uint32Array.from(this.memory));
  }

  // The clocks, pc, the registers of STATES, R0 and on, and the bytes written outside: three bytes each (the address and
  // the byte), by address.
  run(c: Case): Uint8Array {
    const { m, signals } = this;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(this.inside, Uint32Array.from({ length: REGISTERS }, (_, k) => this.registers[(k + c.shift) % REGISTERS]));
    const set = (name: string, v: number): void => m.setReg(`cpu.${name}`, BigInt(v));
    set('pc', c.pc);
    STATES.forEach(([, n], k) => set(n, c.states[k]));
    if (c.request < 15) set('pending', 1 << c.request);
    if (c.halted) set('doing', 19);
    const poke = (at: number, v: number): void => m.setMemValue(this.outside, at, BigInt(v));
    const touched = new Map<number, number>();
    c.code.forEach((v, k) => poke(c.pc + k, v));
    const signal = (n: string): number => m.signalNumber(signals[n]);
    const next = (): void => {
      m.settle();
      for (let k = 0; k < 90; k++) {
        if (signal('wr')) touched.set(signal('addr'), signal('dout'));
        m.clock();
        clocks++;
        m.settle();
        if (signal('ready') || (signal('halted') && c.request === 15)) return;
      }
    };
    let clocks = 0;
    m.settle();
    if (c.request < 15) next();
    clocks = 0;
    for (let k = 0; k < c.steps && !signal('halted'); k++) next();
    const reg = (n: string): number => Number(m.reg(`cpu.${n}`));
    const out = new Uint8Array(SIZE);
    out.set([clocks, reg('pc') & 0xff, reg('pc') >> 8, ...STATES.map(([, n]) => reg(n))]);
    const inside = new Uint32Array(REGISTERS);
    m.copyMemory(this.inside, inside);
    out.set(inside, 13);
    [...touched].sort((a, b) => a[0] - b[0]).forEach(([at, v], k) => out.set([at & 0xff, at >> 8, v], 13 + REGISTERS + 3 * k));
    for (const at of [...touched.keys(), ...c.code.map((_, k) => c.pc + k)]) poke(at, this.memory[at]);
    return out;
  }
}

// What MAME gives for each unit of UNITS: the SHA-256 of its cases, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '5bf98d867382bc02', 'ca4bc837c6e5f4e8', '129e65cb3fbfdbaf', '499d282e1b37d45a', 'a781fd8d02cc26cc', '9b30f262b840698a',
  'de674892889e7797', '5d757de851430f08', '62dcaa2192f2d30e', '0c4419d04017cdeb', 'c14718214fafa95d', 'aec505c3ef67d718',
  '4af4bf2f3c154d22', '25097fc4de7e5d9c', '8dfb47ad98cd856f', '03a1ac58dfd080ee', '6f8ed6357572a842', '81ea62d8de216227',
  '4bb4997dbc891e23', '86690eb62c28d5c3', '2328fad3b3ebc0f2', '28a3b92565948435', '67f255858c310dd4', '4d748c689585b01f',
  'fb873e3bb1b97efa', '79848d9c5426bf9f', '2e395776ff6c8dea', '340c6333a3a60c86', 'da83cde4a6072300', '18e707d0a9844a79',
  'a595f8a37c75ea79', 'a898a50e3734ccd3', '671b179474a2dd0b', '47ae17a95e3e2b5f',
];

export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);

export const sm8500Mame: Check = {
  id: 'sm8500-mame',
  machine: 'sm8521',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 'sm8500_bench')));
    const items = UNITS.map((unit, k): ItemResult => {
      const all = cases(unit);
      const got = new Uint8Array(SIZE * all.length);
      all.forEach((c, i) => got.set(runner.run(c), SIZE * i));
      const ok = digest(got) === MAME_SAW[k];
      return { id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: 'sm8500-mame', unit: 'group of opcodes', items };
  },
};
