// The editor of a lens's value, built from the lens's layout alone (lens.ts), so that it is the same for every lens
// of every machine:
//   - an array whose elements are numbers or symbols with few possible values (an enum's symbols, a number of at
//     most PAINT_BITS bits, or any number of a lens that `indexes` another), or an array of such arrays, is a grid that
//     the person paints with one chosen value;
//   - such a grid of rows with more than PAGE_LEAVES numbers in it (a level larger than the screen) is a board: one
//     picture of the whole of it, at the size the person chooses, painted cell by cell or a box at a time;
//   - an array of such arrays of arrays (such as a sheet of tiles, or a set of levels) is a sheet: a small picture of
//     every element, and the grid of the element chosen;
//   - an array of notes, or an array of such arrays (the voices of a tune), is a roll: a row for each note and a column for
//     each place in the array, on which the person puts one voice's notes at a time, and which plays what it shows;
//   - a colour (`rgb`) is a colour field, and an array of colours a row of them;
//   - any other number of a lens that `indexes` another is the picture it picks, which opens the choice of the others;
//   - any other number is a field: decimal up to 16 bits, hexadecimal above;
//   - a record is its named fields, an array of anything else is its numbered elements;
//   - an array with more than PAGE_LEAVES numbers in it shows a page of its elements at a time.
// A lens that `indexes` another draws each number as the element it picks: a colour, or a picture drawn the same way;
// the numbers of a lens that indexes none are drawn in the colours the editor paints them with.
// A lens that is `one_per` another shows each of its elements beside a picture of that lens's element.
// A lens that `indexes` one that says in symbols what each of its elements is (an enum that is `one_per` it) says that of the
// value that it paints with, and starts with a value that is not the same as the first.
// Each change is reported with the path of the number or symbol changed (lens.ts `Path`).

import { noteName, noteOf, REST, valueAt, withValueAt, type Layout, type Lens, type Path, type Value } from '../src/lens.ts';

const PAINT_BITS = 4;
const PAGE_LEAVES = 1024;

let audio: AudioContext | null = null; // made at the first note that a roll plays

// Another lens of the same machine and the value it shows now, for `indexes` and `one_per`.
export type Related = (name: string) => { lens: Lens; value: Value } | null;
// What each element of a lens is, in the symbols of another lens that is `one_per` it, or null when none says.
export type Meanings = (name: string) => readonly string[] | null;

type Choice = { value: Value; label: string; colour: number; short: string; picture: (() => HTMLCanvasElement) | null; rgb: string | null };
// Whether a value holds more than one number or symbol, such as a picture that is not of one colour.
const varied = (v: Value): boolean => new Set(JSON.stringify(v).match(/[^[\]{},]+/g)).size > 1;

// The shortest beginning of each label that no other label begins with (the whole label when there is none).
function shortLabels(labels: string[]): string[] {
  return labels.map((l) => {
    for (let n = 1; n < l.length; n++) if (!labels.some((o) => o !== l && o.startsWith(l.slice(0, n)))) return l.slice(0, n);
    return l;
  });
}
type NumberLayout = { uint: number } | { bits: number[] };
type ArrayLayout = Extract<Layout, { array: number }>;

const width = (l: NumberLayout): number => ('uint' in l ? l.uint : l.bits.length);
const isNumber = (l: Layout): l is NumberLayout => 'uint' in l || 'bits' in l;
const isLeaf = (l: Layout): boolean => isNumber(l) || 'enum' in l || 'rgb' in l || 'text' in l || 'note' in l;
const isGrid = (l: Layout): l is ArrayLayout & { of: ArrayLayout } => 'array' in l && 'array' in l.of && isLeaf(l.of.of);
const leafCount = (l: Layout): number =>
  isLeaf(l) ? 1 : 'array' in l ? l.array * leafCount(l.of) : 'record' in l ? l.record.reduce((n, f) => n + leafCount(f.of), 0) : 1;

// The CSS colour of an rgb value of 3B bits.
export function rgbColour(v: number, bits: number): string {
  const max = 2 ** bits - 1;
  const part = (k: number) => Math.round(((Math.floor(v / 2 ** (bits * k)) % 2 ** bits) * 255) / max);
  return `rgb(${part(2)} ${part(1)} ${part(0)})`;
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

// The colour in which a picture shows number v of a lens that indexes no other lens: the colour that the editor paints
// it with (see paint), with 0 the darkest.
const numberColour = (v: number): string => (v === 0 ? '#1d2129' : `hsl(${(v * 137.508 + 210) % 360} 62% 50%)`);

// Pictures of the values of lenses: a colour is a 1 x 1 picture; a number of a lens that indexes another is the picture
// of the element it picks; an array of arrays of numbers is a picture whose pixels are its numbers, each drawn as the
// element it picks when its lens indexes another (drawn the same way) and in its numberColour otherwise; anything
// else is no picture. `draw` gives the picture of element k of lens `name`; `of` that of any part of a lens's value.
function makeDrawer(related: Related) {
  const cache = new Map<string, HTMLCanvasElement | null>();
  const picture = (name: string, l: Layout, v: Value, depth: number): HTMLCanvasElement | null => {
    if ('rgb' in l && typeof v === 'number') {
      const out = canvas(1, 1);
      const ctx = out.getContext('2d')!;
      ctx.fillStyle = rgbColour(v, l.rgb);
      ctx.fillRect(0, 0, 1, 1);
      return out;
    }
    const indexes = related(name)?.lens.indexes;
    if (isNumber(l) && typeof v === 'number') return indexes ? draw(indexes, v, depth + 1) : null;
    if (!isGrid(l) || !isNumber(l.of.of) || !Array.isArray(v) || v.length === 0) return null;
    const rows = v as number[][];
    if (!indexes) {
      const out = canvas(rows[0].length, rows.length);
      const ctx = out.getContext('2d')!;
      rows.forEach((row, y) => row.forEach((n, x) => {
        ctx.fillStyle = numberColour(n);
        ctx.fillRect(x, y, 1, 1);
      }));
      return out;
    }
    const parts = rows.map((row) => row.map((n) => draw(indexes, n, depth + 1)));
    const first = parts.flat().find((p) => p);
    const pw = first?.width ?? 1;
    const ph = first?.height ?? 1;
    const out = canvas(rows[0].length * pw, rows.length * ph);
    const ctx = out.getContext('2d')!;
    parts.forEach((row, y) => row.forEach((p, x) => p && ctx.drawImage(p, x * pw, y * ph, pw, ph)));
    return out;
  };
  const draw = (name: string, k: number, depth = 0): HTMLCanvasElement | null => {
    const key = `${name}\u0000${k}`;
    if (cache.has(key)) return cache.get(key)!;
    const r = related(name);
    let out: HTMLCanvasElement | null = null;
    if (r && 'array' in r.lens.view && depth < 4 && Array.isArray(r.value) && k >= 0 && k < r.value.length) out = picture(name, r.lens.view.of, r.value[k], depth);
    cache.set(key, out);
    return out;
  };
  return { draw, of: (name: string, l: Layout, v: Value) => picture(name, l, v, 0), forget: (name: string, k: number) => cache.delete(`${name}\u0000${k}`), clear: () => cache.clear() };
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

// A copy of a picture, to show in a second place.
function copyOf(c: HTMLCanvasElement, className: string): HTMLCanvasElement {
  const out = canvas(c.width, c.height);
  out.className = className;
  out.getContext('2d')!.drawImage(c, 0, 0);
  return out;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

// The colour of a choice: its own colour, or else the k-th of a palette spread around the hue circle, in which value 0
// of a number is the darkest.
function paint(e: HTMLElement, choice: Choice | undefined, numeric: boolean): void {
  if (!choice) {
    e.style.background = '';
    return;
  }
  if (choice.rgb) e.style.background = choice.rgb;
  else if (choice.picture) e.style.background = 'var(--surface-2)';
  else e.style.background = numeric && choice.colour === 0 ? 'var(--surface-2)' : `hsl(${(choice.colour * 137.508 + 210) % 360} 62% ${numeric ? 50 : 56}%)`;
}

// Renders an editor of `value`, the value that `lens` shows; `base` is the value before any edit, and parts that
// differ from it are marked. `set` is called with the path and new value of each number or symbol the person changes.
// `pages` keeps, between renderings, the page shown of each paged array, the element chosen in each sheet, and the
// value chosen to paint each grid with. `related` gives the other lenses that `indexes` and `one_per` name, and `meanings` says what
// the elements of a lens are.
export function lensView(lens: Lens, value: Value, base: Value, set: (path: Path, v: Value) => void, pages: Map<string, number>, related: Related = () => null, meanings: Meanings = () => null): HTMLElement {
  const means = lens.indexes ? meanings(lens.indexes) : null;
  let current = value;
  const root = el('div', 'lens-view');
  const drawer = makeDrawer((name) => (name === lens.name ? { lens, value: current } : related(name)));
  const changedAt = (path: Path) => JSON.stringify(valueAt(current, path)) !== JSON.stringify(valueAt(base, path));
  const changeHooks: ((path: Path) => void)[] = [];
  const update = (path: Path, v: Value) => {
    set(path, v);
    current = withValueAt(current, path, v);
    if (typeof path[0] === 'number') drawer.forget(lens.name, path[0]);
    for (const h of changeHooks) h(path);
  };

  // The values a person paints a leaf with, or null when the leaf has too many possible values to paint.
  const choices = (l: Layout): Choice[] | null => {
    if ('enum' in l) {
      // More symbols than a palette of 2^PAINT_BITS brushes shows well are chosen one value at a time, from a list.
      if (Object.keys(l.names).length > 2 ** PAINT_BITS) return null;
      const named = Object.entries(l.names).sort(([a], [b]) => Number(a) - Number(b));
      const short = shortLabels(named.map(([, sym]) => sym));
      return named.map(([, sym], i) => ({ value: sym, label: sym, colour: i, short: short[i], picture: null, rgb: null }));
    }
    if (!isNumber(l)) return null;
    const target = lens.indexes ? related(lens.indexes) : null;
    if (target && Array.isArray(target.value)) {
      const elem = (target.lens.view as ArrayLayout).of;
      const n = Math.min(2 ** width(l), target.value.length);
      return Array.from({ length: n }, (_, v) => {
        const item = (target.value as Value[])[v];
        const rgb = 'rgb' in elem && typeof item === 'number' ? rgbColour(item, elem.rgb) : null;
        return { value: v, label: String(v), colour: v, short: '', rgb, picture: rgb ? null : () => drawer.draw(lens.indexes!, v) ?? canvas(1, 1) };
      });
    }
    if (width(l) <= PAINT_BITS) return Array.from({ length: 2 ** width(l) }, (_, v) => ({ value: v, label: String(v), colour: v, short: '', picture: null, rgb: null }));
    return null;
  };

  // A paintable grid's layout: an array of paintable leaves, or an array of arrays of them.
  const paintable = (l: Layout): Choice[] | null => {
    if (!('array' in l)) return null;
    if (isLeaf(l.of)) return choices(l.of);
    if ('array' in l.of && isLeaf(l.of.of)) return choices(l.of.of);
    return null;
  };

  const node = (l: Layout, path: Path): HTMLElement => {
    if ('array' in l && l.array === 0) return el('p', 'muted', 'No elements here.');
    if (path.length === 0 && lens.one_per && 'array' in l) return pairs(l, path);
    if ('array' in l && ('note' in l.of || ('array' in l.of && 'note' in l.of.of))) return roll(l, path);
    if ('array' in l && 'array' in l.of && ((isGrid(l.of) && paintable(l.of)) || ('array' in l.of.of && 'note' in l.of.of.of))) return sheet(l, path);
    if ('array' in l && 'rgb' in l.of) return colours(l, path);
    const grid = paintable(l);
    if (grid) return paintGrid(l as ArrayLayout, grid, path);
    if (isLeaf(l)) return field(l, path);
    if ('record' in l) {
      const box = el('div', 'lens-record');
      for (const f of l.record) {
        const row = el('label', 'lens-field');
        row.append(el('span', 'lens-name', f.name), node(f.of, [...path, f.name]));
        box.append(row);
      }
      return box;
    }
    if ('array' in l) return list(l, path);
    return field(l, path);
  };

  // The elements of an array on the current page, and the controls that turn the pages.
  const paged = (l: ArrayLayout, path: Path, draw: (from: number, to: number) => HTMLElement): HTMLElement => {
    const per = Math.max(1, Math.floor(PAGE_LEAVES / leafCount(l.of)));
    const box = el('div', 'lens-paged');
    if (per >= l.array) {
      box.append(draw(0, l.array));
      return box;
    }
    const key = JSON.stringify(path);
    const render = () => {
      const from = pages.get(key) ?? 0;
      const to = Math.min(l.array, from + per);
      const bar = el('p', 'lens-pager');
      const prev = el('button', 'button small', '◀');
      const next = el('button', 'button small', '▶');
      prev.setAttribute('aria-label', 'Previous elements');
      next.setAttribute('aria-label', 'Next elements');
      prev.disabled = from === 0;
      next.disabled = to === l.array;
      prev.onclick = () => (pages.set(key, Math.max(0, from - per)), render());
      next.onclick = () => (pages.set(key, from + per), render());
      bar.append(prev, ' ', next, el('span', 'muted', ` elements ${from}–${to - 1} of ${l.array}`));
      box.replaceChildren(bar, draw(from, to));
    };
    render();
    return box;
  };

  const list = (l: ArrayLayout, path: Path): HTMLElement =>
    paged(l, path, (from, to) => {
      if (isLeaf(l.of)) {
        // Numbers in rows of 8, each row labelled with the index of its first element.
        const box = el('div', 'lens-numbers');
        for (let r = from; r < to; r += 8) {
          box.append(el('span', 'lens-index', String(r)));
          for (let i = r; i < Math.min(to, r + 8); i++) box.append(field(l.of, [...path, i]));
        }
        return box;
      }
      const box = el('div', 'lens-list');
      for (let i = from; i < to; i++) {
        const item = el('div', 'lens-item');
        item.append(el('span', 'lens-index', `[${i}]`), node(l.of, [...path, i]));
        box.append(item);
      }
      return box;
    });

  // Each element beside the picture of the element of the `one_per` lens with the same index.
  const pairs = (l: ArrayLayout, path: Path): HTMLElement => {
    const box = el('div', 'lens-pairs');
    for (let i = 0; i < l.array; i++) {
      const item = el('label', 'lens-pair');
      const pic = drawer.draw(lens.one_per!, i);
      item.append(el('span', 'lens-index', String(i)));
      if (pic) item.append(copyOf(pic, 'lens-picture'));
      item.append(node(l.of, [...path, i]));
      box.append(item);
    }
    return box;
  };

  // A row of colours, each a colour field.
  const colours = (l: ArrayLayout, path: Path): HTMLElement => {
    const box = el('div', 'lens-colours');
    for (let i = 0; i < l.array; i++) {
      const item = el('label', 'lens-colour');
      item.append(field(l.of, [...path, i]), el('span', 'lens-index', String(i)));
      box.append(item);
    }
    return box;
  };

  // A picture of every element, and the grid of the element chosen.
  const sheet = (l: ArrayLayout, path: Path): HTMLElement => {
    const key = `${JSON.stringify(path)} sheet`;
    const box = el('div', 'lens-sheet');
    const strip = el('div', 'lens-thumbs');
    strip.setAttribute('role', 'radiogroup');
    strip.setAttribute('aria-label', 'Element');
    const editor = el('div', 'lens-chosen');
    const own = path.length === 0;
    const thumbs = Array.from({ length: l.array }, (_, i) => {
      const b = el('button', 'lens-thumb');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.index = String(i);
      b.title = `${i}`;
      const draw = () => {
        const pic = own ? drawer.draw(lens.name, i) : drawer.of(lens.name, l.of, valueAt(current, [...path, i]));
        b.replaceChildren(...(pic ? [copyOf(pic, 'lens-picture')] : []), el('span', 'lens-thumb-label', String(i)));
        b.classList.toggle('changed', changedAt([...path, i]));
      };
      draw();
      b.onclick = () => choose(i);
      return { b, draw };
    });
    const choose = (i: number) => {
      pages.set(key, i);
      thumbs.forEach((t, k) => t.b.setAttribute('aria-checked', String(k === i)));
      editor.replaceChildren(el('p', 'lens-chosen-title', `${lens.name} ${i}`), node(l.of, [...path, i]));
    };
    changeHooks.push((p) => {
      const at = p.slice(0, path.length);
      if (JSON.stringify(at) === JSON.stringify(path) && typeof p[path.length] === 'number') thumbs[p[path.length] as number]?.draw();
    });
    strip.append(...thumbs.map((t) => t.b));
    // It opens on the first element that shows something.
    choose(Math.min(l.array - 1, pages.get(key) ?? Math.max(0, (valueAt(current, path) as Value[]).findIndex(varied))));
    box.append(strip, editor);
    return box;
  };

  const field = (l: Layout, path: Path): HTMLElement => {
    const v = valueAt(current, path);
    const mark = (e: HTMLElement) => e.classList.toggle('changed', changedAt(path));
    if ('enum' in l) {
      const sel = el('select', 'lens-input');
      const options = Object.values(l.names);
      if (typeof v === 'number') options.unshift(String(v));
      for (const o of options) sel.append(Object.assign(el('option', '', o), { value: o }));
      sel.value = String(v);
      sel.title = path.join('.');
      sel.onchange = () => {
        const s = sel.value;
        update(path, /^[0-9]/.test(s) ? Number(s) : s);
        mark(sel);
      };
      mark(sel);
      return sel;
    }
    if ('note' in l) {
      const sel = el('select', 'lens-input');
      const top = Math.min(127, l.above + 2 ** width(l.note as NumberLayout) - 1);
      const options = [REST, ...Array.from({ length: top - l.above }, (_, k) => noteName(l.above + 1 + k))];
      if (!options.includes(v as string)) options.push(v as string);
      for (const o of options) sel.append(Object.assign(el('option', '', o), { value: o }));
      sel.value = v as string;
      sel.title = path.join('.');
      sel.onchange = () => {
        update(path, sel.value);
        mark(sel);
      };
      mark(sel);
      return sel;
    }
    if ('text' in l) {
      // A line of text: what is typed is kept as the characters it shows, up to the layout's length.
      const input = el('input', 'lens-input lens-text');
      input.type = 'text';
      input.spellcheck = false;
      input.maxLength = l.text;
      input.size = Math.min(l.text, 40);
      input.title = `${path.join('.')} · ${l.text} characters`;
      input.value = (v as string).replace(/ +$/, '');
      input.oninput = () => {
        update(path, input.value.padEnd(l.text, ' '));
        mark(input);
      };
      mark(input);
      return input;
    }
    if ('rgb' in l) {
      // A colour picker holds 8 bits for each of red, green and blue; other widths are scaled to and from them.
      const bits = l.rgb;
      const max = 2 ** bits - 1;
      const input = el('input', 'lens-input lens-rgb');
      input.type = 'color';
      input.title = `${path.join('.')} · ${3 * bits}-bit colour`;
      const show = (n: number) => {
        const part = (k: number) => Math.round(((Math.floor(n / 2 ** (bits * k)) % 2 ** bits) * 255) / max);
        input.value = `#${hex2(part(2))}${hex2(part(1))}${hex2(part(0))}`;
      };
      show(v as number);
      input.oninput = () => {
        const part = (k: number) => Math.round((parseInt(input.value.slice(1 + 2 * (2 - k), 3 + 2 * (2 - k)), 16) * max) / 255);
        update(path, part(2) * 2 ** (2 * bits) + part(1) * 2 ** bits + part(0));
        mark(input);
      };
      mark(input);
      return input;
    }
    const picks = choices(l);
    if (picks?.some((c) => c.picture || c.rgb)) return picker(picks, path);
    const bits = width(l as NumberLayout);
    const hex = bits > 16;
    const input = el('input', 'lens-input');
    input.inputMode = hex ? 'text' : 'numeric';
    input.spellcheck = false;
    input.title = `${path.join('.')} · ${bits} bits`;
    const show = (n: number) => (hex ? `0x${n.toString(16).padStart(Math.ceil(bits / 4), '0')}` : String(n));
    input.value = show(v as number);
    input.size = hex ? Math.ceil(bits / 4) + 2 : String(2 ** bits - 1).length;
    input.onchange = () => {
      const text = input.value.trim();
      const n = /^0x[0-9a-f]+$/i.test(text) ? parseInt(text.slice(2), 16) : /^[0-9]+$/.test(text) ? Number(text) : NaN;
      const ok = Number.isSafeInteger(n) && n >= 0 && n < 2 ** bits;
      input.classList.toggle('invalid', !ok);
      if (!ok) return;
      update(path, n);
      input.value = show(n);
      mark(input);
    };
    mark(input);
    return input;
  };

  // A number as the element it picks, which opens the choice of the others.
  const picker = (palette: Choice[], path: Path): HTMLElement => {
    const box = el('details', 'lens-pick');
    const now = el('summary', 'lens-brush pictured');
    const draw = () => {
      const c = palette.find((x) => x.value === valueAt(current, path));
      const sw = el('span', 'lens-swatch');
      paint(sw, c, true);
      if (c?.picture) sw.append(copyOf(c.picture(), 'lens-picture'));
      now.replaceChildren(sw, el('span', 'lens-brush-label', String(valueAt(current, path))));
      now.classList.toggle('changed', changedAt(path));
    };
    draw();
    box.append(now);
    // The others are drawn when the choice is first opened.
    box.ontoggle = () => {
      if (!box.open || box.children.length > 1) return;
      const b = brushesOf(palette, path, (i) => {
        if (valueAt(current, path) !== palette[i].value) update(path, palette[i].value);
        draw();
        box.open = false;
      });
      box.append(b.box);
    };
    return box;
  };

  // The values to paint with, one of them chosen; the choice is kept for every part of the lens with the same field
  // names. With `picked`, a value is not chosen to paint with but given to it.
  const brushesOf = (palette: Choice[], path: Path, picked: ((i: number) => void) | null = null) => {
    const numeric = typeof palette[0].value === 'number';
    const all = el('div', 'lens-brushes');
    const box = el('div', 'lens-palette');
    const says = el('p', 'lens-says');
    says.setAttribute('aria-live', 'polite');
    says.hidden = means === null;
    const meaning = (i: number): string => (i >= 0 && means?.[palette[i].value as number] ? `: ${means[palette[i].value as number]}` : '');
    const usual = numeric && palette.length > 1 ? Math.max(1, means?.findIndex((m) => m !== means[0]) ?? 1) : 0;
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', picked ? 'Choose' : 'Paint with');
    const key = `${JSON.stringify(path.filter((p) => typeof p === 'string'))} brush`;
    let brush = picked ? palette.findIndex((c) => c.value === valueAt(current, path)) : Math.min(palette.length - 1, pages.get(key) ?? usual);
    const say = () => { says.textContent = brush < 0 ? '' : `${picked ? 'Chosen' : 'Paint with'} ${palette[brush].label}${meaning(brush)}`; };
    const choose = (i: number) => {
      brush = i;
      if (!picked) pages.set(key, i);
      buttons.forEach((x, k) => x.setAttribute('aria-checked', String(k === i)));
      say();
    };
    const buttons = palette.map((c, i) => {
      const b = el('button', c.picture || c.rgb ? 'lens-brush pictured' : 'lens-brush');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.value = String(c.value);
      b.title = c.label + meaning(i);
      const sw = el('span', 'lens-swatch');
      paint(sw, c, numeric);
      if (c.picture) sw.append(copyOf(c.picture(), 'lens-picture'));
      b.append(sw, el('span', 'lens-brush-label', c.label));
      b.onclick = () => {
        choose(i);
        picked?.(i);
      };
      b.setAttribute('aria-checked', String(i === brush));
      return b;
    });
    box.append(...buttons);
    say();
    all.append(box, says);
    return { box: all, choose, chosen: () => brush };
  };

  const button = (text: string, label: string, click: () => void): HTMLButtonElement => {
    const b = el('button', 'button small', text);
    b.type = 'button';
    b.title = label;
    if (!/\w/.test(text)) b.setAttribute('aria-label', label); // a sign, such as "+", says nothing by itself
    b.onclick = click;
    return b;
  };

  // A grid larger than a page, drawn as one picture in a frame that scrolls.
  const board = (l: ArrayLayout & { of: ArrayLayout }, palette: Choice[], path: Path): HTMLElement => {
    const numeric = typeof palette[0].value === 'number';
    const rows = l.array;
    const cols = l.of.array;
    const box = el('div', 'lens-board');
    const brushes = brushesOf(palette, path);
    const byValue = new Map(palette.map((c, i) => [String(c.value), { c, i }]));
    const pictures = new Map<string, HTMLCanvasElement>();
    const sizeKey = `${JSON.stringify(path.filter((p) => typeof p === 'string'))} size`;
    let size = pages.get(sizeKey) ?? 24; // the width of a cell on the page, in pixels
    const view = canvas(1, 1);
    view.className = 'lens-board-picture';
    view.tabIndex = 0;
    view.setAttribute('role', 'application');
    const frame = el('div', 'lens-board-frame');
    frame.append(view);
    const where = el('span', 'muted lens-board-place');
    let ctx = view.getContext('2d')!;
    let at = { r: 0, c: 0 }; // the cell under the pointer, or that the arrow keys moved to
    let from: { r: number; c: number } | null = null; // the cell in which a stroke began
    let tool: 'cells' | 'box' | 'move' = (['cells', 'box', 'move'] as const)[pages.get(`${sizeKey} tool`) ?? 0];
    const valueOf = (r: number, c: number): Value => valueAt(current, [...path, r, c]);
    const drawCell = (r: number, c: number) => {
      const v = String(valueOf(r, c));
      const found = byValue.get(v);
      if (!found) ctx.fillStyle = '#d33';
      else if (found.c.rgb) ctx.fillStyle = found.c.rgb;
      else ctx.fillStyle = found.c.picture ? '#8a97a8' : numberColour(numeric ? Number(v) : found.i);
      ctx.fillRect(c * size, r * size, size, size);
      if (found?.c.picture) {
        if (!pictures.has(v)) pictures.set(v, found.c.picture());
        ctx.drawImage(pictures.get(v)!, c * size, r * size, size, size);
      }
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(c * size, r * size, size, 1);
      ctx.fillRect(c * size, r * size, 1, size);
    };
    const edge = (r0: number, c0: number, r1: number, c1: number) => {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.min(c0, c1) * size + 1, Math.min(r0, r1) * size + 1, (Math.abs(c1 - c0) + 1) * size - 2, (Math.abs(r1 - r0) + 1) * size - 2);
    };
    const drawAll = () => {
      if (view.width !== cols * size) {
        view.width = cols * size;
        view.height = rows * size;
        ctx = view.getContext('2d')!;
      }
      ctx.imageSmoothingEnabled = false;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) drawCell(r, c);
    };
    const show = () => {
      const v = valueOf(at.r, at.c);
      where.textContent = `column ${at.c}, row ${at.r}: ${v}${means?.[v as number] ? `, ${means[v as number]}` : ''}`;
      view.setAttribute('aria-label', `${lens.name} ${path.join(' ')}, ${where.textContent}. Arrow keys move, Enter paints.`);
    };
    const put = (r: number, c: number) => {
      const v = palette[brushes.chosen()].value;
      if (valueOf(r, c) === v) return;
      update([...path, r, c], v);
      drawCell(r, c);
    };
    const fill = (a: { r: number; c: number }, b: { r: number; c: number }) => {
      const v = palette[brushes.chosen()].value;
      const [r0, r1, c0, c1] = [Math.min(a.r, b.r), Math.max(a.r, b.r), Math.min(a.c, b.c), Math.max(a.c, b.c)];
      const old = valueAt(current, path) as Value[][];
      update(path, old.map((row, r) => (r < r0 || r > r1 ? row : row.map((x, c) => (c < c0 || c > c1 ? x : v)))));
    };
    const cellOf = (e: PointerEvent) => {
      const b = view.getBoundingClientRect();
      const within = (x: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(x)));
      return { r: within(((e.clientY - b.top) / b.height) * rows, rows), c: within(((e.clientX - b.left) / b.width) * cols, cols) };
    };
    view.onpointerdown = (e) => {
      if (e.button === 2 || tool === 'move') return;
      e.preventDefault();
      view.focus({ preventScroll: true });
      at = cellOf(e);
      if (e.altKey) {
        const found = byValue.get(String(valueOf(at.r, at.c)));
        if (found) brushes.choose(found.i);
        return;
      }
      view.setPointerCapture(e.pointerId);
      from = at;
      if (tool === 'cells') put(at.r, at.c);
      else edge(at.r, at.c, at.r, at.c);
      show();
    };
    view.onpointermove = (e) => {
      const to = cellOf(e);
      if (to.r === at.r && to.c === at.c) return;
      if (from && tool === 'cells') {
        // Every cell on the way from the last one, so that a fast stroke leaves no gaps.
        const n = Math.max(Math.abs(to.r - at.r), Math.abs(to.c - at.c));
        for (let k = 1; k <= n; k++) put(Math.round(at.r + ((to.r - at.r) * k) / n), Math.round(at.c + ((to.c - at.c) * k) / n));
      } else if (from) {
        drawAll();
        edge(from.r, from.c, to.r, to.c);
      }
      at = to;
      show();
    };
    view.onpointerup = () => {
      if (from && tool === 'box') {
        fill(from, at);
        drawAll();
        show();
      }
      from = null;
    };
    view.onpointercancel = () => {
      from = null;
      drawAll();
    };
    view.onkeydown = (e) => {
      const by = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
      if (by) {
        const was = at;
        at = { r: Math.max(0, Math.min(rows - 1, at.r + by[0])), c: Math.max(0, Math.min(cols - 1, at.c + by[1])) };
        drawCell(was.r, was.c);
        edge(at.r, at.c, at.r, at.c);
        frame.scrollTo({ left: Math.min(frame.scrollLeft, at.c * size) < frame.scrollLeft ? at.c * size : Math.max(frame.scrollLeft, (at.c + 1) * size - frame.clientWidth), top: frame.scrollTop });
        show();
      } else if (e.key === 'Enter' || e.key === ' ') put(at.r, at.c);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const bar = el('p', 'lens-board-bar');
    const tools = ([['cells', 'Draw', 'Paint each cell that the pointer passes'], ['box', 'Fill a box', 'Drag from one corner of a box to the other to fill it'], ['move', 'Move', 'Scroll the picture by touch, without painting']] as const).map(([t, text, label], i) => {
      const b = button(text, label, () => {
        tool = t;
        pages.set(`${sizeKey} tool`, i);
        view.classList.toggle('moving', t === 'move');
        for (const x of tools) x.b.setAttribute('aria-pressed', String(x.t === t));
      });
      b.setAttribute('aria-pressed', String(t === tool));
      return { t, b };
    });
    const resize = (by: number) => {
      size = Math.max(8, Math.min(48, size + by));
      pages.set(sizeKey, size);
      drawAll();
    };
    bar.append(...tools.map((x) => x.b), button('−', 'Smaller', () => resize(-8)), button('+', 'Larger', () => resize(8)), where);
    frame.onscroll = () => pages.set(`${sizeKey} left`, frame.scrollLeft);
    requestAnimationFrame(() => (frame.scrollLeft = pages.get(`${sizeKey} left`) ?? 0));
    view.classList.toggle('moving', tool === 'move');
    drawAll();
    show();
    box.append(brushes.box, bar, frame, el('p', 'muted lens-board-note', 'Hold Alt and click a cell to paint with what it holds.'));
    return box;
  };

  // The notes of an array, or of the arrays that an array holds (voices), on a roll.
  const roll = (l: ArrayLayout, path: Path): HTMLElement => {
    const voices = 'array' in l.of ? l.array : 1;
    const steps = 'array' in l.of ? l.of.array : l.array;
    const note = ('array' in l.of ? l.of.of : l.of) as Extract<Layout, { note: Layout }>;
    const lowest = note.above + 1;
    const highest = Math.min(127, note.above + 2 ** width(note.note as NumberLayout) - 1);
    const count = highest - lowest + 1;
    const W = Math.max(12, Math.min(28, Math.floor(620 / steps)));
    const H = 10;
    const NAMES = 40;
    const voiceKey = `${JSON.stringify(path.filter((p) => typeof p === 'string'))} voice`;
    let voice = Math.min(voices - 1, pages.get(voiceKey) ?? 0);
    const at = (v: number, k: number): Path => ('array' in l.of ? [...path, v, k] : [...path, k]);
    const midi = (v: number, k: number): number | null => {
      const x = valueAt(current, at(v, k));
      return x === REST ? null : noteOf(x as string);
    };
    const colourOf = (v: number) => `hsl(${(v * 137.508 + 210) % 360} 62% 50%)`;
    const view = canvas(NAMES + steps * W, count * H);
    view.className = 'lens-roll-picture';
    view.tabIndex = 0;
    view.setAttribute('role', 'application');
    view.dataset.steps = String(steps);
    const ctx = view.getContext('2d')!;
    const draw = (playing = -1) => {
      ctx.font = '9px sans-serif';
      ctx.textBaseline = 'middle';
      for (let m = lowest; m <= highest; m++) {
        const y = (highest - m) * H;
        ctx.fillStyle = [1, 3, 6, 8, 10].includes(m % 12) ? '#23262f' : '#2c303b';
        ctx.fillRect(0, y, view.width, H);
        if (m % 12 !== 0) continue;
        ctx.fillStyle = '#50566a';
        ctx.fillRect(0, y + H - 1, view.width, 1);
        ctx.fillStyle = '#c9cfdd';
        ctx.fillText(noteName(m), 6, y + H / 2);
      }
      for (let k = 0; k < steps; k++) {
        ctx.fillStyle = k === playing ? 'rgba(255, 255, 255, 0.28)' : k % 4 === 0 ? '#50566a' : '#383d4a';
        ctx.fillRect(NAMES + k * W, 0, k === playing ? W : 1, view.height);
      }
      // The chosen voice last, over the others.
      for (const v of [...Array.from({ length: voices }, (_, i) => i).filter((i) => i !== voice), voice]) {
        ctx.fillStyle = colourOf(v);
        ctx.globalAlpha = v === voice ? 1 : 0.35;
        for (let k = 0; k < steps; k++) {
          const m = midi(v, k);
          if (m !== null) ctx.fillRect(NAMES + k * W + 1, (highest - m) * H + 1, W - 2, H - 2);
        }
        ctx.globalAlpha = 1;
      }
    };
    const where = el('span', 'muted');
    const label = (k: number) => {
      where.textContent = `step ${k + 1}: ${valueAt(current, at(voice, k))}`;
      view.setAttribute('aria-label', `The notes of ${lens.name}, ${where.textContent}. Left and right move, up and down change the note, Delete takes it away.`);
    };
    let step = 0;
    const put = (k: number, m: number | null) => {
      const v = m === null ? REST : noteName(m);
      if (valueAt(current, at(voice, k)) !== v) update(at(voice, k), v);
      step = k;
      draw();
      label(k);
    };
    const spot = (e: PointerEvent) => {
      const b = view.getBoundingClientRect();
      const x = ((e.clientX - b.left) / b.width) * view.width - NAMES;
      const y = ((e.clientY - b.top) / b.height) * view.height;
      return { k: Math.max(0, Math.min(steps - 1, Math.floor(x / W))), m: Math.max(lowest, Math.min(highest, highest - Math.floor(y / H))) };
    };
    let stroke: 'put' | 'take' | null = null;
    view.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      view.focus({ preventScroll: true });
      view.setPointerCapture(e.pointerId);
      const { k, m } = spot(e);
      stroke = midi(voice, k) === m ? 'take' : 'put';
      put(k, stroke === 'take' ? null : m);
      if (stroke === 'put') sound(voice, m, 0, 0.2);
    };
    view.onpointermove = (e) => {
      if (!stroke) return;
      const { k, m } = spot(e);
      if (stroke === 'take' ? midi(voice, k) === m : midi(voice, k) !== m) put(k, stroke === 'take' ? null : m);
    };
    view.onpointerup = view.onpointercancel = () => (stroke = null);
    view.onkeydown = (e) => {
      const m = midi(voice, step);
      if (e.key === 'ArrowLeft') step = Math.max(0, step - 1);
      else if (e.key === 'ArrowRight') step = Math.min(steps - 1, step + 1);
      else if (e.key === 'ArrowUp') put(step, m === null ? Math.min(highest, Math.max(lowest, 60)) : Math.min(highest, m + 1));
      else if (e.key === 'ArrowDown') put(step, m === null ? Math.min(highest, Math.max(lowest, 60)) : Math.max(lowest, m - 1));
      else if (e.key === 'Delete' || e.key === 'Backspace') put(step, null);
      else return;
      e.preventDefault();
      e.stopPropagation();
      label(step);
    };
    // Plays the notes in plain tones, a step every PLAY_STEP seconds: how the game sounds them is the game's own.
    const PLAY_STEP = 0.13;
    let timer = 0;
    const sound = (v: number, m: number, when: number, seconds: number) => {
      audio ??= new AudioContext();
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.type = v % 2 === 0 ? 'triangle' : 'square';
      tone.frequency.value = 440 * 2 ** ((m - 69) / 12);
      const start = audio.currentTime + when;
      gain.gain.setValueAtTime(v % 2 === 0 ? 0.16 : 0.05, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
      tone.connect(gain).connect(audio.destination);
      tone.start(start);
      tone.stop(start + seconds);
    };
    const stop = () => {
      window.clearInterval(timer);
      timer = 0;
      listen.textContent = 'Listen';
      draw();
    };
    const listen = button('Listen', 'Play these notes in plain tones', () => {
      if (timer) return stop();
      let k = 0;
      listen.textContent = 'Stop';
      timer = window.setInterval(() => {
        if (k >= steps || !view.isConnected) return stop();
        for (let v = 0; v < voices; v++) {
          const m = midi(v, k);
          if (m !== null) sound(v, m, 0, 0.35);
        }
        draw(k++);
      }, PLAY_STEP * 1000);
    });
    const bar = el('p', 'lens-board-bar');
    if (voices > 1) {
      const buttons = Array.from({ length: voices }, (_, v) => {
        const b = button(`Voice ${v + 1}`, `Write the notes of voice ${v + 1}`, () => {
          voice = v;
          pages.set(voiceKey, v);
          buttons.forEach((x, i) => x.setAttribute('aria-pressed', String(i === v)));
          draw();
          label(step);
        });
        b.style.borderBottom = `3px solid ${colourOf(v)}`;
        b.setAttribute('aria-pressed', String(v === voice));
        return b;
      });
      bar.append(...buttons);
    }
    bar.append(listen, where);
    const frame = el('div', 'lens-roll-frame');
    frame.append(view);
    // Opens on the notes of the chosen voice, or on the middle of the range.
    requestAnimationFrame(() => {
      const there = Array.from({ length: steps }, (_, k) => midi(voice, k)).filter((m) => m !== null);
      const middle = there.length > 0 ? (Math.min(...there) + Math.max(...there)) / 2 : 60;
      frame.scrollTop = (highest - middle) * H - frame.clientHeight / 2;
    });
    draw();
    label(0);
    const box = el('div', 'lens-roll');
    box.append(bar, frame);
    return box;
  };

  const paintGrid = (l: ArrayLayout, palette: Choice[], path: Path): HTMLElement => {
    const numeric = typeof palette[0].value === 'number';
    const twoD = !isLeaf(l.of);
    if (twoD && leafCount(l) > PAGE_LEAVES) return board(l as ArrayLayout & { of: ArrayLayout }, palette, path);
    const box = el('div', 'lens-paint');
    const brushes = brushesOf(palette, path);
    const pictured = palette.some((c) => c.picture);
    const byValue = new Map(palette.map((c) => [String(c.value), c]));
    const pictures = new Map<string, HTMLCanvasElement>();
    const pictureOf = (c: Choice) => {
      let p = pictures.get(String(c.value));
      if (!p) pictures.set(String(c.value), (p = c.picture!()));
      return p;
    };
    const inner = twoD ? (l.of as ArrayLayout).array : l.array;
    const grid = el('div', pictured ? 'lens-grid pictured' : 'lens-grid');
    grid.style.gridTemplateColumns = `repeat(${inner}, minmax(0, 1fr))`;
    grid.style.maxWidth = `${inner * (pictured || palette.some((c) => c.rgb) ? 40 : 34)}px`;
    let painting = false;
    const cell = (p: Path) => {
      const c = el('button', 'lens-cell');
      c.type = 'button';
      c.dataset.path = p.join('.');
      const draw = () => {
        const v = valueAt(current, p);
        const choice = byValue.get(String(v));
        paint(c, choice, numeric);
        if (choice?.picture) c.replaceChildren(copyOf(pictureOf(choice), 'lens-picture'));
        else c.textContent = choice ? choice.short : '?';
        c.title = `${p.join('.')}: ${v}`;
        c.classList.toggle('changed', changedAt(p));
      };
      const apply = () => {
        const v = palette[brushes.chosen()].value;
        if (valueAt(current, p) === v) return;
        update(p, v);
        draw();
      };
      c.onpointerdown = (e) => {
        e.preventDefault();
        painting = true;
        c.releasePointerCapture?.(e.pointerId);
        apply();
      };
      c.onpointerenter = () => painting && apply();
      c.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          apply();
        }
      };
      draw();
      return c;
    };
    const stop = () => (painting = false);
    grid.onpointerup = stop;
    grid.onpointerleave = stop;
    if (twoD) for (let r = 0; r < l.array; r++) for (let k = 0; k < inner; k++) grid.append(cell([...path, r, k]));
    else for (let k = 0; k < l.array; k++) grid.append(cell([...path, k]));
    box.append(brushes.box, grid);
    return box;
  };

  root.append(node(lens.view, []));
  return root;
}
