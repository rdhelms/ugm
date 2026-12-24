// Checks of the Nintendo 64's picture (machines/n64) that the evidence check checks/n64-picture-ares.ts rests on and does not
// itself make: the picture's output of ares's Nintendo 64 gives for each kind of picture exactly the pictures whose SHA-256 the
// check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { ARES_SAW, UNITS, digest } from '../checks/n64-picture-ares.ts';
import { aresOracle } from './ares.ts';
import { PICTURE, aresPictures } from './n64-picture-ares.ts';

partsOnlyTest("the picture's output of ares's Nintendo 64 gives, for each unit of checks/n64-picture-ares.ts, the pictures whose SHA-256 the check records", async (t) => {
  const exe = await aresOracle(PICTURE);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  for (const [k, [name]] of UNITS.entries()) {
    const pictures = aresPictures(exe, k);
    if (!pictures) return t.skip('this host has no Vulkan driver that can run it');
    assert.equal(digest(pictures), ARES_SAW[k], name);
  }
});
