// The SH-2 (machines/sh2, root sh2_bench) against that of ares (https://github.com/ares-emulator/ares, ISC) at revision
// ARES_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence.
//  - For each instruction, CASES cases: the instruction, alone or in the delay slot of a branch, with registers and
//    memory of its own. What is compared is every register afterwards and every write, in their order.
//  - PROGRAMS programs in the RAM, with the cache on: loads and stores in every form over lines that push each other out
//    of the cache, arithmetic, loops, calls, the divider, the DMA controller and the cache's purges. What is compared is
//    every register, the RAM, and the cache's tags, order and data afterwards.
// Each unit has the SHA-256 of what ares gives, driven by test/sh2-ares-oracle.cpp; test/sh2-ares.test.ts compiles ares
// at that revision (fetched at test time, never stored here), with its address errors switched on, and requires that it
// gives exactly these hashes. The check runs on the WebAssembly tier.
//
// Not compared: the clocks, because ares counts one for every instruction; and what machines/sh2 does as Hitachi's
// manual says and ares does not: MAC.W with S at 1 when MACL is below 0, a division that does not fit, the way that the
// cache's tags read, and two ways.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = ['machines/sh2/bench.ugm', 'machines/sh2/sh2.ugm'];
const CASES = 64; // of each instruction
const PROGRAMS = 48;

// ----- the instructions ------------------------------------------------------------------------------------------------

// What an instruction does with its registers: '' only computes, 'mem' has addresses in them, 'index' adds R0 to one,
// 'jump' goes to one, 'far' adds one to PC, 'stack' takes PC from the stack.
type Kind = '' | 'mem' | 'index' | 'jump' | 'far' | 'stack';
// The name, the instruction with 0 in its fields, the bits of its fields.
const LIST: [name: string, op: number, fields: number, kind?: Kind][] = [
  ['MOV #imm,Rn', 0xe000, 0xfff], ['MOV.W @(disp,PC),Rn', 0x9000, 0xfff], ['MOV.L @(disp,PC),Rn', 0xd000, 0xfff], ['MOV Rm,Rn', 0x6003, 0xff0],
  ['MOV.B Rm,@Rn', 0x2000, 0xff0, 'mem'], ['MOV.W Rm,@Rn', 0x2001, 0xff0, 'mem'], ['MOV.L Rm,@Rn', 0x2002, 0xff0, 'mem'],
  ['MOV.B @Rm,Rn', 0x6000, 0xff0, 'mem'], ['MOV.W @Rm,Rn', 0x6001, 0xff0, 'mem'], ['MOV.L @Rm,Rn', 0x6002, 0xff0, 'mem'],
  ['MOV.B Rm,@-Rn', 0x2004, 0xff0, 'mem'], ['MOV.W Rm,@-Rn', 0x2005, 0xff0, 'mem'], ['MOV.L Rm,@-Rn', 0x2006, 0xff0, 'mem'],
  ['MOV.B @Rm+,Rn', 0x6004, 0xff0, 'mem'], ['MOV.W @Rm+,Rn', 0x6005, 0xff0, 'mem'], ['MOV.L @Rm+,Rn', 0x6006, 0xff0, 'mem'],
  ['MOV.B R0,@(disp,Rn)', 0x8000, 0xff, 'mem'], ['MOV.W R0,@(disp,Rn)', 0x8100, 0xff, 'mem'], ['MOV.L Rm,@(disp,Rn)', 0x1000, 0xfff, 'mem'],
  ['MOV.B @(disp,Rm),R0', 0x8400, 0xff, 'mem'], ['MOV.W @(disp,Rm),R0', 0x8500, 0xff, 'mem'], ['MOV.L @(disp,Rm),Rn', 0x5000, 0xfff, 'mem'],
  ['MOV.B Rm,@(R0,Rn)', 0x0004, 0xff0, 'index'], ['MOV.W Rm,@(R0,Rn)', 0x0005, 0xff0, 'index'], ['MOV.L Rm,@(R0,Rn)', 0x0006, 0xff0, 'index'],
  ['MOV.B @(R0,Rm),Rn', 0x000c, 0xff0, 'index'], ['MOV.W @(R0,Rm),Rn', 0x000d, 0xff0, 'index'], ['MOV.L @(R0,Rm),Rn', 0x000e, 0xff0, 'index'],
  ['MOV.B R0,@(disp,GBR)', 0xc000, 0xff, 'mem'], ['MOV.W R0,@(disp,GBR)', 0xc100, 0xff, 'mem'], ['MOV.L R0,@(disp,GBR)', 0xc200, 0xff, 'mem'],
  ['MOV.B @(disp,GBR),R0', 0xc400, 0xff, 'mem'], ['MOV.W @(disp,GBR),R0', 0xc500, 0xff, 'mem'], ['MOV.L @(disp,GBR),R0', 0xc600, 0xff, 'mem'],
  ['MOVA @(disp,PC),R0', 0xc700, 0xff], ['MOVT Rn', 0x0029, 0xf00], ['SWAP.B Rm,Rn', 0x6008, 0xff0], ['SWAP.W Rm,Rn', 0x6009, 0xff0], ['XTRCT Rm,Rn', 0x200d, 0xff0],
  ['ADD Rm,Rn', 0x300c, 0xff0], ['ADD #imm,Rn', 0x7000, 0xfff], ['ADDC Rm,Rn', 0x300e, 0xff0], ['ADDV Rm,Rn', 0x300f, 0xff0],
  ['CMP/EQ #imm,R0', 0x8800, 0xff], ['CMP/EQ Rm,Rn', 0x3000, 0xff0], ['CMP/HS Rm,Rn', 0x3002, 0xff0], ['CMP/GE Rm,Rn', 0x3003, 0xff0],
  ['CMP/HI Rm,Rn', 0x3006, 0xff0], ['CMP/GT Rm,Rn', 0x3007, 0xff0], ['CMP/PL Rn', 0x4015, 0xf00], ['CMP/PZ Rn', 0x4011, 0xf00], ['CMP/STR Rm,Rn', 0x200c, 0xff0],
  ['DIV1 Rm,Rn', 0x3004, 0xff0], ['DIV0S Rm,Rn', 0x2007, 0xff0], ['DIV0U', 0x0019, 0], ['DMULS.L Rm,Rn', 0x300d, 0xff0], ['DMULU.L Rm,Rn', 0x3005, 0xff0], ['DT Rn', 0x4010, 0xf00],
  ['EXTS.B Rm,Rn', 0x600e, 0xff0], ['EXTS.W Rm,Rn', 0x600f, 0xff0], ['EXTU.B Rm,Rn', 0x600c, 0xff0], ['EXTU.W Rm,Rn', 0x600d, 0xff0],
  ['MAC.L @Rm+,@Rn+', 0x000f, 0xff0, 'mem'], ['MAC.W @Rm+,@Rn+', 0x400f, 0xff0, 'mem'], ['MUL.L Rm,Rn', 0x0007, 0xff0], ['MULS.W Rm,Rn', 0x200f, 0xff0], ['MULU.W Rm,Rn', 0x200e, 0xff0],
  ['NEG Rm,Rn', 0x600b, 0xff0], ['NEGC Rm,Rn', 0x600a, 0xff0], ['SUB Rm,Rn', 0x3008, 0xff0], ['SUBC Rm,Rn', 0x300a, 0xff0], ['SUBV Rm,Rn', 0x300b, 0xff0],
  ['AND Rm,Rn', 0x2009, 0xff0], ['AND #imm,R0', 0xc900, 0xff], ['AND.B #imm,@(R0,GBR)', 0xcd00, 0xff, 'index'], ['NOT Rm,Rn', 0x6007, 0xff0], ['OR Rm,Rn', 0x200b, 0xff0],
  ['OR #imm,R0', 0xcb00, 0xff], ['OR.B #imm,@(R0,GBR)', 0xcf00, 0xff, 'index'], ['TAS.B @Rn', 0x401b, 0xf00, 'mem'], ['TST Rm,Rn', 0x2008, 0xff0], ['TST #imm,R0', 0xc800, 0xff],
  ['TST.B #imm,@(R0,GBR)', 0xcc00, 0xff, 'index'], ['XOR Rm,Rn', 0x200a, 0xff0], ['XOR #imm,R0', 0xca00, 0xff], ['XOR.B #imm,@(R0,GBR)', 0xce00, 0xff, 'index'],
  ['ROTL Rn', 0x4004, 0xf00], ['ROTR Rn', 0x4005, 0xf00], ['ROTCL Rn', 0x4024, 0xf00], ['ROTCR Rn', 0x4025, 0xf00], ['SHAL Rn', 0x4020, 0xf00], ['SHAR Rn', 0x4021, 0xf00],
  ['SHLL Rn', 0x4000, 0xf00], ['SHLR Rn', 0x4001, 0xf00], ['SHLL2 Rn', 0x4008, 0xf00], ['SHLR2 Rn', 0x4009, 0xf00], ['SHLL8 Rn', 0x4018, 0xf00], ['SHLR8 Rn', 0x4019, 0xf00],
  ['SHLL16 Rn', 0x4028, 0xf00], ['SHLR16 Rn', 0x4029, 0xf00],
  ['BF disp', 0x8b00, 0xff], ['BF/S disp', 0x8f00, 0xff], ['BT disp', 0x8900, 0xff], ['BT/S disp', 0x8d00, 0xff], ['BRA disp', 0xa000, 0xfff], ['BRAF Rm', 0x0023, 0xf00, 'far'],
  ['BSR disp', 0xb000, 0xfff], ['BSRF Rm', 0x0003, 0xf00, 'far'], ['JMP @Rm', 0x402b, 0xf00, 'jump'], ['JSR @Rm', 0x400b, 0xf00, 'jump'], ['RTS', 0x000b, 0], ['RTE', 0x002b, 0, 'stack'],
  ['TRAPA #imm', 0xc300, 0xff], ['CLRMAC', 0x0028, 0], ['CLRT', 0x0008, 0], ['SETT', 0x0018, 0], ['NOP', 0x0009, 0], ['SLEEP', 0x001b, 0],
  ['LDC Rm,SR', 0x400e, 0xf00], ['LDC Rm,GBR', 0x401e, 0xf00], ['LDC Rm,VBR', 0x402e, 0xf00],
  ['LDC.L @Rm+,SR', 0x4007, 0xf00, 'mem'], ['LDC.L @Rm+,GBR', 0x4017, 0xf00, 'mem'], ['LDC.L @Rm+,VBR', 0x4027, 0xf00, 'mem'],
  ['LDS Rm,MACH', 0x400a, 0xf00], ['LDS Rm,MACL', 0x401a, 0xf00], ['LDS Rm,PR', 0x402a, 0xf00],
  ['LDS.L @Rm+,MACH', 0x4006, 0xf00, 'mem'], ['LDS.L @Rm+,MACL', 0x4016, 0xf00, 'mem'], ['LDS.L @Rm+,PR', 0x4026, 0xf00, 'mem'],
  ['STC SR,Rn', 0x0002, 0xf00], ['STC GBR,Rn', 0x0012, 0xf00], ['STC VBR,Rn', 0x0022, 0xf00],
  ['STC.L SR,@-Rn', 0x4003, 0xf00, 'mem'], ['STC.L GBR,@-Rn', 0x4013, 0xf00, 'mem'], ['STC.L VBR,@-Rn', 0x4023, 0xf00, 'mem'],
  ['STS MACH,Rn', 0x000a, 0xf00], ['STS MACL,Rn', 0x001a, 0xf00], ['STS PR,Rn', 0x002a, 0xf00],
  ['STS.L MACH,@-Rn', 0x4002, 0xf00, 'mem'], ['STS.L MACL,@-Rn', 0x4012, 0xf00, 'mem'], ['STS.L PR,@-Rn', 0x4022, 0xf00, 'mem'],
  ['no instruction', 0xf000, 0xfff],
];
export const INSTRUCTIONS: readonly string[] = LIST.map(([name]) => name);

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// The registers in the order of a case's words: R0 to R15, PC, PR, GBR, VBR, MACH, MACL and SR.
export const REGISTERS = 23;
export type Case = { registers: number[]; cache: number; code: number[] };

// The memory of these cases, by bits 28..24 of the address: 1 holds SLEEP everywhere but where a case's code is, 2
// addresses in 1, and the others words that follow from their address.
export function wordAt(address: number): number {
  const a = address & 0x1ffffffc;
  let x = Math.imul(a ^ 0x5bd1e995, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = (x ^ (x >>> 13)) >>> 0;
  const area = a >>> 24;
  return area === 1 ? 0x001b001b : area === 2 ? (0x21000000 | (x & 0xfffffe)) >>> 0 : x;
}

const EDGES = [0, 1, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff, 0x7fffffff, 0x80000000, 0xffffffff, 0xffff8000];

export function cases(k: number): Case[] {
  const [name, op, fields, kind = ''] = LIST[k];
  const next = sequence(k * 0x9e3779b1 + 7);
  const any = (): number => (next(65536) * 65536 + next(65536)) >>> 0;
  const value = (): number => (next(3) === 0 ? EDGES[next(EDGES.length)] : any());
  // An address through the cache or past it, now and then one that is no multiple of 4 or 2.
  const place = (area: number): number => ((next(2) << 29) | (area << 24) | (next(0x400000) << 2) | (next(6) === 0 ? next(4) : 0)) >>> 0;
  const out: Case[] = [];
  for (let c = 0; c < CASES; c++) {
    const at = 0x01000000 + (next(0x3f0000) << 2) + next(2) * 2 + 0x10000 + next(2) * 0x20000000;
    const registers = Array.from({ length: 15 }, () => {
      switch (kind) {
        case 'mem': case 'index': return place(3 + next(28));
        case 'jump': return 0x21000000 + next(0x7fffff) * 2 + (next(12) === 0 ? 1 : 0);
        case 'far': return (next(0x8000) * 2 - 0x8000) >>> 0;
        default: return value();
      }
    });
    if (kind === 'index') registers[0] = next(256) * (next(4) === 0 ? 1 : 4);
    registers.push(0x22000000 + next(0x3ffff0) * 4 + 32);
    registers.push(at, 0x21000000 + next(0x7fffff) * 2, place(3 + next(28)), 0x22000000 + next(0x300000) * 4, any(), value(), next(1024) & 0x3f3);
    // MAC.W with S at 1 and MACL below 0 is not compared.
    if (name.startsWith('MAC.W')) registers[21] &= 0x3fffffff;
    // No address error whose vector is anywhere.
    if (name === 'LDC.L @Rm+,VBR') for (let r = 0; r < 15; r++) registers[r] = (registers[r] & ~3) >>> 0;
    let field = next(65536) & fields;
    if (name === 'no instruction') field = next(65536) & 0xfff;
    if (name.endsWith(' disp') && field > fields - 8) field -= 16; // no branch to itself
    const code = [op | field, 9];
    if (next(4) === 0 && op !== 0x001b) code.unshift(0xa000 | (next(256) + 4));
    out.push({ registers, cache: next(2), code });
  }
  return out;
}

export type After = { registers: number[]; writes: [address: number, size: number, data: number][] };
export const bytesOf = (after: readonly After[]): Uint8Array =>
  new Uint8Array(new Uint32Array(after.flatMap(({ registers, writes }) => [...registers, writes.length, ...writes.flat()])).buffer);

// ----- the programs ----------------------------------------------------------------------------------------------------

// The RAM's bytes at 06000000h, of which a program has the first 1000h for its code, the last of them for its stack, and
// 8 KiB from 2000h for its data; the words after its code are its literals.
export const RAM_WORDS = 65536;

export function program(k: number): Uint32Array {
  const next = sequence(k * 0x2545f491 + 99);
  const any = (): number => (next(65536) * 65536 + next(65536)) >>> 0;
  const ram = new Uint32Array(RAM_WORDS);
  for (let a = 0x800; a < 0x1000; a++) ram[a] = any();
  const code: number[] = [];
  const literals: number[] = [];
  const LITERALS = 0xc00; // bytes from the start
  const literal = (v: number): number => {
    const i = literals.indexOf(v >>> 0);
    return i >= 0 ? i : literals.push(v >>> 0) - 1;
  };
  // Reads a literal; R14 points to the first.
  const load = (n: number, v: number): void => {
    const i = literal(v);
    if (i < 16) code.push(0x5000 | (n << 8) | (14 << 4) | i);
    else code.push(0xe000 | (n << 8) | (i >> 4), 0x4008 | (n << 8), 0x4008 | (n << 8), 0x4008 | (n << 8), 0x30ec | (n << 8), 0x5000 | (n << 8) | (n << 4) | (i & 15));
  };
  const DATA = 0x06002000;
  // R1 to R7 hold values, R8 to R12 addresses of the data, R13 counts a loop, R14 the literals, R15 the stack, and R0 is
  // small.
  const v = (): number => 1 + next(7);
  const p = (): number => 8 + next(5);
  const pointers = (): void => {
    for (let r = 8; r <= 12; r++) load(r, DATA + 0x400 + next(0x180) * 16 + (next(8) === 0 ? 0x20000000 : 0));
  };
  const simple = (): void => {
    const two = [0x6003, 0x6008, 0x6009, 0x200d, 0x300c, 0x300e, 0x300f, 0x3000, 0x3002, 0x3003, 0x3006, 0x3007, 0x200c, 0x3004, 0x2007, 0x300d, 0x3005,
      0x600e, 0x600f, 0x600c, 0x600d, 0x0007, 0x200f, 0x200e, 0x600b, 0x600a, 0x3008, 0x300a, 0x300b, 0x2009, 0x6007, 0x200b, 0x2008, 0x200a];
    const one = [0x0029, 0x4015, 0x4011, 0x4004, 0x4005, 0x4024, 0x4025, 0x4020, 0x4021, 0x4000, 0x4001, 0x4008, 0x4009, 0x4018, 0x4019, 0x4028, 0x4029, 0x000a, 0x001a, 0x400a, 0x401a];
    if (next(3) !== 0) code.push(two[next(two.length)] | (v() << 8) | (v() << 4));
    else if (next(3) !== 0) code.push(one[next(one.length)] | (v() << 8));
    else code.push(0x7000 | (v() << 8) | next(256));
  };
  const memory = (): void => {
    const z = next(3);
    switch (next(12)) {
      case 0: case 1: code.push(0x6000 | z | (v() << 8) | (p() << 4)); break;
      case 2: code.push(0x6004 | z | (v() << 8) | (p() << 4)); code.push(0x6004 | z | (v() << 8) | ((code[code.length - 1] >> 4 & 15) << 4)); break;
      case 3: code.push(0x2000 | z | (p() << 8) | (v() << 4)); break;
      case 4: code.push(0x2006 | (p() << 8) | (v() << 4)); break;
      case 5: code.push(0x5000 | (v() << 8) | (p() << 4) | next(16)); break;
      case 6: code.push(0x1000 | (p() << 8) | (v() << 4) | next(16)); break;
      case 7: code.push(0xe000 | (next(31) * 4), (next(2) ? 0x000c | (v() << 8) | (p() << 4) : 0x0004 | (p() << 8) | (v() << 4)) | z); break;
      case 8: code.push(0x000f | (p() << 8) | (p() << 4)); break;
      case 9: code.push(0x2f06 | (v() << 4)); simple(); code.push(0x60f6 | (v() << 8)); break;
      case 10: code.push(0x401b | (p() << 8)); break;
      default: code.push(0xe000 | next(128), 0xcc00 | (next(4) << 8) | next(256)); break;
    }
    // The registers that point stay multiples of 4.
    if ([4, 5, 6].includes(code[code.length - 1] & 15) && code[code.length - 1] >> 12 === 6 && z !== 2) {
      const r = (code[code.length - 1] >> 4) & 15;
      if (r >= 8 && r <= 12) code.push(0x7000 | (r << 8) | (4 - 2 * (1 << z)));
    }
  };
  // Three lines or more of the same place in the cache.
  const crowd = (): void => {
    const base = DATA + next(64) * 16;
    const n = v();
    for (let i = 0; i < 6; i++) {
      load(n, base + next(8) * 0x400);
      code.push(next(3) === 0 ? 0x2002 | (n << 8) | (v() << 4) : 0x6002 | (v() << 8) | (n << 4));
    }
  };
  const divider = (): void => {
    const by = (any() >> next(30)) | 1;
    load(1, 0xffffff00);
    load(2, by);
    code.push(0x1120); // DVSR
    if (next(2) === 0) {
      const x = any();
      load(3, by === -1 ? x >>> 1 : x);
      code.push(0x1131);
    } else {
      const whole = BigInt(by) * BigInt(any() >> 1) >> BigInt(next(8));
      load(3, Number(BigInt.asIntN(32, whole >> 32n)));
      load(4, Number(BigInt.asIntN(32, whole)));
      code.push(0x1134, 0x1145);
    }
    code.push(0x5514, 0x5615, 0x5717);
  };
  const dma = (): void => {
    const size = next(4);
    const unit = [1, 2, 4, 16][size];
    const count = 1 + next(12);
    const from = DATA + 0x400 + next(0x100) * 16;
    const to = DATA + 0x1400 + next(0x80) * 16;
    const c = next(2) * 16;
    load(1, 0xffffff80 + c);
    load(2, from + (size < 3 ? next(4) * unit : 0));
    load(3, to + 0x100);
    load(4, size === 3 ? count * 4 : count);
    code.push(0x1120, 0x1131, 0x1142);
    load(2, 0xffffffb0);
    code.push(0xe300 | 1, 0x2232);
    load(3, (([1, 1, 2, 0][next(size === 3 ? 1 : 4)] << 14) | ([1, 1, 2, 0][next(size === 3 ? 1 : 4)] << 12) | (size << 10) | 0x201) >>> 0);
    code.push(0x1133, 0x5313, 0x6033, 0xc802, 0x89fb, 0xe300, 0x1133); // until TE is 1
    if (next(2) === 0) code.push(0xe000 | 0x11, 0x0009), load(5, 0xfffffe92), code.push(0x2500); // CCR: on, and emptied
  };
  code.push(0xe000 | 0x11); // R0
  literals.push(0xfffffe92);
  load(5, 0xfffffe92);
  code.push(0x2500);
  pointers();
  for (let part = 0; part < 9; part++) {
    const rounds = 2 + next(6);
    code.push(0xed00 | rounds);
    const top = code.length;
    for (let i = 4 + next(12); i > 0; i--) { if (next(2)) memory(); else simple(); }
    if (next(3) === 0) { // a call of the next instruction but two, whose RTS comes back
      code.push(0xb002, 0x0009, 0xa002, 0x0009, 0x000b, 0x7101);
    }
    const back = top - (code.length + 1) - 2;
    if (back >= -128) {
      code.push(0x4d10);
      if (next(2)) code.push(0x8f00 | (back & 255), 0x7203); else code.push(0x8b00 | (back & 255));
    }
    const extra = next(4);
    if (extra === 0) crowd();
    if (extra === 1) divider();
    if (extra === 2) dma();
    if (extra === 3) { // a purge of one line
      load(1, 0x40000000 + DATA + next(0x200) * 16);
      code.push(0x2122);
    }
    pointers();
  }
  code.push(0x001b, 0x0009);
  if (code.length * 2 > LITERALS || literals.length > 300) throw new Error('a program is too long');
  code.forEach((w, i) => { ram[i >> 1] |= (i & 1 ? w : w << 16) >>> 0; });
  literals.forEach((w, i) => { ram[LITERALS / 4 + i] = w; });
  return ram;
}
// The registers that a program starts with.
export function programStart(k: number): number[] {
  const next = sequence(k + 1234567);
  const out = Array.from({ length: 23 }, () => next(65536) * 65536 + next(65536));
  out[14] = 0x06000c00;
  out[15] = 0x06001ff0;
  out[16] = 0x06000000;
  out[18] = 0x06002800;
  out[22] = 0xf0;
  return out;
}

// ----- running them ----------------------------------------------------------------------------------------------------

class Machine {
  readonly m: Executor;
  constructor(m: Executor) { this.m = m; }

  start(registers: readonly number[], cache: number): void {
    const { m } = this;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.design.mems.forEach((d, i) => { if (d.size <= 1024) m.writeMemory(i, initial(m, i)); });
    m.writeMemory(m.memSlot('cpu.r'), Uint32Array.from(registers.slice(0, 16)));
    const set = (name: string, v: number): void => m.setReg(`cpu.${name}`, BigInt(v >>> 0));
    ['pc', 'pr', 'gbr', 'vbr', 'mach', 'macl'].forEach((name, i) => set(name, registers[16 + i]));
    const sr = registers[22];
    set('t', sr & 1); set('s', (sr >> 1) & 1); set('mask', (sr >> 4) & 15); set('q', (sr >> 8) & 1); set('m', (sr >> 9) & 1);
    set('started', 1);
    set('cache_on', cache);
    set('timer_at', 0x1000000);
  }
  registers(): number[] {
    const { m } = this;
    const get = (name: string): number => Number(m.reg(`cpu.${name}`));
    const r = m.memSlot('cpu.r');
    const sr = get('t') | (get('s') << 1) | (get('mask') << 4) | (get('q') << 8) | (get('m') << 9);
    return [...Array.from({ length: 16 }, (_, i) => Number(m.memValue(r, i))), get('at'), get('pr'), get('gbr'), get('vbr'), get('mach'), get('macl'), sr];
  }
  // Ticks until the processor sleeps.
  untilAsleep(most: number, each: () => void): void {
    const { m } = this;
    const asleep = m.regSlot('cpu.asleep');
    for (let t = 0; t < most; t++) {
      m.settle();
      each();
      m.clock();
      if (m.regValue(asleep) === 1n) return;
    }
    throw new Error('the processor does not come to its SLEEP');
  }
}
const kept = new Map<unknown, Uint32Array[]>();
function initial(m: Executor, i: number): Uint32Array {
  let all = kept.get(m);
  if (!all) kept.set(m, all = m.design.mems.map((d, k) => Uint32Array.from({ length: d.size }, (_, a) => Number(m.memValue(k, a)))));
  return all[i];
}

export class Runner {
  private readonly alone: Machine;
  private readonly whole: Machine;
  private readonly data: number;
  constructor(alone: Executor, whole: Executor) {
    this.alone = new Machine(alone);
    this.whole = new Machine(whole);
    this.data = alone.signalSlot('data');
    initial(alone, 0);
    initial(whole, 0);
  }

  run(c: Case): After {
    const { m } = this.alone;
    this.alone.start(c.registers, c.cache);
    const at = c.registers[16] & 0x1fffffff;
    const code = (a: number, w: number): number => {
      let out = w;
      c.code.forEach((op, i) => {
        const place = at + i * 2;
        if ((place & ~3) === a) out = (place & 2 ? (out & 0xffff0000) | op : (out & 0xffff) | (op << 16)) >>> 0;
      });
      return out;
    };
    const slot = (name: string): number => m.signalSlot(`cpu.${name}`);
    const [request, rw, addr, size, dout] = ['request', 'rw', 'addr', 'size', 'dout'].map(slot);
    const written = new Map<number, number>();
    const writes: After['writes'] = [];
    this.alone.untilAsleep(400, () => {
      if (m.signalNumber(request) === 0) return;
      const a = m.signalNumber(addr);
      const word = a & ~3;
      const now = written.get(word) ?? code(word, wordAt(word));
      if (m.signalNumber(rw) === 1) {
        const z = m.signalNumber(size);
        const down = z === 0 ? (3 - (a & 3)) * 8 : z === 1 ? (2 - (a & 2)) * 8 : 0;
        const bits = z === 0 ? 0xff : z === 1 ? 0xffff : 0xffffffff;
        const v = (m.signalNumber(dout) >>> down) & bits;
        written.set(word, ((now & ~(bits << down)) | (v << down)) >>> 0);
        writes.push([a, z, v >>> 0]);
      } else {
        m.setSignalValue(this.data, BigInt(now));
        m.settle();
      }
    });
    return { registers: this.alone.registers(), writes };
  }

  // The registers, the RAM, and for each line of the cache its tag (or FFFFFFFFh), its order and its data.
  runProgram(k: number): Uint32Array {
    const { m } = this.whole;
    this.whole.start(programStart(k), 0);
    m.writeMemory(m.memSlot('cpu.ram'), program(k));
    this.whole.untilAsleep(400000, () => {});
    const mem = (name: string, n: number): number[] => { const s = m.memSlot(`cpu.${name}`); return Array.from({ length: n }, (_, i) => Number(m.memValue(s, i))); };
    const tags = mem('tags', 256);
    const lines = mem('lines', 1024);
    return Uint32Array.from([
      ...this.whole.registers(), ...mem('ram', RAM_WORDS), ...mem('order', 64),
      ...tags.map((t) => (t & 0x80000 ? 0xffffffff : t)), ...lines.map((w, i) => (tags[i >> 2] & 0x80000 ? 0 : w)),
    ]);
  }
}
export const makeRunner = (sources: { file: string; text: string }[], tier: (d: ReturnType<typeof elaborate>) => Executor): Runner =>
  new Runner(tier(elaborate(sources, 'sh2_bench(DIRECT = 0)')), tier(elaborate(sources, 'sh2_bench')));

export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);

export const UNITS: readonly string[] = [...INSTRUCTIONS, ...Array.from({ length: PROGRAMS }, (_, k) => `program ${k + 1}`)];
export function unit(r: Runner, k: number): string {
  return k < LIST.length ? digest(bytesOf(cases(k).map((c) => r.run(c)))) : digest(new Uint8Array(r.runProgram(k - LIST.length).buffer));
}

// What ares gives for each of UNITS: the first 8 bytes of its SHA-256 in hexadecimal digits.
export const ARES_SAW: readonly string[] = [
  '9c31289c55ac074b', '0173c99eaf699463', 'b4476f1bc0ee7a36', '16a71f6aa2654069', '16c608b0a71173ec', '37572abe6f41ac6b', '13d3d1be49cca7ba',
  'e8f6d29b7838d30e', '96aa6ed9c5ea3ba9', '883e40725891b780', '8b4e8c387af97a59', '2fa249fe5405daa8', 'e1f60ed0dd0d25d2', '703c59056c7538c8',
  'c36c5335d60e4405', '853cf1d3f57cb1e3', '9571f0d8f832db5f', 'bdcabd098f621c11', 'fbd52cbdf88360f6', '8a8c5305b3e55d0a', '955b336b4fe7ec8e',
  '3d4511fe98215aee', '2db5943edb58c535', '6dc0dadd9e6f4390', '57bcf0975ed64217', '121c84433adad4f8', '098592faaa80cd0f', '4ce3769cd4af3d68',
  '75a3d507b15ebf1f', 'e910e59b35299dd4', '7a8c25866cc029c6', '9b8651d59e8c9e52', '0a905eb18f89bcac', 'd34154efbd0f9bdd', 'fa182e19291072f7',
  '688ce261aeda4673', 'aad234c701806d67', '07e89f739729bf6a', 'fea14a52a4b3ad3a', 'd55b942895e1899e', 'b5358f6c28786716', 'fe7736535225a938',
  'bf85ebad9aea9df0', '9528166f84013125', 'c3cfa73caac74a4c', 'e35367b107876887', 'c997df55f154a0a5', '94ca786c98d570a8', '3ab66d87ffe1c0be',
  '447102f58da423a5', 'ea18a7c56a0556bc', '426e86e38a56487a', '7eb6a4b8b84d0dda', '3c2f609a8b3e1e7b', '741cf8c64c1d34a3', '1c35aa4b8a3aff6c',
  'befc8a6044b717d0', '0a10a7a2b0ff2b81', '87836a8b81bb4976', '0fd8afad71f2b294', 'f598e521d33f2321', '55130aa40bbbe390', '954bda25e0f03dc8',
  'cab0cb64b662c164', '83b35de038ab04af', 'a48b99a65be468de', '9ea4e842385dc51e', '595dd889f049a3c1', 'ae7f7ea82891c40e', 'fd955cf0adce1957',
  '4398763f366d208f', 'c5b14e14f97766d0', '1d9258cf1f4f202d', '5de843d07de4d8c8', '9fab5d5d661d30db', 'fac63abcb660dcaa', 'bbcb4c4f5bb95567',
  'a81cc82eba07e579', '9bd08342a106b8ea', '92f360178626ab3c', '6a694adc8ee5593f', 'f406cbe950ec1769', 'b64082a45f80f0e3', '5d92c94c322e1f59',
  'a92e10ed113f2b9d', 'f47a5f9fdfa1d6a7', '1b225b404bff4fbd', '341a297406152c3b', '0a4373152b08289a', '8c8ccdab49b17ba3', '829e31271358759a',
  'c7728177b3fd9819', '545f6d22ee13a987', '58422fed65211eba', '06266004f5371293', 'fcb29b52f286b032', 'f1fbeed71d4e02d9', 'ba547e3a5d6713b5',
  '685d612d134f4fb5', '34203b17667003c8', '4604f7f0e27ccabf', '02ff59e2274e32d4', '7a284a6b10df5e90', '39f6c1612c0625b6', 'd70d7afe36ef9cec',
  'ed03fcf2bde31991', 'e5756daed55f94e4', 'ae5036c099ecbea6', 'f4074b77d480bcf3', 'f5b80cb01fa6c758', 'c15f35fa73994063', '0b823793397d62de',
  'e3555d161c8d2279', '6f19cffbd9511b4e', '0bf2eddc58705c56', '77651be666ac2a0d', '27e6d797853a90e8', '6b7f229bf9645a7c', '138b9d30c86ad21d',
  '1a546b66d222932e', 'f7b4749ffefb82d6', '152295e5aab2f4a0', '17cd88d76541cc02', '6035a85472bf04e6', '85ee983da01891bb', '48fe1b220111e32d',
  '4d386b8fda24bc2f', 'd0fb612780c8a349', '9049d74a6d552c19', '00a8be074f1d8cb2', '036e60d1a759f857', '9a79c4349d41abe5', '9d69278d5c876734',
  '3915614735847763', 'aa7237a21e945b2a', '2d5c885f926f7d05', '6ad7ba08fc221170', '0978f93c6018329f', 'd9a848780e27f3dc', '8d65a1318b5d3a0a',
  '11969b6d83709c0d', '9d077f9c4ee7a4ce', 'e9ad7834530072c2', '7f4a2eeece0bfabf', 'fc29eeff40ad4aa0', '249d2e7b4da832a4', '756fc198351c8fd6',
  'a2a003710655de6e', '83e3373452f0212a', 'c6e542664a356a77', 'e8d92304506d30e1', '8387defcb1f85cd1', '9ee544cd59c34f02', '89d4820ada9adf01',
  '2fcc67f09e17e516', 'f7024255e6441ede', '66e414201eee02ec', '1dfd62f97969fb88', '68270f7d7e329d5f', 'f70c863d0360853b', '35273082fccf1dae',
  'c9c31badd18e49fc', '4934625390733bea', '99fae41db0abae66', '5278f62782872804', 'd6b690936b054b2e', 'a3531a3681e79872', '97e931ef197b6d9d',
  'faf8535ed343aa0e', '39967ba99db77892', 'ccf553835efc447e', 'c493348782cdaeaa', 'e8e1353ee0792259', '02f33908f51ad75c', 'c7388db5cafabc6e',
  '3953281c3e79f931', '8cb598135a5144a5', '25c696f32eeeee43', '06a17fae17037fcf', '5f2cb4e0b693e5c4', '7311044bbfa7033b', '508eaf7577beb178',
  'ad4f38c4fafd27ae', '5af5e0a7c1623949', 'fc7e8c97d9742176', '80ada7b6ba0af586', '4f40de246a49797a', 'e4f16c1c50e73919', '0c29eddea199e26e',
  'd690496af8cdaf0f', '9dea44540379aa69',
];

export const sh2Ares: Check = {
  id: 'sh2-ares',
  machine: 'sh2',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = makeRunner(sources, wasm);
    const items = UNITS.map((id, k): ItemResult => {
      const ok = unit(runner, k) === ARES_SAW[k];
      return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ["what it leaves differs from what ares's leaves"] };
    });
    return { check: 'sh2-ares', unit: 'instruction or program', items };
  },
};
