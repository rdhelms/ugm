// Runs SingleStepTests 65x02 cases (https://github.com/SingleStepTests/65x02, MIT licence) for the NMOS 6502
// against machines/mos6502 on the reference interpreter. Each case gives the processor registers and the RAM
// before and after one instruction, and the address, data and direction of every bus cycle.

import { readFileSync } from 'node:fs';
import { cached } from './corpus.ts';
import { design } from './load.ts';
import { CaseRunner, type Cell } from './singlestep.ts';

export const CORPUS_COMMIT = '2f6980a2d95757486c7bee24355c360e40e2a224';

type State = { pc: number; s: number; a: number; x: number; y: number; p: number; ram: [number, number][] };
export type Case = { name: string; initial: State; final: State; cycles: [number, number, 'read' | 'write'][] };

// The local copy of the corpus file for one opcode, downloaded on first use.
export function corpusFile(opcode: number): Promise<string> {
  const hex = opcode.toString(16).padStart(2, '0');
  const url = `https://raw.githubusercontent.com/SingleStepTests/65x02/${CORPUS_COMMIT}/6502/v1/${hex}.json`;
  return cached(url, `singlesteptests/65x02/${CORPUS_COMMIT}/6502/v1/${hex}.json`);
}

export async function loadCases(opcode: number): Promise<Case[]> {
  return JSON.parse(readFileSync(await corpusFile(opcode), 'utf8')) as Case[];
}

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

export class Bench {
  readonly runner = new CaseRunner(design('mos6502_bench', 'machines/mos6502'));
  readonly m = this.runner.machine;
  private readonly addr = this.m.signalSlot('cpu.addr');
  private readonly rw = this.m.signalSlot('cpu.rw');
  private readonly data = this.m.signalSlot('data');
  private readonly sync = this.m.signalSlot('cpu.sync');

  // Runs one case; returns null when it passes, or the first difference. Unless `halts`, the instruction must
  // end at an instruction boundary: the cycle after the listed ones fetches an opcode.
  run(c: Case, halts = false): string | null {
    const sigs = this.m.sigs;
    const diffs = this.runner.run({
      name: c.name,
      // At an instruction boundary the next cycle reads the opcode at pc.
      regs: [...registers(c.initial), ['cpu.ab', BigInt(c.initial.pc)]],
      cells: ramCells(c.initial),
      ticks: c.cycles.length,
      // The corpus lists the bus during each cycle.
      signals: (_m, t) => {
        if (t === c.cycles.length) {
          return halts || sigs[this.sync] === 1n ? null : `the next cycle is not an opcode fetch`;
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
