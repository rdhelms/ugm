// Checks that checks/love.ts and checks/glsl-functions.ts rest on and do not themselves make: the original LÖVE (test/love-original.ts) gives exactly the results that
// they compare with. Other versions of Mesa than the one that they were recorded with round some colours differently, so what the original
// draws is only compared on a host that has that one.

import assert from 'node:assert/strict';
import { answerFiles, gameFiles, GAMES, lineHashes, pictureHash, sceneFiles, squareHashes } from '../checks/love.ts';
import { CASES, forLove, hashOfLine } from '../checks/glsl-functions.ts';
import { RESULTS as GLSL_RESULTS } from '../checks/glsl-results.ts';
import { ANSWERS, SCENES } from '../checks/love-programs.ts';
import { RECORDED_WITH_MESA, RESULTS } from '../checks/love-results.ts';
import { nodeEnv } from './corpus.ts';
import { love } from './love-original.ts';
import { partsOnlyTest } from './part.ts';

const MISSING = 'this host cannot run the original LÖVE: it takes Linux on x64 and xvfb-run';

partsOnlyTest('the original LÖVE prints, for each program ANSWERS of checks/love-programs.ts, the lines whose SHA-256 the check records', async (t) => {
  const original = await love();
  if (!original) return t.skip(MISSING);
  for (const name of Object.keys(ANSWERS)) assert.deepEqual(lineHashes(original.run(answerFiles(name)).text), RESULTS[name], name);
});
partsOnlyTest('the original LÖVE draws, for each program SCENES of checks/love-programs.ts and each game of checks/love.ts, the pictures whose SHA-256 the check records', async (t) => {
  const original = await love();
  if (!original) return t.skip(MISSING);
  if (original.mesa !== RECORDED_WITH_MESA) return t.skip(`this host has Mesa ${original.mesa}, and the pictures were recorded with ${RECORDED_WITH_MESA}`);
  for (const name of Object.keys(SCENES)) assert.deepEqual(original.run(sceneFiles(name)).pictures.flatMap(squareHashes), RESULTS[name], name);
  for (const name of Object.keys(GAMES)) assert.deepEqual(original.run(await gameFiles(nodeEnv, name)).pictures.map((p) => pictureHash(p)), RESULTS[name], name);
});
partsOnlyTest('the original LÖVE has Mesa compute, for each program CASES of checks/glsl-functions.ts, the numbers whose SHA-256 the check records', async (t) => {
  const original = await love();
  if (!original) return t.skip(MISSING);
  if (original.mesa !== RECORDED_WITH_MESA) return t.skip(`this host has Mesa ${original.mesa}, and the numbers were recorded with ${RECORDED_WITH_MESA}`);
  const lines = original.run([{ name: 'main.lua', bytes: new TextEncoder().encode(forLove()) }]).text.trimEnd().split('\n');
  assert.deepEqual(Object.fromEntries(Object.keys(CASES).map((name, i) => [name, hashOfLine(lines[i])])), GLSL_RESULTS);
});
