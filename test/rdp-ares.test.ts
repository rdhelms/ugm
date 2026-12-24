// Checks of the Nintendo 64's drawing chip (machines/rcp) that the evidence check checks/rdp-ares.ts rests on and does
// not itself make: the drawing chip of ares's Nintendo 64 gives for each kind and list of commands exactly the results
// whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { ARES_SAW, digest } from '../checks/rdp-ares.ts';
import { aresOracle } from './ares.ts';
import { RDP, aresGives } from './rdp-ares.ts';

partsOnlyTest("the drawing chip of ares's Nintendo 64 gives, for each unit of checks/rdp-ares.ts, the results whose SHA-256 the check records", async (t) => {
  const exe = await aresOracle(RDP);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const gives = aresGives(exe);
  if (!gives) return t.skip('this host has no Vulkan driver that can run it');
  assert.deepEqual(gives.map(digest), ARES_SAW);
});
