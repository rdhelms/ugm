// The worker that owns the Session. It runs the description through the host boundary, paces the run against
// real time from the declared `host clock`, and sends the page every frame, every sample, and every change that the
// machine makes to a storage (a `host save` memory, or a `host media` memory such as a disk it writes), for the page
// to keep. It knows nothing about any particular machine: everything it does follows from `Session.info`.

import { applyMod, carryState, descriptionOf, eventsOf, recordingOf, type Description, type InputEvent, type Recording, decodeState, DescriptionError, elaborate, parseLenses, readContents, restore as restoreState, Session, sha256, targetKey, writeContents, type Design, type Lenses, type Mod, type Source, type Tier, type VideoFrame } from '../src/index.ts';
import { precompiled, programModule } from '../src/compile.ts';
import { closures } from '../src/closure.ts';
import { prepareWasm, wasm, wasmSupport } from '../src/wasm.ts';
import { roots } from './roots.ts';
import { parseRoot } from '../src/elaborate.ts';
import type { FromRunner, SaveState, StateView, TierChoice, ToRunner } from './protocol.ts';
import { ACTIVITY_LIMIT, tierName } from './protocol.ts';
import { viewsOf, type Labels } from './diagram.ts';
import { figureOf } from './drawing.ts';
import { Together, type Plan } from '../src/together.ts';
import { stateDigest } from '../src/state.ts';
import { turnTicksOf } from './together.ts';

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
let description: Description | null = null; // the description open, as a recording names it (host.ts)
let session: Session | null = null;
let run = ''; // identifies the current Session among the Sessions of every visit
let generation = 0; // counts the restores that cut back this Session's log
let tickBase = 0; // the tick of the state the Session started from
let startHash = ''; // the state hash of the state the Session started from
let startFrom: SaveState | null = null; // the state the Session started from, when not the design's initial state
// A replay of a recording (host.ts, Recording) in progress: the events still to make, each at its tick of the
// Session, and the state the recording ended in. While it lasts the person's own inputs are not taken.
let replaying: { events: InputEvent[]; end: Recording['end'] } | null = null;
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
let measured = { wall: 0, tick: 0, rate: 0 };
let timer: ReturnType<typeof setTimeout> | null = null;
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
let mediaLoaded = new Map<string, Uint8Array>();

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
async function open(sources: Source[], root: string | null, known: string[] | null, choice: TierChoice, lensTexts: string[], labels: Labels, carry: boolean): Promise<void> {
  pause();
  const before = carry && session ? { design: session.design, state: session.snapshot().state, tick: tick() } : null;
  let chosen = root;
  if (chosen === null) {
    const candidates = known ?? roots(sources);
    if (candidates.length === 0) throw new Error('the sources declare no component');
    if (candidates.length > 1) return send({ t: 'choose', roots: candidates });
    chosen = candidates[0];
  }
  const d = elaborate(sources, chosen);
  const t = await tierFor(d, choice);
  together = null;
  mediaLoaded = new Map();
  const l = lensesFor(d, lensTexts);
  design = d;
  lenses = l.lenses;
  tier = t.tier;
  designId = designKey(sources, chosen);
  description = descriptionOf(sources, chosen);
  startSession(null);
  let carried = 0;
  if (before) {
    // A state edit is not an input, so the carried state starts a new Session (see `write`).
    carried = carryState(before.design, before.state, session!.machine).length;
    const snap = session!.snapshot();
    startSession({ design: designId, run, generation, tick: before.tick, logLength: snap.logLength, state: snap.state, hash: '' });
  }
  const s = session!;
  keepMedia = true;
  kept = contentsOf(s);
  const drawn = viewsOf(d, labels);
  const top = drawn.views.find((v) => v.part === drawn.top);
  const drawing = top ? figureOf(top.graph, 'play', `How ${drawn.top.title} is built`, null) : '';
  send({ t: 'opened', info: s.info, root: chosen, design: designId, run, tier: t.name, lenses: l.lenses, lensError: l.error, drawing, carried: before ? carried : null });
  status();
}

function startSession(from: SaveState | null): void {
  session = tier ? new Session(design!, tier) : new Session(design!);
  changed = new Set();
  queued = [];
  latestOnly = new Set<string>([...session.info.pointers.flatMap((p) => [p.x, p.y, p.motionX, p.motionY]), ...session.info.time.map((t) => t.input)].filter((n): n is string => n !== null));
  lastSecond = -1;
  replaying = null;
  startFrom = from;
  run = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  generation = 0;
  tickBase = 0;
  if (from) {
    restoreState(session.machine, from.state);
    tickBase = from.tick;
  }
  startHash = session.hash();
}

const tick = (): number => tickBase + (session ? session.tick : 0);

function status(): void {
  const room = together && { turn: together.turn, waitingFor: together.waitingFor(), diverged: together.diverged };
  send({ t: 'status', tick: tick(), running, advancing: running || stepping !== null, ticksPerSecond: measured.rate, room });
}

// Runs `ticks` ticks and sends the newest frame of each video output, the samples of each audio output, and any
// changed save memory.
function advance(ticks: number, untilFrame: boolean, withAudio: boolean): void {
  const s = session!;
  const latest = new Map<string, VideoFrame>();
  const audio = s.info.audio.map((a) => a.channels.map(() => [] as Int32Array[]));
  let left = ticks;
  const start = performance.now();
  while (left > 0) {
    let n = Math.min(left, slice);
    if (replaying) {
      const r = replaying;
      while (r.events.length > 0 && r.events[0].tick === s.tick) {
        const e = r.events.shift()!;
        if (e.kind === 'input') s.setInput(e.name, e.value);
        else s.load(e.name, e.bytes);
      }
      n = Math.min(n, (r.events.length > 0 ? r.events[0].tick : r.end.tick - tickBase) - s.tick);
      if (n <= 0) {
        replayed();
        break;
      }
    }
    if (together) {
      n = Math.min(n, together.ready());
      sendRoom();
      if (n === 0) break;
    }
    const t0 = performance.now();
    const out = s.run(n, { untilFrame: untilFrame || queued.length > 0 });
    const dt = performance.now() - t0;
    left -= out.ticks;
    if (replaying && replaying.events.length === 0 && tick() === replaying.end.tick) replayed();
    if (out.frames.length > 0 || (s.info.video.length === 0 && out.ticks > 0)) framePassed();
    for (const f of out.frames) latest.set(f.name, f);
    out.audio.forEach((a, k) => a.channels.forEach((c, j) => audio[k][j].push(c)));
    if (dt < 1 && out.ticks === slice) slice *= 2;
    else if (dt > 4 && slice > 1) slice = Math.max(1, slice >> 1);
    if (untilFrame && out.frames.length > 0) break;
    if (performance.now() - start > BUDGET_MS) break;
  }
  for (const [name, f] of latest) send({ t: 'frame', name, width: f.width, height: f.height, pixelShape: f.pixelShape, rgba: f.rgba }, [f.rgba.buffer]);
  if (withAudio) {
    s.info.audio.forEach((a, k) => {
      const channels = a.channels.map((c, j) => {
        const scale = 2 ** (c.bits - 1);
        const parts = audio[k][j];
        const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
        let n = 0;
        for (const p of parts) for (const v of p) out[n++] = v / scale;
        return out;
      });
      if (channels[0].length > 0) send({ t: 'audio', name: a.name, channels }, channels.map((c) => c.buffer));
    });
  }
}

// The storages that the page keeps, and the memory slot of each.
function keptStorages(s: Session): { name: string; mem: number }[] {
  // A game played together starts with no save of the person's, and what it writes is not theirs to keep.
  if (together) return [];
  return [...s.design.host.save, ...(keepMedia ? s.design.host.media : [])];
}

function contentOf(s: Session, x: { name: string; mem: number }, reuse?: Uint32Array | string): Uint32Array | string {
  const m = s.design.mems[x.mem];
  if (m.width > 32) return sha256(s.read(x.name));
  const into = reuse instanceof Uint32Array && reuse.length === m.size ? reuse : new Uint32Array(m.size);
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

let scratch: Uint32Array | undefined; // reused for the comparison, to spare the garbage of a copy of each disk
function checkSave(): void {
  const s = session!;
  for (const x of keptStorages(s)) {
    const now = contentOf(s, x, scratch);
    if (!same(kept.get(x.name), now)) {
      const was = kept.get(x.name);
      kept.set(x.name, now);
      scratch = was instanceof Uint32Array ? was : undefined;
      const bytes = s.read(x.name);
      send({ t: 'save', name: x.name, bytes }, [bytes.buffer]);
    } else if (now instanceof Uint32Array) {
      scratch = now;
    }
  }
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
  if (now - measured.wall >= 500) {
    if (measured.wall > 0) measured.rate = ((tick() - measured.tick) * 1000) / (now - measured.wall);
    measured = { wall: now, tick: tick(), rate: measured.rate };
    checkSave();
    status();
  }
  timer = setTimeout(pace, rate === null ? 0 : 4);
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
    timer = setTimeout(stepMore, 0);
    return status();
  }
  stepping = null;
  checkSave();
  status();
}

function resume(): void {
  if (stepping) {
    stepping = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  if (running || !session) return;
  running = true;
  paceWall = performance.now();
  paceTick = session.tick;
  measured = { wall: paceWall, tick: tick(), rate: 0 };
  pace();
  status();
}

// Starts the Session again from the state it started from, with the loads of its log that the recording names (by
// SHA-256), and makes each input of the recording at its tick as the machine runs, stepping to the tick at which the
// recording ended; then answers with 'replayed'.
function replay(r: Recording): void {
  const d = r.description;
  if (!d || d.root !== description!.root || d.sources !== description!.sources) throw new Error('those inputs are of a description other than the one open');
  if (r.start.tick !== tickBase || r.start.hash !== startHash) throw new Error('those inputs start from a state other than the one this run started in');
  const files = new Map<string, Uint8Array>();
  for (const e of session!.log) if (e.kind === 'load') files.set(sha256(e.bytes), e.bytes);
  const events = eventsOf(r, (sha) => files.get(sha) ?? null);
  pause();
  startSession(startFrom);
  replaying = { events, end: r.end };
  kept = new Map();
  stepping = { session: session!, left: r.end.tick - tickBase };
  stepMore();
}

function replayed(): void {
  const r = replaying!;
  replaying = null;
  send({ t: 'replayed', end: r.end, tick: tick(), hash: session!.hash() });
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
  if (timer !== null) clearTimeout(timer);
  timer = null;
  measured.rate = 0;
}

function snapshot(): SaveState {
  const s = session!;
  const snap = s.snapshot();
  return { design: designId, run, generation, tick: tickBase + snap.tick, logLength: snap.logLength, state: snap.state, hash: s.hash() };
}

function restore(state: SaveState): void {
  if (state.design !== designId) throw new Error('that save state belongs to a different description');
  const wasRunning = running;
  pause();
  const s = session!;
  if (state.run === run && state.generation === generation && state.logLength <= s.log.length) {
    // A state from this Session's own history: the Session returns to it, log and all.
    replaying = null;
    s.restore({ tick: state.tick - tickBase, logLength: state.logLength, state: state.state });
    generation++;
  } else {
    // Any other state of this description starts a new Session from that state.
    startSession(state);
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
function start(mod: Mod | null): void {
  const s = session!;
  const keys = [...new Set((lenses?.lenses ?? []).map((l) => targetKey(l.target)))];
  const base = readContents(s, keys);
  let current = base;
  let modError: string | null = null;
  if (mod && lenses) {
    try {
      current = applyMod(mod, base, lenses).contents;
      const written = [...current].filter(([k]) => k in mod.base);
      writeContents(s, new Map(written));
      // As with any state edit (see `write`), a mod that writes more than storages starts a new Session from the state
      // it made, so that the Session's log, and a recording of it, start from that state.
      if (written.some(([k]) => !k.startsWith('storage:'))) startSession(snapshot());
    } catch (e) {
      modError = (e as Error).message;
      current = base;
    }
  }
  keepMedia = mod === null;
  kept = contentsOf(session!);
  send({ t: 'contents', base: Object.fromEntries(base), current: Object.fromEntries(current), mod: modError === null ? mod : null, modError });
}

function live(): void {
  const keys = [...new Set((lenses?.lenses ?? []).map((l) => targetKey(l.target)))];
  send({ t: 'live', contents: Object.fromEntries(readContents(session!, keys)) });
}

// A state edit is not an input, so the Session's log could not reproduce it: the edited state starts a new Session.
function write(contents: Record<string, Uint8Array>): void {
  const wasRunning = running;
  pause();
  writeContents(session!, new Map(Object.entries(contents)));
  if (Object.keys(contents).some((k) => !k.startsWith('storage:'))) startSession(snapshot());
  if (wasRunning) resume();
  else status();
  live();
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
  const media = s.info.media.map((m) => ({ name: m.name, sha256: mediaLoaded.has(m.name) ? sha256(mediaLoaded.get(m.name)!) : null }));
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
    if (m.t === 'open') return await open(m.sources, m.root, m.roots, m.tier, m.lenses, m.labels, m.carry);
    if (m.t === 'check') return check(m.id, m.sources, m.root);
    if (!session) throw new Error('no description is open');
    switch (m.t) {
      case 'start':
        notTogether();
        return start(m.mod);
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
        if (m.untilFrame) {
          advance(m.ticks, true, false);
          checkSave();
          return status();
        }
        stepping = { session: session!, left: m.ticks };
        return stepMore();
      case 'speed':
        speed = m.factor;
        paceWall = performance.now();
        paceTick = session.tick;
        return;
      case 'input':
        return setInput(m.name, m.value);
      case 'load':
        notTogether();
        if (session.info.media.some((x) => x.name === m.name)) mediaLoaded.set(m.name, m.bytes.slice());
        session.load(m.name, m.bytes);
        {
          const x = keptStorages(session).find((k) => k.name === m.name);
          if (x) kept.set(m.name, contentOf(session, x));
        }
        return;
      case 'snapshot':
        return send({ t: 'snapshot', state: snapshot() });
      case 'restore':
        notTogether();
        return restore(m.state);
      case 'view':
        return send({ t: 'view', view: view(m.memory, m.from, m.count) });
      case 'replay':
        notTogether();
        return replay(m.recording);
      case 'recording':
        return send({ t: 'recording', recording: recordingOf(session, description!, { tick: tickBase, hash: startHash }) });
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
