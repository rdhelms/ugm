// The 8051 (machines/i8051, root i8051_bench) against MAME's MCS-51 (src/devices/cpu/mcs51, BSD-3-Clause) at MAME_REVISION.
// The corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A case is an instruction with all
// registers, the RAM, the memory outside, the pins and the lines, and what is compared is the access outside (its address and
// its byte), the number of cycles, and then every register, the interrupts that are served and all of the RAM. As this is
// all that the processor remembers between two instructions, a row of instructions adds nothing. The units are the opcodes
// in groups of eight; `interrupts`, an instruction at whose end interrupts of both priorities may wait, with others
// served; `lines`, NOP while the lines of the interrupts and of the timers change; and `reset`. Each has the SHA-256 of
// its cases as MAME gives them, driven by test/i8051-oracle.cpp; test/i8051.test.ts compiles MAME's at that revision (fetched
// at test time, never stored here) and requires that it gives exactly these hashes. The check runs the cases on the
// WebAssembly tier.
//
// Not compared is OV after ADD and ADDC, which MAME never sets: test/i8051.test.ts has it from its definition. In no case is what MAME does otherwise than Intel's manual says (see machines/i8051/i8051.ugm): MUL with a product whose
// high byte is even and not 0, SUBB of 7F with a borrow, a timer with GATE, an interrupt right after RETI or a write of
// IE or IP or after JB of an interrupt's own pin, XCHD with an address above 7F, and a write to the flag of an interrupt that a level
// requests. The two cycles that an interrupt takes are not compared, because MAME counts none. Nor is an instruction of two cycles with a
// register of a timer: MAME counts both cycles after it, UGM one of them before.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import { digest, joined } from './i8048-mame.ts';

export const FILES = ['machines/i8051/bench.ugm', 'machines/i8051/i8051.ugm'];
const CASES = 256; // of each unit
const RAM = 128;
export const UNITS: readonly string[] = [
  ...Array.from({ length: 32 }, (_, k) => `${(8 * k).toString(16).padStart(2, '0')} to ${(8 * k + 7).toString(16).padStart(2, '0')}`),
  'interrupts', 'lines', 'reset',
];

// The registers with an address, but for A, B, the program status word and the data pointer.
const REGISTERS = {
  port0: 0x80, sp: 0x81, pcon: 0x87, tcon: 0x88, tmod: 0x89, tl0: 0x8a, tl1: 0x8b, th0: 0x8c, th1: 0x8d, port1: 0x90,
  scon: 0x98, sbuf: 0x99, port2: 0xa0, ie: 0xa8, port3: 0xb0, ip: 0xb8,
} as const;
const [ACC, B, PSW, DPL, DPH] = [0xe0, 0xf0, 0xd0, 0x82, 0x83];
const ADDRESSES: readonly number[] = [...Object.values(REGISTERS), ACC, B, PSW, DPL, DPH];
export const SIZE = 5 + 3 + ADDRESSES.length + 1 + RAM;

export type Case = {
  reset: number;
  pc: number;
  shift: number; // how far the images of the RAM and the memory outside are turned
  pointers: number[]; // R0 and R1 of the bank
  special: number[]; // by ADDRESSES
  serving: number; // bit 0 an interrupt of low priority, bit 1 of high
  before: number; // the lines: bit 0 INT0, 1 INT1, 2 T0, 3 T1, each 1 while its pin is low
  lines: number;
  pins: number[]; // of the four ports
  code: number[]; // three bytes at pc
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

// The program memory (4,096 bytes), the memory outside and the RAM (256 each).
export function images(): Uint8Array[] {
  const next = sequence(0x8051);
  return [4096, 256, 256].map((n) => Uint8Array.from({ length: n }, () => next(256)));
}
const RAM_IMAGE = images()[2];

const EDGES = [0, 1, 9, 0x0f, 0x7f, 0x80, 0x99, 0xff];
const TWO_CYCLES = (op: number): boolean => { // of those with a direct address or a bit's
  const [row, column] = [op >> 4, op & 15];
  if (column === 0 || column === 3) return true;
  if (column === 2) return row === 7 || row === 8 || row === 9;
  return column === 5 ? row === 7 || row === 8 || row === 0xb || row === 0xd : true;
};

// Which of the two bytes after the opcode are addresses of a byte or of a bit, and which of them the instruction writes.
function addresses(op: number): { byte?: number; bit?: number; writes: number } {
  const [row, column] = [op >> 4, op & 15];
  if (column === 0) {
    if (row === 1) return { bit: 0, writes: 0 };
    if (row === 2 || row === 3 || row === 0xa || row === 0xb) return { bit: 0, writes: -1 };
    return row === 0xc ? { byte: 0, writes: -1 } : row === 0xd ? { byte: 0, writes: 0 } : { writes: -1 };
  }
  if (column === 2) {
    if (row >= 4 && row <= 6) return { byte: 0, writes: 0 };
    if (row === 7 || row === 8 || row === 0xa) return { bit: 0, writes: -1 };
    return row === 9 || (row >= 0xb && row <= 0xd) ? { bit: 0, writes: 0 } : { writes: -1 };
  }
  if (column === 3) return row >= 4 && row <= 6 ? { byte: 0, writes: 0 } : { writes: -1 };
  if (column === 5) {
    if (op === 0xa5) return { writes: -1 };
    if (row === 8) return { byte: 0, writes: 1 };
    return { byte: 0, writes: row < 2 || row === 7 || row === 0xc || row === 0xd || row === 0xf ? 0 : -1 };
  }
  if (column > 5) return row === 8 ? { byte: 0, writes: 0 } : row === 0xa ? { byte: 0, writes: -1 } : { writes: -1 };
  return { writes: -1 };
}

export function cases(unit: string): Case[] {
  const kind = UNITS.indexOf(unit);
  const next = sequence((kind + 1) * 0x9e3779b1);
  const byte = (): number => (next(4) === 0 ? EDGES[next(8)] : next(256));
  const place = (): number => (next(2) ? next(128) : ADDRESSES[next(ADDRESSES.length)]);
  const within = (v: number, from: number, to: number): boolean => v >= from && v <= to;
  return Array.from({ length: CASES }, (): Case => {
    const op = kind < 32 ? 8 * kind + next(8) : unit === 'lines' ? 0 : next(256);
    const special = new Map(ADDRESSES.map((a) => [a, byte()]));
    const get = (a: number): number => special.get(a)!;
    const put = (a: number, v: number): void => { special.set(a, v & 0xff); };
    const code = [op, byte(), byte()];
    const { byte: direct, bit, writes } = addresses(op);
    const pins = [byte(), byte(), byte(), byte()];
    const pointers = [byte(), byte()];
    let [before, lines, serving] = [next(16), next(16), next(4)];
    if (unit !== 'lines') lines = before;
    const interrupts = unit === 'interrupts';

    // The program's addresses, and the registers that are left out.
    if (direct !== undefined) code[1] = place();
    if (op === 0x85) code[2] = place();
    if (bit !== undefined) code[1] = next(2) ? next(128) : (ADDRESSES.filter((a) => a % 8 === 0)[next(11)] + next(8)) & 0xff;
    [1, 2].forEach((k) => {
      const at = code[k];
      const written = writes === k - 1;
      if (direct !== undefined && (k === 1 || op === 0x85)) {
        const left = (TWO_CYCLES(op) && within(at, 0x88, 0x8d)) || (written && (at === 0x88 || at === 0x98 || at === 0x99 || (interrupts && (at === 0x89 || at === 0xa8 || at === 0xb8))))
          || (written && at === 0x89 && op !== 0xf5 && op !== 0xc5 && op !== 0x42 && op !== 0x52);
        if (left) code[k] = at & 0x7f;
        else if (written && at === 0x89) put(ACC, get(ACC) & 0x33);
      }
      if (bit !== undefined && k === 1) {
        if ((TWO_CYCLES(op) && within(at, 0x88, 0x8f)) || (written && (within(at, 0x88, 0x8b) || within(at, 0x9c, 0x9f)))
          || (interrupts && ((written && (within(at, 0xa8, 0xaf) || within(at, 0xb8, 0xbf))) || (op === 0x20 && within(at, 0xb2, 0xb3))))) code[k] = at & 0x7f;
      }
    });
    if (op === 0xd6 || op === 0xd7) pointers[op & 1] &= 0x7f;

    // No GATE; and a counter that waits in mode 0 has no bits in TL's upper three, which MAME clears.
    put(0x89, get(0x89) & (code[writes + 1] === 0x89 ? 0x33 : 0x77));
    [0, 1].forEach((k) => {
      if ((get(0x89) >> (4 * k)) & 3) return;
      put(0x8a + k, get(0x8a + k) & 0x1f);
      if (code[writes + 1] === 0x8a + k) put(0x89, get(0x89) & ~(4 << (4 * k)));
    });
    put(0x98, get(0x98) & 0x0f); // the serial port at rest
    put(0x81, get(0x81) % 0x7e);
    let tcon = get(0x88);
    if (interrupts) {
      tcon &= 0xaf; // the timers stand still, because an interrupt's two cycles are not in MAME
      if ((get(0x89) & 3) === 3) put(0x89, get(0x89) & 0xfe); // as timer 1 does not while timer 0 is split
      if (op === 0x32) code[0] = 0x33;
      put(0xa8, get(0xa8) | (next(4) ? 0x80 : 0));
    } else {
      put(0xa8, get(0xa8) & 0x7f);
      if (writes >= 0 && [1, 2].some((k) => within(code[k], 0xa8, 0xaf) || code[k] === 0xb8)) {
        tcon &= 0x05;
        put(0x98, get(0x98) & 0x0c);
        before = lines = before & 12;
      }
    }
    if (!(tcon & 1)) tcon = (tcon & ~2) | ((unit === 'lines' ? before : lines) & 1) << 1;
    if (!(tcon & 4)) tcon = (tcon & ~8) | ((unit === 'lines' ? before : lines) & 2) << 2;
    put(0x88, tcon);
    pins[3] = (pins[3] & 0xcf) | (~lines & 12) << 2;

    const shift = next(256);
    if (op === 0xa4) while (get(ACC) * get(B) > 255 && !(get(ACC) * get(B) & 256)) put(B, next(256));
    if (op >> 4 === 9 && (op & 15) > 3 && get(PSW) & 0x80) {
      const bank = get(PSW) & 0x18;
      const register = (n: number): number => (n < 2 ? pointers[n] : RAM_IMAGE[(bank + n + shift) & 255]);
      const ram = (a: number): number => (a >= 128 ? 255 : a >> 1 === bank >> 1 ? pointers[a & 1] : RAM_IMAGE[(a + shift) & 255]);
      if ((op & 15) === 5) code[1] &= 0x7f;
      const column = op & 15;
      const v = column === 4 ? code[1] : column === 5 ? ram(code[1]) : column < 8 ? ram(pointers[column & 1]) : register(column & 7);
      if (v === 0x7f) put(PSW, get(PSW) & 0x7f);
    }
    return {
      reset: Number(unit === 'reset'), pc: next(8) === 0 ? 0x7fd + 0x800 * next(32) + next(3) : next(65536), shift, pointers,
      special: ADDRESSES.map(get), serving, before, lines, pins, code,
    };
  });
}

// A case as test/i8051-oracle.cpp reads it.
export const caseBytes = (c: Case): number[] =>
  [c.reset, c.pc & 0xff, c.pc >> 8, c.shift, ...c.pointers, ...c.special, c.serving, c.before, c.lines, ...c.pins, ...c.code];

export class Runner {
  private readonly m: Executor;
  private readonly images = images();
  private readonly memories: number[];

  constructor(m: Executor) {
    this.m = m;
    this.memories = ['rom', 'outside', 'cpu.ram'].map((n) => m.memSlot(n));
  }

  // The access outside (0 none, 1 a read, 2 a write; its address and its byte), the cycles; pc; the registers by ADDRESSES;
  // the interrupts that are served; the RAM.
  run(c: Case): Uint8Array {
    const { m } = this;
    const [program, away, inner] = this.images;
    const code = Uint32Array.from(program);
    c.code.forEach((v, k) => { code[(c.pc + k) & 0xfff] = v; });
    const ram = Uint32Array.from({ length: RAM }, (_, k) => inner[(k + c.shift) & 255]);
    const special = (a: number): number => c.special[ADDRESSES.indexOf(a)];
    const psw = special(PSW);
    c.pointers.forEach((v, k) => { ram[(psw & 0x18) + k] = v; });
    m.writeMemory(this.memories[0], code);
    m.writeMemory(this.memories[1], Uint32Array.from({ length: 256 }, (_, k) => away[(k + c.shift) & 255]));
    m.writeMemory(this.memories[2], ram);
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const set = (name: string, v: number): void => m.setReg(`cpu.${name}`, BigInt(v));
    const reg = (n: string): number => Number(m.reg(`cpu.${n}`));
    for (const [name, a] of Object.entries(REGISTERS)) set(name, special(a));
    set('pc', c.pc);
    set('a', special(ACC));
    set('b', special(B));
    set('dptr', special(DPL) | special(DPH) << 8);
    ['c', 'ac', 'f0', 'rs', 'ov', 'f1'].forEach((n, k) => set(n, (psw >> [7, 6, 5, 3, 2, 1][k]) & (n === 'rs' ? 3 : 1)));
    set('serving', c.serving);
    ['int0_last', 'int1_last', 't0_last', 't1_last'].forEach((n, k) => set(n, ((c.before >> k) & 1) ^ (k >> 1)));
    ['int0', 'int1'].forEach((n, k) => m.setInput(n, BigInt((c.lines >> k) & 1)));
    c.pins.forEach((v, k) => m.setInput(`p${k}_in`, BigInt(v)));
    m.setInput('res', BigInt(c.reset));

    const out = new Uint8Array(SIZE);
    const signal = (n: string): number => Number(m.signal(`cpu.${n}`));
    let halves = 0;
    if (c.reset) {
      m.settle();
      m.clock();
    } else {
      for (let done = 0; !done && halves < 20; halves++) {
        m.settle();
        const access = signal('read') + 2 * signal('write');
        if (access) out.set([access, signal('address') & 0xff, signal('address') >> 8, signal(access === 1 ? 'bus_in' : 'data')]);
        done = signal('last');
        m.clock();
      }
      for (let k = 0; k < 4 && reg('taking'); k++) { m.settle(); m.clock(); }
    }
    const adds = c.code[0] >= 0x24 && c.code[0] < 0x40 && (c.code[0] & 15) > 3;
    const status = (reg('c') << 7) | (reg('ac') << 6) | (reg('f0') << 5) | (reg('rs') << 3) | ((adds ? 0 : reg('ov')) << 2) | (reg('f1') << 1);
    const odd = [0, 1, 2, 3, 4, 5, 6, 7].reduce((n, k) => n ^ (reg('a') >> k), 0) & 1;
    out.set([
      halves / 2, reg('pc') & 0xff, reg('pc') >> 8, 0,
      ...Object.keys(REGISTERS).map(reg), reg('a'), reg('b'), status | odd, reg('dptr') & 0xff, reg('dptr') >> 8, reg('serving'),
    ], 4);
    m.copyMemory(this.memories[2], ram);
    out.set(ram, SIZE - RAM);
    return out;
  }
}

// What MAME gives for each unit of UNITS: the SHA-256 of its cases, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '9b2b17128ef00835', 'b419a1a4f313768c', 'a0fc52561ebae1de', '69bea0a243b97a37', 'dd78ed2af46714a2', '5c68e657ffbf79b8',
  'bbf02e4d97980852', '7e9dddd85a87644a', '6c4dacc4d96bb20d', '155a9a5030c1d69a', 'd589a09ccaebdbcf', 'f4991cc5baaccf11',
  'cfd606c2566a4e54', '5acc857c32e91256', 'f77d6d1483af4aac', '69ea3cdf784693b4', '5fb30dbcb1970ebc', '930e5f033175c0ef',
  '31cbc588465ee596', '16a461b86f60b639', 'b929fbbbc832db38', '4d8b70ea2e370d7c', '9a5d0552a9436deb', '77a8ba8f516cb87b',
  '235af0fc9b5d7347', 'd13fa43f1083e2ed', '1db8283ca2c93a72', '1bee800a0e35b563', 'b3fde8b402f05b04', '184ec6a579e9a6e8',
  'ca4e4fc3ba4e116c', '894f8fdded46dc6a', 'ef78ccda79c94d84', 'b1270e87456bff24', '376b29055276e4ec',
];

export const i8051Mame: Check = {
  id: 'i8051-mame',
  machine: 'i8051',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 'i8051_bench')));
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(joined(cases(unit).map((c) => runner.run(c)))) === MAME_SAW[k];
      return { id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: 'i8051-mame', unit: 'group of opcodes', items };
  },
};
