// The sources of a program that a test compiles to compare UGM with it: folders of its git repository at one revision.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

// Fetched into `into` once by git, which holds every file to the revision's hashes, and never stored in this repository.
// git's cone mode also takes the files at each folder's parents.
export function sourcesAt(url: string, revision: string, folders: readonly string[], into: string): string {
  const git = (...args: string[]): string => spawnSync('git', args, { cwd: into, encoding: 'utf8' }).stdout;
  if (!existsSync(join(into, '.git')) || git('rev-parse', 'HEAD').trim() !== revision) {
    rmSync(into, { recursive: true, force: true });
    mkdirSync(into, { recursive: true });
    for (const args of [
      ['init', '-q'],
      ['remote', 'add', 'origin', url],
      ['sparse-checkout', 'set', '--cone', ...folders],
      ['fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', revision],
      ['checkout', '-q', 'FETCH_HEAD'],
    ]) execFileSync('git', args, { cwd: into, stdio: 'pipe' });
  }
  assert.equal(git('rev-parse', 'HEAD').trim(), revision, `the sources of ${url} are at the revision this check was written for`);
  assert.equal(git('status', '--porcelain'), '', `the sources of ${url} are unchanged`);
  return into;
}
