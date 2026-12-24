// What the storages `pages`, `board` and, where a set has no ROM for it, `eeprom` of machines/cave-68000 hold for each game: the 68000's memory map, the
// machine configuration and the driver's initialisation that MAME's cave.cpp gives the game, as cave-68000.ugm lists them.

import type { Game } from '../checks/arcade-boards.ts';

export const KIND = {
  ROM: 1, RAM: 2, SPRITES: 3, LAYER0: 4, LAYER1: 5, LAYER2: 6, SMALL0: 7, SMALL1: 8, SMALL2: 9, REGISTERS0: 10, REGISTERS1: 11, REGISTERS2: 12, VIDEO: 13,
  PALETTE: 14, PALETTE_4K: 15, PALETTE_16K: 16, INPUTS: 17, EEPROM: 18, SOUND: 19, LAMPS: 20, LAYER0_BY_HALVES: 21, OTHER_1K: 22, WORD: 32, MORE: 64,
} as const;
const WRITTEN_ONLY = 128;

type Kind = keyof typeof KIND;
type Page = [first: number, kind: Kind, bytes?: number]; // without the bytes, one page of 16 KiB
type Layer = { colour: number; power: number; bits?: 4 | 6 | 8; small?: true }; // its first colour, the power of 2 of a tile's colours
type Wiring = {
  pages: Page[];
  writtenOnly?: Kind[];
  flags?: number;
  sprites?: [colour: number, power: number];
  layers: Layer[];
  backdrop?: number;
  interrupt: number; // microseconds before the end of a frame
  level?: number;
  out: [word: number, bit: number]; // of the EEPROM
  bits: number;
  written?: number;
  inputs?: number;
  hopper?: 1;
};

const PLAIN = 1, EIGHT = 2, HIGH_FIRST = 4, LATE = 8, ANSWERS = 16, TWO_PARTS = 32, RESTARTS = 64, CAREFUL = 128;
const K64 = 0x10000, K32 = 0x8000;
const NONE = 255;

const rom = (bytes: number): Page => [0, 'ROM', bytes];
const ram = (at: number): Page => [at, 'RAM', K64];
const sprites = (at: number): Page => [at, 'SPRITES', K64];
const layer = (k: 0 | 1 | 2, at: number, registers: number): Page[] => [[at, `LAYER${k}`, K32], [registers, `REGISTERS${k}`]];
const small = (at: number, bytes: number, registers: number): Page[] => [[at, 'SMALL2', bytes], [registers, 'REGISTERS2']];
const palette = (at: number): Page => [at, 'PALETTE', K64];

const eight: Layer = { colour: 0x4000, power: 8, bits: 8 };
const four: Layer = { colour: 0x400, power: 4 };
const CAVE = { out: [1, 11] as [number, number], bits: 9 };

const espradeMap = (inputs: number): Page[] => [
  rom(0x100000), ram(0x100000), [0x300000, 'SOUND'], sprites(0x400000), ...layer(0, 0x500000, 0x900000), ...layer(1, 0x600000, 0xa00000), ...layer(2, 0x700000, 0xb00000),
  [0x800000, 'VIDEO'], palette(0xc00000), [inputs, 'INPUTS'],
];
const korokoro = (video: number, work: number): Wiring => ({
  pages: [rom(0x80000), [0x100000, 'LAYER0', K32], [0x140000, 'REGISTERS0'], [0x180000, 'SPRITES', K32], [video, 'VIDEO'], [0x200000, 'PALETTE', K32], [0x240000, 'SOUND'], [0x280000, 'INPUTS'], ram(work)],
  writtenOnly: ['LAYER0', 'REGISTERS0', 'SPRITES', 'PALETTE', 'SOUND'], flags: TWO_PARTS, sprites: [0x3c00, 4], layers: [four], interrupt: 2000, level: 2, out: [1, 12], bits: 12, written: 5,
});
const medal = (at: { layer: number; video: number; palette: number; inputs: number }, more: Page[] = [], hopper?: 1): Wiring => ({
  pages: [
    rom(0x80000), ram(0x100000), sprites(0x200000), [0x300000, 'LAYER0', K32], [at.layer, 'REGISTERS0'], [at.video, 'VIDEO'], palette(at.palette), [at.inputs, 'INPUTS'],
    [0x800000, 'SOUND'], [0xc00000, 'LAMPS'], [0xe00000, 'EEPROM'], ...more,
  ],
  writtenOnly: ['REGISTERS0'], flags: LATE, sprites: [0, 8], layers: [eight], interrupt: 17376, out: [0, 3], bits: 3, hopper,
});
const pacslot = { layer: 0x500000, video: 0x400000, palette: 0x600000, inputs: 0x700000 };

const MAPS: Record<string, Wiring> = {
  dfeveron: {
    pages: [
      rom(0x100000), ram(0x100000), [0x300000, 'SOUND'], sprites(0x400000), ...layer(0, 0x500000, 0x900000), ...layer(1, 0x600000, 0xa00000), [0x708000, 'PALETTE_4K'], [0x710000, 'OTHER_1K'],
      [0x800000, 'VIDEO'], [0xb00000, 'INPUTS'], [0xc00000, 'EEPROM'],
    ],
    layers: [four, four], backdrop: 0x3f0, interrupt: 100, ...CAVE,
  },
  ddonpach: {
    pages: [
      rom(0x100000), ram(0x100000), [0x300000, 'SOUND'], sprites(0x400000), ...layer(0, 0x500000, 0x900000), ...layer(1, 0x600000, 0xa00000), ...small(0x700000, K64, 0xb00000),
      [0x800000, 'VIDEO'], palette(0xc00000), [0xd00000, 'INPUTS'], [0xe00000, 'EEPROM'],
    ],
    flags: PLAIN | HIGH_FIRST, sprites: [0, 8], layers: [{ colour: 0x4000, power: 8 }, { colour: 0x4000, power: 8 }, { ...eight, small: true }], interrupt: 90, ...CAVE,
  },
  donpachi: {
    pages: [
      rom(0x80000), ram(0x100000), ...layer(1, 0x200000, 0x600000), ...layer(0, 0x300000, 0x700000), ...small(0x400000, K32, 0x800000), sprites(0x500000),
      [0x900000, 'VIDEO'], [0xa08000, 'PALETTE_4K'], [0xb00000, 'SOUND'], [0xc00000, 'INPUTS'], [0xd00000, 'EEPROM'],
    ],
    flags: PLAIN | HIGH_FIRST, layers: [four, four, { ...four, small: true }], interrupt: 90, ...CAVE,
  },
  esprade: { pages: [...espradeMap(0xd00000), [0xe00000, 'EEPROM']], flags: EIGHT, sprites: [0, 8], layers: [eight, eight, eight], interrupt: 2000, ...CAVE },
  gaia: {
    pages: [...espradeMap(0xd00000), [0x508000, 'MORE', K32], [0x608000, 'MORE', K32], [0x708000, 'MORE', K32]],
    sprites: [0, 8], layers: [eight, eight, eight], interrupt: 2000, out: [3, 0], bits: 0, inputs: 8,
  },
  guwange: {
    pages: [
      rom(0x100000), ram(0x200000), [0x300000, 'VIDEO'], sprites(0x400000), ...layer(0, 0x500000, 0x900000), ...layer(1, 0x600000, 0xa00000), ...layer(2, 0x700000, 0xb00000),
      [0x800000, 'SOUND'], palette(0xc00000), [0xd00000, 'INPUTS'],
    ],
    flags: EIGHT, sprites: [0, 8], layers: [eight, eight, eight], interrupt: 2000, out: [1, 7], bits: 5, written: 8, inputs: 8,
  },
  uopoko: {
    pages: [
      rom(0x100000), ram(0x100000), [0x300000, 'SOUND'], sprites(0x400000), ...layer(0, 0x500000, 0x700000), [0x600000, 'VIDEO'], palette(0x800000), [0x900000, 'INPUTS'], [0xa00000, 'EEPROM'],
    ],
    sprites: [0, 8], layers: [eight], backdrop: 0x3f00, interrupt: 2000, ...CAVE,
  },
  korokoro: korokoro(0x1c0000, 0x300000),
  crusherm: korokoro(0x300000, 0x340000),
  jumbogod: medal(pacslot, [[0x900000, 'SOUND']]),
  pacslot: medal(pacslot, [], 1),
  paceight: medal({ layer: 0x600000, video: 0x700000, palette: 0x400000, inputs: 0x500000 }, [], 1),
  paccarn: medal({ layer: 0x600000, video: 0x700000, palette: 0x500000, inputs: 0x400000 }, [], 1),
  tekkencw: medal({ layer: 0x500000, video: 0x700000, palette: 0x600000, inputs: 0x400000 }, [], 1),
  tekkenbs: medal({ layer: 0x500000, video: 0x700000, palette: 0x400000, inputs: 0x600000 }, [], 1),
  tjumpman: medal({ layer: 0x400000, video: 0x700000, palette: 0x500000, inputs: 0x600000 }, [[0x304000, 'LAYER0_BY_HALVES']], 1),
  hotdogst: {
    pages: [
      rom(0x100000), ram(0x300000), [0x408000, 'PALETTE_4K'], ...layer(0, 0x880000, 0xb00000), ...layer(1, 0x900000, 0xb80000), ...layer(2, 0x980000, 0xc00000),
      [0xa80000, 'VIDEO'], [0xc80000, 'INPUTS'], [0xd00000, 'EEPROM'], sprites(0xf00000),
    ],
    layers: [{ colour: 0, power: 4 }, { colour: 0, power: 4 }, { colour: 0, power: 4 }], interrupt: 2000, ...CAVE,
  },
  metmqstr: {
    pages: [
      rom(0x80000), [0x100000, 'ROM', 0x80000], [0x200000, 'ROM', 0x80000], [0x408000, 'PALETTE_4K'], ...layer(2, 0x880000, 0xb00000), [0x888000, 'MORE', K32], ...layer(1, 0x900000, 0xb80000), [0x908000, 'MORE', K32],
      ...layer(0, 0x980000, 0xc00000), [0x988000, 'MORE', K32], [0xa80000, 'VIDEO'], [0xc80000, 'INPUTS'], [0xd00000, 'EEPROM'], sprites(0xf00000),
    ],
    flags: LATE | ANSWERS, layers: [four, four, four], interrupt: 17376, out: [1, 11], bits: 9 | CAREFUL,
  },
  sailormn: { // Air Gallet
    pages: [
      rom(0x80000), ram(0x100000), [0x110000, 'WORD'], [0x200000, 'ROM', 0x200000], [0x400000, 'MORE', K32], [0x408000, 'PALETTE_16K'], [0x40c000, 'MORE'], [0x410000, 'WORD'], sprites(0x500000), [0x510000, 'WORD'],
      [0x600000, 'INPUTS'], [0x700000, 'EEPROM'], ...layer(0, 0x800000, 0xa00000), ...layer(1, 0x880000, 0xa80000), ...layer(2, 0x900000, 0xb00000), [0x908000, 'WORD'], [0xb80000, 'VIDEO'],
    ],
    flags: ANSWERS | RESTARTS, layers: [four, { ...four, colour: 0x800 }, { colour: 0xc00, power: 6, bits: 6 }], interrupt: 100, ...CAVE,
  },
};

const power = (n: number): number => Math.ceil(Math.log2(n));

export function caveData(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const map = MAPS[g.machine];
  const pages = new Uint8Array(1024);
  let more = 0, word = 0;
  for (const [first, kind, bytes = 0x4000] of map.pages) {
    for (let k = 0; k < bytes / 0x4000; k++) {
      pages[(first >> 14) + k] = (kind === 'MORE' ? KIND.MORE + more++ : kind === 'WORD' ? KIND.WORD + word++ : KIND[kind]) | (map.writtenOnly?.includes(kind) ? WRITTEN_ONLY : 0);
    }
  }
  const flags = map.flags ?? 0;
  const [colour, colours] = map.sprites ?? [0, 4];
  const [first] = map.layers;
  const backdrop = map.backdrop ?? first.colour + (0x3f << first.power);
  const layers = [0, 1, 2].flatMap((k) => {
    const l = map.layers[k];
    if (!l) return [3, 0, 0, 0];
    const bits = l.bits ?? 4;
    return [(bits === 8 ? 1 : bits === 6 ? 2 : 0) + (l.small ? 4 : 0), l.power, l.colour >> 8, bits === 6 ? 16 : power(regions.get(`layer${k}`)! / (8 * bits))];
  });
  const chosen = (tag: string): number => { // of an MSM6295's ROM
    const bytes = regions.get(tag) ?? 0;
    return g.machine === 'donpachi' ? (bytes - 0x40000) / 0x10000 : bytes === 0 ? 0 : bytes / 0x20000 - 1;
  };
  const board = Uint8Array.from([
    flags, colour >> 8, colours, power(regions.get('sprites0')! * (flags & EIGHT ? 1 : 2)), backdrop & 0xff, backdrop >> 8, map.interrupt & 0xff, map.interrupt >> 8, ...layers,
    16 * map.out[0] + map.out[1], map.bits, map.written ?? NONE, map.inputs ?? 0, map.hopper ?? 0, map.level ?? 1, (regions.get('audiocpu') ?? 0x4000) / 0x4000 - 1, chosen('oki1'), chosen('oki2'), 0, 0, 0,
  ]);
  return { pages, board, ...(regions.has('eeprom') ? {} : { eeprom: new Uint8Array(128).fill(0xff) }) };
}
