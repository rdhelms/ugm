// The chips of the Sega Saturn against those of Ymir (https://github.com/StrikerX3/Ymir, GPL-3.0) at revision YMIR_REVISION. The
// corpora are UGM's own: each file with a Comparison sets a chip up from pseudo-random sequences, in cases of several units.
//
// Each unit has the SHA-256 of what Ymir gives, driven by test/saturn-ymir-oracle.cpp; test/saturn-ymir.test.ts compiles Ymir at that
// revision (fetched at test time, never stored here, and nothing of its sources was read for UGM's descriptions) and requires that it
// gives exactly these hashes. The checks run on the WebAssembly tier.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { sha256 } from '../src/sha256.ts';

export const YMIR_REVISION = 'd82da4045ed643ad84e0752099606293569a1b00';

export type Next = (n: number) => number;
export type Sources = { file: string; text: string }[];
export type Comparison = {
  id: string;
  machine: string;
  unit: string; // what a unit is, in words
  units: readonly string[];
  cases: number; // in each unit
  files: string[];
  // The orders for test/saturn-ymir-oracle.cpp of a case, and what of its answer is compared.
  orders: (unit: number, k: number) => number[];
  disc?: (unit: number) => Uint8Array; // for a comparison of whole consoles, which UGM's own start-up program starts
  judged?: (answer: Uint32Array, unit: number, k: number) => ArrayLike<number>;
  // What UGM's description gives in a case, in the same form.
  runner: (sources: Sources) => (unit: number, k: number) => ArrayLike<number>;
  // For each unit, the first 8 bytes of the SHA-256 of what Ymir gives in all its cases, in hexadecimal digits.
  saw: readonly string[];
};

// A row of numbers that a seed fixes: each call gives one from 0 to n - 1.
export function sequence(seed: number): Next {
  let s = Math.imul(seed, 0x9e3779b1) ^ 0x5bd1e995;
  const next = (n: number): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) % n;
  };
  for (let i = 0; i < 5; i++) next(2);
  return next;
}

export function digest(results: ArrayLike<number>[]): string {
  const all = new Uint32Array(results.reduce((n, r) => n + r.length, 0));
  results.reduce((at, r) => { all.set(r, at); return at + r.length; }, 0);
  return sha256(new Uint8Array(all.buffer)).slice(0, 16);
}

export function checkOf(c: Comparison): Check {
  return {
    id: c.id,
    machine: c.machine,
    async run(env: CheckEnv): Promise<CheckResult> {
      const run = c.runner(await Promise.all(c.files.map(async (file) => ({ file, text: await env.text(file) }))));
      const items = c.units.map((id, u): ItemResult => {
        const ok = digest(Array.from({ length: c.cases }, (_, k) => run(u, k))) === c.saw[u];
        return { id, passed: ok ? 1 : 0, total: 1, failures: ok ? [] : ["what it gives differs from what was recorded"] };
      });
      return { check: c.id, unit: c.unit, items };
    },
  };
}
