// Checks of the Sega 315-5124 (machines/sega315-5124) that the evidence check checks/sega315-5124-mame.ts rests on and
// does not itself make: MAME's 315-5124 (src/devices/video/315_5124.cpp, BSD-3-Clause, which includes MAME's
// sn76496.h and needs its sn76496.cpp), whose sources at the check's revision are fetched at test time, pinned by
// SHA-256 and never stored in this repository, and compiled with test/sega315-5124-oracle.cpp and
// test/sega315-5124-oracle/ (in place of MAME's framework) by the host's C++ compiler, gives for each of the check's
// runs exactly the bytes whose SHA-256 the check records; and MAME's sega315_5313_mode4_device, in the same file, gives
// for each run of checks/sega315-5313-mode4-mame.ts the bytes whose SHA-256 that check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_REVISION, MAME_SEEN, RUNS, type Command } from '../checks/sega315-5124-mame.ts';
import { MAME_SEEN as MODE4_SEEN } from '../checks/sega315-5313-mode4-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/sound/sn76496.h', 'sound/sn76496.h', 'fef22da48cecca12eed6b6799df0a84bf4807f60cb9319a0675e98953b081ed9'],
  ['src/devices/sound/sn76496.cpp', 'sound/sn76496.cpp', 'bc1fe2de3e4e043e1f8438069f99b337a171c77dc013960dee95da7d0bb0a2fb'],
  ['src/devices/video/315_5124.h', '315_5124.h', '59ab3f62a528bdcd47fee40e755c62bd511fc7c9b9a608f5faf3bf739d93166a'],
  ['src/devices/video/315_5124.cpp', '315_5124.cpp', '7d20f6371c710df7f6078615409f8d876cf313c2b58fbc20b07da1747566421b'],
];

// MAME's 315-5124, built into .cache once per revision and driver; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const driver = sha256(readFileSync(join(root, 'test', 'sega315-5124-oracle.cpp'))).slice(0, 16);
  const dir = join(root, '.cache', 'mame-315-5124', `${MAME_REVISION}-${driver}`);
  const exe = join(dir, 'sega315-5124-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(join(dir, 'sound'), { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  const part = `${exe}.${process.pid}`; // the tests of this file may run at the same time
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'sega315-5124-oracle')}`, `-I${dir}`, '-o', part,
    join(root, 'test', 'sega315-5124-oracle.cpp'), join(dir, '315_5124.cpp'), join(dir, 'sound', 'sn76496.cpp')]);
  renameSync(part, exe);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/sega315-5124-oracle.cpp writes.
function mame(exe: string, commands: Command[], args: string[] = []): Uint8Array {
  const text = commands.map((c) => (c === 'f' || c === 's' ? c : c[0] === 'r' || c[0] === 'x' ? `${c[0]} ${c[1]}` : `w ${c[0]} ${c[1].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, args, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s 315-5124 gives, for each run of checks/sega315-5124-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SEEN.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_SEEN[k], name));
});

test('MAME\'s sega315_5313_mode4_device gives, for each run of checks/sega315-5313-mode4-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MODE4_SEEN.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands, ['5313'])), MODE4_SEEN[k], name));
});
