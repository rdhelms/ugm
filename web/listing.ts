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
//   template for a game made in UGM that is meant as the start of new games: true. The library offers to start a new
//            game as the person's own copy of it.
//   derivedFrom  the third-party works that the directory's descriptions are derived from, each with its `name`, `url`
//            and `revision`, its `licence` (an SPDX id of LICENCES in setup.ts), its `notice` (its copyright notice,
//            exactly as the work gives it, its lines joined by line breaks) and `licenceText` (the path, from the repository's root, of the licence's
//            text in licences/). The site shows them with the machine (test/legal.test.ts checks them).
export type PartAbout = { name: string; about: string; members: Record<string, string> };
export type Derived = { name: string; url: string; revision: string; licence: string; notice: string; licenceText: string };
export type About = { machine: string; name: string; summary: string; games: string[]; partOf: string[]; parts: Record<string, PartAbout>; template: boolean; derivedFrom: Derived[] };

export function parseAbout(data: unknown, file: string): About {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`); };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) fail('not an object');
  const o = data as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!['machine', 'name', 'summary', 'games', 'partOf', 'parts', 'template', 'derivedFrom'].includes(k)) fail(`unknown field "${k}"`);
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
  if (o.template !== undefined && o.template !== true) fail('template is not true');
  if (o.derivedFrom !== undefined && !Array.isArray(o.derivedFrom)) fail('derivedFrom is not a list');
  const fields = ['name', 'url', 'revision', 'licence', 'notice', 'licenceText'] as const;
  const derivedFrom = ((o.derivedFrom ?? []) as unknown[]).map((x, i): Derived => {
    const d = record(x, `derivedFrom[${i}]`);
    for (const k of Object.keys(d)) if (!(fields as readonly string[]).includes(k)) fail(`derivedFrom[${i}]: unknown field "${k}"`);
    const [name, url, revision, licence, notice, licenceText] = fields.map((k) => words(d[k], `derivedFrom[${i}].${k}`));
    return { name, url, revision, licence, notice, licenceText };
  });
  return { machine: text('machine'), name: text('name'), summary: text('summary'), games: list('games'), partOf: list('partOf'), parts, template: o.template === true, derivedFrom };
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
