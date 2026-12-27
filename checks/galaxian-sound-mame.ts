// The sounds of Galaxian's boards (galaxian_sound of machines/galaxian-board) against MAME's, as checks/heard-mame.ts compares sounds. The Z80 starts a sound at power-on, or starts it and stops it at once.

import { assembleZ80 } from './z80asm.ts';
import { GALAXIAN } from './galaxian-mame.ts';
import { heardCheckOf, type Heard, type HeardBoard } from './heard-mame.ts';
import { extent, setOf, type BoardRun } from './mame-board.ts';
import type { Sets } from '../web/sets.ts';

const FRAMES = 122;

// What MAME gives for each sound.
const HEARD: Heard[] = [
  [0.05118, 0.4465], [0.0859, 1.1141], [0.20857, 0.4548], [0.05776, 0.0363], [0.05391, 0.0454], [0.04633, 0.0603], [0.09284, 0.0456],
  [0.05032, 0.0443], [0.20953, 0.0564], [0.08153, 0.0563], [0.09078, 0.0563], [0.13448, 1.4073], [0.02797, 1.0215], [0.03625, 0.9626],
];

export const GALAXIAN_SOUND: HeardBoard = {
  ...GALAXIAN, id: 'galaxian-sound-mame', seen: [], volt: 16384, heard: HEARD,
  sound: () => ({ first: 0, strobe: 'voice.strobe', signals: ['voice.level'], mix: ([level]) => level }),
  runs: (all) => SOUNDS.map(([name, set, writes]) => soundRun(all, name, set, writes)),
};

// Each sound: the writes that make it, in order, each [the output, or 'pitch' or 'speed', the value].
const SOUNDS: [name: string, set: string, writes: [string | number, number][]][] = [
  ['a note', 'galaxian', [['pitch', 0x23]]],
  ['a high note, both volumes up', 'galaxian', [['pitch', 0xeb], [6, 1], [7, 1]]],
  ['a note, both volumes up, Moon Cresta', 'mooncrstuu', [['pitch', 0x92], [6, 1], [7, 1]]],
  ['the background\'s first timer', 'galaxian', [[0, 1]]],
  ['the background\'s second timer', 'galaxian', [['speed', 3], [1, 1]]],
  ['the background\'s third timer', 'galaxian', [['speed', 9], [2, 1]]],
  ['the background', 'galaxian', [['speed', 5], [0, 1], [1, 1], [2, 1]]],
  ['the background, Moon Cresta', 'mooncrstuu', [['speed', 0], [0, 1], [1, 1], [2, 1]]],
  ['a hit held', 'galaxian', [[3, 1]]],
  ['a hit', 'galaxian', [[3, 1], [3, 0]]],
  ['a hit, Moon Cresta', 'mooncrstuu', [[3, 1], [3, 0]]],
  ['a shot held', 'galaxian', [[5, 1]]],
  ['a shot', 'galaxian', [[5, 1], [5, 0]]],
  ['a shot, Moon Cresta', 'mooncrstuu', [[5, 1], [5, 0]]],
];

function soundRun(all: Sets, name: string, set: string, writes: [string | number, number][]): BoardRun {
  const base = set === 'galaxian' ? 0x6000 : 0xa000;
  const each = writes.flatMap(([to, value]): [number, number][] => (
    to === 'pitch' ? [[0x1800, value]] : to === 'speed' ? [0, 1, 2, 3].map((b) => [4 + b, (value >> b) & 1]) : [[0x800 + Number(to), value]]));
  const code = [[0x1800, 0xff], ...each].map(([at, value], k) => `
        ld a, ${value}
        ld (${base + at}), a
        ld b, 0
wait${k}  djnz wait${k}`).join('');
  const rom = new Uint8Array(extent(setOf(all, set), 'maincpu'));
  rom.set(assembleZ80(new Map([['p.asm', `        org 0${code}
stay    ld a, (${base + 0x1800})
        jr stay
`]]), 'p.asm').memory.slice(0, 0x400));
  return { name, set, storages: { maincpu: rom }, frames: FRAMES, held: [], sound: { rate: 192000, samples: 384000 } };
}

export const galaxianSoundMame = heardCheckOf(GALAXIAN_SOUND);
