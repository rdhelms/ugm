// Checks of the Atari ST (machines/atari-st) that the evidence check checks/atari-st-hatari.ts rests on and does not
// itself make: Hatari, built at test time from its published sources, shows for each of the check's runs exactly the
// pictures whose SHA-256 the check records. Only what Hatari shows is used: its sources are GPL-2.0-or-later and nothing
// of them is stored here or read into UGM's description.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFile as execFileCallback, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { EMUTOS, EMUTOS_STE, HATARI_REVISION, RUNS, colourBits, emutos, hashesOf, ofHatari, type Run } from '../checks/atari-st-hatari.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';

const execFile = promisify(execFileCallback);
const DIR = join(root, '.cache', 'hatari', HATARI_REVISION);
const has = (tool: string, ...args: string[]) => spawnSync(tool, args).status === 0;

// Hatari at the revision, built into .cache once; null when the host lacks what its build needs.
function hatari(): string | null {
  const exe = join(DIR, 'build', 'src', 'hatari');
  if (existsSync(exe)) return exe;
  if (!has('git', '--version') || !has('cmake', '--version') || !has('make', '--version') || !has('sdl2-config', '--version')) return null;
  const src = join(DIR, 'src');
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  const run = (cwd: string, tool: string, ...args: string[]) => execFileSync(tool, args, { cwd, stdio: 'pipe', maxBuffer: 1 << 28, encoding: 'utf8' });
  run(src, 'git', 'init', '-q');
  run(src, 'git', 'fetch', '-q', '--depth', '1', 'https://github.com/hatari/hatari.git', HATARI_REVISION);
  run(src, 'git', 'checkout', '-q', 'FETCH_HEAD');
  assert.equal(run(src, 'git', 'rev-parse', 'HEAD').trim(), HATARI_REVISION);
  run(DIR, 'cmake', '-S', src, '-B', join(DIR, 'build'), '-DCMAKE_BUILD_TYPE=Release');
  run(DIR, 'cmake', '--build', join(DIR, 'build'), '--target', 'hatari', '-j', String(availableParallelism()));
  return exe;
}

// 5 of Hatari's pictures from the one numbered `run.pictures`, each taken near its end by Hatari's debugger. Hatari runs at
// the machine's speed, because it leaves out pictures when it runs faster.
async function shown(exe: string, run: Run, k: number): Promise<Uint8Array[]> {
  const dir = join(DIR, `run${k}`);
  const ste = run.root.startsWith('atari_ste'), mono = run.root.endsWith('_mono');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'tos.img'), await emutos(nodeEnv, ste ? EMUTOS_STE : EMUTOS));
  writeFileSync(join(dir, 'disk.st'), run.disk());
  const five = [0, 1, 2, 3, 4].map((n) => join(dir, `picture${n}`));
  five.forEach((file, n) => writeFileSync(`${file}.txt`, `screenshot ${file}.png\n${n === 4 ? 'quit\n' : ''}`));
  writeFileSync(join(dir, 'when.txt'), five.map((file, n) =>
    `b VBL = ${run.pictures + n} && HBL > ${mono ? 480 : 305} :once :quiet :file ${file}.txt\n`).join(''));
  const args = ['--configfile', '/dev/null', '--confirm-quit', 'no', '--tos', 'tos.img', '--machine', ste ? 'ste' : 'st', '--memsize', '1', '--cpu-exact', 'on', '--compatible', 'on',
    '--video-timing', 'ws3', '--fast-forward', 'no', '--frameskips', '0', '--run-vbls', String(run.pictures + 8), '--sound', 'off', '--statusbar', 'no', '--drive-led', 'no',
    '--borders', 'on', '--monitor', mono ? 'mono' : 'rgb', '--disk-a', 'disk.st', '--fastfdc', 'off', '--parse', join(dir, 'when.txt')];
  const running = execFile(exe, args, { cwd: dir, env: { ...process.env, HOME: dir, SDL_VIDEODRIVER: 'dummy', SDL_AUDIODRIVER: 'dummy' }, timeout: 240000 });
  running.child.stdin!.end(); // its debugger waits for no command
  await running;
  return Promise.all(five.map((file) => ofHatari(new Uint8Array(readFileSync(`${file}.png`)), colourBits(run.root))));
}

partsOnlyTest('Hatari shows, for each run of checks/atari-st-hatari.ts, the pictures whose SHA-256 the check records', async (t) => {
  const exe = hatari();
  if (!exe) return t.skip('this host has no git, CMake, make or SDL2 headers');
  // Four at a time, so that each has a processor of its own.
  const saw: string[][] = [];
  for (let k = 0; k < RUNS.length; k += 4) {
    saw.push(...await Promise.all(RUNS.slice(k, k + 4).map(async (run, n) => hashesOf(await shown(exe, run, k + n)))));
  }
  assert.deepEqual(saw, RUNS.map((r) => r.hashes));
});
