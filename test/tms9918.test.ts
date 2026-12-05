// Checks of the TMS9918A (machines/tms9918 with SEGA = 0) that the evidence check checks/tms9918-mame.ts rests on and
// does not itself make: MAME's TMS9918A (src/devices/video/tms9928a.cpp, BSD-3-Clause), whose sources at the check's
// revision are fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/tms9918-oracle.cpp and test/tms9918-oracle/ (in place of MAME's framework) by the host's C++ compiler, gives
// for each of the check's runs exactly the bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_REVISION, MAME_SEEN, RUNS, type Command } from '../checks/tms9918-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/video/tms9928a.h', 'tms9928a.h', '8b3599dfd267967c11d1abd458fc56459b7746afd906f9bd3479904d3c478be2'],
  ['src/devices/video/tms9928a.cpp', 'tms9928a.cpp', '282e1048067d715056ba91adfbe2e42d478b49a2e7ffecaadfe6c32156ce95a3'],
];

// MAME's TMS9918A, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-tms9928a', MAME_REVISION);
  const exe = join(dir, 'tms9918-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'tms9918-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'tms9918-oracle.cpp'), join(dir, 'tms9928a.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/tms9918-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => (c === 'f' || c === 's' ? c : c[0] === 'r' || c[0] === 'x' ? `${c[0]} ${c[1]}` : `w ${c[0]} ${c[1].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s TMS9918A gives, for each run of checks/tms9918-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SEEN.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_SEEN[k], name));
});
