// Checks of the Nintendo 64 (machines/n64) that the evidence check checks/n64-ares.ts rests on and does not itself make: the
// whole Nintendo 64 of ares gives for each of the check's runs exactly the log whose SHA-256 the check records, and the times.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { ARES_SAW, RUNS, digest } from '../checks/n64-ares.ts';
import { aresOracle } from './ares.ts';
import { N64, aresLogs } from './n64-ares.ts';

partsOnlyTest("ares's whole Nintendo 64 gives, for each run of checks/n64-ares.ts, the log whose SHA-256 the check records, and its times", async (t) => {
  const exe = await aresOracle(N64);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const { log, times } = aresLogs(exe, run, k);
    const [hash, saw] = ARES_SAW[k];
    assert.equal(digest(log), hash, run.name);
    assert.deepEqual([...times], [...saw, ...Array(times.length - saw.length).fill(0)], run.name);
  });
});
