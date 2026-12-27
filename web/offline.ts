// Playing without a connection, and installing UGM as an app of the device. The service worker (offline-worker.ts) keeps
// what was played; here the page tells it what that was, and the library shows, while there is no connection, what plays
// without one.

import * as store from './store.ts';
import { el } from './dom.ts';
import { cutOffShelves } from './library.ts';
import type { ToOfflineWorker } from './offline-worker.ts';

// The service worker, once the browser runs it; null in a browser that runs none, where every game needs a connection.
const serviceWorker: Promise<ServiceWorker | null> = (async () => {
  if (!navigator.serviceWorker) return null;
  await navigator.serviceWorker.register(new URL('/play/web/offline-worker.js', location.origin), { scope: '/', type: 'module', updateViaCache: 'none' });
  return (await navigator.serviceWorker.ready).active;
})().catch(() => null);

const tell = async (m: ToOfflineWorker, ports: MessagePort[] = []): Promise<void> => (await serviceWorker)?.postMessage(m, ports);

// Has what the open page loaded kept, for the game or machine whose addresses are given; for the library, none.
export const keepOpened = (games: string[], loaded: string[]): Promise<void> => tell({ t: 'opened', games, loaded });
export const forgetOpened = (game: string): Promise<void> => tell({ t: 'forget', game });

// The addresses of the games and machines that play without a connection.
const WAIT_MS = 2000; // the longest that the library waits for the service worker's answer
async function withoutConnection(): Promise<Set<string>> {
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise<string[]>((resolve) => {
    port1.onmessage = (e: MessageEvent<string[]>) => resolve(e.data);
    setTimeout(() => resolve([]), WAIT_MS);
  });
  void tell({ t: 'which' }, [port2]);
  return new Set(await answer);
}

// Whether there is no connection: the service worker answered with the page that it keeps, since the site gave none, or the
// browser says so.
let cutOff = 'cutOff' in document.documentElement.dataset || !navigator.onLine;

// Marks the library's cards, each time that it has made them, by what plays without a connection.
export async function showOffline(): Promise<void> {
  const plays = await withoutConnection();
  cutOffShelves(cutOff ? plays : null);
  // The pictures of what plays without a connection are loaded, and so kept, while there is one.
  if (!cutOff) for (const a of document.querySelectorAll<HTMLAnchorElement>('#shelves a.card')) if (plays.has(a.search)) a.querySelector('img')?.setAttribute('loading', 'eager');
  el('cut-off').hidden = !cutOff;
  el('cut-off-says').textContent = plays.size > 0 ? 'What you have played in this browser plays without one, and is here. The rest needs a connection.'
    : 'What you play in this browser from now on is kept, and plays without one. Until then everything needs a connection.';
  const yours = [...document.querySelectorAll<HTMLAnchorElement>('#your-games a.card')];
  if (yours.length > 0) document.querySelector<HTMLElement>('#your-games .plays-offline')!.hidden = !yours.every((a) => plays.has(a.search));
  if (plays.size > 0) await offerInstall();
}
// The library has been shown.
export function offlineLibrary(): void {
  window.addEventListener('online', () => { cutOff = false; void showOffline(); });
  window.addEventListener('offline', () => { cutOff = true; void showOffline(); });
  el('cut-off-again').onclick = () => location.reload();
  void showOffline();
}

// ----- installing ------------------------------------------------------------------------------------------------------

// A browser that can install the site says so by an event, whose prompt() asks the person. Safari on an iPhone or iPad
// says nothing, and is the one browser that has navigator.standalone: there the person installs it from a menu.
type InstallEvent = Event & { prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }> };
let installable: InstallEvent | null = null;
const DECLINED = 'install-declined';
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // the page asks at its own place and time
  installable = e as InstallEvent;
  if (!el('library').hidden) void withoutConnection().then((plays) => { if (plays.size > 0) return offerInstall(); });
});
window.addEventListener('appinstalled', () => { el('install').hidden = true; });

// Offers to install UGM, which a person who has played something here may want, unless they have said no.
async function offerInstall(): Promise<void> {
  const byMenu = 'standalone' in navigator && navigator.standalone === false;
  if ((!installable && !byMenu) || cutOff || await store.has(DECLINED)) return;
  el('install').hidden = false;
  el('install-go').hidden = !installable;
  el('install-menu').hidden = installable !== null;
  el('install-go').onclick = async () => {
    const { outcome } = await installable!.prompt();
    installable = null; // it asks once
    el('install').hidden = true;
    if (outcome === 'dismissed') await store.put(DECLINED, true);
  };
  el('install-no').onclick = () => {
    el('install').hidden = true;
    void store.put(DECLINED, true);
  };
}
