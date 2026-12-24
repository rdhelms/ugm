// Checks of the Intellivision's picture chip (machines/stic) that the evidence check checks/stic-mame.ts rests on and
// does not itself make: MAME's STIC, built at test time (test/mame-processor.ts, test/stic-oracle.cpp), gives for the
// cases of each unit exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, NAMES, RESULT, caseBytes, cases, digest } from '../checks/stic-mame.ts';
import { processorOracle } from './mame-processor.ts';

export const oracle = (): Promise<string | null> => processorOracle({
  name: 'stic',
  under: 'src/mame',
  files: [
    ['mattel/stic.h', 'ea7af985dafc452e50563e31e12a754804e1567d66c9d0deb0f9f0e14dfb994b'],
    ['mattel/stic.cpp', 'dd794aaa1243f77100a2985b477dbede7f655fff30266831851d3843f523de7a'],
  ],
});

// What MAME gives for each case of each unit.
export function mameGives(exe: string): Uint8Array[][] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = NAMES.map(cases);
  writeFileSync(file, Uint8Array.from(all.flat().flatMap(caseBytes)));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 26 });
  let at = 0;
  return all.map((list) => list.map(() => new Uint8Array(got.subarray(at, at += RESULT))));
}

partsOnlyTest('MAME\'s STIC gives, for each unit of checks/stic-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
