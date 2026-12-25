// The 8048, the 8050 and the 8742 (machines/i8048, roots i8048_bench, i8050_bench and i8742_bench) against MAME's MCS-48 (src/devices/cpu/mcs48,
// BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A
// case is an instruction, or three in turn, with registers, flags, memories, timer and lines. Both processors run it to
// the start of the next instruction, and what is compared is each access outside and to the 8243 (its address and its
// byte), the number of cycles, and then the registers, the flags, the latches and all of the RAM. An 8742's case begins with
// an access of its master's, or with none, whose result is compared too. The units, for each of the three chips, are the opcodes in groups of eight; `three`, three instructions; `interrupts`, three instructions with
// interrupts, of which the first allows one; and `reset`. Each has the SHA-256 of its cases as MAME gives them, driven
// by test/i8048-oracle.cpp; test/i8048.test.ts compiles MAME's at that revision (fetched at test time, never stored
// here) and requires that it gives exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// Not compared: ORL and ANL on BUS read, in this driver of MAME's, what was last written to BUS, because MAME leaves to
// each board what they read; and in no case does a line change. An interrupt right after the 8742's JNIBF, from which MAME
// returns to another place (see machines/i8048/i8048.ugm), is in no case either.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/i8048/bench.ugm', 'machines/i8048/i8048.ugm'];
const CASES = 256; // of each unit
const LOG = 9;
const STATE = 19;
const MASTER = 3; // the byte that the master read, the status and the byte that it wrote
const GROUPS = Array.from({ length: 32 }, (_, k) => `${(8 * k).toString(16).padStart(2, '0')} to ${(8 * k + 7).toString(16).padStart(2, '0')}`);
const KINDS = [...GROUPS, 'three', 'interrupts', 'reset'];
export const UNITS: readonly string[] = ['8048', '8050', '8742'].flatMap((chip) => KINDS.map((k) => `${chip} ${k}`));

// The state that a case starts from, by the names of the processor's registers.
const STATES = [
  'a', 'word', 'f1', 'mb', 'port1', 'port2', 'latch', 'timer', 'prescaler', 't1_last', 'timecount', 'serving', 'overflow', 'flag',
  'timer_enabled', 'int_enabled',
] as const;
export type Case = {
  chip: number; // of CHIPS
  steps: number; // instructions
  shift: number; // how far the images of the RAM and the memory outside are turned
  pc: number;
  lines: number; // bit 0 INT, 1 T0, 2 T1, 3 RESET
  state: Record<(typeof STATES)[number], number>; // timecount: 1 the timer runs, 2 the counter
  pins: number[]; // BUS, port 1, port 2
  code: number[]; // two bytes at pc
  // The 8742's: its master's byte, 1 if that has not been read, 1 if the latch has not, the status's bits 4 to 7, bit 0
  // EN FLAGS and bit 1 EN DMA; then the master's access: 0 none, 1 a read, 2 a write, its address and its byte.
  master: number[];
};

// The root and the bytes of RAM of each chip.
const CHIPS = [['i8048_bench', 64], ['i8050_bench', 256], ['i8742_bench', 128]] as const;
export const ROOTS: readonly string[] = CHIPS.map(([root]) => root);

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// The program memory (4,096 bytes), the memory outside and the RAM (256 each).
export function images(): Uint8Array[] {
  const next = sequence(0x8048);
  return [4096, 256, 256].map((n) => Uint8Array.from({ length: n }, () => next(256)));
}

const EDGES = [0, 1, 9, 0x0f, 0x7f, 0x80, 0x99, 0xff];
const ALLOW = [0x05, 0x25, 0x83, 0x93, 0x15, 0x35, 0x00, 0x16]; // EN I, EN TCNTI, RET, RETR, DIS I, DIS TCNTI, NOP, JTF

export function cases(unit: string): Case[] {
  const k = UNITS.indexOf(unit);
  const kind = k % KINDS.length;
  const next = sequence((k + 1) * 0x9e3779b1);
  const byte = (): number => (next(4) === 0 ? EDGES[next(8)] : next(256));
  const name = KINDS[kind];
  return Array.from({ length: CASES }, (): Case => {
    const opcode = kind < 32 ? 8 * kind + next(8) : name === 'interrupts' ? ALLOW[next(8)] : next(256);
    const serving = next(2);
    // Outside `interrupts` none is allowed; there one waits until the first instruction allows it.
    const allowed = name === 'interrupts' && serving === 1;
    const enabled = (): number => (allowed || name === 'reset' ? next(2) : 0);
    const chip = Math.floor(k / KINDS.length);
    return {
      chip, steps: name === 'three' || name === 'interrupts' ? 3 : 1,
      shift: next(256), pc: next(8) === 0 ? 0xfe + 0x100 * next(16) + next(2) : next(4096),
      lines: (name === 'interrupts' ? next(2) : kind < 32 ? next(2) : 0) + 2 * next(4) + (name === 'reset' ? 8 : 0),
      state: {
        a: byte(), word: next(256) & 0xf7, f1: next(2), mb: next(2), port1: byte(), port2: byte(), latch: byte(),
        timer: next(2) === 0 ? 0xff : byte(), prescaler: next(2) === 0 ? 28 + next(4) : next(32), t1_last: next(2),
        timecount: next(3), serving, overflow: next(2), flag: next(2), timer_enabled: enabled(), int_enabled: enabled(),
      },
      pins: [byte(), byte(), byte()], code: [opcode, byte()],
      master: chip === 2 ? [byte(), next(2), next(2), next(16), next(4), next(3), next(2), byte()] : [],
    };
  });
}

// A case as test/i8048-oracle.cpp reads it.
export const caseBytes = (c: Case): number[] =>
  [c.chip, c.steps, c.shift, c.pc & 0xff, c.pc >> 8, c.lines, ...STATES.map((s) => c.state[s]), ...c.pins, ...c.code, ...c.master];

export const size = (c: Case): number => LOG + STATE + CHIPS[c.chip][1] + (c.chip === 2 ? MASTER : 0);

export class Runner {
  private readonly m: Executor;
  private readonly images = images();
  private readonly rom: number;
  private readonly outside: number;
  private readonly ram: number;
  private readonly signals: Record<string, number>;

  constructor(m: Executor) {
    this.m = m;
    [this.rom, this.outside, this.ram] = ['rom', 'outside', 'cpu.ram'].map((n) => m.memSlot(n));
    this.signals = Object.fromEntries(['read', 'write', 'address', 'data', 'bus_in', 'expand', 'expand_to', 'expand_data', 'sync', 'last']
      .map((n) => [n, m.signalSlot(`cpu.${n}`)]));
  }

  // The accesses, three bytes each (1 a read outside, 2 a write: its address and its byte; 3 an access to the 8243: the
  // operation with the port, and the data), nine bytes in all; the cycles; pc; then the state; then the RAM; then MASTER.
  run(c: Case): Uint8Array {
    const { m, signals } = this;
    const [program, away, inner] = this.images;
    const bytes = CHIPS[c.chip][1];
    const turned = (image: Uint8Array, n: number): Uint32Array => Uint32Array.from({ length: n }, (_, k) => image[(k + c.shift) & 255]);
    const s = c.state;
    const word = [(s.word >> 7) & 1, (s.word >> 6) & 1, (s.word >> 5) & 1, (s.word >> 4) & 1, s.word & 7];
    const code = Uint32Array.from(program);
    c.code.forEach((v, k) => { code[(c.pc & 0x800) | ((c.pc + k) & 0x7ff)] = v; });
    m.writeMemory(this.rom, code);
    m.writeMemory(this.outside, turned(away, 256));
    m.writeMemory(this.ram, turned(inner, bytes));
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const set = (name: string, v: number): void => m.setReg(`cpu.${name}`, BigInt(v));
    set('pc', c.pc);
    ['c', 'ac', 'f0', 'bs', 'sp'].forEach((n, k) => set(n, word[k]));
    set('timing', s.timecount & 1);
    set('counting', s.timecount >> 1);
    for (const n of STATES) if (n !== 'word' && n !== 'timecount') set(n, s[n]);
    ['int', 't0', 't1', 'res'].forEach((n, k) => m.setInput(n, BigInt((c.lines >> k) & 1)));
    ['bus_in', 'p1_in', 'p2_in'].forEach((n, k) => m.setInput(n, BigInt(c.pins[k])));

    const out = new Uint8Array(size(c));
    if (c.chip === 2) {
      const [given, full, unread, user, enabled, kind, a, value] = c.master;
      set('given', given); set('given_full', full); set('latch_full', unread); set('user', user);
      set('flags', enabled & 1); set('direct', enabled >> 1);
      const access = (rd: number, wr: number): void => {
        ['master_rd', 'master_wr', 'clock_enable'].forEach((n, i) => m.setInput(n, BigInt([rd, wr, Number(!(rd | wr))][i])));
      };
      m.setInput('master_a', BigInt(a));
      m.setInput('master_din', BigInt(value));
      if (kind) {
        access(kind & 1, kind >> 1);
        m.settle();
        out[LOG + STATE + bytes] = kind & 1 ? Number(m.signal('cpu.master_dout')) : 0;
        m.clock();
      }
      access(0, 0);
    }
    let [cycles, done, at] = [0, 0, 0];
    const signal = (n: string): number => m.signalNumber(signals[n]);
    const log = (...v: number[]): void => { out.set(v, at); at += 3; };
    if (c.lines & 8) {
      m.settle();
      m.clock();
    } else {
      while (done < c.steps && cycles < 20) {
        m.settle();
        if (signal('read')) log(1, signal('address'), signal('bus_in'));
        if (signal('write')) log(2, signal('address'), signal('data'));
        if (signal('expand')) log(3, signal('expand_to'), signal('expand_to') & 12 ? signal('expand_data') : 0);
        done += signal('last');
        m.clock();
        cycles++;
      }
    }
    const reg = (n: string): number => Number(m.reg(`cpu.${n}`));
    out.set([
      cycles, reg('pc') & 0xff, reg('pc') >> 8, reg('a'),
      (reg('c') << 7) | (reg('ac') << 6) | (reg('f0') << 5) | (reg('bs') << 4) | 8 | reg('sp'),
      reg('f1'), reg('mb'), reg('port1'), reg('port2'), reg('latch'), reg('timer'), reg('prescaler'), reg('t1_last'),
      reg('timing') | (reg('counting') << 1), reg('serving'), reg('overflow'), reg('flag'), reg('timer_enabled'), reg('int_enabled'),
    ], LOG);
    const ram = new Uint32Array(bytes);
    m.copyMemory(this.ram, ram);
    out.set(ram, LOG + STATE);
    if (c.chip === 2) {
      m.setInput('master_a', 1n);
      m.settle();
      out.set([Number(m.signal('cpu.master_dout')), reg('given')], LOG + STATE + bytes + 1);
    }
    return out;
  }
}

// What MAME gives for each unit of UNITS: the SHA-256 of its cases, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '43d75d9ee46194f7', '138bd3f47a06de20', 'ce312d066e7d2346', 'a4395f6ca362a2c7', '252de1ce15b5a38b', 'befcd051349af3bc',
  '24287bbf2c995499', 'a778c1985e77fdd2', 'f611adabf2b0a919', '91d0b668c8364f80', '7a6a3285d0404ee8', '4862613f0095fb47',
  '03697d7f1ac3854f', 'c04d69bf5688dcc7', '57e44570f99be0eb', 'f2662946797df1a7', '115d954301089b1f', '4f2fa3ea2292c37c',
  '88f87421682ce88f', 'b3b2b29b4291c8a9', 'a4015cf10012256c', 'eba50a78e5e4f38d', '8cfe46c28d3efa9e', '7a4f3632f6853404',
  'e7784952e1a7dbf0', '36b41d3b44b49d7a', 'e1ea8501e64d7259', 'c0b3026ebccebcfd', '3f49ba61987471c9', '3a89a7d6dd8ecfaa',
  '901fdec9017b492d', '5eb16ab534a0987a', 'ae780d3c83e79a2b', 'b30a3de7bac11fb8', '9d23f6497ef4d5a9', 'c1116188be6dba3e',
  '5ca5936c58a764ba', '324df3b81b729817', 'f26297c1bc2b9e5f', '17c947aefdf16e91', '5f10f02c514d02e8', '80b5988c18ac7f42',
  '87ae9c452bba8410', '50dac46ada7939e8', 'f3bf547490c4b479', '56793047a94f33ef', '45ada1f6a7c92db2', '583f6bf350539454',
  'f90c80d67e06fd06', '28eec8de7c275ea1', '86937390937e6ef4', 'b4e3912a95af4e80', '7af0db55120022ca', '199c0411530398a7',
  'db6e83135f736871', '55ea56212683a0bc', 'e9055bf464026f0f', 'c3c552e500a08c58', '33287fde25b7db2b', 'f58d6581b505fa66',
  '5b67fc659f0a563e', '41293c828201c172', 'd72f45b85d55346e', '39f79379f1aa75a1', '29366a23fa10e847', '16cd3bb839ed6b16',
  'f737738e1f9bda07', '1010c44ec86231b3', '75ee40ddf5a5a5f1', '8e0b54931ff91bcb',
  '2426305765e5f601', 'edc3f411d2b0dd06', '39fbcf2cacd32f60', '37f3847969998f33', '9e7fe83422fc9bfa', 'cb48da9e2e7f3fa2',
  '230d93d6d0c5657c', 'ccd10120ba212bf4', '30b20d2a008e0701', 'f7a88929e5502b7d', 'abe7d180bcfe4b2b', '4592fa141d6fe398',
  '9413b4d70e930933', '9dccc2f2a0524086', '4e0f0656a284aed8', 'a55291f56ce00834', 'dbd202e99ee8e767', '1efb749b6c7bae25',
  '6e4c26604708f19e', 'b46e3fdae8d8f825', '56e3b8139ca5c8e8', 'a535f564c6d5f1c3', '6d586dad53359d4a', '6ea2b440282b6bb8',
  '10ac71ee91e496e6', '53a74b2c06d6720e', 'c774da62df2745f0', 'cacaf6fe3b4f949a', '902b37fe16a46175', 'f41ac441b9e6110e',
  '19af2906fa59d38c', 'cfcac5aff7ff013a', '93b79408fc2fdcf2', 'a01fb57045536b75', '4dc5ce2186fae304',
];

export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);
export const joined = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
};

export const i8048Mame: Check = {
  id: 'i8048-mame',
  machine: 'i8048',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runners = ROOTS.map((root) => new Runner(wasm(elaborate(sources, root))));
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(joined(cases(unit).map((c) => runners[c.chip].run(c)))) === MAME_SAW[k];
      return { id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: 'i8048-mame', unit: 'group of opcodes', items };
  },
};
