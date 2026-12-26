// The page's keys: the default bindings that a description's places give, and typing on keyboards of any layout.

import assert from 'node:assert/strict';
import { test } from './part.ts';
import { Controls, defaultBindings, keptBindings, labelled, type Binding } from '../web/controls.ts';
import { Session } from '../src/host.ts';
import { machineDesign } from './load.ts';

// The 83-key keyboard of the IBM PC XT, by scan code (1 to 83), as the codes of the page's keys (KeyboardEvent.code):
// where each key is, written out apart from the description's table of USB usages.
const XT_KEYS = [
  'Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0',
  'Minus', 'Equal', 'Backspace', 'Tab', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO',
  'KeyP', 'BracketLeft', 'BracketRight', 'Enter', 'ControlLeft', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH',
  'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote', 'Backquote', 'ShiftLeft', 'Backslash', 'KeyZ', 'KeyX', 'KeyC',
  'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', 'ShiftRight', 'NumpadMultiply', 'AltLeft', 'Space',
  'CapsLock', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'NumLock', 'ScrollLock', 'Numpad7',
  'Numpad8', 'Numpad9', 'NumpadSubtract', 'Numpad4', 'Numpad5', 'Numpad6', 'NumpadAdd', 'Numpad1', 'Numpad2',
  'Numpad3', 'Numpad0', 'NumpadDecimal',
];
// The keys of the Enhanced keyboard that send the scan code of a key of the 83-key keyboard.
const ENHANCED: Record<string, number> = {
  NumpadEnter: 28, ControlRight: 29, NumpadDivide: 53, AltRight: 56, Home: 71, ArrowUp: 72, PageUp: 73,
  ArrowLeft: 75, ArrowRight: 77, End: 79, ArrowDown: 80, PageDown: 81, Insert: 82, Delete: 83,
};

function pc(machine: string) {
  const info = new Session(machineDesign(machine, 'ibmpc')).info;
  // The inputs that keys set: as the page takes them, all but those that a pointer sets (app.ts, bitInputs).
  const pointed = new Set(info.pointers.flatMap((p) => [p.x, p.y, p.motionX, p.motionY, p.buttons, p.wheelX, p.wheelY]));
  const inputs = info.inputs.filter((i) => !pointed.has(i.name));
  const bindings = defaultBindings(inputs, info.keyboard, info.pads, info.places);
  let keys = 0n;
  const controls = new Controls(inputs, bindings, (_, v) => { keys = v; }, info.keyboard);
  // The scan codes of the keys held, in order.
  const held = () => [...Array(84).keys()].filter((k) => (keys >> BigInt(k)) & 1n).map((k) => k + 1);
  return { bindings, controls, held };
}

for (const machine of ['ibm_pc_xt', 'ibm_pc_xt_ega', 'ibm_pc_xt_vga', 'ibm_pc_xt_vga_adlib', 'ibm_pc_xt_vga_sb']) {
  test(`${machine}: the page binds each key by default to its place on the keyboard`, () => {
    const { bindings } = pc(machine);
    const keysOf = (b: Binding) => new Set([...(b.places ?? []), ...(b.key === null ? [] : [b.key])]);
    for (let scan = 1; scan <= 83; scan++) {
      const want = new Set([XT_KEYS[scan - 1], ...Object.keys(ENHANCED).filter((c) => ENHANCED[c] === scan)]);
      assert.deepEqual(keysOf(bindings[scan - 1]), want, `scan code ${scan}`);
    }
    assert.deepEqual(keysOf(bindings[83]), new Set(), 'bit 83 is no key');
    assert.ok(bindings.every((b) => b.pad === null || b.label !== undefined), 'gamepad controls only on the arrows');
  });
}

test('chip8: the page binds each key of the keypad to its place on the keyboard, and to no other key', () => {
  for (const root of ['chip8_vip', 'chip8_schip', 'chip8_vip_extended', 'chip8_octo']) {
    const { inputs, keyboard, pads, places } = new Session(machineDesign(root, 'chip8')).info;
    const keys = defaultBindings(inputs, keyboard, pads, places).filter((b) => b.port === 'keys').map((b) => [...(b.places ?? []), ...(b.key === null ? [] : [b.key])].join());
    assert.deepEqual(keys, ['KeyX', 'Digit1', 'Digit2', 'Digit3', 'KeyQ', 'KeyW', 'KeyE', 'KeyA', 'KeyS', 'KeyD', 'KeyZ', 'KeyC', 'Digit4', 'KeyR', 'KeyF', 'KeyV'], root);
  }
});

test('typing on a US layout presses the keys at their places, Shift included', () => {
  const { controls, held } = pc('ibm_pc_xt');
  controls.keyDown('ShiftLeft', 'Shift');
  assert.deepEqual(held(), [42]);
  controls.keyDown('Slash', '?');
  assert.deepEqual(held(), [42, 53]);
  controls.keyUp('Slash');
  controls.keyUp('ShiftLeft');
  controls.keyDown('ShiftRight', 'Shift');
  controls.keyDown('Digit1', '!');
  assert.deepEqual(held(), [2, 54]);
  controls.keyUp('Digit1');
  controls.keyUp('ShiftRight');
  controls.keyDown('KeyC', 'c');
  assert.deepEqual(held(), [46]);
  controls.keyUp('KeyC');
  assert.deepEqual(held(), []);
});

test('typing on other layouts presses the keys that type the same characters on the PC', () => {
  const { controls, held } = pc('ibm_pc_xt');
  // German: "/" is Shift and 7; the PC types it with / and no shift.
  controls.keyDown('ShiftLeft', 'Shift');
  controls.keyDown('Digit7', '/');
  assert.deepEqual(held(), [53]);
  controls.keyUp('Digit7');
  assert.deepEqual(held(), [42]);
  // German: "?" is Shift and ß (the place of -); the PC types it with Shift and /.
  controls.keyDown('Minus', '?');
  assert.deepEqual(held(), [42, 53]);
  controls.keyUp('Minus');
  controls.keyUp('ShiftLeft');
  // German: "z" is where the US layout has Y.
  controls.keyDown('KeyY', 'z');
  assert.deepEqual(held(), [44]);
  controls.keyUp('KeyY');
  // French: "a" is where the US layout has Q, and "1" is Shift and &.
  controls.keyDown('KeyQ', 'a');
  assert.deepEqual(held(), [30]);
  controls.keyUp('KeyQ');
  controls.keyDown('ShiftLeft', 'Shift');
  controls.keyDown('Digit1', '1');
  assert.deepEqual(held(), [2]);
  controls.keyUp('Digit1');
  controls.keyUp('ShiftLeft');
  // A character typed with a level of the PC that is not held: Shift is pressed with it.
  controls.keyDown('Digit1', 'A');
  assert.deepEqual(held(), [30, 42]);
  controls.keyUp('Digit1');
  assert.deepEqual(held(), []);
});

test('keys that type no character, or the same one on every layout, press the key at their place', () => {
  const { controls, held } = pc('ibm_pc_xt');
  controls.keyDown('ControlLeft', 'Control');
  controls.keyDown('KeyC', ''); // with Control, the page passes no character
  assert.deepEqual(held(), [29, 46]);
  controls.releaseAll();
  controls.keyDown('Numpad8', '8'); // Num Lock on: the keypad's 8, not the 8 above the letters
  assert.deepEqual(held(), [72]);
  controls.keyDown('F1', 'F1');
  controls.keyDown('AltRight', 'Alt');
  assert.deepEqual(held(), [56, 59, 72]);
  controls.releaseAll();
  controls.keyDown('Enter', 'Enter');
  assert.deepEqual(held(), [28]);
  controls.releaseAll();
  assert.equal(controls.keyDown('MetaLeft', 'Meta'), false);
});

test('a keyboard that says only what was typed types each character with its level', async () => {
  const { controls, held } = pc('ibm_pc_xt');
  const seen: number[][] = [];
  const watch = setInterval(() => seen.push(held()), 5);
  assert.equal(controls.tap('!'), true);
  assert.equal(controls.tap('x'), true);
  assert.equal(controls.tap('é'), false);
  await new Promise((r) => setTimeout(r, 300));
  clearInterval(watch);
  const distinct = seen.map((h) => h.join(',')).filter((h, k, a) => h !== a[k - 1]);
  assert.deepEqual(distinct.filter((h) => h !== ''), ['2,42', '45']);
});

test('a description with characters and no places types by character, as before', () => {
  const ports = [{ name: 'keys', width: 4 }];
  const keyboards = [{ input: 'keys', chars: [0x61, 13, 0x42, 0], held: [] }];
  const bindings = defaultBindings(ports, keyboards);
  assert.deepEqual(bindings.map((b) => b.key), [null, null, null, 'ArrowLeft']);
  let v = 0n;
  const c = new Controls(ports, bindings, (_, x) => { v = x; }, keyboards);
  c.keyDown('KeyA', 'A'); // the other case of a letter the description has
  assert.equal(v, 0b1n);
  c.keyDown('Enter', 'Enter');
  assert.equal(v, 0b11n);
  c.releaseAll();
  c.keyDown('KeyB', 'b');
  assert.equal(v, 0b100n);
});

test('a pad\'s buttons named Start, Select, Jump or Fire take the keys and gamepad buttons people expect, by name; other labels take keys in order', () => {
  const ports = [{ name: 'buttons', width: 8 }];
  const directions = { up: 4, down: 5, left: 6, right: 7 };
  const keysOf = (pad: { bit: number; label: string }[], keyboards = []) => {
    const bindings = defaultBindings(ports, keyboards, [{ input: 'buttons', directions, buttons: pad, sticks: [] }]);
    return Object.fromEntries(pad.map((b) => [b.label, [bindings[b.bit].key, bindings[b.bit].pad?.index ?? null]]));
  };
  // The Game Boy's order: B, A, Select, Start. B and A take Z and X; Select and Start their own keys, wherever declared.
  assert.deepEqual(keysOf([{ bit: 1, label: 'B' }, { bit: 0, label: 'A' }, { bit: 2, label: 'Select' }, { bit: 3, label: 'Start' }]),
    { B: ['KeyZ', 0], A: ['KeyX', 1], Select: ['ShiftRight', 8], Start: ['Enter', 9] });
  assert.deepEqual(keysOf([{ bit: 0, label: 'Jump' }, { bit: 1, label: 'Start' }]), { Jump: ['Space', 0], Start: ['Enter', 9] });
  assert.deepEqual(keysOf([{ bit: 0, label: 'Start' }, { bit: 1, label: 'Retry' }]), { Start: ['Enter', 9], Retry: ['KeyZ', 0] });
  // Two buttons of one name: the second takes the next keys in order.
  assert.deepEqual(keysOf([{ bit: 0, label: 'Fire' }, { bit: 1, label: 'Jump' }]), { Fire: ['Space', 0], Jump: ['KeyZ', 1] });
  // A description that types characters keeps Enter for typing, so Start takes the next key that types none.
  const typing = keysOf([{ bit: 3, label: 'Start' }], [{ input: 'keys', chars: [0x61], held: [] }] as never);
  assert.equal(typing.Start[1], 9);
  assert.notEqual(typing.Start[0], 'Enter');
});

test('a game\'s own names take the place of the labels, and its keys stay', () => {
  const ports = [{ name: 'p1', width: 6 }];
  const pad = { input: 'p1', directions: { up: 0, down: 1, left: 2, right: 3 }, buttons: [{ bit: 4, label: 'Fire' }, { bit: 5, label: 'Button 2' }], sticks: [] };
  const all = defaultBindings(ports, [], [pad]);
  const own = labelled(all, [{ ...pad, directions: { up: null, down: null, left: 2, right: 3 }, buttons: [{ bit: 4, label: 'Jump' }] }]);
  assert.deepEqual(own.map((b) => b.label), [undefined, undefined, 'Left', 'Right', 'Jump', undefined]);
  assert.deepEqual(own.map((b) => [b.key, b.pad]), all.map((b) => [b.key, b.pad]));
});

test('bindings kept from before give way to the defaults now, except the keys and controls a person chose', () => {
  const ports = [{ name: 'buttons', width: 8 }];
  const pads = [{ input: 'buttons', directions: { up: 2, down: 3, left: 0, right: 1 }, buttons: [{ bit: 4, label: 'Start' }, { bit: 5, label: 'Retry' }], sticks: [] }];
  const now = defaultBindings(ports, [], pads);
  const earlier = defaultBindings(ports, [], pads, [], false);
  assert.equal(earlier[4].key, 'KeyZ'); // before named buttons, Start took the first key in order
  // Kept from before the marks existed: Start and Retry on their old defaults, Left moved to J by the person.
  const old = earlier.map((b) => ({ ...b }));
  old[0].key = 'KeyJ';
  const kept = keptBindings(old, now, earlier);
  assert.equal(kept[4].key, 'Enter', 'Start takes its named default');
  assert.equal(kept[5].key, now[5].key, 'Retry takes its default now');
  assert.equal(kept[0].key, 'KeyJ', 'the key the person chose is kept');
  assert.equal(kept[0].keyChosen, true);
  assert.equal(kept[0].pad?.index, now[0].pad?.index, 'its gamepad control, not chosen, is the default');
  // Marked chosen, a key is kept even when it equals an earlier default.
  const marked = now.map((b) => ({ ...b }));
  marked[4] = { ...marked[4], key: 'KeyZ', keyChosen: true };
  assert.equal(keptBindings(marked, now, earlier)[4].key, 'KeyZ');
  // Binding a key through Controls marks it chosen.
  const c = new Controls(ports, now.map((b) => ({ ...b })), () => {});
  c.bindNext(c.bindings[5], 'key', () => {});
  c.keyDown('KeyQ');
  assert.equal(c.bindings[5].keyChosen, true);
  assert.equal(keptBindings(c.bindings, now, earlier)[5].key, 'KeyQ');
});

test('a gamepad\'s sticks set the ports of a pad\'s sticks: 0 at rest, and the ends of a signed number of the port\'s width', () => {
  const stick = (n: string) => ({ x: { name: `${n}x`, width: 8 }, y: { name: `${n}y`, width: 4 } });
  const values = new Map<string, bigint>();
  const c = new Controls([], [], (port, v) => { values.set(port, v); }, [], [stick('l'), stick('r')]);
  let axes: number[] = [];
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [null, { axes, buttons: [] }, { axes: [0.05, 0], buttons: [] }] } });
  try {
    const at = (...a: number[]) => { axes = a; c.poll(); return ['lx', 'ly', 'rx', 'ry'].map((n) => Number(c.value(n))); };
    assert.deepEqual(at(0.05, -0.05, 0, 0), [0, 0, 0, 0]);
    assert.deepEqual(at(1, 0, 0, -1), [127, 0, 0, 8]);
    assert.deepEqual(at(-1, 0, 0, 1), [128, 0, 0, 7]);
    const [x] = at(0.55, 0, 0, 0);
    assert.equal(x, 64);
    assert.deepEqual(at(0, 0, 0, 0), [0, 0, 0, 0]);
  } finally {
    if (before) Object.defineProperty(globalThis, 'navigator', before);
  }
});
