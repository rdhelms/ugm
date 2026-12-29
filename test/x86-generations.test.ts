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
//
// Every pin was taken again when the description gained the parameter MMX (the instructions of the Pentium II, with generation 6).
// Without it each canonical form is the one pinned before, but for the names of its tables, which name the component's parameters.
//
// dos_pc's pin was taken again when the compact disc in its drive (machines/compact-disc) was given the sectors that lie
// between two tracks and belong to neither. With that file as it was before, the canonical form is the one pinned before.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate } from '../src/index.ts';
import { machineSources } from './load.ts';
import { canonicalHash } from './canonical.ts';

// [the directory of machines/ whose sources the root needs, the root, the SHA-256 of its canonical form (above)].
const PINS: [string, string, string][] = [
  ['i8088', 'i8088', '9aad98591ae508ebe5edeb824ea2cb17650d680e209a88cca1765da0d532346c'],
  ['i8088', 'i8088_bench', '802a17d407cfa6ae2343b3e23147b5fed5c75260bbef267552985da64be5e313'],
  ['i386', 'i386', 'cff5ab92eaaed22d3c83dd4cbf443e86aa22a8f6ec2e144bb49dc2c482923b51'],
  ['i386', 'i386ex', '1ba9351f164ed58b37730794159ebbb08417acdb343cf1080a72758a5eeff4fd'],
  ['i386', 'i386_bench', '756b193b39414fada6d99c6458dcb6ce8b143588e97ec15eac300829ac6fd0bc'],
  ['i386', 'i386_rom_bench', '0391582f7d54a1fa175e1a408cfdebeb7a6552d850ce826afe4939a797f329ec'],
  ['i387', 'i386_387', 'a5c98ca7d9ea5064515a891d5ec5c649161d67dd7cea815f47069353f3784d8b'],
  ['i387', 'i387_bench', '0d4e9ffdf77dbeb708ca3568ff91c560230a524126a42f8bccc55c22807976cc'],
  ['ibmpc', 'ibm_pc_xt', '27f767a7ed3cdb4e36a745e886114f4ef5a9ee2d8c3ef2407357ea44182fc301'],
  ['ibmpc', 'ibm_pc_xt_ega', 'feb1b8e0cf0b389c94e76d0e917b253facf96d31e115e84e0b07b18ac8c8a981'],
  ['ibmpc', 'ibm_pc_xt_vga', 'ef6d7e3af898547a88de9b019b7d2a20b52686a8c1872f43c3ad3959c8d64672'],
  ['ibmpc', 'ibm_pc_xt_vga_adlib', '4b57747e24f16d34a2299cc8dfad465a27eed7ace225381f02b4085de50af7a9'],
  ['ibmpc', 'ibm_pc_xt_vga_sb', 'c45cc24c7d3968999374f69b651e81dd8c05d6813ef429038e2f091c644e54a7'],
  ['dos-pc', 'dos_pc', '00afaf999a906d075865d57e3da511ce0160baf0d6aa3022c8ca3e46849af57c'],
];

for (const [dir, root, pinned] of PINS) {
  test(`x86 generations 0 and 3: ${root} is the design it was at its pin`, () => {
    assert.equal(canonicalHash(elaborate(machineSources(dir), root)), pinned);
  });
}
