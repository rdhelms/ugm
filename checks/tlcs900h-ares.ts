// The TLCS-900/H (machines/tlcs900h, root tlcs900h_bench) against that of ares (https://github.com/ares-emulator/ares,
// ISC) at revision ARES_REVISION. The corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A
// case is an instruction with registers, flags, control registers, settings of the chip selects and, now and then,
// interrupts that ask, some of which start the micro DMA; its memory holds, beside its code, instructions of one byte,
// most of which push registers or flags. Both processors run STATES states from each, and every transfer is compared:
// its state, its direction, its width, its address and its value.
//
// The instructions are those of a page and a byte: the first byte (page 0), or the second byte after a first byte that
// names a register or memory (the other pages). The unit of the result is the 16 bytes with the same high digit, and
// each has the SHA-256 of the transfers of its cases as ares gives them, driven by test/tlcs900h-ares-oracle.cpp;
// test/tlcs900h-ares.test.ts compiles ares at that revision (fetched at test time, never stored here) and requires that
// it gives exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// Not compared, because machines/tlcs900h follows MAME, or Toshiba leaves the case undefined, or C++ leaves the order
// of ares's accesses open: the flags after a division and after TSET (the case's next instruction sets every flag);
// bit numbers above 15 of STCF; the last byte of a DMA channel's mode, set alone; the code of
// a word or long register that is not a multiple of its size; and MULA. Nor what follows once ares's count of the time
// that is left for fetching goes past its 8 bits, which takes a longer run than these.

import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { wasm } from '../src/wasm.ts';

export const ARES_REVISION = '99a40a48677075c4b6b120ef69c656fe48fbed98';
export const FILES = ['machines/tlcs900h/bench.ugm', 'machines/tlcs900h/tlcs900h.ugm'];
export const STATES = 70;
const CASES = 24; // of each instruction

export const PAGES = ['first byte', 'byte register', 'word register', 'long register', 'from byte', 'from word', 'from long', 'to memory'] as const;
const hex = (v: number): string => v.toString(16).toUpperCase();
export type Unit = { page: number; row: number };
export const UNITS: readonly Unit[] = PAGES.flatMap((_, page) => Array.from({ length: 16 }, (_, row) => ({ page, row })));
const nameOf = (u: Unit): string => `${PAGES[u.page]}, ${hex(u.row)}0-${hex(u.row)}F`;

function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}

// Pushes of the status, of the long registers, of the words, of A and F; changes of the carry and of the bank; EX F,F'.
const FILLERS = [0x02, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e, 0x3f, 0x02, 0x2b, 0x2f, 0x14, 0x18, 0x10, 0x11, 0x12, 0x13, 0x0c, 0x0d, 0x16, 0x00];

export function memory(): Uint8Array {
  const next = sequence(0x900);
  return Uint8Array.from({ length: 65536 }, () => FILLERS[next(FILLERS.length)]);
}

const EDGES = [0, 1, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff, 0x7fffffff, 0x80000000, 0xffffffff];

// Each a list of numbers, in the order in which the driver reads them.
export type Case = {
  registers: number[]; // the 20 registers, then the counts of the DMA's channels, their sources and their targets
  words: number[]; // the status, F' and the interrupt nesting count
  places: number[]; // the 5 of the bus controller, its 4 starts, its 4 masks and whether CS2 is everywhere
  asks: number[]; // the interrupts that ask (0 to 24, vector 20h + 4n), a level for each of the 25, and 4 vectors for the DMA
  pc: number;
  code: number[];
};

const divides = (page: number, b: number): boolean => (page >= 1 && page <= 6 && b >= 0x50 && b < 0x60) || (page >= 1 && page <= 3 && (b === 0x0a || b === 0x0b));
const testsAndSets = (page: number, b: number): boolean => (page >= 1 && page <= 3 && b === 0x34) || (page === 7 && b >= 0xa8 && b < 0xb0);
const storesCarry = (page: number, b: number): boolean => (b === 0x2c && page !== 0) || (page >= 1 && page <= 3 && b === 0x24);

export function cases(u: Unit): Case[] {
  const out: Case[] = [];
  for (let b = u.row * 16; b < u.row * 16 + 16; b++) {
    if (u.page === 2 && b === 0x19) continue; // MULA
    const next = sequence((u.page * 256 + b + 1) * 0x9e3779b1);
    for (let k = 0; k < CASES; k++) out.push(oneCase(u.page, b, next));
  }
  return out;
}

function oneCase(page: number, b: number, next: (n: number) => number): Case {
  const long = (): number => (next(0x10000) * 0x10000 + next(0x10000)) >>> 0;
  const plain = divides(page, b) || (page === 0 && b >= 0x80);
  const value = (): number => (!plain && next(4) === 0 ? EDGES[next(EDGES.length)] : next(3) === 0 ? next(64) : long());
  const registers = Array.from({ length: 20 }, value);
  if (storesCarry(page, b)) for (const k of [0, 4, 8, 12]) registers[k] = (registers[k] & 0xffffff0f) >>> 0;
  if (next(2) === 0) for (const k of [1, 5, 9, 13]) registers[k] = ((registers[k] & 0xffff0000) >>> 0) + next(5);
  for (let k = 0; k < 4; k++) registers.push(next(8) * 0x40000 + next(4) * 0x10000 + (next(2) === 0 ? 1 : next(0x10000)));
  for (let k = 0; k < 8; k++) registers.push(long());
  const status = 0x8800 | next(0x10000);
  const words = [status & 0xfbd7, next(256) & 0xd7, next(0x10000)];
  const places = Array.from({ length: 5 }, () => next(16));
  for (let k = 0; k < 4; k++) places.push(next(256));
  for (let k = 0; k < 4; k++) places.push(next(4) === 0 ? 0xffffff : next(0x40) * 0x10000 + 0xffff);
  places.push(next(2));
  const quiet = divides(page, b) || testsAndSets(page, b) || next(6) !== 0;
  const asks = [quiet ? 0 : (1 << next(25)) | (1 << next(25)), ...Array.from({ length: 25 }, () => next(8)), ...Array.from({ length: 4 }, () => (next(2) === 0 ? 0 : 0x20 + 4 * next(21)))];
  const pc = next(4) === 0 ? long() : next(3) * 0x10000 + 0x4000 + next(0x7000);
  const code: number[] = [];
  const size = (page - 1) % 3;
  if (page === 0) {
    code.push(b);
    if (b >= 0x80 && b !== 0xf7) for (let k = 0; k < 4; k++) code.push(next(3) === 0 ? [3, 7, 0x13, 0xe0, 0xe4, 0xf1][next(6)] : safe(next));
    if (b === 0xd7) code[1] &= 0xfe;
    if (b === 0xe7) code[1] &= 0xfc;
  } else if (page <= 3) {
    if (next(3) === 0) code.push(0xc7 + size * 16, (next(4) === 0 ? next(256) : next(2) === 0 ? 0xd0 + next(48) : next(64)) & (0x100 - (1 << size))); else code.push(0xc8 + size * 16 + next(8));
    code.push(b);
  } else {
    const wide = page === 7 ? 3 : page - 4;
    const long8 = (): number => (next(8) === 0 ? next(256) : next(3) === 0 ? next(64) : 0xd0 + next(48));
    switch (next(9)) {
      case 0: case 1: code.push(0x80 + wide * 16 + next(8)); break;
      case 2: code.push(0x88 + wide * 16 + next(8), next(256)); break;
      case 3: code.push(0xc0 + wide * 16, next(256)); break;
      case 4: code.push(0xc1 + wide * 16, next(256), next(256)); break;
      case 5: code.push(0xc2 + wide * 16, next(256), next(256), next(256)); break;
      case 6: code.push(0xc3 + wide * 16, ...(next(2) === 0 ? [long8() & 0xfc] : [(long8() & 0xfc) | 1, next(256), next(256)])); break;
      case 7: code.push(0xc3 + wide * 16, next(2) === 0 ? 3 : 7, long8(), long8()); break;
      default: code.push(0xc4 + wide * 16 + next(2), long8());
    }
    code.push(b);
  }
  if (page >= 1 && page <= 3 && (b === 0x2e || b === 0x2f)) {
    const c = next(5) === 0 ? 0x3c + next(4) : next(4) === 0 ? next(256) : next(0x30);
    code.push(c === 0x2e && size === 0 ? 0x2c : c);
  }
  if (storesCarry(page, b) && b === 0x24) code.push(next(16));
  if (page >= 1 && page <= 6) {
    // A divisor in the code; and then, as after TSET, a comparison, which sets every flag.
    if (divides(page, b) && b < 0x10) for (let k = 0; k <= size; k++) code.push(next(256));
  }
  if (divides(page, b) || testsAndSets(page, b)) {
    if (b === 0x34) code.push(next(256));
    code.push(0xc9, 0xcf, next(256));
  } else {
    for (let k = 0; k < 5; k++) code.push(page === 0 && b >= 0x80 ? safe(next) : next(3) === 0 ? FILLERS[next(FILLERS.length)] : page === 0 || code.length < 3 ? next(0x80) & 0x3f | 0x28 : FILLERS[next(FILLERS.length)]);
  }
  return { registers, words, places, asks, pc, code };
}

// A byte that begins no instruction which is left out, and tells none on any page.
function safe(next: (n: number) => number): number {
  for (;;) {
    const v = next(256);
    if (![0x0a, 0x0b, 0x19, 0x24, 0x2c, 0x2e, 0x34].includes(v) && !(v >= 0x50 && v < 0x60) && !(v >= 0xa8 && v < 0xb0)) return v;
  }
}

// A transfer: its state, whether it writes (1) and moves two bytes (2), its address and its value.
export type Moved = [state: number, kind: number, address: number, value: number];

export function bytes(moved: readonly Moved[][]): Uint8Array {
  const out: number[] = [];
  for (const one of moved) {
    for (const [state, kind, address, value] of one) out.push(state, kind, address & 0xff, (address >> 8) & 0xff, address >> 16, value & 0xff, value >> 8);
    out.push(0xff);
  }
  return new Uint8Array(out);
}

const BITS = [['cf', 0], ['nf', 1], ['vf', 2], ['hf', 4], ['zf', 6], ['sf', 7]] as const;

export class Runner {
  private readonly m: Executor;
  private readonly image = memory();
  private readonly changed = new Set<number>();

  constructor(m: Executor) {
    this.m = m;
    m.writeMemory(m.memSlot('ram'), Uint32Array.from(this.image));
  }

  run(c: Case): Moved[] {
    const { m, changed } = this;
    const ram = m.memSlot('ram');
    for (const a of changed) m.setMemValue(ram, a, BigInt(this.image[a]));
    changed.clear();
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    const fill = (name: string, from: number[]): void => m.writeMemory(m.memSlot(`cpu.${name}`), Uint32Array.from(from));
    fill('x', c.registers.slice(0, 20));
    fill('dmam', c.registers.slice(20, 24));
    fill('dmas', c.registers.slice(24, 28));
    fill('dmad', c.registers.slice(28, 32));
    fill('places', c.places.slice(0, 5));
    fill('starts', c.places.slice(5, 9));
    fill('masks', c.places.slice(9, 13));
    fill('levels', [...Array<number>(8).fill(0), ...c.asks.slice(1, 26)]);
    fill('dma_starts', c.asks.slice(26, 30));
    const set = (name: string, v: number | bigint): void => m.setReg(`cpu.${name}`, BigInt(v));
    const [status, alternate, nest] = c.words;
    for (const [name, bit] of BITS) set(name, (status >> bit) & 1);
    set('rfp', (status >> 8) & 3);
    set('iff', (status >> 12) & 7);
    set('alternate', alternate);
    set('intnest', nest);
    set('everywhere', c.places[13]);
    set('pending', BigInt(c.asks[0]) << 8n);
    set('look', 1);
    set('pc', c.pc);
    c.code.forEach((b, k) => {
      const a = (c.pc + k) & 0xffff;
      m.setMemValue(ram, a, BigInt(b));
      changed.add(a);
    });
    const at = (name: string): number => m.signalSlot(`cpu.${name}`);
    const [ends, store, wide, addr, din, dout] = ['ends', 'store', 'wide', 'addr', 'din', 'dout'].map(at);
    const out: Moved[] = [];
    // The processor starts in the first tick, and moves its first byte in the second or later.
    for (let t = 0; t <= STATES; t++) {
      m.settle();
      if (m.signalNumber(ends) === 1) {
        const two = m.signalNumber(wide);
        const writes = m.signalNumber(store);
        const address = m.signalNumber(addr);
        out.push([t - 1, writes + 2 * two, address, m.signalNumber(writes === 1 ? dout : din) & (two === 1 ? 0xffff : 0xff)]);
        if (writes === 1) changed.add(address & 0xffff).add((address + 1) & 0xffff);
      }
      m.clock();
    }
    return out;
  }
}

// What ares gives for each unit: the SHA-256 of `bytes`, its first 8 bytes in hexadecimal digits.
export const ARES_SAW: readonly string[] = [
  '7747a03357c0e5aa', '12b1f16a2927b22c', 'aaf3e2b65c5234dd', '089c5c3d3e336c2e', 'bbcf32352235c790', '8353f9d1a471e435',
  '2e2f171636e09601', '7ee650edeeff469a', 'f9203bdb08a8a460', '7e6db2f449b77f37', '6c97a5490ace5eaf', '8c644b7dde8eea6b',
  '0ef298fd4e264526', 'd12115002bb5693e', '81182fade904a6e7', '3717a6905825f53d', '1c3a1d6264e11690', 'c8607e813e720864',
  '2528031d2a9824d4', '56739a71179c3bb2', 'd514baa5a2138242', '17badedc3d74c6c1', '1ef984933a00aeb5', 'fdefc2da032cc1b2',
  '911867182cfaf7d2', '684b75d55b7bbb91', '82736304acfefddf', '794e25cffb3103a1', '51f222b10b6e1ada', '3fea0fbea1620858',
  'fd6be15290ac8ace', 'e354adf35f7ce805', '1c1854b87dd0d742', 'ee761d417164a748', '6548da842d4af443', 'd038772541595dcf',
  'aa6c9dcc0b46a1b7', '67002101eee3768a', '8c10a34ad4209c6d', 'a6e84cd8d7a1a483', 'd7866093c195f4b5', '05a6d7a4ad4606d0',
  '9b21a0ed1769e2c3', '44ef07fe475407c4', 'bb6c1acfbe0b7070', 'a46965e34be32f69', 'b7019a269753bd56', 'a217d12ebbd8de72',
  'a0a190f5ac472087', '083f74128bdaaee1', '56bcec0d29b550eb', 'a80bf145a8cb58f0', '0f3c9b7171c227dc', '2571f20bf29a17bc',
  '63f3497fab0eb2ea', '5ffca0e1356ed07e', 'b47667c4eea61815', '3b33fa2e490bc181', '91955e114fe9fd78', '8e6cf65390c74329',
  '5b9b3987a27b804f', '40eacfe3cfee4f44', '737c86b5f0d79360', '17cd8da0ade1cea5', '7871841fcbb653b9', '6efd7e2b448b5613',
  '99e5458f53fad3e6', 'dee874b5b71ec279', 'f781ea894a48bcc7', '0092fc16d6116aec', '0709705ac3d78f89', '6e674b87b5bfcd22',
  'f19fc9060b015a4c', '6fb1ccacf61886fd', '7c5028824d060ff8', '5d99c831e5f9e10c', '4f4253a6a02030e9', 'c9b1ddb1f93a0d24',
  '5d60d368ecc0abb9', 'e016cbcb0cf98bad', 'dc895a40aa615515', '5f5df8d4bdcd0688', '6107270bcff57249', 'ff6178742c6612ac',
  '5c57aa0ecdefa14d', '73b95f80c8afbc1c', 'aa4dedfba67d8c8b', '868b9b7e69e41587', '0e78346d1c5fdb02', '605ad58de0e3a497',
  '2f49c5a72423d313', '969685d8808c8c81', '6c79636c2fe7084b', '4b43c47e50265a81', '27175e547dbe10ff', 'b61e9a38f54f949e',
  'a9a938463053241c', 'd175efa702090eb4', 'cd6864d5d5fae65a', '488cb08cf6aed937', 'b5101ab49360e9c1', 'f9245f8426f56ac3',
  'c00a539ef931fb34', '60af7353597aad55', '077cf86a9b117900', '8965dca023fd8cfc', 'a4378f955abfe21b', '009dff4860933ac6',
  '583a51aadb0165c0', '57b36641528a6cb4', 'ad465e7923a691b4', 'cc18fb5c64af3771', '56cd8a9871b8cb92', '589bdc17631bcfa8',
  '39dcd7ee2ac6941c', '98b9ae74ee717471', '44ef4471ab2a858f', '286c4bcdebad4392', '2e244e34f9c915b9', 'd34c933d364c971d',
  '38ac1d844b10b1a2', 'd99564c43715b990', '9a008edff0a56436', '01d1bde0af995687', 'b3363e21e2c6b976', '85f6b33c3adf701b',
  'd4e83f270740c835', '23a827e0e9b25c8b',
];
export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);

export const tlcs900hAres: Check = {
  id: 'tlcs900h-ares',
  machine: 'tlcs900h',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 'tlcs900h_bench')));
    const items = UNITS.map((u, k): ItemResult => {
      const ok = digest(bytes(cases(u).map((c) => runner.run(c)))) === ARES_SAW[k];
      return { id: nameOf(u), passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the transfers differ from those that ares\'s processor makes'] };
    });
    return { check: 'tlcs900h-ares', unit: '16 instructions', items };
  },
};
