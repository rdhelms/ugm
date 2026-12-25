// Checks of the uCOM-43, uPD557L and uCOM-44 (machines/ucom4) that the evidence check checks/ucom4-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/ucom4-oracle.cpp), give for the runs of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, digests, runs } from '../checks/ucom4-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const UCOM4: Processor = {
  name: 'ucom4',
  files: [
    ['cpu/ucom4/ucom4.cpp', 'a5b8450bad2614bb2477095bebcba07437616487c43884f41aae29cf3ff361a5'],
    ['cpu/ucom4/ucom4.h', '95fa6371282d80bc251e2c724bb281d7edbf01a38266a1e03781058b9fcffa4c'],
    ['cpu/ucom4/ucom4op.cpp', 'a7ccd894883795cb675eb2bc7e922a7a285aec7af10fa68dc0818abdb8386ce1'],
  ],
  // In place of MAME's disassembler.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'ucom4', 'ucom4d.h'), 'struct ucom4_disassembler : util::disasm_interface {};\n'),
};

partsOnlyTest('MAME\'s uPD553, uPD557L and uPD552 give, for each unit of checks/ucom4-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(UCOM4);
  if (!exe) return t.skip('this host has no C++ compiler');
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(runs.map((r) => Uint8Array.from([r.model, ...r.ram, ...r.steps.flatMap(([opcode, second, pins, interrupt]) => [opcode, second, pins & 255, pins >> 8, interrupt])]))));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 28 }))), MAME_SAW);
});
