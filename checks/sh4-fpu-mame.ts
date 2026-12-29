// The four operations of the SH-4's floating-point unit that are not ordinary arithmetic (FIPR, FTRV as four of FIPR's sums,
// FSRRA and FSCA) against MAME's description of the circuit that computes them (src/devices/cpu/sh/sh4fpu.cpp, MIT) at
// revision MAME_REVISION. The operands are UGM's own: for FIPR's sum and FSRRA pseudo-random numbers, one third of them
// near 1 and one third with zeros, infinities, numbers below the normal ones and values that are no number, for each
// of the two rounding modes with and without FPSCR.DN; for FSCA every angle, in both rounding modes.
//
// Each unit has the SHA-256 of what MAME's functions give, driven by test/sh4-fpu-oracle.cpp; test/sh4-fpu.test.ts
// compiles them at that revision (fetched at test time, never stored here) and requires that they give exactly these
// hashes. The check runs on the compiled tier.

import { compiled } from '../src/compile.ts';
import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';
import { sequence } from './saturn-ymir.ts';

export const MAME_REVISION = 'db1f1600b9f2db23099e29b72fa7540ab2d85038';
const FILES = ['machines/webassembly/float.ugm', 'machines/sh4/arithmetic.ugm'];
const BENCH = `component sh4_fpu_bench {
  in rz: u1; in dn: u1;
  in a0: u32; in a1: u32; in a2: u32; in a3: u32; in b0: u32; in b1: u32; in b2: u32; in b3: u32;
  out sum: u32; out root: u32; out sine: u32;
  comb {
    sum = sh4_inner(dn, rz, a0, a1, a2, a3, b0, b1, b2, b3);
    root = sh4_one_over_root(dn, rz, a0);
    sine = sh4_sine(rz, a0[15:0]);
  }
}`;

export const UNITS = ['FIPR', 'FSRRA', 'FSCA'] as const;
const OUTPUTS = ['sum', 'root', 'sine'] as const;
export const SAW = [
  '223b5b59d9ce5f9c774c62cbd437cc726308d4488896f58eebc9db1904c5a563',
  '46dc7cd996040453702cc1d23bd5cff591784735ac1f8b2f3535249071ccce3d',
  '8ce84f5f8c6a8cf352e58f7697edf53d2a8c44054883c81fff7cdbd73bfdf372',
];

const SPECIAL = [0, 0x80000000, 0x7f800000, 0xff800000, 0x7fc00000, 0x7f800001, 1, 0x807fffff, 0x3f800000, 0xbf800000];
export type Operands = { rz: number; dn: number; v: number[] };
export function operands(unit: number): Operands[] {
  if (unit === 2) return Array.from({ length: 1 << 17 }, (_, i) => ({ rz: i >> 16, dn: 1, v: [i & 0xffff, 0, 0, 0, 0, 0, 0, 0] }));
  const next = sequence(unit + 1);
  const word = (): number => next(0x10000) * 0x10000 + next(0x10000);
  const number = (kind: number): number => {
    if (kind === 0) return ((word() & 0x807fffff) | ((118 + next(18)) << 23)) >>> 0;
    return kind === 1 && next(7) === 0 ? SPECIAL[next(SPECIAL.length)] : word();
  };
  return Array.from({ length: 20000 }, (_, i) => ({ rz: next(2), dn: next(2), v: Array.from({ length: 8 }, () => number(i % 3)) }));
}
export const digest = (results: number[]): string => sha256(new Uint8Array(Uint32Array.from(results).buffer));

export const sh4FpuMame: Check = {
  id: 'sh4-fpu-mame',
  machine: 'sh4',
  async run(env: CheckEnv): Promise<CheckResult> {
    const sources = await Promise.all(FILES.map(async (file) => ({ file, text: await env.text(file) })));
    const m = compiled(elaborate([...sources, { file: 'bench.ugm', text: BENCH }], 'sh4_fpu_bench'));
    const inputs = ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3'].map((n) => m.signalSlot(n));
    const [rz, dn] = ['rz', 'dn'].map((n) => m.signalSlot(n));
    const items = UNITS.map((id, unit): ItemResult => {
      const out = m.signalSlot(OUTPUTS[unit]);
      const ok = digest(operands(unit).map((o) => {
        m.setSignalValue(rz, BigInt(o.rz));
        m.setSignalValue(dn, BigInt(o.dn));
        o.v.forEach((x, k) => m.setSignalValue(inputs[k], BigInt(x)));
        m.settle();
        return m.signalNumber(out);
      })) === SAW[unit];
      return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ["what it gives differs from MAME's"] };
    });
    return { check: this.id, unit: 'operation', items };
  },
};
