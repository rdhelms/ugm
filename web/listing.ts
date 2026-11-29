// What the site and the library show of a description beyond its directory's name: the shelf it stands on, which
// follows from what its first root shows and needs at the host boundary, so that a new description needs no list
// updated to find its shelf; and what its about.json says about it.

// The library's shelves, by what a person can do with a description's first root: play it at once (it shows a
// picture, and the machine's own content fills every media storage), play it with content that the person
// supplies (it shows a picture, and at least one media storage has no content of the machine's own), or inspect it
// (it shows no picture).
export const SHELVES = ['ready', 'supply', 'inspect'] as const;
export type Shelf = (typeof SHELVES)[number];

export function shelfOf(host: { video: unknown[]; media: { name: string }[] }, own: Record<string, unknown>): Shelf {
  if (host.video.length === 0) return 'inspect';
  return host.media.every((m) => m.name in own) ? 'ready' : 'supply';
}

// A machine's about.json: what the site and the app tell people about it, in plain words. It is data, read by code,
// and like claims.json it belongs to its machine's directory, because every fact in it is true of that machine only.
//   machine  the directory's name
//   name     the machine's name for people, such as "Game Boy"
//   summary  one or two sentences that need no technical knowledge
//   games    for a machine that runs games made for it: well-known games made for it. A name here says only that the
//            game was made for that machine; UGM's accuracy is measured by its claims (claims.json), not game by game.
//   partOf   for a part of other machines, such as a processor: machines that contain it
export type About = { machine: string; name: string; summary: string; games: string[]; partOf: string[] };

export function parseAbout(data: unknown, file: string): About {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`); };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) fail('not an object');
  const o = data as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!['machine', 'name', 'summary', 'games', 'partOf'].includes(k)) fail(`unknown field "${k}"`);
  const text = (k: string): string => (typeof o[k] === 'string' && (o[k] as string).trim() !== '' ? (o[k] as string) : fail(`${k} is not a non-empty string`));
  const list = (k: string): string[] => {
    if (o[k] === undefined) return [];
    if (!Array.isArray(o[k]) || !(o[k] as unknown[]).every((x) => typeof x === 'string' && x.trim() !== '')) fail(`${k} is not a list of non-empty strings`);
    return o[k] as string[];
  };
  return { machine: text('machine'), name: text('name'), summary: text('summary'), games: list('games'), partOf: list('partOf') };
}
