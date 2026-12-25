// What Irem's M72 board and those that came after it hold besides ROMs (machines/irem-m72), of the configurations of MAME's src/mame/irem/m72.cpp and
// m72_v.cpp (BSD-3-Clause), by the numbers of irem-m72.ugm.

import type { Game } from '../checks/arcade-boards.ts';

const ROM = 1, RAM = 2, TILES1 = 3, TILES2 = 4, SPRITES = 8, SPRITES2 = 9, COLOURS1 = 10, COLOURS2 = 11, SOUND = 12, RASTER = 16, TAKES = 17, ROWS = 18;
const SHARED = 1, PORTS = 2, LATER = 4, OWN = 8, M82 = 16, M85 = 32, NMI = 64;

// `pages`: an address, what is there from it on, and in how many blocks of 16 KiB, whose kinds follow each other, but for the ROM's.
type Config = { flags: number; first: number; pages: [at: number, kind: number, blocks?: number][]; drawn: number[] };

const early = (ram: number): Config['pages'] => [[ram, RAM], [0xc0000, SPRITES], [0xc8000, COLOURS1], [0xcc000, COLOURS2], [0xd0000, TILES1], [0xd8000, TILES2]];
const M81 = [4, 3, -128, -128, 6, 0, -128, 16];
const later = (colours1: number, colours2: number): Config['pages'] => [
  [0xb0000, RASTER], [0xbc000, TAKES], [0xc0000, SPRITES], [0xe0000, RAM], [0xd0000, TILES1], [0xd4000, TILES2], [colours1, COLOURS1], [colours2, COLOURS2],
];

const CONFIGS: Record<string, Config> = {
  rtype: { flags: SHARED | PORTS | OWN, first: 3, pages: [...early(0x40000), [0xe0000, SOUND, 4]], drawn: [0, 0, -128, -128, 0, 0, -128, -128] },
  m81_xmultipl: { flags: PORTS | OWN | NMI, first: 3, pages: early(0x9c000), drawn: [4, 64, -128, 0, 6, 0, -128, -128] },
  m81_dbreed: { flags: PORTS | NMI, first: 1, pages: early(0x88000), drawn: M81 },
  m81_hharry: { flags: PORTS | NMI, first: 1, pages: early(0xa0000), drawn: M81 },
  m82: {
    flags: LATER | M82 | NMI, first: 1,
    pages: [
      [0xa0000, ROWS], [0xa4000, COLOURS2], [0xac000, TILES1], [0xb0000, TILES2, 4], [0xc0000, SPRITES], [0xc8000, SPRITES2], [0xcc000, COLOURS1], [0xd0000, RAM], [0xe0000, RASTER], [0xec000, TAKES],
    ],
    drawn: [4, 0, -128, -128, 6 - 256, 0, -128, -128, 4],
  },
  rtype2: { flags: LATER | NMI, first: 1, pages: later(0xc8000, 0xd8000), drawn: [4, 0, -128, 16, 4, 0, -128, 16] },
  hharryu: { flags: LATER | NMI, first: 1, pages: later(0xa0000, 0xa8000), drawn: [4, 3, -128, -128, 6, 0, -128, -128] },
  poundfor: { flags: LATER | M85 | NMI, first: 1, pages: later(0xc8000, 0xd8000), drawn: [6, 0, -128, -128, 6, 0, -128, -128] },
};

export function iremM72Data(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const { flags, first, pages, drawn } = CONFIGS[g.machine];
  const kinds = new Uint8Array(64);
  kinds.fill(ROM, 0, g.machine === 'rtype' ? 16 : 32);
  kinds[63] = ROM;
  for (const [at, kind, blocks = 1] of pages) for (let k = 0; k < blocks; k++) kinds[at / 0x4000 + k] = kind + k;
  const quarter = (region: string): number => Math.log2(regions.get(region)! / 4);
  const samples = regions.get('samples');
  return { pages: kinds, board: Uint8Array.from([flags, first, quarter('sprites'), quarter('gfx2'), samples ? Math.log2(samples) : 0, 0, 0, 0, ...drawn.flatMap((v) => [v & 0xff, (v >> 8) & 0xff])]) };
}
