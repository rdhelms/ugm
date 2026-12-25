// What the storages `pages` and `board` of machines/namco-mappy hold for each game: the processors' memory maps of the machine configuration that MAME's mappy.cpp (BSD-3-Clause) gives the game, by the numbers that
// namco-mappy.ugm lists, which chips read its controls, and the sizes of its ROMs.

import type { Game } from '../checks/arcade-boards.ts';

const ROM = 1, SHARED = 3, CHIPS = 4, SWITCHES = 5, SCROLL = 6, TURN = 7, RAM = 16;
type Range = [first: number, end: number, what: number]; // the pages of RAM count on

const SOUND: Range[] = [[0, 0x800, SHARED], [0xe000, 0x10000, ROM]];
const SWITCHED: Range[] = [...SOUND, [0x2000, 0x2800, SWITCHES]];
const COMMON: Range[] = [[0x4000, 0x4800, SHARED], [0x4800, 0x5000, CHIPS], [0x5000, 0x5800, SWITCHES]];
const PHOZON: Range[] = [[0, 0x2000, RAM], [0x4000, 0x4800, SHARED]];
const SUPER_PAC_MAN: Range[][] = [[[0, 0x2000, RAM], [0x2000, 0x2800, TURN], ...COMMON, [0xa000, 0x10000, ROM]], SWITCHED, []];
const MAPPY: Range[][] = [[[0, 0x2800, RAM], [0x3800, 0x4000, SCROLL], ...COMMON, [0x8000, 0x10000, ROM]], SWITCHED, []];

const [IO_56, IO_58, IO_59] = [0, 1, 2];
const BOARDS: Record<string, [video: number, chips: number[], maps: Range[][]]> = {
  superpac: [0, [IO_56, IO_56], SUPER_PAC_MAN], pacnpal: [0, [IO_56, IO_59], SUPER_PAC_MAN], grobda: [0, [IO_58, IO_56], SUPER_PAC_MAN],
  mappy: [1, [IO_58, IO_58], MAPPY], digdug2: [1, [IO_58, IO_56], MAPPY], todruaga: [1, [IO_58, IO_56], MAPPY], motos: [1, [IO_56, IO_56], MAPPY],
  phozon: [2, [IO_58, IO_56], [[[0, 0x2000, RAM], ...COMMON, [0x8000, 0x10000, ROM]], SOUND, [...PHOZON, [0xa000, 0xa800, RAM + 4], [0xe000, 0x10000, ROM]]]],
};

export function namcoMappyData(g: Game, regions: globalThis.Map<string, number>): Record<string, Uint8Array> {
  const [video, chips, maps] = BOARDS[g.machine];
  const pages = new Uint8Array(96);
  maps.forEach((map, processor) => {
    for (const [first, end, what] of map) for (let at = first; at < end; at += 0x800) pages[32 * processor + at / 0x800] = what + (what >= RAM ? (at - first) / 0x800 : 0);
  });
  const colours = video === 1 ? (regions.get('proms')! - 0x120) / 16 : 64;
  return { pages, board: Uint8Array.from([...chips, regions.get('gfx2')! / (video === 1 ? 128 : 64) - 1, colours - 1]) };
}
