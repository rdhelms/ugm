// The division of the tests into parts that can run apart, each on its own host (CI runs each part as a job).
//
// With UGM_PART set to "i/n", only the tests of part i of n run; without it, every test runs. A test's part is a
// function of its name and of the measured costs in test/costs.json (partOf), so a new test joins a part with no list
// to update. Every test file takes `test` and `describe` from here, never from node:test (test/part.test.ts checks
// this); a test or suite declared inside a suite is in its suite's part.

import { readFileSync } from 'node:fs';
import * as node from 'node:test';

// How long the longest tests took, in seconds, as measured by test/costs.ts from the output of a run. It decides only
// which part a test runs in, never whether it runs: a test it does not name, or names wrongly, still runs in one part.
export type Costs = Record<string, number>;
const COSTS = JSON.parse(readFileSync(new URL('costs.json', import.meta.url), 'utf8')) as Costs;

// A name's part, from 1 to n. The tests that `costs` names are placed longest first, each in the part whose tests so
// far take least time (the first such part on a tie), so that the parts take about equally long; every other name
// is placed by FNV-1a of its UTF-16 code units, taken modulo n.
export function partOf(name: string, n: number, costs: Costs = COSTS): number {
  const placed = placement(costs, n).get(name);
  if (placed !== undefined) return placed;
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0;
  return (h % n) + 1;
}

const placements = new Map<Costs, Map<number, Map<string, number>>>();
function placement(costs: Costs, n: number): Map<string, number> {
  const byN = placements.get(costs) ?? new Map<number, Map<string, number>>();
  placements.set(costs, byN);
  let out = byN.get(n);
  if (!out) {
    out = new Map();
    const load = new Array<number>(n).fill(0);
    const order = Object.entries(costs).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0));
    for (const [name, cost] of order) {
      const p = load.indexOf(Math.min(...load));
      load[p] += cost;
      out.set(name, p + 1);
    }
    byN.set(n, out);
  }
  return out;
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
