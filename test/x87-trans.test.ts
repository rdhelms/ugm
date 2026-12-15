// Checks of the 80387's transcendental instructions (machines/x86, FPU 3) that the evidence check checks/x87-trans.ts
// rests on and does not itself make: GNU bc, run here, gives for each case of the check the value of the function
// that the description states to 100 decimal places, and that value, rounded to the extended format by the case's
// rounding control, gives the lines whose SHA-256 the check records. Each value is required to lie farther than
// 10^-75 from every boundary between two rounded values, far beyond the error of bc's 100 places for these operands
// (pi's error times x is below 10^-80), so that its rounding is that of the exact value (and every result is
// inexact). On a host without bc the test is skipped.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { sha256 } from '../src/index.ts';
import { BC_SAW, UNITS, resultsText, unitCases } from '../checks/x87-trans.ts';

const SCALE = 100;
const P66 = 0x3243F6A8885A308D3n; // pi rounded to 66 bits, times 2^64

// An 80-bit value as an exact expression of bc.
function exact(v: bigint): string {
  const s = (v >> 79n) & 1n;
  const e = Number((v >> 64n) & 0x7FFFn) - 16383 - 63;
  const sig = v & 0xFFFFFFFFFFFFFFFFn;
  const mag = e >= 0 ? `(${sig}*2^${e})` : `(${sig}/2^${-e})`;
  return s ? `(-${mag})` : mag;
}

// The expressions of a case's results, by the instruction's second byte.
function expressions(modrm: number, loads: bigint[]): string[] {
  const x = exact(loads[0]);
  const t = `(${x}*pi/p)`;
  switch (modrm) {
    case 0xFE: return [`s(${t})`];
    case 0xFF: return [`c(${t})`];
    case 0xFB: return [`s(${t})`, `c(${t})`];
    case 0xF2: return [`s(${t})/c(${t})`];
    case 0xF0: return [`e(${x}*l(2))-1`];
    case 0xF3: {
      const y = exact(loads[1]);
      const xs = (loads[0] >> 79n) & 1n;
      const ys = (loads[1] >> 79n) & 1n;
      return [xs === 0n ? `a(${y}/${x})` : ys === 0n ? `a(${y}/${x})+pi` : `a(${y}/${x})-pi`];
    }
    case 0xF1: return [`${exact(loads[1])}*l(${x})/l(2)`];
    default: return [`${exact(loads[1])}*l(1+${x})/l(2)`];
  }
}

// bc's value (a decimal it printed) rounded to the extended format by rounding control rc, as its 20 hexadecimal
// digits, and whether rounding raised the magnitude.
function rounded(text: string, rc: number): [string, number] {
  const neg = text.startsWith('-');
  const [ip, fp = ''] = text.replace('-', '').split('.');
  const d = 10n ** BigInt(fp.length);
  const n = BigInt(ip || '0') * d + BigInt(fp || '0');
  if (n === 0n) throw new Error('a result of 0');
  let e = n.toString(2).length - d.toString(2).length;
  while ((e >= 0 ? n >> BigInt(e) : n << BigInt(-e)) < d) e--;
  while ((e >= 0 ? n >> BigInt(e + 1) : n << BigInt(-e - 1)) >= d) e++;
  const sh = 63 - e;
  const num = sh >= 0 ? n << BigInt(sh) : n;
  const den = sh >= 0 ? d : d << BigInt(-sh);
  let q = num / den;
  const rem = num - q * den;
  // 10^-75, in units of den: den / ulp x 10^-75, the ulp being 2^-sh.
  const margin = (sh >= 0 ? den << BigInt(sh) : den >> BigInt(-sh)) / 10n ** 75n;
  const near = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) <= margin;
  if (near(rem, 0n) || near(rem, den) || near(2n * rem, den)) throw new Error(`bc's value ${text} lies too near a boundary between rounded values`);
  const up = rc === 0 ? 2n * rem > den : rc === 1 ? neg : rc === 2 ? !neg : false;
  if (up) q++;
  if (q === 1n << 64n) {
    q = 1n << 63n;
    e++;
  }
  const v = ((neg ? 1n : 0n) << 79n) | (BigInt(e + 16383) << 64n) | q;
  return [v.toString(16).padStart(20, '0'), up ? 1 : 0];
}

test('GNU bc\'s values, correctly rounded, give for each unit of checks/x87-trans.ts the lines whose SHA-256 the check records', (t) => {
  if (spawnSync('bc', ['--version']).status !== 0) return t.skip('this host has no bc');
  assert.equal(UNITS.length, BC_SAW.length);
  UNITS.forEach((u, k) => {
    const cases = unitCases(k);
    const exprs = cases.map((c) => expressions(u.modrm, c.loads));
    const program = [`scale=${SCALE}`, `pi=4*a(1)`, `p=${P66}/2^64`, ...exprs.flat()].join('\n') + '\n';
    const out = execFileSync('bc', ['-l', '-q'], { input: program, maxBuffer: 1 << 26 }).toString().replace(/\\\n/g, '').trim().split('\n');
    let at = 0;
    const lines = cases.map((c, i) => {
      const rc = (c.cw >> 10) & 3;
      const parts = exprs[i].map(() => rounded(out[at++], rc));
      return parts.length === 2 ? `${parts[0][0]} - ${parts[1][0]} -` : `${parts[0][0]} ${parts[0][1]}`;
    });
    assert.equal(sha256(new TextEncoder().encode(resultsText(lines))), BC_SAW[k], u.id);
  });
});
