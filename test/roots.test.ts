// Every root of every description in machines/ (web/roots.ts: the components the app offers to run) runs from its
// power-on state on every fast tier exactly as on the reference interpreter: the compiled tier in lockstep with the
// reference interpreter, and the closure and WebAssembly tiers in lockstep with the compiled tier (equality, so each
// then agrees with the reference interpreter too). It is the quick check of each description and each tier: a
// description that no longer elaborates, or a tier that compiles or runs one wrongly, fails here in seconds.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { elaborate } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm, wasmSupport } from '../src/wasm.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { machineSources, root, sources } from './load.ts';
import { roots } from '../web/roots.ts';

const TICKS = 2000;

const dirs = readdirSync(join(root, 'machines')).filter((d) => statSync(join(root, 'machines', d)).isDirectory()).sort();
for (const dir of dirs) {
  const own = sources(`machines/${dir}`);
  if (own.length === 0) continue;
  test(`every root of machines/${dir} runs ${TICKS} ticks from power-on on every fast tier as on the reference interpreter`, (t) => {
    const srcs = machineSources(dir);
    const names = roots(srcs, own);
    assert.ok(names.length > 0, `machines/${dir} has no root`);
    for (const name of names) {
      const d = elaborate(srcs, name);
      const v = lockstep(d, compiled, [], TICKS, { every: TICKS });
      if (v) assert.fail(`${name}, compiled tier: ${describe(v)}`);
      const w = lockstep(d, closures, [], TICKS, { every: TICKS, tiers: [compiled, closures] });
      if (w) assert.fail(`${name}, closure tier (a: compiled, b: closure): ${describe(w)}`);
      const unsupported = wasmSupport(d);
      if (unsupported === null) {
        const x = lockstep(d, wasm, [], TICKS, { every: TICKS, tiers: [compiled, wasm] });
        if (x) assert.fail(`${name}, WebAssembly tier (a: compiled, b: wasm): ${describe(x)}`);
      }
      t.diagnostic(`${name}: reference, compiled, closure${unsupported === null ? ', wasm' : ` (not wasm: ${unsupported})`}`);
    }
  });
}
