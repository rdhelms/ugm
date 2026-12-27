// Reading the words that a running game shows, whatever machine it runs on. A game draws its letters from pictures of them,
// and those lie in the machine's memories: this looks through the memories for places that hold pictures of an A, a B, a C
// and so on to Z, one after another, and then finds each of these pictures, pixel by pixel, in the picture that the game
// shows. A place is known by all its letters together, each compared with the letters of UGM's own font, so a game's letters
// may be of any style; and a letter is read where its own pixels are, so what is read is what the game wrote. Nothing here
// knows of a machine: a memory is looked through as bytes, and a frame as pixels.

import type { Design } from './ir.ts';
import type { Executor } from './executor.ts';

// ----- UGM's own letters, which others are compared with -----

// The 95 printable characters of ASCII in UGM's own font, 8 rows of 8 pixels each (machines/kit/font.ugm; test/letters.test.ts
// checks that these are the same).
export const OWN_FONT = '000000000000000010101010100010002828000000000000287c28287c280000103c503814781000646810102058180030483020544834001010000000000000'
  + '081020202010080020100808081020000054387c385400000010107c1010000000000000181020000000007c0000000000000000003030000408081020204000'
  + '38444c546444380010301010101038003844041820407c007804043804047800081828487c0808007c4078040444380018204078444438007c04081020202000'
  + '38444438444438003844443c0408300000303000303000000030300030102000081020402010080000007c007c00000020100804081020003844041810001000'
  + '38445c545c403c00102844447c4444007844447844447800384440404044380070484444444870007c40407840407c007c404078404040003844405c44443c00'
  + '4444447c4444440038101010101038001c0808080848300044485060504844004040404040407c00446c545444444400444464544c4444003844444444443800'
  + '7844447840404000384444445448340078444478504844003c404038040478007c10101010101000444444444444380044444444442810004444445454542800'
  + '444428102844440044442810101010007c04081020407c0038202020202038004020201008080400380808080808380010284400000000000000000000007c00'
  + '2010000000000000000038043c443c004040784444447800000038444044380004043c4444443c00000038447c403800182078202020200000003c44443c0438'
  + '40407844444444001000301010103800080018080808483040404850605048003010101010103800000068545454440000007844444444000000384444443800'
  + '000078444478404000003c44443c0404000058644040400000003c4038047800202078202024180000004444444c340000004444442810000000445454542800'
  + '000044281028440000004444443c043800007c0810207c000810102010100800101010101010100020101008101020000000205408000000';

const CAPITALS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SMALL = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SIGNS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
const codeOf = (c: string): number => c.charCodeAt(0);

// A picture of a character: its rows from the top, each 8 pixels, of which bit 7 is the leftmost.
type Glyph = readonly number[];

// How a character looks, whatever its size: a grid of ACROSS by DOWN places, over the width of what is drawn and the height of
// the font's capitals and some more below them, each place with how much of it is drawn, evened out with the places around it,
// less their mean, and scaled to length 1, so that the product of two looks is 1 for the same look.
const ACROSS = 6;
const TALL = 8; // the places over the height of a capital
const DOWN = 11;
const PLACES = ACROSS * DOWN;
type Span = { top: number; height: number }; // the rows of a font's capitals

const pixels = (row: number): number => { let n = 0; for (let v = row; v; v &= v - 1) n++; return n; };
const drawnIn = (g: Glyph): number => { let any = 0; for (const r of g) any |= r; return any; };
const lastRow = (g: Glyph): number => { let y = g.length - 1; while (y >= 0 && g[y] === 0) y--; return y; };
const leftOf = (row: number): number => Math.clz32(row) - 24;
const rightOf = (row: number): number => 7 - (31 - Math.clz32(row & -row));

const drawn = new Float64Array(PLACES);
function lookOf(g: Glyph, { top, height }: Span, out = new Float64Array(PLACES)): Float64Array {
  const any = drawnIn(g);
  if (any === 0) return out.fill(0);
  // A narrow character, such as an I, stays narrow.
  const least = Math.max(1, height * 0.55);
  const middle = (leftOf(any) + rightOf(any) + 1) / 2;
  const width = Math.max(rightOf(any) + 1 - leftOf(any), least);
  const x0 = middle - width / 2;
  for (let y = 0; y < DOWN; y++) {
    const y0 = top + (y * height) / TALL;
    const y1 = top + ((y + 1) * height) / TALL;
    for (let x = 0; x < ACROSS; x++) {
      const from = x0 + (width * x) / ACROSS;
      const to = x0 + (width * (x + 1)) / ACROSS;
      let sum = 0;
      for (let j = Math.floor(y0); j < y1; j++) {
        const row = g[j] ?? 0;
        if (row === 0) continue;
        const down = Math.min(j + 1, y1) - Math.max(j, y0);
        for (let i = Math.max(0, Math.floor(from)); i < Math.min(8, to); i++) if ((row >> (7 - i)) & 1) sum += down * (Math.min(i + 1, to) - Math.max(i, from));
      }
      drawn[y * ACROSS + x] = sum / ((y1 - y0) * (to - from));
    }
  }
  let mean = 0;
  for (let y = 0; y < DOWN; y++) for (let x = 0; x < ACROSS; x++) {
    let sum = 0;
    let weights = 0;
    for (let j = Math.max(0, y - 1); j <= Math.min(DOWN - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(ACROSS - 1, x + 1); i++) {
      const weight = (i === x ? 2 : 1) * (j === y ? 2 : 1);
      sum += weight * drawn[j * ACROSS + i];
      weights += weight;
    }
    mean += (out[y * ACROSS + x] = sum / weights) / PLACES;
  }
  let square = 0;
  for (let i = 0; i < PLACES; i++) square += (out[i] -= mean) ** 2;
  const length = Math.sqrt(square) || 1;
  for (let i = 0; i < PLACES; i++) out[i] /= length;
  return out;
}
const product = (a: Float64Array, b: Float64Array): number => { let s = 0; for (let i = 0; i < PLACES; i++) s += a[i] * b[i]; return s; };

const LOOKS = new Map([...CAPITALS + SMALL + DIGITS + SIGNS].map((c) => [c, lookOf(Array.from({ length: 8 }, (_, y) => parseInt(OWN_FONT.slice(((codeOf(c) - 32) * 8 + y) * 2).slice(0, 2), 16)), { top: 0, height: 7 })]));

// A set of characters, with their looks, and how far each one's product with itself is above its mean product with the set.
const setOf = (chars: string) => {
  const looks = [...chars].map((c) => LOOKS.get(c)!);
  return { chars: [...chars], looks, own: looks.map((a) => 1 - looks.reduce((s, b) => s + product(a, b), 0) / looks.length) };
};
type CharacterSet = ReturnType<typeof setOf>;
// The capitals of a game: all 26, or those without some of the rarest, where a machine that has room for few pictures holds
// only the letters that its game writes. Those of one list have the letters up to U in common, so their stems (scan, below)
// are in the same places; the first is all of them that there can be.
const CAPITALS_SETS = ['', 'J', 'Q', 'JQ'].map((early) => ['', 'Z', 'X', 'XZ'].map((late) => setOf([...CAPITALS].filter((c) => !(early + late).includes(c)).join(''))));
const SMALL_SET = setOf(SMALL);
const DIGITS_SET = setOf(DIGITS);

// How much pictures look like the characters of a set, in its order: 1 for UGM's own, and about 0 for pictures of anything
// else. The rest is not compared once so few are alike that the whole cannot reach `least`.
const look = new Float64Array(PLACES);
function likeness(glyphs: readonly Glyph[], set: CharacterSet, span: Span, least = -Infinity): number {
  let sum = 0;
  for (let n = 1; n <= glyphs.length; n++) {
    const k = (n * 7 + 4) % glyphs.length; // letters of all kinds first (7 divides no set's size)
    lookOf(glyphs[k], span, look);
    let mine = 0;
    let all = 0;
    set.looks.forEach((r, j) => {
      const p = product(look, r);
      if (j === k) mine = p;
      all += p;
    });
    sum += (mine - all / set.looks.length) / set.own[k];
    if ((n === 4 && sum < n * (least - 0.3)) || (n === 9 && sum < n * (least - 0.15))) return sum / n;
  }
  return sum / glyphs.length;
}

// ----- finding a game's letters in its memories -----

// How a memory holds pictures of characters: each `size` bytes after the one before it, with `rows` rows, each `row` bytes
// after the one above it. A row is 8 pixels of `bits` bits each, the leftmost in a byte's highest bits (`high`) or lowest.
// What of it is drawn: the pixels that are not 0, or those of `value` alone, as where a letter has a shadow; of pixels of 1
// bit, `not`: those that are 0; and with a `beside`, the distance to the byte of another bit of the same pixels, only those
// whose other bit is 1 (`both`) or 0.
type Layout = { bits: 1 | 2 | 4 | 8; row: number; size: number; rows: number; high: boolean; value?: number; not?: boolean; beside?: number; both?: boolean; capitals: CharacterSet[] };

const LAYOUTS: Layout[] = [
  // A picture's rows one after another, a byte each.
  ...[5, 6, 7, 8, 10, 12, 14, 15, 16].map((size) => [1, 1, size, size]),
  // The rows of one bit of the pixels, and then those of the others; and pictures with room after them.
  [1, 1, 16, 8], [1, 1, 32, 8], [1, 1, 32, 16],
  // Each row's bits of the pixels beside each other.
  [1, 2, 16, 8], [1, 2, 32, 8], [1, 2, 32, 16], [1, 2, 64, 8], [1, 4, 32, 8],
  // Whole pixels, one after another.
  [2, 2, 16, 8], [4, 4, 32, 8], [8, 8, 64, 8],
  // One picture that holds all the characters side by side.
  ...[32, 40, 64, 80, 95, 96, 128, 256].map((row) => [1, row, 1, 8]), [1, 32, 1, 6],
].flatMap(([bits, row, size, rows]) => (bits === 1 && rows === 8 && row <= 2 && size <= 16 ? CAPITALS_SETS : CAPITALS_SETS.slice(0, 1)).map((capitals) => ({ bits: bits as Layout['bits'], row, size, rows, high: true, capitals })));

const TURNED = Uint8Array.from({ length: 256 }, (_, b) => { let r = 0; for (let i = 0; i < 8; i++) if (b & (1 << i)) r |= 128 >> i; return r; });

function glyphAt(bytes: Uint8Array, at: number, l: Layout, into: number[] = []): number[] {
  into.length = l.rows;
  for (let y = 0; y < l.rows; y++) {
    const p = at + y * l.row;
    let row = 0;
    if (l.bits === 1) {
      row = l.not ? ~bytes[p] & 255 : bytes[p];
      if (l.beside !== undefined) row &= l.both ? bytes[p + l.beside] : ~bytes[p + l.beside];
      if (!l.high) row = TURNED[row];
    } else {
      for (let i = 0; i < l.bits; i++) for (let k = 0; k < 8; k += l.bits) {
        const pixel = (bytes[p + i] >> (l.high ? 8 - l.bits - k : k)) & ((1 << l.bits) - 1);
        row = (row << 1) | Number(l.value === undefined ? pixel !== 0 : pixel === l.value);
      }
    }
    into[y] = row;
  }
  return into;
}

// The row of a picture at which the stems of capitals are, and the row below it too.
const stemRow = (l: Layout): number => (l.rows <= 8 ? 2 : (l.rows >> 1) - 1);

// How far a character's picture is from that of an A.
const awayOf = (l: Layout, c: string): number => l.capitals[0].chars.indexOf(c) * l.size;

// Calls `hit` with each place at which pictures may be the capitals: the stems of an I, an L, a T and a U go straight
// down, and are not all the same.
function scan(bytes: Uint8Array, l: Layout, hit: (at: number) => void): void {
  const stem = stemRow(l) * l.row;
  const [i, el, t, u] = [...'ILTU'].map((c) => awayOf(l, c) + stem);
  const { row, bits } = l;
  const last = bytes.length - u - (l.rows - 1) * row - bits;
  if (bits === 1) {
    for (let p = 0; p <= last; p++) {
      const x = bytes[p + el];
      if (x === bytes[p + el + row] && x !== bytes[p + t] && x !== bytes[p + u] && bytes[p + i] === bytes[p + i + row] && bytes[p + t] === bytes[p + t + row] && bytes[p + u] === bytes[p + u + row]) hit(p);
    }
    return;
  }
  for (let p = 0; p <= last; p += row) {
    let differ = 0; // the stem of an L from that of a T, and from that of a U
    let other = 0;
    let same = true;
    for (let k = 0; same && k < bits; k++) {
      differ |= bytes[p + el + k] ^ bytes[p + t + k];
      other |= bytes[p + el + k] ^ bytes[p + u + k];
      same = bytes[p + el + k] === bytes[p + el + row + k] && bytes[p + t + k] === bytes[p + t + row + k] && bytes[p + i + k] === bytes[p + i + row + k] && bytes[p + u + k] === bytes[p + u + row + k];
    }
    if (same && differ !== 0 && other !== 0) hit(p);
  }
}

// The ways in which pictures laid out so may be drawn. For pixels of several bits, they are by the pixels of the row of a
// stem: where the letter itself has a colour, only its pixels.
const turned = (ways: Layout[]): Layout[] => ways.flatMap((w) => [w, { ...w, high: false }]);
const ONE_BIT = new Map(LAYOUTS.filter((l) => l.bits === 1).map((l) => {
  const besides = l.row === 2 || l.row === 4 ? [1, -1] : l.size === 16 && l.rows === 8 ? [8, -8] : [];
  return [l, turned([l, { ...l, not: true }, ...besides.flatMap((beside) => [{ ...l, beside, both: true }, { ...l, beside, both: false }])])];
}));
const MOST_COLOURS = 4; // of the pixels of a stem's row: a letter, its shadow, its edge, and what is behind it
function waysAt(bytes: Uint8Array, stem: number, l: Layout): Layout[] {
  if (l.bits === 1) return ONE_BIT.get(l)!;
  const values = new Set<number>();
  for (let i = 0; i < l.bits; i++) for (let k = 0; k < 8; k += l.bits) values.add((bytes[stem + i] >> k) & ((1 << l.bits) - 1));
  if (values.size === 1 || values.size > MOST_COLOURS) return [];
  const ways = [...(values.has(0) ? [l] : []), ...(values.size > 2 || !values.has(0) ? [...values].filter((v) => v !== 0).map((value) => ({ ...l, value })) : [])];
  return l.bits === 8 ? ways : turned(ways);
}

// Whether a picture is a stem with a foot that goes to its right, as an L is, or with a bar over it, as a T is.
function hasBar(g: Glyph, stem: number, foot: boolean): boolean {
  if (stem === 0) return false;
  let at = foot ? g.length - 1 : 0;
  while (at >= 0 && at < g.length && g[at] === 0) at += foot ? -1 : 1;
  const bar = g[at] ?? 0;
  if ((bar & stem) !== stem) return false;
  const right = pixels(bar & ((stem & -stem) - 1));
  const left = pixels(bar & ~((2 << (31 - Math.clz32(stem))) - 1));
  return foot ? right > left && right >= 2 : left > 0 && right > 0;
}

// The capitals at a place, or null when their pictures are not ones that differ and can be capitals.
type Capitals = { set: CharacterSet; glyphs: Glyph[]; span: Span };
function capitalsAt(bytes: Uint8Array, at: number, l: Layout, set: CharacterSet): Capitals | null {
  if (at + (set.chars.length - 1) * l.size + (l.rows - 1) * l.row + l.bits > bytes.length) return null;
  const glyphs = set.chars.map((_, k) => glyphAt(bytes, at + k * l.size, l));
  if (glyphs.some((g) => drawnIn(g) === 0) || new Set(glyphs.map((g) => g.join())).size < set.chars.length - 1) return null;
  // Most of them begin at the row at which the capitals begin, and end where they end.
  const most = (rows: number[]): number => {
    const count = new Array<number>(l.rows).fill(0);
    for (const r of rows) count[r]++;
    return count.indexOf(Math.max(...count));
  };
  const top = most(glyphs.map((g) => g.findIndex((r) => r !== 0)));
  const height = most(glyphs.map((g) => lastRow(g))) + 1 - top;
  return height < 4 ? null : { set, glyphs, span: { top, height } };
}

// The letters of a game: the picture of each character that was found, and where they are.
export type Font = { glyphs: Map<string, Glyph>; span: Span; path: string; at: number };

// How much pictures must look like the capitals to be taken for them, and the other characters near them to be taken for
// those. (Over the games of UGM's library, letters gave 0.58 or more, and the likeliest of everything else 0.5.)
const LEAST = 0.55;
const LEAST_BESIDE = 0.35;
const LEAST_ELSEWHERE = 0.45;
const NEAR = 128; // how many characters away from the capitals the others may be

// The font whose capitals are at a place, with how much all its letters look like letters.
function fontAt(bytes: Uint8Array, at: number, l: Layout, set: CharacterSet, path: string): { font: Font; score: number } | null {
  const capitals = capitalsAt(bytes, at, l, set);
  if (!capitals) return null;
  const { span } = capitals;
  const glyphs = new Map<string, Glyph>(set.chars.map((c, k) => [c, capitals.glyphs[k]]));
  const scores = [likeness(capitals.glyphs, set, span)];
  // Where one picture holds all the characters, those that it has no room for beside the others are below them.
  const across = l.size < l.row ? Math.floor(l.row / l.size) : 0;
  const placeOf = (away: number): number => {
    if (across === 0) return at + away * l.size;
    const first = Math.floor((at % l.row) / l.size);
    const lines = Math.floor((first + away) / across);
    return at + lines * l.rows * l.row + (away - lines * across) * l.size;
  };
  const picture = (away: number): Glyph | null => {
    const from = placeOf(away);
    return from < 0 || from + (l.rows - 1) * l.row + l.bits > bytes.length ? null : glyphAt(bytes, from, l);
  };
  // Takes the other characters from where ASCII has them, or else from where they are likest; whether it was from the first.
  const take = (others: CharacterSet): boolean => {
    const usual = codeOf(others.chars[0]) - codeOf('A');
    const at = (away: number, least: number): { score: number; found: Glyph[] } => {
      const found = others.chars.map((_, k) => picture(away + k));
      return found.some((g) => g === null || drawnIn(g) === 0) ? { score: -1, found: [] } : { score: likeness(found as Glyph[], others, span, least), found: found as Glyph[] };
    };
    let best = at(usual, LEAST_BESIDE);
    const asAscii = best.score >= LEAST_BESIDE;
    if (!asAscii) for (let away = -NEAR; away <= NEAR; away++) {
      if (away > -others.chars.length && away < set.chars.length) continue;
      const other = at(away, LEAST_ELSEWHERE);
      if (other.score > Math.max(best.score, LEAST_ELSEWHERE)) best = other;
    }
    if (best.score < LEAST_BESIDE) return false;
    scores.push(best.score);
    others.chars.forEach((c, k) => glyphs.set(c, best.found[k]));
    return asAscii;
  };
  const digits = take(DIGITS_SET);
  const small = take(SMALL_SET);
  // Signs look too little alike to be known by their looks: they are where ASCII has them when the characters around are.
  for (const c of SIGNS) {
    if (!(c < 'A' ? digits : c < 'a' ? digits || small : small)) continue;
    const g = picture(codeOf(c) - codeOf('A'));
    if (g && drawnIn(g) !== 0) glyphs.set(c, g);
  }
  return { font: { glyphs, span, path, at }, score: scores.reduce((a, b) => a + b, 0) / scores.length };
}

// The bytes of a memory, and how many of them hold one element.
export type MemoryBytes = { path: string; bytes: Uint8Array; per: number };

const FEW_PICTURES = 3 * 2 ** 20; // the most bytes of a memory in which capitals without some of the rarest are looked for
const HALVES = 2 ** 14; // the most bytes of a memory in which letters of 4 pixels are looked for
const keyOf = (f: Font): string => [...f.glyphs].map(([c, g]) => c + g.join()).join(' ');
const scratch: number[] = [];

// The fonts in a memory. An element of several bytes is read from either end, since the machine's own order is not known.
export function fontsIn({ path, bytes, per }: MemoryBytes): Font[] {
  const found: { font: Font; score: number; layout: Layout; order: number }[] = [];
  const seen = new Set<string>();
  // A memory is often larger than what is in it.
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  const held = Math.min(bytes.length, end + 64);
  // (Order 0: two pictures of 4 pixels in a byte, as in a table of small letters, are taken apart.)
  for (const order of [...(held <= HALVES ? [0] : []), 1, 2, 4].filter((o) => o <= per)) {
    let cells = bytes.subarray(0, held - (held % per));
    if (order === 0) {
      const halves = new Uint8Array(cells.length * 2);
      cells.forEach((b, i) => { halves[2 * i] = b & 15; halves[2 * i + 1] = b >> 4; });
      cells = halves;
    }
    if (order > 1) {
      const turned = new Uint8Array(cells.length);
      for (let i = 0; i < cells.length; i += order) for (let j = 0; j < order; j++) turned[i + j] = cells[i + order - 1 - j];
      cells = turned;
    }
    for (const layout of LAYOUTS) if (layout.capitals[0].chars.length === CAPITALS.length || held <= FEW_PICTURES) scan(cells, layout, (at) => {
      const [el, t] = [...'LT'].map((c) => at + awayOf(layout, c));
      const stem = stemRow(layout);
      for (const l of waysAt(cells, el + stem * layout.row, layout)) {
        glyphAt(cells, el, l, scratch);
        if (!hasBar(scratch, scratch[stem], true)) continue;
        glyphAt(cells, t, l, scratch);
        if (!hasBar(scratch, scratch[stem], false)) continue;
        const alike = l.capitals.map((set) => {
          const capitals = capitalsAt(cells, at, l, set);
          return capitals ? likeness(capitals.glyphs, set, capitals.span, LEAST) : 0;
        });
        const most = Math.max(...alike);
        if (most < LEAST) continue;
        // Of the sets, the first that is about as likely as any: the pictures after a Y may be of a Z, or of something else.
        const set = l.capitals[alike.findIndex((x) => x >= LEAST && x > most - 0.03)];
        // The same letters are found from a row above or below too, where some lose a row: the place at which they all look
        // most like letters is theirs, and of places as good, one at a multiple of a picture's size.
        const near = [0, 1, -1, 2, -2].map((s) => at + s * l.row).filter((x) => x >= 0).map((x) => fontAt(cells, x, l, set, path)).filter((x) => x !== null);
        const best = Math.max(...near.map((x) => x.score));
        const one = near.filter((x) => x.score > best - 0.005).sort((a, b) => (a.font.at % l.size) - (b.font.at % l.size))[0];
        const key = keyOf(one.font);
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ ...one, layout: l, order });
      }
    });
  }
  // Where pictures of capitals overlap others laid out the same way, the likelier are they.
  const wayOf = ({ layout, order }: (typeof found)[number]): string => JSON.stringify([order, { ...layout, capitals: 0 }]);
  found.sort((a, b) => b.score - a.score);
  return found.filter((a, k) => !found.slice(0, k).some((b) => wayOf(a) === wayOf(b) && Math.abs(a.font.at - b.font.at) < a.layout.capitals[0].chars.length * a.layout.size)).map((x) => x.font);
}

// The memories and tables of a machine in which its letters may be: those that a video shows hold what is drawn with them.
export function memoriesOf(d: Design, m: Executor): MemoryBytes[] {
  const shown = new Set(d.host.video.map((v) => v.mem));
  const packed = (path: string, a: Uint8Array | Uint16Array | Uint32Array): MemoryBytes => ({ path, bytes: new Uint8Array(a.buffer, a.byteOffset, a.byteLength), per: a.BYTES_PER_ELEMENT });
  const elementsOf = (width: number, size: number): Uint8Array | Uint16Array | Uint32Array => (width <= 8 ? new Uint8Array(size) : width <= 16 ? new Uint16Array(size) : new Uint32Array(size));
  const LEAST_BYTES = CAPITALS.length * 5;
  const holds = (width: number, size: number): boolean => width >= 4 && width <= 32 && size * Math.ceil(width / 8) >= LEAST_BYTES;
  return [
    ...d.tables.filter((t) => holds(t.width, t.values.length)).map((t) => {
      const a = elementsOf(t.width, t.values.length);
      t.values.forEach((v, k) => { a[k] = Number(v); });
      return packed(t.name, a);
    }),
    ...d.mems.flatMap((mem, slot) => {
      if (shown.has(slot) || !holds(mem.width, mem.size)) return [];
      const there = m.heldMemory?.(slot);
      if (there) return [packed(mem.path, there.slice())];
      const a = elementsOf(mem.width, mem.size);
      const some = new Uint32Array(Math.min(mem.size, 2 ** 16));
      for (let at = 0; at < mem.size; at += some.length) {
        m.copyMemory(slot, some, at);
        a.set(at + some.length > mem.size ? some.subarray(0, mem.size - at) : some, at);
      }
      return [packed(mem.path, a)];
    }),
  ];
}

// ----- reading a picture -----

export type Picture = { width: number; height: number; pixels: Uint32Array };
// A line of text in a picture: where its first character's picture is, and how large the line is, in the picture's pixels.
export type Line = { text: string; x: number; y: number; width: number; height: number };

// A picture without the doubling of its pixels, when every one is doubled across, down, or both.
export function undoubled(p: Picture): Picture & { across: number; down: number } {
  let { width, height, pixels } = p;
  let across = 1;
  let down = 1;
  const doubledAcross = (): boolean => {
    if (width % 2 !== 0) return false;
    for (let i = 0; i < pixels.length; i += 2) if (pixels[i] !== pixels[i + 1]) return false;
    return true;
  };
  const doubledDown = (): boolean => {
    if (height % 2 !== 0) return false;
    for (let y = 0; y < height; y += 2) for (let i = y * width; i < (y + 1) * width; i++) if (pixels[i] !== pixels[i + width]) return false;
    return true;
  };
  while (width > 64 && height > 64) {
    const x = doubledAcross() ? 2 : 1;
    const y = doubledDown() ? 2 : 1;
    if (x === 1 && y === 1) break;
    const [w, h] = [width / x, height / y];
    const half = new Uint32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) half[j * w + i] = pixels[j * y * width + i * x];
    [width, height, pixels, across, down] = [w, h, half, across * x, down * y];
  }
  return { width, height, pixels, across, down };
}

// A character's picture as it is looked for: `chars`, those that the font draws so; from which column to which it is drawn;
// and its first pixel, the leftmost of its first row with one, and how many pixels go on to the right of it.
type Shape = { chars: string; font: number; rows: Glyph; left: number; right: number; x: number; y: number; run: number; ink: number };

// The shapes of fonts, by the length of their first run.
export type Shapes = Shape[][];
export function shapesOf(fonts: readonly Font[]): Shapes {
  const out: Shapes = Array.from({ length: 9 }, () => []);
  const all = new Map<string, Shape>();
  fonts.forEach((f, font) => f.glyphs.forEach((rows, c) => {
    const key = `${font} ${rows.join()}`;
    const there = all.get(key);
    if (there) return void (there.chars += c);
    const any = drawnIn(rows);
    const y = rows.findIndex((r) => r !== 0);
    const x = leftOf(rows[y]);
    const run = Math.clz32(~(rows[y] << (24 + x)));
    const shape: Shape = { chars: c, font, rows, left: leftOf(any), right: rightOf(any), x, y, run, ink: rows.reduce((n, r) => n + pixels(r), 0) };
    all.set(key, shape);
    out[run].push(shape);
  }));
  return out;
}

// Whether a shape is in a picture with its corner at (x, y), all in the colour `ink`, or all in others than `paper`. The
// other colour is null.
function isAt(p: Picture, s: Shape, x: number, y: number, ink: number | null, paper: number | null): boolean {
  if (x + s.left < 0 || x + s.right >= p.width) return false;
  for (let j = 0; j < s.rows.length; j++) {
    const row = s.rows[j];
    if (y + j < 0 || y + j >= p.height) {
      if (row !== 0) return false;
      continue;
    }
    const from = (y + j) * p.width + x;
    for (let i = s.left; i <= s.right; i++) {
      const pixel = p.pixels[from + i];
      if (((row >> (7 - i)) & 1) === 1 ? (ink === null ? pixel === paper : pixel !== ink) : ink === null ? pixel !== paper : pixel === ink) return false;
    }
  }
  return true;
}

type Hit = { s: Shape; x: number };

const isLetter = (c: string): boolean => /[A-Za-z]/.test(c);
const isDigit = (c: string): boolean => /\d/.test(c);
// A character wide and dark enough that something else seldom looks like it.
const isPlain = (h: Hit): boolean => h.s.right - h.s.left >= 2 && h.s.ink >= 5;

// Characters that a font draws alike, such as O and 0, are told apart by those around them in the same word.
function told(chars: string[]): string {
  const kinds = [isDigit, (c: string) => /[A-Z]/.test(c), (c: string) => /[a-z]/.test(c)];
  const kindOf = (c: string): number => kinds.findIndex((is) => is(c));
  const text = chars.map((c, k) => {
    if (c.length === 1) return c;
    const votes = [0.5, 0, 0]; // a word that has no other character is a number
    for (const step of [-1, 1]) {
      for (let j = k + step, weight = 4; chars[j] !== undefined && chars[j] !== ' ' && weight >= 1; j += step, weight /= 2) if (chars[j].length === 1 && kindOf(chars[j]) >= 0) votes[kindOf(chars[j])] += weight;
    }
    return [...c].reduce((a, b) => ((votes[kindOf(b)] ?? -1) > (votes[kindOf(a)] ?? -1) ? b : a));
  }).join('');
  // (Some games write a 0 with their O.) An unknown sign beside a space is most often a part of a picture.
  return text.replace(/(?<![A-Za-z])[O\d]{2,}(?![A-Za-z])/g, (n) => n.replaceAll('O', '0')).replace(/(?<=^|\s)·|·(?=\s|$)/g, ' ').trim();
}

// The parts of a row of text whose characters follow each other, from hits of one font in one row of a picture.
type Part = { hits: Hit[]; chars: string[] };
const WIDEST_GAP = 2; // the most spaces inside a part

function partsOf(hits: Hit[], unknown: (x: number, pitch: number) => string): Part[] {
  hits.sort((a, b) => a.x + a.s.left - (b.x + b.s.left) || b.s.ink - a.s.ink);
  // Of two that overlap, the one with more pixels is there.
  const kept: Hit[] = [];
  for (const h of hits) {
    const last = kept.at(-1);
    if (last && h.x + h.s.left <= last.x + last.s.right) {
      if (h.s.ink > last.s.ink) kept[kept.length - 1] = h;
    } else kept.push(h);
  }
  // How far apart the characters are, when they are all as far.
  const count = new Map<number, number>();
  const apart = kept.slice(1).map((h, k) => h.x - kept[k].x);
  for (const d of apart) if (d >= 3 && d <= 16) count.set(d, (count.get(d) ?? 0) + 1);
  const pitch = [...count].reduce((a, b) => (b[1] > a[1] ? b : a), [8, 0])[0];
  const close = apart.filter((d) => d <= (WIDEST_GAP + 1) * pitch);
  const even = close.filter((d) => d % pitch === 0).length >= close.length * 0.75;
  const parts: Part[] = [];
  for (const h of kept) {
    const part = parts.at(-1);
    const last = part?.hits.at(-1);
    if (part && last) {
      const gap = h.x + h.s.left - (last.x + last.s.right) - 1;
      const between = even ? ((h.x - last.x) % pitch === 0 ? (h.x - last.x) / pitch - 1 : Infinity) : gap <= 2 ? 0 : Math.max(1, Math.round((gap - 1) / 4));
      if (between <= WIDEST_GAP) {
        for (let k = 1; k <= between; k++) part.chars.push(even ? unknown(last.x + k * pitch, pitch) : ' ');
        part.hits.push(h);
        part.chars.push(h.s.chars);
        continue;
      }
    }
    parts.push({ hits: [h], chars: [h.s.chars] });
  }
  if (even) for (const part of parts) {
    const after = unknown(part.hits.at(-1)!.x + pitch, pitch);
    if (after !== ' ' && after !== '·') part.chars.push(after);
  }
  return parts;
}

// Whether a part says something by itself: a few characters that nothing else looks like, among them a letter or digit
// beside another, and not one character over and over, as a pattern is.
function says({ hits, chars }: Part): boolean {
  if (hits.filter(isPlain).length < 3) return false;
  const letters = hits.map((h) => h.s.chars).filter((c) => isLetter(c) && !isDigit(c.at(-1)!));
  const most = Math.max(0, ...[...new Set(letters)].map((c) => letters.filter((x) => x === c).length));
  return chars.some((c, k) => /[A-Za-z0-9]/.test(c) && /[A-Za-z0-9]/.test(chars[k + 1] ?? ' ')) && most < hits.length * 0.7;
}

// The looks of the signs that a sentence has, for a font whose signs were not found.
const COMMON = [...'.,!?\'"-:'];
const LEAST_SIGN = 0.7;

// The lines of text in a picture that is drawn with the shapes, from the top, and each row's parts from the left.
export function linesOf(p: Picture, fonts: readonly Font[], shapes: Shapes): Line[] {
  const { width, height, pixels: px } = p;
  const rows = new Map<number, { font: number; y: number; hits: Hit[]; ink: Map<number, number> }>();
  const add = (s: Shape, x: number, y: number, ink: number): void => {
    const key = y * fonts.length + s.font;
    let row = rows.get(key);
    if (!row) rows.set(key, row = { font: s.font, y, hits: [], ink: new Map() });
    row.hits.push({ s, x });
    if (isPlain({ s, x })) row.ink.set(ink, (row.ink.get(ink) ?? 0) + 1);
  };
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    // A character is in one colour, on any others; or on one colour, in any others.
    const here = px[i];
    if (x > 0 && px[i - 1] === here) continue;
    let run = 1;
    while (run < 9 && x + run < width && px[i + run] === here) run++;
    if (run < 9) for (const s of shapes[run]) if (isAt(p, s, x - s.x, y - s.y, here, null)) add(s, x - s.x, y - s.y, here);
    if (x === 0) continue;
    const paper = px[i - 1];
    const one = run;
    while (run < 9 && x + run < width && px[i + run] !== paper) run++;
    if (run === 9) continue;
    for (const s of shapes[run]) if (s.ink >= 5 && s.right > s.left + 1 && isAt(p, s, x - s.x, y - s.y, null, paper) && !(one === run && isAt(p, s, x - s.x, y - s.y, here, null))) add(s, x - s.x, y - s.y, here);
  }
  const lines: (Line & { ink: number })[] = [];
  for (const { font, y, hits, ink } of rows.values()) {
    if (hits.filter(isPlain).length < 3) continue;
    const colour = [...ink].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const { span, glyphs } = fonts[font];
    const tall = glyphs.get('A')!.length;
    // What is drawn in the line's colour where no character of the font is: a sign, if it looks like one, or a dot.
    const unknown = (x: number, pitch: number): string => {
      if (x < 0 || x + pitch > width) return ' ';
      const g = Array.from({ length: tall }, (_, j) => {
        let row = 0;
        for (let i = 0; i < 8; i++) row = (row << 1) | Number(i < pitch && y + j >= 0 && y + j < height && px[(y + j) * width + x + i] === colour);
        return row;
      });
      if (drawnIn(g) === 0) return ' ';
      lookOf(g, span, look);
      const [sign, like] = COMMON.map((c) => [c, product(look, LOOKS.get(c)!)] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
      if (like < LEAST_SIGN) return '·';
      return sign !== '.' && sign !== ',' ? sign : lastRow(g) < span.top + span.height ? '.' : ',';
    };
    const parts = partsOf(hits, unknown);
    if (!parts.some(says)) continue;
    for (const part of parts) {
      if (!says(part) && !part.hits.some((h) => isPlain(h) && /[A-Za-z0-9]/.test(h.s.chars))) continue;
      const [first, last] = [part.hits[0], part.hits.at(-1)!];
      lines.push({ text: told(part.chars), x: first.x + first.s.left, y, width: last.x + last.s.right + 1 - first.x - first.s.left, height: tall, ink: part.hits.reduce((n, h) => n + h.s.ink, 0) });
    }
  }
  // Of lines that overlap, as of two fonts of which one is the other's shadow, the one with more pixels is there.
  lines.sort((a, b) => b.ink - a.ink);
  const kept: Line[] = [];
  for (const { ink: _, ...l } of lines) if (!kept.some((k) => l.x < k.x + k.width && k.x < l.x + l.width && l.y + 2 < k.y + k.height && k.y + 2 < l.y + l.height)) kept.push(l);
  return kept.sort((a, b) => a.y - b.y || a.x - b.x);
}
