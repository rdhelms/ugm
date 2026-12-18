// The editor of a lens's value, built from the lens's layout alone (lens.ts), so that it is the same for every lens
// of every machine:
//   - an array whose elements are numbers or symbols with few possible values (an enum's symbols, a number of at
//     most PAINT_BITS bits, or any number of a lens that `indexes` another), or an array of such arrays, is a grid that
//     the person paints with one chosen value;
//   - an array of such arrays of arrays (such as a sheet of tiles, or a set of levels) is a sheet: a small picture of
//     every element, and the grid of the element chosen;
//   - a colour (`rgb`) is a colour field, and an array of colours a row of them;
//   - any other number is a field: decimal up to 16 bits, hexadecimal above;
//   - a record is its named fields, an array of anything else is its numbered elements;
//   - an array with more than PAGE_LEAVES numbers in it shows a page of its elements at a time.
// A lens that `indexes` another draws each number as the element it picks: a colour, or a picture drawn the same way;
// the numbers of a lens that indexes none are drawn in the colours the editor paints them with.
// A lens that is `one_per` another shows each of its elements beside a picture of that lens's element.
// Each change is reported with the path of the number or symbol changed (lens.ts `Path`).

import { valueAt, withValueAt, type Layout, type Lens, type Path, type Value } from '../src/lens.ts';

const PAINT_BITS = 4;
const PAGE_LEAVES = 1024;

// Another lens of the same machine and the value it shows now, for `indexes` and `one_per`.
export type Related = (name: string) => { lens: Lens; value: Value } | null;

type Choice = { value: Value; label: string; colour: number; short: string; picture: (() => HTMLCanvasElement) | null; rgb: string | null };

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
const isLeaf = (l: Layout): boolean => isNumber(l) || 'enum' in l || 'rgb' in l || 'text' in l;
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
// value chosen to paint each grid with. `related` gives the other lenses that `indexes` and `one_per` name.
export function lensView(lens: Lens, value: Value, base: Value, set: (path: Path, v: Value) => void, pages: Map<string, number>, related: Related = () => null): HTMLElement {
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
    if ('array' in l && isGrid(l.of) && paintable(l.of)) return sheet(l, path);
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
        b.replaceChildren(pic ? copyOf(pic, 'lens-picture') : el('span', 'lens-index', String(i)), el('span', 'lens-thumb-label', String(i)));
        b.classList.toggle('changed', changedAt([...path, i]));
      };
      draw();
      b.onclick = () => choose(i);
      return { b, draw };
    });
    const choose = (i: number) => {
      pages.set(key, i);
      thumbs.forEach((t, k) => t.b.setAttribute('aria-checked', String(k === i)));
      editor.replaceChildren(el('p', 'lens-chosen-title', `${lens.name} ${i}`), paintGrid(l.of as ArrayLayout, paintable(l.of)!, [...path, i]));
    };
    changeHooks.push((p) => {
      const at = p.slice(0, path.length);
      if (JSON.stringify(at) === JSON.stringify(path) && typeof p[path.length] === 'number') thumbs[p[path.length] as number]?.draw();
    });
    strip.append(...thumbs.map((t) => t.b));
    choose(Math.min(l.array - 1, pages.get(key) ?? 0));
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

  const paintGrid = (l: ArrayLayout, palette: Choice[], path: Path): HTMLElement => {
    const numeric = typeof palette[0].value === 'number';
    const twoD = !isLeaf(l.of);
    const box = el('div', 'lens-paint');
    const brushes = el('div', 'lens-palette');
    brushes.setAttribute('role', 'radiogroup');
    brushes.setAttribute('aria-label', 'Paint with');
    const brushKey = `${JSON.stringify(path.filter((p) => typeof p === 'string'))} brush`;
    let brush = Math.min(palette.length - 1, pages.get(brushKey) ?? (numeric && palette.length > 1 ? 1 : 0));
    const pictured = palette.some((c) => c.picture);
    const brushButtons = palette.map((c, i) => {
      const b = el('button', c.picture || c.rgb ? 'lens-brush pictured' : 'lens-brush');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.value = String(c.value);
      b.title = c.label;
      const sw = el('span', 'lens-swatch');
      paint(sw, c, numeric);
      if (c.picture) sw.append(copyOf(c.picture(), 'lens-picture'));
      b.append(sw, el('span', 'lens-brush-label', c.label));
      b.onclick = () => {
        brush = i;
        pages.set(brushKey, i);
        brushButtons.forEach((x, k) => x.setAttribute('aria-checked', String(k === i)));
      };
      b.setAttribute('aria-checked', String(i === brush));
      return b;
    });
    brushes.append(...brushButtons);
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
        const v = palette[brush].value;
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
    if (twoD) {
      return paged(l, path, (from, to) => {
        const g = grid.cloneNode(false) as HTMLElement;
        g.style.gridTemplateColumns = grid.style.gridTemplateColumns;
        g.style.maxWidth = grid.style.maxWidth;
        g.onpointerup = stop;
        g.onpointerleave = stop;
        for (let r = from; r < to; r++) for (let k = 0; k < inner; k++) g.append(cell([...path, r, k]));
        box.replaceChildren(brushes, g);
        return box;
      });
    }
    for (let k = 0; k < l.array; k++) grid.append(cell([...path, k]));
    box.append(brushes, grid);
    return box;
  };

  root.append(node(lens.view, []));
  return root;
}
