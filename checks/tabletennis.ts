// Checks of 8-Bit Table Tennis (machines/tabletennis) against the game itself: its source and its released ROM, both
// fetched at fixed revisions (https://github.com/mike42/8bit-table-tennis, MIT licence, Copyright (c) 2020 Michael
// Billington) and never committed. The ROM's SHA-256 is checked, so each check runs on the release it names.
//
// - tabletennis-derivation: the values that the logic level takes from the game's code. Each register that the link
//   maps is the zero-page variable of the same name, at the address that the source's ZEROPAGE declarations give it
//   (ca65 places them in the order declared); and each field of each lens is the operand of the immediate
//   instruction that the source names for it, at the place in the ROM where the source's instructions around it,
//   assembled, are found. The unit is the derived value.
// - tabletennis-link: the link table_tennis_frames, run side by side on the original ROM for generated play. The unit
//   is the play; a play passes when the levels agree at every frame of it.
// - tabletennis-mod: the same, on the ROM with the mod QUICK_MATCH applied through the mod mechanism (src/mod.ts),
//   so that the NES runs the modded copy and the logic level reads the modded rules.
//
// Each play starts from power-on with the controllers released and is linked from the second frame at which the
// program shows its title screen (scroll_nmt is 1), when it has surely reached its title loop: before that, the
// program sets up the screen with reads of $2002 that can take the NMI of a frame, which the logic does not describe.
// The players' controls are then generated from the logic level's state at each frame (players()), the same for both
// levels.

import { applyMod, checkMod, fingerprint, MOD_FORMAT, readTarget, type Contents, type Mod } from '../src/mod.ts';
import { elaborateLink } from '../src/elaborate.ts';
import { LinkChecker } from '../src/link.ts';
import { Machine } from '../src/interpret.ts';
import { parseLenses, type Lenses } from '../src/lens.ts';
import { sha256 } from '../src/sha256.ts';
import type { Executor } from '../src/executor.ts';
import type { Link } from '../src/ir.ts';
import { compiled } from '../src/compile.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { NES_FILES } from './accuracycoin.ts';

export const FILES = [...NES_FILES, 'machines/tabletennis/link.ugm', 'machines/tabletennis/tabletennis.ugm'];

export const REVISION = '7dbc27460e01f5d7fa85228ed4c637bfc9fb7b9b'; // tag v1.0
const SOURCE = `https://raw.githubusercontent.com/mike42/8bit-table-tennis/${REVISION}/table_tennis.s`;
export const ROM = 'https://github.com/mike42/8bit-table-tennis/releases/download/v1.0/table_tennis_v1.0.nes';
export const ROM_SHA256 = '05122457672f95fcf2ee518c3f37e506617725c2d031100b1b1c8b7785068ea3';
const CART = 'storage:cartridge';
// The plays of each check, each long enough for a game to its end, the title screen again, and a new game: on the
// original ROM, 11 points to 2 by frame 5009; with QUICK_MATCH, games won 5 to 1 by each player by frame 2614.
const ORIGINAL_PLAYS = [{ seed: 0, frames: 5300 }];
const MODDED_PLAYS = [{ seed: 2, frames: 2700 }];
const BUDGET = 341 * 262; // dots in a frame

// A quicker match: five points to win, a faster serve, and a shorter pause after each point. Only the maker's new
// values; the base is the content of the logic level's cartridge after the original ROM is loaded into it.
export const QUICK_MATCH = (base: string): Mod => ({
  format: MOD_FORMAT,
  machine: 'tabletennis',
  base: { [CART]: base },
  edits: [
    { lens: 'points to win', path: [], value: { 'player 1': 5, 'player 2': 5 } },
    { lens: 'serve speed', path: [], value: { across: 3, 'up and down': 2 } },
    { lens: 'pause after a point, in frames', path: [], value: { 'player 1 misses': 40, 'player 2 misses': 40 } },
  ],
});

async function tableTennisLink(env: CheckEnv): Promise<Link> {
  return elaborateLink(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'table_tennis_frames');
}

async function rom(env: CheckEnv): Promise<Uint8Array> {
  const bytes = await env.fetch(ROM);
  if (sha256(bytes) !== ROM_SHA256) throw new Error(`${ROM} is not the release this check was written for`);
  return bytes;
}

async function lenses(env: CheckEnv, link: Link): Promise<Lenses> {
  return parseLenses(JSON.parse(await env.text('machines/tabletennis/lenses.json')), link.higher);
}

// ----- derivation ----------------------------------------------------------------------------------------------

// The zero-page address of each variable that the source declares there.
function zeroPage(source: string): Map<string, number> {
  const out = new Map<string, number>();
  let segment = '';
  let next = 0;
  for (const line of source.split('\n')) {
    const seg = /^\s*\.segment\s+"(\w+)"/.exec(line);
    if (seg) segment = seg[1];
    const res = /^\s*(\w+):\s*\.res\s+(\d+)/.exec(line);
    if (res && segment === 'ZEROPAGE') {
      out.set(res[1], next);
      next += Number(res[2]);
    }
  }
  return out;
}

// The source's instructions, in order, without comments, each as [label above it, mnemonic, operand].
type Instruction = { after: string; op: string; arg: string };
function instructions(source: string): Instruction[] {
  const out: Instruction[] = [];
  let label = '';
  for (const raw of source.split('\n')) {
    const line = raw.replace(/;.*/, '').trim();
    const l = /^([@\w]+):/.exec(line);
    if (l) label = l[1];
    const m = /^([a-z]{3})\s+(.*)$/.exec(line.replace(/^[@\w]+:\s*/, ''));
    if (m) out.push({ after: label, op: m[1], arg: m[2].trim() });
  }
  return out;
}

const OPCODES: Record<string, { imm: number; zp: number }> = { lda: { imm: 0xa9, zp: 0xa5 }, sta: { imm: -1, zp: 0x85 }, cmp: { imm: 0xc9, zp: 0xc5 } };

// For each lens field, the source's instructions around it: the field is the operand of the one that is immediate.
const RULES: { lens: string; field: string; label: string; code: string[] }[] = [
  { lens: 'points to win', field: 'player 1', label: 'check_game_over', code: ['lda player1_score', 'cmp #(11)'] },
  { lens: 'points to win', field: 'player 2', label: 'check_game_over', code: ['lda player2_score', 'cmp #(11)'] },
  { lens: 'serve speed', field: 'across', label: 'main', code: ['lda #2', 'sta ball_x_speed'] },
  { lens: 'serve speed', field: 'up and down', label: 'main', code: ['lda #1', 'sta ball_y_speed'] },
  { lens: 'pause after a point, in frames', field: 'player 1 misses', label: '@player_1_missed', code: ['lda #100', 'sta state_delay_counter'] },
  { lens: 'pause after a point, in frames', field: 'player 2 misses', label: '@player_2_missed', code: ['lda #100', 'sta state_delay_counter'] },
];

export const tabletennisDerivation: Check = {
  id: 'tabletennis-derivation',
  machine: 'tabletennis',
  async run(env: CheckEnv): Promise<CheckResult> {
    const source = new TextDecoder().decode(await env.fetch(SOURCE));
    const file = await rom(env);
    const link = await tableTennisLink(env);
    const zp = zeroPage(source);
    const ram = link.lower.mems.findIndex((m) => m.path === 'ram');
    const items: ItemResult[] = [];
    for (const m of link.maps) {
      if (m.k !== 'reg') continue;
      const v = m.value;
      const at = v.k === 'mem' && v.slot === ram && v.index.k === 'const' ? Number(v.index.v) : null;
      const want = zp.get(m.path);
      const failures = want === undefined ? ['the source declares no zero-page variable of this name']
        : at !== want ? [`the link maps it from ${at === null ? 'something other than one byte of ram' : `ram[${at}]`}; the source places it at ${want}`] : [];
      items.push({ id: m.path, passed: failures.length ? 0 : 1, total: 1, failures });
    }
    const code = instructions(source);
    const view = await lenses(env, link);
    for (const r of RULES) {
      const failures: string[] = [];
      const want = r.code.map((c) => { const [op, ...arg] = c.split(' '); return { op, arg: arg.join(' ') }; });
      const start = code.findIndex((x, i) => x.after === r.label && want.every((w, k) => code[i + k]?.op === w.op && code[i + k]?.arg === w.arg));
      if (start < 0) failures.push(`the source has no ${r.code.join(' / ')} after ${r.label}`);
      const bytes: number[] = [];
      let operand = -1;
      let value = -1;
      for (const w of want) {
        const imm = /^#\(?(\d+)\)?$/.exec(w.arg);
        if (imm) {
          bytes.push(OPCODES[w.op].imm, Number(imm[1]));
          operand = bytes.length - 1;
          value = Number(imm[1]);
        } else {
          bytes.push(OPCODES[w.op].zp, zp.get(w.arg) ?? -1);
        }
      }
      const lens = view.lenses.find((l) => l.name === r.lens);
      const f = lens && 'record' in lens.view ? lens.view.record.find((x) => x.name === r.field) : undefined;
      if (!lens || !f) failures.push('no lens field of this name');
      else {
        const at = (lens.at + f.at) / 8;
        const found = bytes.every((b, k) => file[at - operand + k] === b);
        if (!found) failures.push(`the ROM at ${at - operand} does not hold ${bytes.map((b) => b.toString(16)).join(' ')}`);
        else if (file[at] !== value) failures.push(`the operand is ${file[at]}, not ${value}`);
      }
      items.push({ id: `${r.lens}: ${r.field}`, passed: failures.length ? 0 : 1, total: 1, failures });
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

// The two players' controls for one play, from the logic level's state at each frame. Each time the ball starts
// toward a player, that player picks an aim: a point up to AIM pixels above or below the ball, which the middle of
// the paddle follows (a paddle returns the ball only when the aim is within 20 pixels of it). Each player sometimes
// presses at random instead (both directions at once among them), and sometimes presses A; player 1 sometimes
// presses Start.
const AIM = 44;
export function players(seed: number): (logic: Executor) => [number, number] {
  const next = generator(0x7ab1e + seed);
  const aim = [0, 0];
  let toward = -1;
  return (logic) => {
    const reg = (name: string) => Number(logic.reg(name));
    const left = reg('ball_state') & 1;
    if (left !== toward) {
      toward = left;
      aim[left ? 0 : 1] = (next() % (2 * AIM + 1)) - AIM;
    }
    const pad = (k: number): number => {
      const r = next() % 100;
      let p = 0;
      if (r < 85) {
        const middle = reg(k === 0 ? 'player1_y' : 'player2_y') + 12;
        const target = reg('ball_y') + aim[k];
        if (middle + 2 < target) p = 0x20;
        else if (middle > target + 2) p = 0x10;
      } else {
        p = [0x00, 0x10, 0x20, 0x30][r % 4];
      }
      return next() % 40 === 0 ? p | 0x01 : p;
    };
    const p1 = pad(0) | (next() % 30 === 0 ? 0x08 : 0);
    return [p1, pad(1)];
  };
}

// One play: both levels from the given cartridge content, linked for `frames` frames.
function play(link: Link, content: Uint8Array, seed: number, frames: number): ItemResult {
  const lower = compiled(link.lower);
  const higher = new Machine(link.higher);
  const load = (m: Executor, path: string) => {
    const slot = m.memSlot(path);
    content.forEach((b, i) => m.setMemValue(slot, i, BigInt(b)));
  };
  load(lower, 'cart.file');
  load(higher, 'file');
  const ram = lower.memSlot('ram');
  const frame = link.atLower;
  for (let titled = 0; titled < 2; lower.clock()) {
    lower.settle();
    if (lower.signalValue(frame) === 1n && lower.memValue(ram, 0x06) === 1n) titled++;
    if (titled === 2) break;
  }
  const controls = players(seed);
  const run = new LinkChecker(link, lower, higher).run(frames, BUDGET, () => {
    const [p1, p2] = controls(higher);
    for (const m of [lower, higher]) {
      m.setInput('pad1', BigInt(p1));
      m.setInput('pad2', BigInt(p2));
    }
  });
  const failures: string[] = [];
  if (run.divergence) {
    const d = run.divergence;
    const diffs = d.differences.slice(0, 8).map((x) => `${x.path}${x.index === null ? '' : `[${x.index}]`}: ${x.higher} vs ${x.mapped}`);
    failures.push(`at frame ${d.point}: ${d.reason}${diffs.length ? `; ${diffs.join('; ')}` : ''}`);
  }
  return { id: `play ${seed}`, passed: run.points, total: run.points + (run.divergence ? 1 : 0), failures };
}

async function plays(env: CheckEnv, id: string, modded: boolean): Promise<CheckResult> {
  const link = await tableTennisLink(env);
  // The person's copy, as the logic level's cartridge holds it once loaded.
  const loaded = new Machine(link.higher);
  const slot = loaded.memSlot('file');
  (await rom(env)).forEach((b, i) => loaded.setMemValue(slot, i, BigInt(b)));
  let content = readTarget(loaded, link.higher, { storage: 'cartridge' });
  const items: ItemResult[] = [];
  if (modded) {
    const view = await lenses(env, link);
    const base: Contents = new Map([[CART, content]]);
    const mod = QUICK_MATCH(fingerprint(content));
    const problems = checkMod(mod, base, view);
    if (problems.length) items.push({ id: 'the mod', passed: 0, total: 1, failures: problems });
    content = applyMod(mod, base, view).contents.get(CART)!;
  }
  for (const p of modded ? MODDED_PLAYS : ORIGINAL_PLAYS) items.push(play(link, content, p.seed, p.frames));
  return { check: id, unit: 'play', items };
}

export const tabletennisLink: Check = {
  id: 'tabletennis-link',
  machine: 'tabletennis',
  run: (env) => plays(env, 'tabletennis-link', false),
};

export const tabletennisMod: Check = {
  id: 'tabletennis-mod',
  machine: 'tabletennis',
  run: (env) => plays(env, 'tabletennis-mod', true),
};
