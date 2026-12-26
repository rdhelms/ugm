// Runs the programs with which cleancart.nds judges a Nintendo DS (https://github.com/devgyurak/cleancart.nds,
// Apache-2.0; ten games written in 2026, each with programs that show one scene, or play the whole game by themselves)
// on machines/nds. A program leaves the numbers that it measured in the main memory, and the expected.json of its game
// says what each of them must be and what says so (`source`). The files are the publisher's releases, each named in
// RELEASES by its SHA-256, and are never stored here.
//
// Two checks judge the numbers, by who says what they must be:
// - nds-cleancart: those that GBATEK (the published specification of the console, by Martin Korth), a program's own
//   logic or a report about another implementation says.
// - nds-cleancart-console: those that the publisher measured on a DS Lite.
// The unit is the program, and its cases are its items.
// The items that the publisher calls unconfirmed judge nothing, and neither do those that a program says do not apply.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Design } from '../src/ir.ts';
import { sha256 } from '../src/sha256.ts';
import { unzip } from './formats.ts';
import { design, FRAME, powerOn, words } from './nds-console.ts';

// judge, demos: the SHA-256 of the archive with the game's expected.json, and of the archive with its programs where
// the first does not have them.
type Release = { game: string; version: string; judge: string; demos?: string };
const RELEASES: Release[] = [
  { game: 'buoyane', version: '1.0.0', judge: '0cb43b23617d265abe9ce1bd136f85263ec3998ea9102f0999bcea0a3cb06982' },
  { game: 'corvane', version: '1.0.0', judge: '20a6c75018266f7fda0be51767bd8ce3e1d366736d813322e1842c7d5def0e29', demos: '37d38c89da5bef34182856d5551f625dadd9056367c7e766e30a88bcc5102cd1' },
  { game: 'elevane', version: '1.0.0', judge: '8ce638c291c3c5c0b3184cb48a42314cd6fb76ca4d62dcf23af1e7de6dd612ee' },
  { game: 'heddlemere', version: '1.0.1', judge: '3dca5165c0afbd1cd1593ea8d8a40461d49834bf24079fb1204daa7457e788c1' },
  { game: 'hushwell', version: '1.0.0', judge: '9452a3f4f9b1b3226237b3418a221e4128216718ef37112940bafb8916fb802b', demos: '82c12e067956dd6fc731e330963c52c2d6a2997a9f69d32750f52e6d02aae6c2' },
  { game: 'ledgerine', version: '1.0.1', judge: 'cdd0438529c04a9251afeb7d2285848f7e0044e6804ba44a9884bb7beffcd994' },
  { game: 'lightenette', version: '1.0.0', judge: '376a9f49ef75ae1a71be6f8aa491a7ed808c602410a1a1ab1dd2dee74429a1b8' },
  { game: 'paneveil', version: '1.0.0', judge: 'cfe25a8c79e435c1447923dec6f6479b10ffff09807f26eca83ecac2cacdae95' },
  { game: 'pendulane', version: '1.0.0', judge: 'd4f6225efe1550f5fe312fd66a600b152e69ded3f97211152444724624102b43' },
  { game: 'tonewick', version: '1.0.0', judge: '9f0757ad1c41917645c1cd1701a49f0bf0eb7e5f9867d3ac7491dfd7846d0ab9' },
];

// An item of an expected.json, whose LEVELS.md and judge.py say what its fields mean.
type Item = {
  id: string; source: string; role: string; values: number[]; check: string; boots?: string[]; demo?: string;
  expect: number | number[]; min: number; max: number; mask: number; bit: number; tolerance?: number; signed?: boolean; pack?: string;
  done?: { value: number; mask: number }; not_value?: number; unlike?: number; pixels?: unknown;
  requires?: { value: number; bit: number }; na_when?: [number, number];
};
type Expected = {
  items: Item[]; block: { magic: number; act_ids?: Record<string, number> };
  boots?: Record<string, { item_id: number; frames?: number }>; demos?: Record<string, number>; boot?: { item_id: number };
};

const BLOCK = 0x0237f000; // where a program leaves its numbers: the block's magic number, which program it is, the frame, then the numbers
const BLOCK_WORDS = 256;
const LEAST = 240; // frames: a program that shows one scene writes its numbers in its 120th
const MOST = 4000; // frames within which a game that plays by itself must have ended
const LOOK = 10; // frames between two looks at the block
const NOW = 1798297200n; // the time of the console's clock, in seconds since 1970

// Whether the numbers are what an item says, or null where the program says that the item does not apply.
function holds(it: Item, all: number[]): boolean | null {
  if (it.requires && !((all[it.requires.value] >>> it.requires.bit) & 1)) return null;
  if (it.na_when && all[it.na_when[0]] === it.na_when[1]) return null;
  const v = it.values.map((k) => (it.signed ? all[k] | 0 : all[k]));
  const near = it.tolerance ?? 0;
  if (it.not_value !== undefined && v.includes(it.not_value)) return false;
  if (it.done && ((all[it.done.value] & it.done.mask) >>> 0) !== it.done.mask) return false;
  if (it.pixels && v.some((x) => x > 0x7fff)) return false;
  const bytes = (x: number): number[] => [x & 255, (x >> 8) & 255, (x >> 16) & 255];
  switch (it.check) {
    case 'eq': {
      const parts = (x: number): number[] => (it.pack === 'u8x3' ? bytes(x) : [x]);
      const [got, want] = Array.isArray(it.expect) ? [v, it.expect] : [parts(v[0]), parts(it.expect)];
      return want.every((w, k) => Math.abs(got[k] - w) <= near);
    }
    case 'seam_rows': { const [a, b, c] = bytes(v[0]); return a === 0 && b === 0 && c > 0; }
    case 'gt': case 'all_gt': return Math.min(...v) > (it.expect as number) - near;
    case 'range': return v[0] >= it.min - near && v[0] <= it.max + near;
    case 'span': return v[1] - v[0] >= it.min - near && v[1] - v[0] <= it.max + near;
    case 'all_equal': return Math.max(...v) - Math.min(...v) <= near && (it.unlike === undefined || v[0] !== all[it.unlike]);
    case 'same': return v.every((x) => x === v[0]);
    case 'differ': case 'ne': return v[0] !== v[1];
    case 'mask': return ((v[0] & it.mask) >>> 0) === it.expect;
    case 'bit': return ((v[0] >>> it.bit) & 1) === 1;
  }
  throw new Error(`"${it.id}" is judged by "${it.check}", which this check does not know`);
}

type Opened = { expected: Expected; files: Map<string, Uint8Array> };

async function open(env: CheckEnv, r: Release): Promise<Opened> {
  const files = new Map<string, Uint8Array>();
  for (const [kind, hash] of [['judge', r.judge], ['demos', r.demos]] as const) {
    if (!hash) continue;
    const name = `${r.game}-v${r.version}`;
    const archive = await env.fetch(`https://github.com/devgyurak/cleancart.nds/releases/download/${name}/${name}-${kind}.zip`);
    if (sha256(archive) !== hash) throw new Error(`${name}-${kind}.zip is not the file with SHA-256 ${hash}`);
    for (const [path, bytes] of await unzip(archive)) files.set(path.slice(path.lastIndexOf('/') + 1), bytes);
  }
  const text = files.get('expected.json');
  if (!text) throw new Error(`no expected.json of ${r.game}`);
  return { expected: JSON.parse(new TextDecoder().decode(text)) as Expected, files };
}

// The name that expected.json gives a program, and the items that judge it.
const nameOf = (game: string, file: string): string => file.slice(game.length + 1, -'.nds'.length);
const isConsole = (it: Item): boolean => it.source.startsWith('hw:');
const judges = (it: Item): boolean => it.source !== 'unconfirmed' && it.role !== 'relocate';
function itemsOf(e: Expected, name: string): Item[] {
  return e.items.filter((it) => judges(it) && (it.boots ? it.boots.includes(name) : it.demo ? it.demo === name : e.boot !== undefined && name === 'rehearsal'));
}

// Plays a program until it has left its numbers, and gives them, or says why there are none.
function play(of: Design, e: Expected, name: string, rom: Uint8Array): number[] | string {
  const s = powerOn(of, rom);
  s.setInput('now', NOW);
  let frame = 0;
  if (name === 'io-touch') {
    // It measures the stylus, which touches the lower screen at (120, 100) for 20 frames.
    s.run(FRAME * 30);
    s.setInput('pointer_x', 120n);
    s.setInput('pointer_y', 192n + 100n);
    s.setInput('pointer_buttons', 1n);
    s.run(FRAME * 20);
    s.setInput('pointer_buttons', 0n);
  }
  const acts = Object.values(e.block.act_ids ?? {}); // what a game that plays by itself writes before its end
  const whole = name === 'rehearsal';
  const least = whole ? 0 : Math.max(LEAST, e.boots?.[name]?.frames ?? 0);
  for (; frame < MOST; frame += LOOK) {
    s.run(FRAME * LOOK);
    const [magic, id] = words(s, BLOCK, 2);
    if (frame + LOOK >= least && magic === e.block.magic && !acts.includes(id)) break;
    if (!whole && frame + LOOK >= least) break;
  }
  const [magic, id, , ...numbers] = words(s, BLOCK, BLOCK_WORDS);
  if (magic !== e.block.magic) return 'left no numbers';
  const own = e.boots?.[name]?.item_id ?? e.demos?.[name] ?? e.boot?.item_id;
  return id === own ? numbers : `left the numbers of program ${id}, not ${own}`;
}

// The programs that have an item for which `wanted` holds, as `<game>/<name>`, by game.
async function programs(env: CheckEnv, wanted: (it: Item) => boolean): Promise<string[]> {
  const out: string[] = [];
  for (const r of RELEASES) {
    const { expected, files } = await open(env, r);
    for (const file of [...files.keys()].filter((f) => f.endsWith('.nds')).sort()) {
      if (itemsOf(expected, nameOf(r.game, file)).some(wanted)) out.push(`${r.game}/${nameOf(r.game, file)}`);
    }
  }
  return out;
}

// Plays each of the programs that is among `units`, and gives what each of its items for which `wanted` holds says.
async function judge(env: CheckEnv, wanted: (it: Item) => boolean, units?: readonly string[]): Promise<ItemResult[]> {
  const of = await design(env);
  const out: ItemResult[] = [];
  for (const r of RELEASES) {
    const mine = units?.filter((u) => u.startsWith(`${r.game}/`));
    if (mine?.length === 0) continue;
    const { expected, files } = await open(env, r);
    for (const file of [...files.keys()].filter((f) => f.endsWith('.nds')).sort()) {
      const name = nameOf(r.game, file);
      const id = `${r.game}/${name}`;
      const items = itemsOf(expected, name).filter(wanted);
      if (items.length === 0 || (mine && !mine.includes(id))) continue;
      const numbers = play(of, expected, name, files.get(file)!);
      if (typeof numbers === 'string') {
        out.push({ id, passed: 0, total: items.length, failures: [numbers] });
        continue;
      }
      const judged = items.map((it) => ({ it, ok: holds(it, numbers) })).filter((x) => x.ok !== null);
      const failures = judged.filter((x) => !x.ok).map(({ it }) => `${it.id}: ${it.values.map((k) => numbers[k]).join(', ')}`);
      out.push({ id, passed: judged.length - failures.length, total: judged.length, failures });
    }
  }
  return out;
}

const check = (id: string, slices: number, wanted: (it: Item) => boolean): Check => ({
  id,
  machine: 'nds',
  divide: { slices, units: (env) => programs(env, wanted) },
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    return { check: id, unit: 'program', items: await judge(env, wanted, units) };
  },
});
export const ndsCleancart = check('nds-cleancart', 8, (it) => !isConsole(it));
export const ndsCleancartConsole = check('nds-cleancart-console', 2, isConsole);
