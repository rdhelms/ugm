// Which source files a description needs, when descriptions are kept in directories that use each other's
// components, functions and constants (for example, a game in one directory built from components kept in another).
//
// The sources of directory D are the files of D, then the files of every other directory that declares a name the
// files already taken use and do not declare, and so on until every used name is declared or declared nowhere.
// Names used but declared nowhere are left for elaboration to report. A name that two directories declare, when it
// is needed, is an error, because the choice between them would be arbitrary.

import { parse } from './syntax.ts';
import { parseRoot, type Source } from './elaborate.ts';

export type SourceDirectory = { name: string; sources: Source[] };

// exports: the names declared at the top level of some sources, which other sources can use.
// declares: every name declared anywhere in them, at the top level or inside a component, function or block.
// uses: the names they use that are not declared anywhere in them.
type Names = { exports: Set<string>; declares: Set<string>; uses: Set<string> };

// The names of one source, kept by its file and text, since every directory's names are needed each time the sources
// of any one directory are found: exports and declares as in Names, and every name it uses.
type SourceNames = { exports: string[]; declares: string[]; used: string[] };
const known = new Map<string, SourceNames>();

function sourceNames(s: Source): SourceNames {
  const key = `${s.file}\0${s.text}`;
  const got = known.get(key);
  if (got) return got;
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
    if (o.k === 'extend') used.add(o.component as string);
    if (o.k === 'component' && o.model) used.add((o.model as { component: string }).component);
    if (o.k === 'link') {
      used.add(parseRoot(o.lower as string).name);
      used.add(parseRoot(o.higher as string).name);
    }
    for (const key in o) if (key !== 'pos') visit(o[key]);
  };
  for (const d of parse(s.text, s.file)) {
    if (d.k !== 'extend') exports.add(d.name);
    visit(d);
  }
  const out = { exports: [...exports], declares: [...declares], used: [...used] };
  known.set(key, out);
  return out;
}

function names(sources: readonly Source[]): Names {
  const exports = new Set<string>();
  const declares = new Set<string>();
  const used = new Set<string>();
  for (const s of sources) {
    const n = sourceNames(s);
    for (const x of n.exports) exports.add(x);
    for (const x of n.declares) declares.add(x);
    for (const x of n.used) used.add(x);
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
