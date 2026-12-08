// The catalog (catalog.json): every machine that UGM could describe that anyone has listed so far, and games made
// for each. It is data, read by code. It lists only what exists outside UGM and how the entries relate; what UGM has
// done about each entry is never written in it, but follows from the repository (statusOf): whether machines/ has a
// directory for it, and the claims of that directory's claims.json.
//
//   id     the entry's name in the catalog; when machines/ has a directory for the entry, the directory's name
//   name   its name for people; for an entry with a directory, exactly its about.json's name
//   kind   one of KINDS
//   maker  who made it
//   year   the year it was first sold or published (absent when the catalog does not know it)
//   parts  the ids of the entries whose descriptions a description of this entry would use: the processor of a
//          console, the core that a variant of a processor keeps, the engine that a later engine extends
//   games  games made for it, each a title, or {title, machine} when machines/ has a directory that describes the
//          game itself (at a level above its machine, linked to it); a title is unique within its entry

import type { Claim, Claims, OriginKind } from '../../src/evidence.ts';

import { KINDS, type Kind, type Level } from '../grid.ts';

export { KINDS, LEVELS, KIND_WORDS, type Kind, type Level } from '../grid.ts';

export type CatalogGame = { title: string; machine: string | null };
export type CatalogEntry = { id: string; name: string; kind: Kind; maker: string; year: number | null; parts: string[]; games: CatalogGame[] };
export type Catalog = { machines: CatalogEntry[] };

export function parseCatalog(data: unknown, file = 'catalog.json'): Catalog {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`); };
  const obj = (v: unknown, what: string): Record<string, unknown> =>
    (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(`${what} is not an object`));
  const text = (v: unknown, what: string): string => (typeof v === 'string' && v.trim() === v && v !== '' ? v : fail(`${what} is not a non-empty string without surrounding spaces`));
  const only = (o: Record<string, unknown>, keys: string[], what: string) => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`${what} has unknown field "${k}"`);
  };
  const top = obj(data, 'the catalog');
  only(top, ['machines'], 'the catalog');
  if (!Array.isArray(top.machines)) fail('machines is not a list');
  const ids = new Set<string>();
  const machines = (top.machines as unknown[]).map((m, i): CatalogEntry => {
    const o = obj(m, `machines[${i}]`);
    const id = text(o.id, `machines[${i}].id`);
    const what = `machine "${id}"`;
    only(o, ['id', 'name', 'kind', 'maker', 'year', 'parts', 'games'], what);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) fail(`${what}: the id is not lower-case letters, digits and hyphens`);
    if (ids.has(id)) fail(`${what} is listed twice`);
    ids.add(id);
    const kind = text(o.kind, `${what}.kind`);
    if (!(KINDS as readonly string[]).includes(kind)) fail(`${what}: kind is not one of ${KINDS.join(', ')}`);
    if (o.year !== undefined && !(Number.isInteger(o.year) && (o.year as number) >= 1900 && (o.year as number) <= 2100)) fail(`${what}: year is not a year`);
    const list = (k: string): unknown[] => (Array.isArray(o[k]) ? (o[k] as unknown[]) : fail(`${what}: ${k} is not a list`));
    const parts = list('parts').map((p, j) => text(p, `${what}.parts[${j}]`));
    const games = list('games').map((g, j): CatalogGame => {
      if (typeof g === 'string') return { title: text(g, `${what}.games[${j}]`), machine: null };
      const go = obj(g, `${what}.games[${j}]`);
      only(go, ['title', 'machine'], `${what}.games[${j}]`);
      return { title: text(go.title, `${what}.games[${j}].title`), machine: text(go.machine, `${what}.games[${j}].machine`) };
    });
    const titles = new Set<string>();
    for (const g of games) {
      if (titles.has(g.title)) fail(`${what} lists the game "${g.title}" twice`);
      titles.add(g.title);
    }
    return { id, name: text(o.name, `${what}.name`), kind: kind as Kind, maker: text(o.maker, `${what}.maker`), year: (o.year as number | undefined) ?? null, parts, games };
  });
  for (const m of machines) {
    for (const p of m.parts) {
      if (!ids.has(p)) fail(`machine "${m.id}": its part "${p}" is not in the catalog`);
      if (p === m.id) fail(`machine "${m.id}" names itself as a part`);
    }
  }
  return { machines };
}

// ----- status ------------------------------------------------------------------------------------------------------

// The levels of what UGM has done about an entry or a game are defined in grid.ts.

// The origins of expected results that come from the original itself (src/evidence.ts).
export const FROM_ORIGINAL: readonly OriginKind[] = ['recorded-from-original', 'checked-on-original', 'derived-from-original-code'];

// What the repository holds for one directory of machines/: its claims.json (null when it has none), whether it
// holds a description, and the ids of its claims that are checked at the commit the site is built from (Checked in
// pages.ts; none when absent).
export type Directory = { name: string; claims: Claims | null; described: boolean; checked?: ReadonlySet<string> };

// The level that a set of claims gives something that is described, given the ids of the claims checked at the
// commit the site is built from: verified only when every claim is checked there.
export function levelOfClaims(claims: readonly Claim[], checked: ReadonlySet<string> = new Set()): Level {
  if (claims.length === 0) return 'described';
  const full = claims.every((c) => c.expect.passing === c.expect.total && checked.has(c.id));
  return full && claims.some((c) => FROM_ORIGINAL.includes(c.source.origin.kind)) ? 'verified' : 'tested';
}

export function directoryLevel(d: Directory | undefined): Level {
  if (!d || !d.described) return 'none';
  if (d.claims?.original) return 'made';
  return levelOfClaims(d.claims?.claims ?? [], d.checked);
}

// The claims of an entry's directory whose check runs a game's files (Claim.game).
export function gameClaims(d: Directory | undefined, title: string): Claim[] {
  return (d?.claims?.claims ?? []).filter((c) => c.game === title);
}

// A game's level: its own directory's, when it has one; else that of the claims about it in its machine's directory;
// else `described` when its machine is described, and `none` when it is not.
export function gameLevel(g: CatalogGame, machine: Directory | undefined, dirs: ReadonlyMap<string, Directory>): Level {
  if (g.machine !== null) return directoryLevel(dirs.get(g.machine));
  if (directoryLevel(machine) === 'none') return 'none';
  return levelOfClaims(gameClaims(machine, g.title), machine?.checked);
}

// How many of an entry's parts are described.
export function partsDescribed(e: CatalogEntry, dirs: ReadonlyMap<string, Directory>): number {
  return e.parts.filter((p) => directoryLevel(dirs.get(p)) !== 'none').length;
}

// ----- the catalog against the repository ---------------------------------------------------------------------------

// What is wrong between the catalog and the directories of machines/: every directory that is not made in UGM is an
// entry or a game of the catalog, by the same name, once; an entry with a directory has its about.json's name; each
// game that a machine's about.json names is a game of its entry; and each claim that names a game names one of its
// entry's games.
export function catalogProblems(catalog: Catalog, dirs: readonly (Directory & { about: { name: string; games: string[] } | null })[]): string[] {
  const out: string[] = [];
  const entries = new Map(catalog.machines.map((m) => [m.id, m]));
  const gameDirs = new Map<string, string[]>();
  for (const m of catalog.machines) for (const g of m.games) if (g.machine !== null) gameDirs.set(g.machine, [...(gameDirs.get(g.machine) ?? []), `${m.id}: ${g.title}`]);
  const names = new Set(dirs.map((d) => d.name));
  for (const [dir, where] of gameDirs) {
    if (!names.has(dir)) out.push(`catalog.json: the game ${where[0]} names machines/${dir}, which does not exist`);
    if (where.length > 1) out.push(`catalog.json: machines/${dir} is the game of more than one entry (${where.join('; ')})`);
    if (entries.has(dir)) out.push(`catalog.json: machines/${dir} is both an entry and a game`);
  }
  for (const d of dirs) {
    if (d.claims?.original) continue;
    const e = entries.get(d.name);
    if (!e && !gameDirs.has(d.name)) out.push(`catalog.json: machines/${d.name} is neither an entry nor a game`);
    if (e && d.about && e.name !== d.about.name) out.push(`catalog.json: "${e.id}" is named "${e.name}", and machines/${d.name}/about.json names it "${d.about.name}"`);
    if (e && d.about) for (const t of d.about.games) if (!e.games.some((g) => g.title === t)) out.push(`catalog.json: "${e.id}" has no game "${t}", which machines/${d.name}/about.json names`);
    for (const c of d.claims?.claims ?? []) {
      if (c.game === undefined) continue;
      if (!e) out.push(`machines/${d.name}/claims.json: the claim "${c.id}" names the game "${c.game}", and machines/${d.name} is not a catalog entry`);
      else if (!e.games.some((g) => g.title === c.game && g.machine === null)) out.push(`machines/${d.name}/claims.json: the claim "${c.id}" names the game "${c.game}", which "${e.id}" does not list`);
    }
  }
  return out;
}
