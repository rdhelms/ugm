// Gamepads. A gamepad plays the controls that the screen shows for the game (layout.ts), so that it plays a game for a
// keyboard as well as one for a pad: its direction buttons and its left stick are the directions, and its other buttons
// take the game's buttons, by name where the name says which (NAMED), and else in order. Where a machine has pads for more
// than one person, each gamepad plays one of them: the first that is used the first, the next the next, until the person
// says otherwise. A button that a person chose for a control is that control's in every game of the machine.

import { DIRECTIONS, type Pad, type Stick } from './controls.ts';
import { hasKeys, padLayout, type Control, type Layout } from './layout.ts';
import type { HostInfo } from '../src/host.ts';

export type PadControl = { kind: 'button'; index: number } | { kind: 'axis'; index: number; sign: 1 | -1 };
// A control of the game, and what holds it on a gamepad: any of `on`, the first of which is the one that the page names.
// direction: the control is one of the directions.
export type Assigned = { control: Control; direction: (typeof DIRECTIONS)[number] | null; on: PadControl[] };
// What one person plays with: the controls of a pad, and the ports of its sticks.
export type Seat = { name: string; assigned: Assigned[]; sticks: Stick[] };
// The gamepad control that the person chose for a control of the machine, by keyOfControl.
export type Chosen = Record<string, PadControl>;
export const keyOfControl = (c: Control): string => c.bits.join(' ');

// The choices that the page kept with a machine's keys before it kept them by themselves.
export const chosenWithKeys = (stored: readonly { port: string; bit: number; pad?: PadControl | null; padChosen?: boolean }[]): Chosen =>
  Object.fromEntries(stored.flatMap((b) => (b.padChosen && b.pad ? [[`${b.port}/${b.bit}`, b.pad]] : [])));

const button = (index: number): PadControl => ({ kind: 'button', index });
const same = (a: PadControl, b: PadControl): boolean => a.kind === b.kind && a.index === b.index && (a.kind === 'button' || a.sign === (b as typeof a).sign);

// The buttons are those of the browser's standard gamepad layout: 0 to 3 the lower, right, left and upper of the four under
// the right thumb, 4 and 5 the shoulders, 6 and 7 the triggers, 8 and 9 the two in the middle, 10 and 11 the sticks pressed
// in, and 12 to 15 up, down, left and right.
const DIRECTION_BUTTONS = { up: 12, down: 13, left: 14, right: 15 };
const DIRECTION_AXES = { up: [1, -1], down: [1, 1], left: [0, -1], right: [0, 1] } as const;
// A pad's buttons take these in the order that its description declares them, so a pad whose four lie the same way declares
// them in this order: the lower, the right, the left and the upper.
const IN_ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 8, 9];
// The switches of a machine, such as its Reset, are out of the way of the thumbs.
const FOR_SWITCHES = [9, 8, 11, 10];
// The button that people expect for a control of each of these names, whatever the machine; a name that is on different
// buttons of different pads, such as "A", is not here.
const NAMED = new Map([['Start', 9], ['Run', 9], ['Pause', 9], ['Menu', 9], ['Select', 8], ['Coin', 8], ['Mode', 8], ['Option', 8], ['Jump', 0], ['Fire', 0], ['Trigger', 0],
  ['L', 4], ['R', 5], ['L1', 4], ['R1', 5], ['L2', 6], ['R2', 7], ['L3', 10], ['R3', 11]]);
// A pad's own button of one of these names stops or restarts the game, so it has a gamepad's only when the person gives it one.
const STOPS = /^(Power|Off|Reset|Sleep|Test)$|service/i;
// The same as NAMED for keys, where the layout has another button to act with.
const NAMED_KEYS = new Map([['Enter', 9], ['Escape', 8]]);

// Which gamepad control each control of a layout is on. switches: controls that are given a button when one is left.
export function assign(layout: Layout, switches: Control[], chosen: Chosen, sticks: boolean): Assigned[] {
  const out: Assigned[] = [];
  const all = [...layout.buttons, ...switches];
  const taken = [...DIRECTIONS.flatMap((d) => layout.directions?.[d] ?? []), ...all].flatMap((c) => chosen[keyOfControl(c)] ?? []);
  const free = (k: number): boolean => !taken.some((t) => same(t, button(k)));
  const take = (k: number | undefined): PadControl[] => {
    if (k === undefined) return [];
    taken.push(button(k));
    return [button(k)];
  };
  for (const d of DIRECTIONS) {
    const control = layout.directions?.[d];
    if (!control) continue;
    const own = chosen[keyOfControl(control)];
    const [index, sign] = DIRECTION_AXES[d];
    // Where the pad has a stick of its own, the gamepad's stick is that one.
    const on = own ? [own] : [button(DIRECTION_BUTTONS[d]), ...(sticks ? [] : [{ kind: 'axis', index, sign } as const])].filter((p) => !taken.some((t) => same(t, p)));
    out.push({ control, direction: d, on });
  }
  const acts = layout.buttons.some((c) => !NAMED_KEYS.has(c.press));
  const named = new Map<Control, PadControl[]>();
  for (const c of all) {
    const own = chosen[keyOfControl(c)];
    const k = (c.does === 'Start' || c.does === 'Pause' ? NAMED.get(c.does) : undefined) ?? NAMED.get(c.press) ?? (acts ? NAMED_KEYS.get(c.press) : undefined);
    if (own) named.set(c, [own]);
    else if (k !== undefined && free(k)) named.set(c, take(k));
  }
  for (const c of all) out.push({ control: c, direction: null, on: named.get(c) ?? take((switches.includes(c) ? FOR_SWITCHES : STOPS.test(c.press) ? [] : IN_ORDER).find(free)) });
  return out;
}

const nameOf = (pad: string): string => pad.replace(/_/g, ' ').replace(/(\D)(\d+)$/, '$1 $2').replace(/ {2,}/g, ' ').replace(/^./, (c) => c.toUpperCase());
// The pads that each a person of their own holds: the first, and those with directions or sticks.
const isPersons = (p: Pad, k: number): boolean => k === 0 || p.directions !== null || p.sticks.length > 0;

// The seats of a machine. pads: its pads, or those of its cabinet in their places (sets.ts), the first of them that of the
// layout; stick: the ports of a pad's stick.
export function seatsOf(info: HostInfo, pads: Pad[], layout: Layout, chosen: Chosen, stick: (s: Pad['sticks'][number]) => Stick): Seat[] {
  const has = new Set([...layout.buttons, ...DIRECTIONS.flatMap((d) => layout.directions?.[d] ?? [])].flatMap((c) => c.bits));
  const switches = pads.slice(1).filter((p, k) => !isPersons(info.pads[k + 1] ?? p, k + 1)).flatMap((p) => padLayout(p).buttons).filter((c) => !c.bits.some((b) => has.has(b)));
  const first: Seat = { name: info.pads[0]?.buttons.length ? nameOf(info.pads[0].name) : hasKeys(info) ? 'Keyboard' : 'Player 1', assigned: assign(layout, switches, chosen, (pads[0]?.sticks.length ?? 0) > 0), sticks: (pads[0]?.sticks ?? []).map(stick) };
  const others = pads.flatMap((p, k): Seat[] => (k === 0 || !isPersons(info.pads[k] ?? p, k) ? []
    : [{ name: nameOf(info.pads[k]?.name ?? `Player ${k + 1}`), assigned: assign(padLayout(p), [], chosen, p.sticks.length > 0), sticks: p.sticks.map(stick) }]));
  return [first, ...others];
}

// What a person's choice of a gamepad control for a control makes of their choices: a control of the same seat that was on
// it takes the one that this control was on.
export function choose(chosen: Chosen, seat: Seat, a: Assigned, on: PadControl): Chosen {
  const other = seat.assigned.find((x) => x !== a && x.on.some((p) => same(p, on)));
  return { ...chosen, ...(other && a.on.length > 0 ? { [keyOfControl(other.control)]: a.on[0] } : {}), [keyOfControl(a.control)]: on };
}

// ----- names -------------------------------------------------------------------------------------------------------

type Make = 'PlayStation' | 'Nintendo' | 'Xbox';
const BUTTON_NAMES: Record<Make, string[]> = {
  Xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'Left stick in', 'Right stick in'],
  PlayStation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3'],
  Nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'Left stick in', 'Right stick in'],
};
const AXIS_NAMES = [['Left stick ←', 'Left stick →'], ['Left stick ↑', 'Left stick ↓'], ['Right stick ←', 'Right stick →'], ['Right stick ↑', 'Right stick ↓']];
type Named = Pick<Gamepad, 'id' | 'mapping'>;

// Whose names are on a gamepad's buttons, from what the browser says of it, which has the number of its maker (054c Sony, 057e
// Nintendo) or its name. Most others have the names of an Xbox controller.
function makeOf(id: string): Make {
  if (/054c|playstation|dualsense|dualshock/i.test(id)) return 'PlayStation';
  return /057e|joy-?con|nintendo/i.test(id) ? 'Nintendo' : 'Xbox';
}

// The name of a control on a gamepad; with no gamepad, on an Xbox controller. The browser does not know which button is which
// on a gamepad whose mapping is not standard.
export function padName(c: PadControl, g: Named | null): string {
  if (g && g.mapping !== 'standard') return c.kind === 'button' ? `Button ${c.index + 1}` : `Axis ${c.index + 1} ${c.sign > 0 ? '+' : '−'}`;
  if (c.kind === 'axis') return AXIS_NAMES[c.index]?.[c.sign > 0 ? 1 : 0] ?? `Axis ${c.index + 1} ${c.sign > 0 ? '+' : '−'}`;
  return BUTTON_NAMES[makeOf(g?.id ?? '')][c.index] ?? ['↑', '↓', '←', '→'][c.index - 12] ?? `Button ${c.index + 1}`;
}

// What a person calls the gamepad: what the browser says of it, without the numbers of its maker and kind.
export const gamepadName = (id: string): string => id.replace(/\s*\((?:[^()]*(?:vendor|gamepad)[^()]*)\)/gi, '').replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '').trim() || 'Gamepad';

// ----- reading the gamepads ----------------------------------------------------------------------------------------

const THRESHOLD = 0.5;
const AT_REST = 0.1; // a gamepad's stick this near to its centre is at rest: few come back to it exactly
type Pads = readonly (Gamepad | null)[];
export const connected = (): Gamepad[] => [...(navigator.getGamepads?.() ?? [])].filter((g) => g !== null);

const holds = (g: Gamepad, c: PadControl): boolean => (c.kind === 'button' ? g.buttons[c.index]?.pressed ?? false : (g.axes[c.index] ?? 0) * c.sign > THRESHOLD);

// Where stick k of the gamepads is, across and down, each from -1 to 1: the stick that is pushed the furthest.
function stickAt(pads: Pads, k: number): [number, number] {
  let [x, y, far] = [0, 0, AT_REST];
  for (const g of pads) {
    const [gx, gy] = [g?.axes[2 * k] ?? 0, g?.axes[2 * k + 1] ?? 0];
    if (Math.hypot(gx, gy) > far) [x, y, far] = [gx, gy, Math.hypot(gx, gy)];
  }
  const part = far === AT_REST ? 0 : (Math.min(far, 1) - AT_REST) / (1 - AT_REST) / Math.min(far, 1);
  return [x * part, y * part];
}
// A place from -1 to 1 as a signed number of `width` bits.
export const stickNumber = (v: number, width: number): bigint => BigInt.asUintN(width, BigInt(Math.round(Math.max(-1, Math.min(1, v)) * (2 ** (width - 1) - (v < 0 ? 0 : 1)))));

export class Gamepads {
  // The place of each gamepad that has been used, by its index: 0 plays the first seat, and so on.
  private readonly places = new Map<number, number>();
  // The axes of each gamepad as they were when it was first seen: some, such as a trigger, rest at an end.
  private readonly rest = new Map<number, readonly number[]>();
  private readonly using = new Set<number>(); // those that held a control at the last look
  private readonly onUsed: (g: Gamepad, joined: boolean) => void;

  // onUsed: a control of the gamepad is held after none was; joined: it is the first ever, which gives the gamepad its place.
  constructor(onUsed: (g: Gamepad, joined: boolean) => void) {
    this.onUsed = onUsed;
  }

  // The control held on a gamepad, or null.
  private heldOn(g: Gamepad): PadControl | null {
    const b = g.buttons.findIndex((x) => x.pressed);
    if (b >= 0) return button(b);
    const rest = this.rest.get(g.index) ?? [];
    const a = g.axes.findIndex((x, k) => Math.abs(x) > THRESHOLD && Math.abs(x - (rest[k] ?? 0)) > THRESHOLD);
    return a >= 0 ? { kind: 'axis', index: a, sign: g.axes[a] > 0 ? 1 : -1 } : null;
  }

  // Sees which gamepads there are and which are used; gives the first control held on any, and its gamepad.
  look(): { g: Gamepad; on: PadControl } | null {
    const pads = connected();
    // Its place is free again for another gamepad when one goes away.
    for (const k of [...this.rest.keys()].filter((k) => !pads.some((g) => g.index === k))) {
      this.rest.delete(k);
      this.places.delete(k);
      this.using.delete(k);
    }
    let first: { g: Gamepad; on: PadControl } | null = null;
    for (const g of pads) {
      if (!this.rest.has(g.index)) this.rest.set(g.index, [...g.axes]);
      const on = this.heldOn(g);
      if (!on) {
        this.using.delete(g.index);
        continue;
      }
      first ??= { g, on };
      if (this.using.has(g.index)) continue;
      this.using.add(g.index);
      const joined = !this.places.has(g.index);
      if (joined) this.places.set(g.index, [...Array(this.places.size + 1).keys()].find((k) => ![...this.places.values()].includes(k))!);
      this.onUsed(g, joined);
    }
    return first;
  }

  // Which of so many seats a gamepad plays; one that has not been used yet plays only when it is the only one.
  seatOf(g: Gamepad, seats: number): number | null {
    const place = this.places.get(g.index) ?? (connected().length === 1 ? 0 : null);
    return place === null || seats === 0 ? null : place % seats;
  }
  setSeat(g: Gamepad, seat: number): void {
    this.places.set(g.index, seat);
  }

  // The bits that the gamepads hold, each as "input/bit", and the values of the ports of the seats' sticks.
  held(seats: readonly Seat[]): { bits: Set<string>; sticks: Map<string, bigint> } {
    const bits = new Set<string>();
    const sticks = new Map<string, bigint>();
    const pads = connected();
    seats.forEach((s, k) => {
      const of = pads.filter((g) => this.seatOf(g, seats.length) === k);
      for (const a of s.assigned) if (of.some((g) => a.on.some((c) => holds(g, c)))) for (const b of a.control.bits) bits.add(b);
      s.sticks.forEach((stick, n) => {
        const [x, y] = stickAt(of, n);
        sticks.set(stick.x.name, stickNumber(x, stick.x.width));
        sticks.set(stick.y.name, stickNumber(y, stick.y.width));
      });
    });
    return { bits, sticks };
  }
}
