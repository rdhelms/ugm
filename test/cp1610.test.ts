// Checks of the CP1610 (machines/cp1610) that the evidence check checks/cp1610-mame.ts rests on and does not itself
// make: MAME's CP1610, built at test time (test/mame-processor.ts, test/cp1610-oracle.cpp), gives for the cases of each
// unit exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, RESULT, UNITS, caseBytes, cases, digest, memory } from '../checks/cp1610-mame.ts';
import { processorOracle, type Processor } from './mame-processor.ts';

const CP1610: Processor = {
  name: 'cp1610',
  files: [
    ['cpu/cp1610/cp1610.h', 'a5dff2f4ef53064592d9fd2b0a7631f67e8ef445697a576756aaad15a3c0379e'],
    ['cpu/cp1610/cp1610.cpp', '376d077ca3374850c92523b2ad16a410e011a1a42e440c6850f6ee9fae44bdac'],
  ],
  make: (dir) => writeFileSync(join(dir, 'cpu', 'cp1610', '1610dasm.h'), 'struct cp1610_disassembler : util::disasm_interface {};\n'),
};

// What MAME gives for each unit's cases, one case after another.
export function mameGives(exe: string): Uint8Array[] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = UNITS.map(cases);
  writeFileSync(file, Buffer.concat([new Uint8Array(memory().buffer), Uint8Array.from(all.flat().flatMap(caseBytes))]));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 26 });
  let at = 0;
  return all.map((list) => new Uint8Array(got.subarray(at, at += RESULT * list.length)));
}

export const oracle = (): Promise<string | null> => processorOracle(CP1610);

partsOnlyTest('MAME\'s CP1610 gives, for each unit of checks/cp1610-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
