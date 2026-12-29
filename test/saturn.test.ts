// Tests of the Sega Saturn (machines/saturn) with UGM's own start-up program (checks/saturn-start-rom.ts) beside its evidence checks: the
// games that it keeps, the sound of a disc's own tracks, and a disc that a person changes.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { frequency } from '../checks/genesis-test-card.ts';
import { dataAndMusic, discImage } from '../checks/compact-discs.ts';
import { saturnDisc } from '../checks/saturn-disc.ts';
import { DONE, LOG, Orders, START, orderProgram } from '../checks/saturn-order-program.ts';
import { startRom } from '../checks/saturn-start-rom.ts';
import { elaborate } from '../src/elaborate.ts';
import { CHANGE_SECONDS, Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { machineSources } from './load.ts';

const CLOCK = 11289600;
const design = () => elaborate(machineSources('saturn'), 'saturn');
const discOf = (o: Orders): Uint8Array => saturnDisc('TEST', START, [{ name: 'A.BIN', data: orderProgram(o) }]);

function started(disc: Uint8Array): Session {
  const session = new Session(design(), wasm);
  session.load('bios', startRom());
  session.load('disc', disc);
  return session;
}
const memory = (session: Session, name: string, words: number): Uint32Array => {
  const out = new Uint32Array(words);
  session.machine.copyMemory(session.machine.memSlot(name), out);
  return out;
};
function logOf(session: Session): number[] {
  const all = [...memory(session, 'board.ram', 524288).subarray((LOG - 0x06000000) / 4, (LOG - 0x06000000) / 4 + 512)];
  const end = all.indexOf(DONE);
  assert.notEqual(end, -1, 'the program came to its end');
  return all.slice(0, end);
}

const [WORK, PARTS, GAME, BACK, ROOM, LIST] = [0x06050000, 0x06053000, 0x06054000, 0x06060000, 0x06064000, 0x06065000];
const letters = (text: string): number[] => Array.from({ length: text.length / 4 }, (_, i) => [0, 1, 2, 3].reduce((v, k) => v * 256 + text.charCodeAt(4 * i + k), 0));
// What is kept with a game: its name, its comment, its language, its date and its size.
const about = (name: string, size: number): number[] => [...letters(`${name.padEnd(11, '_')}\0${'A game'.padEnd(10)}\0\x01`), 24000000, size, 0];
const contents = (size: number): number[] => Array.from({ length: Math.ceil(size / 4) }, (_, i) => (i * 0x01020305 + 0x10203040) >>> 0);
const held = (o: Orders, at: number, words: number): Orders => { for (let i = 0; i < words; i++) o.see(at + 4 * i); return o; };

test("the Saturn keeps games in its own memory by UGM's start-up program, which another start finds and reads", async () => {
  const [SIZE, SECOND] = [200, 6000];
  // Where the start-up program has the table of its functions for this.
  const first = started(discOf(new Orders()));
  first.run(CLOCK * 2);
  const table = memory(first, 'board.ram', 524288)[0x354 / 4];
  const [FORMAT, ROOM_LEFT, WRITE, READ, DELETE, LISTS, VERIFY] = [2, 3, 4, 5, 6, 7, 8].map((n) => table + 4 * n);
  const begun = (): Orders => new Orders().call(0x06000358, 0x06040000, WORK, PARTS);

  const saving = begun().call(FORMAT).call(ROOM_LEFT, 0, SIZE, ROOM);
  held(saving, ROOM + 16, 1);
  saving.copy(GAME, about('FIRST', SIZE)).copy(GAME + 64, contents(SIZE)).call(WRITE, 0, GAME, GAME + 64, 0).call(WRITE, 0, GAME, GAME + 64, 1).call(VERIFY, 0, GAME, GAME + 64);
  saving.copy(GAME, about('OTHER', SECOND)).copy(GAME + 64, contents(SECOND)).call(WRITE, 0, GAME, GAME + 64, 0).copy(GAME + 64, [1]).call(VERIFY, 0, GAME, GAME + 64);
  saving.copy(GAME, about('LARGE', 40000)).call(WRITE, 0, GAME, GAME + 64, 0);
  const one = started(discOf(saving));
  one.run(CLOCK * 4);
  const log = logOf(one);
  assert.equal(log.length, 10);
  assert.deepEqual([log[1], log[2], ...log.slice(4)], [0, 0, 0, 6, 0, 0, 7, 4], 'formatted; room; kept; there already; the same; kept; not the same; no room');

  const finding = begun().copy(GAME, about('OTHER', 0)).call(READ, 0, GAME, BACK);
  held(finding, BACK, 8).see(BACK + SECOND - 4);
  finding.copy(LIST, Array<number>(18).fill(0)).copy(GAME, letters('\0\0\0\0')).call(LISTS, 0, GAME, 2, LIST);
  held(finding, LIST, 2).see(LIST + 28).see(LIST + 36).see(LIST + 64);
  finding.copy(GAME, about('FIRST', 0)).call(DELETE, 0, GAME).call(READ, 0, GAME, BACK);
  const two = started(discOf(finding));
  two.load('backup', one.content('backup'));
  two.run(CLOCK * 4);
  const found = logOf(two).slice(1);
  const game = contents(SECOND);
  assert.deepEqual(found, [0, ...game.slice(0, 8), game.at(-1), 2, ...letters('FIRST___'), SIZE, letters('OTHE')[0], SECOND, 0, 5]);
});

test("the sound of a disc's own track comes on the Saturn's two sides, and ends with the track", () => {
  // Three seconds of 441 Hz on the left and 882 Hz on the right.
  const music = new Int16Array(75 * 3 * 588 * 2).map((_, i) => Math.round(8000 * Math.sin((2 * Math.PI * (i >> 1)) / (i & 1 ? 50 : 100))));
  const o = new Orders().pictures(30).put(0x25b00400, 0x20f, 'w');
  // The registers of these two voices say how loud each side of the sound from outside is, and on which side of the console's.
  o.put(0x25b00216, 0x00ff, 'w').put(0x25b00236, 0x00ef, 'w').drive(0x1000, 0x0200, 0, 0x0200);
  const session = started(discImage(dataAndMusic(discOf(o), new Uint8Array(music.buffer))));
  const sides: number[][] = [[], []];
  for (let k = 0; k < 7; k++) for (const { channels } of session.run(CLOCK).audio) channels.forEach((c, side) => { for (const v of c) sides[side].push(v); });
  const first = sides[0].findIndex((v) => Math.abs(v) > 100);
  assert.ok(first > 0 && first < 3 * 44100, 'the sound begins');
  [441, 882].forEach((hz, side) => {
    const got = frequency(Int32Array.from(sides[side].slice(first + 1000, first + 45100)), 44100);
    assert.ok(Math.abs(got.hz - hz) < 0.5 && got.span > 8000, `${hz} Hz: ${got.hz} Hz, ${got.span} high`);
    assert.ok(sides[side].slice(first + 3.2 * 44100).every((v) => v === 0), 'silent after the track');
  });
});

test("a Saturn's program sees that the person has changed the disc, and reads the new one", () => {
  const [HIRQ, DATA] = [0x25890008, 0x25818000];
  const o = new Orders().pictures(30).put(HIRQ, ~0x20, 'w').see(HIRQ, 'w', 0x20);
  for (let k = 0; k < 6; k++) o.pictures(60);
  o.see(HIRQ, 'w', 0x20).drive(0x48fc).drive(0x3000).put(HIRQ, ~0x10, 'w').drive(0x1080, 150, 0x0080, 1).await(HIRQ, 0x10, 0x10).put(HIRQ, ~2, 'w').drive(0x6100, 0, 0, 1).await(HIRQ, 2, 2).see(DATA).see(DATA);
  const session = started(discOf(o));
  session.run(CLOCK * 2);
  session.load('disc', new Uint8Array(0));
  session.run(CLOCK * CHANGE_SECONDS);
  const other = new Uint8Array(200 * 2048);
  other.set([0xca, 0xfe, 0xf0, 0x0d, 1, 2, 3, 4]);
  session.load('disc', other);
  session.run(CLOCK * 6);
  const log = logOf(session);
  assert.equal(log[0], 0, 'the disc that it started from is still there');
  assert.equal(log[1], 0x20, 'the disc was changed');
  assert.deepEqual(log.slice(-2), [0xcafef00d, 0x01020304]);
});
