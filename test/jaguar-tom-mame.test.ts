// Checks of the Jaguar's Blitter and object processor (machines/jaguar-tom) that the evidence check checks/jaguar-tom-mame.ts
// rests on and does not itself make: MAME's give for each of its units exactly the words whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { MAME_SAW, digest } from '../checks/jaguar-tom-mame.ts';
import { mameGives, oracle } from './jaguar-tom-mame.ts';

partsOnlyTest('MAME\'s give, for each unit of checks/jaguar-tom-mame.ts, the words whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
