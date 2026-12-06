// Checks of the YM3812 (machines/ym3812) that the evidence check checks/ym3812-ymfm.ts rests on and does not itself
// make: ymfm's YM3812 (https://github.com/aaronsgiles/ymfm, BSD-3-Clause), whose sources at the check's revision are
// fetched at test time, pinned by SHA-256 and never stored in this repository, and compiled with
// test/ym3812-oracle.cpp by the host's C++ compiler, gives for each of the check's runs exactly the bytes whose
// SHA-256 the check records, and so for each run in card time, which the checks of the AdLib and the Sound Blaster
// give through each card's ports. Also checked: the ROM tables against their formulas, and the timers against the
// application manual's periods.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Session, sha256 } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { heard, inCardTime, RUNS, YMFM_CARD_HEARD, YMFM_HEARD, YMFM_REVISION, type Command } from '../checks/ym3812-ymfm.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

const YMFM_FILES: [string, string][] = [
  ['LICENSE', '2d2e9213c170a9866c616fa85b6da993a6724e10befc61f468ed9bfb84c4691c'],
  ['src/ymfm.h', 'f5ab6fed63c8669abab8403e0e93132e1dad0ae4d8e4954e7836ab9e5b228405'],
  ['src/ymfm_fm.h', '1b27bfb7fa4963d7c54cb06fd9bf659450362d8ed496c6af7d487b068cac45c9'],
  ['src/ymfm_fm.ipp', '4fb7fe59d4494a19e9f9c7888eb644a63d86e109fdefb27a8117bf6a5f6ab4b9'],
  ['src/ymfm_opl.h', 'b01d13720c61cf040d10a2e68ee3e002e4467b9c795978514d58be6245dcbda5'],
  ['src/ymfm_opl.cpp', 'e745673678d0de9733488427397e794d42348bb000dd45f6665d6f063963d517'],
  ['src/ymfm_adpcm.h', '5933691971493b853a9be443f6e6fd74f63869aa21225f66dd89fc20de20914d'],
  ['src/ymfm_adpcm.cpp', '74e5ded129ea7e532112e5b637d0a7bd4e127fd83331f1fac32011723051d4e0'],
  ['src/ymfm_pcm.h', 'd738b45f9406da413d29334ec062f217c42811af68ffa599ae4a2dc839cc2200'],
  ['src/ymfm_pcm.cpp', '3099d770b876dcdcb8a4c15df48fcc3475f22eca5a144b66581bfa7ebbf499ab'],
];

// ymfm's YM3812, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'ymfm', YMFM_REVISION);
  const exe = join(dir, 'ym3812-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(join(dir, 'src'), { recursive: true });
  for (const [path, hash] of YMFM_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/aaronsgiles/ymfm/${YMFM_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `ymfm's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, path), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++14', `-I${join(dir, 'src')}`, '-o', exe, join(root, 'test', 'ym3812-oracle.cpp'),
    ...['ymfm_opl.cpp', 'ymfm_adpcm.cpp', 'ymfm_pcm.cpp'].map((f) => join(dir, 'src', f))]);
  return exe;
}

// What ymfm's YM3812 gives for a run, in the bytes that test/ym3812-oracle.cpp writes.
function ymfm(exe: string, commands: Command[]): Uint8Array {
  const text = commands.map((c) => (typeof c === 'number' ? `s ${c}` : `w ${c[0].toString(16)} ${c[1].toString(16)}`)).join('\n');
  return new Uint8Array(execFileSync(exe, { input: `${text}\n`, maxBuffer: 1 << 28 }));
}

const design = machineDesign('ym3812', 'ym3812');

// The samples and status bytes UGM's YM3812 gives for a run.
function ugm(commands: Command[]): { level: Int16Array; status: Uint8Array } {
  const b = heard(new Session(design, compiled), commands);
  const n = b.length / 3;
  return {
    level: Int16Array.from({ length: n }, (_, i) => (b[3 * i] | (b[3 * i + 1] << 8)) << 16 >> 16),
    status: Uint8Array.from({ length: n }, (_, i) => b[3 * i + 2]),
  };
}

test('the ROM tables of Yamaha\'s FM operators (FM_LOGSIN, FM_EXP), which the YM3812, the YM2151 and the YM2612 share, are the values of their formulas: -log2(sin((2i + 1) pi / 1024)) * 256 and 2^(i / 256) * 1024 - 1024, rounded', () => {
  const want = (f: (i: number) => number) => Array.from({ length: 256 }, (_, i) => BigInt(Math.round(f(i))));
  const values = (name: string) => [...(design.tables.find((t) => t.name.endsWith(name))?.values ?? [])];
  assert.deepEqual(values('LOGSIN'), want((i) => -Math.log2(Math.sin(((2 * i + 1) * Math.PI) / 1024)) * 256));
  assert.deepEqual(values('EXP'), want((i) => 2 ** (i / 256) * 1024 - 1024));
});

test('ymfm\'s YM3812 gives, for each run of checks/ym3812-ymfm.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, YMFM_HEARD.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(ymfm(exe, commands)), YMFM_HEARD[k], name));
});

test('ymfm\'s YM3812 gives, for each run of checks/ym3812-ymfm.ts in card time, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, YMFM_CARD_HEARD.length);
  RUNS.forEach(([name, commands], k) => assert.equal(sha256(ymfm(exe, inCardTime(commands))), YMFM_CARD_HEARD[k], name));
});

test('the YM3812\'s timers overflow after 80 us (4 samples) times 256 less timer 1\'s count and 320 us (16 samples) times 256 less timer 2\'s, as the application manual gives them, and set their flags and the interrupt', () => {
  // Timer 1 at count 6 overflows after 250 x 4 = 1000 samples.
  const one = ugm([[0x02, 6], [0x04, 0x01], 1000]);
  assert.equal(one.status.findIndex((s) => (s & 0x40) !== 0), 999);
  assert.equal(one.status[999] & 0xE0, 0xC0);
  // Timer 2 at count 0xF0 overflows after 16 x 16 = 256 samples, less the place of its free-running divider.
  const two = ugm([[0x03, 0xF0], [0x04, 0x02], 300]);
  assert.equal(two.status.findIndex((s) => (s & 0x20) !== 0), 255);
  // Masked, a flag does not show and gives no interrupt; bit 7 clears the flags.
  assert.equal(ugm([[0x02, 0xFF], [0x04, 0x41], 10]).status.every((s) => (s & 0xE0) === 0), true);
  assert.deepEqual([...ugm([[0x02, 0xFF], [0x04, 0x01], 8, [0x04, 0x80], 1]).status.slice(-1)], [0x06]);
});
