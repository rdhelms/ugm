// Reruns the SingleStepTests ARM7TDMI corpus, as checks/arm7tdmi-singlesteptests.ts reads it, against machines/arm946e-s with
// V5 = 0, which runs whole instructions, on the compiled tier. Compared are the reads and writes of data that each
// instruction makes, in their order, with their sizes, addresses and written data, and at its end every register of
// every mode and both status registers. When a cycle happens is not compared: this description has no bus cycles. A
// case whose instruction reads or writes the word that it is in itself is left out, since the corpus gives that word two
// values. A case whose final CPSR has a bit set that the ARM7TDMI's CPSR does not hold (bits 27 to 8) fails. The unit of
// the result is the corpus file: it passes when all of its cases pass.

import { elaborate } from '../src/elaborate.ts';
import type { Executor } from '../src/executor.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { cases, CPSR, FIQ, PC, SPSR, UNITS, url, type Case, type State } from './arm7tdmi-singlesteptests.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const FILES = [
  'machines/arm946e-s/arm946e-s.ugm', 'machines/arm946e-s/bench.ugm', 'machines/arm7tdmi/thumb.ugm', 'machines/arm7tdmi/multiplier.ugm',
];
const corpusRun = runOnce(runCorpus);

// With `only`, the units it names (unitsOfRun); `limit` runs only each unit's first cases, for development.
export async function runCorpus(env: CheckEnv, only?: readonly string[], limit = Infinity): Promise<ItemResult[]> {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const bench = new Bench(elaborate(sources, 'arm946e_s_bench(V5 = 0)'));
  const items: ItemResult[] = [];
  for (const unit of unitsOfRun(UNITS, only)) {
    const item: ItemResult = { id: unit, passed: 0, total: 0, failures: [] };
    for (const c of cases(await env.fetch(url(unit)))) {
      if (c.index >= limit) break;
      if (ownWord(c)) continue;
      item.total++;
      const f = bench.run(c);
      if (f === null) item.passed++;
      else if (item.failures.length < 3) item.failures.push(`case ${c.index}: ${f}`);
    }
    items.push(item);
  }
  return items;
}

export const arm946esSingleStep: Check = {
  id: 'arm946e-s-singlesteptests',
  machine: 'arm946e-s',
  async run(env, units) {
    return { check: this.id, unit: 'form of instruction', items: await corpusRun(env, units) };
  },
};

// Whether an instruction reads or writes the word that it is in itself, for which the corpus gives other data.
const ownWord = (c: Case): boolean => c.transfers.some((x) => x.kind !== 0 && ((x.addr ^ at(c.initial)) & ~3) === 0);
const isThumb = (s: State): boolean => (s[CPSR] & 0x20) !== 0;
// The address of the instruction about to run, which is two before R15.
const at = (s: State): number => (s[PC] - (isThumb(s) ? 4 : 8)) >>> 0;

function registers(s: State): [string, bigint][] {
  const bit = (k: number): bigint => BigInt((s[CPSR] >>> k) & 1);
  return [
    ['cpu.pc', BigInt(at(s))], ['cpu.n', bit(31)], ['cpu.z', bit(30)], ['cpu.c', bit(29)], ['cpu.v', bit(28)],
    ['cpu.i', bit(7)], ['cpu.f', bit(6)], ['cpu.thumb', bit(5)], ['cpu.mode', BigInt(s[CPSR] & 31)],
  ];
}

// R0 to R14 of the mode that a state is in, and, for `others`, those of the modes that it is not in.
const BANKS = new Map([[0x11, 15], [0x13, 22], [0x17, 24], [0x12, 26], [0x1b, 28]]); // the first register of a mode's own
function cells(s: State): Cell[] {
  const all = [...s.slice(0, 15), ...s.slice(FIQ, FIQ + 15)];
  const mode = s[CPSR] & 31;
  const own = BANKS.get(mode);
  const from = own === undefined ? 15 : mode === 0x11 ? 8 : 13;
  const place = (k: number): number => (k >= from ? own! + k - from : k);
  const current = new Set(Array.from({ length: 7 }, (_, k) => place(8 + k)));
  return [
    ...Array.from({ length: 15 }, (_, k): Cell => ({ mem: 'cpu.r', index: k, value: BigInt(all[place(k)]) })),
    ...Array.from({ length: 22 }, (_, k) => 8 + k).filter((k) => !current.has(k) && (k >= 13 || mode === 0x11)).map((k): Cell => ({ mem: 'cpu.others', index: k, value: BigInt(all[k]) })),
    ...Array.from({ length: 5 }, (_, k): Cell => ({ mem: 'cpu.spsr', index: k, value: BigInt(s[SPSR + k]) })),
  ];
}

const RESERVED = 0x0fffff00; // the bits of a status register that the ARM7TDMI does not hold

class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly slots: Record<'data' | 'request' | 'addr' | 'dout' | 'rw' | 'size', number>;

  constructor(design: ReturnType<typeof elaborate>) {
    this.runner = new CaseRunner<Executor>(design, compiled);
    const m = this.runner.machine;
    const cpu = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.slots = { data: m.signalSlot('data'), request: cpu('request'), addr: cpu('addr'), dout: cpu('dout'), rw: cpu('rw'), size: cpu('size') };
  }

  // Runs one case; returns null when it passes, or the first difference.
  run(c: Case): string | null {
    const m = this.runner.machine;
    const s = this.slots;
    const show = (kind: number, size: number, addr: number, data: number): string => `${kind === 2 ? 'write' : 'read'} of ${size} at 0x${addr.toString(16)}, data 0x${data.toString(16)}`;
    const thumb = isThumb(c.initial);
    const from = at(c.initial);
    const opcode = BigInt(c.initial[37]);
    // The 16 KiB around the instruction are in the bench's memory, with the data that the instruction reads there; the
    // rest is asked for.
    const pageOf = (a: number): number => (a >>> 28 !== 0 ? 16384 : 0) | ((a >>> 14) & 16383);
    const moved = c.transfers.filter((x) => x.kind !== 0);
    const near = moved.filter((x) => pageOf(x.addr) === pageOf(from));
    const want = moved.filter((x) => pageOf(x.addr) !== pageOf(from));
    const nearCells = (kind: number): Cell[] => [...new Map(near.filter((x) => x.kind === kind).map((x): [number, Cell] => {
      const index = (x.addr >>> 2) & 4095;
      const lanes = x.size === 4 ? 0xffffffff : x.size === 2 ? 0xffff << (x.addr & 2) * 8 : 0xff << (x.addr & 3) * 8;
      const v = x.size === 4 ? x.data : x.size === 2 ? (x.data & 0xffff) * 0x10001 : (x.data & 0xff) * 0x1010101;
      const read = kind === 1 ? 0 : near.find((y) => y.kind === 1 && ((x.addr ^ y.addr) & ~3) === 0)?.data ?? 0;
      return [index, { mem: 'cpu.ram', index, value: BigInt((v & lanes | read & ~lanes) >>> 0) }];
    })).values()];
    const entry = { mem: 'cpu.page', index: pageOf(from), value: 0x600n };
    const home = { mem: 'cpu.ram', index: (from >>> 2) & 4095, value: thumb && (from & 2) !== 0 ? opcode << 16n : opcode };
    let done = 0;
    const diffs = this.runner.run({
      name: String(c.index),
      regs: registers(c.initial),
      cells: [entry, ...nearCells(1), home, ...cells(c.initial)],
      ticks: 32,
      until: (_m, t) => t > 0 && m.signalNumber(s.request) === 0,
      signals: (_m, t) => {
        if (m.signalNumber(s.request) === 0) return t === 0 || done === want.length ? null : `the instruction ends before its transfer ${done + 1}`;
        const x = want[done++];
        const kind = m.signalNumber(s.rw) === 1 ? 2 : 1;
        const size = 1 << m.signalNumber(s.size);
        const addr = m.signalNumber(s.addr);
        const spread = (v: number): number => (size === 4 ? v : size === 2 ? ((v & 0xffff) * 0x10001) >>> 0 : ((v & 0xff) * 0x1010101) >>> 0);
        const data = kind === 2 ? m.signalNumber(s.dout) : x?.data ?? 0;
        if (x === undefined) return `one more transfer than the corpus gives: ${show(kind, size, addr, data)}`;
        if (kind !== x.kind || size !== x.size || ((addr ^ x.addr) & -size) !== 0 || (kind === 2 && data !== spread(x.data))) {
          return `transfer ${done}: expected ${show(x.kind, x.size, x.addr, spread(x.data))}, got ${show(kind, size, addr, data)}`;
        }
        if (kind === 1) {
          m.setSignalValue(s.data, BigInt(spread(x.data)));
          m.settle();
        }
        return null;
      },
      expectRegs: registers(c.final),
      expectCells: [...cells(c.final), ...nearCells(2)],
    });
    if (diffs.length > 0) return diffs[0];
    const absent = c.final[CPSR] & RESERVED;
    return absent === 0 ? null : `CPSR has no bits 27 to 8, expected 0x${absent.toString(16)} there`;
  }
}
