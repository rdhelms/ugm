// The games that the site offers ready to play (web/pictures.ts): each is started as the page starts it, runs to the moment
// of its picture under the keys and buttons that the picture names, and shows a picture that they have changed.

import { partsOnlyTest, test } from './part.ts';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readMachines, servedBytes } from '../web/build.ts';
import { keptPicture, png, pngSize, shownGames, startGame, takeShot } from '../web/pictures.ts';
import { parseShot } from '../web/shot.ts';
import { keptTest } from './kept-test.ts';
import { root } from './load.ts';

const declares = (machine: string, file: string, field: string): boolean => {
  const path = join(root, 'machines', machine, file);
  return existsSync(path) && (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>)[field] !== undefined;
};

const games = shownGames(readMachines((m) => declares(m, 'setups.json', 'games') || declares(m, 'about.json', 'picture')));

for (const s of games) {
  const title = `${s.name} (${s.machine.name}) starts as the page starts it, and shows the picture that the library has of it`;
  partsOnlyTest(title, keptTest(import.meta.url, title, () => keptPicture(s), async () => {
    if (s.machine.setups) await servedBytes(s.machine.setups);
    const { frame, before } = takeShot(await startGame(s), s.shot);
    const image = Buffer.from(frame.rgba);
    const colours = new Set(new Uint32Array(frame.rgba.buffer, frame.rgba.byteOffset, frame.width * frame.height));
    assert.ok(colours.size > 1, 'the picture has one colour only');
    if (s.shot.press.length > 0) {
      assert.ok(before, 'the machine showed nothing before the first key or button');
      assert.ok(!image.equals(Buffer.from(before.rgba)), 'the picture is the one from before the first key or button');
    }
    const { across, down } = frame.pixelShape;
    assert.deepEqual(pngSize(png(frame)), { width: frame.width * across, height: frame.height * down });
  }));
}

test('each picture is of a game of its own, by its machine and id', () => {
  const ids = games.map((s) => `${s.machine.name}/${s.id}`);
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), []);
});

test('the moment of a picture is given in seconds, with the keys and buttons held before it, and typed text as keys', () => {
  const fail = (why: string): never => { throw new Error(why); };
  assert.deepEqual(parseShot({ at: 3 }, 'x', fail), { at: 3, press: [] });
  assert.deepEqual(parseShot({ at: 3, press: [['A', 1, 0.5], { type: 'n\n', from: 2 }] }, 'x', fail).press,
    [{ what: 'A', from: 1, seconds: 0.5 }, { what: 'n', from: 2, seconds: 0.1 }, { what: '\r', from: 2.2, seconds: 0.1 }]);
  for (const bad of [null, {}, { at: -1 }, { at: 1, press: 'A' }, { at: 1, press: [['A', 1]] }, { at: 1, press: [{ type: 'x' }] }, { at: 1, keys: [] }]) assert.throws(() => parseShot(bad, 'x', fail), Error, JSON.stringify(bad));
});
