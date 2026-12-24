// Checks of the PlayStation's sound unit (machines/psx-spu) that the evidence check checks/psx-spu-ares.ts rests on and
// does not itself make: the PlayStation of ares, built at test time (test/ares.ts, test/psx-spu-ares-oracle.cpp), gives
// for each of the check's runs exactly the bytes whose SHA-256 the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { sha256 } from '../src/index.ts';
import { ARES_HEARD, ARES_REVISION, oracleInput, RUNS } from '../checks/psx-spu-ares.ts';
import { aresOracle, aresPlayStation } from './ares.ts';

partsOnlyTest('ares\'s sound unit gives, for each run of checks/psx-spu-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(aresPlayStation('psx-spu', ARES_REVISION));
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const got = RUNS.map(([, commands]) => sha256(new Uint8Array(execFileSync(exe, { input: oracleInput(commands), maxBuffer: 1 << 28 }))));
  assert.deepEqual(got, ARES_HEARD);
});
