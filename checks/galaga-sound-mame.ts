// The sounds of Namco's boards of Galaga and Dig Dug (machines/galaga-board) against MAME's, as checks/heard-mame.ts compares sounds: tones of the sound generator, and on Galaga the circuits that a program of UGM's own in place
// of the 54XX's gives a sawtooth.

import { GALAGA, HALTED, START } from './galaga-mame.ts';
import { heardCheckOf, type Heard, type HeardBoard } from './heard-mame.ts';
import type { BoardRun } from './mame-board.ts';
import { assembleZ80 } from './z80asm.ts';

// Each sound: the generator's registers with what they get, and the orders for the 54XX, given over and over, each with the ms until the next.
const TONE = (voice: number, wave: number, frequency: number, volume: number): [number, number][] => [
  [0x05 + 5 * voice, wave], ...[4, 8, 12, 16].map((bit, k): [number, number] => [0x11 + 5 * voice + k, (frequency >> bit) & 15]), [0x15 + 5 * voice, volume],
];
const SOUNDS: [name: string, set: string, tones: [number, number][], orders: [order: number, ms: number][]][] = [
  ['a tone', 'galaga', TONE(0, 0, 0x0b00, 15), []],
  ['three tones', 'digdug', [...TONE(0, 0, 0x0800, 9), ...TONE(1, 1, 0x1430, 12), ...TONE(2, 2, 0x3000, 5)], []],
  ['the first wave of the 54XX, slow', 'galaga', [], [[0x00, 100]]],
  ['the first wave of the 54XX, fast', 'galaga', [], [[0x0f, 100]]],
  ['the second wave of the 54XX, slow', 'galaga', [], [[0x14, 100]]],
  ['the second wave of the 54XX, fast', 'galaga', [], [[0x1f, 100]]],
  ['the third wave of the 54XX, slow', 'galaga', [], [[0x20, 100]]],
  ['the third wave of the 54XX, fast', 'galaga', [], [[0x2f, 100]]],
  ['one wave after the other, and a tone', 'galaga', TONE(1, 2, 0x0500, 8), [[0x02, 60], [0x18, 40], [0x2c, 50], [0x3f, 30]]],
];

// In place of the 54XX's program: the high half byte of an order says which wave gets a sawtooth, 3 none, and the low one how fast it is.
const SAWTOOTH = new Uint8Array(1024);
const place = (at: number, ...code: number[]): void => SAWTOOTH.set(code, at);
place(0, 0x68, 0x10); // to 10
place(2, 0x68, 0x20); // the interrupt: to 20
place(0x10, 0x3e, 0x04, 0x68, 0x40);
place(0x20, 0x50, 0x54, 0x82, 0x12, 0x1d, 0x80, 0x13, 0x83, 0x1d, 0x54, 0x50, 0x3c); // K to 2 of the RAM, R0 to 3; A and Y stay as they are, in 0 and 4 meanwhile
place(0x40, 0x58, 0x81, 0x09, 0x82, 0x0d, 0x3d, 2); // the step at 1 of the RAM; then by K
[[0x23, 0x01], [0x21, 0x01], [0x03], []].forEach((gives, k) => {
  place(0x80 + 4 * k, 0x69, 16 * k);
  place(0x100 + 16 * k, 0x58, 0x81, 0x0d, ...gives, 0x68, 0x60);
});
place(0x60, 0x58, 0x83, 0x0d, 0x00, 0x00, 0x00, 0x71, 0xe3, 0x68, 0x40); // waits for 16 less that number, five cycles each

const soundRun = ([name, set, tones, orders]: (typeof SOUNDS)[number]): BoardRun => {
  const maincpu = assembleZ80(new Map([['p.asm', `
        org 0
        di
        ld sp, 0x8b80
        jp begin
        org 0x66
        push af
        ld a, c
        ld (0x7000), a
        ld a, 0x10
        ld (0x7100), a
        pop af
        retn
begin
${START}
${tones.map(([at, value]) => `        ld a, ${value}\n        ld (${0x6800 + at}), a\n`).join('')}
        ld de, 1
        call wait
again
${orders.map(([order, ms]) => `        ld c, ${order}
        ld a, 0xa8
        ld (0x7100), a
        ld de, ${ms}
        call wait
`).join('')}        jr again
wait    ld (0x6830), a      ; the watchdog, which MAME has
        ld b, 235
part    djnz part
        dec de
        ld a, d
        or e
        jr nz, wait
        ret
`]]), 'p.asm').memory.slice(0, 0x4000);
  const namco = Uint8Array.from({ length: 512 }, (_, k) => [(k & 31) >> 1, k & 16 ? 15 : 0, Math.round(7.5 + 7.5 * Math.sin((k & 31) * Math.PI / 16))][(k >> 5) % 3]);
  return { name: `${name}, ${set}`, set, frames: 124, held: [], sound: { rate: 192000, samples: 384000 }, storages: { maincpu, sub: HALTED, sub2: HALTED, namco, ...(set === 'galaga' ? { n54xx: SAWTOOTH } : {}) } };
};

const HEARD: Heard[] = [
  [0.3589, 0.0614], [0.14788, 0.222], [0.34372, 0.025], [0.07006, 0.0943], [0.06231, 0.073],
  [0.10353, 0.0869], [0.02253, 0.3468], [0.0449, 0.3542], [0.2197, 0.044],
];

export const GALAGA_SOUND: HeardBoard = {
  ...GALAGA, id: 'galaga-sound-mame', seen: [], volt: 32767, heard: HEARD,
  sound: () => ({ first: 0, strobe: 'board.strobe', signals: ['board.sound'], mix: ([level]) => level }),
  runs: () => SOUNDS.map(soundRun),
};

export const galagaSoundMame = heardCheckOf(GALAGA_SOUND);
