// The Intellivision's picture chip (machines/stic, root stic_bench) against MAME's (src/mame/mattel/stic.cpp,
// BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A
// case is the chip's registers, a screen of cards and the graphics memory; it runs one frame, and compares its picture,
// 189 by 240 dots, and what each object has touched. The unit of the result is what the cases of a unit have in common.
// Each unit has the SHA-256 of what MAME gives for its cases, driven by test/stic-oracle.cpp; test/stic.test.ts compiles
// MAME's at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The
// check runs the cases on the WebAssembly tier.
//
// Not compared: objects that go below the last card or right of the picture's 192 dots, whose collisions there MAME
// counts further than machines/stic does; the ROM's patterns from 64 on for objects while each card has a background
// colour, which the Intellivision Wiki says the chip cannot show and MAME shows; and an object two patterns high whose
// first is an odd one.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

const FILES = ['machines/stic/bench.ugm', 'machines/stic/stic.ugm', 'machines/stic/ra39600.ugm'];
const CASES = 12; // of each unit
const [WIDTH, HEIGHT] = [189, 240];
export const RESULT = WIDTH * HEIGHT + 16;
const REGISTERS = 0x33;

// What a unit's cases have in common: whether the colour stack gives the backgrounds, whether every card has coloured
// squares, how many objects there are, the bits that they always or never have in their three registers, whether there
// are delays and covers, and whether the frame shows cards.
type Unit = { stack?: boolean; squares?: boolean; objects?: number; set?: number[]; clear?: number[]; delays?: boolean; covers?: boolean; off?: boolean; near?: boolean };
const SHAPE = 0xf80; // of an object: mirrored, higher, two patterns
const UNITS: Record<string, Unit> = {
  'a background colour for each card': { stack: false },
  'backgrounds from the colour stack': { stack: true },
  'coloured squares': { stack: true, squares: true },
  'objects of one size over the cards': { objects: 8, clear: [0x400, SHAPE, 0x2000] },
  'objects that the cards cover': { objects: 8, set: [0x200, 0, 0x2000], clear: [0x400, SHAPE, 0] },
  'objects of every size': { objects: 8, clear: [0, 0xc00, 0] },
  'mirrored objects': { objects: 8 },
  'objects close together': { objects: 8, near: true },
  'hidden objects that touch': { objects: 8, near: true, set: [0x100, 0, 0], clear: [0x200, 0, 0] },
  'delays': { objects: 4, delays: true },
  'a covered row and column': { objects: 8, delays: true, covers: true },
  'a frame that shows no cards': { objects: 4, off: true },
};
export const NAMES: readonly string[] = Object.keys(UNITS);

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

export type Case = { registers: number[]; stack: number; shows: number; cards: number[]; graphics: number[] };

export function cases(name: string): Case[] {
  const unit = UNITS[name];
  const next = sequence((NAMES.indexOf(name) + 1) * 0x9e3779b1);
  return Array.from({ length: CASES }, (): Case => {
    const registers = Array.from({ length: REGISTERS }, () => 0);
    const stack = unit.stack === undefined ? next(2) : Number(unit.stack);
    if (unit.delays) [registers[0x30], registers[0x31]] = [next(8), next(8)];
    if (unit.covers) registers[0x32] = next(4);
    for (let r = 0x28; r <= 0x2c; r++) registers[r] = next(16);
    for (let n = 0; n < (unit.objects ?? 0); n++) {
      let [x, y, look] = [next(0x800) & 0x700, next(0x1000) & 0xf80, next(0x4000)];
      const fix = (v: number, k: number): number => (v | (unit.set?.[k] ?? 0)) & ~(unit.clear?.[k] ?? 0);
      [x, y, look] = [fix(x, 0), fix(y, 1), fix(look, 2)];
      if (y & 0x80) look &= ~8;
      if (!stack && !(look & 0x800)) look &= ~0x600;
      const height = (y & 0x80 ? 8 : 4) << ((y >> 8) & 3); // in dots of a card
      const [across, down] = [165, Math.min(128, 105 - height - registers[0x31])];
      x |= unit.near ? 60 + next(24) : next(across);
      y |= unit.near ? Math.min(down - 1, 8 + next(24)) : next(down);
      [registers[n], registers[8 + n], registers[0x10 + n]] = [x, y, look];
    }
    const cards = Array.from({ length: 240 }, () => (unit.squares && next(4) ? (next(0x4000) & 0x27ff) | 0x1000 : next(0x4000)));
    const graphics = Array.from({ length: 0xa00 }, () => (next(3) ? next(0x100) : 0));
    return { registers, stack, shows: unit.off ? 0 : 1, cards, graphics };
  });
}

// A case as test/stic-oracle.cpp reads it.
export function caseBytes(c: Case): number[] {
  const word = (v: number): number[] => [v & 0xff, v >> 8];
  return [...c.registers.flatMap(word), c.stack, c.shows, ...c.cards.flatMap(word), ...c.graphics];
}

// The picture of a case's frame, a byte for a dot, and the objects' collision registers.
export function run(m: Executor, c: Case): Uint8Array {
  m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
  m.writeMemory(m.memSlot('graphics'), Uint32Array.from({ length: 0x1000 }, (_, a) => c.graphics[a] ?? 0));
  m.writeMemory(m.memSlot('cards.words'), Uint32Array.from({ length: 352 }, (_, a) => c.cards[a] ?? 0));
  const input = (name: string, v: number): void => m.setInput(name, BigInt(v));
  const reach = (rs: number, v: number | null): void => {
    input('rs', rs);
    input('din', v ?? 0);
    input('write', v === null ? 0 : 1);
    input('read', v === null ? 1 : 0);
    m.settle();
    m.clock();
  };
  c.registers.forEach((v, r) => { if (r !== 0x20 && r !== 0x21) reach(r, v); });
  reach(0x21, c.stack ? null : 0);
  if (c.shows) reach(0x20, 0);
  input('write', 0);
  input('read', 0);
  const tick = (): void => { m.settle(); m.clock(); };
  const line = (): bigint => m.reg('chip.line');
  while (line() === 0n) tick();
  while (line() !== 0n) tick();
  const touched = Array.from({ length: 8 }, (_, n) => 0x3c00 | Number(m.memValue(m.memSlot('chip.touched'), n)));
  while (line() !== 25n) tick();
  const out = new Uint8Array(RESULT);
  const picture = m.memSlot('picture');
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) out[y * WIDTH + x] = Number(m.memValue(picture, 192 * y + x));
  }
  out.set(touched.flatMap((v) => [v & 0xff, v >> 8]), WIDTH * HEIGHT);
  return out;
}

export const load = async (env: Pick<CheckEnv, 'text'>): Promise<Executor> =>
  wasm(elaborate(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'stic_bench'));

// What MAME gives for each unit of UNITS: the SHA-256 of its cases, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '51208df710a949eb', '911257de2e5e93c6', 'a3534f1742d7429f', 'cc948810a67bcd06', 'c8b3abd989e2f23e', '8f30d896ce97254d',
  '91dd2b4a95501cb4', 'b0b5838efb39cc47', 'fc1436b3dfdd4716', '4f0a3eea1d2246b7', '7a1d8162e46c6f4f', 'e54bdd2cb6cc1b28',
];

export const digest = (list: Uint8Array[]): string => {
  const all = new Uint8Array(RESULT * list.length);
  list.forEach((b, k) => all.set(b, k * RESULT));
  return sha256(all).slice(0, 16);
};

export const sticMame: Check = {
  id: 'stic-mame',
  machine: 'stic',
  async run(env: CheckEnv): Promise<CheckResult> {
    const m = await load(env);
    const items = NAMES.map((name, k): ItemResult => {
      const ok = digest(cases(name).map((c) => run(m, c))) === MAME_SAW[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['its pictures or collisions differ from those of MAME\'s'] };
    });
    return { check: 'stic-mame', unit: 'group of cases', items };
  },
};
