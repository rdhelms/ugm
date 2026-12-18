// Reruns the SingleStepTests spc700 corpus (https://github.com/SingleStepTests/spc700, MIT licence) against
// machines/spc700 on the compiled tier, the fastest tier on it as measured (the other tiers agree with it by the
// machine's tier agreement check, checks/tiers.ts). Each corpus file holds the cases of one opcode; a case gives the
// registers and the RAM before and after one instruction, and every bus cycle: a read or a write, with its address and
// data, or an internal cycle ("wait"), with neither. Every one of them is compared: each cycle's kind, its address
// and its data where the corpus gives them, then every register and every RAM byte that the case lists. The unit of
// the result is the opcode: it passes when all of its cases pass.

import { elaborate } from '../src/elaborate.ts';
import type { Executor } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = '67d15f492b2740964abd4efd1229e0ec9c342228';
export const FILES = ['machines/spc700/spc700.ugm', 'machines/spc700/bench.ugm'];

type State = { pc: number; a: number; x: number; y: number; sp: number; psw: number; ram: [number, number][] };
type Cycle = [number | null, number | null, 'read' | 'write' | 'wait'];
type Case = { name: string; initial: State; final: State; cycles: Cycle[] };

const hex = (op: number): string => op.toString(16).padStart(2, '0');
export const OPCODES = Array.from({ length: 256 }, (_, op) => hex(op));
const url = (op: string): string => `https://raw.githubusercontent.com/SingleStepTests/spc700/${CORPUS_REVISION}/v1/${op}.json`;

const corpusRun = runOnce(runCorpus);
const divide = { slices: 2, units: async () => OPCODES };

// With `only`, the opcodes it names (unitsOfRun).
export async function runCorpus(env: CheckEnv, only?: readonly string[]): Promise<ItemResult[]> {
  const ops = unitsOfRun(OPCODES, only);
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const queue = [...ops];
  const fetchAll = async (): Promise<void> => {
    for (let op = queue.shift(); op !== undefined; op = queue.shift()) await env.fetch(url(op));
  };
  await Promise.all(Array.from({ length: 8 }, fetchAll));
  const bench = new Bench(elaborate(sources, 'spc700_bench'));
  const items: ItemResult[] = [];
  for (const op of ops) {
    const cases = JSON.parse(new TextDecoder().decode(await env.fetch(url(op)))) as Case[];
    const item: ItemResult = { id: op, passed: 0, total: cases.length, failures: [] };
    for (const c of cases) {
      const f = bench.run(c);
      if (f === null) item.passed++;
      else if (item.failures.length < 3) item.failures.push(f);
    }
    items.push(item);
  }
  return items;
}

export const spc700SingleStep: Check = {
  id: 'spc700-singlesteptests',
  machine: 'spc700',
  divide,
  async run(env, units) {
    return { check: this.id, unit: 'opcode', items: await corpusRun(env, units) };
  },
};

function registers(s: State): [string, bigint][] {
  const regs: [string, number][] = [['pc', s.pc], ['a', s.a], ['x', s.x], ['y', s.y], ['sp', s.sp], ['psw', s.psw]];
  return regs.map(([k, v]) => [`cpu.${k}`, BigInt(v)]);
}

const cells = (s: State): Cell[] => s.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }));

// One tick per bus cycle, compared on every cycle and on the final state. SLEEP and STOP stop the processor, so the
// corpus lists some of the cycles after they stop, and no opcode fetch follows; every other instruction ends at an
// instruction boundary: the cycle after the listed ones fetches an opcode.
class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly slots: Record<'addr' | 'data' | 'rd' | 'wr' | 't', number>;

  constructor(design: ReturnType<typeof elaborate>) {
    this.runner = new CaseRunner<Executor>(design, compiled);
    const m = this.runner.machine;
    this.slots = { addr: m.signalSlot('cpu.addr'), data: m.signalSlot('data'), rd: m.signalSlot('cpu.rd'), wr: m.signalSlot('cpu.wr'), t: m.signalSlot('cpu.fetching') };
  }

  run(c: Case): string | null {
    const m = this.runner.machine;
    const s = this.slots;
    const stops = c.cycles.length > 0 && (c.cycles[0][1] === 0xef || c.cycles[0][1] === 0xff);
    const diffs = this.runner.run({
      name: c.name,
      // At an instruction boundary the next cycle reads the opcode at pc.
      regs: [...registers(c.initial), ['cpu.ab', BigInt(c.initial.pc)], ['cpu.reading', 1n]],
      cells: cells(c.initial),
      ticks: c.cycles.length,
      signals: (_m, t) => {
        if (t === c.cycles.length) return stops || m.signalNumber(s.t) === 1 ? null : 'the next cycle is not an opcode fetch';
        const kind = m.signalNumber(s.wr) === 1 ? 'write' : m.signalNumber(s.rd) === 1 ? 'read' : 'wait';
        const got: Cycle = kind === 'wait' ? [null, null, kind] : [m.signalNumber(s.addr), m.signalNumber(s.data), kind];
        if (kind === 'write') this.runner.touch('ram', got[0]!);
        const want = c.cycles[t];
        if (got[2] !== want[2] || got[0] !== want[0] || (want[1] !== null && got[1] !== want[1])) {
          return `cycle ${t + 1}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`;
        }
        return null;
      },
      expectRegs: registers(c.final),
      expectCells: cells(c.final),
    });
    return diffs.length === 0 ? null : `${c.name}: ${diffs[0]}`;
  }
}
