// Checks of the Sega CD (machines/sega-cd) that the evidence check checks/sega-cd-ares.ts rests on and does not itself make:
// the whole Mega CD of ares, built at test time (test/genesis-ares.ts, test/genesis-ares-oracle.cpp), gives for each of the
// check's runs exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_SAW, RUNS, withoutStacks } from '../checks/sega-cd-ares.ts';
import { aresFolder, aresOracle } from './ares.ts';
import { GENESIS } from './genesis-ares.ts';

partsOnlyTest('ares\'s whole Mega CD gives, for each run of checks/sega-cd-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(GENESIS);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(GENESIS), 'sega-cd-runs');
  mkdirSync(dir, { recursive: true });
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const rom = join(dir, `run${k}.rom`);
    writeFileSync(rom, run.rom());
    const { sheet, files } = run.disc();
    const cue = join(dir, 'disc.cue');
    writeFileSync(cue, sheet);
    for (const [name, bytes] of files) writeFileSync(join(dir, name), bytes);
    // One frame more: ares's first is of a single line.
    const bytes = execFileSync(exe, [rom, String(run.frames + 1), `start_rom=${rom}`, `disc=${cue}`, `heard=${run.heard}`], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(sha256(withoutStacks(new Uint8Array(bytes))), ARES_SAW[k], run.name);
  });
});
