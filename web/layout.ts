// The controls that the page shows on a touch screen: a direction pad and buttons, each of which holds bits of the machine's
// inputs while a finger is on it. Where they come from, the first of these that there is: what the person chose for the
// game (touch.ts); what setups.json says of a game that UGM serves (setup.ts, `controls`); and the machine's first pad,
// and where the machine has a keyboard, the keys that most games for a keyboard use. Also the machine's own keyboard, key
// by key, for the keys that none of them has.

import { DIRECTIONS, USAGE_CODES, type Pad } from './controls.ts';
import { pressed, US_KEYS } from './shot.ts';
import type { HostInfo } from '../src/host.ts';

// A layout in names, each of a control or key as `pressed` (shot.ts) takes it. directions: those of up, down, left and
// right, each null where the layout has no such direction; null: no direction pad. does: what the button does in the
// game, in a word or two.
export type NamedLayout = { directions: (string | null)[] | null; buttons: { press: string; does: string | null }[] };
// A control on the screen: the bits that it holds, each as "input/bit", and what is written on it.
export type Control = { press: string; label: string; does: string | null; bits: string[] };
export type Layout = { directions: Record<(typeof DIRECTIONS)[number], Control | null> | null; buttons: Control[] };
export const MOST_BUTTONS = 9; // the most that a person can choose, which fit beside a direction pad on a narrow phone

const LABELS: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', Escape: 'Esc', Backspace: '⌫', Tab: 'Tab', CapsLock: 'Caps', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl',
  AltLeft: 'Alt', AltRight: 'Alt', MetaLeft: 'Meta', MetaRight: 'Meta', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Insert: 'Ins', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn', PrintScreen: 'PrtSc', ScrollLock: 'ScrLk', NumLock: 'NumLk',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num −', NumpadMultiply: 'Num ×', NumpadDivide: 'Num ÷', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter', NumpadEqual: 'Num =', NumpadComma: 'Num ,',
};

const bitsOf = (info: HostInfo, press: string, pad: Pad | null): string[] => pressed(info, press, pad).map((b) => `${b.input}/${b.bit}`);

// What is written on a key: the character that it types on the machine, or else its name on a PC keyboard.
function labelOf(info: HostInfo, press: string, bits: string[]): string {
  if (press in LABELS) return LABELS[press];
  const isPlace = [...USAGE_CODES.values()].includes(press);
  if (!isPlace) return [...press].length === 1 ? (press === ' ' ? LABELS.Space : press.toUpperCase()) : press;
  if (press.startsWith('Numpad')) return `Num ${press.slice(6)}`;
  for (const k of info.keyboard) {
    const char = k.held.length > 0 ? 0 : k.chars[Number(bits[0].split('/').at(-1))] ?? 0;
    if (bits[0].startsWith(`${k.input}/`) && char > 32 && char !== 127) return String.fromCodePoint(char).toUpperCase();
  }
  return US_KEYS.get(press)?.toUpperCase() ?? press;
}

// The control of a name; null when the machine has nothing of that name.
export function controlFor(info: HostInfo, press: string, pad: Pad | null, does: string | null = null): Control | null {
  const bits = bitsOf(info, press, pad);
  return bits.length === 0 ? null : { press, label: labelOf(info, press, bits), does, bits };
}

// Whether the machine has a keyboard whose keys are held as well as typed: it says where they are, or some of its bits type
// no character. One that types characters and nothing else, such as a story's, is for typing at alone.
export const hasKeys = (info: HostInfo): boolean => info.places.length > 0
  || info.keyboard.some((k) => k.held.length > 0 || k.chars.some((c) => c === 0));

const ROWS = [
  ['Escape', ...Array.from({ length: 12 }, (_, k) => `F${k + 1}`)],
  ['Backquote', ...'1234567890'.split('').map((c) => `Digit${c}`), 'Minus', 'Equal', 'Backspace'],
  ['Tab', ...'QWERTYUIOP'.split('').map((c) => `Key${c}`), 'BracketLeft', 'BracketRight', 'Backslash'],
  ['CapsLock', ...'ASDFGHJKL'.split('').map((c) => `Key${c}`), 'Semicolon', 'Quote', 'Enter'],
  ['ShiftLeft', 'IntlBackslash', ...'ZXCVBNM'.split('').map((c) => `Key${c}`), 'Comma', 'Period', 'Slash', 'IntlRo', 'ShiftRight'],
  ['ControlLeft', 'MetaLeft', 'AltLeft', 'Space', 'AltRight', 'MetaRight', 'ControlRight'],
  ['Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'],
];
const inRows = new Set(ROWS.flat());

// The machine's keys, in rows as on a PC keyboard, each key once, whatever number of places it has; keys that a PC keyboard
// has elsewhere, or not at all, are in the last rows.
export function keyRows(info: HostInfo): Control[][] {
  if (!hasKeys(info)) return [];
  const seen = new Set<string>();
  const keysOf = (row: string[]): Control[] => row.flatMap((press) => {
    const c = controlFor(info, press, null);
    if (!c || seen.has(c.bits.join())) return [];
    seen.add(c.bits.join());
    return [c];
  });
  const rows = ROWS.map(keysOf);
  const others = keysOf([...new Set(USAGE_CODES.values())].filter((c) => !inRows.has(c)));
  return [...rows, ...Array.from({ length: Math.ceil(others.length / 8) }, (_, k) => others.slice(8 * k, 8 * (k + 1)))].filter((row) => row.length > 0);
}

// The controls of the machine's pads that a person can put on a button beside its keys: those of the first pad, and of a pad
// that has no directions, such as a console's own switches; the pads of other players are left out.
export function padControls(info: HostInfo, pad: Pad | null): Control[] {
  return info.pads.flatMap((p, k) => (k > 0 && (p.directions || p.sticks.length > 0) ? [] : (k === 0 && pad ? pad : p).buttons.flatMap((b) => {
    const c = controlFor(info, b.label, pad);
    return c && c.bits.join() === `${p.input}/${b.bit}` ? [c] : [];
  })));
}

const ARROW_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
// The sets of four that a person can give the direction pad at once, of those that the machine has, each once.
export function directionSets(info: HostInfo, pad: Pad | null): { name: string; directions: string[] }[] {
  const seen = new Set<string>();
  return [{ name: 'Arrow keys', directions: ARROW_KEYS }, { name: 'W A S D', directions: ['KeyW', 'KeyS', 'KeyA', 'KeyD'] }, { name: 'Controller', directions: [...DIRECTIONS] }].filter(({ directions }) => {
    const bits = directions.map((d) => bitsOf(info, d, pad).join());
    if (bits.includes('') || seen.has(bits.join(' '))) return false;
    seen.add(bits.join(' '));
    return true;
  });
}

// The keys, by how many games for a keyboard use them, that fill the places which the machine's own pad leaves of four.
const USUAL = ['Space', 'Enter', 'Escape', 'ControlLeft'];

// The controls of a pad alone, as the pad has them.
export function padLayout(pad: Pad): Layout {
  const own = (bit: number, label: string): Control => ({ press: label, label, does: null, bits: [`${pad.input}/${bit}`] });
  return {
    directions: pad.directions && (Object.fromEntries(DIRECTIONS.map((d) => [d, pad.directions![d] == null ? null : own(pad.directions![d]!, d)])) as Layout['directions']),
    buttons: pad.buttons.map((b) => own(b.bit, b.label)),
  };
}

export function usualLayout(info: HostInfo, pad: Pad | null): Layout {
  const { directions, buttons } = pad ? padLayout(pad) : { directions: null, buttons: [] };
  const keys = hasKeys(info);
  const arrows = keys && !directions ? ARROW_KEYS.map((k) => controlFor(info, k, null)) : [null];
  const more = keys ? USUAL.flatMap((k) => controlFor(info, k, null) ?? []).slice(0, Math.max(0, 4 - buttons.length)) : [];
  return {
    directions: directions ?? (arrows.includes(null) ? null : (Object.fromEntries(DIRECTIONS.map((d, k) => [d, arrows[k]])) as Layout['directions'])),
    buttons: [...buttons, ...more],
  };
}

// A named layout on the machine, without what the machine does not have.
export function layoutOf(info: HostInfo, pad: Pad | null, named: NamedLayout): Layout {
  const four = named.directions?.map((press) => (press === null ? null : controlFor(info, press, pad)));
  return {
    directions: four?.some((c) => c !== null) ? (Object.fromEntries(DIRECTIONS.map((d, k) => [d, four[k]])) as Layout['directions']) : null,
    buttons: named.buttons.flatMap((b) => controlFor(info, b.press, pad, b.does) ?? []),
  };
}

// The controls of a layout, each once.
export const controlsOf = (l: Layout): Control[] => [...(l.directions ? DIRECTIONS.flatMap((d) => l.directions![d] ?? []) : []), ...l.buttons];

export const namesOf = (layout: Layout): NamedLayout => ({
  directions: layout.directions && DIRECTIONS.map((d) => layout.directions![d]?.press ?? null),
  buttons: layout.buttons.map(({ press, does }) => ({ press, does })),
});

// The `controls` of a game in a setups.json: {"directions": the names of up, down, left and right, each null where the game
// has no such direction, "buttons": [[a name, what it does in the game], ...]}, either left out when the game has none.
export function parseLayout(v: unknown, what: string, fail: (why: string) => never): NamedLayout {
  const o = typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : fail(`${what} is not an object`);
  for (const k of Object.keys(o)) if (!['directions', 'buttons'].includes(k)) fail(`${what} has an unknown field "${k}"`);
  const text = (x: unknown): x is string => typeof x === 'string' && x !== '';
  const { directions = null, buttons = [] } = o;
  if (directions !== null && !(Array.isArray(directions) && directions.length === 4 && directions.every((d) => d === null || text(d)) && directions.some(text))) fail(`${what}: directions is not the names of up, down, left and right`);
  if (!Array.isArray(buttons) || buttons.length > MOST_BUTTONS || !buttons.every((b) => Array.isArray(b) && b.length === 2 && b.every(text))) fail(`${what}: buttons is not a list of at most ${MOST_BUTTONS} [name, what it does]`);
  if (directions === null && (buttons as unknown[]).length === 0) fail(`${what} has no control`);
  return { directions: directions as NamedLayout['directions'], buttons: (buttons as [string, string][]).map(([press, does]) => ({ press, does })) };
}
