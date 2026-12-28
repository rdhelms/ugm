// A machine's diagram, drawn from its elaborated Design: the parts it is built from (its instances), the memories
// they hold, the connections between them, and the host boundary at the machine's edge. Every part of the drawing
// follows from the Design and from what the about.json files of the machine's directories say about its components
// (listing.ts, `parts`), so a new description needs nothing drawn by hand.
//
// A view is one level of the instance tree: the instances and memories directly inside one instance (the focus),
// joined by the connections that its own logic makes between them. A connection from X to Y means that a value held
// or driven by X is read, through the focus's own wires, registers and functions, in computing a value of Y.
// The machine's diagram is the view of its root, or of the first instance below the root that holds more than one
// thing (a root that only wraps one instance says nothing to draw); every instance with instances inside has a view
// of its own, which the page offers when the person opens that part.

import type { Design, Expr, HostInterface, Stmt } from '../src/ir.ts';
import type { PartAbout } from './listing.ts';
import type { Graph, GraphEdge, GraphNode } from './drawing.ts';

// The kinds of thing that cross the host boundary, as the diagram names them: every field of HostInterface that
// lists something a person sees, hears, holds or supplies, and the clock.
export const HOST_KINDS = {
  clock: { name: 'Time', about: 'how many ticks the machine runs each second' },
  video: { name: 'Pixels', about: 'pictures that the host shows' },
  audio: { name: 'Sound', about: 'samples that the host plays' },
  pads: { name: 'Buttons', about: 'directions, buttons and sticks that a person holds' },
  keyboard: { name: 'Keys', about: 'keys that type characters' },
  places: { name: 'Key places', about: 'keys at places on a keyboard' },
  pointers: { name: 'Pointer', about: 'a mouse, pen or finger over a picture' },
  time: { name: 'Date', about: 'the local date and time of day' },
  media: { name: 'Media', about: 'a cartridge, disk or story that a person supplies' },
  save: { name: 'Saves', about: 'memory that the host keeps from one session to the next' },
} as const satisfies Partial<Record<keyof HostInterface, { name: string; about: string }>>;
export type HostKind = keyof typeof HOST_KINDS;

// An instance of the tree, with what people are told about it.
export type Part = {
  path: string; // '' for the root
  name: string; // its member name in the instance that holds it ('' for the root)
  component: string;
  title: string; // what its component's about.json entry calls it, else the component's name
  about: string; // one sentence, or ''
  memories: { path: string; name: string; title: string; width: number; size: number; host: HostKind | null }[];
  registers: number; // its own registers
  bits: number; // the bits of state of its own registers and memories
  children: Part[];
};

export type Labels = Record<string, PartAbout>; // component name -> what an about.json says about it

const parentOf = (path: string): string => (path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '');
const lastOf = (path: string): string => path.slice(path.lastIndexOf('.') + 1);
const inside = (path: string, focus: string): boolean => focus === '' || path.startsWith(`${focus}.`);

// The size of `size` elements of `width` bits, in the units that people read.
export function sizeText(width: number, size: number): string {
  const bits = width * size;
  if (bits % 8 !== 0 || bits < 8) return `${size} × ${width} bit${width === 1 ? '' : 's'}`;
  const bytes = bits / 8;
  if (bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0) return `${bytes / (1024 * 1024)} MiB`;
  if (bytes >= 1024 && bytes % 1024 === 0) return `${bytes / 1024} KiB`;
  if (bytes >= 1024 * 10) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} byte${bytes === 1 ? '' : 's'}`;
}

// The instance tree of a Design, labelled.
export function partsOf(design: Design, labels: Labels): Part {
  const hostOfMem = new Map<number, HostKind>();
  for (const v of design.host.video) hostOfMem.set(v.mem, 'video');
  for (const m of design.host.media) hostOfMem.set(m.mem, 'media');
  for (const s of design.host.save) hostOfMem.set(s.mem, 'save');
  const byPath = new Map<string, Part>();
  for (const i of design.instances) {
    const label = labels[i.component];
    const part: Part = {
      path: i.path, name: i.path === '' ? '' : lastOf(i.path), component: i.component,
      title: label?.name ?? i.component, about: label?.about ?? '', memories: [], registers: 0, bits: 0, children: [],
    };
    byPath.set(i.path, part);
    if (i.path !== '') byPath.get(parentOf(i.path))!.children.push(part);
  }
  const ownerOf = (path: string) => byPath.get(parentOf(path))!;
  design.mems.forEach((m, slot) => {
    const owner = ownerOf(m.path);
    const name = lastOf(m.path);
    owner.memories.push({ path: m.path, name, title: labels[owner.component]?.members[name] ?? name, width: m.width, size: m.size, host: hostOfMem.get(slot) ?? null });
    owner.bits += m.width * m.size;
  });
  for (const r of design.regs) {
    const owner = ownerOf(r.path);
    owner.registers++;
    owner.bits += r.width;
  }
  for (const p of byPath.values()) {
    const named = labels[byPath.get(parentOf(p.path))?.component ?? '']?.members[p.name];
    if (p.path !== '' && named) p.title = named;
  }
  return byPath.get('')!;
}

// The instance whose view is the machine's diagram: the root, or the first instance below it that holds more than
// one thing.
export function topOf(root: Part): Part {
  let p = root;
  while (p.children.length === 1 && p.memories.length === 0) p = p.children[0];
  return p;
}

// ----- what reads what ---------------------------------------------------------------------------------------------

// The dependence graph of a Design: for each node, the nodes whose values it is computed from. A node is a register
// (r<slot>), a memory (m<slot>), a signal (s<slot>), or something that holds a value only inside the logic: a local
// of a routine or tick body, a function's result, or the condition under which a procedure is called.
type Reads = Map<string, Set<string>>;

export function readsOf(design: Design): Reads {
  const preds: Reads = new Map();
  const add = (to: string, from: Iterable<string>) => {
    let s = preds.get(to);
    if (!s) preds.set(to, (s = new Set()));
    for (const f of from) s.add(f);
  };
  const reads = (e: Expr, scope: string, out = new Set<string>()): Set<string> => {
    switch (e.k) {
      case 'const': break;
      case 'reg': out.add(`r${e.slot}`); break;
      case 'sig': out.add(`s${e.slot}`); break;
      case 'local': out.add(`l${scope}.${e.slot}`); break;
      case 'mem': out.add(`m${e.slot}`); reads(e.index, scope, out); break;
      case 'table': reads(e.index, scope, out); break;
      case 'slice': case 'not': case 'neg': case 'zext': case 'sext': reads(e.e, scope, out); break;
      case 'bin': reads(e.l, scope, out); reads(e.r, scope, out); break;
      case 'mux': reads(e.c, scope, out); reads(e.t, scope, out); reads(e.f, scope, out); break;
      case 'cat': for (const p of e.parts) reads(p, scope, out); break;
      case 'call':
        out.add(`f${e.fn}`);
        e.args.forEach((a, i) => add(`lf${e.fn}.${i}`, reads(a, scope)));
        break;
    }
    return out;
  };
  const walk = (body: Stmt[], scope: string, cond: Set<string>, result: string | null): void => {
    for (const s of body) {
      switch (s.k) {
        case 'set': {
          const from = new Set([...cond, ...reads(s.value, scope)]);
          const p = s.place;
          if (p.k === 'mem') reads(p.index, scope, from);
          add(p.k === 'reg' ? `r${p.slot}` : p.k === 'mem' ? `m${p.slot}` : `l${scope}.${p.slot}`, from);
          break;
        }
        case 'if': {
          const c = new Set([...cond, ...reads(s.cond, scope)]);
          walk(s.then, scope, c, result);
          walk(s.else, scope, c, result);
          break;
        }
        case 'match': {
          const c = new Set([...cond, ...reads(s.subject, scope)]);
          for (const arm of s.arms) walk(arm.body, scope, c, result);
          break;
        }
        case 'for': walk(s.body, scope, cond, result); break;
        case 'proc':
          add(`c${s.proc}`, cond);
          s.args.forEach((a, i) => add(`lp${s.proc}.${i}`, new Set([...cond, ...reads(a, scope)])));
          break;
        case 'return': if (result && s.value) add(result, new Set([...cond, ...reads(s.value, scope)])); break;
      }
    }
  };
  for (const c of design.comb) add(`s${c.signal}`, reads(c.value, 'comb'));
  design.ticks.forEach((t, i) => walk(t.body, `t${i}`, new Set(), null));
  design.fns.forEach((f, i) => walk(f.body, `f${i}`, new Set(), `f${i}`));
  design.procs.forEach((p, i) => walk(p.body, `p${i}`, new Set([`c${i}`]), null));
  return preds;
}

// ----- one view ----------------------------------------------------------------------------------------------------

const FEW = 64; // memories: with more than this many of its own, a part is drawn with its memories in one box
const LARGEST = 23; // memories: how many of them that box shows

// The graph of the view of `focus`: its instances and memories, the connections between them, and, for the
// machine's diagram (`top`), the host boundary; in a view below the top, everything outside the focus is one node.
export function viewOf(design: Design, root: Part, focus: Part, reads: Reads, outsideTitle: string): Graph {
  const top = focus === topOf(root);
  const nodes: GraphNode[] = [];
  const entity = new Map<string, string | null>(); // a node of `reads` -> the id of the graph node that holds it
  const hostInputs = new Map<number, string>();
  const host = design.host;
  const hostNode = (kind: HostKind, name: string, side: 'in' | 'out'): string => {
    const id = `host:${kind}:${name}`;
    if (!nodes.some((n) => n.id === id)) {
      nodes.push({ id, kind: 'host', icon: kind, title: HOST_KINDS[kind].name, detail: name, side, tip: `${HOST_KINDS[kind].name}: ${HOST_KINDS[kind].about}` });
    }
    return id;
  };
  if (top) {
    for (const p of host.pads) for (const port of [p.input, ...p.sticks.flatMap((s) => [s.x, s.y])]) hostInputs.set(port, hostNode('pads', design.signals[p.input].path, 'in'));
    for (const p of host.places) hostInputs.set(p.input, hostNode('places', design.signals[p.input].path, 'in'));
    for (const k of host.keyboard) hostInputs.set(k.input, hostNode('keyboard', design.signals[k.input].path, 'in'));
    for (const p of host.pointers) {
      for (const port of [p.x, p.y, p.motionX, p.motionY, p.buttons, p.wheelX, p.wheelY]) if (port !== null) hostInputs.set(port, hostNode('pointers', p.name, 'in'));
    }
    for (const t of host.time) hostInputs.set(t.input, hostNode('time', design.signals[t.input].path, 'in'));
  }
  // A part with no parts inside is drawn as one box that holds its memories. So are the memories beside the parts, where
  // they are more than FEW: what a part this large does with its own memories is one thing, and a line for each pair of
  // them that depend on each other would hide everything else.
  const leaf = focus.children.length === 0;
  const many = focus.memories.length > FEW;
  const boxed = leaf || many;
  const memoryNode = (m: Part['memories'][number]): GraphNode => ({ id: m.path, kind: 'memory', title: m.title, detail: m.title === m.name ? sizeText(m.width, m.size) : `${m.name} · ${sizeText(m.width, m.size)}`, tip: `${m.size} elements of ${m.width} bits${m.host ? `; ${HOST_KINDS[m.host].about}` : ''}`, path: m.path, icon: m.host ?? undefined });
  // Of that many, the largest are drawn, in the order of the description, and the others are counted.
  const largest = new Set([...focus.memories].sort((a, b) => b.size * b.width - a.size * a.width).slice(0, many ? LARGEST : undefined));
  const shown = focus.memories.filter((m) => largest.has(m));
  const others = focus.memories.filter((m) => !largest.has(m));
  const rest: GraphNode[] = others.length === 0 ? [] : [{ id: `${focus.path}:others`, kind: 'memory', title: `${others.length} smaller memories`, detail: sizeText(1, others.reduce((n, m) => n + m.size * m.width, 0)), tip: others.map((m) => m.title).join(', ') }];
  if (boxed) {
    nodes.push({
      id: focus.path, kind: 'group', title: leaf ? focus.title : `${focus.title}: its own memories`, detail: focus.component, tip: focus.about, path: focus.path,
      children: [...shown.map(memoryNode), ...rest],
    });
  }
  for (const c of focus.children) {
    nodes.push({
      id: c.path, kind: 'part', title: c.title, detail: c.name === c.component ? c.component : `${c.name} · ${c.component}`,
      tip: c.about, href: c.path, inner: c.children.length, path: c.path,
    });
  }
  for (const m of boxed ? [] : focus.memories) nodes.push(memoryNode(m));
  const pathOf = (key: string): string | null => {
    const slot = Number(key.slice(1));
    switch (key[0]) {
      case 'r': return design.regs[slot].path;
      case 'm': return design.mems[slot].path;
      case 's': return design.signals[slot].path;
      default: return null;
    }
  };
  const entityOf = (key: string): string | null => {
    if (entity.has(key)) return entity.get(key) ?? null;
    let e: string | null = null;
    if (key[0] === 's' && hostInputs.has(Number(key.slice(1)))) e = hostInputs.get(Number(key.slice(1)))!;
    else {
      const path = pathOf(key);
      if (path !== null) {
        if (!inside(path, focus.path)) e = top ? null : 'outside';
        else {
          const rel = focus.path === '' ? path : path.slice(focus.path.length + 1);
          if (leaf) e = focus.path;
          else if (rel.includes('.')) e = focus.path === '' ? rel.split('.')[0] : `${focus.path}.${rel.split('.')[0]}`;
          else if (boxed) e = focus.path;
          else if (key[0] === 'm') e = path;
        }
      }
    }
    entity.set(key, e);
    return e;
  };
  // For each node that no graph node holds: the graph nodes whose values reach it through such nodes alone.
  const sources = new Map<string, Set<string>>();
  for (const [to, from] of reads) {
    if (entityOf(to) !== null) continue;
    const s = new Set<string>();
    for (const f of from) { const e = entityOf(f); if (e !== null) s.add(e); }
    sources.set(to, s);
  }
  const next = new Map<string, string[]>(); // a node that no graph node holds -> the nodes of that kind that read it
  for (const [to, fromKeys] of reads) {
    if (!sources.has(to)) continue;
    for (const f of fromKeys) if (sources.has(f)) { if (!next.has(f)) next.set(f, []); next.get(f)!.push(to); }
  }
  const work = [...sources.keys()];
  while (work.length > 0) {
    const f = work.pop()!;
    const fs = sources.get(f)!;
    if (fs.size === 0) continue;
    for (const to of next.get(f) ?? []) {
      const s = sources.get(to)!;
      const n = s.size;
      for (const e of fs) s.add(e);
      if (s.size !== n) work.push(to);
    }
  }
  const from = (key: string): Set<string> => {
    const e = entityOf(key);
    return e !== null ? new Set([e]) : (sources.get(key) ?? new Set());
  };
  let links: Links = new Map(); // "a\tb" -> the names of what b reads from a
  const link = (a: string, b: string, what: string) => {
    if (a === b) return;
    const k = `${a}\t${b}`;
    if (!links.has(k)) links.set(k, new Set());
    links.get(k)!.add(what);
  };
  const local = (path: string) => (focus.path === '' ? path : inside(path, focus.path) ? path.slice(focus.path.length + 1) : path);
  for (const [to, fromKeys] of reads) {
    const t = entityOf(to);
    if (t === null) continue;
    for (const f of fromKeys) for (const s of from(f)) link(s, t, local(pathOf(to) ?? to));
  }
  // The host boundary, wherever the focus holds what crosses it.
  const within = (key: string) => { const p = pathOf(key); return p !== null && inside(p, focus.path); };
  if (top) {
    for (const v of host.video) if (within(`m${v.mem}`)) for (const s of from(`m${v.mem}`)) link(s, hostNode('video', v.name, 'out'), local(design.mems[v.mem].path));
    for (const a of host.audio) {
      for (const sig of [a.strobe, ...a.channels]) if (within(`s${sig}`)) for (const s of from(`s${sig}`)) link(s, hostNode('audio', a.name, 'out'), local(design.signals[sig].path));
    }
    for (const m of host.media) if (within(`m${m.mem}`)) for (const s of from(`m${m.mem}`)) link(hostNode('media', m.name, 'in'), s, local(design.mems[m.mem].path));
    for (const m of host.save) {
      if (!within(`m${m.mem}`)) continue;
      const id = hostNode('save', m.name, 'out');
      for (const s of from(`m${m.mem}`)) { link(s, id, local(design.mems[m.mem].path)); link(id, s, local(design.mems[m.mem].path)); }
    }
  }
  if ([...links.keys()].some((k) => k.split('\t').includes('outside'))) {
    nodes.unshift({ id: 'outside', kind: 'outside', title: outsideTitle, detail: 'outside this part', side: 'in', tip: 'everything outside this part' });
  }
  if (links.size > LEGIBLE) {
    const held = worked(nodes, links);
    nodes.splice(0, nodes.length, ...held.nodes);
    links = held.links;
  }
  const edges: GraphEdge[] = [];
  for (const [k, what] of links) {
    const [a, b] = k.split('\t');
    const back = links.get(`${b}\t${a}`);
    if (back && a > b) continue; // drawn once, from the other end
    const names = (s: Set<string>) => [...s].sort().slice(0, 6).join(', ') + (s.size > 6 ? ', …' : '');
    edges.push({ from: a, to: b, both: back !== undefined, tip: back ? `${names(what)} · ${names(back)}` : names(what) });
  }
  const clock = top && host.clock ? clockText(Number(host.clock.num) / Number(host.clock.den)) : '';
  return alike({ nodes, edges, note: clock });
}

type Links = Map<string, Set<string>>;

// With more connections than this, a drawing shows the memories that are worked on together as one group: a line for
// each pair of them would leave no line that an eye can follow.
const LEGIBLE = 400;

// The memories that are worked on together are those of which each one's values reach every other, directly or through
// more of them. The group has the connections of its members, and those between its members are not drawn.
function worked(nodes: readonly GraphNode[], links: Links): { nodes: GraphNode[]; links: Links } {
  const memories = new Set(nodes.filter((n) => n.kind === 'memory').map((n) => n.id));
  const to = new Map<string, string[]>([...memories].map((m) => [m, []]));
  const from = new Map<string, string[]>([...memories].map((m) => [m, []]));
  for (const k of links.keys()) {
    const [a, b] = k.split('\t');
    if (memories.has(a) && memories.has(b)) { to.get(a)!.push(b); from.get(b)!.push(a); }
  }
  const reached = (start: string, next: Map<string, string[]>): Set<string> => {
    const seen = new Set([start]);
    for (const m of seen) for (const n of next.get(m)!) seen.add(n);
    return seen;
  };
  const groupOf = new Map<string, string>();
  const out: GraphNode[] = [];
  for (const n of nodes) {
    if (groupOf.has(n.id)) continue;
    const back = memories.has(n.id) ? reached(n.id, from) : new Set<string>();
    const together = memories.has(n.id) ? new Set([...reached(n.id, to)].filter((m) => back.has(m))) : new Set<string>();
    if (together.size < 3) { out.push(n); continue; }
    const id = `${n.id}+`;
    for (const m of together) groupOf.set(m, id);
    const children = nodes.filter((m) => together.has(m.id));
    out.push({ id, kind: 'group', title: `${children.length} memories, worked on together`, detail: '', tip: 'the values of each reach all the others', children });
  }
  const kept: Links = new Map();
  for (const [k, what] of links) {
    const [a, b] = k.split('\t').map((e) => groupOf.get(e) ?? e);
    if (a === b) continue;
    const key = `${a}\t${b}`;
    kept.set(key, new Set([...(kept.get(key) ?? []), ...what]));
  }
  return { nodes: out, links: kept };
}

// The graph with the parts that are connected alike drawn as one group: parts are connected alike when each is
// connected to the same nodes, apart from each other, in the same directions. A group's connections are those of
// its members, and the connections between its members are not drawn.
export function alike(graph: Graph): Graph {
  const ends = (id: string, without: Set<string>): string =>
    graph.edges.flatMap((e) => {
      if (e.from === id && !without.has(e.to)) return [`${e.both ? '=' : '>'}${e.to}`];
      if (e.to === id && !without.has(e.from)) return [`${e.both ? '=' : '<'}${e.from}`];
      return [];
    }).sort().join(' ');
  const parts = graph.nodes.filter((n) => n.kind === 'part');
  const classes: GraphNode[][] = [];
  for (const n of parts) {
    const c = classes.find((k) => {
      const members = new Set([...k.map((m) => m.id), n.id]);
      return ends(n.id, members) === ends(k[0].id, members) && ends(n.id, members) !== '';
    });
    if (c) c.push(n);
    else classes.push([n]);
  }
  const groupOf = new Map<string, string>();
  const nodes: GraphNode[] = [];
  for (const n of graph.nodes) {
    const c = classes.find((k) => k.includes(n));
    if (!c || c.length < 3) { nodes.push(n); continue; }
    if (c[0] !== n) continue;
    const id = c.map((m) => m.id).join('+');
    for (const m of c) groupOf.set(m.id, id);
    nodes.push({ id, kind: 'group', title: `${c.length} parts, connected alike`, detail: '', tip: c.map((m) => m.title).join(', '), children: c });
  }
  const seen = new Set<string>();
  const edges: GraphEdge[] = [];
  for (const e of graph.edges) {
    const from = groupOf.get(e.from) ?? e.from;
    const to = groupOf.get(e.to) ?? e.to;
    if (from === to) continue;
    const key = `${from}\t${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ from, to, both: e.both, tip: e.tip });
  }
  return { nodes, edges, note: graph.note };
}

// A clock rate in the units that people read.
export function clockText(hz: number): string {
  const digits = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/\.?0+$/, '');
  if (hz >= 1e6) return `${digits(hz / 1e6)} MHz`;
  if (hz >= 1e3) return `${digits(hz / 1e3)} kHz`;
  return `${digits(hz)} Hz`;
}

// The view of the machine as a whole alone, for a page that draws no other.
export function topView(design: Design, labels: Labels): { part: Part; graph: Graph } {
  const root = partsOf(design, labels);
  const part = topOf(root);
  return { part, graph: viewOf(design, root, part, readsOf(design), '') };
}

// Every view of a machine: the top's, then the view of each instance below it that holds instances, depth first.
export function viewsOf(design: Design, labels: Labels): { root: Part; top: Part; views: { part: Part; graph: Graph }[] } {
  const root = partsOf(design, labels);
  const top = topOf(root);
  const reads = readsOf(design);
  const views: { part: Part; graph: Graph }[] = [];
  const visit = (p: Part, outside: string) => {
    // The top always has a view, so that a machine of registers alone (a small chip) still has its page drawn.
    if (p === top || p.children.length > 0 || p.memories.length > 0) views.push({ part: p, graph: viewOf(design, root, p, reads, outside) });
    for (const c of p.children) visit(c, p.title);
  };
  visit(top, '');
  return { root, top, views };
}
