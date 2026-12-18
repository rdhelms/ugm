// Checks of the SNES's sound unit (machines/snes, snes_sound) that the evidence check checks/snes-sound-snes-spc.ts
// rests on and does not itself make: the whole sound unit of blargg's snes_spc 0.9.0
// (https://github.com/blarggs-audio-libraries/snes_spc, LGPL-2.1), whose sources at the check's revision are fetched at
// test time, pinned by SHA-256 and never stored in this repository, and compiled with test/snes-sound-oracle.cpp by the
// host's C++ compiler, with the unit's boot ROM (UGM's loader) as its argument, gives for each of the check's runs
// exactly the bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { oracleInput, RUNS, SNES_SPC_HEARD, SNES_SPC_REVISION } from '../checks/snes-sound-snes-spc.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

const SNES_SPC_FILES: [string, string][] = [
  ['license.txt', '5df07007198989c622f5d41de8d703e7bef3d0e79d62e24332ee739a452af62a'],
  ['snes_spc/SNES_SPC.cpp', 'ff58cfe6cb5e038fd0e9b9070620860bfd9a58a1a733fbda540689af386d9605'],
  ['snes_spc/SNES_SPC.h', '8a4c9589c316afa3c2d371ebb1f80f9de349556ab46ed87b0e04682953db9f00'],
  ['snes_spc/SNES_SPC_misc.cpp', 'd89d85fd584299360eb304219658f2b92121b5dd4e8a4089e1e7d4806c1a8d3e'],
  ['snes_spc/SPC_CPU.h', '9894932d00bbe1c64be3cdc0c6a3d0423b55b5cd531e7e7b1bff25b5c4a04676'],
  ['snes_spc/SPC_DSP.cpp', '42a48152675eaa772f3bd534122fa71c3d6adec9566d9f5f63e53a556849ac22'],
  ['snes_spc/SPC_DSP.h', 'fc8a028699c9fb22983d4368fabd152d8396443ff021c2e6918ecefd2982a598'],
  ['snes_spc/blargg_common.h', '4bc17a19fe46de2860868d3f88c037aee718b4dedc61450a28de3d1336053dba'],
  ['snes_spc/blargg_config.h', 'b318cfcd2828719d8e3435e4972bc75ba82697c2cc6b8d291130d66d7b6904b8'],
  ['snes_spc/blargg_endian.h', '97062e15b46e1347a4fc2e95fd131bcb89c1b8947b28d20a27c1f342a387d637'],
  ['snes_spc/blargg_source.h', 'bd6b376d6d9b1bccce3b89e915b1ad9a6fede7d43b273258bfa13c3855fb1a6a'],
];

// snes_spc's sound unit, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'snes-spc', SNES_SPC_REVISION, 'sound-unit');
  const exe = join(dir, 'snes-sound-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(join(dir, 'snes_spc'), { recursive: true });
  for (const [path, hash] of SNES_SPC_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/blarggs-audio-libraries/snes_spc/${SNES_SPC_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `snes_spc's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, path), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++11', `-I${join(dir, 'snes_spc')}`, '-o', exe, join(root, 'test', 'snes-sound-oracle.cpp'),
    ...['SNES_SPC.cpp', 'SNES_SPC_misc.cpp', 'SPC_DSP.cpp'].map((f) => join(dir, 'snes_spc', f))]);
  return exe;
}

test('snes_spc\'s sound unit gives, for each run of checks/snes-sound-snes-spc.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  // The boot ROM that the unit's description holds at power-on.
  const d = machineDesign('snes_sound', 'snes');
  const ipl = d.mems.find((m) => m.path === 'ipl');
  assert.ok(ipl && ipl.init !== null);
  const rom = d.tables[ipl.init].values.map((v) => v.toString(16).padStart(2, '0')).join('');
  const got = RUNS.map(([, commands]) => sha256(new Uint8Array(execFileSync(exe, [rom], { input: oracleInput(commands), maxBuffer: 1 << 28 }))));
  assert.deepEqual(got, SNES_SPC_HEARD);
});
