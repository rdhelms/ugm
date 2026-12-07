// Kept runs (test/kept.ts): what makes a check's run current, and that every check's run depends only on what is
// hashed.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { CHECKS } from '../checks/index.ts';
import type { CheckEnv } from '../src/evidence.ts';
import { codeHash, forced, graphHash, importsOf, keep, keptRun, reading } from './kept.ts';
import { root } from './load.ts';

test('the imports of a module are found, and an import by a computed name cannot be followed', () => {
  assert.deepEqual(importsOf(`import { a } from './a.ts';\nimport type { B } from "../b.ts";\nexport { c } from './c.ts';\nimport './d.ts';\nconst e = await import('./e.ts');`),
    ['./a.ts', '../b.ts', './c.ts', './d.ts', './e.ts']);
  assert.equal(importsOf('const m = await import(name);'), null);
  assert.equal(importsOf('const m = await import(`./${name}.ts`);'), null);
});

test('the hash of a module covers every module it imports, transitively, and nothing else', () => {
  const files: Record<string, string> = {
    '/r/checks/x.ts': `import { y } from '../src/y.ts';`,
    '/r/src/y.ts': `import { z } from './z.ts'; import { createHash } from 'node:crypto';`,
    '/r/src/z.ts': 'export const z = 1;',
    '/r/src/other.ts': 'export const o = 1;',
  };
  const hash = (f: Record<string, string>, node = 'v22') => graphHash('/r/checks/x.ts', '/r', (p) => f[p] ?? null, node);
  const h = hash(files);
  assert.match(h ?? '', /^[0-9a-f]{64}$/);
  assert.equal(hash({ ...files, '/r/src/other.ts': 'export const o = 2;' }), h, 'a module it does not import');
  assert.notEqual(hash({ ...files, '/r/src/z.ts': 'export const z = 2;' }), h, 'a module it imports through another');
  assert.notEqual(hash(files, 'v24'), h, 'the Node version');
  assert.equal(hash({ ...files, '/r/src/z.ts': 'await import(name);' }), null, 'an import by a computed name');
  assert.equal(hash({ ...files, '/r/src/missing.ts': '', '/r/src/z.ts': `import './gone.ts';` }), null, 'a module that is not there');
  const withPackage = { ...files, '/r/src/z.ts': `import { p } from 'some-package';`, '/r/package-lock.json': '{"v":1}' };
  assert.notEqual(hash({ ...withPackage, '/r/package-lock.json': '{"v":2}' }), hash(withPackage), 'a package, by the lockfile');
});

test('a kept run is current only while its code, its units and every file it read are unchanged', async () => {
  const content = new Map<string, string>([['a.ugm', 'one'], ['b.ugm', 'two'], ['d/x.ugm', 'three']]);
  const fetched = new Map<string, Uint8Array>([['https://x/f', new Uint8Array([1, 2])]]);
  const env: CheckEnv = {
    text: async (p) => content.get(p) ?? Promise.reject(new Error(`no ${p}`)),
    list: async (p) => [...content.keys()].filter((k) => k.startsWith(`${p}/`)).map((k) => k.slice(p.length + 1)).sort(),
    fetch: async (u) => fetched.get(u) ?? Promise.reject(new Error(`no ${u}`)),
    own: async () => null,
  };
  const r = reading(env);
  await r.env.text('a.ugm');
  await r.env.fetch('https://x/f');
  assert.deepEqual(await r.env.list('d'), ['x.ugm']);
  assert.deepEqual(r.inputs.map((i) => [i.kind, i.name]), [['text', 'a.ugm'], ['fetch', 'https://x/f'], ['list', 'd']]);
  const name = `kept-test-${process.pid}`;
  const result = { check: 'c', unit: 'u', items: [] };
  try {
    keep(name, { code: 'k', units: ['u1'], inputs: r.inputs, result });
    assert.deepEqual((await keptRun(name, 'k', ['u1'], env))?.result, result);
    assert.equal(await keptRun(name, 'other code', ['u1'], env), null, 'other code');
    assert.equal(await keptRun(name, 'k', ['u2'], env), null, 'other units');
    assert.equal(await keptRun(name, 'k', null, env), null, 'the whole run');
    content.set('b.ugm', 'changed');
    assert.notEqual(await keptRun(name, 'k', ['u1'], env), null, 'a file it did not read');
    content.set('a.ugm', 'changed');
    assert.equal(await keptRun(name, 'k', ['u1'], env), null, 'a file it read');
    content.set('a.ugm', 'one');
    content.set('d/x.ugm', 'changed');
    assert.notEqual(await keptRun(name, 'k', ['u1'], env), null, 'a file of a directory it listed, which it did not read');
    content.set('d/y.ugm', 'new');
    assert.equal(await keptRun(name, 'k', ['u1'], env), null, 'a directory it listed');
    content.delete('d/y.ugm');
    fetched.set('https://x/f', new Uint8Array([1, 3]));
    assert.equal(await keptRun(name, 'k', ['u1'], env), null, 'a file it fetched');
    fetched.delete('https://x/f');
    assert.equal(await keptRun(name, 'k', ['u1'], env), null, 'a file it can no longer fetch');
  } finally {
    rmSync(join(root, '.cache', 'kept', `${name}.json`), { force: true });
  }
});

test('UGM_RERUN names the checks to rerun from scratch, or all of them', () => {
  assert.equal(forced('a', ''), false);
  assert.equal(forced('a', 'all'), true);
  assert.equal(forced('a', 'b, a'), true);
  assert.equal(forced('a', 'ab'), false);
});

test('every check\'s code can be hashed, and reads the world only through its CheckEnv', async () => {
  for (const check of CHECKS) assert.ok(await codeHash(check), `check ${check.id}: its code cannot be hashed`);
  // Every module of every check's code: none reads files, the process's environment, the time of day or a random
  // number except through the CheckEnv (a timing of its own, which goes into its notes, is no input).
  const seen = new Set<string>();
  const pending = ['checks/index.ts'];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(join(root, file), 'utf8');
    assert.doesNotMatch(text, /from\s*['"]node:|\bprocess\.|\bMath\.random\b|\bDate\b/, `${file} reads something other than its CheckEnv`);
    for (const spec of importsOf(text) ?? []) if (spec.startsWith('.')) pending.push(join(file, '..', spec).replace(/\\/g, '/'));
  }
  assert.ok(seen.size > CHECKS.length / 4, `${seen.size} modules`);
});
