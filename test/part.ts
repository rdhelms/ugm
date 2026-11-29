// The division of the tests into parts that can run apart, each on its own host (CI runs each part as a job).
//
// With UGM_PART set to "i/n", only the tests of part i of n run; without it, every test runs. A test's part is a
// function of its name alone (partOf), so a new test joins a part with no list to update. Every test file takes
// `test` and `describe` from here, never from node:test (test/part.test.ts checks this); a test or suite declared
// inside a suite is in its suite's part.

import * as node from 'node:test';

// FNV-1a of the name's UTF-16 code units, taken modulo n: a part from 1 to n.
export function partOf(name: string, n: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0;
  return (h % n) + 1;
}

// The part that this process runs, or null for every test.
export function selectedPart(spec: string | undefined): { part: number; of: number } | null {
  if (spec === undefined || spec === '') return null;
  const m = /^(\d+)\/(\d+)$/.exec(spec);
  const part = Number(m?.[1]);
  const of = Number(m?.[2]);
  if (!m || of < 1 || part < 1 || part > of) throw new Error(`UGM_PART is "${spec}", not "i/n" with 1 <= i <= n`);
  return { part, of };
}

const selected = selectedPart(process.env.UGM_PART);
let suiteDepth = 0; // how many suites are being declared around the current declaration

function inPart(name: string): boolean {
  return selected === null || suiteDepth > 0 || partOf(name, selected.of) === selected.part;
}

export const test = ((name: string, ...rest: unknown[]) => {
  if (inPart(name)) return (node.test as unknown as (...a: unknown[]) => unknown)(name, ...rest);
}) as typeof node.test;

// A suite's callback runs while the suite is declared, so the tests it declares are counted as inside it.
export const describe = ((name: string, ...rest: unknown[]) => {
  if (!inPart(name)) return;
  const args = rest.map((x) => typeof x !== 'function' ? x : function (this: unknown, ...a: unknown[]) {
    suiteDepth++;
    try {
      return (x as (...a: unknown[]) => unknown).apply(this, a);
    } finally {
      suiteDepth--;
    }
  });
  return (node.describe as unknown as (...a: unknown[]) => unknown)(name, ...args);
}) as typeof node.describe;
