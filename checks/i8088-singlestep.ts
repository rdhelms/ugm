// Reruns the SingleStepTests 8088 corpus, version 2 (https://github.com/SingleStepTests/8088, MIT licence),
// against machines/i8088 on the reference interpreter. The publisher recorded every case from an AMD D8088 of 1982
// running in maximum mode. Each corpus file holds the cases of one opcode, or of one operation (the reg field of
// the ModR/M byte) of a group opcode; a case gives the registers and memory before one instruction, the bus in
// every cycle of it, and the registers and memory it changed. Compared here: every register and every memory byte
// after the instruction, with the flags that the publisher's metadata marks undefined for that opcode left out.
// Not compared yet: the bus cycle by cycle, and the instruction queue. The unit of the result is the operation (one
// corpus file: an opcode, or one operation of a group opcode): it passes when all of its cases pass.
//
// Each case starts with the queue empty at CS:IP, so the instruction's bytes are fetched from memory (which the
// case holds); the publisher's note that per-cycle validation alone needs the queue is followed. A case ends when
// the description says that the instruction is done.

import { elaborate, interpreter, type Executor, type Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { CaseRunner, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = 'a5ac055e1fc4a264ee0b60d96bd94d47d373a067';
const FILES = ['machines/i8088/i8088.ugm', 'machines/i8088/bench.ugm'];
const BASE = `https://raw.githubusercontent.com/SingleStepTests/8088/${CORPUS_REVISION}/v2`;
const MAX_TICKS = 40000;

type Entry = { status: string; 'flags-mask'?: number };
type Metadata = { opcodes: Record<string, Entry & { reg?: Record<string, Entry> }> };

// The corpus files and the mask of the flags each compares: every opcode and every operation of a group opcode
// that the metadata gives a status other than prefix, fpu or undefined, except those the corpus has no file for
// (0Fh, 9Bh WAIT, F4h HLT). A group whose only defined operation is the first is one file named for the opcode.
const NO_FILE = new Set(['0F', '9B', 'F4']);
const TESTED = (e: Entry): boolean => !['prefix', 'fpu', 'undefined'].includes(e.status);

export function corpusFiles(meta: Metadata): { file: string; mask: number }[] {
  const out: { file: string; mask: number }[] = [];
  for (const [op, e] of Object.entries(meta.opcodes)) {
    if (e.reg) {
      const defined = Object.entries(e.reg).filter(([, x]) => TESTED(x));
      if (defined.length === 1 && defined[0][0] === '0') out.push({ file: op, mask: defined[0][1]['flags-mask'] ?? 0xFFFF });
      else for (const [g, x] of defined) out.push({ file: `${op}.${g}`, mask: x['flags-mask'] ?? 0xFFFF });
    } else if (TESTED(e) && !NO_FILE.has(op)) {
      out.push({ file: op, mask: e['flags-mask'] ?? 0xFFFF });
    }
  }
  return out;
}

type Regs = Record<'ax' | 'bx' | 'cx' | 'dx' | 'cs' | 'ss' | 'ds' | 'es' | 'sp' | 'bp' | 'si' | 'di' | 'ip' | 'flags', number>;
type CorpusCase = {
  name: string;
  initial: { regs: Regs; ram: [number, number][] };
  final: { regs: Partial<Regs>; ram: [number, number][] };
};

// The general registers and segment registers, as the description numbers them.
const GENERAL: (keyof Regs)[] = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di'];
const SEGMENT: (keyof Regs)[] = ['es', 'cs', 'ss', 'ds'];

function registerCells(r: Regs): Cell[] {
  return [
    ...GENERAL.map((k, index) => ({ mem: 'cpu.r', index, value: BigInt(r[k]) })),
    ...SEGMENT.map((k, index) => ({ mem: 'cpu.sr', index, value: BigInt(r[k]) })),
  ];
}

const hex = (n: number | bigint): string => n.toString(16);

class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly flags: number;
  private readonly done: number;
  private readonly wr: number;
  private readonly io: number;
  private readonly addr: number;

  constructor(runner: CaseRunner<Executor>) {
    this.runner = runner;
    const m = runner.machine;
    this.flags = m.regSlot('cpu.flags');
    this.done = m.signalSlot('cpu.done');
    this.wr = m.signalSlot('cpu.wr');
    this.io = m.signalSlot('cpu.io');
    this.addr = m.signalSlot('cpu.addr');
  }

  run(c: CorpusCase, mask: number): string | null {
    const before = c.initial.regs;
    const after: Regs = { ...before, ...c.final.regs };
    const diffs = this.runner.run({
      name: c.name,
      regs: [['cpu.ip', BigInt(before.ip)], ['cpu.pf', BigInt(before.ip)], ['cpu.flags', BigInt(before.flags)]],
      cells: [...registerCells(before), ...c.initial.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }))],
      ticks: MAX_TICKS,
      signals: (m) => {
        if (m.signalValue(this.wr) === 1n && m.signalValue(this.io) === 0n) this.runner.touch('ram', Number(m.signalValue(this.addr)));
        return null;
      },
      until: (m) => m.signalValue(this.done) === 1n,
      expectRegs: [['cpu.ip', BigInt(after.ip)]],
      expectCells: [...registerCells(after), ...c.final.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }))],
    });
    const got = Number(this.runner.machine.regValue(this.flags));
    if ((got & mask) !== (after.flags & mask)) diffs.push(`flags are ${hex(got)}, expected ${hex(after.flags)} (compared under mask ${hex(mask)})`);
    return diffs.length === 0 ? null : `${c.name}: ${diffs.slice(0, 4).join('; ')}`;
  }
}

// Every tier runs in one pass over the corpus, so that each corpus file is fetched and parsed once.
const TIERS: [string, Tier][] = [['reference', interpreter], ['compiled', compiled], ['closure', closures], ['wasm', wasm]];
// The runs made so far, by env and then by the units run (all of them when not given).
const runs = new WeakMap<CheckEnv, Map<string, Promise<Map<string, ItemResult[]>>>>();

function corpusRun(env: CheckEnv, units?: readonly string[]): Promise<Map<string, ItemResult[]>> {
  const byUnits = runs.get(env) ?? new Map<string, Promise<Map<string, ItemResult[]>>>();
  runs.set(env, byUnits);
  const key = units ? JSON.stringify(units) : '';
  let r = byUnits.get(key);
  if (!r) {
    r = runCorpus(env, units);
    byUnits.set(key, r);
  }
  return r;
}

const metadata = async (env: CheckEnv): Promise<Metadata> => JSON.parse(new TextDecoder().decode(await env.fetch(`${BASE}/metadata.json`))) as Metadata;

// The run over the whole corpus is much longer than any other test, so it is divided into shares
// (Check.divide); its units are the corpus files.
const divide = { slices: 10, units: async (env: CheckEnv) => corpusFiles(await metadata(env)).map((f) => f.file) };

export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// With `only`, the corpus files it names, in corpus order; it fails when it names a file that the corpus does not have.
export async function runCorpus(env: CheckEnv, only?: readonly string[], tiers: [string, Tier][] = TIERS): Promise<Map<string, ItemResult[]>> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'i8088_bench');
  const all = corpusFiles(await metadata(env));
  const unknown = (only ?? []).filter((f) => !all.some((x) => x.file === f));
  if (unknown.length > 0) throw new Error(`the corpus has no files ${unknown.join(', ')}`);
  const files = all.filter((f) => !only || only.includes(f.file));
  const benches = tiers.map(([name, tier]) => ({ name, bench: new Bench(new CaseRunner<Executor>(design, tier)), items: [] as ItemResult[] }));
  // Fetch up to four files ahead of the one being run, and parse and run one file at a time.
  const fetching: Promise<Uint8Array>[] = [];
  for (let k = 0; k < files.length; k++) {
    while (fetching.length < Math.min(k + 4, files.length)) fetching.push(env.fetch(`${BASE}/${files[fetching.length].file}.json.gz`));
    const cases = JSON.parse(new TextDecoder().decode(await gunzip(await fetching[k]))) as CorpusCase[];
    delete fetching[k];
    for (const b of benches) {
      const item: ItemResult = { id: files[k].file, passed: 0, total: cases.length, failures: [] };
      for (const c of cases) {
        const f = b.bench.run(c, files[k].mask);
        if (f === null) item.passed++;
        else if (item.failures.length < 3) item.failures.push(f);
      }
      b.items.push(item);
    }
  }
  return new Map(benches.map((b) => [b.name, b.items]));
}

// The corpus on the reference interpreter: the evidence that the description matches the original.
export const i8088SingleStep: Check = {
  id: 'i8088-singlesteptests',
  machine: 'i8088',
  sharedRun: 'i8088-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'operation', items: (await corpusRun(env, units)).get('reference')! };
  },
};

// The same corpus on the compiled tier (src/compile.ts).
export const i8088SingleStepCompiled: Check = {
  id: 'i8088-singlesteptests-compiled',
  machine: 'i8088',
  sharedRun: 'i8088-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'operation', items: (await corpusRun(env, units)).get('compiled')! };
  },
};

// The same corpus on the closure tier (src/closure.ts).
export const i8088SingleStepClosure: Check = {
  id: 'i8088-singlesteptests-closure',
  machine: 'i8088',
  sharedRun: 'i8088-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'operation', items: (await corpusRun(env, units)).get('closure')! };
  },
};

// The same corpus on the WebAssembly tier (src/wasm.ts).
export const i8088SingleStepWasm: Check = {
  id: 'i8088-singlesteptests-wasm',
  machine: 'i8088',
  sharedRun: 'i8088-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'operation', items: (await corpusRun(env, units)).get('wasm')! };
  },
};
