// Changing the notes that the running game has just played, in the worker (the page's side is tune.ts): the sound of the last
// seconds, the notes in it and what says them (src/notes.ts), the sound as the machine makes it with other notes, and, when
// the person puts them in the game, the bytes of its file that say so (src/origins.ts).

import type { Tier } from '../src/executor.ts';
import { levels, pictureOf, type Heard } from '../src/heard.ts';
import type { Session } from '../src/host.ts';
import { Notes, type Field, type Note } from '../src/notes.ts';
import { Origins, changesFor, type Dot } from '../src/origins.ts';
import { read, ticksIn } from '../src/past.ts';
import { cellOf, changesOf, keyOf, type Bit } from '../src/pixels.ts';
import type { Rewind } from '../src/rewind.ts';
import { bitsOf, bytesFor, Held, pathOf } from './held.ts';
import { LOWEST_NOTE, NOTES_SHOWN, type FromRunner, type NoteWanted, type ToRunner } from './protocol.ts';

export type TunerHost = {
  send: (m: FromRunner) => void;
  // Pauses the machine, and gives the Session and what the Rewind keeps of it.
  moment: () => { session: Session; rewind: Rewind; tier: Tier };
  paused: () => Session | null;
  targetIn: (path: string) => string | null;
  patch: (m: Extract<ToRunner, { t: 'patch' }>) => void;
};

const SHORTEST = 0.5; // seconds: less than this is not looked at for notes
const COLUMNS = 40; // of the picture of the sound, in a second
const BEGINS = 5; // columns of that picture, in which a note has begun
const FALLEN = 50; // of 255: 12 dB
const ORIGINS_MS = 20000; // about how long the worker looks for where a note comes from

export class Tuner {
  private readonly host: TunerHost;
  private readonly held: Held; // the machine whose notes are changed
  private at: ReturnType<TunerHost['moment']> | null = null;
  private notes: Notes | null = null;
  private playing: Generator<number, Heard[]> | null = null; // the last sound asked of the machine: only one plays at a time
  private asked = 0; // how many times other notes were asked for
  private kept: Bit[] = []; // the bits that are changed in the open machine already

  constructor(host: TunerHost) {
    this.host = host;
    this.held = new Held(host.paused, (id) => {
      this.at = this.notes = null;
      host.send({ t: 'listen-over', id });
    });
  }

  // Hears the last seconds again, and then looks for the notes in them.
  async start({ id, seconds }: Extract<ToRunner, { t: 'listen' }>): Promise<void> {
    this.held.id = id;
    this.notes = null;
    this.kept = [];
    try {
      const { session, rewind, tier } = (this.at = this.host.moment());
      this.held.hold(session);
      const second = ticksIn(session.design, 1);
      const notes = new Notes(rewind, tier, session.tick - seconds * second, session.tick);
      const length = (notes.to - notes.from) / second;
      if (session.design.host.audio.length === 0) throw new Error('This machine makes no sound.');
      if (length < SHORTEST) throw new Error('The game has not run long enough since it was opened, or since something in it was changed. Play on for some seconds, and listen then.');
      const sounds = await this.heard(id, notes.play([]), 'sound');
      if (!sounds) return;
      const columns = Math.round(COLUMNS * length);
      const heard = levels(session.design, sounds);
      const picture = pictureOf(heard, columns, LOWEST_NOTE, NOTES_SHOWN);
      if (picture.every((v) => v === 0)) throw new Error('The game made no sound in the last seconds. Play until you hear what you want to change, and listen then.');
      this.notes = notes;
      this.host.send({ t: 'heard', id, seconds: length, sounds: heard, columns, picture });
      let told = '';
      const tell = (done: number): void => {
        const list = notes.notes.map((n) => ({ at: (n.at - notes.from) / second, seconds: Math.min(n.ticks / second, sounding(picture, (n.at - notes.from) / second, n.pitch)), pitch: n.pitch, voice: n.voice, field: fieldName(n.field), whole: Math.abs(n.step) > 0.7 }));
        const now = JSON.stringify(list);
        this.host.send({ t: 'listen-work', id, part: 'notes', done });
        if (now !== told) this.host.send({ t: 'notes', id, notes: list });
        told = now;
      };
      if (await this.held.work(id, notes.find(), tell)) tell(1);
    } catch (e) {
      if (id === this.held.id) this.host.send({ t: 'listen-failed', id, why: (e as Error).message });
    }
  }

  // The sound that comes of some work; null when something else came between.
  private async heard(id: number, steps: Generator<number, Heard[]>, part: 'sound' | 'change', goesOn?: () => boolean): Promise<Heard[] | null> {
    let sounds: Heard[] = [];
    this.playing?.return([]);
    this.playing = steps;
    const all = (function* (): Generator<number> { sounds = yield* steps; })();
    return (await this.held.work(id, all, (done) => this.host.send({ t: 'listen-work', id, part, done }), goesOn)) ? sounds : null;
  }

  // Looks for the notes near a time first.
  near({ id, at }: Extract<ToRunner, { t: 'listen-near' }>): void {
    if (id === this.held.id && this.notes) this.notes.focus = this.notes.from + at * ticksIn(this.at!.session.design, 1);
  }

  private wanted(wanted: readonly NoteWanted[]): { note: Note; value: number; pitch: number }[] {
    return wanted.map(({ note, pitch }) => ({ note: this.notes!.notes[note], ...this.notes!.valueFor(this.notes!.notes[note], pitch) }));
  }

  // Has the machine play a part of those seconds with other notes.
  async tune({ id, wanted, from, to }: Extract<ToRunner, { t: 'tune' }>): Promise<void> {
    if (id !== this.held.id || !this.notes) return;
    if (!this.held.still) return this.held.end(id);
    const asked = ++this.asked;
    this.playing?.return([]);
    const { design } = this.at!.session;
    const second = ticksIn(design, 1);
    const { notes } = this;
    const changes = this.wanted(wanted);
    const at = (seconds: number): number => Math.max(notes.from, Math.min(notes.to, Math.round(notes.from + seconds * second)));
    const sounds = await this.heard(id, notes.play(changes, at(from), at(to)), 'change', () => asked === this.asked);
    if (sounds) this.host.send({ t: 'tuned', id, wanted: wanted.map((w, i) => ({ ...w, pitch: changes[i].pitch })), from: (at(from) - notes.from) / second, sounds: levels(design, sounds) });
  }

  // Puts the notes in the open machine, and in the content that the person loaded as far as it says them.
  async keep({ id, wanted }: Extract<ToRunner, { t: 'tune-keep' }>): Promise<void> {
    if (id !== this.held.id || !this.notes) return;
    if (!this.held.still) return this.held.end(id);
    this.asked++;
    this.playing?.return([]);
    const { rewind, tier, session: { design: d } } = this.at!;
    const changes = this.wanted(wanted);
    const beat = ticksIn(d, 60);
    // Of each note, all the bits that say it, and those of them that are to be the other way.
    const groups = changes.map(({ note: { field, value: was }, value }) => {
      const bits = bitsOf(field.key, field.low, field.bits);
      return { bits, flipped: bits.filter((_, i) => ((was ^ value) >> i) & 1) };
    });
    const dots: Dot[] = [];
    for (const [i, { bits }] of groups.entries()) {
      if (dots.some((x) => x.source === bits[0] || x.copies.includes(bits[0]))) continue;
      let found: Dot[] = [];
      const steps = new Origins(rewind, tier).of(bits, changes[i].note.at + beat, ORIGINS_MS);
      const all = (function* (): Generator<void> { found = yield* steps; })();
      if (!(await this.held.work(id, all, () => this.host.send({ t: 'listen-work', id, part: 'origins', done: i / groups.length })))) return;
      dots.push(...found);
    }
    const flipped = new Set(groups.flatMap((g) => g.flipped));
    const { content, passing } = changesFor(dots.map((x) => ({ ...x, content: x.content && this.host.targetIn(pathOf(d, x.source)) !== null })), groups.map((g) => g.bits), flipped);
    const next = new Set([...content, ...flipped]);
    const before = new Set(this.kept);
    const changed = [...new Set([...next, ...before])].filter((b) => next.has(b) !== before.has(b));
    const m = this.host.paused()!.machine;
    const was = new Map(changesOf(before));
    // What the machine has since written anew says another note.
    const as = new Map(changes.map(({ note: { field, value } }) => [field.key, { field, value }]));
    const bytes = bytesFor(d, m, changed, this.host.targetIn, (key, now) => {
      const x = as.get(key);
      return x !== undefined && Number(((now ^ (was.get(key) ?? 0n)) >> BigInt(x.field.low)) & ((1n << BigInt(x.field.bits)) - 1n)) === x.value;
    });
    const lost = new Set(passing);
    const passed = groups.filter((g) => g.flipped.some((b) => lost.has(b))).length;
    if (bytes.length > 0) this.host.patch({ t: 'patch', bytes, text: { notes: groups.length - passed } });
    this.kept = [...next];
    this.held.hold(this.host.paused());
    this.host.send({ t: 'tune-kept', id, notes: groups.length, passing: passed });
  }
}

// For how many seconds a pitch that begins at a time goes on in the picture of a sound: until it has fallen by FALLEN.
function sounding(picture: Uint8Array, at: number, pitch: number): number {
  const row = Math.max(0, Math.min(NOTES_SHOWN - 1, Math.round(pitch) - LOWEST_NOTE));
  const level = (c: number): number => picture[c * NOTES_SHOWN + row] ?? 0;
  const first = Math.round(at * COLUMNS);
  let most = 0;
  let c = first;
  for (; c < picture.length / NOTES_SHOWN; c++) {
    if (c < first + BEGINS) most = Math.max(most, level(c));
    else if (level(c) < most - FALLEN) break;
  }
  return (c - first) / COLUMNS;
}

const fieldName = (f: Field): string => `${f.key} ${f.low}`;
