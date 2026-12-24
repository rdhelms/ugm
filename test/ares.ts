// The emulator ares (https://github.com/ares-emulator/ares, ISC), built headless for the tests that compare UGM's
// checks with it. Its sources at a check's revision are fetched at test time by git (which holds every file to the
// revision's hashes), never stored in this repository, and compiled with a driver of this project's
// (test/<name>-ares-oracle.cpp) by the host's C and C++ compilers.

import assert from 'node:assert/strict';
import { execFile as execFileCallback, execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { sha256 } from '../src/index.ts';
import { root } from './load.ts';
import { holdsIn } from './part.ts';

const execFile = promisify(execFileCallback);

// In a file of ares's folder ares, each place that reads `from` reads `to` instead; there must be `count` of them (1
// unless told).
export type Change = { file: string; from: string; to: string; count?: number };

export type AresConsole = {
  name: string;
  revision: string;
  folders: string[]; // the folders of ares's repository it needs (git's cone mode also takes the files at each folder's parents)
  units: string[]; // ares's C++ translation units for it, and its C units (named .c) beside libco/libco.c, which every console has
  include?: string[]; // folders that its sources take headers from, beside those that every console's do
  own?: string; // a folder of this project whose headers take the place of ares's of the same names
  resource: string; // the header that ares's build generates from its pictures
  // What is changed in a copy of its sources before they are compiled.
  changes?: Change[];
  // Whether to build ares by its PROFILE_PERFORMANCE, which lets a cartridge's own processor run behind the console's
  // between their exchanges in place of keeping the two together at every step.
  apart: boolean;
};

// ares's PlayStation, for the driver test/<name>-ares-oracle.cpp.
export const aresPlayStation = (name: string, revision: string): AresConsole => ({
  name,
  revision,
  folders: ['ares/ps1', 'ares/component', 'thirdparty'],
  units: [
    ...['memory', 'system', 'expansion', 'disc', 'cpu', 'gpu', 'spu', 'mdec', 'interrupt', 'peripheral', 'dma', 'timer'].map((d) => `ares/ps1/${d}/${d}.cpp`),
    // The parts of the arcade boards that ares's PlayStation also describes.
    ...['processor/m68hc05/m68hc05', 'eeprom/parallel-flash/parallel-flash', 'eeprom/m93lcx6/m93lcx6', 'scsi/scsi', 'scsi/ncr53cf96/ncr53cf96',
      'scsi/cdrom/cdrom', 'io/upd4701/upd4701', 'flash/lh28f400/lh28f400', 'flash/mbm29f016a/mbm29f016a'].map((f) => `ares/component/${f}.cpp`),
  ],
  apart: false,
  resource: 'namespace Resource::Sprite::SuperFamicom { inline const unsigned char CrosshairGreen[1] = {}, CrosshairRed[1] = {}; }',
});

const has = (tool: string) => spawnSync(tool, ['--version']).status === 0;

// Where a console's sources and build are, in .cache.
export const aresFolder = (c: AresConsole): string => join(root, '.cache', 'ares', c.revision, c.name);

// ares's sources at the revision, fetched into .cache once.
function sources(c: AresConsole): string {
  const src = join(aresFolder(c), 'src');
  const at = () => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: src, encoding: 'utf8' }).stdout.trim();
  if (!existsSync(join(src, '.git')) || at() !== c.revision) {
    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: src, stdio: 'pipe' });
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/ares-emulator/ares.git');
    git('sparse-checkout', 'set', '--cone', 'ares/ares', 'libco', 'nall/nall', 'thirdparty/sljit', ...c.folders);
    git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', c.revision);
    git('checkout', '-q', 'FETCH_HEAD');
  }
  assert.equal(at(), c.revision, "ares's sources are at the revision this check was written for");
  assert.equal(spawnSync('git', ['status', '--porcelain'], { cwd: src, encoding: 'utf8' }).stdout, '', "ares's sources are unchanged");
  return src;
}

// ares's whole console with its driver, built into .cache once per revision and driver; null when the host lacks git
// or a compiler.
export async function aresOracle(c: AresConsole): Promise<string | null> {
  if (!has('git') || !has('c++') || !has('cc')) return null;
  const dir = aresFolder(c);
  const driver = join(root, 'test', `${c.name}-ares-oracle.cpp`);
  const written = [driver, ...(c.own ? readdirSync(c.own, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort() : [])];
  const exe = join(dir, `oracle-${sha256(Buffer.concat([...written.map((f) => readFileSync(f)), Buffer.from(JSON.stringify(c.changes ?? []))])).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  // Several test files build the same console, and may run at the same time: one builds it, and the others wait for it.
  const built = await holdsIn(new URL(`../.cache/test-locks/ares-${c.name}/`, import.meta.url)).exclusive();
  try {
    if (!existsSync(exe)) await build(c, dir, written, exe);
  } finally {
    built();
  }
  return exe;
}

// Copies the folders of the files that `changes` names, with the changes, and gives the copies' place.
function changed(src: string, dir: string, changes: Change[]): string {
  const to = join(dir, `changed-${sha256(Buffer.from(JSON.stringify(changes))).slice(0, 16)}`);
  rmSync(to, { recursive: true, force: true });
  for (const folder of new Set(changes.map((c) => dirname(c.file)))) cpSync(join(src, 'ares', folder), join(to, 'ares', folder), { recursive: true });
  for (const { file, from, to: instead, count = 1 } of changes) {
    const at = join(to, 'ares', file);
    const parts = readFileSync(at, 'utf8').split(from);
    assert.equal(parts.length - 1, count, `ares's ${file} has what a change replaces: ${from}`);
    writeFileSync(at, parts.join(instead));
  }
  return to;
}

async function build(c: AresConsole, dir: string, [driver, ...own]: string[], exe: string): Promise<void> {
  const src = sources(c);
  const gen = join(dir, 'gen');
  mkdirSync(join(gen, 'ares', 'resource'), { recursive: true });
  writeFileSync(join(gen, 'ares', 'resource', 'resource.hpp'), c.resource);
  const obj = join(dir, 'obj');
  mkdirSync(obj, { recursive: true });
  // sljit's settings are ares's, for its C unit and for the C++ units that give it their functions.
  const flags = ['-O1', '-w', '-DSLJIT_HAVE_CONFIG_PRE=1', '-DSLJIT_HAVE_CONFIG_POST=1', `-I${join(src, 'thirdparty')}`];
  const copies = c.changes ? changed(src, dir, c.changes) : null;
  const cpp = ['-std=c++20', ...(copies ? [`-I${join(copies, 'ares')}`] : []), ...(c.own ? [`-I${c.own}`] : []), ...flags, `-I${gen}`, `-I${join(src, 'ares')}`, `-I${src}`, `-I${join(src, 'nall')}`, ...(c.include ?? []).map((d) => `-I${join(src, d)}`), ...(c.apart ? ['-DPROFILE_PERFORMANCE'] : [])];
  // Each unit's object is named by what it is compiled from and how, and so is kept while only the driver changes.
  const objects: string[] = [];
  const queue: string[][] = [];
  for (const unit of [...[...c.units, 'nall/nall/nall.cpp', 'libco/libco.c'].map((u) => join(copies && existsSync(join(copies, u)) ? copies : src, u)), driver]) {
    const command = unit.endsWith('.c') ? ['cc', ...flags, '-c', unit] : ['c++', ...cpp, '-c', unit];
    const object = join(obj, `${sha256(new TextEncoder().encode([c.resource, ...(unit === driver ? [driver, ...own] : own).map((f) => readFileSync(f, 'utf8')), ...command].join('\n'))).slice(0, 16)}.o`);
    objects.push(object);
    if (!existsSync(object)) queue.push([...command, '-o', object]);
  }
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), queue.length) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const object = job[job.length - 1];
      await execFile(job[0], [...job.slice(1, -1), `${object}.part`], { maxBuffer: 1 << 26 });
      renameSync(`${object}.part`, object);
    }
  }));
  // The program has its name once it is whole.
  execFileSync('c++', ['-o', `${exe}.part`, ...objects, '-lpthread', '-ldl']);
  renameSync(`${exe}.part`, exe);
}
