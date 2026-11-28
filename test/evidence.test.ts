// Every machine states its claims in claims.json; every claim is backed by a registered check; every check backs a
// claim; and every check, rerun here, gives exactly the result its claim states. Results are written as data to
// .cache/evidence/<check>.json and their per-unit counts are reported in the test output.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { judge, parseClaims, passingItems, type Check, type CheckResult, type Claims } from '../src/evidence.ts';
import { CHECKS } from '../checks/index.ts';
import { nodeEnv } from './corpus.ts';
import { root, sources } from './load.ts';
import { elaborate } from '../src/index.ts';

const machineDirs = readdirSync(join(root, 'machines')).sort();

function claimsOf(dir: string): Claims {
  return parseClaims(JSON.parse(readFileSync(join(root, 'machines', dir, 'claims.json'), 'utf8')));
}

const claim = (check: string, passing: number) => ({
  id: `c-${check}`, subject: 'x', statement: 's', evidence: 'corpus' as const,
  source: { name: 'n', url: 'u', revision: 'r', licence: 'l' }, check, expect: { unit: 'opcode', total: 2, passing },
});
const fakeCheck = (id: string): Check => ({ id, machine: 'm', run: async () => ({ check: id, unit: 'opcode', items: [] }) });
const result = (check: string, passes: boolean[]): CheckResult => ({
  check, unit: 'opcode', items: passes.map((p, i) => ({ id: String(i), passed: p ? 3 : 2, total: 3, failures: [] })),
});

test('judge fails unbacked claims, unclaimed checks, and results that differ from their claim', () => {
  const m: Claims = { machine: 'm', original: false, claims: [claim('a', 2), claim('b', 1), claim('missing', 2)] };
  const results = new Map([['a', result('a', [true, true])], ['b', result('b', [true, true])], ['extra', result('extra', [])]]);
  const verdicts = judge([m], [fakeCheck('a'), fakeCheck('b'), fakeCheck('extra')], results);
  assert.deepEqual(verdicts.map((v) => [v.claim, v.check, v.problem]), [
    ['c-a', 'a', null],
    ['c-b', 'b', 'claimed 1/2 opcodes pass; the check gives 2/2 opcodes'],
    ['c-missing', 'missing', 'no check backs this claim'],
    [null, 'extra', 'this check backs no claim'],
  ]);
});

test('claims.json is validated', () => {
  const good = { machine: 'm', original: false, claims: [claim('a', 1)] };
  assert.deepEqual(parseClaims(good).claims[0].expect, { unit: 'opcode', total: 2, passing: 1 });
  assert.throws(() => parseClaims({ ...good, extra: 1 }), /unknown field "extra"/);
  assert.throws(() => parseClaims({ ...good, claims: [{ ...claim('a', 1), evidence: 'prose' }] }), /evidence is not one of/);
  assert.throws(() => parseClaims({ ...good, claims: [claim('a', 3)] }), /passing is more than its total/);
  assert.throws(() => parseClaims({ ...good, original: true }), /original machine makes no claims/);
});

test('every machine states its claims, about components it describes', () => {
  for (const dir of machineDirs) {
    assert.ok(existsSync(join(root, 'machines', dir, 'claims.json')), `machines/${dir} has no claims.json`);
    const c = claimsOf(dir);
    assert.equal(c.machine, dir);
    // A machine may be built from components of other machines (the NES from the 6502), so a subject is
    // elaborated with every machine's descriptions; it must be declared in its own machine's directory.
    const own = sources(`machines/${dir}`).map((f) => f.text).join('\n');
    for (const cl of c.claims) {
      assert.match(own, new RegExp(`^component ${cl.subject}\\b`, 'm'), `${cl.subject} is not a component of machines/${dir}`);
      elaborate(sources(...machineDirs.map((d) => `machines/${d}`)), cl.subject);
    }
  }
  for (const check of CHECKS) assert.ok(machineDirs.includes(check.machine), `check ${check.id} names an unknown machine`);
});

test('every claim is backed by its check, rerun now', async (t) => {
  const results = new Map<string, CheckResult>();
  mkdirSync(join(root, '.cache', 'evidence'), { recursive: true });
  for (const check of CHECKS) {
    const r = await check.run(nodeEnv);
    assert.equal(r.check, check.id);
    results.set(check.id, r);
    writeFileSync(join(root, '.cache', 'evidence', `${check.id}.json`), JSON.stringify(r, null, 1));
    const cases = r.items.reduce((n, i) => n + i.passed, 0);
    const total = r.items.reduce((n, i) => n + i.total, 0);
    t.diagnostic(`${check.id}: ${passingItems(r)}/${r.items.length} ${r.unit}s pass every case; ${cases}/${total} cases pass`);
    for (let k = 0; k < r.items.length; k += 16) {
      t.diagnostic(r.items.slice(k, k + 16).map((i) => `${i.id}:${String(i.passed).padStart(6)}`).join(' '));
    }
    for (const i of r.items) for (const f of i.failures) t.diagnostic(`  ${i.id} ${f}`);
  }
  const verdicts = judge(machineDirs.map(claimsOf), CHECKS, results);
  for (const v of verdicts) t.diagnostic(`${v.machine} ${v.claim ?? '-'} <- ${v.check ?? '-'}: ${v.problem ?? 'holds'}`);
  assert.deepEqual(verdicts.filter((v) => v.problem !== null), []);
});
