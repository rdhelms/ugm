// Fetches test corpora at test time into the gitignored .cache directory. Corpora are never committed.
//
// Every corpus URL names a fixed commit, so a cached file never needs to be refreshed. A check may fetch only the
// first bytes of a file (an HTTP range request); such a prefix is cached next to where the whole file would be.

import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { root } from './load.ts';

async function download(url: string, bytes: number | null): Promise<Uint8Array> {
  const headers: Record<string, string> = bytes === null ? {} : { range: `bytes=0-${bytes - 1}` };
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers });
      if (res.status !== 200 && res.status !== 206) throw new Error(`${url}: HTTP ${res.status}`);
      const body = new Uint8Array(await res.arrayBuffer());
      // A server that ignores the range sends the whole file; its first bytes are the prefix asked for.
      return bytes === null || res.status === 206 ? body : body.subarray(0, Math.min(bytes, body.length));
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastError;
}

function store(file: string, data: Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true });
  const partial = `${file}.${process.pid}.partial`;
  writeFileSync(partial, data);
  renameSync(partial, file);
}

// Returns the path of a local copy of `url`, downloading it once into .cache/<cachePath>.
export async function cached(url: string, cachePath: string): Promise<string> {
  const file = join(root, '.cache', cachePath);
  if (!existsSync(file)) store(file, await download(url, null));
  return file;
}

// The first `bytes` bytes of the file at `url` (all of it when it is shorter), cached in .cache/<cachePath> when
// that is the whole file and in .cache/<cachePath>.prefix otherwise. `complete` tells whether it is the whole file.
export async function cachedPrefix(url: string, cachePath: string, bytes: number): Promise<{ text: string; complete: boolean }> {
  const file = join(root, '.cache', cachePath);
  const prefix = `${file}.prefix`;
  if (existsSync(file)) return { text: readFileSync(file).subarray(0, bytes).toString('utf8'), complete: statSync(file).size <= bytes };
  if (!existsSync(prefix) || statSync(prefix).size < bytes) {
    const body = await download(url, bytes);
    if (body.length < bytes) {
      store(file, body);
      return { text: new TextDecoder().decode(body), complete: true };
    }
    store(prefix, body);
  }
  return { text: readFileSync(prefix).subarray(0, bytes).toString('utf8'), complete: false };
}

// The complete elements at the start of a JSON array whose text may be cut off anywhere.
export function leadingElements(text: string): unknown[] {
  let i = text.indexOf('[');
  if (i < 0) return [];
  const out: unknown[] = [];
  i++;
  for (;;) {
    while (i < text.length && /[\s,]/.test(text[i])) i++;
    if (i >= text.length || text[i] === ']') return out;
    const start = i;
    let depth = 0;
    let inString = false;
    for (; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (c === '\\') i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') {
        depth--;
        if (depth === 0) { i++; break; }
      }
    }
    if (depth !== 0) return out;
    out.push(JSON.parse(text.slice(start, i)));
  }
}

// Runs `f` on every item, at most `limit` at a time, and returns the results in item order.
export async function mapLimit<T, R>(items: T[], limit: number, f: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const k = next++;
      out[k] = await f(items[k]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
