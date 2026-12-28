// Checks of the fast tiers (the compiled tier, the closure tier and the WebAssembly tier) against the reference
// interpreter, and of the lockstep check itself.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { elaborate, interpreter, parse, restore, Session, snapshot, stateHash, type Design, type Executor, type InputEvent, type Tier } from '../src/index.ts';
import { compiled, programSource } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm, wasmSupport } from '../src/wasm.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { inline, machineDesign, machineSources, root, sources } from './load.ts';
import { keptTest } from './kept-test.ts';
import { FRAME, mos6502, randomState, SCRIPT, SCRIPT_TICKS, scripted, SCRIPTED_HASH, square } from './scripted.ts';
import { Random, randomDescription, randomExpression, type Generated } from './random.ts';
import { FAST_TIERS, features, generatedPrograms, elaborated as generatedDesign, sameAsInstruction } from '../checks/tiers.ts';
import { roots } from '../web/roots.ts';

function elaborated(g: Generated): Design {
  return elaborate([{ file: 'random.ugm', text: g.text }], g.root);
}

// The tiers that must agree with the reference interpreter.
const FAST: [string, Tier][] = [['compiled', compiled], ['closure', closures], ['wasm', wasm]];

// Whether a tier runs a Design: every tier but the WebAssembly tier runs every Design; the WebAssembly tier runs those
// that wasmSupport accepts (a check below holds how many of the random descriptions that is).
const runs = (tier: Tier, d: Design): boolean => tier !== wasm || wasmSupport(d) === null;

function agree(tier: Tier, d: Design, log: readonly InputEvent[], ticks: number, every: number, what: string): void {
  if (!runs(tier, d)) return;
  const r = lockstep(d, tier, log, ticks, { every });
  if (r) assert.fail(`${what}: ${describe(r)}`);
}

for (const [name, tier] of FAST) {
  test(`the square machine on the ${name} tier gives the cross-host golden state hash`, () => {
    assert.equal(scripted(tier).hash(), SCRIPTED_HASH);
  });

  test(`the square machine on the ${name} tier agrees with the reference interpreter in lockstep`, () => {
    agree(tier, square(), SCRIPT, FRAME + 300, 1, 'every tick');
    agree(tier, square(), SCRIPT, SCRIPT_TICKS, 97, 'every 97 ticks');
  });

  test(`a session gives the same results on the reference and ${name} tiers through the whole host boundary`, () => {
    const sessions = [new Session(square()), new Session(square(), tier)];
    const both = <T>(f: (s: Session) => T): T => {
      const [a, b] = sessions.map((s) => {
        try {
          return { value: f(s) };
        } catch (e) {
          return { error: (e as Error).message };
        }
      });
      assert.deepEqual(b, a);
      return (a as { value: T }).value;
    };
    both((s) => s.info);
    both((s) => s.load('counter', new Uint8Array([0xff, 0x01])));
    both((s) => s.run(FRAME + 1));
    both((s) => [s.read('counter'), s.output('frame_count'), s.tick, s.hash()]);
    both((s) => s.setInput('buttons', 0b10110n));
    both((s) => s.run(10 * FRAME, { untilFrame: true }));
    both((s) => s.run(777));
    both((s) => s.machine.reg('x'));
    const snaps = both((s) => s.snapshot());
    both((s) => s.run(2 * FRAME));
    both((s) => s.restore(snaps));
    both((s) => [s.tick, s.hash(), s.log.length]);
    both((s) => s.load('counter', new Uint8Array(3)));
    both((s) => s.load('screen', new Uint8Array(1)));
    both((s) => s.setInput('frame_count', 1n));
    both((s) => s.setInput('buttons', 32n));
    both((s) => s.machine.reg('nothing'));
    both((s) => s.output('buttons'));
  });

  test(`a snapshot moves between the reference and ${name} tiers mid-run, and the run continues identically`, () => {
    const tiers: [Tier, Tier][] = [[interpreter, tier], [tier, interpreter]];
    for (const [from, to] of tiers) {
      const a = from(square());
      a.setInput('buttons', 0b00101n);
      a.run(FRAME + 123, [], () => false);
      const b = to(square());
      restore(b, snapshot(a));
      assert.equal(stateHash(b), stateHash(a));
      for (const m of [a, b]) {
        m.setInput('buttons', 0b11010n);
        m.run(2 * FRAME + 5, [], () => false);
      }
      assert.equal(stateHash(b), stateHash(a));
    }
  });

  // The generated descriptions on each fast tier: checks/tiers.ts, the tier agreement check of each machine whose
  // claims rest on a run on one tier.
}

// A machine whose tick body reads its signals only in one tick of three (after "if en == 0 { return; }"), so that
// the compiled tier computes them only in those ticks (and a lazy signal, low, that reads one of them where its own
// value does not matter, in flag), and whose fn computes on 80 bits from its arguments and from a
// memory that the host writes, so that the compiled tier keeps its last result until either changes. Compared only
// every 100 ticks, so that the ticks in between run inside one call of run.
const GUARDED = `
component guarded {
  in pad: u3;
  mem rom: u8[4];
  reg phase: u2;
  reg count: u16;
  reg acc: u32;
  reg other: u32;
  reg mixed: u16;
  wire en: u1;
  wire sum: u16;
  wire twice: u16;
  wire third: u16;
  wire picked: u16;
  wire low: u16;
  wire flag: u1;
  host media cart(memory = rom);

  fn wide(a: u8, b: u8) -> u16 {
    let x: u80 = zext(a, 80) * 1000003 + zext(rom[b[1:0]], 80) * 7;
    return (x / 3)[15:0];
  }

  proc add_third() {
    other = other + zext(third, 32);
  }

  comb {
    en = phase == 0;
    sum = count + zext(pad, 16);
    twice = sum << 1;
    third = count ^ 0x5555;
    picked = pad[0] == 1 ? sum : third;
    low = twice + 1;
    flag = en & low[1];
  }

  tick {
    phase = phase == 2 ? 0 : phase + 1;
    count = count + 1;
    mixed = mixed + wide(zext(pad, 8), zext(pad, 8));
    if flag == 1 {
      acc = acc + 1;
    }
    if en == 0 {
      return;
    }
    acc = acc + zext(twice, 32) + zext(picked, 32);
    if pad[1] == 1 {
      add_third();
    } else {
      other = other ^ zext(sum, 32);
    }
  }
}
`;
const GUARDED_LOG: InputEvent[] = [
  { tick: 0, kind: 'load', name: 'cart', bytes: new Uint8Array([1, 2, 3, 4]) },
  { tick: 50, kind: 'input', name: 'pad', value: 3n },
  { tick: 120, kind: 'input', name: 'pad', value: 6n },
  { tick: 200, kind: 'load', name: 'cart', bytes: new Uint8Array([9, 8, 7, 6]) },
  { tick: 260, kind: 'input', name: 'pad', value: 1n },
];

for (const [name, tier] of FAST) {
  test(`signals read in some ticks only, and a wide fn of its arguments and a host memory, agree on the reference and ${name} tiers`, () => {
    agree(tier, inline(GUARDED, 'guarded'), GUARDED_LOG, 400, 100, 'every 100 ticks');
  });
}

// A machine that reads and writes 2, 3 and 4 neighbouring bytes of a memory, which the WebAssembly tier does with one instruction
// where all of them lie in the memory: at places within it, across its end, beyond it, and around the largest number.
const NEIGHBOURS = `
component neighbours {
  mem bytes: u8[40];
  reg noise: u32 = 0x2F6E2B1;
  reg seen: u32;
  tick {
    let a: u32 = noise[7] == 1 ? zext(noise[5:0], 32) : (noise[8] == 1 ? 40 - zext(noise[2:0], 32) : 0 - zext(noise[1:0], 32));
    let v: u32 = noise * 0x9E3779B1;
    match noise[11:9] {
      0 => { bytes[a] = v[7:0]; bytes[a + 1] = v[15:8]; bytes[a + 2] = v[23:16]; bytes[a + 3] = v[31:24]; }
      1 => { bytes[a] = v[7:0]; bytes[a + 1] = v[15:8]; }
      2 => { bytes[a] = v[7:0]; bytes[a + 1] = v[15:8]; bytes[a + 2] = v[23:16]; }
      3 => { bytes[a] = v[31:24]; bytes[a + 1] = v[23:16]; bytes[a + 2] = v[7:0]; bytes[a + 3] = 7; bytes[a + 1] = v[15:8]; }
      4 => { seen = seen ^ cat(bytes[a + 3], bytes[a + 2], bytes[a + 1], bytes[a]); }
      5 => { seen = seen + zext(cat(bytes[a + 1], bytes[a]), 32); }
      6 => { seen = seen + zext(cat(bytes[a + 2], bytes[a + 1], bytes[a]), 32); }
      _ => { seen = seen ^ cat(bytes[a], bytes[a + 1], bytes[a + 2], bytes[a + 3]); }
    }
    let x: u32 = noise ^ (noise << 13);
    let y: u32 = x ^ (x >> 17);
    noise = y ^ (y << 5);
  }
}
`;

for (const [name, tier] of FAST) {
  test(`neighbouring bytes of a memory agree on the reference and ${name} tiers`, () => {
    agree(tier, inline(NEIGHBOURS, 'neighbours'), [], 3000, 1, 'every tick');
  });
}

// A machine whose signals are read under conditions on its registers: `big` only when the register phase is 1 as
// the tick begins, so that the compiled tier computes it only in those ticks; `other` after a write of phase in the
// same tick, `third` in a procedure called after that write, and `fourth` in a procedure that writes phase before
// its own condition on it, so that none of those conditions may guard them. Its fn `first`, of 8 bits that it reads nothing else for, is compiled to a table of its
// results. Compared only every 100 ticks, so that the ticks in between run inside one call of run.
const REGISTER_GUARDED = `
component register_guarded {
  in pad: u3;
  reg phase: u2;
  reg count: u16;
  reg acc: u32;
  reg seen: u32;
  wire big: u16;
  wire other: u16;
  wire third: u16;
  wire fourth: u16;

  fn first(v: u8) -> u4 {
    var k: u4 = 8;
    for i: u4 in 0..8 {
      if k == 8 && (v >> i[2:0])[0] == 1 {
        k = i;
      }
    }
    return k;
  }

  proc peek() {
    if phase == 3 {
      seen = seen + zext(third, 32);
    }
  }

  proc look() {
    phase = phase + 1;
    if phase == 0 {
      seen = seen + zext(fourth, 32);
    }
  }

  comb {
    big = count * 3 + zext(pad, 16);
    other = count ^ 0x0F0F;
    third = count + 0x100;
    fourth = count + 0x200;
  }

  tick {
    count = count + 1;
    if phase == 1 {
      acc = acc + zext(big, 32) + zext(first(count[7:0]), 32);
    }
    phase = phase + 1;
    if phase == 2 {
      seen = seen ^ zext(other, 32);
    }
    if pad[0] == 1 {
      peek();
    }
    if pad[1] == 1 {
      look();
    }
  }
}
`;
const REGISTER_GUARDED_LOG: InputEvent[] = [
  { tick: 70, kind: 'input', name: 'pad', value: 1n },
  { tick: 230, kind: 'input', name: 'pad', value: 4n },
  { tick: 310, kind: 'input', name: 'pad', value: 3n },
];

for (const [name, tier] of FAST) {
  test(`signals read under conditions on registers, and a fn compiled to a table, agree on the reference and ${name} tiers`, () => {
    agree(tier, inline(REGISTER_GUARDED, 'register_guarded'), REGISTER_GUARDED_LOG, 400, 100, 'every 100 ticks');
  });
}

test('the compiled tier guards a signal by a condition on a register only where no write of the register comes before it', () => {
  const src = programSource(inline(REGISTER_GUARDED, 'register_guarded'));
  const settle = src.slice(src.indexOf('function settleNeeded'), src.indexOf('function settleRest'));
  // big, on phase = 1; not other, third or fourth, on phase = 2, 3 or 0
  assert.deepEqual(settle.match(/\nif \(r\d+ === \d+\) \{\n/g)?.map((x) => x.replace(/r\d+/, 'r')), ['\nif (r === 1) {\n'], settle);
  assert.match(src, /\nconst Q\d+ = new Uint8Array\(256\);\n/, 'first is a table');
});

// A tier that is the compiled tier except that, whenever it clocks a tick that starts with register `when` equal
// to `value`, it then flips bit 0 of register `flip`.
function faulty(when: number, value: bigint, flip: number): Tier {
  return (d) => {
    const m = compiled(d);
    const clock = (): void => {
      const hit = m.regValue(when) === value;
      m.clock();
      if (hit) m.setRegValue(flip, m.regValue(flip) ^ 1n);
    };
    const run = (n: number, watch: readonly number[], visit: (n: number) => boolean): number => {
      let i = 0;
      for (; i < n; i++) {
        m.settle();
        const stop = watch.some((s) => m.signalValue(s) === 1n) && visit(i);
        clock();
        if (stop) return i + 1;
      }
      return i;
    };
    const e: Executor = Object.create(m);
    return Object.assign(e, { clock, run, step: () => { m.settle(); clock(); } });
  };
}

test('lockstep finds the first tick at which two tiers disagree, with the state that reproduces it', () => {
  const d = square();
  const beam = d.regs.findIndex((r) => r.path === 'beam');
  const tone = d.regs.findIndex((r) => r.path === 'tone');
  // The beam register counts ticks from 0 in the first frame, so the fault first strikes in tick 2500.
  for (const every of [1, 64, 1000]) {
    const r = lockstep(d, faulty(beam, 2500n, tone), SCRIPT, 4000, { every });
    assert.ok(r, `every ${every}`);
    assert.equal(r.tick, 2501);
    assert.deepEqual(r.state.map((x) => [x.path, x.a ^ x.b]), [['tone', 1n]]);
    // The reported state is the reference run's state after 2500 ticks.
    const ref = scripted(interpreter);
    ref.restore({ tick: 0, logLength: 0, state: r.agreed! });
    const fresh = new Session(d);
    fresh.load('cartridge', SCRIPT[0].kind === 'load' ? SCRIPT[0].bytes : new Uint8Array());
    fresh.load('counter', new Uint8Array([0xfe, 0x00]));
    fresh.setInput('buttons', 0b10010n);
    fresh.run(2500);
    assert.equal(ref.hash(), fresh.hash());
  }
  assert.equal(lockstep(d, faulty(beam, 2500n, tone), SCRIPT, 2500, { every: 100 }), null);
});

test('lockstep reports initial states that differ', () => {
  const d = square();
  const wrong: Tier = (x) => {
    const m = compiled(x);
    m.setReg('x', 0n);
    return m;
  };
  const r = lockstep(d, wrong, [], 10);
  assert.ok(r);
  assert.equal(r.tick, 0);
  assert.deepEqual(r.state.map((x) => [x.path, x.a, x.b]), [['x', 28n, 0n]]);
});

test('the random descriptions use every construct of the language, at every width class of the compiled tier', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 400; seed++) for (const f of features(elaborated(randomDescription(seed)))) seen.add(f);
  const sizes = ['<32', '32', '>32'];
  const homes = ['<=30', '31-32', '>32'];
  const ops = ['add', 'sub', 'mul', 'divu', 'remu', 'and', 'or', 'xor', 'shl', 'shr', 'sar'];
  const expected = [
    ...['const', 'reg', 'mem', 'table', 'sig', 'local', 'slice', 'not', 'neg', 'mux', 'zext', 'sext', 'cat', 'call', ...ops]
      .flatMap((k) => sizes.map((s) => `expr ${k} ${s}`)),
    ...['reg', 'sig'].flatMap((k) => homes.map((h) => `${k} ${h}`)),
    ...['eq', 'ne', 'ltu', 'leu', 'lts', 'les'].flatMap((op) => sizes.map((s) => `compare ${op} ${s}`)),
    ...['shl', 'shr', 'sar'].flatMap((op) => sizes.flatMap((s) => ['constant', ...sizes].map((by) => `shift ${op} ${s} by ${by}`))),
    'shift by width or more', 'division by zero',
    ...['<32 to <32', '32 to <32', '32 to 32', '>32 to <32', '>32 to 32', '>32 to >32'].map((x) => `slice ${x}`),
    ...['zext', 'sext'].flatMap((k) => ['<32 to <32', '<32 to 32', '<32 to >32', '32 to >32', '>32 to >32'].map((x) => `${k} ${x}`)),
    ...['mem', 'table'].flatMap((k) => ['constant', 'constant past the end', ...sizes].map((s) => `${k} index ${s}`)),
    ...sizes.map((s) => `set mem index ${s}`),
    ...['set', 'if', 'match', 'for', 'proc', 'return'].map((k) => `stmt ${k}`),
    ...['local', 'mem'].flatMap((p) => ['whole', 'part'].flatMap((x) => sizes.map((s) => `set ${p} ${x} ${s}`))),
    ...['whole', 'part'].flatMap((x) => homes.map((h) => `set reg ${x} ${h}`)),
    ...['any', 'value', 'some bits'].flatMap((p) => ['<=12', '<32', '32', '>32'].map((s) => `pattern ${p} ${s}`)),
    ...sizes.map((s) => `for ${s}`),
    'return value', 'return none', 'comb expression used twice', 'comb signal equal to a signal', 'comb signal equal to a constant',
    'host clock', 'host video', 'host audio', 'host media', 'host save', 'instances', 'mem initial contents',
  ];
  assert.deepEqual(expected.filter((f) => !seen.has(f)), []);
});

test('the random descriptions that give state to instances read and write one register or memory from several tick bodies', () => {
  let shared = 0;
  for (let seed = 1; seed <= 400; seed++) if (features(elaborated(randomDescription(seed, false, true))).has('state of more than one instance')) shared++;
  assert.ok(shared >= 50, `${shared} of 400 random descriptions that give state`);
  for (let seed = 1; seed <= 400; seed++) assert.ok(!features(elaborated(randomDescription(seed))).has('state of more than one instance'), `seed ${seed}`);
});

// Every machine's descriptions are covered by the generated descriptions (checks/tiers.ts): each construct that a root
// of a description in machines/ uses, at each width class of the tiers, is one that some generated description uses.
test('every construct that every root of every machine uses, at every width class, is one that the generated descriptions use', () => {
  const covered = new Set<string>();
  for (const p of generatedPrograms()) for (const f of features(generatedDesign(p.g))) covered.add(f);
  const missing: string[] = [];
  for (const dir of readdirSync(join(root, 'machines')).sort()) {
    const own = sources(`machines/${dir}`);
    if (own.length === 0) continue;
    const srcs = machineSources(dir);
    for (const r of roots(srcs, own)) for (const f of features(elaborate(srcs, r))) if (!covered.has(f)) missing.push(`machines/${dir} ${r}: ${f}`);
  }
  assert.deepEqual(missing, []);
});

test('the WebAssembly tier runs most random expressions and descriptions, and the PCs and consoles', () => {
  const expressions = Array.from({ length: 3000 }, (_, i) => wasmSupport(elaborated(randomExpression(i + 1))) === null).filter(Boolean).length;
  const descriptions = Array.from({ length: 400 }, (_, i) => wasmSupport(elaborated(randomDescription(i + 1))) === null).filter(Boolean).length;
  assert.ok(expressions >= 2700, `${expressions} of 3000 random expressions`);
  assert.ok(descriptions >= 300, `${descriptions} of 400 random descriptions`);
  for (const [name, dir] of [['square', 'square'], ['ibm_pc_xt', 'ibmpc'], ['ibm_pc_xt_ega', 'ibmpc'], ['ibm_pc_xt_vga', 'ibmpc'], ['ibm_pc_xt_vga_adlib', 'ibmpc'], ['ibm_pc_xt_vga_sb', 'ibmpc'], ['nes', 'nes'], ['dmg', 'dmg'], ['cgb', 'cgb']]) {
    assert.equal(wasmSupport(machineDesign(name, dir)), null, name);
  }
});

test('the random descriptions use the compiled tier\'s fns that keep their last result and its guarded signals', () => {
  let kept = 0;
  let guarded = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const src = programSource(elaborated(randomDescription(seed)));
    if (/\nfunction H\d+\(/.test(src)) kept++;
    if (/\nif \((?!stale)/.test(src.slice(src.indexOf('function settleNeeded'), src.indexOf('function settleRest')))) guarded++;
  }
  assert.ok(kept >= 20, `${kept} descriptions have a fn that keeps its last result`);
  assert.ok(guarded >= 10, `${guarded} descriptions have a guarded signal`);
});

for (const [name, tier] of FAST) {
  test(`the 6502 on the ${name} tier agrees with the reference interpreter on a running program`, () => {
    // An original program: fill page 2 with a running sum (ADC), forever.
    const code = [0xa2, 0x00, 0x8a, 0x9d, 0x00, 0x02, 0x65, 0x10, 0x85, 0x10, 0xe8, 0xd0, 0xf5, 0xe6, 0x11, 0x4c, 0x00, 0x04];
    const d = mos6502();
    const m = interpreter(d);
    code.forEach((b, i) => m.setMemValue(m.memSlot('ram.m'), 0x400 + i, BigInt(b)));
    m.setReg('cpu.pc', 0x400n);
    m.setReg('cpu.ab', 0x400n);
    const r = lockstep(d, tier, [], 30000, { every: 1000, start: snapshot(m) });
    if (r) assert.fail(describe(r));
  });
}

// Every component of every machine, taken as the root, from random states, with random values on its inputs. The
// generated descriptions (checks/tiers.ts) cover every construct at every width class, but each is small; these runs
// catch what only a machine's own description reaches: its constructs combined as it combines them, at its sizes
// (memories of millions of elements, hundreds of registers and signals), and the tiers' handling of those (such as
// the analyses that order and guard its signals). Each
// is elaborated with the sources its machine needs (machineSources): its own and those of the machines it uses.
// The compiled tier is run in lockstep with the reference interpreter, and the closure and WebAssembly tiers in
// lockstep with the compiled tier, from the same state with the same inputs: the comparisons are of equality, so when both runs agree
// the closure tier agrees with the reference interpreter, at a fraction of the cost of running it again.
// Each component's seeds are divided among tests of SEEDS_PER_TEST seeds, so that the work can run in different
// parts (part.ts); a further test per machine checks that some component of it can be a root.
const SEEDS_PER_TEST = 5;
const SEEDS = 25; // for a component with more than 100000 memory elements, 4
const rootOf = (srcs: ReturnType<typeof machineSources>, name: string): Design | null => {
  try {
    return elaborate(srcs, name);
  } catch {
    return null; // a component that cannot be a root, such as one with a parameter that has no default
  }
};
for (const dir of readdirSync(join(root, 'machines')).sort()) {
  const names = sources(`machines/${dir}`).flatMap((s) => parse(s.text, s.file).filter((x) => x.k === 'component').map((x) => x.name));
  test(`some component of machines/${dir} can be a root`, (t) => {
    const srcs = machineSources(dir);
    const roots = names.filter((name) => rootOf(srcs, name) !== null);
    assert.ok(roots.length > 0, `machines/${dir}: no component can be a root`);
    t.diagnostic(`machines/${dir}: ${roots.join(', ')}`);
  });
  for (const name of names) {
    for (let first = 1; first <= SEEDS; first += SEEDS_PER_TEST) {
      const last = first + SEEDS_PER_TEST - 1;
      const title = `machines/${dir} ${name}, as the root, agrees with the reference interpreter on the fast tiers from random states and inputs ${first} to ${last}`;
      test(title, keptTest(import.meta.url, title, () => machineSources(dir), () => {
        const d = rootOf(machineSources(dir), name);
        if (!d) return;
        const elements = d.mems.reduce((n, x) => n + Math.min(x.size, 65536), 0);
        for (let seed = first; seed <= Math.min(last, elements > 100000 ? 4 : SEEDS); seed++) {
          const r = new Random(seed);
          const log: InputEvent[] = [];
          for (let tick = 0; tick < 100; tick += r.range(1, 8)) {
            for (const s of d.host.inputs) {
              if (r.chance(0.5)) log.push({ tick, kind: 'input', name: d.signals[s].path, value: r.value(d.signals[s].width) });
            }
          }
          const start = randomState(d, seed);
          const v = lockstep(d, compiled, log, 100, { every: 25, start });
          if (v) assert.fail(`machines/${dir} ${name} seed ${seed}, compiled tier: ${describe(v)}`);
          const w = lockstep(d, closures, log, 100, { every: 25, start, tiers: [compiled, closures] });
          if (w) assert.fail(`machines/${dir} ${name} seed ${seed}, closure tier (a: compiled, b: closure): ${describe(w)}`);
          if (!runs(wasm, d)) continue;
          const x = lockstep(d, wasm, log, 100, { every: 25, start, tiers: [compiled, wasm] });
          if (x) assert.fail(`machines/${dir} ${name} seed ${seed}, WebAssembly tier (a: compiled, b: wasm): ${describe(x)}`);
        }
      }));
    }
  }
}

// Every word of the generated source, apart from numeric literals.
const VOCABULARY = new RegExp(`^(?:${[
  'use', 'strict', 'const', 'let', 'var', 'return', 'function', 'if', 'else', 'switch', 'case', 'default', 'break', 'for', 'true', 'false',
  'Number', 'BigInt', 'asUintN', 'asIntN', 'Math', 'imul',
  'sx', 'amt', 'divu', 'remu', 'shl', 'shr', 'sar', 'bdivu', 'bremu', 'bshl', 'bshr', 'bsar',
  'a', 'b', 'w', 'm', 'i', 'v', 'k', 'n', 'ticks', 'watch', 'visit', 'create', 'R', 'RW', 'S', 'SW', 'M', 'T', 'D',
  'new', 'Uint8Array', 'Uint16Array', 'Uint32Array',
  'settle', 'settleNeeded', 'settleRest', 'E', 'clock', 'refresh', 'invalidate', 'stale', 'run', 'runWatching', 'watchSig', 'EXACT', 'exact', 'getReg', 'setReg', 'getSig', 'setSig', 'length',
  '[lrsMTDFPBGHQ]\\d+', '\\$[hz]\\d+', '\\$a\\d+_\\d+', 'r[MT]\\d+b?', '\\$[ikjmcve]\\d+',
].join('|')})$`);

test('generated source is made only of a fixed vocabulary, so no text of a description reaches it', () => {
  const designs = [square(), mos6502(), ...Array.from({ length: 200 }, (_, i) => elaborated(randomDescription(i + 1)))];
  for (const d of designs) {
    const words = programSource(d).replace(/\b0x[0-9a-f]+n?\b|\b\d+n?\b/g, ' ').match(/[A-Za-z_$][\w$]*/g) ?? [];
    const outside = [...new Set(words.filter((x) => !VOCABULARY.test(x)))];
    assert.deepEqual(outside, [], d.root);
  }
});

// A visitor that reads only the host's signals (Executor.run's `reads`) lets the WebAssembly tier settle only what
// those signals depend on in the ticks it visits. Every root that has a picture or a sound gives, so run, exactly the
// frames and samples that it gives when every signal is settled, from power-on and from random states.
for (const dir of readdirSync(join(root, 'machines')).sort()) {
  const title = `every root of machines/${dir} gives the same frames and samples on the WebAssembly tier when its visits settle only the host's signals`;
  test(title, keptTest(import.meta.url, title, () => machineSources(dir), () => {
    const srcs = machineSources(dir);
    for (const name of roots(srcs, sources(`machines/${dir}`))) {
      const d = rootOf(srcs, name);
      if (!d || (d.host.video.length === 0 && d.host.audio.length === 0) || !runs(wasm, d)) continue;
      // The WebAssembly tier, with every signal settled in each visited tick.
      const settlingAll: Tier = (x) => {
        const m = wasm(x);
        return new Proxy(m, { get: (t, p) => (p === 'run' ? (n: number, w: readonly number[], v: (k: number) => boolean) => t.run(n, w, v) : typeof (t as never)[p] === 'function' ? ((t as never)[p] as (...a: unknown[]) => unknown).bind(t) : (t as never)[p]) });
      };
      for (const seed of [0, 1]) {
        const outputs = (tier: Tier) => {
          const s = new Session(d, tier);
          if (seed > 0) restore(s.machine, randomState(d, seed));
          const out = s.run(150_000);
          return JSON.stringify({ ticks: out.ticks, frames: out.frames.map((f) => [f.tick, f.width, f.height, f.pixelShape, createHash('sha256').update(f.rgba).digest('hex')]), audio: out.audio.map((a) => a.channels.map((c) => Buffer.from(c.buffer).toString('base64'))), hash: s.hash() });
        };
        assert.ok(outputs(wasm) === outputs(settlingAll), `machines/${dir} ${name}, from ${seed ? `random state ${seed}` : 'power-on'}`);
      }
    }
  }));
}

test('a fn that says which instruction computes it is compared with it, and one that names a wrong one is found out', () => {
  const written = (fn: string) => [{ file: 'same.ugm', text: `component same { reg r: u32; tick { r = f(r, 1); } }\n${fn}` }];
  const f = (sources: { file: string; text: string }[]) => elaborate(sources, 'same').fns.find((x) => x.name === 'f')!;
  const larger = (as: string) => written(`fn f(a: u32, b: u32) -> u32 same_as ${as} {
    if a[30:0] > 0x7F800000 || b[30:0] > 0x7F800000 { return 0x7FC00000; }
    if a[31] != b[31] { return a[31] == 1 ? b : a; }
    return (a > b) == (a[31] == 0) ? a : b;
  }`);
  for (const [name, tier] of FAST_TIERS) assert.equal(sameAsInstruction(tier, larger('f32.max'), f(larger('f32.max'))), null, name);
  assert.match(sameAsInstruction(FAST_TIERS.at(-1)![1], larger('f32.min'), f(larger('f32.min')))!, /^f\(0x0, 0x80000000\) is 0x80000000, not 0x0$/);
  const zeros = (none: number) => [{ file: 'same.ugm', text: `component same { reg r: u32; tick { r = zext(f(r), 32); } }
  fn f(v: u32) -> u6 same_as i32.clz { var n: u6 = ${none}; for i: u6 in 0..32 { if (v >> i)[0] == 1 { n = 31 - i; } } return n; }` }];
  for (const [name, tier] of FAST_TIERS) assert.equal(sameAsInstruction(tier, zeros(32), f(zeros(32))), null, name);
  assert.match(sameAsInstruction(FAST_TIERS.at(-1)![1], zeros(31), f(zeros(31)))!, /^f\(0x0\) is 0x20, not 0x1f$/);
  assert.throws(() => elaborate(larger('f32.most'), 'same'), /no instruction named "f32.most"/);
  assert.throws(() => elaborate(larger('f64.max'), 'same'), /"f64.max" takes values of 64 and 64 bits and gives one of 64/);
});
