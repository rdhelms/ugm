// Reads the text of MAME's drivers of handheld and tabletop games (src/mame/handheld, those that are BSD-3-Clause) for the makers of
// game sets: what a game's functions do to the chip's pins, the displays and the sounder (`Functions` runs them), what its front looks
// like, from its layout (src/mame/layout, CC0-1.0), and its buttons and switches.

import type { Box } from '../checks/light-games-board.ts';
import { controlOf, CONTROL } from '../web/sets.ts';
import { string, value } from './c-text.ts';

// ---- The C of the games' functions ----

type Value = number;
export type State = { vars: Map<string, Value>; levels: number[] | null; lamps: Set<number>; speaker: number; beeps?: boolean; low?: boolean; inputs: (port: number) => number };
export class Refused extends Error {}
export const tokensOf = (text: string): string[] => text.match(/0x[0-9a-f]+|\d+\.?\d*|[A-Za-z_]\w*|->|<<=|>>=|[-+*/%&|^]=|<<|>>|&&|\|\||[=!<>]=|\S/gi) ?? [];
const bits = (v: number): number => { let n = 0; for (let x = v >>> 0; x; x &= x - 1) n++; return n; };

// The functions of MAME's that the games' own call.
const MAMES: Record<string, (given: Value[], s: State) => Value> = {
  // Where a contact pulls an input down (`low`), the mux chooses a row by a 0, and the second argument is what the inputs are without a row.
  read_inputs: ([count, without = 0xffff], s) => {
    const mux = s.vars.get('m_inp_mux')!;
    let out = s.low ? without : 0;
    for (let i = 0; i < count; i++) if (((mux >> i) & 1) === (s.low ? 0 : 1)) out = s.low ? out & s.inputs(i) : out | s.inputs(i);
    return out;
  },
  read_rotated_inputs: ([columns, rows = 15], s) => {
    const flip = s.low ? ~0 : 0;
    let out = 0;
    for (let i = 0; i < 8; i++) if ((rows >> i) & 1 && (s.inputs(i) ^ flip) & (s.vars.get('m_inp_mux')! ^ flip) & ((1 << columns) - 1)) out |= 1 << i;
    return (out ^ flip) & rows;
  },
  BIT: ([v, at, count = 1]) => (v >>> at) & (2 ** count - 1),
  population_count_32: ([v]) => bits(v),
  set_interrupt: ([line, level], s) => { s.vars.set(`INT${line}`, Number(level !== 0)); return 0; },
  bitswap: ([v, ...places]) => places.reduce((out, b) => out << 1 | (v >>> b) & 1, 0),
};

export class Functions {
  bodies: Map<string, { parameters: string[]; body: string[] }>;
  private read = new Map<string, Statement>();
  volume: boolean; // the maker of the sets knows what m_speaker_volume does
  beeper = false; // the game has one
  constructor(bodies: Map<string, { parameters: string[]; body: string[] }>, volume = false) { this.bodies = bodies; this.volume = volume; }
  has(name: string): boolean { return name in MAMES || this.bodies.has(name); }
  call(name: string, given: Value[], s: State): Value {
    if (name in MAMES) return MAMES[name](given, s);
    let what = this.read.get(name);
    if (!what) {
      const f = this.bodies.get(name)!;
      this.read.set(name, what = new Reader(this, f.body, f.parameters).all());
    }
    return what({ s, local: given }) ?? 0;
  }
}

// A function's statements and expressions, read once into functions that do what they say. A name, a function or a device
// that this reader does not know refuses the game, also in a part that never runs.
type Frame = { s: State; local: Value[] };
type Expression = (f: Frame) => Value;
type Statement = (f: Frame) => Value | undefined; // the value that the function returns there, or undefined: it goes on
const PINS_AND_CHOICES = ['m_o', 'm_r', 'm_d', 'm_inp_mux', 'm_grid', 'm_plate', 'm_str', 'm_seg', 'm_l', 'm_g', 'm_so', 'm_sk', 'm_a', 'm_b', 'm_c', 'm_ssc', 'm_sdo'];
const PORTS = /^PORT([A-I])$/; // the uCOM-4's, whose numbers are the places in m_port
const LEVELS_OF_OPERATORS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
const OPERATORS: Record<string, (v: Value, w: Value) => Value> = {
  '||': (v, w) => Number(v !== 0 || w !== 0), '&&': (v, w) => Number(v !== 0 && w !== 0), '|': (v, w) => v | w, '^': (v, w) => v ^ w, '&': (v, w) => v & w,
  '==': (v, w) => Number(v === w), '!=': (v, w) => Number(v !== w), '<': (v, w) => Number(v < w), '>': (v, w) => Number(v > w), '<=': (v, w) => Number(v <= w), '>=': (v, w) => Number(v >= w),
  '<<': (v, w) => v << w, '>>': (v, w) => v >>> w, '+': (v, w) => v + w, '-': (v, w) => v - w, '*': (v, w) => v * w, '/': (v, w) => Math.trunc(v / w), '%': (v, w) => v % w,
};

class Reader {
  at = 0;
  functions: Functions;
  tokens: string[];
  names: string[]; // the function's parameters and variables; one's value is at the same place in Frame.local
  constructor(functions: Functions, tokens: string[], parameters: string[]) { this.functions = functions; this.tokens = tokens; this.names = [...parameters]; }
  private sees(t: string): boolean { return this.tokens[this.at] === t; }
  private take(t?: string): string {
    const got = this.tokens[this.at++];
    if (t !== undefined && got !== t) throw new Refused(`has ${got} for ${t}`);
    return got;
  }
  all(): Statement {
    const parts: Statement[] = [];
    while (this.at < this.tokens.length) parts.push(this.statement());
    return inOrder(parts);
  }
  private statement(): Statement {
    if (this.sees('{')) {
      const parts: Statement[] = [];
      this.take();
      while (!this.sees('}')) parts.push(this.statement());
      this.take();
      return inOrder(parts);
    }
    if (this.sees('if')) {
      this.take(); this.take('(');
      const c = this.expression();
      this.take(')');
      const yes = this.statement();
      let no: Statement = () => undefined;
      if (this.sees('else')) { this.take(); no = this.statement(); }
      return (f) => (c(f) !== 0 ? yes(f) : no(f));
    }
    if (this.sees('return')) { this.take(); const v = this.expression(); this.take(';'); return v; }
    if (this.sees('const')) this.take();
    if (/^(u8|u16|u32|int|bool)$/.test(this.tokens[this.at])) {
      this.take();
      const place = this.names.push(this.take()) - 1;
      this.take('=');
      const v = this.expression();
      this.take(';');
      return (f) => { f.local[place] = v(f); return undefined; };
    }
    const e = this.expression();
    this.take(';');
    return (f) => { e(f); return undefined; };
  }
  private knows(name: string): boolean { return PINS_AND_CHOICES.includes(name) || (this.functions.volume && name === 'm_speaker_volume'); }
  private set(name: string, v: Expression): Expression {
    const place = this.names.lastIndexOf(name);
    if (place >= 0) return (f) => (f.local[place] = v(f));
    if (!this.knows(name)) throw new Refused(`writes ${name}`);
    return (f) => { const w = v(f); f.s.vars.set(name, name === 'm_o' ? w & 0xffff : w >>> 0); return w; };
  }
  // The place in `vars` of a port that a game keeps in m_port or m_r, whose number follows.
  private port(name: string): (f: Frame) => string {
    this.take('[');
    const n = this.expression();
    this.take(']');
    return (f) => `${name}[${n(f)}]`;
  }
  private expression(): Expression {
    const start = this.at;
    if (/^m_(port|r)$/.test(this.tokens[this.at]) && this.tokens[this.at + 1] === '[') {
      const place = this.port(this.take());
      if (this.sees('=')) { this.take(); const v = this.expression(); return (f) => { const w = v(f); f.s.vars.set(place(f), w); return w; }; }
      this.at = start;
    }
    if (/^[A-Za-z_]\w*$/.test(this.tokens[this.at]) && /^([|&^]?=)$/.test(this.tokens[this.at + 1])) {
      const n = this.take(), op = this.take(), v = this.expression();
      if (op === '=') return this.set(n, v);
      const was = this.get(n), what = OPERATORS[op[0]];
      return this.set(n, (f) => what(was(f), v(f)));
    }
    const c = this.binary(0);
    if (!this.sees('?')) return c;
    this.take();
    const a = this.expression();
    this.take(':');
    const b = this.expression();
    return (f) => (c(f) !== 0 ? a(f) : b(f));
  }
  private binary(level: number): Expression {
    if (level === LEVELS_OF_OPERATORS.length) return this.unary();
    let v = this.binary(level + 1);
    while (LEVELS_OF_OPERATORS[level].includes(this.tokens[this.at])) {
      const what = OPERATORS[this.take()], left = v, right = this.binary(level + 1);
      v = (f) => what(left(f), right(f));
    }
    return v;
  }
  private unary(): Expression {
    if (this.sees('~')) { this.take(); const v = this.unary(); return (f) => ~v(f); }
    if (this.sees('!')) { this.take(); const v = this.unary(); return (f) => Number(v(f) === 0); }
    if (this.sees('-')) { this.take(); const v = this.unary(); return (f) => -v(f); }
    if (this.sees('(')) {
      this.take();
      const cast = /^u(8|16|32)$/.exec(this.tokens[this.at]);
      if (cast && this.tokens[this.at + 1] === ')') {
        this.take(); this.take();
        const v = this.unary(), mask = cast[1] === '32' ? -1 : 2 ** Number(cast[1]) - 1;
        return (f) => v(f) & mask;
      }
      const v = this.expression();
      this.take(')');
      return v;
    }
    const t = this.take();
    if (/^\d/.test(t)) { const v = Number(t); return () => v; }
    if (!/^[A-Za-z_]/.test(t)) throw new Refused(`has ${t}`);
    if (t === 'm_beeper' && !this.sees('->')) return () => Number(this.functions.beeper);
    if (t === 'm_inputs') {
      this.take('['); const port = this.expression(); this.take(']'); this.take('->'); this.take('read'); this.take('('); this.take(')');
      return (f) => f.s.inputs(port(f));
    }
    if (/^m_(port|r)$/.test(t) && this.sees('[')) { const place = this.port(t); return (f) => f.s.vars.get(place(f)) ?? 0; }
    const port = PORTS.exec(t);
    if (port) { const v = port[1].charCodeAt(0) - 65; return () => v; }
    if (t === 'PIC16C5x_RTCC' || t === 'CLEAR_LINE') return () => 0;
    if (t === 'ASSERT_LINE') return () => 1;
    if (this.sees('->')) { this.take(); return this.device(t, this.take(), this.given()); }
    if (this.sees('<')) {
      this.take();
      const n = this.take();
      this.take('>');
      const g = this.given();
      if (t !== 'bitswap' || g.length !== Number(n) + 1) throw new Refused(`calls ${t}`);
      return this.called(t, g);
    }
    return this.sees('(') ? this.called(t, this.given()) : this.get(t);
  }
  private called(name: string, given: Expression[]): Expression {
    if (!this.functions.has(name)) throw new Refused(`calls ${name}`);
    return (f) => this.functions.call(name, given.map((g) => g(f)), f.s);
  }
  private get(name: string): Expression {
    const place = this.names.lastIndexOf(name);
    if (place >= 0) return (f) => f.local[place];
    if (!this.knows(name)) throw new Refused(`reads ${name}`);
    return (f) => f.s.vars.get(name) ?? 0;
  }
  private given(): Expression[] {
    const out: Expression[] = [];
    this.take('(');
    while (!this.sees(')')) { out.push(this.expression()); if (this.sees(',')) this.take(); }
    this.take(')');
    return out;
  }
  private device(name: string, what: string, g: Expression[]): Expression {
    const row = (s: State, y: number, data: number): void => { for (let x = 0; x < 20; x++) { if ((data >>> x) & 1) s.lamps.add(20 * y + x); else s.lamps.delete(20 * y + x); } };
    const rows = (from: Expression, count: Expression, chosen: Expression, data: Expression): Expression => (f) => {
      const [first, n, on, v] = [from(f), count(f), chosen(f), data(f)];
      for (let y = 0; y < n; y++) row(f.s, first + y, (on >>> y) & 1 ? v : 0);
      return 0;
    };
    if (name === 'm_display' && what === 'matrix') {
      const lamps = rows(() => 0, () => 20, g[0], g[1]);
      return (f) => { f.s.vars.set('grids', g[0](f) >>> 0); f.s.vars.set('plates', g[1](f) >>> 0); return lamps(f); };
    }
    if (name === 'm_display' && (what === 'write_my' || what === 'write_mx')) {
      const lamps = rows(() => 0, () => 20, (f) => f.s.vars.get('grids') ?? 0, (f) => f.s.vars.get('plates') ?? 0);
      return (f) => { f.s.vars.set(what === 'write_my' ? 'grids' : 'plates', g[0](f) >>> 0); return lamps(f); };
    }
    if (this.functions.volume && name === 'm_volume' && what === 'set_gain') return () => 0; // what m_speaker_volume says
    if (name === 'm_display' && what === 'matrix_partial') return rows(g[0], g[1], g[2], g[3]);
    if (name === 'm_display' && what === 'write_row') return (f) => { row(f.s, g[0](f), g[1](f)); return 0; };
    if (name === 'm_display' && what === 'read_row') return (f) => { const y = g[0](f); let v = 0; for (let x = 0; x < 20; x++) v |= Number(f.s.lamps.has(20 * y + x)) << x; return v; };
    // A pin of the chip that its other pins or contacts drive: the variables `line0` and `line1`.
    if (name === 'm_maincpu' && what === 'set_input_line') return (f) => { f.s.vars.set(`line${g[0](f)}`, g[1](f)); return 0; };
    if (name === 'm_beeper' && what === 'set_state') return (f) => { f.s.beeps = g[0](f) !== 0; return 0; };
    if (name === 'm_speaker' && what === 'level_w') {
      return (f) => {
        const v = g[0](f), level = f.s.levels === null ? Number(v !== 0) : f.s.levels[v];
        if (level === undefined) throw new Refused('has a level without a value');
        f.s.speaker = level;
        return 0;
      };
    }
    throw new Refused(`calls ${name}->${what}`);
  }
}
const inOrder = (parts: Statement[]): Statement => (parts.length === 1 ? parts[0] : (f) => {
  for (const p of parts) { const v = p(f); if (v !== undefined) return v; }
  return undefined;
});

export function random(seed: number): () => number {
  let s = seed;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s >>> 0; };
}

// ---- Layouts ----

type Node = { tag: string; at: Record<string, string>; inside: Node[] };
const entity = (v: string): string => v.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function xml(text: string): Node {
  const top: Node = { tag: '', at: {}, inside: [] };
  const open = [top];
  for (const m of text.replace(/<!--[^]*?-->/g, '').matchAll(/<(\/)?([a-z0-9]+)((?:\s+\w+="[^"]*")*)\s*(\/)?>/g)) {
    if (m[1]) { open.pop(); continue; }
    const node: Node = { tag: m[2], at: Object.fromEntries([...m[3].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], entity(a[2])])), inside: [] };
    open.at(-1)!.inside.push(node);
    if (!m[4]) open.push(node);
  }
  return top;
}

export type Colour = [number, number, number];
export type Shape = Box & { kind: 'rectangle' | 'ellipse' | 'rhombus' | 'text'; text: string; align: number; turned: number; colour: Colour; lamp: string | null; contact: [port: number, mask: number] | null; dark: Colour | null; film: boolean };
const boxOf = (n: Node | undefined): Box | null => {
  const b = n?.inside.find((x) => x.tag === 'bounds')?.at;
  if (!b) return null;
  const v = (k: string): number => Number(b[k]);
  if (b.left !== undefined) return { x: v('left'), y: v('top'), w: v('right') - v('left'), h: v('bottom') - v('top') };
  return { x: b.xc === undefined ? v('x') : v('xc') - v('width') / 2, y: b.yc === undefined ? v('y') : v('yc') - v('height') / 2, w: v('width'), h: v('height') };
};
const colourOf = (n: Node): Colour => { const c = n.inside.find((x) => x.tag === 'color')?.at; return c ? [c.red, c.green, c.blue].map((v) => Math.round(255 * Number(v ?? 1))) as Colour : [255, 255, 255]; };
const union = (boxes: Box[]): Box => {
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};
const holds = (b: Box, a: Box): boolean => b.x <= a.x + a.w / 2 && a.x + a.w / 2 <= b.x + b.w && b.y <= a.y + a.h / 2 && a.y + a.h / 2 <= b.y + b.h; // the middle of a
const within = (b: Box, from: Box, to: Box): Box => ({ x: to.x + (b.x - from.x) / from.w * to.w, y: to.y + (b.y - from.y) / from.h * to.h, w: b.w / from.w * to.w, h: b.h / from.h * to.h });

// The seven segments of a digit in a box of 1 x 1: a to g, and the point.
const SEGMENTS: Box[] = [[0.18, 0, 0.56, 0.1], [0.72, 0.07, 0.13, 0.4], [0.72, 0.53, 0.13, 0.4], [0.18, 0.9, 0.56, 0.1], [0.07, 0.53, 0.13, 0.4], [0.07, 0.07, 0.13, 0.4], [0.18, 0.45, 0.56, 0.1], [0.89, 0.9, 0.11, 0.1]].map(([x, y, w, h]) => ({ x, y, w, h }));
// The fourteen of such a digit, in MAME's order, each of one box or, on a slant, of several.
const SLANTED = (x: number, y: number, down: number): Box[] => Array.from({ length: 6 }, (_, k) => ({ x: x + 0.032 * (down > 0 ? k : 5 - k), y: y + 0.045 * k, w: 0.09, h: 0.05 }));
const FOURTEEN: Box[][] = [
  ...SEGMENTS.slice(0, 6).map((s) => [s]), [{ x: 0.18, y: 0.45, w: 0.24, h: 0.1 }], [{ x: 0.5, y: 0.45, w: 0.24, h: 0.1 }], [{ x: 0.4, y: 0.13, w: 0.12, h: 0.29 }], [{ x: 0.4, y: 0.58, w: 0.12, h: 0.29 }],
  SLANTED(0.2, 0.585, -1), SLANTED(0.2, 0.145, 1), SLANTED(0.46, 0.145, -1), SLANTED(0.46, 0.585, 1),
];

// screen: the width and height that the text may ask for of a picture, whose place is given too (null: the layout has none).
export function layoutOf(text: string, screen: [width: number, height: number] = [0, 0]): { size: Box; shapes: Shape[]; screen: Box | null } {
  const top = xml(text).inside.find((n) => n.tag === 'mamelayout')!;
  const elements = new Map(top.inside.filter((n) => n.tag === 'element').map((n) => [n.at.name, n]));
  const groups = new Map(top.inside.filter((n) => n.tag === 'group').map((n) => [n.at.name, n]));
  const shapes: Shape[] = [];
  let size: Box | null = null, picture: Box | null = null;
  const drawn = (n: Node, to: Box): void => {
    const e = elements.get(n.at.ref);
    if (!e) throw new Refused(`its layout has no ${n.at.ref}`);
    // Of pictures, only a square that stands on a corner.
    const square = (p: Node): Node | undefined => (p.tag === 'image' ? p.inside[0]?.inside[0]?.inside.find((x) => x.tag === 'rect' && /^rotate\(45(\.0)?\)$/.test(x.at.transform ?? '')) : undefined);
    const black = (p: Node): boolean => p.tag !== 'image' && colourOf(p).every((v) => v === 0);
    const parts = e.inside.filter((p) => ['rect', 'disk', 'text', 'led7seg', 'led14seg'].includes(p.tag) || square(p));
    const boxes = parts.map((p) => boxOf(p) ?? { x: 0, y: 0, w: 1, h: 1 });
    const whole = parts.length ? union(boxes) : to;
    const turned = Number(n.inside.find((x) => x.tag === 'orientation')?.at.rotate ?? 0) / 90;
    const port = /^IN\.(\d+)$/.exec(n.at.inputtag ?? '');
    const contact: Shape['contact'] = port && !n.at.inputraw ? [Number(port[1]), Number(n.at.inputmask)] : null;
    const lamp = /^\d+\.\d+$/.test(n.at.name ?? '') ? n.at.name : null;
    const digit = /^digit(\d+)$/.exec(n.at.name ?? '');
    if (/^multi/.test(n.at.name ?? '')) return; // the same digit where it is brighter
    const states = parts.map((p) => (p.at.state === undefined ? null : Number(p.at.state)));
    const lit = Math.max(0, ...states.map((v) => v ?? 0));
    parts.forEach((p, i) => {
      if (p.inside.some((x) => x.tag === 'color' && Number(x.at.alpha ?? 1) === 0)) return; // it only gives the others their place
      // Of what is added to the picture below it, black shows nothing, and a part whose middle black covers cannot be drawn.
      if (n.at.blend === 'add' && lamp === null && !digit && parts.some((q, k) => k >= i && black(q) && holds(boxes[k], boxes[i]))) return;
      if (n.at.blend === 'multiply' && i < parts.length - 1) return; // of a film of parts that lie on each other, the last
      const box = within(boxes[i], whole, to);
      const shape = { ...box, kind: p.tag === 'rect' ? 'rectangle' as const : p.tag === 'disk' ? 'ellipse' as const : p.tag === 'image' ? 'rhombus' as const : 'text' as const, text: p.at.string ?? '', align: Number(p.at.align ?? 0), turned, colour: p.tag === 'image' ? [1, 3, 5].map((k) => parseInt(square(p)!.at.fill.slice(k, k + 2), 16)) as Colour : colourOf(p), contact, film: n.at.blend === 'multiply' };
      if (p.tag === 'led7seg' || p.tag === 'led14seg') {
        (p.tag === 'led7seg' ? SEGMENTS.map((s) => [s]) : FOURTEEN).forEach((boxes, k) => boxes.forEach((s) => shapes.push({ ...within(s, { x: 0, y: 0, w: 1, h: 1 }, box), kind: k === 7 && p.tag === 'led7seg' ? 'ellipse' : 'rectangle', text: '', align: 0, turned: 0, colour: digit ? shape.colour : shape.colour.map((v) => v >> 3) as Colour, dark: shape.colour.map((v) => v >> 3) as Colour, lamp: digit ? `${digit[1]}.${k}` : null, contact: null, film: false })));
      } else if (lamp !== null && states[i] !== null) {
        if (states[i] !== lit) return;
        const dark = parts.findIndex((q, k) => states[k] === 0 && q.tag === p.tag);
        shapes.push({ ...shape, lamp, dark: dark < 0 ? null : colourOf(parts[dark]) });
      } else if (states[i] === null || states[i] === Number(e.at.defstate ?? 0)) {
        if (shape.kind !== 'text' || shape.text.trim() !== '') shapes.push({ ...shape, lamp: null, dark: null });
      }
    });
  };
  const walk = (nodes: Node[], place: (b: Box) => Box, names: Map<string, number>): void => {
    for (const raw of nodes) {
      const n = names.size === 0 || raw.tag === 'param' ? raw : filled(raw, names);
      if (n.tag === 'param') {
        const [name, start] = [n.at.name, n.at.start ?? n.at.value];
        if (!names.has(name)) names.set(name, Number(filled(n, names).at.start ?? filled(n, names).at.value ?? start));
      } else if (n.tag === 'repeat') {
        const inner = new Map(names);
        const steps = raw.inside.filter((x) => x.tag === 'param').map((x) => filled(x, names));
        for (const s of steps) inner.set(s.at.name, Number(s.at.start ?? s.at.value));
        for (let i = 0; i < Number(n.at.count); i++) {
          walk(raw.inside.filter((x) => x.tag !== 'param'), place, new Map(inner));
          for (const s of steps) {
            let v = inner.get(s.at.name)! + Number(s.at.increment ?? 0);
            if (s.at.lshift) v <<= Number(s.at.lshift);
            inner.set(s.at.name, v);
          }
        }
      } else if (n.tag === 'collection') walk(raw.inside, place, names);
      else if (n.tag === 'group') {
        const g = groups.get(n.at.ref)!;
        const from = boxOf(g) ?? extent(g.inside, names);
        const to = boxOf(n) ?? from;
        walk(g.inside.filter((x) => x.tag !== 'bounds'), (b) => place(within(b, from, to)), new Map(names));
      } else if (n.tag === 'screen') picture = place(boxOf(n)!);
      else if (n.tag === 'element') drawn(n, place(boxOf(n) ?? size ?? fail('its layout has an element without a place')));
    }
  };
  const filled = (n: Node, names: Map<string, number>): Node => ({ tag: n.tag, inside: n.inside.map((x) => (x.tag === 'bounds' || x.tag === 'orientation' ? filled(x, names) : x)),
    at: Object.fromEntries(Object.entries(n.at).map(([k, v]) => [k, v.replace(/~(\w+)~/g, (_, p: string) => String(names.get(p) ?? fail(`its layout has no ${p}`)))])) });
  const fail = (why: string): never => { throw new Refused(why); };
  // The box of a group or view that states none.
  const extent = (nodes: Node[], names: Map<string, number>): Box => {
    const had = shapes.length;
    walk(nodes, (b) => b, new Map(names));
    return union([...shapes.splice(had), ...(picture ? [picture] : [])]);
  };
  const names = new Map([['scr0width', screen[0]], ['scr0height', screen[1]]]);
  walk(top.inside.filter((n) => n.tag === 'param'), (b) => b, names);
  const view = top.inside.find((n) => n.tag === 'view')!;
  size = boxOf(view) ?? extent(view.inside, names);
  walk(view.inside.filter((n) => n.tag !== 'bounds'), (b) => b, names);
  return { size, shapes, screen: picture };
}

// ---- Contacts ----

// A key is what a person presses: a button, or one setting of a switch, of whose settings (`group`, from 1; 0: a button) the last pressed holds.
// `clock`: the chip's while the setting holds, in Hz.
export type Key = { name: string; control: number; group: number; first: boolean; at: [port: number, mask: number][]; opens: [port: number, mask: number][]; resets: boolean; clock?: number };
const FAKE = 99; // the port of MAME's that no chip reads, but on whose keys others depend
export const TOGGLE = 15; // the group of the keys that hold until they are pressed again

// `driver`: the driver's text, which says what a button's change does besides. `low`: a contact that is closed makes its bit 0, not 1.
// `bits`: those of each port that are something.
export function keysOf(body: string, driver: string, low: boolean): { keys: Key[]; closed: Key['at']; bits: Map<number, number> } {
  const keys: Key[] = [];
  const closed: [port: number, mask: number][] = []; // the contacts that are always closed
  const bits = new Map<number, number>();
  let port: number | null = null, group = 0, power = false;
  // What a switch's setting makes of the chip's clock, when that is what its change does.
  const clockOf = (rest: string): ((v: number) => number) | null => {
    const name = /PORT_CHANGED_MEMBER\(DEVICE_SELF, *(\w+), *(\w+)/.exec(rest);
    const what = name && new RegExp(`^INPUT_CHANGED_MEMBER\\(${name[1]}::${name[2]}\\)\\s*\\{\\s*static const u32 (\\w+)\\[\\d+\\] = \\{([^}]*)\\};\\s*m_maincpu->set_unscaled_clock\\(\\1\\[([^\\]]*)\\]\\);\\s*\\}`, 'm').exec(driver);
    if (!what) return null;
    const place = new Functions(new Map([['place', { parameters: ['newval'], body: tokensOf(`return ${what[3]};`) }]]));
    return (v) => value(what[2].split(',')[place.call('place', [v], { vars: new Map(), levels: null, lamps: new Set(), speaker: 0, inputs: () => 0 })].trim());
  };
  // Whether what a contact's change does besides is only that the lamps or the chip's interrupt pins follow it.
  const changes = (rest: string): boolean => new RegExp(`DECLARE_INPUT_CHANGED_MEMBER\\(${/PORT_CHANGED_MEMBER\(DEVICE_SELF, *\w+, *(\w+)/.exec(rest)?.[1]}\\) \\{ update_(display|int)\\(\\); \\}`).test(driver);
  let setting: { mask: number; value: number; name: string; clock: ((v: number) => number) | null } | null = null;
  const settings: { key: Key; port: number; mask: number; value: number }[] = [];
  const conditions: [port: number, mask: number, of: number, mask: number, equals: boolean, value: number][] = [];
  for (const m of body.replace(/\/\/[^\n]*/g, '').matchAll(/PORT_(START|BIT|CONFNAME|CONFSETTING|MODIFY)\s*\(((?:[^()"]|"[^"]*"|\([^()]*\))*)\)([^\n]*)/g)) {
    const given = (m[2].match(/(?:[^,()"]|"[^"]*"|\([^()]*\))+/g) ?? []).map((x) => x.trim());
    const named = (t: string): string => (/^DEF_STR\(\s*(\w+)\s*\)$/.exec(t)?.[1] ?? string(t)).replace(/_/g, ' ');
    if (m[1] === 'START' || m[1] === 'MODIFY') { const p = /IN\.(\d+)/.exec(m[2]); port = p ? Number(p[1]) : m[2] === '"FAKE"' ? FAKE : null; power = m[2] === '"POWER"'; continue; }
    // The switch of the batteries, of those that are a button too.
    if (power && m[1] === 'BIT' && given[2] === 'IPT_START' && /power_button, 0\)/.test(m[3])) keys.push({ name: 'Start', control: controlOf('IPT_START', 1)!, group: 0, first: false, at: [], opens: [], resets: true });
    if (port === null) {
      if (m[1] === 'BIT' && /reset_button/.test(m[3])) keys.push({ name: 'Reset', control: CONTROL.none, group: 0, first: false, at: [], opens: [], resets: true });
      continue;
    }
    const clock = m[1] === 'CONFNAME' ? clockOf(m[3]) : null;
    if (m[1] === 'CONFNAME' && /PORT_CHANGED/.test(m[3]) && !changes(m[3]) && !clock) throw new Refused('has a switch that changes something else');
    if (m[1] === 'CONFNAME') { group++; setting = { mask: value(given[0]), value: value(given[1]), name: named(given[2]), clock }; bits.set(port, (bits.get(port) ?? 0) | setting.mask); continue; }
    if (m[1] === 'CONFSETTING') {
      if (/PORT_C(ONDITION|HANGED)/.test(m[3])) throw new Refused('has a switch with a condition');
      const v = value(given[0]), closes = low ? setting!.mask & ~v : v;
      keys.push({ name: `${setting!.name}: ${named(given[1])}`, control: CONTROL.none, group, first: v === setting!.value, at: closes === 0 ? [] : [[port, closes]], opens: [], resets: false, ...(setting!.clock ? { clock: setting!.clock(v) } : {}) });
      settings.push({ key: keys.at(-1)!, port, mask: setting!.mask, value: v });
      continue;
    }
    const [mask, , type] = [value(given[0]), given[1], given[2]];
    const rest = m[3];
    // A port that is modified has the later one of two contacts at the same place.
    for (let i = keys.length - 1; i >= 0; i--) if (keys[i].at.some(([p, b]) => p === port && b & mask)) keys.splice(i, 1);
    for (let i = closed.length - 1; i >= 0; i--) if (closed[i][0] === port && closed[i][1] & mask) closed.splice(i, 1);
    if (/power_button/.test(rest)) continue;
    bits.set(port, (bits.get(port) ?? 0) | mask);
    const opposite = given[1] === (low ? 'IP_ACTIVE_HIGH' : 'IP_ACTIVE_LOW');
    if (type === 'IPT_UNUSED' || type === 'IPT_UNKNOWN') { if (opposite) closed.push([port, mask]); continue; }
    if (type === 'IPT_CUSTOM') {
      const c = /PORT_CONDITION\("(?:IN\.(\d+)|FAKE)", *(\w+), *(EQUALS|NOTEQUALS), *(\w+)\)/.exec(rest);
      if (rest.trim() === '') { if (opposite) closed.push([port, mask]); continue; }
      if (!c) throw new Refused('has a contact of its own kind');
      conditions.push([port, mask, c[1] === undefined ? FAKE : Number(c[1]), Number(c[2]), c[3] === 'EQUALS', Number(c[4])]);
      continue;
    }
    if (/PORT_CONDITION/.test(rest) || !/^IP_ACTIVE_(LOW|HIGH)$/.test(given[1]) || low && opposite && !/reset_button/.test(rest)) throw new Refused('has a contact with a condition');
    if (/PORT_CHANGED/.test(rest) && !/reset_button/.test(rest) && !changes(rest)) throw new Refused('has a switch that changes something else');
    const player = Number(/PORT_PLAYER\((\d)\)/.exec(rest)?.[1] ?? (/PORT_COCKTAIL/.test(rest) ? 2 : 1));
    const control = controlOf(type, player);
    const plain = type.replace(/^IPT_(JOYSTICK_?)?/, '').replace(/(\d)/, ' $1').replace(/_/g, ' ').toLowerCase();
    const name = /PORT_NAME\((?:u8)?"([^"]*)"\)/.exec(rest)?.[1].replace(/\\u([0-9a-f]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) ?? `${/PORT_COCKTAIL|PORT_PLAYER\(2\)/.test(rest) || new RegExp(`${type}[^\\n]*(PORT_COCKTAIL|PORT_PLAYER\\(2\\))`).test(body) ? `P${player} ` : ''}${plain[0].toUpperCase()}${plain.slice(1)}`;
    const toggle = /PORT_TOGGLE/.test(rest);
    keys.push({ name, control: control ?? CONTROL.none, group: toggle ? TOGGLE : 0, first: false, at: /reset_button/.test(rest) || opposite ? [] : [[port, mask]], opens: opposite && !/reset_button/.test(rest) ? [[port, mask]] : [], resets: /reset_button/.test(rest) });
  }
  // The contacts that are closed while another one is or is not, or while a switch has one of its settings.
  for (const [at, mask, of, bit, equals, v] of conditions) {
    const those = keys.filter((k) => (k.group === 0 || k.group === TOGGLE) && k.at.some(([p, b]) => p === of && (b & ~bit) === 0));
    const set = settings.find((x) => x.port === of && x.mask === bit && x.value === v);
    if (set ? !equals : those.length === 0 || those.length > 1 && (equals || v !== 0)) throw new Refused('has a condition on no key, or on several');
    if (set) set.key.at.push([at, mask]);
    else for (const k of those) (equals === (v === 0) ? k.opens : k.at).push([at, mask]);
  }
  // The cabinet's wiring has 32 places.
  return { keys: [...keys.filter((k) => k.control !== CONTROL.none), ...keys.filter((k) => k.control === CONTROL.none)], closed, bits };
}

// What the key of each of MAME's types is on the pads of the machines whose games have no picture of their buttons.
export const KEYS: Record<string, number> = {
  JOYSTICK_UP: 0, JOYSTICK_DOWN: 1, JOYSTICK_LEFT: 2, JOYSTICK_RIGHT: 3, JOYSTICKLEFT_UP: 0, JOYSTICKLEFT_DOWN: 1, JOYSTICKLEFT_LEFT: 2, JOYSTICKLEFT_RIGHT: 3,
  JOYSTICKRIGHT_UP: 4, JOYSTICKRIGHT_DOWN: 5, JOYSTICKRIGHT_LEFT: 6, JOYSTICKRIGHT_RIGHT: 7, BUTTON1: 4, BUTTON2: 5, BUTTON3: 6, BUTTON4: 7,
  START: 8, START1: 8, START2: 9, SELECT: 10, SERVICE2: 11, VOLUME_DOWN: 12, POWER_OFF: 13, SERVICE1: 14,
};

// The inputs of a game in a driver's text, the text of each of its ports by the port's name.
export function portsOf(driver: string, name: string): Map<string, string> {
  const body = new RegExp(`INPUT_PORTS_START\\( ${name} \\)([^]*?)INPUT_PORTS_END`).exec(driver)![1];
  const out = new Map<string, string>();
  for (const m of body.matchAll(/PORT_INCLUDE\( *(\w+) *\)|PORT_(START|MODIFY)\("([^"]+)"\)([^]*?)(?=PORT_START|PORT_MODIFY|$)/g)) {
    if (m[1]) for (const [k, v] of portsOf(driver, m[1])) out.set(k, v);
    else out.set(m[3], m[2] === 'MODIFY' ? `${out.get(m[3])}\n${m[4]}` : m[4]);
  }
  return out;
}
