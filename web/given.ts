// A game that a person made in UGM, in a link that gives it to someone: the archive that the game is exported as (app.ts,
// exportGame), whole. What the archive shares with the description that the game was made from is written as where it is there
// (delta.ts), so that the link is short. Whoever opens the link has that description from UGM's site; when the site has
// a newer one, the link says so and makes no game.

import { deltas, undelta } from './delta.ts';
import { DAMAGED, linkBytes, linkText } from './links.ts';
import { sha256 } from '../src/sha256.ts';

const FORMAT = 1;
const HASH = '#game=';
const MOST = 2 ** 24; // the most bytes of an archive

const basisOf = (sources: readonly Uint8Array[]): string => sha256(new TextEncoder().encode(sources.map((s) => sha256(s)).join())).slice(0, 16);

// The link's part after the address of the page. from: the directory of the description that the game was made from, whose
// bytes are the sources; null, with no sources: none that UGM's site has.
export async function hashOfGame(archive: Uint8Array, from: string | null, sources: readonly Uint8Array[]): Promise<string> {
  const head = new TextEncoder().encode(`${JSON.stringify({ format: FORMAT, from, basis: basisOf(sources) })}\n`);
  const delta = deltas(sources)(archive);
  const all = new Uint8Array(head.length + delta.length);
  all.set(head);
  all.set(delta, head.length);
  return HASH + await linkText(all);
}

export const holdsGame = (hash: string): boolean => hash.startsWith(HASH);

// Reads that part. archive: makes the archive again from the sources, which the reader gets by `from`.
export async function gameIn(hash: string): Promise<{ from: string | null; archive: (sources: readonly Uint8Array[]) => Uint8Array }> {
  const all = await linkBytes(hash.slice(HASH.length));
  const end = all.indexOf(10);
  let head: Record<string, unknown> | null = null;
  try {
    head = JSON.parse(new TextDecoder().decode(all.subarray(0, Math.max(0, end)))) as Record<string, unknown> | null;
  } catch { /* said below */ }
  if (typeof head !== 'object' || head === null) throw new Error(DAMAGED);
  const { format, from, basis } = head;
  if (format !== FORMAT) throw new Error('a newer UGM made it: load this page again');
  if (!(from === null || typeof from === 'string') || typeof basis !== 'string') throw new Error(DAMAGED);
  return { from, archive: (sources) => {
    if (basisOf(sources) !== basis) throw new Error('UGM has changed the game that it was made from since. Ask whoever gave it to you for a new link, or for the game as a file');
    try {
      return undelta(all.subarray(end + 1), sources, MOST);
    } catch {
      throw new Error(DAMAGED);
    }
  } };
}
