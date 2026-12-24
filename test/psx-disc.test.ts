// Checks of the PlayStation's disc drive (machines/playstation/cdrom.ugm) that the evidence check
// checks/playstation-drive-ares.ts rests on and does not itself make: the PlayStation of ares, built at test time
// (test/ares.ts, test/psx-disc-ares-oracle.cpp), gives for each of the check's runs exactly the text whose SHA-256 the
// check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { ARES_GAVE, ARES_REVISION, discFiles, oracleInput, RUNS } from '../checks/playstation-drive-ares.ts';
import { aresOracle, aresPlayStation } from './ares.ts';

partsOnlyTest('ares\'s disc drive gives, for each run of checks/playstation-drive-ares.ts, the text whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(aresPlayStation('psx-disc', ARES_REVISION));
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const folder = mkdtempSync(join(tmpdir(), 'ugm-psx-disc-'));
  try {
    const { sheet, files } = discFiles();
    writeFileSync(join(folder, 'disc.cue'), sheet);
    for (const [name, bytes] of files) writeFileSync(join(folder, name), bytes);
    const got = RUNS.map(([, steps]) => sha256(new Uint8Array(execFileSync(exe, [join(folder, 'disc.cue')], { input: oracleInput(steps), maxBuffer: 1 << 28 }))));
    assert.deepEqual(got, ARES_GAVE);
  } finally {
    rmSync(folder, { recursive: true });
  }
});
