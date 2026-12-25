// The glass of a game's display (machines/glass), whose segments have a shape each, made from drawings of it in
// SVG (W3C, Scalable Vector Graphics 1.1): shapes under a title "a.b.c" or "a.b" are the segment that the chip drives by those
// numbers, shapes without a title are always seen, and shapes under any other title never.
//
// Of SVG are drawn what such drawings use: groups, paths, rectangles, circles, ellipses, lines, polylines and polygons, with
// transforms, a colour, an opacity and a stroke; the stroke's joints are round, and a gradient is its stops' mean colour.
//
// The glass, in bytes:
//   0     the dots of a row and the rows, two bytes each, the low byte first
//   8     1023 inks, 8 bytes each: the number of the segment, the low byte first, red, green, blue. The ink n is at 8n, and 0 is none
//   8192  the dots, row after row, 8 bytes each: red, green and blue where no segment is on, and then twice an ink's low byte and how
//         much of the dot it covers, of 255, the second over the first; bits 0 and 1 of the last byte are the first ink's high
//         bits, and bits 4 and 5 the second's

const DOTS = 8192;

export type Drawing = { svg: Uint8Array; x: number; y: number; width: number; height: number }; // its place, in dots
// What lies on a part of the glass: a film through which its dots are seen, which takes away of their colours, or, with `covers`, print.
export type Coat = { red: number; green: number; blue: number; covers: boolean; x: number; y: number; width: number; height: number };
type Matrix = [number, number, number, number, number, number];
type Colour = [red: number, green: number, blue: number];
type Look = { matrix: Matrix; fill: string; stroke: string; opacity: number; fillOpacity: number; strokeOpacity: number; strokeWidth: number; evenOdd: boolean; title: string; seen: boolean };
type Shape = { look: Look; lines: [number, number][][]; closed: boolean[] }; // in dots

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const numbers = (text: string): number[] => (text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

function transform(text: string): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, given] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = numbers(given);
    const turn = (degrees: number): Matrix => { const a = (degrees * Math.PI) / 180; return [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]; };
    if (name === 'matrix') m = times(m, v as Matrix);
    else if (name === 'translate') m = times(m, [1, 0, 0, 1, v[0], v[1] ?? 0]);
    else if (name === 'scale') m = times(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (name === 'rotate') m = times(times(times(m, [1, 0, 0, 1, v[1] ?? 0, v[2] ?? 0]), turn(v[0])), [1, 0, 0, 1, -(v[1] ?? 0), -(v[2] ?? 0)]);
    else if (name === 'skewX') m = times(m, [1, 0, Math.tan((v[0] * Math.PI) / 180), 1, 0, 0]);
    else if (name === 'skewY') m = times(m, [1, Math.tan((v[0] * Math.PI) / 180), 0, 1, 0, 0]);
  }
  return m;
}

const NAMED: Record<string, Colour> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], lime: [0, 255, 0], green: [0, 128, 0], blue: [0, 0, 255], yellow: [255, 255, 0], cyan: [0, 255, 255], aqua: [0, 255, 255],
  magenta: [255, 0, 255], fuchsia: [255, 0, 255], gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192], maroon: [128, 0, 0], olive: [128, 128, 0], navy: [0, 0, 128],
  purple: [128, 0, 128], teal: [0, 128, 128], orange: [255, 165, 0],
};
function colourOf(text: string, gradients: Map<string, { to: string; stops: Colour[] }>): Colour {
  const t = text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})/.exec(t)?.[1];
  if (hex) return [0, 1, 2].map((k) => (hex.length === 3 ? 17 * parseInt(hex[k], 16) : parseInt(hex.slice(2 * k, 2 * k + 2), 16))) as Colour;
  if (t.startsWith('rgb')) return numbers(t).slice(0, 3).map((v) => Math.min(255, Math.round(t.includes('%') ? v * 2.55 : v))) as Colour;
  const link = /^url\(\s*['"]?#([^)'"]*)/.exec(text.trim())?.[1];
  if (link !== undefined) {
    let g = gradients.get(link);
    for (let n = 0; g && g.stops.length === 0 && n < 8; n++) g = gradients.get(g.to);
    if (g && g.stops.length > 0) return [0, 1, 2].map((k) => Math.round(g.stops.reduce((sum, c) => sum + c[k], 0) / g.stops.length)) as Colour;
  }
  return NAMED[t] ?? [0, 0, 0];
}

// The lines of a path's data, whose curves are cut into as many lines as `fine` says for their length.
function pathLines(data: string, fine: number): { lines: [number, number][][]; closed: boolean[] } {
  const lines: [number, number][][] = [];
  const closed: boolean[] = [];
  let at = 0;
  let [x, y, startX, startY, controlX, controlY] = [0, 0, 0, 0, 0, 0];
  let before = '';
  const space = (): void => { while (at < data.length && /[\s,]/.test(data[at])) at++; };
  const number = (): number => {
    space();
    const m = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/iy;
    m.lastIndex = at;
    const got = m.exec(data);
    if (!got) throw new Error(`a path has no number at ${at}`);
    at = m.lastIndex;
    return Number(got[0]);
  };
  const flag = (): boolean => { space(); return data[at++] === '1'; };
  const to = (px: number, py: number): void => { lines.at(-1)!.push([px, py]); [x, y] = [px, py]; };
  const curve = (x1: number, y1: number, x2: number, y2: number, px: number, py: number): void => {
    const [x0, y0] = [x, y];
    const length = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(px - x2, py - y2);
    const n = Math.min(96, Math.max(1, Math.ceil(Math.sqrt(length * fine) * 3)));
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      to(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * px, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * py);
    }
    [controlX, controlY] = [x2, y2];
  };
  // An arc of an ellipse, by its ends (the specification's F.6), as curves of at most a quarter turn.
  const arc = (a: number, b: number, degrees: number, large: boolean, sweep: boolean, px: number, py: number): void => {
    let [rx, ry] = [Math.abs(a), Math.abs(b)];
    if (rx === 0 || ry === 0 || (px === x && py === y)) { to(px, py); return; }
    const turn = (degrees * Math.PI) / 180, c = Math.cos(turn), s = Math.sin(turn);
    const [hx, hy] = [(x - px) / 2, (y - py) / 2];
    const [ux, uy] = [c * hx + s * hy, c * hy - s * hx];
    const grow = Math.sqrt(Math.max(1, (ux / rx) ** 2 + (uy / ry) ** 2));
    rx *= grow; ry *= grow;
    const root = Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * uy) ** 2 + (ry * ux) ** 2) - 1)) * (large === sweep ? -1 : 1);
    const [qx, qy] = [(root * rx * uy) / ry, (-root * ry * ux) / rx];
    const [cx, cy] = [c * qx - s * qy + (x + px) / 2, s * qx + c * qy + (y + py) / 2];
    const from = Math.atan2((uy - qy) / ry, (ux - qx) / rx);
    let by = Math.atan2((-uy - qy) / ry, (-ux - qx) / rx) - from;
    if (sweep && by < 0) by += 2 * Math.PI;
    if (!sweep && by > 0) by -= 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-9));
    const k = (4 / 3) * Math.tan(by / n / 4);
    const place = (ex: number, ey: number): [number, number] => [cx + c * rx * ex - s * ry * ey, cy + s * rx * ex + c * ry * ey];
    for (let i = 0; i < n; i++) {
      const [t, u] = [from + (by * i) / n, from + (by * (i + 1)) / n];
      const end: [number, number] = i === n - 1 ? [px, py] : place(Math.cos(u), Math.sin(u));
      curve(...place(Math.cos(t) - k * Math.sin(t), Math.sin(t) + k * Math.cos(t)), ...place(Math.cos(u) + k * Math.sin(u), Math.sin(u) - k * Math.cos(u)), ...end);
    }
  };
  for (let command = ''; ;) {
    space();
    if (at >= data.length) break;
    if (/[a-z]/i.test(data[at])) command = data[at++];
    else if (command === '' || /z/i.test(command)) throw new Error('a path has a number where a command is due');
    const small = command === command.toLowerCase(), kind = command.toUpperCase();
    const [ox, oy] = small ? [x, y] : [0, 0];
    if (kind !== 'M' && lines.length === 0) throw new Error('a path does not begin with a move');
    if (kind !== 'M' && kind !== 'Z' && closed.at(-1)) { lines.push([[x, y]]); closed.push(false); [startX, startY] = [x, y]; }
    if (kind === 'M') {
      [x, y] = [ox + number(), oy + number()];
      [startX, startY] = [x, y];
      lines.push([[x, y]]);
      closed.push(false);
      command = small ? 'l' : 'L'; // what more numbers mean
    } else if (kind === 'Z') { closed[closed.length - 1] = true; [x, y] = [startX, startY]; }
    else if (kind === 'L') to(ox + number(), oy + number());
    else if (kind === 'H') to(ox + number(), y);
    else if (kind === 'V') to(x, oy + number());
    else if (kind === 'C') curve(ox + number(), oy + number(), ox + number(), oy + number(), ox + number(), oy + number());
    else if (kind === 'S') {
      const [rx, ry] = /[CS]/.test(before) ? [2 * x - controlX, 2 * y - controlY] : [x, y];
      curve(rx, ry, ox + number(), oy + number(), ox + number(), oy + number());
    } else if (kind === 'Q' || kind === 'T') {
      const [qx, qy] = kind === 'Q' ? [ox + number(), oy + number()] : /[QT]/.test(before) ? [2 * x - controlX, 2 * y - controlY] : [x, y];
      const [px, py] = [ox + number(), oy + number()];
      curve(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), px + (2 / 3) * (qx - px), py + (2 / 3) * (qy - py), px, py);
      [controlX, controlY] = [qx, qy];
    } else if (kind === 'A') arc(number(), number(), number(), flag(), flag(), ox + number(), oy + number());
    else throw new Error(`a path has the command ${command}`);
    before = kind;
  }
  return { lines, closed };
}

const UNITS: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
const length = (text: string | undefined, whole: number): number | null => {
  const m = /^\s*([-+.\de]+)\s*(px|pt|pc|mm|cm|in|%)?/i.exec(text ?? '');
  return m ? Number(m[1]) * (m[2] === '%' ? whole / 100 : UNITS[(m[2] ?? '').toLowerCase()]) : null;
};
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
const plain = (text: string): string => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, ten, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ten ? String.fromCodePoint(Number(ten)) : ENTITIES[name] ?? all));

// The shapes of a drawing, in its order, in dots of a picture that it fits in.
function shapesOf(svg: string, width: number, height: number): { shapes: Shape[]; gradients: Map<string, { to: string; stops: Colour[] }> } {
  const shapes: Shape[] = [];
  const gradients = new Map<string, { to: string; stops: Colour[] }>();
  let gradient: { to: string; stops: Colour[] } | null = null;
  const looks: Look[] = [{ matrix: [1, 0, 0, 1, 0, 0], fill: 'black', stroke: 'none', opacity: 1, fillOpacity: 1, strokeOpacity: 1, strokeWidth: 1, evenOdd: false, title: '', seen: true }];
  const open: string[] = [];
  let kept = 0; // how many elements deep in one whose content is not drawn
  let own: Shape | null = null; // the shape whose element is open, whose title may follow
  let view: Matrix = [1, 0, 0, 1, 0, 0];
  let fine = 1;
  const close = (name: string): void => {
    if (kept > 0) kept--;
    else if (name === 'g' || name === 'svg') looks.pop();
    if (/gradient$/i.test(name)) gradient = null;
  };
  for (const m of svg.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[!?][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const [, , ended, element, attributes, alone] = m;
    const words = m[1] ?? m[6];
    if (words !== undefined) {
      if (open.at(-1) === 'title' && kept === 0) {
        const title = plain(words).trim();
        if (title !== '') { if (own) own.look = { ...own.look, title }; else looks.at(-1)!.title = title; }
      }
      continue;
    }
    if (ended !== undefined) {
      const name = ended.replace(/^svg:/, '');
      if (open.at(-1) !== name) throw new Error(`the drawing ends ${name} where ${open.at(-1)} is open`);
      open.pop();
      close(name);
      if (name !== 'title') own = null;
      continue;
    }
    if (element === undefined) continue;
    const name = element.replace(/^svg:/, '');
    const a = new Map([...attributes.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((x) => [x[1], plain(x[2] ?? x[3])]));
    for (const rule of (a.get('style') ?? '').split(';')) { const [k, ...v] = rule.split(':'); if (v.length > 0) a.set(k.trim(), v.join(':').trim()); }
    if (alone === '') open.push(name);
    if (/^(linear|radial)Gradient$/.test(name)) gradients.set(a.get('id') ?? '', gradient = { to: (a.get('xlink:href') ?? a.get('href') ?? '').replace('#', ''), stops: [] });
    if (name === 'stop' && gradient) gradient.stops.push(colourOf(a.get('stop-color') ?? 'black', gradients));
    if (kept > 0 || /^(defs|symbol|clipPath|mask|pattern|marker|metadata|style)$/.test(name)) { if (alone === '') kept++; continue; }
    const was = looks.at(-1)!;
    const share = (k: string, old: number): number => { const v = a.get(k); return v === undefined || !/\d/.test(v) ? old : Math.min(1, Math.max(0, numbers(v)[0] / (v.includes('%') ? 100 : 1))); };
    const inherited = (k: string, old: string): string => { const v = a.get(k); return v === undefined || v === 'inherit' ? old : v; };
    const look: Look = {
      matrix: a.has('transform') ? times(was.matrix, transform(a.get('transform')!)) : was.matrix,
      fill: inherited('fill', was.fill), stroke: inherited('stroke', was.stroke), opacity: was.opacity * share('opacity', 1), fillOpacity: share('fill-opacity', was.fillOpacity), strokeOpacity: share('stroke-opacity', was.strokeOpacity),
      strokeWidth: length(a.get('stroke-width'), 0) ?? was.strokeWidth, evenOdd: inherited('fill-rule', was.evenOdd ? 'evenodd' : '') === 'evenodd', title: was.title, seen: was.seen && a.get('display') !== 'none',
    };
    if (name === 'svg' && looks.length === 1) {
      const box = numbers(a.get('viewBox') ?? '');
      const [w, h] = [length(a.get('width'), box[2] ?? 0) ?? box[2] ?? 0, length(a.get('height'), box[3] ?? 0) ?? box[3] ?? 0];
      const [bx, by, bw, bh] = box.length === 4 ? box : [0, 0, w, h];
      if (!(w > 0 && h > 0 && bw > 0 && bh > 0)) throw new Error('the drawing does not say its size');
      const inner = Math.min(w / bw, h / bh), outer = Math.min(width / w, height / h);
      view = [inner * outer, 0, 0, inner * outer, outer * ((w - bw * inner) / 2 - bx * inner), outer * ((h - bh * inner) / 2 - by * inner)];
      looks[0] = { ...looks[0], matrix: view };
      if (alone === '') looks.push({ ...look, matrix: view });
      continue;
    }
    if (name === 'g' || name === 'svg') { if (alone === '') looks.push(look); continue; }
    const v = (k: string): number => length(a.get(k), 0) ?? 0;
    const M = look.matrix;
    fine = Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2]));
    let data: string | null = null;
    const round = (cx: number, cy: number, rx: number, ry: number): string => `M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z`;
    if (name === 'path') data = a.get('d') ?? '';
    else if (name === 'rect') {
      const [x, y, w, h] = [v('x'), v('y'), v('width'), v('height')];
      const rx = Math.min(w / 2, length(a.get('rx') ?? a.get('ry'), 0) ?? 0), ry = Math.min(h / 2, length(a.get('ry') ?? a.get('rx'), 0) ?? 0);
      if (w > 0 && h > 0) data = rx > 0 && ry > 0
        ? `M${x + rx} ${y}h${w - 2 * rx}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${h - 2 * ry}a${rx} ${ry} 0 0 1 ${-rx} ${ry}h${2 * rx - w}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}v${2 * ry - h}a${rx} ${ry} 0 0 1 ${rx} ${-ry}z`
        : `M${x} ${y}h${w}v${h}h${-w}z`;
    } else if (name === 'circle') { if (v('r') > 0) data = round(v('cx'), v('cy'), v('r'), v('r')); }
    else if (name === 'ellipse') { if (v('rx') > 0 && v('ry') > 0) data = round(v('cx'), v('cy'), v('rx'), v('ry')); }
    else if (name === 'line') data = `M${v('x1')} ${v('y1')}L${v('x2')} ${v('y2')}`;
    else if (name === 'polyline' || name === 'polygon') { const p = a.get('points') ?? ''; if (numbers(p).length >= 4) data = `M${p}${name === 'polygon' ? 'Z' : ''}`; }
    if (data === null) continue;
    const { lines, closed } = pathLines(data, fine);
    const shape: Shape = { look, closed, lines: lines.map((l) => l.map(([x, y]): [number, number] => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]])) };
    shapes.push(shape);
    if (alone === '') own = shape;
  }
  return { shapes, gradients };
}

// How much of each dot of a picture closed lines cover, given dot by dot, from 0 to 1: a dot has FINE rows, each with the exact part of
// its width that is within.
const FINE = 5;
function cover(lines: [number, number][][], evenOdd: boolean, width: number, height: number, put: (x: number, y: number, share: number) => void): void {
  const edges = lines.flatMap((l) => l.map((p, i) => [p, l[(i + 1) % l.length]] as const).filter(([p, q]) => p[1] !== q[1])).map(([p, q]) => (p[1] < q[1] ? { from: p, to: q, way: 1 } : { from: q, to: p, way: -1 }));
  if (edges.length === 0) return;
  const rows = Array.from({ length: height }, (): typeof edges => []);
  for (const e of edges) for (let y = Math.max(0, Math.floor(e.from[1])); y < Math.min(height, Math.ceil(e.to[1])); y++) rows[y].push(e);
  const share = new Float64Array(width);
  rows.forEach((near, y) => {
    if (near.length === 0) return;
    let [left, right] = [width, -1];
    for (let k = 0; k < FINE; k++) {
      const at = y + (k + 0.5) / FINE;
      const crossed = near.filter((e) => e.from[1] <= at && at < e.to[1]).map((e) => ({ x: e.from[0] + ((at - e.from[1]) * (e.to[0] - e.from[0])) / (e.to[1] - e.from[1]), way: e.way })).sort((a, b) => a.x - b.x);
      let winding = 0;
      crossed.forEach((c, i) => {
        winding += c.way;
        const next = crossed[i + 1];
        if (!next || (evenOdd ? i % 2 === 1 : winding === 0)) return;
        const [a, b] = [Math.max(0, c.x), Math.min(width, next.x)];
        if (a >= b) return;
        const [first, last] = [Math.floor(a), Math.min(width - 1, Math.floor(b))];
        for (let x = first; x <= last; x++) share[x] += (Math.min(b, x + 1) - Math.max(a, x)) / FINE;
        left = Math.min(left, first);
        right = Math.max(right, last);
      });
    }
    for (let x = left; x <= right; x++) { if (share[x] > 0) put(x, y, Math.min(1, share[x])); share[x] = 0; }
  });
}

// The closed outlines of the strokes along lines: a box for each line and a circle at each of its ends, all turned one way.
function strokes(s: Shape): [number, number][][] {
  const m = s.look.matrix;
  const r = (s.look.strokeWidth * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))) / 2;
  const n = Math.min(32, Math.max(8, Math.ceil(4 * Math.sqrt(r)) * 2));
  return s.lines.flatMap((l, i) => {
    const points = s.closed[i] ? [...l, l[0]] : l;
    return points.flatMap(([x, y], k): [number, number][][] => {
      const circle = Array.from({ length: n }, (_, a): [number, number] => [x + r * Math.cos((2 * Math.PI * a) / n), y + r * Math.sin((2 * Math.PI * a) / n)]);
      if (k + 1 >= points.length) return s.closed[i] || points.length === 1 ? [] : [circle];
      const [px, py] = points[k + 1], d = Math.hypot(px - x, py - y);
      if (d === 0) return [];
      const [nx, ny] = [(-(py - y) * r) / d, ((px - x) * r) / d];
      return [circle, [[x - nx, y - ny], [px - nx, py - ny], [px + nx, py + ny], [x + nx, y + ny]]];
    });
  });
}

// `number`: what a, b and c of a title count in the number of its segment.
export function glassOf(drawings: Drawing[], columns: number, rows: number, number: number[], coats: Coat[] = []): Uint8Array {
  const glass = new Uint8Array(DOTS + 8 * columns * rows);
  glass.set([columns & 255, columns >> 8, rows & 255, rows >> 8]);
  const on = (c: Coat, x: number, y: number): boolean => x >= c.x && x < c.x + c.width && y >= c.y && y < c.y + c.height;
  // The colour of all the films over each dot, by its place in a list.
  const films: Colour[] = [[255, 255, 255]];
  const film = new Uint8Array(columns * rows);
  for (const c of coats.filter((x) => !x.covers)) {
    const by = new Map<number, number>();
    for (let y = c.y; y < Math.min(rows, c.y + c.height); y++) for (let x = c.x; x < Math.min(columns, c.x + c.width); x++) {
      const was = film[y * columns + x];
      if (!by.has(was)) by.set(was, films.push([c.red, c.green, c.blue].map((v, k) => (v * films[was][k]) / 255) as Colour) - 1);
      film[y * columns + x] = by.get(was)!;
    }
  }
  const inks = new Map<string, number>();
  for (const { svg, x: left, y: top, width, height } of drawings) {
    const { shapes, gradients } = shapesOf(new TextDecoder().decode(svg), width, height);
    for (const s of shapes) {
      const segment = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(s.look.title)?.slice(1).map((v) => Number(v ?? 0));
      if (!s.look.seen || (s.look.title !== '' && !segment)) continue;
      const place = segment?.reduce((sum, v, k) => sum + v * number[k], 0);
      const paint = (what: string, opacity: number, lines: [number, number][][], evenOdd: boolean): void => {
        const share = opacity * s.look.opacity;
        if (what === 'none' || what === 'transparent' || share === 0) return;
        const own = colourOf(what, gradients);
        const seen = films.map((f) => own.map((v, k) => Math.round((v * f[k]) / 255)));
        const inkOf: number[] = []; // by the film
        cover(lines, evenOdd, width, height, (x, y, part) => {
          if (left + x >= columns || top + y >= rows) return;
          const at = (top + y) * columns + left + x;
          const dot = DOTS + 8 * at;
          const colour = seen[film[at]];
          const by = part * share;
          if (place === undefined) { for (let k = 0; k < 3; k++) glass[dot + k] = Math.round(glass[dot + k] * (1 - by) + colour[k] * by); return; }
          let ink = inkOf[film[at]];
          if (ink === undefined) {
            const row = [place & 255, place >> 8, ...colour];
            ink = inkOf[film[at]] = inks.get(row.join()) ?? inks.size + 1;
            if (ink > 1023 || place > 511) throw new Error('the drawing has more segments and colours than a glass can hold');
            inks.set(row.join(), ink);
            glass.set(row, 8 * ink);
          }
          const high = glass[dot + 7];
          let [one, two] = [{ ink: glass[dot + 3] | (high & 3) << 8, by: glass[dot + 4] }, { ink: glass[dot + 5] | (high & 0x30) << 4, by: glass[dot + 6] }];
          const covered = Math.round(255 * by);
          const same = one.ink === ink || one.ink === 0 ? one : two.ink === ink || two.ink === 0 ? two : null;
          if (same) { same.ink = ink; same.by = Math.min(255, Math.round(255 - ((255 - same.by) * (255 - covered)) / 255)); }
          // A third ink takes the place of the one that covers least.
          else if (Math.min(one.by, two.by) < covered) [one, two] = [one.by < two.by ? two : one, { ink, by: covered }];
          glass.set([one.ink & 255, one.by, two.ink & 255, two.by, one.ink >> 8 | (two.ink >> 8) << 4], dot + 3);
        });
      };
      paint(s.look.fill, s.look.fillOpacity, s.lines, s.look.evenOdd);
      if (s.look.stroke !== 'none' && s.look.strokeWidth > 0) paint(s.look.stroke, s.look.strokeOpacity, strokes(s), false);
    }
  }
  for (const c of coats.filter((x) => x.covers)) {
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) if (on(c, x, y)) glass.set([c.red, c.green, c.blue, 0, 0, 0, 0, 0], DOTS + 8 * (y * columns + x));
  }
  return glass;
}
