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
// and then, tick for tick (so that the closure tier's settle computes only some signals in each tick). The WebAssembly
// tier runs those that wasmSupport accepts; the others are no case of it, and cover nothing for it.
//
// The unit is the tier. A tier's cases are the generated descriptions it ran, each agreeing in lockstep, and the
// machine's roots, each covered (and, on the WebAssembly tier, supported).

import { elaborate, formatRoot, parseRoot, type Source } from '../src/elaborate.ts';
import type { Design, Expr, Stmt } from '../src/ir.ts';
import type { InputEvent } from '../src/host.ts';
import type { Tier } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm, wasmSupport } from '../src/wasm.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { randomDescription, randomExpression, type Generated } from '../test/random.ts';
import { FILES as i8088Files } from './i8088-singlestep.ts';
import { FILES as m68000Files } from './m68000-singlestep.ts';
import { FILES as mos6502Files } from './mos6502-singlesteptests.ts';
import { FILES as sm83Files } from './sm83-singlestep.ts';
import { FILES as z80Files } from './z80-singlestep.ts';
import { FILES as sn76489Files } from './sn76489-mame.ts';
import { FILES as ay38910Files, FILES_YM as ym2149Files } from './ay38910-mame.ts';
import { FILES as i8237Files } from './i8237-mame.ts';
import { FILES as upd765Files } from './upd765-mame.ts';
import { FILES as serialmouseFiles } from './serialmouse-mame.ts';
import { FILES as ataFiles } from './ata-mame.ts';
import { FILES as tms9918Files } from './tms9918-mame.ts';
import { FILES as sega315_5124Files } from './sega315-5124-mame.ts';
import { FILES as ym3812Files } from './ym3812-ymfm.ts';
import { FILES as ym2151Files } from './ym2151-ymfm.ts';
import { FILES as cgaFiles } from './cga-86box.ts';
import { FILES as egaFiles } from './ega-86box.ts';
import { FILES as vgaFiles } from './vga-86box.ts';
import { FILES as ym2612Files } from './ym2612-ymfm.ts';
import { NES_FILES as nesFiles } from './accuracycoin.ts';
import { FILES as gameBoyFiles } from './game-boy-test-roms.ts';
import { ibmpcSources } from './ibmpc-glabios.ts';
import { FILES as masterSystemFiles } from './master-system-zexall.ts';
import { FILES as msxFiles } from './msx-zexall.ts';
import { FILES as gameGearFiles } from './game-gear-zexall.ts';
import { FILES as sg1000Files } from './sg1000-zexall.ts';
import { FILES as postbotFiles } from './postbot.ts';
import { FILES as tabletennisFiles } from './tabletennis.ts';
import { FILES as tiaFiles } from './tia-sim2600.ts';

const ATARI2600_FILES = ['machines/atari2600/atari2600.ugm', 'machines/mos6502/mos6502.ugm', 'machines/tia/tia.ugm', 'machines/mos6532/mos6532.ugm', 'machines/dpc/dpc.ugm'];
import { FILES as uxnFiles } from './uxn-tests.ts';
import { FILES as zmachineFiles } from './zmachine-czech.ts';
import { FILES as zx48Files } from './zx48-z80test.ts';

export const FAST_TIERS: [string, Tier][] = [['compiled', compiled], ['closure', closures], ['wasm', wasm]];

type Program = { what: string; g: Generated; every: number };

export function generatedPrograms(): Program[] {
  const out: Program[] = [];
  for (let seed = 1; seed <= 3000; seed++) out.push({ what: `expression seed ${seed}`, g: randomExpression(seed), every: 1 });
  for (let seed = 1; seed <= 400; seed++) out.push({ what: `description seed ${seed}`, g: randomDescription(seed), every: 1 });
  for (let seed = 1; seed <= 400; seed++) out.push({ what: `description seed ${seed} (every 5 ticks)`, g: randomDescription(seed), every: 5 });
  for (let seed = 1; seed <= 400; seed++) out.push({ what: `description seed ${seed} (state changes now and then)`, g: randomDescription(seed, true), every: 1 });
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
  for (const p of programs) {
    const d = elaborated(p.g);
    if (!runsOn(tier, d)) continue;
    run.total++;
    for (const f of features(d)) run.covered.add(f);
    const r = lockstep(d, tier, p.g.log as readonly InputEvent[], p.g.ticks, { every: p.every });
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

// The tier agreement check of a machine, whose descriptions are the Designs of `roots` (or the roots that `roots`
// reads) elaborated from `files` (or the sources that `files` reads).
export function tierAgreement(id: string, machine: string, files: readonly string[] | ((env: CheckEnv) => Promise<Source[]>), roots: readonly string[] | ((env: CheckEnv) => Promise<string[]>)): Check {
  return {
    id,
    machine,
    sharedRun: 'tier-agreement',
    async run(env: CheckEnv): Promise<CheckResult> {
      const sources = typeof files === 'function' ? await files(env) : await Promise.all(files.map(async (file) => ({ file, text: await env.text(file) })));
      const designs = (typeof roots === 'function' ? await roots(env) : roots).map((r) => elaborate(sources, r));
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
        return item;
      });
      return { check: id, unit: 'tier', items };
    },
  };
}

// What a Design uses, as names such as "expr add >32" (an add of values wider than 32 bits) or "set mem part 32".
// The width classes are those at which the compiled tier changes how it holds a value; "wasm ..." names give each
// expression's width class of the WebAssembly tier, which holds a value in an i32, an i64 or a pair of i64s, whole or
// masked to its width.
export function features(d: Design): Set<string> {
  const out = new Set<string>();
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

// The tier agreement check of each machine whose claims rest on a run on a fast tier, over the files that its claims'
// checks read.
export const i8088Tiers = tierAgreement('i8088-tiers', 'i8088', i8088Files, ['i8088_bench']);
export const m68000Tiers = tierAgreement('m68000-tiers', 'm68000', m68000Files, ['m68000_bench']);
export const mos6502Tiers = tierAgreement('mos6502-tiers', 'mos6502', mos6502Files, ['mos6502_bench']);
export const sm83Tiers = tierAgreement('sm83-tiers', 'sm83', sm83Files, ['sm83_bench']);
export const z80Tiers = tierAgreement('z80-tiers', 'z80', z80Files, ['z80_bench']);
export const sn76489Tiers = tierAgreement('sn76489-tiers', 'sn76489', sn76489Files, ['sn76489', 'sega_psg']);
export const ay38910Tiers = tierAgreement('ay38910-tiers', 'ay38910', ay38910Files, ['ay38910']);
export const ym2149Tiers = tierAgreement('ym2149-tiers', 'ym2149', ym2149Files, ['ym2149']);
export const i8237Tiers = tierAgreement('i8237-tiers', 'i8237', i8237Files, ['i8237']);
export const upd765Tiers = tierAgreement('upd765-tiers', 'upd765', upd765Files, ['upd765']);
export const serialmouseTiers = tierAgreement('serialmouse-tiers', 'serialmouse', serialmouseFiles, ['ms_serial_mouse']);
export const ataTiers = tierAgreement('ata-tiers', 'ata', ataFiles, ['ata_disk']);
export const tms9918Tiers = tierAgreement('tms9918-tiers', 'tms9918', tms9918Files, ['tms9918']);
export const sega315_5124Tiers = tierAgreement('sega315-5124-tiers', 'sega315-5124', sega315_5124Files, ['sega315_5124']);
export const ym3812Tiers = tierAgreement('ym3812-tiers', 'ym3812', ym3812Files, ['ym3812']);
export const ym2151Tiers = tierAgreement('ym2151-tiers', 'ym2151', ym2151Files, ['ym2151']);
export const ym2612Tiers = tierAgreement('ym2612-tiers', 'ym2612', ym2612Files, ['ym2612']);
export const nesTiers = tierAgreement('nes-tiers', 'nes', nesFiles, ['nes']);
export const dmgTiers = tierAgreement('dmg-tiers', 'dmg', gameBoyFiles, ['dmg']);
export const cgbTiers = tierAgreement('cgb-tiers', 'cgb', gameBoyFiles, ['cgb']);
export const ibmpcTiers = tierAgreement('ibmpc-tiers', 'ibmpc', ibmpcSources, ['ibm_pc_xt']);
export const masterSystemTiers = tierAgreement('master-system-tiers', 'master-system', masterSystemFiles, ['master_system']);
export const msxTiers = tierAgreement('msx-tiers', 'msx', msxFiles, ['msx']);
export const gameGearTiers = tierAgreement('game-gear-tiers', 'game-gear', gameGearFiles, ['game_gear']);
export const sg1000Tiers = tierAgreement('sg1000-tiers', 'sg1000', sg1000Files, ['sg1000']);
export const postbotTiers = tierAgreement('postbot-tiers', 'postbot', postbotFiles, ['dmg', 'postbot']);
export const tabletennisTiers = tierAgreement('tabletennis-tiers', 'tabletennis', tabletennisFiles, ['nes', 'table_tennis']);
export const cgaTiers = tierAgreement('cga-tiers', 'cga', cgaFiles, ['cga']);
export const egaTiers = tierAgreement('ega-tiers', 'ega', egaFiles, ['ega']);
export const vgaTiers = tierAgreement('vga-tiers', 'vga', vgaFiles, ['vga']);
export const tiaTiers = tierAgreement('tia-tiers', 'tia', tiaFiles, ['tia']);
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
export const mos6532Tiers = tierAgreement('mos6532-tiers', 'mos6532', ['machines/mos6532/mos6532.ugm'], ['mos6532']);
export const dpcTiers = tierAgreement('dpc-tiers', 'dpc', ['machines/dpc/dpc.ugm'], ['dpc']);
export const atari2600Tiers = tierAgreement('atari2600-tiers', 'atari2600', ATARI2600_FILES, setupRoots('atari2600'));
export const uxnTiers = tierAgreement('uxn-tiers', 'uxn', uxnFiles, ['varvara_computer']);
export const zmachineTiers = tierAgreement('zmachine-tiers', 'zmachine', zmachineFiles, ['zmachine_v3', 'zmachine_v4', 'zmachine_v5', 'zmachine_v8']);
export const zx48Tiers = tierAgreement('zx48-tiers', 'zx48', zx48Files, ['zx48']);
export const adlibTiers = tierAgreement('adlib-tiers', 'adlib', ['machines/adlib/adlib.ugm', ...ym3812Files], ['adlib_card']);
export const colecovisionTiers = tierAgreement('colecovision-tiers', 'colecovision', ['machines/colecovision/colecovision.ugm', 'machines/tms9918/tms9918.ugm', 'machines/sn76489/sn76489.ugm', 'machines/z80/z80.ugm'], ['colecovision']);
export const soundblasterTiers = tierAgreement('soundblaster-tiers', 'soundblaster', ['machines/soundblaster/soundblaster.ugm', ...ym3812Files], ['sound_blaster']);
export const agiTiers = tierAgreement('agi-tiers', 'agi', ['machines/agi/agi.ugm'], ['agi_v2']);
