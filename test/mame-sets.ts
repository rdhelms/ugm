// The game sets that MAME's drivers give for a board, as data: which ROMs a set has (each by its name, size and SHA-1),
// where each goes in the board's storages, and how the board's inputs are wired, read out of the text of the driver's
// source file. They make a machine's sets.json (web/sets.ts), and test/arcade-sets.test.ts makes them again from
// MAME's sources and compares.
//
// The driver's text comes through the licence gate (mame.ts). The C preprocessor expands it, without its #include lines
// and with definitions of UGM's own in place of the macros of MAME's romentry.h, ioport.h and gamedrv.h: each writes its
// name and arguments after "@@", and everything else in the text is passed over.
//
// A console whose cartridges differ in more than their ROM has its sets from one of MAME's software lists (hash/, CC0-1.0),
// which says of each cartridge what else is in it (LISTS).
//
// The electronic games of one driver have theirs from its C functions and layouts (mame-tms1000-games.ts).
//
// node test/mame-sets.ts [MACHINE...]: writes machines/<machine>/sets.json for each machine of SETS.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOARDS, type Board, type Game } from '../checks/arcade-boards.ts';
import { controlOf, CONTROL, formatSets, INVERT, type GameSet, type Load, type Sets } from '../web/sets.ts';
import { root } from './load.ts';
import { cps1Data } from './mame-cps1.ts';
import { galaxianData } from './mame-galaxian.ts';
import { taitoF2Data } from './mame-taito-f2.ts';
import { tms1000Games } from './mame-tms1000-games.ts';
import { toaplan1Data } from './mame-toaplan1.ts';
import { string, value } from './c-text.ts';
import { nodeEnv } from './corpus.ts';
import { gated, MAME_REVISION } from './mame.ts';

// What a game's board holds besides ROMs, by storage, from the texts of the board's `others`, the game, and the sizes of its
// ROM regions; null: not a set that the board runs.
const DATA: Record<string, (texts: string[]) => (g: Game, regions: Map<string, number>) => Record<string, Uint8Array> | null> = {
  cps1: ([video]) => cps1Data(video),
  'galaxian-board': () => galaxianData,
  'taito-f2': () => taitoF2Data,
  toaplan1: () => toaplan1Data,
};

const LOADS: [string, string][] = [
  ['ROM_LOAD', '0'], ['ROM_LOAD_OPTIONAL', '0'], ['ROM_LOAD16_BYTE', '0x1000'], ['ROM_LOAD16_WORD', '0'], ['ROM_LOAD16_WORD_SWAP', '0x140'],
  ['ROM_LOAD32_BYTE', '0x3000'], ['ROM_LOAD32_WORD', '0x2100'], ['ROM_LOAD32_WORD_SWAP', '0x2140'], ['ROM_LOAD32_DWORD', '0x300'],
  ['ROM_LOAD64_BYTE', '0x7000'], ['ROM_LOAD64_WORD', '0x6100'], ['ROM_LOAD64_WORD_SWAP', '0x6140'],
  ['ROM_LOAD_NIB_HIGH', '0x440000'], ['ROM_LOAD_NIB_LOW', '0x40000'],
];
const DEFINES = `
#define GAME(...) @@GAME(__VA_ARGS__)
#define GAMEL(...) @@GAME(__VA_ARGS__)
#define ROM_START(n) @@ROMS(n)
#define ROM_END
#define ROM_REGION(...) @@REGION(__VA_ARGS__)
${['16', '32', '64'].flatMap((w) => ['LE', 'BE'].map((e) => `#define ROM_REGION${w}_${e}(...) @@REGION(__VA_ARGS__)`)).join('\n')}
#define ROMREGION_ERASEVAL(x) ((((x) & 0xff) << 16) | 0x2000)
#define ROMREGION_ERASE00 0x2000
#define ROMREGION_ERASEFF 0xff2000
#define ROMREGION_INVERT 0x800
#define CRC(x)
#define SHA1(x) #x
#define BAD_DUMP "bad"
#define NO_DUMP "none"
#define ROMX_LOAD(...) @@LOAD(__VA_ARGS__)
${LOADS.map(([n, f]) => `#define ${n}(name, offset, length, hash) @@LOAD(name, offset, length, hash, ${f})`).join('\n')}
#define ROM_BIOS(n) (((n) + 1) << 24)
#define ROM_GROUPSIZE(n) (((n) - 1) << 8)
#define ROM_SKIP(n) ((n) << 12)
#define ROM_REVERSE 0x40
#define ROM_RELOAD(offset, length) @@RELOAD(offset, length)
#define ROM_CONTINUE(offset, length) @@CONTINUE(offset, length)
#define ROM_IGNORE(length) @@IGNORE(length)
#define ROM_FILL(offset, length, value) @@FILL(offset, length, value)
#define ROM_COPY(tag, from, offset, length) @@COPY(tag, from, offset, length)
#define INPUT_PORTS_START(n) @@PORTS(n)
#define INPUT_PORTS_END
#define PORT_INCLUDE(n) @@INCLUDE(n)
#define PORT_START(tag) @@PORT(tag)
#define PORT_MODIFY(tag) @@PORT(tag)
#define PORT_BIT(mask, idle, type) @@BIT(mask, idle, type)
#define IP_ACTIVE_LOW 0xffffffff
#define IP_ACTIVE_HIGH 0
#define PORT_PLAYER(n) @@PLAYER(n)
#define PORT_COCKTAIL @@PLAYER(2)
#define PORT_CONDITION(...) @@CONDITION()
#define PORT_DIPNAME(mask, value, name) @@BIT(mask, value, SETTING)
#define PORT_CONFNAME(mask, value, name) @@BIT(mask, value, SETTING)
#define PORT_DIPUNUSED(mask, value) @@BIT(mask, value, SETTING)
#define PORT_DIPUNKNOWN(mask, value) @@BIT(mask, value, SETTING)
#define PORT_DIPUNUSED_DIPLOC(mask, value, place) @@BIT(mask, value, SETTING)
#define PORT_DIPUNKNOWN_DIPLOC(mask, value, place) @@BIT(mask, value, SETTING)
#define PORT_SERVICE(mask, value) @@BIT(mask, value, SETTING)
#define PORT_SERVICE_DIPLOC(mask, value, place) @@BIT(mask, value, SETTING)
#define PORT_SERVICE_NO_TOGGLE(mask, value) @@BIT(mask, value, SETTING)
#define PORT_SPECIAL_ONOFF(mask, value, name) @@BIT(mask, value, SETTING)
#define PORT_SPECIAL_ONOFF_DIPLOC(mask, value, name, place) @@BIT(mask, value, SETTING)
`;

type Said = { name: string; args: string[] };

// Every "@@NAME(arguments)" of a preprocessed text, in order.
export function said(text: string): Said[] {
  const out: Said[] = [];
  for (let at = text.indexOf('@@'); at >= 0; at = text.indexOf('@@', at)) {
    const name = /^\w+/.exec(text.slice(at + 2, at + 34))![0];
    let i = at + 2 + name.length;
    while (text[i] !== '(') i++;
    const args = [''];
    for (let depth = 0, quoted = false; ; i++) {
      const ch = text[i];
      if (quoted) { args[args.length - 1] += ch; if (ch === '\\') args[args.length - 1] += text[++i]; else if (ch === '"') quoted = false; continue; }
      if (ch === '"') quoted = true;
      if (ch === '(' && depth++ === 0) continue;
      if (ch === ')' && --depth === 0) break;
      if (ch === ',' && depth === 1) args.push('');
      else args[args.length - 1] += ch;
    }
    out.push({ name, args: args.map((a) => a.trim()) });
    at = i;
  }
  return out;
}

export type Rom = { name: string; sha1: string | null; bytes: number; region: string; loads: { at: number; from: number; count: number; group: number; skip: number; reverse: boolean; bits: number; shift: number }[]; bios: number };
export type Region = { name: string; bytes: number; fill: number; invert: boolean; plain: boolean }; // plain: nothing but ROMs' loads fills it
export type Driver = { games: Game[]; roms: Map<string, { roms: Rom[]; regions: Region[] }>; ports: Map<string, Said[]> };

export function readDriver(texts: string[]): Driver {
  const out: Driver = { games: [], roms: new Map(), ports: new Map() };
  for (const text of texts) {
    const c = DEFINES + text.replace(/^\s*#\s*include.*$/gm, '');
    const all = said(execFileSync('cpp', ['-P', '-undef', '-w', '-'], { input: Buffer.from(c, 'latin1'), maxBuffer: 1 << 28 }).toString('latin1'));
    let set: { roms: Rom[]; regions: Region[] } | null = null;
    let ports: Said[] | null = null;
    let rom: Rom | null = null;
    let read = 0; // how much of `rom` its loads have taken
    for (const s of all) {
      const { name, args } = s;
      const region = () => set!.regions.at(-1)!;
      if (name === 'GAME') {
        const [year, id, parent, machine, input, cls, init, monitor, maker, title, flags] = args;
        out.games.push({ year, name: id, parent: parent === '0' ? null : parent, machine, input, cls, init, monitor, maker: string(maker), title: string(title), flags });
      } else if (name === 'ROMS') out.roms.set(args[0], set = { roms: [], regions: [] });
      else if (name === 'REGION') {
        const flags = value(args[2].replace(/ROMREGION_\w+/g, '0'));
        set!.regions.push({ name: string(args[1]), bytes: value(args[0]), fill: (flags >> 16) & 0xff, invert: (flags & 0x800) !== 0, plain: true });
      } else if (name === 'LOAD') {
        const flags = value(args[4].replace(/ROM_OPTIONAL/g, '0'));
        const sha1 = string(args[3]);
        rom = { name: string(args[0]), sha1: /^[0-9a-f]{40}$/i.test(sha1) ? sha1.toLowerCase() : null, bytes: value(args[2]), region: region().name, loads: [], bios: flags >>> 24 };
        const width = (flags >> 16) & 15;
        rom.loads.push({ at: value(args[1]), from: 0, count: rom.bytes, group: ((flags >> 8) & 15) + 1, skip: (flags >> 12) & 15, reverse: (flags & 0x40) !== 0, bits: width || 8, shift: (flags >> 20) & 15 });
        read = rom.bytes;
        set!.roms.push(rom);
      } else if (name === 'CONTINUE') { rom!.loads.push({ ...rom!.loads.at(-1)!, at: value(args[0]), from: read, count: value(args[1]) }); read += value(args[1]); rom!.bytes = Math.max(rom!.bytes, read); }
      else if (name === 'IGNORE') { read += value(args[0]); rom!.bytes = Math.max(rom!.bytes, read); }
      else if (name === 'RELOAD') { rom!.loads.push({ ...rom!.loads.at(-1)!, at: value(args[0]), from: 0, count: value(args[1]) }); read = value(args[1]); }
      else if (name === 'FILL' || name === 'COPY') region().plain = false;
      else if (name === 'PORTS') out.ports.set(args[0], ports = []);
      else ports?.push(s);
    }
  }
  return out;
}

// Controls that are no switches, which machines/cabinet does not have: a game with one is left out.
const TURNS = /^IPT_(DIAL|PADDLE|PEDAL|POSITIONAL|TRACKBALL|AD_STICK|LIGHTGUN|MOUSE)/;

export type Bit = { type: string; player: number | null; idle: number }; // idle: what the board reads while nothing is pressed

// The bits of each input port of an input description, by the port's tag, least significant first.
export function portsOf(driver: Driver, name: string): Map<string, (Bit | undefined)[]> {
  const out = new Map<string, (Bit | undefined)[]>();
  const add = (list: Said[]) => {
    let port: (Bit | undefined)[] = [];
    let last: Bit[] = [];
    let mask = 0;
    let before: (Bit | undefined)[] = [];
    for (const s of list) {
      if (s.name === 'INCLUDE') add(driver.ports.get(s.args[0])!);
      else if (s.name === 'PORT') { const tag = string(s.args[0]); port = out.get(tag) ?? []; out.set(tag, port); }
      else if (s.name === 'BIT') {
        const idle = value(s.args[1]);
        mask = value(s.args[0]);
        before = port.slice();
        last = [];
        for (let i = 0; i < 32; i++) if (Math.floor(mask / 2 ** i) % 2 === 1) last.push(port[i] = { type: s.args[2], player: null, idle: Math.floor(idle / 2 ** i) % 2 });
      } else if (s.name === 'PLAYER') for (const b of last) b.player = value(s.args[0]);
      else if (s.name === 'CONDITION') before.forEach((b, i) => { if (b && Math.floor(mask / 2 ** i) % 2 === 1) port[i] = b; }); // the first that a condition chooses among
    }
  };
  add(driver.ports.get(name) ?? []);
  return out;
}

// What a board's sets.json holds, from the text of its drivers and of the other sources that it names.
export function setsOf(board: Board, texts: string[], others: string[] = []): Sets {
  const driver = readDriver(texts);
  const own = DATA[board.machine]?.(others);
  const data: Sets['data'] = [];
  const dataAt = new Map<string, number>(); // storage and bytes -> their place in the list
  const roms = new Map<string, number>(); // sha1 -> its place in the list
  const list: Sets['roms'] = [];
  const sets: GameSet[] = [];
  for (const game of driver.games) {
    const root = board.takes(game);
    if (root === null || /bootleg|\bhack\b/i.test(`${game.maker} ${game.title}`) || /MACHINE_(NOT_WORKING|IS_BIOS_ROOT|UNEMULATED_PROTECTION)/.test(game.flags)) continue;
    const { roms: files, regions } = driver.roms.get(game.name)!;
    const has = own ? own(game, new Map(regions.map((r) => [r.name, r.bytes]))) : {};
    if (has === null) continue;
    const loads: Load[] = [];
    const fill: GameSet['fill'] = {};
    let lacks = false;
    for (const r of regions) {
      const storage = board.storages[r.name];
      if (!storage) continue;
      if (files.some((x) => x.region === r.name && x.sha1 === null)) { lacks = true; break; }
      if (!r.plain) throw new Error(`${game.name}: region ${r.name} is filled in a way that this does not read`);
      if (r.invert) throw new Error(`${game.name}: region ${r.name} is inverted`);
      if (r.fill) fill[storage.name] = [r.fill, (storage.at ?? 0) + r.bytes];
      for (const f of files.filter((x) => x.region === r.name && x.bios <= 1)) {
        const sha1 = f.sha1!;
        if (!roms.has(sha1)) { roms.set(sha1, list.length); list.push([f.name, f.bytes, sha1]); }
        for (const l of f.loads) {
          if (l.bits !== 8) throw new Error(`${game.name}: ${f.name} fills half bytes`);
          loads.push([roms.get(sha1)!, storage.name, (storage.at ?? 0) + l.at, l.from, l.count, l.group, l.skip, l.reverse ? 1 : 0]);
        }
      }
    }
    if (lacks) continue; // a ROM that nobody has read out, or read out wrongly
    const ports = portsOf(driver, game.input);
    if ([...ports.values()].flat().some((b) => b && TURNS.test(b.type))) continue;
    const wiring: number[] = [];
    for (const { tag, bits, from = 0 } of board.ports) {
      const port = ports.get(tag) ?? [];
      for (let i = from; i < from + bits; i++) {
        const b = port[i];
        wiring.push(!b ? CONTROL.none : (controlOf(b.type, b.player) ?? CONTROL.none) | (b.idle ? INVERT : 0));
      }
    }
    const uses = Object.entries(has).map(([storage, bytes]) => {
      const key = `${storage} ${bytes}`;
      if (!dataAt.has(key)) { dataAt.set(key, data.length); data.push([storage, [...bytes]]); }
      return dataAt.get(key)!;
    });
    sets.push({ name: game.name, title: game.title, year: game.year, maker: game.maker, parent: game.parent, root, wiring, data: uses, loads, fill });
  }
  return { machine: board.machine, wiring: board.wiring, roms: list, data, sets };
}

export async function boardSets(board: Board): Promise<Sets> {
  const read = (paths: string[]) => Promise.all(paths.map(async (path) => {
    const g = await gated(path);
    if (g.text === null) throw new Error(`${path} is under ${g.licence}`);
    return g.text;
  }));
  const macros = (await read(board.macros ?? [])).join('\n');
  return setsOf(board, (await read(board.sources)).map((text) => `${macros}\n${text}`), await read(board.others ?? []));
}

// By machine, the list's name and the root for a cartridge of these features, or null for one that the machine does not run.
export const LISTS: Record<string, { list: string; storage: string; root: (features: Map<string, string>, bytes: number, name: string) => string | null }> = {
  microvision: {
    list: 'microvision',
    storage: 'cartridge',
    // `butmask` has a 0 for each button that is free. A cartridge of 1 KiB has an Intel 8021.
    root: (f, bytes) => (bytes !== 2048 ? null
      : `microvision(CLOCK = ${Number(f.get('clock') ?? 500_000) / 1000}, PLA = ${f.get('pla') ?? 0}, KNOB = ${f.get('paddle') ?? 0}, BUTTONS = ${~Number(f.get('butmask') ?? 0) & 0xfff})`),
  },
  'apf-mp1000': {
    list: 'apfm1000',
    storage: 'cartridge',
    // BASIC and Columns need the Imagination Machine's keyboard and RAM. LOWER is what apf.cpp has or, for two, its comment.
    root: (f, _, name) => (f.get('slot') === 'basic' || f.has('ram') ? null
      : f.get('slot') === 'spacedst' ? 'apf_mp1000(CART_RAM = 1, LOWER = 0x120)' : name === 'backgamm' ? 'apf_mp1000(LOWER = 0x120)' : name === 'baseball' ? 'apf_mp1000(LOWER = 0x200)' : 'apf_mp1000'),
  },
  // BASIC's cartridge has a second one with it.
  'rx-78': { list: 'rx78_cart', storage: 'cartridge', root: () => 'rx_78' },
  socrates: { list: 'socrates', storage: 'cartridge', root: () => 'socrates' },
  // The expander, which UGM does not describe, is what Timeshare, the Information Manager and the language's cartridge need.
  videobrain: { list: 'vidbrain', storage: 'cartridge', root: (f) => (!f.has('slot') ? 'videobrain' : f.get('slot') === 'money_minder' ? 'videobrain(CARTRIDGE_RAM = 1)' : null) },
  'arcadia-2001': { list: 'arcadia', storage: 'cartridge', root: () => 'arcadia_2001' },
  'super-vision-8000': { list: 'sv8000', storage: 'cartridge', root: () => 'super_vision_8000' },
};

export async function listSets(machine: string): Promise<Sets> {
  const { list, storage, root } = LISTS[machine];
  const text = new TextDecoder().decode(await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/hash/${list}.xml`));
  if (!/^license:CC0-1\.0$/m.test(text)) throw new Error(`${list}.xml does not state CC0-1.0`);
  const plain = (v: string): string => v.replace(/&apos;/g, '\'').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const roms: Sets['roms'] = [];
  const sets = [...text.matchAll(/<software name="(\w+)"(?: cloneof="(\w+)")?[^>]*>([^]*?)<\/software>/g)].flatMap(([, name, parent, body]): GameSet[] => {
    const field = (tag: string): string => plain(new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(body)![1]);
    // Each ROM's parts: its first, and those that MAME loads from the rest of the same file.
    const files = [...body.matchAll(/<rom name="([^"]*)"(?=[^>]* size="(\w+)")(?=[^>]* sha1="(\w+)")(?=(?:[^>]* offset="(\w+)")?)[^>]*\/>((?:\s*<rom size="\w+" offset="\w+" loadflag="continue" \/>)*)/g)].map(([, rom, size, sha1, offset, rest]) => (
      { rom, sha1, parts: [[Number(offset ?? 0), Number(size)], ...[...rest.matchAll(/size="(\w+)" offset="(\w+)"/g)].map((m) => [Number(m[2]), Number(m[1])])] }));
    if (files.length === 0 || files.reduce((sum, f) => sum + f.parts.length, 0) !== body.split('<rom ').length - 1) throw new Error(`${list}: ${name} has a ROM that this does not read`);
    const length = (parts: number[][]): number => parts.reduce((sum, [, size]) => sum + size, 0);
    const machineRoot = root(new Map([...body.matchAll(/<feature name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]])), files.reduce((sum, f) => sum + length(f.parts), 0), name);
    if (machineRoot === null) return [];
    const loads = files.flatMap(({ rom, sha1, parts }): Load[] => {
      const which = roms.push([plain(rom), length(parts), sha1]) - 1;
      return parts.map(([at, size], k): Load => [which, storage, at, length(parts.slice(0, k)), size, 1, 0, 0]);
    });
    return [{ name, title: field('description'), year: field('year'), maker: field('publisher'), parent: parent ?? null, root: machineRoot, wiring: [], data: [], fill: {}, loads }];
  });
  return { machine, wiring: null, roms, data: [], sets };
}

// By machine, what makes its sets.
export const SETS: Record<string, () => Promise<Sets>> = {
  ...Object.fromEntries(BOARDS.map((b) => [b.machine, () => boardSets(b)])),
  ...Object.fromEntries(Object.keys(LISTS).map((machine) => [machine, () => listSets(machine)])),
  'tms1000-games': tms1000Games,
};

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const machine of process.argv.length < 3 ? Object.keys(SETS) : process.argv.slice(2)) {
    const s = await SETS[machine]();
    writeFileSync(join(root, 'machines', s.machine, 'sets.json'), formatSets(s));
    console.log(`${s.machine}: ${s.sets.length} sets of ${s.roms.length} ROMs`);
  }
}
