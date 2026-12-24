// The 8244 and the 8245 (machines/i8244, roots i8244_bench and i8245_bench) against MAME's (src/devices/video/i8244,
// BSD-3-Clause) at MAME_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence,
// patterns for the characters among them. A case is one frame, with the chip's registers written in its first line and
// further accesses at places of the beam that the sequence gives. What is compared is the picture, 366 half dots by 243
// lines; what each read gives, and the interrupt and blanking pins at that moment; and the sound's level in each line.
// The unit of the result is what the cases of a unit have in common, for each chip. Each has the SHA-256 of what MAME
// gives for its cases, driven by test/i8244-oracle.cpp; test/i8244.test.ts compiles MAME's at that revision (fetched at
// test time, never stored here) and requires that it gives exactly these hashes. The check runs the cases on the
// WebAssembly tier.
//
// The driver makes a write after the half dot at the beam's place is drawn, a read before it, and both before an interrupt
// of the same place. Not compared: objects right of the 366 half dots, which MAME's own console leaves out from 360 on.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const FILES = ['machines/i8244/bench.ugm', 'machines/i8244/i8244.ugm'];
export const ROOTS = ['i8244_bench', 'i8245_bench'];
const CASES = 6; // of each unit
const [WIDE, HIGH] = [366, 243];

// What the registers of a unit's cases show: the bits of A0 that are always and sometimes 1, and which objects there
// are; `near` puts them close together, and `changes` is how many writes come while the picture is made.
type Unit = { on: number; maybe: number; grid?: boolean; characters?: number; groups?: number; sprites?: number; near?: boolean; changes?: number };
const UNITS: Record<string, Unit> = {
  'the grid': { on: 0x08, maybe: 0xc0, grid: true },
  'characters': { on: 0x20, maybe: 0, characters: 12 },
  'groups': { on: 0x20, maybe: 0, groups: 4 },
  'sprites': { on: 0x20, maybe: 0, sprites: 4, near: true },
  'characters that overlap': { on: 0x20, maybe: 0, characters: 12, groups: 4, near: true },
  'everything': { on: 0x28, maybe: 0xc6, grid: true, characters: 12, groups: 4, sprites: 4, near: true },
  'changes while the picture is made': { on: 0x28, maybe: 0xc6, grid: true, characters: 12, groups: 4, sprites: 4, changes: 120 },
};
const KINDS = Object.keys(UNITS);
export const NAMES: readonly string[] = ['8244', '8245'].flatMap((chip) => KINDS.map((k) => `${chip}: ${k}`));

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

type Access = { line: number; dot: number; address: number; data: number; write: number };
export type Case = { pal: number; characters: number[]; accesses: Access[] };

export function cases(name: string): Case[] {
  const k = NAMES.indexOf(name);
  const pal = Number(k >= KINDS.length);
  const unit = UNITS[KINDS[k % KINDS.length]];
  const next = sequence((k + 1) * 0x9e3779b1);
  const [lines, dots] = [pal ? 313 : 263, pal ? 456 : 455];
  return Array.from({ length: CASES }, (): Case => {
    const characters = Array.from({ length: 512 }, () => next(256));
    const accesses: Access[] = [];
    const first = (address: number, data: number): void => { accesses.push({ line: 0, dot: 2 * accesses.length, address, data, write: 1 }); };
    const [left, top] = [20 + next(100), 20 + next(140)];
    const place = (at: number): void => {
      first(at, unit.near ? top + next(40) : next(240));
      first(at + 1, unit.near ? left + next(30) : next(180));
    };
    for (let n = 0; n < (unit.sprites ?? 0); n++) { place(4 * n); first(4 * n + 2, next(64)); }
    for (let n = 0; n < (unit.characters ?? 0); n++) { place(0x10 + 4 * n); first(0x12 + 4 * n, next(256)); first(0x13 + 4 * n, next(16)); }
    for (let n = 0; n < (unit.groups ?? 0); n++) {
      place(0x40 + 0x10 * n);
      for (let m = 0; m < 4; m++) { first(0x42 + 0x10 * n + 4 * m, next(256)); first(0x43 + 0x10 * n + 4 * m, next(16)); }
    }
    if (unit.sprites) for (let a = 0x80; a < 0xa0; a++) first(a, next(256));
    if (unit.grid) for (let a = 0xc0; a < 0xea; a++) if ((a & 15) < 9 + (a >> 5 & 1)) first(a, next(256));
    for (let a = 0xa7; a < 0xaa; a++) first(a, next(256));
    first(0xaa, next(256) | 0x80);
    first(0xa2, next(256));
    first(0xa3, next(128));
    first(0xa0, unit.on | (next(256) & unit.maybe));
    const used = new Set<number>();
    const later = (write: number, address: number, data: number): void => {
      const at = dots + next((lines - 1) * dots);
      if (used.has(at)) return;
      used.add(at);
      accesses.push({ line: Math.floor(at / dots), dot: at % dots, address, data, write });
    };
    for (let n = 0; n < 160; n++) later(0, next(5) ? 0xa1 + [0, 1, 1, 3, 4][next(5)] : next(256), 0);
    for (let n = 0; n < (unit.changes ?? 0); n++) {
      const which = next(8);
      if (which < 2) later(1, 0xa0, next(256));
      else if (which === 2) later(1, 0xa3, next(256));
      else if (which === 3) later(1, 0xa2, next(256));
      else if (which === 4) later(1, 0x80 + next(32), next(256));
      else later(1, next(256), next(256));
    }
    accesses.sort((a, b) => a.line - b.line || a.dot - b.dot);
    return { pal, characters, accesses };
  });
}

// A case as test/i8244-oracle.cpp reads it.
export function caseBytes(c: Case): number[] {
  const word = (v: number): number[] => [v & 0xff, v >> 8];
  return [c.pal, ...c.characters, ...word(c.accesses.length),
    ...c.accesses.flatMap((a) => [...word(a.line), ...word(a.dot), a.address, a.data, a.write])];
}

// The picture, a byte for half a dot; then, in the order of the beam, two bytes for each read (what it gave; the pins
// INTR in bit 0, VBL in 1 and HBL in 2) and one for each line (the sound's level at its half dot 400).
export const size = (c: Case): number => WIDE * HIGH + 2 * c.accesses.filter((a) => !a.write).length + (c.pal ? 313 : 263);

export function run(m: Executor, c: Case): Uint8Array {
  m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
  m.writeMemory(m.memSlot('characters'), Uint32Array.from(c.characters));
  m.writeMemory(m.memSlot('chip.r'), new Uint32Array(256));
  const out = new Uint8Array(size(c));
  let at = WIDE * HIGH;
  const [dout, level, irq, vblank, hblank] = ['dout', 'level', 'irq', 'vblank', 'hblank'].map((n) => m.signalSlot(`chip.${n}`));
  const set = (read: number, write: number): void => { m.setInput('read', BigInt(read)); m.setInput('write', BigInt(write)); };
  let left = 0;
  set(0, 0);
  for (let line = 0; line < (c.pal ? 313 : 263); line++) {
    for (let dot = 0; dot < (c.pal ? 456 : 455); dot++) {
      const a = c.accesses[left];
      const now = a !== undefined && a.line === line && a.dot === dot;
      if (now) {
        left++;
        m.setInput('address', BigInt(a.address));
        m.setInput('din', BigInt(a.data));
        set(1 - a.write, a.write);
      }
      m.settle();
      if (now && !a.write) {
        out[at++] = m.signalNumber(dout);
        out[at++] = m.signalNumber(irq) | (m.signalNumber(vblank) << 1) | (m.signalNumber(hblank) << 2);
      }
      if (dot === 400) out[at++] = m.signalNumber(level);
      m.clock();
      if (now) set(0, 0);
    }
  }
  const picture = new Uint32Array(WIDE * HIGH);
  m.copyMemory(m.memSlot('picture'), picture);
  out.set(picture);
  return out;
}

// What MAME gives for each unit of NAMES: the SHA-256 of its cases, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '8c7e3957bfaba640', '9e476a9077266f65', 'e2d3e779f18998e1', '33cbd3ca6d5dbfc8', 'c93dafb228f39a56', '767cf9f4a433d688',
  'e271c7f5a213d49b', '0aab7f0e65e28d3d', 'e1339aad1f5cc137', '00ebf035d95e6187', '3b443db9e487a2c5', 'ce4d41ddf5ec2cef',
  'd03c204f2ba90682', '6808be944938bc8a',
];

export function digest(parts: Uint8Array[]): string {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { all.set(p, at); return at + p.length; }, 0);
  return sha256(all).slice(0, 16);
}

export const i8244Mame: Check = {
  id: 'i8244-mame',
  machine: 'i8244',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const machines = ROOTS.map((root) => wasm(elaborate(sources, root)));
    const items = NAMES.map((name, k): ItemResult => {
      const ok = digest(cases(name).map((c) => run(machines[c.pal], c))) === MAME_SAW[k];
      return { id: name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it shows differs from what MAME\'s shows'] };
    });
    return { check: 'i8244-mame', unit: 'kind of picture', items };
  },
};
