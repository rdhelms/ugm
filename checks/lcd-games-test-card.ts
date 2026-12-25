// UGM's own handheld games for machines/lcd-games, and the check that their buttons, sounder and display are as their boards and
// their drawing say, on each of the four chips. No sold game was compared.
//
// A game asks for the pins K in one column after another and shows what it found there: a segment for each contact, and one each for
// the pins BA and B. The SM510's shows the column 1 also on the pin bs, where what is found in the column 2 makes it blink, and
// sounds with the column 0; the SM511's and SM512's play a note while the first contact of the column 1 is closed.

import { boardOf, PLACES, type Board, type Contact } from './lcd-games-board.ts';
import { assembleSM510 } from './sm510-asm.ts';
import { glassOf } from '../web/glass.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const LCD_GAMES_FILES = ['machines/lcd-games/lcd_games.ugm', 'machines/glass/glass.ugm', 'machines/sm510/sm510.ugm'];

// ---- The programs ----

const times = (n: number, what: (k: number) => string): string => Array.from({ length: n }, (_, k) => what(k)).join('\n');
// Puts the level that `test` skips by in the bit of the RAM's cell.
const pin = (test: string, bit: number): string => `
        ${test}
        T low${bit}
        SM ${bit}
        T done${bit}
low${bit}:
        RM ${bit}
done${bit}:`;
const clear = (row: number): string => `
        LBL ${16 * row}
clear${row}:
        LAX 0
        EXCI 0
        T clear${row}`;

// The SM510's, and with `melody` the SM511's and SM512's, whose pins S change by PTW.
const program = (melody: boolean): string => `
        page 55
        TL start
        page 0
start:${clear(5)}${clear(6)}${clear(7)}
        ${melody ? 'FAST' : 'LAX 0'}
        TL scan
        page 1
scan:   ; a 1 goes through W
        LBL 96
        ${times(8, () => 'WR')}
        WS
${times(8, () => `        ${melody ? 'PTW\n' : ''}        KTA\n        EXCI 0\n        WR`)}
        TL pins
        page 2
pins:
        LBL 112${pin('TAL', 0)}${pin('TB', 1)}
        LBL 97
        LDA 0
        ATL
        LBL 98
        LDA 0
        ATFC
        LBL 97
        LDA 0
        LBL 83
        EXC 0
        TL sound
        page 3
sound:
${melody ? `
        LBL 97
        TMI 0
        T silent
        SME
        TL scan
silent:
        RME` : `
        LBL 96
        LDA 0
        ATR`}
        TL scan`.replace(/(\w+:)\s*;.*/, '$1').replace(/^(\w+:)[ \t]*(?=\S)/gm, '$1\n');

// The SM5A's: the columns are the pins R2 to R4, and R1 is 1 with R3.
const PROGRAM_5A = `
        page 15
loop:
        LBL 0
${times(3, (c) => `        LAX ${[13, 10, 7][c]}
        ATR
        KTA
        EXC 0
        TMI 3
        T none${c}
        LDA 0
        WS
        T next${c}
none${c}:
        LDA 0
        WR
next${c}:`)}
        LAX 0
        EXC 0${pin('TAL', 0)}${pin('TB', 1)}
        LDA 0
        WR
        TW
        T loop`;

const NOTE = 0x35; // with a length of 32/256 s, in the high octave; its tone rises twice in 37 ticks
const MELODY = new Uint8Array(256).fill(NOTE);

// ---- The glass ----

// The drawing has a cell of 60 by 60 dots for each segment, in which stands one of these shapes, and which of the cell's points are in it.
type Shape = { svg: (title: string, colour: string) => string; inside: (x: number, y: number) => boolean; share?: number };
const titled = (element: string, attributes: string) => (title: string, colour: string): string => `<${element} ${attributes} fill="${colour}"><title>${title}</title></${element}>`;
const within = (points: [number, number][]) => (x: number, y: number): boolean =>
  points.reduce((odd, [ax, ay], i) => { const [bx, by] = points[(i + 1) % points.length]; return (ay > y) !== (by > y) && x < ax + ((y - ay) * (bx - ax)) / (by - ay) ? !odd : odd; }, false);
const SHAPES: Shape[] = [
  { svg: titled('rect', 'x="10.5" y="8" width="40" height="30.25"'), inside: (x, y) => x > 10.5 && x < 50.5 && y > 8 && y < 38.25 },
  { svg: titled('circle', 'cx="30" cy="30" r="22"'), inside: (x, y) => Math.hypot(x - 30, y - 30) < 22 },
  { svg: (title, colour) => `<g transform="translate(30 30) rotate(30)" style="fill:${colour}"><title>${title}</title><ellipse rx="25" ry="10"/></g>`,
    inside: (x, y) => { const [u, v] = [x - 30, y - 30], [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]; return ((u * c + v * s) / 25) ** 2 + ((v * c - u * s) / 10) ** 2 < 1; } },
  { svg: titled('polygon', 'points="5,50 30,6 55,50 30,38"'), inside: within([[5, 50], [30, 6], [55, 50], [30, 38]]) },
  { svg: titled('path', 'd="M10 10h40v40h-40zm10 10v20h20v-20z"'), inside: (x, y) => Math.max(Math.abs(x - 30), Math.abs(y - 30)) < 20 && Math.max(Math.abs(x - 30), Math.abs(y - 30)) > 10 },
  { svg: titled('path', 'd="M10 10H50V50H10ZM20 20H40V40H20Z"'), inside: (x, y) => Math.max(Math.abs(x - 30), Math.abs(y - 30)) < 20 },
  { svg: titled('path', 'fill-rule="evenodd" d="M10 10H50V50H10ZM20 20H40V40H20Z"'), inside: (x, y) => Math.max(Math.abs(x - 30), Math.abs(y - 30)) < 20 && Math.max(Math.abs(x - 30), Math.abs(y - 30)) > 10 },
  { svg: titled('path', 'd="M10,30A20 20 0 1 1 30,50L30 30z"'), inside: (x, y) => Math.hypot(x - 30, y - 30) < 20 && !(x < 30 && y > 30) },
  { svg: (title, colour) => `<path style="fill:none;stroke:${colour};stroke-width:6" d="M10 45L30 15"><title>${title}</title></path>`,
    inside: (x, y) => { const t = Math.min(1, Math.max(0, ((x - 10) * 20 - (y - 45) * 30) / 1300)); return Math.hypot(x - 10 - 20 * t, y - 45 + 30 * t) < 3; } },
  // A cubic curve that is a parabola, y = 50 - 40 (1 - ((x - 30) / 20) ^ 2), and the same by its square form.
  { svg: titled('path', 'd="M10 50C23.33333 -3.33333 36.66667 -3.33333 50 50Z"'), inside: (x, y) => x > 10 && x < 50 && y < 50 && y > 50 - 40 * (1 - ((x - 30) / 20) ** 2) },
  { svg: titled('path', 'd="M10 50q20-80 40 0z"'), inside: (x, y) => x > 10 && x < 50 && y < 50 && y > 50 - 40 * (1 - ((x - 30) / 20) ** 2) },
  { svg: titled('rect', 'x="10" y="15" width="40" height="30" rx="10"'), inside: (x, y) => Math.hypot(Math.max(0, Math.abs(x - 30) - 10), Math.max(0, Math.abs(y - 30) - 5)) < 10 },
  { svg: (title, colour) => `<g opacity=".5"><g transform="matrix(0 20 -20 0 30 30)"><rect x="-1" y="-1" width="2" height="1" fill="${colour}" fill-opacity="80%"><title>${title}</title></rect></g></g>`, inside: (x, y) => x > 30 && x < 50 && y > 10 && y < 50, share: 0.4 },
];
const COLOURS: [text: string, colour: number[]][] = [['#000000', [0, 0, 0]], ['#f00', [255, 0, 0]], ['rgb(0, 0, 255)', [0, 0, 255]], ['url(#mean)', [128, 64, 0]]];
const CELL = 60, ACROSS = 9;
const DOTS = 8192; // where the glass has its first dot; the inks of this game all have numbers under 256
const PAPER = [240, 230, 200];
const WHITE = [179, 181, 184];
type Cell = { segment: number; title: string };
type Game = { model: number; board: Board; rom: Uint8Array; cells: Cell[]; glass: Uint8Array };

const drawingOf = (cells: Cell[]): Uint8Array => new TextEncoder().encode(`<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${10 * CELL * ACROSS}" height="${10 * CELL * Math.ceil(cells.length / ACROSS)}" viewBox="0 0 ${CELL * ACROSS} ${CELL * Math.ceil(cells.length / ACROSS)}">
<defs><linearGradient id="mean"><stop offset="0" stop-color="#ff8000"/><stop offset="1" style="stop-color:#000000"/></linearGradient></defs>
<rect width="100000" height="100000" fill="rgb(${PAPER.join()})"/><!-- the paper --><rect width="999" height="999"><title>not of the glass</title></rect>
${cells.map((c, i) => `<g transform="translate(${CELL * (i % ACROSS)},${CELL * Math.floor(i / ACROSS)})">${SHAPES[i % SHAPES.length].svg(c.title, COLOURS[i % 4][0])}</g>`).join('\n')}
</svg>`);

const contact = (c: number, n: number, key: number): Contact => ({ place: 4 * c + n, key });
const KEYS = 21, RESET = 14;
// Every key but the reset's closes one or two contacts of the first `columns`.
const wired = (from: number, columns: number): Contact[] => [
  ...Array.from({ length: 4 * columns }, (_, i) => contact(from + (i >> 2), i & 3, (i % 20) + (i % 20 >= RESET ? 2 : 0))),
  { place: PLACES.BA, key: 3 }, { place: PLACES.B, key: 4 }, { place: PLACES.ACL, key: RESET },
];
const cellsOf = (columns: number, more: [number, number, number][], number: number[], title: (c: number, n: number) => number[]): Cell[] =>
  [...Array.from({ length: 4 * columns }, (_, i) => title(i >> 2, i & 3)), ...more].map((t) => ({ title: t.join('.'), segment: t.reduce((sum, v, k) => sum + v * number[k], 0) }));
const made = (model: number, board: Board, source: string, cells: Cell[], number: number[]): Game => ({
  model, board, rom: assembleSM510(source, model), cells,
  glass: glassOf([{ svg: drawingOf(cells), x: 0, y: 0, width: CELL * ACROSS, height: CELL * Math.ceil(cells.length / ACROSS) }], CELL * ACROSS, CELL * Math.ceil(cells.length / ACROSS), number,
    [{ red: WHITE[0], green: WHITE[1], blue: WHITE[2], covers: false, x: 0, y: 0, width: CELL * ACROSS, height: CELL * Math.ceil(cells.length / ACROSS) }]),
});
const OF_PINS: [number, number, number][] = [[1, 0, 0], [1, 0, 1]];
const BLINKING: [number, number, number][] = [[2, 0, 0], [2, 0, 1], [2, 0, 2], [2, 0, 3]];
const plain: Board = { direct: false, columnsInR: false, sounder: 'R1', tied: false, fixed: null, idle: 3, contacts: wired(0, 8) };
const large = [4, 16, 1];
const first = made(0, plain, program(false), cellsOf(8, [...OF_PINS, ...BLINKING], large, (c, n) => [0, c, n]), large);
const GAMES: { name: string; game: Game }[] = [
  { name: 'SM510', game: first },
  { name: 'SM510, sounder on R2, a fixed column, the column 5 by two pins, B low', game: { ...first, board: { ...plain, direct: true, sounder: 'R2', tied: true, fixed: 8, idle: 1, contacts: [...wired(0, 5), contact(8, 2, 20)] } } },
  ...[1, 2].map((model) => ({
    name: `SM51${model}`,
    game: made(model, { ...plain, direct: true, sounder: 'both', contacts: wired(0, 7) }, program(true), cellsOf(8, [...OF_PINS, ...BLINKING, [3, 3, 0], [3, 3, 1], [3, 3, 2], [3, 3, 3]], large, (c, n) => [0, c, n]), large),
  })),
  { name: 'SM5A', game: made(3, { ...plain, direct: true, columnsInR: true, contacts: wired(0, 3) }, PROGRAM_5A, cellsOf(3, [[8, 0, 0], [8, 1, 0]], [16, 2, 1], (c, n) => [5 + c, n, 0]), [16, 2, 1]) },
];

export const lcdGamesRom = (): Uint8Array => first.rom;
export const lcdGamesBoard = (): Uint8Array => boardOf(first.board);
export const lcdGamesGlass = (): Uint8Array => first.glass;

// ---- What it should show ----

// The segments that are dark while keys are held; those that blink are left out.
function darkOf({ model, board, cells }: Game, held: number[]): { dark: Set<number>; blinks: Set<number> } {
  const closed = new Set(board.contacts.filter((c) => held.includes(c.key)).map((c) => c.place));
  const columnsAt = (step: number): number[] => {
    const pinned = board.sounder === 'both' ? step - 1 : step; // with the sounder on S1, the column 0 is asked for by S2
    return [pinned, ...(board.tied && pinned === 5 ? [4] : []), ...(board.fixed === null ? [] : [board.fixed])];
  };
  const found = (step: number): number => [0, 1, 2, 3].reduce((all, n) => all | (columnsAt(step).some((c) => c >= 0 && closed.has(4 * c + n)) ? 1 << n : 0), 0);
  const pins = (board.idle ^ (closed.has(PLACES.BA) ? 1 : 0) ^ (closed.has(PLACES.B) ? 2 : 0)) & 3;
  const [dark, blinks] = [new Set<number>(), new Set<number>()];
  for (const { title, segment } of cells) {
    const [x, y, z] = title.split('.').map(Number);
    const value = model === 3 ? (x === 8 ? pins : found(x - 5)) >> y : (x === 0 ? found(y) : x === 1 ? pins : x === 2 || model === 2 ? found(1) : 0) >> z;
    if ((value & 1) === 0) continue;
    dark.add(segment);
    if (model !== 3 && x === 2 && (found(2) >> z & 1)) blinks.add(segment);
  }
  return { dark, blinks };
}

export const lcdGamesCard: Check = {
  id: 'lcd-games-test-card',
  machine: 'lcd-games',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(LCD_GAMES_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, wrong: string[]): void => { items.push({ id, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.slice(0, 3) }); };

    // The glass: each shape against points in a dot of it, 16 by 16.
    SHAPES.forEach((shape, i) => {
      const { glass, cells } = first;
      const wrong: string[] = [];
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
        const at = DOTS + 8 * ((Math.floor(i / ACROSS) * CELL + y) * CELL * ACROSS + (i % ACROSS) * CELL + x);
        let points = 0;
        for (let k = 0; k < 256; k++) if (shape.inside(x + ((k & 15) + 0.5) / 16, y + ((k >> 4) + 0.5) / 16)) points++;
        const is = glass[at + 3] === 0 ? 0 : glass[at + 4] / 255, should = (points / 256) * (shape.share ?? 1);
        const ink = [...glass.subarray(8 * glass[at + 3], 8 * glass[at + 3] + 5)], meant = [cells[i].segment, 0, ...COLOURS[i % 4][1].map((v, k) => Math.round((v * WHITE[k]) / 255))];
        const paper = PAPER.map((v, k) => Math.round((v * WHITE[k]) / 255));
        if (Math.abs(is - should) > 0.1) wrong.push(`the dot ${x}, ${y} is covered by ${is.toFixed(2)}, not ${should.toFixed(2)}`);
        else if (is > 0 && ink.join() !== meant.join()) wrong.push(`the dot ${x}, ${y} has the ink ${ink}, not ${meant}`);
        else if (glass[at + 5] !== 0 || paper.some((v, k) => v !== glass[at + k])) wrong.push(`the dot ${x}, ${y} has another ink or paper`);
      }
      judge(`the glass: shape ${i + 1}`, wrong);
    });

    for (const { name, game } of GAMES) {
      const s = new Session(elaborate(files, `lcd_game(MODEL = ${game.model})`), wasm);
      const { glass, rom, model } = game;
      for (const [storage, bytes] of Object.entries({ rom, board: boardOf(game.board), glass, ...(model === 1 || model === 2 ? { melody: MELODY } : {}) })) s.load(storage, bytes);
      const HALF = 16384; // half a second
      const seen = (held: number[], ticks = HALF): { rgba: ArrayLike<number>[]; levels: number[] } => {
        const bits = held.reduce((all, k) => all | (1n << BigInt(k)), 0n);
        s.setInput('p1', bits & 0xffffn);
        s.setInput('p2', bits >> 16n);
        s.run(HALF);
        const { frames, audio } = s.run(ticks);
        return { rgba: frames.map((f) => f.rgba), levels: Array.from(audio[0].channels[0], Number) };
      };
      const colours = (dot: number, dark: (segment: number) => boolean): number[] => [0, 1, 2].map((k) => {
        let v = glass[DOTS + 8 * dot + k];
        for (const n of [3, 5]) {
          const ink = glass[DOTS + 8 * dot + n];
          if (ink !== 0 && dark(glass[8 * ink])) v += ((glass[8 * ink + 2 + k] - v) * glass[DOTS + 1 + 8 * dot + n]) / 255;
        }
        return v;
      });
      const differ = (rgba: ArrayLike<number>, held: number[]): string[] => {
        const { dark, blinks } = darkOf(game, held);
        const wrong: string[] = [];
        if (rgba.length * 2 !== glass.length - DOTS) return [`the picture has ${rgba.length / 4} dots`];
        for (let dot = 0; dot < rgba.length / 4 && wrong.length < 3; dot++) {
          if (blinks.has(glass[8 * glass[DOTS + 3 + 8 * dot]])) continue;
          const should = colours(dot, (n) => dark.has(n));
          if (should.some((v, k) => Math.abs(v - rgba[4 * dot + k]) > 2)) wrong.push(`the dot ${dot % (CELL * ACROSS)}, ${Math.floor(dot / CELL / ACROSS)} is ${[0, 1, 2].map((k) => rgba[4 * dot + k])}, not ${should.map(Math.round)}`);
        }
        return wrong;
      };
      const rises = (levels: number[], from: number, to: number): number => levels.filter((v, i) => i > 0 && levels[i - 1] === from && v === to).length;

      let now = seen([]);
      judge(`${name}: nothing held`, differ(now.rgba.at(-1)!, []));
      const quiet = now.levels;
      const wrong: string[] = [];
      for (let key = 0; key < KEYS + 1; key++) {
        if (key === RESET || key === 15) continue;
        now = seen([key], 1200);
        wrong.push(...differ(now.rgba.at(-1)!, [key]).map((w) => `key ${key}: ${w}`));
      }
      judge(`${name}: each key`, wrong);
      now = seen([0, 1, 7, 18], 1200);
      judge(`${name}: four keys`, differ(now.rgba.at(-1)!, [0, 1, 7, 18]));

      if (model === 0) {
        // R1, or R2, sounds at 4096 Hz, or as it is, while the first contact, or the second, is closed.
        const direct = game.board.direct;
        judge(`${name}: silence`, quiet.every((v) => v === 0) ? [] : ['the level is not always 0']);
        const { levels } = seen([direct ? 1 : 0]);
        const n = rises(levels, 0, 12000);
        judge(`${name}: the sound`, (direct ? levels.every((v) => v === 12000) : Math.abs(n - 2048) <= 1) ? [] : [`the level rises ${n} times`]);
        // Column 1's first contact and the column 2's make a segment blink once a second.
        const both = [game.board.contacts.find((c) => c.place === 4)!.key, game.board.contacts.find((c) => c.place === 8)!.key];
        const dot = CELL * ACROSS * (Math.floor(34 / ACROSS) * CELL + 14) + (34 % ACROSS) * CELL + 30;
        const shades = seen(both, 32768).rgba.map((rgba) => rgba[4 * dot + 1]);
        const [light, dark] = [colours(dot, () => false)[1], colours(dot, () => true)[1]];
        judge(`${name}: a segment that blinks`, Math.abs(Math.max(...shades) - light) <= 2 && Math.abs(Math.min(...shades) - dark) <= 2 ? [] : [`it goes from ${Math.max(...shades)} to ${Math.min(...shades)}, not from ${light} to ${dark}`]);
      } else if (model === 3) {
        judge(`${name}: R1 sounds`, quiet.every((v) => v === 0 || v === 12000) && rises(quiet, 0, 12000) > 50 ? [] : [`the level rises ${rises(quiet, 0, 12000)} times`]);
      } else {
        // With the column 0 on S2, the note plays while the first contact of the column 0 is closed.
        judge(`${name}: S1 sounds`, quiet.every((v) => v === 0 || v === 8000) && rises(quiet, 0, 8000) > 50 ? [] : [`the level rises ${rises(quiet, 0, 8000)} times`]);
        const tone = seen([0]).levels.map((v) => v % 8000);
        const n = rises(tone, 0, 4000);
        judge(`${name}: the melody's note`, Math.abs(n - (2 * HALF) / 37) <= 1 ? [] : [`the level rises ${n} times`]);
      }
      seen([], 1200);
      now = seen([RESET]);
      judge(`${name}: the reset held: the chip stands, with the display as it was`, [...differ(now.rgba.at(-1)!, []), ...(now.levels.every((v) => v === now.levels[0]) ? [] : ['the sounder moves'])]);
      judge(`${name}: the reset let go`, differ(seen([], 1200).rgba.at(-1)!, []));
    }
    return { check: this.id, unit: 'part', items };
  },
};
