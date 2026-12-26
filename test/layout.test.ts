// The controls on a touch screen (web/layout.ts): those that UGM gives the games it serves, those that a machine has when
// nothing else is said, and the machine's keyboard, key by key.

import assert from 'node:assert/strict';
import { test } from './part.ts';
import { DIRECTIONS } from '../web/controls.ts';
import { hasKeys, keyRows, layoutOf, namesOf, padControls, parseLayout, directionSets, usualLayout } from '../web/layout.ts';
import { pressed } from '../web/shot.ts';
import { Session, type HostInfo } from '../src/host.ts';
import { readFileSync } from 'node:fs';
import { machineDesign, root } from './load.ts';

const infoOf = (component: string, dir: string): HostInfo => new Session(machineDesign(component, dir)).info;
const labels = (info: HostInfo) => {
  const { directions, buttons } = usualLayout(info, info.pads[0] ?? null);
  return { directions: directions && DIRECTIONS.map((d) => directions[d]?.press ?? null), buttons: buttons.map((b) => b.label) };
};

for (const dir of ['chip8', 'coco', 'dos-pc', 'electron', 'vic20', 'zx81']) {
  test(`${dir}: its machine has every key and button that setups.json says a game is played with`, () => {
    const { games, setups } = JSON.parse(readFileSync(`${root}machines/${dir}/setups.json`, 'utf8')) as { games: Record<string, { setup: string; controls?: unknown }>; setups: { name: string; roots: string[] }[] };
    const fail = (why: string): never => { throw new Error(why); };
    const played = Object.entries(games).filter(([, g]) => g.controls !== undefined);
    assert.ok(played.length > 0);
    const infos = new Map<string, HostInfo>();
    for (const [id, g] of played) {
      const controls = parseLayout(g.controls, id, fail);
      for (const component of setups.find((x) => x.name === g.setup)!.roots) {
        if (!infos.has(component)) infos.set(component, infoOf(component, dir));
        const info = infos.get(component)!;
        assert.deepEqual(namesOf(layoutOf(info, info.pads[0] ?? null, controls)), controls, `${component}: ${id}`);
      }
    }
  });
}

test('a machine with a pad alone has the controls of its first pad', () => {
  const info = infoOf('nes', 'nes');
  assert.equal(hasKeys(info), false);
  assert.deepEqual(labels(info), { directions: ['up', 'down', 'left', 'right'], buttons: ['B', 'A', 'Select', 'Start'] });
  assert.deepEqual(keyRows(info), []);
});

test('a machine with a keyboard has the keys that most games use beside those of its pad', () => {
  assert.deepEqual(labels(infoOf('ibm_pc_xt', 'ibmpc')), { directions: ['up', 'down', 'left', 'right'], buttons: ['Space', 'Enter', 'Esc', 'Ctrl'] });
  assert.deepEqual(labels(infoOf('flash', 'flash')), { directions: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], buttons: ['Space', 'Enter', 'Esc', 'Ctrl'] });
  assert.deepEqual(labels(infoOf('zx81', 'zx81')).buttons.slice(0, 3), ['Fire', 'Space', 'Enter']);
  // Its pad has the sixteen keys of the keypad.
  assert.equal(labels(infoOf('chip8_octo', 'chip8')).buttons.length, 16);
  // A machine that is only typed at has no key to hold.
  const story = infoOf('zmachine_v5', 'zmachine');
  assert.equal(hasKeys(story), false);
  assert.deepEqual(labels(story), { directions: null, buttons: [] });
});

test('the keyboard has each key of the machine once, with the character that it types', () => {
  const xt = infoOf('ibm_pc_xt', 'ibmpc');
  const keys = keyRows(xt).flat();
  assert.deepEqual(keys.map((k) => k.bits.join()).sort(), [...Array(83).keys()].map((k) => `keys/${k}`).sort());
  // The Electron types ":" where a PC keyboard has its quote; the ZX81 says only what its keys type.
  assert.equal(keyRows(infoOf('electron', 'electron')).flat().find((k) => k.press === 'Quote')?.label, ':');
  const zx81 = infoOf('zx81', 'zx81');
  assert.deepEqual(pressed(zx81, 'KeyP'), pressed(zx81, 'p'));
  assert.deepEqual(keyRows(zx81).slice(0, 2).map((r) => r.map((k) => k.label).join('')), ['1234567890', 'QWERTYUIOP']);
});

test('a person can choose the buttons of a pad beside the keys, and the arrow keys or its directions', () => {
  const atari = infoOf('atari8bit', 'atari8bit');
  assert.deepEqual(padControls(atari, atari.pads[0]).map((c) => c.label), ['Trigger', 'Start', 'Select', 'Option', 'Reset']);
  const zx81 = infoOf('zx81', 'zx81');
  assert.deepEqual(directionSets(zx81, zx81.pads[0]).map((s) => s.name), ['W A S D', 'Controller']);
  // On the IBM PC, the pad is the arrow keys.
  const xt = infoOf('ibm_pc_xt', 'ibmpc');
  assert.deepEqual(directionSets(xt, xt.pads[0]).map((s) => s.name), ['Arrow keys', 'W A S D']);
});

test('the controls of a game are the names of four directions and of buttons with what they do', () => {
  const fail = (why: string): never => { throw new Error(why); };
  assert.deepEqual(parseLayout({ directions: [null, null, 'o', 'p'], buttons: [['Space', 'Shoot']] }, 'x', fail), { directions: [null, null, 'o', 'p'], buttons: [{ press: 'Space', does: 'Shoot' }] });
  assert.deepEqual(parseLayout({ buttons: [['Enter', 'Go on']] }, 'x', fail), { directions: null, buttons: [{ press: 'Enter', does: 'Go on' }] });
  for (const bad of [null, {}, { directions: ['a'] }, { directions: [null, null, null, null] }, { buttons: [['a']] }, { buttons: 'a' }, { buttons: Array(10).fill(['a', 'b']) }, { keys: [] }]) assert.throws(() => parseLayout(bad, 'x', fail), Error, JSON.stringify(bad));
});
