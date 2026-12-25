// UGM's own tabletop games for machines/vfd-games, and the check that their buttons, switches, sounder and display are as their boards
// and their drawing say, with each of the chips. No sold game was compared.
//
// A game makes one of its four grids 1 after another. While one is, it copies its first input port, whose contacts are joined to
// the grids, to the pins of four plates for a time. In between it copies what the first grid found to a port that the sounder and
// two plates are joined to, and shows on three other pins its interrupt inputs and one more input.

import { ALWAYS, boardOf, INVERTED, KEY, NEVER, PLACES, setting, type Board } from './vfd-games-board.ts';
import { assembleHMCS40 } from './hmcs40-asm.ts';
import { micro } from './light-games-test-card.ts';
import { assembleTMS1100 } from './tms1100-asm.ts';
import { assembleUCOM4 } from './ucom4-asm.ts';
import { glassOf, type Coat } from '../web/glass.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';

export const VFD_GAMES_FILES = ['machines/vfd-games/vfd_games.ugm', 'machines/glass/glass.ugm', 'machines/hmcs40/hmcs40.ugm', 'machines/ucom4/ucom4.ugm', 'machines/tms1000/tms1000.ugm'];

// ---- The programs ----

const GRIDS = [0, 1, 2, 3];
// The pin `to` as the test `test` says.
const pin = (test: string, to: number): string => `
        ${test}
        BR on${to}
        LYI ${to}
        RED
        BR off${to}
on${to}:
        LYI ${to}
        SED
off${to}:`;
// R0 is the port that is read, R1 the plates, R2 the copy; D0 to D3 the grids, D8 and D9 the interrupt inputs, D10 what D12 is.
const hmcs40 = (words: number): Uint8Array => assembleHMCS40(`
        page 0
show:
        LAR 0
        LRA 1
        LAI 0
wait:
        AI 1
        BR done
        BR wait
done:
        LAI 0
        LRA 1
        RTN
        page ${words / 64 - 1}
start:
${GRIDS.map((g) => `        SEDD ${g}${g === 0 ? '\n        LAR 0\n        LRA 2' : ''}\n        CAL show\n        REDD ${g}`).join('\n')}
${pin('TI0', 8)}${pin('TI1', 9)}
        LYI 12${pin('TD', 10)}
        BR start`, 4096);
// A is the port that is read, C the plates, D the grids, E the copy, F what B is; G0 is 1 once the interrupt input has risen, at which the
// uCOM-44 goes to the place 60 by itself.
const UCOM4 = assembleUCOM4(`
        JMP start
show:
        LDZ 2
        IA
        OP
        LI 0
wait:
        INC
        JCP wait
        LI 0
        OP
        RT
        at 60
risen:
        LDZ 6
        LI 1
        OP
        JMP start
start:
${GRIDS.map((g) => `        LDZ 3\n        LI ${1 << g}\n        OP${g === 0 ? '\n        IA\n        LDZ 4\n        OP' : ''}\n        CAL show\n        LDZ 3\n        LI 0\n        OP`).join('\n')}
        LDZ 1
        IP
        LDZ 5
        OP
        TIT
        JMP start
        JMP risen`);

// K is the port that is read, O0 to O3 the plates, R0 to R3 the grids, R4 to R7 the copy.
const TMS1000 = assembleTMS1100(`
        page 0,15
        GO grid0
${GRIDS.map((g) => `
        page 0,${g}
grid${g}: TCY ${g}
        SETR${g === 0 ? '\n        TKA\n        LDX 0\n        TCY 0\n        TAM' : ''}
        TKA
        TDO
        TCY 6
wait${g}: IYC
        BR done${g}
        BR wait${g}
done${g}: CLA
        TDO
        TCY ${g}
        RSTR
        GO ${g === 3 ? 'copy0' : `grid${g + 1}`}`).join('\n')}
${GRIDS.map((b) => `
        page 0,${4 + b}
copy${b}: LDX 0
        TCY 0
        TBIT1 ${b}
        BR on${b}
        TCY ${4 + b}
        RSTR
        GO ${b === 3 ? 'grid0' : `copy${b + 1}`}
on${b}: TCY ${4 + b}
        SETR
        GO ${b === 3 ? 'grid0' : `copy${b + 1}`}`).join('\n')}`);
const text = (t: string): Uint8Array => new TextEncoder().encode(t);
const TABLES = { micro: text(micro), output: text('.i 5\n.o 8\n1---- 10000000\n-1--- 01000000\n--1-- 00100000\n---1- 00010000\n.e\n') };

// ---- The boards ----

type Pins = { root: string; read: number; plates: number; grids: number; copy: number; more: number[]; int: number[]; other: number; model: number };
const HMCS40 = (model: number): Pins => ({ root: `hmcs40_game(MODEL = ${model}`, read: 0, plates: 4, grids: 32, copy: 8, more: [40, 41, 42], int: [PLACES.INT0, PLACES.INT1], other: 44, model });
const UCOM = (model: number): Pins => ({ root: `ucom4_game(MODEL = ${model}`, read: 0, plates: 0, grids: 4, copy: 8, more: [16, NEVER, 12], int: [PLACES.INT0], other: 4, model });
const TMS = (model: number): Pins => ({ root: `tms1000_tabletop_game(CLOCK = 600000, MODEL = ${model}`, read: 0, plates: 16, grids: 0, copy: 4, more: [NEVER, NEVER, NEVER], int: [], other: 4, model });
// The keys: 0 to 3 close a contact each on the first input pin, one for each grid; 4 to 7 the second pin with two grids, or without the
// third; 8 the third, always; 9 turns the fourth, which is 1 when nothing is held, to 0 with the first grid; 10 and 16 the interrupts, 17 the input
// beside; 18 the reset.
const [RESET, SWITCHES] = [18, [12, 13, 14]];
const boardWith = (p: Pins): Board => ({
  plates: [
    ...GRIDS.map((n) => p.plates + n), ...GRIDS.map((n) => p.plates + n | INVERTED), p.copy, p.copy + 1 | INVERTED, ...p.more,
    KEY | setting(0, 2), KEY | setting(1, 0) | INVERTED, ALWAYS, ALWAYS | INVERTED, KEY | 5, KEY | setting(2, 3),
  ],
  grids: GRIDS.map((g) => p.grids + g),
  idle: [p.read + 3],
  switches: [{ settings: 3, first: 1 }, { settings: 2, first: 0 }, { settings: 4, first: 2 }],
  loud: p.copy + 2,
  sounder: [{ line: p.copy, level: 1 }, { line: p.copy + 1, level: -0.5 }, { line: KEY | 6, level: 0.25 }],
  contacts: [
    ...GRIDS.map((g) => ({ key: g, line: p.grids + g, place: p.read })),
    { key: 4, line: p.grids, place: p.read + 1 }, { key: 4, line: p.grids + 2, place: p.read + 1 }, { key: 7, line: p.grids + 2 | INVERTED, place: p.read + 1 },
    { key: 8, line: ALWAYS, place: p.read + 2 }, { key: 9, line: p.grids, place: p.read + 3 }, { key: setting(1, 1), line: p.grids + 3, place: p.read + 2 },
    ...p.int.map((place, n) => ({ key: n ? 16 : 10, line: ALWAYS, place })), { key: 17, line: ALWAYS, place: p.other }, { key: RESET, line: ALWAYS, place: PLACES.RESET },
  ],
});
const PLATES = 19;

// ---- The glass ----

// A cell of 40 by 30 dots for each segment, with a rectangle in it; two films over a part of them, and a line of print.
const [WIDE, HIGH] = [40, 30];
const [COLUMNS, ROWS] = [WIDE * PLATES, HIGH * GRIDS.length];
const FILMS: Coat[] = [
  { red: 100, green: 255, blue: 200, covers: false, x: 0, y: 0, width: 200, height: ROWS }, { red: 255, green: 128, blue: 255, covers: false, x: 100, y: 0, width: 300, height: 45 },
  { red: 90, green: 80, blue: 70, covers: true, x: 0, y: 40, width: COLUMNS, height: 2 },
];
const COLOURS: [text: string, colour: number[]][] = [['#40ffff', [64, 255, 255]], ['#ff5000', [255, 80, 0]], ['#ffffff', [255, 255, 255]]];
const DRAWING = new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" width="${COLUMNS}" height="${ROWS}">${
  GRIDS.flatMap((g) => Array.from({ length: PLATES }, (_, n) => `<rect x="${WIDE * n + 5}" y="${HIGH * g + 5}" width="${WIDE - 10}" height="${HIGH - 10}" fill="${COLOURS[(g + n) % 3][0]}"><title>${g}.${n}</title></rect>`)).join('\n')}</svg>`);
const GLASS = glassOf([{ svg: DRAWING, x: 0, y: 0, width: COLUMNS, height: ROWS }], COLUMNS, ROWS, [32, 1, 0], FILMS);
// The colour of a dot while its segment is as strong as `share` of 255.
function colourAt(x: number, y: number, share: (grid: number, plate: number) => number): number[] {
  if (y >= 40 && y < 42) return [90, 80, 70];
  const [n, g] = [Math.floor(x / WIDE), Math.floor(y / HIGH)];
  if (x % WIDE < 5 || x % WIDE >= WIDE - 5 || y % HIGH < 5 || y % HIGH >= HIGH - 5) return [0, 0, 0];
  let colour = COLOURS[(g + n) % 3][1];
  if (x < 200) colour = colour.map((v, k) => v * [100, 255, 200][k] / 255);
  if (x >= 100 && x < 400 && y < 45) colour = colour.map((v, k) => v * [255, 128, 255][k] / 255);
  return colour.map((v) => v * share(g, n) / 255);
}

const GAMES: { name: string; pins: Pins; rom: Uint8Array; tables?: Record<string, Uint8Array> }[] = [
  { name: 'HMCS43', pins: HMCS40(0), rom: hmcs40(1024) }, { name: 'HMCS44A', pins: HMCS40(1), rom: hmcs40(2048) }, { name: 'HMCS45A', pins: HMCS40(2), rom: hmcs40(2048) },
  { name: 'uCOM-43', pins: UCOM(0), rom: UCOM4 }, { name: 'uPD557L', pins: UCOM(1), rom: UCOM4 }, { name: 'uCOM-44', pins: UCOM(2), rom: UCOM4 },
  { name: 'TMS1100', pins: TMS(1), rom: TMS1000, tables: TABLES }, { name: 'TMS1400', pins: TMS(2), rom: TMS1000, tables: TABLES },
];
export const vfdGamesRom = (): Uint8Array => GAMES[1].rom;
export const vfdGamesBoard = (): Uint8Array => boardOf(boardWith(GAMES[1].pins));
export const vfdGamesGlass = (): Uint8Array => GLASS;

// ---- What it should show ----

// The level of a line while the keys are held and the switches stand so, for the pins that are 1.
type Now = { held: number[]; switches: number[]; high: Set<number> };
const closes = (what: number, now: Now): boolean => (what < 32 ? now.held.includes(what) : now.switches[(what - 32) >> 3] === (what & 7));
const level = (line: number, now: Now): boolean => (line & KEY ? closes(line & 63, now) : (line & 63) === ALWAYS || now.high.has(line & 63)) !== (line & INVERTED) > 0;
const inputs = (b: Board, now: Now): Set<number> => {
  const closed = new Set(b.contacts.filter((c) => closes(c.key, now) && level(c.line, now)).map((c) => c.place));
  return new Set([...Array(51).keys()].filter((place) => b.idle.includes(place) !== closed.has(place)));
};
// The segments that are on for some of the time, and the pins that the program holds all the time. `rose`: the uCOM-4's interrupt input has risen.
function shown(p: Pins, b: Board, held: number[], switches: number[], rose: boolean): { on: Set<string>; steady: Set<number> } {
  const now: Now = { held, switches, high: new Set() };
  const steady = new Set<number>();
  const read = (g: number): number[] => { const got = inputs(b, { ...now, high: new Set([...steady, p.grids + g]) }); return GRIDS.filter((n) => got.has(p.read + n)); };
  for (const n of read(0)) steady.add(p.copy + n);
  const got = inputs(b, now);
  if (p.root.startsWith('hmcs40')) [PLACES.INT0, PLACES.INT1, p.other].forEach((place, k) => { if (got.has(place)) steady.add(p.more[k]); });
  else {
    if (rose) steady.add(p.more[0]);
    if (p.model !== 1 && got.has(p.other)) steady.add(p.more[2]);
  }
  const on = new Set<string>();
  for (const g of GRIDS) {
    const high = new Set([...steady, p.grids + g, ...read(g).map((n) => p.plates + n)]);
    b.plates.forEach((line, n) => { if (n >= 4 && n < 8 ? !high.has(p.plates + n - 4) : level(line, { ...now, high })) on.add(`${g}.${n}`); });
  }
  return { on, steady };
}

// The parts of the time in which the first grid and the first plate are both 1, and the first grid is, from the levels of the chip's pins.
function timesOf(s: Session, p: Pins): { plate: number; grid: number } {
  const TIME = 20000;
  let [plate, grid] = [0, 0];
  for (let n = 0; n < TIME; n++) {
    s.machine.settle();
    const pins = s.machine.signal('front.pins');
    if ((pins >> BigInt(p.grids)) & 1n) { grid++; if ((pins >> BigInt(p.plates)) & 1n) plate++; }
    s.machine.clock();
  }
  return { plate: plate / TIME, grid: grid / TIME };
}

export const vfdGamesCard: Check = {
  id: 'vfd-games-test-card',
  machine: 'vfd-games',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = await Promise.all(VFD_GAMES_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const items: ItemResult[] = [];
    const judge = (id: string, wrong: string[]): void => { items.push({ id, passed: wrong.length === 0 ? 1 : 0, total: 1, failures: wrong.slice(0, 3) }); };
    const TICKS = 100000; // in a second

    for (const { name, pins, rom, tables } of GAMES) {
      const board = boardWith(pins);
      const start = (full: number): Session => {
        const s = new Session(elaborate(files, `${pins.root}, FULL = ${full})`), wasm);
        for (const [storage, bytes] of Object.entries({ rom, board: boardOf(board), glass: GLASS, ...tables })) s.load(storage, bytes);
        return s;
      };
      // A plate whose pin is 0 only while the plate's own pin is 1 is dimmed by the time between two grids alone, so that it glows a little: those
      // are not looked at here where their input is 1.
      const s = start(10);
      const hold = (session: Session, keys: number[]): void => {
        const bits = keys.reduce((all, k) => all | (1n << BigInt(k)), 0n);
        session.setInput('p1', bits & 0xffffn);
        session.setInput('p2', bits >> 16n);
      };
      const seen = (keys: number[], ticks = 5000): { rgba: ArrayLike<number>; levels: number[] } => {
        hold(s, keys);
        s.run(TICKS / 5);
        const { frames, audio } = s.run(ticks);
        return { rgba: frames.at(-1)!.rgba, levels: Array.from(audio[0].channels[0], Number) };
      };
      const differ = (rgba: ArrayLike<number>, on: Set<string>, unsure: Set<string> = new Set()): string[] => {
        const wrong: string[] = [];
        if (rgba.length !== 4 * COLUMNS * ROWS) return [`the picture has ${rgba.length / 4} dots`];
        for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLUMNS && wrong.length < 3; x++) {
          if (unsure.has(`${Math.floor(y / HIGH)}.${Math.floor(x / WIDE)}`)) continue;
          const should = colourAt(x, y, (g, n) => (on.has(`${g}.${n}`) ? 255 : 0));
          const is = [0, 1, 2].map((k) => rgba[4 * (y * COLUMNS + x) + k]);
          if (should.some((v, k) => Math.abs(v - is[k]) > 2)) wrong.push(`the dot ${x}, ${y} is ${is}, not ${should.map(Math.round)}`);
        }
        return wrong;
      };
      const switches = [1, 0, 2];
      let rose = false;
      const check = (keys: number[]): string[] => {
        if (keys.includes(10)) rose = true;
        const { on } = shown(pins, board, keys, switches, rose);
        const unsure = new Set([...on].flatMap((x) => { const [g, n] = x.split('.').map(Number); return n < 4 ? [`${g}.${n + 4}`] : []; }));
        return differ(seen(keys).rgba, on, unsure);
      };

      judge(`${name}: nothing held`, check([]));
      judge(`${name}: each key`, [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 16, 17].flatMap((k) => check([k]).map((w) => `key ${k}: ${w}`)));
      judge(`${name}: keys together`, [[0, 4, 7], [1, 2, 3, 8, 9], [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 16, 17]].flatMap((k) => check(k).map((w) => `keys ${k}: ${w}`)));
      judge(`${name}: the reset held: no grid is on`, differ(seen([RESET]).rgba, new Set()));
      rose = false;
      judge(`${name}: the reset let go`, check([]));
      const turns = [[0, 2], [1, 1], [2, 3], [0, 0], [2, 0], [0, 1], [1, 0]].flatMap(([which, to]) => { switches[which] = to; seen([SWITCHES[which]]); return check([]).map((w) => `switch ${which + 1} at ${to}: ${w}`); });
      judge(`${name}: the switches`, turns);

      // The sounder: what its lines add while the loudness is full; and after that it dies away by 1/51 in each 1/1000 s.
      const FULL = 12000;
      const steady = ([[[0, 8], 1], [[4, 8], -0.5], [[0, 4, 8], 0.5], [[0, 4, 6, 8], 0.75], [[6, 8], 0.25], [[8], 0]] as [number[], number][])
        .flatMap(([keys, v]) => { const { levels } = seen(keys); return levels.every((l) => Math.abs((l << 16 >> 16) - v * FULL) <= 2) ? [] : [`keys ${keys}: the level is ${levels[0] << 16 >> 16}, not ${v * FULL}`]; });
      judge(`${name}: the sounder's levels`, steady);
      seen([0, 8]);
      hold(s, [0]);
      const fading = Array.from(s.run(TICKS / 10).audio[0].channels[0], Number);
      const at = (ms: number): number => fading[Math.round(ms * TICKS / 1000)];
      judge(`${name}: the loudness dies away`, [20, 50, 90].flatMap((ms) => { const should = FULL * (50 / 51) ** ms; return Math.abs(at(ms) - should) < 0.06 * should + 20 ? [] : [`after ${ms} ms the level is ${at(ms)}, not ${Math.round(should)}`]; }));

      // As bright as the time that it is on: the first plate with the first grid, and that grid with the plate that is always 1.
      const slow = start(1000);
      hold(slow, [0]);
      slow.run(TICKS / 2);
      const { frames } = slow.run(TICKS / 5);
      const mean = (n: number): number => frames.reduce((sum, f) => sum + f.rgba[4 * (15 * COLUMNS + WIDE * n + 20) + 1] / colourAt(WIDE * n + 20, 15, () => 255)[1], 0) / frames.length;
      const [part, whole] = [mean(0), mean(15)];
      const { plate, grid } = timesOf(slow, pins);
      judge(`${name}: the brightness`, Math.abs(part - plate) < 0.02 && Math.abs(whole - grid) < 0.02 && part > 0.05 ? [] : [`a segment has ${part.toFixed(3)} and ${whole.toFixed(3)} of its colour, and is on ${plate.toFixed(3)} and ${grid.toFixed(3)} of the time`]);
    }
    return { check: this.id, unit: 'part', items };
  },
};
