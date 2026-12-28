// The sound bank module (machines/sound-bank) against FluidSynth (https://github.com/FluidSynth/fluidsynth,
// LGPL-2.1-or-later), which plays the same bank: TimGM6mb (Tim Brechbill, GPL-2.0), fetched at check time, pinned by
// SHA-256 and never stored in this repository. The notes below are UGM's own. For each, FLUIDSYNTH_HEARD
// (checks/sound-bank-heard.ts) holds what FluidSynth at revision FLUIDSYNTH_REVISION gives at PLACES places spread over
// it, left and right, without reverberation and chorus, which the format leaves to each player.
// test/sound-bank.test.ts builds FluidSynth at that revision (its sources are fetched at test time and never stored here)
// and requires that it gives exactly these numbers. The check plays each note on the WebAssembly tier.
//
// The two do not agree bit by bit: FluidSynth calculates with floating-point numbers and the module with whole ones. The
// unit of the result is one note, which passes when the difference of the two at those places has at most a fifth of the
// note's amplitude (root mean square, 14 decibels); and one more unit, which passes when for half of the notes it is
// at most a hundredth (40 decibels).
//
// What is made the same for the comparison: FluidSynth plays a pitch to the whole cent below, and so does the module's bench;
// and the corrections of pitch that the bank gives its recordings are set to 0, because FluidSynth's rounding puts some of
// them one cent off. No note bends its pitch, because FluidSynth bends by 198.4 cents where MIDI says 200.

import { elaborate } from '../src/elaborate.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';
import { FLUIDSYNTH_HEARD } from './sound-bank-heard.ts';

export const FLUIDSYNTH_REVISION = '38a823746e55b19aa703efaecd5933e214bc2d6f'; // 2.6.4
export const FILES = ['machines/sound-bank/bench.ugm', 'machines/sound-bank/sound-bank.ugm'];
export const PLACES = 32;

// A MIDI message (its bytes), or how many blocks of 64 samples (of 44,100 a second) sound before the next.
export type Step = number[] | number;

const PROGRAMS = Array.from({ length: 128 }, (_, p) => p);
const note = (channel: number, key: number, on: number, off: number): Step[] => [[0x90 | channel, key, 100], on, [0x80 | channel, key, 0], off];
const CONTROLS: [string, Step[]][] = [
  ['volume and expression, moved while a note sounds', [[0xC0, 48], [0xB0, 7, 50], [0x90, 60, 110], 60, [0xB0, 7, 120], 60, [0xB0, 11, 40], 60, [0xB0, 11, 100], 60]],
  ['a note at the left, moved to the right', [[0xC0, 0], [0xB0, 10, 0], [0x90, 57, 100], 80, [0xB0, 10, 64], 80, [0xB0, 10, 127], 80]],
  ['the modulation wheel', [[0xC0, 73], [0x90, 72, 100], 60, [0xB0, 1, 127], 200, [0xB0, 1, 0], 60]],
  ['the pressure of a channel', [[0xC0, 40], [0x90, 67, 100], 40, [0xD0, 127], 200]],
  ['the sustaining pedal', [[0xC0, 24], [0xB0, 64, 127], ...note(0, 52, 30, 30), ...note(0, 56, 30, 30), ...note(0, 59, 30, 60), [0xB0, 64, 0], 80]],
  ['a tuning by registered parameters', [[0xC0, 80], [0xB0, 101, 0], [0xB0, 100, 1], [0xB0, 6, 80], [0xB0, 38, 0], [0xB0, 100, 2], [0xB0, 6, 67], ...note(0, 60, 200, 40)]],
  ['notes from the softest to the hardest', [[0xC0, 0], ...[1, 10, 20, 40, 60, 80, 100, 127].flatMap((v): Step[] => [[0x90, 64, v], 40, [0x90, 64, 0], 20])]],
  ['all notes off, and all sound off', [[0xC0, 19], [0x90, 48, 100], [0x90, 55, 100], 80, [0xB0, 123, 0], 60, [0x90, 48, 100], 40, [0xB0, 120, 0], 40, [0x90, 52, 100], 60]],
  ['controllers reset', [[0xC0, 89], [0xB0, 1, 127], [0xB0, 11, 20], [0x90, 60, 100], 100, [0xB0, 121, 0], 150]],
  ['cymbals of which one ends the other', [[0x99, 46, 110], 30, [0x99, 42, 110], 60, [0x99, 46, 110], 60, [0x99, 44, 110], 60]],
  ['a key struck again and again', [[0xC0, 11], ...Array.from({ length: 12 }, (): Step[] => [[0x90, 76, 100], 12, [0x80, 76, 0], 8]).flat(), 60]],
  ['an instrument chosen while another sounds', [[0xC0, 56], [0x90, 60, 100], 60, [0xC0, 65], 30, [0x90, 64, 100], 60, [0x80, 60, 0], 60]],
  ['a chord on each of sixteen channels', [...Array.from({ length: 16 }, (_, c): Step[] => [[0xB0 | c, 7, 60], ...(c === 9 ? [] : [[0xC0 | c, 8 * c]]), [0x90 | c, 36 + 3 * c, 90], [0x90 | c, 43 + 3 * c, 90]]).flat(), 200]],
];

export const NOTES: [string, Step[]][] = [
  ...PROGRAMS.map((p): [string, Step[]] => [`instrument ${p + 1}, key 60`, [[0xC0, p], ...note(0, 60, 300, 100)]]),
  ...PROGRAMS.map((p): [string, Step[]] => [`instrument ${p + 1}, key ${p % 2 ? 38 : 81}`, [[0xC0, p], ...note(0, p % 2 ? 38 : 81, 150, 60)]]),
  ...Array.from({ length: 61 }, (_, i): [string, Step[]] => [`drum ${27 + i}`, note(9, 27 + i, 100, 60)]),
  ...CONTROLS,
];

export const lengthOf = (steps: readonly Step[]): number => steps.reduce<number>((n, s) => n + (typeof s === 'number' ? 64 * s : 0), 0);
// The places in a note of so many samples: one in each of PLACES equal parts of it, not always at the same place of the part.
export const places = (samples: number): number[] => Array.from({ length: PLACES }, (_, i) => Math.floor((samples / PLACES) * (i + ((i * 37 + 11) % 64) / 64)));

// TimGM6mb without the corrections of its recordings' pitch (a byte in each of the 46 of a record of its `shdr` part).
export async function bankOf(env: CheckEnv): Promise<Uint8Array> {
  const pin = (JSON.parse(await env.text('machines/dos-pc/setups.json')) as { upstream: Record<string, { url: string; sha256: string }> }).upstream.timgm6mb_sf2;
  const bank = Uint8Array.from(await env.fetch(pin.url));
  if (sha256(bank) !== pin.sha256) throw new Error('TimGM6mb: the file fetched is not the one this check was written for');
  const view = new DataView(bank.buffer);
  const word = (at: number, name: string) => [...name].every((c, i) => bank[at + i] === c.charCodeAt(0));
  let at = 12;
  while (!word(at + 8, 'pdta')) at += 8 + view.getUint32(at + 4, true);
  at += 12;
  while (!word(at, 'shdr')) at += 8 + view.getUint32(at + 4, true);
  for (let r = at + 8; r < at + 8 + view.getUint32(at + 4, true); r += 46) bank[r + 41] = 0;
  return bank;
}

// What the module gives at the places of each of these notes, left and right. Before each it is reset, and QUIET blocks pass.
// It is heard 64 samples after FluidSynth: the time it has to make a block in.
const QUIET = 4;
function heard(session: Session, notes: readonly (readonly Step[])[]): number[][] {
  const words = notes.flatMap((steps) => [0xFF0000, (0x80000000 | QUIET) >>> 0,
    ...steps.map((s) => (typeof s === 'number' ? (0x80000000 | s) >>> 0 : (s[0] << 16) | (s[1] << 8) | (s[2] ?? 0)))]);
  session.load('score', new Uint8Array(Uint32Array.from([...words, 0x80000001]).buffer));
  let begin = 64;
  const at = notes.map((steps) => {
    begin += 64 * QUIET + lengthOf(steps);
    return places(lengthOf(steps)).map((p) => begin - lengthOf(steps) + p);
  });
  const sides: number[][] = [[], []];
  while (sides[0].length < begin) session.run(200000).audio[0].channels.forEach((c, i) => { for (const v of c) sides[i].push(v); });
  return at.map((places) => places.flatMap((p) => [sides[0][p], sides[1][p]]));
}

export const soundBankFluidsynth: Check = {
  id: 'sound-bank-fluidsynth',
  machine: 'sound-bank',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const design = elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'sound_bank_bench');
    const bank = await bankOf(env);
    const theirs = new Int16Array(Uint8Array.from(atob(FLUIDSYNTH_HEARD), (c) => c.charCodeAt(0)).buffer);
    const items: ItemResult[] = [];
    const parts: number[] = [];
    const chosen = NOTES.map((_, k) => k).filter((k) => !units || units.includes(NOTES[k][0]) || units.includes(HALF));
    const session = new Session(design, wasm);
    session.load('bank', bank);
    const ours = heard(session, chosen.map((k) => NOTES[k][1]));
    chosen.forEach((k, n) => {
      const name = NOTES[k][0];
      let all = 0;
      let apart = 0;
      ours[n].forEach((v, i) => {
        const their = theirs[2 * PLACES * k + i];
        all += their * their;
        apart += Math.max(0, Math.abs(v - their) - 1) ** 2; // both are rounded
      });
      const part = apart === 0 ? 0 : Math.sqrt(apart / all);
      parts.push(part);
      const ok = part <= 1 / 5;
      items.push({ id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : [`the difference is ${part.toFixed(3)} of the note's amplitude`] });
    });
    if (parts.length === NOTES.length) {
      const middle = [...parts].sort((a, b) => a - b)[parts.length >> 1];
      items.push({ id: HALF, passed: middle <= 1 / 100 ? 1 : 0, total: 1, failures: middle <= 1 / 100 ? [] : [`for half of the notes it is up to ${middle.toFixed(4)}`] });
    }
    return { check: 'sound-bank-fluidsynth', unit: 'note', items: units ? items.filter((i) => units.includes(i.id)) : items };
  },
};
const HALF = 'half of the notes within a hundredth';
