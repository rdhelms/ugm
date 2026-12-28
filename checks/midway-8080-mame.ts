// The boards of Space Invaders and Space Invaders Part II (machines/midway-8080) against MAME's own driver for them, as checks/mame-board.ts compares a board: programs of UGM's own for the 8080, with
// pictures and colours from random bytes. checks/midway-8080-sound-mame.ts compares the sounds.

import { assembleZ80 } from './z80asm.ts';
import { random } from './m68k-blanks.ts';
import { checkOf, extent, setOf, type BoardCheck, type BoardRun } from './mame-board.ts';
import type { Sets } from '../web/sets.ts';

// The 8080 waits for its interrupts, in Zilog's names for its instructions. Where the picture begins its lower half it does `middle`, and at the start of each vertical blank `blank`, with HL at the next of the random bytes and DE at the next free place of the RAM.
export const program = (middle: string, blank: string): Uint8Array => assembleZ80(new Map([['p.asm', `
        org 0
        jp begin
        org 0x08
        jp middle
        org 0x10
        jp blank
        org 0x40
begin   ld sp, 0x2400
        ld hl, 0x400
        ld de, 0x3400
        ei
stay    jp stay
middle
${middle}
        ei
        ret
blank
${blank}
        out (6), a
        ei
        ret
`]]), 'p.asm').memory.slice(0, 0x400);

// The picture: in each vertical blank the program writes 80 bytes of the RAM, the colours' map and whether all is red.
function pictureRun(all: Sets, name: string, seed: number): BoardRun {
  const r = random(seed);
  const set = setOf(all, name);
  const maincpu = Uint8Array.from({ length: extent(set, 'maincpu') }, () => r(256));
  maincpu.set(program('', `
        ld a, (hl)
        inc hl
        out (3), a
        ld a, (hl)
        inc hl
        out (5), a
        ld e, (hl)
        inc hl
        ld a, (hl)
        inc hl
        and 0x1f
        or 0x20
        ld d, a
        ld c, 80
byte    ld a, (hl)
        ld (de), a
        inc hl
        inc de
        dec c
        jp nz, byte
        ld a, h
        and 0x1f
        cp 4
        jp nc, inside
        ld h, 4
inside`));
  const proms = Uint8Array.from({ length: extent(set, 'proms') }, () => r(256));
  return { name: `pictures, ${name}`, set: name, frames: 130, held: [], storages: { maincpu, ...(proms.length ? { proms } : {}) } };
}

// The bus: in each vertical blank the program reads the controls, gives the shifter two bytes and reads it at each shift; in the middle of each picture it does so once. It keeps what it reads from 3400 on, below the beam.
function busRun(all: Sets, name: string, seed: number, frames: number): BoardRun {
  const r = random(seed);
  const maincpu = Uint8Array.from({ length: extent(setOf(all, name), 'maincpu') }, () => r(256));
  const keep = '        ld (de), a\n        inc de\n';
  const read = (port: number): string => `        in a, (${port})\n${keep}`;
  const give = (port: number): string => `        ld a, (hl)\n        inc hl\n        out (${port}), a\n`;
  maincpu.set(program(`${give(4)}${give(2)}${read(3)}`, `${[0, 1, 2].map(read).join('')}${give(4)}${give(4)}${Array.from({ length: 8 }, () => `${give(2)}${read(3)}`).join('')}`), 0);
  const held = Array.from({ length: frames }, (_, i) => [i === 0 ? 0 : r(65536), 0]);
  return { name: `the bus, ${name}`, set: name, storages: { maincpu }, frames, held };
}

export const MIDWAY_8080: BoardCheck = {
  id: 'midway-8080-mame',
  machine: 'midway-8080',
  files: ['midway-8080/midway-8080', 'sound-circuit/sound-circuit', 'i8080/i8080', 'cabinet/cabinet'].map((f) => `machines/${f}.ugm`),
  // MAME's driver has the stick and the button in a port of their own, from which bits 4 to 6 of these three come.
  ports: ['IN0', 'IN1', 'IN2'].flatMap((tag) => [{ tag, bits: 4 }, { tag: 'CONTP1', bits: 3 }, { tag, bits: 1, from: 7 }]),
  frameTicks: () => 33536,
  memory: () => [{ storage: 'ram', bytes: 1, cpu: ':maincpu', from: 0x2000, to: 0x3fff }],
  runs: (all) => [pictureRun(all, 'invaders', 201), pictureRun(all, 'invadpt2', 202), ...['invaders', 'sicv', 'invadpt2'].map((name, k) => busRun(all, name, 203 + k, 60))],
  seen: [
    { pictures: 'e053df6ce70ca4a4464816f2a99cab537f9771678ce5c8a60c0ef0845f01df02', memory: '4744126328bb08dc0befd4dcc20a689c1f1e84cff5bf7d2df94a6505693c34ec' },
    { pictures: '9b443554fc9117474b4a85281596fee7ed9f61561a8b8a5aa43ea41dafa5db79', memory: '980a37737190cb78a85d38c374c2dd48f75762e58afff33407c0295dd8efae8c' },
    { pictures: '8c864527a3f1360e1f170e4d785b63fbba02beecd2510879c92de39e5a3fd562', memory: 'a4dba42ed303a687b437673524d76943b95bfd5a6b611c82fb002c1a4df72105' },
    { pictures: 'da36ff7a2a1302cb13b08beeb2c472fd228580c9e274784999abc2fe4e102f86', memory: '83292dbbd248d276025b3afcfe8092263b20059aed0544853e038134b1ee1b2a' },
    { pictures: 'da36ff7a2a1302cb13b08beeb2c472fd228580c9e274784999abc2fe4e102f86', memory: '79a847bbd45c4945b2033315dd2d55478dc121c320e807c0ea46a3a22622feb6' },
  ],
};

export const midway8080Mame = checkOf(MIDWAY_8080);
