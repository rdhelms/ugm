// Keyboard and gamepad input, mapped to the bits of the root component's `in` ports.
//
// Each bit of each input port can be bound to one key and one gamepad control; the bit is 1 while either is held.
// The default bindings give the bits, in port order and then bit order, the keys of DEFAULT_KEYS and the
// controls of DEFAULT_PAD in turn. A description does not say what its bits mean, so the person rebinds them.

export type PadControl = { kind: 'button'; index: number } | { kind: 'axis'; index: number; sign: 1 | -1 };
export type Binding = { port: string; bit: number; key: string | null; pad: PadControl | null };

const DEFAULT_KEYS = [
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyZ', 'KeyX', 'KeyA', 'KeyS', 'KeyQ', 'KeyW', 'KeyE', 'KeyD',
  'Enter', 'ShiftRight', 'Space', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8',
  'Digit9', 'Digit0',
];
// Buttons of the browser's standard gamepad layout: the four directions, then the face, shoulder, and menu buttons.
const DEFAULT_PAD = [14, 15, 12, 13, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AXIS_THRESHOLD = 0.5;

export function defaultBindings(ports: { name: string; width: number }[]): Binding[] {
  const out: Binding[] = [];
  for (const p of ports) {
    for (let bit = 0; bit < p.width; bit++) {
      const n = out.length;
      out.push({
        port: p.name,
        bit,
        key: DEFAULT_KEYS[n] ?? null,
        pad: n < DEFAULT_PAD.length ? { kind: 'button', index: DEFAULT_PAD[n] } : null,
      });
    }
  }
  return out;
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

  // Returns true when the key is bound, so that the page does not also act on it.
  keyDown(code: string): boolean {
    if (this.capture) {
      const c = this.capture;
      this.capture = null;
      if (code !== 'Escape' && c.kind === 'key') c.binding.key = code;
      c.done();
      return true;
    }
    if (!this.bindings.some((b) => b.key === code)) return false;
    this.keys.add(code);
    this.update();
    return true;
  }

  keyUp(code: string): boolean {
    if (!this.keys.delete(code)) return false;
    this.update();
    return true;
  }

  // Releases every key, for when the page loses focus and would miss the key-up.
  releaseAll(): void {
    this.keys.clear();
    this.update();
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
    for (const p of this.ports) {
      let v = 0n;
      for (const b of this.bindings) {
        if (b.port !== p.name || b.bit >= p.width) continue;
        if ((b.key !== null && this.keys.has(b.key)) || (b.pad !== null && padHeld(pads, b.pad))) v |= 1n << BigInt(b.bit);
      }
      if (v !== this.values.get(p.name)) {
        this.values.set(p.name, v);
        this.onInput(p.name, v);
      }
    }
  }
}
