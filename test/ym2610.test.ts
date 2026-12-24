// Checks of the YM2610 (machines/ym2610) that the evidence check checks/ym2610-ymfm.ts rests on and does not itself
// make: ymfm's YM2610 (test/ymfm.ts), driven by test/ym2610-oracle.cpp, gives for each of the check's runs exactly the
// bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { sha256 } from '../src/index.ts';
import { RUNS, YMFM_HEARD } from '../checks/ym2610-ymfm.ts';
import { ymfmGives, ymfmOracle } from './ymfm.ts';

test('ymfm\'s YM2610 gives, for each run of checks/ym2610-ymfm.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await ymfmOracle('ym2610-oracle', ['opn', 'adpcm', 'ssg']);
  if (!exe) return t.skip('this host has no C++ compiler');
  const got = RUNS.map(([, commands]) =>
    sha256(ymfmGives(exe, commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0]} ${c[1].toString(16)} ${c[2].toString(16)}`)))));
  assert.deepEqual(got, YMFM_HEARD);
});
