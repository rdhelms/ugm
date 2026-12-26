// Sounds and songs of this project's, pseudo-random, for the checks of machines/pico8: what is in PICO-8's memory, and what is done
// at which sample.

import { numbers } from './wasm4-cards.ts';

export const SAMPLES = 44100; // that each lasts: two seconds
// At a sample: sfx(a, b, c, d); music(a, b, c); or byte b to address a.
export type Event = { at: number; kind: 'sfx' | 'music' | 'poke'; args: [a: number, b: number, c: number, d: number] };
export type Sound = { memory: Uint8Array; events: Event[] };

// What its sounds may have: these effects, filters (the byte after the notes) and waves, or all; `custom`: one note in so many has a
// sound as its instrument; `loops`: one sound in so many has a loop; `songs`; `calls`: sfx is called too; `registers`: the bytes that
// change the whole sound are written.
type Kind = { effects?: number[]; filters?: number[]; waves?: number[]; custom?: number; loops?: number; songs?: boolean; calls?: boolean; registers?: boolean };
const WAVES = [0, 1, 2, 3, 4, 5, 7];
export const SOUNDS: [name: string, kind: Kind][] = [
  ['the waves', { effects: [0], filters: [0], waves: WAVES }],
  ['noise', { effects: [0], filters: [0, 2], waves: [6] }],
  ['the effects of notes', { filters: [0], waves: WAVES }],
  ['the filter buzz', { effects: [0], filters: [4], waves: WAVES }],
  ['the filter detune', { effects: [0], filters: [8, 16], waves: WAVES }],
  ['the filter reverb', { effects: [0], filters: [24, 48], waves: [0, 2, 3] }],
  ['the filter dampen', { effects: [0], filters: [72, 144], waves: [2, 3] }],
  ['sounds as instruments', { filters: [0], custom: 2, waves: WAVES }],
  ['loops', { filters: [0], loops: 2 }],
  ['sounds of all kinds', { custom: 4, loops: 3 }],
  ['the bytes that change the whole sound', { custom: 6, loops: 3, registers: true }],
  ['songs', { songs: true, calls: false, custom: 9, loops: 3 }],
  ['songs and sounds together', { songs: true, custom: 9, loops: 3, registers: true }],
];

export function sound(k: number): Sound {
  const next = numbers(800 + k);
  const one = (n: number): boolean => next(n) === 0;
  const { effects, filters, waves, custom, loops, songs, calls = true, registers } = SOUNDS[k][1];
  const of = (list: number[] | undefined, n: number): number => (list ? list[next(list.length)] : next(n));
  const memory = new Uint8Array(65536);
  for (let s = 0; s < 64; s++) {
    const at = 0x3200 + s * 68;
    for (let i = 0; i < 32; i++) {
      const note = next(64) | (of(waves, 8) << 6) | ((one(6) ? 0 : 1 + next(7)) << 9) | (of(effects, 8) << 12) | ((custom && one(custom) ? 1 : 0) << 15);
      memory.set([note & 255, note >> 8], at + 2 * i);
    }
    memory.set([(of(filters, 216) & ~1) | next(2), one(8) ? next(40) : 1 + next(6)], at + 64);
    if (loops && one(loops)) memory.set([next(33), next(33)], at + 66);
  }
  for (let p = 0; p < 64; p++) {
    for (const [i, rare] of [5, 7, 12, 0].entries()) memory[0x3100 + p * 4 + i] = (one(4) ? 0x40 : 0) | next(64) | (rare && one(rare) ? 0x80 : 0);
  }
  const events: Event[] = [];
  const put = (at: number, kind: Event['kind'], a: number, b = 0, c = 0, d = 0): void => void events.push({ at, kind, args: [a, b, c, d] });
  for (let at = 0; at < SAMPLES; at += 300 + next(6000)) {
    const what = next(12);
    if (songs && (what < 2 || events.length === 0)) put(at, 'music', one(5) ? -1 : next(64), one(2) ? next(600) - 20 : 0, one(3) ? next(16) : 0);
    else if (calls) {
      if (what === 3 || what === 4) put(at, 'sfx', what === 3 ? -1 : -2, next(5) - 1);
      else put(at, 'sfx', next(64), one(3) ? next(4) : -1, one(4) ? next(33) - 1 : 0, one(4) ? next(34) - 1 : 0);
    }
    if (registers && one(4)) put(at, 'poke', 0x5f40 + next(4), one(3) ? next(256) : 0);
    if (registers && one(20) && at + 200 < SAMPLES) {
      put(at, 'poke', 0x5f2f, 1);
      put(at + 200, 'poke', 0x5f2f, 0);
    }
  }
  return { memory, events };
}
