// The page: the library of the descriptions in the repository, and the player, which opens a description, shows
// what the worker running it sends, and turns the person's actions into messages to that worker. Everything it
// shows and offers follows from the build's listing of machines/, `Session.info` and the declared state, so it
// works the same way for every description.

import * as store from './store.ts';
import { el, inView, make } from './dom.ts';
import { Numbers } from './numbers.ts';
import { firstData, joinDiscs, type Named } from './cue.ts';
import { Telling } from './telling.ts';
import { Words } from './words.ts';
import { Paint } from './paint.ts';
import { Tune } from './tune.ts';
import { isLarge, keepable, partOfFile, readBytes, sameBytes, startOf, whole, type FileBytes } from './files.ts';
import { isoFiles } from './iso9660.ts';
import { addDisks, Disks, disksAt, type Disk, type DiskFile, type DiskPlace } from './disks.ts';
import { Controls, defaultBindings, describeKey, DIRECTIONS, keptBindings, keyName, labelled, type Binding, type Pad, type Press } from './controls.ts';
import type { FromRunner, RewindStatus, SaveState, StateView, TierChoice, ToRunner } from './protocol.ts';
import { lensView, type Meanings, type Related } from './lensview.ts';
import { download, inflated, isArchive, unarchived, ungzipped, unzip, zip, zipNames } from './zip.ts';
import { EXTENSION, holdsSaves, pack, readSaves, unpack, writeSaves, type Content as SavedContent, type Packed } from './saves.ts';
import { hashOf, holdsChanges, NAME_LENGTH, sameChanges, sentIn, type Changed, type GamePlayed, type Sent } from './changed.ts';
import { hashOfPlay, holdsPlay, PLAY_FILE, playIn, playToBytes, type KeptGiven, type Play, type PlayGiven } from './plays.ts';
import { gameIn, hashOfGame, holdsGame } from './given.ts';
import { LONGEST, MOST } from './links.ts';
import type { HostInfo, Recording, Source } from '../src/index.ts';
import { claimsUrl, comparedInFull, comparedShort, labelsFor, pictureOf, playAddress, playedOf, readyToPlay, type About, type Described, type ListedGame, type ListedStart, type Listing, type Pictures, type Ready, type SentSetups, type Shelf } from './listing.ts';
import { choicesAmong, playedWords } from './genres.ts';
import type { Pos } from '../src/syntax.ts';
import { decode, encodePart, fix, picksFrom, placedBy, targetKey, type Lens, type Lenses, type Path, type Value } from '../src/lens.ts';
import { fingerprint, lensEdits, MOD_FORMAT, parseMod, type Contents, type Edit, type Mod } from '../src/mod.ts';
import { pixelAt, shownSize } from './picture.ts';
import { Sight, type Colours, type Seeing } from './sight.ts';
import { Steps } from './steps.ts';
import { blankBytes, chooseRoot, compressedOnSite, lighterChoice, placed, rootValues, rootWith, setupOfRoot, diskSummary, folderFiles, isFile, LICENCES, filesForGame, makeStorages, sitePath, takesFolder, zipFolder, type FolderFile, type Offered, type Pinned, type Setup, type Setups } from './setup.ts';
import { cabinetPads, contentOf, nearestSet } from './sets.ts';
import { anyWays, asksOf, asOneGame, byName, checkedBy, commandsOf, filesOf, gameName, gameOfDisks, gameStorages, ownEntries, sortFiles, waysToPlay, type Asked, type Machine, type OpenedFile, type Way } from './ways.ts';
import { sha256 } from '../src/sha256.ts';
import { allFiles, bpbOf, sameFilesOn, volumeStart } from './fat.ts';
import { changesFrom, withChanges } from '../src/content.ts';
import { parseRoot } from '../src/elaborate.ts';
import { issueLink, MAX_LINK, TITLES } from './issues.ts';
import { printLines, printOf, printsOf, type Print } from './prints.ts';
import { runBasis } from '../src/evidence.ts';
import { cardList, comeBack, keepPlace, leadBack, machinesShelf, readyShelf, shelf, showShelves } from './library.ts';
import { Touch } from './touch.ts';
import { forgetOpened, keepOpened, offlineLibrary, showOffline } from './offline.ts';
import { loadedHere } from './loaded.ts';
import { choose, chosenWithKeys, connected, gamepadName, Gamepads, padName, seatsOf, type Assigned, type Chosen, type Seat } from './gamepads.ts';
import { controlsOf, layoutOf, padLayout, type Control, type NamedLayout } from './layout.ts';
import { mismatch, newCode, Room, TURNS_PER_SECOND, type Manifest, type PeerMessage, type StartPlan } from './together.ts';

// A machine's own original content for the storages of its root, as the build lists it (web/build.ts).
type Content = { root: string; storages: Record<string, { file: string; base64: string }> } | null;
// A game of the person's own that they opened in this browser: the machine that plays it (its directory), the setup and
// the root that it was last played with, the SHA-256 of each of its files, and when it was last opened.
// served: when it is a game that UGM serves, its id among the machine's games (setup.ts, `games`). changed: when it is a
// version of the game with changes, those. play: when it is how someone played the game, that: it is watched, and saves
// nothing. apart: when it is a game that the person took over from a play, or that they started without the saves that they
// had, which of these. A version, which has any of these three, has an id of its own, and so saves of its own. setup: "" for
// a version of a description that has no setups.
type Game = { id: string; name: string; machine: string; setup: string; root: string; files: string[]; opened: number; served?: string; changed?: Changed; play?: Play; apart?: 'taken' | 'afresh' };
// The version of a game that is to be started. as: how the machine is set up for it, where that is known.
type Version = Pick<Game, 'id' | 'changed' | 'play' | 'apart'> & { as?: Pick<PlayGiven, 'setup' | 'root' | 'command'> };
const isVersion = (g: Pick<Game, 'changed' | 'play' | 'apart'>): boolean => g.changed !== undefined || g.play !== undefined || g.apart !== undefined;
// lensFiles: the lenses.json files that came with the sources. lenses: those of the root's machine, or none.
// game: the person's game that is played, or null.
type Opened = { game: Game | null; sources: Source[]; lensFiles: Source[]; root: string; info: HostInfo; design: string; label: string; content: Content; lenses: Lenses };
// A description the person is making or changing, kept in this browser: its files (.ugm sources and lenses.json
// files), the root to open, and the original content it came with. given: whether it came by a link (given.ts).
type Work = { id: string; name: string; files: Source[]; root: string | null; content: Content; updated: number; given?: true };
type KeptMod = { name: string; saved: number; mod: Mod };
type Kept = { saved: number; state: SaveState; picture?: Picture };

const worker = new Worker(new URL('./runner.js', import.meta.url), { type: 'module' });
const post = (m: ToRunner, transfer: Transferable[] = []): void => worker.postMessage(m, transfer);

// Storage keys. Media and save content belong to a root component's name, so that they outlast edits to its
// description; save states belong to the exact description, because only it has their layout. Each game of the person's
// own has a place for all of these to itself, so that no game's save is another's.
type Place = { game: Game | null };
const placeOf = (id: string): string => `game/${id}/`;
const within = (p: Place, key: string): string => (p.game ? placeOf(p.game.id) + key : key);
const keyOf = {
  media: (o: Place & { root: string }, name: string) => within(o, `media/${o.root}/${name}`),
  save: (o: Place & { root: string }, name: string) => within(o, `save/${o.root}/${name}`),
  // The disks of a game that are in no drive when it starts (disks.ts), whatever values the root gives its parameters.
  disks: (o: Place & { root: string }) => within(o, `disk/${parseRoot(o.root).name}/`),
  bindings: (root: string) => `bindings/${root}`,
  // The gamepad controls that the person chose (gamepads.ts, Chosen).
  gamepad: (root: string) => `gamepad/${root}`,
  // The controls on a touch screen that the person chose for a game (touch.ts).
  touch: (o: Place & { root: string }) => within(o, `touch/${parseRoot(o.root).name}`),
  // What a press of each control does in a game, where the person chose it (controls.ts, Press).
  presses: (o: Place & { root: string }) => within(o, `presses/${parseRoot(o.root).name}`),
  // Whether the page shows the words of a game's picture as text (telling.ts), where the person chose it.
  telling: (o: Place & { root: string }) => within(o, `telling/${parseRoot(o.root).name}`),
  states: (o: Place, design: string) => within(o, `state/${design}/`),
  // What a medium held before it was made anew, by its SHA-256, for the save states that were made with it.
  before: (o: Place, sha: string) => within(o, `before/${sha}`),
  work: (id: string) => `work/${id}`,
  workPicture: (id: string) => `work-picture/${id}`,
  mods: (machine: string) => `mod/${machine}/`,
  // A file of a setups.json, by its SHA-256, as the person supplied it; the folder and command of a setup, by its root's
  // component (whatever values the root gives its parameters).
  setupFile: (sha: string) => `setup-file/${sha}`,
  setupGame: (o: Place & { root: string }, setup: string) => within(o, `setup-game/${parseRoot(o.root).name}/${setup}`),
  // The setup the person last chose of a description's setups, by the description's directory.
  setupChosen: (machine: string) => `setup-chosen/${machine}`,
  // The file last given for a machine's storage that takes the same file for every game (setup.ts, sameForEveryGame).
  sameFile: (machine: string, storage: string) => `setup-same/${machine}/${storage}`,
  // The person's games; and of a game, the state it was left in, and its picture then.
  game: (id: string) => `games/${id}`,
  left: (game: Game) => `${placeOf(game.id)}left`,
  // The saves of the game from a file (saves.ts) that are still to be taken in (Waiting).
  waiting: (id: string) => `${placeOf(id)}waiting`,
  picture: (id: string) => `${placeOf(id)}picture`,
};
type Given = { file: string; sha256: string };
// gives: the file the person gave for each of the setup's storages with `given`, kept under keyOf.setupFile(sha256). disks:
// the game's other disks, when the file given is its first.
// name: the game's, when its set or its maker gives one. served: the id of the machine's served game whose files these are.
type SetupGame = { name?: string; served?: string; folder: string; files: FolderFile[]; command: string; gives?: Record<string, Given>; disks?: DiskFile[] };
// The content of a setup's storages, still to be made: it is, once the machine is open and says how large each is.
// last: the root that the game was last started with, whose disks it goes on with; null: none, or the person starts it with
// its files as they were.
type Fill = { all: Setups; setup: Setup; chosen: SetupGame; fresh: boolean; last: string | null };

// The setups of the description opened from the repository's library, when its directory has a setups.json.
let setups: Setups | null = null;
// The name of the setup the person last chose of those setups (keyOf.setupChosen), or null when they have chosen none.
let setupChosen: string | null = null;

let opened: Opened | null = null;
let opening: { sources: Source[]; lensFiles: Source[]; label: string; content: Content; roots: string[] | null; game: Game | null; fill: Fill | null; resume: boolean } | null = null;
let setupError: string | null = null; // why the open machine's setup could not be made
let wantRunning = true;
let filled = false; // whether the open machine has been given all that it starts with, so that it can run
let controls: Controls | null = null;
const screens = new Map<string, CanvasRenderingContext2D>();
let speakers = new Map<string, { context: AudioContext; gain: GainNode }>();
let previous = new Map<string, bigint>(); // values in the last state view, to mark what changed

// ----- opening a description -----------------------------------------------------------------------------------

let opens = 0; // how many times the page has opened one

// `roots`: the components that can be the root, lowest level first, when the listing knows them; the first opens
// unless `root` names another, and the person can choose among them. Otherwise the runner finds them, and asks.
// With `carry`, the description starts from the running machine's state where the two have the same state (an edit
// applied to the running game); otherwise from its first tick. `more`: the game of the person's that it plays; the setup
// to fill its storages from before it starts; and whether the game goes on from the state it was left in.
function open(sources: Source[], label: string, root: string | null = null, content: Content = null, roots: string[] | null = null, lensFiles: Source[] = [], carry = false, more: { game?: Game | null; fill?: Fill; resume?: boolean } = {}): void {
  // Opening anything, or starting again, ends a game played together for this browser.
  if (room && together.plan) room.leave();
  delete document.body.dataset.ready; // set again once the description is open, its input is mapped, and its machine is where it starts or goes on from
  opens++;
  filled = false;
  show('player');
  const game = more.game ?? null;
  el('name').textContent = game?.name ?? label;
  const about = servedGame(game)?.about;
  el('about-game').hidden = about === undefined;
  el('about-game').textContent = about ?? '';
  document.title = `${game?.name ?? label}${game?.changed ? `, ${game.changed.name}` : ''} · Play · UGM`;
  showWatch(null);
  if (document.body.classList.contains('waiting')) {
    el('needs').replaceChildren(make('span', { className: 'starting', role: 'status' }, 'Starting…')); // until renderNeeds
    el('needs').hidden = false;
  }
  opening = { sources, lensFiles, label, content, roots, game, fill: more.fill ?? null, resume: more.resume ?? false };
  const chosen = root ?? roots?.[0] ?? null;
  showRoots(roots ?? [], chosen);
  showTested(sources, game);
  post({ t: 'open', sources, root: chosen, roots, tier: el<HTMLSelectElement>('tier').value as TierChoice, lenses: lensFiles.map((f) => f.text),
    labels: labelsFor(sources, [...abouts.values()]), carry, rules: (chosen !== null && appliedTo(chosen)?.rules) || null });
}

// Opens the opened description again from its first tick, with the mod that `applied` names.
function restart(): void {
  if (opened) open(opened.sources, opened.label, opened.root, opened.content, null, opened.lensFiles, false, { game: opened.game });
}

function showRoots(roots: string[], chosen: string | null): void {
  const sel = el<HTMLSelectElement>('root');
  sel.replaceChildren(...roots.map((r) => make('option', { value: r, textContent: r })));
  if (chosen !== null) sel.value = chosen;
  el('root-choice').hidden = roots.length < 2;
}

// The views of the player (index.html, #views): playing, changing, and looking inside, of which one shows its panels.
type View = 'play' | 'change' | 'inside';
const viewButtons = [...el('views').querySelectorAll<HTMLButtonElement>('button')];
const viewOf = (b: HTMLElement): View => b.dataset.view as View;
function showView(view: View): void {
  for (const b of viewButtons) {
    b.setAttribute('aria-pressed', String(viewOf(b) === view));
    el(`view-${viewOf(b)}`).hidden = viewOf(b) !== view;
  }
  const { classList } = document.body;
  const was = classList.contains('beside');
  classList.toggle('beside', view !== 'play');
  if (was !== (view !== 'play')) {
    // The panels come first where the game is at the top of a narrow window, and the game when the person goes back to it.
    showPadOverPanels(false);
    if (narrow.matches && touch.keysShown) touch.showKeys(false);
    refit();
    if (was) bringGame();
    else if (narrow.matches) el('views').scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
  }
  requestView();
}
// On a touch screen, the player fills the window from its head down, past the site's navigation, or when sideways, or when a
// keyboard needs the room (whole), from its picture down. Beside or above the panels of the other views, the game is in view
// as it is, and the person's place in the panels is kept.
function bringGame(whole = false): void {
  const { classList } = document.body;
  if (!classList.contains('touch') || classList.contains('immersive') || classList.contains('beside')) return;
  el(whole || wide.matches ? 'play' : 'player').scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
}
for (const b of viewButtons) b.addEventListener('click', () => showView(viewOf(b)));
// Opens a panel, in its view.
function openPanel(id: string): HTMLDetailsElement {
  const panel = el<HTMLDetailsElement>(id);
  showView(viewButtons.map(viewOf).find((v) => el(`view-${v}`).contains(panel))!);
  panel.open = true;
  return panel;
}

// Under the name of a description from the repository: whether it is made in UGM or what it was compared with, or for a
// game, the machine that plays it; with a link to the machine's claims page, which says whether each claim is checked at
// the site's commit. What its claims state in full is where the person looks inside. A description the person made or
// opened from a file has no line, but for one that is kept in this browser (Work).
function showTested(sources: Source[], game: Game | null): void {
  const m = [...descriptions.values()].find((x) => x.sources === sources);
  const line = el('tested');
  const full = el('accuracy');
  line.hidden = m === undefined && !work;
  full.hidden = m === undefined || m.original;
  if (work) {
    const share = make('button', { className: 'link', textContent: 'Name it or share it' });
    share.onclick = () => openPanel('work-panel').scrollIntoView({ block: 'nearest' });
    line.replaceChildren(...(work.given ? ['Someone made this game in UGM and gave you a link to it.'] : ['Yours, kept in this browser as you change it. ', share]));
  }
  if (!m) return work ? undefined : line.replaceChildren();
  const results = (words: string) => (m.claims.length > 0 ? [' ', make('a', { href: claimsUrl(m.name) }, words)] : []);
  if (game && game.setup !== '') line.replaceChildren(`On the ${m.about.name.replace(/^The /, '')}.`, ...results('The machine’s test results'));
  else line.replaceChildren(m.original ? 'Made in UGM.' : `${comparedShort(m.claims)}.`, ...results('Test results'));
  full.replaceChildren(comparedInFull(m.claims), ...results('Test results'));
}

async function onOpened(info: HostInfo, root: string, design: string, tier: string, found: Lenses | null, lensError: string | null, turn: string | null, carried: number | null, loaded: string[]): Promise<void> {
  const lenses = found ?? { machine: parseRoot(root).name, root: parseRoot(root).name, content: {}, lenses: [] };
  const { game, fill, resume } = opening!;
  const of = opens;
  disks.open();
  const o: Opened = { game, sources: opening!.sources, lensFiles: opening!.lensFiles, root, info, design, label: opening!.label, content: opening!.content, lenses };
  opened = o;
  slowFor = 0;
  el('slow').hidden = true;
  showError(null);
  if (work && work.root !== root) {
    work.root = root;
    saveWork();
  }
  if (work) showCheck({ error: lensError, at: null, ok: carried === null ? `Running from the start · root ${root} · ${tier}` : `Applied to the running game · root ${root} · ${tier}` });
  el('lens-panel').hidden = lenses.lenses.length === 0 && lensError === null;
  el('lens-error').hidden = lensError === null;
  el('lens-error').textContent = lensError ?? '';
  // Rules run after each picture. In a game that the person is making, its own source is where its rules are.
  words.open();
  paint.open();
  tune.open();
  numbers.open(parseRoot(root).name, turn, work === null && turn !== null);
  el('name').textContent = game?.name ?? o.label;
  renderVersion();
  if (game && el<HTMLInputElement>('report-game').value === '') el<HTMLInputElement>('report-game').value = game.name;
  void renderDerived(o.sources);
  el('run-with').textContent = `root ${root} · ${tier}`;
  el('run-with').dataset.tier = tier;
  el('info').textContent = JSON.stringify(info, (_, v) => (typeof v === 'bigint' ? Number(v) : v), 2);
  buildScreens(info);
  el('sight-panel').hidden = el('telling-toggle').hidden = info.video.length === 0;
  telling.show(info.video.length > 0 && (await store.get<boolean>(keyOf.telling(o)) ?? toldInWords(o)));
  // What a description without a video output does is seen in its state.
  if (info.video.length === 0) openPanel('state-panel');
  buildPointers(info);
  buildSpeakers(info);
  await bindControls(info, root);
  bringGame();
  setupError = fill && await fillStorages(o, fill);
  if (setupError === null) await takeIn(o);
  // Before the first tick, each storage gets the content the person keeps for it, or else the machine's own.
  // A game the person is making always starts with its own content, which is theirs to change.
  for (const m of info.media) {
    const mine = own(o, m.name)?.bytes;
    const kept = work && mine ? undefined : await store.get<Medium>(keyOf.media(o, m.name));
    const bytes = kept?.bytes ?? mine;
    if (bytes) post({ t: 'load', name: m.name, bytes, disk: m.removable ? m.name : null, mine: kept !== undefined && (kept.wrote === true || kept.original !== undefined || !game || game.setup === '') });
  }
  for (const s of info.save) {
    const bytes = (await store.get<Uint8Array>(keyOf.save(o, s.name))) ?? own(o, s.name)?.bytes;
    if (bytes) post({ t: 'load', name: s.name, bytes, disk: null, mine: false });
  }
  // The worker reads the base content of the lenses' targets, applies the mod, and answers with 'contents'.
  post({ t: 'start', mod: appliedTo(root) });
  // A game goes on from where the person left it, when the description is still the one that it was left in.
  const left = game && resume ? await store.get<Kept>(keyOf.left(game)) : undefined;
  if (left?.state.design === design) post({ t: 'restore', state: left.state, media: await mediaOf(o, left.state) });
  if (game?.play) {
    showWatch('on');
    post({ t: 'watch', play: game.play });
  }
  await renderSetup();
  await renderContent();
  await renderStates();
  el('saves-panel').hidden = o.game === null || o.game.play !== undefined;
  el('give-panel').hidden = keepsChanges() === null || info.clock === null;
  el('play-time').hidden = info.time.length === 0;
  for (const id of ['play-said', 'play-link-row', 'play-afresh']) el(id).hidden = true;
  el('saves-own').hidden = o.game?.served !== undefined || o.game?.setup === '';
  el<HTMLSelectElement>('mem').replaceChildren();
  previous = new Map();
  post({ t: 'speed', factor: speedFactor() });
  post({ t: 'rewind-budget', bytes: rewindBudget() });
  post({ t: 'run-ahead', frames: Number(el<HTMLSelectElement>('run-ahead').value) });
  filled = opens === of;
  if (wantRunning) post({ t: 'run' });
  else requestView();
  el('together-panel').hidden = padsOf(info).length < 2 && room === null && roomAsked === null;
  if (room && together.hello) void answerHello();
  post({ t: 'ready', of });
  // What a game loaded includes all that its machine loads when it is opened by itself.
  void keepOpened([...new Set([openedAt, location.search, ...(o.game ? [playAddress(o.game.machine)] : [])])].filter((a) => a !== ''), [...loadedHere(), ...loaded]);
  void renderAlike(o); // after that, so that the pictures it loads are not kept as the game's
}

// Games beside what is open. Below the panels of a game that the library offers ready to play: the next ones there of its first
// genre, after the last of which come the first, so that a person can go from one to the next through them all. On the page of a
// machine with no game open: those that UGM serves for it and those that their owners let anyone download.
const ALIKE = 4;
async function renderAlike(o: Opened): Promise<void> {
  const list = readyToPlay(machines);
  const played = servedGame(o.game);
  const made = [...descriptions].find(([, d]) => d.sources === o.sources)?.[0];
  const machine = work || o.game ? undefined : listingOf(made ?? '');
  const at = work || o.game?.changed ? -1 : list.findIndex(({ machine, game }) => (game ? game.name === played?.name : machine.name === made));
  const genre = at < 0 ? undefined : playedOf(list[at])?.genres[0];
  const others = genre === undefined ? [] : [...list.slice(at + 1), ...list.slice(0, at)].filter((r) => playedOf(r)?.genres.includes(genre));
  const its = machine ? machine.games.length + machine.offered.length : 0;
  el('alike').hidden = (others.length === 0 && its === 0) || !navigator.onLine;
  if (el('alike').hidden) return;
  await learnPictures().catch(() => {}); // the cards then have none
  if (opened !== o) return;
  if (machine && its > 0) {
    el('alike-title').textContent = 'Free games for this machine';
    el('alike-all').textContent = '';
    el('alike-games').replaceChildren(...machine.games.map((game) => servedCard({ game, machine }, true)), ...machine.offered.map((game) => offeredCard({ game, machine }, true)));
  } else {
    const all = choicesAmong(list.map(playedOf)).find(({ choice }) => choice === genre)!;
    el('alike-title').textContent = 'More like this';
    el<HTMLAnchorElement>('alike-all').href = `?ready=${all.choice}#ready`;
    el('alike-all').textContent = `All ${all.n} ${all.words.toLowerCase()} games`;
    el('alike-games').replaceChildren(...others.slice(0, ALIKE).map(readyCard));
  }
  for (const a of el('alike').querySelectorAll<HTMLAnchorElement>('a:not([target])')) a.onclick = leaveBy;
}

// The person's keys and controls for the open description: those they keep for its root, and the description's defaults
// for every other bit.
async function bindControls(info: HostInfo, root: string): Promise<void> {
  const stored = await store.get<Binding[]>(keyOf.bindings(root));
  const defaults = labelled(defaultBindings(bitInputs(info), info.keyboard, info.pads, info.places), padsOf(info));
  // The person's own keys and controls are kept; every other bit takes the default the description gives now.
  const bindings = stored ? keptBindings(stored, defaults, defaultBindings(bitInputs(info), info.keyboard, info.pads, info.places, false)) : defaults;
  padChosen = await store.get<Chosen>(keyOf.gamepad(root)) ?? {};
  const withKeys = stored ? chosenWithKeys(stored) : {};
  if (Object.keys(withKeys).length > 0) {
    padChosen = { ...withKeys, ...padChosen };
    await store.put(keyOf.gamepad(root), padChosen);
    await store.put(keyOf.bindings(root), bindings); // which hold them no more
  }
  useControls(info, bindings, padsOf(info), (opened && await store.get<Presses>(keyOf.presses(opened))) ?? {}, await layoutsOf());
}
// The controls on the screen that the person chose for the open game, and those that UGM gives it when it serves it.
const layoutsOf = async (): Promise<{ own: NamedLayout | null; games: NamedLayout | null }> => ({
  own: (opened && await store.get<NamedLayout>(keyOf.touch(opened))) ?? null,
  games: (opened?.game?.served !== undefined && setups?.games.find((g) => g.id === opened!.game!.served)?.controls) || null,
});
// The pads of the open game: where it is a set of the machine's (sets.ts), only the controls of its cabinet, under its names. The keys are
// the same in every game of a root.
function padsOf(info: HostInfo): Pad[] {
  const game = opened?.game;
  const sets = game && setups?.sets; // `setups` is of the game's machine while a game is open
  const set = sets?.sets.find((x) => x.title === game!.name);
  return set ? cabinetPads(sets!, set, info.pads) : info.pads;
}

type Presses = Readonly<Record<string, Press>>; // by "input/bit" (controls.ts)
// pads: the machine's, of which this person holds the first. presses: what a press of a control does, where that is more than to
// hold it. named: the layout of the game's controls on the screen, or null for the machine's usual one. plays: whether this person
// plays, and does not only watch.
function useControls(info: HostInfo, bindings: Binding[], pads: Pad[], presses: Presses, named: { own: NamedLayout | null; games: NamedLayout | null } = { own: null, games: null }, plays = true): void {
  controls?.end();
  controls = new Controls(bitInputs(info), bindings, (name, value) => {
    post({ t: 'input', name, value });
    if (value !== 0n) tellWatching();
    renderHeld();
  }, info.keyboard, gamepads);
  controls.pace = () => pace;
  controls.staysOthers = renderStaying;
  controls.setPresses(presses);
  padsPlayed = plays ? pads : null;
  touch.open(info, plays ? pads[0] ?? null : null, named.games, named.own, plays); // which lays the gamepads' controls out too
  el('keyboard').hidden = info.keyboard.length === 0 && !touch.keyed;
}

// The machine's own content for a storage, when the description came from the repository with it (for the root's
// component, with any values of its parameters).
function own(o: Opened, storage: string): { file: string; bytes: Uint8Array } | null {
  const c = o.content?.root === parseRoot(o.root).name ? o.content.storages[storage] : undefined;
  return c ? { file: c.file, bytes: Uint8Array.from(atob(c.base64), (ch) => ch.charCodeAt(0)) } : null;
}

function buildScreens(info: HostInfo): void {
  screens.clear();
  videoSteps.clear();
  shown.clear();
  const box = el('screens');
  box.replaceChildren();
  for (const v of info.video) {
    const canvas = make('canvas', { width: v.width, height: v.height, role: 'img', ariaLabel: info.video.length === 1 ? 'The picture' : `The picture ${v.name}` });
    canvas.dataset.name = v.name;
    // A video whose frames each give their pixels' shape is shown square until its first frame.
    canvas.dataset.across = String(v.pixelShape?.across ?? 1);
    canvas.dataset.down = String(v.pixelShape?.down ?? 1);
    box.append(make('figure', {}, canvas));
    screens.set(v.name, canvas.getContext('2d')!);
    videoSteps.set(v.name, new Steps());
  }
  fitScreens();
}

// The frames of each video output that wait to be shown (steps.ts), which each refresh of the display takes its next from.
type Shown = Extract<FromRunner, { t: 'frame' }>;
const videoSteps = new Map<string, Steps<Shown>>();
function drawNext(): void {
  const now = performance.now();
  for (const [name, s] of videoSteps) {
    const next = s.next(now);
    if (next) draw(next);
    else if (shown.get(name)?.sight.follows) drawAgain(name);
  }
  requestAnimationFrame(drawNext);
}
requestAnimationFrame(drawNext);
function drawNewest(): void {
  for (const s of videoSteps.values()) draw(s.newest());
}

// The last frame of each video that was drawn, and how the person sees it (sight.ts).
const shown = new Map<string, { frame: Shown; sight: Sight }>();
let seeing: Seeing = { colours: 'own', calm: false };
function drawAgain(name: string, rgba?: Shown['rgba']): void {
  const last = shown.get(name);
  if (last) draw(rgba ? { ...last.frame, rgba } : last.frame);
}

function draw(f: Shown | null): void {
  const ctx = f && screens.get(f.name);
  if (!ctx) return;
  const { sight } = shown.get(f.name) ?? { sight: new Sight() };
  shown.set(f.name, { frame: f, sight });
  // A video whose shown size or pixel shape changes changes the size or shape of its canvas.
  const across = String(f.pixelShape.across);
  const down = String(f.pixelShape.down);
  if (ctx.canvas.width !== f.width || ctx.canvas.height !== f.height || ctx.canvas.dataset.across !== across || ctx.canvas.dataset.down !== down) {
    ctx.canvas.width = f.width;
    ctx.canvas.height = f.height;
    ctx.canvas.dataset.across = across;
    ctx.canvas.dataset.down = down;
    const caption = ctx.canvas.nextElementSibling;
    if (caption) caption.textContent = `${f.name} · ${f.width}×${f.height}`;
    fitScreens();
  }
  const seen = sight.see(new Uint8ClampedArray(f.rgba.buffer as ArrayBuffer), f.width, f.height, seeing, performance.now());
  ctx.putImageData(new ImageData(seen as Uint8ClampedArray<ArrayBuffer>, f.width, f.height), 0, 0);
}

// The words of the first video's picture, as text.
const telling = new Telling(() => (opened && shown.get(opened.info.video[0]?.name)?.frame) ?? null, () => post({ t: 'letters', of: opens }), () => refit());
const toldInWords = (o: Opened): boolean => setups !== null && setupOfRoot(setups, o.root, o.game?.setup ?? setupChosen)?.toldInWords === true;
el('telling-toggle').onclick = () => {
  if (!opened) return;
  const on = !telling.on;
  overPanels(() => telling.show(on));
  void store.put(keyOf.telling(opened), on);
};

// How the person sees every game, kept in this browser. Whoever has their device show less motion has flashing softened until
// they say otherwise.
function setSeeing(how: Seeing): void {
  seeing = how;
  el<HTMLInputElement>('calm').checked = how.calm;
  el<HTMLSelectElement>('colours').value = how.colours;
  for (const name of shown.keys()) drawAgain(name);
}
for (const id of ['calm', 'colours']) el(id).onchange = () => {
  setSeeing({ calm: el<HTMLInputElement>('calm').checked, colours: el<HTMLSelectElement>('colours').value as Colours });
  void store.put('seeing', seeing);
};
void store.get<Seeing>('seeing').then((kept) => setSeeing(kept ?? { ...seeing, calm: matchMedia('(prefers-reduced-motion: reduce)').matches }));

// The inputs whose bits keys, gamepads and touch controls set: every input but those that a stick, a pointer or a clock sets.
function bitInputs(info: HostInfo): HostInfo['inputs'] {
  const set = new Set([...info.pads.flatMap((p) => p.sticks.flatMap((s) => [s.x, s.y])), ...info.pointers.flatMap((p) => [p.x, p.y, p.motionX, p.motionY, p.buttons, p.wheelX, p.wheelY]), ...info.time.map((t) => t.input)]);
  return info.inputs.filter((i) => !set.has(i.name));
}

// Each pointer follows the mouse, pen or finger over its video's canvas: the pixel under it (as the canvas shows the
// latest frame, in the shape of its pixels), the motion it has made in those pixels, the buttons held (a touch holds
// the primary button), and the steps the wheel has turned. A pointer that counts motion and gives no position is a
// mouse of the machine's own, whose cursor the machine draws: the first press on its canvas locks the page's mouse to
// the canvas (the browser's pointer lock, which Escape ends), so that every motion counts and the page's own cursor is
// hidden; a finger moves it as on a touchpad, by sliding, and a tap is a press of the primary button.
let pointerCleanup: (() => void)[] = [];
function buildPointers(info: HostInfo): void {
  for (const f of pointerCleanup) f();
  pointerCleanup = [];
  for (const p of info.pointers) {
    const canvas = screens.get(p.video)?.canvas;
    if (!canvas) continue;
    const width = (name: string | null) => info.inputs.find((i) => i.name === name)?.width ?? 0;
    const mask = (name: string | null, v: number) => BigInt.asUintN(width(name), BigInt(v));
    const sent = new Map<string, bigint>();
    const send = (name: string | null, v: bigint) => {
      if (name === null || sent.get(name) === v) return;
      sent.set(name, v);
      post({ t: 'input', name, value: v });
    };
    const relative = p.x === null;
    let wheel = { x: 0, y: 0 };
    // The motion so far, in the video's pixels as the canvas shows them; the machine is given its whole pixels.
    const motion = { x: 0, y: 0 };
    const moveBy = (dx: number, dy: number) => {
      const r = canvas.getBoundingClientRect();
      if (p.motionX === null || r.width === 0 || r.height === 0) return;
      motion.x += (dx * canvas.width) / r.width;
      motion.y += (dy * canvas.height) / r.height;
      send(p.motionX, mask(p.motionX, Math.floor(motion.x)));
      send(p.motionY, mask(p.motionY, Math.floor(motion.y)));
    };
    const locked = () => document.pointerLockElement === canvas;
    const at = (e: PointerEvent) => {
      if (p.x === null || locked()) return;
      const r = canvas.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const where = pixelAt(e.clientX - r.left, e.clientY - r.top, r.width, r.height, canvas.width, canvas.height);
      send(p.x, mask(p.x, where.column));
      send(p.y, mask(p.y, where.row));
    };
    // A finger on the canvas: where it last was, and when and where it came down.
    let finger: { id: number; x: number; y: number; down: number; travel: number } | null = null;
    const listen = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void) => {
      canvas.addEventListener(type, f, { passive: false });
      pointerCleanup.push(() => canvas.removeEventListener(type, f));
    };
    listen('pointerdown', (e) => {
      e.preventDefault();
      if (e.pointerType !== 'mouse' && relative) {
        finger = { id: e.pointerId, x: e.clientX, y: e.clientY, down: performance.now(), travel: 0 };
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (e.pointerType === 'mouse' && relative && !locked()) {
        canvas.requestPointerLock?.();
        return;
      }
      // A locked mouse has no capture (setPointerCapture refuses it); it goes to the canvas alone already.
      if (!locked()) canvas.setPointerCapture(e.pointerId);
      at(e);
      send(p.buttons, mask(p.buttons, e.buttons & 7));
    });
    listen('pointermove', (e) => {
      if (finger !== null) {
        if (e.pointerId !== finger.id) return;
        finger.travel += Math.hypot(e.clientX - finger.x, e.clientY - finger.y);
        moveBy(e.clientX - finger.x, e.clientY - finger.y);
        finger.x = e.clientX;
        finger.y = e.clientY;
        return;
      }
      if (e.pointerType === 'mouse') moveBy(e.movementX, e.movementY);
      else if (!relative) moveBy(e.movementX, e.movementY);
      at(e);
      // A move carries a change of the buttons only when a second button goes down or up while one is held (a
      // chorded press, e.button not -1); otherwise the buttons are as the last press or release left them.
      if (e.button !== -1 && (!relative || locked())) send(p.buttons, mask(p.buttons, e.buttons & 7));
    });
    const lift = (e: PointerEvent) => {
      if (finger !== null) {
        if (e.pointerId !== finger.id) return;
        // A tap: a short touch that hardly moved presses the primary button for a tenth of a second.
        const tap = e.type === 'pointerup' && performance.now() - finger.down < 300 && finger.travel < 8;
        finger = null;
        if (tap && p.buttons !== null) {
          send(p.buttons, mask(p.buttons, 1));
          const release = setTimeout(() => send(p.buttons, mask(p.buttons, 0)), 100);
          pointerCleanup.push(() => clearTimeout(release));
        }
        return;
      }
      at(e);
      if (!relative || locked()) send(p.buttons, mask(p.buttons, e.buttons & 7));
    };
    listen('pointerup', lift);
    listen('pointercancel', lift);
    listen('contextmenu', (e) => e.preventDefault());
    listen('wheel', (e) => {
      if (p.wheelX === null && p.wheelY === null) return;
      e.preventDefault();
      wheel = { x: wheel.x + Math.sign(e.deltaX), y: wheel.y + Math.sign(e.deltaY) };
      send(p.wheelX, mask(p.wheelX, wheel.x));
      send(p.wheelY, mask(p.wheelY, wheel.y));
    });
    canvas.classList.add(relative ? 'mouse' : 'pointer');
  }
}

// Sizes the video outputs, side by side, to fill the box that style.css gives #screens: its width, and its
// max-height. Each output shows its pixels in the shape its latest frame gives (VideoFrame pixelShape), and is
// scaled so that the narrower side of its pixels is a whole number of device pixels, so that every pixel is drawn
// sharply at the same size (a non-square pixel's longer side then differs by at most one device pixel from pixel to
// pixel), unless that leaves it much smaller than its box (as when an output is wider than its box on a phone); then
// it fills the box.
function fitScreens(): void {
  const box = el('screens');
  const canvases = [...box.querySelectorAll('canvas')];
  if (canvases.length === 0) return;
  // The words of a wide picture are below it, and those of any other are beside it (style.css, .telling-on).
  box.parentElement!.classList.toggle('wide', canvases.length > 1 || (canvases[0].width * Number(canvases[0].dataset.across)) / (canvases[0].height * Number(canvases[0].dataset.down)) >= 2);
  const gap = parseFloat(getComputedStyle(box).columnGap) || 0;
  const width = (box.clientWidth - gap * (canvases.length - 1)) / canvases.length;
  const height = parseFloat(getComputedStyle(box).maxHeight) || window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  for (const c of canvases) {
    const shape = { across: Number(c.dataset.across), down: Number(c.dataset.down) };
    const units = shownSize(c.width, c.height, shape);
    const narrow = Math.min(shape.across, shape.down);
    const size = { width: units.width / narrow, height: units.height / narrow }; // in the narrower side of a pixel
    const fit = Math.min(width / size.width, height / size.height);
    const whole = Math.floor(fit * dpr);
    const scale = whole >= 1 && whole >= (dpr >= 2 ? 0.75 : 0.66) * fit * dpr ? whole / dpr : fit; // the smaller the display's pixels, the less it shows that some are drawn larger than others
    c.style.width = `${Math.round(size.width * scale * dpr) / dpr}px`;
    c.style.aspectRatio = `${size.width} / ${size.height}`;
  }
}
let fittedFor = '';
const bar = document.querySelector<HTMLElement>('.bar')!;
const refit = () => {
  el('play').style.setProperty('--bar', `${bar.offsetHeight}px`);
  const now = `${bar.offsetHeight}x${el('play').clientWidth}x${window.innerWidth}x${window.innerHeight}x${document.body.className}`;
  if (now !== fittedFor) {
    fittedFor = now;
    fitScreens();
  }
  document.documentElement.style.setProperty('--game', `${el('game').offsetHeight}px`);
};
window.addEventListener('resize', refit);
const sized = new ResizeObserver(refit);
for (const e of [el('play'), bar]) sized.observe(e);

// Makes a speaker for each audio output. The machine runs without waiting for them, and without those that this browser does not
// give.
function buildSpeakers(info: HostInfo): void {
  for (const s of speakers.values()) void s.context.close();
  speakers = new Map();
  for (const a of info.audio) {
    const rate = Number(a.rate.num) / Number(a.rate.den);
    let context: AudioContext;
    try {
      context = new AudioContext({ sampleRate: rate, latencyHint: 'interactive' });
    } catch {
      context = new AudioContext({ latencyHint: 'interactive' }); // the speaker worklet converts the rate
    }
    const gain = context.createGain();
    gain.gain.value = loudness();
    gain.connect(context.destination);
    speakers.set(a.name, { context, gain });
    connectSpeaker(a, rate, context, gain).catch(() => {
      if (speakers.get(a.name)?.context !== context) return; // another machine's speakers have taken its place
      speakers.delete(a.name);
      updateSoundButton();
    });
  }
  updateSoundButton();
}
async function connectSpeaker(a: HostInfo['audio'][number], rate: number, context: AudioContext, gain: GainNode): Promise<void> {
  await context.audioWorklet.addModule(new URL('./speaker.js', import.meta.url));
  if (speakers.get(a.name)?.context !== context) return;
  const node = new AudioWorkletNode(context, 'ugm-speaker', {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [a.channels.length],
    processorOptions: { rate, channels: a.channels.length },
  });
  node.connect(gain);
  // The runner sends the samples to the speaker itself, past this page, which can be busy.
  const { port1, port2 } = new MessageChannel();
  node.port.postMessage({ from: port1 }, [port1]);
  post({ t: 'speaker', name: a.name, port: port2 }, [port2]);
}

function updateSoundButton(): void {
  el('sound').hidden = ![...speakers.values()].some((s) => s.context.state === 'suspended');
  el('volume-group').hidden = speakers.size === 0;
}

// How loud the person wants every game, kept in this browser: the slider's place, squared, since the ear hears the
// middle of a straight scale as nearly as loud as its end.
const volume = el<HTMLInputElement>('volume');
const mute = el('mute');
let muted = false;
const loudness = (): number => (muted ? 0 : (Number(volume.value) / 100) ** 2);
function showVolume(): void {
  const off = loudness() === 0;
  mute.setAttribute('aria-pressed', String(off));
  mute.title = off ? 'Turn the sound on' : 'Mute';
  for (const s of speakers.values()) s.gain.gain.setTargetAtTime(loudness(), s.context.currentTime, 0.01);
}
function setVolume(value: number, off: boolean): void {
  volume.value = String(value);
  muted = off;
  showVolume();
  void store.put('volume', { value, off });
}
volume.oninput = () => setVolume(Number(volume.value), false);
mute.onclick = () => (loudness() === 0 ? setVolume(Number(volume.value) || 100, false) : setVolume(Number(volume.value), true));
void store.get<{ value: number; off: boolean }>('volume').then((v) => {
  if (!v) return;
  volume.value = String(v.value);
  muted = v.off;
  showVolume();
});

function resumeSound(): void {
  for (const s of speakers.values()) if (s.context.state === 'suspended') s.context.resume().then(updateSoundButton, () => {}); // closed meanwhile, with its machine
}

// ----- messages from the worker ----------------------------------------------------------------------------------

worker.onmessage = (e: MessageEvent<FromRunner>) => {
  const m = e.data;
  switch (m.t) {
    case 'opened':
      void onOpened(m.info, m.root, m.design, m.tier, m.lenses, m.lensError, m.turn, m.carried, m.loaded);
      el('drawing').innerHTML = m.drawing; // markup made by drawing.ts, in which every text is escaped
      el('drawing-panel').hidden = m.drawing === '';
      return;
    case 'ready':
      if (m.of === opens) document.body.dataset.ready = opened!.design;
      return;
    case 'activity':
      return showActivity(m.changed);
    case 'live':
      return onLive(m.contents);
    case 'contents':
      return onContents(m.base, m.current, m.mod, m.modError);
    case 'ruled':
      return onRuled(m.error, m.at, m.text, m.design, m.tier);
    case 'sealed':
      sealing.get(m.id)?.(m);
      return void sealing.delete(m.id);
    case 'found':
      return numbers.found(m.count, m.list);
    case 'numbers':
      return numbers.now(m.list, m.places);
    case 'cause':
    case 'stops':
    case 'why':
    case 'moves':
      return numbers.causes.told(m);
    case 'rule-work':
    case 'rule':
    case 'rule-failed':
    case 'rule-over':
      return numbers.rule.told(m);
    case 'patched':
      numbers.causes.told(m);
      return words.patched();
    case 'paint-work':
    case 'canvas':
    case 'painted':
    case 'paint-kept':
    case 'paint-failed':
    case 'paint-over':
      return paint.told(m);
    case 'listen-work':
    case 'heard':
    case 'notes':
    case 'tuned':
    case 'tune-kept':
    case 'listen-failed':
    case 'listen-over':
      return tune.told(m);
    case 'worded':
      return words.found(m.count, m.list);
    case 'letters':
      if (m.of === opens) telling.letters(m.memories);
      return;
    case 'texts':
      return words.listed(m.id, m.count, m.list);
    case 'checked':
      if (m.id !== checkId) return;
      // With "Apply as I type", sources that elaborate run at once, from where the running game is.
      if (m.error === null && work && el<HTMLInputElement>('work-live').checked && opened) return runWork(true);
      showCheck({ error: m.error, at: m.at, ok: `Elaborates · ${m.root === null ? `${m.roots.length} possible roots` : `root ${m.root}`} · ${Math.round(m.ms)} ms · Run to see it` });
      return;
    case 'choose':
      if (opening) opening.roots = m.roots;
      showRoots(m.roots, null);
      showView('inside');
      el('needs').replaceChildren(make('span', {}, 'More than one component here can run. Choose one as the root component, and open it.'));
      el('needs').hidden = false;
      return;
    case 'error':
      if (work) showCheck({ error: m.message, at: m.at, ok: '' });
      showError(m.message);
      filled = opened !== null; // what does not open leaves the machine that was open
      return viewBack();
    case 'frame':
      if (!videoSteps.has(m.name)) return;
      videoSteps.get(m.name)!.push(m, m.time, performance.now());
      // A window that is hidden has no refreshes, and a machine that does not run makes no frame that this one could wait for.
      if (!advancing || document.hidden) drawNewest();
      return;
    case 'status':
      advancing = m.advancing;
      if (!advancing) drawNewest();
      el('status').dataset.advancing = String(m.advancing);
      paint.running(m.advancing);
      tune.running(m.advancing);
      together.status = m.room;
      renderTogether();
      renderRewind(m.tick, m.rewind);
      noticeSpeed(m.running, m.ticksPerSecond);
      watchTo(m.tick, m.watching);
      el('status').dataset.fitted = String(m.fitted);
      return renderStatus(m.tick, m.running, m.ticksPerSecond);
    case 'room-manifest':
      together.manifestAsked.shift()?.(m);
      return;
    case 'room-out':
      for (const message of m.messages) if (together.plan) room?.broadcast({ t: 'play', game: together.plan.game, message });
      return;
    case 'save':
      if (opened) {
        const o = opened;
        written = written.then(() => keepWritten(o, m.name, m.bytes, m.disk)).then(renderContent)
          .catch((e: Error) => showError(`This browser did not keep what the game wrote to ${m.name}: ${e.message}`));
      }
      return;
    case 'drives':
      return disks.now(m.drives);
    case 'view':
      renderView(m.view);
      return viewBack();
    case 'replayed':
      el('replay-result').textContent = m.hash === m.end.hash
        ? `Replayed to tick ${m.tick}: the machine is in the state the inputs ended in (state hash ${m.hash}).`
        : `Replayed to tick ${m.tick}: the machine is in state ${m.hash}, not in ${m.end.hash}, the state the inputs ended in.`;
      el('replay-result').dataset.same = String(m.hash === m.end.hash);
      return;
    case 'recording':
      if (opened) download(`${slug(opened.root)}.inputs.json`, JSON.stringify(m.recording, null, 1) + '\n', 'application/json');
      return;
    case 'given':
      return givenAsked.shift()?.(m);
    case 'watched':
      return watchOver(m.same);
    case 'not-watched':
      return void notWatched(m.why).catch((e: Error) => showError(notOpened(e)));
    case 'snapshot':
      if (m.left) return void keepLeft(m.state);
      if (opened) {
        const key = `${keyOf.states(opened, m.state.design)}${String(Date.now()).padStart(16, '0')}`;
        void pictureNow().then((picture) => store.put(key, { saved: Date.now(), state: m.state, ...(picture ? { picture } : {}) } satisfies Kept))
          .then(() => { say('Saved. It is under Save states.'); return renderStates(); }).catch((e: Error) => showError(notOpened(e)));
      }
      return;
  }
};

function showError(message: string | null): void {
  const e = el('error');
  e.hidden = message === null;
  e.textContent = message ?? '';
}

// What the machine wrote to a storage, kept for the next time the description runs: a save memory's content, or a
// medium's (a disk the machine writes, say), under the name of the file it came from. disk: the id of a removable medium's
// content (disks.ts), of which what it held before the machine wrote on it is kept too.
async function keepWritten(o: Opened, name: string, bytes: Uint8Array, disk: string | null): Promise<void> {
  const save = o.info.save.some((x) => x.name === name);
  if (!save && work && own(o, disk ?? name)) return; // a game being made starts with its own content each time
  const key = save ? keyOf.save(o, name) : disk === null ? keyOf.media(o, name) : placeOfDisks(o).key(disk);
  const was = await store.get<Uint8Array | Disk>(key);
  const kept: Omit<Disk, 'bytes'> & { bytes?: FileBytes } = was && 'file' in was ? was : { file: own(o, disk ?? name)?.file ?? name, bytes: was ?? own(o, disk ?? name)?.bytes };
  if (sameBytes(kept.bytes, bytes)) return;
  // The state that the game was left in holds what was here before, which must not come back over this.
  if (o.game) await store.remove(keyOf.left(o.game));
  return store.put(key, save ? bytes : disk === null ? { file: kept.file, bytes, wrote: true } satisfies Medium : asWritten(kept, bytes));
}
// A medium's content, as it is kept: of a removable one, a disk (disks.ts); of any other, `wrote` says that the machine wrote on it.
type Medium = { file: string; bytes: FileBytes; original?: FileBytes; wrote?: true };
// The disk with what it holds now; it keeps no original once it holds that again.
function asWritten({ original: was, ...disk }: Omit<Disk, 'bytes'> & { bytes?: FileBytes }, bytes: Uint8Array): Disk {
  const original = was ?? disk.bytes;
  return { ...disk, bytes, ...(original && !sameBytes(original, bytes) ? { original } : {}) };
}
// What the machine wrote is kept in the order that it wrote it, and before the state that a game is left in after it.
let written: Promise<unknown> = Promise.resolve();

// ----- the disks of the open game (disks.ts) ----------------------------------------------------------------------

function placeOfDisks(o: Opened): DiskPlace {
  const others = keyOf.disks(o);
  return { media: o.info.media, key: (id) => (o.info.media.some((m) => m.name === id) ? keyOf.media(o, id) : others + id), others, own: (storage) => own(o, storage) };
}

// The content of each medium that a state names by its SHA-256, of what this browser keeps for the open machine.
async function mediaOf(o: Opened, state: SaveState): Promise<Record<string, FileBytes>> {
  const out: Record<string, FileBytes> = {};
  for (const [name, sha] of Object.entries(state.media ?? {})) {
    const here = [(await store.get<{ bytes: FileBytes }>(keyOf.media(o, name)))?.bytes, own(o, name)?.bytes, ...(await disksAt(placeOfDisks(o))).map((x) => x.disk.bytes), (await store.get<{ bytes: FileBytes }>(keyOf.before(o, sha)))?.bytes];
    for (const b of here) if (b && (await printOf(name, b)).sha256 === sha) { out[name] = b; break; }
  }
  return out;
}

// The files that a drive of the machine takes, as its setups place them there: of an archive, those that its rules know.
async function diskFiles(o: Opened, files: File[]): Promise<DiskFile[]> {
  const drives = o.info.media.filter((m) => m.removable);
  const storages = (setups?.setups ?? []).flatMap((s) => Object.entries(s.storages).filter(([name, st]) => st.given !== null && drives.some((d) => d.name === name)).map(([, st]) => st));
  const out: DiskFile[] = [];
  for (const read of await readFiles(files.map((f) => ({ name: f.name, blob: f })))) {
    const zipped = isArchive(read.name);
    const entries = await Promise.all((zipped ? ownEntries((await unpacked(read)).files) : [read]).map(alone));
    const known = entries.sort(byName).map((f) => ({ f, st: storages.filter((s) => checkedBy(s.knownBy, f) !== null).sort((a, b) => checkedBy(b.knownBy, f)! - checkedBy(a.knownBy, f)!)[0] }))
      .filter((x) => !zipped || x.st !== undefined || storages.length === 0);
    if (known.length === 0) throw new Error(`${read.name} holds no ${drives.length === 1 ? drives[0].name.replace(/_/g, ' ') : 'disk'} that this machine takes.`);
    for (const { f, st } of known) {
      const bytes = await placed(setups!, f.bytes, st?.into ?? null);
      const most = Math.max(...drives.map((d) => d.bytes));
      if (bytes.length === 0 || bytes.length > most) throw new Error(`${f.name} has ${f.bytes.length} bytes, and this machine takes from 1 to ${most}.`);
      out.push({ file: f.name.split(/[/\\]/).at(-1)!, bytes });
    }
  }
  return out;
}

const disks = new Disks({
  post,
  place: () => (opened && !together.plan ? placeOfDisks(opened) : null),
  running: () => el('status').dataset.running === 'true',
  read: (files) => diskFiles(opened!, files),
  blank: () => (setups?.blank ? { about: setups.blank.about, bytes: blankBytes(setups.blank) } : null),
  changed: () => void renderContent(),
});

// ----- status, content, save states ------------------------------------------------------------------------------

let pace = 0; // of the machine's own speed, how much it runs at; 0 while it does not
function renderStatus(tick: number, running: boolean, ticksPerSecond: number): void {
  const clock = opened?.info.clock;
  pace = !running ? 0 : clock ? Math.max(0.05, (ticksPerSecond * Number(clock.den)) / Number(clock.num)) : 1;
  let speed = '';
  if (running && clock) {
    const declared = Number(clock.num) / Number(clock.den);
    speed = ` · ${Math.round((ticksPerSecond / declared) * 100)}% of ${declared} ticks/s`;
  } else if (running) {
    speed = ` · ${Math.round(ticksPerSecond)} ticks/s (no host clock)`;
  }
  el('status').textContent = `tick ${tick}${speed} · ${running ? 'running' : 'paused'}`;
  el('status').dataset.tick = String(tick);
  el('status').dataset.running = String(running);
  el('run').setAttribute('aria-pressed', String(running));
  el('pause').setAttribute('aria-pressed', String(!running));
  requestView();
}

// Says so when this computer runs the machine slower than it should run, for some seconds, and offers the choice of its
// setup that is less work, if there is one (setup.ts, `lighter`).
const SLOW = { below: 0.9, statuses: 12 }; // the runner tells its speed twice a second
let slowFor = 0;
let slowSaid: string | null = null; // the root whose slowness the person has read of
function noticeSpeed(running: boolean, ticksPerSecond: number): void {
  const clock = opened?.info.clock;
  const factor = speedFactor();
  if (!opened || !clock || !running || factor === null || factor > 1 || document.hidden) return void (slowFor = 0);
  const part = ticksPerSecond / ((Number(clock.num) / Number(clock.den)) * factor);
  slowFor = part < SLOW.below ? slowFor + 1 : 0;
  const line = el('slow');
  if (slowFor === 0 && part > 0.97) line.hidden = true;
  if (slowFor < SLOW.statuses || slowSaid === opened.root || !line.hidden) return;
  const o = opened;
  const setup = setupOf(o.root);
  const lighter = setup && lighterChoice(setup, o.root);
  const hide = make('button', { className: 'button small quiet', textContent: 'Hide' });
  hide.onclick = () => { slowSaid = o.root; line.hidden = true; };
  const change = make('button', { className: 'button small' }, 'Start again with it');
  change.onclick = () => void (async () => {
    const chosen = await store.get<SetupGame>(keyOf.setupGame(o, setup!.name));
    const why = await startSetup(o, setups!, setup!, chosen ?? { folder: '', files: [], command: '' }, o.root, { ...rootValues(o.root), [lighter!.name]: lighter!.value });
    if (why !== null) showError(`It can't be set up: ${why}.`);
  })();
  line.replaceChildren(make('span', {}, `Your computer runs this at about ${Math.round(part * 100)}% of its speed, so the game is slower than it should be.${lighter ? ` This may run better: ${lighter.words}.` : ''}`),
    ...(lighter ? [change] : []), hide);
  line.hidden = false;
}

// A line over the picture for a moment.
let saidTimer: ReturnType<typeof setTimeout> | null = null;
function say(text: string): void {
  el('said').textContent = text;
  el('said').hidden = false;
  if (saidTimer !== null) clearTimeout(saidTimer);
  saidTimer = setTimeout(() => { el('said').hidden = true; }, 2500);
}

// How far back the rewind reaches, and what it costs.
function renderRewind(tick: number, r: RewindStatus | null): void {
  const line = el('rewind-status');
  if (!r) return void (line.textContent = '');
  const clock = opened?.info.clock;
  const mib = (b: number) => `${(b / 2 ** 20).toFixed(1)} MiB`;
  const back = clock ? `${((tick - r.earliest) * Number(clock.den) / Number(clock.num)).toFixed(1)} s` : `${tick - r.earliest} ticks`;
  line.textContent = `back to tick ${r.earliest} (${back}) · ${mib(r.bytes)} of ${mib(r.budget)} kept · state ${mib(r.stateBytes)} · a capture ${r.captureMs.toFixed(1)} ms${r.aheadMs > 0 ? ` · run-ahead ${r.aheadMs.toFixed(1)} ms` : ''}`;
  line.dataset.earliest = String(r.earliest);
}

function describeOwn(o: Opened, storage: string): string {
  const c = own(o, storage);
  return c ? `nothing; starts with the machine's own ${c.file}, ${c.bytes.length} bytes` : 'nothing';
}

async function renderContent(): Promise<void> {
  const o = opened;
  if (!o) return;
  void refreshReport();
  const body = el('content').querySelector('tbody')!;
  const rows: HTMLTableRowElement[] = [];
  for (const m of o.info.media) {
    const kept = await store.get<{ file: string; bytes: FileBytes }>(keyOf.media(o, m.name));
    const input = make('input', { type: 'file', multiple: true });
    input.dataset.media = m.name;
    input.onchange = async () => {
      const f = await chosenOne(input);
      if (!f) return;
      const { bytes } = f;
      await store.put(keyOf.media(o, m.name), { file: f.name, bytes });
      post({ t: 'load', name: m.name, bytes, disk: m.removable ? m.name : null, mine: true });
      await renderContent();
    };
    const forget = make('button', { textContent: 'Forget', disabled: !kept, className: 'button small' });
    forget.onclick = () => void store.remove(keyOf.media(o, m.name)).then(renderContent);
    rows.push(make('tr', {}, make('td', {}, 'media'), make('td', {}, m.name), make('td', {}, `up to ${m.bytes} bytes`),
      make('td', {}, kept ? `${kept.file}, ${kept.bytes.length} bytes` : describeOwn(o, m.name)),
      make('td', { className: 'actions-cell' }, make('label', { className: 'button small', title: 'Loaded at the current tick; Reset restarts with it' }, 'Supply…', input), ' ', forget)));
  }
  for (const s of o.info.save) {
    const kept = await store.get<Uint8Array>(keyOf.save(o, s.name));
    const forget = make('button', { textContent: 'Forget', disabled: !kept, className: 'button small', title: 'The running machine keeps its memory until Reset' });
    forget.onclick = () => void store.remove(keyOf.save(o, s.name)).then(renderContent);
    const input = make('input', { type: 'file', dataset: { save: s.name } });
    input.onchange = async () => {
      const f = await chosenOne(input);
      if (!f) return;
      if (f.bytes.length === 0 || f.bytes.length > s.bytes) return showError(`${f.name} has ${f.bytes.length} bytes, and this machine keeps up to ${s.bytes} in ${s.name}.`);
      const bytes = new Uint8Array(s.bytes);
      bytes.set(await whole(f.bytes));
      // What the machine writes until it starts again must not come over this.
      post({ t: 'pause' });
      await new Promise<void>((resolve) => leaveGame(resolve));
      await written;
      await store.put(keyOf.save(o, s.name), bytes);
      if (o.game) await store.remove(keyOf.left(o.game));
      restart();
    };
    const copy = make('button', { textContent: 'Save as a file', disabled: !kept, className: 'button small' });
    copy.onclick = () => download(`${slug(o.game?.name ?? o.label)}${o.info.save.length > 1 ? `.${s.name}` : ''}.sav`, kept!, 'application/octet-stream');
    // What is written on a medium means nothing without that medium; any other save is what the machine's memory holds, as other
    // emulators and the devices that read cartridges keep it.
    const file = s.changes ? [] : [copy, ' ', make('label', { className: 'button small', title: 'A save of this game from another emulator or from its cartridge. The game starts again with it.' }, 'Load…', input), ' '];
    rows.push(make('tr', {}, make('td', {}, s.changes ? 'changes' : 'save'), make('td', {}, s.changes ? `written on ${s.changes.of}` : s.name), make('td', {}, `${s.changes ? 'up to ' : ''}${s.bytes} bytes`),
      make('td', { dataset: { save: s.name, hex: kept && !s.changes ? [...kept].map((b) => b.toString(16).padStart(2, '0')).join('') : '' } }, kept ? `${kept.length} bytes` : describeOwn(o, s.name)),
      make('td', { className: 'actions-cell' }, ...file, forget)));
  }
  body.replaceChildren(...rows);
  await renderNeeds();
}

// ----- what the machine needs before it can run ---------------------------------------------------------------

// While a media storage of the open machine that must have content has none, its place on the page asks for what is missing, in
// plain words, with a way to give each: the machine then starts by itself with it. The rest of the page waits (body.waiting).
let needsSay: string | null = null; // what the page says of the files last given here
const lower = (name: string): string => name.replace(/^(An?|The) /, (a) => a.toLowerCase());
const upper = (name: string): string => name.replace(/^./, (c) => c.toUpperCase());

// A button that takes files, with what it does with them.
function takesFiles(words: string, className: string, then: (input: HTMLInputElement) => Promise<void>, props: Record<string, unknown> = {}): HTMLLabelElement {
  const input = make('input', { type: 'file', hidden: true, multiple: true, ...props });
  input.onclick = makeReady;
  input.onchange = () => void then(input).catch((e: Error) => showError(notOpened(e)));
  return make('label', { className }, words, input);
}

// The name of the file that the person has given for what the setup asks, or null.
async function heldFor(all: Setups, setup: Setup, chosen: SetupGame, a: Asked): Promise<string | null> {
  const st = setup.storages[a.storage];
  if (st.file !== null) return (await store.has(keyOf.setupFile(all.files[st.file].sha256))) ? all.files[st.file].name : null;
  const given = chosen.gives?.[a.storage] ?? await sameFile(all, st.sameForEveryGame, a.storage);
  return given && (await store.has(keyOf.setupFile(given.sha256))) ? (a.ofSet ? chosen.name : undefined) ?? given.file : null;
}
const gameChosen = async (o: Opened, setup: Setup): Promise<SetupGame> => (await store.get<SetupGame>(keyOf.setupGame(o, setup.name))) ?? { folder: '', files: [], command: '' };

async function renderNeeds(): Promise<void> {
  const o = opened;
  if (!o) return;
  const setup = setups && setupOf(o.root);
  // The media storages that hold nothing and should, but not those that the setup leaves empty.
  const missing: string[] = [];
  for (const m of o.info.media) if (!m.optional && (!setup || (m.name in setup.storages && !setup.storages[m.name].optional)) && !own(o, m.name) && !(await store.has(keyOf.media(o, m.name)))) missing.push(m.name);
  const parts = missing.length === 0 ? [] : setup ? await setupNeeds(o, setups!, setup) : contentNeeds(o, missing);
  if (opened !== o) return;
  const needs = el('needs');
  const at = needs.contains(document.activeElement);
  needs.hidden = missing.length === 0;
  document.body.classList.toggle('waiting', missing.length > 0);
  if (setupError !== null) el<HTMLDetailsElement>('setup-panel').open = true;
  const say = needsSay ?? (setupError === null ? null : `It can’t start: ${setupError}.`);
  needs.replaceChildren(...parts, ...(say === null || missing.length === 0 ? [] : [make('p', { className: 'needs-said', role: 'status' }, say)]));
  if (at) needs.querySelector<HTMLElement>('.button')?.focus();
  // A machine that waits for a game shows the games that it has first.
  if (missing.length > 0) el('view-play').prepend(el('alike'));
  else el('view-play').append(el('alike'));
  refit();
}

// Of a description that no setups.json says how to set up: a file for each storage, kept like one supplied under Game files.
function contentNeeds(o: Opened, missing: string[]): HTMLElement[] {
  return [make('strong', { className: 'needs-title' }, missing.length === 1 ? 'It needs a file to run' : 'It needs some files to run'),
    make('span', {}, `This needs ${series(missing.map((name) => `a ${name} file`))}. UGM doesn’t include ${missing.length === 1 ? 'one, so open a file you own. It stays' : 'them, so open files you own. They stay'} in your browser.`),
    make('span', { className: 'row' }, ...missing.map((name) => takesFiles(missing.length === 1 ? 'Open a file…' : `Open a ${name} file…`, 'button small primary', async (input) => {
      const f = await chosenOne(input);
      if (!f) return;
      await store.put(keyOf.media(o, name), { file: f.name, bytes: f.bytes });
      restart();
    })))];
}

async function setupNeeds(o: Opened, all: Setups, setup: Setup): Promise<HTMLElement[]> {
  const chosen = await gameChosen(o, setup);
  const title = (words: string) => make('strong', { className: 'needs-title' }, words);
  const say = (...words: (Node | string)[]) => make('span', {}, ...words);
  const row = (...buttons: HTMLElement[]) => make('span', { className: 'row' }, ...buttons);
  const choice = make('select', { id: 'needs-setup' }, ...all.setups.map((x) => make('option', { value: x.name, textContent: x.name, selected: x === setup })));
  choice.onchange = () => {
    needsSay = null;
    chooseSetup(o, all, choice.value, chosen);
  };
  const others = all.setups.length < 2 ? [] : [make('label', { className: 'field' }, 'Set up to play', choice)];
  if (Object.values(setup.storages).some((st) => st.folder)) return [...await folderNeeds(o, all, setup, chosen), ...others];

  const asks = await Promise.all(asksOf(all, setup).map(async (a) => ({ ...a, had: await heldFor(all, setup, chosen, a) })));
  const lacks = asks.filter((a) => a.had === null && !a.optional);
  const games = asks.filter((a) => !a.own);
  const without = lacks.length === 0 && games.length > 0 && games.every((a) => a.had === null); // it plays without a game too
  const start = (words: string, className: string) => {
    const b = make('button', { className, textContent: words });
    b.onclick = () => void startGiven(o, all, setup, true);
    return b;
  };
  if (lacks.length === 0 && !without) return [title(games.length === 0 ? setup.name : `Start ${chosen.name ?? gameName(games.find((a) => a.had !== null)!.had!)}`),
    row(start('Start', 'button small primary'), ...(games.length === 0 ? [] : [takesFiles('Open another game…', 'button small', (input) => giveHere(chosenFiles(input), null))])), ...others];
  const one = without ? games[0] : lacks.length === 1 && !lacks[0].own && games.filter((a) => !a.optional).length === 1 ? lacks[0] : null;
  if (one) {
    return [title('Open a game of your own'),
      say(`${upper(one.name)}${one.more === '' ? '' : ` (${one.more})`}${one.ofSet || /\.zip/.test(one.more) ? '' : ', or a .zip of it'}. Your file stays in your browser.`),
      row(takesFiles('Open a game…', 'button small primary', (input) => giveHere(chosenFiles(input), null)), ...(without ? [start('Start without one', 'button small')] : [])), ...others];
  }
  const shown = asks.filter((a) => !a.optional || a.had !== null);
  return [title(shown.some((a) => a.had !== null) ? (lacks.length === 1 ? 'One file to go' : `${lacks.length} files to go`) : 'Open a game of your own'),
    say(`The machine needs ${shown.length === 1 ? 'this file' : 'these files'}, which UGM doesn’t include. ${shown.length === 1 ? 'It stays' : 'They stay'} in your browser${shown.some((a) => a.own) ? ', and you give what is the machine’s own only once' : ''}.`),
    make('ul', { className: 'needs-list' }, ...shown.map((a) => make('li', { dataset: { needs: a.storage, had: String(a.had !== null) } },
      make('span', { className: 'needs-what' }, make('strong', {}, setup.storages[a.storage].file === null ? upper(a.name) : a.name), ' ', make('span', { className: 'note', title: a.more }, a.had !== null ? (a.had === a.name ? 'You have given it.' : `You gave ${a.had}.`) : upper(a.more))),
      make('span', { className: 'needs-does' }, ...(a.had === null && a.from ? [make('a', { className: 'button small quiet', href: a.from, target: '_blank', rel: 'noopener noreferrer' }, 'Get it')] : []),
        takesFiles(a.had === null ? 'Open…' : 'Another…', a.had === null ? 'button small' : 'button small quiet', (input) => giveHere(chosenFiles(input), a.storage), { ariaLabel: a.name }))))),
    ...(lacks.length < 2 ? [] : [row(takesFiles('Open these files…', 'button small primary', (input) => giveHere(chosenFiles(input), null))), make('span', { className: 'note' }, 'Choose them all together: UGM tells which is which.')]),
    ...others];
}

// Of a setup that takes a game's folder.
async function folderNeeds(o: Opened, all: Setups, setup: Setup, kept: SetupGame): Promise<HTMLElement[]> {
  const way: Way = { machine: all.machine, setup, gives: {}, disks: [], folder: false, checked: 0, instead: [] };
  const takes = (words: string, props: Record<string, unknown>, read: (input: HTMLInputElement) => Promise<OpenedFile[]>) => takesFiles(words, 'button small primary', async (input) => {
    if (!input.files?.length) return;
    const name = input.files[0].webkitRelativePath.split('/')[0] || input.files[0].name;
    const files = await read(input);
    const [found] = waysToPlay(files, [{ ...listingOf(all.machine), setups: { ...all, setups: [setup] } }]);
    await openWay(found ?? { ...way, folder: true }, files, name, chosenValues());
  }, props);
  const folder = takes('Open its folder…', {}, (input) => readFiles(chosenFiles(input)));
  folder.querySelector('input')!.setAttribute('webkitdirectory', '');
  const buttons = [folder,
    takes('Open its .zip or .lzh…', { multiple: false, accept: ARCHIVES }, async (input) => ownEntries((await unpacked(await readFile(input.files![0]))).files)),
    ...gameStorages(setup).map((name) => takesFiles(`Open ${setup.storages[name].given}…`, 'button small', async (input) => {
      const f = await chosenOne(input);
      if (f) await openWay({ ...way, gives: { [name]: f } }, [], f.name, chosenValues());
    }, { dataset: { opens: name } }))];
  const programs = setup.command === null ? [] : await programsOf(setup, folderFiles(kept.files).kept, {}, kept.folder);
  const again = make('button', { className: 'button small primary', textContent: `Start ${kept.folder}…` });
  const play = (command: string) => void playWay({ ...way, folder: true }, kept, command, chosenValues());
  again.onclick = () => (programs.length === 0 ? play('') : askProgram(gameName(kept.folder), programs, play));
  return [make('strong', { className: 'needs-title' }, `Open ${lower(setup.name)} of your own`), make('span', {}, 'Your files stay in your browser.'),
    make('span', { className: 'row' }, ...(kept.files.length > 0 ? [again] : []), ...buttons)];
}

// Keeps a file for one of the setup's storages. disks: the game's other disks.
async function keepFor(o: Opened, all: Setups, setup: Setup, storage: string, f: OpenedFile, disks: OpenedFile[] = []): Promise<void> {
  const st = setup.storages[storage];
  if (st.file !== null) return store.put(keyOf.setupFile(all.files[st.file].sha256), f.bytes);
  const game = await gameChosen(o, setup);
  const gives = { ...game.gives, [storage]: await keepGiven(all, setup, storage, f) };
  await store.put(keyOf.setupGame(o, setup.name), st.sameForEveryGame ? { ...game, gives } : { ...theirOwn(game), gives, disks: disks.map((d) => ({ file: d.name.split(/[/\\]/).at(-1)!, bytes: d.bytes })) });
}

// Starts the setup once it lacks nothing, and else shows what it still lacks. asked: the person asks for it, so that it also
// starts without a game where it can.
async function startGiven(o: Opened, all: Setups, setup: Setup, asked = false): Promise<void> {
  const chosen = await gameChosen(o, setup);
  const games = gameStorages(setup);
  const ready = (await lacking(all, setup, chosen)).length === 0 && (asked || games.some((name) => chosen.gives?.[name]));
  const why = ready ? await startChosen(o, all, setup, chosen) : null;
  if (ready && why === null) return;
  if (why !== null) needsSay = `It can’t start: ${why}.`;
  await renderSetup();
}

// Opens files that the person dropped on the page: for the open machine while it waits for some, and else for whichever
// machine plays them.
const openHere = (given: Named[]): Promise<void> => {
  const setup = opened && setups && setupOf(opened.root);
  const waits = document.body.dataset.view === 'player' && document.body.classList.contains('waiting') && setup && !Object.values(setup.storages).some((st) => st.folder);
  return waits ? giveHere(given, null) : openFiles(given);
};

// Takes files for the open machine, which waits for some: the machine's own for their storages, and the rest as a game. storage:
// the one that a file is for, when the person says so. What is for another machine opens on that one, when the person agrees.
async function giveHere(given: Named[], storage: string | null): Promise<void> {
  const o = opened!, all = setups!, setup = setupOf(o.root)!;
  if (given.length === 0) return;
  needsSay = null;
  showError(null);
  keepForGood();
  const list = await readFiles(given);
  if (list.some((f) => isSaves(f) || f.name.toLowerCase().endsWith(PLAY_FILE) || f.name.endsWith('.ugm'))) return openFiles(given);
  const here = (of: Setup[]): Machine => ({ name: all.machine, drives: listingOf(all.machine).drives, setups: { ...all, setups: of } });
  const files = await contentsOf(list, [here(all.setups)]);
  if (files === null) return;
  const says = (text: string) => {
    needsSay = text;
    return renderNeeds();
  };
  if (files.length === 0) return says('There is no file in it.');
  const called = calledOf(list, files) ?? files[0].name;
  if (storage !== null && files.length === 1 && !setup.storages[storage].ofSet) {
    const st = setup.storages[storage];
    const bytes = files[0].bytes.length.toLocaleString('en');
    if (st.file !== null && !isFile(all.files[st.file], files[0].bytes)) return says(`${called} is not ${all.files[st.file].name} as its publisher has it.`);
    const sizes = st.sameForEveryGame && st.knownBy.every((c) => c.bytes !== null) ? st.knownBy.flatMap((c) => c.bytes!) : [];
    if (sizes.length > 0 && !sizes.includes(files[0].bytes.length)) return says(`${called} is not it: it has ${bytes} bytes, and not ${series([...new Set(sizes)].map((n) => n.toLocaleString('en'))).replace(/ and /, ' or ')}.`);
    await keepFor(o, all, setup, storage, files[0]);
    return startGiven(o, all, setup);
  }
  // The machine's own files, as far as the files themselves tell.
  let rest = files;
  const lacks = async () => {
    const chosen = await gameChosen(o, setup);
    const asks = await Promise.all(asksOf(all, setup).map(async (a) => ((await heldFor(all, setup, chosen, a)) === null ? [a] : [])));
    return asks.flat();
  };
  for (;;) {
    const open = await lacks();
    const { own, unsure, rest: left } = sortFiles(all, setup, open.map((a) => a.storage), rest);
    for (const [name, f] of Object.entries(own)) await keepFor(o, all, setup, name, f);
    rest = [...unsure.map((x) => x.file), ...left];
    if (unsure.length === 0) break;
    const [{ file, storages }] = unsure;
    const where = await askWhich(file.name, open.filter((a) => storages.includes(a.storage)));
    rest = rest.filter((f) => f !== file);
    if (where !== null) await keepFor(o, all, setup, where, file);
  }
  if (rest.length === 0) return startGiven(o, all, setup);

  // The game.
  const takes = (await lacks()).filter((a) => !a.own);
  const play = async (ways: Way[]): Promise<void> => {
    if (ways.length > 1) {
      askWay(called, ways, rest, [here(all.setups)]);
      return renderSetup();
    }
    const [w] = ways;
    if (w.setup !== setup || w.set || w.folder || gameStorages(setup).length < 2) return openWay(w, rest, called, w.setup === setup ? chosenValues() : {});
    for (const [name, f] of Object.entries(w.gives)) await keepFor(o, all, setup, name, f, w.disks);
    return startGiven(o, all, setup);
  };
  const bySetup = waysToPlay(rest, [here([setup])]);
  if (bySetup.length > 0) return play(bySetup);
  const only = takes.length === 1 && rest.length === 1 && !takes[0].ofSet ? takes[0].storage : null;
  const forced: Way[] = only === null ? [] : [{ machine: all.machine, setup, gives: { [only]: rest[0] }, disks: [], folder: false, checked: 0, instead: [] }];
  if (only !== null && setup.storages[only].knownBy.length === 0) return play(forced);
  const byMachine = waysToPlay(rest, [here(all.setups)]);
  if (byMachine.length > 0) return play(byMachine);
  const near = lackingRoms(rest, [here(all.setups)]);
  const machinesHere = near === null ? await withSetups() : [];
  const elsewhere = waysToPlay(rest, machinesHere);
  if (elsewhere.length === 0 && forced.length > 0) return play(forced);
  await renderSetup();
  await says(near ?? (takes.some((a) => a.ofSet) ? `${called} is none of the games that UGM knows for this machine.` : `${called} is not a file that this machine asks for.`));
  if (elsewhere.length > 0) askWay(called, elsewhere, rest, machinesHere, 'It is not for the machine that is open here.');
}

// Asks the person which of what the setup asks for a file is, when the file does not tell. Null when it is none of them.
function askWhich(name: string, asks: Asked[]): Promise<string | null> {
  const dialog = el<HTMLDialogElement>('ways');
  return new Promise((resolve) => {
    const item = (words: string, note: string, storage: string | null) => {
      const b = make('button', { className: 'way', dataset: { which: storage ?? '' } }, make('strong', {}, words), ...(note === '' ? [] : [make('span', { className: 'note' }, note)]));
      b.onclick = () => {
        resolve(storage);
        dialog.close();
      };
      return make('li', {}, b);
    };
    el('ways-title').textContent = `What is ${name}?`;
    el('ways-note').textContent = 'UGM can’t tell from the file.';
    el('ways-list').replaceChildren(make('ul', { className: 'ways' }, ...asks.map((a) => item(upper(a.name), upper(a.more), a.storage)), item('None of these', '', null)));
    dialog.addEventListener('close', () => resolve(null), { once: true });
    dialog.showModal();
  });
}

// ----- the works the descriptions are derived from (about.json derivedFrom) -----------------------------------

// The panel of the third-party works that the open descriptions' directories are derived from: each, in the style of
// a served medium's part, with its revision, its licence (whose text it shows), its source and its notice.
async function renderDerived(sources: Source[]): Promise<void> {
  const works = [...new Map(directoriesOf(sources).flatMap((d) => abouts.get(d)?.derivedFrom ?? []).map((d) => [`${d.url} ${d.notice}`, d])).values()];
  el('derived-panel').hidden = works.length === 0;
  const texts: Record<string, string> = works.length === 0 ? {} : (await licences()).licenceTexts;
  if (opened?.sources !== sources) return;
  el('derived').replaceChildren(...works.map((d) => make('li', { className: 'setup-part' },
    make('strong', {}, d.name), ` (${d.revision}) — under ${LICENCES[d.licence]?.name ?? d.licence}: `,
    make('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer' }, 'its source'), '. ',
    make('span', { className: 'note' }, d.notice),
    make('details', { className: 'setup-parts' }, make('summary', {}, 'Its licence'), make('pre', { className: 'licence-text', tabIndex: 0 }, texts[d.licenceText] ?? '')))));
}

// ----- setting a machine up to play (setup.ts) ---------------------------------------------------------------

// The game of the machine's setups that a game of the person's is, when UGM serves it.
const servedGame = (g: { machine: string; served?: string } | null): ListedGame | undefined => (g?.served === undefined ? undefined : listingOf(g.machine)?.games.find((x) => x.id === g.served));
// The address that opens a game: in any browser, for one that UGM serves, as it is; in this one, for any other.
const gameAddress = (g: Game): string => (servedGame(g) && !isVersion(g) ? playAddress(g.machine, g.served!) : `?game=${g.id}`);
// What the person chose for a setup, without its game's being one that UGM serves: they give another file for it.
const theirOwn = ({ served, name, ...rest }: SetupGame): SetupGame => rest;

const setupOf = (root: string): Setup | null => (setups ? setupOfRoot(setups, root, setupChosen) : null);

// The bytes of a served medium, from the module of the site that holds them (setup.ts, servedModule).
async function servedBytes(all: Setups, id: string): Promise<Uint8Array> {
  const { base64 } = (await import(new URL(`../${all.served[id].module}`, import.meta.url).href)) as { base64: string };
  const bytes = fromBase64(base64);
  return compressedOnSite(all.served[id].file) ? new Uint8Array(await inflated(new Blob([bytes as BlobPart]), 'gzip').arrayBuffer()) : bytes;
}

// A served medium as the setup panel shows it: what it is, the file itself, and each of its parts with its licence's
// text, its source, and its notice, all served from this site.
function servedItem(all: Setups, id: string): HTMLLIElement {
  const s = all.served[id];
  const link = (f: Pinned, text: string) => make('a', { href: `${s.dir}/${sitePath(f)}`, download: '' }, text);
  const parts = s.parts.map((p) => make('li', { className: 'setup-part' },
    make('strong', {}, p.name), ` — under ${LICENCES[p.licence].name}: `,
    ...p.licenceFiles.flatMap((f, i) => [i > 0 ? ', ' : '', link(f, p.licenceFiles.length > 1 ? `licence text ${i + 1}` : 'its licence')]),
    ...(p.source.length === 0 ? [] : ['; ', ...p.source.flatMap((f, i) => [i > 0 ? ', ' : '', link(f, p.source.length > 1 ? f.path.split('/').at(-1)! : 'its source')])]),
    '. ', make('span', { className: 'note' }, p.notice)));
  return make('li', { dataset: { kept: 'true', served: id } }, make('strong', {}, s.name), ' — ', s.about, '. ',
    make('span', { className: 'setup-kept' }, 'UGM serves it with this page: '), link(s.file, sitePath(s.file)), '.',
    make('details', { className: 'setup-parts' }, make('summary', {}, s.parts.length === 1 ? 'Its licence and source' : `Its ${s.parts.length} parts, with their licences and sources`), make('ul', {}, ...parts)));
}

// The setup panel: each file the setup names, kept once supplied, with where a person gets it; each medium UGM serves,
// with its parts' licences, sources and notices; each medium UGM makes; the game's folder and
// command; and Start, which makes the storages' content, keeps it as the person's own, and starts the machine again.
async function renderSetup(): Promise<void> {
  const o = opened;
  const setup = o && setupOf(o.root);
  el('setup-panel').hidden = !setup;
  if (!o || !setup || !setups) return el('setup').replaceChildren();
  void refreshReport();
  const all = setups;
  const game = (await store.get<SetupGame>(keyOf.setupGame(o, setup.name))) ?? { folder: '', files: [], command: '' };
  const playing = servedGame({ machine: all.machine, served: game.served });
  const used = [...new Set(Object.values(setup.storages).flatMap((st) => (st.file === null ? [] : [st.file])))];
  const kept = new Map<string, FileBytes>();
  for (const id of used) {
    const b = await store.get<FileBytes>(keyOf.setupFile(all.files[id].sha256));
    if (b) kept.set(id, b);
  }
  const error = make('p', { className: 'setup-error', id: 'setup-error', hidden: true });
  const fail = (message: string) => { error.hidden = false; error.textContent = message; };
  const files = used.map((id) => {
    const f = all.files[id];
    const input = make('input', { type: 'file', hidden: true, dataset: { setupFile: id } });
    input.onchange = async () => {
      const given = input.files?.[0];
      if (!given) return;
      const { bytes } = await readFile(given);
      if (!isFile(f, bytes)) return fail(`${given.name} is not ${f.name}: this setup needs the file of ${f.bytes} bytes whose SHA-256 is ${f.sha256}.`);
      await store.put(keyOf.setupFile(f.sha256), bytes);
      await renderSetup();
    };
    return make('li', { dataset: { kept: String(kept.has(id)), file: id } },
      make('strong', {}, f.name), ' — ', f.about, '. ',
      kept.has(id) ? make('span', { className: 'setup-kept' }, 'Kept in this browser.') : make('span', {}, make('a', { href: f.from, target: '_blank', rel: 'noopener noreferrer' }, 'Get it from its publisher'), ', then ',
        make('label', { className: 'button small' }, 'Load it…', input)));
  });
  // The files the person gives, if the setup takes any: any file, kept in this browser by its SHA-256.
  const gives = Object.entries(setup.storages).filter(([, st]) => st.given !== null && !st.ofSet);
  const givenBytes: Record<string, FileBytes> = {};
  for (const [name, st] of gives) {
    const given = game.gives?.[name] ?? await sameFile(all, st.sameForEveryGame, name);
    const bytes = given ? await store.get<FileBytes>(keyOf.setupFile(given.sha256)) : null;
    if (bytes) givenBytes[name] = bytes;
    const input = make('input', { type: 'file', hidden: true, multiple: true, dataset: { setupGiven: name } });
    input.onchange = async () => {
      const f = await chosenOne(input);
      if (!f) return;
      const gave = await keepGiven(all, setup, name, f);
      await store.put(keyOf.setupGame(o, setup.name), setup.storages[name].sameForEveryGame ? { ...game, gives: { ...game.gives, [name]: gave } } : { ...theirOwn(game), gives: { ...game.gives, [name]: gave }, disks: [] });
      await renderSetup();
    };
    files.push(make('li', { dataset: { kept: String(bytes !== null), given: name } },
      make('strong', {}, st.given!), playing && !st.sameForEveryGame && !st.optional ? ' — UGM serves this one, under the licence shown below; you can give another. ' : st.sameForEveryGame ? ' — the machine’s own, which you give once for every game; UGM never has it. ' : st.optional ? ' — if you have one; UGM never has it. ' : ' — any file you choose; UGM never has it. ',
      bytes && given ? make('span', { className: 'setup-kept' }, `Kept in this browser: ${given.file}, ${bytes.length} bytes, SHA-256 ${given.sha256.slice(0, 12)}…. `) : '',
      make('label', { className: 'button small' }, bytes ? 'Give another…' : 'Give it…', input)));
  }
  const ofSet = Object.entries(setup.storages).filter(([, st]) => st.ofSet);
  if (ofSet.length > 0) {
    const has = ofSet.every(([name]) => game.gives?.[name]);
    const input = make('input', { type: 'file', hidden: true, multiple: true, dataset: { setupGiven: 'set' } });
    input.onchange = () => void openChosen(input);
    files.push(make('li', { dataset: { kept: String(has), given: 'set' } }, make('strong', {}, ofSet[0][1].given!), ' — UGM knows the game by its ROMs, and never has them. ',
      has ? make('span', { className: 'setup-kept' }, `Kept in this browser${game.name ? `: ${game.name}` : ''}. `) : '',
      make('label', { className: 'button small' }, has ? 'Open another game…' : 'Open a game…', input)));
  }
  // The media that UGM serves and makes come with the page: nothing to supply.
  if (playing) files.push(servedItem(all, playing.served));
  const brought = [...new Set(Object.values(setup.storages).flatMap((st) => [st.served, st.boot, st.made, ...Object.values(st.writeMedia)]))].filter((id) => id !== null);
  for (const id of brought.filter((id) => id in all.served)) files.push(servedItem(all, id));
  const madeIds = brought.filter((id) => id in all.made);
  for (const id of madeIds) {
    const m = all.made[id];
    files.push(make('li', { dataset: { kept: 'true', made: id } }, make('strong', {}, m.name), ' — ', m.about, '. ', make('span', { className: 'setup-kept' }, 'UGM makes it; it comes with this page.')));
  }
  const folderInput = make('input', { type: 'file', hidden: true, multiple: true, dataset: { setupFolder: setup.name } });
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.onchange = async () => {
    const list = [...(folderInput.files ?? [])];
    if (list.length === 0) return;
    // A folder's files come with paths that start with the folder's own name.
    const paths = list.map((f) => f.webkitRelativePath || f.name);
    const folder = paths[0].includes('/') ? paths[0].split('/')[0] : '';
    const files = await Promise.all(list.map(async (f, i) => ({ path: folder ? paths[i].slice(folder.length + 1) : paths[i], bytes: new Uint8Array(await f.arrayBuffer()) })));
    await store.put(keyOf.setupGame(o, setup.name), { ...theirOwn(game), folder: folder || 'the folder', files });
    await renderSetup();
  };
  // An archive of the game's files serves as its folder: the files it holds, by their paths in it.
  const zipInput = make('input', { type: 'file', hidden: true, accept: ARCHIVES, dataset: { setupZip: setup.name } });
  zipInput.onchange = async () => {
    const file = zipInput.files?.[0];
    if (!file) return;
    let opened: { folder: string; files: FolderFile[] };
    try {
      opened = await folderOf(file.name, (await unarchived(file.name, (await readFile(file)).bytes)).files);
    } catch (e) {
      return fail(`${file.name} can't be opened: ${(e as Error).message}.`);
    }
    await store.put(keyOf.setupGame(o, setup.name), { ...theirOwn(game), ...opened });
    await renderSetup();
  };
  const usesFolder = Object.values(setup.storages).some((st) => st.folder);
  const { kept: onDisk, left } = folderFiles(game.files);
  const folderRow = !usesFolder ? [] : [make('p', { className: 'setup-folder' },
    make('label', { className: 'button small' }, game.files.length > 0 ? 'Open another folder…' : 'Open your game\'s folder…', folderInput), ' ',
    make('label', { className: 'button small' }, 'or a .zip or .lzh of its files…', zipInput), ' ',
    make('span', { id: 'setup-folder' }, game.files.length === 0 ? 'No folder yet.' :
      `${game.folder}: ${onDisk.length} ${onDisk.length === 1 ? 'file' : 'files'}${left.length > 0 ? `; left out, as DOS cannot name them: ${left.join(', ')}` : ''}.`))];
  const command = make('input', { id: 'setup-command', value: game.command, placeholder: 'none', autocomplete: 'off', spellcheck: false });
  // A game goes on with the disk that it left; the person can also start it with its files as they gave them.
  const wrote = o.game && (await Promise.all(o.info.save.filter((s) => s.changes && setup.storages[s.changes.of]?.folder).map((s) => store.has(keyOf.save(o, s.name))))).some(Boolean);
  // The programs of the folder, with those that the game's own installation has added, and of what is given, one press each.
  const disk = wrote ? await leftDisk(o, setup, o.game!.root) : null;
  const system = (path: string) => { const st = setup.storages[disk!.name]; return path in st.write || path in st.writeMedia; };
  const onIt = disk ? allFiles(disk.now).filter((f) => !system(f.path)) : onDisk;
  const programs = make('span', { className: 'setup-programs' }, ...(await programsOf(setup, onIt, givenBytes, game.folder)).slice(0, OFFERED).map((c) => {
    const b = make('button', { className: 'button small', textContent: c });
    b.onclick = () => { command.value = c; };
    return b;
  }));
  const commandRow = setup.command === null ? [] : [make('p', {}, make('label', { className: 'field setup-command' }, setup.command, command), programs)];
  // The setup's parameters: a choice for each, such as the television standard, set as the open root sets it.
  const current = rootValues(o.root);
  const parameters = Object.entries(setup.parameters).map(([k, p]) => {
    const sel = make('select', { dataset: { setupParameter: k } }, ...p.choices.map(([words, v]) => make('option', { value: String(v), textContent: words, selected: (current[k] ?? p.choices[0][1]) === v })));
    return { k, sel, row: make('p', { className: 'row' }, make('label', { className: 'field' }, p.label, sel)) };
  });
  const start = make('button', { id: 'setup-start', className: 'button small primary', textContent: 'Start', disabled: (await lacking(all, setup, game)).length > 0 });
  const begin = async (goesOn: boolean): Promise<void> => {
    const why = await startChosen(o, all, setup, { ...game, command: command.value.trim() }, goesOn);
    if (why !== null) fail(`It can't be set up: ${why}.`);
  };
  start.onclick = () => void begin(true);
  const anew = make('button', { id: 'setup-anew', className: 'button small quiet', textContent: 'Start with its files as they were', title: 'Forgets what the game wrote on its disk: its saved games and settings', hidden: !wrote });
  anew.onclick = () => void begin(false);
  // The description's setups: choosing one opens its first root, set up by it (setupOf).
  const choice = make('select', { id: 'setup-choice' }, ...all.setups.map((x) => make('option', { value: x.name, textContent: x.name, selected: x === setup })));
  choice.onchange = () => chooseSetup(o, all, choice.value, game);
  const choiceRow = all.setups.length < 2 ? [] : [make('p', { className: 'row' }, make('label', { className: 'field' }, 'Set up to play', choice))];
  // What the person does comes first: their folder, the command, any file they supply, and Start. What UGM brings
  // (served and made media, with their licences and sources) and how it fits together follow, named in the summary.
  // A file the person gives (a cartridge, say) is theirs, kept or not, so it stays with what they do.
  const needed = files.filter((li) => li.dataset.kept === 'false' || li.dataset.given !== undefined);
  const provided = files.filter((li) => !needed.includes(li));
  const names = provided.map((li) => li.querySelector('strong')?.textContent ?? '').filter((n) => n !== '');
  const details = make('details', { className: 'setup-details' },
    make('summary', {}, names.length > 0 ? `What UGM provides with this page: ${series(names)}, with their licences and sources` : 'How it works'),
    make('p', { className: 'note' }, setup.about), ...(provided.length > 0 ? [make('ul', { className: 'setup-files' }, ...provided)] : []));
  el('setup').replaceChildren(...choiceRow, ...parameters.map((x) => x.row), ...folderRow, ...commandRow,
    ...(needed.length > 0 ? [make('ul', { className: 'setup-files' }, ...needed)] : []), make('p', { className: 'row' }, start, anew), error, details);
  if (setupError !== null) fail(`It can't be set up: ${setupError}.`);
  await renderNeeds();
}

// The values that the setup panel now shows for the setup's parameters.
const chosenValues = (): Record<string, number> => Object.fromEntries([...el('setup').querySelectorAll<HTMLSelectElement>('select[data-setup-parameter]')].map((x) => [x.dataset.setupParameter!, Number(x.value)]));

// Starts the open machine with what the person chose for its setup. Returns why it cannot, or null.
async function startChosen(o: Opened, all: Setups, setup: Setup, chosen: SetupGame, goesOn = true): Promise<string | null> {
  await store.put(keyOf.setupGame(o, setup.name), chosen);
  // A version of a game stays one while the game is the same.
  const same = o.game && !o.game.play && gameFiles(setup, chosen).join() === o.game.files.join() ? versionOf(o.game) : null;
  return startSetup(o, all, setup, chosen, o.root, chosenValues(), goesOn, same);
}

// Opens the first root of another of the machine's setups, set up by it (setupOf). game: what the person gave for the one that
// is open.
function chooseSetup(o: Opened, all: Setups, name: string, game: SetupGame): void {
  const next = all.setups.find((x) => x.name === name);
  if (!next) return;
  void store.put(keyOf.setupChosen(all.machine), next.name);
  setupChosen = next.name;
  void (async () => {
    const root = rootWith(next, next.roots[0]);
    // A file given for this game is there for the other setup's storage of the same name.
    const place = { game: null, root };
    const other = await store.get<SetupGame>(keyOf.setupGame(place, next.name));
    const same = Object.fromEntries(Object.entries(game.gives ?? {}).filter(([name]) => next.storages[name]?.given));
    const more = game.disks?.length ? { disks: game.disks } : {};
    if (o.game && Object.keys(same).length > 0) await store.put(keyOf.setupGame(place, next.name), { folder: '', files: [], command: '', ...(other && theirOwn(other)), gives: { ...other?.gives, ...same }, ...more });
    if (o.game) history.replaceState(null, '', playAddress(all.machine));
    open(o.sources, o.label, root, o.content, null, o.lensFiles);
  })();
}

// The commands that a folder's files offer, and those on what is given for the setup's storages: a disk of files (FAT), or a
// disc (ISO 9660) in a drive that the setup names.
const OFFERED = 40; // how many are shown
async function programsOf(setup: Setup, folder: { path: string }[], given: Record<string, FileBytes>, game: string): Promise<string[]> {
  const files = await Promise.all(Object.entries(given).map(async ([name, bytes]) => {
    const { drive } = setup.storages[name];
    try {
      if (drive === null) return isLarge(bytes) ? [] : allFiles(bytes);
      const at = firstData(startOf(bytes));
      return (await isoFiles((n) => partOfFile(bytes, at(n), 2048))).map((path) => ({ path: `${drive}/${path}` }));
    } catch {
      return []; // no disk of files
    }
  }));
  return commandsOf([...folder, ...files.flat()], game);
}

// The machine with those of its setups first that lack nothing but a game, since the person has given their other files:
// of the setups that take a file equally, the first is the one to play it with (waysToPlay).
async function readyFirst(m: Machine): Promise<Machine> {
  if (!m.setups) return m;
  const all = m.setups;
  const ready = await Promise.all(all.setups.map(async (s) => (await lacking(all, s, null)).length === 0));
  return { ...m, setups: { ...all, setups: [...all.setups.filter((_, i) => ready[i]), ...all.setups.filter((_, i) => !ready[i])] } };
}

// What a setup still lacks before it can start, in plain words; with null for the game, what it lacks of the files that
// serve every game.
async function lacking(all: Setups, setup: Setup, chosen: SetupGame | null): Promise<string[]> {
  const out: string[] = [];
  for (const [name, st] of Object.entries(setup.storages)) {
    if (st.file !== null && !(await store.has(keyOf.setupFile(all.files[st.file].sha256)))) out.push(all.files[st.file].name);
    if (chosen === null && !st.sameForEveryGame) continue;
    const given = st.given === null ? null : chosen?.gives?.[name] ?? await sameFile(all, st.sameForEveryGame, name);
    if (st.given !== null && !st.optional && !(given && (await store.has(keyOf.setupFile(given.sha256))))) out.push(st.given);
  }
  if (Object.values(setup.storages).some((st) => st.folder) && chosen?.files.length === 0 && !gameStorages(setup).some((name) => chosen.gives?.[name])) out.push('your game\'s folder');
  return [...new Set(out)];
}

const sameFile = async (all: Setups, same: boolean, storage: string): Promise<Given | undefined> => (same ? store.get<Given>(keyOf.sameFile(all.machine, storage)) : undefined);

// Keeps a file that the person gave for a setup's storage, by its SHA-256.
async function keepGiven(all: Setups, setup: Setup, storage: string, f: OpenedFile): Promise<Given> {
  const given = { file: f.name.split(/[/\\]/).at(-1)!, sha256: (await printOf(f.name, f.bytes)).sha256 };
  await store.put(keyOf.setupFile(given.sha256), f.bytes);
  if (setup.storages[storage].sameForEveryGame) await store.put(keyOf.sameFile(all.machine, storage), given);
  return given;
}

// Starts a setup with what the person chose: opens the root that the setup's rules choose for the given file, or else
// `root`, with these values of its parameters, as a game of the person's own when they gave a file or a folder for it.
// goesOn: the game's disks are as it left them, and not as they first were. version: the version of the game to start, or
// null for the game as it is. Returns why it cannot, or null.
async function startSetup(from: { sources: Source[]; label: string; content: Content; lensFiles: Source[] }, all: Setups, setup: Setup, chosen: SetupGame, root: string, values: Record<string, number>, goesOn = true, version: Version | null = null): Promise<string | null> {
  // A game whose saves wait to be taken in, or whose play is watched, starts as it was played where they are from.
  const id = version?.id ?? await gameIdOf(all.machine, setup, chosen);
  const waiting = id === null ? undefined : await waitingFor(id);
  const was = waiting ? { ...waiting.game, command: waiting.command } : version?.as;
  const as = was && setupOfRoot(all, was.root, was.setup);
  if (as) {
    setup = as;
    root = was.root;
    values = rootValues(root);
    chosen = { ...chosen, command: was.command };
  }
  const [storage] = setup.rootBy.length > 0 && !as ? gameStorages(setup) : [];
  const ruled = storage === undefined ? undefined : chosen.gives?.[storage];
  if (ruled) {
    const bytes = (await store.get<FileBytes>(keyOf.setupFile(ruled.sha256)))!;
    const found = chooseRoot(setup, ruled.file, bytes);
    if (found === null) return `no kind of ${setup.name.replace(/^An? /, '')} this setup knows has a file like ${ruled.file} (${bytes.length} bytes)`;
    root = found;
  }
  root = rootWith(setup, root, values);
  await store.put(keyOf.setupChosen(all.machine), setup.name);
  setups = all;
  setupChosen = setup.name;
  if (version || (opened?.game && isVersion(opened.game))) startAs(version, root);
  const { game, fresh, last } = await shelve(all.machine, setup, chosen, root, version);
  await store.put(keyOf.setupGame({ game, root }, setup.name), chosen);
  address(game ? gameAddress(game) : playAddress(all.machine));
  open(from.sources, from.label, root, from.content, null, from.lensFiles, false, { game, fill: { all, setup, chosen, fresh, last: goesOn && !waiting ? last : null }, resume: waiting !== undefined });
  return null;
}

// The id of the game that the person's files are, or null when nothing of the setup is the person's. The files' content says
// which game it is, whatever their names are, so that it is the same in every browser.
async function gameIdOf(machine: string, setup: Setup, chosen: SetupGame): Promise<string | null> {
  const gives = gameStorages(setup).flatMap((name) => (chosen.gives?.[name] ? [[name, chosen.gives[name].sha256]] : []));
  const folder = Object.values(setup.storages).some((st) => st.folder) ? await Promise.all(chosen.files.map(async (f) => [f.path, (await printOf(f.path, f.bytes)).sha256])) : [];
  if (gives.length === 0 && folder.length === 0) return null;
  return sha256(new TextEncoder().encode(JSON.stringify([machine, gives.sort(), folder.sort()]))).slice(0, 32);
}

// The SHA-256 of each file that the person gave as the game.
const gameFiles = (setup: Setup, chosen: SetupGame): string[] => gameStorages(setup).flatMap((name) => chosen.gives?.[name]?.sha256 ?? []);

// Puts the game that the person's files are, or the version of it, among their games, or, when it is there, notes how it is
// played now.
async function shelve(machine: string, setup: Setup, chosen: SetupGame, root: string, version: Version | null): Promise<{ game: Game | null; fresh: boolean; last: string | null }> {
  const id = version?.id ?? await gameIdOf(machine, setup, chosen);
  if (id === null) return { game: null, fresh: false, last: null };
  const gives = gameStorages(setup).flatMap((name) => chosen.gives?.[name] ?? []);
  const folder = chosen.files;
  const was = await store.get<Game>(keyOf.game(id));
  const game: Game = { id, name: was?.name ?? chosen.name ?? (chosen.folder !== '' && folder.length > 0 ? gameName(chosen.folder) : chosen.disks?.length ? gameOfDisks(gives[0].file) : gameName(gives[0].file)), machine, setup: setup.name, root, files: gameFiles(setup, chosen), opened: Date.now(), ...(chosen.served === undefined ? {} : { served: chosen.served }), ...(version ? marksOf(version) : {}) };
  await store.put(keyOf.game(id), game);
  return { game, fresh: was === undefined, last: was?.root ?? null };
}

// The files that the person gave for a setup, by their ids and by the storages that they are for, and the names of these.
async function filesHeld(all: Setups, setup: Setup, chosen: SetupGame): Promise<{ supplied: Map<string, FileBytes>; given: Record<string, FileBytes>; names: Record<string, string> }> {
  const supplied = new Map<string, FileBytes>();
  const given: Record<string, FileBytes> = {};
  const names: Record<string, string> = {};
  for (const [name, st] of Object.entries(setup.storages)) {
    const bytes = st.file === null ? undefined : await store.get<FileBytes>(keyOf.setupFile(all.files[st.file].sha256));
    if (bytes) supplied.set(st.file!, bytes);
    const gave = st.given === null ? undefined : chosen.gives?.[name] ?? await sameFile(all, st.sameForEveryGame, name);
    const file = gave && await store.get<FileBytes>(keyOf.setupFile(gave.sha256));
    if (file) { given[name] = file; names[name] = gave.file; }
  }
  return { supplied, given, names };
}

// Makes the content of the setup's storages and keeps it as the open machine's. Returns why it cannot, or null.
async function fillStorages(o: Opened, { all, setup, chosen, fresh, last }: Fill): Promise<string | null> {
  const { supplied, given, names } = await filesHeld(all, setup, chosen);
  const left = last === null ? null : await leftDisk(o, setup, last);
  let made: Record<string, FileBytes>;
  try {
    made = await makeStorages(all, setup, (id) => supplied.get(id) ?? null, (id) => servedBytes(all, id), chosen.files, chosen.command, Object.fromEntries(o.info.media.map((m) => [m.name, m.bytes])), given, left ? { [left.name]: left.now } : {});
  } catch (e) {
    // What cannot be started is not one of the person's games.
    if (o.game && fresh) await forgetGame(o.game);
    o.game = null;
    return (e as Error).message;
  }
  // The first time a game is played, it takes the save that the machine kept while it held the same files.
  const before = { game: null, root: o.root };
  if (o.game && fresh && !o.game.play && !o.game.apart && Object.keys(given).length > 0) {
    const held = await Promise.all(Object.keys(given).map(async (name) => {
      const was = (await store.get<{ bytes: FileBytes }>(keyOf.media(before, name)))?.bytes;
      return sameBytes(was, made[name]);
    }));
    if (held.every(Boolean)) for (const x of o.info.save) {
      const was = await store.get<Uint8Array>(keyOf.save(before, x.name));
      if (was) await store.put(keyOf.save(o, x.name), was);
    }
  }
  for (const [name, bytes] of Object.entries(made)) {
    const st = setup.storages[name];
    const label = st.folder ? `${chosen.files.length > 0 ? `${chosen.folder}, ` : ''}${diskSummary(await whole(bytes)).files} files` : st.made !== null ? all.made[st.made].name : st.served !== null ? `${all.served[st.served].name} (${all.served[st.served].file.path})` : st.given !== null ? names[name] : all.files[st.file!].name + (st.entry ? ` (${st.entry})` : '');
    const written = [...Object.keys(st.write), ...Object.keys(st.writeMedia)];
    // A disk that the machine wrote on keeps that when the game is started again with it.
    if (o.info.media.some((m) => m.name === name && m.removable) && sameBytes((await store.get<Disk>(keyOf.media(o, name)))?.original, bytes)) continue;
    const file = written.length > 0 ? `${label} with ${written.join(', ')}` : label;
    const save = o.info.save.find((s) => s.changes?.of === name);
    if (save) await keepDisk(o, save, { file, bytes: await whole(bytes) }, left?.name === name ? left.was : null);
    else await store.put(keyOf.media(o, name), { file, bytes });
  }
  // A storage of the setup that it does not make this time keeps nothing from an earlier start.
  for (const name of Object.keys(setup.storages)) if (!(name in made)) await store.remove(keyOf.media(o, name));
  if (chosen.disks?.length) await addDisks(placeOfDisks(o), chosen.disks);
  return null;
}

// The disk of the game's folder as the machine left it when it last ran with the root `root`, when the machine keeps what it
// writes on it beside what the disk first held (src/ir.ts, `changes`): `was` is what it first held, null when `now`, of the
// same files, is a disk of another format.
type HeldDisk = { file: string; bytes: FileBytes };
async function leftDisk(o: Opened, setup: Setup, root: string): Promise<{ name: string; was: HeldDisk | null; now: Uint8Array } | null> {
  for (const s of o.info.save) {
    const name = s.changes?.of;
    if (name === undefined || !setup.storages[name]?.folder) continue;
    const was = await store.get<HeldDisk>(keyOf.media({ game: o.game, root }, name));
    if (!was) continue;
    const changes = await store.get<Uint8Array>(keyOf.save({ game: o.game, root }, s.name));
    const now = withChanges(await whole(was.bytes), changes ?? new Uint8Array(0), s.changes!);
    const same = sameFilesOn(o.info.media.find((m) => m.name === name)!.bytes, now);
    return { name, was: same === now ? was : null, now: same };
  }
  return null;
}

// Keeps a disk as what it first held (`was`) and what has changed since, or as it is now when that is none or most of what
// the machine has room for: then the save states that were made with what it held before keep that.
async function keepDisk(o: Opened, save: HostInfo['save'][number], now: { file: string; bytes: Uint8Array }, was: HeldDisk | null): Promise<void> {
  const key = keyOf.media(o, save.changes!.of);
  const changes = was && changesFrom(await whole(was.bytes), now.bytes, save.changes!);
  const on = was && changes && changes.length <= save.bytes / 2;
  const first = on ? was : { file: now.file, bytes: await keepable(now.bytes) };
  const before = await store.get<HeldDisk>(key);
  if (before && !sameBytes(before.bytes, first.bytes) && (await store.keys(within(o, 'state/'))).length > 0) await store.put(keyOf.before(o, (await printOf(before.file, before.bytes)).sha256), before);
  await store.put(key, first);
  if (on && changes.length > 0) await store.put(keyOf.save(o, save.name), changes);
  else await store.remove(keyOf.save(o, save.name));
}

// Items joined as a list in prose: "a", "a and b", "a, b, and c".
function series(items: string[]): string {
  return items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

// A time of the machine's, from its start.
const machineTime = (tick: number, clock: { num: bigint; den: bigint }): string => {
  const s = Math.floor((tick * Number(clock.den)) / Number(clock.num));
  return `${Math.floor(s / 3600) > 0 ? `${Math.floor(s / 3600)} h ` : ''}${s >= 60 ? `${Math.floor(s / 60) % 60} min ` : ''}${s % 60} s`;
};
async function renderStates(): Promise<void> {
  const o = opened;
  if (!o) return;
  const prefix = keyOf.states(o, o.design);
  const list = el('states');
  const items: HTMLLIElement[] = [];
  // The newest first.
  for (const k of (await store.keys(prefix)).sort().reverse()) {
    const kept = await store.get<Kept>(k);
    if (!kept) continue;
    const restore = make('button', { textContent: 'Restore', className: 'button small' });
    restore.onclick = async () => post({ t: 'restore', state: kept.state, media: await mediaOf(o, kept.state) });
    const remove = make('button', { textContent: 'Delete', className: 'button small quiet' });
    remove.onclick = () => void store.remove(k).then(renderStates);
    const picture = make('canvas', { width: 0, height: 0 });
    if (kept.picture) void showPicture(picture, kept.picture);
    const clock = o.info.clock;
    items.push(make('li', { title: `tick ${kept.state.tick}, state ${kept.state.hash}` }, picture,
      make('span', { className: 'state-meta' }, make('strong', { className: 'state-tick' }, new Date(kept.saved).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })), make('br', {}),
        clock ? `${machineTime(kept.state.tick, clock)} after the start` : `tick ${kept.state.tick}`),
      make('span', { className: 'state-actions' }, restore, ' ', remove)));
  }
  if (items.length > list.children.length) el<HTMLDetailsElement>('states-panel').open = true;
  list.replaceChildren(...items);
  // A save state is of the exact machine that it was made on, which a newer UGM or another choice in the setup changes.
  const others = o.game ? (await store.keys(within(o, 'state/'))).length - items.length : 0;
  el('states-other').hidden = others === 0;
  el('states-other').textContent = `${others} more ${others === 1 ? 'save state was' : 'save states were'} made with another version of UGM or with other options of the machine, and can’t be opened with these.`;
}

// ----- input -----------------------------------------------------------------------------------------------------

// ----- touch: controls on the screen --------------------------------------------------------------------------------

// Whether the person plays by touch: a screen whose main pointer is a finger, or a touch seen on this page.
const coarse = matchMedia('(pointer: coarse)');
const wide = matchMedia('(orientation: landscape) and (max-height: 560px)'); // as in style.css
const narrow = matchMedia('(max-width: 1099.98px)'); // as in style.css: too narrow for the game to be beside its panels
const playByTouch = (on: boolean) => document.body.classList.toggle('touch', on);
playByTouch(coarse.matches);
coarse.addEventListener('change', () => playByTouch(coarse.matches));
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' && !document.body.classList.contains('touch')) {
    playByTouch(true);
    refit();
  }
}, { capture: true });

// The direction pad, the buttons and the machine's keyboard on the screen (touch.ts).
const touch = new Touch({
  hold: (bits) => controls?.touch(bits),
  keep: async (named) => {
    if (!opened) return;
    if (named) await store.put(keyOf.touch(opened), named);
    else await store.remove(keyOf.touch(opened));
  },
  laidOut: () => { refit(); seatGamepads(); },
});

// Typing on a keyboard that says what was typed and has no key-ups, such as a phone's: each character is a tap.
const typeBox = el<HTMLInputElement>('type');
const typeAll = (text: string) => {
  for (const ch of text) controls?.tap(ch === '\n' ? 'Enter' : ch);
};
typeBox.addEventListener('beforeinput', (e) => {
  if (e.inputType === 'insertText' && e.data) {
    e.preventDefault();
    typeAll(e.data);
  } else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
    e.preventDefault();
    controls?.tap('Enter');
  } else if (e.inputType.startsWith('deleteContent')) {
    e.preventDefault();
    controls?.tap('Backspace');
  }
});
// What a keyboard composed (a word, say) arrives without a cancellable beforeinput.
typeBox.addEventListener('input', (e) => {
  if ((e as InputEvent).isComposing || typeBox.value === '') return;
  typeAll(typeBox.value);
  typeBox.value = '';
});
typeBox.addEventListener('compositionend', () => {
  typeAll(typeBox.value);
  typeBox.value = '';
});
typeBox.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === 'Backspace') {
    e.preventDefault();
    controls?.tap(e.key);
  }
});
const showKeyboard = () => {
  typeBox.focus({ preventScroll: true });
  bringGame(true);
};
// The machine's own keyboard, whose keys can be held; for a machine that is only typed at, the keyboard of the person's device.
el('keyboard').onclick = () => {
  if (!touch.keyed) return showKeyboard();
  overPanels(() => {
    showPadOverPanels(false);
    touch.showKeys(!touch.keysShown);
  });
  bringGame(touch.keysShown); // on a phone, there is room for the whole keyboard when the picture is at the top
};
el('keys-type').onclick = showKeyboard;
// The pad's controls, where the game is at the top of a narrow window, above the panels that change it or look inside it: they
// are away until the person asks for them, to give the panels their room (style.css).
function showPadOverPanels(on: boolean): void {
  touch.releaseAll();
  document.body.classList.toggle('pad-shown', on);
  el('pad-toggle').setAttribute('aria-pressed', String(on));
}
el('pad-toggle').onclick = () => overPanels(() => {
  const on = touch.keysShown || !document.body.classList.contains('pad-shown');
  if (touch.keysShown) touch.showKeys(false);
  showPadOverPanels(on);
});
// Changes what the game shows above its panels. The panels move down below it, so that what the person was at stays in sight,
// and back up when it goes. A browser that keeps what is in sight where it is as the page grows above it would have the
// game cover it instead.
function overPanels(change: () => void): void {
  const page = document.documentElement;
  page.style.overflowAnchor = 'none';
  change();
  refit();
  requestAnimationFrame(() => requestAnimationFrame(() => page.style.removeProperty('overflow-anchor')));
}
// On a machine that is only typed at, a tap on its picture is for typing too.
el('screens').addEventListener('click', () => {
  if (document.body.classList.contains('touch') && opened && opened.info.keyboard.length > 0 && !touch.keyed) showKeyboard();
});

// ----- full screen -------------------------------------------------------------------------------------------------

let allKeys = false; // whether the browser gives the page every key (the Keyboard Lock API, which not every browser has)
const keysOf = (n: Navigator) => (n as Navigator & { keyboard?: { lock(): Promise<void>; unlock(): void } }).keyboard;

// Full screen is the play area alone, filling the window; where the browser can, the window fills the display too.
function setFullScreen(on: boolean): void {
  document.body.classList.toggle('immersive', on);
  el('fullscreen').setAttribute('aria-pressed', String(on));
  const play = el('play');
  // On a machine that has a keyboard, Escape and the other keys that a browser takes for itself go to the machine, where
  // the browser can do that; holding Escape then leaves full screen.
  if (on && !document.fullscreenElement && play.requestFullscreen) {
    play.requestFullscreen({ navigationUI: 'hide' })
      .then(async () => { if (opened && opened.info.keyboard.length > 0) { await keysOf(navigator)?.lock(); allKeys = document.fullscreenElement !== null; } }).catch(() => {});
  }
  if (!on) {
    allKeys = false;
    keysOf(navigator)?.unlock();
  }
  if (!on && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  refit();
}
el('fullscreen').onclick = () => setFullScreen(!document.body.classList.contains('immersive'));
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && document.body.classList.contains('immersive')) setFullScreen(false);
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !allKeys && document.body.classList.contains('immersive')) setFullScreen(false);
});

// ----- gamepads ----------------------------------------------------------------------------------------------------

// The gamepads (gamepads.ts), and the one whose buttons the page names: of those in use, the one that plays the first seat,
// and of two that play the same, the last used; null: the person plays with keys or by touch.
let playedWith: Gamepad | null = null;
const gamepads = new Gamepads((g, joined) => {
  const place = (x: Gamepad) => gamepads.seatOf(x, controls?.seats.length ?? 0) ?? Infinity;
  if (playedWith === null || (playedWith.index !== g.index && place(g) <= place(playedWith))) {
    playedWith = g;
    touch.putAway(true);
    renderHint();
  }
  if (!joined) return;
  renderBindings();
  const seat = seatOfGamepad(g);
  if (seat && seat !== controls!.seats[0]) say(`${gamepadName(g.id)} plays ${seat.name}. Change this under Controls.`);
});
const seatOfGamepad = (g: Gamepad): Seat | null => controls?.seats[gamepads.seatOf(g, controls.seats.length) ?? -1] ?? null;
let padsPlayed: Pad[] | null = null; // the pads that the gamepads play, or null while this person only watches
let padChosen: Chosen = {};
// The control whose gamepad button the person is choosing. ready: none has been held since they began.
let choosingPad: { seat: Seat; assigned: Assigned; ready: boolean } | null = null;

// Gives the gamepads the controls that the game has now.
function seatGamepads(): void {
  if (!controls || !opened) return;
  const { info } = opened;
  const port = (name: string) => ({ name, width: info.inputs.find((i) => i.name === name)!.width });
  controls.seats = padsPlayed ? seatsOf(info, padsPlayed, touch.layout, padChosen, (s) => ({ x: port(s.x), y: port(s.y) })) : [];
  choosingPad = null;
  renderBindings();
}

function pollGamepads(): void {
  const held = gamepads.look();
  if (!choosingPad) return controls?.poll();
  if (!held) choosingPad.ready = true;
  else if (choosingPad.ready) {
    padChosen = choose(padChosen, choosingPad.seat, choosingPad.assigned, held.on);
    if (opened && !together.plan) void store.put(keyOf.gamepad(opened.root), padChosen);
    seatGamepads();
  }
}

// The person plays by other means than a gamepad again.
function leaveGamepad(): void {
  if (playedWith === null) return;
  playedWith = null;
  touch.putAway(false);
  renderHint();
}
el('screens').addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') leaveGamepad(); });

for (const type of ['gamepadconnected', 'gamepaddisconnected'] as const) window.addEventListener(type, (e) => {
  if (type === 'gamepaddisconnected' && e.gamepad.index === playedWith?.index) leaveGamepad();
  gamepads.look();
  renderBindings();
});

// ----- keys --------------------------------------------------------------------------------------------------------

const bindingOf = (bit: string): Binding | undefined => controls?.bindings.find((x) => `${x.port}/${x.bit}` === bit);
// The key that sets a control: the one that types its character, or the one at its place, or the one bound to it.
function keyFor(c: Control): string {
  const b = bindingOf(c.bits[0]);
  if (b && b.key === null && b.char == null && !b.places) return '—';
  return b?.keyChosen && b.key ? keyName(b.key) : b?.char != null && b.char > 32 && b.char !== 127 ? c.label : keyName(b?.places?.find((x) => x === c.press) ?? b?.places?.[0] ?? b?.key ?? c.label);
}

// What the keys do, or the buttons of the gamepad that the person plays with: those that UGM says a game it serves is played
// with, else those of the pad that the person holds: those of the directions together, then each button's and its label.
function renderHint(): void {
  const hint = el('hint');
  const bindings = controls?.bindings ?? [];
  const kbd = (name: string, bits: string[] = []) => make('kbd', { dataset: { bits: bits.join(' ') } }, name);
  const items: HTMLElement[] = [];
  const seat = playedWith && seatOfGamepad(playedWith);
  if (seat) {
    const on = seat.assigned.filter((a) => a.on.length > 0);
    const directions = on.filter((a) => a.direction !== null);
    const moves = directions.map((a) => a.on[0]);
    const cross = moves.every((c) => c.kind === 'button' && c.index >= 12 && c.index <= 15);
    if (moves.length > 0) items.push(make('span', {}, ...(cross ? [kbd('D-pad')] : directions.map((a) => kbd(padName(a.on[0], playedWith), a.control.bits))), ' Move'));
    for (const a of on.filter((x) => x.direction === null)) items.push(make('span', {}, kbd(padName(a.on[0], playedWith), a.control.bits), ` ${a.control.does ?? a.control.label}`));
    if (document.body.classList.contains('touch')) items.push(make('span', {}, 'Touch the picture to have the buttons on the screen again'));
  } else if (touch.games && opened) {
    const given = layoutOf(opened.info, touch.pad, touch.games);
    const moves = given.directions ? DIRECTIONS.flatMap((d) => given.directions![d] ?? []) : [];
    if (moves.length > 0) items.push(make('span', {}, ...moves.map((c) => kbd(keyFor(c), c.bits)), ' Move'));
    for (const c of given.buttons) items.push(make('span', {}, kbd(keyFor(c), c.bits), ` ${c.does}`));
  } else {
    const labelled = bindings.filter((b) => b.label !== undefined && b.key !== null && b.port === touch.pad?.input);
    const directions = new Set<string>(DIRECTIONS.map((d) => d[0].toUpperCase() + d.slice(1)));
    const moves = labelled.filter((b) => directions.has(b.label!));
    const presses = labelled.filter((b) => !directions.has(b.label!));
    if (moves.length > 0) items.push(make('span', {}, ...moves.map((b) => kbd(keyName(b.key!), [`${b.port}/${b.bit}`])), ' Move'));
    for (const b of presses) items.push(make('span', {}, kbd(keyName(b.key!), [`${b.port}/${b.bit}`]), ` ${b.label}`));
  }
  // A mouse of the machine's own takes the page's (buildPointers).
  if (opened?.info.pointers.some((p) => p.x === null)) items.push(make('span', {}, 'Click the picture to use the mouse,'), make('span', {}, kbd(keyName('Escape')), ' to let it go'));
  hint.replaceChildren(...items);
  hint.hidden = items.length === 0;
  renderStaying();
}

// The gamepads that are connected, and where there is more than one to choose from, what each plays.
function renderGamepads(seats: Seat[]): void {
  const all = connected();
  el('gamepads-none').hidden = all.length > 0 || seats.length === 0;
  el('gamepads').hidden = all.length === 0;
  el('gamepads').replaceChildren(...all.map((g) => {
    const row = make('li', {}, make('span', {}, gamepadName(g.id)));
    if (seats.length > 1) {
      const at = gamepads.seatOf(g, seats.length);
      const place = make('select', { ariaLabel: `What ${gamepadName(g.id)} plays` }, ...(at === null ? [make('option', { value: '' }, 'nothing yet')] : []), ...seats.map((s, k) => make('option', { value: String(k) }, s.name)));
      place.value = String(at ?? '');
      place.onchange = () => {
        gamepads.setSeat(g, Number(place.value));
        renderBindings();
      };
      row.append(make('label', { className: 'field' }, 'plays ', place));
    }
    return row;
  }));
}

// The controls that are listed: those of the game, for each person who can play, and every bit that a key sets.
function renderBindings(): void {
  const c = controls;
  if (!c || !opened) return;
  const root = opened.root;
  const keyButton = (b: Binding, says: string, name = b.label ?? `${b.port} ${b.bit}`): HTMLButtonElement => {
    const key = make('button', { textContent: says, className: 'button small', ariaLabel: `${name} on the keyboard: ${says}` });
    key.onclick = () => {
      key.textContent = 'press a key…';
      key.ariaLabel = null;
      c.bindNext(b, () => {
        void store.put(keyOf.bindings(root), c.bindings);
        renderBindings();
      });
    };
    return key;
  };
  renderGamepads(c.seats);
  const gamepadOf = (k: number): Gamepad | null => connected().find((g) => gamepads.seatOf(g, c.seats.length) === k) ?? null;
  el('controls-list').replaceChildren(...c.seats.filter((s) => s.assigned.length > 0).map((seat) => {
    const g = gamepadOf(c.seats.indexOf(seat));
    const table = make('table', {}, make('thead', {}, make('tr', {}, make('th', {}, c.seats.length > 1 ? seat.name : 'Control'), make('th', {}, 'Key'), make('th', {}, 'Gamepad'), make('th', {}, 'A press lasts'))),
      make('tbody', {}, ...seat.assigned.map((a) => {
        const { control, direction } = a;
        const b = bindingOf(control.bits[0]);
        const pad = make('button', { textContent: a.on.map((x) => padName(x, g)).join(' · ') || '—', className: 'button small' });
        pad.onclick = () => {
          pad.textContent = 'press a gamepad button…';
          pad.ariaLabel = null;
          choosingPad = { seat, assigned: a, ready: false };
        };
        const name = direction ? direction[0].toUpperCase() + direction.slice(1) : control.does ?? control.label;
        pad.ariaLabel = `${name} on a gamepad: ${pad.textContent}`;
        return make('tr', { dataset: { bits: control.bits.join(' ') } }, make('td', {}, name), make('td', {}, b && control.bits.length === 1 ? keyButton(b, keyFor(control), name) : keyFor(control)), make('td', {}, pad), make('td', {}, pressChoice(control, name)));
      })));
    return make('div', { className: 'scroll' }, table);
  }));
  el('controls-choose').hidden = !touch.keyed;
  el('bindings').querySelector('tbody')!.replaceChildren(...c.bindings.map((b) => {
    const held = make('td', { className: 'num' });
    held.dataset.port = b.port;
    held.dataset.bit = String(b.bit);
    return make('tr', {}, make('td', {}, b.label ?? ''), make('td', {}, b.port), make('td', { className: 'num' }, String(b.bit)), make('td', {}, keyButton(b, describeKey(b))), held);
  }));
  renderHeld();
  renderHint();
}

// What one press of a control does in this game, for the person to choose (controls.ts, Press).
const PRESSES: { words: string; press: Press }[] = [
  { words: 'as long as you hold it', press: { stays: false, repeats: false } },
  { words: 'until you press it again', press: { stays: true, repeats: false } },
  { words: 'as long as you hold it, repeating', press: { stays: false, repeats: true } },
  { words: 'until you press it again, repeating', press: { stays: true, repeats: true } },
];
function pressChoice(c: Control, name: string): HTMLSelectElement {
  const list = make('select', { ariaLabel: `How long a press of ${name} lasts` }, ...PRESSES.map(({ words }, k) => make('option', { value: String(k) }, words)));
  const now = controls!.presses[c.bits[0]];
  list.value = String(Math.max(0, PRESSES.findIndex(({ press }) => press.stays === now?.stays && press.repeats === now?.repeats)));
  list.onchange = () => {
    const { press } = PRESSES[Number(list.value)];
    const others = Object.entries(controls!.presses).filter(([bit]) => !c.bits.includes(bit));
    controls!.setPresses(Object.fromEntries([...others, ...(press.stays || press.repeats ? c.bits.map((bit) => [bit, press] as const) : [])]));
    if (opened && !together.plan) void store.put(keyOf.presses(opened), controls!.presses);
    list.blur(); // the keys are the game's again
  };
  return list;
}

// Marks the controls that stay held until the person presses them again, on the screen's buttons and among the keys below the picture.
function renderStaying(): void {
  const stays = (bits: string[]) => bits.length > 0 && bits.every((b) => controls!.stays(b));
  touch.showStaying(stays);
  for (const k of el('hint').querySelectorAll<HTMLElement>('kbd[data-bits]')) k.classList.toggle('stays', stays(k.dataset.bits!.split(' ').filter(Boolean)));
}

function renderHeld(): void {
  const isHeld = (port: string, bit: number) => ((controls!.value(port) >> BigInt(bit)) & 1n) === 1n;
  for (const td of el('bindings').querySelectorAll<HTMLElement>('td[data-port]')) td.textContent = isHeld(td.dataset.port!, Number(td.dataset.bit)) ? '1' : '0';
  for (const tr of el('controls-list').querySelectorAll<HTMLElement>('tr[data-bits]')) {
    tr.classList.toggle('held', tr.dataset.bits!.split(' ').every((b) => isHeld(b.slice(0, b.lastIndexOf('/')), Number(b.slice(b.lastIndexOf('/') + 1)))));
  }
}

const typing = (t: EventTarget | null) => (t instanceof Element && t.closest('dialog') !== null) || t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
// A control of the page that the person came to with the Tab key has Enter and Space, which press it, until they press a key
// that the machine takes or point at something: then every key is the machine's again.
let byTab = false;
window.addEventListener('pointerdown', () => { byTab = false; }, true);
// A part of the page that scrolls has the keys that scroll it, in the same way.
const pressesControl = (e: KeyboardEvent): boolean => byTab && e.target instanceof Element && (['Enter', 'NumpadEnter', 'Space'].includes(e.code) ? e.target.matches('button, a[href], summary, label')
  : /^(Arrow.*|Page.*|Home|End)$/.test(e.code) && e.target.matches('.scroll, pre, .telling-text'));
// A label that is a button (dom.ts) is pressed as one.
document.addEventListener('keydown', (e) => {
  if (e.repeat || !['Enter', ' '].includes(e.key) || !(e.target instanceof HTMLLabelElement)) return;
  e.preventDefault();
  e.target.click();
});
window.addEventListener('keydown', (e) => {
  resumeSound();
  if (e.code === 'Tab') byTab = true;
  if (choosingPad && e.code === 'Escape') return seatGamepads();
  if (typing(e.target) || pressesControl(e)) return;
  // A key typed with Control, Alt or Meta is a shortcut of the browser, not a character; with AltGr, a character.
  const shortcut = (e.ctrlKey || e.altKey || e.metaKey) && !e.getModifierState('AltGraph');
  if (shortcut && e.code === 'KeyC' && telling.selected) return; // copies what the person selected of the game's words
  if (!controls?.keyDown(e.code, shortcut ? '' : e.key)) return;
  e.preventDefault();
  leaveGamepad();
  if (byTab && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  byTab = false;
});
window.addEventListener('keyup', (e) => {
  if (controls?.keyUp(e.code)) e.preventDefault();
});
window.addEventListener('blur', () => {
  touch.releaseAll();
  controls?.releaseAll();
});
// A browser lets a page sound once the person has done something in it, which a mouse does as it goes down on the page and a
// finger only as it leaves it.
for (const done of ['pointerdown', 'pointerup', 'touchend']) window.addEventListener(done, resumeSound, true);
const pollPads = () => {
  pollGamepads();
  requestAnimationFrame(pollPads);
};
requestAnimationFrame(pollPads);

// ----- playing together ------------------------------------------------------------------------------------------

// The room this browser is in (web/together.ts), and what it knows of the game played in it. The browser that opens a
// room says what its game is (hello), learns which browsers run the same (answers), and starts the game for them
// (plan); the others answer it and follow.
let room: Room | null = null;
// The code of a room that the page's address asks the person to join (a link that the opener gives).
const roomAsked = new URLSearchParams(location.search).get('room');
const together = {
  opener: false,
  hello: null as Extract<PeerMessage, { t: 'hello' }> | null, // the opener's, as a browser that joined has it
  from: '', // the opener's id, as a browser that joined has it
  peers: [] as string[],
  answers: new Map<string, { manifest: Manifest } | { why: string }>(),
  rtt: new Map<string, number>(),
  plan: null as StartPlan | null,
  seat: null as number | null,
  status: null as { turn: number; waitingFor: number[]; diverged: { turn: number } | null } | null,
  note: '',
  // Messages of a game that this browser has not started yet: another browser can start it, and send them, before the
  // opener's word that it starts reaches this one.
  early: new Map<string, PeerMessage[]>(),
  manifestAsked: [] as ((m: Extract<FromRunner, { t: 'room-manifest' }>) => void)[],
};

const askManifest = () => new Promise<Extract<FromRunner, { t: 'room-manifest' }>>((ok) => {
  together.manifestAsked.push(ok);
  post({ t: 'room-manifest' });
});

const player = (seat: number | null) => (seat === null ? 'watching' : `player ${seat + 1}`);

function renderTogether(): void {
  disks.refresh();
  el('together-idle').hidden = room !== null;
  el('together-room').hidden = room === null;
  el('together-shown').textContent = room?.code ?? '';
  const link = el<HTMLAnchorElement>('together-link');
  link.hidden = !room || !together.opener || !setups;
  if (room && setups) link.href = `${location.origin}${location.pathname}${playAddress(setups.machine)}&room=${room.code}`;
  const start = el<HTMLButtonElement>('together-start');
  start.hidden = !together.opener;
  start.textContent = together.plan ? 'Start again together' : 'Start together';
  start.disabled = ![...together.answers.values()].some((a) => 'manifest' in a);
  const people: HTMLElement[] = [];
  if (room) {
    const seatOf = together.plan?.seatOf ?? {};
    people.push(make('li', {}, `You${together.opener ? ', who opened the room' : ''}${together.plan ? ` · ${player(seatOf[room.id] ?? null)}` : ''}`));
    for (const id of together.peers) {
      const answer = together.answers.get(id);
      const rtt = together.rtt.get(id);
      const what = id === together.from ? 'The browser that opened the room' : `A browser (${id.slice(0, 4)})`;
      const state = together.opener ? (answer === undefined ? 'checking its game…' : 'manifest' in answer ? 'runs the same game' : `can't play: ${answer.why}`) : '';
      const li = make('li', {}, [what, state, together.plan ? player(seatOf[id] ?? null) : '', rtt === undefined ? '' : `${Math.round(rtt)} ms there and back`].filter(Boolean).join(' · '));
      li.dataset.peer = id;
      people.push(li);
    }
  }
  el('together-people').replaceChildren(...people);
  const st = together.status;
  let line = together.note;
  if (st && together.plan) {
    const seats = together.plan.seats;
    line = st.diverged ? `The browsers' games differ from turn ${st.diverged.turn}, so the game has stopped. Start again together to play on.`
      : `Playing together as ${player(together.seat)} of ${seats} · turn ${st.turn}${st.waitingFor.length > 0 ? ` · waiting for ${st.waitingFor.map(player).join(', ')}` : ''}`;
    el('together-status').dataset.turn = String(st.turn);
    el('together-status').dataset.diverged = String(st.diverged !== null);
  }
  el('together-status').textContent = line;
}

function enterRoom(code: string, as: 'open' | 'join'): void {
  if (room) return;
  together.early.clear();
  Object.assign(together, { opener: as === 'open', hello: null, from: '', peers: [], plan: null, seat: null, status: null, note: as === 'open' ? 'Waiting for others to join. Give them the room code.' : 'Joining…' });
  together.answers.clear();
  together.rtt.clear();
  room = new Room(code, as, {
    welcome: () => {
      if (!together.opener) together.note = 'In the room. Waiting for the browser that opened it.';
      renderTogether();
    },
    peers: (ids) => {
      const fresh = ids.filter((id) => !together.peers.includes(id));
      together.peers = ids;
      for (const id of [...together.answers.keys()]) if (!ids.includes(id)) together.answers.delete(id);
      if (together.opener) for (const id of fresh) void greet(id);
      for (const id of fresh) room?.send(id, { t: 'ping', at: performance.now() });
      renderTogether();
    },
    message: (from, m) => void heard(from, m),
    closed: (why) => {
      const playing = together.plan !== null;
      room = null;
      Object.assign(together, { opener: false, hello: null, from: '', peers: [], plan: null, seat: null, status: null, note: `Out of the room: ${why}.` });
      if (playing) {
        post({ t: 'room-end' });
        if (opened) void bindControls(opened.info, opened.root);
      }
      renderTogether();
    },
  });
  renderTogether();
}

// The opener tells a browser that has connected what the room's game is.
async function greet(id: string): Promise<void> {
  const r = await askManifest();
  if (!room) return;
  if (!r.manifest) {
    together.note = `This game can't be played together: ${r.why}.`;
    return renderTogether();
  }
  room.send(id, { t: 'hello', manifest: r.manifest, machine: setups?.machine ?? null, setup: setupChosen, ...(opened?.game?.served === undefined ? {} : { play: opened.game.served }) });
}

async function heard(from: string, m: PeerMessage): Promise<void> {
  if (!room) return;
  switch (m.t) {
    case 'ping':
      return room.send(from, { t: 'pong', at: m.at });
    case 'pong':
      together.rtt.set(from, performance.now() - m.at);
      return renderTogether();
    case 'hello':
      if (together.opener) return;
      together.hello = m;
      together.from = from;
      return answerHello();
    case 'ready':
    case 'unready':
      if (!together.opener) return;
      together.answers.set(from, m.t === 'ready' ? { manifest: m.manifest } : { why: m.why });
      return renderTogether();
    case 'start':
      if (together.opener || from !== together.from) return;
      return play(m.plan, m.plan.seatOf[room.id] ?? null);
    case 'play':
      if (together.plan?.game === m.game) post({ t: 'room-in', message: m.message });
      else if (together.early.size < 4 || together.early.has(m.game)) together.early.set(m.game, [...(together.early.get(m.game) ?? []), m]);
      return;
  }
}

// A browser that joined compares what it runs with the room's game: when the page runs another of the site's machines,
// it opens the room's, with the room's setup, and compares again once it is open (onOpened).
async function answerHello(): Promise<void> {
  const hello = together.hello!;
  const mine = await askManifest();
  if (!room || together.hello !== hello) return;
  const why = mine.manifest ? mismatch(mine.manifest, hello.manifest) : mine.why;
  const listing = hello.machine === null ? undefined : listingOf(hello.machine);
  const sameDescription = mine.manifest && mine.manifest.description.root === hello.manifest.description.root && mine.manifest.description.sources === hello.manifest.description.sources;
  if (why !== null && !sameDescription && listing && opened?.root !== hello.manifest.description.root) {
    together.note = `Opening the room's game, ${listing.about.name}…`;
    renderTogether();
    const game = listing.games.find((g) => g.id === hello.play);
    if (game) return playServed(listing, game, { ...game.values, ...rootValues(hello.manifest.description.root) });
    const [m, all] = await Promise.all([describedOf(listing), setupsOf(listing)]);
    if (!room || together.hello !== hello) return;
    setups = all;
    setupChosen = hello.setup;
    if (setups && hello.setup) await store.put(keyOf.setupChosen(setups.machine), hello.setup);
    open(m.sources, m.about.name, hello.manifest.description.root, m.content, m.roots, m.lenses ? [m.lenses] : []);
    return;
  }
  together.note = why === null ? 'Ready: this page runs the room\'s game. Waiting for the browser that opened the room to start it.'
    : `This page can't play the room's game yet: ${why}. Set it up below to match, and this page checks again.`;
  room.send(together.from, why === null ? { t: 'ready', manifest: mine.manifest! } : { t: 'unready', why });
  renderTogether();
}

// The game starts, or starts again, for this browser: from the first tick, in lockstep with the others, the person's
// keys and controls driving the pad of this browser's seat.
function play(plan: StartPlan, seat: number | null): void {
  if (!opened) return;
  together.plan = plan;
  together.seat = seat;
  together.note = '';
  const info = opened.info;
  post({ t: 'room-start', plan: { seats: plan.seats, seat, turnTicks: plan.turnTicks, delay: plan.delay, digestEvery: plan.digestEvery } });
  for (const e of together.early.get(plan.game) ?? []) if (e.t === 'play') post({ t: 'room-in', message: e.message });
  together.early.clear();
  const seated = (pads: Pad[]) => (seat !== null && seat < pads.length ? [pads[seat], ...pads.filter((_, k) => k !== seat)] : pads);
  const pads = seated(padsOf(info));
  padChosen = {};
  // Every gamepad here plays this browser's seat.
  // A press of a control of this pad does what the person chose for the control of that name on the first.
  const chosen = controls?.presses ?? {};
  const [first, mine] = [padsOf(info), pads].map(([pad]) => (pad ? controlsOf(padLayout(pad)) : []));
  const presses = Object.fromEntries(first.flatMap((c) => mine.filter((m) => m.press === c.press && c.bits[0] in chosen).map((m) => [m.bits[0], chosen[c.bits[0]]])));
  useControls(info, labelled(defaultBindings(bitInputs(info), info.keyboard, seated(info.pads), info.places), pads), pads.slice(0, 1), presses, seat === 0 ? touch : undefined, seat !== null);
  renderTogether();
}

el('together-open').onclick = () => enterRoom(newCode(), 'open');
el('together-join').onclick = () => {
  const code = el<HTMLInputElement>('together-code').value.trim().toUpperCase();
  if (code) enterRoom(code, 'join');
};
el('together-leave').onclick = () => room?.leave();
el('together-start').onclick = async () => {
  if (!room || !opened) return;
  const r = await askManifest();
  if (!r.manifest) return;
  const ready = together.peers.filter((id) => { const a = together.answers.get(id); return a && 'manifest' in a && mismatch(a.manifest, r.manifest!) === null; });
  // A seat for this browser and for each browser that runs the same game, as many as the game has pads; any more watch.
  const seated = [room.id, ...ready].slice(0, Math.max(1, opened.info.pads.length));
  const turnMs = 1000 / TURNS_PER_SECOND;
  const slowest = Math.max(0, ...ready.map((id) => together.rtt.get(id) ?? 0));
  const plan: StartPlan = {
    game: newCode(),
    seats: seated.length,
    seatOf: Object.fromEntries(seated.map((id, k) => [id, k])),
    turnTicks: r.manifest.turnTicks,
    // Inputs take effect after the time a message takes one way, and a turn more for the time a turn takes to run.
    delay: Math.ceil(slowest / 2 / turnMs) + 1,
    // The browsers compare digests at most once a second, and so that making them takes about a hundredth of the time.
    digestEvery: Math.max(TURNS_PER_SECOND, Math.ceil(r.digestMs / (turnMs / 100))),
  };
  room.broadcast({ t: 'start', plan });
  play(plan, 0);
};
if (roomAsked) {
  el<HTMLInputElement>('together-code').value = roomAsked.toUpperCase();
  openPanel('together-panel');
}

// ----- the drawing ---------------------------------------------------------------------------------------------

// While the drawing is open and the machine runs, each part whose registers or memories changed since the last look
// lights up.
function showActivity(changed: string[]): void {
  for (const node of el('drawing').querySelectorAll<SVGElement>('[data-path]')) {
    const p = node.dataset.path!;
    node.classList.toggle('dg-live', changed.some((c) => c === p || c.startsWith(`${p}.`)));
  }
}
setInterval(() => {
  if (opened && inView('drawing-panel')) post({ t: 'activity' });
}, 250);

// ----- the state view --------------------------------------------------------------------------------------------

const hex = (v: bigint, width: number) => v.toString(16).padStart(Math.ceil(width / 4), '0');
const MEM_ROWS = 16;
const MEM_COLUMNS = 16;

// A view costs the worker a snapshot and a hash of the whole state, which for a machine with disks is many
// megabytes, and the worker sends its status after each turn of ticks (runner.ts, BUDGET_MS), far more often than a
// person can read. So a view is asked for only while the state panel shows, and at most one at a time. While the
// machine advances, a view is asked for at most once per VIEW_MS, and no sooner after the last one came back than
// VIEW_SHARE times as long as it took, so that views take at most 1 / (VIEW_SHARE + 1) of the worker's time. A
// request made sooner, or while one is out, is made once it may be, so that the panel always comes to show the
// newest state, once, not every state in between; at rest, the machine waits for nothing, and the view is asked for
// at once.
const VIEW_MS = 250;
const VIEW_SHARE = 9;
let advancing = false; // from the worker's last status
let viewOut = false;
let viewAgain = false;
let viewAt = -Infinity; // performance.now() when the last view was asked for
let viewCost = 0; // how long, in ms, the last view took to come back
let viewTimer: ReturnType<typeof setTimeout> | null = null;
function viewBack(): void {
  viewOut = false;
  viewCost = performance.now() - viewAt;
  if (viewAgain) {
    viewAgain = false;
    requestView();
  }
}
function requestView(): void {
  if (!opened || !inView('state-panel')) return;
  if (viewOut) {
    viewAgain = true;
    return;
  }
  const now = performance.now();
  const wait = advancing ? Math.max(viewAt + VIEW_MS, viewAt + viewCost * (VIEW_SHARE + 1)) - now : 0;
  if (wait > 0) {
    viewTimer ??= setTimeout(() => {
      viewTimer = null;
      requestView();
    }, wait);
    return;
  }
  if (viewTimer !== null) clearTimeout(viewTimer);
  viewTimer = null;
  viewAt = now;
  viewOut = true;
  const memory = el<HTMLSelectElement>('mem').value || null;
  const from = Math.max(0, Number(el<HTMLInputElement>('mem-from').value) || 0);
  post({ t: 'view', memory, from, count: MEM_ROWS * MEM_COLUMNS });
}

function renderView(v: StateView): void {
  el('state-head').textContent = `tick ${v.tick} · state hash ${v.hash}`;
  el('state-head').dataset.hash = v.hash;
  const rows = [
    ...v.regs.map((x) => ['register', x] as const),
    ...v.inputs.map((x) => ['input', x] as const),
    ...v.signals.map((x) => ['signal', x] as const),
  ];
  const next = new Map<string, bigint>();
  el('state').querySelector('tbody')!.replaceChildren(...rows.map(([kind, x]) => {
    const id = `${kind} ${x.path}`;
    next.set(id, x.value);
    const changed = previous.has(id) && previous.get(id) !== x.value;
    const tr = make('tr', { className: changed ? 'changed' : '' }, make('td', {}, kind), make('td', {}, x.path),
      make('td', { className: 'num' }, `u${x.width}`), make('td', { className: 'num' }, `0x${hex(x.value, x.width)} (${x.value})`));
    tr.dataset.path = x.path;
    tr.dataset.value = String(x.value);
    return tr;
  }));
  previous = next;
  const sel = el<HTMLSelectElement>('mem');
  if (sel.options.length !== v.mems.length) {
    const keep = sel.value;
    sel.replaceChildren(...v.mems.map((m) => make('option', { value: m.path, textContent: `${m.path} (u${m.width} × ${m.size})` })));
    if (keep) sel.value = keep;
    if (v.window === null && v.mems.length > 0) requestView();
  }
  const w = v.window;
  el('mem-view').dataset.path = w?.path ?? '';
  if (!w) return void (el('mem-view').textContent = '');
  const lines: string[] = [];
  for (let r = 0; r * MEM_COLUMNS < w.values.length; r++) {
    const cells = w.values.slice(r * MEM_COLUMNS, (r + 1) * MEM_COLUMNS).map((x) => hex(x, w.width));
    lines.push(`${String(w.from + r * MEM_COLUMNS).padStart(8)}  ${cells.join(' ')}`);
  }
  el('mem-view').textContent = lines.join('\n');
}

// ----- buttons ---------------------------------------------------------------------------------------------------

function speedFactor(): number | null {
  const v = el<HTMLSelectElement>('speed').value;
  return v === 'max' ? null : Number(v);
}

// Has the machine run or step. One that is still being given what it starts with waits: it runs once it has it all, if asked to.
const advance = (m: Extract<ToRunner, { t: 'run' | 'step' }>): void => { if (filled) post(m); };
el('run').onclick = () => {
  wantRunning = true;
  advance({ t: 'run' });
};
el('pause').onclick = () => {
  wantRunning = false;
  post({ t: 'pause' });
};
el('step').onclick = () => {
  wantRunning = false;
  advance({ t: 'step', ticks: Math.max(1, Number(el<HTMLInputElement>('step-ticks').value) || 1), untilFrame: false });
};
el('step-frame').onclick = () => {
  wantRunning = false;
  advance({ t: 'step', ticks: Number.MAX_SAFE_INTEGER, untilFrame: true });
};
el('speed').onchange = () => post({ t: 'speed', factor: speedFactor() });
// Back: held (by a pointer, or by Space or Enter on the button), the machine goes back a frame at a time.
const back = el('back');
const holdBack = (on: boolean) => post({ t: 'rewind', hold: on });
back.onpointerdown = (e) => {
  back.setPointerCapture(e.pointerId);
  holdBack(true);
};
back.onpointerup = back.onpointercancel = () => holdBack(false);
back.onkeydown = (e) => {
  if (e.key !== ' ' && e.key !== 'Enter') return;
  e.preventDefault();
  if (!e.repeat) holdBack(true);
};
back.onkeyup = (e) => {
  if (e.key === ' ' || e.key === 'Enter') holdBack(false);
};
back.oncontextmenu = (e) => e.preventDefault();
el('run-ahead').onchange = () => post({ t: 'run-ahead', frames: Number(el<HTMLSelectElement>('run-ahead').value) });
const rewindBudget = () => Number(el<HTMLSelectElement>('rewind-budget').value) * 2 ** 20;
el('rewind-budget').onchange = () => post({ t: 'rewind-budget', bytes: rewindBudget() });
el('reset').onclick = restart;
el('tier').onchange = restart;
el('sound').onclick = resumeSound;
el('snapshot').onclick = () => {
  keepForGood();
  post({ t: 'snapshot', left: false });
};
el('bindings-reset').onclick = () => {
  if (!controls || !opened) return;
  controls.bindings = labelled(defaultBindings(bitInputs(opened.info), opened.info.keyboard, opened.info.pads, opened.info.places), padsOf(opened.info));
  void store.remove(keyOf.bindings(opened.root));
  void store.remove(keyOf.gamepad(opened.root));
  void store.remove(keyOf.presses(opened));
  controls.setPresses({});
  padChosen = {};
  seatGamepads();
};
el('root-go').onclick = () => opening && open(opening.sources, opening.label, el<HTMLSelectElement>('root').value, opening.content, opening.roots, opening.lensFiles, false, { game: opening.game });
el('state-panel').addEventListener('toggle', requestView);
el('mem').onchange = () => {
  el<HTMLInputElement>('mem-from').value = '0';
  requestView();
};
el('mem-from').onchange = requestView;
el('save-inputs').onclick = () => post({ t: 'recording' });
el<HTMLInputElement>('replay-inputs').onchange = async () => {
  const input = el<HTMLInputElement>('replay-inputs');
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  el('replay-result').textContent = '';
  delete el('replay-result').dataset.same;
  wantRunning = false;
  try {
    post({ t: 'replay', recording: JSON.parse(await file.text()) as Recording });
  } catch (err) {
    showError(`${file.name}: ${(err as Error).message}`);
  }
};
const page = (d: number) => () => {
  const f = el<HTMLInputElement>('mem-from');
  f.value = String(Math.max(0, (Number(f.value) || 0) + d * MEM_ROWS * MEM_COLUMNS));
  requestView();
};
el('mem-prev').onclick = page(-1);
el('mem-next').onclick = page(1);

// ----- opening a file: a description, a game made in UGM, or a game for one of the machines (ways.ts) ---------------

// Reading a file, or what an archive holds, with the page saying how much of a large one is read.
async function reads<T>(name: string, read: (said: (part: number) => void) => Promise<T>): Promise<T> {
  const say = (text: string | null) => document.querySelectorAll<HTMLElement>('.reading').forEach((e) => { e.hidden = text === null; e.textContent = text ?? ''; });
  try {
    return await read((part) => say(`Reading ${name}: ${Math.floor(part * 100)}%`));
  } finally {
    say(null);
  }
}
const readFile = async (f: File): Promise<OpenedFile> => ({ name: f.webkitRelativePath || f.name, bytes: await reads(f.name, (said) => readBytes(f, said)) });
// The files that a person gives together, of which a cue sheet and the files that it names are one, the disc (cue.ts).
async function readFiles(files: Named[]): Promise<OpenedFile[]> {
  const out: OpenedFile[] = [];
  for (const { name, blob } of await joinDiscs(files)) out.push({ name, bytes: await reads(name.split(/[/\\]/).at(-1)!, (said) => readBytes(blob, said)) });
  return out;
}
const chosenFiles = (input: HTMLInputElement): Named[] => [...(input.files ?? [])].map((f) => ({ name: f.webkitRelativePath || f.name, blob: f }));
// The one file that a person chooses for a place that holds one, which for a disc may be a cue sheet and its files.
async function chosenOne(input: HTMLInputElement): Promise<OpenedFile | null> {
  try {
    const files = await readFiles(chosenFiles(input));
    if (files.length > 1) throw new Error('choose one file, or a disc\'s cue sheet (.cue) or list of tracks (.gdi) with the files that it names');
    return files[0] ? await reads(files[0].name, (said) => ungzipped(files[0], said)) : null;
  } catch (e) {
    showError(notOpened(e as Error));
    return null;
  }
}
const ARCHIVES = '.zip,.lzh,.lha,application/zip';
// What an archive holds.
async function unpacked(f: OpenedFile): Promise<{ files: OpenedFile[]; comment: string }> {
  const { files, comment } = await reads(f.name, (said) => unarchived(f.name, f.bytes, said));
  if (!files.some((x) => /\.(cue|gdi)$/i.test(x.name))) return { files, comment };
  return { files: await readFiles(files.map(({ name, bytes }) => ({ name, blob: isLarge(bytes) ? bytes.blob : new Blob([bytes as BlobPart]) }))), comment };
}
const folderOf = async (name: string, files: OpenedFile[]): Promise<{ folder: string; files: FolderFile[] }> => zipFolder(name, await Promise.all(files.map(async (f) => ({ name: f.name, bytes: await whole(f.bytes) }))));
const listingOf = (machine: string): Listing => machines.find((m) => m.name === machine)!; // a name that is a machine's

// The rest of what the site holds of the descriptions (listing.ts), each part loaded when it is first needed: opening a
// machine loads that machine's, and only opening a file, whose machine is still to be found, loads the setups of all.
const siteModule = <T>(path: string): Promise<T> => import(new URL(`../${path}`, import.meta.url).href).catch((cause: unknown) => { throw new Error(navigator.onLine ? 'a part of it did not arrive' : 'it needs a connection the first time that it is opened', { cause }); }) as Promise<T>;
const licences = () => siteModule<{ licence: string; licenceTexts: Record<string, string> }>('licences.js');
async function setupsOf(m: Listing): Promise<Setups | null> {
  if (!m.setUp) return null;
  const { setups } = await siteModule<{ setups: SentSetups }>(`setups/${m.name}.js`);
  return { ...setups, made: Object.fromEntries(Object.entries(setups.made).map(([id, f]) => [id, { ...f, bytes: () => madeBytes(f.bytes.module) }])) };
}
const inflate = async (deflated: string): Promise<Uint8Array> => new Uint8Array(await inflated(new Blob([fromBase64(deflated) as BlobPart])).arrayBuffer());
const madeBytes = async (module: string): Promise<Uint8Array> => inflate((await siteModule<{ deflated: string }>(module)).deflated);
const withSetups = (): Promise<Machine[]> => Promise.all(machines.map(async (m) => ({ name: m.name, drives: m.drives, setups: await setupsOf(m) })));
// What the page shows when it cannot open what its address names, such as when the connection fails meanwhile.
const failed = (e: Error): never => {
  showError(`The page could not be opened: ${e.message}. Check your connection, then load the page again.`);
  throw e;
};
// The descriptions loaded, by name, and the about.json of each directory whose sources are in one that was opened.
const descriptions = new Map<string, Described>();
const abouts = new Map<string, About>();
async function describedOf(m: Listing): Promise<Described> {
  const { machine } = await siteModule<{ machine: Described }>(`machines/${m.name}.js`);
  await learnAbouts(machine.sources);
  descriptions.set(m.name, machine);
  return machine;
}
// The directories of machines/ that the sources are from. The person's own sources may be from none.
const directoriesOf = (sources: { file: string }[]): string[] => [...new Set(sources.map((s) => /^machines\/([^/]+)\//.exec(s.file)?.[1]))].filter((d) => d !== undefined && machines.some((m) => m.name === d)) as string[];
const learnAbouts = async (sources: { file: string }[]): Promise<void> => {
  await Promise.all(directoriesOf(sources).map(async (d) => abouts.set(d, (await siteModule<{ about: About }>(`sources/${d}.js`)).about)));
};

// The page's address, which opens what is open now when the page is loaded again; from the library, a step that the
// browser's own Back undoes.
let stepped = false;
const openedAt = location.search; // what the page was loaded with
function address(search: string): void {
  if (search === location.search) return;
  if (document.body.dataset.view === 'library') {
    keepPlace();
    history.pushState(null, '', search);
    stepped = true;
  } else history.replaceState(null, '', search);
}
window.addEventListener('popstate', () => {
  if (stepped) location.reload();
});

// The page takes files before it has loaded what it opens them with; `loaded` holds once it has.
let hasLoaded: () => void;
const loaded = new Promise<void>((resolve) => (hasLoaded = resolve));

// A file as a game's one file: what gzip compressed is taken out. One in a folder stays as the folder's programs expect it.
const alone = async (f: OpenedFile): Promise<OpenedFile> => (/[/\\]/.test(f.name) ? f : reads(f.name, (said) => ungzipped(f, said)));

// Opens files that the person chose or dropped on the page. An archive (.zip, .lzh) stands for the files it holds, unless a
// machine's rules know the archive itself (setup.ts, `zip_holds`).
async function openFiles(given: Named[]): Promise<void> {
  if (given.length === 0) return;
  await loaded;
  showError(null);
  const all = await readFiles(given);
  const list: OpenedFile[] = [];
  const saves: Packed[] = [];
  for (const f of all) {
    try {
      if (f.name.toLowerCase().endsWith(PLAY_FILE)) return await openPlay(new TextDecoder().decode(await whole(f.bytes)));
      if (!isSaves(f)) {
        list.push(f);
        continue;
      }
      saves.push(...await reads(f.name, () => readSaves(f.bytes)));
      given = given.filter((x) => x.name !== f.name);
    } catch (e) {
      return showError(`${f.name} can't be opened: ${(e as Error).message}.`);
    }
  }
  if (saves.length > 0) return askSaves(saves, given);
  if (list.some((f) => f.name.endsWith('.ugm'))) {
    const read = await Promise.all(list.filter((f) => /\.(ugm|json)$/.test(f.name)).map(async (f) => ({ file: f.name, text: new TextDecoder().decode(await whole(f.bytes)) })));
    await learnAbouts(read);
    history.replaceState(null, '', location.pathname);
    leaveWork();
    applied = null;
    return open(read.filter((f) => !isLensFile(f)), read.map((f) => f.file).join(', '), null, null, null, read.filter(isLensFile));
  }
  const machinesHere = await withSetups();
  const ready = await Promise.all(machinesHere.map(readyFirst));
  const files = await contentsOf(list, ready);
  if (files === null) return;
  if (files.length === 0) return showError('There is no file in it.');
  const ways = waysToPlay(files, ready);
  const name = calledOf(list, files);
  if (ways.length === 1) return openWay(ways[0], files, name ?? files[0].name);
  askWay(name, ways, files, machinesHere);
}

// What to call files that a person opened together, by those that they chose (`list`) and what was in them.
const calledOf = (list: OpenedFile[], files: OpenedFile[]): string | null => (list.length === 1 ? list[0].name.split(/[/\\]/).at(-1)! : files[0].name.includes('/') ? files[0].name.split('/')[0] : null);

// The files that the person opened, with those that each archive holds in its place. Null when that is all there is to do: one
// was a game made in UGM, which opens, or cannot be opened, which the page says.
async function contentsOf(list: OpenedFile[], known: Machine[]): Promise<OpenedFile[] | null> {
  const knownWhole = (f: OpenedFile) => known.some((m) => m.setups?.setups.some((s) => Object.values(s.storages).some((st) => st.given !== null && !st.sameForEveryGame && checkedBy(st.knownBy, f) !== null)));
  const files: OpenedFile[] = [];
  // A folder, and an archive of another kind, stands for the .zip of its files, where a machine's rules know that.
  const zipOf = async (name: string, holds: OpenedFile[]): Promise<OpenedFile | null> => {
    const archive = (bytes: Uint8Array): OpenedFile => ({ name: `${name}.zip`, bytes, holds });
    if (!knownWhole(archive(zip(holds.map((f) => ({ name: f.name, bytes: new Uint8Array(0) })))))) return null;
    return archive(zip(await Promise.all(holds.map(async (f) => ({ name: f.name, bytes: await whole(f.bytes) })))));
  };
  const [folder] = list[0].name.split('/');
  if (list.every((f) => f.name.startsWith(`${folder}/`))) {
    const zipped = await zipOf(folder, [...list]);
    if (zipped) list.splice(0, list.length, zipped);
  }
  for (const f of list) {
    try {
      if (!isArchive(f.name) || knownWhole(f)) {
        files.push(await alone(f));
        continue;
      }
      const { files: entries, comment } = await unpacked(f);
      if (knownWhole({ ...f, holds: entries })) {
        files.push({ ...f, holds: entries });
        continue;
      }
      const zipped = /\.zip$/i.test(f.name) ? null : await zipOf(f.name.replace(/\.\w+$/, ''), entries);
      if (zipped) {
        files.push(zipped);
        continue;
      }
      // A game made in UGM (exportGame), which becomes the person's own copy.
      if (entries.some((e) => e.name.endsWith('.ugm'))) {
        await keepAndOpen(importGame(f.name, await Promise.all(entries.map(async (e) => ({ name: e.name, bytes: await whole(e.bytes) }))), comment));
        return null;
      }
      files.push(...(await Promise.all(ownEntries(entries).map(alone))).map((e) => ({ ...e, archive: f.name })));
    } catch (e) {
      showError(`${f.name} is not a game this page can open: ${(e as Error).message}`);
      return null;
    }
  }
  return files;
}

// Shows a play that a file holds, once the person has the game that it is of.
async function openPlay(text: string): Promise<void> {
  if (!holdsPlay(text)) throw new Error('it holds no play');
  await new Promise<void>((then) => leaveGame(then));
  if (await playPlay(text) || document.body.dataset.view === 'library') return el('sent').scrollIntoView({ block: 'nearest' });
  await renderLibrary(machines);
  show('library');
}

// What the files lack to be the set that they are the most of, in plain words, or null when they are ROMs of none.
function lackingRoms(files: OpenedFile[], machines: Machine[]): string | null {
  for (const m of machines) {
    const near = m.setups?.sets ? nearestSet(m.setups.sets, files) : null;
    if (!near) continue;
    const { set, lacks, inParent } = near;
    const names = lacks.length > 6 ? `${lacks.slice(0, 5).join(', ')} and ${lacks.length - 5} more` : series(lacks);
    return inParent ? `${set.title} shares ROMs with ${set.parent}.zip. Open both files together. Missing: ${names}.` : `${set.title} also needs ${names}, with the content that MAME knows them by.`;
  }
  return null;
}

// Asks the person which machine is to play the files: one of the ways found, or, for a file that no machine's rules
// know, any machine that takes a file.
function askWay(called: string | null, ways: Way[], files: OpenedFile[], machines: Machine[], note = 'More than one machine can.'): void {
  const name = called ?? `${files.length} files`;
  const dialog = el<HTMLDialogElement>('ways');
  const together = asOneGame(ways, machines);
  const several = new Set(ways.map((w) => w.set?.found.set.name ?? Object.values(w.gives)[0]?.name)).size > 1;
  const list = (from: Way[]) => make('ul', { className: 'ways' }, ...from.map((w) => {
    const about = listingOf(w.machine).about;
    const given = Object.values(w.gives)[0]?.name.split('/').at(-1);
    const file = given && w.disks.length > 0 ? (w === together ? 'All of them, as the disks of one game' : `${gameOfDisks(given)}, ${w.disks.length + 1} disks`) : given;
    const set = w.set?.found.set;
    const b = make('button', { className: 'way', dataset: { way: w.machine } }, make('strong', {}, set ? set.title : several && file ? file : about.name), make('span', { className: 'note' }, set ? `${set.maker}, ${set.year}. ${about.name}.` : several && file ? (w === together ? `It starts with ${given}, and you change them as you play.` : about.name) : firstSentence(about.summary)));
    b.onclick = () => {
      dialog.close();
      void openWay(w, files, called ?? files[0].name);
    };
    return make('li', {}, b);
  }));
  const others = files.length === 1 ? anyWays(files[0], machines).filter((w) => !ways.some((x) => x.machine === w.machine)) : [];
  const lacks = ways.length > 0 ? null : lackingRoms(files, machines);
  el('ways-title').textContent = lacks !== null ? `${name} is not all of its game.` : ways.length > 0 ? `What should play ${name}?` : `Which machine is ${name} for?`;
  el('ways-note').textContent = ways.length > 0 ? (several ? (together ? 'It holds several disks. Play them as one game, or choose one.' : 'It holds more than one game. Choose one.') : note)
    : lacks !== null ? lacks : others.length > 0 ? 'UGM can’t tell from the file. If you know, choose the machine, and it starts with the file.' : 'UGM knows no machine that plays these files.';
  el('ways-list').replaceChildren(...(ways.length > 0 ? [list(together ? [together, ...ways] : ways)] : []),
    ...(others.length === 0 ? [] : ways.length === 0 ? [list(others)] : [make('details', {}, make('summary', {}, 'Another machine'), list(others))]));
  dialog.showModal();
}
el('ways-close').onclick = () => el<HTMLDialogElement>('ways').close();
const firstSentence = (text: string): string => /^.*?[.!?](?=\s|$)/s.exec(text)?.[0] ?? text;

// Asks the person which of a game's programs starts it, and starts it with that one: "" when they want none. `instead`:
// the ways that other machines play the same game, each with what it does.
function askProgram(name: string, programs: string[], start: (command: string) => void, instead: { machine: string; play: () => void }[] = []): void {
  const dialog = el<HTMLDialogElement>('ways');
  const item = (words: string, note: string, then: () => void, dataset: Record<string, string>) => {
    const b = make('button', { className: 'way', dataset }, make('strong', {}, words), ...(note === '' ? [] : [make('span', { className: 'note' }, note)]));
    b.onclick = () => {
      dialog.close();
      then();
    };
    return make('li', {}, b);
  };
  el('ways-title').textContent = `Which program starts ${name}?`;
  el('ways-note').textContent = 'The likeliest comes first, going by their names.';
  el('ways-list').replaceChildren(
    make('ul', { className: 'ways programs' }, ...programs.map((p) => item(p, '', () => start(p), { program: p }))),
    make('ul', { className: 'ways' }, item('None of them', 'The machine starts, and you go on from there.', () => start(''), { program: '' })),
    ...(instead.length === 0 ? [] : [make('details', {}, make('summary', {}, 'Play it on another machine'),
      make('ul', { className: 'ways' }, ...instead.map((x) => item(listingOf(x.machine).about.name, firstSentence(listingOf(x.machine).about.summary), x.play, { way: x.machine }))))]));
  dialog.showModal();
  dialog.querySelector<HTMLElement>('.programs button')!.focus();
}

// Plays the files, which came as `name` (an archive, a folder or a file), in the way given: starts the setup when it
// lacks nothing, once the person has chosen the program that starts the game where there are several, and otherwise opens
// the machine with what was found given, for the person to give or choose the rest.
async function openWay(way: Way, files: OpenedFile[], name: string, values: Record<string, number> = {}): Promise<void> {
  keepForGood();
  const given = filesOf(way);
  const opened = way.folder ? await folderOf(name, files.filter((f) => !given.includes(f))) : { folder: '', files: [] };
  const called = opened.folder || Object.values(way.gives)[0]?.name || name;
  const told = awaited?.machine === way.machine ? awaited.version.as?.command : undefined; // the program that a play was started with
  const programs = way.setup.command === null || told !== undefined ? [] : (await programsOf(way.setup, folderFiles(opened.files).kept, Object.fromEntries(Object.entries(way.gives).map(([k, f]) => [k, f.bytes])), called)).slice(0, OFFERED);
  const play = (command: string | null) => playWay(way, opened, command, values);
  if (programs.length < 2) return play(way.setup.command === null ? '' : told ?? programs[0] ?? null);
  askProgram(gameName(called), programs, (command) => void play(command), way.instead.map((x) => ({ machine: x.machine, play: () => void openWay(x, files, name) })));
}
// command: the one that starts the game, "" for none, and null when the person is still to say. game: the game that it is,
// when UGM serves it.
// version: the version of it to play; without one, the one that waits for its game (awaited), when it is this machine's.
async function playWay(way: Way, opened: { folder: string; files: FolderFile[] }, command: string | null, values: Record<string, number>, game?: ListedGame, version = awaited?.machine === way.machine ? awaited.version : null): Promise<void> {
  const listing = listingOf(way.machine);
  const [m, setupsOfIt] = await Promise.all([describedOf(listing), setupsOf(listing)]);
  const all = setupsOfIt!;
  leaveWork();
  applied = null;
  const gives: Record<string, Given> = {};
  const set = way.set?.found.set;
  const called = set ? { name: set.title } : game ? { name: game.name, served: game.id } : {};
  const content = way.set ? contentOf(way.set.all, way.set.found) : {};
  // A storage that this set fills with nothing is given empty.
  const given = { ...way.gives, ...(set ? Object.fromEntries(Object.entries(way.setup.storages).filter(([, st]) => st.ofSet).map(([s]) => [s, { name: `${set.name} ${s}`, bytes: content[s] ?? new Uint8Array(0) }])) : {}) };
  for (const [name, f] of Object.entries(given)) gives[name] = await keepGiven(all, way.setup, name, f);
  const chosen: SetupGame = { ...called, ...opened, command: command ?? '', gives, disks: way.disks.map((f) => ({ file: f.name.split(/[/\\]/).at(-1)!, bytes: f.bytes })) };
  const from = { sources: m.sources, label: m.about.name, content: m.content, lensFiles: m.lenses ? [m.lenses] : [] };
  const root = rootWith(way.setup, set?.root ?? way.setup.roots[0], values);
  const ready = (await lacking(all, way.setup, chosen)).length === 0 && command !== null;
  const why = ready ? await startSetup(from, all, way.setup, chosen, root, values, true, version) : null;
  if (ready && why === null) return;
  await store.put(keyOf.setupGame({ game: null, root }, way.setup.name), chosen);
  await store.put(keyOf.setupChosen(all.machine), way.setup.name);
  setups = all;
  setupChosen = way.setup.name;
  address(playAddress(all.machine));
  needsSay = why === null ? null : `It can’t start: ${why}.`;
  open(from.sources, from.label, root, from.content, null, from.lensFiles);
}

// Plays a game that UGM serves for a machine, its medium given to the setup as a person gives their own file: it goes on
// from where the person left it in this browser, when they have played it. values: in place of the game's own.
async function playServed(m: Listing, game: ListedGame, values = game.values, version: Version | null = null): Promise<void> {
  const all = (await setupsOf(m))!;
  const was = version ? await store.get<Game>(keyOf.game(version.id)) : (await games()).find((g) => g.machine === m.name && g.served === game.id && !isVersion(g) && g.files.every((sha) => sha === all.served[game.served].file.sha256));
  if (was && values === game.values && !(await waitingFor(was.id))) return goOn(was, m);
  const setup = all.setups.find((s) => s.name === game.setup)!;
  const file = { name: all.served[game.served].file.path, bytes: await reads(game.name, () => servedBytes(all, game.served)) };
  const folder = takesFolder(setup);
  const opened = folder ? await folderOf(file.name, (await unpacked(file)).files) : { folder: '', files: [] };
  const gives = folder ? {} : Object.fromEntries(filesForGame(setup).map((name) => [name, file]));
  return playWay({ machine: m.name, setup, gives, disks: [], folder, checked: 0, instead: [] }, opened, game.command, values, game, version);
}

// Opens a game of the person's again, which goes on from the state it was left in.
async function goOn(game: Game, listing: Listing): Promise<void> {
  if (game.setup !== '' && await waitingFor(game.id)) return goOnWithSaves(game, listing);
  const [m, all] = await Promise.all([describedOf(listing), setupsOf(listing)]);
  setups = all;
  setupChosen = game.setup;
  startAs(versionOf(game), game.root);
  await store.put(keyOf.game(game.id), { ...game, opened: Date.now() });
  open(m.sources, m.about.name, game.root, m.content, null, m.lenses ? [m.lenses] : [], false, { game, resume: true });
}

const openChosen = async (input: HTMLInputElement): Promise<void> => {
  try {
    await openFiles(chosenFiles(input));
  } catch (e) {
    showError(notOpened(e as Error));
  }
  input.value = '';
};
const notOpened = (e: Error): string => (e.name === 'QuotaExceededError' ? 'This browser has no room left to keep it.' : `It can't be opened: ${e.message}`);
// While the person chooses a file or drags one here, the page loads what it finds the file's machine with.
const makeReady = (): void => void loaded.then(withSetups).catch(() => {}); // opening the file says what fails
for (const id of ['file', 'game-folder']) el<HTMLInputElement>(id).onclick = makeReady;
el('file').addEventListener('cancel', () => { if (el('sent').hidden) awaited = null; }); // openCopy
for (const id of ['file', 'game-folder']) el<HTMLInputElement>(id).onchange = () => void openChosen(el<HTMLInputElement>(id));
el('game-folder').setAttribute('webkitdirectory', '');

// Files, or a folder, dropped anywhere on the page.
const dragsFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;
async function filesUnder(entry: FileSystemEntry): Promise<Named[]> {
  if (entry.isFile) {
    const blob = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    return [{ name: entry.fullPath.replace(/^\//, ''), blob }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const out: Named[] = [];
  for (;;) { // a reader gives a directory's entries some at a time, and none once it has given all
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (some.length === 0) return out;
    for (const e of some) out.push(...await filesUnder(e));
  }
}
window.addEventListener('dragover', (e) => {
  if (!dragsFiles(e)) return;
  e.preventDefault();
  if (!document.body.classList.contains('dropping')) makeReady();
  document.body.classList.add('dropping');
});
window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) document.body.classList.remove('dropping');
});
window.addEventListener('drop', (e) => {
  if (!dragsFiles(e)) return;
  e.preventDefault();
  document.body.classList.remove('dropping');
  // An item is a folder or a file; one that the browser gives no entry of its file system for is a file.
  const items = [...e.dataTransfer!.items].filter((i) => i.kind === 'file').map((i) => ({ entry: i.webkitGetAsEntry(), file: i.getAsFile() }));
  void Promise.all(items.map(async (x) => (x.entry ? filesUnder(x.entry) : x.file ? [{ name: x.file.name, blob: x.file }] : []))).then((f) => openHere(f.flat())).catch((err: Error) => showError(notOpened(err)));
});

// ----- leaving a game, to go on with it later -----------------------------------------------------------------------

// A game of the person's own is left when they go to another page or hide this one. The state it is in then is kept, with
// its picture, and the game goes on from there when it is opened again. A game played with others, or with changes that are
// not kept, is not kept so.
// at: the game that goes on from there, when it is not the open one.
let leaving: { then: () => void; pictureKept: Promise<void>; at?: Game } | null = null;
const began = (): boolean => Number(el('status').dataset.tick ?? 0) > 0;
function leaveGame(then: () => void = () => {}): void {
  if (work) return void keepPicture().then(then, then);
  if (!opened?.game || opened.game.play || !began() || together.plan || !sameChanges(applied?.mod ?? null, opened.game.changed?.mod ?? null)) return then();
  leaving = { then, pictureKept: keepPicture().catch(() => {}) }; // a game is left without its picture where that cannot be kept
  post({ t: 'snapshot', left: true });
}
async function keepLeft(state: SaveState): Promise<void> {
  const left = leaving;
  leaving = null;
  try {
    await written;
    const game = left?.at ?? opened?.game;
    if (game && opened?.design === state.design) await store.put(keyOf.left(game), { saved: Date.now(), state } satisfies Kept);
    await left?.pictureKept;
  } finally {
    left?.then();
  }
}
// The game's picture, as its first screen shows it, unless that is all of one colour.
async function pictureNow(): Promise<Picture | null> {
  const [ctx] = screens.values();
  if (!ctx) return null;
  const { width, height } = ctx.canvas;
  const pixels = new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer);
  if (pixels.every((p) => p === pixels[0])) return null;
  const shape = { across: Number(ctx.canvas.dataset.across), down: Number(ctx.canvas.dataset.down) };
  const image = await new Promise<Blob | null>((resolve) => ctx.canvas.toBlob(resolve));
  return image && { image, ...shape };
}
// Shows a kept picture on a canvas, in the shape of its pixels.
async function showPicture(canvas: HTMLCanvasElement, p: Picture): Promise<void> {
  const image = await createImageBitmap(p.image);
  Object.assign(canvas, { width: image.width, height: image.height });
  canvas.style.aspectRatio = `${image.width * p.across} / ${image.height * p.down}`;
  canvas.getContext('2d')!.drawImage(image, 0, 0);
}
async function keepPicture(game = opened?.game): Promise<void> {
  const key = game ? keyOf.picture(game.id) : work && keyOf.workPicture(work.id);
  const picture = key && await pictureNow();
  if (picture) await store.put(key, picture);
}
type Picture = { image: Blob; across: number; down: number };
const PICTURE_MS = 10_000;
setInterval(() => {
  if (advancing && !document.hidden) void keepPicture();
}, PICTURE_MS);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) leaveGame();
});
const LEAVE_MS = 2000; // the longest that leaving waits for the state and the picture to be kept
// Keeps the open game before a link of the player leads to another page.
function leaveBy(this: GlobalEventHandlers, e: MouseEvent): void {
  if (!(opened?.game || work) || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  const go = () => { location.href = (this as HTMLAnchorElement).href; };
  const late = setTimeout(go, LEAVE_MS);
  leaveGame(() => { clearTimeout(late); go(); });
}
for (const a of document.querySelectorAll<HTMLAnchorElement>('a.back')) {
  leadBack(a);
  a.onclick = leaveBy;
}

// Forgets a game and all that this browser keeps of it: its files, unless another game has them, and its saves.
async function forgetGame(game: Game): Promise<void> {
  await store.remove(keyOf.game(game.id));
  void forgetOpened(`?game=${game.id}`); // one that UGM serves plays without a connection all the same
  for (const k of await store.keys(placeOf(game.id))) await store.remove(k);
  const others = new Set((await games()).flatMap((g) => g.files));
  for (const f of game.files) if (!others.has(f)) await store.remove(keyOf.setupFile(f));
}
async function games(): Promise<Game[]> {
  const all = await Promise.all((await store.keys('games/')).map((k) => store.get<Game>(k)));
  return all.filter((g) => g !== undefined).sort((a, b) => b.opened - a.opened);
}

// ----- a game's saves in a file, for another browser or device (saves.ts) --------------------------------------------

// Saves from a file that this browser keeps for a game until they can be taken in: they are written from the game's own
// content. begun: some of them were, and the rest needs content that was not here then.
type Waiting = Packed & { begun: boolean };
// The saves that a game is to start with, none of them taken in yet.
async function waitingFor(id: string): Promise<Waiting | undefined> {
  const w = await store.get<Waiting>(keyOf.waiting(id));
  return w?.begun ? undefined : w;
}

// Asks the browser to keep what the person saves here until they remove it: without that it may delete all of it, when it
// needs the room or when they have not come for some time. Browsers answer by themselves or ask the person.
let askedToKeep = false;
function keepForGood(): void {
  if (askedToKeep) return;
  askedToKeep = true;
  void navigator.storage?.persist?.().catch(() => false).then(renderKept);
}
async function renderKept(): Promise<void> {
  const kept = await navigator.storage?.persisted?.().catch(() => false);
  el('saves-kept').hidden = false;
  el('saves-kept').textContent = kept ? 'This browser keeps your saves until you remove them.'
    : 'This browser may delete your saves by itself, when it needs the room or when you have not been here for some time. A copy in a file is safe from that.';
}
el('saves-panel').addEventListener('toggle', () => void renderKept());

const FIRST = (d: Disk): FileBytes => d.original ?? d.bytes; // what a disk held before the machine wrote on it
const blankDisk = (all: Setups | null): SavedContent[] => (all?.blank ? [{ name: 'a blank disk', bytes: blankBytes(all.blank) }] : []);

// Packs what this browser keeps of a game but for its content, from which it is written: that is made as it is when the
// game's files are opened.
async function packGame(game: Game): Promise<Packed> {
  const waiting = await waitingFor(game.id);
  if (waiting) return waiting;
  if (game.setup === '') return { game, command: '', opens: null, ...await pack(await savesOf(game), []) };
  const all = (await setupsOf(listingOf(game.machine)))!;
  const setup = all.setups.find((s) => s.name === game.setup);
  const place = { game, root: game.root };
  const chosen = setup && await store.get<SetupGame>(keyOf.setupGame(place, setup.name));
  if (!setup || !chosen) throw new Error('this browser no longer has its files');
  const medium = (name: string) => store.get<Disk>(keyOf.media(place, name));
  const { supplied, given } = await filesHeld(all, setup, chosen);
  // The disk of the game's folder says itself how large it is; of any other storage the content does.
  const sizes = Object.fromEntries(await Promise.all(Object.entries(setup.storages).map(async ([name, st]) => {
    const disk = st.folder ? startOf((await medium(name))?.bytes ?? new Uint8Array(0)) : null;
    if (disk === null) return [name, Infinity];
    return [name, disk.length === 0 ? 0 : volumeStart(disk) + bpbOf(disk, volumeStart(disk)).totalSectors * bpbOf(disk, volumeStart(disk)).bytesPerSector];
  })));
  const made = await makeStorages(all, setup, (id) => supplied.get(id) ?? null, (id) => servedBytes(all, id), chosen.files, chosen.command, sizes, given);
  const contents: SavedContent[] = [...Object.entries(made).map(([name, bytes]) => ({ name: name.replace(/_/g, ' '), bytes })), ...(chosen.disks ?? []).map((d) => ({ name: d.file, bytes: d.bytes })), ...blankDisk(all)];
  const values: { key: string; value: unknown }[] = [];
  const own = placeOf(game.id);
  for (const k of await store.keys(own)) {
    const key = k.slice(own.length);
    if (/^(setup-game|waiting)\b/.test(key)) continue;
    const medium = key.startsWith('media/');
    if (medium && !k.startsWith(keyOf.media(place, ''))) continue;
    const value = await store.get<unknown>(k);
    if (value === undefined) continue;
    if (medium || key.startsWith('disk/')) {
      // What the person gave is only named. A disk that UGM made, from files that they gave, is written from the one that it
      // makes of them now, which another program to start the game with makes a little different.
      const st = medium ? setup.storages[k.slice(keyOf.media(place, '').length)] : undefined;
      if (!st || (st.folder === null && Object.keys({ ...st.write, ...st.writeMedia }).length === 0)) contents.push({ name: (value as Disk).file, bytes: FIRST(value as Disk) });
    }
    values.push({ key, value });
  }
  const opens = game.served !== undefined ? null : chosen.folder || (gameStorages(setup).some((n) => setup.storages[n].ofSet) ? null : chosen.gives?.[gameStorages(setup)[0]]?.file ?? null);
  return { game, command: chosen.command, opens, ...await pack(values, contents) };
}

// What this browser keeps in a game's place, by its keys there.
async function savesOf(game: Game): Promise<{ key: string; value: unknown }[]> {
  const own = placeOf(game.id);
  return Promise.all((await store.keys(own)).filter((k) => k !== keyOf.waiting(game.id)).map(async (k) => ({ key: k.slice(own.length), value: await store.get<unknown>(k) })));
}

// Takes in the saves that wait for the open game, now that its content is here.
async function takeIn(o: Opened): Promise<void> {
  saidOfSaves(null);
  const waiting = o.game && await store.get<Waiting>(keyOf.waiting(o.game.id));
  if (!waiting || !o.game) return;
  await written; // by the same game, when it was open before
  const others = await disksAt(placeOfDisks(o));
  const media = await Promise.all(o.info.media.filter((m) => !m.removable).map((m) => store.get<Disk>(keyOf.media(o, m.name))));
  const contents = [...media.filter((d) => d !== undefined), ...others.map((x) => x.disk)].map((d) => ({ name: d.file, bytes: FIRST(d) }));
  const { made, left, lacks } = await unpack(waiting, [...contents, ...blankDisk(setups)]);
  const place = placeOf(o.game.id);
  if (!waiting.begun) for (const k of [...await store.keys(`${place}save/`), keyOf.left(o.game)]) await store.remove(k);
  for (const { key, value } of made) await store.put(place + key, value);
  if (left.length === 0) return store.remove(keyOf.waiting(o.game.id));
  await store.put(keyOf.waiting(o.game.id), { ...waiting, values: left, begun: true } satisfies Waiting);
  saidOfSaves(`Some of the saves from the file are not in the game yet: they need ${series(lacks)}, which this browser does not have for this game. Add what you have of that to the game, and then open the game again.`);
  openPanel('saves-panel');
}
function saidOfSaves(text: string | null): void {
  el('saves-said').hidden = text === null;
  el('saves-said').textContent = text ?? '';
}

// Whether this browser has a game's files, so that it can start.
async function hasFiles(game: Game): Promise<boolean> {
  if (servedGame(game) || game.setup === '') return true;
  return await filesOfGame(game) !== undefined;
}
// What the person chose for a game's setup, while this browser has its files; for a version of a game, also when they are
// those of the game or of another version of it.
async function filesOfGame(game: Pick<Game, 'id' | 'machine' | 'files' | 'changed' | 'play' | 'apart'>): Promise<{ all: Setups; setup: Setup; chosen: SetupGame; root: string } | undefined> {
  const all = await setupsOf(listingOf(game.machine));
  for (const g of await games()) {
    if (g.id !== game.id && !(isVersion(game) && game.files.length > 0 && g.machine === game.machine && g.files.join() === game.files.join())) continue;
    const setup = all?.setups.find((s) => s.name === g.setup);
    const chosen = setup && await store.get<SetupGame>(keyOf.setupGame({ game: g, root: g.root }, setup.name));
    if (chosen && (await lacking(all!, setup, chosen)).length === 0) return { all: all!, setup, chosen, root: g.root };
  }
  return undefined;
}
// Starts a game that this browser has the files of with the saves that wait for it (startSetup).
async function goOnWithSaves(game: Game, listing: Listing): Promise<void> {
  const served = servedGame(game);
  const version = versionOf(game);
  if (served) return playServed(listing, served, served.values, version);
  return startFiles(listing, (await filesOfGame(game))!, version);
}
async function startFiles(listing: Listing, { all, setup, chosen, root }: { all: Setups; setup: Setup; chosen: SetupGame; root: string }, version: Version | null): Promise<void> {
  const m = await describedOf(listing);
  const why = await startSetup({ sources: m.sources, label: m.about.name, content: m.content, lensFiles: m.lenses ? [m.lenses] : [] }, all, setup, chosen, root, rootValues(root), true, version);
  if (why !== null) showError(`It can't be set up: ${why}.`);
}

const isSaves = (f: OpenedFile): boolean => f.name.toLowerCase().endsWith(EXTENSION) || (!isLarge(f.bytes) && holdsSaves(zipNames(f.bytes)));
const statesIn = (p: Packed): number => p.values.filter((v) => v.key.startsWith('state/')).length;
const dateOf = (ms: number): string => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Shows whose saves a file holds, and takes them in when the person says so; then opens the files that they gave with it.
async function askSaves(all: Packed[], more: Named[]): Promise<void> {
  const known = all.filter((p) => machines.some((m) => m.name === p.game.machine && (m.setUp || p.game.setup === '')));
  if (known.length === 0) return showError('This UGM has none of the machines of the games whose saves the file holds. Load the page again to get the newest UGM.');
  const [first] = known;
  const one = known.length === 1;
  const list = await Promise.all(known.map(async (p) => ({ p, here: await store.has(keyOf.game(p.game.id)) && !(await waitingFor(p.game.id)), files: await hasFiles(p.game) })));
  const opensNext = one && !list[0].files && more.length === 0;
  el('saves-title').textContent = one ? `Your saves of ${first.game.name}` : `Your saves of ${known.length} games`;
  el('saves-note').textContent = one ? '' : 'Each game goes on from where it was.';
  el('saves-note').hidden = one;
  el('saves-list').replaceChildren(...list.map(({ p, here, files }) => {
    const n = statesIn(p);
    return make('li', { dataset: { game: p.game.id } }, make('strong', {}, p.game.name + (p.game.changed ? `, “${p.game.changed.name}”` : '')),
      make('span', { className: 'note' }, [listingOf(p.game.machine).about.name, `played ${dateOf(p.game.opened)}`, ...(n === 0 ? [] : [n === 1 ? '1 save state' : `${n} save states`])].join(' · ')),
      ...(here ? [make('span', { className: 'note' }, 'You have played it here too. The game’s own save here is replaced with the one in the file, and where you left it here becomes a save state.')] : []),
      ...(files || more.length > 0 ? [] : [make('span', { className: 'note' }, `The game itself is not in the file. To go on with it, open your copy${p.opens === null ? '' : ` (${p.opens})`}.`)]));
  }));
  const dialog = el<HTMLDialogElement>('saves-dialog');
  el('saves-take').textContent = opensNext ? 'Open the game…' : one ? 'Go on from there' : 'Take them in';
  el('saves-take').onclick = () => {
    dialog.close();
    const taken = takeSaves(known);
    if (opensNext) openCopy(first.game); // while the browser still counts the person's press
    void taken.then(async () => {
      if (more.length > 0) return openFiles(more);
      const game = one ? await store.get<Game>(keyOf.game(first.game.id)) : undefined;
      if (game && list[0].files) return goOn(game, listingOf(game.machine));
      if (document.body.dataset.view !== 'library') return void (location.href = `${location.pathname}#your-games`);
      await renderLibrary(machines);
      if (!opensNext) el('your-games').scrollIntoView();
    }).catch((e: Error) => showError(notOpened(e)));
  };
  dialog.showModal();
}
el('saves-close').onclick = () => el<HTMLDialogElement>('saves-dialog').close();

// Keeps the saves beside their games, which are among the person's from now on. Where a game that is here was left stays as a
// save state.
async function takeSaves(all: Packed[]): Promise<void> {
  keepForGood();
  await new Promise<void>((resolve) => leaveGame(resolve));
  for (const p of all) {
    const { id } = p.game;
    const game = await store.get<Game>(keyOf.game(id));
    const left = game && await store.get<Kept>(keyOf.left(game));
    const picture = await store.get<Picture>(keyOf.picture(id));
    if (left) await store.put(`${keyOf.states({ game }, left.state.design)}${String(left.saved).padStart(16, '0')}`, { ...left, ...(picture ? { picture } : {}) } satisfies Kept);
    await store.put(keyOf.waiting(id), { ...p, begun: false } satisfies Waiting);
    if (!game) await store.put(keyOf.game(id), p.game satisfies Game);
  }
}

// Gives the person a file of the saves of some games, named with the day ("sv" writes it as 2026-12-31). Returns the names of the games that could not be packed, with why.
async function saveSaves(name: string, list: Game[]): Promise<string[]> {
  const packed: Packed[] = [];
  const not: string[] = [];
  await reads(name, async (said) => {
    for (const [i, g] of list.entries()) {
      said(i / list.length);
      try {
        packed.push(await packGame(g));
      } catch (e) {
        not.push(`${g.name} (${(e as Error).message})`);
      }
    }
    if (packed.length > 0) download(`${slug(name)}-${new Date().toLocaleDateString('sv')}${EXTENSION}`, await writeSaves(packed), 'application/octet-stream');
  });
  return not;
}
el('saves-save').onclick = () => {
  const button = el<HTMLButtonElement>('saves-save');
  button.disabled = true;
  keepForGood();
  // What the game saved and where it is now are kept first.
  leaveGame(() => void (async () => {
    await written;
    const game = opened?.game;
    if (!game) return;
    const not = await saveSaves(game.name, [game]);
    saidOfSaves(not.length > 0 ? `They can’t be saved to a file: ${not[0]}.` : 'Saved to a file. On the other device, open UGM’s Play page, choose Open a game…, and choose the file.');
  })().catch((e: Error) => showError(notOpened(e))).finally(() => { button.disabled = false; }));
};

// ----- making: the person's own copy of a description ----------------------------------------------------------

let work: Work | null = null;
let workFile = 0; // the index in work.files of the file in the editor
let checkId = 0; // the latest check asked of the worker; older answers are ignored
let errorAt: Pos | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let checkTimer: ReturnType<typeof setTimeout> | null = null;

const isLensFile = (f: Source): boolean => f.file === 'lenses.json' || f.file.endsWith('/lenses.json');
const sourcesOf = (w: Work): Source[] => w.files.filter((f) => !isLensFile(f));
const lensFilesOf = (w: Work): Source[] => w.files.filter(isLensFile);
const dirOf = (file: string): string => file.slice(0, file.lastIndexOf('/') + 1);
const randomId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
const slug = (name: string): string => name.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'ugm';

function openWork(w: Work): void {
  work = w;
  // The file that describes the game's root is the one to start reading.
  const described = new RegExp(`^component\\s+${/^\w*/.exec(w.root ?? '')![0]}\\b`, 'm');
  workFile = Math.max(0, w.root === null ? 0 : w.files.findIndex((f) => described.test(f.text)));
  el('make-start').hidden = true;
  el('make-work').hidden = false;
  el('work-panel').hidden = false;
  // A game with content of its own is made by drawing it first; what has none is its code.
  if (w.content === null) openPanel('make-panel');
  openPanel('lens-panel');
  if (w.given) showView('play');
  el<HTMLInputElement>('work-name').value = w.name;
  el('work-link-row').hidden = true;
  el('work-said').hidden = true;
  steps.length = 0;
  stepAt = -1;
  remember('open');
  showFiles();
  runWork();
}

function leaveWork(): void {
  work = null;
  el('make-start').hidden = false;
  el('make-work').hidden = true;
  el('work-panel').hidden = true;
  showView('play');
}

function runWork(carry = false): void {
  if (!work) return;
  open(sourcesOf(work), work.name, work.root, work.content, null, lensFilesOf(work), carry);
}

function saveWork(): void {
  if (!work) return;
  const w = work;
  w.updated = Date.now();
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(putWork, 250);
  unsaved = w;
}
// Changes are kept a moment after the last of them, or at once when the person leaves or hides the page before that.
let unsaved: Work | null = null;
function putWork(): void {
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = null;
  if (unsaved) void store.put(keyOf.work(unsaved.id), unsaved);
  unsaved = null;
}
addEventListener('pagehide', putWork);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) putWork();
});

// Elaborates the sources as they are now, a moment after the person stops typing.
function checkSoon(): void {
  if (checkTimer !== null) clearTimeout(checkTimer);
  checkTimer = setTimeout(() => {
    if (!work) return;
    for (const f of lensFilesOf(work)) {
      try {
        JSON.parse(f.text);
      } catch (e) {
        checkId++;
        return showCheck({ error: `${f.file}: ${(e as Error).message}`, at: null, ok: '' });
      }
    }
    post({ t: 'check', id: ++checkId, sources: sourcesOf(work), root: work.root });
  }, 250);
}

// The history of the work's files in the editor, for undo and redo: each entry is the files, the file shown and the
// selection after a change. Typing in one file within TYPING_MS of the last change made by typing there is one change.
type Step = { files: Source[]; file: number; start: number; end: number; kind: string; at: number };
const steps: Step[] = [];
let stepAt = -1;
let travelled = false;
const TYPING_MS = 1000;

function remember(kind: 'open' | 'typing' | 'file'): void {
  const w = work;
  if (!w) return;
  const ta = el<HTMLTextAreaElement>('code');
  const step: Step = { files: w.files.map((f) => ({ ...f })), file: workFile, start: ta.selectionStart, end: ta.selectionEnd, kind, at: Date.now() };
  const last = steps[stepAt];
  steps.length = stepAt + 1;
  if (kind === 'typing' && !travelled && last?.kind === 'typing' && last.file === workFile && step.at - last.at < TYPING_MS) steps[stepAt] = step;
  else steps[++stepAt] = step;
  travelled = false;
  showHistory();
}

function showHistory(): void {
  el<HTMLButtonElement>('undo').disabled = stepAt <= 0;
  el<HTMLButtonElement>('redo').disabled = stepAt >= steps.length - 1;
}

// Goes `by` steps back (-1) or forward (1) in the steps.
function travel(by: -1 | 1): void {
  const w = work;
  const step = steps[stepAt + by];
  if (!w || !step) return;
  stepAt += by;
  // Undoing typing shows the file it was typed in, with the selection there; undoing a change of the files, and
  // redoing any change, shows the file and selection of the state it goes to.
  const undone = steps[stepAt + 1];
  const shown = by < 0 && undone.kind === 'typing' ? undone : step;
  w.files = step.files.map((f) => ({ ...f }));
  workFile = Math.min(shown.file, w.files.length - 1);
  showFiles();
  const ta = el<HTMLTextAreaElement>('code');
  ta.focus();
  ta.setSelectionRange(Math.min(shown.start, ta.value.length), Math.min(shown.end, ta.value.length));
  travelled = true; // typing after an undo or redo is a change of its own
  showHistory();
  saveWork();
  checkSoon();
}

function showFiles(): void {
  const w = work!;
  const sel = el<HTMLSelectElement>('work-file');
  sel.replaceChildren(...w.files.map((f, i) => make('option', { value: String(i), textContent: f.file })));
  sel.value = String(workFile);
  el<HTMLButtonElement>('file-remove').disabled = w.files.length < 2;
  const code = el<HTMLTextAreaElement>('code');
  code.value = w.files[workFile].text;
  code.scrollTop = 0;
  renderGutter();
}

function renderGutter(): void {
  const lines = el<HTMLTextAreaElement>('code').value.split('\n').length;
  const marked = work && errorAt && errorAt.file === work.files[workFile].file ? errorAt.line : 0;
  const numbers = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => String(from + i)).join('\n');
  const g = el('gutter');
  if (marked >= 1 && marked <= lines) {
    g.replaceChildren(numbers(1, marked - 1) + (marked > 1 ? '\n' : ''), make('span', { className: 'error-line' }, String(marked)), (marked < lines ? '\n' : '') + numbers(marked + 1, lines));
  } else {
    g.replaceChildren(numbers(1, lines));
  }
  g.scrollTop = el('code').scrollTop;
}

// Shows the result of elaborating or running the sources: the error and where it is, or `ok`.
function showCheck(r: { error: string | null; at: Pos | null; ok: string }): void {
  const c = el('check');
  errorAt = r.error === null ? null : r.at;
  c.dataset.state = r.error === null ? 'ok' : 'error';
  if (r.error === null) {
    c.replaceChildren(r.ok);
  } else if (r.at) {
    const at = r.at;
    const go = make('button', { className: 'link', textContent: `${at.file}:${at.line}:${at.col}` });
    go.onclick = () => goTo(at);
    const prefix = `${at.file}:${at.line}:${at.col}: `;
    c.replaceChildren(go, ' ', r.error.startsWith(prefix) ? r.error.slice(prefix.length) : r.error);
  } else {
    c.replaceChildren(r.error);
  }
  if (work) renderGutter();
}

// Shows a place in the sources: its file in the editor, with its line selected.
function goTo(at: Pos): void {
  const w = work;
  if (!w) return;
  const i = w.files.findIndex((f) => f.file === at.file);
  if (i < 0) return;
  if (i !== workFile) {
    workFile = i;
    showFiles();
  }
  const code = el<HTMLTextAreaElement>('code');
  const lines = code.value.split('\n');
  const start = lines.slice(0, at.line - 1).reduce((n, l) => n + l.length + 1, 0);
  code.focus();
  code.setSelectionRange(start + Math.max(0, at.col - 1), start + (lines[at.line - 1]?.length ?? 0));
  const lineHeight = parseFloat(getComputedStyle(code).lineHeight) || 18;
  code.scrollTop = Math.max(0, (at.line - 1) * lineHeight - code.clientHeight / 3);
  renderGutter();
}

const code = el<HTMLTextAreaElement>('code');
code.oninput = () => {
  if (!work) return;
  work.files[workFile].text = code.value;
  remember('typing');
  renderGutter();
  saveWork();
  checkSoon();
};
code.onscroll = () => (el('gutter').scrollTop = code.scrollTop);
code.onkeydown = (e) => {
  if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end');
    code.dispatchEvent(new Event('input'));
  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    runWork();
  } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 'z' || (e.key.toLowerCase() === 'y' && !e.shiftKey))) {
    e.preventDefault();
    travel(e.key.toLowerCase() === 'y' || e.shiftKey ? 1 : -1);
  }
};
el('undo').onclick = () => travel(-1);
el('redo').onclick = () => travel(1);
el('work-file').onchange = () => {
  workFile = Number(el<HTMLSelectElement>('work-file').value);
  showFiles();
};
el('work-name').onchange = () => {
  if (!work) return;
  work.name = el<HTMLInputElement>('work-name').value.trim() || work.name;
  el('name').textContent = work.name;
  document.title = `${work.name} · Play · UGM`;
  el('work-link-row').hidden = true;
  saveWork();
};
el('work-run').onclick = () => runWork();
// The file that the name in the new-file field names, beside the file shown when it names no directory; or null,
// after saying why, when it is no name a file of the work may have or the work has a file of that name already. What it
// says stays until the name is changed, whatever the work's own check then says of its sources.
function newFileName(w: Work): string | null {
  const refuse = (why: string): null => {
    el('file-refused').textContent = why;
    el('file-refused').hidden = why === '';
    return null;
  };
  refuse('');
  const name = el<HTMLInputElement>('file-new').value.trim();
  const file = name.includes('/') ? name : dirOf(w.files[workFile].file) + name;
  if (!/^[A-Za-z0-9._/-]+$/.test(name) || !(file.endsWith('.ugm') || isLensFile({ file, text: '' }))) {
    return refuse('A file needs a name that ends in .ugm, or the name lenses.json, made of letters, digits, ".", "_", "-" and "/".');
  }
  if (w.files.some((f) => f.file === file)) {
    return refuse(`There is already a file ${file}.`);
  }
  return file;
}
el('file-new').oninput = () => { el('file-refused').hidden = true; };
el('file-add').onclick = () => {
  const w = work;
  if (!w) return;
  const file = newFileName(w);
  if (file === null) return;
  w.files.push({ file, text: '' });
  workFile = w.files.length - 1;
  el<HTMLInputElement>('file-new').value = '';
  showFiles();
  remember('file');
  saveWork();
  code.focus();
};
el('file-rename').onclick = () => {
  const w = work;
  if (!w) return;
  const file = newFileName(w);
  if (file === null) return;
  const old = w.files[workFile].file;
  w.files[workFile] = { ...w.files[workFile], file };
  if (errorAt?.file === old) errorAt = { ...errorAt, file };
  el<HTMLInputElement>('file-new').value = '';
  showFiles();
  remember('file');
  saveWork();
  checkSoon();
};
el('file-remove').onclick = () => {
  const w = work;
  if (!w || w.files.length < 2) return;
  w.files.splice(workFile, 1);
  workFile = Math.max(0, workFile - 1);
  showFiles();
  remember('file');
  saveWork();
  checkSoon();
};
el('work-export').onclick = async () => {
  const w = work;
  if (w) download(`${slug(w.name)}.zip`, await exportGame(w), 'application/zip');
};

// ----- making: a game given to someone by a link (given.ts) -----------------------------------------------------------

// The description of the site's that a work was made from, by the directory that its files are in, and its bytes, in an order
// that the maker's browser and the reader's share; null when the site has none.
const madeFrom = (w: Work): string | null => directoriesOf([lensFilesOf(w)[0] ?? w.files[0]])[0] ?? null;
async function bytesOfDescription(name: string): Promise<Uint8Array[]> {
  const enc = new TextEncoder();
  const m = await describedOf(listingOf(name));
  return [...[...m.sources, ...(m.lenses ? [m.lenses] : [])].map((f) => enc.encode(f.text)),
    ...Object.values(m.content?.storages ?? {}).map((c) => fromBase64(c.base64)), enc.encode((await licences()).licence)];
}
async function shareWork(): Promise<void> {
  const w = work;
  if (!w) return;
  const from = madeFrom(w);
  const hash = await hashOfGame(await exportGame(w), from, from === null ? [] : await bytesOfDescription(from));
  const link = `${location.origin}${location.pathname}${hash}`;
  if (link.length > LONGEST) return saidOf('work', 'This game is too large for a link. Export it as a file, and send that.');
  const broken = el('check').dataset.state === 'error' ? ' Its code has an error now, so the game does not start as it is: see Edit the code.' : '';
  await showLink('work', link, w.name, `Whoever opens it plays ${w.name} as it is now, and can change a copy of their own. The game is in the link itself, and UGM’s site keeps nothing of it.${broken}`);
}
el('work-share').onclick = () => void shareWork().catch((e: Error) => saidOf('work', `The link can’t be made: ${e.message}`));

// Plays the game of a link, which this browser keeps from then on. A link opened again goes on with what is kept.
async function playGiven(hash: string): Promise<void> {
  const { from, archive } = await gameIn(hash);
  if (from !== null && !machines.some((m) => m.name === from)) throw new Error('this UGM does not have the game that it was made from');
  const bytes = archive(from === null ? [] : await bytesOfDescription(from));
  const id = sha256(bytes).slice(0, 16);
  const { files, comment } = await unzip(bytes);
  const w = await store.get<Work>(keyOf.work(id)) ?? { ...importGame('A game', files, comment), id, given: true as const };
  await keepAndOpen(w);
}

// ----- making: a game as one file -----------------------------------------------------------------------------------

// A game the person makes, as one zip archive that anyone can open in Play: its .ugm sources and lenses.json files at
// their paths, its own content beside the lenses.json that names it (lens.ts `Lenses.content`), and, when it holds
// files that came from this repository (paths under machines/), the MIT licence under which they may be passed on.
// The archive's comment says, in its first line, the game's name, and then who decides who gets it.
const MAKER_NOTE = 'A game made in UGM. Its maker decides who may see, play, use and share it.';
const REPOSITORY_NOTE = 'The files under machines/ that came from the UGM repository are UGM’s code, which may be passed on under the MIT licence in LICENSE-MIT.';

async function exportGame(w: Work): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const files: { name: string; bytes: Uint8Array }[] = w.files.map((f) => ({ name: f.file, bytes: enc.encode(f.text) }));
  const dir = dirOf((lensFilesOf(w)[0] ?? w.files[0]).file);
  for (const c of Object.values(w.content?.storages ?? {})) files.push({ name: dir + c.file, bytes: fromBase64(c.base64) });
  const fromRepository = w.files.some((f) => f.file.startsWith('machines/'));
  if (fromRepository) files.push({ name: 'LICENSE-MIT', bytes: enc.encode((await licences()).licence) });
  return zip(files, [w.name.replace(/[\r\n]+/g, ' '), MAKER_NOTE, ...(fromRepository ? [REPOSITORY_NOTE] : []), 'To play it, or to change a copy of your own, open this file on the Play page of UGM.'].join('\n'));
}

// A game from such an archive, as a new work of the person's own: its .ugm and lenses.json files, and the content
// that a lenses.json names beside it. The name is the first line of the archive's comment, or else the file's name.
function importGame(archive: string, files: { name: string; bytes: Uint8Array }[], comment: string): Work {
  const dec = new TextDecoder('utf-8', { fatal: true });
  const sources: Source[] = [];
  for (const f of files) if (f.name.endsWith('.ugm') || isLensFile({ file: f.name, text: '' })) sources.push({ file: f.name, text: dec.decode(f.bytes) });
  if (!sources.some((f) => f.file.endsWith('.ugm'))) throw new Error('it holds no .ugm file');
  let content: Content = null;
  for (const l of sources.filter(isLensFile)) {
    const data = JSON.parse(l.text) as { root?: unknown; content?: Record<string, unknown> };
    if (content || typeof data.root !== 'string' || typeof data.content !== 'object' || data.content === null) continue;
    const storages: Record<string, { file: string; base64: string }> = {};
    for (const [storage, name] of Object.entries(data.content)) {
      const found = files.find((f) => f.name === dirOf(l.file) + String(name));
      if (found) storages[storage] = { file: String(name), base64: toBase64(found.bytes) };
    }
    content = { root: data.root, storages };
  }
  const name = comment.split('\n')[0].trim() || archive.replace(/\.zip$/i, '').replace(/[-_]+/g, ' ');
  return { id: randomId(), name, files: sources, root: content?.root ?? null, content, updated: Date.now() };
}

const fromBase64 = (b: string): Uint8Array => Uint8Array.from(atob(b), (ch) => ch.charCodeAt(0));
function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Content for the person to change, apart from the description's, which stays as it is.
const ownContent = (c: Content): Content => c && structuredClone(c);

// A new game of the person's own, as a copy of a game that the machine has for that (listing.ts `About.starts`).
async function startFrom(machine: Listing, start: ListedStart): Promise<void> {
  const [t, { deflated }] = await Promise.all([describedOf(machine), start.module === null ? { deflated: {} } : siteModule<{ deflated: Record<string, string> }>(start.module)]);
  const content = ownContent(t.content);
  for (const [storage, base64] of Object.entries(deflated)) content!.storages[storage].base64 = toBase64(await inflate(base64));
  const w: Work = { id: randomId(), name: `My game from ${start.name}`, files: [...t.sources, ...(t.lenses ? [t.lenses] : [])].map((f) => ({ ...f })),
    root: t.roots[0], content, updated: Date.now() };
  await store.put(keyOf.work(w.id), w);
  history.replaceState(null, '', `?work=${w.id}`);
  openWork(w);
}

async function keepAndOpen(w: Work): Promise<void> {
  await store.put(keyOf.work(w.id), w);
  await learnAbouts(w.files);
  history.replaceState(null, '', `?work=${w.id}`);
  applied = null;
  openWork(w);
}
el('work-delete').onclick = async () => {
  const b = el<HTMLButtonElement>('work-delete');
  if (!work) return;
  if (b.dataset.confirm !== 'yes') {
    b.dataset.confirm = 'yes';
    b.textContent = 'Delete it from this browser';
    setTimeout(() => {
      delete b.dataset.confirm;
      b.textContent = 'Delete';
    }, 4000);
    return;
  }
  if (saveTimer !== null) clearTimeout(saveTimer);
  unsaved = null;
  const { id } = work;
  work = null; // of which nothing more is kept
  await store.remove(keyOf.work(id));
  await store.remove(keyOf.workPicture(id));
  location.href = location.pathname;
};
el('make-copy').onclick = async () => {
  const o = opened ?? (opening && { ...opening, root: null });
  if (!o) return;
  const w: Work = { id: randomId(), name: `${o.label} copy`, files: [...o.sources, ...o.lensFiles].map((f) => ({ ...f })), root: o.root, content: ownContent(o.content), updated: Date.now() };
  await store.put(keyOf.work(w.id), w);
  history.replaceState(null, '', `?work=${w.id}`);
  openWork(w);
  openPanel('make-panel');
  comesToCode = true;
  toCode();
};
// On a narrow window, a copy to edit is come to with its code in sight, whatever its lenses (lens-panel), which open above it,
// take of the page. comesToCode: the copy is opening, and its lenses do not show their content yet.
let comesToCode = false;
function toCode(): void {
  if (comesToCode && narrow.matches) el('make-panel').scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
}

// ----- making: content through lenses, and mods --------------------------------------------------------------------

// The content of every lens target before any change (base), and as the person has changed it (edited).
let lensState: { lenses: Lenses; base: Contents; edited: Contents } | null = null;
// The mod that the machine starts with, and the root's component that it is for.
let applied: { name: string; mod: Mod; component: string } | null = null;
const appliedTo = (root: string): Mod | null => (applied?.component === parseRoot(root).name ? applied.mod : null);
const startWith = (name: string, mod: Mod): void => {
  applied = { name, mod, component: parseRoot(opened!.root).name };
};
const pages = new Map<string, Map<string, number>>(); // by lens, what its editor shows (lensview.ts)

const lensOf = (name: string): Lens | undefined => lensState?.lenses.lenses.find((l) => l.name === name);

// In a game the person is making, the content of a host storage that the game has its own content for is the
// person's to change: an edit to it through a lens is made in that content itself, kept with the game, and written
// into the running machine at once. Every other edit is kept apart from the content, as a mod.
function ownTarget(key: string): { file: string; base64: string } | null {
  const c = work?.content;
  if (!c || !opened || c.root !== opened.root || !key.startsWith('storage:')) return null;
  return c.storages[key.slice('storage:'.length)] ?? null;
}
const isOwnLens = (l: Lens): boolean => ownTarget(targetKey(l.target)) !== null;
// Whether everything that the lenses show is the person's own, so that no change is a mod.
const ownOnly = (): boolean => (opened?.lenses.lenses.length ?? 0) > 0 && opened!.lenses.lenses.every(isOwnLens);

function onContents(base: Record<string, Uint8Array>, current: Record<string, Uint8Array>, mod: Mod | null, modError: string | null): void {
  const lenses = opened?.lenses;
  if (!lenses) return;
  const same = lensState?.lenses.machine === lenses.machine;
  const own = ownOnly();
  el('lens-title').textContent = own ? 'Draw and tune' : 'Change this game';
  el('lens-note-mod').hidden = own;
  el('lens-note-own').hidden = !own;
  // Edits of a game's own content already reach the running game, so there is only one thing to show.
  el('lens-source-row').hidden = own;
  if (own) el<HTMLSelectElement>('lens-source').value = 'start';
  lensState = { lenses, base: new Map(Object.entries(base)), edited: new Map(Object.entries(current).map(([k, v]) => [k, v.slice()])) };
  if (!same) {
    pages.clear();
    forgetLensHistory();
  }
  if (mod === null) applied = null;
  if (modError !== null && opened?.game?.changed) void notChanged(opened.game).catch((e: Error) => showError(notOpened(e)));
  arrived = null;
  // The bytes that the mod changes by themselves are no changes made through a lens.
  for (const e of mod?.edits ?? []) if ('target' in e) lensState.edited.get(e.target)?.set(lensState.base.get(e.target)!.subarray(e.offset, e.offset + e.bytes.length / 2), e.offset);
  numbers.causes.started(mod);
  numbers.rule.forget();
  words.patched();
  numbers.running(mod?.rules ?? null, modError === null);
  const problems = el('mod-problems');
  problems.hidden = modError === null;
  problems.textContent = modError === null ? '' : `The mod was not applied: ${modError}`;
  const sel = el<HTMLSelectElement>('lens');
  const keep = sel.value;
  sel.replaceChildren(...lenses.lenses.map((l) => make('option', { value: l.name, textContent: l.name })));
  sel.value = same && lenses.lenses.some((l) => l.name === keep) ? keep : opensOn(lenses, lensState.edited);
  // A few are all in sight; many are in a list.
  const few = lenses.lenses.length <= MOST_CHIPS;
  el('lens-choice').hidden = few;
  el('lens-chips').hidden = !few;
  el('lens-chips').replaceChildren(...(few ? lenses.lenses : []).map((l) => {
    const b = make('button', { type: 'button', className: 'toggle-chip', dataset: { lens: l.name } }, l.name);
    b.onclick = () => {
      sel.value = l.name;
      renderLens();
    };
    return b;
  }));
  if (showingLive()) {
    liveState = null;
    post({ t: 'read' });
  }
  renderLens();
  renderEditCount();
  renderRunning();
  void renderMods();
  toCode();
  comesToCode = false;
}

const MOST_CHIPS = 16;
// The lens to open on: of those that show something, the one that is made of the most others, such as a level, which is made
// of tiles, which are made of colours; else the first.
function opensOn({ lenses }: Lenses, contents: Contents): string {
  // above: the lenses that this one is a part of, which can also be parts of it, as a thing can name the thing that it follows.
  const depth = (l: Lens, above: Lens[] = []): number => Math.max(0, ...lenses
    .filter((x) => (x.name === l.indexes || picksFrom(l.view).includes(x.name)) && x !== l && !above.includes(x))
    .map((x) => 1 + depth(x, [...above, l])));
  const shows = (v: Value): boolean => (Array.isArray(v) ? v.some(shows) : typeof v === 'object' ? Object.values(v).some(shows) : v !== 0 && v !== '');
  const best = [...lenses].sort((a, b) => depth(b) - depth(a)).find((spec) => {
    const c = contents.get(targetKey(spec.target));
    if (!c?.some((b) => b !== 0)) return false;
    try {
      return shows(decode(fix(spec, { lenses } as Lenses, (k) => contents.get(k)), c));
    } catch {
      return false; // it is placed by content that does not place it yet
    }
  });
  return (best ?? lenses[0])?.name ?? '';
}

// The running machine's content of every lens target, as last read, and as it was when read (to mark changes).
let liveState: { read: Contents; now: Contents } | null = null;
const showingLive = (): boolean => el<HTMLSelectElement>('lens-source').value === 'live';

let writes = 0; // writes sent whose answer has not come yet; their answer only confirms what the editor shows

function onLive(contents: Record<string, Uint8Array>): void {
  if (writes > 0) return void writes--;
  const now = new Map(Object.entries(contents));
  // After a write, what was read before stays the reference for marking changes.
  liveState = { read: liveState?.read ?? new Map([...now].map(([k, v]) => [k, v.slice()])), now };
  if (showingLive()) renderLens();
}

function renderLens(): void {
  const st = lensState;
  const spec = lensOf(el<HTMLSelectElement>('lens').value);
  for (const b of el('lens-chips').querySelectorAll<HTMLElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.lens === spec?.name));
  el('lens-about').hidden = ownOnly();
  const live = showingLive();
  el('mod-tools').hidden = ownOnly();
  el('live-note').hidden = !live;
  el('lens-read').hidden = !live;
  if (!st || !spec || (live && !liveState)) return void el('lens-editor').replaceChildren();
  const key = targetKey(spec.target);
  const shown = live ? liveState!.now : st.edited;
  const before = live ? liveState!.read : st.base;
  // A lens that other content places is shown where that content places it now.
  let lens: Lens;
  try {
    lens = fix(spec, st.lenses, (k) => shown.get(k));
  } catch (e) {
    el('lens-about').textContent = key;
    return void el('lens-editor').replaceChildren(make('p', { className: 'muted', textContent: `This lens shows nothing in this content: ${(e as Error).message}.` }));
  }
  el('lens-about').textContent = `${key}${lens.at ? ` from bit ${lens.at}` : ''}`;
  const set = (path: Path, v: Value) => {
    const c = shown.get(key)!;
    try {
      const next = encodePart(lens, path, v, c);
      el('lens-error').hidden = true;
      rememberLens(lens.name, key, live, c, next);
      putLens(key, live, next);
    } catch (e) {
      el('lens-error').hidden = false;
      el('lens-error').textContent = (e as Error).message;
    }
  };
  // The other lenses, as they show the same contents, for the lenses this one indexes or is one per (lensview.ts).
  const decoded = new Map<string, Value>();
  const related: Related = (name) => {
    const found = lensOf(name);
    const c = found && shown.get(targetKey(found.target));
    if (!found || !c) return null;
    let l: Lens;
    try {
      l = fix(found, st.lenses, (k) => shown.get(k));
    } catch {
      return null;
    }
    if (!decoded.has(name)) decoded.set(name, decode(l, c));
    return { lens: l, value: decoded.get(name)! };
  };
  const meanings: Meanings = (name) => {
    const says = st.lenses.lenses.find((l) => l.one_per === name && 'array' in l.view && 'enum' in l.view.of);
    return says ? (related(says.name)?.value as Value[] | undefined)?.map(String) ?? null : null;
  };
  if (!pages.has(lens.name)) pages.set(lens.name, new Map());
  el('lens-editor').replaceChildren(lensView(lens, decode(lens, shown.get(key)!), decode(lens, before.get(key)!), set, pages.get(lens.name)!, related, meanings));
}

// Puts new content for a lens target where the editor shows it: into the person's changes (or, in a game they are
// making, into its own content, kept with it and written into the running machine), or into the running machine.
function putLens(key: string, live: boolean, bytes: Uint8Array): void {
  const st = lensState;
  if (!st) return;
  (live ? liveState?.now : st.edited)?.set(key, bytes);
  const mine = live ? null : ownTarget(key);
  if (mine) {
    st.base.set(key, bytes);
    mine.base64 = toBase64(bytes);
    saveWork();
  }
  if (live || mine) {
    writes++;
    post({ t: 'write', contents: { [key]: bytes.slice() } });
  }
  if (!live) renderEditCount();
}

// The history of changes made through the lenses, for undo and redo: each step is one target's content before and
// after it. Changes to one lens's target within LENS_STROKE_MS of each other (a stroke of painting) are one step.
type LensStep = { lens: string; key: string; live: boolean; before: Uint8Array; after: Uint8Array; at: number };
const lensSteps: LensStep[] = [];
let lensAt = -1; // the last step done
const LENS_STROKE_MS = 600;

function rememberLens(lens: string, key: string, live: boolean, before: Uint8Array, after: Uint8Array): void {
  const last = lensSteps[lensAt];
  const now = Date.now();
  lensSteps.length = lensAt + 1;
  if (last && last.lens === lens && last.key === key && last.live === live && now - last.at < LENS_STROKE_MS) {
    last.after = after;
    last.at = now;
  } else {
    lensSteps[++lensAt] = { lens, key, live, before: before.slice(), after, at: now };
  }
  showLensHistory();
}

function showLensHistory(): void {
  el<HTMLButtonElement>('lens-undo').disabled = lensAt < 0;
  el<HTMLButtonElement>('lens-redo').disabled = lensAt >= lensSteps.length - 1;
}

// Undoes (-1) or redoes (1) a step, showing the lens it was made through.
function travelLens(by: -1 | 1): void {
  const step = by < 0 ? lensSteps[lensAt] : lensSteps[lensAt + 1];
  if (!step || !lensState) return;
  lensAt += by;
  step.at = 0; // a change after an undo or redo is a step of its own
  el<HTMLSelectElement>('lens').value = step.lens;
  el<HTMLSelectElement>('lens-source').value = step.live ? 'live' : 'start';
  putLens(step.key, step.live, (by < 0 ? step.before : step.after).slice());
  renderLens();
  showLensHistory();
}

function forgetLensHistory(): void {
  lensSteps.length = 0;
  lensAt = -1;
  showLensHistory();
}

el('lens-undo').onclick = () => travelLens(-1);
el('lens-redo').onclick = () => travelLens(1);
el('lens-panel').addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.target as HTMLElement).matches('input, textarea, select')) return;
  const k = e.key.toLowerCase();
  if (k !== 'z' && k !== 'y') return;
  e.preventDefault();
  e.stopPropagation();
  travelLens(k === 'y' || e.shiftKey ? 1 : -1);
});

// The person's changes, as a mod: one lens edit for each number or symbol that differs from the base content, and one
// raw edit for each byte that they changed by itself. (Where
// two lenses show the same bits, a change shows through both, and the mod holds both edits, which write the same.)
function changes(): Mod | null {
  const st = lensState;
  if (!st) return null;
  const edits: Edit[] = [];
  const base: Record<string, string> = {};
  // Lenses that other content places come last, fixed where the edited content places them, so that a mod's edits
  // of that content come first and its edits through those lenses land where the person made them.
  const order = [...st.lenses.lenses.filter((x) => !isOwnLens(x) && !x.measures), ...st.lenses.lenses.filter((x) => !isOwnLens(x) && x.measures)];
  for (const spec of order) {
    const key = targetKey(spec.target);
    let l: Lens;
    try {
      l = fix(spec, st.lenses, (k) => st.edited.get(k));
    } catch {
      continue; // it shows nothing in the edited content, so nothing was changed through it
    }
    const found = lensEdits(l.name, decode(l, st.base.get(key)!), decode(l, st.edited.get(key)!));
    if (found.length > 0) for (const k of [key, ...placedBy(spec, st.lenses)]) base[k] = fingerprint(st.base.get(k)!);
    edits.push(...found);
  }
  // A byte of the content that the person changed by itself (causes.ts) holds what they put there, whatever a lens shows.
  edits.push(...numbers.causes.edits);
  return { format: MOD_FORMAT, machine: st.lenses.machine, base: { ...base, ...numbers.causes.base }, edits, ...(numbers.rules === null ? {} : { rules: numbers.rules }) };
}
// How many changes a mod makes: its edits, and its rules as one.
const sizeOf = (mod: Mod | null): number => (mod?.edits.length ?? 0) + (mod?.rules === undefined ? 0 : 1);

function renderEditCount(): void {
  const n = sizeOf(changes());
  el('edit-count').textContent = n === 0 ? 'No changes' : `${n} ${n === 1 ? 'change' : 'changes'}`;
  el('edit-count').dataset.count = String(n);
  el<HTMLButtonElement>('mod-save').disabled = n === 0;
  el<HTMLButtonElement>('edits-discard').disabled = n === 0;
  if (n > 0) el<HTMLDetailsElement>('mod-tools').open = true;
  showKeep();
}

function renderRunning(): void {
  const r = el('mod-running');
  if (!applied) return void r.replaceChildren('The machine is running with its content as it is.');
  if (opened?.game?.changed && sameChanges(applied.mod, opened.game.changed.mod)) return void r.replaceChildren(`The machine is running with the changes “${applied.name}”, which are kept in this version of the game.`);
  // A version of a game is run with the changes that are kept in it; anything else, with none.
  const version = opened?.game?.changed;
  const off = make('button', { className: 'link', textContent: version ? 'Run with the kept changes alone' : 'Run without it' });
  off.onclick = () => {
    startAs(version ? versionOf(opened!.game!) : null, opened!.root);
    restart();
  };
  r.replaceChildren(`The machine is running with the mod “${applied.name}”. `, off);
}

// ----- a game with changes, among the person's games, and given to someone by a link (changed.ts) ---------------------

const marksOf = ({ changed, play, apart }: Version): Pick<Game, 'changed' | 'play' | 'apart'> => ({ ...(changed && { changed }), ...(play && { play }), ...(apart && { apart }) });
const versionOf = (g: Game): Version | null => (isVersion(g) ? { id: g.id, ...marksOf(g) } : null);
// What the machine starts with: a version's changes, or nothing.
function startAs(version: Version | null, root: string): void {
  applied = version?.changed ? { name: version.changed.name, mod: version.changed.mod, component: parseRoot(root).name } : null;
}
// The directory of the open machine whose changes can be kept and given to someone: of a game among the person's or that UGM
// serves, or of a description that plays without a setup. null: the person makes the game itself, or nothing is played.
function keepsChanges(): string | null {
  if (!opened || work) return null;
  if (opened.game) return opened.game.machine;
  const { sources } = opened;
  const machine = [...descriptions].find(([, d]) => d.sources === sources)?.[0];
  return machine !== undefined && !listingOf(machine).setUp ? machine : null;
}

// The version that a link gave, until it has started; and one whose game the person is still to open.
let arrived: string | null = null;
let awaited: { machine: string; version: Version } | null = null;
// Asks the person for their copy of a game that this browser has only saves or changes of.
function openCopy(game: Game): void {
  const version = versionOf(game);
  if (version) awaited = { machine: game.machine, version };
  el('file').click();
}

// Under the game: whose changes it is played with, and the game without them.
// What to say once the game that is opened next is open: why the changes of a link are not in it; that it was kept.
let notPut: string | null = null;
let saidKept: string | null = null;
function renderVersion(): void {
  const line = el('version');
  const game = opened?.game;
  line.hidden = !game?.changed && !game?.apart && notPut === null;
  if (game?.changed) {
    const plain = make('button', { className: 'link', textContent: 'Play it unchanged' });
    plain.onclick = () => leaveGame(() => void playUnchanged(game).catch((e: Error) => showError(notOpened(e))));
    line.replaceChildren(make('strong', {}, `“${game.changed.name}”`), game.changed.sent ? `: ${game.name} with changes from a link. Its makers had no part in them. ` : `: ${game.name} with your changes. `, plain);
  } else line.replaceChildren(notPut ?? (game?.apart === 'taken' ? 'You took this game over from someone’s play. It has saves of its own, in this browser.' : game?.apart ? 'You started this game afresh, apart from your other one. It has saves of its own.' : ''));
  notPut = null;
  el<HTMLInputElement>('mod-name').value = game?.changed?.name ?? '';
  el('change-link-row').hidden = true;
  el('change-said').hidden = true;
  if (saidKept !== null) saidOfChanges(saidKept);
  saidKept = null;
}

// Plays the game that a version is of, as it is.
async function playUnchanged(game: Game): Promise<void> {
  const listing = listingOf(game.machine);
  const served = servedGame(game);
  if (served) return playServed(listing, served);
  if (game.setup === '') {
    const m = descriptions.get(game.machine)!;
    startAs(null, game.root);
    address(playAddress(game.machine));
    return open(m.sources, m.about.name, game.root, m.content, m.roots, m.lenses ? [m.lenses] : []);
  }
  const { id: _, changed: __, play: ___, apart: ____, ...as } = game;
  const base = (await games()).find((g) => !isVersion(g) && g.machine === as.machine && g.files.join() === as.files.join());
  if (base && as.files.length > 0) {
    address(gameAddress(base));
    return goOn(base, listing);
  }
  return startFiles(listing, (await filesOfGame(game))!, null);
}

// The changes of a version could not be put in its game: it was made for another edition of the game, or for an earlier
// description of the machine. One that a link has just given is not kept, and the game plays as it is.
async function notChanged(game: Game): Promise<void> {
  const why = `The changes “${game.changed!.name}” can’t be put in this copy of ${game.name}, which is not the one that they were made for or runs on a newer description of its machine. It plays without them.`;
  if (arrived !== game.id) return showError(why);
  notPut = why;
  await playUnchanged(game);
  await forgetGame(game);
}

// The person's changes, and the version of the game that they make.
const liveParts = (mod: Mod | null): string => JSON.stringify((mod?.edits ?? []).filter((e) => 'lens' in e));
function showKeep(): void {
  const mod = changes();
  const n = sizeOf(mod);
  const was = opened?.game?.changed;
  const name = el<HTMLInputElement>('mod-name').value.trim();
  el('change-tools').hidden = keepsChanges() === null;
  el('change-keep').textContent = was ? 'Keep these changes' : 'Keep in your games';
  el<HTMLButtonElement>('change-keep').disabled = n === 0 || (was !== undefined && sameChanges(mod, was.mod) && (name === '' || name === was.name));
  el<HTMLButtonElement>('change-share').disabled = n === 0;
  el('unkept').hidden = keepsChanges() === null || n === 0 || (was !== undefined && sameChanges(mod, was.mod));
}
el('unkept-go').onclick = () => {
  openPanel('mod-tools').scrollIntoView({ block: 'nearest' });
  el('mod-name').focus();
};
el('mod-name').addEventListener('input', showKeep);
// A panel that gives the person a link says so in its own line, and shows the link in its own row: `change` (the changes to a
// game), `work` (a game that they make) and `play` (how they played one).
type Shares = 'change' | 'work' | 'play';
function saidOf(where: Shares, text: string): void {
  el(`${where}-said`).hidden = false;
  el(`${where}-said`).textContent = text;
}
const saidOfChanges = (text: string): void => saidOf('change', text);
async function showLink(where: Shares, link: string, title: string, opens: string): Promise<void> {
  el(`${where}-link-row`).hidden = false;
  const field = el<HTMLInputElement>(`${where}-link`);
  field.value = link;
  field.dataset.title = title;
  el(`${where}-send`).hidden = !('share' in navigator);
  const copied = await copyLink(where);
  saidOf(where, `${copied ? 'The link is copied.' : 'Here is the link.'} ${opens}${link.length > 2000 ? ` It is ${link.length.toLocaleString()} characters long, and some programs cut long links: try it once you have sent it.` : ''}`);
}
async function copyLink(where: Shares): Promise<boolean> {
  const field = el<HTMLInputElement>(`${where}-link`);
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch { // the browser did not let the page do it by itself
    field.select();
    return false;
  }
}
for (const where of ['change', 'work', 'play'] as const) {
  el(`${where}-copy`).onclick = () => void copyLink(where).then((copied) => saidOf(where, copied ? 'The link is copied.' : 'This browser does not let the page copy it. It is selected, so you can copy it.'));
  el(`${where}-send`).onclick = () => {
    const { value, dataset } = el<HTMLInputElement>(`${where}-link`);
    void navigator.share({ title: dataset.title, url: value }).catch(() => {}); // the person chose not to
  };
}

// Puts the open game with the person's changes among their games, with a copy of its saves, or keeps the changes in the
// version that it is; and goes on with it from where it is, or, when changes are still to be put in its content, from its
// start.
async function keepChanges(): Promise<void> {
  const machine = keepsChanges();
  if (machine === null || !(await numbers.settled())) return;
  const o = opened!;
  const made = changes();
  if (!made || sizeOf(made) === 0) return;
  keepForGood();
  const { mod } = await seal(made);
  const { play, apart: _, ...from }: Partial<Game> = o.game ?? {};
  const was = play ? undefined : from.changed;
  const name = el<HTMLInputElement>('mod-name').value.trim() || was?.name || 'My version';
  const base: Game = o.game ? from as Game : { id: '', name: o.label, machine, setup: '', root: o.root, files: [], opened: 0 };
  const game: Game = { ...base, id: was ? base.id : randomId() + randomId(), changed: { name, mod, ...(was?.sent && sameChanges(mod, was.mod) ? { sent: true } : {}) } };
  const goesOn = began() && !together.plan && liveParts(made) === liveParts(applied?.mod ?? null);
  await written;
  if (!was) {
    const own = o.game ? placeOf(base.id) : '';
    const comes = /^(?:(?:save|media|disk|touch|setup-game|before)\/)/;
    const here = (key: string): boolean => o.game !== null || [`save/${o.root}/`, `media/${o.root}/`, keyOf.touch(o)].some((k) => key.startsWith(k));
    for (const k of await store.keys(own)) {
      const key = k.slice(own.length);
      if (comes.test(key) && here(key)) await store.put(placeOf(game.id) + key, await store.get<unknown>(k));
    }
  }
  await store.put(keyOf.game(game.id), game);
  await store.remove(keyOf.left(game));
  if (goesOn) await new Promise<void>((then) => {
    leaving = { then, pictureKept: keepPicture(game), at: game };
    post({ t: 'snapshot', left: true });
  });
  address(gameAddress(game));
  saidKept = `Kept in your games as “${name}”${was ? '' : ', with saves of its own. The game itself stays as it was'}.`;
  await goOn(game, listingOf(machine));
}

// Gives the person a link that holds their changes.
async function shareChanges(): Promise<void> {
  const machine = keepsChanges();
  if (machine === null || !(await numbers.settled())) return;
  const made = changes();
  if (!made || sizeOf(made) === 0) return;
  const { mod, problems } = await seal(made);
  if (problems.length > 0) return saidOfChanges(`A link can’t hold these changes, because it would hold content that is not yours: ${problems.join('; ')}.`);
  const game = opened!.game;
  const served = servedGame(game)?.id;
  const name = el<HTMLInputElement>('mod-name').value.trim() || game?.changed?.name || 'Changes';
  const sent: Sent = { game: game?.name ?? opened!.label, machine, ...(served === undefined ? {} : { served }), files: served === undefined ? game?.files ?? [] : [], changed: { name, mod } };
  const at = served !== undefined ? playAddress(machine, served) : game && game.setup !== '' ? '' : playAddress(machine);
  const link = `${location.origin}${location.pathname}${at}${await hashOf(sent)}`;
  if (link.length > LONGEST) return saidOfChanges('These changes are too many for a link. Save them as a mod, export it, and send the file.');
  const opens = served !== undefined || !game || game.setup === '' ? `Whoever opens it plays ${sent.game} with your changes.` : `Whoever opens it is asked for their own copy of ${sent.game}, and plays it with your changes.`;
  await showLink('change', link, `${sent.game}: ${name}`, `${opens} The changes are in the link itself, and UGM’s site keeps nothing of them.`);
}
el('change-keep').onclick = () => void keepChanges().catch((e: Error) => showError(notOpened(e)));
el('change-share').onclick = () => void shareChanges().catch((e: Error) => saidOfChanges(`The link can’t be made: ${e.message}`));

// Plays a version of a game that a link or a file gave: at once when UGM serves the game or this browser has its files; otherwise
// the library asks the person to open their copy of it. title: what the version is, for then. Returns whether it plays.
async function playSent({ game, machine, served, files }: GamePlayed, version: Version, title: string, note: string): Promise<boolean> {
  const listing = machines.find((m) => m.name === machine);
  if (!listing) throw new Error('this UGM does not have the machine that it is for');
  const { id } = version;
  const here = await store.get<Game>(keyOf.game(id));
  if (here && await hasFiles(here)) {
    address(gameAddress(here));
    await goOn(here, listing);
    return true;
  }
  arrived = id;
  const asServed = served === undefined ? undefined : listing.games.find((g) => g.id === served);
  if (asServed) {
    await playServed(listing, asServed, asServed.values, version);
    return true;
  }
  if (!listing.setUp) {
    await playAlone(listing, version);
    return true;
  }
  const mine = await filesOfGame({ machine, files, ...version });
  if (mine) {
    await startFiles(listing, mine, version);
    return true;
  }
  awaited = { machine, version };
  el('sent').hidden = false;
  el('sent-title').textContent = title;
  el('sent-note').textContent = note;
  el('sent-machine').textContent = listing.about.name;
  return false;
}
// A version of a description that plays without a setup.
async function playAlone(listing: Listing, version: Version): Promise<void> {
  const m = await describedOf(listing);
  const alone: Game = { id: version.id, name: m.about.name, machine: listing.name, setup: '', root: version.as?.root ?? m.roots[0], files: [], opened: Date.now(), ...marksOf(version) };
  address(gameAddress(alone));
  await goOn(alone, listing);
}
// The changes say which version it is, and so does a play, so that a link opened again goes on with it.
const idOf = (x: unknown): string => sha256(new TextEncoder().encode(JSON.stringify(x))).slice(0, 32);
const playChanges = ({ changed, ...sent }: Sent): Promise<boolean> => playSent(sent, { id: idOf([sent.machine, sent.served ?? null, sent.files, changed]), changed }, `“${changed.name.slice(0, NAME_LENGTH)}” changes ${sent.game}.`,
  'Someone made these changes and gave you a link to them. To play it, open your own copy of the game, made for this machine:');
async function playPlay(text: string): Promise<boolean> {
  const { changed, play, setup, root, command, ...sent } = await playIn(text);
  leaveWork();
  return playSent(sent, { id: idOf(text), ...(changed && { changed }), play, as: { setup, root, command } }, `Someone played ${sent.game}, and gave you their play to watch.`,
    'It holds the buttons that they pressed, and nothing of the game. To watch it, and to take over when you like, open your own copy of the game, made for this machine:');
}

// ----- a play that the person watches, and theirs given to someone (plays.ts) -------------------------------------------

// Whether the person watches a play: while it lasts, or once it has ended and until the game is theirs.
let watches: 'on' | 'over' | null = null;
let begunWatching = false; // whether the worker has said that the machine is the play's
function showWatch(now: 'on' | 'over' | null): void {
  watches = now;
  begunWatching = false;
  document.body.classList.toggle('watching', now !== null);
  el('watch').hidden = now === null;
  el('watch-skip').hidden = now === 'over';
  el('watch-again').hidden = now !== 'over';
  el('watch-take').textContent = now === 'over' ? 'Play on from here' : 'Take over';
  el('watch-says').textContent = now === 'over' ? 'This is where they stopped.' : 'You are watching how someone played this.';
  skipping(false);
  refit();
}
// Runs the machine as fast as this computer can until the play ends.
function skipping(on: boolean): void {
  el<HTMLButtonElement>('watch-skip').disabled = on;
  el('watch-skip').textContent = on ? 'Skipping…' : 'Skip to the end';
  if (opened) post({ t: 'speed', factor: on ? null : speedFactor() }); // with nothing open yet, onOpened tells it
}
function watchTo(tick: number, watching: boolean): void {
  const play = opened?.game?.play;
  if (watches === null || !play) return;
  if (watching) begunWatching = true;
  else if (begunWatching) return void takeOver().catch((e: Error) => showError(notOpened(e)));
  const { clock } = opened!.info;
  el<HTMLProgressElement>('watch-bar').max = play.end.tick;
  el<HTMLProgressElement>('watch-bar').value = tick;
  el('watch-time').textContent = clock ? `${machineTime(tick, clock)} of ${machineTime(play.end.tick, clock)}` : '';
}
function watchOver(same: boolean): void {
  if (watches === null) return;
  showWatch('over');
  begunWatching = true;
  if (!same) el('watch-says').textContent = 'This is where they stopped. It may have gone differently for them: UGM has changed how it runs this game since.';
}
// The person presses the game's buttons while someone else plays.
function tellWatching(): void {
  if (watches === 'on') el('watch-says').textContent = 'They are still playing. To play yourself, choose Take over.';
}

// The machine goes on as the person's: the play becomes a game among theirs, and stays there to be watched again.
async function takeOver(): Promise<void> {
  const o = opened!;
  const { play: _, id, ...was } = o.game!;
  const game: Game = { ...was, id: randomId() + randomId(), opened: Date.now(), apart: 'taken' };
  o.game = game; // at once, so that what the machine writes from now on is this game's
  showWatch(null);
  const own = placeOf(id);
  for (const k of await store.keys(own)) {
    const to = placeOf(game.id) + k.slice(own.length);
    if (!(await store.has(to))) await store.put(to, await store.get<unknown>(k));
  }
  await store.put(keyOf.game(game.id), game);
  if (opened !== o) return;
  address(gameAddress(game));
  renderVersion();
  el('saves-panel').hidden = false;
  await renderStates();
  await renderContent();
  void keepOpened([location.search], loadedHere());
}
el('watch-take').onclick = () => {
  wantRunning = true;
  post({ t: 'take-over' });
  post({ t: 'run' });
};
el('watch-skip').onclick = () => {
  skipping(true);
  // A machine that runs already may have ended the play by now, and would take a 'run' as the person's playing on from there.
  if (wantRunning) return;
  wantRunning = true;
  post({ t: 'run' });
};
el('watch-again').onclick = () => {
  const play = opened?.game?.play;
  if (!play) return;
  showWatch('on');
  begunWatching = true;
  wantRunning = true;
  post({ t: 'watch', play });
  post({ t: 'run' });
};

// The play is of another copy of the game, or of a machine that UGM has changed.
async function notWatched(why: string): Promise<void> {
  const game = opened?.game;
  if (!game?.play) return;
  showWatch(null);
  notPut = `The play can’t be shown: ${why}. This is the game itself.`;
  await playUnchanged(game);
  await forgetGame(game);
}

// What the machine was given since its first tick, and where it is.
type GivenNow = { given: KeptGiven; end: Play['end'] };
const givenAsked: ((g: GivenNow) => void)[] = [];
const askGiven = (): Promise<GivenNow> => new Promise((resolve) => {
  givenAsked.push(resolve);
  post({ t: 'given' });
});
const saidOfPlay = (text: string): void => saidOf('play', text);

// The person's play up to now, or null when it cannot be given, once the panel says why.
async function playNow(): Promise<{ play: PlayGiven; long: string } | null> {
  const machine = keepsChanges();
  if (machine === null) return null;
  const o = opened!;
  const { game } = o;
  const served = servedGame(game)?.id;
  const { given: all, end } = await askGiven();
  // What a game of the person's own has saved may hold something of the game, which is not theirs to give.
  const given: KeptGiven = 'loads' in all && all.loads.some((l) => l.bytes) && game && game.setup !== '' && served === undefined ? { why: 'saves' } : all;
  el('play-link-row').hidden = true;
  el('play-afresh').hidden = !('why' in given);
  const afresh = ' Start the game afresh to play it for someone: your saves stay as they are, in the game that you have now.';
  if ('why' in given) {
    saidOfPlay({
      saves: `This game started with what you had saved in it before, which is not in a link or a file of your play.${afresh}`,
      changed: `Something other than your buttons changed the machine while it ran, such as another disk or a number that you set, which this can’t hold.${afresh}`,
      unknown: `This game goes on from before UGM kept what you press.${afresh}`,
    }[given.why]);
    return null;
  }
  if (end.tick === 0) {
    saidOfPlay('Play first: it holds what you do from the start of the game to where you are.');
    return null;
  }
  const mod = appliedTo(o.root);
  const sealed = mod && await seal(mod);
  if (sealed && sealed.problems.length > 0) {
    saidOfPlay(`Your changes to the game can’t be given with it, because they hold content that is not yours: ${sealed.problems.join('; ')}.`);
    return null;
  }
  const command = game && game.setup !== '' ? (await store.get<SetupGame>(keyOf.setupGame(o, game.setup)))?.command ?? '' : '';
  const play: PlayGiven = {
    game: game?.name ?? o.label, machine, ...(served === undefined ? {} : { served }), files: served === undefined ? game?.files ?? [] : [], setup: game?.setup ?? '', root: o.root, command,
    ...(sealed ? { changed: { name: applied!.name.slice(0, NAME_LENGTH) || 'Changes', mod: sealed.mod } } : {}), play: { ...given, end },
  };
  // A file holds the same as a link, and is opened under the same limit (links.ts).
  if (playToBytes(play).length > MOST) {
    el('play-afresh').hidden = false;
    saidOfPlay(`What this game had saved, with what you pressed, is too much for a link or a file.${afresh}`);
    return null;
  }
  return { play, long: machineTime(end.tick, o.info.clock!) };
}
const needsCopy = ({ served, setup, game }: PlayGiven): string => (served !== undefined || setup === '' ? '' : ` They are asked for their own copy of ${game}, which is not in it.`);
async function sharePlay(): Promise<void> {
  const now = await playNow();
  if (!now) return;
  const { play, long } = now;
  const at = play.served !== undefined ? playAddress(play.machine, play.served) : play.setup !== '' ? '' : playAddress(play.machine);
  const link = `${location.origin}${location.pathname}${at}${await hashOfPlay(play)}`;
  if (link.length > LONGEST) return saidOfPlay(`Your play of ${long} is too much for a link. Save it as a file, and send that.`);
  await showLink('play', link, `How I played ${play.game}`, `Whoever opens it watches your play of ${long}, and can take over.${needsCopy(play)}`);
}
async function savePlay(): Promise<void> {
  const now = await playNow();
  if (!now) return;
  const { play, long } = now;
  download(`${slug(play.game)}${PLAY_FILE}`, await hashOfPlay(play), 'application/octet-stream');
  saidOfPlay(`Your play of ${long} is saved as a file. Whoever opens it with Open a game…, on UGM’s Play page, watches it, and can take over.${needsCopy(play)}`);
}
// Starts the open game from its beginning, as a game of its own without the person's saves.
async function startAfresh(): Promise<void> {
  const machine = keepsChanges();
  if (machine === null) return;
  const o = opened!;
  const listing = listingOf(machine);
  const { game } = o;
  const command = game && game.setup !== '' ? (await store.get<SetupGame>(keyOf.setupGame(o, game.setup)))?.command ?? '' : '';
  const version: Version = { id: randomId() + randomId(), ...(game?.changed && { changed: game.changed }), apart: 'afresh', as: { setup: game?.setup ?? '', root: o.root, command } };
  await new Promise<void>((then) => leaveGame(then));
  wantRunning = true;
  const served = servedGame(game);
  if (served) return playServed(listing, served, served.values, version);
  if (!game || game.setup === '') return playAlone(listing, version);
  return startFiles(listing, (await filesOfGame(game))!, version);
}
const orSay = (what: Promise<void>): void => void what.catch((e: Error) => saidOfPlay(`That can’t be done: ${e.message}`));
el('play-share').onclick = () => orSay(sharePlay());
el('play-save').onclick = () => orSay(savePlay());
el('play-afresh').onclick = () => orSay(startAfresh());

window.addEventListener('hashchange', () => { if (holdsChanges(location.hash) || holdsGame(location.hash) || holdsPlay(location.hash)) location.reload(); });

async function renderMods(): Promise<void> {
  const st = lensState;
  if (!st) return;
  const items: HTMLLIElement[] = [];
  for (const k of await store.keys(keyOf.mods(st.lenses.machine))) {
    const kept = await store.get<KeptMod>(k);
    if (!kept) continue;
    const apply = make('button', { textContent: 'Apply', className: 'button small' });
    apply.onclick = () => {
      numbers.show(kept.mod.rules ?? null);
      startWith(kept.name, kept.mod);
      restart();
    };
    const save = make('button', { textContent: 'Export', className: 'button small' });
    save.onclick = () => download(`${slug(kept.name)}.mod.json`, JSON.stringify(kept.mod, null, 1) + '\n', 'application/json');
    const remove = make('button', { textContent: 'Delete', className: 'button small quiet' });
    remove.onclick = () => void store.remove(k).then(renderMods);
    const n = kept.mod.edits.length;
    const holds = [...(n > 0 || kept.mod.rules === undefined ? [`${n} ${n === 1 ? 'edit' : 'edits'}`] : []), ...(kept.mod.rules === undefined ? [] : ['rules'])].join(' and ');
    items.push(make('li', { dataset: { mod: kept.name } },
      make('span', { className: 'state-tick' }, kept.name),
      make('span', { className: 'state-meta' }, `${holds} · ${new Date(kept.saved).toLocaleString()}`),
      make('span', { className: 'state-actions' }, apply, ' ', save, ' ', remove)));
  }
  el('mods').replaceChildren(...items);
}

async function keepMod(name: string, mod: Mod): Promise<void> {
  await store.put(`${keyOf.mods(mod.machine)}${String(Date.now()).padStart(16, '0')}`, { name, saved: Date.now(), mod } satisfies KeptMod);
  await renderMods();
}

el('lens').onchange = renderLens;
el('lens-source').onchange = () => {
  liveState = null;
  if (showingLive()) post({ t: 'read' });
  renderLens();
};
el('lens-read').onclick = () => {
  liveState = null;
  post({ t: 'read' });
};
el('edits-run').onclick = async () => {
  if (!(await numbers.settled())) return;
  const mod = changes();
  if (mod && sizeOf(mod) > 0) startWith('your changes', mod);
  else applied = null;
  restart();
};
el('edits-discard').onclick = async () => {
  const st = lensState;
  if (!st) return;
  st.edited = new Map([...st.base].map(([k, v]) => [k, v.slice()]));
  forgetLensHistory();
  numbers.causes.discard();
  await numbers.change(null);
  renderLens();
  renderEditCount();
};
el('mod-save').onclick = async () => {
  const p = el('mod-problems');
  p.hidden = true;
  if (!(await numbers.settled())) return;
  const st = lensState;
  const made = changes();
  if (!st || !made || sizeOf(made) === 0) return;
  const { mod, problems } = await seal(made);
  p.hidden = problems.length === 0;
  p.textContent = problems.length === 0 ? '' : `This mod cannot be kept, because it would hold content that is not yours: ${problems.join('; ')}.`;
  if (problems.length > 0) return;
  const input = el<HTMLInputElement>('mod-name');
  await keepMod(input.value.trim() || `${st.lenses.machine} mod`, mod);
  input.value = '';
};

// A mod made here, as the worker completes and checks it (runner.ts, seal).
type Sealed = { mod: Mod; problems: string[] };
const sealing = new Map<number, (s: Sealed) => void>();
let sealed = 0;
const seal = (mod: Mod): Promise<Sealed> => new Promise((done) => {
  sealing.set(++sealed, done);
  post({ t: 'seal', id: sealed, mod });
});

// Rules, single bytes, words and pictures that the person changes are changed in the machine at once, where it is; from then on it also
// starts with them.
const numbers = new Numbers(post, () => {
  const { rules: _, ...rest }: Mod = appliedTo(opened!.root) ?? { format: MOD_FORMAT, machine: opened!.lenses.machine, base: {}, edits: [] };
  const mod: Mod = { ...rest, base: { ...rest.base, ...numbers.causes.base }, edits: [...rest.edits.filter((e) => 'lens' in e), ...numbers.causes.edits], ...(numbers.rules === null ? {} : { rules: numbers.rules }) };
  if (sizeOf(mod) > 0) startWith('your changes', mod);
  else applied = null;
  renderEditCount();
  renderRunning();
}, (target, changes) => {
  const mine = ownTarget(target);
  if (!mine) return false;
  const bytes = fromBase64(mine.base64);
  if (changes.some((c) => c.offset >= bytes.length)) return false;
  for (const { offset, value } of changes) {
    bytes[offset] = value;
    for (const contents of [lensState?.base, lensState?.edited]) contents?.get(target)?.fill(value, offset, offset + 1);
  }
  mine.base64 = toBase64(bytes);
  saveWork();
  renderLens();
  return true;
});

const words = new Words(post, (found, name) => {
  openPanel('numbers-panel');
  numbers.causes.ask({ found }, name);
  el('causes').scrollIntoView({ block: 'nearest' });
});

const paint = new Paint(post, screens, drawAgain);
const tune = new Tune(post);

function onRuled(error: string | null, at: Pos | null, text: string | null, design: string, tier: string): void {
  if (error === null && opened) {
    // Save states and the state's names belong to the exact description.
    opened.design = design;
    el('run-with').textContent = `root ${opened.root} · ${tier}`;
    el('run-with').dataset.tier = tier;
    el<HTMLSelectElement>('mem').replaceChildren();
    previous = new Map();
    void renderStates();
    requestView();
  }
  numbers.ruled(error, at, text);
}

el<HTMLInputElement>('mod-file').onchange = async () => {
  const input = el<HTMLInputElement>('mod-file');
  const f = input.files?.[0];
  input.value = '';
  const st = lensState;
  if (!f || !st) return;
  const p = el('mod-problems');
  try {
    const mod = parseMod(JSON.parse(await f.text()));
    if (mod.machine !== st.lenses.machine) throw new Error(`it is a mod of ${mod.machine}, not of ${st.lenses.machine}`);
    p.hidden = true;
    await keepMod(f.name.replace(/\.mod\.json$|\.json$/, ''), mod);
  } catch (e) {
    p.hidden = false;
    p.textContent = `That file is not a mod of this machine: ${(e as Error).message}`;
  }
};

// ----- reporting how a game ran (issues.ts) --------------------------------------------------------------------------
//
// A report is a GitHub issue that the person opens and sends themselves. It names the files they ran by their
// fingerprints (prints.ts): the content they supplied for the machine's media, and the files of its setup and of the
// game's folder that this browser keeps, with any other files they add.

let reportPrints: Print[] = [];
let addedPrints: Print[] = [];

async function keptPrints(o: Opened): Promise<Print[]> {
  const out: Print[] = [];
  for (const m of o.info.media) {
    const kept = m.removable ? null : await store.get<{ file: string; bytes: FileBytes }>(keyOf.media(o, m.name));
    if (kept) out.push(await printOf(kept.file, kept.bytes));
  }
  const place = placeOfDisks(o);
  for (const { id, disk } of await disksAt(place)) if (await store.has(place.key(id))) out.push(await printOf(disk.file, disk.original ?? disk.bytes));
  const setup = setupOf(o.root);
  if (setup && setups) {
    for (const id of new Set(Object.values(setup.storages).flatMap((st) => (st.file === null ? [] : [st.file])))) {
      const b = await store.get<FileBytes>(keyOf.setupFile(setups.files[id].sha256));
      if (b) out.push(await printOf(setups.files[id].name, b));
    }
    const game = await store.get<SetupGame>(keyOf.setupGame(o, setup.name));
    for (const f of game?.files ?? []) out.push(await printOf(`${game!.folder}/${f.path}`, f.bytes));
  }
  return out;
}

function renderReport(): void {
  const o = opened;
  if (!o) return;
  const all = [...reportPrints, ...addedPrints];
  const game = el<HTMLInputElement>('report-game').value.trim();
  const fields = {
    game, machine: o.label, files: printLines(all), build: `The description whose sources have the basis ${runBasis(o.sources)}, run on ${new Date().toISOString().slice(0, 10)}`,
    outcome: el<HTMLSelectElement>('report-outcome').value, what: el<HTMLTextAreaElement>('report-what').value.trim(),
  };
  const title = TITLES.gameReport(game || 'a game', o.label);
  const full = issueLink('game-report', title, fields);
  const fits = full.length <= MAX_LINK;
  el<HTMLAnchorElement>('report-open').href = fits ? full : issueLink('game-report', title, { ...fields, files: '' });
  el('report-status').textContent = fits ? '' : 'Too many files to fill in through a link: copy the report and paste its fingerprints into the form.';
  el('report-count').textContent = all.length === 0 ? 'No files of yours are kept for this machine.' : `${all.length} ${all.length === 1 ? 'file' : 'files'} fingerprinted.`;
  el('report-prints').hidden = all.length === 0;
  el('report-prints').textContent = printLines(all);
  el('report-copy').dataset.text = `### Game\n\n${fields.game}\n\n### Machine\n\n${fields.machine}\n\n### Fingerprints of the files you ran\n\n\`\`\`\n${fields.files}\n\`\`\`\n\n### Description\n\n${fields.build}\n\n### Outcome\n\n${fields.outcome}\n\n### What happened\n\n${fields.what}`;
}

async function refreshReport(): Promise<void> {
  if (!opened || !el<HTMLDetailsElement>('report-panel').open) return;
  reportPrints = await keptPrints(opened);
  renderReport();
}

el('report-panel').addEventListener('toggle', () => void refreshReport());
for (const id of ['report-game', 'report-outcome', 'report-what']) el(id).addEventListener('input', renderReport);
el<HTMLInputElement>('report-files').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  if (!input.files || input.files.length === 0) return;
  addedPrints = [...addedPrints, ...(await printsOf(input.files))];
  input.value = '';
  renderReport();
});
el('report-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(el('report-copy').dataset.text ?? '');
    el('report-status').textContent = 'Copied.';
  } catch {
    el('report-status').textContent = 'This browser did not let the page copy.';
  }
});

// ----- the library -----------------------------------------------------------------------------------------------

function show(view: 'library' | 'player'): void {
  el('library').hidden = view !== 'library';
  el('player').hidden = view !== 'player';
  document.body.dataset.view = view;
}

// The picture of a game that the site offers ready to play (pictures.ts), where the site has one, by its path; and the frame
// that a card shows it in.
const FRAME = 4 / 3; // the shape of .card-frame.whole
let pictures: Pictures = {};
async function learnPictures(): Promise<void> {
  ({ pictures } = await siteModule<{ pictures: Pictures }>('pictures/index.js'));
}
function framed(machine: string, id: string): HTMLElement[] {
  const path = pictureOf(machine, id);
  if (!(path in pictures)) return [];
  const { width, height } = pictures[path];
  const image = make('img', { className: 'card-picture', src: path, alt: '', loading: 'lazy' });
  image.style.aspectRatio = `${width} / ${height}`;
  image.onerror = () => { image.hidden = true; };
  image.style.width = `${Math.min(100, (100 * width) / height / FRAME)}%`; // as large as fits
  return [make('span', { className: 'card-frame whole' }, image)];
}

// A card for a game that UGM serves: its picture, what it is, and the machine that it was written for, which plays it.
function servedCard({ game, machine }: { game: ListedGame; machine: Listing }, onItsPage = false): HTMLLIElement {
  return make('li', {}, make('a', { className: 'card', href: playAddress(machine.name, game.id) },
    ...framed(machine.name, game.id),
    ...(onItsPage ? [] : [make('span', { className: 'kicker' }, machine.about.name)]),
    make('h3', {}, game.name),
    make('span', { className: 'card-meta' }, playedWords(game)),
    make('span', { className: 'card-about', title: game.about }, game.about),
    make('span', { className: 'card-go', ariaHidden: 'true' }, 'Play →')));
}
const readyCard = ({ machine, game }: Ready): HTMLLIElement => (game ? servedCard({ game, machine }) : card(machine));

// A card for each description: its name and summary from its about.json, and whether it was made in UGM or
// what it was compared with. The player says what its claims show (showTested).
function card(m: Listing): HTMLLIElement {
  const kicker = m.original ? 'Made in UGM' : m.compared;
  const link = make('a', { className: 'card', href: playAddress(m.name) },
    ...framed(m.name, m.name),
    make('span', { className: m.original ? 'kicker original' : 'kicker' }, kicker),
    make('h3', {}, m.about.name),
    ...(m.played ? [make('span', { className: 'card-meta' }, playedWords(m.played))] : []),
    make('span', { className: 'card-about', title: m.about.summary }, m.about.summary),
    make('span', { className: 'card-go', ariaHidden: 'true' }, m.shelf === 'inspect' ? 'Open →' : 'Play →'));
  return make('li', {}, link);
}

// A card for a game to start from: it starts a new game of the person's own as a copy of it.
function startCard(m: Listing, start: ListedStart): HTMLLIElement {
  return make('li', {}, make('a', { className: 'card', href: `?new=${encodeURIComponent(m.name)}${start.id === m.name ? '' : `&start=${encodeURIComponent(start.id)}`}`, dataset: { start: start.id } },
    ...framed(m.name, start.id),
    make('span', { className: 'kicker original' }, 'Start from'),
    make('h3', {}, start.name),
    make('span', { className: 'card-about', title: start.summary }, start.summary),
    make('span', { className: 'card-go', ariaHidden: 'true' }, 'Make a game from it →')));
}

// A card for a game that its owners let anyone download (setup.ts, `offered`): it opens their page, not a file.
function offeredCard({ game, machine }: { game: Offered; machine: Listing }, onItsPage = false): HTMLLIElement {
  return make('li', {}, make('a', { className: 'card', href: game.from, target: '_blank', rel: 'noopener noreferrer' },
    make('span', { className: 'kicker' }, game.terms),
    make('h3', {}, game.name),
    make('span', { className: 'card-about', title: game.about }, game.about),
    ...(onItsPage ? [] : [make('span', { className: 'card-roots' }, machine.about.name)]),
    make('span', { className: 'card-go' }, `Get it at ${new URL(game.from).host.replace(/^www\./, '')} →`)));
}

// A card for a description the person keeps in this browser.
function workCard(w: Work): HTMLLIElement {
  const picture = make('canvas', { className: 'card-picture', width: 0, height: 0 });
  void store.get<Picture>(keyOf.workPicture(w.id)).then((p) => p && showPicture(picture, p)).catch(() => {}); // as for a game (gameCard)
  return make('li', {}, make('a', { className: 'card', href: `?work=${encodeURIComponent(w.id)}` },
    make('span', { className: 'card-frame', ariaHidden: 'true' }, picture),
    make('span', { className: 'kicker original' }, w.given ? 'From a link' : 'Made by you'),
    make('h3', {}, w.name),
    make('span', { className: 'card-meta' }, `${w.given ? 'Kept' : 'Changed'} ${new Date(w.updated).toLocaleString()}`),
    make('span', { className: 'card-go', ariaHidden: 'true' }, w.given ? 'Play →' : 'Go on making it →')));
}

// The shelves of the library, in order (listing.ts says which shelf a description stands on).
const SHELF_TEXT: Record<Shelf, { title: string; note: string }> = {
  ready: { title: 'Ready to play', note: 'Each starts right away. Its licence is shown where you play it.' },
  supply: { title: 'Bring your own game', note: 'You’ll need a game file you own. UGM doesn’t include games for these machines, and your file stays in your browser. Each machine here names a few of the games made for it.' },
  inspect: { title: 'Without a screen', note: 'These don’t show a picture. Each opens to its state, which you can step through to see what’s going on inside.' },
};

// A card for a game of the person's own: its picture when it was last played, and the machine that plays it.
// lacks: the saves that wait for its files, when this browser does not have them.
function gameCard({ g, lacks }: { g: Game; lacks: Waiting | null }): HTMLLIElement {
  const picture = make('canvas', { className: 'card-picture', width: 0, height: 0 });
  void (async () => {
    const waits = (await waitingFor(g.id))?.values.filter((v) => v.key === 'picture');
    const p = waits?.length ? (await unpack({ sources: [], values: waits }, [])).made[0]?.value as Picture | undefined : await store.get<Picture>(keyOf.picture(g.id));
    if (p) await showPicture(picture, p);
  })().catch(() => {}); // a picture that cannot be shown leaves its frame empty
  const remove = make('button', { className: 'button small quiet card-remove', textContent: 'Remove', title: 'Forget this game, its file and its saves in this browser' });
  remove.onclick = async () => {
    if (remove.dataset.confirm !== 'yes') {
      remove.dataset.confirm = 'yes';
      remove.textContent = 'Remove it and its saves';
      setTimeout(() => {
        delete remove.dataset.confirm;
        remove.textContent = 'Remove';
      }, 4000);
      return;
    }
    await forgetGame(g);
    await renderLibrary(machines);
    await showOffline();
  };
  const frame = make('span', { className: 'card-frame', ariaHidden: 'true' }, picture);
  const says = [make('h3', {}, g.name), ...[g.changed && `“${g.changed.name}”`, g.play ? 'How someone played it' : g.apart === 'taken' ? 'Taken over from someone’s play' : g.apart && 'Started afresh'].filter((x) => x !== undefined).map((x) => make('span', { className: 'card-changed' }, x)),
    make('span', { className: 'card-roots' }, machines.find((m) => m.name === g.machine)?.about.name ?? g.machine),
    make('span', { className: 'card-meta' }, `${g.play ? 'Watched' : 'Played'} ${new Date(g.opened).toLocaleString()}`)];
  if (!lacks) return make('li', { dataset: { game: g.id } }, make('a', { className: 'card', href: gameAddress(g) }, frame, ...says, make('span', { className: 'card-go', ariaHidden: 'true' }, g.play ? 'Watch →' : 'Play on →')), remove);
  // Its saves came in a file, without the game.
  const opens = make('button', { type: 'button', className: 'card' }, frame, ...says, make('span', { className: 'card-about' }, `Your saves are here. Open your copy of the game${lacks.opens === null ? '' : ` (${lacks.opens})`} to play on.`), make('span', { className: 'card-go' }, 'Open the game…'));
  opens.onclick = () => openCopy(g);
  return make('li', { dataset: { game: g.id } }, opens, remove);
}

// How many cards a shelf shows until the person asks for the rest of them.
const AT_FIRST = { ready: 24, yours: 8, free: 6 };

const hasFilesOrNone = async (g: Game): Promise<Waiting | null> => {
  const w = await waitingFor(g.id);
  return w && !(await hasFiles(g)) ? w : null;
};
async function renderLibrary(machines: Listing[]): Promise<void> {
  const shelfOf = <T>(id: string, title: string, note: string, list: T[], f: (x: T) => HTMLLIElement, atFirst: number, games = true) => (list.length === 0 ? [] : [shelf(id, title, note, ...cardList(list.map(f), atFirst, games))]);
  const works: Work[] = [];
  for (const k of await store.keys('work/')) {
    const w = await store.get<Work>(k);
    if (w) works.push(w);
  }
  works.sort((a, b) => b.updated - a.updated);
  const start = shelf('make-game', 'Make a game', 'Start from a small game and make it yours: draw its tiles, paint its levels, and change its rules while it runs. It’s kept in this browser, and you can give it to a friend by a link.',
    ...cardList([...machines].sort((a, b) => b.about.starts.length - a.about.starts.length).flatMap((m) => m.about.starts.map((s) => startCard(m, s))), Infinity, true),
    make('p', { className: 'actions' }, make('label', { className: 'button small', htmlFor: 'file' }, 'Open a game file…')));
  const played = await Promise.all((await games()).map(async (g) => ({ g, lacks: await hasFilesOrNone(g) })));
  const yours = shelfOf('your-games', 'Your games', 'Games you’ve opened. Each keeps its own saves, in this browser.', played, gameCard, AT_FIRST.yours);
  yours[0]?.querySelector('.shelf-note')!.append(make('span', { className: 'plays-offline', hidden: true }, ' They play without a connection too.'));
  const all = make('button', { id: 'saves-all', className: 'button small', textContent: 'Save all your saves to a file' });
  all.onclick = () => {
    all.disabled = true;
    keepForGood();
    void games().then((list) => saveSaves('UGM', list.filter((g) => !g.play))).then((not) => { if (not.length > 0) showError(`The file does not have the saves of ${series(not)}.`); })
      .catch((e: Error) => showError(notOpened(e))).finally(() => { all.disabled = false; });
  };
  yours[0]?.append(make('p', { className: 'actions' }, all, make('span', { className: 'note' }, 'To go on with your games in another browser or on another device, open the file there with Open a game…')));
  // What plays at once comes first, as the page's heading promises; then making a game; then the rest.
  const machinesOf = (k: Shelf) => machinesShelf(k, SHELF_TEXT[k].title, SHELF_TEXT[k].note, machines.filter((m) => m.shelf === k && m.about.starts.length === 0));
  showShelves([
    ...yours,
    ...shelfOf('your-work', 'Your work', 'Games that you’ve made, or that someone made and gave you. They’re kept in this browser.', works, workCard, AT_FIRST.yours),
    ...readyShelf('ready', SHELF_TEXT.ready.title, SHELF_TEXT.ready.note, readyToPlay(machines), readyCard, AT_FIRST.ready),
    ...shelfOf('free', 'Free to download', 'The owners of these games let anyone download them from the page that opens. Come back with the file, and open it here.',
      machines.flatMap((machine) => machine.offered.map((game) => ({ game, machine }))), offeredCard, AT_FIRST.free, false),
    start,
    ...(Object.keys(SHELF_TEXT) as Shelf[]).filter((k) => k !== 'ready').flatMap(machinesOf),
  ]);
}

// The descriptions in the repository, as the build lists them.
const { machines } = await siteModule<{ machines: Listing[] }>('machines.js').catch(failed);
const params = new URLSearchParams(location.search);
const asked = params.get('machine');
const askedWork = params.get('work');
// The game that the progress page's grid asks a report about (web/progress.ts).
const reportAbout = params.get('report');
if (reportAbout !== null) {
  el<HTMLInputElement>('report-game').value = reportAbout;
  openPanel('report-panel');
}
const newOf = machines.find((m) => m.name === params.get('new'));
const newFrom = newOf?.about.starts.find((s, _, all) => s.id === (params.get('start') ?? all[0].id));
const first = machines.find((m) => m.name === asked);
const askedPlay = first?.games.find((g) => g.id === params.get('play'));
const askedGame = params.get('game');
const played = askedGame === null ? undefined : await store.get<Game>(keyOf.game(askedGame));
const plays = played && machines.find((m) => m.name === played.machine);
const keptWork = askedWork === null ? undefined : await store.get<Work>(keyOf.work(askedWork));
try {
  // A link that cannot be read or played says why, over the game or the library that its address opens.
  const given = holdsGame(location.hash) && await playGiven(location.hash).then(() => true, (e: Error) => { notPut = `The game in this link can’t be played: ${e.message}.`; });
  const sent = holdsChanges(location.hash) && await sentIn(location.hash).then(playChanges).catch((e: Error) => { notPut = `The changes in this link can’t be played: ${e.message}.`; });
  const watched = holdsPlay(location.hash) && await playPlay(location.hash).catch((e: Error) => { notPut = `The play in this link can’t be shown: ${e.message}.`; });
  if (given || sent || watched) { /* it plays */ } else if (keptWork) {
    await learnAbouts(keptWork.files);
    openWork(keptWork);
  } else if (newOf && newFrom) await startFrom(newOf, newFrom);
  else if (plays && !(await hasFilesOrNone(played))) await goOn(played, plays);
  else if (first && askedPlay) await playServed(first, askedPlay);
  else if (first) {
    document.body.classList.toggle('waiting', first.shelf === 'supply'); // as it most often is, so that nothing moves when renderNeeds finds it so
    const [m, all] = await Promise.all([describedOf(first), setupsOf(first)]);
    setups = all;
    // The setup the person last chose, when there is one: its machine opens, not the description's first root; with
    // none chosen, the first setup's first root, so that a description with setups opens set up to play.
    const chosen = setups && (await store.get<string>(keyOf.setupChosen(setups.machine)));
    setupChosen = chosen ?? null;
    const chosenSetup = setups?.setups.find((x) => x.name === chosen);
    const root = chosenSetup ? rootWith(chosenSetup, chosenSetup.roots[0]) : setups ? setups.setups[0].roots[0] : null;
    open(m.sources, m.about.name, root, m.content, m.roots, m.lenses ? [m.lenses] : []);
  } else {
    await learnPictures();
    await renderLibrary(machines);
    show('library');
    const cameBack = comeBack();
    offlineLibrary();
    void keepOpened([], []);
    // An address that names a part of the library, such as #make-game, comes to it now that it is there.
    if (location.hash && !cameBack) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    if (asked !== null) showError(`The repository has no description named "${asked}".`);
    if (plays) showError(`To go on with ${played.name}, open your copy of the game: this browser has only your saves of it.`);
    else if (askedGame !== null) showError('This browser keeps no game by that address. A game is kept only in the browser it was opened in.');
    if (askedWork !== null) showError('This browser keeps no work by that name. Work is kept only in the browser it was made in.');
    if (notPut !== null) showError(notPut);
  }
} catch (e) {
  failed(e as Error);
}
hasLoaded!();
