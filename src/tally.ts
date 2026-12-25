// A tally of the tests that a machine's module made: which way each of them went while the machine ran. A Design tells
// nothing of that, and most of a machine's tests nearly always go one way, so the WebAssembly tier (wasm.ts) can make a
// module again from a tally: one that computes the same, laid out for what this machine does with this program. A tally
// changes only how fast a module is, never what it computes, so one that is of another program, or of a few ticks, does
// no harm but to the speed.
//
// A test is a place in a module where what runs next depends on a value: an `if`, or the choice among a match's arms, each
// of which counts as a test of its own. A module's tests are numbered in the order in which they are generated, which is
// the same for each module of one Design.

// For each test: how often it was made (for an arm: run), and how often it found 0.
export type Tally = { made: Float64Array; zero: Float64Array };

export type Odds = { made: number; yes: number }; // how often a test was made, and in what part of these it found other than 0

export function oddsOf(t: Tally, test: number): Odds {
  const made = t.made[test];
  return { made, yes: made > 0 ? 1 - t.zero[test] / made : 0 };
}

// One tally of what two of the same tests found, in which the older one counts half: what a machine does changes.
export function together(older: Tally, newer: Tally): Tally {
  const sum = (a: Float64Array, b: Float64Array): Float64Array => b.map((x, i) => x + a[i] / 2);
  return { made: sum(older.made, newer.made), zero: sum(older.zero, newer.zero) };
}

// The numbers below were chosen by measuring slow machines in Chromium 159, whose engine takes branch hints; an engine of
// another age can gain less, or lose, by the same module.

// The part of its tests below which a way is rare: the engine is told so, and puts what is rare out of the way.
const RARE = 0.05;
// What a processor loses when it guesses a test wrong, in expression nodes that it could have computed.
const GUESS = 10;
// The most expression nodes that are computed whether they are needed or not, to spare a test that is hard to guess, and
// the least part of its tests that go the other way when a test is.
const BOTH = 10;
const HARD = 0.1;
// The most expression nodes that a settle computes for nothing, on average, to spare the test that would skip them.
const FOR_NOTHING = 4;
// The least part of a match's runs in which one arm runs for that arm to be tried first.
const FIRST = 0.6;

// The way that a test nearly always goes, for the engine: null when neither.
export const mostly = ({ made, yes }: Odds): 0 | 1 | null => (made === 0 ? null : yes <= RARE ? 0 : yes >= 1 - RARE ? 1 : null);

// Whether to test the left operand of an `&&` or `||`, to compute the right one, of `nodes` nodes, only when it is needed. `skips`:
// the part of the tests in which it is not.
export const worthSkipping = (skips: number, nodes: number): boolean => skips * nodes > 1 + Math.min(skips, 1 - skips) * GUESS;

// Whether to compute both values of a choice, of `nodes` nodes together, and then choose.
export const worthBoth = ({ made, yes }: Odds, nodes: number): boolean => made > 0 && nodes <= BOTH && Math.min(yes, 1 - yes) > HARD;

// Whether to compute `nodes` nodes of a settle without the test that tells whether they are needed.
export const worthAlways = ({ made, yes }: Odds, nodes: number): boolean => made > 0 && (1 - yes) * nodes < FOR_NOTHING;

// The arm of a match to try first, by how often each arm ran (-1: none).
export function firstArm(runs: number[]): number {
  const all = runs.reduce((n, x) => n + x, 0);
  return all > 0 ? runs.findIndex((x) => x >= FIRST * all) : -1;
}
