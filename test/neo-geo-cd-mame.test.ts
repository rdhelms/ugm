// Checks of the Neo Geo CD (machines/neo-geo/cd.ugm) that the evidence check checks/neo-geo-cd-mame.ts rests on and does not itself
// make: MAME's megacdcd.cpp, and the parts of its neogeocd.cpp that have the registers, the copying and the interrupts (BSD-3-Clause),
// fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with test/neo-geo-cd-mame-oracle.cpp and
// test/neo-geo-cd-mame-oracle/ (in place of MAME's framework) by the host's C++ compiler, give for each of the check's runs exactly
// the bytes whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_REVISION, MAME_SAW, RUNS, TRACKS, type Command } from '../checks/neo-geo-cd-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/mame/shared/megacdcd.h', 'megacdcd.h', '9bcbfe88a4c0b7d564684a7b3a1c77faf63a72b1f5c5d967ffbdd2472ee49ebe'],
  ['src/mame/shared/megacdcd.cpp', 'megacdcd.cpp', '5d127ef91fc1efa07699783594351ed901b16e0e12a61bdceb63e9ce1b504e22'],
  ['src/mame/neogeo/neogeocd.cpp', 'neogeocd.txt', 'a0c9b0b61da418d3f581b20085619b3cf37a80d389d3c8dab6897017cffb1cea'],
];

// The parts of neogeocd.cpp, each from its first words to the words after it, and the words that end the class that the first leaves open.
const PARTS: [string, string, string][] = [
  ['#define NEOCD_REGION_ASIA', 'protected:\n\tvirtual void machine_start()', '\n\tint32_t SekIdle(int32_t nCycles);\n};\n'],
  ['/*************************************\n *\n *  System control register', '/*************************************\n *\n *  Machine initialization', ''],
  ['uint8_t ngcd_state::cdc_irq_ack()\n', 'uint32_t ngcd_state::screen_update(', ''],
];

// MAME's Neo Geo CD, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-neo-geo-cd', MAME_REVISION);
  const exe = join(dir, 'neo-geo-cd-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  await Promise.all(MAME_FILES.map(async ([path, name, hash]) => {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }));
  const driver = readFileSync(join(dir, 'neogeocd.txt'), 'utf8');
  writeFileSync(join(dir, 'neogeocd-parts.h'), PARTS.map(([first, after, end]) => {
    const from = driver.indexOf(first);
    const to = driver.indexOf(after, from);
    assert.ok(from > 0 && to > from, first);
    return driver.slice(from, to) + end;
  }).join('\n'));
  execFileSync('c++', ['-O1', '-std=c++17', '-w', `-I${join(root, 'test', 'neo-geo-cd-mame-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'neo-geo-cd-mame-oracle.cpp'), join(dir, 'megacdcd.cpp')]);
  return exe;
}

const line = (c: Command): string => (typeof c === 'string' ? c : c.map((x) => (typeof x === 'number' ? x.toString(16) : x)).join(' '));

test('MAME\'s Neo Geo CD gives, for each run of checks/neo-geo-cd-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SAW.length);
  RUNS.forEach(({ name, commands }, k) => {
    const got = execFileSync(exe, TRACKS.map(({ sectors, data }) => `${sectors}${data ? 'd' : 'a'}`), { input: `${commands.map(line).join('\n')}\n`, maxBuffer: 1 << 26 });
    assert.equal(sha256(new Uint8Array(got)), MAME_SAW[k], name);
  });
});
