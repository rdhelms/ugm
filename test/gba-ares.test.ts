// Checks of the Game Boy Advance (machines/gba) that the evidence check checks/gba-ares.ts rests on and does not itself
// make: the whole Game Boy Advance of ares, built at test time (test/ares.ts, test/gba-ares-oracle.cpp), gives for each
// of the check's runs exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_REVISION, ARES_SAW, RUNS, bios } from '../checks/gba-ares.ts';
import { aresFolder, aresOracle, type AresConsole } from './ares.ts';

const GBA: AresConsole = {
  name: 'gba',
  revision: ARES_REVISION,
  folders: ['ares/gba', 'ares/component/processor/arm7tdmi', 'ares/component/rtc'],
  units: [
    ...['memory', 'system', 'cartridge', 'player', 'cpu', 'display', 'ppu', 'apu'].map((d) => `ares/gba/${d}/${d}.cpp`),
    'ares/component/processor/arm7tdmi/arm7tdmi.cpp', 'ares/component/rtc/s3511a/s3511a.cpp',
  ],
  apart: true,
  resource: 'namespace Resource {}\n',
};

partsOnlyTest('ares\'s whole Game Boy Advance gives, for each run of checks/gba-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(GBA);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(GBA), 'runs');
  mkdirSync(dir, { recursive: true });
  const firmware = join(dir, 'bios.rom');
  writeFileSync(firmware, bios());
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const cartridge = run.cartridge();
    const file = join(dir, `run${k}.gba`);
    writeFileSync(file, cartridge.rom);
    const sound = run.later === undefined ? [] : [String(run.later)];
    const bytes = new Uint8Array(execFileSync(exe, [firmware, file, String(run.frames), cartridge.backup, ...sound], { maxBuffer: 1 << 26 }));
    assert.equal(sha256(bytes), ARES_SAW[k], run.name);
  });
});
