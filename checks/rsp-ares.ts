// The Nintendo 64's signal processor (machines/rcp, root rsp_bench) against that of ares
// (https://github.com/ares-emulator/ares, ISC) at revision ARES_REVISION. The corpus is UGM's own: this file makes the
// cases from a pseudo-random sequence.
//  - For each instruction, CASES cases: the instruction between others that use the same registers, with registers,
//    accumulators, flags and memories of its own.
//  - PROGRAMS programs in the processor's memory: scalar and vector arithmetic, loads and stores at any address,
//    branches, transfers between its memories and the main memory, and a part of the code that such transfers replace.
// What is compared after each is every register of both units, the accumulators, the flags, the state of the division,
// the clocks taken, the registers of the transfers and of the state, and the three memories.
// Each unit has the SHA-256 of what ares gives, driven by test/rsp-ares-oracle.cpp; test/rsp-ares.test.ts compiles ares
// at that revision (fetched at test time, never stored here), with its interpreter alone and its vector unit in plain
// C++, and requires that it gives exactly these hashes. The check runs on the WebAssembly tier.
//
// Not compared: writes that start the drawing chip, the reading of its clock, and the two low bits of an address that JR
// or JALR goes to, which ares keeps.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import { ARES_REVISION, Digest, digest, sequence, type Next } from './vr4300-ares.ts';

export { ARES_REVISION, digest };
export const FILES = ['machines/rcp/bench.ugm', 'machines/rcp/rsp.ugm'];
const CASES = 64; // of each instruction
const PROGRAMS = 40;
const STEPS = 5000; // of a program

// ----- the instructions ------------------------------------------------------------------------------------------------

// 'math' only computes, 'memory' has an address in rs, 'jump' goes to one, 'branch' adds to the instruction's, 'state'
// reaches the registers of the transfers and of the state.
type Kind = 'math' | 'vector' | 'memory' | 'jump' | 'branch' | 'state' | 'stop';
// The name, the instruction with 0 in its fields, the bits of its fields.
type Entry = [name: string, op: number, fields: number, kind: Kind];

const RS = 31 << 21, RT = 31 << 16, RD = 31 << 11, SA = 31 << 6, IMM = 0xffff, ELEMENT = 15 << 21;
const list = (kind: Kind, fields: number, op: (n: number) => number, names: Record<string, number>): Entry[] => Object.entries(names).map(([name, n]) => [name, op(n) >>> 0, fields, kind]);
const primary = (n: number): number => n << 26;
const LIST: Entry[] = [
  ...list('math', RT | RD | SA, (n) => n, { SLL: 0, SRL: 2, SRA: 3 }),
  ...list('math', RS | RT | RD, (n) => n, { SLLV: 4, SRLV: 6, SRAV: 7, ADD: 0x20, ADDU: 0x21, SUB: 0x22, SUBU: 0x23, AND: 0x24, OR: 0x25, XOR: 0x26, NOR: 0x27, SLT: 0x2a, SLTU: 0x2b,
    'no instruction, SPECIAL 1': 1, 'no instruction, SPECIAL 18h': 0x18 }),
  ...list('jump', RS, (n) => n, { JR: 8 }), ...list('jump', RS | RD, (n) => n, { JALR: 9 }), ...list('stop', 0xfffff << 6, (n) => n, { BREAK: 0xd }),
  ...list('branch', RS | IMM, (n) => primary(1) | (n << 16), { BLTZ: 0, BGEZ: 1, BLTZAL: 0x10, BGEZAL: 0x11, 'no instruction, REGIMM 2': 2 }),
  ...list('branch', 0x3ffffff, primary, { J: 2, JAL: 3 }), ...list('branch', RS | RT | IMM, primary, { BEQ: 4, BNE: 5 }), ...list('branch', RS | IMM, primary, { BLEZ: 6, BGTZ: 7 }),
  ...list('math', RS | RT | IMM, primary, { ADDI: 8, ADDIU: 9, SLTI: 0xa, SLTIU: 0xb, ANDI: 0xc, ORI: 0xd, XORI: 0xe }), ...list('math', RT | IMM, primary, { LUI: 0xf }),
  ...list('math', 0x3ffffff, primary, { 'no instruction, 11h': 0x11, 'no instruction, 14h': 0x14, 'no instruction, 37h': 0x37 }),
  ...list('memory', RS | RT | IMM, primary, { LB: 0x20, LH: 0x21, LW: 0x23, LBU: 0x24, LHU: 0x25, LWU: 0x27, SB: 0x28, SH: 0x29, SW: 0x2b }),
  ...list('state', RT | RD, (n) => primary(0x10) | (n << 21), { MFC0: 0, MTC0: 4 }),
  ...list('math', RT | RD | (15 << 7), (n) => primary(0x12) | (n << 21), { MFC2: 0, CFC2: 2, MTC2: 4, CTC2: 6 }),
  ...list('memory', RS | RT | 0x7ff, (n) => primary(0x32) | (n << 11), { LBV: 0, LSV: 1, LLV: 2, LDV: 3, LQV: 4, LRV: 5, LPV: 6, LUV: 7, LHV: 8, LFV: 9, LWV: 10, LTV: 11 }),
  ...list('memory', RS | RT | 0x7ff, (n) => primary(0x3a) | (n << 11), { SBV: 0, SSV: 1, SLV: 2, SDV: 3, SQV: 4, SRV: 5, SPV: 6, SUV: 7, SHV: 8, SFV: 9, SWV: 10, STV: 11 }),
  ...list('vector', ELEMENT | RT | RD | SA, (n) => primary(0x12) | (1 << 25) | n, {
    VMULF: 0, VMULU: 1, VRNDP: 2, VMULQ: 3, VMUDL: 4, VMUDM: 5, VMUDN: 6, VMUDH: 7, VMACF: 8, VMACU: 9, VRNDN: 0xa, VMACQ: 0xb, VMADL: 0xc, VMADM: 0xd, VMADN: 0xe, VMADH: 0xf,
    VADD: 0x10, VSUB: 0x11, 'VSUT, without a result': 0x12, VABS: 0x13, VADDC: 0x14, VSUBC: 0x15, 'VSUM, without a result': 0x1c, VSAR: 0x1d,
    VLT: 0x20, VEQ: 0x21, VNE: 0x22, VGE: 0x23, VCL: 0x24, VCH: 0x25, VCR: 0x26, VMRG: 0x27, VAND: 0x28, VNAND: 0x29, VOR: 0x2a, VNOR: 0x2b, VXOR: 0x2c, VNXOR: 0x2d,
    'no instruction, vector 2Eh': 0x2e, VRCP: 0x30, VRCPL: 0x31, VRCPH: 0x32, VMOV: 0x33, VRSQ: 0x34, VRSQL: 0x35, VRSQH: 0x36, VNOP: 0x37, 'VEXTT, without a result': 0x38, VNULL: 0x3f,
  }),
];
export const INSTRUCTIONS: readonly string[] = LIST.map(([name]) => name);
const named = (name: string): Entry => LIST[INSTRUCTIONS.indexOf(name)];
const PLAIN = LIST.filter(([, , , kind]) => kind === 'math' || kind === 'memory' || kind === 'vector');
const VECTOR = LIST.filter(([, , , kind]) => kind === 'vector');

export const RESULT = 32 + 1 + 64 + 6 + 6 + 1 + 7 + 3;
const RAM_WORDS = 4096;

export type Case = {
  steps: number; // instructions, or pairs of them, to run
  fill: number; // what the memories hold but for `words`
  pc: number;
  r: number[]; // 32 bits
  v: bigint[]; // the 64 halves of the vector registers
  acc: bigint[]; // the halves of the accumulators' upper, middle and lower 16 bits
  flags: number[]; // VCO, VCC, VCE, the division's input, output and whether that input counts
  state: number[]; // interrupt on BREAK, the signals, the semaphore, and the waiting transfer: the two addresses, length, count, skip
  words: [address: number, word: number][]; // bit 16: in the main memory, bit 12: in that of the instructions
};

const HALVES = [0, 1, 2, 0x7ffe, 0x7fff, 0x8000, 0x8001, 0xfffe, 0xffff, 0x00ff, 0x0100, 0xff00, 0x5555, 0x4000, 0xc000];
class Maker {
  readonly next: Next;
  constructor(seed: number) { this.next = sequence(seed); }

  bits(): number { return (this.next(65536) * 65536 + this.next(65536)) >>> 0; }
  half(): number {
    const { next } = this;
    switch (next(4)) {
      case 0: return HALVES[next(HALVES.length)];
      case 1: return (next(65536) >> next(16)) & 0xffff;
      case 2: return -(next(65536) >> next(16)) & 0xffff;
      default: return next(65536);
    }
  }
  value(): number { return this.next(3) ? ((this.half() * 65536 + this.half()) >>> 0) : (this.half() << 16) >> 16 >>> 0; }
  lanes(): bigint {
    const same = this.next(4) ? 0 : 1 + this.half();
    let v = 0n;
    for (let i = 0; i < 4; i++) v = (v << 16n) | BigInt(same || this.half());
    return v & 0xffffffffffffffffn;
  }
  // An instruction with its fields at random, its registers mostly out of a few.
  word([, op, fields, kind]: Entry, few: number[]): number {
    const { next } = this;
    let w = this.bits();
    for (const at of [21, 16, 11, 6]) if (next(4)) w = (w & ~(31 << at)) | (few[next(few.length)] << at);
    if (fields & IMM && kind === 'math' && next(2)) w = (w & ~IMM) | this.half();
    return ((w & fields) | op) >>> 0;
  }
  // The state that a case starts from.
  start(): Omit<Case, 'steps' | 'words'> {
    const { next } = this;
    const lanes = (n: number): bigint[] => Array.from({ length: n }, () => this.lanes());
    return {
      fill: next(8), pc: next(1024) * 4, r: Array.from({ length: 32 }, (_, i) => (i ? this.value() : 0)), v: lanes(64),
      acc: next(2) ? lanes(6) : [0, 1].flatMap(() => [next(2) ? 0n : 0xffffffffffffffffn]).flatMap((s) => [s, s]).concat(lanes(2)),
      flags: [next(65536), next(65536), next(256), this.half(), this.half(), next(2)],
      state: [next(2), next(256), next(2), next(1024) * 8, next(2048) * 8, next(64) * 8, next(3), next(16) * 8],
    };
  }
  // A number to write to a register of the state.
  forState(i: number): number {
    const { next } = this;
    switch (i) {
      case 0: return next(8192);
      case 1: return next(8) ? next(16384) : next(0x1000000);
      case 2: case 3: return next(512) | (next(3) << 12) | (next(256) << 20);
      default: return this.bits();
    }
  }
}

// ----- the cases -------------------------------------------------------------------------------------------------------

const READ = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15];
const WRITTEN = [0, 1, 2, 3, 4, 5, 6, 7, 8, 11];

function instructionCases(k: number): Case[] {
  const m = new Maker(0x52530000 + k);
  const { next } = m;
  const entry = LIST[k];
  return Array.from({ length: CASES }, (_, i): Case => {
    const start = m.start();
    const few = [next(32), next(32), next(32)];
    const state = (e: Entry): number => {
      const reg = e[0] === 'MTC0' ? WRITTEN[next(WRITTEN.length)] : READ[next(READ.length)];
      const from = few[next(3)];
      if (e[0] === 'MTC0' && from) start.r[from] = m.forState(reg);
      return ((e[1] | (from << 16) | (reg << 11)) + (next(4) ? 0 : next(2048))) >>> 0;
    };
    const about = (): number => (entry[3] === 'state' && next(2) ? state(named('MTC0')) : m.word(PLAIN[next(PLAIN.length)], few));
    const it = (): number => {
      if (entry[3] === 'state') return state(entry);
      const w = m.word(entry, few);
      // The accumulator with e 8, 9 or 10; the others give 0.
      return entry[0] === 'VSAR' && next(4) ? ((w & ~ELEMENT) | ((8 + next(3)) << 21)) >>> 0 : w;
    };
    const code = [about(), about(), it(), about(), about()];
    if (next(3) === 0) code[1] = it();
    return { ...start, steps: entry[3] === 'state' ? 600 : 5, words: code.map((w, j) => [0x1000 | ((start.pc + j * 4) & 0xfff), w]) };
  });
}

const OVERLAY = 0xc00; // where the code that transfers replace is
function program(k: number): Case {
  const m = new Maker(0x50520000 + k);
  const { next } = m;
  // Registers 24 to 27 are for the transfers, 30 counts and 31 holds the return.
  const few = Array.from({ length: 8 }, () => 1 + next(23));
  const guard = (w: number, e: Entry): number => {
    // No scalar register above 23 is written.
    const scalar = e[3] !== 'vector' && !(e[3] === 'memory' && w >>> 28 === 3) && !(e[3] === 'memory' && w >>> 28 === 14);
    if (!scalar) return w;
    const special = w >>> 26 === 0;
    const at = special ? 11 : 16;
    return ((w >>> at) & 31) > 23 ? (w & ~(24 << at)) >>> 0 : w;
  };
  const plain = (): number => {
    const e = next(5) < 2 ? VECTOR[next(VECTOR.length)] : PLAIN[next(PLAIN.length)];
    return guard(m.word(e, few), e);
  };
  const reg = (n: number, v: number): number[] => (v >>> 16 ? [(0x3c000000 | (n << 16) | (v >>> 16)) >>> 0, (0x34000000 | (n << 21) | (n << 16) | (v & 0xffff)) >>> 0] : [(0x34000000 | (n << 16) | v) >>> 0]);
  const mtc0 = (r: number, to: number): number => (0x40800000 | (r << 16) | (to << 11)) >>> 0;
  const transfer = (chip: number, ram: number, length: number, to: 2 | 3, wait: boolean): number[] => [
    ...reg(24, chip), mtc0(24, 0), ...reg(25, ram), mtc0(25, 1), ...reg(26, length), mtc0(26, to),
    ...(wait ? [0x401b3000, 0x1760fffe, 0x00000000] : []), // until the transfer is over
  ];
  const part = (n: number): number[] => {
    const out: number[] = [];
    while (out.length < n) {
      const left = n - out.length;
      if (next(8) || left < 14) { out.push(plain()); continue; }
      switch (next(4)) {
        case 0: { // a branch over a few instructions
          const e = named(['BEQ', 'BNE', 'BLEZ', 'BGTZ', 'BLTZ', 'BGEZ'][next(6)]);
          out.push(((m.word(e, few) & ~IMM) | (1 + next(6))) >>> 0);
          for (let i = 0; i < 7; i++) out.push(plain());
          break;
        }
        case 1: out.push(...transfer(next(512) * 8, next(2048) * 8, (next(32) * 8) | (next(3) << 12) | (next(8) << 23), next(2) ? 3 : 2, next(3) > 0).map((w, i) => (i === 0 ? (w & ~0x1000) : w))); break;
        case 2: out.push(((named('MFC0')[1] | (few[next(8)] << 16) | (READ[next(READ.length)] << 11)) >>> 0)); break;
        default: { // a loop
          const body = 2 + next(6);
          out.push(...reg(30, 2 + next(5)));
          for (let i = 0; i < body; i++) out.push(plain());
          out.push((0x20000000 | (30 << 21) | (30 << 16) | 0xffff) >>> 0, (0x1c000000 | (30 << 21) | ((-body - 2) & 0xffff)) >>> 0, plain());
        }
      }
    }
    return out;
  };
  const words: [number, number][] = [];
  const main: number[] = [];
  for (let i = 0; i < 6; i++) {
    main.push(...part(70), ...transfer(0x1000 | OVERLAY, 0x1000 + (i % 3) * 0x400, 0x3f8, 2, true));
    main.push((0x0c000000 | (OVERLAY >> 2)) >>> 0, plain());
  }
  main.push(0x08000000, plain());
  if (main.length * 4 > OVERLAY) throw new Error('a program that is too long');
  main.forEach((w, i) => words.push([0x1000 | (i * 4), w]));
  for (let i = 0; i < 3; i++) [...part(100), 0x03e00008, plain()].forEach((w, j) => words.push([0x10000 | (0x1000 + i * 0x400 + j * 4), w]));
  return { ...m.start(), pc: 0, steps: STEPS, words };
}

export const UNITS: readonly string[] = [...INSTRUCTIONS, ...Array.from({ length: PROGRAMS }, (_, k) => `program ${k + 1}`)];
export const cases = (k: number): Case[] => (k < LIST.length ? instructionCases(k) : [program(k - LIST.length)]);

// ----- running them ----------------------------------------------------------------------------------------------------

// The memories before a case: the processor's data, then the main memory.
const FILLS = Array.from({ length: 8 }, (_, fill) => Uint32Array.from({ length: 1024 + RAM_WORDS }, (_, i) => {
  let x = Math.imul((i * 8 + fill) ^ 0x5bd1e995, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  return x ^ (x >>> 13);
}));

export class Runner {
  readonly m: Executor;
  private readonly slots = new Map<string, number>();
  constructor(m: Executor) { this.m = m; }

  private mem(name: string): number {
    let s = this.slots.get(name);
    if (s === undefined) this.slots.set(name, s = this.m.memSlot(`chip.${name}`));
    return s;
  }
  private reg(name: string): number {
    let s = this.slots.get(`=${name}`);
    if (s === undefined) this.slots.set(`=${name}`, s = this.m.regSlot(`chip.${name}`));
    return s;
  }
  private get(name: string): bigint { return this.m.regValue(this.reg(name)); }

  private start(c: Case): void {
    const { m } = this;
    const set = (name: string, v: bigint | number): void => m.setRegValue(this.reg(name), BigInt(v));
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const memory = FILLS[c.fill].slice();
    const code = new Uint32Array(1024);
    for (const [address, word] of c.words) {
      const i = (address & 0xffff) >> 2;
      if (address >> 16) memory[1024 + i] = word;
      else if (address >> 12) code[i & 1023] = word;
      else memory[i] = word;
    }
    for (let i = 0; i < 512; i++) m.setMemValue(this.mem('dmem'), i, (BigInt(memory[i * 2]) << 32n) | BigInt(memory[i * 2 + 1]));
    m.writeMemory(this.mem('imem'), code);
    m.writeMemory(this.mem('kinds'), new Uint32Array(1024));
    m.writeMemory(this.mem('rdram'), memory.subarray(1024));
    m.writeMemory(this.mem('spare'), new Uint32Array(RAM_WORDS));
    c.r.forEach((v, i) => m.setMemValue(this.mem('r'), i, BigInt(v)));
    c.v.forEach((v, i) => m.setMemValue(this.mem('v'), i, v));
    for (let i = 0; i < 8; i++) {
      const lane = (n: number): bigint => (c.acc[n * 2 + (i >> 2)] >> BigInt(48 - (i & 3) * 16)) & 0xffffn;
      m.setMemValue(this.mem('acc_high'), i, (lane(0) << 16n) | lane(1));
    }
    for (let h = 0; h < 2; h++) m.setMemValue(this.mem('acc_low'), h, c.acc[4 + h]);
    ['vco', 'vcc', 'vce', 'div_in', 'div_out', 'div_wide'].forEach((name, i) => set(name, c.flags[i]));
    ['break_irq', 'signals', 'semaphore', 'next_chip', 'next_ram', 'next_length', 'next_count', 'next_skip'].forEach((name, i) => set(name, c.state[i]));
    set('halted', 0);
    set('pc', c.pc);
    set('npc', (c.pc + 4) & 0xfff);
  }

  run(c: Case): bigint[] {
    const { m } = this;
    this.start(c);
    let clocks = 0n;
    for (let i = 0; i < c.steps && this.get('halted') === 0n; i++) {
      m.setRegValue(this.reg('debt'), 0n);
      m.clock();
      clocks += this.get('debt') + 1n;
    }
    const out: bigint[] = [];
    const g = (n: string): bigint => this.get(n);
    for (let i = 0; i < 32; i++) out.push(m.memValue(this.mem('r'), i));
    out.push(g('pc'));
    for (let i = 0; i < 64; i++) out.push(m.memValue(this.mem('v'), i));
    for (const shift of [16n, 0n]) {
      for (let h = 0; h < 2; h++) {
        let packed = 0n;
        for (let i = 0; i < 4; i++) packed = (packed << 16n) | ((m.memValue(this.mem('acc_high'), h * 4 + i) >> shift) & 0xffffn);
        out.push(packed);
      }
    }
    for (let h = 0; h < 2; h++) out.push(m.memValue(this.mem('acc_low'), h));
    for (const name of ['vco', 'vcc', 'vce', 'div_in', 'div_out', 'div_wide']) out.push(g(name));
    out.push(clocks);
    const any = (name: string): bigint => (g(name) ? 1n : 0n);
    out.push(g('at_chip'), g('at_ram'), (g('skip') << 20n) | (g('count') << 12n) | g('length'),
      (g('signals') << 7n) | (g('break_irq') << 6n) | (g('stepping') << 5n) | (any('full') << 3n) | (any('busy') << 2n) | (g('broken') << 1n) | g('halted'),
      g('semaphore'), g('sp_irq'), (g('dp_start') << 32n) | g('dp_status'));
    const data = new Digest();
    for (let i = 0; i < 512; i++) {
      const d = m.memValue(this.mem('dmem'), i);
      data.put(Number(d >> 32n));
      data.put(Number(d & 0xffffffffn));
    }
    const code = new Digest();
    const words = new Uint32Array(RAM_WORDS);
    m.copyMemory(this.mem('imem'), words.subarray(0, 1024));
    for (let i = 0; i < 1024; i++) code.put(words[i]);
    const ram = new Digest();
    const spare = new Uint32Array(RAM_WORDS);
    m.copyMemory(this.mem('rdram'), words);
    m.copyMemory(this.mem('spare'), spare);
    for (let i = 0; i < RAM_WORDS; i++) {
      ram.put(words[i]);
      if (spare[i]) ram.put((spare[i] << 24) | i);
    }
    out.push(data.value(), code.value(), ram.value());
    return out;
  }
}
export const makeRunner = (sources: { file: string; text: string }[], tier: (d: ReturnType<typeof elaborate>) => Executor): Runner => new Runner(tier(elaborate(sources, 'rsp_bench')));

// What ares gives for each of UNITS: the first 8 bytes of its SHA-256 in hexadecimal digits.
export const ARES_SAW: readonly string[] = [
  '1f8cfdd89ebed2f9', '53f1ab3e152c8f06', '31c503f7dfbfda24', '24908de58453b237', 'c181613026bacdb6', '1f954a2f6057e63c', 'dd445b9e64b8941b',
  '919561f1e369478f', 'f51ab46cbab5e0f8', '20f6db0ecffa85c1', '806c3e1857f3882c', '4715f5004fa2e006', '88c04fd68def7864', 'caa904359b8286c0',
  '7ccf4ab5f7301ee5', '23d53ce54556083c', 'b80a7709341045f4', 'c8d622c6e95a6b0a', '38a110361f340683', '3dc741649049a5e3', '355bae7f99ba801f',
  'd39cb8c16bcca8e6', 'd661103bfcd3496e', '143d5bb21a6b1726', '565da6d507112f30', '9787039822b36e72', '748efa5bf09578c4', 'b02c572de0353a6d',
  '643173254f2cd10f', 'add06080ad2e1aad', '9976ed819be0cd2b', '0d25e57356fdbd20', '9df0ee3e4422a8ca', '11785e4956785e8e', '33530db505911228',
  'f24ce8266e52f3b9', '6e7084eeb253dd23', '3a742c7dbf8df5a9', '65305a068bccda16', 'f8f94259531b0d50', '842f329acbc6ef42', '51e03d52cfa62a7a',
  'd8bbdb683e03c090', 'aeddca62be0f5e25', '23b74a0597264642', '10237ceb6e3f5389', 'b0cb96ce483d4970', '3793ad85eb213342', 'b44c0f940106f510',
  'c268182fc76427aa', '68d646b33ccdcba7', '87779ce581e1f123', '90400124ed5cbcff', '52a4d0d8eb6a1578', '6f811c8f2a3fdb55', 'ef3613e137450434',
  'a65e26e07747ca30', '3ce13243d46555e8', 'e53c862aa0209c5b', '08e514d71cbde141', '693c1def34d3661c', '8c9944cb5be0bfa9', 'd89599fb25b71c3a',
  '2146d9d6a12c4674', 'b8ba6d015a04f840', 'b6e7a27947facd6f', '829faf09072ab902', '69d91842bb5c8291', '64d2286aa57ec552', 'd5566106c007c98d',
  'befb3f0e268d393b', '06ef5c1a58c57bde', 'ea42a3f5fba1965b', '1f59dc66b797a5c0', '5f4bbef9bd3ebffb', 'c10d2ea49e807935', '90bea2e8d9403992',
  '68973118b6138a1a', '7b9058370dcfd6ae', '6a2a1fa86f1d2501', 'dd283c91ad0ccaab', 'a8d4f59f66e8f7cc', 'deb6fc2a98cdaf28', '6dabd5edb42104cc',
  'da9340cf83464a74', '2251c39fa5dc77a6', 'aa350ee6946393e3', '39b6a0d65374f1af', '411a6ad8621c2f48', '04dc35aa989a2256', '2f1f2c9bcb8f3bb9',
  '7f4df2c5d0acbaf2', 'edc9b459652c8708', '5de7a6e6b65b9aa4', '8cc64b1861de0f37', 'c5a7c807379aee88', '5d45f8683e68be8c', '40b7fa358c15df8b',
  'e30d8e77068b6734', '1b4a2a9489edf4f0', 'db5ff01e6e353f38', '1206d40370c87894', 'f82ed9a3a2969271', '8f8091b1a02836b4', '165d10796cac3559',
  'ff3d9e756a09ca84', 'd0b9fe38a8339290', '2149c6c9e3b0c80f', '956b4492f779deeb', '3c84719d4c79388c', 'c62fb054a662a671', '637d1c35b9460262',
  '9f25a5a17e842fe8', 'c261edc7c67f54fb', 'a7fdf65d3d41bbbe', '5a9007cec54003fe', '61e3ad896d776fdb', '15467c1e46df1048', '4bb35f6e8928c2c3',
  '8dfc4e769b0d4378', '6cee7b169db6aacb', 'e4bc21f2173e5170', 'fa7fd29f9472b9f6', '22a7282898488927', 'ecd61e5d8c1af021', 'c36d275f71f80a06',
  'ec778bf65c2d258d', 'e929eefcbd440058', 'c241b849e7403083', 'b953dced11a54cd0', '247164f7e87666de', '4fbc45b00f33293e', '2a0133e508e5cfa6',
  '305a4f180b3fa2d0', 'ba911aa47eeecb00', '63ff6030c8444dd7', '19edeed366a310ed', 'fa1882faa0976d8a', '39eca2bdf5843d41', '6a34755a194b8955',
  'c9c7b0f43fcf69a0', 'db592b01bb49945a', '6173b190fe8d5f86', '1604acca7f8a2628', 'adde92114b9dc6f8', '7b792c333018ac24', '36a38c7a7b6c5056',
  'e43cc8269126f820', 'f2311dfe08ee3613', '0bcfbf6d1ef0df82', '7602dafff545f475', '369d208adc73e545', '23f39e89e0cf7067', 'e6a608415e4a57d9',
  'dd13e4830d9bf82c', '48230f60bebe7d4e', 'c25be210b15e1c0d', '2c688f83ec62c398', 'f5487037d286a6b8', '66343f8d38590542', 'e18f50d0e877059f',
  '8a360d1d52a466a0', '0f74b660238d04be', 'a767ff4c3dad2955', '9647aa1cfbfb6f4d', 'ebfdaaca99836e51', 'd6384021c57d721e', 'bb28529a6b8a7b19',
  'bf375b48370b067d', '96b6addfb85a6104', '677c05d00acfa548',
];

export const rspAres: Check = {
  id: 'rsp-ares',
  machine: 'rcp',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = makeRunner(sources, wasm);
    const items = UNITS.map((id, k): ItemResult => {
      const ok = digest(BigUint64Array.from(cases(k).flatMap((c) => runner.run(c)))) === ARES_SAW[k];
      return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ["what it leaves differs from what ares's leaves"] };
    });
    return { check: 'rsp-ares', unit: 'instruction or program', items };
  },
};
