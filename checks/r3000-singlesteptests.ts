// Reruns the SingleStepTests R3000 corpus (https://github.com/SingleStepTests/r3000, MIT licence) against
// machines/r3000 on the compiled tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts). Each corpus file holds 1,000 cases of one instruction; a case gives the registers before and after
// the instruction, with the load and the branch still under way, and its memory accesses. The bench has no memory:
// each read is given what the corpus gives for it. Compared are the address of the instruction read; which bytes of
// memory a load or store reads or writes, and the bytes written; that nothing else is accessed; and at the end every
// register, HI, LO, EPC, coprocessor 0's target address and cause, the address of the next instruction, whether that
// instruction is in the delay slot of a branch, that branch's target if it is taken, and the load whose register the
// next instruction still sees with its old value. The corpus counts no clocks. The corpus reads or writes the bytes of
// LWL, LWR, SWL and SWR in one access or two; here it is one, so accesses are compared by their bytes. The unit of the
// result is the corpus file: it passes when all of its cases pass.

import { elaborate } from '../src/elaborate.ts';
import type { Executor } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun } from './singlestep.ts';

export const CORPUS_REVISION = '51e227447d0b93882a8f13c87c6cee72819efdd3';
export const FILES = ['machines/r3000/r3000.ugm', 'machines/r3000/gte.ugm', 'machines/r3000/bench.ugm'];

export const UNITS = [
  'ADD', 'ADDI', 'ADDIU', 'ADDU', 'AND', 'ANDI', 'BCondZ', 'BEQ', 'BGTZ', 'BLEZ', 'BNE', 'BREAK', 'DIV', 'DIVU', 'J', 'JAL',
  'JALR', 'JR', 'LB', 'LBU', 'LH', 'LHU', 'LUI', 'LW', 'LWL', 'LWR', 'MFHI', 'MFLO', 'MTHI', 'MTLO', 'MULT', 'MULTU', 'NOR',
  'OR', 'ORI', 'SB', 'SHL', 'SLL', 'SLLV', 'SLT', 'SLTI', 'SLTIU', 'SLTU', 'SRA', 'SRAV', 'SRL', 'SRLV', 'SUB', 'SUBU', 'SW',
  'SWL', 'SWR', 'SYSCALL', 'XOR', 'XORI',
];
const url = (unit: string): string => `https://raw.githubusercontent.com/SingleStepTests/r3000/${CORPUS_REVISION}/v1/${unit}.json.bin`;

// A state in the corpus's binary form (its transcode_json.py): R0 to R31, HI, LO, EPC, TAR, CAUSE and PC; the branch
// whose delay slot the next instruction is in (its target, whether there is one, whether it is taken); and the register
// (-1: none) and value of the load that the next instruction does not see.
type State = { words: Uint32Array; target: number; slot: boolean; taken: boolean; ld: number; ldv: number };
const [HI, LO, EPC, TAR, CAUSE, PC] = [32, 33, 34, 35, 36, 37];
const STATE_BYTES = 38 * 4 + 12 + 8;
type Access = { kind: number; addr: number; size: number; value: number };
const WRITE = 2; // the kind of an access that writes
export type Case = { index: number; initial: State; final: State; accesses: Access[] };

// The cases of a corpus file.
export function* cases(bytes: Uint8Array): Generator<Case> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = v.getInt32(0, true);
  let p = 4;
  const state = (): State => {
    const word = (k: number): number => v.getUint32(p + 4 * k, true);
    const s: State = {
      words: Uint32Array.from({ length: 38 }, (_, k) => word(k)),
      target: word(38), slot: word(39) !== 0, taken: word(40) !== 0, ld: v.getInt32(p + 41 * 4, true), ldv: word(42),
    };
    p += STATE_BYTES;
    return s;
  };
  for (let index = 0; index < count; index++) {
    p += 51 + 8; // the case's name, its instruction and that instruction's address, which its first access repeats
    const initial = state();
    const final = state();
    const n = v.getUint32(p, true);
    p += 4;
    const accesses = Array.from({ length: n }, (_, k): Access => {
      const q = p + 24 * k;
      return { value: v.getUint32(q, true), kind: v.getUint32(q + 8, true), addr: v.getUint32(q + 12, true), size: v.getUint32(q + 20, true) };
    });
    p += 24 * n;
    yield { index, initial, final, accesses };
  }
}

const corpusRun = runOnce(runCorpus);

// With `only`, the units it names (unitsOfRun); `limit` runs only each unit's first cases, for development.
export async function runCorpus(env: CheckEnv, only?: readonly string[], limit = Infinity): Promise<ItemResult[]> {
  const units = unitsOfRun(UNITS, only);
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const bench = new Bench(elaborate(sources, 'r3000_bench'));
  const items: ItemResult[] = [];
  for (const unit of units) {
    const item: ItemResult = { id: unit, passed: 0, total: 0, failures: [] };
    for (const c of cases(await env.fetch(url(unit)))) {
      if (c.index >= limit) break;
      item.total++;
      const f = bench.run(c);
      if (f === null) item.passed++;
      else if (item.failures.length < 3) item.failures.push(`case ${c.index}: ${f}`);
    }
    items.push(item);
  }
  return items;
}

export const r3000SingleStep: Check = {
  id: 'r3000-singlesteptests',
  machine: 'r3000',
  async run(env, units) {
    return { check: this.id, unit: 'instruction', items: await corpusRun(env, units) };
  },
};

const hex = (v: number): string => `0x${(v >>> 0).toString(16)}`;
const next = (s: State): number => (s.slot && s.taken ? s.target : s.words[PC] + 4) >>> 0;

const LONGEST = 8; // more ticks than any instruction takes

class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly slots: Record<'data' | 'request' | 'rw' | 'addr' | 'size' | 'lanes' | 'dout', number>;
  private readonly code: number;

  constructor(design: ReturnType<typeof elaborate>) {
    this.runner = new CaseRunner<Executor>(design, compiled);
    const m = this.runner.machine;
    const cpu = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.slots = { data: m.signalSlot('data'), request: cpu('request'), rw: cpu('rw'), addr: cpu('addr'), size: cpu('size'), lanes: cpu('lanes'), dout: cpu('dout') };
    this.code = m.regSlot('cpu.req_code');
  }

  // Runs one case; returns null when it passes, or the first difference.
  run(c: Case): string | null {
    const s = this.slots;
    const { initial, final } = c;
    // The bytes that the corpus reads and writes, by address.
    const bytes = new Map<number, { kind: number; value: number }>();
    for (const a of c.accesses.slice(1)) {
      for (let k = 0; k < a.size; k++) bytes.set((a.addr + k) >>> 0, { kind: a.kind, value: (a.value >>> (8 * k)) & 0xff });
    }
    let fetched = 0;
    let accessed = bytes.size === 0;
    const diffs = this.runner.run({
      name: String(c.index),
      regs: [
        ['cpu.pc', BigInt(initial.words[PC])], ['cpu.npc', BigInt(next(initial))], ['cpu.at', BigInt((initial.words[PC] - 4) >>> 0)],
        ['cpu.slot', initial.slot ? 1n : 0n], ['cpu.taken', initial.taken ? 1n : 0n],
        ['cpu.ld', BigInt(Math.max(initial.ld, 0))], ['cpu.ldv', BigInt(initial.ldv)],
        ['cpu.hi', BigInt(initial.words[HI])], ['cpu.lo', BigInt(initial.words[LO])], ['cpu.epc', BigInt(initial.words[EPC])],
        ['cpu.target', BigInt(initial.words[TAR])], ['cpu.cause', BigInt(initial.words[CAUSE])],
      ],
      cells: Array.from({ length: 32 }, (_, index) => ({ mem: 'cpu.r', index, value: BigInt(initial.words[index]) })),
      ticks: LONGEST,
      until: () => fetched === 2, // the next instruction is asked for: this one has ended
      signals: (m) => {
        const on = (slot: number): number => m.signalNumber(slot);
        if (on(s.request) === 0) return null;
        const addr = on(s.addr);
        if (m.regValue(this.code) === 1n) {
          fetched++;
          if (fetched === 2) return accessed ? null : 'the instruction does not access memory';
          if (addr !== c.accesses[0].addr) return `the instruction is read at ${hex(addr)}, expected ${hex(c.accesses[0].addr)}`;
          m.setSignalValue(s.data, BigInt(c.accesses[0].value));
          m.settle();
          return null;
        }
        if (accessed) return `an access at ${hex(addr)} that the corpus does not give`;
        accessed = true;
        const write = on(s.rw) === 1;
        const base = (addr & ~3) >>> 0;
        const lanes = on(s.lanes);
        let word = 0x5a5a5a5a; // a byte that the corpus does not read
        for (const [at, b] of bytes) {
          if (((at & ~3) >>> 0) !== base) return `an access at ${hex(addr)}, expected ${hex(at)}`;
          if ((b.kind === WRITE) !== write) return `a ${write ? 'write' : 'read'} at ${hex(addr)}, expected a ${write ? 'read' : 'write'}`;
          const k = at & 3;
          if (write && (((lanes >>> k) & 1) === 0 || ((on(s.dout) >>> (8 * k)) & 0xff) !== b.value)) return `lanes ${lanes.toString(2)} of ${hex(on(s.dout))} written, expected ${hex(b.value)} at ${hex(at)}`;
          word = (word & ~(0xff << (8 * k))) | (b.value << (8 * k));
        }
        if (write && [0, 1, 2, 3].some((k) => ((lanes >>> k) & 1) === 1 && !bytes.has(base + k))) return `lanes ${lanes.toString(2)} written, more than the corpus writes`;
        if (!write) {
          m.setSignalValue(s.data, BigInt(word >>> 0));
          m.settle();
        }
        return null;
      },
      expectRegs: [
        ['cpu.pc', BigInt(final.words[PC])], ['cpu.npc', BigInt(next(final))],
        ['cpu.slot', final.slot ? 1n : 0n], ['cpu.taken', final.taken ? 1n : 0n],
        ['cpu.ld', BigInt(Math.max(final.ld, 0))], ...(final.ld > 0 ? [['cpu.ldv', BigInt(final.ldv)] as [string, bigint]] : []),
        ['cpu.hi', BigInt(final.words[HI])], ['cpu.lo', BigInt(final.words[LO])], ['cpu.epc', BigInt(final.words[EPC])],
        ['cpu.target', BigInt(final.words[TAR])], ['cpu.cause', BigInt(final.words[CAUSE])],
      ],
      expectCells: Array.from({ length: 32 }, (_, index) => ({ mem: 'cpu.r', index, value: BigInt(final.words[index]) })),
    });
    return diffs.length > 0 ? diffs[0] : null;
  }
}
