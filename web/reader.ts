// The worker that reads the words in a machine's picture (src/letters.ts), so that neither the page nor the machine waits for
// it. It keeps the letters found so far, since a game may go back to them.

import { fontsIn, linesOf, shapesOf, undoubled, type Font, type Line, type MemoryBytes, type Shapes } from '../src/letters.ts';

export type ToReader =
  // Looks for letters in what the machine keeps now, and answers with 'letters'.
  | { t: 'memories'; memories: MemoryBytes[] }
  // Reads a picture, and answers with 'lines'.
  | { t: 'picture'; width: number; height: number; rgba: Uint8Array };
export type FromReader =
  | { t: 'letters'; fonts: number } // how many fonts are known now
  | { t: 'lines'; lines: Line[]; other: boolean }; // other: the picture is not the one read before

const MOST_FONTS = 24;
let fonts: Font[] = [];
let shapes: Shapes = shapesOf([]);
let last: { pixels: Uint32Array; lines: Line[] } | null = null;

const letters = (f: Font): string => [...f.glyphs].map(([c, rows]) => c + rows.join()).sort().join(' ');
const send = (m: FromReader): void => postMessage(m);

onmessage = (e: MessageEvent<ToReader>) => {
  const m = e.data;
  if (m.t === 'memories') {
    const known = new Map(fonts.map((f) => [letters(f), f]));
    // The same letters are often in several memories, as in a cartridge and in what the game copied from it.
    for (const memory of m.memories) for (const f of fontsIn(memory)) if (!known.has(letters(f))) known.set(letters(f), f);
    if (known.size !== fonts.length) {
      fonts = [...known.values()].slice(-MOST_FONTS);
      shapes = shapesOf(fonts);
      last = null;
    }
    return send({ t: 'letters', fonts: fonts.length });
  }
  const pixels = new Uint32Array(m.rgba.buffer, m.rgba.byteOffset, m.width * m.height);
  if (last && last.pixels.length === pixels.length && last.pixels.every((p, i) => p === pixels[i])) return send({ t: 'lines', lines: last.lines, other: false });
  const picture = undoubled({ width: m.width, height: m.height, pixels });
  last = { pixels, lines: fonts.length === 0 ? [] : linesOf(picture, fonts, shapes) };
  send({ t: 'lines', lines: last.lines, other: true });
};
