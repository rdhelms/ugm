// Checks of the Genesis (machines/genesis) that the evidence check checks/genesis-ares.ts rests on and does not itself
// make: the whole Mega Drive of ares, built at test time (test/genesis-ares.ts, test/genesis-ares-oracle.cpp), gives for
// each of the check's runs exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_SAW, RUNS } from '../checks/genesis-ares.ts';
import { aresFolder, aresOracle } from './ares.ts';
import { GENESIS } from './genesis-ares.ts';

partsOnlyTest('ares\'s whole Mega Drive gives, for each run of checks/genesis-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(GENESIS);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(GENESIS), 'runs');
  mkdirSync(dir, { recursive: true });
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const rom = run.rom();
    const file = join(dir, `run${k}.md`);
    writeFileSync(file, run.aresRom?.(rom) ?? rom);
    // One frame more: ares's first is of a single line.
    const settings = [...(run.region ? [`region=${run.region}`] : []), ...(run.pads ? [`pads=${run.pads}`] : []), `pad1=${run.held ?? 0}`, ...(run.ares ?? [])];
    const bytes = new Uint8Array(execFileSync(exe, [file, String(run.frames + 1), ...settings], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }));
    assert.equal(sha256(bytes), ARES_SAW[k], run.name);
  });
});
