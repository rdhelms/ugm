// Finding where a running machine keeps a value: a number that a person sees in a game (its lives, its score, the time
// left), whose place in the machine's state they do not know. A Search looks at the whole state of any Design again and
// again, each time with what the person says of the value (it is 3, it went down, it stayed the same), and keeps the
// places at which everything said so far was so. It reads the machine and never changes it. The place it finds is one
// that rules can name (syntax.ts, place), so placeValue and setPlace read and set the places that rules name.

import type { Design, Expr, NamedPlace } from './ir.ts';
import type { Executor } from './executor.ts';
import { Analysis } from './analysis.ts';
import { evaluatorFor } from './interpret.ts';

// How `parts` elements in a row hold a number:
//   number   as bits: the elements together are its binary digits
//   decimal  as binary-coded decimal: each 4 bits are one decimal digit
//   digits   one decimal digit in each element
// `low`: the element of the lowest digits comes first, and otherwise the element of the highest.
export type Form = { kind: 'number' | 'decimal' | 'digits'; parts: number; low: boolean };

// A place that may keep the value: a register (index null), or `form.parts` elements of a memory from `index` on, whose
// elements (or which register) are `width` bits wide; and the value that it holds now.
export type Found = { path: string; index: number | null; width: number; form: Form; value: number };

// What a person says of the value at a look: what it is, or how it compares with the look before.
export type Look = { is: number } | { now: 'more' | 'less' | 'changed' | 'same' };

const ONE: Form = { kind: 'number', parts: 1, low: true };
const both = (kind: Form['kind'], parts: number): Form[] => [{ kind, parts, low: true }, { kind, parts, low: false }];

// The forms that a memory whose elements are `width` bits wide can hold a number in, those of the fewest elements first.
function formsOf(width: number): Form[] {
  const forms: Form[] = [ONE];
  const decimal = width % 4 === 0 && width > 4;
  if (decimal) forms.push({ kind: 'decimal', parts: 1, low: true });
  for (let parts = 2; parts <= 8; parts++) {
    if ((width === 8 && parts <= 4) || (width === 16 && parts === 2)) forms.push(...both('number', parts), ...both('decimal', parts));
    if (width >= 4 && width <= 8) forms.push(...both('digits', parts));
  }
  return forms;
}

// The most that a form holds in elements of `width` bits, plus 1.
const limitOf = (form: Form, width: number): number =>
  form.kind === 'number' ? 2 ** (width * form.parts) : 10 ** (form.kind === 'digits' ? form.parts : Math.floor((width * form.parts) / 4));

// The elements, the lowest digits first, in which a form holds `value`; null when it cannot. A number below 0 is held as
// two's complement.
function elementsOf(form: Form, width: number, value: number): number[] | null {
  const limit = limitOf(form, width);
  const v = value < 0 && form.kind === 'number' && value >= -limit / 2 ? value + limit : value;
  if (!Number.isSafeInteger(v) || v < 0 || v >= limit) return null;
  const base = form.kind === 'digits' ? 10 : 2 ** width;
  let rest = form.kind === 'decimal' ? parseInt(String(v), 16) : v;
  const out: number[] = [];
  for (let k = 0; k < form.parts; k++) {
    out.push(rest % base);
    rest = Math.floor(rest / base);
  }
  return out;
}

// The number that a form holds in elements `at` on of `cells`; -1 when they hold none.
function heldIn(cells: Uint32Array, at: number, form: Form, width: number): number {
  let v = 0;
  for (let k = 0; k < form.parts; k++) {
    const x = cells[form.low ? at + form.parts - 1 - k : at + k];
    if (form.kind === 'number') v = v * 2 ** width + x;
    else if (form.kind === 'digits') {
      if (x > 9) return -1;
      v = v * 10 + x;
    } else {
      for (let s = width - 4; s >= 0; s -= 4) {
        const d = (x >>> s) & 15;
        if (d > 9) return -1;
        v = v * 10 + d;
      }
    }
  }
  return v;
}

// The bits that a place holds for `value` in a form, as an assignment to its expression (expressionOf) writes them.
export function encodeAs(form: Form, width: number, value: number): bigint {
  const elements = elementsOf(form, width, value);
  if (!elements) throw new Error(`${value} does not fit in ${form.parts * width} bits as ${form.kind === 'number' ? 'a number' : 'decimal digits'}`);
  return elements.reduceRight((v, x) => (v << BigInt(width)) | BigInt(x), 0n);
}

// The number that those bits hold; null when they hold none.
export function valueOf(form: Form, width: number, bits: bigint): number | null {
  const cells = Uint32Array.from({ length: form.parts }, (_, k) => Number((bits >> BigInt(k * width)) & ((1n << BigInt(width)) - 1n)));
  const v = heldIn(cells, 0, { ...form, low: true }, width);
  return v < 0 ? null : v;
}

// The expression that names a found place in rules, the highest digits first.
export function expressionOf(f: Pick<Found, 'path' | 'index' | 'form'>): string {
  if (f.index === null) return `machine.${f.path}`;
  const at = Array.from({ length: f.form.parts }, (_, k) => `machine.${f.path}[0x${(f.index! + (f.form.low ? f.form.parts - 1 - k : k)).toString(16).toUpperCase()}]`);
  return at.length === 1 ? at[0] : `cat(${at.join(', ')})`;
}

// Cells that a search looks through: one memory, or one register (a space of one cell).
type Space = { path: string; register: boolean; width: number; size: number; forms: Form[]; cells: Uint32Array; places: Uint32Array[] };

export class Search {
  private readonly spaces: Space[] = [];
  private looks = 0;

  // A search of the machine that a Design describes: of every register, and every memory that the machine itself writes,
  // of at most 32 bits, but for the pixels of its videos. `within`: whether to look in the state at a path (rules' own
  // state is no state of the machine).
  constructor(design: Design, within: (path: string) => boolean = () => true) {
    const { readOnly } = new Analysis(design);
    const pixels = new Set(design.host.video.map((v) => v.mem));
    const space = (path: string, register: boolean, width: number, size: number): void => {
      if (width < 2 || width > 32 || !within(path)) return;
      const forms = register ? formsOf(width).filter((f) => f.parts === 1) : formsOf(width).filter((f) => f.parts <= size);
      this.spaces.push({ path, register, width, size, forms, cells: new Uint32Array(0), places: [] });
    };
    design.mems.forEach((m, slot) => { if (!readOnly[slot] && !pixels.has(slot)) space(m.path, false, m.width, m.size); });
    design.regs.forEach((r) => space(r.path, true, r.width, 1));
  }

  // Looks at the state that machine `m` is in now, and keeps the places at which `look` is so. The first look says what the
  // value is, or null for a value that is not known as a number: the search then keeps every place, as a binary number
  // of one or two elements.
  look(m: Executor, look: Look | null): void {
    const first = this.looks++ === 0;
    if (first && look !== null && 'now' in look) throw new Error('the first look has none before it to compare the value with');
    if (look === null && !first) throw new Error('a later look says something of the value');
    for (const s of this.spaces) {
      const was = s.cells;
      const cells = new Uint32Array(s.size);
      if (s.register) cells[0] = Number(m.regValue(m.regSlot(s.path)));
      else m.copyMemory(m.memSlot(s.path), cells);
      s.cells = cells;
      if (first) {
        if (look === null) s.forms = s.forms.filter((f) => f.kind === 'number' && f.parts <= 2);
        s.places = s.forms.map((f) => places(s.size - f.parts + 1));
      }
      if (look !== null && 'is' in look) {
        const known = new Map<number, Uint32Array>();
        const holding = (v: number): Uint32Array => {
          if (!known.has(v)) known.set(v, cellsWhere(s.size, (i) => cells[i] === v));
          return known.get(v)!;
        };
        s.forms.forEach((form, k) => keepValue(s.places[k], holding, form, s.width, look.is));
      } else if (look !== null && s.forms.length > 0) {
        const differ = cellsWhere(s.size, (i) => cells[i] !== was[i]);
        s.forms.forEach((form, k) => keepCompared(s.places[k], differ, was, cells, form, s.width, look.now));
      }
      // A form that no place holds the value in is done with.
      const left = s.places.map((p) => p.some((w) => w !== 0));
      s.forms = s.forms.filter((_, k) => left[k]);
      s.places = s.places.filter((_, k) => left[k]);
    }
  }

  // How many places are left. Places that hold the lowest digits of the value in the same element are one place.
  get count(): number {
    let n = 0;
    for (const s of this.spaces) {
      if (s.places.length === 0) continue;
      const lowest = new Uint32Array(Math.ceil(s.size / 32));
      s.places.forEach((p, form) => {
        const k = lowestOf(s.forms[form], 0);
        for (let w = 0; w < lowest.length; w++) lowest[w] |= before(p, w, k);
      });
      for (const w of lowest) n += ones(w);
    }
    return n;
  }

  // The first `most` places left, with the value that each holds in machine `m` now. Of the forms in which one element
  // holds the lowest digits, the one of the fewest elements stands for those that hold the same value.
  list(m: Executor, most: number): Found[] {
    const out: Found[] = [];
    for (const s of this.spaces) {
      const found = new Map<number, Found[]>();
      s.places.forEach((p, k) => {
        let n = 0;
        each(p, (i) => {
          const form = s.forms[k];
          const now = Uint32Array.from({ length: form.parts }, (_, j) => (s.register ? Number(m.regValue(m.regSlot(s.path))) : Number(m.memValue(m.memSlot(s.path), i + j))));
          const f: Found = { path: s.path, index: s.register ? null : i, width: s.width, form, value: heldIn(now, 0, form, s.width) };
          const at = lowestOf(form, i);
          const same = found.get(at) ?? [];
          if (!same.some((x) => x.value === f.value)) found.set(at, [...same, f]);
          return ++n < most;
        });
      });
      for (const at of [...found.keys()].sort((a, b) => a - b)) {
        for (const f of found.get(at)!) if (out.push(f) === most) return out;
      }
    }
    return out;
  }
}

// The element that holds the lowest digits of a form's number that starts at element `at`.
const lowestOf = (form: Form, at: number): number => (form.low ? at : at + form.parts - 1);

// Every one of `n` places, as a bit each.
function places(n: number): Uint32Array {
  const p = new Uint32Array(Math.ceil(n / 32)).fill(0xffffffff);
  if (n % 32 !== 0) p[p.length - 1] = 2 ** (n % 32) - 1;
  return p;
}

// Calls `f` with each place in `p`, in order, until it returns false.
function each(p: Uint32Array, f: (i: number) => boolean): void {
  for (let w = 0; w < p.length; w++) {
    for (let left = p[w]; left !== 0; left &= left - 1) if (!f(w * 32 + 31 - Math.clz32(left & -left))) return;
  }
}

// Which of `n` cells `so` holds of, as a bit each. A search asks this of whole cells first, because a machine may have
// tens of millions of them, of which nearly all hold 0 and stay as they are.
function cellsWhere(n: number, so: (i: number) => boolean): Uint32Array {
  const out = new Uint32Array(Math.ceil(n / 32));
  for (let i = 0; i < n; i++) if (so(i)) out[i >>> 5] |= 1 << (i & 31);
  return out;
}

// For the places of word w of a place set: the bits of the cells `k` after each of them.
const after = (cells: Uint32Array, w: number, k: number): number => (k === 0 ? cells[w] : (cells[w] >>> k) | ((w + 1 < cells.length ? cells[w + 1] : 0) << (32 - k)));

// For the cells of word w: the bits of the places `k` before each of them.
const before = (p: Uint32Array, w: number, k: number): number => (k === 0 ? p[w] ?? 0 : ((p[w] ?? 0) << k) | (w > 0 ? p[w - 1] >>> (32 - k) : 0));

// How many bits of a word are 1.
function ones(w: number): number {
  w -= (w >>> 1) & 0x55555555;
  w = (w & 0x33333333) + ((w >>> 2) & 0x33333333);
  return Math.imul((w + (w >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

// `holding` gives the cells that hold a value.
function keepValue(p: Uint32Array, holding: (v: number) => Uint32Array, form: Form, width: number, value: number): void {
  const elements = elementsOf(form, width, value);
  if (!elements) return void p.fill(0);
  if (!form.low) elements.reverse();
  elements.forEach((e, k) => {
    const cells = holding(e);
    for (let w = 0; w < p.length; w++) if (p[w] !== 0) p[w] &= after(cells, w, k);
  });
}

// `differ`: the cells whose value is not what it was. Every place left held a number at the look before.
function keepCompared(p: Uint32Array, differ: Uint32Array, was: Uint32Array, cells: Uint32Array, form: Form, width: number, now: 'more' | 'less' | 'changed' | 'same'): void {
  for (let w = 0; w < p.length; w++) {
    if (p[w] === 0) continue;
    let changed = 0;
    for (let k = 0; k < form.parts; k++) changed |= after(differ, w, k);
    p[w] &= now === 'same' ? ~changed : changed;
    if (now === 'same') continue;
    for (let left = p[w]; left !== 0; left &= left - 1) {
      const bit = left & -left;
      const i = w * 32 + 31 - Math.clz32(bit);
      const b = heldIn(cells, i, form, width);
      if (b < 0 || (now !== 'changed' && (now === 'more') !== b > heldIn(was, i, form, width))) p[w] &= ~bit;
    }
  }
}

// ----- the places that rules name ------------------------------------------------------------------------------------

const maskOf = (w: number): bigint => (1n << BigInt(w)) - 1n;

// Element `index` (an expression over the machine's state) of memory `slot`, or null when it is past the memory's end.
function element(m: Executor, slot: number, index: Expr): number | null {
  const i = evaluatorFor(m, index, m.design.tables)();
  return i < BigInt(m.design.mems[slot].size) ? Number(i) : null;
}

// The value that machine `m`, whose Design names the place, keeps there now.
export function placeValue(m: Executor, p: NamedPlace): bigint {
  return p.parts.reduce((v, { place, lo, w }) => {
    let whole = 0n;
    if (place.k === 'reg') whole = m.regValue(place.slot);
    else if (place.k === 'mem') {
      const i = element(m, place.slot, place.index);
      if (i !== null) whole = m.memValue(place.slot, i);
    }
    return (v << BigInt(w)) | ((whole >> BigInt(lo)) & maskOf(w));
  }, 0n);
}

// Sets what the machine keeps at the place: a state edit, as if an assignment to the place had run between two ticks.
export function setPlace(m: Executor, p: NamedPlace, value: bigint): void {
  if (value < 0n || value > maskOf(p.width)) throw new Error(`${value} does not fit in the ${p.width} bits of "${p.name}"`);
  let left = p.width;
  for (const { place, lo, w } of p.parts) {
    left -= w;
    const bits = ((value >> BigInt(left)) & maskOf(w)) << BigInt(lo);
    const others = ~(maskOf(w) << BigInt(lo));
    if (place.k === 'reg') m.setRegValue(place.slot, (m.regValue(place.slot) & others) | bits);
    else if (place.k === 'mem') {
      const i = element(m, place.slot, place.index);
      if (i !== null) m.setMemValue(place.slot, i, (m.memValue(place.slot, i) & others) | bits);
    }
  }
}

// Sets what the machine keeps at a found place: the same state edit.
export function setFound(m: Executor, f: Found, value: number): void {
  const bits = encodeAs(f.form, f.width, value);
  if (f.index === null) return m.setReg(f.path, bits);
  const slot = m.memSlot(f.path);
  for (let k = 0; k < f.form.parts; k++) {
    m.setMemValue(slot, f.index + (f.form.low ? k : f.form.parts - 1 - k), (bits >> BigInt(k * f.width)) & maskOf(f.width));
  }
}
