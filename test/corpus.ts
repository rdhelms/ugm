// Test corpora that are fetched at test time and kept in a local cache (.cache/, which git ignores). Nothing
// fetched here is ever committed.
//
// A corpus file is named by a URL that includes a fixed commit, so its content never changes, and the cache never
// needs to be refreshed. A check may ask for only the first `bytes` bytes of a file (an HTTP range request); the
// cache keeps the longest prefix fetched so far.

import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { root } from './load.ts';

const cacheDir = join(root, '.cache');

function cachePath(url: string): string {
  const u = new URL(url);
  return join(cacheDir, u.host, ...u.pathname.split('/').filter((s) => s !== '').map(decodeURIComponent));
}

async function download(url: string, bytes: number | null): Promise<Uint8Array> {
  const headers: Record<string, string> = bytes === null ? {} : { range: `bytes=0-${bytes - 1}` };
  let last: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers });
      if (res.status !== 200 && res.status !== 206) throw new Error(`${url}: HTTP ${res.status}`);
      const body = new Uint8Array(await res.arrayBuffer());
      // A server that ignores the range sends the whole file, which is also a valid prefix.
      return res.status === 206 || bytes === null ? body : body.subarray(0, Math.min(bytes, body.length));
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw last;
}

// The file at `url`, or its first `bytes` bytes (fewer when the file is shorter). `complete` tells whether the
// text is the whole file.
export async function fetchCached(url: string, bytes: number | null = null): Promise<{ text: string; complete: boolean }> {
  const whole = cachePath(url);
  const partial = `${whole}.prefix`;
  if (existsSync(whole)) return { text: readFileSync(whole, 'utf8'), complete: true };
  if (bytes !== null && existsSync(partial) && statSync(partial).size >= bytes) {
    return { text: readFileSync(partial).subarray(0, bytes).toString('utf8'), complete: false };
  }
  const body = await download(url, bytes);
  const complete = bytes === null || body.length < bytes;
  const target = complete ? whole : partial;
  mkdirSync(dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  writeFileSync(tmp, body);
  renameSync(tmp, target);
  return { text: new TextDecoder().decode(body), complete };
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
