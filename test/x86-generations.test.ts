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
//
// Every pin was taken again when the x87 was given faster ways to normalize, round, divide, and take square roots, sines
// and cosines (test/x87-host.test.ts and checks/x87-trans.ts compare its results), when what an instruction begins
// with became a procedure of its own and the clocks of ENTER's levels were added in `clocks`, and when the x87 was given
// its access to memory at once, which with TICK 0 is never taken (`fdirect` is 0). With these undone, each canonical form
// is the one pinned before.
//
// Every pin was taken again when the description gained the parameter PAGE_BITS (the bits of a page's number, with TICK 1). With
// TICK 0 each canonical form is the one pinned before, but for the names of its tables, which name the component's parameters.
//
// dos_pc's pin was taken again when the PCs with a Sound Blaster 16 were given a sound bank module (machines/sound-bank), of
// which dos_pc has nothing: but its memories name the tables of their first values by the tables' numbers in the whole
// description, which that module's tables changed. Without the module's file the canonical form is the one pinned before.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate } from '../src/index.ts';
import { machineSources } from './load.ts';
import { canonicalHash } from './canonical.ts';

// [the directory of machines/ whose sources the root needs, the root, the SHA-256 of its canonical form (above)].
const PINS: [string, string, string][] = [
  ['i8088', 'i8088', 'e36d9ba9a2420ef522a63d2db3b3168041c3800c7931005246053b6fdca2c961'],
  ['i8088', 'i8088_bench', '4c416d429a5d23a6097b66a0a0b6b60eaf7cc49289106700873a7fb08c03d60a'],
  ['i386', 'i386', '2bee49757d9cb78774e7a1821545960ac9ddfc80e1ed67d1efd134b002caa0fa'],
  ['i386', 'i386ex', '4bb8dce16699f85afd4c345170034e86e6c1a4c09a53c9493f304ce6234ea53c'],
  ['i386', 'i386_bench', '1df44ce43643fcb31175db9cb3fea0f8fa3419995abf108cc8e9d469ca9bfec2'],
  ['i386', 'i386_rom_bench', '4e19eb75ade7520814d18519adc93a643026ac24c226499ca6281dbf95117e0a'],
  ['i387', 'i386_387', 'd5155b7a3e7f926741a5ef94d877b1a8198653baa973333824dbd063c81df235'],
  ['i387', 'i387_bench', '843efb9b2dbeda4d232860616525c03d39871bd35fb19e86848f471707cfe51f'],
  ['ibmpc', 'ibm_pc_xt', '28f9a91284e30ec5969107f7cdbbd5c8f9228dc4efca7bf65cf567a402c8e6ab'],
  ['ibmpc', 'ibm_pc_xt_ega', '019f30c60cc39e59d85b75669a63a93abeb07931b4a8ab09105d5b06032d3873'],
  ['ibmpc', 'ibm_pc_xt_vga', '0b0fa2b25178efa61ed3ebc623e320a6741510683d77416b815104e363d1402a'],
  ['ibmpc', 'ibm_pc_xt_vga_adlib', '7db440735c111b961ae53fe3c7f7724bc29d5f86a04e4230e977ba640a4c505d'],
  ['ibmpc', 'ibm_pc_xt_vga_sb', 'a2fa70ae6928c0629b361a1961a48374fed43fcba6193bdf3d034384ea727559'],
  ['dos-pc', 'dos_pc', 'ea06afa602a80bd3a9bb875edc5cd5a638e7b7256f9795cdda9e8e534d5deb97'],
];

for (const [dir, root, pinned] of PINS) {
  test(`x86 generations 0 and 3: ${root} is the design it was at its pin`, () => {
    assert.equal(canonicalHash(elaborate(machineSources(dir), root)), pinned);
  });
}
