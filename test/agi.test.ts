// Checks of AGI (machines/agi) on games written here, byte by byte, from the file formats: directories, a volume,
// logics and pictures. They check this description's own behaviour, not the original's: no claim rests on them.
// A last check runs King's Quest I when this host holds a copy of it (UGM_OWN_COPIES), and is skipped otherwise.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { Session, sha256 } from '../src/index.ts';
import { compiled } from '../src/compile.ts';
import type { OwnFile } from '../src/evidence.ts';
import { nodeEnv } from './corpus.ts';
import { machineDesign } from './load.ts';

const design = machineDesign('agi_v2', 'agi');
const EGA = [0x000000, 0x0000AA, 0x00AA00, 0x00AAAA, 0xAA0000, 0xAA00AA, 0xAA5500, 0xAAAAAA, 0x555555, 0x5555FF, 0x55FF55, 0x55FFFF, 0xFF5555, 0xFF55FF, 0xFFFF55, 0xFFFFFF];

// A logic resource: the 2-byte offset of its messages, its code, and an empty message section.
const logic = (code: number[]): number[] => [code.length & 255, code.length >> 8, ...code, 0, 0, 0];

// The files of a game whose logics and pictures are all in VOL.0.
function game(logics: Record<number, number[]>, pictures: Record<number, number[]>): Record<string, Uint8Array> {
  const vol: number[] = [];
  const dir = (resources: Record<number, number[]>): Uint8Array => {
    const out = new Uint8Array(768).fill(0xFF);
    for (const [n, data] of Object.entries(resources)) {
      const at = vol.length;
      vol.push(0x12, 0x34, 0, data.length & 255, data.length >> 8, ...data);
      out.set([(at >> 16) & 0x0F, (at >> 8) & 255, at & 255], Number(n) * 3);
    }
    return out;
  };
  const logdir = dir(Object.fromEntries(Object.entries(logics).map(([n, code]) => [n, logic(code)])));
  const picdir = dir(pictures);
  return { logdir, picdir, viewdir: new Uint8Array(768).fill(0xFF), snddir: new Uint8Array(768).fill(0xFF), vol0: new Uint8Array(vol) };
}

// Runs a game for some frames and returns the picture's colour at each pixel, as an index into EGA.
function screen(files: Record<string, Uint8Array>, frames = 30): (x: number, y: number) => number {
  const s = new Session(design, compiled);
  for (const [name, bytes] of Object.entries(files)) s.load(name, bytes);
  let last: { rgba: Uint8Array } | null = null;
  for (let f = 0; f < frames; f++) {
    const o = s.run(20000);
    if (o.frames.length > 0) last = o.frames.at(-1)!;
  }
  const rgba = last!.rgba;
  return (x, y) => {
    const p = ((y + 8) * 320 + x * 2) * 4;
    return EGA.indexOf((rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2]);
  };
}

// Logic 0 that draws picture n and shows it: assignn v50 n; draw.pic v50; show.pic; return.
const SHOW = (n: number) => [0x03, 50, n, 0x19, 50, 0x1A, 0x00];

test('AGI draws a picture\'s lines as the community\'s specifications describe, clipped to the picture', () => {
  // Visual colour 1; an absolute line (0,0)-(4,2); a relative line from (10,10) by (+3,-2); a corner line from
  // (20,20) to x 24, then y 23; coordinates beyond the picture clip to its edge.
  const pic = [0xF0, 1, 0xF6, 0, 0, 4, 2, 0xF7, 10, 10, 0x3A, 0xF5, 20, 20, 24, 23, 0xF6, 200, 0, 200, 3, 0xFF];
  const at = screen(game({ 0: SHOW(1) }, { 1: pic }));
  const blue = (x: number, y: number) => at(x, y) === 1;
  assert.deepEqual([[0, 0], [1, 1], [2, 1], [3, 2], [4, 2]].map(([x, y]) => blue(x, y)), [true, true, true, true, true]);
  assert.ok(!blue(1, 0) && !blue(2, 2) && !blue(4, 1));
  assert.deepEqual([[10, 10], [11, 9], [12, 9], [13, 8]].map(([x, y]) => blue(x, y)), [true, true, true, true]);
  assert.ok([20, 21, 22, 23, 24].every((x) => blue(x, 20)) && [21, 22, 23].every((y) => blue(24, y)));
  assert.ok([0, 1, 2, 3].every((y) => blue(159, y)), 'x 200 is drawn at the right edge, 159');
  assert.equal(at(50, 50), 15, 'the rest of the picture is white');
});

test('AGI fills the white region around a point, and not across a line or with white', () => {
  // A closed box from (10,10) to (20,20) in red; a fill in green inside it; a fill in white outside it, which
  // fills nothing.
  const pic = [0xF0, 4, 0xF6, 10, 10, 20, 10, 20, 20, 10, 20, 10, 10, 0xF0, 2, 0xF8, 15, 15, 0xF0, 15, 0xF8, 50, 50, 0xFF];
  const at = screen(game({ 0: SHOW(1) }, { 1: pic }));
  assert.equal(at(15, 15), 2);
  assert.equal(at(11, 19), 2);
  assert.equal(at(10, 15), 4, 'the box is kept');
  assert.equal(at(9, 15), 15, 'the fill does not cross the box');
  assert.equal(at(50, 50), 15);
  // A fill from outside the box fills everything white outside it.
  const out = screen(game({ 0: SHOW(1) }, { 1: [0xF0, 4, 0xF6, 10, 10, 20, 10, 20, 20, 10, 20, 10, 10, 0xF0, 6, 0xF8, 0, 0, 0xFF] }));
  assert.equal(out(0, 0), 6);
  assert.equal(out(159, 167), 6);
  assert.equal(out(15, 15), 15, 'inside the box stays white');
});

test('AGI runs conditions, variables and flags, calls logics, and changes rooms', () => {
  // Logic 0: if v0 == 0, new.room(2). Otherwise call logic v0, then show the picture v51.
  // Logic 2: v51 = 3; if !(isset(f20)) || v51 > 9 { v51 = 4 } (so v51 = 4); then
  //   if (v51 == 1 || v51 == 4) && isset(f5) { set(f30) }; if isset(f30) && v1 == 0 { v51 += 1 } (so v51 = 5).
  const l0 = [
    0xFF, 0x01, 0, 0, 0xFF, 2, 0, 0x12, 2,             // if v0 == 0 { new.room(2) }
    0x16, 2,                                            // call(2)
    0x19, 51, 0x1A, 0x00,                               // draw.pic v51; show.pic; return
  ];
  const l2 = [
    0x03, 51, 3,                                        // v51 = 3
    0xFF, 0xFC, 0xFD, 0x07, 20, 0x05, 51, 9, 0xFC, 0xFF, 3, 0, 0x03, 51, 4,
    0xFF, 0xFC, 0x01, 51, 1, 0x01, 51, 4, 0xFC, 0x07, 5, 0xFF, 2, 0, 0x0C, 30,
    0xFF, 0x07, 30, 0x01, 1, 0, 0xFF, 3, 0, 0x05, 51, 1,
    0x00,
  ];
  const picture = (c: number) => [0xF0, c, 0xF8, 0, 0, 0xFF];
  const at = screen(game({ 0: l0, 2: l2 }, { 3: picture(3), 4: picture(4), 5: picture(5) }));
  assert.equal(at(80, 80), 5);
});

test('AGI waits between interpreter cycles for the delay in variable 10, in twentieths of a second', () => {
  // Each cycle adds 1 to v52 and shows picture v52 (1 to 5, each in its own colour); v10 = 20 waits a second.
  const l0 = [0x03, 10, 20, 0x01, 52, 0x19, 52, 0x1A, 0x00];
  const pictures = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, [0xF0, n, 0xF8, 0, 0, 0xFF]]));
  // Cycles start at 0 s, 1 s, 2 s, ...: after 2.5 seconds the third picture is shown.
  assert.equal(screen(game({ 0: l0 }, pictures), 150)(0, 0), 3);
});

test('AGI draws King\'s Quest I\'s first room as it did when checked against Sierra\'s interpreter (needs a copy)', async (t) => {
  const KQ1: [string, OwnFile][] = [
    ['picdir', { name: 'PICDIR', bytes: 255, sha256: KQ1_HASH.PICDIR }],
    ['vol0', { name: 'VOL.0', bytes: 48472, sha256: KQ1_HASH['VOL.0'] }],
    ['vol1', { name: 'VOL.1', bytes: 200630, sha256: KQ1_HASH['VOL.1'] }],
    ['vol2', { name: 'VOL.2', bytes: 90891, sha256: KQ1_HASH['VOL.2'] }],
  ];
  const held: Record<string, Uint8Array> = {};
  for (const [media, f] of KQ1) {
    const bytes = await nodeEnv.own(f);
    if (!bytes) {
      t.skip(`this host holds no copy of King's Quest I's ${f.name}`);
      return;
    }
    held[media] = bytes;
  }
  // Picture 1, drawn by a logic 0 of this test's own in an otherwise empty VOL.3, matched every pixel of a capture
  // of Sierra's interpreter showing room 1, except those of the animated objects drawn over it there.
  const code = SHOW(1);
  const l = logic(code);
  const at = screen({ ...held, logdir: new Uint8Array([0x30, 0, 0]), vol3: new Uint8Array([0x12, 0x34, 3, l.length, 0, ...l]) }, 60);
  const pixels = new Uint8Array(160 * 168);
  for (let y = 0; y < 168; y++) for (let x = 0; x < 160; x++) pixels[y * 160 + x] = at(x, y);
  assert.equal(sha256(pixels), KQ1_PICTURE_1);
});

// King's Quest I as the King's Quest Collection (Steam) has it.
const KQ1_HASH: Record<string, string> = {
  PICDIR: '7a2181429c473c5983547f115869c1a948249d986d0176f5fa30b605510cc3c9',
  'VOL.0': '7f10c63737b4da8cf1633ba7c317ffc84a4bbc4eca10b39d2e349b18636bb5e2',
  'VOL.1': '7c3a0c86c8ad1b028dc3d56cafb30a925690f243d70f2e7b2ac6f0dc802b00d0',
  'VOL.2': 'b6e321821a0d90809d985f57b279c2f155a6972482c4811c4a737987042a53cf',
};
const KQ1_PICTURE_1 = '9a1e0e9ef10843f2253e1b2054fcc033d2baa1d7864e7c569b9c4984d2af16c7';
