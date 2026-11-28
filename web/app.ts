// The page: the library of the descriptions in the repository, and the player, which opens a description, shows
// what the worker running it sends, and turns the person's actions into messages to that worker. Everything it
// shows and offers follows from the build's listing of machines/, `Session.info` and the declared state, so it
// works the same way for every description.

import * as store from './store.ts';
import { Controls, defaultBindings, describeKey, describePad, type Binding } from './controls.ts';
import type { FromRunner, SaveState, StateView, TierChoice, ToRunner } from './protocol.ts';
import type { HostInfo, Source } from '../src/index.ts';
import type { Claim } from '../src/evidence.ts';

// A machine's own original content for the storages of its root, as the build lists it (web/build.ts).
type Content = { root: string; storages: Record<string, { file: string; base64: string }> } | null;
type Listing = { name: string; sources: Source[]; roots: string[]; content: Content; original: boolean; claims: Claim[] };
type Opened = { sources: Source[]; root: string; info: HostInfo; design: string; label: string; content: Content };
type Kept = { saved: number; state: SaveState };

const el = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const { dataset, ...rest } = props as { dataset?: Record<string, string> };
  const e = Object.assign(document.createElement(tag), rest);
  Object.assign(e.dataset, dataset);
  e.append(...children);
  return e;
};

const worker = new Worker(new URL('./runner.js', import.meta.url), { type: 'module' });
const post = (m: ToRunner, transfer: Transferable[] = []): void => worker.postMessage(m, transfer);

// Storage keys. Media and save content belong to a root component's name, so that they outlast edits to its
// description; save states belong to the exact description, because only it has their layout.
const keyOf = {
  media: (root: string, name: string) => `media/${root}/${name}`,
  save: (root: string, name: string) => `save/${root}/${name}`,
  bindings: (root: string) => `bindings/${root}`,
  states: (design: string) => `state/${design}/`,
};

let opened: Opened | null = null;
let opening: { sources: Source[]; label: string; content: Content; roots: string[] | null } | null = null;
let wantRunning = true;
let controls: Controls | null = null;
const screens = new Map<string, CanvasRenderingContext2D>();
let speakers = new Map<string, { context: AudioContext; node: AudioWorkletNode | null }>();
let previous = new Map<string, bigint>(); // values in the last state view, to mark what changed

// ----- opening a description -----------------------------------------------------------------------------------

// `roots`: the components that can be the root, lowest level first, when the listing knows them; the first opens
// unless `root` names another, and the person can choose among them. Otherwise the runner finds them, and asks.
function open(sources: Source[], label: string, root: string | null = null, content: Content = null, roots: string[] | null = null): void {
  delete document.body.dataset.ready; // set again once the description is open and its input is mapped
  show('player');
  el('name').textContent = label;
  document.title = `${label} · Play · UGM`;
  opening = { sources, label, content, roots };
  const chosen = root ?? roots?.[0] ?? null;
  showRoots(roots ?? [], chosen);
  post({ t: 'open', sources, root: chosen, roots, tier: el<HTMLSelectElement>('tier').value as TierChoice });
}

function showRoots(roots: string[], chosen: string | null): void {
  const sel = el<HTMLSelectElement>('root');
  sel.replaceChildren(...roots.map((r) => make('option', { value: r, textContent: r })));
  if (chosen !== null) sel.value = chosen;
  el('root-choice').hidden = roots.length < 2;
}

async function onOpened(info: HostInfo, root: string, design: string, tier: string): Promise<void> {
  const o: Opened = { sources: opening!.sources, root, info, design, label: opening!.label, content: opening!.content };
  opened = o;
  showError(null);
  el('name').textContent = o.label;
  el('title').textContent = `${o.label} — root ${root} — ${tier}`;
  el('title').dataset.tier = tier;
  el('info').textContent = JSON.stringify(info, (_, v) => (typeof v === 'bigint' ? Number(v) : v), 2);
  buildScreens(info);
  await buildSpeakers(info);
  const stored = await store.get<Binding[]>(keyOf.bindings(root));
  controls = new Controls(info.inputs, stored ?? defaultBindings(info.inputs, info.keyboard), (name, value) => {
    post({ t: 'input', name, value });
    renderHeld();
  });
  renderBindings();
  // Before the first tick, each storage gets the content the person keeps for it, or else the machine's own.
  for (const m of info.media) {
    const bytes = (await store.get<{ file: string; bytes: Uint8Array }>(keyOf.media(root, m.name)))?.bytes ?? own(o, m.name)?.bytes;
    if (bytes) post({ t: 'load', name: m.name, bytes });
  }
  for (const s of info.save) {
    const bytes = (await store.get<Uint8Array>(keyOf.save(root, s.name))) ?? own(o, s.name)?.bytes;
    if (bytes) post({ t: 'load', name: s.name, bytes });
  }
  await renderContent();
  await renderStates();
  el<HTMLSelectElement>('mem').replaceChildren();
  previous = new Map();
  post({ t: 'speed', factor: speedFactor() });
  if (wantRunning) post({ t: 'run' });
  else requestView();
  document.body.dataset.ready = design;
}

// The machine's own content for a storage, when the description came from the repository with it.
function own(o: Opened, storage: string): { file: string; bytes: Uint8Array } | null {
  const c = o.content?.root === o.root ? o.content.storages[storage] : undefined;
  return c ? { file: c.file, bytes: Uint8Array.from(atob(c.base64), (ch) => ch.charCodeAt(0)) } : null;
}

// The box, in CSS pixels, that the video outputs share at a whole-number scale; narrower windows scale them down.
const SCREEN = { width: 960, height: 560 };

function buildScreens(info: HostInfo): void {
  screens.clear();
  const box = el('screens');
  box.replaceChildren();
  for (const v of info.video) {
    const canvas = make('canvas', { width: v.width, height: v.height });
    const scale = Math.max(1, Math.floor(Math.min(SCREEN.width / info.video.length / v.width, SCREEN.height / v.height)));
    canvas.style.width = `${v.width * scale}px`;
    canvas.dataset.name = v.name;
    box.append(make('figure', {}, canvas, make('figcaption', {}, `${v.name} · ${v.width}×${v.height}`)));
    screens.set(v.name, canvas.getContext('2d')!);
  }
}

async function buildSpeakers(info: HostInfo): Promise<void> {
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
    const entry: { context: AudioContext; node: AudioWorkletNode | null } = { context, node: null };
    speakers.set(a.name, entry);
    await context.audioWorklet.addModule(new URL('./speaker.js', import.meta.url));
    entry.node = new AudioWorkletNode(context, 'ugm-speaker', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [a.channels.length],
      processorOptions: { rate, channels: a.channels.length },
    });
    entry.node.connect(context.destination);
  }
  updateSoundButton();
}

function updateSoundButton(): void {
  el('sound').hidden = ![...speakers.values()].some((s) => s.context.state === 'suspended');
}

function resumeSound(): void {
  for (const s of speakers.values()) if (s.context.state === 'suspended') void s.context.resume().then(updateSoundButton);
}

// ----- messages from the worker ----------------------------------------------------------------------------------

worker.onmessage = (e: MessageEvent<FromRunner>) => {
  const m = e.data;
  switch (m.t) {
    case 'opened':
      void onOpened(m.info, m.root, m.design, m.tier);
      return;
    case 'choose':
      if (opening) opening.roots = m.roots;
      return showRoots(m.roots, null);
    case 'error':
      return showError(m.message);
    case 'frame': {
      const ctx = screens.get(m.name);
      if (ctx) ctx.putImageData(new ImageData(new Uint8ClampedArray(m.rgba.buffer as ArrayBuffer), m.width, m.height), 0, 0);
      return;
    }
    case 'audio': {
      const node = speakers.get(m.name)?.node;
      if (node) node.port.postMessage(m.channels, m.channels.map((c) => c.buffer));
      return;
    }
    case 'status':
      return renderStatus(m.tick, m.running, m.ticksPerSecond);
    case 'save':
      if (opened) void store.put(keyOf.save(opened.root, m.name), m.bytes).then(renderContent);
      return;
    case 'view':
      return renderView(m.view);
    case 'snapshot':
      void store.put(`${keyOf.states(m.state.design)}${String(Date.now()).padStart(16, '0')}`, { saved: Date.now(), state: m.state } satisfies Kept).then(renderStates);
      return;
  }
};

function showError(message: string | null): void {
  const e = el('error');
  e.hidden = message === null;
  e.textContent = message ?? '';
}

// ----- status, content, save states ------------------------------------------------------------------------------

function renderStatus(tick: number, running: boolean, ticksPerSecond: number): void {
  const clock = opened?.info.clock;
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

function describeOwn(o: Opened, storage: string): string {
  const c = own(o, storage);
  return c ? `nothing; starts with the machine's own ${c.file}, ${c.bytes.length} bytes` : 'nothing';
}

async function renderContent(): Promise<void> {
  const o = opened;
  if (!o) return;
  const body = el('content').querySelector('tbody')!;
  const rows: HTMLTableRowElement[] = [];
  const missing: string[] = []; // media storages that hold nothing
  for (const m of o.info.media) {
    const kept = await store.get<{ file: string; bytes: Uint8Array }>(keyOf.media(o.root, m.name));
    const input = make('input', { type: 'file' });
    input.dataset.media = m.name;
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const bytes = new Uint8Array(await f.arrayBuffer());
      await store.put(keyOf.media(o.root, m.name), { file: f.name, bytes });
      post({ t: 'load', name: m.name, bytes: bytes.slice() });
      await renderContent();
    };
    const forget = make('button', { textContent: 'Forget', disabled: !kept, className: 'button small' });
    forget.onclick = () => void store.remove(keyOf.media(o.root, m.name)).then(renderContent);
    if (!kept && !own(o, m.name)) missing.push(m.name);
    rows.push(make('tr', {}, make('td', {}, 'media'), make('td', {}, m.name), make('td', {}, `up to ${m.bytes} bytes`),
      make('td', {}, kept ? `${kept.file}, ${kept.bytes.length} bytes` : describeOwn(o, m.name)),
      make('td', { className: 'actions-cell' }, make('label', { className: 'button small', title: 'Loaded at the current tick; Reset restarts with it' }, 'Supply…', input), ' ', forget)));
  }
  for (const s of o.info.save) {
    const kept = await store.get<Uint8Array>(keyOf.save(o.root, s.name));
    const forget = make('button', { textContent: 'Forget', disabled: !kept, className: 'button small', title: 'The running machine keeps its memory until Reset' });
    forget.onclick = () => void store.remove(keyOf.save(o.root, s.name)).then(renderContent);
    rows.push(make('tr', {}, make('td', {}, 'save'), make('td', {}, s.name), make('td', {}, `${s.bytes} bytes`),
      make('td', { dataset: { save: s.name, hex: kept ? [...kept].map((b) => b.toString(16).padStart(2, '0')).join('') : '' } }, kept ? `${kept.length} bytes` : describeOwn(o, s.name)),
      make('td', { className: 'actions-cell' }, forget)));
  }
  body.replaceChildren(...rows);
  const needs = el('needs');
  needs.hidden = missing.length === 0;
  needs.textContent = missing.length === 0 ? '' : `${missing.length === 1 ? 'The media storage' : 'The media storages'} ${missing.join(', ')} ${missing.length === 1 ? 'holds' : 'hold'} no content. Supply your own copy under Content below.`;
}

async function renderStates(): Promise<void> {
  const o = opened;
  if (!o) return;
  const prefix = keyOf.states(o.design);
  const list = el('states');
  const items: HTMLLIElement[] = [];
  for (const k of await store.keys(prefix)) {
    const kept = await store.get<Kept>(k);
    if (!kept) continue;
    const restore = make('button', { textContent: 'Restore', className: 'button small' });
    restore.onclick = () => post({ t: 'restore', state: kept.state });
    const remove = make('button', { textContent: 'Delete', className: 'button small quiet' });
    remove.onclick = () => void store.remove(k).then(renderStates);
    items.push(make('li', {},
      make('span', { className: 'state-tick' }, `tick ${kept.state.tick}`),
      make('span', { className: 'state-meta' }, `${kept.state.hash.slice(0, 12)}… · ${new Date(kept.saved).toLocaleString()}`),
      make('span', { className: 'state-actions' }, restore, ' ', remove)));
  }
  list.replaceChildren(...items);
}

// ----- input -----------------------------------------------------------------------------------------------------

function renderBindings(): void {
  const c = controls;
  if (!c || !opened) return;
  const root = opened.root;
  const body = el('bindings').querySelector('tbody')!;
  const saveBindings = () => {
    void store.put(keyOf.bindings(root), c.bindings);
    renderBindings();
  };
  body.replaceChildren(...c.bindings.map((b) => {
    const key = make('button', { textContent: describeKey(b), className: 'button small' });
    key.onclick = () => {
      key.textContent = 'press a key…';
      c.bindNext(b, 'key', saveBindings);
    };
    const pad = make('button', { textContent: describePad(b.pad), className: 'button small' });
    pad.onclick = () => {
      pad.textContent = 'press a gamepad control…';
      c.bindNext(b, 'pad', saveBindings);
    };
    const held = make('td', { className: 'num' });
    held.dataset.port = b.port;
    held.dataset.bit = String(b.bit);
    return make('tr', {}, make('td', {}, b.port), make('td', { className: 'num' }, String(b.bit)), make('td', {}, key), make('td', {}, pad), held);
  }));
  renderHeld();
}

function renderHeld(): void {
  for (const td of el('bindings').querySelectorAll<HTMLElement>('td[data-port]')) {
    td.textContent = (controls!.value(td.dataset.port!) >> BigInt(td.dataset.bit!)) & 1n ? '1' : '0';
  }
}

const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
window.addEventListener('keydown', (e) => {
  resumeSound();
  if (typing(e.target)) return;
  // A key typed with Control, Alt or Meta is a shortcut of the browser, not a character.
  if (controls?.keyDown(e.code, e.ctrlKey || e.altKey || e.metaKey ? '' : e.key)) e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (controls?.keyUp(e.code)) e.preventDefault();
});
window.addEventListener('blur', () => controls?.releaseAll());
window.addEventListener('pointerdown', resumeSound);
const pollPads = () => {
  controls?.poll();
  requestAnimationFrame(pollPads);
};
requestAnimationFrame(pollPads);

// ----- the state view --------------------------------------------------------------------------------------------

const hex = (v: bigint, width: number) => v.toString(16).padStart(Math.ceil(width / 4), '0');
const MEM_ROWS = 16;
const MEM_COLUMNS = 16;

function requestView(): void {
  if (!opened || !el<HTMLDetailsElement>('state-panel').open) return;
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

el('run').onclick = () => {
  wantRunning = true;
  post({ t: 'run' });
};
el('pause').onclick = () => {
  wantRunning = false;
  post({ t: 'pause' });
};
el('step').onclick = () => {
  wantRunning = false;
  post({ t: 'step', ticks: Math.max(1, Number(el<HTMLInputElement>('step-ticks').value) || 1), untilFrame: false });
};
el('step-frame').onclick = () => {
  wantRunning = false;
  post({ t: 'step', ticks: Number.MAX_SAFE_INTEGER, untilFrame: true });
};
el('speed').onchange = () => post({ t: 'speed', factor: speedFactor() });
el('reset').onclick = () => opened && open(opened.sources, opened.label, opened.root, opened.content);
el('tier').onchange = () => opened && open(opened.sources, opened.label, opened.root, opened.content);
el('sound').onclick = resumeSound;
el('snapshot').onclick = () => post({ t: 'snapshot' });
el('bindings-reset').onclick = () => {
  if (!controls || !opened) return;
  controls.bindings = defaultBindings(opened.info.inputs, opened.info.keyboard);
  void store.remove(keyOf.bindings(opened.root));
  renderBindings();
};
el('root-go').onclick = () => opening && open(opening.sources, opening.label, el<HTMLSelectElement>('root').value, opening.content, opening.roots);
el('state-panel').addEventListener('toggle', requestView);
el('mem').onchange = () => {
  el<HTMLInputElement>('mem-from').value = '0';
  requestView();
};
el('mem-from').onchange = requestView;
const page = (d: number) => () => {
  const f = el<HTMLInputElement>('mem-from');
  f.value = String(Math.max(0, (Number(f.value) || 0) + d * MEM_ROWS * MEM_COLUMNS));
  requestView();
};
el('mem-prev').onclick = page(-1);
el('mem-next').onclick = page(1);

el<HTMLInputElement>('file').onchange = async () => {
  const files = [...(el<HTMLInputElement>('file').files ?? [])];
  if (files.length === 0) return;
  const sources = await Promise.all(files.map(async (f) => ({ file: f.name, text: await f.text() })));
  el<HTMLInputElement>('file').value = '';
  history.replaceState(null, '', location.pathname);
  open(sources, files.map((f) => f.name).join(', '));
};

// ----- the library -----------------------------------------------------------------------------------------------

function show(view: 'library' | 'player'): void {
  el('library').hidden = view !== 'library';
  el('player').hidden = view !== 'player';
}

// A card for each description: its name, the components that can be its root, and either that it was made in
// UGM or a summary of each claim it makes, from its claims.json.
function card(m: Listing): HTMLLIElement {
  const kicker = m.original ? 'Made in UGM' : m.claims.length > 0 ? `${m.claims.length} ${m.claims.length === 1 ? 'claim' : 'claims'}` : 'No claims yet';
  const claims = m.claims.map((c) => {
    const fill = make('span', { className: c.expect.passing === c.expect.total ? 'meter-fill full' : 'meter-fill' });
    fill.style.width = `${c.expect.total === 0 ? 0 : (c.expect.passing / c.expect.total) * 100}%`;
    return make('li', { title: c.statement },
      make('span', { className: 'claim-line' }, make('span', { className: 'kind' }, c.evidence), make('span', { className: 'claim-source' }, c.source.name)),
      make('span', { className: 'meter' }, fill),
      make('span', { className: 'claim-count' }, `${c.expect.passing}/${c.expect.total} ${c.expect.unit}s`));
  });
  const link = make('a', { className: 'card', href: `?machine=${encodeURIComponent(m.name)}` },
    make('span', { className: m.original ? 'kicker original' : 'kicker' }, kicker),
    make('h3', {}, m.name),
    make('span', { className: 'card-roots' }, m.roots.join(' · ')),
    ...(claims.length > 0 ? [make('ul', { className: 'card-claims' }, ...claims)] : []),
    make('span', { className: 'card-go', ariaHidden: 'true' }, 'Open →'));
  return make('li', {}, link);
}

function renderLibrary(machines: Listing[]): void {
  const shelf = (title: string, list: Listing[]) => list.length === 0 ? [] : [make('section', { className: 'shelf' },
    make('h2', { className: 'section-title' }, title), make('ul', { className: 'cards' }, ...list.map(card)))];
  el('shelves').replaceChildren(
    ...shelf('Made in UGM', machines.filter((m) => m.original)),
    ...shelf('Existing machines', machines.filter((m) => !m.original)));
}

// The descriptions in the repository, which the build writes into machines.js.
const { machines } = (await import(new URL('../machines.js', import.meta.url).href)) as { machines: Listing[] };
renderLibrary(machines);
const asked = new URLSearchParams(location.search).get('machine');
const first = machines.find((m) => m.name === asked);
if (first) open(first.sources, first.name, null, first.content, first.roots);
else {
  show('library');
  if (asked !== null) showError(`The repository has no description named "${asked}".`);
}
