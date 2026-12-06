// The division of the tests into parts (part.ts) runs every test in exactly one part: each test file declares its
// tests through part.ts, part.ts gives every name exactly one part of the n, and CI runs each of the n parts once.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { holdsIn, inQuick, partOf, selectedPart, test } from './part.ts';
import { root } from './load.ts';

test('every test file declares its tests and suites through part.ts', () => {
  const files = readdirSync(join(root, 'test')).filter((f) => f.endsWith('.test.ts'));
  for (const f of files) {
    const text = readFileSync(join(root, 'test', f), 'utf8');
    for (const m of text.matchAll(/import\s+([^;]*?)\s+from\s+'node:test'/g)) {
      const names = /^(?:type\s+)?\{([^}]*)\}$/.exec(m[1].trim());
      assert.ok(names, `${f} imports node:test as ${m[1]}`);
      const declaring = names[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter((x) => ['test', 'it', 'describe', 'suite'].includes(x));
      assert.deepEqual(declaring, [], `${f} declares tests through node:test`);
    }
    assert.ok(/from '\.\/part\.ts'/.test(text), `${f} does not declare its tests through part.ts`);
    // A hook outside every suite runs in every part, even one without any of the file's tests; so does a suite's own
    // `before`, since every suite is declared in every part. A suite sets up before each of its tests (beforeEach).
    assert.deepEqual(text.match(/^(?:before|beforeEach)\(/gm), null, `${f} sets up outside its suites`);
    assert.deepEqual(text.match(/^\s+before\(/gm), null, `${f} sets up a suite once for itself`);
  }
});

test('every name has exactly one part of n, and parts are named i/n', () => {
  for (let n = 1; n <= 40; n++) {
    const sizes = new Array<number>(n).fill(0);
    for (let k = 0; k < 2000; k++) {
      const p = partOf(`a test named ${k} ${'é'.repeat(k % 5)}`, n);
      assert.ok(Number.isInteger(p) && p >= 1 && p <= n, `part ${p} of ${n}`);
      sizes[p - 1]++;
    }
    assert.ok(Math.min(...sizes) > 0, `a part of ${n} has no names`);
  }
  // Measured costs place the tests they name, longest first, in the part that takes least time so far.
  const costs = { a: 9, b: 7, c: 5, d: 4, e: 3, f: 1 };
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f'].map((x) => partOf(x, 3, costs)), [1, 2, 3, 3, 2, 1]);
  assert.equal(partOf('not measured', 3, costs), partOf('not measured', 3, {}));
  assert.equal(selectedPart(undefined), null);
  assert.equal(selectedPart(''), null);
  assert.deepEqual(selectedPart('3/7'), { part: 3, of: 7 });
  assert.equal(selectedPart('measured'), 'measured');
  assert.equal(selectedPart('quick'), 'quick');
  for (const bad of ['0/3', '4/3', '1/0', '1', 'a/b', '1/2/3']) assert.throws(() => selectedPart(bad), /UGM_PART/);
});

test('CI runs each part of the division once, and the tests that measure speed once, and npm test runs every test', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const parts = /^\s*part: \[([\d, ]+)\]\s*$/m.exec(ci);
  assert.ok(parts, 'ci.yml has no matrix of parts');
  const list = parts[1].split(',').map((x) => Number(x.trim()));
  const env = [...ci.matchAll(/UGM_PART: (.*)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(env.sort(), [`\${{ matrix.part }}/${list.length}`, 'measured'].sort(), 'ci.yml sets UGM_PART other than as matrix.part of the parts and once as measured');
  assert.deepEqual(list, Array.from({ length: list.length }, (_, i) => i + 1));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.ok(!pkg.scripts.test.includes('UGM_PART'), 'npm test selects a part');
});

test('the quick check holds every test of a numbered part that costs.json does not name, and npm run check runs it over every test file', () => {
  const costs = { long: 5 };
  assert.equal(inQuick('short', 'quick', costs), true);
  assert.equal(inQuick('long', 'quick', costs), false);
  assert.equal(inQuick('short', 'parts', costs), false);
  assert.equal(inQuick('short', 'measured', costs), false);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const files = (script: string): string => /node --use-env-proxy --test (.*)$/.exec(script)?.[1] ?? '';
  assert.equal(files(pkg.scripts.check), files(pkg.scripts.test), 'npm run check runs other test files than npm test');
  assert.match(pkg.scripts.check, /(^|&& )UGM_PART=quick node /);
});

test('a test file that drives a browser declares none of its tests as one that may be in the quick check', () => {
  for (const f of readdirSync(join(root, 'test')).filter((x) => x.endsWith('.test.ts'))) {
    const text = readFileSync(join(root, 'test', f), 'utf8');
    if (!/^import [^;]* from 'playwright-core';/m.test(text)) continue;
    const names = /import\s*\{([^}]*)\}\s*from '\.\/part\.ts'/.exec(text)?.[1] ?? '';
    assert.ok(!names.split(',').some((x) => x.trim() === 'test'), `${f} drives a browser, which the quick check's host does not have, and declares tests by test, not partsOnlyTest`);
  }
});

test('a measuring test\'s exclusive hold waits for the shared holds of tests in other processes, keeps new ones from starting, and passes over those of processes that have ended', async () => {
  const { spawn, spawnSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { pathToFileURL } = await import('node:url');
  const part = new URL('./part.ts', import.meta.url).href;
  // Holds of their own, so that the check waits for no test that runs beside it.
  const locks = pathToFileURL(mkdtempSync(join(tmpdir(), 'ugm-locks-')) + '/');
  const { exclusive } = holdsIn(locks);
  const holding = `(await import(${JSON.stringify(part)})).holdsIn(new URL(${JSON.stringify(locks.href)}))`;
  // A process that takes a shared hold, says so, keeps it for 600 ms, and says when it lets it go.
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    const { shared } = ${holding};
    const release = await shared();
    console.log('held');
    await new Promise((r) => setTimeout(r, 600));
    console.log('released ' + Date.now());
    release();
  `], { stdio: ['ignore', 'pipe', 'inherit'] });
  const childEnded = new Promise((r) => child.on('exit', r));
  let out = '';
  await new Promise<void>((resolve) => child.stdout.on('data', (d: Buffer) => { out += d; if (out.includes('held')) resolve(); }));
  // A hold of a process that has ended does not count.
  const ended = spawnSync(process.execPath, ['-e', '0']).pid!;
  const stale = new URL(`s-${ended}-0`, locks);
  writeFileSync(stale, '');
  const release = await exclusive();
  const at = Date.now();
  await childEnded;
  const released = Number(/released (\d+)/.exec(out)![1]);
  assert.ok(at >= released, `the exclusive hold began at ${at}, before the shared hold ended at ${released}`);
  // While it is held, another process cannot take a shared hold.
  const blocked = spawn(process.execPath, ['--input-type=module', '-e', `
    const { shared } = ${holding};
    (await shared())();
    console.log('shared ' + Date.now());
  `], { stdio: ['ignore', 'pipe', 'inherit'] });
  const blockedEnded = new Promise((r) => blocked.on('exit', r));
  let second = '';
  blocked.stdout.on('data', (d: Buffer) => { second += d; });
  await new Promise((r) => setTimeout(r, 400));
  const freed = Date.now();
  release();
  await blockedEnded;
  assert.ok(Number(/shared (\d+)/.exec(second)![1]) >= freed, 'a shared hold began while the exclusive hold was held');
  rmSync(locks, { recursive: true, force: true });
});
