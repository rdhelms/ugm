// The worker that owns the Session. It runs the description through the host boundary, paces the run against
// real time from the declared `host clock`, and sends the page every frame, every sample, and every change that the
// machine makes to a storage (a `host save` memory, or a `host media` memory such as a disk it writes), for the page
// to keep. It knows nothing about any particular machine: everything it does follows from `Session.info`.

import { CHANGE_SECONDS, applyMod, carryState, editTarget, checkMod, fingerprint, parseTargetKey, placeValue, RULES_FILE, Search, expressionOf, byteOf, findWords, memoryBytes, readText, textsIn, setFound, setPlace, targetBytes, withRules, descriptionOf, eventsOf, recordingOf, type Description, type InputEvent, type Recording, decodeState, DescriptionError, elaborate, parseLenses, readContents, restore as restoreState, Session, sha256, targetKey, writeContents, type Contents, type Design, type Lenses, type Look, type Alphabet, type Found, type Mod, type Source, type Tier, type VideoFrame, type WordPlace } from '../src/index.ts';
import { memoriesOf } from '../src/letters.ts';
import { precompiled, programModule } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { prepareWasm, usedModule, useModule, wasm, WasmMachine, wasmSupport } from '../src/wasm.ts';
import type { Tally } from '../src/tally.ts';
import type { FromFitter, ToFitter } from './fitter.ts';
import { roots } from './roots.ts';
import { parseRoot } from '../src/elaborate.ts';
import { sha256Of, type Content } from '../src/content.ts';
import { contentOf as readable, isLarge, type FileBytes } from './files.ts';
import type { ByteAt, Drives, DriveStatus, FromRunner, SaveState, StateView, StopView, TierChoice, ToRunner, ValueAt, WordsView } from './protocol.ts';
import { ACTIVITY_LIMIT, FOUND_LISTED, PLACES_LISTED, TEXTS_LISTED, tierName } from './protocol.ts';
import { Analysis, writtenIn } from '../src/analysis.ts';
import { topView, type Labels } from './diagram.ts';
import { figureOf } from './drawing.ts';
import { Together, type Plan } from '../src/together.ts';
import { stateDigest } from '../src/state.ts';
import { Rewind, runAhead } from '../src/rewind.ts';
import { cellsOfFound, cellsOfPlace, lastChange, sourcesOf, stopsOf, textOf, type Cell, type Change, type Piece, type Stop } from '../src/cause.ts';
import { cellName } from '../src/past.ts';
import { INPUT } from '../src/trace.ts';
import { movesOf, reasonsOf, type Edge, type Why } from '../src/reason.ts';
import { interpreter } from '../src/interpret.ts';
import { turnTicksOf } from './together.ts';
import { loadedHere } from './loaded.ts';
import { Painter } from './painter.ts';
import { Learner } from './learner.ts';
import { Tuner } from './tuner.ts';
import { pressesFromBytes, pressesToBytes, type Given, type KeptGiven, type Loaded, type Play } from './plays.ts';

const scope = self as unknown as {
  postMessage(message: FromRunner, options?: { transfer: Transferable[] }): void;
  onmessage: ((e: MessageEvent<ToRunner>) => void) | null;
};
const send = (m: FromRunner, transfer: Transferable[] = []): void => scope.postMessage(m, { transfer });

const BUDGET_MS = 12; // the longest the worker runs ticks before it yields to messages
const SLIP_SECONDS = 0.25; // when the run falls this far behind real time, it gives up the lost time

let design: Design | null = null;
let lenses: Lenses | null = null;
let tier: Tier | null = null; // null: the reference interpreter
let designId = '';
// The description open without its rules, the text of its rules, and how it is to be run.
let given: { sources: Source[]; root: string; choice: TierChoice } | null = null;
let rules: string | null = null;
let rulesError: string | null = null; // why the description open has none of the rules it was opened with
// The content of the lens targets as the machine had it before a mod changed it (start).
let baseContents: Contents = new Map();
let search: Search | null = null;
let description: Description | null = null; // the description open, as a recording names it (host.ts)
let session: Session | null = null;
let run = ''; // identifies the current Session among the Sessions of every visit
let generation = 0; // counts the restores that cut back this Session's log
let tickBase = 0; // the tick of the state the Session started from
let startHash: string | null = null; // the state hash of the state the Session started from, once something asked for it
let startFrom: SaveState | null = null; // the state the Session started from, when not the design's initial state
// What the machine was given before the Session started (plays.ts), by the ticks of the first Session.
let givenBefore: Given = { why: 'unknown' };
// A replay in progress, of a recording (host.ts, Recording) or of a play that the person watches (plays.ts): the events to
// make, each at its tick of the Session; how many events the Session's log had before the first of them; the tick at which
// it ends; and what happens then. While it lasts the person's own inputs are not taken.
let replaying: { events: InputEvent[]; from: number; end: number; ended: () => void } | null = null;
// Whether the machine is a play's that the person watches, until it goes on as theirs: then what it writes is theirs to keep.
let watching = false;
let running = false;
let speed: number | null = 1;
let paceWall = 0; // performance.now() when pacing last started
let paceTick = 0; // the Session's tick when pacing last started
let slice = 256; // ticks per call to run, adapted so that each call is short
// The content of each kept storage as last sent or loaded: its elements, or the SHA-256 of a memory whose elements are
// wider than 32 bits. Media are kept only while no mod is applied, so that the person's copy holds only what the
// machine wrote.
let kept = new Map<string, Uint32Array | string>();
let keepMedia = true;
let measured = { wall: 0, tick: 0, rate: 0, busy: 0 }; // busy: how long the worker has run ticks since `wall`
// What the worker does next: after a time (`timer`), or, when it has more to run than it had time for, as soon as it has
// taken the messages that wait (`soon`). A browser makes a timer that a timer sets wait 4 ms, a quarter of the time of a
// machine that this computer cannot run at its speed.
let timer: ReturnType<typeof setTimeout> | null = null;
let next: (() => void) | null = null;
const turns = new MessageChannel();
turns.port1.onmessage = () => {
  const f = next;
  next = null;
  f?.();
};
function soon(f: () => void): void {
  next = f;
  turns.port2.postMessage(null);
}
function stopTimer(): void {
  next = null;
  if (timer !== null) clearTimeout(timer);
  timer = null;
}
// Where the samples of each audio output of the open description go: the page's speaker of it (speaker.ts).
let speakers = new Map<string, MessagePort>();
// A step of a number of ticks that is still running: it runs in turns of at most BUDGET_MS, yielding to messages
// between them, until it has run them all or something else stops it (pause, run, or another session).
let stepping: { session: Session; left: number } | null = null;
// Each change of an input holds for at least one video frame (one tick, for a description without video), so that a
// key pressed and released between two frames is seen: a change of an input that has already changed since the
// last frame waits in `queued`, in order, until a frame has passed.
let changed = new Set<string>();
let queued: { name: string; value: bigint }[] = [];
// While playing together: the lockstep of the Session with the other browsers' (src/together.ts). The person's inputs
// go to it, and it sets the Session's inputs at the start of each turn.
let together: Together | null = null;
// The content last loaded into each media memory of the open description, which a game played together starts with.
let mediaLoaded = new Map<string, Content>();
let loadedDisk = new Map<string, string | null>(); // and the id of the disk that it was, if any
// The content that each medium that the machine reads in parts had in the state that the Session started from (host.ts, hold).
let startMedia: ReadonlyMap<string, Content> = new Map();

// The removable media (host.ts). A disk's id is the label of its load. `startDrives`: the disks in the drives in the state
// that the Session started from. `coming`: the disk that goes into each drive once the drive has been empty long enough.
// `taken`: what each disk held when it was last taken out, since the description opened.
let startDrives: Drives = {};
let coming = new Map<string, { id: string; bytes: Content }>();
let taken = new Map<string, Content>();
let drivesTold = '';

// Rewind and run-ahead (src/rewind.ts). The Rewind of the Session is made when the Session first runs, and a Session
// returned or written in any other way gets a new one. Captures are made at least CAPTURE_MS apart, and at least
// CAPTURE_SHARE times as long apart as the last capture took, so that captures take at most 1 / CAPTURE_SHARE of the
// time.
const CAPTURE_MS = 100;
const CAPTURE_SHARE = 30;
let rewind: Rewind | null = null;
let rewindBudget = 64 * 2 ** 20;
let lastCapture = 0; // performance.now() at the last capture made for the rewind
let aheadFrames = 0; // the frames that run-ahead runs ahead; 0: off
let aheadMs = 0; // how long the last run-ahead took
// The ticks of the frames that the Session made, oldest first, from the rewind's earliest tick on: the frames that
// stepping back goes to.
let frameTicks: number[] = [];
// While stepping back through frames that the last seek made (`backFrames`, by tick), the place shown: the machine is
// still at the tick the seek went to, and goes to this place (`settleBack`) before anything else is done.
let shownBack: { tick: number; from: number } | null = null;
let backFrames = new Map<number, VideoFrame[]>();
// Holding back: stepping back one frame each HOLD_MS, and whether the machine ran before.
const HOLD_MS = 1000 / 60;
// The most frames that a seek back keeps to show next.
const BACK_FRAMES = 300;
let holding: { timer: ReturnType<typeof setTimeout> | null; wasRunning: boolean; loads: Load[] } | null = null;
// The value that the person last gave each input, which the machine takes again when it runs on after going back.
const wanted = new Map<string, bigint>();
let wentBack = false;

// An input that holds a position, a count of motion or a time takes only its newest value while it waits, since the
// values between matter to no one: the positions a pointer passed over (a count of motion holds the motion of the
// values it replaces), the seconds of a clock.
function setInput(name: string, value: bigint): void {
  if (replaying) return;
  if (together) return together.set(name, value);
  if (changed.has(name)) {
    const waiting = latestOnly.has(name) ? queued.findIndex((q) => q.name === name) : -1;
    if (waiting >= 0) queued[waiting].value = value;
    else queued.push({ name, value });
    return;
  }
  session!.setInput(name, value);
  changed.add(name);
}
let latestOnly = new Set<string>();

// Sets each `host time` input to the local date and time, in seconds since 1970-01-01 00:00:00 counted as if every
// day had 86400 seconds, when its second has changed.
let lastSecond = -1;
function updateTime(): void {
  const s = session;
  if (!s || s.info.time.length === 0) return;
  const now = new Date();
  const second = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 1000);
  if (second === lastSecond) return;
  lastSecond = second;
  for (const t of s.info.time) setInput(t.input, BigInt(second));
}

function framePassed(): void {
  changed = new Set();
  const waiting = queued;
  queued = [];
  for (const q of waiting) setInput(q.name, q.value);
}

// The compiled tier runs only programs that the build generated from the repository's descriptions
// (compiled/<key>.js, listed in compiled/index.js): the worker never evaluates generated code. Every other
// description, such as one a person has edited or opened, runs on the closure tier, which evaluates no code either.
let builtKeys: Promise<Set<string>> | null = null;
const built = (): Promise<Set<string>> =>
  (builtKeys ??= import(new URL('../compiled/index.js', import.meta.url).href).then((m: { keys: string[] }) => new Set(m.keys)));

// The WebAssembly tier runs a description that has a module, made and compiled in the worker (the page's policy allows
// WebAssembly to compile, and nothing else to be evaluated), when the browser runs WebAssembly.
async function wasmTier(d: Design): Promise<Tier | null> {
  if (typeof WebAssembly !== 'object' || wasmSupport(d) !== null) return null;
  try {
    await prepareWasm(d);
    return wasm;
  } catch {
    return null; // a browser that does not compile it
  }
}

async function tierFor(d: Design, choice: TierChoice): Promise<{ tier: Tier | null; name: string }> {
  if (choice === 'fastest' || choice === 'wasm') {
    const t = await wasmTier(d);
    if (t) return { tier: t, name: tierName('wasm') };
  }
  if (choice === 'compiled' || choice === 'fastest') {
    const { key } = programModule(d);
    if ((await built()).has(key)) {
      const mod = await import(new URL(`../compiled/${key}.js`, import.meta.url).href);
      return { tier: precompiled([mod]), name: tierName('compiled') };
    }
  }
  if (choice === 'reference') return { tier: null, name: tierName('reference') };
  return { tier: closures, name: tierName('closure') };
}

// A description is identified by its root and the exact text of its sources.
function designKey(sources: Source[], root: string): string {
  const text = JSON.stringify([root, sources.map((s) => [s.file, s.text])]);
  return sha256(new TextEncoder().encode(text));
}

// The lenses of the root, from the lenses.json whose root is its component; an error in that file is reported, not
// thrown.
function lensesFor(d: Design, texts: string[]): { lenses: Lenses | null; error: string | null } {
  for (const text of texts) {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { lenses: null, error: `lenses.json: ${(e as Error).message}` };
    }
    if ((data as { root?: unknown } | null)?.root !== parseRoot(d.root).name) continue;
    try {
      return { lenses: parseLenses(data, d), error: null };
    } catch (e) {
      return { lenses: null, error: `lenses.json: ${(e as Error).message}` };
    }
  }
  return { lenses: null, error: null };
}

// With `carry`, the new Session starts from the state of the open one wherever the two descriptions have the same
// registers and memories (state.ts `carryState`), so that an edit to a running description applies where it is.
async function open(sources: Source[], root: string | null, known: string[] | null, choice: TierChoice, lensTexts: string[], labels: Labels, carry: boolean, ruled: string | null): Promise<void> {
  pause();
  speakers = new Map();
  const before = carry && session ? { design: session.design, state: session.snapshot().state, tick: tick(), drives: drivesNow(), media: session.contents() } : null;
  let chosen = root;
  if (chosen === null) {
    const candidates = known ?? roots(sources);
    if (candidates.length === 0) throw new Error('the sources declare no component');
    if (candidates.length > 1) return send({ t: 'choose', roots: candidates });
    chosen = candidates[0];
  }
  const plain = elaborate(sources, chosen);
  let whole: Ruled = { sources, root: chosen, design: plain };
  rulesError = null;
  if (ruled !== null) {
    try {
      whole = withTheRules(sources, chosen, ruled);
    } catch (e) {
      rulesError = (e as Error).message;
    }
  }
  const d = whole.design;
  const t = await tierFor(d, choice);
  given = { sources, root: chosen, choice };
  rules = whole.design === plain ? null : ruled;
  search = null;
  baseContents = new Map();
  together = null;
  mediaLoaded = new Map();
  loadedDisk = new Map();
  taken = new Map();
  drivesTold = '';
  const l = lensesFor(d, lensTexts);
  design = d;
  lenses = l.lenses;
  tier = t.tier;
  identify(whole);
  startSession(null);
  let carried = 0;
  if (before) {
    // A state edit is not an input, so the carried state starts a new Session (see `write`).
    carried = carryState(before.design, before.state, session!.machine).length;
    const snap = session!.snapshot();
    startSession({ design: designId, run, generation, tick: before.tick, logLength: snap.logLength, state: snap.state, hash: '', drives: before.drives }, before.media);
  }
  const s = session!;
  keepMedia = true;
  kept = contentsOf(s);
  const drawn = topView(plain, labels);
  const drawing = figureOf(drawn.graph, 'play', `How ${drawn.part.title} is built`, null);
  send({ t: 'opened', info: s.info, root: chosen, design: designId, run, tier: t.name, lenses: l.lenses, lensError: l.error, turn: plain.host.video.length > 0 ? plain.signals[plain.host.video[0].frame].path : null, drawing, carried: before ? carried : null, loaded: loadedHere() });
  status();
}

// A description with rules: its sources and its root (src/mod.ts, withRules), and their Design.
type Ruled = { sources: Source[]; root: string; design: Design };
function withTheRules(sources: Source[], root: string, text: string): Ruled {
  const w = withRules(sources, root, text);
  return { ...w, design: elaborate(w.sources, w.root) };
}

let whole: { sources: Source[]; root: string } | null = null; // the description open, with its rules

function identify(d: { sources: Source[]; root: string }): void {
  whole = { sources: d.sources, root: d.root };
  designId = designKey(d.sources, d.root);
  description = descriptionOf(d.sources, d.root);
}

// Gives the machine other rules, where it is: the machine with the new rules starts a new Session from the state of the
// one before, its inputs as they are. The state that the old rules kept is the new ones' where they declare the same.
async function changeRules(text: string | null): Promise<void> {
  const g = given!;
  const whole: Ruled = text === null ? { ...g, design: elaborate(g.sources, g.root) } : withTheRules(g.sources, g.root, text);
  const t = await tierFor(whole.design, g.choice);
  const wasRunning = running;
  pause();
  const before = { design: session!.design, state: session!.snapshot().state, tick: tick() };
  design = whole.design;
  tier = t.tier;
  rules = text;
  identify(whole);
  const next = tier ? new Session(design, tier) : new Session(design);
  carryState(before.design, before.state, next.machine);
  for (const i of before.design.host.inputs) next.machine.setInput(before.design.signals[i].path, session!.machine.signalValue(i));
  const snap = next.snapshot();
  startSession({ design: designId, run, generation, tick: before.tick, logLength: 0, state: snap.state, hash: '', drives: drivesNow() }, session!.contents());
  // As with a mod, what the machine writes to a medium from here on is not the game's alone.
  if (text !== null) keepMedia = false;
  if (wasRunning) resume();
  else status();
  send({ t: 'ruled', error: null, at: null, text, design: designId, tier: t.name });
}

// The Session that starts from the state `from`, and what it holds. `media`: the content of each medium that the machine
// reads in parts, in the state `from`.
function begun(from: SaveState | null, media: ReadonlyMap<string, Content>): { next: Session; held: ReadonlyMap<string, Content> } {
  const next = tier ? new Session(design!, tier) : new Session(design!);
  let held: ReadonlyMap<string, Content> = new Map();
  if (from) {
    restoreState(next.machine, from.state);
    held = new Map(next.info.media.filter((m) => m.inParts && next.size(m.name) > 0).map((m) => {
      const content = media.get(m.name);
      if (!content) throw new Error(`that state needs the ${m.name.replace(/_/g, ' ')} that was in the machine, which is no longer here`);
      return [m.name, content];
    }));
    for (const [name, content] of held) next.hold(name, content);
  }
  return { next, held };
}

// The hash of the state the Session started from. A machine of 100 MB takes a second or more to hash, which would be a
// wait at every start, so it is made when it is first asked for, from a Session that starts the same.
function hashAtStart(): string {
  startHash ??= begun(startFrom, startMedia).next.hash();
  return startHash;
}

// before: what the machine was given before it was in the state `from`; `changed` when that state was made by other means.
function startSession(from: SaveState | null, media: ReadonlyMap<string, Content> = new Map(), before: Given = from ? { why: 'changed' } : { loads: [], presses: [] }): void {
  const { next, held } = begun(from, media);
  startMedia = held;
  session = next;
  changed = new Set();
  queued = [];
  latestOnly = new Set<string>([...session.info.pads.flatMap((p) => p.sticks.flatMap((s) => [s.x, s.y])), ...session.info.pointers.flatMap((p) => [p.x, p.y, p.motionX, p.motionY]), ...session.info.time.map((t) => t.input)].filter((n): n is string => n !== null));
  lastSecond = -1;
  replaying = null;
  watching = false;
  givenBefore = before;
  startFrom = from;
  startDrives = from?.drives ?? {};
  coming = new Map();
  run = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  generation = 0;
  tickBase = from?.tick ?? 0;
  startHash = null;
  forgetRewind();
}

// The Session was returned or written other than by its rewind: the rewind starts again.
function forgetRewind(): void {
  rewind = null;
  frameTicks = [];
  shownBack = null;
  backFrames = new Map();
}

function rewinder(): Rewind {
  if (!rewind) {
    rewind = new Rewind(session!, rewindBudget);
    lastCapture = performance.now();
  }
  return rewind;
}

// Makes a capture for the rewind when the time for one has come (see CAPTURE_MS).
function maybeCapture(now: number): void {
  const r = rewinder();
  const interval = Math.max(CAPTURE_MS, CAPTURE_SHARE * r.lastCaptureMs);
  if (now - lastCapture < interval) return;
  const rate = ticksPerSecond() ?? measured.rate;
  r.spacing = Math.floor((rate * interval) / 1000);
  r.capture();
  lastCapture = now;
  while (frameTicks.length > 0 && frameTicks[0] < r.earliest) frameTicks.shift();
}

// Goes to the place shown while stepping back, if the machine is not there.
function settleBack(): void {
  if (!shownBack) return;
  const b = shownBack;
  shownBack = null;
  backFrames = new Map();
  rewinder().seek(b.tick, b.from);
  frameTicks = frameTicks.filter((f) => f < session!.tick);
}

// Steps back to the frame before the one shown, and shows it: returns false when the rewind does not reach it.
function back(): boolean {
  const s = session!;
  const r = rewinder();
  const at = shownBack ? shownBack.tick : s.tick;
  let i = frameTicks.length - 1;
  while (i >= 0 && frameTicks[i] >= at) i--;
  // frameTicks[i] is the frame shown; frameTicks[i - 1] the one before it.
  let to: { tick: number; from: number };
  if (s.info.video.length > 0) {
    if (i < 1 || frameTicks[i - 1] < r.earliest) return false;
    to = { tick: frameTicks[i - 1] + 1, from: frameTicks[i - 1] };
  } else {
    // A description without a video goes back a sixtieth of a second of its clock (or 1000 ticks) at a time.
    const c = s.info.clock;
    const tick = Math.max(r.earliest, at - (c ? Math.max(1, Math.round(Number(c.num) / Number(c.den) / 60)) : 1000));
    if (tick >= at) return false;
    to = { tick, from: tick };
  }
  wentBack = true;
  const cached = backFrames.get(to.from);
  if (cached) {
    shownBack = to;
    for (const f of cached) send({ t: 'frame', name: f.name, time: null, width: f.width, height: f.height, pixelShape: f.pixelShape, rgba: f.rgba.slice() }, []);
    return true;
  }
  shownBack = null;
  const frames = r.seek(to.tick, to.from, undefined, BACK_FRAMES * Math.max(1, s.info.video.length));
  frameTicks = frameTicks.filter((f) => f < s.tick);
  backFrames = new Map();
  for (const f of frames) backFrames.set(f.tick, [...(backFrames.get(f.tick) ?? []), f]);
  for (const f of backFrames.get(to.from) ?? []) send({ t: 'frame', name: f.name, time: null, width: f.width, height: f.height, pixelShape: f.pixelShape, rgba: f.rgba.slice() }, []);
  return true;
}

// Starts or stops holding back. While held, the machine steps back a frame each HOLD_MS; when let go, it runs on if it
// ran before.
function hold(on: boolean): void {
  if (on) {
    if (holding) return;
    if (replaying && !watching) throw new Error('not while replaying inputs');
    notTogether();
    holding = { timer: null, wasRunning: running, loads: loadsOf(session!) };
    halt();
    const stepBack = (): void => {
      if (!holding) return;
      holding.timer = null;
      try {
        back();
      } catch (err) {
        send({ t: 'error', message: (err as Error).message, at: null });
      }
      status();
      holding.timer = setTimeout(stepBack, HOLD_MS);
    };
    stepBack();
    return;
  }
  if (!holding) return;
  if (holding.timer !== null) clearTimeout(holding.timer);
  const { wasRunning, loads } = holding;
  holding = null;
  settleBack();
  undoLoads(loads);
  checkSave();
  if (wasRunning) resume();
  else status();
}

// After going back, the machine takes the inputs as the person gives them now, at the tick it runs on from.
function takeWanted(): void {
  if (!wentBack) return;
  wentBack = false;
  const m = session!.machine;
  for (const [name, value] of wanted) if (m.signalValue(m.signalSlot(name)) !== value) setInput(name, value);
  lastSecond = -1;
}

const tick = (): number => tickBase + (session ? session.tick : 0);

function status(): void {
  const room = together && { turn: together.turn, waitingFor: together.waitingFor(), diverged: together.diverged };
  const r = rewind;
  const keeps = r && { earliest: tickBase + r.earliest, bytes: r.bytes, budget: r.budget, stateBytes: r.shadowBytes, captureMs: r.lastCaptureMs, aheadMs };
  send({ t: 'status', tick: tickBase + (shownBack ? shownBack.tick : session ? session.tick : 0), running, advancing: running || stepping !== null || holding !== null, ticksPerSecond: measured.rate, fitted: fitting?.design === design ? fitting!.times : 0, room, rewind: keeps, watching });
  tellDrives();
}

// Of the frames that a turn makes of each video output, the last ones that the page is sent: a machine that catches up makes
// some that the display has time to show, and one that runs far faster than the display makes many that it has not.
const SENT = 4;

// Runs `ticks` ticks and sends the frames of each video output, the samples of each audio output, and any changed save
// memory. paced: the ticks are of real time, so the page is sent the last SENT frames, each with its time, and the sound; it
// is sent only the newest frame of any others, to show at once.
function advance(ticks: number, untilFrame: boolean, paced: boolean): void {
  const s = session!;
  const rate = paced ? ticksPerSecond() : null;
  const made = new Map<string, VideoFrame[]>();
  const audio = s.info.audio.map((a) => a.channels.map(() => [] as Int32Array[]));
  let left = ticks;
  const start = performance.now();
  while (left > 0) {
    let n = Math.min(left, slice);
    if (replaying) {
      const r = replaying;
      // The log holds the events made, also after the machine went back.
      const next = (): InputEvent | undefined => r.events[s.log.length - r.from];
      for (let e = next(); e?.tick === s.tick; e = next()) {
        if (e.kind === 'input') s.setInput(e.name, e.value);
        else s.load(e.name, e.bytes, e.label);
      }
      n = Math.min(n, (next()?.tick ?? r.end) - s.tick);
      if (n <= 0) {
        replayed();
        break;
      }
    }
    if (coming.size > 0) n = Math.min(n, putIn());
    if (together) {
      n = Math.min(n, together.ready());
      sendRoom();
      if (n === 0) break;
    }
    const t0 = performance.now();
    const out = s.run(n, { untilFrame: untilFrame || queued.length > 0 });
    const dt = performance.now() - t0;
    left -= out.ticks;
    const over = replaying !== null && s.tick === replaying.end && s.log.length - replaying.from === replaying.events.length;
    if (over) replayed();
    if (out.frames.length > 0 || (s.info.video.length === 0 && out.ticks > 0)) framePassed();
    for (const f of out.frames) {
      made.set(f.name, [...(made.get(f.name) ?? []), f].slice(rate === null ? -1 : -SENT));
      if (rewindBudget > 0 && frameTicks.at(-1) !== f.tick) frameTicks.push(f.tick);
    }
    out.audio.forEach((a, k) => a.channels.forEach((c, j) => audio[k][j].push(c)));
    if (dt < 1 && out.ticks === slice) slice *= 2;
    else if (dt > 4 && slice > 1) slice = Math.max(1, slice >> 1);
    if (over || (untilFrame && out.frames.length > 0)) break;
    if (performance.now() - start > BUDGET_MS) break;
  }
  // Run-ahead: the frames shown are those the machine makes `aheadFrames` frames later with the inputs as they are.
  if (aheadFrames > 0 && running && made.size > 0 && !replaying) {
    const a0 = performance.now();
    const last = frameTicks.length >= 2 ? frameTicks[frameTicks.length - 1] - frameTicks[frameTicks.length - 2] : 0;
    const c = s.info.clock;
    const per = Math.max(last, c ? Math.round(Number(c.num) / Number(c.den) / 30) : 0, 1);
    for (const f of runAhead(rewinder(), aheadFrames, 2 * aheadFrames * per)) made.set(f.name, [f]);
    aheadMs = performance.now() - a0;
  }
  for (const [name, frames] of made) {
    for (const f of frames) send({ t: 'frame', name, time: rate === null ? null : (f.tick / rate) * 1000, width: f.width, height: f.height, pixelShape: f.pixelShape, rgba: f.rgba }, [f.rgba.buffer]);
  }
  if (paced) {
    s.info.audio.forEach((a, k) => {
      const channels = a.channels.map((c, j) => {
        const scale = 2 ** (c.bits - 1);
        const parts = audio[k][j];
        const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
        let n = 0;
        for (const p of parts) for (const v of p) out[n++] = v / scale;
        return out;
      });
      if (channels[0].length > 0) speakers.get(a.name)?.postMessage(channels, channels.map((c) => c.buffer));
    });
  }
}

// The memories that a description writes, worked out once.
const writtenBy = new WeakMap<Design, Set<number>>();
function writes(d: Design, mem: number): boolean {
  if (!writtenBy.has(d)) writtenBy.set(d, writtenIn(d));
  return writtenBy.get(d)!.has(mem);
}

// The storages that the page keeps, and the memory slot of each: not a medium that the machine never writes, such as a
// cartridge's ROM or one that it reads in parts, whose changes are a save.
function keptStorages(s: Session): { name: string; mem: number }[] {
  // A game played together starts with no save of the person's, and what it writes is not theirs to keep.
  if (together) return [];
  return [...s.design.host.save.filter((x) => keepMedia || x.changes === null), ...(keepMedia ? s.design.host.media.filter((m) => writes(s.design, m.mem)) : [])];
}

function contentOf(s: Session, x: { name: string; mem: number }, reuse?: Uint32Array | string): Uint32Array | string {
  const m = s.design.mems[x.mem];
  if (m.width > 32) return sha256(s.content(x.name));
  const count = s.size(x.name) / Math.ceil(m.width / 8);
  const into = reuse instanceof Uint32Array && reuse.length === count ? reuse : new Uint32Array(count);
  s.machine.copyMemory(x.mem, into);
  return into;
}

function contentsOf(s: Session): Map<string, Uint32Array | string> {
  return new Map(keptStorages(s).map((x) => [x.name, contentOf(s, x)]));
}

const same = (a: Uint32Array | string | undefined, b: Uint32Array | string): boolean => {
  if (typeof b === 'string' || typeof a === 'string' || a === undefined) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

// Of a removable medium, only the content of a disk that the page knows by an id is kept.
function sendSave(name: string): void {
  const s = session!;
  const medium = s.info.media.find((m) => m.name === name);
  const disk = medium?.removable ? diskIn(name) : null;
  if (medium?.removable && disk === null) return;
  const bytes = s.content(name).slice();
  send({ t: 'save', name, bytes, disk }, [bytes.buffer]);
}

// The machine's mark (executor.ts) when its storages were last compared with those kept.
let keptAt: { session: Session; mark: number } | null = null;
let scratch: Uint32Array | undefined; // reused for the comparison, to spare the garbage of a copy of each disk
function checkSave(): void {
  if (watching) return;
  const s = session!;
  const since = keptAt?.session === s ? keptAt.mark : 0;
  keptAt = { session: s, mark: s.machine.mark?.() ?? 0 };
  for (const x of keptStorages(s)) {
    if (kept.has(x.name) && s.machine.writtenSince?.(x.mem, since)?.length === 0) continue;
    const now = contentOf(s, x, scratch);
    if (!same(kept.get(x.name), now)) {
      const was = kept.get(x.name);
      kept.set(x.name, now);
      scratch = was instanceof Uint32Array ? was : undefined;
      sendSave(x.name);
    } else if (now instanceof Uint32Array) {
      scratch = now;
    }
  }
}

// ----- changing a disk while the machine runs ------------------------------------------------------------------------

type Load = Extract<InputEvent, { kind: 'load' }>;
const loadsOf = (s: Session): Load[] => s.log.filter((e) => e.kind === 'load');

const drivesOf = (s: Session): string[] => s.info.media.filter((m) => m.removable).map((m) => m.name);

function diskIn(name: string): string | null {
  const last = session!.lastLoad(name);
  if (last) return last.label ?? null;
  return session!.size(name) > 0 ? startDrives[name] ?? null : null;
}

const drivesNow = (): Drives => Object.fromEntries(drivesOf(session!).map((name) => [name, diskIn(name)]));

function tellDrives(): void {
  const s = session;
  if (!s) return;
  const drives = drivesOf(s).map((name): DriveStatus => ({ name, disk: diskIn(name), full: s.size(name) > 0, coming: coming.get(name)?.id ?? null }));
  const text = JSON.stringify(drives);
  if (text === drivesTold) return;
  drivesTold = text;
  send({ t: 'drives', drives });
}

// Loads a storage's content, which is then what `checkSave` compares with.
function load(name: string, bytes: Content, disk: string | null): void {
  const s = session!;
  s.load(name, bytes, disk ?? undefined);
  const x = keptStorages(s).find((k) => k.name === name);
  if (x) kept.set(name, contentOf(s, x));
}

// The SHA-256 of a content that nothing changes, worked out once.
const known = new WeakMap<Content, string>();
function shaOf(c: Content): string {
  const sha = known.get(c) ?? sha256Of(c);
  known.set(c, sha);
  return sha;
}

// What a medium holds, which the machine may go on to change.
const contentIn = (s: Session, name: string): Content => s.contents().get(name) ?? s.content(name).slice();

// A file that the page gave, as the content of a medium: one that the machine does not read in parts is read whole.
function contentFor(name: string, bytes: FileBytes): Content {
  const m = session!.info.media.find((x) => x.name === name);
  const content = readable(bytes);
  if (!isLarge(bytes) || m?.inParts) return content;
  if (!m || bytes.length > m.bytes) throw new Error(`"${name}" takes at most ${m?.bytes ?? 0} bytes, and the file has ${bytes.length}`);
  return (content as Exclude<Content, Uint8Array>).read(0, bytes.length);
}

function takeOut(name: string): void {
  const s = session!;
  coming.delete(name);
  if (s.size(name) === 0) return;
  checkSave();
  const disk = diskIn(name);
  if (disk !== null) taken.set(disk, contentIn(s, name));
  load(name, new Uint8Array(0), null);
}

function change(name: string, disk: { id: string; bytes: Content } | null): void {
  const s = session!;
  if (replaying) throw new Error('not while replaying inputs');
  if (!drivesOf(s).includes(name)) throw new Error(`the machine has no removable medium "${name}"`);
  if (disk && diskIn(name) === disk.id) coming.delete(name);
  else {
    // A disk is in one drive at a time.
    if (disk) for (const other of drivesOf(s)) if (coming.get(other)?.id === disk.id || diskIn(other) === disk.id) takeOut(other);
    takeOut(name);
    if (disk) coming.set(name, disk);
    putIn();
  }
  status();
}

// Puts in the disks whose drives have been empty long enough. Returns after how many ticks the next one goes in.
function putIn(): number {
  const s = session!;
  const c = s.info.clock;
  const ticks = c ? Math.ceil((CHANGE_SECONDS * Number(c.num)) / Number(c.den)) : 1000;
  let next = Infinity;
  let done = false;
  for (const [name, disk] of coming) {
    const emptied = s.lastLoad(name);
    const left = emptied ? emptied.tick + ticks - s.tick : 0;
    if (left > 0) {
      next = Math.min(next, left);
      continue;
    }
    coming.delete(name);
    load(name, taken.get(disk.id) ?? disk.bytes, disk.id);
    done = true;
  }
  if (done) tellDrives();
  return next;
}

// After the machine went back, to before some of `loads`: a disk that was put in since then holds again what it held when
// it was put in, and a disk still waits to go in only where its drive is empty.
function undoLoads(loads: Load[]): void {
  const s = session!;
  const disks = new Map<string, Load>();
  for (const e of loads.slice(loadsOf(s).length)) if (e.label !== undefined && !disks.has(e.label)) disks.set(e.label, e);
  const inside = new Set(Object.values(drivesNow()));
  for (const [disk, e] of disks) {
    if (inside.has(disk)) continue;
    taken.set(disk, e.bytes);
    if (keepMedia && e.bytes instanceof Uint8Array && !s.info.media.some((m) => m.name === e.name && m.inParts)) send({ t: 'save', name: e.name, bytes: e.bytes.slice(), disk });
  }
  for (const name of coming.keys()) if (s.size(name) > 0) coming.delete(name);
}

function ticksPerSecond(): number | null {
  const c = session?.info.clock;
  return c && speed !== null ? (Number(c.num) / Number(c.den)) * speed : null;
}

function pace(): void {
  timer = null;
  if (!running || !session) return;
  updateTime();
  const now = performance.now();
  const rate = ticksPerSecond();
  let want: number;
  if (rate === null) {
    want = Number.MAX_SAFE_INTEGER;
  } else {
    want = Math.floor(paceTick + ((now - paceWall) / 1000) * rate) - session.tick;
    if (want > rate * SLIP_SECONDS) {
      // The host cannot keep up: let real time pass without the machine rather than run ever further behind.
      paceWall = now;
      paceTick = session.tick;
      want = Math.ceil(rate * 0.02);
    }
  }
  if (want > 0) advance(want, false, true);
  if (!running) return status(); // a play has ended
  measured.busy += performance.now() - now;
  if (rewindBudget > 0) maybeCapture(performance.now());
  if (now - measured.wall >= 500) {
    if (measured.wall > 0) measured.rate = ((tick() - measured.tick) * 1000) / (now - measured.wall);
    fit(measured.busy, now - measured.wall);
    measured = { wall: now, tick: tick(), rate: measured.rate, busy: 0 };
    checkSave();
    status();
  }
  // A thousandth of a second's ticks still to run, once the time for this turn is over: the machine is behind.
  if (rate === null || paceTick + ((performance.now() - paceWall) / 1000) * rate - session.tick > rate / 1000 && performance.now() - now >= BUDGET_MS) soon(pace);
  else timer = setTimeout(pace, 4);
}

// The fitting of the machine's module to what the machine does (fitter.ts), for a machine that takes more than FIT_SHARE of
// the worker's time: first when it has run for FIT_FIRST_MS, then again each time that it has run FIT_AGAIN times as long,
// since a game does other things later than at its start. The machine runs on meanwhile.
const FIT_SHARE = 0.5;
const FIT_FIRST_MS = 1500;
const FIT_AGAIN = 4;
const FIT_SECONDS = 0.25; // how much of the machine's time the fitter counts
let fitting: { design: Design; ran: number; next: number; tally: Tally | null; times: number; worker: Worker | null } | null = null;

// The worker has run ticks for `busy` of the last `wall` milliseconds.
function fit(busy: number, wall: number): void {
  const machine = session!.machine;
  const c = design!.host.clock;
  if (!(machine instanceof WasmMachine) || !c || typeof Worker !== 'function') return;
  if (fitting?.design !== design) {
    fitting?.worker?.terminate();
    fitting = { design: design!, ran: 0, next: FIT_FIRST_MS, tally: null, times: 0, worker: null };
  }
  const f = fitting!;
  f.ran += wall;
  if (f.worker || f.ran < f.next || busy < FIT_SHARE * wall) return;
  f.next = FIT_AGAIN * f.ran;
  const worker = f.worker = new Worker(new URL('./fitter.js', import.meta.url), { type: 'module' });
  const end = (): void => {
    worker.terminate();
    f.worker = null;
  };
  worker.onmessage = (e: MessageEvent<FromFitter>) => {
    end();
    if (fitting !== f || design !== f.design || !e.data) return;
    f.tally = e.data.tally;
    f.times++;
    useModule(f.design, e.data.module);
    const m = session!.machine;
    if (m instanceof WasmMachine) m.adopt(e.data.module);
  };
  worker.onerror = end; // the machine runs on as it is
  const held = machine.held();
  const { sources, root } = whole!;
  worker.postMessage({ sources, root, module: usedModule(design!), held, ticks: Math.ceil((FIT_SECONDS * Number(c.num)) / Number(c.den)), older: f.tally } satisfies ToFitter, [held.memory.buffer]);
}

function stepMore(): void {
  timer = null;
  const st = stepping;
  if (!st || st.session !== session) {
    stepping = null;
    return;
  }
  const before = st.session.tick;
  advance(st.left, false, false);
  st.left -= st.session.tick - before;
  if (st.left > 0) {
    soon(stepMore);
    return status();
  }
  stepping = null;
  checkSave();
  status();
}

function resume(): void {
  if (stepping) {
    stepping = null;
    stopTimer();
  }
  if (running || !session) return;
  settleBack();
  if (!replaying) takeOver();
  takeWanted();
  running = true;
  paceWall = performance.now();
  paceTick = session.tick;
  measured = { wall: paceWall, tick: tick(), rate: 0, busy: 0 };
  pace();
  status();
}

// Starts the Session again from the state it started from, with the loads of its log that the recording names (by
// SHA-256), and makes each input of the recording at its tick as the machine runs, stepping to the tick at which the
// recording ended; then answers with 'replayed'.
function replay(r: Recording): void {
  const d = r.description;
  if (!d || d.root !== description!.root || d.sources !== description!.sources) throw new Error('those inputs are of a description other than the one open');
  if (r.start.tick !== tickBase || r.start.hash !== hashAtStart()) throw new Error('those inputs start from a state other than the one this run started in');
  const files = new Map<string, Load>();
  for (const e of loadsOf(session!)) {
    const sha = shaOf(e.bytes);
    const same = files.get(sha);
    // The recording does not say which of two disks with the same content it loads.
    files.set(sha, same && same.label !== e.label ? { ...e, label: undefined } : e);
  }
  const events = eventsOf(r, (sha) => files.get(sha)?.bytes ?? null)
    .map((e) => (e.kind === 'load' ? { ...e, label: files.get(shaOf(e.bytes))!.label } : e));
  pause();
  startSession(startFrom, startMedia, givenBefore);
  replaying = { events, from: 0, end: r.end.tick - tickBase, ended: () => send({ t: 'replayed', end: r.end, tick: tick(), hash: session!.hash() }) };
  kept = new Map();
  stepping = { session: session!, left: r.end.tick - tickBase };
  stepMore();
}

function replayed(): void {
  const { ended } = replaying!;
  replaying = null;
  ended();
}

// ----- plays (plays.ts) ----------------------------------------------------------------------------------------------

// What the machine was given since its first tick.
function givenNow(): Given {
  if ('why' in givenBefore) return givenBefore;
  const s = session!;
  const loads = loadsOf(s);
  if (loads.some((e) => tickBase + e.tick > 0)) return { why: 'changed' };
  const presses = s.log.flatMap((e) => (e.kind === 'input' ? [{ tick: tickBase + e.tick, name: e.name, value: e.value }] : []));
  // A storage that was loaded twice before the first tick holds what was loaded last.
  const held = new Map(givenBefore.loads.map((l) => [l.name, l]));
  const saves = new Set(s.info.save.map((x) => x.name));
  for (const { name, bytes } of loads) {
    if (bytes.length === 0) held.delete(name);
    else held.set(name, { name, sha256: shaOf(bytes), ...(saves.has(name) && bytes instanceof Uint8Array ? { bytes } : {}) });
  }
  return { loads: [...held.values()], presses: [...givenBefore.presses, ...presses] };
}
const packed = (g: Given): KeptGiven => ('why' in g ? g : { loads: g.loads, presses: pressesToBytes(g.presses) });
const unpacked = (g: KeptGiven | undefined): Given => (g === undefined ? { why: 'unknown' } : 'why' in g ? g : { loads: g.loads, presses: pressesFromBytes(g.presses) });

// The SHA-256 of what the memories of the machine's videos hold: the same on every way of running it, and in most cases the
// same once its description has changed too, when the state as a whole is not.
function pictureHash(): string {
  const { machine, design: { host, mems } } = session!;
  return sha256(new TextEncoder().encode(host.video.map((v) => {
    const pixels = new Uint32Array(mems[v.mem].size);
    machine.copyMemory(v.mem, pixels);
    return sha256(new Uint8Array(pixels.buffer));
  }).join()));
}

function watch(play: Play): void {
  const now = givenNow();
  // The saves that the play begins with come with it.
  const saves = new Map(play.loads.flatMap((l) => (l.bytes ? [[l.name, l.bytes]] : [])));
  const text = (loads: readonly Loaded[]): string => JSON.stringify(loads.filter((l) => !saves.has(l.name)).map((l) => [l.name, l.sha256]).sort());
  if (tickBase > 0 || 'why' in now || text(now.loads) !== text(play.loads)) return send({ t: 'not-watched', why: 'the game that is here is not the one that was played, or the machine that plays it was set up otherwise' });
  const presses = pressesFromBytes(play.presses);
  const { info } = session!;
  const inputs = new Map(info.inputs.map((i) => [i.name, i.width]));
  if (!presses.every((p) => p.value >> BigInt(inputs.get(p.name) ?? 0) === 0n) || ![...saves].every(([name, bytes]) => info.save.some((x) => x.name === name && bytes.length <= x.bytes))) return send({ t: 'not-watched', why: 'it was played on a machine that UGM has changed since' });
  const wasRunning = running;
  const loads = loadsOf(session!).filter((e) => !saves.has(e.name));
  halt();
  startSession(startFrom, startMedia, givenBefore);
  for (const e of loads) load(e.name, e.bytes, e.label ?? null);
  for (const [name, bytes] of saves) load(name, bytes, null);
  watching = true;
  const events = presses.map((p): InputEvent => ({ ...p, kind: 'input' }));
  replaying = { events, from: session!.log.length, end: play.end.tick, ended: () => {
    halt();
    send({ t: 'watched', same: pictureHash() === play.end.picture });
  } };
  if (wasRunning) resume();
  else status();
}

// The machine goes on as the person's: from now on it takes their inputs, each as they give it now, but for the place of a
// pointer and the time, which stay until they next change.
function takeOver(): void {
  if (!watching) return;
  replaying = null;
  watching = false;
  const { info, machine } = session!;
  const stay = new Set([...info.pointers.flatMap((p) => [p.x, p.y, p.motionX, p.motionY, p.wheelX, p.wheelY]), ...info.time.map((t) => t.input)]);
  for (const { name } of info.inputs) {
    const value = wanted.get(name) ?? 0n;
    if (!stay.has(name) && machine.signalValue(machine.signalSlot(name)) !== value) setInput(name, value);
  }
  lastSecond = -1;
}

// Stops running or stepping, and says so in a status.
function pause(): void {
  halt();
  if (session) {
    checkSave();
    status();
  }
}

// Stops running or stepping without a status, for a caller that goes on to advance the machine at once.
function halt(): void {
  running = false;
  stepping = null;
  stopTimer();
  measured.rate = 0;
}

function snapshot(): SaveState {
  const s = session!;
  const snap = s.snapshot();
  const media = Object.fromEntries([...s.contents()].filter(([, c]) => c.length > 0).map(([name, c]) => [name, shaOf(c)]));
  return { design: designId, run, generation, tick: tickBase + snap.tick, logLength: snap.logLength, state: snap.state, hash: s.hash(), drives: drivesNow(), media, given: packed(givenNow()) };
}

function restore(state: SaveState, media: Record<string, FileBytes>): void {
  if (state.design !== designId) throw new Error('that save state belongs to a different description');
  const wasRunning = running;
  pause();
  const s = session!;
  // A disk that is not in a drive in the state keeps what the machine wrote on it since.
  checkSave();
  for (const [name, disk] of Object.entries(drivesNow())) if (disk !== null) taken.set(disk, contentIn(s, name));
  if (state.run === run && state.generation === generation && state.logLength <= s.log.length) {
    // A state from this Session's own history: the Session returns to it, log and all.
    replaying = null;
    takeOver();
    coming = new Map();
    s.restore({ tick: state.tick - tickBase, logLength: state.logLength, state: state.state });
    generation++;
    forgetRewind();
  } else {
    // Any other state of this description starts a new Session from that state.
    const here = [...s.contents(), ...Object.entries(media).map(([name, bytes]) => [name, readable(bytes)] as const)];
    startSession(state, new Map(here.filter(([name, c]) => shaOf(c) === state.media?.[name])), unpacked(state.given));
  }
  kept = new Map();
  checkSave();
  if (wasRunning) resume();
  else status();
}

// The registers and memories that changed since the last call, read through the executor, so that it is the same on
// every way of running a Design. The first call after a Session starts compares with the state it started in.
let seen: { session: Session; regs: bigint[]; mems: (Uint32Array | null)[] } | null = null;
function activity(): string[] {
  const s = session!;
  const d = s.design;
  const m = s.machine;
  const copy = (slot: number): Uint32Array | null => {
    const x = d.mems[slot];
    if (x.width > 32 || x.size > ACTIVITY_LIMIT) return null;
    const into = new Uint32Array(x.size);
    m.copyMemory(slot, into);
    return into;
  };
  const regs = d.regs.map((_, i) => m.regValue(i));
  const mems = d.mems.map((_, i) => copy(i));
  const changed: string[] = [];
  if (seen && seen.session === s) {
    regs.forEach((v, i) => { if (v !== seen!.regs[i]) changed.push(d.regs[i].path); });
    mems.forEach((v, i) => {
      const was = seen!.mems[i];
      if (v && was && v.some((x, k) => x !== was[k])) changed.push(d.mems[i].path);
    });
  }
  seen = { session: s, regs, mems };
  return changed;
}

// The declared state, read through the state tools so that it is the same on every way of running a Design.
function view(memory: string | null, from: number, count: number): StateView {
  const s = session!;
  const d = s.design;
  // Registers, then memories (only the window shown of each), then host inputs (state.ts).
  const slot = d.mems.findIndex((x) => x.path === memory);
  const start = slot < 0 ? 0 : Math.max(0, Math.min(from, d.mems[slot].size - 1));
  // One encoding of the state gives both its values and its hash (Session.hash hashes the same encoding).
  const state = s.snapshot().state;
  const values = decodeState(d, state, { from: start, count });
  // Signals are not state. The last tick settled them before its clock phase changed the state, so they are
  // settled again here, from the state shown. Settling writes only signals, and the next tick settles first.
  s.machine.settle();
  const sig = (i: number) => ({ path: d.signals[i].path, width: d.signals[i].width, value: s.machine.signal(d.signals[i].path) });
  let window: StateView['window'] = null;
  if (slot >= 0) window = { path: d.mems[slot].path, width: d.mems[slot].width, from: start, values: values[d.regs.length + slot] };
  return {
    tick: tick(),
    hash: sha256(state),
    regs: d.regs.map((r, i) => ({ path: r.path, width: r.width, value: values[i][0] })),
    inputs: d.host.inputs.map((x, i) => ({ path: d.signals[x].path, width: d.signals[x].width, value: values[d.regs.length + d.mems.length + i][0] })),
    signals: d.signals.map((_, i) => i).filter((i) => d.signals[i].role !== 'input').map(sig),
    mems: d.mems.map((x) => ({ path: x.path, width: x.width, size: x.size })),
    window,
  };
}

// Before the first tick: the content of every lens target, and the mod applied to it.
async function start(asked: Mod | null): Promise<void> {
  const s = session!;
  const keys = [...new Set((lenses?.lenses ?? []).map((l) => targetKey(l.target)))];
  const base = readContents(s, keys);
  baseContents = base;
  prints.clear();
  let current = base;
  let mod = rulesError === null ? asked : null;
  let modError = rulesError;
  if (mod) {
    const { base: named } = mod;
    try {
      // The contents that the mod names for its rules alone are compared, and not shown.
      const media = new Map([...s.contents()].map(([name, c]) => [targetKey({ storage: name }), c]));
      const more = readContents(s, Object.keys(named).filter((k) => !base.has(k) && !media.has(k)));
      const all = applyMod(mod, new Map([...base, ...more]), lenses ?? { machine: mod.machine, root: '', content: {}, lenses: [] }, media).contents;
      current = new Map(keys.map((k) => [k, all.get(k)!]));
      const edited = new Set(mod.edits.map((e) => editTarget(e, lenses ?? { machine: '', root: '', content: {}, lenses: [] })));
      const written = [...all].filter(([k]) => edited.has(k));
      writeContents(s, new Map(written), diskIn);
      // As with any state edit (see `write`), a mod that writes more than storages starts a new Session from the state
      // it made, so that the Session's log, and a recording of it, start from that state.
      if (written.some(([k]) => !k.startsWith('storage:'))) startSession(snapshot(), s.contents(), givenNow());
    } catch (e) {
      modError = (e as Error).message;
      current = base;
      mod = null;
      if (rules !== null) await changeRules(null);
    }
  }
  keepMedia = mod === null;
  kept = contentsOf(session!);
  send({ t: 'contents', base: Object.fromEntries(base), current: Object.fromEntries(current), mod, modError });
}

function live(): void {
  const keys = [...new Set((lenses?.lenses ?? []).map((l) => targetKey(l.target)))];
  send({ t: 'live', contents: Object.fromEntries(readContents(session!, keys)) });
}

// Edits the running machine between two ticks. A state edit is not an input, so the Session's log could not reproduce it:
// when `edit` says that it made one, the edited state starts a new Session.
function edit(make: (s: Session) => boolean): void {
  const wasRunning = running;
  pause();
  if (make(session!)) startSession(snapshot(), session!.contents());
  if (wasRunning) resume();
  else status();
}

function write(contents: Record<string, Uint8Array>): void {
  edit((s) => {
    writeContents(s, new Map(Object.entries(contents)), diskIn);
    return Object.keys(contents).some((k) => !k.startsWith('storage:'));
  });
  live();
}

// The mod with the fingerprint of each medium that the person loaded and that it changes bytes of, and, when it has rules, of
// each that the machine itself never writes, such as a cartridge; and why it may not be shared, if so.
function seal(id: number, mod: Mod): void {
  const g = given!;
  const contents: Contents = new Map(baseContents);
  const media = new Map<string, Content>();
  const base = { ...mod.base };
  const targets = new Set(mod.edits.flatMap((e) => ('target' in e ? [e.target] : [])));
  if (mod.rules !== undefined || targets.size > 0) {
    const plain = elaborate(g.sources, g.root);
    const { readOnly } = new Analysis(plain);
    for (const m of plain.host.media) {
      const key = `storage:${m.name}`;
      const whole = mediaLoaded.get(m.name);
      if (m.part && whole && mod.rules !== undefined && !(key in base)) {
        media.set(key, whole);
        base[key] = shaOf(whole);
      }
      const bytes = m.part ? undefined : bytesLoaded(m.name);
      const changes = targets.has(key);
      if (!bytes || !(changes || (readOnly[m.mem] && mod.rules !== undefined))) continue;
      if (!contents.has(key)) {
        const padded = new Uint8Array(targetBytes(plain, parseTargetKey(key)));
        padded.set(bytes);
        contents.set(key, padded);
      }
      base[key] ??= fingerprint(contents.get(key)!);
    }
  }
  const sealed: Mod = { ...mod, base };
  send({ t: 'sealed', id, mod: sealed, problems: checkMod(sealed, contents, lenses ?? { machine: mod.machine, root: '', content: {}, lenses: [] }, media) });
}

// ----- finding and setting values --------------------------------------------------------------------------------

function look(first: boolean, l: Look | null): void {
  if (first || !search) {
    // The rules' own state is no state of the machine.
    const own = parseRoot(design!.root).rules;
    search = new Search(design!, (path) => !own.some((o) => path.startsWith(`${o}.`)));
  }
  search.look(session!.machine, l);
  send({ t: 'found', count: search.count, list: search.list(session!.machine, FOUND_LISTED) });
}

function numbers(): void {
  const m = session!.machine;
  send({
    t: 'numbers',
    list: search ? search.list(m, FOUND_LISTED) : [],
    places: (design!.places ?? []).map((p) => ({ name: p.name, width: p.width, value: placeValue(m, p) })),
  });
}

// ----- what changed a value ----------------------------------------------------------------------------------------

const STOPS_MS = 4000; // about how long the worker looks for changes that stop one, for what decided it, or for changes that move that
let asked: { cells: Cell[]; change: Change; session: Session; why: Why | null } | null = null; // the last cause told

function byteAt(c: Cell, byte: number): ByteAt {
  const d = design!;
  const { path, width } = d.mems[c.slot];
  // (A storage that the machine writes is no content of the game's own.)
  const storage = new Analysis(d).given[c.slot] ? [...d.host.media, ...d.host.save].find((x) => x.mem === c.slot) : undefined;
  return { path, index: c.index, width, byte, content: storage ? { target: `storage:${storage.name}`, offset: c.index * Math.ceil(width / 8) + byte } : null };
}

const foundAt = (c: Cell): Found => {
  const of = c.index < 0 ? design!.regs[c.slot] : design!.mems[c.slot];
  return { path: of.path, index: c.index < 0 ? null : c.index, width: of.width, form: { kind: 'number', parts: 1, low: true }, value: 0 };
};

function cause(id: number, of: ValueAt, until: number | null): void {
  const s = session!;
  const d = design!;
  const none = (why: string): void => send({ t: 'cause', id, cause: null, why });
  asked = null;
  if (rewindBudget === 0) return none('Going back is turned off, and what changed a number is found by going back.');
  const place = 'name' in of ? d.places?.find((p) => p.name === of.name) : null;
  if (place === undefined) return none('The rules no longer name that number.');
  const cells = 'found' in of ? cellsOfFound(d, of.found) : cellsOfPlace(s.machine, place!);
  const r = rewinder();
  const change = lastChange(r, cells, tier ?? interpreter, until === null ? undefined : until - tickBase);
  const rate = s.info.clock && Number(s.info.clock.num) / Number(s.info.clock.den);
  const seconds = (ticks: number): string => (rate ? `the ${(ticks / rate).toFixed(1)} seconds` : `the ${ticks} ticks`);
  if (!change) return none(`Nothing changed it in ${seconds((until === null ? s.tick : until - tickBase) - r.earliest)} that the machine can go back through.`);
  asked = { cells, change, session: s, why: null };
  const pieces = (p: Piece[]) => p.map((x) => ({
    text: x.text,
    cell: x.cell ? foundAt(x.cell) : null,
    from: (x.from ?? []).map((c) => ({ ...byteAt(c, 0), value: Number(s.machine.memValue(c.slot, c.index) & 0xffn) })),
  }));
  // The bits of the whole value: of a named place as its rules put them together, and otherwise of its elements in a row.
  const width = cells.map((c) => (c.index < 0 ? d.regs[c.slot].width : d.mems[c.slot].width));
  const whole = (v: bigint[]): bigint => v.reduceRight((all, x, i) => (all << BigInt(width[i])) | x, 0n);
  send({ t: 'cause', id, why: '', cause: {
    tick: tickBase + change.tick,
    ago: rate ? (s.tick - change.tick) / rate : null,
    width: width.reduce((n, w) => n + w, 0),
    was: whole(change.was),
    now: whole(change.now),
    form: 'found' in of ? of.found.form : null,
    writes: change.writes.map((w) => ({ place: textOf([{ text: expressionOf(foundAt(w.cell)) }]), formula: pieces(w.formula) })),
  } });
}

function stops(id: number): void {
  if (!asked || asked.session !== session) return send({ t: 'stops', id, stops: [] });
  const list = stopsOf(rewinder(), asked.cells, asked.change, tier ?? interpreter, 3, STOPS_MS);
  send({ t: 'stops', id, stops: list.map(stopView) });
}

const stopView = (x: Stop): StopView => ({ byte: byteAt(x.cell, x.byte), was: x.was, now: x.now, value: Number(x.value), others: x.others });

function why(id: number): void {
  if (!asked || asked.session !== session) return send({ t: 'why', id, reasons: [] });
  asked.why = reasonsOf(rewinder(), asked.cells, asked.change, tier ?? interpreter, STOPS_MS);
  send({ t: 'why', id, reasons: asked.why.reasons.map((r) => ({ place: cellName(design!, r.cell), cell: r.cell.index === INPUT ? null : foundAt(r.cell), reason: r })) });
}

function moves(id: number, of: number, edge: Edge, to: bigint): void {
  const r = asked && asked.session === session ? asked.why?.reasons[of] : undefined;
  const list = r ? movesOf(rewinder(), asked!.cells, asked!.change, asked!.why!, r, edge, to, tier ?? interpreter, 3, STOPS_MS) : [];
  send({ t: 'moves', id, of, stops: list.map(stopView) });
}

function bytesLoaded(name: string): Uint8Array | undefined {
  const c = mediaLoaded.get(name);
  return c instanceof Uint8Array ? c : undefined;
}

// The fingerprint of a storage's content as the person loaded it.
const prints = new Map<string, string>();
function printOf(target: string): string {
  let print = prints.get(target);
  if (print === undefined) {
    const t = parseTargetKey(target);
    const bytes = new Uint8Array(targetBytes(design!, t));
    if ('storage' in t) bytes.set(bytesLoaded(t.storage) ?? []);
    prints.set(target, print = fingerprint(baseContents.get(target) ?? bytes));
  }
  return print;
}

function patch({ bytes, text }: Extract<ToRunner, { t: 'patch' }>): void {
  const d = design!;
  const told: Extract<FromRunner, { t: 'patched' }>['bytes'] = [];
  const sets = bytes.map(({ byte, value }) => {
    if (!byte.content) {
      const mem = d.mems.findIndex((x) => x.path === byte.path);
      if (mem < 0 || value === null) throw new Error(`the machine has no memory ${byte.path} to set`);
      return { mem, index: byte.index, shift: BigInt(8 * byte.byte), value };
    }
    const { target, offset } = byte.content;
    const t = parseTargetKey(target);
    const mem = 'storage' in t ? [...d.host.media, ...d.host.save].find((x) => x.name === t.storage)?.mem : undefined;
    if (!('storage' in t) || mem === undefined) throw new Error(`the machine has no storage ${target}`);
    const base = bytesLoaded(t.storage)?.[offset] ?? 0;
    const per = Math.ceil(d.mems[mem].width / 8);
    told.push({ target, offset, base, value: value ?? base });
    return { mem, index: Math.floor(offset / per), shift: BigInt(8 * (offset % per)), value: value ?? base };
  });
  edit((s) => {
    for (const { mem, index, shift, value } of sets) {
      const old = s.machine.memValue(mem, index);
      s.machine.setMemValue(mem, index, old ^ ((((old >> shift) & 0xffn) ^ BigInt(value)) << shift));
    }
    return true;
  });
  if (told.length === 0) return;
  // What the machine now has in the storage is no longer the game's alone (see changeRules).
  keepMedia = false;
  send({ t: 'patched', bytes: told, prints: Object.fromEntries([...new Set(told.map((x) => x.target))].map((k) => [k, printOf(k)])), text });
}

// ----- finding and changing words ----------------------------------------------------------------------------------

// The target key of the content that the person loaded into a memory and can change in a mod: a medium that the machine does
// not read in parts, and, of a drive's, the disk that the machine started with, which a mod is applied to.
function targetIn(path: string): string | null {
  const d = design!;
  const medium = d.host.media.find((x) => d.mems[x.mem].path === path);
  if (!medium || medium.part || !mediaLoaded.has(medium.name)) return null;
  if (medium.removable && diskIn(medium.name) !== loadedDisk.get(medium.name)) return null;
  return `storage:${medium.name}`;
}

function words(text: string, known: Alphabet | null): void {
  const d = design!;
  const m = session!.machine;
  const own = parseRoot(d.root).rules;
  const places = findWords(d, m, text, known, (path) => !own.some((o) => path.startsWith(`${o}.`)));
  const count = [...text].length;
  const list = places.slice(0, PLACES_LISTED).map((place): WordsView => {
    const bytes = memoryBytes(d, m, place.path);
    const { step } = place.alphabet;
    const from = Math.max(place.at % step, place.at - AROUND * step);
    const part = (at: number, length: number): string => readText(bytes, place.alphabet, at, length);
    return {
      place,
      around: [part(from, (place.at - from) / step), part(place.at, count), part(place.at + count * step, AROUND)],
      width: d.mems.find((x) => x.path === place.path)!.width,
      target: targetIn(place.path),
      shown: false,
    };
  });
  // Of several places in the content, the one that the words which the machine wrote came from goes first.
  const cell = ({ place, width }: WordsView): Cell => ({ slot: d.mems.findIndex((x) => x.path === place.path), index: Math.floor(byteOf(place.alphabet, place.at) / Math.ceil(width / 8)) });
  const kept = list.filter((x) => x.target !== null);
  if (kept.length > 1 && rewindBudget > 0) {
    const end = performance.now() + SOURCES_MS;
    for (const x of list.slice()) {
      if (x.target !== null || performance.now() > end) continue;
      const from = sourcesOf(rewinder(), cell(x), kept.map(cell), tier ?? interpreter, end - performance.now());
      for (const y of kept) y.shown = from.some((c) => c.slot === cell(y).slot && c.index === cell(y).index);
      if (from.length > 0) break;
    }
    list.sort((x, y) => Number(y.shown) - Number(x.shown));
  }
  send({ t: 'worded', count: places.length, list });
}
const AROUND = 12; // how many characters before and after the words found the page shows
const SOURCES_MS = 3000; // about how long the worker looks for the place that the words shown came from

function texts(id: number, place: WordPlace, holding: string): void {
  const { count, texts: list } = textsIn(memoryBytes(design!, session!.machine, place.path), place.alphabet, place.at, holding, TEXTS_LISTED);
  send({ t: 'texts', id, count, list });
}

// ----- painting on the picture -------------------------------------------------------------------------------------

const PICTURES_MS = 5000; // how long the machine may take to make the two pictures that painting needs

const painter = new Painter({
  send: (m) => send(m),
  paused: () => (running || stepping || holding ? null : session),
  // The picture last shown, and the one before it. A machine that has only just started shows its next ones first.
  moment(name, width, height) {
    if (rewindBudget === 0) throw new Error('Going back is turned off, and what a picture is made of is found by going back.');
    halt();
    const r = rewinder();
    const s = session!;
    const shown = (): number[] => frameTicks.filter((f) => f >= r.earliest && f < s.tick);
    const end = performance.now() + PICTURES_MS;
    if (shown().length < 2) takeWanted();
    while (shown().length < 2 && performance.now() < end) advance(slice, true, false);
    checkSave();
    status();
    const [before, tick] = shown().slice(-2);
    const video = s.design.host.video.findIndex((v) => v.name === name);
    if (tick === undefined || video < 0) throw new Error('The machine has not shown two pictures since it started here.');
    return { session: s, rewind: r, tier: tier ?? interpreter, shown: { video, tick, before, width, height } };
  },
  targetIn: (path) => targetIn(path),
  patch: (m) => patch(m),
});

// ----- changing notes ----------------------------------------------------------------------------------------------

const tuner = new Tuner({
  send: (m) => send(m),
  paused: () => (running || stepping || holding ? null : session),
  moment() {
    if (rewindBudget === 0) throw new Error('Going back is turned off, and the notes are found by going back.');
    halt();
    checkSave();
    status();
    return { session: session!, rewind: rewinder(), tier: tier ?? interpreter };
  },
  targetIn: (path) => targetIn(path),
  patch: (m) => patch(m),
});

// ----- the rule of a number ----------------------------------------------------------------------------------------

const learner = new Learner({
  send: (m) => send(m),
  paused: () => (running || stepping || holding ? null : session),
  moment() {
    if (rewindBudget === 0) throw new Error('Going back is turned off, and the rule of a number is found by going back.');
    halt();
    checkSave();
    status();
    return { session: session!, rewind: rewinder(), tier: tier ?? interpreter };
  },
  foundAt: (c) => foundAt(c),
});

// Goes back to a tick, and pauses there, with the picture that the machine then showed last.
function go(to: number): void {
  pause();
  const loads = loadsOf(session!);
  const r = rewinder();
  const at = Math.max(r.earliest, Math.min(to - tickBase, session!.tick));
  const shown = frameTicks.filter((f) => f < at).at(-1);
  const frames = r.seek(at, shown !== undefined && shown >= r.earliest ? shown : at, undefined, Math.max(1, session!.info.video.length));
  frameTicks = frameTicks.filter((f) => f < at);
  for (const f of frames) send({ t: 'frame', name: f.name, time: null, width: f.width, height: f.height, pixelShape: f.pixelShape, rgba: f.rgba.slice() }, []);
  wentBack = true;
  undoLoads(loads);
  checkSave();
  status();
}

// Sends the other browsers the messages of the lockstep; when the browsers' states have diverged, the game stops.
function sendRoom(): void {
  const messages = together!.take();
  if (messages.length > 0) send({ t: 'room-out', messages });
  if (together!.diverged && running) pause();
}

function roomManifest(): void {
  const s = session!;
  const turnTicks = turnTicksOf(s.info);
  const t0 = performance.now();
  stateDigest(s.machine);
  const digestMs = performance.now() - t0;
  if (turnTicks === null) return send({ t: 'room-manifest', manifest: null, why: 'this machine declares no clock, by which browsers keep turns', digestMs });
  const media = s.info.media.map((m) => ({ name: m.name, sha256: mediaLoaded.has(m.name) ? sha256Of(mediaLoaded.get(m.name)!) : null }));
  send({ t: 'room-manifest', manifest: { description: description!, media, turnTicks }, why: null, digestMs });
}

function roomStart(plan: Plan): void {
  halt();
  startSession(null);
  const s = session!;
  for (const m of s.info.media) {
    const bytes = mediaLoaded.get(m.name);
    if (bytes) s.load(m.name, bytes);
  }
  together = new Together(s, plan, latestOnly);
  kept = new Map();
  resume();
}

// Leaves the lockstep: the game plays on alone from where it is, its inputs from this browser alone.
function roomEnd(): void {
  together = null;
  status();
}

function notTogether(): void {
  if (together) throw new Error('not while playing together');
}

function check(id: number, sources: Source[], root: string | null): void {
  const t0 = performance.now();
  let candidates: string[] = [];
  try {
    candidates = roots(sources);
    const chosen = root !== null && candidates.includes(root) ? root : candidates.length === 1 ? candidates[0] : null;
    if (candidates.length === 0) throw new Error('the sources declare no component');
    if (chosen !== null) elaborate(sources, chosen);
    send({ t: 'checked', id, roots: candidates, root: chosen, error: null, at: null, ms: performance.now() - t0 });
  } catch (e) {
    send({ t: 'checked', id, roots: candidates, root: null, error: (e as Error).message, at: e instanceof DescriptionError ? e.pos : null, ms: performance.now() - t0 });
  }
}

// Messages are handled one at a time, in order, even while opening a description waits for its program.
let queue: Promise<void> = Promise.resolve();
scope.onmessage = (e) => {
  queue = queue.then(() => handle(e.data));
};

async function handle(m: ToRunner): Promise<void> {
  try {
    if (m.t === 'open') return await open(m.sources, m.root, m.roots, m.tier, m.lenses, m.labels, m.carry, m.rules);
    if (m.t === 'check') return check(m.id, m.sources, m.root);
    if (!session) throw new Error('no description is open');
    if (m.t === 'rewind') return hold(m.hold);
    if (m.t === 'run-ahead') {
      aheadFrames = m.frames;
      return;
    }
    if (m.t === 'rewind-budget') {
      rewindBudget = m.bytes;
      if (rewind) rewind.budget = m.bytes;
      if (m.bytes === 0) frameTicks = [];
      return;
    }
    // While holding back, the views of the state that each status asks for show the machine where it is; anything else
    // ends the hold, and goes first to the place shown.
    const looks = m.t === 'texts' || m.t === 'view' || m.t === 'activity' || m.t === 'read' || m.t === 'numbers';
    if (holding && !looks) hold(false);
    if (!holding) settleBack();
    switch (m.t) {
      case 'start':
        notTogether();
        return await start(m.mod);
      case 'rules':
        try {
          notTogether();
          return await changeRules(m.text);
        } catch (err) {
          const at = err instanceof DescriptionError && err.pos?.file === RULES_FILE ? err.pos : null;
          return send({ t: 'ruled', error: (err as Error).message, at, text: rules, design: designId, tier: '' });
        }
      case 'seal':
        return seal(m.id, m.mod);
      case 'look':
        return look(m.first, m.look);
      case 'numbers':
        return numbers();
      case 'set-found':
        notTogether();
        edit((s) => {
          setFound(s.machine, m.found, m.value);
          return true;
        });
        return numbers();
      case 'set-place': {
        notTogether();
        const place = design!.places?.find((p) => p.name === m.name);
        if (!place) throw new Error(`the rules name no place "${m.name}"`);
        edit((s) => {
          setPlace(s.machine, place, m.value);
          return true;
        });
        return numbers();
      }
      case 'cause':
        try {
          return cause(m.id, m.of, m.until);
        } catch (err) {
          return send({ t: 'cause', id: m.id, cause: null, why: (err as Error).message });
        }
      case 'stops':
        return stops(m.id);
      case 'why':
        return why(m.id);
      case 'moves':
        return moves(m.id, m.of, m.edge, m.to);
      case 'patch':
        notTogether();
        return patch(m);
      case 'words':
        return words(m.words, m.known);
      case 'letters': {
        const memories = session ? memoriesOf(design!, session.machine) : [];
        return send({ t: 'letters', of: m.of, memories }, memories.map((x) => x.bytes.buffer));
      }
      case 'paint':
        notTogether();
        return void painter.start(m);
      case 'dab':
        return painter.dab(m);
      case 'undab':
        return painter.undab(m.id);
      case 'paint-keep':
        return void painter.keep(m.id).catch((err: Error) => send({ t: 'paint-failed', id: m.id, why: err.message }));
      case 'rule':
        notTogether();
        return void learner.start(m);
      case 'listen':
        notTogether();
        return void tuner.start(m);
      case 'listen-near':
        return tuner.near(m);
      case 'tune':
      case 'tune-keep':
        return void (m.t === 'tune' ? tuner.tune(m) : tuner.keep(m)).catch((err: Error) => send({ t: 'listen-failed', id: m.id, why: err.message }));
      case 'texts':
        return texts(m.id, m.place, m.holding);
      case 'go':
        notTogether();
        return go(m.tick);
      case 'read':
        return live();
      case 'write':
        notTogether();
        return write(m.contents);
      case 'run':
        return resume();
      case 'pause':
        return pause();
      case 'step':
        halt();
        if (!replaying) takeOver();
        takeWanted();
        if (m.untilFrame) {
          advance(m.ticks, true, false);
          checkSave();
          return status();
        }
        stepping = { session: session!, left: m.ticks };
        return stepMore();
      case 'speaker':
        speakers.set(m.name, m.port);
        return;
      case 'ready':
        return send({ t: 'ready', of: m.of });
      case 'speed':
        speed = m.factor;
        paceWall = performance.now();
        paceTick = session.tick;
        return;
      case 'input':
        wanted.set(m.name, m.value);
        return setInput(m.name, m.value);
      case 'load':
        notTogether();
        if (m.mine) givenBefore = { why: 'saves' };
        if (session.info.media.some((x) => x.name === m.name)) {
          const content = contentFor(m.name, m.bytes);
          mediaLoaded.set(m.name, content instanceof Uint8Array ? content.slice() : content);
          loadedDisk.set(m.name, m.disk);
          return load(m.name, content, m.disk);
        }
        return load(m.name, readable(m.bytes), m.disk);
      case 'change':
        notTogether();
        return change(m.name, m.disk && { id: m.disk.id, bytes: contentFor(m.name, m.disk.bytes) });
      case 'renew':
        taken.delete(m.disk);
        return;
      case 'snapshot':
        checkSave(); // what the machine has saved is kept before a state that holds it
        return send({ t: 'snapshot', state: snapshot(), left: m.left });
      case 'restore':
        notTogether();
        return restore(m.state, m.media);
      case 'view':
        return send({ t: 'view', view: view(m.memory, m.from, m.count) });
      case 'replay':
        notTogether();
        return replay(m.recording);
      case 'recording':
        return send({ t: 'recording', recording: recordingOf(session, description!, { tick: tickBase, hash: hashAtStart() }) });
      case 'given':
        return send({ t: 'given', given: packed(givenNow()), end: { tick: tick(), picture: pictureHash() } });
      case 'watch':
        notTogether();
        return watch(m.play);
      case 'take-over':
        takeOver();
        return status();
      case 'activity':
        return send({ t: 'activity', changed: activity() });
      case 'room-manifest':
        return roomManifest();
      case 'room-start':
        return roomStart(m.plan);
      case 'room-in':
        if (!together) return; // a message that comes after this browser left the game
        together.receive(m.message);
        return;
      case 'room-end':
        return roomEnd();
    }
  } catch (err) {
    send({ t: 'error', message: (err as Error).message, at: err instanceof DescriptionError ? err.pos : null });
  }
}
