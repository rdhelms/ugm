// Checks of the Sega Saturn that the evidence checks built on checks/saturn-ymir.ts rest on and do not themselves make: Ymir, built at
// test time from its published sources with this project's driver (test/saturn-ymir-oracle.cpp), gives for each unit of each of them
// exactly the numbers whose SHA-256 begins as the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFile as execFileCallback, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sha256 } from '../src/index.ts';
import { YMIR_REVISION, digest, type Comparison } from '../checks/saturn-ymir.ts';
import { saturnPrograms } from '../checks/saturn-programs-ymir.ts';
import { saturnScu } from '../checks/saturn-scu-ymir.ts';
import { startRom } from '../checks/saturn-start-rom.ts';
import { saturnCard } from '../checks/saturn-test-card.ts';
import { saturnVdp1 } from '../checks/saturn-vdp1-ymir.ts';
import { saturnVdp2 } from '../checks/saturn-vdp2-ymir.ts';
import { scsp } from '../checks/scsp-ymir.ts';
import { root } from './load.ts';
import { sourcesAt } from './repository.ts';

const execFile = promisify(execFileCallback);
const DIR = join(root, '.cache', 'ymir', YMIR_REVISION);
const DRIVER = join(root, 'test', 'saturn-ymir-oracle.cpp');
const COMPARISONS: Comparison[] = [saturnVdp1, saturnVdp2, saturnScu, scsp, saturnPrograms, saturnCard];

const has = (tool: string): boolean => spawnSync(tool, ['--version']).status === 0;

// Ymir's core with the driver, built into .cache once per revision and driver; null when the host lacks a tool that it needs.
async function ymir(): Promise<string | null> {
  if (!has('git') || !has('cmake') || !has('make') || !has('c++')) return null;
  const exe = join(DIR, `oracle-${sha256(readFileSync(DRIVER)).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  const src = sourcesAt('https://github.com/StrikerX3/Ymir.git', YMIR_REVISION, ['cmake', 'libs', 'vendor'], join(DIR, 'src'));
  // The libraries that its core needs, at the revisions that its repository records.
  const libraries = ['mio', 'concurrentqueue/concurrentqueue', 'fmt', 'xxHash/xxHash', 'libchdr/libchdr', 'stb/stb'].map((d) => `vendor/${d}`);
  execFileSync('git', ['submodule', 'update', '-q', '--init', '--depth', '1', ...libraries], { cwd: src, stdio: 'pipe' });
  const project = join(DIR, 'project');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, 'CMakeLists.txt'), `cmake_minimum_required(VERSION 3.28)
project(oracle LANGUAGES C CXX)
add_subdirectory("${src}" ymir EXCLUDE_FROM_ALL)
add_executable(oracle "${DRIVER}")
target_link_libraries(oracle PRIVATE ymir::ymir-core)
`);
  const build = join(DIR, 'build');
  const cmake = (...args: string[]) => execFile('cmake', args, { maxBuffer: 1 << 28 });
  await cmake('-S', project, '-B', build, '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_CXX_FLAGS=-w', '-DYmir_LIBRARY_ONLY=ON', '-DYmir_ENABLE_IPO=OFF');
  await cmake('--build', build, '--target', 'oracle', '-j', String(availableParallelism()));
  writeFileSync(exe, readFileSync(join(build, 'oracle')), { mode: 0o755 });
  return exe;
}

// What Ymir gives in one unit of a comparison, as the check gives it from UGM's description.
async function given(exe: string, c: Comparison, unit: number): Promise<string> {
  const at = mkdtempSync(join(DIR, 'run-'));
  const place = (name: string): string => join(at, name);
  try {
    const with_: string[] = [];
    if (c.disc) {
      writeFileSync(place('start.bin'), startRom());
      writeFileSync(place('disc.iso'), c.disc(unit));
      with_.push(place('start.bin'), place('disc.iso'));
    }
    const all: ArrayLike<number>[] = [];
    for (let k = 0; k < c.cases; k++) {
      writeFileSync(place('script'), Uint32Array.from(c.orders(unit, k)));
      await execFile(exe, [place('script'), place('answer'), ...with_], { maxBuffer: 1 << 26 });
      const answer = new Uint32Array(new Uint8Array(readFileSync(place('answer'))).buffer);
      all.push(c.judged ? c.judged(answer, unit, k) : answer);
    }
    return digest(all);
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

partsOnlyTest('Ymir gives, for each unit of the checks of the Sega Saturn and its chips, the numbers whose SHA-256 the checks record', async (t) => {
  const exe = await ymir();
  if (!exe) return t.skip('this host has no git, CMake, make or C++ compiler');
  const units = COMPARISONS.flatMap((c) => c.units.map((name, unit) => ({ c, name, unit })));
  const wrong: string[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let n = next++; n < units.length; n = next++) {
      const { c, name, unit } = units[n];
      const hash = await given(exe, c, unit);
      if (hash !== c.saw[unit]) wrong.push(`${c.id}, ${name}: ${hash}, not ${c.saw[unit]}`);
    }
  }));
  assert.deepEqual(wrong.sort(), []);
});
