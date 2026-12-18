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

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate } from '../src/index.ts';
import { machineSources } from './load.ts';
import { canonicalHash } from './canonical.ts';

// [the directory of machines/ whose sources the root needs, the root, the SHA-256 of its canonical form (above)].
const PINS: [string, string, string][] = [
  ['i8088', 'i8088', '4e52b901aef7d5bf0431032bf20b12e2e98b3c42d796a71f9ef311a8d771c80a'],
  ['i8088', 'i8088_bench', 'c5005180279a13d0558732dd21d0c0b1dd262db15c25a55e83052a8a56ae02c7'],
  ['i386', 'i386', '69e8f1814a1a22e1411868a6b51c13baef7f196571ad4fab30fdc4e5c201cd1c'],
  ['i386', 'i386ex', '277eae38eb5d373e88413259e938333b778acaec70baf96aa9c00134450d79b6'],
  ['i386', 'i386_bench', '824c0e1d822afe383b58b1ec7058d014de84047984a33d42a72918f615013024'],
  ['i386', 'i386_rom_bench', '4f2af61c72449a279d4b835240a4e296cd6df8c1c815b2e1491e355f3ad03521'],
  ['i387', 'i386_387', '54f016d269f89b18a30034188e1e1063128739be33593b0abb40dccaddde6aa3'],
  ['i387', 'i387_bench', '2e6ae8d7ee356173bb4fc71d9d12d077f62c4885144411ef35af2e598cfa5872'],
  ['ibmpc', 'ibm_pc_xt', 'eddd092e8462bbc22bbf3f001851a47f2cc3835e58365ee8e28a046d0a24e65d'],
  ['ibmpc', 'ibm_pc_xt_ega', '36f28c3c5dd09f6cb5227094e2ef6aaf73b882fc8cdbe4156bd009e9f4c5e8b9'],
  ['ibmpc', 'ibm_pc_xt_vga', '38ce62588a49450822cfdbe8c642296b7ef1f4e03e005e63fe832e04c3a32c92'],
  ['ibmpc', 'ibm_pc_xt_vga_adlib', '487b73206c226eb78f398d8de9c3c61216c69652b7eada64f5a7bc54f37ca9fc'],
  ['ibmpc', 'ibm_pc_xt_vga_sb', 'e937ed88c1bf3695141b52d75f1a0801bf4231cfdd14b9749ec4339b0f014859'],
  ['dos-pc', 'dos_pc', 'f73415418cf32bd13527e2704ffb3e9de6cef135880c430177cf058dfa2ee8d1'],
];

for (const [dir, root, pinned] of PINS) {
  test(`x86 generations 0 and 3: ${root} is the design it was at its pin`, () => {
    assert.equal(canonicalHash(elaborate(machineSources(dir), root)), pinned);
  });
}
