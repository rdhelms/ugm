// The check of TIC-80 that the evidence check checks/tic80-core.ts rests on and does not itself make: TIC-80's own core
// (test/tic80-original.ts) gives exactly the results that the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { design, play, program, PROGRAMS, resultOf } from '../checks/tic80-core.ts';
import { RESULTS } from '../checks/tic80-results.ts';
import { nodeEnv } from './corpus.ts';
import { core } from './tic80-original.ts';

partsOnlyTest("TIC-80's own core gives, for each program of checks/tic80-core.ts, the result that the check records", async (t) => {
  const original = await core();
  if (!original) return t.skip('this host has no C compiler, or no git');
  const console = await design(nodeEnv);
  for (const name of PROGRAMS) {
    const times = play(console, await program(nodeEnv, name)).map((frame) => frame.times);
    assert.equal(resultOf(original(await program(nodeEnv, name, true), times)), RESULTS[name], name);
  }
});
