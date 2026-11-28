// Checks the Z80 description (machines/z80) against the SingleStepTests Z80 corpus
// (https://github.com/SingleStepTests/z80, MIT licence), fetched at test time into .cache/ and never committed.
//
// Each corpus file holds 1000 cases of one opcode. A case gives the registers and memory before one instruction,
// the bus after each T-state, the I/O transfers, and the registers and memory after the instruction. The check
// compares all of them: the address and data buses (where the corpus gives a value), the four control signals,
// every register the corpus names, every memory cell, and every port written.
//
// By default the check runs the first SAMPLE cases of every file. With UGM_Z80_CORPUS=full (npm run test:z80-full)
// it runs every case of every file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Machine } from '../src/index.ts';
import { design } from './load.ts';
import { CaseRunner, type Case, type Cell } from './singlestep.ts';
import { cached, cachedPrefix, leadingElements, mapLimit } from './corpus.ts';
import { readFileSync } from 'node:fs';

const COMMIT = 'ebe1875d48f374bcfd4b505d8eb8ee751568b5f7';
const SAMPLE = 25; // cases per file in the default check
const SAMPLE_BYTES = 40_000; // enough for the first SAMPLE cases of every file
const full = process.env.UGM_Z80_CORPUS === 'full';

const hex2 = (n: number): string => n.toString(16).padStart(2, '0');
const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_, k) => from + k);
const notPrefix = (n: number): boolean => n !== 0xcb && n !== 0xdd && n !== 0xed && n !== 0xfd;

// The corpus files, by group. The corpus has no file for a prefix alone, nor for the ED opcodes that do nothing.
const GROUPS: { name: string; files: string[] }[] = [
  { name: 'unprefixed', files: range(0, 256).filter(notPrefix).map(hex2) },
  { name: 'CB', files: range(0, 256).map((n) => `cb ${hex2(n)}`) },
  { name: 'DD', files: range(0, 256).filter(notPrefix).map((n) => `dd ${hex2(n)}`) },
  { name: 'FD', files: range(0, 256).filter(notPrefix).map((n) => `fd ${hex2(n)}`) },
  {
    name: 'ED',
    files: [...range(0x40, 0x80), ...[0xa0, 0xa8, 0xb0, 0xb8].flatMap((n) => range(n, n + 4))].map((n) => `ed ${hex2(n)}`),
  },
  { name: 'DD CB', files: range(0, 256).map((n) => `dd cb __ ${hex2(n)}`) },
  { name: 'FD CB', files: range(0, 256).map((n) => `fd cb __ ${hex2(n)}`) },
];

type State = Record<string, number> & { ram: [number, number][] };
type CorpusCase = {
  name: string;
  initial: State;
  final: State;
  cycles: [number | null, number | null, string][];
  ports?: [number, number, 'r' | 'w'][];
};

// The corpus' registers, as registers of the description.
function registers(s: State): [string, bigint][] {
  const pair = (hi: string, lo: string): bigint => BigInt((s[hi] << 8) | s[lo]);
  const regs: [string, number | bigint][] = [
    ['pc', s.pc], ['sp', s.sp], ['a', s.a], ['f', s.f],
    ['bc', pair('b', 'c')], ['de', pair('d', 'e')], ['hl', pair('h', 'l')],
    ['af_alt', s.af_], ['bc_alt', s.bc_], ['de_alt', s.de_], ['hl_alt', s.hl_],
    ['ix', s.ix], ['iy', s.iy], ['i', s.i], ['r', s.r], ['wz', s.wz],
    ['iff1', s.iff1], ['iff2', s.iff2], ['im', s.im],
    ['q', s.q], ['after_ei', s.ei], ['after_ld_a_ir', s.p],
  ];
  return regs.map(([k, v]) => [`cpu.${k}`, BigInt(v)]);
}

const ramCells = (s: State): Cell[] => s.ram.map(([index, v]) => ({ mem: 'ram', index, value: BigInt(v) }));

function pins(m: Machine) {
  const at = (p: string): number => m.signalSlot(p);
  return { addr: at('cpu.addr'), data: at('cpu.data'), rd: at('cpu.rd'), wr: at('cpu.wr'), mreq: at('cpu.mreq'), iorq: at('cpu.iorq') };
}

function toCase(c: CorpusCase, bench: CaseRunner, p: ReturnType<typeof pins>): Case {
  const ports = c.ports ?? [];
  const sigs = bench.machine.sigs;
  return {
    name: c.name,
    regs: registers(c.initial),
    cells: [
      ...ramCells(c.initial),
      ...ports.filter((x) => x[2] === 'r').map(([index, v]) => ({ mem: 'ports', index, value: BigInt(v) })),
    ],
    ticks: c.cycles.length,
    // The corpus lists the bus after each T-state.
    signals: (_m, t) => {
      if (t === 0) return null;
      const [addr, data, flags] = c.cycles[t - 1];
      const got = {
        addr: Number(sigs[p.addr]),
        data: Number(sigs[p.data]),
        flags: `${sigs[p.rd] ? 'r' : '-'}${sigs[p.wr] ? 'w' : '-'}${sigs[p.mreq] ? 'm' : '-'}${sigs[p.iorq] ? 'i' : '-'}`,
      };
      if (got.flags[1] === 'w') bench.touch(got.flags[2] === 'm' ? 'ram' : 'ports', got.addr);
      if ((addr !== null && got.addr !== addr) || (data !== null && got.data !== data) || got.flags !== flags) {
        const show = (a: number | null, d: number | null, f: string): string =>
          `${a === null ? '----' : a.toString(16).padStart(4, '0')} ${d === null ? '--' : hex2(d)} ${f}`;
        return `bus is ${show(got.addr, got.data, got.flags)}, expected ${show(addr, data, flags)}`;
      }
      return null;
    },
    expectRegs: registers(c.final),
    expectCells: [
      ...ramCells(c.final),
      ...ports.filter((x) => x[2] === 'w').map(([index, v]) => ({ mem: 'ports', index, value: BigInt(v) })),
    ],
  };
}

async function load(file: string): Promise<CorpusCase[]> {
  const url = `https://raw.githubusercontent.com/SingleStepTests/z80/${COMMIT}/v1/${encodeURIComponent(`${file}.json`)}`;
  const cachePath = `singlesteptests/z80/${COMMIT}/v1/${file}.json`;
  if (full) {
    const cases = JSON.parse(readFileSync(await cached(url, cachePath), 'utf8')) as CorpusCase[];
    assert.equal(cases.length, 1000, `${file}: expected 1000 cases`);
    return cases;
  }
  const cases = leadingElements((await cachedPrefix(url, cachePath, SAMPLE_BYTES)).text) as CorpusCase[];
  assert.ok(cases.length >= SAMPLE, `${file}: the first ${SAMPLE_BYTES} bytes hold only ${cases.length} cases`);
  return cases.slice(0, SAMPLE);
}

const bench = new CaseRunner(design('z80_bench', 'machines/z80'));
const p = pins(bench.machine);

// Runs every case of one file and returns the number that pass and the first failure.
function runFile(file: string, cases: CorpusCase[]): { ok: number; total: number; first: string | null } {
  let ok = 0;
  let first: string | null = null;
  for (const c of cases) {
    const diffs = bench.run(toCase(c, bench, p));
    if (diffs.length === 0) ok++;
    else first ??= `${c.name}: ${diffs.slice(0, 4).join('; ')}`;
  }
  return { ok, total: cases.length, first };
}

for (const group of GROUPS) {
  test(`Z80 SingleStepTests, ${group.name} opcodes (${full ? 'every case' : `first ${SAMPLE} cases of each`})`, async (t) => {
    // Files are fetched a few at a time and released once run, so the whole corpus is never in memory at once.
    const results = await mapLimit(group.files, 8, async (file) => runFile(file, await load(file)));
    const failures = results.flatMap((r, k) => (r.ok < r.total ? [`${group.files[k]}: ${r.ok}/${r.total} pass; first failure ${r.first}`] : []));
    const passed = results.reduce((s, r) => s + r.ok, 0);
    const total = results.reduce((s, r) => s + r.total, 0);
    t.diagnostic(`${group.files.length} opcodes, ${group.files.length - failures.length} pass every case; ${passed}/${total} cases pass`);
    for (const f of failures) t.diagnostic(f);
    assert.equal(failures.length, 0, `${failures.length} of ${group.files.length} opcodes fail`);
  });
}
