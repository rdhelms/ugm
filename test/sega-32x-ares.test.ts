// Checks of the Sega 32X (machines/sega-32x) that the evidence check checks/sega-32x-ares.ts rests on and does not itself
// make: the whole Mega 32X of ares, built at test time (test/genesis-ares.ts, test/genesis-ares-oracle.cpp), gives for each
// of the check's runs exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_SAW, RUNS, withoutStacks } from '../checks/sega-32x-ares.ts';
import { masterRom, slaveRom, vectors } from '../checks/sega-32x-start-rom.ts';
import { aresFolder, aresOracle } from './ares.ts';
import { GENESIS } from './genesis-ares.ts';

partsOnlyTest('ares\'s whole Mega 32X gives, for each run of checks/sega-32x-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(GENESIS);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(GENESIS), 'sega-32x-runs');
  mkdirSync(dir, { recursive: true });
  const roms = Object.entries({ vectors: vectors(), master: masterRom(), slave: slaveRom() }).map(([name, bytes]) => {
    const file = join(dir, `${name}.rom`);
    writeFileSync(file, bytes);
    return `${name}=${file}`;
  });
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const rom = join(dir, `run${k}.rom`);
    writeFileSync(rom, run.rom());
    // One frame more: ares's first is of a single line.
    const bytes = execFileSync(exe, [rom, String(run.frames + 1), `region=${run.region ?? 'NTSC-U'}`, ...roms], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(sha256(withoutStacks(new Uint8Array(bytes))), ARES_SAW[k], run.name);
  });
});
