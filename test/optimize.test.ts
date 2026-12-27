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

test('a loop ends where its own local has come to the count that its steps ask it to be under', () => {
  const d = maker('counted', '', `
    for k: u7 in 0..60 {
      if k < zext(left, 7) { a = a + 3; b = b ^ a; }
    }
    n = n + 1;`);
  both(d);
  const [loop] = loops(d);
  assert.ok(loop.until, 'the loop ends when k is left');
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

test('a fn of a few bits of registers is looked up in a table of them, and one of many bits or of a memory is not', () => {
  const work = (x: string): string => `
    var v: u8 = 1;
    for k: u4 in 0..8 { if (${x} >> k)[0] == 1 { v = v * 3 + zext(k, 8); } else { v = v ^ 0x1D; } }
    return v;`;
  const d = maker('looked_up', `
  reg wide: u32;
  fn twice(x: u2) -> u8 { return cat(6'd0, x) + zext(n[3:2], 8) * 2; }
  fn few(x: u2) -> u8 { ${work("cat(a[7:5], n[2:0], x)")} }
  fn through(x: u2) -> u8 { ${work('(few(x) ^ twice(x))')} }
  fn many() -> u8 { ${work('(wide[31:24] ^ wide[23:16] ^ wide[7:0])')} }
  fn remembered(x: u2) -> u8 { ${work('(m[a[1:0]] ^ zext(x, 8))')} }`, `
    b = b + few(pad[1:0]) + through(pad[3:2]);
    n = n ^ many() ^ remembered(pad[1:0]);
    a = a + 7;
    wide = wide * 5 + zext(b, 32);`);
  both(d);
  const tabled = optimize(d).fns.filter((f) => f.tabled);
  assert.deepEqual(tabled.map((f) => [f.name, f.params.reduce((x, y) => x + y, 0)]).sort(), [['few', 8], ['through', 9]]);
});

test('a chain of ifs on the same few bits is one match, each value taking the first condition that it meets', () => {
  const chain = (on: string): string => `
    if ${on} == 1 { b = b + 1; }
    else if ${on} >= 2 && ${on} < 5 { b = b ^ n; }
    else if ${on} == 3 || ${on} == 9 || left[0] == 1 { n = n + 3; }
    else if ${on} < 12 { a = a + 5; }
    else if (${on} & 5) == 4 { m[1] = a; }
    else { n = n - 1; }`;
  const few = maker('chain', '', `${chain('a[3:0]')} a = a + 1;`);
  both(few);
  assert.deepEqual([count(few, 'match'), count(few, 'if')], [1, 0]);
  const wide = maker('no_chain', '  reg c: u16;', `${chain('c')} c = c + zext(pad, 16);`);
  both(wide);
  assert.deepEqual([count(wide, 'match'), count(wide, 'if')], [0, 5], 'c has more bits than a match is made on');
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
  wire wired: u8;
  fn closed(at: u8) -> u8 {
    var all: u8 = 0;
    for i: u4 in 0..8 {
      if (at >> i)[0] == 1 { all = all ^ (m[i[2:0]] + zext(i, 8)); }
    }
    return all;
  }
  comb {
    wired = closed(b);
    slow = (b * 3 + 5) ^ (b >> 2);
    held = zext(pad, 8) * 7 + (zext(pad, 8) ^ 0x55);
    cell = m[2] + m[left[2:0]] * 3 + (slow ^ held);
    part = left[0] == 1 ? cell + a : a - cell;
  }
  tick {
    a = a + 1;
    n = n + slow + held + cell + part + wired;
    if a[1:0] == 0 { b = b + slow; }
    if a[2:0] == 5 { m[pad[2:0]] = a; return; }
    if a[3:0] == 6 { left = left + 1; }
  }
}
`;
  same(inline(text, 'left_alone'), wasm, 60);
});
