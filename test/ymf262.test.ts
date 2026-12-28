// Checks of the YMF262 (machines/ymf262) that the evidence check checks/ymf262-ymfm.ts rests on and does not itself
// make: ymfm's YMF262 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), whose sources at the check's revision are
// fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/ymf262-oracle.cpp by the host's C++ compiler, gives for each of the check's runs exactly the bytes whose SHA-256
// the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { sha256 } from '../src/index.ts';
import { RUNS, YMFM_HEARD } from '../checks/ymf262-ymfm.ts';
import { ymfmGives, ymfmOracle } from './ymfm.ts';

test('ymfm\'s YMF262 gives, for each run of checks/ymf262-ymfm.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await ymfmOracle('ymf262-oracle', ['opl', 'adpcm', 'pcm']);
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, YMFM_HEARD.length);
  RUNS.forEach(([name, commands], k) => {
    const gives = ymfmGives(exe, commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0].toString(16)} ${c[1].toString(16)}`)));
    assert.equal(sha256(gives), YMFM_HEARD[k], name);
  });
});
