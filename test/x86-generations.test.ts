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
  ['i8088', 'i8088', '78ae301ce56d8e18f03401be5ed4f3e4fb59b06e41a61dc5b6af99e28138eeed'],
  ['i8088', 'i8088_bench', '7f0a5a1040e67f343be579fc59561dae889557322d8e30c6f2a4bb22820b066a'],
  ['i386', 'i386', '8524613d2b8b5426c22ad4514453ced0c8633b9c2092406e25a3ba5547fa235e'],
  ['i386', 'i386ex', '8f52f71b563faf4ce8deeebf703a040519e0a8c5deb2b3570f866e230ad7f760'],
  ['i386', 'i386_bench', '93790bb544ba82d41877536bc6e3c83d04aa0a5a6315529321f469f971992397'],
  ['i386', 'i386_rom_bench', '6953edee49b8408643d9163008c85e605b992d137c9a01cfeabe7d6201238570'],
  ['i387', 'i386_387', '724af114142a40596171dfc3d883f54516f85dfb047fe87ac6285b4cf1956b2d'],
  ['i387', 'i387_bench', 'cb406ebff6e9a37954fa8adc64ed9adc9c09e3071251196f43ce41683acb4512'],
  ['ibmpc', 'ibm_pc_xt', 'd61d33ba415ab7feb956804c7b18a2c9d19417f33ff82b9e42280d634161744b'],
  ['ibmpc', 'ibm_pc_xt_ega', '0e2ce0973182c659711b7bb59efbd09d5c8584e1a27c13e932f70ba9eb87c021'],
  ['ibmpc', 'ibm_pc_xt_vga', '7537d4810dbdf7822c9cf34f4d7beccba9f680e645faaa211e3af6afc737b5ee'],
  ['ibmpc', 'ibm_pc_xt_vga_adlib', '28185f15b91093d7b7e553076403b290789a1e1c54dde2ce1c7c3d417c812418'],
  ['ibmpc', 'ibm_pc_xt_vga_sb', '8bb0c88ac6e7aa90884586758d21d0e3ceb5eaf1d8c9441c56b78d30b3eefc89'],
  ['dos-pc', 'dos_pc', 'e4c6c2968f1da55b05d6d19f3b8fbb4a7756546914c7ee06807cc36a12653926'],
];

for (const [dir, root, pinned] of PINS) {
  test(`x86 generations 0 and 3: ${root} is the design it was at its pin`, () => {
    assert.equal(canonicalHash(elaborate(machineSources(dir), root)), pinned);
  });
}
