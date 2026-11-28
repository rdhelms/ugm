// Which source files a description needs, when descriptions are kept in directories that use each other's
// components, functions and constants (for example, a game in one directory built from components kept in another).
//
// The sources of directory D are the files of D, then the files of every other directory that declares a name the
// files already taken use and do not declare, and so on until every used name is declared or declared nowhere.
// Names used but declared nowhere are left for elaboration to report. A name that two directories declare, when it
// is needed, is an error, because the choice between them would be arbitrary.

import { parse } from './syntax.ts';
import type { Source } from './elaborate.ts';

export type SourceDirectory = { name: string; sources: Source[] };

// exports: the names declared at the top level of some sources, which other sources can use.
// declares: every name declared anywhere in them, at the top level or inside a component, function or block.
// uses: the names they use that are not declared anywhere in them.
type Names = { exports: Set<string>; declares: Set<string>; uses: Set<string> };

function names(sources: readonly Source[]): Names {
  const exports = new Set<string>();
  const declares = new Set<string>();
  const used = new Set<string>();
  const visit = (x: unknown): void => {
    if (Array.isArray(x)) {
      for (const y of x) visit(y);
      return;
    }
    if (x === null || typeof x !== 'object') return;
    const o = x as Record<string, unknown>;
    const pattern = o.k === undefined && 'num' in o;
    if (o.k === 'name' || o.k === 'call') used.add(o.name as string);
    else if (pattern && typeof o.name === 'string') used.add(o.name.split('.')[0]);
    else if (typeof o.name === 'string') declares.add(o.name);
    if (o.k === 'member') used.add(o.obj as string);
    if (o.k === 'inst') used.add(o.component as string);
    if (o.k === 'link') {
      used.add(o.lower as string);
      used.add(o.higher as string);
    }
    for (const [key, v] of Object.entries(o)) if (key !== 'pos') visit(v);
  };
  for (const s of sources) {
    for (const d of parse(s.text, s.file)) {
      exports.add(d.name);
      visit(d);
    }
  }
  return { exports, declares, uses: new Set([...used].filter((n) => !declares.has(n))) };
}

export function sourcesFor(directories: readonly SourceDirectory[], name: string): Source[] {
  const all = new Map(directories.map((d) => [d.name, { dir: d, names: names(d.sources) }]));
  const start = all.get(name);
  if (!start) throw new Error(`no directory named "${name}"`);
  const taken = [start];
  const declared = new Set(start.names.exports);
  const pending = [...start.names.uses];
  while (pending.length > 0) {
    const n = pending.pop()!;
    if (declared.has(n)) continue;
    const providers = [...all.values()].filter((d) => !taken.includes(d) && d.names.exports.has(n));
    if (providers.length > 1) throw new Error(`"${n}" is declared in ${providers.map((d) => d.dir.name).join(' and ')}`);
    if (providers.length === 0) continue;
    const d = providers[0];
    taken.push(d);
    for (const x of d.names.exports) declared.add(x);
    pending.push(...d.names.uses);
  }
  return taken.flatMap((d) => d.dir.sources);
}
