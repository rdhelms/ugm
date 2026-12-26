// machines/arm946e-s with V5 = 1, the ARM946E-S, against the ARM9 of SkyEmu (https://github.com/skylersaleh/SkyEmu, MIT) at
// revision SKYEMU_REVISION.
//
// The corpus is UGM's own: random instructions of each form, each run from a random state (every register of every
// mode, the flags, the mode) with 16 KiB of random memory that is found at every address. Compared are, after each
// instruction, every register of every mode and all status registers, and after each unit's last instruction the
// memory. How long an instruction takes is not compared. Each unit has the SHA-256 of those bytes as SkyEmu gives them,
// driven by test/skyemu-arm9-oracle.c; test/arm946e-s-skyemu.test.ts compiles SkyEmu's processor at that revision (fetched
// at test time, never stored here) and requires that it gives exactly these hashes. The unit of the result is a form of
// instruction.
//
// The corpus leaves out what the ARM Architecture Reference Manual (ARM DDI 0100E) calls unpredictable, instructions that no
// processor of version 5TE has, the coprocessors' and BKPT, and where SkyEmu departs from that manual: MUL and MLA that set flags clear
// Q in SkyEmu, and Thumb's MUL also C, so both are 0 before them; SMLALxy loses the upper word when the lower one is
// negative, so it is not; a halfword read at an odd address, which SkyEmu turns; a write to CPSR in user mode, which leaves Q
// in SkyEmu; and Thumb's LDMIA with its base in the list, which SkyEmu moves.

import type { Check, CheckEnv, ItemResult } from '../src/evidence.ts';
import { compiled } from '../src/compile.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Executor } from '../src/executor.ts';
import { sha256 } from '../src/sha256.ts';
import { FILES } from './arm946e-s-singlesteptests.ts';
import { runOnce, unitsOfRun } from './singlestep.ts';

export const SKYEMU_REVISION = 'c40cef7797143a37ae57dc771cd32899e02191f9';
const CASES = 4000; // of each unit
export const MEMORY_WORDS = 4096;

// A state's words, in SkyEmu's order: R0 to R15, CPSR, R8 to R14 of FIQ, R13 and R14 of IRQ, SVC, ABT and undefined mode, and
// the SPSRs of FIQ, IRQ, SVC, ABT and undefined mode. R15 is the address of the instruction about to run.
const PC = 15;
const CPSR = 16;
export const STATE_WORDS = 37;
const [USR, FIQ, IRQ, SVC, ABT, UND, SYS] = [0x10, 0x11, 0x12, 0x13, 0x17, 0x1b, 0x1f];

type Below = (n: number) => number;
type Form = { op: (r: Below, state: Uint32Array) => number; thumb?: true };

const AL = 0xe;
const flip = (r: Below): number => r(2);
const cond = (r: Below): number => (r(4) === 0 ? r(15) : AL);
const arm = (r: Below, bits: number): number => ((cond(r) << 28) | bits) >>> 0;
// Different registers, none of them R15.
function registers(r: Below, n: number): number[] {
  const all = Array.from({ length: 15 }, (_, k) => k);
  return Array.from({ length: n }, () => all.splice(r(all.length), 1)[0]);
}
// Keeps only the bits of a mask in every register but R15.
const mask = (s: Uint32Array, bits: number): void => { for (let k = 0; k < 32; k++) if (k !== PC && k !== CPSR) s[k] = (s[k] & bits) >>> 0; };
const modeOf = (s: Uint32Array): number => s[CPSR] & 31;
const comparison = (op: number): boolean => op >> 2 === 2;
const dataProcessing = (r: Below, operand: number): number => {
  const op = r(16);
  return arm(r, (op << 21) | ((comparison(op) ? 1 : flip(r)) << 20) | (r(16) << 16) | ((comparison(op) ? 0 : r(16)) << 12) | operand);
};

const FORMS: Record<string, Form> = {
  arm_data_immediate: { op: (r) => dataProcessing(r, (1 << 25) | r(4096)) },
  arm_data_shift_by_immediate: { op: (r) => dataProcessing(r, (r(32) << 7) | (r(4) << 5) | r(16)) },
  arm_data_shift_by_register: {
    op: (r, s) => {
      const by = r(15);
      if (flip(r)) s[by] = (s[by] & ~0xff | r(40)) >>> 0;
      return dataProcessing(r, (by << 8) | (r(4) << 5) | 0x10 | r(16));
    },
  },
  arm_mul_mla: {
    op: (r, s) => {
      s[CPSR] &= ~(1 << 27);
      const [d, n, a, m] = registers(r, 4);
      return arm(r, (r(4) << 20) | (d << 16) | (n << 12) | (a << 8) | 0x90 | m);
    },
  },
  arm_long_multiplications: {
    op: (r, s) => {
      s[CPSR] &= ~(1 << 27);
      const [hi, lo, a, m] = registers(r, 4);
      return arm(r, (1 << 23) | (r(8) << 20) | (hi << 16) | (lo << 12) | (a << 8) | 0x90 | m);
    },
  },
  arm_halfword_multiplications: {
    op: (r, s) => {
      const [d, n, a, m] = registers(r, 4);
      const op = r(4);
      if (op === 2) mask(s, 0x7fffffff);
      return arm(r, 0x1000080 | (op << 21) | (d << 16) | (n << 12) | (a << 8) | (r(4) << 5) | m);
    },
  },
  arm_saturating_sums: { op: (r) => arm(r, 0x1000050 | (r(4) << 21) | (r(15) << 16) | (r(15) << 12) | r(15)) },
  arm_clz: {
    op: (r, s) => {
      const m = r(8);
      s[m] = (s[m] >>> r(32)) >>> 0;
      return arm(r, 0x16f0f10 | (r(15) << 12) | m);
    },
  },
  arm_status: {
    op: (r, s) => {
      if (modeOf(s) === USR) s[CPSR] ^= USR ^ SVC;
      const which = r(2) << 22;
      if (flip(r)) return arm(r, 0x10f0000 | which | (r(15) << 12));
      const fields = [1, 8, 9][r(3)] << 16;
      if (flip(r)) return arm(r, 0x320f000 | which | (8 << 16) | (2 << 8) | [0x8, 0x5, 0xf, 0x0][r(4)] << 4 >>> 0);
      const m = r(8);
      s[m] = status(r);
      return arm(r, 0x120f000 | which | fields | m);
    },
  },
  arm_word_and_byte_transfers: {
    op: (r) => {
      const [n, d, m] = registers(r, 3);
      const byte = flip(r);
      const load = flip(r);
      const [pre, write] = [flip(r), flip(r)];
      const pc = r(8);
      // R15 as the base, or as the word's register.
      const base = pc === 0 && pre === 1 && write === 0 ? PC : n;
      const data = pc === 1 && byte === 0 ? PC : d;
      const by = flip(r) ? (1 << 25) | (r(32) << 7) | (r(4) << 5) | m : r(4096);
      return arm(r, 0x4000000 | (pre << 24) | (flip(r) << 23) | (byte << 22) | ((pre & write) << 21) | (load << 20) | (base << 16) | (data << 12) | by);
    },
  },
  arm_halfword_and_signed_transfers: {
    op: (r, s) => {
      mask(s, ~1);
      const [n, d, m] = registers(r, 3);
      const kind = [0xb0, 0x1000b0, 0x1000d0, 0x1000f0][r(4)];
      const [pre, write] = [flip(r), flip(r)];
      const by = flip(r) ? (1 << 22) | (r(16) << 8) | (r(8) << 1) : m;
      return arm(r, kind | (pre << 24) | (flip(r) << 23) | ((pre & write) << 21) | (n << 16) | (d << 12) | by);
    },
  },
  arm_doubleword_transfers: {
    op: (r, s) => {
      mask(s, ~7);
      const d = r(7) * 2;
      const others = registers(r, 4).filter((k) => k >> 1 !== d >> 1);
      const [pre, write] = [flip(r), flip(r)];
      const by = flip(r) ? (1 << 22) | (r(16) << 8) | (r(2) << 3) : others[1];
      return arm(r, 0xd0 | (flip(r) << 5) | (pre << 24) | (flip(r) << 23) | ((pre & write) << 21) | (others[0] << 16) | (d << 12) | by);
    },
  },
  arm_transfers_of_many: {
    op: (r, s) => {
      const load = flip(r);
      const user = r(4) === 0 && modeOf(s) !== USR && modeOf(s) !== SYS;
      const list = r(65536) & (flip(r) ? r(65536) : 65535) || 1;
      return arm(r, 0x8000000 | (r(4) << 23) | ((user ? 1 : 0) << 22) | ((user ? 0 : flip(r)) << 21) | (load << 20) | (r(15) << 16) | list);
    },
  },
  arm_swap: {
    op: (r) => {
      const [n, d, m] = registers(r, 3);
      return arm(r, 0x1000090 | (flip(r) << 22) | (n << 16) | (d << 12) | m);
    },
  },
  arm_branches: { op: (r) => ((r(4) === 0 ? 15 : cond(r)) << 28 | 0xa000000 | r(1 << 25)) >>> 0 },
  arm_branches_to_registers: { op: (r) => arm(r, 0x12fff10 | (flip(r) << 5) | r(15)) },
  arm_swi: { op: (r) => arm(r, 0xf000000 | r(1 << 24)) },
  thumb_shifts_and_sums: { thumb: true, op: (r) => r(0x4000) },
  thumb_register_operations: {
    thumb: true,
    op: (r, s) => {
      const op = r(16);
      if (op === 13) s[CPSR] &= ~(0x28 << 24);
      return 0x4000 | (op << 6) | r(64);
    },
  },
  thumb_high_registers: {
    thumb: true,
    op: (r) => {
      const op = r(4);
      const [m, d] = [r(16), r(op === 1 ? 15 : 16)];
      if (op === 3) return 0x4700 | (flip(r) << 7) | (r(15) << 3);
      return 0x4400 | (op << 8) | ((d >> 3) << 7) | (m << 3) | (d & 7);
    },
  },
  thumb_word_and_byte_transfers: {
    thumb: true,
    op: (r) => [0x4800 | r(0x800), 0x5000 | (r(4) << 10) | r(512), 0x6000 | r(0x2000), 0x9000 | r(0x1000), 0x5600 | r(512)][r(5)],
  },
  thumb_halfword_transfers: {
    thumb: true,
    op: (r, s) => {
      mask(s, ~1);
      return [0x5200 | r(512), 0x5a00 | r(512), 0x5e00 | r(512), 0x8000 | r(0x1000)][r(4)];
    },
  },
  thumb_addresses: { thumb: true, op: (r) => [0xa000 | r(0x1000), 0xb000 | r(256)][r(2)] },
  thumb_transfers_of_many: {
    thumb: true,
    op: (r) => {
      if (flip(r)) return 0xb400 | (flip(r) << 11) | (r(511) + 1);
      const [load, base, list] = [flip(r), r(8), r(255) + 1];
      return 0xc000 | (load << 11) | (base << 8) | (load === 1 && list !== 1 << base ? list & ~(1 << base) || (1 << ((base + 1) & 7)) : load === 1 ? 1 << ((base + 1) & 7) : list);
    },
  },
  thumb_branches: {
    thumb: true,
    op: (r) => [0xd000 | r(0xe00), 0xe000 | r(0x800), 0xf000 | r(0x800), 0xf800 | r(0x800), 0xe800 | (r(0x400) << 1), 0xdf00 | r(256)][r(6)],
  },
};
export const UNITS = Object.keys(FORMS);

// A status register that a program may have: flags, Q, the disabling of both interrupts, and a mode.
const status = (r: Below): number => ((r(32) << 27) | (r(4) << 6) | [USR, FIQ, IRQ, SVC, ABT, UND, SYS][r(7)]) >>> 0;

export type Case = { state: Uint32Array; op: number; thumb: boolean };

// A unit's memory and cases, always the same for the same unit.
export function corpus(unit: string): { memory: Uint32Array; cases: Case[] } {
  let x = (Math.imul(UNITS.indexOf(unit) + 1, 0x9e3779b1) >>> 0) || 1;
  const next = (): number => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x;
  };
  const r: Below = (n) => next() % n;
  const EDGES = [0, 1, 0x7fffffff, 0x80000000, 0xffffffff, 0x7fff, 0x8000, 0x80008000];
  const value = (): number => [next(), next(), r(256), EDGES[r(EDGES.length)]][r(4)] >>> 0;
  const { op, thumb = false } = FORMS[unit];
  const memory = Uint32Array.from({ length: MEMORY_WORDS }, next);
  const cases = Array.from({ length: CASES }, (): Case => {
    const state = Uint32Array.from({ length: STATE_WORDS }, value);
    state[PC] = (next() & (thumb ? ~1 : ~3)) >>> 0;
    state[CPSR] = status(r) | (thumb ? 0x20 : 0);
    for (let k = 32; k < STATE_WORDS; k++) state[k] = status(r) | (flip(r) << 5);
    return { op: op(r, state), state, thumb };
  });
  return { memory, cases };
}

// Runs a unit's cases on the description: the states after them, and then the memory.
export class Bench {
  private readonly m: Executor;
  private readonly slot: (name: string) => number;

  constructor(design: ReturnType<typeof elaborate>) {
    this.m = compiled(design);
    const regs = new Map(design.regs.map((x, k) => [x.path, k]));
    const mems = new Map(design.mems.map((x, k) => [x.path, k]));
    this.slot = (name) => regs.get(`cpu.${name}`) ?? mems.get(`cpu.${name}`)!;
    for (let k = 0; k < 32768; k++) this.m.setMemValue(this.slot('page'), k, 0x600n);
  }

  run(unit: string): Uint32Array {
    const { memory, cases } = corpus(unit);
    const { m, slot } = this;
    const [ram, r, others, spsr] = ['ram', 'r', 'others', 'spsr'].map(slot);
    const [pc, n, z, c, v, q, i, f, thumb, mode, left] = ['pc', 'n', 'z', 'c', 'v', 'q', 'i', 'f', 'thumb', 'mode', 'left'].map(slot);
    memory.forEach((x, k) => m.setMemValue(ram, k, BigInt(x)));
    const out = new Uint32Array(cases.length * STATE_WORDS + MEMORY_WORDS);
    cases.forEach((one, at) => {
      const s = one.state;
      const home = (s[PC] >>> 2) & (MEMORY_WORDS - 1);
      const old = Number(m.memValue(ram, home));
      m.setMemValue(ram, home, BigInt(!one.thumb ? one.op : ((s[PC] & 2) !== 0 ? (one.op << 16) | (old & 0xffff) : (old & 0xffff0000) | one.op) >>> 0));
      const flags: [number, number][] = [[n, 31], [z, 30], [c, 29], [v, 28], [q, 27], [i, 7], [f, 6], [thumb, 5]];
      for (const [reg, bit] of flags) m.setRegValue(reg, BigInt((s[CPSR] >>> bit) & 1));
      m.setRegValue(mode, BigInt(s[CPSR] & 31));
      m.setRegValue(pc, BigInt(s[PC]));
      m.setRegValue(left, 0n);
      const where = places(s[CPSR] & 31);
      where.forEach((p, k) => { if (p) m.setMemValue(p.current ? r : others, p.index, BigInt(s[k])); });
      SPSRS.forEach((bank, k) => m.setMemValue(spsr, bank, BigInt(s[32 + k])));
      m.settle();
      m.clock();
      const end = out.subarray(at * STATE_WORDS, (at + 1) * STATE_WORDS);
      const now = Number(m.regValue(mode));
      places(now).forEach((p, k) => { if (p) end[k] = Number(m.memValue(p.current ? r : others, p.index)); });
      SPSRS.forEach((bank, k) => { end[32 + k] = Number(m.memValue(spsr, bank)); });
      end[PC] = Number(m.regValue(pc));
      end[CPSR] = flags.reduce((w, [reg, bit]) => w | Number(m.regValue(reg)) << bit, now) >>> 0;
    });
    for (let k = 0; k < MEMORY_WORDS; k++) out[cases.length * STATE_WORDS + k] = Number(m.memValue(ram, k));
    return out;
  }
}

// Where the description keeps each word of a state: in `r`, of the current mode, or in `others`.
type Place = { current: boolean; index: number } | null;
const SPSRS = [0, 3, 1, 2, 4];
const PLACES = new Map<number, Place[]>();
function places(current: number): Place[] {
  const made = PLACES.get(current);
  if (made) return made;
  const own = (mode: number, k: number, other: number): Place => {
    const here = mode === current || (mode === USR && (current === SYS || (current !== FIQ && k < 13)));
    return { current: here, index: here ? k : other };
  };
  const out: Place[] = [
    ...Array.from({ length: 8 }, (_, k): Place => ({ current: true, index: k })),
    ...Array.from({ length: 7 }, (_, k) => own(USR, 8 + k, 8 + k)), null, null,
    ...Array.from({ length: 7 }, (_, k) => own(FIQ, 8 + k, 15 + k)),
    own(IRQ, 13, 26), own(IRQ, 14, 27), own(SVC, 13, 22), own(SVC, 14, 23), own(ABT, 13, 24), own(ABT, 14, 25), own(UND, 13, 28), own(UND, 14, 29),
  ];
  PLACES.set(current, out);
  return out;
}

const corpusRun = runOnce(async (env: CheckEnv, only?: readonly string[]): Promise<ItemResult[]> => {
  const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
  const bench = new Bench(elaborate(sources, 'arm946e_s_bench'));
  return unitsOfRun(UNITS, only).map((unit): ItemResult => {
    const got = sha256(new Uint8Array(bench.run(unit).buffer));
    const want = SKYEMU_SAW[UNITS.indexOf(unit)];
    return got === want ? { id: unit, passed: 1, total: 1, failures: [] } : { id: unit, passed: 0, total: 1, failures: [`the states have SHA-256 ${got}, SkyEmu's ${want}`] };
  });
});

export const arm946esSkyemu: Check = {
  id: 'arm946e-s-skyemu',
  machine: 'arm946e-s',
  async run(env, units) {
    return { check: this.id, unit: 'form of instruction', items: await corpusRun(env, units) };
  },
};

// The SHA-256 of what SkyEmu gives for each unit, in the order of UNITS.
export const SKYEMU_SAW: string[] = [
  'f3fd9171e19bd60bdf79ccbf0e568f055834eecf58e44f37192aeb79c141144c',
  '7df61d4749a2afd72dbee0b3ec582ca5542493f40c8dd9adab78678bac088aef',
  '045c7e3a6a3d283ae3a81caf9a6d47a1ca76526003c6eee499ec62c4ec696e28',
  'c6758bab45b23da1d6e9caae1ce96649ea3dc8fa3da73fe43737012d4059ca1a',
  'e446f2fb1f2ba98808f212eb339bd6dbcb8d9e80ffefd4d6176ab446ef7dee0b',
  '53609a90f825f052bbf373743a7b01e4336c2b3e2455947c6072f49127fbb9f7',
  'f677e2ded598ea2f9e48297a8f6886343aa9d0a327abffe396875306d9f3b44e',
  '9d8235b38961c8e9f372379d35ea8bc56227738c3c48ef9f8e348312cd9c39af',
  '17d66616230baeea500e72531456d223b65dcff39e6734ec8bad91f0b14df3da',
  '3dc1dd4fdadb7cf41aa976f37f50ae5264f7cd70646981b89a53ac83b1815424',
  '2f510117b43f28e12dc2a09d849e0bde450cfffe954b706df2053e9eb8adc477',
  '947edd65dc165420940f1e0a02991f929397eeafe682ba892badc2d55d273b74',
  'dcf7e16b6c04f0203d2d17f6c94b31660a76b558eaa6577abad80b3a3041e14b',
  '0e6a235604ef742e7a7dcde1cd09b477de33365a5e015db6f123129384d70245',
  '2b2b719c05749df2b13118a0b38eae0074bfb43cd3d69e451b5ef70349eed27b',
  '216fe72dde3095bd623e27097928c9385f804dd801b2e5b94366d298767bfbe0',
  'bc88cfa1c16e7ebe88e9f7228675394471fa7b995371ad0cea30d0aadbf97346',
  '0de4fa0e1e51e91a71ac0599cf219110005373231ae41870142ffb0a215d3931',
  '7d6a7a465355c386628ffcf9757e96826b388592f0d54f631dce3aca737f3a87',
  'e48139e7068111d893371a912575fcf4bd8bfa06a21dbbe22c4f8500c716d74c',
  '37d2e0578d099634626e9c9aa313d8526b296b44fdca71d3ed879382f0e90af7',
  '830c843a3e395817e7a9b57793d6223ff950b32a46cda061474dcd678f749aab',
  'f2322b55f4c1470ad33d901ca5dadbac3e7377aad35c7d59e7a0070dfb9e7442',
  '92441de00361498a4b108595debb4499c3a5f6ae69899bb69d1dc835de5a89d2',
  '482b8ecc8aebb033cebe3f7e787f3ce89355cb747e6bd0229de5f12f861d13b9',
];
