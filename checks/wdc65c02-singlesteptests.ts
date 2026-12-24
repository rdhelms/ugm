// Runs the SingleStepTests 65x02 corpus (https://github.com/SingleStepTests/65x02, MIT licence) for the CMOS 6502 against
// machines/wdc65c02 on the compiled tier. Each case gives the processor's registers and the RAM before and after one
// instruction, and the address, data and direction of every bus cycle, and is compared in all of them. The corpus has a
// set for each of three makers; the description's variants differ only in the opcodes CB, DB and, on the 65SC02,
// those whose second digit is 7 or F, so all of WDC's set runs, and of the others' these opcodes. The corpus has no
// cases for 42, CB (WAI) and DB (STP) of WDC's.
//
// Not compared: the address that ADC and SBC with an immediate operand read in the cycle that decimal mode adds. The
// corpus gives one address of the zero page for all cases of a file, another in each file.
//
// The unit of each result is the opcode of a set: it passes when all of its cases pass.

import { compiled } from '../src/compile.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import type { Design } from '../src/ir.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = '2f6980a2d95757486c7bee24355c360e40e2a224';
export const FILES = ['machines/wdc65c02/wdc65c02.ugm', 'machines/wdc65c02/bench.ugm'];

type State = { pc: number; s: number; a: number; x: number; y: number; p: number; ram: [number, number][] };
type Case = { name: string; initial: State; final: State; cycles: [number, number, 'read' | 'write'][] };

const SETS = ['synertek65c02', 'rockwell65c02', 'wdc65c02']; // by VARIANT
const hex = (op: number): string => op.toString(16).padStart(2, '0');
const all = Array.from({ length: 256 }, (_, op) => op);
// "set/opcode", as the corpus names its files and the items are named.
const UNITS = [
  ...all.filter((op) => op !== 0x42 && op !== 0xcb && op !== 0xdb).map((op) => `wdc65c02/${hex(op)}`),
  ...[0xcb, 0xdb].map((op) => `rockwell65c02/${hex(op)}`),
  ...all.filter((op) => (op & 7) === 7 || op === 0xcb || op === 0xdb).map((op) => `synertek65c02/${hex(op)}`),
];

async function runCorpus(env: CheckEnv, only?: readonly string[]): Promise<ItemResult[]> {
  const units = unitsOfRun(UNITS, only);
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const url = (unit: string): string => `https://raw.githubusercontent.com/SingleStepTests/65x02/${CORPUS_REVISION}/${unit.replace('/', '/v1/')}.json`;
  // Fetch every file first (eight at a time), then parse and run one file at a time.
  const queue = [...units];
  const fetchAll = async (): Promise<void> => {
    for (let unit = queue.shift(); unit !== undefined; unit = queue.shift()) await env.fetch(url(unit));
  };
  await Promise.all(Array.from({ length: 8 }, fetchAll));
  const benches = SETS.map((_, k) => new Bench(elaborate(sources, `wdc65c02_bench(VARIANT = ${k})`)));
  const items: ItemResult[] = [];
  for (const unit of units) {
    const cases = JSON.parse(new TextDecoder().decode(await env.fetch(url(unit)))) as Case[];
    const item: ItemResult = { id: unit, passed: 0, total: cases.length, failures: [] };
    const bench = benches[SETS.indexOf(unit.split('/')[0])];
    for (const c of cases) {
      const f = bench.run(c);
      if (f === null) item.passed++;
      else if (item.failures.length < 3) item.failures.push(f);
    }
    items.push(item);
  }
  return items;
}

const corpusRun = runOnce(runCorpus);

export const wdc65c02SingleStep: Check = {
  id: 'wdc65c02-singlesteptests',
  machine: 'wdc65c02',
  divide: { slices: 8, units: async () => UNITS },
  async run(env, units) {
    return { check: this.id, unit: 'opcode', items: await corpusRun(env, units) };
  },
};

// Bits 5 and 4 of P are not stored in the processor: they exist only in the copies that PHP, BRK and interrupts push,
// which the bus cycles check.
function registers(s: State): [string, bigint][] {
  const regs: [string, number][] = [['pc', s.pc], ['s', s.s], ['a', s.a], ['x', s.x], ['y', s.y],
    ...([['n', 7], ['v', 6], ['d', 3], ['i', 2], ['z', 1], ['c', 0]] as const).map(([k, bit]): [string, number] => [k, (s.p >> bit) & 1])];
  return regs.map(([k, v]) => [`cpu.${k}`, BigInt(v)]);
}

const cells = (s: State): Cell[] => s.ram.map(([index, v]) => ({ mem: 'm', index, value: BigInt(v) }));

export class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly slots: number[];

  constructor(design: Design) {
    this.runner = new CaseRunner<Executor>(design, compiled);
    this.slots = ['addr', 'rw', 'din', 'sync'].map((n) => this.runner.machine.signalSlot(`cpu.${n}`));
  }

  // Runs one case; returns null when it passes, or the first difference. The cycle after the listed ones must fetch an
  // opcode.
  run(c: Case): string | null {
    const m = this.runner.machine;
    const [addr, rw, data, sync] = this.slots;
    const immediate = c.name.startsWith('69') || c.name.startsWith('e9');
    const diffs = this.runner.run({
      name: c.name,
      regs: [...registers(c.initial), ['cpu.ab', BigInt(c.initial.pc)]],
      cells: cells(c.initial),
      ticks: c.cycles.length,
      signals: (_m, t) => {
        if (t === c.cycles.length) return m.signalNumber(sync) === 1 ? null : 'the next cycle is not an opcode fetch';
        const got: [number, number, string] = [m.signalNumber(addr), m.signalNumber(data), m.signalNumber(rw) === 1 ? 'read' : 'write'];
        if (got[2] === 'write') this.runner.touch('m', got[0]);
        const want = c.cycles[t];
        if (immediate && t === 2 && got[2] === want[2]) return null;
        return got.some((v, k) => v !== want[k]) ? `cycle ${t + 1}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}` : null;
      },
      expectRegs: registers(c.final),
      expectCells: cells(c.final),
    });
    return diffs.length === 0 ? null : `${c.name}: ${diffs[0]}`;
  }
}
