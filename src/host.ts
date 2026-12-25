// The host boundary: the one interface between a running description and the outside world.
//
// A host (a browser page, a test, a command-line tool) creates a Session for a Design and drives it. Everything
// that crosses the boundary is listed here:
//   time     the host chooses how many ticks to run; `info.clock` says how many ticks make a second.
//   input    the host sets the root's `in` ports with setInput; each value holds until the host changes it.
//   storage  the host fills `host media` memories (content the person supplies) and `host save` memories
//            (content the host keeps between sessions) with load, and reads them back with read.
//            A host changes a `removable` medium as a person does: it loads no bytes, which takes the medium out, runs
//            the machine for CHANGE_SECONDS or more, in which the machine can sense that there is none, and loads the
//            other medium.
//            A medium may be read in parts (ir.ts, Storage), so that neither the machine nor the host holds all of it: the
//            host gives it as a Medium (content.ts), and run fills its memory with the part that the machine asks for.
//            What a machine writes on such a medium is a save of its own, which the host keeps beside the content.
//   pixels   each tick in which a `host video` frame signal is 1, run returns the video memory as an RGBA frame: the
//            whole memory, or the first pixels of it that the video's shown size gives in that tick (ir.ts, Video).
//            Each frame gives the shape in which the machine's display showed its pixels, for the host to show them
//            so; `info.video` gives that shape when it is the same in every frame, and null when each frame gives it.
//   sound    each tick in which a `host audio` strobe signal is 1, run returns one sample from each channel.
//   outputs  the host reads the root's `out` ports with output.
//   keyboard a `host keyboard` says which character the key of each bit of an input types, and with which bits
//            held, so that a host can set those bits from the characters a person types (`info.keyboard`).
//   places   a `host places` says the place on a keyboard of the key of each bit of an input, so that a host can
//            set those bits from the keys a person holds at those places (`info.places`).
//   pads     a `host pad` says which bits of an input are the directions of a direction pad and which are buttons,
//            with each button's label, and which inputs its sticks set, so that a host can lay out controls for them and
//            bind keys to them (`info.pads`).
//   pointers a `host pointer` says which inputs hold the pixel of a video under a pointer, which count its motion over
//            that video, and which hold its buttons and its wheel, so that a host can set them from a mouse or a touch
//            (`info.pointers`).
//   time     a `host time` says which input holds the local date and time, which the host sets (`info.time`).
// Every input and every load is recorded, with the tick before which it took effect, in `log`. Running the same
// Design from its initial state with the same log gives the same states, frames, and samples on every host and on
// every tier (executor.ts); the reference interpreter is the tier unless the host chooses another.

import type { Design, Directions, PixelShape, Rational, Storage } from './ir.ts';
import type { Source } from './elaborate.ts';
import type { Executor, Tier } from './executor.ts';
import { interpreter } from './interpret.ts';
import { fillMemory, partOf, Parts, sha256Of, withChanges, type Content, type Records } from './content.ts';
import { restore as restoreState, snapshot as snapshotState, stateHash } from './state.ts';
import { sha256 } from './sha256.ts';
import { hostReads, hostWatchOf } from './analysis.ts';

// The time, in seconds of the machine's clock, that a removable medium is out of the machine while a host changes it: about
// as long as a person's hands need, so that a machine that looks for a medium only now and then sees that it was out.
export const CHANGE_SECONDS = 2;

export type HostInfo = {
  clock: Rational | null; // ticks per second, as num / den
  inputs: { name: string; width: number }[];
  outputs: { name: string; width: number }[];
  video: { name: string; width: number; height: number; pixelShape: PixelShape | null }[]; // width x height: the most pixels a frame has; pixelShape: the shape of each pixel, or null when each frame gives it (ir.ts, Video)
  audio: { name: string; rate: Rational; channels: { name: string; bits: number }[] }[]; // rate: samples per second
  media: { name: string; bytes: number; optional: boolean; removable: boolean; inParts: boolean }[]; // bytes: the most bytes the content has; removable: a person changes the medium while the machine runs; inParts: the machine reads it in parts (ir.ts)
  save: { name: string; bytes: number; changes: ({ of: string } & Records) | null }[]; // changes: the save holds what the machine wrote on the medium `of`, which it reads in parts (ir.ts)
  keyboard: { name: string; input: string; chars: number[]; held: number[] }[]; // chars[k]: the character of bit k of input (ir.ts)
  places: { name: string; input: string; usages: number[] }[]; // usages[k]: the place of bit k of input (ir.ts)
  pads: { name: string; input: string; directions: Directions | null; buttons: { bit: number; label: string }[]; sticks: { x: string; y: string }[] }[]; // ir.ts
  pointers: { name: string; video: string; x: string | null; y: string | null; motionX: string | null; motionY: string | null; buttons: string | null; wheelX: string | null; wheelY: string | null }[]; // ir.ts
  time: { name: string; input: string }[]; // ir.ts
};

export type InputEvent =
  | { tick: number; kind: 'input'; name: string; value: bigint }
  | { tick: number; kind: 'load'; name: string; bytes: Content; label?: string }; // label: see load

export type VideoFrame = { name: string; tick: number; width: number; height: number; pixelShape: PixelShape; rgba: Uint8Array };
export type AudioSamples = { name: string; channels: Int32Array[] }; // signed samples, one array per channel
export type RunOutput = { ticks: number; frames: VideoFrame[]; audio: AudioSamples[] };
export type SessionSnapshot = { tick: number; logLength: number; state: Uint8Array };

export class Session {
  readonly design: Design;
  readonly machine: Executor;
  readonly info: HostInfo;
  readonly log: InputEvent[] = [];
  private ticks = 0;
  private readonly watch: number[];
  private readonly reads: number[]; // the signals that run's visits read (hostReads)
  private readonly parts: Parts;
  private readonly held = new Map<string, Content>(); // see hold

  constructor(design: Design, tier: Tier = interpreter) {
    this.design = design;
    this.machine = tier(design);
    const h = design.host;
    const sig = (s: number): { name: string; width: number } => ({ name: design.signals[s].path, width: design.signals[s].width });
    const store = (x: { name: string; mem: number }) => ({ name: x.name, bytes: design.mems[x.mem].size * Math.ceil(design.mems[x.mem].width / 8) });
    this.info = {
      clock: h.clock,
      inputs: h.inputs.map(sig),
      outputs: h.outputs.map(sig),
      video: h.video.map((v) => ({ name: v.name, width: v.width, height: v.height, pixelShape: 'across' in v.pixelShape ? { ...v.pixelShape } : null })),
      audio: h.audio.map((a) => ({ name: a.name, rate: a.rate, channels: a.channels.map((c) => ({ name: design.signals[c].path, bits: design.signals[c].width })) })),
      media: h.media.map((x) => {
        const most = x.part?.most ?? design.mems[x.mem].size;
        return { name: x.name, bytes: most * Math.ceil(design.mems[x.mem].width / 8), optional: x.optional, removable: x.removable, inParts: x.part !== null };
      }),
      save: h.save.map((x) => ({ ...store(x), changes: x.changes === null ? null : { of: x.changes, ...this.records(x.changes) } })),
      keyboard: h.keyboard.map((k) => ({ name: k.name, input: design.signals[k.input].path, chars: k.chars, held: k.held })),
      places: h.places.map((p) => ({ name: p.name, input: design.signals[p.input].path, usages: p.usages })),
      pads: h.pads.map((p) => ({ name: p.name, input: design.signals[p.input].path, directions: p.directions && { ...p.directions }, buttons: p.buttons.map((b) => ({ ...b })), sticks: p.sticks.map((s) => ({ x: design.signals[s.x].path, y: design.signals[s.y].path })) })),
      pointers: h.pointers.map((p) => {
        const port = (s: number | null) => (s === null ? null : design.signals[s].path);
        return { name: p.name, video: h.video[p.video].name, x: port(p.x), y: port(p.y), motionX: port(p.motionX), motionY: port(p.motionY), buttons: port(p.buttons), wheelX: port(p.wheelX), wheelY: port(p.wheelY) };
      }),
      time: h.time.map((t) => ({ name: t.name, input: design.signals[t.input].path })),
    };
    this.watch = hostWatchOf(design);
    this.reads = hostReads(design);
    this.parts = new Parts(design);
  }

  // The number of ticks run so far.
  get tick(): number {
    return this.ticks;
  }

  setInput(name: string, value: bigint): void {
    this.machine.setInput(name, value);
    this.log.push({ tick: this.ticks, kind: 'input', name, value });
  }

  // Replaces the content of a media or save memory. Each element takes ceil(width / 8) bytes, little-endian;
  // what is past the end of `bytes` becomes 0. The storage's `length` register, when it has one, becomes the number of
  // elements that `bytes` fills, the last one perhaps in part. `label` is the host's own name for the content, which the log keeps with it for the host
  // and nothing else reads. A Medium, for a medium that the machine reads in parts, is kept and read as the machine asks.
  load(name: string, bytes: Content, label?: string): void {
    const storage = this.storage(name);
    const mem = this.design.mems[storage.mem];
    const per = Math.ceil(mem.width / 8);
    const most = storage.part?.most ?? mem.size;
    const elements = Math.ceil(bytes.length / per);
    if (elements > most) {
      throw new Error(`"${name}" holds ${most} elements of ${per} bytes; ${bytes.length} bytes do not fit`);
    }
    const content = bytes instanceof Uint8Array ? bytes.slice() : bytes;
    fillMemory(this.machine, storage.mem, partOf(content, 0, mem.size * per), name);
    if (storage.length !== null) this.machine.setRegValue(storage.length, BigInt(elements));
    this.log.push({ tick: this.ticks, kind: 'load', name, bytes: content, ...(label === undefined ? {} : { label }) });
    this.parts.contents = this.contents();
  }

  // Says what a medium that the machine reads in parts holds in the state that the Session starts from, when that state
  // was made with content in it: neither an event nor a change of the state, which has the medium's `length`.
  hold(name: string, content: Content): void {
    if (!this.storage(name).part) throw new Error(`the machine does not read "${name}" in parts`);
    if (this.ticks > 0 || this.log.length > 0) throw new Error('the Session has left the state that it started from');
    const per = Math.ceil(this.design.mems[this.storage(name).mem].width / 8);
    if (this.size(name) !== Math.ceil(content.length / per) * per) throw new Error(`"${name}" has ${this.size(name)} bytes in this state, not ${content.length}`);
    this.held.set(name, content);
    this.parts.contents = this.contents();
  }

  // The content of each medium that the machine reads in parts, after the first `events` events of the log.
  contents(events = this.log.length): Map<string, Content> {
    const out = new Map(this.held);
    for (const { name } of this.parts.media) {
      for (let i = events - 1; i >= 0; i--) {
        const e = this.log[i];
        if (e.kind !== 'load' || e.name !== name) continue;
        out.set(name, e.bytes);
        break;
      }
    }
    return out;
  }

  // What the memory of a storage holds.
  read(name: string): Uint8Array {
    const slot = this.storage(name).mem;
    const mem = this.design.mems[slot];
    const per = Math.ceil(mem.width / 8);
    const out = new Uint8Array(mem.size * per);
    if (mem.width <= 32) {
      const cells = new Uint32Array(mem.size);
      this.machine.copyMemory(slot, cells);
      for (let i = 0; i < mem.size; i++) for (let j = 0; j < per; j++) out[i * per + j] = (cells[i] >>> (8 * j)) & 0xff;
      return out;
    }
    for (let i = 0; i < mem.size; i++) {
      const v = this.machine.memValue(slot, i);
      for (let j = 0; j < per; j++) out[i * per + j] = Number((v >> BigInt(8 * j)) & 0xffn);
    }
    return out;
  }

  // How many bytes the content of a storage has: as its `length` says, or all that its memory holds when it has none.
  size(name: string): number {
    const { mem, length } = this.storage(name);
    const { size, width } = this.design.mems[mem];
    return (length === null ? size : Number(this.machine.regValue(length))) * Math.ceil(width / 8);
  }

  // What a storage holds: of a media or save memory, as much of it as is content; of a medium that the machine reads in
  // parts and writes on, its content with what the machine wrote. (Of another that it reads in parts, `contents` gives it.)
  content(name: string): Uint8Array {
    if (this.storage(name).part) {
      const save = this.design.host.save.find((x) => x.changes === name);
      if (!save) throw new Error(`the machine reads "${name}" in parts`);
      return withChanges(this.contents().get(name) ?? new Uint8Array(0), this.content(save.name), this.records(name));
    }
    return this.read(name).subarray(0, this.size(name));
  }

  // The last load of a storage in the log, or null when the log has none.
  lastLoad(name: string): Extract<InputEvent, { kind: 'load' }> | null {
    for (let i = this.log.length - 1; i >= 0; i--) {
      const e = this.log[i];
      if (e.kind === 'load' && e.name === name) return e;
    }
    return null;
  }

  // The value of a root `out` port during the most recent tick.
  output(name: string): bigint {
    const i = this.machine.signalSlot(name);
    if (this.design.signals[i].role !== 'output') throw new Error(`"${name}" is not an output of the root`);
    return this.machine.signalValue(i);
  }

  // Runs `ticks` ticks, or, with untilFrame, stops after the first tick that produced a video frame. With `taps`, in
  // each tick in which one of the signals `taps.signals` (paths) is 1, after the tick's frames and samples are taken
  // and before it is clocked, `taps.visit` is called with the tick's number (this session's count) and may read any
  // signal: a way for a check to watch what happens inside a machine, which never changes the machine's run.
  run(ticks: number, options: { untilFrame?: boolean; taps?: { signals: string[]; visit: (tick: number) => void } } = {}): RunOutput {
    const m = this.machine;
    const h = this.design.host;
    const frames: VideoFrame[] = [];
    const samples = h.audio.map((a) => a.channels.map(() => [] as number[]));
    const start = this.ticks;
    // Frame, strobe, and channel signals are at most 32 bits wide. A channel's value is read as two's complement.
    const audio = h.audio.map((a, k) => ({
      strobe: a.strobe,
      channels: a.channels.map((c, j) => ({ slot: c, shift: 32 - this.design.signals[c].width, out: samples[k][j] })),
    }));
    const visit = (n: number): boolean => {
      for (const v of h.video) {
        if (m.signalNumber(v.frame) !== 1) continue;
        const size = v.width * v.height;
        const columns = v.shown && Math.min(size, Math.max(1, m.signalNumber(v.shown.columns)));
        const shown = v.shown && { width: columns!, height: Math.min(Math.floor(size / columns!), Math.max(1, m.signalNumber(v.shown.rows))) };
        const shape = 'across' in v.pixelShape ? v.pixelShape : lowest(Math.max(1, m.signalNumber(v.pixelShape.acrossSignal)), Math.max(1, m.signalNumber(v.pixelShape.downSignal)));
        frames.push(this.frame(v.name, v.mem, v.width, v.height, start + n, shown, shape));
      }
      for (const a of audio) {
        if (m.signalNumber(a.strobe) !== 1) continue;
        for (const c of a.channels) c.out.push((m.signalNumber(c.slot) << c.shift) >> c.shift);
      }
      if (taps) for (const t of taps.slots) if (m.signalNumber(t) === 1) { taps.visit(start + n); break; }
      return options.untilFrame === true && frames.length > 0;
    };
    const taps = options.taps && { slots: options.taps.signals.map((p) => m.signalSlot(p)), visit: options.taps.visit };
    const ran = taps ? this.parts.run(m, ticks, [...new Set([...this.watch, ...taps.slots])], visit) : this.parts.run(m, ticks, this.watch, visit, this.reads);
    this.ticks += ran;
    return {
      ticks: ran,
      frames,
      audio: h.audio.map((a, k) => ({ name: a.name, channels: samples[k].map((s) => Int32Array.from(s)) })),
    };
  }

  snapshot(): SessionSnapshot {
    return { tick: this.ticks, logLength: this.log.length, state: snapshotState(this.machine) };
  }

  // Returns to a snapshot of this session; the log returns to what it was when the snapshot was taken.
  restore(s: SessionSnapshot): void {
    if (s.logLength > this.log.length) throw new Error('the snapshot is not from this session\'s history');
    restoreState(this.machine, s.state);
    this.ticks = s.tick;
    this.log.length = s.logLength;
    this.parts.contents = this.contents();
  }

  // Sets the Session's tick and cuts its log back to its first `logLength` events, for a tool that has itself returned
  // the machine to the state that the Session had when it was at that tick with that many events logged (rewind.ts).
  returnTo(tick: number, logLength: number): void {
    if (tick > this.ticks || logLength > this.log.length) throw new Error('the Session has not been at that tick yet');
    this.ticks = tick;
    this.log.length = logLength;
    this.parts.contents = this.contents();
  }

  hash(): string {
    return stateHash(this.machine);
  }

  // The records of what the machine writes on a medium that it reads in parts.
  private records(medium: string): Records {
    const { size, width } = this.design.mems[this.storage(medium).mem];
    return { elements: size, bytes: Math.ceil(width / 8) };
  }

  private storage(name: string): Storage {
    const s = [...this.design.host.media, ...this.design.host.save].find((x) => x.name === name);
    if (!s) throw new Error(`no host media or save memory named "${name}"`);
    return s;
  }

  private frame(name: string, mem: number, width: number, height: number, tick: number, shown: { width: number; height: number } | null, pixelShape: PixelShape): VideoFrame {
    const size = shown ?? { width, height };
    const pixels = new Uint32Array(size.width * size.height);
    this.machine.copyMemory(mem, pixels);
    // The pixels are copied now, while they are the frame's; their RGBA bytes are made when first read, since a host
    // that runs without showing the picture (a check, say) never reads them.
    let rgba: Uint8Array | null = null;
    const frame = { name, tick, width: size.width, height: size.height, pixelShape } as VideoFrame;
    Object.defineProperty(frame, 'rgba', { enumerable: true, get: () => (rgba ??= toRGBA(pixels)) });
    return frame;
  }
}

// A pixel shape in lowest terms.
function lowest(across: number, down: number): PixelShape {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const g = gcd(across, down);
  return { across: across / g, down: down / g };
}

// 0xRRGGBB pixels as RGBA bytes. (A function of its own, so that the engine keeps its loop optimized between frames.)
export function toRGBA(pixels: Uint32Array): Uint8Array {
  const rgba = new Uint8Array(pixels.length * 4);
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i];
    rgba[i * 4] = (v >> 16) & 0xff;
    rgba[i * 4 + 1] = (v >> 8) & 0xff;
    rgba[i * 4 + 2] = v & 0xff;
    rgba[i * 4 + 3] = 0xff;
  }
  return rgba;
}

// A description as a recording names it: the root that was opened (its component, with the values it gives its
// parameters), and the SHA-256 of its sources: the UTF-8 bytes of the JSON array of [file, text], one per source, in
// the order in which they were elaborated. The same sources, in the same order, with the same root, elaborate to the
// same Design, so a host that has them can run the recording again.
export type Description = { root: string; sources: string };

export function descriptionOf(sources: readonly Source[], root: string): Description {
  return { root, sources: sha256(new TextEncoder().encode(JSON.stringify(sources.map((s) => [s.file, s.text])))) };
}

// A Session's log in the form a host keeps or shares it: each input with its value (in decimal), and each load named by
// the SHA-256 of its bytes, never by the bytes, which may be a person's own copy of a game. `description` is the
// description the Session ran. `start` is the state the Session started from: its tick as the host counts ticks, and
// its state hash; and, for each medium that the machine reads in parts and that had content then (Session.hold), the
// SHA-256 of the content, which is no part of the state. Each event's tick counts from `start`, as the log's do, so that a Session started from that state and
// given the same events reaches the same states. `end` is the state the Session was in when the recording was made, by
// its tick and state hash.
export type Recording = {
  description: Description;
  start: { tick: number; hash: string; media?: Record<string, string> };
  end: { tick: number; hash: string };
  events: ({ tick: number; kind: 'input'; name: string; value: string } | { tick: number; kind: 'load'; name: string; sha256: string })[];
};

export function recordingOf(s: Session, description: Description, start: Recording['start']): Recording {
  const held = [...s.contents(0)].map(([name, c]) => [name, sha256Of(c)]);
  return {
    description,
    start: { ...start, ...(held.length > 0 ? { media: Object.fromEntries(held) } : {}) },
    end: { tick: start.tick + s.tick, hash: s.hash() },
    events: s.log.map((e) => (e.kind === 'input' ? { tick: e.tick, kind: e.kind, name: e.name, value: e.value.toString() } : { tick: e.tick, kind: e.kind, name: e.name, sha256: sha256Of(e.bytes) })),
  };
}

// A recording's events as a log (InputEvent), with the bytes of each load from `file`, which gives the bytes whose
// SHA-256 is the one named, or null when the host has none. Throws when a file is missing, or when the events are not in
// the order of their ticks or run past the recording's end. No file is needed for a load of no bytes.
const NOTHING = sha256(new Uint8Array(0));
export function eventsOf(r: Recording, file: (sha256: string) => Content | null): InputEvent[] {
  const events: InputEvent[] = r.events.map((e) => {
    if (e.kind === 'input') return { tick: e.tick, kind: 'input', name: e.name, value: BigInt(e.value) };
    const bytes = e.sha256 === NOTHING ? new Uint8Array(0) : file(e.sha256);
    if (!bytes) throw new Error(`the recording loads into ${e.name} the file whose SHA-256 is ${e.sha256}, which was not given`);
    return { tick: e.tick, kind: 'load', name: e.name, bytes };
  });
  if (events.some((e, i) => i > 0 && e.tick < events[i - 1].tick) || r.end.tick - r.start.tick < (events.at(-1)?.tick ?? 0)) {
    throw new Error('the recording\'s events are not in the order of their ticks, or run past its end');
  }
  return events;
}

// Runs a Design from its initial state for `ticks` ticks, applying each logged event before the tick it names.
export function replay(design: Design, log: readonly InputEvent[], ticks: number, tier: Tier = interpreter): Session {
  const s = new Session(design, tier);
  for (const e of log) {
    if (e.tick < s.tick) throw new Error('log events are not in tick order');
    if (e.tick > ticks) break;
    s.run(e.tick - s.tick);
    if (e.kind === 'input') s.setInput(e.name, e.value);
    else s.load(e.name, e.bytes, e.label);
  }
  s.run(ticks - s.tick);
  return s;
}
