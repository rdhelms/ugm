// The sounds of Atari's boards of Centipede, Millipede and Warlords (machines/centipede-board) against MAME's, as checks/heard-mame.ts compares sounds. MAME computes the noise of a POKEY from another place on than
// machines/pokey, so that no sample can be the same.

import { CENTIPEDE_BOARD, placesOf, programOf } from './centipede-mame.ts';
import { heardCheckOf, type Heard, type HeardBoard } from './heard-mame.ts';
import type { BoardRun } from './mame-board.ts';
import type { Sets } from '../web/sets.ts';

// Each sound: the bytes for the first POKEY's registers 0 to 8, and with a second row those for Millipede's second one.
const SOUNDS: [name: string, set: string, ...registers: number[][]][] = [
  ['a tone', 'centiped', [60, 0xa8, 0, 0, 0, 0, 0, 0, 0]],
  ['two tones, one quiet', 'centiped', [40, 0xa3, 97, 0xa8, 0, 0, 0, 0, 0]],
  ['a low tone', 'centiped', [20, 0xa8, 0, 0, 0, 0, 0, 0, 1]],
  ['noise of 17 bits', 'centiped', [0, 0, 0, 0, 12, 0x88, 0, 0, 0]],
  ['noise of 9 bits', 'centiped', [60, 0x88, 0, 0, 0, 0, 0, 0, 0xc0]],
  ['noise of 4 bits', 'centiped', [30, 0xc8, 0, 0, 0, 0, 0, 0, 0]],
  ['noise of 5 bits', 'centiped', [8, 0x28, 0, 0, 0, 0, 0, 0, 0]],
  ['two channels joined to one', 'centiped', [200, 0, 3, 0xa8, 0, 0, 0, 0, 0x50]],
  ['tones of two POKEYs', 'milliped', [60, 0xa6, 45, 0xa6, 0, 0, 0, 0, 0], [35, 0xa6, 0, 0, 0, 0, 0, 0, 0]],
  ['noise and a tone', 'warlords', [60, 0xa8, 0, 0, 3, 0x88, 0, 0, 0]],
];

const soundRun = (all: Sets, [name, set, ...registers]: (typeof SOUNDS)[number]): BoardRun => ({
  name: `${name}, ${set}`, set, frames: 124, held: [], sound: { rate: 192000, samples: 3024000 },
  storages: { maincpu: programOf(all, set, 321, `${registers.length > 1 ? '        LDA #3\n        STA $80f\n' : ''}${registers.flatMap((row, k) => row.map((v, n) => `        LDA #${v}\n        STA ${(k === 0 ? placesOf(set).pokey : 0x800) + n}\n`)).join('')}`, '', '') },
});

const HEARD: Heard[] = [
  [0.23514, 0.1373], [0.24102, 0.1091], [0.23731, 0.1159], [0.22446, 0.2222], [0.15715, 0.5872],
  [0.2342, 0.1412], [0.21735, 0.2643], [0.22941, 0.1863], [0.05844, 0.2497], [0.12447, 0.4764],
];

export const CENTIPEDE_SOUND: HeardBoard = {
  ...CENTIPEDE_BOARD, id: 'centipede-sound-mame', seen: [], rate: 1512000, volt: 16384, heard: HEARD,
  sound: () => ({ first: 0, strobe: 'board.smooth.step', signals: ['board.level'], mix: ([level]) => level }),
  runs: (all) => SOUNDS.map((sound) => soundRun(all, sound)),
};

export const centipedeSoundMame = heardCheckOf(CENTIPEDE_SOUND);
