// Checks of generation 4 of the x86 family (machines/x86, machines/i486) that the evidence check checks/i486-host.ts
// rests on and does not itself make: the x86-64 processor that runs this test, driven by test/i486-host-oracle.c
// (UGM's own, compiled by the host's C compiler), gives for each unit of the check's cases exactly the lines whose
// SHA-256 the check records. On a host that is not x86-64, or has no C compiler, there is no such processor to ask,
// and the test is skipped.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { arch } from 'node:os';
import { join } from 'node:path';
import { sha256 } from '../src/index.ts';
import { HOST_SAW, UNITS, caseLine, unitCases } from '../checks/i486-host.ts';
import { root } from './load.ts';

// The driver, built into .cache.
function oracle(): string | null {
  if (arch() !== 'x64' || spawnSync('cc', ['--version']).status !== 0) return null;
  const dir = join(root, '.cache', 'i486-host');
  mkdirSync(dir, { recursive: true });
  const exe = join(dir, 'i486-host-oracle');
  if (!existsSync(exe)) execFileSync('cc', ['-O2', '-o', exe, join(root, 'test', 'i486-host-oracle.c')]);
  return exe;
}

test('the host processor gives, for each unit of checks/i486-host.ts, the lines whose SHA-256 the check records', (t) => {
  const exe = oracle();
  if (!exe) return t.skip('this host is not x86-64 or has no C compiler');
  assert.equal(UNITS.length, HOST_SAW.length);
  UNITS.forEach((u, k) => {
    const input = unitCases(k).map(caseLine).join('\n') + '\n';
    const out = execFileSync(exe, { input, maxBuffer: 1 << 28 });
    assert.equal(sha256(new Uint8Array(out)), HOST_SAW[k], u.id);
  });
});
