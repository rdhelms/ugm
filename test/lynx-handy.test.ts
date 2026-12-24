// Checks of the Atari Lynx (machines/lynx) and its chips (machines/suzy, machines/mikey) that the evidence checks of
// checks/lynx-handy.ts and checks/lynx-console-handy.ts rest on and do not themselves make: Handy, built at test time from
// its sources with test/lynx-handy-oracle.cpp, prints for each of the checks' runs exactly the bytes whose SHA-256 the
// checks record.

import { partsOnlyTest } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { HANDY_MIKEY_SAW, HANDY_REVISION, HANDY_SUZY_SAW, MIKEY_RUNS, SUZY_RUNS, forHandy } from '../checks/lynx-handy.ts';
import { CONSOLE_RUNS, HANDY_CONSOLE_SAW, forHandy as consoleForHandy } from '../checks/lynx-console-handy.ts';
import { root } from './load.ts';
import { sourcesAt } from './repository.ts';

const has = (tool: string): boolean => spawnSync(tool, ['--version']).status === 0;

// Handy draws a sprite's quarter from the horizontal offset of the first quarter that shows anything in the list, when
// the sprite's own first quarter shows nothing: it sets that offset with the lines. Here each sprite's first quarter
// sets both, as it does the vertical one in Handy.
const OFFSET = 'if(loop==0)\tvquadoff=vsign;';
const BOTH = 'if(loop==0) { vquadoff=vsign; hquadoff=hsign; }';

// The program, built into .cache once; null when the host lacks git or a C++ compiler.
function handy(): string | null {
  if (!has('git') || !has('c++')) return null;
  const dir = join(root, '.cache', 'handy', HANDY_REVISION);
  const driver = join(root, 'test', 'lynx-handy-oracle.cpp');
  const own = join(root, 'test', 'handy');
  const written = [readFileSync(driver, 'utf8'), readFileSync(join(own, 'blip', 'Stereo_Buffer.h'), 'utf8'), BOTH];
  const exe = join(dir, `oracle-${sha256(new TextEncoder().encode(written.join('\n'))).slice(0, 16)}`);
  if (existsSync(exe)) return exe;
  const src = sourcesAt('https://github.com/libretro/libretro-handy.git', HANDY_REVISION, ['lynx', 'libretro', 'libretro-common/include'], join(dir, 'src'));
  const parts = readFileSync(join(src, 'lynx', 'susie.cpp'), 'latin1').split(OFFSET);
  assert.equal(parts.length, 2, "Handy's susie.cpp sets the quarters' offsets in one place");
  const susie = join(dir, 'susie.cpp');
  writeFileSync(susie, parts.join(BOTH), 'latin1');
  const include = [own, ...['lynx', 'libretro', 'libretro-common/include'].map((d) => join(src, d))].map((d) => `-I${d}`);
  const units = ['cart', 'memmap', 'mikie', 'ram', 'system'].map((unit) => join(src, 'lynx', `${unit}.cpp`));
  execFileSync('c++', ['-O1', '-w', '-std=gnu++17', '-DWANT_CRC32', ...include, '-o', `${exe}.part`, driver, susie, ...units]);
  renameSync(`${exe}.part`, exe);
  return exe;
}

partsOnlyTest("Handy prints, for each run of checks/lynx-handy.ts and checks/lynx-console-handy.ts, the bytes whose SHA-256 the checks record", (t) => {
  const exe = handy();
  if (!exe) return t.skip('this host has no git or no C++ compiler');
  const gives = (input: Uint8Array): string => sha256(new Uint8Array(execFileSync(exe, { input, maxBuffer: 1 << 26 })));
  for (const [runs, saw] of [[SUZY_RUNS, HANDY_SUZY_SAW], [MIKEY_RUNS, HANDY_MIKEY_SAW]] as const) {
    assert.equal(runs.length, saw.length);
    runs.forEach((run, k) => assert.equal(gives(forHandy(run.commands())), saw[k], run.name));
  }
  assert.equal(CONSOLE_RUNS.length, HANDY_CONSOLE_SAW.length);
  CONSOLE_RUNS.forEach((run, k) => assert.equal(gives(consoleForHandy(run)), HANDY_CONSOLE_SAW[k], run.name));
});
