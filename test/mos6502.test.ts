// Evidence for machines/mos6502: every case of the SingleStepTests 65x02 corpus for the NMOS 6502, compared on
// final registers and RAM and on the address, data and direction of every bus cycle. The pass count of each
// opcode is reported in the test output. Every opcode, documented or not, must pass every case. The corpus is downloaded on first use into .cache (MIT licence,
// https://github.com/SingleStepTests/65x02); it is never committed.

import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { Bench, loadCases, type Case } from './singlestep-6502.ts';

// The 151 opcodes of the documented instruction set.
const DOCUMENTED = new Set(
  (
    '00 01 05 06 08 09 0a 0d 0e 10 11 15 16 18 19 1d 1e 20 21 24 25 26 28 29 2a 2c 2d 2e 30 31 35 36 38 39 3d 3e ' +
    '40 41 45 46 48 49 4a 4c 4d 4e 50 51 55 56 58 59 5d 5e 60 61 65 66 68 69 6a 6c 6d 6e 70 71 75 76 78 79 7d 7e ' +
    '81 84 85 86 88 8a 8c 8d 8e 90 91 94 95 96 98 99 9a 9d a0 a1 a2 a4 a5 a6 a8 a9 aa ac ad ae b0 b1 b4 b5 b6 b8 ' +
    'b9 ba bc bd be c0 c1 c4 c5 c6 c8 c9 ca cc cd ce d0 d1 d5 d6 d8 d9 dd de e0 e1 e4 e5 e6 e8 e9 ea ec ed ee f0 ' +
    'f1 f5 f6 f8 f9 fd fe'
  ).split(' ').map((h) => parseInt(h, 16)),
);

// The opcodes that stop the processor.
const JAM = new Set([0x02, 0x12, 0x22, 0x32, 0x42, 0x52, 0x62, 0x72, 0x92, 0xb2, 0xd2, 0xf2]);

const hex = (op: number) => op.toString(16).padStart(2, '0');
const corpus = new Map<number, Case[]>();
const results: { op: number; passed: number; total: number }[] = [];

before(async () => {
  assert.equal(DOCUMENTED.size, 151);
  const queue = Array.from({ length: 256 }, (_, op) => op);
  const worker = async (): Promise<void> => {
    for (let op = queue.shift(); op !== undefined; op = queue.shift()) corpus.set(op, await loadCases(op));
  };
  await Promise.all(Array.from({ length: 8 }, worker));
});

const bench = new Bench();

for (let op = 0; op < 256; op++) {
  const documented = DOCUMENTED.has(op);
  const name = `6502 opcode ${hex(op)} (${documented ? 'documented' : 'undocumented'})`;
  test(name, (t) => {
    const cases = corpus.get(op)!;
    let passed = 0;
    const failures: string[] = [];
    for (const c of cases) {
      const f = bench.run(c, JAM.has(op));
      if (f === null) passed++;
      else if (failures.length < 3) failures.push(f);
    }
    results.push({ op, passed, total: cases.length });
    t.diagnostic(`${passed}/${cases.length} cases pass`);
    assert.deepEqual(failures, [], `${passed}/${cases.length} cases pass`);
  });
}

test('6502 corpus summary', (t) => {
  const line = (set: typeof results) => {
    const passed = set.reduce((n, r) => n + r.passed, 0);
    const total = set.reduce((n, r) => n + r.total, 0);
    const complete = set.filter((r) => r.passed === r.total).length;
    return `${complete}/${set.length} opcodes pass every case; ${passed}/${total} cases pass`;
  };
  t.diagnostic(`documented:   ${line(results.filter((r) => DOCUMENTED.has(r.op)))}`);
  t.diagnostic(`undocumented: ${line(results.filter((r) => !DOCUMENTED.has(r.op)))}`);
  for (let row = 0; row < 16; row++) {
    const cells = results.filter((r) => r.op >> 4 === row).map((r) => `${hex(r.op)}:${String(r.passed).padStart(5)}`);
    t.diagnostic(cells.join(' '));
  }
  assert.equal(results.length, 256);
});
