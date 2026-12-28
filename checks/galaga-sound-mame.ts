// The sounds of Namco's boards of Bosconian, Galaga, Xevious and Dig Dug (machines/galaga-board) against MAME's, as checks/heard-mame.ts compares sounds: tones of the sound generator, the circuits that a program of UGM's own in
// place of the 54XX's gives a sawtooth, and those that another in place of Bosconian's 52XX gives the bytes of the ROMs for its speech.

import { BOSCONIAN_XEVIOUS } from './bosconian-xevious-mame.ts';
import { HALTED, START } from './galaga-mame.ts';
import { heardCheckOf, type Heard, type HeardBoard } from './heard-mame.ts';
import type { BoardRun } from './mame-board.ts';
import { assembleZ80 } from './z80asm.ts';

// Each sound: the generator's registers with what they get, and the orders for the 54XX and for the 52XX, given over and over, each with the ms until the next.
const TONE = (voice: number, wave: number, frequency: number, volume: number): [number, number][] => [
  [0x05 + 5 * voice, wave], ...[4, 8, 12, 16].map((bit, k): [number, number] => [0x11 + 5 * voice + k, (frequency >> bit) & 15]), [0x15 + 5 * voice, volume],
];
type Order = [order: number, ms: number];
const SOUNDS: [name: string, set: string, tones: [number, number][], orders: Order[], spoken?: Order[]][] = [
  ['a tone', 'galaga', TONE(0, 0, 0x0b00, 15), []],
  ['three tones', 'digdug', [...TONE(0, 0, 0x0800, 9), ...TONE(1, 1, 0x1430, 12), ...TONE(2, 2, 0x3000, 5)], []],
  ['the first wave of the 54XX, slow', 'galaga', [], [[0x00, 100]]],
  ['the first wave of the 54XX, fast', 'galaga', [], [[0x0f, 100]]],
  ['the second wave of the 54XX, slow', 'galaga', [], [[0x14, 100]]],
  ['the second wave of the 54XX, fast', 'galaga', [], [[0x1f, 100]]],
  ['the third wave of the 54XX, slow', 'galaga', [], [[0x20, 100]]],
  ['the third wave of the 54XX, fast', 'galaga', [], [[0x2f, 100]]],
  ['one wave after the other, and a tone', 'galaga', TONE(1, 2, 0x0500, 8), [[0x02, 60], [0x18, 40], [0x2c, 50], [0x3f, 30]]],
  ['a tone and the third wave of the 54XX', 'xevious', TONE(2, 1, 0x0900, 6), [[0x28, 100]]],
  ['one wave of the 54XX after the other, and a tone', 'bosco', TONE(0, 2, 0x0700, 8), [[0x02, 60], [0x18, 40], [0x2c, 50], [0x3f, 30]]],
  ['the first of the ROMs for the speech', 'bosco', [], [], [[0x0e, 100]]],
  ['the second of the ROMs for the speech', 'bosco', [], [], [[0x0d, 100]]],
  ['the ROMs for the speech one after the other, and none', 'bosco', [], [], [[0x0e, 60], [0x0b, 50], [0x0f, 40], [0x0d, 30], [0x07, 40]]],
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

// In place of the 52XX's program: at each fourth fall of its timer's line it gives the next half byte of the ROM that the last order's bits 3..0 choose, the address's bits 15..12. 0 to 2 of the RAM are the rest of the address.
const READS = new Uint8Array(1024);
const WAIT = [0x26, 0xc0, 0x9c, 0x06, 0x9f, 0x05]; // until the timer has passed over; its next pass is four falls away
READS.set([0x68, 0x10]);
READS.set([0x3e, 0x40, 0x58, 0x68, 0x40], 0x10);
READS.set([...WAIT, 0x80, 0x0d, 0x82, 0x03, 0x81, 0x0d, 0x83, 0x03, 0x82, 0x0d, 0x23, 0x01, 0x12, 0x21, 0x01, 0x80, 0x13, 0x02, 0x68, 0x80], 0x40);
READS.set([...WAIT, 0x81, 0x13, 0x02, ...[0x80, 0x81, 0x82].flatMap((y) => [y, 0x09, 0x68, 0x40]), 0x68, 0x40], 0x80);
// Three waves of 8 bytes, 5 bytes and 1, each byte two half bytes.
const SPEECH = Uint8Array.from({ length: 0x3000 }, (_, i) => {
  const at = (k: number): number => [k % 16, k % 10 < 5 ? 3 : 14, k % 2 ? 11 : 4][i >> 12];
  return at(2 * (i & 0xfff)) | at(2 * (i & 0xfff) + 1) << 4;
});

// A Z80's program that first does `first` and then gives the `orders` to the chips that bits 3..0 of `chips` choose, through the 06XX at `at`.
const giver = (first: string, at: number, chips: number, orders: Order[], stack: number): Uint8Array => assembleZ80(new Map([['p.asm', `
        org 0
        di
        ld sp, ${stack}
        jp begin
        org 0x66
        push af
        ld a, c
        ld (${at}), a
        ld a, 0x10
        ld (${at + 0x100}), a
        pop af
        retn
begin
${first}
        ld de, 1
        call wait
again
${orders.map(([order, ms]) => `        ld c, ${order}
        ld a, ${0xa0 | chips}
        ld (${at + 0x100}), a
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

const soundRun = ([name, set, tones, orders, spoken]: (typeof SOUNDS)[number]): BoardRun => {
  const stack = set === 'xevious' ? 0x7ff0 : 0x8b80;
  const maincpu = giver(`${START}${tones.map(([at, value]) => `        ld a, ${value}\n        ld (${0x6800 + at}), a\n`).join('')}`, 0x7000, 8, orders, stack);
  const sub = spoken ? giver('        ld a, 1\n        ld (0x9877), a\n', 0x9000, 2, spoken, stack - 0x80) : HALTED;
  const namco = Uint8Array.from({ length: 512 }, (_, k) => [(k & 31) >> 1, k & 16 ? 15 : 0, Math.round(7.5 + 7.5 * Math.sin((k & 31) * Math.PI / 16))][(k >> 5) % 3]);
  return {
    name: `${name}, ${set}`, set, frames: 124, held: [], sound: { rate: 192000, samples: 384000 },
    storages: { maincpu, sub, sub2: HALTED, namco, ...(set === 'digdug' ? {} : { n54xx: SAWTOOTH }), ...(set === 'bosco' ? { n52xx: READS, speech: SPEECH } : {}) },
  };
};

const HEARD: Heard[] = [
  [0.3589, 0.0614], [0.14788, 0.222], [0.34372, 0.025], [0.07006, 0.0943], [0.06231, 0.073],
  [0.10353, 0.0869], [0.02253, 0.3468], [0.0449, 0.3542], [0.2197, 0.044], [0.07156, 0.2006], [0.20831, 0.0449], [0.3604, 0.0484], [0.39906, 0.0572], [0.36584, 0.0573],
];

export const GALAGA_SOUND: HeardBoard = {
  ...BOSCONIAN_XEVIOUS, id: 'galaga-sound-mame', memory: () => [], seen: [], volt: 32767, heard: HEARD,
  sound: () => ({ first: 0, strobe: 'board.strobe', signals: ['board.sound'], mix: ([level]) => level }),
  runs: () => SOUNDS.map(soundRun),
};

export const galagaSoundMame = heardCheckOf(GALAGA_SOUND);
