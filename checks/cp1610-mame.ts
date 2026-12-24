// The CP1610 (machines/cp1610, root cp1610_bench) against MAME's (src/devices/cpu/cp1610, BSD-3-Clause) at
// MAME_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A case is an
// instruction with registers, flags, a memory and, in the unit `interrupts`, interrupt lines. Both processors run it to
// the start of the next instruction, and what is compared is each read and write in turn (its address and its word), the
// number of cycles, and then the registers and the flags. The units are the opcodes in groups of eight, in octal digits,
// the same after SDBD (`1`), and `interrupts`. Each has the SHA-256 of its cases as MAME gives them, driven by
// test/cp1610-oracle.cpp; test/cp1610.test.ts compiles MAME's at that revision (fetched at test time, never stored here)
// and requires that it gives exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// Not compared, because machines/cp1610 follows other sources where MAME differs from them: the time of SETC, of SARC by
// 2 and of an interrupt; and the carry of NEGR of 0 and of a subtraction of 0 after SDBD. Nor what MAME gives no meaning:
// HLT, SDBD before an instruction that it is not meant for, and a jump whose first word ends in 11. Nor two things in
// which MAME's own workings show, and which no source describes: RSWD R7, and MVI after SDBD through the register that it
// loads, which MAME loads between the two reads.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/cp1610/bench.ugm', 'machines/cp1610/cp1610.ugm'];
const CASES = 256; // of each unit
const ACCESSES = 6; // the most that a case makes
export const RESULT = 5 * ACCESSES + 19; // bytes

const octal = (v: number): string => v.toString(8).padStart(3, '0');
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, k) => from + k);
const GROUPS = range(0, 0x7f);
const DOUBLE = range(0x50, 0x7f).filter((g) => (g & 7) !== 0); // an operand through a register, but not MVO
export const UNITS: readonly string[] = [...GROUPS.map((g) => `${octal(g)}x`), ...DOUBLE.map((g) => `1 ${octal(g)}x`), 'interrupts'];

export type Case = {
  r: number[]; flags: number; enabled: number; branch: number; vector: number;
  lines: number; // bit 0 INTR, 1 INTRM
  timed: number; // whether its cycles are compared
  code: number[]; // at r[7]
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

export function memory(): Uint16Array {
  const next = sequence(0x1610);
  return Uint16Array.from({ length: 0x10000 }, () => 0x100 * next(0x100) + 1 + next(0xff)); // no low byte is 0
}

const EDGES = [0, 1, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff];

export function cases(unit: string): Case[] {
  const k = UNITS.indexOf(unit);
  const next = sequence((k + 1) * 0x9e3779b1);
  const word = (): number => (next(4) === 0 ? EDGES[next(8)] : next(0x10000));
  const lines = unit === 'interrupts';
  const double = k >= GROUPS.length && !lines;
  return Array.from({ length: CASES }, (): Case => {
    const r = Array.from({ length: 8 }, word);
    let op = 8 * (lines ? next(0x80) : double ? DOUBLE[k - GROUPS.length] : k) + next(8);
    if (op < 2) op = 2;
    if (op === 0x3f || (double && op >> 6 === 0xa && (op & 7) === ((op >> 3) & 7))) op ^= 1;
    if (op >> 3 === 4 && r[op & 7] === 0) r[op & 7] = 1;
    if (op >> 3 === 7) r[op & 7] &= 0xfff0;
    const jump = op === 4 ? (next(0x4000) << 2) | next(3) : word() | Number(double);
    return {
      r, flags: next(16) << 4, enabled: next(2), branch: next(2), vector: next(0x10000), lines: lines ? next(4) : 0,
      timed: lines || op === 7 || (op >= 0x7c && op < 0x80) ? 0 : 1, code: [...(double ? [1] : []), op, jump, word()],
    };
  });
}

// A case as test/cp1610-oracle.cpp reads it.
export function caseBytes(c: Case): number[] {
  const word = (v: number): number[] => [v & 0xff, v >> 8];
  return [...c.r.flatMap(word), c.flags, c.enabled, c.branch, ...word(c.vector), c.lines, c.timed, c.code.length, ...c.code.flatMap(word)];
}

export class Runner {
  private readonly m: Executor;
  private readonly image = memory();
  private readonly changed = new Set<number>();
  private readonly ram: number;
  private readonly r: number;

  constructor(m: Executor) {
    this.m = m;
    this.ram = m.memSlot('ram');
    this.r = m.memSlot('cpu.r');
    m.writeMemory(this.ram, Uint32Array.from(this.image));
  }

  // The reads and writes in turn, each as its address, its word (the low byte first) and 1 for a read or 0 for a write;
  // the cycles, or 0 where they are not compared; the registers; the flags S, Z, O and C in bits 7 to 4; and whether
  // interrupts are enabled.
  run(c: Case): Uint8Array {
    const { m, ram, changed } = this;
    for (const a of changed) m.setMemValue(ram, a, BigInt(this.image[a]));
    changed.clear();
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const set = (name: string, v: number): void => m.setReg(`cpu.${name}`, BigInt(v));
    const signal = (name: string): number => Number(m.signal(name));
    set('st', 0);
    c.r.forEach((v, n) => m.setMemValue(this.r, n, BigInt(v)));
    (['c', 'o', 'z', 's'] as const).forEach((f, n) => set(f, (c.flags >> (4 + n)) & 1));
    set('i', c.enabled);
    m.setInput('ebci', BigInt(c.branch));
    m.setInput('vector', BigInt(c.vector));
    m.setInput('intr', BigInt(c.lines & 1));
    m.setInput('intrm', BigInt(c.lines >> 1));
    c.code.forEach((w, k) => {
      const a = (c.r[7] + k) & 0xffff;
      m.setMemValue(ram, a, BigInt(w));
      changed.add(a);
    });
    const out = new Uint8Array(RESULT);
    let [cycles, accesses, at] = [0, 0, 0];
    const log = (v: number, read: number): void => {
      out.set([at & 0xff, at >> 8, v & 0xff, v >> 8, read], 5 * accesses++);
      if (!read) changed.add(at);
    };
    for (m.settle(); cycles === 0 || (signal('cpu.sync') === 0 && cycles < 60); cycles++) {
      const bus = signal('cpu.bus');
      if (bus === 0b100 || bus === 0b111) at = signal('cpu.dout');
      if (bus === 0b011 || bus === 0b001) log(signal('cpu.din'), 1);
      if (bus === 0b110) log(signal('cpu.dout'), 0);
      if (bus === 0b001) at = signal('cpu.din');
      m.clock();
      m.settle();
    }
    out[5 * ACCESSES] = c.timed ? cycles : 0;
    for (let n = 0; n < 8; n++) {
      const v = Number(m.memValue(this.r, n));
      out.set([v & 0xff, v >> 8], 5 * ACCESSES + 1 + 2 * n);
    }
    const flag = (name: string): number => Number(m.reg(`cpu.${name}`));
    out.set([(flag('s') << 7) | (flag('z') << 6) | (flag('o') << 5) | (flag('c') << 4), flag('i')], 5 * ACCESSES + 17);
    return out;
  }
}

// What MAME gives for each unit of UNITS: the SHA-256 of its cases, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '03a5a1e255b5d0f9', 'b56499d634ee3a03', '24c646e7052f6513', '5abd485f72761e64', '8a890664da9264a8', 'cb2fc4ae7ae55be0',
  '16bcb6df76aebc2c', '71ef2d1a589aa29b', '88bd7048a5730c07', '98f6e958fa9933fb', '5d2fc31b8cdca60c', '1d2329f70100df90',
  'c6f35e869cc94d98', 'e66a56ddb36908a0', 'c68d02bbe6fb5c7f', '02c3763785a99173', '6abcddd8e0449400', '3dee47b09f4a7cbd',
  '0009ae666bd656ab', '4111838f28e261c4', 'ba1209ab7bcf2525', '6062cb26bf551db0', '24a72a2134450760', 'ef69b9edc2f1c192',
  'b3a0da427cfcb506', '0ad9219cbed5ade9', '788b1d5f2defb46e', '14f000752425f02b', '319545882ace2e0d', 'ec1b712cc7257d7c',
  '9740eea0749b18a4', '7b8dff89529da821', '70bf8797bb17564a', '29af0ef04012d58a', '92eab83866a86914', 'ca11e0e9593d30f8',
  '3c9d74f0ac6fb6fd', 'c346694677703dfb', 'de01154f69d554f4', '367ee2d5cb421faf', '693d9e4ec2e5d275', 'e01e1ad21740adf2',
  '891b6c5ee9bef13f', 'c590142f43d0a3f2', '6b4f5311c18d8af9', '4881f0d95e2ed49b', 'c729ee0152e8bce2', '207c67e82a47ba80',
  '229a0899edd8abfa', 'fb2f5df64465e4f1', 'eed84c86290c1c24', '66bd98a978daeee7', '0340a093aaf004d1', 'dc0555052ace06ca',
  '81394490f76cdb39', 'd0919d3ec16a47e8', '557a5d5673d32662', '3fe924d2e0da4e8b', '7cc4212518e7ded9', '6151af5a401e5df3',
  'd0843e3c61e77457', 'd597dfe9f492b8cd', '3a8754fc83b614e2', '2ab7cd9ada0c712f', '1c6cd65b1d31a203', '9893ed00ed27c9d6',
  'fccba7f949b5250e', '76821c77bb8e5af0', 'af9bbe5d8062442a', '12416959b08a60d5', 'e0bea46e5667131d', 'ed06eaa8770e5bd5',
  '24abd605328cd83b', '241314388ef2808d', '3761b634d4e6418a', '0a3922a1e2dcd745', '466c0542479cf84b', '471636d473f38866',
  'd53c97b3ed8af3c8', '59c56e9d8a86389b', '5bbc2f0a1b9dc27d', '177ea68ba3a35df1', '26b0e8377af9b664', 'db44d172c3b9152a',
  'd7a2fa441435c394', 'c03cbb3d720e479e', 'aee9eeb5283a97ca', '596ff5ac12dd2dae', '1d756ae2abe939f8', 'e9ba795e2a9219bf',
  '0e8e51f161a44955', '1dc5729fd658673b', '8da143b2467f4bae', '782d0e75b86923f0', '6ac7fd7bc26ce9f7', 'd89f07f7c72bff21',
  'e87137c3b4aebea9', 'b47e626403668de5', '8ca1686aa729a316', '939cb1944d05e0c3', '55cd5ef4e2661af8', '396cb581902768b1',
  'f5fc50d729ea8deb', 'e6d0950ae854e1eb', 'c822ef935088239e', 'c10a329f7a7f8d1c', '894280c4f545ebf7', 'aff7d1931ea0550a',
  '4f765fab1aa9d833', '0a87b982d074f07f', '93cc52b3e976c89a', '8978b59652b56776', 'e70532f1cb060d68', '09ea6ad6e06aa9c0',
  'd30fd35266c2d636', '11279e9bb2a3bef5', 'b3abec6341e00b6f', '01fd81dded69b7b8', 'ab7b5cbbe08ea3b1', '54687aee7c07284b',
  'b51f17e9291905ca', 'e543cb6d6ffba9cf', '4bf654f35271bfcb', '2436421e25f46b61', '147c70683b185e0a', '68c7a76924458fd7',
  '4b784438ff820514', '57ce5065a95a09f6', 'dd669504208c4cbf', '64d4e9bef31528f3', 'be4032698e3207e3', 'fc374090fea28643',
  'cffaf31be87fc641', 'dcb284d29f3d8761', '178e0911e1e0ffbb', '2fb134b0b21e02a3', '884d92d9cfc28488', 'aff10a3190bf8550',
  'd1f29970b6b9134f', '09923c9372ae2f57', 'af762d7bd28804e8', '49beaf61db73f0cf', 'a418c2917c9132ca', '3372f6dbe6fe5564',
  'a2fe3c1c01e94d87', '88f17eee84cabb80', '0b85e4f9b1048456', '0f25446c0c33ce07', 'e635fa2ec73d9202', 'cba1e6a13e84d052',
  'e57b51dca805718a', '8e885d79ad19d90e', 'd5373f10c6bd82cc', '4f7dd4df26e4cbe6', '1e1f892e2974c8c2', 'df430245ca99297d',
  '33e44072cb06d914', '8b9a5d027ef2b23d', 'ce7720e12a5899bb', 'dc5072352fa1f3ab', '7fb10a38af098714', '77fb44f753912513',
  '621feb76f3a6241f', '579b18b0c99c2ec4', 'bca06716e60dfa55', 'b23863667bd818ff', 'd6ccb6a086bb9e3d', '907ae1a57eb126ea',
  'e4fb6299519a197e', '38d068dd19121ab5', '0f299b4688b86616',
];

export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);
export const joined = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
};

export const cp1610Mame: Check = {
  id: 'cp1610-mame',
  machine: 'cp1610',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 'cp1610_bench')));
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(joined(cases(unit).map((c) => runner.run(c)))) === MAME_SAW[k];
      return { id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: 'cp1610-mame', unit: 'group of opcodes', items };
  },
};
