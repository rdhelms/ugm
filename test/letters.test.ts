// Reading the words of a machine's picture (src/letters.ts), and putting together what a game says from one picture to the
// next (web/transcript.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { interpreter, Session } from '../src/index.ts';
import { fontsIn, linesOf, memoriesOf, OWN_FONT, shapesOf, undoubled, type Line, type Picture } from '../src/letters.ts';
import { wasm } from '../src/wasm.ts';
import { paragraphsOf, Transcript } from '../web/transcript.ts';
import { machineDesign, root } from './load.ts';

const FONT = Uint8Array.from({ length: 95 * 8 }, (_, i) => parseInt(OWN_FONT.slice(2 * i, 2 * i + 2), 16));
const glyph = (c: string): number[] => [...FONT.subarray((c.charCodeAt(0) - 32) * 8).subarray(0, 8)];

// Bytes without a meaning, the same ones in every run: a 32-bit xorshift's.
function noise(length: number, seed = 1): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    out[i] = seed >>> 11;
  }
  return out;
}

// A picture with lines of text at places, each character `rows` high: its letter's pixels in one colour, on another.
function drawnWith(width: number, height: number, lines: { x: number; y: number; text: string }[], rowsOf: (c: string) => number[] = glyph, back: (x: number, y: number) => number = () => 0xff000000): Picture {
  const pixels = Uint32Array.from({ length: width * height }, (_, i) => back(i % width, Math.floor(i / width)));
  for (const { x, y, text } of lines) [...text].forEach((c, k) => rowsOf(c).forEach((row, j) => {
    for (let i = 0; i < 8; i++) if ((row >> (7 - i)) & 1) pixels[(y + j) * width + x + 8 * k + i] = 0xffffffff;
  }));
  return { width, height, pixels };
}
const read = (memory: Uint8Array, picture: Picture, per = 1): string[] => {
  const fonts = fontsIn({ path: 'rom', bytes: memory, per });
  return linesOf(undoubled(picture), fonts, shapesOf(fonts)).map((l) => l.text);
};

test('UGM\'s own letters, which others are compared with, are those of machines/kit/font.ugm', () => {
  const rows = [...readFileSync(join(root, 'machines/kit/font.ugm'), 'utf8').matchAll(/^ {2}0b([01]{8}),$/gm)].map((m) => parseInt(m[1], 2));
  assert.deepEqual([...FONT], rows);
});

const TEXT = ['Hello, World! 1986', 'PRESS START'];
const PICTURE = drawnWith(160, 144, [{ x: 8, y: 16, text: TEXT[0] }, { x: 33, y: 101, text: TEXT[1] }]);
const turned = (b: number): number => Array.from({ length: 8 }, (_, i) => ((b >> i) & 1) << (7 - i)).reduce((a, c) => a | c, 0);

// The ways in which a machine's memory may hold the letters: the bytes of each, from the 8 rows of a character's picture.
const WAYS: Record<string, (rows: number[], k: number) => number[]> = {
  'a byte for each row': (rows) => rows,
  'the leftmost pixel in the lowest bit': (rows) => rows.map(turned),
  'the pixels of the letters 0': (rows) => rows.map((r) => ~r & 255),
  'two bits for each pixel, all of the first bits first': (rows) => [...rows, ...rows.map(() => 0)],
  'two bits for each pixel, side by side': (rows) => rows.flatMap((r) => [r, r]),
  'four bits for each pixel, side by side': (rows) => [...rows.flatMap((r) => [r, 0]), ...rows.flatMap(() => [0, 0])],
  'a byte for each pixel': (rows) => rows.flatMap((r) => Array.from({ length: 8 }, (_, i) => 7 * ((r >> (7 - i)) & 1))),
  'letters with a shadow, whose colour is another': (rows) => rows.flatMap((r, j) => {
    const shadow = ((rows[j - 1] ?? 0) >> 1) & ~r;
    return Array.from({ length: 8 }, (_, i) => ((r >> (7 - i)) & 1 ? 9 : (shadow >> (7 - i)) & 1 ? 4 : 0));
  }),
};
for (const [way, of] of Object.entries(WAYS)) test(`letters are found among other bytes, and the words drawn with them are read: ${way}`, () => {
  const letters = Array.from({ length: 95 }, (_, k) => of(glyph(String.fromCharCode(32 + k)), k)).flat();
  const memory = noise(40000);
  memory.set(letters, 9003 - (9003 % 8));
  assert.deepEqual(read(memory, PICTURE), TEXT);
});

test('letters in elements of 16 bits are found whichever byte of an element comes first', () => {
  const memory = noise(8192);
  for (let i = 0; i < FONT.length; i++) memory[(1024 + i) ^ 1] = FONT[i];
  assert.deepEqual(read(memory, PICTURE, 2), TEXT);
});

test('letters twice as tall, and a picture whose every pixel is doubled, are read', () => {
  const tall = (c: string): number[] => glyph(c).flatMap((r) => [r, r]);
  const memory = noise(8192);
  memory.set([...TEXT.join(''), ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(() => 0), 0);
  Array.from({ length: 95 }, (_, k) => tall(String.fromCharCode(32 + k))).forEach((g, k) => memory.set(g, 2048 + 16 * k));
  assert.deepEqual(read(memory, drawnWith(160, 144, [{ x: 8, y: 16, text: TEXT[0] }], tall)), [TEXT[0]]);
  const { width, height, pixels } = PICTURE;
  const doubled = { width: 2 * width, height: 2 * height, pixels: Uint32Array.from({ length: 4 * width * height }, (_, i) => pixels[(Math.floor(i / (4 * width)) * width) + ((i % (2 * width)) >> 1)]) };
  assert.deepEqual(read(FONT.slice(), doubled), TEXT);
});

test('a game that holds only the letters that it writes, without J, Q or Z, is read too', () => {
  const memory = noise(65536);
  [...'ABCDEFGHIKLMNOPRSTUVWXY>'].forEach((c, k) => memory.set(glyph(c), 4096 + 16 * k));
  assert.deepEqual(read(memory, drawnWith(160, 144, [{ x: 8, y: 16, text: '> TRACK' }, { x: 8, y: 32, text: 'NEO CITY' }])), ['TRACK', 'NEO CITY']);
});

test('no letters are found in bytes that hold none, and no words in a picture that shows none', () => {
  assert.deepEqual(fontsIn({ path: 'rom', bytes: noise(2 ** 19), per: 1 }), []);
  assert.deepEqual(read(FONT.slice(), drawnWith(160, 144, [], glyph, (x, y) => 0xff000000 | ((x * 7) ^ (y * 13)))), []);
});

test('the words that a machine shows are read from what it keeps, alike on the reference interpreter and on WebAssembly', () => {
  for (const executor of [interpreter, wasm]) {
    const session = new Session(machineDesign('sparkfall', 'sparkfall'), executor);
    const frame = session.run(150_000).frames.at(-1)!;
    const fonts = memoriesOf(session.design, session.machine).flatMap(fontsIn);
    const { width, height, rgba } = frame;
    const words = linesOf(undoubled({ width, height, pixels: new Uint32Array(rgba.slice().buffer) }), fonts, shapesOf(fonts)).map((l) => l.text);
    assert.deepEqual(words, ['HI 00000', 'SPARKFALL', 'CATCH THE SPARKS', 'MIND THE STONES', 'PRESS START']);
  }
});

// The lines of a screen of rows of 8 pixels each, as a picture shows them.
const screen = (...rows: (string | null)[]): Line[] => rows.flatMap((text, k) => (text === null || text === '' ? [] : [{ text, x: 8 * (text.length - text.trimStart().length), y: 8 * k, width: 8 * text.trim().length, height: 8 }]))
  .map((l) => ({ ...l, text: l.text.trim() }));
const saidIn = (...pictures: Line[][]): string[] => {
  const t = new Transcript();
  for (const p of pictures) t.see(p);
  return paragraphsOf(t.said).map((p) => p.text);
};

test('what a game says is one text: a line that moves up the screen is said once, and one that a line takes the place of stays', () => {
  assert.deepEqual(saidIn(screen('West of House', 'There is a mailbox here.', '>'), screen('There is a mailbox here.', '>open mailbox', 'It holds a leaflet.', '>')),
    ['West of House', 'There is a mailbox here.', '>open mailbox', 'It holds a leaflet.', '>']);
  assert.deepEqual(saidIn(screen('PRESS START'), screen('GET READY'), screen('GAME OVER')), ['PRESS START', 'GET READY', 'GAME OVER']);
});

test('a line written letter by letter, one that blinks, and one whose numbers count are each one line', () => {
  assert.deepEqual(saidIn(screen('W'), screen('Wel'), screen('Welcome'), screen('Welcome!')), ['Welcome!']);
  assert.deepEqual(saidIn(screen('PRESS START'), screen(null), screen('PRESS START'), screen(null), screen('PRESS START')), ['PRESS START']);
  assert.deepEqual(saidIn(screen('SCORE 000'), screen('SCORE 010'), screen('SCORE 120')), ['SCORE 120']);
});

test('a line that had no room for its next word goes on in the one below it, and the entries of a list do not', () => {
  assert.deepEqual(saidIn(screen('You are in an open field west', 'of a white house, with a', 'boarded front door.', '', 'There is a small mailbox.')), ['You are in an open field west of a white house, with a boarded front door.', 'There is a small mailbox.']);
  assert.deepEqual(saidIn(screen('NEW GAME', 'LOAD', 'OPTIONS FOR ALL THE PLAYERS')), ['NEW GAME', 'LOAD', 'OPTIONS FOR ALL THE PLAYERS']);
});
