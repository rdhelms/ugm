// What the storages `pages`, `ports` and `board` of machines/seta and machines/downtown hold for each game: the 68000's memory map and the machine
// configuration that MAME's seta.cpp and downtown.cpp give the game, as seta.ugm and downtown.ugm list them.

import { SETA, type Game } from '../checks/arcade-boards.ts';

const K = {
  ROM: 1, SPRITES: 2, SPRITES_Y: 3, TILES1: 4, TILES2: 5, CONTROL1: 6, CONTROL2: 7, PALETTE: 8, PALETTE2: 9, SOUND: 10, TIMER: 11, SHARED: 12, KEPT: 13, CONTROL1_WRITTEN: 14, ANSWERS: 15, PORTS: 16, RAM: 128,
} as const;
const P1 = 1, P2 = 2, COINS = 3, EXTRA = 4, P3 = 5, P4 = 6, DSW_HIGH = 7, DSW_LOW = 8, ONES = 9, FALL2_READ = 10, ANSWER = 11, COUNTERS = 12, NIBBLES = 13, FALL4_READ = 14, COUNTERS_START = 15;
const VIDEO = 0x10, FALL2 = 0x20, FALL4 = 0x30, FALL3 = 0x40, FALL1_AND_3 = 0x50, ORDER = 0x60, RESET = 0x70, ORDER2 = 0x80, TILE_BANKS = 0x90, LOCKS = 0xa0, FLAG = 0xb0;

type Kind = Exclude<keyof typeof K, 'PORTS'>;
type Page = [first: number, kind: Kind, last?: number]; // byte addresses; without the last, one page of 16 KiB. RAM pages are numbered in their order
type Wiring = {
  pages: Page[];
  ports: [at: number, words: Record<number, number>][]; // by the byte offset
  layers?: 1 | 2;
  six?: number; // which layers' tiles have 6 bits a pixel: bit 0 the first, bit 1 the second
  colours?: 0 | 1 | 2;
  proms?: true; // half of the colours are in PROMs
  sprites?: [number, number]; // how far to the right, and with the picture turned
  left?: [number, number]; // the layers, how far to the left, and with the picture turned
  flags?: number;
  interrupts: { blank?: number; line240?: number; line112?: number; lines64?: number; falls?: number[] }; // the levels, and which of them fall by themselves
  hz?: number; // hundredths of a frame a second
  second?: { kept?: 0 | 1 | 2 | 3; irq?: 0 | 1 | 2 | 3; controls?: 0 | 1 | 2 }; // `board` 22, 24 and 25 of downtown.ugm
};

const rom = (bytes: number): Page => [0, 'ROM', bytes - 1];
const ram = (at: number, bytes = 0x4000): Page => [at, 'RAM', at + bytes - 1];
const BUFFERED = 1, FIRST = 2, BANKS = 4, TURNED_APART = 8, STEREO = 16, INVERTED = 32, IN_PARTS = 64, TILES_BANKED = 128;
const TWO_LINES = { line240: 1, line112: 2, falls: [1, 2] };

// The chips where most of the later boards have them, and the memory between them.
const chips = (sound: number): Page[] => [
  [0x700000, 'PALETTE'], ram(0x704000, 0xc000), [0x800000, 'TILES1'], ram(0x804000, 0xc000), [0x880000, 'TILES2'], ram(0x884000, 0xc000), [0x900000, 'CONTROL1'], [0x980000, 'CONTROL2'],
  [0xa00000, 'SPRITES_Y'], ram(0xa80000), [0xb00000, 'SPRITES'], [sound, 'SOUND'],
];
const PLAYERS = { 0: P1, 2: P2, 4: COINS };
const SWITCHES = { 0: DSW_HIGH, 2: DSW_LOW };
const ZINGZIP: Pick<Wiring, 'pages' | 'ports'> = {
  pages: [rom(0x200000), ram(0x200000, 0x20000), ram(0x300000, 0x10000), ...chips(0xc00000)], ports: [[0x400000, PLAYERS], [0x500000, { 2: VIDEO }], [0x600000, SWITCHES]],
};
const WROFAERO: typeof ZINGZIP = { pages: [...ZINGZIP.pages, [0xd00000, 'TIMER']], ports: [...ZINGZIP.ports, [0xf00000, { 0: FALL4 }]] };
const DRGNUNIT: Wiring = {
  pages: [
    rom(0xc0000), ram(0xf00000, 0x10000), ram(0xffc000), [0x100000, 'SOUND'], [0x700000, 'PALETTE'], [0x800000, 'CONTROL1'], [0x900000, 'TILES1'], ram(0xc00000), [0xd00000, 'SPRITES_Y'], [0xe00000, 'SPRITES'],
  ],
  ports: [[0x500000, { 2: VIDEO }], [0x600000, SWITCHES], [0xb00000, PLAYERS]],
  layers: 1, sprites: [2, 2], left: [-2, -2], flags: BUFFERED, interrupts: TWO_LINES,
};

const MAPS: Record<string, Wiring> = {
  // MAME gives this one 1 MiB of RAM; here 256 KiB are there four times.
  atehate: {
    pages: [rom(0x100000), ram(0x900000, 0x40000), [0x100000, 'SOUND'], [0x700000, 'PALETTE'], [0xa00000, 'SPRITES_Y'], ram(0xc00000), [0xe00000, 'SPRITES']],
    ports: [[0x600000, SWITCHES], [0xb00000, PLAYERS]], interrupts: TWO_LINES,
  },
  blandia: {
    pages: [
      rom(0x200000), ram(0x200000, 0x20000), ram(0x300000, 0x10000), [0x700000, 'PALETTE'], [0x704000, 'PALETTE2'], [0x800000, 'SPRITES_Y'], ram(0x880000), [0x900000, 'SPRITES'],
      [0xa00000, 'CONTROL1'], [0xa80000, 'CONTROL2'], [0xb00000, 'TILES1'], ram(0xb04000, 0xc000), [0xb80000, 'TILES2'], ram(0xb84000, 0xc000), [0xc00000, 'SOUND'],
    ],
    ports: [[0x400000, PLAYERS], [0x500000, { 2: VIDEO }], [0x600000, SWITCHES], [0xe00000, { 0: FALL2 }], [0xf00000, { 0: FALL4 }]],
    layers: 2, six: 3, colours: 2, sprites: [0, 8], left: [-2, 6], flags: BUFFERED | FIRST | BANKS, interrupts: { line240: 2, line112: 4 },
  },
  blockcar: {
    pages: [rom(0x40000), ram(0xf00000, 0x8000), [0xa00000, 'SOUND'], [0xb00000, 'PALETTE'], [0xc00000, 'SPRITES'], ram(0xd00000), [0xe00000, 'SPRITES_Y']],
    ports: [[0x200000, { 0: FALL3 }], [0x300000, SWITCHES], [0x500000, PLAYERS]], interrupts: { blank: 3 },
  },
  daioh: {
    pages: [rom(0x100000), ram(0x100000, 0x10000), ...chips(0xc00000), ram(0xb04000, 0x10000)],
    ports: [[0x400000, PLAYERS], [0x500000, { 2: VIDEO, 6: EXTRA }], [0x600000, SWITCHES]],
    layers: 2, left: [-2, -2], interrupts: TWO_LINES, hz: 5742,
  },
  drgnunit: DRGNUNIT,
  stg: { ...DRGNUNIT, sprites: [0, 0] },
  qzkklogy: { ...DRGNUNIT, sprites: [1, 1], left: [-1, -1] },
  qzkklgy2: { ...DRGNUNIT, sprites: [0, 0], left: [-1, -3] },
  eightfrc: { ...ZINGZIP, layers: 2, sprites: [3, 4], flags: BANKS, interrupts: TWO_LINES },
  extdwnhl: {
    pages: [
      rom(0x100000), ram(0x200000, 0x40000), [0x600000, 'PALETTE'], ram(0x604000, 0x10000), [0x800000, 'TILES1'], ram(0x804000, 0xc000), [0x880000, 'TILES2'], ram(0x884000, 0xc000),
      [0x900000, 'CONTROL1'], [0x980000, 'CONTROL2'], [0xa00000, 'SPRITES_Y'], ram(0xa80000), [0xb00000, 'SPRITES'], ram(0xb04000, 0x10000), [0xe00000, 'SOUND'],
    ],
    ports: [[0x400000, { ...PLAYERS, 8: DSW_HIGH, 10: DSW_LOW, 12: ONES }], [0x500000, { 2: VIDEO }]],
    layers: 2, six: 1, colours: 1, left: [-2, -2], flags: STEREO, interrupts: TWO_LINES,
  },
  gundhara: { ...WROFAERO, layers: 2, six: 3, colours: 1, interrupts: TWO_LINES },
  jjsquawk: { ...ZINGZIP, layers: 2, six: 3, sprites: [1, 1], left: [-1, -1], interrupts: TWO_LINES },
  kamenrid: {
    pages: [rom(0x80000), ram(0x200000, 0x10000), ...chips(0xd00000), ram(0xb04000), [0xc00000, 'TIMER']],
    ports: [[0x500000, { 0: P1, 2: P2, 4: DSW_HIGH, 6: DSW_LOW, 8: COINS }], [0x600000, { 2: VIDEO, 4: FALL2, 6: FALL4 }]],
    layers: 2, left: [-2, -2], interrupts: { blank: 2 },
  },
  madshark: {
    pages: [rom(0x100000), ram(0x200000, 0x10000), ...chips(0xd00000), [0xc00000, 'TIMER']],
    ports: [[0x500000, { ...PLAYERS, 8: DSW_HIGH, 10: DSW_LOW }], [0x600000, { 2: VIDEO, 4: FALL2, 6: FALL4 }]],
    layers: 2, six: 3, interrupts: { blank: 2 },
  },
  magspeed: {
    pages: [rom(0x80000), ram(0x200000, 0x10000), ...chips(0xd00000), ram(0xb04000), [0xc00000, 'TIMER']],
    ports: [[0x500000, { ...PLAYERS, 8: DSW_HIGH, 10: DSW_LOW, 20: VIDEO, 24: FALL2, 28: FALL4 }]],
    layers: 2, left: [-2, 0], interrupts: { blank: 2 },
  },
  msgundam: {
    pages: [
      rom(0x80000), [0x100000, 'ROM', 0x1fffff], ram(0x200000, 0x10000), [0x700000, 'PALETTE'], [0x800000, 'SPRITES_Y'], ram(0x880000), [0x900000, 'SPRITES'], [0xa00000, 'TILES1'],
      [0xa80000, 'TILES2'], [0xb00000, 'CONTROL1'], [0xb80000, 'CONTROL2'], [0xc00000, 'SOUND'], [0xd00000, 'TIMER'],
    ],
    ports: [[0x400000, { 0: P1 | FALL2, 2: P2, 4: COINS | FALL4 }], [0x500000, { 4: VIDEO }], [0x600000, SWITCHES]],
    layers: 2, left: [-2, -2], flags: BUFFERED, interrupts: { blank: 2 }, hz: 5666,
  },
  oisipuzl: {
    pages: [
      rom(0x80000), [0x100000, 'ROM', 0x17ffff], ram(0x200000, 0x10000), [0x700000, 'SOUND'], [0x800000, 'TILES1'], [0x880000, 'TILES2'], [0x900000, 'CONTROL1'], [0x980000, 'CONTROL2'],
      [0xa00000, 'SPRITES_Y'], ram(0xa80000), [0xb00000, 'SPRITES'], [0xc00000, 'PALETTE'],
    ],
    ports: [[0x300000, SWITCHES], [0x400000, PLAYERS], [0x500000, { 2: VIDEO }]],
    layers: 2, sprites: [1, 1], left: [-1, -1], flags: TURNED_APART | STEREO | INVERTED, interrupts: TWO_LINES,
  },
  orbs: {
    pages: [rom(0x80000), ram(0xf00000, 0x10000), ram(0x800000), [0xa00000, 'SOUND'], [0xb00000, 'PALETTE'], [0xc00000, 'SPRITES'], ram(0xd00000), [0xe00000, 'SPRITES_Y']],
    ports: [[0x300000, SWITCHES], [0x500000, PLAYERS]], flags: STEREO, interrupts: TWO_LINES,
  },
  rezon: {
    pages: [rom(0x200000), ram(0x200000, 0x10000), ...chips(0xc00000)], ports: [[0x400000, PLAYERS], [0x500000, { 2: VIDEO, 4: FALL2 }], [0x600000, SWITCHES]],
    layers: 2, left: [-2, -2], interrupts: { blank: 2 }, hz: 5742,
  },
  umanclub: {
    pages: [rom(0x40000), ram(0x200000, 0x10000), [0x300000, 'PALETTE'], [0xa00000, 'SPRITES_Y'], ram(0xa80000), [0xb00000, 'SPRITES'], [0xc00000, 'SOUND']],
    ports: [[0x400000, PLAYERS], [0x600000, SWITCHES]], interrupts: { blank: 3, falls: [3] },
  },
  wits: {
    pages: [rom(0x10000), ram(0xffc000), [0x100000, 'SOUND'], [0x700000, 'PALETTE'], ram(0xc00000), [0xd00000, 'SPRITES_Y'], [0xe00000, 'SPRITES'], ram(0xe04000)],
    ports: [[0x200000, { 0: FALL2_READ | FALL2 }], [0x600000, SWITCHES], [0xb00000, { ...PLAYERS, 8: P3, 10: P4 }]], interrupts: { blank: 2 },
  },
  wrofaero: { ...WROFAERO, layers: 2, interrupts: { blank: 2, falls: [2] } },
  zingzip: { ...ZINGZIP, layers: 2, six: 1, colours: 1, left: [-1, -2], interrupts: { blank: 3, falls: [3] }, hz: 5742 },
};

// The boards with two processors. MAME gives most of them 1 MiB of RAM from F00000 on; here 256 KiB are there four times.
const DOWNTOWN: Wiring = {
  pages: [
    rom(0xa0000), [0x100000, 'SOUND'], [0x700000, 'PALETTE'], [0x800000, 'CONTROL1_WRITTEN'], [0x900000, 'TILES1'], [0xb00000, 'SHARED'], [0xd00000, 'SPRITES_Y'], [0xe00000, 'SPRITES'], ram(0xf00000, 0x40000),
  ],
  ports: [
    [0x300000, { 0: FALL2 }], [0x400000, { 0: TILE_BANKS, 2: TILE_BANKS, 4: TILE_BANKS, 6: TILE_BANKS }], [0x500000, { 0: FALL1_AND_3 }], [0x600000, SWITCHES], [0xa00000, { 0: RESET, 4: ORDER, 6: ORDER2 }],
    [0xc00000, { 0: FLAG }],
  ],
  layers: 1, flags: TILES_BANKED, interrupts: { blank: 3 },
};
const SECOND: Record<string, Wiring> = {
  tndrcade: {
    pages: [rom(0x80000), [0x380000, 'PALETTE'], [0x600000, 'SPRITES_Y'], [0xa00000, 'SHARED'], [0xc00000, 'SPRITES'], ram(0xe00000)],
    ports: [[0x200000, { 0: FALL2 }], [0x400000, { 0: FLAG }], [0x800000, { 0: RESET, 4: ORDER, 6: ORDER2 }]], interrupts: { blank: 2 }, second: { irq: 1 },
  },
  twineagl: { ...DOWNTOWN, pages: [...DOWNTOWN.pages, [0x200000, 'KEPT']], left: [0, -3], hz: 5742, second: { kept: 2 } },
  downtown: { ...DOWNTOWN, pages: [...DOWNTOWN.pages, [0x200000, 'KEPT']], sprites: [1, 0], left: [-1, 0], interrupts: { blank: 2 }, hz: 5742, second: { kept: 3, controls: 2 } },
  metafox: { ...DOWNTOWN, pages: [...DOWNTOWN.pages, [0x21c000, 'ANSWERS']], left: [16, -19], second: { controls: 1 } },
  arbalest: { ...DOWNTOWN, sprites: [0, 1], left: [-2, -1], second: { controls: 1 } },
  calibr50: {
    pages: [
      rom(0xa0000), ram(0xff0000, 0x10000), [0x200000, 'KEPT'], [0x700000, 'PALETTE'], [0x800000, 'CONTROL1_WRITTEN'], [0x900000, 'TILES1'], ram(0x904000), [0xd00000, 'SPRITES_Y'], [0xe00000, 'SPRITES'],
    ],
    ports: [
      [0x100000, { 0: FALL4_READ }], [0x300000, { 0: FALL2_READ | FALL2 }], [0x600000, SWITCHES], [0xa00000, { ...{ 0: P1, 2: P2, 8: COINS }, 16: COUNTERS, 18: COUNTERS, 20: COUNTERS, 22: COUNTERS, 24: COUNTERS_START }],
      [0xb00000, { 0: ANSWER | ORDER }], [0xc00000, { 0: FLAG }],
    ],
    layers: 1, sprites: [-1, 2], left: [-3, -2], flags: IN_PARTS, interrupts: { blank: 2, lines64: 4 }, hz: 5742, second: { kept: 1, irq: 2 },
  },
  usclssic: {
    pages: [
      rom(0x80000), ram(0xff0000, 0x10000), [0x800000, 'SPRITES_Y'], [0xa00000, 'CONTROL1'], [0xb00000, 'PALETTE'], [0xc00000, 'SPRITES'], [0xd00000, 'TILES1'], ram(0xd04000), [0xe00000, 'KEPT'],
    ],
    ports: [
      [0x900000, { 0: FLAG }], [0xb80000, { 0: FALL4_READ }],
      [0xb40000, { 0: COUNTERS | LOCKS, 2: COUNTERS, 4: COUNTERS, 6: COUNTERS, 10: FALL2, 16: COINS | ORDER, 24: NIBBLES, 26: NIBBLES, 28: NIBBLES, 30: NIBBLES }],
    ],
    layers: 1, six: 1, colours: 1, proms: true, sprites: [1, 2], left: [0, -1], interrupts: { blank: 2, lines64: 4 }, second: { kept: 1, irq: 3 },
  },
};

export function setaData(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const map = MAPS[g.machine] ?? SECOND[g.machine];
  const pages = new Uint8Array(1024), ports = new Uint8Array(128);
  let used = 0;
  for (const [first, kind, last = first] of map.pages) for (let p = first >> 14; p <= last >> 14; p++) pages[p] = kind === 'RAM' ? K.RAM + used++ : K[kind];
  if (used > 32) throw new Error(`${g.machine} has more RAM than the board`);
  if (g.machine === 'atehate') for (let p = 0; p < 64; p++) pages[(0x900000 >> 14) + p] = pages[(0x900000 >> 14) + (p % 16)];
  if (['twineagl', 'downtown', 'metafox', 'arbalest'].includes(g.machine)) for (let p = 0; p < 64; p++) pages[(0xf00000 >> 14) + p] = pages[(0xf00000 >> 14) + (p % 16)];
  if (g.machine === 'tndrcade') pages[0xffc000 >> 14] = pages[0xe00000 >> 14];
  if (g.machine === 'msgundam') for (let p = 0; p < 32; p++) pages[(0x200000 >> 14) + p] = pages[(0x200000 >> 14) + (p % 4)];
  map.ports.forEach(([at, words], n) => {
    pages[at >> 14] = K.PORTS + n;
    for (const [offset, does] of Object.entries(words)) ports[16 * n + Number(offset) / 2] = does;
  });
  // A line in ticks: the clock / (frames a second x 256), as one whole number over another.
  const hz = map.hz ?? 6000;
  const [some, line] = g.machine === 'orbs' ? [10240, 4772727] : [(SETA[g.machine]?.CLOCK === 8000000 || g.machine in SECOND ? 2 : 1) * hz / 2, 3125000];
  const log2 = (region: string, bytes: number): number => Math.floor(Math.log2(Math.max(1, (regions.get(region) ?? 0) / bytes)));
  const { blank = 0, line240 = 0, line112 = 0, lines64 = 0, falls = [] } = map.interrupts;
  const [right, right_turned] = map.sprites ?? [0, 0], [left, left_turned] = map.left ?? [0, 0];
  const six = map.six ?? 0;
  const palette = map.proms ? 2 : map.layers === 2 ? 1 : 0;
  const { kept = 0, irq = 0, controls = 0 } = map.second ?? {};
  const parts = Math.max(1, Math.floor(((regions.get('sub') ?? 0) - 0xc000) / 0x4000)); // of the 65C02's ROM
  const board = [
    some >> 8, some, line >> 16, line >> 8, line, map.layers ?? 0, six, map.colours ?? 0, palette, right, right_turned, left, left_turned, map.flags ?? 0,
    blank, line240, line112, falls.reduce((m, n) => m | (1 << n), 0), log2('gfx1', 128) || log2('sprites', 128), log2('gfx2', six & 1 ? 192 : 128) || log2('tiles', six & 1 ? 192 : 128), log2('gfx3', six & 2 ? 192 : 128),
    ...(map.second ? [lines64, kept, parts - 1, irq, controls] : []),
  ];
  return { pages, ports, board: Uint8Array.from({ length: 32 }, (_, i) => (board[i] ?? 0) & 0xff) };
}
