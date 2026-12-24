// Checks of the PlayStation's pads and memory cards (machines/playstation/pads.ugm) that the evidence check
// checks/playstation-sockets-ares.ts rests on and does not itself make: the PlayStation of ares, built at test time
// (test/ares.ts, test/psx-sockets-ares-oracle.cpp), gives for each of the check's runs exactly the text whose SHA-256 the
// check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { sha256 } from '../src/index.ts';
import { ARES_GAVE, ARES_REVISION, clocksOf, oracleInput, RUNS } from '../checks/playstation-sockets-ares.ts';
import { aresOracle, aresPlayStation } from './ares.ts';

partsOnlyTest('ares\'s pads and memory cards give, for each run of checks/playstation-sockets-ares.ts, the text whose SHA-256 the check records', async (t) => {
  const exe = await aresOracle(aresPlayStation('psx-sockets', ARES_REVISION));
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  const got = RUNS.map(([, steps]) => sha256(new Uint8Array(execFileSync(exe, [String(clocksOf(steps))], { input: oracleInput(steps), maxBuffer: 1 << 28 }))));
  assert.deepEqual(got, ARES_GAVE);
});
