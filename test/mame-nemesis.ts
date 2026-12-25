// What Konami's boards of Nemesis, Salamander and their family hold besides ROMs (machines/nemesis), of the drivers of MAME's src/mame/konami/nemesis.cpp
// (BSD-3-Clause): what is where for the 68000, by the numbers of nemesis-board.ugm, and what else differs from board to board.

import type { Game } from '../checks/arcade-boards.ts';

const ROM = 1, PORTS = 4, COLOUR_BYTES = 8, SCROLLS_EXCHANGED = 10, COLOUR_WORDS = 11, SHARED = 0x20, RAM = 0x80;
const PIXELS = RAM, TILES1 = RAM + 16, TILES2 = RAM + 17, COLOURS1 = RAM + 18, COLOURS2 = RAM + 19, SPRITES = RAM + 20, SCROLLS = RAM + 21, WORK = RAM + 22;
const IN0 = 1, IN1 = 2, IN2 = 3, DSW0 = 4, DSW1 = 5, TEST = 6, WHEEL = 8, CONVERTED = 9, IN1_CONVERTS = 10, IN2_CONVERTS = 11;
const ORDER = 0x10, A = 0x20, B = 0x30, UPSIDE = 0x40, MIRROR = 0x50, C = 0x60, CONTROL = 0x70, VOLTAGE = 0x80, CONVERT = 0x90;

// `pages`: from an address on, that many KiB (or 4) of what. `ports`: a page, and what its words do, by their place in it.
type Map68 = { pages: [first: number, kind: number, size?: number][]; ports: [page: number, words: Record<number, number>][]; board: number[] };

const video = (tiles: number, sprites: number, scrolls: number, order = [TILES1, TILES2, COLOURS1, COLOURS2], scrolled = SCROLLS): Map68['pages'] =>
  [...order.map((kind, k): [number, number] => [tiles + 0x1000 * k, kind]), [sprites, SPRITES], [scrolls, scrolled], [scrolls + 0x1000, WORK]];
const SWITCHES = { 0xc00: IN0, 0xc02: IN1, 0xc04: IN2 };
const LATCHES = { 0: A, 2: B, 4: MIRROR, 6: UPSIDE };

const NEMESIS: Map68 = {
  pages: [[0, ROM, 256], [0x40000, PIXELS, 64], ...video(0x52000, 0x56000, 0x50000), [0x5a000, COLOUR_WORDS], [0x60000, WORK, 32]],
  ports: [[0x5c000, { 0: ORDER, 0x400: DSW0, 0x402: DSW1, ...SWITCHES, 0xc06: TEST }], [0x5e000, { 0: A, 4: MIRROR, 6: UPSIDE }]],
  board: [1, 0, 0, 0, 0, 0, 0, 90],
};
const GX400: Map68 = {
  pages: [
    [0, ROM, 64], [0x10000, WORK, 64], [0x20000, SHARED, 32], [0x30000, PIXELS, 64], ...video(0x52000, 0x56000, 0x50000), [0x57000, WORK], [0x5a000, COLOUR_WORDS], [0x60000, WORK, 128],
    [0x80000, ROM, 256],
  ],
  ports: [[0x5c000, { 0: ORDER, 0x402: DSW0, 0x404: DSW1, 0x406: TEST, ...SWITCHES }], [0x5e000, { ...LATCHES, 0xe: C }]],
  board: [0, 1, 0, 2, 4, 0, 1, 90],
};
const SALAMANDER: Map68 = {
  pages: [
    [0, ROM, 512], [0x80000, WORK, 32], [0x90000, COLOUR_BYTES, 8], ...video(0x100000, 0x180000, 0x190000, [TILES2, TILES1, COLOURS2, COLOURS1], SCROLLS_EXCHANGED), [0x120000, PIXELS, 64],
  ],
  ports: [[0xa0000, { 0: CONTROL }], [0xc0000, { 0: ORDER, 2: DSW0 }], [0xc2000, { 0: IN0, 2: IN1, 4: IN2, 6: DSW1 }]],
  board: [1, 0, 0, 0, 0, 1, 1, 0, 41, 160, 154, 1],
};
const CITY: Record<number, number> = { 0: DSW1, 2: IN2, 4: IN1, 6: IN0, 8: DSW0, 0x10: ORDER };

const MAPS: Record<string, Map68> = {
  nemesis: NEMESIS,
  gx400: GX400,
  konamigt: {
    pages: NEMESIS.pages, ports: [NEMESIS.ports[0], [0x5e000, LATCHES], [0x70000, { 0: WHEEL }]], board: [0, 1, 0, 2, 0, 0, 0, 154],
  },
  rf2_gx400: {
    pages: GX400.pages.filter(([at]) => at !== 0x57000).map(([at, kind, size]) => [at, kind, at === 0x60000 ? 32 : size]), ports: [...GX400.ports, [0x70000, { 0: WHEEL }]],
    board: [0, 1, 0, 2, 4, 0, 1, 154],
  },
  salamand: SALAMANDER,
  blkpnthr: {
    pages: [
      [0, ROM, 512], [0x80000, COLOUR_BYTES, 8], [0x90000, WORK, 32], ...video(0x100000, 0x190000, 0x180000, [COLOURS1, COLOURS2, TILES1, TILES2]), [0x104000, COLOURS1], [0x105000, COLOURS2],
      [0x120000, PIXELS, 64],
    ],
    ports: SALAMANDER.ports, board: [2, 0, 0, 0, 0, 1, 0, 0, 51, 0, 128, 0],
  },
  citybomb: {
    pages: [[0, ROM, 128], [0x80000, WORK, 32], [0xe0000, COLOUR_BYTES, 8], [0x100000, ROM, 768], [0x200000, PIXELS, 64], ...video(0x210000, 0x310000, 0x300000)],
    ports: [[0xf0000, { ...CITY, 2: IN2_CONVERTS, 0x20: CONVERTED | CONVERT }], [0xf8000, { 0: CONTROL }]], board: [1, 0, 0, 0, 0, 1, 0, 0, 154],
  },
  nyanpani: {
    pages: [[0, ROM, 128], [0x40000, WORK, 32], [0x60000, COLOUR_BYTES, 8], [0x100000, ROM, 256], [0x210000, PIXELS, 64], ...video(0x200000, 0x300000, 0x310000)],
    ports: [[0x70000, CITY], [0x78000, { 0: CONTROL }]], board: [1, 0, 0, 0, 0, 1, 0, 0, 154],
  },
  hcrash: {
    pages: [
      [0, ROM, 64], [0x40000, ROM, 128], [0x80000, WORK, 16], [0x90000, COLOUR_BYTES, 8], ...video(0x100000, 0x180000, 0x190000, [TILES2, TILES1, COLOURS2, COLOURS1], SCROLLS_EXCHANGED),
      [0x120000, PIXELS, 64],
    ],
    ports: [
      [0xa0000, { 0: CONTROL }], [0xc0000, { 0: ORDER, 2: DSW0, 4: DSW1, 6: TEST, 0xa: IN0 }], [0xc2000, { 0: WHEEL, 0x802: B }], [0xc4000, { 0: IN1_CONVERTS | VOLTAGE, 2: CONVERTED | CONVERT }],
    ],
    board: [0, 0, 1, 2, 0, 1, 1, 0, 51, 128, 64, 0],
  },
};

export function nemesisData(g: Game): Record<string, Uint8Array> {
  const map = MAPS[g.machine];
  const pages = new Uint8Array(1024), ports = new Uint8Array(512);
  let work = 0;
  for (const [first, kind, size = 4] of map.pages) {
    for (let n = 0; n < size / 4; n++) pages[(first >> 12) + n] = kind === WORK ? WORK + work++ : kind === ROM ? ROM : kind + n;
  }
  if (22 + work > 72) throw new Error(`${g.machine} has more RAM than the board`);
  map.ports.forEach(([at, words], n) => {
    pages[at >> 12] = PORTS + n;
    for (const [place, does] of Object.entries(words)) ports[(n << 7) | ((Number(place) >> 10) << 5) | ((Number(place) >> 1) & 31)] = does;
  });
  return { pages, ports, board: Uint8Array.from({ length: map.board.length > 8 ? 16 : 8 }, (_, i) => map.board[i] ?? 0) };
}
