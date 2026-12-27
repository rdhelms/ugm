// Kept runs (test/kept.ts): what makes a check's run current, and that every check's run depends only on what is
// hashed.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECKS } from '../checks/index.ts';
import type { Check, CheckEnv, CheckResult, Claim } from '../src/evidence.ts';
import { codeHash, forced, graphHash, importsOf, keep, keptName, keptRun, proofOf, provedHere, reading } from './kept.ts';
import { keptTest } from './kept-test.ts';
import { root } from './load.ts';
import { sha256 } from '../src/sha256.ts';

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
    keep(name, { code: 'k', units: ['u1'], inputs: r.inputs, result, proved: null });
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
    // A host that says what it holds has no file fetched for the comparison, and compares one that it holds.
    const holding = (held: Uint8Array | null) => ({ ...env, held: () => held });
    assert.notEqual(await keptRun(name, 'k', ['u1'], holding(null)), null, 'a fetched file that the host does not hold');
    assert.notEqual(await keptRun(name, 'k', ['u1'], holding(new Uint8Array([1, 2]))), null, 'a fetched file that the host holds');
    assert.equal(await keptRun(name, 'k', ['u1'], holding(new Uint8Array([1, 3]))), null, 'a fetched file that the host holds otherwise');
  } finally {
    rmSync(join(root, '.cache', 'kept', name), { recursive: true, force: true });
  }
});

test('a kept run names the CI run that ran it, and its commit, and a run outside CI names none', () => {
  assert.deepEqual(provedHere({ GITHUB_ACTIONS: 'true', GITHUB_SHA: 'abc', GITHUB_RUN_ID: '12' }), { commit: 'abc', run: '12' });
  assert.equal(provedHere({ GITHUB_SHA: 'abc', GITHUB_RUN_ID: '12' }), null);
  assert.equal(provedHere({}), null);
});

test('an input that a check reads again is kept once, with each content it had, also in a run kept with repetitions', async () => {
  let content = 'one';
  const env: CheckEnv = { text: async () => content, list: async () => ['x'], fetch: async () => new Uint8Array([1]), own: async () => null };
  const r = reading(env);
  for (let k = 0; k < 3; k++) {
    await r.env.text('a');
    await r.env.list('a');
    await r.env.fetch('a');
  }
  assert.deepEqual(r.inputs.map((i) => i.kind), ['text', 'list', 'fetch']);
  const once = [...r.inputs];
  content = 'two';
  await r.env.text('a');
  assert.equal(r.inputs.length, 4, 'the same file with another content');
  content = 'one';
  const dir = mkdtempSync(join(tmpdir(), 'ugm-kept-'));
  try {
    const run = { code: 'k', units: null, result: { check: 'c', unit: 'u', items: [] }, proved: null };
    keep('c', { ...run, inputs: [...once, ...once, ...once] }, dir);
    assert.deepEqual(await keptRun('c', 'k', null, env, dir), { ...run, inputs: once });
    const [file, ...others] = readdirSync(join(dir, 'c'));
    assert.deepEqual(others, []);
    assert.deepEqual((JSON.parse(readFileSync(join(dir, 'c', file), 'utf8')) as { inputs: unknown }).inputs, once, 'the file in the store');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a claim is proved at a checkout by kept runs of its check, whole or every share, on its inputs now, whose results give it; and by nothing else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-kept-'));
  try {
    const content = new Map([['a.ugm', 'one']]);
    const env: CheckEnv = {
      text: async (p) => content.get(p) ?? Promise.reject(new Error(`no ${p}`)),
      list: async () => [], fetch: async (u) => Promise.reject(new Error(`no ${u}`)), own: async () => null,
    };
    const units = ['u0', 'u1', 'u2'];
    const check: Check = { id: 'c', machine: 'm', divide: { slices: 2, units: async () => units }, run: async () => ({ check: 'c', unit: 'opcode', items: [] }) };
    const claim = { id: 'k', subject: 's', statement: 's', evidence: 'corpus', check: 'c', expect: { unit: 'opcode', total: 3, passing: 3 },
      source: { name: 'n', url: 'u', revision: 'r', licence: 'l', origin: { kind: 'not-stated', url: 'o' } } } as Claim;
    const result = (ids: string[], failing: string[] = []): CheckResult => ({ check: 'c', unit: 'opcode', items: ids.map((id) => ({ id, passed: failing.includes(id) ? 0 : 1, total: 1, failures: [] })) });
    const inputs = [{ kind: 'text' as const, name: 'a.ugm', sha256: sha256(new TextEncoder().encode('one')) }];
    const proof = (division?: { slice: number; slices: number }) => (division ? { commit: `s${division.slice}`, run: String(division.slice) } : { commit: 'w', run: '9' });
    const share = (slice: number, failing: string[] = []) => {
      const ids = units.filter((_, k) => k % 2 === slice - 1);
      keep(keptName('c', { slice, slices: 2 }), { code: 'h', units: ids, inputs, result: result(ids, failing), proved: proof({ slice, slices: 2 }) }, dir);
    };
    assert.equal(await proofOf('m', claim, check, env, dir, 'h'), null, 'no kept run');
    share(1);
    assert.equal(await proofOf('m', claim, check, env, dir, 'h'), null, 'one share of two');
    share(2, ['u1']);
    assert.equal(await proofOf('m', claim, check, env, dir, 'h'), null, 'a share whose result does not give the claim');
    rmSync(join(dir, keptName('c', { slice: 2, slices: 2 })), { recursive: true });
    share(2);
    assert.deepEqual(await proofOf('m', claim, check, env, dir, 'h'), [proof({ slice: 1, slices: 2 }), proof({ slice: 2, slices: 2 })], 'every share');
    assert.equal(await proofOf('m', claim, check, env, dir, 'other code'), null, 'other code');
    keep('c', { code: 'h', units: null, inputs, result: result(units), proved: proof() }, dir);
    assert.deepEqual(await proofOf('m', claim, check, env, dir, 'h'), [proof()], 'the whole run');
    content.set('a.ugm', 'changed');
    assert.equal(await proofOf('m', claim, check, env, dir, 'h'), null, 'a file read that has changed');
    content.set('a.ugm', 'one');
    assert.equal(await proofOf('m', claim, { ...check, own: [{ name: 'x', bytes: 1, sha256: 'a'.repeat(64) }] }, env, dir, 'h'), null, 'a check of a person\'s own copy');
    // The runs of one check on other inputs are kept beside each other.
    keep('c', { code: 'h2', units: null, inputs, result: result(units), proved: { commit: 'x', run: '10' } }, dir);
    assert.deepEqual(await proofOf('m', claim, check, env, dir, 'h'), [proof()]);
    assert.deepEqual(await proofOf('m', claim, check, env, dir, 'h2'), [{ commit: 'x', run: '10' }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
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
  // number except through the CheckEnv (a timing of its own, which goes into its notes, is no input; Date between two
  // slashes is a directory's name).
  const seen = new Set<string>();
  const pending = ['checks/index.ts'];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(join(root, file), 'utf8');
    assert.doesNotMatch(text, /from\s*['"]node:|\bprocess\.|\bMath\.random\b|(?<!\/)\bDate\b|\bDate\b(?!\/)/, `${file} reads something other than its CheckEnv`);
    for (const spec of importsOf(text) ?? []) if (spec.startsWith('.')) pending.push(join(file, '..', spec).replace(/\\/g, '/'));
  }
  assert.ok(seen.size > CHECKS.length / 4, `${seen.size} modules`);
});

test('the code of a check is the module that makes it, not the list of all checks', async () => {
  const check = CHECKS.find((c) => c.id === 'uxn-opctest')!;
  assert.equal(await codeHash(check), graphHash(join(root, 'checks', 'uxn-tests.ts'), root, (x) => (existsSync(x) ? readFileSync(x, 'utf8') : null), process.version));
});

test('the code of every test file whose tests keep their own passes can be hashed, so that they do', () => {
  const files = readdirSync(join(root, 'test')).filter((f) => f.endsWith('.test.ts') && importsOf(readFileSync(join(root, 'test', f), 'utf8'))?.includes('./kept-test.ts'));
  assert.ok(files.length > 0);
  for (const f of files) if (f !== 'kept.test.ts') assert.ok(graphHash(join(root, 'test', f), root, (x) => (existsSync(x) ? readFileSync(x, 'utf8') : null), process.version), `test/${f}`);
});

test('a test that keeps its own pass runs again when its inputs change, when it is another test, and until it passes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ugm-kept-test-'));
  try {
    let ran = 0;
    const run = (name: string, inputs: unknown, fails = false) => keptTest(new URL('./code.ts', import.meta.url).href, name, () => inputs, () => {
      ran++;
      if (fails) throw new Error('it fails');
    }, dir)(t);
    const runs = async (name: string, inputs: unknown): Promise<number> => {
      ran = 0;
      await run(name, inputs);
      return ran;
    };
    await assert.rejects(run('a', [1], true), /it fails/);
    const all = forced('all') ? 1 : 0; // UGM_RERUN=all runs each every time
    assert.deepEqual([await runs('a', [1]), await runs('a', [1]), await runs('a', [2]), await runs('b', [1]), await runs('a', [1])], [1, all, 1, 1, all]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
