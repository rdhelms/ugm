// The script of the progress page's grid (web/site/pages.ts): searching, filtering and sorting its tiles, a map of the
// whole grid at the top, and a panel that says what is known about a chosen tile, what it needs and how to help. The page is whole without it. It reads
// only the page, and the filters live in the page's address so that a view can be shared.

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
    c.el.hidden = !keepMachine && kept === 0;
    c.head.classList.toggle('dim', !keepMachine);
    if (keepMachine) machines++;
    games += kept;
  }
  for (const h of heads) h.hidden = state.sort !== 'kind' || !cards.some((c) => c.kind === h.dataset.kind && !c.el.hidden);
  $('atlas-count').textContent = `${machines} ${machines === 1 ? 'machine' : 'machines'} and ${games} ${games === 1 ? 'game' : 'games'}`;
  drawMap();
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

// ----- what the panel of a machine shows ------------------------------------------------------------------------------

// A machine's parts, each a chip coloured by its own level that leads to its tile.
for (const c of cards) {
  const line = c.el.querySelector<HTMLElement>('.mc-parts');
  const parts = (c.el.dataset.partids ?? '').split(' ').map((id) => byId.get(id)).filter((p): p is Card => p !== undefined);
  if (!line || parts.length === 0) continue;
  line.replaceChildren(make('span', { className: 'mc-parts-label' }, 'Parts'),
    ...parts.map((p) => make('a', { href: `#grid-${p.el.dataset.id}`, className: `part-chip ${LEVEL_CLASS[p.level]}`, title: `${nameOf(p)}: ${LEVEL_WORDS[p.level].machine}` }, nameOf(p))));
}

// Shows a tile that the filters hide, then opens its panel.
function reveal(tile: HTMLButtonElement): void {
  const card = cards.find((c) => c.el.contains(tile));
  if (card?.el.hidden || tile.parentElement?.hidden) {
    state.q = '';
    state.levels = new Set(LEVELS);
    state.kinds.clear();
    state.era = '';
    state.show = 'all';
    update();
  }
  tile.scrollIntoView({ block: 'start', behavior: 'smooth' });
  tile.focus({ preventScroll: true });
  openDetail(tile);
}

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
    notes.push(`Describing it means writing its description in UGM’s language${card.el.dataset.partids ? ', using the descriptions of its parts that exist' : ''}, with claims that compare it with evidence. Anyone who owns one can help by telling what is on its board and what it does.`);
    actions.push(link(issueLink('take-on', TITLES.takeOn(machine), { what: machine }), 'Take on describing it', true));
    actions.push(link(`/contribute/?${new URLSearchParams({ machine }).toString()}#machine`, 'Own one? Tell us about it'));
  } else {
    if (dir) actions.push(link(play(dir), card.el.dataset.inspect !== undefined ? 'Open in Play' : 'Play', true));
    if (card.el.hasAttribute('data-drawn') && dir) actions.push(link(`/machines/${dir}/`, 'How it is built'));
    if (level === 'described') notes.push('Its description runs, and no claim compares it with evidence yet. A claim needs evidence that anyone can rerun: a test suite, a recording of the original, or the original’s own code.');
    actions.push(link(issueLink('take-on', TITLES.takeOn(`a claim about the ${machine}`), { what: machine }), level === 'described' ? 'Add its first claim' : 'Add a claim'));
    actions.push(link(`/contribute/?${new URLSearchParams({ machine }).toString()}#machine`, 'Own one? Tell us about it'));
  }
  if (level !== 'made') actions.push(link(issueSearch(title), 'Find issues about it'));
  const words = LEVEL_WORDS[level];
  const close = make('button', { className: 'detail-close', ariaLabel: 'Close' }, '×');
  close.addEventListener('click', closeDetail);
  detail.replaceChildren(close,
    make('p', { className: 'detail-level' }, make('span', { className: `swatch ${LEVEL_CLASS[level]}` }), isGame ? words.game : words.machine),
    make('h2', { id: 'detail-name' }, title),
    make('p', { className: 'detail-meta' }, meta),
    // A machine's claims, parts and games, as its card in the page states them.
    ...(isGame ? [] : [...card.el.querySelectorAll('.mc-facts, .mc-parts, .mc-sub')].map((p) => p.cloneNode(true))),
    make('p', { className: 'detail-means' }, words.means),
    ...(notes.length ? [make('p', { className: 'detail-note' }, ...notes)] : []),
    make('p', { className: 'detail-actions' }, ...actions),
    // The tile's claims, which the page puts after a game's tile and in a machine's card.
    ...[isGame ? tile.nextElementSibling : card.el.querySelector(':scope > .claims')].filter((c) => c?.classList.contains('claims')).map((c) => c!.cloneNode(true)));
  detail.hidden = false;
}

atlas.addEventListener('click', (e) => {
  const tile = (e.target as Element).closest<HTMLButtonElement>('button.g, button.mt');
  if (tile) openDetail(tile);
});
// A chip of a part, in a tile or in a panel, leads to the part's tile, shown even when the filters hide it.
document.addEventListener('click', (e) => {
  const chip = (e.target as Element).closest<HTMLAnchorElement>('a.part-chip');
  const part = chip && byId.get(chip.hash.replace(/^#grid-/, ''));
  if (!part) return;
  e.preventDefault();
  reveal(part.head as HTMLButtonElement);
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

// ----- the map of the whole grid ------------------------------------------------------------------------------------

// Every tile of the grid as one small square, in the grid's order and coloured by its level; a tile that the filters
// hide is faint. Pointing at a square names its tile, and selecting it shows the tile and opens its panel. On the first
// drawing the squares fill in one after another, unless the person asks for reduced motion.
const mapBox = $('minimap');
const canvas = make('canvas', { className: 'minimap-canvas' });
canvas.setAttribute('role', 'img');
mapBox.append(canvas);
// A square's side and the distance from one square to the next, in CSS pixels: smaller on a narrow screen, so that the
// map stays short there.
let CELL = 5;
let PITCH = CELL + 1;
let mapTiles: HTMLButtonElement[] = [];
let mapColumns = 1;
let filling = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;

const shown = (tile: HTMLButtonElement): boolean => {
  const card = cards.find((c) => c.el.contains(tile));
  return !card?.el.hidden && !tile.parentElement?.hidden && !tile.classList.contains('dim');
};
const tileName = (tile: HTMLButtonElement) => (tile.classList.contains('g') ? tile.textContent : tile.querySelector('.mt-name')?.textContent) ?? '';

function drawMap(): void {
  mapTiles = [...atlas.querySelectorAll<HTMLButtonElement>('button.mt, button.g')];
  const width = mapBox.clientWidth;
  if (width === 0) return;
  CELL = width < 480 ? 3 : 5;
  PITCH = CELL + 1;
  mapColumns = Math.max(1, Math.floor((width + 1) / PITCH));
  const rows = Math.ceil(mapTiles.length / mapColumns);
  const ratio = devicePixelRatio || 1;
  canvas.style.width = `${mapColumns * PITCH - 1}px`;
  canvas.style.height = `${rows * PITCH - 1}px`;
  canvas.width = Math.round((mapColumns * PITCH - 1) * ratio);
  canvas.height = Math.round((rows * PITCH - 1) * ratio);
  const g = canvas.getContext('2d')!;
  g.scale(ratio, ratio);
  const css = getComputedStyle(document.documentElement);
  const colour = new Map(LEVELS.map((l) => [l, css.getPropertyValue(`--${LEVEL_CLASS[l]}`).trim()]));
  const until = Math.floor(filling * mapTiles.length);
  mapTiles.forEach((tile, i) => {
    const level = i < until ? levelOf(tile) : 'none';
    g.globalAlpha = (level === 'none' ? 0.6 : 1) * (shown(tile) ? 1 : 0.18);
    g.fillStyle = colour.get(level)!;
    g.fillRect((i % mapColumns) * PITCH, Math.floor(i / mapColumns) * PITCH, CELL, CELL);
  });
  const filled = mapTiles.filter((t) => levelOf(t) !== 'none').length;
  canvas.setAttribute('aria-label', `A map of the grid: ${filled} of ${mapTiles.length} tiles filled in`);
}

if (filling < 1) {
  const start = performance.now();
  const step = (now: number) => {
    filling = Math.min(1, (now - start) / 1200);
    drawMap();
    if (filling < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
new ResizeObserver(() => drawMap()).observe(mapBox);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => drawMap());

const tileAt = (e: MouseEvent): HTMLButtonElement | undefined => {
  const r = canvas.getBoundingClientRect();
  const col = Math.floor((e.clientX - r.left) / PITCH);
  const row = Math.floor((e.clientY - r.top) / PITCH);
  return col >= 0 && col < mapColumns ? mapTiles[row * mapColumns + col] : undefined;
};
canvas.addEventListener('mousemove', (e) => {
  const tile = tileAt(e);
  canvas.title = tile ? `${tileName(tile)}: ${tile.classList.contains('g') ? LEVEL_WORDS[levelOf(tile)].game : LEVEL_WORDS[levelOf(tile)].machine}` : '';
  canvas.style.cursor = tile ? 'pointer' : 'default';
});
canvas.addEventListener('click', (e) => {
  const tile = tileAt(e);
  if (tile) reveal(tile);
});

// ----- start --------------------------------------------------------------------------------------------------------

readAddress();
$('atlas-tools').hidden = false;
update();
// An address that names a directory's tile (#grid-<directory>, as other pages and the feed link to them) shows that
// tile and opens its panel: a machine's own tile, or else the game tile of that directory. A card is no box of its own,
// so it is its machine's tile that is shown.
const dirNamed = location.hash.startsWith('#grid-') ? decodeURIComponent(location.hash.slice('#grid-'.length)) : '';
const named = dirNamed ? byId.get(dirNamed)?.head ?? cards.flatMap((c) => c.games).find((g) => g.el.dataset.dir === dirNamed)?.el : undefined;
if (named) reveal(named as HTMLButtonElement);
