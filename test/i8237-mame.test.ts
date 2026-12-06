// Checks of the 8237A (machines/i8237) that the evidence check checks/i8237-mame.ts rests on and does not itself make:
// MAME's 8237A (src/devices/machine/am9517a.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at
// test time, pinned by SHA-256 and never stored in this repository, and compiled with test/i8237-oracle.cpp and
// test/i8237-oracle/emu.h by the host's C++ compiler, gives for each of the check's runs exactly the lines whose
// SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_SAW, MAME_REVISION, RUNS, type Command } from '../checks/i8237-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/machine/am9517a.h', 'am9517a.h', '3e349b98f07faea9a2c9195afccc16bd60179cc149fb8405a37821c5b12f99db'],
  ['src/devices/machine/am9517a.cpp', 'am9517a.cpp', '0de5700585e08b6b324bdf7908a5740c6cc4b102d9f06ffcf69c13df739d0d35'],
];

// MAME's 8237A, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-am9517a', MAME_REVISION);
  const exe = join(dir, 'i8237-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'i8237-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'i8237-oracle.cpp'), join(dir, 'am9517a.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the lines that test/i8237-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => c.map((x) => (typeof x === 'number' ? x.toString(16) : x)).join(' ')).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s 8237A gives, for each run of checks/i8237-mame.ts, the lines whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SAW.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_SAW[k], name));
});
