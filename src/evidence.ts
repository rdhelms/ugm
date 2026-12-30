// Evidence: how a machine's claims about the original hardware or software are stated, rerun, and judged.
//
// A check that reads a person's own copy of a game is rerun by the hosts that hold that copy, and its recorded run
// judges its claims everywhere else (below, "runs on a person's own copy").
//
// Each machine directory holds claims.json: data, read by code, never prose documentation. Each claim names the
// kind of evidence it rests on, where that evidence comes from, the check that reruns it, and the result that the
// check must give. A check is code (registered in checks/index.ts) that runs on any host through a CheckEnv and
// returns its result as data. judge() fails a claim that no check backs, a check that backs no claim, and a
// claim whose check gives a result other than the one claimed.

import { sha256 } from './sha256.ts';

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
// simulated-from-die-netlist: produced by simulating, transistor by transistor, a netlist of the original that was
// traced from photographs of the original's die; origin.from names the simulation and the netlist. A model written by
// hand, even one informed by photographs of the die, is no such netlist, and its results are generated-by-implementation.
// derived-from-original-code: derived from the original's own code.
// description-beneath: the description beneath a link's higher-level description, in this repository.
// not-stated: the publisher does not state where the expected results come from.
export const ORIGIN_KINDS = ['recorded-from-original', 'checked-on-original', 'generated-by-implementation', 'written-from-specification', 'simulated-from-die-netlist', 'derived-from-original-code', 'description-beneath', 'not-stated'] as const;
export type OriginKind = (typeof ORIGIN_KINDS)[number];

// The origins that each kind of evidence can have.
export const ORIGINS_OF: Record<EvidenceKind, readonly OriginKind[]> = {
  corpus: ['recorded-from-original', 'checked-on-original', 'generated-by-implementation', 'written-from-specification', 'simulated-from-die-netlist', 'not-stated'],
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
  // The result the check must give; failing: the ids of the units that do not pass, every one of them, when the claim names them.
  expect: { unit: string; total: number; passing: number; failing?: string[] };
  // The game whose files the check runs, as catalog.json titles it among the games of the claim's machine; absent
  // when the check runs no game made for the machine.
  game?: string;
};

// original: the machine is itself the original (it was made in UGM), so there is nothing to compare it with and it
// makes no claims.
export type Claims = { machine: string; original: boolean; claims: Claim[] };

// A file that a check reads from a person's own copy of a game, which UGM may not distribute: its name in that copy
// (for people), its length in bytes, and the SHA-256 of its content, which identifies it.
export type OwnFile = { name: string; bytes: number; sha256: string };

// What a check may use. Paths are relative to the repository root. URLs name fixed revisions, so a host may cache
// what it fetches for ever. own returns the content of a file of a person's own copy that the host holds, or null
// when it holds no file with that content.
export type CheckEnv = {
  text(path: string): Promise<string>;
  list(path: string): Promise<string[]>; // the names of the entries of a directory of the repository, in name order
  fetch(url: string): Promise<Uint8Array>;
  own(file: OwnFile): Promise<Uint8Array | null>;
};

// A state hash that a check observed at a point of one unit's run, so that two runs of the unit can be compared
// point by point without the state itself (`at` is the check's own count, such as a frame).
export type Checkpoint = { at: number; hash: string };

// One unit of a result (for a processor, typically one opcode): it passes when every one of its cases passes.
export type ItemResult = { id: string; passed: number; total: number; failures: string[]; checkpoints?: Checkpoint[] };
export type CheckResult = { check: string; unit: string; items: ItemResult[] };

// notes: what a check observed that depends on the host (such as how long it took), and so is no part of its result;
// given units, over a run of only those units (divide).
// sharedRun: checks that name the same sharedRun compute their results in one run over their evidence (one pass over a
// corpus for several tiers, say), so they are best run in one process; it changes no result.
// own: the files that the check reads from a person's own copy. A host reruns the check only when it holds every one
// of them; any other host judges the check's claims by the check's recorded run (RecordedRun).
// divide: the check's run can be divided into `slices` runs, each over one share of its units (shareOf), so that
// several hosts can share the work. `units` gives the ids of the items of a whole run, in their order, without running
// them; run(env, units) runs only the units it is given, and gives exactly their items, as a whole run gives them. A
// check that reads a person's own copy is not divided. Dividing changes no result (judgeShare).
export type Check = {
  id: string;
  machine: string;
  sharedRun?: string;
  own?: OwnFile[];
  divide?: { slices: number; units(env: CheckEnv): Promise<string[]> };
  run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult>;
  notes?(env: CheckEnv, units?: readonly string[]): Promise<string[]>;
};

// ----- runs on a person's own copy ---------------------------------------------------------------------------------
//
// A check that reads a person's own copy is rerun only by hosts that hold the files it names. Its result is kept as a
// RecordedRun in the machine's runs.json, which holds hashes and counts and nothing of the copy's content:
//   check        the check's id
//   basis        the run's basis (runBasis)
//   own          the SHA-256 of each file the check read, in the order of the check's `own`
//   unit, items  the result, without failure messages, with each unit's checkpoints
// A recorded run is current while the basis of the machine's sources equals its basis. A host that holds the files
// reruns the check, and its run must equal the recorded run exactly, so a change to the description is recorded by
// rerunning the check on a copy.

export type RecordedItem = { id: string; passed: number; total: number; checkpoints: Checkpoint[] };
export type RecordedRun = { check: string; basis: string; own: string[]; unit: string; items: RecordedItem[] };
export type Runs = { machine: string; runs: RecordedRun[] };

// The basis of a run: the SHA-256 of the sources of the check's machine (the directory's own sources, then those of
// the directories it uses, as sources.ts orders them), each as its file name and its text.
export function runBasis(sources: readonly { file: string; text: string }[]): string {
  return sha256(new TextEncoder().encode(JSON.stringify(sources.map((s) => [s.file, s.text]))));
}

// The record of a run of a check that reads a person's own copy.
export function recordRun(check: Check, basis: string, result: CheckResult): RecordedRun {
  if (!check.own || check.own.length === 0) throw new Error(`check "${check.id}" reads no person's own copy`);
  return {
    check: check.id, basis, own: check.own.map((f) => f.sha256), unit: result.unit,
    items: result.items.map((i) => ({ id: i.id, passed: i.passed, total: i.total, checkpoints: i.checkpoints ?? [] })),
  };
}

// The result that a recorded run gave.
export function recordedResult(run: RecordedRun): CheckResult {
  return { check: run.check, unit: run.unit, items: run.items.map((i) => ({ ...i, failures: [] })) };
}

const HASH = /^[0-9a-f]{64}$/;
// A unit's id in a recorded run: a short label written by the check, which holds no content of the copy.
const ITEM_ID = /^[A-Za-z0-9 _.:#+/-]{1,64}$/;

// Reads and validates the content of a runs.json file.
export function parseRuns(data: unknown): Runs {
  const fail = (why: string): never => { throw new Error(`invalid runs: ${why}`); };
  const obj = (v: unknown, what: string): Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(`${what} is not an object`);
  const list = (v: unknown, what: string): unknown[] => (Array.isArray(v) ? v : fail(`${what} is not a list`));
  const only = (o: Record<string, unknown>, keys: string[], what: string): void => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`${what} has unknown field "${k}"`);
    for (const k of keys) if (!(k in o)) fail(`${what} has no field "${k}"`);
  };
  const count = (v: unknown, what: string): number => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : fail(`${what} is not a count`));
  const hash = (v: unknown, what: string): string => (typeof v === 'string' && HASH.test(v) ? v : fail(`${what} is not a SHA-256 in hexadecimal`));
  const top = obj(data, 'runs');
  only(top, ['machine', 'runs'], 'runs');
  if (typeof top.machine !== 'string' || top.machine === '') fail('runs.machine is not a non-empty string');
  const runs = list(top.runs, 'runs.runs').map((r, k): RecordedRun => {
    const what = `runs[${k}]`;
    const o = obj(r, what);
    only(o, ['check', 'basis', 'own', 'unit', 'items'], what);
    if (typeof o.check !== 'string' || o.check === '') fail(`${what}.check is not a non-empty string`);
    if (typeof o.unit !== 'string' || o.unit === '') fail(`${what}.unit is not a non-empty string`);
    const own = list(o.own, `${what}.own`).map((h, j) => hash(h, `${what}.own[${j}]`));
    if (own.length === 0) fail(`${what}.own names no file`);
    const items = list(o.items, `${what}.items`).map((x, j): RecordedItem => {
      const w = `${what}.items[${j}]`;
      const i = obj(x, w);
      only(i, ['id', 'passed', 'total', 'checkpoints'], w);
      if (typeof i.id !== 'string' || !ITEM_ID.test(i.id)) fail(`${w}.id is not a short label (${ITEM_ID})`);
      const passed = count(i.passed, `${w}.passed`);
      const total = count(i.total, `${w}.total`);
      if (passed > total) fail(`${w}.passed is more than its total`);
      const checkpoints = list(i.checkpoints, `${w}.checkpoints`).map((p, n): Checkpoint => {
        const c = obj(p, `${w}.checkpoints[${n}]`);
        only(c, ['at', 'hash'], `${w}.checkpoints[${n}]`);
        return { at: count(c.at, `${w}.checkpoints[${n}].at`), hash: hash(c.hash, `${w}.checkpoints[${n}].hash`) };
      });
      return { id: i.id as string, passed, total, checkpoints };
    });
    return { check: o.check as string, basis: hash(o.basis, `${what}.basis`), own, unit: o.unit as string, items };
  });
  const checks = runs.map((r) => r.check);
  if (new Set(checks).size !== checks.length) fail('a check has more than one recorded run');
  return { machine: top.machine as string, runs };
}

// How the result that judges a check's claims is obtained on a host:
//   rerun     the check reads no person's own copy, or the host holds every file it reads
//   recorded  from the check's recorded run; current says whether its basis is the basis now
//   missing   the host cannot rerun the check, and no run of it is recorded
export type Obtained = { by: 'rerun' } | { by: 'recorded'; run: RecordedRun; current: boolean } | { by: 'missing' };

export function obtain(check: Check, holdsAll: boolean, runs: readonly RecordedRun[], basis: string): Obtained {
  if (!check.own || holdsAll) return { by: 'rerun' };
  const run = runs.find((r) => r.check === check.id);
  return run ? { by: 'recorded', run, current: run.basis === basis } : { by: 'missing' };
}

// What is wrong with a machine's recorded runs, given its checks: each run is of a check of the machine that reads a
// person's own copy, and names that check's files.
export function runsProblems(runs: Runs, checks: readonly Check[]): string[] {
  const out: string[] = [];
  for (const r of runs.runs) {
    const c = checks.find((k) => k.id === r.check);
    if (!c) out.push(`${runs.machine}: recorded run of an unknown check "${r.check}"`);
    else if (c.machine !== runs.machine) out.push(`${runs.machine}: recorded run of check "${r.check}", which belongs to machine "${c.machine}"`);
    else if (!c.own) out.push(`${runs.machine}: recorded run of check "${r.check}", which reads no person's own copy`);
    else if (JSON.stringify(c.own.map((f) => f.sha256)) !== JSON.stringify(r.own)) out.push(`${runs.machine}: the recorded run of "${r.check}" names other files than the check reads`);
  }
  return out;
}

export function passingItems(r: CheckResult): number {
  return r.items.filter((i) => i.passed === i.total).length;
}

// Share `slice` (1 to `slices`) of a check's units: the units whose position k (from 0) in `units` has
// k % slices === slice - 1. The shares 1 to `slices` hold every unit exactly once, and each share spreads over the whole
// list, so that units of similar cost, which are often neighbours, are spread over the shares.
export function shareOf<T>(units: readonly T[], slice: number, slices: number): T[] {
  if (!Number.isInteger(slices) || slices < 1 || !Number.isInteger(slice) || slice < 1 || slice > slices) throw new Error(`no share ${slice} of ${slices}`);
  return units.filter((_, k) => k % slices === slice - 1);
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
    only(o, ['id', 'subject', 'statement', 'evidence', 'source', 'check', 'expect', 'game'], what);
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
    if (originKind === 'written-from-specification' || originKind === 'simulated-from-die-netlist' || (originKind === 'generated-by-implementation' && 'from' in org)) origin.from = str(org, 'from', `${what}.source.origin`);
    else if ('from' in org) fail(`${what}.source.origin.from is given, but ${originKind} names nothing`);
    const exp = obj(o.expect, `${what}.expect`);
    only(exp, ['unit', 'total', 'passing', 'failing'], `${what}.expect`);
    const expect: Claim['expect'] = { unit: str(exp, 'unit', `${what}.expect`), total: count(exp, 'total', `${what}.expect`), passing: count(exp, 'passing', `${what}.expect`) };
    if (expect.passing > expect.total) fail(`${what}.expect.passing is more than its total`);
    if ('failing' in exp) {
      const failing = exp.failing;
      if (!Array.isArray(failing) || failing.some((id) => typeof id !== 'string' || id === '')) fail(`${what}.expect.failing is not a list of unit ids`);
      const ids = failing as string[];
      if (new Set(ids).size !== ids.length || ids.length !== expect.total - expect.passing) fail(`${what}.expect.failing does not name each of the ${expect.total - expect.passing} units that do not pass once`);
      expect.failing = ids;
    }
    const claim: Claim = {
      id: str(o, 'id', what),
      subject: str(o, 'subject', what),
      statement: str(o, 'statement', what),
      evidence: evidence as EvidenceKind,
      source: { name: str(src, 'name', `${what}.source`), url: str(src, 'url', `${what}.source`), revision: str(src, 'revision', `${what}.source`), licence: str(src, 'licence', `${what}.source`), origin },
      check: str(o, 'check', what),
      expect,
    };
    if ('game' in o) claim.game = str(o, 'game', what);
    return claim;
  });
  if (top.original === true && claims.length > 0) fail('an original machine makes no claims about an original');
  const ids = claims.map((c) => c.id);
  if (new Set(ids).size !== ids.length) fail('claim ids repeat');
  return { machine, original: top.original as boolean, claims };
}

// How the units that do not pass in a result differ from those that a claim names as `failing`, or null when they are the same.
function notAsNamed(r: CheckResult, failing: readonly string[]): string | null {
  const fail = new Set(r.items.filter((i) => i.passed !== i.total).map((i) => i.id));
  const named = new Set(failing);
  const says = (ids: string[], what: string): string[] => (ids.length > 0 ? [`${ids.join(' ')} ${what}`] : []);
  const out = [...says([...fail].filter((id) => !named.has(id)), 'fail, which the claim does not name'), ...says([...named].filter((id) => !fail.has(id)), 'do not fail, which the claim names')];
  return out.length > 0 ? out.join('; ') : null;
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
      const others = e.failing ? notAsNamed(r, e.failing) : null;
      if (got.unit !== e.unit || got.total !== e.total || got.passing !== e.passing) {
        out.push(v(`claimed ${e.passing}/${e.total} ${e.unit}s pass; the check gives ${got.passing}/${got.total} ${got.unit}s${others ? `: ${others}` : ''}`));
      } else if (others) {
        out.push(v(others));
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

// Whether a claim can be judged from the shares of its check's run (judgeShare): it claims that every unit passes, or
// names every one that does not, so that each unit's own result, wherever it is run, is enough to judge it.
export const judgedByShares = (claim: Claim): boolean => claim.expect.passing === claim.expect.total || claim.expect.failing !== undefined;

// Judges the claims of one check from a run over one share of its units (Check.divide, shareOf): `units` is every unit
// of a whole run, and `result` is the run over `share`. A claim holds for the share when the result gives exactly the
// share's units, in order (no unit lost or added), in the claimed unit; the whole run's units number the claimed
// total; every unit that the claim names as failing is one of them; and the units of the share that do not pass every
// one of their cases are those that the claim names. So a claim holds for every share of a division exactly when judge()
// would find that it holds for the whole run. A claim that some unit fails, and that does not name it, is not judged
// from shares.
export function judgeShare(machines: Claims[], check: Check, units: readonly string[], share: readonly string[], result: CheckResult): Verdict[] {
  const out: Verdict[] = [];
  for (const m of machines) {
    for (const claim of m.claims) {
      if (claim.check !== check.id) continue;
      const v = (problem: string | null): Verdict => ({ machine: m.machine, claim: claim.id, check: check.id, problem });
      const e = claim.expect;
      const ids = result.items.map((i) => i.id);
      const failing = e.failing ?? [];
      const others = notAsNamed(result, failing.filter((id) => share.includes(id)));
      const unknown = failing.filter((id) => !units.includes(id));
      if (check.machine !== m.machine) out.push(v(`check "${check.id}" belongs to machine "${check.machine}"`));
      else if (!judgedByShares(claim)) out.push(v(`claimed ${e.passing}/${e.total} ${e.unit}s pass, which names no units, so a share of the run cannot judge it`));
      else if (JSON.stringify(ids) !== JSON.stringify(share)) out.push(v(`the share's run gives the units ${ids.join(' ')}, not the share's units ${share.join(' ')}`));
      else if (result.unit !== e.unit || units.length !== e.total) out.push(v(`claimed ${e.total} ${e.unit}s; the check has ${units.length} ${result.unit}s`));
      else if (unknown.length > 0) out.push(v(`the claim names ${unknown.join(' ')}, which the check does not have`));
      else if (others) out.push(v(`in this share ${others}`));
      else out.push(v(null));
    }
  }
  if (out.length === 0) out.push({ machine: check.machine, claim: null, check: check.id, problem: 'this check backs no claim' });
  return out;
}
