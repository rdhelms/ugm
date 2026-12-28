// The MB8841 and MB8842, and the MB8843 and MB8844 (machines/mb88xx, roots mb8841_bench and mb8843_bench) against MAME's (src/devices/cpu/mb88xx, BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes
// the cases from a pseudo-random sequence. A case is an instruction, or three in turn, with registers, flags, memories, timers and lines. Both processors run it to the start of the next instruction, and what is compared is
// each write to a port, the number of cycles, and then the registers, the flags, the stack and all of the RAM. The units, for each of the two chips, are the opcodes in groups of eight; `three`, three instructions;
// `interrupts`, three instructions with interrupts, of which the first allows some, forbids some or ends one; and `reset`. Each has the SHA-256 of its cases as MAME gives them, driven by test/mb88xx-oracle.cpp;
// test/mb88xx.test.ts compiles MAME's at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// The serial port of MAME's is a timer of MAME's scheduler, which the driver calls once for each cycle. A line changes only at a case's start. EN and DIS never ask for the serial port with a clock from outside, at which
// MAME stops.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import { digest, joined } from './i8048-mame.ts';

export const FILES = ['machines/mb88xx/bench.ugm', 'machines/mb88xx/mb88xx.ugm'];
const CASES = 256; // of each unit
const LOG = 6;
const GROUPS = Array.from({ length: 32 }, (_, k) => `${(8 * k).toString(16).padStart(2, '0')} to ${(8 * k + 7).toString(16).padStart(2, '0')}`);
const KINDS = [...GROUPS, 'three', 'interrupts', 'reset'];
// The root of each chip, its bytes of program and its half bytes of RAM.
const CHIPS = [['mb8841_bench', 2048, 128], ['mb8843_bench', 1024, 64]] as const;
export const UNITS: readonly string[] = ['MB8841', 'MB8843'].flatMap((chip) => KINDS.map((k) => `${chip} ${k}`));

// The state that a case starts from, by the names of the processor's registers and the number of their values.
const STATES = {
  level: 4, a: 16, x: 16, y: 16, st: 2, z: 2, c: 2, passed: 2, full: 2, line: 2, tc_last: 2, on: 256, high: 16, low: 16, part: 32, serial: 16, bits: 5, asked: 8, serving: 2,
} as const;
type Name = keyof typeof STATES;
const NAMES = Object.keys(STATES) as Name[];
export type Case = {
  chip: number; // of CHIPS
  steps: number; // instructions; 0 a reset
  shift: number; // how far the image of the RAM is turned
  pc: number;
  state: Record<Name, number>;
  stack: number[]; // the four, of 14 bits
  lines: number; // bit 0 irq, 1 tc, 2 si
  pins: number[]; // K and R1:R0 and R3:R2
  code: number[]; // two bytes at pc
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

// The program (2,048 bytes; without the opcodes whose second byte could ask for the serial port's outside clock) and the RAM (256 half bytes).
export function images(): Uint8Array[] {
  const next = sequence(0x8841);
  const program = Uint8Array.from({ length: 2048 }, () => next(256));
  for (let k = 0; k < 2048; k++) if ((program[k] & 0xfe) === 0x3e) program[k] ^= 0x40;
  return [program, Uint8Array.from({ length: 256 }, () => next(16))];
}

const ALLOW = [0x3e, 0x3f, 0x3c, 0x3e, 0x00, 0x26]; // EN, DIS, RTI, EN, NOP, TSTV

export function cases(unit: string): Case[] {
  const k = UNITS.indexOf(unit);
  const kind = k % KINDS.length;
  const next = sequence((k + 1) * 0x9e3779b1);
  const name = KINDS[kind];
  const chip = Math.floor(k / KINDS.length);
  const on = (): number => next(256) & (name === 'interrupts' ? 0xef : 0xe8);
  return Array.from({ length: CASES }, (): Case => {
    const opcode = kind < 32 ? 8 * kind + next(8) : name === 'interrupts' ? ALLOW[next(6)] : next(256);
    const state = Object.fromEntries(NAMES.map((n) => [n, next(4) === 0 ? STATES[n] - 1 : next(STATES[n])])) as Case['state'];
    state.on = on();
    if (name !== 'interrupts' && kind < 32) state.asked = 0;
    return {
      chip, steps: name === 'reset' ? 0 : name === 'three' || name === 'interrupts' ? 3 : 1, shift: next(256),
      pc: (next(8) === 0 ? 0x3e + 0x40 * next(32) + next(2) : next(2048)) & (CHIPS[chip][1] - 1),
      state, stack: [next(1 << 14), next(1 << 14), next(1 << 14), next(1 << 14)], lines: next(8), pins: [next(16), next(256), next(256)],
      code: [opcode, (opcode & 0xfe) === 0x3e ? on() : next(256)],
    };
  });
}

// A case as test/mb88xx-oracle.cpp reads it.
export const caseBytes = (c: Case): number[] =>
  [c.chip, c.steps, c.shift, c.pc & 0xff, c.pc >> 8, ...NAMES.map((s) => c.state[s]), ...c.stack.flatMap((v) => [v & 0xff, v >> 8]), c.lines, ...c.pins, ...c.code];

export const size = (c: Case): number => LOG + 3 + NAMES.length + 8 + CHIPS[c.chip][2];

export class Runner {
  private readonly images = images();

  private readonly m: Executor;

  constructor(m: Executor) {
    this.m = m;
  }

  // The writes, two bytes each (the port, as `writes` tells it, and the data); the cycles; pc; the state; the stack; the RAM.
  run(c: Case): Uint8Array {
    const { m } = this;
    const [, bytes, half] = CHIPS[c.chip];
    const [program, inner] = this.images;
    const code = Uint32Array.from(program.subarray(0, bytes));
    c.code.forEach((v, k) => { code[(c.pc + k) & (bytes - 1)] = v; });
    m.writeMemory(m.memSlot('rom'), code);
    m.writeMemory(m.memSlot('cpu.ram'), Uint32Array.from({ length: half }, (_, k) => inner[(k + c.shift) & 255]));
    m.writeMemory(m.memSlot('cpu.stack'), Uint32Array.from(c.stack));
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.setReg('cpu.pc', BigInt(c.pc));
    for (const n of NAMES) m.setReg(`cpu.${n}`, BigInt(c.state[n]));
    ['irq', 'tc', 'si', 'res'].forEach((n, k) => m.setInput(n, BigInt(k === 3 ? Number(c.steps === 0) : (c.lines >> k) & 1)));
    m.setInput('k', BigInt(c.pins[0]));
    m.setInput('r', BigInt(c.pins[1] | c.pins[2] << 8));
    const out = new Uint8Array(size(c));
    const signal = (n: string): number => Number(m.signal(`cpu.${n}`));
    const reg = (n: string): number => Number(m.reg(`cpu.${n}`));
    let [cycles, done, at] = [0, 0, 0];
    if (c.steps === 0) {
      m.settle();
      m.clock();
    }
    while (done < c.steps || (c.steps > 0 && reg('rest') > 0)) {
      m.settle();
      if (signal('writes')) { out.set([signal('writes'), signal('data')], at); at += 2; }
      done += signal('last');
      m.clock();
      cycles++;
    }
    out.set([cycles, reg('pc') & 0xff, reg('pc') >> 8, ...NAMES.map(reg)], LOG);
    const stack = new Uint32Array(4);
    m.copyMemory(m.memSlot('cpu.stack'), stack);
    out.set([...stack].flatMap((v) => c.steps === 0 ? [0, 0] : [v & 0xff, v >> 8]), LOG + 3 + NAMES.length);
    const ram = new Uint32Array(half);
    m.copyMemory(m.memSlot('cpu.ram'), ram);
    out.set(ram, LOG + 3 + NAMES.length + 8);
    return out;
  }
}

// What MAME gives for each unit of UNITS: the SHA-256 of its cases, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '8f11243238019ea8', '32e6f67e94cafae8', '043876ed40a356eb', '85f5bb0cdae870c2', 'ab789367f5e7bb52', '7adca4d1458b896c', 'fe76cdd6c94e42be', 'b4bc195ce4455f2b',
  'b9d3f594f7e875f2', '7aa6db9ac5cffbbc', '506ddd97148f5c42', '233896d0b09c50bc', '36b3bc06f742a3f8', '7eef5949e7b40c81', '31563ab21b0299c8', '93e562f9c7c1beb8',
  'b7ffc5d670735770', 'd30daa6f6c05ec43', '107ba1c653b85a0c', '29e97f2b302fb18b', 'af32652269c996eb', 'd8e6f63a75a2bcca', '81f5e35c2887a7bc', '3b00b2d5f9ff602c',
  'db51a358e0d00139', '46bbb3c1139de90f', '049dc9c9ec610964', 'b3b8a9c412b6228b', 'fd8cec6e365943ef', 'ed1c2db7e942de11', '11e07fa9123f236a', '4be87016bf7b6c82',
  'fa5985ca283ad8b1', 'ae2e5cd155cfab60', 'fe2a3bd3287427c1', 'e06fecc0d71cdbfc', '7aa3f2d3e5eed39d', 'b05a933f078783e3', '75914f3921c6fe72', '8f6471a25f5ae4ef',
  '3c8ddfe25e4b8fb8', '3b9e3da974430e4f', 'f9502333eb02ece8', '8962aba52182356d', '4c691dbbc4e09124', '21225378a040a5ed', 'b1f5d30c3cb36052', '2b633a0795aeb903',
  'a9e30ba853f03576', '62e33362c8067da9', 'bbf6e4e6ee9f26bb', 'f5eab21e3530dead', 'f7d2eddc59d1aa6c', '66c6e5df1ea40c48', 'c27d7cb2d2b4346b', '449f7ced96fb8655',
  '71a4e32a4c48367a', 'fd12a7b7facd2739', '02fb0d0b1bc32a96', '4b8b9287ce8bc77c', '527034a758750aea', '7f2278a2c8ebb869', 'c719ce27ba6f1cf7', 'f3d864a3c78a9337',
  'eb9dd4fb67d2dedc', '001d9ae4f0687be4', 'fae5b01ee084adb9', '3dd9a958775e0c27', '90c3518eb5e3eaaa', 'd888ea382e70f81f',
];

export const mb88xxMame: Check = {
  id: 'mb88xx-mame',
  machine: 'mb88xx',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runners = CHIPS.map(([root]) => new Runner(wasm(elaborate(sources, root))));
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(joined(cases(unit).map((c) => runners[c.chip].run(c)))) === MAME_SAW[k];
      return { id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: 'mb88xx-mame', unit: 'group of opcodes', items };
  },
};
