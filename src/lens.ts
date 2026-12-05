// Lenses: two-way views of a machine's content. A lens decodes part of a content (the bytes of a host media or save
// memory, of any memory, or of a register) into an editable structured value, and encodes an edited value back.
//
// A lens is data (machines/<machine>/lenses.json), not code: a view built from a few layouts, which the core reads and
// writes the same way for every machine. A content is a string of bits: bit i is bit (i % 8) of byte floor(i / 8),
// counting from the least significant bit. Layouts:
//   { "uint": N }                         an N-bit number (1 <= N <= 53) whose bit j is the bit at offset j
//   { "bits": [o0, o1, ...] }             a number whose bit j is the bit at offset oj
//   { "array": N, "stride": S, "start": B, "of": L }   N values of layout L; value k starts at offset B + k * S
//                                         ("start" defaults to 0; S may be negative)
//   { "record": [{ "name": F, "at": B, "of": L }, ...] }   named values; field F starts at offset B
//   { "enum": L, "names": { "<code>": "<symbol>", ... } } a number of layout L, shown as its symbol where it has one
//   { "rgb": B }                          a colour: a 3B-bit number (1 <= B <= 8) whose top B bits are red, middle B
//                                         bits green and low B bits blue, as 0xRRGGBB is for B = 8
//   { "text": N }                         N characters (1 <= N <= 4096), one byte each, in order: a string of N
//                                         characters whose codes (0 to 255) are the bytes; a shorter string is encoded
//                                         with spaces after it
// Offsets are in bits, relative to where the enclosing layout starts; a lens starts at bit "at" of its target.
// Two optional fields of a lens relate it to another lens of the same lenses.json, whose view is an array:
//   "indexes": NAME   each number of this lens picks an element of lens NAME, and tools draw the number as that
//                     element (a colour, or a picture whose own numbers are drawn the same way)
//   "one_per": NAME   this lens's view is an array with one element for each element of lens NAME, and tools show
//                     the two side by side
// They change only how tools show a lens, never which bits it reads or writes.
// Every bit of the target is read by at most one leaf of a lens, so encoding writes exactly the bits that decoding
// reads. That makes both lens laws hold, and test/lens.test.ts checks them for every lens: decoding an encoded value
// gives the value back, and encoding the decoded value of a content leaves the content unchanged.

import type { Design } from './ir.ts';

export type Layout =
  | { uint: number }
  | { bits: number[] }
  | { array: number; stride: number; start?: number; of: Layout }
  | { record: { name: string; at: number; of: Layout }[] }
  | { enum: Layout; names: Record<string, string> }
  | { rgb: number }
  | { text: number };

export type Value = number | string | Value[] | { [field: string]: Value };

// What a content is: a host media or save memory by its host name, a memory by path, or a register by path.
export type Target = { storage: string } | { memory: string } | { register: string };

export type Lens = { name: string; target: Target; at: number; view: Layout; indexes?: string; one_per?: string };

export type Lenses = {
  machine: string;
  root: string; // the root component whose contents the lenses view
  content: Record<string, string>; // original content of storage targets: storage name -> file beside lenses.json
  lenses: Lens[];
};

// The key of a target, as mods name it: "storage:NAME", "memory:PATH" or "register:PATH".
export function targetKey(t: Target): string {
  if ('storage' in t) return `storage:${t.storage}`;
  if ('memory' in t) return `memory:${t.memory}`;
  return `register:${t.register}`;
}

// The number of bytes of a target's content in a Design.
export function targetBytes(design: Design, t: Target): number {
  if ('register' in t) {
    const r = design.regs.find((x) => x.path === t.register);
    if (!r) throw new Error(`${design.root} has no register "${t.register}"`);
    return Math.ceil(r.width / 8);
  }
  const mem = targetMemory(design, t);
  return design.mems[mem].size * Math.ceil(design.mems[mem].width / 8);
}

// The memory slot that holds a storage or memory target.
export function targetMemory(design: Design, t: Target): number {
  if ('storage' in t) {
    const s = [...design.host.media, ...design.host.save].find((x) => x.name === t.storage);
    if (!s) throw new Error(`${design.root} has no host media or save memory "${t.storage}"`);
    return s.mem;
  }
  if ('memory' in t) {
    const m = design.mems.findIndex((x) => x.path === t.memory);
    if (m < 0) throw new Error(`${design.root} has no memory "${t.memory}"`);
    return m;
  }
  throw new Error('a register is not a memory');
}

// ----- reading lenses.json ---------------------------------------------------------------------------------------

const fail = (why: string): never => { throw new Error(`invalid lens: ${why}`); };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, what: string): number => (Number.isSafeInteger(v) ? (v as number) : fail(`${what} is not an integer`));
const keysOnly = (o: Record<string, unknown>, keys: string[], what: string): void => {
  for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`${what} has unknown field "${k}"`);
};

function parseLayout(v: unknown, what: string): Layout {
  if (!isObj(v)) return fail(`${what} is not an object`);
  if ('uint' in v) {
    keysOnly(v, ['uint'], what);
    const n = int(v.uint, `${what}.uint`);
    if (n < 1 || n > 53) fail(`${what}.uint is not between 1 and 53`);
    return { uint: n };
  }
  if ('bits' in v) {
    keysOnly(v, ['bits'], what);
    if (!Array.isArray(v.bits) || v.bits.length < 1 || v.bits.length > 53) fail(`${what}.bits is not a list of 1 to 53 offsets`);
    return { bits: (v.bits as unknown[]).map((b, i) => int(b, `${what}.bits[${i}]`)) };
  }
  if ('array' in v) {
    keysOnly(v, ['array', 'stride', 'start', 'of'], what);
    const n = int(v.array, `${what}.array`);
    if (n < 1) fail(`${what}.array is not a positive count`);
    return { array: n, stride: int(v.stride, `${what}.stride`), start: v.start === undefined ? 0 : int(v.start, `${what}.start`), of: parseLayout(v.of, `${what}.of`) };
  }
  if ('record' in v) {
    keysOnly(v, ['record'], what);
    if (!Array.isArray(v.record) || v.record.length < 1) fail(`${what}.record is not a list of fields`);
    const fields = (v.record as unknown[]).map((f, i) => {
      if (!isObj(f)) return fail(`${what}.record[${i}] is not an object`);
      keysOnly(f, ['name', 'at', 'of'], `${what}.record[${i}]`);
      if (typeof f.name !== 'string' || f.name === '') fail(`${what}.record[${i}].name is not a name`);
      return { name: f.name as string, at: int(f.at, `${what}.record[${i}].at`), of: parseLayout(f.of, `${what}.record[${i}].of`) };
    });
    if (new Set(fields.map((f) => f.name)).size !== fields.length) fail(`${what}.record has a field name twice`);
    return { record: fields };
  }
  if ('text' in v) {
    keysOnly(v, ['text'], what);
    const n = int(v.text, `${what}.text`);
    if (n < 1 || n > 4096) fail(`${what}.text is not between 1 and 4096`);
    return { text: n };
  }
  if ('rgb' in v) {
    keysOnly(v, ['rgb'], what);
    const n = int(v.rgb, `${what}.rgb`);
    if (n < 1 || n > 8) fail(`${what}.rgb is not between 1 and 8`);
    return { rgb: n };
  }
  if ('enum' in v) {
    keysOnly(v, ['enum', 'names'], what);
    const inner = parseLayout(v.enum, `${what}.enum`);
    if (!('uint' in inner) && !('bits' in inner)) fail(`${what}.enum is not a number layout`);
    if (!isObj(v.names)) return fail(`${what}.names is not an object`);
    const names: Record<string, string> = {};
    const width = 'uint' in inner ? inner.uint : (inner as { bits: number[] }).bits.length;
    for (const [code, sym] of Object.entries(v.names)) {
      if (!/^(0|[1-9][0-9]*)$/.test(code) || Number(code) >= 2 ** width) fail(`${what}.names has a code "${code}" that the layout cannot hold`);
      if (typeof sym !== 'string' || sym === '' || /^[0-9]/.test(sym)) fail(`${what}.names["${code}"] is not a symbol (a symbol does not start with a digit)`);
      names[code] = sym as string;
    }
    if (new Set(Object.values(names)).size !== Object.keys(names).length) fail(`${what}.names has a symbol twice`);
    return { enum: inner, names };
  }
  return fail(`${what} is not a layout`);
}

// Reads and validates lenses.json against the root Design of its machine.
export function parseLenses(data: unknown, design: Design): Lenses {
  if (!isObj(data)) return fail('lenses is not an object');
  keysOnly(data, ['machine', 'root', 'content', 'lenses'], 'lenses');
  if (typeof data.machine !== 'string' || typeof data.root !== 'string') fail('lenses.machine and lenses.root are names');
  if (data.root !== design.root) fail(`lenses.root is "${data.root}", not the Design's root "${design.root}"`);
  const content: Record<string, string> = {};
  if (data.content !== undefined) {
    if (!isObj(data.content)) fail('lenses.content is not an object');
    for (const [k, f] of Object.entries(data.content as Record<string, unknown>)) {
      targetMemory(design, { storage: k });
      if (typeof f !== 'string' || f.includes('/') || f.startsWith('.')) fail(`lenses.content["${k}"] is not a file name`);
      content[k] = f as string;
    }
  }
  if (!Array.isArray(data.lenses)) return fail('lenses.lenses is not a list');
  const lenses = (data.lenses as unknown[]).map((l, i): Lens => {
    const what = `lenses[${i}]`;
    if (!isObj(l)) return fail(`${what} is not an object`);
    keysOnly(l, ['name', 'target', 'at', 'view', 'indexes', 'one_per'], what);
    if (typeof l.name !== 'string' || l.name === '') fail(`${what}.name is not a name`);
    if (!isObj(l.target) || Object.keys(l.target).length !== 1) return fail(`${what}.target names one storage, memory or register`);
    const [kind, name] = Object.entries(l.target)[0];
    if (!['storage', 'memory', 'register'].includes(kind) || typeof name !== 'string') fail(`${what}.target names one storage, memory or register`);
    const target = { [kind]: name } as Target;
    const lens: Lens = { name: l.name as string, target, at: int(l.at, `${what}.at`), view: parseLayout(l.view, `${what}.view`) };
    for (const k of ['indexes', 'one_per'] as const) {
      if (l[k] === undefined) continue;
      if (typeof l[k] !== 'string' || l[k] === '') fail(`${what}.${k} is not the name of a lens`);
      lens[k] = l[k] as string;
    }
    const size = targetBytes(design, target) * 8;
    const seen = new Set<number>();
    leaves(lens.view, lens.at, (addrs) => {
      for (const a of addrs) {
        if (a < 0 || a >= size) fail(`lens "${lens.name}" reads bit ${a}, outside the ${size} bits of ${targetKey(target)}`);
        if (seen.has(a)) fail(`lens "${lens.name}" reads bit ${a} twice`);
        seen.add(a);
      }
    });
    return lens;
  });
  if (new Set(lenses.map((l) => l.name)).size !== lenses.length) fail('two lenses have the same name');
  for (const l of lenses) {
    const other = (k: 'indexes' | 'one_per'): Layout & { array: number } => {
      const o = lenses.find((x) => x.name === l[k]);
      if (!o) return fail(`lens "${l.name}" ${k} "${l[k]}", which is not a lens`);
      if (o === l) fail(`lens "${l.name}" ${k} itself`);
      if (!('array' in o.view)) fail(`lens "${l.name}" ${k} "${o.name}", whose view is not an array`);
      return o.view as Layout & { array: number };
    };
    if (l.indexes !== undefined) {
      other('indexes');
      if (!numbersOnly(l.view)) fail(`lens "${l.name}" indexes "${l.indexes}", but holds values that are not numbers`);
    }
    if (l.one_per !== undefined) {
      const o = other('one_per');
      if (!('array' in l.view) || l.view.array !== o.array) fail(`lens "${l.name}" is one_per "${l.one_per}", but its view is not an array of ${o.array} elements`);
    }
  }
  return { machine: data.machine as string, root: data.root as string, content, lenses };
}

// Whether every leaf of a layout is a plain number (uint or bits).
function numbersOnly(l: Layout): boolean {
  if ('uint' in l || 'bits' in l) return true;
  if ('array' in l) return numbersOnly(l.of);
  if ('record' in l) return l.record.every((f) => numbersOnly(f.of));
  return false;
}

// The number layout that a leaf reads: an rgb colour is a number of 3B bits.
const numberOf = (l: { uint: number } | { bits: number[] } | { rgb: number }): { uint: number } | { bits: number[] } => ('rgb' in l ? { uint: 3 * l.rgb } : l);

// ----- the meaning of layouts ------------------------------------------------------------------------------------

// Calls f with the bit addresses of every leaf, in order (bit j of the leaf's number first).
function leaves(l: Layout, base: number, f: (addrs: number[]) => void): void {
  if ('uint' in l) f(Array.from({ length: l.uint }, (_, j) => base + j));
  else if ('rgb' in l) f(Array.from({ length: 3 * l.rgb }, (_, j) => base + j));
  else if ('bits' in l) f(l.bits.map((o) => base + o));
  else if ('text' in l) for (let k = 0; k < l.text; k++) f(Array.from({ length: 8 }, (_, j) => base + 8 * k + j));
  else if ('array' in l) for (let k = 0; k < l.array; k++) leaves(l.of, base + (l.start ?? 0) + k * l.stride, f);
  else if ('record' in l) for (const fl of l.record) leaves(fl.of, base + fl.at, f);
  else leaves(l.enum, base, f);
}

const getBit = (bytes: Uint8Array, a: number): number => (bytes[a >> 3] >> (a & 7)) & 1;

function readNumber(bytes: Uint8Array, addrs: number[]): number {
  let v = 0;
  for (let j = addrs.length - 1; j >= 0; j--) v = v * 2 + getBit(bytes, addrs[j]);
  return v;
}

function writeNumber(bytes: Uint8Array, addrs: number[], v: number, what: string): void {
  if (!Number.isSafeInteger(v) || v < 0 || v >= 2 ** addrs.length) throw new Error(`${what}: ${v} is not a ${addrs.length}-bit number`);
  for (let j = 0; j < addrs.length; j++) {
    const a = addrs[j];
    const bit = Math.floor(v / 2 ** j) % 2;
    bytes[a >> 3] = (bytes[a >> 3] & ~(1 << (a & 7))) | (bit << (a & 7));
  }
}

function numberAddrs(l: { uint: number } | { bits: number[] }, base: number): number[] {
  const n = 'uint' in l ? l.uint : l.bits.length;
  const out = new Array<number>(n);
  if ('uint' in l) for (let j = 0; j < n; j++) out[j] = base + j;
  else for (let j = 0; j < n; j++) out[j] = base + l.bits[j];
  return out;
}

function decodeAt(l: Layout, bytes: Uint8Array, base: number): Value {
  if ('uint' in l || 'bits' in l || 'rgb' in l) return readNumber(bytes, numberAddrs(numberOf(l), base));
  if ('text' in l) return String.fromCharCode(...Array.from({ length: l.text }, (_, k) => readNumber(bytes, numberAddrs({ uint: 8 }, base + 8 * k))));
  if ('array' in l) return Array.from({ length: l.array }, (_, k) => decodeAt(l.of, bytes, base + (l.start ?? 0) + k * l.stride));
  if ('record' in l) return Object.fromEntries(l.record.map((f) => [f.name, decodeAt(f.of, bytes, base + f.at)]));
  const code = readNumber(bytes, numberAddrs(l.enum as { uint: number } | { bits: number[] }, base));
  return l.names[String(code)] ?? code;
}

function encodeAt(l: Layout, v: Value, bytes: Uint8Array, base: number, what: string): void {
  if ('uint' in l || 'bits' in l || 'rgb' in l) {
    if (typeof v !== 'number') throw new Error(`${what} is not a number`);
    writeNumber(bytes, numberAddrs(numberOf(l), base), v, what);
  } else if ('text' in l) {
    if (typeof v !== 'string') throw new Error(`${what} is not text`);
    if (v.length > l.text) throw new Error(`${what}: "${v}" is longer than ${l.text} characters`);
    const padded = v.padEnd(l.text, ' ');
    for (let k = 0; k < l.text; k++) {
      const c = padded.charCodeAt(k);
      if (c > 255) throw new Error(`${what}: the character "${padded[k]}" has no code from 0 to 255`);
      writeNumber(bytes, numberAddrs({ uint: 8 }, base + 8 * k), c, what);
    }
  } else if ('array' in l) {
    if (!Array.isArray(v) || v.length !== l.array) throw new Error(`${what} is not a list of ${l.array} values`);
    v.forEach((x, k) => encodeAt(l.of, x, bytes, base + (l.start ?? 0) + k * l.stride, `${what}[${k}]`));
  } else if ('record' in l) {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what} is not a record`);
    const names = l.record.map((f) => f.name);
    for (const k of Object.keys(v)) if (!names.includes(k)) throw new Error(`${what} has no field "${k}"`);
    for (const f of l.record) {
      if (!(f.name in v)) throw new Error(`${what} lacks field "${f.name}"`);
      encodeAt(f.of, v[f.name], bytes, base + f.at, `${what}.${f.name}`);
    }
  } else {
    let code: number;
    if (typeof v === 'string') {
      const found = Object.entries(l.names).find(([, s]) => s === v);
      if (!found) throw new Error(`${what}: "${v}" is not a symbol of this value`);
      code = Number(found[0]);
    } else if (typeof v === 'number') {
      if (String(v) in l.names) throw new Error(`${what}: ${v} is written as "${l.names[String(v)]}"`);
      code = v;
    } else {
      throw new Error(`${what} is not a symbol or a number`);
    }
    writeNumber(bytes, numberAddrs(l.enum as { uint: number } | { bits: number[] }, base), code, what);
  }
}

// The value that `lens` shows in `content`.
export function decode(lens: Lens, content: Uint8Array): Value {
  return decodeAt(lens.view, content, lens.at);
}

// `content` with the part that `lens` shows replaced by `value`; every other bit is unchanged.
export function encode(lens: Lens, value: Value, content: Uint8Array): Uint8Array {
  const out = content.slice();
  encodeAt(lens.view, value, out, lens.at, lens.name);
  return out;
}

// A value that the lens can show, made from `next` (a source of 32-bit numbers), for checking the lens laws.
export function generate(lens: Lens, next: () => number): Value {
  const num = (bits: number): number => {
    let v = 0;
    for (let j = 0; j < bits; j++) v += (next() & 1) * 2 ** j;
    return v;
  };
  const gen = (l: Layout): Value => {
    if ('uint' in l) return num(l.uint);
    if ('bits' in l) return num(l.bits.length);
    if ('rgb' in l) return num(3 * l.rgb);
    if ('text' in l) return String.fromCharCode(...Array.from({ length: l.text }, () => num(8)));
    if ('array' in l) return Array.from({ length: l.array }, () => gen(l.of));
    if ('record' in l) return Object.fromEntries(l.record.map((f) => [f.name, gen(f.of)]));
    const code = gen(l.enum) as number;
    return l.names[String(code)] ?? code;
  };
  return gen(lens.view);
}

// The part of a value at `path` (array indices and field names), and a copy of a value with that part replaced.
export type Path = (number | string)[];

export function valueAt(v: Value, path: Path): Value {
  let x: Value = v;
  for (const p of path) {
    if (typeof p === 'number' && Array.isArray(x) && p >= 0 && p < x.length) x = x[p];
    else if (typeof p === 'string' && typeof x === 'object' && x !== null && !Array.isArray(x) && p in x) x = x[p];
    else throw new Error(`no part ${JSON.stringify(path)} in this value`);
  }
  return x;
}

export function withValueAt(v: Value, path: Path, part: Value): Value {
  if (path.length === 0) return part;
  const [p, ...rest] = path;
  valueAt(v, [p]);
  if (Array.isArray(v)) return v.map((x, i) => (i === p ? withValueAt(x, rest, part) : x));
  const o = v as { [f: string]: Value };
  return { ...o, [p]: withValueAt(o[p as string], rest, part) };
}
