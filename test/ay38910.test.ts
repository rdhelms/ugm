// Checks of the AY-3-8910 (machines/ay38910) that the evidence check checks/ay38910-mame.ts rests on and does not
// itself make: MAME's AY-3-8910 (src/devices/sound/ay8910.cpp, BSD-3-Clause), whose sources at the check's revision
// are fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/ay38910-oracle.cpp and test/ay38910-oracle/emu.h by the host's C++ compiler, gives for each of the check's runs
// exactly the bytes whose SHA-256 the check records; and built as its YM2149 (ym2149_device), the bytes the check
// records for the YM2149; and as its AY-3-8914 (ay8914_device), those it records for the AY-3-8914.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_HEARD, MAME_HEARD_14, MAME_HEARD_YM, MAME_REVISION, RUNS, RUNS_14, type Command } from '../checks/ay38910-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/sound/ay8910.h', 'ay8910.h', 'c5e070cd74a0cdd06e685cf5587a0e6483e5a3065922786aca79f84885840d7e'],
  ['src/devices/sound/ay8910.cpp', 'ay8910.cpp', '59258664c910ad6aa880b8e76f704610fa62ae725e5cb1289ec5f0793049b38f'],
];

// MAME's AY-3-8910, or the chip that a macro of test/ay38910-oracle.cpp names, built into .cache once per revision; null
// when the host has no C++ compiler.
async function oracle(chip?: 'UGM_YM2149' | 'UGM_AY8914'): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-ay8910', MAME_REVISION);
  const exe = join(dir, chip ? `${chip}-oracle` : 'ay38910-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', ...(chip ? [`-D${chip}`] : []), `-I${join(root, 'test', 'ay38910-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'ay38910-oracle.cpp'), join(dir, 'ay8910.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/ay38910-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => (typeof c === 'number' ? `s ${c}` : c[0] === 'r' ? 'r' : `${c[0]} ${c[1].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s AY-3-8910 gives, for each run of checks/ay38910-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_HEARD.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_HEARD[k], name));
});

test('MAME\'s YM2149 gives, for each run of checks/ay38910-mame.ts, the bytes whose SHA-256 the check records for the YM2149', async (t) => {
  const exe = await oracle('UGM_YM2149');
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_HEARD_YM.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_HEARD_YM[k], name));
});

test('MAME\'s AY-3-8914 gives, for each run of checks/ay38910-mame.ts for it, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle('UGM_AY8914');
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS_14.length, MAME_HEARD_14.length);
  RUNS_14.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_HEARD_14[k], name));
});
