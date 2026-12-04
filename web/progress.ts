// The script of the progress page's grid (web/site/pages.ts): searching, filtering and sorting its tiles, an overview
// of every tile as one square each, and a panel that says what a chosen tile needs and how to help. The page is whole
// without it. It reads only the page, and the filters live in the page's address so that a view can be shared.

import { KIND_WORDS, LEVEL_CLASS, LEVEL_WORDS, LEVELS, type Kind, type Level } from './grid.ts';
import { issueLink, issueSearch, TITLES } from './issues.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const atlas = $('atlas');
const detail = $('atlas-detail');
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {}, ...children: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
const levelOfClass = new Map(LEVELS.map((l) => [LEVEL_CLASS[l], l]));
const levelOf = (el: Element): Level => [...el.classList].map((c) => levelOfClass.get(c)).find((l) => l !== undefined) ?? 'none';

// Text as the search compares it: lower case, without accents, with typographic quotes plain.
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').toLowerCase();

type Card = { el: HTMLElement; kind: string; year: number | null; head: HTMLElement; level: Level; text: string; games: Tile[]; index: number };
type Tile = { el: HTMLButtonElement; li: HTMLElement; level: Level; text: string; card: Card };

const cards: Card[] = [...atlas.querySelectorAll<HTMLElement>('.mc')].map((el, index) => {
  const head = el.querySelector<HTMLElement>('.mt')!;
  const kind = el.dataset.kind ?? '';
  const words = KIND_WORDS[kind as Kind]?.join(' ') ?? 'made in ugm';
  const card: Card = {
    el, kind, year: el.dataset.year ? Number(el.dataset.year) : null, head, level: levelOf(el), index,
    text: fold(`${head.querySelector('.mt-name')?.textContent ?? ''} ${el.dataset.maker ?? ''} ${words} ${el.dataset.id ?? ''}`), games: [],
  };
  card.games = [...el.querySelectorAll<HTMLButtonElement>('.g')].map((b) => ({ el: b, li: b.parentElement!, level: levelOf(b), text: fold(b.textContent ?? ''), card }));
  return card;
});
const heads = [...atlas.querySelectorAll<HTMLElement>('.kind-head')];
const byId = new Map(cards.map((c) => [c.el.dataset.id ?? '', c]));
const nameOf = (c: Card) => c.head.querySelector('.mt-name')?.textContent ?? '';

// ----- the filters -------------------------------------------------------------------------------------------------

const state = { q: '', levels: new Set<Level>(LEVELS), kinds: new Set<string>(), era: '', show: 'all', sort: 'kind' };
const search = $<HTMLInputElement>('atlas-q');
const era = $<HTMLSelectElement>('atlas-era');
const show = $<HTMLSelectElement>('atlas-show');
const sort = $<HTMLSelectElement>('atlas-sort');
const levelButtons = [...document.querySelectorAll<HTMLButtonElement>('.toggle-chip[data-level]')];
const kindButtons = [...document.querySelectorAll<HTMLButtonElement>('.toggle-chip[data-kind]')];

function readAddress(): void {
  const p = new URLSearchParams(location.search);
  state.q = p.get('q') ?? '';
  const levels = p.get('level')?.split(',').filter((l): l is Level => (LEVELS as readonly string[]).includes(l));
  state.levels = new Set(levels && levels.length > 0 ? levels : LEVELS);
  state.kinds = new Set(p.get('kind')?.split(',').filter((k) => kindButtons.some((b) => b.dataset.kind === k)) ?? []);
  state.era = [...era.options].some((o) => o.value === p.get('era')) ? p.get('era')! : '';
  state.show = [...show.options].some((o) => o.value === p.get('show')) ? p.get('show')! : 'all';
  state.sort = [...sort.options].some((o) => o.value === p.get('sort')) ? p.get('sort')! : 'kind';
}

function writeAddress(): void {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.levels.size < LEVELS.length) p.set('level', [...state.levels].join(','));
  if (state.kinds.size > 0) p.set('kind', [...state.kinds].join(','));
  if (state.era) p.set('era', state.era);
  if (state.show !== 'all') p.set('show', state.show);
  if (state.sort !== 'kind') p.set('sort', state.sort);
  const query = p.toString();
  history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
}

function showControls(): void {
  search.value = state.q;
  era.value = state.era;
  show.value = state.show;
  sort.value = state.sort;
  for (const b of levelButtons) b.setAttribute('aria-pressed', String(state.levels.has(b.dataset.level as Level)));
  for (const b of kindButtons) b.setAttribute('aria-pressed', String(state.kinds.has(b.dataset.kind!)));
}

const matches = (text: string, words: string[]) => words.every((w) => text.includes(w));

// A card shows its first SHORT kept games, and a button for the rest, until it is opened; a search shows every game
// it finds. A card with only a few games more than SHORT shows them all.
const SHORT = 12;
const openCards = new Set<Card>();
const moreButtons = new Map<Card, HTMLButtonElement>();
for (const c of cards) {
  if (c.games.length <= SHORT + 3) continue;
  const b = make('button', { className: 'g-more', type: 'button' });
  b.addEventListener('click', () => {
    if (openCards.has(c)) openCards.delete(c);
    else openCards.add(c);
    apply();
    if (!openCards.has(c)) c.el.scrollIntoView({ block: 'nearest' });
  });
  c.el.querySelector('.gs')!.append(make('li', { className: 'gs-more' }, b));
  moreButtons.set(c, b);
}

function foldGames(c: Card, searching: boolean): void {
  const b = moreButtons.get(c);
  if (!b) return;
  const kept = c.games.filter((g) => !g.li.hidden);
  const folds = !searching && !openCards.has(c) && kept.length > SHORT + 3;
  kept.forEach((g, i) => g.li.classList.toggle('folded', folds && i >= SHORT));
  for (const g of c.games) if (g.li.hidden) g.li.classList.remove('folded');
  (b.parentElement as HTMLElement).hidden = searching || kept.length <= SHORT + 3;
  b.textContent = openCards.has(c) ? 'Show fewer' : `Show all ${kept.length} games`;
  b.setAttribute('aria-expanded', String(openCards.has(c)));
}

// Which tiles the filters keep: a game is kept when it passes the filters, and a machine's own tile when it does; a
// card is shown when its machine or any of its games is kept, with a machine that is not kept dimmed.
function apply(): void {
  const words = fold(state.q).split(/\s+/).filter(Boolean);
  const decade = state.era ? Number(state.era) : null;
  let machines = 0;
  let games = 0;
  for (const c of cards) {
    const inCard = (state.kinds.size === 0 || state.kinds.has(c.kind)) && (decade === null || (c.year !== null && c.year >= decade && c.year < decade + 10));
    const named = words.length > 0 && matches(c.text, words);
    const isMachine = c.kind !== 'made';
    const keepMachine = inCard && isMachine && state.show !== 'games' && state.levels.has(c.level) && (words.length === 0 || named);
    let kept = 0;
    for (const g of c.games) {
      const keep = inCard && state.show !== 'machines' && state.levels.has(g.level) && (words.length === 0 || named || matches(g.text, words));
      g.li.hidden = !keep;
      if (keep) kept++;
    }
    foldGames(c, words.length > 0);
    c.el.hidden = !keepMachine && kept === 0;
    c.head.classList.toggle('dim', !keepMachine);
    if (keepMachine) machines++;
    games += kept;
  }
  for (const h of heads) h.hidden = state.sort !== 'kind' || !cards.some((c) => c.kind === h.dataset.kind && !c.el.hidden);
  $('atlas-count').textContent = `${machines} ${machines === 1 ? 'machine' : 'machines'} and ${games} ${games === 1 ? 'game' : 'games'}`;
  drawMosaic();
}

// The parts of a card that are described, as a share of its parts.
const nearness = (c: Card): number => {
  const [n, of] = (c.el.dataset.parts ?? '0/0').split('/').map(Number);
  return of === 0 ? 0 : n / of;
};
const RANK: Record<Level, number> = { none: 0, described: 1, tested: 2, verified: 3, made: 4 };

function order(): void {
  const list = [...cards];
  const byName = (a: Card, b: Card) => nameOf(a).localeCompare(nameOf(b));
  if (state.sort === 'kind') {
    // The page's own order, with each kind's heading before its cards.
    const nodes: HTMLElement[] = [];
    for (const c of list.sort((a, b) => a.index - b.index)) {
      const h = heads.find((x) => x.dataset.kind === c.kind);
      if (h && !nodes.includes(h)) nodes.push(h);
      nodes.push(c.el);
    }
    atlas.append(...nodes);
    return;
  }
  if (state.sort === 'name') list.sort(byName);
  if (state.sort === 'old') list.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || byName(a, b));
  if (state.sort === 'new') list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || byName(a, b));
  if (state.sort === 'near') list.sort((a, b) => RANK[a.level] - RANK[b.level] || nearness(b) - nearness(a) || b.games.length - a.games.length || byName(a, b));
  atlas.append(...list.map((c) => c.el), ...heads);
}

function update(): void {
  showControls();
  order();
  apply();
  writeAddress();
}

search.addEventListener('input', () => { state.q = search.value; apply(); writeAddress(); });
era.addEventListener('change', () => { state.era = era.value; update(); });
show.addEventListener('change', () => { state.show = show.value; update(); });
sort.addEventListener('change', () => { state.sort = sort.value; update(); });
for (const b of levelButtons) {
  b.addEventListener('click', () => {
    const l = b.dataset.level as Level;
    // A first press on one level, with every level shown, shows that level alone.
    if (state.levels.size === LEVELS.length) state.levels = new Set([l]);
    else if (state.levels.has(l)) state.levels.delete(l);
    else state.levels.add(l);
    if (state.levels.size === 0) state.levels = new Set(LEVELS);
    update();
  });
}
for (const b of kindButtons) {
  b.addEventListener('click', () => {
    const k = b.dataset.kind!;
    if (state.kinds.has(k)) state.kinds.delete(k);
    else state.kinds.add(k);
    update();
  });
}
document.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
  if (e.key === '/' && !typing) { e.preventDefault(); search.focus(); }
  if (e.key === 'Escape') closeDetail();
});

// ----- the overview: every tile as one square ------------------------------------------------------------------------

const mosaic = $<HTMLCanvasElement>('mosaic-canvas');
// A square and the gap after it, in CSS pixels: smaller on a narrow screen, so that the overview stays short.
const narrow = window.matchMedia('(max-width: 560px)');
let SQUARE = 9;
let GAP = 2;
let squares: { tile: HTMLButtonElement; level: Level; shown: boolean; name: string }[] = [];

function drawMosaic(): void {
  const css = getComputedStyle(document.documentElement);
  const colour = (l: Level) => css.getPropertyValue(`--${LEVEL_CLASS[l]}`).trim() || '#888';
  squares = [];
  for (const node of atlas.children) {
    const c = cards.find((x) => x.el === node);
    if (!c) continue;
    if (c.kind !== 'made') squares.push({ tile: c.head as HTMLButtonElement, level: c.level, shown: !c.el.hidden && !c.head.classList.contains('dim'), name: nameOf(c) });
    for (const g of c.games) squares.push({ tile: g.el, level: g.level, shown: !c.el.hidden && !g.li.hidden, name: `${g.el.textContent} (${nameOf(c)})` });
  }
  [SQUARE, GAP] = narrow.matches ? [6, 1] : [9, 2];
  const box = getComputedStyle(mosaic.parentElement!);
  const width = mosaic.parentElement!.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
  const across = Math.max(1, Math.floor((width + GAP) / (SQUARE + GAP)));
  const down = Math.ceil(squares.length / across);
  const dpr = window.devicePixelRatio || 1;
  mosaic.width = Math.round(width * dpr);
  mosaic.height = Math.round((down * (SQUARE + GAP) - GAP) * dpr);
  mosaic.style.width = `${width}px`;
  mosaic.style.height = `${down * (SQUARE + GAP) - GAP}px`;
  const g = mosaic.getContext('2d')!;
  g.scale(dpr, dpr);
  const faint = css.getPropertyValue('--line').trim();
  squares.forEach((s, i) => {
    const x = (i % across) * (SQUARE + GAP);
    const y = Math.floor(i / across) * (SQUARE + GAP);
    g.globalAlpha = s.shown ? 1 : 0.18;
    if (s.level === 'none') {
      g.fillStyle = faint;
      g.fillRect(x, y, SQUARE, SQUARE);
      g.strokeStyle = colour('none');
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, SQUARE - 1, SQUARE - 1);
    } else {
      g.fillStyle = colour(s.level);
      g.fillRect(x, y, SQUARE, SQUARE);
    }
  });
  g.globalAlpha = 1;
}

function squareAt(e: MouseEvent): number {
  const r = mosaic.getBoundingClientRect();
  const across = Math.max(1, Math.floor((r.width + GAP) / (SQUARE + GAP)));
  const col = Math.floor((e.clientX - r.left) / (SQUARE + GAP));
  const row = Math.floor((e.clientY - r.top) / (SQUARE + GAP));
  const i = row * across + col;
  return col >= 0 && col < across && i >= 0 && i < squares.length ? i : -1;
}
mosaic.addEventListener('mousemove', (e) => {
  const i = squareAt(e);
  mosaic.title = i < 0 ? '' : `${squares[i].name}: ${LEVEL_WORDS[squares[i].level][squares[i].tile.classList.contains('g') ? 'game' : 'machine']}`;
  mosaic.style.cursor = i < 0 ? 'default' : 'pointer';
});
mosaic.addEventListener('click', (e) => {
  const i = squareAt(e);
  if (i < 0) return;
  const tile = squares[i].tile;
  const card = cards.find((c) => c.el.contains(tile));
  if (card?.el.hidden || tile.parentElement?.hidden) {
    // A square the filters hide: clear the filters, so that its tile can be shown.
    state.q = '';
    state.levels = new Set(LEVELS);
    state.kinds.clear();
    state.era = '';
    state.show = 'all';
    update();
  }
  if (card && tile.parentElement?.classList.contains('folded')) { openCards.add(card); apply(); }
  tile.scrollIntoView({ block: 'center', behavior: 'smooth' });
  tile.focus({ preventScroll: true });
  openDetail(tile);
});
let resizing = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(resizing); resizing = requestAnimationFrame(drawMosaic); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawMosaic);

// ----- the panel of a tile ---------------------------------------------------------------------------------------------

const link = (href: string, text: string, primary = false) => make('a', { href, className: `button small${primary ? ' primary' : ''}` }, text);
let opened: HTMLButtonElement | null = null;

function closeDetail(): void {
  detail.hidden = true;
  opened?.classList.remove('chosen');
  opened = null;
}

function openDetail(tile: HTMLButtonElement): void {
  opened?.classList.remove('chosen');
  opened = tile;
  tile.classList.add('chosen');
  const card = cards.find((c) => c.el.contains(tile))!;
  const isGame = tile.classList.contains('g');
  const level = levelOf(tile);
  const machine = nameOf(card);
  const dir = card.el.dataset.dir;
  const title = isGame ? tile.textContent ?? '' : machine;
  const kind = KIND_WORDS[card.kind as Kind]?.[0];
  const meta = isGame
    ? (card.kind === 'made' ? 'A game made in UGM' : `A game for the ${machine}`)
    : [card.el.dataset.maker, card.el.dataset.year, kind].filter(Boolean).join(' · ');
  const actions: HTMLElement[] = [];
  const notes: (Node | string)[] = [];
  const play = (machineDir: string, report?: string) => `/play/?${new URLSearchParams({ machine: machineDir, ...(report ? { report } : {}) }).toString()}`;
  const evidence = tile.dataset.at ?? (isGame ? undefined : card.el.dataset.at);
  if (isGame && card.kind === 'made') {
    actions.push(link(play(tile.dataset.dir!), 'Play', true));
  } else if (isGame && level === 'none') {
    notes.push(`It waits for a description of the ${machine}. Once the machine is described, anyone with their own copy can run it.`);
    actions.push(link(issueLink('take-on', TITLES.takeOn(machine), { what: machine }), `Help describe the ${machine}`, true));
    actions.push(link(`/contribute/?${new URLSearchParams({ machine }).toString()}#machine`, `Own a ${machine}? Tell us about it`));
  } else if (isGame) {
    notes.push('If you own a copy, run it in Play and tell everyone how it went. Your files stay with you: a report names them by their fingerprints.');
    const gameDir = tile.dataset.dir;
    if (dir) actions.push(link(play(gameDir ?? dir, gameDir ? undefined : title), 'Open it in Play', true));
    actions.push(link(issueLink('game-report', TITLES.gameReport(title, machine), { game: title, machine }), 'Report how it ran'));
    if (level === 'described') actions.push(link(issueLink('take-on', TITLES.takeOn(`a check of ${title} on the ${machine}`), { what: `${title} on the ${machine}` }), 'Write a check for it'));
  } else if (level === 'none') {
    const parts = (card.el.dataset.partids ?? '').split(' ').filter(Boolean).map((id) => byId.get(id)).filter((c): c is Card => c !== undefined);
    if (parts.length > 0) {
      notes.push(make('span', {}, 'Its parts: '), make('span', { className: 'detail-parts' }, ...parts.map((p) => make('a', { href: `#grid-${p.el.dataset.id}`, className: `part-chip ${LEVEL_CLASS[p.level]}` }, nameOf(p)))));
    }
    notes.push(make('span', { className: 'detail-line' }, `Describing it means writing its description in UGM’s language${parts.length ? ', using the descriptions of its parts that exist' : ''}, with claims that compare it with evidence. Anyone who owns one can help by telling what is on its board and what it does.`));
    actions.push(link(issueLink('take-on', TITLES.takeOn(machine), { what: machine }), 'Take on describing it', true));
    actions.push(link(`/contribute/?${new URLSearchParams({ machine }).toString()}#machine`, 'Own one? Tell us about it'));
  } else {
    if (dir) actions.push(link(play(dir), card.el.dataset.inspect !== undefined ? 'Open in Play' : 'Play', true));
    if (card.el.hasAttribute('data-drawn') && dir) actions.push(link(`/machines/${dir}/`, 'How it is built'));
    if (level === 'described') notes.push('Its description runs, and no claim compares it with evidence yet. A claim needs evidence that anyone can rerun: a test suite, a recording of the original, or the original’s own code.');
    actions.push(link(issueLink('take-on', TITLES.takeOn(`a claim about the ${machine}`), { what: machine }), level === 'described' ? 'Add its first claim' : 'Add a claim'));
    actions.push(link(`/contribute/?${new URLSearchParams({ machine }).toString()}#machine`, 'Own one? Tell us about it'));
  }
  if (evidence) actions.push(link(`#${evidence}`, isGame && level !== 'made' ? 'See its claims' : 'See the evidence'));
  if (level !== 'made') actions.push(link(issueSearch(title), 'Find issues about it'));
  const words = LEVEL_WORDS[level];
  const close = make('button', { className: 'detail-close', ariaLabel: 'Close' }, '×');
  close.addEventListener('click', closeDetail);
  detail.replaceChildren(close,
    make('p', { className: 'detail-level' }, make('span', { className: `swatch ${LEVEL_CLASS[level]}` }), isGame ? words.game : words.machine),
    make('h2', { id: 'detail-name' }, title),
    make('p', { className: 'detail-meta' }, meta),
    make('p', { className: 'detail-means' }, words.means),
    ...(notes.length ? [make('p', { className: 'detail-note' }, ...notes)] : []),
    make('p', { className: 'detail-actions' }, ...actions));
  detail.hidden = false;
}

atlas.addEventListener('click', (e) => {
  const tile = (e.target as Element).closest<HTMLButtonElement>('button.g, button.mt');
  if (tile) openDetail(tile);
});

// ----- the way back to the filters ------------------------------------------------------------------------------------

// Where the filters do not stay in view as the grid scrolls (on a narrow screen they scroll away with it), a button
// takes the person back to them while the grid is in view and no tile's panel is open.
const tools = $('atlas-tools');
const jump = make('button', { className: 'atlas-jump', type: 'button', hidden: true }, 'Search and filters');
document.body.append(jump);
let toolsSeen = true;
let gridSeen = false;
const placeJump = () => { jump.hidden = toolsSeen || !gridSeen || !detail.hidden; };
new IntersectionObserver(([e]) => { toolsSeen = e.isIntersecting; placeJump(); }).observe(tools);
new IntersectionObserver(([e]) => { gridSeen = e.isIntersecting; placeJump(); }).observe(atlas);
new MutationObserver(placeJump).observe(detail, { attributes: true, attributeFilter: ['hidden'] });
// It does not focus the search, which would open a phone's keyboard over the filters.
jump.addEventListener('click', () => tools.scrollIntoView({ block: 'start' }));

// ----- start --------------------------------------------------------------------------------------------------------

readAddress();
$('atlas-tools').hidden = false;
$('mosaic').hidden = false;
update();
if (location.hash.startsWith('#grid-')) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
