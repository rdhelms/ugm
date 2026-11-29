// Evidence: how a machine's claims about the original hardware or software are stated, rerun, and judged.
//
// Each machine directory holds claims.json: data, read by code, never prose documentation. Each claim names the
// kind of evidence it rests on, where that evidence comes from, the check that reruns it, and the result that the
// check must give. A check is code (registered in checks/index.ts) that runs on any host through a CheckEnv and
// returns its result as data. judge() fails a claim that no check backs, a check that backs no claim, and a
// claim whose check gives a result other than the one claimed.

// What a claim's check compares the description with:
// corpus: a test suite: programs or cases, each with the results it expects. Where those expected results come from
// is stated by the claim's source.origin, not by this kind.
// trace: a recording of the original running.
// derivation: results derived from the original's own code.
// link: a higher-level description checked side by side against the description beneath it (link.ts), whose own
// claims rest on one of the other kinds.
export const EVIDENCE_KINDS = ['corpus', 'trace', 'derivation', 'link'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

// Where the expected results of a claim's evidence come from, as the evidence's publisher states it:
// recorded-from-original: recorded from the original hardware or software running.
// checked-on-original: the publisher wrote the tests with their expected results, and states that it ran the tests
// on the original and that the original gave those results.
// generated-by-implementation: produced by running an implementation other than the original; origin.from names it
// when the publisher does, and is absent when the publisher does not.
// written-from-specification: written by the publisher from a specification of the original, which origin.from names.
// derived-from-original-code: derived from the original's own code.
// description-beneath: the description beneath a link's higher-level description, in this repository.
// not-stated: the publisher does not state where the expected results come from.
export const ORIGIN_KINDS = ['recorded-from-original', 'checked-on-original', 'generated-by-implementation', 'written-from-specification', 'derived-from-original-code', 'description-beneath', 'not-stated'] as const;
export type OriginKind = (typeof ORIGIN_KINDS)[number];

// The origins that each kind of evidence can have.
export const ORIGINS_OF: Record<EvidenceKind, readonly OriginKind[]> = {
  corpus: ['recorded-from-original', 'checked-on-original', 'generated-by-implementation', 'written-from-specification', 'not-stated'],
  trace: ['recorded-from-original'],
  derivation: ['derived-from-original-code'],
  link: ['description-beneath'],
};

// url: the text that the origin rests on: the publisher's statement of where the expected results come from, or,
// for not-stated, the publisher's text that states none; for description-beneath, the file that holds the link.
export type Origin = { kind: OriginKind; from?: string; url: string };

export type Claim = {
  id: string; // unique within its machine
  subject: string; // the component the claim is about
  statement: string; // the claim in words; the check, not this text, is the evidence
  evidence: EvidenceKind;
  source: { name: string; url: string; revision: string; licence: string; origin: Origin };
  check: string; // the id of the check that reruns the evidence
  expect: { unit: string; total: number; passing: number }; // the result the check must give
};

// original: the machine is itself the original (it was made in UGM), so there is nothing to compare it with and it
// makes no claims.
export type Claims = { machine: string; original: boolean; claims: Claim[] };

// What a check may use. Paths are relative to the repository root. URLs name fixed revisions, so a host may cache
// what it fetches for ever.
export type CheckEnv = {
  text(path: string): Promise<string>;
  fetch(url: string): Promise<Uint8Array>;
};

// One unit of a result (for a processor, typically one opcode): it passes when every one of its cases passes.
export type ItemResult = { id: string; passed: number; total: number; failures: string[] };
export type CheckResult = { check: string; unit: string; items: ItemResult[] };

// notes: what a check observed that depends on the host (such as how long it took), and so is no part of its result.
// sharedRun: checks that name the same sharedRun compute their results in one run over their evidence (one pass over a
// corpus for several tiers, say), so they are best run in one process; it changes no result.
export type Check = {
  id: string;
  machine: string;
  sharedRun?: string;
  run(env: CheckEnv): Promise<CheckResult>;
  notes?(env: CheckEnv): Promise<string[]>;
};

export function passingItems(r: CheckResult): number {
  return r.items.filter((i) => i.passed === i.total).length;
}

export type Verdict = { machine: string; claim: string | null; check: string | null; problem: string | null };

// Reads and validates the content of a claims.json file.
export function parseClaims(data: unknown): Claims {
  const fail = (why: string): never => { throw new Error(`invalid claims: ${why}`); };
  const obj = (v: unknown, what: string): Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(`${what} is not an object`);
  const str = (o: Record<string, unknown>, k: string, what: string): string =>
    typeof o[k] === 'string' && o[k] !== '' ? (o[k] as string) : fail(`${what}.${k} is not a non-empty string`);
  const count = (o: Record<string, unknown>, k: string, what: string): number =>
    Number.isInteger(o[k]) && (o[k] as number) >= 0 ? (o[k] as number) : fail(`${what}.${k} is not a count`);
  const only = (o: Record<string, unknown>, keys: string[], what: string): void => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`${what} has unknown field "${k}"`);
  };
  const top = obj(data, 'claims');
  only(top, ['machine', 'original', 'claims'], 'claims');
  const machine = str(top, 'machine', 'claims');
  if (typeof top.original !== 'boolean') fail('claims.original is not true or false');
  if (!Array.isArray(top.claims)) fail('claims.claims is not a list');
  const claims = (top.claims as unknown[]).map((c, i): Claim => {
    const what = `claims[${i}]`;
    const o = obj(c, what);
    only(o, ['id', 'subject', 'statement', 'evidence', 'source', 'check', 'expect'], what);
    const evidence = str(o, 'evidence', what);
    if (!(EVIDENCE_KINDS as readonly string[]).includes(evidence)) fail(`${what}.evidence is not one of ${EVIDENCE_KINDS.join(', ')}`);
    const src = obj(o.source, `${what}.source`);
    only(src, ['name', 'url', 'revision', 'licence', 'origin'], `${what}.source`);
    const org = obj(src.origin, `${what}.source.origin`);
    only(org, ['kind', 'from', 'url'], `${what}.source.origin`);
    const originKind = str(org, 'kind', `${what}.source.origin`);
    if (!(ORIGIN_KINDS as readonly string[]).includes(originKind)) fail(`${what}.source.origin.kind is not one of ${ORIGIN_KINDS.join(', ')}`);
    if (!ORIGINS_OF[evidence as EvidenceKind].includes(originKind as OriginKind)) fail(`${what}.source.origin.kind ${originKind} is not an origin of ${evidence} evidence`);
    const origin: Origin = { kind: originKind as OriginKind, url: str(org, 'url', `${what}.source.origin`) };
    if (originKind === 'written-from-specification' || (originKind === 'generated-by-implementation' && 'from' in org)) origin.from = str(org, 'from', `${what}.source.origin`);
    else if ('from' in org) fail(`${what}.source.origin.from is given, but ${originKind} names nothing`);
    const exp = obj(o.expect, `${what}.expect`);
    only(exp, ['unit', 'total', 'passing'], `${what}.expect`);
    const expect = { unit: str(exp, 'unit', `${what}.expect`), total: count(exp, 'total', `${what}.expect`), passing: count(exp, 'passing', `${what}.expect`) };
    if (expect.passing > expect.total) fail(`${what}.expect.passing is more than its total`);
    return {
      id: str(o, 'id', what),
      subject: str(o, 'subject', what),
      statement: str(o, 'statement', what),
      evidence: evidence as EvidenceKind,
      source: { name: str(src, 'name', `${what}.source`), url: str(src, 'url', `${what}.source`), revision: str(src, 'revision', `${what}.source`), licence: str(src, 'licence', `${what}.source`), origin },
      check: str(o, 'check', what),
      expect,
    };
  });
  if (top.original === true && claims.length > 0) fail('an original machine makes no claims about an original');
  const ids = claims.map((c) => c.id);
  if (new Set(ids).size !== ids.length) fail('claim ids repeat');
  return { machine, original: top.original as boolean, claims };
}

// Judges every claim of every machine against the registered checks and their results. Each problem is one
// Verdict with a non-null `problem`; a claim whose check gives exactly the claimed result has a null problem.
export function judge(machines: Claims[], checks: Check[], results: Map<string, CheckResult>): Verdict[] {
  const out: Verdict[] = [];
  const byId = new Map(checks.map((c) => [c.id, c]));
  const backing = new Set<string>();
  for (const m of machines) {
    for (const claim of m.claims) {
      const v = (problem: string | null): Verdict => ({ machine: m.machine, claim: claim.id, check: claim.check, problem });
      const check = byId.get(claim.check);
      if (!check) { out.push(v('no check backs this claim')); continue; }
      backing.add(check.id);
      if (check.machine !== m.machine) { out.push(v(`check "${check.id}" belongs to machine "${check.machine}"`)); continue; }
      const r = results.get(check.id);
      if (!r) { out.push(v('the check has not been run')); continue; }
      const got = { unit: r.unit, total: r.items.length, passing: passingItems(r) };
      const e = claim.expect;
      if (got.unit !== e.unit || got.total !== e.total || got.passing !== e.passing) {
        out.push(v(`claimed ${e.passing}/${e.total} ${e.unit}s pass; the check gives ${got.passing}/${got.total} ${got.unit}s`));
      } else {
        out.push(v(null));
      }
    }
  }
  for (const c of checks) {
    if (!backing.has(c.id)) out.push({ machine: c.machine, claim: null, check: c.id, problem: 'this check backs no claim' });
  }
  return out;
}
