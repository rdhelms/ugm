// Drawing a graph of parts and connections as inline SVG: the one visual language of every diagram on the site, the
// machines' (diagram.ts) and UGM's own. The layout is computed, never given: nodes are put in ranks along the flow
// of their connections (what the host supplies first, what the host shows last), the nodes of each rank are ordered
// to keep connections short and uncrossed, and connections that pass ranks are routed between the nodes. The
// drawing is a pure function of the graph and the direction of flow, and is styled only by classes (web/style.css),
// so that it follows the light and dark appearance.

export type GraphNode = {
  id: string;
  kind: 'part' | 'memory' | 'host' | 'outside' | 'stage' | 'group';
  title: string;
  detail: string; // a second line, such as the component's name or a memory's size
  tip: string; // what a person reads on pointing at it
  side?: 'in' | 'out'; // drawn first or last in the flow
  icon?: string; // a host kind: video, audio, pads, keyboard, places, pointers, time, media, save, clock
  href?: string; // the id of the page's section about it
  inner?: number; // the number of parts inside it
  path?: string; // the instance or memory path it draws, for a live view
  children?: GraphNode[]; // for a group: the nodes drawn inside it, in a row across the flow
};
export type GraphEdge = { from: string; to: string; both: boolean; tip: string };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[]; note: string };

export type Flow = 'across' | 'down'; // left to right, or top to bottom

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const CHAR = 7.4; // the width of an average character of a title, in px at 13px
const MONO = 6.7; // of a detail, at 11px
const PAD = 14;
const CHILD_GAP = 8;

type Size = { w: number; h: number };
// Boxes are narrower when the flow runs down, for narrow screens, and their titles take up to three lines.
const widthOf = (n: GraphNode, flow: Flow): number => (flow === 'down' ? (n.kind === 'stage' ? 150 : 118) : n.kind === 'stage' ? 196 : n.kind === 'memory' ? 150 : 164);
const most = (flow: Flow): number => (flow === 'down' ? 3 : 2);
const HEAD = 52; // the height of a group's title and detail

// The grid in which a group's children are drawn: every cell the size of its largest child, at most two columns
// when the flow runs down (so that it fits a narrow screen), one column for up to four children otherwise, and about
// half as many columns as rows beyond that.
function gridOf(n: GraphNode, flow: Flow): { cols: number; rows: number; cell: Size } {
  const kids = (n.children ?? []).map((c) => sizeOf(c, flow));
  const count = kids.length;
  const cols = count === 0 ? 0 : flow === 'down' ? Math.min(2, count) : count <= 4 ? 1 : Math.ceil(Math.sqrt(count / 2));
  return { cols, rows: cols === 0 ? 0 : Math.ceil(count / cols), cell: { w: Math.max(0, ...kids.map((k) => k.w)), h: Math.max(0, ...kids.map((k) => k.h)) } };
}

// A title broken into at most two lines of at most `max` characters, the last shortened with an ellipsis.
export function lines(text: string, max: number, most = 2): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    if (line === '') line = w;
    else if (line.length + 1 + w.length <= max) line += ` ${w}`;
    else { out.push(line); line = w; }
  }
  if (line) out.push(line);
  if (out.length > most) out.splice(most - 1, out.length - most + 1, out.slice(most - 1).join(' '));
  return out.map((l) => (l.length > max ? `${l.slice(0, max - 1)}…` : l));
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
// A detail made of parts joined by " · " keeps only as many of its last parts as fit, then is shortened.
const fit = (text: string, max: number): string => {
  const parts = text.split(' · ');
  while (parts.length > 1 && parts.join(' · ').length > max) parts.shift();
  return clip(parts.join(' · '), max);
};

function sizeOf(n: GraphNode, flow: Flow): Size {
  if (n.kind === 'group') {
    const g = gridOf(n, flow);
    return { w: Math.max(176, g.cols * g.cell.w + CHILD_GAP * (g.cols - 1) + 2 * PAD), h: HEAD + g.rows * g.cell.h + CHILD_GAP * Math.max(0, g.rows - 1) + PAD };
  }
  if (n.kind === 'host') return { w: flow === 'down' ? 108 : 132, h: 44 };
  const w = widthOf(n, flow);
  const t = lines(n.title, Math.floor((w - 2 * PAD) / CHAR), most(flow)).length;
  return { w, h: 22 + t * 17 + (n.detail ? 16 : 0) + (n.kind === 'stage' ? 4 : 0) };
}

type Placed = { node: GraphNode | null; x: number; y: number; w: number; h: number; rank: number };

// Ranks along the flow: each connection points to a later rank, except the connections that close a cycle.
function ranks(graph: Graph): Map<string, number> {
  const ids = graph.nodes.map((n) => n.id);
  const out = new Map<string, string[]>(ids.map((i) => [i, []]));
  const adj = new Map<string, string[]>(ids.map((i) => [i, []]));
  for (const e of graph.edges) {
    out.get(e.from)!.push(e.to);
    adj.get(e.from)!.push(e.to);
    adj.get(e.to)!.push(e.from);
    if (e.both) out.get(e.to)!.push(e.from);
  }
  // A node's rank is its distance from what the host supplies (from the nodes that nothing feeds, when the host
  // supplies nothing), following each connection in its direction and a two-way connection either way.
  const node = new Map(graph.nodes.map((n) => [n.id, n]));
  const fed = new Set(graph.edges.flatMap((e) => (e.both ? [] : [e.to])));
  let start = graph.nodes.filter((n) => n.side === 'in').map((n) => n.id);
  if (start.length === 0) start = ids.filter((i) => !fed.has(i)).slice(0, 1);
  if (start.length === 0) start = ids.slice(0, 1);
  const rank = new Map<string, number>();
  const queue = [...start];
  for (const s of start) rank.set(s, 0);
  while (queue.length > 0) {
    const v = queue.shift()!;
    for (const w of out.get(v)!) {
      if (rank.has(w) || node.get(w)!.side === 'in') continue;
      rank.set(w, rank.get(v)! + 1);
      queue.push(w);
    }
    if (queue.length === 0) {
      const rest = ids.find((i) => !rank.has(i) && node.get(i)!.side !== 'in');
      if (rest !== undefined) {
        const near = adj.get(rest)!.filter((x) => rank.has(x)).map((x) => rank.get(x)!);
        rank.set(rest, near.length ? Math.max(...near) + 1 : 0);
        queue.push(rest);
      }
    }
  }
  for (const i of ids) if (!rank.has(i)) rank.set(i, 0);
  const inner = graph.nodes.filter((n) => !n.side).map((n) => rank.get(n.id)!);
  const ins = graph.nodes.some((n) => n.side === 'in');
  const shift = ins ? 1 - Math.min(1, ...inner) : -Math.min(0, ...inner);
  for (const n of graph.nodes) if (!n.side) rank.set(n.id, rank.get(n.id)! + shift);
  const last = Math.max(0, ...graph.nodes.filter((n) => !n.side).map((n) => rank.get(n.id)!)) + 1;
  for (const n of graph.nodes) {
    if (n.side === 'in') rank.set(n.id, 0);
    if (n.side === 'out') rank.set(n.id, last);
  }
  // Close the gaps that pinning left.
  const used = [...new Set(rank.values())].sort((a, b) => a - b);
  for (const [k, v] of rank) rank.set(k, used.indexOf(v));
  return rank;
}

export type Layout = { width: number; height: number; placed: Placed[]; routes: { edge: GraphEdge; points: [number, number][]; flip: boolean; d: string }[] };

export function layout(graph: Graph, flow: Flow): Layout {
  const rank = ranks(graph);
  const sizes = new Map(graph.nodes.map((n) => [n.id, sizeOf(n, flow)]));
  const nRanks = Math.max(0, ...rank.values()) + 1;
  // Each connection that passes ranks goes through one waypoint in each rank it passes.
  type Slot = { id: string; node: GraphNode | null };
  const columns: Slot[][] = Array.from({ length: nRanks }, () => []);
  for (const n of graph.nodes) columns[rank.get(n.id)!].push({ id: n.id, node: n });
  const chains: { edge: GraphEdge; ids: string[]; flip: boolean }[] = [];
  graph.edges.forEach((e, k) => {
    let [a, b] = [e.from, e.to];
    const flip = rank.get(a)! > rank.get(b)!;
    if (flip) [a, b] = [b, a];
    const ids = [a];
    for (let r = rank.get(a)! + 1; r < rank.get(b)!; r++) {
      const id = `\u0000${k}.${r}`;
      columns[r].push({ id, node: null });
      ids.push(id);
    }
    ids.push(b);
    chains.push({ edge: e, ids, flip });
  });
  const neighbours = new Map<string, string[]>();
  const near = (a: string, b: string) => {
    if (!neighbours.has(a)) neighbours.set(a, []);
    neighbours.get(a)!.push(b);
  };
  for (const c of chains) for (let i = 0; i + 1 < c.ids.length; i++) { near(c.ids[i], c.ids[i + 1]); near(c.ids[i + 1], c.ids[i]); }
  // Order each rank by the mean position of its neighbours in the ranks beside it, sweeping both ways.
  const position = new Map<string, number>();
  const number = () => columns.forEach((col) => col.forEach((s, i) => position.set(s.id, i)));
  number();
  const rankOf = (id: string) => columns.findIndex((col) => col.some((s) => s.id === id));
  for (let sweep = 0; sweep < 8; sweep++) {
    const forward = sweep % 2 === 0;
    for (let r = forward ? 1 : nRanks - 2; forward ? r < nRanks : r >= 0; r += forward ? 1 : -1) {
      const side = forward ? r - 1 : r + 1;
      const key = (s: Slot) => {
        const ns = (neighbours.get(s.id) ?? []).filter((n) => rankOf(n) === side).map((n) => position.get(n)!);
        return ns.length ? ns.reduce((x, y) => x + y, 0) / ns.length : position.get(s.id)!;
      };
      const keyed = columns[r].map((s) => ({ s, k: key(s) }));
      keyed.sort((x, y) => x.k - y.k);
      columns[r] = keyed.map((x) => x.s);
      number();
    }
  }
  // Coordinates: ranks along the flow, the slots of each rank centred across it.
  const along = flow === 'across' ? 'w' : 'h';
  const cross = flow === 'across' ? 'h' : 'w';
  const GAP_ALONG = flow === 'across' ? 60 : 52;
  const GAP_CROSS = flow === 'across' ? 22 : 18;
  const WAY = 10;
  const extent = (s: Slot) => (s.node ? sizes.get(s.id)! : { w: WAY, h: WAY });
  const thick = columns.map((col) => Math.max(0, ...col.map((s) => extent(s)[along])));
  const wide = columns.map((col) => col.reduce((sum, s) => sum + extent(s)[cross], 0) + GAP_CROSS * Math.max(0, col.length - 1));
  const span = Math.max(0, ...wide);
  const margin = 8;
  const placed: Placed[] = [];
  const at = new Map<string, Placed>();
  let a = margin;
  columns.forEach((col, r) => {
    let c = margin + (span - wide[r]) / 2;
    for (const s of col) {
      const e = extent(s);
      const offset = (thick[r] - e[along]) / 2;
      const p: Placed = flow === 'across'
        ? { node: s.node, x: a + offset, y: c, w: e.w, h: e.h, rank: r }
        : { node: s.node, x: c, y: a + offset, w: e.w, h: e.h, rank: r };
      at.set(s.id, p);
      if (s.node) placed.push(p);
      c += e[cross] + GAP_CROSS;
    }
    a += thick[r] + GAP_ALONG;
  });
  const total = a - GAP_ALONG + margin;
  const width = flow === 'across' ? total : span + 2 * margin;
  const height = flow === 'across' ? span + 2 * margin : total;
  // Routes: from the end of one node to the start of the next along the flow, through the waypoints.
  const routes = chains.map((c) => {
    const [a, b] = [at.get(c.ids[0])!, at.get(c.ids[c.ids.length - 1])!];
    if (a.rank === b.rank) {
      // Within one rank: straight across to a neighbour, or in an arc beyond the rank to any other node.
      const col = columns[a.rank].map((x) => x.id);
      const next = Math.abs(col.indexOf(c.ids[0]) - col.indexOf(c.ids[1])) === 1;
      const f = (n: number) => n.toFixed(1);
      let d: string;
      if (flow === 'across') {
        const above = a.y < b.y;
        d = next ? `M${f(a.x + a.w / 2)},${f(above ? a.y + a.h : a.y)} L${f(b.x + b.w / 2)},${f(above ? b.y : b.y + b.h)}`
          : `M${f(a.x + a.w)},${f(a.y + a.h / 2)} C${f(Math.max(a.x + a.w, b.x + b.w) + 48)},${f(a.y + a.h / 2)} ${f(Math.max(a.x + a.w, b.x + b.w) + 48)},${f(b.y + b.h / 2)} ${f(b.x + b.w)},${f(b.y + b.h / 2)}`;
      } else {
        const left = a.x < b.x;
        d = next ? `M${f(left ? a.x + a.w : a.x)},${f(a.y + a.h / 2)} L${f(left ? b.x : b.x + b.w)},${f(b.y + b.h / 2)}`
          : `M${f(a.x + a.w / 2)},${f(a.y + a.h)} C${f(a.x + a.w / 2)},${f(Math.max(a.y + a.h, b.y + b.h) + 40)} ${f(b.x + b.w / 2)},${f(Math.max(a.y + a.h, b.y + b.h) + 40)} ${f(b.x + b.w / 2)},${f(b.y + b.h)}`;
      }
      return { edge: c.edge, points: [] as [number, number][], flip: c.flip, d };
    }
    const pts: [number, number][] = [];
    c.ids.forEach((id, i) => {
      const p = at.get(id)!;
      const first = i === 0;
      const last = i === c.ids.length - 1;
      if (flow === 'across') {
        const y = p.y + p.h / 2;
        if (!first) pts.push([p.x, y]);
        if (!last) pts.push([p.x + p.w, y]);
      } else {
        const x = p.x + p.w / 2;
        if (!first) pts.push([x, p.y]);
        if (!last) pts.push([x, p.y + p.h]);
      }
    });
    return { edge: c.edge, points: pts, flip: c.flip, d: '' };
  });
  return { width: Math.ceil(width), height: Math.ceil(height), placed, routes };
}

// A smooth path through points, leaving and entering each along the flow.
function curve(points: [number, number][], flow: Flow): string {
  let d = `M${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (flow === 'across') {
      const m = (x1 - x0) / 2;
      d += ` C${(x0 + m).toFixed(1)},${y0.toFixed(1)} ${(x1 - m).toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    } else {
      const m = (y1 - y0) / 2;
      d += ` C${x0.toFixed(1)},${(y0 + m).toFixed(1)} ${x1.toFixed(1)},${(y1 - m).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    }
  }
  return d;
}

// Small pictures of what crosses the host boundary, in a 16 by 16 box.
const ICONS: Record<string, string> = {
  video: '<rect x="1.5" y="2.5" width="13" height="9" rx="1.5"/><path d="M5.5 14h5M8 11.5V14"/>',
  audio: '<path d="M2.5 6h2.5l3.5-3v10l-3.5-3H2.5z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.5a6.3 6.3 0 0 1 0 9"/>',
  pads: '<rect x="1.5" y="4.5" width="13" height="7" rx="3.5"/><path d="M5 6.5v3M3.5 8h3"/><circle cx="10.5" cy="7.2" r=".6"/><circle cx="12" cy="8.8" r=".6"/>',
  keyboard: '<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 6.5h1M7.5 6.5h1M11 6.5h1M4.5 9.5h7"/>',
  places: '<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 6.5h1M7.5 6.5h1M11 6.5h1"/><circle cx="8" cy="9.5" r="1"/>',
  media: '<path d="M3.5 1.5h9v13h-9z"/><path d="M5.5 1.5v4h5v-4M5.5 9h5"/>',
  save: '<path d="M2.5 2.5h9l2 2v9h-11z"/><path d="M5 2.5v3.5h5V2.5M5 13.5v-4h6v4"/>',
  clock: '<circle cx="8" cy="8" r="6.5"/><path d="M8 4.5V8l2.5 1.5"/>',
  pointers: '<path d="M4 2l8.5 8h-4.5l2.5 4.5-2 1-2.5-4.5-2 3z"/>',
  time: '<rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5 1.5v3M11 1.5v3"/>',
};

// The SVG of a graph drawn with its flow running `flow`. `id` makes the drawing's own ids unique in the page, and
// `link` gives the address of a node's section (null: nodes link nowhere).
export function svgOf(graph: Graph, flow: Flow, id: string, label: string, link: ((href: string) => string) | null): string {
  const l = layout(graph, flow);
  const marker = `${id}-${flow}-arrow`;
  const node = (p: Placed): string => {
    const n = p.node!;
    const cls = `dg-node dg-${n.kind}${n.inner ? ' dg-composite' : ''}`;
    const data = n.path !== undefined ? ` data-path="${esc(n.path)}"` : '';
    const tip = `<title>${esc([n.title, n.detail, n.tip].filter(Boolean).join(' — '))}</title>`;
    const x = p.x, y = p.y, w = p.w, h = p.h;
    let body = '';
    if (n.kind === 'host') {
      body += `<rect class="dg-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}"/>`;
      body += `<g class="dg-icon" transform="translate(${x + 14},${y + h / 2 - 8})">${ICONS[n.icon ?? ''] ?? ''}</g>`;
      body += `<text class="dg-title" x="${x + 38}" y="${y + 19}">${esc(clip(n.title, Math.floor((w - 44) / CHAR)))}</text>`;
      body += `<text class="dg-detail" x="${x + 38}" y="${y + 33}">${esc(fit(n.detail, Math.floor((w - 44) / MONO)))}</text>`;
      return `<g class="${cls}"${data}>${tip}${body}</g>`;
    }
    if (n.kind === 'group') {
      body += `<rect class="dg-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="16"/>`;
      body += `<text class="dg-group-title" x="${x + PAD}" y="${y + 24}">${esc(clip(n.title, Math.floor((w - 2 * PAD) / CHAR)))}</text>`;
      if (n.detail) body += `<text class="dg-detail" x="${x + PAD}" y="${y + 40}">${esc(fit(n.detail, Math.floor((w - 2 * PAD) / MONO)))}</text>`;
      const g = gridOf(n, flow);
      const left = x + (w - (g.cols * g.cell.w + CHILD_GAP * (g.cols - 1))) / 2;
      (n.children ?? []).forEach((k, i) => {
        const col = i % g.cols, row = Math.floor(i / g.cols);
        body += node({ node: k, x: left + col * (g.cell.w + CHILD_GAP), y: y + HEAD + row * (g.cell.h + CHILD_GAP), w: g.cell.w, h: g.cell.h, rank: p.rank });
      });
      return `<g class="${cls}"${data}>${tip}${body}</g>`;
    }
    if (n.inner) body += `<rect class="dg-stack" x="${x + 5}" y="${y + 5}" width="${w}" height="${h}" rx="12"/>`;
    body += `<rect class="dg-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="${n.kind === 'memory' ? 6 : 12}"/>`;
    if (n.kind === 'memory') {
      let pins = '';
      for (let px = x + 14; px < x + w - 10; px += 10) pins += `M${px} ${y}v-3m0 ${h + 3}v3`;
      body += `<path class="dg-pin" d="${pins}"/>`;
    }
    const tl = lines(n.title, Math.floor((w - 2 * PAD) / CHAR), most(flow));
    tl.forEach((t, i) => { body += `<text class="dg-title" x="${x + PAD}" y="${y + 24 + i * 17}">${esc(t)}</text>`; });
    if (n.detail) body += `<text class="dg-detail" x="${x + PAD}" y="${y + 24 + tl.length * 17}">${esc(fit(n.detail, Math.floor((w - 2 * PAD) / MONO)))}</text>`;
    if (n.kind === 'memory' && n.icon) body += `<g class="dg-icon" transform="translate(${x + w - 24},${y + 8})">${ICONS[n.icon] ?? ''}</g>`;
    if (n.inner) body += `<text class="dg-more" x="${x + w - 12}" y="${y + 20}" text-anchor="end">${n.inner}</text>`;
    const g = `<g class="${cls}"${data}>${tip}${body}</g>`;
    return n.href && link ? `<a href="${esc(link(n.href))}" class="dg-link">${g}</a>` : g;
  };
  const edges = l.routes.map((r) => {
    const start = r.edge.both || r.flip ? ` marker-start="url(#${marker}-start)"` : '';
    const end = r.edge.both || !r.flip ? ` marker-end="url(#${marker})"` : '';
    return `<path class="dg-edge" d="${r.d || curve(r.points, flow)}"${start}${end}><title>${esc(r.edge.tip)}</title></path>`;
  }).join('');
  const defs = `<defs><marker id="${marker}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path class="dg-arrow" d="M1,1L7,4L1,7z"/></marker><marker id="${marker}-start" viewBox="0 0 8 8" refX="1" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path class="dg-arrow" d="M7,1L1,4L7,7z"/></marker></defs>`;
  return `<svg class="diagram dg-${flow}" viewBox="0 0 ${l.width} ${l.height}" width="${l.width}" height="${l.height}" role="group" aria-label="${esc(label)}">${defs}<g class="dg-edges">${edges}</g>${l.placed.map(node).join('')}</svg>`;
}

// The two drawings of a graph: across for wide screens, down for narrow ones (the page shows one by width).
export function figureOf(graph: Graph, id: string, label: string, link: ((href: string) => string) | null): string {
  return `<div class="dg-figure">${svgOf(graph, 'across', id, label, link)}${svgOf(graph, 'down', id, label, link)}</div>`;
}
