// Checks of the YM2151 (machines/ym2151) that the evidence check checks/ym2151-ymfm.ts rests on and does not itself
// make: ymfm's YM2151 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), whose sources at the check's revision are
// fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/ym2151-oracle.cpp by the host's C++ compiler, gives for each of the check's runs exactly the bytes whose
// SHA-256 the check records. Also checked: the ROM tables against their formulas, and the timers against the
// application manual's periods.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session, sha256 } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { heard, RUNS, YMFM_HEARD, YMFM_REVISION, type Command } from '../checks/ym2151-ymfm.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

const YMFM_FILES: [string, string][] = [
  ['LICENSE', '2d2e9213c170a9866c616fa85b6da993a6724e10befc61f468ed9bfb84c4691c'],
  ['src/ymfm.h', 'f5ab6fed63c8669abab8403e0e93132e1dad0ae4d8e4954e7836ab9e5b228405'],
  ['src/ymfm_fm.h', '1b27bfb7fa4963d7c54cb06fd9bf659450362d8ed496c6af7d487b068cac45c9'],
  ['src/ymfm_fm.ipp', '4fb7fe59d4494a19e9f9c7888eb644a63d86e109fdefb27a8117bf6a5f6ab4b9'],
  ['src/ymfm_opm.h', 'cab750257fe757cdab52fcf01917777c2b926ffa4c0aa2c8c9c714784e9aee7b'],
  ['src/ymfm_opm.cpp', '2235d57101d26cdd70d4021fd1f3b8116faeba6fd5efb2ca83ba3be1298b22dc'],
];

// ymfm's YM2151, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'ymfm-opm', YMFM_REVISION);
  const exe = join(dir, 'ym2151-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(join(dir, 'src'), { recursive: true });
  for (const [path, hash] of YMFM_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/aaronsgiles/ymfm/${YMFM_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `ymfm's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, path), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++14', `-I${join(dir, 'src')}`, '-o', exe, join(root, 'test', 'ym2151-oracle.cpp'), join(dir, 'src', 'ymfm_opm.cpp')]);
  return exe;
}

// What ymfm's YM2151 gives for a run, in the bytes that test/ym2151-oracle.cpp writes.
function ymfm(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0].toString(16)} ${c[1].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

const design = machineDesign('ym2151', 'ym2151');

test('the YM2151\'s ROM tables are the values of their formulas: -log2(sin((2i + 1) pi / 1024)) * 256 and 2^(i / 256) * 1024 - 1024, rounded', () => {
  const want = (f: (i: number) => number) => Array.from({ length: 256 }, (_, i) => BigInt(Math.round(f(i))));
  const values = (name: string) => [...(design.tables.find((t) => t.name.endsWith(name))?.values ?? [])];
  assert.deepEqual(values('LOGSIN'), want((i) => -Math.log2(Math.sin(((2 * i + 1) * Math.PI) / 1024)) * 256));
  assert.deepEqual(values('EXP'), want((i) => 2 ** (i / 256) * 1024 - 1024));
});

test('ymfm\'s YM2151 gives, for each run of checks/ym2151-ymfm.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  const got = RUNS.map(([, commands]) => sha256(ymfm(exe, commands)));
  assert.deepEqual(got, YMFM_HEARD);
});

// The status after each sample of a run.
const status = (commands: Command[]): number[] => {
  const b = heard(new Session(design, compiled), commands);
  return Array.from({ length: b.length / 5 }, (_, i) => b[5 * i + 4]);
};

test('the YM2151\'s timers overflow after 1024 less timer A\'s count samples and 16 x (256 less timer B\'s count) samples, as the application manual gives them, and set their flags and the interrupt', () => {
  // Timer A at count 1000 overflows after 24 samples.
  const a = status([[0x10, 1000 >> 2], [0x11, 1000 & 3], [0x14, 0x05], 30]);
  assert.equal(a.findIndex((s) => (s & 1) !== 0), 23);
  // Timer B at count 0xFC overflows after 4 x 16 = 64 samples, less the place of its free-running divider (0 here).
  const b = status([[0x12, 0xFC], [0x14, 0x0A], 70]);
  assert.equal(b.findIndex((s) => (s & 2) !== 0), 63);
  // Without its enable bit, a timer's overflow sets no flag; bit 4 clears timer A's flag.
  assert.ok(status([[0x10, 0xFF], [0x14, 0x01], 40]).every((s) => s === 0));
  assert.deepEqual(status([[0x10, 0xFF], [0x14, 0x05], 8, [0x14, 0x14], 1]).slice(-1), [0]);
});
