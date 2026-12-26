// The Flash Player through the host boundary, with movies made here (checks/flash-movies.ts): the evidence of
// machines/flash/claims.json compares what scripts trace, and has no test of the picture, the speakers, what is kept,
// compressed movies, movies in an archive, or of what is said about a movie that cannot run.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { constants, deflateSync } from 'node:zlib';
import { Session, type RunOutput } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { bubbles } from '../checks/flash-bubbles.ts';
import {
  actions, box, call, clip, fn, frame, make, movie, names, not, op, place, polygon, run, set, shape, sound, tag, the, when, type Bytes, type Colour,
} from '../checks/flash-movies.ts';
import { servedBytes, servedMedium } from '../web/build.ts';
import { parseSetups } from '../web/setup.ts';
import { zip } from '../web/zip.ts';
import { machineDesign, root } from './load.ts';

const SECOND = 256000;
const design = machineDesign('flash', 'flash');
const playing = (bytes: Uint8Array): Session => {
  const s = new Session(design, wasm);
  s.load('movie', bytes);
  return s;
};
const last = (out: RunOutput) => out.frames[out.frames.length - 1];
type Picture = ReturnType<typeof last>;
const pixel = (f: Picture, x: number, y: number): number[] => [...f.rgba.subarray((y * f.width + x) * 4, (y * f.width + x) * 4 + 3)];
const [RED, GREEN]: Colour[] = [[200, 0, 0, 255], [0, 200, 0, 255]];
const solid = (c: Colour): number[] => c.slice(0, 3);

// A red square of 20 by 20 pixels, a clip named "thing" at the place 10, 10, in a white movie of 200 by 100 pixels with
// 20 frames a second.
const square = (colour: Colour): Bytes[] => [shape(1, [box(colour, 0, 0, 20, 20)]), clip(2, place(1, 1), frame)];
const thing = (...more: Bytes[]): Uint8Array => movie(200, 100, 20, [255, 255, 255], ...square(RED), place(1, 2, { x: 10, y: 10 }, { name: 'thing' }), ...more, frame);
// Where the left side of the square is in the picture.
const left = (f: Picture, y = 15): number => Array.from({ length: f.width }, (_, x) => x).findIndex((x) => pixel(f, x, y).join() === solid(RED).join());

test('Flash: a shape covers part of a pixel at its slanted side, and a script moves a clip in each frame', () => {
  const still = last(playing(movie(200, 100, 20, [255, 255, 255], shape(1, [polygon([0, 0, 0, 255], [0, 0], [100, 0], [0, 100])]), place(1, 1), frame)).run(SECOND));
  assert.deepEqual([still.width, still.height], [200, 100]);
  assert.deepEqual([pixel(still, 10, 10), pixel(still, 90, 90)], [[0, 0, 0], [255, 255, 255]]);
  const half = pixel(still, 50, 49)[0]; // the side goes from one corner of this pixel to the other
  assert.ok(half > 110 && half < 145, `${half}`);
  const s = playing(thing(actions(set('thing.onEnterFrame', fn([], set('thing._x', op(the('thing._x'), '+', 2)))))));
  const from = left(last(s.run(SECOND)));
  const to = left(last(s.run(2 * SECOND)));
  assert.equal(to - from, 80); // 40 frames
});

test('Flash: the mouse presses a clip where it is drawn, and the keyboard moves it', () => {
  const s = playing(thing(actions(
    set('thing.onPress', fn([], set('thing._x', 100))),
    set('thing.onEnterFrame', fn([], when(call('Key.isDown', 39), [set('thing._x', op(the('thing._x'), '+', 1))]))),
  )));
  s.run(SECOND);
  const click = (x: number, y: number): number => {
    for (const buttons of [0n, 1n, 0n]) {
      s.setInput('mouse_x', BigInt(x));
      s.setInput('mouse_y', BigInt(y));
      s.setInput('mouse_buttons', buttons);
      s.run(SECOND / 10);
    }
    return left(last(s.run(SECOND / 5)));
  };
  assert.equal(click(40, 20), 10);
  assert.equal(click(29, 20), 100);
  const right = design.host.places[0].usages.indexOf(0x4f); // the arrow to the right (USB HID usage)
  s.setInput('keys', 1n << BigInt(right));
  s.run(SECOND);
  s.setInput('keys', 0n);
  const there = left(last(s.run(SECOND / 5)));
  assert.ok(there >= 118 && there <= 122, `${there}`);
  assert.equal(left(last(s.run(SECOND))), there);
});

test('Flash: a sound that a script starts is heard once, with its frequency and length', () => {
  const wave = Array.from({ length: 11025 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 441 * i) / 22050)); // half a second
  const s = playing(movie(200, 100, 20, [255, 255, 255], sound(3, wave), names({ tone: 3 }),
    actions(set('s', make('Sound')), run('s.attachSound', 'tone'), run('s.start')), frame));
  const heard = s.run(2 * SECOND).audio.flatMap((a) => [...a.channels[0]]);
  const from = heard.findIndex((v) => v !== 0);
  const length = heard.length - 1 - [...heard].reverse().findIndex((v) => v !== 0) - from;
  const rises = heard.filter((v, i) => i > 0 && v > 0 && heard[i - 1] <= 0).length;
  assert.ok(Math.abs(length - 22050) < 200, `${length} samples at 44100 a second`);
  assert.ok(Math.abs(rises - 220) <= 2, `${rises} waves`);
});

test('Flash: what a movie keeps with a SharedObject is there when it is started again', () => {
  const counting = thing(actions(
    set('kept', call('SharedObject.getLocal', 'count')),
    when(not(op(the('kept.data.n'), '>', 0)), [set('kept.data.n', 0)]),
    set('kept.data.n', op(the('kept.data.n'), '+', 30)),
    run('kept.flush'),
    set('thing._x', the('kept.data.n')),
  ));
  const first = playing(counting);
  assert.equal(left(last(first.run(SECOND))), 30);
  const second = new Session(design, wasm);
  second.load('saved', first.read('saved'));
  second.load('movie', counting);
  assert.equal(left(last(second.run(SECOND))), 60);
});

test('Flash: a movie in an archive loads another that lies beside it', () => {
  const other = movie(50, 50, 20, [0, 0, 0], ...square(GREEN), place(1, 2), frame);
  const s = playing(zip([
    { name: 'game/read me.txt', bytes: new Uint8Array([1, 2, 3]) },
    { name: 'game/start.swf', bytes: thing(actions(run('loadMovie', 'parts/other.swf', 'thing'))) },
    { name: 'game/parts/other.swf', bytes: other },
  ]));
  assert.deepEqual(pixel(last(s.run(SECOND)), 15, 15), solid(GREEN));
});

test('Flash: a compressed movie is unpacked to the bytes that were packed, for each way of packing them', () => {
  // Bytes that repeat at many distances and bytes that do not.
  let x = 1;
  const noise = Array.from({ length: 150_000 }, (_, i) => (i % 5000 < 2500 ? (x = (x * 48271) % 2147483647) & 255 : (i % 300) >> 2));
  const plain = thing(tag(777, noise));
  const slot = design.mems.findIndex((m) => m.path === 'player.movie');
  const want = [...plain.subarray(8)];
  for (const [level, strategy] of [[0, constants.Z_DEFAULT_STRATEGY], [1, constants.Z_DEFAULT_STRATEGY], [9, constants.Z_DEFAULT_STRATEGY], [6, constants.Z_FIXED], [6, constants.Z_HUFFMAN_ONLY], [6, constants.Z_RLE]]) {
    const packed = deflateSync(plain.subarray(8), { level, strategy });
    const bytes = new Uint8Array(8 + packed.length);
    bytes.set(plain.subarray(0, 8));
    bytes[0] = 0x43; // "CWS"
    bytes.set(packed, 8);
    const s = playing(bytes);
    assert.equal(left(last(s.run(SECOND))), 10, `level ${level}, strategy ${strategy}`);
    const cells = new Uint32Array(design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    const at = cells.findIndex((v, i) => v === want[0] && want.every((b, k) => cells[i + k] === b));
    assert.ok(at > 0, `level ${level}, strategy ${strategy}`);
  }
});

test('Flash: a movie that cannot run is answered with a sentence that says why', async () => {
  const setups = parseSetups(JSON.parse(readFileSync(join(root, 'machines/flash/setups.json'), 'utf8')), 'machines/flash/setups.json', bubbles);
  await servedBytes(setups);
  const fonts = servedMedium(setups, 'liberation_fonts');
  // A movie says in its first tag that its scripts are in ActionScript 3; the builder's first is the background's colour.
  const [plain, first] = [[...thing()], tag(9, [255, 255, 255])];
  const at = plain.findIndex((_, i) => first.every((b, k) => plain[i + k] === b));
  const version3 = Uint8Array.from([...plain.slice(0, at), ...tag(69, [8, 0, 0, 0]), ...plain.slice(at)]);
  const lzma = thing();
  lzma[0] = 0x5a; // "ZWS"
  const pictures = [version3, lzma, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])].map((bytes) => {
    const s = new Session(design, wasm);
    s.load('fonts', fonts);
    s.load('movie', bytes);
    const f = last(s.run(2 * SECOND));
    const dark = Array.from({ length: f.width * f.height }, (_, i) => i).filter((i) => f.rgba[i * 4] < 128).length;
    assert.ok(dark > 0 && dark < f.width * f.height, 'a sentence is shown');
    return Buffer.from(f.rgba).toString('latin1');
  });
  assert.equal(new Set(pictures).size, 3);
});

test('Bubbles: a click begins the game, and a click on what floats by is heard', () => {
  const s = playing(bubbles());
  const before = last(s.run(SECOND));
  assert.deepEqual([before.width, before.height], [480, 360]);
  let heard = false;
  const run = (ticks: number): RunOutput => {
    const out = s.run(ticks);
    heard ||= out.audio.some((a) => a.channels[0].some((v) => v !== 0));
    return out;
  };
  const click = (x: number, y: number): void => {
    s.setInput('mouse_x', BigInt(x));
    s.setInput('mouse_y', BigInt(y));
    for (const b of [1n, 0n]) {
      s.setInput('mouse_buttons', b);
      run(SECOND / 20);
    }
  };
  const middle = (f: Picture): string => pixel(f, 240, 100).join();
  click(240, 180);
  const after = last(run(3 * SECOND));
  assert.notEqual(middle(after), middle(before)); // the sentences that say how to play are gone
  assert.equal(heard, false);
  for (let i = 0; i < 90 && !heard; i++) click(40 + Math.floor(400 * ((i * 0.618) % 1)), 90 + Math.floor(220 * ((i * 0.37) % 1)));
  assert.ok(heard);
});
