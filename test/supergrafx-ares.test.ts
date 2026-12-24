// The check that the evidence check checks/supergrafx-ares.ts rests on and does not itself make: ares's whole SuperGrafx,
// built at test time (test/ares.ts, test/pc-engine-ares-oracle.cpp), gives for each of the check's runs exactly the bytes
// whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { build } from '../checks/pc-engine-ares.ts';
import { ARES_SAW, RUNS } from '../checks/supergrafx-ares.ts';
import { aresFolder, aresOracle } from './ares.ts';
import { PC_ENGINE } from './pc-engine-console.ts';

partsOnlyTest('ares\'s whole SuperGrafx gives, for each run of checks/supergrafx-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(PC_ENGINE);
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const dir = join(aresFolder(PC_ENGINE), 'runs');
  mkdirSync(dir, { recursive: true });
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const file = join(dir, `supergrafx${k}.pce`);
    writeFileSync(file, build(run.card()));
    const bytes = new Uint8Array(execFileSync(exe, [file, 'Linear', String(run.frames), String(run.buttons ?? 0), 'SuperGrafx'], { maxBuffer: 1 << 26 }));
    assert.equal(sha256(bytes), ARES_SAW[k], run.name);
  });
});
