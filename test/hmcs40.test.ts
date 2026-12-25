// Checks of the HMCS43, HMCS44A and HMCS45A (machines/hmcs40) that the evidence check checks/hmcs40-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/hmcs40-oracle.cpp), give for the runs of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, digests, runs } from '../checks/hmcs40-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const HMCS40: Processor = {
  name: 'hmcs40',
  files: [
    ['cpu/hmcs40/hmcs40.cpp', '1e0e6518d9e4640caf103b60bce108db1ccb118050cc43d9a63edf6e678d6288'],
    ['cpu/hmcs40/hmcs40.h', '488a82dbe215950c479efff03e1e44e1c090bd04794f398ace51e5d2b862eefa'],
    ['cpu/hmcs40/hmcs40op.cpp', '3d2425b44b0d28b52a873c0bb530a3a5d2c1367fd84b6deacfaa4e28620c1f17'],
  ],
  // In place of MAME's disassembler.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'hmcs40', 'hmcs40d.h'), 'struct hmcs40_disassembler : util::disasm_interface {};\n'),
};

partsOnlyTest('MAME\'s HD38750, HD38800 and HD38820 give, for each unit of checks/hmcs40-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(HMCS40);
  if (!exe) return t.skip('this host has no C++ compiler');
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(runs.map((r) => Uint8Array.from([r.model, ...r.ram,
    ...r.steps.flatMap(([opcode, pattern, pins, d, interrupts]) => [opcode & 255, opcode >> 8, pattern & 255, pattern >> 8, pins & 255, (pins >>> 8) & 255, (pins >>> 16) & 255, pins >>> 24, d & 255, d >> 8, interrupts])]))));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 28 }))), MAME_SAW);
});
