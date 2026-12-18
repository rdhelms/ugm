// Checks of the S-DSP (machines/sdsp) that the evidence check checks/sdsp-snes-spc.ts rests on and does not itself
// make: the accurate S-DSP of blargg's snes_spc 0.9.0 (https://github.com/blarggs-audio-libraries/snes_spc,
// LGPL-2.1), whose sources at the check's revision are fetched at test time, pinned by SHA-256 and never stored in
// this repository, and compiled with test/sdsp-oracle.cpp by the host's C++ compiler, gives for each of the check's
// runs exactly the bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { oracleInput, RUNS, SNES_SPC_HEARD, SNES_SPC_REVISION } from '../checks/sdsp-snes-spc.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const SNES_SPC_FILES: [string, string][] = [
  ['license.txt', '5df07007198989c622f5d41de8d703e7bef3d0e79d62e24332ee739a452af62a'],
  ['snes_spc/SPC_DSP.cpp', '42a48152675eaa772f3bd534122fa71c3d6adec9566d9f5f63e53a556849ac22'],
  ['snes_spc/SPC_DSP.h', 'fc8a028699c9fb22983d4368fabd152d8396443ff021c2e6918ecefd2982a598'],
  ['snes_spc/blargg_common.h', '4bc17a19fe46de2860868d3f88c037aee718b4dedc61450a28de3d1336053dba'],
  ['snes_spc/blargg_config.h', 'b318cfcd2828719d8e3435e4972bc75ba82697c2cc6b8d291130d66d7b6904b8'],
  ['snes_spc/blargg_endian.h', '97062e15b46e1347a4fc2e95fd131bcb89c1b8947b28d20a27c1f342a387d637'],
  ['snes_spc/blargg_source.h', 'bd6b376d6d9b1bccce3b89e915b1ad9a6fede7d43b273258bfa13c3855fb1a6a'],
];

// snes_spc's S-DSP, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'snes-spc', SNES_SPC_REVISION, 'sdsp');
  const exe = join(dir, 'sdsp-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(join(dir, 'snes_spc'), { recursive: true });
  for (const [path, hash] of SNES_SPC_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/blarggs-audio-libraries/snes_spc/${SNES_SPC_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `snes_spc's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, path), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++11', `-I${join(dir, 'snes_spc')}`, '-o', exe, join(root, 'test', 'sdsp-oracle.cpp'),
    join(dir, 'snes_spc', 'SPC_DSP.cpp')]);
  return exe;
}

test('snes_spc\'s S-DSP gives, for each run of checks/sdsp-snes-spc.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  const got = RUNS.map(([, commands]) => sha256(new Uint8Array(execFileSync(exe, { input: oracleInput(commands), maxBuffer: 1 << 28 }))));
  assert.deepEqual(got, SNES_SPC_HEARD);
});
