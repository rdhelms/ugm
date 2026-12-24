// The Genesis (machines/genesis, root genesis) against the whole Mega Drive of ares
// (https://github.com/ares-emulator/ares, ISC), at revision ARES_REVISION. The corpus is UGM's own: cartridges that this
// file builds (checks/asm68k.ts), under UGM's licence. Each run is one of them, for a number of frames: the video chip's
// modes, with tables, colours, scrolls and sprites from a sequence of pseudo-random numbers, and with registers, colours
// and scrolls changed by line interrupts; the times at which accesses and transfers end, by the HV counter; the boards of
// cartridges, whose registers a program writes and whose answers it logs; the pads.
//
// A run takes the last picture, the 68000's RAM (which has the programs' logs), the Z80's RAM, the video memory, the
// colours, the vertical scrolls, and the cartridge's memory that keeps its content. Each run has the SHA-256 of those
// bytes as ares gives them, driven by test/genesis-ares-oracle.cpp; test/genesis-ares.test.ts compiles ares at that
// revision (fetched at test time, never stored here) and requires that it gives exactly these hashes. The check runs
// each run on the WebAssembly tier and requires the same bytes. The unit of the result is one run.
//
// The runs keep away from what ares has otherwise than UGM: the order of some instructions' bus cycles, which UGM's
// 68000 has from the SingleStepTests, and with it the clock in which the refresh of the RAM holds them; the status's
// sprite overflow, which ares never sets; the bus's value where nothing answers, after a read of data; bits 4..1 of
// the version register, which ares leaves to the bus; J-Cart pads that are pulled out while TH is 0.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { abs, an, Asm68k, d, imm, ind, post } from './asm68k.ts';
import { FILES } from './genesis-wiring.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';

export type Run = {
  name: string;
  rom: () => Uint8Array;
  frames: number;
  region?: 'NTSC-J' | 'PAL'; // ares's name of the console's region, NTSC-U otherwise
  pads?: string; // ares's name of what is at the controller ports, a Control Pad (3 buttons) otherwise
  held?: number; // the first pad's buttons, as machines/genesis has them
  kept?: { lanes: 'word' | 'upper' | 'lower' | 'eeprom'; length: number }; // the cartridge's memory that keeps its content
  ares?: string[]; // what ares's front end knows of the cartridge, as arguments of the driver
  aresRom?: (rom: Uint8Array) => Uint8Array; // and the ROM as its front end lays it out
};

export type Next = (n: number) => number; // a number from 0 to n - 1

// A pseudo-random sequence (a 32-bit xorshift).
export function sequence(seed: number): Next {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

export const range = (count: number): number[] => Array.from({ length: count }, (_, k) => k);

// ----- the programs -----

const DATA = 0xc00000;
const CONTROL = 0xc00004;
const TABLES = 0x10000; // the ROM's address of a program's tables: VRAM's content, CRAM's and VSRAM's
const LOG = 0xff0000;

// The VDP's command for an access at an address: 1 VRAM written, 3 CRAM, 5 VSRAM, 0, 8 and 4 read; 0x20 with a transfer.
export const command = (code: number, at: number): number => (((((code & 3) << 14) | (at & 0x3fff)) << 16) | ((code >> 2) << 4) | (at >> 14)) >>> 0;
export const register = (r: number, v: number): number => 0x8000 | (r << 8) | v;

type Header = { serial?: string; region?: string; ram?: [number, number]; devices?: string };

// The vectors, a header, and at 0x400 the program: a2 the control port, a3 the data port, a5 the log, d6 the count of
// vertical interrupts. `hint` and `vint` are what those interrupts do besides.
function program(header: Header, main: (a: Asm68k) => void, hint?: (a: Asm68k) => void, vint?: (a: Asm68k) => void): Uint8Array {
  const a = new Asm68k(0);
  a.dcl(0xfffe00, 'start');
  for (let v = 2; v < 64; v++) a.dcl(v === 28 ? 'hint' : v === 30 ? 'vint' : 'halt');
  const text = (s: string, n: number): number[] => [...s.padEnd(n)].map((c) => c.charCodeAt(0));
  a.dcb([...text('SEGA GENESIS', 0x80), ...text(`GM ${header.serial ?? '00000000-00'}`, 14), 0, 0, ...text(header.devices ?? 'J', 16)]);
  a.dcl(0, 0x3fffff, 0xff0000, 0xffffff);
  if (header.ram) a.dcw(0x5241, 0xf820).dcl(...header.ram);
  else a.dcl(0x20202020, 0x20202020, 0x20202020);
  a.org(0x1f0).dcb(text(header.region ?? 'JUE', 16));
  a.org(0x400).label('start').moveToSr(imm(0x2700));
  a.lea(abs(CONTROL), 2).lea(abs(DATA), 3).lea(abs(LOG), 5).moveq(0, 6);
  control(a, register(1, 4), register(12, 0x81));
  main(a);
  a.label('halt').b('ra', 'halt');
  a.label('hint');
  hint?.(a);
  a.rte();
  a.label('vint').addq('w', 1, d(6));
  vint?.(a);
  a.rte();
  return a.bytes();
}

export const control = (a: Asm68k, ...words: number[]): void => { for (const w of words) a.move('w', imm(w), ind(2)); };

// A transfer of `words` words from byte address `from`, by the command `to`.
export function transfer(a: Asm68k, from: number, words: number, to: number): void {
  control(a, register(19, words & 0xff), register(20, (words >> 8) & 0xff), register(21, (from >> 1) & 0xff), register(22, (from >> 9) & 0xff), register(23, (from >> 17) & 0x7f));
  a.move('l', imm((to | 0x80) >>> 0), ind(2));
}

export const words = (at: number, list: ArrayLike<number>, rom: Uint8Array): void => {
  for (let k = 0; k < list.length; k++) { rom[at + 2 * k] = list[k] >> 8; rom[at + 2 * k + 1] = list[k] & 0xff; }
};

// ----- the video chip's modes -----

type Scene = {
  regs: Record<number, number>;
  lines?: (next: Next, k: number) => [number, number][]; // what each line interrupt writes: commands and words
  held?: boolean; // the 68000 is stopped between interrupts, so that each comes the same time after its line's start
  sprites?: 'few' | 'many' | 'masks' | 'wild';
};

// The registers of every scene, before its own: the picture on with V interrupts and transfers, H40, planes of 64 x 32.
export const SCENE: Record<number, number> = {
  0: 0x04, 1: 0x74, 2: 0x30, 3: 0x2c, 4: 0x07, 5: 0x54, 7: 0x15, 10: 0xff, 11: 0, 12: 0x81, 13: 0x2b, 15: 2, 16: 1, 17: 0, 18: 0,
};
const HINTS = 256; // the most line interrupts of a frame

// The sprite table: entries linked in an order from the sequence.
function sprites(next: Next, kind: Scene['sprites'], h40: boolean, double: boolean): number[] {
  const count = h40 ? 80 : 64;
  const table = range(count * 4).map(() => next(0x10000));
  if (kind === 'wild') return table;
  const order = range(count - 1).map((k) => k + 1).sort(() => next(3) - 1);
  let at = 0;
  for (const to of [...order, 0]) {
    const y = kind === 'few' ? next(260) : 40 + next(70);
    const x = kind === 'masks' && next(6) === 0 ? next(2) : 100 + next(360);
    table[4 * at] = double ? 2 * y + 256 : y + 128;
    table[4 * at + 1] = (next(16) << 8) | to;
    table[4 * at + 3] = x;
    at = to;
  }
  return table;
}

// What the registers' tables have, from the sequence: VRAM's words, the colours and the vertical scrolls.
export function tables(next: Next, regs: Record<number, number>, kind: Scene['sprites'] = 'few'): { vram: Uint16Array; colours: number[]; scrolls: number[] } {
  // VRAM: tiles of whole rows in one colour, dots of every colour and none, and rows of nothing; then the tables.
  const vram = new Uint16Array(0x8000);
  for (let k = 0; k < 0x8000; k += 2) {
    const kind = next(4);
    const c = next(16) * 0x1111;
    vram[k] = kind === 0 ? 0 : kind === 1 ? c : next(0x10000);
    vram[k + 1] = kind === 0 ? 0 : kind === 1 ? c : next(0x10000);
  }
  const table = (at: number, n: number, make: (k: number) => number): void => { for (let k = 0; k < n; k++) vram[((at >> 1) + k) & 0x7fff] = make(k); };
  const name = (): number => (next(4) === 0 ? next(0x10000) : (next(8) << 13) | (next(4) << 11) | next(0x400));
  table((regs[2] & 0x38) << 10, 0x1000, name);
  table((regs[4] & 7) << 13, 0x1000, name);
  table((regs[3] & 0x3e) << 10, 0x800, name);
  table((regs[13] & 0x3f) << 10, 0x200, () => next(0x400));
  const list = sprites(next, kind, (regs[12] & 1) === 1, (regs[12] & 6) === 6);
  table((regs[5] & 0x7f) << 9, list.length, (k) => list[k]);
  const colours = range(64).map(() => next(0x1000) & 0xeee);
  const scrolls = range(40).map(() => next(0x400));
  return { vram, colours, scrolls };
}

function scene(seed: number, s: Scene): () => Uint8Array {
  return () => {
    const next = sequence(seed);
    const regs = { ...SCENE, ...s.regs };
    const { vram, colours, scrolls } = tables(next, regs, s.sprites);
    const changes = range(HINTS).flatMap((k) => (s.lines?.(next, k) ?? []).flatMap(([c, w]) => [c >>> 16, c & 0xffff, w]));
    const code = program({}, (a) => {
      control(a, register(1, 0x14), register(15, 2));
      transfer(a, TABLES, 0x8000, command(1, 0));
      transfer(a, TABLES + 0x10000, 64, command(3, 0));
      transfer(a, TABLES + 0x10080, 40, command(5, 0));
      a.lea(abs(TABLES + 0x10100), 0);
      for (const [r, v] of Object.entries(regs)) control(a, register(Number(r), v));
      a.moveToSr(imm(0x2000)).label('wait');
      if (s.held) a.stop(0x2000);
      a.b('ra', 'wait');
    }, s.lines && ((a) => {
      const each = (s.lines!(sequence(1), 0)).length;
      for (let k = 0; k < each; k++) a.move('l', post(0), ind(2)).move('w', post(0), ind(3));
    }), (a) => a.lea(abs(TABLES + 0x10100), 0));
    const rom = new Uint8Array(0x40000);
    rom.set(code);
    words(TABLES, vram, rom);
    words(TABLES + 0x10000, colours, rom);
    words(TABLES + 0x10080, scrolls, rom);
    words(TABLES + 0x10100, changes, rom);
    return rom;
  };
}

const show = (name: string, seed: number, s: Scene, more: Partial<Run> = {}): Run => ({ name, rom: scene(seed, s), frames: 5, ...more });
const H32 = { 12: 0x00 };
const HINT = { 0: 0x14, 10: 0 };

// ----- the times of accesses and transfers -----

// Logs the HV counter.
const hv = (a: Asm68k): void => { a.move('w', abs(0xc00008), post(5)); };
// Waits for the picture's start.
const pictured = (a: Asm68k): void => { for (const [state, again] of [['blank', 'eq'], ['picture', 'ne']] as const) { const l = `${state}${a.here}`; a.label(l).move('w', ind(2), d(0)).btst(3, d(0)).b(again, l); } };
// Holds the 68000 until a slot of the VDP's: during the picture, whose slots are few, what comes next starts in the
// same clock of a line in both, though their interrupts and loops do not.
const held = (a: Asm68k): void => { a.move('l', imm(command(1, 0x8000)), ind(2)); for (let k = 0; k < 6; k++) a.move('w', imm(k), ind(3)); };
const settled = (a: Asm68k): void => { const l = `settled${a.here}`; a.label(l).move('w', ind(2), d(0)).btst(1, d(0)).b('ne', l); };
const nops = (a: Asm68k, n: number): void => { for (let k = 0; k < n; k++) a.nop(); };

const OPERATIONS: [string, (a: Asm68k) => void][] = [
  ['twelve words written to VRAM', (a) => { a.move('l', imm(command(1, 0x4000)), ind(2)); for (let k = 0; k < 12; k++) a.move('w', imm(k * 0x111), ind(3)); }],
  ['six words written to CRAM', (a) => { a.move('l', imm(command(3, 0x40)), ind(2)); for (let k = 0; k < 6; k++) a.move('w', imm(k * 0x222), ind(3)); }],
  ['six words written to VSRAM', (a) => { a.move('l', imm(command(5, 8)), ind(2)); for (let k = 0; k < 6; k++) a.move('w', imm(k * 0x31), ind(3)); }],
  ['words read from VRAM', (a) => { a.move('l', imm(command(0, 0x4000)), ind(2)); for (let k = 0; k < 5; k++) a.move('w', ind(3), post(5)); }],
  ['words read from CRAM', (a) => { a.move('l', imm(command(8, 0x40)), ind(2)); for (let k = 0; k < 3; k++) a.move('w', ind(3), post(5)); }],
  ['words read from VSRAM', (a) => { a.move('l', imm(command(4, 8)), ind(2)); for (let k = 0; k < 3; k++) a.move('w', ind(3), post(5)); }],
  ['words written to VRAM a while apart', (a) => { a.move('l', imm(command(1, 0x5000)), ind(2)); for (let k = 0; k < 4; k++) { a.move('w', imm(k * 0x1357), ind(3)); nops(a, 12); } }],
  ['a transfer of 64 words from the cartridge to VRAM', (a) => transfer(a, TABLES, 64, command(1, 0x6000))],
  ['a transfer of 40 words from the RAM to CRAM', (a) => transfer(a, LOG, 40, command(3, 0))],
  ['a transfer of 20 words from the RAM to VSRAM', (a) => transfer(a, LOG + 64, 20, command(5, 0))],
  ['a fill of 200 bytes', (a) => { control(a, register(15, 1), register(19, 200), register(20, 0), register(23, 0x80)); a.move('l', imm((command(1, 0x7001) | 0x80) >>> 0), ind(2)).move('w', imm(0xa5c3), ind(3)); settled(a); control(a, register(15, 2)); }],
  ['a copy of 100 bytes', (a) => { control(a, register(15, 1), register(19, 100), register(20, 0), register(21, 0x03), register(22, 0x60), register(23, 0xc0)); a.move('l', imm((command(1, 0x7205) | 0xc0) >>> 0), ind(2)); settled(a); control(a, register(15, 2)); }],
  ['a word written after a transfer', (a) => { transfer(a, TABLES + 256, 9, command(1, 0x7300)); a.move('w', imm(0x4321), ind(3)); }],
  ['the status', (a) => { for (let k = 0; k < 4; k++) { a.move('w', ind(2), d(0)).andi('w', 0x03bf, d(0)).move('w', d(0), post(5)); nops(a, 9 + 7 * k); } }],
];

// Each operation, from several places of a line, with the HV counter before and after it; `within` are registers that
// it runs under, set after the wait that aligns it.
function times(regs: Record<number, number>, within: Record<number, number> = {}): () => Uint8Array {
  return () => {
    const next = sequence(77);
    const code = program({}, (a) => {
      for (const [r, v] of Object.entries({ ...SCENE, ...regs })) control(a, register(Number(r), v));
      const set = (values: Record<number, number>): void => { for (const [r, v] of Object.entries(values)) control(a, register(Number(r), v)); };
      const usual = Object.fromEntries(Object.keys(within).map((r) => [r, SCENE[Number(r)]]));
      for (let turn = 0; turn < 5; turn++) {
        pictured(a);
        for (const [, make] of OPERATIONS) { held(a); set(within); nops(a, next(23)); hv(a); make(a); hv(a); set(usual); }
      }
    });
    const rom = new Uint8Array(0x20000);
    rom.set(code);
    words(TABLES, range(0x800).map(() => next(0x10000)), rom);
    return rom;
  };
}

// ----- the cartridges' boards -----

type Access = ['w' | 'b', number, number] | ['r' | 'rb', number]; // a write of a word or a byte, or a read of either, logged
type Board = { header: Header; length: number; steps: (next: Next) => Access[]; patch?: (rom: Uint8Array) => void };

// A ROM whose every 4 KiB after the first 64 KiB start with their own number; the program is within those.
function board(b: Board): () => Uint8Array {
  return () => {
    const next = sequence(b.length);
    const code = program(b.header, (a) => {
      for (const s of b.steps(next)) {
        if (s[0] === 'w') a.move('w', imm(s[2] & 0xffff), abs(s[1]));
        else if (s[0] === 'b') a.move('b', imm(s[2] & 0xff), abs(s[1]));
        else if (s[0] === 'r') a.move('w', abs(s[1]), post(5)).nop();
        else a.move('b', abs(s[1]), post(5)).nop();
      }
    });
    if (code.length > TABLES) throw new Error(`the program takes ${code.length} bytes`);
    const rom = new Uint8Array(b.length);
    rom.set(code);
    for (let at = TABLES; at < b.length; at += 0x1000) words(at, [at >> 12, ~(at >> 12) & 0xffff], rom);
    b.patch?.(rom);
    return rom;
  };
}

const RAM_CONTROL = 0xa130f1;
const windows = (next: Next): Access[] => range(8).map((k): Access => ['r', k * 0x80000 + (k === 0 ? 0x10000 : 0) + next(16) * 0x1000 + (k === 0 ? 0x10000 : 0)]);
const banks = (next: Next): Access[] => [
  ...windows(next),
  ...range(60).flatMap((): Access[] => [['b', 0xa130f3 + 2 * next(7), next(16)], ...windows(next)]),
  ...range(8).map((k): Access => ['r', 0x400000 + k * 0x20000]),
];
// RAM written and read by bytes and words within `from` to `to`, with the ROM there and not, and the RAM locked;
// `alone`: written by bytes alone.
const ramSteps = (from: number, to: number, alone = false) => (next: Next): Access[] => {
  const at = (): number => from + next((to - from) >> 1) * 2;
  const some = range(24).map(at);
  const reads = (): Access[] => some.flatMap((x): Access[] => [['r', x], ['rb', x], ['rb', x + 1]]);
  const writes = (): Access[] => some.flatMap((x): Access[] => [alone ? ['b', x, next(256)] : ['w', x, next(0x10000)], ['b', some[next(24)] + next(2), next(256)]]);
  return [['b', RAM_CONTROL, 1], ...writes(), ...reads(), ['b', RAM_CONTROL, 0], ...reads(), ['b', RAM_CONTROL, 3], ...writes(), ...reads(), ['b', RAM_CONTROL, 1], ...reads(), ...windows(next)];
};

// How a serial EEPROM's two lines are set and its data line is read.
type Lines = { set: (clock: number, data: number) => Access[]; read: Access };
// (Acclaim's lines are set by a write each, made twice: ares takes a line's change again at the next write of the other.)
const EEPROMS: Record<string, Lines> = {
  sega: { set: (c, v) => [['b', 0x200001, (c << 1) | v]], read: ['r', 0x200000] },
  ea: { set: (c, v) => [['b', 0x200001, (c << 6) | (v << 7)]], read: ['r', 0x200000] },
  acclaim: { set: (c, v) => [['b', 0x200001, v], ['b', 0x200001, v], ['b', 0x200000, c], ['b', 0x200000, c]], read: ['r', 0x200000] },
};

// Transfers of an EEPROM: bytes stored and read back. `device` gives the device byte of an address and `high` that a second
// address byte comes; without a device byte the first has the address, as the X24C01 takes it.
function eepromSteps(lines: Lines, size: number, first?: Access[], device?: (at: number) => number, high = false) {
  return (next: Next): Access[] => {
    const out: Access[] = [...first ?? []];
    const bit = (v: number, read = false): void => { out.push(...lines.set(0, v), ...lines.set(1, v)); if (read) out.push(lines.read); out.push(...lines.set(0, v)); };
    const start = (): void => { out.push(...lines.set(0, 1), ...lines.set(1, 1), ...lines.set(1, 0), ...lines.set(0, 0)); };
    const stop = (): void => { out.push(...lines.set(0, 0), ...lines.set(1, 0), ...lines.set(1, 1)); };
    const byte = (v: number): void => { for (let k = 7; k >= 0; k--) bit((v >> k) & 1); bit(1, true); };
    const take = (more: boolean): void => { for (let k = 0; k < 8; k++) bit(1, true); bit(more ? 0 : 1); };
    const address = (at: number, read: number): void => {
      if (!device) { start(); byte(((at & 0x7f) << 1) | read); return; }
      start(); byte(device(at) << 1);
      if (high) byte(at >> 8);
      byte(at & 0xff);
      if (read) { start(); byte((device(at) << 1) | 1); }
    };
    const places = range(5).map(() => next(size - 4) & ~3);
    for (const at of places) { address(at, 0); byte(next(256)); byte(next(256)); byte(next(256)); stop(); }
    for (const at of places) { address(at, 1); take(true); take(true); take(false); stop(); }
    return out;
  };
}
const eepromAt = (mode: string, length: number, rsda: number, wsda: number, wscl: number): string[] =>
  [`eeprom=${length}`, `attribute.mode=${mode}`, 'attribute.address=2097152', `attribute.rsda=${rsda}`, `attribute.wsda=${wsda}`, `attribute.wscl=${wscl}`];
const ramAt = (mode: string, length: number, from: number, enable = false): string[] =>
  [`ram=${length}`, `attribute.mode=${mode}`, `attribute.address=${from}`, `attribute.enable=${enable}`];
const boardRun = (name: string, b: Board, more: Partial<Run> = {}): Run => ({ name, rom: board(b), frames: 12, ...more });

const MIB = 0x100000;
const moveTop = (rom: Uint8Array): Uint8Array => { const out = new Uint8Array(4 * MIB); out.set(rom); out.set(rom.subarray(2 * MIB), 3 * MIB); return out; };

// ----- the pads and the console's version -----

// Pulses of TH with a read after each change, a pause longer than the pad remembers them, and pulses again; the same at
// the second port, which holds nothing; the version register.
const pads = (): Uint8Array => program({}, (a) => {
  a.move('b', abs(0xa10001), d(0)).andi('b', 0xe1, d(0)).move('w', d(0), post(5));
  for (const port of [0xa10003, 0xa10005]) {
    a.move('b', imm(0x40), abs(port + 6)).move('b', imm(0x40), abs(port));
    for (let turn = 0; turn < 3; turn++) {
      for (let k = 0; k < 7; k++) for (const th of [0, 0x40]) a.move('b', imm(th), abs(port)).nop().nop().move('b', abs(port), post(5));
      if (turn === 0) a.move('w', imm(3000), d(0)).label(`pause${port}`).db('f', 0, `pause${port}`);
    }
  }
});

// ----- the runs -----

export const RUNS: Run[] = [
  show('H40, both planes scrolled as a whole, sprites', 1, { regs: {} }),
  show('H32, both planes scrolled as a whole, sprites', 2, { regs: H32 }),
  show('H40, each line and each two columns scrolled', 3, { regs: { 11: 7 } }),
  show('H32, each line and each two columns scrolled', 4, { regs: { ...H32, 11: 7 } }),
  show('each eight lines scrolled, planes of 32 x 64 tiles', 5, { regs: { 11: 2, 16: 0x10 } }),
  show('the first eight lines\' scrolls, planes of 128 x 32 tiles', 6, { regs: { 11: 5, 16: 0x03 } }),
  show('planes of 64 x 64 tiles, the window at the left', 7, { regs: { 16: 0x11, 17: 0x07 } }),
  show('the window at the left over a plane scrolled by lines and columns', 8, { regs: { 11: 7, 17: 0x05 } }),
  show('the window at the right and at the top', 9, { regs: { 17: 0x8b, 18: 0x06 } }),
  show('H32, the window at the bottom', 10, { regs: { ...H32, 11: 3, 18: 0x91 } }),
  show('the sizes of planes that no other run has: 2 across', 11, { regs: { 16: 0x02 } }),
  show('the sizes of planes that no other run has: 2 down', 12, { regs: { 16: 0x20 } }),
  show('planes of 32 x 128 tiles', 13, { regs: { 16: 0x30, 11: 3 } }),
  show('more sprites on a line than H40 shows', 14, { regs: {}, sprites: 'many' }),
  show('more sprites on a line than H32 shows', 15, { regs: H32, sprites: 'many' }),
  show('sprites that mask those behind them', 16, { regs: {}, sprites: 'masks' }),
  show('H32, sprites that mask those behind them', 17, { regs: H32, sprites: 'masks' }),
  show('a sprite table of numbers from the sequence', 18, { regs: {}, sprites: 'wild' }),
  show('shadow and highlight', 19, { regs: { 12: 0x89 } }),
  show('shadow and highlight with many sprites, H32', 20, { regs: { 12: 0x08 }, sprites: 'many' }),
  show('interlace with single lines', 21, { regs: { 12: 0x83, 11: 3 } }),
  show('interlace with double lines', 22, { regs: { 12: 0x87, 11: 7 } }),
  show('interlace with double lines, H32, many sprites', 23, { regs: { 12: 0x06 }, sprites: 'many' }),
  show('colours changed in every line', 24, { regs: HINT, lines: (next) => [[command(3, 2 * next(64)), next(0x1000) & 0xeee]] }),
  show('vertical scrolls changed in every line', 25, { regs: { ...HINT, ...H32 }, lines: (next) => [[command(5, 2 * next(2)), next(0x400)]] }),
  show('the scroll table changed in every second line', 26, { regs: { 0: 0x14, 10: 1, 11: 3 }, lines: (next, k) => [[command(1, 0xac00 + 4 * ((2 * k + 3) & 0xff)), next(0x400)]] }),
  show('two colours changed in every fourth line, with shadow', 27, { regs: { 0: 0x14, 10: 3, 12: 0x89 }, held: true, lines: (next) => range(2).map((): [number, number] => [command(3, 2 * next(64)), next(0x1000) & 0xeee]) }),
  show('50 Hz, 224 lines', 28, { regs: { 11: 3 } }, { region: 'PAL' }),
  show('50 Hz, 240 lines', 29, { regs: { 1: 0x7c, 11: 7 } }, { region: 'PAL' }),
  show('50 Hz, 240 lines, H32, colours changed in every line', 30, { regs: { ...HINT, ...H32, 1: 0x7c }, lines: (next) => [[command(3, 2 * next(64)), next(0x1000) & 0xeee]] }, { region: 'PAL' }),
  show('the picture off: the background\'s colour alone', 31, { regs: { 1: 0x34, 7: 0x2a } }),
  { name: 'the times of accesses and transfers, H40', rom: times({}), frames: 14 },
  { name: 'the times of accesses and transfers, H32', rom: times(H32), frames: 14 },
  { name: 'the times of accesses and transfers with the picture off', rom: times({}, { 1: 0x34 }), frames: 14 },
  { name: 'the times of accesses and transfers, 50 Hz', rom: times({}), frames: 14, region: 'PAL' },
  boardRun('banks of a ROM of 1 MiB', { header: {}, length: MIB, steps: banks }),
  boardRun('banks of a ROM of 5 MiB', { header: {}, length: 5 * MIB, steps: banks }),
  boardRun('RAM on the odd bytes', { header: { ram: [0x200001, 0x203fff] }, length: MIB, steps: ramSteps(0x200000, 0x204000) }, { kept: { lanes: 'lower', length: 0x2000 }, ares: ramAt('lower', 0x2000, 0x200000) }),
  boardRun('RAM on the even bytes, over a ROM of 4 MiB', { header: { ram: [0x200000, 0x203ffe] }, length: 4 * MIB, steps: ramSteps(0x200000, 0x204000, true) }, { kept: { lanes: 'upper', length: 0x2000 }, ares: ramAt('upper', 0x2000, 0x200000) }),
  boardRun('RAM on all bytes, over a ROM of 3 MiB', { header: { ram: [0x200000, 0x20ffff] }, length: 3 * MIB, steps: ramSteps(0x200000, 0x210000) }, { kept: { lanes: 'word', length: 0x10000 }, ares: ramAt('word', 0x10000, 0x200000) }),
  boardRun('a lock-on whose RAM the second header names', { header: { serial: 'MK-1563 -00' }, length: 4 * MIB, steps: ramSteps(0x200000, 0x200400), patch: (rom) => words(0x2001b0, [0x5241, 0xf820, 0x0020, 0x0001, 0x0020, 0x03ff], rom) }, { kept: { lanes: 'lower', length: 0x200 }, ares: ramAt('lower', 0x200, 0x200000) }),
  boardRun('Triple Play\'s RAM within its ROM of 3 MiB', { header: { serial: 'T-172116-00', ram: [0x200001, 0x20ffff] }, length: 3 * MIB, steps: (next) => ramSteps(0x200000, 0x210000)(next).filter((s) => s[1] !== RAM_CONTROL) }, { kept: { lanes: 'lower', length: 0x8000 }, ares: ramAt('lower', 0x8000, 0x200000, true), aresRom: moveTop }),
  boardRun('a serial EEPROM X24C01 on Sega\'s lines, known by its header', { header: { ram: [0x200001, 0x200001] }, length: MIB, steps: eepromSteps(EEPROMS.sega, 128) }, { kept: { lanes: 'eeprom', length: 128 }, ares: eepromAt('X24C01', 128, 0, 0, 1) }),
  boardRun('a serial EEPROM X24C01 on Electronic Arts\'s lines', { header: { serial: 'T-50396' }, length: MIB / 2, steps: eepromSteps(EEPROMS.ea, 128) }, { kept: { lanes: 'eeprom', length: 128 }, ares: eepromAt('X24C01', 128, 7, 7, 6) }),
  boardRun('a serial EEPROM 24C02 on NBA Jam\'s lines', { header: { serial: 'T-081326 00' }, length: 2 * MIB, steps: eepromSteps(EEPROMS.sega, 256, undefined, () => 0x50) }, { kept: { lanes: 'eeprom', length: 256 }, ares: eepromAt('M24C02', 256, 1, 0, 1) }),
  boardRun('a serial EEPROM 24C04 on Acclaim\'s board, with the ROM behind it', { header: { serial: 'T-81406 -00' }, length: 3 * MIB, steps: (next) => [...eepromSteps(EEPROMS.acclaim, 512, [['r', 0x200000], ['w', 0x200000, 0]], (at) => 0x50 | (at >> 8))(next), ['w', 0x200000, 1], ['r', 0x200000]] }, { kept: { lanes: 'eeprom', length: 512 }, ares: eepromAt('M24C04', 512, 0, 0, 8) }),
  boardRun('a serial EEPROM 24C16 on Acclaim\'s board', { header: { serial: 'T-081586-00' }, length: 4 * MIB, steps: eepromSteps(EEPROMS.acclaim, 2048, [['w', 0x200000, 0]], (at) => 0x50 | (at >> 8)) }, { kept: { lanes: 'eeprom', length: 2048 }, ares: eepromAt('M24C16', 2048, 0, 0, 8) }),
  boardRun('a serial EEPROM 24C65 on Acclaim\'s board', { header: { serial: 'T-081576 00' }, length: 4 * MIB, steps: eepromSteps(EEPROMS.acclaim, 8192, [['w', 0x200000, 0]], () => 0x50, true) }, { kept: { lanes: 'eeprom', length: 8192 }, ares: eepromAt('M24C65', 8192, 0, 0, 8) }),
  boardRun('a J-Cart with nothing in its sockets', { header: { serial: 'T-120066-50' }, length: MIB, steps: () => range(12).flatMap((): Access[] => [['w', 0x38fffe, 0], ['w', 0x38fffe, 1], ['r', 0x38fffe]]) }, { ares: ['cartridge.jcart=true'] }),
  boardRun('Realtec\'s banks', {
    header: {}, length: MIB / 2,
    steps: (next) => range(12).flatMap((): Access[] => [['b', 0x404000, next(4) << 1], ['b', 0x402000, 1 << 1], ['b', 0x400000, 1], ...range(8).map((): Access => ['r', 0x20000 + next(16) * 0x40000 + next(32) * 0x1000])]),
    // The board starts with the ROM's last 8 KiB: the program is there, and jumps to itself in the RAM, where no bank changes under it.
    patch: (rom) => { realtecStart(rom); },
  }, { ares: ['cartridge.board=REALTEC'] }),
  { name: 'a 3-button pad, and the version of a console sold in North America', rom: pads, frames: 6, held: 0b10100101 },
  { name: 'a 6-button pad, and the version of a console sold in Japan', rom: pads, frames: 6, held: 0b101011010110, pads: 'Fighting Pad', region: 'NTSC-J' },
  { name: 'a 6-button pad, and the version of a console sold in Europe', rom: pads, frames: 6, held: 0b010100001001, pads: 'Fighting Pad', region: 'PAL' },
];

// Lays out a ROM for Realtec's board: at 0x7E000, which it shows from power-on, vectors, the text "SEGA" at 0x7E100, and
// code that copies the program at 0x400 (which the board shows there, too) to the RAM and jumps to it.
function realtecStart(rom: Uint8Array): void {
  const a = new Asm68k(0);
  a.dcl(0xfffe00, 0x200).org(0x100).dcl(0x53454741).org(0x200);
  a.lea(abs(0x400), 0).lea(abs(0xff8000), 1).move('w', imm(0x6ff), d(0)).label('copy').move('l', post(0), post(1)).db('f', 0, 'copy').jmp(abs(0xff8000));
  rom.set(rom.slice(0x400, 0x2000), 0x7e400);
  rom.set(a.bytes(), 0x7e000);
}

// The SHA-256 of ares's bytes for each run, in the order of RUNS.
export const ARES_SAW: string[] = [
  'a08f544335b218bf6288e35078f2d809596652d99a18eea855f34410034d35e1',
  'd27a2b8ca6b681eb5e33132b185b32142fda9975358f195f9b4baf39bbb779ec',
  '64b79a13e4e6fb9871bdb0c6fc93d9697522d37853038cbd753747437769deab',
  'd6b761aae74f424ccf8ce44a9a871ffb8007c3cdd0513b018810632cd9ff373b',
  'b05cabfc3fdb111eb1eff9eca2a0d2ff2f5383bd342212450656a2bc1f4253e3',
  '53a6157e3a2e4f1fd7e918201a9debf166a44bbff62e1ae03a5fbc073878f0c8',
  'd75207b1d1505e741f142f371a56348f40eaca37f29d847386cd13219f1cf114',
  '94095e3411478dae82396df115c9747445730da51d9796af07e7f22e4cfcdab7',
  'e8ad78a16d4bcf22b8e21215e83799a3da172d4cbf1ebb9791d68ebfb33d66dd',
  '4dc1df2687dbc073e4507de0e8d55016ad001398ef1163693ab77e1bbccb594e',
  '17158f164030d9bbd1074fa687481aaac3d0219481a3ba90d5651f3a7d043564',
  '620551de1616824b7dcf8f2a0cc464b324354f5636216e6988b23b1542cf6eca',
  '052670eb79c6f29e478027277a0b22649c9522f6ea2ed4c769b5450b4f28d5cb',
  '7933bbaa1891d0846ef9b856d49faffe453160de08e76788351e00cd51b7f503',
  'f2819a2f94ee19e961a231de0550b01cad358cc57467b12b3d89421ec7d8e94a',
  'bcd23152a26dfd80f4fbe5d023035b06deef7937199b6484ccf6f58ba2d0319e',
  '804158629a67b8d44e7d27c6db1e753af9adae8ca77e2860f60b733bf234dd1d',
  '67d615d905e21a56455bb433a0def8f24a489129835e7ec6ee69a058d3f9db50',
  'd882f61c41ab83e9e0173a58ea7c6145078f27f68119db7f7bda10868a9b532d',
  '92559d9e4a986cf7761112f126b848e7f0a4a11992145b1dba2560f67a08fb67',
  'cf42adb5bec5de170bdef6c68aa95eddb560f536e13e024ca69b7157748d1c72',
  '4033419bf549d80065adfde9cc608662e7f89c4e0ac9b821dfd7163855154f49',
  'fce8c57ef005ad4e5028fbef67b7060ca046cb60d53633e1a6fe7c417b1d8816',
  'c0b1d029e078b36ec29d598f66e15a373bf4c7ceb958a35b9d7f691181fae3d8',
  '54e4caf6749880d8424dc3dcf47a6f4f432847b0a33796f7daf28b6aa488d149',
  'f0b364bc269f4ea19f1415320be0e6b4d70e5b3f3a057ee0def0e2bec62c6afd',
  'c1eb17b08368dc1e5eefa34faf5cb2e7b0aaa2c19683a3002d3a9d4964f9a715',
  '4215248176710dcfbb95c64bcc93890f76806d2f620f424a1f731f3b250c2eb2',
  '7731e3e83479216c74b1d7227c202a29c7859bb6c233e061a0102c9ee1f55382',
  '01b7f21891911662c4201479a3a9bde662d96e75eeaea0d172fefffd5b6ee9cd',
  '9df37b8fa8b3762343f181621673c08ca9fa0d7c99e03d92e7f4e9d512238d88',
  'bc61e263ba928fbaf287bffc9d8e313b2606f7bb1af98c000babcbb0c1766c31',
  'c174f136ce719fb4fd5e7d1d83ea59d33227c000335bc9bca7daf39b0f0ee0cf',
  '24ce8c8608674360137c1e16dfd169b3e3639aebb19a55119bd3b19a978e9f1d',
  '7bca2bc3f7dd7dfad5ea9781cd9d13d7f4e72ec8d4201a7eeff48439cc8b655c',
  '9f6e1c76de653a1bdf0d32e99eb72ae9dc45dcb5946b4236811bce7167dc0b06',
  '7ce9254706a4d348dc27e3de95b4e86a4a59cc6d73bcdc6e3c2b00330647b3ec',
  '8a034b9c1d6cbc468655f6b7f3366dd0c22970106660b9eaef2a4661bef0f19f',
  '3597dcdead67425f6671d98208c599fb80891b2d250dcfbd657840a008d4eed6',
  '9ebd639dd81672ed569dd6f6fa4bbeda3e616014f05a05ad0ef62f40f1e06e87',
  'e4d2b02db4a9e92348c051966743f5228a8e994d3c00bf870ca988ddb59f2eab',
  'c15e52a57b40ab3959b216d36d916bc65a98035c7baeff6a59d185339af0d7ba',
  '27f1444fe97fc3220c227de22ad77499cdfe1f030ed4f4fd056aa2ab565024f0',
  '2fe1d0eef5be1295c3731e0d724d7ac6028152ae016f63a25ecea297cd693e6f',
  '359761ec618dea3b7caf59b5bdcb45956fad778121ce2fe00e1b5f8142131bf1',
  'dcb6e17ca13c1c2ce57b3d929033b31c5a4f7981a86b1815f6e9422d208ae9e4',
  'f61d1f188add0960e2ad21c9dbfd95b662422baa844c6b354006c2801da44ab3',
  '1406d28eee1b8f280396af72039bedec63d9a75bca73bd93913d37c938333394',
  '18ca3bd9a918b3b843f3b857d11f7e82a448627cceff47625973f4f327dac9d5',
  'f66d8c119dfbc7d22873236b3174f7596babd33d43c6dd61629e2a433d064e26',
  'f5ef95252982bc89df1f2c046fa595ed500227f09ddeb215164dcdf21d381e50',
  '3f1d5d96e3f82ff7a91e070bbcf59a042f9e4f865f8bab7b46649d13c117764d',
  '0e69e475ab217a6d4d474e95b4a9253ff6cafa840815915e67170e0993580802',
];

// ----- what a run compares, as test/genesis-ares-oracle.cpp writes it -----

const FRAME = 400000; // more ticks than a frame has

export function saw(design: ReturnType<typeof elaborate>, run: Run): Uint8Array {
  const s = new Session(design, wasm);
  s.load('cartridge', run.rom());
  s.setInput('pad1', BigInt(run.held ?? 0));
  let shown = s.run(FRAME, { untilFrame: true }).frames[0];
  for (let k = 1; k < run.frames; k++) shown = s.run(FRAME, { untilFrame: true }).frames[0];
  const memory = (path: string): number[] => {
    const slot = s.machine.memSlot(path);
    const cells = new Uint32Array(s.design.mems[slot].size);
    s.machine.copyMemory(slot, cells);
    return Array.from(cells);
  };
  const half = (v: number[]): number[] => v.flatMap((x) => [x >> 8, x & 0xff]);
  const picture = [shown.width & 0xff, shown.width >> 8, shown.height & 0xff, shown.height >> 8];
  for (let k = 0; k < shown.width * shown.height * 4; k += 4) picture.push(shown.rgba[k], shown.rgba[k + 1], shown.rgba[k + 2]);
  const kept = run.kept ? memory('board.cart.ram') : [];
  const lanes = run.kept?.lanes;
  return Uint8Array.from([
    ...picture, ...memory('board.ram'), ...memory('board.zram'), ...memory('board.vdp.vram'),
    ...half(memory('board.vdp.cram').map((c) => ((c >> 1) & 7) | (((c >> 5) & 7) << 3) | (((c >> 9) & 7) << 6))), ...half(memory('board.vdp.vsram')),
    ...(lanes === 'upper' || lanes === 'lower' ? kept.filter((_, k) => (k & 1) === (lanes === 'lower' ? 1 : 0)) : kept).slice(0, run.kept?.length ?? 0),
  ]);
}

// The design for a run: the console of its region.
export const rootOf = (run: Run): string => `genesis(PAL = ${run.region === 'PAL' ? 1 : 0}, JAPAN = ${run.region === 'NTSC-J' ? 1 : 0}, SIX = ${run.pads ? 1 : 0})`;

export const genesisAres: Check = {
  id: 'genesis-ares',
  machine: 'genesis',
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
