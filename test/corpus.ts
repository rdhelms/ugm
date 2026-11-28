// The Node host's CheckEnv: repository files from disk, and fetched data cached under the gitignored .cache
// directory (test corpora are fetched at test time and never committed).

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CheckEnv } from '../src/evidence.ts';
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

export const nodeEnv: CheckEnv = {
  text: async (path) => readFileSync(join(root, path), 'utf8'),
  fetch: cachedFetch,
};
