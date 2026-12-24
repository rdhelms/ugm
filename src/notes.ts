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
import { closuresSeen } from './closure.ts';
import type { Tier } from './executor.ts';
import type { Rewind } from './rewind.ts';
import { writtenMemories } from './rewind.ts';
import { changeOf, Ear, loudness, Repeats, spectrumOf, type Heard, type Spectrum } from './heard.ts';
import { captureBefore, Past, put, read, ticksIn, type Mark } from './past.ts';
import { cellOf, deciding, SLOTS, type Trial } from './pixels.ts';
import { PASSING } from './trace.ts';
import { WasmMachine, wasmSeen, wasmSupport } from './wasm.ts';

// A field of an element of a memory: `bits` bits of it from bit `low` on.
export type Field = { key: number; low: number; bits: number };

// A note heard: from tick `at` on for `ticks` ticks, of a pitch in semitones (69: A of 440 Hz), said by `field`, which holds
// `value`. One more in the field is `step` semitones more. `voice`: notes with the same number follow each other in one
// voice.
export type Note = { at: number; ticks: number; pitch: number; field: Field; value: number; step: number; voice: number };

const BEAT = 60; // the parts of a second in which time is looked at: most games go on with their music once in each
const LEAD = 6; // for how many seconds before it is read what says a note is looked at, to tell it from what is read often
const MOST = 12; // how often it may have been read in that time
const APART = 3; // in how many beats without a reading of it another one begins
const SOON = 3; // within how many beats of being read a note is heard
const LONG = 9; // for how many beats a note is listened to
const SETTLED = 0.2; // the part of that after which it has begun
const PITCHED = 0.4; // how much of a sound repeats when it has a pitch
const QUIET = 1e-4; // a change of this part of all that is heard is not listened to
const WEAK = 0.02; // where what comes is less than this part of what goes, or the other way, something is only louder or softer
const LIKE = 0.8; // how nearly as well as it can a sound repeats after one wave of its pitch
const APART_BY = 0.15; // and how much worse after one wave of another
const AGREE = 3; // how many bits must say one note together
const LOWER = 3.1; // a sound repeats after some waves as well as after one: its pitch is sought no lower than so many times
const WAVES = 6; // how many times as high as told a sound is looked for
const LEAST_STEP = 0.03; // semitones: a smaller step is not told from none
const FINE = 0.7; // semitones: a greater step is one of a whole number of them, or says no pitch
const SMALLEST = 1.3; // semitones: the lowest bit of what says a pitch changes it by less
const TWICE = 0.25; // how far from 2 the ratio of two bits' changes may be
const BYTE = 8;
const TRIED = 6; // how many bits of a byte are tried
const NEAR = 48; // elements this near one that says a note are looked at first
const FAR = 2 ** 30; // more than there are elements to look at in one beat
const LAST = 2 ** 20; // more than there are beats
const ROW = 24; // so many elements side by side, read in one beat, are a long row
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
  const peaks = gone.peaks(LIKE * gone.clear);
  const found: (Said & { agree: number })[] = [];
  for (const hz of peaks) for (const step of hz * LOWER < peaks[0] ? [] : [1, -1]) for (let low = 0; low <= last - AGREE + 1; low++) {
    let agree = 0;
    for (let bit = low; bit <= last; bit++) {
      const x = come[bit];
      if (x === null || x.clear < PITCHED) continue;
      const to = x.at(hz * 2 ** ((step * up(bit) * 2 ** (bit - low)) / 12)) / x.clear;
      if (to >= LIKE && x.at(hz) / x.clear <= to - APART_BY) agree++;
    }
    if (agree >= AGREE) found.push({ low, step, hz, agree });
  }
  if (found.length > 0) {
    // A sound that repeats after one wave does so after two: of what says nearly as much, it is the highest frequency.
    const most = Math.max(...found.map((x) => x.agree));
    const best = found.find((x) => x.agree >= most - 1)!;
    // Where what goes sounds higher than that and what comes does not, it is another note, which goes on where nothing is
    // said: this is the number of no note.
    const waves = wavesIn(best, come, up);
    for (let n = waves + 1; n <= WAVES; n++) if (gone.at(n * best.hz) >= LIKE * gone.clear) return null;
    return { ...best, hz: best.hz * waves };
  }
  // The time or the frequency of one wave: a little for each bit.
  if (last < 1) return null;
  const [a, b] = come.slice(-2).map((x, i) => (x && x.clear >= PITCHED && gone.pitch > 0 ? stepTo(x, gone.pitch) * up(last - 1 + i) : NaN));
  if (!(Math.abs(a) >= LEAST_STEP && Math.abs(a) < FINE && Math.abs(b / a - 2) <= TWICE)) return null;
  // The bits below are of that number too, unless they do more than it says of them.
  let low = last - 1;
  while (low > 0 && Math.abs(come[low - 1] ? stepTo(come[low - 1]!, gone.pitch) : 0) < Math.abs(b) / 2) low--;
  return { low, step: b / 2 ** (last - low), hz: gone.pitch };
}

// The semitones from a frequency to the nearest one at which a sound repeats nearly as well as it can.
const stepTo = (x: Repeats, hz: number): number => x.peaks(LIKE * x.clear).map((to) => 12 * Math.log2(to / hz)).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a), Infinity);

// How many times as high as the frequency at which the bits agree what they bring sounds, by half of them at least.
function wavesIn({ low, step, hz }: Said, come: readonly (Repeats | null)[], up: (bit: number) => number): number {
  const bits = come.flatMap((x, bit) => (x && bit >= low && x.clear >= PITCHED ? [{ x, hz: hz * 2 ** ((step * up(bit) * 2 ** (bit - low)) / 12) }] : []));
  for (let n = WAVES; n > 1; n--) if (2 * bits.filter(({ x, hz: to }) => x.at(n * to) >= LIKE * x.clear).length >= bits.length) return n;
  return 1;
}

// How far a note's steps are from semitones.
const offSemitone = (n: Note): number => Math.abs(Math.log2(Math.abs(n.step)));

const semitones = (hz: number): number => 69 + 12 * Math.log2(hz / 440);
const hertz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

// The number that a field holds, and an element with another in it.
export const fieldValue = (element: bigint, f: Field): number => Number((element >> BigInt(f.low)) & ((1n << BigInt(f.bits)) - 1n));
export const withField = (element: bigint, f: Field, value: number): bigint => element ^ (BigInt(fieldValue(element, f) ^ value) << BigInt(f.low));

// Elements that the machine reads in one beat, in order, after so many times before.
type Piece = { b: number; often: number; order: 'near' | 'usual' | 'last'; keys: number[] };

export class Notes {
  readonly from: number;
  readonly to: number;
  readonly notes: Note[] = [];
  focus: number | null = null; // the tick around which notes are looked for first
  runs = 0;
  private readonly design: Design;
  private readonly rewind: Rewind;
  private past: Past;
  private readonly tier: Tier;
  private aside: Past | null = null; // another machine, for what is asked while notes are looked for
  private readonly beat: number;
  private readonly ear: Ear;
  private readonly written: Set<number>;
  private readonly others = new Set<number>(); // the elements known to say no note
  private pieces: Piece[] = []; // what is still to be looked at
  private readonly voices: Set<number>[] = []; // what each voice's notes change in the machine
  private readonly small: number[];

  // Of the stretch from tick `from` to tick `to` of what a Rewind keeps.
  constructor(rewind: Rewind, tier: Tier, from: number, to: number) {
    this.rewind = rewind;
    this.design = rewind.session.design;
    this.beat = ticksIn(this.design, BEAT);
    this.from = Math.max(from, rewind.earliest);
    this.to = to;
    this.tier = tier;
    this.past = new Past(rewind, captureBefore(rewind, this.from), tier);
    this.ear = new Ear(this.design);
    this.written = writtenMemories(this.design);
    this.small = this.design.mems.flatMap((m, i) => (m.size <= SMALL && m.width <= 32 && this.written.has(i) ? [i] : []));
  }

  // Finds the notes; gives the part of the work that is done after each piece of it.
  *find(): Generator<number> {
    const count = Math.max(1, Math.ceil((this.to - this.from) / this.beat));
    const reads = yield* this.reads(count);
    let left = 0;
    reads.forEach((of, often) => of.forEach((keys, b) => {
      const rows = inRows(keys);
      const last = (k: number): boolean => this.written.has(cellOf(k).slot) || rows.has(k);
      this.piece(b, often, 'usual', keys.filter((k) => !last(k)));
      this.piece(b, often, 'last', keys.filter(last));
      left += keys.length;
    }));
    const all = left;
    for (let next = this.next(); next; next = this.next()) {
      const { b, keys } = next;
      const open = keys.filter((k) => !this.others.has(k));
      const done = (part: number): number => 0.1 + 0.9 * (1 - (left - part * keys.length) / all);
      if (open.length > 0) yield* this.look(b, open, done);
      yield done(1);
      left -= keys.length;
    }
  }

  private piece(b: number, often: number, order: Piece['order'], keys: number[]): void {
    if (keys.length > 0) this.pieces.push({ b, often, order, keys });
  }

  // Takes what is to be looked at next out of the pieces, near the focus if there is one. First what lies near an element
  // that is known to say a note, since a tune's notes are kept together. Then the elements of the beat that has the fewest
  // which were read the least before: much that is new in one beat is a new part of the program or of the picture. Last
  // what the machine itself has written, which came from elsewhere, and long rows of elements, such as recorded sounds and
  // pictures.
  private next(): Piece | null {
    const cost = ({ b, keys, often, order }: Piece): number => {
      const away = this.focus === null ? 0 : Math.floor(Math.abs(b - (this.focus - this.from) / this.beat + SOON / 2) / SOON);
      return keys.length * (1 + often) + (order === 'near' ? 2 * away : order === 'usual' ? 2 * away + 1 : LAST + away) * FAR;
    };
    let best = -1;
    let least = Infinity;
    this.pieces.forEach((x, i) => {
      const n = cost(x);
      if (n < least) [best, least] = [i, n];
    });
    return best < 0 ? null : this.pieces.splice(best, 1)[0];
  }

  // An element says a note: those near it are looked at before others.
  private found(key: number): void {
    for (const x of this.pieces.filter((y) => y.order !== 'near')) {
      const near = x.keys.filter((k) => Math.abs(k - key) <= NEAR);
      if (near.length === 0) continue;
      x.keys = x.keys.filter((k) => Math.abs(k - key) > NEAR);
      this.piece(x.b, x.often, 'near', near);
    }
    this.pieces = this.pieces.filter((x) => x.keys.length > 0);
  }

  // The elements of memories that the machine reads in each beat of the stretch and hardly before, by how often before.
  private *reads(count: number): Generator<number, number[][][]> {
    const { beat, rewind, from } = this;
    const lead = Math.min(LEAD * BEAT, Math.floor((from - rewind.earliest) / beat));
    const seen = new Map<number, { last: number; times: number[] }>();
    let now = 0;
    const first = from - lead * beat;
    const seeing = wasmSupport(this.design) === null ? wasmSeen : closuresSeen;
    const past = new Past(rewind, captureBefore(rewind, first), seeing((slot, index) => {
      if (this.design.mems[slot].size <= PASSING || index >= this.design.mems[slot].size) return;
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
      if (past.machine instanceof WasmMachine) past.machine.again();
      past.runTo(first + (now + 1) * beat);
      if (now % 6 === 0) yield (0.1 * now) / (lead + count);
    }
    const out = Array.from({ length: MOST + 1 }, () => Array.from({ length: count }, (): number[] => []));
    for (const [key, { times }] of seen) times.forEach((t, i) => { if (i <= MOST && t >= lead) out[i][t - lead].push(key); });
    for (const of of out) for (const keys of of) keys.sort((a, b) => a - b);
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
        const [comes, goes] = [loudness(change.come), loudness(change.gone)];
        return comes > QUIET * all[k] && Math.min(comes, goes) > WEAK * Math.max(comes, goes) ? new Repeats(change.come) : null;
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

  private other(): Past {
    return (this.aside ??= new Past(this.rewind, captureBefore(this.rewind, this.from), this.tier));
  }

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
    const looking = this.past;
    this.past = this.other();
    const mark = this.begin(Math.round((note.at - this.from) / this.beat));
    const plain = this.hear(mark, [], LONG).heard().map((x) => spectrumOf(x, SETTLED));
    const near = ways.map(({ value: v, pitch: to }) => {
      const after = this.hear(mark, [[field.key, BigInt(value ^ v) << BigInt(field.low)]], LONG).heard();
      return Math.max(...after.map((x, k) => {
        const come = new Repeats(changeOf(plain[k], spectrumOf(x, SETTLED)).come);
        return come.clear > 0 ? come.at(hertz(to)) / come.clear : 0;
      }));
    });
    this.past = looking;
    return ways[near[1] > near[0] ? 1 : 0];
  }

  // Has the machine play the stretch, or a part of it, with other numbers in some notes' fields; gives the part that is done
  // after each piece.
  *play(changes: readonly { note: Note; value: number }[], from = this.from, to = this.to): Generator<number, Heard[]> {
    const { beat } = this;
    const past = this.other();
    const ear = new Ear(this.design);
    // What the machine writes itself is changed when the note begins, as it is not there before.
    const own = (x: Note): boolean => this.written.has(cellOf(x.field.key).slot);
    const open = changes.map((c) => ({ ...c, at: own(c.note) ? c.note.at : 0 })).sort((a, b) => a.at - b.at);
    const start = Math.max(this.rewind.earliest, Math.min(from, ...changes.filter((c) => own(c.note)).map((c) => c.note.at)));
    past.moveTo(captureBefore(this.rewind, start));
    past.runTo(start);
    const held = changes.filter((c) => !own(c.note)).map(({ note }) => cellOf(note.field.key)).map((cell) => ({ cell, was: read(past.machine, cell) }));
    try {
      while (past.tick < to) {
        while (open.length > 0 && open[0].at <= past.tick) {
          const { note: { field }, value } = open.shift()!;
          const cell = cellOf(field.key);
          put(past.machine, cell, withField(read(past.machine, cell), field, value));
        }
        const next = Math.min(past.tick + beat, past.tick < from ? from : to, open[0]?.at ?? Infinity);
        if (past.tick < from) past.runTo(next);
        else ear.listen(past, next);
        yield (past.tick - start) / (to - start);
      }
    } finally {
      // Content that was changed is as it was again, also where this ends early.
      for (const { cell, was } of held) put(past.machine, cell, was);
    }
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
    this.found(note.field.key);
    // What says one note may be found twice: the note's number, and what a table that many notes share holds for it.
    const same = this.notes.findIndex((n) => n.voice === best && n.at === note.at && Math.abs(n.pitch - note.pitch) < 0.5);
    if (same < 0) this.notes.push(note);
    else if (offSemitone(note) < offSemitone(this.notes[same])) this.notes[same] = note;
    // A note lasts until the next of its voice.
    const own = this.notes.filter((n) => n.voice === best).sort((a, b) => a.at - b.at);
    own.forEach((n, i) => { n.ticks = (own[i + 1]?.at ?? this.to) - n.at; });
  }
}

// Those of some elements, given in order, that lie in long rows of them.
function inRows(keys: readonly number[]): Set<number> {
  const out = new Set<number>();
  for (let i = 0, j = 0; i < keys.length; i = j) {
    for (j = i + 1; j < keys.length && keys[j] === keys[j - 1] + 1;) j++;
    if (j - i >= ROW) for (let k = i; k < j; k++) out.add(keys[k]);
  }
  return out;
}

const alikeness = (a: ReadonlySet<number>, b: ReadonlySet<number>): number => {
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  return both === 0 ? 0 : both / (a.size + b.size - both);
};
