// Reruns the SingleStepTests Z80 corpus (https://github.com/SingleStepTests/z80, MIT licence) against
// machines/z80 on the reference interpreter. Each corpus file holds 1000 cases of one opcode; a case gives the
// registers and memory before one instruction, the bus after each T-state, the I/O transfers, and the registers
// and memory after the instruction. Every one of them is compared: the address and data buses (where the corpus
// gives a value), the four control signals, every register the corpus names, every memory cell, and every port
// written. The unit of the result is the opcode (one corpus file): it passes when all of its cases pass.

import { elaborate, interpreter, type Executor, type Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Case, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = 'ebe1875d48f374bcfd4b505d8eb8ee751568b5f7';
const FILES = ['machines/z80/z80.ugm', 'machines/z80/bench.ugm'];

const hex2 = (n: number): string => n.toString(16).padStart(2, '0');
const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_, k) => from + k);
const notPrefix = (n: number): boolean => n !== 0xcb && n !== 0xdd && n !== 0xed && n !== 0xfd;

// The names of the corpus files. The corpus has no file for a prefix alone, nor for the ED opcodes that do
// nothing.
export const CORPUS_FILES: string[] = [
  ...range(0, 256).filter(notPrefix).map(hex2),
  ...range(0, 256).map((n) => `cb ${hex2(n)}`),
  ...range(0, 256).filter(notPrefix).map((n) => `dd ${hex2(n)}`),
  ...range(0, 256).filter(notPrefix).map((n) => `fd ${hex2(n)}`),
  ...[...range(0x40, 0x80), ...[0xa0, 0xa8, 0xb0, 0xb8].flatMap((n) => range(n, n + 4))].map((n) => `ed ${hex2(n)}`),
  ...range(0, 256).map((n) => `dd cb __ ${hex2(n)}`),
  ...range(0, 256).map((n) => `fd cb __ ${hex2(n)}`),
];

const url = (file: string): string =>
  `https://raw.githubusercontent.com/SingleStepTests/z80/${CORPUS_REVISION}/v1/${encodeURIComponent(`${file}.json`)}`;

type State = Record<string, number> & { ram: [number, number][] };
type CorpusCase = {
  name: string;
  initial: State;
  final: State;
  cycles: [number | null, number | null, string][];
  ports?: [number, number, 'r' | 'w'][];
};

// The corpus' registers, as registers of the description.
function registers(s: State): [string, bigint][] {
  const pair = (hi: string, lo: string): number => (s[hi] << 8) | s[lo];
  const regs: [string, number][] = [
    ['pc', s.pc], ['sp', s.sp], ['a', s.a], ['f', s.f],
    ['bc', pair('b', 'c')], ['de', pair('d', 'e')], ['hl', pair('h', 'l')],
    ['af_alt', s.af_], ['bc_alt', s.bc_], ['de_alt', s.de_], ['hl_alt', s.hl_],
    ['ix', s.ix], ['iy', s.iy], ['i', s.i], ['r', s.r], ['wz', s.wz],
    ['iff1', s.iff1], ['iff2', s.iff2], ['im', s.im],
    ['q', s.q], ['after_ei', s.ei], ['after_ld_a_ir', s.p],
  ];
  return regs.map(([k, v]) => [`cpu.${k}`, BigInt(v)]);
}

const ramCells = (s: State): Cell[] => s.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }));

class Bench {
  readonly runner: CaseRunner<Executor>;
  private readonly pins: Record<'addr' | 'data' | 'rd' | 'wr' | 'mreq' | 'iorq', number>;

  constructor(m: CaseRunner<Executor>) {
    this.runner = m;
    const at = (p: string): number => m.machine.signalSlot(`cpu.${p}`);
    this.pins = { addr: at('addr'), data: at('data'), rd: at('rd'), wr: at('wr'), mreq: at('mreq'), iorq: at('iorq') };
  }

  // The bus after a tick, in the corpus' notation: address, data, and "rwmi" with "-" for a signal not asserted.
  private bus(m: Executor): [number, number, string] {
    const s = (slot: number): number => m.signalNumber(slot);
    const p = this.pins;
    const flags = `${s(p.rd) ? 'r' : '-'}${s(p.wr) ? 'w' : '-'}${s(p.mreq) ? 'm' : '-'}${s(p.iorq) ? 'i' : '-'}`;
    return [s(p.addr), s(p.data), flags];
  }

  // Runs one case; returns null when it passes, or its differences.
  run(c: CorpusCase): string | null {
    const ports = c.ports ?? [];
    const portCells = (dir: 'r' | 'w'): Cell[] =>
      ports.filter((x) => x[2] === dir).map(([index, v]) => ({ mem: 'ports', index, value: BigInt(v) }));
    const test: Case<Executor> = {
      name: c.name,
      regs: registers(c.initial),
      cells: [...ramCells(c.initial), ...portCells('r')],
      ticks: c.cycles.length,
      // The corpus lists the bus after each T-state.
      signals: (m, t) => {
        if (t === 0) return null;
        const [addr, data, flags] = c.cycles[t - 1];
        const got = this.bus(m);
        if (got[2][1] === 'w') this.runner.touch(got[2][2] === 'm' ? 'ram' : 'ports', got[0]);
        if ((addr !== null && got[0] !== addr) || (data !== null && got[1] !== data) || got[2] !== flags) {
          const show = (a: number | null, d: number | null, f: string): string =>
            `${a === null ? '----' : a.toString(16).padStart(4, '0')} ${d === null ? '--' : hex2(d)} ${f}`;
          return `bus is ${show(...got)}, expected ${show(addr, data, flags)}`;
        }
        return null;
      },
      expectRegs: registers(c.final),
      expectCells: [...ramCells(c.final), ...portCells('w')],
    };
    const diffs = this.runner.run(test);
    return diffs.length === 0 ? null : `${c.name}: ${diffs.slice(0, 4).join('; ')}`;
  }
}

// Every tier runs in one pass over the corpus, so that each corpus file is fetched and parsed once.
const TIERS: [string, Tier][] = [['reference', interpreter], ['compiled', compiled], ['closure', closures], ['wasm', wasm]];
const corpusRun = runOnce(runCorpus);
// The run over the whole corpus is among the longest tests, so it is divided into shares (Check.divide); its units are
// the corpus files.
const divide = { slices: 8, units: async () => CORPUS_FILES };

// With `only`, the corpus files it names (unitsOfRun).
async function runCorpus(env: CheckEnv, only?: readonly string[]): Promise<Map<string, ItemResult[]>> {
  const files = unitsOfRun(CORPUS_FILES, only);
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'z80_bench');
  const benches = TIERS.map(([name, tier]) => ({ name, bench: new Bench(new CaseRunner<Executor>(design, tier)), items: [] as ItemResult[] }));
  // Fetch up to eight files ahead of the one being run, and parse and run one file at a time, so that at most a
  // few corpus files are in memory at once.
  const fetching: Promise<Uint8Array>[] = [];
  for (let k = 0; k < files.length; k++) {
    while (fetching.length < Math.min(k + 8, files.length)) fetching.push(env.fetch(url(files[fetching.length])));
    const cases = JSON.parse(new TextDecoder().decode(await fetching[k])) as CorpusCase[];
    delete fetching[k];
    for (const b of benches) {
      const item: ItemResult = { id: files[k], passed: 0, total: cases.length, failures: [] };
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
export const z80SingleStep: Check = {
  id: 'z80-singlesteptests',
  machine: 'z80',
  sharedRun: 'z80-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).get('reference')! };
  },
};

// The same corpus on the compiled tier (src/compile.ts).
export const z80SingleStepCompiled: Check = {
  id: 'z80-singlesteptests-compiled',
  machine: 'z80',
  sharedRun: 'z80-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).get('compiled')! };
  },
};

// The same corpus on the closure tier (src/closure.ts).
export const z80SingleStepClosure: Check = {
  id: 'z80-singlesteptests-closure',
  machine: 'z80',
  sharedRun: 'z80-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).get('closure')! };
  },
};

// The same corpus on the WebAssembly tier (src/wasm.ts).
export const z80SingleStepWasm: Check = {
  id: 'z80-singlesteptests-wasm',
  machine: 'z80',
  sharedRun: 'z80-singlesteptests',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).get('wasm')! };
  },
};
