// ymfm (https://github.com/aaronsgiles/ymfm, BSD-3-Clause, Aaron Giles) as a reference for the checks of Yamaha's sound
// chips: its sources at one revision, fetched at test time, pinned by SHA-256 and never stored in this repository,
// compiled by the host's C++ compiler with one of UGM's drivers (test/<chip>-oracle.cpp).

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { YMFM_REVISION } from '../checks/ym3812-ymfm.ts';
import { lengths } from '../checks/ym2608-ymfm.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

// The SHA-256 of each file that some chip's build reads, at YMFM_REVISION.
const FILES: Record<string, string> = {
  'LICENSE': '2d2e9213c170a9866c616fa85b6da993a6724e10befc61f468ed9bfb84c4691c',
  'src/ymfm.h': 'f5ab6fed63c8669abab8403e0e93132e1dad0ae4d8e4954e7836ab9e5b228405',
  'src/ymfm_fm.h': '1b27bfb7fa4963d7c54cb06fd9bf659450362d8ed496c6af7d487b068cac45c9',
  'src/ymfm_fm.ipp': '4fb7fe59d4494a19e9f9c7888eb644a63d86e109fdefb27a8117bf6a5f6ab4b9',
  'src/ymfm_adpcm.h': '5933691971493b853a9be443f6e6fd74f63869aa21225f66dd89fc20de20914d',
  'src/ymfm_adpcm.cpp': '74e5ded129ea7e532112e5b637d0a7bd4e127fd83331f1fac32011723051d4e0',
  'src/ymfm_opl.h': 'b01d13720c61cf040d10a2e68ee3e002e4467b9c795978514d58be6245dcbda5',
  'src/ymfm_opl.cpp': 'e745673678d0de9733488427397e794d42348bb000dd45f6665d6f063963d517',
  'src/ymfm_opm.h': 'cab750257fe757cdab52fcf01917777c2b926ffa4c0aa2c8c9c714784e9aee7b',
  'src/ymfm_opm.cpp': '2235d57101d26cdd70d4021fd1f3b8116faeba6fd5efb2ca83ba3be1298b22dc',
  'src/ymfm_opn.h': '1950990c3ea0c6d492a20f66a683a372a7367ef39f7830aa65b20a20d1bcbef5',
  'src/ymfm_opn.cpp': '8734c6d5a6e1bf49a08eeb33d260d39c17cd1d26f5db506e5d0d3e416913b489',
  'src/ymfm_pcm.h': 'd738b45f9406da413d29334ec062f217c42811af68ffa599ae4a2dc839cc2200',
  'src/ymfm_pcm.cpp': '3099d770b876dcdcb8a4c15df48fcc3475f22eca5a144b66581bfa7ebbf499ab',
  'src/ymfm_ssg.h': '27966b0887fe98f2d06a96be2776c911107e2f2a13a64f9a349e1ffc19cf7584',
  'src/ymfm_ssg.cpp': '73a3028a77f13f3769b7705079659eb8325431a67b8164ded25e12f324f42bfd',
};

// The program that test/<driver>.cpp makes with ymfm's src/ymfm_<source>.cpp of each of `sources`, built into .cache
// once per revision and text of the driver; null when the host has no C++ compiler.
export async function ymfmOracle(driver: string, sources: readonly string[]): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'ymfm', YMFM_REVISION, `${driver}-${sha256(readFileSync(join(root, 'test', `${driver}.cpp`))).slice(0, 16)}`);
  const exe = join(dir, driver);
  if (existsSync(exe)) return exe;
  mkdirSync(join(dir, 'src'), { recursive: true });
  for (const [path, hash] of Object.entries(FILES)) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/aaronsgiles/ymfm/${YMFM_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `ymfm's ${path} at revision ${YMFM_REVISION}`);
    writeFileSync(join(dir, path), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++14', `-I${join(dir, 'src')}`, '-o', exe, join(root, 'test', `${driver}.cpp`),
    ...sources.map((s) => join(dir, 'src', `ymfm_${s}.cpp`))]);
  return exe;
}

// What such a program writes for the commands `lines`.
export function ymfmGives(exe: string, lines: readonly string[]): Uint8Array {
  return new Uint8Array(execFileSync(exe, { input: `${lines.join('\n')}\n`, maxBuffer: 1 << 28 }));
}

// What a check's run of register writes ([...]), samples (a count) and square waves ({ squares }) gives: `size` bytes for each
// sample, and the square waves' as lengths() (checks/ym2608-ymfm.ts). `line` is a command as the driver reads it.
export function ymfmHeard<C extends number[] | number | { squares: number }>(exe: string, commands: readonly C[], line: (c: C) => string, size: number): Uint8Array {
  const all = ymfmGives(exe, commands.map(line));
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const c of commands) {
    if (Array.isArray(c)) continue;
    const samples = typeof c === 'number';
    const bytes = all.subarray(at, at += samples ? size * c : c.squares);
    parts.push(samples ? bytes : lengths(bytes));
  }
  return Uint8Array.from(Buffer.concat(parts));
}
