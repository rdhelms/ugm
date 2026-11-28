// Reruns the SingleStepTests 65x02 corpus (https://github.com/SingleStepTests/65x02, MIT licence) for the NMOS
// 6502 against machines/mos6502 on the reference interpreter. Each case gives the processor registers and the RAM
// before and after one instruction, and the address, data and direction of every bus cycle. The unit of the
// result is the opcode: an opcode passes when all of its cases pass.

import { elaborate, type Design } from '../src/index.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { CaseRunner, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = '2f6980a2d95757486c7bee24355c360e40e2a224';
const FILES = ['machines/mos6502/mos6502.ugm', 'machines/mos6502/bench.ugm'];
const JAM = new Set([0x02, 0x12, 0x22, 0x32, 0x42, 0x52, 0x62, 0x72, 0x92, 0xb2, 0xd2, 0xf2]); // opcodes that stop the processor

type State = { pc: number; s: number; a: number; x: number; y: number; p: number; ram: [number, number][] };
type Case = { name: string; initial: State; final: State; cycles: [number, number, 'read' | 'write'][] };

const hex = (op: number): string => op.toString(16).padStart(2, '0');
const url = (op: number): string => `https://raw.githubusercontent.com/SingleStepTests/65x02/${CORPUS_REVISION}/6502/v1/${hex(op)}.json`;

export const mos6502SingleStep: Check = {
  id: 'mos6502-singlesteptests',
  machine: 'mos6502',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'mos6502_bench');
    // Fetch every file first (eight at a time), then parse and run one file at a time.
    const queue = Array.from({ length: 256 }, (_, op) => op);
    const fetchAll = async (): Promise<void> => {
      for (let op = queue.shift(); op !== undefined; op = queue.shift()) await env.fetch(url(op));
    };
    await Promise.all(Array.from({ length: 8 }, fetchAll));
    const bench = new Bench(design);
    const items: ItemResult[] = [];
    for (let op = 0; op < 256; op++) {
      const cases = JSON.parse(new TextDecoder().decode(await env.fetch(url(op)))) as Case[];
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

// The corpus' registers, as registers of the description. Bits 5 and 4 of P are not stored in the processor
// (they exist only in the copies that PHP, BRK and interrupts push, which the bus cycles check), so P is
// compared without them.
function registers(s: State): [string, bigint][] {
  const p = s.p;
  const regs: [string, number][] = [
    ['pc', s.pc], ['s', s.s], ['a', s.a], ['x', s.x], ['y', s.y],
    ['n', (p >> 7) & 1], ['v', (p >> 6) & 1], ['d', (p >> 3) & 1], ['i', (p >> 2) & 1], ['z', (p >> 1) & 1], ['c', p & 1],
  ];
  return regs.map(([k, v]) => [`cpu.${k}`, BigInt(v)]);
}

const ramCells = (s: State): Cell[] => s.ram.map(([index, v]) => ({ mem: 'ram.m', index, value: BigInt(v) }));

class Bench {
  private readonly runner: CaseRunner;
  private readonly addr: number;
  private readonly rw: number;
  private readonly data: number;
  private readonly sync: number;

  constructor(design: Design) {
    this.runner = new CaseRunner(design);
    const m = this.runner.machine;
    this.addr = m.signalSlot('cpu.addr');
    this.rw = m.signalSlot('cpu.rw');
    this.data = m.signalSlot('data');
    this.sync = m.signalSlot('cpu.sync');
  }

  // Runs one case; returns null when it passes, or the first difference. Unless `halts`, the instruction must
  // end at an instruction boundary: the cycle after the listed ones fetches an opcode.
  run(c: Case, halts = false): string | null {
    const sigs = this.runner.machine.sigs;
    const diffs = this.runner.run({
      name: c.name,
      // At an instruction boundary the next cycle reads the opcode at pc.
      regs: [...registers(c.initial), ['cpu.ab', BigInt(c.initial.pc)]],
      cells: ramCells(c.initial),
      ticks: c.cycles.length,
      // The corpus lists the bus during each cycle.
      signals: (_m, t) => {
        if (t === c.cycles.length) {
          return halts || sigs[this.sync] === 1n ? null : 'the next cycle is not an opcode fetch';
        }
        const got: [number, number, string] = [Number(sigs[this.addr]), Number(sigs[this.data]), sigs[this.rw] === 1n ? 'read' : 'write'];
        if (got[2] === 'write') this.runner.touch('ram.m', got[0]);
        const want = c.cycles[t];
        if (got[0] !== want[0] || got[1] !== want[1] || got[2] !== want[2]) {
          return `cycle ${t + 1}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`;
        }
        return null;
      },
      expectRegs: registers(c.final),
      expectCells: ramCells(c.final),
    });
    return diffs.length === 0 ? null : `${c.name}: ${diffs[0]}`;
  }
}
