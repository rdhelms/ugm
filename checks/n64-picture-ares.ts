// The picture that the Nintendo 64's video interface makes (machines/n64/video.ugm, root n64_video_bench) against that of ares
// (https://github.com/ares-emulator/ares, ISC) at revision ARES_REVISION, which is paraLLEl-RDP's (MIT). The corpus is UGM's
// own: this file sets the interface's registers from a pseudo-random sequence, for each kind of picture in UNITS CASES
// times, over a main memory full of noise or of gradients with edges that are not wholly covered. Where the two halves of a
// picture take turns, both are compared.
//
// What is compared is every dot of the picture: 640 a line, 240 lines (PAL: 288) or twice that. Each unit has the
// SHA-256 of what ares gives, driven by test/n64-picture-ares-oracle.cpp; test/n64-picture-ares.test.ts compiles ares at that
// revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check runs on
// the WebAssembly tier.
//
// Not compared: the noise that the interface can add (VI_CONTROL bit 2), registers or a memory that change while the
// picture is drawn, and an interface that is switched off (bits 1..0 less than 2), whose first picture ares makes all the
// same.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { ARES_REVISION, sequence, type Next } from './vr4300-ares.ts';

export { ARES_REVISION };
export const FILES = ['machines/n64/bench.ugm', 'machines/n64/video.ugm'];
export const WORDS = 524288;

// ----- the memory -----

const mixed = (i: number): number => { let x = Math.imul(i ^ 0x5bd1e995, 0x9e3779b1); x = Math.imul(x ^ (x >>> 15), 0x85ebca6b); return (x ^ (x >>> 13)) >>> 0; };
// What the memory holds: noise; a gradient in pixels of 16 bits; and one in pixels of 32 bits. In a gradient one pixel in
// eight or so is not wholly covered, and dots of noise lie on it.
export function memory(kind: number): { words: Uint32Array; ninth: Uint32Array } {
  const words = new Uint32Array(WORDS);
  const ninth = new Uint32Array(WORDS);
  for (let i = 0; i < WORDS; i++) {
    const r = mixed(i);
    if (kind === 0) { words[i] = r; ninth[i] = mixed(i + WORDS) & 15; }
    else if (kind === 1) {
      const pixel = (n: number): number => (((n * 3) >> 5) & 31) << 11 | (((n >> 9) + (n >> 4)) & 31) << 6 | ((n >> 11) & 31) << 1 | 1;
      words[i] = (pixel(2 * i) << 16 | pixel(2 * i + 1)) >>> 0;
      ninth[i] = 15;
      if (r % 7 === 0) { words[i] = (words[i] & 0xfffefffe) >>> 0; ninth[i] = (r >>> 8) & 15; }
      if (r % 23 === 0) words[i] = (r | 0x10001) >>> 0;
    } else {
      words[i] = ((((i * 3) >> 2) & 255) << 24 | (((i >> 8) + i) & 255) << 16 | ((i >> 10) & 255) << 8 | 0xe0 | (r & 31)) >>> 0;
      ninth[i] = 15;
      if (r % 7 === 0) words[i] = (words[i] & ~0xe0) >>> 0;
      if (r % 23 === 0) words[i] = (r | 0xe0) >>> 0;
    }
  }
  return { words, ninth };
}

// ----- the cases -----

export type Case = { pal: boolean; memory: number; halves: 1 | 2; registers: number[] };
export const CASES = 6;
const NOISE = 4;

type Kind = (n: Next, k: number) => Partial<{
  pal: boolean; control: number; memory: number; origin: number; width: number; x: number; x0: number; y: number; y0: number; h: [number, number]; v: [number, number]; turns: boolean;
}>;
// A picture of 320 x 240 pixels as most games show it.
const plain = (deep: boolean, how: number): Kind => (n, k) => ({ control: (deep ? 3 : 2) | how, memory: k % 2 ? (deep ? 2 : 1) : 0, origin: 0x1000 * (1 + n(16)), y0: 0 });
export const UNITS: [string, Kind][] = [
  ['16 bits, edges smooth', plain(false, 0)],
  ['16 bits, edges smooth, only where it needs them read', plain(false, 0x100)],
  ['16 bits, only mixed', plain(false, 0x200)],
  ['16 bits as they are', plain(false, 0x300)],
  ['32 bits, edges smooth', plain(true, 0)],
  ['32 bits, only mixed', plain(true, 0x200)],
  ['lone dots removed', (n, k) => ({ ...plain(k % 2 === 1, 0x10 | (n(3) << 8))(n, k) })],
  ["the drawing chip's noise taken back", (n, k) => ({ ...plain(k % 2 === 1, 0x10000 | (n(2) << 4))(n, k) })],
  ['brightness by the square root', (n, k) => ({ ...plain(k % 2 === 1, 8 | (n(4) << 8) | (n(2) << 4))(n, k) })],
  ['PAL', (n, k) => ({ ...plain(k % 2 === 1, n(4) << 8)(n, k), pal: true })],
  ['stretched by any measure', (n, k) => ({ ...plain(k % 2 === 1, (n(4) << 8) | (n(2) << 4) | (n(2) << 16))(n, k), pal: n(2) === 1, x: 64 + n(1500), x0: n(4096), y: 64 + n(1200), y0: n(4096), width: 64 + n(600) })],
  ['a part of the screen', (n, k) => ({ ...plain(k % 2 === 1, n(4) << 8)(n, k), pal: n(2) === 1, h: [n(700), 100 + n(900)], v: [n(400), 60 + n(900)], x: 256 + n(800), y: 512 + n(700), x0: n(1024), y0: n(1024) })],
  ['two halves that take turns', (n, k) => ({ ...plain(k % 2 === 1, 0x40 | (n(4) << 8) | (n(2) << 4))(n, k), pal: n(2) === 1, turns: true, width: 640, x: 0x400, y: n(2) ? 0x800 : 0x400, y0: n(2) * 0x200 })],
  ['a part of the screen that ends before it begins', (n, k) => ({ control: 2 | (k & 1), h: k < 4 ? [300 + n(300), 200] : undefined, v: k > 1 ? [300 + n(100), 200] : undefined })],
];

export function cases(unit: number): Case[] {
  const n = sequence(unit + 1);
  return Array.from({ length: CASES }, (_, k): Case => {
    const c = { pal: false, control: 2, memory: 0, origin: 0x10000, width: 320, x: 0x200, x0: 0, y: 0x400, y0: 0, turns: false, ...UNITS[unit][1](n, k) };
    const [h0, h1] = c.h ?? (c.pal ? [128, 768] : [108, 748]);
    const [v0, v1] = c.v ?? (c.pal ? [45, 621] : [37, 511]);
    const half = (c.pal ? 625 : 525) - (c.turns ? 1 : 0);
    if (c.control & NOISE) throw new Error('noise cannot be compared');
    const line = c.pal ? 3177 : 3093;
    return { pal: c.pal, memory: c.memory, halves: c.turns ? 2 : 1,
      registers: [c.control, c.origin, c.width, 2, 0, 0x3e52239, half, line, ((line + 1) * 0x10001) >>> 0, (h0 << 16) | h1, (v0 << 16) | v1, 0, (c.x0 << 16) | c.x, (c.y0 << 16) | c.y] };
  });
}

// ----- the check -----

export const linesOf = (c: Case): number => (c.pal ? 288 : 240) * c.halves;

// Draws cases one after the other and gives each one's dots.
export function makeRunner(sources: { file: string; text: string }[]): { run: (c: Case) => Uint32Array } {
  const machines = new Map<boolean, Executor>();
  const held = new Map<boolean, number>();
  const memories = new Map<number, ReturnType<typeof memory>>();
  return {
    run(c) {
      let m = machines.get(c.pal);
      if (!m) machines.set(c.pal, m = wasm(elaborate(sources, `n64_video_bench(PAL = ${c.pal ? 1 : 0})`)));
      if (held.get(c.pal) !== c.memory) {
        const have = memories.get(c.memory) ?? memory(c.memory);
        memories.set(c.memory, have);
        m.writeMemory(m.memSlot('video.rdram'), have.words);
        m.writeMemory(m.memSlot('video.spare'), have.ninth);
        held.set(c.pal, c.memory);
      }
      m.setInput('go', 1n);
      for (const [which, value] of [[0, 0], ...c.registers.map((v, k) => [k, v]).slice(1), [0, c.registers[0]]]) {
        m.setInput('which', BigInt(which));
        m.setInput('value', BigInt(value));
        m.run(1, [], () => false);
      }
      m.setInput('go', 0n);
      m.setRegValue(m.regSlot('video.odd'), 0n);
      // From one picture's end to the next, and once more for the other half.
      m.run(Math.ceil((1953125 / (c.pal ? 50 : 59.8)) * c.halves) + 100, [], () => false);
      const dots = new Uint32Array(640 * linesOf(c));
      m.copyMemory(m.memSlot('video.picture'), dots);
      return dots;
    },
  };
}
export function digest(pictures: Uint32Array[]): string {
  const all = new Uint32Array(pictures.reduce((n, p) => n + p.length, 0));
  pictures.reduce((at, p) => { all.set(p, at); return at + p.length; }, 0);
  return sha256(new Uint8Array(all.buffer)).slice(0, 16);
}

// What ares gives for each of UNITS: the first 8 bytes of its SHA-256 in hexadecimal digits.
export const ARES_SAW: readonly string[] = [
  '4090927c12f6df74', '5b014ad1c9130cf8', '38cf8a21ab603833', 'e92ce9322a9b4a96', '7eeff8ada653cb72', '0579a3767be8d9b8', '0dbb58a84fe5a866',
  '9354fd01bd8c8b00', '1591c75213e6f3a3', '494dd2b9e325b4bb', '8306a530e52f4ec4', '8c0d905bc5894131', 'c196e84b6d827710', '0c660f2bd3eff315',
];

export const n64PictureAres: Check = {
  id: 'n64-picture-ares',
  machine: 'n64',
  async run(env: CheckEnv): Promise<CheckResult> {
    const runner = makeRunner(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))));
    const items = UNITS.map(([id], k): ItemResult => {
      const ok = digest(cases(k).map((c) => runner.run(c))) === ARES_SAW[k];
      return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ["its pictures differ from ares's"] };
    });
    return { check: 'n64-picture-ares', unit: 'kind of picture', items };
  },
};
