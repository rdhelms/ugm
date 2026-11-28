// Fetches test corpora at test time into the gitignored .cache directory. Corpora are never committed.

import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { root } from './load.ts';

// Returns the bytes at `url`, downloading them once into .cache/<cachePath>.
export async function cached(url: string, cachePath: string): Promise<Buffer> {
  const file = join(root, '.cache', cachePath);
  if (existsSync(file)) return readFileSync(file);
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      const data = Buffer.from(await res.arrayBuffer());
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
