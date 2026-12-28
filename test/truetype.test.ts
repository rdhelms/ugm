// A check that checks/truetype-letters.ts rests on and does not itself make: FreeType (test/freetype-original.ts) gives exactly the
// results that the check records.

import assert from 'node:assert/strict';
import { RESULTS } from '../checks/truetype-results.ts';
import { freetype } from './freetype-original.ts';
import { partsOnlyTest } from './part.ts';

partsOnlyTest('FreeType gives, for each font and size of checks/truetype-letters.ts, the letters whose SHA-256 the check records', async (t) => {
  const original = await freetype();
  if (!original) return t.skip('this host has no C compiler or tar');
  assert.deepEqual(original, RESULTS);
});
