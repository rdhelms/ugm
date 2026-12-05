// The division of the tests into parts (part.ts) runs every test in exactly one part: each test file declares its
// tests through part.ts, part.ts gives every name exactly one part of the n, and CI runs each of the n parts once.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { partOf, selectedPart, test } from './part.ts';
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
  for (const bad of ['0/3', '4/3', '1/0', '1', 'a/b', '1/2/3']) assert.throws(() => selectedPart(bad), /UGM_PART/);
});

test('CI runs each part of the division once, and npm test runs every test', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const parts = /^\s*part: \[([\d, ]+)\]\s*$/m.exec(ci);
  assert.ok(parts, 'ci.yml has no matrix of parts');
  const list = parts[1].split(',').map((x) => Number(x.trim()));
  const env = [...ci.matchAll(/UGM_PART: (.*)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(env, [`\${{ matrix.part }}/${list.length}`], 'ci.yml sets UGM_PART other than as matrix.part of the parts');
  assert.deepEqual(list, Array.from({ length: list.length }, (_, i) => i + 1));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.ok(!pkg.scripts.test.includes('UGM_PART'), 'npm test selects a part');
});
