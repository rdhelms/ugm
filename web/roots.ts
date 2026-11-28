// The components of a description that can be its root: those that no other component instantiates.

import { parse, type Source } from '../src/index.ts';

export function roots(sources: Source[]): string[] {
  const decls = sources.flatMap((s) => parse(s.text, s.file));
  const comps = decls.flatMap((d) => (d.k === 'component' ? [d] : []));
  const used = new Set(comps.flatMap((c) => c.members.flatMap((m) => (m.k === 'inst' ? [m.component] : []))));
  return comps.map((c) => c.name).filter((n) => !used.has(n));
}
