// Flash movies made here, a tag at a time (the SWF file format, version 8): outlines, clips, sounds, text fields and the
// actions of ActionScript, which are written as expressions of these functions. The game Bubbles (checks/flash-bubbles.ts)
// and test/flash.test.ts are made of them.

export type Bytes = number[];
const u16 = (v: number): Bytes => [v & 255, (v >> 8) & 255];
const u32 = (v: number): Bytes => [...u16(v), ...u16(v >>> 16)];
const text = (s: string): Bytes => [...new TextEncoder().encode(s), 0];
export const tag = (code: number, ...data: Bytes[]): Bytes => {
  const all = data.flat();
  return all.length < 63 ? [...u16((code << 6) | all.length), ...all] : [...u16((code << 6) | 63), ...u32(all.length), ...all];
};

// Numbers of any count of bits, the first bit highest.
class Bits {
  bytes: Bytes = [];
  private free = 0;
  put(v: number, n: number): this {
    for (let i = n - 1; i >= 0; i--) {
      if (this.free === 0) { this.bytes.push(0); this.free = 8; }
      this.free--;
      if (Math.floor(v / 2 ** i) & 1) this.bytes[this.bytes.length - 1] |= 1 << this.free;
    }
    return this;
  }
  signed(v: number, n: number): this { return this.put(v < 0 ? v + 2 ** n : v, n); }
}
const width = (...v: number[]): number => 1 + Math.max(...v.map((x) => Math.ceil(Math.log2((x < 0 ? -x : x + 1) || 1))));
const twips = (v: number): number => Math.round(v * 20);
type Box = [left: number, top: number, right: number, bottom: number];
const rect = ([l, t, r, b]: Box): Bytes => {
  const v = [l, r, t, b].map(twips);
  const n = width(...v);
  const bits = new Bits().put(n, 5);
  for (const x of v) bits.signed(x, n);
  return bits.bytes;
};
export type Place = { x?: number; y?: number; scale?: number; stretch?: number };
const matrix = ({ x = 0, y = 0, scale = 1, stretch = scale }: Place): Bytes => {
  const [a, d] = [scale, stretch].map((v) => Math.round(v * 65536));
  const n = width(a, d);
  const m = width(twips(x), twips(y));
  return new Bits().put(1, 1).put(n, 5).signed(a, n).signed(d, n).put(0, 1).put(m, 5).signed(twips(x), m).signed(twips(y), m).bytes;
};

// ----- outlines -----------------------------------------------------------------------------------------------------

export type Colour = [red: number, green: number, blue: number, opacity: number];
// A colour, or colours at places from 0 to 1 that go from the middle of a circle to its edge, or from the top to the bottom.
export type Fill = Colour | { round: boolean; at: [place: number, colour: Colour][]; x: number; y: number; size: number };
// A line of points, each reached by a straight line, or by a curve that its first two numbers pull it towards.
export type Outline = { fill: Fill; from: [number, number]; to: ([number, number] | [number, number, number, number])[] };

export const circle = (fill: Fill, x: number, y: number, r: number, tall = r): Outline => {
  const at = (k: number, by = 1): [number, number] => [x + Math.cos((k * Math.PI) / 8) * r * by, y + Math.sin((k * Math.PI) / 8) * tall * by];
  return { fill, from: at(0), to: [2, 4, 6, 8, 10, 12, 14, 16].map((k) => [...at(k - 1, 1 / Math.cos(Math.PI / 8)), ...at(k)] as [number, number, number, number]) };
};
export const polygon = (fill: Fill, ...points: [number, number][]): Outline => ({ fill, from: points[0], to: [...points.slice(1), points[0]] });
export const box = (fill: Fill, l: number, t: number, r: number, b: number): Outline => polygon(fill, [l, t], [r, t], [r, b], [l, b]);

export function shape(id: number, outlines: Outline[]): Bytes {
  const points = outlines.flatMap((o) => [o.from, ...o.to.flatMap((p) => (p.length === 2 ? [p] : [[p[0], p[1]], [p[2], p[3]]]))]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const fills = outlines.map(({ fill: f }) => {
    if (Array.isArray(f)) return [0, ...f];
    const size = (f.size * 20) / 16384;
    const place = f.round ? matrix({ x: f.x, y: f.y, scale: size })
      : (() => { // turned by a quarter, so that it goes downwards
        const k = Math.round(size * 65536);
        const n = width(k, -k);
        const m = width(twips(f.x), twips(f.y));
        return new Bits().put(1, 1).put(1, 5).put(0, 2).put(1, 1).put(n, 5).signed(k, n).signed(-k, n).put(m, 5).signed(twips(f.x), m).signed(twips(f.y), m).bytes;
      })();
    return [f.round ? 0x12 : 0x10, ...place, f.at.length, ...f.at.flatMap(([p, c]) => [Math.round(p * 255), ...c])];
  });
  const n = width(outlines.length) - 1;
  const bits = new Bits().put(n, 4).put(0, 4);
  outlines.forEach((o, i) => {
    let [x, y] = o.from.map(twips);
    const m = width(x, y);
    bits.put(0, 1).put(0b00101, 5).put(m, 5).signed(x, m).signed(y, m).put(i + 1, n);
    for (const p of o.to) {
      const steps: [number, number][] = [];
      for (let k = 0; k < p.length; k += 2) {
        const [tx, ty] = [twips(p[k]!), twips(p[k + 1]!)];
        steps.push([tx - x, ty - y]);
        [x, y] = [tx, ty];
      }
      const w = Math.max(2, width(...steps.flat()));
      if (steps.length === 1) bits.put(0b11, 2).put(w - 2, 4).put(1, 1).signed(steps[0][0], w).signed(steps[0][1], w);
      else bits.put(0b10, 2).put(w - 2, 4).signed(steps[0][0], w).signed(steps[0][1], w).signed(steps[1][0], w).signed(steps[1][1], w);
    }
  });
  bits.put(0, 6);
  return tag(32, u16(id), rect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]), [outlines.length], fills.flat(), [0], bits.bytes);
}

// ----- what a timeline does -----------------------------------------------------------------------------------------

// by: what its colours are multiplied with, such as [1, 1, 1, 0.5] for half its opacity.
export const place = (depth: number, id: number, at: Place = {}, { name = '', by }: { name?: string; by?: number[] } = {}): Bytes =>
  tag(26, [0x06 | (name ? 0x20 : 0) | (by ? 0x08 : 0)], u16(depth), u16(id), matrix(at), by ? colours(by) : [], name ? text(name) : []);
export const move = (depth: number, at: Place, by?: number[]): Bytes => tag(26, [0x05 | (by ? 0x08 : 0)], u16(depth), matrix(at), by ? colours(by) : []);
const colours = (by: number[]): Bytes => {
  const v = by.map((x) => Math.round(x * 256));
  const n = width(...v);
  const bits = new Bits().put(0b01, 2).put(n, 4);
  for (const x of v) bits.signed(x, n);
  return bits.bytes;
};
export const frame: Bytes = tag(1);
export const actions = (...code: Bytes[]): Bytes => tag(12, ...code, [0]);
const frames = (tags: Bytes[]): number => tags.filter((t) => t === frame).length;
export const clip = (id: number, ...tags: Bytes[]): Bytes => tag(39, u16(id), u16(frames(tags)), ...tags, tag(0));
// The names by which actions find characters.
export const names = (of: Record<string, number>): Bytes => tag(56, u16(Object.keys(of).length), ...Object.entries(of).map(([name, id]) => [...u16(id), ...text(name)]));
// The computer's own letters, by the name that Flash has for them, such as "_sans".
export const font = (id: number, name: string): Bytes => tag(48, u16(id), [0x04, 1, name.length + 1], text(name), u16(0), u16(2));
export type Field = { at: Box; font: number; size: number; colour: Colour; align?: 'left' | 'right' | 'center'; words: string };
export const field = (id: number, { at, font, size, colour, align = 'left', words }: Field): Bytes =>
  tag(37, u16(id), rect(at), [0x80 | 0x40 | 0x20 | 0x08 | 0x04 | 0x01, 0x20 | 0x10], u16(font), u16(twips(size)), colour,
    [['left', 'right', 'center'].indexOf(align)], u16(0), u16(0), u16(0), u16(0), text(''), text(words.replaceAll('\n', '\r')));
// A sound of 16-bit samples from -1 to 1 for both ears together, 22050 in a second.
export const sound = (id: number, samples: number[]): Bytes => tag(14, u16(id), [0x3a], u32(samples.length), samples.flatMap((v) => u16(Math.round(v * 32767))));
export function movie(width: number, height: number, rate: number, background: [number, number, number], ...tags: Bytes[]): Uint8Array {
  const body = [...rect([0, 0, width, height]), 0, rate, ...u16(frames(tags)), ...tag(9, background), ...tags.flat(), ...tag(0)];
  return Uint8Array.from([0x46, 0x57, 0x53, 8, ...u32(body.length + 8), ...body]);
}

// ----- actions ------------------------------------------------------------------------------------------------------

export type Value = number | string | boolean | null | Code;
export type Code = Bytes & { code?: true };
const push = (...data: Bytes): Bytes => [0x96, ...u16(data.length), ...data];
const double = (v: number): Bytes => {
  const b = new Uint8Array(new Float64Array([v]).buffer);
  return [...b.slice(4), ...b.slice(0, 4)];
};
// A value that is written, or that code gives.
const val = (v: Value): Bytes =>
  (typeof v === 'number' ? (Number.isInteger(v) && Math.abs(v) < 2 ** 31 ? push(7, ...u32(v)) : push(6, ...double(v)))
    : typeof v === 'string' ? push(0, ...text(v)) : typeof v === 'boolean' ? push(5, v ? 1 : 0) : v === null ? push(2) : v);
const list = (v: Value[]): Bytes => [...[...v].reverse().flatMap(val), ...val(v.length)];
// What a name stands for, as `ball.speed`.
export function the(name: string): Code {
  const [first, ...members] = name.split('.');
  return [...push(0, ...text(first)), 0x1c, ...members.flatMap((m) => [...push(0, ...text(m)), 0x4e])];
}
export const member = (of: Value, name: Value): Code => [...val(of), ...val(name), 0x4e];
export function set(name: string, v: Value): Code {
  const at = name.lastIndexOf('.');
  return at < 0 ? [...push(0, ...text(name)), ...val(v), 0x1d] : setMember(the(name.slice(0, at)), name.slice(at + 1), v);
}
export const setMember = (of: Value, name: Value, v: Value): Code => [...val(of), ...val(name), ...val(v), 0x4f];
export const local = (name: string, v: Value): Code => [...push(0, ...text(name)), ...val(v), 0x3c];
export function call(name: string, ...given: Value[]): Code {
  const at = name.lastIndexOf('.');
  return at < 0 ? [...list(given), ...push(0, ...text(name)), 0x3d] : [...list(given), ...the(name.slice(0, at)), ...push(0, ...text(name.slice(at + 1))), 0x52];
}
export const make = (name: string, ...given: Value[]): Code => [...list(given), ...push(0, ...text(name)), 0x40];
// Calls it for what it does, not for what it gives.
export const run = (name: string, ...given: Value[]): Code => [...call(name, ...given), 0x17];
const OPS: Record<string, number> = { '+': 0x47, '-': 0x0b, '*': 0x0c, '/': 0x0d, '%': 0x3f, '<': 0x48, '>': 0x67, '==': 0x49 };
export const op = (a: Value, how: string, b: Value): Code => [...val(a), ...val(b), OPS[how]];
// A whole number from 0 up to this, by chance.
export const chance = (below: number): Code => [...val(below), 0x30];
export const not = (v: Value): Code => [...val(v), 0x12];
export const when = (test: Value, then: Code[], otherwise: Code[] = []): Code => {
  const [a, b] = [then.flat(), otherwise.flat()];
  const leap = b.length > 0 ? [0x99, 2, 0, ...u16(b.length)] : [];
  return [...val(test), 0x12, 0x9d, 2, 0, ...u16(a.length + leap.length), ...a, ...leap, ...b];
};
export const loop = (test: Value, body: Code[]): Code => {
  const head = [...val(test), 0x12];
  const all = body.flat();
  return [...head, 0x9d, 2, 0, ...u16(all.length + 5), ...all, 0x99, 2, 0, ...u16(-(head.length + 5 + all.length + 5))];
};
export const fn = (takes: string[], ...body: Code[]): Code => {
  const all = body.flat();
  const head = [...text(''), ...u16(takes.length), ...takes.flatMap(text), ...u16(all.length)];
  return [0x9b, ...u16(head.length), ...head, ...all];
};
export const give = (v: Value): Code => [...val(v), 0x3e];
export const stop: Code = [0x07];
