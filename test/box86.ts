// 86Box (GPL-2.0-or-later), an outside implementation that checks compare descriptions with: the files of one of its
// devices and the headers they include, fetched at test time at the check's revision, pinned by SHA-256 and never
// stored in this repository, compiled by the host's C compiler with a driver of UGM's own (test/*-86box-oracle.c)
// into .cache, once per revision and content of the driver.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { nodeEnv } from './corpus.ts';
import { root } from './load.ts';
import type { Command as SlotCommand } from '../checks/ega-86box.ts';

// The built driver test/<name>-86box-oracle.c with 86Box's `files` (path and SHA-256) at `revision`, of which those
// under src/video/ are compiled; null when the host has no C compiler.
export async function box86Oracle(name: string, revision: string, files: [string, string][]): Promise<string | null> {
  if (spawnSync('cc', ['--version']).status !== 0) return null;
  const driver = join(root, 'test', `${name}-86box-oracle.c`);
  const dir = join(root, '.cache', `86box-${name}`, revision);
  const exe = join(dir, `${name}-oracle-${sha256(readFileSync(driver)).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  for (const [path, hash] of files) {
    const bytes = await nodeEnv.fetch(`https://raw.githubusercontent.com/86Box/86Box/${revision}/${path}`);
    assert.equal(sha256(bytes), hash, `86Box's ${path} at the revision this check was written for`);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  const sources = files.map(([path]) => path).filter((path) => path.startsWith('src/video/')).map((path) => join(dir, path));
  execFileSync('cc', ['-O2', `-I${join(dir, 'src', 'include')}`, `-I${join(dir, 'src', 'cpu')}`, '-o', exe,
    driver, ...sources, '-lm']);
  return exe;
}

// A card's slot commands (checks/ega-86box.ts) in the text that the EGA's and the VGA's drivers read.
export function slotText(commands: SlotCommand[]): string {
  const hex = (n: number) => n.toString(16);
  return commands.map((c) => ('out' in c ? `o ${hex(c.out)} ${hex(c.value)}` : 'in' in c ? `i ${hex(c.in)}` : 'read' in c ? `r ${hex(c.read)}`
    : `w ${hex(c.at)} ${c.bytes.map((b) => hex(b).padStart(2, '0')).join('')}`)).join('\n');
}
