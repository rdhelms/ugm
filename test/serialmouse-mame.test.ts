// Checks of the Microsoft serial mouse (machines/serialmouse) that the evidence check checks/serialmouse-mame.ts rests
// on and does not itself make: MAME's Microsoft serial mouse (src/devices/bus/rs232/hlemouse.cpp) and serial interface
// (src/emu/diserial.cpp), BSD-3-Clause, whose sources at the check's revision are fetched at test time, pinned by
// SHA-256 and never stored in this repository, and compiled with test/serialmouse-oracle.cpp and
// test/serialmouse-oracle/emu.h and rs232.h by the host's C++ compiler, give for each of the check's runs exactly the
// lines whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_SAW, MAME_REVISION, RUNS, type Command } from '../checks/serialmouse-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/bus/rs232/hlemouse.h', 'hlemouse.h', '5eb2de7aad0bec0c88334c5a4fc5f28089fcac8592f93e875f377762a10c1047'],
  ['src/devices/bus/rs232/hlemouse.cpp', 'hlemouse.cpp', '8c6ab81a0066a2f5d370b3af7ce900e2bae8bf68abfac3ebd1bc4db2253e0c8d'],
  ['src/emu/diserial.h', 'diserial.h', '92c5c9b785682953bb7b651d6a84e02c6eda30f67293cffaa8239028fd1f3753'],
  ['src/emu/diserial.cpp', 'diserial.cpp', 'ef811807e7c6772488e03e1cb97becb2610961f6a1acfba7888f5ab49c866042'],
];

// MAME's mouse, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-hlemouse', MAME_REVISION);
  const exe = join(dir, 'serialmouse-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'serialmouse-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'serialmouse-oracle.cpp'), join(dir, 'hlemouse.cpp'), join(dir, 'diserial.cpp')]);
  return exe;
}

// What MAME's mouse gives for a run, in the lines that test/serialmouse-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => c.map((x) => (typeof x === 'number' ? x.toString(16) : x)).join(' ')).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s Microsoft serial mouse gives, for each run of checks/serialmouse-mame.ts, the lines whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SAW.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(mame(exe, commands)), MAME_SAW[k], name));
});
