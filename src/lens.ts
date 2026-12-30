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
//   { "array": N, "offsets": [o0, ...], "of": L }   N values of layout L; value k starts at offset ok
//   { "record": [{ "name": F, "at": B, "of": L }, ...] }   named values; field F starts at offset B
//                                         With "reads": { "by": F, "as": { "<symbol>": "<text>", ... } }, tools show the
//                                         record as the text that belongs to the symbol of its field F, an enum: in the
//                                         text, {F} stands for the field of that name, and a field that it does not
//                                         name is not shown. A symbol without a text says that the record is not used,
//                                         and tools offer to use it; the symbol of code 0 is one, where any is
//   { "enum": L, "names": { "<code>": "<symbol>", ... } } a number of layout L, shown as its symbol where it has one.
//                                         With "from": NAME, a number without a symbol picks an element of lens NAME,
//                                         whose view is an array, and tools draw the number as "indexes" says below
//   { "note": L, "above": M }             a musical note: a number of layout L. Number 0 is "rest"; any other number v
//                                         is the note v semitones above note M, both numbered as MIDI numbers notes
//                                         (69 is A4), shown by its name: "C4", "C#4" (never as a flat), "B-1"
//   { "rgb": B }                          a colour: a 3B-bit number (1 <= B <= 8) whose top B bits are red, middle B
//                                         bits green and low B bits blue, as 0xRRGGBB is for B = 8
//   { "rgb": B, "red": R, "green": G, "blue": U }   the same colour number, read from B bits from offset R for red,
//                                         B bits from offset G for green and B bits from offset U for blue
//   { "text": N }                         N characters (1 <= N <= 4096), one byte each, in order: a string of N
//                                         characters whose codes (0 to 255) are the bytes; a shorter string is encoded
//                                         with spaces after it
// Offsets are in bits, relative to where the enclosing layout starts; a lens starts at bit "at" of its target.
// A lens's "at", and the "array", "stride" and "start" of its arrays, may be a sum instead of an integer, for content
// whose place or size another part of the content gives (a header field, or a register that holds a base address):
//   { "sum": [T0, T1, ...] }              the sum of the terms; a term is an integer, or
//                                         { "lens": NAME, "path": [...], "times": K }: K times the number (a uint or
//                                         bits leaf) at that path of what lens NAME shows; lens NAME has no sums
// Such a lens is fixed (`fix`) against the contents of the lenses it names before it is read or written; a fixed
// lens is checked as every lens is, and also must not read a bit that it is fixed by. With every number its sums
// name 0, a lens must fix.
// Two optional fields of a lens relate it to another lens of the same lenses.json, whose view is an array:
//   "indexes": NAME   each number of this lens picks an element of lens NAME, and tools draw the number as that
//                     element (a colour, or a picture whose own numbers are drawn the same way; a record by its first
//                     field that can be drawn) and call it by the element's name: its first text
//   "one_per": NAME   this lens's view is an array with one element for each element of lens NAME, and tools show
//                     the two side by side
// They change only how tools show a lens, never which bits it reads or writes.
// Every bit of the target is read by at most one leaf of a lens, so encoding writes exactly the bits that decoding
// reads. That makes both lens laws hold, and test/lens.test.ts checks them for every lens: decoding an encoded value
// gives the value back, and encoding the decoded value of a content leaves the content unchanged.

import type { Design } from './ir.ts';
import { parseRoot } from './elaborate.ts';

export type Layout =
  | { uint: number }
  | { bits: number[] }
  | { array: number; stride: number; start?: number; of: Layout }
  | { array: number; offsets: number[]; of: Layout }
  | { record: { name: string; at: number; of: Layout }[]; reads?: Reads }
  | { enum: Layout; names: Record<string, string>; from?: string }
  | { note: Layout; above: number }
  | { rgb: number; red?: number; green?: number; blue?: number }
  | { text: number };

// How a record is read as a sentence (see "record" above), and the text in its parts: words, and the names of fields.
export type Reads = { by: string; as: Record<string, string> };
export const sentenceOf = (text: string): ({ words: string } | { field: string })[] =>
  text.split(/(\{[^{}]*\})/).filter((x) => x !== '').map((x) => (x.startsWith('{') ? { field: x.slice(1, -1) } : { words: x }));

// The name of a note (see "note" above), and the note of a name, or null for text that names none.
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (midi: number): string => `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
export function noteOf(name: string): number | null {
  const m = /^([A-G]#?)(-1|0|[1-9][0-9]*)$/.exec(name);
  return m && NOTE_NAMES.includes(m[1]) ? NOTE_NAMES.indexOf(m[1]) + 12 * (Number(m[2]) + 1) : null;
}
export const REST = 'rest';

export type Value = number | string | Value[] | { [field: string]: Value };

// What a content is: a host media or save memory by its host name, a memory by path, or a register by path.
export type Target = { storage: string } | { memory: string } | { register: string };

// A sum's term: an integer, or K times the number at a path of what another lens shows.
export type Term = number | { lens: string; path: Path; times: number };
// A place in a lens that a sum gives: "at" (place ["at"]), or a field of an array of the view (place ["view", ...]).
// The lens holds 0 at that place until it is fixed.
export type Measure = { place: string[]; sum: Term[] };

export type Lens = { name: string; target: Target; at: number; view: Layout; indexes?: string; one_per?: string; measures?: Measure[] };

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
    if (s.part) throw new Error(`"${t.storage}" is no target: the machine reads it in parts`);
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

// A sum: { "sum": [terms] }.
function parseSum(v: unknown, what: string): Term[] {
  if (!isObj(v)) return fail(`${what} is not a sum`);
  keysOnly(v, ['sum'], what);
  if (!Array.isArray(v.sum) || v.sum.length < 1) fail(`${what}.sum is not a list of terms`);
  return (v.sum as unknown[]).map((t, i): Term => {
    const w = `${what}.sum[${i}]`;
    if (!isObj(t)) return int(t, w);
    keysOnly(t, ['lens', 'path', 'times'], w);
    if (typeof t.lens !== 'string' || t.lens === '') fail(`${w}.lens is not the name of a lens`);
    if (!Array.isArray(t.path)) fail(`${w}.path is not a list`);
    for (const p of t.path as unknown[]) if (typeof p !== 'string' && !Number.isSafeInteger(p)) fail(`${w}.path has a part that is not a name or an index`);
    return { lens: t.lens as string, path: t.path as Path, times: int(t.times, `${w}.times`) };
  });
}

// `measures` collects the sums found in arrays, by their place within the view (`place`); none are allowed when it
// is omitted.
function parseLayout(v: unknown, what: string, measures: Measure[] = [], place: string[] = []): Layout {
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
  if ('array' in v && 'offsets' in v) {
    keysOnly(v, ['array', 'offsets', 'of'], what);
    const n = int(v.array, `${what}.array`);
    if (n < 1) fail(`${what}.array is not a positive count`);
    if (!Array.isArray(v.offsets) || v.offsets.length !== n) fail(`${what}.offsets is not a list of ${n} offsets`);
    return { array: n, offsets: (v.offsets as unknown[]).map((o, i) => int(o, `${what}.offsets[${i}]`)), of: parseLayout(v.of, `${what}.of`) };
  }
  if ('array' in v) {
    keysOnly(v, ['array', 'stride', 'start', 'of'], what);
    const size = (k: 'array' | 'stride' | 'start'): number => {
      if (!isObj(v[k])) return int(v[k], `${what}.${k}`);
      measures.push({ place: [...place, k], sum: parseSum(v[k], `${what}.${k}`) });
      return 0;
    };
    const literal = !isObj(v.array);
    const n = size('array');
    if (literal && n < 1) fail(`${what}.array is not a positive count`);
    return { array: n, stride: size('stride'), start: v.start === undefined ? 0 : size('start'), of: parseLayout(v.of, `${what}.of`, measures, [...place, 'of']) };
  }
  if ('record' in v) {
    keysOnly(v, ['record', 'reads'], what);
    if (!Array.isArray(v.record) || v.record.length < 1) fail(`${what}.record is not a list of fields`);
    const fields = (v.record as unknown[]).map((f, i) => {
      if (!isObj(f)) return fail(`${what}.record[${i}] is not an object`);
      keysOnly(f, ['name', 'at', 'of'], `${what}.record[${i}]`);
      if (typeof f.name !== 'string' || f.name === '') fail(`${what}.record[${i}].name is not a name`);
      return { name: f.name as string, at: int(f.at, `${what}.record[${i}].at`), of: parseLayout(f.of, `${what}.record[${i}].of`, measures, [...place, 'record', String(i), 'of']) };
    });
    if (new Set(fields.map((f) => f.name)).size !== fields.length) fail(`${what}.record has a field name twice`);
    return { record: fields, ...(v.reads === undefined ? {} : { reads: parseReads(v.reads, fields, what) }) };
  }
  if ('text' in v) {
    keysOnly(v, ['text'], what);
    const n = int(v.text, `${what}.text`);
    if (n < 1 || n > 4096) fail(`${what}.text is not between 1 and 4096`);
    return { text: n };
  }
  if ('rgb' in v) {
    keysOnly(v, ['rgb', 'red', 'green', 'blue'], what);
    const n = int(v.rgb, `${what}.rgb`);
    if (n < 1 || n > 8) fail(`${what}.rgb is not between 1 and 8`);
    const given = ['red', 'green', 'blue'].filter((k) => k in v).length;
    if (given === 0) return { rgb: n };
    if (given !== 3) fail(`${what} gives the offsets of some colour channels but not of all three`);
    return { rgb: n, red: int(v.red, `${what}.red`), green: int(v.green, `${what}.green`), blue: int(v.blue, `${what}.blue`) };
  }
  if ('enum' in v) {
    keysOnly(v, ['enum', 'names', 'from'], what);
    if (v.from !== undefined && (typeof v.from !== 'string' || v.from === '')) fail(`${what}.from is not the name of a lens`);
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
    return { enum: inner, names, ...(v.from === undefined ? {} : { from: v.from as string }) };
  }
  if ('note' in v) {
    keysOnly(v, ['note', 'above'], what);
    const inner = parseLayout(v.note, `${what}.note`);
    if (!('uint' in inner) && !('bits' in inner)) fail(`${what}.note is not a number layout`);
    if (('uint' in inner ? inner.uint : (inner as { bits: number[] }).bits.length) > 16) fail(`${what}.note is a number of more than 16 bits`);
    const above = int(v.above, `${what}.above`);
    if (above < 0 || above > 127) fail(`${what}.above is not a MIDI note, 0 to 127`);
    return { note: inner, above };
  }
  return fail(`${what} is not a layout`);
}

function parseReads(v: unknown, fields: { name: string; of: Layout }[], what: string): Reads {
  if (!isObj(v) || !isObj(v.as)) return fail(`${what}.reads is not { by, as }`);
  keysOnly(v, ['by', 'as'], `${what}.reads`);
  const by = fields.find((f) => f.name === v.by)?.of;
  if (!by || !('enum' in by)) return fail(`${what}.reads.by is not a field that is an enum`);
  for (const [symbol, text] of Object.entries(v.as)) {
    if (!Object.values(by.names).includes(symbol)) fail(`${what}.reads.as has "${symbol}", which is not a symbol of "${String(v.by)}"`);
    if (typeof text !== 'string') return fail(`${what}.reads.as["${symbol}"] is not text`);
    const named = sentenceOf(text).flatMap((x) => ('field' in x ? [x.field] : []));
    for (const f of named) if (!fields.some((x) => x.name === f)) fail(`${what}.reads.as["${symbol}"] names "${f}", which is not a field`);
    if (new Set(named).size !== named.length) fail(`${what}.reads.as["${symbol}"] names a field twice`);
    if (!named.includes(v.by as string)) fail(`${what}.reads.as["${symbol}"] does not name "${String(v.by)}"`);
  }
  const unused = Object.entries(by.names).filter(([, symbol]) => !(symbol in (v.as as object)));
  if (unused.length > 0 && !unused.some(([code]) => code === '0')) fail(`${what}.reads.as has no text for "${unused[0][1]}"`);
  return { by: v.by as string, as: v.as as Record<string, string> };
}

// The names of the lenses that the enums of a layout pick from.
export function picksFrom(l: Layout): string[] {
  if ('array' in l) return picksFrom(l.of);
  if ('record' in l) return [...new Set(l.record.flatMap((f) => picksFrom(f.of)))];
  return 'enum' in l && l.from !== undefined ? [l.from] : [];
}

// Reads and validates lenses.json against a root Design of its machine: one whose root is the component lenses.root
// names, with any values of its parameters.
export function parseLenses(data: unknown, design: Design): Lenses {
  if (!isObj(data)) return fail('lenses is not an object');
  keysOnly(data, ['machine', 'root', 'content', 'lenses'], 'lenses');
  if (typeof data.machine !== 'string' || typeof data.root !== 'string') fail('lenses.machine and lenses.root are names');
  if (data.root !== parseRoot(design.root).name) fail(`lenses.root is "${data.root}", not the component of the Design's root "${design.root}"`);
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
    targetBytes(design, target);
    const measures: Measure[] = [];
    let at = 0;
    if (isObj(l.at)) measures.push({ place: ['at'], sum: parseSum(l.at, `${what}.at`) });
    else at = int(l.at, `${what}.at`);
    const lens: Lens = { name: l.name as string, target, at, view: parseLayout(l.view, `${what}.view`, measures, ['view']) };
    if (measures.length > 0) lens.measures = measures;
    for (const k of ['indexes', 'one_per'] as const) {
      if (l[k] === undefined) continue;
      if (typeof l[k] !== 'string' || l[k] === '') fail(`${what}.${k} is not the name of a lens`);
      lens[k] = l[k] as string;
    }
    if (!lens.measures) checkBits(lens, targetBytes(design, target) * 8, []);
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
      other('one_per');
      // The count of a view's array: its number, or the sum that gives it.
      const count = (x: Lens) => JSON.stringify(x.measures?.find((m) => m.place.join('.') === 'view.array')?.sum ?? (x.view as { array: number }).array);
      if (!('array' in l.view) || count(l) !== count(lenses.find((x) => x.name === l.one_per)!)) fail(`lens "${l.name}" is one_per "${l.one_per}", but its view is not an array of as many elements`);
    }
    for (const from of picksFrom(l.view)) {
      const o = lenses.find((x) => x.name === from);
      if (!o) fail(`lens "${l.name}" picks from "${from}", which is not a lens`);
      if (!('array' in o!.view)) fail(`lens "${l.name}" picks from "${from}", whose view is not an array`);
    }
    for (const m of l.measures ?? []) {
      for (const t of m.sum) {
        if (typeof t === 'number') continue;
        const ref = lenses.find((x) => x.name === t.lens);
        if (!ref) fail(`lens "${l.name}" is placed by lens "${t.lens}", which is not a lens`);
        if (ref!.measures) fail(`lens "${l.name}" is placed by lens "${t.lens}", which is itself placed by sums`);
        const leaf = layoutAt(ref!.view, t.path);
        if (!leaf || !('uint' in leaf || 'bits' in leaf)) fail(`lens "${l.name}" is placed by the number at ${JSON.stringify(t.path)} of lens "${t.lens}", which shows no number there`);
      }
    }
  }
  // With every number that its sums name 0, a lens fixes.
  for (const l of lenses.filter((x) => x.measures)) {
    const zero = new Map<string, Uint8Array>();
    fix(l, lenses, (key) => {
      if (!zero.has(key)) zero.set(key, new Uint8Array(targetBytes(design, parseKey(key))));
      return zero.get(key);
    });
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

// The layout at a path of a layout (array indices and field names), or null where it has no such part.
function layoutAt(l: Layout, path: Path): Layout | null {
  let x: Layout = l;
  for (const p of path) {
    if ('array' in x && typeof p === 'number' && p >= 0 && p < x.array) x = x.of;
    else if ('record' in x && typeof p === 'string' && x.record.some((f) => f.name === p)) x = x.record.find((f) => f.name === p)!.of;
    else return null;
  }
  return x;
}

const parseKey = (key: string): Target => {
  const i = key.indexOf(':');
  return { [key.slice(0, i)]: key.slice(i + 1) } as Target;
};

// Checks that a fixed lens reads only bits inside its target's `size` bits, each at most once, and none of `avoid`.
function checkBits(lens: Lens, size: number, avoid: number[]): void {
  const seen = new Set<number>();
  const banned = new Set(avoid);
  leaves(lens.view, lens.at, (addrs) => {
    for (const a of addrs) {
      if (a < 0 || a >= size) fail(`lens "${lens.name}" reads bit ${a}, outside the ${size} bits of ${targetKey(lens.target)}`);
      if (seen.has(a)) fail(`lens "${lens.name}" reads bit ${a} twice`);
      if (banned.has(a)) fail(`lens "${lens.name}" reads bit ${a}, which places it`);
      seen.add(a);
    }
  });
}

// The lens that `lens` is in the given contents (by target key): itself when it has no sums, or else a copy with
// each sum replaced by its value there, checked as every lens is. Throws when the lens does not fit there.
export function fix(lens: Lens, lenses: Lens[] | Lenses, contentOf: (key: string) => Uint8Array | undefined): Lens {
  if (!lens.measures) return lens;
  const all = Array.isArray(lenses) ? lenses : lenses.lenses;
  const out = JSON.parse(JSON.stringify({ ...lens, measures: undefined })) as Lens;
  delete out.measures;
  const avoid: number[] = [];
  let size = -1;
  for (const m of lens.measures) {
    let v = 0;
    for (const t of m.sum) {
      if (typeof t === 'number') {
        v += t;
        continue;
      }
      const ref = all.find((x) => x.name === t.lens);
      if (!ref) throw new Error(`lens "${lens.name}" is placed by lens "${t.lens}", which is not a lens`);
      const key = targetKey(ref.target);
      const c = contentOf(key);
      if (!c) throw new Error(`lens "${lens.name}" needs the content of ${key}`);
      const n = valueAt(decode(ref, c), t.path);
      if (typeof n !== 'number') throw new Error(`lens "${lens.name}" is placed by a value of lens "${t.lens}" that is not a number`);
      v += t.times * n;
      if (key === targetKey(lens.target)) {
        size = c.length * 8;
        leaves(layoutAt(ref.view, t.path)!, ref.at + pathOffset(ref.view, t.path), (addrs) => avoid.push(...addrs));
      }
    }
    if (m.place[0] === 'view' && m.place[m.place.length - 1] === 'array' && v < 0) throw new Error(`lens "${lens.name}" has ${v} elements here`);
    let o = out as unknown as Record<string, unknown>;
    for (const p of m.place.slice(0, -1)) o = o[p] as Record<string, unknown>;
    o[m.place[m.place.length - 1]] = v;
  }
  const c = contentOf(targetKey(lens.target));
  if (!c) throw new Error(`lens "${lens.name}" needs the content of ${targetKey(lens.target)}`);
  try {
    checkBits(out, size < 0 ? c.length * 8 : size, avoid);
  } catch (e) {
    throw new Error(`${(e as Error).message.replace(/^invalid lens: /, '')} here`);
  }
  return out;
}

// The target keys of the lenses whose numbers place `lens`.
export function placedBy(lens: Lens, lenses: Lens[] | Lenses): string[] {
  const all = Array.isArray(lenses) ? lenses : lenses.lenses;
  const keys = (lens.measures ?? []).flatMap((m) => m.sum.flatMap((t) => (typeof t === 'number' ? [] : all.filter((x) => x.name === t.lens).map((x) => targetKey(x.target)))));
  return [...new Set(keys)];
}

// The bit offset, from the start of a layout, at which the part at `path` starts.
function pathOffset(l: Layout, path: Path): number {
  let x: Layout = l;
  let at = 0;
  for (const p of path) {
    if ('array' in x) {
      at += 'offsets' in x ? x.offsets[p as number] : (x.start ?? 0) + (p as number) * x.stride;
      x = x.of;
    } else if ('record' in x) {
      const f = x.record.find((r) => r.name === p)!;
      at += f.at;
      x = f.of;
    }
  }
  return at;
}

// The number layout that a leaf reads: an rgb colour is a number of 3B bits, bit j of which is bit j % B of its blue
// (j < B), green (j < 2B) or red channel.
const numberOf = (l: { uint: number } | { bits: number[] } | { rgb: number; red?: number; green?: number; blue?: number }): { uint: number } | { bits: number[] } => {
  if (!('rgb' in l)) return l;
  if (l.red === undefined) return { uint: 3 * l.rgb };
  const from = [l.blue!, l.green!, l.red];
  return { bits: Array.from({ length: 3 * l.rgb }, (_, j) => from[Math.floor(j / l.rgb)] + (j % l.rgb)) };
};

// ----- the meaning of layouts ------------------------------------------------------------------------------------

// Where element k of an array starts, from the start of the array.
const elementAt = (l: Extract<Layout, { array: number }>, k: number): number => ('offsets' in l ? l.offsets[k] : (l.start ?? 0) + k * l.stride);

// Calls f with the bit addresses of every leaf, in order (bit j of the leaf's number first).

function leaves(l: Layout, base: number, f: (addrs: number[]) => void): void {
  if ('uint' in l) f(Array.from({ length: l.uint }, (_, j) => base + j));
  else if ('rgb' in l || 'bits' in l) f(numberAddrs(numberOf(l), base));
  else if ('text' in l) for (let k = 0; k < l.text; k++) f(Array.from({ length: 8 }, (_, j) => base + 8 * k + j));
  else if ('array' in l) for (let k = 0; k < l.array; k++) leaves(l.of, base + elementAt(l, k), f);
  else if ('record' in l) for (const fl of l.record) leaves(fl.of, base + fl.at, f);
  else leaves('note' in l ? l.note : l.enum, base, f);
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
  if ('array' in l) return Array.from({ length: l.array }, (_, k) => decodeAt(l.of, bytes, base + elementAt(l, k)));
  if ('record' in l) return Object.fromEntries(l.record.map((f) => [f.name, decodeAt(f.of, bytes, base + f.at)]));
  if ('note' in l) {
    const v = readNumber(bytes, numberAddrs(l.note as { uint: number } | { bits: number[] }, base));
    return v === 0 ? REST : noteName(l.above + v);
  }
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
    v.forEach((x, k) => encodeAt(l.of, x, bytes, base + elementAt(l, k), `${what}[${k}]`));
  } else if ('record' in l) {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what} is not a record`);
    const names = l.record.map((f) => f.name);
    for (const k of Object.keys(v)) if (!names.includes(k)) throw new Error(`${what} has no field "${k}"`);
    for (const f of l.record) {
      if (!(f.name in v)) throw new Error(`${what} lacks field "${f.name}"`);
      encodeAt(f.of, v[f.name], bytes, base + f.at, `${what}.${f.name}`);
    }
  } else if ('note' in l) {
    const midi = typeof v === 'string' ? noteOf(v) : null;
    if (v !== REST && midi === null) throw new Error(`${what}: ${JSON.stringify(v)} is not "${REST}" or the name of a note, such as "C#4"`);
    if (midi !== null && midi <= l.above) throw new Error(`${what}: ${v} is below ${noteName(l.above + 1)}, the lowest note here`);
    writeNumber(bytes, numberAddrs(l.note as { uint: number } | { bits: number[] }, base), midi === null ? 0 : midi - l.above, what);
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

const unfixed = (lens: Lens): void => {
  if (lens.measures) throw new Error(`lens "${lens.name}" is placed by other lenses: fix it in the contents first`);
};

// The value that `lens` shows in `content`.
export function decode(lens: Lens, content: Uint8Array): Value {
  unfixed(lens);
  return decodeAt(lens.view, content, lens.at);
}

// `content` with the part that `lens` shows replaced by `value`; every other bit is unchanged.
export function encode(lens: Lens, value: Value, content: Uint8Array): Uint8Array {
  unfixed(lens);
  const out = content.slice();
  encodeAt(lens.view, value, out, lens.at, lens.name);
  return out;
}

// `content` with the part at `path` of what `lens` shows replaced by `part`; every other bit is unchanged.
export function encodePart(lens: Lens, path: Path, part: Value, content: Uint8Array): Uint8Array {
  unfixed(lens);
  const l = layoutAt(lens.view, path);
  if (!l) throw new Error(`lens "${lens.name}" has no part ${JSON.stringify(path)}`);
  const out = content.slice();
  encodeAt(l, part, out, lens.at + pathOffset(lens.view, path), [lens.name, ...path].join('.'));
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
    if ('note' in l) {
      const v = gen(l.note) as number;
      return v === 0 ? REST : noteName(l.above + v);
    }
    const code = gen(l.enum) as number;
    return l.names[String(code)] ?? code;
  };
  return gen(lens.view);
}

// What a value of layout l is called: the first text in it that is not blank, without the spaces around it; '' when it has none.
export function nameIn(l: Layout, v: Value): string {
  if ('text' in l) return (v as string).replace(/[\0-\x1f]/g, ' ').trim();
  if ('record' in l) return l.record.map((f) => nameIn(f.of, (v as { [f: string]: Value })[f.name])).find((n) => n !== '') ?? '';
  return '';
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
