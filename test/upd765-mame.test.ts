// Checks of the floppy disk controller (machines/upd765) that the evidence check checks/upd765-mame.ts rests on and
// does not itself make: MAME's IBM PC floppy disk controller (src/devices/machine/upd765.cpp, fdc_pll.cpp and
// pc_fdc.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at test time, pinned by SHA-256 and
// never stored in this repository, and compiled with test/upd765-oracle.cpp, test/upd765-oracle/emu.h and
// test/upd765-oracle/imagedev/floppy.h by the host's C++ compiler, gives for each of the check's runs exactly the
// lines whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { MAME_SAW, MAME_REVISION, RUNS, type Command } from '../checks/upd765-mame.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/devices/machine/upd765.h', 'machine/upd765.h', '52fb04acab2d37bbe08727612e58c3248d8fcfaae1ec378111e96a5ceb756a33'],
  ['src/devices/machine/upd765.cpp', 'machine/upd765.cpp', '212b6f299abb88872de4e891ebe933fa2bfa93c89a9c45cae75ad02fba9f3331'],
  ['src/devices/machine/fdc_pll.h', 'machine/fdc_pll.h', '80266cfea59ce70f59991bee3e3047bacd871587fe36d195a6935df246d59e19'],
  ['src/devices/machine/fdc_pll.cpp', 'machine/fdc_pll.cpp', 'acda0a4ee390bc6bf81d6747c3ee20ea5962f56d9ef5e75c7a6ad2acb10fc1cd'],
  ['src/devices/machine/pc_fdc.h', 'machine/pc_fdc.h', '811759e98bf700cbef5eec1ca4629793bef616fc9558c1b465d21915c377e782'],
  ['src/devices/machine/pc_fdc.cpp', 'machine/pc_fdc.cpp', 'ca737d6996bc343aed1817817b778d70abf202f1fe0d13988694a590c5953b5a'],
];

// MAME's controller, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-upd765', MAME_REVISION);
  const exe = join(dir, 'upd765-oracle');
  if (existsSync(exe)) return exe;
  mkdirSync(join(dir, 'machine'), { recursive: true });
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  const machine = join(dir, 'machine');
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'upd765-oracle')}`, `-I${dir}`, `-I${machine}`, '-o', exe,
    join(root, 'test', 'upd765-oracle.cpp'), join(machine, 'upd765.cpp'), join(machine, 'fdc_pll.cpp'), join(machine, 'pc_fdc.cpp')]);
  return exe;
}

// A run's commands, in the lines that test/upd765-oracle.cpp reads.
function lines(commands: Command[]): string {
  const hex = (x: number): string => x.toString(16);
  return commands.map((c) => {
    if (c[0] !== 'c') return c.map((x) => (typeof x === 'number' ? hex(x) : x)).join(' ');
    const [, bytes, x] = c;
    const data = x.data ?? [];
    return ['c', hex(x.tc ?? 0), hex(x.seed ?? 0), hex(bytes.length), ...bytes.map(hex), hex(data.length), ...data.map(hex)].join(' ');
  }).join('\n') + '\n';
}

test('MAME\'s IBM PC floppy disk controller gives, for each run of checks/upd765-mame.ts, the lines whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_SAW.length);
  RUNS.forEach(([name, commands], k) => {
    const out = new Uint8Array(execFileSync(exe, { input: lines(commands), maxBuffer: 1 << 28 }));
    assert.equal(sha256(out), MAME_SAW[k], name);
  });
});
