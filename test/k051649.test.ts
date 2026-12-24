// Checks of the 051649 (machines/k051649) that the evidence check checks/k051649-mame.ts rests on and does not itself
// make: MAME's (src/devices/sound/k051649.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at test
// time, pinned by SHA-256 and never stored in this repository, and compiled with test/k051649-oracle.cpp and
// test/ay38910-oracle/emu.h by the host's C++ compiler, gives for each of the check's runs exactly the bytes whose SHA-256
// the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_HEARD, MAME_REVISION, RUNS, type Command } from '../checks/k051649-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/sound/k051649.h', 'k051649.h', '5e520c8bba499a6f99a292e6a0da2989ce462faa62bcf2893da04da842da4a24'],
  ['src/devices/sound/k051649.cpp', 'k051649.cpp', '6ddd4bfc1b2057576dc2d105fb0c78689baf2fbf6b6536d5be7022bb6c9ee2bd'],
];

// MAME's chip, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-k051649', MAME_REVISION);
  const exe = join(dir, 'k051649-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'ay38910-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'k051649-oracle.cpp'), join(dir, 'k051649.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/k051649-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => (typeof c === 'number' ? `s ${c}` : c[0] === 'r' ? `r ${c[1].toString(16)}` : `w ${c[0].toString(16)} ${c[1].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s 051649 gives, for each run of checks/k051649-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_HEARD.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_HEARD[k], name));
});
