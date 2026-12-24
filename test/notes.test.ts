// Changing the music of a running machine (src/notes.ts, src/heard.ts): that the notes found are those of its tune, on a
// small machine whose every note is known; and that a note, changed in the content that a game was started with, is heard as
// the pitch that was asked for, in a game described in UGM and in games that people have published.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { elaborate, Notes, Rewind, Session, type Design, type Note } from '../src/index.ts';
import { alikeHeard, changeOf, Ear, pictureOf, Repeats, spectrumOf, type Heard } from '../src/heard.ts';
import { fieldValue, withField } from '../src/notes.ts';
import { differences, Past, ticksIn } from '../src/past.ts';
import { cellOf } from '../src/pixels.ts';
import { wasm, wasmSeen, type WasmMachine } from '../src/wasm.ts';
import { cartridge, GAME_BOY_BUTTONS, GAMES, type Console } from '../checks/homebrew.ts';
import { FILES as GAME_BOY_FILES } from '../checks/game-boy-test-roms.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

function finish<T>(steps: Generator<unknown, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

type Played = { session: Session; rewind: Rewind; beat: number };
// Plays for some beats of a 60th of a second, with an input's value in each.
function play(design: Design, media: Record<string, Uint8Array>, beats: number, input?: { name: string; values: readonly number[] }): Played {
  const session = new Session(design, wasm);
  for (const [name, bytes] of Object.entries(media)) session.load(name, bytes);
  const rewind = new Rewind(session, 2 ** 27);
  const beat = ticksIn(design, 60);
  for (let n = 0; n < beats; n++) {
    if (input) session.setInput(input.name, BigInt(input.values[n] ?? 0));
    session.run(beat);
    if (n % 6 === 5) rewind.capture();
  }
  return { session, rewind, beat };
}

const hertz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);
const pitchOf = (hz: number): number => 69 + 12 * Math.log2(hz / 440);

// Whether what comes into a sound at a time, for so many beats, when it is changed has a pitch.
function comes(notes: Notes, beat: number, at: number, beats: number, was: readonly Heard[], now: readonly Heard[], pitch: number): boolean {
  const part = (x: Heard): Heard => {
    const place = (tick: number): number => Math.round(((tick - notes.from) / (notes.to - notes.from)) * x.channels[0].length);
    return { rate: x.rate, channels: x.channels.map((c) => c.subarray(place(at), place(at + beats * beat))) };
  };
  const come = new Repeats(changeOf(spectrumOf(part(was[0]), 0.2), spectrumOf(part(now[0]), 0.2)).come);
  return come.at(hertz(pitch)) > 0.8 * come.clear && come.at(hertz(pitch - 2)) < 0.8 * come.clear && come.at(hertz(pitch + 2)) < 0.8 * come.clear;
}

// A machine of two voices that plays 64 rows of a tune from its cartridge, a row in each 12/60 s. A byte of the first voice
// holds how loud it is in its lowest 2 bits, and above them the number of a note, from C2 (36) on. A byte of the second is the
// time of half a wave.
const HALVES = Array.from({ length: 64 }, (_, n) => Math.round(240000 / 2 / hertz(36 + n)));
const TUNED = `component tuned {
  const HALVES: u16[64] = [${HALVES.join(', ')}];
  mem rom: u8[256];
  reg row: u6;
  reg age: u16;
  reg sample: u4;
  reg first: u8;
  reg second: u8;
  reg count1: u16;
  reg count2: u16;
  reg high1: u1;
  reg high2: u1;
  wire level: u12;
  wire strobe: u1;
  host clock main(ticks = 240000);
  host media cartridge(memory = rom);
  host audio speaker(samples = 24000, strobe = strobe, channels = [level]);
  comb {
    strobe = sample == 9;
    level = (high1 ? 300 + cat(4'd0, first[1:0], 6'd0) : 12'd0) + (high2 ? 12'd250 : 12'd0);
  }
  tick {
    sample = sample == 9 ? 0 : sample + 1;
    if age == 0 { first = rom[cat(2'd1, row)]; second = rom[cat(2'd2, row)]; }
    if age == 47999 { age = 0; row = row + 1; } else { age = age + 1; }
    if count1 == 0 { count1 = HALVES[first[7:2]]; high1 = !high1; } else { count1 = count1 - 1; }
    if count2 == 0 { count2 = cat(5'd0, second, 3'd0); high2 = !high2; } else { count2 = count2 - 1; }
  }
}`;

// The tune: the numbers of the first voice's notes, and the second's times of half a wave, no note like the one before it.
const FIRST = Array.from({ length: 64 }, (_, n) => 20 + ((n * 7) % 24));
const SECOND = Array.from({ length: 64 }, (_, n) => 60 + ((n * 37) % 90));
const tune = (): Uint8Array => {
  const rom = new Uint8Array(256);
  FIRST.forEach((n, i) => { rom[64 + i] = (n << 2) | (i % 4); });
  SECOND.forEach((n, i) => { rom[128 + i] = n; });
  return rom;
};

test('every note of a tune is found, with the bits that say it, and changed to the pitch that is asked for', () => {
  const design = elaborate([{ file: 'tuned.ugm', text: TUNED }], 'tuned');
  const { session, rewind, beat } = play(design, { cartridge: tune() }, 12 * 45);
  // Rows 35 to 44.
  const notes = new Notes(rewind, wasm, session.tick - 10 * 12 * beat, session.tick);
  finish(notes.find());
  const found = notes.notes.map((n) => ({ ...n, row: (n.at - notes.from) / beat / 12 + 35, index: cellOf(n.field.key).index })).sort((a, b) => a.at - b.at || a.index - b.index);
  assert.deepEqual(found.map((n) => n.index), Array.from({ length: 10 }, (_, i) => [64 + 35 + i, 128 + 35 + i]).flat());
  for (const n of found) {
    assert.equal(n.index % 64, n.row);
    const one = n.index < 128;
    const pitch = one ? 36 + FIRST[n.row] : pitchOf(240000 / 2 / (8 * SECOND[n.row] + 1));
    assert.ok(Math.abs(n.pitch - pitch) < 0.15, `${n.index}: ${n.pitch}, not ${pitch}`);
    if (one) {
      assert.deepEqual([n.field.low, n.field.bits, n.value, n.step], [2, 6, FIRST[n.row], 1]);
      assert.equal(n.ticks, 12 * beat);
    } else {
      assert.equal(n.field.low + n.field.bits, 8);
      assert.equal(n.value, SECOND[n.row] >> n.field.low);
      assert.ok(Math.abs(n.step / 2 ** n.field.low + 12 / Math.LN2 / SECOND[n.row]) < 0.06, `${n.step}`);
    }
  }
  assert.deepEqual(new Set(found.filter((n) => n.index < 128).map((n) => n.voice)).size, 1);
  assert.deepEqual(new Set(found.map((n) => n.voice)).size, 2);
  // Both kinds, a third higher, are heard so.
  const was = finish(notes.play([]));
  for (const n of [found[4], found[5]]) {
    const { value, pitch } = notes.valueFor(n, n.pitch + 4);
    assert.ok(Math.abs(pitch - n.pitch - 4) < 0.6, `${pitch}`);
    const now = finish(notes.play([{ note: n, value }]));
    assert.ok(comes(notes, beat, n.at, 12, was, now, pitch), `${n.index} is not heard at ${pitch}`);
    assert.ok(alikeHeard(finish(notes.play([])), was)); // the machine has its own tune again
  }
  // A number has an end: no pitch is told that it cannot say.
  assert.deepEqual(notes.valueFor(found[0], 200), { value: 63, pitch: found[0].pitch + 63 - found[0].value });
});

test('the picture of a sound shows its pitch, and none when it is silent', () => {
  const wave = (hz: number, loud: number): Heard[] => [{ rate: 24000, channels: [Float32Array.from({ length: 24000 }, (_, i) => loud * Math.sin((2 * Math.PI * hz * i) / 24000))] }];
  for (const pitch of [45, 69, 90]) {
    const picture = pictureOf(wave(hertz(pitch), 0.3), 10, 24, 84);
    for (let c = 0; c < 10; c++) {
      const column = picture.subarray(c * 84, (c + 1) * 84);
      assert.equal(column.indexOf(Math.max(...column)), pitch - 24);
    }
  }
  assert.ok(pictureOf(wave(440, 0.0001), 10, 24, 84).every((v) => v === 0));
});

test('a field of an element is read and written alone', () => {
  const field = { key: 0, low: 3, bits: 5 };
  assert.equal(fieldValue(0xd2n, field), 26);
  assert.equal(withField(0xd2n, field, 5), 0x2an);
});

test('the WebAssembly tier tells which elements a machine reads, and runs as it otherwise does', () => {
  const design = elaborate([{ file: 'tuned.ugm', text: TUNED }], 'tuned');
  const { rewind, session, beat } = play(design, { cartridge: tune() }, 12 * 12);
  const told: number[] = [];
  const past = new Past(rewind, 0, wasmSeen((_, index) => told.push(index)));
  for (let row = 0; row < 12; row++) {
    past.runTo((12 * row + 6) * beat);
    assert.deepEqual(told.splice(0).filter((x) => x >= 64), [64 + row, 128 + row]);
    (past.machine as WasmMachine).again();
  }
  past.runTo(session.tick);
  const plain = new Past(rewind, 0, wasm);
  plain.runTo(session.tick);
  assert.equal(differences(past.mark(), plain.mark(), []), 0);
});

const content = (machine: string): Uint8Array => new Uint8Array(readFileSync(join(root, `machines/${machine}/content.bin`)));

// Finds `many` notes of a game around a moment, writes each four semitones higher into its content, starts it anew with
// that, and hears them so.
function retunes(design: Design, medium: string, bytes: Uint8Array, many: number, beats: number, at: number, input?: { name: string; values: readonly number[] }): Note[] {
  const { session, rewind, beat } = play(design, { [medium]: bytes }, beats, input);
  const notes = new Notes(rewind, wasm, session.tick - 180 * beat, session.tick);
  notes.focus = notes.from + at * beat;
  for (const _ of notes.find()) if (notes.notes.length >= many) break;
  const chosen = notes.notes.slice(0, many);
  assert.equal(chosen.length, many);
  const { mem } = design.host.media.find((m) => m.name === medium)!;
  const was = finish(notes.play([]));
  for (const note of chosen) {
    const { slot, index } = cellOf(note.field.key);
    assert.equal(slot, mem);
    const { value, pitch } = notes.valueFor(note, note.pitch + 4);
    const own = bytes.slice();
    own[index] = Number(withField(BigInt(own[index]), note.field, value));
    const again = play(design, { [medium]: own }, beats, input);
    const past = new Past(again.rewind, 0, wasm);
    const ear = new Ear(design);
    past.runTo(notes.from);
    ear.begin();
    ear.listen(past, notes.to);
    const now = ear.heard();
    // What the person hears beforehand is what the game plays then.
    const before = finish(notes.play([{ note, value }]));
    for (const heard of [now, before]) assert.ok(comes(notes, beat, note.at, 9, was, heard, pitch), `the note at ${index} is not heard at ${pitch}`);
  }
  return chosen;
}

test('ramble: notes of its tune, changed in its content, are heard at the pitch asked for', () => {
  const found = retunes(machineDesign('ramble', 'ramble'), 'content', content('ramble'), 4, 420, 100);
  for (const n of found) assert.ok(Math.abs(n.pitch - Math.round(n.pitch)) < 0.1 && Math.abs(n.step) === 1);
});

for (const [on, file, beats, at] of [['dmg', 'game_boy_of_life/life.gb', 600, 117]] as const) {
  test(`${file}: notes of its tune, changed in its cartridge, are heard at the pitch asked for`, async () => {
    const rom = await cartridge(nodeEnv, on as Console, GAMES[on].find((g) => g.file === file)!);
    const sources = await Promise.all(GAME_BOY_FILES.map(async (f) => ({ file: f, text: await nodeEnv.text(f) })));
    retunes(elaborate(sources, on), 'cartridge', rom, 1, beats, at, { name: 'buttons', values: GAME_BOY_BUTTONS });
  });
}
