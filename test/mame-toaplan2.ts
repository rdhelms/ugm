// What the storages `pages`, `parts`, `board` and, where a set has no ROM for it, `eeprom` of machines/toaplan2 hold for each game: the 68000's memory map and the
// machine configuration that MAME's toaplan2.cpp gives the game, as toaplan2.ugm lists them.

import type { Game } from '../checks/arcade-boards.ts';

const PROGRAM = 1, RAM = 2, RAM_12K = 3, COLOURS = 4, TEXT = 5, FONT = 6, VIDEO = 7, VIDEO_TURNED = 8, SHARED = 9, SOUND_ROM = 10, PARTS = 16;
const K64 = 0x10000;
const TEXT_LAYER = 1, BANKED = 2, MORE_COLOURS = 4, LATER_TEXT = 8;

type Page = [first: number, kind: number, bytes?: number]; // without the bytes, one page of 16 KiB
type Part = [at: number, read: number, written: number];
type Wiring = { pages: Page[]; parts: Part[]; flags: number; level: number; sound?: number };

const BEAM = 32, YM2151 = 64, SPEECH = 66;
// The switches' words by number, from the first port of the board's (checks/arcade-boards.ts) on, at each address in turn.
const inputs = (...at: number[]): Part[] => at.map((a, k) => [a, k + 1, 0]);

const raizing = (program: number, flags: number, more: Part[] = [], pages: Page[] = []): Wiring => ({
  pages: [
    [0, PROGRAM, program], [0x100000, RAM, K64], [0x218000, SHARED], [0x21c000, PARTS], [0x300000, VIDEO], [0x400000, COLOURS], [0x500000, TEXT], ...pages,
  ],
  // IN1, IN2, SYS, DSWA, DSWB, JMPR
  parts: [...inputs(0x21c020, 0x21c024, 0x21c028, 0x21c02c, 0x21c030, 0x21c034), [0x21c03c, BEAM, 0], ...more], flags: TEXT_LAYER | flags, level: 4,
});
const eighting = (soundRom: number, level: number, sound: number, more: Part[]): Wiring => ({
  pages: [[0, PROGRAM, 0x200000], [0x200000, RAM, K64], [0x300000, SOUND_ROM, soundRom], [0x400000, VIDEO_TURNED], [0x500000, PARTS]],
  parts: [
    ...inputs(0x500000, 0x500002, 0x500004), [0x500006, BEAM, 0], [0x500080, 0, 9], [0x500082, 0, 10], ...Array.from({ length: 8 }, (_, k): Part => [0x5000c0 + 2 * k, 0, 1 + k]), ...more,
  ],
  flags: TEXT_LAYER | BANKED, level, sound,
});

const MAPS: Record<string, Wiring> = {
  truxton2: {
    pages: [
      [0, PROGRAM, 0x80000], [0x100000, RAM, K64], [0x200000, VIDEO], [0x300000, COLOURS], [0x400000, TEXT], [0x500000, FONT, K64], [0x600000, PARTS + 1], [0x700000, PARTS],
    ],
    parts: [
      ...inputs(0x700006, 0x700008, 0x70000a, 0x700000, 0x700002, 0x700004), [0x600000, BEAM, 0], [0x700010, SPEECH, SPEECH], [0x700014, YM2151, YM2151], [0x700016, YM2151 + 1, YM2151 + 1],
    ],
    flags: TEXT_LAYER | LATER_TEXT, level: 2,
  },
  pipibibs: {
    pages: [[0, PROGRAM, 0x40000], [0x80000, RAM_12K], [0xc0000, COLOURS], [0x140000, VIDEO], [0x190000, SHARED], [0x19c000, PARTS]],
    parts: inputs(0x19c030, 0x19c034, 0x19c02c, 0x19c020, 0x19c024, 0x19c028), flags: 0, level: 4,
  },
  snowbro2: {
    pages: [
      [0, PROGRAM, 0x80000], [0x100000, RAM, K64], [0x300000, VIDEO], [0x400000, COLOURS], [0x500000, PARTS + 1], [0x600000, PARTS + 2], [0x700000, PARTS],
    ],
    parts: [
      ...inputs(0x70000c, 0x700010, 0x70001c, 0x700004, 0x700008, 0x700000, 0x700014, 0x700018), [0x500000, YM2151, YM2151], [0x500002, YM2151 + 1, YM2151 + 1], [0x600000, SPEECH, SPEECH],
      [0x700030, 0, 67],
    ],
    flags: 0, level: 4,
  },
  mahoudai: raizing(0x80000, MORE_COLOURS),
  shippumd: raizing(0x100000, MORE_COLOURS, [[0x21c01c, 0, 68]]),
  bgaregga: raizing(0x100000, 0, [[0x600000, 0, 70]], [[0x600000, PARTS + 1]]),
  batrider: eighting(0x80000, 2, 4, [[0x500008, 72, 0], [0x50000a, 73, 0], [0x50000c, 75, 0], [0x500020, 0, 70], [0x500022, 0, 71], [0x500026, 0, 74], [0x500060, 0, 75]]),
  bbakraid: eighting(0x40000, 1, 2, [
    [0x500010, 72, 0], [0x500012, 73, 0], [0x500014, 0, 70], [0x500016, 0, 71], [0x500018, 76, 0], [0x50001c, 0, 74], [0x50001e, 0, 76],
  ]),
};

export function toaplan2Data(g: Game, regions: Map<string, number>): Record<string, Uint8Array> {
  const map = MAPS[g.machine];
  const pages = new Uint8Array(1024), parts = new Uint8Array(1024);
  for (const [first, kind, count = 0x4000] of map.pages) pages.fill(kind, first >> 14, (first + count) >> 14);
  for (const [at, read, written] of map.parts) {
    const row = 256 * (pages[at >> 14] - PARTS) + (at & 0xfe);
    if (read) parts[row] = read;
    if (written) parts[row + 1] = written;
  }
  const board = Uint8Array.from([map.flags, map.level, map.sound ?? 0, regions.get('gp9001_0')! / 0x100000, 0, 0, 0, 0]);
  return { pages, parts, board, ...(g.machine === 'bbakraid' && !regions.has('eeprom') ? { eeprom: new Uint8Array(512).fill(0xff) } : {}) };
}
