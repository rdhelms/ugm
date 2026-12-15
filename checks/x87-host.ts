// The 80387 of the x86 family's description (machines/x86, FPU 3; machines/i387's bench) against the x87 unit of an
// x86-64 processor, a later member of the 80387's family, which test/x87-host.test.ts drives through
// test/x87-host-oracle.c. The corpus is UGM's own: the cases below, each an initial stack and control word and one
// instruction of the 80387's instruction set, and for each unit of cases (the encodings of one instruction) the
// SHA-256 of what the host's x87 unit gives, which the test requires that the host gives again. Nothing of any other
// implementation is used.
//
// A case runs, on the bench and on the host alike: FNINIT, FLDZ 8 times, FNINIT (every register, empty, then holds
// +0, which FXAM and FNSAVE read); FLDCW; FLD of up to 8 values of the 80-bit format; the
// instruction (a register form, or a memory form whose operand is 112 bytes); FNSAVE. Its result is a line of what
// FNSAVE stored (the control, status and tag words, and each register that is not empty) and of the operand's bytes
// after the instruction (test/x87-host-oracle.c gives the format). The bench runs in real mode, and the host in
// 64-bit mode, so their FNSTENV and FNSAVE formats differ in the address of the last instruction and operand (and
// FNSAVE's operand size prefix selects the 16-bit format in real mode as it selects it in 64-bit mode): those bytes
// are left out, as are the registers that the tag word gives as empty.
//
// The cases keep to what the 80387 and its later family members are both documented to do (the Intel 80387
// Programmer's Reference Manual, 1987), and the rules below are its: only the encodings that it defines (none of the
// undocumented aliases, and none of the instructions that later members added in its reserved encodings); the
// control word's reserved bits as FNINIT leaves them (bit 6 1, bits 7 and 13 to 15 0, and bit 12, infinity control,
// which the 80387 ignores, 0), and no precision control of 1 (reserved); FPREM and FPREM1 only of operands whose
// exponents differ by less than 64, so that the reduction is complete (the manual leaves a partial one's quotient
// to the implementation); FSCALE only with ST(1) between -2^15 and 2^15 (the manual's range) or infinite; packed BCD
// only of 18 decimal digits, with the sign byte's bits 0 to 6 0; an image for FLDENV and FRSTOR whose ES and B bits
// are those that its flags and masks give, and whose tag word marks a register empty exactly when its value is to
// be ignored. The transcendental instructions (F2XM1, FYL2X, FPTAN, FPATAN, FYL2XP1, FSINCOS, FSIN, FCOS), whose
// approximations the 80387 and later members compute differently, are here only with operands whose results need
// none: zeros, infinities, NaNs, unsupported encodings and empty registers (and, for FPATAN, FYL2X and FYL2XP1, such
// an operand with an ordinary one); checks/x87-trans.ts checks the others. FNSTSW AX (whose result is in AX, which
// the case does not record) is not in this corpus.

import { elaborate } from '../src/elaborate.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Executor } from '../src/executor.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';

export const FILES = ['machines/x86/x86.ugm', 'machines/i387/i387.ugm'];

// A case: the control word, the values loaded (loads[0] is ST(0)), the instruction (op D8h-DFh; modrm 0C0h or more
// a register form, else the memory form of reg field modrm >> 3), whether the host's form has the prefix 66h, and
// the memory operand's 112 bytes.
export type Case = { cw: number; loads: bigint[]; op: number; modrm: number; prefix: number; mem: Uint8Array };

// ----- a deterministic generator --------------------------------------------------------------------------------

export class Rand {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.s = x;
    return x;
  }
  int(n: number): number {
    return this.next() % n;
  }
  bits(n: number): bigint {
    let v = 0n;
    for (let i = 0; i < n; i += 32) v = (v << 32n) | BigInt(this.next());
    return v & ((1n << BigInt(n)) - 1n);
  }
  pick<T>(xs: readonly T[]): T {
    return xs[this.int(xs.length)];
  }
}

export const J = 1n << 63n;
export const ext = (s: number, e: number, sig: bigint): bigint => (BigInt(s) << 79n) | (BigInt(e) << 64n) | sig;

// Significands that make rounding's cases: ties, the last bit kept at each precision, carries.
function significand(r: Rand): bigint {
  switch (r.int(8)) {
    case 0: return J | r.bits(63);
    case 1: return (J | r.bits(63)) & ~((1n << BigInt(r.pick([11, 40, 1, 0]))) - 1n);
    case 2: return 0xFFFFFFFFFFFFFFFFn ^ (r.bits(4) << BigInt(r.pick([0, 11, 39, 40])));
    case 3: return J | (1n << BigInt(r.pick([0, 10, 11, 12, 39, 40, 41])));
    case 4: return J | (r.bits(24) << 40n) | (BigInt(r.pick([0, 1])) << 39n) | (r.int(2) ? r.bits(39) : 0n);
    case 5: return J | (r.bits(53) << 11n) | (BigInt(r.pick([0, 1])) << 10n) | (r.int(2) ? r.bits(10) : 0n);
    case 6: return J;
    default: return J | r.bits(63);
  }
}

// A value of the 80-bit format of any class.
function value(r: Rand, near = 0x3FFF, spread = 40): bigint {
  const s = r.int(2);
  switch (r.int(24)) {
    case 0: return ext(s, 0, 0n);
    case 1: return ext(s, 0x7FFF, J);
    case 2: return ext(s, 0x7FFF, J | (1n << 62n) | (r.int(2) ? r.bits(62) : 0n));
    case 3: return ext(s, 0x7FFF, J | (r.bits(62) || 1n));
    case 4: return ext(s, 0, r.bits(r.pick([63, 20, 1])) || 1n);
    case 5: return ext(s, 0, J | r.bits(63));
    case 6: return ext(s, 1 + r.int(0x7FFE), r.bits(63));
    case 7: return ext(s, 0x7FFF, r.bits(63));
    case 8: return ext(s, r.pick([1, 2, 3, 63, 64]), significand(r));
    case 9: return ext(s, 0x7FFE - r.int(4), significand(r));
    case 10: return ext(s, 1 + r.int(0x7FFE), significand(r));
    case 11: {
      const n = BigInt(1 + r.int(200));
      const e = 0x3FFF + n.toString(2).length - 1;
      return ext(s, e, n << BigInt(64 - n.toString(2).length));
    }
    case 12: return QNAN_IND;
    default: return ext(s, Math.min(0x7FFE, Math.max(1, near - spread + r.int(2 * spread + 1))), significand(r));
  }
}

const QNAN_IND = 0xFFFFC000000000000000n;

// A value near another: for cancellation and comparisons.
function near(r: Rand, a: bigint): bigint {
  const e = Number((a >> 64n) & 0x7FFFn);
  const sig = a & 0xFFFFFFFFFFFFFFFFn;
  switch (r.int(5)) {
    case 0: return a ^ (1n << 79n);
    case 1: return a;
    case 2: return ext(r.int(2), e, (sig ^ r.bits(r.pick([1, 3, 12, 30]))) | (e === 0 ? 0n : J));
    case 3: return ext(r.int(2), Math.max(0, Math.min(0x7FFE, e + r.pick([-1, 1, -64, 64, -65, 2]))), sig);
    default: return value(r, e === 0 ? 1 : e, 3);
  }
}

// A control word: masks (all set, all clear, or each at random), precision control 0, 2 or 3, rounding control.
function controlWord(r: Rand): number {
  const masks = r.pick([0x3F, 0x3F, 0x3F, 0x00, r.int(64)]);
  return 0x40 | masks | (r.pick([0, 2, 3, 3]) << 8) | (r.int(4) << 10);
}

const bytesOf = (v: bigint, n: number): number[] => Array.from({ length: n }, (_, i) => Number((v >> BigInt(8 * i)) & 0xFFn));

// Memory operands of each format.
function real32(r: Rand): bigint {
  const s = BigInt(r.int(2)) << 31n;
  switch (r.int(8)) {
    case 0: return s;
    case 1: return s | (0xFFn << 23n);
    case 2: return s | (0xFFn << 23n) | (r.bits(23) || 1n);
    case 3: return s | (r.bits(r.pick([23, 5])) || 1n);
    case 4: return s | (BigInt(r.pick([1, 254, 127, 128])) << 23n) | r.bits(23);
    default: return s | (BigInt(1 + r.int(254)) << 23n) | r.bits(23);
  }
}
function real64(r: Rand): bigint {
  const s = BigInt(r.int(2)) << 63n;
  switch (r.int(8)) {
    case 0: return s;
    case 1: return s | (0x7FFn << 52n);
    case 2: return s | (0x7FFn << 52n) | (r.bits(52) || 1n);
    case 3: return s | (r.bits(r.pick([52, 5])) || 1n);
    case 4: return s | (BigInt(r.pick([1, 2046, 1023, 1024])) << 52n) | r.bits(52);
    default: return s | (BigInt(1 + r.int(2046)) << 52n) | r.bits(52);
  }
}
function integer(r: Rand, bits: number): bigint {
  const m = (1n << BigInt(bits)) - 1n;
  switch (r.int(6)) {
    case 0: return 0n;
    case 1: return BigInt(r.pick([1, -1, 2, -2, 10])) & m;
    case 2: return r.pick([1n << BigInt(bits - 1), (1n << BigInt(bits - 1)) - 1n, m]);
    case 3: return r.bits(r.pick([4, 12, bits >> 1])) * BigInt(r.pick([1, -1])) & m;
    default: return r.bits(bits);
  }
}
function bcd(r: Rand): bigint {
  const digits = r.pick([18, 18, 3, 1, 9]);
  let v = 0n;
  for (let i = 0; i < digits; i++) v |= BigInt(r.int(10)) << BigInt(4 * i);
  return v | (BigInt(r.int(2)) << 79n);
}
// A value that is an integer of about `bits` bits in magnitude, or near one, for the integer stores.
function integral(r: Rand, bits: number): bigint {
  if (r.int(3) === 0) return value(r);
  const e = 0x3FFF + r.int(bits + 3) - 1;
  return ext(r.int(2), e, r.int(3) === 0 ? significand(r) : (J | r.bits(63)) & ~((1n << BigInt(Math.max(0, 63 - (e - 0x3FFF)))) - 1n));
}

// An environment image's first words (CW, SW, TW) for FLDENV and FRSTOR: a register is marked empty when `empty`
// gives it so (by its physical number p and its number i in the image's stack).
function environment(r: Rand, wide: boolean, empty: (p: number, i: number) => boolean): number[] {
  const cw = controlWord(r);
  let sw = Number(r.bits(16)) & 0x7F7F;
  if ((sw & 0x3F & ~cw) !== 0) sw |= 0x8080;
  const top = (sw >> 11) & 7;
  let tw = 0;
  for (let p = 0; p < 8; p++) {
    const i = (p - top) & 7;
    tw |= (empty(p, i) ? 3 : r.int(3)) << (2 * p);
  }
  const out: number[] = [];
  const word = (v: number): void => {
    out.push(v & 0xFF, (v >> 8) & 0xFF);
    if (wide) out.push(r.int(256), r.int(256));
  };
  word(cw);
  word(sw);
  word(tw);
  for (let i = 0; i < (wide ? 16 : 8); i++) out.push(r.int(256));
  return out;
}

// ----- the units: the instructions, each with its encodings and the cases' operands ------------------------------

type Unit = { id: string; cases: (r: Rand) => Case };

export const blank = (): Uint8Array => new Uint8Array(112).fill(0xA5);
const withMem = (b: number[]): Uint8Array => {
  const m = blank();
  m.set(b);
  return m;
};

function stack(r: Rand, min: number, gen: (r: Rand, prev: bigint[]) => bigint = (rr) => value(rr)): bigint[] {
  const n = r.int(10) === 0 ? r.int(9) : Math.min(8, min + r.int(2));
  const out: bigint[] = [];
  for (let i = 0; i < n; i++) out.push(gen(r, out));
  return out;
}
const pair = (r: Rand, prev: bigint[]): bigint => (prev.length > 0 && r.int(2) ? near(r, prev[0]) : value(r));

function regUnit(id: string, op: number, modrms: number[], min: number, gen?: (r: Rand, prev: bigint[]) => bigint): Unit {
  return { id, cases: (r) => ({ cw: controlWord(r), loads: stack(r, min, gen), op, modrm: r.pick(modrms), prefix: 0, mem: blank() }) };
}
function memUnit(id: string, op: number, g: number, min: number, mem: (r: Rand) => number[], prefix = 0): Unit {
  return { id, cases: (r) => ({ cw: controlWord(r), loads: stack(r, min, pair), op, modrm: g << 3, prefix, mem: withMem(mem(r)) }) };
}
const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
const hexb = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

const ARITH = ['FADD', 'FMUL', 'FCOM', 'FCOMP', 'FSUB', 'FSUBR', 'FDIV', 'FDIVR'];
const POPPED = ['FADDP', 'FMULP', '', '', 'FSUBRP', 'FSUBP', 'FDIVRP', 'FDIVP'];
const REVERSED = ['FADD', 'FMUL', '', '', 'FSUBR', 'FSUB', 'FDIVR', 'FDIV'];

// ST(1) of FPREM and FPREM1: finite operands whose exponents differ by less than 64.
const finite = (v: bigint): boolean => ((v >> 64n) & 0x7FFFn) !== 0x7FFFn && (v & ((1n << 79n) - 1n)) !== 0n;
const remOperands = (r: Rand, prev: bigint[]): bigint => {
  const b = value(r);
  if (prev.length !== 1 || !finite(prev[0]) || !finite(b)) return b;
  const e = Math.max(1, Number((prev[0] >> 64n) & 0x7FFFn));
  return ext(r.int(2), Math.max(1, Math.min(0x7FFE, e - r.int(65) + 2)), significand(r));
};
// ST(1) of FSCALE: between -2^15 and 2^15, or infinite.
const scaleOperands = (r: Rand, prev: bigint[]): bigint => {
  if (prev.length !== 1) return value(r);
  if (r.int(8) === 0) return ext(r.int(2), 0x7FFF, J);
  const e = 0x3FFF + r.int(15) - 1;
  return r.int(5) === 0 ? ext(r.int(2), 0, r.int(2) ? 0n : r.bits(20)) : ext(r.int(2), Math.max(1, e), J | r.bits(63));
};

// A value of a class whose transcendental result needs no approximation: a zero, an infinity, a NaN, the indefinite
// or an unsupported encoding (or, for a second operand, an ordinary value).
function special(r: Rand): bigint {
  const s = r.int(2);
  switch (r.int(7)) {
    case 0: case 1: return ext(s, 0, 0n);
    case 2: case 3: return ext(s, 0x7FFF, J);
    case 4: return ext(s, 0x7FFF, J | (BigInt(r.int(2)) << 62n) | (r.bits(62) || 1n));
    case 5: return QNAN_IND;
    default: return ext(s, 1 + r.int(0x7FFE), r.bits(63));
  }
}
const specialPair = (r: Rand, prev: bigint[]): bigint => (prev.length === 1 && r.int(2) ? value(r) : special(r));

export const UNITS: Unit[] = [
  ...ARITH.map((name, g) => regUnit(`${name} ST(0), ST(i) (D8h ${hexb(0xC0 + 8 * g)}h-${hexb(0xC7 + 8 * g)}h)`, 0xD8, range(0xC0 + 8 * g, 8), 2, pair)),
  ...ARITH.map((name, g) => memUnit(`${name} m32real (D8h /${g})`, 0xD8, g, 1, (r) => bytesOf(real32(r), 4))),
  ...ARITH.map((name, g) => memUnit(`FI${name.slice(1)} m32int (DAh /${g})`, 0xDA, g, 1, (r) => bytesOf(integer(r, 32), 4))),
  ...ARITH.map((name, g) => memUnit(`${name} m64real (DCh /${g})`, 0xDC, g, 1, (r) => bytesOf(real64(r), 8))),
  ...ARITH.map((name, g) => memUnit(`FI${name.slice(1)} m16int (DEh /${g})`, 0xDE, g, 1, (r) => bytesOf(integer(r, 16), 2))),
  ...REVERSED.flatMap((name, g) => (name ? [regUnit(`${name} ST(i), ST(0) (DCh ${hexb(0xC0 + 8 * g)}h-${hexb(0xC7 + 8 * g)}h)`, 0xDC, range(0xC0 + 8 * g, 8), 2, pair)] : [])),
  ...POPPED.flatMap((name, g) => (name ? [regUnit(`${name} ST(i), ST(0) (DEh ${hexb(0xC0 + 8 * g)}h-${hexb(0xC7 + 8 * g)}h)`, 0xDE, range(0xC0 + 8 * g, 8), 2, pair)] : [])),
  regUnit('FCOMPP (DEh D9h)', 0xDE, [0xD9], 2, pair),
  regUnit('FUCOM ST(i) (DDh E0h-E7h)', 0xDD, range(0xE0, 8), 2, pair),
  regUnit('FUCOMP ST(i) (DDh E8h-EFh)', 0xDD, range(0xE8, 8), 2, pair),
  regUnit('FUCOMPP (DAh E9h)', 0xDA, [0xE9], 2, pair),
  regUnit('FLD ST(i) (D9h C0h-C7h)', 0xD9, range(0xC0, 8), 2),
  regUnit('FXCH ST(i) (D9h C8h-CFh)', 0xD9, range(0xC8, 8), 2),
  regUnit('FNOP (D9h D0h)', 0xD9, [0xD0], 1),
  regUnit('FCHS, FABS (D9h E0h, E1h)', 0xD9, [0xE0, 0xE1], 1),
  regUnit('FTST (D9h E4h)', 0xD9, [0xE4], 1),
  regUnit('FXAM (D9h E5h)', 0xD9, [0xE5], 1),
  regUnit('FLD1, FLDL2T, FLDL2E, FLDPI, FLDLG2, FLDLN2, FLDZ (D9h E8h-EEh)', 0xD9, range(0xE8, 7), 1),
  regUnit('FXTRACT (D9h F4h)', 0xD9, [0xF4], 1),
  regUnit('FPREM1 (D9h F5h)', 0xD9, [0xF5], 2, remOperands),
  regUnit('FDECSTP, FINCSTP (D9h F6h, F7h)', 0xD9, [0xF6, 0xF7], 1),
  regUnit('FPREM (D9h F8h)', 0xD9, [0xF8], 2, remOperands),
  regUnit('FSQRT (D9h FAh)', 0xD9, [0xFA], 1),
  regUnit('FRNDINT (D9h FCh)', 0xD9, [0xFC], 1),
  regUnit('FSCALE (D9h FDh)', 0xD9, [0xFD], 2, scaleOperands),
  regUnit('F2XM1, FSIN, FCOS, FSINCOS, FPTAN of zeros, infinities, NaNs and unsupported encodings (D9h F0h, FEh, FFh, FBh, F2h)', 0xD9, [0xF0, 0xFE, 0xFF, 0xFB, 0xF2], 1, (r) => special(r)),
  regUnit('FPATAN, FYL2X, FYL2XP1 with an operand that is a zero, an infinity, a NaN or of an unsupported encoding (D9h F3h, F1h, F9h)', 0xD9, [0xF3, 0xF1, 0xF9], 2, specialPair),
  regUnit('FNENI, FNDISI, FNCLEX, FNINIT, FNSETPM (DBh E0h-E4h)', 0xDB, range(0xE0, 5), 1),
  regUnit('FFREE ST(i) (DDh C0h-C7h)', 0xDD, range(0xC0, 8), 2),
  regUnit('FST ST(i) (DDh D0h-D7h)', 0xDD, range(0xD0, 8), 2),
  regUnit('FSTP ST(i) (DDh D8h-DFh)', 0xDD, range(0xD8, 8), 2),
  memUnit('FLD m32real (D9h /0)', 0xD9, 0, 0, (r) => bytesOf(real32(r), 4)),
  memUnit('FST m32real (D9h /2)', 0xD9, 2, 1, (r) => bytesOf(real32(r), 4)),
  memUnit('FSTP m32real (D9h /3)', 0xD9, 3, 1, (r) => bytesOf(real32(r), 4)),
  { id: 'FLDENV, 14 and 28 bytes (D9h /4)', cases: (r) => envCase(r, 0xD9, 4) },
  memUnit('FLDCW (D9h /5)', 0xD9, 5, 1, (r) => bytesOf(BigInt(controlWord(r)), 2)),
  { id: 'FNSTENV, 14 and 28 bytes (D9h /6)', cases: (r) => envCase(r, 0xD9, 6) },
  memUnit('FNSTCW (D9h /7)', 0xD9, 7, 1, () => []),
  memUnit('FILD m32int (DBh /0)', 0xDB, 0, 0, (r) => bytesOf(integer(r, 32), 4)),
  { id: 'FIST m32int (DBh /2)', cases: (r) => intStore(r, 0xDB, 2, 32) },
  { id: 'FISTP m32int (DBh /3)', cases: (r) => intStore(r, 0xDB, 3, 32) },
  memUnit('FLD m80real (DBh /5)', 0xDB, 5, 0, (r) => bytesOf(value(r), 10)),
  memUnit('FSTP m80real (DBh /7)', 0xDB, 7, 1, () => []),
  memUnit('FLD m64real (DDh /0)', 0xDD, 0, 0, (r) => bytesOf(real64(r), 8)),
  memUnit('FST m64real (DDh /2)', 0xDD, 2, 1, () => []),
  memUnit('FSTP m64real (DDh /3)', 0xDD, 3, 1, () => []),
  { id: 'FRSTOR, 94 and 108 bytes (DDh /4)', cases: (r) => envCase(r, 0xDD, 4) },
  { id: 'FNSAVE, 94 and 108 bytes (DDh /6)', cases: (r) => envCase(r, 0xDD, 6) },
  memUnit('FNSTSW m16 (DDh /7)', 0xDD, 7, 1, () => []),
  memUnit('FILD m16int (DFh /0)', 0xDF, 0, 0, (r) => bytesOf(integer(r, 16), 2)),
  { id: 'FIST m16int (DFh /2)', cases: (r) => intStore(r, 0xDF, 2, 16) },
  { id: 'FISTP m16int (DFh /3)', cases: (r) => intStore(r, 0xDF, 3, 16) },
  memUnit('FBLD (DFh /4)', 0xDF, 4, 0, (r) => bytesOf(bcd(r), 10)),
  memUnit('FILD m64int (DFh /5)', 0xDF, 5, 0, (r) => bytesOf(integer(r, 64), 8)),
  { id: 'FBSTP (DFh /6)', cases: (r) => intStore(r, 0xDF, 6, 60) },
  { id: 'FISTP m64int (DFh /7)', cases: (r) => intStore(r, 0xDF, 7, 64) },
];

function intStore(r: Rand, op: number, g: number, bits: number): Case {
  const loads = stack(r, 1, (rr) => integral(rr, bits));
  return { cw: controlWord(r), loads, op, modrm: g << 3, prefix: 0, mem: blank() };
}

// FLDENV and FRSTOR load an image; FNSTENV and FNSAVE store one: with the prefix (the 16-bit formats) or without.
function envCase(r: Rand, op: number, g: number): Case {
  const prefix = r.int(2);
  const loads = stack(r, 2);
  if (g === 6) return { cw: controlWord(r), loads, op, modrm: g << 3, prefix, mem: blank() };
  const regs = Array.from({ length: 8 }, () => (r.int(3) === 0 ? -1n : value(r)));
  // FLDENV's registers keep their values: only those that the case loaded (physical 8 - n to 7) may be marked full.
  const env = op === 0xDD ? environment(r, prefix === 0, (_p, i) => regs[i] === -1n) :
    environment(r, prefix === 0, (p) => p < 8 - loads.length || r.int(4) === 0);
  const image = op === 0xDD ? [...env, ...regs.flatMap((v) => bytesOf(v < 0n ? value(r) : v, 10))] : env;
  return { cw: controlWord(r), loads, op, modrm: g << 3, prefix, mem: withMem(image) };
}

// The cases of each unit, by its own seed.
export const CASES_PER_UNIT = 1000;
export function unitCases(k: number): Case[] {
  const r = new Rand(0x387 * 7919 + k * 104729);
  return Array.from({ length: CASES_PER_UNIT }, () => UNITS[k].cases(r));
}

// A case as test/x87-host-oracle.c reads it.
export function caseLine(c: Case): string {
  const v = (x: bigint): string => x.toString(16).padStart(20, '0');
  const m = Array.from(c.mem, (b) => b.toString(16).padStart(2, '0')).join('');
  return [c.cw.toString(16), c.loads.length.toString(16), ...c.loads.map(v), c.op.toString(16), c.modrm.toString(16), c.prefix.toString(16), m].join(' ');
}

// ----- the bench ------------------------------------------------------------------------------------------------

// Each case's data in a segment of its own (1 KiB): CW at 0, the values at 10h + 10 i, the operand at 100h, FNSAVE's
// image at 200h. Its code: MOV AX, seg; MOV DS, AX; FNINIT, FLDZ 8 times, FNINIT (so that every register, empty, holds
// +0); FLDCW [0]; FLD m80 for each value, the last first; the instruction; 66h FNSAVE [200h]. The program starts at 0:1000h, from the far jump at the reset vector, and ends
// with HLT.
const DATA = 0x2000; // the first case's segment
const PER = 0x40; // paragraphs per case
export const BATCH = 800; // cases per run: their segments stay below 10000h

function program(cases: Case[]): Uint32Array {
  const ram = new Uint32Array(2097152);
  ram.set([0xEA, 0x00, 0x10, 0x00, 0x00], 0x1FFFF0);
  const code: number[] = [];
  const w = (v: number): void => { code.push(v & 0xFF, (v >> 8) & 0xFF); };
  cases.forEach((c, k) => {
    const seg = DATA + k * PER;
    const base = seg * 16;
    ram[base] = c.cw & 0xFF;
    ram[base + 1] = c.cw >> 8;
    c.loads.forEach((v, i) => ram.set(bytesOf(v, 10), base + 0x10 + 10 * i));
    ram.set(c.mem, base + 0x100);
    code.push(0xB8); w(seg);
    code.push(0x8E, 0xD8, 0xDB, 0xE3);
    for (let i = 0; i < 8; i++) code.push(0xD9, 0xEE);
    code.push(0xDB, 0xE3, 0xD9, 0x2E); w(0);
    for (let i = c.loads.length - 1; i >= 0; i--) { code.push(0xDB, 0x2E); w(0x10 + 10 * i); }
    if (c.modrm >= 0xC0) {
      code.push(c.op, c.modrm);
    } else {
      const env = (c.op === 0xD9 || c.op === 0xDD) && ((c.modrm >> 3) === 4 || (c.modrm >> 3) === 6);
      if (env ? c.prefix === 0 : c.prefix === 1) code.push(0x66);
      code.push(c.op, (c.modrm & 0x38) | 6); w(0x100);
    }
    code.push(0x66, 0xDD, 0x36); w(0x200);
  });
  code.push(0xF4);
  if (code.length > 0xF000) throw new Error('x87-host: a batch\'s code is longer than its segment');
  ram.set(code, 0x1000);
  return ram;
}

const hex = (bytes: ArrayLike<number>, from: number, n: number): string => {
  let s = '';
  for (let i = n - 1; i >= 0; i--) s += bytes[from + i].toString(16).padStart(2, '0');
  return s;
};

// The line of a case from the bench's memory, in test/x87-host-oracle.c's format.
function line(ram: Uint32Array, c: Case, k: number): string {
  const base = (DATA + k * PER) * 16;
  const save = base + 0x200;
  const word = (at: number): number => ram[at] | (ram[at + 1] << 8);
  const tw = word(save + 8);
  const top = (word(save + 4) >> 11) & 7;
  const parts = [word(save).toString(16).padStart(4, '0'), word(save + 4).toString(16).padStart(4, '0'), tw.toString(16).padStart(4, '0')];
  for (let i = 0; i < 8; i++) parts.push(((tw >> (2 * ((top + i) & 7))) & 3) === 3 ? '-' : hex(ram, save + 28 + 10 * i, 10));
  const env = c.modrm < 0xC0 && (c.op === 0xD9 || c.op === 0xDD) && (c.modrm >> 3) === 6;
  const lo = c.prefix ? 6 : 12;
  const hi = c.prefix ? 13 : 27;
  let m = '';
  for (let i = 0; i < 112; i++) m += env && i >= lo && i <= hi ? '-' : ram[base + 0x100 + i].toString(16).padStart(2, '0');
  parts.push(m);
  return parts.join(' ');
}

const HALTED = 6n; // the EU state of a halted processor (machines/x86/x86.ugm, HALTED)

// The lines that the bench gives for the cases, run in batches on executor e.
export function benchLines(make: () => Executor, cases: Case[]): string[] {
  const out: string[] = [];
  for (let at = 0; at < cases.length; at += BATCH) {
    const batch = cases.slice(at, at + BATCH);
    const m = make();
    const slot = m.memSlot('ram');
    m.writeMemory(slot, program(batch));
    const es = m.regSlot('cpu.es');
    let ticks = 0;
    while (m.regValue(es) !== HALTED && ticks < 50_000_000) ticks += m.run(100_000, [], () => false);
    const ram = new Uint32Array(2097152);
    m.copyMemory(slot, ram);
    batch.forEach((c, k) => out.push(line(ram, c, k)));
  }
  return out;
}

export const linesText = (lines: string[]): string => lines.map((l) => `${l}\n`).join('');

// The SHA-256 of the host's lines for each unit, in the order of UNITS.
export const HOST_SAW: string[] = [
  "a3b13f48defb6a905bddcf14962d38524ad321232585d741de8b58bf7d7362c9",
  "62040957e9ac304472da0ebb4dc87fd399800253a6758a959beae8b72eaaaa1d",
  "a32779568342762501ce464a6bfb8680ca21883e8b283897d3a0b3be12f58279",
  "f04d114117559f6da1eecc66d8ff7ddb2eac4a57259302c2bd4c37aab185f2db",
  "9fd9c38d614201ab830f7f87a37275121e42c106d4f7cebaedb0c6a3bcd6be29",
  "72746e5beb31ea1a6c71229b9f19cb9ee77bc605bd16d46d6a59d3a6fc780855",
  "9974a3c6a8727b11825182d20e30af3eba81d054be66ec644f44ca9faed26850",
  "e51b6bdb7e997683ef3aa6cb6c519b56d3cabe95a78e9e145f7c886c3dac8bb1",
  "2b888fd7ae2b4d748a2cc8b2d1761bc6281d641129016cad8374b40e72bf3baf",
  "775f24c9db75f39e89b469f9e23bee79c700215a2d3cd5adc9e4a9301aafba6d",
  "0ecbc624d1d0a3ecae646f99285b9bfb85023a419963d7847cf6159a05aec974",
  "6ea96ed730ea6e04100d5798f5461aa424cf544075cf6bc11a856b58eb2d191d",
  "f9813589f380fc86de8cfbe3816bc888bc2a009ce91e22d73c3926d1a209534f",
  "5c472b9fe1fd9666ad71680ed449708968871406e0ba4879ca15f0046d4c0d35",
  "d53802e28e21901f70223ea2574e8b185aa6f9ab43d6aea1c5e1a77bfcf222c1",
  "a2dda14a45c26f5121dcfb4541af61df85179961b8832ec456114e3e0e23e161",
  "8a17a59b0368c16afb9caec54526b6bc190d38a64796d645c2cf80a2c35303a5",
  "05b4d914a22560c94e2f33188bf287ffcc31f61fce3f575456451226cc0807d9",
  "55f62877c8c4b264f1d6d97c8eee2bd2ef0b2947ba4e7786a80e9b19e49bfb6e",
  "7332a39aefe4ef560ad1aed8d12133fd8fb7f419187f714b945e05b916823760",
  "f867e7927b6f9b5c0328f5bb5cf15e095441c3f9f5b2defd6526857229f3d934",
  "73308334babdf4b5d7049cbe6c22bb48fc758274aee6b6a7475172733e146ffa",
  "12eb9ec3972ce17ada44e1b6bc619ea334701df114eeee8571063a41efffcca7",
  "01b9075b592bd693873130537cb4affaa907f9327d41a06beb841294d2289f4f",
  "cc405b7592a253c39b046977654d71e595c5d3267d89110ddf560a77c193549b",
  "cc81741d1a6d2ce8504b44d7d792771b0c4af03eec3dcecfce4510b5fad1041a",
  "c9d668a6e1b2d9a63cbb11fb20b60869e51dd724ff91374a93915e570b1d6830",
  "017218b3762072b347a9b67963de1bf8f0643be3abe1b364c2f28e2ac790fe4b",
  "f84e777782864c8a7bb12b379378dd76427be02dc00219932ec55eb8b2c7a74b",
  "5507570463efcb6388b81611a0757a219e31e622d2b3c592b321505fab502ac9",
  "5656012562f2b9edf2ec271214f3af0ff50e97070d75393f0da312f0b79372c1",
  "d8cd434d11eb23c3d5472b6aec5753244abfa8331aa2e82739041e59c3eeb1a8",
  "e4770aa95b2088de1b7b35ad8294def2af7dc75ae7b03d3c055c03e8b4fd9f51",
  "f676a6c2bdf09b8d53ccc9943ac36e82887b8931c0a4c41163572a742c5373cc",
  "a94b7282effe945ca45f32a8deb04bc224abecb02033bdde06ac345c4497a711",
  "0b0ab24517e940f372ca7fd640807423f370315fdcdc6fad829931013edda879",
  "86cde3af588db9fde87fd76dc942953d2a70be055874fa6f002c2fbefca3a537",
  "917dee54931a9eda1a2eb200366faf5a110f47374b0177a937ca3a1a6481ba52",
  "8624f9d6cf4aae9fd64ae4e88467560c34c51c9d26d77e9fe324c2e410e02c83",
  "68b1d0e87dc1a4e7b6f829b3e09fc474813cc400b38b1105e10579e798a2a51b",
  "3b7304d106de64b0bbe73fe2c7682aa2d61ccc57f18b524cab403970dc0b404b",
  "081669cdf24ad649dcf3b8926d212f720bf4d3952484f943d5fbd108844dfb12",
  "6ff8b3a32ff6b4609b712ea00286bf8066c6830256c26b6cb5d22ad2f2d31bfc",
  "3ef8ef45d8f69ebcf039222c4672dd73cc6c9ad4f05050b286192033043ecefa",
  "26fae06f307f40e1d3255aff21cdce2cb1cba99c02802b3ecd92b811a570e055",
  "a3fe9585ac88c7a0b2c049e8dc0e1362b0ebca038e68818000987751f82c106a",
  "46e290b518fc2e708796728a3ef2a4ee163973244ed844a4ca9d8829a3958e9f",
  "de851b6c3879b0fb095768fbf9718395b0e73b7c27c1c965cd228f35ebe7b167",
  "28947f5f1a05808c3a3518871f8c233494e77e21ae2121140a4bb90c38a5c64b",
  "d84efb1500b2faa43654623f7dd0898027defc8e92026702a628cf61c33ab858",
  "eebffe5710ac800701d28b4149127122657d341f7ad1e13c670ad79558d64b9b",
  "65cfd8f1714752938105bddb57db34f2203eccbb6878d252d99b2ab98dbc9670",
  "93c8893b4e2e3a5c8982dfe1d143cda57d3032783cb4c621c900510d9a339216",
  "14144d9d785bba745a20faac44d7f296eb2b8ddb26ee5a01d416752f54ffec5e",
  "ddfc7702a349814389f592294942e34d2b3d10c347a4a569b4b559790a892f6a",
  "ec579806502c0c8641b5d8a34f14c211c5bdf0391759372b10341f9fbe39bafd",
  "4296d526f79ee350a50b91977b3b990137f2259442473a59d732c66162c2f19e",
  "73f369db4e65baed71859919c237caf373ffb5e3d4b7ea370954ea6095cb6d1c",
  "d81b8964645308372870ea905e2e32cb0c8458f0d0b769cc56d40c7883abcf7c",
  "4142f2e5c4b17abd37534eda2877adaad00fc3203beece6e681572c4194ad784",
  "4b8b7ab1cf92a33098b22e0e162ca3522c54d8baa1767a5fb85716fe691ba65f",
  "7144abb42b0857c5d7ae9b050b6979c3b39fe230ec1876eef75b730239ce516e",
  "f236d724e3f5fd95712dcbaa231a9c6b872cf011e556b47ff56fd7a1ada37dbc",
  "cb06d182e92162a364f17344e4ed251c4eadadb3213e4ec8a5b35617a25fb533",
  "87e753f53559a0a47f5fc09d0e3106a4b3a5f2b101849de4685467058603df12",
  "1fe2574dccb970205dd027d518066857e5f018f2a7b8eb04f16f858a03304ce4",
  "6e703d8089fb614aac651b052ee6dea3c476e37a05abd6cbad8cc36038b40aa2",
  "38f2438935edbed1d1e895e708a63454c7b68bbbd0898a6ca07fd274a39e6875",
  "a50daab0b18d477fc858eff1fc2e1457a2acf5b6f94f49f141470e7ebd1ea33c",
  "5b0e8b9f264cff1808a431be446c611ed1ffddb45e4fbcc2c5bc30f017d528d0",
  "16375c746d6bffbd2d870ac9b18ac4f070effe7f1c3904d39dfddc96a41c4942",
  "522e9ebe16a0b7b121c2568f52afa6f2cbfe4e0c085c8837fac2129fc34fab63",
  "254728835e97a9b7307ac0a2c650a21a6a1a612329e14d8d02a85535c5c095d2",
  "52934a250920a6785b01245ef1d6883355205f32363718d7953ddb8df6a10fea",
  "baefab4bc10ecff11e6fc1f1f5bdc81de5d93590af71e1f0b132bbbb3224a15b",
  "796ac0cd11f8fb53ebb289b2108e2cf339abba7ac79b7f891ebdb8c900559698",
  "569d3d173ae3094db67b463306fe753fda8ae430c409f37099ff3f96312a2af9",
  "77300d307ed45f5106334dc7109993d665eeabe9c5d8d620eb88e3fe3f026884",
  "1c2294c6d0f290885c9bd5766937c10734e1a26db5a0d6b40194b31621ebd610",
  "a610de326194f74af1a494aada8fc3a358967515aba29ab02af6a8ac2753a5de",
  "77abf795ba32929d30279dff8525c96b5dcea899a65c81dda871fcdcea75f86a",
  "c951fc568c1f695770125a4d0e9bdad187709c85b35cc5523333e5d7460386d1",
  "4581075057ca71d4df1280526002777dfaa1eae9c6f34837db77480de236b1db",
  "b7607ead784f3e74d70aad82ec6ab99a7a4e5a41089b2ef54837cfb638606847",
  "e241c5c17b91db05a1d9948eface639c567a7843e512c434b40af34764030e25",
  "35f1d2d3ef31443b26ea616c1cc2f5a94eba3c12f207bb5561aeb102a34e04be",
  "801745aeb4a4295c2ac40f17fceddfa2aa0382e2076b59a246434c96224be563",
  "8740f679a28cc6098f1e074df85cb8d8bbbea538a121ca6dc252f63aed84f55e",
  "c15f5df290a1e87e8e125e266aa0b6ed7762ef7feb76dea70a229d6a4323fb35",
  "1efad18c299b7a4c66ae43d27cb1a622ca12a64fbfe97717f8eba624fbf58011",
  "a4c39860e13b9725b9417b821815284013a122e367b50c22dd9b7bcfff8f349c",
  "1ec3383d5569ba519c7cb9c1aa41f975d2b523296debe7b48d2dfc01f0894d2f",
  "6ca5af9cbfb1bf42a53759565ae76916d1781e62def468384d842ec62606e25e",
  "69d85948d87774cc0865e1faabe7a1a8dceec7a9a4e4da46bbb0f81e722a7275",
  "5d8ac931f9bdaf5952e0ddaee18b9f431248d0c88e62056086365e123e58c8d2",
  "b81a295377fd37a3a5d166eda79bfc0eb0d7b8d9738ae677b496e7c2e32cbf86",
  "190a07333a9d9942d3d8e19ed062f2a5728cb32258db0abb5349d19631195c76",
  "786b141f791d6775b5c38e247582e16dd14660e24aa5067282914f8ea8b79df8",
  "ae6aaab5c9e5e4112b16b67403d835e305819ba7ddf5cf963a7e7e61b9a40054",
  "6fd711e933a3f6ee288b06048c88ab944d431369331df5d928165e2bd8fae1ac",
  "9c45cda39dba09d7d90e93e82ca97e345b7b2af7a1df610f1dab5300a2bf73a2",
];

export const x87Host: Check = {
  id: 'x87-host',
  machine: 'i387',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'i387_bench');
    const items: ItemResult[] = UNITS.map((u, k) => {
      const got = sha256(new TextEncoder().encode(linesText(benchLines(() => compiled(design), unitCases(k)))));
      const ok = got === HOST_SAW[k];
      return { id: u.id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the lines differ from the host\'s x87 unit\'s'] };
    });
    return { check: 'x87-host', unit: 'instruction', items };
  },
};
