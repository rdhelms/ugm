// Kept runs: the result of each run of a check, kept with the hash of everything the run depended on, so that the
// check is rerun only when one of those inputs changes, and so that a claim's check is known to hold at a commit
// whose inputs are those of a kept run (proofOf).
//
// The inputs of a run are:
// - its code: the check's module and every module that it imports, transitively (codeHash), with the Node version;
// - every file it read through its CheckEnv, by the SHA-256 of the content it got: each repository file (env.text,
//   which is how a check reads descriptions and every file they include) and each fetched file (env.fetch), and each
//   directory of the repository it listed (env.list), by the SHA-256 of its list of names;
// - the units it ran, for a share of a divided check.
// A check reads the world only through its CheckEnv (test/kept.test.ts holds that no check imports node:fs or reads
// the process's environment), and its run is a function of its inputs, so a kept run whose code, units and every file
// read are unchanged gives the result that a rerun would give: a rerun reads the same files in the same order.
//
// A run is kept only after it really ran in this process on those inputs, in .cache/kept/<name>/<digest>.json, where
// the digest is the SHA-256 of its code, units and inputs, so that the runs of one check on different inputs are kept
// side by side and a store of kept runs only grows (CI keeps one such store for every job, as it keeps the fetched
// files). Each kept run names the CI run that ran it and that run's commit (Proved). A check whose code cannot be
// hashed (an import by a computed name) or that reads a person's own copy (judged by its runs.json instead) is never
// kept. UGM_RERUN=all reruns every check from scratch, and UGM_RERUN=<id>,<id> those checks; their new runs are kept.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { judge, judgeShare, shareOf, type Check, type CheckEnv, type CheckResult, type Claim } from '../src/evidence.ts';
import { root } from './load.ts';

export type Input = { kind: 'text' | 'fetch' | 'list'; name: string; sha256: string };
// The CI run in which a kept run really ran: the commit it checked out (GITHUB_SHA) and the run's id (GITHUB_RUN_ID)
// in this repository's GitHub Actions; null for a run made outside CI, which names no commit, since its checkout may
// hold changes that no commit holds.
export type Proved = { commit: string; run: string } | null;
export type KeptRun = { code: string; units: string[] | null; inputs: Input[]; result: CheckResult; proved: Proved };

// The CI run that this process runs in (Proved), from the environment GitHub Actions gives it.
export function provedHere(env: Record<string, string | undefined> = process.env): Proved {
  return env.GITHUB_ACTIONS === 'true' && env.GITHUB_SHA && env.GITHUB_RUN_ID ? { commit: env.GITHUB_SHA, run: env.GITHUB_RUN_ID } : null;
}

// Node's own SHA-256, many times faster than src/sha256.ts: the inputs of the kept runs are gigabytes.
const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');
const hashText = (s: string): string => sha256(s);
const hashList = (names: string[]): string => hashText(JSON.stringify(names));

// The env that the check runs with, and the list of every input it reads, in the order it reads them.
export function reading(env: CheckEnv): { env: CheckEnv; inputs: Input[] } {
  const inputs: Input[] = [];
  return {
    inputs,
    env: {
      ...env,
      text: async (path) => {
        const t = await env.text(path);
        inputs.push({ kind: 'text', name: path, sha256: hashText(t) });
        return t;
      },
      list: async (path) => {
        const names = await env.list(path);
        inputs.push({ kind: 'list', name: path, sha256: hashList(names) });
        return names;
      },
      fetch: async (url) => {
        const b = await env.fetch(url);
        inputs.push({ kind: 'fetch', name: url, sha256: sha256(b) });
        return b;
      },
    },
  };
}

// The relative modules that a module's source imports, statically or by import() of a literal; null when it imports
// one by a name computed at run time, which cannot be followed.
export function importsOf(source: string): string[] | null {
  const out: string[] = [];
  for (const m of source.matchAll(/\b(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of source.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  // import(...) as an expression: not a method called or declared as import (x.import(...), import(a: T): U { ... }).
  for (const m of source.matchAll(/(?<![.\w$])import\s*\(([^)]*)\)(?!\s*[{:])/g)) {
    const literal = /^\s*(['"])([^'"]*)\1\s*$/.exec(m[1]);
    if (!literal) return null;
    out.push(literal[2]);
  }
  return out;
}

// The hash of a module and every module it imports, transitively: each module's path (relative to `base`) and
// content, in path order. A bare specifier (a package) is hashed by the lockfile, a node: builtin by the Node
// version, which is always part of the hash. `read` gives a file's content, or null when there is none. Null when
// some import cannot be followed.
export function graphHash(entry: string, base: string, read: (file: string) => string | null, nodeVersion: string): string | null {
  const seen = new Map<string, string>();
  const pending = [resolve(entry)];
  let packages = false;
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    const text = read(file);
    if (text === null) return null;
    seen.set(file, text);
    const imports = importsOf(text);
    if (imports === null) return null;
    for (const spec of imports) {
      if (spec.startsWith('.') || spec.startsWith('/')) pending.push(resolve(dirname(file), spec));
      else if (!spec.startsWith('node:')) packages = true;
    }
  }
  if (packages) {
    const lock = read(join(base, 'package-lock.json'));
    if (lock === null) return null;
    seen.set(join(base, 'package-lock.json'), lock);
  }
  const parts = [...seen].map(([f, t]) => [relative(base, f), t] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return hashText(JSON.stringify([nodeVersion, parts]));
}

const readOrNull = (file: string): string | null => (existsSync(file) ? readFileSync(file, 'utf8') : null);

// The module of checks/ that exports each check, alone or in an exported array of checks.
let modules: Map<Check, string> | null = null;
async function moduleOf(check: Check): Promise<string | null> {
  if (!modules) {
    modules = new Map();
    const dir = join(root, 'checks');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts')).sort()) {
      const ns = (await import(pathToFileURL(join(dir, f)).href)) as Record<string, unknown>;
      for (const v of Object.values(ns).flatMap((x) => (Array.isArray(x) ? x : [x]))) if (typeof v === 'object' && v !== null && !modules.has(v as Check)) modules.set(v as Check, join(dir, f));
    }
  }
  return modules.get(check) ?? null;
}

// The hash of a check's code, or null when it cannot be hashed.
export async function codeHash(check: Check): Promise<string | null> {
  const file = await moduleOf(check);
  return file === null ? null : graphHash(file, root, readOrNull, process.version);
}

// Whether UGM_RERUN asks for the check to be rerun from scratch.
export function forced(id: string, spec = process.env.UGM_RERUN ?? ''): boolean {
  const ids = spec.split(',').map((x) => x.trim()).filter((x) => x !== '');
  return ids.includes('all') || ids.includes(id);
}

export const KEPT = join(root, '.cache', 'kept');

// The kept runs of `name` in the store `dir`, in the order of their file names.
function keptRuns(name: string, dir: string): KeptRun[] {
  const d = join(dir, name);
  if (!existsSync(d)) return [];
  const out: KeptRun[] = [];
  for (const f of readdirSync(d).filter((x) => x.endsWith('.json')).sort()) {
    try {
      out.push(JSON.parse(readFileSync(join(d, f), 'utf8')) as KeptRun);
    } catch {
      // a file cut off, which no run can be read from
    }
  }
  return out;
}

// The SHA-256 of each input as it is now, by its kind and name, for a caller that judges many kept runs while no input
// changes, so that each input is read and hashed once; an input that cannot be read has null.
export type Hashes = Map<string, string | null>;

async function hashNow(i: Input, env: CheckEnv, hashes: Hashes): Promise<string | null> {
  const key = `${i.kind} ${i.name}`;
  let now = hashes.get(key);
  if (now === undefined) {
    try {
      now = i.kind === 'text' ? hashText(await env.text(i.name)) : i.kind === 'list' ? hashList(await env.list(i.name)) : sha256(await env.fetch(i.name));
    } catch {
      now = null;
    }
    hashes.set(key, now);
  }
  return now;
}

// Whether a kept run's code and units are these and every input it read still has the content it had.
async function current(kept: KeptRun, code: string, units: readonly string[] | null, env: CheckEnv, hashes: Hashes): Promise<boolean> {
  if (kept.code !== code || JSON.stringify(kept.units) !== JSON.stringify(units ?? null) || !Array.isArray(kept.inputs)) return false;
  for (const i of kept.inputs) if ((await hashNow(i, env, hashes)) !== i.sha256) return false;
  return true;
}

// A kept run of `name` whose code and units are these and every input it read still has the content it had.
export async function keptRun(name: string, code: string, units: readonly string[] | null, env: CheckEnv, dir = KEPT, hashes: Hashes = new Map()): Promise<KeptRun | null> {
  for (const kept of keptRuns(name, dir)) if (await current(kept, code, units, env, hashes)) return kept;
  return null;
}

export function keep(name: string, run: KeptRun, dir = KEPT): void {
  const digest = hashText(JSON.stringify([run.code, run.units, run.inputs]));
  const file = join(dir, name, `${digest}.json`);
  mkdirSync(dirname(file), { recursive: true });
  const partial = `${file}.${process.pid}.partial`;
  writeFileSync(partial, JSON.stringify(run));
  renameSync(partial, file);
}

// The name under which a run of a check is kept: its id, or for share `slice` of `slices` of its units, the id and the
// share.
export const keptName = (id: string, division?: { slice: number; slices: number }): string =>
  division ? `${id}.share-${division.slice}-of-${division.slices}` : id;

// What proves a claim at the checkout as it is now: the kept runs of its check, over the whole run or over every share
// of a division of it (Check.divide), whose code, units and every input are as they are now and whose results give
// the claim (judge, judgeShare); their CI runs, in the order of the shares. Null when no such kept runs exist, and for
// a check that reads a person's own copy, which its recorded run judges instead (runs.json). `code` is the hash of the
// check's code (codeHash) when it is given, and `hashes` what the caller already knows of the inputs (Hashes).
export async function proofOf(machine: string, claim: Claim, check: Check, env: CheckEnv, dir = KEPT, code?: string | null, hashes: Hashes = new Map()): Promise<Proved[] | null> {
  if (check.own) return null;
  const held = (name: string): boolean => existsSync(join(dir, name));
  const slices = check.divide?.slices ?? 0;
  const shares = Array.from({ length: slices }, (_, k) => keptName(check.id, { slice: k + 1, slices }));
  if (!held(keptName(check.id)) && (slices === 0 || !shares.every(held))) return null;
  if (code === undefined) code = await codeHash(check);
  if (code === null) return null;
  const claims = [{ machine, original: false, claims: [claim] }];
  const whole = await keptRun(keptName(check.id), code, null, env, dir, hashes);
  if (whole && judge(claims, [check], new Map([[check.id, whole.result]])).every((v) => v.problem === null)) return [whole.proved];
  if (!check.divide || !shares.every(held)) return null;
  const units = await check.divide.units(env);
  const out: Proved[] = [];
  for (let slice = 1; slice <= slices; slice++) {
    const share = shareOf(units, slice, slices);
    const kept = await keptRun(shares[slice - 1], code, share, env, dir, hashes);
    if (!kept || judgeShare(claims, check, units, share, kept.result).some((v) => v.problem !== null)) return null;
    out.push(kept.proved);
  }
  return out;
}
