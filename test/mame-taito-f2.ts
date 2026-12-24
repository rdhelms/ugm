// What the storages `pages`, `inputs` and `board` of machines/taito-f2 hold for each game: the 68000's memory map and the
// machine configuration that MAME's taito_f2.cpp gives the game, and the constants of its VIDEO_START in
// taito_f2_v.cpp, as taito-f2.ugm lists them.

import type { Game } from '../checks/arcade-boards.ts';

const K = {
  ROM: 1, RAM: 2, SPRITES: 3, TILE_RAM: 4, TILE_REGISTERS: 5, PALETTE: 6, PALETTE_CHIP: 7, SOUND_HIGH: 8, SOUND_LOW: 9, ORDER_LOW: 10, ORDER_HIGH: 11,
  BANKS: 12, KOSHIEN_BANKS: 13, SPRITE_MORE: 14, EXTRA: 15, TURNED: 16, TE7750: 17, INPUTS: 32,
} as const;
const DSWA = 1, DSWB = 2, IN0 = 3, IN1 = 4, IN2 = 5, IN3 = 6, IN4 = 7, ONES = 8, COINS = 9, COINS_EITHER = 10;

type Kind = Exclude<keyof typeof K, 'INPUTS'>;
type Page = [first: number, kind: Kind, last?: number]; // byte addresses; without the last, one page of 16 KiB
type Wiring = {
  pages: Page[];
  inputs: [at: number, words: number[], every?: true][]; // every: each word of the 16 bytes is the first
  number?: 1 | 2 | 3; // how a sprite is numbered
  left: [number, number]; // of the sprites, and with the picture turned
  late?: number; // how late the sprites are
  order: 0 | 1 | 2 | 3 | 4;
  colours?: 1 | 2 | 3;
  flags?: number;
  scn?: [number, number, number];
  turned?: [number, number];
};

const span = (first: number, bytes: number, kind: Kind): Page => [first, kind, first + bytes - 1];
const rom = (bytes: number): Page => span(0, bytes, 'ROM');
const ram = (at: number): Page => span(at, 0x10000, 'RAM');
const tiles = (at: number): Page[] => [span(at, 0x10000, 'TILE_RAM'), [at + 0x20000, 'TILE_REGISTERS']];
const sprites = (at: number): Page => span(at, 0x10000, 'SPRITES');
const IOC = [DSWA, DSWB, IN0, IN1, COINS, ONES, ONES, IN2]; // Taito's chip TC0220IOC
const NIO = [DSWA, DSWB, IN0, IN1, COINS_EITHER, ONES, ONES, IN2]; // and TC0510NIO
const NIO_SWAPPED = NIO.map((_, i) => NIO[i ^ 1]);
const ONE_BIT = 1, SIX_BITS = 2, GRW = 8;
const DELAYED = 0x11;

const MAPS: Record<string, Wiring> = {
  finalb: {
    pages: [rom(0x40000), ram(0x100000), [0x200000, 'PALETTE_CHIP'], [0x320000, 'SOUND_LOW'], ...tiles(0x800000), sprites(0x900000)],
    inputs: [[0x300000, IOC]], left: [1, 1], late: DELAYED, order: 0, colours: 3, flags: SIX_BITS, scn: [1, 0, 0],
  },
  dondokod: {
    pages: [rom(0x80000), ram(0x100000), [0x200000, 'PALETTE'], [0x320000, 'SOUND_HIGH'], ...tiles(0x800000), sprites(0x900000), [0xa00000, 'TURNED'], [0xb00000, 'ORDER_LOW']],
    inputs: [[0x300000, IOC]], left: [3, 3], late: DELAYED, order: 4, turned: [-16, 0],
  },
  qtorimon: {
    pages: [rom(0x80000), ram(0x100000), [0x200000, 'PALETTE_CHIP'], [0x600000, 'SOUND_HIGH'], ...tiles(0x800000), sprites(0x900000)],
    inputs: [[0x500000, IOC]], left: [0, 0], late: DELAYED, order: 0, colours: 3, flags: ONE_BIT, scn: [0, 0, 0],
  },
  liquidk: {
    pages: [rom(0x80000), ram(0x100000), [0x200000, 'PALETTE'], [0x320000, 'SOUND_LOW'], ...tiles(0x800000), sprites(0x900000), [0xb00000, 'ORDER_LOW']],
    inputs: [[0x300000, IOC]], left: [3, 3], late: DELAYED, order: 3,
  },
  quizhq: {
    pages: [rom(0xc0000), ram(0x100000), [0x200000, 'PALETTE_CHIP'], [0x600000, 'SOUND_LOW'], ...tiles(0x800000), sprites(0x900000)],
    inputs: [[0x500000, [DSWB, IN0]], [0x580000, [DSWA, IN1, IN2]]], left: [0, 0], late: DELAYED, order: 0, colours: 3, flags: ONE_BIT, scn: [0, 0, 0],
  },
  ssi: {
    pages: [rom(0x80000), ram(0x200000), [0x300000, 'PALETTE'], [0x400000, 'SOUND_HIGH'], ...tiles(0x600000), sprites(0x800000)],
    inputs: [[0x100000, NIO]], left: [3, 3], late: 0x13, order: 1,
  },
  gunfront: {
    pages: [rom(0xc0000), ram(0x100000), [0x200000, 'PALETTE'], [0x320000, 'SOUND_HIGH'], ...tiles(0x800000), sprites(0x900000), [0xb00000, 'ORDER_LOW']],
    inputs: [[0x300000, NIO_SWAPPED]], left: [3, 3], late: DELAYED, order: 3,
  },
  growl: {
    pages: [rom(0x100000), ram(0x100000), [0x200000, 'PALETTE'], [0x400000, 'SOUND_HIGH'], [0x500000, 'BANKS'], ...tiles(0x800000), sprites(0x900000), [0xb00000, 'ORDER_LOW']],
    inputs: [[0x300000, [DSWA, DSWB]], [0x320000, [IN0, IN1, IN2]], [0x508000, [IN3], true], [0x50c000, [IN4], true]], left: [3, 3], order: 3, colours: 2,
  },
  koshien: {
    pages: [rom(0x100000), ram(0x100000), [0x200000, 'PALETTE'], [0x320000, 'SOUND_HIGH'], ...tiles(0x800000), sprites(0x900000), [0xa20000, 'KOSHIEN_BANKS'], [0xb00000, 'ORDER_HIGH']],
    inputs: [[0x300000, NIO]], left: [1, -1], order: 3, colours: 2, scn: [1, 2, 0],
  },
  yuyugogo: {
    pages: [rom(0x40000), [0x400000, 'SOUND_HIGH'], ...tiles(0x800000), sprites(0x900000), [0xa00000, 'PALETTE'], span(0xb00000, 0x14000, 'RAM'), [0xc00000, 'SPRITE_MORE'], span(0xd00000, 0x100000, 'EXTRA')],
    inputs: [[0x200000, NIO]], number: 1, left: [3, 3], order: 2, flags: ONE_BIT,
  },
  ninjak: {
    pages: [rom(0x80000), ram(0x100000), [0x200000, 'PALETTE'], [0x300000, 'TE7750'], [0x400000, 'SOUND_HIGH'], [0x600000, 'BANKS'], ...tiles(0x800000), sprites(0x900000), [0xb00000, 'ORDER_LOW']],
    inputs: [], left: [0, 0], order: 3, scn: [1, 0, 0],
  },
  solfigtr: {
    pages: [rom(0x80000), ram(0x100000), [0x200000, 'PALETTE'], [0x400000, 'SOUND_HIGH'], [0x500000, 'BANKS'], ...tiles(0x800000), sprites(0x900000), [0xb00000, 'ORDER_LOW']],
    inputs: [[0x300000, [DSWA, DSWB]], [0x320000, [IN0, IN1, IN2]]], left: [3, -3], order: 3, scn: [3, 6, 6],
  },
  qzquest: {
    pages: [rom(0x180000), [0x300000, 'SOUND_LOW'], [0x400000, 'PALETTE'], ram(0x500000), sprites(0x600000), ...tiles(0x700000)],
    inputs: [[0x200000, NIO]], left: [0, 0], late: DELAYED, order: 0, colours: 1, scn: [0, 0, 0],
  },
  pulirula: {
    pages: [rom(0xc0000), [0x200000, 'SOUND_HIGH'], ram(0x300000), [0x400000, 'TURNED'], [0x600000, 'SPRITE_MORE'], [0x700000, 'PALETTE'], ...tiles(0x800000), sprites(0x900000), [0xa00000, 'ORDER_HIGH']],
    inputs: [[0xb00000, NIO]], number: 2, left: [3, 3], order: 4, colours: 1, flags: GRW, turned: [-10, 16],
  },
  qzchikyu: {
    pages: [rom(0x180000), [0x300000, 'SOUND_LOW'], [0x400000, 'PALETTE'], ram(0x500000), sprites(0x600000), ...tiles(0x700000)],
    inputs: [[0x200000, NIO]], left: [0, 4], late: 0xf3, order: 0, colours: 1, scn: [0, -4, -11],
  },
  dinorex: {
    pages: [rom(0x300000), [0x400000, 'SPRITE_MORE'], [0x500000, 'PALETTE'], ram(0x600000), [0x700000, 'ORDER_LOW'], sprites(0x800000), ...tiles(0x900000), [0xa00000, 'SOUND_HIGH']],
    inputs: [[0x300000, NIO]], number: 3, left: [3, 3], order: 3, colours: 2,
  },
  qjinsei: {
    pages: [rom(0x200000), [0x200000, 'SOUND_HIGH'], ram(0x300000), [0x600000, 'SPRITE_MORE'], [0x700000, 'PALETTE'], ...tiles(0x800000), sprites(0x900000), [0xa00000, 'ORDER_LOW']],
    inputs: [[0xb00000, NIO]], number: 3, left: [3, 3], order: 3, colours: 2,
  },
  qcrayon: {
    pages: [rom(0x80000), ram(0x100000), span(0x300000, 0x100000, 'EXTRA'), [0x500000, 'SOUND_HIGH'], [0x600000, 'SPRITE_MORE'], [0x700000, 'PALETTE'], sprites(0x800000), ...tiles(0x900000), [0xb00000, 'ORDER_LOW']],
    inputs: [[0xa00000, NIO]], number: 3, left: [3, 3], order: 3, colours: 2,
  },
  qcrayon2: {
    pages: [rom(0x80000), ram(0x200000), [0x300000, 'PALETTE'], sprites(0x400000), ...tiles(0x500000), span(0x600000, 0x80000, 'EXTRA'), [0x900000, 'ORDER_LOW'], [0xa00000, 'SOUND_HIGH'], [0xb00000, 'SPRITE_MORE']],
    inputs: [[0x700000, NIO]], number: 3, left: [3, 3], order: 3, colours: 2,
  },
};

export function taitoF2Data(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const map = MAPS[g.machine];
  const pages = new Uint8Array(1024), inputs = new Uint8Array(64);
  for (const [first, kind, last = first] of map.pages) pages.fill(K[kind], first >> 14, (last >> 14) + 1);
  map.inputs.forEach(([at, words, every], g) => {
    pages[at >> 14] = K.INPUTS + g;
    for (let i = 0; i < 8; i++) inputs[8 * g + i] = every ? words[0] : words[i] ?? 0;
  });
  const flags = (map.flags ?? 0) | (regions.has('ymsnd:adpcmb') ? 0 : 4);
  const [x, turned, characters] = map.scn ?? [3, 0, 0];
  const board = [
    map.number ?? 0, ...map.left, map.late ?? 0, map.order, map.colours ?? 0, flags, x, turned, characters, ...(map.turned ?? [0, 0]),
    Math.log2(regions.get('tc0100scn_1')! / (flags & ONE_BIT ? 8 : 32)), regions.get('sprites')! / 0x8000 - 1, regions.get('audiocpu')! / 0x4000 - 1, 0,
  ];
  return { pages, inputs, board: Uint8Array.from(board, (v) => v & 0xff) };
}
