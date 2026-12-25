// What the storages `pages` and `board` of machines/namco-8bit hold for each game: the processors' memory maps of the machine configuration that MAME's pacland.cpp,
// skykid.cpp, baraduke.cpp and namcos86.cpp give the game, by the numbers that namco-8bit.ugm lists, and the sizes of its ROMs.

import type { Game } from '../checks/arcade-boards.ts';

export const NAMCO_8BIT_PAGE = 0x800;
const NOTHING = 63, LAYERS = 0, SPRITES = 8, CHARACTERS = 12, OWN = 13, WAVES_AND = 16, SUBPROGRAM = 32, ROM = 48, WINDOW = 49, WAVES = 50, YM_AND_CONTROLS = 51, CONTROLS = 52;
const POSITIONS_0 = 53, LETS = 54, STOPS = 55, TURNS = 56, CHOOSES = 57, POSITIONS_1 = 58, ORDER = 59, MCU_LETS = 60, ENDS = 61, ENDS_AT_400 = 62, HALF = 64, POSITIONS = 65, BEHIND = 66, SECOND_BANK = 67, EXPANSION = 68;

type Range = [first: number, bytes: number, what: number]; // the pages of RAM and of the subprogram count on
type Map = { read: Range[]; written: Range[] };
const both = (ranges: Range[], read: Range[], written: Range[]): Map => ({ read: [...ranges, ...read], written: [...ranges, ...written] });
const K = 0x400;

const SOUND_RAM: Range[] = [[0x1000, 2 * K, WAVES], [0xc000, 2 * K, OWN]];
const MCU_ROM: Range = [0xf000, 4 * K, ROM];
// On System 86: where the YM2151 and the controls are, and the subprogram's ROM.
const mcu86 = (at: number, rom: Range[]): Map => both([[0x1000, 2 * K, WAVES_AND + OWN], [0x1800, 2 * K, OWN + 1], [at, 2 * K, YM_AND_CONTROLS]], [...rom, MCU_ROM], []);
const ALL_32K: Range[] = [[0x4000, 32 * K, SUBPROGRAM]];
const main86 = both([[0, 16 * K, LAYERS], [0x4000, 8 * K, SPRITES], [0x4000, 2 * K, WAVES_AND + SPRITES]], [[0x6000, 8 * K, WINDOW], [0x8000, 32 * K, ROM]], [
  [0x6000, 8 * K, EXPANSION], [0x8000, 2 * K, ENDS_AT_400], [0x8800, 2 * K, HALF], [0x9000, 2 * K, POSITIONS], [0xa000, 2 * K, BEHIND],
]);
// The second 6809: its RAM, and where a write ends its interrupt.
const sub86 = (ram: Range[], ends: Range, more?: Map): Map => both(ram, [[0x8000, 32 * K, ROM], ...(more?.read ?? [])], [ends, ...(more?.written ?? [])]);
const NONE: Map = { read: [], written: [] };

const MAPS: Record<string, [Map, Map, Map]> = {
  pacland: [
    both([[0, 8 * K, LAYERS], [0x2000, 6 * K, SPRITES], [0x6800, 2 * K, WAVES]], [[0x4000, 8 * K, WINDOW], [0x8000, 32 * K, ROM]], [[0x3800, 2 * K, POSITIONS_0], [0x7000, 4 * K, LETS], [0x8000, 4 * K, STOPS], [0x9000, 4 * K, TURNS]]),
    NONE,
    both(SOUND_RAM, [[0x8000, 8 * K, SUBPROGRAM], [0xd000, 2 * K, CONTROLS], MCU_ROM], [[0x4000, 16 * K, MCU_LETS]]),
  ],
  skykid: [
    both([[0x2000, 4 * K, LAYERS], [0x4000, 2 * K, CHARACTERS], [0x4800, 6 * K, SPRITES], [0x6800, 2 * K, WAVES]], [[0, 8 * K, WINDOW], [0x8000, 32 * K, ROM]],
      [[0x6000, 2 * K, POSITIONS_1], [0x7000, 4 * K, LETS], [0x8000, 4 * K, STOPS], [0x9000, 4 * K, CHOOSES], [0xa000, 2 * K, ORDER]]),
    NONE,
    both(SOUND_RAM, [[0x8000, 8 * K, SUBPROGRAM], MCU_ROM], [[0x4000, 16 * K, MCU_LETS]]),
  ],
  baraduke: [
    both([[0, 8 * K, SPRITES], [0x2000, 8 * K, LAYERS], [0x4000, 2 * K, WAVES], [0x4800, 2 * K, CHARACTERS]], [[0x6000, 40 * K, ROM]], [[0x8800, 2 * K, ENDS], [0xb000, 2 * K, POSITIONS]]),
    NONE,
    both(SOUND_RAM, [[0x8000, 16 * K, SUBPROGRAM], MCU_ROM], []),
  ],
  hopmappy: [main86, sub86([], [0x9000, 2 * K, ENDS_AT_400]), mcu86(0x2000, [[0x8000, 16 * K, SUBPROGRAM]])],
  roishtar: [main86, sub86([[0, 8 * K, SPRITES], [0x4000, 8 * K, LAYERS + 4], [0x6000, 8 * K, LAYERS]], [0xb000, 2 * K, ENDS]), mcu86(0x6000, [[0x2000, 8 * K, SUBPROGRAM + 4], [0x8000, 16 * K, SUBPROGRAM + 8]])],
  genpeitd: [main86, sub86([[0, 16 * K, LAYERS], [0x4000, 8 * K, SPRITES]], [0x8800, 2 * K, ENDS]), mcu86(0x2800, ALL_32K)],
  rthunder: [
    main86, sub86([[0, 8 * K, SPRITES], [0x2000, 16 * K, LAYERS]], [0x8800, 2 * K, ENDS], { read: [[0x6000, 8 * K, WINDOW]], written: [[0xd800, 2 * K, SECOND_BANK]] }), mcu86(0x2000, ALL_32K),
  ],
  wndrmomo: [main86, sub86([[0x2000, 8 * K, SPRITES], [0x4000, 16 * K, LAYERS]], [0xc800, 2 * K, ENDS]), mcu86(0x3800, ALL_32K)],
};

const counts = (what: number): boolean => what < WAVES_AND || (what >= SUBPROGRAM && what < ROM);

export function namco8bitData(g: Game, regions: globalThis.Map<string, number>): Record<string, Uint8Array> {
  const pages = new Uint8Array(256).fill(NOTHING);
  MAPS[g.machine].forEach((map, processor) => [map.read, map.written].forEach((ranges, written) => {
    for (const [first, bytes, what] of ranges) {
      for (let k = 0; k < bytes / NAMCO_8BIT_PAGE; k++) pages[128 * written + 32 * processor + first / NAMCO_8BIT_PAGE + k] = what + (counts(what) ? k : 0);
    }
  }));
  const tiles = (tag: string): number => Math.max(0, (regions.get(tag) ?? 0) / 0x1800 - 1); // of 24 bytes each
  const sprites = regions.get('gfx3') ?? regions.get('sprites')!;
  const system86 = regions.has('gfx3');
  return { pages, board: Uint8Array.from([regions.has('user1') ? 3 : system86 ? 0 : 1, tiles('gfx1'), tiles('gfx2'), sprites / (system86 ? 0x1000 : 0x200) - 1]) };
}
