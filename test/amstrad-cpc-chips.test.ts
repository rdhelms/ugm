// The check that the evidence check checks/amstrad-cpc-chips.ts rests on and does not itself make: the CPC 6128 of
// floooh/chips (zlib), whose files at the check's revision are fetched at test time, pinned by SHA-256 and never stored in
// this repository, and compiled with test/amstrad-cpc-chips-oracle.c by the host's C compiler, gives for each of the
// check's runs exactly the lines whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { CHIPS_REVISION, CHIPS_SAW, diskRom, firmware, LEAD, RUNS, SAMPLE } from '../checks/amstrad-cpc-chips.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const CHIPS_FILES: [string, string][] = [
  ['LICENSE', '0c692ece632a8ec6d2a566c9234fdabda655644e6abc70027da9ff7c35e48634'],
  ['chips/chips_common.h', 'f5992674dc6ddecd88a19b146d2259ba1142e4d2fce9b0620b14c7783965bb7b'],
  ['chips/z80.h', '6ca70ffd91b1bdbaf00f7a41e7092b326145fd1c95dcdd7bb01183370de734f3'],
  ['chips/ay38910.h', '17d88a078d197f8fcfa9b3db5881aba01a6e861f0ac1c477045eb3eca4a4afb8'],
  ['chips/i8255.h', 'c22705b2d8352e8541120d8407584fd0933a7810403a0bcb95c08d55988120be'],
  ['chips/mc6845.h', '8e4ff622888cfda92ce4357fb5b65933c2a33215bd3ab14115db1faefc7e3c3e'],
  ['chips/am40010.h', 'bc753eabbc6fb16f9a08b0599de7deef02e38cf19413ce03f8c742fd3f5ffd78'],
  ['chips/upd765.h', '54ab556274c5f2fa48c1b0817f2bb9dab9dd9ac5d7df750c2abb13d32a160843'],
  ['chips/mem.h', '451a9c9c0545bfe724a164f655df2f255e4741bba1d7e0e7e980af865e9fbb49'],
  ['chips/kbd.h', '18f16af06fa483eebb1a7f6fdcac6299ef6b025198f8623e5b1a2de00218c364'],
  ['chips/clk.h', '17b8791dbfcbe9d17203ea0b481f7674a8a3558cf4546c3196b6fb6e2736dcd1'],
  ['chips/fdd.h', '624b914f7cc550f9cb0996b882afbb445ee1486590335e013f046ff42161576d'],
  ['chips/fdd_cpc.h', '49ebc30a56b288d9bb7f56e56923a7c3fe2866f5e7a78af4f16d272e2712560e'],
  ['systems/cpc.h', 'b629b65402df6b44a1eac7d34136163b0551157d0a5edbc28ae110212a915017'],
];
// The line that the check's oracle leaves out, where an interrupt is acknowledged (checks/amstrad-cpc-chips.ts).
const LEFT_OUT = '        ga->seq_tick_count = 0;\n';

// floooh/chips' CPC, built into .cache once per revision; null when the host has no C compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('cc', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'chips-cpc', CHIPS_REVISION);
  const exe = join(dir, 'cpc-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  for (const [path, hash] of CHIPS_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/floooh/chips/${CHIPS_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `floooh/chips' ${path} at the revision this check was written for`);
    if (!path.endsWith('am40010.h')) {
      writeFileSync(join(dir, path.split('/').at(-1)!), bytes);
      continue;
    }
    const parts = new TextDecoder().decode(bytes).split(LEFT_OUT);
    assert.equal(parts.length, 2, 'the line to leave out is there once');
    writeFileSync(join(dir, 'am40010.h'), parts.join(''));
  }
  execFileSync('cc', ['-O2', '-w', `-I${dir}`, '-o', exe, join(root, 'test', 'amstrad-cpc-chips-oracle.c')]);
  return exe;
}

test('floooh/chips\' CPC 6128 gives, for each run of checks/amstrad-cpc-chips.ts, the lines whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C compiler');
  assert.equal(RUNS.length, CHIPS_SAW.length);
  const dir = mkdtempSync(join(tmpdir(), 'ugm-cpc-'));
  try {
    writeFileSync(join(dir, 'disk_rom'), diskRom());
    RUNS.forEach((run, k) => {
      writeFileSync(join(dir, 'firmware'), firmware(run));
      const args = [join(dir, 'firmware'), join(dir, 'disk_rom'), run.samples, LEAD, SAMPLE, ...(run.keys ?? []).flat()];
      assert.equal(sha256(new Uint8Array(execFileSync(exe, args.map(String)))), CHIPS_SAW[k], run.name);
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
});
