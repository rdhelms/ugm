// Tests of AGI (machines/agi) on games made here, byte by byte: what the community's specifications say of pictures and
// logics, and what is this description's own (saved games, a folder without AGIDATA.OVL). How it compares with Sierra's
// interpreters is in the machine's claims (checks/agi-cycles.ts, checks/agi-sierra.ts).

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { agi, BEFORE_WORD, demoOf, gameFolder, type Files, type Game, type Player } from '../checks/agi-games.ts';
import { nodeEnv } from './corpus.ts';

const EGA = [0x000000, 0x0000AA, 0x00AA00, 0x00AAAA, 0xAA0000, 0xAA00AA, 0xAA5500, 0xAAAAAA, 0x555555, 0x5555FF, 0x55FF55, 0x55FFFF, 0xFF5555, 0xFF55FF, 0xFFFF55, 0xFFFFFF];

// The folder of a game. In the place of Sierra's AGIDATA.OVL, a file with a word of this test's own.
const AGIDATA = Uint8Array.from([...BEFORE_WORD, ...new TextEncoder().encode('a word of this test'), 0]);
function game(g: Game): Files {
  return gameFolder(demoOf('2.917'), new Map([['AGIDATA.OVL', AGIDATA], ['VOL.0', new Uint8Array(0)]]), g);
}
const logics = (codes: Record<number, number[]>): Game['logics'] => Object.fromEntries(Object.entries(codes).map(([n, code]) => [n, { code }]));

// Runs a game for some seconds and returns the picture's colour at each pixel, as an index into EGA.
async function screen(files: Files, seconds = 0.5): Promise<(x: number, y: number) => number> {
  const player = await agi(nodeEnv, files);
  player.run(seconds);
  return at(player);
}
const at = (player: Player) => {
  const pixels = player.screen();
  return (x: number, y: number) => EGA.indexOf(pixels[(y + 8) * 320 + x * 2]);
};

// Logic 0 that draws picture n, whose top is at text row 1, and shows it.
const TOP = [0x6F, 1, 22, 0];
const SHOW = (n: number) => [...TOP, 0x03, 50, n, 0x18, 50, 0x19, 50, 0x1A, 0x00];

test('AGI draws a picture\'s lines as the community\'s specifications describe, clipped to the picture', async () => {
  // Visual colour 1; an absolute line (0,0)-(4,2); a relative line from (10,10) by (+3,-2); a corner line from
  // (20,20) to x 24, then y 23; coordinates beyond the picture clip to its edge.
  const pic = [0xF0, 1, 0xF6, 0, 0, 4, 2, 0xF7, 10, 10, 0x3A, 0xF5, 20, 20, 24, 23, 0xF6, 200, 0, 200, 3, 0xFF];
  const at = await screen(game({ logics: logics({ 0: SHOW(1) }), pictures: { 1: pic } }));
  const blue = (x: number, y: number) => at(x, y) === 1;
  assert.deepEqual([[0, 0], [1, 1], [2, 1], [3, 2], [4, 2]].map(([x, y]) => blue(x, y)), [true, true, true, true, true]);
  assert.ok(!blue(1, 0) && !blue(2, 2) && !blue(4, 1));
  assert.deepEqual([[10, 10], [11, 9], [12, 9], [13, 8]].map(([x, y]) => blue(x, y)), [true, true, true, true]);
  assert.ok([20, 21, 22, 23, 24].every((x) => blue(x, 20)) && [21, 22, 23].every((y) => blue(24, y)));
  assert.ok([0, 1, 2, 3].every((y) => blue(159, y)), 'x 200 is drawn at the right edge, 159');
  assert.equal(at(50, 50), 15, 'the rest of the picture is white');
});

test('AGI fills the white region around a point, and not across a line or with white', async () => {
  // A closed box from (10,10) to (20,20) in red; a fill in green inside it; a fill in white outside it, which
  // fills nothing.
  const pic = [0xF0, 4, 0xF6, 10, 10, 20, 10, 20, 20, 10, 20, 10, 10, 0xF0, 2, 0xF8, 15, 15, 0xF0, 15, 0xF8, 50, 50, 0xFF];
  const at = await screen(game({ logics: logics({ 0: SHOW(1) }), pictures: { 1: pic } }));
  assert.equal(at(15, 15), 2);
  assert.equal(at(11, 19), 2);
  assert.equal(at(10, 15), 4, 'the box is kept');
  assert.equal(at(9, 15), 15, 'the fill does not cross the box');
  assert.equal(at(50, 50), 15);
  // A fill from outside the box fills everything white outside it.
  const out = await screen(game({ logics: logics({ 0: SHOW(1) }), pictures: { 1: [0xF0, 4, 0xF6, 10, 10, 20, 10, 20, 20, 10, 20, 10, 10, 0xF0, 6, 0xF8, 0, 0, 0xFF] } }));
  assert.equal(out(0, 0), 6);
  assert.equal(out(159, 167), 6);
  assert.equal(out(15, 15), 15, 'inside the box stays white');
});

test('AGI runs conditions, variables and flags, calls logics, and changes rooms', async () => {
  // Logic 0: if v0 == 0, new.room(2). Otherwise call logic v0, then show the picture v51.
  // Logic 2: v51 = 3; if !(isset(f20)) || v51 > 9 { v51 = 4 } (so v51 = 4); then
  //   if (v51 == 1 || v51 == 4) && isset(f5) { set(f30) }; if isset(f30) && v1 == 0 { v51 += 1 } (so v51 = 5).
  const l0 = [
    0xFF, 0x01, 0, 0, 0xFF, 2, 0, 0x12, 2,             // if v0 == 0 { new.room(2) }
    0x16, 2,                                            // call(2)
    0x6F, 1, 22, 0, 0x18, 51, 0x19, 51, 0x1A, 0x00,     // configure.screen; load.pic, draw.pic v51; show.pic; return
  ];
  const l2 = [
    0x03, 51, 3,                                        // v51 = 3
    0xFF, 0xFC, 0xFD, 0x07, 20, 0x05, 51, 9, 0xFC, 0xFF, 3, 0, 0x03, 51, 4,
    0xFF, 0xFC, 0x01, 51, 1, 0x01, 51, 4, 0xFC, 0x07, 5, 0xFF, 2, 0, 0x0C, 30,
    0xFF, 0x07, 30, 0x01, 1, 0, 0xFF, 3, 0, 0x05, 51, 1,
    0x00,
  ];
  const picture = (c: number) => [0xF0, c, 0xF8, 0, 0, 0xFF];
  const at = await screen(game({ logics: logics({ 0: l0, 2: l2 }), pictures: { 3: picture(3), 4: picture(4), 5: picture(5) } }));
  assert.equal(at(80, 80), 5);
});

test('AGI waits between interpreter cycles for the delay in variable 10, in twentieths of a second', async () => {
  // Each cycle adds 1 to v52 and shows picture v52 (1 to 5, each in its own colour); v10 = 20 waits a second.
  const l0 = [...TOP, 0x03, 10, 20, 0x01, 52, 0x18, 52, 0x19, 52, 0x1A, 0x00];
  const pictures = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, [0xF0, n, 0xF8, 0, 0, 0xFF]]));
  // Cycles start at 0 s, 1 s, 2 s, ...: after 2.5 seconds the third picture is shown.
  assert.equal((await screen(game({ logics: logics({ 0: l0 }), pictures }), 2.5))(0, 0), 3);
});

// The value of a variable.
const variable = (player: Player, n: number): number => Number(player.session.machine.memValue(player.session.machine.memSlot('a.vars'), n));
const when = (condition: number[], then: number[]): number[] => [0xFF, ...condition, 0xFF, then.length & 255, then.length >> 8, ...then];

test('AGI saves a game and goes back to it, also after it was started anew with the same saved games', async () => {
  // F1 adds 1 to v60; F2 saves the game, and F9 restores one.
  const code = [
    ...when([0xFD, 0x07, 100], [0x0C, 100, 0x79, 0, 59, 1, 0x79, 0, 60, 2, 0x79, 0, 67, 3]),
    ...when([0x0C, 1], [0x01, 60]), ...when([0x0C, 2], [0x7D]), ...when([0x0C, 3], [0x7E]), 0x00,
  ];
  const files = game({ logics: logics({ 0: code }) });
  const player = await agi(nodeEnv, files);
  const press = (p: Player, ...keys: string[]) => { for (const k of keys) { p.press(k); p.run(0.2); } };
  player.run(0.5);
  press(player, 'F1', 'F1', 'F2', 'Enter', 'o', 'n', 'e', 'Enter');
  press(player, 'F1');
  assert.equal(variable(player, 60), 3);
  press(player, 'F9', 'Enter', 'Enter');
  assert.equal(variable(player, 60), 2);
  const again = await agi(nodeEnv, files);
  again.session.load('saved', player.session.read('saved'));
  again.run(0.5);
  press(again, 'F9', 'Enter', 'Enter');
  assert.equal(variable(again, 60), 2);
});

test('AGI says that a folder without AGIDATA.OVL cannot show its texts, and then runs the game', async () => {
  const files = game({ logics: logics({ 0: [0x01, 60, ...SHOW(1)] }), pictures: { 1: [0xF0, 4, 0xF8, 0, 0, 0xFF] } });
  files.delete('AGIDATA.OVL');
  const player = await agi(nodeEnv, files);
  player.run(0.5);
  assert.equal(variable(player, 60), 0, 'the game waits');
  assert.equal(at(player)(80, 80), 15, 'for the window to be read');
  player.press('Enter');
  player.run(0.5);
  assert.ok(variable(player, 60) > 0);
  assert.equal(at(player)(80, 80), 4);
});
