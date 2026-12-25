// Checks of the SM85CPU (machines/sm8521) that the evidence check checks/sm8500-mame.ts rests on and does not itself
// make: MAME's SM8500, built at test time (test/mame-processor.ts, test/sm8500-oracle.cpp), gives for the cases of each
// unit exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, SIZE, UNITS, caseBytes, cases, digest, images } from '../checks/sm8500-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const SM8500: Processor = {
  name: 'sm8500',
  files: [
    ['cpu/sm8500/sm8500.h', '26046087682a8f1acef30c264ad90652c113cf010d51a08c8d89b9c9b2d6b254'],
    ['cpu/sm8500/sm8500.cpp', '2ea294b9963d6681e68b3ba5fbcfbf98cd6a1da251a95823c29a03712b366d46'],
    ['cpu/sm8500/sm85ops.h', 'ed1a2e65484db2ae1a88d3bb6e53dee06b8c988bc13285bb7ca352f6ad4aeaa4'],
  ],
  make: (dir) => writeFileSync(join(dir, 'cpu', 'sm8500', 'sm8500d.h'), 'struct sm8500_disassembler : util::disasm_interface {};\n'),
};

// What MAME gives for each unit's cases, one case after another.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([...images(), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 26 });
  return all.map((list, k) => new Uint8Array(got.subarray(k * list.length * SIZE, (k + 1) * list.length * SIZE)));
}

export const oracle = (): Promise<string | null> => processorOracle(SM8500);

partsOnlyTest('MAME\'s SM8500 gives, for each unit of checks/sm8500-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
