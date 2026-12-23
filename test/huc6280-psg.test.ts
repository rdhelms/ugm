// Checks of the HuC6280's sound generator (machines/huc6280/psg.ugm) that the evidence check
// checks/huc6280-psg-mame.ts rests on and does not itself make: MAME's (src/devices/sound/c6280.cpp, BSD-3-Clause),
// whose sources at the check's revision are fetched at test time, pinned by SHA-256 and never stored in this
// repository, and compiled with test/huc6280-psg-oracle.cpp and test/ay38910-oracle/emu.h by the host's C++ compiler,
// gives for each of the check's runs exactly the bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_HEARD, MAME_REVISION, RUNS, type Command } from '../checks/huc6280-psg-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/sound/c6280.h', 'c6280.h', 'ddcccb13cf01db203effb13ffd18ec17f08da707f365ff81851003c82f3d81a7'],
  ['src/devices/sound/c6280.cpp', 'c6280.cpp', '42b18bbe98e0d85695a52155d2295ee4dfb9d0d1180f4eccfb8f26f9dc1abb9f'],
];

// MAME's generator, built into .cache once per revision; null when the host has no C++ compiler.
export async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-c6280', MAME_REVISION);
  const exe = join(dir, 'huc6280-psg-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'ay38910-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'huc6280-psg-oracle.cpp'), join(dir, 'c6280.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/huc6280-psg-oracle.cpp writes.
export function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0].toString(16)} ${c[1].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s HuC6280 sound generator gives, for each run of checks/huc6280-psg-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_HEARD.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_HEARD[k], name));
});
