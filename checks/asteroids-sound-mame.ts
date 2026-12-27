// The sounds of Atari's boards of Asteroids, Asteroids Deluxe and Lunar Lander (machines/asteroids-board) against MAME's, as checks/heard-mame.ts compares sounds. MAME computes its circuits 48,000 times a second from its own
// start on, and machines/asteroids-board from the board's, so that no sample can be the same.

import { ASTEROIDS, romsOf } from './asteroids-mame.ts';
import { heardCheckOf, type Heard, type HeardBoard } from './heard-mame.ts';
import type { BoardRun } from './mame-board.ts';

// Each sound: what the program writes, over and over, each with the ms until the next.
type Order = [address: number, value: number, ms: number];
// Asteroids Deluxe's POKEY gives a voltage also while it is silent, over which MAME cuts the other sounds' peaks off. With one channel's volume held at 4 it is half as high, and nothing is cut off.
const HALF: Order[] = [[0x2c0f, 3, 0], [0x2c01, 0x14, 0]];
const SOUNDS: [name: string, set: string, orders: Order[]][] = [
  ['the loudest explosion', 'asteroid', [[0x3600, 0x3c, 100]]],
  ['a lower explosion', 'asteroid', [[0x3600, 0x74, 100]]],
  ['an explosion lower still, that fades', 'asteroid', [[0x3600, 0xbc, 100], [0x3600, 0xac, 100], [0x3600, 0x9c, 100], [0x3600, 0x8c, 100]]],
  ['the lowest explosion', 'asteroid', [[0x3600, 0xfc, 100]]],
  ['the engine', 'asteroid', [[0x3c03, 0x80, 100]]],
  ['the slow beat', 'asteroid', [[0x3a00, 0x10, 100]]],
  ['the beat, on and off', 'asteroid', [[0x3a00, 0x14, 100], [0x3a00, 4, 100]]],
  ['the large saucer', 'asteroid', [[0x3c02, 0x80, 0], [0x3c00, 0x80, 100]]],
  ['the small saucer', 'asteroid', [[0x3c00, 0x80, 100]]],
  ["the ship's shots", 'asteroid', [[0x3c04, 0x80, 200], [0x3c04, 0, 50]]],
  ["the saucer's shots", 'asteroid', [[0x3c01, 0x80, 250], [0x3c01, 0, 50]]],
  ['the tone for a new ship', 'asteroid', [[0x3c05, 0x80, 100], [0x3c05, 0, 100]]],
  ['all at once', 'asteroid', [[0x3600, 0x28, 0], [0x3c03, 0x80, 0], [0x3a00, 0x18, 0], [0x3c00, 0x80, 0], [0x3c04, 0x80, 150], [0x3c04, 0, 50]]],
  ['an explosion', 'astdelux', [...HALF, [0x3600, 0x2c, 100]]],
  ['the engine', 'astdelux', [...HALF, [0x3c03, 0x80, 100]]],
  ['two tones of the POKEY', 'astdelux', [[0x2c0f, 3, 0], [0x2c00, 60, 0], [0x2c01, 0xa8, 0], [0x2c02, 97, 0], [0x2c03, 0xa4, 100]]],
  ['the engine at full thrust', 'llander', [[0x3c00, 7, 100]]],
  ['the engine at a low thrust', 'llander', [[0x3c00, 2, 100]]],
  ['the explosion', 'llander', [[0x3c00, 0x0f, 100]]],
  ['the two tones, one after the other', 'llander', [[0x3c00, 0x10, 100], [0x3c00, 0x20, 100]]],
];

const soundRun = ([name, set, orders]: (typeof SOUNDS)[number]): BoardRun => ({
  name: `${name}, ${set}`, set, frames: set === 'llander' ? 84 : 125, held: [], sound: { rate: 48000, samples: 3024000 },
  storages: romsOf(901, `        LDA #0
        STA $3e00
again:
${orders.map(([address, value, ms], k) => `        LDA #${value}\n        STA ${address}\n${ms ? `        LDX #${ms}\nwait${k}:  LDY #0\nms${k}:    DEY\n        BNE ms${k}\n        DEX\n        BNE wait${k}\n` : ''}`).join('')}        JMP again
`, ''),
});

const HEARD: Heard[] = [
  [0.26871, 0.0174], [0.17966, 0.0232], [0.0916, 0.0355], [0.18621, 0.0261], [0.09568, 0.0119],
  [0.07697, 0.0225], [0.05555, 0.0216], [0.03214, 0.1402], [0.03211, 0.1737], [0.01699, 0.3316],
  [0.02226, 0.2807], [0.05162, 0.7074], [0.22542, 0.0404], [0.16805, 0.0174], [0.13601, 0.0119],
  [0.27362, 0.1104], [0.09032, 0.0122], [0.0258, 0.0122], [0.53387, 0.0271], [0.00568, 0.8673],
];

export const ASTEROIDS_SOUND: HeardBoard = {
  ...ASTEROIDS, id: 'asteroids-sound-mame', seen: [], rate: 1512000, volt: 32768, heard: HEARD,
  sound: () => ({ first: 0, strobe: 'board.cpu.clock_enable', signals: ['board.level'], mix: ([level]) => level }),
  runs: () => SOUNDS.map(soundRun),
};

export const asteroidsSoundMame = heardCheckOf(ASTEROIDS_SOUND);
