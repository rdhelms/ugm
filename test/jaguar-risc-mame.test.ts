// Checks of the Jaguar's RISC processors (machines/jaguar-tom/risc.ugm) that the evidence check checks/jaguar-risc-mame.ts
// rests on and does not itself make: MAME's give for each of its units exactly the words whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { MAME_SAW, digest } from '../checks/jaguar-risc-mame.ts';
import { mameGives, oracle } from './jaguar-risc-mame.ts';

partsOnlyTest('MAME\'s Jaguar processors give, for each unit of checks/jaguar-risc-mame.ts, the words whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(mameGives(exe).map(digest), MAME_SAW);
});
