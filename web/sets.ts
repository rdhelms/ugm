// The game sets of an arcade board: which ROMs each game's set holds and where each goes in the board's storages, so that
// a person opens a game's own archive of ROMs and UGM knows the game by them. A set is data, read by code:
// machines/<machine>/sets.json, which test/mame-sets.ts makes from the text of MAME's BSD-3-Clause drivers. It holds
// no byte of a ROM: a ROM is named by its size and its SHA-1, and the person supplies it (README, "Legal by
// construction").
//
// sets.json:
//   machine   the directory's name
//   wiring    optional: the storage that says how the cabinet's controls are wired to the board (below)
//   roms      the ROMs of all the sets, each [the name that MAME gives it, its size in bytes, its SHA-1]
//   data      optional: bytes of the board itself that differ from game to game, such as what its logic chips decode, each
//             [the storage that takes them, the bytes in hexadecimal; or, of more than
//             1,024 bytes, {"base64": the bytes in base64}]
//   glass     optional: the storage that takes the glass of the set's display (glass.ts)
//   drawings  optional: drawings of displays that are in no ROM, each an SVG text; their places come after those of `roms`
//   sets      each: `name` (MAME's, which an archive of the set bears), `title`, `year`, `maker`, `parent` (optional: the
//             name of the set whose ROMs this one shares), `root` (the machine's root for it), `wiring` (when the machine has a storage for it), `names` (optional: what the cabinet's buttons do, by the
//             control's number in the wiring; a player's button without a name does what the first player's does), `data` (optional: places in `data`), `fill` (optional:
//             by a storage's name, the byte that it holds where no ROM goes, else 0, and its size in bytes), and `loads`: each [a ROM's
//             place in `roms`, a storage, where in it the first byte goes, the first byte taken of the ROM, how many
//             bytes, and, when they are not one after another in their order, how many go together, how many bytes are
//             skipped after each such group, and 1 when each group's bytes go in the reverse order]; and, when the
//             machine has a storage for a glass, `glass`: the dots of a row, the rows, the three factors that make a segment's
//             number, and then each drawing, [its place in `roms` or `drawings`, x, y, width, height], in dots, and each
//             coat of the glass (Coat, glass.ts), [red, green, blue, 1 when it covers, else 0, x, y, width, height]
//
// The wiring: byte i, written as two hexadecimal digits, says what the board's input bit i is: bits 5..0 a control, bit 6
// no control (it is 0), bit 7 the result inverted. A control is 1 while it is held: 16 for each of four players, in the
// order of CONTROLS. A DIP switch and a setting are no control: they stand as the board's maker set them.
//
// The ways that a person's files are sets are found by `setsIn`, and `storagesOf` puts the files of one together.

import type { Pad } from './controls.ts';
import { isLarge, startOf, type FileBytes } from './files.ts';
import { glassOf, type Coat } from './glass.ts';

export type Load = [rom: number, storage: string, at: number, from: number, count: number, group?: number, skip?: number, reverse?: number];
export type Glass = { columns: number; rows: number; number: number[]; drawings: [rom: number, x: number, y: number, width: number, height: number][]; coats: Coat[] };
export type GameSet = { name: string; title: string; year: string; maker: string; parent: string | null; root: string; wiring: number[]; names: Record<number, string>; data: number[]; fill: Record<string, [byte: number, bytes: number]>; loads: Load[]; glass?: Glass };
export type Sets = { machine: string; wiring: string | null; glass?: string; drawings?: string[]; roms: [name: string, bytes: number, sha1: string][]; data: [storage: string, bytes: number[]][]; sets: GameSet[] };

export const CONTROLS = ['up', 'down', 'left', 'right', 'button 1', 'button 2', 'button 3', 'button 4', 'button 5', 'button 6', 'button 7', 'button 8', 'start', 'coin', 'service', 'tilt'];
export const CONTROL = { none: 0x40 };
export const INVERT = 0x80;
export const isButton = (control: number): boolean => control < 64 && control % 16 >= 4 && control % 16 < 12;

// The control that MAME calls by this type for this player (null: the type's own), or null when it is none of a pad's.
export function controlOf(type: string, player: number | null): number | null {
  const m = /^IPT_(?:JOYSTICK(?:LEFT)?_(UP|DOWN|LEFT|RIGHT)|BUTTON([1-8])|(START|COIN|SERVICE)([1-4])|(START))$/.exec(type);
  const right = /^IPT_JOYSTICKRIGHT_(DOWN|RIGHT|LEFT|UP)$/.exec(type);
  if (right) return 16 * ((player ?? 1) - 1) + 4 + ['DOWN', 'RIGHT', 'LEFT', 'UP'].indexOf(right[1]); // buttons 1 to 4, where a game pad has them
  if (!m) return null;
  const at = m[1] ? CONTROLS.indexOf(m[1].toLowerCase()) : m[2] ? 3 + Number(m[2]) : CONTROLS.indexOf((m[3] ?? m[5]).toLowerCase());
  return 16 * ((m[4] ? Number(m[4]) : player ?? 1) - 1) + at;
}

// A button as MAME calls it, without the player and the word button; and the names that a set keeps: not a mere number, nor what player 1's button is called too.
export const buttonName = (name: string): string => name.replace(/^(%p|P[1-4]) /, '').replace(/ Button$/, '');
export const ownNames = (names: Record<number, string>): Record<number, string> => Object.fromEntries(Object.entries(names).filter(([c, name]) => !/^Button \d+$/.test(name) && (Number(c) < 16 || names[Number(c) % 16] !== name)));

const hex = (bytes: ArrayLike<number>): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function formatSets(s: Sets): string {
  const row = (x: GameSet) => JSON.stringify({
    name: x.name, title: x.title, year: x.year, maker: x.maker, ...(x.parent === null ? {} : { parent: x.parent }), root: x.root,
    ...(s.wiring === null ? {} : { wiring: hex(x.wiring) }), ...(Object.keys(x.names).length > 0 ? { names: x.names } : {}), ...(x.data.length > 0 ? { data: x.data } : {}), ...(Object.keys(x.fill).length > 0 ? { fill: x.fill } : {}),
    loads: x.loads.map((l) => (l[5] === 1 && l[6] === 0 ? l.slice(0, 5) : l)), ...(x.glass ? { glass: [x.glass.columns, x.glass.rows, ...x.glass.number, ...x.glass.drawings, ...x.glass.coats.map((c) => [c.red, c.green, c.blue, Number(c.covers), c.x, c.y, c.width, c.height])] } : {}),
  });
  return `{\n"machine": ${JSON.stringify(s.machine)},\n${s.wiring === null ? '' : `"wiring": ${JSON.stringify(s.wiring)},\n`}${s.glass === undefined ? '' : `"glass": ${JSON.stringify(s.glass)},\n`}${s.drawings === undefined ? '' : `"drawings": ${JSON.stringify(s.drawings)},\n`}"roms": [\n${s.roms.map((r) => JSON.stringify(r)).join(',\n')}\n],\n${s.data.length > 0 ? `"data": [\n${s.data.map(([storage, bytes]) => JSON.stringify([storage, bytes.length > 1024 ? { base64: btoa(String.fromCharCode(...bytes)) } : hex(bytes)])).join(',\n')}\n],\n` : ''}"sets": [\n${s.sets.map(row).join(',\n')}\n]\n}\n`;
}

export function parseSets(data: unknown, file: string): Sets {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`); };
  const text = (v: unknown, what: string): string => (typeof v === 'string' && v !== '' ? v : fail(`${what} is not a non-empty string`));
  const whole = (v: unknown, what: string): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : fail(`${what} is not a whole number`));
  const bytes = (v: unknown, what: string): number[] => (typeof v === 'string' && /^([0-9a-f]{2})*$/.test(v) ? (v.match(/../g) ?? []).map((h) => parseInt(h, 16)) : fail(`${what} is not bytes in hexadecimal`));
  const dataBytes = (v: unknown, what: string): number[] => {
    if (typeof v !== 'object' || v === null) return bytes(v, what);
    const packed = (v as { base64: unknown }).base64;
    if (typeof packed !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(packed)) return fail(`${what} is not bytes in base64`);
    return Array.from(atob(packed), (c) => c.charCodeAt(0));
  };
  const d = data as { machine: unknown; wiring?: unknown; glass?: unknown; drawings?: unknown[]; roms: unknown[][]; data?: unknown[][]; sets: Record<string, unknown>[] };
  for (const k of Object.keys(d)) if (!['machine', 'wiring', 'glass', 'drawings', 'roms', 'data', 'sets'].includes(k)) fail(`unknown field "${k}"`);
  const roms = d.roms.map((r, i): Sets['roms'][0] => {
    if (r.length !== 3 || typeof r[2] !== 'string' || !/^[0-9a-f]{40}$/.test(r[2])) fail(`ROM ${i} is not [name, bytes, SHA-1]`);
    return [text(r[0], `ROM ${i}: name`), whole(r[1], `ROM ${i}: bytes`), r[2] as string];
  });
  if (new Set(roms.map((r) => r[2])).size !== roms.length) fail('a ROM is listed twice');
  const pictures = d.drawings?.map((x, i) => text(x, `drawing ${i}`));
  const own = (d.data ?? []).map((x, i): Sets['data'][0] => [text(x[0], `data ${i}: storage`), dataBytes(x[1], `data ${i}`)]);
  const sets = d.sets.map((s): GameSet => {
    const name = text(s.name, 'a set: name');
    for (const k of Object.keys(s)) if (!['name', 'title', 'year', 'maker', 'parent', 'root', 'wiring', 'names', 'data', 'fill', 'loads', 'glass'].includes(k)) fail(`${name}: unknown field "${k}"`);
    const uses = ((s.data ?? []) as unknown[]).map((i) => (whole(i, `${name}: data`) < own.length ? i as number : fail(`${name}: data ${i} is not in the list`)));
    const loads = (s.loads as unknown[][]).map((l): Load => {
      if (l.length !== 5 && l.length !== 8) fail(`${name}: a load has ${l.length} parts`);
      const [rom, storage, at, from, count, group = 1, skip = 0, reverse = 0] = l;
      if (whole(rom, `${name}: a load's ROM`) >= roms.length) fail(`${name}: a load of no ROM`);
      if (whole(from, `${name}: from`) + whole(count, `${name}: count`) > roms[rom as number][1]) fail(`${name}: a load takes more of ${roms[rom as number][0]} than it has`);
      if (whole(group, `${name}: group`) < 1) fail(`${name}: a group of nothing`);
      return [rom as number, text(storage, `${name}: a load's storage`), whole(at, `${name}: at`), from as number, count as number, group as number, whole(skip, `${name}: skip`), whole(reverse, `${name}: reverse`)];
    });
    const names = Object.fromEntries(Object.entries((s.names ?? {}) as Record<string, unknown>).map(([c, v]) => [/^\d+$/.test(c) && isButton(Number(c)) ? Number(c) : fail(`${name}: names: ${c} is no button`), text(v, `${name}: the name of button ${c}`)]));
    const drawn = (s.glass ?? []) as unknown[];
    if ((s.glass === undefined) !== (d.glass === undefined) || (s.glass !== undefined && drawn.length < 6)) fail(`${name}: a glass, or its storage, is missing`);
    const [columns, rows, a, b, c] = drawn.slice(0, 5).map((v) => whole(v, `${name}: glass`));
    const parts = drawn.slice(5).map((x) => (x as unknown[]).map((v) => whole(v, `${name}: a part of the glass`)));
    const onGlass = ([x, y, width, height]: number[]): boolean => x + width <= columns && y + height <= rows;
    if (parts.some((p) => (p.length !== 5 || p[0] >= roms.length + (pictures?.length ?? 0)) && (p.length !== 8 || p[3] > 1) || !onGlass(p.slice(-4)))) fail(`${name}: a part of the glass is no drawing and no coat, or is not on it`);
    const drawings = parts.filter((p) => p.length === 5) as Glass['drawings'];
    const coats = parts.filter((p) => p.length === 8).map(([red, green, blue, covers, x, y, width, height]): Coat => ({ red, green, blue, covers: covers === 1, x, y, width, height }));
    return {
      name, title: text(s.title, `${name}: title`), year: text(s.year, `${name}: year`), maker: text(s.maker, `${name}: maker`), parent: s.parent === undefined ? null : text(s.parent, `${name}: parent`),
      root: text(s.root, `${name}: root`), wiring: s.wiring === undefined && d.wiring === undefined ? [] : bytes(s.wiring, `${name}: wiring`), names, data: uses, fill: (s.fill ?? {}) as GameSet['fill'], loads, ...(s.glass === undefined ? {} : { glass: { columns, rows, number: [a, b, c], drawings, coats } }),
    };
  });
  if (new Set(sets.map((s) => s.name)).size !== sets.length) fail('two sets have the same name');
  return { machine: text(d.machine, 'machine'), wiring: d.wiring === undefined ? null : text(d.wiring, 'wiring'), ...(d.glass === undefined ? {} : { glass: text(d.glass, 'glass') }), ...(pictures ? { drawings: pictures } : {}), roms, data: own, sets };
}

// The SHA-1 (FIPS 180-4) of a file, in hexadecimal: the hash by which MAME names a ROM.
export function sha1(bytes: Uint8Array): string {
  const length = bytes.length;
  const blocks = Math.floor((length + 8) / 64) + 1;
  const tail = new Uint8Array(128); // the last one or two blocks, padded
  const whole = length - (length % 64);
  tail.set(bytes.subarray(whole));
  tail[length - whole] = 0x80;
  const end = blocks * 64 - whole;
  const view = new DataView(tail.buffer);
  view.setUint32(end - 8, Math.floor(length / 2 ** 29));
  view.setUint32(end - 4, (length * 8) >>> 0);
  const h = new Int32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
  const w = new Int32Array(80);
  for (let b = 0; b < blocks; b++) {
    const from = b * 64 < whole ? bytes : tail;
    const at = b * 64 < whole ? b * 64 : b * 64 - whole;
    for (let i = 0; i < 16; i++) w[i] = (from[at + 4 * i] << 24) | (from[at + 4 * i + 1] << 16) | (from[at + 4 * i + 2] << 8) | from[at + 4 * i + 3];
    for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
    let a = h[0], c = h[1], d = h[2], e = h[3], f = h[4];
    for (let i = 0; i < 80; i++) {
      const g = i < 20 ? ((c & d) | (~c & e)) + 0x5a827999 : i < 40 ? (c ^ d ^ e) + 0x6ed9eba1 : i < 60 ? ((c & d) | (c & e) | (d & e)) + 0x8f1bbcdc : (c ^ d ^ e) + 0xca62c1d6;
      const t = (((a << 5) | (a >>> 27)) + g + f + w[i]) | 0;
      f = e; e = d; d = (c << 30) | (c >>> 2); c = a; a = t;
    }
    h[0] += a; h[1] += c; h[2] += d; h[3] += e; h[4] += f;
  }
  return [...h].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

type File = { name: string; bytes: FileBytes; archive?: string }; // archive: the name of the archive that it came in
const hashes = new WeakMap<object, string>();
const hashOf = (f: File): string => {
  const was = hashes.get(f.bytes);
  if (was !== undefined) return was;
  const made = sha1(startOf(f.bytes));
  hashes.set(f.bytes, made);
  return made;
};

const romsOf = (all: Sets, s: GameSet): number[] => [...new Set([...s.loads, ...s.glass?.drawings ?? []].map((l) => l[0]))].filter((r) => r < all.roms.length);
// The name of a set that an archive bears.
export const bears = (f: File): string | null => f.archive?.split(/[/\\]/).at(-1)!.replace(/\.zip$/i, '').toLowerCase() ?? null;

// The files that are ROMs of the sets, by each ROM's place in the list.
function found(all: Sets, files: File[]): Map<number, File> {
  const sizes = new Set(all.roms.map((r) => r[1]));
  const byHash = new Map<string, File>();
  for (const f of files) if (!isLarge(f.bytes) && sizes.has(f.bytes.length)) byHash.set(hashOf(f), f);
  const out = new Map<number, File>();
  if (byHash.size > 0) all.roms.forEach((r, i) => { const f = byHash.get(r[2]); if (f) out.set(i, f); });
  return out;
}

// files: its ROMs, among the person's. checked: how much of the files says that they are the set (Way, ways.ts): every byte
// of them, and more than any rule can fix when an archive bears its name.
export type SetFound = { set: GameSet; files: File[]; checked: number };

// The sets whose ROMs are all among the files: those whose name an archive among them bears, when there is one, and
// otherwise every one, but of two sets of the same ROMs only the first, and none whose ROMs are only some of another's.
export function setsIn(all: Sets, files: File[]): SetFound[] {
  const roms = found(all, files);
  if (roms.size === 0) return [];
  const whole = all.sets.map((set) => ({ set, need: romsOf(all, set) })).filter((x) => x.need.every((r) => roms.has(r)));
  const names = new Set(files.map(bears));
  const named = whole.filter((x) => names.has(x.set.name));
  const kept = named.length > 0 ? named : whole.filter((x, i) => !whole.some((y, k) => k !== i && x.need.every((r) => y.need.includes(r)) && (y.need.length > x.need.length || k < i)));
  return kept.map(({ set, need }) => ({ set, files: need.map((r) => roms.get(r)!), checked: need.reduce((n, r) => n + all.roms[r][1], named.length > 0 ? 2 ** 40 : 0) }));
}

// The set that the files are the most of, of which some ROMs are missing, or null: the one whose name an archive among
// them bears, and otherwise the one that lacks the fewest. lacks: the names of its missing ROMs. inParent: whether all
// of them are ROMs of its parent, which come in the parent's archive.
export function nearestSet(all: Sets, files: File[]): { set: GameSet; lacks: string[]; inParent: boolean } | null {
  const roms = found(all, files);
  if (roms.size === 0) return null;
  const names = new Set(files.map(bears));
  const near = all.sets.map((set) => { const need = romsOf(all, set); return { set, need, lacks: need.filter((r) => !roms.has(r)) }; }).filter((x) => x.lacks.length < x.need.length)
    .sort((a, b) => Number(names.has(b.set.name)) - Number(names.has(a.set.name)) || a.lacks.length - b.lacks.length)[0];
  if (!near || near.lacks.length === 0) return null;
  const parent = all.sets.find((s) => s.name === near.set.parent);
  const parents = parent ? romsOf(all, parent) : [];
  return { set: near.set, lacks: near.lacks.map((r) => all.roms[r][0]), inParent: near.lacks.every((r) => parents.includes(r)) };
}

// The content of each storage of the board that a set fills, from the files of the set (by each ROM's place in the list).
export function storagesOf(all: Sets, set: GameSet, rom: (index: number) => Uint8Array): Record<string, Uint8Array> {
  const size = new Map<string, number>();
  for (const [, storage, at, , count, group = 1, skip = 0] of set.loads) size.set(storage, Math.max(size.get(storage) ?? 0, at + Math.ceil(count / group) * (group + skip) - skip));
  for (const [storage, [, n]] of Object.entries(set.fill)) size.set(storage, Math.max(size.get(storage) ?? 0, n));
  const out: Record<string, Uint8Array> = { ...(all.wiring === null ? {} : { [all.wiring]: Uint8Array.from(set.wiring) }), ...Object.fromEntries(set.data.map((i) => [all.data[i][0], Uint8Array.from(all.data[i][1])])) };
  for (const [storage, n] of size) out[storage] = new Uint8Array(n).fill(set.fill[storage]?.[0] ?? 0);
  for (const [index, storage, at, from, count, group = 1, skip = 0, reverse = 0] of set.loads) {
    const file = rom(index), to = out[storage];
    if (group === 1 && skip === 0) { to.set(file.subarray(from, from + count), at); continue; }
    for (let i = 0, o = at; i < count; i += group, o += group + skip) for (let k = 0; k < group; k++) to[o + k] = file[from + i + (reverse ? group - 1 - k : k)];
  }
  if (all.glass !== undefined && set.glass) out[all.glass] = glassOf(set.glass.drawings.map(([index, x, y, width, height]) => ({ svg: index < all.roms.length ? rom(index) : new TextEncoder().encode(all.drawings![index - all.roms.length]), x, y, width, height })), set.glass.columns, set.glass.rows, set.glass.number, set.glass.coats);
  return out;
}

export const contentOf = (all: Sets, found: SetFound): Record<string, Uint8Array> => {
  const roms = romsOf(all, found.set);
  return storagesOf(all, found.set, (i) => startOf(found.files[roms.indexOf(i)].bytes));
};

// What the players of a cabinet wired so hold, when the switches of the board's input bits in `closed` are closed (one
// bit for each input bit, from `first`): p1 to p4 of machines/cabinet.
export function holding(wiring: ArrayLike<number>, closed: number, first = 0): number[] {
  const p = [0, 0, 0, 0];
  for (let i = 0; i < 32; i++) {
    const w = wiring[first + i] ?? CONTROL.none;
    if (Math.floor(closed / 2 ** i) % 2 === 1 && (w & CONTROL.none) === 0) p[(w >> 4) & 3] |= 1 << (w & 15);
  }
  return p;
}

// The pads of a board's description, `p1` to `p4`, as the cabinet of a set has them: only the controls that it is wired for, or that turn
// one of its dials, sticks and pedals (cabinet_axes), with the names that the set gives its buttons. A last pad without any is left out.
export function cabinetPads(all: Sets, set: GameSet, pads: Pad[]): Pad[] {
  const axes = set.data.map((i) => all.data[i]).filter(([storage]) => storage === 'turns').flatMap(([, bytes]) => bytes.filter((_, i) => i % 12 < 2));
  const used = new Set([...set.wiring, ...axes].filter((w) => (w & CONTROL.none) === 0).map((w) => w & 0x3f));
  const out = pads.map((p): Pad => {
    const player = /^p([1-4])$/.exec(p.input);
    if (!player || all.wiring === null) return p;
    const first = 16 * (Number(player[1]) - 1);
    const has = (bit: number | null | undefined): boolean => bit != null && used.has(first + bit);
    const directions = p.directions && Object.fromEntries(Object.entries(p.directions).map(([d, bit]) => [d, has(bit) ? bit : null])) as Pad['directions'];
    const labels = new Map(p.buttons.map((b) => [b.bit, b.label]));
    for (let bit = 4; bit < 12; bit++) {
      const name = set.names[first + bit] ?? set.names[bit] ?? labels.get(bit) ?? `Button ${bit - 3}`;
      if (has(bit)) labels.set(bit, name);
    }
    const buttons = [...labels].filter(([bit]) => has(bit)).sort(([a], [b]) => a - b).map(([bit, label]) => ({ bit, label }));
    return { ...p, directions: directions && Object.values(directions).some((bit) => bit !== null) ? directions : null, buttons };
  });
  while (out.length > 1 && out.at(-1)!.directions === null && out.at(-1)!.buttons.length === 0 && out.at(-1)!.sticks.length === 0) out.pop();
  return out;
}
