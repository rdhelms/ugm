// Checks of the B6000 and B6100 (machines/b6000) that the evidence check checks/b6000-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/b6000-oracle.cpp), give for the runs of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, digests, runs } from '../checks/b6000-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const B6000: Processor = {
  name: 'b6000',
  files: [
    ['cpu/rw5000/b5000.cpp', '6515f9e30cbd397e5a4495aa0d4e51808864284a8f6d711cc366fb7406a85720'],
    ['cpu/rw5000/b5000.h', '8ed389fb63a858e2edf4aba8916d3f8603bdc58640cf9c6a2fc971a7d324b682'],
    ['cpu/rw5000/b5000op.cpp', 'a2ec7ef06e7f4d3f11cacd63ff6b80db1b2aa4be0c367bd0ea6954c630cfe5c7'],
    ['cpu/rw5000/b6000.cpp', '7726c2c0f42f71d64bbda20bc70069a75e819a9a18b9b46bd2d8bdc0a8a80332'],
    ['cpu/rw5000/b6000.h', '560d15a4d9b954cb2e3eb951b3913d5756867ad1b4f5209a568a52914b28d172'],
    ['cpu/rw5000/b6100.cpp', '98245e270814cd9d3a405be7393b6d503509f1b5c998c006f1b849ef5a1608d1'],
    ['cpu/rw5000/b6100.h', 'd9f4cddaccf3fa18417a50d4ac2d66b4e83808221fa4dd0df242331b0ddaae4f'],
    ['cpu/rw5000/rw5000base.cpp', 'ec387193ee791814ffeb5f7aa767bb6da8a0ac370a45049f5957af1508ad2870'],
    ['cpu/rw5000/rw5000base.h', 'df2fdfedc57caa3bd91c391d0ed71bf54d59f8283b96432998d45e3947840e49'],
  ],
  // In place of MAME's disassembler.
  make: (dir) => writeFileSync(join(dir, 'cpu', 'rw5000', 'rw5000d.h'), ['b5000', 'b6000', 'b6100'].map((chip) => `struct ${chip}_disassembler : util::disasm_interface {};\n`).join('')),
};

partsOnlyTest('MAME\'s B6000 and B6100 give, for each unit of checks/b6000-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await processorOracle(B6000);
  if (!exe) return t.skip('this host has no C++ compiler');
  const file = join(dirname(exe), 'runs', 'corpus');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.concat(runs.map((r) => Uint8Array.from([r.model, ...r.ram, ...r.steps.flat()]))));
  assert.deepEqual(digests(new Uint8Array(execFileSync(exe, [file], { maxBuffer: 1 << 28 }))), MAME_SAW);
});
