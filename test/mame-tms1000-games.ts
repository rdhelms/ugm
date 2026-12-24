// The electronic games of MAME's hh_tms1k.cpp (BSD-3-Clause) that are a chip of the TMS1000 family, lamps, contacts and a
// sounder, as data for machines/tms1000-games: what each lamp, contact and the sounder is wired to, read out of the text of the
// game's functions, and what its front looks like, from its layout (src/mame/layout, CC0-1.0).
//
// A game's functions are run here, by a reader of the C that they use, for many levels of the chip's pins R and O. From what
// they do follow the lines that each lamp needs, at most three, and each contact and the sounder; and the wiring found so
// does the same as the functions for as many levels again, or the game is refused.

import { ALWAYS, BOARD_SIZE, record, type Box } from '../checks/tms1000-games-board.ts';
import { controlOf, CONTROL, type GameSet, type Load, type Sets } from '../web/sets.ts';
import { string, value } from './c-text.ts';
import { nodeEnv } from './corpus.ts';
import { gated, MAME_REVISION } from './mame.ts';

const DRIVER = 'src/mame/handheld/hh_tms1k.cpp';
const MODELS: Record<string, number> = { TMS1000: 0, TMS1070: 0, TMS1200: 0, TMS1700: 0, TMS1100: 1, TMS1170: 1, TMS1300: 1, TMS1370: 1, TMS1400: 2, TMS1470: 2 };

// ---- The C of the games' functions ----

type Value = number;
type State = { vars: Map<string, Value>; levels: number[] | null; lamps: Set<number>; speaker: number; inputs: (port: number) => number };
class Refused extends Error {}
const tokensOf = (text: string): string[] => text.match(/0x[0-9a-f]+|\d+\.?\d*|[A-Za-z_]\w*|->|<<=|>>=|[-+*/%&|^]=|<<|>>|&&|\|\||[=!<>]=|\S/gi) ?? [];
const bits = (v: number): number => { let n = 0; for (let x = v >>> 0; x; x &= x - 1) n++; return n; };

// The functions of MAME's that the games' own call.
const MAMES: Record<string, (given: Value[], s: State) => Value> = {
  read_inputs: ([count], s) => {
    let out = 0;
    for (let i = 0; i < count; i++) if ((s.vars.get('m_inp_mux')! >> i) & 1) out |= s.inputs(i);
    return out;
  },
  read_rotated_inputs: ([columns, rows = 15], s) => {
    let out = 0;
    for (let i = 0; i < 8; i++) if ((rows >> i) & 1 && s.inputs(i) & s.vars.get('m_inp_mux')! & ((1 << columns) - 1)) out |= 1 << i;
    return out;
  },
  BIT: ([v, at, count = 1]) => (v >>> at) & (2 ** count - 1),
  population_count_32: ([v]) => bits(v),
  bitswap: ([v, ...places]) => places.reduce((out, b) => out << 1 | (v >>> b) & 1, 0),
};

class Functions {
  bodies: Map<string, { parameters: string[]; body: string[] }>;
  private read = new Map<string, Statement>();
  constructor(bodies: Map<string, { parameters: string[]; body: string[] }>) { this.bodies = bodies; }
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
const PINS_AND_CHOICES = ['m_o', 'm_r', 'm_inp_mux', 'm_grid', 'm_plate'];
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
  private set(name: string, v: Expression): Expression {
    const place = this.names.lastIndexOf(name);
    if (place >= 0) return (f) => (f.local[place] = v(f));
    if (!PINS_AND_CHOICES.includes(name)) throw new Refused(`writes ${name}`);
    return (f) => { const w = v(f); f.s.vars.set(name, name === 'm_o' ? w & 0xffff : w >>> 0); return w; };
  }
  private expression(): Expression {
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
    if (t === 'm_inputs') {
      this.take('['); const port = this.expression(); this.take(']'); this.take('->'); this.take('read'); this.take('('); this.take(')');
      return (f) => f.s.inputs(port(f));
    }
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
    if (!PINS_AND_CHOICES.includes(name)) throw new Refused(`reads ${name}`);
    return (f) => f.s.vars.get(name)!;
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
    if (name === 'm_display' && what === 'matrix') return rows(() => 0, () => 20, g[0], g[1]);
    if (name === 'm_display' && what === 'matrix_partial') return rows(g[0], g[1], g[2], g[3]);
    if (name === 'm_display' && what === 'write_row') return (f) => { row(f.s, g[0](f), g[1](f)); return 0; };
    if (name === 'm_display' && what === 'read_row') return (f) => { const y = g[0](f); let v = 0; for (let x = 0; x < 20; x++) v |= Number(f.s.lamps.has(20 * y + x)) << x; return v; };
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

// ---- What follows from the functions ----

type Lines = number[]; // the lines whose levels, together, are needed
const [PINS_R, PINS_O] = [16, 8];
const line = (r: number, o: number, code: number): number => ((code & 31) === ALWAYS ? 1 : ((code & 31) < 16 ? r >> (code & 31) : o >> ((code & 31) - 16)) & 1) ^ (code >> 7);
const all = (r: number, o: number, lines: Lines): number => (lines.every((c) => line(r, o, c) === 1) ? 1 : 0);

// The lines, inverted or not, that are 1 in all the cases where the thing is on; null when it never is.
function linesOf(cases: { r: number; o: number; on: boolean }[]): Lines | null {
  let lines: number[] = [];
  for (let p = 0; p < PINS_R + PINS_O; p++) lines.push(p, p | 128);
  const on = cases.filter((c) => c.on);
  if (on.length === 0) return null;
  for (const c of on) lines = lines.filter((l) => line(c.r, c.o, l) === 1);
  if (cases.some((c) => (all(c.r, c.o, lines) === 1) !== c.on)) throw new Refused('has something that is no product of lines');
  return lines;
}

function random(seed: number): () => number {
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

type Colour = [number, number, number];
type Shape = Box & { kind: 'rectangle' | 'ellipse' | 'text'; text: string; align: number; turned: number; colour: Colour; lamp: string | null; contact: [port: number, mask: number] | null; dark: Colour | null };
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
const within = (b: Box, from: Box, to: Box): Box => ({ x: to.x + (b.x - from.x) / from.w * to.w, y: to.y + (b.y - from.y) / from.h * to.h, w: b.w / from.w * to.w, h: b.h / from.h * to.h });

// The seven segments of a digit in a box of 1 x 1: a to g, and the point.
const SEGMENTS: Box[] = [[0.18, 0, 0.56, 0.1], [0.72, 0.07, 0.13, 0.4], [0.72, 0.53, 0.13, 0.4], [0.18, 0.9, 0.56, 0.1], [0.07, 0.53, 0.13, 0.4], [0.07, 0.07, 0.13, 0.4], [0.18, 0.45, 0.56, 0.1], [0.89, 0.9, 0.11, 0.1]].map(([x, y, w, h]) => ({ x, y, w, h }));

function layoutOf(text: string): { size: Box; shapes: Shape[] } {
  const top = xml(text).inside.find((n) => n.tag === 'mamelayout')!;
  const elements = new Map(top.inside.filter((n) => n.tag === 'element').map((n) => [n.at.name, n]));
  const groups = new Map(top.inside.filter((n) => n.tag === 'group').map((n) => [n.at.name, n]));
  const shapes: Shape[] = [];
  let size: Box | null = null;
  const drawn = (n: Node, to: Box): void => {
    const e = elements.get(n.at.ref);
    if (!e) throw new Refused(`its layout has no ${n.at.ref}`);
    const parts = e.inside.filter((p) => ['rect', 'disk', 'text', 'led7seg'].includes(p.tag));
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
      const box = within(boxes[i], whole, to);
      const shape = { ...box, kind: p.tag === 'rect' ? 'rectangle' as const : p.tag === 'disk' ? 'ellipse' as const : 'text' as const, text: p.at.string ?? '', align: Number(p.at.align ?? 0), turned, colour: colourOf(p), contact };
      if (p.tag === 'led7seg') {
        SEGMENTS.forEach((s, k) => shapes.push({ ...within(s, { x: 0, y: 0, w: 1, h: 1 }, box), kind: k === 7 ? 'ellipse' : 'rectangle', text: '', align: 0, turned: 0, colour: digit ? shape.colour : shape.colour.map((v) => v >> 3) as Colour, dark: shape.colour.map((v) => v >> 3) as Colour, lamp: digit ? `${digit[1]}.${k}` : null, contact: null }));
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
      } else if (n.tag === 'element') drawn(n, place(boxOf(n) ?? size ?? fail('its layout has an element without a place')));
    }
  };
  const filled = (n: Node, names: Map<string, number>): Node => ({ tag: n.tag, inside: n.inside.map((x) => (x.tag === 'bounds' || x.tag === 'orientation' ? filled(x, names) : x)),
    at: Object.fromEntries(Object.entries(n.at).map(([k, v]) => [k, v.replace(/~(\w+)~/g, (_, p: string) => String(names.get(p) ?? fail(`its layout has no ${p}`)))])) });
  const fail = (why: string): never => { throw new Refused(why); };
  // The box of a group or view that states none.
  const extent = (nodes: Node[], names: Map<string, number>): Box => {
    const had = shapes.length;
    walk(nodes, (b) => b, new Map(names));
    return union(shapes.splice(had));
  };
  const names = new Map<string, number>();
  walk(top.inside.filter((n) => n.tag === 'param'), (b) => b, names);
  const view = top.inside.find((n) => n.tag === 'view')!;
  size = boxOf(view) ?? extent(view.inside, names);
  walk(view.inside.filter((n) => n.tag !== 'bounds'), (b) => b, names);
  return { size, shapes };
}

// ---- Contacts ----

// A key is what a person presses: a button, or one setting of a switch, of whose settings (`group`, from 1; 0: a button) the last pressed holds.
type Key = { name: string; control: number; group: number; first: boolean; at: [port: number, mask: number][]; opens: [port: number, mask: number][]; resets: boolean };
const TOGGLE = 15; // the group of the keys that hold until they are pressed again

function keysOf(body: string): { keys: Key[]; closed: Key['at'] } {
  const keys: Key[] = [];
  const closed: [port: number, mask: number][] = []; // the contacts that are always closed
  let port: number | null = null, group = 0;
  let setting: { mask: number; value: number; name: string } | null = null;
  for (const m of body.replace(/\/\/[^\n]*/g, '').matchAll(/PORT_(START|BIT|CONFNAME|CONFSETTING|MODIFY)\s*\(((?:[^()"]|"[^"]*"|\([^()]*\))*)\)([^\n]*)/g)) {
    const given = (m[2].match(/(?:[^,()"]|"[^"]*"|\([^()]*\))+/g) ?? []).map((x) => x.trim());
    const named = (t: string): string => (/^DEF_STR\(\s*(\w+)\s*\)$/.exec(t)?.[1] ?? string(t)).replace(/_/g, ' ');
    if (m[1] === 'START' || m[1] === 'MODIFY') { const p = /IN\.(\d+)/.exec(m[2]); port = p ? Number(p[1]) : null; continue; }
    if (port === null) continue;
    if (m[1] === 'CONFNAME') { group++; setting = { mask: value(given[0]), value: value(given[1]), name: named(given[2]) }; continue; }
    if (m[1] === 'CONFSETTING') {
      if (/PORT_C(ONDITION|HANGED)/.test(m[3])) throw new Refused('has a switch with a condition');
      const v = value(given[0]);
      keys.push({ name: `${setting!.name}: ${named(given[1])}`, control: CONTROL.none, group, first: v === setting!.value, at: v === 0 ? [] : [[port, v]], opens: [], resets: false });
      continue;
    }
    const [mask, , type] = [value(given[0]), given[1], given[2]];
    const rest = m[3];
    // A port that is modified has the later one of two contacts at the same place.
    for (let i = keys.length - 1; i >= 0; i--) if (keys[i].at.some(([p, b]) => p === port && b & mask)) keys.splice(i, 1);
    if (type === 'IPT_UNUSED' || type === 'IPT_UNKNOWN' || /power_button/.test(rest)) continue;
    if (type === 'IPT_CUSTOM') {
      const c = /PORT_CONDITION\("IN\.(\d+)", *(\w+), *(EQUALS|NOTEQUALS), *(\w+)\)/.exec(rest);
      if (rest.trim() === '' && given[1] === 'IP_ACTIVE_LOW') { closed.push([port, mask]); continue; }
      if (!c) throw new Refused('has a contact of its own kind');
      const same = keys.find((k) => k.at.some(([p, b]) => p === Number(c[1]) && b === Number(c[2])));
      if (!same) throw new Refused('has a condition on no key');
      (((c[3] === 'EQUALS') === (Number(c[4]) === 0)) ? same.opens : same.at).push([port, mask]);
      continue;
    }
    if (/PORT_CONDITION/.test(rest) || (given[1] !== 'IP_ACTIVE_HIGH')) throw new Refused('has a contact with a condition');
    if (/PORT_CHANGED_MEMBER/.test(rest) && !/reset_button/.test(rest)) throw new Refused('has a switch that changes something else');
    const player = Number(/PORT_PLAYER\((\d)\)/.exec(rest)?.[1] ?? (/PORT_COCKTAIL/.test(rest) ? 2 : 1));
    const control = controlOf(type, player);
    const plain = type.replace(/^IPT_(JOYSTICK_?)?/, '').replace(/(\d)/, ' $1').replace(/_/g, ' ').toLowerCase();
    const name = /PORT_NAME\((?:u8)?"([^"]*)"\)/.exec(rest)?.[1].replace(/\\u([0-9a-f]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) ?? `${/PORT_COCKTAIL|PORT_PLAYER\(2\)/.test(rest) || new RegExp(`${type}[^\\n]*(PORT_COCKTAIL|PORT_PLAYER\\(2\\))`).test(body) ? `P${player} ` : ''}${plain[0].toUpperCase()}${plain.slice(1)}`;
    const toggle = /PORT_TOGGLE/.test(rest);
    keys.push({ name, control: control ?? CONTROL.none, group: toggle ? TOGGLE : 0, first: false, at: /reset_button/.test(rest) ? [] : [[port, mask]], opens: [], resets: /reset_button/.test(rest) });
  }
  // The cabinet's wiring has 32 places.
  return { keys: [...keys.filter((k) => k.control !== CONTROL.none), ...keys.filter((k) => k.control === CONTROL.none)], closed };
}

// ---- A game's records ----

function boardOf(functions: Functions, keys: Key[], closed: Key['at'], layout: ReturnType<typeof layoutOf>, levels: number[] | null): number[] {
  const out: number[] = [];
  const next = random(0x2545f491);
  const pins = Array.from({ length: 6000 }, () => { const v = next(), w = next(); return { r: v & 0xffff & (v >>> 16 & 1 ? w : 0xffff), o: (w >>> 16) & 0xff }; });
  const seen = pins.map(({ r, o }) => {
    const s: State = { vars: new Map([['m_r', 0], ['m_o', 0], ['m_inp_mux', 0], ['m_grid', 0], ['m_plate', 0]]), levels, lamps: new Set(), speaker: 0, inputs: () => 0 };
    for (let k = 0; k < 2; k++) {
      if (functions.bodies.has('write_o')) functions.call('write_o', [o, 0xff], s);
      if (functions.bodies.has('write_r')) functions.call('write_r', [r, 0xffff], s);
    }
    return s;
  });
  const learned = (on: (k: number) => boolean): Lines | null => linesOf(pins.map((p, k) => ({ ...p, on: on(k) })));

  // The lamps.
  const lamps = [...new Set(layout.shapes.flatMap((s) => (s.lamp === null ? [] : [s.lamp])))];
  const wires = new Map<string, Lines>();
  for (const lamp of lamps) {
    const [y, x] = lamp.split('.').map(Number);
    const lines = learned((k) => seen[k].lamps.has(20 * y + x));
    if (lines === null) continue;
    if (lines.length > 3) throw new Refused(`has a lamp of ${lines.length} lines`);
    wires.set(lamp, lines);
  }
  const numbers = [...wires.keys()];
  if (numbers.length > 128) throw new Refused(`has ${numbers.length} lamps`);

  // The sounder: the lines that make a level of their own, or one product of them.
  const alone = Array.from({ length: PINS_R + PINS_O }, (_, p) => p);
  const heard = seen.map((s) => s.speaker);
  const sounder: [Lines, number][] = [];
  if (heard.some((v) => v !== 0)) {
    const quiet = (r: number, o: number): number => { const s: State = { ...seen[0], vars: new Map(seen[0].vars), lamps: new Set(), speaker: 0 }; if (functions.bodies.has('write_o')) functions.call('write_o', [o, 0xff], s); if (functions.bodies.has('write_r')) functions.call('write_r', [r, 0xffff], s); return s.speaker; };
    for (const p of alone) { const v = quiet(p < 16 ? 1 << p : 0, p < 16 ? 0 : 1 << (p - 16)); if (v !== 0) sounder.push([[p], v]); }
    if (sounder.length === 0) sounder.push([learned((k) => heard[k] !== 0)!, 1]);
    if (sounder.length > 4 || pins.some(({ r, o }, k) => Math.abs(sounder.reduce((sum, [lines, v]) => sum + v * all(r, o, lines), 0) - heard[k]) > 0.01)) throw new Refused('has a sounder that is no sum of lines');
  }

  // The contacts.
  const read = (k: number, port: number, mask: number): number => functions.call('read_k', [], { ...seen[k], inputs: (p) => (p === port ? mask : 0) });
  const hasRead = functions.bodies.has('read_k');
  if (hasRead && pins.some((_, k) => read(k, -1, 0) !== 0)) throw new Refused('has contacts that something else closes');
  const contacts: number[][] = [];
  if (keys.length > 63) throw new Refused(`has ${keys.length} keys`);
  // The last key stands for none: what it opens is always closed.
  const wired: Pick<Key, 'at' | 'opens' | 'resets'>[] = [...keys];
  wired[63] = { at: [], opens: closed, resets: false };
  wired.forEach((key, n) => {
    for (const [places, open] of [[key.at, 0], [key.opens, 128]] as const) for (const [port, mask] of places) for (let b = 1; b <= mask; b <<= 1) {
      if (!(mask & b)) continue;
      const got = hasRead ? pins.map((_, k) => read(k, port, b)) : null;
      const byLines = new Map<string, number>();
      for (let bit = 0; bit < 4; bit++) {
        const lines = got === null ? (port === 0 && b === 1 << bit ? [] : null) : learned((k) => ((got[k] >> bit) & 1) === 1);
        if (lines === null) continue;
        if (lines.length > 2) throw new Refused(`has a contact of ${lines.length} lines`);
        byLines.set(lines.join(), (byLines.get(lines.join()) ?? 0) | 1 << bit);
      }
      for (const [lines, kBits] of byLines) { const l = lines === '' ? [] : lines.split(',').map(Number); contacts.push(record.contact(n | open, l, kBits)); }
    }
    if (key.resets) contacts.push(record.contact(n, [], 16));
  });
  if (contacts.length > 96) throw new Refused(`has ${contacts.length} contacts`);

  // The front: the layout above, the keys below.
  const [across, high] = [6, 30];
  const below = Math.ceil(keys.length / across) * high + (keys.length ? 6 : 0);
  const scale = Math.min(BOARD_SIZE / layout.size.w, (BOARD_SIZE - below) / layout.size.h);
  const [left, top] = [(BOARD_SIZE - scale * layout.size.w) / 2, (BOARD_SIZE - below - scale * layout.size.h) / 2];
  const statics = new Map<string, number>();
  let used = 128;
  const paint = (c: Colour, own = false): number => {
    const known = statics.get(c.join());
    if (known !== undefined && !own) return known;
    if (used > 255) { // the nearest one that there is
      return [...statics].map(([k, i]) => [i, k.split(',').reduce((d, v, j) => d + (Number(v) - c[j]) ** 2, 0)]).sort((a, b) => a[1] - b[1])[0][0];
    }
    out.push(...record.colour(used, c));
    if (!own) statics.set(c.join(), used);
    return used++;
  };
  const keyOf = (c: Shape['contact']): number => (c === null ? -1 : keys.findIndex((k) => k.at.some(([p, m]) => p === c[0] && m === c[1])));
  const [ink, face, paper] = [paint([230, 230, 230]), [58, 62, 72] as Colour, paint([24, 24, 28])];
  const text = (s: Box & { text: string; align: number; turned: number }, index: number): void => {
    const words = [...s.text.replace(/[\u25c4\u25c0\u2190]/g, '<').replace(/[\u25ba\u25b6\u2192]/g, '>').replace(/[\u25b2\u2191]/g, '^').replace(/[\u25bc\u2193]/g, 'v').replace(/\u00d7/g, 'x').replace(/\u00f7/g, '/').replace(/\u00b2/g, '^2').replace(/\u221a/g, 'sqrt').replace(/\u03c0/g, 'pi').replace(/\u02e3/g, '^x').replace(/\u03a3/g, 'S')].map((c) => (/^[ -~]$/.test(c) ? c : '?')).join('').slice(0, 60);
    const flat = s.turned % 2 === 0;
    const [long, tall] = flat ? [s.w, s.h] : [s.h, s.w];
    const wide = Math.min(long, words.length * tall * 0.75);
    const from = s.align === 1 ? 0 : s.align === 2 ? long - wide : (long - wide) / 2;
    const start = s.turned > 1 ? long - from - wide : from;
    const box = flat ? { x: s.x + start, y: s.y, w: wide, h: s.h } : { x: s.x, y: s.y + start, w: s.w, h: wide };
    if (box.w < 1 || box.h < 1) return;
    out.push(...record.text(index, box, words, s.turned));
  };
  out.push(...record.rectangle(paper, { x: 0, y: 0, w: BOARD_SIZE, h: BOARD_SIZE }));
  const under: (Box & { colour: Colour })[] = [{ x: 0, y: 0, w: BOARD_SIZE, h: BOARD_SIZE, colour: [24, 24, 28] }];
  for (const s of layout.shapes) {
    const box = { x: left + scale * (s.x - layout.size.x), y: top + scale * (s.y - layout.size.y), w: scale * s.w, h: scale * s.h };
    if (box.x >= BOARD_SIZE || box.y >= BOARD_SIZE - below || box.x + box.w <= 0 || box.y + box.h <= 0) continue;
    const key = keyOf(s.contact);
    let index: number;
    if (s.lamp !== null) {
      index = numbers.indexOf(s.lamp);
      const beneath = [...under].reverse().find((u) => u.x <= box.x + box.w / 2 && box.x + box.w / 2 < u.x + u.w && u.y <= box.y + box.h / 2 && box.y + box.h / 2 < u.y + u.h)?.colour ?? under[0].colour;
      const dark = s.dark ?? beneath;
      if (index < 0) index = paint(dark); // no line lights it
      else {
        out.push(...record.colour(index, dark), ...record.lamp(index, wires.get(s.lamp)!, s.colour));
        if (key >= 0) out.push(...record.touch(index, key));
      }
    } else {
      index = paint(s.colour, key >= 0);
      if (key >= 0) out.push(...record.touch(index, key));
      if (s.kind !== 'text') under.push({ ...box, colour: s.colour });
    }
    if (s.kind === 'text') text({ ...box, text: s.text, align: s.align, turned: s.turned }, index);
    else out.push(...record[s.kind](index, { ...box, w: Math.max(1, box.w), h: Math.max(1, box.h) }));
  }
  if (below) out.push(...record.rectangle(paper, { x: 0, y: BOARD_SIZE - below, w: BOARD_SIZE, h: below }));
  keys.forEach((key, n) => {
    const [x, y, w] = [4 + 84 * (n % across), BOARD_SIZE - below + 6 + high * Math.floor(n / across), 82];
    const index = paint(face, true);
    out.push(...record.touch(index, n), ...record.rectangle(index, { x, y, w, h: high - 3 }));
    if (key.group) out.push(...record.setting(n, key.group, key.first));
    const rows: string[] = [''];
    for (const word of key.name.replace(/ Button$/, '').split(' ')) {
      if (rows.at(-1) !== '' && `${rows.at(-1)} ${word}`.length > 13 && rows.length < 2) rows.push(word);
      else rows[rows.length - 1] = `${rows.at(-1)} ${word}`.trim();
    }
    rows.forEach((row, i) => text({ x: x + 1, y: y + (rows.length === 1 ? 9 : 4 + 11 * i), w: w - 2, h: 9, text: row, align: 0, turned: 0 }, ink));
  });
  for (const c of contacts) out.push(...c);
  for (const [lines, v] of sounder) out.push(...record.sounder(lines, v));
  out.push(...record.end());
  return out;
}

// ---- The games ----

export async function tms1000Games(say: (line: string) => void = () => {}): Promise<Sets> {
  if ((await gated(DRIVER)).text === null) throw new Error(`${DRIVER} is not under the gate's licence`);
  const file = (path: string): Promise<string> => nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/${path}`).then((b) => new TextDecoder().decode(b));
  const driver = await file(DRIVER);
  const plain = driver.replace(/\/\*[^]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const part = (start: string, end: RegExp): string | null => { const at = driver.indexOf(start); return at < 0 ? null : driver.slice(at + start.length, at + driver.slice(at).search(end)); };
  const portsOf = (name: string): string => (part(`static INPUT_PORTS_START( ${name} )`, /INPUT_PORTS_END/) ?? '').replace(/PORT_INCLUDE\( *(\w+) *\)/g, (_, from: string) => portsOf(from));
  const roms: Sets['roms'] = [], data: Sets['data'] = [], sets: GameSet[] = [];
  for (const m of driver.matchAll(/^(?:SYST|CONS|COMP|GAME)\(\s*(\w+),\s*(\w+),\s*(\w+),\s*\w+,\s*(\w+),\s*(\w+),\s*(\w+),\s*\w+,\s*("[^"]*"),\s*("[^"]*"),\s*([^)]*)\)/gm)) {
    const [, year, name, parent, configured, ports, cls, maker, title, flags] = m;
    // A class has the functions of the one that it is made from, and a configuration begins with another's where it names it.
    const classes = [cls];
    for (let c; (c = new RegExp(`class ${classes[0]} : public (\\w+)`).exec(plain)?.[1]) && c !== 'hh_tms1k_state';) classes.unshift(c);
    const configurationOf = (n: string): string => {
      const own = new RegExp(`^void \\w+::${n}\\(machine_config &config\\)\\s*\\{([^]*?)^\\}`, 'm').exec(plain)?.[1] ?? '';
      const from = /^\s*(\w+)\(config\);/.exec(own)?.[1];
      return (from ? configurationOf(from) : '') + own;
    };
    const configuration = configurationOf(configured);
    const last = (what: RegExp): RegExpMatchArray | undefined => [...configuration.matchAll(what)].at(-1);
    const chip = last(/(TMS\w+|TP\w+)\(config(?:\.replace\(\))?, m_maincpu, (\d+)(_kHz_XTAL)?\)/g);
    if (!chip || !(chip[1] in MODELS)) continue;
    const layoutName = last(/set_default_layout\(layout_(\w+)\)/g)?.[1];
    try {
      if (!layoutName) throw new Refused('has no layout');
      if (/SCREEN\(|NOT_WORKING/.test(configuration + flags)) throw new Refused('has a picture before its lamps, or does not work in MAME');
      const layoutText = await file(`src/mame/layout/${layoutName}.lay`);
      if (!/^license:CC0-1\.0$/m.test(layoutText)) throw new Refused(`${layoutName}.lay does not state CC0-1.0`);
      const bodies = new Map(classes.flatMap((c) => [...plain.matchAll(new RegExp(`^(?:void|u8|u16) ${c}::(\\w+)\\(([^)]*)\\)\\s*\\{([^]*?)^\\}`, 'gm'))].map((f) => [f[1], { parameters: f[2].split(',').map((p) => p.trim().split(' ').at(-1)!), body: tokensOf(f[3]) }] as const)));
      if (!bodies.has('write_r') && !bodies.has('write_o')) throw new Refused('has its functions in another class');
      const levels = /speaker_levels\[\d*\] =\s*\{([^}]*)\}/.exec(configuration)?.[1].split(',').map((v) => v.trim().split('/').map(Number).reduce((a, b) => a / b)) ?? null;
      const body = portsOf(ports);
      const { keys, closed } = keysOf(body);
      const board = boardOf(new Functions(bodies), keys, closed, layoutOf(layoutText), levels);
      const loads: Load[] = [];
      let region = '';
      const rows = (part(`ROM_START( ${name} )`, /ROM_END/) ?? '').matchAll(/ROM_REGION\w*\(\s*(\w+),\s*"([^"]*)"|(ROM_LOAD\w*|ROMX_LOAD|ROM_\w+)\(\s*(?:"([^"]*)",\s*(\w+),\s*(\w+),([^\n]*))?/g);
      for (const l of rows) {
        if (l[2]) { region = l[2]; continue; }
        const storage = { maincpu: 'rom', 'maincpu:mpla': 'micro', 'maincpu:opla': 'output', 'maincpu:opla_b': 'levels' }[region];
        if (!storage || !/^ROM_LOAD(16_BYTE)?$/.test(l[3])) throw new Refused(`has ${l[3]} in ${region}`);
        if (/NO_DUMP/.test(l[7])) { if (storage === 'output') continue; throw new Refused('has a ROM that nobody has read'); }
        const sha1 = /SHA1\((\w+)\)/.exec(l[7])![1], size = Number(l[6]);
        const known = roms.findIndex((r) => r[2] === sha1);
        loads.push([known >= 0 ? known : roms.push([l[4], size, sha1]) - 1, storage, Number(l[5]), 0, size]);
      }
      if (!loads.some((l) => l[1] === 'micro') || !loads.some((l) => l[1] === 'output' || l[1] === 'levels')) throw new Refused('has no table of its output pins');
      const bright = /set_bri_levels\(([^)]*)\)/.exec(configuration)?.[1].split(',').map(Number).at(-1) ?? 0.05;
      data.push(['board', board]);
      sets.push({
        name, title: string(title), year, maker: string(maker), parent: parent === '0' ? null : parent,
        root: `tms1000_game(MODEL = ${MODELS[chip[1]]}, CLOCK = ${chip[3] ? Number(chip[2]) * 1000 : Number(chip[2])}, FULL = ${Math.round(bright * 1000)})`,
        wiring: Array.from({ length: 32 }, (_, i) => keys[i]?.control ?? CONTROL.none), data: [data.length - 1], fill: {}, loads,
      });
      say(`${name}: ${board.length} bytes, ${keys.length} keys`);
    } catch (e) {
      if (!(e instanceof Refused)) throw new Error(`${name}: ${(e as Error).stack}`);
      say(`(${name}: ${e.message})`);
    }
  }
  return { machine: 'tms1000-games', wiring: 'wiring', roms, data, sets };
}
