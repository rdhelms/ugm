// Checks of the V9938 (machines/v9938) that the evidence check checks/v9938-mame.ts rests on and does not itself make: MAME's
// V9938 (src/devices/video/v9938.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at test time, pinned
// by SHA-256 and never stored in this repository, and compiled with test/v9938-oracle.cpp and test/v9938-oracle/ (in place of
// MAME's framework) by the host's C++ compiler, gives for each of the check's runs exactly the bytes whose SHA-256 the check
// records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_REVISION, MAME_SAW, RUNS, type Command } from '../checks/v9938-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/video/v9938.h', 'v9938.h', 'dc8422d03ab56e2d839aa80ccc4607c36c6da2b0a34755af6724536f9b982a88'],
  ['src/devices/video/v9938.cpp', 'v9938.cpp', '8a41220758a9cfe38fd77903705f88a41dac68331f23772889763434d24f56e1'],
];

// MAME's V9938, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-v9938', MAME_REVISION);
  const exe = join(dir, 'v9938-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'v9938-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'v9938-oracle.cpp'), join(dir, 'v9938.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/v9938-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const hex = (n: number): string => n.toString(16);
  const text = commands.map((c) => (typeof c === 'string' ? c : c[0] === 'l' ? `l ${hex(c[1])}` : c[0] === 'r' ? `r ${c[1]} ${hex(c[2])}` : `w ${c[0]} ${hex(c[1])}`)).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s V9938 gives, for each run of checks/v9938-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SAW.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_SAW[k], name));
});
