// Checks of the MC146818 (machines/mc146818) that the evidence check checks/mc146818-mame.ts rests on and does not itself make:
// MAME's MC146818 (src/devices/machine/mc146818.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at
// test time, pinned by SHA-256 and never stored in this repository, and compiled with test/mc146818-oracle.cpp and
// test/mc146818-oracle/emu.h by the host's C++ compiler, gives for each of the check's runs exactly the lines whose
// SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_SAW, MAME_REVISION, RUNS, type Command } from '../checks/mc146818-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/machine/mc146818.h', 'mc146818.h', '8c49e549bf5db0959f6a54265be077fa1bf373a829026fa9b4dac6c491e5d970'],
  ['src/devices/machine/mc146818.cpp', 'mc146818.cpp', 'df537820e589b4e2f82225bff3f315b02f5a483ce4ab8805bda91f9f734eb27d'],
];

// MAME's MC146818, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-mc146818', MAME_REVISION);
  const exe = join(dir, 'mc146818-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'mc146818-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'mc146818-oracle.cpp'), join(dir, 'mc146818.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the lines that test/mc146818-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => c.map((x) => (typeof x === 'number' ? x.toString(16) : x)).join(' ')).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s MC146818 gives, for each run of checks/mc146818-mame.ts, the lines whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SAW.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_SAW[k], name));
});
