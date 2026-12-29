// Checks of the SH-4 (machines/sh4) that the evidence check checks/sh4-fpu-mame.ts rests on and does not itself make:
// MAME's sh4fpu.cpp (MIT), whose sources at the check's revision are fetched at test time, pinned by SHA-256 and never
// stored in this repository, and compiled with test/sh4-fpu-oracle.cpp by the host's C++ compiler, gives for each of
// the check's units exactly the numbers whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_REVISION, SAW, UNITS, digest, operands } from '../checks/sh4-fpu-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string][] = [
  ['sh4fpu.h', 'edf06981e8b7dfadf971e357fb88f59889884caa8d0e8772bba3c35d7c34ca7f'],
  ['sh4fpu.cpp', '8111654693f87839e8e53eb3ce7d3cf513bcce28196a3619149869edf81b1ab5'],
];

// MAME's functions with the driver, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-sh4fpu', MAME_REVISION);
  const exe = join(dir, 'sh4-fpu-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/src/devices/cpu/sh/${name}`);
    assert.equal(sha256(bytes), hash, `MAME's ${name} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++20', `-I${join(root, 'test', 'sh4-fpu-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'sh4-fpu-oracle.cpp'), join(dir, 'sh4fpu.cpp')]);
  return exe;
}

test("MAME's sh4fpu.cpp gives, for each unit of checks/sh4-fpu-mame.ts, the numbers whose SHA-256 the check records", async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(UNITS.map((_, unit) => {
    const input = operands(unit).map((o) => [unit, o.rz, o.dn, ...o.v.map((x) => x.toString(16))].join(' ')).join('\n');
    return digest(execFileSync(exe, { input: `${input}\n`, maxBuffer: 1 << 28 }).toString().trim().split('\n').map((x) => parseInt(x, 16)));
  }), SAW);
});
