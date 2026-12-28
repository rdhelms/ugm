// The game sets that MAME's drivers give for a board, as data: which ROMs a set has (each by its name, size and SHA-1),
// where each goes in the board's storages, and how the board's inputs are wired, read out of the text of the driver's
// source file. They make a machine's sets.json (web/sets.ts), and test/sets.test.ts makes them again from
// MAME's sources and compares.
//
// The driver's text comes through the licence gate (mame.ts). The C preprocessor expands it, without its #include lines
// and with definitions of UGM's own in place of the macros of MAME's romentry.h, ioport.h and gamedrv.h: each writes its
// name and arguments after "@@", and everything else in the text is passed over.
//
// A console whose cartridges differ in more than their ROM has its sets from one of MAME's software lists (hash/, CC0-1.0),
// which says of each cartridge what else is in it (LISTS).
//
// The electronic games of some drivers have theirs from the drivers' C functions and layouts (mame-light-games.ts, mame-lcd-games.ts, mame-vfd-games.ts).
//
// node test/mame-sets.ts [MACHINE...]: writes machines/<machine>/sets.json for each machine of SETS.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOARDS, type Board, type Game } from '../checks/arcade-boards.ts';
import { buttonName, controlOf, CONTROL, formatSets, INVERT, isButton, ownNames, type GameSet, type Load, type Sets } from '../web/sets.ts';
import { root } from './load.ts';
import { capcom8bitData } from './mame-capcom-8bit.ts';
import { caveData } from './mame-cave.ts';
import { cps1Data } from './mame-cps1.ts';
import { galaxianData } from './mame-galaxian.ts';
import { taitoF2Data } from './mame-taito-f2.ts';
import { lcdGames } from './mame-lcd-games.ts';
import { lightGames } from './mame-light-games.ts';
import { mcr3Data, mcrData } from './mame-mcr.ts';
import { namco8bitData } from './mame-namco-8bit.ts';
import { namcoMappyData } from './mame-namco-mappy.ts';
import { iremM72Data } from './mame-irem-m72.ts';
import { nemesisData } from './mame-nemesis.ts';
import { hangOnData, outrunData, system16Data, xBoardData, yBoardData } from './mame-sega.ts';
import { setaData } from './mame-seta.ts';
import { vfdGames } from './mame-vfd-games.ts';
import { toaplan1Data } from './mame-toaplan1.ts';
import { toaplan2Data } from './mame-toaplan2.ts';
import { string, value } from './c-text.ts';
import { nodeEnv } from './corpus.ts';
import { gated, MAME_REVISION } from './mame.ts';

// What the chip in bank 0 of an Exidy 440 board gives, from the two lists in the function that starts such a game's driver.
function exidy440Data(driver: string) {
  return (g: Game): Record<string, Uint8Array> => {
    const start = new RegExp(`::${g.init}\\(\\)\\s*\\{([^]*?)\\n\\}`).exec(driver)?.[1] ?? '';
    const lists = [...start.matchAll(/bankdata\d\[0x18\] =\s*\{([^}]*)\}/g)].map((m) => m[1].split(',').map(Number));
    return lists.length ? { answers: Uint8Array.from(lists.flat()) } : {};
  };
}

// What a game's board holds besides ROMs, by storage, from the texts of the board's `others`, the game, and the sizes of its
// ROM regions; null: not a set that the board runs.
const DATA: Record<string, (texts: string[]) => (g: Game, regions: Map<string, number>) => Record<string, Uint8Array> | null> = {
  'capcom-8bit': () => capcom8bitData,
  'cave-68000': () => caveData,
  cps1: ([video]) => cps1Data(video),
  'exidy-440': ([driver]) => exidy440Data(driver),
  'galaxian-board': () => galaxianData,
  'irem-m72': () => iremM72Data,
  mcr: () => mcrData,
  mcr3: () => mcr3Data,
  'namco-8bit': () => namco8bitData,
  'namco-mappy': () => namcoMappyData,
  nemesis: () => nemesisData,
  'hang-on-board': () => hangOnData,
  'outrun-board': () => outrunData,
  'sega-system16': () => system16Data,
  'sega-x-board': () => xBoardData,
  'sega-y-board': () => yBoardData,
  seta: () => setaData,
  downtown: () => setaData,
  'taito-f2': () => taitoF2Data,
  'taito-x': () => (g, regions) => ({ board: Uint8Array.from([Math.log2(regions.get('gfx1')! / 128), g.machine === 'daisenpu' ? 0xee : 0xf6, regions.get('audiocpu')! / 0x4000 - 1, 0]) }),
  tnzs: () => (g, regions) => ({ board: Uint8Array.from([
    Math.log2(regions.get('gfx1')! / 128), g.machine === 'insectx' ? 1 : 3, { extrmatn: 0, plumppop: 0, arknoid2: 0, tnzsb: 2, kabukiz: 3 }[g.machine] ?? 1, ['tnzs', 'tnzsb', 'kabukiz'].includes(g.machine) ? 1 : 0,
  ]) }),
  toaplan1: () => toaplan1Data,
  toaplan2: () => toaplan2Data,
};

const LOADS: [string, string][] = [
  ['ROM_LOAD', '0'], ['ROM_LOAD_OPTIONAL', '0'], ['ROM_LOAD16_BYTE', '0x1000'], ['ROM_LOAD16_WORD', '0'], ['ROM_LOAD16_WORD_SWAP', '0x140'],
  ['ROM_LOAD32_BYTE', '0x3000'], ['ROM_LOAD32_WORD', '0x2100'], ['ROM_LOAD32_WORD_SWAP', '0x2140'], ['ROM_LOAD32_DWORD', '0x300'],
  ['ROM_LOAD64_BYTE', '0x7000'], ['ROM_LOAD64_WORD', '0x6100'], ['ROM_LOAD64_WORD_SWAP', '0x6140'],
  ['ROM_LOAD_NIB_HIGH', '0x440000'], ['ROM_LOAD_NIB_LOW', '0x40000'],
];
const DEFINES = `
#define GAME(...) @@GAME(__VA_ARGS__)
#define GAMEL(...) GAME(__VA_ARGS__)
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
#define ROM_GROUPWORD 0x100
#define ROM_GROUPDWORD 0x300
#define ROM_SKIP(n) ((n) << 12)
#define ROM_REVERSE 0x40
#define ROM_NIBBLE 0x40000
#define ROM_SHIFT_NIBBLE_LO 0
#define ROM_SHIFT_NIBBLE_HI 0x400000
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
#define PORT_INVERT @@TURNS(inverted, 1)
#define PORT_REVERSE @@TURNS(reversed, 1)
#define PORT_SENSITIVITY(n) @@TURNS(sensitivity, n)
#define PORT_KEYDELTA(n) @@TURNS(turn, n)
#define PORT_CENTERDELTA(n) @@TURNS(pull, n)
#define PORT_MINMAX(a, b) @@TURNS(low, a) @@TURNS(high, b)
#define PORT_RESET @@TURNS(motion, 1)
#define PORT_POSITIONS(n) @@TURNS(positions, n)
#define PORT_TOGGLE @@TOGGLE()
#define PORT_NAME(n) @@NAMED(n)
#define DEF_STR(n) #n
#define PORT_CUSTOM_MEMBER(...) @@MADE(__VA_ARGS__)
#define PORT_READ_LINE_MEMBER(...) @@MADE(__VA_ARGS__)
#define PORT_READ_LINE_DEVICE_MEMBER(...) @@MADE(__VA_ARGS__)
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
export type Region = { name: string; bytes: number; fill: number; invert: boolean; plain: boolean; filled: number; rest: number; to: number; copies: Copy[] }; // plain: nothing but ROMs' loads, its own or copied, fills it up to the byte `filled`, and bytes `rest` from there to `to`
export type Copy = { region: string; from: number; at: number; count: number };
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
        set!.regions.push({ name: string(args[1]), bytes: value(args[0]), fill: (flags >> 16) & 0xff, invert: (flags & 0x800) !== 0, plain: true, filled: value(args[0]), rest: 0, to: value(args[0]), copies: [] });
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
      else if (name === 'FILL') { const r = region(); r.plain &&= r.filled === r.bytes; r.filled = value(args[0]); r.to = value(args[0]) + value(args[1]); r.rest = value(args[2]); }
      else if (name === 'COPY') region().copies.push({ region: string(args[0]), from: value(args[1]), at: value(args[2]), count: value(args[3]) });
      else if (name === 'PORTS') out.ports.set(args[0], ports = []);
      else ports?.push(s);
    }
  }
  return out;
}

// Controls that are no switches: a game with one is left out unless the board has machines/cabinet's axes for them (Board `axes`).
const TURNS = /^IPT_(DIAL|PADDLE|PEDAL|POSITIONAL|TRACKBALL|AD_STICK|LIGHTGUN|MOUSE)/;

// What the bits of such a control, or of a lever that stays where it is put, hold: a count, whose lowest bit is `first`, and `mask` moved down to it, and MAME's words for how it turns.
export type Turns = { mask: number; first: number; rest: number; [word: string]: number };
export type Bit = { type: string; player: number | null; idle: number; turns?: Turns; name?: string; made?: { by: string; first: number } }; // idle: what the board reads while nothing is pressed; made: by which function of the driver, and where the first of these bits is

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
        if (TURNS.test(s.args[2])) {
          const first = Math.log2(mask & -mask);
          const turns: Turns = { mask: mask >>> first, first, rest: (idle & mask) >>> first };
          for (const b of last) b.turns = turns;
        }
      } else if (s.name === 'TURNS') { for (const b of last.slice(0, 1)) if (b.turns) b.turns[s.args[0]] = value(s.args[1]);
      } else if (s.name === 'TOGGLE') {
        if (last.length === 1 && /^IPT_BUTTON/.test(last[0].type)) last[0].turns = { mask: 1, first: Math.log2(mask), rest: last[0].idle, lever: 1 };
      } else if (s.name === 'NAMED') { for (const b of last) b.name = string(s.args[0]);
      } else if (s.name === 'MADE') { for (const b of last) b.made = { by: s.args.at(-1)!, first: Math.log2(mask & -mask) };
      } else if (s.name === 'PLAYER') for (const b of last) b.player = value(s.args[0]);
      else if (s.name === 'CONDITION') before.forEach((b, i) => { if (b && Math.floor(mask / 2 ** i) % 2 === 1) port[i] = b; }); // the first that a condition chooses among
    }
  };
  add(driver.ports.get(name) ?? []);
  return out;
}

// What of a ROM's load into a region is in the part that is copied to another, as a load of that one.
function copiedLoad(l: Rom['loads'][number], c: Copy): Rom['loads'] {
  const stride = l.group + l.skip;
  const groups = l.count / l.group;
  const first = Math.max(0, Math.ceil((c.from - l.at) / stride));
  const end = Math.min(groups, Math.ceil((c.from + c.count - l.at) / stride));
  if (first >= end) return [];
  if ((c.from - l.at) % l.group !== 0 && l.skip === 0) throw new Error('a copy of a region begins within a load\'s group');
  return [{ ...l, at: c.at + l.at + first * stride - c.from, from: l.from + first * l.group, count: (end - first) * l.group }];
}

// The storage `axes` of machines/cabinet for a game's controls that turn, by MAME's words for each, whose steps are those of a frame. A
// person turns it with the pad's directions, when no switch and no other control has them, else with the first buttons that are free, and a lever with its button.
// A paddle goes back to its rest, as a steering wheel does; but one beside a stick is a throttle, which stays where it is put.
function axesOf(bits: Bit[], taken: Set<number>): Uint8Array {
  const out = new Uint8Array(48).fill(0);
  for (let k = 0; k < 4; k++) out.set([CONTROL.none, CONTROL.none], 12 * k);
  const each = [...new Map(bits.map((b) => [b.turns!, b])).values()];
  if (each.length > 4) throw new Error('a cabinet with more than four axes');
  const order = each.map((b, k) => ({ b, k })).sort((x, y) => Number(/DIAL/.test(x.b.type)) - Number(/DIAL/.test(y.b.type))); // sticks before dials
  let mouse = 0; // the mouse is the first player's
  for (const { b, k } of order) {
    const t = b.turns!, pad = 16 * ((b.player ?? 1) - 1);
    const upright = /(_V|_Y)$/.test(b.type), pedal = /PEDAL/.test(b.type), centred = /AD_STICK|PADDLE|PEDAL/.test(b.type), ends = centred || /LIGHTGUN/.test(b.type);
    if (t.lever) { out.set([CONTROL.none, controlOf(b.type, b.player)!, 1, 0, 0, 0, 0, 0, 12, 0, 1, t.rest], 12 * k); continue; }
    if (t.motion) throw new Error('a control that gives its motion alone');
    const throttle = /PADDLE/.test(b.type) && each.some((x) => /AD_STICK/.test(x.type) && x.player === b.player);
    const free = (list: number[]) => list.every((c) => !taken.has(pad + c));
    const buttons = [4, 5, 6, 7, 8, 9, 10, 11].filter((c) => free([c]));
    let pair = pedal ? [CONTROL.none, pad + buttons[0]] : (free(upright ? [0, 1] : [2, 3]) ? (upright ? [0, 1] : [2, 3]) : buttons.slice(0, 2)).map((c) => pad + c);
    for (const c of pair) taken.add(c);
    const size = (n: number) => Math.min(0xffff, Math.round((n * (t.sensitivity ?? 100) * 256) / 100));
    const word = (n: number) => [(n >> 8) & 0xff, n & 0xff];
    let factor = size(1);
    if (t.reversed) { pair = [pair[1], pair[0]]; factor = -factor; }
    const moves = pad === 0 && !pedal && (mouse & (upright ? 2 : 1)) === 0;
    if (moves) mouse |= upright ? 2 : 1;
    const last = t.positions ? t.positions - 1 : t.high ?? t.mask;
    const rest = !ends && !t.positions && t.reversed ? t.mask - t.rest : t.rest;
    out.set([...pair, ...word(size(t.turn ?? 0)), ...word(centred && !throttle ? size(t.pull ?? t.turn ?? 0) : 0), ...word(moves ? factor : 0), (upright ? 1 : 0) | (ends ? 2 : 0) | (t.positions ? 4 : 0), t.low ?? 0, last, rest], 12 * k);
  }
  return out;
}

// What a board's sets.json holds, from the text of its drivers and of the other sources that it names.
export function setsOf(board: Board, texts: string[], others: string[] = [], devices: string[] = []): Sets {
  const driver = readDriver(texts);
  const parts = (board.devices ?? []).map(({ roms, as }, k) => {
    const has = readDriver([devices[k]]).roms.get(roms)!;
    return { roms: has.roms.map((r) => ({ ...r, region: `${as}:${r.region}` })), regions: has.regions.map((r) => ({ ...r, name: `${as}:${r.name}` })) };
  });
  const own = DATA[board.machine]?.(others);
  const data: Sets['data'] = [];
  const dataAt = new Map<string, number>(); // storage and bytes -> their place in the list
  const roms = new Map<string, number>(); // sha1 -> its place in the list
  const list: Sets['roms'] = [];
  const sets: GameSet[] = [];
  for (const game of driver.games) {
    const root = board.takes(game);
    if (root === null || /bootleg|\bhack\b/i.test(`${game.maker} ${game.title}`) || /MACHINE_(NOT_WORKING|IS_BIOS_ROOT|UNEMULATED_PROTECTION)/.test(game.flags)) continue;
    const { roms: files, regions } = [driver.roms.get(game.name)!, ...parts].reduce((a, b) => ({ roms: [...a.roms, ...b.roms], regions: [...a.regions, ...b.regions] }));
    const has: Record<string, Uint8Array> | null = own ? own(game, new Map(regions.map((r) => [r.name, r.bytes]))) : {};
    if (has === null) continue;
    const loads: Load[] = [];
    const fill: GameSet['fill'] = {};
    let lacks = false;
    for (const r of regions) {
      const storage = [board.storages[r.name] ?? []].flat().find((s) => s.only?.includes(game.machine) ?? true);
      if (!storage) continue;
      const names = [r.name, ...r.copies.map((c) => c.region)];
      if (files.some((x) => names.includes(x.region) && x.sha1 === null)) { lacks = true; break; }
      // Where its ROMs leave nothing open below them, those last bytes are what the region holds before its ROMs are loaded.
      const read = Math.min(storage.used ?? r.bytes, r.bytes);
      const whole = r.filled < read && files.filter((x) => x.region === r.name && x.bios <= 1).flatMap((x) => x.loads).filter((l) => l.skip === 0).sort((a, b) => a.at - b.at)
        .reduce((to, l) => (l.at <= to ? Math.max(to, l.at + l.count) : to), 0) >= r.filled;
      if (!r.plain || (r.filled < read && (!whole || r.to < read))) throw new Error(`${game.name}: region ${r.name} is filled in a way that this does not read`);
      if (r.invert && !storage.inverted) throw new Error(`${game.name}: region ${r.name} is inverted`);
      const first = whole ? r.rest : r.fill;
      if (first) fill[storage.name] = [first, (storage.at ?? 0) + r.bytes];
      const own = files.filter((x) => x.region === r.name && x.bios <= 1).map((f) => ({ f, loads: f.loads }));
      const copied = r.copies.flatMap((c) => files.filter((x) => x.region === c.region && x.bios <= 1).map((f) => ({ f, loads: f.loads.flatMap((l) => copiedLoad(l, c)) })));
      let halves = 0;
      for (const { f, loads: parts } of [...own, ...copied]) {
        if (parts.length === 0) continue;
        const sha1 = f.sha1!;
        if (!roms.has(sha1)) { roms.set(sha1, list.length); list.push([f.name, f.bytes, sha1]); }
        for (const l of parts) {
          if (l.at + (storage.at ?? 0) < 0) continue; // the storage begins after it
          if (storage.halves) { loads.push([roms.get(sha1)!, storage.name, halves, 0, f.bytes, 1, 0, 0]); halves += f.bytes; continue; }
          if (l.bits !== 8) throw new Error(`${game.name}: ${f.name} fills half bytes`);
          loads.push([roms.get(sha1)!, storage.name, (storage.at ?? 0) + l.at, l.from, l.count, l.group, l.skip, l.reverse ? 1 : 0]);
        }
      }
    }
    if (lacks) continue; // a ROM that nobody has read out, or read out wrongly
    const ports = portsOf(driver, game.input);
    for (const tag of board.sticks ?? []) ports.delete(tag);
    for (const port of ports.values()) port.forEach((b, i) => {
      const how = b?.made && board.made?.[b.made.by];
      const other = typeof how === 'object' && ports.get(how.port)?.[how.first === undefined ? i : i - b!.made!.first + how.first];
      if (typeof how === 'object') port[i] = other ? { ...other, idle: other.idle ^ b!.idle } : undefined; // MAME inverts what such a function gives by the port's own idle bits
    });
    const turns = typeof board.axes !== 'object' ? board.axes : board.axes.only.includes(game.machine) ? board.axes.name : undefined;
    if (turns) for (const tag of ports.keys()) if (!board.ports.some((p) => p.tag === tag || p.or?.includes(tag))) ports.delete(tag); // Discs of Tron's one that MAME adds
    const turning = [...ports.values()].flat().filter((b): b is Bit => b?.turns !== undefined);
    if (turning.length > 0 && !turns) continue;
    const axes = [...new Set(turning.map((b) => b.turns!))];
    const controlFor = (b: Bit): number => {
      const how = b.made && board.made?.[b.made.by];
      if (typeof how === 'number') return how;
      const own = board.controls?.[b.type];
      return own === undefined ? controlOf(b.type, b.player) ?? CONTROL.none : own < 16 ? 16 * ((b.player ?? 1) - 1) + own : own;
    };
    const wiring: number[] = [];
    const names: Record<number, string> = {};
    for (const { tag, or = [], bits, from = 0, others = {}, absent = 0 } of board.ports) {
      const own = [tag, ...or].map((name) => ports.get(name)).find((p) => p);
      const port = own ?? [];
      for (let i = from; i < from + bits; i++) {
        const b = port[i];
        const axis = b?.turns ? axes.indexOf(b.turns) : -1;
        if (axis >= 0) { wiring.push(0x60 | (axis << 3) | (i - b!.turns!.first) | (b!.turns!.inverted ? INVERT : 0)); continue; }
        const control = !b ? CONTROL.none : b.type === 'IPT_OTHER' ? others[i] ?? CONTROL.none : controlFor(b);
        wiring.push(control | (b?.idle || (!own && (absent >> i) & 1) ? INVERT : 0));
        if (b?.name && isButton(control)) names[control] = buttonName(b.name);
      }
    }
    if (turns) has[turns] = axesOf(turning, new Set([...wiring.filter((w) => (w & CONTROL.none) === 0).map((w) => w & 0x3f), ...turning.filter((b) => b.turns!.lever).map((b) => controlOf(b.type, b.player)!)]));
    const uses = Object.entries(has).map(([storage, bytes]) => {
      const key = `${storage} ${bytes}`;
      if (!dataAt.has(key)) { dataAt.set(key, data.length); data.push([storage, [...bytes]]); }
      return dataAt.get(key)!;
    });
    Object.assign(names, board.named?.[game.name] ?? board.named?.[game.parent ?? '']);
    sets.push({ name: game.name, title: game.title, year: game.year, maker: game.maker, parent: game.parent, root, wiring, names: ownNames(names), data: uses, loads, fill });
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
  return setsOf(board, (await read(board.sources)).map((text) => `${macros}\n${text}`), await read(board.others ?? []), await read((board.devices ?? []).map((d) => d.source)));
}

// By machine, the list's name and the root for a cartridge of these features, or null for one that the machine does not run.
export const LISTS: Record<string, { list: string; storage: string; root: (features: Map<string, string>, bytes: number, name: string, title: string) => string | null }> = {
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
  // The consoles of all countries but the United States make 50 pictures a second. REGION is the console's language, English where it had none of its own.
  vsmile: {
    list: 'vsmile_cart',
    storage: 'cartridge',
    root: (f, _, __, title) => {
      const country = /\((\w+)[^()]*\)$/.exec(title)![1];
      const region: Record<string, number> = { USA: 15, UK: 14, France: 13, Spain: 12, Germany: 11, Netherlands: 9, NL: 9, Portugal: 8, China: 7, Italy: 2, Sweden: 14, Denmark: 14 };
      if (!(country in region)) throw new Error(`${title}: no console of ${country}`);
      const parameters = [...(country === 'USA' ? [] : ['PAL = 1', `REGION = ${region[country]}`]), ...(f.get('slot') === 'vsmile_nvram' ? ['DRAWING = 1'] : [])];
      return parameters.length === 0 ? 'vsmile' : `vsmile(${parameters.join(', ')})`;
    },
  },
  'super-vision-8000': { list: 'sv8000', storage: 'cartridge', root: () => 'super_vision_8000' },
};

export async function listSets(machine: string): Promise<Sets> {
  const { list, storage, root } = LISTS[machine];
  const text = new TextDecoder().decode(await nodeEnv.fetch(`https://raw.githubusercontent.com/mamedev/mame/${MAME_REVISION}/hash/${list}.xml`));
  if (!/^license:CC0-1\.0$/m.test(text)) throw new Error(`${list}.xml does not state CC0-1.0`);
  const plain = (v: string): string => v.replace(/&apos;/g, '\'').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const roms: Sets['roms'] = [];
  const places = new Map<string, number>(); // by SHA-1, in `roms`: a ROM that several cartridges have is listed once
  const sets = [...text.matchAll(/<software name="(\w+)"(?: cloneof="(\w+)")?[^>]*>([^]*?)<\/software>/g)].flatMap(([, name, parent, body]): GameSet[] => {
    const field = (tag: string): string => plain(new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(body)![1]);
    // Each ROM's parts: its first, and those that MAME loads from the rest of the same file.
    const files = [...body.matchAll(/<rom name="([^"]*)"(?=[^>]* size="(\w+)")(?=[^>]* sha1="(\w+)")(?=(?:[^>]* offset="(\w+)")?)[^>]*\/>((?:\s*<rom size="\w+" offset="\w+" loadflag="continue" \/>)*)/g)].map(([, rom, size, sha1, offset, rest]) => (
      { rom, sha1, parts: [[Number(offset ?? 0), Number(size)], ...[...rest.matchAll(/size="(\w+)" offset="(\w+)"/g)].map((m) => [Number(m[2]), Number(m[1])])] }));
    if (files.length === 0 || files.reduce((sum, f) => sum + f.parts.length, 0) !== body.split('<rom ').length - 1) throw new Error(`${list}: ${name} has a ROM that this does not read`);
    const length = (parts: number[][]): number => parts.reduce((sum, [, size]) => sum + size, 0);
    const machineRoot = root(new Map([...body.matchAll(/<feature name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]])), files.reduce((sum, f) => sum + length(f.parts), 0), name, field('description'));
    if (machineRoot === null) return [];
    const loads = files.flatMap(({ rom, sha1, parts }): Load[] => {
      if (!places.has(sha1)) places.set(sha1, roms.push([plain(rom), length(parts), sha1]) - 1);
      const which = places.get(sha1)!;
      return parts.map(([at, size], k): Load => [which, storage, at, length(parts.slice(0, k)), size, 1, 0, 0]);
    });
    return [{ name, title: field('description'), year: field('year'), maker: field('publisher'), parent: parent ?? null, root: machineRoot, wiring: [], names: {}, data: [], fill: {}, loads }];
  });
  return { machine, wiring: null, roms, data: [], sets };
}

// By machine, what makes its sets.
export const SETS: Record<string, () => Promise<Sets>> = {
  ...Object.fromEntries(BOARDS.map((b) => [b.machine, () => boardSets(b)])),
  ...Object.fromEntries(Object.keys(LISTS).map((machine) => [machine, () => listSets(machine)])),
  'light-games': lightGames,
  'lcd-games': lcdGames,
  'vfd-games': vfdGames,
};

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const machine of process.argv.length < 3 ? Object.keys(SETS) : process.argv.slice(2)) {
    const s = await SETS[machine]();
    writeFileSync(join(root, 'machines', s.machine, 'sets.json'), formatSets(s));
    console.log(`${s.machine}: ${s.sets.length} sets of ${s.roms.length} ROMs`);
  }
}
