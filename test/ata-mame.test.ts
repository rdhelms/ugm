// Checks of the ATA disk (machines/ata) that the evidence check checks/ata-mame.ts rests on and does not itself make:
// MAME's ATA hard disk (src/devices/machine/atahle.cpp and atastorage.cpp, BSD-3-Clause), whose sources at the check's
// revision are fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/ata-oracle.cpp and the headers in test/ata-oracle by the host's C++ compiler, gives for each of the check's runs
// exactly the lines whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_SAW, MAME_REVISION, RUNS, type Command } from '../checks/ata-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/machine/atahle.h', 'atahle.h', '3eeab2455ab5b17f3a66ca6faa98af67e76894e2263d5e6cc1cafe1db3152265'],
  ['src/devices/machine/atahle.cpp', 'atahle.cpp', '38ced624a1dfb32b4fc9151351c84049b9df1fedbff79b3b67a61d96f2a482d8'],
  ['src/devices/machine/atastorage.h', 'atastorage.h', '1b7c689586a7052b72dc9793de93e3f155e495c2d5604ebb4ae558b6b157a3f6'],
  ['src/devices/machine/atastorage.cpp', 'atastorage.cpp', '136de341ba068383f5e81787cde4068819d9a9fa931229ee3692a46766aa2416'],
];

// MAME's drive, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-ata', MAME_REVISION);
  const exe = join(dir, 'ata-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'ata-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'ata-oracle.cpp'), join(dir, 'atahle.cpp'), join(dir, 'atastorage.cpp')]);
  return exe;
}

// What MAME's drive gives for a run, in the lines that test/ata-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => c.map((x) => (typeof x === 'number' ? x.toString(16) : x)).join(' ')).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s ATA hard disk gives, for each run of checks/ata-mame.ts, the lines whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SAW.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_SAW[k], name));
});
