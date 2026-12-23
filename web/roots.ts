// The components of a description that can be its root: the components declared in `own` (by default every source)
// that no component of `sources` instantiates or is a model of. A component that a link declares as the higher level
// of another component comes after the components that no link puts above another, since the lowest level is the
// ground truth.

import { parse, parseRoot, type Source } from '../src/index.ts';

export function roots(sources: Source[], own: Source[] = sources): string[] {
  const decls = (list: Source[]) => list.flatMap((s) => parse(s.text, s.file));
  const comps = (list: Source[]) => decls(list).flatMap((d) => (d.k === 'component' ? [d] : []));
  const used = new Set(comps(sources).flatMap((c) => [...(c.model ? [c.model.component] : []), ...c.members.flatMap((m) => (m.k === 'inst' ? [m.component] : []))]));
  const higher = new Set(decls(sources).flatMap((d) => (d.k === 'link' && parseRoot(d.higher).name !== parseRoot(d.lower).name ? [parseRoot(d.higher).name] : [])));
  const candidates = comps(own).map((c) => c.name).filter((n) => !used.has(n));
  return [...candidates.filter((n) => !higher.has(n)), ...candidates.filter((n) => higher.has(n))];
}
