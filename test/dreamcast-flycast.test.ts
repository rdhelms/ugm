// A check of the Dreamcast that the evidence check dreamcast-flycast rests on and does not itself make: Flycast, built at test time
// from its published sources and driven by test/dreamcast-flycast-oracle.cpp, gives for each unit exactly the numbers whose SHA-256
// begins as the check records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFile as execFileCallback, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sha256 } from '../src/index.ts';
import { FLYCAST_REVISION, SAW, UNITS, discOf, ordersOf, placeOf, resultOf, type Unit } from '../checks/dreamcast-flycast.ts';
import { elf, programOf } from '../checks/dreamcast-programs.ts';
import { digest } from '../checks/saturn-ymir.ts';
import { root } from './load.ts';
import { sourcesAt } from './repository.ts';

const execFile = promisify(execFileCallback);
const DIR = join(root, '.cache', 'flycast', FLYCAST_REVISION);
const DRIVER = join(root, 'test', 'dreamcast-flycast-oracle.cpp');
const LIBRARY = join(DIR, 'flycast_libretro.so');

const has = (tool: string): boolean => spawnSync(tool, ['--version']).status === 0;
const hasHeaders = (...names: string[]): boolean =>
  spawnSync('c++', ['-fsyntax-only', '-x', 'c++', '-'], { input: names.map((n) => `#include <${n}>\n`).join('') }).status === 0;

// Flycast as a library for other programs, and the driver, each built into .cache once; null when the host lacks what they need.
async function flycast(): Promise<string | null> {
  if (!has('git') || !has('cmake') || !has('make') || !has('c++') || !hasHeaders('curl/curl.h', 'GL/gl.h', 'EGL/egl.h')) return null;
  const src = join(DIR, 'src');
  if (!existsSync(LIBRARY)) {
    sourcesAt('https://github.com/flyinghead/flycast.git', FLYCAST_REVISION, ['core', 'shell', 'resources', 'fonts', 'cmake', 'tests'], src);
    // The libraries that it needs, at the revisions that its repository records.
    const libraries = ['asio', 'basis_universal', 'freetype', 'libchdr', 'libjuice', 'rcheevos', 'tinygettext', 'websocketpp', 'xbyak'].map((d) => `core/deps/${d}`);
    execFileSync('git', ['submodule', 'update', '-q', '--init', '--recursive', '--depth', '1', ...libraries], { cwd: src, stdio: 'pipe' });
    const build = join(DIR, 'build');
    const cmake = (...args: string[]) => execFile('cmake', args, { maxBuffer: 1 << 28 });
    await cmake('-S', src, '-B', build, '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_CXX_FLAGS=-w', '-DLIBRETRO=ON', '-DUSE_VULKAN=OFF', '-DUSE_OPENMP=OFF', '-DUSE_DREAMLINK_DEVICES=OFF');
    await cmake('--build', build, '-j', String(availableParallelism()));
    writeFileSync(LIBRARY, readFileSync(join(build, 'flycast_libretro.so')));
  }
  const exe = join(DIR, `oracle-${sha256(readFileSync(DRIVER)).slice(0, 16)}`);
  if (!existsSync(exe)) await execFile('c++', ['-std=c++17', '-O1', '-w', '-I', join(src, 'core/deps/libretro-common/include'), '-o', exe, DRIVER, '-ldl']);
  return exe;
}

// What Flycast gives in a unit, as the check gives it from UGM's description.
async function given(exe: string, unit: Unit): Promise<string> {
  const at = mkdtempSync(join(DIR, 'run-'));
  const place = (name: string): string => join(at, name);
  try {
    mkdirSync(place('own'));
    const files = unit.disc ? discOf(unit) : new Map([['program.elf', elf(programOf(unit.steps))]]);
    for (const [name, bytes] of files) writeFileSync(place(name), bytes);
    writeFileSync(place('script'), Uint32Array.from(ordersOf(unit)));
    await execFile(exe, [LIBRARY, place('script'), place('answer'), place(unit.disc ? 'disc.gdi' : 'program.elf'), place('own')], { maxBuffer: 1 << 26 });
    const answer = new Uint32Array(new Uint8Array(readFileSync(place('answer'))).buffer);
    return digest([resultOf(unit, (a) => answer[placeOf(a)])]);
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

partsOnlyTest('Flycast gives, for each unit of the check of the Dreamcast, the numbers whose SHA-256 the check records', async (t) => {
  const exe = await flycast();
  if (!exe) return t.skip('this host has no git, CMake, make or C++ compiler, or not the headers of curl, OpenGL and EGL');
  const wrong: string[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let n = next++; n < UNITS.length; n = next++) {
      const hash = await given(exe, UNITS[n]);
      if (hash !== SAW[n]) wrong.push(`${UNITS[n].name}: ${hash}, not ${SAW[n]}`);
    }
  }));
  assert.deepEqual(wrong.sort(), []);
});
