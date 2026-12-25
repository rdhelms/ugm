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
// Not compared: how far a transfer is while it runs, for ares moves all of it when its time is over, and so what is
// compared is taken when none runs; writes that start the drawing chip, the reading of its clock, and the two low bits of an address that JR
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
      state: [next(2), next(256), next(2), next(512) * 8, next(2048) * 8, next(64) * 8, next(3), next(16) * 8],
    };
  }
  // A number to write to a register of the state.
  forState(i: number): number {
    const { next } = this;
    switch (i) {
      case 0: return next(4096);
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
    let moving = false; // once a transfer has begun, nothing looks at what it moves or at how far it is
    const state = (e: Entry): number => {
      const read = moving ? READ.filter((n) => n > 3) : READ;
      const reg = e[0] === 'MTC0' ? WRITTEN[next(WRITTEN.length)] : read[next(read.length)];
      const from = few[next(3)];
      if (e[0] === 'MTC0' && (reg === 2 || reg === 3)) moving = true;
      if (e[0] === 'MTC0' && from) start.r[from] = m.forState(reg);
      return ((e[1] | (from << 16) | (reg << 11)) + (next(4) ? 0 : next(2048))) >>> 0;
    };
    const about = (): number => {
      if (entry[3] === 'state' && next(2)) return state(named('MTC0'));
      const plain = moving ? PLAIN.filter((e) => e[3] !== 'memory') : PLAIN;
      return m.word(plain[next(plain.length)], few);
    };
    const it = (): number => {
      if (entry[3] === 'state') return state(entry);
      const w = m.word(entry, few);
      // The accumulator with e 8, 9 or 10; the others give 0.
      return entry[0] === 'VSAR' && next(4) ? ((w & ~ELEMENT) | ((8 + next(3)) << 21)) >>> 0 : w;
    };
    const code = [about(), next(3) ? about() : it(), it(), about(), about()];
    // The processor stops before a transfer can reach what it would run next.
    if (entry[3] === 'state') code.push(named('BREAK')[1]);
    return { ...start, steps: code.length, words: code.map((w, j) => [0x1000 | ((start.pc + j * 4) & 0xfff), w]) };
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
  const transfer = (chip: number, ram: number, length: number, to: 2 | 3): number[] => [
    ...reg(24, chip), mtc0(24, 0), ...reg(25, ram), mtc0(25, 1), ...reg(26, length), mtc0(26, to),
    0x401b3000, 0x1760fffe, 0x00000000, // until the transfer is over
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
        case 1: out.push(...transfer(next(512) * 8, next(2048) * 8, (next(32) * 8) | (next(3) << 12) | (next(8) << 23), next(2) ? 3 : 2).map((w, i) => (i === 0 ? (w & ~0x1000) : w))); break;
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
    main.push(...part(70), ...transfer(0x1000 | OVERLAY, 0x1000 + (i % 3) * 0x400, 0x3f8, 2));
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
    // A transfer that still runs ends while the processor stands.
    const halted = this.get('halted');
    m.setRegValue(this.reg('halted'), 1n);
    while (this.get('busy')) m.clock();
    m.setRegValue(this.reg('halted'), halted);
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
  '3c5dd58657c6e812', '5796dfd289c94b97', 'feba9b4274caf114', 'ab70efaed5a4d18f', '649ffb09f0800329', '5fb375195a74111d', 'c8dc42da66018cd6',
  '68a9d1ddbb329ba8', '2f946c9e4b5f071f', '31a020aae3b6e2c7', '4194d340e606fb07', '1263bab9ac58b256', '2d5018c94f9c8afc', '53932152d67bec6b',
  '555d6c6223b9fb81', 'cfc28af08249b1ea', '22bcbf96c538926a', '4aae86fe4305fbfe', '5cd65986f7f6ef55', 'acc98b016f11a7ec', '3d7e53befcf8665f',
  '42a5c221e7410c31', 'ea0d6855fc0d157e', 'ff875dc7f80bf5cf', 'f07493546e9a2e3d', 'a053444aa4022898', '1626a6cca2022169', '116295a714bef85c',
  '7c55f49391aa1c06', '5888977e22e0f96d', '92c861ba7556b894', '7484ce02bb85a0b0', '4064af598afeaba2', '09d8ede378fd0f41', '69f1cc6177e0886d',
  '282ec54a31d7dc97', 'cfbc3dde64bb83ca', '249b1f863fea0e54', '5f02409a3634c9aa', '99909414709f87df', '5002dc5cd708e780', 'e8615b149cc97fa2',
  'cb913b215bfd4648', 'bf2a1dcb613dcc56', '72ccd6e036535fef', '515f7645e3f6b401', 'b334768ae02705f4', '48d9addc86e60b55', 'd0fbd9e261aeebef',
  '804af35c7e90f209', '5cf4f89df8f35744', 'e8b9d7e6a829e945', 'ed8122d90e4f9807', '2c62e2938a4c32f9', 'b4d3c289853ab2ac', '845de8638e628127',
  '4930e42ca987ead8', '2b64a8215004071f', '14dd4e0941a0428b', '7a3b4a206d33bfc6', 'd0ca78a33690b239', 'de130e6887780424', '96d74d1da9e83786',
  '84df8a177520d3c2', '72e59e2b4fdbbced', '010349ec8e4d17a7', 'd40239af3ee4ac16', '18b28d385a141a3a', '2f2cfbc8913cab49', 'bbfee4003c8a1f04',
  '176ae2471ad01041', 'd66799a9a9c19d15', 'c0bf924ae8c7d7f5', '5b643395df217a89', '27e7a37ffe54c39a', '0da4644426d53b38', 'e5f2fa39885417b7',
  '5a9c5d490f14c0cf', '20e7f6d3657f4e0d', '47c65de36884ecdb', 'e87204309e656729', '58249166bc00b6e9', '42a7dec3562d3102', '435df4a9efce2cc1',
  '500d13c265727aa5', '018559916e5324f3', 'eef61615dcabb6e6', 'bc096500cfb5605e', '8b6f71d503af5c9d', '6330d7b844df776f', '25b144127d3cb747',
  '985dba82ce72d3d3', 'c922f4ce9d290599', 'cb5b804656df2acd', 'e7fc5bc69920dd30', '0734aa41419afa62', '9159a1f8b53da2fc', '74f24fd28b17840f',
  '7335f51ea1374104', 'c0bd8c1594a2ced1', '0e9b2dc0b1eccdcb', 'fb2251de155a6d62', '0f3ec6fe12fd01c4', '7eed9293880a2027', 'ee3ad7f03e39d89f',
  '89f9e9d71a0272c7', 'a6670b0edd5e46ed', 'f4bda856edb2f06a', '59d4b4a4a4a2f75c', 'ec7a1a6c254df71d', '34c57f1312de268b', '97d993bf4e81bf96',
  '08056ba4540c53b5', '95bbf884b59bab4d', '1f6a1233358bfd7b', '43d8d80072ecef74', '624808eefc8e85b1', '511f294da03b51b3', '65d7780dc0dffe3d',
  '7fb8c13f60992c0e', 'a864828eab6af5d6', '7683e6ffb5cafbbb', 'f7b0b53568b74058', 'd2654b6692334ef6', '7e0fb2c24b372449', 'b7c16bd7f5e956e1',
  '72e60a362395aed9', '14e7aa539d4a4bad', '6f9db16ec5438354', '07a6e33eb810c221', '0ddd5e66560c378f', '6e275295c1d15c38', 'e64ea381766f8cf5',
  '5653e5ad3db3df8f', '6ae1e4939603290f', 'bf238a1eb4e8037e', 'bc0fac2ea5b37150', '9ee205a64d51ca33', '8313c5fe4ccc5dea', 'becfaf0993cb4a02',
  '8284177caa7081e4', 'd79e15720e3a8295', '90f8473b3f7dd2a6', 'aa16fde76fd0901f', 'da70e9474c3b3997', '6f58768e2a00b0d9', 'dd45e33b86ada183',
  '62953b0010f9e6ac', 'fa99987a76d3d5de', '3c6da203ad3bc328', 'e8790da11a231c46', '7e73078c569a5832', 'a766fa16037af8f3', '45669fc1ce6e61c5',
  '5dbf1d4d2b924148', 'd6bbd379936cfbf5', 'b2dec92409df55bb', '1b6e428ee58abe51', '4d140f329a234d1a', 'bf4a202bef1c4e9b', '3936f1f9effdff81',
  'e421c9f59408a527', '964eff8006a9f271', '305a2c9a056a7951', 'cebb6540661d7f7e', '66c0d360cd50dfc5', '26dc4c713e4c8c11', '80a510c135fa063d',
  'cb173873538cae55', '6dd60014c477551e', '1e2a5b05d98d2402',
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
