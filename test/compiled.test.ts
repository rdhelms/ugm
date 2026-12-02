// Checks of the fast tiers (the compiled tier, the closure tier and the WebAssembly tier) against the reference
// interpreter, and of the lockstep check itself.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { elaborate, interpreter, parse, restore, Session, snapshot, stateHash, type Design, type Executor, type Expr, type InputEvent, type Stmt, type Tier } from '../src/index.ts';
import { compiled, precompiled, programModule, programSource, type Factory } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm, wasmSupport } from '../src/wasm.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { design, inline, machineDesign, machineSources, root, sources } from './load.ts';
import { Random, randomDescription, randomExpression, type Generated } from './random.ts';

const FRAME = 3072; // ticks per frame of the square machine
const square = () => design('square', 'machines/square');

// The scripted run of determinism.test.ts, as a log.
const SCRIPT: InputEvent[] = [
  { tick: 0, kind: 'load', name: 'cartridge', bytes: readFileSync(join(root, 'machines/square/cartridge.bin')) },
  { tick: 0, kind: 'load', name: 'counter', bytes: new Uint8Array([0xfe, 0x00]) },
  { tick: 0, kind: 'input', name: 'buttons', value: 0b10010n },
  { tick: FRAME * 3 + 17, kind: 'input', name: 'buttons', value: 0b01001n },
  { tick: FRAME * 5 + 17, kind: 'input', name: 'buttons', value: 0n },
];
const SCRIPT_TICKS = FRAME * 5 + 517;

function scripted(tier: Tier): Session {
  const s = new Session(square(), tier);
  for (const e of SCRIPT) {
    s.run(e.tick - s.tick);
    if (e.kind === 'input') s.setInput(e.name, e.value);
    else s.load(e.name, e.bytes);
  }
  s.run(SCRIPT_TICKS - s.tick);
  return s;
}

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
    assert.equal(scripted(tier).hash(), 'c72d826783117cefa39ccc0b03cfe6698741a37b843face437a85b207d08de30');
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

  test(`single random expressions agree on the reference and ${name} tiers`, () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const g = randomExpression(seed);
      agree(tier, elaborated(g), g.log, g.ticks, 1, `expression seed ${seed}\n${g.text}`);
    }
  });

  test(`random descriptions agree on the reference and ${name} tiers, tick for tick`, () => {
    for (let seed = 1; seed <= 400; seed++) {
      const g = randomDescription(seed);
      agree(tier, elaborated(g), g.log, g.ticks, 1, `description seed ${seed}\n${g.text}`);
    }
  });

  // Compared only every few ticks, so that the ticks in between run inside one call of run, where the compiled tier
  // computes a guarded signal only in the ticks in which its guard holds (analysis.ts, guards).
  test(`random descriptions agree on the reference and ${name} tiers, compared every 5 ticks`, () => {
    for (let seed = 1; seed <= 400; seed++) {
      const g = randomDescription(seed);
      agree(tier, elaborated(g), g.log, g.ticks, 5, `description seed ${seed} (every 5 ticks)\n${g.text}`);
    }
  });

  // Registers and memories that keep their values for some ticks, so that the closure tier's settle computes only
  // some of the signals in each tick (closure.ts).
  test(`random descriptions whose state changes now and then agree on the reference and ${name} tiers, tick for tick`, () => {
    for (let seed = 1; seed <= 400; seed++) {
      const g = randomDescription(seed, true);
      agree(tier, elaborated(g), g.log, g.ticks, 1, `description seed ${seed} (state changes now and then)\n${g.text}`);
    }
  });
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

// What a Design uses, as names such as "expr add >32" (an add of values wider than 32 bits) or "set mem part 32".
// The width classes are those at which the compiled tier changes how it holds a value.
function features(d: Design): Set<string> {
  const out = new Set<string>();
  const size = (w: number): string => (w < 32 ? '<32' : w === 32 ? '32' : '>32');
  const home = (w: number): string => (w <= 30 ? '<=30' : w <= 32 ? '31-32' : '>32');
  const uses = new Map<Expr, number>();
  const expr = (e: Expr): void => {
    uses.set(e, (uses.get(e) ?? 0) + 1);
    out.add(`expr ${e.k === 'bin' ? e.op : e.k} ${size(e.w)}`);
    switch (e.k) {
      case 'reg': case 'sig': out.add(`${e.k} ${home(e.w)}`); break;
      case 'bin':
        if (e.op === 'shl' || e.op === 'shr' || e.op === 'sar') {
          out.add(`shift ${e.op} ${size(e.w)} by ${e.r.k === 'const' ? 'constant' : size(e.r.w)}`);
          if (e.r.k === 'const' && e.r.v >= BigInt(e.w)) out.add('shift by width or more');
        }
        if ((e.op === 'divu' || e.op === 'remu') && e.r.k === 'const' && e.r.v === 0n) out.add('division by zero');
        if (e.op.startsWith('l') || e.op === 'eq' || e.op === 'ne') out.add(`compare ${e.op} ${size(e.l.w)}`);
        expr(e.l);
        expr(e.r);
        break;
      case 'slice': out.add(`slice ${size(e.e.w)} to ${size(e.w)}`); expr(e.e); break;
      case 'zext': case 'sext': out.add(`${e.k} ${size(e.e.w)} to ${size(e.w)}`); expr(e.e); break;
      case 'not': case 'neg': expr(e.e); break;
      case 'mux': expr(e.c); expr(e.t); expr(e.f); break;
      case 'cat': e.parts.forEach(expr); break;
      case 'call': e.args.forEach(expr); break;
      case 'mem': case 'table': {
        const n = e.k === 'mem' ? d.mems[e.slot].size : d.tables[e.table].values.length;
        out.add(`${e.k} index ${e.index.k === 'const' ? (e.index.v < BigInt(n) ? 'constant' : 'constant past the end') : size(e.index.w)}`);
        expr(e.index);
        break;
      }
      default: break;
    }
  };
  const stmts = (body: Stmt[], locals: number[]): void => {
    for (const s of body) {
      out.add(`stmt ${s.k}`);
      switch (s.k) {
        case 'set': {
          const p = s.place;
          const pw = p.k === 'local' ? locals[p.slot] : p.k === 'reg' ? d.regs[p.slot].width : d.mems[p.slot].width;
          out.add(`set ${p.k} ${s.lo === 0 && s.w === pw ? 'whole' : 'part'} ${p.k === 'reg' ? home(pw) : size(pw)}`);
          if (p.k === 'mem') {
            out.add(`set mem index ${size(p.index.w)}`);
            expr(p.index);
          }
          expr(s.value);
          break;
        }
        case 'if': expr(s.cond); stmts(s.then, locals); stmts(s.else, locals); break;
        case 'match': {
          expr(s.subject);
          const w = s.subject.w;
          const full = (1n << BigInt(w)) - 1n;
          for (const a of s.arms) {
            for (const p of a.patterns) out.add(`pattern ${p.care === 0n ? 'any' : p.care === full ? 'value' : 'some bits'} ${w <= 12 ? '<=12' : size(w)}`);
            stmts(a.body, locals);
          }
          break;
        }
        case 'for': out.add(`for ${size(locals[s.local])}`); stmts(s.body, locals); break;
        case 'proc': s.args.forEach(expr); break;
        case 'return': out.add(`return ${s.value ? 'value' : 'none'}`); if (s.value) expr(s.value); break;
      }
    }
  };
  for (const c of d.comb) {
    if (c.value.k === 'sig' || c.value.k === 'const') out.add(`comb signal equal to a ${c.value.k === 'sig' ? 'signal' : 'constant'}`);
    expr(c.value);
  }
  if ([...uses.values()].some((n) => n > 1)) out.add('comb expression used twice');
  for (const r of [...d.fns, ...d.procs]) stmts(r.body, r.locals);
  for (const t of d.ticks) stmts(t.body, t.locals);
  const h = d.host;
  for (const [k, n] of [['clock', h.clock ? 1 : 0], ['video', h.video.length], ['audio', h.audio.length], ['media', h.media.length], ['save', h.save.length]] as const) {
    if (n) out.add(`host ${k}`);
  }
  if (d.ticks.length > 1) out.add('instances');
  if (d.mems.some((m) => m.init !== null)) out.add('mem initial contents');
  return out;
}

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

const mos6502 = () => design('mos6502_bench', 'machines/mos6502');

// An encoded state of a Design in which every register, and every element of each memory up to the 65536th, holds
// a random value.
function randomState(d: Design, seed: number): Uint8Array {
  const r = new Random(seed);
  const m = interpreter(d);
  d.regs.forEach((x, i) => m.setRegValue(i, r.value(x.width)));
  d.mems.forEach((x, i) => {
    for (let j = 0; j < Math.min(x.size, 65536); j++) m.setMemValue(i, j, r.bits(x.width));
  });
  return snapshot(m);
}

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

// Every component of every machine, taken as the root, from random states, with random values on its inputs. Each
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
      test(`machines/${dir} ${name}, as the root, agrees with the reference interpreter on the fast tiers from random states and inputs ${first} to ${last}`, () => {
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
      });
    }
  }
}

test('a program built ahead of time as a module runs its Design without evaluating code, and no other Design', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-'));
  try {
    const designs = [square(), mos6502()];
    const modules: { key: string; create: Factory }[] = [];
    for (const [i, d] of designs.entries()) {
      const m = programModule(d);
      const file = join(dir, `program${i}.js`);
      writeFileSync(file, m.text);
      const loaded = (await import(pathToFileURL(file).href)) as { key: string; create: Factory };
      assert.equal(loaded.key, m.key);
      modules.push(loaded);
    }
    const tier = precompiled(modules);
    assert.equal(scripted(tier).hash(), 'c72d826783117cefa39ccc0b03cfe6698741a37b843face437a85b207d08de30');
    const r = lockstep(mos6502(), tier, [], 300, { every: 50, start: randomState(mos6502(), 7) });
    if (r) assert.fail(describe(r));
    const other = elaborated(randomDescription(1));
    assert.throws(() => tier(other), /no program built ahead of time/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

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
