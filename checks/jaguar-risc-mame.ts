// The Jaguar's two RISC processors (machines/jaguar-tom/risc.ugm, root jaguar_risc_bench) against MAME's
// (src/devices/cpu/jaguar, BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes the cases from a
// pseudo-random sequence.
//  - For each instruction of the graphics processor and of the DSP, CASES cases: the instruction, now and then in the
//    place after a jump, with registers, flags and memory of its own.
//  - PROGRAMS programs for each: arithmetic, multiplications in rows, loads and stores of every kind, loops, jumps, both
//    banks of registers, and interrupts.
// What is compared after each is every register of both banks, the flags, the interrupts that wait, where the program is,
// every write to a device, 1 KiB of the processor's memory and, after a unit's last, 64 KiB of RAM. Each unit has the
// SHA-256 of what MAME gives, driven by test/jaguar-risc-oracle.cpp; test/jaguar-risc-mame.test.ts compiles MAME's at that
// revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check runs
// on the WebAssembly tier.
//
// Not compared: the clocks, because MAME counts one for every instruction; and what machines/jaguar-tom/risc.ugm does as
// Atari's manual says and MAME does not: R30 after an interrupt, the remainder of a division, the top bits of the sum as
// they are read and what MMULT leaves in it. Nor are the orders of instructions that the manual forbids, and
// SHRQ and SHARQ by 32, for which MAME's C++ has no defined result; nor the carry of ADDC and SUBC where the first
// number and the carry together make 0, and the flags after MTOI, where MAME does not do what the manual says.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/jaguar-tom/bench.ugm', 'machines/jaguar-tom/risc.ugm'];
const CASES = 48;
const PROGRAMS = 32;

// '' only computes; 'load' and 'store' have an address in the first register, 'base' in R14 or R15, 'both' in the sum of
// the two; 'quick' has a number from 1 to 32 in its first field, 'shift' one from 1 to 31.
type Kind = '' | 'load' | 'store' | 'base' | 'both' | 'shift' | 'jump' | 'jr' | 'row' | 'long' | 'sums' | 'matrix' | 'interrupt' | 'flags';
type Instruction = [name: string, op: number, kind?: Kind];
const COMMON: Instruction[] = [
  ['ADD', 0], ['ADDC', 1], ['ADDQ', 2], ['ADDQT', 3], ['SUB', 4], ['SUBC', 5], ['SUBQ', 6], ['SUBQT', 7], ['NEG', 8], ['AND', 9], ['OR', 10], ['XOR', 11],
  ['NOT', 12], ['BTST', 13], ['BSET', 14], ['BCLR', 15], ['MULT', 16], ['IMULT', 17], ['IMULTN', 18, 'row'], ['RESMAC', 19], ['DIV', 21], ['ABS', 22],
  ['SH', 23, 'sums'], ['SHLQ', 24], ['SHRQ', 25, 'shift'], ['SHA', 26, 'sums'], ['SHARQ', 27, 'shift'], ['ROR', 28], ['RORQ', 29], ['CMP', 30], ['CMPQ', 31],
  ['MOVE', 34], ['MOVEQ', 35], ['MOVETA', 36], ['MOVEFA', 37], ['MOVEI', 38, 'long'], ['LOADB', 39, 'load'], ['LOADW', 40, 'load'], ['LOAD', 41, 'load'],
  ['LOAD (R14+n)', 43, 'base'], ['LOAD (R15+n)', 44, 'base'], ['STOREB', 45, 'store'], ['STOREW', 46, 'store'], ['STORE', 47, 'store'],
  ['STORE (R14+n)', 49, 'base'], ['STORE (R15+n)', 50, 'base'], ['MOVE PC', 51, 'long'], ['JUMP', 52, 'jump'], ['JR', 53, 'jr'], ['MMULT', 54, 'matrix'],
  ['MTOI', 55], ['NORMI', 56], ['NOP', 57], ['LOAD (R14+Rn)', 58, 'both'], ['LOAD (R15+Rn)', 59, 'both'], ['STORE (R14+Rn)', 60, 'both'], ['STORE (R15+Rn)', 61, 'both'],
  ['interrupts', 57, 'interrupt'], ['a write of the flags', 47, 'flags'],
];
const OF_GPU: Instruction[] = [['SAT8', 32], ['SAT16', 33], ['LOADP', 42, 'load'], ['STOREP', 48, 'store'], ['SAT24', 62], ['PACK and UNPACK', 63]];
const OF_DSP: Instruction[] = [['SUBQMOD', 32], ['SAT16S', 33], ['SAT32S', 42, 'row'], ['MIRROR', 48], ['ADDQMOD', 63]];
type Unit = { name: string; dsp: number; instruction: Instruction | null; seed: number };
const unitsOf = (dsp: number): Unit[] => [
  ...[...COMMON, ...(dsp ? OF_DSP : OF_GPU)].map((instruction) => ({ name: instruction[0], instruction })),
  ...Array.from({ length: PROGRAMS }, (_, k) => ({ name: `program ${k + 1}`, instruction: null })),
].map(({ name, instruction }, k) => ({ name: `${dsp ? 'DSP' : 'GPU'}: ${name}`, dsp, instruction, seed: Math.imul(k + 1 + dsp * 500, 0x9e3779b1) >>> 0 }));
export const UNITS: readonly Unit[] = [...unitsOf(0), ...unitsOf(1)];

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

export type Case = {
  most: number; // for a case that is not a program, more instructions than it takes
  end: number; // where a program ends, or 0
  start: number;
  registers: number[]; // bank 0, then bank 1
  flags: number;
  latch: number;
  control: number;
  matrix: number;
  high: number;
  modulo: number;
  offset: number;
  sum: [number, number];
  own: [index: number, word: number][]; // the rest of the processor's memory holds jumps to themselves
};
export const caseWords = (c: Case): number[] => [
  c.most, c.end, c.start, ...c.registers, c.flags, c.latch, c.control, c.matrix, c.high, c.modulo, c.offset, ...c.sum, c.own.length, ...c.own.flat()];

const EDGES = [0, 1, 2, 0x1f, 0x20, 0x7f, 0x80, 0xff, 0x100, 0x7fff, 0x8000, 0xffff, 0x10000, 0xffffff, 0x1000000, 0x7fffffff, 0x80000000, 0xffffffff, 0xffff8000, 0xffff7fff];
const NOP = 0xe400;
const code = (op: number, a = 0, b = 0): number => (op << 10) | ((a & 31) << 5) | (b & 31);
const baseOf = (dsp: number): number => (dsp ? 0xf1b000 : 0xf03000);
const controlOf = (dsp: number): number => (dsp ? 0xf1a100 : 0xf02100);

// The words of the outside's memory: 64 KiB of RAM and of the cartridge.
export function outside(u: Unit): [ram: Uint32Array, rom: Uint32Array] {
  const next = sequence(u.seed ^ 0x55aa1234);
  const some = (): Uint32Array => Uint32Array.from({ length: 16384 }, () => next(65536) * 65536 + next(65536));
  return [some(), some()];
}

const pack = (words: number[], from: number): [number, number][] => {
  const even = words.length & 1 ? [...words, NOP] : words;
  return Array.from({ length: even.length >> 1 }, (_, i) => [(from >> 2) + i, ((even[2 * i] << 16) | even[2 * i + 1]) >>> 0]);
};

export function cases(u: Unit): Case[] {
  const next = sequence(u.seed);
  const any = (): number => next(65536) * 65536 + next(65536);
  const value = (): number => (next(3) === 0 ? EDGES[next(EDGES.length)] : any());
  if (u.instruction === null) return [program(u, next, any, value)];
  const [name, op, kind = ''] = u.instruction;
  const base = baseOf(u.dsp);
  const wide = ['LOADP', 'STOREP'].includes(name) ? 8 : name.endsWith('W') ? 2 : name.endsWith('B') ? 1 : 4;
  const place = (): number => {
    switch (next(5)) {
      case 0: return base + 0x800 + next(0x100) * 4;
      case 1: return 0x800000 + next(0x10000 / wide) * wide;
      case 2: return 0xf14000 + next(0x100 / wide) * wide;
      case 3: return wide === 4 && !name.startsWith('STORE') ? controlOf(u.dsp) + [0, 0x14, 0x18][next(3)] : next(0x2000) * 8;
      default: return next(0x10000 / wide) * wide;
    }
  };
  return Array.from({ length: CASES }, (): Case => {
    const registers = Array.from({ length: 64 }, value);
    const page = next(2);
    let flags = next(8) | (page << 14);
    let latch = 0;
    const bank = page * 32;
    const [s, d] = [next(32), next(32)];
    const word = [code(op, s, d)];
    const slot = code([0, 3, 9, 34, 35][next(5)], next(32), next(32));
    const own: [number, number][] = Array.from({ length: 256 }, (_, i) => [512 + i, any()]);
    const base14 = name.includes('R15') ? 15 : 14;
    switch (kind) {
      case 'load': case 'store': registers[bank + s] = place(); break;
      case 'shift': if (s === 0) word[0] = code(op, 1, d); break;
      case 'sums': if (next(4)) registers[bank + s] = (next(80) - 40) >>> 0; break;
      case 'base': registers[bank + base14] = place() - (s || 32) * 4 >>> 0; break;
      case 'both': {
        const by = (next(0x2000) - 0x1000) * 4;
        registers[bank + base14] = (place() - by) >>> 0;
        if (s !== base14) registers[bank + s] = by >>> 0;
        else registers[bank + s] = 0x1000 + next(0x1000) * 4;
        break;
      }
      case 'long': if (op === 38) word.push(next(65536), next(65536)); break;
      case 'row': {
        word[0] = code(18, s, d);
        for (let n = next(6); n > 0; n--) word.push(code(20, next(32), next(32)));
        const to = next(32);
        word.push(code(19, 0, to));
        if (name === 'SAT32S') word.push(code(42, 0, to));
        break;
      }
      case 'matrix': word[0] = code(op, next(24), d); break;
      case 'jump': registers[bank + s] = base + 0x100 + next(0x300) * 2; word.push(slot); break;
      case 'jr': word.push(slot); break;
      case 'interrupt': {
        latch = next(u.dsp ? 64 : 32);
        flags |= (next(32) << 4) | (u.dsp ? next(2) << 16 : 0) | (next(4) === 0 ? 8 : 0);
        registers[31] = base + 0x900 + next(32) * 4;
        // Each interrupt's program says which it is, in the register that an interrupt spoils.
        for (let i = 0; i < 6; i++) own.push(...pack([code(35, i + 7, 30), code(35, i, next(30))], i * 16));
        break;
      }
      case 'flags': {
        latch = next(u.dsp ? 64 : 32);
        registers[bank + s] = controlOf(u.dsp);
        registers[bank + (d === s ? d ^ 1 : d)] = (next(8) | (next(2) << 14) | (next(2) << 3) | (next(32) << 9) | (next(2) << 17)) >>> 0;
        if (d === s) word[0] = code(op, s, d ^ 1);
        break;
      }
      default:
        // MAME loses the carry of the second number and the carry together, and leaves the flags after MTOI.
        if (op === 1 || op === 5) registers[bank + s] = any() & 0x7fffffff;
        if (op === 55) word.push(code(31, 0, d));
    }
    const start = 0x80 + (kind === 'jr' ? 0 : next(16) * 2);
    const words = Array.from({ length: (start - 0x80) >> 1 }, () => NOP);
    // One in four is in the place after a jump, where the manual allows it.
    if (next(4) === 0 && op !== 55 && !['jump', 'jr', 'long', 'row', 'interrupt', 'flags', 'matrix'].includes(kind)) word.unshift(code(53, 4 + next(8), 0));
    words.push(...word);
    if (kind === 'matrix') for (let i = 0; i < 512; i += 1) if (next(4) === 0) own.push([512 + (i & 255), any()]);
    return {
      most: 24, end: 0, start: base + start, registers, flags, latch, control: (3 + next(13)) | (next(2) << 4),
      matrix: base + 0x800 + next(32) * 4, high: any(), modulo: (0xffffffff << next(33)) >>> 0, offset: next(2),
      sum: [(next(256) - 128) >>> 0, any()], own: [...own, ...pack(words, 0x80)],
    };
  });
}

// A program of its own memory: 256 words for its code, from 100h on, and 256 for its data.
function program(u: Unit, next: (n: number) => number, any: () => number, value: () => number): Case {
  const base = baseOf(u.dsp);
  const control = controlOf(u.dsp);
  const words: number[] = [];
  const own: [number, number][] = Array.from({ length: 256 }, (_, i) => [512 + i, any()]);
  const interrupts = next(2);
  const put = (...w: number[]): void => { words.push(...w); };
  const long = (r: number, v: number): void => put(code(38, 0, r), v & 0xffff, v >>> 16);
  // R0 to R13 and R16 to R23 hold values, R14 and R15 addresses, R24 one, R25 a loop's count; R26 to R31 are the interrupts'.
  const v = (): number => { const r = next(22); return r < 14 ? r : r + 2; };
  const place = (): number => [base + 0x900 + next(0x60) * 4, 0x1000 + next(0x3000) * 4, 0x801000 + next(0x3000) * 4, 0xf14000 + next(64) * 4][next(4)];
  const pointers = (): void => { long(14, place()); long(15, place()); };
  const two = [0, 4, 9, 10, 11, 16, 17, 23, 26, 28, 30, 34, 36, 37, 56, 21];
  const one = [8, 12, 22, 33, ...(u.dsp ? [48] : [32, 62])];
  const quick = [2, 3, 6, 7, 13, 14, 15, 24, 29, 31, 35, 63, ...(u.dsp ? [32] : [])];
  const simple = (): void => {
    const k = next(9);
    if (k === 8) { // MAME loses the carry of FFFFFFFFh and the carry together, and leaves the flags after MTOI
      const [r, d] = [v(), v()];
      if (next(3)) put(code(35, next(32), r), code([1, 5][next(2)], r, d));
      else put(code(55, r, d), code(31, 0, d));
    } else if (k < 5) put(code(two[next(two.length)], v(), v()));
    else if (k < 6) put(code(one[next(one.length)], 0, v()));
    else if (k < 7) put(code([25, 27][next(2)], 1 + next(31), v()));
    else put(code(quick[next(quick.length)], next(32), v()));
  };
  const memory = (): void => {
    switch (next(6)) {
      case 0: put(code(43 + next(2), next(16), v())); break;
      case 1: put(code(49 + next(2), next(16), v())); break;
      case 2: { const r = v(); put(code(35, next(8) * 4, r), code(58 + next(2), r, v())); break; }
      case 3: { const r = v(); put(code(35, next(8) * 4, r), code(60 + next(2), r, v())); break; }
      default: {
        const kind = next(u.dsp ? 3 : 4);
        long(24, place() & (kind === 3 ? ~7 : ~3));
        if (kind < 2) put(code(3, next(4) * (kind ? 2 : 1) || 4, 24));
        put(code([39, 40, 41, 42][kind], 24, v()));
        put(code([45, 46, 47, 48][kind], 24, v()));
      }
    }
  };
  const row = (): void => {
    put(code(18, v(), v()));
    for (let n = 1 + next(5); n > 0; n--) put(code(20, v(), v()));
    const to = v();
    put(code(19, 0, to));
    if (u.dsp) put(code(42, 0, to));
  };
  const start = 0x100;
  if (interrupts) {
    for (let i = 0; i < 6; i++) {
      const at = 0xc00 + i * 32;
      const to = base + at;
      own.push(...pack([code(38, 0, 30), to & 0xffff, to >>> 16, code(52, 30, 0), NOP], i * 16));
      own.push(...pack([code(38, 0, 30), control & 0xffff, control >>> 16, code(41, 30, 29), code(15, 3, 29), code(14, i === 5 ? 17 : 9 + i, 29), code(41, 31, 28),
        code(2, 2, 28), code(2, 4, 31), code(3, i + 1, 27), code(52, 28, 0), code(47, 30, 29)], at));
    }
  }
  pointers();
  for (let part = 0; part < 6; part++) {
    put(code(35, 2 + next(5), 25));
    const top = words.length;
    for (let i = 5 + next(8); i > 0; i--) {
      const k = next(10);
      if (k < 5) simple();
      else if (k < 8) memory();
      else if (k < 9) row();
      else { // a jump over some instructions
        const over: number[] = [];
        const kept = words.splice(0);
        for (let n = 1 + next(3); n > 0; n--) simple();
        over.push(...words.splice(0));
        words.push(...kept, code(53, over.length + 1, [0, 1, 2, 4, 5, 6, 8, 9, 10, 20, 21, 22, 24, 25, 26][next(15)]), code([0, 3, 34, 11][next(4)], v(), v()), ...over);
      }
    }
    if (interrupts && next(2)) { long(24, control + 0x14); const r = v(); put(code(35, 5, r), code(47, 24, r)); }
    put(code(6, 1, 25));
    const back = base + start + top * 2;
    long(24, back);
    put(code(6, 0, 23), code(2, 0, 23), code(30, 25, 25), code(31, 0, 25)); // the flags of R25
    put(code(52, 24, 1), code(3, next(32), v()));
    if (next(2)) pointers();
  }
  if (words.length & 1) put(NOP);
  if (words.length > 896 - 128) throw new Error(`a program of ${words.length} words is too long`);
  return {
    most: 0x10000, end: base + start + words.length * 2, start: base + start,
    registers: Array.from({ length: 64 }, (_, i) => (i === 31 ? base + 0xb80 : value())),
    flags: next(8) | (interrupts ? (next(32) << 4) | 0x10 | (u.dsp ? next(2) << 16 : 0) : next(2) << 14), latch: interrupts ? next(u.dsp ? 64 : 32) : 0, control: 3, matrix: base,
    high: any(), modulo: (0xffffffff << next(33)) >>> 0, offset: next(2), sum: [0, 0], own: [...own, ...pack(words, start)],
  };
}

const swapped = (w: number): number => ((w >>> 24) | ((w >>> 8) & 0xff00) | ((w << 8) & 0xff0000) | (w << 24)) >>> 0;

export class Runner {
  private readonly machines: Executor[];
  constructor(sources: { file: string; text: string }[], tier: (d: ReturnType<typeof elaborate>) => Executor) {
    this.machines = [0, 1].map((dsp) => tier(elaborate(sources, `jaguar_risc_bench(DSP = ${dsp})`)));
  }

  // The words of every case after another, then those of the RAM.
  run(u: Unit): Uint32Array {
    const m = this.machines[u.dsp];
    const mem = (name: string): number => m.memSlot(`cpu.${name}`);
    const fill = (name: string, words: Uint32Array): void => { const all = new Uint32Array(m.design.mems[mem(name)].size); all.set(words); m.writeMemory(mem(name), all); };
    const [ram, rom] = outside(u);
    fill('ram', ram);
    fill('rom', rom.map(swapped));
    const out = cases(u).flatMap((c) => this.one(m, u.dsp, c));
    return Uint32Array.from([...out, ...Array.from({ length: 16384 }, (_, i) => Number(m.memValue(mem('ram'), i)))]);
  }

  private one(m: Executor, dsp: number, c: Case): number[] {
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const own = m.memSlot('cpu.own');
    const words = new Uint32Array(m.design.mems[own].size).fill(0xd7e0e400);
    c.own.forEach(([i, w]) => { words[i] = w; });
    m.writeMemory(own, words);
    m.writeMemory(m.memSlot('cpu.r'), Uint32Array.from(c.registers));
    const set = (name: string, v: number | bigint): void => m.setReg(`cpu.${name}`, BigInt(v));
    set('pc', c.start); set('go', 1); set('code_at', 0x200000);
    set('z', c.flags & 1); set('c', (c.flags >> 1) & 1); set('n', (c.flags >> 2) & 1); set('masked', (c.flags >> 3) & 1); set('page', (c.flags >> 14) & 1);
    set('enabled', ((c.flags >> 4) & 31) | (dsp ? ((c.flags >> 16) & 1) << 5 : 0));
    set('waiting', c.latch);
    set('width', c.control & 15); set('down', c.control >> 4); set('matrix', (c.matrix >> 2) & 1023);
    set('high', c.high); set('modulo', c.modulo); set('offset', c.offset);
    set('sum', ((BigInt(c.sum[0]) & 0xffn) << 32n) | BigInt(c.sum[1]));
    const slot = (name: string): number => m.signalSlot(name);
    const [request, rw, addr, size, dout, data] = ['cpu.request', 'cpu.rw', 'cpu.addr', 'cpu.size', 'cpu.dout', 'data'].map(slot);
    const pc = m.regSlot('cpu.pc');
    const written: number[] = [];
    const device = (a: number): number => Math.imul(a & 0xfffffc, 0x9e3779b1) >>> 0;
    let left = c.end ? 200000 : 200;
    let after = 60;
    for (; left > 0 && after > 0; left--) {
      m.settle();
      if (m.signalNumber(request) === 1) {
        const a = m.signalNumber(addr);
        const z = m.signalNumber(size);
        if (m.signalNumber(rw) === 1) {
          const v = m.signalValue(dout);
          if (z === 3) written.push(a, Number(v >> 32n), a + 4, Number(v & 0xffffffffn));
          else written.push(a, Number((v >> BigInt(z === 0 ? (~a & 3) * 8 : z === 1 ? (~a & 2) * 8 : 0)) & (z === 0 ? 0xffn : z === 1 ? 0xffffn : 0xffffffffn)));
        } else {
          m.setSignalValue(data, (BigInt(device(a & ~4)) << 32n) | BigInt(device(z === 3 ? a | 4 : a)));
          m.settle();
        }
      }
      m.clock();
      if (c.end && Number(m.regValue(pc)) >> 2 === c.end >> 2) after--;
    }
    if (c.end && after > 0) throw new Error('a program does not come to its end');
    const get = (name: string): number => Number(m.reg(`cpu.${name}`));
    const flags = get('z') | (get('c') << 1) | (get('n') << 2) | (get('masked') << 3) | ((get('enabled') & 31) << 4) | (get('page') << 14) | ((get('enabled') >> 5) << 16);
    const r = m.memSlot('cpu.r');
    return [
      ...Array.from({ length: 64 }, (_, i) => Number(m.memValue(r, i))),
      flags, get('waiting'), get('pc') >> 2, dsp ? 0 : get('high'), written.length, ...written,
      ...Array.from({ length: 256 }, (_, i) => Number(m.memValue(own, 512 + i))),
    ];
  }
}

export const digest = (w: Uint32Array): string => sha256(new Uint8Array(w.buffer, w.byteOffset, w.byteLength)).slice(0, 16);

// What MAME gives for each of UNITS: the first 8 bytes of its SHA-256 in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '3c2718a2452d1c33', 'b187f6d5610c8365', 'a10a4124ef988b83', '8eeb97f50d056d19', 'b461fd82c76d16f7', 'cdd4c837f79f457a', 'bcf305aee500f5d4',
  '2789ce29ddd5f6a8', '97f7b1c061d5cbf5', 'ad6fd95ba1a6fb7c', '6f5ef25787a17390', '863178e0f3ea2a59', 'e05d62778ac188d4', 'a8775adab2d3967c',
  '214c4b75fd47ae69', 'd43aae7e6c848bbd', '8de8c280e6b0f01f', '4db0094f64af5910', '8ca9ca083e7d9dd8', '85cc51bcaf37dc90', 'c68a0ae30e182b8e',
  'b674f3002b619866', '8a5fd77f843b06f4', 'a9dd8e75382b9617', 'f554ea120bbdbf7e', '295bb64c2dac8e53', '02f62a5b60b149e6', 'fff4224b75fd68d4',
  '1e54f06acbec356e', '0e80fd4e9a30393f', '6931b3fdfcf34906', 'ec6cfa6983b63fff', 'ca8b898686261e40', 'ff470764087cea81', 'f6cfd78a91e32170',
  '37fad2c1c2af66ba', 'e2fd0dbba80cba78', 'ef425f6b47849dc9', '0d061aa49ba8111c', 'd05bbaa55836e18a', '720f7e030bec2efa', '8edf7c1716dc2118',
  'b6ff94907d4d33c4', '9fdf5a941a512cee', '006a86eb2898ab8b', 'a19892d3accd2e61', '600a149b1f62d2f9', '127fbc5567d97f41', 'ea4f41ba7867ff6c',
  'eb1e49aba1bad1f4', 'b261f9e276b1c729', '3d010346bd14b152', '0ae906001ebf5b4c', '5332ecbd276333e1', 'af373e907ea03beb', '9975f3af204b9d77',
  '8a26b0f2f0bec969', '072b479a2fa6c9be', 'eea42490cad1ca3a', '2d9d7b1b91613832', '102004d3be102466', 'bd3df9406ed34a12', '13664e1f0452a36e',
  'd41d0321be84ea58', 'fdd2bb69645119d9', '8742c75b9b8ac9e3', '7d4b6669f1433852', '9a96c6e320b704a4', 'de326be97db0cf7d', '3693f4af1701c249',
  '2b5f60d5e1444bad', 'e594714289ec18ad', '72875e5044cd3ce9', '163a8343d4c312cd', 'a9b24e1676083246', '5c8597e64b3f0189', '33a4da6a25ece016',
  '8cb658ab94469e35', '2f0b11d52a7d0707', '96b4cb0140d51042', '11bfb96f9f9213a7', 'c2be64b2c86d7586', '26fe7d14fecfed7f', '4823560271205760',
  '640060cd2a79cee5', '00c0dca45810cb59', 'aceea8d0d109ff6d', 'd9ab74e66b678bec', 'ca0bdfebe8eabc3a', '1f1e54dfc9b3d67d', 'edf235d18fc0067a',
  '4b6277475e1991c2', 'f698aabcc13f928d', 'fbc5eef67520c4bf', '93dc7e756d3db64d', '06b022e51195921c', 'ff731dcb18ed9454', '26fdfe5127dacd7c',
  'd9f492a8ff1ee2c9', 'f9c18771eb583fff', '34cf162efb42d825', 'fad67644f70742ec', '374045cc5f6a78f5', '8936a221fab1657e', '59f672bcc167a478',
  '92da03a030c6c9c3', '9743404d44937657', '8c74958fcf072c48', 'aacbb37a1e96abf0', '67193ee8098557fc', '4e758570092856fd', '373b2bb2086e9253',
  '3481f413c85fe070', 'ed1fc3065a7aca96', '70545a91af23209b', 'eaf64f2a47d997a9', '8a126df33e8a94da', '2fb2a930005859f6', '1262a6466f35495d',
  '14116f0e4aaa5fa1', 'a70695dfc731d92f', '1a326701213a5898', 'f1f8190266963e98', '82557ace6d7a4587', '8b7c9754128761a2', '784b2d136b49416e',
  '4d02697cd472b6cf', '6ed50f7a30de4306', '0695c4049c147401', 'e77e8ec1d181dae9', 'a45c694242ceb1cf', 'e53400da0857da72', 'cac9c1e9019b57df',
  'e754e3cd8da46505', '0b8a4c114da001ca', 'f7ae2cf4c7b6b1b1', 'd33aa087ee0f4c0c', '8b5b8238cab640ae', '1a90a8d77b7e002a', '4f8dc063aadae463',
  '41042713de179a84', 'f2d6dd67ea77e8a8', '9256c7f53aeefad2', 'c0ac30759cba8def', 'bceb58ab69f642b1', 'aa3e0d1a77029fc2', 'a5528722004922c7',
  '27629a5cf879fc44', 'b960e17f29bbca75', 'e9c0776ff80d75fa', 'a9c3e326a1257f1e', '336998eda762032f', '25b37be7b85b6152', '1990dc6acebdc3f5',
  'd26d288ec20759ae', '0a52d6025bac3bea', 'e4d1c2bbc36ed4e5', 'a42a2c7715f72895', '913be8d3b2b060ca', '8dc844cda2ff2555', '259f45507e0e13f9',
  '007a30941b388ef6', 'e13131f9d6e5ed79', '4a904291c4ea19a0', '29a43f4030899bab', '224900a0055da1a5', '210664b7442312cb', '169427648a81ca20',
  '747c9c1089f5d65a', 'd4ae3405efca1531', 'af36d5bc36fee44e', '2f442fccfd547c27', '4b121e1a5cc0a6e2', '7a5fa00ac21a02a3', '6319813a860d62c4',
  'ec2040816ac2956b', '8727ed715b86f237', '81c291658e802ebf', '70e7bc208bfd6551', '64eccc6143fe01d8', 'ef3cb6b09dc553f9', 'a2ebe8ac57827ee7',
  'bbd8146f2da9e86e', '87aa67e81b5f2b5b', '6d77d82536ce18d2', '2c415ed72773b1b0', '94c75ba4d548427a', '088e6f3397d51179', 'ebb0e3277d7efe92',
  'cb30ad5d1915fb6b', '9cf3b94c56ea3ee9', '5635bd1c27ad1d42', 'f6a7ff9fb53ad3b8',
];

export const jaguarRiscMame: Check = {
  id: 'jaguar-risc-mame',
  machine: 'jaguar-tom',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(sources, wasm);
    const items = UNITS.map((u, k): ItemResult => {
      const ok = digest(runner.run(u)) === MAME_SAW[k];
      return { id: u.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it leaves differs from what MAME\'s does'] };
    });
    return { check: 'jaguar-risc-mame', unit: 'instruction or program', items };
  },
};
