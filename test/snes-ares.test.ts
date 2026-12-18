// Checks of the SNES (machines/snes, machines/snes-ppu) that the evidence check checks/snes-ares.ts rests on and does
// not itself make: the whole SNES of ares (https://github.com/ares-emulator/ares, ISC), whose sources at the check's
// revision are fetched at test time by git (which holds every file to the revision's hashes), never stored in this
// repository, and compiled with test/snes-ares-oracle.cpp by the host's C and C++ compilers, with the sound unit's
// boot ROM (UGM's loader) as its argument, gives for each of the check's runs exactly the bytes whose SHA-256 the check
// records.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFile as execFileCallback, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sha256 } from '../src/index.ts';
import { ARES_REVISION, ARES_SAW, RUNS, build } from '../checks/snes-ares.ts';
import { machineDesign, root } from './load.ts';

const execFile = promisify(execFileCallback);

// The folders of ares's repository that the SNES needs (git's cone mode also takes the files at each folder's parents).
const FOLDERS = ['ares/ares', 'ares/sfc', 'libco', 'nall/nall', 'thirdparty/sljit',
  ...['arm7tdmi', 'gsu', 'hg51b', 'spc700', 'upd96050', 'wdc65816'].map((p) => `ares/component/processor/${p}`)];

// ares's C++ translation units for the SNES; libco/libco.c is its one C unit.
const UNITS = [
  ...['cartridge', 'controller', 'coprocessor', 'cpu', 'dsp', 'expansion', 'memory', 'ppu', 'slot', 'smp', 'system'].map((d) => `ares/sfc/${d}/${d}.cpp`),
  'ares/sfc/ppu-performance/ppu.cpp',
  ...['arm7tdmi', 'gsu', 'hg51b', 'spc700', 'upd96050', 'wdc65816'].map((p) => `ares/component/processor/${p}/${p}.cpp`),
  'nall/nall/nall.cpp', 'thirdparty/sljitAllocator.cpp',
];

// The header that ares's build generates from its pictures: only the SNES light guns' crosshairs, which the oracle
// defines empty.
const RESOURCE = `namespace Resource::Sprite::SuperFamicom {
extern const unsigned char CrosshairBlue[1];
extern const unsigned char CrosshairGreen[1];
extern const unsigned char CrosshairRed[1];
}
`;

const has = (tool: string) => spawnSync(tool, ['--version']).status === 0;

// ares's sources at the revision, fetched into .cache once.
function sources(dir: string): string {
  const src = join(dir, 'src');
  const at = () => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: src, encoding: 'utf8' }).stdout.trim();
  if (!existsSync(join(src, '.git')) || at() !== ARES_REVISION) {
    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: src, stdio: 'pipe' });
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/ares-emulator/ares.git');
    git('sparse-checkout', 'set', '--cone', ...FOLDERS);
    git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', ARES_REVISION);
    git('checkout', '-q', 'FETCH_HEAD');
  }
  assert.equal(at(), ARES_REVISION, "ares's sources are at the revision this check was written for");
  assert.equal(spawnSync('git', ['status', '--porcelain'], { cwd: src, encoding: 'utf8' }).stdout, '', "ares's sources are unchanged");
  return src;
}

// ares's whole SNES with the oracle, built into .cache once per revision and oracle; null when the host lacks git or
// a compiler.
async function oracle(): Promise<string | null> {
  if (!has('git') || !has('c++') || !has('cc')) return null;
  const dir = join(root, '.cache', 'ares', ARES_REVISION);
  const driver = join(root, 'test', 'snes-ares-oracle.cpp');
  const exe = join(dir, `snes-ares-oracle-${sha256(readFileSync(driver)).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  const src = sources(dir);
  const gen = join(dir, 'gen');
  mkdirSync(join(gen, 'ares', 'resource'), { recursive: true });
  writeFileSync(join(gen, 'ares', 'resource', 'resource.hpp'), RESOURCE);
  const obj = join(dir, 'obj');
  mkdirSync(obj, { recursive: true });
  const flags = ['-std=c++20', '-O1', '-w', `-I${gen}`, `-I${join(src, 'ares')}`, `-I${src}`, `-I${join(src, 'nall')}`, `-I${join(src, 'thirdparty')}`, '-DPROFILE_PERFORMANCE'];
  const jobs: [string, string[]][] = [
    ...UNITS.map((u, k): [string, string[]] => ['c++', [...flags, '-c', join(src, u), '-o', join(obj, `${k}.o`)]]),
    ['c++', [...flags, '-c', driver, '-o', join(obj, 'oracle.o')]],
    ['cc', ['-O1', '-w', '-c', join(src, 'libco', 'libco.c'), '-o', join(obj, 'libco.o')]],
  ];
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), jobs.length) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await execFile(job[0], job[1], { maxBuffer: 1 << 26 });
  }));
  const objects = [...UNITS.map((_, k) => `${k}.o`), 'oracle.o', 'libco.o'].map((o) => join(obj, o));
  execFileSync('c++', ['-o', exe, ...objects, '-lpthread', '-ldl']);
  return exe;
}

partsOnlyTest('ares\'s whole SNES gives, for each run of checks/snes-ares.ts, the bytes whose SHA-256 the check records', async (t) => {
  const exe = await oracle();
  if (!exe) return t.skip('this host has no git, C compiler or C++ compiler');
  // The boot ROM that the sound unit's description holds at power-on.
  const d = machineDesign('snes_sound', 'snes');
  const ipl = d.mems.find((m) => m.path === 'ipl');
  assert.ok(ipl && ipl.init !== null);
  const dir = join(root, '.cache', 'ares', ARES_REVISION, 'runs');
  mkdirSync(dir, { recursive: true });
  const iplFile = join(dir, 'ipl.rom');
  writeFileSync(iplFile, Uint8Array.from(d.tables[ipl.init].values.map(Number)));
  assert.equal(RUNS.length, ARES_SAW.length);
  RUNS.forEach((run, k) => {
    const cartridge = run.cartridge();
    const file = join(dir, `run${k}.sfc`);
    writeFileSync(file, build(cartridge));
    const bytes = new Uint8Array(execFileSync(exe, [iplFile, file, cartridge.layout ?? 'lorom', String(run.frames), String(run.lines), String(run.buttons)], { maxBuffer: 1 << 26 }));
    assert.equal(sha256(bytes), ARES_SAW[k], run.name);
  });
});
