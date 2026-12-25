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
//
// Every pin was taken again when a fault was corrected in every generation: an IRET in virtual-8086 mode with NT set
// returned to the task that the TSS's back link names, not to the address on the stack (test/i486.test.ts). Without
// that correction each processor's canonical form is the one pinned before. The boards' drives were changed with it: they
// read their medium in parts, and dos_pc was given a CD-ROM drive and chips that answer at their own ports only. With the
// drive and the boards before that, and without the name of the medium that a save changes, each board's canonical form is
// the one pinned before too.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate } from '../src/index.ts';
import { machineSources } from './load.ts';
import { canonicalHash } from './canonical.ts';

// [the directory of machines/ whose sources the root needs, the root, the SHA-256 of its canonical form (above)].
const PINS: [string, string, string][] = [
  ['i8088', 'i8088', '864c165ecc5c10f4416c5e98ea97f7f8032899a7c62b9b0b5704979a94075881'],
  ['i8088', 'i8088_bench', '0ffb75e37149f62d1922894fbff22dabfb8858b92af81b9734f01233a47be3b6'],
  ['i386', 'i386', '0f78ec234abd9f0310b1edffd0b94e4d2d2457b4dfa6ec4a461b8bf2a60a5761'],
  ['i386', 'i386ex', '7d7da0ab8862dcaf0fc14251b1205e51b571847681092ce6471a5eb9ff504109'],
  ['i386', 'i386_bench', 'b874dc81b0e4c159dae1cd87ffa6ed867122ce65cbc441b8892346a2aba06ced'],
  ['i386', 'i386_rom_bench', '8271128589d9a28cdb9fc797d3a06a59a7e850b4ac9426fb87f97ceaa2d0eae8'],
  ['i387', 'i386_387', 'e639abfd15e63844c1e603cbf0c7c4c32125a70b7b1fb9928b79756a02a4692a'],
  ['i387', 'i387_bench', '68bfe6395c2392a5ae68e6cc48b859d6ca6db74275d5edb94e295997c56af801'],
  ['ibmpc', 'ibm_pc_xt', 'e7f23dd61ca3ee1f0fe575f9db8570b3a42ae491be105569a4441e4a8c7e57b0'],
  ['ibmpc', 'ibm_pc_xt_ega', '454954cc4bb2ae3970a7b1d69ac4da269dc79296aa34adabc128cf2c1f8cc778'],
  ['ibmpc', 'ibm_pc_xt_vga', 'f6ea69abbf5a6393e2ad14e4397ecb30c327501fa860ad823efa3e09c92fad66'],
  ['ibmpc', 'ibm_pc_xt_vga_adlib', '00804b2bfb3f8f5910297c6be0e02ed657c3910bb45a1d52bbc2ed47e1341ddc'],
  ['ibmpc', 'ibm_pc_xt_vga_sb', 'a31b6044d9778c2f8312acbdd8295e2b651e4c36c794775ea349abc6a05e7dea'],
  ['dos-pc', 'dos_pc', 'a66d3c761db0126f3fdd0a56f61fe06e2966f333b97d4894178e7e7a686e7c42'],
];

for (const [dir, root, pinned] of PINS) {
  test(`x86 generations 0 and 3: ${root} is the design it was at its pin`, () => {
    assert.equal(canonicalHash(elaborate(machineSources(dir), root)), pinned);
  });
}
