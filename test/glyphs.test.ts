// Checks of checks/glyphs.ts, the exact reader of a frame's text, on a font made up here: it reads back what the font
// drew, and stops with an error, never a guess, at a cell that is no character of the font.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readText, type BitmapFont, type Frame } from '../checks/glyphs.ts';

// A font 5 pixels high, each character's rows drawn as text ('#' ink, '.' paper).
const font = (chars: Record<string, string[]>): BitmapFont => ({
  height: 5,
  glyphs: new Map(Object.entries(chars).map(([c, rows]) => [c, { width: rows[0].length, pixels: Uint8Array.from(rows.join(''), (p) => (p === '#' ? 1 : 0)) }])),
});
const FONT = font({
  ' ': ['...', '...', '...', '...', '...'],
  L: ['#...', '#...', '#...', '###.', '....'],
  T: ['###.', '.#..', '.#..', '.#..', '....'],
  O: ['###.', '#.#.', '#.#.', '###.', '....'],
  '1': ['.#.', '##.', '.#.', '.#.', '...'],
  '7': ['###.', '..#.', '.#..', '.#..', '....'],
});

const PAPER = 0xFF2040A0, INK = 0xFFFFFFFF, OTHER = 0xFF00FF00;

// A frame of `width` by `height` in PAPER, with `text` drawn in INK by `f` at each place given.
function draw(width: number, height: number, f: BitmapFont, texts: { text: string; x: number; y: number }[]): Frame & { px: Uint32Array } {
  const px = new Uint32Array(width * height).fill(PAPER);
  for (const { text, x, y } of texts) {
    let p = x;
    for (const c of text) {
      const g = f.glyphs.get(c)!;
      for (let r = 0; r < f.height; r++) for (let k = 0; k < g.width; k++) if (g.pixels[r * g.width + k]) px[(y + r) * width + p + k] = INK;
      p += g.width;
    }
  }
  return { width, height, rgba: new Uint8Array(px.buffer), px };
}

test('the exact reader reads back each line that a font drew, with its blanks, and nothing from a picture beside it', () => {
  const frame = draw(60, 20, FONT, [{ text: 'LOT 17', x: 3, y: 2 }, { text: 'TOT', x: 20, y: 11 }]);
  // A mark that is not text: one character's shape alone, fewer than three in a run.
  for (const [k, row] of ['#...', '#...', '#...', '###.'].entries()) for (const [c, p] of [...row].entries()) if (p === '#') frame.px[(12 + k) * 60 + 2 + c] = INK;
  assert.deepEqual(readText(frame, FONT), [{ text: 'LOT 17', x: 3, y: 2 }, { text: 'TOT', x: 20, y: 11 }]);
});

test('the exact reader stops with an error at a cell inside a line that is no character of the font, never guessing one', () => {
  const frame = draw(60, 12, FONT, [{ text: 'LOT17', x: 3, y: 2 }]);
  // The 7's top right pixel moved one down: a shape near the 7 that the font does not have.
  const x7 = 3 + 4 + 4 + 4 + 3;
  frame.px[2 * 60 + x7 + 2] = PAPER;
  frame.px[3 * 60 + x7 + 3] = INK;
  assert.throws(() => readText(frame, FONT), /the cell after it, at \(18, 2\), is no character of the font/);
  // The same with the unknown cell first in the line.
  const before = draw(60, 12, FONT, [{ text: 'TOT', x: 8, y: 2 }]);
  before.px[3 * 60 + 7] = OTHER;
  assert.throws(() => readText(before, FONT), /the cell before it, at \(7, 2\), is no character of the font/);
});

test('the exact reader stops with an error where two characters of a font are both there', () => {
  const twin = font({ ...Object.fromEntries([...FONT.glyphs].map(([c, g]) => [c, [...Array(5)].map((_, r) => [...g.pixels.subarray(r * g.width, (r + 1) * g.width)].map((p) => (p ? '#' : '.')).join(''))])), I: ['.#.', '##.', '.#.', '.#.', '...'] });
  const frame = draw(40, 10, twin, [{ text: 'LO1T', x: 1, y: 1 }]);
  assert.throws(() => readText(frame, twin), /text "LO.T" at \(1, 1\): more than one reading of it as characters of the font ends at \(16, 1\)/);
});
