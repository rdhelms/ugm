// Generations 0 and 3 of the x86 family's description (machines/x86) are the designs they were before generation 4
// was given its cache and its burst bus: each model and board of those generations below has the canonical form
// (test/canonical.ts) that it had at commit f00c887, whose SHA-256 is pinned here. The canonical form leaves out the
// code that a design's parameters make unreachable and the state that nothing reads, so these designs run as they ran
// then, tick for tick, whatever the description adds for generation 4 alone. A change to how generation 0 or 3 runs
// changes its pin, and is then a decision of its own, made with the evidence that the change needs.
//
// dos_pc's pin is not f00c887's: its board (machines/dos-pc, at_board) was given its clocks as parameters (the
// processor's, the I/O channel's, and the timer's taken from the board's oscillator) and a socket for an option ROM,
// which changed its design but not its processor's (i386_387's canonical form was f00c887's). With dos_pc's parameters
// the board runs as before: booting FreeDOS, the RAM, the VGA's memory and the processor's address were the same at
// every half second for 4 seconds, and every claim on dos_pc was rerun on it.
//
// Every pin was then taken again when the description gained the parameters TICK, RAM_BITS and ROM_BITS (one tick is
// one instruction, with TICK 1): with TICK 0 each of these designs' canonical forms is the one pinned before, but for
// the names of its tables, which name the component's parameters.
//
// Every pin was taken again when two faults were corrected in every generation: the interrupt that ends HLT was taken
// after the instruction that follows HLT, not before it (test/x86-halt.test.ts), and a read of the VGA's memory gave
// what the read before it had loaded until its second tick. Without those two corrections each canonical form is the
// one pinned before, but for the names of its tables, which name the parameter CLOCKS too.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate } from '../src/index.ts';
import { machineSources } from './load.ts';
import { canonicalHash } from './canonical.ts';

// [the directory of machines/ whose sources the root needs, the root, the SHA-256 of its canonical form (above)].
const PINS: [string, string, string][] = [
  ['i8088', 'i8088', '9f68379b86eb47c3839deb6a3808708c47f0efd790edf0d97932456bb8d6588d'],
  ['i8088', 'i8088_bench', 'a1cdc1397fc14c9dbd8b1c2d830faacf303fa23bc218ac4ab7eece1436bd2f8b'],
  ['i386', 'i386', '989298fc426e8d7a5c6017e4a55b789e60207a6985adc12ed80a763110c3ffba'],
  ['i386', 'i386ex', 'b959be969a02eccdf760fca31cc0c9edc744bb38062658f4da7d8ab192f2218b'],
  ['i386', 'i386_bench', '95927b813f7774a33a4a15f3954a9b3897e1896a889a15008d3d5b906a6cf430'],
  ['i386', 'i386_rom_bench', 'cc16cced00d4c50869970831a8f519be317f12bab804ed40e5d06ace2e9dc982'],
  ['i387', 'i386_387', 'e68dc0bc6161d646d3a640a21c1647ffe6cd1319f2734ac15be5a81063af10e7'],
  ['i387', 'i387_bench', '9e75caf880696b35a9f54dd999dbbd5f3de77f994bee00208726ba3eb59c3c99'],
  ['ibmpc', 'ibm_pc_xt', 'f15b99a09fddb62f8cc4366b12c923ebe874ee01d13a8fd4ab46ef4be4ea8387'],
  ['ibmpc', 'ibm_pc_xt_ega', '03a762397f4fc5a690cd6deb402785307d0cb0b060d33b674ceb5b2489eb7d5f'],
  ['ibmpc', 'ibm_pc_xt_vga', 'b593a11d5fa171bcef8a76174a1b5a06e1fbb10836cf35483639cb062f2cc5fe'],
  ['ibmpc', 'ibm_pc_xt_vga_adlib', 'c47e08de91fb98883e81aae798cec1d407ce0870cd1d68f3bcc2b5740fd24402'],
  ['ibmpc', 'ibm_pc_xt_vga_sb', 'c5bf6a9a45a24a6496163259ee0ffd46f2bf743d2a2d6fac5ed2e86410326c25'],
  ['dos-pc', 'dos_pc', '12b8010c35d67925735efdac86867c15320567f8deb070f5ce245af9f952e6b8'],
];

for (const [dir, root, pinned] of PINS) {
  test(`x86 generations 0 and 3: ${root} is the design it was at its pin`, () => {
    assert.equal(canonicalHash(elaborate(machineSources(dir), root)), pinned);
  });
}
