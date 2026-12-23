// A program built ahead of time (programModule), loaded as a module of its own. Its file's name is known only when it
// runs, so what this file depends on cannot be told from its text (code.ts); compiled.test.ts, whose tests keep their
// passes by that, holds the other tests of the compiled tier.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { elaborate } from '../src/index.ts';
import { precompiled, programModule, type Factory } from '../src/compile.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { randomDescription } from './random.ts';
import { mos6502, randomState, scripted, SCRIPTED_HASH, square } from './scripted.ts';

test('a program built ahead of time as a module runs its Design without evaluating code, and no other Design', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-'));
  try {
    const designs = [square(), mos6502()];
    const modules: { key: string; create: Factory }[] = [];
    for (const [i, d] of designs.entries()) {
      const m = programModule(d);
      const file = join(dir, `program${i}.js`);
      writeFileSync(file, m.text);
      const loaded = (await import(pathToFileURL(file).href)) as { key: string; create: Factory };
      assert.equal(loaded.key, m.key);
      modules.push(loaded);
    }
    const tier = precompiled(modules);
    assert.equal(scripted(tier).hash(), SCRIPTED_HASH);
    const r = lockstep(mos6502(), tier, [], 300, { every: 50, start: randomState(mos6502(), 7) });
    if (r) assert.fail(describe(r));
    const g = randomDescription(1);
    const other = elaborate([{ file: 'random.ugm', text: g.text }], g.root);
    assert.throws(() => tier(other), /no program built ahead of time/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
