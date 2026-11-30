// Discovers a description of the NMOS 6502 (src/discover.ts) from the bus-cycle description mos6502_bench, run only
// as a black box, and reruns the SingleStepTests 65x02 corpus (6502/v1, MIT licence) against what it discovered: the
// final registers and RAM of every case, as for the instruction-level description, and that it writes no cell that a
// case does not list. The discoverer is given what a
// harness wired to the chip would give: the names and widths of the registers that programs see, the bus, and
// one instruction run at a time from chosen registers, with its reads answered as it makes them. The 6502's pins
// and registers are named here and only here.
// The unit of the result is the opcode: an opcode passes when all of its cases pass. Each opcode is discovered on
// its own, by experiments of its own (src/discover.ts), so the check is divided into quarters of the opcodes.

import { elaborate, Machine } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { designBlackBox, discover, emit, DEFAULT_DISCOVER, type Pins } from '../src/discover.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { CORPUS_REVISION } from './mos6502-singlesteptests.ts';

const FILES = ['machines/mos6502/mos6502.ugm', 'machines/mos6502/bench.ugm'];
const REGISTERS = ['pc', 's', 'a', 'x', 'y', 'n', 'v', 'd', 'i', 'z', 'c'];

// The wiring of mos6502_bench as a black box. At an instruction boundary the address register holds pc.
export const PINS: Pins = {
  registers: REGISTERS.map((name) => ({ name, path: `cpu.${name}` })),
  memory: 'ram.m',
  address: 'cpu.addr',
  data: 'data',
  read: 'cpu.rw',
  boundary: 'cpu.sync',
  copies: [['cpu.ab', 'pc']],
  limit: 32,
};

type State = { pc: number; s: number; a: number; x: number; y: number; p: number; ram: [number, number][] };
type Case = { name: string; initial: State; final: State };

const hex = (op: number): string => op.toString(16).padStart(2, '0');

// The corpus' registers as the black box's registers. Bits 5 and 4 of P are not stored in the processor.
const registers = (s: State): number[] => [s.pc, s.s, s.a, s.x, s.y, (s.p >> 7) & 1, (s.p >> 6) & 1, (s.p >> 3) & 1, (s.p >> 2) & 1, (s.p >> 1) & 1, s.p & 1];

// The description discovered for some opcodes (every other opcode stops the processor in it).
export async function discovered6502(env: CheckEnv, opcodes: readonly number[]): Promise<{ text: string; failures: Map<number, string> }> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const box = designBlackBox(elaborate(sources, 'mos6502_bench'), compiled, PINS);
  const d = discover(box, DEFAULT_DISCOVER, opcodes);
  const text = emit(d, 'mos6502_discovered', [
    'The NMOS 6502 as src/discover.ts discovered it from mos6502_bench, run only as a black box',
    '(checks/mos6502-discovered.ts). Generated; not written by hand.',
  ].join('\n'));
  return { text, failures: d.failures };
}

// The corpus' cases of some opcodes, run on a discovered description.
export async function judgeDiscovered(env: CheckEnv, id: string, opcodes: readonly number[], text: string, failures: Map<number, string>): Promise<CheckResult> {
  const design = elaborate([{ file: 'mos6502_discovered.ugm', text }], 'mos6502_discovered');
  const m = new Machine(design);
  m.recordWrites(true);
  const regs = REGISTERS.map((r) => m.regSlot(r));
  const mem = m.memSlot('m');
  const items: ItemResult[] = [];
  for (const op of opcodes) {
    const url = `https://raw.githubusercontent.com/SingleStepTests/65x02/${CORPUS_REVISION}/6502/v1/${hex(op)}.json`;
    const cases = JSON.parse(new TextDecoder().decode(await env.fetch(url))) as Case[];
    const item: ItemResult = { id: hex(op), passed: 0, total: cases.length, failures: [] };
    if (failures.has(op)) item.failures.push(`not discovered: ${failures.get(op)}`);
    for (const c of cases) {
      design.regs.forEach((r, i) => m.setRegValue(i, r.init));
      registers(c.initial).forEach((v, i) => m.setRegValue(regs[i], BigInt(v)));
      for (const [a, v] of c.initial.ram) m.setMemValue(mem, a, BigInt(v));
      m.takeWrites(mem);
      m.step();
      const want = registers(c.final);
      let diff: string | null = null;
      regs.forEach((slot, i) => {
        const got = Number(m.regValue(slot));
        if (diff === null && got !== want[i]) diff = `${REGISTERS[i]} is ${got}, expected ${want[i]}`;
      });
      for (const [a, v] of c.final.ram) {
        const got = Number(m.memValue(mem, a));
        if (diff === null && got !== v) diff = `ram[${a}] is ${got}, expected ${v}`;
      }
      // The corpus lists every cell that the instruction reads or writes, so a write to any other cell is wrong.
      const listed = new Set(c.final.ram.map(([a]) => a));
      const written = m.takeWrites(mem);
      for (const a of written) if (diff === null && !listed.has(a)) diff = `ram[${a}] is written, which the corpus does not list`;
      if (diff === null) item.passed++;
      else if (item.failures.length < 3) item.failures.push(`${c.name}: ${diff}`);
      for (const a of [...c.initial.ram.map(([x]) => x), ...written]) m.setMemValue(mem, a, 0n);
    }
    items.push(item);
  }
  return { check: id, unit: 'opcode', items };
}

// One check for each quarter of the opcodes, so that the quarters can run apart (each opcode's discovery is the
// same whichever others are discovered with it).
export const mos6502Discovered: Check[] = [0, 1, 2, 3].map((q) => {
  const from = q * 64;
  const id = `mos6502-discovered-singlesteptests-${hex(from)}-${hex(from + 63)}`;
  const opcodes = Array.from({ length: 64 }, (_, k) => from + k);
  return {
    id,
    machine: 'mos6502',
    async run(env) {
      const { text, failures } = await discovered6502(env, opcodes);
      return judgeDiscovered(env, id, opcodes, text, failures);
    },
  };
});
