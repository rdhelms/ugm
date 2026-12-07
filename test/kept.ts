// Kept runs: the result of each run of a check, kept with the hash of everything the run depended on, so that the
// check is rerun only when one of those inputs changes.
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
// A run is kept only after it really ran in this process on those inputs (.cache/kept, which CI keeps between runs
// of the same part). A check whose code cannot be hashed (an import by a computed name) or that reads a person's own
// copy (judged by its runs.json instead) is never kept. UGM_RERUN=all reruns every check from scratch, and
// UGM_RERUN=<id>,<id> those checks; their new runs are kept.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult } from '../src/evidence.ts';
import { root } from './load.ts';

export type Input = { kind: 'text' | 'fetch' | 'list'; name: string; sha256: string };
export type KeptRun = { code: string; units: string[] | null; inputs: Input[]; result: CheckResult };

const utf8 = new TextEncoder();
const hashText = (s: string): string => sha256(utf8.encode(s));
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

const keptFile = (name: string): string => join(root, '.cache', 'kept', `${name}.json`);

// The kept run of `name`, when its code and units are these and every input it read still has the content it had.
export async function keptRun(name: string, code: string, units: readonly string[] | null, env: CheckEnv): Promise<KeptRun | null> {
  const file = keptFile(name);
  if (!existsSync(file)) return null;
  let kept: KeptRun;
  try {
    kept = JSON.parse(readFileSync(file, 'utf8')) as KeptRun;
  } catch {
    return null;
  }
  if (kept.code !== code || JSON.stringify(kept.units) !== JSON.stringify(units ?? null)) return null;
  for (const i of kept.inputs) {
    let now: string;
    try {
      now = i.kind === 'text' ? hashText(await env.text(i.name)) : i.kind === 'list' ? hashList(await env.list(i.name)) : sha256(await env.fetch(i.name));
    } catch {
      return null;
    }
    if (now !== i.sha256) return null;
  }
  return kept;
}

export function keep(name: string, run: KeptRun): void {
  const file = keptFile(name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(run));
}

