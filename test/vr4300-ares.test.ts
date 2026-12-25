// Checks of the VR4300 (machines/vr4300) that the evidence check checks/vr4300-ares.ts rests on and does not itself
// make: the processor of ares's Nintendo 64 gives for each instruction and program exactly the results whose SHA-256 the
// check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { ARES_SAW, digest } from '../checks/vr4300-ares.ts';
import { aresOracle } from './ares.ts';
import { VR4300, aresGives } from './vr4300-ares.ts';

partsOnlyTest("the processor of ares's Nintendo 64 gives, for each unit of checks/vr4300-ares.ts, the results whose SHA-256 the check records", async (t) => {
  const exe = await aresOracle(VR4300);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  assert.deepEqual(aresGives(exe).map(digest), ARES_SAW);
});
