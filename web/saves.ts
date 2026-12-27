// The saves of games in a file, which a person takes to another browser or device, or keeps: of each game, what the game
// saved, the disks that it wrote on, the save states, and where it was left. The file holds none of the files that the
// person gave for the game. What the values that the browser keeps (app.ts, keyOf) share with the game's content is
// written as where it is there (delta.ts), and is made again where the person has the game too. Until then a game's
// saves wait beside the game, as they are in the file.
//
// The file is a zip archive: LIST, which holds the games as JSON, and the bytes of their values, deflated, each an entry of
// its own.

import { parseChanged, type Changed } from './changed.ts';
import { deltas, sourcesIn, undelta } from './delta.ts';
import { isLarge, keepable, whole, type FileBytes } from './files.ts';
import { printOf } from './prints.ts';
import { inflated, unzipFile, zip } from './zip.ts';

export const EXTENSION = '.ugm-saves';
const LIST = 'ugm-saves.json';
const FORMAT = 1;

// What the app keeps of a game (app.ts, Game).
export type SavedGame = { id: string; name: string; machine: string; setup: string; root: string; files: string[]; opened: number; served?: string; changed?: Changed; apart?: 'taken' | 'afresh' };

// A value as it is packed: plain data as it is, and in the place of
//   bytes that are all of a source:  { packed: 'source', source }
//   other bytes:                     { packed: 'bytes', data }, where data is a delta (delta.ts) from the sources
//   a Blob, such as a picture:       { packed: 'blob', data, type }
type Part = { packed: 'source'; source: number } | { packed: 'bytes'; data: Uint8Array } | { packed: 'blob'; data: Uint8Array; type: string };

// A game's saves. command: the one that starts the game (setup.ts), or "". opens: the name of what the person opened as the
// game, where one name says it. sources: the contents that the values are written from, by their SHA-256, each under the name
// that it has for the person. values: by their keys within the game's place.
export type Value = { key: string; value: unknown };
export type Packed = { game: SavedGame; command: string; opens: string | null; sources: { sha256: string; name: string }[]; values: Value[] };
export type Content = { name: string; bytes: FileBytes };

// A copy of a value, with what `f` makes of the parts of it that it knows.
async function mapped(value: unknown, f: (x: object) => Promise<unknown> | null): Promise<unknown> {
  if (typeof value !== 'object' || value === null) return value;
  const made = f(value);
  if (made) return made;
  if (Array.isArray(value)) return Promise.all(value.map((x) => mapped(x, f)));
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, x]) => [k, await mapped(x, f)] as const)));
}

const shaOf = async (bytes: FileBytes): Promise<string> => (await printOf('', bytes)).sha256;
async function bySha(contents: readonly Content[]): Promise<Map<string, Content>> {
  return new Map(await Promise.all(contents.map(async (c) => [await shaOf(c.bytes), c] as const)));
}

// Packs values, written from the contents given.
export async function pack(values: readonly Value[], contents: readonly Content[]): Promise<Pick<Packed, 'sources' | 'values'>> {
  const known = [...await bySha(contents)];
  const none = new Uint8Array(0);
  const write = deltas(known.map(([, c]) => (isLarge(c.bytes) ? none : c.bytes)));
  const packed = async (bytes: FileBytes): Promise<Part> => {
    const sha = await shaOf(bytes);
    const same = known.findIndex(([s]) => s === sha);
    if (same >= 0) return { packed: 'source', source: same };
    if (!isLarge(bytes)) return { packed: 'bytes', data: write(bytes) };
    // A large content (files.ts) is read whole only beside another of its length, such as the disk that it was at first.
    const like = known.findIndex(([, c]) => isLarge(c.bytes) && c.bytes.length === bytes.length);
    const sources = await Promise.all(known.map(([, c], k) => (k === like ? whole(c.bytes) : none)));
    return { packed: 'bytes', data: deltas(sources, 0)(await whole(bytes)) };
  };
  const out: Value[] = [];
  for (const { key, value } of values) {
    out.push({ key, value: await mapped(value, (x) => (x instanceof Uint8Array || isLarge(x) ? packed(x)
      : x instanceof Blob ? x.arrayBuffer().then((b): Part => ({ packed: 'blob', data: new Uint8Array(b), type: x.type })) : null)) });
  }
  return { sources: known.map(([sha256, c]) => ({ sha256, name: c.name })), values: out };
}

// The values that the contents given are enough to make again; and those that they are not enough for, still packed, with
// the names of the contents that these lack.
export async function unpack({ sources, values }: Pick<Packed, 'sources' | 'values'>, contents: readonly Content[]): Promise<{ made: Value[]; left: Value[]; lacks: string[] }> {
  const here = await bySha(contents);
  const known = sources.map((s) => here.get(s.sha256)?.bytes);
  const made: Value[] = [];
  const left: Value[] = [];
  const lacks = new Set<string>();
  for (const v of values) {
    const missing = new Set<number>();
    const source = (k: number): FileBytes => known[k] ?? (missing.add(k), new Uint8Array(0));
    const value = await mapped(v.value, (x) => {
      const part = x as Part;
      if (!('packed' in x)) return null;
      if (part.packed === 'source') return Promise.resolve(source(part.source));
      if (part.packed === 'blob') return Promise.resolve(new Blob([part.data as BlobPart], { type: part.type }));
      return (async () => {
        const from: Uint8Array[] = [];
        for (const k of sourcesIn(part.data)) from[k] = await whole(source(k));
        return missing.size > 0 ? null : keepable(undelta(part.data, from));
      })();
    });
    for (const k of missing) lacks.add(sources[k]?.name ?? 'a file');
    if (missing.size > 0) left.push(v);
    else made.push({ key: v.key, value });
  }
  return { made, left, lacks: [...lacks] };
}

// ----- the file ------------------------------------------------------------------------------------------------------

const deflated = async (bytes: Uint8Array): Promise<Uint8Array> => new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

export async function writeSaves(games: readonly Packed[]): Promise<Uint8Array> {
  const files: { name: string; bytes: Uint8Array }[] = [];
  let n = 0;
  const list = await mapped(games, (x) => {
    if (!(x instanceof Uint8Array)) return null;
    const entry = `values/${n++}`;
    return deflated(x).then((bytes) => (files.push({ name: entry, bytes }), { entry }));
  });
  files.push({ name: LIST, bytes: new TextEncoder().encode(JSON.stringify({ format: FORMAT, games: list }, null, 1)) });
  return zip(files, 'Saves of games, made by UGM. The files of the games are not in it. To go on with the games, open this file on the Play page of UGM.');
}

// Whether a file is one of saves: it holds LIST.
export const holdsSaves = (names: readonly string[]): boolean => names.includes(LIST);

// The keys that a game's saves have within its place (app.ts, keyOf).
const KEYS = /^(?:(?:save|media|disk|touch|state|before)\/.+|left|picture)$/s;
const isText = (x: unknown): x is string => typeof x === 'string';
const isHash = (x: unknown, digits: number): boolean => isText(x) && x.length === digits && /^[0-9a-f]+$/.test(x);

// Reads such a file. What it says is checked before anything is made of it: it may come from anywhere.
export async function readSaves(file: FileBytes): Promise<Packed[]> {
  const fail = (why: string): never => { throw new Error(why); };
  const entries = new Map((await unzipFile(file)).files.map((f) => [f.name, f.bytes]));
  const { format, games } = JSON.parse(new TextDecoder().decode(await whole(entries.get(LIST) ?? fail('it holds no saves')))) as { format: unknown; games: Packed[] };
  if (format !== FORMAT) fail('a newer UGM made it: load this page again, and then open it');
  if (!Array.isArray(games)) fail('it is damaged');
  for (const g of games) {
    const { id, name, machine, setup, root, files, opened, served, changed, apart } = g?.game ?? fail('it is damaged');
    if (changed !== undefined) parseChanged(changed);
    if (!isHash(id, 32) || ![name, machine, setup, root, g.command].every(isText) || !Number.isFinite(opened) || !(served === undefined || isText(served)) || !(apart === undefined || apart === 'taken' || apart === 'afresh') || !(g.opens === null || isText(g.opens))
      || !Array.isArray(files) || !files.every((f) => isHash(f, 64)) || !Array.isArray(g.sources) || !g.sources.every((s) => isHash(s?.sha256, 64) && isText(s.name))
      || !Array.isArray(g.values) || !g.values.every((v) => isText(v?.key) && KEYS.test(v.key))) fail('it is damaged');
  }
  const read = (values: Value[]) => mapped(values, (x) => {
    const { entry } = x as { entry?: unknown };
    if (!isText(entry)) return null;
    const bytes = entries.get(entry) ?? fail('it is damaged');
    return inflated(isLarge(bytes) ? bytes.blob : new Blob([bytes as BlobPart])).arrayBuffer().then((b) => new Uint8Array(b), () => fail('it is damaged'));
  }) as Promise<Value[]>;
  return Promise.all(games.map(async (g) => ({ ...g, values: await read(g.values) })));
}
