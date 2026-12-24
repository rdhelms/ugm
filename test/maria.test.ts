// Checks of MARIA (machines/maria) that the evidence check checks/maria-mame.ts rests on and does not itself make: MAME's
// MARIA, built at test time (test/mame-processor.ts, test/maria-oracle.cpp), gives for the cases of each unit exactly the
// bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { END, FIRST, LINE_BYTES, MAME_SAW, NAMES, cases, digest } from '../checks/maria-mame.ts';
import { processorOracle } from './mame-processor.ts';

export const oracle = (): Promise<string | null> => processorOracle({
  name: 'maria',
  under: 'src/mame',
  files: [
    ['atari/maria.h', 'fa8637a632286c79a9a03cfa397d8376c5a5f65f27b83b516964f98a36954786'],
    ['atari/maria.cpp', 'da5d66feaa40d404af3686bcda3081e238935bab5d9183b706f69e995a768b73'],
  ],
});

// What MAME gives for each case of each unit.
export function mameGives(exe: string): Uint8Array[][] {
  const file = join(dirname(exe), 'runs', 'cases');
  mkdirSync(dirname(file), { recursive: true });
  const all = NAMES.map(cases);
  writeFileSync(file, Buffer.concat(all.flat().flatMap((c) => [c.memory, new Uint8Array(Uint16Array.from(c.writes).buffer)])));
  const got = execFileSync(exe, [file], { maxBuffer: 1 << 28 });
  let at = 0;
  return all.map((list) => list.map(() => new Uint8Array(got.subarray(at, at += LINE_BYTES * (END - FIRST)))));
}

partsOnlyTest('MAME\'s MARIA gives, for each unit of checks/maria-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
