// What generation 4 of the x86 family's description (machines/x86; machines/i486's bench) adds to the 80386's
// instruction set, XADD, CMPXCHG and BSWAP, against the x86-64 processor that runs test/i486-host.test.ts, a later
// member of the 80486's family, which runs them through test/i486-host-oracle.c. The corpus is UGM's own: the cases
// below, and for each unit of cases (one instruction, operand size and form) the SHA-256 of what the host gives,
// which the test requires that the host gives again. Nothing of any other implementation is used.
//
// A case is one instruction with ECX (CX, CL) as its register operand and EBX (BX, BL) or a doubleword of memory as
// its destination, given the destination's value, ECX's and EAX's. Its result is a line of EAX, EBX, ECX and the
// memory doubleword after the instruction, and of the flags CF, PF, AF, ZF, SF and OF (for BSWAP, which changes no
// flag, none). The bench runs in real mode with the operand size prefix (66h) for 32-bit operands, and the host in
// 64-bit mode; so a register's bits above those that the instruction names are kept on both. The cases keep to what
// the i486 Microprocessor Programmer's Reference Manual (1990) defines but for BSWAP with a 16-bit operand size,
// whose result it leaves undefined: there the host's (the register's low word 0) is what generation 4 is described
// to give, and this unit checks only that the two agree. The other additions of generation 4 (the system
// instructions, EFLAGS' AC and CR0's bits) are not in this corpus: a program of the host's user level cannot run
// them.

import { elaborate } from '../src/elaborate.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Executor } from '../src/executor.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Rand } from './x87-host.ts';

export const FILES = ['machines/x86/x86.ugm', 'machines/i486/i486.ugm'];

// A case: the instruction (0 XADD, 1 CMPXCHG, 2 BSWAP), its operand size in bytes, its form (0 register, 1 memory),
// and the values of the destination, ECX and EAX.
export type Case = { kind: number; size: number; form: number; d: number; r: number; a: number };
export type Unit = { id: string; kind: number; size: number; form: number };

const NAMES = ['XADD', 'CMPXCHG', 'BSWAP'];
const REG = [, 'BL, CL', 'BX, CX', , 'EBX, ECX'];
const MEM = [, 'm8, CL', 'm16, CX', , 'm32, ECX'];
export const UNITS: Unit[] = [
  ...[0, 1].flatMap((kind) => [1, 2, 4].flatMap((size) => [0, 1].map((form) => ({
    id: `${NAMES[kind]} ${form === 0 ? REG[size] : MEM[size]}`, kind, size, form })))),
  { id: 'BSWAP BX (16-bit operand size)', kind: 2, size: 2, form: 0 },
  { id: 'BSWAP EBX', kind: 2, size: 4, form: 0 },
];
export const PER_UNIT = 256;

const EDGES = [0, 1, 0x7F, 0x80, 0xFF, 0x7FFF, 0x8000, 0xFFFF, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF, 0x0F, 0x10, 0xFFFFFFFE];

function value(r: Rand): number {
  switch (r.int(4)) {
    case 0: return r.pick(EDGES);
    case 1: return ((r.next() & ~0xFF) | r.pick(EDGES)) >>> 0;
    default: return r.next() >>> 0;
  }
}

// The cases of unit k.
export function unitCases(k: number): Case[] {
  const u = UNITS[k];
  const r = new Rand(0x486 + k * 7919);
  const mask = u.size === 4 ? 0xFFFFFFFF : (1 << (u.size * 8)) - 1;
  return Array.from({ length: PER_UNIT }, () => {
    const d = value(r);
    let a = value(r);
    if (u.kind === 1 && r.int(2) === 0) a = ((a & ~mask) | (d & mask)) >>> 0; // equal, so that CMPXCHG writes
    return { kind: u.kind, size: u.size, form: u.form, d, r: value(r), a };
  });
}

export function caseLine(c: Case): string {
  return [c.kind, c.size, c.form, c.d, c.r, c.a].map((x) => x.toString(16)).join(' ');
}

// ----- the bench ------------------------------------------------------------------------------------------------

// Each case's data in 32 bytes of a segment of its own: the memory operand at 0, then EAX, EBX, ECX and the flags at
// 4, 8, 0Ch and 10h. Its code: MOV AX, seg; MOV DS, AX; MOV EAX, a; MOV EBX, d (form 0) or 0 with MOV DWORD [0], d
// (form 1); MOV ECX, r; the instruction; PUSHFD; POP EDX; and the four registers stored. The program starts at 0:1000h,
// from the far jump at the reset vector, and ends with HLT.
const DATA = 0x2000;
const PER = 2;
const BATCH = 1024;

function program(cases: Case[]): Uint32Array {
  const ram = new Uint32Array(2097152);
  ram.set([0xEA, 0x00, 0x10, 0x00, 0x00], 0x1FFFF0);
  const code: number[] = [];
  const w = (v: number): void => { code.push(v & 0xFF, (v >> 8) & 0xFF); };
  const d = (v: number): void => { w(v & 0xFFFF); w(v >>> 16); };
  cases.forEach((c, k) => {
    code.push(0xB8); w(DATA + k * PER);
    code.push(0x8E, 0xD8);
    code.push(0x66, 0xB8); d(c.a);
    code.push(0x66, 0xBB); d(c.form === 0 ? c.d : 0);
    if (c.form === 1) { code.push(0x66, 0xC7, 0x06); w(0); d(c.d); }
    code.push(0x66, 0xB9); d(c.r);
    if (c.size === 4) code.push(0x66);
    if (c.kind === 2) {
      code.push(0x0F, 0xCB);
    } else {
      code.push(0x0F, (c.kind === 0 ? 0xC0 : 0xB0) | (c.size === 1 ? 0 : 1));
      if (c.form === 0) code.push(0xCB);
      else { code.push(0x0E); w(0); }
    }
    code.push(0x66, 0x9C, 0x66, 0x5A);
    code.push(0x66, 0xA3); w(4);
    code.push(0x66, 0x89, 0x1E); w(8);
    code.push(0x66, 0x89, 0x0E); w(0x0C);
    code.push(0x66, 0x89, 0x16); w(0x10);
  });
  code.push(0xF4);
  if (code.length > 0xE000) throw new Error('i486-host: a batch\'s code is longer than its segment');
  ram.set(code, 0x1000);
  return ram;
}

// The line of a case from the bench's memory, in test/i486-host-oracle.c's format.
function line(ram: Uint32Array, c: Case, k: number): string {
  const base = (DATA + k * PER) * 16;
  const dw = (at: number): number => (ram[base + at] | (ram[base + at + 1] << 8) | (ram[base + at + 2] << 16) | (ram[base + at + 3] << 24)) >>> 0;
  const regs = [dw(4), dw(8), dw(0x0C), dw(0)].map((x) => x.toString(16));
  return [...regs, c.kind === 2 ? '-' : (dw(0x10) & 0x8D5).toString(16)].join(' ');
}

const HALTED = 6n; // the EU state of a halted processor (machines/x86/x86.ugm, HALTED)

// The lines that the bench gives for the cases, run in batches on executor e.
export function benchLines(make: () => Executor, cases: Case[]): string[] {
  const out: string[] = [];
  for (let at = 0; at < cases.length; at += BATCH) {
    const batch = cases.slice(at, at + BATCH);
    const m = make();
    const slot = m.memSlot('ram');
    m.writeMemory(slot, program(batch));
    const es = m.regSlot('cpu.es');
    let ticks = 0;
    while (m.regValue(es) !== HALTED && ticks < 50_000_000) ticks += m.run(100_000, [], () => false);
    const ram = new Uint32Array(2097152);
    m.copyMemory(slot, ram);
    batch.forEach((c, k) => out.push(line(ram, c, k)));
  }
  return out;
}

export const linesText = (lines: string[]): string => lines.map((l) => `${l}\n`).join('');

// The SHA-256 of the host's lines for each unit, in the order of UNITS.
export const HOST_SAW: string[] = [
  "c0a50d800ef95309f76bea53b62bc71bdbb06af37e64d87ca275620268d6aa87",
  "13f8c4921a51d3b398025bd20391a7fad5ca76f07261f6c5bdd851bd60f4041d",
  "1968ced2e079b5d5aa069a9543af03184a5d64c10734bed60294ec789d876b3f",
  "49e9673d1236e8f9fe5a0908ad848ad9f0883736a868a5ac9119ddd0f7582d51",
  "6227dbbddebb768c065678600d2765887c38e7c6f347fe64f743f35e40030579",
  "e686a1126ddf076ebc0fa6d3fdbe47abe2b0b4303b6e06bdedeff6857f417804",
  "f1e9f4f5284a32af951f0105c666a522beaceb701d8846a276eb2b1da8988cca",
  "33e9fb0ac8da8b470d469be267ed45d520a55a9987e6b78d5c509b5451e20a5a",
  "dd3c8109ea737072b147200b8654b17056ab4ca9e0575b638eefe3084a3f7362",
  "3b0c3e329369267a4e81bc1306d7b811849dbf468079f60b5beeb570b44c87f2",
  "7a361b6128ad8e1dc215b4663c5885da9b1a669a5e59875771bcd2c5706a2a6f",
  "cbb8d31b685169ba3bbeb3efa4055c79667655ed0d12ae3da33725d4247db90a",
  "a7a2b59b486a2aac6dacbb807a398f9052e54b85f766354853060d2c682cebae",
  "55e192a5c3b89075128408e56d0ad1f3e880dba216f95b803ba97bea9949c249",
];

export const i486Host: Check = {
  id: 'i486-host',
  machine: 'i486',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'i486_bench');
    const items: ItemResult[] = UNITS.map((u, k) => {
      const got = sha256(new TextEncoder().encode(linesText(benchLines(() => compiled(design), unitCases(k)))));
      const ok = got === HOST_SAW[k];
      return { id: u.id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the lines differ from the host processor\'s'] };
    });
    return { check: 'i486-host', unit: 'instruction', items };
  },
};
