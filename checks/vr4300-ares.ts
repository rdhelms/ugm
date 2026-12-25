// The VR4300 (machines/vr4300, root vr4300_bench) against the processor of ares's Nintendo 64
// (https://github.com/ares-emulator/ares, ISC) at revision ARES_REVISION. The corpus is UGM's own: this file makes the
// cases from a pseudo-random sequence.
//  - For each instruction, CASES cases: the instruction, alone or in the delay slot of a branch, in one of the
//    processor's modes, with registers, a page table, caches and memory of its own.
//  - PROGRAMS programs in the RAM: loads and stores over lines that push each other out of the caches, arithmetic in
//    whole and floating-point numbers, loops, calls, exceptions and their return, and in half of the programs the clock
//    register and its interrupt.
// What is compared after each is every register of the processor, of coprocessor 0 and of the floating-point unit, the
// clocks taken, the memory with its spare bits, both caches and the page table.
// Each unit has the SHA-256 of what ares gives, driven by test/vr4300-ares-oracle.cpp; test/vr4300-ares.test.ts compiles
// ares at that revision (fetched at test time, never stored here), with its interpreter alone, and requires that it
// gives exactly these hashes. The check runs on the WebAssembly tier.
//
// Not compared: the Random register, which ares takes from a random number; and where ares does otherwise than
// machines/vr4300 on purpose or by a shortcut of its own:
//  - SWL, SWR, SDL and SDR are up to three writes in ares, so their clocks differ, a device gets several words, an SDR
//    that takes an exception reports another address, and an SWR past the cache puts the spare bits elsewhere.
//  - ares finds no page for an LLD at an address that is not aligned before it finds that it is not.
//  - An SC or SCD that takes an exception leaves its register in ares changed.
//  - A branch that sets the link register reads it, in ares, after that.
//  - Outside the kernel's mode ares still reads the kernel's own first segment.
//  - ares keeps 2 of the 4 bits 27..24 of the configuration register.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = ['machines/vr4300/bench.ugm', 'machines/vr4300/vr4300.ugm'];
const CASES = 64; // of each instruction
const PROGRAMS = 40;

// ----- the instructions ------------------------------------------------------------------------------------------------

// What an instruction does with its registers: 'math' only computes, 'memory' has an address in rs, 'part' too and
// writes a part of a word, 'jump' goes to one, 'branch' adds to the instruction's, 'system' changes the mode or the
// table, 's' to 'l' take single, double, 32-bit and 64-bit whole numbers in floating-point registers.
type Kind = 'math' | 'memory' | 'part' | 'jump' | 'branch' | 'system' | 's' | 'd' | 'w' | 'l';
// The name, the instruction with 0 in its fields, the bits of its fields.
type Entry = [name: string, op: number, fields: number, kind: Kind];

const RS = 31 << 21, RT = 31 << 16, RD = 31 << 11, SA = 31 << 6, IMM = 0xffff;
const special = (kind: Kind, fields: number, ...list: [string, number][]): Entry[] => list.map(([name, f]) => [name, f, fields, kind]);
const primary = (kind: Kind, fields: number, ...list: [string, number][]): Entry[] => list.map(([name, op]) => [name, (op << 26) >>> 0, fields, kind]);
const regimm = (kind: Kind, ...list: [string, number][]): Entry[] => list.map(([name, op]) => [name, ((1 << 26) | (op << 16)) >>> 0, RS | IMM, kind]);
const floats = (format: number, kind: Kind, ...names: string[]): Entry[] => names.flatMap((name, f): Entry[] =>
  name === '' ? [] : [[`${name}.${kind.toUpperCase()}`, ((0x11 << 26) | (format << 21) | (Number(name.split(' ')[1]) || f)) >>> 0, RT | RD | (name.startsWith('C.') ? 0 : SA), kind]]);
const CONDITIONS = ['F', 'UN', 'EQ', 'UEQ', 'OLT', 'ULT', 'OLE', 'ULE', 'SF', 'NGLE', 'SEQ', 'NGL', 'LT', 'NGE', 'LE', 'NGT'].map((c, i) => `C.${c} ${0x30 + i}`);
const TO_WHOLE = ['ROUND.L 8', 'TRUNC.L 9', 'CEIL.L 10', 'FLOOR.L 11', 'ROUND.W 12', 'TRUNC.W 13', 'CEIL.W 14', 'FLOOR.W 15', 'CVT.W 36', 'CVT.L 37'];
const LIST: Entry[] = [
  ...special('math', RT | RD | SA, ['SLL', 0], ['SRL', 2], ['SRA', 3], ['DSLL', 0x38], ['DSRL', 0x3a], ['DSRA', 0x3b], ['DSLL32', 0x3c], ['DSRL32', 0x3e], ['DSRA32', 0x3f]),
  ...special('math', RS | RT | RD, ['SLLV', 4], ['SRLV', 6], ['SRAV', 7], ['DSLLV', 0x14], ['DSRLV', 0x16], ['DSRAV', 0x17], ['ADD', 0x20], ['ADDU', 0x21], ['SUB', 0x22], ['SUBU', 0x23],
    ['AND', 0x24], ['OR', 0x25], ['XOR', 0x26], ['NOR', 0x27], ['SLT', 0x2a], ['SLTU', 0x2b], ['DADD', 0x2c], ['DADDU', 0x2d], ['DSUB', 0x2e], ['DSUBU', 0x2f]),
  ...special('jump', RS, ['JR', 8]), ...special('jump', RS | RD, ['JALR', 9]),
  ...special('math', 0x3ffffc0, ['SYSCALL', 0xc], ['BREAK', 0xd]), ...special('math', SA, ['SYNC', 0xf]),
  ...special('math', RD, ['MFHI', 0x10], ['MFLO', 0x12]), ...special('math', RS, ['MTHI', 0x11], ['MTLO', 0x13]),
  ...special('math', RS | RT, ['MULT', 0x18], ['MULTU', 0x19], ['DIV', 0x1a], ['DIVU', 0x1b], ['DMULT', 0x1c], ['DMULTU', 0x1d], ['DDIV', 0x1e], ['DDIVU', 0x1f],
    ['TGE', 0x30], ['TGEU', 0x31], ['TLT', 0x32], ['TLTU', 0x33], ['TEQ', 0x34], ['TNE', 0x36], ['no instruction, SPECIAL', 5], ['no instruction, SPECIAL 28h', 0x28]),
  ...regimm('branch', ['BLTZ', 0], ['BGEZ', 1], ['BLTZL', 2], ['BGEZL', 3], ['BLTZAL', 0x10], ['BGEZAL', 0x11], ['BLTZALL', 0x12], ['BGEZALL', 0x13]),
  ...regimm('math', ['TGEI', 8], ['TGEIU', 9], ['TLTI', 0xa], ['TLTIU', 0xb], ['TEQI', 0xc], ['TNEI', 0xe], ['no instruction, REGIMM', 0x14]),
  ...primary('branch', 0x3ffffff, ['J', 2], ['JAL', 3]),
  ...primary('branch', RS | RT | IMM, ['BEQ', 4], ['BNE', 5], ['BEQL', 0x14], ['BNEL', 0x15]), ...primary('branch', RS | IMM, ['BLEZ', 6], ['BGTZ', 7], ['BLEZL', 0x16], ['BGTZL', 0x17]),
  ...primary('math', RS | RT | IMM, ['ADDI', 8], ['ADDIU', 9], ['SLTI', 0xa], ['SLTIU', 0xb], ['ANDI', 0xc], ['ORI', 0xd], ['XORI', 0xe], ['DADDI', 0x18], ['DADDIU', 0x19]),
  ...primary('math', RT | IMM, ['LUI', 0xf]), ...primary('math', 0x3ffffff, ['no instruction, 1Ch', 0x1c], ['COP3', 0x13], ['LWC3', 0x33], ['SWC3', 0x3b]),
  ...primary('memory', RS | RT | IMM, ['LB', 0x20], ['LH', 0x21], ['LWL', 0x22], ['LW', 0x23], ['LBU', 0x24], ['LHU', 0x25], ['LWR', 0x26], ['LWU', 0x27], ['LD', 0x37], ['LDL', 0x1a], ['LDR', 0x1b],
    ['SB', 0x28], ['SH', 0x29], ['SW', 0x2b], ['SD', 0x3f], ['LL', 0x30], ['LLD', 0x34], ['SC', 0x38], ['SCD', 0x3c], ['LWC1', 0x31], ['LDC1', 0x35], ['SWC1', 0x39], ['SDC1', 0x3d]),
  ...primary('part', RS | RT | IMM, ['SWL', 0x2a], ['SWR', 0x2e], ['SDL', 0x2c], ['SDR', 0x2d]),
  ...[0, 4, 8, 0x10, 0x14, 0x18, 1, 5, 9, 0xd, 0x11, 0x15, 0x19, 2].map((o): Entry => [`CACHE ${o}`, ((0x2f << 26) | (o << 16)) >>> 0, RS | IMM, 'memory']),
  ['MFC0', 0x40000000, RT | RD, 'system'], ['DMFC0', 0x40200000, RT | RD, 'system'], ['MTC0', 0x40800000, RT | RD, 'system'], ['DMTC0', 0x40a00000, RT | RD, 'system'],
  ['TLBR', 0x42000001, 0, 'system'], ['TLBWI', 0x42000002, 0, 'system'], ['TLBWR', 0x42000006, 0, 'system'], ['TLBP', 0x42000008, 0, 'system'], ['ERET', 0x42000018, 0, 'system'],
  ['no instruction, COP0', 0x40600000, RT | RD, 'system'],
  ['MFC2', 0x48000000, RT | RD, 'math'], ['DMFC2', 0x48200000, RT | RD, 'math'], ['CFC2', 0x48400000, RT | RD, 'math'], ['MTC2', 0x48800000, RT | RD, 'math'], ['DMTC2', 0x48a00000, RT | RD, 'math'],
  ['CTC2', 0x48c00000, RT | RD, 'math'], ['no instruction, COP2', 0x4a000000, 0xffff, 'math'],
  ['MFC1', 0x44000000, RT | RD, 'l'], ['DMFC1', 0x44200000, RT | RD, 'l'], ['CFC1', 0x44400000, RT | RD, 'l'], ['no instruction, DCFC1', 0x44600000, RT | RD, 'l'], ['MTC1', 0x44800000, RT | RD, 'l'],
  ['DMTC1', 0x44a00000, RT | RD, 'l'], ['CTC1', 0x44c0f800, RT, 'l'], ['BC1F', 0x45000000, IMM, 'branch'], ['BC1T', 0x45010000, IMM, 'branch'], ['BC1FL', 0x45020000, IMM, 'branch'],
  ['BC1TL', 0x45030000, IMM, 'branch'],
  ...floats(16, 's', 'ADD', 'SUB', 'MUL', 'DIV', 'SQRT', 'ABS', 'MOV', 'NEG', ...TO_WHOLE, 'CVT.S 32', 'CVT.D 33', 'no instruction 40', ...CONDITIONS),
  ...floats(17, 'd', 'ADD', 'SUB', 'MUL', 'DIV', 'SQRT', 'ABS', 'MOV', 'NEG', ...TO_WHOLE, 'CVT.S 32', 'CVT.D 33', 'no instruction 40', ...CONDITIONS),
  ...floats(20, 'w', 'CVT.S 32', 'CVT.D 33', 'no instruction 36'), ...floats(21, 'l', 'CVT.S 32', 'CVT.D 33', 'no instruction 37'),
];
export const INSTRUCTIONS: readonly string[] = LIST.map(([name]) => name);

export type Next = (n: number) => number;
export function sequence(seed: number): Next {
  let s = seed >>> 0;
  return (n) => {
    s = (s + 0x9e3779b9) >>> 0;
    let x = Math.imul(s ^ (s >>> 16), 0x21f0aaad);
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
    return ((x ^ (x >>> 15)) >>> 0) % n;
  };
}

// The registers of coprocessor 0 that a case sets, in this order, and those that it compares.
const SET = [0, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 26, 28, 30];
const COMPARED = [0, 2, 3, 4, 5, 6, 8, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 26, 28, 30, 31];
export const RESULT = 67 + COMPARED.length + 8;
const RAM_WORDS = 65536;

export type Case = {
  steps: number; // instructions to run
  timed: boolean; // whether its clocks are compared
  goesOn: boolean; // whether memory and caches are as the last case left them
  r: bigint[]; hi: bigint; lo: bigint; pc: bigint; f: bigint[];
  system: bigint[]; // the registers of SET
  link: number; fcsr: number; latch: bigint; latch2: bigint;
  words: [address: number, word: number][];
};

const G = 1, V = 2, D = 4, cachedAs = (c: number): number => c << 3;
const page = (address: number, bits: number): bigint => BigInt((address >>> 12) << 6 | bits);
// PageMask, EntryHi, EntryLo0, EntryLo1.
export const TABLE: [bigint, bigint, bigint, bigint][] = [
  [0x1e000n, 0x00400000n, page(0, G | V | D | cachedAs(3)), page(0x10000, G | V | D | cachedAs(3))],
  [0n, 0x10000005n, page(0x12000, V | D | cachedAs(3)), page(0x13000, V | cachedAs(2))],
  [0n, 0x10002005n, page(0x14000, D | cachedAs(3)), page(0x30000, V | D | cachedAs(0))],
  [0n, 0x10004006n, page(0x14000, V | D | cachedAs(3)), page(0x15000, V | D | cachedAs(3))],
  [0x6000n, 0x7fff8000n, page(0x18000, G | V | D | cachedAs(2)), page(0x1c000, G | V | D | cachedAs(3))],
  [0n, 0xc00000ffe0000000n, page(0x20000, G | V | D | cachedAs(3)), page(0x21000, G | V | D | cachedAs(2))],
  [0x1fe000n, 0xc00000ffc0000000n, page(0, G | V | D | cachedAs(3)), page(0x100000, G | V | D | cachedAs(3))],
  [0n, 0x0000001234560000n, page(0x22000, G | V | D | cachedAs(3)), page(0x23000, G | V | D | cachedAs(3))],
  [0n, 0x4000000000010000n, page(0x24000, G | V | D | cachedAs(3)), page(0x25000, G | V | D | cachedAs(2))],
  [0n, 0xc000000000010000n, page(0x26000, G | V | D | cachedAs(3)), page(0x27000, G | V | D | cachedAs(3))],
  [0n, 0x20000000n, page(0x04000000, G | V | D | cachedAs(2)), page(0, 0)],
];

const WIDE = [0n, 1n, 0x7fn, 0x80n, 0x7fffn, 0x8000n, 0xffffn, 0x7fffffffn, 0x80000000n, 0xffffffffn, 0x100000000n, 0x7fffffffffffffffn, 0x8000000000000000n, 0xffffffffffffffffn,
  0xffffffff80000000n, 0xffffffff7fffffffn, 0xffffffffffff8000n];
const SINGLES = [0, 0x80000000, 0x3f800000, 0xbf800000, 0x7f800000, 0xff800000, 0x7fc00000, 0x7f812345, 1, 0x007fffff, 0x00800000, 0x80800000, 0x7f7fffff, 0x3f000000, 0xbf000000, 0x4f000000, 0xcf000000,
  0x4effffff, 0x3fc00000, 0x40200000, 0x5a000000, 0xda000000, 0x59ffffff, 0x3f7fffff, 0x33800000];
const DOUBLES = [0n, 0x8000000000000000n, 0x3ff0000000000000n, 0xbff0000000000000n, 0x7ff0000000000000n, 0xfff0000000000000n, 0x7ff8000000000000n, 0x7ff0000012345678n, 1n, 0x000fffffffffffffn,
  0x0010000000000000n, 0x7fefffffffffffffn, 0x3fe0000000000000n, 0xbfe0000000000000n, 0x41e0000000000000n, 0xc1e0000000000000n, 0xc1e0000000100000n, 0x41dfffffffe00000n, 0x41dfffffffc00000n,
  0x3ff8000000000000n, 0x4004000000000000n, 0x4340000000000000n, 0xc340000000000000n, 0x433fffffffffffffn, 0x47efffffe0000000n, 0x47efffffffffffffn, 0x3810000000000000n, 0x380fffffffffffffn];

const signed32 = (v: number): bigint => BigInt.asUintN(64, BigInt(v | 0));
const u64 = (v: bigint): bigint => BigInt.asUintN(64, v);

class Maker {
  readonly next: Next;
  constructor(seed: number) { this.next = sequence(seed); }
  any32 = (): number => (this.next(65536) * 65536 + this.next(65536)) >>> 0;
  any64 = (): bigint => (BigInt(this.any32()) << 32n) | BigInt(this.any32());
  value = (): bigint => {
    switch (this.next(4)) {
      case 0: return WIDE[this.next(WIDE.length)];
      case 1: return this.any64();
      case 2: return this.any64() >> BigInt(this.next(64));
      default: return signed32(this.any32() >> this.next(32));
    }
  };
  single = (): number => {
    if (this.next(3) === 0) return SINGLES[this.next(SINGLES.length)];
    const e = [this.next(256), 120 + this.next(20), 127 + this.next(60), 1 + this.next(12), 240 + this.next(15)][this.next(5)];
    const m = this.next(2) ? this.any32() & 0x7fffff : (this.next(256) << 15) & 0x7fffff;
    return ((this.next(2) << 31) | (e << 23) | m) >>> 0;
  };
  double = (): bigint => {
    if (this.next(3) === 0) return DOUBLES[this.next(DOUBLES.length)];
    const e = [this.next(2048), 1016 + this.next(20), 1023 + this.next(60), 1 + this.next(12), 2032 + this.next(15), 1023 - 160 + this.next(320)][this.next(6)];
    const m = this.next(2) ? this.any64() & 0xfffffffffffffn : BigInt(this.next(256)) << 44n;
    return (BigInt(this.next(2)) << 63n) | (BigInt(e) << 52n) | m;
  };
  float = (kind: Kind): bigint => {
    const upper = BigInt(this.any32()) << 32n;
    if (kind === 's') return upper | BigInt(this.single());
    if (kind === 'd') return this.double();
    if (kind === 'w') return upper | BigInt(this.next(3) ? this.any32() >>> this.next(32) : [0, 1, 0x7fffffff, 0x80000000, 0xffffffff, 0x01000001, 0x7fffffc0][this.next(7)]);
    return this.next(3) ? u64(BigInt.asIntN(64, this.any64()) >> BigInt(this.next(64))) : this.value();
  };
  // A place in the RAM: few lines of the caches, so that accesses meet.
  place = (): number => 0x10000 + this.next(4) * 0x2000 + this.next(3) * 0x10 + this.next(16);
  // An address, now and then one that means nothing, for a processor in kernel mode or not.
  address = (kernel: boolean, most: number): bigint => {
    let x = this.place();
    if (this.next(8) !== 0) x &= ~(most - 1);
    const inPage = x & 0xfff;
    const both = x & 0x1fff;
    if (this.next(40) === 0) return this.any64() & ~0xffffffffe0000000n;
    switch (this.next(kernel ? 14 : 8)) {
      case 0: return 0x10000000n + BigInt(both);
      case 1: return 0x10002000n + BigInt(both);
      case 2: return BigInt(0x10004000 + inPage);
      case 3: return BigInt(0x7fff8000 + (x & 0x7fff));
      case 4: return 0x1234560000n + BigInt(both);
      case 5: return [0x4000000000010000n, 0xc000000000010000n, 0xffffffffe0000000n, 0xffffffffc0000000n][this.next(4)] + BigInt(both);
      case 6: return BigInt(0x00400000 + (x & 0x1ffff));
      case 7: return 0x20000000n + BigInt(inPage);
      case 8: return 0xffffffffa4000000n + BigInt(inPage);
      case 9: return [0x9000000000000000n, 0x9800000000000000n, 0x8000000000000000n][this.next(3)] + BigInt(x);
      case 10: return 0xffffffffa0000000n + BigInt(x);
      default: return 0xffffffff80000000n + BigInt(x);
    }
  };
}

const rsOf = (w: number): number => (w >>> 21) & 31;

function instructionCases(k: number): Case[] {
  const [name, op, fields, kind] = LIST[k];
  const m = new Maker(k * 0x9e3779b1 + 7);
  const { next } = m;
  const out: Case[] = [];
  const isLoad = kind === 'memory' || kind === 'part';
  for (let c = 0; c < CASES; c++) {
    let word = (op | (m.any32() & fields)) >>> 0;
    if (isLoad) while (rsOf(word) === 0) word = (op | (m.any32() & fields)) >>> 0;
    if (name.includes('AL')) while (rsOf(word) === 31) word = (op | (m.any32() & fields)) >>> 0;
    if ((name === 'MFC0' || name === 'DMFC0') && ((word >>> 11) & 31) === 1) word += 0x800;
    // The mode: kernel with addresses of 32 and 64 bits, supervisor and user.
    const mode = next(10);
    const kernel = mode < 7;
    const x64 = next(3) === 0;
    let status = (kernel ? 0 : mode === 7 ? 1 << 3 : 2 << 3) | (x64 ? 0xe0 : 0);
    status |= (next(8) ? 1 << 29 : 0) | (next(2) << 26) | (next(4) ? 1 << 28 : 0) | (next(3) ? 1 << 30 : 0);
    if (kernel && next(8) === 0) status |= 2;
    if (name === 'no instruction, COP0') status |= 1 << 28;
    const interrupt = kind !== 'system' && next(12) === 0;
    if (interrupt) status |= 0x8301;
    const inSlot = kind !== 'branch' && kind !== 'jump' && kind !== 'system' && next(4) === 0;
    // Each case that goes on from others has code in a place of its own, so that no old line of the cache holds other code.
    const at = 0x1000 + (c % 8) * 0x1780 + next(0x5d8) * 4;
    const pc = !kernel ? 0x00400000n + BigInt(at) : next(8) === 0 ? 0xffffffffa0000000n + BigInt(at) : 0xffffffff80000000n + BigInt(at);
    const r = Array.from({ length: 32 }, (_, i) => (i === 0 ? 0n : m.value()));
    if (kind === 'branch' && next(2)) r[(word >>> 16) & 31] = r[rsOf(word)];
    r[0] = 0n;
    if (kind === 'jump') r[rsOf(word)] = rsOf(word) === 0 ? 0n : m.address(kernel, 4);
    if (isLoad) {
      const size = /^[LS]D|^LLD|^SCD/.test(name) ? 8 : /^[LS]H/.test(name) ? 2 : /^[LS]B/.test(name) ? 1 : 4;
      let to = m.address(kernel, name.length === 3 && 'LR'.includes(name[2]) && name !== 'LLD' ? 1 : size);
      if (name === 'LLD') to &= ~7n;
      if (kind === 'part') {
        // Where nothing but memory answers; with SDR and SWR where nothing refuses, and with SWR through the cache.
        while ((to & 0xffffffffff000000n) === 0xffffffffa4000000n || (to >> 12n) === 0x20000n || (!x64 && BigInt.asUintN(64, BigInt.asIntN(32, to)) !== to)) to = m.address(kernel, 1);
        if (name === 'SDR' || name === 'SWR') to = (kernel ? [0x00400000n, 0xffffffff80000000n, 0xffffffffa0000000n][next(name === 'SDR' ? 3 : 2)] : 0x00400000n) + BigInt(m.place());
      }
      if (name.startsWith('SC') || name.startsWith('CACHE')) to = 0xffffffff80000000n + BigInt(m.place() & ~7);
      r[rsOf(word)] = u64(to - BigInt((word << 16) >> 16));
    }
    if ((name.startsWith('SC') || name.startsWith('CACHE')) && !kernel) status &= ~0x18;
    const f = Array.from({ length: 32 }, () => m.float(isLoad || kind === 'math' ? 'l' : kind));
    const count = m.any32();
    const system = SET.map((n): bigint => {
      switch (n) {
        case 0: return BigInt(next(12) ? next(12) : next(64));
        case 2: case 3: return next(3) ? page(next(64) << 12, next(64)) : m.any64();
        case 5: return BigInt([0, 0x6000, 0x1e000, 0x7e000, 0x1ffe000, 0xa000, 0x4000][next(7)]);
        case 6: return name === 'TLBWR' ? 31n : BigInt(next(32));
        case 9: return BigInt(count);
        case 10: return kind === 'system' && next(2) ? [TABLE[next(TABLE.length)][1], m.any64()][next(2)] : BigInt(5 + next(4) * (next(4) ? 0 : 1));
        case 11: return BigInt(kind === 'part' ? (count - 1) >>> 0 : next(6) ? m.any32() : (count + 1 + next(3)) >>> 0);
        case 12: return BigInt(status >>> 0);
        case 13: return BigInt(interrupt && next(2) ? next(4) << 8 : next(8) ? 0 : next(4) << 8);
        case 14: case 30: return next(2) ? 0xffffffff80001000n + BigInt(next(4096) * 4) : m.value();
        case 16: return next(2) ? 0x8000n | BigInt(next(16)) : (m.any64() & ~0xc000000n) | 0x8000n;
        case 28: return BigInt((next(64) << 8) | (next(4) << 6));
        default: return m.any64();
      }
    });
    if (status & 1 && !interrupt) throw new Error('interrupts on');
    const enables = next(3) === 0 ? next(32) << 7 : 0;
    const words: [number, number][] = [];
    if (inSlot) words.push([at, 0x10000000 + 4 + next(100)]);
    words.push([at + words.length * 4, word]);
    words.push([at + words.length * 4, 0], [at + words.length * 4 + 4, 0]);
    out.push({
      steps: kind === 'system' ? 1 : 2, timed: kind !== 'part', goesOn: c % 8 !== 0,
      r, hi: m.any64(), lo: m.any64(), pc, f, system, link: next(3) ? 1 : 0,
      fcsr: next(4) | (next(32) << 2) | enables | (next(2) << 23) | (next(2) << 24), latch: m.any64(), latch2: m.any64(), words,
    });
  }
  return out;
}

// ----- the programs ----------------------------------------------------------------------------------------------------

const K0 = 26, K1 = 27, ZERO = 0;
const immediate = (op: number, rt: number, rs: number, imm: number): number => ((op << 26) | (rs << 21) | (rt << 16) | (imm & 0xffff)) >>> 0;
const shift = (f: number, rd: number, rt: number, by: number): number => (rt << 16) | (rd << 11) | (by << 6) | f;
const fromSystem = (rt: number, rd: number): number => 0x40200000 | (rt << 16) | (rd << 11);
const toSystem = (rt: number, rd: number): number => (0x40a00000 | (rt << 16) | (rd << 11)) >>> 0;
const ERET = 0x42000018, TLBWI = 0x42000002;
const [ADDIU, ANDI, ORI, DADDIU, BNE, BLTZ] = [9, 0xc, 0xd, 0x19, 5, 1];

// Without a page for an address: one of 16 entries of the table gets the pages of RAM that its number says.
const NO_PAGE = [
  fromSystem(K0, 8), shift(2, K0, K0, 13), immediate(ANDI, K0, K0, 15), immediate(ADDIU, K1, K0, 16), toSystem(K1, 0),
  shift(0, K0, K0, 7), immediate(ORI, K1, K0, (0x10000 >> 6) | G | V | D | cachedAs(3)), toSystem(K1, 2), immediate(ADDIU, K1, K1, 0x40), toSystem(K1, 3), toSystem(ZERO, 5),
  TLBWI, ERET,
];
// Another exception: an interrupt sets the time of the next; anything else goes on after the instruction, or after the
// branch that it follows.
const EXCEPTION = [
  fromSystem(K0, 13), shift(0x3c, K0, K0, 0), shift(0x3f, K0, K0, 0), immediate(ANDI, K1, K0, 0x7c), immediate(BNE, ZERO, K1, 6), 0,
  fromSystem(K1, 9), immediate(ADDIU, K1, K1, 311), toSystem(K1, 11), toSystem(ZERO, 13), ERET,
  immediate(ADDIU, 25, 25, 1), fromSystem(K1, 14), immediate(BLTZ, 0, K0, 2), immediate(DADDIU, K1, K1, 4), immediate(BNE, 25, ZERO, 2), 0,
  immediate(DADDIU, K1, K1, 4), toSystem(K1, 14), ERET,
];

function program(k: number): Case {
  const m = new Maker(k * 0x9e3779b1 + 77);
  const { next } = m;
  const timed = k % 2 === 0, user = k % 4 > 1, x64 = next(2) === 1;
  const BASES = 16, LOOPS = 20; // registers 16 to 19 hold addresses, 20 the turns left
  const FREE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 22, 23, 24, 28, 29, 30];
  const free = (): number => FREE[next(FREE.length)];
  const some = LIST.map((entry, i) => ({ entry, i })).filter(({ entry: [name, , , kind] }) =>
    kind !== 'jump' && name !== 'J' && name !== 'JAL' && !(timed && kind === 'part') && !(user && name === 'SDR')
      && !/^CACHE [89]$/.test(name) && !(kind === 'system' && /^(ERET|TLB[RW]|D?MT)/.test(name)));
  const of = (test: (kind: Kind) => boolean): Entry[] => some.filter(({ entry }) => test(entry[3])).map(({ entry }) => entry);
  const memory = of((d) => d === 'memory' || d === 'part'), branches = of((d) => d === 'branch'), floating = of((d) => 'sdwl'.includes(d));
  const others = [...of((d) => d === 'math'), ...LIST.filter(([name]) => /^D?MT[CHL][1OI2]?/.test(name) && !/C0/.test(name))], system = of((d) => d === 'system');
  const one = ([name, op, fields, kind]: Entry): number => {
    let w = (op | (m.any32() & fields)) >>> 0;
    const put = (at: number, v: number): void => { if ((fields >>> at) & 1) w = ((w & ~(31 << at)) | (v << at)) >>> 0; };
    if (kind === 'memory' || kind === 'part') {
      const wide = /^[LS]D|^LLD|^SCD/.test(name) ? 7 : /^[LS]H/.test(name) ? 1 : /^[LS]B/.test(name) || /^[LS]W[LR]/.test(name) ? 0 : 3;
      const settled = /^SC|^LL|^CACHE|^SDR|^SWR/.test(name);
      put(21, BASES + (settled ? 0 : next(next(8) || wide === 7 ? 3 : 4))); // a doubleword of a device stops the processor
      if (!/C1$/.test(name) && !name.startsWith('CACHE')) put(16, free());
      return ((w & 0xffff0000) | (next(0x100) & ~(!settled && next(40) === 0 ? 0 : wide))) >>> 0;
    }
    if (kind === 'branch') {
      put(21, free());
      if (!/^BC1|AL/.test(name) && (fields & RT)) put(16, free());
      return ((w & 0xffff0000) | (1 + next(5))) >>> 0;
    }
    if (kind === 'system') {
      put(16, free());
      put(11, (timed ? [9, 9, 8, 12, 13, 14, 10, 4, 20, 2, 7] : [8, 12, 13, 14, 10, 4, 20, 2, 7])[next(timed ? 11 : 9)]);
      return w;
    }
    if (kind === 'math' || (op >>> 21 & 31) < 8) {
      if (kind === 'math') { put(21, free()); if (op >>> 26 !== 0x12) put(11, free()); }
      put(16, free());
    }
    return w;
  };
  const body = (n: number, calls: boolean): number[] => {
    const out: number[] = [];
    let after = false;
    while (out.length < n) {
      const pick = next(20);
      if (pick < 3 && !after) {
        const [entry] = [branches[next(branches.length)]];
        if (!calls && entry[0].includes('AL')) continue;
        out.push(one(entry));
        after = true;
        continue;
      }
      if (pick === 3) out.push(immediate(ADDIU, BASES + 1, BASES + 1, next(4) * 0x1010));
      else if (pick === 4) out.push(immediate(ADDIU, BASES, BASES, 0x10));
      else if (pick === 5) out.push(one(system[next(system.length)]));
      else if (pick < 12) out.push(one(memory[next(memory.length)]));
      else if (pick < 16) out.push(one(floating[next(floating.length)]));
      else out.push(one(others[next(others.length)]));
      after = false;
    }
    return [...out, 0, 0, 0, 0, 0, 0];
  };
  const at = 0x1000;
  const code = body(30 + next(60), true);
  const call = code.length;
  code.push(0, 0, ...body(20 + next(40), true), immediate(ADDIU, LOOPS, LOOPS, -1));
  code.push(immediate(BNE, 0, LOOPS, -(code.length + 1)), 0, 0x1000ffff, 0);
  const sub = code.length;
  code.push(...body(20 + next(30), false), 0x03e00008, immediate(ADDIU, 21, 21, 1));
  const from = user ? 0x00400000n : next(4) === 0 ? 0xffffffffa0000000n : 0xffffffff80000000n;
  code[call] = (0x0c000000 | ((Number(from & 0xffffffcn) + at + sub * 4) >>> 2 & 0x3ffffff)) >>> 0;
  const r = Array.from({ length: 32 }, () => m.value());
  r[0] = 0n;
  const pages = [0x00100000n, 0x30100000n, 0x5ff00000n, 0x00300000n];
  r[BASES] = (user ? 0x50000000n : 0xffffffff80000000n) + 0x10000n;
  r[BASES + 1] = pages[next(4)] + BigInt(next(16) * 0x1000);
  r[BASES + 2] = user || next(2) ? pages[next(4)] + BigInt(next(16) * 0x2000 + next(16) * 16) : 0xffffffffa0010000n;
  r[BASES + 3] = user ? 0x20000000n : 0xffffffffa4000000n;
  r[LOOPS] = 60n;
  const set = new Map<number, bigint>([
    [10, 5n], [11, timed ? 200n : 0xffffffffn], [12, BigInt(0x74000000 | (user ? 0x10 : 0) | (user ? 0 : 1 << 28) | (x64 ? 0xe0 : 0) | (timed ? 0x8001 : 0))], [16, 0x8003n],
  ]);
  const words = [[0, NO_PAGE], [0x80, NO_PAGE], [0x180, EXCEPTION], [at, code]].flatMap(([to, list]) =>
    (list as number[]).map((w, i): [number, number] => [(to as number) + i * 4, w >>> 0]));
  return {
    steps: 5000, timed, goesOn: false, r, hi: m.any64(), lo: m.any64(), pc: from + BigInt(at), f: Array.from({ length: 32 }, (_, i) => m.float('sdwl'[i % 4] as Kind)),
    system: SET.map((n) => set.get(n) ?? 0n), link: 0, fcsr: next(4) | (next(2) << 24) | (next(3) === 0 ? next(32) << 7 : 0), latch: 0n, latch2: 0n, words,
  };
}

export const UNITS: readonly string[] = [...INSTRUCTIONS, ...Array.from({ length: PROGRAMS }, (_, k) => `program ${k + 1}`)];
export const cases = (k: number): Case[] => (k < LIST.length ? instructionCases(k) : [program(k - LIST.length)]);

// ----- running them ----------------------------------------------------------------------------------------------------

// What memory holds before a case that does not go on from another: no operations up to 1000h, then numbers that follow
// from their place.
const PATTERN = Uint32Array.from({ length: RAM_WORDS }, (_, i) => {
  if (i < 0x400) return 0;
  let x = Math.imul((i * 4) ^ 0x5bd1e995, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  return x ^ (x >>> 13);
});
export class Digest {
  a = 1;
  b = 2;
  put(v: number): void {
    this.a = Math.imul(this.a ^ v, 0x01000193);
    this.b = Math.imul(this.b ^ (this.a >>> 15), 0x85ebca6b);
  }
  value(): bigint { return (BigInt(this.a >>> 0) << 32n) | BigInt(this.b >>> 0); }
}

export class Runner {
  readonly m: Executor;
  private readonly slots = new Map<string, number>();
  private readonly ram = new Uint32Array(RAM_WORDS);
  private readonly spare = new Uint32Array(RAM_WORDS);
  private readonly tags = new Uint32Array(512);
  private readonly dtags = new Uint32Array(512);
  private readonly code = new Uint32Array(4096);
  private readonly device = new Uint32Array(1024);
  constructor(m: Executor) { this.m = m; }

  private mem(name: string): number {
    let s = this.slots.get(name);
    if (s === undefined) this.slots.set(name, s = this.m.memSlot(`cpu.${name}`));
    return s;
  }
  private reg(name: string): number {
    let s = this.slots.get(`=${name}`);
    if (s === undefined) this.slots.set(`=${name}`, s = this.m.regSlot(`cpu.${name}`));
    return s;
  }
  private get(name: string): bigint { return this.m.regValue(this.reg(name)); }
  private set(name: string, v: bigint): void { this.m.setRegValue(this.reg(name), v); }

  private start(c: Case): void {
    const { m } = this;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    if (!c.goesOn) {
      m.writeMemory(this.mem('rdram'), PATTERN);
      m.writeMemory(this.mem('spare'), new Uint32Array(RAM_WORDS));
      m.writeMemory(this.mem('itag'), new Uint32Array(512));
      m.writeMemory(this.mem('dtag'), new Uint32Array(512));
      m.writeMemory(this.mem('icode'), new Uint32Array(4096));
      for (let i = 0; i < 1024; i++) m.setMemValue(this.mem('dline'), i, 0n);
      this.device.set(PATTERN.subarray(0x400, 0x800));
    }
    for (let e = 0; e < 32; e++) {
      const [mask, hi, lo0, lo1] = TABLE[e] ?? [0n, 0n, 0n, 0n];
      const marks = Number(mask) & 0x1554000;
      const inside = marks | (marks >> 1) | 0x1fff;
      const g = lo0 & lo1 & 1n;
      m.setMemValue(this.mem('tlb_mask'), e, BigInt(inside));
      m.setMemValue(this.mem('tlb_hi'), e, (hi & 0xc00000ffffffe0ffn & ~BigInt(inside & ~0x1fff)) | (g << 12n));
      m.setMemValue(this.mem('tlb_lo'), e * 2, (lo0 & 0x3fffffen) | g);
      m.setMemValue(this.mem('tlb_lo'), e * 2 + 1, (lo1 & 0x3fffffen) | g);
    }
    c.r.forEach((v, i) => m.setMemValue(this.mem('r'), i, v));
    c.f.forEach((v, i) => m.setMemValue(this.mem('f'), i, v));
    this.set('hi', c.hi); this.set('lo', c.lo); this.set('pc', c.pc); this.set('npc', u64(c.pc + 4n));
    const s = new Map(SET.map((n, i) => [n, c.system[i]]));
    const low = (n: number, mask: number): bigint => s.get(n)! & BigInt(mask >>> 0);
    this.set('index', low(0, 0x8000003f));
    this.set('entry_lo0', low(2, 0x3fffffff));
    this.set('entry_lo1', low(3, 0x3fffffff));
    this.set('page_table', s.get(4)! >> 23n);
    this.set('page_mask', low(5, 0x01ffe000));
    this.set('wired', low(6, 63));
    this.set('entry_hi', s.get(10)! & 0xc00000ffffffe0ffn);
    this.set('compare', low(11, 0xffffffff));
    this.set('status', low(12, 0xff57ffff));
    this.set('software', (s.get(13)! >> 8n) & 3n);
    this.set('epc', s.get(14)!);
    this.set('config', 0x7006e460n & 0xf0ff7ff0n | low(16, 0x0f00800f));
    this.set('linked', low(17, 0xffffffff));
    this.set('watch_lo', low(18, 0xfffffffb));
    this.set('watch_hi', low(19, 15));
    this.set('xpage_table', s.get(20)! >> 33n);
    this.set('parity', low(26, 255));
    this.set('tag_lo', low(28, 0xffffffff));
    this.set('error_epc', s.get(30)!);
    this.set('holding', BigInt(c.link));
    this.set('fcsr', BigInt(c.fcsr & 0x01800fff));
    this.set('latch', c.latch);
    this.set('latch2', c.latch2);
    this.set('count_from', low(9, 0xffffffff) << 1n);
    const left = BigInt.asUintN(33, (low(11, 0xffffffff) - low(9, 0xffffffff)) << 1n);
    this.set('timer_at', left === 0n ? 0x200000000n : left);
    const one = new Uint32Array(1);
    for (const [address, word] of c.words) {
      one[0] = word;
      m.writeMemory(this.mem('rdram'), one, address >>> 2);
      one[0] = (word >>> 16 & 1) * 12 | (word & 1) * 3;
      m.writeMemory(this.mem('spare'), one, address >>> 2);
    }
  }

  // One instruction, with the requests that it makes.
  step(): void {
    const { m } = this;
    const [req, now, until, got] = ['req', 'now', 'until', 'got'].map((n) => this.reg(n));
    const tick = (clocks: bigint): void => {
      m.setRegValue(until, m.regValue(now) + clocks - 1n);
      m.settle();
      if (m.signal('cpu.request') === 1n) {
        const a = Number(m.signal('cpu.addr'));
        const inside = a >= 0x04000000 && a < 0x04001000;
        if (m.signal('cpu.rw') === 1n) { if (inside) this.device[(a & 0xfff) >> 2] = Number(m.signal('cpu.dout')); }
        else {
          m.setInput('data', BigInt(inside ? this.device[(a & 0xfff) >> 2] : 0));
          m.settle();
        }
      }
      m.clock();
    };
    tick(1n);
    while (m.regValue(req) === 1n) tick(0n);
    if (m.regValue(got) === 1n) {
      tick(1n);
      while (m.regValue(req) === 1n) tick(0n);
    }
  }

  results(c: Case): bigint[] {
    const { m } = this;
    const out: bigint[] = [];
    const g = (n: string): bigint => this.get(n);
    for (let i = 0; i < 32; i++) out.push(m.memValue(this.mem('r'), i));
    out.push(g('hi'), g('lo'), g('pc'));
    for (let i = 0; i < 32; i++) out.push(m.memValue(this.mem('f'), i));
    const bad = g('bad');
    const pending = ((g('now') >= g('timer_at') ? 1n : g('timer')) << 7n) | g('software');
    const system: Record<number, bigint> = {
      0: g('index'), 2: g('entry_lo0'), 3: g('entry_lo1'), 4: (g('page_table') << 23n) | ((bad >> 13n & 0x7ffffn) << 4n), 5: g('page_mask'), 6: g('wired'), 8: bad,
      10: g('entry_hi') & 0xc00000ffffffe0ffn, 11: g('compare'), 12: g('status'),
      13: (g('delayed') << 31n) | (g('about') << 28n) | (pending << 8n) | (g('code') << 2n), 14: g('epc'), 16: g('config') & ~0xc000000n, 17: g('linked'), 18: g('watch_lo'), 19: g('watch_hi'),
      20: (g('xpage_table') << 33n) | (bad >> 62n << 31n) | ((bad >> 13n & 0x7ffffffn) << 4n), 26: g('parity'), 28: g('tag_lo'), 30: g('error_epc'), 31: g('latch'),
    };
    for (const n of COMPARED) out.push(system[n]);
    out.push(g('holding'), g('fcsr'), g('latch2'), g('stopped'), c.timed ? g('now') : 0n);
    const memory = new Digest();
    m.copyMemory(this.mem('rdram'), this.ram);
    m.copyMemory(this.mem('spare'), this.spare);
    for (let i = 0; i < RAM_WORDS; i++) {
      memory.put(this.ram[i]);
      if (this.spare[i]) memory.put((this.spare[i] << 24) | i);
    }
    for (let i = 0; i < 1024; i++) memory.put(this.device[i]);
    out.push(memory.value());
    const caches = new Digest();
    m.copyMemory(this.mem('itag'), this.tags);
    m.copyMemory(this.mem('dtag'), this.dtags);
    m.copyMemory(this.mem('icode'), this.code);
    for (let i = 0; i < 512; i++) if (this.tags[i] & 1) { caches.put(this.tags[i]); for (let w = 0; w < 8; w++) caches.put(this.code[i * 8 + w]); }
    for (let i = 0; i < 512; i++) {
      if (!(this.dtags[i] & 1)) continue;
      caches.put(this.dtags[i]);
      for (let h = 0; h < 2; h++) {
        const d = m.memValue(this.mem('dline'), i * 2 + h);
        caches.put(Number(d >> 32n));
        caches.put(Number(d & 0xffffffffn));
      }
    }
    out.push(caches.value());
    const pages = new Digest();
    for (let e = 0; e < 32; e++) {
      const hi = m.memValue(this.mem('tlb_hi'), e);
      pages.put(Number(m.memValue(this.mem('tlb_mask'), e)) & 0x1ffe000);
      pages.put(Number(hi >> 32n));
      pages.put(Number(hi & 0xffffffffn));
      for (let k = 0; k < 2; k++) pages.put(Number(m.memValue(this.mem('tlb_lo'), e * 2 + k)));
    }
    out.push(pages.value());
    // A processor that has stopped for good has that alone for its result.
    return g('stopped') ? out.map((_, i) => (i === 91 ? 1n : 0n)) : out;
  }
  run(c: Case): bigint[] {
    this.start(c);
    for (let i = 0; i < c.steps; i++) this.step();
    return this.results(c);
  }
}

export const makeRunner = (sources: { file: string; text: string }[], tier: (d: ReturnType<typeof elaborate>) => Executor): Runner => new Runner(tier(elaborate(sources, 'vr4300_bench')));
export const digest = (results: BigUint64Array): string => sha256(new Uint8Array(results.buffer)).slice(0, 16);

// What ares gives for each of UNITS: the first 8 bytes of its SHA-256 in hexadecimal digits.
export const ARES_SAW: readonly string[] = [
  '5573f30720b7f871', 'ef8aa799cccc08ae', '084e6cfaebdb89e9', '8a36c9ddc246ab37', '3bc8c30ecf2a470d', '8abd1e2283c0d370', '95102adce89830f3',
  '59035880f80c83e8', '0693178425371425', '4d946bf3bee5d671', 'd6a5ea2d47cdec89', '57706e73d9d53620', 'f84d9af024d8d775', '5de894f5b70aa3b8',
  '8ba806e562a25dcb', '2d714c198ecb99b9', '60e53c23c8d97287', '1ea1a1f245581641', 'b6fee423157c5ddb', 'ab382d996c601c07', '858e6e04404b4add',
  '15f4fe66944a0f0c', '11f51e6c04a53d3d', 'd9631537c0bf6b35', 'd8466d49a30e52f0', '02119031e6078196', '368b8f855d021aba', '7f304716ca1e9956',
  '138cdfb3b0a94c42', 'b3774707d60e2afb', '58db034ac8471e6d', '35718c64239b20fa', '76805ef4916b5f4f', '0747c23a3758f7d8', '5f9f14e0d82b2f5d',
  '2a7580c03cbf952d', '1072514ebea46758', '16cf9b6fed11c0c4', '3c72cb3a98977fde', '696d95cf8005cc1e', '70fc49f899113546', 'a5dd469546c4ece0',
  '3cdfd27a10bb6ea8', '89afe2242e1148d2', '9d5223b2360228c1', '321e9ff855648292', 'c99985437d01bda8', '6d5285daaad24e40', '45c30b80bc66e093',
  'bd61accf5812c23c', '9698e63e0f865c15', '9d0829527937230f', 'badbf3c4f5db6d40', 'b890dd587da0bc76', '1e7a33010784089f', '3e3e1af03e48c92b',
  '2367f32ec3a20b7d', 'c158cabdf17d542f', 'd67d550d174414a8', '9b013e8f6a1af5e5', 'f86b3010b8bb254a', '446e4da360f28c83', '2a57edc60f7c91c2',
  'd65c4946c7e1e67e', '529779fa8ff5cbbd', '6073e52ad1b98401', '0d7aa8d95f1ac192', '468fae41104fccdd', '04701ce20a36a4ce', 'e60994aec9537da8',
  'fa7536af1aed97e7', 'd924276116c739ad', '155568946b660883', '3405b1d8971c49e5', '848baabe7301d5b4', '02b902b62a285504', 'b68a0d6f3a1f0dec',
  'f59de9a3699cf8c9', '699f4b393a836b42', '45bbcc5bde627e83', '356f43253b65138b', '6dcf475ef326e3cc', '763be851e6f089bf', 'c77f86e2009e75a5',
  '6e294078dffc136f', 'c2e06487a7e58607', '4a29d8f47ca9dd96', '1da012e5b85b0e86', '2b1335db033f03ba', 'cc57ef3046576fad', 'b3a5558c9b7504ec',
  '75c240be2a1c22ea', '1e53ca4d3ff7e6c5', 'd65c3bbf0dcd17ea', 'b23936c141cb7eba', 'aca4fdd67ae26c29', 'eaa1edaa020ca5bb', 'd703be7d4cc7d450',
  'b70cd540b74ef5db', '6e8b05e5b187676a', '1c2666a529e77c67', '163edf5c4835e90a', '1a6a4f4b70fae525', 'c8f7c53be3e32e5b', '275e668207ccaf5f',
  '6fc6645327946ac1', '762d82093129e7f2', '592f9c542c6c7daf', '6b8d0444356931e5', 'abafc64dd175cae3', 'fda80e3c0272123d', 'a8e092bcea20249f',
  'f36780a391a93ea0', '5e7dff466f1a7504', 'c21f49818c27f2f6', 'bd2ac7c9b3f89289', 'ec561ab7ec8d94ca', 'cde65dfbd110a18d', '55ade24e088193e2',
  '2a2a3f9c53afb8ac', '778200e48346f28b', '0cabace255fb2748', '1ed81a4f7b1cbe1d', '29221c343946f3c2', 'af7c482851f5355b', '198e4e07c3481a7d',
  '102d850647885935', '90213cb7bcc6d62b', '3a09f2d8d962f744', '472b09866263c98d', '39585a1bdc5fb254', 'af4b0d1d1b17611f', '445b91e0165c137f',
  '27453d6215292f39', 'a095c3c13a8b75f5', '1f00a1ee0cd70aea', '63df286ae361b9c5', '039de2a9eea07b97', '42d53516f7491f63', '5615226347ff7087',
  'b73b47ffdb13e78d', 'e0452044e8675904', '923591cf7c6267b5', '84e7dbc397a01a0f', '119be66e40bd06dd', '3074dc572c9db13d', 'b7f2714664bb49e4',
  'b605bc1c1bda4577', '3cb2c1e934276f83', '5f68c644458a5c9d', '90b0a21fbb0443d9', 'd6a7fd0ff1ad85d1', '2c8cc88ebee51aeb', 'ee3a9c4cf4455ec6',
  'b6d67b8e7d21b11b', '997c6f299fd55a4f', '1a15c7adf5421fe8', '7f06508e12348b7e', 'c107fe4ee9a9a925', 'a1ed22e48ff04b63', '7e3eac1fcaadf312',
  '82c1fcefc7bb607e', '5cd18a9cf4c12818', '7989517660bd2611', 'c1bc1cfb853fe7d1', 'fc29840774581fd3', 'ad29d3ea616096a3', 'bd83d34ea4ecc76d',
  'b48029515bcac90c', 'fece3ed1f6e1efb4', '83476f73bee76455', 'bfd612e64defeb54', '689a32842e134ac4', '94c84b455dcb7de2', 'a8860c16b7a6f1d3',
  '9564d078dc8effbc', 'd20cf827da282618', 'db0e1fabcd88920d', '354e5cdc0fc0d5d7', 'a514ee2788b9e5ff', '59f59bca2970510a', '4e50555c9cd48081',
  '68d522d217f00594', '21ae896f62b6b932', 'a767f07f9b8fe47c', '65b1a44589fa9663', 'ec47b03019849959', '320d4b99242549fc', '4eab7fc80d63af24',
  '899303175501a730', '30c5b0d0f8553913', '03a42d614acb9343', 'ef8679266c5a5a3a', 'a9bf0925d584a3eb', '0b93ecee54a65fa0', '72d24828bb71d2e2',
  '09ecd956577ffc80', 'bc6d02f931db17c0', '73285f8ce589025a', 'f34efb55e473feca', '9ca6a4daf55487d9', '3e8717616d56a1de', 'e5c9deba4f0d0229',
  '75c563221124a970', 'eb7a8c2ca42a9591', 'e3c847142356bd88', '2a66b35ff60c53e5', '8e5ca8ebcf746d5c', '30b93fca50983bb5', '13f4b54f5e29c24e',
  '7bc3c7edf7319646', '3adea7636edaaea6', 'd7981d9d5fe687c0', '60e22779539dbd98', '92a51f999ba12322', '2beea773476816bb', '5c75256cc33f3857',
  'c00d30ce4cdcafc1', '907b3174d34cdcb3', 'f34905597dcbd9d0', '0820f1ea78a05ddd', 'dc2793a0835be1ae', 'f5bb3734984d819b', 'a2f7fef135d8f6c7',
  'd2b8119657fb0dea', 'a26362841ae316ea', 'c66c85d601f89e63', 'fb81ae10a194fbd8', 'c6bdc96053957f0d', '4f932e58b19a25c7', '1e057506c26e6a4e',
  'ea6d6b22964dfc24', '6e4b2580bff12b20', '78b72c0129e99050', 'c87a95f3a621c865', '6ff96ed0c5bdc3be', 'bd4d28fdca769e86', '035ed073678141b4',
  '45480ba4c441e090', 'f9c490dc5682f09e', 'fee917f45570c369', '80f19997869f1102', '8fa91c2ba4fc0584', '48ebf6d9f9ab2fcd', '66e44c112363f89c',
  '75ef33d0a6c28d54', '3a9d3a3a92e26195', '14123c2247ff26bb', 'd26c9535b2fee681', 'd33ec3b6491a2fdf', '387d372784ed625d', 'cf522d479e8cc764',
  '9655a6426d587e00', 'bcc8e38720500f23', '6ada11f27ce4a16f', 'a7590b4805e09482', '725f03595bae1c45', '57fa5a7005a9e3e1', 'fbd341f34ed596f8',
  '2fbad53962e88649', '29dc870eee9ed624', '2004e0915ea605d5', '46e67d11d3d71b25', '9984d6b24c4c15a4', '1a9675a930c8484c', '337a1b8fb5168789',
  '2bb9593d146da745', '93c0fdfc01bb0701', '1c0efa2ac4737c4e', '114e0efe5eeb71fb', 'e17ee07f2da14551', 'cdf6e828e319a914', 'f04327ea6d93e9a1',
  '2f54a3f1d6dbf0b1', '426461b6cedf9221', 'f2f7ff2f134f0622', '7e00043c307285e6', '0ecccdc8f2cd4e41', '53a0d387ccaeca2e', '328fa6d16143992f',
  '547bfda099fa068a', '30b03b5c0b6fb43f',
];

export const vr4300Ares: Check = {
  id: 'vr4300-ares',
  machine: 'vr4300',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = makeRunner(sources, wasm);
    const items = UNITS.map((id, k): ItemResult => {
      const ok = digest(BigUint64Array.from(cases(k).flatMap((c) => runner.run(c)))) === ARES_SAW[k];
      return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ["what it leaves differs from what ares's leaves"] };
    });
    return { check: 'vr4300-ares', unit: 'instruction or program', items };
  },
};
