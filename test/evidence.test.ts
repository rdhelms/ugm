// Every machine states its claims in claims.json; every claim is backed by a registered check; every check backs a
// claim; and every check, rerun here, gives exactly the result its claim states. Results are written as data to
// .cache/evidence/<check>.json and their per-unit counts are reported in the test output. A check that reads a
// person's own copy is rerun only when this host holds the copy (UGM_OWN_COPIES); otherwise its recorded run in
// runs.json is judged (test/owned.ts). Any other check is rerun only when its code or a file it read has changed since
// its kept run (test/kept.ts); UGM_RERUN=all reruns every one.

import type { TestContext } from 'node:test';
import { partsOnlyTest, test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { judge, judgedByShares, judgeShare, parseClaims, passingItems, runBasis, shareOf, type Check, type CheckResult, type Claims, type Verdict } from '../src/evidence.ts';
import { CHECKS } from '../checks/index.ts';
import { MACHINES } from '../checks/machine-tiers.ts';
import { nodeEnv } from './corpus.ts';
import { outcome, recording, type Outcome } from './owned.ts';
import { codeHash, forced, keep, keptName, keptRun, provedHere, reading } from './kept.ts';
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

test('the shares of a division hold every unit once, and judged share by share give the verdicts of the whole run', () => {
  const units = Array.from({ length: 23 }, (_, k) => `u${k}`);
  for (let slices = 1; slices <= 25; slices++) {
    const all = Array.from({ length: slices }, (_, k) => shareOf(units, k + 1, slices)).flat();
    assert.deepEqual([...all].sort(), [...units].sort());
  }
  assert.throws(() => shareOf(units, 0, 3), /no share/);
  assert.throws(() => shareOf(units, 4, 3), /no share/);
  const check: Check = { id: 'a', machine: 'm', divide: { slices: 3, units: async () => units }, run: async () => ({ check: 'a', unit: 'opcode', items: [] }) };
  const run = (ids: readonly string[], failing: string[] = []): CheckResult => ({
    check: 'a', unit: 'opcode', items: ids.map((id) => ({ id, passed: failing.includes(id) ? 1 : 2, total: 2, failures: [] })),
  });
  const claims = (total: number, passing: number): Claims[] => [{ machine: 'm', original: false, claims: [{ ...claim('a', passing), expect: { unit: 'opcode', total, passing } }] }];
  // Over every share, a claim holds exactly when it holds for the whole run.
  const byShares = (m: Claims[], result: (share: string[]) => CheckResult, n = 3): boolean =>
    Array.from({ length: n }, (_, k) => shareOf(units, k + 1, n)).every((share) => judgeShare(m, check, units, share, result(share)).every((v) => v.problem === null));
  const whole = (m: Claims[], result: CheckResult): boolean => judge(m, [check], new Map([['a', result]])).every((v) => v.problem === null);
  for (const [m, failing] of [[claims(23, 23), []], [claims(23, 23), ['u7']], [claims(22, 22), []], [claims(24, 24), []]] as [Claims[], string[]][]) {
    assert.equal(byShares(m, (share) => run(share, failing)), whole(m, run(units, failing)));
  }
  // A claim that names the units that fail holds, whole and by shares, when exactly those fail.
  const naming = (total: number, failing: string[]): Claims[] => [{ machine: 'm', original: false, claims: [{ ...claim('a', 0), expect: { unit: 'opcode', total, passing: total - failing.length, failing } }] }];
  for (const [m, failing, holds] of [
    [naming(23, ['u7', 'u8']), ['u7', 'u8'], true], [naming(23, ['u7', 'u8']), ['u7', 'u9'], false], [naming(23, ['u7', 'u8']), ['u7'], false],
    [naming(23, ['u7']), ['u7', 'u8'], false], [naming(23, ['u99']), ['u7'], false], [naming(23, ['u99']), [], false], [naming(24, ['u7']), ['u7'], false],
  ] as [Claims[], string[], boolean][]) {
    assert.equal(whole(m, run(units, failing)), holds);
    assert.equal(byShares(m, (share) => run(share, failing)), holds);
  }
  // A unit lost from a share's run, or one added to it, fails the share.
  const share = shareOf(units, 2, 3);
  assert.match(judgeShare(claims(23, 23), check, units, share, run(share.slice(1)))[0].problem ?? '', /not the share's units/);
  assert.match(judgeShare(claims(23, 23), check, units, share, run([...share, 'u0']))[0].problem ?? '', /not the share's units/);
  assert.match(judgeShare(claims(23, 22), check, units, share, run(share))[0].problem ?? '', /cannot judge it/);
  assert.equal(judgeShare([], check, units, share, run(share))[0].problem, 'this check backs no claim');
});

test('claims.json is validated', () => {
  const good = { machine: 'm', original: false, claims: [claim('a', 1)] };
  assert.deepEqual(parseClaims(good).claims[0].expect, { unit: 'opcode', total: 2, passing: 1 });
  assert.throws(() => parseClaims({ ...good, extra: 1 }), /unknown field "extra"/);
  assert.throws(() => parseClaims({ ...good, claims: [{ ...claim('a', 1), evidence: 'prose' }] }), /evidence is not one of/);
  assert.throws(() => parseClaims({ ...good, claims: [claim('a', 3)] }), /passing is more than its total/);
  const naming = (failing: unknown) => ({ ...good, claims: [{ ...claim('a', 1), expect: { unit: 'opcode', total: 2, passing: 1, failing } }] });
  assert.deepEqual(parseClaims(naming(['x'])).claims[0].expect.failing, ['x']);
  assert.throws(() => parseClaims(naming('x')), /failing is not a list of unit ids/);
  assert.throws(() => parseClaims(naming([''])), /failing is not a list of unit ids/);
  assert.throws(() => parseClaims(naming([])), /does not name each of the 1 units/);
  assert.throws(() => parseClaims(naming(['x', 'x'])), /does not name each of the 1 units/);
  const withOrigin = (origin: unknown, evidence = 'corpus') => ({ ...good, claims: [{ ...claim('a', 1), evidence, source: { ...claim('a', 1).source, origin } }] });
  assert.deepEqual(parseClaims(withOrigin({ kind: 'generated-by-implementation', from: 'X', url: 'o' })).claims[0].source.origin, { kind: 'generated-by-implementation', from: 'X', url: 'o' });
  assert.deepEqual(parseClaims(withOrigin({ kind: 'generated-by-implementation', url: 'o' })).claims[0].source.origin, { kind: 'generated-by-implementation', url: 'o' });
  assert.throws(() => parseClaims(withOrigin(undefined)), /source\.origin is not an object/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'hardware', url: 'o' })), /origin\.kind is not one of/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'checked-on-original' })), /origin\.url is not a non-empty string/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'written-from-specification', url: 'o' })), /origin\.from is not a non-empty string/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'simulated-from-die-netlist', url: 'o' })), /origin\.from is not a non-empty string/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'simulated-from-die-netlist', from: 'X', url: 'o' }, 'trace')), /simulated-from-die-netlist is not an origin of trace evidence/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'not-stated', from: 'X', url: 'o' })), /origin\.from is given, but not-stated names nothing/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'description-beneath', url: 'o' })), /description-beneath is not an origin of corpus evidence/);
  assert.throws(() => parseClaims(withOrigin({ kind: 'checked-on-original', url: 'o' }, 'link')), /checked-on-original is not an origin of link evidence/);
  assert.throws(() => parseClaims({ ...good, original: true }), /original machine makes no claims/);
  assert.equal(parseClaims({ ...good, claims: [{ ...claim('a', 1), game: 'A game' }] }).claims[0].game, 'A game');
  assert.equal('game' in parseClaims(good).claims[0], false);
  assert.throws(() => parseClaims({ ...good, claims: [{ ...claim('a', 1), game: '' }] }), /game is not a non-empty string/);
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

test('every machine that is not itself an original has a tier agreement check over every root of its description', () => {
  assert.deepEqual(MACHINES, machineDirs.filter((dir) => !claimsOf(dir).original));
  for (const dir of MACHINES) assert.ok(CHECKS.some((c) => c.id === `${dir}-tiers` && c.machine === dir), `machines/${dir} has no check ${dir}-tiers`);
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

// Checks that share a run (Check.sharedRun) are one test, so that their run is computed once. Checks that divide their
// run (Check.divide) are one test for each share of their units, so that the shares can run in different parts, when
// every claim of every one of them can be judged from shares (judgedByShares); a share's claims are judged by
// judgeShare, and the shares together judge exactly what one test of the whole run would.
const runs = new Map<string, Check[]>();
for (const c of CHECKS) runs.set(c.sharedRun ?? c.id, [...(runs.get(c.sharedRun ?? c.id) ?? []), c]);

function slicesOf(checks: Check[]): number {
  const slices = new Set(checks.map((c) => c.divide?.slices ?? 1));
  if (slices.size !== 1) throw new Error(`the checks ${checks.map((c) => c.id).join(', ')} share a run but divide it differently`);
  const n = [...slices][0];
  const claims = checks.flatMap((c) => claimsOfCheck(c.id).flatMap((m) => m.claims));
  return checks.every((c) => !c.own) && claims.every(judgedByShares) ? n : 1;
}

for (const checks of runs.values()) {
  const ids = checks.map((c) => c.id);
  const slices = slicesOf(checks);
  const subject = `the ${ids.length > 1 ? 'checks' : 'check'} ${ids.join(', ')}, rerun now`;
  const gives = ids.length > 1 ? 'give the results their claims state' : 'gives the result its claims state';
  if (slices === 1) {
    partsOnlyTest(`${subject}, ${ids.length > 1 ? 'give the results' : 'gives the result'} their claims state`, async (t) => {
      const r = reading(nodeEnv);
      for (const check of checks) await rerun(t, check, r);
    });
  } else {
    for (let slice = 1; slice <= slices; slice++) {
      partsOnlyTest(`${subject} on share ${slice} of ${slices} of their units, ${gives}`, async (t) => {
        const r = reading(nodeEnv);
        for (const check of checks) await rerun(t, check, r, { slice, slices });
      });
    }
  }
}

// `read`: the env of the checks of one run (Check.sharedRun), which compute their run once for one env, and the inputs
// that run has read; each check of the run is kept with every input of the run up to its own end.
async function rerun(t: TestContext, check: Check, read: ReturnType<typeof reading>, division?: { slice: number; slices: number }): Promise<void> {
  const units = division ? await check.divide!.units(nodeEnv) : undefined;
  const share = units && division ? shareOf(units, division.slice, division.slices) : undefined;
  const name = keptName(check.id, division);
  // A check that reads no person's own copy runs only when an input of its kept run has changed (test/kept.ts).
  const code = check.own ? null : await codeHash(check);
  const kept = code !== null && !forced(check.id) ? await keptRun(name, code, share ?? null, nodeEnv) : null;
  let o: Outcome;
  if (kept) {
    o = { obtained: { by: 'rerun' }, result: kept.result, problem: null };
    t.diagnostic(`${check.id}: the result of its kept run, whose code and every one of whose ${kept.inputs.length} files are unchanged (UGM_RERUN=${check.id} reruns it)`);
  } else {
    o = await outcome(check, read.env, join(root, 'machines'), runBasis(machineSources(check.machine)), recording, share);
    if (code !== null) keep(name, { code, units: share ? [...share] : null, inputs: [...read.inputs], result: o.result, proved: provedHere() });
  }
  assert.equal(o.problem, null, `${check.id}: ${o.problem}`);
  const r = o.result;
  assert.equal(r.check, check.id);
  if (o.obtained.by === 'recorded') {
    const names = check.own!.map((f) => f.name).join(', ');
    t.diagnostic(`${check.id}: judged by its recorded run, ${o.obtained.current ? 'which is current' : 'which was made on an earlier description'}: this host holds no copy of ${names}`);
  } else {
    mkdirSync(join(root, '.cache', 'evidence'), { recursive: true });
    writeFileSync(join(root, '.cache', 'evidence', `${name}.json`), JSON.stringify(r, null, 1));
  }
  const cases = r.items.reduce((n, i) => n + i.passed, 0);
  const total = r.items.reduce((n, i) => n + i.total, 0);
  const of = units ? ` (of the ${units.length} ${r.unit}s of a whole run)` : '';
  t.diagnostic(`${check.id}: ${passingItems(r)}/${r.items.length} ${r.unit}s pass every case${of}; ${cases}/${total} cases pass`);
  for (let k = 0; k < r.items.length; k += 16) {
    t.diagnostic(r.items.slice(k, k + 16).map((i) => `${i.id}:${String(i.passed).padStart(6)}`).join(' '));
  }
  t.diagnostic('');
  for (const i of r.items) for (const f of i.failures) t.diagnostic(`  ${i.id} ${f}`);
  if (!kept && o.obtained.by === 'rerun' && (!division || division.slice === 1)) for (const note of (await check.notes?.(nodeEnv, share)) ?? []) t.diagnostic(`${check.id}: ${note}`);
  if (units && share) holds(t, judgeShare(claimsOfCheck(check.id), check, units, share, r));
  else holds(t, judge(claimsOfCheck(check.id), [check], new Map([[check.id, r]])));
}
