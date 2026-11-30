// Checks of synthesis (src/synthesis.ts) and discovery (src/discover.ts): the search finds the terms that some
// columns of samples follow, and a description discovered from a processor's bus-cycle description, run only as a
// black box, agrees with the processor's instruction-level description, written by hand from other sources, on
// random states.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, Machine } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { DEFAULT_SOLVE, evaluate, solve, type Leaf } from '../src/synthesis.ts';
import { designBlackBox, discover, emit, DEFAULT_DISCOVER, Random, termText } from '../src/discover.ts';
import { PINS } from '../checks/mos6502-discovered.ts';
import { sources } from './load.ts';

// Random columns, in which (as in the discoverer's experiments) a value is often the complement, the neighbour or a
// copy of the value before it, so that boundaries such as a carry from a + ~a + 1 are among the samples.
const columns = (n: number, widths: number[], seed: number): Uint32Array[] => {
  const r = new Random(seed);
  const cols = widths.map(() => new Uint32Array(n));
  for (let k = 0; k < n; k++) {
    widths.forEach((w, i) => {
      const m = 2 ** w - 1;
      const before = i > 0 ? cols[i - 1][k] & m : 0;
      cols[i][k] = [r.bits(w), r.bits(w), ~before & m, (before + 1) & m, before][r.below(5)];
    });
  }
  return cols;
};

const leaves = (cols: Uint32Array[], widths: number[]): Leaf[] => cols.map((values, i) => ({ name: `x${i}`, w: widths[i], dep: -1, values }));

// A found term must give the target on these samples and on samples it was not found from.
function solvesLike(widths: number[], w: number, f: (v: number[]) => number): string {
  const train = columns(2000, widths, 1);
  const t = solve(leaves(train, widths), Uint32Array.from({ length: 2000 }, (_, k) => f(train.map((c) => c[k]))), w, 0, { ...DEFAULT_SOLVE, widths: [1, 4, 8, 16] });
  assert.ok(t, 'no term found');
  const fresh = columns(4000, widths, 2);
  const got = evaluate(t, fresh, 4000);
  const text = termText(t, widths.map((_, i) => `x${i}`));
  for (let k = 0; k < 4000; k++) assert.equal(got[k] & (2 ** w - 1), f(fresh.map((c) => c[k])), `${text}: sample ${k}`);
  return termText(t, widths.map((_, i) => `x${i}`));
}

test('synthesis finds a sum with a carry in, its carry out, and from the sum the overflow of a signed sum', () => {
  const sum = (v: number[]): number => v[0] + v[1] + v[2];
  solvesLike([8, 8, 1], 8, (v) => sum(v) & 0xff);
  solvesLike([8, 8, 1], 1, (v) => sum(v) >> 8);
  // As the discoverer finds it: from the operands and their sum s, a result found before it.
  solvesLike([8, 8, 8], 1, ([a, b, s]) => (((a ^ s) & (b ^ s)) >> 7) & 1);
});

test('synthesis finds a choice between two results by a flag, and a result whose bits come from different places', () => {
  solvesLike([16, 8, 1], 16, (v) => (v[2] ? v[0] + 2 + (v[1] >= 128 ? v[1] - 256 : v[1]) : v[0] + 2) & 0xffff);
  solvesLike([1, 1, 1, 1], 8, (v) => (v[0] << 7) | (v[1] << 6) | 0x30 | (v[2] << 1) | v[3]);
});

// The flags of P, from bit 0; bits 5 and 4 are not stored.
const FLAGS = ['c', 'z', 'i', 'd', '', '', 'v', 'n'];

const SIX = ['machines/mos6502/mos6502.ugm', 'machines/mos6502/bench.ugm', 'machines/mos6502/isa.ugm'];

test('a 6502 discovered from its bus cycles as a black box agrees with the instruction-level description on random states', () => {
  const src = sources('machines/mos6502').filter((s) => SIX.includes(s.file));
  const box = designBlackBox(elaborate(src, 'mos6502_bench'), compiled, PINS);
  // A load, a branch, a push, a store through a pointer, a read-modify-write and an addition in binary mode.
  const opcodes = [0xa9, 0x10, 0x48, 0x91, 0x3e, 0x69];
  const d = discover(box, DEFAULT_DISCOVER, opcodes);
  assert.deepEqual([...d.failures.keys()], [0x69], 'only the addition, whose decimal mode is not found, fails');
  const found = elaborate([{ file: 'found.ugm', text: emit(d, 'found', 'test') }], 'found');
  const isa = elaborate(src, 'mos6502_isa');
  const a = new Machine(found);
  const b = new Machine(isa);
  const r = new Random(7);
  const names = ['pc', 's', 'a', 'x', 'y'];
  const mA = a.memSlot('m');
  const mB = b.memSlot('m');
  const memA = new Uint32Array(0x10000);
  const memB = new Uint32Array(0x10000);
  for (let k = 0; k < 1000; k++) {
    const op = opcodes[k % 5];
    const regs = names.map((n) => r.bits(n === 'pc' ? 16 : 8));
    const p = r.bits(8) & 0xcf;
    found.regs.forEach((x, i) => a.setRegValue(i, x.init));
    isa.regs.forEach((x, i) => b.setRegValue(i, x.init));
    names.forEach((n, i) => {
      a.setReg(n, BigInt(regs[i]));
      b.setReg(n, BigInt(regs[i]));
    });
    FLAGS.forEach((f, bit) => f && a.setReg(f, BigInt((p >> bit) & 1)));
    b.setReg('p', BigInt(p));
    // The instruction, the bytes after it, and the cells that those bytes point to.
    const cells = new Map<number, number>([[regs[0], op]]);
    for (let i = 1; i < 3; i++) cells.set((regs[0] + i) & 0xffff, r.bits(8));
    for (const v of [...cells.values()]) for (const near of [v, (v + 1) & 0xff, v | (r.bits(8) << 8)]) if (!cells.has(near)) cells.set(near, r.bits(8));
    for (const [at, v] of cells) {
      a.setMemValue(mA, at, BigInt(v));
      b.setMemValue(mB, at, BigInt(v));
    }
    a.step();
    b.step();
    const flags = FLAGS.reduce((x, f, bit) => (f ? x | (Number(a.reg(f)) << bit) : x), 0);
    const what = `opcode ${op.toString(16)}, case ${k}`;
    for (const n of names) assert.equal(a.reg(n), b.reg(n), `${what}: ${n}`);
    assert.equal(flags, Number(b.reg('p')), `${what}: flags`);
    a.copyMemory(mA, memA);
    b.copyMemory(mB, memB);
    for (let at = 0; at < 0x10000; at++) {
      if (memA[at] !== memB[at]) assert.fail(`${what}: m[${at}]`);
      if (memA[at] !== 0) {
        a.setMemValue(mA, at, 0n);
        b.setMemValue(mB, at, 0n);
      }
    }
  }
});
