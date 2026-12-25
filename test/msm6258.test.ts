// Checks of the MSM6258 (machines/msm6258) that the evidence check checks/msm6258-mame.ts rests on and does not itself make:
// MAME's (src/devices/sound/okim6258.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at test time,
// pinned by SHA-256 and never stored in this repository, and compiled with test/msm6258-oracle.cpp and
// test/ay38910-oracle/emu.h by the host's C++ compiler, gives for each of the check's runs exactly the bytes whose SHA-256
// the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_HEARD, MAME_REVISION, RUNS, type Command } from '../checks/msm6258-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/sound/okim6258.h', 'okim6258.h', '97ee72e3ac4a69fbe8e8d0c5272afd9d330e3c20772f23e26730260350cb2836'],
  ['src/devices/sound/okim6258.cpp', 'okim6258.cpp', 'a0446ee31b7a989ffc35b74d04c0ce8f6721e038381d5b28f4189f8314435bae'],
];

// MAME's chip, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-okim6258', MAME_REVISION);
  const exe = join(dir, 'msm6258-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'ay38910-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'msm6258-oracle.cpp'), join(dir, 'okim6258.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/msm6258-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => ('command' in c ? `c ${c.command.toString(16)}` : `d ${c.data.toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s MSM6258 gives, for each run of checks/msm6258-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(RUNS.map(([, commands]) => sha256(mame(exe, commands))), MAME_HEARD);
});
