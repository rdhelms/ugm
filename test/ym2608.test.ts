// Checks of the YM2608 (machines/ym2608) that the evidence check checks/ym2608-ymfm.ts rests on and does not itself
// make: ymfm's YM2608 (test/ymfm.ts), driven by test/ym2608-oracle.cpp, gives for each of the check's runs exactly the
// bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { sha256 } from '../src/index.ts';
import { type Command, RUNS, YMFM_HEARD } from '../checks/ym2608-ymfm.ts';
import { ymfmHeard, ymfmOracle } from './ymfm.ts';

const hex = (n: number): string => n.toString(16);
const line = (c: Command): string => (typeof c === 'number' ? `s ${c}` : !Array.isArray(c) ? `t ${c.squares}` : c.length === 1 ? `a ${hex(c[0])}` : `w ${c[0]} ${hex(c[1])} ${hex(c[2])}`);

test('ymfm\'s YM2608 gives, for each run of checks/ym2608-ymfm.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await ymfmOracle('ym2608-oracle', ['adpcm', 'ssg']);
  if (!exe) return t.skip('this host has no C++ compiler');
  const got = RUNS.map(([, commands]) => sha256(ymfmHeard(exe, commands, line, 6)));
  assert.deepEqual(got, YMFM_HEARD);
});
