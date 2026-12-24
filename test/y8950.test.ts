// Checks of the Y8950 (machines/y8950) that the evidence check checks/y8950-ymfm.ts rests on and does not itself make:
// ymfm's Y8950 (test/ymfm.ts), driven by test/y8950-oracle.cpp, gives for each of the check's runs exactly the bytes
// whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { sha256 } from '../src/index.ts';
import { RUNS, YMFM_HEARD } from '../checks/y8950-ymfm.ts';
import { ymfmGives, ymfmOracle } from './ymfm.ts';

test('ymfm\'s Y8950 gives, for each run of checks/y8950-ymfm.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await ymfmOracle('y8950-oracle', ['opl', 'adpcm', 'pcm']);
  if (!exe) return t.skip('this host has no C++ compiler');
  const got = RUNS.map(([, commands]) => sha256(ymfmGives(exe, commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0].toString(16)} ${c[1].toString(16)}`)))));
  assert.deepEqual(got, YMFM_HEARD);
});
