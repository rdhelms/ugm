// Every root of every description in machines/ (web/roots.ts: the components the app offers to run) runs from its
// power-on state on every fast tier exactly as on the reference interpreter: the compiled tier in lockstep with the
// reference interpreter, and the closure and WebAssembly tiers in lockstep with the compiled tier (equality, so each
// then agrees with the reference interpreter too). It is the quick check of each description and each tier: a
// description that no longer elaborates, or a tier that compiles or runs one wrongly, fails here in seconds. The roots
// run with each value that a setup (setups.json) lets a person choose for a parameter, and as each game set (sets.json)
// needs them, too.
//
// No function of a root's WebAssembly module is larger than LARGEST: a browser optimises each function whole, in memory
// that grows faster than its size. A PlayStation whose loop was one function of 457,610 bytes took more than 5 GB in
// Chromium, which ended the page.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { elaborate } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { wasm, wasmProgram, wasmSupport } from '../src/wasm.ts';
import { describe, lockstep } from '../src/lockstep.ts';
import { keptTest } from './kept-test.ts';
import { machineSources, root, sources } from './load.ts';
import { roots } from '../web/roots.ts';
import { parseSets, type Sets } from '../web/sets.ts';
import { parseSetups, rootWith, type Setup } from '../web/setup.ts';

const TICKS = 2000;
const LARGEST = 200_000; // bytes

// The size in bytes of the largest function of a WebAssembly module.
function largestFunction(module: Uint8Array): number {
  let at = 8;
  const number = (): number => {
    let n = 0;
    for (let shift = 0; ; shift += 7) {
      const b = module[at++];
      n += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return n;
    }
  };
  for (;;) {
    const section = module[at++];
    const size = number();
    if (section !== 10) { at += size; continue; }
    let largest = 0;
    for (let left = number(); left > 0; left--) {
      const n = number();
      largest = Math.max(largest, n);
      at += n;
    }
    return largest;
  }
}

const fileOf = (dir: string, name: string): string => join(root, 'machines', dir, name);
function setsOf(dir: string): Sets | null {
  const file = fileOf(dir, 'sets.json');
  return existsSync(file) ? parseSets(JSON.parse(readFileSync(file, 'utf8')), file) : null;
}
function setupsOf(dir: string): Setup[] {
  const file = fileOf(dir, 'setups.json');
  return existsSync(file) ? parseSetups(JSON.parse(readFileSync(file, 'utf8')), file, () => new Uint8Array(1), setsOf(dir)).setups : [];
}

// The roots of a machine's game sets, and those of its setups with each value offered for a parameter, the others at
// their first choice.
function setupRoots(dir: string): string[] {
  const sets = setsOf(dir);
  const ofSets = sets?.sets.map((s) => s.root) ?? [];
  const setups = setupsOf(dir);
  return ofSets.concat(setups.flatMap((s) => s.roots.flatMap((r) => Object.entries(s.parameters).flatMap(([name, p]) => p.choices.map(([, value]) => rootWith(s, r, { [name]: value }))))));
}

const dirs = readdirSync(join(root, 'machines')).filter((d) => statSync(join(root, 'machines', d)).isDirectory()).sort();
for (const dir of dirs) {
  const own = sources(`machines/${dir}`);
  if (own.length === 0) continue;
  const title = `every root of machines/${dir} runs ${TICKS} ticks from power-on on every fast tier as on the reference interpreter`;
  test(title, keptTest(import.meta.url, title, () => [machineSources(dir), setupRoots(dir)], (t) => {
    const srcs = machineSources(dir);
    const names = roots(srcs, own);
    assert.ok(names.length > 0, `machines/${dir} has no root`);
    for (const name of new Set([...names, ...setupRoots(dir)])) {
      const d = elaborate(srcs, name);
      const v = lockstep(d, compiled, [], TICKS, { every: TICKS });
      if (v) assert.fail(`${name}, compiled tier: ${describe(v)}`);
      const w = lockstep(d, closures, [], TICKS, { every: TICKS, tiers: [compiled, closures] });
      if (w) assert.fail(`${name}, closure tier (a: compiled, b: closure): ${describe(w)}`);
      const unsupported = wasmSupport(d);
      if (unsupported === null) {
        const largest = largestFunction(wasmProgram(d).bytes);
        assert.ok(largest <= LARGEST, `${name}: a function of its WebAssembly module has ${largest} bytes`);
        const x = lockstep(d, wasm, [], TICKS, { every: TICKS, tiers: [compiled, wasm] });
        if (x) assert.fail(`${name}, WebAssembly tier (a: compiled, b: wasm): ${describe(x)}`);
      }
      t.diagnostic(`${name}: reference, compiled, closure${unsupported === null ? ', wasm' : ` (not wasm: ${unsupported})`}`);
    }
  }));
}

test('each root of each setup has every storage that the setup fills', () => {
  for (const dir of dirs) for (const setup of setupsOf(dir)) for (const name of setup.roots) {
    const has = elaborate(machineSources(dir), rootWith(setup, name)).host.media.map((m) => m.name);
    assert.deepEqual(Object.keys(setup.storages).filter((s) => !has.includes(s)), [], `machines/${dir}, ${setup.name}, ${name}`);
  }
});
