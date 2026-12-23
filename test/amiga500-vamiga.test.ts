// Checks of the Amiga 500 (machines/amiga500) that the evidence check checks/amiga500-vamiga.ts rests on and does not
// itself make: vAmiga, built at test time from its published sources with this project's driver
// (test/amiga500-vamiga-oracle.cpp), gives for each of the check's runs exactly the bytes whose SHA-256 begins as the
// check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFile as execFileCallback, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sha256 } from '../src/index.ts';
import { BLIT_MEMORY, RUNS, VAMIGA_REVISION, media, type Run } from '../checks/amiga500-vamiga.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const execFile = promisify(execFileCallback);
const DIR = join(root, '.cache', 'vamiga', VAMIGA_REVISION);
const PICTURE = 716 * 285 * 3;

const has = (tool: string) => spawnSync(tool, ['--version']).status === 0;

// vAmiga's core at the revision, fetched into .cache once.
function sources(): string {
  const src = join(DIR, 'src');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: src, stdio: 'pipe', encoding: 'utf8' });
  if (!existsSync(join(src, '.git')) || spawnSync('git', ['rev-parse', 'HEAD'], { cwd: src, encoding: 'utf8' }).stdout.trim() !== VAMIGA_REVISION) {
    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/dirkwhoffmann/vAmiga.git');
    git('sparse-checkout', 'set', '--cone', 'Core');
    git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', VAMIGA_REVISION);
    git('checkout', '-q', 'FETCH_HEAD');
  }
  assert.equal(git('rev-parse', 'HEAD').trim(), VAMIGA_REVISION, "vAmiga's sources are at the revision this check was written for");
  assert.equal(git('status', '--porcelain'), '', "vAmiga's sources are unchanged");
  return src;
}

// Every static library under a directory.
const libraries = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? libraries(join(dir, e.name)) : e.name.endsWith('.a') ? [join(dir, e.name)] : []);

// vAmiga with its driver, built into .cache once per revision and driver; null when the host lacks a tool that it needs.
function vamiga(): string | null {
  if (!has('git') || !has('cmake') || !has('make') || !has('c++')) return null;
  const driver = join(root, 'test', 'amiga500-vamiga-oracle.cpp');
  const exe = join(DIR, `oracle-${sha256(readFileSync(driver)).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  const src = sources();
  const build = join(DIR, 'build');
  const run = (tool: string, args: string[]) => execFileSync(tool, args, { cwd: DIR, stdio: 'pipe', maxBuffer: 1 << 28, encoding: 'utf8' });
  // Its own build makes its warnings errors, which another compiler version may give.
  run('cmake', ['-S', join(src, 'Core'), '-B', build, '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_COMPILE_WARNING_AS_ERROR=OFF', '-DCMAKE_CXX_FLAGS=-w']);
  run('cmake', ['--build', build, '--target', 'VACore', '-j', String(availableParallelism())]);
  const flags = readFileSync(join(build, 'CMakeFiles', 'VACore.dir', 'flags.make'), 'utf8');
  const given = (name: string): string[] => (new RegExp(`^${name} = (.*)$`, 'm').exec(flags)?.[1] ?? '').split(' ').filter(Boolean);
  const object = join(DIR, 'oracle.o');
  run('c++', ['-std=c++20', '-fpermissive', '-O1', '-w', ...given('CXX_DEFINES'), ...given('CXX_INCLUDES'), '-c', driver, '-o', object]);
  const all = libraries(build);
  const zlib = readFileSync(join(build, 'CMakeCache.txt'), 'utf8').match(/^ZLIB_LIBRARY_RELEASE:FILEPATH=(.*)$/m)?.[1] ?? '';
  run('c++', ['-o', exe, object, '-Wl,--start-group', ...all, '-Wl,--end-group', ...(zlib && !zlib.endsWith('NOTFOUND') ? [zlib] : []), '-lpthread']);
  return exe;
}

async function hashOf(exe: string, run: Run, n: number): Promise<string> {
  const { rom, disk } = await media(nodeEnv, run);
  const file = join(DIR, 'runs', String(n));
  writeFileSync(`${file}.rom`, rom);
  if (disk) writeFileSync(`${file}.adf`, disk);
  await execFile(exe, [`${file}.rom`, disk ? `${file}.adf` : '', String(run.frames), `${file}.out`], { cwd: DIR, maxBuffer: 1 << 26 });
  const out = new Uint8Array(readFileSync(`${file}.out`));
  for (const kind of ['rom', 'adf', 'out']) rmSync(`${file}.${kind}`, { force: true });
  return sha256(run.blits ? out.slice(PICTURE + BLIT_MEMORY.from, PICTURE + BLIT_MEMORY.to) : out.slice(0, PICTURE)).slice(0, 16);
}

partsOnlyTest('vAmiga gives, for each run of checks/amiga500-vamiga.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = vamiga();
  if (!exe) return t.skip('this host has no git, CMake, make or C++ compiler');
  mkdirSync(join(DIR, 'runs'), { recursive: true });
  const wrong: string[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let n = next++; n < RUNS.length; n = next++) {
      const hash = await hashOf(exe, RUNS[n], n);
      if (hash !== RUNS[n].hash) wrong.push(`${RUNS[n].id}: ${hash}, not ${RUNS[n].hash}`);
    }
  }));
  assert.deepEqual(wrong.sort(), []);
});
