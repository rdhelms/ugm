// Checks of the AY-3-8910 (machines/ay38910) that the evidence check checks/ay38910-mame.ts rests on and does not
// itself make: MAME's AY-3-8910 (src/devices/sound/ay8910.cpp, BSD-3-Clause), whose sources at the check's revision
// are fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/ay38910-oracle.cpp and test/ay38910-oracle/emu.h by the host's C++ compiler, gives for each of the check's runs
// exactly the bytes whose SHA-256 the check records; and built as its YM2149 (ym2149_device), the bytes the check
// records for the YM2149; and as its AY-3-8914 (ay8914_device), those it records for the AY-3-8914. With the three
// outputs of the first two connected to one load, MAME's device also gives the volume of the port `joined`, within 10 of
// its 32766 steps.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { elaborate, Session, sha256 } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { FILES_YM, heard, MAME_HEARD, MAME_HEARD_14, MAME_HEARD_YM, MAME_REVISION, RUNS, RUNS_14, type Command } from '../checks/ay38910-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/sound/ay8910.h', 'ay8910.h', 'c5e070cd74a0cdd06e685cf5587a0e6483e5a3065922786aca79f84885840d7e'],
  ['src/devices/sound/ay8910.cpp', 'ay8910.cpp', '59258664c910ad6aa880b8e76f704610fa62ae725e5cb1289ec5f0793049b38f'],
];

// MAME's AY-3-8910, or the chip that a macro of test/ay38910-oracle.cpp names, built into .cache once per revision and
// per version of the driver; null when the host has no C++ compiler.
async function oracle(chip?: 'UGM_YM2149' | 'UGM_AY8914'): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-ay8910', MAME_REVISION);
  const driver = join(root, 'test', 'ay38910-oracle.cpp');
  const exe = join(dir, `${chip ?? 'ay38910'}-oracle-${sha256(readFileSync(driver)).slice(0, 12)}`);
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', ...(chip ? [`-D${chip}`] : []), `-I${join(root, 'test', 'ay38910-oracle')}`, `-I${dir}`, '-o', exe,
    driver, join(dir, 'ay8910.cpp')]);
  return exe;
}

// What MAME's device gives for a run, in the bytes that test/ay38910-oracle.cpp writes.
function mame(exe: string, commands: Command[], ...args: string[]): Uint8Array {
  const text = commands.map((c) => (typeof c === 'number' ? `s ${c}` : c[0] === 'r' ? 'r' : `${c[0]} ${c[1].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, args, { input: `${text}\n`, maxBuffer: 1 << 28 }));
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

for (const ym of [false, true]) {
  const chip = ym ? 'ym2149' : 'ay38910';
  test(`the port joined of ${chip} gives the volume that MAME's device gives with its three outputs connected to one load`, async (t) => {
    const exe = await oracle(ym ? 'UGM_YM2149' : undefined);
    if (!exe) return t.skip('this host has no C++ compiler');
    const sources = FILES_YM.map((file) => ({ file, text: readFileSync(join(root, file), 'utf8') }));
    const design = elaborate(sources, chip);
    for (const [name, commands] of RUNS) {
      // The runs' reads give a byte each, whose places in the two outputs would differ: they are left out.
      const run = commands.filter((c) => typeof c === 'number' || c[0] !== 'r');
      const theirs = mame(exe, run, 'joined'), ours = heard(new Session(design, wasm), run, ['joined']);
      assert.equal(ours.length, theirs.length, name);
      const at = (b: Uint8Array, k: number): number => ((b[k] | b[k + 1] << 8) << 16) >> 16;
      for (let k = 0; k < ours.length; k += 2) {
        assert.ok(Math.abs(at(ours, k) - at(theirs, k)) <= 10, `${name}, step ${k / 2}: ${at(ours, k)}, MAME's ${at(theirs, k)}`);
      }
    }
  });
}
