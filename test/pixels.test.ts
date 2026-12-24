// Painting on the picture of a running machine (src/pixels.ts, src/paint.ts, src/origins.ts): that the bits found of each
// pixel are those that its picture is drawn from, and the colours those that they give, on a small machine whose every pixel
// is known; and that what is painted, changed in the content that a game was started with, is what the game then draws, in
// games described in UGM and in games that people have published.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changesFor, elaborate, interpreter, Origins, Painting, Pixels, Rewind, Session, type Bit, type Box, type Design, type Dot, type Shown, type Tier } from '../src/index.ts';
import { bitOf, cellOf, changesOf, eachBit, placeOf } from '../src/pixels.ts';
import { closures, closuresSeen } from '../src/closure.ts';
import { Past } from '../src/past.ts';
import { wasm } from '../src/wasm.ts';
import { cartridge, GAMES, type Console } from '../checks/homebrew.ts';
import { FILES as GAME_BOY_FILES } from '../checks/game-boy-test-roms.ts';
import { NES_FILES } from '../checks/accuracycoin.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign, root } from './load.ts';

// Runs a generator to its end.
function finish<T>(steps: Generator<unknown, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

type Played = { session: Session; rewind: Rewind; shown: Shown };
// Plays until so many pictures are shown, and gives the last of them.
function play(design: Design, tier: Tier, media: Record<string, Uint8Array>, frames: number): Played {
  const session = new Session(design, tier);
  for (const [name, bytes] of Object.entries(media)) session.load(name, bytes);
  const rewind = new Rewind(session, 2 ** 26);
  let shown: Shown = { video: 0, tick: 0, before: 0, width: 0, height: 0 };
  for (let n = 0; n < frames; n++) {
    const [f] = session.run(2 ** 24, { untilFrame: true }).frames;
    shown = { video: 0, tick: f.tick, before: shown.tick, width: f.width, height: f.height };
    if (n % 6 === 5) rewind.capture();
  }
  return { session, rewind, shown };
}

function paintingOn({ rewind, shown }: Played, tier: Tier, box: Box): Painting {
  const pixels = new Pixels(rewind, tier, shown, box);
  finish(pixels.find());
  const painting = new Painting(pixels);
  finish(painting.learn());
  return painting;
}

const picture = (s: Session): Uint32Array => {
  const v = s.design.host.video[0];
  const out = new Uint32Array(v.width * v.height);
  s.machine.copyMemory(v.mem, out);
  return out;
};

// The content with some of its bits, given as those of its memory, the other way.
function changed(design: Design, name: string, bytes: Uint8Array, bits: Iterable<Bit>): Uint8Array {
  const { mem } = design.host.media.find((m) => m.name === name)!;
  const per = Math.ceil(design.mems[mem].width / 8);
  const out = bytes.slice();
  for (const [key, by] of changesOf(bits)) {
    const { slot, index } = cellOf(key);
    assert.equal(slot, mem);
    for (let k = 0; k < per; k++) out[index * per + k] ^= Number((by >> BigInt(8 * k)) & 0xffn);
  }
  return out;
}

// A machine that copies 8 pictures of 8 x 8 pixels, in 2 planes of bits, and a map of 4 x 2 of them, from its cartridge to
// its video memory, and draws the map and, over it, the last of the pictures at (10, 5), whose value 0 lets through what is
// behind it.
const TILED = `component tiled {
  const COLOURS: u24[8] = [0x102030, 0x405060, 0x708090, 0xA0B0C0, 0x000000, 0xFF0000, 0x00FF00, 0x0000FF];
  mem rom: u8[1024];
  mem vram: u8[256];
  mem picture: u24[512];
  reg at: u10;
  reg copied: u8;
  wire x: u5;
  wire y: u4;
  wire sx: u5;
  wire sy: u4;
  wire back: u2;
  wire front: u2;
  wire frame: u1;
  host clock main(ticks = 61440);
  host media cartridge(memory = rom);
  host video screen(memory = picture, width = 32, height = 16, frame = frame);
  fn pair(tile: u3, px: u3, py: u3) -> u2 {
    return cat((vram[cat(1'b0, tile, 1'b1, py)] << px)[7], (vram[cat(1'b0, tile, 1'b0, py)] << px)[7]);
  }
  comb {
    x = at[4:0];
    y = at[8:5];
    sx = x - 10;
    sy = y - 5;
    back = pair(vram[cat(5'b10000, y[3], x[4:3])][2:0], x[2:0], y[2:0]);
    front = x >= 10 && x < 18 && y >= 5 && y < 13 ? pair(7, sx[2:0], sy[2:0]) : 2'd0;
    frame = at == 512;
  }
  tick {
    if at < 512 { picture[at[8:0]] = COLOURS[front != 0 ? cat(1'b1, front) : cat(1'b0, back)]; }
    if copied < 136 { vram[copied] = rom[256 + zext(copied, 10)]; copied = copied + 1; }
    at = at + 1;
  }
}`;
const COLOURS = [0x102030, 0x405060, 0x708090, 0xa0b0c0, 0x000000, 0xff0000, 0x00ff00, 0x0000ff];
const WIDTH = 32;
const TILES = 256; // where the cartridge has the pictures, and 128 bytes on, the map
// Bytes without a meaning, the same ones in every run: a 32-bit xorshift's.
function tiledCartridge(map: number[]): Uint8Array {
  let seed = 7;
  const out = Uint8Array.from({ length: 1024 }, () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return seed >>> 11;
  });
  out.set(map, TILES + 128);
  return out;
}
// The two bits, by their byte's place in the video memory, that say pixel (x, y) of picture `tile`.
const said = (tile: number, x: number, y: number): [number, number][] => [[tile * 16 + y, 7 - x], [tile * 16 + 8 + y, 7 - x]];
const backAt = (map: number[], x: number, y: number): [number, number][] => said(map[(y >> 3) * 4 + (x >> 3)], x & 7, y & 7);
const inFront = (x: number, y: number): [number, number][] => (x >= 10 && x < 18 && y >= 5 && y < 13 ? said(7, x - 10, y - 5) : []);
const MAP = [1, 2, 3, 1, 4, 5, 1, 6];

for (const [name, tier] of [['reference interpreter', interpreter], ['WebAssembly', wasm]] as const) {
  test(`the bits and the colours of each pixel are found, of a sprite and of what it lets through, and painted ones come from the cartridge (${name})`, async () => {
    const design = elaborate([{ file: 'tiled.ugm', text: TILED }], 'tiled');
    const rom = tiledCartridge(MAP);
    const game = play(design, tier, { cartridge: rom }, 4);
    const box = { x: 4, y: 2, width: 24, height: 12 };
    const painting = paintingOn(game, tier, box);
    const { pixels } = painting;
    const slot = game.session.machine.memSlot('vram');
    const value = (bits: [number, number][]): number => bits.reduce((n, [at, bit], k) => n | (((rom[TILES + at] >> bit) & 1) << k), 0);
    for (let place = 0; place < box.width * box.height; place++) {
      const [x, y] = [box.x + (place % box.width), box.y + Math.floor(place / box.width)];
      const [front, back] = [inFront(x, y), backAt(MAP, x, y)];
      const through = front.length === 0 || value(front) === 0;
      const bits = [...front, ...(through ? back : [])].map(([index, bit]) => bitOf({ slot, index }, bit)).sort((a, b) => a - b);
      assert.deepEqual(pixels.bits[place], bits, `(${x}, ${y})`);
      const behind = through ? COLOURS.slice(0, 4) : [COLOURS[value(back)]];
      const colours = [...behind, ...(front.length > 0 ? COLOURS.slice(5) : [])];
      assert.deepEqual([...painting.ways[place].keys()].sort((a, b) => a - b), colours.sort((a, b) => a - b), `(${x}, ${y})`);
      assert.equal(painting.any(place), false);
    }
    // A pixel of the sprite and one beside it, painted; a colour that it cannot have is refused.
    const at = (x: number, y: number): number => (y - box.y) * box.width + x - box.x;
    const want: [number, number, number][] = [[12, 7, 0x00ff00], [13, 7, 0x0000ff], [6, 4, 0x708090], [7, 4, 0xa0b0c0]];
    assert.equal(painting.paint(at(6, 4), 0xff0000), false);
    for (const [x, y, colour] of want) assert.ok(painting.paint(at(x, y), colour));
    const shown = pixels.with(painting.painted);
    for (const [x, y, colour] of want) assert.equal(shown[y * WIDTH + x], colour, `(${x}, ${y})`);
    // Followed back to the cartridge, and put in it, they are what a machine started with it shows.
    const painted = pixels.bits.filter((bits) => bits.some((b) => painting.painted.includes(b)));
    const dots = finish(new Origins(game.rewind, tier).of(painted.flat(), Math.max(...pixels.from)));
    const { content, passing } = changesFor(dots, painted, new Set(painting.painted));
    assert.deepEqual(passing, []);
    assert.deepEqual(content.map((b) => placeOf(b)).map(({ cell, bit }) => `${cell.index - TILES}.${bit}`).sort(), painting.painted.map((b) => placeOf(b)).map(({ cell, bit }) => `${cell.index}.${bit}`).sort());
    const again = play(design, tier, { cartridge: changed(design, 'cartridge', rom, content) }, 4);
    assert.deepEqual(picture(again.session), shown);
  });
}

test('a colour that both a sprite and what shows through it can have is painted on either', () => {
  // The sprite's first colour is one of the map's.
  const design = elaborate([{ file: 'tiled.ugm', text: TILED.replace('0xFF0000', '0x405060') }], 'tiled');
  const rom = tiledCartridge(MAP);
  const game = play(design, wasm, { cartridge: rom }, 4);
  const box = { x: 4, y: 2, width: 24, height: 12 };
  const painting = paintingOn(game, wasm, box);
  const slot = game.session.machine.memSlot('vram');
  const holds = (bits: [number, number][]): string => bits.map(([at, bit]) => (rom[TILES + at] >> bit) & 1).join('');
  let both = 0;
  for (let place = 0; place < box.width * box.height; place++) {
    const [x, y] = [box.x + (place % box.width), box.y + Math.floor(place / box.width)];
    const front = inFront(x, y);
    if (front.length === 0 || holds(front) !== '00' || holds(backAt(MAP, x, y)) === '10') {
      assert.equal(painting.front[place].some((w) => w.has(0x405060)), false, `(${x}, ${y})`);
      continue;
    }
    both++;
    // Pixel (x, y) of the sprite now holds 1, or the map's tile does.
    const [index, bit] = front[0];
    assert.deepEqual(painting.flips(place, 0x405060, 1), [bitOf({ slot, index }, bit)], `(${x}, ${y})`);
    const under = new Set(backAt(MAP, x, y).map(([index, bit]) => bitOf({ slot, index }, bit)));
    const flips = painting.flips(place, 0x405060)!;
    assert.ok(flips.length > 0 && flips.every((b) => under.has(b)), `(${x}, ${y})`);
    for (const on of [0, 1]) {
      painting.painted = [];
      assert.ok(painting.paint(place, 0x405060, on));
      assert.equal(painting.pixels.with(painting.painted)[y * WIDTH + x], 0x405060, `(${x}, ${y})`);
    }
  }
  assert.ok(both > 0);
});

test('a picture whose copying lies before what the rewind keeps is found in the cartridge by the bytes around it', () => {
  const design = elaborate([{ file: 'tiled.ugm', text: TILED }], 'tiled');
  const rom = tiledCartridge(MAP);
  const session = new Session(design, wasm);
  session.load('cartridge', rom);
  session.run(5000);
  const rewind = new Rewind(session, 2 ** 24);
  const slot = session.machine.memSlot('vram');
  const [dot] = finish(new Origins(rewind, wasm).of([bitOf({ slot, index: 37 }, 3)], session.tick));
  assert.deepEqual(dot, { source: bitOf({ slot: session.machine.memSlot('rom'), index: TILES + 37 }, 3), copies: [bitOf({ slot, index: 37 }, 3)], content: true });
});

test('a pixel is put in the content with all of its bits or none, and a bit with copies only if all of them change', () => {
  const dot = (source: number, copies: number[], content = true): Dot => ({ source, copies, content });
  const dots = [dot(100, [1, 2]), dot(103, [3]), dot(104, [4]), dot(5, [], false), dot(106, [6])];
  // Bits 1 and 2 are copies of one: changing both changes it, and changing one does not.
  assert.deepEqual(changesFor(dots, [[1, 2]], new Set([1, 2])), { content: [100], passing: [] });
  assert.deepEqual(changesFor(dots, [[1, 2]], new Set([1])), { content: [], passing: [1] });
  // Bit 5 is not in the content, so pixel (4, 5) is not; and pixel (4, 6), which shares bit 4 with it, is not either.
  assert.deepEqual(changesFor(dots, [[3], [4, 5], [4, 6]], new Set([3, 4, 5, 6])), { content: [103], passing: [4, 5, 6] });
});

test('an element that names another thing is not taken for one that says what the others tried with it do', () => {
  // Element 0 says things 0 to 7, a bit of it each; element 200 changes things 8 to 15 when all its bits do, and things 3 to 5
  // too when its lowest alone does.
  const design = elaborate([{ file: 'two.ugm', text: 'component two { mem m: u8[256]; reg r: u8; tick { r = m[r]; m[r] = r; } }' }], 'two');
  const trial = (changes: readonly [number, bigint][]): number[] => changes.flatMap(([key, by]) =>
    key === 0 ? Array.from({ length: 8 }, (_, i) => i).filter((i) => (by >> BigInt(i)) & 1n) : by === 0xffn ? [8, 9, 10, 11, 12, 13, 14, 15] : by === 1n ? [3, 4, 5, 8, 9] : [8, 12]);
  const found = [{ key: 0, what: [0, 1, 2, 3, 4, 5, 6, 7] }, { key: 200, what: [8, 9, 10, 11, 12, 13, 14, 15] }];
  const each = eachBit(design, trial, found, () => true);
  assert.deepEqual([...each.get(0)!], Array.from({ length: 8 }, (_, i) => [i, [i]]));
});

test('the closure tier tells which elements of memories a machine reads, and runs as it does without', () => {
  const design = elaborate([{ file: 'tiled.ugm', text: TILED }], 'tiled');
  const seen = new Set<string>();
  const run = (tier: Tier): Session => {
    const s = new Session(design, tier);
    s.load('cartridge', tiledCartridge(MAP));
    s.run(20);
    return s;
  };
  const watched = run(closuresSeen((slot, index) => seen.add(`${design.mems[slot].path} ${index}`)));
  assert.equal(watched.hash(), run(closures).hash());
  assert.equal(watched.hash(), run(interpreter).hash());
  assert.ok(Array.from({ length: 20 }, (_, i) => `rom ${TILES + i}`).every((x) => seen.has(x)));
  assert.ok(!seen.has(`rom ${TILES + 20}`) && !seen.has('rom 0'));
  assert.ok(seen.has('vram 128') && seen.has('vram 130') && !seen.has('vram 131'));
});

test('a past machine that goes to another moment that the rewind keeps lives on as one made for it does', () => {
  const { rewind } = play(machineDesign('hop', 'hop'), wasm, { }, 24);
  assert.ok(rewind.count >= 4);
  const moved = new Past(rewind, 3, wasm);
  moved.runTo(rewind.kept[3].tick + 5000);
  for (const k of [1, 3, 0]) {
    const to = rewind.kept[k].tick + 30000;
    moved.moveTo(k);
    moved.runTo(to);
    const made = new Past(rewind, k, wasm);
    made.runTo(to);
    assert.deepEqual(moved.mark(), made.mark());
  }
});

// A game made in UGM, and published ones (checks/homebrew.ts), powered on and left alone for `frames` pictures. A cross is
// painted over a box of each, in the commonest colour that each pixel can have and does not have.
type Case = { name: string; design: () => Promise<Design>; storage: string; content: () => Promise<Uint8Array>; frames: number; box: Box };
const published = (on: Console, file: string, files: readonly string[], frames: number, box: Box): Case => ({
  name: file, storage: 'cartridge', frames, box,
  design: async () => elaborate(await Promise.all(files.map(async (f) => ({ file: f, text: await nodeEnv.text(f) }))), on),
  content: () => cartridge(nodeEnv, on, GAMES[on].find((g) => g.file === file)!),
});
const made = (name: string, storage: string, frames: number, box: Box): Case => ({
  name, storage, frames, box,
  design: async () => machineDesign(name, name),
  content: async () => new Uint8Array(readFileSync(join(root, 'machines', name, 'content.bin'))),
});
const CASES: Case[] = [
  made('hop', 'content', 30, { x: 0, y: 110, width: 24, height: 24 }),
  made('ramble', 'content', 30, { x: 144, y: 74, width: 32, height: 20 }),
  published('nes', 'croom/croom.nes', NES_FILES, 200, { x: 100, y: 100, width: 24, height: 16 }),
  published('dmg', 'carazu/carazu.gb', GAME_BOY_FILES, 110, { x: 36, y: 32, width: 24, height: 16 }),
];

for (const { name, design: make, storage, content: contentOf, frames, box } of CASES) {
  test(`what is painted on the picture of ${name} is what it draws when its file is changed so`, async () => {
    const [design, bytes] = [await make(), await contentOf()];
    const game = play(design, wasm, { [storage]: bytes }, frames);
    const painting = paintingOn(game, wasm, box);
    const { pixels } = painting;
    const many = new Map<number, number>();
    for (const ways of painting.ways) for (const c of ways.keys()) many.set(c, (many.get(c) ?? 0) + 1);
    const colours = [...many].sort((a, b) => b[1] - a[1]).map(([c]) => c);
    const want = new Set<number>();
    for (let y = 0; y < box.height; y++) for (const x of [y, box.height - 1 - y]) {
      const place = y * box.width + x;
      const colour = colours.find((c) => c !== pixels.colour(place) && painting.ways[place].has(c));
      if (colour !== undefined && painting.paint(place, colour)) want.add(place);
    }
    assert.ok(want.size >= box.height, `${want.size} pixels painted`);
    const shown = pixels.with(painting.painted);
    const painted = pixels.bits.filter((bits) => bits.some((b) => painting.painted.includes(b)));
    const dots = finish(new Origins(game.rewind, wasm).of([...new Set(painted.flat())], Math.max(...pixels.from)));
    const { content, passing } = changesFor(dots, painted, new Set(painting.painted));
    // Every pixel that is in the content with all of its bits is drawn as painted, and there are such.
    const lost = new Set(passing);
    const again = play(design, wasm, { [storage]: changed(design, storage, bytes, content) }, frames);
    assert.equal(again.shown.tick, game.shown.tick);
    const now = picture(again.session);
    const at = (place: number): number => (box.y + Math.floor(place / box.width)) * game.shown.width + box.x + (place % box.width);
    const kept = [...want].filter((place) => !pixels.bits[place].some((b) => lost.has(b)));
    assert.ok(kept.length >= 8, `${kept.length} of ${want.size} painted pixels are in the content`);
    for (const place of kept) assert.equal(now[at(place)], shown[at(place)], `pixel ${place}`);
    assert.ok(kept.some((place) => now[at(place)] !== pixels.colour(place)));
  });
}
