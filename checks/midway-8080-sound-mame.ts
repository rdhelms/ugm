// The sounds of Space Invaders (invaders_sound of machines/midway-8080) against MAME's, as checks/heard-mame.ts compares sounds: the program gives the sounds' signals over and over. MAME plays recordings for the same signals on the
// boards of Space Invaders Part II, so there is nothing of its own for them to compare with.

import { MIDWAY_8080 } from './midway-8080-mame.ts';
import { assembleZ80 } from './z80asm.ts';
import { heardCheckOf, type Heard, type HeardBoard } from './heard-mame.ts';
import type { BoardRun } from './mame-board.ts';

// Each sound: the writes that make it, over and over, each [port, value, the ms until the next].
const SOUNDS: [name: string, writes: [port: number, value: number, ms: number][]][] = [
  ['the saucer', [[3, 0x21, 100]]],
  ['shots', [[3, 0x22, 300], [3, 0x20, 100]]],
  ['explosions', [[3, 0x24, 400], [3, 0x20, 200]]],
  ['hit invaders', [[3, 0x28, 200], [3, 0x20, 100]]],
  ['a further base', [[3, 0x30, 100]]],
  ['the first step', [[5, 1, 100], [5, 0, 100]]],
  ['the second step', [[5, 2, 100], [5, 0, 100]]],
  ['the third step', [[5, 4, 100], [5, 0, 100]]],
  ['the fourth step', [[5, 8, 100], [5, 0, 100]]],
  ['a saucer hit', [[5, 0x10, 500], [5, 0, 500]]],
];

const soundRun = ([name, writes]: (typeof SOUNDS)[number]): BoardRun => ({
  name, set: 'invaders', frames: 124, held: [], sound: { rate: 48000, samples: 96000 },
  storages: { maincpu: assembleZ80(new Map([['p.asm', `
        org 0
        ld a, 0x20
        out (3), a
again
${writes.map(([port, value, ms], k) => `        ld a, ${value}
        out (${port}), a
        ld de, ${ms}
wait${k}   ld b, 133
part${k}   dec b
        jp nz, part${k}
        out (6), a
        dec de
        ld a, d
        or e
        jp nz, wait${k}
`).join('')}        jp again
`]]), 'p.asm').memory.slice(0, 0x2000) },
});

const HEARD: Heard[] = [
  [0.17745, 0.5311], [0.01477, 0.7146], [0.16536, 0.0252], [0.03223, 0.2202], [0.03933, 0.2722],
  [0.28399, 0.0096], [0.27565, 0.0091], [0.26764, 0.009], [0.26361, 0.0088], [0.06476, 0.3652],
];

export const MIDWAY_8080_SOUND: HeardBoard = {
  ...MIDWAY_8080, id: 'midway-8080-sound-mame', seen: [], volt: 32767, heard: HEARD,
  sound: () => ({ first: 0, strobe: 'step', signals: ['sound'], mix: ([level]) => level }),
  runs: () => SOUNDS.map(soundRun),
};

export const midway8080SoundMame = heardCheckOf(MIDWAY_8080_SOUND);
