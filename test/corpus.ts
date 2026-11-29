// The Node host's CheckEnv: repository files from disk, fetched data cached under the gitignored .cache directory
// (test corpora are fetched at test time and never committed), and the files of a person's own copies of games, read
// in place from the directories that UGM_OWN_COPIES lists (separated as PATH is) and never copied anywhere.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { CheckEnv, OwnFile } from '../src/evidence.ts';
import { root } from './load.ts';

async function cachedFetch(url: string): Promise<Uint8Array> {
  const file = join(root, '.cache', 'fetch', url.replace(/^https:\/\//, ''));
  if (existsSync(file)) return readFileSync(file);
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      const data = new Uint8Array(await res.arrayBuffer());
      mkdirSync(dirname(file), { recursive: true });
      const partial = `${file}.${process.pid}.partial`;
      writeFileSync(partial, data);
      renameSync(partial, file);
      return data;
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastError;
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

export const nodeEnv: CheckEnv = {
  text: async (path) => readFileSync(join(root, path), 'utf8'),
  fetch: cachedFetch,
  own: ownCopies(ownCopyDirs),
};
