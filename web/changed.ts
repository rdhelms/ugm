// A game that a person changed: the changes, under the name that they gave them, which a version of the game among their
// games starts with (app.ts, Game), and which a link gives to someone else. The link holds the changes themselves, in the
// part of an address that a browser sends to no site, and nothing of the game: whoever opens it plays the game that UGM
// serves, or their own copy of it, with the changes.

import { parseMod, type Mod } from '../src/mod.ts';
import { inflated } from './zip.ts';

// sent: whether they came by a link, as they are.
export type Changed = { name: string; mod: Mod; sent?: true };

export const NAME_LENGTH = 80; // the most letters of a name
export function parseChanged(x: unknown): Changed {
  const { name, mod, sent } = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
  if (typeof name !== 'string' || name === '' || name.length > NAME_LENGTH) throw new Error('the changes have no name');
  return { name, mod: parseMod(mod), ...(sent === true ? { sent } : {}) };
}

// Whether two mods change the same: their edits and rules are the same, whatever content each names in its base.
export const sameChanges = (a: Mod | null, b: Mod | null): boolean => JSON.stringify([a?.edits ?? [], a?.rules]) === JSON.stringify([b?.edits ?? [], b?.rules]);

// What a link holds. game: the game's name; machine: the directory of the machine that plays it; served: its id among the
// machine's games, when UGM serves it; files: the SHA-256 of each file that the person gave as the game. A description that
// plays with no file has neither.
export type Sent = { game: string; machine: string; served?: string; files: string[]; changed: Changed };

const FORMAT = 1;
const HASH = '#changes=';
export const LONGEST = 32_000; // the most characters of a link: programs that carry messages cut or refuse longer ones
const MOST = 2 ** 22; // the most bytes that a link may hold once it is inflated

const toText = (bytes: Uint8Array): string => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromText = (text: string): Uint8Array => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// The link's part after the address that opens the game or, for a game that UGM does not serve, the library.
export async function hashOf({ changed: { name, mod }, ...sent }: Sent): Promise<string> {
  const json = new Blob([JSON.stringify({ format: FORMAT, ...sent, name, mod })]);
  return HASH + toText(new Uint8Array(await new Response(json.stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()));
}

export const holdsChanges = (hash: string): boolean => hash.startsWith(HASH);

// Reads that part. What it says is checked before anything is made of it: it may come from anyone.
export async function sentIn(hash: string): Promise<Sent> {
  const fail = (why: string): never => { throw new Error(why); };
  const damaged = 'it is damaged, or only part of it was copied';
  let read: Record<string, unknown>;
  try {
    const parts: BlobPart[] = [];
    const reader = inflated(new Blob([fromText(hash.slice(HASH.length)) as BlobPart])).body!.getReader();
    for (let size = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MOST) fail(damaged);
      parts.push(value as BlobPart);
    }
    read = JSON.parse(await new Blob(parts).text()) as Record<string, unknown>;
  } catch {
    return fail(damaged);
  }
  const { format, game, machine, served, files, name, mod } = read ?? fail(damaged);
  if (format !== FORMAT) fail('a newer UGM made it: load this page again');
  if (typeof game !== 'string' || typeof machine !== 'string' || !(served === undefined || typeof served === 'string')
    || !Array.isArray(files) || !files.every((f) => typeof f === 'string' && /^[0-9a-f]{64}$/.test(f))) return fail(damaged);
  return { game, machine, ...(served === undefined ? {} : { served }), files: files as string[], changed: parseChanged({ name, mod, sent: true }) };
}
