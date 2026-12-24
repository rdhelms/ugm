// The Blitter and the object processor of the Jaguar's Tom (machines/jaguar-tom, roots jaguar_blitter_bench and
// jaguar_objects_bench) against MAME's (src/mame/atari/jagblit.ipp and jagobj.ipp, BSD-3-Clause) at MAME_REVISION. The
// corpus is UGM's own: this file makes the cases from a pseudo-random sequence.
//  - Blits: CASES of each kind, by pixels and by phrases, over windows of every size of pixel, with every logical
//    operation, steps, fractions, masks, clipping, the comparators, shading and Z. What is compared is A1's and A2's
//    pointers after each and, after a kind's last, 128 KiB of RAM.
//  - Lists of objects: CASES of each kind, 3 lines of each: bitmaps of every depth, scaled, mirrored, transparent and
//    added, branches, the stop and the graphics processor's object. What is compared is every pixel of the line buffer,
//    the interrupts and OB after each line and, after a kind's last, 128 KiB of RAM, in which the objects are written back.
// Each kind has the SHA-256 of what MAME gives, driven by test/jaguar-tom-oracle.cpp; test/jaguar-tom-mame.test.ts
// compiles MAME's at that revision (fetched at test time, never stored here) and requires that it gives exactly these
// hashes. The check runs on the WebAssembly tier.
//
// One more item needs no reference: a strip of 18 pixels by phrases with computed intensities and Z, as the example in
// Atari's Software Reference Manual sets it up (but for the top byte of its intensity increment, which the manual says
// elsewhere to leave at 0). The colours and Z expected follow from its numbers.
//
// Not compared, because MAME does not do what the manual says or leaves it out: a pitch other than 1 where Y is not 0,
// clipping by A1 when it is the source, sums of source and destination below 0 or in the colours, the bit comparator,
// the Z of polygons, shading by phrases (MAME shades each pixel as the phrase's first), the pointers after phrases of
// pixels that are not of 16 bits, the pitch of objects of 4 bits or more, objects of 16 bits that begin at an odd pixel
// (MAME draws that one twice), scaled objects that are added, and the place of pixels of 24 bits.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['bench', 'blitter', 'objects', 'risc'].map((name) => `machines/jaguar-tom/${name}.ugm`);
const CASES = 64;
const LINES = 3;

type Next = (n: number) => number;
export type Unit = { name: string; objects: number; seed: number; kind: number };
const BLITS = ['copies by pixels', 'copies between sizes of pixel', 'fills by pixels', 'A1 with fractions', 'A2 masked', 'copies by phrases', 'fills by phrases',
  'the source as destination', 'clipping', 'the comparator of data', 'the comparator of Z', 'shading', 'the source shaded', 'sums'];
const LISTS = ['1 bit', '2 bits', '4 bits', '8 bits', '16 bits', '24 bits', 'scaled', 'branches', 'lists of many'];
export const UNITS: readonly Unit[] = [
  ...BLITS.map((name, kind) => ({ name: `blits: ${name}`, objects: 0, kind })),
  ...LISTS.map((name, kind) => ({ name: `objects: ${name}`, objects: 1, kind })),
].map((u, k) => ({ ...u, seed: Math.imul(k + 1, 0x9e3779b1) >>> 0 }));

function sequence(seed: number): Next {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}
const word = (next: Next): number => next(65536) * 65536 + next(65536);

export function outside(u: Unit): [ram: Uint32Array, rom: Uint32Array] {
  const next = sequence(u.seed ^ 0x55aa1234);
  const some = (): Uint32Array => Uint32Array.from({ length: 16384 }, () => word(next));
  return [some(), some()];
}

// ----- blits -----------------------------------------------------------------------------------------------------------

// The registers' places, and the command's bits.
const R = { base1: 0, flags1: 1, clip: 2, pixel1: 3, step1: 4, part1: 5, fraction1: 6, inc1: 7, incPart1: 8, base2: 9, flags2: 10, mask2: 11, pixel2: 12, step2: 13, cmd: 14, count: 15,
  srcd: 16, dstd: 18, dstz: 20, srcz1: 22, srcz2: 24, patd: 26, iinc: 28, zinc: 29, stop: 30, intensity: 31, z: 35 };
const REGISTERS = 39;
const SRCEN = 1, SRCENZ = 2, SRCENX = 4, DSTEN = 8, DSTENZ = 16, DSTWRZ = 32, CLIP = 64, UPDA1F = 256, UPDA1 = 512, UPDA2 = 1024, DSTA2 = 2048, GOURD = 4096, GOURZ = 8192, PATDSEL = 1 << 16, ADDDSEL = 1 << 17,
  CMPDST = 1 << 25, DCOMPEN = 1 << 27, BKGWREN = 1 << 28, SRCSHADE = 1 << 30;
export type Blit = { registers: number[]; told: boolean };

export function blits(u: Unit): Blit[] {
  const next = sequence(u.seed);
  return Array.from({ length: CASES }, () => blit(u.kind, next));
}
function blit(kind: number, next: Next): Blit {
  const g = Array<number>(REGISTERS).fill(0);
  const phrases = [5, 6].includes(kind) || ([9, 10, 12, 13].includes(kind) && next(2) === 1);
  const only16 = kind >= 10;
  const size = only16 ? 4 : phrases || kind === 9 ? 3 + (kind === 9 ? next(2) : next(3)) : next(6);
  const from = kind === 1 ? next(size + 1) : size;
  const per = 64 >> size;
  const flags = (z: number, width: number, pitch: number, zoffs: number, add: number): number => pitch | (z << 3) | (zoffs << 6) | (width << 9) | (add << 16);
  // A window of 16 pixels at least, and a whole number of phrases wide.
  const widths = (z: number): number => { const e = Math.max(4, 8 - z) + next(2); return next(4) | (e << 2); };
  const wide = (w: number): number => ((4 | (w & 3)) << (w >> 2)) >> 2;
  const [w1, w2] = [widths(size), widths(from)];
  const withZ = kind === 10;
  const flat = withZ || next(4) === 0; // one line, whose phrases may lie apart
  const pitch = withZ ? 1 : flat ? next(4) : 0;
  const rows = flat ? 1 : 1 + next(4);
  const [x1, x2] = [next(phrases ? per * 2 : 12), next(phrases ? per * 2 : 12)];
  const yadd = !phrases && !flat && next(3) === 0 ? 4 : 0;
  // Y stays in the window: it begins at 14 where it goes along with X.
  const n = 1 + next(phrases ? Math.min(3 * per, 40) : yadd ? 3 : 12);
  const back = !phrases && next(4) === 0;
  const y1 = flat ? 0 : yadd ? 14 : next(8);
  const y2 = flat ? 0 : yadd ? 14 : next(8);
  // The destination lies below 8000h and the source above, or in the cartridge.
  const base1 = next(0x200) * 8;
  const base2 = (next(3) === 0 ? 0x800000 : 0x8000) + next(0x200) * 8;
  const start = (x: number): number => (back ? x + 12 : x);
  const signs = (back ? 8 : 0) | (yadd && next(2) ? 16 : 0);
  const add = phrases ? 0 : (next(8) === 0 ? 2 : 1) | yadd;
  let to: number = R.flags1, other: number = R.flags2;
  g[to] = flags(size, w1, pitch, withZ ? 1 : 0, add | signs);
  g[other] = flags(from, w2, withZ ? 1 : pitch, withZ ? 1 : 0, (phrases ? 0 : 1) | signs);
  g[R.base1] = base1;
  g[R.base2] = base2;
  g[R.pixel1] = (y1 << 16) | start(x1);
  g[R.pixel2] = (y2 << 16) | start(x2);
  g[R.count] = (rows << 16) | n;
  // Registers of data that hold the same in every place of the pixels' size, but by phrases of 16 bits what they like.
  const same = (at: number): void => {
    const v = word(next);
    const r = size >= 5 ? v : size === 4 ? (v & 0xffff) * 0x10001 : (v & 0xff) * 0x1010101;
    g[at] = g[at + 1] = r >>> 0;
  };
  for (const at of [R.srcd, R.dstd, R.dstz, R.srcz1, R.srcz2, R.patd]) same(at);
  const operation = (): number => (next(16) & (size < 3 ? 14 : 15)) << 21;
  let cmd = SRCEN | (next(4) || size < 3 ? DSTEN : 0) | operation();
  let shape = true; // whether the pointers of both are compared
  if (rows > 1 || next(2)) {
    cmd |= UPDA1 | UPDA2 | (next(2) ? UPDA1F : 0);
    const s1 = (back ? 1 : -1) * n + next(3) - 1;
    const s2 = (back ? 1 : -1) * n + next(3) - 1;
    g[R.step1] = ((next(3) & 0xffff) << 16 | (s1 & 0xffff)) >>> 0;
    g[R.step2] = ((next(3) & 0xffff) << 16 | (s2 & 0xffff)) >>> 0;
    g[R.part1] = phrases ? 0 : word(next);
    if (yadd) g[R.step1] = g[R.step2] = 0;
    if (phrases) { // each line begins where the one before did in its phrase
      for (const [at, x] of [[R.step1, x1], [R.step2, x2]]) {
        const over = Math.ceil((x + n) / per) * per;
        g[at] = ((g[at] & 0xffff0000) | ((x - over + next(2) * per) & 0xffff)) >>> 0;
      }
    }
  }
  if (phrases) {
    if (x2 % per > x1 % per) cmd |= SRCENX;
    const passes = Math.ceil((x1 % per + n) / per);
    const reads = passes + (cmd & SRCENX ? 1 : 0);
    if (size !== 4 || reads !== Math.ceil((x2 % per + n) / per)) {
      shape = false;
      g[R.count] = (1 << 16) | n;
    }
  }
  switch (kind) {
    case 2: case 6: // the pattern, or the source's register
      cmd = (cmd & ~(SRCEN | SRCENX)) | (next(2) ? PATDSEL : 0);
      if (phrases && size === 4) g[R.patd] = word(next);
      if (phrases) { shape = false; g[R.count] = (1 << 16) | n; }
      break;
    case 3: // a line, or a turned picture
      g[to] = (g[to] & ~(7 << 18)) | (3 << 16);
      g[other] &= ~(1 << 20);
      g[R.inc1] = (next(3) << 16) | next(2);
      g[R.incPart1] = word(next);
      g[R.fraction1] = word(next);
      g[R.pixel1] = (next(4) << 16) | next(8);
      g[to] &= ~3;
      g[other] &= ~3;
      g[R.step1] = (((next(2) - 1) & 0xffff) << 16 | next(3)) >>> 0;
      g[R.count] = ((1 + next(4)) << 16) | n;
      break;
    case 4:
      g[other] |= 1 << 15;
      g[R.mask2] = (((1 << next(4)) - 1) << 16) | ((1 << next(5)) - 1);
      break;
    case 7:
      cmd |= DSTA2;
      [g[R.base1], g[R.base2]] = [base2, base1];
      if (phrases) shape = false;
      break;
    case 8: {
      cmd |= CLIP;
      g[to] &= ~3;
      const [cw, ch] = [next(16), 2 + next(8)];
      g[R.clip] = (ch << 16) | cw;
      if (next(3) === 0) g[R.pixel1] = ((y1 << 16) | (0x10000 - 1 - next(6))) >>> 0;
      break;
    }
    case 9: {
      cmd |= DCOMPEN | (next(3) === 0 ? CMPDST | DSTEN : 0) | (!phrases && next(3) === 0 ? BKGWREN : 0);
      if (phrases) cmd |= DSTEN;
      break;
    }
    case 10:
      cmd |= DSTEN | SRCENZ | DSTENZ | DSTWRZ | ((1 + next(6)) << 18);
      break;
    case 11:
      cmd = GOURD | PATDSEL | (cmd & (UPDA1 | UPDA2 | UPDA1F));
      g[R.patd] = g[R.patd + 1] = word(next);
      for (let i = 0; i < 4; i++) g[R.intensity + i] = word(next) & 0xffffff;
      g[R.iinc] = (next(2) ? word(next) : next(2) ? next(0x100000) : 0x1000000 - next(0x100000)) & 0xffffff;
      break;
    case 12:
      cmd = (cmd & ~DSTEN) | SRCSHADE | GOURZ;
      g[R.iinc] = word(next);
      break;
    case 13:
      cmd = (cmd & ~(SRCEN | SRCENX | (15 << 21))) | ADDDSEL | DSTEN;
      g[R.srcd] = g[R.srcd + 1] = next(0x80) * 0x10001;
      if (phrases) { shape = false; g[R.count] = (1 << 16) | n; }
      break;
    default:
  }
  g[R.cmd] = cmd >>> 0;
  return { registers: g.map((v) => v >>> 0), told: shape };
}

// ----- lists of objects ------------------------------------------------------------------------------------------------

export type List = { list: number; line: number; set: number; clut: number[]; ram: [address: number, word: number][] };

export function lists(u: Unit): List[] {
  const next = sequence(u.seed);
  return Array.from({ length: CASES }, () => list(u.kind, next));
}
function list(kind: number, next: Next): List {
  const ram: [number, number][] = [];
  const line = 40 + next(200) * 2 + (kind === 7 ? next(2) : 0);
  let at = 0x1000 + next(8) * 32;
  const start = at;
  const phrase = (a: number, high: number, low: number): void => { ram.push([a, high >>> 0], [a + 4, low >>> 0]); };
  const link = (to: number): [number, number] => [(to >> 3) >> 8, ((to >> 3) & 0xff) << 24];
  const head = (type: number, y: number, height: number, to: number, data: number): [number, number] => {
    const [h, l] = link(to);
    return [((data >>> 3) << 11) | h, l | (height << 14) | (y << 3) | type];
  };
  const bitmap = (depth: number, scaled: boolean): void => {
    const to = at + 32 + next(2) * 32;
    const y = next(6) === 0 ? line + 2 - next(3) : Math.max(0, line - next(40));
    const words = 1 + next(depth === 0 ? 3 : 1 + (4 << Math.min(depth, 3)));
    const data = (next(4) === 0 ? 0x800000 : 0x4000) + next(0x1000) * 8;
    phrase(at, ...head(scaled ? 1 : 0, y, next(5), to, data));
    const plain = depth === 5;
    const flags = plain ? 0 : next(2) | (scaled ? 0 : next(3) === 0 ? 2 : 0) | (next(2) << 2) | (next(2) << 3);
    const x = plain ? 0 : flags & 1 ? next(900) - 60 : next(860) - 140;
    const pitch = !scaled && depth < 2 ? next(4) : 1;
    const index = next(128) & (depth === 2 ? 0x78 : 0x7f);
    const first = plain || next(2) ? 0 : next(64) & (depth === 4 && !scaled ? 0x2f : 0x3f);
    phrase(at + 8, (first << 17) | (flags << 13) | (index << 6) | (words >> 4),
      ((words & 15) << 28) | (next(64) << 18) | (pitch << 15) | (depth << 12) | (x & 0xfff));
    if (scaled) phrase(at + 16, word(next), (word(next) & 0xff000000) | (next(256) << 16) | ((next(8) ? next(200) : 0) << 8) | (next(8) ? 1 + next(140) : next(2) * 255));
    at = to;
  };
  const branch = (): void => {
    const to = at + 32 + next(2) * 64;
    const y = [line, line + 2, line - 2, 0x7ff, line + next(20) - 10][next(5)];
    const [h, l] = link(to);
    phrase(at, h, l | (next(5) << 14) | (y << 3) | 3);
    // Both ways go on: the one that is not taken over a second branch to the same place.
    phrase(at + 8, h, l | (0x7ff << 3) | 3);
    if (next(2)) { // or draws something
      phrase(at + 8, h, l | (2 << 14) | (0x7ff << 3) | 3);
      at += 16;
      phrase(at, ...head(0, 0, 1 + next(4), to, 0x4000 + next(0x800) * 8));
      phrase(at + 8, 0, (2 << 28) | (1 << 15) | (4 << 12) | next(600));
    }
    at = to;
  };
  if (kind < 6) for (let i = 1 + next(3); i > 0; i--) bitmap(kind, false);
  else if (kind === 6) for (let i = 1 + next(2); i > 0; i--) bitmap(next(5), true);
  else if (kind === 7) for (let i = 1 + next(4); i > 0; i--) { branch(); if (next(2)) bitmap(next(5), false); }
  else for (let i = 4 + next(8); i > 0; i--) { const k = next(6); if (k === 0) branch(); else bitmap(next(5), k < 3); }
  if (next(3) === 0) phrase(at, word(next), (word(next) & ~7) | 2); // the graphics processor's object
  else phrase(at, word(next), (word(next) & ~15) | (next(2) << 3) | 4);
  return { list: start, line, set: (next(65536) * 65536 + next(2)) >>> 0, clut: Array.from({ length: 128 }, () => word(next)), ram };
}

// The words of a unit's cases for the oracle.
export const unitWords = (u: Unit): number[] => (u.objects
  ? lists(u).flatMap((c) => [c.list, c.line, LINES, c.set, ...c.clut, c.ram.length, ...c.ram.flat()])
  : blits(u).flatMap((c) => [...c.registers, c.told ? 1 : 0]));
export const CASE_COUNT = CASES;
export const wordsGiven = (u: Unit): number => CASES * (u.objects ? LINES * 363 : 3) + 32768;

// ----- running them ----------------------------------------------------------------------------------------------------

const swapped = (w: number): number => ((w >>> 24) | ((w >>> 8) & 0xff00) | ((w << 8) & 0xff0000) | (w << 24)) >>> 0;

export class Runner {
  readonly blitter: Executor;
  readonly objects: Executor;
  constructor(sources: { file: string; text: string }[], tier: (d: ReturnType<typeof elaborate>) => Executor) {
    this.blitter = tier(elaborate(sources, 'jaguar_blitter_bench'));
    this.objects = tier(elaborate(sources, 'jaguar_objects_bench'));
  }

  run(u: Unit): Uint32Array {
    const m = u.objects ? this.objects : this.blitter;
    const inst = u.objects ? 'objects' : 'blitter';
    const [ram, rom] = outside(u);
    const fill = (name: string, words: Uint32Array): void => { const s = m.memSlot(`${inst}.${name}`); const all = new Uint32Array(m.design.mems[s].size); all.set(words); m.writeMemory(s, all); };
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    fill('ram', ram);
    fill('rom', rom.map(swapped));
    const out = u.objects ? lists(u).flatMap((c) => this.list(c)) : blits(u).flatMap((c) => this.blit(c));
    const all = new Uint32Array(524288);
    m.copyMemory(m.memSlot(`${inst}.ram`), all);
    return Uint32Array.from([...out, ...all.subarray(0, 32768)]);
  }

  poke(at: number, v: number): void {
    const m = this.blitter;
    m.setInput('poke', 1n);
    m.setInput('poke_at', BigInt(at));
    m.setInput('poke_data', BigInt(v));
    m.step();
    m.setInput('poke', 0n);
  }
  // Writes a blit's registers, runs it to its end and gives the pointers.
  blit(c: Blit): number[] {
    const m = this.blitter;
    for (let i = 0; i < REGISTERS; i++) if (i !== R.cmd && !(i === R.stop) && (i < R.intensity || (i < R.z && c.registers[R.cmd] & GOURD))) this.poke(i, c.registers[i]);
    this.finish(c.registers[R.cmd]);
    m.settle();
    return ['pixel1', 'fraction1', 'pixel2'].map((name) => (c.told ? Number(m.signal(`blitter.${name}`)) : 0));
  }
  private finish(cmd: number): void {
    const m = this.blitter;
    this.poke(R.cmd, cmd);
    const running = m.regSlot('blitter.running');
    for (let t = 0; m.regValue(running) === 1n; t++) {
      if (t > 100000) throw new Error('a blit does not end');
      m.step();
    }
  }

  // The manual's strip: whether each of its 18 pixels, and the 2 beside them, holds what it should, and so its Z.
  example(): boolean {
    const m = this.blitter;
    const g = Array<number>(REGISTERS).fill(0);
    const [colours, fractions] = [[0x00dc, 0x00c7, 0x00b1, 0x009c], [0xfedc, 0xeac7, 0xd6b1, 0xc29c]];
    const depths = [0xffffffff, 0xe7e7e000, 0xcfcfc001, 0xb7b7a002];
    const [more, deeper] = [0xa9b66c, 0x9f9f8004];
    const pairs = (at: number, v: number[]): void => { g[at] = v[0] * 65536 + v[1]; g[at + 1] = v[2] * 65536 + v[3]; };
    g[R.base1] = 0x1000;
    g[R.flags1] = 1 | (4 << 3) | (1 << 6) | (0x11 << 9);
    g[R.clip] = (5 << 16) | 20;
    g[R.pixel1] = 1;
    g[R.count] = (1 << 16) | 18;
    pairs(R.patd, colours);
    pairs(R.srcd, fractions);
    pairs(R.srcz1, depths.map((z) => z >>> 16));
    pairs(R.srcz2, depths.map((z) => z & 0xffff));
    g[R.iinc] = more;
    g[R.zinc] = deeper;
    g[R.cmd] = DSTEN | DSTENZ | DSTWRZ | CLIP | GOURD | GOURZ | PATDSEL | (3 << 18);
    const next = sequence(18);
    const ram = Array.from({ length: 20 }, () => word(next));
    const slot = m.memSlot('blitter.ram');
    ram.forEach((w, i) => m.setMemValue(slot, 0x400 + i, BigInt(w)));
    for (let i = 0; i <= R.zinc; i++) if (i !== R.cmd) this.poke(i, g[i]);
    this.finish(g[R.cmd]);
    const half = (i: number, w: (at: number) => number): number => (w(i >> 1) >>> (i & 1 ? 0 : 16)) & 0xffff;
    const now = (at: number): number => Number(m.memValue(slot, 0x400 + at));
    return Array.from({ length: 20 }, (_, x) => {
      const [lane, passes] = [x & 3, x >> 2];
      const light = Math.max(0, (colours[lane] & 0xff) * 65536 + fractions[lane] - passes * (0x1000000 - more));
      const z = Math.floor(Math.max(0, depths[lane] - passes * (0x100000000 - deeper)) / 65536);
      const at = passes * 8 + lane;
      const [old, oldZ] = [half(at, (i) => ram[i]), half(at + 4, (i) => ram[i])];
      const drawn = x >= 1 && x < 19 && z > oldZ;
      return half(at, now) === (drawn ? Math.floor(light / 65536) : old) && half(at + 4, now) === (drawn ? z : oldZ);
    }).every((ok) => ok);
  }

  private list(c: List): number[] {
    const m = this.objects;
    const [ram, clut, lines] = ['ram', 'clut', 'lines'].map((name) => m.memSlot(`objects.${name}`));
    for (const [a, w] of c.ram) m.setMemValue(ram, a >> 2, BigInt(w));
    c.clut.forEach((w, i) => { m.setMemValue(clut, 2 * i, BigInt(w >>> 16)); m.setMemValue(clut, 2 * i + 1, BigInt(w & 0xffff)); });
    const set = (name: string, v: number): void => m.setInput(name, BigInt(v));
    set('list', c.list);
    set('clear', 1);
    set('back', c.set >>> 16);
    set('flag', c.set & 1);
    const out: number[] = [];
    const [state, gpu, cpu] = ['state', 'gpu_asked', 'cpu_asked'].map((name) => m.regSlot(`objects.${name}`));
    for (let i = 0; i < LINES; i++) {
      set('line', c.line + 2 * i);
      set('half', c.line & 1);
      set('start', 1);
      m.step();
      set('start', 0);
      let asked = 0;
      for (let t = 0; m.regValue(state) !== 0n && m.regValue(state) !== 5n; t++) {
        if (t > 100000) throw new Error('a list does not end');
        m.step();
      }
      asked = Number(m.regValue(cpu)) | (Number(m.regValue(gpu)) << 1);
      const side = m.reg('objects.drawn') === 1n ? 360 : 0;
      for (let x = 0; x < 360; x++) out.push(Number(m.memValue(lines, side + x)));
      const ob = asked & 2 ? m.reg('objects.ob') : 0n;
      out.push(asked, Number(ob & 0xffffffffn), Number(ob >> 32n));
    }
    return out;
  }
}

export const digest = (w: Uint32Array): string => sha256(new Uint8Array(w.buffer, w.byteOffset, w.byteLength)).slice(0, 16);

// What MAME gives for each of UNITS: the first 8 bytes of its SHA-256 in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  'e58f72d8ba331dc2', '1d75a928fcbe5450', '99ed2ca9a2a2ad5a', '3ace459e9dc03c36', '72289ecbc1bd32ae', '0cffe5090d13b38c', '3a4742c61ab55c14',
  '105866175d0c0184', '97e26980ff271128', '5a8f79febdafdffd', '27206d0e3e352a43', 'b8f789ae52157008', 'a821bf0b4754e56a', '6525cf8fffd2b123',
  '30ebb449ca03164b', 'da561bf10b8dbec5', '7f5da162a3440ca5', '3a20cbf43eb2882a', 'b3abfdeadb34ac8c', '1d40ba340fd20d08', 'bbfde19e37fe0f58',
  '71a2fc39ff49fc9f', '78bd8dffff9aa66f',
];

export const jaguarTomMame: Check = {
  id: 'jaguar-tom-mame',
  machine: 'jaguar-tom',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(sources, wasm);
    const items = UNITS.map((u, k): ItemResult => {
      const ok = digest(runner.run(u)) === MAME_SAW[k];
      return { id: u.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it leaves differs from what MAME\'s does'] };
    });
    const ok = runner.example();
    items.push({ id: "the manual's shaded strip", passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['a colour or a Z is not what follows from the numbers'] });
    return { check: 'jaguar-tom-mame', unit: 'kind of blit or of list', items };
  },
};
