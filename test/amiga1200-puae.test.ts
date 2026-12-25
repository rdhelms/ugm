// Checks of the Amiga 1200 (machines/amiga1200) and the 68020 (machines/m68020) that the evidence checks of
// checks/amiga1200-puae.ts rest on and do not themselves make: PUAE, built at test time from its published sources and
// driven by test/amiga1200-puae-oracle.cpp, gives for each of the checks' units exactly the bytes whose SHA-256 begins as
// the checks record. Only what PUAE gives is used: its sources are GPL-2.0 and nothing of them is stored here or read
// into UGM's descriptions.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFile as execFileCallback, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { FIELDS } from '../checks/amiga1200-pictures.ts';
import { PICTURE_UNITS, PUAE_OPTIONS, PUAE_REVISION, RUNS, hashOf, ofPuae, pictureRuns, type Run } from '../checks/amiga1200-puae.ts';
import { sha256 } from '../src/index.ts';
import { root } from './load.ts';
import { sourcesAt } from './repository.ts';

const execFile = promisify(execFileCallback);
const DIR = join(root, '.cache', 'puae', PUAE_REVISION);
const has = (tool: string) => spawnSync(tool, ['--version']).status === 0;

// PUAE and its driver, built into .cache once per revision and driver; null when the host lacks a tool that they need.
function puae(): { exe: string; core: string } | null {
  const driver = join(root, 'test', 'amiga1200-puae-oracle.cpp');
  const exe = join(DIR, `oracle-${sha256(readFileSync(driver)).slice(0, 16)}`);
  const core = join(DIR, 'puae_libretro.so');
  if (existsSync(exe) && existsSync(core)) return { exe, core };
  if (!has('git') || !has('make') || !has('cc') || !has('c++')) return null;
  const src = sourcesAt('https://github.com/libretro/libretro-uae.git', PUAE_REVISION, ['deps', 'libretro', 'libretro-common', 'retrodep', 'sources'], join(DIR, 'src'));
  const build = join(DIR, 'build');
  rmSync(build, { recursive: true, force: true });
  execFileSync('cp', ['-r', src, build]);
  execFileSync('make', ['-j', String(availableParallelism()), 'platform=unix'], { cwd: build, stdio: 'pipe', maxBuffer: 1 << 28 });
  execFileSync('c++', ['-O1', '-w', '-I', join(build, 'libretro-common', 'include'), driver, '-o', exe, '-ldl'], { stdio: 'pipe' });
  execFileSync('cp', [join(build, 'puae_libretro.so'), core]);
  rmSync(build, { recursive: true, force: true });
  return { exe, core };
}

async function hashesOf(tools: { exe: string; core: string }, run: Run, n: number): Promise<string[]> {
  const dir = join(DIR, 'runs', String(n));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'kick40068.A1200'), run.rom()); // where PUAE looks for this computer's start-up ROM
  writeFileSync(join(dir, 'disk.adf'), run.disk ? run.disk() : new Uint8Array(901120));
  const out = join(dir, 'out');
  await execFile(tools.exe, [tools.core, dir, join(dir, 'disk.adf'), out, `${run.white ? '+' : ''}${run.first}`, String(FIELDS), String(Math.max(1, run.count)), ...PUAE_OPTIONS], { cwd: dir, maxBuffer: 1 << 26 });
  const bytes = new Uint8Array(readFileSync(`${out}.pictures`));
  const pictures: Uint8Array[] = [];
  for (let at = 0; at < bytes.length;) {
    const [width, height] = new Uint32Array(bytes.slice(at, at + 8).buffer);
    pictures.push(ofPuae(bytes.subarray(at + 8, at + 8 + width * height * 3), width));
    at += 8 + width * height * 3;
  }
  const memory = new Uint8Array(readFileSync(`${out}.ram`));
  rmSync(dir, { recursive: true, force: true });
  return run.results({ memory, pictures }).map(hashOf);
}

partsOnlyTest('PUAE gives, for each unit of checks/amiga1200-puae.ts, the bytes whose SHA-256 the checks record', async (t) => {
  const tools = puae();
  if (!tools) return t.skip('this host has no git, make or C and C++ compilers');
  const wrong: string[] = [];
  const runs = [...RUNS, ...pictureRuns(PICTURE_UNITS)];
  let next = 0;
  await Promise.all(Array.from({ length: availableParallelism() }, async () => {
    for (let n = next++; n < runs.length; n = next++) {
      const hashes = await hashesOf(tools, runs[n], n);
      runs[n].units.forEach((u, k) => { if (hashes[k] !== u.hash.replace('!', '')) wrong.push(`${u.id}: ${hashes[k]}, not ${u.hash}`); });
    }
  }));
  assert.deepEqual(wrong.sort(), []);
});
