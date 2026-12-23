// Checks of links (README point 3): how a mapping between two descriptions is stated and elaborated, and that the
// side-by-side checker finds the first divergence and reports it with a state diff.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { DescriptionError, elaborateLink, interpreter, LinkChecker, Machine, type Source, type Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { sources } from './load.ts';

// The lower machine counts one per tick and marks every second tick; the higher one counts one per tick.
const counters = (higherStep: string) => `
  component low {
    out even: u1;
    reg n: u8;
    mem trace: u8[4];
    comb { even = n[0] == 0; }
    tick { n = n + 1; trace[n[1:0]] = n; }
  }
  component high {
    out ready: u1;
    reg half: u7;
    reg marks: u8;
    mem trace: u8[4];
    comb { ready = 1; }
    tick { half = half + (${higherStep}); }
  }
  link counting {
    lower low;
    higher high;
    at lower even;
    at higher ready;
    half = n[7:1];
  }`;

const link = (text: string, name = 'counting') => elaborateLink([{ file: 'inline.ugm', text }], name);

test('a link maps the lower state to the higher state at corresponding ticks', () => {
  const l = link(counters('1'));
  const run = new LinkChecker(l, new Machine(l.lower), new Machine(l.higher)).run(100, 4);
  assert.deepEqual(run, { points: 100, lowerTicks: 199, higherTicks: 100, ended: 'points', divergence: null });
});

test('a run with a limit of lower ticks ends at the last corresponding tick within it', () => {
  const l = link(counters('1'));
  // Corresponding ticks are the lower's ticks 0, 2, 4, ...: 25 of them within 50 ticks, 26 within 51.
  const within = (limit: number) => new LinkChecker(l, new Machine(l.lower), new Machine(l.higher)).run(100, 4, undefined, limit);
  assert.deepEqual(within(50), { points: 25, lowerTicks: 50, higherTicks: 26, ended: 'limit', divergence: null }); // the higher machine ran to its next one
  assert.deepEqual(within(51), { points: 26, lowerTicks: 51, higherTicks: 26, ended: 'limit', divergence: null });
  assert.deepEqual(within(1000), { points: 100, lowerTicks: 199, higherTicks: 100, ended: 'points', divergence: null });
});

test('the checker reports the first divergence with the differing elements', () => {
  const l = link(counters('half[3] == 1 ? 2 : 1'));
  const run = new LinkChecker(l, new Machine(l.lower), new Machine(l.higher)).run(100, 4);
  assert.equal(run.ended, 'diverged');
  assert.equal(run.points, 9); // half 0..8 agree; at the tenth corresponding tick the higher count is 10, not 9
  assert.deepEqual(run.divergence?.differences, [{ path: 'half', index: null, higher: 10n, mapped: 9n }]);
});

test('the checker reports a machine that stops reaching corresponding ticks', () => {
  const text = counters('1').replace('comb { even = n[0] == 0; }', 'comb { even = n < 20 && n[0] == 0; }');
  const l = link(text);
  const run = new LinkChecker(l, new Machine(l.lower), new Machine(l.higher)).run(100, 4);
  assert.equal(run.ended, 'diverged');
  assert.equal(run.points, 10);
  assert.match(run.divergence!.reason, /lower machine reached no corresponding tick within 4 ticks/);
});

test('memories are compared element by element, including elements written between corresponding ticks', () => {
  const text = counters('1')
    .replace('tick { half = half + (1); }', 'tick { trace[cat(half[0] ^ 1, 1\'b0)] = cat(half, 1\'b0) + 2; half = half + 1; }')
    .replace('half = n[7:1];', 'half = n[7:1];\n    trace = trace;');
  const l = link(text);
  const run = new LinkChecker(l, new Machine(l.lower), new Machine(l.higher)).run(50, 4);
  // Between corresponding ticks the lower machine also writes trace[1] and trace[3], which the higher one never
  // writes; the even elements agree.
  assert.equal(run.ended, 'diverged');
  assert.equal(run.points, 1);
  assert.deepEqual(run.divergence?.differences.map((d) => d.index), [1]);
});

test('elaboration rejects links whose meaning is not determined', () => {
  const bad = (edit: (t: string) => string, message: RegExp) =>
    assert.throws(() => link(edit(counters('1'))), (e: unknown) => e instanceof DescriptionError && message.test(e.message));
  bad((t) => t.replace('half = n[7:1];', 'half = n;'), /expected a u7 value, found u8/);
  bad((t) => t.replace('half = n[7:1];', 'half = n[7:1];\n    half = 0;'), /mapped twice/);
  bad((t) => t.replace('half = n[7:1];', 'missing = n;'), /no register or memory "missing"/);
  bad((t) => t.replace('half = n[7:1];', 'trace = n;'), /mapped from a memory of the lower Design/);
  bad((t) => t.replace('at lower even;', 'at lower n;'), /not a u1 signal/);
  bad((t) => t.replace('half = n[7:1];', 'half = f(n);').replace('link counting', 'fn f(x: u8) -> u7 { return x[7:1]; }\n  link counting'), /do not call functions/);
});

test('a link\'s roots may give their components\' parameters values, so that both levels may be one component', () => {
  const l = link(`
    component steps(BY: u8 = 1) { reg n: u8; out always: u1; comb { always = 1; } tick { n = n + BY; } }
    link same { lower steps(BY = 3); higher steps(BY = 0x3); at lower always; n = n; }
    link other { lower steps; higher steps(BY = 2); at lower always; n = n; }`, 'same');
  assert.deepEqual([l.lower.root, l.higher.root], ['steps(BY = 3)', 'steps(BY = 3)']);
  assert.equal(new LinkChecker(l, new Machine(l.lower), new Machine(l.higher)).run(20, 1).ended, 'points');
  assert.throws(() => link('component steps(BY: u8 = 1) { } link bad { lower steps(BY = 1 + 1); higher steps; at lower always; }', 'bad'), /a number/);
});

// The planted fault is found the same way whichever tier runs either level.
const tiers: [string, Tier][] = [['the reference interpreter', interpreter], ['the compiled tier', compiled]];
for (const [lowerName, lowerTier] of tiers) {
  for (const [higherName, higherTier] of tiers) {
    test(`the 6502 link finds a fault planted in the instruction-level description (lower on ${lowerName}, higher on ${higherName})`, () => {
      // INX that does not wrap at 0xFF: a fault of the kind the link exists to catch.
      const planted: Source[] = sources('machines/mos6502').map((s) =>
        s.file.endsWith('isa.ugm') ? { ...s, text: s.text.replace('mos6502.INX => { x = x + 1; nz(x); }', 'mos6502.INX => { x = x == 0xFF ? 0xFF : x + 1; nz(x); }') } : s,
      );
      const l = elaborateLink(planted, 'mos6502_instructions');
      const lower = lowerTier(l.lower);
      const higher = higherTier(l.higher);
      const program = [0xa2, 0xfd, 0xe8, 0xe8, 0xe8, 0xe8]; // LDX #$FD; INX; INX; INX; INX
      program.forEach((b, i) => {
        lower.setMemValue(lower.memSlot('ram.m'), 0x200 + i, BigInt(b));
        higher.setMemValue(higher.memSlot('m'), 0x200 + i, BigInt(b));
      });
      lower.setReg('cpu.pc', 0x200n);
      lower.setReg('cpu.ab', 0x200n);
      higher.setReg('pc', 0x200n);
      const run = new LinkChecker(l, lower, higher).run(10, 16);
      assert.equal(run.points, 4); // the boundaries before LDX and the first three INX agree
      assert.deepEqual(run.divergence?.differences.map((d) => [d.path, d.higher, d.mapped]), [['x', 0xffn, 0n], ['p', 0x80n, 0x02n]]);
    });
  }
}

test('a link holds on the compiled tier as on the reference interpreter', () => {
  const l = elaborateLink(sources('machines/mos6502'), 'mos6502_instructions');
  const runs = tiers.map(([, tier]) => {
    const lower = tier(l.lower);
    const higher = tier(l.higher);
    let x = 0x1234567;
    const next = (): number => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
    for (let i = 0; i < 65536; i++) {
      const b = BigInt(next() & 0xff);
      lower.setMemValue(lower.memSlot('ram.m'), i, b);
      higher.setMemValue(higher.memSlot('m'), i, b);
    }
    return new LinkChecker(l, lower, higher).run(300, 16);
  });
  assert.equal(runs[0].divergence, null);
  assert.deepEqual(runs[1], runs[0]);
});

// A map whose path names an instance maps every register and memory below it from the same paths below a lower
// instance.
const wrapped = (maps: string) => `
  component part { reg n: u8; reg k: u4; mem m: u8[2]; tick { n = n + 1; m[n[0]] = n; } }
  component low { inst inner: part; reg extra: u8; }
  component high { inst p: part; }
  link whole { lower low; higher high; at lower always; ${maps} }`;

test('a map of an instance maps every register and memory below it', () => {
  const text = (maps: string) => wrapped(maps).replace('component low {', 'component low { out always: u1; comb { always = 1; }');
  const l = elaborateLink([{ file: 'inline.ugm', text: text('p = inner;') }], 'whole');
  assert.deepEqual(l.maps.map((m) => [m.k, m.path]), [['reg', 'p.n'], ['reg', 'p.k'], ['mem', 'p.m']]);
  const run = new LinkChecker(l, new Machine(l.lower), new Machine(l.higher)).run(20, 1);
  assert.equal(run.ended, 'points');
  const bad = (maps: string, message: RegExp) =>
    assert.throws(() => elaborateLink([{ file: 'inline.ugm', text: text(maps) }], 'whole'), (e: unknown) => e instanceof DescriptionError && message.test(e.message));
  bad('p = inner; p.n = inner.n;', /"p.n" is mapped twice/);
  bad('p.k = inner.k; p = inner;', /"p.k" is mapped twice/);
  bad('p = extra;', /has no register "extra.n"/);
  bad('p = 1;', /an instance is mapped from an instance of the lower Design/);
});

// A corresponding tick may carry a condition over the state and signals of its Design; a higher memory may be mapped
// from a range of a lower one; and a run may start from the higher state that the link maps from the lower one.
// The lower machine writes n to trace[4 + n % 4] and counts; the higher one writes four counts at once.
const windowed = (when: string, maps: string, higherStep = 'count + 3') => `
  component low {
    out even: u1;
    reg n: u8;
    mem trace: u8[8];
    comb { even = n[0] == 0; }
    tick { trace[cat(1'b1, n[1:0])] = n; n = n + 1; }
  }
  component high {
    out ready: u1;
    reg count: u8;
    mem window: u8[4];
    comb { ready = 1; }
    tick { window[0] = count; window[1] = count + 1; window[2] = count + 2; window[3] = ${higherStep}; count = count + 4; }
  }
  link windowed { lower low; higher high; at lower even when ${when}; ${maps} }`;

const windowLink = (higherStep?: string) =>
  elaborateLink([{ file: 'inline.ugm', text: windowed('n[1:0] == 0 && even == 1', 'count = n; window = trace[4 .. 8];', higherStep) }], 'windowed');

test('a corresponding tick holds its condition, and a memory maps from a range of a lower memory', () => {
  const l = windowLink();
  assert.deepEqual(l.maps.map((m) => (m.k === 'mem' ? [m.path, m.offset] : [m.path])), [['count'], ['window', 4]]);
  for (const [, tier] of tiers) {
    const checker = new LinkChecker(l, tier(l.lower), tier(l.higher));
    assert.equal(checker.adopt(8), true); // at n = 0, which is a corresponding tick
    // Corresponding ticks are those with n % 4 == 0, four lower ticks apart.
    assert.deepEqual(checker.run(6, 8), { points: 6, lowerTicks: 21, higherTicks: 6, ended: 'points', divergence: null });
  }
  const faulty = windowLink('count + 4');
  const run = new LinkChecker(faulty, new Machine(faulty.lower), new Machine(faulty.higher)).run(6, 8);
  assert.deepEqual(run.divergence?.differences, [{ path: 'window', index: 3, higher: 4n, mapped: 3n }]);
});

test('elaboration rejects conditions and ranges whose meaning is not determined, and adopt needs every element mapped', () => {
  const bad = (when: string, maps: string, message: RegExp) =>
    assert.throws(() => elaborateLink([{ file: 'inline.ugm', text: windowed(when, maps) }], 'windowed'), (e: unknown) => e instanceof DescriptionError && message.test(e.message));
  bad('n', 'count = n;', /expected a u1 value, found u8/);
  bad('even == 1', 'count = n; window = trace[4 .. 9];', /elements 4 \.\. 9 - 1 of a memory of 8 do not map a memory of 4/);
  bad('even == 1', 'count = n; window = trace[2 .. 5];', /do not map a memory of 4/);
  bad('even == 1', 'count = trace[0 .. 1];', /a register is mapped from an expression/);
  bad('even == 1', 'count = n; window = missing[0 .. 4];', /low has no memory "missing"/);
  const l = elaborateLink([{ file: 'inline.ugm', text: windowed('even == 1', 'count = n;') }], 'windowed');
  assert.throws(() => new LinkChecker(l, new Machine(l.lower), new Machine(l.higher)).adopt(8), /does not map window/);
});

// A higher memory may be mapped element by element from expressions over the lower state: here each of 16 flags is a
// bit of one of two bytes, and each of 4 nibbles is 4 bits of the two bytes together.
const packed = (bitOrder: string) => `
  component packer {
    out always: u1;
    reg n: u16;
    comb { always = 1; }
    mem cells: u8[2];
    tick { cells[0] = (n + 1)[15:8]; cells[1] = (n + 1)[7:0]; n = n + 1; }
  }
  component unpacked {
    reg m: u16;
    mem bits: u1[16];
    mem nib: u4[4];
    tick {
      for k: u5 in 0 .. 16 { bits[k[3:0]] = ((m + 1) >> k)[0:0]; }
      for j: u3 in 0 .. 4 { nib[j[1:0]] = ((m + 1) >> cat(j[1:0], 2'b00))[3:0]; }
      m = m + 1;
    }
  }
  link unpacking {
    lower packer;
    higher unpacked;
    at lower always;
    m = n;
    bits[i] = (cells[cat(1'b0, ~i[3:3])] >> ${bitOrder})[0:0];
    nib[j] = (cat(cells[0], cells[1]) >> cat(j, 2'b00))[3:0];
  }`;

test('a memory maps element by element from expressions over the lower state', () => {
  const l = elaborateLink([{ file: 'inline.ugm', text: packed('i[2:0]') }], 'unpacking');
  assert.deepEqual(l.maps.map((m) => [m.path, m.k]), [['m', 'reg'], ['bits', 'elem'], ['nib', 'elem']]);
  for (const [, tier] of tiers) {
    const lower = tier(l.lower);
    for (let t = 0; t < 1000; t++) lower.clock();
    const checker = new LinkChecker(l, lower, tier(l.higher));
    assert.equal(checker.adopt(0), true);
    assert.deepEqual(checker.run(300, 1), { points: 300, lowerTicks: 300, higherTicks: 300, ended: 'points', divergence: null });
  }
  // Bits taken in the other order differ where n's bits are not symmetric.
  const faulty = elaborateLink([{ file: 'inline.ugm', text: packed('(3\'d7 - i[2:0])') }], 'unpacking');
  const lower = new Machine(faulty.lower);
  lower.clock();
  const checker = new LinkChecker(faulty, lower, new Machine(faulty.higher));
  assert.equal(checker.adopt(0), true); // at n = 1, from which the higher machine takes bit 0 as bits[7]
  const run = checker.run(2, 1); // at n = 2, the higher machine sets bits[1]; the faulty map gives bits[6]
  assert.equal(run.divergence?.point, 1);
  assert.deepEqual(run.divergence?.differences.map((d) => [d.path, d.index]), [['bits', 1], ['bits', 6]]);
  assert.throws(() => elaborateLink([{ file: 'inline.ugm', text: packed('i[2:0]').replace('m = n;', 'm[i] = n;') }], 'unpacking'), /has no memory "m"/);
});

// A map may hold only at the corresponding ticks at which a condition over the lower state holds. The lower machine
// writes n to m[n % 4] one tick after it reaches an even n; the higher one writes it at once; the memories agree at
// the ticks at which no write is pending.
const lagging = (higherValue: string, condition: string) => `
  component lagging {
    out always: u1;
    reg n: u8;
    reg pend: u1;
    reg pv: u8;
    mem m: u8[4];
    comb { always = 1; }
    tick {
      if pend == 1 { m[pv[1:0]] = pv; pend = 0; }
      if n[0] == 0 { pend = 1; pv = n; }
      n = n + 1;
    }
  }
  component prompt {
    reg n: u8;
    mem m: u8[4];
    tick { if n[0] == 0 { m[n[1:0]] = ${higherValue}; } n = n + 1; }
  }
  link lag { lower lagging; higher prompt; at lower always; n = n; m = m${condition}; }`;

test('a map with a condition is compared only at the corresponding ticks at which its condition holds', () => {
  const lag = (higherValue: string, condition: string) => elaborateLink([{ file: 'inline.ugm', text: lagging(higherValue, condition) }], 'lag');
  for (const [, tier] of tiers) {
    const l = lag('n', ' when pend == 0');
    assert.deepEqual(new LinkChecker(l, tier(l.lower), tier(l.higher)).run(100, 1), { points: 100, lowerTicks: 100, higherTicks: 100, ended: 'points', divergence: null });
    // Without the condition the memories differ while a write is pending: at n = 3, m[2] is 2 above and 0 below.
    const always = lag('n', '');
    const run = new LinkChecker(always, tier(always.lower), tier(always.higher)).run(100, 1);
    assert.deepEqual([run.divergence?.point, run.divergence?.differences], [3, [{ path: 'm', index: 2, higher: 2n, mapped: 0n }]]);
    // A wrong value is found at the next tick at which the condition holds: n = 2, where m[0] is 1 above and 0 below.
    const faulty = lag('n + 1', ' when pend == 0');
    const bad = new LinkChecker(faulty, tier(faulty.lower), tier(faulty.higher)).run(100, 1);
    assert.deepEqual([bad.divergence?.point, bad.divergence?.differences], [2, [{ path: 'm', index: 0, higher: 1n, mapped: 0n }]]);
  }
  assert.throws(() => lag('n', ' when pv'), (e: unknown) => e instanceof DescriptionError && /expected a u1 value, found u8/.test(e.message));
});
