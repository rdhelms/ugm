// The site's service worker: the browser runs it beside the site's pages and asks it for what they load. It keeps what the
// Play page and the games that a person played needed, so that those play without a connection, and it answers from what
// it keeps where that is the very file that the release has, so that a new release costs only the files it changes.
//
// What it keeps is in one cache of the browser, under addresses of its own (kept, below):
//   page           the Play page of the release that is kept whole
//   list/<version> the release's list of its scripts and style sheets (web/build.ts, releaseFiles)
//   file/<...>     each file, by the SHA-256 of its content, so that releases with the same file share it
//   games          what each game or machine that was played loaded besides the app, by its address on the Play page
//   seen/<path>    the pictures and icons that pages showed
// The kept page changes to a newer release only once everything that it needs of that release is kept.
//
// This file imports nothing: a browser looks for a newer one by this one address, which holds no version.

type Files = {
  version: string; // as the scripts' addresses hold it (web/site/pages.ts, atVersion)
  headers: string; // changes whenever the headers that the site sends change, since a kept file is answered with its own
  app: Record<string, string>; // what the app loads whatever it opens: path -> the first 32 hexadecimal digits of the file's SHA-256
  parts: Record<string, string>; // what it loads for one machine or one game
};
type Games = Record<string, string[]>;
// What a page tells: that a game or machine has started, with its addresses on the Play page and the addresses that it loaded (opened), that a
// game was removed (forget), or that it asks which of them play without a connection (which), to be answered at `ports[0]`.
export type ToOfflineWorker = { t: 'opened'; games: string[]; loaded: string[] } | { t: 'forget'; game: string } | { t: 'which' };

// What a service worker has that a page has not, as far as it is used here.
type Extendable = Event & { waitUntil(p: Promise<unknown>): void };
type Fetching = Extendable & { request: Request; respondWith(r: Promise<Response>): void };
type Messaged = Extendable & { data: ToOfflineWorker; ports: MessagePort[] };
type Scope = {
  addEventListener(type: 'install' | 'activate', f: (e: Extendable) => void): void;
  addEventListener(type: 'fetch', f: (e: Fetching) => void): void;
  addEventListener(type: 'message', f: (e: Messaged) => void): void;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
};
const scope = self as unknown as Scope;

const PLAY = '/play/';
const LIST = 'play/files.json';
const cache = caches.open('ugm-offline');
const kept = (name: string): string => `${location.origin}/kept-by-offline-worker/${name}`;
const fileName = (list: Files, sha: string): string => kept(`file/${list.headers}/${sha}`);
const found = async (name: string): Promise<Response | undefined> => (await cache).match(name, { ignoreVary: true });
// A browser without room for it keeps nothing more, and what is asked for is answered all the same.
const keep = async (name: string, r: Response): Promise<boolean> => (await cache).put(name, r).then(() => true, () => false);

// A response of the bytes given, with another's headers. The browser takes the address of a module, by which it finds what the module
// imports, from the response if that has one: this one has none, so the address stays the one asked for, whichever
// release the file was first kept for.
function answerWith(bytes: BodyInit, from: Response): Response {
  const headers = new Headers(from.headers);
  for (const h of ['content-encoding', 'content-length']) headers.delete(h); // those of the bytes as they were sent
  return new Response(bytes, { headers });
}

// ----- the files of a release ------------------------------------------------------------------------------------------

// A release's list, or null where it cannot be had, as when a newer release has come meanwhile: the site then answers every
// version's address with the newer files (web/site/pages.ts, atVersion).
const lists = new Map<string, Promise<Files | null>>();
function listOf(version: string): Promise<Files | null> {
  const known = lists.get(version);
  if (known) return known;
  const list = (async () => {
    const name = kept(`list/${version}`);
    const here = await found(name);
    if (here) return await here.json() as Files;
    const r = await fetch(`/at/${version}/${LIST}`);
    if (!r.ok) return null;
    const text = await r.text();
    const files = JSON.parse(text) as Files;
    if (files.version !== version) return null;
    await keep(name, answerWith(text, r));
    return files;
  })().catch(() => {
    lists.delete(version); // no connection: the next asking tries again
    return null;
  });
  lists.set(version, list);
  return list;
}

async function shaOf(bytes: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// A file of a release: the kept one, or the site's, which is then kept if it is the release's.
// It is asked for by its address, and never by the page's own request for it: Safari's engine gives no answer to a request for an
// audio worklet's module that a service worker passes on.
async function fileOf(version: string, path: string): Promise<Response> {
  const address = `/at/${version}/${path}`;
  const list = await listOf(version);
  const sha = list?.app[path] ?? list?.parts[path];
  if (!list || !sha) return fetch(address);
  const here = await found(fileName(list, sha));
  if (here) return here;
  const r = await fetch(address);
  if (!r.ok) return r;
  const bytes = await r.arrayBuffer();
  if (await shaOf(bytes) === sha) await keep(fileName(list, sha), answerWith(bytes, r));
  return answerWith(bytes, r);
}

// ----- keeping the newest release whole --------------------------------------------------------------------------------

const AT_ONCE = 6; // how many files it fetches at a time
const readGames = async (): Promise<Games> => (await (await found(kept('games')))?.json() as Games | undefined) ?? {};
const writeGames = (games: Games): Promise<boolean> => keep(kept('games'), new Response(JSON.stringify(games)));

// Keeps the Play page as the site has it now, with all that the app needs, and what each game that was played needs; and
// removes what no longer belongs to any of these. A game that needs a file that is not in the release, or that could
// not be had, is kept no more until it is played again.
async function bringUpToDate(): Promise<void> {
  const page = await fetch(PLAY, { cache: 'no-cache' });
  if (!page.ok) return;
  const html = await page.text();
  const version = /"\/at\/([^/"]+)\//.exec(html)?.[1];
  const list = version === undefined ? null : await listOf(version);
  if (!list) return;
  const games = Object.entries(await readGames()).filter(([, paths]) => paths.every((p) => p in list.parts));
  const wanted = [...Object.keys(list.app), ...new Set(games.flatMap(([, paths]) => paths))];
  const nameOf = (path: string) => fileName(list, list.app[path] ?? list.parts[path]);
  const names = async () => new Set((await (await cache).keys()).map((r) => r.url));
  const before = await names();
  const missing = wanted.filter((p) => !before.has(nameOf(p)));
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let p = missing.shift(); p !== undefined; p = missing.shift()) await fileOf(version!, p).catch(() => null);
  }));
  const here = await names();
  const has = (p: string) => here.has(nameOf(p));
  if (!Object.keys(list.app).every(has)) return;
  const whole = games.filter(([, paths]) => paths.every(has));
  if (!await keep(kept('page'), answerWith(html, page)) || !await writeGames(Object.fromEntries(whole))) return;
  const stays = new Set([...Object.keys(list.app), ...whole.flatMap(([, paths]) => paths)].map(nameOf).concat(kept(`list/${version}`)));
  for (const url of here) if ((url.startsWith(kept('file/')) || url.startsWith(kept('list/'))) && !stays.has(url)) await (await cache).delete(url);
}

// One change of what is kept at a time, in the order asked for.
let last: Promise<unknown> = Promise.resolve();
const inTurn = (f: () => Promise<void>): Promise<void> => {
  const next = last.then(f).catch(() => {}); // such as without a connection: what is kept stays as it was
  last = next;
  return next;
};

async function told(m: ToOfflineWorker, port: MessagePort | undefined): Promise<void> {
  if (m.t === 'which') return port?.postMessage(await found(kept('page')) ? Object.keys(await readGames()) : []);
  if (m.t === 'forget') {
    const { [m.game]: _, ...rest } = await readGames();
    await writeGames(rest);
    return;
  }
  if (m.games.length > 0) {
    const versioned = m.loaded.map((url) => /^\/at\/([^/]+)\/(.+)$/.exec(new URL(url).pathname)).filter((x) => x !== null);
    const list = versioned.length === 0 ? null : await listOf(versioned[0][1]);
    const paths = list && [...new Set(versioned.map((x) => x[2]))].filter((p) => p in list.parts).sort();
    if (paths) await writeGames({ ...await readGames(), ...Object.fromEntries(m.games.map((g) => [g, paths])) });
  }
  await bringUpToDate();
}

// ----- answering the pages ---------------------------------------------------------------------------------------------

// The longest that the Play page waits for the site when a kept one is here.
const WAIT_MS = 4000;

// The Play page, from the site; and where that gives none, the kept one, which says so (web/offline.ts, cutOff).
async function playPage(e: Fetching): Promise<Response> {
  const site = fetch(e.request);
  const here = await found(kept('page'));
  if (!here) return site;
  const answer = await Promise.race([site.catch(() => null), new Promise<null>((late) => setTimeout(() => late(null), WAIT_MS))]);
  if (answer && answer.status < 500) return answer;
  return answerWith((await here.text()).replace('<html ', '<html data-cut-off '), here);
}

// Another page of the site, which needs a connection; without one, the Play page comes in its place where it is kept.
const otherPage = (request: Request): Promise<Response> => fetch(request).catch(async (e: unknown) => {
  if (!await found(kept('page'))) throw e;
  return Response.redirect(PLAY);
});

// A picture or an icon, from the site; and where that gives none, as it was last seen.
async function seen(request: Request, path: string): Promise<Response> {
  const name = kept(`seen${path}`);
  try {
    const r = await fetch(request);
    if (r.ok) await keep(name, answerWith(await r.clone().arrayBuffer(), r));
    return r;
  } catch (e) {
    const here = await found(name);
    if (!here) throw e;
    return here;
  }
}

scope.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const file = /^\/at\/([^/]+)\/(.+)$/.exec(url.pathname);
  if (file) e.respondWith(fileOf(file[1], file[2]));
  else if (e.request.mode === 'navigate') {
    if (url.pathname === PLAY) e.respondWith(playPage(e));
    else if (!url.pathname.startsWith(PLAY)) e.respondWith(otherPage(e.request)); // under it are files to save
  } else if (e.request.destination === 'image') e.respondWith(seen(e.request, url.pathname));
});

scope.addEventListener('message', (e) => e.waitUntil(e.data.t === 'which' ? last.then(() => told(e.data, e.ports[0])) : inTurn(() => told(e.data, e.ports[0]))));
scope.addEventListener('install', (e) => e.waitUntil(scope.skipWaiting()));
scope.addEventListener('activate', (e) => e.waitUntil(scope.clients.claim()));
