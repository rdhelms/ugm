// Checks of the 8048 (machines/i8048) that the evidence check checks/i8048-mame.ts rests on and does not itself make:
// MAME's MCS-48, built at test time (test/mame-processor.ts, test/i8048-oracle.cpp), gives for the cases of each unit
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, UNITS, caseBytes, cases, digest, images, size } from '../checks/i8048-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const MCS48: Processor = {
  name: 'i8048',
  files: [
    ['cpu/mcs48/mcs48.h', '41ebe0904151af02906cf7e113a0613e2acea726728441045054aacd8eee54b4'],
    ['cpu/mcs48/mcs48.cpp', '57bae66e5bfc84fd40a9ebdc822d091ce51cf307933b7dcab35287e0dd8774cb'],
  ],
  make: (dir) => writeFileSync(join(dir, 'cpu', 'mcs48', 'mcs48dsm.h'),
    'struct mcs48_disassembler : util::disasm_interface { mcs48_disassembler(bool, bool) {} };\n'),
};

// What MAME gives for each unit's cases, one case after another.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([...images(), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 26 });
  let at = 0;
  return all.map((list) => new Uint8Array(got.subarray(at, at += list.reduce((n, c) => n + size(c), 0))));
}

export const oracle = (): Promise<string | null> => processorOracle(MCS48);

partsOnlyTest('MAME\'s MCS-48 gives, for each unit of checks/i8048-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
