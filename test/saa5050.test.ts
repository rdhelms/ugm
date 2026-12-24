// Checks of the SAA5050 (machines/saa5050) that the evidence check checks/saa5050-mame.ts rests on and does not itself make:
// MAME's (src/devices/video/saa5050.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at test time,
// pinned by SHA-256 and never stored in this repository, and compiled with test/saa5050-oracle.cpp and
// test/saa5050-oracle/emu.h by the host's C++ compiler, gives for each of the check's pages exactly the dots whose SHA-256
// the check records, with the characters of the description in the place of its ROM.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { FILES, MAME_REVISION, MAME_SHOWN, PAGES } from '../checks/saa5050-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/video/saa5050.h', 'saa5050.h', 'c09333f61ffc25d22bc15ae265917ba8c75d166ce0a555f0426a27f7df7edc91'],
  ['src/devices/video/saa5050.cpp', 'saa5050.cpp', 'a40c2ddb26f107b5625991839902bf3b9970f0cfa3bbb79c235b27a5663e9408'],
];

// MAME's chip, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-saa5050', MAME_REVISION);
  const exe = join(dir, 'saa5050-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'saa5050-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'saa5050-oracle.cpp'), join(dir, 'saa5050.cpp')]);
  return exe;
}

test('MAME\'s SAA5050 shows, for each page of checks/saa5050-mame.ts, the dots whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  const text = readFileSync(join(root, FILES[0]), 'utf8');
  const glyphs = [...text.match(/const GLYPHS: u5\[960\] = \[([^\]]*)\]/)![1].matchAll(/0x[0-9A-F]+|\d+/g)].map((m) => Number(m[0]));
  assert.equal(glyphs.length, 960);
  assert.equal(PAGES.length, MAME_SHOWN.length);
  PAGES.forEach(([name, p], k) => {
    const dots = execFileSync(exe, [String(p.fields)], { input: Uint8Array.from([...glyphs, ...p.codes]), maxBuffer: 1 << 28 });
    assert.equal(sha256(new Uint8Array(dots)), MAME_SHOWN[k], name);
  });
});
