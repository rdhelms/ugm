// Reading the text on a frame exactly, by the bitmap font that drew it: each character is found where every pixel of
// its cell is the pixel the font gives it, with no trained model and no guess. A cell that is part of a line of text
// but is no character of the font stops the reading with an error that says where it is. The font comes from the
// machine or the game that drew the frame (for example a game's own font resources), never from a recogniser.

// A bitmap font: the height of its lines, and for each character it draws, the character's cell, `width` pixels across
// and the font's height down, its pixels row by row from the top, 1 where the character is drawn (its ink) and 0 where
// it is not (its paper). A character with no ink, such as a space, is blank.
export type BitmapFont = { height: number; glyphs: Map<string, { width: number; pixels: Uint8Array }> };

// A frame of RGBA pixels, row by row from the top.
export type Frame = { width: number; height: number; rgba: Uint8Array };

// A line of text read from a frame: its characters, and where its first cell's top left pixel is.
export type TextLine = { text: string; x: number; y: number };

// The lines of text that `font` drew on `frame`, from the top, and from the left within a row of pixels:
// - A character is at a place when, in the cell of its width and the font's height whose top left pixel is that place,
//   every pixel of its ink has one colour (the line's ink) and every pixel of its paper another (the line's paper).
// - A line is a run of characters side by side, each cell starting where the one before it ends, all in one ink on
//   one paper, ending with a character that is not blank; of the ways to read a run from a place so, the line is the
//   one that reaches furthest right. Two different readings that reach equally far make the line ambiguous, and the
//   reading stops with an error. A line with fewer than `least` characters that are not blank is not text and is
//   passed over.
// - The column of pixels just left of a line's first cell and just right of its last cell, the font's height down,
//   must be the line's paper or the frame's edge: anything else there is a cell that is no character of the font, and
//   the reading stops with an error.
// Places inside a line already read are not read again.
export function readText(frame: Frame, font: BitmapFont, least = 3): TextLine[] {
  const { width: W, height: H } = frame;
  const h = font.height;
  const px = new Uint32Array(frame.rgba.buffer.slice(frame.rgba.byteOffset, frame.rgba.byteOffset + W * H * 4));
  const glyphs = [...font.glyphs].map(([char, g]) => ({ char, ...g, blank: !g.pixels.includes(1) }));
  const inked = glyphs.filter((g) => !g.blank);
  // The colours `g` is in at (x, y), [ink, paper], when it is there in them (any when not given), else null.
  const at = (g: (typeof glyphs)[number], x: number, y: number, ink?: number, paper?: number): [number, number] | null => {
    if (x < 0 || y < 0 || x + g.width > W || y + h > H) return null;
    for (let r = 0; r < h; r++) for (let c = 0; c < g.width; c++) {
      const v = px[(y + r) * W + x + c];
      if (g.pixels[r * g.width + c]) {
        if (ink === undefined) ink = v;
        else if (v !== ink) return null;
      } else if (paper === undefined) paper = v;
      else if (v !== paper) return null;
    }
    if (ink !== undefined && ink === paper) return null;
    return [ink ?? -1, paper ?? -1];
  };
  // The column at x, rows y to y + h - 1, is all `paper` or outside the frame.
  const clear = (x: number, y: number, paper: number) => {
    if (x < 0 || x >= W) return true;
    for (let r = 0; r < h; r++) if (px[(y + r) * W + x] !== paper) return false;
    return true;
  };
  const where = (x: number, y: number) => `(${x}, ${y})`;
  // The line that starts at (x, y) in `ink` on `paper`, and where it ends: of the readings of the run as characters side
  // by side, the one that reaches furthest right, ending with a character that is not blank. Null when that reading has
  // fewer than `least` such characters; an error when two different readings reach equally far.
  const readLine = (x: number, y: number, ink: number, paper: number): { text: string; end: number } | null => {
    // Each place reached, and whether by a blank character: the reading that reaches it, how many characters of it
    // are not blank, and whether another reading reaches it too.
    type Reach = { text: string; count: number; ambiguous: boolean };
    const reached = new Map<string, Reach>([[`${x} false`, { text: '', count: 0, ambiguous: false }]]);
    let best: { end: number; reach: Reach } | null = null;
    for (let p = x; p <= W; p++) for (const afterBlank of [false, true]) {
      const r = reached.get(`${p} ${afterBlank}`);
      if (!r) continue;
      if (!afterBlank && r.count > 0) best = { end: p, reach: r };
      for (const g of glyphs) {
        if (!at(g, p, y, ink, paper)) continue;
        const key = `${p + g.width} ${g.blank}`;
        const next: Reach = { text: r.text + g.char, count: r.count + (g.blank ? 0 : 1), ambiguous: r.ambiguous };
        const there = reached.get(key);
        if (!there) reached.set(key, next);
        else if (there.text !== next.text) there.ambiguous = true;
      }
    }
    if (!best || best.reach.count < least) return null;
    if (best.reach.ambiguous) throw new Error(`text "${best.reach.text}" at ${where(x, y)}: more than one reading of it as characters of the font ends at ${where(best.end, y)}`);
    return { text: best.reach.text, end: best.end };
  };
  const lines: TextLine[] = [];
  const read: { x0: number; x1: number; y: number }[] = [];
  for (let y = 0; y + h <= H; y++) {
    for (let x = 0; x < W; x++) {
      if (read.some((l) => y > l.y - h && y < l.y + h && x >= l.x0 && x < l.x1)) continue;
      const pairs = new Map<string, [number, number]>();
      for (const g of inked) {
        const c = at(g, x, y);
        if (c) pairs.set(c.join(), c);
      }
      for (const [ink, paper] of pairs.values()) {
        const line = readLine(x, y, ink, paper);
        if (!line) continue;
        const { text, end } = line;
        if (!clear(x - 1, y, paper)) throw new Error(`text "${text}" at ${where(x, y)}: the cell before it, at ${where(x - 1, y)}, is no character of the font`);
        if (!clear(end, y, paper)) throw new Error(`text "${text}" at ${where(x, y)}: the cell after it, at ${where(end, y)}, is no character of the font`);
        lines.push({ text, x, y });
        read.push({ x0: x, x1: end, y });
        x = end - 1;
        break;
      }
    }
  }
  return lines;
}
