// Keyboard, gamepad and touch input, mapped to the bits of the root component's `in` ports.
//
// Each bit of each input port can be bound to one key, by the key's place on the keyboard (KeyboardEvent.code), or
// to the character that a key types (KeyboardEvent.key), and to one gamepad control; the bit is 1 while any of them
// is held, or while the person touches the bit's control on the screen (`touch`). A description's `host keyboard`
// declarations (`HostInfo.keyboard`) give the character of each of their bits, and those bits are bound to their
// characters by default. Its `host pad` declarations (`HostInfo.pads`) say which bits are directions and which are
// buttons: by default the directions of the first pad are the arrow keys and the gamepad's direction buttons, and its
// buttons, in the order declared, take the keys of DEFAULT_KEYS after the arrows and the gamepad's other buttons in
// turn. Every other bit, in port order and then bit order, takes the next key of DEFAULT_KEYS and the next control
// of DEFAULT_PAD that no bit has yet; when the description declares a keyboard, DEFAULT_KEYS without the keys that
// type characters (TYPING), so that typing sets only the bits of its characters.

export type PadControl = { kind: 'button'; index: number } | { kind: 'axis'; index: number; sign: 1 | -1 };
// char: a Unicode code point, 8 for backspace, 9 tab, 13 return, 27 escape, 127 delete (ir.ts, Keyboard).
// label: what the bit is, from a pad: a direction ("Up") or a button's label.
export type Binding = { port: string; bit: number; key: string | null; char?: number | null; pad: PadControl | null; label?: string };
type Keyboard = { input: string; chars: number[] };
export type Directions = { up: number | null; down: number | null; left: number | null; right: number | null };
export type Pad = { input: string; directions: Directions | null; buttons: { bit: number; label: string }[] };
export const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
const ARROWS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const PAD_DIRECTIONS = { up: 12, down: 13, left: 14, right: 15 }; // the standard gamepad layout's direction buttons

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
// Buttons of the browser's standard gamepad layout: the four directions, then the face, shoulder, and menu buttons.
const DEFAULT_PAD = [14, 15, 12, 13, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AXIS_THRESHOLD = 0.5;
const TAP_HOLD = 60; // milliseconds
const TAP_GAP = 40;

export function defaultBindings(ports: { name: string; width: number }[], keyboards: Keyboard[] = [], pads: Pad[] = []): Binding[] {
  const keys = (keyboards.length === 0 ? DEFAULT_KEYS : DEFAULT_KEYS.filter((k) => !TYPING.test(k))).slice();
  const buttons = DEFAULT_PAD.slice();
  const at = (port: string, bit: number) => `${port}/${bit}`;
  // The first pad's controls, and the label of every pad's controls.
  const given = new Map<string, { key: string | null; pad: PadControl | null }>();
  const labels = new Map<string, string>();
  const first = pads[0];
  for (const p of pads) {
    for (const d of DIRECTIONS) {
      const bit = p.directions?.[d];
      if (bit != null) labels.set(at(p.input, bit), d[0].toUpperCase() + d.slice(1));
    }
    for (const b of p.buttons) labels.set(at(p.input, b.bit), b.label);
  }
  if (first) {
    const take = <T>(list: T[], x: T): T => (list.splice(list.indexOf(x), 1), x);
    for (const d of DIRECTIONS) {
      const bit = first.directions?.[d];
      if (bit != null) given.set(at(first.input, bit), { key: take(keys, ARROWS[d]), pad: { kind: 'button', index: take(buttons, PAD_DIRECTIONS[d]) } });
    }
    for (const b of first.buttons) {
      const key = keys.find((k) => !k.startsWith('Arrow')) ?? null;
      if (key !== null) take(keys, key);
      const pad = buttons.find((x) => !Object.values(PAD_DIRECTIONS).includes(x));
      given.set(at(first.input, b.bit), { key, pad: pad === undefined ? null : { kind: 'button', index: take(buttons, pad) } });
    }
  }
  const out: Binding[] = [];
  for (const p of ports) {
    const chars = keyboards.find((k) => k.input === p.name)?.chars ?? [];
    for (let bit = 0; bit < p.width; bit++) {
      const label = labels.get(at(p.name, bit));
      const char = chars[bit] ?? 0;
      const b: Binding = char !== 0 ? { port: p.name, bit, key: null, char, pad: null }
        : { port: p.name, bit, char: null, ...(given.get(at(p.name, bit)) ?? { key: keys.shift() ?? null, pad: buttons.length > 0 ? { kind: 'button', index: buttons.shift()! } : null }) };
      if (label !== undefined) b.label = label;
      out.push(b);
    }
  }
  return out;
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
  if (b.key !== null) return b.key;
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

export class Controls {
  bindings: Binding[];
  private readonly ports: { name: string; width: number }[];
  private readonly keys = new Set<string>();
  private readonly chars = new Map<string, number>(); // the character that each held key (by code) typed
  private readonly touched = new Set<string>(); // "port/bit" of each control held on the screen
  private readonly taps: number[] = []; // characters typed on a keyboard that sends no key-up, waiting their turn
  private tapping: number | null = null; // the character of `taps` held now
  private readonly values = new Map<string, bigint>();
  private readonly onInput: (port: string, value: bigint) => void;
  private capture: { binding: Binding; kind: 'key' | 'pad'; done: () => void } | null = null;
  private padIdle = true; // no gamepad control was held at the last poll

  constructor(ports: { name: string; width: number }[], bindings: Binding[], onInput: (port: string, value: bigint) => void) {
    this.ports = ports;
    this.bindings = bindings;
    this.onInput = onInput;
    for (const p of ports) this.values.set(p.name, 0n);
  }

  // Binds the next key (or gamepad control) the person presses to `binding`; Escape cancels.
  bindNext(binding: Binding, kind: 'key' | 'pad', done: () => void): void {
    this.capture = { binding, kind, done };
  }

  // `code` is the key's place on the keyboard and `key` what it types (KeyboardEvent.code and .key). Returns true
  // when the key is bound, so that the page does not also act on it.
  keyDown(code: string, key = ''): boolean {
    if (this.capture) {
      const c = this.capture;
      this.capture = null;
      if (code !== 'Escape' && c.kind === 'key') {
        c.binding.key = code;
        c.binding.char = null;
      }
      c.done();
      return true;
    }
    const char = this.boundChar(key);
    const byCode = this.bindings.some((b) => b.key === code);
    if (!byCode && char === null) return false;
    if (byCode) this.keys.add(code);
    if (char !== null) this.chars.set(code, char);
    this.update();
    return true;
  }

  keyUp(code: string): boolean {
    const had = this.keys.delete(code);
    if (!this.chars.delete(code) && !had) return false;
    this.update();
    return true;
  }

  // Releases every key, for when the page loses focus and would miss the key-up.
  releaseAll(): void {
    this.keys.clear();
    this.chars.clear();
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
  // that say only what was typed. Returns false when no bit is bound to the character.
  tap(key: string): boolean {
    const c = this.boundChar(key);
    if (c === null) return false;
    this.taps.push(c);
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

  // The bound character that `key` types: the character itself, or else, for a letter, the same letter in the
  // other case, so that the case a person types in does not matter to a description that has one of them.
  private boundChar(key: string): number | null {
    const c = typedChar(key);
    if (c === null) return null;
    const bound = (x: number) => this.bindings.some((b) => b.char === x);
    if (bound(c)) return c;
    const s = String.fromCodePoint(c);
    for (const other of [s.toLowerCase(), s.toUpperCase()]) {
      if (other !== s && [...other].length === 1 && bound(other.codePointAt(0)!)) return other.codePointAt(0)!;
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

  value(port: string): bigint {
    return this.values.get(port) ?? 0n;
  }

  private update(pads: (Gamepad | null)[] = navigator.getGamepads ? navigator.getGamepads() : []): void {
    const typed = new Set(this.chars.values());
    if (this.tapping !== null) typed.add(this.tapping);
    for (const p of this.ports) {
      let v = 0n;
      for (const b of this.bindings) {
        if (b.port !== p.name || b.bit >= p.width) continue;
        const held = (b.key !== null && this.keys.has(b.key)) || (b.char != null && typed.has(b.char)) || (b.pad !== null && padHeld(pads, b.pad)) || this.touched.has(`${p.name}/${b.bit}`);
        if (held) v |= 1n << BigInt(b.bit);
      }
      if (v !== this.values.get(p.name)) {
        this.values.set(p.name, v);
        this.onInput(p.name, v);
      }
    }
  }
}
