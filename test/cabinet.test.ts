// The cabinet's dials, trackballs and sticks (machines/cabinet), whose turning the comparisons with MAME leave out.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { elaborate, Session } from '../src/index.ts';
import { wasm } from '../src/wasm.ts';
import { filesOf, setOf } from '../checks/mame-board.ts';
import { parseSets, storagesOf } from '../web/sets.ts';
import { machineDesign, machineSources, root } from './load.ts';

// The axes of a game of a machine, stepped with what the first player holds and where the mouse is.
function cabinet(game: string, machine = 'mcr') {
  const all = parseSets(JSON.parse(readFileSync(join(root, `machines/${machine}/sets.json`), 'utf8')), 'sets.json');
  const s = new Session(machineDesign('cabinet_axes', 'cabinet'));
  const m = (s as unknown as { machine: import('../src/executor.ts').Executor }).machine;
  const turns = all.sets.find((x) => x.name === game)!.data.map((i) => all.data[i]).find(([storage]) => storage === 'turns')![1];
  turns.forEach((byte, i) => m.setMemValue(m.memSlot('axes'), i, BigInt(byte)));
  s.setInput('step', 1n);
  return (held: number, x = 0, y = 0, steps = 1): number[] => {
    s.setInput('p1', BigInt(held));
    s.setInput('motion_x', BigInt(x & 0xffff));
    s.setInput('motion_y', BigInt(y & 0xffff));
    s.run(steps);
    m.settle();
    const v = Number(m.signal('values'));
    return [0, 8, 16, 24].map((shift) => (v >>> shift) & 255);
  };
}

test('a dial goes round, by the mouse and by the buttons', () => {
  const turn = cabinet('tron'); // MAME: IPT_DIAL, PORT_SENSITIVITY(50), PORT_KEYDELTA(10), PORT_REVERSE
  assert.equal(turn(0)[0], 255);
  assert.equal(turn(0, 20)[0], 245); // half a count for each of the mouse's, the other way
  assert.equal(turn(0, 20)[0], 245);
  assert.equal(turn(0, -502)[0], 250); // 522 counts back: 261 on, and once round
});

test('a stick goes to its ends, and back to its rest when it is let go', () => {
  const turn = cabinet('kroozr'); // MAME: IPT_AD_STICK_X, rest 100, PORT_MINMAX(48, 152), PORT_KEYDELTA(52)
  const [LEFT, RIGHT, UP] = [4, 8, 1];
  assert.deepEqual(turn(0).slice(0, 2), [100, 100]);
  assert.deepEqual(turn(RIGHT, 0, 0, 3).slice(0, 2), [152, 100]);
  assert.deepEqual(turn(LEFT | UP, 0, 0, 3).slice(0, 2), [48, 48]);
  assert.deepEqual(turn(0, 0, 0, 2).slice(0, 2), [100, 100]);
  assert.deepEqual(turn(0, 10, -20).slice(0, 2), [110, 80]); // the mouse leaves it where it is
  assert.deepEqual(turn(0, 10, -20, 5).slice(0, 2), [110, 80]);
});

test('a stick that turns goes round between its first place and its last', () => {
  const turn = cabinet('ikari3u', 'snk68'); // MAME: IPT_POSITIONAL, PORT_POSITIONS(12), PORT_WRAPS, PORT_SENSITIVITY(5), PORT_KEYDELTA(5), PORT_REVERSE
  const [BACK, ON] = [1 << 7, 1 << 8];
  assert.equal(turn(0)[0], 0);
  assert.equal(turn(ON, 0, 0, 4)[0], 11); // a quarter of a place in each frame, the other way
  assert.equal(turn(BACK, 0, 0, 8)[0], 1);
  assert.equal(turn(0, 30)[0], 11); // the mouse: a place for about each 20
  assert.equal(turn(0, 30 - 20 * 13)[0], 0); // 13 places on: once round and one
});

test('a gear lever stays where its button puts it until the button is pressed again', () => {
  const turn = cabinet('spyhunt', 'mcr3'); // MAME: IPT_BUTTON2, IP_ACTIVE_LOW, PORT_TOGGLE
  const LEVER = 1 << 5;
  assert.equal(turn(0)[0], 1);
  assert.equal(turn(LEVER, 0, 0, 5)[0], 0);
  assert.equal(turn(0, 0, 0, 5)[0], 0);
  assert.equal(turn(LEVER, 0, 0, 5)[0], 1);
});

test('on the whole board, the mouse turns what the processors read', () => {
  for (const [game, machine, signals, turned] of [
    ['arknoid2', 'tnzs', ['dials.count_x'], 40], ['usclssic', 'downtown', ['dials.count_x', 'dials.count_y'], 40], ['calibr50', 'downtown', ['dials.count_x'], 40], ['downtown', 'downtown', ['turned.switches'], 40],
  ] as const) {
    const all = parseSets(JSON.parse(readFileSync(join(root, `machines/${machine}/sets.json`), 'utf8')), 'sets.json');
    const set = setOf(all, game);
    const now = (x: number): number[] => {
      const s = new Session(elaborate(machineSources(machine), set.root), wasm);
      const files = filesOf(all, set, {});
      for (const [name, bytes] of Object.entries(storagesOf(all, set, (rom) => files[all.roms[rom][2]]))) s.load(name, bytes);
      s.setInput('motion_x', BigInt(x));
      s.setInput('motion_y', BigInt(x));
      s.run(600000);
      return signals.map((name) => Number(name.includes('count') ? s.machine.reg(name) : s.machine.signal(name)));
    };
    const still = now(0), moved = now(turned);
    signals.forEach((name, k) => assert.notEqual(moved[k], still[k], `${game}: ${name}`));
  }
});
