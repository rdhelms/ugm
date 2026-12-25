// Checks of the PIC1650 (machines/pic1650) that the evidence check checks/pic1650-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/pic1650-oracle.cpp), give for the runs of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, digests, runs } from '../checks/pic1650-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const PIC1650: Processor = {
  name: 'pic1650',
  files: [
    ['cpu/pic16c5x/pic16c5x.cpp', '2e78808befd5cf8c9ccff7376418829c5d4b5e2442d145fd251ed97413739f08'],
    ['cpu/pic16c5x/pic16c5x.h', '9afedb40f9dd19be0269c72d911ac32e673b75a34003157eacbd26207aec1402'],
  ],
  // In place of MAME's disassembler.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'pic16c5x', '16c5xdsm.h'), 'struct pic16c5x_disassembler : util::disasm_interface {};\n'),
};

partsOnlyTest('MAME\'s PIC1655 and PIC1650 give, for each unit of checks/pic1650-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(PIC1650);
  if (!exe) return t.skip('this host has no C++ compiler');
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(runs.map((r) => Uint8Array.from([r.model, ...r.ram, ...r.steps.flatMap((s) => [s.instruction & 255, s.instruction >> 8, ...s.pins, s.falls])]))));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 28 }))), MAME_SAW);
});
