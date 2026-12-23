// Checks of the NES (machines/nes) that the evidence check checks/nes-ares.ts rests on and does not itself make: the
// whole NES of ares, built at test time (test/ares.ts, test/nes-ares-oracle.cpp), gives for each of the check's runs
// exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_HEARD, ARES_SAW, BOARDS, VOICES, compared, levels } from '../checks/nes-ares.ts';
import { aresFolder, aresOracle } from './ares.ts';
import { NES, aresHeard, aresRun } from './nes-ares.ts';
import { ntscColor } from './nes-palette.ts';

partsOnlyTest('ares\'s whole NES gives, for each run of checks/nes-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(NES);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(NES), 'runs');
  mkdirSync(dir, { recursive: true });
  assert.equal(BOARDS.length, ARES_SAW.length);
  BOARDS.forEach((b, k) => {
    assert.equal(sha256(compared(b, aresRun(exe, dir, b), ntscColor)), ARES_SAW[k], b.name);
  });
  assert.equal(VOICES.length, ARES_HEARD.length);
  VOICES.forEach((v, k) => {
    assert.equal(sha256(levels(v, aresHeard(exe, dir, v), v.every)), ARES_HEARD[k], v.name);
  });
});
