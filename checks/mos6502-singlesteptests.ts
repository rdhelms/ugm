// Reruns the SingleStepTests 65x02 corpus (https://github.com/SingleStepTests/65x02, MIT licence) for the NMOS
// 6502 against both descriptions in machines/mos6502 on the reference interpreter. Each case gives the processor
// registers and the RAM before and after one instruction, and the address, data and direction of every bus cycle.
// The bus-cycle description (mos6502_bench) is compared on every bus cycle and on the final state; the
// instruction-level description (mos6502_isa), which has no bus cycles, on the final state. The bus-cycle
// description also runs on the compiled tier (src/compile.ts), compared in the same way. The unit of each result is
// the opcode: an opcode passes when all of its cases pass.

import { elaborate, interpreter, type Design, type Executor, type Tier } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = '2f6980a2d95757486c7bee24355c360e40e2a224';
const FILES = ['machines/mos6502/mos6502.ugm', 'machines/mos6502/bench.ugm', 'machines/mos6502/isa.ugm'];
const JAM = new Set([0x02, 0x12, 0x22, 0x32, 0x42, 0x52, 0x62, 0x72, 0x92, 0xb2, 0xd2, 0xf2]); // opcodes that stop the processor

type State = { pc: number; s: number; a: number; x: number; y: number; p: number; ram: [number, number][] };
type Case = { name: string; initial: State; final: State; cycles: [number, number, 'read' | 'write'][] };

const hex = (op: number): string => op.toString(16).padStart(2, '0');
const url = (op: number): string => `https://raw.githubusercontent.com/SingleStepTests/65x02/${CORPUS_REVISION}/6502/v1/${hex(op)}.json`;

type Level = 'cycles' | 'instructions' | 'compiled' | 'closure' | 'wasm';
type Run = Record<Level, ItemResult[]> & { ms: Record<Level, number> };

// Both descriptions, and the bus-cycle one on the compiled tier, run in one pass over the corpus, so that each corpus
// file is parsed once.
const corpusRun = runOnce(runCorpus);
// The opcodes of the corpus, one file each, as their items name them.
const OPCODES = Array.from({ length: 256 }, (_, op) => hex(op));
// The run over the whole corpus is among the longest tests, so it is divided into shares (Check.divide); its units are
// the opcodes.
const divide = { slices: 8, units: async () => OPCODES };

// With `only`, the opcodes it names (unitsOfRun).
async function runCorpus(env: CheckEnv, only?: readonly string[]): Promise<Run> {
  const ops = unitsOfRun(OPCODES, only).map((h) => parseInt(h, 16));
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  // Fetch every file first (eight at a time), then parse and run one file at a time.
  const queue = [...ops];
  const fetchAll = async (): Promise<void> => {
    for (let op = queue.shift(); op !== undefined; op = queue.shift()) await env.fetch(url(op));
  };
  await Promise.all(Array.from({ length: 8 }, fetchAll));
  const bench = elaborate(sources, 'mos6502_bench');
  const benches = { cycles: new Bench(bench, interpreter), instructions: new IsaBench(elaborate(sources, 'mos6502_isa')), compiled: new Bench(bench, compiled), closure: new Bench(bench, closures), wasm: new Bench(bench, wasm) };
  const run: Run = { cycles: [], instructions: [], compiled: [], closure: [], wasm: [], ms: { cycles: 0, instructions: 0, compiled: 0, closure: 0, wasm: 0 } };
  for (const op of ops) {
    const cases = JSON.parse(new TextDecoder().decode(await env.fetch(url(op)))) as Case[];
    for (const level of ['cycles', 'instructions', 'compiled', 'closure', 'wasm'] as const) {
      const item: ItemResult = { id: hex(op), passed: 0, total: cases.length, failures: [] };
      const start = performance.now();
      for (const c of cases) {
        const f = benches[level].run(c, JAM.has(op));
        if (f === null) item.passed++;
        else if (item.failures.length < 3) item.failures.push(f);
      }
      run.ms[level] += performance.now() - start;
      run[level].push(item);
    }
  }
  return run;
}

// How long each description took on this host, over the opcodes run (every one when `units` is not given).
async function times(env: CheckEnv, units?: readonly string[]): Promise<string[]> {
  const { cycles, instructions } = (await corpusRun(env, units)).ms;
  const over = units ? `${units.length} of the corpus' ${OPCODES.length} opcodes` : 'the corpus';
  return [
    `bus-cycle description: ${(cycles / 1000).toFixed(1)} s for ${over}; instruction-level description: ${(instructions / 1000).toFixed(1)} s (${(cycles / instructions).toFixed(1)} times as fast)`,
  ];
}

export const mos6502SingleStep: Check = {
  id: 'mos6502-singlesteptests',
  machine: 'mos6502',
  sharedRun: 'mos6502-singlesteptests',
  divide,
  async run(env, units) {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).cycles };
  },
};

export const mos6502IsaSingleStep: Check = {
  id: 'mos6502-isa-singlesteptests',
  machine: 'mos6502',
  sharedRun: 'mos6502-singlesteptests',
  divide,
  async run(env, units) {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).instructions };
  },
  notes: times,
};

export const mos6502SingleStepCompiled: Check = {
  id: 'mos6502-singlesteptests-compiled',
  machine: 'mos6502',
  sharedRun: 'mos6502-singlesteptests',
  divide,
  async run(env, units) {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).compiled };
  },
};

export const mos6502SingleStepClosure: Check = {
  id: 'mos6502-singlesteptests-closure',
  machine: 'mos6502',
  sharedRun: 'mos6502-singlesteptests',
  divide,
  async run(env, units) {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).closure };
  },
};

export const mos6502SingleStepWasm: Check = {
  id: 'mos6502-singlesteptests-wasm',
  machine: 'mos6502',
  sharedRun: 'mos6502-singlesteptests',
  divide,
  async run(env, units) {
    return { check: this.id, unit: 'opcode', items: (await corpusRun(env, units)).wasm };
  },
};

// The corpus' registers as registers of each description. Bits 5 and 4 of P are not stored in the processor (they
// exist only in the copies that PHP, BRK and interrupts push, which the bus cycles check), so P is set and
// compared without them.
function cycleRegisters(s: State): [string, bigint][] {
  const p = s.p;
  const regs: [string, number][] = [
    ['pc', s.pc], ['s', s.s], ['a', s.a], ['x', s.x], ['y', s.y],
    ['n', (p >> 7) & 1], ['v', (p >> 6) & 1], ['d', (p >> 3) & 1], ['i', (p >> 2) & 1], ['z', (p >> 1) & 1], ['c', p & 1],
  ];
  return regs.map(([k, v]) => [`cpu.${k}`, BigInt(v)]);
}

function instructionRegisters(s: State): [string, bigint][] {
  return [['pc', s.pc], ['s', s.s], ['a', s.a], ['x', s.x], ['y', s.y], ['p', s.p & 0xcf]].map(([k, v]) => [k as string, BigInt(v)]);
}

const cells = (mem: string, s: State): Cell[] => s.ram.map(([index, v]) => ({ mem, index, value: BigInt(v) }));

// The bus-cycle description, on a given tier: one tick per bus cycle, compared on every cycle and on the final state.
class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly addr: number;
  private readonly rw: number;
  private readonly data: number;
  private readonly sync: number;

  constructor(design: Design, tier: Tier) {
    this.runner = new CaseRunner<Executor>(design, tier);
    const m = this.runner.machine;
    this.addr = m.signalSlot('cpu.addr');
    this.rw = m.signalSlot('cpu.rw');
    this.data = m.signalSlot('data');
    this.sync = m.signalSlot('cpu.sync');
  }

  // Runs one case; returns null when it passes, or the first difference. Unless `halts`, the instruction must
  // end at an instruction boundary: the cycle after the listed ones fetches an opcode.
  run(c: Case, halts: boolean): string | null {
    const m = this.runner.machine;
    const diffs = this.runner.run({
      name: c.name,
      // At an instruction boundary the next cycle reads the opcode at pc.
      regs: [...cycleRegisters(c.initial), ['cpu.ab', BigInt(c.initial.pc)]],
      cells: cells('ram.m', c.initial),
      ticks: c.cycles.length,
      // The corpus lists the bus during each cycle.
      signals: (_m, t) => {
        if (t === c.cycles.length) {
          return halts || m.signalNumber(this.sync) === 1 ? null : 'the next cycle is not an opcode fetch';
        }
        const got: [number, number, string] = [m.signalNumber(this.addr), m.signalNumber(this.data), m.signalNumber(this.rw) === 1 ? 'read' : 'write'];
        if (got[2] === 'write') this.runner.touch('ram.m', got[0]);
        const want = c.cycles[t];
        if (got[0] !== want[0] || got[1] !== want[1] || got[2] !== want[2]) {
          return `cycle ${t + 1}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`;
        }
        return null;
      },
      expectRegs: cycleRegisters(c.final),
      expectCells: cells('ram.m', c.final),
    });
    return diffs.length === 0 ? null : `${c.name}: ${diffs[0]}`;
  }
}

// The instruction-level description: one tick per case, compared on the final state.
class IsaBench {
  private readonly runner: CaseRunner;
  private readonly sync: number;

  constructor(design: Design) {
    this.runner = new CaseRunner(design);
    this.sync = this.runner.machine.signalSlot('sync');
  }

  run(c: Case, halts: boolean): string | null {
    const sigs = this.runner.machine.sigs;
    const diffs = this.runner.run({
      name: c.name,
      regs: instructionRegisters(c.initial),
      cells: cells('m', c.initial),
      ticks: 1,
      signals: (_m, t) => (t === 1 && (sigs[this.sync] === 0n) !== halts ? `the processor ${halts ? 'did not stop' : 'stopped'}` : null),
      expectRegs: instructionRegisters(c.final),
      expectCells: cells('m', c.final),
    });
    return diffs.length === 0 ? null : `${c.name}: ${diffs[0]}`;
  }
}

// The opcodes whose results depend on decimal arithmetic: ADC, SBC (also EB), RRA, ISC and ARR.
const DECIMAL_OPCODES = [
  0x61, 0x65, 0x69, 0x6d, 0x71, 0x75, 0x79, 0x7d,
  0xe1, 0xe5, 0xe9, 0xeb, 0xed, 0xf1, 0xf5, 0xf9, 0xfd,
  0x63, 0x67, 0x6f, 0x73, 0x77, 0x7b, 0x7f,
  0xe3, 0xe7, 0xef, 0xf3, 0xf7, 0xfb, 0xff,
  0x6b,
];

// The bench of mos6502_bench with the core of the NES's 2A03: the 6502 with its decimal circuit disconnected.
const NES6502_BENCH = `
component nes6502_bench {
  inst cpu: mos6502(decimal_enable = 0);
  inst ram: ram64k;
  wire data: u8;
  comb {
    data = cpu.rw == 1 ? ram.dout : cpu.dout;
    ram.addr = cpu.addr;
    ram.din = data;
    ram.we = !cpu.rw;
    cpu.din = data;
    cpu.clock_enable = 1;
    cpu.irq = 0;
    cpu.nmi = 0;
    cpu.res = 0;
    cpu.rdy = 1;
  }
}`;

// The corpus's nes6502 set (the 2A03's core) for the opcodes that use decimal arithmetic; the other opcodes are
// those of the 6502, which mos6502SingleStep checks.
export const nes6502SingleStep: Check = {
  id: 'nes6502-singlesteptests',
  machine: 'mos6502',
  async run(env) {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const bench = new Bench(elaborate([...sources, { file: 'nes6502_bench.ugm', text: NES6502_BENCH }], 'nes6502_bench'), interpreter);
    const nesUrl = (op: number): string => `https://raw.githubusercontent.com/SingleStepTests/65x02/${CORPUS_REVISION}/nes6502/v1/${hex(op)}.json`;
    const items: ItemResult[] = [];
    for (const op of DECIMAL_OPCODES) {
      const cases = JSON.parse(new TextDecoder().decode(await env.fetch(nesUrl(op)))) as Case[];
      const item: ItemResult = { id: hex(op), passed: 0, total: cases.length, failures: [] };
      for (const c of cases) {
        const f = bench.run(c, JAM.has(op));
        if (f === null) item.passed++;
        else if (item.failures.length < 3) item.failures.push(f);
      }
      items.push(item);
    }
    return { check: this.id, unit: 'opcode', items };
  },
};
