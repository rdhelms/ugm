// Checks of PostBot (machines/postbot) against the game itself: its source and the PostBot.gb built from it, both at
// one fixed revision of https://github.com/MasterIV/PostBot (MIT licence, Copyright (c) 2018 Tobias Rojahn), fetched
// and never committed. The ROM's SHA-256 is checked, so each check runs on the build it names.
//
// - postbot-derivation: the values that the logic level and its link take from the game's code (see DERIVATION).
//   The unit is the derived value.
// - postbot-link: the link postbot_turns, run side by side on the original ROM for a generated play. The unit is the
//   play; a play passes when the levels agree at every turn of it.
// - postbot-mod: the same, on the ROM with the mod QUICK_ROBOT applied through the mod mechanism (src/mod.ts), so that
//   the Game Boy runs the modded copy and the logic level reads the modded rules.
//
// Each play starts from power-on with the controller released, passes the title screens with A and then Start, and
// is linked from the first turn of the game's main loop, where the logic level starts from the state that the link
// maps from the Game Boy's (LinkChecker.adopt): the title screens wait for keys within main() itself, before the
// loop, which the logic does not describe. The player's controls are then generated from the logic level's state at
// each turn (player()), the same for both levels.

import { applyMod, checkMod, fingerprint, MOD_FORMAT, readTarget, type Contents, type Mod } from '../src/mod.ts';
import { elaborateLink } from '../src/elaborate.ts';
import { LinkChecker } from '../src/link.ts';
import { Machine } from '../src/interpret.ts';
import { parseLenses, type Lenses } from '../src/lens.ts';
import { sha256 } from '../src/sha256.ts';
import type { Executor } from '../src/executor.ts';
import type { Link } from '../src/ir.ts';
import { parse, type Expr as SyntaxExpr, type TableItem } from '../src/syntax.ts';
import type * as I from '../src/ir.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const FILES = ['dmg.ugm', 'ppu.ugm', 'timer.ugm', 'apu.ugm', 'cartridge.ugm'].map((f) => `machines/dmg/${f}`)
  .concat('machines/sm83/sm83.ugm', 'machines/postbot/link.ugm', 'machines/postbot/postbot.ugm');

export const REVISION = '5e9316ae37761171870fd6350b55725b83d59e6c';
const BASE = `https://raw.githubusercontent.com/MasterIV/PostBot/${REVISION}`;
const ROM = `${BASE}/PostBot.gb`;
const ROM_SHA256 = '65824d3d7df8003f19923b38055a0660c20542cc363894091da661d9d49d13ad';
const CART = 'storage:cartridge';
const FRAME = 70224; // dots in a frame
// The most dots between two turns: a turn that completes a level plays a jingle of 1.6 seconds and then waits for a
// key, which the player holds.
const BUDGET = 3 * 4194304;

// The plays of each check: on the original ROM, levels 1 to 6 completed (level 7 begins at turn 4649) and level 7
// tried; with QUICK_ROBOT, levels 1 to 5 completed (level 6 begins at turn 1659) and level 6 begun.
const ORIGINAL_PLAYS = [{ seed: 0, turns: 4900 }];
const MODDED_PLAYS = [{ seed: 1, turns: 1800 }];

// A quicker robot: shorter pauses. Only the maker's new values; the base is the content of the logic level's
// cartridge after the original ROM is loaded into it.
export const QUICK_ROBOT = (base: string): Mod => ({
  format: MOD_FORMAT,
  machine: 'postbot',
  base: { [CART]: base },
  edits: [
    { lens: 'pauses of the robot, in turns', path: [], value: { 'when the way ahead is closed': 2, 'after a turn': 1, 'after a step': 1 } },
  ],
});

export async function turnsLink(env: CheckEnv): Promise<Link> {
  return elaborateLink(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'postbot_turns');
}

async function rom(env: CheckEnv): Promise<Uint8Array> {
  const bytes = await env.fetch(ROM);
  if (sha256(bytes) !== ROM_SHA256) throw new Error(`${ROM} is not the build this check was written for`);
  return bytes;
}

async function lenses(env: CheckEnv, link: Link): Promise<Lenses> {
  return parseLenses(JSON.parse(await env.text('machines/postbot/lenses.json')), link.higher);
}

// ----- derivation --------------------------------------------------------------------------------------------------
//
// DERIVATION, one item for each value:
// - Each register and memory of the logic that the link maps from work memory: its address is the one that the
//   source's declarations give its variable. GBDK places a program's global variables (those not const, which stay in
//   ROM) one after the other in the order that the translation unit declares them, PostBot.c with the files it
//   includes, from the end of the copy of the sprite table that its start-up code keeps at the start of work memory:
//   the 0xA0 bytes from the page that its OAM DMA routine (ld a,page / ldh (0x46),a) copies. An int takes 2 bytes, low
//   byte first, a char 1, a struct its members in order. The ROM's code must also use the address of the variable (of
//   the struct, for a member) as the operand of an instruction.
// - The turn: the link's address is that of main's loop in the ROM, three calls and a jump back to the first, right
//   after the compiled `program[0] = 1; program[2] = 4; init_level();` that comes before main's
//   `while(1) { update(); update_music(); wait_vbl_done(); }` in the source.
// - Each level's start: init_level's case in levels.c, compiled as postbot.ugm states, found at the offset in the ROM
//   that the logic reads it from, and the lens field of each value at the same place.
// - Each pause of the robot: bot.c's `bot.delay = n;` in command_move, command_turn and update_bot, compiled as
//   `ld hl,bot.delay / ld (hl),n` (the first two) and `ld a,n / ld (bc),a` (update_bot, which holds bot.delay's address
//   in bc), found where the logic and its lens read n.
// - Each map that the logic copies (the 8 levels, the programming screen, the victory screen): the source's array, at
//   the offset in the ROM that the logic copies it from; for levels, the one that bank2.c's show_level copies for that
//   level.
// - The tile numbers and the count of levels that the logic states: the source's constants of the same names.

const SOURCES = ['PostBot.c', 'sounds.c', 'music.c', 'cursor.c', 'map.c', 'transmission.c', 'bot.c', 'levels.c', 'programming.c', 'bank1.c', 'bank2.c', 'bank3.c'];
const MAPS = ['level_1', 'level_2', 'level_3', 'level_4', 'level_5', 'level_6', 'level_7', 'level_8', 'programming', 'victory'];

type Variable = { path: string; address: number; size: number };

// The text without its comments and without the lines of the preprocessor other than those that #include a file.
const stripComments = (c: string): string => c.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '').replace(/^\s*#(?!include\s+").*$/gm, '');

// The translation unit of a C file: its text with each `#include "file"` replaced by that file's unit.
function unit(name: string, files: Map<string, string>): string {
  return stripComments(files.get(name)!).replace(/^\s*#include\s+"([^"]+)"\s*$/gm, (_, f: string) => (files.has(f) ? unit(f, files) : ''));
}

const SIZES: Record<string, number> = { int: 2, UINT16: 2, UWORD: 2, INT16: 2, WORD: 2, char: 1, UINT8: 1, UBYTE: 1, INT8: 1, BYTE: 1 };

// The global variables of a translation unit that are not const, each struct member as its own variable (path a.b),
// in the order declared, from `base`.
function globals(text: string, base: number): Variable[] {
  // The unit's statements at file scope; function bodies are left out.
  const statements: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (depth === 0 && ch === '{' && /\)\s*$/.test(current) && !/=/.test(current)) {
      // a function's body
      let d = 1;
      for (i++; d > 0; i++) d += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0;
      i--;
      current = '';
      continue;
    }
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (ch === ';' && depth === 0) {
      statements.push(current.trim());
      current = '';
    } else current += ch;
  }
  const structs = new Map<string, { name: string; type: string; count: number }[]>();
  const sizeOf = (type: string): number => {
    const s = /^struct\s+(\w+)$/.exec(type);
    if (s) return (structs.get(s[1]) ?? []).reduce((n, m) => n + sizeOf(m.type) * m.count, 0);
    const size = SIZES[type.replace(/^(unsigned|signed)\s+/, '')];
    if (size === undefined) throw new Error(`no size for the type "${type}"`);
    return size;
  };
  const declarator = (d: string, type: string): { name: string; type: string; count: number } => {
    const m = /^(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*(?:=.*)?$/s.exec(d.trim());
    if (!m) throw new Error(`cannot read the declaration "${d}"`);
    return { name: m[1], type, count: m[2] ? Number(m[2]) : 1 };
  };
  const out: Variable[] = [];
  let at = base;
  const place = (path: string, type: string, count: number): void => {
    const s = /^struct\s+(\w+)$/.exec(type);
    if (s && count === 1) {
      out.push({ path, address: at, size: sizeOf(type) });
      for (const m of structs.get(s[1]) ?? []) place(`${path}.${m.name}`, m.type, m.count);
      return;
    }
    const size = sizeOf(type) * count;
    out.push({ path, address: at, size });
    at += size;
  };
  for (const st of statements) {
    if (/^(typedef|enum|const|extern)\b/.test(st) || st === '') continue;
    const struct = /^struct\s+(\w+)\s*\{([^}]*)\}\s*(.*)$/s.exec(st);
    if (struct) {
      const members = struct[2].split(';').map((m) => m.trim()).filter((m) => m).map((m) => {
        const t = /^((?:struct\s+)?(?:unsigned\s+|signed\s+)?\w+)\s+(.*)$/s.exec(m)!;
        return declarator(t[2], t[1]);
      });
      structs.set(struct[1], members);
      for (const d of struct[3].split(',').filter((x) => x.trim())) place(declarator(d, '').name, `struct ${struct[1]}`, 1);
      continue;
    }
    if (/\(/.test(st)) continue; // a function's declaration
    const t = /^((?:struct\s+)?(?:unsigned\s+|signed\s+)?\w+)\s+(.*)$/s.exec(st);
    if (!t) continue;
    for (const d of t[2].split(',')) {
      const v = declarator(d, t[1]);
      place(v.name, v.type, v.count);
    }
  }
  return out;
}

// The values of a C array of bytes `const UBYTE name[] = { 0x01, ... };` in a source file.
function array(text: string, name: string): number[] {
  const m = new RegExp(`\\b${name}\\s*\\[\\s*\\]\\s*=\\s*\\{([^}]*)\\}`).exec(stripComments(text));
  if (!m) throw new Error(`no array "${name}"`);
  return m[1].split(',').map((x) => x.trim()).filter((x) => x).map((x) => Number(x));
}

// The constants of the logic's component, by name: a number, or a table of numbers.
function logicConstants(text: string): Map<string, number | number[]> {
  const out = new Map<string, number | number[]>();
  const num = (e: SyntaxExpr | TableItem): number => {
    if (e.k !== 'num') throw new Error('a constant that is not a number');
    return Number(e.num.value);
  };
  for (const d of parse(text, 'postbot.ugm')) {
    if (d.k !== 'component' || d.name !== 'postbot') continue;
    for (const m of d.members) if (m.k === 'const') out.set(m.name, Array.isArray(m.init) ? m.init.map(num) : num(m.init));
  }
  return out;
}

// The bytes of an IR expression that reads one byte, or a cat of bytes (the most significant first), of memory `mem`
// at constant indices: the indices, least significant first; null for any other expression.
function bytesOf(e: I.Expr, mem: number): number[] | null {
  if (e.k === 'mem' && e.slot === mem && e.index.k === 'const') return [Number(e.index.v)];
  if (e.k !== 'cat') return null;
  const parts = e.parts.map((p) => bytesOf(p, mem));
  if (parts.some((p) => p === null || p.length !== 1)) return null;
  return parts.map((p) => p![0]).reverse();
}

// The constant that the expression compares register `reg` with (reg == constant), when it has one.
function comparedWith(e: I.Expr, reg: number): number | null {
  if (e.k === 'bin' && e.op === 'eq' && e.l.k === 'reg' && e.l.slot === reg && e.r.k === 'const') return Number(e.r.v);
  for (const c of e.k === 'bin' ? [e.l, e.r] : e.k === 'mux' ? [e.c, e.t, e.f] : e.k === 'not' ? [e.e] : []) {
    const v = comparedWith(c, reg);
    if (v !== null) return v;
  }
  return null;
}

// Whether `file` holds `bytes` at `at`, where a null byte matches any.
const holds = (file: Uint8Array, at: number, bytes: (number | null)[]): boolean => bytes.every((b, k) => b === null || file[at + k] === b);
const hex = (bytes: (number | null)[]): string => bytes.map((b) => (b === null ? '??' : b.toString(16).padStart(2, '0'))).join(' ');

export const postbotDerivation: Check = {
  id: 'postbot-derivation',
  machine: 'postbot',
  async run(env: CheckEnv): Promise<CheckResult> {
    const files = new Map<string, string>();
    for (const f of [...SOURCES, ...MAPS.map((m) => `${m}.map`)]) files.set(f, new TextDecoder().decode(await env.fetch(`${BASE}/${f}`)));
    const file = await rom(env);
    const link = await turnsLink(env);
    const consts = logicConstants(await env.text('machines/postbot/postbot.ugm'));
    const constant = (name: string): number => consts.get(name) as number;
    const view = await lenses(env, link);
    const items: ItemResult[] = [];
    const item = (id: string, failures: string[]): void => { items.push({ id, passed: failures.length ? 0 : 1, total: 1, failures }); };

    // Where the data begins: after the sprite table that the OAM DMA routine copies.
    const dma = [...Array(0x4000).keys()].filter((i) => file[i] === 0x3e && file[i + 2] === 0xe0 && file[i + 3] === 0x46);
    const base = dma.length === 1 ? file[dma[0] + 1] * 0x100 + 0xa0 : -1;
    const main = unit('PostBot.c', files);
    const variables = new Map(globals(main, base).map((v) => [v.path, v]));
    const byName = new Map([...variables.values()].map((v) => [v.path.replace(/\./g, '_'), v]));
    // The addresses that the code uses as the operand of ld rr,nn, ld a,(nn) and ld (nn),a.
    const operands = new Set<number>();
    for (let i = 0; i + 2 < 0x4000; i++) if ([0x01, 0x11, 0x21, 0xfa, 0xea].includes(file[i])) operands.add(file[i + 1] | file[i + 2] << 8);
    const wram = link.lower.mems.findIndex((m) => m.path === 'board.wram');
    for (const m of link.maps) {
      if (m.k === 'mem' && m.lower !== wram) continue; // the cartridge itself
      const failures: string[] = [];
      const v = byName.get(m.path);
      if (base < 0) failures.push(`the ROM has ${dma.length} OAM DMA routines, not 1`);
      if (!v) failures.push('the source declares no global variable of this name');
      else {
        const top = variables.get(v.path.split('.')[0])!;
        if (!operands.has(top.address)) failures.push(`the code uses no operand ${top.address.toString(16)}, the address of ${top.path}`);
        const from = v.address - 0xc000;
        if (m.k === 'reg') {
          const bytes = bytesOf(m.value, wram);
          const want = Array.from({ length: v.size }, (_, k) => from + k);
          if (!bytes || bytes.join() !== want.join()) failures.push(`the link maps it from ${bytes ? `wram[${bytes.join(', ')}]` : 'something other than bytes of wram'}; the source places it at wram[${want.join(', ')}]`);
          if (link.higher.regs[m.higher].width !== 8 * v.size) failures.push(`it has ${link.higher.regs[m.higher].width} bits; the variable has ${8 * v.size}`);
        } else if (m.k === 'elem') {
          failures.push('the link maps it element by element from expressions, not from a range of wram');
        } else if (m.offset !== from || link.higher.mems[m.higher].size !== v.size) {
          failures.push(`the link maps it from wram[${m.offset} .. ${m.offset + link.higher.mems[m.higher].size}]; the source places it at wram[${from} .. ${from + v.size}]`);
        }
      }
      item(m.path, failures);
    }

    // The turn.
    {
      const failures: string[] = [];
      const ab = link.lower.regs.findIndex((r) => r.path === 'board.cpu.ab');
      const at = link.whenLower ? comparedWith(link.whenLower, ab) : null;
      const program = variables.get('program')?.address ?? -1;
      if (!/program\[0\]\s*=\s*1;\s*program\[2\]\s*=\s*4;\s*init_level\(\);\s*while\s*\(1\)\s*\{\s*update\(\);\s*update_music\(\);\s*wait_vbl_done\(\);\s*\}/.test(main)) failures.push('the source\'s main has no such loop');
      const before = [0x11, program & 0xff, program >> 8, 0x3e, 0x01, 0x12, 0x21, (program + 2) & 0xff, (program + 2) >> 8, 0x36, 0x04, 0xcd, null, null];
      if (at === null) failures.push('the link\'s condition compares the address bus with no constant');
      else {
        const loop = [0xcd, null, null, 0xcd, null, null, 0xcd, null, null, 0xc3, at & 0xff, at >> 8];
        if (!holds(file, at, loop)) failures.push(`the ROM at ${at.toString(16)} does not hold ${hex(loop)}`);
        if (!holds(file, at - before.length, before)) failures.push(`the ROM before ${at.toString(16)} does not hold ${hex(before)}`);
      }
      item('the turn: main\'s loop', failures);
    }

    // The starts of the levels.
    const levels = unit('levels.c', files);
    const starts = new Map([...levels.matchAll(/case (\d+):\s*bot\.direction = (\d+);\s*bot\.position\.x = (\d+);\s*bot\.position\.y = (\d+);/g)].map((m) => [Number(m[1]), m.slice(2).map(Number)]));
    const startLens = view.lenses.find((l) => l.name === 'the robot\'s start in each level');
    const fieldOf = (name: string) => (startLens && 'array' in startLens.view && 'record' in startLens.view.of ? startLens.view.of.record.find((f) => f.name === name) : undefined);
    for (let k = 0; k < 8; k++) {
      const failures: string[] = [];
      const s = starts.get(k);
      const [direction, x, y] = [variables.get('bot.direction'), variables.get('bot.position.x'), variables.get('bot.position.y')].map((v) => v?.address ?? 0);
      if (!s) failures.push('levels.c has no such case');
      else {
        const [d, px, py] = s;
        const code = [0x21, direction & 0xff, direction >> 8, 0x36, d, 0x11, x & 0xff, x >> 8, 0x3e, px & 0xff, 0x12, 0x13, 0x3e, px >> 8, 0x12,
          0x21, y & 0xff, y >> 8, 0x5d, 0x54, 0x3e, py & 0xff, 0x12, 0x13, 0x3e, py >> 8, 0x12];
        const at = constant('START') + k * constant('START_STRIDE');
        if (!holds(file, at, code)) failures.push(`the ROM at ${at.toString(16)} does not hold ${hex(code)}`);
        const places = { START_DIRECTION: 4, START_X: 9, START_X_HIGH: 13, START_Y: 21, START_Y_HIGH: 25 };
        for (const [name, place] of Object.entries(places)) if (constant(name) !== place) failures.push(`${name} is ${constant(name)}; the value is at ${place}`);
        const bitsAt = (lo: number, hi: number) => [...Array(8).keys()].map((b) => lo * 8 + b).concat([...Array(8).keys()].map((b) => hi * 8 + b)).join();
        const dir = fieldOf('direction');
        const fx = fieldOf('x');
        const fy = fieldOf('y');
        if (!startLens || !('stride' in startLens.view) || startLens.at !== constant('START') * 8 || startLens.view.stride !== constant('START_STRIDE') * 8
          || dir?.at !== places.START_DIRECTION * 8 || !fx || !('bits' in fx.of) || fx.of.bits.join() !== bitsAt(places.START_X, places.START_X_HIGH)
          || !fy || !('bits' in fy.of) || fy.of.bits.join() !== bitsAt(places.START_Y, places.START_Y_HIGH)) failures.push('the lens does not view these values');
      }
      item(`the start of level ${k + 1}`, failures);
    }

    // The pauses.
    const bot = unit('bot.c', files);
    const delay = variables.get('bot.delay')?.address ?? 0;
    const pauseLens = view.lenses.find((l) => l.name === 'pauses of the robot, in turns');
    const pauses = [
      { name: 'PAUSE_BLOCKED', field: 'when the way ahead is closed', fn: 'command_move', code: (n: number) => [0x21, delay & 0xff, delay >> 8, 0x36, n], operand: 4 },
      { name: 'PAUSE_TURN', field: 'after a turn', fn: 'command_turn', code: (n: number) => [0x21, delay & 0xff, delay >> 8, 0x36, n], operand: 4 },
      { name: 'PAUSE_STEP', field: 'after a step', fn: 'update_bot', code: (n: number) => [0x3e, n, 0x02], operand: 1 },
    ];
    for (const p of pauses) {
      const failures: string[] = [];
      const body = new RegExp(`void ${p.fn}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n\\}`).exec(bot)?.[1] ?? '';
      const n = /bot\.delay = (\d+);/.exec(body);
      if (!n) failures.push(`bot.c's ${p.fn} sets no bot.delay`);
      else {
        const code = p.code(Number(n[1]));
        const at = constant(p.name) - p.operand;
        if (!holds(file, at, code)) failures.push(`the ROM at ${at.toString(16)} does not hold ${hex(code)}`);
      }
      const f = pauseLens && 'record' in pauseLens.view ? pauseLens.view.record.find((x) => x.name === p.field) : undefined;
      if (!f || pauseLens!.at + f.at !== constant(p.name) * 8) failures.push('the lens does not view this value');
      item(`the pause: ${p.field}`, failures);
    }

    // The maps.
    const shown = [...unit('bank2.c', files).matchAll(/case (\d+):\s*return copy_map\(dest, (\w+)\);/g)].map((m) => [Number(m[1]), m[2]] as const);
    const levelMaps = consts.get('LEVEL_MAP') as number[];
    const copies: [string, string, number][] = [
      ...levelMaps.map((at, k): [string, string, number] => [`the map of level ${k + 1}`, shown.find(([c]) => c === k)?.[1] ?? '', at]),
      ['the programming screen', 'programming', constant('PROGRAMMING_MAP')],
      ['the victory screen', 'victory', constant('VICTORY_MAP')],
    ];
    for (const [id, name, at] of copies) {
      const failures: string[] = [];
      if (!files.has(`${name}.map`)) failures.push('the source copies no such map');
      else {
        const want = array(files.get(`${name}.map`)!, name);
        if (want.length !== 360) failures.push(`${name} has ${want.length} tiles, not 360`);
        else if (!holds(file, at, want)) failures.push(`the ROM at ${at.toString(16)} does not hold ${name}`);
      }
      item(id, failures);
    }

    // The constants.
    for (const [name, c] of [['TILE_OBJECTIVE_INACTIVE', 'tile_objective_inactive'], ['TILE_OBJECTIVE_ACTIVE', 'tile_objective_active'], ['LEVEL_COUNT', 'level_count']]) {
      const m = new RegExp(`const\\s+(?:unsigned\\s+)?\\w+\\s+${c}\\s*=\\s*(\\d+);`).exec(main);
      item(c, !m ? ['the source has no such constant'] : Number(m[1]) !== constant(name) ? [`the source gives ${m[1]}; the logic ${constant(name)}`] : []);
    }
    return { check: this.id, unit: 'value', items };
  },
};

// ----- link --------------------------------------------------------------------------------------------------------

function generator(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x;
  };
}

// Programs that complete levels 1 to 6: the main program (0-9), function 1 (10-14) and function 2 (15-19), with the
// commands 1 move, 2 turn left, 3 turn right, 4 transmit, 5 function 1, 6 function 2. Level 7 has none here: the player
// tries a few commands on it and runs them.
const SOLUTIONS: number[][] = [
  [1, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [1, 3, 4, 1, 2, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [1, 2, 4, 3, 3, 5, 6, 4, 0, 0, 1, 1, 3, 0, 0, 1, 1, 1, 4, 3],
  [5, 5, 5, 5, 5, 0, 0, 0, 0, 0, 1, 6, 2, 0, 0, 2, 4, 3, 3, 4],
  [6, 5, 3, 6, 6, 5, 0, 0, 0, 0, 2, 4, 3, 3, 4, 1, 1, 1, 0, 0],
  [0, 3, 3, 6, 6, 0, 1, 3, 4, 6, 3, 1, 1, 2, 4, 3, 4, 5, 5, 6],
  [1, 1, 3, 1, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
];

const RIGHT = 0x01;
const LEFT = 0x02;
const UP = 0x04;
const DOWN = 0x08;
const A = 0x10;
const B = 0x20;
const SELECT = 0x40;

// The player's controls for one play, from the logic level's state at each turn. The player enters the program for
// the level (moving the cursor to the first command that differs, then pressing A or B until it is right), runs it,
// and between levels holds Right through the turn that completes one, while the game waits for a key. Now and then
// it presses a key at random instead, or runs the program before it is complete; a program that has ended, or has run
// for long, without completing the level is stopped with B and corrected.
export function player(seed: number): (logic: Executor) => number {
  const next = generator(0x9057b07 + seed);
  let running = 0; // turns since the program started
  return (logic) => {
    const reg = (name: string) => Number(logic.reg(name));
    const prev = reg('joypad_prev');
    const screen = reg('screen');
    const level = reg('level');
    const program = Array.from({ length: 20 }, (_, i) => Number(logic.memValue(logic.memSlot('program'), i)));
    const target = SOLUTIONS[Math.min(level, SOLUTIONS.length - 1)];
    running = screen === 2 ? running + 1 : 0;
    if (screen === 2) {
      // The turn that delivers the last transmission completes the level, and the game then waits for a key.
      if (reg('transmission_active') !== 0 && reg('objectives') === 1) return RIGHT;
      const ended = reg('bot_command') >= 20 && reg('transmission_active') === 0 && reg('bot_delay') === 0 && reg('bot_animation') === 0;
      const press = ended || running > 2500 || next() % 2000 === 0 ? B : next() % 3000 === 0 ? SELECT : 0;
      return prev !== 0 ? 0 : press;
    }
    // Each press is a key pressed alone after the keys were released.
    if (prev !== 0) return 0;
    const r = next() % 100;
    if (r < 3) return [UP, DOWN, LEFT, RIGHT, A, B][next() % 6];
    const differs = program.findIndex((c, i) => c !== target[i]);
    if (screen === 1) return differs < 0 || r < 5 ? A : SELECT;
    if (screen !== 3) return 0;
    if (differs < 0 || r < 5) return SELECT;
    const row = Math.floor(differs / 5);
    const col = differs % 5;
    const cursorRow = reg('cursor_row');
    const cursorCol = reg('cursor_col');
    if (cursorRow !== row) return cursorRow < row ? DOWN : UP;
    if (cursorCol !== col) return cursorCol < col ? RIGHT : LEFT;
    return (target[differs] - program[differs] + 7) % 7 <= 3 ? A : B;
  };
}

// One play: both levels from the given cartridge content, linked for `turns` turns.
export function play(link: Link, content: Uint8Array, seed: number, turns: number, watch?: (turn: number, logic: Executor) => void): ItemResult {
  const lower = compiled(link.lower);
  const higher = new Machine(link.higher);
  const slot = lower.memSlot('board.cart.rom');
  content.forEach((b, i) => lower.setMemValue(slot, i, BigInt(b)));
  // The title screens: the first waits for any key, the second for Start.
  for (const [buttons, frames] of [[0, 60], [A, 4], [0, 30], [0x80, 4], [0, 1]]) {
    lower.setInput('buttons', BigInt(buttons));
    lower.run(frames * FRAME, [], () => false);
  }
  const checker = new LinkChecker(link, lower, higher);
  const failures: string[] = [];
  if (!checker.adopt(BUDGET)) return { id: `play ${seed}`, passed: 0, total: 1, failures: ['the game reached no turn of its main loop'] };
  const controls = player(seed);
  const run = checker.run(turns, BUDGET, (turn) => {
    watch?.(turn, higher);
    const buttons = BigInt(controls(higher));
    lower.setInput('buttons', buttons);
    higher.setInput('buttons', buttons);
  });
  if (run.divergence) {
    const d = run.divergence;
    const diffs = d.differences.slice(0, 8).map((x) => `${x.path}${x.index === null ? '' : `[${x.index}]`}: ${x.higher} vs ${x.mapped}`);
    failures.push(`at turn ${d.point}: ${d.reason}${diffs.length ? `; ${diffs.join('; ')}` : ''}`);
  }
  return { id: `play ${seed}`, passed: run.points, total: run.points + (run.divergence ? 1 : 0), failures };
}

async function plays(env: CheckEnv, id: string, modded: boolean): Promise<CheckResult> {
  const link = await turnsLink(env);
  // The person's copy, as the logic level's cartridge holds it once loaded.
  const loaded = new Machine(link.higher);
  const slot = loaded.memSlot('file');
  (await rom(env)).forEach((b, i) => loaded.setMemValue(slot, i, BigInt(b)));
  let content = readTarget(loaded, link.higher, { storage: 'cartridge' });
  const items: ItemResult[] = [];
  if (modded) {
    const view = await lenses(env, link);
    const base: Contents = new Map([[CART, content]]);
    const mod = QUICK_ROBOT(fingerprint(content));
    const problems = checkMod(mod, base, view);
    if (problems.length) items.push({ id: 'the mod', passed: 0, total: 1, failures: problems });
    content = applyMod(mod, base, view).contents.get(CART)!;
  }
  for (const p of modded ? MODDED_PLAYS : ORIGINAL_PLAYS) items.push(play(link, content, p.seed, p.turns));
  return { check: id, unit: 'play', items };
}

export const postbotLink: Check = {
  id: 'postbot-link',
  machine: 'postbot',
  run: (env) => plays(env, 'postbot-link', false),
};

export const postbotMod: Check = {
  id: 'postbot-mod',
  machine: 'postbot',
  run: (env) => plays(env, 'postbot-mod', true),
};
