// Keyboard and gamepad input, mapped to the bits of the root component's `in` ports.
//
// Each bit of each input port can be bound to one key, by the key's place on the keyboard (KeyboardEvent.code), or
// to the character that a key types (KeyboardEvent.key), and to one gamepad control; the bit is 1 while any of them
// is held. A description's `host keyboard` declarations (`HostInfo.keyboard`) give the character of each of their
// bits, and those bits are bound to their characters by default. The default bindings give the other bits, in port
// order and then bit order, the keys of DEFAULT_KEYS and the controls of DEFAULT_PAD in turn; when the description
// declares a keyboard, DEFAULT_KEYS without the keys that type characters (TYPING), so that typing sets only the
// bits of its characters. A description does not say what those other bits mean, so the person rebinds them.

export type PadControl = { kind: 'button'; index: number } | { kind: 'axis'; index: number; sign: 1 | -1 };
// char: a Unicode code point, 8 for backspace and 13 for return (ir.ts, Keyboard).
export type Binding = { port: string; bit: number; key: string | null; char?: number | null; pad: PadControl | null };
type Keyboard = { input: string; chars: number[] };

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

export function defaultBindings(ports: { name: string; width: number }[], keyboards: Keyboard[] = []): Binding[] {
  const out: Binding[] = [];
  const keys = keyboards.length === 0 ? DEFAULT_KEYS : DEFAULT_KEYS.filter((k) => !TYPING.test(k));
  let n = 0; // the bits bound so far that are not keys of a keyboard
  for (const p of ports) {
    const chars = keyboards.find((k) => k.input === p.name)?.chars ?? [];
    for (let bit = 0; bit < p.width; bit++) {
      const char = chars[bit] ?? 0;
      if (char !== 0) {
        out.push({ port: p.name, bit, key: null, char, pad: null });
        continue;
      }
      out.push({ port: p.name, bit, key: keys[n] ?? null, char: null, pad: n < DEFAULT_PAD.length ? { kind: 'button', index: DEFAULT_PAD[n] } : null });
      n++;
    }
  }
  return out;
}

// The character that a key event types (KeyboardEvent.key): a single character, or backspace or return; null for
// the keys that type none.
export function typedChar(key: string): number | null {
  if (key === 'Enter') return 13;
  if (key === 'Backspace') return 8;
  const c = key.codePointAt(0);
  return c !== undefined && String.fromCodePoint(c) === key ? c : null;
}

export function describeKey(b: Binding): string {
  if (b.key !== null) return b.key;
  if (b.char === 13) return 'types return';
  if (b.char === 8) return 'types backspace';
  if (b.char === 32) return 'types space';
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
    this.update();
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
    for (const p of this.ports) {
      let v = 0n;
      for (const b of this.bindings) {
        if (b.port !== p.name || b.bit >= p.width) continue;
        const held = (b.key !== null && this.keys.has(b.key)) || (b.char != null && typed.has(b.char)) || (b.pad !== null && padHeld(pads, b.pad));
        if (held) v |= 1n << BigInt(b.bit);
      }
      if (v !== this.values.get(p.name)) {
        this.values.set(p.name, v);
        this.onInput(p.name, v);
      }
    }
  }
}
