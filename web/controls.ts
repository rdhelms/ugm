// Keyboard, gamepad and touch input, mapped to the bits of the root component's `in` ports.
//
// A bit is 1 while the person holds a key at one of its places on the keyboard (`places`, KeyboardEvent.code), or
// the key that the person bound to it (`key`), or its gamepad control (`pad`), or touches its control on the screen
// (`touch`), or types a character that the bit's key types on the machine. A description's `host places`
// declarations (`HostInfo.places`) give the places of the bits of an input; its `host keyboard` declarations
// (`HostInfo.keyboard`) give the character of each bit's key, at each level (with no bit held, or with a shift bit
// held). Its `host pad` declarations (`HostInfo.pads`) say which bits are directions and which are buttons: by
// default the directions of the first pad are the arrow keys and the gamepad's direction buttons. A button of the
// first pad whose label NAMED_BUTTONS names takes that key and that gamepad button, when no bit has taken them; its
// other buttons, in the order declared, take the keys of DEFAULT_KEYS after the arrows and the gamepad's other
// buttons in turn. Every
// other bit of an input that has no places, in port order and then bit order, takes the next key of DEFAULT_KEYS and
// the next control of DEFAULT_PAD that no bit has yet; DEFAULT_KEYS leaves out every key that is a place of a bit and,
// when the description declares a keyboard, the keys that type characters (TYPING).
//
// A key that the person presses sets the bits at its place when it types no character, when it types the same
// character on every layout (SAME_EVERYWHERE), or when the bit at its place types that character at the level held
// now; otherwise the character it types sets the bits that type that character on the machine: its bit, the first
// `held` bit of its level, and, while it is held, none of the input's other level bits. So typing on any layout
// gives the machine the keys that type the same characters on the machine.

export type PadControl = { kind: 'button'; index: number } | { kind: 'axis'; index: number; sign: 1 | -1 };
// places: the KeyboardEvent.code of each place of the bit, from the description. key: the key the person chose.
// char: the character that the bit's key types with no level bit held (shown to the person; typing uses Keyboard).
// label: what the bit is, from a pad: a direction ("Up") or a button's label. keyChosen, padChosen: the person chose the
// key or the gamepad control (bindNext), so it is kept when the defaults change (keptBindings).
export type Binding = { port: string; bit: number; key: string | null; places?: string[]; char?: number | null; pad: PadControl | null; label?: string; keyChosen?: boolean; padChosen?: boolean };
// chars[k]: the character of bit k, a Unicode code point, 8 for backspace, 9 tab, 13 return, 27 escape, 127 delete
// (ir.ts, Keyboard), typed while one of `held` is 1, or, with `held` empty, while no level bit of the input is 1.
export type Keyboard = { input: string; chars: number[]; held: number[] };
export type Places = { input: string; usages: number[] }; // usages[k]: bit k's USB HID usage ID (ir.ts, Places)
export type Directions = { up: number | null; down: number | null; left: number | null; right: number | null };
export type Pad = { input: string; directions: Directions | null; buttons: { bit: number; label: string }[]; sticks: { x: string; y: string }[] };
// The ports that a stick of the person's pad sets (ir.ts, Pad). The first stick is a gamepad's left one, the second its right.
export type Stick = { x: { name: string; width: number }; y: { name: string; width: number } };
export const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
const ARROWS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const PAD_DIRECTIONS = { up: 12, down: 13, left: 14, right: 15 }; // the standard gamepad layout's direction buttons

// The KeyboardEvent.code of each usage ID of the USB HID Keyboard/Keypad page, as the W3C's "UI Events KeyboardEvent
// code Values" maps them.
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c, k): [number, string] => [0x04 + k, `Key${c}`]);
const digits = '1234567890'.split('').map((c, k): [number, string] => [0x1e + k, `Digit${c}`]);
const fkeys = Array.from({ length: 12 }, (_, k): [number, string] => [0x3a + k, `F${k + 1}`]);
const fkeys2 = Array.from({ length: 12 }, (_, k): [number, string] => [0x68 + k, `F${k + 13}`]);
const numpad = '1234567890'.split('').map((c, k): [number, string] => [0x59 + k, `Numpad${c}`]);
export const USAGE_CODES = new Map<number, string>([
  ...letters, ...digits, [0x28, 'Enter'], [0x29, 'Escape'], [0x2a, 'Backspace'], [0x2b, 'Tab'], [0x2c, 'Space'],
  [0x2d, 'Minus'], [0x2e, 'Equal'], [0x2f, 'BracketLeft'], [0x30, 'BracketRight'], [0x31, 'Backslash'],
  [0x32, 'Backslash'], [0x33, 'Semicolon'], [0x34, 'Quote'], [0x35, 'Backquote'], [0x36, 'Comma'], [0x37, 'Period'],
  [0x38, 'Slash'], [0x39, 'CapsLock'], ...fkeys, [0x46, 'PrintScreen'], [0x47, 'ScrollLock'], [0x48, 'Pause'],
  [0x49, 'Insert'], [0x4a, 'Home'], [0x4b, 'PageUp'], [0x4c, 'Delete'], [0x4d, 'End'], [0x4e, 'PageDown'],
  [0x4f, 'ArrowRight'], [0x50, 'ArrowLeft'], [0x51, 'ArrowDown'], [0x52, 'ArrowUp'], [0x53, 'NumLock'],
  [0x54, 'NumpadDivide'], [0x55, 'NumpadMultiply'], [0x56, 'NumpadSubtract'], [0x57, 'NumpadAdd'],
  [0x58, 'NumpadEnter'], ...numpad, [0x63, 'NumpadDecimal'], [0x64, 'IntlBackslash'], [0x65, 'ContextMenu'],
  [0x66, 'Power'], [0x67, 'NumpadEqual'], ...fkeys2, [0x85, 'NumpadComma'], [0x87, 'IntlRo'], [0x88, 'KanaMode'],
  [0x89, 'IntlYen'], [0x8a, 'Convert'], [0x8b, 'NonConvert'], [0x90, 'Lang1'], [0x91, 'Lang2'],
  [0xe0, 'ControlLeft'], [0xe1, 'ShiftLeft'], [0xe2, 'AltLeft'], [0xe3, 'MetaLeft'], [0xe4, 'ControlRight'],
  [0xe5, 'ShiftRight'], [0xe6, 'AltRight'], [0xe7, 'MetaRight'],
]);

const LETTERS = 'RTYUIOPFGHJKLCVBNM'.split('').map((c) => `Key${c}`);
const DEFAULT_KEYS = [
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyZ', 'KeyX', 'KeyA', 'KeyS', 'KeyQ', 'KeyW', 'KeyE', 'KeyD',
  'Enter', 'ShiftRight', 'Space', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8',
  'Digit9', 'Digit0', ...LETTERS, 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon',
  'Quote', 'Backquote', 'Comma', 'Period', 'Slash', 'Tab', 'Backspace', 'ShiftLeft', 'ControlLeft', 'ControlRight',
  'AltLeft', 'AltRight', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
  ...Array.from({ length: 12 }, (_, k) => `F${k + 1}`),
  ...Array.from({ length: 10 }, (_, k) => `Numpad${k}`),
  'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal', 'NumpadEnter',
];
// The keys whose place on the keyboard types a character on common layouts.
const TYPING = /^(Key.|Digit.|Numpad.*|Space|Enter|Tab|Backspace|Minus|Equal|Bracket.*|Backslash|Semicolon|Quote|Backquote|Comma|Period|Slash)$/;
// The keys that type the same character on every layout (or, on the keypad, one that depends on Num Lock and not on
// the layout).
const SAME_EVERYWHERE = /^(Numpad.*|Space|Enter|Tab|Backspace|Escape)$/;
// The key (KeyboardEvent.code) and the button of the standard gamepad layout that people expect for a button of each
// of these labels, whatever the machine. Only labels with one meaning are here: a label such as "A" names a face
// button on one machine and a hexadecimal key on another, so it takes its keys in order.
const NAMED_BUTTONS: Record<string, { key: string; pad: number }> = {
  Start: { key: 'Enter', pad: 9 },
  Select: { key: 'ShiftRight', pad: 8 },
  Jump: { key: 'Space', pad: 0 },
  Fire: { key: 'Space', pad: 0 },
};

// Buttons of the browser's standard gamepad layout: the four directions, then the face, shoulder, and menu buttons.
const DEFAULT_PAD = [14, 15, 12, 13, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AXIS_THRESHOLD = 0.5;
const AT_REST = 0.1; // a gamepad's stick this near to its centre is at rest: few come back to it exactly
const TAP_HOLD = 60; // milliseconds
const TAP_GAP = 40;

// The label of each control of these pads, by its input and bit.
function labelsOf(pads: Pad[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const p of pads) {
    for (const d of DIRECTIONS) {
      const bit = p.directions?.[d];
      if (bit != null) labels.set(`${p.input}/${bit}`, d[0].toUpperCase() + d.slice(1));
    }
    for (const b of p.buttons) labels.set(`${p.input}/${b.bit}`, b.label);
  }
  return labels;
}

// The same bindings under the labels that these pads give, and without a label for a control that none of them has.
export function labelled(bindings: Binding[], pads: Pad[]): Binding[] {
  const labels = labelsOf(pads);
  return bindings.map(({ label: _, ...b }) => {
    const label = labels.get(`${b.port}/${b.bit}`);
    return label === undefined ? b : { ...b, label };
  });
}

// byName: buttons whose label NAMED_BUTTONS names take its keys; false gives the defaults from before it existed.
export function defaultBindings(ports: { name: string; width: number }[], keyboards: Keyboard[] = [], pads: Pad[] = [], places: Places[] = [], byName = true): Binding[] {
  const at = (port: string, bit: number) => `${port}/${bit}`;
  const placesOf = new Map<string, string[]>();
  for (const p of places) {
    p.usages.forEach((u, bit) => {
      const code = USAGE_CODES.get(u);
      if (code !== undefined) placesOf.set(at(p.input, bit), [...(placesOf.get(at(p.input, bit)) ?? []), code]);
    });
  }
  const placed = new Set([...placesOf.values()].flat());
  const keys = DEFAULT_KEYS.filter((k) => !placed.has(k) && (keyboards.length === 0 || !TYPING.test(k)));
  const buttons = DEFAULT_PAD.slice();
  // The first pad's controls, and the label of every pad's controls.
  const given = new Map<string, { key: string | null; pad: PadControl | null }>();
  const labels = labelsOf(pads);
  const first = pads[0];
  if (first) {
    const take = <T>(list: T[], x: T): T => {
      const k = list.indexOf(x);
      if (k >= 0) list.splice(k, 1);
      return x;
    };
    for (const d of DIRECTIONS) {
      const bit = first.directions?.[d];
      if (bit != null) given.set(at(first.input, bit), { key: take(keys, ARROWS[d]), pad: { kind: 'button', index: take(buttons, PAD_DIRECTIONS[d]) } });
    }
    // Named buttons first, so that a button declared before them cannot take their keys.
    const named = new Map<number, { key: string | null; pad: number | null }>();
    for (const b of first.buttons) {
      const want = byName ? NAMED_BUTTONS[b.label] : undefined;
      if (want === undefined) continue;
      named.set(b.bit, { key: keys.includes(want.key) ? take(keys, want.key) : null, pad: buttons.includes(want.pad) ? take(buttons, want.pad) : null });
    }
    for (const b of first.buttons) {
      const n = named.get(b.bit);
      let key = n?.key ?? null;
      if (key === null && !placesOf.has(at(first.input, b.bit))) {
        key = keys.find((k) => !k.startsWith('Arrow')) ?? null;
        if (key !== null) take(keys, key);
      }
      let pad = n?.pad ?? null;
      if (pad === null) {
        const free = buttons.find((x) => !Object.values(PAD_DIRECTIONS).includes(x));
        if (free !== undefined) pad = take(buttons, free);
      }
      given.set(at(first.input, b.bit), { key, pad: pad === null ? null : { kind: 'button', index: pad } });
    }
  }
  const out: Binding[] = [];
  for (const p of ports) {
    const chars = keyboards.find((k) => k.input === p.name && k.held.length === 0)?.chars ?? [];
    const hasPlaces = places.some((x) => x.input === p.name);
    for (let bit = 0; bit < p.width; bit++) {
      const label = labels.get(at(p.name, bit));
      const char = chars[bit] ?? 0;
      const where = placesOf.get(at(p.name, bit));
      const none = { key: null, pad: null };
      const b: Binding = {
        port: p.name, bit, char: char !== 0 ? char : null,
        ...(given.get(at(p.name, bit)) ?? (char !== 0 || hasPlaces ? none : { key: keys.shift() ?? null, pad: buttons.length > 0 ? { kind: 'button', index: buttons.shift()! } : null })),
      };
      if (where !== undefined) b.places = where;
      if (label !== undefined) b.label = label;
      out.push(b);
    }
  }
  return out;
}

// The bindings to use, from those a person kept (`stored`) and those the description gives now (`defaults`): each bit
// takes its default key and gamepad control unless the person chose another. A key or control marked chosen is
// chosen; one kept from before the marks existed is chosen when it is neither the default now nor the default that
// `earlier` (the defaults by the rules of that time) gave, and is then marked. Labels, places and characters always
// come from the description.
export function keptBindings(stored: readonly Binding[], defaults: readonly Binding[], earlier: readonly Binding[] = []): Binding[] {
  const same = (a: PadControl | null, b: PadControl | null | undefined): boolean => JSON.stringify(a) === JSON.stringify(b ?? null);
  return defaults.map((d) => {
    const s = stored.find((x) => x.port === d.port && x.bit === d.bit);
    const e = earlier.find((x) => x.port === d.port && x.bit === d.bit);
    const out: Binding = { ...d };
    if (!s) return out;
    if (s.keyChosen || (s.key !== d.key && s.key !== e?.key)) {
      out.key = s.key;
      out.keyChosen = true;
    }
    if (s.padChosen || (!same(s.pad, d.pad) && !same(s.pad, e?.pad))) {
      out.pad = s.pad;
      out.padChosen = true;
    }
    return out;
  });
}

// The character that a key event types (KeyboardEvent.key): a single character, or backspace (8), tab (9), return
// (13), escape (27) or delete (127); null for the keys that type none.
export function typedChar(key: string): number | null {
  const named: Record<string, number> = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, Delete: 127 };
  if (key in named) return named[key];
  const c = key.codePointAt(0);
  return c !== undefined && String.fromCodePoint(c) === key ? c : null;
}

export function describeKey(b: Binding): string {
  const keys = [...(b.places ?? []), ...(b.key !== null && !b.places?.includes(b.key) ? [b.key] : [])];
  if (keys.length > 0) return keys.join(' · ');
  if (b.char === 13) return 'types return';
  if (b.char === 8) return 'types backspace';
  if (b.char === 32) return 'types space';
  if (b.char === 9) return 'types tab';
  if (b.char === 27) return 'types escape';
  if (b.char === 127) return 'types delete';
  return b.char != null ? `types ${String.fromCodePoint(b.char)}` : '—';
}

export function describePad(c: PadControl | null): string {
  if (!c) return '—';
  return c.kind === 'button' ? `button ${c.index}` : `axis ${c.index} ${c.sign > 0 ? '+' : '−'}`;
}

function padHeld(pads: (Gamepad | null)[], c: PadControl): boolean {
  for (const g of pads) {
    if (!g) continue;
    if (c.kind === 'button' && g.buttons[c.index]?.pressed) return true;
    if (c.kind === 'axis' && (g.axes[c.index] ?? 0) * c.sign > AXIS_THRESHOLD) return true;
  }
  return false;
}

// Where stick k of the gamepads is, across and down, each from -1 to 1: the stick that is pushed the furthest.
function stickAt(pads: (Gamepad | null)[], k: number): [number, number] {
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

// The first control held on any gamepad, for binding.
function anyPadControl(pads: (Gamepad | null)[]): PadControl | null {
  for (const g of pads) {
    if (!g) continue;
    const b = g.buttons.findIndex((x) => x.pressed);
    if (b >= 0) return { kind: 'button', index: b };
    const a = g.axes.findIndex((x) => Math.abs(x) > AXIS_THRESHOLD);
    if (a >= 0) return { kind: 'axis', index: a, sign: g.axes[a] > 0 ? 1 : -1 };
  }
  return null;
}

// A character being typed: the bit whose key types it, and the level bit held to type it (null: none).
type Typed = { port: string; bit: number; held: number | null };

export class Controls {
  bindings: Binding[];
  private readonly ports: { name: string; width: number }[];
  private readonly keyboards: Keyboard[];
  private readonly sticks: Stick[];
  private readonly keys = new Set<string>(); // the keys (KeyboardEvent.code) held that set bits by place or binding
  private readonly typed = new Map<string, Typed>(); // what each held key (by code) types on the machine
  private readonly touched = new Set<string>(); // "port/bit" of each control held on the screen
  private readonly taps: Typed[] = []; // characters typed on a keyboard that sends no key-up, waiting their turn
  private tapping: Typed | null = null; // the character of `taps` held now
  private readonly values = new Map<string, bigint>();
  private readonly onInput: (port: string, value: bigint) => void;
  private capture: { binding: Binding; kind: 'key' | 'pad'; done: () => void } | null = null;
  private padIdle = true; // no gamepad control was held at the last poll

  constructor(ports: { name: string; width: number }[], bindings: Binding[], onInput: (port: string, value: bigint) => void, keyboards: Keyboard[] = [], sticks: Stick[] = []) {
    this.ports = ports;
    this.sticks = sticks;
    this.bindings = bindings;
    this.onInput = onInput;
    // Each input's level with no bit held comes first, so that a character is typed with no level bit if it can be.
    this.keyboards = [...keyboards].sort((a, b) => Number(a.held.length > 0) - Number(b.held.length > 0));
    for (const p of [...ports, ...sticks.flatMap((s) => [s.x, s.y])]) this.values.set(p.name, 0n);
  }

  // Binds the next key (or gamepad control) the person presses to `binding`; Escape cancels.
  bindNext(binding: Binding, kind: 'key' | 'pad', done: () => void): void {
    this.capture = { binding, kind, done };
  }

  // `code` is the key's place on the keyboard and `key` what it types (KeyboardEvent.code and .key). Returns true
  // when the key sets bits, so that the page does not also act on it.
  keyDown(code: string, key = ''): boolean {
    if (this.capture) {
      const c = this.capture;
      this.capture = null;
      if (code !== 'Escape' && c.kind === 'key') {
        c.binding.key = code;
        c.binding.keyChosen = true;
      }
      c.done();
      return true;
    }
    const char = typedChar(key);
    const at = this.bindings.filter((b) => b.key === code || (b.places?.includes(code) ?? false));
    const typed = char === null ? null : this.typable(char);
    const byPlace = at.length > 0 && (typed === null || SAME_EVERYWHERE.test(code) || at.some((b) => this.typesNow(b, char!)));
    if (byPlace) this.keys.add(code);
    else if (typed !== null) this.typed.set(code, typed);
    else return false;
    this.update();
    return true;
  }

  keyUp(code: string): boolean {
    const had = this.keys.delete(code);
    if (!this.typed.delete(code) && !had) return false;
    this.update();
    return true;
  }

  // Releases every key, for when the page loses focus and would miss the key-up.
  releaseAll(): void {
    this.keys.clear();
    this.typed.clear();
    this.touched.clear();
    this.update();
  }

  // The bits held by touching their controls on the screen, as "port/bit".
  touch(held: Set<string>): void {
    this.touched.clear();
    for (const h of held) this.touched.add(h);
    this.update();
  }

  // Types a character as a key held briefly and then released, one after another, for keyboards (such as a phone's)
  // that say only what was typed. Returns false when no key of the machine types the character.
  tap(key: string): boolean {
    const c = typedChar(key);
    const t = c === null ? null : this.typable(c);
    if (t === null) return false;
    this.taps.push(t);
    if (this.tapping === null && this.taps.length === 1) this.nextTap();
    return true;
  }

  // A held character lasts long enough for the machine to run while it is held, and a pause between two lets it
  // see the second as a new key.
  private nextTap(): void {
    const c = this.taps.shift();
    if (c === undefined) return;
    this.tapping = c;
    this.update();
    setTimeout(() => {
      this.tapping = null;
      this.update();
      setTimeout(() => this.nextTap(), TAP_GAP);
    }, TAP_HOLD);
  }

  // The level bits of an input: every bit that a keyboard of the input holds.
  private levelBits(port: string): number[] {
    return this.keyboards.filter((k) => k.input === port).flatMap((k) => k.held);
  }

  // Whether the key of binding `b` types `char` at the level that the input's bits hold now.
  private typesNow(b: Binding, char: number): boolean {
    const v = this.values.get(b.port) ?? 0n;
    const on = (bit: number) => ((v >> BigInt(bit)) & 1n) === 1n;
    return this.keyboards.some((k) => k.input === b.port && k.chars[b.bit] === char
      && (k.held.length === 0 ? !this.levelBits(b.port).some(on) : k.held.some(on)));
  }

  // The key of the machine that types `char`, at the first level that types it: the character itself, or else, for
  // a letter, the same letter in the other case, so that the case a person types in does not matter to a
  // description that has one of them.
  private typable(char: number): Typed | null {
    const s = String.fromCodePoint(char);
    const others = [s.toLowerCase(), s.toUpperCase()].filter((o) => o !== s && [...o].length === 1).map((o) => o.codePointAt(0)!);
    for (const c of [char, ...others]) {
      for (const k of this.keyboards) {
        const bit = k.chars.indexOf(c);
        if (c !== 0 && bit >= 0) return { port: k.input, bit, held: k.held[0] ?? null };
      }
    }
    return null;
  }

  // Reads the gamepads; the page calls this once per animation frame.
  poll(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    if (this.capture?.kind === 'pad') {
      const c = anyPadControl(pads);
      if (c && this.padIdle) {
        this.capture.binding.pad = c;
        this.capture.binding.padChosen = true;
        const done = this.capture.done;
        this.capture = null;
        done();
      }
      this.padIdle = c === null;
      return;
    }
    this.padIdle = anyPadControl(pads) === null;
    this.update(pads);
  }

  private give(port: string, v: bigint): void {
    if (v === this.values.get(port)) return;
    this.values.set(port, v);
    this.onInput(port, v);
  }

  value(port: string): bigint {
    return this.values.get(port) ?? 0n;
  }

  private update(pads: (Gamepad | null)[] = navigator.getGamepads ? navigator.getGamepads() : []): void {
    const typed = [...this.typed.values(), ...(this.tapping === null ? [] : [this.tapping])];
    for (const p of this.ports) {
      let v = 0n;
      for (const b of this.bindings) {
        if (b.port !== p.name || b.bit >= p.width) continue;
        const held = (b.key !== null && this.keys.has(b.key)) || (b.places?.some((c) => this.keys.has(c)) ?? false)
          || (b.pad !== null && padHeld(pads, b.pad)) || this.touched.has(`${p.name}/${b.bit}`);
        if (held) v |= 1n << BigInt(b.bit);
      }
      // While a character is typed, the input's level bits are those that type it.
      const mine = typed.filter((t) => t.port === p.name);
      if (mine.length > 0) {
        for (const bit of this.levelBits(p.name)) v &= ~(1n << BigInt(bit));
        for (const t of mine) {
          v |= 1n << BigInt(t.bit);
          if (t.held !== null) v |= 1n << BigInt(t.held);
        }
      }
      this.give(p.name, v);
    }
    this.sticks.forEach((s, k) => {
      const [x, y] = stickAt(pads, k);
      this.give(s.x.name, stickNumber(x, s.x.width));
      this.give(s.y.name, stickNumber(y, s.y.width));
    });
  }
}
