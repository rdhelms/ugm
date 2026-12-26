// Gamepads (web/gamepads.ts): which of a gamepad's buttons plays each control of a game, whom each gamepad plays, and what its
// buttons are called.

import assert from 'node:assert/strict';
import { test } from './part.ts';
import { Controls, defaultBindings, type Pad } from '../web/controls.ts';
import { choose, chosenWithKeys, gamepadName, Gamepads, keyOfControl, padName, seatsOf, type Chosen, type PadControl, type Seat } from '../web/gamepads.ts';
import { layoutOf, usualLayout, type NamedLayout } from '../web/layout.ts';
import { Session, type HostInfo } from '../src/host.ts';
import { machineDesign } from './load.ts';

const infoOf = (component: string, dir: string): HostInfo => new Session(machineDesign(component, dir)).info;
const stick = (s: Pad['sticks'][number]) => ({ x: { name: s.x, width: 8 }, y: { name: s.y, width: 8 } });
const seats = (info: HostInfo, chosen: Chosen = {}, named: NamedLayout | null = null): Seat[] => {
  const pad = info.pads[0] ?? null;
  return seatsOf(info, info.pads, named ? layoutOf(info, pad, named) : usualLayout(info, pad), chosen, stick);
};
const on = (c: PadControl | undefined): string => (c === undefined ? '' : c.kind === 'button' ? String(c.index) : `axis ${c.index}${c.sign > 0 ? '+' : '-'}`);
const buttons = (s: Seat) => Object.fromEntries(s.assigned.filter((a) => a.direction === null).map((a) => [a.control.label, on(a.on[0])]));
const directions = (s: Seat) => s.assigned.filter((a) => a.direction !== null).map((a) => a.on.map(on).join(' '));

// Runs `f` with a browser that has gamepads, which `set` gives.
type Held = { index: number; axes: number[]; held: number[] };
function withGamepads(f: (set: (...pads: Held[]) => void) => void): void {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let now: Held[] = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [null, ...now.map((g) => ({ ...g, id: 'pad', mapping: 'standard', buttons: Array.from({ length: 17 }, (_, k) => ({ pressed: g.held.includes(k) })) }))] } });
  try {
    f((...pads) => { now = pads; });
  } finally {
    if (before) Object.defineProperty(globalThis, 'navigator', before);
  }
}

test('a gamepad has each button of a pad, by its name or else in the pad\'s order, and the directions on its direction buttons and its left stick', () => {
  const [one, two, ...more] = seats(infoOf('nes', 'nes'));
  assert.deepEqual(buttons(one), { B: '0', A: '1', Select: '8', Start: '9' });
  assert.deepEqual(directions(one), ['12 axis 1-', '13 axis 1+', '14 axis 0-', '15 axis 0+']);
  // The second player's pad has the same, for a gamepad of its own.
  assert.deepEqual([one.name, two.name, more.length], ['Player 1', 'Player 2', 0]);
  assert.deepEqual(buttons(two), buttons(one));
  assert.deepEqual(two.assigned.map((a) => a.control.bits.join()), one.assigned.map((a) => a.control.bits.join().replace(one.assigned[0].control.bits[0].split('/')[0], two.assigned[0].control.bits[0].split('/')[0])));
  // Each button of the Super Nintendo's pad is where that pad has it: B lowest, A at the right, Y at the left, X at the top.
  assert.deepEqual(buttons(seats(infoOf('snes', 'snes'))[0]), { B: '0', A: '1', Y: '2', X: '3', L: '4', R: '5', Select: '8', Start: '9' });
  assert.deepEqual(buttons(seats(infoOf('glide', 'glide'))[0]), { Start: '9', Retry: '0' });
});

test('a machine\'s switches take the buttons away from the thumbs, and one that stops the game takes none on a pad that has it', () => {
  const atari = buttons(seats(infoOf('atari2600', 'atari2600'))[0]);
  assert.deepEqual([atari.Fire, atari.Reset, atari.Select], ['0', '9', '8']);
  assert.ok(Object.entries(atari).every(([name, k]) => name === 'Fire' || k === '' || Number(k) >= 8));
  assert.equal(buttons(seats(infoOf('neo_geo_pocket', 'neo-geo-pocket'))[0]).Power, '');
});

test('on a machine with a keyboard, a gamepad plays the keys that the game is played with', () => {
  const xt = infoOf('ibm_pc_xt', 'ibmpc');
  assert.deepEqual(buttons(seats(xt)[0]), { Space: '0', Enter: '9', Esc: '8', Ctrl: '1' });
  const game: NamedLayout = { directions: ['KeyW', 'KeyS', null, null], buttons: [{ press: 'KeyF', does: 'Shoot' }, { press: 'Enter', does: 'Go on' }, { press: 'KeyP', does: 'Pause' }] };
  const [seat] = seats(xt, {}, game);
  // Enter has the button of the first of two that ask for it, and the other has the next in order.
  assert.deepEqual(buttons(seat), { F: '0', Enter: '9', P: '1' });
  assert.deepEqual(directions(seat), ['12 axis 1-', '13 axis 1+']);
  // With nothing else to act with, Enter is the button that a thumb is on.
  assert.deepEqual(buttons(seats(xt, {}, { directions: null, buttons: [{ press: 'Enter', does: 'Go on' }] })[0]), { Enter: '0' });
  // Flash's games have no pad at all.
  assert.deepEqual(buttons(seats(infoOf('flash', 'flash'))[0]), { Space: '0', Enter: '9', Esc: '8', Ctrl: '1' });
});

test('a button that the person chose is that control\'s, and the control that had it takes the other\'s', () => {
  const nes = infoOf('nes', 'nes');
  const [seat] = seats(nes);
  const a = seat.assigned.find((x) => x.control.label === 'A')!;
  const b = seat.assigned.find((x) => x.control.label === 'B')!;
  const swapped = choose({}, seat, a, { kind: 'button', index: 0 });
  assert.deepEqual(swapped, { [keyOfControl(a.control)]: { kind: 'button', index: 0 }, [keyOfControl(b.control)]: { kind: 'button', index: 1 } });
  assert.deepEqual(buttons(seats(nes, swapped)[0]), { B: '1', A: '0', Select: '8', Start: '9' });
  // One that no control has.
  assert.deepEqual(buttons(seats(nes, choose({}, seat, a, { kind: 'button', index: 7 }))[0]), { B: '0', A: '7', Select: '8', Start: '9' });
  assert.deepEqual(directions(seats(nes, choose({}, seat, seat.assigned[0], { kind: 'axis', index: 3, sign: -1 }))[0]).slice(0, 2), ['axis 3-', '13 axis 1+']);
  assert.deepEqual(chosenWithKeys([{ port: 'p', bit: 3, pad: { kind: 'button', index: 2 }, padChosen: true }, { port: 'p', bit: 4, pad: { kind: 'button', index: 1 } }]), { 'p/3': { kind: 'button', index: 2 } });
});

test('each gamepad plays the first pad that no other plays, from when it is first used, or the one that the person gives it', () => {
  withGamepads((set) => {
    const nes = infoOf('nes', 'nes');
    const joined: number[] = [];
    const pads = new Gamepads((g, first) => { if (first) joined.push(g.index); });
    const controls = new Controls(nes.inputs, defaultBindings(nes.inputs, [], nes.pads), () => {}, [], pads);
    controls.seats = seats(nes);
    const [p1, p2] = controls.seats.map((s) => s.assigned.find((a) => a.control.label === 'A')!.control.bits[0].split('/'));
    const bit = (p: string[]) => (controls.value(p[0]) >> BigInt(p[1])) & 1n;
    // What the two gamepads do: the buttons held on each, and the direction that its left stick leans across.
    const see = (a: number[], b: number[], across = 0) => {
      set({ index: 0, axes: [0, 0], held: a }, { index: 1, axes: [across, 0], held: b });
      pads.look();
      controls.poll();
      return [bit(p1), bit(p2)];
    };
    assert.deepEqual(see([], []), [0n, 0n]);
    assert.deepEqual(see([], [1]), [1n, 0n], 'the second to be connected is the first to be used');
    assert.deepEqual(see([1], []), [0n, 1n]);
    assert.deepEqual(see([1], [1]), [1n, 1n]);
    assert.deepEqual(joined, [1, 0]);
    // A stick is the directions of its own player.
    see([], [], -1);
    const left = (k: number) => controls.seats[k].assigned.find((a) => a.direction === 'left')!.control.bits[0].split('/');
    assert.deepEqual([bit(left(0)), bit(left(1))], [1n, 0n]);
    const [first] = [...navigator.getGamepads()].filter((g) => g !== null);
    pads.setSeat(first, 0);
    assert.deepEqual(see([1], []), [1n, 0n]);
    // One that is taken away leaves its place to the next.
    set({ index: 1, axes: [0, 0], held: [] });
    pads.look();
    set({ index: 1, axes: [0, 0], held: [] }, { index: 2, axes: [0, 0], held: [1] });
    pads.look();
    assert.equal(pads.seatOf({ index: 2 } as Gamepad, 2), 1);
    // On a game for one, all of them play it.
    assert.equal(pads.seatOf({ index: 2 } as Gamepad, 1), 0);
  });
});

test('a control that rests at an end, as some triggers do, is not one that is used', () => {
  withGamepads((set) => {
    const pads = new Gamepads(() => {});
    set({ index: 0, axes: [0, 0, -1], held: [] });
    assert.equal(pads.look(), null);
    set({ index: 0, axes: [0, 0, 1], held: [] });
    assert.deepEqual(pads.look()?.on, { kind: 'axis', index: 2, sign: 1 });
  });
});

test('a gamepad\'s sticks set the ports of a pad\'s sticks: 0 at rest, and the ends of a signed number of the port\'s width', () => {
  const port = (n: string) => ({ x: { name: `${n}x`, width: 8 }, y: { name: `${n}y`, width: 4 } });
  withGamepads((set) => {
    const c = new Controls([], [], () => {}, [], new Gamepads(() => {}));
    c.seats = [{ name: '', assigned: [], sticks: [port('l'), port('r')] }];
    const at = (...axes: number[]) => {
      set({ index: 0, axes, held: [] });
      c.poll();
      return ['lx', 'ly', 'rx', 'ry'].map((n) => Number(c.value(n)));
    };
    assert.deepEqual(at(0.05, -0.05, 0, 0), [0, 0, 0, 0]);
    assert.deepEqual(at(1, 0, 0, -1), [127, 0, 0, 8]);
    assert.deepEqual(at(-1, 0, 0, 1), [128, 0, 0, 7]);
    assert.equal(at(0.55, 0, 0, 0)[0], 64);
    assert.deepEqual(at(0, 0, 0, 0), [0, 0, 0, 0]);
  });
  // A pad with sticks of its own has the gamepad's for them, and its directions on the direction buttons alone.
  assert.deepEqual(directions(seats(infoOf('playstation', 'playstation'))[0]), ['12', '13', '14', '15']);
});

test('the buttons have the names that are on the gamepad', () => {
  const name = (c: PadControl, id: string, mapping: GamepadMappingType = 'standard') => padName(c, { id, mapping });
  const [low, start]: PadControl[] = [{ kind: 'button', index: 0 }, { kind: 'button', index: 9 }];
  const xbox = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
  const sony = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
  assert.deepEqual([xbox, sony, '057e-2009-Pro Controller', 'Some pad'].map((id) => [name(low, id), name(start, id)]), [['A', 'Menu'], ['✕', 'Options'], ['B', '+'], ['A', 'Menu']]);
  assert.equal(padName(low, null), 'A');
  assert.equal(name(low, 'Old joystick', ''), 'Button 1');
  assert.equal(name({ kind: 'axis', index: 1, sign: -1 }, xbox), 'Left stick ↑');
  assert.equal(name({ kind: 'axis', index: 5, sign: 1 }, 'Old joystick', ''), 'Axis 6 +');
  assert.deepEqual([xbox, sony, '057e-2009-Pro Controller', ''].map(gamepadName), ['Xbox Wireless Controller', 'DualSense Wireless Controller', 'Pro Controller', 'Gamepad']);
});

