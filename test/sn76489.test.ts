// Checks of the SN76489 (machines/sn76489) that the evidence check checks/sn76489-mame.ts rests on and does not
// itself make: MAME's SN76496 family (src/devices/sound/sn76496.cpp, BSD-3-Clause), whose sources at the check's
// revision are fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/sn76489-oracle.cpp and test/sn76489-oracle/emu.h by the host's C++ compiler, gives for each of the check's
// runs, in each variant, exactly the bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_HEARD, MAME_REVISION, RUNS, VARIANTS, type Command } from '../checks/sn76489-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/sound/sn76496.h', 'sn76496.h', 'fef22da48cecca12eed6b6799df0a84bf4807f60cb9319a0675e98953b081ed9'],
  ['src/devices/sound/sn76496.cpp', 'sn76496.cpp', 'bc1fe2de3e4e043e1f8438069f99b337a171c77dc013960dee95da7d0bb0a2fb'],
];

// MAME's SN76496 family, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-sn76496', MAME_REVISION);
  const exe = join(dir, 'sn76489-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'sn76489-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'sn76489-oracle.cpp'), join(dir, 'sn76496.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/sn76489-oracle.cpp writes.
function mame(exe: string, variant: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, [variant], { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s SN76496 family gives, for each run of checks/sn76489-mame.ts in each variant, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  for (const v of VARIANTS) {
    assert.equal(RUNS.length, MAME_HEARD[v.mame].length);
    RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, v.mame, commands)), MAME_HEARD[v.mame][k], `${v.mame}: ${name}`));
  }
});
