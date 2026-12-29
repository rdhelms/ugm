// A check of the AICA (machines/aica) that the evidence check checks/aica-caique.ts rests on and does not itself make: caique's
// sample model (MIT), whose sources at the check's revision are fetched at test time and never stored in this repository, compiled with
// test/aica-caique-oracle.cpp by the host's C++ compiler, gives for each part exactly the numbers whose SHA-256 the check records.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CAIQUE_REVISION, aica } from '../checks/aica-caique.ts';
import { digest } from '../checks/saturn-ymir.ts';
import { root } from './load.ts';
import { sourcesAt } from './repository.ts';

test("caique's sample model of the AICA gives, for each part of checks/aica-caique.ts, the numbers whose SHA-256 the check records", (t) => {
  if (spawnSync('c++', ['--version']).status !== 0) return t.skip('this host has no C++ compiler');
  const model = join(sourcesAt('https://github.com/skmp/caique-rtl', CAIQUE_REVISION, ['model/sample-model', 'model/src'], join(root, '.cache', 'caique', CAIQUE_REVISION)), 'model', 'sample-model');
  const dir = mkdtempSync(join(tmpdir(), 'aica-'));
  try {
    const exe = join(dir, 'oracle');
    execFileSync('c++', ['-O2', `-I${model}`, '-o', exe, join(root, 'test', 'aica-caique-oracle.cpp'), join(model, 'aica_model.cpp')]);
    assert.deepEqual(aica.units.map((_, unit) => digest(Array.from({ length: aica.cases }, (_, k) => {
      const out = execFileSync(exe, { input: new Uint8Array(Uint32Array.from(aica.orders(unit, k)).buffer), maxBuffer: 1 << 28 });
      return new Uint32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.length));
    }))), aica.saw);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
