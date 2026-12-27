// What the storage `logic` of machines/galaxian-board holds for each game: the memory maps, latches and circuits of the
// picture that MAME's galaxian.cpp gives the game's machine configuration and its init function, as galaxian.ugm lists them.

import type { Game } from '../checks/arcade-boards.ts';

const ROM = 1, RAM_1K = 2, RAM_2K = 3, TILES = 4, OBJECTS = 5, IN0 = 6, IN1 = 7, IN2 = 8, LATCH = 9, PITCH = 10, PPI0 = 11, PPI1 = 12, BOTH_PPIS = 13, BOTH_PPIS_HIGH = 14;
const F = { none: 0, irq: 1, stars: 2, flipX: 3, flipY: 4, bank0: 5, bank1: 6, bank2: 7, blue: 8, red: 9, green: 10 };
const LFO = [12, 13, 14, 15];
const SOUND = [16, 17, 18, 19, 20, 21, 22, 23];

type Wiring = { pages: [first: number, kinds: number[]][]; latches: number[][]; latchBit?: number; ppiBit?: number };

const ENABLES = [F.none, F.irq, F.none, F.none, F.stars, F.none, F.flipX, F.flipY];
const konami = { pages: [[0, Array(16).fill(ROM)], ...[0x8000, 0xc000].map((at): [number, number[]] => [at, [RAM_2K, TILES, OBJECTS, PPI0, PPI1, LATCH]])] as Wiring['pages'], latches: [[F.none, F.irq, F.none, F.blue, F.stars, F.none, F.flipX, F.flipY]] };

const MAPS: Record<string, Wiring> = {
  galaxian: { pages: [[0, Array(8).fill(ROM)], [0x4000, [RAM_1K, 0, TILES, OBJECTS, IN0, IN1, IN2, PITCH]]], latches: [[0, 0, 0, 0, ...LFO], SOUND, ENABLES] },
  pisces: { pages: [[0, Array(8).fill(ROM)], [0x4000, [RAM_1K, 0, TILES, OBJECTS, IN0, IN1, IN2, PITCH]]], latches: [[0, 0, F.bank0, 0, ...LFO], SOUND, ENABLES] },
  mooncrst: {
    pages: [[0, Array(8).fill(ROM)], [0x8000, [RAM_1K, 0, TILES, OBJECTS, IN0, IN1, IN2, PITCH]]],
    latches: [[F.bank0, F.bank1, F.bank2, 0, ...LFO], SOUND, [F.irq, F.none, F.none, F.none, F.stars, F.none, F.flipX, F.flipY]],
  },
  scobra: konami,
  theend: { pages: [[0, Array(8).fill(ROM)], [0x4000, [RAM_2K, TILES, OBJECTS]], [0x6800, [LATCH]], [0x8000, Array(16).fill(BOTH_PPIS)]], latches: konami.latches },
  turtles: {
    pages: [[0, Array(16).fill(ROM)], ...[0x8000, 0xc000].map((at): [number, number[]] => [at, [RAM_2K, 0, TILES, OBJECTS, LATCH, 0, PPI0, PPI1]])],
    latches: [[F.red, F.irq, F.flipY, F.flipX, F.green, F.blue, F.none, F.none]], latchBit: 3, ppiBit: 4,
  },
};
MAPS.frogger = {
  pages: [[0, Array(8).fill(ROM)], [0x8000, [RAM_2K]], [0xa800, [TILES, OBJECTS, LATCH]], [0xc000, Array(8).fill(BOTH_PPIS_HIGH)]],
  latches: [[F.none, F.none, F.irq, F.flipY, F.flipX, F.none, F.none, F.none]], latchBit: 2, ppiBit: 1,
};
MAPS.eagle = MAPS.mooncrst;
MAPS.scramble = MAPS.theend;

// The shots, the background and the graphics' numbers (logic bytes 58, 59, 60).
const PICTURE: Record<string, [number, number, number]> = {
  init_galaxian: [0, 0, 0], init_nolock: [0, 0, 0], init_azurian: [1, 0, 0], init_mooncrsu: [0, 0, 1], init_pisces: [0, 0, 2],
  init_scobra: [1, 1, 0], init_calipso: [1, 1, 3], init_turtles: [0, 2, 0],
  init_theend: [2, 0, 0], init_scramble: [1, 1, 0], init_atlantis: [1, 1, 0], init_quaak: [0, 3, 4], init_frogger: [0, 3, 28],
};

// Logic byte 63: the mixer, or on Konami's boards the check chip, whose answer the input descriptions of The End and
// Scramble have in IN2 too.
const last = (g: Game): number => (g.machine === 'mooncrst' || g.machine === 'eagle' ? 1 : MAPS[g.machine] !== MAPS.theend ? 0 : ['theend', 'scramble'].includes(g.input) ? 2 : 1);

export function galaxianData(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const map = MAPS[g.machine];
  const logic = new Uint8Array(64);
  for (const [first, kinds] of map.pages) logic.set(kinds, first / 2048);
  map.latches.forEach((outputs, k) => logic.set(outputs, 32 + 8 * k));
  logic.set([map.latchBit ?? 0, map.ppiBit ?? 0, ...PICTURE[g.init], g.machine === 'eagle' ? 1 : 0, regions.get('gfx1')! / 512, last(g)], 56);
  return { logic };
}
