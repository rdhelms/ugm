// Checks of the Neo Geo's picture (machines/lspc2) that the evidence check checks/lspc2-mame.ts rests on and does not
// itself make: MAME's neogeo_spr.cpp, neogeo_v.cpp and resnet.cpp, and the part of its neogeo.cpp that gives the interrupts (BSD-3-Clause),
// fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with test/lspc2-oracle.cpp
// and test/lspc2-oracle/ (in place of MAME's framework) by the host's C++ compiler, give for each of the check's runs
// exactly the bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { keptLines, MAME_REVISION, MAME_SEEN, RUNS, type Command } from '../checks/lspc2-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/mame/neogeo/neogeo_spr.h', 'neogeo_spr.h', 'fd311bd7c74011d632d4dfe82e6caae5e93829ecd6246429c2c3ea415d22833b'],
  ['src/mame/neogeo/neogeo_spr.cpp', 'neogeo_spr.cpp', '4ebdb4c00809e3f3eb187563e4f12c251f23ed719d96b7c7347ff9c5ab9c99c4'],
  ['src/mame/neogeo/neogeo_v.cpp', 'neogeo_v.cpp', '960bf876020ada4d22ffbcf961db4df8b58f049beee5cb14c25c77f7090f4e29'],
  ['src/mame/neogeo/neogeo.cpp', 'neogeo.txt', '2183d8e7582b3507402161cd19ca3757beb8edafe998d8eeee545e8ffc0e8937'],
  ['src/emu/video/resnet.h', 'video/resnet.h', 'f46a0423b94a21823475a6a7072efbf36be5fb4f4ac89cf1dfbd014b7a861926'],
  ['src/emu/video/resnet.cpp', 'video/resnet.cpp', '127fe8e4d2559d1ccb7c12b44e4ac34f2ea6e00d868da9951c54fc87b1aea2f9'],
];

// The part of neogeo.cpp that gives the 68000's interrupts: from its first line about them to the next part's heading.
const INTERRUPTS: [string, string] = ['// The display counter is automatically reloaded', '/*************************************\n *\n *  Audio CPU interrupt generation'];

// MAME's picture, built into .cache once per revision, and the table of a shrunk sprite's lines that it reads; null when the
// host has no C++ compiler.
async function oracle(): Promise<{ exe: string; kept: string } | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-lspc2', MAME_REVISION);
  const exe = join(dir, 'lspc2-oracle');
  const kept = join(dir, 'kept-lines');
  if (existsSync(exe)) return { exe, kept };
  mkdirSync(join(dir, 'video'), { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  const driver = readFileSync(join(dir, 'neogeo.txt'), 'utf8');
  const [from, to] = INTERRUPTS.map((s) => driver.indexOf(s));
  assert.ok(from > 0 && to > from);
  writeFileSync(join(dir, 'interrupts.cpp'), `#include "neogeo.h"\n${driver.slice(from, to)}`);
  writeFileSync(kept, keptLines());
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'lspc2-oracle')}`, `-I${dir}`, '-o', exe, join(root, 'test', 'lspc2-oracle.cpp'),
    ...['neogeo_spr.cpp', 'neogeo_v.cpp', 'interrupts.cpp', 'video/resnet.cpp'].map((f) => join(dir, f))]);
  return { exe, kept };
}

const line = (c: Command): string => (typeof c === 'string' ? c : c.map((x) => (typeof x === 'number' ? x.toString(16) : x)).join(' '));

test('MAME\'s Neo Geo picture gives, for each run of checks/lspc2-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const built = await oracle();
  if (!built) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SEEN.length);
  RUNS.forEach(([name, commands], k) => {
    const got = execFileSync(built.exe, [built.kept], { input: `${commands.map(line).join('\n')}\n`, maxBuffer: 1 << 28 });
    assert.equal(sha256(new Uint8Array(got)), MAME_SEEN[k], name);
  });
});
