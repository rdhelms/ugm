// What the storages `pages`, `ports` and `board` of machines/toaplan1 hold for each game: the memory maps of the 68000 and
// the Z80 and the frame of the machine configuration that MAME's toaplan1.cpp gives the game, as toaplan1.ugm lists them.

import type { Game } from '../checks/arcade-boards.ts';

const K = { ROM: 1, RAM: 2, SPRITES: 3, TILE_CHIP: 4, INTERRUPT: 5, PALETTES: 6, SHARED: 7, SPRITE_CHIP: 8, OFFSETS: 9, RESET: 10 } as const;
const P1 = 1, P2 = 2, SYSTEM = 3, DSWA = 4, DSWB = 5, TJUMP = 6, FM = 7;
const RALLY = 1, RESET_INSTRUCTION = 4;

type Kind = keyof typeof K;
type Wiring = {
  pages: [first: number, last: number, kind: Kind][]; // byte addresses
  ports: Record<number, number>;
  lines: number;
  first?: number;
  flags?: number;
};

// The four pages that every map has after its own base, and the YM3812's two ports.
const chips = (interrupt: number, shared: number, tiles: number, offsets: number): Wiring['pages'] => [
  [interrupt, interrupt + 0x3fff, 'INTERRUPT'], [interrupt + 0x4000, interrupt + 0x7fff, 'PALETTES'], [shared, shared + 0x3fff, 'SHARED'],
  [tiles, tiles + 0x3fff, 'TILE_CHIP'], [offsets, offsets + 0x3fff, 'OFFSETS'],
];
const TRUXTON_PORTS = { 0x00: P1, 0x10: P2, 0x20: SYSTEM, 0x40: DSWA, 0x50: DSWB, 0x60: FM, 0x61: FM };
const ZEROWING_PORTS = { 0x00: P1, 0x08: P2, 0x20: DSWA, 0x28: DSWB, 0x80: SYSTEM, 0x88: TJUMP, 0xa8: FM, 0xa9: FM };
const ZEROWING_CHIPS: Wiring['pages'] = [[0x80000, 0x87fff, 'RAM'], ...chips(0x400000, 0x440000, 0x480000, 0xc0000), [0x4c0000, 0x4c3fff, 'SPRITE_CHIP']];

const MAPS: Record<string, Wiring> = {
  rallybik: {
    pages: [[0, 0xffff, 'ROM'], [0x40000, 0x7ffff, 'ROM'], [0x80000, 0x83fff, 'RAM'], [0xc0000, 0xc3fff, 'SPRITES'], ...chips(0x140000, 0x180000, 0x100000, 0x1c0000), [0x1c8000, 0x1cbfff, 'RESET']],
    ports: TRUXTON_PORTS, lines: 282, flags: RALLY,
  },
  truxton: {
    pages: [[0, 0x3ffff, 'ROM'], [0x80000, 0x83fff, 'RAM'], [0xc0000, 0xc3fff, 'SPRITE_CHIP'], ...chips(0x140000, 0x180000, 0x100000, 0x1c0000), [0x1d0000, 0x1d3fff, 'RESET']],
    ports: { ...TRUXTON_PORTS, 0x70: TJUMP }, lines: 270,
  },
  hellfire: {
    pages: [[0, 0x3ffff, 'ROM'], [0x40000, 0x47fff, 'RAM'], ...chips(0x80000, 0xc0000, 0x100000, 0x180000), [0x140000, 0x143fff, 'SPRITE_CHIP']],
    ports: { 0x00: DSWA, 0x10: DSWB, 0x20: TJUMP, 0x40: P1, 0x50: P2, 0x60: SYSTEM, 0x70: FM, 0x71: FM }, lines: 270, first: 16,
  },
  zerowing: { pages: [[0, 0xffff, 'ROM'], [0x40000, 0x7ffff, 'ROM'], ...ZEROWING_CHIPS], ports: ZEROWING_PORTS, lines: 270, first: 16, flags: RESET_INSTRUCTION },
  outzone: {
    pages: [[0, 0x3ffff, 'ROM'], [0x240000, 0x243fff, 'RAM'], ...chips(0x300000, 0x140000, 0x200000, 0x340000), [0x100000, 0x103fff, 'SPRITE_CHIP']],
    ports: { 0x00: FM, 0x01: FM, 0x08: DSWA, 0x0c: DSWB, 0x10: SYSTEM, 0x14: P1, 0x18: P2, 0x1c: TJUMP }, lines: 282, flags: RESET_INSTRUCTION,
  },
  outzonecv: { pages: [[0, 0x3ffff, 'ROM'], ...ZEROWING_CHIPS], ports: ZEROWING_PORTS, lines: 270, flags: RESET_INSTRUCTION },
};

export function toaplan1Data(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const map = MAPS[g.machine];
  const pages = new Uint8Array(1024), ports = new Uint8Array(256);
  for (const [first, last, kind] of map.pages) pages.fill(K[kind], first >> 14, (last + 1) >> 14);
  for (const [port, kind] of Object.entries(map.ports)) ports[Number(port)] = kind;
  return { pages, ports, board: Uint8Array.of(map.lines - 256, map.first ?? 0, (map.flags ?? 0) | (regions.get('gfx1') === 0x100000 ? 2 : 0), 0) };
}
