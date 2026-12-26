// The cartridges of Entex's Select-A-Game Machine, as sets for machines/vfd-games: a cartridge is a chip with its ROM, and the machine is
// the display, the buttons, the switches and the sounder, here as a board for each kind of chip and a drawing of the display.
//
// The cartridges are those of MAME's list hash/entex_sag.xml (CC0-1.0). What the pins are joined to and which buttons there are is from
// MAME's sag.cpp (BSD-3-Clause), and the display's look from its sag.lay (CC0-1.0), whose dots, digits and colours are drawn here.

import { ALWAYS, boardOf, PLACES, setting, type Contact } from '../checks/vfd-games-board.ts';
import type { GameSet, Load, Sets } from '../web/sets.ts';
import { nodeEnv } from './corpus.ts';
import { MAME_REVISION } from './mame.ts';

// The buttons that the grids 1 to 6 ask for, each on three inputs: a pad's control, 16 more for the second pad's, of the visitor's side
// and the home side, and what the switches close.
const [PLAYERS, DIFFICULTY, GAME] = [0, 1, 2];
const ASKED: [home: number, visitor: number, third: number][] = [
  [16 + 5, 5, 4], [16 + 6, 6, 16 + 4], [16 + 2, 3, setting(PLAYERS, 0)], [16 + 1, 0, setting(DIFFICULTY, 1)], [16 + 3, 2, setting(PLAYERS, 1)], [16 + 0, 1, setting(GAME, 0)],
];
const SWITCHES = [{ settings: 3, first: 1 }, { settings: 2, first: 0 }, { settings: 2, first: 0 }];

// `plates` and `grids`: the pin of each, null where there is none. The dots have the grids 0 to 7 and the digits 8 to 13.
type Chip = { root: string; plates: (number | null)[]; grids: (number | null)[]; inputs: number[]; sounder: number };
const D = 32, O = 16;
const HD38800: Chip = {
  root: 'hmcs40_game(MODEL = 1, CLOCK = 450000)', plates: Array.from({ length: 14 }, (_, n) => n),
  grids: [8, 7, 6, 5, 4, 3, 2, 1, 12, 11, null, null, 10, 9].map((d) => (d === null ? null : D + d)), inputs: [D + 13, D + 14, D + 15], sounder: D,
};
const TMS1670: Chip = {
  root: 'tms1000_tabletop_game(MODEL = 2, CLOCK = 375000)', plates: [null, null, 14, 13, ...Array.from({ length: 8 }, (_, n) => O + n)],
  grids: [null, 6, 5, 4, 3, 2, 1, null, 12, 11, 10, 9, 8, 7], inputs: [0, 1, 2], sounder: 0,
};
const NONE = ALWAYS | 128;
const board = (c: Chip): number[] => [...boardOf({
  plates: c.plates.map((p) => p ?? NONE), grids: c.grids.map((g) => g ?? NONE), idle: [], switches: SWITCHES, loud: ALWAYS, sounder: [{ line: c.sounder, level: 1 }],
  contacts: ASKED.flatMap((keys, n) => keys.map((key, i): Contact => ({ key, line: c.grids[n + 1]!, place: c.inputs[i] }))),
})];
if (Object.values(PLACES).some((p) => [...HD38800.inputs, ...TMS1670.inputs].includes(p))) throw new Error('an input is no pin');

// The display, in thirtieths of the layout's units, with the visitor's side at the bottom: 8 rows of 7 columns of a red dot over a cyan one, and
// six of nine digits, whose segments a to g are the plates 10 to 4.
const UNIT = 30;
const [WIDTH, HEIGHT] = [23.3 * UNIT, 23.6 * UNIT];
const [CYAN, RED] = ['#66fff2', '#ff6626'];
const DIGITS = [4, 6, 10, 12, 16, 18]; // the place of each, down the display, of the grids 8 to 13
// The segments of an upright digit of 45 by 75 dots.
const [LEFT, RIGHT, TOP, MIDDLE, BOTTOM] = [9, 36, 8, 37, 66];
const SEGMENTS: [number, number, number, number][] = [
  [LEFT, TOP, RIGHT, TOP], [RIGHT, TOP, RIGHT, MIDDLE], [RIGHT, MIDDLE, RIGHT, BOTTOM], [LEFT, BOTTOM, RIGHT, BOTTOM], [LEFT, MIDDLE, LEFT, BOTTOM], [LEFT, TOP, LEFT, MIDDLE], [LEFT, MIDDLE, RIGHT, MIDDLE],
];
const segment = (grid: number, plate: number, inside: string): string => `<g><title>${grid}.${plate}</title>${inside}</g>`;
const DRAWING = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><g transform="rotate(180 ${WIDTH / 2} ${HEIGHT / 2}) translate(9 9)">`,
  ...Array.from({ length: 8 * 14 }, (_, n) => {
    const [grid, plate] = [Math.floor(n / 14), n % 14];
    return segment(grid, plate, `<rect x="${UNIT * 2 * (plate >> 1)}" y="${(UNIT * (3 * grid + (plate & 1 ? 0 : 1.15))).toFixed(1)}" width="51" height="27" rx="13.5" fill="${plate & 1 ? RED : CYAN}"/>`);
  }),
  // Turned a quarter to the right in its place of 75 by 45.
  ...DIGITS.flatMap((down, d) => SEGMENTS.map(([x1, y1, x2, y2], s) => segment(8 + d, 10 - s, `<path transform="translate(${20 * UNIT + 75} ${down * UNIT}) rotate(90)" d="M${x1 === x2 ? x1 : x1 + 4} ${y1 === y2 ? y1 : y1 + 4}L${x1 === x2 ? x2 : x2 - 4} ${y1 === y2 ? y2 : y2 - 4}" stroke="${CYAN}" stroke-width="6"/>`))),
  '</g></svg>',
].join('');

// Puts the cartridges after the other sets.
export async function addSelectAGame(to: Sets): Promise<void> {
  const text = new TextDecoder().decode(await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/hash/entex_sag.xml`));
  if (!/^license:CC0-1\.0$/m.test(text)) throw new Error('entex_sag.xml does not state CC0-1.0');
  const place = (name: string, size: number, sha1: string): number => { const known = to.roms.findIndex((r) => r[2] === sha1); return known >= 0 ? known : to.roms.push([name, size, sha1]) - 1; };
  const made: { set: GameSet; chip: Chip }[] = [...text.matchAll(/<software name="(\w+)">([^]*?)<\/software>/g)].map(([, name, body]) => {
    const field = (tag: string): string => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(body)![1];
    const storages: Record<string, string> = { rom: 'rom', 'rom:mpla': 'micro', 'rom:opla': 'output' };
    const loads = [...body.matchAll(/<dataarea name="([^"]*)"[^>]*>([^]*?)<\/dataarea>/g)].flatMap(([, area, inside]): Load[] => {
      const file = /<rom name="([^"]*)"[^>]* size="(\w+)"[^>]* sha1="(\w+)"/.exec(inside)!;
      const more = /<rom offset="(\w+)" size="(\w+)" loadflag="continue"/.exec(inside);
      const [size, rest] = [Number(file[2]), Number(more?.[2] ?? 0)];
      const rom = place(file[1], size + rest, file[3]);
      return [[rom, storages[area], 0, 0, size, 1, 0, 0], ...(more ? [[rom, 'rom', Number(more[1]), size, rest, 1, 0, 0] as Load] : [])];
    });
    const chip = loads.some((l) => l[1] === 'micro') ? TMS1670 : HD38800;
    return { chip, set: { name, title: `${field('description')} (Select-A-Game Machine)`, year: field('year'), maker: field('publisher'), parent: null, root: chip.root, wiring: [], names: {}, data: [], fill: {}, loads } };
  });
  const boards = new Map([HD38800, TMS1670].map((c) => [c, to.data.push(['board', board(c)]) - 1]));
  const drawing = to.roms.length + (to.drawings ??= []).push(DRAWING) - 1;
  const [columns, rows] = [Math.floor((WIDTH * 720) / HEIGHT), 720];
  for (const { set, chip } of made) to.sets.push({ ...set, data: [boards.get(chip)!], glass: { columns, rows, number: [32, 1, 0], drawings: [[drawing, 0, 0, columns, rows]], coats: [] } });
}
