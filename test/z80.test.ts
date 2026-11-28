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
import { Bench, type Case, type Cell } from './singlestep.ts';
import { fetchCached, leadingElements, mapLimit } from './corpus.ts';

const CORPUS = 'https://raw.githubusercontent.com/SingleStepTests/z80/ebe1875d48f374bcfd4b505d8eb8ee751568b5f7/v1/';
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

function toCase(c: CorpusCase, bench: Bench, p: ReturnType<typeof pins>): Case {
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
    each: (_m, t) => {
      const [addr, data, flags] = c.cycles[t];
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
  const url = CORPUS + encodeURIComponent(`${file}.json`);
  const { text, complete } = await fetchCached(url, full ? null : SAMPLE_BYTES);
  const cases = leadingElements(text) as CorpusCase[];
  if (full) {
    assert.ok(complete && cases.length === 1000, `${file}: expected 1000 cases, found ${cases.length}`);
    return cases;
  }
  assert.ok(cases.length >= SAMPLE, `${file}: the first ${SAMPLE_BYTES} bytes hold only ${cases.length} cases`);
  return cases.slice(0, SAMPLE);
}

const corpus = new Map<string, CorpusCase[]>();
const files = GROUPS.flatMap((g) => g.files);
const loaded = mapLimit(files, 16, async (f) => { corpus.set(f, await load(f)); });

const bench = new Bench(design('z80_bench', 'machines/z80'));
const p = pins(bench.machine);

for (const group of GROUPS) {
  test(`Z80 SingleStepTests, ${group.name} opcodes (${full ? 'every case' : `first ${SAMPLE} cases of each`})`, async (t) => {
    await loaded;
    let passed = 0;
    let total = 0;
    const failures: string[] = [];
    for (const file of group.files) {
      const cases = corpus.get(file)!;
      let ok = 0;
      let first: string | null = null;
      for (const c of cases) {
        const diffs = bench.run(toCase(c, bench, p));
        if (diffs.length === 0) ok++;
        else first ??= `${c.name}: ${diffs.slice(0, 4).join('; ')}`;
      }
      passed += ok;
      total += cases.length;
      if (ok < cases.length) failures.push(`${file}: ${ok}/${cases.length} pass; first failure ${first}`);
    }
    t.diagnostic(`${group.files.length} opcodes, ${group.files.length - failures.length} pass every case; ${passed}/${total} cases pass`);
    for (const f of failures) t.diagnostic(f);
    assert.equal(failures.length, 0, `${failures.length} of ${group.files.length} opcodes fail`);
  });
}
