// Checks of WASM-4 that the evidence checks checks/wasm4-runtime.ts and checks/wasm4-sound.ts rest on and do not
// themselves make: WASM-4's own runtimes (test/wasm4-runtimes.ts) give exactly the results that the checks record.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import * as runtime from '../checks/wasm4-runtime.ts';
import { RESULTS } from '../checks/wasm4-results.ts';
import * as sounds from '../checks/wasm4-sound.ts';
import { nodeEnv } from './corpus.ts';
import { framebuffer, play, sound } from './wasm4-runtimes.ts';

partsOnlyTest("WASM-4's own web runtime gives, for each program of checks/wasm4-runtime.ts, the result that the check records", async () => {
  const Screen = await framebuffer();
  for (const [name, frames, stops, result] of RESULTS) {
    const program = await runtime.program(nodeEnv, name);
    // A program that stops is given one frame more, in which it does.
    const run = play(Screen, program, stops ? frames + 1 : frames);
    assert.deepEqual([run.frames.length, run.stopped, runtime.resultOf(program, run)], [frames, stops, result], name);
  }
});

partsOnlyTest("the sound of WASM-4's own native runtime gives, for each program of checks/wasm4-sound.ts, the samples whose SHA-256 the check records", async (t) => {
  const native = await sound();
  if (!native) return t.skip('this host has no C compiler');
  sounds.SEEN.forEach((seen, k) => {
    const lines = sounds.steps(k).map((s) => (s === 'frame' ? 'f' : typeof s === 'number' ? `s ${s}` : `t ${s.join(' ')}`));
    assert.equal(sounds.resultOf(native(`${lines.join('\n')}\n`)), seen, `program ${k}`);
  });
});
