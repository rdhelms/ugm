// Builds a processor or another chip of MAME's on its own, for the tests that compare a machine with it: MAME's sources at
// MAME_REVISION (test/mame.ts), each fetched at test time, held to its SHA-256, to state BSD-3-Clause as its licence
// (docs/legal/BSD-3-Clause is that licence's text), and never stored in this repository, compiled with a driver of UGM's
// and with test/mame-frame/ in place of MAME's framework. A signed sum or product that does not fit wraps around.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';
import { GATE_LICENCE, MAME_REVISION } from './mame.ts';

export type Processor = {
  name: string; // the driver is test/<name>-oracle.cpp
  driver?: [name: string, define: string]; // or that of another name, compiled with this macro defined
  under?: string; // the folder of MAME's that `files` are in: src/devices, unless it is given
  files: [path: string, sha256: string][]; // each .cpp is compiled
  make?: (dir: string) => void; // makes sources that MAME's build makes, in the folder that stands for `under`
};

const stated = (text: string): boolean => new RegExp(`^(?:#|//) license:${GATE_LICENCE}\\s*$`, 'm').test(text.split('\n').slice(0, 5).join('\n'));

// The program, built into .cache once for each driver and `make`; null when the host has no C++ compiler.
export async function processorOracle(p: Processor): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const driver = join(root, 'test', `${p.driver?.[0] ?? p.name}-oracle.cpp`);
  const dir = join(root, '.cache', `mame-${p.name}`, MAME_REVISION, sha256(new TextEncoder().encode(`${readFileSync(driver, 'utf8')}${p.make}`)).slice(0, 16));
  const exe = join(dir, 'oracle');
  if (existsSync(exe)) return exe;
  for (const [path, hash] of p.files) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${p.under ?? 'src/devices'}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    assert.ok(stated(new TextDecoder().decode(bytes)), `MAME's ${path} states ${GATE_LICENCE}`);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  p.make?.(dir);
  const units = p.files.map(([path]) => path).filter((path) => path.endsWith('.cpp')).map((path) => join(dir, path));
  execFileSync('c++', ['-O2', '-fwrapv', '-std=c++20', '-w', ...(p.driver ? [`-D${p.driver[1]}`] : []), `-I${join(root, 'test', 'mame-frame')}`, `-I${dir}`, '-o', `${exe}.new`, driver, ...units]);
  renameSync(`${exe}.new`, exe);
  return exe;
}
