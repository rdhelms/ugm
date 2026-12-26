// The Nintendo 64's drawing chip (machines/rcp, root rdp_bench) against that of ares
// (https://github.com/ares-emulator/ares, ISC) at revision ARES_REVISION, which is paraLLEl-RDP (MIT). The corpus is
// UGM's own: this file makes lists of commands from a pseudo-random sequence.
//  - For each way to load a texture, to fill, to copy and to draw, and for each kind of texture and picture, CASES lists.
//    Each draws into a picture of 64 x 48 pixels with a depth for each, both full of noise before, triangles and
//    rectangles whose edges, colours, places in textures and depths are taken from the sequence, with a state of the
//    chip that is taken from it too but for what the unit is about.
//  - ANY lists more in which nothing is held to a kind.
// What is compared after each list is the main memory, the ninth bits of its bytes, and the texture memory.
// Each unit has the SHA-256 of what ares gives, driven by test/rdp-ares-oracle.cpp; test/rdp-ares.test.ts compiles ares
// at that revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check
// runs on the WebAssembly tier.
//
// Not compared: when a pixel is drawn. And what ares does not have, says that it leaves open, or does by a shortcut of
// its own:
//  - the noise that colours and alphas are mixed or compared with, and colours made transparent by a key;
//  - loads into pixels that are of another size than those in memory, but for the kinds of WAYS, and loads that fill a
//    part of the texture memory twice where ares does not keep the order;
//  - copying into pixels of 32 bits or of grey;
//  - in one cycle, the place between two sizes of a texture where the sizes are not asked for, and what the combiner made of
//    the pixel before, for which ares has 0;
//  - in a picture of 8 bits, drawing over a pixel by its three colours, of which the picture holds one;
//  - pixels beyond the picture's width.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';
import { ARES_REVISION, Digest, digest, sequence, type Next } from './vr4300-ares.ts';

export { ARES_REVISION, digest };
export const FILES = ['machines/rcp/bench.ugm', 'machines/rcp/rdp.ugm', 'machines/rcp/rsp.ugm'];
const CASES = 12; // of each kind
const DRAWN = 12; // triangles or rectangles in each
const ANY = 100;
export const RESULT = 3;
export const RAM_WORDS = 32768;

const WIDTH = 64, HEIGHT = 48;
const COLOURS = 0x2000, DEPTHS = 0x8000, TEXTURES = 0x10000, LIST = 0x18000;

export type Case = { fill: number; words: bigint[] };

// What a unit holds the state to; the rest is random.
type Kind = {
  draws?: ('triangle' | 'rectangle' | 'texture rectangle')[];
  cycle?: number;
  size?: number; // of the picture's pixels
  grey?: number;
  format?: number; // of the texture
  texel?: number; // the size of its pixels
  palette?: number;
  load?: [mode: number, memory: number, tile: number, format: number];
  modes?: Record<string, number>;
  alias?: boolean; // the depths are in the picture itself
  plain?: boolean; // triangles whose edges meet in three points
};

// The bits of command 2Fh, by their place in its 64: [lowest, how many].
const MODES: Record<string, [number, number]> = {
  cycle: [52, 2], perspective: [51, 1], detail: [50, 1], sharpen: [49, 1], levels: [48, 1], palette: [47, 1], paletteGrey: [46, 1], wide: [45, 1], middle: [44, 1], filter0: [43, 1], filter1: [42, 1],
  turnFirst: [41, 1], ditherColour: [38, 2], ditherAlpha: [36, 2], blend: [16, 16], always: [14, 1], alphaIsCover: [13, 1], coverByAlpha: [12, 1], depthMode: [10, 2], coverMode: [8, 2],
  colourIfFull: [7, 1], reads: [6, 1], writesDepth: [5, 1], testsDepth: [4, 1], smooth: [3, 1], ownDepth: [2, 1], testsAlpha: [0, 1],
};

const op = (n: number): bigint => BigInt(n) << 56n;
const at = (v: number, low: number): bigint => BigInt(v >>> 0) << BigInt(low);

class Maker {
  readonly next: Next;
  readonly words: bigint[] = [];
  private readonly kind: Kind;
  private oneCycle = false;
  constructor(seed: number, kind: Kind) { this.next = sequence(seed); this.kind = kind; }

  private bits(n = 32): number { return n <= 16 ? this.next(2 ** n) : this.next(2 ** (n - 16)) * 65536 + this.next(65536); }
  private often(n: number): number { return this.next(n) ? 0 : 1; }

  picture(): void {
    const { next, kind, words } = this;
    const size = kind.size ?? 2, grey = kind.grey ?? 0;
    words.push(op(0x3f) | at(grey ? 3 : 0, 53) | at(size, 51) | at(WIDTH - 1, 32) | at(COLOURS, 0));
    words.push(op(0x3e) | at(kind.alias ? COLOURS : DEPTHS, 0));
    this.clip();
    words.push(op(0x2e) | at(this.bits(), 0), op(0x37) | at(this.bits(), 0), op(0x38) | at(this.bits(), 0), op(0x39) | at(this.bits(), 0));
    words.push(op(0x3a) | at(next(32), 40) | at(next(256), 32) | at(this.bits(), 0), op(0x3b) | at(this.bits(), 0));
    words.push(op(0x2a) | at(this.bits(), 0), op(0x2b) | at(this.bits(16), 0));
    words.push(op(0x2c) | at(this.bits(22), 32) | at(this.bits(), 0));
  }
  private clip(): void {
    const { next } = this;
    const whole = next(3) === 0;
    // Filling and copying take the pixel that the right edge is in, too.
    const right = (WIDTH - 1) * 4;
    const [l, t] = whole ? [0, 0] : [next(80), next(60)];
    const [r, b] = whole ? [right, HEIGHT * 4] : [right - next(80), HEIGHT * 4 - next(60)];
    this.words.push(op(0x2d) | at(l, 44) | at(t, 32) | at(next(8) ? 0 : 2 + next(2), 24) | at(r, 12) | at(b, 0));
  }

  // The texture memory: noise from the main memory by loads of the kind that is asked for, or of 16 bits.
  load(): void {
    const { next, kind, words } = this;
    const [mode, memory, size, format] = kind.load ?? [1, 2, 2, 0];
    const tile = next(8);
    // The parts of a line, 64 bits each, and what one load may fill of them: a load that fills a part twice is not
    // compared where ares makes the parts out of order.
    const halved = size === 3 || format === 1;
    const room = halved ? 256 : 512;
    const parts = (pixels: number): number => ((pixels << memory) + 15) >> 4;
    let line = mode === 1 ? (next(2) || halved || !kind.load ? 0 : next(6)) : next(4) ? 1 + next(24) : next(40);
    words.push(op(0x3d) | at(memory, 51) | at(next(4) ? 15 + next(64) : next(300), 32) | at(TEXTURES + next(2048) * (mode === 2 ? 2 : kind.load ? 1 : 8), 0));
    let from: bigint;
    if (!kind.load) from = op(0x33) | at(tile, 24) | at(2047, 12) | at(next(2) ? 0 : next(0x800), 0);
    else if (mode === 1) {
      const s = next(16);
      let count = 1 + next(next(2) ? 2048 : 200), change = halved ? [0, 1024, 512, 256, 128, 64][next(6)] : next(2048);
      while (parts(count) * (1 + (change * line) / 2048) > room) count = (count + 1) >> 1;
      if (count === 1) change = 0;
      from = op(0x33) | at(s, 44) | at(next(4), 32) | at(tile, 24) | at(s + count - 1, 12) | at(change, 0);
    } else if (mode === 2) {
      const s = next(16) * 4 + next(4), t = next(8) * 4;
      from = op(0x30) | at(s, 44) | at(t, 32) | at(tile, 24) | at(s + next(size === 2 ? 128 : 256) * 4, 12) | at(t + next(4), 0);
    } else {
      const s = next(64), t = next(32), right = s + next(next(2) ? 40 : 160);
      let bottom = t + next(100);
      if (size === 3) {
        const wide = parts((right >> 2) - (s >> 2) + 1);
        line = Math.max(line, wide);
        while (((bottom >> 2) - (t >> 2)) * line + wide > room) bottom -= 4;
      }
      from = op(0x34) | at(s, 44) | at(t, 32) | at(tile, 24) | at(right, 12) | at(bottom, 0);
    }
    words.push(op(0x35) | at(format, 53) | at(size, 51) | at(line, 41) | at(kind.load ? next(512) : 0, 32) | at(tile, 24) | at(this.bits(20), 0), from, op(0x27));
  }
  tiles(): void {
    const { next, kind, words } = this;
    const format = kind.format ?? [0, 2, 3, 4][next(4)];
    const size = kind.texel ?? next(4);
    for (let n = 0; n < 8; n++) {
      const [f, z] = next(4) || format === 1 ? [format, size] : [[0, 2, 3, 4][next(4)], next(4)];
      const few = (): number => (next(3) ? next(7) : next(16));
      words.push(op(0x35) | at(f, 53) | at(z, 51) | at(1 + next(16), 41) | at(next(512), 32) | at(n, 24) | at(next(16), 20)
        | at(next(4), 18) | at(few(), 14) | at(next(3) ? 0 : next(16), 10) | at(next(4), 8) | at(few(), 4) | at(next(3) ? 0 : next(16), 0));
      const s = next(100), t = next(100);
      words.push(op(0x32) | at(s, 44) | at(t, 32) | at(n, 24) | at(next(8) ? s + next(256) : next(4096), 12) | at(next(8) ? t + next(256) : next(4096), 0));
    }
  }
  state(): void {
    const { next, kind, words } = this;
    const m: Record<string, number> = {};
    for (const [name, [, n]] of Object.entries(MODES)) m[name] = next(2 ** n);
    m.cycle = next(2);
    if (kind.cycle !== undefined) m.cycle = kind.cycle;
    this.oneCycle = m.cycle === 0;
    m.levels = this.often(3);
    m.turnFirst = this.often(4);
    m.middle = this.often(2);
    m.palette = this.often(4);
    if (kind.palette !== undefined) m.palette = kind.palette;
    if (kind.format === 1) m.palette = 0;
    m.testsAlpha = this.often(5);
    m.ownDepth = this.often(4);
    m.colourIfFull = this.often(4);
    if (m.ditherColour === 2) m.ditherColour = 3;
    if (m.ditherAlpha === 2) m.ditherAlpha = 3;
    Object.assign(m, kind.modes);
    if (this.oneCycle) m.turnFirst = 0;
    words.push(op(0x27), Object.entries(MODES).reduce((w, [name, [low]]) => w | at(m[name], low), op(0x2f)));
    // The combiner: any of the sources but the noise, and, in one cycle, the place between sizes only where it is made, and
    // not what the combiner made before.
    const pick = (n: number, ...not: number[]): number => { for (;;) { const v = next(n); if (!not.includes(v)) return v; } };
    const level = this.oneCycle && !m.levels;
    const c = (...not: number[]): number => pick(next(3) ? 16 : 32, ...not, ...(level ? [13] : []));
    const ca = (): number => pick(8, ...(level ? [0] : []));
    const a = (...not: number[]): number => pick(next(4) ? 6 : 16, 7, ...not);
    const b = (...not: number[]): number => pick(next(4) ? 8 : 16, ...not);
    const before = this.oneCycle ? [0] : [];
    words.push(op(0x3c) | at(a(), 52) | at(c(), 47) | at(next(8), 44) | at(ca(), 41) | at(a(...before), 37) | at(c(...before, ...(this.oneCycle ? [7] : [])), 32)
      | at(b(), 28) | at(b(...before), 24) | at(pick(8, ...before), 21) | at(ca(), 18) | at(next(8), 15) | at(next(8), 12) | at(next(8), 9)
      | at(pick(8, ...before), 6) | at(pick(8, ...before), 3) | at(pick(8, ...before), 0));
  }

  draw(): void {
    const { next, kind, words } = this;
    const draws = kind.draws ?? ['triangle', 'triangle', 'rectangle', 'texture rectangle'];
    const what = draws[next(draws.length)];
    if (what === 'triangle') { this.triangle(); return; }
    const l = next(WIDTH * 4), t = next(HEIGHT * 4);
    const r = Math.min(4095, l + next(next(2) ? 40 : 256)), b = Math.min(4095, t + next(next(2) ? 40 : 200));
    const edges = at(r, 44) | at(b, 32) | at(next(8), 24) | at(l, 12) | at(t, 0);
    if (what === 'rectangle') { words.push(op(0x36) | (edges & ~at(7, 24))); return; }
    const step = (): number => (next(3) ? (next(2) ? 0x400 : 0x1000) : next(2) ? this.bits(16) : (next(4096) - 2048) & 0xffff);
    words.push(op(0x24 + next(2)) | edges, at(this.bits(16), 48) | at(this.bits(16), 32) | at(step(), 16) | at(step(), 0));
  }
  // ares keeps red, green and blue of what it draws until it changes the picture, but a pixel of 8 bits has one of them.
  finish(): void {
    if (this.kind.size === 1) this.words.push(op(0x3f) | at(1, 51) | at(COLOURS, 0), op(0x3f) | at(1, 51) | at(WIDTH - 1, 32) | at(COLOURS, 0));
  }
  private triangle(): void {
    const { next, kind, words } = this;
    const parts = 8 + next(8);
    const mul = 16384; // 1/4 of a pixel in 16.16
    const wild = !kind.plain && next(6) === 0;
    const points = Array.from({ length: 3 }, () => [next(WIDTH * 4 + 120) - 60, next(HEIGHT * 4 + 80) - 40]).sort((p, q) => p[1] - q[1]);
    const [[x0, y0], [x1, y1], [x2, y2]] = points;
    const slope = (dx: number, dy: number): number => (dy === 0 ? this.bits(20) - 524288 : Math.trunc((dx * 65536) / dy));
    const h = slope(x2 - x0, y2 - y0), m = slope(x1 - x0, y1 - y0), l = slope(x2 - x1, y2 - y1);
    const back = y0 & 3; // xh and xm are those of the line's beginning
    const start = (s: number): number => x0 * mul - Math.trunc((s * back) / 4);
    let flip = (x1 - x0) * (y2 - y0) > (x2 - x0) * (y1 - y0) ? 1 : 0;
    let edges = [x1 * mul, l, start(h), h, start(m), m];
    if (wild) {
      edges = edges.map((v) => (next(3) ? v : v + this.bits(24) - 8388608));
      flip ^= next(2);
    }
    words.push(op(parts) | at(flip, 55) | at(next(8), 51) | at(next(8), 48) | at(y2 & 0x3fff, 32) | at(y1 & 0x3fff, 16) | at(y0 & 0x3fff, 0));
    for (let i = 0; i < 6; i += 2) words.push(at(edges[i], 32) | at(edges[i + 1], 0));
    // Eight words for four numbers of 32 bits and their changes along x, the edge and y, halves apart.
    const four = (value: () => number, change: () => number): void => {
      const [v, dx, de, dy] = [value, change, change, change].map((f) => Array.from({ length: 4 }, f));
      const upper = (n: number[]): bigint => n.reduce((w, k) => (w << 16n) | BigInt((k >>> 16) & 0xffff), 0n);
      const lower = (n: number[]): bigint => n.reduce((w, k) => (w << 16n) | BigInt(k & 0xffff), 0n);
      words.push(upper(v), upper(dx), lower(v), lower(dx), upper(de), upper(dy), lower(de), lower(dy));
    };
    const small = (n: number) => (): number => (this.bits(n) - 2 ** (n - 1)) >> (next(3) ? 0 : next(12));
    if (parts & 4) four(() => (next(6) ? this.bits(24) : this.bits()), small(next(2) ? 20 : 24));
    if (parts & 2) four(() => (next(3) ? this.bits(31) : this.bits()), small([21, 24, 27, 31][next(4)]));
    if (parts & 1) {
      const change = small([20, 24, 28][next(3)]);
      words.push(at(next(8) ? this.bits(31) : this.bits(), 32) | at(change(), 0), at(change(), 32) | at(change(), 0));
    }
  }
}

function scene(seed: number, kind: Kind): Case {
  const m = new Maker(seed, kind);
  m.picture();
  if (kind.load) { for (let i = 0; i < 4; i++) m.load(); }
  else {
    m.load();
    m.tiles();
    for (let i = 0; i < DRAWN; i++) {
      if (i % 3 === 0) m.state();
      m.draw();
      m.finish();
    }
  }
  m.words.push(op(0x29));
  return { fill: seed & 7, words: m.words };
}

// ----- the units -------------------------------------------------------------------------------------------------------

const BITS = [4, 8, 16, 32];
const FORMATS = ['RGBA', 'YUV', 'palette', 'intensity and alpha', 'intensity'];
const KINDS: [string, Kind][] = [];
// The loads: the sizes of a pixel in the main memory and in the tile.
const WAYS: [number, number][] = [[1, 0], [1, 1], [2, 1], [1, 2], [2, 2], [3, 2], [3, 3]];
for (const [memory, tile] of WAYS) KINDS.push([`load a tile, ${BITS[memory]} bits into ${BITS[tile]}`, { load: [0, memory, tile, 0] }]);
KINDS.push(['load a tile in YUV', { load: [0, 2, 2, 1] }], ['load a block in YUV', { load: [1, 2, 2, 1] }]);
for (const [memory, tile] of WAYS) if (memory === tile) KINDS.push([`load a block of ${BITS[tile]} bits`, { load: [1, memory, tile, 0] }]);
for (const tile of [0, 1, 2]) KINDS.push([`load a palette into ${BITS[tile]} bits`, { load: [2, 2, tile, 0] }]);
for (const size of [0, 1, 2, 3]) KINDS.push([`fill pixels of ${BITS[size]} bits`, { cycle: 3, size, draws: ['rectangle', 'rectangle', 'triangle'] }]);
KINDS.push(['fill grey pixels of 16 bits', { cycle: 3, size: 2, grey: 1, draws: ['rectangle', 'triangle'] }]);
for (const size of [1, 2]) for (const palette of [0, 1]) for (const texel of [0, 1, 2, 3]) {
  if (palette && texel > 1) continue;
  KINDS.push([`copy a texture of ${BITS[texel]} bits${palette ? ' with a palette' : ''} into ${BITS[size]}`, { cycle: 2, size, texel, palette, draws: ['texture rectangle', 'texture rectangle', 'triangle'], modes: { perspective: 0 } }]);
}
KINDS.push(['copy with perspective', { cycle: 2, draws: ['triangle'], modes: { perspective: 1 } }]);
for (const cycle of [0, 1]) for (const size of [0, 1, 2, 3]) {
  KINDS.push([`edges and colours, ${cycle + 1} cycles, ${BITS[size]} bits`, { cycle, size, draws: ['triangle'], modes: { testsDepth: 0, writesDepth: 0, levels: 0 } }]);
}
KINDS.push(['edges and colours, grey pixels', { grey: 1, draws: ['triangle'], modes: { testsDepth: 0, writesDepth: 0 } }]);
for (const mode of [0, 1, 2, 3]) KINDS.push([`depth, mode ${mode}`, { plain: true, draws: ['triangle'], modes: { testsDepth: 1, writesDepth: 1, depthMode: mode } }]);
KINDS.push(['a depth of its own', { modes: { testsDepth: 1, writesDepth: 1, ownDepth: 1 } }], ['depths in the picture itself', { alias: true, modes: { testsDepth: 1, writesDepth: 1 } }]);
for (const mode of [0, 1, 2, 3]) KINDS.push([`cover, mode ${mode}`, { modes: { coverMode: mode, reads: 1 } }]);
for (const format of [0, 2, 3, 4]) for (const texel of [0, 1, 2, 3]) {
  KINDS.push([`texture, ${FORMATS[format]} of ${BITS[texel]} bits`, { format, texel, palette: 0, draws: ['triangle', 'texture rectangle'], modes: { levels: 0 } }]);
}
for (const texel of [0, 1, 2, 3]) KINDS.push([`texture of ${BITS[texel]} bits with a palette`, { texel, palette: 1, draws: ['triangle', 'texture rectangle'] }]);
KINDS.push(['texture in YUV', { format: 1, texel: 2, palette: 0, draws: ['triangle', 'texture rectangle'], modes: { levels: 0 } }]);
KINDS.push(['a colour turned by the one before', { cycle: 1, draws: ['triangle', 'texture rectangle'], modes: { turnFirst: 1 } }]);
KINDS.push(['a colour in YUV turned by the one before', { cycle: 1, format: 1, texel: 2, draws: ['triangle', 'texture rectangle'], modes: { turnFirst: 1 } }]);
for (const cycle of [0, 1]) for (const [name, modes] of Object.entries({ '': {}, ', sharpened': { sharpen: 1, detail: 0 }, ', with details': { sharpen: 0, detail: 1 } })) {
  KINDS.push([`sizes of a texture, ${cycle + 1} cycles${name}`, { cycle, draws: ['triangle'], modes: { levels: 1, sharpen: 0, detail: 0, ...modes } }]);
}

export const UNITS: readonly string[] = [...KINDS.map(([name]) => name), ...Array.from({ length: ANY }, (_, k) => `list ${k + 1}`)];
export function cases(k: number): Case[] {
  if (k < KINDS.length) return Array.from({ length: CASES }, (_, i) => scene(0x44500000 + k * 64 + i, KINDS[k][1]));
  const n = k - KINDS.length;
  return [scene(0x4c500000 + n, { size: [2, 2, 3, 1][n % 4], grey: n % 8 === 1 ? 1 : 0 })];
}

// ----- running them ----------------------------------------------------------------------------------------------------

const FILLS = Array.from({ length: 8 }, (_, fill) => Uint32Array.from({ length: RAM_WORDS }, (_, i) => {
  let x = Math.imul((i * 8 + fill) ^ 0x5bd1e995, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  return x ^ (x >>> 13);
}));

export class Runner {
  readonly m: Executor;
  constructor(m: Executor) { this.m = m; }

  // Runs a list, and gives the main memory, its ninth bits and the texture memory.
  after(c: Case): [Uint32Array, Uint32Array, Uint32Array] {
    const { m } = this;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    // The list is in the signal processor's memory, and is given to the chip in parts, so that it is not in the way.
    const [ram, spare, tmem, dmem] = ['rdram', 'spare', 'tmem', 'dmem'].map((n) => m.memSlot(`chip.${n}`));
    m.writeMemory(ram, FILLS[c.fill]);
    m.writeMemory(spare, new Uint32Array(RAM_WORDS));
    m.writeMemory(tmem, new Uint32Array(2048));
    const reg = (name: string): number => m.regSlot(`chip.${name}`);
    const [current, end, status, ahead, stage, irq] = ['dp_current', 'dp_end', 'dp_status', 'ahead_count', 'stage', 'done_irq'].map(reg);
    m.setRegValue(status, 0x81n);
    for (let i = 0; i < c.words.length; i += 512) {
      const part = c.words.slice(i, i + 512);
      part.forEach((w, j) => m.setMemValue(dmem, j, w));
      m.setRegValue(current, 0n);
      m.setRegValue(end, BigInt(part.length * 8));
      for (let n = 0; m.regValue(current) < BigInt(part.length * 8) || m.regValue(ahead) !== 0n || m.regValue(stage) !== 0n; n++) {
        if (n > 1e6) throw new Error('a list that does not end');
        m.clock();
      }
    }
    if (m.regValue(irq) !== 1n) throw new Error('a list that ends without an interrupt');
    const out: [Uint32Array, Uint32Array, Uint32Array] = [new Uint32Array(RAM_WORDS), new Uint32Array(RAM_WORDS), new Uint32Array(1024)];
    const halves = new Uint32Array(2048);
    m.copyMemory(ram, out[0]);
    m.copyMemory(spare, out[1]);
    m.copyMemory(tmem, halves);
    for (let i = 0; i < 1024; i++) out[2][i] = (halves[i * 2] << 16) | halves[i * 2 + 1];
    return out;
  }
  run(c: Case): bigint[] {
    const [ram, spare, tmem] = this.after(c);
    const digests = [new Digest(), new Digest(), new Digest()];
    for (let i = 0; i < RAM_WORDS; i++) {
      digests[0].put(ram[i]);
      if (spare[i]) digests[1].put((spare[i] << 24) | i);
    }
    for (let i = 0; i < 1024; i++) digests[2].put(tmem[i]);
    return digests.map((d) => d.value());
  }
}
export const makeRunner = (sources: { file: string; text: string }[], tier: (d: ReturnType<typeof elaborate>) => Executor): Runner => new Runner(tier(elaborate(sources, 'rdp_bench')));

// What ares gives for each of UNITS: the first 8 bytes of its SHA-256 in hexadecimal digits.
export const ARES_SAW: readonly string[] = [
  '67e64764f404083e', '47b709abc9897838', '28568cf98bfeddcf', 'ca58159c003d1780', '4e8183c6ec71786e', 'b432332124d14ab7', '3c59d821a99da6d3',
  '24de9f7ebe128091', '5f779176ed28d40d', '22ead69545352749', 'd012b3f7b028a233', '9445b9266a4fcd47', '0ad00285890d0901', 'c28af16f2a4d4195',
  '38d3472ad6c35468', '8845d3b048e20ff9', '88c231e68c5e2928', '20e32b01039cf5b3', 'a38d2080e50707d3', '701de3eaa94f4308', '2f1f58bf057e5483',
  'c824d6e8fe4aa47c', '27855b5cf96ba6a8', '370f30261cddeb44', '23d569383870e54e', 'e90745c6c250d6d6', 'ece788e989dccbc2', '070b3c29b426a788',
  'bc5bd0c8d5e8ca8d', '73ca019af21b98e0', 'd38bf63cc3092741', '06945972e18f6d76', 'd859d8c780905c9d', '85cccc56b05c63a6', '3f7f9c56e2b1fdaf',
  '2c5f67a94a468639', '5691154fdef9fb99', 'b77171b867c4b2a1', 'c05d0f9feb044013', '0a6d7955ca931494', 'b6f9ddf589cb9108', 'd4cb6eaf65a79dcd',
  '6107bb40dda5c14f', 'c9166120b0a58667', 'c51d70ce4ca7805d', '0e09fcd738893e41', 'fd146b72a0ff8c96', '10e4876c8ca23087', '48e98663d58b007c',
  '7eeaa4a60184d9d5', '02c5a0ba829b47ea', 'da081d2b6d8987fe', '48b0f9f3e82489b1', 'ee89f23f420e4e0f', '6a21a494d868f6a1', 'd52ae20bfd3ffab2',
  '83b36bed08154d49', '94e673b57adb6aae', '7971eb29585d3819', '5805ca01847ce91b', '4c479782fe3b7a00', 'dd890fdfb9f19e3d', 'b2f430874a83f485',
  'fbcc3ea15c17a690', '536ec784cd6a5452', '5afe83c0968633b4', 'ddb5e14c5e81cffe', '64617d57ef785fc3', '57b91659cf83cb0e', '09c96533724a1284',
  'c3d614c514d17139', '12e3b457b6feedf9', 'a1a6795bc2f48522', '56bbba848b6a9381', '21960aeecc57b0d7', '3c3a0270edb1be6d', '4f7261a52ff731c6',
  'b11422c8334eac3b', 'c90e349bec842793', '047b10bd1c58f805', 'b9f66e51c2b2da8d', '06b1dc1bfe7ef969', '907a2fa93e23d208', '7f295bb38ab31f01',
  'dc36228a92438cf0', 'a2eaf894915b176c', 'e6fd0bff434c92e7', '331a9a2507d3fb62', '63f34363c07115a6', '9887ed3451077f5f', '6e10f43b8a93ac81',
  'fb84edd84c8ec42c', '83eabf4981115b7b', '0d8bea5a8b79ac51', '2d4296256e73cee3', 'fa7d90bf30b8cc6a', '4969e4c8683603ab', '091e826df3eb73bb',
  '9b0a168f050811d9', 'a4dd61942e9c8448', '8d5db405f6cc439d', '791aafc5fa1d5821', '1cca24d5d3e7224c', '1d9c383bae5d4bb2', '383b53a4be324ea0',
  '65b7f362197a91c6', '57f6a71a563706ce', '2e12e9fc27d137d5', 'bd11c94a08260cfe', '1657e6c6668feb14', '510d7e7f2d9160a2', '881bd448b99e9a20',
  '2c50281b83de2c0d', 'bfdb0fc566fd1b52', '241c762b98c3124e', 'a27793adad0f0d71', '69d7503d14e2ba34', '264b07f5cbd27802', '7be83c828576a393',
  'cd02a820114ddc6f', '6c2e2805f3fe39b9', 'f91efab02c896684', '82943876fbfc045e', '68c7923403b3fca7', 'fe60bcca3eac42e9', '91ad3b656f9fe806',
  'e2cc69838af545bf', '91eca74b0df4428c', 'd96ef42b39d8c03e', 'd1a5c12d63a29085', '75c392419f0e537e', '35a13e817dd798fd', '6f4d150ce05eb556',
  '4e5d4144b83ce6bf', '99926871c553e59d', '5897b495e76cc4a4', '801d7a01ea822050', '11967a7c9d1b7623', '3c0c0f585b457b3d', 'a205ad202b8960eb',
  'e3e5dc8902e9b2c0', '04b66ce02486a9fb', 'eea45fdbc45a11de', '6aee5b613d58bd7f', '121266a86d67231f', '7c5c76bb2855f296', 'c9226d2b1e4a0d69',
  '516328e289d7ded4', 'ef81c9253ac73be7', '003f8de0efd3e46f', 'f3140da4a0c4129d', '9fdf0e73cc1af74f', 'd8edc29d133149b5', '76253b868513a0bc',
  '28cd03f2542898d8', 'e5cec12759a7c976', '4a1fec73e66de0b4', '0eb463094612fb95', '6e5e9b28e62e8f40', 'fbde0d263da30472', 'f25bbf19cdc0b04b',
  '382bca2d0dc84776', 'cbd0bf4d1bb98189', '0b56db654e7c0d23', 'abae19e4961776ba', 'a32579a3b80afc00', 'cd0fba5227d9a868', 'cbbb7bfa49e455d4',
  'd4546cf56ff52d00', '12d3488f4219f9d7', 'd36432fbec7d446e', '91f93e3646007a4a', '8c70ea5e9a5d4999', '57befe9b7cd7930e', '3fbe77016f3ce7b1',
  '2536296daa99e56d', '25894ce590604acc', '98cacc38dc162845', '4be48cb12a9781ed', 'eb592909c41e945f', '2c8f935d3c0ad056',
];

export const rdpAres: Check = {
  id: 'rdp-ares',
  machine: 'rcp',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = makeRunner(sources, wasm);
    const items = UNITS.map((id, k): ItemResult => {
      const ok = digest(BigUint64Array.from(cases(k).flatMap((c) => runner.run(c)))) === ARES_SAW[k];
      return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ["what it leaves differs from what ares's leaves"] };
    });
    return { check: 'rdp-ares', unit: 'kind or list of commands', items };
  },
};
