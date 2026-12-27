// Checks of the description language: what elaboration rejects, and what the reference interpreter computes.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate, DescriptionError, Machine } from '../src/index.ts';
import { inline } from './load.ts';

// Evaluates `expr` of width `width` (with the given extra declarations) in a tick and returns the result.
function evaluate(expr: string, width: number, decls = ''): bigint {
  const d = inline(`${decls}\ncomponent t { reg r: u${width}; tick { r = ${expr}; } }`, 't');
  const m = new Machine(d);
  m.step();
  return m.reg('r');
}

function rejects(text: string, message: RegExp, root = 't'): void {
  assert.throws(() => inline(text, root), (e: unknown) => e instanceof DescriptionError && message.test(e.message));
}

test('arithmetic wraps at the stated width', () => {
  assert.equal(evaluate('8\'d250 + 10', 8), 4n);
  assert.equal(evaluate('8\'d3 - 5', 8), 254n);
  assert.equal(evaluate('8\'d16 * 17', 8), 16n);
  assert.equal(evaluate('-8\'d1', 8), 255n);
  assert.equal(evaluate('~8\'h0F', 8), 0xf0n);
  assert.equal(evaluate('64\'hFFFF_FFFF_FFFF_FFFF + 1', 64), 0n);
  assert.equal(evaluate('100\'d1 << 99', 100), 1n << 99n);
});

test('division by zero and shifts past the width are defined', () => {
  assert.equal(evaluate('8\'d7 / 2', 8), 3n);
  assert.equal(evaluate('8\'d7 % 2', 8), 1n);
  assert.equal(evaluate('8\'d7 / 0', 8), 255n);
  assert.equal(evaluate('8\'d7 % 0', 8), 7n);
  assert.equal(evaluate('8\'h81 << 1', 8), 0x02n);
  assert.equal(evaluate('8\'h81 << 8', 8), 0n);
  assert.equal(evaluate('8\'h81 >> 9', 8), 0n);
  assert.equal(evaluate('sar(8\'h81, 1)', 8), 0xc0n);
  assert.equal(evaluate('sar(8\'h81, 200)', 8), 0xffn);
  assert.equal(evaluate('sar(8\'h41, 200)', 8), 0n);
});

test('comparisons, signed comparisons, and logic give u1', () => {
  assert.equal(evaluate('8\'d200 > 100', 1), 1n);
  assert.equal(evaluate('sgt(8\'d200, 100)', 1), 0n);
  assert.equal(evaluate('slt(8\'hFF, 0)', 1), 1n);
  assert.equal(evaluate('sle(8\'h80, 8\'h7F)', 1), 1n);
  assert.equal(evaluate('8\'d1 == 1 && !(8\'d2 == 3)', 1), 1n);
  assert.equal(evaluate('1\'b0 || 1\'b1', 1), 1n);
});

test('slices, concatenation, extension, and tables', () => {
  assert.equal(evaluate('16\'hABCD[11:4]', 8), 0xbcn);
  assert.equal(evaluate('16\'hABCD[15]', 1), 1n);
  assert.equal(evaluate('cat(4\'hA, 8\'hBC, 4\'hD)', 16), 0xabcdn);
  assert.equal(evaluate('zext(8\'h80, 16)', 16), 0x0080n);
  assert.equal(evaluate('sext(8\'h80, 16)', 16), 0xff80n);
  assert.equal(evaluate('sext(8\'h7F, 16)', 16), 0x007fn);
  assert.equal(evaluate('T[2] + T[7]', 8, 'const T: u8[3] = [10, 20, 30];'), 30n); // past the end reads 0
  assert.equal(evaluate('N * 2', 8, 'const N: u8 = 21;'), 42n);
});

test('statements: blocking assignment, slices, match, loops, procedures, functions', () => {
  const d = inline(`
    component t {
      reg a: u8 = 1;
      reg b: u8;
      reg w: u16 = 0x1234;
      reg kind: u8;
      reg ones: u4;
      mem m: u8[4];
      proc store(i: u3, v: u8) { m[i] = v; }
      tick {
        a = a + 1;
        b = a;           // sees the new a
        w[7:0] = 0xCD;
        w[15] = 1;
        match b {
          0b0000_00?0 => { kind = 1; }
          0x02 | 0x03 => { kind = 2; }   // not reached for 2: the first matching arm runs
          _ => { kind = 3; }
        }
        store(1, 0xAA);
        store(5, 0xBB);  // past the end: no effect
        ones = popcount(0xB5);
      }
      fn popcount(v: u8) -> u4 {
        var n: u4 = 0;
        var x: u8 = v;
        for i: u4 in 0..8 { n = n + zext(x[0], 4); x = x >> 1; }
        return n;
      }
    }`, 't');
  const m = new Machine(d);
  m.step();
  assert.equal(m.reg('a'), 2n);
  assert.equal(m.reg('b'), 2n);
  assert.equal(m.reg('w'), 0x92cdn);
  assert.equal(m.reg('kind'), 1n);
  assert.deepEqual(m.mems[0], [0n, 0xaan, 0n, 0n]);
  assert.equal(m.reg('ones'), 5n);
});

test('match patterns may name constants of the matched width', () => {
  const decls = 'const ONE: u4 = 1; const TWO: u4 = 2; const WIDE: u8 = 2;';
  assert.equal(evaluate('f(2)', 4, `${decls} fn f(x: u4) -> u4 { match x { ONE => { return 10; } TWO => { return 11; } _ => { return 12; } } }`), 11n);
  assert.throws(() => evaluate('f(2)', 4, `${decls} fn f(x: u4) -> u4 { match x { WIDE => { return 1; } _ => { return 0; } } }`), /pattern is u8/);
});

test('constants declared in a component are visible only in that component', () => {
  const d = inline(`
    const G: u8 = 1;
    component a { const K: u8 = 10; out o: u8; comb { o = K + G; } }
    component b { const K: u8 = 20; const T: u8[2] = [K, K + 1]; out o: u8; comb { o = T[1]; } }
    component t { out x: u8; inst ia: a; inst ib: b; comb { x = ia.o + ib.o; } }`, 't');
  const m = new Machine(d);
  m.settle();
  assert.equal(m.signal('x'), 32n);
  rejects('component t { reg r: u8; tick { r = K; } } component c { const K: u8 = 1; }', /unknown name "K"/);
  rejects('const K: u8 = 1; component t { const K: u8 = 2; }', /"K" is already declared/);
});

test('component parameters are constants of each instance', () => {
  const d = inline(`
    component counter(STEP: u8 = 1, SIZE: u8 = 4) {
      const T: u8[2] = [STEP, STEP * 2];
      out q: u8;
      reg n: u8 = STEP;
      mem m: u8[SIZE];
      comb { q = n; }
      tick {
        match STEP { 1 => { n = n + T[0]; } _ => { n = n + T[1]; } }
        m[0] = SIZE;
      }
    }
    component t {
      const BIG: u8 = 3;
      out a: u8; out b: u8; out c: u8;
      inst x: counter;
      inst y: counter(STEP = BIG, SIZE = 2);
      inst z: counter(SIZE = 2, STEP = 3);
      comb { a = x.q; b = y.q; c = z.q; }
    }`, 't');
  const m = new Machine(d);
  assert.deepEqual([m.reg('x.n'), m.reg('y.n')], [1n, 3n]);
  m.step();
  assert.deepEqual([m.reg('x.n'), m.reg('y.n'), m.reg('z.n')], [2n, 9n, 9n]);
  assert.deepEqual(d.mems.map((x) => [x.path, x.size]), [['x.m', 4], ['y.m', 2], ['z.m', 2]]);
  assert.deepEqual(m.mems.map((x) => x[0]), [4n, 2n, 2n]);
  // y and z have the same parameter values, so they share one copy of the table.
  assert.deepEqual(d.tables.map((x) => x.name), ['counter(STEP=1,SIZE=4).T', 'counter(STEP=3,SIZE=2).T']);

  rejects('component c(P: u1) { } component t { inst x: c(Q = 1); }', /has no parameter "Q"/);
  rejects('component c(P: u1) { } component t { inst x: c(P = 1, P = 0); }', /set twice/);
  rejects('component c(P: u1) { } component t { inst x: c; }', /has no default, so it must be set/);
  rejects('component t(P: u1) { }', /has no default, so it must be set/);
  rejects('component c(P: u1 = 0) { } component t { inst x: c(P = 2); }', /does not fit in u1/);
  rejects('component t(P: u1 = 0) { reg P: u1; }', /"P" is already declared/);
  rejects('component c { } component t { inst x: c(P = 1); }', /has no parameter "P"/);
});

test('a width may be a constant expression of the scope it is written in, such as a parameter', () => {
  const d = inline(`
    const G: u8 = 3;
    component reg_of(W: u6 = 8) {
      const HALF: u6 = W / 2;
      in d: u(W);
      out q: u(W);
      out top: u(HALF);
      reg r: u(W);
      mem m: u(W + G)[2];
      fn twice(x: u(W)) -> u(W + 1) { let y: u(W + 1) = zext(x, W + 1); return y + y; }
      comb { q = r; top = r[W - 1:HALF]; }
      tick { r = d; m[0] = zext(twice(d), W + G); }
    }
    component t {
      in a: u8; in b: u16;
      out p: u8; out q: u16;
      inst x: reg_of;
      inst y: reg_of(W = 16);
      comb { x.d = a; y.d = b; p = x.q; q = y.q; }
    }`, 't');
  assert.deepEqual(d.regs.map((r) => [r.path, r.width]), [['x.r', 8], ['y.r', 16]]);
  assert.deepEqual(d.mems.map((m) => [m.path, m.width]), [['x.m', 11], ['y.m', 19]]);
  assert.deepEqual(d.signals.filter((x) => x.path.endsWith('top')).map((x) => [x.path, x.width]), [['x.top', 4], ['y.top', 8]]);
  const m = new Machine(d);
  m.setInput('a', 0xc8n);
  m.setInput('b', 0xfedcn);
  m.step();
  assert.deepEqual([m.reg('x.r'), m.reg('y.r'), m.mems[0][0], m.mems[1][0]], [0xc8n, 0xfedcn, 0x190n, 0x1fdb8n]);
  rejects('component c(W: u4 = 0) { reg r: u(W); } component t { inst x: c; }', /a width is at least 1 bit/);
  rejects('component t { reg r: u(Q); }', /"Q" is not a constant/);
  rejects('component t(W: u(4) = 1) { }', /expected a type such as u8/);
});

test('a value of a table\'s list may be repeated a constant number of times', () => {
  const d = inline(`
    component c(N: u4 = 2) {
      const T: u8[N + 2] = [1, 0; N, 7];
      mem m: u8[N + 2] = T;
    }
    component t { inst a: c; inst b: c(N = 0); }`, 't');
  assert.deepEqual(d.tables.map((x) => [x.name, x.values]), [['c(N=2).T', [1n, 0n, 0n, 7n]], ['c(N=0).T', [1n, 7n]]]);
  rejects('component t { const T: u8[3] = [1; 2, 2; 2]; mem m: u8[3] = T; }', /declares 3 values but lists 4/);
});

test('"extend" gives a component more members, which it has after its own, wherever it is written', () => {
  const sources = (a: string, b: string) => [{ file: 'a.ugm', text: a }, { file: 'b.ugm', text: b }];
  const more = 'extend c { const BY: u8 = 3; reg twice: u8; fn doubled(v: u8) -> u8 { return v + v; } }';
  const whole = 'component c(FROM: u8 = 1) { reg n: u8 = FROM; tick { n = n + BY; twice = doubled(n); } }';
  for (const list of [sources(whole, more), sources(more, whole)]) {
    const d = elaborate(list, 'c');
    assert.deepEqual(d.regs.map((r) => r.path), ['n', 'twice']);
    const m = new Machine(d);
    m.step();
    assert.deepEqual([m.reg('n'), m.reg('twice')], [4n, 8n]);
  }
  rejects('extend gone { reg n: u8; }', /no component named "gone" to extend/);
  rejects('component c(S: u8 = 1) { reg n: u8; } component m = c(S = 5); extend m { reg k: u8; }', /"m" is a model/, 'c');
  rejects('component t { reg n: u8; } extend t { reg n: u8; }', /declared more than once|already/);
});

test('a model is a component with some of its parameters set, and its instances are instances of that component', () => {
  const d = inline(`
    component counter(STEP: u8 = 1, START: u8 = 0) { reg n: u8 = START; tick { n = n + STEP; } }
    component by_three = counter(STEP = 3);
    component t { inst a: by_three; inst b: counter; }`, 't');
  assert.deepEqual(d.instances.map((i) => [i.path, i.component]), [['', 't'], ['a', 'by_three'], ['b', 'counter']]);
  const m = new Machine(d);
  m.step();
  assert.deepEqual([m.reg('a.n'), m.reg('b.n')], [3n, 1n]);
  const root = new Machine(inline('component c(S: u8 = 1) { reg n: u8; tick { n = n + S; } } component m = c(S = 5);', 'm'));
  root.step();
  assert.equal(root.reg('n'), 5n);
  // The parameters that the model leaves are its instances' and its roots' to set, each value read where it is written.
  const text = `
    component counter(STEP: u8 = 1, START: u8 = 0) { reg n: u8 = START; tick { n = n + STEP; } }
    const THREE: u8 = 3;
    component by_three = counter(STEP = THREE);
    component t(FROM: u8 = 7) { inst a: by_three(START = FROM); }`;
  assert.deepEqual(['t', 'by_three(START = 9)'].map((r) => inline(text, r).regs.map((x) => x.init)), [[7n], [9n]]);
  const from9 = new Machine(inline(text, 'by_three(START = 9)'));
  from9.step();
  assert.equal(from9.reg('n'), 12n);
  rejects('component c(S: u8 = 1) { } component m = c(S = 2); component t { inst x: m(S = 3); }', /"m" is a model whose declaration sets "S"/);
  rejects('component c(S: u8 = 1) { } component m = c(T = 2); component t { inst x: m; }', /has no parameter "T"/);
  rejects('component m = nothing; component t { inst x: m; }', /no component named "nothing"/);
  rejects('component c(S: u8 = 1) { } component m = c; component n = m; component t { inst x: n; }', /is itself a model/);
});

test('a root can be named with values for its parameters, which its host declarations may use', () => {
  const text = `component t(RATE: u24 = 100, START: u8 = 1) { reg n: u8 = START; tick { n = n + 1; } host clock main(ticks = RATE * 2); }`;
  assert.equal(new Machine(inline(text, 't')).reg('n'), 1n);
  const d = inline(text, 't(START = 0x20, RATE = 7)');
  assert.equal(d.root, 't(START = 0x20, RATE = 7)');
  assert.equal(new Machine(d).reg('n'), 0x20n);
  assert.deepEqual([d.host.clock!.num, d.host.clock!.den], [14n, 1n]);
  rejects(text, /has no parameter "SPEED"/, 't(SPEED = 1)');
  rejects(text, /does not fit in u8/, 't(START = 256)');
  rejects(text, /is not a parameter's value/, 't(START)');
});

test('a.b names constant b of component a when a is not an instance', () => {
  const d = inline(`
    component defs(K: u8 = 7) { const T: u8[2] = [K, 9]; const ONE: u4 = 1; }
    component t {
      reg r: u8;
      reg kind: u4;
      tick {
        r = defs.T[1] + defs.K;
        match kind { defs.ONE => { kind = 2; } _ => { kind = 1; } }
      }
    }`, 't');
  const m = new Machine(d);
  m.step();
  m.step();
  assert.deepEqual([m.reg('r'), m.reg('kind')], [16n, 2n]);
  rejects('component defs { } component t { reg r: u8; tick { r = defs.MISSING; } }', /component "defs" has no constant "MISSING"/);
  rejects('const G: u8 = 1; component defs { } component t { reg r: u8; tick { r = defs.G; } }', /component "defs" has no constant "G"/);
  rejects('component t { reg r: u8; tick { r = nothing.X; } }', /neither an instance nor a component/);
});

test('tick bodies see signals as settled before any tick runs, so their order does not matter', () => {
  const d = inline(`
    component cell {
      in from: u8;
      out q: u8;
      reg v: u8;
      comb { q = v; }
      tick { v = from; }
    }
    component t {
      inst a: cell;
      inst b: cell;
      comb { a.from = b.q; b.from = a.q; }
    }`, 't');
  const m = new Machine(d);
  m.setReg('a.v', 1n);
  m.setReg('b.v', 2n);
  m.step();
  assert.equal(m.reg('a.v'), 2n);
  assert.equal(m.reg('b.v'), 1n);
});

test('an instance with a clock ticks only in the ticks in which its clock is 1, and so do the instances inside it', () => {
  const d = inline(`
    component counter {
      out q: u8;
      reg n: u8;
      comb { q = n; }
      tick { if n == 200 { return; } n = n + 1; }
    }
    component pair {
      out q: u8;
      reg n: u8;
      inst inner: counter;
      comb { q = inner.q; }
      tick { n = n + 1; }
    }
    component t {
      reg phase: u2;
      wire even: u1;
      wire third: u1;
      inst every: counter;
      inst half: counter clock even;
      inst sixth: pair clock third;
      comb { even = phase[0] == 0; third = sixth.q == 0 || phase == 1; }
      tick { phase = phase == 2 ? 2'd0 : phase + 1; }
    }`, 't');
  const m = new Machine(d);
  for (let k = 0; k < 6; k++) m.step();
  assert.equal(m.reg('every.n'), 6n);
  assert.equal(m.reg('half.n'), 4n, 'the ticks of phases 0 and 2 (0, 1, 2, 0, 1, 2)');
  assert.equal(m.reg('sixth.n'), 3n, 'the first tick (its counter at 0), then the ticks of phase 1');
  assert.equal(m.reg('sixth.inner.n'), 3n, 'an instance inside a clocked instance ticks with it');
  m.settle();
  assert.equal(m.signal('sixth.q'), 3n, 'its signals settle in every tick');
  rejects('component c { reg n: u1; tick { n = 1; } } component t { reg w: u2; inst a: c clock w; }', /clock "w" is not a u1 signal/);
  rejects('component c { reg n: u1; tick { n = 1; } } component t { inst a: c clock nothing; }', /clock "nothing" is not a u1 signal/);
});

test('join drives each input of either instance that has the name of an output of the other', () => {
  const d = inline(`
    component source { in back: u8; out a: u8; out b: u4; out same: u1; reg n: u8; comb { a = n + 1; b = 5; same = 1; } tick { n = back; } }
    component sink { in a: u8; in b: u4; in c: u8; out back: u8; out same: u1; comb { back = a + zext(b, 8) + c; same = 0; } }
    component t { out o: u8; inst x: source; inst y: sink; join x, y; comb { y.c = 10; o = y.back; } }`, 't');
  const m = new Machine(d);
  m.settle();
  assert.equal(m.signal('o'), 16n);
  m.step();
  m.settle();
  assert.equal(m.signal('o'), 32n, 'the source took what the sink gave back');
  const parts = 'component source { out a: u8; comb { a = 1; } } component sink { in a: u8; in b: u8; } component wide { in a: u9; } component other { in q: u8; }';
  rejects(`${parts} component t { inst x: source; join x, y; }`, /"y" is not an instance of this component/);
  rejects(`${parts} component t { reg r: u8; inst x: source; join x, r; }`, /"r" is not an instance of this component/);
  rejects(`${parts} component t { inst x: source; join x, x; }`, /an instance is not joined to itself/);
  rejects(`${parts} component t { inst x: source; inst y: wide; join x, y; }`, /"y.a" is u9 but "x.a" is u8/);
  rejects(`${parts} component t { inst x: source; inst y: other; join x, y; comb { y.q = 0; } }`, /no input of "x" or "y" has the name of an output of the other/);
  rejects(`${parts} component t { inst x: source; inst y: sink; join x, y; comb { y.a = 0; y.b = 0; } }`, /y.a is already driven/);
  rejects(`${parts} component t { inst x: source; inst y: sink; join x, y; }`, /y\.b/);
});

test('a component gives its memories and registers to its instances, which then hold them in place of their own', () => {
  const d = inline(`
    component writer {
      in v: u8;
      mem m: u8[4];
      reg seen: u8;
      reg count: u8 = 99;
      tick { seen = m[0]; m[1] = v; count = count + 1; }
    }
    component t {
      in v: u8;
      mem shared: u8[4];
      reg n: u8 = 5;
      mem cells: u8[2];
      inst a: writer(m = shared, count = n);
      inst b: writer(m = shared, count = cells[1]);
      comb { a.v = v; b.v = v + 1; }
      tick { shared[0] = shared[0] + 1; }
    }`, 't');
  assert.deepEqual(d.mems.map((m) => m.path), ['shared', 'cells'], 'a memory given has no slot of its own');
  assert.deepEqual(d.regs.map((r) => r.path), ['n', 'a.seen', 'b.seen']);
  const m = new Machine(d);
  m.setInput('v', 10n);
  m.step();
  // The tick bodies run in order: t's, then a's, then b's; each reads what the ones before it wrote.
  assert.equal(m.reg('a.seen'), 1n);
  assert.equal(m.reg('b.seen'), 1n);
  assert.equal(m.memValue(m.memSlot('shared'), 1), 11n, 'b wrote element 1 after a');
  assert.equal(m.reg('n'), 6n, 'a register given keeps its own power-on value');
  assert.equal(m.memValue(m.memSlot('cells'), 1), 1n, 'a register given as an element of a memory');
});

test('a memory is given element by element at the indices that an expression of its index gives', () => {
  const d = inline(`
    component view {
      in at: u4;
      in v: u8;
      out q: u8;
      mem m: u8[8];
      comb { q = m[at]; }
      tick { m[at] = v; }
    }
    component t {
      in at: u4;
      in v: u8;
      out q: u8;
      out r: u8;
      mem big: u8[16];
      inst odd: view(m[i] = big[cat(i, 1'b1)]);
      inst mirror: inner;
      comb { odd.at = at; odd.v = v; q = odd.q; r = mirror.q; mirror.at = at; }
    }
    component inner {
      in at: u4;
      out q: u8;
      mem low: u8[4];
      inst v: view(m[i] = low[i % 4]);
      comb { v.at = at; v.v = 0; q = v.q; }
    }`, 't');
  const m = new Machine(d);
  const big = m.memSlot('big');
  m.setInput('at', 3n);
  m.setInput('v', 42n);
  m.step();
  assert.equal(m.memValue(big, 7), 42n, 'element 3 of the view is element 7');
  m.settle();
  assert.equal(m.signal('q'), 42n);
  m.setInput('at', 9n);
  m.setInput('v', 7n);
  m.step();
  assert.deepEqual(Array.from({ length: 16 }, (_, i) => m.memValue(big, i)).filter((x) => x !== 0n), [42n], 'a write past the end of the view changes nothing');
  m.settle();
  assert.equal(m.signal('q'), 0n, 'a read past the end of the view gives 0');
  m.setInput('at', 6n);
  m.settle();
  assert.equal(m.signal('r'), 0n);
  assert.equal(m.memValue(m.memSlot('mirror.low'), 2), 0n);
  m.setMemValue(m.memSlot('mirror.low'), 2, 5n);
  m.settle();
  assert.equal(m.signal('r'), 5n, 'element 6 of a memory given element i % 4 of a memory of 4');
});

test('elements given in a row are reached by adding where the first one is, with no table of places', () => {
  const d = inline(`
    component view { in at: u3; in v: u8; out q: u8; mem m: u8[5]; comb { q = m[at]; } tick { m[at] = v; } }
    component t { in at: u3; in v: u8; out q: u8; mem big: u8[12]; inst x: view(m[i] = big[zext(i, 4) + 6]); comb { x.at = at; x.v = v; q = x.q; } }`, 't');
  assert.equal(d.tables.length, 0);
  const m = new Machine(d);
  const big = m.memSlot('big');
  for (let i = 0; i < 12; i++) m.setMemValue(big, i, BigInt(100 + i));
  for (let at = 0; at < 8; at++) {
    m.setInput('at', BigInt(at));
    m.setInput('v', BigInt(at));
    m.settle();
    assert.equal(m.signal('q'), at < 5 ? BigInt(106 + at) : 0n);
    m.step();
  }
  assert.deepEqual(Array.from({ length: 12 }, (_, i) => Number(m.memValue(big, i))), [100, 101, 102, 103, 104, 105, 0, 1, 2, 3, 4, 111]);
});

test('elaboration rejects state given that does not fit, or that is given wrongly', () => {
  const child = 'component c { mem m: u8[4]; reg r: u8; }';
  rejects(`${child} component t { mem big: u8[8]; inst x: c(m = big); }`, /holds 4 elements of u8; it is given state of another kind, width or size/);
  rejects(`${child} component t { mem w: u4[4]; inst x: c(m = w); }`, /holds 4 elements of u8/);
  rejects(`${child} component t { reg s: u4; inst x: c(r = s); }`, /register "r" is u8/);
  rejects(`${child} component t { mem big: u8[8]; inst x: c(m[i] = big[zext(i, 4) + 5]); }`, /element 3 of "m" would be element 8 of a memory of 8 elements/);
  rejects(`${child} component t { inst x: c(m = big); mem big: u8[4]; }`, /memory "m" is given a memory of this component/);
  rejects(`${child} component t { reg s: u8; inst x: c(r[i] = s[i]); }`, /"r" is a register of "c"/);
  rejects(`${child} component t { mem big: u8[8]; reg s: u8; inst x: c(m[i] = big[i + s]); }`, /unknown name "s"/);
  rejects(`${child} component t { mem big: u8[4]; inst x: c(r = big[4]); }`, /element 4 is not within a memory of 4 elements/);
  rejects(`${child} component t { mem big: u8[4]; inst x: c(m = big, m = big); }`, /"m" is given twice/);
  rejects(`${child} component t { reg s: u8; inst x: c(s[i] = s); }`, /"s" is not a memory of "c"/);
  rejects(`${child} component d = c(m[i] = q[i]);`, /a model sets parameters, not state/, 'd');
  rejects(`component c { mem m: u24[1]; } component t { mem s: u24[2]; out f: u1; inst x: c(m[i] = s[1]); comb { f = 0; } host video v(memory = x.m, width = 1, height = 1, frame = f); }`, /given to its instance element by element/);
});

test('combinational assignments are evaluated in dependency order, whatever their written order', () => {
  const d = inline(`
    component t {
      in x: u8;
      out y: u8;
      wire a: u8;
      wire b: u8;
      comb { y = b + 1; b = a * 2; a = x + 3; }
    }`, 't');
  const m = new Machine(d);
  m.setInput('x', 4n);
  m.settle();
  assert.equal(m.signal('y'), 15n);
});

test('a memory starts with the contents of the table it names, and otherwise with every element 0', () => {
  const d = inline('component t { const INIT: u8[3] = [7, 8, 9]; mem m: u8[3] = INIT; mem z: u8[2]; reg r: u8; reg s: u8; tick { r = m[0] + m[2]; s = z[1]; m[0] = 1; } }', 't');
  const m = new Machine(d);
  assert.deepEqual([0, 1, 2].map((i) => m.memValue(0, i)), [7n, 8n, 9n]);
  m.step();
  assert.equal(m.reg('r'), 16n);
  assert.equal(m.reg('s'), 0n);
  assert.equal(m.memValue(0, 0), 1n);
  assert.equal(new Machine(d).memValue(0, 0), 7n); // the table itself is unchanged
  rejects('component t { const N: u8 = 1; mem m: u8[1] = N; }', /"N" is not a table/);
  rejects('component t { const T: u8[2] = [1, 2]; mem m: u8[3] = T; }', /holds 2 values of u8; the memory holds 3 of u8/);
  rejects('component t { const T: u4[2] = [1, 2]; mem m: u8[2] = T; }', /holds 2 values of u4; the memory holds 2 of u8/);
});

test('elaboration rejects descriptions whose meaning is not fully determined', () => {
  rejects('component t { reg r: u8; tick { r = 300; } }', /does not fit in u8/);
  rejects('component t { reg r: u8; reg s: u4; tick { r = s; } }', /expected a u8 value, found u4/);
  rejects('component t { reg r: u8; tick { let x = 5; r = x; } }', /width of this value is not known/);
  rejects('component t { out o: u8; wire a: u8; wire b: u8; comb { a = b; b = a; o = a; } }', /combinational loop/);
  rejects('component t { out o: u8; comb { o = 1; o = 2; } }', /already driven/);
  rejects('component t { out o: u8; }', /"o" is not driven/);
  rejects('component c { in i: u1; } component t { inst x: c; }', /input "x.i" is not driven/);
  rejects('component t { out o: u8; reg r: u8; comb { o = 1; } tick { o = r; } }', /signals are assigned only in comb/);
  rejects('component t { reg r: u8; fn f() -> u8 { r = 1; return r; } tick { r = f(); } }', /state is written only in tick/);
  rejects('component t { reg r: u8; fn f(x: u8) -> u8 { return f(x); } tick { r = f(1); } }', /recursion is not allowed/);
  rejects('component t { reg r: u8; fn f(x: u8) -> u8 { if x == 0 { return 1; } } tick { r = f(1); } }', /without "return"/);
  rejects('component t { reg r: u2; tick { match r { 0b1?1 => { } } } }', /pattern has 3 bits/);
  rejects('component t { reg r: u2; tick { r = 0b1?; } }', /only allowed in match patterns/);
  rejects('component t { reg r: u8; tick { let r: u8 = 1; } }', /already declared/);
  rejects('component t { reg r: u8; tick { r = 1 < 2 < 3; } }', /cannot be chained/);
  rejects('component c { out o: u1; comb { o = 0; } host clock k(ticks = 1); } component t { inst x: c; }', /only in the root/);
  rejects('component t { mem m: u8[4]; out f: u1; comb { f = 0; } host video v(memory = m, width = 2, height = 2, frame = f); }', /video memory holds u24/);
  rejects('component t { inst x: t; }', /contains itself/);
});

test('a host pad names the directions and buttons that set the bits of an input, and is rejected when it is ambiguous', () => {
  const pad = (decl: string) => `component t { in b: u4; out o: u4; comb { o = b; } ${decl} }`;
  const d = inline(pad('host pad p(input = b, left = 0, right = 1, buttons = [3, 2], labels = ["Jump", "A b"]);'), 't');
  assert.deepEqual(d.host.pads, [{ name: 'p', input: d.signals.findIndex((s) => s.path === 'b'), directions: { up: null, down: null, left: 0, right: 1 }, buttons: [{ bit: 3, label: 'Jump' }, { bit: 2, label: 'A b' }], sticks: [] }]);
  rejects(pad('host pad p(input = b, left = 4);'), /bit 4 is not a bit of the input, which has 4 bits/);
  rejects(pad('host pad p(input = b, left = 0, buttons = [0], labels = ["X"]);'), /bit 0 of the input is already a control of a pad/);
  rejects(pad('host pad p(input = b, left = 0); host pad q(input = b, buttons = [0], labels = ["X"]);'), /already a control of a pad/);
  rejects(pad('host pad p(input = b, buttons = [0, 1], labels = ["X"]);'), /gives 1 labels for 2 buttons/);
  rejects(pad('host pad p(input = b, buttons = [0], labels = [7]);'), /a label is a text/);
  rejects(pad('host pad p(input = b, buttons = ["X"], labels = ["X"]);'), /lists values, not text/);
  rejects(pad('host pad p(input = b);'), /a direction pad, buttons or sticks/);
  rejects(pad('host pad p(input = o, left = 0);'), /an "in" port of the root/);
  rejects(pad('host pad p(input = b, left = 0, middle = 1);'), /does not take "middle"/);
  const sticks = (decl: string) => `component t { in b: u1; in x: u8; in y: u8; in z: u1; out o: u8; comb { o = x + y; } ${decl} }`;
  const at = (name: string) => inline(sticks('host pad p(input = b, sticks = [x, y]);'), 't').signals.findIndex((s) => s.path === name);
  assert.deepEqual(inline(sticks('host pad p(input = b, sticks = [x, y]);'), 't').host.pads[0].sticks, [{ x: at('x'), y: at('y') }]);
  rejects(sticks('host pad p(input = b, sticks = [x]);'), /two ports for each stick/);
  rejects(sticks('host pad p(input = b, sticks = [x, x]);'), /set by that stick alone/);
  rejects(sticks('host pad p(input = b, sticks = [x, y]); host pad q(input = z, sticks = [y, x]);'), /set by that stick alone/);
  rejects(sticks('host pad p(input = b, sticks = [x, z]);'), /of 2 to 32 bits/);
  rejects(sticks('host pad p(input = b, sticks = [x, o]);'), /"in" ports of the root/);
});

test('a host video gives the shape of its pixels, in lowest terms, square when it gives none; a wrong shape is rejected', () => {
  const t = (args: string) => `component t { out f: u1; mem fb: u24[4]; comb { f = 1; } host video v(memory = fb, width = 2, height = 2, frame = f${args}); }`;
  assert.deepEqual(inline(t(''), 't').host.video[0].pixelShape, { across: 1, down: 1 });
  assert.deepEqual(inline(t(', pixel_shape = [5, 12]'), 't').host.video[0].pixelShape, { across: 5, down: 12 });
  assert.deepEqual(inline(t(', pixel_shape = [10, 24]'), 't').host.video[0].pixelShape, { across: 5, down: 12 });
  rejects(t(', pixel_shape = 5'), /"pixel_shape" is a list/);
  rejects(t(', pixel_shape = [5]'), /"pixel_shape" is \[across, down\]/);
  rejects(t(', pixel_shape = [5, 12, 1]'), /"pixel_shape" is \[across, down\]/);
  rejects(t(', pixel_shape = [0, 12]'), /"pixel_shape" is \[across, down\]/);
  // A shape that changes: two signals, read in each frame.
  const v = (args: string) => `component t { out f: u1; out a: u8; out d: u40; mem fb: u24[4]; comb { f = 1; a = 2; d = 4; } host video v(memory = fb, width = 2, height = 2, frame = f${args}); }`;
  const d = inline(v(', pixel_shape = [a, a]'), 't');
  const a = d.signals.findIndex((x) => x.path === 'a');
  assert.deepEqual(d.host.video[0].pixelShape, { acrossSignal: a, downSignal: a });
  rejects(v(', pixel_shape = [a, 3]'), /expected a signal/);
  rejects(v(', pixel_shape = [a, d]'), /at most 32 bits wide/);
});

test('a host pointer, a host time, a shown size and optional media are declared for the host, and rejected when they are wrong', () => {
  const t = (decl: string) => `component t { in x: u8; in y: u8; in b: u3; in now: u40; out f: u1; out o: u8; mem fb: u24[4]; mem m: u8[4]; comb { f = 1; o = x; } host video v(memory = fb, width = 2, height = 2, frame = f); ${decl} }`;
  const d = inline(t('host pointer p(video = v, x = x, y = y, buttons = b); host time c(input = now); host media m(memory = m, optional = 1);'), 't');
  const at = (path: string) => d.signals.findIndex((s) => s.path === path);
  assert.deepEqual(d.host.pointers, [{ name: 'p', video: 0, x: at('x'), y: at('y'), motionX: null, motionY: null, buttons: at('b'), wheelX: null, wheelY: null }]);
  assert.deepEqual(d.host.time, [{ name: 'c', input: at('now') }]);
  assert.equal(d.host.media[0].optional, true);
  assert.equal(inline(t('host media m(memory = m);'), 't').host.media[0].optional, false);
  rejects(t('host pointer p(video = w, x = x, y = y);'), /names a host video declared before the pointer/);
  rejects(t('host pointer p(video = v, x = o, y = y);'), /"x" is an "in" port of the root/);
  rejects(t('host pointer p(video = v, x = x);'), /takes "x" and "y" together/);
  rejects(t('host pointer p(video = v, motion_y = y);'), /takes "motion_x" and "motion_y" together/);
  rejects(t('host pointer p(video = v, buttons = b);'), /gives "x" and "y", "motion_x" and "motion_y", or both/);
  assert.deepEqual(inline(t('host pointer p(video = v, motion_x = x, motion_y = y, buttons = b);'), 't').host.pointers, [{ name: 'p', video: 0, x: null, y: null, motionX: at('x'), motionY: at('y'), buttons: at('b'), wheelX: null, wheelY: null }]);
  rejects(t('host time c(input = x);'), /at least 34 bits/);
  rejects(t('host media m(memory = m, optional = 2);'), /"optional" is 1/);
  rejects(t('host save m(memory = m, optional = 1);'), /does not take "optional"/);
  const taken = (args: string) => t(`reg n: u3 = 0; tick { n = n; } host media m(memory = m${args});`);
  assert.equal(inline(taken(', optional = 1, length = n, removable = 1'), 't').host.media[0].removable, true);
  assert.equal(inline(taken(', optional = 1, length = n'), 't').host.media[0].removable, false);
  rejects(taken(', optional = 1, length = n, removable = 2'), /"removable" is 1/);
  rejects(taken(', optional = 1, removable = 1'), /a removable medium is optional and has a "length"/);
  rejects(taken(', length = n, removable = 1'), /a removable medium is optional and has a "length"/);
  rejects(t('host save m(memory = m, removable = 1);'), /does not take "removable"/);
  const parted = (args: string, body = '') => t(`reg n: u20 = 0; in w: u20; in a: u1; tick { n = n; ${body} } host media m(memory = m${args});`);
  const { part } = inline(parted(', length = n, at = w, fetch = a'), 't').host.media[0];
  assert.equal(inline(parted(', length = n'), 't').host.media[0].part, null);
  assert.ok(part !== null && part.at !== part.fetch);
  rejects(parted(', length = n, at = w'), /both "at" and "fetch"/);
  rejects(parted(', at = w, fetch = a'), /has a "length", of the whole of it/);
  rejects(parted(', length = n, at = w, fetch = w'), /expected a u1 signal/);
  rejects(parted(', length = n, at = w, fetch = a', 'm[0] = 1;'), /no tick body writes the memory/);
  rejects(t('host save m(memory = m, at = x, fetch = f);'), /does not take "at"/);
  assert.equal(inline(parted(', length = n, at = w, fetch = a, most = 100 * 3'), 't').host.media[0].part!.most, 300);
  rejects(parted(', length = n, at = w, fetch = a, most = 1048576'), /"most" is from 1 to 1048575/);
  rejects(parted(', length = n, most = 5'), /does not take "most"/);
  const written = (args: string, width = 'u8') => t(`reg n: u20 = 0; reg e: u20 = 0; mem r: ${width}[12]; in w: u20; in a: u1; tick { n = n; e = e; }
    host media m(memory = m, length = n, at = w, fetch = a); host media bios(memory = r); host save s(memory = r${args});`);
  assert.equal(inline(written(', length = e, changes = m'), 't').host.save[0].changes, 'm');
  assert.equal(inline(written(', length = e'), 't').host.save[0].changes, null);
  rejects(written(', length = e, changes = bios'), /names a host media declared before the save, which the machine reads in parts/);
  rejects(written(', changes = m'), /has a "length", of the records in it/);
  rejects(written(', length = e, changes = m', 'u16'), /of elements as wide as its own, 8 bits/);
  rejects('component t { out f: u1; out w: u8; mem fb: u24[4]; comb { f = 1; w = 1; } host video v(memory = fb, width = 2, height = 2, frame = f, shown_width = w); }', /"shown_width" and "shown_height" together/);
});
