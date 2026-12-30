// Checks that checks/pyxel.ts rests on and does not itself make: the original Pyxel (test/pyxel-original.ts) gives exactly the results that it
// compares with.

import assert from 'node:assert/strict';
import { pictureHash, PROGRAMS, SOUNDS } from '../checks/pyxel.ts';
import { PICTURES, SOUND_SAMPLES } from '../checks/pyxel-results.ts';
import { partsOnlyTest } from './part.ts';
import { pyxel } from './pyxel-original.ts';

const MISSING = 'this host cannot run the original Pyxel: it takes Linux on x64 and Python 3.11 or a later one';

partsOnlyTest('the original Pyxel draws, for each program of checks/pyxel.ts, the pictures whose SHA-256 the check records', async (t) => {
  const original = await pyxel();
  if (!original) return t.skip(MISSING);
  for (const name of PROGRAMS) assert.deepEqual((await original.pictures(name)).map(pictureHash), PICTURES[name], name);
});
partsOnlyTest('the original Pyxel makes, for each sound SOUNDS of checks/pyxel.ts, the samples that the check records', async (t) => {
  const original = await pyxel();
  if (!original) return t.skip(MISSING);
  for (const name of Object.keys(SOUNDS)) assert.equal(await original.samples(name), SOUND_SAMPLES[name], name);
});
