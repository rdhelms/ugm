// Checks of the 6532 that the evidence check checks/mos6532-mame.ts rests on and does not itself make: MAME's 6532
// (src/devices/machine/mos6530.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at test time,
// pinned by SHA-256 and never stored in this repository, and compiled with test/mos6532-oracle.cpp and
// test/mos6532-oracle/ (in place of MAME's framework) by the host's C++ compiler, gives for each of the check's runs
// exactly the bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_REVISION, MAME_SEEN, RUNS, runOf, type Command } from '../checks/mos6532-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/machine/mos6530.h', 'mos6530.h', '2c0cfc75207db5ca3cbc90518707b67fbe8263f884d87cc8315ebec477f95c61'],
  ['src/devices/machine/mos6530.cpp', 'mos6530.cpp', '41be46e64708319dd7cbedad0d8e8b9713a6963c1853b4899cd3eea12103d6f7'],
];

// MAME's 6532, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-mos6530', MAME_REVISION);
  const exe = join(dir, 'mos6532-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'mos6532-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'mos6532-oracle.cpp'), join(dir, 'mos6530.cpp')]);
  return exe;
}

// What MAME's 6532 gives for a run, in the bytes that test/mos6532-oracle.cpp writes.
function mame(exe: string, run: Command[]): Uint8Array {
  const text = run.map((c) => (typeof c === 'string' ? c : c.map((x, i) => (i === 0 ? x : (x as number).toString(16))).join(' '))).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 26 }));
}

test('MAME\'s 6532 gives, for each run of checks/mos6532-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SEEN.length);
  RUNS.forEach(([name, seed, cycles], k) => assert.equal(sha256(mame(exe, runOf(seed, cycles))), MAME_SEEN[k], name));
});
