// What the library shows of a description beyond its name: the shelf it stands on, which follows from what its
// first root shows and needs at the host boundary, and the words that open the file declaring that root. Both
// follow from the description itself, so a new description gets them without any list to update.

import { parse, type Source } from '../src/index.ts';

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

// The first paragraph of the comment that opens the source declaring component `name`: the lines from the first
// line of the file that start with //, up to the first line that is not a comment or is an empty comment, joined
// with single spaces. Empty when that source does not open with a comment.
export function opening(sources: Source[], name: string): string {
  const source = sources.find((s) => parse(s.text, s.file).some((d) => d.k === 'component' && d.name === name));
  if (!source) throw new Error(`no source declares component ${name}`);
  const lines: string[] = [];
  for (const line of source.text.replace(/\r\n?/g, '\n').split('\n')) {
    const m = /^\/\/\s?(.*)$/.exec(line);
    if (!m || m[1].trim() === '') break;
    lines.push(m[1].trim());
  }
  return lines.join(' ');
}
