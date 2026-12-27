// The library's shelves and its search. The games that play at once, the machines that a person brings a game to, and the parts
// that show no picture are many: each shelf of them shows one kind at a time. The tile of a machine names some of the games made
// for it, since a person knows their game better than the machine or board that it was made for. A search looks through every
// shelf at once, and through the games that the catalog lists for each machine, so that the name of a game a person
// owns finds the machine that plays it, or says that UGM does not have it yet.

import { el, make } from './dom.ts';
import { choicesAmong, choicesOf } from './genres.ts';
import { byKind, kindOf, playAddress, playedOf, wordsFor, type Catalogued, type Listed, type Listing, type Missing, type Ready } from './listing.ts';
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
  const li = make('li', { dataset: { kinds: o.kind } }, make('a', { className: 'card tile', href: o.href, title: o.about },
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

// ----- the person's place in the library ----------------------------------------------------------------------------

// Where the person was in the library when they last left it, kept while the tab is open, so that coming back from a game comes
// back to the card that they left from: by the browser's Back, by loading the page again, or by the player's link to the
// library. address: the library's own (its query); whole: the ids of the shelves that show all their cards; card: the first
// card that was in sight, by its shelf and its link, and how far below the top of the window it was; null at the library's top.
type Place = { address: string; whole: string[]; card: { shelf: string; href: string; top: number } | null };
const PLACE = 'library-place', BY_LINK = 'library-by-link';
const HEAD = 52; // the height of the site's head, which covers what is behind it

function lastPlace(): Place | null {
  try {
    return JSON.parse(sessionStorage.getItem(PLACE) ?? 'null') as Place | null;
  } catch { return null; } // the browser keeps nothing for this site
}
export function keepPlace(): void {
  const cards = [...el('shelves').querySelectorAll<HTMLAnchorElement>('a.card')].filter((a) => a.offsetParent !== null);
  const first = scrollY === 0 ? undefined : cards.find((a) => a.getBoundingClientRect().bottom > HEAD);
  const card = first ? { shelf: first.closest('.shelf')!.id, href: first.getAttribute('href')!, top: first.getBoundingClientRect().top } : null;
  try {
    sessionStorage.setItem(PLACE, JSON.stringify({ address: location.search, whole: [...whole], card } satisfies Place));
  } catch { /* as above */ }
}

const place = ((): Place | null => {
  let byLink = false;
  try {
    byLink = sessionStorage.getItem(BY_LINK) !== null;
    sessionStorage.removeItem(BY_LINK);
  } catch { /* as above */ }
  const [now] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const last = lastPlace();
  return last && (byLink || now?.type !== 'navigate') && last.address === location.search ? last : null;
})();
const whole = new Set(place?.whole);

// Comes back to the person's place, once the shelves are in sight, and gives whether there was one to come back to.
export function comeBack(): boolean {
  window.addEventListener('pagehide', () => { if (!el('library').hidden) keepPlace(); });
  if (!place?.card) return false;
  const { shelf: id, href, top } = place.card;
  const card = [...document.querySelectorAll(`#${CSS.escape(id)} a.card`)].find((a) => a.getAttribute('href') === href);
  if (card) scrollBy({ top: card.getBoundingClientRect().top - top, behavior: 'instant' });
  return card !== undefined;
}

// Has a link to the library lead to the person's place in it.
export function leadBack(link: HTMLAnchorElement): void {
  const lead = () => { link.search = lastPlace()?.address ?? ''; };
  lead();
  link.addEventListener('click', () => {
    lead(); // the person may have opened a game from the library since, without leaving the page
    try {
      sessionStorage.setItem(BY_LINK, '');
    } catch { /* as above */ }
  });
}

// ----- shelves -----------------------------------------------------------------------------------------------------

export const shelf = (id: string, title: string, note: string, ...content: HTMLElement[]): HTMLElement => make('section', { className: 'shelf', id },
  make('h2', { className: 'section-title' }, title), make('p', { className: 'note shelf-note' }, note), ...content);

// A shelf's cards. Where they are more than `atFirst`, it shows that many, and a button that shows the rest (arrange). games:
// whether they are games, whose cards stand two in a row on a phone.
export function cardList(cards: HTMLLIElement[], atFirst = Infinity, games = false): HTMLElement[] {
  const list = make('ul', { className: games ? 'cards games' : 'cards' }, ...cards);
  if (cards.length <= atFirst) return [list];
  list.dataset.atFirst = String(atFirst);
  const all = make('button', { type: 'button', className: 'button small' });
  all.onclick = () => {
    const next = cards.find((li) => li.classList.contains('later'));
    whole.add(list.closest('.shelf')!.id);
    arrange();
    next?.querySelector<HTMLElement>('.card')!.focus();
  };
  return [list, make('p', { className: 'actions unfold' }, all)];
}

// A shelf that shows one kind of its cards at a time, with a button for each kind. Each card names in data-kinds the kinds that
// it is of. The page's address holds the kind that a shelf shows, by the shelf's id, unless it is the first.
type OfKind = { kind: string; words: string; n: number };
const chosen: Record<string, { kind: string; first: string }> = {};
export function shelfByKind(id: string, title: string, note: string, kinds: OfKind[], ...content: HTMLElement[]): HTMLElement {
  const known = (kind: string | null | undefined): kind is string => kinds.some((k) => k.kind === kind);
  const wanted = [chosen[id]?.kind, new URLSearchParams(location.search).get(id)].find(known);
  chosen[id] = { kind: wanted ?? kinds[0].kind, first: kinds[0].kind };
  const buttons = kinds.map(({ kind, words, n }) => {
    const b = make('button', { type: 'button', className: 'toggle-chip', dataset: { kind } }, words, make('span', { className: 'chip-n' }, String(n)));
    b.onclick = () => {
      chosen[id].kind = kind;
      keepAddress();
      arrange();
    };
    return b;
  });
  return shelf(id, title, note, make('div', { className: 'toggles kinds', role: 'group', ariaLabel: `${title}: which kind to show` }, ...buttons), ...content);
}

// A shelf of machines, by their makers and years.
export function machinesShelf(id: string, title: string, note: string, list: Listing[]): HTMLElement[] {
  if (list.length === 0) return [];
  const kinds = byKind(list);
  const order = (a: Listing, b: Listing): number => (a.listed?.maker ?? '').localeCompare(b.listed?.maker ?? '') || (a.listed?.year ?? 0) - (b.listed?.year ?? 0) || a.about.name.localeCompare(b.about.name);
  return [shelfByKind(id, title, note, kinds.map(({ kind, of }) => ({ kind, words: wordsFor(kind)[1], n: of.length })),
    make('ul', { className: 'cards tiles' }, ...kinds.flatMap(({ of }) => of.sort(order).map(machineTile))))];
}

// The shelf of the games that play at once: all of them, or those that one choice fits (genres.ts).
const ALL = 'all';
export function readyShelf(id: string, title: string, note: string, list: Ready[], cardOf: (r: Ready) => HTMLLIElement, atFirst: number): HTMLElement[] {
  if (list.length === 0) return [];
  const cards = list.map((r) => {
    const li = cardOf(r);
    li.dataset.kinds = [ALL, ...choicesOf(playedOf(r))].join(' ');
    return li;
  });
  return [shelfByKind(id, title, note, [{ kind: ALL, words: 'All', n: list.length }, ...choicesAmong(list.map(playedOf)).map(({ choice, words, n }) => ({ kind: choice, words, n }))], ...cardList(cards, atFirst, true))];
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

// Shows, with no search, every shelf, with the chosen kind of its cards, and of many cards the first; with one, the cards that
// it finds, whatever shelf they are on, and the shelves that have one.
function arrange(): void {
  const words = wordsOf(search.value);
  const searching = words.length > 0;
  el('shelves').classList.toggle('searched', searching);
  // What a search finds comes right below it, in sight above a phone's keyboard.
  for (const id of ['open-game', 'shelf-links']) el(id).hidden = searching;
  let found = 0;
  for (const s of el('shelves').querySelectorAll<HTMLElement>('.shelf')) {
    const kind = chosen[s.id]?.kind;
    for (const b of s.querySelectorAll<HTMLElement>('.kinds button')) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    const atFirst = searching || cutOff || whole.has(s.id) ? Infinity : Number(s.querySelector<HTMLElement>('.cards')!.dataset.atFirst ?? Infinity);
    let here = 0;
    for (const li of s.querySelectorAll<HTMLElement>('.cards > li')) {
      const held = finds(li, words);
      const shown = searching ? held : cutOff ? !li.classList.contains('away') : kind === undefined || li.dataset.kinds!.split(' ').includes(kind);
      if (shown) here++;
      li.classList.toggle('later', shown && here > atFirst);
      li.hidden = !shown || here > atFirst;
    }
    const unfold = s.querySelector<HTMLElement>('.unfold');
    if (unfold) {
      unfold.hidden = here <= atFirst;
      unfold.querySelector('button')!.textContent = `Show all ${here}`;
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

// The search is in the page's address, and so is the kind that a shelf shows, so that a link leads to them and going back comes
// back to them.
function keepAddress(): void {
  const now = new URLSearchParams();
  const q = search.value.trim();
  if (q !== '') now.set('q', q);
  for (const [id, { kind, first }] of Object.entries(chosen)) if (kind !== first) now.set(id, kind);
  history.replaceState(history.state, '', now.size === 0 ? location.pathname : `?${now.toString()}`);
}

search.addEventListener('focus', () => void learnCatalog());
search.addEventListener('input', () => {
  void learnCatalog();
  arrange();
  keepAddress();
});
const asked = new URLSearchParams(location.search).get('q');
if (asked !== null) {
  search.value = asked;
  void learnCatalog();
}
