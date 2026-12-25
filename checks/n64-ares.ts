// The Nintendo 64 (machines/n64, root n64) against the whole Nintendo 64 of ares (https://github.com/ares-emulator/ares, ISC), at
// revision ARES_REVISION. The corpus is UGM's own: cartridges that this file builds (checks/asmmips.ts), under UGM's licence, which
// UGM's own start-up program (checks/n64-start-rom.ts) starts in both.
//
// Each run's program logs what it finds, in two places. The first log must be equal word for word: it holds what
// does not depend on how long anything takes, for ares counts the waits of the processor in its own way. The run has the
// SHA-256 of that log as ares gives it, driven by test/n64-ares-oracle.cpp; test/n64-ares.test.ts compiles ares at that revision
// (fetched at test time, never stored here) and requires that it gives exactly these hashes. The second holds times,
// in clocks of the processor's counter (46.875 MHz): it must be equal to ares's within 1 % and 60 clocks, about a
// microsecond, since a part of UGM's console answers the processor once in 0.5 microseconds. The unit of the result is one run.
//
// What the drawing chip and the picture's output do is not in these runs; checks/rdp-ares.ts and checks/n64-picture-ares.ts have
// them.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import type { Design } from '../src/ir.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { AsmMips, COP0, R } from './asmmips.ts';
import { range } from './genesis-ares.ts';
import { startRom } from './n64-start-rom.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = ['n64/n64', 'n64/video', 'n64/sound', 'n64/cartridge', 'n64/serial', 'vr4300/vr4300', 'rcp/rsp', 'rcp/rdp'].map((name) => `machines/${name}.ugm`);

const { zero, at, v0, v1, a0, a1, a2, a3, t0, t1, t2, t3, t4, t5, t6, t7, s0, s1, s2, s3, k0, k1, gp, fp, ra } = R;

export type Run = {
  name: string;
  rom: () => Uint8Array;
  pal?: boolean;
  eeprom?: 512 | 2048;
  save?: 'ram' | 'flash';
  pads?: number[]; // the buttons that the four pads hold, as the first two bytes that a pad sends. No stick is pushed
  order?: (rom: Uint8Array) => Uint8Array; // UGM alone gets the file so
};

export const LOG = 0x200000; // 64 KiB, uncached
export const TIMES = 0x210000; // 4 KiB
export const DONE = 0x21fffc;
export const LOGGED = 0x4000; // words
export const TIMED = 64;
const ENTRY = 0x80000400;
const DATA = 0x20000; // bytes of a pattern in the cartridge, from there on

const SP = 0xa4040000;
const MI = 0xa4300000;
const VI = 0xa4400000;
const AI = 0xa4500000;
const PI = 0xa4600000;
const SI = 0xa4800000;
const CART = 0xb0000000;
const SAVE = 0xa8000000;

export const pattern = (k: number): number => { let x = Math.imul(k + 1, 0x9e3779b1); x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); return ((x ^ (x >>> 13)) >>> 0) & 0xff; };

export class Program extends AsmMips {
  private made = 0;
  name(): string { return `made${this.made++}`; }
  write(address: number, v: number): this { return this.li(t0, address).li(t1, v).mem('sw', t1, 0, t0); }
  log(r: number): this { return this.mem('sw', r, 0, fp).imm('addiu', fp, fp, 4); }
  time(r: number): this { return this.mem('sw', r, 0, gp).imm('addiu', gp, gp, 4); }
  read(address: number, mask = 0xffffffff): this {
    this.li(t0, address).mem('lw', t1, 0, t0);
    if (mask !== 0xffffffff) this.li(t0, mask).op('and', t1, t1, t0);
    return this.log(t1);
  }
  // Until the bits of `mask` are 0 in the word at `address` (or, with `set`, are not).
  until(address: number, mask: number, set = false): this {
    const l = this.name();
    return this.li(t0, address).li(t2, mask).label(l).mem('lw', t1, 0, t0).op('and', t1, t1, t2).b(set ? 'beq' : 'bne', t1, zero, l).nop();
  }
  // How long until then.
  timed(address: number, mask: number, set = false): this { return this.mfc0(s3, COP0.count).until(address, mask, set).mfc0(t3, COP0.count).op('subu', t3, t3, s3).time(t3); }
  wait(clocks: number): this {
    const l = this.name();
    return this.mfc0(t0, COP0.count).li(t1, clocks).label(l).mfc0(t2, COP0.count).op('subu', t2, t2, t0).op('sltu', t2, t2, t1).b('bne', t2, zero, l).nop();
  }
  copyToLog(address: number, words: number): this {
    const l = this.name();
    return this.li(t0, address).li(t1, words).label(l).mem('lw', t2, 0, t0).imm('addiu', t0, t0, 4).imm('addiu', t1, t1, -1).log(t2).b('bne', t1, zero, l).nop();
  }
  fill(address: number, words: number, v: number): this {
    const l = this.name();
    return this.li(t0, address).li(t1, words).li(t2, v).label(l).mem('sw', t2, 0, t0).imm('addiu', t1, t1, -1).b('bne', t1, zero, l).imm('addiu', t0, t0, 4);
  }
  // The interface of the cartridge moves `bytes`.
  transfer(ram: number, bus: number, bytes: number, out = false): this { return this.write(PI, ram).write(PI + 4, bus).write(PI + (out ? 8 : 12), bytes - 1); }
  // Calls from the coprocessor: every one is logged and answered by `handlers`.
  calls(mask: number): this { return this.write(MI + 12, 0x555).write(MI + 12, mask).li(t0, 0x34000401).mtc0(t0, COP0.status).nop().nop(); }
}

function cartridge(program: (a: Program) => void): Uint8Array {
  const a = new Program(ENTRY);
  a.li(fp, 0xa0000000 + LOG).li(gp, 0xa0000000 + TIMES).b('beq', zero, zero, 'main').nop();
  // An interrupt: which parts call, and each is answered.
  a.label('called').li(k0, 0xa0000100).mem('sw', t0, 0, k0).mem('sw', t1, 4, k0);
  a.li(k1, MI).mem('lw', t0, 8, k1).li(k1, 0xffff007c).mfc0(t1, COP0.cause).op('and', t1, t1, k1).log(t1).log(t0);
  for (const [bit, address, v] of [[0, SP + 0x10, 8], [1, SI + 0x18, 0], [2, AI + 12, 0], [3, VI + 16, 0], [4, PI + 16, 2], [5, MI, 0x800]]) {
    a.imm('andi', t1, t0, 1 << bit).b('beq', t1, zero, `not${bit}`).nop().li(k1, address).li(t1, v).mem('sw', t1, 0, k1).label(`not${bit}`);
  }
  a.mem('lw', t1, 4, k0).mem('lw', t0, 8, k0).imm('addiu', t0, t0, 1).mem('sw', t0, 8, k0).mem('lw', t0, 0, k0).eret();
  a.label('main');
  // The handler's place in the memory, by a jump there.
  a.li(t1, 'called').shift('sll', t1, t1, 4).shift('srl', t1, t1, 6).li(t2, 0x08000000).op('or', t1, t1, t2).li(t0, 0xa0000180).mem('sw', t1, 0, t0).mem('sw', zero, 4, t0);
  a.write(0xa0000108, 0);
  program(a);
  a.write(0xa0000000 + DONE, 0x55474d21).label('end').b('beq', zero, zero, 'end').nop();
  const code = a.bytes();
  const rom = new Uint8Array(0x110000).map((_, k) => (k >= DATA ? pattern(k) : 0));
  if (code.length > DATA - 0x1000) throw new Error(`the program takes ${code.length} bytes`);
  const view = new DataView(rom.buffer);
  view.setUint32(0, 0x80371240);
  view.setUint32(8, ENTRY);
  rom.set(code, 0x1000);
  return rom;
}
// Waits until `n` calls have been answered.
const answered = (a: Program, n: number): Program => { const l = a.name(); return a.li(t0, 0xa0000108).li(t1, n).label(l).mem('lw', t2, 0, t0).b('bne', t2, t1, l).nop(); };

// ----- the runs -----

const MOVES: [ram: number, bus: number, bytes: number][] = [
  ...range(17).map((k): [number, number, number] => [0x300000, 0x20000, k + 1]),
  ...range(8).map((k): [number, number, number] => [0x300000 + k, 0x20100, 64]),
  ...range(8).map((k): [number, number, number] => [0x300000 + 2 * k, 0x20202, 120 + k]),
  ...[126, 127, 128, 129, 130, 136, 255, 256, 257, 300, 1000].map((n): [number, number, number] => [0x300002, 0x20ffe, n]),
  ...[0x7f0, 0x7f8, 0x7fa, 0x7fc, 0x7fe].flatMap((at): [number, number, number][] => [[0x300000 + at, 0x21000, 40], [0x300000 + at, 0x21000, 200]]),
];

const joybus = (a: Program, message: number[], mask = 0xff): Program => {
  const bytes = [...message, ...range(64 - message.length).map(() => 0)];
  bytes[63] = 1;
  range(16).forEach((k) => a.write(0xa0310000 + 4 * k, ((bytes[4 * k] << 24) | (bytes[4 * k + 1] << 16) | (bytes[4 * k + 2] << 8) | bytes[4 * k + 3]) >>> 0));
  a.write(SI, 0x310000).write(SI + 16, 0x1fc007c0).until(SI + 0x18, 3).write(SI + 0x18, 0);
  a.write(SI, 0x310100).write(SI + 4, 0x1fc007c0).until(SI + 0x18, 3).write(SI + 0x18, 0);
  return mask === 0 ? a : a.copyToLog(0xa0310100, 16);
};
// The sums that guard the messages to a Controller Pak.
export const addressSum = (address: number): number => { let c = 0; for (let k = 15; k >= 0; k--) { const x = c & 0x10 ? 0x15 : 0; c = (((c << 1) | ((address >> k) & 1)) & 0x1f) ^ x; } return c; };
const pakRead = (address: number, sum = addressSum(address)): number[] => [3, 33, 2, address >> 8, (address & 0xe0) | sum, ...range(33).map(() => 0xff), 0xfe];
const pakWrite = (address: number, data: number[], sum = addressSum(address)): number[] => [3 + data.length, 1, 3, address >> 8, (address & 0xe0) | sum, ...data, 0xff, 0xfe];

export const RUNS: Run[] = [
  {
    name: 'what the start-up leaves, and the registers of the coprocessor',
    rom: () => cartridge((a) => {
      a.copyToLog(0xa0000300, 7);
      for (const k of range(4)) a.read(MI + 4 * k);
      for (const v of [0x7f, 0x80 | 0x15, 0x2a, 0x200, 0x1000, 0x2000, 0x3000, 0x880]) a.write(MI, v).read(MI);
      for (const v of range(12).map((k) => 1 << k)) a.write(MI + 12, v).read(MI + 12);
      a.write(MI + 12, 0xaaa).read(MI + 12).write(MI + 12, 0x555).read(MI + 12);
      for (const k of range(8)) a.read(0xa4700000 + 4 * k).write(0xa4700000 + 4 * k, 0x01234567 * (k + 1)).read(0xa4700000 + 4 * k);
      // Bytes and halves of a register.
      a.li(t0, MI).mem('lb', t1, 5, t0).log(t1).mem('lhu', t1, 6, t0).log(t1).mem('lh', t1, 4, t0).log(t1).mem('lbu', t1, 7, t0).log(t1);
    }),
  },
  {
    name: 'calls of the processor by each part, and what answers them',
    rom: () => cartridge((a) => {
      a.calls(0xaaa);
      a.write(SP + 0x10, 0x10);
      answered(a, 1).write(AI + 16, 1100).write(AI + 8, 1).write(AI, 0x100000).write(AI + 4, 512);
      answered(a, 2).write(PI, 0x300000).write(PI + 4, 0x10020000).write(PI + 12, 63);
      answered(a, 3).write(SI, 0x310000).write(SI + 16, 0x1fc007c0);
      answered(a, 4);
      a.write(VI + 0x18, 525).write(VI + 0x1c, 3093).write(VI + 0x20, 0x0c150c15).write(VI + 12, 20).write(VI, 0x3200 | 2);
      answered(a, 5).write(VI + 12, 0x3ff).write(MI + 12, 0x555).write(SP + 0x10, 0x10).read(MI + 8).mfc0(t1, COP0.cause).li(t0, 0xff00).op('and', t1, t1, t0).log(t1).write(MI + 12, 2);
      answered(a, 6).read(MI + 8);
    }),
  },
  {
    name: 'blocks from the cartridge: every length to 17, and places that are not even',
    rom: () => cartridge((a) => {
      MOVES.forEach(([ram, bus, bytes], k) => {
        a.fill(0xa0300000, 700, 0x5a5a5a5a).transfer(ram, 0x10000000 + bus, bytes).until(PI + 16, 3).read(PI).read(PI + 4).read(PI + 8).read(PI + 12).read(PI + 16);
        const from = 0xa0300000 + (ram & 0x7e0);
        a.copyToLog(from, bytes > 400 ? 270 : bytes > 140 ? 80 : 40);
        if (k % 3 === 0) a.write(PI + 16, 2);
      });
    }),
  },
  {
    name: 'the pace of the cartridge\'s bus',
    rom: () => cartridge((a) => {
      for (const [latency, pulse, size, release] of [[0x40, 0x12, 7, 3], [0x20, 5, 6, 0], [0xff, 0x40, 2, 1]]) {
        a.write(PI + 0x14, latency).write(PI + 0x18, pulse).write(PI + 0x1c, size).write(PI + 0x20, release);
        for (const n of [2048, 4096, 10000]) a.transfer(0x300000, 0x10020000, n).timed(PI + 16, 1);
        a.transfer(0x300000, 0x10020004, 5000).timed(PI + 16, 1);
      }
      for (const k of range(4)) a.write(PI + 0x14 + 4 * k, 0x1ff).write(PI + 0x24 + 4 * k, 0x1ff);
      for (const k of range(15)) a.read(PI + 4 * k);
    }),
  },
  {
    name: 'words of the cartridge\'s bus, and what is said while it is busy',
    save: 'ram',
    rom: () => cartridge((a) => {
      for (const at of [0, 8, 0x20000, 0x20004, 0x2fffc, 0x10fffc, 0x110000, 0x3000000]) a.read(CART + at).read(PI + 4);
      a.li(t0, CART + 0x20000);
      for (const k of range(4)) a.mem('lbu', t1, k, t0).log(t1).mem('lb', t1, 5 + k, t0).log(t1);
      for (const k of range(4)) a.mem('lhu', t1, 2 * k, t0).log(t1);
      a.read(0xa5000000).read(0xa6001234).read(0xb8001236 & ~3);
      a.write(SAVE + 0x100, 0x12345678).read(PI + 16).until(PI + 16, 2).read(SAVE + 0x100).read(SAVE + 0x8100).read(PI + 4);
      a.write(SAVE + 0x104, 0xcafef00d).write(SAVE + 0x108, 0x11111111).read(CART + 0x20000).until(PI + 16, 2).read(SAVE + 0x104).read(SAVE + 0x108);
      a.li(t0, SAVE + 0x110).li(t1, 0xa1b2c3d4).mem('sh', t1, 2, t0).nop().until(PI + 16, 2).read(SAVE + 0x110).li(t0, SAVE + 0x114).li(t1, 0xa1b2c3d4).mem('sb', t1, 1, t0).nop().until(PI + 16, 2).read(SAVE + 0x114);
      a.transfer(0x300000, 0x10020000, 4096).write(PI, 0x123456).read(PI + 16).until(PI + 16, 1).read(PI + 16).write(PI + 16, 1).read(PI + 16).write(PI + 16, 2).read(PI + 16);
      a.transfer(0x300000, 0x10020000, 65536).write(PI + 16, 1).read(PI + 16).wait(30000).read(PI + 16);
      a.write(PI + 0x24, 5).write(PI + 0x28, 12).write(PI + 0x2c, 13).write(PI + 0x30, 2);
      for (const [to, n] of [[0x200, 256], [0x7ff0, 32], [0x300, 7]]) a.transfer(0x300004, 0x08000000 + to, n, true).until(PI + 16, 3).read(PI).read(PI + 4).read(PI + 8).read(PI + 12);
      a.transfer(0x302000, 0x08000200, 512).until(PI + 16, 3).copyToLog(0xa0302000, 128).transfer(0x302000, 0x08007ff0, 16).until(PI + 16, 3).copyToLog(0xa0302000, 4);
    }),
  },
  {
    name: 'the flash memory: its states, erasing and writing',
    save: 'flash',
    rom: () => cartridge((a) => {
      const command = (v: number): Program => a.write(SAVE + 0x10000, v).until(PI + 16, 2);
      const status = (): Program => { command(0xd2000000); return command(0xd2000000).read(SAVE).read(SAVE).read(SAVE + 4); };
      a.write(PI + 0x24, 5).write(PI + 0x28, 12).write(PI + 0x2c, 13).write(PI + 0x30, 2);
      status();
      command(0xe1000000).transfer(0x300000, 0x08000000, 8).until(PI + 16, 3).copyToLog(0xa0300000, 2).read(SAVE);
      for (const page of [0, 1, 130, 1023]) {
        command(0xb4000000).fill(0xa0300000, 32, 0x01020304 * (page + 1)).write(0xa0300008, page).transfer(0x300000, 0x08000000, 128, true).until(PI + 16, 3);
        command(0xa5000000 | page).timed(SAVE, 1).read(SAVE);
      }
      command(0xf0000000);
      for (const at of [0, 0x80, 0x100, 0x4100, 0x1ff80]) a.transfer(0x300000, 0x08000000 + at, 128).until(PI + 16, 3).copyToLog(0xa0300000, 32);
      command(0x4b000000 | 130);
      command(0x78000000).timed(SAVE, 2).read(SAVE);
      status();
      command(0xf0000000);
      for (const at of [0, 0x4100, 0x1ff80]) a.transfer(0x300000, 0x08000000 + at, 16).until(PI + 16, 3).copyToLog(0xa0300000, 4);
      a.read(SAVE + 0x1ff80);
    }),
  },
  ...([512, 2048] as const).map((eeprom): Run => ({
    name: `the EEPROM of ${eeprom} bytes`,
    eeprom,
    rom: () => {
      const rom = cartridge((a) => {
        const skip = [0, 0, 0, 0];
        joybus(a, [...skip, 1, 3, 0, 0xff, 0xff, 0xff, 0xfe]);
        for (const block of [0, 5, 63, ...(eeprom === 2048 ? [64, 255] : [])]) {
          joybus(a, [...skip, 10, 1, 5, block, ...range(8).map((k) => block * 7 + k), 0xff, 0xfe]);
          joybus(a, [...skip, 2, 8, 4, block, ...range(8).map(() => 0xff), 0xfe]);
          joybus(a, [...skip, 1, 3, 0, 0xff, 0xff, 0xff, 0xfe]);
          a.wait(300000);
          joybus(a, [...skip, 2, 8, 4, block, ...range(8).map(() => 0xff), 0xfe]);
        }
      });
      if (eeprom === 2048) rom.set([0x4e, 0x44, 0x4f, 0x45], 0x3b); // the code of a game that has the large one
      return rom;
    },
  })),
  {
    name: 'the pads, and lists of messages of every form',
    pads: [0x8001, 0x4008, 0x1030, 0x2f16],
    eeprom: 512,
    rom: () => cartridge((a) => {
      const every = [0xff, 1, 4, 1, 0xff, 0xff, 0xff, 0xff];
      joybus(a, [...every, ...every, ...every, ...every, 0xfe]);
      joybus(a, [1, 3, 0, 9, 9, 9, 1, 3, 0xff, 9, 9, 9, 1, 3, 0, 9, 9, 9, 1, 3, 0, 9, 9, 9, 0xfe]);
      joybus(a, [1, 3, 0, 9, 9, 9, 0xfe]);
      joybus(a, [0, 1, 4, 1, 7, 7, 7, 7, 0xfd, 1, 4, 1, 7, 7, 7, 7, 0xfe]);
      joybus(a, [1, 6, 1, 7, 7, 7, 7, 7, 7, 1, 2, 1, 8, 8, 0xc1, 4, 1, 5, 5, 5, 5, 0x81, 4, 1, 5, 5, 5, 5, 0xfe]);
      joybus(a, [1, 4, 0x55, 7, 7, 7, 7, 1, 0x3f, 1]);
      joybus(a, [0xfe, 1, 4, 1, 7, 7, 7, 7]);
      // A list that is carried twice, and one that never was.
      a.write(SI, 0x310100).write(SI + 4, 0x1fc007c0).until(SI + 0x18, 3).copyToLog(0xa0310100, 16);
      for (const k of range(8)) a.read(SI + 4 * k);
      a.read(0xbfc007c0).read(0xbfc007fc).write(0xbfc007c4, 0x13579bdf).read(SI + 0x18).until(SI + 0x18, 3).read(SI + 0x18).read(0xbfc007c4);
      a.fill(0xa0310000, 16, 0).write(SI, 0x310000).write(SI + 16, 0x1fc007c0).timed(SI + 0x18, 1);
      for (const list of [[0xfe], every, [...every, ...every, ...every, ...every, 0xfe]]) {
        range(16).forEach((k) => a.write(0xa0310000 + 4 * k, [0, 1, 2, 3].reduce((v, n) => (v << 8) | (list[4 * k + n] ?? 0), 0) >>> 0));
        a.write(SI, 0x310000).write(SI + 16, 0x1fc007c0).until(SI + 0x18, 3).write(SI, 0x310100).write(SI + 4, 0x1fc007c0).timed(SI + 0x18, 1);
      }
    }),
  },
  {
    name: 'the Controller Pak: reading, writing, and messages with a wrong sum',
    rom: () => cartridge((a) => {
      const data = range(32).map((k) => 5 * k + 1);
      joybus(a, pakRead(0x500));
      joybus(a, [1, 3, 0, 9, 9, 9, 0xfe]);
      joybus(a, [1, 3, 0, 9, 9, 9, 0xfe]);
      for (const address of [0x500, 0x7fe0, 0x0660]) { joybus(a, pakWrite(address, data)); joybus(a, pakRead(address)); }
      joybus(a, pakRead(0x500, 3));
      joybus(a, pakWrite(0x500, data.map((v) => 255 - v), 3));
      joybus(a, pakRead(0x500));
      joybus(a, pakRead(0x8000));
      joybus(a, pakRead(0xc000));
      joybus(a, [0, ...pakRead(0x500)]);
      joybus(a, [0, 0, ...pakWrite(0x500, data)]);
      joybus(a, pakWrite(0x540, data.slice(0, 8)));
      joybus(a, pakRead(0x540));
    }),
  },
  ...([false, true] as const).map((pal): Run => ({
    name: `the picture's registers, lines and calls (${pal ? 'PAL' : 'NTSC'})`,
    pal,
    rom: () => cartridge((a) => {
      const line = pal ? 3177 : 3093;
      a.copyToLog(0xa0000300, 1);
      for (const k of range(14)) if (k !== 4) a.write(VI + 4 * k, 0xffffffff & (k === 0 ? 0xfffc : -1)).read(VI + 4 * k).write(VI + 4 * k, 0);
      a.write(VI + 0x1c, line).write(VI + 0x20, ((line + 1) * 0x10001) >>> 0);
      for (const [half, alarm, control] of [[pal ? 625 : 525, 100, 2], [pal ? 624 : 524, 100, 0x42], [pal ? 624 : 524, 101, 0x42], [201, 2, 3]]) {
        a.write(VI, 0).wait(6000).write(VI + 0x18, half).write(VI + 12, alarm).write(VI + 16, 0).write(VI, control);
        a.until(MI + 8, 8, true).write(VI + 16, 0).read(VI + 16);
        for (let k = 0; k < 4; k++) a.timed(MI + 8, 8, true).write(VI + 16, 0).read(VI + 16);
      }
    }),
  })),
  {
    name: 'two stretches of sound, one behind the other',
    rom: () => cartridge((a) => {
      a.read(AI + 12).write(AI + 16, 0x3fff).write(AI + 20, 15).write(AI + 8, 0).write(AI, 0x100007).write(AI + 4, 0x40107).read(AI + 4).read(AI + 12).read(MI + 8).write(AI + 12, 0).read(MI + 8);
      a.write(AI, 0x102000).write(AI + 4, 0x200).read(AI + 4).read(AI + 12).write(AI + 4, 0x77f8).read(AI + 4).read(AI + 12).read(MI + 8);
      a.write(AI + 16, 1103).write(AI + 8, 1).timed(AI + 12, 0x80000000).read(AI + 4, 0x3ffc0).read(AI + 12).read(MI + 8).write(AI + 12, 0);
      a.write(AI, 0x100000).write(AI + 4, 0x400).read(MI + 8).read(AI + 12).timed(AI + 12, 0x40000000).read(MI + 8).read(AI + 4).read(AI + 12);
      a.write(AI + 16, 2207).write(AI, 0x100000).write(AI + 4, 0x800).timed(AI + 12, 0x40000000);
      for (const k of range(8)) if (k !== 3) a.read(AI + 4 * k);
    }),
  },
  {
    name: 'the signal processor as the processor reaches it',
    rom: () => cartridge((a) => {
      const program = new AsmMips(0);
      program.li(1, 0x100).li(2, 0).label('l').mem('lw', 3, 0, 1).op('addu', 2, 2, 3).imm('addiu', 1, 1, 4).li(4, 0x140).b('bne', 1, 4, 'l').nop();
      program.mem('sw', 2, 0x200, 0).li(5, 0x200).mtc0(5, 0).li(5, 0x300100).mtc0(5, 1).li(5, 7).mtc0(5, 3).label('w').mfc0(6, 6).b('bne', 6, 0, 'w').nop().li(6, 0x4000).mtc0(6, 4).break().nop();
      a.write(SP + 0x10, 0xae).read(SP + 0x10);
      program.words().forEach((word, k) => a.write(0xa4001000 + 4 * k, word));
      for (const k of range(16)) a.write(0xa4000100 + 4 * k, (0x01010101 * k) >>> 0);
      a.li(t0, 0xa4000140).li(t1, 0x11223344).mem('sw', t1, 0, t0).mem('sb', t1, 5, t0).mem('sh', t1, 10, t0).mem('sd', t1, 16, t0).copyToLog(0xa4000100, 24);
      a.read(0xa4002100).read(0xa4003000).read(0xa4080000).write(0xa4080000, 0).write(SP + 0x10, 0x101).until(SP + 0x10, 1, true).read(SP + 0x10).read(0xa4000200).copyToLog(0xa0300100, 2).read(MI + 8).read(0xa4080000);
      a.write(SP + 0x10, 4).read(SP + 0x10).write(SP + 0x10, 8).read(MI + 8).read(SP + 0x1c).read(SP + 0x1c).write(SP + 0x1c, 0).read(SP + 0x1c);
      for (const [chip, ram, length] of [[0x1000, 0x300000, 0x0ff], [0x0ff8, 0x300008, 0x10103f], [0x0404, 0x300013, 0x33]]) {
        a.fill(0xa0300000, 100, 0x0badcafe).write(SP, chip).write(SP + 4, ram).write(SP + 12, length).until(SP + 0x18, 1).copyToLog(0xa0300000, 40).read(SP).read(SP + 4).read(SP + 8).read(SP + 12);
      }
      a.transfer(0x300000, 0x10020000, 4096).until(PI + 16, 3).write(SP, 0).write(SP + 4, 0x300000).write(SP + 8, 0xfff).timed(SP + 0x18, 1).copyToLog(0xa4000000, 32);
      for (const k of range(8)) a.read(0xa4100000 + 4 * k, k === 4 ? 0 : 0xffffffff);
    }),
  },
];

// ----- the cartridge with an ELF file -----

// An ELF file of three parts, of which the second is packed: each of its bytes stands for two, and the file's own unpacker,
// which waits for the interface, writes them.
export function elfCartridge(): Uint8Array {
  const main = new Program(0x80010000);
  main.li(fp, 0xa0000000 + LOG).li(gp, 0xa0000000 + TIMES).log(R.sp).copyToLog(0xa4000000, 4).copyToLog(0xa0020000, 24).copyToLog(0xa0030000, 8).copyToLog(0xa0040000, 4);
  main.write(0xa0000000 + DONE, 0x55474d21).label('end').b('beq', zero, zero, 'end').nop();
  const unpack = new AsmMips(0);
  unpack.li(t0, PI).label('w').mem('lw', t1, 0x10, t0).imm('andi', t1, t1, 3).b('bne', t1, zero, 'w').nop().move(v0, zero);
  unpack.label('l').b('beq', a1, zero, 'd').nop().mem('lbu', t1, 0, a0).mem('sb', t1, 0, a2).mem('sb', t1, 1, a2).imm('addiu', a0, a0, 1).imm('addiu', a2, a2, 2).imm('addiu', v0, v0, 2).b('beq', zero, zero, 'l').imm('addiu', a1, a1, -1);
  unpack.label('d').jr(ra).nop();
  const parts = [
    { type: 0x64e36341, at: 0, to: 0, bytes: unpack.bytes(), flags: 5 },
    { type: 1, at: 0x80010000, to: 0x80010000, bytes: main.bytes(), flags: 5 },
    { type: 1, at: 0x80020028, to: 0x80020000, bytes: Uint8Array.from(range(40).map((k) => k + 0x40)), flags: 0x1006 },
    { type: 1, at: 0x80030000, to: 0x80030000, bytes: Uint8Array.from(range(21).map((k) => 200 - k)), flags: 6 },
    { type: 4, at: 0x80040000, to: 0x80040000, bytes: new Uint8Array(16).fill(1), flags: 4 },
  ];
  const elf = new Uint8Array(0x4000);
  const view = new DataView(elf.buffer);
  [0x7f454c46, 0x01020100, 0, 0, 0x00020008, 1, 0x80010000, 0x34, 0, 0, 0x00340020].forEach((v, k) => view.setUint32(4 * k, v));
  view.setUint16(0x2c, parts.length);
  let at = 0x200;
  parts.forEach((p, k) => {
    [p.type, at, p.at, p.to, p.bytes.length, p.bytes.length, p.flags, 8].forEach((v, n) => view.setUint32(0x34 + 32 * k + 4 * n, v));
    elf.set(p.bytes, at);
    at = (at + p.bytes.length + 15) & ~15;
  });
  const rom = new Uint8Array(0x8000);
  new DataView(rom.buffer).setUint32(0, 0x80371240);
  rom.set(elf, 0x2300);
  return rom;
}
RUNS.push({ name: 'a cartridge with an ELF file, one part of it packed', rom: elfCartridge });
RUNS.push({ name: 'the same with the two bytes of each half exchanged', rom: elfCartridge, order: (rom) => rom.map((_, k) => rom[k ^ 1]) });
RUNS.push({ name: 'the same with the four bytes of each word turned round', rom: elfCartridge, order: (rom) => rom.map((_, k) => rom[k ^ 3]) });

// ----- the check -----

// What the pads hold as the host gives it: the bit of a pad's input for each bit that the pad sends.
const HELD = [17, 16, 15, 14, 9, 8, -1, -1, 13, 12, 11, 10, 7, 6, 5, 4];

export function console64(design: Design, run: Run): Session {
  const s = new Session(design, wasm);
  const rom = run.rom();
  s.load('start_rom', startRom());
  s.load('cartridge', run.order ? run.order(rom) : rom);
  run.pads?.forEach((held, n) => s.setInput(`keys${n + 1}`, BigInt(HELD.reduce((v, to, k) => v | (((held >> k) & 1) && to >= 0 ? 1 << to : 0), 0))));
  return s;
}

export type Logs = { log: Uint32Array; times: Uint32Array };
// Runs until the program ends.
export function logs(s: Session): Logs {
  const ram = s.machine.memSlot('rdram');
  const words = (address: number, n: number): Uint32Array => { const a = new Uint32Array(n); s.machine.copyMemory(ram, a, address >> 2); return a; };
  for (let k = 0; k < 300 && !words(DONE, 1)[0]; k++) s.run(20000);
  if (words(DONE, 1)[0] !== 0x55474d21) throw new Error('the program does not end');
  return { log: words(LOG, LOGGED), times: words(TIMES, TIMED) };
}
export const digest = (log: Uint32Array): string => sha256(new Uint8Array(log.buffer)).slice(0, 16);

// What ares gives for each of RUNS: the first 8 bytes of the SHA-256 of its first log in hexadecimal digits, and its second.
export const ARES_SAW: readonly (readonly [string, readonly number[]])[] = [
  ['2622f189b16bcee2', []],
  ['25b97e906bde2be7', []],
  ['74e4acd9a699f7e7', []],
  ['2d43d9461fc48a2c', [18134, 36338, 89186, 45086, 5966, 11966, 29306, 14894, 77750, 155462, 379490, 189842]],
  ['4cccd1acb39fada2', []],
  ['9f837d27e1637900', [164152, 164152, 164152, 164152, 3984397]],
  ['1e45b5230862a7fb', []],
  ['d8dd73dc20a8bafb', []],
  ['945ce08da0046e36', [3062, 11282, 32042, 81542]],
  ['4cddc12a4f3dabb5', []],
  ['2ac5bcf8dba0d007', [783482, 783482, 783458, 783458, 780506, 783458, 780470, 783482, 783482, 780470, 783482, 780482, 300842, 300854, 300830, 300854]],
  ['e7d5375416bc206a', [938966, 938954, 938930, 938930, 935954, 938930, 935930, 938954, 938954, 935930, 938954, 935930, 302942, 302954, 302930, 302966]],
  ['9cfd77a13cfc137e', [67034, 407978, 1087334]],
  ['328f0e718a8e5c91', [398]],
  ['b4f2ec0640965f90', []],
  ['b4f2ec0640965f90', []],
  ['b4f2ec0640965f90', []],
];
// The first time in the second log that is not equal, or -1.
export const strays = (times: ArrayLike<number>, saw: readonly number[]): number =>
  Array.from(times).findIndex((v, k) => Math.abs(v - (saw[k] ?? 0)) > (k < saw.length ? 60 + saw[k] / 100 : 0));

export const n64Ares: Check = {
  id: 'n64-ares',
  machine: 'n64',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const designs = [false, true].map((pal) => elaborate(sources, `n64(PAL = ${pal ? 1 : 0})`));
    const items = RUNS.map((run, k): ItemResult => {
      const [hash, saw] = ARES_SAW[k];
      const failures: string[] = [];
      try {
        const { log, times } = logs(console64(designs[run.pal ? 1 : 0], run));
        if (digest(log) !== hash) failures.push("what it logs differs from what ares's logs");
        const at = strays(times, saw);
        if (at >= 0) failures.push(`time ${at} is ${times[at]}, and ${saw[at] ?? 0} in ares`);
      } catch (e) { failures.push(String(e)); }
      return { id: run.name, passed: failures.length ? 0 : 1, total: 1, failures };
    });
    return { check: 'n64-ares', unit: 'run', items };
  },
};
