// Reruns the SingleStepTests sm83 corpus (https://github.com/SingleStepTests/sm83, MIT licence) against
// machines/sm83 on the reference interpreter and on the compiled tier. Each corpus file holds 1000 cases of one
// opcode; a case gives the registers and memory before one instruction, the bus in each of its machine cycles,
// and the registers and memory after it. Every one of them is compared: the address, the data and the kind of
// each machine cycle (read, write, or internal), every register the corpus names (including IME and, for EI, the
// pending IME), and every memory cell. The unit of the result is the opcode (one corpus file): it passes when all
// of its cases pass.

import { elaborate, interpreter, type Executor, type Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { CaseRunner, type Case, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = 'f9c30210245dd691661db39f5ace022c465ecc2f';
const FILES = ['machines/sm83/sm83.ugm', 'machines/sm83/bench.ugm'];

const hex2 = (n: number): string => n.toString(16).padStart(2, '0');
const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_, k) => from + k);

// The 11 opcodes that the SM83 does not define, and the CB prefix alone, have no corpus file.
const UNDEFINED = new Set([0xcb, 0xd3, 0xdb, 0xdd, 0xe3, 0xe4, 0xeb, 0xec, 0xed, 0xf4, 0xfc, 0xfd]);

export const CORPUS_FILES: string[] = [
  ...range(0, 256).filter((n) => !UNDEFINED.has(n)).map(hex2),
  ...range(0, 256).map((n) => `cb ${hex2(n)}`),
];

const url = (file: string): string =>
  `https://raw.githubusercontent.com/SingleStepTests/sm83/${CORPUS_REVISION}/v1/${encodeURIComponent(`${file}.json`)}`;

type State = Record<string, number> & { ram: [number, number][] };
type CorpusCase = { name: string; initial: State; final: State; cycles: ([number | null, number | null, string] | null)[] };

// The corpus' registers, as registers of the description. `ei` (1 when EI has run and IME is not yet set) is
// compared where the corpus gives it.
function registers(s: State): [string, bigint][] {
  const pair = (hi: string, lo: string): number => (s[hi] << 8) | s[lo];
  const regs: [string, number][] = [
    ['pc', s.pc], ['sp', s.sp], ['a', s.a], ['f', s.f],
    ['bc', pair('b', 'c')], ['de', pair('d', 'e')], ['hl', pair('h', 'l')], ['ime', s.ime],
  ];
  if (s.ei !== undefined) regs.push(['ime_next', s.ei]);
  return regs.map(([k, v]) => [`cpu.${k}`, BigInt(v)]);
}

const ramCells = (s: State): Cell[] => s.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }));

class Bench {
  readonly runner: CaseRunner<Executor>;
  private readonly pins: Record<'addr' | 'data' | 'din' | 'rd' | 'wr', number>;

  constructor(m: CaseRunner<Executor>) {
    this.runner = m;
    const at = (p: string): number => m.machine.signalSlot(`cpu.${p}`);
    this.pins = { addr: at('addr'), data: at('data'), din: at('din'), rd: at('rd'), wr: at('wr') };
  }

  // The bus of a machine cycle, in the corpus' notation: address, data, and "rwm" with "-" for a signal not
  // asserted (m is asserted with r or w).
  private bus(m: Executor): [number, number, string] {
    const s = (slot: number): number => m.signalNumber(slot);
    const p = this.pins;
    const r = s(p.rd) === 1;
    const w = s(p.wr) === 1;
    return [s(p.addr), r ? s(p.din) : s(p.data), `${r ? 'r' : '-'}${w ? 'w' : '-'}${r || w ? 'm' : '-'}`];
  }

  // Runs one case; returns null when it passes, or its differences.
  run(c: CorpusCase): string | null {
    const test: Case<Executor> = {
      name: c.name,
      // The first cycle fetches the opcode at PC.
      regs: [...registers(c.initial), ['cpu.ab', BigInt(c.initial.pc)]],
      cells: ramCells(c.initial),
      ticks: c.cycles.length,
      // The corpus lists the bus during each machine cycle.
      signals: (m, t) => {
        if (t === c.cycles.length) return null;
        const want = c.cycles[t];
        const got = this.bus(m);
        if (got[2][1] === 'w') this.runner.touch('ram', got[0]);
        if (want === null) return null;
        const [addr, data, flags] = want;
        if ((addr !== null && got[0] !== addr) || (data !== null && got[1] !== data) || got[2] !== flags) {
          const show = (a: number | null, d: number | null, f: string): string =>
            `${a === null ? '----' : a.toString(16).padStart(4, '0')} ${d === null ? '--' : hex2(d)} ${f}`;
          return `cycle ${t + 1}: bus is ${show(...got)}, expected ${show(addr, data, flags)}`;
        }
        return null;
      },
      expectRegs: registers(c.final),
      expectCells: ramCells(c.final),
    };
    const diffs = this.runner.run(test);
    return diffs.length === 0 ? null : `${c.name}: ${diffs.slice(0, 4).join('; ')}`;
  }
}

// Every tier runs in one pass over the corpus, so that each corpus file is fetched and parsed once.
const TIERS: [string, Tier][] = [['reference', interpreter], ['compiled', compiled], ['closure', closures], ['wasm', wasm]];
const runs = new WeakMap<CheckEnv, Promise<Map<string, ItemResult[]>>>();

function corpusRun(env: CheckEnv): Promise<Map<string, ItemResult[]>> {
  let r = runs.get(env);
  if (!r) {
    r = runCorpus(env);
    runs.set(env, r);
  }
  return r;
}

async function runCorpus(env: CheckEnv): Promise<Map<string, ItemResult[]>> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sm83_bench');
  const benches = TIERS.map(([name, tier]) => ({ name, bench: new Bench(new CaseRunner<Executor>(design, tier)), items: [] as ItemResult[] }));
  const fetching: Promise<Uint8Array>[] = [];
  for (let k = 0; k < CORPUS_FILES.length; k++) {
    while (fetching.length < Math.min(k + 8, CORPUS_FILES.length)) fetching.push(env.fetch(url(CORPUS_FILES[fetching.length])));
    const cases = JSON.parse(new TextDecoder().decode(await fetching[k])) as CorpusCase[];
    delete fetching[k];
    for (const b of benches) {
      const item: ItemResult = { id: CORPUS_FILES[k], passed: 0, total: cases.length, failures: [] };
      for (const c of cases) {
        const f = b.bench.run(c);
        if (f === null) item.passed++;
        else if (item.failures.length < 3) item.failures.push(f);
      }
      b.items.push(item);
    }
  }
  return new Map(benches.map((b) => [b.name, b.items]));
}

// The corpus on the reference interpreter: the evidence that the description matches the original.
export const sm83SingleStep: Check = {
  id: 'sm83-singlesteptests',
  machine: 'sm83',
  sharedRun: 'sm83-singlesteptests',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env)).get('reference')! };
  },
};

// The same corpus on the compiled tier (src/compile.ts).
export const sm83SingleStepCompiled: Check = {
  id: 'sm83-singlesteptests-compiled',
  machine: 'sm83',
  sharedRun: 'sm83-singlesteptests',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env)).get('compiled')! };
  },
};

// The same corpus on the closure tier (src/closure.ts).
export const sm83SingleStepClosure: Check = {
  id: 'sm83-singlesteptests-closure',
  machine: 'sm83',
  sharedRun: 'sm83-singlesteptests',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env)).get('closure')! };
  },
};

// The same corpus on the WebAssembly tier (src/wasm.ts).
export const sm83SingleStepWasm: Check = {
  id: 'sm83-singlesteptests-wasm',
  machine: 'sm83',
  sharedRun: 'sm83-singlesteptests',
  async run(env: CheckEnv): Promise<CheckResult> {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env)).get('wasm')! };
  },
};
