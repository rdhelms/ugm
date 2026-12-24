// The browser's own storage for everything a person keeps: media content they supply, save memory, save states,
// and input bindings. It is one IndexedDB object store of keyed values in this browser profile; nothing in it
// ever leaves the browser.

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

export const get = <T>(key: string): Promise<T | undefined> => request('readonly', (s) => s.get(key));
export const has = (key: string): Promise<boolean> => request<number>('readonly', (s) => s.count(key)).then((n) => n > 0);
export const put = (key: string, value: unknown): Promise<void> => request('readwrite', (s) => s.put(value, key));
export const remove = (key: string): Promise<void> => request('readwrite', (s) => s.delete(key));

// Every key that starts with `prefix`, in order.
export const keys = (prefix: string): Promise<string[]> =>
  request<IDBValidKey[]>('readonly', (s) => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + '￿'))).then((k) => k.map(String));
