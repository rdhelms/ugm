// The division of the tests into parts (part.ts) runs every test in exactly one part: each test file declares its
// tests through part.ts, part.ts gives every name exactly one part of the n, and CI runs each of the n parts once.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { costsOf, gateCosts, GATE_SECONDS, holdsIn, inGate, inPart, inQuick, MIN_SECONDS, partOf, selectedPart, test, type Costs, type FileCosts, type Kind } from './part.ts';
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
  assert.deepEqual(selectedPart('3/7'), { part: 3, of: 7, set: 'full' });
  assert.deepEqual(selectedPart('gate:2/6'), { part: 2, of: 6, set: 'gate' });
  assert.deepEqual(selectedPart('measured:1/2'), { part: 1, of: 2, set: 'measured' });
  assert.equal(selectedPart('quick'), 'quick');
  for (const bad of ['0/3', '4/3', '1/0', '1', 'a/b', '1/2/3', 'gate:', 'gate:0/3', 'gate3/4', 'gate:1', 'measured', 'measured:3/2']) assert.throws(() => selectedPart(bad), /UGM_PART/);
});

// Each job of the workflow by name, with its text.
function jobs(ci: string): Map<string, string> {
  const body = ci.slice(ci.indexOf('\njobs:\n'));
  const out = new Map<string, string>();
  const heads = [...body.matchAll(/^ {2}([\w-]+):$/gm)];
  heads.forEach((m, k) => out.set(m[1], body.slice(m.index!, heads[k + 1]?.index ?? body.length)));
  return out;
}

test('CI checks each push, and each pull request from a fork, by the quick job and each part of the gate once, and each night and when run by hand runs each part of the full run once, each night from scratch, and each part of the tests that measure speed once; npm test runs every test', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
  const all = jobs(ci);
  const matrix = (job: string): number[] => {
    const parts = /^\s*part: \[([\d, ]+)\]\s*$/m.exec(all.get(job) ?? '');
    assert.ok(parts, `ci.yml's ${job} job has no matrix of parts`);
    const list = parts[1].split(',').map((x) => Number(x.trim()));
    assert.deepEqual(list, Array.from({ length: list.length }, (_, i) => i + 1));
    return list;
  };
  const gate = matrix('gate').length;
  const full = matrix('test').length;
  const measured = matrix('measured').length;
  const env = [...ci.matchAll(/UGM_PART: (.*)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(env.sort(), [`gate:\${{ matrix.part }}/${gate}`, `\${{ matrix.part }}/${full}`, `measured:\${{ matrix.part }}/${measured}`].sort(), 'ci.yml sets UGM_PART other than once for each part of the gate, of the full run and of the tests that measure speed');
  assert.match(all.get('gate')!, /UGM_PART: gate:/);
  assert.match(all.get('test')!, /UGM_PART: \$\{\{ matrix\.part \}\}\/\d+\n\s+UGM_RERUN: \$\{\{ \(github\.event_name == 'schedule' \|\| inputs\.from_scratch\) && 'all' \|\| '' \}\}\n/, 'the full run of each night does not run every test from scratch');
  assert.match(all.get('checked')!, /^ {4}if: github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.head\.repo\.full_name != github\.repository$/m, 'a pull request is not checked exactly when no push of its branch is');
  assert.match(all.get('measured')!, /UGM_PART: measured:/);
  assert.match(all.get('quick')!, /run: npm run check\n/);
  // The gate on each push, and on each pull request that the checked job lets through; the full run each night and by hand, and on no push.
  const onlyOn = (job: string, events: string[]) => {
    const cond = /^ {4}if: (.*)$/m.exec(all.get(job)!)?.[1] ?? '';
    const named = [...cond.matchAll(/github\.event_name == '(\w+)'/g)].map((m) => m[1]);
    assert.deepEqual(named.sort(), [...events].sort(), `the ${job} job runs on ${named.join(', ')}`);
  };
  onlyOn('gate', ['push', 'pull_request']);
  onlyOn('test', ['schedule', 'workflow_dispatch']);
  onlyOn('measured', ['schedule', 'workflow_dispatch']);
  assert.match(ci, /^on:\n(?: {2}\w+:\n(?: {4}.*\n)*)*? {2}schedule:\n {4}- cron: '[^']+'\n/m, 'ci.yml runs on no schedule');
  assert.match(ci, /^ {2}workflow_dispatch:$/m);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.ok(!pkg.scripts.test.includes('UGM_PART'), 'npm test selects a part');
});

test('the gate is decided by measured cost alone, against one threshold in one place', () => {
  // A test is in the gate exactly when its measured cost is below GATE_SECONDS; a test that costs.json does not name
  // costs less than MIN_SECONDS, which is no more than GATE_SECONDS.
  assert.ok(MIN_SECONDS <= GATE_SECONDS);
  const costs: Costs = { below: GATE_SECONDS - 1, at: GATE_SECONDS, above: GATE_SECONDS + 100 };
  for (const kind of ['quick', 'parts'] as Kind[]) {
    assert.equal(inGate('below', kind, costs), true);
    assert.equal(inGate('unnamed', kind, costs), true);
    assert.equal(inGate('at', kind, costs), false);
    assert.equal(inGate('above', kind, costs), false);
    // Two names of one cost are alike: the name decides nothing.
    for (const c of [0, GATE_SECONDS - 1, GATE_SECONDS, GATE_SECONDS * 3]) assert.equal(inGate('x', kind, { x: c }), inGate('a quite different name', kind, { 'a quite different name': c }));
  }
  assert.equal(inGate('below', 'measured', costs), false);
  assert.deepEqual(gateCosts(costs), { below: GATE_SECONDS - 1 });
  // Every test of the gate runs once in it: in the quick check or in exactly one of the gate's parts; every other test
  // of a numbered part runs in none of them, and every test runs once in the full run.
  const named: Costs = Object.fromEntries(Array.from({ length: 60 }, (_, k) => [`t${k}`, k * 3]));
  for (const n of [1, 4, 6]) {
    for (const name of [...Object.keys(named), 'unnamed one', 'unnamed two']) {
      for (const kind of ['quick', 'parts'] as Kind[]) {
        const gateRuns = Array.from({ length: n }, (_, k) => inPart(name, kind, { part: k + 1, of: n, set: 'gate' }, named)).filter(Boolean).length + (inPart(name, kind, 'quick', named) ? 1 : 0);
        assert.equal(gateRuns, inGate(name, kind, named) ? 1 : 0, `${name} (${kind}) runs ${gateRuns} times in the gate of ${n} parts`);
        assert.equal(Array.from({ length: n }, (_, k) => inPart(name, kind, { part: k + 1, of: n, set: 'full' }, named)).filter(Boolean).length, 1);
        for (let k = 1; k <= n; k++) assert.equal(inPart(name, kind, { part: k, of: n, set: 'measured' }, named), false);
      }
      // A test that measures speed runs in one part of those tests, and in no other part.
      const runs = (set: 'full' | 'gate' | 'measured'): number => Array.from({ length: n }, (_, k) => inPart(name, 'measured', { part: k + 1, of: n, set }, named)).filter(Boolean).length;
      assert.deepEqual([runs('measured'), runs('full'), runs('gate'), inPart(name, 'measured', 'quick', named)], [1, 0, 0, false]);
    }
  }
  // costs.json names only tests measured at MIN_SECONDS or more.
  const measured = costsOf(JSON.parse(readFileSync(join(root, 'test', 'costs.json'), 'utf8')) as FileCosts);
  for (const [name, c] of Object.entries(measured)) assert.ok(Number.isInteger(c) && c >= MIN_SECONDS, `costs.json gives "${name}" ${c} s`);
  // The threshold is one number, declared once, in part.ts; nothing else selects tests by name or by a number of its own.
  const files = ['src', 'test', 'checks', 'web'].flatMap((d) => readdirSync(join(root, d), { recursive: true }).map(String).filter((f) => f.endsWith('.ts')).map((f) => join(d, f)));
  const declaring = files.filter((f) => /\bGATE_SECONDS\s*=/.test(readFileSync(join(root, f), 'utf8')));
  assert.deepEqual(declaring, [join('test', 'part.ts')]);
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/^\s*#.*$/gm, ''); // without its comments
  const pkg = readFileSync(join(root, 'package.json'), 'utf8');
  for (const [what, text] of [['ci.yml', ci], ['package.json', pkg]]) {
    assert.doesNotMatch(text, /--test-(name|skip)-pattern|--test-only|UGM_GATE|GATE_SECONDS/, `${what} selects tests other than by UGM_PART`);
  }
});

test('the quick check holds every test of a numbered part that costs.json does not name, and npm run check runs it over every test file', () => {
  const costs = { long: 5 };
  assert.equal(inQuick('short', 'quick', costs), true);
  assert.equal(inQuick('long', 'quick', costs), false);
  assert.equal(inQuick('short', 'parts', costs), false);
  assert.equal(inQuick('short', 'measured', costs), false);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.match(pkg.scripts.test, /&& node --use-env-proxy test\/run\.ts$/);
  assert.match(pkg.scripts.check, /&& UGM_PART=quick node --use-env-proxy test\/run\.ts$/);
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
