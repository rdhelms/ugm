// Checks of the Nintendo 64's test card that the evidence check checks/n64-test-card.ts rests on and does not itself make:
// ares's whole Nintendo 64, with its drawing chip, shows on the console of each standard exactly the picture whose SHA-256
// the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { ARES_SAW, hash } from '../checks/n64-test-card.ts';
import { aresOracle } from './ares.ts';
import { N64, aresCard } from './n64-ares.ts';

partsOnlyTest("ares's whole Nintendo 64 shows the picture of the test card whose SHA-256 checks/n64-test-card.ts records, at 60 Hz and at 50 Hz", async (t) => {
  const exe = await aresOracle(N64);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  for (const pal of [false, true]) {
    const dots = await aresCard(exe, pal);
    if (!dots) return t.skip('this host has no Vulkan driver that can run it');
    assert.equal(hash(dots), ARES_SAW[Number(pal)], pal ? 'PAL' : 'NTSC');
  }
});
