// When in a machine's run a picture of it is taken: after `at` seconds of the machine's time, in which the keys and buttons
// of `press` were held, each from a second on and for a number of seconds. What is pressed is named as on the machine
// (pressed): a direction ("up", "down", "left" or "right") or a button of its first pad by its label, a key by its place on
// a PC keyboard (a KeyboardEvent.code, such as "Enter"), or, for a machine whose keys type characters, the character, or a
// button of another of its pads by its label. With
// `type` in the place of a press ({"type": text, "from": a second}), the text is typed from that second on, KEY_SECONDS
// for each character.

import { USAGE_CODES, type Pad } from './controls.ts';
import type { HostInfo } from '../src/host.ts';

export type Press = { what: string; from: number; seconds: number };
export type Shot = { at: number; press: Press[] };
export const KEY_SECONDS = 0.2; // half of it held, half of it not

export function parseShot(v: unknown, what: string, fail: (why: string) => never): Shot {
  const o = typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : fail(`${what} is not an object`);
  for (const k of Object.keys(o)) if (!['at', 'press'].includes(k)) fail(`${what} has an unknown field "${k}"`);
  const seconds = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : fail(`${what}: ${String(n)} is not a number of seconds`));
  const press = (Array.isArray(o.press ?? []) ? (o.press ?? []) as unknown[] : fail(`${what}: press is not a list`)).flatMap((p): Press[] => {
    if (Array.isArray(p) && p.length === 3 && typeof p[0] === 'string') return [{ what: p[0], from: seconds(p[1]), seconds: seconds(p[2]) }];
    const t = typeof p === 'object' && p !== null ? p as Record<string, unknown> : fail(`${what}: a press is not [what, second, seconds]`);
    if (typeof t.type !== 'string' || Object.keys(t).some((k) => !['type', 'from'].includes(k))) fail(`${what}: a press is not [what, second, seconds] or {"type", "from"}`);
    const from = seconds(t.from);
    return [...t.type as string].map((c, i) => ({ what: c === '\n' ? '\r' : c, from: from + i * KEY_SECONDS, seconds: KEY_SECONDS / 2 }));
  });
  return { at: seconds(o.at), press };
}

// The character that each key of a PC keyboard types on the US layout, in lower case, by its place.
export const US_KEYS = new Map<string, string>([
  ...'abcdefghijklmnopqrstuvwxyz'.split('').map((c): [string, string] => [`Key${c.toUpperCase()}`, c]),
  ...'1234567890'.split('').map((c): [string, string] => [`Digit${c}`, c]),
  ['Space', ' '], ['Enter', '\r'], ['Backspace', '\b'], ['Tab', '\t'], ['Escape', '\x1b'], ['Delete', '\x7f'], ['Minus', '-'], ['Equal', '='], ['BracketLeft', '['], ['BracketRight', ']'],
  ['Backslash', '\\'], ['Semicolon', ';'], ['Quote', "'"], ['Backquote', '`'], ['Comma', ','], ['Period', '.'], ['Slash', '/'],
]);

// The bits that a press sets, each of an input; empty when the machine has nothing of that name. A key named by its place,
// of a machine that says only what its keys type, is the one that types what a PC keyboard's key there types. pad: the
// machine's first pad, or the one in its place, such as that of a cabinet or of another player.
export function pressed(info: HostInfo, what: string, pad: Pad | null = info.pads[0] ?? null): { input: string; bit: number }[] {
  const direction = pad?.directions && (pad.directions as Record<string, number | null>)[what];
  if (typeof direction === 'number') return [{ input: pad!.input, bit: direction }];
  const button = pad?.buttons.find((b) => b.label === what);
  if (button) return [{ input: pad!.input, bit: button.bit }];
  for (const p of info.places) {
    const bit = p.usages.findIndex((u) => USAGE_CODES.get(u) === what);
    if (bit >= 0) return [{ input: p.input, bit }];
  }
  const typed = US_KEYS.get(what);
  for (const c of typed === undefined ? [what] : [typed, typed.toUpperCase()]) {
    if ([...c].length !== 1) continue;
    for (const k of info.keyboard) {
      const bit = k.chars.indexOf(c.codePointAt(0)!);
      if (bit >= 0) return [{ input: k.input, bit }, ...k.held.slice(0, 1).map((h) => ({ input: k.input, bit: h }))];
    }
  }
  for (const p of info.pads.slice(1)) {
    const other = p.buttons.find((b) => b.label === what);
    if (other) return [{ input: p.input, bit: other.bit }];
  }
  return [];
}
