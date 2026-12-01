// The size in which the page shows a video's picture, and the pixel of the picture under a point of it.

import type { PixelShape } from '../src/ir.ts';

// The size, in units of the pixel shape, of a picture of columns x rows pixels of the shape `shape` (ir.ts, Video):
// its width over its height is the shape in which the machine's display showed the picture.
export function shownSize(columns: number, rows: number, shape: PixelShape): { width: number; height: number } {
  return { width: columns * shape.across, height: rows * shape.down };
}

// The column and row of the pixel under the point (x, y) of a picture of columns x rows pixels that is shown
// `width` x `height` (any unit) with its top left corner at (0, 0); a point off the picture gives the nearest pixel.
// Each pixel fills an equal part of the shown width and height whatever its shape, so the shape needs no part here.
export function pixelAt(x: number, y: number, width: number, height: number, columns: number, rows: number): { column: number; row: number } {
  const at = (p: number, size: number, pixels: number) => Math.min(pixels - 1, Math.max(0, Math.floor((p / size) * pixels)));
  return { column: at(x, width, columns), row: at(y, height, rows) };
}
