// Reruns the SingleStepTests V20 corpus (https://github.com/SingleStepTests/v20, MIT licence), recorded from an NEC
// V20 of 1984, against machines/v30 (root v20_bench) on the WebAssembly tier. The V20 and the V30 are the same processor
// but for the width of the bus and the length of the queue. Each corpus file holds the cases of one opcode, or of one
// operation (the reg field of the ModR/M byte) of a group opcode; half of them begin with the queue full.
//
// - v20-singlesteptests compares every register and every memory byte after the instruction, and the order, kind and
//   address of every transfer of data. Left out are the flags that the publisher's metadata marks undefined for the
//   opcode, also where a division pushes them. An operation passes when all of its cases pass.
// - v20-singlesteptests-clocks compares the clocks from the reading of the instruction's first byte to that of the next
//   instruction's, in the cases that begin with the queue full. An operation passes when they are the same in all.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import { gunzip } from './i8088-singlestep.ts';
import { CaseRunner, runOnce, unitsOfRun, type Cell } from './singlestep.ts';

export const CORPUS_REVISION = 'ac81c1125c0450da88b5bb420f015584afee58c9';
const FILES = ['machines/v30mz/v30mz.ugm', 'machines/v30/v30.ugm'];
const BASE = `https://raw.githubusercontent.com/SingleStepTests/v20/${CORPUS_REVISION}/v1_native`;
const MAX_TICKS = 20000;
const QUEUE = 4;

type Entry = { status: string; 'flags-mask'?: number };
type Metadata = { opcodes: Record<string, Entry & { reg?: Record<string, Entry> }> };

// The opcodes that the corpus has no file for: 0F (a prefix of others), WAIT, HLT and BRKEM. A group whose only defined
// operation is the first is one file named for the opcode; POP to memory, 8F, has none.
const NO_FILE = new Set(['8F', '9B', 'F4', '0FFF']);
const TESTED = (e: Entry): boolean => !['prefix', 'extension', 'undefined'].includes(e.status);

type File = { file: string; mask: number };
const corpusFiles = (meta: Metadata): File[] => Object.entries(meta.opcodes).filter(([op]) => !NO_FILE.has(op)).flatMap(([op, e]) => {
  if (!e.reg) return TESTED(e) ? [{ file: op, mask: e['flags-mask'] ?? 0xFFFF }] : [];
  const defined = Object.entries(e.reg).filter(([, x]) => TESTED(x));
  return defined.map(([g, x]) => ({ file: defined.length === 1 && g === '0' ? op : `${op}.${g}`, mask: x['flags-mask'] ?? 0xFFFF }));
});

type Regs = Record<'ax' | 'bx' | 'cx' | 'dx' | 'cs' | 'ss' | 'ds' | 'es' | 'sp' | 'bp' | 'si' | 'di' | 'ip' | 'flags', number>;
type CorpusCase = {
  name: string;
  bytes: number[];
  initial: { regs: Regs; ram: [number, number][]; queue?: number[] };
  final: { regs: Partial<Regs>; ram: [number, number][] };
  cycles: (string | number)[][]; // one for each clock; ADDRESS, STATUS and STATE are the fields read here
};
const ADDRESS = 1;
const STATUS = 7;
const STATE = 8;

const GENERAL: (keyof Regs)[] = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di'];
const SEGMENT: (keyof Regs)[] = ['es', 'cs', 'ss', 'ds'];
const registerCells = (r: Regs): Cell[] => [
  ...GENERAL.map((k, index) => ({ mem: 'cpu.r', index, value: BigInt(r[k]) })),
  ...SEGMENT.map((k, index) => ({ mem: 'cpu.s', index, value: BigInt(r[k]) })),
];
const FLAGS: [string, number][] = [['cf', 0], ['pf', 2], ['af', 4], ['zf', 6], ['sf', 7], ['tf', 8], ['if_', 9], ['df', 10], ['vf', 11]];
const ALWAYS_SET = 0xF002;
const PREFIXES = new Set([0x26, 0x2E, 0x36, 0x3E, 0x64, 0x65, 0xF0, 0xF1, 0xF2, 0xF3]);
const DIVISIONS = new Set(['F6.6', 'F6.7', 'F7.6', 'F7.7']);

type Outcome = { failure: string | null; clocks: number };

class Bench {
  private readonly runner: CaseRunner<Executor>;
  private readonly flags: [number, number][];
  private readonly begun: number;
  private readonly ram: number;
  private readonly signals: Record<'ends' | 'load' | 'store' | 'io' | 'addr', number>;

  constructor(runner: CaseRunner<Executor>) {
    this.runner = runner;
    const m = runner.machine;
    this.flags = FLAGS.map(([name, bit]) => [m.regSlot(`cpu.${name}`), bit]);
    this.begun = m.regSlot('cpu.begun');
    this.ram = m.memSlot('ram');
    const slot = (name: string): number => m.signalSlot(`cpu.${name}`);
    this.signals = { ends: slot('ends'), load: slot('load'), store: slot('store'), io: slot('io'), addr: slot('addr') };
  }

  run(file: string, c: CorpusCase, mask: number): Outcome {
    const before = c.initial.regs;
    const after: Regs = { ...before, ...c.final.regs };
    const queue = c.initial.queue ?? [];
    const { ends, load, store, io, addr } = this.signals;
    const moved: string[] = [];
    const expected = c.cycles.filter((y) => y[STATE] === 'T1' && y[STATUS] !== 'CODE').map((y) => `${y[STATUS]} ${y[ADDRESS]}`);
    // The case ends when the next instruction's first byte leaves the queue: after those of the prefixes and the opcode.
    const last = c.bytes.findIndex((b) => !PREFIXES.has(b)) + 2;
    let begun = 0;
    let read = 0;
    let clocks = 0;
    const defined = (address: number, value: number): bigint => BigInt(value & (mask >> (address & 1 ? 8 : 0)));
    let failures = this.runner.run({
      name: c.name,
      regs: [
        ['cpu.ip', BigInt(before.ip)], ['cpu.fetch_at', BigInt((before.ip + queue.length) & 0xFFFF)],
        ['cpu.count', BigInt(queue.length)], ['cpu.started', 1n],
        ...FLAGS.map(([name, bit]): [string, bigint] => [`cpu.${name}`, BigInt((before.flags >> bit) & 1)]),
      ],
      cells: [
        ...registerCells(before),
        ...c.initial.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) })),
        ...queue.map((v, index) => ({ mem: 'cpu.q', index, value: BigInt(v) })),
      ],
      ticks: MAX_TICKS,
      signals: (m) => {
        if (m.signalValue(ends) === 1n) {
          const at = Number(m.signalValue(addr));
          const writes = m.signalValue(store) === 1n;
          if (writes || m.signalValue(load) === 1n) moved.push(`${m.signalValue(io) === 1n ? 'IO' : 'MEM'}${writes ? 'W' : 'R'} ${at}`);
          if (writes && m.signalValue(io) === 0n) this.runner.touch('ram', at);
        }
        return null;
      },
      until: (m, t) => {
        const now = Number(m.regValue(this.begun));
        if (now !== read) begun++;
        read = now;
        clocks = t - 1;
        return begun === last;
      },
      expectRegs: [['cpu.ip', BigInt((after.ip + 1) & 0xFFFF)]], // it has read that byte
      expectCells: [...registerCells(after), ...c.final.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }))],
    });
    if (failures.length > 0 && DIVISIONS.has(file)) {
      // A division error pushes the flags, the undefined ones too.
      const at = before.ss * 16 + ((before.sp - 2) & 0xFFFF);
      const pushed = c.final.ram.filter(([index]) => index === (at & 0xFFFFF) || index === ((at + 1) & 0xFFFFF));
      const same = pushed.every(([index, v], k) => defined(k, v) === defined(k, Number(this.runner.machine.memValue(this.ram, index))));
      if (same) failures = failures.filter((f) => !pushed.some(([index]) => f.startsWith(`ram[0x${index.toString(16)}]`)));
    }
    const flags = this.flags.reduce((all, [reg, bit]) => all | Number(this.runner.machine.regValue(reg)) << bit, ALWAYS_SET);
    if (((flags ^ after.flags) & mask) !== 0) failures.push(`flags are ${flags.toString(16)}, expected ${after.flags.toString(16)} (compared under mask ${mask.toString(16)})`);
    if (moved.join() !== expected.join()) failures.push(`the transfers are ${moved.slice(0, 8).join(', ')}, expected ${expected.slice(0, 8).join(', ')}`);
    return { failure: failures.length === 0 ? null : `${c.name}: ${failures.slice(0, 4).join('; ')}`, clocks };
  }
}

const metadata = async (env: CheckEnv): Promise<Metadata> => JSON.parse(new TextDecoder().decode(await env.fetch(`${BASE}/metadata.json`))) as Metadata;
const divide = { slices: 4, units: async (env: CheckEnv) => corpusFiles(await metadata(env)).map((f) => f.file) };

type Items = { results: ItemResult[]; clocks: ItemResult[] };

async function runCorpus(env: CheckEnv, only?: readonly string[]): Promise<Items> {
  const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'v20_bench');
  const all = corpusFiles(await metadata(env));
  const chosen = unitsOfRun(all.map((f) => f.file), only);
  const files = all.filter((f) => chosen.includes(f.file));
  const bench = new Bench(new CaseRunner<Executor>(design, wasm));
  const out: Items = { results: [], clocks: [] };
  // Fetch up to four files ahead of the one being run, and parse and run one file at a time.
  const fetching: Promise<Uint8Array>[] = [];
  for (let k = 0; k < files.length; k++) {
    while (fetching.length < Math.min(k + 4, files.length)) fetching.push(env.fetch(`${BASE}/${files[fetching.length].file}.json.gz`));
    const cases = JSON.parse(new TextDecoder().decode(await gunzip(await fetching[k]))) as CorpusCase[];
    delete fetching[k];
    const { file, mask } = files[k];
    const result: ItemResult = { id: file, passed: 0, total: cases.length, failures: [] };
    const clocks: ItemResult = { id: file, passed: 0, total: 0, failures: [] };
    for (const c of cases) {
      const got = bench.run(file, c, mask);
      if (got.failure === null) result.passed++;
      else if (result.failures.length < 3) result.failures.push(got.failure);
      if (c.initial.queue?.length !== QUEUE) continue;
      clocks.total++;
      if (got.clocks === c.cycles.length) clocks.passed++;
      else if (clocks.failures.length < 3) clocks.failures.push(`${c.name}: ${got.clocks} clocks, expected ${c.cycles.length}`);
    }
    out.results.push(result);
    out.clocks.push(clocks);
  }
  return out;
}

const corpusRun = runOnce(runCorpus);
const check = (id: string, items: (all: Items) => ItemResult[]): Check => ({
  id,
  machine: 'v30',
  divide,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: id, unit: 'operation', items: items(await corpusRun(env, units)) };
  },
});
export const v20SingleStep = check('v20-singlesteptests', (all) => all.results);
export const v20SingleStepClocks = check('v20-singlesteptests-clocks', (all) => all.clocks);
