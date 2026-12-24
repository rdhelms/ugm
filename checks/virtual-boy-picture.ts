// The drawing of the Virtual Boy's picture chip (machines/virtual-boy/vip.ugm), compared with a second one of the same
// scenes: `drawn` below, which asks for each point of the picture what each world and object puts there, as Guy
// Perfect's Virtual Boy - Sacred Tech Scroll (May 21, 2026) says it, one point after another, without the chip's order
// of work in bands and characters.
//
// Each scene is one of `scene`: memory, worlds, objects and registers that a generator gives from the scene's number, so
// that worlds of each kind and size, flipped characters, backgrounds of 1 to 64 maps, cells beyond them, and objects at
// and over the edges come up. The check draws it on the WebAssembly tier (src/wasm.ts) and compares every point of both
// eyes, and that nothing else in the chip's memory has changed.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { wasm } from '../src/wasm.ts';

const [WIDE, HIGH] = [384, 224];
const SCENES = 60;
// Halfwords of the chip's memory.
const [MAPS, WORLDS, OBJECTS, HALVES] = [0x10000, 0x1ec00, 0x1f000, 0x20000];

export type Scene = {
  memory: Uint16Array;
  ends: number[];     // SPT0 to 3
  palettes: number[]; // GPLT0 to 3, JPLT0 to 3
  behind: number;     // BKCOL, and what it was before
  before: number;
};

const signed = (v: number, bits: number): number => (v << (32 - bits)) >> (32 - bits);

// The numbers of all points of an eye's picture, 0 the left eye's.
export function drawn({ memory, ends, palettes, behind, before }: Scene, eye: 0 | 1): Uint8Array {
  const out = new Uint8Array(WIDE * HIGH).fill(behind);
  out.fill(before, 0, 8 * WIDE);
  const set = (x: number, y: number, palette: number, point: number): void => {
    if (point !== 0 && x >= 0 && x < WIDE && y >= 0 && y < HIGH) out[y * WIDE + x] = (palettes[palette] >> (2 * point)) & 3;
  };
  // The point (x, y) of a character, whose attributes objects and cells have in the same bits.
  const point = (attributes: number, x: number, y: number): number => {
    const character = attributes & 0x7ff;
    const column = attributes & 0x2000 ? 7 - x : x;
    const row = attributes & 0x1000 ? 7 - y : y;
    const table = character >> 9;
    return (memory[0x3000 + 0x4000 * table + 8 * (character & 511) + row] >> (2 * column)) & 3;
  };
  let group = 3;
  for (let w = 31; w >= 0; w--) {
    const world = memory.subarray(WORLDS + 16 * w, WORLDS + 16 * w + 16);
    const head = world[0];
    if (head & 0x40) break;
    if ((head & 0xc000) === 0) continue;
    const kind = (head >> 12) & 3;
    if (kind === 3) {
      const start = group === 0 ? 0 : (ends[group - 1] + 1) & 1023;
      for (let n = ends[group]; ; n = (n - 1) & 1023) {
        const [jx, look, jy, what] = memory.subarray(OBJECTS + 4 * n, OBJECTS + 4 * n + 4);
        if (look & (eye ? 0x4000 : 0x8000)) {
          const left = signed(jx, 10) + (eye ? 1 : -1) * signed(look, 10);
          const top = (jy & 0xff) > HIGH ? (jy & 0xff) - 256 : jy & 0xff;
          for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) set(left + x, top + y, 4 + (what >> 14), point(what, x, y));
        }
        if (n === start) break;
      }
      group = (group - 1) & 3;
      continue;
    }
    if (!(head & (eye ? 0x4000 : 0x8000))) continue;
    const [mapsWide, mapsHigh] = [1 << ((head >> 10) & 3), 1 << ((head >> 8) & 3)];
    // With more than 8 maps, the most of them that has this height is repeated from left to right.
    const [ownWide, count] = mapsWide * mapsHigh > 8 ? [8 / mapsHigh, 8] : [mapsWide, mapsWide * mapsHigh];
    const base = (head & 15) - ((head & 15) % count);
    const parameters = (k: number): number => memory[MAPS + (k & 0xffff)];
    const background = (x: number, y: number): [number, number] => {
      const outside = x < 0 || y < 0 || x >= 512 * mapsWide || y >= 512 * mapsHigh;
      const [bx, by] = [x & (512 * mapsWide - 1), y & (512 * mapsHigh - 1)];
      const map = base + (by >> 9) * ownWide + ((bx >> 9) % ownWide);
      const cell = parameters(head & 0x80 && outside ? world[10] : 4096 * map + 64 * ((by >> 3) & 63) + ((bx >> 3) & 63));
      return [cell >> 14, point(cell, x & 7, y & 7)];
    };
    const side = eye ? 1 : -1;
    const left = signed(world[1], 10) + side * signed(world[2], 10);
    const top = signed(world[3], 16);
    const wide = (kind === 2 ? world[7] & 0x3ff : signed(world[7], 13)) + 1;
    const high = kind !== 2 && world[8] < 7 ? 8 : signed(world[8], 16) + 1;
    for (let j = Math.max(0, -top); j < high && top + j < HIGH; j++) {
      if (kind === 2) {
        const at = world[9] + 8 * j;
        const parallax = signed(parameters(at | 1), 16);
        const moved = parallax < 0 ? (eye ? 0 : -parallax) : eye ? parallax : 0;
        const [mx, my, dx, dy] = [at, at | 2, at | 3, at | 4].map((k) => signed(parameters(k), 16));
        for (let i = Math.max(0, -left); i < wide && left + i < WIDE; i++) {
          set(left + i, top + j, ...background(Math.floor((64 * mx + dx * (i + moved)) / 512), Math.floor((64 * my + dy * (i + moved)) / 512)));
        }
      } else {
        const bias = kind === 1 ? signed(parameters(eye ? (world[9] + 2 * j) | 1 : world[9] + 2 * j), 13) : 0;
        const x = signed(world[4], 13) + side * signed(world[5], 15) + bias;
        const y = signed(world[6], 13) + j;
        for (let i = Math.max(0, -left); i < wide && left + i < WIDE; i++) set(left + i, top + j, ...background(x + i, y));
      }
    }
  }
  return out;
}

function scene(seed: number): Scene {
  let state = (seed + 1) * 0x9e3779b9 >>> 0;
  const next = (n: number): number => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) % n;
  };
  const around = (low: number, high: number): number => low + next(high - low + 1);
  const memory = new Uint16Array(HALVES);
  for (let k = 0; k < HALVES; k++) memory[k] = next(0x10000);
  for (let t = 0; t < 4; t++) for (let k = 0; k < 0x1000; k += 8) { // a third of the characters is empty in part
    const thin = next(3) === 0 ? next(0x10000) & next(0x10000) : 0xffff;
    for (let row = 0; row < 8; row++) memory[0x3000 + 0x4000 * t + k + row] &= thin;
  }
  const first = 31 - around(2, 8);
  for (let w = 31; w >= 0; w--) {
    const at = WORLDS + 16 * w;
    const kind = next(4);
    const small = next(2);
    memory[at] = (next(8) === 0 ? 0 : around(1, 3) << 14) | (kind << 12) | (next(16) << 8) | (next(2) << 7) | (w === first ? 0x40 : 0) | next(16);
    memory[at + 1] = around(-100, 380);
    memory[at + 2] = around(-20, 20);
    memory[at + 3] = around(-60, 220);
    memory[at + 4] = next(3) === 0 ? around(-30, 30) : next(0x2000);
    memory[at + 5] = around(-40, 40);
    memory[at + 6] = next(3) === 0 ? around(-30, 30) : next(0x2000);
    memory[at + 7] = small ? around(-3, 60) : around(100, 500);
    memory[at + 8] = small ? around(-2, 20) : around(50, 300);
    memory[at + 9] = next(4) === 0 ? next(0x10000) : next(0x2000) << 3;
    if (kind === 2) for (let j = 0; j < 300; j++) { // a background that is turned and made larger or smaller, a line after another
      const p = (k: number, v: number): void => { memory[MAPS + (((memory[at + 9] + 8 * j) | k) & 0xffff)] = v; };
      if (((memory[at + 9] + 8 * j) & 0xffff) >= 0xec00) continue;
      p(0, around(-4000, 4000) + 20 * j);
      p(1, next(3) === 0 ? around(-9, 9) : 0);
      p(2, around(-4000, 4000));
      p(3, around(-1500, 1500));
      p(4, around(-1500, 1500));
    }
  }
  for (let n = 0; n < 1024; n++) {
    const at = OBJECTS + 4 * n;
    memory[at] = (next(64) << 10) | (around(-12, 390) & 0x3ff);
    memory[at + 1] = (next(64) << 10) | (around(-15, 15) & 0x3ff);
    memory[at + 2] = (next(256) << 8) | (around(-8, 224) & 0xff);
  }
  const from = next(1024);
  const ends = [from, from + next(40), from + 40 + next(40), from + 80 + next(40)].map((v) => v & 1023);
  return { memory, ends, palettes: Array.from({ length: 8 }, () => next(64) << 2), behind: next(4), before: next(4) };
}

export const virtualBoyPicture: Check = {
  id: 'virtual-boy-picture',
  machine: 'virtual-boy',
  async run(env: CheckEnv): Promise<CheckResult> {
    const file = 'machines/virtual-boy/vip.ugm';
    const design = elaborate([{ file, text: await env.text(file) }], 'vip');
    const items: ItemResult[] = [];
    for (let k = 0; k < SCENES; k++) {
      const s = scene(k);
      const m = wasm(design);
      const vram = m.memSlot('vram');
      m.writeMemory(vram, Uint32Array.from(s.memory));
      m.writeMemory(m.memSlot('spt'), Uint32Array.from(s.ends));
      m.writeMemory(m.memSlot('palette'), Uint32Array.from(s.palettes));
      m.setReg('back', BigInt(s.before));
      m.setReg('bkcol', BigInt(s.behind));
      m.setReg('column', 384n);
      m.setReg('xpen', 1n);
      const step = (n: number): void => { for (let t = 0; t < n; t++) { m.settle(); m.clock(); } };
      step(2);
      let ticks = 2;
      while (m.reg('stage') !== 0n && ticks < 1_000_000) { step(100); ticks += 100; }
      const buffer = Number(m.reg('shown')) ^ 1;
      const now = new Uint32Array(HALVES);
      m.copyMemory(vram, now);
      const failures: string[] = [];
      if (m.reg('stage') !== 0n) failures.push('the drawing does not end');
      const mine = new Uint8Array(HALVES);
      for (const eye of [0, 1] as const) {
        const wanted = drawn(s, eye);
        for (let x = 0; x < WIDE; x++) for (let y = 0; y < HIGH; y++) {
          const at = 0x8000 * eye + 0x4000 * buffer + 32 * x + (y >> 3);
          mine[at] = 1;
          const got = (now[at] >> (2 * (y & 7))) & 3;
          if (got !== wanted[y * WIDE + x]) failures.push(`the ${eye ? 'right' : 'left'} eye's point (${x}, ${y}) is ${got}, not ${wanted[y * WIDE + x]}`);
        }
      }
      for (let at = 0; at < HALVES; at++) if (!mine[at] && now[at] !== s.memory[at]) failures.push(`halfword ${at.toString(16)} has changed`);
      items.push({ id: `scene ${k}`, passed: failures.length === 0 ? 1 : 0, total: 1, failures: failures.length > 3 ? [`${failures.length} differences`, ...failures.slice(0, 3)] : failures });
    }
    return { check: 'virtual-boy-picture', unit: 'scene', items };
  },
};
