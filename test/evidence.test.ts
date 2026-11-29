// Every machine states its claims in claims.json; every claim is backed by a registered check; every check backs a
// claim; and every check, rerun here, gives exactly the result its claim states. Results are written as data to
// .cache/evidence/<check>.json and their per-unit counts are reported in the test output. A check that reads a
// person's own copy is rerun only when this host holds the copy (UGM_OWN_COPIES); otherwise its recorded run in
// runs.json is judged (test/owned.ts).

import type { TestContext } from 'node:test';
import { test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { judge, parseClaims, passingItems, runBasis, type Check, type CheckResult, type Claims, type Verdict } from '../src/evidence.ts';
import { CHECKS } from '../checks/index.ts';
import { nodeEnv } from './corpus.ts';
import { outcome, recording } from './owned.ts';
import { machineSources, root } from './load.ts';
import { elaborate } from '../src/index.ts';

const machineDirs = readdirSync(join(root, 'machines')).sort();

function claimsOf(dir: string): Claims {
  return parseClaims(JSON.parse(readFileSync(join(root, 'machines', dir, 'claims.json'), 'utf8')));
}

const claim = (check: string, passing: number) => ({
  id: `c-${check}`, subject: 'x', statement: 's', evidence: 'corpus' as const,
  source: { name: 'n', url: 'u', revision: 'r', licence: 'l', origin: { kind: 'checked-on-original' as const, url: 'o' } }, check, expect: { unit: 'opcode', total: 2, passing },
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
  // Judged check by check, as the tests below judge them, the claims and checks give the same verdicts.
  const checks = [fakeCheck('a'), fakeCheck('b'), fakeCheck('extra')];
  const divided = [null, ...checks.map((c) => c.id)].flatMap((id) =>
    judge(claimsJudgedBy([m], checks, id), checks.filter((c) => c.id === id), results));
  const key = (v: Verdict): string => JSON.stringify([v.machine, v.claim, v.check, v.problem]);
  assert.deepEqual(divided.map(key).sort(), verdicts.map(key).sort());
});

test('claims.json is validated', () => {
  const good = { machine: 'm', original: false, claims: [claim('a', 1)] };
  assert.deepEqual(parseClaims(good).claims[0].expect, { unit: 'opcode', total: 2, passing: 1 });
  assert.throws(() => parseClaims({ ...good, extra: 1 }), /unknown field "extra"/);
  assert.throws(() => parseClaims({ ...good, claims: [{ ...claim('a', 1), evidence: 'prose' }] }), /evidence is not one of/);
  assert.throws(() => parseClaims({ ...good, claims: [claim('a', 3)] }), /passing is more than its total/);
  const withOrigin = (origin: unknown, evidence = 'corpus') => ({ ...good, claims: [{ ...claim('a', 1), evidence, source: { ...claim('a', 1).source, origin } }] });
  assert.deepEqual(parseClaims(withOrigin({ kind: 'generated-by-implementation', from: 'X', url: 'o' })).claims[0].source.origin, { kind: 'generated-by-implementation', from: 'X', url: 'o' });
  assert.deepEqual(parseClaims(withOrigin({ kind: 'generated-by-implementation', url: 'o' })).claims[0].source.origin, { kind: 'generated-by-implementation', url: 'o' });
  assert.throws(() => parseClaims(withOrigin(undefined)), /source\.origin is not an object/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'hardware', url: 'o' })), /origin\.kind is not one of/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'checked-on-original' })), /origin\.url is not a non-empty string/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'written-from-specification', url: 'o' })), /origin\.from is not a non-empty string/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'not-stated', from: 'X', url: 'o' })), /origin\.from is given, but not-stated names nothing/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'description-beneath', url: 'o' })), /description-beneath is not an origin of corpus evidence/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'checked-on-original', url: 'o' }, 'link')), /checked-on-original is not an origin of link evidence/);
  assert.throws(() => parseClaims({ ...good, original: true }), /original machine makes no claims/);
});

test('every machine states its claims, about components it describes', () => {
  for (const dir of machineDirs) {
    assert.ok(existsSync(join(root, 'machines', dir, 'claims.json')), `machines/${dir} has no claims.json`);
    const c = claimsOf(dir);
    assert.equal(c.machine, dir);
    for (const cl of c.claims) elaborate(machineSources(dir), cl.subject);
  }
  for (const check of CHECKS) assert.ok(machineDirs.includes(check.machine), `check ${check.id} names an unknown machine`);
  assert.equal(new Set(CHECKS.map((c) => c.id)).size, CHECKS.length, 'check ids repeat');
});

// Each check is in one test, so that the checks can run in different parts (part.ts). Together the tests judge
// every claim once: a claim whose check is registered is judged with that check, and every other claim is judged
// unbacked; judge() over each check's claims is judge() over all claims, divided by check.
// The claims of `machines` that `id` judges: those whose check it is, or, for null, those that name no check of
// `checks`.
const claimsJudgedBy = (machines: Claims[], checks: Check[], id: string | null): Claims[] =>
  machines.map((m) => ({ ...m, claims: m.claims.filter((c) => (checks.some((k) => k.id === c.check) ? c.check : null) === id) }));
const claimsOfCheck = (id: string | null): Claims[] => claimsJudgedBy(machineDirs.map(claimsOf), CHECKS, id);

function holds(t: TestContext, verdicts: Verdict[]): void {
  for (const v of verdicts) t.diagnostic(`${v.machine} ${v.claim ?? '-'} <- ${v.check ?? '-'}: ${v.problem ?? 'holds'}`);
  assert.deepEqual(verdicts.filter((v) => v.problem !== null), []);
}

test('every claim names a registered check', (t) => holds(t, judge(claimsOfCheck(null), [], new Map())));

// Checks that share a run (Check.sharedRun) are one test, so that their run is computed once.
const runs = new Map<string, Check[]>();
for (const c of CHECKS) runs.set(c.sharedRun ?? c.id, [...(runs.get(c.sharedRun ?? c.id) ?? []), c]);
for (const checks of runs.values()) {
  const ids = checks.map((c) => c.id);
  test(`the ${ids.length > 1 ? 'checks' : 'check'} ${ids.join(', ')}, rerun now, ${ids.length > 1 ? 'give the results' : 'gives the result'} their claims state`, async (t) => {
    for (const check of checks) {
      const o = await outcome(check, nodeEnv, join(root, 'machines'), runBasis(machineSources(check.machine)), recording);
      assert.equal(o.problem, null, `${check.id}: ${o.problem}`);
      const r = o.result;
      assert.equal(r.check, check.id);
      if (o.obtained.by === 'recorded') {
        const names = check.own!.map((f) => f.name).join(', ');
        t.diagnostic(`${check.id}: judged by its recorded run, ${o.obtained.current ? 'which is current' : 'which was made on an earlier description'}: this host holds no copy of ${names}`);
      } else {
        mkdirSync(join(root, '.cache', 'evidence'), { recursive: true });
        writeFileSync(join(root, '.cache', 'evidence', `${check.id}.json`), JSON.stringify(r, null, 1));
      }
      const cases = r.items.reduce((n, i) => n + i.passed, 0);
      const total = r.items.reduce((n, i) => n + i.total, 0);
      t.diagnostic(`${check.id}: ${passingItems(r)}/${r.items.length} ${r.unit}s pass every case; ${cases}/${total} cases pass`);
      for (let k = 0; k < r.items.length; k += 16) {
        t.diagnostic(r.items.slice(k, k + 16).map((i) => `${i.id}:${String(i.passed).padStart(6)}`).join(' '));
      }
      t.diagnostic('');
      for (const i of r.items) for (const f of i.failures) t.diagnostic(`  ${i.id} ${f}`);
      if (o.obtained.by === 'rerun') for (const note of (await check.notes?.(nodeEnv)) ?? []) t.diagnostic(`${check.id}: ${note}`);
      holds(t, judge(claimsOfCheck(check.id), [check], new Map([[check.id, r]])));
    }
  });
}
