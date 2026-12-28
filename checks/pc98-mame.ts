import { elaborate } from '../src/elaborate.ts';
import { Session, type VideoFrame } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import type { Tier } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { EGC_OFF, EGC_ON, egc, movements, noise, PLANES, random } from './pc98-egc.ts';
import { LOG, LOGGED, program, SCENE, type Step } from './pc98-programs.ts';

export const MAME_REVISION = 'mame0270';
export const MAME_SET = 'pc9801bx2';
export const HELD = 3;

// ----- the programs ------------------------------------------------------------------------------------------------------

export type Run = { name: string; steps: Step[] };
const run = (name: string, ...steps: (Step | Step[])[]): Run => ({ name, steps: steps.flatMap((s) => (s !== 'show' && Array.isArray(s[0]) ? s as Step[] : [s as Step])) });

// A command of the text's uPD7220 (0x60) or of the graphics' (0xA0), and its parameters.
const gdc = (at: 0x60 | 0xa0, command: number, ...parameters: number[]): Step[] =>
  [['o', at + 2, command], ...(parameters.length > 0 ? [['o', at, ...parameters] as Step] : [])];
const text = (command: number, ...p: number[]): Step[] => gdc(0x60, command, ...p);
const graph = (command: number, ...p: number[]): Step[] => gdc(0xa0, command, ...p);
const word = (n: number): [number, number] => [n & 0xff, (n >> 8) & 0xff];
// Two areas of the screen: where each begins, and its rasters.
const areas = (...list: [number, number][]): number[] => list.flatMap(([at, lines]) => [...word(at), ...word(lines << 4)]);
const colours = (list: readonly number[]): Step[] => list.flatMap((c, i): Step[] => [['o', 0xa8, i], ['o', 0xaa, (c >> 8) & 15], ['o', 0xac, (c >> 4) & 15], ['o', 0xae, c & 15]]);

const TEXT = 0xa0000, ATTRIBUTES = 0xa2000;
const PLANE_WORDS = 0x4000;
const clear = (at: number, words: number, value = 0): Step => ['fill', at, words, 0, 0, value];
const wipe: Step[] = [['o', 0x7c, 0], ...PLANES.map((p) => clear(p, PLANE_WORDS))];
const PALETTE = [0x000, 0x00f, 0x0f0, 0x0ff, 0xf00, 0xf0f, 0xff0, 0xfff, 0x777, 0x00a, 0x0a0, 0x0aa, 0xa00, 0xa0a, 0xaa0, 0x369];

// The picture of 640 x 400 at 24.83 kHz, with both layers on, no cursor, both screens empty, and 16 colours.
const START: Step[] = [
  ...text(0x0c), ...graph(0x0c), ...text(0x0e, 0x10, 0x4e, 0x07, 0x25, 0x07, 0x07, 0x90, 0x65), ...text(0x6f), ...text(0x47, 80),
  ...graph(0x0e, 0x02, 0x26, 0x03, 0x11, 0x83, 0x07, 0x90, 0x65), ...graph(0x6e), ...graph(0x47, 40), ...text(0x46, 0), ...graph(0x46, 0), ...graph(0x4a, 0xff, 0xff),
  ...text(0x70, ...areas([0, 400], [0, 400])), ...graph(0x70, ...areas([0, 400], [0, 400])), ...text(0x4b, 0x0f, 0, 0x7b),
  ['o', 0x70, 0, 0], ['o', 0x72, 15], ['o', 0x74, 16], ['o', 0x76, 0], ['o', 0x78, 0], ['o', 0x7a, 0],
  ['o', 0x68, 0, 1, 4, 7, 8, 0x0a, 0x0c, 0x0f], ['o', 0x68, 1, 8], ['o', 0x7c, 0], ['o', 0xa4, 0], ['o', 0xa6, 0], ['o', 0x6a, 1, 7, 4, 6],
  clear(TEXT, 0x1000), clear(ATTRIBUTES, 0xff0, 0xe0), ...wipe, ...colours(PALETTE), ...text(0x0d), ...graph(0x0d),
];

// A drawing of the graphics' uPD7220: where it begins (a word's place, and the dot in it), its figure, and what it draws with.
type Figure = { at: number; dot: number; way: number; figure: number; dc: number; d?: number; d2?: number; d1?: number; dm?: number };
const FINISHED: Step = ['until', 0xa0, 0x0c, 0x04];
function draw({ at, dot, way, figure, dc, d = 8, d2 = 8, d1 = 0x3fff, dm = 0x3fff }: Figure, start = 0x6c): Step[] {
  return [...graph(0x49, ...word(at), (at >> 16) | (dot << 4)), ...graph(0x4c, way | (figure << 3), ...word(dc), ...word(d), ...word(d2), ...word(d1), ...word(dm)), ...graph(start), FINISHED];
}
const line = (at: number, dot: number, way: number, long: number, short: number): Step[] =>
  draw({ at, dot, way, figure: 1, dc: long, d: (2 * short - long) & 0x3fff, d2: (2 * (short - long)) & 0x3fff, d1: 2 * short });

const KANJI: Step = ['w', TEXT, ...Array.from({ length: 80 * 12 }, (_, i) => { const n = (i >> 1) * 5; return ((0x21 + (n % 94)) << 8) | (0x10 + ((n / 94) | 0) % 60); })];
const LETTERS: Step = ['fill', TEXT, 2000, 5, 0x00ff, 0];
const readPlanes = (words: number, at = 0): Step[] => PLANES.map((p) => ['r', p + at, words]);

const every = <T>(list: readonly T[], f: (item: T, n: number) => Step[]): Step[] => list.flatMap((item, n) => f(item, n));

export const RUNS: Run[] = [
  run('the text: characters of 8 and of 16 dots, their colours, and those shown the other way round', START,
    LETTERS, ['fill', ATTRIBUTES, 2000, 6, 0xe5, 0], 'show', KANJI, 'show'),
  run('the text: 20 rows, 40 columns, no text at all, and characters of 8 x 8 dots', START, LETTERS, ['fill', ATTRIBUTES, 2000, 6, 0xe5, 0],
    ['o', 0x68, 5], 'show', clear(ATTRIBUTES, 2000, 0xa1), KANJI, 'show', ['o', 0x68, 4], text(0x4b, 0x13, 0, 0x7b), ['o', 0x72, 19], 'show', ['o', 0x68, 0x0e], 'show'),
  run('the text: two areas of the screen, each from its own row', START, LETTERS, ['fill', ATTRIBUTES, 2000, 6, 0xe5, 0],
    text(0x70, ...areas([80 * 12, 160], [80 * 2, 240])), 'show'),
  run('characters that a program draws', START, ['o', 0x68, 0x0b],
    every([0x21, 0x22, 0x5f, 0x7e], (c, n): Step[] => [['o', 0xa1, c], ['o', 0xa3, 0x56 + (n & 1)], ...Array.from({ length: 32 }, (_, y): Step[] => [['o', 0xa5, (y & 15) | (y < 16 ? 0x20 : 0)], ['o', 0xa9, (y * 37 + n * 91) & 0xff]]).flat()]),
    clear(ATTRIBUTES, 80, 0xe1), ['w', TEXT, 0x2156, 0xa156, 0x2257, 0xa257, 0x5f56, 0xdf56, 0x7e57, 0xfe57], ['o', 0x68, 0x0a], 'show'),
  run('the graphics: 16 colours of 4096, both pages, and two areas', START, noise(3), ['o', 0xa6, 1], noise(8), ['o', 0xa6, 0], 'show', ['o', 0xa4, 1], 'show',
    graph(0x70, ...areas([40 * 100, 120], [40 * 7, 280])), 'show', ['o', 0xa4, 0], 'show', ['o', 0x68, 0x0e], 'show'),
  run('the graphics: 8 colours', START, noise(4), ['o', 0x6a, 0], ['o', 0xa8, 0x37], ['o', 0xaa, 0x15], ['o', 0xac, 0x26], ['o', 0xae, 0x04], 'show', ['o', 0xa8, 0x01], ['o', 0xaa, 0x62], ['o', 0xac, 0x53], ['o', 0xae, 0x74], 'show'),
  run('text over graphics', START, noise(5), LETTERS, ['fill', ATTRIBUTES, 2000, 6, 0xe5, 0], 'show'),
  run('the GRCG', START, noise(6), ['o', 0x7c, 0x80], ['o', 0x7e, 0x55, 0xf0, 0x0f, 0xa3], ['fill', 0xa8000, 400, 1, 0xffff, 0], ['b', 0xa8401, 1, 2, 3], ['r', 0xa8000, 300], ['r', 0xb0400, 300],
    ['o', 0x7c, 0xc5], ['o', 0x7e, 0x12, 0x34, 0x56, 0x78], ['fill', 0xa8800, 400, 2, 0xffff, 0], ['b', 0xb0c01, 0xf1, 0x72, 0x3c], ['o', 0x7c, 0xc0], ['fill', 0xb8c00, 300, 9, 0xffff, 0], ['o', 0x7c, 0x8a], ['r', 0xa8000, 300],
    ['o', 0x7c, 0], 'show', readPlanes(1800)),
  run('the uPD7220 draws lines', START, every([0, 1, 2, 3, 4, 5, 6, 7], (way) => every([[100, 0], [90, 31], [77, 77], [60, 59], [1, 1]] as const, ([long, short], n) =>
    line(0x4000 + (n % 3) * 0x4000 + 40 * 200 + 12 + n * 3, (way * 3 + n) & 15, way, long, short))), 'show', readPlanes(PLANE_WORDS)),
  run('the uPD7220 draws in each of its four ways, and with dots left out', START, noise(7), every([0x20, 0x21, 0x22, 0x23], (mode, n) => [...graph(mode), ...graph(0x78, 0x35, 0xc7),
    ...line(0x4000 + 40 * (40 + n * 60) + 2, 5, 0, 200, 50), ...line(0x8000 + 40 * (40 + n * 60) + 8, 5, 2, 300, 0), ...line(0xc000 + 40 * (40 + n * 60) + 20, 9, 1, 55, 20)]), 'show', readPlanes(PLANE_WORDS)),
  run('the uPD7220 draws rectangles and arcs', START, every([0, 1, 2, 3, 4, 5, 6, 7], (way) => [...draw({ at: 0x4000 + 40 * 200 + 20, dot: way, way, figure: 8, dc: 3, d: 50 + way, d2: 30 + way, d1: 0x3fff, dm: 50 + way }),
    ...draw({ at: 0x8000 + 40 * 200 + 20, dot: 3, way, figure: 4, dc: 57, d: 79, d2: 158, d1: 0x3fff, dm: 0 }), ...draw({ at: 0xc000 + 40 * 200 + 10, dot: 3, way, figure: 4, dc: 30, d: 79, d2: 158, d1: 0x3fff, dm: 12 })]), 'show', readPlanes(PLANE_WORDS)),
  run('the uPD7220 draws characters and fills areas', START, graph(0x78, 0x81, 0x42, 0x24, 0x18, 0x7e, 0xc3, 0x99, 0xf0), every([0, 1, 2, 3, 4, 5, 6, 7], (way) => [
    ...draw({ at: 0x4000 + 40 * 200 + 3 + way * 4, dot: way, way, figure: 2, dc: 7, d: 8, d2: 8 }, 0x68), ...draw({ at: 0x8000 + 40 * 200 + 3 + way * 4, dot: way, way, figure: 2, dc: 19, d: 20, d2: 20 }, 0x68),
    ...draw({ at: 0xc000 + 40 * 200 + 3 + way * 4, dot: way, way, figure: 18, dc: 7, d: 8, d2: 8 }, 0x68)]), 'show', readPlanes(PLANE_WORDS)),
  run('the uPD7220 draws through the GRCG', START, noise(12), ['o', 0x7c, 0xc4], ['o', 0x7e, 0xff, 0x00, 0xff, 0x5a], line(0x4000 + 40 * 30, 4, 0, 300, 101), ['o', 0x7c, 0], 'show', readPlanes(PLANE_WORDS)),
  ...[1, 2, 3].map((seed) => run(`the EGC, words on words, part ${seed}`, START, noise(20 + seed), EGC_ON, movements('aligned', seed), EGC_OFF, 'show', readPlanes(PLANE_WORDS))),
  ...[1, 2, 3].map((seed) => run(`the EGC, any dots on any dots, part ${seed}`, START, noise(30 + seed), EGC_ON, movements('shifted', seed), EGC_OFF, 'show', readPlanes(PLANE_WORDS))),
  ...[1, 2].map((seed) => run(`the EGC, words of the processor on any dots, part ${seed}`, START, noise(40 + seed), EGC_ON, movements('processor', seed), EGC_OFF, 'show', readPlanes(PLANE_WORDS))),
  run('the EGC, bytes on bytes', START, noise(45), EGC_ON, movements('bytes', 1), EGC_OFF, 'show', readPlanes(PLANE_WORDS)),
  run('the EGC compares colours, and reads one plane', START, noise(50), EGC_ON, egc(0xfff0, 0x40ff, 0x2000, 5, null, 0), ['r', 0xa8000, 400], egc(null, 0x20ff, null, null, null, 9), ['r', 0xa8000, 400],
    every([0, 1, 2, 3], (p) => [...egc(null, p << 8, 0, null, null, null, 0, 15), ['r', 0xb0000, 200]]), EGC_OFF),
];

// ----- what they give ----------------------------------------------------------------------------------------------------

export type Picture = { width: number; height: number; rgb: Uint8Array };
export type Result = { pictures: string; log: string };

export function hashesOf(pictures: Picture[], log: Uint16Array): Result {
  const parts = pictures.flatMap((p) => [new Uint8Array(Uint32Array.of(p.width, p.height).buffer), p.rgb]);
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return { pictures: sha256(all), log: sha256(new Uint8Array(log.buffer, log.byteOffset, log.byteLength)) };
}

function pictureOf({ width, height, rgba }: VideoFrame): Picture {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) { rgb[j] = rgba[i]!; rgb[j + 1] = rgba[i + 1]!; rgb[j + 2] = rgba[i + 2]!; }
  return { width, height, rgb };
}

// The characters of both: 16 bytes or more of each are its own, so that one in another's place shows.
export function characters(bytes: number): Uint8Array {
  const below = random(98);
  return Uint8Array.from({ length: bytes }, () => below(256));
}

export const FONT_BYTES = 288768;
const LIMIT = 60 * 2_750_000; // ticks: a minute

// What UGM gives for a run.
export function played(s: Session, { steps }: Run): { pictures: Picture[]; log: Uint16Array } {
  const rom = program(steps), bios = new Uint8Array(65536);
  bios.set(rom);
  bios.set(rom, 32768);
  s.load('bios', bios);
  s.load('characters', characters(FONT_BYTES));
  s.load('rhythm', new Uint8Array(8192));
  const slot = s.machine.memSlot('ram');
  const read = (at: number, bytes: number): Uint8Array => { const out = new Uint32Array(bytes); s.machine.copyMemory(slot, out, at); return Uint8Array.from(out); };
  const word = (at: number): number => { const [low, high] = read(at, 2); return low! | (high! << 8); };
  const pictures: Picture[] = [];
  for (let shown = 0, frames = 0; s.tick < LIMIT;) {
    const out = s.run(200_000, { untilFrame: true }).frames;
    const now = word(SCENE);
    if (now === 0xffff) break;
    if (now !== shown) { shown = now; frames = 0; } else if (out.length > 0 && ++frames === HELD && shown > 0) pictures.push(pictureOf(out[0]!));
  }
  return { pictures, log: new Uint16Array(read(LOG, word(LOGGED + 2) * 16 + word(LOGGED) - LOG).buffer) };
}
