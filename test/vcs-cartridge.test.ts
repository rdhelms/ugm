// Checks of the 2600's cartridges and the DPC that the evidence checks of checks/vcs-cartridge-mame.ts rest on and do
// not themselves make: MAME's Atari 2600 cartridges (src/devices/bus/vcs/rom.cpp and dpc.cpp, BSD-3-Clause), whose
// sources at the checks' revision are fetched at test time, pinned by SHA-256 and never stored in this repository, and
// compiled with test/vcs-cartridge-oracle.cpp and test/vcs-cartridge-oracle/ (in place of MAME's framework) by the
// host's C++ compiler, give for each of the checks' runs exactly the bytes whose SHA-256 the checks record.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { CART_RUNS, DPC_RUNS, MAME_CART_SEEN, MAME_DPC_SEEN, MAME_REVISION, dpcRomOf, dpcRunOf, romOf, runOf, type Command } from '../checks/vcs-cartridge-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/bus/vcs/rom.h', 'rom.h', '4c5b70ac2f1c9e0cfa209c537c6d01cb6082a19942c9fe99b5e58887d564e787'],
  ['src/devices/bus/vcs/rom.cpp', 'rom.cpp', '7a9c728798f95d2dc6e3edd8f4bb273a06425ef460de37d59f4d9baae119ccd8'],
  ['src/devices/bus/vcs/dpc.h', 'dpc.h', '40a060062dc4b78aa2f7ca1e036b730644554f7bceba85eb7114b288f57b8741'],
  ['src/devices/bus/vcs/dpc.cpp', 'dpc.cpp', 'de81566e5e71628f5b379d88f7a53653236ea9dbc7df77b53f6fb8caad8ef6f7'],
];

// MAME's cartridges, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-vcs', MAME_REVISION);
  const exe = join(dir, 'vcs-cartridge-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'vcs-cartridge-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'vcs-cartridge-oracle.cpp'), join(dir, 'rom.cpp'), join(dir, 'dpc.cpp')]);
  return exe;
}

// What MAME's code reads in a run, in the bytes that test/vcs-cartridge-oracle.cpp writes.
function mame(exe: string, kind: string, rom: Uint8Array, run: Command[]): Uint8Array {
  const file = join(root, '.cache', 'mame-vcs', MAME_REVISION, 'rom.bin');
  writeFileSync(file, rom);
  const text = run.map((c) => (c === 'o' ? 'o' : c[0] === 'r' ? `r ${c[1].toString(16)}` : `${c[0]} ${c[1].toString(16)} ${c[2].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, [kind, file], { input: `${text}\n`, maxBuffer: 1 << 26 }));
}

test('MAME\'s 2600 cartridges and DPC give, for each run of checks/vcs-cartridge-mame.ts, the bytes whose SHA-256 the checks record', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(CART_RUNS.length, MAME_CART_SEEN.length);
  assert.equal(DPC_RUNS.length, MAME_DPC_SEEN.length);
  CART_RUNS.forEach(([name, scheme, seed], k) => assert.equal(sha256(mame(exe, scheme.kind, romOf(scheme, seed), runOf(scheme, seed))), MAME_CART_SEEN[k], name));
  DPC_RUNS.forEach(([name, seed], k) => assert.equal(sha256(mame(exe, 'chip', dpcRomOf(seed), dpcRunOf(seed))), MAME_DPC_SEEN[k], `the DPC, ${name}`));
});
