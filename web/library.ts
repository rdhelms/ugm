// The library's machines and its search. The machines that a person brings a game to, and the parts that show no picture, are
// many: each shelf of them shows one kind at a time, in small tiles that name some of the games made for each machine,
// since a person knows their game better than the machine or board that it was made for. A search looks through every
// shelf at once, and through the games that the catalog lists for each machine, so that the name of a game a person
// owns finds the machine that plays it, or says that UGM does not have it yet.

import { el, make } from './dom.ts';
import { byKind, kindOf, playAddress, wordsFor, type Catalogued, type Listed, type Listing, type Missing } from './listing.ts';
import { findsGame, holds, searched, wordsOf, type Searched, type Word } from './library-search.ts';

// The catalog's words (catalog.js), once they have arrived.
let catalogued: Catalogued | null = null;

// ----- tiles -------------------------------------------------------------------------------------------------------

// A machine's games on its tile: the titles that a search found, or the first that the catalog lists. games: all of them, by
// title; called: the machine's name, maker, year and kind, and its directory's name, which is often what people call it, such as
// "n64"; about: these and its summary; line: where the tile names its games.
type Made = { called: Searched; about: Searched; games: () => readonly string[]; line: HTMLElement; usual: string };
const made = new WeakMap<Element, Made>();

function tile(o: { href: string; dir: string; name: string; kind: string; listed: Listed | null; about: string; usual: string; games: () => readonly string[] }): HTMLLIElement {
  const line = make('span', { className: 'card-about' }, o.usual);
  const of = o.listed ? [o.listed.maker, o.listed.year].filter((x) => x !== null).join(' · ') : wordsFor(o.kind)[0];
  const li = make('li', { dataset: { kind: o.kind } }, make('a', { className: 'card tile', href: o.href, title: o.about },
    make('h3', {}, o.name), make('span', { className: o.kind === 'made' ? 'kicker original' : 'card-meta' }, of), line));
  const called = `${of} ${wordsFor(o.kind).join(' ')} ${o.dir}`;
  made.set(li, { called: searched(o.name, called), about: searched(o.name, `${called} ${o.about}`), games: o.games, line, usual: o.usual });
  return li;
}

const machineTile = (m: Listing): HTMLLIElement => tile({
  href: playAddress(m.name), dir: m.name, name: m.about.name, kind: kindOf(m), listed: m.listed, about: m.about.summary,
  usual: m.known.join(', ') || m.about.summary, games: () => catalogued?.games[m.name] ?? m.known,
});

const missingTile = (m: Missing): HTMLLIElement => tile({
  href: `/progress/?${new URLSearchParams({ q: m.name }).toString()}`, dir: '', name: m.name, kind: m.kind, listed: m, about: '', usual: m.games.slice(0, 3).join(', '), games: () => m.games,
});

// ----- shelves -----------------------------------------------------------------------------------------------------

export const shelf = (id: string, title: string, note: string, ...content: HTMLElement[]): HTMLElement => make('section', { className: 'shelf', id },
  make('h2', { className: 'section-title' }, title), make('p', { className: 'note shelf-note' }, note), ...content);

// The kind that each shelf of machines shows, by the shelf's id. The browser keeps it with this visit to the page, so that
// going back from a machine comes back to it.
const chosen: Record<string, string> = (history.state as { kinds?: Record<string, string> } | null)?.kinds ?? {};

// A shelf of machines: a button for each kind that it has, and the tiles, by their makers and years.
export function machinesShelf(id: string, title: string, note: string, list: Listing[]): HTMLElement[] {
  if (list.length === 0) return [];
  const kinds = byKind(list);
  if (!kinds.some(({ kind }) => kind === chosen[id])) chosen[id] = kinds[0].kind;
  const buttons = kinds.map(({ kind: k, of }) => {
    const b = make('button', { type: 'button', className: 'toggle-chip', dataset: { kind: k } }, wordsFor(k)[1], make('span', { className: 'chip-n' }, String(of.length)));
    b.onclick = () => {
      chosen[id] = k;
      history.replaceState({ ...history.state, kinds: chosen }, '');
      arrange();
    };
    return b;
  });
  const order = (a: Listing, b: Listing): number => (a.listed?.maker ?? '').localeCompare(b.listed?.maker ?? '') || (a.listed?.year ?? 0) - (b.listed?.year ?? 0) || a.about.name.localeCompare(b.about.name);
  return [shelf(id, title, note, make('div', { className: 'toggles kinds', role: 'group', ariaLabel: `${title}: which kind to show` }, ...buttons),
    make('ul', { className: 'cards tiles' }, ...kinds.flatMap(({ of }) => of.sort(order).map(machineTile))))];
}

// Puts the shelves on the page, and a link to each above them.
export function showShelves(list: HTMLElement[]): void {
  el('shelves').replaceChildren(...list);
  el('shelf-links').replaceChildren(...list.map((s) => make('a', { className: 'toggle-chip', href: `#${s.id}` }, s.querySelector('h2')!.textContent!)));
  addMissing();
  arrange();
}

// What the catalog lists and UGM does not describe is on a shelf that only a search shows.
const MISSING = 'not-in-ugm-yet';
function addMissing(): void {
  if (!catalogued || document.getElementById(MISSING)) return;
  el('shelves').append(shelf(MISSING, 'Not in UGM yet', 'UGM can’t run these yet. If your copy of a game was made for a machine that UGM has, it may still play: open its file and see. Choose one of these to see what UGM needs for it.',
    make('ul', { className: 'cards tiles' }, ...catalogued.missing.map(missingTile)),
    make('p', { className: 'actions' }, make('label', { className: 'button small', htmlFor: 'file' }, 'Open a game…'))));
}

// ----- the search --------------------------------------------------------------------------------------------------

const search = el<HTMLInputElement>('search');
const NAMED = 4; // how many of the titles that a search finds a tile names

// Whether a search finds a card; a tile then names the games that it finds.
function finds(li: HTMLElement, words: readonly Word[]): boolean {
  const m = made.get(li);
  if (!m) return holds(searched(li.querySelector('h3')?.textContent ?? '', li.textContent ?? ''), words);
  const games = m.games().filter((g) => findsGame(searched(g), m.called, words));
  m.line.textContent = games.length === 0 ? m.usual : games.slice(0, NAMED).join(', ') + (games.length > NAMED ? ` and ${games.length - NAMED} more` : '');
  m.line.classList.toggle('found', games.length > 0);
  return games.length > 0 || holds(m.about, words);
}

// Without a connection, the shelves show only what plays without one, of every kind; a search finds the rest too, and says
// that it needs one. plays: the addresses of the games and machines that play without a connection; null: there is one.
let cutOff = false;
export function cutOffShelves(plays: ReadonlySet<string> | null): void {
  cutOff = plays !== null;
  el('shelves').classList.toggle('cut-off', cutOff);
  for (const a of el('shelves').querySelectorAll<HTMLAnchorElement>('.cards a.card')) {
    const away = plays !== null && !(a.pathname === location.pathname && plays.has(a.search));
    a.parentElement!.classList.toggle('away', away);
    a.querySelector('.card-needs')?.remove();
    if (away) a.append(make('span', { className: 'card-needs' }, 'Needs a connection'));
  }
  arrange();
}

// Shows, with no search, every shelf, and of the machines the chosen kind; with one, the cards that it finds, whatever shelf
// they are on, and the shelves that have one.
function arrange(): void {
  const words = wordsOf(search.value);
  const searching = words.length > 0;
  el('shelves').classList.toggle('searched', searching);
  // What a search finds comes right below it, in sight above a phone's keyboard.
  for (const id of ['open-game', 'shelf-links']) el(id).hidden = searching;
  let found = 0;
  for (const s of el('shelves').querySelectorAll<HTMLElement>('.shelf')) {
    for (const b of s.querySelectorAll<HTMLElement>('.kinds button')) b.setAttribute('aria-pressed', String(b.dataset.kind === chosen[s.id]));
    let here = 0;
    for (const li of s.querySelectorAll<HTMLElement>('.cards > li')) {
      const held = finds(li, words);
      li.hidden = searching ? !held : cutOff ? li.classList.contains('away') : s.id in chosen && li.dataset.kind !== chosen[s.id];
      if (!li.hidden) here++;
    }
    s.hidden = here === 0 || (!searching && s.id === MISSING);
    const link = el('shelf-links').querySelector<HTMLElement>(`a[href="#${s.id}"]`);
    if (link) link.hidden = s.hidden;
    found += here;
  }
  el('search-none').hidden = found > 0;
}

// The catalog's words arrive when the person first turns to the search, since most visits need none of them. Without them,
// the search looks through the library alone, and the next letter asks for them again.
let asking = false;
async function learnCatalog(): Promise<void> {
  if (catalogued || asking) return;
  asking = true;
  try {
    ({ catalogued } = await import(new URL('../catalog.js', import.meta.url).href) as { catalogued: Catalogued });
    addMissing();
    arrange();
  } catch { /* not loaded: see above */ } finally {
    asking = false;
  }
}

search.addEventListener('focus', () => void learnCatalog());
// The search is in the page's address, so that going back from what it found comes back to it.
search.addEventListener('input', () => {
  void learnCatalog();
  arrange();
  const q = search.value.trim();
  history.replaceState(history.state, '', q === '' ? location.pathname : `?${new URLSearchParams({ q }).toString()}`);
});
const asked = new URLSearchParams(location.search).get('q');
if (asked !== null) {
  search.value = asked;
  void learnCatalog();
}
