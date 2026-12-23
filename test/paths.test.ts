// Paths (src/paths.ts): the WebAssembly tier's code for the program that a described machine runs, made while it runs.
// Generated descriptions that run programs are compared with the reference interpreter by the tier agreement checks
// (checks/tiers.ts); these tests hold that paths are made, and are right when the program or the state that they were
// made for is changed.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, interpreter, stateDigest, type Design } from '../src/index.ts';
import { wasm, wasmWithPaths } from '../src/wasm.ts';

// A processor that runs up to 40 instructions of its program in each tick: 00aaabbb adds register b to register a,
// 01aaannn adds n to a, 10aaabbb writes a to the program at the place that b holds, 11aannnn jumps to 2n when register
// a is not 0.
const PROCESSOR = `component processor {
  mem program: u8[32];
  mem regs: u8[8];
  reg pc: u5;
  tick {
    for k: u6 in 0..40 same_path(pc) {
      let op = program[pc];
      let a = op[5:3];
      pc = pc + 1;
      match op[7:6] {
        0 => { regs[a] = regs[a] + regs[op[2:0]]; }
        1 => { regs[a] = regs[a] + zext(op[2:0], 8); }
        2 => { program[regs[op[2:0]][4:0]] = regs[a]; }
        3 => { if regs[zext(op[5:4], 3)] != 0 { pc = cat(op[3:0], 1'd0); } }
      }
    }
  }
}`;
const processor = (): Design => elaborate([{ file: 'processor.ugm', text: PROCESSOR }], 'processor');

const add = (a: number, b: number): number => (a << 3) | b;
const addn = (a: number, n: number): number => 0x40 | (a << 3) | n;
const store = (a: number, b: number): number => 0x80 | (a << 3) | b;
const jump = (a: number, to: number): number => 0xc0 | (a << 4) | (to / 2);

// Runs a program on the tier with paths and on the reference interpreter, and compares them after every tick; `change`
// may change both before a tick. Returns how many paths were made.
function same(program: number[], ticks: number, change: (tick: number, write: (at: number, v: number) => void) => void = () => {}): number {
  const d = processor();
  const fast = wasmWithPaths(2)(d);
  const both = [interpreter(d), fast];
  const slot = fast.memSlot('program');
  const write = (at: number, v: number): void => both.forEach((m) => m.setMemValue(slot, at, BigInt(v)));
  program.forEach((v, i) => write(i, v));
  for (let t = 0; t < ticks; t++) {
    change(t, write);
    for (const m of both) m.run(1, [], () => false);
    assert.equal(stateDigest(both[1]), stateDigest(both[0]), `after tick ${t}`);
  }
  return fast.pathsMade;
}

const LOOP = [addn(1, 1), add(2, 1), addn(3, 7), jump(1, 0), addn(4, 1), add(5, 4), jump(4, 0), jump(5, 0)];

test('a program that a machine runs is compiled into paths, and gives what the reference interpreter gives', () => {
  const made = same(LOOP, 200);
  assert.ok(made > 0, 'no path was made');
});

test('paths stay right when the program that they were made for is changed from outside', () => {
  const made = same(LOOP, 200, (t, write) => { if (t % 20 === 19) write(1 + (t % 3), addn(t % 8, (t >> 3) % 8)); });
  assert.ok(made > 0, 'no path was made');
});

test('paths stay right when the program changes itself', () => {
  // Register 6 holds 1, the place of the instruction that the program overwrites with a value that goes up.
  const made = same([addn(1, 1), addn(2, 1), store(1, 6), add(3, 2), jump(1, 0), jump(3, 0), addn(6, 1), jump(6, 0)], 200, (t, write) => { if (t === 0) write(31, addn(6, 1)); });
  assert.ok(made > 0, 'no path was made');
});

test('the tier makes a path only for a place at which many steps have started', () => {
  const d = processor();
  const m = wasm(d) as ReturnType<ReturnType<typeof wasmWithPaths>>;
  LOOP.forEach((v, i) => m.setMemValue(m.memSlot('program'), i, BigInt(v)));
  m.run(20, [], () => false);
  assert.equal(m.pathsMade, 0);
  m.run(20000, [], () => false);
  assert.ok(m.pathsMade > 0, 'no path was made');
});
