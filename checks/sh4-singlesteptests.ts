// Reruns the SingleStepTests SH-4 corpus (https://github.com/SingleStepTests/sh4, MIT licence) against machines/sh4 on
// the compiled tier (the other tiers agree with it by the machine's tier agreement check, checks/tiers.ts). Each corpus
// file holds 500 cases of one instruction, which were made with the interpreter of the emulator Reicast: a case gives
// the registers before and after four instructions, of which the second is the one in question, and their memory
// accesses. Compared are the address, size and data of every access and, at the end, every register. The result of
// floating-point arithmetic passes when it is the corpus's number or one next to it: the corpus's own notes say that its
// results depend on the computer that it was made on. The unit of the result is the corpus file: it passes when all of
// its cases that are not left out pass.
//
// The files left out: SLEEP and TRAPA, which do nothing in the corpus; FIPR, FTRV and FSRRA, whose results are not those
// of ordinary arithmetic (checks/sh4-fpu-mame.ts compares them).
//
// The cases left out, in which the corpus does not do what Hitachi's manual says, or does not say what it did:
//   - what the chip answers with an exception: an access whose address is not a multiple of its size, a jump to an odd
//     address, an instruction of the system in user mode, a floating-point instruction while SR.FD is 1;
//   - FPSCR's rounding modes 2 and 3, which the chip does not have;
//   - an access or a jump to the chip's own registers;
//   - an access to the bytes of an instruction of the case;
//   - DIV1 of a register by itself, which the corpus computes from the changed register;
//   - FTRC of a number of 2^31 or more, to which the corpus gives other limits;
//   - RTE to the other bank of registers, whose delay slot the corpus runs before the change;
//   - an instruction that sets SR to user mode and to bank 1 at once.

import { elaborate } from '../src/elaborate.ts';
import type { Executor } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = '48975cb1a9569abb5a0cba587013ea54edf79100';
export const FILES = ['machines/webassembly/float.ugm', 'machines/sh4/arithmetic.ugm', 'machines/sh4/sh4.ugm', 'machines/sh4/instructions.ugm', 'machines/sh4/bench.ugm'];

export const UNITS = [
  '0000000000001000_sz0_pr0', '0000000000001001_sz0_pr0', '0000000000001011_sz0_pr0', '0000000000011000_sz0_pr0', '0000000000011001_sz0_pr0',
  '0000000000101000_sz0_pr0', '0000000000101011_sz0_pr0', '0000000000111000_sz0_pr0', '0000000001001000_sz0_pr0', '0000000001011000_sz0_pr0', '0000mmmm00000011_sz0_pr0',
  '0000mmmm00100011_sz0_pr0', '0000nnnn00000010_sz0_pr0', '0000nnnn00001010_sz0_pr0', '0000nnnn00010010_sz0_pr0', '0000nnnn00011010_sz0_pr0', '0000nnnn00100010_sz0_pr0',
  '0000nnnn00101001_sz0_pr0', '0000nnnn00101010_sz0_pr0', '0000nnnn00110010_sz0_pr0', '0000nnnn00111010_sz0_pr0', '0000nnnn01000010_sz0_pr0', '0000nnnn01011010_sz0_pr0',
  '0000nnnn01101010_sz0_pr0', '0000nnnn10010011_sz0_pr0', '0000nnnn10100011_sz0_pr0', '0000nnnn10110011_sz0_pr0', '0000nnnn11000011_sz0_pr0', '0000nnnn11111010_sz0_pr0',
  '0000nnnn1mmm0010_sz0_pr0', '0000nnnnmmmm0100_sz0_pr0', '0000nnnnmmmm0101_sz0_pr0', '0000nnnnmmmm0110_sz0_pr0', '0000nnnnmmmm0111_sz0_pr0', '0000nnnnmmmm1100_sz0_pr0',
  '0000nnnnmmmm1101_sz0_pr0', '0000nnnnmmmm1110_sz0_pr0', '0001nnnnmmmmdddd_sz0_pr0', '0010nnnnmmmm0000_sz0_pr0', '0010nnnnmmmm0001_sz0_pr0', '0010nnnnmmmm0010_sz0_pr0',
  '0010nnnnmmmm0100_sz0_pr0', '0010nnnnmmmm0101_sz0_pr0', '0010nnnnmmmm0110_sz0_pr0', '0010nnnnmmmm0111_sz0_pr0', '0010nnnnmmmm1000_sz0_pr0', '0010nnnnmmmm1001_sz0_pr0',
  '0010nnnnmmmm1010_sz0_pr0', '0010nnnnmmmm1011_sz0_pr0', '0010nnnnmmmm1100_sz0_pr0', '0010nnnnmmmm1101_sz0_pr0', '0010nnnnmmmm1110_sz0_pr0', '0010nnnnmmmm1111_sz0_pr0',
  '0011nnnnmmmm0000_sz0_pr0', '0011nnnnmmmm0010_sz0_pr0', '0011nnnnmmmm0011_sz0_pr0', '0011nnnnmmmm0100_sz0_pr0', '0011nnnnmmmm0101_sz0_pr0', '0011nnnnmmmm0110_sz0_pr0',
  '0011nnnnmmmm0111_sz0_pr0', '0011nnnnmmmm1000_sz0_pr0', '0011nnnnmmmm1010_sz0_pr0', '0011nnnnmmmm1011_sz0_pr0', '0011nnnnmmmm1100_sz0_pr0', '0011nnnnmmmm1101_sz0_pr0',
  '0011nnnnmmmm1110_sz0_pr0', '0011nnnnmmmm1111_sz0_pr0', '0100mmmm00000110_sz0_pr0', '0100mmmm00000111_sz0_pr0', '0100mmmm00001010_sz0_pr0', '0100mmmm00001011_sz0_pr0',
  '0100mmmm00001110_sz0_pr0', '0100mmmm00010110_sz0_pr0', '0100mmmm00010111_sz0_pr0', '0100mmmm00011010_sz0_pr0', '0100mmmm00011110_sz0_pr0', '0100mmmm00100110_sz0_pr0',
  '0100mmmm00100111_sz0_pr0', '0100mmmm00101010_sz0_pr0', '0100mmmm00101011_sz0_pr0', '0100mmmm00101110_sz0_pr0', '0100mmmm00110111_sz0_pr0', '0100mmmm00111110_sz0_pr0',
  '0100mmmm01000111_sz0_pr0', '0100mmmm01001110_sz0_pr0', '0100mmmm01010110_sz0_pr0', '0100mmmm01011010_sz0_pr0', '0100mmmm01100110_sz0_pr0', '0100mmmm01101010_sz0_pr0',
  '0100mmmm11110110_sz0_pr0', '0100mmmm11111010_sz0_pr0', '0100mmmm1nnn0111_sz0_pr0', '0100mmmm1nnn1110_sz0_pr0', '0100nnnn00000000_sz0_pr0', '0100nnnn00000001_sz0_pr0',
  '0100nnnn00000010_sz0_pr0', '0100nnnn00000011_sz0_pr0', '0100nnnn00000100_sz0_pr0', '0100nnnn00000101_sz0_pr0', '0100nnnn00001000_sz0_pr0', '0100nnnn00001001_sz0_pr0',
  '0100nnnn00010000_sz0_pr0', '0100nnnn00010001_sz0_pr0', '0100nnnn00010010_sz0_pr0', '0100nnnn00010011_sz0_pr0', '0100nnnn00010101_sz0_pr0', '0100nnnn00011000_sz0_pr0',
  '0100nnnn00011001_sz0_pr0', '0100nnnn00011011_sz0_pr0', '0100nnnn00100000_sz0_pr0', '0100nnnn00100001_sz0_pr0', '0100nnnn00100010_sz0_pr0', '0100nnnn00100011_sz0_pr0',
  '0100nnnn00100100_sz0_pr0', '0100nnnn00100101_sz0_pr0', '0100nnnn00101000_sz0_pr0', '0100nnnn00101001_sz0_pr0', '0100nnnn00110010_sz0_pr0', '0100nnnn00110011_sz0_pr0',
  '0100nnnn01000011_sz0_pr0', '0100nnnn01010010_sz0_pr0', '0100nnnn01100010_sz0_pr0', '0100nnnn11110010_sz0_pr0', '0100nnnn1mmm0011_sz0_pr0', '0100nnnnmmmm1100_sz0_pr0',
  '0100nnnnmmmm1101_sz0_pr0', '0101nnnnmmmmdddd_sz0_pr0', '0110nnnnmmmm0000_sz0_pr0', '0110nnnnmmmm0001_sz0_pr0', '0110nnnnmmmm0010_sz0_pr0', '0110nnnnmmmm0011_sz0_pr0',
  '0110nnnnmmmm0100_sz0_pr0', '0110nnnnmmmm0101_sz0_pr0', '0110nnnnmmmm0110_sz0_pr0', '0110nnnnmmmm0111_sz0_pr0', '0110nnnnmmmm1000_sz0_pr0', '0110nnnnmmmm1001_sz0_pr0',
  '0110nnnnmmmm1010_sz0_pr0', '0110nnnnmmmm1011_sz0_pr0', '0110nnnnmmmm1100_sz0_pr0', '0110nnnnmmmm1101_sz0_pr0', '0110nnnnmmmm1110_sz0_pr0', '0110nnnnmmmm1111_sz0_pr0',
  '0111nnnniiiiiiii_sz0_pr0', '10000000nnnndddd_sz0_pr0', '10000001nnnndddd_sz0_pr0', '10000100mmmmdddd_sz0_pr0', '10000101mmmmdddd_sz0_pr0', '10001000iiiiiiii_sz0_pr0',
  '10001001dddddddd_sz0_pr0', '10001011dddddddd_sz0_pr0', '10001101dddddddd_sz0_pr0', '10001111dddddddd_sz0_pr0', '1001nnnndddddddd_sz0_pr0', '1010dddddddddddd_sz0_pr0',
  '1011dddddddddddd_sz0_pr0', '11000000dddddddd_sz0_pr0', '11000001dddddddd_sz0_pr0', '11000010dddddddd_sz0_pr0', '11000100dddddddd_sz0_pr0',
  '11000101dddddddd_sz0_pr0', '11000110dddddddd_sz0_pr0', '11000111dddddddd_sz0_pr0', '11001000iiiiiiii_sz0_pr0', '11001001iiiiiiii_sz0_pr0', '11001010iiiiiiii_sz0_pr0',
  '11001011iiiiiiii_sz0_pr0', '11001100iiiiiiii_sz0_pr0', '11001101iiiiiiii_sz0_pr0', '11001110iiiiiiii_sz0_pr0', '11001111iiiiiiii_sz0_pr0', '1101nnnndddddddd_sz0_pr0',
  '1110nnnniiiiiiii_sz0_pr0', '1111001111111101_sz0_pr0', '1111101111111101_sz0_pr0', '1111mmm000111101_sz0_pr1', '1111mmm010111101_sz0_pr0', '1111mmmm00011101_sz0_pr0',
  '1111mmmm00111101_sz0_pr0', '1111nnn000101101_sz0_pr1', '1111nnn001001101_sz0_pr1', '1111nnn001011101_sz0_pr1',
  '1111nnn001101101_sz0_pr1', '1111nnn010101101_sz0_pr0', '1111nnn011111101_sz0_pr0', '1111nnn0mmm00000_sz0_pr1', '1111nnn0mmm00001_sz0_pr1', '1111nnn0mmm00010_sz0_pr1',
  '1111nnn0mmm00011_sz0_pr1', '1111nnn0mmm00100_sz0_pr1', '1111nnn0mmm00101_sz0_pr1', '1111nnn0mmm01100_sz1_pr0', '1111nnn0mmm11100_sz1_pr0', '1111nnn0mmmm0110_sz1_pr0',
  '1111nnn0mmmm1000_sz1_pr0', '1111nnn0mmmm1001_sz1_pr0', '1111nnn1mmm01100_sz1_pr0', '1111nnn1mmm11100_sz1_pr0', '1111nnn1mmmm0110_sz1_pr0', '1111nnn1mmmm1000_sz1_pr0',
  '1111nnn1mmmm1001_sz1_pr0', '1111nnnn00001101_sz0_pr0', '1111nnnn00101101_sz0_pr0', '1111nnnn01001101_sz0_pr0', '1111nnnn01011101_sz0_pr0', '1111nnnn01101101_sz0_pr0',
  '1111nnnn10001101_sz0_pr0', '1111nnnn10011101_sz0_pr0', '1111nnnnmmm00111_sz1_pr0', '1111nnnnmmm01010_sz1_pr0', '1111nnnnmmm01011_sz1_pr0',
  '1111nnnnmmm10111_sz1_pr0', '1111nnnnmmm11010_sz1_pr0', '1111nnnnmmm11011_sz1_pr0', '1111nnnnmmmm0000_sz0_pr0', '1111nnnnmmmm0001_sz0_pr0', '1111nnnnmmmm0010_sz0_pr0',
  '1111nnnnmmmm0011_sz0_pr0', '1111nnnnmmmm0100_sz0_pr0', '1111nnnnmmmm0101_sz0_pr0', '1111nnnnmmmm0110_sz0_pr0', '1111nnnnmmmm0111_sz0_pr0', '1111nnnnmmmm1000_sz0_pr0',
  '1111nnnnmmmm1001_sz0_pr0', '1111nnnnmmmm1010_sz0_pr0', '1111nnnnmmmm1011_sz0_pr0', '1111nnnnmmmm1100_sz0_pr0', '1111nnnnmmmm1110_sz0_pr0',
];
const url = (unit: string): string => `https://raw.githubusercontent.com/SingleStepTests/sh4/${CORPUS_REVISION}/${unit}.json.bin`;

// A state in the corpus's binary form (its transcode_json.py): R0 to R15, R0 to R7 of the other bank, the two banks of
// floating-point registers, and the others.
const [PC, GBR, SR, SSR, SPC, VBR, SGR, DBR, MACL, MACH, PR, FPSCR, FPUL] = Array.from({ length: 13 }, (_, k) => 56 + k);
const WORDS = 69;
type Access = { fetch: number | null; code: number; write: { at: number; value: bigint; size: number } | null; read: { at: number; value: bigint; size: number } | null };
export type Case = { index: number; initial: Uint32Array; final: Uint32Array; steps: Access[]; codes: number[] };

// The cases of a corpus file.
export function* cases(bytes: Uint8Array): Generator<Case> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at: number): number => v.getUint32(at, true);
  let p = 0;
  for (let index = 0; p < bytes.length; index++) {
    const end = p + 4;
    p = end;
    const part = <T>(read: (at: number) => T): T => {
      const x = read(p);
      p += word(p);
      return x;
    };
    const state = (at: number): Uint32Array => Uint32Array.from({ length: WORDS }, (_, k) => word(at + 8 + 4 * k));
    const initial = part(state);
    const final = part(state);
    const steps = part((at) => Array.from({ length: 4 }, (_, k): Access => {
      const q = at + 12 + 44 * k;
      const acts = word(q);
      return {
        fetch: acts & 4 ? word(q + 4) : null,
        code: word(q + 8),
        write: acts & 2 ? { at: word(q + 12), value: v.getBigUint64(q + 16, true), size: word(q + 24) } : null,
        read: acts & 1 ? { at: word(q + 28), value: v.getBigUint64(q + 32, true), size: word(q + 40) } : null,
      };
    }));
    const codes = part((at) => Array.from({ length: 5 }, (_, k) => word(at + 8 + 4 * k)));
    yield { index, initial, final, steps, codes };
  }
}

const corpusRun = runOnce(runCorpus);

// With `only`, the units it names (unitsOfRun); `limit` runs only each unit's first cases, for development.
export async function runCorpus(env: CheckEnv, only?: readonly string[], limit = Infinity): Promise<ItemResult[]> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const bench = new Bench(elaborate(sources, 'sh4_bench'));
  const items: ItemResult[] = [];
  for (const unit of unitsOfRun(UNITS, only)) {
    const item: ItemResult = { id: unit, passed: 0, total: 0, failures: [] };
    for (const c of cases(await env.fetch(url(unit)))) {
      if (c.index >= limit) break;
      if (bench.leavesOut(c)) continue;
      item.total++;
      const f = bench.run(unit, c);
      if (f === null) item.passed++;
      else if (item.failures.length < 3) item.failures.push(`case ${c.index}: ${f}`);
    }
    items.push(item);
  }
  return items;
}

export const sh4SingleStep: Check = {
  id: 'sh4-singlesteptests',
  machine: 'sh4',
  async run(env, units) {
    return { check: this.id, unit: 'instruction', items: await corpusRun(env, units) };
  },
};

const hex = (v: number | bigint): string => `0x${v.toString(16)}`;
const upper = (a: number): number => a >>> 26;
const REGISTERS: [string, number][] = [
  ['pc', PC], ['gbr', GBR], ['ssr', SSR], ['spc', SPC], ['vbr', VBR], ['sgr', SGR], ['dbr', DBR], ['macl', MACL], ['mach', MACH], ['pr', PR], ['fpul', FPUL],
];
const bits = (v: number, names: [string, number, number][]): [string, bigint][] => names.map(([n, lo, w]) => [`cpu.${n}`, BigInt((v >>> lo) & (2 ** w - 1))]);
const srBits = (v: number): [string, bigint][] => bits(v, [['t', 0, 1], ['s', 1, 1], ['mask', 4, 4], ['q', 8, 1], ['m', 9, 1], ['no_float', 15, 1], ['blocked', 28, 1], ['bank', 29, 1], ['system', 30, 1]]);
const fpscrBits = (v: number): [string, bigint][] => bits(v, [['rz', 0, 1], ['notes', 1, 17], ['dn', 18, 1], ['double', 19, 1], ['pairs', 20, 1], ['fr', 21, 1]]);

const CODE = 16; // the first MiB of `ram` in which the bench keeps instructions that are not in the main memory
const CHIP = 0x1ffc000;

// Whether two results are the same number, or numbers next to each other.
function near(a: number, b: number): boolean {
  return Math.abs((a | 0) - (b | 0)) <= 1;
}

class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly slots: Record<'data' | 'request' | 'rw' | 'addr' | 'size' | 'dout', number>;
  private readonly f: number;

  constructor(design: ReturnType<typeof elaborate>) {
    this.runner = new CaseRunner<Executor>(design, compiled);
    const m = this.runner.machine;
    const cpu = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.slots = { data: m.signalSlot('data'), request: cpu('request'), rw: cpu('rw'), addr: cpu('addr'), size: cpu('size'), dout: cpu('dout') };
    this.f = design.mems.findIndex((x) => x.path === 'cpu.f');
  }

  leavesOut(c: Case): boolean {
    const sr = c.initial[SR];
    const op = c.codes[1];
    const own = (a: number): boolean => a >>> 29 === 7 && upper(a) !== 0x38;
    const at = c.initial[PC];
    if ((op & 0xf00f) === 0x3004 && ((op >>> 8) & 15) === ((op >>> 4) & 15) || own(at) || upper(at) === 0x38 || upper(at) === 0x1f) return true;
    if ((op >>> 12) === 15 || [0x5a, 0x6a, 0x52, 0x62, 0x56, 0x66].includes(op & 0xff) && [0, 4].includes(op >>> 12)) {
      if ((sr >>> 15) & 1 || (c.initial[FPSCR] & 2) !== 0) return true;
    }
    if (((sr >>> 30) & 1) === 0 && ofSystem(op)) return true;
    const to = goesTo(op, c.initial) >>> 0;
    if (c.steps[0].code !== c.codes[0]) return true; // a case that has overwritten its own instructions
    if (op === 0x002b && ((c.initial[SSR] ^ sr) & 0x60000000) !== 0) return true;
    if (to % 2 !== 0 || own(to)) return true;
    if ((op & 0xf0ff) === 0xf03d && ((c.initial[40 + ((op >>> 8) & 15)] >>> 23) & 0xff) >= 158) return true;
    const later = ofUserBank(op, c);
    return later || c.steps.some((s) => [s.read, s.write].some((x) => x && (x.at % x.size !== 0 || own(x.at)
      || c.steps.some((y) => y.fetch !== null && y.fetch < x.at + x.size && y.fetch + 2 > x.at))));
  }

  // Runs one case; returns null when it passes, or the first difference.
  run(unit: string, c: Case): string | null {
    const s = this.slots;
    const { initial, final } = c;
    const cells: Cell[] = [];
    // The pages that instructions are read from are pages of memory, and of the others all but the main memory are devices.
    const pages = [...new Set(c.steps.flatMap((x) => (x.fetch === null ? [] : [(x.fetch >>> 20) & 0x1ff])))];
    const main = (a: number): number | null => {
      if (((a >>> 26) & 7) === 3 && a >>> 29 !== 7) return a & 0xffffff;
      if (upper(a) === 0x38) return CHIP + 0x2000 + (a & 0x3f);
      if (upper(a) === 0x1f) return CHIP + (((a >>> 13) & 1) << 12) + (a & 0xfff);
      const k = pages.indexOf((a >>> 20) & 0x1ff);
      return k >= 0 && a >>> 29 !== 7 ? ((CODE + k) << 20) + (a & 0xfffff) : null;
    };
    pages.forEach((index, k) => cells.push({ mem: 'cpu.pages', index, value: BigInt(0x40 | (CODE + k)) }));
    const put = (at: number, value: bigint, size: number): void => {
      for (let k = 0; k < size; k++) cells.push({ mem: 'cpu.ram', index: at + k, value: (value >> BigInt(8 * k)) & 0xffn });
    };
    for (const x of c.steps) if (x.fetch !== null) put(main(x.fetch)!, BigInt(x.code), 2);
    const reads = c.steps.flatMap((x) => (x.read ? [x.read] : []));
    const writes = c.steps.flatMap((x) => (x.write ? [x.write] : []));
    for (const x of reads) { const at = main(x.at); if (at !== null) put(at, x.value, x.size); }
    const expectCells: Cell[] = [];
    for (const x of writes) {
      const at = main(x.at);
      if (at !== null) for (let k = 0; k < x.size; k++) expectCells.push({ mem: 'cpu.ram', index: at + k, value: (x.value >> BigInt(8 * k)) & 0xffn });
    }
    const asked = [...reads.filter((x) => main(x.at) === null).map((x) => ({ ...x, rw: false })), ...writes.filter((x) => main(x.at) === null).map((x) => ({ ...x, rw: true }))];
    const waits = asked.filter((x) => !x.rw).length;
    const registers = (w: Uint32Array): Cell[] => [
      ...Array.from({ length: 16 }, (_, index) => ({ mem: 'cpu.r', index, value: BigInt(w[index]) })),
      ...Array.from({ length: 8 }, (_, index) => ({ mem: 'cpu.other', index, value: BigInt(w[16 + index]) })),
    ];
    // FP1 is the bank that is in use.
    const floats = (w: Uint32Array, index: number): number => w[24 + (index ^ (((~w[FPSCR] >>> 21) & 1) << 4))];
    let seen = 0;
    const diffs = this.runner.run({
      name: String(c.index),
      regs: [...REGISTERS.map(([n, k]): [string, bigint] => [`cpu.${n}`, BigInt(initial[k])]), ...srBits(initial[SR]), ...fpscrBits(initial[FPSCR]), ['cpu.irl_was', 0n], ['cpu.count_at', 2n ** 64n - 1n]],
      cells: [...cells, ...registers(initial), ...Array.from({ length: 32 }, (_, index) => ({ mem: 'cpu.f', index, value: BigInt(floats(initial, index)) }))],
      ticks: 4 + waits,
      signals: (m) => {
        const on = (slot: number): number => m.signalNumber(slot);
        if (on(s.request) === 0) return null;
        const addr = on(s.addr);
        const x = asked[seen++];
        if (!x) return `an access at ${hex(addr)} that the corpus does not give`;
        if ((x.at & 0x1fffffff) !== addr || x.rw !== (on(s.rw) === 1) || x.size !== 1 << on(s.size)) return `a ${on(s.rw) ? 'write' : 'read'} of ${1 << on(s.size)} bytes at ${hex(addr)}, expected a ${x.rw ? 'write' : 'read'} of ${x.size} at ${hex(x.at)}`;
        if (x.rw && BigInt.asUintN(8 * x.size, m.signalValue(s.dout)) !== BigInt.asUintN(8 * x.size, x.value)) return `${hex(m.signalValue(s.dout))} written, expected ${hex(x.value)}`;
        if (!x.rw) { m.setSignalValue(s.data, x.value); m.settle(); }
        return null;
      },
      expectRegs: [...REGISTERS.map(([n, k]): [string, bigint] => [`cpu.${n}`, BigInt(final[k])]), ...srBits(final[SR]), ...fpscrBits(final[FPSCR])],
      expectCells: [...registers(final), ...expectCells],
    });
    if (diffs.length > 0) return diffs[0];
    if (seen !== asked.length) return 'an access is missing';
    for (let k = 0; k < 32; k++) {
      const got = Number(this.runner.machine.memValue(this.f, k));
      this.runner.touch('cpu.f', k);
      if (got !== floats(final, k) && !(op1(unit) && near(got, floats(final, k)))) return `floating-point register ${k} is ${hex(got)}, expected ${hex(floats(final, k))}`;
    }
    return null;
  }
}
// Whether an instruction sets SR to user mode and to the second bank at once.
const ofUserBank = (op: number, c: Case): boolean => ((c.final[SR] ^ c.initial[SR]) & 0x60000000) !== 0 && (op & 0xf0ff) !== 0x001b && ((loaded(op, c) >>> 29) & 3) === 1;
const loaded = (op: number, c: Case): number => (op === 0x002b ? c.initial[SSR] : (op & 0xf0ff) === 0x400e ? c.initial[(op >>> 8) & 15] : Number(c.steps.find((s) => s.read)?.read?.value ?? 0n));
const op1 = (unit: string): boolean => unit.startsWith('1111');
function ofSystem(op: number): boolean {
  const low = op & 0xff;
  if (op >>> 12 === 0) return [0x02, 0x22, 0x32, 0x42, 0x3a, 0xfa, 0x1b, 0x2b, 0x38].includes(low) || (low & 0x8f) === 0x82;
  if (op >>> 12 === 4) return [0x32, 0xf2, 0x03, 0x23, 0x33, 0x43, 0xf6, 0x07, 0x27, 0x37, 0x47, 0xfa, 0x0e, 0x2e, 0x3e, 0x4e].includes(low) || [0x83, 0x87, 0x8e].includes(low & 0x8f);
  return false;
}
// Where a jump to an address in a register goes.
function goesTo(op: number, w: Uint32Array): number {
  if (op === 0x000b) return w[PR];
  if (op === 0x002b) return w[SPC];
  const a = w[(op >>> 8) & 15];
  if (op >>> 12 === 4 && [0x0b, 0x2b].includes(op & 0xff)) return a;
  return op >>> 12 === 0 && [0x03, 0x23].includes(op & 0xff) ? a + w[PC] + 6 : 0;
}
