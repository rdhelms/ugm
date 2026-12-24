// Checks of the 8244 and the 8245 (machines/i8244) that the evidence check checks/i8244-mame.ts rests on and does not
// itself make: MAME's, built at test time (test/mame-processor.ts, test/i8244-oracle.cpp), give for the cases of each
// unit exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MAME_SAW, NAMES, caseBytes, cases, digest, size } from '../checks/i8244-mame.ts';
import { processorOracle } from './mame-processor.ts';

export const oracle = (): Promise<string | null> => processorOracle({
  name: 'i8244',
  files: [
    ['video/i8244.h', '47de01215db1aaa4ef9caad0c1db5b4c3fc727b96d0fb12041356dcaab7496fd'],
    ['video/i8244.cpp', 'ae1acdcaea655a44b5a8e996031c9cb28314c76f643411b9a3167601ef78929b'],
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
  return all.map((list) => list.map((c) => new Uint8Array(got.subarray(at, at += size(c)))));
}

partsOnlyTest('MAME\'s 8244 and 8245 give, for each unit of checks/i8244-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
