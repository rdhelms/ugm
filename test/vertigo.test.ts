// Checks of the Vertigo board's vector processor (machines/vertigo/vector.ugm) that the evidence check checks/vertigo-vectors-mame.ts rests on and does not itself
// make: MAME's (src/mame/exidy/vertigo_v.cpp, BSD-3-Clause), whose sources at the check's revision are fetched at test
// time, pinned by SHA-256 and never stored in this repository, and compiled with test/vertigo-oracle.cpp and
// test/vertigo-oracle/emu.h by the host's C++ compiler, gives for each of the check's runs exactly the bytes whose SHA-256
// the check records. And that the board gives the processor its interrupt as MAME's does.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Session, sha256 } from '../src/index.ts';
import { filesOf, setOf } from '../checks/mame-board.ts';
import { VERTIGO } from '../checks/vertigo-mame.ts';
import { MAME_GAVE, MAME_REVISION, promsOf, RUNS, step, type VectorRun } from '../checks/vertigo-vectors-mame.ts';
import { wasm } from '../src/wasm.ts';
import { storagesOf } from '../web/sets.ts';
import { setsFor } from './mame-board.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

const MAME_FILES: [string, string, string][] = [
  ['docs/legal/BSD-3-Clause', 'BSD-3-Clause', 'a27554938d3dd6569931e5e18b93214a57f47bc1bb8b75fc32fdd18abe042a07'],
  ['src/mame/exidy/vertigo.h', 'vertigo.h', '312a8edc0d6a64bf2f823c86040c3c53979edcc87c1b266363664578dd113523'],
  ['src/mame/exidy/vertigo_v.cpp', 'vertigo_v.cpp', 'f439840a1b21a24f7ea5cb6deb2ebe78a05790d1eeff6a23527a9bf9890313fa'],
];
// The headers that vertigo.h includes besides emu.h, in whose place test/vertigo-oracle/emu.h stands too.
const EMPTY = ['exidy440_a.h', 'machine/74148.h', 'machine/adc0808.h', 'video/vector.h'];

// MAME's processor, built into .cache once per revision; null when the host has no C++ compiler.
async function oracle(): Promise<string | null> {
  if (spawnSync('c++', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'mame-vertigo', MAME_REVISION);
  const exe = join(dir, 'vertigo-oracle');
  if (existsSync(exe)) return exe;
  for (const name of EMPTY) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), '');
  }
  for (const [path, name, hash] of MAME_FILES) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`);
    assert.equal(sha256(bytes), hash, `MAME's ${path} at the revision this check was written for`);
    writeFileSync(join(dir, name), bytes);
  }
  execFileSync('c++', ['-O2', '-std=c++17', `-I${join(root, 'test', 'vertigo-oracle')}`, `-I${dir}`, '-o', exe,
    join(root, 'test', 'vertigo-oracle.cpp'), join(dir, 'vertigo_v.cpp')]);
  return exe;
}

// What MAME's processor gives for a run, in the bytes that test/vertigo-oracle.cpp writes.
export function mame(exe: string, run: VectorRun): Uint8Array {
  const input = new Uint8Array([...new Uint8Array(BigUint64Array.from(run.program).buffer), ...new Uint8Array(run.words.buffer), ...new Uint8Array(Uint32Array.of(run.steps, run.waits).buffer)]);
  return new Uint8Array(execFileSync(exe, { input, maxBuffer: 1 << 28 }));
}

test('MAME\'s vector processor gives, for each run of checks/vertigo-vectors-mame.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no C++ compiler');
  assert.equal(RUNS.length, MAME_GAVE.length);
  RUNS.forEach((run, k) => assert.equal(sha256(mame(exe, run)), MAME_GAVE[k], run.name));
});

// MAME runs the processor only when the interrupt 4 changes, for the time before the change and with the interrupt as it is after it (vertigo_m.cpp, v_irq4_w):
// so what a step sees is 0 while the interrupt is there. The program here is at its step 0 while it sees 1, and at its step 1 while it sees 0.
test('the vector processor sees 0 while the board has the interrupt 4, and 1 while it does not', () => {
  const all = setsFor(VERTIGO);
  const run = VERTIGO.runs(all)[0], set = setOf(all, run.set);
  const program = [step({ jcon: 6, jpos: 0, ma: 0 }), step({ jcon: 6, jpos: 1, ma: 1 }), step({ jpos: 0, ma: 0 })];
  while (program.length < 512) program.push(step({ jpos: 0, ma: 0 }));
  const files = filesOf(all, set, { ...run.storages, proms: promsOf(program) });
  const s = new Session(machineDesign('vertigo', set.root), wasm);
  for (const [name, bytes] of Object.entries(storagesOf(all, set, (rom) => files[all.roms[rom][2]]))) s.load(name, bytes);
  const seen = [0, 0];
  let before = -1;
  for (let k = 0; k < 60000; k++) {
    s.run(5);
    const now = Number(s.machine.reg('board.outs')) & 1;
    if (now === before) { assert.equal(Number(s.machine.reg('board.vectors.pc')), now, `after ${5 * (k + 1)} ticks`); seen[now]++; }
    before = now;
  }
  assert.ok(seen[0] > 0 && seen[1] > 0, 'the interrupt was there, and was not');
});
