// The emulator SkyEmu (https://github.com/skylersaleh/SkyEmu, MIT), built headless for the tests that compare UGM's
// descriptions with it. Its sources are fetched at test time and never stored in this repository.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { SKYEMU_REVISION } from '../checks/arm946e-s-skyemu.ts';
import { root } from './load.ts';
import { sourcesAt } from './repository.ts';

const has = (tool: string): boolean => spawnSync(tool, ['--version']).status === 0;

// The program that a driver of this folder makes with SkyEmu's sources, built into .cache once; null when the host lacks git
// or a C compiler.
export function skyemuOracle(driver: string): string | null {
  if (!has('git') || !has('cc')) return null;
  const file = join(root, 'test', driver);
  const dir = join(root, '.cache', 'skyemu', SKYEMU_REVISION);
  const exe = join(dir, `${driver.replace(/\.c$/, '')}-${sha256(readFileSync(file)).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  const src = sourcesAt('https://github.com/skylersaleh/SkyEmu.git', SKYEMU_REVISION, ['src'], join(dir, 'src'));
  execFileSync('cc', ['-O1', '-w', '-std=gnu11', `-I${join(src, 'src')}`, '-o', `${exe}.part`, file, '-lm']);
  renameSync(`${exe}.part`, exe);
  return exe;
}
