// Checks of the ATAPI CD-ROM drive (machines/atapi) that the evidence check checks/atapi-mame.ts rests on and does not
// itself make: MAME's ATAPI CD-ROM drive (BSD-3-Clause), whose sources at the check's revision are fetched at test time,
// pinned by SHA-256 and never stored in this repository, and compiled with test/atapi-oracle.cpp and the headers in
// test/ata-oracle by the host's C++ compiler, gives for each of the check's runs exactly the lines whose SHA-256 the check
// records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { DISCS, MAME_SAW, MAME_REVISION, RUNS, type Command } from '../checks/atapi-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

// MAME's files, each below src/devices but for the licence.
const MAME_FILES: [string, string][] = [
  ['docs/legal/BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/machine/atahle.h', '3eeab2455ab5b17f3a66ca6faa98af67e76894e2263d5e6cc1cafe1db3152265'],
  ['src/devices/machine/atahle.cpp', '38ced624a1dfb32b4fc9151351c84049b9df1fedbff79b3b67a61d96f2a482d8'],
  ['src/devices/machine/t10spc.h', 'de257f165b50fbb66beca38649701874799a4557df7839eca031ec533303c6a2'],
  ['src/devices/machine/t10spc.cpp', '3ce12ab8516ccb57c4ed0984cf26660ab677352723e55b4621389daf13e17bfa'],
  ['src/devices/machine/t10mmc.h', '5011acdfa92562bacfaf8dade40eeccc809ddda602886494468b8b82e02e2579'],
  ['src/devices/machine/t10mmc.cpp', 'b42ba3959486d123129dd51a55ddbc991fd88a204aed0abc64d2dde1a81b22a2'],
  ['src/devices/sound/cdda.h', 'fb5d8ff89b1e64592ad35bbe438f16b87049ee4cc269051f7f9aaa9c0ced376e'],
  ['src/devices/sound/cdda.cpp', '31a225f83925dda30d36d98dd6ef87c5c883e2984eebeb01c4f59367a85cee80'],
  ['src/devices/bus/ata/atapihle.h', '36e45ec89bae0976adaf5f6695877ab822320682a90226ca6d185e9d0a539579'],
  ['src/devices/bus/ata/atapihle.cpp', '5411126d474d56dc36c1dfb61c77ba7ae636df7990ae48dad84865b4b2f89214'],
  ['src/devices/bus/ata/atapicdr.h', '094c514c30bed639ddd095a9eaf295e2e3145b11ab988f77cbe792d3eaac04b7'],
  ['src/devices/bus/ata/atapicdr.cpp', 'cea76c5d8994554727982090aaed8f4407168d6d7add3fff0b6f1605f7202e87'],
];

// MAME's drive, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-atapi', MAME_REVISION);
  const exe = join(dir, 'atapi-oracle');
  if (existsSync(exe)) return exe;
  for (const [path, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'ata-oracle')}`, `-I${join(dir, 'src', 'devices')}`, '-o', exe,
    join(root, 'test', 'atapi-oracle.cpp'), ...MAME_FILES.map(([path]) => path).filter((p) => p.endsWith('.cpp')).map((p) => join(dir, p))]);
  return exe;
}

// What MAME's drive gives for a run, in the lines that test/atapi-oracle.cpp writes.
function mame(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => c.map((x) => (typeof x === 'number' ? x.toString(16) : x)).join(' ')).join('\n');
  const discs = DISCS.map((tracks) => tracks.map((t) => t.join(':')).join(','));
  return new Uint8Array(execFileSync(exe, discs, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

test('MAME\'s ATAPI CD-ROM drive gives, for each run of checks/atapi-mame.ts, the lines whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.deepEqual(RUNS.map(([name, commands]) => [name, sha256(mame(exe, commands))]), RUNS.map(([name], k) => [name, MAME_SAW[k]]));
});
