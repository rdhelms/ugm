// The browser's own storage for everything a person keeps: media content they supply, save memory, save states,
// and input bindings. It is one IndexedDB object store of keyed values in this browser profile; nothing in it
// ever leaves the browser.

import { isLarge, type Large } from './files.ts';

const DB = 'ugm';
const STORE = 'kv';

let db: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return db;
}

async function request<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = f(t.objectStore(STORE));
    t.commit(); // it is one request, which is kept even when the page is left before its answer
    r.onsuccess = () => resolve(r.result as T);
    r.onerror = () => reject(r.error);
  });
}

// One transaction, which `f` makes requests in; it gives what `f` returns once all of them are done.
async function transaction<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore, ask: <A>(r: IDBRequest<A>) => Promise<A>) => Promise<T>): Promise<T> {
  const d = await open();
  const t = d.transaction(STORE, mode);
  const done = new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error);
  });
  const ask = <A>(r: IDBRequest<A>) => new Promise<A>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const [out] = await Promise.all([f(t.objectStore(STORE), ask), done]);
  return out;
}

// A large file (files.ts) is kept once, however many of the values here hold it: its Blob under large/ and its SHA-256,
// and the keys of the values that have held it under large-in/ and that; each value keeps the rest of it. A Blob that no
// value holds any more is removed with the next value that is.
const BLOB = 'large/';
const HOLDERS = 'large-in/';
const under = (prefix: string): IDBKeyRange => IDBKeyRange.bound(prefix, prefix + '\uffff');

// The value with `f` of each large file that it holds in that file's place.
function withLarge(value: unknown, f: (x: Large) => unknown): unknown {
  if (isLarge(value)) return f(value);
  if (Array.isArray(value)) return value.map((x) => withLarge(x, f));
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, withLarge(x, f)]));
  return value;
}
function largeIn(value: unknown): Large[] {
  const out: Large[] = [];
  withLarge(value, (x) => { out.push(x); return x; });
  return out;
}

export async function get<T>(key: string): Promise<T | undefined> {
  const value = await request<unknown>('readonly', (s) => s.get(key));
  const large = largeIn(value);
  if (large.length === 0) return value as T | undefined;
  const blobs = new Map(await Promise.all(large.map(async (x) => [x.sha256, await request<Blob>('readonly', (s) => s.get(BLOB + x.sha256))] as const)));
  return withLarge(value, (x) => ({ ...x, blob: blobs.get(x.sha256) })) as T;
}
export const has = (key: string): Promise<boolean> => request<number>('readonly', (s) => s.count(key)).then((n) => n > 0);
export function put(key: string, value: unknown): Promise<void> {
  const large = largeIn(value);
  if (large.length === 0) return request('readwrite', (s) => s.put(value, key));
  return transaction('readwrite', async (s, ask) => {
    for (const x of large) {
      if (await ask(s.count(BLOB + x.sha256)) === 0) await ask(s.put(x.blob, BLOB + x.sha256));
      const holders = (await ask(s.get(HOLDERS + x.sha256)) as string[] | undefined) ?? [];
      if (!holders.includes(key)) await ask(s.put([...holders, key], HOLDERS + x.sha256));
    }
    await ask(s.put(withLarge(value, ({ blob: _, ...x }) => x), key));
  });
}
export const remove = (key: string): Promise<void> => transaction('readwrite', async (s, ask) => {
  await ask(s.delete(key));
  for (const h of await ask(s.getAllKeys(under(HOLDERS)))) {
    const sha = String(h).slice(HOLDERS.length);
    const holders: string[] = [];
    for (const k of await ask(s.get(h)) as string[]) if (largeIn(await ask(s.get(k))).some((x) => x.sha256 === sha)) holders.push(k);
    if (holders.length > 0) await ask(s.put(holders, h));
    else await Promise.all([ask(s.delete(h)), ask(s.delete(BLOB + sha))]);
  }
});

// Every key that starts with `prefix`, in order.
export const keys = (prefix: string): Promise<string[]> =>
  request<IDBValidKey[]>('readonly', (s) => s.getAllKeys(under(prefix))).then((k) => k.map(String));
