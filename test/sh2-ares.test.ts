// Checks of the SH-2 (machines/sh2) that the evidence check checks/sh2-ares.ts rests on and does not itself make: the
// SH-2 of ares gives for each instruction and program exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { ARES_SAW, digest } from '../checks/sh2-ares.ts';
import { aresOracle } from './ares.ts';
import { SH2, aresGives } from './sh2-ares.ts';

partsOnlyTest('the SH-2 of ares gives, for each unit of checks/sh2-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(SH2);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  assert.deepEqual(aresGives(exe).map((u) => digest(new Uint8Array(u.buffer))), ARES_SAW);
});
