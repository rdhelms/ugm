// Checks of the rewriting of Designs (src/optimize.ts) and of what the WebAssembly tier leaves uncomputed (Changes in
// src/wasm.ts): each rewrite happens where it may and not where it may not, and the rewritten Design computes what
// the Design as given computes on the reference interpreter. test/compiled.test.ts checks every machine's and many
// random descriptions' agreement on the tier that uses both.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { interpreter, type Design, type Stmt, type Tier } from '../src/index.ts';
import { optimize, statements } from '../src/optimize.ts';
import { wasm } from '../src/wasm.ts';
import { inline } from './load.ts';
import { Random } from './random.ts';

const maker = (name: string, state: string, body: string): Design => inline(`
component ${name} {
  in pad: u4;
  reg a: u8;
  reg b: u8;
  reg n: u8;
  reg left: u6;
  mem m: u8[6];
  ${state}
  tick {
    ${body}
  }
}
`, name);

// Runs a Design, from each of 40 random states with random inputs that change, for `ticks` ticks on the reference
// interpreter and on another machine, comparing every register and memory after each tick.
function same(d: Design, other: Tier, ticks = 12): void {
  for (let seed = 1; seed <= 40; seed++) {
    const r = new Random(seed);
    const machines = [interpreter(d), other(d)];
    const all = (f: (m: ReturnType<Tier>) => void): void => machines.forEach(f);
    d.regs.forEach((x, i) => { const v = r.value(x.width); all((m) => m.setRegValue(i, v)); });
    d.mems.forEach((x, i) => { for (let j = 0; j < x.size; j++) { const v = r.bits(x.width); all((m) => m.setMemValue(i, j, v)); } });
    for (let t = 0; t < ticks; t++) {
      if (r.chance(0.3)) { const v = r.bits(4); all((m) => m.setInput('pad', v)); }
      if (r.chance(0.1)) { const v = r.bits(8); all((m) => m.setReg('b', v)); }
      if (r.chance(0.1)) { const v = r.bits(8); all((m) => m.setMemValue(0, 2, v)); }
      all((m) => m.run(1, [], () => false));
      const [x, y] = machines.map((m) => [d.regs.map((_, i) => m.regValue(i)), d.mems.map((z, i) => Array.from({ length: z.size }, (_, j) => m.memValue(i, j)))]);
      assert.deepEqual(y, x, `seed ${seed}, after ${t + 1} ticks`);
    }
  }
}

// Checks the rewritten Design on the reference interpreter, which runs a Design in which no loop has an `until`
// (ir.ts), and on the WebAssembly tier.
const rewritten: Tier = (d) => interpreter(optimize(d));
const both = (d: Design): void => {
  if (loops(d).every((s) => s.until === undefined)) same(d, rewritten);
  same(d, wasm);
};

const count = (d: Design, k: Stmt['k']): number => {
  let n = 0;
  optimize(d).ticks.forEach((t) => statements(t.body, (s) => { if (s.k === k) n++; }));
  return n;
};
const loops = (d: Design): (Stmt & { k: 'for' })[] => {
  const out: (Stmt & { k: 'for' })[] = [];
  optimize(d).ticks.forEach((t) => statements(t.body, (s) => { if (s.k === 'for') out.push(s); }));
  return out;
};

test('a branch that a known value decides goes, and so does a write of the value that its place has', () => {
  const d = maker('known', '', `
    if a == 3 {
      a = 3;
      if a != 3 { b = b + 1; }
      m[1] = 7;
      m[1] = 7;
      n = m[1];
    }`);
  both(d);
  assert.equal(count(d, 'if'), 1);
  assert.equal(count(d, 'set'), 2, 'm[1] and n');
});

test('a known value is forgotten where a write, or a procedure called, may change it', () => {
  const d = maker('forgotten', `
  proc change() { a = a + 1; m[pad[1:0]] = 9; }`, `
    m[1] = 7;
    a = 0;
    if pad[3] == 1 { change(); }
    if a == 0 { b = b + 1; }
    if m[1] == 7 { n = n + 1; }
    m[2] = 5;
    m[pad[2:0]] = 6;
    if m[2] == 5 { n = n + 2; }`);
  both(d);
  assert.equal(count(d, 'if'), 4);
});

test('a loop of few steps is written out, each step with its own value of the local, around a procedure with locals', () => {
  const d = maker('steps', `
  proc bump(k: u3) { let old: u8 = m[k]; for j: u3 in 0..2 { m[k] = old + zext(j, 8); } }`, `
    for k: u3 in 0..6 {
      if pad[0] == 1 { bump(k); }
      m[k] = m[k] ^ a;
      if k == 4 { b = b + 1; }
    }`);
  both(d);
  assert.equal(loops(d).length, 0);
  assert.equal(count(d, 'if'), 6, 'the test of k is decided in each step');
});

test('a loop ends where a condition that holds makes the steps left do nothing', () => {
  const d = maker('quiet', '', `
    var done: u1 = 0;
    for k: u7 in 0..60 {
      if done == 0 && left != 0 {
        left = left - 1;
        a = a + 3;
        if a[2:0] == pad[2:0] { done = 1; }
      }
    }
    n = n + 1;`);
  both(d);
  const [loop] = loops(d);
  assert.ok(loop.until, 'the loop ends when done is 1 or left is 0');
});

test('a loop whose later steps still write what is read after them does not end early', () => {
  const d = maker('carried', '', `
    var last: u8 = 0;
    for k: u7 in 0..60 {
      if left != 0 { left = left - 1; a = a + 3; }
      last = zext(k, 8);
    }
    b = b + last;
    for k: u7 in 0..60 {
      if n[0] == 0 { n = n + 1; }
      if k == 50 { n = n + 2; }
    }`);
  both(d);
  assert.deepEqual(loops(d).map((s) => s.until), [undefined, undefined]);
});

test('a condition on a local that the steps left would change, and an earlier loop\'s run left, does not end a loop', () => {
  const d = maker('again', '', `
    var seen: u8 = 0;
    for j: u6 in 0..20 {
      var stop: u1 = 0;
      for k: u6 in 0..20 {
        if stop == 0 {
          b = b + seen;
          if k[3:0] == pad { stop = 1; }
        }
        seen = zext(j, 8);
      }
    }`);
  both(d);
  assert.ok(loops(d).every((s) => s.until === undefined));
});

test('a routine called with constants gets a copy for them', () => {
  const d = maker('copies', `
  fn pick(which: u2, x: u8) -> u8 {
    match which { 0 => { return x + 1; } 1 => { return x ^ m[0]; } 2 => { return x - n; } _ => { return 17; } }
  }
  proc put(to: u1, v: u8) { if to == 0 { a = v; m[3] = v; } else { b = v; m[4] = v + 1; } }`, `
    put(0, pick(0, a));
    put(1, pick(2, b));
    put(pad[0], pick(3, a));`);
  both(d);
  const o = optimize(d);
  const n = d.procs.length;
  assert.ok(o.procs.slice(n, n + 2).every((r) => r.body.length === 2), 'the copies of put for 0 and for 1');
  assert.ok(o.procs.slice(n, n + 2).every((r) => r.body.every((s) => s.k !== 'if')));
});

test('a signal that a settle leaves as it is has the value that its registers, memories and inputs give it', () => {
  const text = `
component left_alone {
  in pad: u4;
  reg a: u8;
  reg b: u8;
  reg n: u8;
  reg left: u6;
  mem m: u8[6];
  wire slow: u8;
  wire held: u8;
  wire cell: u8;
  wire part: u8;
  comb {
    slow = (b * 3 + 5) ^ (b >> 2);
    held = zext(pad, 8) * 7 + (zext(pad, 8) ^ 0x55);
    cell = m[2] + m[left[2:0]] * 3 + (slow ^ held);
    part = left[0] == 1 ? cell + a : a - cell;
  }
  tick {
    a = a + 1;
    n = n + slow + held + cell + part;
    if a[1:0] == 0 { b = b + slow; }
    if a[2:0] == 5 { m[pad[2:0]] = a; return; }
    if a[3:0] == 6 { left = left + 1; }
  }
}
`;
  same(inline(text, 'left_alone'), wasm, 60);
});
