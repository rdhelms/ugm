// What a person sees of a machine's picture when they ask for another picture than the machine's own (app.ts): its colours
// moved apart where they would take two of them for one, and its flashing softened. Both work on any picture of any machine,
// and neither touches the machine, whose own picture stays what it is.

export type Colours = 'own' | 'protan' | 'deutan' | 'tritan';
export type Seeing = { colours: Colours; calm: boolean };

type Matrix = readonly number[]; // three rows of three, for linear red, green and blue

// What a person without one of the three kinds of cones sees, of linear sRGB: Machado, Oliveira and Fernandes, "A
// Physiologically-based Model for Simulation of Color Vision Deficiency" (2009), at severity 1.
export const SEEN_BY: Record<Exclude<Colours, 'own'>, Matrix> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
// What is lost of a colour to that person is added to the two parts of it that they tell apart best.
const GIVEN_TO: typeof SEEN_BY = {
  protan: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
  deutan: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
  tritan: [1, 0, 0.7, 0, 1, 0.7, 0, 0, 0],
};
const times = (a: Matrix, b: Matrix): Matrix => a.map((_, i) => [0, 1, 2].reduce((sum, k) => sum + a[i - (i % 3) + k] * b[3 * k + (i % 3)], 0));
const SAME: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const MOVED = Object.fromEntries(Object.entries(SEEN_BY).map(([who, seen]) => {
  const lost = SAME.map((v, i) => v - seen[i]);
  const given = times(GIVEN_TO[who as keyof typeof SEEN_BY], lost);
  return [who, SAME.map((v, i) => v + given[i])];
})) as unknown as typeof SEEN_BY;

// sRGB's own curve, from a byte to light and back.
export const LIGHT = Float32Array.from({ length: 256 }, (_, v) => (v <= 10.31475 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
const STEPS = 1 << 14;
const BYTE = Uint8Array.from({ length: STEPS + 1 }, (_, k) => {
  const v = k / STEPS;
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
});
const byteOf = (light: number): number => BYTE[light <= 0 ? 0 : light >= 1 ? STEPS : Math.round(light * STEPS)];

// A picture's colours, each moved apart from those that the person takes for it. Greys stay as they are.
export function moveColours(rgba: Uint8ClampedArray, who: Exclude<Colours, 'own'>): Uint8ClampedArray {
  const m = MOVED[who];
  const out = new Uint8ClampedArray(rgba.length);
  const from = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length >> 2);
  const to = new Uint32Array(out.buffer);
  // A picture has long runs of one colour.
  for (let i = 0; i < from.length; i++) {
    if (i > 0 && from[i] === from[i - 1]) {
      to[i] = to[i - 1];
      continue;
    }
    const at = 4 * i;
    const r = LIGHT[rgba[at]], g = LIGHT[rgba[at + 1]], b = LIGHT[rgba[at + 2]];
    out[at] = byteOf(m[0] * r + m[1] * g + m[2] * b);
    out[at + 1] = byteOf(m[3] * r + m[4] * g + m[5] * b);
    out[at + 2] = byteOf(m[6] * r + m[7] * g + m[8] * b);
    out[at + 3] = rgba[at + 3];
  }
  return out;
}

// ----- flashing ----------------------------------------------------------------------------------------------------

// The Web Content Accessibility Guidelines (2.3.1) call a flash a pair of opposing changes of a tenth or more of the greatest
// relative luminance, or a pair of changes to and from a saturated red, and want no more than three in any second over a part of
// the picture that is not small. Here the picture is looked at in cells. Once at least one in LARGE of them have each
// changed to and fro TURNS times within a second, what those cells show follows the machine's picture no faster than PACE, so
// that a flash as fast as four a second is less than a tenth, until they have not changed so for a second. All else is
// shown as it is, at once: a scene that follows another, a slow blinking, and whatever moves without filling so much of the picture.
const ACROSS = 16, DOWN = 12; // the most cells, one for each pixel of a picture that has fewer
const LARGE = 48;
const TURNS = 4;
const CHANGE = 0.08; // of the greatest luminance: somewhat less than the guidelines' tenth
const RED = 1.6; // how much a change of red weighs beside one of luminance: the guidelines' 20 of 320 beside a tenth
const PACE = 0.5; // of the greatest luminance, a second
const SECOND = 1000;

export class Calmer {
  private width = 0;
  private height = 0;
  private light = new Float32Array(0); // of the picture as it was last shown: linear red, green and blue of each pixel
  private next = new Float32Array(0); // of the machine's picture now
  private across = 0; // the cells across, down, and in all
  private down = 0;
  private cells = 0;
  private cellOf = new Uint16Array(0); // each column's cell across
  follows = false; // whether the picture last shown is not the machine's own
  private last = 0; // when a picture was last shown
  // For luminance and then for red, of each cell: the way that it last changed (-1, 1, or 0 for none yet), the farthest that it has
  // gone that way, and, of its last TURNS changes, when each was.
  private way = new Int8Array(0);
  private far = new Float32Array(0);
  private turns = new Float64Array(0);
  private flashedAt = new Float64Array(0); // when a cell was last seen to flash

  // Gives what to show of a picture. now: the time, in milliseconds.
  see(rgba: Uint8ClampedArray, width: number, height: number, now: number): Uint8ClampedArray {
    const n = width * height;
    const other = width !== this.width || height !== this.height;
    if (other) {
      [this.width, this.height] = [width, height];
      this.light = new Float32Array(3 * n);
      this.next = new Float32Array(3 * n);
      const [across, down] = [Math.min(ACROSS, width), Math.min(DOWN, height)];
      if (across !== this.across || down !== this.down) {
        [this.across, this.down, this.cells] = [across, down, across * down];
        this.way = new Int8Array(2 * this.cells);
        this.far = new Float32Array(2 * this.cells);
        this.turns = new Float64Array(2 * this.cells * TURNS).fill(-Infinity);
        this.flashedAt = new Float64Array(this.cells).fill(-Infinity);
        this.last = 0;
      }
      this.cellOf = Uint16Array.from({ length: width }, (_, x) => Math.floor((x * across) / width));
    }
    const { light, next, cellOf, across, down, cells } = this;
    // Of each cell: its luminance and red now, how far these are from what is shown, each pixel's distance by itself, and its pixels.
    const mean = new Float64Array(2 * cells), apart = new Float64Array(2 * cells), count = new Uint32Array(cells);
    for (let y = 0, i = 0; y < height; y++) {
      const row = Math.floor((y * down) / height) * across;
      for (let x = 0; x < width; x++, i++) {
        const cell = row + cellOf[x];
        const r = LIGHT[rgba[4 * i]], g = LIGHT[rgba[4 * i + 1]], b = LIGHT[rgba[4 * i + 2]];
        const r0 = light[3 * i], g0 = light[3 * i + 1], b0 = light[3 * i + 2];
        next[3 * i] = r;
        next[3 * i + 1] = g;
        next[3 * i + 2] = b;
        const red = r > g + b ? r - g - b : 0, red0 = r0 > g0 + b0 ? r0 - g0 - b0 : 0;
        mean[cell] += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        mean[cells + cell] += RED * red;
        apart[cell] += Math.abs(0.2126 * (r - r0) + 0.7152 * (g - g0) + 0.0722 * (b - b0));
        apart[cells + cell] += RED * Math.abs(red - red0);
        count[cell]++;
      }
    }
    const share = this.shares(mean, apart, count, now);
    this.last = now;
    this.follows = share !== null && !other;
    if (share === null || other) {
      [this.light, this.next] = [next, light];
      return rgba;
    }
    return this.follow(rgba, share);
  }

  // Of each cell, how much of the way to the machine's picture what is shown goes now; null: all go all the way.
  private shares(mean: Float64Array, apart: Float64Array, count: Uint32Array, now: number): Float32Array | null {
    const { across, down, cells } = this;
    let flashing = 0;
    for (let k = 0; k < 2 * cells; k++) {
      const cell = k % cells;
      const v = mean[k] / count[cell];
      const { way, far } = this;
      if (way[k] === 0) {
        // The first way is that of the first change of this size from the first picture.
        if (this.last === 0) far[k] = v;
        else if (Math.abs(v - far[k]) >= CHANGE) { way[k] = v > far[k] ? 1 : -1; far[k] = v; this.turned(k, cell, now); }
      } else if ((v - far[k]) * way[k] > 0) far[k] = v;
      else if (Math.abs(v - far[k]) >= CHANGE) { way[k] = -way[k]; far[k] = v; this.turned(k, cell, now); }
    }
    for (let cell = 0; cell < cells; cell++) if (now - this.flashedAt[cell] < SECOND) flashing++;
    if (flashing < cells / LARGE) return null;
    const pace = (PACE * Math.min(100, now - this.last)) / SECOND;
    const share = new Float32Array(cells).fill(1);
    for (let cell = 0; cell < cells; cell++) {
      if (now - this.flashedAt[cell] >= SECOND) continue;
      share[cell] = Math.min(1, pace / Math.max(1e-9, apart[cell] / count[cell], apart[cells + cell] / count[cell]));
    }
    // The least of a cell's own share and its neighbours', so that a pixel's share, which lies between those of the cells
    // around it, is nowhere more than that of the cell that it is in.
    return share.map((_, cell) => {
      const x = cell % across, y = (cell - x) / across;
      let least = 1;
      for (let v = Math.max(0, y - 1); v <= Math.min(down - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(across - 1, x + 1); u++) least = Math.min(least, share[v * across + u]);
      return least;
    });
  }

  private turned(k: number, cell: number, now: number): void {
    const { turns } = this;
    const at = k * TURNS;
    turns.copyWithin(at, at + 1, at + TURNS);
    turns[at + TURNS - 1] = now;
    if (now - turns[at] < SECOND) this.flashedAt[cell] = now;
  }

  // Shows each pixel that share of the way from what it showed to the machine's picture.
  private follow(rgba: Uint8ClampedArray, share: Float32Array): Uint8ClampedArray {
    const { width, height, light, next, across, down: rows } = this;
    const out = new Uint8ClampedArray(rgba.length);
    // Between which two cells' middles a place is, and how far on.
    const between = (at: number, size: number, cells: number): [number, number, number] => {
      const p = Math.min(cells - 1, Math.max(0, ((at + 0.5) * cells) / size - 0.5));
      const low = Math.floor(p);
      return [low, Math.min(cells - 1, low + 1), p - low];
    };
    const left = new Uint16Array(width), right = new Uint16Array(width), on = new Float32Array(width);
    for (let x = 0; x < width; x++) [left[x], right[x], on[x]] = between(x, width, across);
    const row = new Float32Array(across);
    for (let y = 0, i = 0; y < height; y++) {
      const [up, down, v] = between(y, height, rows);
      for (let c = 0; c < across; c++) row[c] = share[up * across + c] * (1 - v) + share[down * across + c] * v;
      for (let x = 0; x < width; x++, i++) {
        const part = row[left[x]] * (1 - on[x]) + row[right[x]] * on[x];
        const at = 3 * i, to = 4 * i;
        out[to] = byteOf(light[at] += part * (next[at] - light[at]));
        out[to + 1] = byteOf(light[at + 1] += part * (next[at + 1] - light[at + 1]));
        out[to + 2] = byteOf(light[at + 2] += part * (next[at + 2] - light[at + 2]));
        out[to + 3] = rgba[to + 3];
      }
    }
    return out;
  }
}

// One video's picture as the person asks to see it.
export class Sight {
  private calmer: Calmer | null = null;
  // Whether what was shown last is still on its way to the machine's picture, so that the same picture shows otherwise a moment later.
  get follows(): boolean {
    return this.calmer?.follows ?? false;
  }

  see(rgba: Uint8ClampedArray, width: number, height: number, how: Seeing, now: number): Uint8ClampedArray {
    const moved = how.colours === 'own' ? rgba : moveColours(rgba, how.colours);
    if (!how.calm) {
      this.calmer = null;
      return moved;
    }
    return (this.calmer ??= new Calmer()).see(moved, width, height, now);
  }
}
