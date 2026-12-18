// Reruns the SingleStepTests 65816 corpus (https://github.com/SingleStepTests/65816, MIT licence) against
// machines/wdc65816 on the compiled tier, the fastest tier on it as measured (the other tiers agree with it by the
// machine's tier agreement check, checks/tiers.ts). Each corpus file holds the cases of one opcode in one mode
// (emulation, "e", or native, "n"); a case gives the registers and the RAM before and after one instruction (for MVN
// and MVP, the whole block move), and the address, data and pins of every bus cycle. Every one of them is compared:
// each cycle's address, its data where the corpus gives it, and its VDA, VPA, VPB, R/W, E, M, X and MLB, then every
// register and every RAM byte that the case lists. The unit of the result is the opcode in one mode (one corpus
// file): it passes when all of its cases pass.
//
// The corpus' initial states give the stack pointer's high byte freely in emulation mode, where the processor holds it
// at 0x01: such a case starts with the high byte 0x01, as the processor would hold it, and the corpus' final states
// give 0x01 there.

import { elaborate } from '../src/elaborate.ts';
import type { Executor } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = '307c63f5673c8c6b861c52f71ddb89212a227480';
export const FILES = ['machines/wdc65816/wdc65816.ugm', 'machines/wdc65816/bench.ugm'];
const STOPS = new Set(['cb', 'db']); // WAI and STP: the processor stops, and no opcode fetch follows

type State = { pc: number; s: number; p: number; a: number; x: number; y: number; dbr: number; d: number; pbr: number; e: number; ram: [number, number][] };
type Cycle = [number | null, number | null, string];
type Case = { name: string; initial: State; final: State; cycles: Cycle[] };

const hex = (op: number): string => op.toString(16).padStart(2, '0');
// The units: each opcode in emulation mode, then in native mode.
export const UNITS = Array.from({ length: 256 }, (_, op) => [`${hex(op)}.e`, `${hex(op)}.n`]).flat();
const url = (unit: string): string => `https://raw.githubusercontent.com/SingleStepTests/65816/${CORPUS_REVISION}/v1/${unit}.json`;

const corpusRun = runOnce(runCorpus);
const divide = { slices: 16, units: async () => UNITS };

// With `only`, the units it names (unitsOfRun); `limit` runs only each unit's first cases, for development.
export async function runCorpus(env: CheckEnv, only?: readonly string[], limit?: number): Promise<ItemResult[]> {
  const units = unitsOfRun(UNITS, only);
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const queue = [...units];
  const fetchAll = async (): Promise<void> => {
    for (let u = queue.shift(); u !== undefined; u = queue.shift()) await env.fetch(url(u));
  };
  await Promise.all(Array.from({ length: 8 }, fetchAll));
  const bench = new Bench(elaborate(sources, 'wdc65816_bench'));
  const items: ItemResult[] = [];
  for (const unit of units) {
    const cases = (JSON.parse(new TextDecoder().decode(await env.fetch(url(unit)))) as Case[]).slice(0, limit);
    const item: ItemResult = { id: unit, passed: 0, total: cases.length, failures: [] };
    for (const c of cases) {
      const f = bench.run(c, STOPS.has(unit.slice(0, 2)));
      if (f === null) item.passed++;
      else if (item.failures.length < 3) item.failures.push(f);
    }
    items.push(item);
  }
  return items;
}

export const wdc65816SingleStep: Check = {
  id: 'wdc65816-singlesteptests',
  machine: 'wdc65816',
  divide,
  async run(env, units) {
    return { check: this.id, unit: 'opcode and mode', items: await corpusRun(env, units) };
  },
};

// The corpus' registers as registers of the description.
function registers(s: State): [string, bigint][] {
  const stack = s.e === 1 ? 0x100 | (s.s & 0xff) : s.s;
  const regs: [string, number][] = [
    ['pc', s.pc], ['s', stack], ['p', s.p], ['a', s.a], ['x', s.x], ['y', s.y], ['dbr', s.dbr], ['d', s.d], ['pbr', s.pbr], ['e', s.e],
  ];
  return regs.map(([k, v]) => [`cpu.${k}`, BigInt(v)]);
}

const cells = (s: State): Cell[] => s.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }));

// One tick per bus cycle, compared on every cycle and on the final state.
class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly slots: Record<'addr' | 'data' | 'rw' | 'vda' | 'vpa' | 'vpb' | 'mlb' | 'e' | 'm' | 'x', number>;

  constructor(design: ReturnType<typeof elaborate>) {
    this.runner = new CaseRunner<Executor>(design, compiled);
    const m = this.runner.machine;
    this.slots = {
      addr: m.signalSlot('cpu.addr'), data: m.signalSlot('data'), rw: m.signalSlot('cpu.rw'), vda: m.signalSlot('cpu.vda'),
      vpa: m.signalSlot('cpu.vpa'), vpb: m.signalSlot('cpu.vpb'), mlb: m.signalSlot('cpu.mlb'), e: m.signalSlot('cpu.emulation'),
      m: m.signalSlot('cpu.mx_m'), x: m.signalSlot('cpu.mx_x'),
    };
  }

  // The pins of a cycle as the corpus writes them.
  private pins(m: Executor): string {
    const on = (slot: number, c: string, off = '-'): string => (m.signalNumber(slot) === 1 ? c : off);
    const s = this.slots;
    return on(s.vda, 'd') + on(s.vpa, 'p') + on(s.vpb, 'v') + on(s.rw, 'r', 'w') + on(s.e, 'e') + on(s.m, 'm') + on(s.x, 'x') + on(s.mlb, 'l');
  }

  // Runs one case; returns null when it passes, or the first difference. Unless `stops`, the instruction must end at
  // an instruction boundary: the cycle after the listed ones fetches an opcode.
  run(c: Case, stops: boolean): string | null {
    const m = this.runner.machine;
    const s = this.slots;
    // WAI and STP list cycles with no address after the processor stops; those are not compared.
    const cycles = c.cycles.filter((cy) => cy[0] !== null);
    const diffs = this.runner.run({
      name: c.name,
      // At an instruction boundary the next cycle reads the opcode at pc.
      regs: [...registers(c.initial), ['cpu.ab', BigInt(c.initial.pbr * 0x10000 + c.initial.pc)], ['cpu.da', 1n], ['cpu.pa', 1n]],
      cells: cells(c.initial),
      ticks: cycles.length,
      signals: (_m, t) => {
        if (t === cycles.length) {
          return stops || (m.signalNumber(s.vda) === 1 && m.signalNumber(s.vpa) === 1) ? null : 'the next cycle is not an opcode fetch';
        }
        const got: Cycle = [m.signalNumber(s.addr), m.signalNumber(s.data), this.pins(m)];
        if (got[2][3] === 'w') this.runner.touch('ram', got[0]!);
        const want = cycles[t];
        if (got[0] !== want[0] || (want[1] !== null && got[1] !== want[1]) || got[2] !== want[2]) {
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
