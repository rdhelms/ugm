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

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { judge, judgeShare, shareOf, type Check, type CheckEnv, type CheckResult, type Claim } from '../src/evidence.ts';
import { graphHash, hashText, KEPT, readOrNull, sha256, type Proved } from './code.ts';
import type { HoldingEnv } from './corpus.ts';
import { root } from './load.ts';

export { forced, graphHash, importsOf, KEPT, provedHere, type Proved } from './code.ts';

export type Input = { kind: 'text' | 'fetch' | 'list'; name: string; sha256: string };
export type KeptRun = { code: string; units: string[] | null; inputs: Input[]; result: CheckResult; proved: Proved };

const hashList = (names: string[]): string => hashText(JSON.stringify(names));
const contentOf = (i: Input): string => `${i.kind} ${i.sha256} ${i.name}`;

// The env that the check runs with, and the list of every input it reads, in the order it first reads them: an input that
// it reads again, with the content it had, is in the list once.
export function reading(env: CheckEnv): { env: CheckEnv; inputs: Input[] } {
  const inputs: Input[] = [];
  const read = new Set<string>();
  const note = (i: Input): void => {
    if (read.has(contentOf(i))) return;
    read.add(contentOf(i));
    inputs.push(i);
  };
  return {
    inputs,
    env: {
      ...env,
      text: async (path) => {
        const t = await env.text(path);
        note({ kind: 'text', name: path, sha256: hashText(t) });
        return t;
      },
      list: async (path) => {
        const names = await env.list(path);
        note({ kind: 'list', name: path, sha256: hashList(names) });
        return names;
      },
      fetch: async (url) => {
        const b = await env.fetch(url);
        note({ kind: 'fetch', name: url, sha256: sha256(b) });
        return b;
      },
    },
  };
}

// The module of checks/ that makes each check and exports it, alone or in an exported array of checks. index.ts, which lists
// every check, comes last, since its hash changes with every check.
let modules: Map<Check, string> | null = null;
async function moduleOf(check: Check): Promise<string | null> {
  if (!modules) {
    modules = new Map();
    const dir = join(root, 'checks');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts')).sort((a, b) => Number(a === 'index.ts') - Number(b === 'index.ts') || (a < b ? -1 : 1))) {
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

function write(file: string, run: KeptRun): void {
  const partial = `${file}.${process.pid}.partial`;
  writeFileSync(partial, JSON.stringify(run));
  renameSync(partial, file);
}

// The kept runs of `name` in the store `dir`, in the order of their file names. A file whose list of inputs repeats some,
// as those kept before reading() listed each once, is written anew with each once: a check that reads the same files
// hundreds of times otherwise makes the store too large for CI to pack.
function keptRuns(name: string, dir: string): KeptRun[] {
  const d = join(dir, name);
  if (!existsSync(d)) return [];
  const out: KeptRun[] = [];
  for (const f of readdirSync(d).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const run = JSON.parse(readFileSync(join(d, f), 'utf8')) as KeptRun;
      const inputs = [...new Map(run.inputs.map((i) => [contentOf(i), i])).values()];
      out.push({ ...run, inputs });
      if (inputs.length < run.inputs.length) write(join(d, f), { ...run, inputs });
    } catch {
      // a file cut off, which no run can be read from
    }
  }
  return out;
}

// The SHA-256 of each input as it is now, by its kind and name, for a caller that judges many kept runs while no input
// changes, so that each input is read and hashed once; an input that cannot be read has null. A fetched file that the
// host does not hold is not fetched only to be hashed: its URL names a fixed revision (CheckEnv), so it is what it was.
export type Hashes = Map<string, string | null>;

async function hashNow(i: Input, env: HoldingEnv, hashes: Hashes): Promise<string | null> {
  const key = `${i.kind} ${i.name}`;
  let now = hashes.get(key);
  if (now === undefined) {
    try {
      if (i.kind === 'fetch' && env.held) {
        const held = env.held(i.name);
        now = held ? sha256(held) : i.sha256;
      } else now = i.kind === 'text' ? hashText(await env.text(i.name)) : i.kind === 'list' ? hashList(await env.list(i.name)) : sha256(await env.fetch(i.name));
    } catch {
      now = null;
    }
    hashes.set(key, now);
  }
  return now;
}

// Whether a kept run's code and units are these and every input it read still has the content it had.
async function current(kept: KeptRun, code: string, units: readonly string[] | null, env: HoldingEnv, hashes: Hashes): Promise<boolean> {
  if (kept.code !== code || JSON.stringify(kept.units) !== JSON.stringify(units ?? null) || !Array.isArray(kept.inputs)) return false;
  for (const i of kept.inputs) if ((await hashNow(i, env, hashes)) !== i.sha256) return false;
  return true;
}

// A kept run of `name` whose code and units are these and every input it read still has the content it had.
export async function keptRun(name: string, code: string, units: readonly string[] | null, env: HoldingEnv, dir = KEPT, hashes: Hashes = new Map()): Promise<KeptRun | null> {
  for (const kept of keptRuns(name, dir)) if (await current(kept, code, units, env, hashes)) return kept;
  return null;
}

export function keep(name: string, run: KeptRun, dir = KEPT): void {
  const digest = hashText(JSON.stringify([run.code, run.units, run.inputs]));
  const file = join(dir, name, `${digest}.json`);
  mkdirSync(dirname(file), { recursive: true });
  write(file, run);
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
export async function proofOf(machine: string, claim: Claim, check: Check, env: HoldingEnv, dir = KEPT, code?: string | null, hashes: Hashes = new Map()): Promise<Proved[] | null> {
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
