// Mods: a person's changes to a machine's content, kept apart from that content.
//
// A mod names the machine, the SHA-256 fingerprint of each base content it changes or that places a lens it edits
// through (by target key, see lens.ts),
// and a list of edits, applied in order:
//   { "lens": NAME, "path": [...], "value": V }       the part at path of what lens NAME shows becomes V
//   { "target": KEY, "offset": N, "bytes": "HEX" }    the bytes at byte offset N of the target become these
// A mod may also hold rules: source text in the description language that declares `rules` for the machine
// (syntax.ts), which run beside the machine's own from its first tick. They name the state of the running machine that
// they read and write by its place, so a mod with rules names in `base` the content of the game that keeps it there.
// A mod holds only what its maker wrote: new values, never the base content. diffMod makes raw edits only of
// changed bytes, and checkMod rejects a mod whose raw edits repeat the base or whose effect contains a run of base
// content. Applying a mod needs the person's own base content, and fails unless every fingerprint matches; it is
// deterministic, and returns an Undo (which does hold base bytes, so it stays with the person and is not a mod).
// Mods made against the same base compose by concatenating their edits.

import type { Design } from './ir.ts';
import { formatRoot, parseRoot, type Source } from './elaborate.ts';
import { parse } from './syntax.ts';
import type { Executor } from './executor.ts';
import type { Session } from './host.ts';
import { decode, encodePart, fix, placedBy, targetBytes, targetKey, targetMemory, type Lenses, type Path, type Target, type Value } from './lens.ts';
import { partOf, sha256Of, type Medium } from './content.ts';
import { sha256 } from './sha256.ts';

export const MOD_FORMAT = 'ugm mod 0';

export type Edit = { lens: string; path: Path; value: Value } | { target: string; offset: number; bytes: string };
export type Mod = { format: typeof MOD_FORMAT; machine: string; base: Record<string, string>; edits: Edit[]; rules?: string };

// Contents by target key.
export type Contents = Map<string, Uint8Array>;

// What applying a mod changed: for each target, the earlier bytes of each changed run. It holds base content.
export type Undo = { machine: string; runs: { target: string; offset: number; bytes: Uint8Array }[] };

// The smallest run of changed bytes that checkMod compares with the base content.
export const BASE_RUN = 8;

export const fingerprint = (bytes: Uint8Array): string => sha256(bytes);

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function unhex(s: string, what: string): Uint8Array {
  if (!/^([0-9a-f]{2})+$/.test(s)) throw new Error(`${what} is not lowercase hexadecimal bytes`);
  return Uint8Array.from(s.match(/../g)!, (h) => parseInt(h, 16));
}

export function parseTargetKey(key: string): Target {
  const m = /^(storage|memory|register):(.+)$/.exec(key);
  if (!m) throw new Error(`"${key}" is not a target key`);
  return { [m[1]]: m[2] } as Target;
}

// Reads and validates a mod file's content.
export function parseMod(data: unknown): Mod {
  const fail = (why: string): never => { throw new Error(`invalid mod: ${why}`); };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return fail('not an object');
  const d = data as Record<string, unknown>;
  for (const k of Object.keys(d)) if (!['format', 'machine', 'base', 'edits', 'rules'].includes(k)) fail(`unknown field "${k}"`);
  if (d.format !== MOD_FORMAT) fail(`format is not "${MOD_FORMAT}"`);
  if (typeof d.machine !== 'string' || d.machine === '') fail('machine is not a name');
  if (typeof d.base !== 'object' || d.base === null || Array.isArray(d.base)) return fail('base is not an object');
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(d.base)) {
    parseTargetKey(k);
    if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) fail(`base["${k}"] is not a SHA-256 fingerprint`);
    base[k] = v as string;
  }
  if (!Array.isArray(d.edits)) return fail('edits is not a list');
  const edits = (d.edits as unknown[]).map((e, i): Edit => {
    if (typeof e !== 'object' || e === null || Array.isArray(e)) return fail(`edits[${i}] is not an object`);
    const o = e as Record<string, unknown>;
    if ('lens' in o) {
      for (const k of Object.keys(o)) if (!['lens', 'path', 'value'].includes(k)) fail(`edits[${i}] has unknown field "${k}"`);
      if (typeof o.lens !== 'string' || !Array.isArray(o.path) || !('value' in o)) fail(`edits[${i}] is not a lens edit`);
      for (const p of o.path as unknown[]) if (typeof p !== 'string' && !Number.isSafeInteger(p)) fail(`edits[${i}].path has a part that is not a name or an index`);
      return { lens: o.lens as string, path: o.path as Path, value: o.value as Value };
    }
    for (const k of Object.keys(o)) if (!['target', 'offset', 'bytes'].includes(k)) fail(`edits[${i}] has unknown field "${k}"`);
    if (typeof o.target !== 'string' || !(o.target in base)) fail(`edits[${i}].target has no fingerprint in base`);
    if (!Number.isSafeInteger(o.offset) || (o.offset as number) < 0) fail(`edits[${i}].offset is not a byte offset`);
    if (typeof o.bytes !== 'string') fail(`edits[${i}].bytes is not hexadecimal bytes`);
    unhex(o.bytes as string, `edits[${i}].bytes`);
    return { target: o.target as string, offset: o.offset as number, bytes: o.bytes as string };
  });
  const mod: Mod = { format: MOD_FORMAT, machine: d.machine as string, base, edits };
  if (d.rules !== undefined) {
    if (typeof d.rules !== 'string') return fail('rules is not a text');
    if (rulesIn(d.rules).length === 0) fail('rules declares no rules');
    mod.rules = d.rules;
  }
  return mod;
}

// The file that a mod's rules are, among a machine's sources.
export const RULES_FILE = 'rules.ugm';

// The names of the rules that a text declares, in its order.
export const rulesIn = (text: string): string[] => parse(text, RULES_FILE).flatMap((d) => (d.k === 'rules' ? [d.name] : []));

// The description whose root is `root` of `sources` with every one of the rules that `text` declares, in its order.
export function withRules(sources: readonly Source[], root: string, text: string): { sources: Source[]; root: string } {
  const { name, params, rules } = parseRoot(root);
  return { sources: [...sources, { file: RULES_FILE, text }], root: formatRoot(name, params, [...rules, ...rulesIn(text)]) };
}

function lensOf(lenses: Lenses, name: string): Lenses['lenses'][number] {
  const l = lenses.lenses.find((x) => x.name === name);
  if (!l) throw new Error(`machine ${lenses.machine} has no lens "${name}"`);
  return l;
}

// The target key an edit changes.
export function editTarget(e: Edit, lenses: Lenses): string {
  return 'lens' in e ? targetKey(lensOf(lenses, e.lens).target) : e.target;
}

// The contents, by target key, that a mod's rules can name in its base and no edit can change: those of the media that the
// machine reads in parts (ir.ts, Storage).
export type Media = ReadonlyMap<string, Uint8Array | Medium>;

// Applies a mod to the person's own contents. Fails, changing nothing, unless every base fingerprint matches.
export function applyMod(mod: Mod, contents: Contents, lenses: Lenses, media: Media = new Map()): { contents: Contents; undo: Undo } {
  if (mod.machine !== lenses.machine) throw new Error(`the mod is for machine ${mod.machine}, the lenses for ${lenses.machine}`);
  for (const [key, fp] of Object.entries(mod.base)) {
    const c = contents.get(key) ?? media.get(key);
    if (!c) throw new Error(`the mod changes ${key}, which was not given`);
    if (sha256Of(c) !== fp) throw new Error(`${key} is not the content this mod was made for`);
  }
  const out: Contents = new Map([...contents].map(([k, v]) => [k, v.slice()]));
  for (const e of mod.edits) {
    const key = editTarget(e, lenses);
    if (!(key in mod.base)) throw new Error(`an edit changes ${key}, which has no fingerprint in the mod`);
    const c = out.get(key);
    if (!c) throw new Error(`an edit changes ${key}, which the machine reads in parts`);
    if ('lens' in e) {
      // A lens placed by other content is fixed in the content as the edits before this one left it; that content
      // must have a fingerprint too, so that the edit lands where its maker saw it.
      const spec = lensOf(lenses, e.lens);
      for (const k of placedBy(spec, lenses)) if (!(k in mod.base)) throw new Error(`lens "${e.lens}" is placed by ${k}, which has no fingerprint in the mod`);
      const lens = fix(spec, lenses, (k) => out.get(k));
      out.set(key, encodePart(lens, e.path, e.value, c));
    } else {
      const b = unhex(e.bytes, 'bytes');
      if (e.offset + b.length > c.length) throw new Error(`an edit writes past the end of ${key}`);
      c.set(b, e.offset);
    }
  }
  const runs: Undo['runs'] = [];
  for (const key of Object.keys(mod.base).filter((k) => contents.has(k))) {
    for (const r of changedRuns(contents.get(key)!, out.get(key)!)) runs.push({ target: key, offset: r.offset, bytes: contents.get(key)!.slice(r.offset, r.offset + r.length) });
  }
  return { contents: out, undo: { machine: mod.machine, runs } };
}

export function applyUndo(undo: Undo, contents: Contents): Contents {
  const out: Contents = new Map([...contents].map(([k, v]) => [k, v.slice()]));
  for (const r of undo.runs) {
    const c = out.get(r.target);
    if (!c) throw new Error(`${r.target} was not given`);
    c.set(r.bytes, r.offset);
  }
  return out;
}

// One mod with the edits and the rules of a, then those of b. Both must be for the same machine and the same base contents.
export function compose(a: Mod, b: Mod): Mod {
  if (a.machine !== b.machine) throw new Error('the mods are for different machines');
  const base = { ...a.base };
  for (const [k, fp] of Object.entries(b.base)) {
    if (k in base && base[k] !== fp) throw new Error(`the mods were made for different contents of ${k}`);
    base[k] = fp;
  }
  const rules = [a.rules, b.rules].filter((x) => x !== undefined);
  return { format: MOD_FORMAT, machine: a.machine, base, edits: [...a.edits, ...b.edits], ...(rules.length > 0 ? { rules: rules.join('\n') } : {}) };
}

function changedRuns(a: Uint8Array, b: Uint8Array): { offset: number; length: number }[] {
  const runs: { offset: number; length: number }[] = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    let j = i;
    while (j < a.length && a[j] !== b[j]) j++;
    runs.push({ offset: i, length: j - i });
    i = j;
  }
  return runs;
}

// The lens edits that turn `before` into `after`, two values that lens `lens` shows: one edit for each number or
// symbol that differs, at its path, holding only the new value.
export function lensEdits(lens: string, before: Value, after: Value, path: Path = []): Edit[] {
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length !== after.length) throw new Error(`${lens}: the values have different lengths at ${JSON.stringify(path)}`);
    return before.flatMap((b, i) => lensEdits(lens, b, after[i], [...path, i]));
  }
  if (typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after)) {
    return Object.keys(before).flatMap((k) => lensEdits(lens, before[k], after[k], [...path, k]));
  }
  return before === after ? [] : [{ lens, path, value: after }];
}

// A mod of raw edits that turns `base` into `edited`: one edit per run of changed bytes, holding only new bytes.
export function diffMod(machine: string, base: Contents, edited: Contents): Mod {
  const mod: Mod = { format: MOD_FORMAT, machine, base: {}, edits: [] };
  for (const [key, b] of base) {
    const e = edited.get(key);
    if (!e || e.length !== b.length) throw new Error(`${key} has no edited content of the same length`);
    const runs = changedRuns(b, e);
    if (runs.length === 0) continue;
    mod.base[key] = fingerprint(b);
    for (const r of runs) mod.edits.push({ target: key, offset: r.offset, bytes: hex(e.subarray(r.offset, r.offset + r.length)) });
  }
  return mod;
}

// What is wrong with a mod as something to share: each problem, or none. A raw edit must not write a byte that the
// base already holds at that place, and no BASE_RUN changed bytes in a row of the mod's effect may appear anywhere
// in a base content it names; nor may the numbers that the rules list, as bytes, unless all BASE_RUN are the same.
export function checkMod(mod: Mod, base: Contents, lenses: Lenses, media: Media = new Map()): string[] {
  const problems: string[] = [];
  let applied: Contents;
  try {
    applied = applyMod(mod, base, lenses, media).contents;
  } catch (e) {
    return [(e as Error).message];
  }
  for (const e of mod.edits) {
    if ('lens' in e) continue;
    const b = unhex(e.bytes, 'bytes');
    const c = base.get(e.target)!;
    for (let i = 0; i < b.length; i++) {
      if (b[i] === c[e.offset + i]) {
        problems.push(`a raw edit of ${e.target} repeats the base byte at offset ${e.offset + i}`);
        break;
      }
    }
  }
  // Each run of BASE_RUN bytes that the mod would give someone, and what holds the run in the mod.
  const runs = new Map<string, string>();
  const note = (run: Uint8Array, where: string): void => {
    const k = hex(run);
    if (!runs.has(k)) runs.set(k, where);
  };
  for (const key of Object.keys(mod.base).filter((k) => base.has(k))) {
    const after = applied.get(key)!;
    for (const r of changedRuns(base.get(key)!, after)) {
      for (let i = r.offset; i + BASE_RUN <= r.offset + r.length; i++) note(after.subarray(i, i + BASE_RUN), `the change to ${key} repeats ${BASE_RUN} bytes of base content`);
    }
  }
  for (const { what, bytes } of mod.rules === undefined ? [] : listed(mod.rules)) {
    for (let i = 0; i + BASE_RUN <= bytes.length; i++) {
      const run = bytes.subarray(i, i + BASE_RUN);
      if (run.some((x) => x !== run[0])) note(run, `the rules repeat ${BASE_RUN} bytes of base content in ${what}`);
    }
  }
  return [...problems, ...repeated(runs, Object.keys(mod.base).map((k) => base.get(k) ?? media.get(k)!))];
}

// What `runs` says of those of its runs (as hex) that are anywhere in `contents`, each thing it says once.
const BLOCK = 2 ** 20; // how much of a content is looked through at once
function repeated(runs: Map<string, string>, contents: (Uint8Array | Medium)[]): string[] {
  if (runs.size === 0) return [];
  const starts = new Uint8Array(65536); // by a run's first two bytes, so that few places need more than a look
  for (const k of runs.keys()) starts[parseInt(k.slice(0, 4), 16)] = 1;
  const found = new Set<string>();
  for (const x of contents) for (let at = 0; at + BASE_RUN <= x.length; at += BLOCK) {
    const c = partOf(x, at, BLOCK + BASE_RUN - 1);
    for (let i = 0; i + BASE_RUN <= c.length; i++) {
      if (starts[(c[i] << 8) | c[i + 1]] === 0) continue;
      const k = hex(c.subarray(i, i + BASE_RUN));
      if (runs.has(k)) found.add(k);
    }
  }
  return [...new Set([...runs].filter(([k]) => found.has(k)).map(([, where]) => where))];
}

// The content that rules could hold: the values of each of their tables, and each number of more than 32 bits, as bytes
// in either order.
function listed(rules: string): { what: string; bytes: Uint8Array }[] {
  const out: { what: string; bytes: Uint8Array }[] = [];
  const add = (what: string, values: bigint[], per: number): void => {
    const low = Uint8Array.from(values.flatMap((v) => Array.from({ length: per }, (_, j) => Number((v >> BigInt(8 * j)) & 0xffn))));
    const high = Uint8Array.from(values.flatMap((v) => Array.from({ length: per }, (_, j) => Number((v >> BigInt(8 * (per - 1 - j))) & 0xffn))));
    out.push({ what, bytes: low }, { what, bytes: high });
  };
  const bytesIn = (v: bigint): number => Math.max(1, Math.ceil(v.toString(2).length / 8));
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (typeof x !== 'object' || x === null) return;
    const n = x as { k?: string; name?: string; init?: unknown; num?: { value: bigint } };
    if (n.k === 'num' && n.num!.value > 0xffffffffn) add(`the number ${n.num!.value}`, [n.num!.value], bytesIn(n.num!.value));
    if (n.k === 'const' && Array.isArray(n.init)) {
      const values = (n.init as { k: string; num?: { value: bigint } }[]).map((i) => (i.k === 'num' ? i.num!.value : 0n));
      add(`the table "${n.name}"`, values, Math.max(1, ...values.map(bytesIn)));
    }
    Object.values(x).forEach(walk);
  };
  walk(parse(rules, RULES_FILE));
  return out;
}

// ----- contents of a running machine -----------------------------------------------------------------------------

// The bytes of a target in an executor's state: ceil(width / 8) bytes per element (or for the register),
// little-endian, as the host boundary encodes memories.
export function readTarget(x: Executor, design: Design, t: Target): Uint8Array {
  const out = new Uint8Array(targetBytes(design, t));
  if ('register' in t) {
    let v = x.reg(t.register);
    for (let i = 0; i < out.length; i++, v >>= 8n) out[i] = Number(v & 0xffn);
    return out;
  }
  const slot = targetMemory(design, t);
  const per = Math.ceil(design.mems[slot].width / 8);
  if (design.mems[slot].width <= 32) {
    const cells = new Uint32Array(design.mems[slot].size);
    x.copyMemory(slot, cells);
    for (let i = 0; i < cells.length; i++) for (let j = 0; j < per; j++) out[i * per + j] = (cells[i] >>> (8 * j)) & 0xff;
    return out;
  }
  for (let i = 0; i < design.mems[slot].size; i++) {
    let v = x.memValue(slot, i);
    for (let j = 0; j < per; j++, v >>= 8n) out[i * per + j] = Number(v & 0xffn);
  }
  return out;
}

const fromBytes = (b: Uint8Array): bigint => b.reduceRight((v, x) => (v << 8n) | BigInt(x), 0n);

// Writes contents into a session: storage through the host boundary (so the input log records it), memories and
// registers into the state directly (a state edit, which gives a new starting state rather than an input). A storage whose
// length the machine keeps keeps it, unless its content now goes on past it.
export function writeContents(session: Session, contents: Contents, label: (storage: string) => string | null = () => null): void {
  const d = session.design;
  for (const [key, bytes] of contents) {
    const t = parseTargetKey(key);
    if (bytes.length !== targetBytes(d, t)) throw new Error(`${key} holds ${targetBytes(d, t)} bytes, not ${bytes.length}`);
    if ('storage' in t) {
      const { mem, length } = [...d.host.media, ...d.host.save].find((x) => x.name === t.storage)!;
      const per = Math.ceil(d.mems[mem].width / 8);
      let end = bytes.length;
      if (length !== null) {
        while (end > 0 && bytes[end - 1] === 0) end--;
        end = Math.max(Math.ceil(end / per), Number(session.machine.regValue(length))) * per;
      }
      session.load(t.storage, bytes.subarray(0, end), label(t.storage) ?? undefined);
    } else if ('register' in t) {
      session.machine.setReg(t.register, fromBytes(bytes));
    } else {
      const slot = targetMemory(d, t);
      const per = Math.ceil(d.mems[slot].width / 8);
      for (let i = 0; i < d.mems[slot].size; i++) session.machine.setMemValue(slot, i, fromBytes(bytes.subarray(i * per, i * per + per)));
    }
  }
}

export function readContents(session: Session, keys: string[]): Contents {
  return new Map(keys.map((k) => [k, readTarget(session.machine, session.design, parseTargetKey(k))]));
}
