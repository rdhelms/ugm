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
//
// The pins of the six boards with a floppy disk controller were taken again when a person could change their disks while
// they run (machines/upd765, and the boards' `removable`). With the controller and the declarations before that, each
// canonical form is the one pinned before; no processor's pin changed.
//
// The pins of the three PC XTs with a serial port were taken again when that port took its machine's ticks a second as a
// parameter, for which its crystal's count of ticks is 32 bits wide in place of 23. Nothing else in their canonical forms
// changed.
//
// The pins of the two PC XTs with an FM chip were taken again when the YM3812 was given its reset pin, which both cards
// hold at 0. Without the pin and what it does at 1, each canonical form is the one pinned before. They were taken again when it
// was given the parameter WAVEFORMS, which is only in the names of its tables: without it there, each is the one pinned before. And again when it was given the
// parameter HELD, which is 0 here, and the output `whole`, which neither card uses, and the converter became a function of its
// own: with these three undone, each is the one pinned before.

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
  ['ibmpc', 'ibm_pc_xt', '380d1ed3175adf375cbcfde8625cc0c76ea83ae755beef4f9bccbd593fdc0f8f'],
  ['ibmpc', 'ibm_pc_xt_ega', 'c540603e52fe6ee1a016ab8337a80816b084ae341197957f7fe0b48dbf97c86b'],
  ['ibmpc', 'ibm_pc_xt_vga', '187851d4a3492655cef478e66acf9b2f2f35bfac3f1fd934d7929c2b13d62a5f'],
  ['ibmpc', 'ibm_pc_xt_vga_adlib', '74d70539580899bd3a985eda565de97f30a687d4a6150dc48f7cefd376900276'],
  ['ibmpc', 'ibm_pc_xt_vga_sb', '4077e68e669f6c80e630fe142e5f89f6a1ab84848da9a215eca565c30eb39dee'],
  ['dos-pc', 'dos_pc', 'd62cb184d262c3e58f9e72523ec401946542cc15a1c6c81151f2a54cc93268c6'],
];

for (const [dir, root, pinned] of PINS) {
  test(`x86 generations 0 and 3: ${root} is the design it was at its pin`, () => {
    assert.equal(canonicalHash(elaborate(machineSources(dir), root)), pinned);
  });
}
