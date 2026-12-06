// The division of the tests into parts that can run apart, each on its own host (CI runs each part as a job).
//
// With UGM_PART set to "i/n", only the tests of part i of n run; with it set to "measured", only the tests that measure
// speed (measuredTest), which belong to no numbered part, so that they wait for no other test and keep no other test
// waiting; with it set to "quick", only the tests of the quick check; without it, every test runs. The quick check,
// which a session runs before every push (`npm run check`) and CI's quick job runs, holds every test of a numbered
// part except those that test/costs.json names (each took at least 5 s) and those declared by partsOnlyTest (each
// reruns a check, or needs a browser, which the quick job's host does not have); so a new test is in the quick check
// unless it is measured as long or declares why it cannot be. A test's part is a
// function of its name and of the measured costs in test/costs.json (partOf), so a new test joins a part with no list
// to update. Every test file takes `test` and `describe` from here, never from node:test (test/part.test.ts checks
// this). A test inside a suite has a part of its own, by its own name, so that the long tests of one suite can run in
// different parts; every suite is declared in every part, so a suite sets up only before each of its tests that runs
// (beforeEach), never once for itself (before), which would run in a part that has none of its tests.

import { mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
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

// The part that this process runs: null for every test, "measured" for the tests that measure speed (measuredTest),
// "quick" for the tests of the quick check, or part i of n of every other test.
export function selectedPart(spec: string | undefined): { part: number; of: number } | 'measured' | 'quick' | null {
  if (spec === undefined || spec === '') return null;
  if (spec === 'measured' || spec === 'quick') return spec;
  const m = /^(\d+)\/(\d+)$/.exec(spec);
  const part = Number(m?.[1]);
  const of = Number(m?.[2]);
  if (!m || of < 1 || part < 1 || part > of) throw new Error(`UGM_PART is "${spec}", neither "measured", "quick" nor "i/n" with 1 <= i <= n`);
  return { part, of };
}

// Whether a test of the given name and kind is in the quick check (above), given the measured costs.
export const inQuick = (name: string, kind: Kind, costs: Costs = COSTS): boolean => kind === 'quick' && !(name in costs);

// A test's kind: one that may be in the quick check (test), one that measures speed (measuredTest), or one that runs
// only in a numbered part (partsOnlyTest).
type Kind = 'quick' | 'measured' | 'parts';

const selected = selectedPart(process.env.UGM_PART);
const inPart = (name: string, kind: Kind): boolean =>
  selected === null ||
  (selected === 'measured' ? kind === 'measured' : selected === 'quick' ? inQuick(name, kind) : kind !== 'measured' && partOf(name, selected.of) === selected.part);

// A test that measures speed runs while no other test runs, in this process or in any other process of this
// checkout: each test holds a shared hold for as long as it runs, and a measuring test (measuredTest) takes the one
// exclusive hold, waits for every shared hold to end, and keeps others from starting until it ends. Speed is measured
// in processor time, which other tests slow too where they share a processor core (two hardware threads of one core).
// The holds are files in LOCKS: `exclusive` (a directory holding the file of its holder's process id) and one file
// `s-<pid>-<n>` for each shared hold; the holds of a process that has ended are removed by whoever finds them.
const LOCKS = new URL('../.cache/test-locks/', import.meta.url);
const POLL_MS = 50;
let holds = 0;

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

// The holds kept in the directory `locks` (a URL ending in "/"); the tests' own are in LOCKS, and a check of the holds
// themselves keeps its own elsewhere, so that it waits for no test.
export function holdsIn(locks: URL): { shared(): Promise<() => void>; exclusive(): Promise<() => void> } {
  const EXCLUSIVE = new URL('exclusive', locks);

  // Whether a process other than this one holds the exclusive hold; removes the hold of a process that has ended.
  function exclusiveHeld(): boolean {
    let pid: number;
    try {
      pid = Number(readdirSync(EXCLUSIVE)[0]);
    } catch {
      return false;
    }
    if (Number.isInteger(pid) && pid > 0 && !alive(pid)) {
      rmSync(EXCLUSIVE, { recursive: true, force: true });
      return false;
    }
    return pid !== process.pid; // a directory still without its pid file is held
  }

  async function shared(): Promise<() => void> {
    mkdirSync(locks, { recursive: true });
    const file = new URL(`s-${process.pid}-${holds++}`, locks);
    for (;;) {
      while (exclusiveHeld()) await sleep(POLL_MS);
      writeFileSync(file, '');
      if (!exclusiveHeld()) return () => rmSync(file, { force: true });
      unlinkSync(file);
    }
  }

  async function exclusive(): Promise<() => void> {
    mkdirSync(locks, { recursive: true });
    for (;;) {
      try {
        mkdirSync(EXCLUSIVE);
        writeFileSync(new URL(`exclusive/${process.pid}`, locks), '');
        break;
      } catch {
        exclusiveHeld(); // removes a hold whose process has ended
        await sleep(POLL_MS);
      }
    }
    for (;;) {
      const others = readdirSync(locks).filter((f) => f.startsWith('s-')).filter((f) => {
        const pid = Number(f.split('-')[1]);
        if (pid === process.pid) return false; // a test of this process that encloses this one
        if (alive(pid)) return true;
        rmSync(new URL(f, locks), { force: true });
        return false;
      });
      if (others.length === 0) return () => rmSync(EXCLUSIVE, { recursive: true, force: true });
      await sleep(POLL_MS);
    }
  }

  return { shared, exclusive };
}

export const { shared, exclusive } = holdsIn(LOCKS);

// The test's function, run while it holds a hold of the given kind.
function holding(kind: () => Promise<() => void>, rest: unknown[]): unknown[] {
  const k = rest.findIndex((x) => typeof x === 'function');
  if (k < 0) return rest;
  const fn = rest[k] as (...a: unknown[]) => unknown;
  const out = rest.slice();
  out[k] = async function (this: unknown, ...a: unknown[]) {
    const release = await kind();
    try {
      return await fn.apply(this, a);
    } finally {
      release();
    }
  };
  return out;
}

const declare = (kind: Kind, hold: () => Promise<() => void>) => ((name: string, ...rest: unknown[]) => {
  if (inPart(name, kind)) return (node.test as unknown as (...a: unknown[]) => unknown)(name, ...holding(hold, rest));
}) as typeof node.test;

// A test of a numbered part, which is in the quick check unless test/costs.json names it (above).
export const test = declare('quick', shared);

// A test of a numbered part that is never in the quick check: it reruns a check, or needs a browser.
export const partsOnlyTest = declare('parts', shared);

// A test that measures speed: it runs while no other test runs (above).
export const measuredTest = declare('measured', exclusive);

// A suite is declared in every part; the tests it declares are each in their own part (test).
export const describe = node.describe;
