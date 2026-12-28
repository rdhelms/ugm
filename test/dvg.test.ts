// Checks of the Digital Vector Generator (machines/dvg) that the evidence check checks/dvg-mame.ts rests on and does not itself make: MAME's (src/devices/video/avgdvg.cpp, BSD-3-Clause), whose sources at the check's revision are
// fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with test/dvg-oracle.cpp and test/dvg-oracle/emu.h by the host's C++ compiler, gives for each of the check's runs exactly the bytes
// whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_GAVE, MAME_REVISION, RUNS, type DvgRun } from '../checks/dvg-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/video/avgdvg.h', 'avgdvg.h', '9bfff101472968db2a002bd8b1d7835d0597fc1464a9f2fb15cc17fd927da523'],
  ['src/devices/video/avgdvg.cpp', 'avgdvg.cpp', 'd6e974ce0868fcee17f6844c968f35ba196a6ed436969b48bc45fd30daf73b48'],
];
// The headers that those include besides emu.h, in whose place test/dvg-oracle/emu.h stands too.
const EMPTY = ['screen.h', 'video/vector.h'];

// MAME's generator, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-dvg', MAME_REVISION);
  const exe = join(dir, 'dvg-oracle');
  if (existsSync(exe)) return exe;
  for (const name of EMPTY) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), '');
  }
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'dvg-oracle')}`, `-I${dir}`, '-o', exe, join(root, 'test', 'dvg-oracle.cpp'), join(dir, 'avgdvg.cpp')]);
  return exe;
}

// What MAME's generator gives for a run, in the bytes that test/dvg-oracle.cpp writes.
const mame = (exe: string, run: DvgRun): Uint8Array =>
  new Uint8Array(execFileSync(exe, { input: new Uint8Array([...run.prom, ...run.memory, ...new Uint8Array(Uint32Array.of(run.turns).buffer)]), maxBuffer: 1 << 28 }));

test('MAME\'s generator gives, for each run of checks/dvg-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_GAVE.length);
  RUNS.forEach((run, k) => assert.equal(sha256(mame(exe, run)), MAME_GAVE[k], run.name));
});
