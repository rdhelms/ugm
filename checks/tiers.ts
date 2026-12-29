// The agreement of the fast tiers (the compiled tier, the closure tier and the WebAssembly tier) with the reference
// interpreter, proven once for the description language rather than for each machine's corpus: generated descriptions
// (test/random.ts) run on each fast tier in lockstep with the reference interpreter, and a machine's description is
// covered when every construct it uses, at every width class of the tiers (features), is one that the generated
// descriptions that ran on the tier use. A claim that rests on a run on one tier rests on its machine's tier
// agreement check for every other tier.
//
// The generated descriptions: 3000 single expressions and 400 descriptions compared tick for tick, the same 400
// compared every 5 ticks (so that the ticks between comparisons run inside one call of run, where the compiled tier
// computes a guarded signal only in the ticks in which its guard holds), and 400 descriptions whose state changes now
// and then, tick for tick (so that the closure tier's settle computes only some signals in each tick), and 400 whose
// components give some of their registers and memories to their instances, tick for tick (so that the tick bodies of
// several instances read and write one register or memory, in their order), and 1500 that run the steps of a program
// (loops with "same_path"), tick for tick, and 400 whose loops do much the same to one element of a memory after another, which the
// WebAssembly tier computes four steps at once (src/lanes.ts), tick for tick. The WebAssembly tier runs those that wasmSupport accepts; the others are no
// case of it, and cover nothing for it. It makes a path (src/paths.ts) at the second start of a place, so that paths
// run in the few ticks of a generated description. It runs each description twice: in the module that every Design has, and in
// one made for a random tally of its tests (src/tally.ts), as it makes one for a machine that is slow.
//
// Where a machine's description says that a fn computes what an instruction does ("same_as"), the WebAssembly tier uses the
// instruction. Each such fn is compared with the reference interpreter on pairs of operands: every pair of those in EDGES,
// and pseudo-random ones, whose exponents are near each other in half of the cases; once by itself, and once in a loop that goes
// through the operands in memories, which that tier computes for several of them at once.
//
// The unit is the tier. A tier's cases are the generated descriptions it ran, each agreeing in lockstep, the
// machine's roots, each covered (and, on the WebAssembly tier, supported), and the fns with "same_as" that they use.

import { elaborate, formatRoot, parseRoot, type Source } from '../src/elaborate.ts';
import type { Design, Expr, Routine, Stmt } from '../src/ir.ts';
import type { InputEvent } from '../src/host.ts';
import type { Tier } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import { INSTRUCTIONS } from '../src/instructions.ts';
import { interpreter } from '../src/interpret.ts';
import { closures } from '../src/closure.ts';
import { wasmFor, wasmSupport, wasmWithPaths } from '../src/wasm.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { randomDescription, randomExpression, randomLoops, randomTally, type Generated } from '../test/random.ts';
import { sourcesFor } from '../src/sources.ts';
import { roots } from '../web/roots.ts';

const wasm = wasmWithPaths(2);
export const FAST_TIERS: [string, Tier][] = [['compiled', compiled], ['closure', closures], ['wasm', wasm]];

type Program = { what: string; g: Generated; every: number };

export function generatedPrograms(): Program[] {
  const out: Program[] = [];
  for (let seed = 1; seed <= 3000; seed++) out.push({ what: `expression seed ${seed}`, g: randomExpression(seed), every: 1 });
  for (let seed = 1; seed <= 400; seed++) out.push({ what: `description seed ${seed}`, g: randomDescription(seed), every: 1 });
  for (let seed = 1; seed <= 400; seed++) out.push({ what: `description seed ${seed} (every 5 ticks)`, g: randomDescription(seed), every: 5 });
  for (let seed = 1; seed <= 400; seed++) out.push({ what: `description seed ${seed} (state changes now and then)`, g: randomDescription(seed, true), every: 1 });
  for (let seed = 1; seed <= 400; seed++) out.push({ what: `description seed ${seed} (state given to instances)`, g: randomDescription(seed, false, true), every: 1 });
  for (let seed = 1; seed <= 1500; seed++) out.push({ what: `description seed ${seed} (steps of a program)`, g: randomDescription(seed, false, false, true), every: 1 });
  for (let seed = 1; seed <= 400; seed++) out.push({ what: `description seed ${seed} (loops over memories)`, g: randomLoops(seed), every: 1 });
  return out;
}

export const elaborated = (g: Generated): Design => elaborate([{ file: 'random.ugm', text: g.text }], g.root);

// Whether a tier runs a Design: every tier but the WebAssembly tier runs every Design.
export const runsOn = (tier: Tier, d: Design): boolean => tier !== wasm || wasmSupport(d) === null;

// For one tier: how many generated descriptions it ran, how many agreed, the first failures, and what the ones it
// ran use.
type TierRun = { total: number; passed: number; failures: string[]; covered: Set<string> };

export function agreeOn(tier: Tier, programs: readonly Program[]): TierRun {
  const run: TierRun = { total: 0, passed: 0, failures: [], covered: new Set() };
  for (const [i, p] of programs.entries()) {
    const d = elaborated(p.g);
    if (!runsOn(tier, d)) continue;
    run.total++;
    for (const f of features(d)) run.covered.add(f);
    const differs = (t: Tier) => lockstep(d, t, p.g.log as readonly InputEvent[], p.g.ticks, { every: p.every });
    const r = differs(tier) ?? (tier === wasm ? differs(wasmFor((tests) => randomTally(i + 1, tests), 2)) : null);
    if (r === null) run.passed++;
    else if (run.failures.length < 3) run.failures.push(`${p.what}: ${describe(r)}\n${p.g.text}`);
  }
  return run;
}

let generated: Map<string, TierRun> | null = null;
const generatedRuns = (): Map<string, TierRun> => {
  if (!generated) {
    const programs = generatedPrograms();
    generated = new Map(FAST_TIERS.map(([name, tier]) => [name, agreeOn(tier, programs)]));
  }
  return generated;
};

// Numbers of IEEE 754 at which an operation changes how it goes: the zeros, the least and the greatest of the subnormal and the normal
// numbers, numbers around 1 and around where all numbers are whole, infinity, and what is no number.
const EDGES: Record<number, bigint[]> = {
  32: [0x0n, 0x1n, 0x7fffffn, 0x800000n, 0x800001n, 0x33800000n, 0x33800001n, 0x34000000n, 0x3effffffn, 0x3f000000n, 0x3f000001n, 0x3f7fffffn, 0x3f800000n, 0x3f800001n,
    0x3fc00000n, 0x40000000n, 0x40490fdbn, 0x4affffffn, 0x4b000000n, 0x4b000001n, 0x4b800000n, 0x7f7fffffn, 0x7f800000n, 0x7f800001n, 0x7fc00000n, 0x7fffffffn],
  64: [0x0n, 0x1n, 0xfffffffffffffn, 0x10000000000000n, 0x10000000000001n, 0x3690000000000000n, 0x36a0000000000000n, 0x380fffffffffffffn, 0x3810000000000000n, 0x3ca0000000000000n,
    0x3ca0000000000001n, 0x3cb0000000000000n, 0x3fdfffffffffffffn, 0x3fe0000000000000n, 0x3fe0000000000001n, 0x3fefffffffffffffn, 0x3ff0000000000000n, 0x3ff0000000000001n,
    0x3ff0000010000000n, 0x3ff0000010000001n, 0x3ff0000030000000n, 0x3ff8000000000000n, 0x4000000000000000n, 0x432fffffffffffffn, 0x4330000000000000n, 0x4340000000000000n, 0x47efffffe0000000n, 0x47efffffefffffffn,
    0x47effffff0000000n, 0x7fefffffffffffffn, 0x7ff0000000000000n, 0x7ff0000000000001n, 0x7ff8000000000000n, 0x7fffffffffffffffn],
};
const RANDOM_OPERANDS = 1000;

// Whether a tier gives for a fn with "same_as" what the reference interpreter does: null, or the first difference.
export function sameAsInstruction(tier: Tier, sources: readonly Source[], fn: Routine): string | null {
  const { params, result } = INSTRUCTIONS.get(fn.sameAs!)!;
  const names = ['a', 'b'].slice(0, params.length);
  const text = `component same_as_check { ${names.map((n, i) => `in ${n}: u${params[i]};`).join(' ')} reg r: u${result}; tick { r = ${fn.name}(${names.join(', ')}); } }`;
  const design = elaborate([...sources, { file: 'same_as.ugm', text }], 'same_as_check');
  const [mine, reference] = [tier(design), interpreter(design)];
  let seed = 1n;
  const random = (w: number): bigint => {
    seed = (seed * 6364136223846793005n + 1n) & 0xffffffffffffffffn;
    return seed >> BigInt(64 - w);
  };
  const w = params[0];
  const edges = EDGES[w].flatMap((v) => [v, v | (1n << BigInt(w - 1))]);
  const operands = params.length === 1 ? edges.map((a) => [a]) : edges.flatMap((a) => edges.map((b) => [a, b]));
  for (let i = 0; i < RANDOM_OPERANDS; i++) {
    const a = random(w);
    const near = (a & ~((1n << BigInt(w === 32 ? 22 : 51)) - 1n)) ^ random(w === 32 ? 24 : 54);
    operands.push([a, i % 2 === 0 ? random(w) : near].slice(0, params.length));
  }
  const right: bigint[] = [];
  const differs = (values: bigint[], got: bigint, expected: bigint): string => `${fn.name}(${values.map((v) => `0x${v.toString(16)}`).join(', ')}) is 0x${got.toString(16)}, not 0x${expected.toString(16)}`;
  for (const values of operands) {
    const [got, expected] = [mine, reference].map((m) => {
      names.forEach((n, i) => m.setInput(n, values[i]));
      m.step();
      return m.reg('r');
    });
    right.push(expected);
    if (got !== expected) return differs(values, got, expected);
  }
  const n = operands.length;
  const loop = `component same_as_check { ${names.map((x, i) => `mem ${x}: u${params[i]}[${n}];`).join(' ')} mem r: u${result}[${n}]; tick { for i: u32 in 0..${n} { r[i] = ${fn.name}(${names.map((x) => `${x}[i]`).join(', ')}); } } }`;
  const m = tier(elaborate([...sources, { file: 'same_as.ugm', text: loop }], 'same_as_check'));
  names.forEach((x, k) => operands.forEach((o, i) => m.setMemValue(m.memSlot(x), i, o[k])));
  m.step();
  for (const [i, o] of operands.entries()) { const got = m.memValue(m.memSlot('r'), i); if (got !== right[i]) return `in a loop, ${differs(o, got, right[i])}`; }
  return null;
}

// The tier agreement check of the machine in machines/<dir>, whose descriptions are the Designs of its roots
// (machineDescription).
export function tierAgreement(dir: string): Check {
  return {
    id: `${dir}-tiers`,
    machine: dir,
    sharedRun: 'tier-agreement',
    async run(env: CheckEnv): Promise<CheckResult> {
      const { sources, roots } = await machineDescription(env, dir);
      const designs = roots.map((r) => elaborate(sources, r));
      const runs = generatedRuns();
      const items: ItemResult[] = FAST_TIERS.map(([name, tier]) => {
        const g = runs.get(name)!;
        const item: ItemResult = { id: name, passed: g.passed, total: g.total, failures: [...g.failures] };
        for (const d of designs) {
          item.total++;
          const missing = [...features(d)].filter((f) => !g.covered.has(f));
          if (!runsOn(tier, d)) missing.unshift(`no module: ${wasmSupport(d)}`);
          if (missing.length === 0) item.passed++;
          else item.failures.push(`${d.root} uses what no generated description that ran on the tier uses: ${missing.slice(0, 8).join(', ')}`);
        }
        const same = new Map(designs.flatMap((d) => d.fns.filter((f) => f.sameAs).map((f) => [f.name, f])));
        for (const f of same.values()) {
          item.total++;
          const difference = sameAsInstruction(tier, sources, f);
          if (difference === null) item.passed++;
          else item.failures.push(difference);
        }
        return item;
      });
      return { check: `${dir}-tiers`, unit: 'tier', items };
    },
  };
}

// What a Design uses, as names such as "expr add >32" (an add of values wider than 32 bits) or "set mem part 32".
// The width classes are those at which the compiled tier changes how it holds a value; "wasm ..." names give each
// expression's width class of the WebAssembly tier, which holds a value in an i32, an i64 or a pair of i64s, whole or
// masked to its width. "path ..." names are those of what the loops with "same_path" run, in their own bodies and in the
// fns and procedures that they call, which that tier also compiles in a second way (src/paths.ts).
export function features(d: Design): Set<string> {
  const names = new Set<string>();
  let path: Set<Routine> | null = null; // inside such a loop: the fns and procedures visited for one
  const out = { add: (name: string): void => { names.add(path ? `path ${name}` : name); } };
  const called = (r: Routine): void => {
    if (!path || path.has(r)) return;
    path.add(r);
    stmts(r.body, r.locals);
  };
  const size = (w: number): string => (w < 32 ? '<32' : w === 32 ? '32' : '>32');
  const wide = (w: number): string => (w < 32 ? '<32' : w === 32 ? '32' : w < 64 ? '33-63' : w === 64 ? '64' : w < 128 ? '65-127' : w === 128 ? '128' : '>128');
  const home = (w: number): string => (w <= 30 ? '<=30' : w <= 32 ? '31-32' : '>32');
  const uses = new Map<Expr, number>();
  const expr = (e: Expr): void => {
    uses.set(e, (uses.get(e) ?? 0) + 1);
    out.add(`expr ${e.k === 'bin' ? e.op : e.k} ${size(e.w)}`);
    out.add(`wasm expr ${e.k === 'bin' ? e.op : e.k} ${wide(e.w)}`);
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
      case 'call': e.args.forEach(expr); called(d.fns[e.fn]); break;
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
        case 'for': {
          out.add(`for ${size(locals[s.local])}`);
          stmts(s.body, locals);
          if (!s.samePath || path) break;
          path = new Set();
          s.samePath.forEach(expr);
          stmts(s.body, locals);
          path = null;
          break;
        }
        case 'proc': s.args.forEach(expr); called(d.procs[s.proc]); break;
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
  if (givesState(d)) out.add('state of more than one instance');
  if (d.mems.some((m) => m.init !== null)) out.add('mem initial contents');
  return names;
}

// Whether a tick body (or a procedure or fn that it calls) reads or writes a register or memory of another instance
// than its own: state that the instance's container gave it.
function givesState(d: Design): boolean {
  const paths = new Set(d.instances.slice(1).map((i) => i.path));
  const visited = new Set<string>();
  let found = false;
  const within = (path: string, of: string): boolean => of === '' || path === of || path.startsWith(`${of}.`);
  const expr = (e: Expr, of: string): void => {
    if (e.k === 'reg' && !within(d.regs[e.slot].path, of)) found = true;
    if (e.k === 'mem' && !within(d.mems[e.slot].path, of)) found = true;
    if (e.k === 'call') routine('fn', e.fn, of);
    switch (e.k) {
      case 'mem': case 'table': expr(e.index, of); break;
      case 'slice': case 'not': case 'neg': case 'zext': case 'sext': expr(e.e, of); break;
      case 'bin': expr(e.l, of); expr(e.r, of); break;
      case 'mux': expr(e.c, of); expr(e.t, of); expr(e.f, of); break;
      case 'cat': e.parts.forEach((x) => expr(x, of)); break;
      case 'call': e.args.forEach((x) => expr(x, of)); break;
      default: break;
    }
  };
  const stmts = (body: Stmt[], of: string): void => {
    for (const s of body) {
      switch (s.k) {
        case 'set':
          if (s.place.k === 'reg' && !within(d.regs[s.place.slot].path, of)) found = true;
          if (s.place.k === 'mem') {
            if (!within(d.mems[s.place.slot].path, of)) found = true;
            expr(s.place.index, of);
          }
          expr(s.value, of);
          break;
        case 'if': expr(s.cond, of); stmts(s.then, of); stmts(s.else, of); break;
        case 'match': expr(s.subject, of); s.arms.forEach((a) => stmts(a.body, of)); break;
        case 'for': s.samePath?.forEach((x) => expr(x, of)); stmts(s.body, of); break;
        case 'proc': s.args.forEach((x) => expr(x, of)); routine('proc', s.proc, of); break;
        case 'return': if (s.value) expr(s.value, of); break;
      }
    }
  };
  const routine = (k: 'fn' | 'proc', id: number, of: string): void => {
    const key = `${k} ${id} ${of}`;
    if (visited.has(key)) return;
    visited.add(key);
    stmts((k === 'fn' ? d.fns : d.procs)[id].body, of);
  };
  for (const t of d.ticks) stmts(t.body, paths.has(t.instance) ? t.instance : '');
  return found;
}

// Every root that the setups of machines/<dir> open (web/setup.ts): each root that a setup lists or that its root_by
// chooses, with each combination of its parameters' choices.
export const setupRoots = (dir: string) => async (env: CheckEnv): Promise<string[]> => {
  type Setups = { setups: { roots: string[]; root_by?: { root: string }[]; parameters?: Record<string, { choices: [string, number][] }> }[] };
  const out = new Set<string>();
  for (const s of (JSON.parse(await env.text(`machines/${dir}/setups.json`)) as Setups).setups) {
    const choices = Object.entries(s.parameters ?? {}).map(([k, p]) => p.choices.map(([, v]): [string, bigint] => [k, BigInt(v)]));
    const combos = choices.reduce<[string, bigint][][]>((all, c) => all.flatMap((a) => c.map((x) => [...a, x])), [[]]);
    for (const root of [...s.roots, ...(s.root_by ?? []).map((r) => r.root)]) {
      const { name, params } = parseRoot(root);
      for (const combo of combos) out.add(formatRoot(name, [...params.filter(([k]) => !combo.some(([c]) => c === k)), ...combo]));
    }
  }
  return [...out];
};
// The description in machines/<dir>: its sources, as src/sources.ts finds them among the .ugm files of every directory
// of machines/, and its roots: every root that its setups open (setupRoots) when it has setups.json, else every
// component of its own files that can be a root (web/roots.ts), as the app offers them.
export async function machineDescription(env: CheckEnv, dir: string): Promise<{ sources: Source[]; roots: string[] }> {
  const ugm = async (d: string): Promise<Source[]> =>
    Promise.all((await env.list(`machines/${d}`)).filter((f) => f.endsWith('.ugm')).map(async (f) => ({ file: `machines/${d}/${f}`, text: await env.text(`machines/${d}/${f}`) })));
  const dirs = await Promise.all((await env.list('machines')).map(async (name) => ({ name, sources: await ugm(name) })));
  const sources = sourcesFor(dirs, dir);
  const own = dirs.find((d) => d.name === dir)?.sources ?? [];
  const setups = (await env.list(`machines/${dir}`)).includes('setups.json');
  return { sources, roots: setups ? await setupRoots(dir)(env) : roots(sources, own) };
}
