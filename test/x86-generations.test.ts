// Generations 0 and 3 of the x86 family's description (machines/x86) are the designs they were before generation 4
// was given its cache and its burst bus: each model and board of those generations below has the canonical form
// (test/canonical.ts) that it had at commit f00c887, whose SHA-256 is pinned here. The canonical form leaves out the
// code that a design's parameters make unreachable and the state that nothing reads, so these designs run as they ran
// then, tick for tick, whatever the description adds for generation 4 alone. A change to how generation 0 or 3 runs
// changes its pin, and is then a decision of its own, made with the evidence that the change needs.
//
// dos_pc's pin is not f00c887's: its board (machines/dos-pc, at_board) was given its clocks as parameters (the
// processor's, the I/O channel's, and the timer's taken from the board's oscillator) and a socket for an option ROM,
// which changed its design but not its processor's (i386_387's pin is f00c887's). With dos_pc's parameters
// the board runs as before: booting FreeDOS, the RAM, the VGA's memory and the processor's address were the same at
// every half second for 4 seconds, and every claim on dos_pc was rerun on it.

import { test } from './part.ts';
import assert from 'node:assert/strict';
import { elaborate } from '../src/index.ts';
import { machineSources } from './load.ts';
import { canonicalHash } from './canonical.ts';

// [the directory of machines/ whose sources the root needs, the root, the SHA-256 of its canonical form at f00c887 (but
// dos_pc's, above)].
const PINS: [string, string, string][] = [
  ['i8088', 'i8088', '69bb38c49b2b1e1e9ce6577f3d1607564de5bef2fd6e573d269de76a38b71e0b'],
  ['i8088', 'i8088_bench', '73d55275299f7949af0cd15595c3ee83c6aadff4d9462ab4fb329519c2439258'],
  ['i386', 'i386', 'f70050f4767b3d5b2bb53172387b1aed3b37e568f165e5c3dd6deae3a711a236'],
  ['i386', 'i386ex', 'd21443cf4abf20451885c3ba230931c5c68dde59bc7c903b629811592c1357c5'],
  ['i386', 'i386_bench', 'fba239a165e1def711e0f8c40dc3e51947b233b9f53b25f7631040a2ffac488c'],
  ['i386', 'i386_rom_bench', '5c2c66f57fb7e4f0b1b1e066588762ca0098234577f0a34d6e8bbf90c5beec0e'],
  ['i387', 'i386_387', '1c10048e27ad7c1459c7c68ff143c8d0eb373e5534b376228198346fa6f0e45a'],
  ['i387', 'i387_bench', 'cb53700c6dcfaae2ad59c594ed300afd078b1a6aeb47b7b7fc7f5a2ab3a5db11'],
  ['ibmpc', 'ibm_pc_xt', 'f0345519000e77995c8130ed358988da70857a02765b874e553b4b4e72194542'],
  ['ibmpc', 'ibm_pc_xt_ega', '2f5b9105356ac15809e5b061679d8dc15a79dc22e3535fc919e2cb3fd1d5ae62'],
  ['ibmpc', 'ibm_pc_xt_vga', 'b41c31d7962d593436587797a42d22c56d1d1d8748a3063dd821f18c450f74d9'],
  ['ibmpc', 'ibm_pc_xt_vga_adlib', '096a40c20efd088288b4c9a19a178e61f962fec7e12a4acb30b720399968af05'],
  ['ibmpc', 'ibm_pc_xt_vga_sb', '8667b785042a79465ee0b978cdfb535f2a0190116dc880419b8b7532ab224899'],
  ['dos-pc', 'dos_pc', '9bb7ac02fde58a0d124027c35349f9b70c42ef8d00551b8387efd5856a935b48'],
];

for (const [dir, root, pinned] of PINS) {
  test(`x86 generations 0 and 3: ${root} is the design it was at its pin`, () => {
    assert.equal(canonicalHash(elaborate(machineSources(dir), root)), pinned);
  });
}
