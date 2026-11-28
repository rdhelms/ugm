// The components of a description that can be its root: the components declared in `own` (by default every source)
// that no component of `sources` instantiates.

import { parse, type Source } from '../src/index.ts';

export function roots(sources: Source[], own: Source[] = sources): string[] {
  const comps = (list: Source[]) => list.flatMap((s) => parse(s.text, s.file)).flatMap((d) => (d.k === 'component' ? [d] : []));
  const used = new Set(comps(sources).flatMap((c) => c.members.flatMap((m) => (m.k === 'inst' ? [m.component] : []))));
  return comps(own).map((c) => c.name).filter((n) => !used.has(n));
}
