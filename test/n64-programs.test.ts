// Checks of the Nintendo 64 (machines/n64) that the evidence check n64-programs-ares (checks/n64-programs.ts) rests on and
// does not itself make: ares's whole Nintendo 64, with its drawing chip, shows of each program and game exactly the picture
// whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import { STILL, cartridge } from '../checks/n64-programs.ts';
import { hash } from '../checks/n64-test-card.ts';
import { aresOracle } from './ares.ts';
import { nodeEnv } from './corpus.ts';
import { N64, aresPicture } from './n64-ares.ts';

partsOnlyTest("ares's whole Nintendo 64 shows, of each program of STILL in checks/n64-programs.ts, the picture whose SHA-256 the check records", async (t) => {
  const exe = await aresOracle(N64);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  let drawn = true;
  const queue = [...STILL];
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let program = queue.shift(); program && drawn; program = queue.shift()) {
      const dots = await aresPicture(exe, await cartridge(nodeEnv, program), { after: program.frames });
      if (!dots) drawn = false;
      else assert.equal(hash(dots.subarray(2)), program.seen, program.file);
    }
  }));
  if (!drawn) t.skip('this host has no Vulkan driver that can run it');
});
