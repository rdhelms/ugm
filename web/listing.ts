import type { Claim, OriginKind } from '../src/evidence.ts';
import type { MadeFile, Offered, ServedGame, Setups } from './setup.ts';
import { parseShot, type Shot } from './shot.ts';
import { parsePlayed, type Played } from './genres.ts';
import { KIND_WORDS, KINDS, type Kind } from './grid.ts';

// What the site and the library show of a description beyond its directory's name: the shelf it stands on, which
// follows from what its first root shows and needs at the host boundary, so that a new description needs no list
// updated to find its shelf; and what its about.json says about it.

// The library's shelves, by what a person can do with a description's first root: play it at once (it shows a
// picture, and the machine's own content fills every media storage), play it with content that the person
// supplies (it shows a picture, and at least one media storage that is not optional has no content of the machine's
// own, or a setups.json says how the person sets the machine up), or inspect it (it shows no picture).
export const SHELVES = ['ready', 'supply', 'inspect'] as const;
export type Shelf = (typeof SHELVES)[number];

export function shelfOf(host: { video: unknown[]; media: { name: string; optional: boolean }[] }, own: Record<string, unknown>, setUp = false): Shelf {
  if (host.video.length === 0) return 'inspect';
  return !setUp && host.media.every((m) => m.optional || m.name in own) ? 'ready' : 'supply';
}

// The site's modules of the descriptions (build.ts, machineModules), which hold what the page needs when it needs it:
//   machines.js           Listing of every machine: what the library shows of it, and nothing else
//   catalog.js            what the library's search finds besides (Catalogued), loaded when a person first searches
//   machines/<name>.js    Described: what opening the machine takes
//   sources/<name>.js     the sources of the machine's own directory, by their paths, and its about.json; each machine whose
//                         sources include them has them from there
//   setups/<name>.js      the machine's setups.json with its sets.json (SentSetups), when it has one
//   starts/<name>/<id>.js the content of a game that new games start from (About.starts), when it is not the machine's own: the
//                         bytes of each storage, deflated, in base64
//   made/<name>/<id>.js   the bytes of a medium that UGM makes for its setups, deflated, in base64
//   licences.js           UGM's licence, and the licences that the about.json files name
// compared: what the machine was compared with, for its card (comparedShort). setUp: whether it has setups. listed: what
// the catalog says of it (Listed); null for what is no machine of the catalog. known: the first games that
// the catalog lists for it, by which a person can tell what it is. played: what it is like to play (About).
type Source = { file: string; text: string };
export type Listed = { kind: Kind; maker: string; year: number | null };
export const KNOWN = 3;
// A game to start from without what only the build needs of it. module: the module of its content; null: the machine's own.
export type ListedStart = Pick<Start, 'id' | 'name' | 'summary'> & { module: string | null };
// A served game without its controls, which only the page that plays it needs, from the machine's setups.
export type ListedGame = Omit<ServedGame, 'controls'>;
export type Listing = {
  listed: Listed | null; known: string[]; name: string; about: Pick<About, 'name' | 'summary'> & { starts: ListedStart[] }; played: Played | null; original: boolean; compared: string; shelf: Shelf; drives: string[]; setUp: boolean; games: ListedGame[]; offered: Offered[];
};
export type Described = {
  name: string; sources: Source[]; roots: string[]; content: { root: string; storages: Record<string, { file: string; base64: string }> } | null;
  lenses: Source | null; original: boolean; claims: Claim[]; about: About; drives: string[];
};
// bytes: the module, by its path from the app's directory, that holds a made medium's bytes.
export type SentSetups = Omit<Setups, 'made'> & { made: Record<string, Omit<MadeFile, 'bytes'> & { bytes: { module: string } }> };
// games: the titles of the games that the catalog lists as made for each described machine, by the machine's directory.
// missing: what the catalog lists and no directory describes, with the games made for it that it lists for no described
// machine: a game that a described machine has too can be played on that one.
export type Missing = Listed & { name: string; games: string[] };
export type Catalogued = { games: Record<string, string[]>; missing: Missing[] };

type Entry = Listed & { id: string; name: string; games: { title: string }[] };
export function cataloguedFor(entries: readonly Entry[], described: ReadonlySet<string>): Catalogued {
  const titles = (e: Entry) => e.games.map((g) => g.title);
  const [here, missing] = [true, false].map((x) => entries.filter((e) => described.has(e.id) === x));
  const has = new Set(here.flatMap(titles));
  return {
    games: Object.fromEntries(here.filter((e) => e.games.length > 0).map((e) => [e.id, titles(e)])),
    missing: missing.map((e) => ({ name: e.name, kind: e.kind, maker: e.maker, year: e.year, games: titles(e).filter((t) => !has.has(t)) })),
  };
}

export const startsOf = (about: About): ListedStart[] =>
  about.starts.map(({ id, name, summary, content }) => ({ id, name, summary, module: Object.keys(content).length === 0 ? null : `starts/${about.machine}/${id}.js` }));

export const listingFor = (m: Described & { shelf: Shelf; setups: Setups | null }, entry: Entry | undefined): Listing => ({
  listed: entry ? { kind: entry.kind, maker: entry.maker, year: entry.year } : null, known: entry?.games.slice(0, KNOWN).map((g) => g.title) ?? [], name: m.name, about: { name: m.about.name, summary: m.about.summary, starts: startsOf(m.about) }, played: m.about.played, original: m.original, compared: comparedShort(m.claims), shelf: m.shelf, drives: m.drives,
  setUp: m.setups !== null, games: m.setups?.games.map(({ controls: _, ...g }) => g) ?? [], offered: m.setups?.offered ?? [],
});

// The kinds of what is no machine of the catalog: what was made in UGM, and a game of another machine that has a description
// of its own. Each has the words for one and for many, as the catalog's kinds do (grid.ts).
const OTHER_KINDS: Record<string, [string, string]> = { made: ['Made in UGM', 'Made in UGM'], game: ['Game', 'Games'] };
export const wordsFor = (kind: string): [string, string] => OTHER_KINDS[kind] ?? KIND_WORDS[kind as Kind];
export const kindOf = (m: Listing): string => m.listed?.kind ?? (m.original ? 'made' : 'game');

// The machines of a list by their kinds, in the order in which the site shows the kinds; a kind that has none is left out.
export const byKind = (list: readonly Listing[]): { kind: string; of: Listing[] }[] =>
  [...KINDS, ...Object.keys(OTHER_KINDS)].map((kind) => ({ kind, of: list.filter((m) => kindOf(m) === kind) })).filter(({ of }) => of.length > 0);

// The items of several lists, the first of each list first, then the second of each, and so on.
const inTurns = <T>(lists: T[][]): T[] => Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat();

// What the site offers to play at once, in the order in which it shows them: a machine that is itself a game (game: null), or
// a game that UGM serves for a machine. A game of each machine comes before the second of any, so that the first ones
// show how much the machines differ. A game that UGM serves for several machines is there once, for the first of them.
export type Ready = { machine: Listing; game: ListedGame | null };
export const playedOf = ({ machine, game }: Ready): Played | null => game ?? machine.played;
export function readyToPlay(machines: readonly Listing[]): Ready[] {
  const served = machines.map((machine) => machine.games.map((game) => ({ game, machine })));
  const first = new Map(served.flat().reverse().map((x) => [x.game.name, x.game]));
  return inTurns<Ready>([machines.filter((m) => m.shelf === 'ready' && m.about.starts.length === 0).map((machine) => ({ machine, game: null })),
    ...served.map((list) => list.filter((x) => first.get(x.game.name) === x.game))]);
}

// The address, from the app's directory, that opens a machine, or starts a game that UGM serves for it.
export const playAddress = (machine: string, game?: string): string => `?machine=${encodeURIComponent(machine)}${game === undefined ? '' : `&play=${encodeURIComponent(game)}`}`;

// The path, from the app's directory, of the picture of a game (pictures.ts), by its machine and its id there; and the sizes in
// which the pictures that the site holds are shown, by their paths.
export const pictureOf = (machine: string, id: string): string => `pictures/${machine}/${id}.png`;
export type Pictures = Readonly<Record<string, { width: number; height: number }>>;

// A machine's about.json: what the site and the app tell people about it, in plain words. It is data, read by code,
// and like claims.json it belongs to its machine's directory, because every fact in it is true of that machine only.
//   machine  the directory's name
//   name     the machine's name for people, such as "Game Boy"
//   summary  one or two sentences that need no technical knowledge
//   games    for a machine that runs games made for it: well-known games made for it. A name here says only that the
//            game was made for that machine; UGM's accuracy is measured by its claims (claims.json), not game by game.
//   partOf   for a part of other machines, such as a processor: machines that contain it
//   parts    for each component that the directory's own sources declare, by its name: what the machine's diagram
//            (diagram.ts) calls it (`name`), one sentence on what it does (`about`), and optionally what to call its
//            memories and instances (`members`: member name -> name), where the description's own names are terse
//   template for a game made in UGM that is meant as the start of new games: true; or, when its content alone makes games of
//            several kinds, a list of the games to start from, each with its `id`, `name`, `summary`, `picture` (as below) and,
//            unless it is the machine's own, `content`: the files that fill storages of the machine's own content instead
//            (storage name -> file name). The library offers to start a new game as the person's own copy of each.
//   genres, players  for a game made in UGM: what it is like to play (genres.ts). A machine made in UGM that is no game, such
//            as one that tests the runtime, has neither.
//   picture  for a game made in UGM: when in its run the picture was taken that the library shows of it (shot.ts)
//   derivedFrom  the third-party works that the directory's descriptions are derived from, each with its `name`, `url`
//            and `revision`, its `licence` (an SPDX id of LICENCES in setup.ts), its `notice` (its copyright notice,
//            exactly as the work gives it, its lines joined by line breaks) and `licenceText` (the path, from the repository's root, of the licence's
//            text in licences/). The site shows them with the machine (test/legal.test.ts checks them).
export type PartAbout = { name: string; about: string; members: Record<string, string> };
export type Start = { id: string; name: string; summary: string; picture: Shot | null; content: Record<string, string> };
export type Derived = { name: string; url: string; revision: string; licence: string; notice: string; licenceText: string };
export type About = { machine: string; name: string; summary: string; games: string[]; partOf: string[]; parts: Record<string, PartAbout>; starts: Start[]; played: Played | null; picture: Shot | null; derivedFrom: Derived[] };

export function parseAbout(data: unknown, file: string): About {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`); };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) fail('not an object');
  const o = data as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!['machine', 'name', 'summary', 'games', 'partOf', 'parts', 'template', 'genres', 'players', 'picture', 'derivedFrom'].includes(k)) fail(`unknown field "${k}"`);
  const text = (k: string): string => (typeof o[k] === 'string' && (o[k] as string).trim() !== '' ? (o[k] as string) : fail(`${k} is not a non-empty string`));
  const list = (k: string): string[] => {
    if (o[k] === undefined) return [];
    if (!Array.isArray(o[k]) || !(o[k] as unknown[]).every((x) => typeof x === 'string' && x.trim() !== '')) fail(`${k} is not a list of non-empty strings`);
    return o[k] as string[];
  };
  const record = (x: unknown, what: string): Record<string, unknown> =>
    (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : fail(`${what} is not an object`));
  const words = (x: unknown, what: string): string => (typeof x === 'string' && x.trim() !== '' ? x : fail(`${what} is not a non-empty string`));
  const parts: Record<string, PartAbout> = {};
  for (const [component, value] of Object.entries(record(o.parts ?? {}, 'parts'))) {
    const p = record(value, `parts.${component}`);
    for (const k of Object.keys(p)) if (!['name', 'about', 'members'].includes(k)) fail(`parts.${component}: unknown field "${k}"`);
    const members = Object.fromEntries(Object.entries(record(p.members ?? {}, `parts.${component}.members`))
      .map(([m, n]) => [m, words(n, `parts.${component}.members.${m}`)]));
    parts[component] = { name: words(p.name, `parts.${component}.name`), about: words(p.about, `parts.${component}.about`), members };
  }
  if (o.template !== undefined && o.template !== true && !(Array.isArray(o.template) && o.template.length > 0)) fail('template is not true or a list of games');
  const picture = o.picture === undefined ? null : parseShot(o.picture, 'picture', fail);
  const starts = (Array.isArray(o.template) ? o.template as unknown[] : []).map((x, i): Start => {
    const at = `template[${i}]`;
    const s = record(x, at);
    for (const k of Object.keys(s)) if (!['id', 'name', 'summary', 'picture', 'content'].includes(k)) fail(`${at}: unknown field "${k}"`);
    const id = words(s.id, `${at}.id`);
    if (!/^[a-z0-9-]+$/.test(id)) fail(`${at}.id is not made of small letters, digits and -`);
    return { id, name: words(s.name, `${at}.name`), summary: words(s.summary, `${at}.summary`), picture: s.picture === undefined ? null : parseShot(s.picture, `${at}.picture`, fail),
      content: Object.fromEntries(Object.entries(record(s.content ?? {}, `${at}.content`)).map(([storage, f]) => [storage, words(f, `${at}.content.${storage}`)])) };
  });
  if (new Set(starts.map((s) => s.id)).size < starts.length) fail('template has two games of one id');
  if (o.template === true) starts.push({ id: text('machine'), name: text('name'), summary: text('summary'), picture, content: {} });
  if (o.derivedFrom !== undefined && !Array.isArray(o.derivedFrom)) fail('derivedFrom is not a list');
  const fields = ['name', 'url', 'revision', 'licence', 'notice', 'licenceText'] as const;
  const derivedFrom = ((o.derivedFrom ?? []) as unknown[]).map((x, i): Derived => {
    const d = record(x, `derivedFrom[${i}]`);
    for (const k of Object.keys(d)) if (!(fields as readonly string[]).includes(k)) fail(`derivedFrom[${i}]: unknown field "${k}"`);
    const [name, url, revision, licence, notice, licenceText] = fields.map((k) => words(d[k], `derivedFrom[${i}].${k}`));
    return { name, url, revision, licence, notice, licenceText };
  });
  return { machine: text('machine'), name: text('name'), summary: text('summary'), games: list('games'), partOf: list('partOf'), parts, starts, played: o.genres === undefined && o.players === undefined ? null : parsePlayed(o, 'genres and players', fail), picture, derivedFrom };
}

// What the about.json files say about the components of some sources: the `parts` of every directory of machines/
// whose files are among them (a source's file is machines/<directory>/<name>.ugm).
export function labelsFor(sources: { file: string }[], abouts: About[]): Record<string, PartAbout> {
  const dirs = new Set(sources.map((s) => s.file.split('/').slice(0, -1).join('/')));
  return Object.assign({}, ...abouts.filter((a) => dirs.has(`machines/${a.machine}`)).map((a) => a.parts));
}

// The address of a machine directory's claims page, which shows each of its claims with its result and evidence; with
// a claim's id, the address of that claim on it.
export const claimsUrl = (dir: string, claim?: string): string => `/claims/${encodeURIComponent(dir)}/${claim === undefined ? '' : `#${claimAnchor(claim)}`}`;
export const claimAnchor = (claim: string): string => `claim-${claim.replace(/[^A-Za-z0-9_-]/g, '-')}`;

// What a machine's results were compared with, by where the expected results of its claims come from (Origin in
// src/evidence.ts), in the order in which the page names them: first what comes from the original. Each has a short name
// for a card and a full one. The fast tiers' claims compare UGM with itself (checks/tiers.ts), and have a name of their own,
// although their results too are generated by an implementation.
type Compared = OriginKind | 'reference-interpreter';
const COMPARED: Record<Compared, { short: string; full: string }> = {
  'recorded-from-original': { short: 'the original', full: 'recordings of the original' },
  'checked-on-original': { short: 'the original', full: 'tests that their publisher checked on the original' },
  'derived-from-original-code': { short: 'the original', full: 'the original’s own code' },
  'simulated-from-die-netlist': { short: 'a simulation of its transistors', full: 'a simulation of the original’s transistors' },
  'generated-by-implementation': { short: 'other implementations', full: 'other implementations, such as emulators' },
  'written-from-specification': { short: 'specifications', full: 'specifications of the original' },
  'not-stated': { short: 'tests of unstated origin', full: 'tests that do not state where their results come from' },
  'description-beneath': { short: 'UGM itself', full: 'UGM’s own, more detailed description' },
  'reference-interpreter': { short: 'UGM itself', full: 'UGM’s own reference interpreter' },
};
const WITHIN_UGM: readonly Compared[] = ['description-beneath', 'reference-interpreter'];

function compared(claims: readonly Claim[]): [Compared, number][] {
  const of = (c: Claim): Compared => (c.source.url === 'checks/tiers.ts' ? 'reference-interpreter' : c.source.origin.kind);
  return (Object.keys(COMPARED) as Compared[]).map((k): [Compared, number] => [k, claims.filter((c) => of(c) === k).length]).filter(([, n]) => n > 0);
}
const listed = (xs: string[], last = ' and '): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')}${last}${xs.at(-1)}`);

// For a card: what the machine was compared with. UGM itself is named only where there is nothing else.
export function comparedShort(claims: readonly Claim[]): string {
  if (claims.length === 0) return 'Not tested yet';
  const all = compared(claims).map(([k]) => k);
  const others = all.filter((k) => !WITHIN_UGM.includes(k));
  return `Compared ${others.length > 0 ? '' : 'only '}with ${listed([...new Set((others.length > 0 ? others : all).map((k) => COMPARED[k].short))])}`;
}

// For the player: how many of the claims state their full total, and how many were compared with what.
export function comparedInFull(claims: readonly Claim[]): string {
  if (claims.length === 0) return 'Not tested yet.';
  const passing = claims.filter((c) => c.expect.passing === c.expect.total).length;
  const totals = claims.length === 1 ? `1 claim, ${passing === 1 ? 'at its' : 'below its'} full total` : `${claims.length} claims, ${passing === claims.length ? 'all' : passing} at their full total`;
  const all = compared(claims);
  if (all.length === 1) return `${totals}, compared with ${COMPARED[all[0][0]].full}.`;
  return `${totals}: ${listed(all.map(([k, n], i) => `${n} ${i === 0 ? 'compared ' : ''}with ${COMPARED[k].full}`), ', and ')}.`;
}
