// The editor of a lens's value, built from the lens's layout alone (lens.ts), so that it is the same for every lens
// of every machine:
//   - an array whose elements are numbers or symbols with few possible values (an enum's symbols, or a number of at
//     most PAINT_BITS bits), or an array of such arrays, is a grid that the person paints with one chosen value;
//   - any other number is a field: decimal up to 16 bits, hexadecimal above;
//   - a record is its named fields, an array of anything else is its numbered elements;
//   - an array with more than PAGE_LEAVES numbers in it shows a page of its elements at a time.
// Each change is reported with the path of the number or symbol changed (lens.ts `Path`).

import { valueAt, withValueAt, type Layout, type Lens, type Path, type Value } from '../src/lens.ts';

const PAINT_BITS = 4;
const PAGE_LEAVES = 1024;

type Choice = { value: Value; label: string; colour: number; short: string };

// The shortest beginning of each label that no other label begins with (the whole label when there is none).
function shortLabels(labels: string[]): string[] {
  return labels.map((l) => {
    for (let n = 1; n < l.length; n++) if (!labels.some((o) => o !== l && o.startsWith(l.slice(0, n)))) return l.slice(0, n);
    return l;
  });
}
type NumberLayout = { uint: number } | { bits: number[] };

const width = (l: NumberLayout): number => ('uint' in l ? l.uint : l.bits.length);
const isNumber = (l: Layout): l is NumberLayout => 'uint' in l || 'bits' in l;
const isLeaf = (l: Layout): boolean => isNumber(l) || 'enum' in l;
const leafCount = (l: Layout): number =>
  isLeaf(l) ? 1 : 'array' in l ? l.array * leafCount(l.of) : 'record' in l ? l.record.reduce((n, f) => n + leafCount(f.of), 0) : 1;

// The values a person paints a leaf with, or null when the leaf has too many possible values to paint.
function choices(l: Layout): Choice[] | null {
  if ('enum' in l) {
    const named = Object.entries(l.names).sort(([a], [b]) => Number(a) - Number(b));
    const short = shortLabels(named.map(([, sym]) => sym));
    return named.map(([, sym], i) => ({ value: sym, label: sym, colour: i, short: short[i] }));
  }
  if (isNumber(l) && width(l) <= PAINT_BITS) return Array.from({ length: 2 ** width(l) }, (_, v) => ({ value: v, label: String(v), colour: v, short: '' }));
  return null;
}

// A paintable grid's layout: an array of paintable leaves, or an array of arrays of them.
function paintable(l: Layout): Choice[] | null {
  if (!('array' in l)) return null;
  if (isLeaf(l.of)) return choices(l.of);
  if ('array' in l.of && isLeaf(l.of.of)) return choices(l.of.of);
  return null;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};

// The colour of the k-th value of a palette, spread around the hue circle; value 0 of a number is the darkest.
function paint(e: HTMLElement, choice: Choice | undefined, numeric: boolean): void {
  if (!choice) {
    e.style.background = '';
    return;
  }
  e.style.background = numeric && choice.colour === 0 ? 'var(--surface-2)' : `hsl(${(choice.colour * 137.508 + 210) % 360} 62% ${numeric ? 50 : 56}%)`;
}

// Renders an editor of `value`, the value that `lens` shows; `base` is the value before any edit, and parts that
// differ from it are marked. `set` is called with the path and new value of each number or symbol the person changes.
// `pages` keeps, between renderings, the page shown of each paged array and the value chosen to paint each grid with.
export function lensView(lens: Lens, value: Value, base: Value, set: (path: Path, v: Value) => void, pages: Map<string, number>): HTMLElement {
  let current = value;
  const root = el('div', 'lens-view');
  const changedAt = (path: Path) => JSON.stringify(valueAt(current, path)) !== JSON.stringify(valueAt(base, path));
  const update = (path: Path, v: Value) => {
    set(path, v);
    current = withValueAt(current, path, v);
  };

  const node = (l: Layout, path: Path): HTMLElement => {
    const grid = paintable(l);
    if (grid) return paintGrid(l as Extract<Layout, { array: number }>, grid, path);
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
  const paged = (l: Extract<Layout, { array: number }>, path: Path, draw: (from: number, to: number) => HTMLElement): HTMLElement => {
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

  const list = (l: Extract<Layout, { array: number }>, path: Path): HTMLElement =>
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

  const paintGrid = (l: Extract<Layout, { array: number }>, palette: Choice[], path: Path): HTMLElement => {
    const numeric = typeof palette[0].value === 'number';
    const twoD = !isLeaf(l.of);
    const box = el('div', 'lens-paint');
    const brushes = el('div', 'lens-palette');
    brushes.setAttribute('role', 'radiogroup');
    brushes.setAttribute('aria-label', 'Paint with');
    const brushKey = `${JSON.stringify(path)} brush`;
    let brush = pages.get(brushKey) ?? (numeric && palette.length > 1 ? 1 : 0);
    const brushButtons = palette.map((c, i) => {
      const b = el('button', 'lens-brush');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.value = String(c.value);
      const sw = el('span', 'lens-swatch');
      paint(sw, c, numeric);
      b.append(sw, el('span', '', c.label));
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
    const inner = twoD ? (l.of as Extract<Layout, { array: number }>).array : l.array;
    const grid = el('div', 'lens-grid');
    grid.style.gridTemplateColumns = `repeat(${inner}, minmax(0, 1fr))`;
    grid.style.maxWidth = `${inner * 34}px`;
    let painting = false;
    const cell = (p: Path) => {
      const c = el('button', 'lens-cell');
      c.type = 'button';
      c.dataset.path = p.join('.');
      const draw = () => {
        const v = valueAt(current, p);
        const choice = byValue.get(String(v));
        paint(c, choice, numeric);
        c.textContent = choice ? choice.short : '?';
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
