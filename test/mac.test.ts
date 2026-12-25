// Checks of the first Macintoshes (machines/mac) that checks/mac-mame.ts does not make: their setups
// (machines/mac/setups.json) fill their storages, and the keyboard, the sound, the time of day and the changing of disks do
// what Apple's "Inside Macintosh", Volume III, says. They check this description's own behaviour; no claim rests on them.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { iwm, LOG, LOGGED, rom, SCENE, type Step, via } from '../checks/mac-programs.ts';
import { machineDesign, root as repo } from './load.ts';
import { setupsOf } from '../web/build.ts';
import { makeStorages } from '../web/setup.ts';

const SECOND = 7_833_600;
const board = (steps: Step[], root = 'mac_plus'): Session => {
  const s = new Session(machineDesign(root, 'mac'), wasm);
  s.load('rom', rom(steps));
  return s;
};
const words = (s: Session, at: number, count: number): number[] => {
  const out = new Uint32Array(count);
  s.machine.copyMemory(s.machine.memSlot('board.ram'), out, at / 2);
  return [...out];
};
// Runs until the program ends, and gives what it read; `shown` is called once as each picture is shown.
function log(s: Session, shown: (picture: number) => void = () => {}): number[] {
  for (let last = 0; ;) {
    assert.ok(s.tick < 20 * SECOND, 'the program ends');
    s.run(100_000);
    const [now] = words(s, SCENE, 1);
    if (now === 0xffff) break;
    if (now !== last) shown(last = now!);
  }
  const [high, low] = words(s, LOGGED, 2);
  return words(s, LOG, (high! * 65536 + low! - LOG) / 2);
}

test('the setups fill the ROM and the disks with what the person gives', async () => {
  const setups = setupsOf(join(repo, 'machines/mac'))!;
  const sizes = { rom: 131072, disk: 838484, disk_b: 838484, hard_disk: 20971520 };
  for (const setup of setups.setups) {
    const given = { rom: new Uint8Array(setup.roots[0]!.startsWith('mac_plus') ? 131072 : 65536), ...(setup.name === 'A hard disk' ? { hard_disk: new Uint8Array(4096) } : { disk: new Uint8Array(409600) }) };
    const made = await makeStorages(setups, setup, () => null, async () => { throw new Error('nothing is served'); }, null, '', sizes, given);
    assert.deepEqual(Object.keys(made).sort(), Object.keys(given).sort(), setup.name);
  }
});

// A command to the keyboard, through the VIA's shift register, whose clock the keyboard gives. The data line keeps the last
// bit until the keyboard has read it, and then goes high for the answer.
const ask = (command: number): Step[] => [['p', via(11), 0x1c], ['p', via(10), command], ['until', via(13), 4, 4], ['x', ...new Array(20).fill(via(13))], ['p', via(11), 0x0c],
  ['x', via(10)], ['until', via(13), 4, 4], ['t', via(10), 1, 0xff]];

test('the keyboard tells its model, its test\'s result and the codes of the keys', () => {
  const s = board([['p', via(14), 0x7f], ...ask(0x16), ...ask(0x36), ...ask(0x14), 'show', ...new Array(8).fill(ask(0x14)).flat()]);
  const key = (...held: number[]): void => { s.setInput('keys', held.reduce((k, b) => k | (1n << BigInt(b)), 0n)); s.run(20_000); };
  const got = log(s, () => { key(0); key(0, 0x46); key(0); key(); });
  // The code of A is 1; that of the arrow to the left, 0D, comes after 79.
  assert.deepEqual(got, [0x0b, 0x7d, 0x7b, 0x01, 0x79, 0x0d, 0x79, 0x8d, 0x81, 0x7b, 0x7b]);
});

test('the sound follows its words in the RAM, its page, its volume and its switch', () => {
  const page = (at: number, high: number): Step => ['w', at, ...new Array(370).fill(high << 8)];
  const END = 0x100000;
  const s = board([page(END - 0x300, 0xf0), page(END - 0x5f00, 0x20), ['p', via(0), 0x04], ...[0x4f, 0x47, 0x49].flatMap((pa): Step[] => [['p', via(15), pa], 'show']), ['p', via(0), 0x84], 'show']);
  const level = s.machine.signalSlot('board.sound');
  const levels: number[] = [];
  log(s, () => {
    s.run(2 * 352 * 370);
    s.machine.settle();
    levels.push((s.machine.signalNumber(level) << 16) >> 16);
  });
  // A line's word gives a pulse of (word + 97) / 352 of the line; the loudest volume lets 145 of 256 through, the first 24.
  const at = (high: number, gain: number): number => (high + 97 - 225) * gain;
  assert.deepEqual(levels, [at(0xf0, 145), at(0x20, 145), at(0xf0, 24), at(-97, 24)]);
});

test('the clock starts with the seconds from 1904 to the local time', () => {
  const bits = (b: number): number[] => [7, 6, 5, 4, 3, 2, 1, 0].flatMap((i) => { const d = 0x80 | ((b >> i) & 1); return [d, d | 2, d]; });
  const read = (command: number): Step[] => [['p', via(2), 0x87], ['p', via(0), ...bits(command)], ['p', via(2), 0x86],
    ...Array.from({ length: 8 }, (): Step[] => [['p', via(0), 0x82, 0x80], ['t', via(0), 1, 1]]).flat(), ['p', via(0), 0x84]];
  const s = board([0x8d, 0x89, 0x85].flatMap(read));
  const now = 1_798_000_000;
  s.setInput('now', BigInt(now));
  assert.equal(parseInt(log(s).join(''), 2), Math.floor((now + 2_082_844_800) / 256));
});

test('a drive tells that a disk has been taken out and another put in', () => {
  const lines = (r: number): Step[] => [['x', ...[0, 1, 2].map((i) => iwm(2 * i + ((r >> i) & 1)))], ['p', via(15), 0x4f | ((r >> 3) << 5)]];
  const sense = (r: number): Step[] => [...lines(r), ['x', iwm(13)], ['t', iwm(14), 1, 0x80], ['x', iwm(12)]];
  const both = [...sense(8), ...sense(3)];
  const s = board([['x', iwm(8), iwm(13)], ['p', iwm(15), 0x1f], ['x', iwm(14), iwm(12), iwm(10), iwm(9)], ...both, 'show', ...both, 'show', ...both, ...lines(12), ['x', iwm(7), iwm(6)], ...both]);
  s.load('disk', new Uint8Array(819200));
  // Register 8 is 0 while there is a disk, register 3 is 1 from the time that one is taken out until it is told to forget.
  const got = log(s, (picture) => s.load('disk', new Uint8Array(picture === 1 ? 0 : 409600)));
  assert.deepEqual(got, [0, 0, 0x80, 0x80, 0, 0x80, 0, 0]);
});
