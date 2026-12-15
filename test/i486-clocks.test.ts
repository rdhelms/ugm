// The clocks of generation 4 of the x86 family's description (machines/x86, machines/i486), checked against the text
// of Intel's i486 Processor Programmer's Reference Manual (1990), chapter 26: each row below is one rule that the
// manual's "Clocks" column gives for an instruction form in real mode (register operand, or memory operand: the
// column's "reg/mem"), and the test runs the form on the i486 bench and reads the clocks that the description gives
// it (the register bud0, the clocks of the instruction last begun, before what a jump taken or the elements of a
// repeated string instruction add). Where the manual gives a range, the row gives its low end, which the
// description takes. Then, in straight-line code, instructions of register operands are seen to take those clocks
// each, one after another, as the manual's counts add. This checks the description against Intel's text, not against
// an 80486: no recording of an 80486's clocks is used. The manual's counts assume that every access hits the
// 80486's cache; here (on the bench, whose cache CR0's CD leaves off from reset) the instructions with a memory
// operand are checked by the clocks that the description gives them, and test/i486-cache.test.ts sees them take those
// clocks with their code and operands in the cache.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Session } from '../src/index.ts';
import { machineSources } from './load.ts';

const design = elaborate(machineSources('i486'), 'i486_bench');

// Runs `code` at 0:1000h (reached by a far jump from the reset vector), with BX at 600h; `watch` is called after
// every tick with the machine, until it returns true or `ticks` have run.
function run(code: number[], ticks: number, watch: (m: Session['machine']) => boolean): void {
  const s = new Session(design);
  const m = s.machine;
  const ram = new Uint32Array(2097152);
  ram.set([0xEA, 0x00, 0x10, 0x00, 0x00], 0x1FFFF0);
  ram.set([0xBB, 0x00, 0x06, ...code, 0xF4], 0x1000);
  m.writeMemory(m.memSlot('ram'), ram);
  for (let t = 0; t < ticks; t++) {
    s.run(1);
    if (watch(m)) return;
  }
  assert.fail(`the program did not reach its end within ${ticks} clocks`);
}

// The clocks that the description gives the instruction at 0:1003h (after MOV BX, 600h): bud0 in the last clock
// before the next instruction's decoding begins.
function clocksOf(bytes: number[]): number {
  let out = -1;
  let seen = false;
  run(bytes, 400, (m) => {
    const ip0 = Number(m.regValue(m.regSlot('cpu.ip0')));
    if (ip0 === 0x1003) {
      seen = true;
      out = Number(m.regValue(m.regSlot('cpu.bud0')));
      return false;
    }
    return seen;
  });
  return out;
}

// [the form, as the manual's chapter 26 names it, with its page; its bytes (a memory operand is [BX]); the clocks].
const RULES: [string, number[], number][] = [
  ['ADD r/m16,r16, register (26-24)', [0x01, 0xD8], 1],
  ['ADD r/m16,r16, memory (26-24)', [0x01, 0x07], 3],
  ['ADD r16,r/m16, memory (26-24)', [0x03, 0x07], 2],
  ['ADD AX,imm16 (26-24)', [0x05, 0x34, 0x12], 1],
  ['ADD r/m16,imm16, register (26-24)', [0x81, 0xC0, 0x34, 0x12], 1],
  ['ADD r/m16,imm16, memory (26-24)', [0x81, 0x07, 0x34, 0x12], 3],
  ['SBB r/m8,imm8, memory (26-256)', [0x80, 0x1F, 0x01], 3],
  ['CMP r/m16,r16, memory (26-57)', [0x39, 0x07], 2],
  ['CMP r/m16,imm8, memory (26-57)', [0x83, 0x3F, 0x01], 2],
  ['TEST r/m16,r16, memory (26-278)', [0x85, 0x07], 2],
  ['INC r16 (26-164)', [0x40], 1],
  ['INC r/m16, memory (26-164)', [0xFF, 0x07], 3],
  ['NOT r/m16, register (26-223)', [0xF7, 0xD0], 1],
  ['NOT r/m16, memory (26-223)', [0xF7, 0x17], 3],
  ['MOV r/m16,r16, register (26-211)', [0x89, 0xD8], 1],
  ['MOV r/m16,r16, memory (26-211)', [0x89, 0x07], 1],
  ['MOV r16,r/m16, memory (26-211)', [0x8B, 0x07], 1],
  ['MOV r16,imm16 (26-211)', [0xB8, 0x34, 0x12], 1],
  ['MOV r/m16,imm16, memory (26-211)', [0xC7, 0x07, 0x34, 0x12], 1],
  ['MOV AX,moffs16 (26-211)', [0xA1, 0x00, 0x06], 1],
  ['MOV Sreg,r/m16, register, real mode (26-211)', [0x8E, 0xC0], 3],
  ['MOVZX r16,r/m8, register (26-218)', [0x0F, 0xB6, 0xC0], 3],
  ['MOVZX r16,r/m8, memory (26-218)', [0x0F, 0xB6, 0x07], 3],
  ['LEA r16,m (26-191)', [0x8D, 0x07], 1],
  ['XCHG r/m16,r16, register (26-285)', [0x87, 0xD8], 3],
  ['XCHG r/m16,r16, memory (26-285)', [0x87, 0x07], 5],
  ['XCHG AX,r16 (26-285)', [0x93], 3],
  ['PUSH r16 (26-237)', [0x50], 1],
  ['PUSH m16 (26-237)', [0xFF, 0x37], 4],
  ['PUSH imm8 (26-237)', [0x6A, 0x01], 1],
  ['PUSH DS (26-237)', [0x1E], 3],
  ['POP r16 (26-231)', [0x58], 4],
  ['POP m16 (26-231)', [0x8F, 0x07], 6],
  ['POP DS (26-231)', [0x1F], 3],
  ['PUSHA (26-239)', [0x60], 11],
  ['POPA (26-234)', [0x61], 9],
  ['POPF, real mode (26-236)', [0x9D], 9],
  ['CBW (26-51)', [0x98], 3],
  ['CWD (26-64)', [0x99], 3],
  ['CLC (26-52)', [0xF8], 2],
  ['CLI (26-54)', [0xFA], 5],
  ['STI (26-272)', [0xFB], 5],
  ['LAHF (26-188)', [0x9F], 3],
  ['SAHF (26-252)', [0x9E], 2],
  ['DAA (26-65)', [0x27], 2],
  ['AAA (26-18)', [0x37], 3],
  ['AAM (26-20)', [0xD4, 0x0A], 15],
  ['AAD (26-19)', [0xD5, 0x0A], 14],
  ['XLAT (26-286)', [0xD7], 4],
  ['NOP (26-222)', [0x90], 1],
  ['SHL r/m16,1, register (26-253)', [0xD1, 0xE0], 3],
  ['SHL r/m16,1, memory (26-253)', [0xD1, 0x27], 4],
  ['SHL r/m16,imm8, register (26-253)', [0xC1, 0xE0, 0x02], 2],
  ['SHL r/m16,imm8, memory (26-253)', [0xC1, 0x27, 0x02], 4],
  ['SHL r/m16,CL, register (26-253)', [0xD3, 0xE0], 3],
  ['ROL r/m16,imm8, register (26-242)', [0xC1, 0xC0, 0x02], 2],
  ['RCL r/m16,1, register (26-242)', [0xD1, 0xD0], 3],
  ['RCL r/m16,imm8, register: 8-30 (26-242)', [0xC1, 0xD0, 0x02], 8],
  ['RCL r/m16,imm8, memory: 9-31 (26-242)', [0xC1, 0x17, 0x02], 9],
  ['SHLD r/m16,r16,imm8, register (26-264)', [0x0F, 0xA4, 0xD8, 0x02], 2],
  ['SHLD r/m16,r16,CL, register (26-264)', [0x0F, 0xA5, 0xD8], 3],
  ['MUL r/m16: 13-26 (26-219)', [0xF7, 0xE3], 13],
  ['IMUL r16,r/m16: 13-26 (26-160)', [0x0F, 0xAF, 0xC3], 13],
  ['DIV r/m8 (26-68)', [0xF6, 0xF3], 16],
  ['DIV r/m16 (26-68)', [0xF7, 0xF3], 24],
  ['IDIV r/m16, register (26-158)', [0xF7, 0xFB], 27],
  ['IDIV r/m16, memory (26-158)', [0xF7, 0x3F], 28],
  ['SETE r/m8, register (26-260)', [0x0F, 0x94, 0xC0], 4],
  ['SETE r/m8, memory (26-260)', [0x0F, 0x94, 0x07], 3],
  ['BT r/m16,r16, register (26-36)', [0x0F, 0xA3, 0xD8], 3],
  ['BT r/m16,r16, memory (26-36)', [0x0F, 0xA3, 0x07], 8],
  ['BT r/m16,imm8, register (26-36)', [0x0F, 0xBA, 0xE0, 0x01], 3],
  ['BTS r/m16,r16, register (26-42)', [0x0F, 0xAB, 0xD8], 6],
  ['BTS r/m16,r16, memory (26-42)', [0x0F, 0xAB, 0x07], 13],
  ['BTS r/m16,imm8, memory (26-42)', [0x0F, 0xBA, 0x2F, 0x01], 8],
  ['BSF r16,r/m16, register: 6-42 (26-31)', [0x0F, 0xBC, 0xC3], 6],
  ['BSWAP r32 (26-35)', [0x0F, 0xC8], 1],
  ['XADD r/m16,r16, register (26-283)', [0x0F, 0xC1, 0xD8], 3],
  ['JE rel8, not taken (26-179)', [0x74, 0x00], 1],
  ['JMP rel8 (26-183)', [0xEB, 0x00], 3],
  ['JMP rel16 (26-183)', [0xE9, 0x00, 0x00], 3],
  ['CALL rel16 (26-44)', [0xE8, 0x00, 0x00], 3],
  ['MOVS m8,m8 (26-215)', [0xA4], 7],
  ['CMPS m8,m8 (26-59)', [0xA6], 8],
  ['STOS m8 (26-273)', [0xAA], 5],
  ['LODS m8 (26-204)', [0xAC], 5],
  ['SCAS m8 (26-258)', [0xAE], 6],
  ['IN AL,DX, real mode (26-162)', [0xEC], 14],
  ['OUT DX,AL, real mode (26-226)', [0xEE], 16],
  ['LDS r16,m16:16, real mode (26-196)', [0xC5, 0x07], 6],
  ['ENTER imm16,0 (26-70)', [0xC8, 0x04, 0x00, 0x00], 14],
  ['LEAVE (26-193)', [0xC9], 5],
  ['BOUND r16,m16&16 (26-29)', [0x62, 0x07], 7],
];

for (const [form, bytes, clocks] of RULES) {
  test(`the 80486's ${form} takes ${clocks} clocks, as the i486 manual's chapter 26 gives them`, () => {
    assert.equal(clocksOf(bytes), clocks);
  });
}

// Straight-line code of one instruction of register operands repeated: in the steady state, each takes the manual's
// clocks (the clocks between the ends of instructions).
const STEADY: [string, number[], number][] = [
  ['INC r16', [0x40], 1],
  ['ADD r/m16,r16, register', [0x01, 0xD8], 1],
  ['MOV r/m16,r16, register', [0x89, 0xD8], 1],
  ['XCHG AX,r16', [0x93], 3],
  ['SHL r/m16,1, register', [0xD1, 0xE0], 3],
];

for (const [form, bytes, clocks] of STEADY) {
  test(`in straight-line code, one ${form} after another takes ${clocks} clocks each`, () => {
    const n = 48;
    const ends: number[] = [];
    let t = 0;
    run(Array.from({ length: n }, () => bytes).flat(), 4000, (m) => {
      t++;
      if (m.signalValue(m.signalSlot('cpu.done')) === 1n) ends.push(t);
      return Number(m.regValue(m.regSlot('cpu.es'))) === 6;
    });
    // The ends of the last 16 of the n instructions (the HLT's end is not counted: it halts).
    const last = ends.slice(-17, -1);
    const gaps = last.slice(1).map((e, k) => e - last[k]);
    assert.deepEqual(gaps, gaps.map(() => clocks), `the clocks between the ends of instructions: ${gaps.join(' ')}`);
  });
}
