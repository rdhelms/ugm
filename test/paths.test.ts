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

// A processor whose tests follow from one another: sums and differences of 32 bits with their flags, eight conditions on
// them, addresses of values of four bytes that a limit and a table of frames of 16 bytes apply to, a mode, returns to a
// place held in a register, and a count of the steps left in a tick.
const FLAGS = `component flags {
  mem program: u16[256];
  mem data: u8[60];
  mem regs: u32[4];
  mem frame: u2[2];
  mem limit: u32[2];
  reg pc: u8;
  reg mode: u2;
  reg n: u1;
  reg z: u1;
  reg c: u1;
  reg v: u1;
  reg credit: u9;
  fn holds(k: u3, sign: u1, zero: u1, carry: u1, over: u1) -> u1 {
    match k {
      0 => { return zero; }
      1 => { return ~zero; }
      2 => { return carry; }
      3 => { return carry | zero; }
      4 => { return sign ^ over; }
      5 => { return ~(sign ^ over); }
      6 => { return ~zero & ~(sign ^ over); }
      _ => { return sign; }
    }
  }
  tick {
    credit = (credit[8] == 1 ? credit : 0) + 60;
    for k: u6 in 0..60 same_path(pc, mode) {
      if credit[8] == 1 || credit == 0 { return; }
      let op = program[pc];
      let x = regs[op[11:10]];
      let y = op[9] == 1 ? sext(op[8:4], 32) : regs[op[8:7]];
      pc = pc + 1;
      credit = credit - 1 - zext(op[3:3], 9);
      match op[15:12] {
        0 | 1 => {
          let s = zext(x, 33) + zext(y, 33);
          regs[op[11:10]] = s[31:0];
          n = s[31]; z = s[31:0] == 0; c = s[32]; v = (x[31] ^ s[31]) & (y[31] ^ s[31]);
        }
        2 | 3 | 4 | 5 => {
          let s = zext(x, 33) - zext(y, 33);
          if op[13] == 1 { regs[op[11:10]] = s[31:0]; }
          n = s[31]; z = s[31:0] == 0; c = s[32]; v = (x[31] ^ y[31]) & (x[31] ^ s[31]);
        }
        6 | 7 | 8 | 9 => { if holds(op[11:9], n, z, c, v) == 1 { pc = pc + sext(op[7:4], 8); } }
        10 | 11 => {
          let at = x + sext(op[8:4], 32);
          let place = cat(frame[mode[0]], at[3:0]);
          if zext(at, 33) + 3 <= zext(limit[mode[0]], 33) && zext(at[3:0], 5) + 4 <= 16 {
            if op[12] == 1 {
              for i: u6 in 0..4 { let from = regs[1] >> cat(i[1:0], 3'd0); data[place + i] = from[7:0]; }
            } else {
              regs[1] = cat(data[place + 3], data[place + 2], data[place + 1], data[place]);
            }
          }
        }
        12 => { regs[3] = zext(pc, 32); pc = op[7:0]; }
        13 => { pc = regs[3][7:0]; }
        14 => {
          if op[9:8] == 0 { mode = op[1:0]; }
          else if x != 0 { if x <= 40 { if x <= 9 { if x == 6 { regs[0] = y; } regs[2] = regs[2] + 1; } } }
        }
        15 => { regs[op[11:10]] = zext(op[9:0], 32); }
      }
    }
  }
}`;

test('paths give what the reference interpreter gives for programs of any kind, with tests that follow from one another', () => {
  let made = 0;
  for (let seed = 1; seed <= 12; seed++) {
    let x = seed * 0x9e3779b1;
    const random = (n: number): number => { x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x6d2b79f5; return ((x ^ (x >>> 12)) >>> 0) % n; };
    const d = elaborate([{ file: 'flags.ugm', text: FLAGS }], 'flags');
    const fast = wasmWithPaths(3)(d);
    const both = [interpreter(d), fast];
    const write = (mem: string, at: number, v: number): void => both.forEach((m) => m.setMemValue(fast.memSlot(mem), at, BigInt(v)));
    for (let i = 0; i < 256; i++) { write('program', i, random(65536)); write('data', i % 60, random(256)); }
    const limits = (): void => { for (let i = 0; i < 2; i++) { write('limit', i, [0xffffffff, 63, 40][random(3)]); write('frame', i, random(4)); } };
    limits();
    const pc = d.regs.findIndex((r) => r.path.endsWith('pc'));
    for (let t = 0; t < 400; t++) {
      // (Most programs soon stay in a short loop: each goes on somewhere else now and then.)
      if (t % 4 === 3) { const to = BigInt(random(16) * 16); both.forEach((m) => m.setRegValue(pc, to)); }
      if (t % 5 === 4) write('regs', random(4), [random(64), random(8), 0x80000000 - random(4), 0xffffffff - random(16)][random(4)]);
      if (t % 100 === 99) limits();
      if (t % 40 === 39) write('program', random(256), random(65536));
      for (const m of both) m.run(1, [], () => false);
      assert.equal(stateDigest(both[1]), stateDigest(both[0]), `program ${seed}, after tick ${t}`);
    }
    made += fast.pathsMade;
  }
  assert.ok(made > 100, `${made} paths were made`);
});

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
