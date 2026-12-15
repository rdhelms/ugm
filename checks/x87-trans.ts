// The 80387's transcendental instructions (machines/x86, FPU 3; machines/i387's bench) against GNU bc. The corpus is
// UGM's own: for each instruction and each rounding control, 256 operands of ordinary values, within the ranges that
// the Intel 80387 Programmer's Reference Manual (1987) defines the instruction for, each run on the bench as the
// cases of checks/x87-host.ts run (all exceptions masked, precision control 3). The expected result of a case is the
// function's value as test/x87-trans.test.ts has GNU bc compute it, to 90 decimal places, rounded to the extended
// format by the rounding control: the correctly rounded value, and C1 (whether rounding raised the magnitude). The
// check records, for each unit, the SHA-256 of those lines, which the test requires that bc's values give again.
//
// The functions are those that the description states (machines/x86/x86.ugm): FSIN, FCOS, FSINCOS and FPTAN of x at
// x pi / p, p being pi rounded to 66 bits; F2XM1 2^x - 1; FPATAN the angle of (ST(0), ST(1)); FYL2X ST(1) log2(ST(0));
// FYL2XP1 ST(1) log2(ST(0) + 1). The operands: for FSIN, FCOS, FSINCOS and FPTAN, magnitudes from 2^-60 to 2^62; for
// F2XM1, magnitudes from 2^-60 to 1 (not 1 itself, whose result is exact); for FPATAN, each operand of magnitude 2^-60
// to 2^60; for FYL2X, x from 2^-200 to 2^200 (not a power of 2, whose logarithm is exact) and y of magnitude 2^-30 to
// 2^30; for FYL2XP1, |x| from 2^-60 to 1 - sqrt(2)/2 and y as for FYL2X. A result whose exact value is so near the
// boundary between two rounded values that 90 places of bc cannot place it would be wrong; none is in the corpus.

import { elaborate } from '../src/elaborate.ts';
import { compiled } from '../src/compile.ts';
import { sha256 } from '../src/sha256.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { FILES, J, Rand, benchLines, blank, ext, type Case } from './x87-host.ts';

// A unit: an instruction (the second byte of D9h xxh), how many operands it takes, and its operands' generator.
type Unit = { id: string; modrm: number; operands: (r: Rand) => bigint[] };

// A value of sign s and magnitude between 2^lo and 2^hi.
function magnitude(r: Rand, lo: number, hi: number, s = r.int(2)): bigint {
  return ext(s, 0x3FFF + lo + r.int(hi - lo), J | r.bits(63));
}

export const UNITS: Unit[] = [
  { id: 'FSIN (D9h FEh)', modrm: 0xFE, operands: (r) => [magnitude(r, -60, 62)] },
  { id: 'FCOS (D9h FFh)', modrm: 0xFF, operands: (r) => [magnitude(r, -60, 62)] },
  { id: 'FSINCOS (D9h FBh)', modrm: 0xFB, operands: (r) => [magnitude(r, -60, 62)] },
  { id: 'FPTAN (D9h F2h)', modrm: 0xF2, operands: (r) => [magnitude(r, -60, 62)] },
  { id: 'F2XM1 (D9h F0h)', modrm: 0xF0, operands: (r) => [magnitude(r, -60, 0)] },
  { id: 'FPATAN (D9h F3h)', modrm: 0xF3, operands: (r) => [magnitude(r, -60, 60), magnitude(r, -60, 60)] },
  { id: 'FYL2X (D9h F1h)', modrm: 0xF1, operands: (r) => [ext(0, 0x3FFF - 200 + r.int(400), J | (r.bits(63) || 1n)), magnitude(r, -30, 30)] },
  { id: 'FYL2XP1 (D9h F9h)', modrm: 0xF9, operands: (r) => {
    const s = r.int(2);
    const e = -60 + r.int(59); // 2^-60 to below 2^-2
    const x = r.int(4) === 0 ? ext(s, 0x3FFD, J | (r.bits(63) & 0x95F619980C4336F7n)) : ext(s, 0x3FFF + e, J | r.bits(63));
    return [x, magnitude(r, -30, 30)];
  } },
];

export const PER_RC = 256;

// The cases of a unit: PER_RC for each rounding control, all exceptions masked.
export function unitCases(k: number): Case[] {
  const r = new Rand(0x387F + k * 7919);
  const out: Case[] = [];
  for (let rc = 0; rc < 4; rc++) {
    for (let i = 0; i < PER_RC; i++) {
      out.push({ cw: 0x037F | (rc << 10), loads: UNITS[k].operands(r), op: 0xD9, modrm: UNITS[k].modrm, prefix: 0, mem: blank() });
    }
  }
  return out;
}

// The results of a case, from the bench's line (test/x87-host-oracle.c's format): for each result, its 80-bit value
// in hexadecimal and C1 ("-" for FSINCOS, which sets C1 once for two results). FSINCOS gives sin then cos, FPTAN the
// tangent (below the 1 it pushes), the others their one result.
export function resultsOf(line: string, modrm: number): string {
  const f = line.split(' ');
  const c1 = ((parseInt(f[1], 16) >> 9) & 1).toString();
  if (modrm === 0xFB) return `${f[4]} - ${f[3]} -`;
  if (modrm === 0xF2) return `${f[4]} ${c1}`;
  return `${f[3]} ${c1}`;
}

export const resultsText = (lines: string[]): string => lines.map((l) => `${l}\n`).join('');

// The SHA-256 of bc's correctly rounded results for each unit, in the order of UNITS.
export const BC_SAW: string[] = [
  "162cb9adc26ee14e971a3043379639ab6c470322dd90309baed3f73eab2f5e3e",
  "3e995d20a47c53a5db148d844dd437f62d9e8daa26821df5f1c83ef64c6c74f4",
  "333fddea2a672bb57944342332eebb0a52d2d13c36252d6ff0c7b12602233f56",
  "6d1d12c29b1221f27a2b0a0f2af1c429a436e1549313c5d8361400eaa8293e9e",
  "fce1753b9bcc7a0fd8f342f9c40123ab066c0788fadff832aa767491dec33773",
  "dd506d11e7e22c9c3aac1aef065a7273ab52b3a1fc66e733e20f9447b0a1ff9f",
  "c1f2834bdf531c09a13f314ee56394fca7a4f86551634d4714ec790cc9d5b05b",
  "6e2179739ae14831628d2cd3edb6b629c0bdfff8fb2dc8443558d1c08be388e1",
];

export const x87Trans: Check = {
  id: 'x87-trans',
  machine: 'i387',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const design = elaborate(sources, 'i387_bench');
    const items: ItemResult[] = UNITS.map((u, k) => {
      const lines = benchLines(() => compiled(design), unitCases(k)).map((l) => resultsOf(l, u.modrm));
      const ok = sha256(new TextEncoder().encode(resultsText(lines))) === BC_SAW[k];
      return { id: u.id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ['the results differ from bc\'s, correctly rounded'] };
    });
    return { check: 'x87-trans', unit: 'instruction', items };
  },
};
