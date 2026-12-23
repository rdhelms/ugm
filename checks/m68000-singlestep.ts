// Reruns the SingleStepTests 680x0 corpus for the 68000 (https://github.com/SingleStepTests/680x0, 68000/v1)
// against machines/m68000 on the compiled tier, the fastest tier on it as measured (the other tiers agree with it by
// the machine's tier agreement check, checks/tiers.ts). The corpus states no licence; it is fetched at test time from
// its publisher and never stored in this repository. Each corpus file holds the cases of one operation; a case
// gives the registers, the prefetch queue and memory before one instruction, the bus transactions and idle
// clocks of the instruction, its length in clocks, and the state after it. Every one of them is compared: each
// transaction's kind, length, function code, address, size and value, the idle clocks between them, the length,
// every register, the status register, the prefetch queue, and every memory byte the case lists. Two cases of ASL.b and
// the order of CHK's bus cycles are corrected (CORRECTIONS and chkIdleFirst below, with the reasons). The unit of the
// result is the operation (one corpus file): it passes when all of its cases pass.

import { elaborate } from '../src/elaborate.ts';
import type { Executor, Tier } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Case, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = 'e0d5ece9670205cc84a0101081837deb446f86a3';
export const FILES = ['machines/m68000/m68000.ugm', 'machines/m68000/bench.ugm'];

// The operations of the corpus, one file each.
export const OPERATIONS: string[] = (
  'ABCD ADD.b ADD.l ADD.w ADDA.l ADDA.w ADDX.b ADDX.l ADDX.w AND.b AND.l AND.w ANDItoCCR ANDItoSR ASL.b ASL.l ' +
  'ASL.w ASR.b ASR.l ASR.w BCHG BCLR BSET BSR BTST Bcc CHK CLR.b CLR.l CLR.w CMP.b CMP.l CMP.w CMPA.l CMPA.w ' +
  'DBcc DIVS DIVU EOR.b EOR.l EOR.w EORItoCCR EORItoSR EXG EXT.l EXT.w JMP JSR LEA LINK LSL.b LSL.l LSL.w LSR.b ' +
  'LSR.l LSR.w MOVE.b MOVE.l MOVE.q MOVE.w MOVEA.l MOVEA.w MOVEM.l MOVEM.w MOVEP.l MOVEP.w MOVEfromSR ' +
  'MOVEfromUSP MOVEtoCCR MOVEtoSR MOVEtoUSP MULS MULU NBCD NEG.b NEG.l NEG.w NEGX.b NEGX.l NEGX.w NOP NOT.b NOT.l ' +
  'NOT.w OR.b OR.l OR.w ORItoCCR ORItoSR PEA RESET ROL.b ROL.l ROL.w ROR.b ROR.l ROR.w ROXL.b ROXL.l ROXL.w ' +
  'ROXR.b ROXR.l ROXR.w RTE RTR RTS SBCD SUB.b SUB.l SUB.w SUBA.l SUBA.w SUBX.b SUBX.l SUBX.w SWAP Scc TAS TRAP ' +
  'TRAPV TST.b TST.l TST.w UNLINK'
).split(' ');

const url = (op: string): string =>
  `https://raw.githubusercontent.com/SingleStepTests/680x0/${CORPUS_REVISION}/68000/v1/${op}.json.gz`;

type State = Record<string, number> & { prefetch: [number, number]; ram: [number, number][] };
type Transaction = ['n', number] | ['r' | 'w' | 't', number, number, number, '.b' | '.w', number];
export type CorpusCase = { name: string; initial: State; final: State; length: number; transactions: Transaction[] };

// The corpus' registers, as registers and register memories of the description. A7 is the stack pointer of the
// mode that SR selects; the other one is osp. PC is the address of the next instruction, 4 below prefetch_at.
function registers(s: State): { regs: [string, bigint][]; cells: Cell[] } {
  const supervisor = (s.sr & 0x2000) !== 0;
  const cells: Cell[] = [];
  for (let k = 0; k < 8; k++) cells.push({ mem: 'cpu.d', index: k, value: BigInt(s[`d${k}`] >>> 0) });
  for (let k = 0; k < 7; k++) cells.push({ mem: 'cpu.a', index: k, value: BigInt(s[`a${k}`] >>> 0) });
  cells.push({ mem: 'cpu.a', index: 7, value: BigInt((supervisor ? s.ssp : s.usp) >>> 0) });
  const regs: [string, bigint][] = [
    ['cpu.osp', BigInt((supervisor ? s.usp : s.ssp) >>> 0)],
    ['cpu.sr', BigInt(s.sr)],
    ['cpu.prefetch_at', BigInt((s.pc + 4) >>> 0)],
    ['cpu.prefetch0', BigInt(s.prefetch[0])],
    ['cpu.prefetch1', BigInt(s.prefetch[1])],
  ];
  return { regs, cells };
}

const ramCells = (s: State): Cell[] => s.ram.map(([at, v]) => ({ mem: 'ram', index: at & 0xffffff, value: BigInt(v) }));

// Consecutive idle periods as one.
function merged(list: Transaction[]): Transaction[] {
  const out: Transaction[] = [];
  for (const t of list) {
    const last = out[out.length - 1];
    if (t[0] === 'n' && last && last[0] === 'n') last[1] += t[1];
    else out.push([...t] as Transaction);
  }
  return out;
}

type Pins = { as: number; rw: number; uds: number; lds: number; fc: number; addr: number; data: number; din: number };

// The transactions and idle periods that the outputs after each clock show. A transaction is a run of clocks with
// as asserted and the clock before it.
function transactions(clocks: Pins[]): Transaction[] {
  const out: Transaction[] = [];
  let k = 0;
  const idle = (): void => {
    const last = out[out.length - 1];
    if (last && last[0] === 'n') last[1]++;
    else out.push(['n', 1]);
  };
  while (k < clocks.length) {
    if (clocks[k].as === 0 && k + 1 < clocks.length && clocks[k + 1].as === 1) {
      let j = k + 1;
      while (j < clocks.length && clocks[j].as === 1) j++;
      const run = clocks.slice(k + 1, j);
      const last = run[run.length - 1];
      const writes = run.some((c) => c.rw === 0);
      const reads = run.some((c) => c.rw === 1);
      const kind = writes && reads ? 't' : writes ? 'w' : 'r';
      const byte = !(last.uds && last.lds);
      const odd = byte && last.lds === 1 && last.uds === 0;
      const address = last.addr * 2 + (odd ? 1 : 0);
      const word = kind === 'r' ? last.din : last.data;
      const value = byte ? (odd ? word & 0xff : word >> 8) : word;
      out.push([kind, j - k, last.fc, address, byte ? '.b' : '.w', value]);
      k = j;
    } else {
      idle();
      k++;
    }
  }
  return out;
}

const show = (t: Transaction): string =>
  t[0] === 'n' ? `n${t[1]}` : `${t[0]}${t[1]} fc${t[2]} ${t[3].toString(16)}${t[4]}=${t[5].toString(16)}`;

export class Bench {
  readonly runner: CaseRunner<Executor>;
  private readonly slot: Record<keyof Pins, number>;

  constructor(runner: CaseRunner<Executor>) {
    this.runner = runner;
    const m = runner.machine;
    const at = (p: string): number => m.signalSlot(p);
    this.slot = {
      as: at('cpu.as'), rw: at('cpu.rw'), uds: at('cpu.uds'), lds: at('cpu.lds'), fc: at('cpu.fc'),
      addr: at('cpu.addr'), data: at('cpu.data'), din: at('cpu.din'),
    };
  }

  private pins(m: Executor): Pins {
    const s = (slot: number): number => m.signalNumber(slot);
    const k = this.slot;
    return {
      as: s(k.as), rw: s(k.rw), uds: s(k.uds), lds: s(k.lds), fc: s(k.fc), addr: s(k.addr), data: s(k.data), din: s(k.din),
    };
  }

  // Runs one case; returns null when it passes, or its differences.
  run(c: CorpusCase): string | null {
    const before = registers(c.initial);
    const after = registers(c.final);
    const clocks: Pins[] = [];
    const test: Case<Executor> = {
      name: c.name,
      regs: [...before.regs, ['cpu.boundary', 1n]], // at an instruction, not at the reset exception of power-on
      cells: [...before.cells, ...ramCells(c.initial)],
      ticks: c.length,
      // The outputs after each clock; the transactions are compared once all have run.
      signals: (m, t) => {
        if (t === 0) return null;
        const p = this.pins(m);
        clocks.push(p);
        if (p.as === 1 && p.rw === 0) {
          if (p.uds) this.runner.touch('ram', p.addr * 2);
          if (p.lds) this.runner.touch('ram', p.addr * 2 + 1);
        }
        if (t < c.length) return null;
        const got = transactions(clocks);
        const want = merged(c.transactions);
        for (let k = 0; k < Math.max(got.length, want.length); k++) {
          const g = got[k];
          const w = want[k];
          if (!g || !w || show(g) !== show(w)) {
            return `transaction ${k + 1} is ${g ? show(g) : 'missing'}, expected ${w ? show(w) : 'none'}`;
          }
        }
        return null;
      },
      expectRegs: after.regs,
      expectCells: [...after.cells, ...ramCells(c.final)],
    };
    const diffs = this.runner.run(test);
    return diffs.length === 0 ? null : `${c.name}: ${diffs.slice(0, 4).join('; ')}`;
  }
}

export async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export function m68000Design(texts: string[]) {
  return elaborate(FILES.map((file, k) => ({ file, text: texts[k] })), 'm68000_bench');
}

// Runs every case of one operation on one bench.
export function runCases(bench: Bench, op: string, cases: CorpusCase[]): ItemResult {
  const item: ItemResult = { id: op, passed: 0, total: cases.length, failures: [] };
  for (const c of cases) {
    const f = bench.run(c);
    if (f === null) item.passed++;
    else if (item.failures.length < 3) item.failures.push(f);
  }
  return item;
}

// Corpus cases whose expected final state is wrong, with the corrected values. Each correction cites the public report
// of the error in the corpus' issue tracker; the corrected values are what that report gives, and the case is compared
// with the corrected final state in place of the published one.
type Correction = { operation: string; name: string; report: string; final: Partial<Record<string, number>> };
export const CORRECTIONS: Correction[] = [
  // ASL.b #2,D2 changes only the low byte of D2: 0xBE shifted left twice is 0xF8, with N, V set and X, C clear.
  {
    operation: 'ASL.b', name: 'e502 [ASL.b Q, D2] 1583', report: 'https://github.com/SingleStepTests/680x0/issues/4',
    final: { d2: 0xcdfb7ff8, sr: 0x270a },
  },
  // ASL.b #2,D2 changes only the low byte of D2: 0x7D shifted left twice is 0xF4. The published status register is right.
  {
    operation: 'ASL.b', name: 'e502 [ASL.b Q, D2] 1761', report: 'https://github.com/SingleStepTests/680x0/issues/4',
    final: { d2: 0x417c7ef4 },
  },
];

// The bus cycles of a CHK after the read of its operand, as an Amiga 500 runs them. The corpus gives first a read of the
// word that follows the instruction's last word, then 6 idle clocks, or, when the instruction traps, 4 or 6 and the
// exception's three writes. Photographs of a real Amiga 500 that runs vAmigaTS (https://github.com/dirkwhoffmann/vAmigaTS)
// show the idle clocks first, then the read, or, when the instruction traps, no read, and its 4 clocks idle too:
// CPU/IPL/CHK/CHK1 (CHK1_A500_ECS.JPG) by when an interrupt still comes before the next instruction, and
// CPU/Timing/CHK/CHK3 (CHK3_A500_ECS.JPG) by when the exception's handler starts while the picture takes bus cycles.
// The length and the final state are the same in both orders. An address error of the operand's read writes seven words
// and is as published.
export function chkIdleFirst(list: Transaction[]): Transaction[] {
  const k = merged(list);
  const writes = k.filter((t) => t[0] === 'w').length;
  if (writes === 7) return k;
  const at = (writes === 0 ? k.length : k.findIndex((t) => t[0] === 'w')) - 2;
  const read = k[at];
  const idle = k[at + 1];
  if (!read || read[0] !== 'r' || idle[0] !== 'n') throw new Error('a CHK of the corpus is not as the correction expects');
  return merged([...k.slice(0, at), ...(writes === 0 ? [idle, read] : [['n', idle[1] + read[1]] as Transaction]), ...k.slice(at + 2)]);
}

// The cases of one operation with the corrections above applied. Throws when a correction names no case, so that a
// correction cannot silently stop applying.
export function corrected(op: string, cases: CorpusCase[]): CorpusCase[] {
  for (const fix of CORRECTIONS.filter((f) => f.operation === op)) {
    const c = cases.find((k) => k.name === fix.name);
    if (!c) throw new Error(`correction for ${fix.name}: no such case in ${op}`);
    Object.assign(c.final, fix.final);
  }
  if (op === 'CHK') for (const c of cases) c.transactions = chkIdleFirst(c.transactions);
  return cases;
}

// Every tier runs in one pass over the corpus, so that each corpus file is fetched and parsed once.
const TIERS: [string, Tier][] = [['compiled', compiled]];
const corpusRun = runOnce(runCorpus);
// The run over the whole corpus is among the longest tests, so it is divided into shares (Check.divide); its units are
// the operations.
const divide = { slices: 6, units: async () => OPERATIONS };

// With `only`, the operations it names (unitsOfRun).
async function runCorpus(env: CheckEnv, only?: readonly string[]): Promise<Map<string, ItemResult[]>> {
  const operations = unitsOfRun(OPERATIONS, only);
  const design = m68000Design(await Promise.all(FILES.map((file) => env.text(file))));
  const benches = TIERS.map(([name, tier]) => ({ name, bench: new Bench(new CaseRunner<Executor>(design, tier)), items: [] as ItemResult[] }));
  // Fetch up to eight files ahead of the one being run; parse and run one file at a time.
  const fetching: Promise<Uint8Array>[] = [];
  for (let k = 0; k < operations.length; k++) {
    while (fetching.length < Math.min(k + 8, operations.length)) fetching.push(env.fetch(url(operations[fetching.length])));
    const cases = corrected(operations[k], JSON.parse(await gunzip(await fetching[k])) as CorpusCase[]);
    delete fetching[k];
    for (const b of benches) b.items.push(runCases(b.bench, operations[k], cases));
  }
  return new Map(benches.map((b) => [b.name, b.items]));
}

// The corpus on the compiled tier: the evidence that the description matches the original.
export const m68000SingleStep: Check = {
  id: 'm68000-singlesteptests',
  machine: 'm68000',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: this.id, unit: 'operation', items: (await corpusRun(env, units)).get('compiled')! };
  },
};
