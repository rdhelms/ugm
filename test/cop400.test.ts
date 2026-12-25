// Checks of the COP400 (machines/cop400) that the evidence check checks/cop400-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/cop400-oracle.cpp), give for the runs of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, digests, runs } from '../checks/cop400-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const COP400: Processor = {
  name: 'cop400',
  files: [
    ['cpu/cop400/cop400.cpp', '13ace70e1d1b53217e7b780dbdd27858f80b8706dc7cd2c9d30468f4867378df'],
    ['cpu/cop400/cop400.h', 'cfa4cffba0c06622926c858e133bdd45672d45c1e4a54c2328545369e511f5ce'],
    ['cpu/cop400/cop400op.hxx', '8a3b8b1d6bc864a43290259eb59ac54c63018dae72899bc3c648950f3cd2e5ee'],
  ],
  // In place of MAME's disassemblers.
  make: (dir) => { for (const chip of ['410', '420', '424', '444']) writeFileSync(join(dir, 'cpu', 'cop400', `cop${chip}ds.h`), `struct cop${chip}_disassembler : util::disasm_interface {};\n`); },
};

partsOnlyTest('MAME\'s COP410, COP420 and COP444L give, for each unit of checks/cop400-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(COP400);
  if (!exe) return t.skip('this host has no C++ compiler');
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(runs.map((r) => Uint8Array.from([r.model, ...r.ram, ...r.steps.flat()]))));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 28 }))), MAME_SAW);
});
