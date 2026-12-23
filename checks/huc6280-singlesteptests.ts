// Reruns the SingleStepTests huc6280 corpus (https://github.com/SingleStepTests/huc6280, MIT licence) against
// machines/huc6280 on the compiled tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts). Each corpus file holds the cases of one opcode; a case gives the registers and the RAM before and
// after one instruction, and every cycle: whether it reads or writes, its address and its data. Every one of them is
// compared: each cycle's kind, and the address and data of each read (one that the corpus marks as a dummy too) and
// each write; then every register and every RAM byte that the case lists, and that the next cycle reads an opcode. The
// unit of the result is the opcode (one corpus file): it passes when all of its cases pass.
//
// TMA with no bit set gives A the byte that TAM or TMA last moved, which the corpus does not give before the
// instruction: such a case starts with the byte that it ends with in A.
//
// The corpus keeps at most 500 cycles and 500 bytes of RAM of a case. Of a longer case, which only a block move is, its
// 500 cycles are compared and nothing after them.

import { elaborate } from '../src/elaborate.ts';
import type { Executor } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = '4ce378e04e243437e6f74dfe76c3cb7c70e45bf1';
export const FILES = ['machines/huc6280/huc6280.ugm', 'machines/huc6280/bench.ugm'];

export const UNITS = Array.from({ length: 256 }, (_, op) => op.toString(16).padStart(2, '0'));
const url = (unit: string): string => `https://raw.githubusercontent.com/SingleStepTests/huc6280/${CORPUS_REVISION}/v1/${unit}.json.bin`;

type State = { a: number; x: number; y: number; s: number; p: number; pc: number; mpr: number[]; ram: [number, number][] };
// rd and wr: 1 when the cycle reads or writes; both 0 in an internal cycle.
type Cycle = { rd: number; wr: number; addr: number; data: number };
export type Case = { name: string; initial: State; final: State; length: number; cycles: Cycle[] };

// The cases of a corpus file, whose binary form the corpus' transcode_json.py reads.
export function* cases(bytes: Uint8Array): Generator<Case> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = v.getUint32(0, true);
  let at = 4;
  for (let k = 0; k < count; k++) {
    const end = at + v.getUint32(at, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 4, at + 54)).trim();
    let p = at + 58;
    const state = (): State => {
      const next = p + v.getUint32(p, true);
      const [a, x, y, s, flags] = bytes.subarray(p + 4, p + 9);
      const ram = Array.from({ length: v.getUint32(p + 19, true) }, (_, j): [number, number] => [v.getUint32(p + 23 + 5 * j, true), bytes[p + 27 + 5 * j]]);
      const out = { a, x, y, s, p: flags, pc: v.getUint16(p + 9, true), mpr: [...bytes.subarray(p + 11, p + 19)], ram };
      p = next;
      return out;
    };
    const initial = state();
    const final = state();
    const length = v.getUint32(p, true);
    const cycles = Array.from({ length: v.getUint32(p + 4, true) }, (_, j): Cycle => {
      const w = v.getUint32(p + 8 + 4 * j, true);
      return { rd: w & 1, wr: (w >>> 1) & 1, addr: (w >>> 3) & 0x1fffff, data: w >>> 24 };
    });
    yield { name, initial, final, length, cycles };
    at = end;
  }
}

const corpusRun = runOnce(runCorpus);

// With `only`, the units it names (unitsOfRun); `limit` runs only each unit's first cases, for development.
export async function runCorpus(env: CheckEnv, only?: readonly string[], limit = Infinity): Promise<ItemResult[]> {
  const units = unitsOfRun(UNITS, only);
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const queue = [...units];
  const fetchAll = async (): Promise<void> => {
    for (let u = queue.shift(); u !== undefined; u = queue.shift()) await env.fetch(url(u));
  };
  await Promise.all(Array.from({ length: 8 }, fetchAll));
  const bench = new Bench(elaborate(sources, 'huc6280_bench'));
  const items: ItemResult[] = [];
  for (const unit of units) {
    const item: ItemResult = { id: unit, passed: 0, total: 0, failures: [] };
    for (const c of cases(await env.fetch(url(unit)))) {
      if (item.total >= limit) break;
      item.total++;
      const f = bench.run(c);
      if (f === null) item.passed++;
      else if (item.failures.length < 3) item.failures.push(f);
    }
    items.push(item);
  }
  return items;
}

export const huc6280SingleStep: Check = {
  id: 'huc6280-singlesteptests',
  machine: 'huc6280',
  divide: { slices: 4, units: async () => UNITS },
  async run(env, units) {
    return { check: this.id, unit: 'opcode', items: await corpusRun(env, units) };
  },
};

const registers = (s: State): [string, bigint][] =>
  (['a', 'x', 'y', 's', 'p', 'pc'] as const).map((r): [string, bigint] => [`cpu.${r}`, BigInt(s[r])]);
const cells = (s: State): Cell[] => [
  ...s.ram.map(([index, v]): Cell => ({ mem: 'ram', index, value: BigInt(v) })),
  ...s.mpr.map((v, index): Cell => ({ mem: 'cpu.mpr', index, value: BigInt(v) })),
];

// One tick per cycle, compared on every cycle and on the final state.
class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly slots: Record<'addr' | 'rd' | 'wr' | 'din' | 'dout', number>;
  private readonly t: number;

  constructor(design: ReturnType<typeof elaborate>) {
    this.runner = new CaseRunner<Executor>(design, compiled);
    const slot = (path: string): number => this.runner.machine.signalSlot(path);
    this.slots = { addr: slot('cpu.addr'), rd: slot('cpu.rd'), wr: slot('cpu.wr'), din: slot('cpu.din'), dout: slot('cpu.dout') };
    this.t = design.regs.findIndex((r) => r.path === 'cpu.t');
  }

  // Runs one case; returns null when it passes, or the first difference.
  run(c: Case): string | null {
    const m = this.runner.machine;
    const s = this.slots;
    const whole = c.length === c.cycles.length;
    const { pc, mpr, p } = c.initial;
    const diffs = this.runner.run({
      name: c.name,
      // At an instruction boundary the next cycle reads the opcode at PC. P holds no B.
      regs: [
        ...registers({ ...c.initial, p: p & 0xef }), ['cpu.resetting', 0n],
        ['cpu.mpr_latch', BigInt(c.final.a)],
        ['cpu.ab', BigInt((mpr[pc >> 13] << 13) | (pc & 0x1fff))],
      ],
      cells: cells(c.initial),
      ticks: whole ? c.length : c.cycles.length - 1,
      signals: (_m, k) => {
        if (k === c.length) return m.regValue(this.t) === 0n && m.signalNumber(s.rd) === 1 ? null : 'the next cycle does not read an opcode';
        const want = c.cycles[k];
        const [rd, wr] = [m.signalNumber(s.rd), m.signalNumber(s.wr)];
        const [addr, data] = rd || wr ? [m.signalNumber(s.addr), m.signalNumber(wr ? s.dout : s.din)] : [0, 0];
        if (wr) this.runner.touch('ram', addr);
        const same = rd === want.rd && wr === want.wr && (!(rd || wr) || (addr === want.addr && data === want.data));
        return same ? null : `cycle ${k + 1}: expected ${JSON.stringify(want)}, got ${JSON.stringify({ rd, wr, addr, data })}`;
      },
      expectRegs: whole ? registers(c.final) : [],
      expectCells: whole ? cells(c.final) : [],
    });
    return diffs.length === 0 ? null : `${c.name}: ${diffs.join('; ')}`;
  }
}
