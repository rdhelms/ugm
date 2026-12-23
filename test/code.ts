// What kept runs (kept.ts) and kept passes (run.ts, kept-test.ts) are named by and where they are kept: the hash of a
// module with every module it imports, the CI run that a run was made in, and what UGM_RERUN asks to be run again.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { root } from './load.ts';

// The CI run in which a kept run really ran: the commit it checked out (GITHUB_SHA) and the run's id (GITHUB_RUN_ID)
// in this repository's GitHub Actions; null for a run made outside CI, which names no commit, since its checkout may
// hold changes that no commit holds.
export type Proved = { commit: string; run: string } | null;

// The CI run that this process runs in (Proved), from the environment GitHub Actions gives it.
export function provedHere(env: Record<string, string | undefined> = process.env): Proved {
  return env.GITHUB_ACTIONS === 'true' && env.GITHUB_SHA && env.GITHUB_RUN_ID ? { commit: env.GITHUB_SHA, run: env.GITHUB_RUN_ID } : null;
}

// Node's own SHA-256, many times faster than src/sha256.ts: the inputs of the kept runs are gigabytes.
export const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');
export const hashText = (s: string): string => sha256(s);

// The modules that a module's source imports, by a declaration or by an import expression of a literal; null when it
// imports one by a name computed at run time, which cannot be followed. Comments are read as code, so that a comment
// here must not hold an import expression.
export function importsOf(source: string): string[] | null {
  const out: string[] = [];
  for (const m of source.matchAll(/\b(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of source.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  // An import expression: not a method of that name, called (after a dot) or declared (before a colon or a brace).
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

export const readOrNull = (file: string): string | null => (existsSync(file) ? readFileSync(file, 'utf8') : null);

// Whether UGM_RERUN asks for the check to be rerun from scratch.
export function forced(id: string, spec = process.env.UGM_RERUN ?? ''): boolean {
  const ids = spec.split(',').map((x) => x.trim()).filter((x) => x !== '');
  return ids.includes('all') || ids.includes(id);
}

export const KEPT = join(root, '.cache', 'kept');
