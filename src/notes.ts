// The notes that a running game plays: which parts of what the machine keeps, such as bytes of the game's file, each say the
// pitch of one note that was heard, and what pitch another value gives. With that, a person can change a tune by its notes,
// and what they change is what the game itself then keeps and plays.
//
// Nothing here knows how a machine makes sound or how a game keeps its music. It looks at what the machine reads: what says
// a note of a tune is read when that note begins and hardly ever before, unlike the program that plays the tune. Another
// machine lives through that moment again (past.ts) with some bits of it the other way, and the two sounds are compared
// (heard.ts). Bits say a pitch when the pitch goes up or down with the number that they hold: when a bit changes it by twice
// as much as the bit below it does.

import type { Design } from './ir.ts';
import type { Tier } from './executor.ts';
import type { Rewind } from './rewind.ts';
import { writtenMemories } from './rewind.ts';
import { changeOf, Ear, loudness, Repeats, spectrumOf, type Heard, type Spectrum } from './heard.ts';
import { captureBefore, Past, put, read, ticksIn, type Mark } from './past.ts';
import { cellOf, deciding, SLOTS, type Trial } from './pixels.ts';
import { wasmSeen, type WasmMachine } from './wasm.ts';

// A field of an element of a memory: `bits` bits of it from bit `low` on.
export type Field = { key: number; low: number; bits: number };

// A note heard: from tick `at` on for `ticks` ticks, of a pitch in semitones (69: A of 440 Hz), said by `field`, which holds
// `value`. One more in the field is `step` semitones more. `voice`: notes with the same number follow each other in one
// voice.
export type Note = { at: number; ticks: number; pitch: number; field: Field; value: number; step: number; voice: number };

const BEAT = 60; // the parts of a second in which time is looked at: most games go on with their music once in each
const LEAD = 6; // for how many seconds before it is read what says a note is looked at, to tell it from what is read often
const MOST = 3; // how often it may have been read in that time
const APART = 3; // in how many beats without a reading of it another one begins
const SOON = 3; // within how many beats of being read a note is heard
const LONG = 9; // for how many beats a note is listened to
const SETTLED = 0.2; // the part of that after which it has begun
const PITCHED = 0.4; // how much of a sound repeats when it has a pitch
const QUIET = 1e-4; // a change of this part of all that is heard is not listened to
const LIKE = 0.8; // how nearly as well as it can a sound repeats after one wave of its pitch
const APART_BY = 0.15; // and how much worse after one wave of another
const AGREE = 3; // how many bits must say one note together
const LOWER = 3.1; // a sound repeats after some waves as well as after one: its pitch is sought no lower than so many times
const LEAST_STEP = 0.03; // semitones: a smaller step is not told from none
const FINE = 0.7; // semitones: a greater step is one of a whole number of them, or says no pitch
const SMALLEST = 1.3; // semitones: the lowest bit of what says a pitch changes it by less
const TWICE = 0.25; // how far from 2 the ratio of two bits' changes may be
const BYTE = 8;
const TRIED = 6; // how many bits of a byte are tried
const NEAR = 48; // elements this near one that says a note are looked at first
const FAR = 2 ** 40; // more than there are elements to look at
const SMALL = 256; // a memory of at most so many elements is looked at to tell voices apart
const SAME_VOICE = 0.4;

// What some bits say of a pitch, given what each brings into the sound when it is the other way (null: nothing), and what goes
// from it then: the lowest bit of the number that says the pitch, how many semitones one more in that number is, and the
// frequency that the number now gives.
type Said = { low: number; step: number; hz: number };
function saidBy(come: readonly (Repeats | null)[], gone: Repeats, held: number): Said | null {
  const last = come.length - 1;
  const up = (bit: number): number => ((held >> bit) & 1 ? -1 : 1);
  // The number of a note: each bit raises the pitch by twice as many semitones as the bit below it. A bit may do something
  // else besides, such as end the tune; most must agree.
  let best: (Said & { agree: number }) | null = null;
  const peaks = gone.peaks(LIKE * gone.clear);
  for (const hz of peaks) for (const step of hz * LOWER < peaks[0] ? [] : [1, -1]) for (let low = 0; low <= last - AGREE + 1; low++) {
    let agree = 0;
    for (let bit = low; bit <= last; bit++) {
      const x = come[bit];
      if (x === null || x.clear < PITCHED) continue;
      const to = x.at(hz * 2 ** ((step * up(bit) * 2 ** (bit - low)) / 12)) / x.clear;
      if (to >= LIKE && x.at(hz) / x.clear <= to - APART_BY) agree++;
    }
    if (agree >= AGREE && agree > (best?.agree ?? 0)) best = { low, step, hz, agree };
  }
  if (best) return { ...best, hz: best.hz * wavesIn(best, come, up) };
  // The time or the frequency of one wave: a little for each bit.
  if (last < 1) return null;
  const [a, b] = come.slice(-2).map((x, i) => (x && x.clear >= PITCHED && x.pitch > 0 && gone.pitch > 0 ? 12 * Math.log2(x.pitch / gone.pitch) * up(last - 1 + i) : NaN));
  return Math.abs(a) >= LEAST_STEP && Math.abs(a) < FINE && Math.abs(b / a - 2) <= TWICE ? { low: last - 1, step: b / 2, hz: gone.pitch } : null;
}

// How many times as high as the frequency at which the bits agree what they bring sounds, by most of them.
function wavesIn({ low, step, hz }: Said, come: readonly (Repeats | null)[], up: (bit: number) => number): number {
  const many: number[] = [];
  for (let bit = low; bit < come.length; bit++) {
    const ratio = (come[bit]?.pitch ?? 0) / (hz * 2 ** ((step * up(bit) * 2 ** (bit - low)) / 12));
    if (ratio > 0.9 && Math.abs(ratio / Math.round(ratio) - 1) < 0.03) many.push(Math.round(ratio));
  }
  return many.sort((a, b) => a - b)[(many.length - 1) >> 1] ?? 1;
}

// How far a note's steps are from semitones.
const offSemitone = (n: Note): number => Math.abs(Math.log2(Math.abs(n.step)));

const semitones = (hz: number): number => 69 + 12 * Math.log2(hz / 440);
const hertz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

// The number that a field holds, and an element with another in it.
export const fieldValue = (element: bigint, f: Field): number => Number((element >> BigInt(f.low)) & ((1n << BigInt(f.bits)) - 1n));
export const withField = (element: bigint, f: Field, value: number): bigint => element ^ (BigInt(fieldValue(element, f) ^ value) << BigInt(f.low));

export class Notes {
  readonly from: number;
  readonly to: number;
  readonly notes: Note[] = [];
  focus: number | null = null; // the tick around which notes are looked for first
  runs = 0;
  private readonly design: Design;
  private readonly rewind: Rewind;
  private readonly past: Past;
  private readonly beat: number;
  private readonly ear: Ear;
  private readonly written: Set<number>;
  private readonly others = new Set<number>(); // the elements known to say no note
  private readonly found: number[] = []; // those known to say one
  private readonly voices: Set<number>[] = []; // what each voice's notes change in the machine
  private readonly small: number[];

  // Of the stretch from tick `from` to tick `to` of what a Rewind keeps.
  constructor(rewind: Rewind, tier: Tier, from: number, to: number) {
    this.rewind = rewind;
    this.design = rewind.session.design;
    this.beat = ticksIn(this.design, BEAT);
    this.from = Math.max(from, rewind.earliest);
    this.to = to;
    this.past = new Past(rewind, captureBefore(rewind, this.from), tier);
    this.ear = new Ear(this.design);
    this.written = writtenMemories(this.design);
    this.small = this.design.mems.flatMap((m, i) => (m.size <= SMALL && m.width <= 32 && this.written.has(i) ? [i] : []));
  }

  // Finds the notes; gives the part of the work that is done after each piece of it.
  *find(): Generator<number> {
    const count = Math.max(1, Math.ceil((this.to - this.from) / this.beat));
    const reads = yield* this.reads(count);
    const parts = reads.flatMap((of, often) => of.flatMap((keys, b) => (keys.length > 0 ? [{ b, keys, often }] : [])));
    const all = parts.reduce((n, x) => n + x.keys.length, 0);
    let left = all;
    const work = (piece: number): number => 0.1 + 0.9 * (1 - (left - piece) / all);
    while (left > 0) {
      const next = this.next(parts);
      if (!next) break;
      const { b, keys } = next;
      yield* this.look(b, keys, (part) => work(part * keys.length));
      left = parts.reduce((n, x) => n + x.keys.length, 0);
      yield work(0);
    }
  }

  // Takes what is to be looked at next out of the parts: elements of one beat, near the focus if there is one. First those near an element that is known to
  // say a note, since a tune's notes are kept together. Then those of the beat that has the fewest which were read the
  // least before (much that is new in one beat is a new part of the program or of the picture), and last what the machine
  // itself has written, which came from elsewhere.
  private next(parts: { b: number; keys: number[]; often: number }[]): { b: number; keys: number[] } | null {
    for (const x of parts) x.keys = x.keys.filter((k) => !this.others.has(k));
    const near = (k: number): boolean => this.found.some((f) => Math.abs(f - k) <= NEAR);
    const own = (k: number): boolean => this.written.has(cellOf(k).slot);
    let best: { x: (typeof parts)[number]; keys: number[]; cost: number } | null = null;
    for (const x of parts) {
      for (const [k, of] of [near, (k: number) => !own(k), () => true].entries()) {
        const keys = x.keys.filter(of);
        if (keys.length === 0) continue;
        const away = this.focus === null ? 0 : Math.floor(Math.abs(x.b - (this.focus - this.from) / this.beat + SOON / 2) / SOON);
        const cost = keys.length * (1 + x.often) + (3 * away + k) * FAR;
        if (!best || cost < best.cost) best = { x, keys, cost };
        break;
      }
    }
    if (!best) return null;
    const { x, keys } = best;
    const taken = new Set(keys);
    x.keys = x.keys.filter((k) => !taken.has(k));
    return { b: x.b, keys: keys.sort((a, b) => a - b) };
  }

  // The elements of memories that the machine reads in each beat of the stretch and hardly before, by how often before.
  private *reads(count: number): Generator<number, number[][][]> {
    const { beat, rewind, from } = this;
    const lead = Math.min(LEAD * BEAT, Math.floor((from - rewind.earliest) / beat));
    const seen = new Map<number, { last: number; times: number[] }>();
    let now = 0;
    const first = from - lead * beat;
    const past = new Past(rewind, captureBefore(rewind, first), wasmSeen((slot, index) => {
      const key = slot * SLOTS + index;
      const known = seen.get(key);
      if (!known) seen.set(key, { last: now, times: [now] });
      else {
        if (now - known.last > APART && known.times.length <= MOST + 1) known.times.push(now);
        known.last = now;
      }
    }));
    past.runTo(first);
    seen.clear();
    for (; now < lead + count; now++) {
      (past.machine as WasmMachine).again();
      past.runTo(first + (now + 1) * beat);
      if (now % 6 === 0) yield (0.1 * now) / (lead + count);
    }
    const out = Array.from({ length: MOST + 1 }, () => Array.from({ length: count }, (): number[] => []));
    for (const [key, { times }] of seen) times.forEach((t, i) => { if (i <= MOST && t >= lead) out[i][t - lead].push(key); });
    return out;
  }

  // Goes to the start of a beat, and marks it.
  private begin(b: number): Mark {
    const at = this.from + b * this.beat;
    const { past, rewind } = this;
    if (past.tick > at || captureBefore(rewind, at) > captureBefore(rewind, past.tick)) past.moveTo(captureBefore(rewind, at));
    past.runTo(at);
    return past.mark();
  }

  // The sound from a mark on for some beats, with elements changed that the machine reads in the first of them; or, given
  // the sound without that, whether it is another.
  private hear(mark: Mark, changes: readonly (readonly [key: number, by: bigint])[], beats: number, other?: readonly Heard[]): { unlike: boolean; heard: () => Heard[] } {
    const { past, ear, beat } = this;
    this.runs++;
    past.back(mark);
    const changed = changes.map(([key, by]) => {
      const cell = cellOf(key);
      const was = read(past.machine, cell);
      put(past.machine, cell, was ^ by);
      return { cell, was, now: was ^ by };
    });
    ear.begin();
    let unlike = ear.listen(past, mark.tick + beat, other);
    for (const { cell, was, now } of changed) if (read(past.machine, cell) === now) put(past.machine, cell, was);
    if (!unlike) unlike = ear.listen(past, mark.tick + beats * beat, other);
    return { unlike, heard: () => ear.heard() };
  }

  // Looks for what says a note among elements that are read in beat b.
  private *look(b: number, keys: readonly number[], part: (done: number) => number): Generator<number> {
    const mark = this.begin(b);
    let plain = this.hear(mark, [], SOON).heard();
    const trial: Trial = (changes) => (this.hear(mark, changes, SOON, plain).unlike ? [0] : []);
    const found = deciding(this.design, trial, keys);
    if (found.length === 0) return;
    plain = this.hear(mark, [], LONG).heard();
    const base = this.traces();
    base.now = this.held();
    let done = 0;
    const heard: { note: Note; changes: Set<number> }[] = [];
    for (const { key } of found) {
      const { slot } = cellOf(key);
      const { width } = this.design.mems[slot];
      let says = false;
      for (let low = 0; low < width; low += BYTE) {
        const note = this.says(mark, plain, { key, low, bits: Math.min(BYTE, width - low) });
        if (!note) continue;
        says = true;
        heard.push({ note, changes: base.other() });
      }
      if (!says) this.others.add(key);
      yield part(++done / found.length);
    }
    for (const x of this.best(heard)) this.add(x.note, x.changes);
  }

  // Whether a byte says the pitch of a note that begins at a mark, and which bits of it do.
  private says(mark: Mark, plain: readonly Heard[], byte: Field): Note | null {
    const held = fieldValue(read(this.at(mark), cellOf(byte.key)), byte);
    const before = plain.map((x) => spectrumOf(x, SETTLED));
    const all = before.map(loudness);
    const gone = before.map((s): Spectrum => ({ ...s, power: new Float64Array(s.power.length) }));
    const come: (Repeats | null)[][] = [];
    let first = true; // no bit has yet changed the pitch
    for (let bit = 0; bit < Math.min(TRIED, byte.bits); bit++) {
      const after = this.hear(mark, [[byte.key, 1n << BigInt(byte.low + bit)]], LONG).heard();
      if (after.some((x, k) => x.channels[0].length !== plain[k].channels[0].length)) return null;
      come.push(after.map((x, k) => {
        const change = changeOf(before[k], spectrumOf(x, SETTLED));
        change.gone.power.forEach((v, i) => { if (v > gone[k].power[i]) gone[k].power[i] = v; });
        return loudness(change.come) > QUIET * all[k] ? new Repeats(change.come) : null;
      }));
      let may = false; // this bit may be one of a number that says a pitch, or of something that is beside it
      let brings = false;
      for (let k = 0; k < before.length; k++) {
        const now = come[bit][k];
        if (now === null) continue;
        brings = true;
        const own = new Repeats(gone[k]);
        if (own.clear < PITCHED || now.clear < PITCHED) continue;
        const said = saidBy(come.map((x) => x[k]), own, held);
        if (said) return {
          at: mark.tick, ticks: this.to - mark.tick, pitch: semitones(said.hz),
          field: { key: byte.key, low: byte.low + said.low, bits: byte.bits - said.low }, value: held >> said.low, step: said.step, voice: -1,
        };
        if (!first) may = true;
        else if (Math.abs(12 * Math.log2(now.pitch / own.pitch)) < LEAST_STEP) may = true; // the same pitch for another time
        else if (own.peaks(LIKE * own.clear).some((hz) => Math.abs(12 * Math.log2(now.pitch / hz)) < SMALLEST || [1, -1].some((by) => now.at(hz * 2 ** (by / 12)) >= LIKE * now.clear))) {
          may = true;
          first = false;
        }
      }
      // The lowest bit that changes the pitch changes it by little.
      if (first && (bit >= TRIED - AGREE || (brings && !may))) return null;
    }
    return null;
  }

  // ----- changing notes -----

  // What a note's field holds for the pitch nearest to `pitch` that it can say, and that pitch.
  valueFor(note: Note, pitch: number): { value: number; pitch: number } {
    const { step, value, field } = note;
    const most = 2 ** field.bits - 1;
    const within = (v: number): number => Math.max(0, Math.min(most, Math.round(v)));
    if (Math.abs(step) >= FINE) {
      const v = within(value + (pitch - note.pitch) / step);
      return { value: v, pitch: note.pitch + (v - value) * step };
    }
    // The number is the time of a wave, or its frequency, and more or less than that by a fixed number: `whole` is what it
    // would be without.
    const whole = 12 / Math.LN2 / step;
    const ways = [
      { of: (to: number) => value + whole * (1 - 2 ** (-to / 12)), says: (v: number) => -12 * Math.log2(1 - (v - value) / whole) },
      { of: (to: number) => value + whole * (2 ** (to / 12) - 1), says: (v: number) => 12 * Math.log2(1 + (v - value) / whole) },
    ].map(({ of, says }) => {
      const v = within(of(pitch - note.pitch));
      return { value: v, pitch: note.pitch + says(v) };
    });
    if (ways[0].value === ways[1].value) return ways[0];
    // Which of the two it is, the machine tells.
    const mark = this.begin(Math.round((note.at - this.from) / this.beat));
    const plain = this.hear(mark, [], LONG).heard().map((x) => spectrumOf(x, SETTLED));
    const near = ways.map(({ value: v, pitch: to }) => {
      const after = this.hear(mark, [[field.key, BigInt(value ^ v) << BigInt(field.low)]], LONG).heard();
      return Math.max(...after.map((x, k) => {
        const come = new Repeats(changeOf(plain[k], spectrumOf(x, SETTLED)).come);
        return come.clear > 0 ? come.at(hertz(to)) / come.clear : 0;
      }));
    });
    return ways[near[1] > near[0] ? 1 : 0];
  }

  // Has the machine play the stretch, with other numbers in some notes' fields; gives the part that is done after each piece.
  *play(changes: readonly { note: Note; value: number }[]): Generator<number, Heard[]> {
    const { past, ear, beat, from, to } = this;
    past.moveTo(captureBefore(this.rewind, from));
    past.runTo(from);
    // What the machine writes itself is changed when the note begins, as it is not there before.
    const open = changes.map((c) => ({ ...c, at: this.written.has(cellOf(c.note.field.key).slot) ? c.note.at : from })).sort((a, b) => a.at - b.at);
    const held = changes.map(({ note }) => cellOf(note.field.key)).filter((c) => !this.written.has(c.slot)).map((cell) => ({ cell, was: read(past.machine, cell) }));
    ear.begin();
    for (let t = from; t < to; t = Math.min(to, t + beat)) {
      while (open.length > 0 && open[0].at <= t) {
        const { note: { field }, value } = open.shift()!;
        const cell = cellOf(field.key);
        put(past.machine, cell, withField(read(past.machine, cell), field, value));
      }
      ear.listen(past, Math.min(to, t + beat));
      yield (t - from) / (to - from);
    }
    // Content that was changed is as it was again.
    for (const { cell, was } of held) put(past.machine, cell, was);
    return ear.heard();
  }

  private at(mark: Mark): Past['machine'] {
    this.past.back(mark);
    return this.past.machine;
  }

  // ----- voices -----

  // What the registers and small memories of the machine hold.
  private held(): Uint32Array[] {
    const m = this.past.machine;
    return [
      Uint32Array.from(this.design.regs, (_, i) => Number(m.regValue(i) & 0xffffffffn)),
      ...this.small.map((slot) => {
        const cells = new Uint32Array(this.design.mems[slot].size);
        m.copyMemory(slot, cells);
        return cells;
      }),
    ];
  }

  private traces(): { now: Uint32Array[]; other: () => Set<number> } {
    const out = {
      now: [] as Uint32Array[],
      // The places in which the machine, as it is after the last trial, holds something else than without a change.
      other: (): Set<number> => {
        const places = new Set<number>();
        this.held().forEach((cells, k) => cells.forEach((v, i) => { if (v !== out.now[k][i]) places.add(k * SLOTS + i); }));
        return places;
      },
    };
    return out;
  }

  // Of what says one note, such as the number of the note and what a table holds for that number, the one whose steps are
  // nearest to semitones.
  private best(heard: readonly { note: Note; changes: Set<number> }[]): { note: Note; changes: Set<number> }[] {
    const out: { note: Note; changes: Set<number> }[] = [];
    for (const x of [...heard].sort((a, b) => offSemitone(a.note) - offSemitone(b.note))) {
      if (!out.some((y) => Math.abs(y.note.pitch - x.note.pitch) < 0.5 && alikeness(x.changes, y.changes) > SAME_VOICE)) out.push(x);
    }
    return out;
  }

  private add(note: Note, changes: Set<number>): void {
    let best = -1;
    let most = SAME_VOICE;
    this.voices.forEach((v, i) => {
      const n = alikeness(v, changes);
      if (n > most) { most = n; best = i; }
    });
    if (best < 0) best = this.voices.push(changes) - 1;
    note.voice = best;
    this.found.push(note.field.key);
    // What says one note may be found twice: the note's number, and what a table that many notes share holds for it.
    const same = this.notes.findIndex((n) => n.voice === best && n.at === note.at && Math.abs(n.pitch - note.pitch) < 0.5);
    if (same < 0) this.notes.push(note);
    else if (offSemitone(note) < offSemitone(this.notes[same])) this.notes[same] = note;
    // A note lasts until the next of its voice.
    const own = this.notes.filter((n) => n.voice === best).sort((a, b) => a.at - b.at);
    own.forEach((n, i) => { n.ticks = (own[i + 1]?.at ?? this.to) - n.at; });
  }
}

const alikeness = (a: ReadonlySet<number>, b: ReadonlySet<number>): number => {
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  return both === 0 ? 0 : both / (a.size + b.size - both);
};
