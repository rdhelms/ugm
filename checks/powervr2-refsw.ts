// The drawing of the PowerVR2 (machines/powervr2) against that of the reference renderer of Reicast
// (https://github.com/skmp/refsw-offline, BSD-3-Clause) at revision REFSW_REVISION. The scenes are UGM's own: polygons,
// textures and registers from pseudo-random sequences, in a picture of 4 by 4 tiles.
//
// Each unit has the SHA-256 of the picture that the reference renderer gives, driven by test/powervr2-oracle.cpp;
// test/powervr2-refsw.test.ts compiles it at that revision (fetched at test time, never stored here) and requires that it gives
// exactly these hashes. That test also lists the places where the renderer is changed first, and why.
//
// The units whose names begin with "taken:" give the same polygons to the tile accelerator, as a program does, which then writes what
// the core draws from; the picture must be the same. The check runs on the WebAssembly tier.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { sequence, type Next } from './saturn-ymir.ts';

export const REFSW_REVISION = 'cd4551565257e3f567e9d87f3d518be6b45d05b2';
export const SIDE = 128;
const TILES = SIDE / 32;

// ---------------------------------------------------------------------------------------------------------------------
// Scenes

export type Corner = { x: number; y: number; z: number; u: number; v: number; base: number; added: number; light?: number };
export type Shape = {
  kind: 'strip' | 'triangles' | 'fours' | 'volume';
  shape: number; // the word of the depth and the kind of polygon
  shade: number;
  texture: number;
  shadow: boolean;
  corners: Corner[];
  clip?: { outside: boolean; tiles: [left: number, top: number, right: number, bottom: number] };
  face?: number[]; // the colours that the corners' brightness (`light`) changes: alpha, red, green, blue, and those of the added colour
};
export const LISTS = ['opaque', 'opaque volumes', 'translucent', 'translucent volumes', 'punched'] as const;
export type Scene = {
  video: Uint8Array; // the 8 MiB as the chip sees them in units of 64 bits
  registers: Uint32Array; // by bits 12..2 of their addresses
  lists: Shape[][];
  blocks?: { full: boolean; bytes: Uint8Array }; // a texture of 64 by 32 dots, as the program gives it to the chip
};

const TEXTURED = 1 << 25;
const ADDED = 1 << 24;
const SHADED = 1 << 23;
const SMALL_PLACES = 1 << 22;

const bits = new DataView(new ArrayBuffer(4));
export const real = (v: number): number => {
  bits.setFloat32(0, v);
  return bits.getUint32(0);
};
const word = (n: Next): number => (n(0x10000) * 0x10000 + n(0x10000)) >>> 0;

const R = {
  parameters: 0x08, regions: 0x0b, format: 0x12, pitch: 0x13, out: 0x18, clipX: 0x1a, clipY: 0x1b, dark: 0x1d, least: 0x1e, config: 0x1f,
  halves: 0x20, ground: 0x22, groundTag: 0x23, order: 0x26, mist: 0x2c, mistOfCorners: 0x2d, density: 0x2e, most: 0x2f, fewest: 0x30,
  texturePitch: 0x39, scaler: 0x3d, palette: 0x42, alpha: 0x47, fogTable: 0x80, colours: 0x400,
};
const PARAMETERS = 0x100000;
const REGIONS = 0x080000;
const TABLES = 0x084000;
const TEXTURES = 0x400000;

class Builder {
  readonly n: Next;
  readonly scene: Scene;
  constructor(seed: number) {
    const n = (this.n = sequence(seed));
    const video = new Uint8Array(1 << 23);
    const registers = new Uint32Array(2048);
    registers[R.parameters] = PARAMETERS;
    registers[R.regions] = REGIONS;
    registers[R.format] = 6;
    registers[R.pitch] = (SIDE * 4) / 8;
    registers[R.out] = 1 << 24;
    registers[R.clipX] = registers[R.clipY] = (SIDE - 1) << 16;
    registers[R.config] = 1 << 21;
    registers[R.dark] = 0x100 | n(256);
    registers[R.halves] = 7;
    registers[R.ground] = real(0.001);
    registers[R.mist] = word(n);
    registers[R.mistOfCorners] = word(n);
    registers[R.density] = (128 + n(128)) * 256 + n(8);
    registers[R.most] = 0xffe0d0c0;
    registers[R.fewest] = 0x00102030;
    registers[R.scaler] = 0x400;
    registers[R.alpha] = 100;
    for (let i = 0; i < 128; i++) registers[R.fogTable + i] = ((255 - i) << 8) | (254 - i);
    for (let i = 0; i < 1024; i++) registers[R.colours + i] = word(n);
    this.scene = { video, registers, lists: LISTS.map(() => []) };
  }
  corner(x: number, y: number, z: number): Corner {
    const n = this.n;
    return { x, y, z, u: (n(4096) - 1024) / 1024, v: (n(4096) - 1024) / 1024, base: word(n), added: word(n) };
  }
  any(): Corner {
    const n = this.n;
    return this.corner(n((SIDE + 40) * 8) / 8 - 20, n((SIDE + 40) * 8) / 8 - 20, (1 + n(60000)) / 7000);
  }
  four(): Corner[] {
    const n = this.n;
    const [x, y, w, h, s] = [n(110), n(110), 4 + n(60), 4 + n(60), n(20) - 10];
    const z = (1 + n(60000)) / 7000;
    return [this.corner(x, y + s, z), this.corner(x + w, y, z + 1), this.corner(x + w + s, y + h, z), this.corner(x + s / 2, y + h - s, z)];
  }
  add(list: number, kind: Shape['kind'], shape: number, shade: number, texture: number, corners: Corner[], shadow = false, more: Partial<Shape> = {}): void {
    this.scene.lists[list].push({ kind, shape: shape >>> 0, shade: shade >>> 0, texture: texture >>> 0, corners, shadow, ...more });
  }
  // Random dots.
  texture(size: number): void {
    const n = this.n;
    const { video } = this.scene;
    for (let i = 0; i < size; i++) video[TEXTURES + i] = n(256);
  }
}

const ONE_ZERO = (1 << 29) | (0 << 26);
const ALPHA = (4 << 29) | (5 << 26);
const NO_FOG = 2 << 22;
const anyShade = (n: Next): number => (n(4) << 6) | (n(2) << 13) | (n(16) << 15) | (n(4) << 19) | NO_FOG;

// The units, each with what it puts in its scene.
type Unit = [name: string, seed: number, fill: (b: Builder) => void];
function textured(texture: number, sizes: (n: Next) => number): (b: Builder) => void {
  return (b) => {
    b.texture(1 << 17);
    b.scene.registers[R.palette] = b.n(4);
    b.scene.registers[R.texturePitch] = 3;
    for (let i = 0; i < 30; i++) {
      const added = b.n(2) ? ADDED : 0;
      b.add(0, 'strip', (6 << 29) | TEXTURED | added | (b.n(2) ? SHADED : 0) | (b.n(2) ? SMALL_PLACES : 0), ONE_ZERO | anyShade(b.n) | sizes(b.n),
        texture | (TEXTURES >> 3) | (texture >>> 29 === 0 && (texture >>> 27 & 7) >= 5 ? b.n(64) << 21 : 0), [b.any(), b.any(), b.any(), b.any()]);
    }
  };
}
const format = (f: number, more = 0): number => ((f << 27) | more) >>> 0;
const PLANAR = 1 << 26;
const PITCH = 1 << 25;
const PIECES = 1 << 30;
const SMALLER = 0x80000000;

const square = (n: Next): number => n(5) * 9; // 8 by 8 to 128 by 128
const oblong = (n: Next): number => n(5) | (n(5) << 3);
const TREADS: [number, string][] = [[0, '1555'], [1, '565'], [2, '4444'], [3, 'brightness and colours'], [5, 'palette of 16'], [6, 'palette of 256']];

const SCENES: Unit[] = [
  ['colours', 1, (b) => {
    for (let i = 0; i < 40; i++) b.add(0, 'strip', ((1 + b.n(7)) << 29) | (b.n(4) << 27) | (b.n(3) ? SHADED : 0), ONE_ZERO | (b.n(2) << 20) | NO_FOG, 0, [b.any(), b.any(), b.any()]);
  }],
  ['strips', 2, (b) => {
    for (let i = 0; i < 16; i++) b.add(0, 'strip', (6 << 29) | (b.n(3) << 27) | (b.n(4) ? SHADED : 0), ONE_ZERO | NO_FOG | (1 << 20), 0, Array.from({ length: 3 + b.n(6) }, () => b.any()));
  }],
  ['small triangles', 3, (b) => {
    for (let i = 0; i < 400; i++) {
      const { x, y } = b.any();
      b.add(0, 'strip', (6 << 29) | SHADED, ONE_ZERO | NO_FOG | (1 << 20), 0, Array.from({ length: 4 }, () => b.corner(x + b.n(160) / 16, y + b.n(160) / 16, 1 + b.n(1000) / 77)));
    }
  }],
  ['shared edges', 4, (b) => {
    const at = Array.from({ length: 81 }, (_, i) => b.corner((i % 9) * 16 + (i % 9 % 8 ? b.n(96) / 8 - 6 : 0), Math.floor(i / 9) * 16 + b.n(96) / 8 - 6, 1 + b.n(1000) / 100));
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) b.add(0, 'strip', (6 << 29) | (x & 1 ? SHADED : 0), ONE_ZERO | NO_FOG, 0, [at[y * 9 + x], at[y * 9 + x + 9], at[y * 9 + x + 1], at[y * 9 + x + 10]]);
  }],
  ['rows of triangles and of shapes with four corners', 5, (b) => {
    for (let i = 0; i < 30; i++) b.add(0, i & 1 ? 'fours' : 'triangles', (6 << 29) | SHADED, ONE_ZERO | NO_FOG, 0, i & 1 ? b.four() : [b.any(), b.any(), b.any()]);
  }],
  ['long strips', 6, (b) => {
    for (let i = 0; i < 6; i++) {
      const shade = b.n(2) ? SHADED : 0;
      b.add(0, 'strip', (6 << 29) | shade, ONE_ZERO | NO_FOG | (1 << 20), 0, Array.from({ length: 9 + b.n(20) }, () => b.any()));
    }
  }],
  ['long strips, one colour and depth for each triangle', 7, (b) => {
    for (let i = 0; i < 6; i++) {
      const z = 1 + b.n(1000) / 100;
      b.add(0, 'strip', (6 << 29) | (b.n(3) << 27), ONE_ZERO | NO_FOG | (1 << 20), 0, Array.from({ length: 3 + b.n(20) }, () => ({ ...b.any(), z })));
    }
  }],
  ['shapes with four corners and one colour', 8, (b) => {
    b.texture(1 << 16);
    for (let i = 0; i < 30; i++) {
      const [base, added, textured] = [word(b.n), word(b.n), b.n(3) ? TEXTURED | SMALL_PLACES | (b.n(2) ? ADDED : 0) : 0];
      b.add(0, 'fours', (6 << 29) | textured, ONE_ZERO | anyShade(b.n) | square(b.n), format(2) | (TEXTURES >> 3), b.four().map((c) => ({ ...c, base, added })));
    }
  }],
  ['cut at tiles', 9, (b) => {
    for (let i = 0; i < 24; i++) {
      const [l, t] = [b.n(3), b.n(3)];
      b.add(0, 'strip', (6 << 29) | SHADED, ONE_ZERO | NO_FOG, 0, [b.any(), b.any(), b.any(), b.any()], false,
        i % 3 ? { clip: { outside: i % 3 === 2, tiles: [l, t, l + b.n(4 - l), t + b.n(4 - t)] } } : {});
    }
  }],
  ...[false, true].map((full): Unit => [`a picture of brightness and colours in blocks, 4:2:${full ? 2 : 0}`, 17 + Number(full), (b) => {
    // For each block of 16 by 16 dots: blue, red (8 by 8 of each) and four squares of brightness; or, for the upper 8 rows and then for
    // the lower, blue, red (8 by 8 of each) and two squares of brightness.
    const bytes = Uint8Array.from({ length: 8 * (full ? 512 : 384) }, () => b.n(256));
    b.scene.blocks = { full, bytes };
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 64; x++) {
        const block = ((y >> 4) * 4 + (x >> 4)) * (full ? 512 : 384);
        const [i, j] = [x & 15, y & 15];
        const at = TEXTURES + (y * 64 + x) * 2;
        const half = full ? (j >> 3) * 256 : 0;
        b.scene.video[at] = bytes[block + half + (x & 1) * 64 + (full ? j & 7 : j >> 1) * 8 + (i >> 1)];
        b.scene.video[at + 1] = bytes[block + half + 128 + ((full ? 0 : (j >> 3) * 2) + (i >> 3)) * 64 + (j & 7) * 8 + (i & 7)];
      }
    }
    for (let i = 0; i < 6; i++) b.add(0, 'strip', (6 << 29) | TEXTURED, ONE_ZERO | NO_FOG | (3 << 3) | 2, format(3, PLANAR) | (TEXTURES >> 3), [b.any(), b.any(), b.any(), b.any()]);
  }]),
  ['colours by brightness', 16, (b) => {
    b.texture(1 << 16);
    const part = (): number => Math.fround(b.n(1200) / 1000 - 0.05);
    for (let i = 0; i < 30; i++) {
      const face = Array.from({ length: 8 }, part);
      const lit = (from: number, light: number): number => face.slice(from, from + 4).reduce((c, f, k) => {
        const v = k ? Math.fround(f * Math.max(0, Math.min(1, light))) : f;
        return c * 256 + Math.max(0, Math.min(255, Math.floor(v * 256)));
      }, 0);
      const corners = Array.from({ length: 4 }, () => {
        const light = part();
        return { ...b.any(), light, base: lit(0, light), added: lit(4, light) };
      });
      b.add(0, 'strip', (6 << 29) | SHADED | (b.n(3) ? TEXTURED | (b.n(2) ? ADDED : 0) : 0), ONE_ZERO | anyShade(b.n) | square(b.n), format(2) | (TEXTURES >> 3), corners, false, { face });
    }
  }],
  ...TREADS.map(([f, name], i): Unit => [`textures: ${name}`, 10 + i, textured(format(f), oblong)]),
  ...TREADS.map(([f, name], i): Unit => [`textures: ${name}, the largest of several`, 20 + i, textured(format(f, SMALLER), square)]),
  ...TREADS.slice(0, 4).flatMap(([f, name], i): Unit[] => [
    [`textures: ${name}, in rows`, 30 + i, textured(format(f, PLANAR), oblong)],
    [`textures: ${name}, in rows of 96`, 40 + i, textured(format(f, PLANAR | PITCH), (n) => n(5) | (n(4) << 3))],
    [`textures: ${name}, in pieces of four dots`, 50 + i, textured(format(f, PIECES), oblong)],
    [`textures: ${name}, in pieces, the largest of several`, 60 + i, textured(format(f, PIECES | SMALLER), square)],
  ]),
  ...['table', 'corners', 'none', 'table alone'].map((name, fog): Unit => [`mist: ${name}`, 70 + fog, (b) => {
    b.texture(1 << 16);
    for (let i = 0; i < 30; i++) {
      b.add(0, 'strip', (6 << 29) | (b.n(3) ? TEXTURED | (b.n(4) ? ADDED : 0) : 0) | (b.n(4) ? SHADED : 0), ONE_ZERO | (fog << 22) | (b.n(4) << 20) | (b.n(4) << 6) | (b.n(2) << 13) | square(b.n),
        format(2) | (TEXTURES >> 3), [b.any(), b.any(), b.any(), b.any()]);
    }
  }]),
  ...['translucent', 'translucent, by the second buffer'].map((name, second): Unit => [name, 80 + second, (b) => {
    b.texture(1 << 16);
    for (let list = 0; list < 3; list += 2) {
      for (let i = 0; i < 16; i++) {
        b.add(list, 'strip', (6 << 29) | (b.n(2) ? TEXTURED : 0) | SHADED, (list ? word(b.n) & 0xfc000000 : ONE_ZERO) | (second ? b.n(4) << 24 : 0) | anyShade(b.n) | square(b.n), format(2) | (TEXTURES >> 3), [b.any(), b.any(), b.any(), b.any()]);
      }
    }
  }]),
  ['punched', 90, (b) => {
    b.texture(1 << 16);
    for (let list = 0; list <= 4; list += 2) {
      for (let i = 0; i < 14; i++) b.add(list, 'strip', (6 << 29) | TEXTURED | SHADED, (list === 2 ? ALPHA : ONE_ZERO) | anyShade(b.n) | square(b.n), format(2) | (TEXTURES >> 3), [b.any(), b.any(), b.any(), b.any()]);
    }
  }],
  ...['opaque', 'translucent'].map((name, layers): Unit => [`volumes: ${name}`, 91 + layers, (b) => {
    for (let i = 0; i < 24; i++) b.add(i % (layers + 1) * 2, 'strip', (6 << 29) | SHADED, (i % (layers + 1) ? ALPHA : ONE_ZERO) | NO_FOG | (1 << 20), 0, [b.any(), b.any(), b.any(), b.any()], b.n(3) > 0);
    for (let list = 1; list < 2 + 2 * layers; list += 2) {
      for (let v = 0; v < 5; v++) {
        for (let i = 0; i < 8; i++) b.add(list, 'volume', i < 7 ? 0 : (1 + (v === 4 ? 1 : 0)) << 29, 0, 0, [b.any(), b.any(), b.any()]);
      }
    }
  }]),
  ...[0, 1, 2, 3, 4, 5, 6].map((halves): Unit => [`dots taken at ${halves}`, 100 + halves, (b) => {
    b.texture(1 << 16);
    b.scene.registers[R.halves] = halves;
    for (let i = 0; i < 20; i++) b.add(0, 'strip', (6 << 29) | TEXTURED | SHADED, ONE_ZERO | anyShade(b.n) | square(b.n), format(1) | (TEXTURES >> 3), [b.any(), b.any(), b.any(), b.any()]);
  }]),
];

export const SCENE_NAMES = SCENES.map(([name]) => name);
export function sceneOf(unit: number): Scene {
  const [, seed, fill] = SCENES[unit];
  const b = new Builder(seed);
  fill(b);
  return b.scene;
}

// ---------------------------------------------------------------------------------------------------------------------
// The video memory that the core draws a scene from

const small = new DataView(new ArrayBuffer(4));
const upper = (v: number): number => {
  small.setFloat32(0, v);
  return small.getUint16(0);
};
const places = (s: Shape, c: Corner): number[] => (s.shape & SMALL_PLACES ? [((upper(c.u) << 16) | upper(c.v)) >>> 0] : [real(c.u), real(c.v)]);
const meets = (s: Shape, x: number, y: number): boolean => {
  if (!s.clip) return true;
  const [l, t, r, b] = s.clip.tiles;
  return (x >= l && x <= r && y >= t && y <= b) !== s.clip.outside;
};
const isTextured = (s: Shape): boolean => (s.shape & TEXTURED) !== 0;
const isAdded = (s: Shape): boolean => isTextured(s) && (s.shape & ADDED) !== 0;

function memory(scene: Scene): { video: Uint8Array; put: (at: number, v: number) => void; parameters: number } {
  const video = scene.video.slice();
  const view = new DataView(video.buffer);
  const put = (at: number, v: number): void => view.setUint32(((at & 0x3ffffc) << 1) | (((at >> 22) & 1) << 2), v >>> 0, true);
  // What lies behind everything: a triangle of one colour, far away.
  const ground = [7 << 29, ONE_ZERO | NO_FOG | (1 << 20), 0, 0, 0, real(0.001), 0xff204060, real(SIDE), 0, real(0.001), 0xff204060, 0, real(SIDE), real(0.001), 0xff204060];
  ground.forEach((v, i) => put(PARAMETERS + i * 4, v));
  scene.registers[R.groundTag] = 1 << 24;
  return { video, put, parameters: PARAMETERS + 64 };
}
function regions(put: (at: number, v: number) => void, head: (tile: number, list: number) => number): void {
  for (let i = 0; i < TILES * TILES; i++) {
    const region = REGIONS + i * 24;
    put(region, ((i % TILES) << 2) | (Math.floor(i / TILES) << 8) | (i === TILES * TILES - 1 ? 0x80000000 : 0));
    for (let k = 0; k < LISTS.length; k++) put(region + 4 + k * 4, head(i, k));
  }
}

export function written(scene: Scene): Uint8Array {
  const { video, put, parameters } = memory(scene);
  let at = parameters;
  const next = (v: number): void => {
    put(at, v);
    at += 4;
  };
  const entries = scene.lists.map((shapes) => shapes.flatMap((s) => {
    const pieces: Corner[][] = [];
    if (s.kind === 'strip') for (let i = 0; i + 2 < s.corners.length; i += 6) pieces.push(s.corners.slice(i, i + 8));
    else pieces.push(s.corners);
    return pieces.map((corners) => {
      const start = (at - PARAMETERS) / 4;
      [s.shape, s.shade, s.texture].forEach(next);
      const words = s.kind === 'volume' ? 0 : 1 + (isTextured(s) ? places(s, corners[0]).length : 0) + (isAdded(s) ? 1 : 0);
      for (const c of corners) {
        [c.x, c.y, c.z].map(real).forEach(next);
        if (s.kind === 'volume') continue;
        if (isTextured(s)) places(s, c).forEach(next);
        next(c.base);
        if (isAdded(s)) next(c.added);
      }
      const kind = s.kind === 'strip' ? (((1 << (corners.length - 2)) - 1) << (8 - corners.length)) << 25 : s.kind === 'fours' ? 5 << 29 : 4 << 29;
      return { s, entry: kind | (s.shadow ? 1 << 24 : 0) | (words << 21) | start };
    });
  }));
  let table = TABLES;
  regions(put, (tile, list) => {
    if (!entries[list].length) return 0x80000000;
    const head = table;
    for (const { entry } of [...entries[list].filter(({ s }) => meets(s, tile % TILES, Math.floor(tile / TILES))), { entry: 0xf0000000 }]) {
      put(table, entry);
      table += 4;
    }
    return head;
  });
  return video;
}

// ---------------------------------------------------------------------------------------------------------------------
// The words that a program gives the tile accelerator for a scene, and the registers that it sets first

type Orders = { video: Uint8Array; registers: [at: number, value: number][]; words: number[] };
export const canBeGiven = (scene: Scene): boolean => scene.lists.flat().every((s) => s.kind !== 'triangles' && (s.kind !== 'fours' || !(s.shape & SHADED)));
export function given(scene: Scene, unit: number): Orders {
  const n = sequence(1000 + unit);
  const { video, put, parameters } = memory(scene);
  const size = 1 + n(3); // of the lists' blocks: 8, 16 or 32 words
  const bytes = 16 << size;
  let table = TABLES;
  const heads = scene.lists.map((shapes) => {
    const head = table;
    if (shapes.length) table += TILES * TILES * bytes;
    return shapes.length ? head : null;
  });
  if (scene.blocks) video.fill(0, TEXTURES, TEXTURES + 4096);
  regions(put, (tile, list) => (heads[list] === null ? 0x80000000 : heads[list]! + tile * bytes));
  const words: number[] = [];
  const parts = (c: number): number[] => [24, 16, 8, 0].map((k) => real((((c >>> k) & 255) + 0.5) / 256));
  const whole = scene.lists.flat().every((s) => s.corners.every((c) => c.z === s.corners[0].z)); // strips can be cut anywhere
  scene.lists.forEach((shapes, list) => {
    for (const s of shapes) {
      if (s.clip) words.push(1 << 29, 0, 0, 0, ...s.clip.tiles);
      const cut = whole ? n(4) : 3;
      const colours = s.face ? 2 : s.kind === 'strip' ? n(2) : 0;
      const command = (((s.kind === 'fours' ? 5 : 4) << 29) | (list << 24) | (1 << 23) | (cut << 18) | (s.clip ? (s.clip.outside ? 3 : 2) << 16 : 0) | (s.shadow ? 128 : 0)
        | (colours << 4) | (isTextured(s) ? 8 : 0) | (isAdded(s) ? 4 : 0) | (s.shape & SHADED ? 2 : 0) | (isTextured(s) && s.shape & SMALL_PLACES ? 1 : 0)) >>> 0;
      const face = s.face?.map(real) ?? [];
      const { corners } = s;
      const xyz = (c: Corner): number[] => [c.x, c.y, c.z].map(real);
      if (s.kind === 'volume') {
        words.push(command, s.shape, 0, 0, 0, 0, 0, 0, 7 << 29, ...corners.flatMap(xyz), 0, 0, 0, 0, 0, 0);
      } else if (s.kind === 'fours') {
        const [a, b, c, d] = corners;
        words.push(command, s.shape, s.shade, s.texture, a.base, a.added, 0, 0);
        words.push((7 << 29) | (1 << 28), ...[a, b, c].flatMap(xyz), real(d.x), real(d.y), 0, ...[a, b, c].map((p) => places(s, p)[0]));
      } else {
        words.push(command, s.shape, s.shade, s.texture);
        if (!s.face) words.push(0, 0, 0, 0);
        else if (isAdded(s)) words.push(0, 0, 0, 0, ...face);
        else words.push(...face.slice(0, 4));
        corners.forEach((c, i) => {
          const uv = isTextured(s) ? places(s, c) : [];
          const at = [((7 << 29) | (i === corners.length - 1 ? 1 << 28 : 0)) >>> 0, ...xyz(c)];
          const two = colours === 1 ? [] : [c.base, c.added].map((v) => (s.face ? real(c.light!) : v));
          if (!isTextured(s)) words.push(...at, ...(colours === 1 ? parts(c.base) : [0, 0, two[0], 0]));
          else if (colours === 1) words.push(...at, uv[0], uv[1] ?? 0, 0, 0, ...parts(c.base), ...parts(c.added));
          else words.push(...at, uv[0], uv[1] ?? 0, ...two);
        });
      }
    }
    if (shapes.length) words.push(0, 0, 0, 0, 0, 0, 0, 0);
  });
  const alloc = heads.reduce((v: number, h, list) => v | (h === null ? 0 : size << (list * 4)), 0);
  return {
    video,
    registers: [[0x124, TABLES], [0x128, parameters], [0x12c, 0x7ffffc], [0x130, 0x7ffffc], [0x13c, ((TILES - 1) << 16) | (TILES - 1)], [0x140, alloc], [0x164, table], [0x144, 0x80000000]],
    words: words.map((w) => w >>> 0),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The check

const FILES = ['webassembly/float', 'powervr2/numbers', 'powervr2/powervr2', 'powervr2/accelerator', 'powervr2/tiles', 'powervr2/colours', 'powervr2/bench'].map((f) => `machines/${f}.ugm`);
export const digest = (picture: Uint8Array): string => sha256(picture).slice(0, 16);

export type Draw = (unit: number, taken: boolean) => Uint8Array;
export function drawer(sources: { file: string; text: string }[]): Draw {
  const design = elaborate(sources, 'powervr2_bench');
  const m = wasm(design);
  const [ram, set] = ['chip.ram', 'chip.set'].map((name) => m.memSlot(name));
  const [phase, taken_in] = ['chip.phase', 'chip.burst_in'].map((name) => design.regs.findIndex((r) => r.path === name));
  const [go, write, at, value, feed] = ['go', 'write', 'at', 'value', 'feed'].map((name) => m.signalSlot(name));
  const tick = (): void => void m.run(1, [], () => false);
  m.setSignalValue(write, 1n);
  const order = (to: number, v: number): void => {
    m.setSignalValue(go, 1n);
    m.setSignalValue(at, BigInt(to));
    m.setSignalValue(value, BigInt(v));
    tick();
    m.setSignalValue(go, 0n);
  };
  tick();
  return (unit, taken) => {
    const scene = sceneOf(unit);
    const orders = taken ? given(scene, unit) : null;
    m.writeMemory(ram, Uint32Array.from(orders ? orders.video : written(scene)));
    m.writeMemory(set, scene.registers);
    for (const name of ['chip.colour', 'chip.second']) m.writeMemory(m.memSlot(name), new Uint32Array(1024));
    if (orders) {
      for (const [to, v] of orders.registers) order(to, v);
      m.setSignalValue(feed, 1n);
      for (const w of orders.words) {
        m.setSignalValue(value, BigInt(w));
        tick();
      }
      m.setSignalValue(feed, 0n);
      if (scene.blocks) {
        const { full, bytes } = scene.blocks;
        order(0x14c, (Number(full) << 24) | (1 << 8) | 3);
        order(0x148, TEXTURES);
        for (let i = 0; i < bytes.length; i += 32) {
          const k = Number(m.regValue(taken_in));
          m.writeMemory(ram, Uint32Array.from(bytes.subarray(i, i + 32)), 0x800000 + k * 32);
          m.writeMemory(m.memSlot('chip.burst_at'), Uint32Array.of(0x10800000), k);
          m.setRegValue(taken_in, BigInt((k + 1) % 128));
          tick();
        }
      }
    }
    order(0x14, 1);
    for (let t = 0; t < 1000 && m.regValue(phase) !== 0n; t++) m.run(100, [], () => false);
    return Uint8Array.from(m.heldMemory!(ram)!.subarray(0, SIDE * SIDE * 4));
  };
}

export const powervr2Refsw: Check = {
  id: 'powervr2-refsw',
  machine: 'powervr2',
  async run(env: CheckEnv): Promise<CheckResult> {
    const draw = drawer(await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) }))));
    const units = [false, true].flatMap((taken) => SCENE_NAMES.flatMap((name, unit) => (!taken || canBeGiven(sceneOf(unit)) ? [{ id: `${taken ? 'taken: ' : ''}${name}`, unit, taken }] : [])));
    const items = units.map(({ id, unit, taken }): ItemResult => {
      const ok = digest(draw(unit, taken)) === SAW[unit];
      return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ["its picture differs from the reference renderer's"] };
    });
    return { check: this.id, unit: 'scene', items };
  },
};
export const SAW: readonly string[] = [
  'c16ab8031fa3f121', '0f8a2aa16d8bceca', '6a60aed2c9c954cc', '8b18836b53b3f25a', '290f35807ef6b97b', '059e8c6c8f5b9a0c', '3240387fef110854',
  '6c8cd08d457fe854', '3faabd902e3942da', 'f0d440a9eea6978f', '31b464603516d6cd', '657d9dd5569c3852', '8e25d549e1d446c0', 'aa5db95e031b1cca',
  '74ade72a26b7b3a7', 'a44c31f1f94e3224', '43687bcd6fa565f4', '7dc03c762caa814a', '5cf5830dd02b9c8b', 'a66396dbca332362', 'e5084bb9f1253905',
  'f0a4e349b7833392', '136cc5c7469c4cf6', '40aa75cd7e41d14c', '7c6e15a0e392d7f9', '933b5b54c18c7097', '9201538c35e391e3', '76d90a4f2f4486b0',
  '71f6e24f8d8d8c3d', 'd432945ee61ff1fe', '90039aa45f01f4fc', '22e58a2181502c43', '079cda4cf65efc4c', '0b1d86cc761319f6', '27974e55b631bea7',
  'c91f26231f08cbfe', '883eced6f21fa12b', 'd9c6fa495c86000e', 'bf25770a58ab1663', 'e191fc936e45c1f4', 'b36184f57d4b6992', '1859203cd47bc0a5',
  'db471c5bc024584d', '983703dd63233b76', 'a67f0ecafdd5adbb', '9cf609eb5cac7f2f', '0de3fdf0975cc446', 'ced1f64b6bf23c16', '3aac9c65815bc328',
  'b1ffc7f1994f6819', '5ec427d588c5ef35', '66664b847d5b83d2', 'dbf8ba7602e5fd4b', 'c2b7b61f7a359f41', 'dbc3292517ac68ba', 'da37dd8a706e9e98',
];
