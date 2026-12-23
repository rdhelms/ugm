// Reruns mmc3_test_2 (Shay Green), from the nes-test-roms collection, on the NES (machines/nes): test programs for the
// MMC3's interrupt counter on a TxROM cartridge, among them one that measures when the interrupt comes to the accuracy of
// one dot. They are fetched at a fixed revision, each held to its SHA-256, and never committed.
//
// Each program writes its state to $6000 ($80 while it runs, then its result, 0 when it passed), $DE $B0 $61 to $6001 to
// $6003 once the state counts, and its text from $6004 on. The sixth program, 6-MMC3_alt, is left out: it tests the
// other of the two behaviours that MMC3s have when the counter's latch is 0, and no chip passes both it and 5-MMC3. The unit
// of the result is the program.

import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { nesDesign } from './accuracycoin.ts';

const BASE = 'https://raw.githubusercontent.com/christopherpow/nes-test-roms/95d8f621ae55cee0d09b91519a8989ae0e64753b/mmc3_test_2/rom_singles/';
const PROGRAMS: [name: string, sha256: string][] = [
  ['1-clocking', 'b06d8a97f0ca672be92c841d6af7d1e650696e86e9cc0cf6eeb90d67a6ab499b'],
  ['2-details', 'e7af16c764b119e60effb7b1cfeec3dd8e2e657041283693cdbbeedb4081f1e3'],
  ['3-A12_clocking', 'b375f15b9f9d372c8084b9c50928be9e41a3ac48be831ce82d203c18891433ad'],
  ['4-scanline_timing', '14a220b9d1272acc7a820ab38e9762a7cdf2d54c65e753be87f23dfcaf1bb845'],
  ['5-MMC3', 'e0824123d60b83868dac1189b28250f8e10376a01be468a5a74aa59937cb32ca'],
];
const FRAME_TICKS = 341 * 262;
const MOST_FRAMES = 1800;

export const mmc3Test: Check = {
  id: 'nes-mmc3-test',
  machine: 'nes',
  async run(env: CheckEnv): Promise<CheckResult> {
    const design = await nesDesign(env);
    const items: ItemResult[] = [];
    for (const [name, hash] of PROGRAMS) {
      const rom = await env.fetch(`${BASE}${name}.nes`);
      if (sha256(rom) !== hash) throw new Error(`${name}.nes is not the file this check was written for`);
      const s = new Session(design, wasm);
      s.load('cartridge', rom);
      const slot = s.machine.memSlot('cart.wram');
      const at = (k: number) => Number(s.machine.memValue(slot, k));
      let failure = 'no result';
      for (let frame = 0; frame < MOST_FRAMES && failure === 'no result'; frame += 10) {
        s.run(10 * FRAME_TICKS);
        if (at(1) !== 0xde || at(2) !== 0xb0 || at(3) !== 0x61 || at(0) >= 0x80) continue;
        failure = at(0) === 0 ? '' : `result ${at(0)}`;
      }
      items.push({ id: name, passed: failure ? 0 : 1, total: 1, failures: failure ? [failure] : [] });
    }
    return { check: this.id, unit: 'program', items };
  },
};
