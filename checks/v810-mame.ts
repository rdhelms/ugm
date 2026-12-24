// The V810 (machines/v810, root v810_bench) against MAME's (src/devices/cpu/v810, BSD-3-Clause) at MAME_REVISION. The
// corpus is UGM's own: this file makes the cases from a pseudo-random sequence. A case is an instruction, with
// registers and 256 bytes of memory, seen at every address, and, at the instruction's own, its four bytes. Both
// processors run it to the start of the next, and what is compared is a store's address and value, then the registers,
// the program counter, the status, the registers that save them, and all of the memory. The units are the instructions,
// and `interrupts`, a MOV before which each of the 16 levels may ask. Each has the SHA-256 of its cases as MAME gives
// them, driven by test/v810-oracle.cpp; test/v810.test.ts compiles MAME's at that revision (fetched at test time, never
// stored here) and requires that it gives exactly these hashes. The check runs the cases on the WebAssembly tier.
//
// Not compared: the clocks; the flags of UNSAID, which MAME says in its source that it does not give, or gives in
// another way than the Sacred Tech Scroll, whose words machines/v810/v810.ugm follows; and the instructions of which the
// same is true: CVT.SW, MPYHW, the searches in bit strings, CAXI, REV, TRAP, HALT, LDSR, STSR, and all exceptions but
// the interrupts. checks/v810-results.ts has those, but for HALT.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import type { Executor } from '../src/executor.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';

export const V810_FILES = ['machines/v810/bench.ugm', 'machines/v810/v810.ugm'];
const CASES = 256; // of each unit

// An instruction: bits 15..10 of its first halfword, and for those with a second operation its number.
type Unit = { name: string; op: number; second?: number };
const FLOATS = ['ADDF.S', 'SUBF.S', 'MULF.S', 'DIVF.S', 'CMPF.S'];
const plain = (text: string): Unit[] => text.split(' ').map((s) => { const [name, op] = s.split(':'); return { name, op: parseInt(op, 2) }; });
const UNITS_OF: Unit[] = [
  ...plain('MOV:000000 ADD:000001 SUB:000010 CMP:000011 SHL:000100 SHR:000101 JMP:000110 SAR:000111 MUL:001000 DIV:001001 MULU:001010 DIVU:001011'),
  ...plain('OR:001100 AND:001101 XOR:001110 NOT:001111 MOV-imm:010000 ADD-imm:010001 SETF:010010 CMP-imm:010011 SHL-imm:010100 SHR-imm:010101'),
  ...plain('CLI:010110 SAR-imm:010111 RETI:011001 SEI:011110 Bcond:100000 MOVEA:101000 ADDI:101001 JR:101010 JAL:101011 ORI:101100 ANDI:101101'),
  ...plain('XORI:101110 MOVHI:101111 LD.B:110000 LD.H:110001 LD.W:110011 ST.B:110100 ST.H:110101 ST.W:110111 IN.B:111000 IN.H:111001 IN.W:111011'),
  ...plain('OUT.B:111100 OUT.H:111101 OUT.W:111111'),
  ...['ORBSU', 'ANDBSU', 'XORBSU', 'MOVBSU', 'ORNBSU', 'ANDNBSU', 'XORNBSU', 'NOTBSU'].map((name, k) => ({ name, op: 31, second: 8 + k })),
  ...([['CMPF.S', 0], ['CVT.WS', 2], ['ADDF.S', 4], ['SUBF.S', 5], ['MULF.S', 6], ['DIVF.S', 7], ['XB', 8], ['XH', 9], ['TRNC.SW', 11]] as const)
    .map(([name, second]) => ({ name, op: 62, second })),
  { name: 'interrupts', op: 0 },
];
export const UNITS: readonly string[] = UNITS_OF.map((u) => u.name);

// The flags that are not compared, as bits of the status: FPR 10h, CY 8, OV 4, S 2, Z 1.
const UNSAID: Record<string, number> = {
  MUL: 0xf, MULU: 0xf, DIV: 4, DIVU: 4, 'CMPF.S': 0x10, 'CVT.WS': 0x18, 'ADDF.S': 0x18, 'SUBF.S': 0x10, 'MULF.S': 0x18, 'DIVF.S': 0x18, 'TRNC.SW': 0x13, ORI: 2, XORI: 2,
};

export type Case = {
  code: number[]; // two halfwords
  shift: number;  // how far the image of the memory is turned
  lines: number;  // the levels that ask for an interrupt, a bit each
  unsaid: number;
  words: number[]; // r1 to r31, pc, psw, eipc, eipsw, fepc, fepsw, ecr
};
const WORDS = ['pc', 'psw', 'eipc', 'eipsw', 'fepc', 'fepsw', 'ecr'];

export function sequence(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s % n;
  };
}
export const image = (): Uint8Array => { const next = sequence(0x810); return Uint8Array.from({ length: 256 }, () => next(256)); };

const EDGES = [0, 1, 2, 0x7fffffff, 0x80000000, 0x80000001, 0xfffffffe, 0xffffffff];

export function cases(unit: string): Case[] {
  const k = UNITS.indexOf(unit);
  const { name, op, second } = UNITS_OF[k];
  const next = sequence((k + 1) * 0x9e3779b1);
  const any = (): number => (next(0x10000) * 0x10000 + next(0x10000)) >>> 0;
  const word = (): number => (next(4) === 0 ? EDGES[next(8)] : next(4) === 0 ? next(64) : any());
  // A number whose exponent is far enough from both ends that no result of two is beyond them.
  const real = (): number => (((next(2) << 31) | ((96 + next(8) * next(8)) << 23) | next(0x800000)) >>> 0);
  return Array.from({ length: CASES }, (): Case => {
    const words = Array.from({ length: 31 }, word);
    let [one, two] = [next(32), next(32)];
    let low = next(0x10000);
    if (name === 'SHL') { // MAME leaves two flags alone when it shifts by 0
      if (one === 0) one = 1 + next(31);
      if (two === 0) two = 1 + next(31);
      words[one - 1] = (words[one - 1] | 1) >>> 0;
    }
    if (name.startsWith('MUL') && two === 30) two = 29; // MAME keeps the upper half when both go to r30
    if (name.startsWith('DIV') && name !== 'DIVF.S') {
      if (one === 0) one = 1 + next(31);
      if (two === 0) two = 1 + next(31);
      if (words[one - 1] === 0) words[one - 1] = 1 + next(1000);
      if (words[one - 1] === 0xffffffff && words[two - 1] === 0x80000000) words[two - 1] = 5;
    }
    if (FLOATS.includes(name) || name === 'TRNC.SW') {
      one = 1 + next(31);
      two = 1 + next(31);
      words[one - 1] = real();
      if (one !== two) words[two - 1] = next(8) === 0 ? (words[one - 1] ^ (next(2) << 31)) >>> 0 : real();
    }
    if (op === 31) {
      one = second!;
      [words[25], words[26], words[27]] = [any(), any(), 1 + next(80)];
      // The two strings lie in different halves of the memory.
      words[28] = ((any() & ~0xff) | (4 * next(28)) | next(4)) >>> 0;
      words[29] = ((any() & ~0xff) | 0x80 | (4 * next(28)) | next(4)) >>> 0;
    }
    if (op === 62) low = (second! << 10) | next(0x400);
    const first = op === 32 ? 0x8000 | next(0x2000) : (op << 10) | (two << 5) | one;
    const busy = next(2) << (12 + next(4));
    const psw = (next(16) << 16) | (name === 'interrupts' ? busy & 0xd000 : next(2) << 15 | next(2) << 14 | next(2) << 12) | next(0x400);
    return {
      code: [first, low], shift: next(256), lines: name === 'interrupts' ? next(0x10000) & next(0x10000) : 0, unsaid: UNSAID[name] ?? 0,
      words: [...words, (any() & 0x7ffffffe) >>> 0, psw, any() & ~1, next(0x100000) & 0xff3ff, any() & ~1, next(0x100000) & 0xff3ff, next(0x10000)].map((v) => v >>> 0),
    };
  });
}

const bytesOf = (words: number[]): number[] => words.flatMap((v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]);
// A case as test/v810-oracle.cpp reads it.
export const caseBytes = (c: Case): number[] => bytesOf([c.code[0] | (c.code[1] << 16), c.shift, c.lines, c.unsaid, ...c.words].map((v) => v >>> 0));
export const SIZE = 4 * (2 + 31 + WORDS.length) + 256; // the bytes that a case gives

// Runs one instruction of a V810 whose memory is `read` and `write`, from the state that its registers hold, or, for a
// bit string, until the string has ended.
export class Bench {
  readonly m: Executor;
  private readonly r: number;
  private readonly signals: Record<string, number>;
  constructor(m: Executor) {
    this.m = m;
    this.r = m.memSlot('cpu.r');
    this.signals = Object.fromEntries(['request', 'rw', 'addr', 'size', 'dout'].map((n) => [n, m.signalSlot(`cpu.${n}`)]));
  }
  start(words: number[]): void {
    const { m } = this;
    m.design.regs.forEach((r, i) => m.setRegValue(i, r.init));
    m.writeMemory(this.r, Uint32Array.from([0, ...words.slice(0, 31)]));
    WORDS.forEach((n, k) => m.setReg(`cpu.${n}`, BigInt(words[31 + k])));
  }
  words(): number[] {
    const r = new Uint32Array(32);
    this.m.copyMemory(this.r, r);
    return [...r.subarray(1), ...WORDS.map((n) => Number(this.m.reg(`cpu.${n}`)))];
  }
  // read: the word that holds an address; write: an address, the size (0 a byte, 1 a halfword, 2 a word) and the register.
  run(read: (a: number) => number, write: (a: number, size: number, v: number) => void, whole: boolean): void {
    const { m, signals } = this;
    const signal = (n: string): number => m.signalNumber(signals[n]) >>> 0;
    const pc = m.reg('cpu.pc');
    for (let k = 0, begun = 0; k < 400; k++) {
      m.settle();
      if (signal('request')) {
        // The first request in stage 1 reads this instruction, and the next one that after it.
        if (m.reg('cpu.stage') === 1n && begun++ > 0 && (!whole || m.reg('cpu.pc') !== pc)) return;
        if (signal('rw')) write(signal('addr'), signal('size'), signal('dout'));
        else m.setInput('data', BigInt(read(signal('addr'))));
      }
      m.setReg('cpu.until', m.reg('cpu.now')); // one clock is given in each tick: no instruction runs after another
      m.settle();
      m.clock();
    }
  }
}

export class Runner {
  private readonly bench: Bench;
  private readonly image = image();
  constructor(m: Executor) { this.bench = new Bench(m); }

  // The store's address and value, the words, and the memory.
  run(c: Case): Uint8Array {
    const memory = Uint8Array.from(this.image, (_, k) => this.image[(k + c.shift) & 255]);
    const { bench } = this;
    const pc = c.words[31];
    const code = bytesOf([(c.code[0] | (c.code[1] << 16)) >>> 0]);
    const byte = (a: number): number => ((a - pc) >>> 0 < 4 ? code[(a - pc) >>> 0] : a >= 0xfffffe00 ? code[a & 3] : memory[a & 255]);
    const store = [0, 0];
    bench.start(c.words);
    const level = 31 - Math.clz32(c.lines);
    bench.m.setInput('irq', c.lines ? 1n : 0n);
    bench.m.setInput('level', BigInt(Math.max(level, 0)));
    const strings = c.code[0] >> 10 === 31;
    bench.run(
      (a) => { const w = (a & ~3) >>> 0; return (byte(w) | (byte(w + 1) << 8) | (byte(w + 2) << 16) | (byte(w + 3) << 24)) >>> 0; },
      (a, size, v) => {
        const value = size === 0 ? v & 0xff : size === 1 ? v & 0xffff : v;
        if (!strings) store.splice(0, 2, a, value);
        for (let k = 0; k < 1 << size; k++) memory[(a + k) & 255] = (value >>> (8 * k)) & 255;
      }, strings);
    const words = bench.words();
    words[32] = (words[32] & ~c.unsaid) >>> 0;
    return Uint8Array.from([...bytesOf([...store, ...words]), ...memory]);
  }
}

// What MAME gives for each unit of UNITS: the SHA-256 of its cases, its first 8 bytes in hexadecimal digits.
export const MAME_SAW: readonly string[] = [
  '7907b8f473e7a897', 'bf967fb033116f40', 'b60dfba8f170cb07', 'a2e124d7da0526d7', 'ba4228cf39e125a1', '6be95576362534d7',
  'da8491a3253b0c38', '6fda1c010e78012b', '5b815436a7b7a712', 'aaa254112499ba41', '25cd00629df5760d', '238914f2f1517866',
  'f7d8a304147df8a4', 'f312a36b9b47fa59', '30815b735a4dae94', '7234ba118ce018a0', '46611683c303de10', 'ecced5f19464227e',
  '63c42199ff681c7c', '550769302f101174', 'b80df7943d86fec0', 'a2bbe6e9196ab05e', 'f870158b1cfebd72', 'bd8d77f12f3c22fb',
  'c05dc609b909ad2c', 'a9b925f536eb995f', 'fb3cb6d06c30a820', '14f73ebaee584583', '37643ffe29614a1f', 'ff90ce31a28961df',
  '56662fd636f0852a', '23e2975867d7fdc4', '274c51a413917f94', '853ce418b9d0edb8', '9ef9f43d4e37ab6b', '17f91b474770d1a8',
  '8e42025e0d48e889', 'de520e55613279df', '922ccb3c4cf3c269', 'f3e4b006606abb2c', 'a7e03f32efdd85da', 'fd785e9ac879af32',
  '26fb9b3a8bffdb32', '8c8e5c3525e62e7b', 'ed36e7da29d3179b', '2a166dfa7424d91f', 'a62cb16686cf8e2e', 'e7aca8bb0e8695eb',
  '8481e52c2713e626', 'e85689a95dcc910f', '59f0c201186fbaec', 'ad1f9ffa309c90e3', 'd17b64525effbff9', '49b1f43f67347473',
  '025d8968b113a48b', 'a25692498cf3b6e0', '3a88fd9771a00976', '5421c6e655847bf6', '7be892e4bcf3b996', 'cace66efa6a3bd28',
  '1a726d39f83ada69', 'e04f0e3e9ff4ef94', 'dd27bb6097cf715a', '7c18be823c2a470d', 'd79ad683a6a509a8',
];

export const digest = (b: Uint8Array): string => sha256(b).slice(0, 16);
export function together(list: Case[], runner: Runner): Uint8Array {
  const out = new Uint8Array(list.length * SIZE);
  list.forEach((c, k) => out.set(runner.run(c), k * SIZE));
  return out;
}

export const v810Mame: Check = {
  id: 'v810-mame',
  machine: 'v810',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(V810_FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const runner = new Runner(wasm(elaborate(sources, 'v810_bench')));
    const items = UNITS.map((unit, k): ItemResult => {
      const ok = digest(together(cases(unit), runner)) === MAME_SAW[k];
      return { id: unit, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['what it does differs from what MAME\'s does'] };
    });
    return { check: 'v810-mame', unit: 'instruction', items };
  },
};
