// The Node host's CheckEnv: repository files from disk, fetched data cached under the gitignored .cache directory
// (test corpora are fetched at test time and never committed), and the files of a person's own copies of games, read
// in place from the directories that UGM_OWN_COPIES lists (separated as PATH is) and never copied anywhere.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { CheckEnv, OwnFile } from '../src/evidence.ts';
import { root } from './load.ts';

class HttpError extends Error {
  readonly transient: boolean;
  constructor(message: string, transient: boolean) {
    super(message);
    this.transient = transient;
  }
}

// A network error (the request or its body cut off before the server answered in full) and a status that says the
// server cannot answer now (429, or 500 and above) are retried, waiting 1, 2, 4, 8, 16 and 32 seconds; any other HTTP
// error status fails at once, as does any check that compares a fetched file's SHA-256.
const cacheFile = (url: string): string => join(root, '.cache', 'fetch', url.replace(/^https:\/\//, ''));
async function cachedFetch(url: string): Promise<Uint8Array> {
  const file = cacheFile(url);
  if (existsSync(file)) return readFileSync(file);
  const waits = [1, 2, 4, 8, 16, 32];
  for (let attempt = 0; ; attempt++) {
    let data: Uint8Array;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new HttpError(`${url}: HTTP ${res.status}`, res.status === 429 || res.status >= 500);
      data = new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      if ((e instanceof HttpError && !e.transient) || attempt >= waits.length) throw e;
      await new Promise((r) => setTimeout(r, 1000 * waits[attempt]));
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    const partial = `${file}.${process.pid}.partial`;
    writeFileSync(partial, data);
    renameSync(partial, file);
    return data;
  }
}

// The files under some directories, found by their content: every file is listed by its length once, and a file
// is read and hashed only when a file of its length is asked for. Directories named .git are skipped.
export function ownCopies(dirs: readonly string[]): (file: OwnFile) => Promise<Uint8Array | null> {
  let byLength: Map<number, string[]> | null = null;
  const hashes = new Map<string, string>();
  const list = (): Map<number, string[]> => {
    const out = new Map<number, string[]>();
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir).sort()) {
        if (name === '.git') continue;
        const path = join(dir, name);
        const s = statSync(path);
        if (s.isDirectory()) walk(path);
        else if (s.isFile()) out.set(s.size, [...(out.get(s.size) ?? []), path]);
      }
    };
    for (const d of dirs) if (existsSync(d)) walk(d);
    return out;
  };
  return async (file) => {
    byLength ??= list();
    for (const path of byLength.get(file.bytes) ?? []) {
      let h = hashes.get(path);
      if (h === undefined) {
        h = createHash('sha256').update(readFileSync(path)).digest('hex');
        hashes.set(path, h);
      }
      if (h === file.sha256) return new Uint8Array(readFileSync(path));
    }
    return null;
  };
}

export const ownCopyDirs = (process.env.UGM_OWN_COPIES ?? '').split(delimiter).filter((d) => d !== '');

// A host's CheckEnv that also says which fetched files it holds already: the content of one, or null.
export type HoldingEnv = CheckEnv & { held?(url: string): Uint8Array | null };

export const nodeEnv: HoldingEnv = {
  text: async (path) => readFileSync(join(root, path), 'utf8'),
  list: async (path) => readdirSync(join(root, path)).sort(),
  fetch: cachedFetch,
  held: (url) => (existsSync(cacheFile(url)) ? readFileSync(cacheFile(url)) : null),
  own: ownCopies(ownCopyDirs),
};
