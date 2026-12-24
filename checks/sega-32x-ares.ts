// The Sega 32X (machines/sega-32x, root sega_32x) against the whole Mega 32X of ares (https://github.com/ares-emulator/ares,
// ISC), at revision ARES_REVISION. The corpus is UGM's own: cartridges that this file builds (checks/asm68k.ts,
// checks/asmsh2.ts), under UGM's licence, each with a program for the 68000 and one for each SH-2, started by UGM's own
// start-up ROMs (checks/sega-32x-start-rom.ts).
//
// A run takes the last picture, the 68000's RAM and the SH-2s' (which have the programs' logs), the two frame buffers, the
// colours and the eight words that both sides share. Each run has the SHA-256 of those bytes as ares gives them, driven by
// test/genesis-ares-oracle.cpp; test/sega-32x-ares.test.ts compiles ares at that revision (fetched at test time, never
// stored here) and requires that it gives exactly these hashes. The check runs each run on the WebAssembly tier and requires
// the same bytes. The unit of the result is one run.
//
// The programs' results do not depend on how long anything takes, for ares gives each instruction of the SH-2s one clock:
// where they touch, they wait for each other. Nor do they depend on what unused bits of registers read, or on the few
// things that machines/sega-32x/unit.ugm says it does otherwise on purpose. The sound's level is not compared: of the
// sound, a run compares the queues and the interrupts.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { abs, Asm68k, d, imm, ind, post } from './asm68k.ts';
import { AsmSh2, type Size } from './asmsh2.ts';
import { command, control, range, register, SCENE, sequence, tables, transfer, words, type Next } from './genesis-ares.ts';
import { FILES as GENESIS } from './genesis-wiring.ts';
import { masterRom, OK, slaveRom, vectors } from './sega-32x-start-rom.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = [...GENESIS, 'machines/sega-32x/sega-32x.ugm', 'machines/sega-32x/unit.ugm', 'machines/sh2/sh2.ugm'];

export type Run = { name: string; rom: () => Uint8Array; frames: number; region?: 'PAL' };

// ----- a cartridge -----

const CODE = 0x20000; // where the SH-2s' program is in the cartridge
export const DATA = 0x40000; // and what a run's programs read
const BANK = 0x880000; // where the 68000 finds the cartridge
const LOG = 0xff0000;
const RAM = 0x06000000;
const LOGS = { first: 0x26020000, second: 0x26030000 };

export type Parts = {
  genesis: (a: Asm68k) => void; // the 68000's program: a2, a3 the video chip's ports, a4 A15100, a5 the log
  first?: (a: AsmSh2) => void; // the first SH-2's: r13 its log, GBR 20004000
  second?: (a: AsmSh2) => void;
  interrupts?: (a: AsmSh2) => void; // the handlers of both, named by `handlers`
  handlers?: Partial<Record<'first' | 'second', Record<number, string>>>; // by the vector's number
  data?: (rom: Uint8Array) => void;
  length?: number;
};

const VECTORS = 72;

export function cartridge(p: Parts): Uint8Array {
  const rom = new Uint8Array(p.length ?? 0x80000);
  const text = (s: string, n: number): number[] => [...s.padEnd(n)].map((c) => c.charCodeAt(0));

  // The SH-2s' program, in their RAM.
  const s = new AsmSh2(RAM);
  for (const who of ['first', 'second'] as const) for (let v = 0; v < VECTORS; v++) s.dcl(p.handlers?.[who]?.[v] ?? 'stopped');
  s.label('stopped').b('bra', 'stopped').op('nop');
  for (const [who, main, ok] of [['first', p.first, 0x20], ['second', p.second, 0x24]] as const) {
    s.label(who).set(LOGS[who], 13).label(`${who}:go`).loadGbr('l', ok).two('tst', 0, 0).b('bf', `${who}:go`);
    main?.(s);
    s.label(`${who}:end`).b('bra', `${who}:end`).op('nop').pool();
  }
  p.interrupts?.(s);
  s.pool();
  const program = s.bytes();
  if (program.length > DATA - CODE) throw new Error(`the program takes ${program.length} bytes`);
  rom.set(program, CODE);

  // The 68000's: what turns the unit on is in the RAM, because the cartridge then leaves its place.
  const a = new Asm68k(0);
  a.dcl(0xfffe00, 0x400);
  for (let v = 2; v < 64; v++) a.dcl(0x3f0);
  a.dcb([...text('SEGA 32X', 0x80), ...text('GM 00000000-00', 14), 0x32, 0x58, ...text('J', 16)]);
  a.org(0x1f0).dcb(text('JUE', 16));
  a.org(0x200);
  for (let v = 1; v < 64; v++) a.jmp(abs(BANK + 0x3f0));
  a.org(0x3c0).dcb(text('UGM', 16)).dcl(0, CODE, 0, (program.length + 3) & ~3, s.value('first'), s.value('second'), RAM, RAM + 4 * VECTORS);
  a.org(0x3f0).label('halt').b('ra', 'halt');
  a.org(0x400).move('w', imm(0x2700), d(0)).moveToSr(d(0)).lea(abs('on'), 0).lea(abs(0xff8000), 1);
  for (let k = 0; k < 8; k++) a.move('w', post(0), post(1));
  a.jmp(abs(0xff8000));
  a.label('on').move('w', imm(3), abs(0xa15100)).jmp(abs(BANK + 0x800)).nop();
  rom.set(a.bytes());
  const g = new Asm68k(BANK + 0x800);
  g.lea(abs(0xc00004), 2).lea(abs(0xc00000), 3).lea(abs(0xa15100), 4).lea(abs(LOG), 5);
  control(g, register(1, 4), register(12, 0x81), register(15, 2));
  g.label('m_ok').cmpi('l', OK.master, abs(0xa15120)).b('ne', 'm_ok').label('s_ok').cmpi('l', OK.slave, abs(0xa15124)).b('ne', 's_ok');
  g.move('w', abs(0xa15128), post(5));
  p.genesis(g);
  g.label('halt').b('ra', 'halt');
  const code = g.bytes();
  if (code.length > CODE - 0x800) throw new Error(`the 68000's program takes ${code.length} bytes`);
  rom.set(code, 0x800);
  p.data?.(rom);
  return rom;
}

// Lets both SH-2s begin.
const go = (a: Asm68k): void => { a.move('l', imm(0), abs(0xa15120)).move('l', imm(0), abs(0xa15124)); };

// A constant pool amid a program, jumped over.
let labels = 0;
export const over = (s: AsmSh2): void => { const l = `over${labels++}`; s.b('bra', l).op('nop').pool().label(l); };
// Many short steps, with pools between.
const steps = (s: AsmSh2, list: ((s: AsmSh2) => void)[]): void => list.forEach((f, k) => { f(s); if (k % 24 === 23) over(s); });

const write = (z: Size, at: number, v: number) => (s: AsmSh2): void => { s.set(at, 1).set(v, 0).store(z, 0, 1); };
// Reads and logs, of what is read the bits of `mask`.
const read = (z: Size, at: number, mask = 0xffffffff) => (s: AsmSh2): void => {
  s.set(at, 1).load(z, 1, 0);
  if (mask !== 0xffffffff) s.set(mask, 1).two('and', 1, 0);
  s.store('l', 0, 13).addi(4, 13);
};

// The sides wait for each other by a word that they share: `say` puts a number there, `hear` waits for it.
const TALK = 0x2e;
const say = (s: AsmSh2, v: number): void => { s.set(v, 0).storeGbr('w', TALK); };
const hear = (s: AsmSh2, v: number): void => { const l = `hear${labels++}`; s.set(v, 1).label(l).loadGbr('w', TALK).two('cmpeq', 0, 1).b('bf', l); };
const says = (a: Asm68k, v: number): void => { a.move('w', imm(v), abs(0xa1512e)); };
const hears = (a: Asm68k, v: number): void => { const l = `hears${labels++}`; a.label(l).cmpi('w', v, abs(0xa1512e)).b('ne', l); };

// The frame buffer can be reached: bit 1 of the register at 8A is 0.
const reachable = (s: AsmSh2): void => { const l = `reach${labels++}`; s.set(0x2000410a, 1).label(l).load('w', 1, 0).byte('tst', 2).b('bf', l); };
const reaches = (a: Asm68k): void => { const l = `reaches${labels++}`; a.label(l).move('w', abs(0xa1518a), d(0)).btst(1, d(0)).b('ne', l); };

// ----- the registers -----

// Of the registers that both sides have, the ones that keep what is written, with the bits compared.
const KEPT: [number, number][] = [[0x08, 0xff], [0x0a, 0xffff], [0x0c, 0xff], [0x0e, 0xffff], [0x10, 0xffff], ...range(7).map((k): [number, number] => [0x20 + 2 * k, 0xffff]), [0x30, 0x0f9f], [0x32, 0xffff]];
const PICTURE: [number, number][] = [[0x80, 0x80c3], [0x82, 1], [0x84, 0xff], [0x86, 0xffff]];

const registersByGenesis = (): Uint8Array => cartridge({
  genesis: (a) => {
    const next = sequence(11);
    a.move('b', abs(0xa10001), d(0)).andi('b', 0x20, d(0)).move('b', d(0), post(5)).move('b', imm(0), post(5));
    a.move('l', abs(0xa130ec), post(5));
    const places = [...KEPT.filter(([r]) => r !== 0x30), [0x04, 3], [0x1a, 1], [0x30, 0x0f], ...PICTURE] as [number, number][];
    for (let k = 0; k < 220; k++) {
      const [r, mask] = places[next(places.length)];
      const way = next(5);
      if (way < 2) a.move('w', imm(next(0x10000)), abs(0xa15100 + r));
      else if (way === 2 && r !== 0x10) a.move('b', imm(next(256)), abs(0xa15100 + r + next(2)));
      a.move('w', abs(0xa15100 + r), d(0)).andi('w', mask, d(0)).move('w', d(0), post(5));
    }
    for (let k = 0; k < 64; k++) a.move(k % 3 ? 'w' : 'b', imm(k % 3 ? next(0x10000) : next(256)), abs(0xa15200 + next(0x100) * 2 + (k % 3 ? 0 : next(2))));
    for (let k = 0; k < 256; k += 5) a.move('w', abs(0xa15200 + 2 * k), post(5));
    a.move('w', imm(0x8003), abs(0xa15100)).move('w', imm(0x1234), abs(0xa15200)).move('w', imm(0x4321), abs(0xa15186)); // the SH-2s' now
    a.move('w', abs(0xa15100), post(5)).move('w', imm(3), abs(0xa15100)).move('w', abs(0xa15200), post(5)).move('w', abs(0xa15186), post(5));
    a.move('w', imm(0x1357), abs(0x70)).move('w', imm(0x2468), abs(0x72)).move('b', imm(0x99), abs(0x71));
    for (let k = 0; k < 0x100; k += 4) a.move('l', abs(k), post(5));
  },
});

const registersBySh2 = (): Uint8Array => cartridge({
  genesis: (a) => { a.move('w', imm(0x8003), abs(0xa15100)); go(a); hears(a, 0x77); a.move('w', abs(0xa15100), post(5)); },
  first: (s) => {
    const next = sequence(12);
    const at = (r: number): number => 0x20004000 + (r >= 0x80 ? r + 0x80 : r);
    const places = [...KEPT.filter(([r]) => r >= 0x20), [0x00, 0x828f], [0x04, 0xff], ...PICTURE] as [number, number][];
    steps(s, range(200).flatMap(() => {
      const [r, mask] = places[next(places.length)];
      const way = next(6);
      const v = r === 0 ? 0x8000 | next(0x90) & 0x80 : next(0x10000);
      const out: ((s: AsmSh2) => void)[] = [];
      if (way < 3 || (r === 0 && way === 3)) out.push(write('w', at(r), v));
      else if (way === 3) out.push(write('b', at(r) + next(2), next(256)));
      else if (way === 4 && r >= 0x20 && r <= 0x28 && r % 4 === 0) out.push(write('l', at(r), next(0x7fffffff)));
      out.push(read('w', at(r), mask));
      return out;
    }));
    steps(s, range(64).map((k) => write((['b', 'w', 'l'] as const)[k % 3], 0x20004200 + (next(0x200) & [~0, ~1, ~3][k % 3]), next(0x7fffffff))));
    steps(s, range(128).map((k) => read(k % 2 ? 'l' : 'b', 0x20004200 + (k % 2 ? 4 * k : k * 3 & 0x1ff))));
    steps(s, [read('l', 0x20000000), read('l', 0x20000120), read('w', 0x20000004)]);
    say(s, 0x77);
  },
  second: (s) => { steps(s, [read('l', 0x20000000), read('l', 0x20000120), read('w', 0x20004000, 0x028f)]); },
});

// ----- the frame buffer -----

const PLACES = 0x400; // bytes of the frame buffer that the writes go to
const frameBySh2 = (): Uint8Array => cartridge({
  genesis: (a) => { a.move('w', imm(0x8003), abs(0xa15100)); go(a); },
  first: (s) => {
    const next = sequence(13);
    for (const buffer of [0, 1]) {
      steps(s, [write('w', 0x2000410a, buffer)]);
      reachable(s);
      steps(s, range(300).map(() => {
        const z = (['b', 'w', 'l'] as const)[next(3)];
        const v = next(4) === 0 ? 0 : range(4).reduce((x) => (x << 8) | (next(3) === 0 ? 0 : next(256)), 0);
        return write(z, 0x24000000 + next(2) * 0x20000 + next(2) * 0x40000 + (next(PLACES) & { b: ~0, w: ~1, l: ~3 }[z]), v);
      }));
      steps(s, range(40).map(() => read('l', 0x24000000 + next(2) * 0x20000 + (next(PLACES) & ~3))));
      steps(s, range(20).map(() => read('b', 0x24000000 + next(PLACES))));
      for (let k = 0; k < 14; k++) {
        steps(s, [write('w', 0x20004104, k === 0 ? 0 : k === 1 ? 255 : next(256)), write('w', 0x20004106, 0x1000 + next(0x4000)), write('w', 0x20004108, next(0x10000))]);
        reachable(s);
        steps(s, [read('w', 0x20004106)]);
        over(s);
      }
    }
    steps(s, [read('w', 0x2000410a, 1)]);
  },
});

const frameByGenesis = (): Uint8Array => cartridge({
  genesis: (a) => {
    const next = sequence(14);
    for (const buffer of [1, 0]) {
      a.move('w', imm(buffer), abs(0xa1518a));
      reaches(a);
      for (let k = 0; k < 300; k++) {
        const z = (['b', 'w', 'l'] as const)[next(3)];
        const v = next(4) === 0 ? 0 : range(4).reduce((x) => (x << 8) | (next(3) === 0 ? 0 : next(256)), 0) >>> 0;
        a.move(z, imm(v), abs(0x840000 + next(2) * 0x20000 + (next(PLACES) & (z === 'b' ? ~0 : ~1))));
      }
      for (let k = 0; k < 60; k++) a.move('w', abs(0x840000 + next(2) * 0x20000 + (next(PLACES) & ~1)), post(5));
      for (let k = 0; k < 8; k++) {
        a.move('w', imm(next(256)), abs(0xa15184)).move('w', imm(0x1000 + next(0x4000)), abs(0xa15186)).move('w', imm(next(0x10000)), abs(0xa15188));
        reaches(a);
        a.move('w', abs(0xa15186), post(5));
      }
    }
    a.move('w', imm(0x8003), abs(0xa15100)).move('w', imm(0x5555), abs(0x840010)).move('w', imm(3), abs(0xa15100)).move('w', abs(0x840010), post(5));
  },
});

// ----- the picture -----

type Picture = { kind: 0 | 1 | 2 | 3; front?: 0 | 1; shift?: 0 | 1; tall?: 1; regs?: Record<number, number>; own?: 'none' };

// The Genesis's picture, as checks/genesis-ares.ts makes them, with the 32X's over it: every line starts at a word of the
// sequence's, and the words it has are of the sequence.
const picture = (seed: number, p: Picture) => (): Uint8Array => {
  const next = sequence(seed);
  const regs = { ...SCENE, 1: 0x44 | (p.tall ? 8 : 0), ...p.regs };
  const t = tables(next, regs);
  const lines = p.tall ? 240 : 224;
  const frame = new Uint16Array(0x10000);
  for (let k = 0; k < 0x10000; k++) frame[k] = p.kind === 3 ? (next(next(4) === 0 ? 90 : 12) << 8) | next(256) : next(5) === 0 ? 0 : next(0x10000);
  for (let y = 0; y < 256; y++) frame[y] = 0x100 + next(0xfeff);
  const colours = range(256).map(() => next(0x10000));
  return cartridge({
    length: 0x100000,
    genesis: (a) => {
      // VRAM by transfers out of the cartridge, whose place for the video chip is that of the 68000.
      transfer(a, BANK + DATA, 0x8000, command(1, 0));
      transfer(a, BANK + DATA + 0x10000, 64, command(3, 0));
      transfer(a, BANK + DATA + 0x10080, 40, command(5, 0));
      for (const [r, v] of Object.entries(regs)) control(a, register(Number(r), v));
      if (p.own === 'none') return;
      a.move('w', imm(0x8003), abs(0xa15100));
      go(a);
    },
    first: (s) => {
      const copy = (from: number, to: number, longs: number): void => {
        const l = `copy${labels++}`;
        s.set(from, 1).set(to, 2).set(longs, 3).label(l).loadPost('l', 1, 0).store('l', 0, 2).one('dt', 3).b('bfs', l).addi(4, 2);
      };
      copy(0x02000000 + DATA + 0x20000, 0x24000000, 0x8000);
      copy(0x02000000 + DATA + 0x10100, 0x20004200, 0x80);
      over(s);
      steps(s, [write('w', 0x20004102, p.shift ?? 0), write('w', 0x20004100, p.kind | (p.tall ? 0x40 : 0) | ((p.front ?? 0) << 7)), write('w', 0x2000410a, 1)]);
      // Which buffer is shown changes with the picture on, in the vertical blanking.
      reachable(s);
      steps(s, [read('w', 0x2000410a, 1)]);
      void lines;
    },
    data: (rom) => {
      words(DATA, t.vram, rom);
      words(DATA + 0x10000, t.colours, rom);
      words(DATA + 0x10080, t.scrolls, rom);
      words(DATA + 0x10100, colours, rom);
      words(DATA + 0x20000, frame, rom);
    },
  });
};

// ----- the cartridge -----

const filled = (rom: Uint8Array): void => { for (let at = DATA; at < rom.length; at += 0x1000) words(at, [at >> 12, ~(at >> 12) & 0xffff], rom); const next = sequence(15); words(DATA + 0x100, range(0x1000).map(() => next(0x10000)), rom); };

const banks = (): Uint8Array => cartridge({
  length: 0x400000, data: filled,
  genesis: (a) => {
    const next = sequence(16);
    for (let k = 0; k < 40; k++) {
      const bank = next(4);
      a.move('w', imm(bank), abs(0xa15104)).move('l', abs(0x900000 + (bank === 0 ? 0x40000 : 0) + next(192) * 0x1000), post(5));
      a.move('l', abs(BANK + DATA + next(64) * 0x1000), post(5));
    }
    // The cartridge in its own place, for the video chip's transfer; the vectors stay.
    a.lea(abs('there'), 0).lea(abs(0xff9000), 1);
    for (let k = 0; k < 64; k++) a.move('w', post(0), post(1));
    a.jmp(abs(0xff9000));
    a.label('there').move('w', imm(1), abs(0xa15106));
    a.move('l', abs(DATA), post(5)).move('l', abs(0x200000), post(5)).move('l', abs(4), post(5));
    transfer(a, DATA + 0x100, 0x100, command(1, 0));
    a.move('w', imm(0), abs(0xa15106)).jmp(abs('back'));
    a.label('back').move('l', imm(command(0, 0)), ind(2));
    for (let k = 0; k < 0x80; k++) a.move('l', ind(3), post(5));
    go(a);
  },
  // The SH-2s add up the cartridge's words, one by way of the cache and one not.
  first: (s) => {
    s.set(1, 0).set(0xfffffe92, 1).store('b', 0, 1);
    s.set(0x02000000 + DATA, 1).set(0x4000, 2).movi(0, 3).label('sum').loadPost('l', 1, 0).two('add', 0, 3).one('rotl', 3).one('dt', 2).b('bf', 'sum').store('l', 3, 13).addi(4, 13);
    steps(s, range(40).map((k) => read('l', 0x02000000 + 0x100000 * (k % 4) + 0x1000 * (k + 64))));
  },
  second: (s) => { s.set(0x22000000 + DATA, 1).set(0x4000, 2).movi(0, 3).label('sum2').loadPost('w', 1, 0).two('add', 0, 3).one('rotl', 3).one('dt', 2).b('bf', 'sum2').store('l', 3, 13); },
});

// ----- words from the 68000 to the SH-2s, by the queue -----

const QUEUED = 0x200;
const queue = (way: 'dma' | 'processor') => (): Uint8Array => cartridge({
  data: filled,
  genesis: (a) => {
    a.move('l', imm(0x00123456), abs(0xa15108)).move('l', imm(0x00654321), abs(0xa1510c));
    go(a);
    for (let turn = 0; turn < 3; turn++) {
      hears(a, 1);
      a.move('w', imm(QUEUED), abs(0xa15110)).move('w', imm(4), abs(0xa15106));
      says(a, 2);
      a.lea(abs(BANK + DATA + 0x100 + 0x400 * turn), 0).lea(abs(0xa15112), 1).move('w', imm(QUEUED / 4 - 1), d(7));
      a.label(`four${turn}`);
      for (let k = 0; k < 4; k++) a.label(`full${turn}${k}`).btst(7, abs(0xa15107)).b('ne', `full${turn}${k}`).move('w', post(0), ind(1));
      a.db('f', 7, `four${turn}`);
      a.move('w', abs(0xa15110), post(5)).move('w', abs(0xa15106), d(0)).andi('w', 7, d(0)).move('w', d(0), post(5));
      hears(a, 3);
      a.move('w', imm(0), abs(0xa15106));
      says(a, 4);
    }
  },
  first: (s) => {
    for (let turn = 0; turn < 3; turn++) {
      const to = 0x06010000 + turn * 0x1000;
      if (way === 'dma') {
        steps(s, [
          write('l', 0xffffff8c, 0), write('l', 0xffffff80, 0x20004012), write('l', 0xffffff84, to), write('l', 0xffffff88, QUEUED), write('b', 0xfffffe71, 0),
          read('l', 0xffffff8c, 3), write('l', 0xffffff8c, 0x44e1), write('l', 0xffffffb0, 1),
        ]);
      }
      say(s, 1);
      hear(s, 2);
      if (way === 'dma') s.set(0xffffff8c, 2).label(`done${turn}`).load('l', 2, 0).byte('tst', 2).b('bt', `done${turn}`);
      else {
        s.set(to, 3).set(QUEUED, 4).label(`word${turn}`).loadGbr('w', 0x06).set(0x4000, 1).two('tst', 0, 1).b('bf', `word${turn}`);
        s.loadGbr('w', 0x12).store('w', 0, 3).one('dt', 4).b('bfs', `word${turn}`).addi(2, 3);
      }
      steps(s, [read('w', 0x20004006, 0xc000), read('l', 0x20004008, 0x00ffffff), read('l', 0x2000400c, 0x00ffffff)]);
      say(s, 3);
      hear(s, 4);
      over(s);
    }
  },
});

// ----- the interrupts -----

const HEARD = { first: 0x2603f000, second: 0x2603f100 }; // the handlers' counts, by the vector

// A handler counts its interrupt, clears it, and once it has come `most` times lets it through no more.
const counts = (s: AsmSh2, who: 'first' | 'second', v: number, clears: number, most: number, more?: (s: AsmSh2) => void): void => {
  s.label(`${who}${v}`);
  for (const r of [0, 1, 2]) s.storePre('l', r, 15);
  s.set(0x20004000, 1).movi(0, 0).storeAt('w', clears - 0x10, 1).set(0x20004000 + clears, 1).store('w', 0, 1);
  s.set(HEARD[who] + 4 * v, 1).load('l', 1, 0).addi(1, 0).store('l', 0, 1);
  s.set(most, 2).two('cmpeq', 0, 2).b('bf', `${who}${v}more`);
  s.set(0x20004001, 1).load('b', 1, 0).byte('and', 0xff & ~{ 0x16: 8, 0x18: 4, 0x1a: 2, 0x1c: 1 }[clears]!).store('b', 0, 1);
  s.label(`${who}${v}more`);
  more?.(s);
  for (const r of [2, 1, 0]) s.loadPost('l', 15, r);
  s.op('rte').op('nop').pool();
};
const allow = (s: AsmSh2, mask: number): void => { steps(s, [write('w', 0x20004000, 0x8000 | mask)]); s.set(0, 0).one('ldcSr', 0); };
const until = (s: AsmSh2, at: number, v: number): void => { const l = `until${labels++}`; s.set(at, 1).set(v, 2).label(l).load('l', 1, 0).two('cmpeq', 0, 2).b('bf', l); };

const NUMBERS = { v: 70, h: 69, cmd: 68, pwm: 67 };
const interruptsOfPicture = (): Uint8Array => cartridge({
  genesis: (a) => { a.move('w', imm(0x8003), abs(0xa15100)); control(a, register(1, 0x44)); go(a); },
  handlers: { first: { [NUMBERS.v]: 'first70', [NUMBERS.h]: 'first69' }, second: { [NUMBERS.v]: 'second70', [NUMBERS.h]: 'second69' } },
  first: (s) => { steps(s, [write('w', 0x20004004, 9)]); allow(s, 0xc); until(s, HEARD.first + 4 * NUMBERS.v, 5); until(s, HEARD.first + 4 * NUMBERS.h, 60); },
  second: (s) => { allow(s, 8); until(s, HEARD.second + 4 * NUMBERS.v, 3); allow(s, 4); until(s, HEARD.second + 4 * NUMBERS.h, 33); },
  interrupts: (s) => {
    counts(s, 'first', NUMBERS.v, 0x16, 5);
    counts(s, 'first', NUMBERS.h, 0x18, 60);
    counts(s, 'second', NUMBERS.v, 0x16, 3);
    counts(s, 'second', NUMBERS.h, 0x18, 33);
  },
});

const interruptsOfGenesis = (): Uint8Array => cartridge({
  genesis: (a) => {
    go(a);
    for (let k = 1; k <= 12; k++) {
      const who = [1, 2, 3][k % 3];
      hears(a, 0x100 + k);
      a.move('w', imm(who), abs(0xa15102)).label(`taken${k}`).move('w', abs(0xa15102), d(0)).andi('w', 3, d(0)).b('ne', `taken${k}`).move('w', imm(k), post(5));
      says(a, 0x200 + k);
    }
  },
  handlers: { first: { [NUMBERS.cmd]: 'first68' }, second: { [NUMBERS.cmd]: 'second68' } },
  first: (s) => { allow(s, 2); for (let k = 1; k <= 12; k++) { say(s, 0x100 + k); hear(s, 0x200 + k); if (k % 6 === 0) over(s); } },
  second: (s) => { allow(s, 2); s.set(HEARD.second + 4 * NUMBERS.cmd, 5); until(s, HEARD.second + 4 * NUMBERS.cmd, 8); },
  interrupts: (s) => { counts(s, 'first', NUMBERS.cmd, 0x1a, 1000); counts(s, 'second', NUMBERS.cmd, 0x1a, 1000); },
});

// ----- the sound -----

const sound = (): Uint8Array => cartridge({
  genesis: (a) => { a.move('w', imm(5), abs(0xa15130)); go(a); },
  handlers: { first: { [NUMBERS.pwm]: 'first67' }, second: { [NUMBERS.pwm]: 'second67' } },
  first: (s) => {
    // The queues with nothing taken from them, then the interrupts of each second sample.
    steps(s, [write('w', 0x20004030, 0), write('w', 0x20004032, 1047)]);
    steps(s, range(6).flatMap((k) => [read('w', 0x20004034, 0xc000), read('w', 0x20004036, 0xc000), read('w', 0x20004038, 0xc000), write('w', [0x20004034, 0x20004036, 0x20004038][(k * 2) % 3], 100 * k)]));
    steps(s, [write('w', 0x20004030, 0x0205)]);
    allow(s, 1);
    until(s, HEARD.first + 4 * NUMBERS.pwm, 200);
  },
  second: (s) => { allow(s, 1); until(s, HEARD.second + 4 * NUMBERS.pwm, 70); },
  interrupts: (s) => {
    counts(s, 'first', NUMBERS.pwm, 0x1c, 200, (t) => t.set(0x20004038, 1).store('w', 0, 1));
    counts(s, 'second', NUMBERS.pwm, 0x1c, 70);
  },
});

// Samples moved by channel 1 of the first SH-2's DMA, each when the sound asks.
const soundByDma = (): Uint8Array => cartridge({
  data: filled,
  genesis: (a) => { go(a); },
  first: (s) => {
    steps(s, [
      write('w', 0x20004032, 500), write('l', 0xffffff9c, 0), write('l', 0xffffff90, 0x02000000 + DATA + 0x100), write('l', 0xffffff94, 0x20004034), write('l', 0xffffff98, 300),
      write('b', 0xfffffe72, 0), read('l', 0xffffff9c, 3), write('l', 0xffffff9c, 0x18e1), write('l', 0xffffffb0, 1), write('w', 0x20004030, 0x0185),
    ]);
    s.set(0xffffff9c, 2).label('done').load('l', 2, 0).byte('tst', 2).b('bt', 'done');
    steps(s, [read('l', 0xffffff90), read('l', 0xffffff94), read('l', 0xffffff98)]);
  },
});

// ----- the two SH-2s together -----

// Each adds to one number many times, behind a lock that TAS.B takes; and they send each other bytes on their serial line.
const LOCK = 0x26038000;
const together = (s: AsmSh2, who: string, times: number): void => {
  s.set(LOCK, 8).set(LOCK + 4, 9).set(times, 10);
  s.label(`${who}lock`).one('tas', 8).b('bf', `${who}lock`).load('l', 9, 0).addi(3, 0).store('l', 0, 9).movi(0, 0).store('b', 0, 8).one('dt', 10).b('bf', `${who}lock`);
};
const both = (): Uint8Array => cartridge({
  genesis: (a) => { go(a); for (let k = 0; k < 200; k++) a.move('w', imm(k * 77), abs(0xa1512a)); hears(a, 9); a.move('w', abs(0xa1512a), post(5)); },
  first: (s) => {
    together(s, 'first', 3000);
    over(s);
    until(s, LOCK + 4, 3 * 7000);
    say(s, 9);
  },
  second: (s) => together(s, 'second', 4000),
});

// ----- the runs -----

const show = (name: string, seed: number, p: Picture, more: Partial<Run> = {}): Run => ({ name, rom: picture(seed, p), frames: 34, ...more });

export const RUNS: Run[] = [
  { name: 'the registers and colours, by the 68000, and the vectors', rom: registersByGenesis, frames: 16 },
  { name: 'the registers and colours, by the SH-2s, and their start-up ROMs', rom: registersBySh2, frames: 16 },
  { name: 'the frame buffers and fills, by an SH-2', rom: frameBySh2, frames: 20 },
  { name: 'the frame buffers and fills, by the 68000', rom: frameByGenesis, frames: 20 },
  show('a picture of numbers of colours', 41, { kind: 1 }),
  show('a picture of numbers of colours, one dot further, in front', 42, { kind: 1, shift: 1, front: 1 }),
  show('a picture of colours', 43, { kind: 2 }),
  show('a picture of colours, in front', 44, { kind: 2, front: 1 }),
  show('a picture of runs of dots', 45, { kind: 3 }),
  show('a picture of runs of dots, in front, over shadow and highlight', 46, { kind: 3, front: 1, regs: { 12: 0x89 } }),
  show('the Genesis\'s picture alone', 47, { kind: 0 }),
  show('a picture of colours over the Genesis\'s turned off', 48, { kind: 2, regs: { 1: 0x04, 7: 0x2a } }),
  show('50 Hz, a picture of 240 lines of numbers of colours', 49, { kind: 1, tall: 1 }, { region: 'PAL' }),
  show('50 Hz, a picture of 224 lines of runs of dots', 50, { kind: 3 }, { region: 'PAL' }),
  { name: 'the cartridge\'s banks, its own place, and the SH-2s\' reads of it', rom: banks, frames: 30 },
  { name: 'words from the 68000 by the queue and an SH-2\'s DMA', rom: queue('dma'), frames: 20 },
  { name: 'words from the 68000 by the queue and an SH-2\'s reads', rom: queue('processor'), frames: 20 },
  { name: 'the interrupts of the vertical blanking and the lines', rom: interruptsOfPicture, frames: 24 },
  { name: 'the interrupts that the 68000 makes', rom: interruptsOfGenesis, frames: 16 },
  { name: 'the queues and interrupts of the sound', rom: sound, frames: 20 },
  { name: 'samples of the sound by an SH-2\'s DMA', rom: soundByDma, frames: 20 },
  { name: 'both SH-2s at one number, behind a lock', rom: both, frames: 20 },
];

// The SHA-256 of ares's bytes for each run, in the order of RUNS.
export const ARES_SAW: string[] = [
  '6e93d87cb3339434a7531055b6ffc69c5c9392309173a398b47af062443d61d2',
  'd834bb79e0d0e508fcb94b1a0a262d7e52fb814dbbcd60f434acf8d694d6e054',
  'c512b33b309e28e46525cb8118d8b13d7a24333ab481a6c4c4322dd757da9d93',
  'c1ffa78dd9a44cc20406970ba027301834fa1568ddd4f7885df2c0a09318450b',
  'd0d699bd8863268bff7baebd143f3b9c6cdb2a9462ae46f836d729592b4fb3b1',
  'bf35f99b3f930be6a776a6dfba2f74f21aacc33e5cd3667d16c8ee3d79466a53',
  'dec89adfcfb42e7969482a3d9c1d1422a87a7abf2d0ccea4795ffc0efcc1d679',
  '9b0b0923a2d94cf5f16b157c9cb5aa62b08d82a9ac6bbc600e7f14a8f2fa524f',
  'a5f535c3d70dba07e09eb19c681e116efc7dfb61141dbbb20f30faa93d80d165',
  'afb197e71719d00d1128d47973bfcc04523e8227d1245e64e689fe8a2a705439',
  'eb13a8e1f69094c2642a7cff4b43600ebc840535ed07060fcda6d40678e6c4db',
  '84e16e06061340aa044aaeadeef282fec840369e067a9215db8717824f861602',
  '3a75efea0e940a0d48d0dc5ffec8ab30ed0b631abc00bedb891c639c503e1734',
  'eaf60f8c01430519a1ec28782a46ec64c93d843eec4cdec9c33adfc5f4d17d40',
  'ea4a03e9843653d59f7c8ea8ce1c3b614e3558b5addea53ce692117460b288a1',
  '69581a4638893d3b868c1c31300ac8295eaa67a778ce7a20327988c723c502f9',
  '3222b82150b5f0d833448becc10827512314b845fd4a857d3fe08ddadf509d36',
  '4104214afade7ec7be0289d4eb91346399018a90e91f377cba492eaa79093b82',
  '433f7e388eaba55324d9ec9ff183967a18efefa82086bf6019c7013b91fee3c3',
  '0a845d8379edfe7667f1a787771fdd0bd8f3e86a46aa8b62b7e6250df63f7bd5',
  '8a2264402a0aae7eac808d992617613219a0efe628edc3103511f8e4a246c5de',
  '1da6f4f1b777e917c6941896ca5b44517be4ba014b59b6d448ef7a2d17536915',
];

// ----- what a run compares, as test/genesis-ares-oracle.cpp writes it -----

const FRAME = 400000; // more ticks than a frame has

export const rootOf = (run: Run): string => `sega_32x(PAL = ${run.region === 'PAL' ? 1 : 0})`;

export function saw(design: ReturnType<typeof elaborate>, run: Run): Uint8Array {
  const s = new Session(design, wasm);
  s.load('cartridge', run.rom());
  s.load('vectors', vectors());
  s.load('master_rom', masterRom());
  s.load('slave_rom', slaveRom());
  let shown = s.run(FRAME, { untilFrame: true }).frames[0];
  for (let k = 1; k < run.frames; k++) shown = s.run(FRAME, { untilFrame: true }).frames[0];
  const memory = (path: string): Uint32Array => {
    const slot = s.machine.memSlot(path);
    const cells = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    return cells;
  };
  const long = (v: Uint32Array): number[] => Array.from(v).flatMap((x) => [x >>> 24, (x >> 16) & 0xff, (x >> 8) & 0xff, x & 0xff]);
  const half = (v: Uint32Array): number[] => Array.from(v).flatMap((x) => [x >> 8, x & 0xff]);
  const picture = [shown.width & 0xff, shown.width >> 8, shown.height & 0xff, shown.height >> 8];
  for (let k = 0; k < shown.width * shown.height * 4; k += 4) picture.push(shown.rgba[k], shown.rgba[k + 1], shown.rgba[k + 2]);
  return withoutStacks(Uint8Array.from([
    picture, Array.from(memory('board.ram')), long(memory('unit.sdram')), long(memory('unit.dram')), half(memory('unit.colours')), half(memory('unit.comm')),
  ].flat()));
}

// The SH-2s' stacks have the addresses at which interrupts came: they are not compared.
export function withoutStacks(bytes: Uint8Array): Uint8Array {
  const out = bytes.slice();
  const ram = bytes.length - 16 - 512 - 0x40000 - 0x40000;
  for (const top of [0x40000, 0x3f800]) out.fill(0, ram + top - 0x80, ram + top);
  return out;
}

export const sega32xAres: Check = {
  id: 'sega-32x-ares',
  machine: 'sega-32x',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const designs = new Map([...new Set(RUNS.map(rootOf))].map((root) => [root, elaborate(sources, root)]));
    const items: ItemResult[] = [];
    for (const [k, run] of RUNS.entries()) {
      const ok = sha256(saw(designs.get(rootOf(run))!, run)) === ARES_SAW[k];
      items.push({ id: run.name, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the picture or the memories differ from ares\'s'] });
    }
    return { check: this.id, unit: 'run', items };
  },
};
