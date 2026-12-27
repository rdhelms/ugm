// Runs the SingleStepTests 8080 corpus (https://github.com/SingleStepTests/8080, MIT licence), its smaller set
// (v1/minimal/core), against machines/i8080 on the WebAssembly tier. Each file holds the cases of one opcode: the
// registers and memory before one instruction, the pins in each state, and the registers and memory after it. The unit of
// the result is the opcode, which passes when all of its cases pass.
//
// Compared in every state: the pins SYNC, DBIN, WR, WAIT and INTE. In T1 to T3 of a cycle that the outside sees: the
// address and, where the corpus gives a byte, the data. After the instruction: every register, whether interrupts are
// enabled, every byte of memory and the port. The corpus also gives the first three states of the next instruction, which
// are compared in the same way. Not compared: what the pins address and data show in T4 and T5, in a halt, and in DAD's cycles inside
// the processor, and the internal register WZ, which the publisher says "reflect the software and RTL models rather than
// hardware measurements".

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import { gunzip } from './i8088-singlestep.ts';
import { CaseRunner, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = 'f7393cdb2aa4e4509e43c64ef1637ce60a4e7d7b';
const FILES = ['machines/i8080/bench.ugm', 'machines/i8080/i8080.ugm'];
const OPCODES = Array.from({ length: 256 }, (_, n) => n.toString(16).padStart(2, '0').toUpperCase());

type State = {
  regs: Record<'a' | 'b' | 'c' | 'd' | 'e' | 'h' | 'l' | 'flags' | 'pc' | 'sp', number>;
  control: { inte: number; ei_pending: number; halted: number };
  ram: [number, number][];
};
type Row = [cycle: number, state: string, kind: string, address: number | null, data: number | null, pins: number, wz: number];
type CorpusCase = { name: string; initial: State; final: State; ports: [number, number, 'r' | 'w'][]; cycles: Row[]; next_cycles: Row[]; idx: number };

const registers = ({ regs: r, control: c }: State): [string, bigint][] =>
  Object.entries({
    pc: r.pc, sp: r.sp, a: r.a, f: r.flags, bc: (r.b << 8) | r.c, de: (r.d << 8) | r.e, hl: (r.h << 8) | r.l,
    enabled: c.inte | c.ei_pending, after_ei: c.ei_pending, halted: c.halted,
  }).map(([name, v]) => [`cpu.${name}`, BigInt(v)]);

class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly pins: Record<'addr' | 'data' | 'sync' | 'dbin' | 'wr' | 'wait' | 'inte', number>;

  constructor(runner: CaseRunner<Executor>) {
    this.runner = runner;
    const at = (pin: string): number => runner.machine.signalSlot(`cpu.${pin}`);
    this.pins = { addr: at('addr'), data: at('data'), sync: at('sync'), dbin: at('dbin'), wr: at('wr'), wait: at('wait'), inte: at('inte') };
  }

  // Returns null when the case passes, or its differences.
  run(c: CorpusCase): string | null {
    const rows = [...c.cycles, ...c.next_cycles];
    const cells = (mem: string, list: [number, number][]): Cell[] => list.map(([index, v]) => ({ mem, index, value: BigInt(v) }));
    const ports = (way: 'r' | 'w'): Cell[] => cells('ports', c.ports.filter((p) => p[2] === way).map(([n, v]) => [n, v]));
    // The fetch of the next instruction has moved PC on.
    const after = c.next_cycles.length === 0 ? c.final : { ...c.final, regs: { ...c.final.regs, pc: (c.final.regs.pc + 1) & 0xffff } };
    const differences = this.runner.run({
      name: c.name,
      regs: [...registers(c.initial), ['cpu.enabled_pin', BigInt(c.initial.control.inte | c.initial.control.ei_pending)]],
      cells: [...cells('ram', c.initial.ram), ...ports('r')],
      ticks: rows.length,
      signals: (m, t) => {
        if (t === 0) return null;
        const [, state, kind, address, data, pins] = rows[t - 1];
        const p = this.pins;
        const s = (slot: number): number => m.signalNumber(slot);
        if (s(p.wr)) this.runner.touch(kind === 'OUT' ? 'ports' : 'ram', kind === 'OUT' ? s(p.addr) & 0xff : s(p.addr));
        const got = s(p.sync) | (s(p.dbin) << 1) | (s(p.wr) ? 0 : 4) | (s(p.wait) << 3) | (s(p.inte) << 4);
        if (got !== pins) return `state ${t}: pins ${got.toString(16)}, expected ${pins.toString(16)}`;
        if (kind === 'INTERNAL' || !['T1', 'T2', 'T3'].includes(state)) return null;
        if (address !== null && s(p.addr) !== address) return `state ${t}: address ${s(p.addr).toString(16)}, expected ${address.toString(16)}`;
        if (data !== null && s(p.data) !== data) return `state ${t}: data ${s(p.data).toString(16)}, expected ${data.toString(16)}`;
        return null;
      },
      expectRegs: registers(after),
      expectCells: [...cells('ram', c.final.ram), ...ports('w')],
    });
    return differences.length === 0 ? null : `${c.name} (${c.idx}): ${differences.slice(0, 4).join('; ')}`;
  }
}

export const i8080SingleStep: Check = {
  id: 'i8080-singlesteptests',
  machine: 'i8080',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const opcodes = unitsOfRun(OPCODES, units);
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'i8080_bench');
    const bench = new Bench(new CaseRunner<Executor>(design, wasm));
    const items: ItemResult[] = [];
    for (let k = 0; k < opcodes.length; k += 8) {
      const group = opcodes.slice(k, k + 8);
      const files = await Promise.all(group.map(async (opcode) =>
        gunzip(await env.fetch(`https://raw.githubusercontent.com/SingleStepTests/8080/${CORPUS_REVISION}/v1/minimal/core/${opcode}.json.gz`))));
      files.forEach((file, n) => {
        const cases = JSON.parse(new TextDecoder().decode(file)) as CorpusCase[];
        const item: ItemResult = { id: group[n], passed: 0, total: cases.length, failures: [] };
        for (const c of cases) {
          const failure = bench.run(c);
          if (failure === null) item.passed++;
          else if (item.failures.length < 3) item.failures.push(failure);
        }
        items.push(item);
      });
    }
    return { check: this.id, unit: 'opcode', items };
  },
};
