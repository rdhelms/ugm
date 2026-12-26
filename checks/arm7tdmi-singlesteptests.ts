// Reruns the SingleStepTests ARM7TDMI corpus (https://github.com/SingleStepTests/ARM7TDMI, MIT licence) against
// machines/arm7tdmi on the compiled tier (the other tiers agree with it by the machine's tier agreement check,
// checks/tiers.ts). Each corpus file holds the cases of one form of instruction; a case gives every register of every
// mode and the two instructions of the pipeline before and after one instruction, and the memory cycles that the
// instruction makes. The bench has no memory: each read is given the data that the corpus gives for it. Compared are
// each memory cycle's kind (instruction read, data read or write), size, address, whether it is sequential, whether
// it is locked, and the data of a write; that the instruction makes no other memory cycle; and at its end every
// register of every mode, both status registers, the pipeline, and whether the next fetch is sequential. The corpus
// says that its cycle numbers are not right, so they are not compared, and internal cycles are not judged. A case whose
// final CPSR has a bit set that the ARM7TDMI's CPSR does not hold (bits 27 to 8) fails. The unit of
// the result is the corpus file: it passes when all of its cases pass.

import { elaborate } from '../src/elaborate.ts';
import type { Executor } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = 'e3097d88d428752736b949d94c094d5da50f0db6';
export const FILES = ['machines/arm7tdmi/arm7tdmi.ugm', 'machines/arm7tdmi/thumb.ugm', 'machines/arm7tdmi/multiplier.ugm', 'machines/arm7tdmi/bench.ugm'];

export const UNITS = [
  'arm_b_bl', 'arm_bx', 'arm_cdp', 'arm_data_proc_immediate', 'arm_data_proc_immediate_shift', 'arm_data_proc_register_shift',
  'arm_ldm_stm', 'arm_ldr_str_immediate_offset', 'arm_ldr_str_register_offset', 'arm_ldrh_strh', 'arm_ldrsb_ldrsh',
  'arm_mcr_mrc', 'arm_mrs', 'arm_msr_imm', 'arm_msr_reg', 'arm_mul_mla', 'arm_mull_mlal', 'arm_stc_ldc', 'arm_swi', 'arm_swp',
  'thumb_add_cmp_mov_hi', 'thumb_add_sp_or_pc', 'thumb_add_sub', 'thumb_add_sub_sp', 'thumb_b', 'thumb_bcc',
  'thumb_bl_blx_prefix', 'thumb_bl_suffix', 'thumb_bx', 'thumb_data_proc', 'thumb_ldm_stm', 'thumb_ldr_pc_rel',
  'thumb_ldr_str_imm_offset', 'thumb_ldr_str_reg_offset', 'thumb_ldr_str_sp_rel', 'thumb_ldrb_strb_imm_offset',
  'thumb_ldrh_strh_imm_offset', 'thumb_ldrh_strh_reg_offset', 'thumb_ldrsb_strb_reg_offset', 'thumb_ldrsh_ldrsb_reg_offset',
  'thumb_lsl_lsr_asr', 'thumb_mov_cmp_add_sub', 'thumb_push_pop', 'thumb_swi', 'thumb_undefined_bcc',
];
export const url = (unit: string): string => `https://raw.githubusercontent.com/SingleStepTests/ARM7TDMI/${CORPUS_REVISION}/v1/${unit}.json.bin`;

// The words of a state in the corpus' binary form (its transcode_json.py): R0 to R15, R8 to R14 of FIQ, R13 and R14 of
// SVC, ABT, IRQ and undefined mode, CPSR, the SPSRs of FIQ, SVC, ABT, IRQ and undefined mode, the instruction about to
// run and the one after it, and the kind of access of the next instruction read.
export const PC = 15;
export const FIQ = 16;
export const CPSR = 31;
export const SPSR = 32;
const PIPELINE = 37;
const ACCESS = 39;
const STATE_WORDS = 40;
export type State = Uint32Array;
// kind: 0 an instruction read, 1 a data read, 2 a write; access: 1 sequential, 2 instruction, 8 locked.
type Transfer = { kind: number; size: number; addr: number; data: number; access: number };
export type Case = { index: number; initial: State; final: State; transfers: Transfer[] };

// The cases of a corpus file.
export function* cases(bytes: Uint8Array): Generator<Case> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== 0xd33dbae0) throw new Error('not a file of the ARM7TDMI corpus');
  const count = v.getUint32(4, true);
  let at = 8;
  for (let index = 0; index < count; index++) {
    let p = at + 4;
    at += v.getUint32(at, true);
    const state = (): State => {
      const s = Uint32Array.from({ length: STATE_WORDS }, (_, k) => v.getUint32(p + 8 + 4 * k, true));
      p += v.getUint32(p, true);
      return s;
    };
    const initial = state();
    const final = state();
    const n = v.getUint32(p + 8, true);
    const transfers = Array.from({ length: n }, (_, k): Transfer => {
      const w = (j: number): number => v.getUint32(p + 12 + 24 * k + 4 * j, true);
      return { kind: w(0), size: w(1), addr: w(2), data: w(3), access: w(5) };
    });
    yield { index, initial, final, transfers };
  }
}

const corpusRun = runOnce(runCorpus);

// With `only`, the units it names (unitsOfRun); `limit` runs only each unit's first cases, for development.
export async function runCorpus(env: CheckEnv, only?: readonly string[], limit = Infinity): Promise<ItemResult[]> {
  const units = unitsOfRun(UNITS, only);
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const bench = new Bench(elaborate(sources, 'arm7tdmi_bench'));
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

export const arm7tdmiSingleStep: Check = {
  id: 'arm7tdmi-singlesteptests',
  machine: 'arm7tdmi',
  async run(env, units) {
    return { check: this.id, unit: 'form of instruction', items: await corpusRun(env, units) };
  },
};

// A state's registers and memory cells in the description: CPSR's fields, and the words of cpu.r and cpu.spsr.
function registers(s: State): [string, bigint][] {
  const cpsr = s[CPSR];
  const bit = (k: number): bigint => BigInt((cpsr >>> k) & 1);
  return [
    ['cpu.pc', BigInt(s[PC])], ['cpu.n', bit(31)], ['cpu.z', bit(30)], ['cpu.c', bit(29)], ['cpu.v', bit(28)],
    ['cpu.i', bit(7)], ['cpu.f', bit(6)], ['cpu.thumb', bit(5)], ['cpu.mode', BigInt(cpsr & 31)],
    ['cpu.execute', BigInt(s[PIPELINE])], ['cpu.decode', BigInt(s[PIPELINE + 1])], ['cpu.t', 0n],
    ['cpu.width', (cpsr & 0x20) !== 0 ? 1n : 2n], ['cpu.sequential', BigInt(s[ACCESS] & 1)],
  ];
}
const cells = (s: State): Cell[] => [
  ...Array.from({ length: 15 }, (_, k): Cell => ({ mem: 'cpu.r', index: k, value: BigInt(s[k]) })),
  ...Array.from({ length: 15 }, (_, k): Cell => ({ mem: 'cpu.r', index: 15 + k, value: BigInt(s[FIQ + k]) })),
  ...Array.from({ length: 5 }, (_, k): Cell => ({ mem: 'cpu.spsr', index: k, value: BigInt(s[SPSR + k]) })),
];

const RESERVED = 0x0fffff00; // the bits of a status register that the ARM7TDMI does not hold

const LONGEST = 32; // more cycles than any instruction takes

class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly slots: Record<'data' | 'addr' | 'dout' | 'rw' | 'size' | 'mreq' | 'seq' | 'opc' | 'lock', number>;
  private readonly t: number;

  constructor(design: ReturnType<typeof elaborate>) {
    this.runner = new CaseRunner<Executor>(design, compiled);
    const m = this.runner.machine;
    const cpu = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.slots = {
      data: m.signalSlot('data'), addr: cpu('addr'), dout: cpu('dout'), rw: cpu('rw'), size: cpu('size'), mreq: cpu('mreq'),
      seq: cpu('seq'), opc: cpu('opc'), lock: cpu('lock'),
    };
    this.t = m.regSlot('cpu.t');
  }

  // Runs one case; returns null when it passes, or the first difference.
  run(c: Case): string | null {
    const m = this.runner.machine;
    const s = this.slots;
    const on = (slot: number): number => m.signalNumber(slot);
    let done = 0; // the memory cycles made so far
    const show = (x: Transfer): string => `${['instruction read', 'data read', 'write'][x.kind]} of ${x.size} at 0x${x.addr.toString(16)}, data 0x${x.data.toString(16)}, access ${x.access}`;
    const diffs = this.runner.run({
      name: String(c.index),
      regs: [...registers(c.initial), ['cpu.ab', BigInt((c.initial[PC] & ((c.initial[CPSR] & 0x20) !== 0 ? ~1 : ~3)) >>> 0)]],
      cells: cells(c.initial),
      ticks: LONGEST,
      until: (_m, t) => t > 0 && m.regValue(this.t) === 0n,
      signals: (_m, t) => {
        if (t > 0 && m.regValue(this.t) === 0n) return done === c.transfers.length ? null : `the instruction ends before its ${show(c.transfers[done])}`;
        if (on(s.mreq) === 0) return null;
        const want = c.transfers[done++];
        const size = 1 << on(s.size);
        const kind = on(s.rw) === 1 ? 2 : on(s.opc) === 1 ? 0 : 1;
        const spread = (x: number): number => (size === 4 ? x : size === 2 ? ((x & 0xffff) * 0x10001) >>> 0 : ((x & 0xff) * 0x1010101) >>> 0);
        const got: Transfer = {
          kind, size, addr: on(s.addr), data: kind === 2 ? on(s.dout) : want?.data ?? 0,
          access: on(s.seq) | (on(s.opc) << 1) | (on(s.lock) << 3),
        };
        if (want === undefined) return `one more memory cycle than the corpus gives: ${show(got)}`;
        if (got.kind !== want.kind || got.size !== want.size || got.addr !== want.addr || got.access !== want.access || (kind === 2 && got.data !== spread(want.data))) {
          return `memory cycle ${done}: expected ${show(want)}, got ${show(got)}`;
        }
        if (kind !== 2) {
          m.setSignalValue(s.data, BigInt(spread(want.data)));
          m.settle();
        }
        return null;
      },
      expectRegs: registers(c.final),
      expectCells: cells(c.final),
    });
    if (diffs.length > 0) return diffs[0];
    const absent = c.final[CPSR] & RESERVED;
    return absent === 0 ? null : `CPSR has no bits 27 to 8, expected 0x${absent.toString(16)} there`;
  }
}
