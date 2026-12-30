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

// A processor that keeps its program apart from what it works on, in words of 64 bits that its instructions find by a
// base and a distance, as a stack and its frames are: a path relies on such a program, knows the words that it has read
// and written, and goes round a loop by itself. A place to return to is a word too, computed from one of two.
const WORDS = `component words {
  mem program: u32[512];
  mem data: u64[128];
  mem lengths: u16[64];
  mem regs: u32[4];
  reg pc: u16;
  reg base: u32;
  reg state: u2;
  fn turned(x: u64, by: u6) -> u64 { return (x << by) | (x >> (7'd64 - zext(by, 7))); }
  tick {
    for i: u12 in 0..700 same_path(pc, state) {
      if state == 3 { return; }
      let op = program[pc[8:0]];
      let near = (base + zext(op[13:8], 32))[6:0];
      let far = (regs[op[7:6]] + zext(op[13:8], 32))[6:0];
      let x = data[near];
      let y = data[far];
      pc = pc + 1;
      match op[3:0] {
        0 => { data[near] = x + y; }
        1 => { data[near] = x - sext(op[23:14], 64); }
        2 => { data[far] = x ^ sext(op[23:14], 64); }
        3 => { data[near] = turned(x, y[5:0]); }
        4 => { regs[op[5:4]] = x[31:0] + zext(op[23:14], 32); }
        5 => { regs[op[5:4]] = regs[op[7:6]] - 1; }
        6 => { data[near] = cat(x[63:16], op[23:14], x[5:0]); }
        7 => { data[near] = zext(x[31:0] >> y[4:0], 64); }
        8 | 9 => { if x[7:0] >= op[31:24] { pc = zext(op[22:14], 16); } }
        10 => { if regs[op[7:6]] != 0 { pc = zext(op[22:14], 16); } }
        11 => { data[near] = cat(base, 7'd0, pc[8:0], pc); base = base + zext(op[7:6], 32); pc = zext(op[22:14], 16) + zext(lengths[y[5:0]], 16); }
        12 => { base = x[63:32]; pc = x[15:0]; }
        13 => { data[near] = zext(lengths[x[5:0]], 64) + y; if x[4] == 1 { lengths[y[5:0]] = x[15:0] & 3; } }
        14 => { if op[31:24] == 0 { program[y[8:0]] = x[31:0]; } else { data[near] = x; } }
        15 => { if op[31:28] == 0 { state = state + 1; } else { regs[op[5:4]] = regs[op[7:6]] + zext(op[13:8], 32); } }
      }
    }
  }
}`;

test('paths that go round a loop, over a program that is kept apart, give what the reference interpreter gives', () => {
  let made = 0;
  for (let seed = 1; seed <= 24; seed++) {
    let x = seed * 0x9e3779b1;
    const random = (n: number): number => { x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x6d2b79f5; return ((x ^ (x >>> 12)) >>> 0) % n; };
    const d = elaborate([{ file: 'words.ugm', text: WORDS }], 'words');
    const fast = wasmWithPaths(3)(d);
    const both = [interpreter(d), fast];
    const write = (mem: string, at: number, v: bigint): void => both.forEach((m) => m.setMemValue(fast.memSlot(mem), at, v));
    const word = (): bigint => (BigInt(random(65536)) << 48n) | (BigInt(random(65536)) << 24n) | BigInt(random(65536));
    // Loops of 6 to 45 instructions that are seldom left, some of which call the last 32 instructions, which return.
    const op = (code: number, to = random(512), of = random(256)): bigint => (BigInt(of) << 24n) | (BigInt(to) << 14n) | BigInt((random(16) << 8) | (random(16) << 4) | code);
    const usual = (): bigint => op([0, 1, 2, 3, 4, 5, 6, 7, 13, 14, 15][random(11)], random(512), seed % 4 === 0 && random(20) === 0 ? 0 : 16 + random(240));
    const [seldom, calls] = [random(3), 8 + random(12)];
    const fill = (): void => {
      for (let i = 0; i < 480;) {
        const n = 6 + random(40);
        for (let k = 0; k < n; k++) write('program', (i + k) % 480, random(8) < seldom ? op(8 + random(2), i, 200 + random(56)) : random(calls) === 0 ? op(11, 480) : usual());
        write('program', (i + n) % 480, random(4) === 0 ? op(10, i) : op(8, i, random(40)));
        i += n + 1;
      }
      for (let i = 480; i < 512; i++) write('program', i, i % 16 === 15 ? op(12) & ~0xff0n : usual());
    };
    fill();
    for (let i = 0; i < 128; i++) write('data', i, word());
    for (let i = 0; i < 64; i++) write('lengths', i, BigInt(random(4)));
    const [pc, state, base] = ['pc', 'state', 'base'].map((n) => d.regs.findIndex((r) => r.path.endsWith(n)));
    for (let t = 0; t < 150; t++) {
      if (t % 4 === 3) { const to = BigInt(random(480)); both.forEach((m) => { m.setRegValue(pc, to); m.setRegValue(state, 0n); m.setRegValue(base, to & 63n); }); }
      if (t % 3 === 2) write('data', random(128), word());
      if (t % 40 === 39) write('program', random(512), usual());
      for (const m of both) m.run(1, [], () => false);
      assert.equal(stateDigest(both[1]), stateDigest(both[0]), `program ${seed}, after tick ${t}`);
    }
    made += fast.pathsMade;
  }
  assert.ok(made > 100, `${made} paths were made`);
});

test('a path does not write a program that is kept apart: what relied on it would be wrong', () => {
  const d = elaborate([{ file: 'words.ugm', text: WORDS }], 'words');
  const fast = wasmWithPaths(3)(d);
  const both = [interpreter(d), fast];
  const write = (mem: string, at: number, v: bigint): void => both.forEach((m) => m.setMemValue(fast.memSlot(mem), at, v));
  const op = (code: number, at: number, reg: number, n = 0): bigint => (BigInt(n) << 14n) | BigInt((at << 8) | (reg << 6) | code);
  // Word 1 is an instruction whose number goes up each time round; it is put at place 2.
  const program = [op(0, 1, 1), op(14, 1, 2), 0n, ...Array.from({ length: 20 }, (_, i) => op(0, 8 + i, 1)), op(8, 0, 0, 0)];
  program.forEach((v, i) => write('program', i, v));
  write('regs', 1, 64n);
  write('regs', 2, 65n);
  write('data', 1, op(1, 4, 0));
  write('data', 65, 1n << 14n);
  write('data', 66, 2n);
  for (let i = 0; i < 20; i++) write('data', 72 + i, BigInt(i + 1));
  for (let t = 0; t < 40; t++) {
    for (const m of both) m.run(1, [], () => false);
    assert.equal(stateDigest(both[1]), stateDigest(both[0]), `after tick ${t}`);
  }
  assert.ok(fast.pathsMade > 0, 'no path was made');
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
