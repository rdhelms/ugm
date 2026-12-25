// What the storage `board` of machines/capcom-8bit holds for each game: the memory map and the times that MAME's gng.cpp,
// gunsmoke.cpp and lwings.cpp give the game's machine configuration, as capcom-8bit.ugm lists them.

import type { Game } from '../checks/arcade-boards.ts';

const ROM = 1, BANK = 2, RAM = 3, CHARACTERS = 4, TILES = 5, HIGH = 6, LOW = 7, REGISTERS = 8;
// What a read of a register gives: an input port, by its place among the board's (checks/arcade-boards.ts), or a scroll register.
const SYSTEM = 1, P1 = 2, P2 = 3, DSW1 = 4, DSW2 = 5, SERVICE = 6, DSWA = 7, DSWB = 8, X_LOW = 9, X_HIGH = 10, Y_LOW = 11;
// What a write to one does.
const W = { latch: 1, xLow: 2, xHigh: 3, yLow: 4, yHigh: 5, control: 6, layers: 7, upright: 8, soundRuns: 9, farX: 10, farPlace: 11, speech: 12 };

type Wiring = {
  pages: [first: number, last: number, kind: number][]; // of the processor's addresses
  registers: { reads?: Record<number, number>; writes?: Record<number, number> }[]; // each group's, by A3..A0
  frame: number; lines: number; interrupt: number; // in ticks of 6 MHz
  fast?: boolean; soundWaits?: boolean;
};

const lwings: Wiring = {
  pages: [[0, 0x7fff, ROM], [0x8000, 0xbfff, BANK], [0xc000, 0xdfff, RAM], [0xe000, 0xe7ff, CHARACTERS], [0xe800, 0xefff, TILES], [0xf000, 0xf3ff, HIGH], [0xf400, 0xf7ff, LOW], [0xf800, 0xf8ff, REGISTERS]],
  registers: [{ reads: { 8: SERVICE, 9: P1, 10: P2, 11: DSWA, 12: DSWB }, writes: { 8: W.xLow, 9: W.xHigh, 10: W.yLow, 11: W.yHigh, 12: W.latch, 14: W.control } }],
  frame: 6e6 / 60, lines: 256, interrupt: Math.round(6e6 / 222), fast: true,
};

const MAPS: Record<string, Wiring> = {
  gunsmoke: {
    pages: [[0, 0x7fff, ROM], [0x8000, 0xbfff, BANK], [0xc000, 0xc0ff, REGISTERS], [0xc800, 0xc8ff, REGISTERS + 1], [0xd000, 0xd7ff, CHARACTERS], [0xd800, 0xd8ff, REGISTERS + 2], [0xe000, 0xffff, RAM]],
    registers: [{ reads: { 0: SYSTEM, 1: P1, 2: P2, 3: DSW1, 4: DSW2 } }, { writes: { 0: W.latch, 4: W.control } }, { reads: { 0: X_LOW, 1: X_HIGH, 2: Y_LOW }, writes: { 0: W.xLow, 1: W.xHigh, 2: W.yLow, 6: W.layers } }],
    frame: 384 * 262, lines: 262, interrupt: (384 * 262) / 4,
  },
  gng: {
    pages: [[0, 0x1fff, RAM], [0x2000, 0x27ff, CHARACTERS], [0x2800, 0x2fff, TILES], [0x3000, 0x30ff, REGISTERS], [0x3800, 0x38ff, HIGH], [0x3900, 0x39ff, LOW], [0x3a00, 0x3aff, REGISTERS + 1], [0x3b00, 0x3bff, REGISTERS + 2],
      [0x3d00, 0x3dff, REGISTERS + 3], [0x3e00, 0x3eff, REGISTERS + 4], [0x4000, 0x5fff, BANK], [0x6000, 0xffff, ROM]],
    registers: [{ reads: { 0: SYSTEM, 1: P1, 2: P2, 3: DSW1, 4: DSW2 } }, { writes: { 0: W.latch } }, { writes: { 8: W.xLow, 9: W.xHigh, 10: W.yLow, 11: W.yHigh } }, { writes: { 0: W.upright, 1: W.soundRuns } }, { writes: { 0: W.control } }],
    frame: 384 * 262, lines: 262, interrupt: 6e6 / 240, soundWaits: true,
  },
  lwings,
  sectionz: { ...lwings, frame: Math.round(6e6 / 55.37), fast: false },
  trojan: {
    ...lwings, fast: false,
    registers: [{
      reads: lwings.registers[0].reads,
      writes: { 0: W.xLow, 1: W.xHigh, 2: W.yLow, 3: W.yHigh, 4: W.farX, 5: W.farPlace, 12: W.latch, 13: W.speech, 14: W.control },
    }],
  },
};

export function capcom8bitData(g: Game): Record<string, Uint8Array> {
  const map = MAPS[g.machine];
  const board = new Uint8Array(520);
  for (const [first, last, kind] of map.pages) board.fill(kind, first >> 8, (last + 1) >> 8);
  map.registers.forEach(({ reads = {}, writes = {} }, g) => {
    for (const [r, what] of Object.entries(reads)) board[256 + 16 * g + Number(r)] = what;
    for (const [r, what] of Object.entries(writes)) board[384 + 16 * g + Number(r)] = what;
  });
  const { frame, lines, interrupt } = map;
  board.set([frame & 255, (frame >> 8) & 255, frame >> 16, lines - 256, interrupt & 255, interrupt >> 8, map.fast ? 1 : 0, map.soundWaits ? 1 : 0], 512);
  return { board };
}
