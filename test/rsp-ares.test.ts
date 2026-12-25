// Checks of the Nintendo 64's signal processor (machines/rcp) that the evidence check checks/rsp-ares.ts rests on and
// does not itself make: the signal processor of ares's Nintendo 64 gives for each instruction and program exactly the
// results whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { ARES_SAW, digest } from '../checks/rsp-ares.ts';
import { aresOracle } from './ares.ts';
import { RSP, aresGives } from './rsp-ares.ts';

partsOnlyTest("the signal processor of ares's Nintendo 64 gives, for each unit of checks/rsp-ares.ts, the results whose SHA-256 the check records", async (t) => {
  const exe = await aresOracle(RSP);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  assert.deepEqual(aresGives(exe).map(digest), ARES_SAW);
});
